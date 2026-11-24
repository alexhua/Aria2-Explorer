import LanguageManager from './language-manager.js';
import ThemeManager from './theme-manager.js';
import UIComponents from './ui-components.js';
import NoticeManager from './notice-manager.js';
import { resolveSiteEnv } from './site-config.js';

const NOTICE_DATA_URL = 'https://rec.aria2e.com/notice.json';

/**
 * Main Application
 * Initializes and coordinates all application components
 */
class Aria2SuiteApp {
    constructor() {
        this.themeManager = null;
        this.languageManager = null;
        this.uiComponents = null;
        this.noticeManager = null;
        this.isInitialized = false;

        this.init();
    }

    /**
     * Initialize the application
     */
    async init() {
        try {
            // Wait for DOM to be ready
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => this.initializeComponents());
            } else {
                this.initializeComponents();
            }
        } catch (error) {
            console.error('Failed to initialize application:', error);
        }
    }

    /**
     * Initialize all application components
     */
    async initializeComponents() {
        try {
            // Initialize theme manager first (for immediate theme application)
            this.themeManager = new ThemeManager();

            // Initialize UI components
            this.uiComponents = new UIComponents();

            // Initialize language manager (async due to translation loading)
            this.languageManager = new LanguageManager();

            // Wait for language manager to be fully initialized
            let attempts = 0;
            while (!this.languageManager.isInitialized && attempts < 50) {
                await new Promise(resolve => setTimeout(resolve, 100));
                attempts++;
            }

            // Initialize notice manager after language manager is ready (dynamic announcement bar)
            this.noticeManager = new NoticeManager(NOTICE_DATA_URL, {
                pollIntervalMs: 30 * 60 * 1000,
                getCurrentLang: () => {
                    if (this.languageManager && typeof this.languageManager.getCurrentLanguage === 'function') {
                        return this.languageManager.getCurrentLanguage();
                    }
                    // fallback: html[lang] -> 'en'
                    const htmlLang = (document.documentElement.getAttribute('lang') || '').trim().toLowerCase();
                    if (htmlLang.startsWith('zh')) return 'zh';
                    return 'en';
                }
            });

            // Sync cross-site links with active theme & language
            this.syncLicenseLinks();
            document.addEventListener('aria2suite:themechange', () => this.syncLicenseLinks());
            document.addEventListener('aria2suite:languagechange', () => this.syncLicenseLinks());

            // Mark as initialized
            this.isInitialized = true;

            // Dispatch ready event
            this.dispatchReadyEvent();
        } catch (error) {
            console.error('Failed to initialize components:', error);
        }
    }

    /**
     * Keep cross-site license portal links synchronized with current environment, theme, and language
     */
    syncLicenseLinks() {
        const theme = this.themeManager ? this.themeManager.getCurrentTheme() : 'auto';
        const lang = this.languageManager ? this.languageManager.getCurrentLanguage() : 'en';
        const { portalUrl } = resolveSiteEnv();
        document.querySelectorAll('a[data-license-link]').forEach((anchor) => {
            try {
                const rawHref = anchor.getAttribute('href') || '';
                const base = new URL(portalUrl);
                let targetPath = base.pathname;
                try {
                    const parsedRaw = new URL(rawHref, window.location.origin);
                    if (parsedRaw.pathname && parsedRaw.pathname !== '/') {
                        targetPath = parsedRaw.pathname;
                    }
                } catch {
                    // Fall back to base portal path when original href cannot be parsed.
                }
                const url = new URL(targetPath, base.origin);
                url.searchParams.set('theme', theme);
                url.searchParams.set('lang', lang);
                anchor.setAttribute('href', url.toString());
            } catch {
                // Skip invalid link targets.
            }
        });
    }

    /**
     * Dispatch application ready event
     */
    dispatchReadyEvent() {
        const event = new CustomEvent('aria2suite:ready', {
            detail: {
                themeManager: this.themeManager,
                languageManager: this.languageManager,
                uiComponents: this.uiComponents,
                noticeManager: this.noticeManager
            }
        });
        document.dispatchEvent(event);
    }

    /**
     * Get theme manager instance
     */
    getThemeManager() {
        return this.themeManager;
    }

    /**
     * Get language manager instance
     */
    getLanguageManager() {
        return this.languageManager;
    }

    /**
     * Get UI components manager instance
     */
    getUIComponents() {
        return this.uiComponents;
    }

    /**
     * Check if application is initialized
     */
    isReady() {
        return this.isInitialized;
    }

    /**
     * Handle application errors
     */
    handleError(error, context = 'Unknown') {
        console.error(`Download Suite Error [${context}]:`, error);

        // Show user-friendly error message
        if (this.uiComponents) {
            this.uiComponents.showNotification(
                'An error occurred. Please refresh the page.',
                'error'
            );
        }
    }

    /**
     * Clean up resources
     */
    destroy() {
        // Clean up event listeners and resources
        this.isInitialized = false;
    }
}

// Global error handler
window.addEventListener('error', (event) => {
    console.error('Global error:', event.error);
});

// Unhandled promise rejection handler
window.addEventListener('unhandledrejection', (event) => {
    console.error('Unhandled promise rejection:', event.reason);
});

// Initialize application
const app = new Aria2SuiteApp();

// Make app globally available for debugging
window.Aria2Suite = app;

// Export for module systems
if (typeof module !== 'undefined' && module.exports) {
    module.exports = Aria2SuiteApp;
}