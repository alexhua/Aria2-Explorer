/**
 * CaptureManager - Handles download capture and dynamic content script registration
 */
import Utils from "../utils.js";
import { IconManager } from "../IconUtils/IconManager.js";
import { ConfigService } from "../services/ConfigService.js";

const ALT_KEY_TIMEOUT = 8000;
const CLICK_CHECKER_CS_ID = 'ALT_CLICK_CHECKER';
const STREAM_SNIFFER_CS_ID = 'STREAM_SNIFFER';
const STREAM_OVERLAY_CS_ID = 'STREAM_OVERLAY';
const STREAM_CS_IDS = [STREAM_SNIFFER_CS_ID, STREAM_OVERLAY_CS_ID];
const STREAM_EXCLUDE_MATCHES = [
    '*://*.youtube.com/*',
    '*://*.youtu.be/*',
    '*://*.youtube-nocookie.com/*',
    '*://*.bilibili.com/*',
    '*://*.bilibili.tv/*',
    '*://*.facebook.com/*',
    '*://*.fb.watch/*',
    '*://*.instagram.com/*'
];

export class CaptureManager {
    #scriptTask = Promise.resolve();

    constructor(downloadManager, tabContext, runtime) {
        this.configService = ConfigService.getInstance();
        this.downloadManager = downloadManager;
        this.tabContext = tabContext;
        this.runtime = runtime;
        this.altKeyPressedAt = 0;

        // Bind captureDownload to preserve 'this' context
        this.captureDownload = this.captureDownload.bind(this);

        // Register listener in Turn 0 so wake-up download events are never missed
        chrome.downloads.onDeterminingFilename.addListener(this.captureDownload);
    }

    /**
     * Enable download capture
     */
    enable() {
        if (!this.isListening()) {
            chrome.downloads.onDeterminingFilename.addListener(this.captureDownload);
        }
        IconManager.turnOn();
    }

    /**
     * Disable download capture
     */
    disable() {
        if (this.isListening()) {
            chrome.downloads.onDeterminingFilename.removeListener(this.captureDownload);
        }
        const iconOffStyle = this.configService.get('iconOffStyle');
        IconManager.turnOff(iconOffStyle);
    }

    /**
     * Check if currently listening
     */
    isListening() {
        return chrome.downloads.onDeterminingFilename.hasListener(this.captureDownload);
    }

    /**
     * Set Alt key pressed state
     */
    setAltKeyPressed(pressed) {
        this.altKeyPressedAt = pressed ? Date.now() : 0;
    }

