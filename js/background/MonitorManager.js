/**
 * MonitorManager - Handles Aria2 monitoring logic
 */
import Utils from "../utils.js";
import Logger from "../logger.js";
import Aria2 from "../aria2.js";
import { ConfigService } from "../services/ConfigService.js";

const INTERVAL_SHORT = 1000;
const INTERVAL_LONG = 3000;
const MAX_RETRY_DELAY_LOCAL = 15000;
const MAX_RETRY_DELAY_REMOTE = 30000;
const RENDER_DEBOUNCE_MS = 30;

export class MonitorManager {
    #generation = 0;
    #nodeStates = new WeakMap(); // Aria2 -> per-node snapshot & backoff state
    #renderTimer = null;

    constructor(notificationManager) {
        this.configService = ConfigService.getInstance();
        this.notificationManager = notificationManager;
        this.monitorId = null;
        this.monitorInterval = INTERVAL_LONG;
        this.remoteAria2List = [];
        // Share the same AnimationController instance with NotificationManager
        this.iconAnimController = notificationManager.getAnimationController();
        // Store bound handler to ensure same reference for reg/unreg
        this.boundMessageHandler = this.notificationManager.notifyTaskStatus.bind(this.notificationManager);
    }

    /**
     * Initialize remote Aria2 list
     */
    initRemoteAria2List() {
        const config = this.configService.get();
        const uniqueRpcList = Utils.compactRpcList(config.rpcList);

        // Clean up removed remote instances without expanding the array
        for (const removed of this.remoteAria2List.splice(uniqueRpcList.length)) {
            removed.unRegMessageHandler(this.boundMessageHandler);
            removed.closeSocket();
        }

        for (let i = 0; i < uniqueRpcList.length; i++) {
            const rpcItem = uniqueRpcList[i];
            const remote = Utils.parseUrl(rpcItem.url);
            remote.name = rpcItem.name;

            try {
                if (this.remoteAria2List[i]) {
                    this.remoteAria2List[i].setRemote(remote.name, remote.rpcUrl, remote.secretKey);
                } else {
                    this.remoteAria2List[i] = new Aria2(remote);
                }
            } catch (error) {
                Logger.error('Failed to initialize Aria2 RPC server', error.message);
            }
        }

        this.syncMonitorTargets();
    }

    /**
     * Sync WebSocket subscriptions and sockets when monitorAll or rpcList changes
     */
    syncMonitorTargets() {
        this.#generation++;
        this.#clearRenderTimer();
        this.#nodeStates = new WeakMap();
        this.processMessageHandlers();

        if (this.monitorId) {
            this.#tick();
        }
    }

    /**
     * Register or unregister task notification handlers according to monitorAll and allowNotification
     */
    processMessageHandlers(allowNotification = this.configService.get('allowNotification')) {
        const { monitorAria2, monitorAll } = this.configService.get();

        for (let i = 0; i < this.remoteAria2List.length; i++) {
            const remote = this.remoteAria2List[i];
            const isMonitored = monitorAria2 && (i === 0 || monitorAll);

            if (isMonitored && allowNotification) {
                Logger.log('[MonitorManager] Registering message handler for', remote.name);
                remote.regMessageHandler(this.boundMessageHandler);
            } else {
                Logger.log('[MonitorManager] Unregistering message handler for', remote.name);
                remote.unRegMessageHandler(this.boundMessageHandler);
            }

            if (!isMonitored) {
                remote.closeSocket();
            }
        }
    }

    /**
     * Enable monitoring
     */
    enable() {
        if (this.monitorId) {
            Logger.warn("Warn: Monitor has already started.");
            return;
        }

        this.monitorId = setInterval(() => this.#tick(), this.monitorInterval);
        this.#tick();
    }

    /**
     * Disable monitoring
     */
    disable() {
        this.#generation++;
        this.#clearRenderTimer();
        this.#nodeStates = new WeakMap();
        this.monitorInterval = INTERVAL_LONG;

        if (this.monitorId) {
            clearInterval(this.monitorId);
            this.monitorId = null;
        }

        this.remoteAria2List.forEach(aria2 => {
            aria2.unRegMessageHandler(this.boundMessageHandler);
            aria2.closeSocket();
        });
        chrome.action.setBadgeText({ text: "" });
        chrome.action.setTitle({ title: "" });
        chrome.power.releaseKeepAwake();
    }

    /**
     * Get remote Aria2 list
     */
    getRemoteAria2List() {
        return this.remoteAria2List;
    }

    /**
     * Get currently monitored Aria2 instances
     */
    #getMonitorTargets(config = this.configService.get()) {
        return config.monitorAll
            ? this.remoteAria2List
            : this.remoteAria2List.slice(0, 1);
    }

