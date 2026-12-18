/**
 * Background Service Worker - Main entry point and orchestrator
 */
import Logger from "./js/logger.js";
import { ConfigService } from "./js/services/ConfigService.js";
import { ReviewPromptService } from "./js/services/ReviewPromptService.js";
import { TabContext } from "./js/background/TabContext.js";
import { DownloadManager } from "./js/background/DownloadManager.js";
import { CaptureManager } from "./js/background/CaptureManager.js";
import { MonitorManager } from "./js/background/MonitorManager.js";
import { NotificationManager } from "./js/background/NotificationManager.js";
import { MenuManager } from "./js/background/MenuManager.js";
import { UIManager } from "./js/background/UIManager.js";
import { EventHandler } from "./js/background/EventHandler.js";
import { IconManager } from "./js/IconUtils/IconManager.js";

const SESSION_INIT_KEY = 'appSessionReady';

/**
 * Application class - Wires modules, Turn 0 listeners, and unified lifecycle reconciliation
 */
class Application {
    #needsMenuSync = false;

    constructor() {
        this.initialized = false;

        // 1. Synchronously create infrastructure layer (parallel hydration starts here)
        const configService = ConfigService.getInstance();
        const tabContext = new TabContext();
        const ready = Promise.all([configService.init(), tabContext.init()]);
        // Suppress unhandled rejection on the shared barrier; callers handle failures explicitly
        ready.catch(() => { });
        this.runtime = {
            isReady: () => configService.isReady() && tabContext.isReady(),
            ready
        };

        // 2. Synchronously create business managers
        const notificationManager = new NotificationManager();
        const monitorManager = new MonitorManager(notificationManager);
        const uiManager = new UIManager(tabContext);
        const downloadManager = new DownloadManager(uiManager, notificationManager);
        const captureManager = new CaptureManager(downloadManager, tabContext, this.runtime);
        const menuManager = new MenuManager(tabContext, downloadManager, uiManager);

        this.managers = {
            configService,
            tabContext,
            downloadManager,
            captureManager,
            monitorManager,
            notificationManager,
            menuManager,
            uiManager
        };

        // 3. Register all native Chrome event listeners synchronously in Turn 0 (MV3 requirement)
        const eventHandler = new EventHandler(this.managers, this.runtime);
        this.managers.eventHandler = eventHandler;
        this.#setupInstallListener();
        eventHandler.registerAll();
    }

    /**
     * Single reconciliation path after parallel hydration completes
     */
    async init() {
        if (this.initialized) return;

        // 1. Wait for config and active tab context together
        await this.runtime.ready;
        const config = this.managers.configService.get();
        const hadBootChanges = this.managers.configService.hadBootChanges();

        // 2. Attach in-memory config subscriptions after baseline hydration to avoid startup races
        this.#setupConfigListeners();

        // 3. Reconcile ephemeral SW runtime states
        this.#syncCaptureState(config.integration);
        if (config.monitorAria2) {
            this.#syncMonitorState(true);
        } else if (hadBootChanges) {
            // Clear stale badge/title/keepAwake if monitor was disabled while SW was asleep
            this.managers.monitorManager.disable();
        }

        // 4. Reconcile browser-persisted states.
        // Note: In Chrome, chrome.storage.session is shared across normal & split-incognito profiles,
        // so incognito always probes its own menu existence directly instead of reading SESSION_INIT_KEY.
        if (chrome.extension.inIncognitoContext) {
            if (hadBootChanges) {
                await Promise.all([
                    this.managers.uiManager.syncActionBehavior(config.webUIOpenStyle),
                    this.managers.menuManager.syncMenus()
                ]);
            } else {
                const created = await this.managers.menuManager.ensureMenus();
                if (created) {
                    await this.managers.uiManager.syncActionBehavior(config.webUIOpenStyle);
                }
            }
        } else {
            const { [SESSION_INIT_KEY]: sessionReady } = await chrome.storage.session.get(SESSION_INIT_KEY);
            const needSync = hadBootChanges || this.#needsMenuSync;
            if (!sessionReady || needSync) {
                await Promise.all([
                    this.managers.uiManager.syncActionBehavior(config.webUIOpenStyle),
                    this.managers.captureManager.syncClickChecker(),
                    this.managers.captureManager.syncStreamSniffer(),
                    needSync
                        ? this.managers.menuManager.syncMenus()
                        : this.managers.menuManager.ensureMenus()
                ]);
                await chrome.storage.session.set({ [SESSION_INIT_KEY]: true });
            } else {
                this.managers.menuManager.updateOptionMenu(this.managers.tabContext.asTab(), true);
            }
        }

        this.initialized = true;
        Logger.log("Aria2 Explorer initialized successfully");
    }