    /**
     * Serialize dynamic content script operations to prevent concurrent interleaving
     */
    #enqueueScript(fn) {
        const run = this.#scriptTask.then(fn);
        this.#scriptTask = run.catch(() => { });
        return run;
    }

    /**
     * Sync click checker content script registration (Alt+Click bypass and magnet capture)
     */
    syncClickChecker() {
        return this.#enqueueScript(() => this.#applyClickChecker());
    }

    /**
     * Sync stream sniffer content script registration
     */
    syncStreamSniffer() {
        return this.#enqueueScript(() => this.#applyStreamSniffer());
    }

    /**
     * Unregister all dynamic content scripts and re-register from current config (e.g. on extension update)
     */
    resetContentScripts() {
        return this.#enqueueScript(async () => {
            await chrome.scripting.unregisterContentScripts();
            await this.#applyClickChecker();
            await this.#applyStreamSniffer();
        });
    }

    async #applyClickChecker() {
        const scripts = await chrome.scripting.getRegisteredContentScripts({ ids: [CLICK_CHECKER_CS_ID] });
        const config = this.configService.get();
        const shouldRegister = Boolean(config.captureMagnet || (config.integration && config.checkClick));

        if (shouldRegister && scripts.length === 0) {
            await chrome.scripting.registerContentScripts([{
                id: CLICK_CHECKER_CS_ID,
                matches: ['<all_urls>'],
                js: ['js/content/clickChecker.js'],
                runAt: 'document_end',
                allFrames: true
            }]);
        } else if (!shouldRegister && scripts.length !== 0) {
            await chrome.scripting.unregisterContentScripts({ ids: [CLICK_CHECKER_CS_ID] });
        }
    }

    async #applyStreamSniffer() {
        const scripts = await chrome.scripting.getRegisteredContentScripts({ ids: STREAM_CS_IDS });
        const shouldRegister = Boolean(this.configService.get('sniffStream'));

        if (shouldRegister && scripts.length !== STREAM_CS_IDS.length) {
            if (scripts.length > 0) {
                await chrome.scripting.unregisterContentScripts({ ids: scripts.map(s => s.id) });
            }
            await chrome.scripting.registerContentScripts([
                {
                    id: STREAM_SNIFFER_CS_ID,
                    matches: ['<all_urls>'],
                    excludeMatches: STREAM_EXCLUDE_MATCHES,
                    js: ['js/content/streamSniffer.js'],
                    runAt: 'document_start',
                    world: 'MAIN',
                    allFrames: true
                },
                {
                    id: STREAM_OVERLAY_CS_ID,
                    matches: ['<all_urls>'],
                    excludeMatches: STREAM_EXCLUDE_MATCHES,
                    js: ['js/content/streamOverlay.js'],
                    runAt: 'document_start',
                    allFrames: true
                }
            ]);
        } else if (!shouldRegister && scripts.length > 0) {
            await chrome.scripting.unregisterContentScripts({ ids: scripts.map(s => s.id) });
        }
    }

    /**
     * Capture download listener (synchronous entry to conform to Chrome event dispatch)
     */
    captureDownload(downloadItem, suggest) {
        if (!this.runtime.isReady()) {
            this.runtime.ready
                .then(() => this.#processCapture(downloadItem))
                .catch(() => { })
                .finally(() => suggest());
            return true;
        }

        // Browser will auto-invoke suggest() after sync return; omit to preserve last save dir and let cancel precede
        this.#processCapture(downloadItem);
    }

    /**
     * Evaluate rules and intercept download if needed
     */
    #processCapture(downloadItem) {
        const config = this.configService.get();

        // Use finalUrl if available before rule evaluation
        if (downloadItem.finalUrl && downloadItem.finalUrl !== "about:blank") {
            downloadItem.url = downloadItem.finalUrl;
        }

        // Fast-path bypass if capture disabled or download should not be intercepted
        if (!config.integration || !this.#shouldCapture(downloadItem)) {
            return;
        }

        // Handle extension download reminder
        if (downloadItem.byExtensionId) {
            this.#showCaptureReminder(downloadItem);
        }

        // Handle download capture asynchronously
        this.#handleCaptureAsync(downloadItem);
    }

    /**
     * Handle download capture asynchronously
     */
    async #handleCaptureAsync(downloadItem) {
        // Cancel Chrome download
        const cancelled = chrome.downloads.cancel(downloadItem.id).then(() => {
            if (chrome.runtime.lastError) {
                chrome.runtime.lastError = null;
            }
        });

        if (downloadItem.referrer === "about:blank") {
            downloadItem.referrer = "";
        }

        const rpcItem = this.downloadManager.getRpcServer(downloadItem.url + downloadItem.filename);
        const successful = await this.downloadManager.download(downloadItem, rpcItem);

        if (successful) {
            cancelled.then(() => chrome.downloads.erase({ id: downloadItem.id })).catch(() => { });
        }

        // If failed and is localhost, temporarily disable capture and use browser download
        if (!successful && Utils.isLocalhost(rpcItem.url)) {
            this.disable();
            chrome.downloads.download({ url: downloadItem.url }).then(() => this.enable());
        }
    }

    /**
     * Show capture reminder
     */
    #showCaptureReminder(downloadItem) {
        const config = this.configService.get();

        if (!config.remindCaptureTip || downloadItem.byExtensionId === chrome.runtime.id) {
            return;
        }

        const title = chrome.i18n.getMessage("RemindCaptureTip");
        const message = chrome.i18n.getMessage("RemindCaptureTipDes");
        const btnTitle1 = chrome.i18n.getMessage("Dismiss");
        const btnTitle2 = chrome.i18n.getMessage("NeverRemind");
        const buttons = [{ title: btnTitle1 }, { title: btnTitle2 }];

        Utils.showNotification(
            { title, message, buttons, requireInteraction: true },
            "NID_CAPTURED_OTHERS"
        );
    }

    /**
     * Determine if download should be captured
     */
    #shouldCapture(downloadItem) {
        const config = this.configService.get();

        // Check Alt key (valid within timeout window to prevent stale state leak)
        if (this.altKeyPressedAt) {
            const isRecent = Date.now() - this.altKeyPressedAt < ALT_KEY_TIMEOUT;
            this.altKeyPressedAt = 0;
            if (isRecent) return false;
        }

        // Check download state
        if (downloadItem.error ||
            downloadItem.state !== "in_progress" ||
            !/^(https?|s?ftp):/i.test(downloadItem.url)) {
            return false;
        }

        // Check extension ID
        if (downloadItem.byExtensionId === chrome.runtime.id) {
            return false;
        }

        // Check extension blacklist
        if (downloadItem.byExtensionId &&
            !config.allowedSites.includes(downloadItem.byExtensionId) &&
            (config.blockedSites.includes("*") ||
                config.blockedSites.includes(downloadItem.byExtensionId))) {
            return false;
        }

        const currentTabUrl = new URL(this.tabContext.url);
        const url = new URL(downloadItem.referrer || downloadItem.url);

        // Check whitelist
        for (const pattern of config.allowedSites) {
            if (this.#matchRule(currentTabUrl.hostname, pattern) ||
                this.#matchRule(url.hostname, pattern)) {
                return true;
            }
        }

        // Check blacklist
        for (const pattern of config.blockedSites) {
            if (this.#matchRule(currentTabUrl.hostname, pattern) ||
                this.#matchRule(url.hostname, pattern)) {
                return false;
            }
        }

        // Check file extension whitelist
        for (const ext of config.allowedExts) {
            if (downloadItem.filename.endsWith(ext) || ext === "*") {
                return true;
            }
        }

        // Check file extension blacklist
        for (const ext of config.blockedExts) {
            if (downloadItem.filename.endsWith(ext) || ext === "*") {
                return false;
            }
        }

        // Check file size
        const unitBase = Utils.getUnitBase();
        return downloadItem.fileSize >= config.fileSize * unitBase * unitBase;
    }

    /**
     * Match rule pattern
     */
    #matchRule(str, rule) {
        return new RegExp("^" + rule.replaceAll('*', '.*') + "$").test(str);
    }
}