    /**
     * Get or create cached state snapshot for a server
     */
    #getNodeState(remoteAria2) {
        let state = this.#nodeStates.get(remoteAria2);
        if (!state) {
            state = {
                status: 'unknown', // 'unknown' | 'connected' | 'disconnected'
                inFlight: false,
                stats: null,
                errorMessage: '',
                delay: 0,
                nextRetryAt: 0
            };
            this.#nodeStates.set(remoteAria2, state);
        }
        return state;
    }

    /**
     * Producer tick: dispatch non-blocking probes for due servers
     */
    #tick() {
        const config = this.configService.get();
        if (!config.monitorAria2) return;

        const targets = this.#getMonitorTargets(config);
        if (targets.length === 0) return;

        const gen = this.#generation;
        const now = Date.now();

        for (const remoteAria2 of targets) {
            const state = this.#getNodeState(remoteAria2);
            if (state.inFlight || now < state.nextRetryAt) continue;
            this.#probe(remoteAria2, state, gen);
        }
    }

    /**
     * Probe a single Aria2 server and write back its latest state snapshot
     */
    async #probe(remoteAria2, state, gen) {
        state.inFlight = true;
        try {
            remoteAria2.openSocket();
            const response = await remoteAria2.getGlobalStat();
            if (response?.error) {
                throw response.error;
            }
            if (!response?.result) {
                throw new Error("Invalid RPC response");
            }

            if (gen !== this.#generation || !this.monitorId) return;

            const result = response.result;
            state.status = 'connected';
            state.stats = {
                active: Number(result.numActive) || 0,
                stopped: Number(result.numStopped) || 0,
                waiting: Number(result.numWaiting) || 0,
                uploadSpeed: Number(result.uploadSpeed) || 0,
                downloadSpeed: Number(result.downloadSpeed) || 0,
                percentActive: this.#parsePercentActive(result.percentActive)
            };
            state.errorMessage = '';
            state.delay = 0;
            state.nextRetryAt = 0;
        } catch (error) {
            if (gen !== this.#generation || !this.monitorId) return;

            remoteAria2.closeSocket();
            const maxDelay = remoteAria2.isLocalhost ? MAX_RETRY_DELAY_LOCAL : MAX_RETRY_DELAY_REMOTE;
            state.delay = state.delay ? Math.min(state.delay * 2, maxDelay) : INTERVAL_LONG;
            state.nextRetryAt = Date.now() + state.delay;
            state.status = 'disconnected';
            state.stats = null;
            state.errorMessage = this.#parseMonitorError(error);
        } finally {
            state.inFlight = false;
            if (gen === this.#generation && this.monitorId) {
                this.#scheduleRender();
            }
        }
    }

    /**
     * Coalesce rapid multi-node probe completions into a single UI render
     */
    #scheduleRender() {
        if (this.#renderTimer) return;
        this.#renderTimer = setTimeout(() => {
            this.#renderTimer = null;
            this.#render();
        }, RENDER_DEBOUNCE_MS);
    }

    /**
     * Cancel any pending coalesced render
     */
    #clearRenderTimer() {
        if (this.#renderTimer) {
            clearTimeout(this.#renderTimer);
            this.#renderTimer = null;
        }
    }

    /**
     * Consumer render: aggregate latest cached node snapshots and update UI/power/interval
     */
    #render() {
        const config = this.configService.get();
        if (!config.monitorAria2 || !this.monitorId) return;

        const targets = this.#getMonitorTargets(config);
        if (targets.length === 0) return;

        const stats = {
            connected: 0,
            disconnected: 0,
            localConnected: 0,
            active: 0,
            stopped: 0,
            waiting: 0,
            uploadSpeed: 0,
            downloadSpeed: 0,
            errorMessage: ''
        };
        let pendingCount = 0;
        let defaultPercentActive = null;

        targets.forEach((remoteAria2, i) => {
            const state = this.#nodeStates.get(remoteAria2);
            if (!state || state.status === 'unknown') {
                pendingCount++;
                return;
            }

            if (state.status === 'connected' && state.stats) {
                const nodeStats = state.stats;
                stats.connected++;
                if (remoteAria2.isLocalhost) stats.localConnected++;
                stats.active += nodeStats.active;
                stats.stopped += nodeStats.stopped;
                stats.waiting += nodeStats.waiting;
                stats.uploadSpeed += nodeStats.uploadSpeed;
                stats.downloadSpeed += nodeStats.downloadSpeed;

                if (i === 0 && nodeStats.active > 0 && nodeStats.percentActive !== null) {
                    defaultPercentActive = nodeStats.percentActive;
                }
            } else {
                stats.disconnected++;
                if (i === 0) {
                    stats.errorMessage = state.errorMessage;
                }
            }
        });

        // Avoid flashing error state before slow initial probes finish
        if (stats.connected === 0 && pendingCount > 0) return;

        this.#updateMonitorInterval(stats.active);
        this.#updatePowerState(config, stats.active, stats.localConnected);
        this.#updateIconAnimation(stats.active, stats.waiting, defaultPercentActive);
        this.#updateBadgeAndTitle(config, stats);
    }

    /**
     * Safely parse optional non-standard percentActive field (0-100)
     */
    #parsePercentActive(raw) {
        if (typeof raw !== 'number' && (typeof raw !== 'string' || raw.trim() === '')) {
            return null;
        }
        const value = Number(raw);
        if (!Number.isFinite(value)) return null;
        return Math.max(0, Math.min(100, value));
    }

    /**
     * Parse monitor error
     */
    #parseMonitorError(error) {
        const msg = error?.message?.toLowerCase() || '';
        if (msg.includes('unauthorized')) {
            return chrome.i18n.getMessage("secretKeyIncorrect");
        } else if (msg.includes("failed to fetch")) {
            return chrome.i18n.getMessage("engineUnreachable");
        }
        return '';
    }

    /**
     * Update monitor interval
     */
    #updateMonitorInterval(active) {
        if (!this.monitorId) return;
        const newInterval = active > 0 ? INTERVAL_SHORT : INTERVAL_LONG;

        if (this.monitorInterval !== newInterval) {
            this.monitorInterval = newInterval;
            clearInterval(this.monitorId);
            this.monitorId = setInterval(() => this.#tick(), this.monitorInterval);
        }
    }

    /**
     * Update power state
     */
    #updatePowerState(config, active, localConnected) {
        if (active > 0 && config.keepAwake && localConnected > 0) {
            chrome.power.requestKeepAwake("system");
        } else {
            chrome.power.releaseKeepAwake();
        }
    }

    /**
     * Update icon animation
     */
    #updateIconAnimation(active, waiting, defaultPercentActive) {
        if (defaultPercentActive !== null) {
            this.iconAnimController.start('Progress', defaultPercentActive / 100);
        } else if (active === 0 && waiting > 0) {
            this.iconAnimController.start('Pause');
        }
    }

    /**
     * Update badge and title
     */
    #updateBadgeAndTitle(config, stats) {
        const { connected, disconnected, active, waiting, stopped, uploadSpeed, downloadSpeed, errorMessage } = stats;

        let bgColor = 'green';
        let textColor = 'white';
        let text = '';
        let title = '';

        const connectedStr = chrome.i18n.getMessage("connected");
        const disconnectedStr = chrome.i18n.getMessage("disconnected");

        if (config.monitorAll) {
            title = `${connectedStr}: ${connected} ${disconnectedStr}: ${disconnected}\n`;
        }

        if (connected > 0) {
            text = this.#getBadgeText(config, active, waiting);
            bgColor = this.#getBadgeColor(config, active, waiting, connected);
            textColor = (active === 0 && waiting === 0) ? '#666' : 'white';

            const uploadStr = chrome.i18n.getMessage("upload");
            const downloadStr = chrome.i18n.getMessage("download");
            const waitStr = chrome.i18n.getMessage("wait");
            const finishStr = chrome.i18n.getMessage("finish");

            const upSpeed = Utils.getReadableSpeed(uploadSpeed);
            const downSpeed = Utils.getReadableSpeed(downloadSpeed);

            title += `${downloadStr}: ${active}  ${waitStr}: ${waiting}  ${finishStr}: ${stopped}\n`;
            title += `${uploadStr}: ${upSpeed}  ${downloadStr}: ${downSpeed}`;
        } else {
            bgColor = "#A83030";
            text = 'E';
            title += config.monitorAll
                ? chrome.i18n.getMessage("noEngineReachable")
                : `${chrome.i18n.getMessage("connectEngineFailed", this.remoteAria2List[0]?.name || 'Download Engine')}${errorMessage ? `\n${errorMessage}` : ''}`;
        }

        chrome.action.setBadgeTextColor({ color: textColor });
        chrome.action.setBadgeBackgroundColor({ color: bgColor });
        chrome.action.setBadgeText({ text });
        chrome.action.setTitle({ title });
    }

    /**
     * Get badge text
     */
    #getBadgeText(config, active, waiting) {
        if (!config.badgeText) return '';
        if (active > 0) return active.toString();
        if (waiting > 0) return waiting.toString();
        return '0';
    }

    /**
     * Get badge color
     */
    #getBadgeColor(config, active, waiting, connected) {
        if (active > 0) {
            return (config.monitorAll && connected < this.remoteAria2List.length)
                ? '#0077cc'
                : 'green';
        }
        if (waiting > 0) return '#AAA';
        return '#E1EEF5';
    }
}
