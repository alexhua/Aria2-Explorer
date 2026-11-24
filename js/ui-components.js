/**
 * UI Components Manager
 * Handles interactive UI components and animations
 */
class UIComponents {
    constructor() {
        this.navEffectsInitialized = false;
        this.onAnchorNavigate = null;
        this.init();
    }

    /**
     * Initialize all UI components
     */
    init() {
        this.initSmoothScrolling();
        this.initMobileMenu();
        this.initScrollEffects();
        this.initAnimations();
        this.initNavLinkEffects();
    }

    /**
     * Initialize smooth scrolling for anchor links
     */
    initSmoothScrolling() {
        document.querySelectorAll('a[href^="#"]').forEach(anchor => {
            anchor.addEventListener('click', (e) => {
                e.preventDefault();
                const href = anchor.getAttribute('href');
                const target = document.querySelector(href);
                if (target) {
                    if (typeof this.onAnchorNavigate === 'function') {
                        this.onAnchorNavigate(href, anchor);
                    }
                    target.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start'
                    });
                }
            });
        });
    }

    /**
     * Initialize mobile menu functionality
     */
    initMobileMenu() {
        const mobileToggle = document.getElementById('mobileMenuToggle');
        const navMenu = document.getElementById('navMenu');

        if (mobileToggle && navMenu) {
            // Toggle menu on button click
            mobileToggle.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleMobileMenu(navMenu, mobileToggle);
            });

            // Close menu when clicking on nav links
            const navLinks = navMenu.querySelectorAll('.nav-link');
            navLinks.forEach(link => {
                link.addEventListener('click', () => {
                    this.closeMobileMenu(navMenu, mobileToggle);
                });
            });

            // Close menu when clicking outside
            document.addEventListener('click', (e) => {
                if (!mobileToggle.contains(e.target) && !navMenu.contains(e.target)) {
                    this.closeMobileMenu(navMenu, mobileToggle);
                }
            });

            // Close menu on escape key
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && navMenu.classList.contains('active')) {
                    this.closeMobileMenu(navMenu, mobileToggle);
                }
            });

            // Handle window resize
            window.addEventListener('resize', () => {
                if (window.innerWidth >= 768) {
                    this.closeMobileMenu(navMenu, mobileToggle);
                }
            });
        }
    }

    /**
     * Toggle mobile menu state
     */
    toggleMobileMenu(navMenu, mobileToggle) {
        const isActive = navMenu.classList.contains('active');
        
        if (isActive) {
            this.closeMobileMenu(navMenu, mobileToggle);
        } else {
            this.openMobileMenu(navMenu, mobileToggle);
        }
    }

    /**
     * Open mobile menu
     */
    openMobileMenu(navMenu, mobileToggle) {
        navMenu.classList.add('active');
        mobileToggle.classList.add('active');
        
        // Prevent body scroll when menu is open
        document.body.style.overflow = 'hidden';
        
        // Set aria attributes for accessibility
        mobileToggle.setAttribute('aria-expanded', 'true');
        navMenu.setAttribute('aria-hidden', 'false');
    }

    /**
     * Close mobile menu
     */
    closeMobileMenu(navMenu, mobileToggle) {
        navMenu.classList.remove('active');
        mobileToggle.classList.remove('active');
        
        // Restore body scroll
        document.body.style.overflow = '';
        
        // Set aria attributes for accessibility
        mobileToggle.setAttribute('aria-expanded', 'false');
        navMenu.setAttribute('aria-hidden', 'true');
    }



    /**
     * Initialize scroll effects
     */
    initScrollEffects() {
        const header = document.getElementById('header');
        if (!header) return;

        const updateScroll = () => {
            if (window.scrollY > 20) {
                header.classList.add('scrolled');
            } else {
                header.classList.remove('scrolled');
            }
        };

        window.addEventListener('scroll', updateScroll, { passive: true });
        updateScroll();
    }

    /**
     * Initialize scroll-triggered animations
     */
    initAnimations() {
        const observerOptions = {
            threshold: 0.1,
            rootMargin: '0px 0px -50px 0px'
        };

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('animate-fade-in-up');
                }
            });
        }, observerOptions);

        // Observe elements for animation
        const animateElements = document.querySelectorAll(
            '.feature-card, .product-showcase, .download-section'
        );

        animateElements.forEach(el => {
            observer.observe(el);
        });
    }

    /**
     * Show loading state
     */
    showLoading(element) {
        if (element) {
            element.classList.add('loading');
            element.setAttribute('aria-busy', 'true');
        }
    }

    /**
     * Hide loading state
     */
    hideLoading(element) {
        if (element) {
            element.classList.remove('loading');
            element.setAttribute('aria-busy', 'false');
        }
    }

    /**
     * Show notification
     */
    showNotification(message, type = 'info') {
        const notification = document.createElement('div');
        notification.className = `notification notification-${type}`;
        notification.textContent = message;

        // Add to page
        document.body.appendChild(notification);

        // Animate in
        setTimeout(() => notification.classList.add('show'), 100);

        // Remove after delay
        setTimeout(() => {
            notification.classList.remove('show');
            setTimeout(() => notification.remove(), 300);
        }, 3000);
    }

    /**
     * Debounce function for performance
     */
    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    }

    /**
     * Throttle function for performance
     */
    throttle(func, limit) {
        let inThrottle;
        return function () {
            const args = arguments;
            const context = this;
            if (!inThrottle) {
                func.apply(context, args);
                inThrottle = true;
                setTimeout(() => inThrottle = false, limit);
            }
        };
    }

    /**
     * Initialize navigation link sliding pill, active magnetic snap, and single-page scroll spy
     */
    initNavLinkEffects() {
        const navMenu = document.querySelector('.nav-menu');
        const navLinks = Array.from(document.querySelectorAll('.nav-link'));
        if (!navMenu || navLinks.length === 0) return;

        let isHoveringMenu = false;
        let hoveredLink = null;
        let hoverLeaveTimer = null;
        let scrollLockUntil = 0;
        let scrollLockTimer = null;

        // Align breakpoint with responsive.css (@media min-width: 800px)
        const isDesktop = () => window.innerWidth >= 800;
        const getActiveLink = () => navMenu.querySelector('.nav-link.active');

        const setInstantMode = (fn) => {
            navMenu.classList.add('nav-slider-instant');
            fn();
            // Force reflow so transition: none applies immediately without initial fly-in animation
            void navMenu.offsetWidth;
            requestAnimationFrame(() => {
                navMenu.classList.remove('nav-slider-instant');
            });
        };

        const hideSlider = ({ instant = false } = {}) => {
            const apply = () => navMenu.style.setProperty('--slider-opacity', '0');
            if (instant) {
                setInstantMode(apply);
            } else {
                apply();
            }
        };

        const moveSliderToLink = (targetLink, { instant = false } = {}) => {
            if (!targetLink || !isDesktop()) return;
            const menuRect = navMenu.getBoundingClientRect();
            const linkRect = targetLink.getBoundingClientRect();
            if (linkRect.width <= 0) return;

            const apply = () => {
                navMenu.style.setProperty('--slider-left', `${linkRect.left - menuRect.left}px`);
                navMenu.style.setProperty('--slider-width', `${linkRect.width}px`);
                navMenu.style.setProperty('--slider-opacity', '1');
            };

            if (instant) {
                setInstantMode(apply);
            } else {
                apply();
            }
        };

        const syncToActive = ({ instant = false } = {}) => {
            if (!isDesktop()) {
                hideSlider({ instant: true });
                return;
            }
            if (isHoveringMenu && hoveredLink) {
                moveSliderToLink(hoveredLink, { instant });
                return;
            }
            const activeLink = getActiveLink();
            if (activeLink) {
                moveSliderToLink(activeLink, { instant });
            } else {
                hideSlider({ instant });
            }
        };

        const setActiveLink = (nextLink, { instant = false } = {}) => {
            navLinks.forEach((link) => {
                link.classList.toggle('active', link === nextLink);
            });
            syncToActive({ instant });
        };

        // Enable scroll spy only on pages with multiple in-page section nav links and no static page active state
        const anchorEntries = navLinks
            .map((link) => {
                const href = link.getAttribute('href') || '';
                const target = href.startsWith('#') ? document.querySelector(href) : null;
                return target ? { link, href, target } : null;
            })
            .filter(Boolean);

        const hasStaticNonAnchorActive = navLinks.some((link) => {
            const href = link.getAttribute('href') || '';
            return link.classList.contains('active') && !href.startsWith('#');
        });

        const scrollSpyEnabled = anchorEntries.length >= 2 && !hasStaticNonAnchorActive;

        const updateScrollSpy = ({ instant = false } = {}) => {
            if (!scrollSpyEnabled || Date.now() < scrollLockUntil) return;

            const sorted = anchorEntries
                .map((entry) => ({
                    ...entry,
                    top: entry.target.getBoundingClientRect().top + window.scrollY
                }))
                .sort((a, b) => a.top - b.top);

            const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24;

            let nextActive = null;
            if (atBottom && sorted.length > 0) {
                nextActive = sorted[sorted.length - 1].link;
            } else {
                const scrollPos = window.scrollY + Math.min(220, window.innerHeight * 0.28);
                if (scrollPos >= sorted[0].top) {
                    for (const entry of sorted) {
                        if (entry.top <= scrollPos) {
                            nextActive = entry.link;
                        }
                    }
                }
            }

            if (nextActive !== getActiveLink()) {
                setActiveLink(nextActive, { instant });
            } else {
                syncToActive({ instant });
            }
        };

        if (scrollSpyEnabled) {
            this.onAnchorNavigate = (href, anchor) => {
                const matched = anchorEntries.find((entry) => entry.href === href);
                scrollLockUntil = Date.now() + 750;
                clearTimeout(scrollLockTimer);
                scrollLockTimer = setTimeout(() => updateScrollSpy(), 800);

                if (matched) {
                    setActiveLink(matched.link);
                } else if (href === '#hero' || anchor.classList.contains('brand-link')) {
                    setActiveLink(null);
                }
            };
        }

        const bindEvents = () => {
            if (navMenu.dataset.sliderBound === '1') return;

            navLinks.forEach((link) => {
                link.addEventListener('mouseenter', () => {
                    if (!isDesktop()) return;
                    clearTimeout(hoverLeaveTimer);
                    isHoveringMenu = true;
                    hoveredLink = link;
                    moveSliderToLink(link);
                });

                link.addEventListener('focus', () => {
                    if (isDesktop()) {
                        moveSliderToLink(link);
                    }
                });
            });

            navMenu.addEventListener('mouseenter', () => {
                if (!isDesktop()) return;
                clearTimeout(hoverLeaveTimer);
                isHoveringMenu = true;
            });

            navMenu.addEventListener('mouseleave', () => {
                if (!isDesktop()) return;
                isHoveringMenu = false;
                hoveredLink = null;
                hoverLeaveTimer = setTimeout(() => {
                    if (!isHoveringMenu) {
                        syncToActive();
                    }
                }, 100);
            });

            navMenu.addEventListener('focusout', () => {
                setTimeout(() => {
                    if (!navMenu.contains(document.activeElement) && !isHoveringMenu) {
                        syncToActive();
                    }
                }, 50);
            });

            navMenu.dataset.sliderBound = '1';
        };

        // Initialize CSS custom properties before positioning
        navMenu.style.setProperty('--slider-left', '0px');
        navMenu.style.setProperty('--slider-width', '0px');
        navMenu.style.setProperty('--slider-opacity', '0');

        if (isDesktop() && !this.navEffectsInitialized) {
            bindEvents();
            this.navEffectsInitialized = true;
        }

        if (scrollSpyEnabled) {
            // Use rAF scheduling so the final resting scroll position is never dropped
            let scrollTicking = false;
            window.addEventListener('scroll', () => {
                if (!scrollTicking) {
                    scrollTicking = true;
                    requestAnimationFrame(() => {
                        scrollTicking = false;
                        updateScrollSpy();
                    });
                }
            }, { passive: true });
            updateScrollSpy({ instant: true });
        } else {
            syncToActive({ instant: true });
        }

        // Re-sync slider across resize, language switches, and webfont completion
        const scheduleInstantSync = () => requestAnimationFrame(() => syncToActive({ instant: true }));

        if (typeof ResizeObserver === 'function') {
            const observer = new ResizeObserver(() => scheduleInstantSync());
            observer.observe(navMenu);
            navLinks.forEach((link) => observer.observe(link));
        }

        window.addEventListener('resize', this.throttle(() => {
            if (isDesktop()) {
                if (!this.navEffectsInitialized) {
                    bindEvents();
                    this.navEffectsInitialized = true;
                }
                syncToActive({ instant: true });
            } else {
                isHoveringMenu = false;
                hoveredLink = null;
                hideSlider({ instant: true });
            }
        }, 150));

        window.addEventListener('load', () => syncToActive({ instant: true }));
        document.addEventListener('aria2suite:languagechange', scheduleInstantSync);
        document.addEventListener('aria2suite:ready', scheduleInstantSync);
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(() => syncToActive({ instant: true }));
        }
    }
}

// Export for ES6 modules
export default UIComponents;