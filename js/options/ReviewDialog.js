/**
 * ReviewDialog - Store rating & review prompt dialog triggered after saving mature options
 */
import Utils from "../utils.js";
import Logger from "../logger.js";
import { ReviewPromptService } from "../services/ReviewPromptService.js";

const CLOSE_ANIMATION_FALLBACK_MS = 300;
const SAVE_PROMPT_DELAY_MS = 450;

export class ReviewDialog {
    static #promptNumber = 0;
    static #handled = false;
    static #preview = false;
    static #checking = false;
    static #pendingTimer = null;

    static init() {
        const dialog = document.getElementById("reviewDialog");
        if (!dialog) return;

        document.getElementById("reviewRateBtn")?.addEventListener("click", () => {
            ReviewDialog.#handleAction("rate");
        });
        document.getElementById("reviewDoneBtn")?.addEventListener("click", () => {
            ReviewDialog.#handleAction("done");
        });
        document.getElementById("reviewLaterBtn")?.addEventListener("click", () => {
            ReviewDialog.#handleAction("later");
        });
        document.getElementById("reviewCloseBtn")?.addEventListener("click", () => {
            ReviewDialog.#handleAction("dismiss");
        });

        // Close on backdrop click (target is the dialog element itself)
        dialog.addEventListener("click", (e) => {
            if (e.target === dialog) ReviewDialog.#handleAction("dismiss");
        });

        // Replace native Esc closing with animated dismissal
        dialog.addEventListener("cancel", (e) => {
            e.preventDefault();
            ReviewDialog.#handleAction("dismiss");
        });
    }

    /**
     * Schedule an eligibility check after the user saves settings.
     * Debounces rapid clicks and leaves room for the save-success button feedback.
     */
    static scheduleCheck(delayMs = SAVE_PROMPT_DELAY_MS) {
        ReviewDialog.cleanup();
        ReviewDialog.#pendingTimer = setTimeout(() => {
            ReviewDialog.#pendingTimer = null;
            ReviewDialog.#maybeOpen().catch(error => {
                Logger.error("[ReviewDialog] Failed to check prompt state:", error);
            });
        }, delayMs);
    }

    static cleanup() {
        if (ReviewDialog.#pendingTimer !== null) {
            clearTimeout(ReviewDialog.#pendingTimer);
            ReviewDialog.#pendingTimer = null;
        }
    }

    /**
     * Direct preview trigger via URL query param: ?review or ?review=1 (1st prompt), ?review=2 (2nd prompt).
     * Preview mode does not modify stored review prompt state.
     */
    static checkPreview() {
        const params = new URLSearchParams(location.search);
        if (!params.has("review")) return;

        const dialog = document.getElementById("reviewDialog");
        if (!dialog || document.querySelector("dialog[open]") || document.body.classList.contains("tour-active")) {
            return;
        }

        const promptNumber = params.get("review") === "2" ? 2 : 1;
        ReviewDialog.#open(dialog, promptNumber, true);
    }

    static async #maybeOpen() {
        if (ReviewDialog.#checking) return;

        const dialog = document.getElementById("reviewDialog");
        if (!dialog || document.querySelector("dialog[open]") || document.body.classList.contains("tour-active")) {
            return;
        }

        ReviewDialog.#checking = true;
        try {
            const state = await ReviewPromptService.claimPrompt();
            if (!state) return;

            // Re-check after async storage persistence in case another dialog or tour opened
            if (document.querySelector("dialog[open]") || document.body.classList.contains("tour-active")) {
                return;
            }

            ReviewDialog.#open(dialog, state.promptNumber);
        } finally {
            ReviewDialog.#checking = false;
        }
    }

    static #open(dialog, promptNumber, preview = false) {
        ReviewDialog.#promptNumber = promptNumber;
        ReviewDialog.#handled = false;
        ReviewDialog.#preview = preview;

        const doneBtn = document.getElementById("reviewDoneBtn");
        const laterBtn = document.getElementById("reviewLaterBtn");
        const isFirstPrompt = promptNumber === 1;

        dialog.classList.toggle("is-second-prompt", !isFirstPrompt);

        if (doneBtn) {
            doneBtn.textContent = chrome.i18n.getMessage(isFirstPrompt ? "reviewAlreadyDone" : "reviewNeverAsk");
        }
        if (laterBtn) {
            laterBtn.hidden = !isFirstPrompt;
        }

        dialog.showModal();
    }

    static #handleAction(action) {
        if (ReviewDialog.#handled) return;
        ReviewDialog.#handled = true;

        if (action === "rate") {
            chrome.tabs.create({ url: Utils.getStoreReviewUrl() });
        }

        // Prompt cooldown (1st) and permanent silence (2nd) are already persisted on claim;
        // only explicit positive/done actions on the 1st prompt need to upgrade to permanent silence.
        if (!ReviewDialog.#preview && ReviewDialog.#promptNumber === 1 && (action === "rate" || action === "done")) {
            ReviewPromptService.markDone().catch(error => {
                Logger.error("[ReviewDialog] Failed to save done state:", error);
            });
        }

        ReviewDialog.#close();
    }

    static #close() {
        const dialog = document.getElementById("reviewDialog");
        if (!dialog || !dialog.open || dialog.classList.contains("is-closing")) return;

        const finish = () => {
            dialog.removeEventListener("animationend", finish);
            clearTimeout(timer);
            dialog.classList.remove("is-closing");
            dialog.close();
        };
        const timer = setTimeout(finish, CLOSE_ANIMATION_FALLBACK_MS);
        dialog.addEventListener("animationend", finish);
        dialog.classList.add("is-closing");
    }
}