    /**
     * Handle install/update lifecycle events
     */
    #setupInstallListener() {
        chrome.runtime.onInstalled.addListener((details) => {
            if (chrome.extension.inIncognitoContext) return;

            if (details.reason === "install") {
                const url = chrome.runtime.getURL("options.html?welcome");
                chrome.tabs.create({ url });
            }

            if (details.reason === "install" || details.reason === "update") {
                ReviewPromptService.onInstalled(details.reason)
                    .catch(error => Logger.error('[App] Failed to initialize review prompt state:', error));

                // Clean deprecated menu IDs without calling global removeAll() (which wipes incognito menus)
                this.#needsMenuSync = true;
                chrome.storage.session.remove(SESSION_INIT_KEY).catch(() => { });
                const task = this.managers.menuManager.cleanLegacyMenus();
                const finalTask = this.initialized
                    ? task.then(() => this.managers.menuManager.syncMenus())
                    : task;
                finalTask.catch(error => Logger.error('[App] Failed to reconcile menus on install:', error));
            }

            if (details.reason === "update") {
                // Re-register dynamic content scripts after update so changed script definitions take effect
                this.runtime.ready
                    .then(() => this.managers.captureManager.resetContentScripts())
                    .catch(error => Logger.error('[App] Failed to reconcile content scripts on update:', error));
            }
        });
    }

    /**
     * Centralized configuration side-effect orchestration
     */
    #setupConfigListeners() {
        const configService = this.managers.configService;

        configService.subscribe('integration', (value) => {
            Logger.log('[App] Integration changed to:', value);
            this.#syncCaptureState(value);
            this.managers.menuManager.updateChecked("MENU_CAPTURE_DOWNLOAD", value);
        });

        configService.subscribe('webUIOpenStyle', async (value) => {
            Logger.log('[App] WebUIOpenStyle changed to:', value);
            await this.managers.uiManager.syncActionBehavior(value);
        });

        configService.subscribe('iconOffStyle', (value) => {
            Logger.log('[App] IconOffStyle changed to:', value);
            if (!configService.get('integration')) {
                IconManager.turnOff(value);
            }
        });

        configService.subscribe('exportAll', async (value) => {
            Logger.log('[App] ExportAll changed to:', value);
            await this.managers.menuManager.syncExportAll();
        });

        configService.subscribe('sniffStream', async (value) => {
            if (chrome.extension.inIncognitoContext) return;
            Logger.log('[App] SniffStream changed to:', value);
            await this.managers.captureManager.syncStreamSniffer();
        });

        configService.subscribe(async (changes) => {
            if ('monitorAria2' in changes) {
                Logger.log('[App] MonitorAria2 changed to:', changes.monitorAria2);
                this.#syncMonitorState(changes.monitorAria2);
                this.managers.menuManager.updateChecked("MENU_MONITOR_ARIA2", changes.monitorAria2);
            } else if (configService.get('monitorAria2')) {
                if ('rpcList' in changes) {
                    Logger.log('[App] Refreshing remote Aria2 list due to rpcList change');
                    this.managers.monitorManager.initRemoteAria2List();
                } else if ('monitorAll' in changes) {
                    Logger.log('[App] MonitorAll changed to:', changes.monitorAll);
                    this.managers.monitorManager.syncMonitorTargets();
                } else if ('allowNotification' in changes) {
                    Logger.log('[App] AllowNotification changed to:', changes.allowNotification);
                    this.managers.monitorManager.processMessageHandlers(changes.allowNotification);
                }
            }

            if ('rpcList' in changes || 'contextMenus' in changes || 'askBeforeExport' in changes) {
                Logger.log('[App] Syncing menus due to config changes');
                await this.managers.menuManager.syncMenus();
            } else if ('allowedSites' in changes || 'blockedSites' in changes) {
                this.managers.menuManager.updateOptionMenu(this.managers.tabContext.asTab(), true);
            }

            if (!chrome.extension.inIncognitoContext &&
                ('integration' in changes || 'captureMagnet' in changes || 'checkClick' in changes)) {
                Logger.log('[App] ClickChecker config changed');
                await this.managers.captureManager.syncClickChecker();
            }
        });
    }

    #syncCaptureState(integration) {
        if (integration) {
            this.managers.captureManager.enable();
        } else {
            this.managers.captureManager.disable();
        }
    }

    #syncMonitorState(monitorAria2) {
        if (monitorAria2) {
            this.managers.monitorManager.initRemoteAria2List();
            this.managers.monitorManager.enable();
        } else {
            this.managers.monitorManager.disable();
        }
    }
}

// Create and initialize application
const app = new Application();
app.init().catch(error => {
    Logger.error("Failed to initialize Aria2 Explorer:", error);
});
