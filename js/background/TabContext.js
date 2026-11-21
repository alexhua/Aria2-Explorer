/**
 * TabContext - Single source of truth for the active tab and window context
 */
export class TabContext {
    #initialized = false;
    #hasUpdate = false;
    #readyPromise;

    constructor() {
        this.tabId = 0;
        this.windowId = 0;
        this.url = "about:blank";
        this.#readyPromise = this.#hydrate();
    }

    async #hydrate() {
        try {
            const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
            if (!this.#hasUpdate && activeTab) {
                this.update(activeTab);
            }
        } catch {
            // Ignore query failure and keep default context
        } finally {
            this.#initialized = true;
        }
        return this;
    }

    init() {
        return this.#readyPromise;
    }

    isReady() {
        return this.#initialized;
    }

    update(tab) {
        if (!tab) return;
        this.#hasUpdate = true;
        if (tab.id != null) this.tabId = tab.id;
        if (tab.windowId != null) this.windowId = tab.windowId;
        this.url = tab.url || tab.pendingUrl || "about:blank";
    }

    asTab() {
        return {
            id: this.tabId,
            windowId: this.windowId,
            url: this.url,
            active: true
        };
    }
}
