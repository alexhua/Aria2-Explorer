/**
 * UIManager - Handles UI launch and management logic
 */
import { ConfigService } from "../services/ConfigService.js";
import Logger from "../logger.js";
import Utils from "../utils.js";
import { NID_TASK_NEW, parseTaskNotificationId } from "./NotificationManager.js";

const POPUP_UI_INDEX = "ui/ariang/popup.html";
const DEFAULT_UI_INDEX = "ui/ariang/index.html";
const TASK_DRAFT_TTL_MS = 60 * 1000;
const MAX_TASK_DRAFTS = 20;

export class UIManager {
    #uiWindowId = 0;    // track the popup window opened by openInWindow
    #uiWindowBounds = null; // cache last known bounds before window close
    #isOpeningWindow = false; // flag to prevent race conditions during window creation
    #uiWindowFocused = false; // whether the UI window has been focused at least once
    #isClosingWindow = false; // flag to prevent duplicate close calls
    #restorePromise = null;
    #boundsSaveTimer = null;
    #taskDrafts = new Map(); // draftId -> { payload, expiresAt, timerId }

    constructor(tabContext) {
        this.configService = ConfigService.getInstance();
        this.tabContext = tabContext;
        this.#restorePromise = this.#restoreUIWindowState();
    }

    /**
     * Restore UI window state on service worker wake-up
     */
    async #restoreUIWindowState() {
        try {
            const indexUrl = chrome.runtime.getURL(DEFAULT_UI_INDEX);
            const tabs = await chrome.tabs.query({ url: [indexUrl, indexUrl + '*'] });
            if (tabs?.length > 0) {
                const win = await chrome.windows.get(tabs[0].windowId);
                if (win.type === 'popup') {
                    this.#uiWindowId = win.id;
                    this.#uiWindowFocused = win.focused;
                }
            }
        } catch {
            // Ignore if window lookup fails
        }
    }

    /**
     * Handle window focus change and auto-close UI window if configured
     * @param {number} windowId - Newly focused window ID or WINDOW_ID_NONE
     */
    async handleWindowFocusChange(windowId) {
        const config = this.configService.get();
        if (config.webUIOpenStyle !== "window" || !config.windowBlurClose) {
            return;
        }

        // If the UI window gained focus, confirm focused and release opening lock immediately
        if (this.#uiWindowId && windowId === this.#uiWindowId) {
            this.#uiWindowFocused = true;
            this.#isOpeningWindow = false;
            return;
        }

        // Skip other focus events during initial window opening
        if (this.#isOpeningWindow) {
            return;
        }

        // Fallback: If #uiWindowId is not set (e.g. after SW restart), attempt recovery
        if (!this.#uiWindowId) {
            await this.#restoreUIWindowState();
        }

        // If UI window had been focused and now focus changed to another window or desktop
        if (this.#uiWindowId && this.#uiWindowFocused && windowId !== this.#uiWindowId) {
            if (this.#isClosingWindow) return;
            this.#isClosingWindow = true;
            try {
                await chrome.windows.remove(this.#uiWindowId);
            } catch (error) {
                Logger.warn("Failed to close UI window on blur:", error);
            } finally {
                this.#isClosingWindow = false;
            }
        }
    }

    /**
     * Launch UI
     * @param {Object|string} info - Tab info, download item or notification ID
     */
    async launchUI(info) {
        const config = this.configService.get();
        const index = config.webUIOpenStyle === "popup" ? POPUP_UI_INDEX : DEFAULT_UI_INDEX;
        const indexUrl = chrome.runtime.getURL(index);
        const tabId = (info && typeof info === "object" && "id" in info && !('fileSize' in info)) ?
            info.id : this.tabContext.tabId;

        let webUiUrl = indexUrl + '#!';

        // Try to open side panel
        let sidePanelActive = false;
        if (config.webUIOpenStyle === "sidePanel") {
            this.#updateSidePanelPath(tabId, webUiUrl);
            // Try open() first to preserve user gesture token
            sidePanelActive = await this.#openSidePanel(tabId);
            // If open() failed (no user gesture), check if already open
            if (!sidePanelActive) {
                sidePanelActive = await this.#isSidePanelOpen();
            }
        }

        // Build final WebUI URL
        webUiUrl = await this.#buildWebUiUrl(webUiUrl, info);

        // If side panel is active, update its path
        if (sidePanelActive) {
            this.#updateSidePanelPath(tabId, webUiUrl);
            if ('onClosed' in chrome.sidePanel) { // Chrome 142+
                chrome.sidePanel.onClosed.addListener(() => this.resetSidePanel(tabId));
            }
        } else if (config.webUIOpenStyle === "popup") {
            const popupUrl = chrome.runtime.getURL(index);
            await chrome.action.setPopup({ popup: webUiUrl });
            await chrome.action.openPopup();
            await chrome.action.setPopup({ popup: popupUrl });
        } else {
            // Otherwise open in tab or window
            await this.#openInTabOrWindow(indexUrl, webUiUrl);
        }
    }

    /**
     * Open side panel
     */
    async #openSidePanel(tabId) {
        try {
            if (tabId) {
                await chrome.sidePanel.open({ tabId });
            } else {
                await chrome.sidePanel.open({ windowId: this.tabContext.windowId });
            }
            return true;
        } catch (error) {
            Logger.warn("Open side panel failed:", error);
            return false;
        }
    }

    /**
     * Check if side panel is currently open
     */
    async #isSidePanelOpen() {
        try {
            const contexts = await chrome.runtime.getContexts({
                contextTypes: ['SIDE_PANEL'],
                windowIds: [this.tabContext.windowId]
            });
            return contexts.length > 0;
        } catch {
            return false;
        }
    }

    /**
     * Build WebUI URL
     */
    async #buildWebUiUrl(baseUrl, info) {
        // Launch from notification
        const taskNotification = parseTaskNotificationId(info);
        if (taskNotification) {
            const { prefix, gid, alias } = taskNotification;
            const fallbackPath = prefix === NID_TASK_NEW ? "/downloading" : "/stopped";
            const taskPath = gid ? `/task/detail/${encodeURIComponent(gid)}` : fallbackPath;
            if (alias) {
                return `${baseUrl}/settings/rpc/switch?alias=${encodeURIComponent(alias)}&redirect=${encodeURIComponent(taskPath)}`;
            }
            return baseUrl + taskPath;
        }

        // Launch for new task
        if (info?.hasOwnProperty("filename") && info.url) {
            return await this.#buildNewTaskUrl(baseUrl, info);
        }

        // Default URL
        return chrome.runtime.getURL(DEFAULT_UI_INDEX);
    }

    /**
     * Build new task URL backed by an ephemeral in-memory draft ticket
     */
    async #buildNewTaskUrl(baseUrl, downloadItem) {
        const header = await this.#buildHeader(downloadItem);
        const draftId = this.#createTaskDraft({
            url: downloadItem.url,
            referer: (downloadItem.referrer && downloadItem.referrer !== "about:blank")
                ? downloadItem.referrer
                : "",
            header,
            filename: downloadItem.filename || "",
            dir: downloadItem.dir || ""
        });
        const taskPath = `/new?draft=${encodeURIComponent(draftId)}`;

        // Only stream downloads auto-switch to streamd; regular downloads stay on the user's active RPC
        if (downloadItem.type === "STREAM_DOWNLOAD") {
            return `${baseUrl}/settings/rpc/switch?type=streamd&redirect=${encodeURIComponent(taskPath)}`;
        }

        return baseUrl + taskPath;
    }

    /**
     * Store a short-lived, single-use new-task draft in SW memory
     */
    #createTaskDraft(payload) {
        const now = Date.now();
        this.#pruneExpiredDrafts(now);

        while (this.#taskDrafts.size >= MAX_TASK_DRAFTS) {
            const oldestId = this.#taskDrafts.keys().next().value;
            const oldest = this.#taskDrafts.get(oldestId);
            clearTimeout(oldest?.timerId);
            this.#taskDrafts.delete(oldestId);
        }

        const id = crypto.randomUUID();
        const timerId = setTimeout(() => {
            this.#taskDrafts.delete(id);
        }, TASK_DRAFT_TTL_MS);

        this.#taskDrafts.set(id, {
            payload,
            expiresAt: now + TASK_DRAFT_TTL_MS,
            timerId
        });

        return id;
    }

    /**
     * Consume and immediately discard a one-time new-task draft by ticket ID
     */
    consumeTaskDraft(id) {
        if (!id || typeof id !== 'string') {
            return null;
        }

        const entry = this.#taskDrafts.get(id);
        if (!entry) {
            return null;
        }

        clearTimeout(entry.timerId);
        this.#taskDrafts.delete(id);

        return Date.now() <= entry.expiresAt ? entry.payload : null;
    }

    #pruneExpiredDrafts(now) {
        for (const [id, entry] of this.#taskDrafts) {
            if (entry.expiresAt <= now) {
                clearTimeout(entry.timerId);
                this.#taskDrafts.delete(id);
            }
        }
    }

    /**
     * Build request header
     */
    async #buildHeader(downloadItem) {
        let header = "User-Agent: " + navigator.userAgent;

        const cookies = await Utils.getCookies(downloadItem);
        if (cookies.length > 0) {
            header += "\nCookie: " + cookies.join("; ");
        }

        return header;
    }

    /**
     * Update side panel path
     */
    async #updateSidePanelPath(tabId, webUiUrl) {
        if (tabId) {
            await chrome.sidePanel.setOptions({ tabId, path: webUiUrl });
        } else {
            await chrome.sidePanel.setOptions({ path: webUiUrl });
        }
    }

    /**
     * Open in tab or window
     */
    async #openInTabOrWindow(index, webUiUrl) {
        const config = this.configService.get();
        const tabs = await chrome.tabs.query({ "url": index });

        if (tabs?.length > 0) {
            await chrome.windows.update(tabs[0].windowId, { focused: true });
            const prop = { active: true };
            if (webUiUrl !== index) prop.url = webUiUrl;
            await chrome.tabs.update(tabs[0].id, prop);
            if (config.webUIOpenStyle === "window") {
                this.#uiWindowId = tabs[0].windowId;
                this.#uiWindowFocused = true;
            }
            return;
        }

        if (config.webUIOpenStyle === "window") {
            await this.#openInWindow(webUiUrl);
        } else {
            await chrome.tabs.create({ url: webUiUrl });
        }
    }

    /**
     * Validate window bounds
     */
    #isValidBounds(bounds) {
        if (!bounds || typeof bounds !== 'object') {
            return false;
        }

        // Check if width and height are valid positive numbers (using type coercion)
        if (bounds.width != null && bounds.width <= 0) {
            return false;
        }
        if (bounds.height != null && bounds.height <= 0) {
            return false;
        }

        return true;
    }

    /**
     * Open in window
     */
    async #openInWindow(url) {
        const savedBounds = this.configService.get('uiWindowBounds');
        const validBounds = this.#isValidBounds(savedBounds) ? savedBounds : null;
        const defaultProps = { url, type: 'popup', focused: false, width: 1024, height: 600 };
        const windowProps = validBounds ? { ...defaultProps, ...validBounds } : defaultProps;

        this.#isOpeningWindow = true;
        this.#uiWindowFocused = false;

        let win;
        try {
            win = await chrome.windows.create(windowProps);
        } catch {
            // Fallback to default bounds if saved bounds are rejected (e.g. off-screen)
            try {
                win = await chrome.windows.create(defaultProps);
            } catch (error) {
                this.#isOpeningWindow = false;
                Logger.error("Failed to create UI window:", error);
                throw error;
            }
        }
        this.#uiWindowId = win.id;
        await chrome.windows.update(win.id, { focused: true });

        // Short debounce to ensure window has opened, focused, and settled
        setTimeout(() => {
            this.#isOpeningWindow = false;
            this.#uiWindowFocused = true;
        }, 150);
    }

    /**
     * Reset side panel
     */
    async resetSidePanel(tabId) {
        const config = this.configService.get();

        if (config.webUIOpenStyle !== "sidePanel") return;

        try {
            const { path } = await chrome.sidePanel.getOptions(tabId ? { tabId } : {});

            if (!path.endsWith(DEFAULT_UI_INDEX)) {
                const options = tabId ? { tabId, path: DEFAULT_UI_INDEX } : { path: DEFAULT_UI_INDEX };
                await chrome.sidePanel.setOptions(options);
            }
        } catch (error) {
            Logger.warn("Reset side panel failed:", error);
        }
    }

    /**
     * Reconcile browser-persisted action behaviors (Popup & SidePanel)
     */
    async syncActionBehavior(style) {
        const popupUrl = style === "popup"
            ? chrome.runtime.getURL(POPUP_UI_INDEX)
            : '';
        await chrome.action.setPopup({ popup: popupUrl });
        await chrome.sidePanel.setPanelBehavior({
            openPanelOnActionClick: style === "sidePanel"
        });
    }

    /**
     * Cache popup window bounds in memory on move/resize and debounce-persist across SW sleep
     */
    async handleWindowBoundsChanged(win) {
        if (win.type !== 'popup') return;
        if (!this.#uiWindowId) {
            await this.#restorePromise;
        }
        if (win.id !== this.#uiWindowId) return;

        this.#uiWindowBounds = { left: win.left, top: win.top, width: win.width, height: win.height };
        clearTimeout(this.#boundsSaveTimer);
        this.#boundsSaveTimer = setTimeout(() => {
            this.#boundsSaveTimer = null;
            if (this.#uiWindowBounds) {
                const bounds = this.#uiWindowBounds;
                this.#uiWindowBounds = null;
                this.configService.set({ uiWindowBounds: bounds });
            }
        }, 500);
    }

    /**
     * Persist cached bounds and reset popup window state on close (invoked by Turn 0 listener)
     */
    async handleWindowRemoved(windowId) {
        if (!this.#uiWindowId) {
            await this.#restorePromise;
        }
        if (windowId !== this.#uiWindowId) return;

        clearTimeout(this.#boundsSaveTimer);
        this.#boundsSaveTimer = null;
        if (this.#uiWindowBounds) {
            const bounds = this.#uiWindowBounds;
            this.#uiWindowBounds = null;
            this.configService.set({ uiWindowBounds: bounds });
        }
        this.#uiWindowId = 0;
        this.#uiWindowFocused = false;
        this.#isOpeningWindow = false;
        this.#isClosingWindow = false;
    }
}
