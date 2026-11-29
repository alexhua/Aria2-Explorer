/**
 * ReviewPromptService - Persistent scheduling & deduplication for store review prompts.
 *
 * State lives outside DefaultConfigs so resetting extension settings never clears review state,
 * and `noReviewPrompt` is synced via chrome.storage.sync to survive reinstalls / device switches.
 */
import Logger from "../logger.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_VALID_TIMESTAMP = Date.UTC(2020, 0, 1);

const INITIAL_MIN_DAYS = 30;
const INITIAL_MAX_DAYS = 240;
const COOLDOWN_MIN_DAYS = 25;
const COOLDOWN_MAX_DAYS = 35;
const MAX_PROMPTS = 2;

const LOCAL_KEY = "reviewPrompt";
const SYNC_NO_PROMPT_KEY = "noReviewPrompt";

export class ReviewPromptService {
    static #isIncognito() {
        return Boolean(chrome?.extension?.inIncognitoContext);
    }

    static #isValidInstalledAt(ts, now = Date.now()) {
        return typeof ts === "number" && Number.isFinite(ts) && ts >= MIN_VALID_TIMESTAMP && ts <= now + DAY_MS;
    }

    static #isValidScheduledAt(ts, installedAt) {
        return typeof ts === "number" &&
            Number.isFinite(ts) &&
            ts >= MIN_VALID_TIMESTAMP &&
            ts >= installedAt + INITIAL_MIN_DAYS * DAY_MS;
    }

    static #randomDelayMs(minDays, maxDays) {
        const minMs = minDays * DAY_MS;
        const spanMs = (maxDays - minDays) * DAY_MS;
        return Math.floor(minMs + Math.random() * spanMs);
    }

    static async #readStates() {
        let localFailed = false;

        const [localResult, syncResult] = await Promise.all([
            chrome.storage.local.get(LOCAL_KEY).catch(error => {
                localFailed = true;
                Logger.warn("[ReviewPromptService] Failed to read local state:", error);
                return {};
            }),
            chrome.storage.sync.get(SYNC_NO_PROMPT_KEY).catch(error => {
                Logger.warn("[ReviewPromptService] Failed to read sync state:", error);
                return {};
            })
        ]);

        const local = (localResult?.[LOCAL_KEY] && typeof localResult[LOCAL_KEY] === "object")
            ? localResult[LOCAL_KEY]
            : null;
        const syncNoPrompt = syncResult?.[SYNC_NO_PROMPT_KEY] === true;

        return { local, syncNoPrompt, localFailed };
    }

    static async #writeLocal(state) {
        await chrome.storage.local.set({ [LOCAL_KEY]: state });
    }

    static async #writeSyncSilence() {
        try {
            await chrome.storage.sync.set({ [SYNC_NO_PROMPT_KEY]: true });
        } catch (error) {
            Logger.warn("[ReviewPromptService] Failed to sync noReviewPrompt:", error);
        }
    }

    static #buildInitialState(installedAt, now = Date.now()) {
        let nextPromptAt = installedAt + ReviewPromptService.#randomDelayMs(INITIAL_MIN_DAYS, INITIAL_MAX_DAYS);
        // Prevent immediate popups (e.g. restoring an old backup or importing a shared config JSON)
        if (nextPromptAt <= now) {
            nextPromptAt = now + ReviewPromptService.#randomDelayMs(COOLDOWN_MIN_DAYS, COOLDOWN_MAX_DAYS);
        }

        return {
            installedAt,
            nextPromptAt,
            promptCount: 0,
            noReviewPrompt: false
        };
    }

    static async #reconcileSilence(local, syncNoPrompt, fallbackInstalledAt = undefined, now = Date.now()) {
        const silenced = { ...(local || {}), noReviewPrompt: true };
        if (!ReviewPromptService.#isValidInstalledAt(silenced.installedAt, now) &&
            ReviewPromptService.#isValidInstalledAt(fallbackInstalledAt, now)) {
            silenced.installedAt = fallbackInstalledAt;
        }
        if (local?.noReviewPrompt !== true || silenced.installedAt !== local?.installedAt) {
            await ReviewPromptService.#writeLocal(silenced);
        }
        if (!syncNoPrompt) {
            await ReviewPromptService.#writeSyncSilence();
        }
    }

    /**
     * Initialize or reconcile install timestamp during extension install/update.
     * @param {"install"|"update"} reason
     */
    static async onInstalled(reason) {
        if (ReviewPromptService.#isIncognito()) return;

        const { local, syncNoPrompt, localFailed } = await ReviewPromptService.#readStates();
        if (localFailed) return;

        const now = Date.now();
        const promptCount = Number.isInteger(local?.promptCount) && local.promptCount >= 0
            ? local.promptCount
            : 0;

        if (local?.noReviewPrompt === true || syncNoPrompt || promptCount >= MAX_PROMPTS) {
            await ReviewPromptService.#reconcileSilence(local, syncNoPrompt, undefined, now);
            return;
        }

        if (reason === "update") {
            const hasInstalledAt = ReviewPromptService.#isValidInstalledAt(local?.installedAt, now);
            const hasNextPromptAt = hasInstalledAt &&
                ReviewPromptService.#isValidScheduledAt(local?.nextPromptAt, local.installedAt);

            if (hasInstalledAt && hasNextPromptAt) {
                return;
            }

            if (hasInstalledAt) {
                const nextState = promptCount > 0
                    ? {
                        installedAt: local.installedAt,
                        nextPromptAt: now + ReviewPromptService.#randomDelayMs(COOLDOWN_MIN_DAYS, COOLDOWN_MAX_DAYS),
                        promptCount,
                        noReviewPrompt: false
                    }
                    : ReviewPromptService.#buildInitialState(local.installedAt, now);

                await ReviewPromptService.#writeLocal(nextState);
                return;
            }
        }

        // Fresh install or legacy update without installedAt: spread first prompt across 30-240 days
        await ReviewPromptService.#writeLocal(ReviewPromptService.#buildInitialState(now, now));
    }

    /**
     * Reconcile review prompt state when restoring config from local JSON import or cloud sync.
     * @param {{ noReviewPrompt?: boolean, installedAt?: number }} [meta]
     */
    static async onConfigRestored(meta = {}) {
        if (ReviewPromptService.#isIncognito()) return;

        const { local, syncNoPrompt, localFailed } = await ReviewPromptService.#readStates();
        if (localFailed) return;

        const now = Date.now();
        const localPromptCount = Number.isInteger(local?.promptCount) && local.promptCount >= 0
            ? local.promptCount
            : 0;

        if (meta?.noReviewPrompt === true || local?.noReviewPrompt === true || syncNoPrompt || localPromptCount >= MAX_PROMPTS) {
            await ReviewPromptService.#reconcileSilence(local, syncNoPrompt, meta?.installedAt, now);
            return;
        }

        if (ReviewPromptService.#isValidInstalledAt(meta?.installedAt, now)) {
            // Preserve existing schedule when restoring the same install baseline repeatedly
            if (local?.installedAt === meta.installedAt &&
                ReviewPromptService.#isValidScheduledAt(local?.nextPromptAt, local.installedAt)) {
                return;
            }
            await ReviewPromptService.#writeLocal(ReviewPromptService.#buildInitialState(meta.installedAt, now));
            return;
        }

        // Restored config has no installedAt: preserve valid local schedule or establish a new one now
        if (ReviewPromptService.#isValidInstalledAt(local?.installedAt, now) &&
            ReviewPromptService.#isValidScheduledAt(local?.nextPromptAt, local.installedAt)) {
            return;
        }

        await ReviewPromptService.#writeLocal(ReviewPromptService.#buildInitialState(now, now));
    }

    /**
     * Collect review metadata to include in exported JSON or cloud backup.
     * Omits `noReviewPrompt` when not silenced so uploading never overwrites a remote `true`.
     * @returns {Promise<{ installedAt?: number, noReviewPrompt?: boolean }>}
     */
    static async getExportMeta() {
        if (ReviewPromptService.#isIncognito()) return {};

        const { local, syncNoPrompt } = await ReviewPromptService.#readStates();
        const meta = {};

        if (ReviewPromptService.#isValidInstalledAt(local?.installedAt)) {
            meta.installedAt = local.installedAt;
        }
        if (local?.noReviewPrompt === true || syncNoPrompt) {
            meta.noReviewPrompt = true;
        }

        return meta;
    }

    /**
     * Atomically check eligibility and claim the prompt slot BEFORE displaying the dialog.
     * Fail-closed: if storage is unreadable/unwritable, or if the user later closes the tab
     * directly without clicking a button, the prompt can never loop or exceed MAX_PROMPTS.
     * Never backfills missing `installedAt` — waits for install, update, or config restore.
     * @returns {Promise<{ promptNumber: 1 | 2 } | null>}
     */
    static async claimPrompt() {
        if (ReviewPromptService.#isIncognito()) return null;

        const { local, syncNoPrompt, localFailed } = await ReviewPromptService.#readStates();
        if (localFailed) return null;

        const now = Date.now();
        const promptCount = Number.isInteger(local?.promptCount) && local.promptCount >= 0
            ? local.promptCount
            : 0;

        if (local?.noReviewPrompt === true || syncNoPrompt || promptCount >= MAX_PROMPTS) {
            await ReviewPromptService.#reconcileSilence(local, syncNoPrompt, undefined, now);
            return null;
        }

        if (!ReviewPromptService.#isValidInstalledAt(local?.installedAt, now) ||
            !ReviewPromptService.#isValidScheduledAt(local?.nextPromptAt, local.installedAt)) {
            return null;
        }

        // Hard minimum age guard (30 days) in addition to the randomized nextPromptAt target
        if (now < local.installedAt + INITIAL_MIN_DAYS * DAY_MS || now < local.nextPromptAt) {
            return null;
        }

        const promptNumber = promptCount + 1;

        try {
            if (promptNumber === 1) {
                await ReviewPromptService.#writeLocal({
                    installedAt: local.installedAt,
                    nextPromptAt: now + ReviewPromptService.#randomDelayMs(COOLDOWN_MIN_DAYS, COOLDOWN_MAX_DAYS),
                    promptCount: 1,
                    noReviewPrompt: false
                });
            } else {
                await ReviewPromptService.#writeLocal({
                    installedAt: local.installedAt,
                    nextPromptAt: local.nextPromptAt,
                    promptCount: MAX_PROMPTS,
                    noReviewPrompt: true
                });
                await ReviewPromptService.#writeSyncSilence();
            }
        } catch (error) {
            // Abort display if state cannot be persisted, preventing repeated popups on read-only storage
            Logger.error("[ReviewPromptService] Failed to persist claimed prompt state:", error);
            return null;
        }

        return { promptNumber };
    }

    /**
     * Permanently silence future review prompts locally and in chrome.storage.sync.
     */
    static async markDone() {
        if (ReviewPromptService.#isIncognito()) return;

        const { local, localFailed } = await ReviewPromptService.#readStates();
        if (!localFailed) {
            await ReviewPromptService.#writeLocal({
                ...(local || {}),
                noReviewPrompt: true
            });
        }
        await ReviewPromptService.#writeSyncSilence();
    }
}
