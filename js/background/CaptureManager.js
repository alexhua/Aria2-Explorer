/**
 * CaptureManager - Handles download capture logic
 */
import Utils from "../utils.js";
import { IconManager } from "../IconUtils/IconManager.js";
import { ConfigService } from "../services/ConfigService.js";

const ALT_KEY_TIMEOUT = 8000;

export class CaptureManager {
    constructor(downloadManager) {
        this.configService = ConfigService.getInstance();
        this.downloadManager = downloadManager;
        this.altKeyPressedAt = 0;
        this.currentTabUrl = null;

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
     * Set current tab URL
     */
    setCurrentTabUrl(url) {
        this.currentTabUrl = url || "about:blank";
    }

    /**
     * Capture download listener (synchronous entry to conform to Chrome event dispatch)
     */
    captureDownload(downloadItem, suggest) {
        if (!this.configService.isReady() || this.currentTabUrl === null) {
            this.#handleColdStartCapture(downloadItem, suggest);
            return true;
        }

        // Browser will auto-invoke suggest() after sync return; omit to preserve last save dir and let cancel precede
        this.#processCapture(downloadItem);
    }

    /**
     * Handle cold-start download capture while keeping filename determination open
     */
    async #handleColdStartCapture(downloadItem, suggest) {
        try {
            await Promise.all([
                this.configService.init(),
                this.currentTabUrl === null && chrome.tabs.query({ active: true, lastFocusedWindow: true })
                    .then(([tab]) => {
                        if (this.currentTabUrl === null) {
                            this.setCurrentTabUrl(tab?.url);
                        }
                    })
                    .catch(() => {
                        if (this.currentTabUrl === null) {
                            this.setCurrentTabUrl(null);
                        }
                    })
            ]);
            // Trigger cancel() synchronously inside #processCapture before releasing suggest()
            this.#processCapture(downloadItem);
        } catch {
            // Fall back to browser download on hydration or evaluation error
        } finally {
            suggest();
        }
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

        const currentTabUrl = new URL(this.currentTabUrl || "about:blank");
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
        return downloadItem.fileSize >= config.fileSize * 1024 * 1024;
    }

    /**
     * Match rule pattern
     */
    #matchRule(str, rule) {
        return new RegExp("^" + rule.replaceAll('*', '.*') + "$").test(str);
    }
}
