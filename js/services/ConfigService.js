/**
 * ConfigService - Unified configuration management service
 * Singleton pattern with event-driven architecture
 */

import Logger from "../logger.js";
import DefaultConfigs from "../config.js";

// Custom value constraints beyond DefaultConfigs type checks
const VALUE_VALIDATORS = {
    fileSize: (v) => Number.isFinite(v) && v >= 0 && v <= 10000,
    colorModeId: (v) => Number.isInteger(v) && v >= 0 && v <= 2,
    webUIOpenStyle: (v) => ['tab', 'window', 'popup', 'sidePanel'].includes(v),
    iconOffStyle: (v) => ['Grey', 'Dark', 'Dusk'].includes(v),
    rpcList: (v) => Array.isArray(v) && v.every(rpc => rpc && typeof rpc === 'object' && rpc.url && rpc.name)
};

export class ConfigService {
    static #instance = null;
    #pendingChanges = null;
    #hadBootChanges = false;

    constructor() {
        if (ConfigService.#instance) {
            return ConfigService.#instance;
        }

        this.config = structuredClone(DefaultConfigs);
        this.listeners = new Map(); // key -> Set<listener>
        this.globalListeners = new Set();
        this.initialized = false;

        this.#setupStorageListener();
        this.readyPromise = this.#hydrate();

        ConfigService.#instance = this;
    }

    /**
     * Return a copy of config data with RPC basic auth passwords masked, for logging
     * @param {Object} data - Full config or a subset containing rpcList
     * @returns {Object}
     */
    static redact(data) {
        if (!Array.isArray(data?.rpcList)) return data;
        const rpcList = data.rpcList.map(rpc => rpc?.password ? { ...rpc, password: '***' } : rpc);
        return { ...data, rpcList };
    }

    /**
     * Get singleton instance
     */
    static getInstance() {
        if (!ConfigService.#instance) {
            ConfigService.#instance = new ConfigService();
        }
        return ConfigService.#instance;
    }

