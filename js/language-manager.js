import TranslationManager from './translations.js';

/**
 * Language Management System
 * Handles bilingual content switching between English and Chinese
 */
class LanguageManager {
    constructor() {
        this.currentLanguage = this.detectLanguage();
        this.translationManager = new TranslationManager();
        this.isInitialized = false;
        this.init();
    }

    /**
     * Detect saved language or URL override, defaulting to English
     */
    detectLanguage() {
        try {
            const url = new URL(window.location.href);
            const rawQuery = (url.searchParams.get('lang') || '').trim().toLowerCase();
            const fromQuery = rawQuery === 'zh-cn' || rawQuery === 'zh'
                ? 'zh'
                : rawQuery === 'en'
                    ? 'en'
                    : null;
            if (fromQuery) {
                localStorage.setItem('language', fromQuery);
                url.searchParams.delete('lang');
                window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
                return fromQuery;
            }
        } catch {
            // Ignore URL parsing issues and fall back to storage.
        }
        const saved = localStorage.getItem('language');
        if (saved && ['en', 'zh'].includes(saved)) {
            return saved;
        }

        // Try to detect from browser language
        const browserLang = navigator.language || navigator.userLanguage;
        if (browserLang.startsWith('zh')) {
            return 'zh';
        }

        return 'en';
    }

    /**
     * Initialize language system
     */
    async init() {
        try {
            await this.loadTranslations();
            this.isInitialized = true;
            this.applyLanguage();
            this.bindEvents();
            this.updateToggleButton();
        } catch (error) {
            console.error('Failed to initialize language system:', error);
        }
    }

    /**
     * Load translation data
     */
    async loadTranslations() {
        try {
            // Load both English and Chinese translations
            await this.translationManager.loadLanguages(['en', 'zh']);
        } catch (error) {
            console.error('Failed to load translations:', error);
            throw error;
        }
    }

    /**
     * Bind language toggle button events
     */
    bindEvents() {
        const langToggle = document.getElementById('langToggle');
        if (langToggle) {
            langToggle.addEventListener('click', () => this.toggleLanguage());
        }
    }

    /**
     * Toggle between English and Chinese
     */
    toggleLanguage() {
        if (!this.isInitialized) {
            return;
        }

        this.currentLanguage = this.currentLanguage === 'en' ? 'zh' : 'en';
        localStorage.setItem('language', this.currentLanguage);
        this.applyLanguage();
        this.updateToggleButton();
        document.dispatchEvent(new CustomEvent('aria2suite:languagechange', {
            detail: { language: this.currentLanguage }
        }));
    }

    /**
     * Apply current language to all elements with data-i18n
     */
    applyLanguage() {
        if (!this.isInitialized) {
            return;
        }

        document.documentElement.lang = this.currentLanguage;

        const elements = document.querySelectorAll('[data-i18n]');
        elements.forEach(element => {
            const key = element.getAttribute('data-i18n');
            const translation = this.getTranslation(key);
            if (translation) {
                element.textContent = translation;
            }
        });

        // Handle alt attributes
        const altElements = document.querySelectorAll('[data-i18n-alt]');
        altElements.forEach(element => {
            const key = element.getAttribute('data-i18n-alt');
            const translation = this.getTranslation(key);
            if (translation) {
                element.setAttribute('alt', translation);
            }
        });

        // Handle title attributes
        const titleElements = document.querySelectorAll('[data-i18n-title]');
        titleElements.forEach(element => {
            const key = element.getAttribute('data-i18n-title');
            const translation = this.getTranslation(key);
            if (translation) {
                element.setAttribute('title', translation);
            }
        });

        // Handle src attributes
        const srcElements = document.querySelectorAll('[data-i18n-src]');
        srcElements.forEach(element => {
            const key = element.getAttribute('data-i18n-src');
            const translation = this.getTranslation(key);
            if (translation) {
                element.setAttribute('src', translation);
            }
        });

        // Handle special list structures for terms page
        this.handleSpecialLists();
    }

    /**
     * Handle dynamic list elements backed by translation arrays
     */
    handleSpecialLists() {
        document.querySelectorAll('[data-i18n-list]').forEach((listEl) => {
            const keyPath = listEl.getAttribute('data-i18n-list');
            const items = keyPath ? this.getTranslationObject(keyPath) : null;
            if (Array.isArray(items)) {
                this.renderListItems(listEl, items);
            }
        });

        // Fallback for legacy list containers without data-i18n-list
        const userRespList = document.getElementById('user-responsibilities-list');
        if (userRespList && !userRespList.hasAttribute('data-i18n-list')) {
            const items = this.getTranslationObject('terms.user_responsibilities.items');
            if (Array.isArray(items)) {
                this.renderListItems(userRespList, items);
            }
        }

        const prohibitedList = document.getElementById('prohibited-uses-list');
        if (prohibitedList && !prohibitedList.hasAttribute('data-i18n-list')) {
            const items = this.getTranslationObject('terms.prohibited_uses.items');
            if (Array.isArray(items)) {
                this.renderListItems(prohibitedList, items);
            }
        }
    }

    /**
     * Render list items safely without HTML string interpolation
     */
    renderListItems(listEl, items) {
        const nodes = items.map((item) => {
            const li = document.createElement('li');
            li.textContent = String(item);
            return li;
        });
        listEl.replaceChildren(...nodes);
    }

    /**
     * Get translation object (not just string) by key path
     */
    getTranslationObject(keyPath) {
        if (!this.translationManager.translations[this.currentLanguage]) {
            return null;
        }

        const keys = keyPath.split('.');
        let value = this.translationManager.translations[this.currentLanguage];

        for (const key of keys) {
            if (value && typeof value === 'object' && key in value) {
                value = value[key];
            } else {
                return null;
            }
        }

        return value;
    }

    /**
     * Get translation by key path (e.g., "nav.features")
     */
    getTranslation(keyPath) {
        return this.translationManager.getTranslation(this.currentLanguage, keyPath);
    }

    /**
     * Update language toggle button text
     */
    updateToggleButton() {
        const langToggle = document.getElementById('langToggle');
        if (langToggle) {
            const langText = langToggle.querySelector('.lang-text');
            if (langText) {
                langText.textContent = this.currentLanguage === 'en' ? 'EN | 中文' : '中文 | EN';
            }
            langToggle.setAttribute('data-lang', this.currentLanguage);
        }
    }

    /**
     * Get current language
     */
    getCurrentLanguage() {
        return this.currentLanguage;
    }

    /**
     * Set language programmatically
     */
    setLanguage(lang) {
        if (['en', 'zh'].includes(lang)) {
            this.currentLanguage = lang;
            localStorage.setItem('language', this.currentLanguage);
            this.applyLanguage();
            this.updateToggleButton();
        }
    }
}

export default LanguageManager;