import DefaultConfigs from "../config.js";
import { ConfigService } from "../services/ConfigService.js";
import { ReviewPromptService } from "../services/ReviewPromptService.js";
import { UIController } from "./UIController.js";
import { RpcManager } from "./RpcManager.js";
import { WelcomeTour } from "./WelcomeTour.js";
import { HelpDialog } from "./HelpDialog.js";
import { ReviewDialog } from "./ReviewDialog.js";
import Utils from "../utils.js";
import Logger from "../logger.js";

/**
 * Options page app class
 */
class OptionsApp {
    #didShowConfirmOnSave = false;

    constructor() {
        // ConfigService is a singleton
        this.configService = ConfigService.getInstance();
        this.rpcManager = new RpcManager();
        this.uiController = new UIController(this.rpcManager);
        this.configUnsubscriber = null;
    }

    /**
     * Initialize the application
     */
    async init() {
        // Initialize configuration
        await this.configService.init();

        // Setup config change listener
        this.#setupConfigListener();

        // Initialize UI
        await this.uiController.init();

        // Bind button events
        this.#bindButtonEvents();

        // Setup dialogs
        HelpDialog.init();
        ReviewDialog.init();
    }

    /**
     * Setup configuration change listener
     */
    #setupConfigListener() {
        // Unsubscribe previous listener if exists
        if (this.configUnsubscriber) {
            this.configUnsubscriber();
        }