    /**
     * Internal hydration from storage
     */
    async #hydrate() {
        try {
            const data = await chrome.storage.local.get(Object.keys(DefaultConfigs));
            this.config = { ...structuredClone(DefaultConfigs), ...data };

            // Merge any storage changes that arrived while hydration was in flight
            const pending = this.#pendingChanges;
            this.#pendingChanges = null;

            if (pending) {
                for (const [key, newValue] of Object.entries(pending)) {
                    if (!(key in DefaultConfigs)) continue;
                    this.#hadBootChanges = true;
                    this.config[key] = newValue === undefined
                        ? structuredClone(DefaultConfigs[key])
                        : newValue;
                }
            }

            this.initialized = true;
            Logger.log('[ConfigService] Hydrated config from storage:', ConfigService.redact(this.config));

            return { ...this.config };
        } catch (error) {
            Logger.error('[ConfigService] Hydration error:', error);
            throw error;
        }
    }

    /**
     * Wait for configuration to be fully initialized from storage
     */
    init() {
        return this.readyPromise;
    }

    /**
     * Check if configuration has been hydrated from storage
     * @returns {boolean}
     */
    isReady() {
        return this.initialized;
    }

    /**
     * Check whether storage changes arrived before initial hydration finished
     * @returns {boolean}
     */
    hadBootChanges() {
        return this.#hadBootChanges;
    }

    /**
     * Get configuration value(s)
     * @param {string} [key] - Optional key to get specific value
     * @returns {any} Configuration value or shallow copy of entire config object
     */
    get(key) {
        if (key !== undefined) {
            return this.config[key];
        }
        return { ...this.config };
    }

    /**
     * Set configuration value(s)
     * @param {Object} updates - Configuration updates
     * @returns {Promise<boolean>} Success status
     */
    async set(updates) {
        if (!updates || typeof updates !== 'object') {
            Logger.error('[ConfigService] Invalid updates:', ConfigService.redact(updates));
            return false;
        }

        try {
            if (!this.initialized) {
                await this.init();
            }

            const validated = this.#validate(updates);
            if (Object.keys(validated).length === 0) {
                Logger.warn('[ConfigService] No valid updates to apply');
                return false;
            }

            // Update memory immediately for synchronous access
            Object.assign(this.config, validated);

            // Persist to storage (triggers storage.onChanged for all contexts)
            await chrome.storage.local.set(validated);

            Logger.log('[ConfigService] Config updated:', validated);
            return true;
        } catch (error) {
            Logger.error('[ConfigService] Set error:', error);
            return false;
        }
    }

    /**
     * Subscribe to configuration changes
     * @param {Function|string} keyOrListener - Key to watch or listener function
     * @param {Function} [listener] - Listener function if first param is key
     * @returns {Function} Unsubscribe function
     */
    subscribe(keyOrListener, listener) {
        if (typeof keyOrListener === 'function') {
            this.globalListeners.add(keyOrListener);
            return () => {
                this.globalListeners.delete(keyOrListener);
            };
        }

        if (typeof keyOrListener === 'string' && typeof listener === 'function') {
            const key = keyOrListener;
            if (!this.listeners.has(key)) {
                this.listeners.set(key, new Set());
            }
            this.listeners.get(key).add(listener);

            return () => {
                const keyListeners = this.listeners.get(key);
                if (keyListeners) {
                    keyListeners.delete(listener);
                    if (keyListeners.size === 0) {
                        this.listeners.delete(key);
                    }
                }
            };
        }

        Logger.error('[ConfigService] Invalid subscribe arguments');
        return () => { };
    }

    /**
     * Reset configuration to defaults
     */
    async reset() {
        try {
            if (!this.initialized) {
                await this.init();
            }

            const defaults = structuredClone(DefaultConfigs);
            this.config = defaults;
            await chrome.storage.local.set(defaults);

            Logger.log('[ConfigService] Config reset to defaults');
            return true;
        } catch (error) {
            Logger.error('[ConfigService] Reset error:', error);
            return false;
        }
    }

    /**
     * Export configuration as JSON string
     */
    export() {
        const exportData = {};
        for (const key in this.config) {
            if (typeof this.config[key] !== 'function') {
                exportData[key] = this.config[key];
            }
        }
        return JSON.stringify(exportData, null, 2);
    }

    /**
     * Setup storage change listener
     */
    #setupStorageListener() {
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area !== 'local') return;

            // Buffer changes arriving before initial hydration completes
            if (!this.initialized) {
                this.#pendingChanges = this.#pendingChanges || {};
                for (const [key, { newValue }] of Object.entries(changes)) {
                    this.#pendingChanges[key] = newValue;
                }
                return;
            }

            const updates = {};
            const oldValues = {};

            for (const [key, { newValue, oldValue }] of Object.entries(changes)) {
                if (!(key in DefaultConfigs)) continue;

                if (newValue === undefined) {
                    this.config[key] = structuredClone(DefaultConfigs[key]);
                    updates[key] = this.config[key];
                    oldValues[key] = oldValue;
                    continue;
                }

                this.config[key] = newValue;
                updates[key] = newValue;
                oldValues[key] = oldValue;
            }

            if (Object.keys(updates).length === 0) {
                return;
            }

            this.#notifyListeners(updates, oldValues);
            Logger.log('[ConfigService] Storage changed, notifying listeners:', ConfigService.redact(updates));
        });
    }

    /**
     * Notify all relevant listeners (handles both sync and async errors)
     */
    #notifyListeners(changes, oldValues = {}) {
        for (const listener of this.globalListeners) {
            try {
                Promise.resolve(listener(changes, this.config, oldValues))
                    .catch(error => Logger.error('[ConfigService] Global listener error:', error));
            } catch (error) {
                Logger.error('[ConfigService] Global listener error:', error);
            }
        }

        for (const [key, value] of Object.entries(changes)) {
            const keyListeners = this.listeners.get(key);
            if (keyListeners) {
                for (const listener of keyListeners) {
                    try {
                        Promise.resolve(listener(value, key, this.config, oldValues[key]))
                            .catch(error => Logger.error(`[ConfigService] Listener error for key "${key}":`, error));
                    } catch (error) {
                        Logger.error(`[ConfigService] Listener error for key "${key}":`, error);
                    }
                }
            }
        }
    }

    /**
     * Validate and normalize configuration updates against DefaultConfigs and custom rules
     */
    #validate(updates) {
        const validated = {};

        for (const [key, rawValue] of Object.entries(updates)) {
            if (!(key in DefaultConfigs)) {
                Logger.warn(`[ConfigService] Unknown config key: ${key}`);
                continue;
            }

            // Coerce numeric strings (e.g. from legacy exported JSON or HTML inputs)
            const value = (typeof DefaultConfigs[key] === 'number' && typeof rawValue === 'string' && rawValue.trim() !== '')
                ? Number(rawValue)
                : rawValue;

            if (!this.#isValidType(key, value)) {
                Logger.warn(`[ConfigService] Invalid type for ${key}:`, ConfigService.redact({ [key]: rawValue })[key]);
                continue;
            }

            const validator = VALUE_VALIDATORS[key];
            if (validator && !validator(value)) {
                Logger.warn(`[ConfigService] Invalid value for ${key}:`, ConfigService.redact({ [key]: rawValue })[key]);
                continue;
            }

            validated[key] = value;
        }

        return validated;
    }

    /**
     * Check if value type matches DefaultConfigs
     */
    #isValidType(key, value) {
        const expected = DefaultConfigs[key];
        // Only keys whose default is null (e.g. uiWindowBounds) accept null or plain object
        if (expected === null) {
            return value === null || (typeof value === 'object' && !Array.isArray(value));
        }
        if (value === null) return false;

        const expectedType = Array.isArray(expected) ? 'array' : typeof expected;
        const actualType = Array.isArray(value) ? 'array' : typeof value;
        return expectedType === actualType;
    }
}

export const configService = ConfigService.getInstance();
