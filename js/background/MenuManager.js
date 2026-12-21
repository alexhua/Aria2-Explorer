/**
 * MenuManager - Manages context menus via a permanent static skeleton,
 * parent-cascaded dynamic subtrees, and probe-based self-healing.
 */
import exportAllLinks from "../content/exportAll.js";
import Logger from "../logger.js";
import Utils from "../utils.js";
import { ConfigService } from "../services/ConfigService.js";

const LEGACY_MENU_IDS = ["MENU_START_ARIA2", "MENU_OPEN_WEB_UI"];

export class MenuManager {
    #task = Promise.resolve();

    constructor(tabContext, downloadManager, uiManager) {
        this.configService = ConfigService.getInstance();
        this.tabContext = tabContext;
        this.downloadManager = downloadManager;
        this.uiManager = uiManager;
        this.lastHostname = "";
    }

    /**
     * Serialize structural menu operations to avoid concurrent interleaving
     */
    #enqueue(fn) {
        const run = this.#task.then(fn);
        this.#task = run.catch(() => { });
        return run;
    }

    /**
     * Remove deprecated menu IDs from previous extension versions without calling global removeAll()
     * (global removeAll() in Chrome also wipes active incognito menus in split mode)
     */
    cleanLegacyMenus() {
        return this.#enqueue(async () => {
            await Promise.all(LEGACY_MENU_IDS.map(id => this.#removeSilent(id)));
        });
    }

    /**
     * Verify menus exist via a callback-based static probe (works across all Chrome versions);
     * rebuild only if absent (e.g. incognito window launch, install/update, or extension re-enable).
     * @returns {Promise<boolean>} true if menus were freshly created
     */
    ensureMenus() {
        return this.#enqueue(async () => {
            const config = this.configService.get();
            try {
                await this.#updateMenu("MENU_CAPTURE_DOWNLOAD", {
                    checked: Boolean(config.integration)
                });
                this.#syncWebsiteFilterTitles(this.tabContext.asTab(), true);
                return false;
            } catch {
                await this.#createAllMenus();
                return true;
            }
        });
    }

    /**
     * Reconcile static action menu properties in place and sync dynamic subtrees/export menus.
     * Falls back to full creation if static items are missing.
     */
    syncMenus() {
        return this.#enqueue(async () => {
            const config = this.configService.get();
            try {
                await Promise.all([
                    this.#updateMenu("MENU_CAPTURE_DOWNLOAD", { checked: Boolean(config.integration) }),
                    this.#updateMenu("MENU_MONITOR_ARIA2", { checked: Boolean(config.monitorAria2) }),
                    this.#updateMenu("MENU_LAUNCH_ARIA2", { title: this.#getLaunchMenuTitle(config) })
                ]);
            } catch {
                await this.#createAllMenus();
                return;
            }

            await this.#syncRpcListMenu(config);
            await this.#syncExportAllMenu(config);
            await this.#syncExportMenus(config);
            this.#syncWebsiteFilterTitles(this.tabContext.asTab(), true);
        });
    }

    /**
     * Sync page "Export all links" menu item based on exportAll config
     */
    syncExportAll() {
        return this.#enqueue(() => this.#syncExportAllMenu(this.configService.get()));
    }

    /**
     * Update a checkbox menu item's checked state
     */
    updateChecked(menuId, checked) {
        return this.#updateMenu(menuId, { checked: Boolean(checked) })
            .catch(error => Logger.warn(`Menu item ${menuId} not found:`, error));
    }

    /**
     * Update website filter menu titles based on active tab
     * @param {Object} tab - Active tab object
     * @param {boolean} [force=false] - Force update even if hostname hasn't changed
     */
    updateOptionMenu(tab, force = false) {
        this.#syncWebsiteFilterTitles(tab, force);
    }

    /**
     * Create full static action skeleton and dynamic menus idempotently
     */
    async #createAllMenus() {
        const config = this.configService.get();
        const hostname = this.#getHostname(this.tabContext.url);
        this.lastHostname = hostname;
        const { allowTitle, blockTitle } = this.#getWebsiteFilterTitles(config, hostname);

        const staticItems = [
            {
                type: "checkbox",
                checked: Boolean(config.integration),
                id: "MENU_CAPTURE_DOWNLOAD",
                title: '📥 ' + chrome.i18n.getMessage("downloadCaptureStr"),
                contexts: ["action"]
            },
            {
                type: "checkbox",
                checked: Boolean(config.monitorAria2),
                id: "MENU_MONITOR_ARIA2",
                title: '🩺 ' + chrome.i18n.getMessage("monitorAria2Str"),
                contexts: ["action"]
            },
            {
                type: "separator",
                id: "MENU_SEPARATOR",
                contexts: ["action"]
            },
            {
                type: "normal",
                id: "MENU_LAUNCH_ARIA2",
                title: this.#getLaunchMenuTitle(config),
                contexts: ["action"]
            },
            {
                type: "normal",
                id: "MENU_WEBSITE_FILTER",
                title: '🔛 ' + chrome.i18n.getMessage("websiteFilterStr"),
                contexts: ["action"]
            },
            {
                type: "normal",
                id: "MENU_UPDATE_ALLOW_SITE",
                parentId: "MENU_WEBSITE_FILTER",
                title: allowTitle,
                contexts: ["action"]
            },
            {
                type: "normal",
                id: "MENU_UPDATE_BLOCK_SITE",
                parentId: "MENU_WEBSITE_FILTER",
                title: blockTitle,
                contexts: ["action"]
            }
        ];

        for (const props of staticItems) {
            await this.#createOrUpdate(props);
        }

        await this.#syncRpcListMenu(config);
        await this.#syncExportAllMenu(config);
        await this.#syncExportMenus(config);
    }

    /**
     * Rebuild the trailing RPC selector submenu via parent-cascaded removal
     */
    async #syncRpcListMenu(config) {
        await this.#removeSilent("MENU_RPC_LIST");

        const rpcOptions = [];
        for (let i = 0; i < config.rpcList.length; i++) {
            const rpc = config.rpcList[i];
            if (!rpc.pattern || rpc.pattern === '*') {
                rpcOptions.push({ id: i, name: rpc.name, checked: rpc.pattern === '*' });
            }
        }
        if (rpcOptions.length === 0) return;

        await this.#createOrUpdate({
            type: "normal",
            id: "MENU_RPC_LIST",
            title: '🔘 ' + chrome.i18n.getMessage("selectDefaultRpcStr"),
            contexts: ["action"]
        });

        for (const item of rpcOptions) {
            await this.#createOrUpdate({
                type: "radio",
                checked: item.checked,
                id: "MENU_RPC_LIST-" + item.id,
                parentId: "MENU_RPC_LIST",
                title: item.name,
                contexts: ["action"]
            });
        }
    }

    /**
     * Create or remove the page "Export all links" item
     */
    async #syncExportAllMenu(config) {
        if (!config.exportAll) {
            await this.#removeSilent("MENU_EXPORT_ALL");
            return;
        }
        await this.#createOrUpdate({
            id: "MENU_EXPORT_ALL",
            title: chrome.i18n.getMessage("exportAllDes"),
            contexts: ['page']
        });
    }

    /**
     * Rebuild link/selection export menu with a single mutually-exclusive top-level item:
     * flat MENU_EXPORT_TO for single target, or active 2-level MENU_EXPORT_GROUP for multiple RPCs.
     */
    async #syncExportMenus(config) {
        await this.#removeSilent("MENU_EXPORT_TO");
        await this.#removeSilent("MENU_EXPORT_GROUP");

        if (!config.contextMenus) return;

        const strExport = chrome.i18n.getMessage("contextmenuTitle");
        if (config.askBeforeExport || config.rpcList.length === 1) {
            const title = config.askBeforeExport
                ? strExport + chrome.i18n.getMessage("mainUI")
                : strExport + config.rpcList[0].name + '  📥';

            await this.#createOrUpdate({
                id: "MENU_EXPORT_TO",
                title,
                contexts: ['link', 'selection']
            });
            return;
        }

        if (config.rpcList.length === 0) return;

        await this.#createOrUpdate({
            id: "MENU_EXPORT_GROUP",
            title: chrome.i18n.getMessage("appName"),
            contexts: ['link', 'selection']
        });

        for (let i = 0; i < config.rpcList.length; i++) {
            await this.#createOrUpdate({
                id: "MENU_EXPORT_TO-" + i,
                parentId: "MENU_EXPORT_GROUP",
                title: '📥 ' + strExport + config.rpcList[i].name,
                contexts: ['link', 'selection']
            });
        }
    }

    /**
     * Promise wrapper over callback-based chrome.contextMenus.update (reliable on all Chrome 116+ versions)
     */
    #updateMenu(menuId, updateProperties) {
        return new Promise((resolve, reject) => {
            chrome.contextMenus.update(menuId, updateProperties, () => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else {
                    resolve();
                }
            });
        });
    }

    /**
     * Create menu item, falling back to update if it already exists
     */
    #createOrUpdate(createProperties) {
        return new Promise((resolve) => {
            chrome.contextMenus.create(createProperties, () => {
                if (chrome.runtime.lastError) {
                    const { id, ...updateProps } = createProperties;
                    this.#updateMenu(id, updateProps)
                        .catch(() => { })
                        .finally(resolve);
                    return;
                }
                resolve();
            });
        });
    }

    /**
     * Remove a menu item (and any descendants) silently
     */
    #removeSilent(menuId) {
        return new Promise((resolve) => {
            chrome.contextMenus.remove(menuId, () => {
                // Read lastError to suppress unchecked runtime warning when item does not exist
                void chrome.runtime.lastError;
                resolve();
            });
        });
    }

    #isLocalWindowsRpc(rpcList) {
        const defaultRpc = Utils.compactRpcList(rpcList)[0];
        return Utils.getPlatform() === "Windows" && Boolean(defaultRpc && Utils.isLocalhost(defaultRpc.url));
    }

    #getLaunchMenuTitle(config) {
        return this.#isLocalWindowsRpc(config.rpcList)
            ? '⚡️ ' + chrome.i18n.getMessage("startAria2Str")
            : '🪟 ' + chrome.i18n.getMessage("openWebUIStr");
    }

    #getHostname(rawUrl) {
        try {
            return new URL(rawUrl || "about:blank").hostname;
        } catch {
            return "";
        }
    }

    #getWebsiteFilterTitles(config, hostname) {
        const allowed = new Set(config.allowedSites).has(hostname);
        const blocked = new Set(config.blockedSites).has(hostname);
        return {
            allowTitle: '✅ ' + chrome.i18n.getMessage(allowed ? "removeFromWhiteListStr" : "addToWhiteListStr"),
            blockTitle: '🚫 ' + chrome.i18n.getMessage(blocked ? "removeFromBlackListStr" : "addToBlackListStr")
        };
    }

    #syncWebsiteFilterTitles(tab, force = false) {
        if (!tab?.active) {
            if (!tab) {
                Logger.warn("Could not get active tab, update option menu failed.");
            }
            return;
        }

        const hostname = this.#getHostname(tab.url);
        if (!force && hostname === this.lastHostname) {
            return;
        }
        this.lastHostname = hostname;

        const { allowTitle, blockTitle } = this.#getWebsiteFilterTitles(this.configService.get(), hostname);
        this.#updateMenu("MENU_UPDATE_ALLOW_SITE", { title: allowTitle }).catch(() => { });
        this.#updateMenu("MENU_UPDATE_BLOCK_SITE", { title: blockTitle }).catch(() => { });
    }

    /**
     * Handle menu click
     */
    async handleMenuClick(info, tab) {
        switch (true) {
            case info.menuItemId === "MENU_LAUNCH_ARIA2":
                if (this.#isLocalWindowsRpc(this.configService.get('rpcList'))) {
                    await chrome.tabs.create({ url: chrome.runtime.getURL('aria2.html') });
                } else {
                    await this.uiManager.launchUI(tab);
                }
                break;

            case info.menuItemId === "MENU_CAPTURE_DOWNLOAD":
                await this.configService.set({ integration: info.checked });
                break;

            case info.menuItemId === "MENU_MONITOR_ARIA2":
                await this.configService.set({ monitorAria2: info.checked });
                break;

            case info.menuItemId === "MENU_UPDATE_BLOCK_SITE":
                await this.#toggleSiteFilter(tab, 'blockedSites');
                break;

            case info.menuItemId === "MENU_UPDATE_ALLOW_SITE":
                await this.#toggleSiteFilter(tab, 'allowedSites');
                break;

            case info.menuItemId.startsWith("MENU_RPC_LIST-"):
                await this.#handleRpcListClick(info.menuItemId);
                break;

            case info.menuItemId.startsWith("MENU_EXPORT_TO"):
                await this.#handleExportClick(info, tab);
                break;

            case info.menuItemId === "MENU_EXPORT_ALL":
                await this.#handleExportAll(info, tab);
                break;
        }
    }

    /**
     * Toggle active tab's hostname in allowedSites or blockedSites
     */
    async #toggleSiteFilter(tab, configKey) {
        if (!tab?.active || !tab.url || tab.url.startsWith("chrome")) return;

        const hostname = this.#getHostname(tab.url);
        if (!hostname) return;

        const sitesSet = new Set(this.configService.get(configKey));
        if (sitesSet.has(hostname)) {
            sitesSet.delete(hostname);
        } else {
            sitesSet.add(hostname);
        }

        await this.configService.set({ [configKey]: Array.from(sitesSet) });
    }

    /**
     * Handle RPC list click
     */
    async #handleRpcListClick(menuItemId) {
        const rpcList = structuredClone(this.configService.get('rpcList'));
        const id = Number(menuItemId.split('-')[1]);
        if (!rpcList[id]) return;

        for (const rpc of rpcList) {
            if (rpc.pattern === '*') rpc.pattern = '';
        }

        rpcList[id].pattern = '*';
        await this.configService.set({ rpcList });
    }

    /**
     * Handle export click
     */
    async #handleExportClick(info, tab) {
        const config = this.configService.get();
        const url = info.linkUrl || info.selectionText;
        const referrer = info.frameUrl || info.pageUrl;
        const downloadItem = {
            url,
            referrer,
            topLevelUrl: tab?.url || info.pageUrl || '',
            filename: '',
            incognito: tab.incognito
        };

        if (config.askBeforeExport) {
            const rpcItem = this.downloadManager.getRpcServer(downloadItem.url);
            downloadItem.dir = rpcItem.location;
            downloadItem.id = tab.id;
            await this.uiManager.launchUI(downloadItem);
        } else {
            const id = info.menuItemId.includes('-') ? Number(info.menuItemId.split('-')[1]) : 0;
            const rpcItem = config.rpcList[id] || config.rpcList[0];
            if (!rpcItem) return;
            downloadItem.dir = rpcItem.location;
            await this.downloadManager.send2Aria(downloadItem, rpcItem);
        }
    }

    /**
     * Handle export all
     */
    async #handleExportAll(info, tab) {
        if (!tab?.url || tab.url.startsWith("chrome")) return;

        const config = this.configService.get();
        await chrome.scripting.executeScript({
            target: {
                tabId: tab.id,
                allFrames: !info.frameId,
                frameIds: info.frameId ? [info.frameId] : undefined
            },
            func: exportAllLinks,
            args: [config.allowedExts, config.blockedExts]
        });
    }
}