        // Subscribe to all config changes
        this.configUnsubscriber = this.configService.subscribe((changes, config, oldValues) => {
            Logger.log('[OptionsApp] Config changed:', ConfigService.redact(changes));

            // Update UI with new config
            this.uiController.updateUI(config);

            // Handle RPC list changes
            if (changes.rpcList) {
                const oldList = oldValues ? oldValues.rpcList : undefined;
                if (this.#isRpcListChanged(oldList, changes.rpcList)) {
                    Logger.log('[OptionsApp] RPC list changed, calling updateAriaNgRpc');
                    this.#updateAriaNgRpc(changes.rpcList);
                }
            }
        });
    }

    /**
     * Bind button events
     */
    #bindButtonEvents() {
        // Helper: bind event, using cloneNode to clear any previous listeners
        const bind = (sel, type, fn) => {
            const el = document.querySelector(sel);
            if (!el) return;
            const fresh = el.cloneNode(true);
            el.replaceWith(fresh);
            fresh.addEventListener(type, fn);
        };

        // Save button
        bind("#save", "click", async () => {
            const hasInvalidInput = Boolean(document.querySelector(".is-invalid"));
            this.#didShowConfirmOnSave = false;

            const formData = this.uiController.collectFormData();
            const saved = await this.configService.set(formData);
            this.uiController.showSaveSuccess();

            if (saved && !hasInvalidInput && !this.#didShowConfirmOnSave) {
                ReviewDialog.scheduleCheck();
            }
        });

        // Reset button
        bind("#reset", "click", async () => {
            if (!confirm(chrome.i18n.getMessage("ResetSettingsDes"))) return;
            await this.configService.reset();
            this.uiController.captureSnapshot();
        });

        // Upload button
        bind("#upload", "click", async () => {
            const result = await this.#uploadConfig();
            this.uiController.showResult(
                "sync-result",
                result.message,
                result.success,
                result.success ? 2000 : 5000
            );
        });

        // Download button
        bind("#download", "click", async () => {
            const result = await this.#downloadConfig();
            this.uiController.showResult(
                "sync-result",
                result.message,
                result.success,
                result.success ? 2000 : 5000
            );
        });

        // Export button
        bind("#exportConfig", "click", async () => {
            const exportData = JSON.parse(this.configService.export());
            Object.assign(exportData, await ReviewPromptService.getExportMeta());
            const json = JSON.stringify(exportData, null, 2);
            this.#downloadFile(json, `aria2-explorer-config-${new Date().toISOString().slice(0, 10)}.json`);
            this.uiController.showResult(
                "import-export-result",
                chrome.i18n.getMessage("exportConfigSuccess"),
                true,
                2000
            );
        });

        // Import button -- trigger hidden file input
        bind("#importConfig", "click", () => {
            document.querySelector("#configFileInput").click();
        });

        // File input change
        bind("#configFileInput", "change", async (event) => {
            const file = event.target.files[0];
            if (!file) return;

            try {
                const text = await file.text();

                if (!confirm(chrome.i18n.getMessage("importConfigConfirm"))) {
                    event.target.value = "";
                    return;
                }

                const parsed = JSON.parse(text);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    throw new TypeError("Invalid config format");
                }
                const reviewMeta = {
                    noReviewPrompt: parsed.noReviewPrompt,
                    installedAt: parsed.installedAt
                };
                delete parsed.noReviewPrompt;
                delete parsed.installedAt;

                this.#applyAriaNgOptions(parsed);
                const success = await this.configService.set(parsed);
                if (success) {
                    await ReviewPromptService.onConfigRestored(reviewMeta);
                }

                this.uiController.showResult(
                    "import-export-result",
                    success ? chrome.i18n.getMessage("importConfigSuccess") : chrome.i18n.getMessage("importConfigFailed"),
                    success,
                    success ? 2000 : 5000
                );

            } catch (error) {
                Logger.error("Import error:", error);
                this.uiController.showResult(
                    "import-export-result",
                    chrome.i18n.getMessage("importConfigFailed") + `: ${error.message}`,
                    false,
                    5000
                );
            }

            event.target.value = "";
        });
    }

    /**
     * Upload config to cloud
     */
    async #uploadConfig() {
        const config = this.configService.get();

        // Add AriaNG options
        try {
            const ariaNgOptionsValue = localStorage.getItem("AriaNg.Options");
            if (ariaNgOptionsValue) {
                config.ariaNgOptions = JSON.parse(ariaNgOptionsValue);
            }
        } catch {
            Logger.warn("Upload: Local AriaNG options is invalid");
        }

        // Check RPC list validity
        if (!config.rpcList || !config.rpcList.length) {
            const str = chrome.i18n.getMessage("uploadConfigWarn");
            if (!confirm(str)) {
                return { success: false };
            }
        }

        // Attach review prompt metadata without polluting DefaultConfigs
        Object.assign(config, await ReviewPromptService.getExportMeta());

        try {
            await chrome.storage.sync.set(config);
            return {
                success: true,
                message: chrome.i18n.getMessage("uploadConfigSucceed")
            };
        } catch (error) {
            let message = error.message;
            if (message.includes("QUOTA_BYTES_PER_ITEM")) {
                message = "Exceeded Quota (8KB). Please refine the Aria2 BT trackers.";
            }
            return {
                success: false,
                message: chrome.i18n.getMessage("uploadConfigFailed") + ` (${message})`
            };
        }
    }

    /**
     * Download config from cloud
     */
    async #downloadConfig() {
        try {
            const raw = await chrome.storage.sync.get();
            const configs = {};
            for (const key of Object.keys(DefaultConfigs)) {
                if (key in raw) {
                    configs[key] = raw[key];
                }
            }

            if (Object.keys(configs).length === 0) {
                throw new TypeError("Invalid extension configs");
            }

            // Handle AriaNG options
            this.#applyAriaNgOptions(configs);

            const success = await this.configService.set(configs);
            if (!success) {
                throw new TypeError("Invalid extension configs");
            }

            await ReviewPromptService.onConfigRestored({
                noReviewPrompt: raw.noReviewPrompt,
                installedAt: raw.installedAt
            });

            return {
                success: true,
                message: chrome.i18n.getMessage("downloadConfigSucceed")
            };
        } catch (error) {
            return {
                success: false,
                message: chrome.i18n.getMessage("downloadConfigFailed")
            };
        }
    }

    /**
     * Sync AriaNG options to localStorage and keep normalized object for chrome.storage.local
     */
    #applyAriaNgOptions(configs) {
        if (!configs || typeof configs !== 'object') {
            return;
        }
        if (configs.ariaNgOptions == null) {
            delete configs.ariaNgOptions;
            return;
        }
        try {
            const obj = typeof configs.ariaNgOptions === 'string'
                ? JSON.parse(configs.ariaNgOptions)
                : configs.ariaNgOptions;
            if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
                throw new TypeError("Invalid AriaNG options object");
            }
            localStorage.setItem('AriaNg.Options', JSON.stringify(obj));
            configs.ariaNgOptions = obj;
        } catch {
            Logger.warn("Options: AriaNG options is invalid");
            delete configs.ariaNgOptions;
        }
    }

    /**
     * Download file
     */
    #downloadFile(content, filename) {
        const blob = new Blob([content], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }

    /**
     * Check if RPC list changed
     */
    #isRpcListChanged(oldList, newList) {
        if (!oldList && !newList) return false;
        if (!oldList || !newList) return true;
        if (oldList.length !== newList.length) return true;

        for (let i in newList) {
            if (newList[i].name !== oldList[i].name ||
                newList[i].url !== oldList[i].url ||
                (newList[i].username || '') !== (oldList[i].username || '') ||
                (newList[i].password || '') !== (oldList[i].password || '') ||
                (newList[i].pattern === '*' && oldList[i].pattern !== '*')) {
                return true;
            }
        }

        return false;
    }

    /**
     * Update AriaNG RPC config
     */
    #updateAriaNgRpc(rpcList) {
        const AriaNgOptionsKey = "AriaNg.Options";
        let oldAriaNgOptions = localStorage[AriaNgOptionsKey];
        let ariaNgOptions = null;

        try {
            ariaNgOptions = JSON.parse(oldAriaNgOptions);
        } catch (error) {
            Logger.warn("The stored AriaNG options is null or invalid.");
        }

        if (Utils.exportRpcToAriaNg) {
            const newAriaNgOptions = JSON.stringify(Utils.exportRpcToAriaNg(rpcList, ariaNgOptions));
            const str = chrome.i18n.getMessage("OverwriteAriaNgRpcWarn");

            if (newAriaNgOptions !== oldAriaNgOptions) {
                this.#didShowConfirmOnSave = true;
                ReviewDialog.cleanup();
                if (confirm(str)) {
                    localStorage[AriaNgOptionsKey] = newAriaNgOptions;
                }
            }
        }
    }

    /**
     * Cleanup resources
     */
    cleanup() {
        // Cleanup config listener
        if (this.configUnsubscriber) {
            this.configUnsubscriber();
            this.configUnsubscriber = null;
        }

        // Cleanup review dialog timer
        ReviewDialog.cleanup();

        // Cleanup UI controller
        if (this.uiController) {
            this.uiController.cleanup();
        }

        Logger.log('[OptionsApp] Cleanup completed');
    }
}

// Create and initialize the application
const app = new OptionsApp();

window.onload = () => {
    app.init().then(() => {
        WelcomeTour.check();
        ReviewDialog.checkPreview();
    }).catch(error => {
        Logger.error("Failed to initialize options page:", error);
    });
};

window.onbeforeunload = () => {
    app.cleanup();
};