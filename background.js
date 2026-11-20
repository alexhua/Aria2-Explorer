/**
 * Background Service Worker - Main entry point
 */
import Logger from "./js/logger.js";
import ContextMenu from "./js/contextMenu.js";
import { ConfigService } from "./js/services/ConfigService.js";
import { DownloadManager } from "./js/background/DownloadManager.js";
import { CaptureManager } from "./js/background/CaptureManager.js";
import { MonitorManager } from "./js/background/MonitorManager.js";
import { NotificationManager } from "./js/background/NotificationManager.js";
import { MenuManager } from "./js/background/MenuManager.js";
import { UIManager } from "./js/background/UIManager.js";
import { EventHandler } from "./js/background/EventHandler.js";
import { IconManager } from "./js/IconUtils/IconManager.js";

/**
 * Application class - Manages all modules
 */
class Application {
    constructor() {
        this.managers = {};
        this.initialized = false;

        // 1. Synchronously create context menu and config instances
        const contextMenus = new ContextMenu();
        const configService = ConfigService.getInstance();

        // 2. Synchronously create all managers
        const notificationManager = new NotificationManager();
        const monitorManager = new MonitorManager(notificationManager);
        const uiManager = new UIManager();
        const downloadManager = new DownloadManager(uiManager, notificationManager);
        const captureManager = new CaptureManager(downloadManager);
        const menuManager = new MenuManager(contextMenus, downloadManager, uiManager, monitorManager);

        // 3. Create event handler
        const eventHandler = new EventHandler({
            configService,
            contextMenus,
            downloadManager,
            captureManager,
            monitorManager,
            notificationManager,
            menuManager,
            uiManager
        });

        // Save manager references
        this.managers = {
            configService,
            contextMenus,
            downloadManager,
            captureManager,
            monitorManager,
            notificationManager,
            menuManager,
            uiManager,
            eventHandler
        };

        // 4. Synchronously register all core event listeners in Turn 0 (MV3 requirement)
        this.#setupInstallListener();
        eventHandler.registerAll();

        // 5. Setup reactive configuration listeners
        this.#setupConfigListeners();
    }

    /**
     * Initialize asynchronous states (UI, monitoring, dynamic scripts)
     */
    async init() {
        if (this.initialized) return;

        // 1. Ensure configuration is fully hydrated from storage
        const config = await this.managers.configService.init();

        // 2. Reconcile baseline states in topological order
        this.#syncCaptureState(config.integration);
        this.managers.monitorManager.initRemoteAria2List();
        this.#syncMonitorState(config.monitorAria2);
        await this.#setupInitialUIState(config);
        await this.managers.eventHandler.initClickChecker();

        this.initialized = true;
        Logger.log("Aria2 Explorer initialized successfully");
    }

    /**
     * Handle installed event
     */
    #setupInstallListener() {
        chrome.runtime.onInstalled.addListener((details) => {
            if (details.reason === "install") {
                const url = chrome.runtime.getURL("options.html?welcome");
                chrome.tabs.create({ url });
            } else if (details.reason === "update") {
                // Can add update notification here
            }
        });
    }

    /**
     * Setup configuration change listeners
     * Handles service-level side effects (menu-specific effects are handled inside MenuManager)
     */
    #setupConfigListeners() {
        const configService = this.managers.configService;

        // Listen for integration (download capture) changes
        configService.subscribe('integration', (value) => {
            Logger.log('[App] Integration changed to:', value);
            this.#syncCaptureState(value);
        });

        // Listen for monitorAria2 changes
        configService.subscribe('monitorAria2', (value) => {
            Logger.log('[App] MonitorAria2 changed to:', value);
            this.#syncMonitorState(value);
        });

        // Listen for allowNotification changes
        configService.subscribe('allowNotification', (value) => {
            Logger.log('[App] AllowNotification changed to:', value);
            this.managers.monitorManager.processMessageHandlers(value);
        });

        // Listen for webUIOpenStyle changes
        configService.subscribe('webUIOpenStyle', async (value) => {
            Logger.log('[App] WebUIOpenStyle changed to:', value);
            await this.managers.uiManager.syncOpenStyle(value);
        });

        // Listen for iconOffStyle changes
        configService.subscribe('iconOffStyle', (value) => {
            Logger.log('[App] IconOffStyle changed to:', value);
            if (!configService.get('integration')) {
                IconManager.turnOff(value);
            }
        });

        // Listen for click checker related config changes
        configService.subscribe(async (changes) => {
            if ('integration' in changes || 'captureMagnet' in changes || 'checkClick' in changes) {
                Logger.log('[App] ClickChecker config changed');
                await this.managers.eventHandler.initClickChecker();
            }
        });

        // Listen for RPC list changes to refresh monitor (Aria2 connection pool).
        // Note: MenuManager also subscribes to rpcList independently for rebuilding UI context menus.
        configService.subscribe('rpcList', () => {
            Logger.log('[App] Refreshing remote Aria2 list due to rpcList change');
            this.managers.monitorManager.initRemoteAria2List();
        });
    }

    /**
     * Reconcile download capture state
     */
    #syncCaptureState(integration) {
        if (integration) {
            this.managers.captureManager.enable();
        } else {
            this.managers.captureManager.disable();
        }
    }

    /**
     * Reconcile Aria2 monitor state
     */
    #syncMonitorState(monitorAria2) {
        if (monitorAria2) {
            this.managers.monitorManager.enable();
        } else {
            this.managers.monitorManager.disable();
        }
    }

    /**
     * Setup initial UI state
     */
    async #setupInitialUIState(config) {
        // Sync active tab context before building menus
        const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (activeTab) {
            const url = activeTab.url || "about:blank";
            this.managers.uiManager.setCurrentTabId(activeTab.id);
            this.managers.uiManager.setCurrentWindowId(activeTab.windowId);
            this.managers.captureManager.setCurrentTabUrl(url);
            this.managers.menuManager.setCurrentTabUrl(url);
        }

        await this.managers.uiManager.syncOpenStyle(config.webUIOpenStyle);
        await this.managers.menuManager.createAllMenus();
    }
}

// Create and initialize application
const app = new Application();
app.init().catch(error => {
    Logger.error("Failed to initialize Aria2 Explorer:", error);
});
