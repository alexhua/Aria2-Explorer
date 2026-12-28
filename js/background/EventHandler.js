/**
 * EventHandler - Pure Chrome event router with unified cold-start readiness gating
 */
import Logger from "../logger.js";
import Utils from "../utils.js";
import { NID_TASK_NEW, NID_TASK_STOPPED, NID_CAPTURED_OTHERS } from "./NotificationManager.js";

export class EventHandler {
    constructor(managers, runtime) {
        this.managers = managers;
        this.configService = managers.configService;
        this.runtime = runtime;
    }

    /**
     * Register all event listeners synchronously in Turn 0
     */
    registerAll() {
        this.#registerActionListeners();
        this.#registerTabListeners();
        this.#registerWindowListeners();
        this.#registerNotificationListeners();
        this.#registerCommandListeners();
        this.#registerRuntimeListeners();
    }

    /**
     * Gate void event callbacks on runtime readiness.
     * Runs synchronously when already hydrated to preserve user gesture tokens (e.g. sidePanel.open).
     */
    #onReady(handler) {
        return (...args) => {
            if (this.runtime.isReady()) {
                return handler(...args);
            }
            this.runtime.ready
                .then(() => handler(...args))
                .catch(error => Logger.error('[EventHandler] Deferred handler error:', error));
        };
    }

    /**
     * Update single-source tab context and refresh context-sensitive menu titles
     */
    #syncActiveTab(tab) {
        if (!tab) return;
        this.managers.tabContext.update(tab);
        if (this.runtime.isReady()) {
            this.managers.menuManager.updateOptionMenu(tab);
        }
    }

    /**
     * Register action listeners
     */
    #registerActionListeners() {
        chrome.action.onClicked.addListener(this.#onReady((tab) => {
            this.managers.uiManager.launchUI(tab);
        }));
    }

    /**
     * Register tab listeners
     */
    #registerTabListeners() {
        chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
            if ((changeInfo.url || changeInfo.status === "loading") && tab?.active) {
                const currentWindowId = this.managers.tabContext.windowId;
                if (!currentWindowId || tab.windowId === currentWindowId) {
                    this.#syncActiveTab(tab);
                }
            }
        });

        chrome.tabs.onActivated.addListener((activeInfo) => {
            chrome.tabs.get(activeInfo.tabId)
                .then((tab) => this.#syncActiveTab(tab))
                .catch(() => { });
        });
    }

    /**
     * Register window listeners
     */
    #registerWindowListeners() {
        const onWindowFocus = this.#onReady((windowId) => {
            this.managers.uiManager.handleWindowFocusChange(windowId);
        });

        chrome.windows.onFocusChanged.addListener((windowId) => {
            onWindowFocus(windowId);

            if (windowId === chrome.windows.WINDOW_ID_NONE) return;
            chrome.tabs.query({ windowId, active: true })
                .then((tabs) => {
                    if (tabs?.length > 0) this.#syncActiveTab(tabs[0]);
                })
                .catch(() => { });
        });

        chrome.windows.onBoundsChanged.addListener((win) => {
            this.managers.uiManager.handleWindowBoundsChanged(win);
        });

        chrome.windows.onRemoved.addListener((windowId) => {
            this.managers.uiManager.handleWindowRemoved(windowId);
        });
    }

    /**
     * Register notification listeners
     */
    #registerNotificationListeners() {
        chrome.notifications.onClicked.addListener(this.#onReady((id) => {
            if (id.startsWith(NID_TASK_NEW) || id.startsWith(NID_TASK_STOPPED)) {
                this.managers.uiManager.launchUI(id);
            }
            chrome.notifications.clear(id);
        }));

        chrome.notifications.onButtonClicked.addListener(this.#onReady(async (nid, buttonIndex) => {
            if (nid === NID_CAPTURED_OTHERS && buttonIndex === 1) {
                await this.configService.set({ remindCaptureTip: false });
            }
            chrome.notifications.clear(nid);
        }));
    }

    /**
     * Register command listeners
     */
    #registerCommandListeners() {
        chrome.commands.onCommand.addListener(this.#onReady(async (command) => {
            if (command === "toggle-capture") {
                const current = this.configService.get('integration');
                await this.configService.set({ integration: !current });
            } else if (command === "launch-aria2") {
                const url = chrome.runtime.getURL('aria2.html');
                chrome.tabs.create({ url });
            }
        }));
    }

    /**
     * Register runtime and context menu listeners
     */
    #registerRuntimeListeners() {
        // External message listener
        chrome.runtime.onMessageExternal.addListener(this.#onReady((downloadItem, sender) => {
            this.#handleExternalMessage(downloadItem, sender);
        }));

        // Internal message listener (must return true synchronously for async sendResponse)
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            return this.#handleMessage(message, sender, sendResponse);
        });

        // Context menu click listener
        chrome.contextMenus.onClicked.addListener(this.#onReady((info, tab) => {
            this.managers.menuManager.handleMenuClick(info, tab);
        }));
    }

    /**
     * Handle external download requests from other extensions
     */
    #handleExternalMessage(downloadItem, sender) {
        const config = this.configService.get();
        if (!config.allowExternalRequest) {
            return;
        }

        const decision = Utils.checkSiteFilter(
            { extensionId: sender?.id },
            config.allowedSites,
            config.blockedSites
        );
        if (decision === 'block') {
            Logger.warn('[EventHandler] External download request blocked by site filter:', sender?.id || 'unknown');
            return;
        }

        this.managers.downloadManager.download(downloadItem);
    }

    /**
     * Handle internal runtime messages
     */
    #handleMessage(message, sender, sendResponse) {
        if (!message || typeof message !== "object") {
            return false;
        }

        switch (message.type) {
            case "DOWNLOAD":
            case "EXPORT_ALL": {
                const downloadItem = message.data;
                if (downloadItem && typeof downloadItem === "object" && !downloadItem.topLevelUrl && sender?.tab?.url) {
                    downloadItem.topLevelUrl = sender.tab.url;
                }
                const run = () => this.managers.downloadManager.download(downloadItem);
                (this.runtime.isReady() ? run() : this.runtime.ready.then(run))
                    .then(success => sendResponse({ success }))
                    .catch(error => sendResponse({ success: false, error: error.message }));
                return true;
            }

            case "DOWNLOAD_VIA_BROWSER": {
                const downloadItem = message.data || {};
                downloadItem.type = "DOWNLOAD_VIA_BROWSER";
                this.managers.downloadManager.download(downloadItem)
                    .then(success => sendResponse({ success }))
                    .catch(error => sendResponse({ success: false, error: error.message }));
                return true;
            }

            case "QUERY_WINDOW_STATE":
                chrome.windows.get(message.data)
                    .then((window) => sendResponse({ data: window }))
                    .catch(error => sendResponse({ error: error.message }));
                return true;

            case "CLICK_EVENT":
                this.managers.captureManager.setAltKeyPressed(message.data?.altKeyPressed);
                return false;

            case "CONSUME_NEW_TASK_DRAFT": {
                const uiPrefix = chrome.runtime.getURL('ui/ariang/');
                if (sender?.id !== chrome.runtime.id || !sender?.url?.startsWith(uiPrefix)) {
                    sendResponse({ data: null });
                    return false;
                }
                const draft = this.managers.uiManager.consumeTaskDraft(message.id);
                sendResponse({ data: draft });
                return false;
            }

            case "STREAM_DOWNLOAD": {
                const downloadItem = message.data || {};
                downloadItem.type = "STREAM_DOWNLOAD";
                downloadItem.askBeforeDownload = true;
                if (!downloadItem.topLevelUrl && sender?.tab?.url) {
                    downloadItem.topLevelUrl = sender.tab.url;
                }
                const run = () => this.managers.downloadManager.download(downloadItem);
                (this.runtime.isReady() ? run() : this.runtime.ready.then(run))
                    .then(success => sendResponse({ success }))
                    .catch(error => sendResponse({ success: false, error: error.message }));
                return true;
            }

            default:
                return false;
        }
    }
}
