import { SUPPORT_EMAIL, isLocalHost, resolveSiteEnv } from './site-config.js';

const DEFAULT_PRODUCT_SLUGS = ['dh-pro-premium'];
const PRODUCT_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_REQUESTED_PRODUCTS = 10;

const TEXTS = {
  en: {
    pageTitle: 'Purchase - aria2e.com',
    heroFallbackSubtitle: 'Select Your License Edition',
    loading: 'Loading…',
    catalogError: 'Catalog could not be loaded.',
    retry: 'Retry',
    noProductsTitle: 'Products are coming soon. Thank you for your interest.',
    salesPausedTitle: 'Our servers are busy. Please try purchasing later.',
    noSkusTitle: 'No paid editions are published yet.',
    needHelp: 'Need help? Contact',
    devicesLabel: 'Devices',
    upToDevices: (count) => `Up to ${count}`,
    validityLabel: 'License validity',
    permanent: 'Permanent license',
    daysValidity: (days) => `${days} days validity`,
    expiresOn: (date) => `Expires ${date}`,
    versionLabel: 'Version updates',
    versionLifetime: 'Lifetime updates',
    versionAllInTerm: 'All new versions',
    versionSingleMajor: (major) => `All ${major}.x versions`,
    versionMajorRange: (series) => `All ${series}`,
    versionFromToMajor: (min, major) => `${min}+ (all ${major}.x)`,
    versionThroughMajor: (min, maxMajor) => `${min} through ${maxMajor}.x`,
    versionUpTo: (max) => `Up to ${max}`,
    versionMinorSeries: (major, minor) => `All ${major}.${minor}.x versions`,
    versionThroughMinor: (min, major, minor) => `${min} through ${major}.${minor}.x`,
    versionOnly: (ver) => `v${ver} only`,
    versionRange: (min, max) => `v${min} to v${max}`,
    versionTooltip: (range) => `Supported version range: ${range}`,
    billingNote: 'One-time payment · No recurring subscription · Applicable taxes calculated at checkout',
    emailLabel: 'Email for delivery',
    emailPlaceholder: 'you@example.com',
    buyNow: (price) => `Buy now · ${price}`,
    openingCheckout: 'Opening checkout…',
    consentPrefix: 'I have verified my delivery email and agree to the ',
    termsLabel: 'Terms of Service',
    privacyLabel: 'Privacy Policy',
    refundLabel: '14-Day Refund Policy',
    consentSuffix: ' (non-defect refunds are subject to non-refundable payment processing fees).',
    consentRequired: 'Please confirm that you have reviewed and agree to the Terms of Service, Privacy Policy, and Refund Policy.',
    footnoteDelivery: 'Processed by waffo.ai (Merchant of Record). Your license code is emailed automatically after payment confirmation, and you can manage your license and linked devices in the License Portal.',
    supportNote: 'Questions or refund requests? Contact ',
    modalLoading: 'Loading policy document…',
    modalLoadError: 'Unable to load this policy inline. Please open it in a new tab.',
    modalOpenNewTab: 'Open in new tab',
    modalClose: 'Close',
    modalAgreeClose: 'I have read & agree',
    checkoutUnavailable: 'Checkout is unavailable.',
    currencyLabel: 'Currency',
    discountBadge: (percent) => `${percent}% OFF`,
    originalPriceAria: (price) => `Original price ${price}`,
    cnyPaymentHint: (currency) => `CNY checkout supports WeChat Pay and Alipay. Switch to ${currency} for card or Apple Pay.`,
    manageLicenseLink: 'Open License Portal',
    errors: {
      invalid_request: 'Please enter a valid email address.',
      origin_not_allowed: 'This origin is not permitted to create a checkout session.',
      sku_not_found: 'The selected SKU is unavailable.',
      currency_not_supported: 'The selected currency is not available for this edition.',
      license_already_exists: 'This email already owns the selected product.',
      repurchase_not_allowed: 'This license is not eligible for repurchase.',
      rate_limited: 'Too many requests. Please try again later.',
      checkout_status_unavailable: 'Checkout status is temporarily unavailable. Please try again.',
      checkout_unavailable: 'Checkout is temporarily unavailable.',
    },
  },
  zh: {
    pageTitle: '购买 - aria2e.com',
    heroFallbackSubtitle: '请选择要购买的授权版本',
    loading: '正在加载…',
    catalogError: '无法加载产品目录。',
    retry: '重试',
    noProductsTitle: '产品即将上架，感谢您的关注。',
    salesPausedTitle: '服务器繁忙，请稍后再尝试购买。',
    noSkusTitle: '暂未发布付费版本。',
    needHelp: '需要帮助？请联系',
    devicesLabel: '设备数',
    upToDevices: (count) => `最多 ${count} 台`,
    validityLabel: '授权有效期',
    permanent: '永久授权',
    daysValidity: (days) => `${days} 天有效期`,
    expiresOn: (date) => `有效期至 ${date}`,
    versionLabel: '版本更新',
    versionLifetime: '新版永久更新',
    versionAllInTerm: '有效期内全部新版',
    versionSingleMajor: (major) => `${major}.x 全部版本`,
    versionMajorRange: (series) => `${series} 全部版本`,
    versionFromToMajor: (min, major) => `${min} 起全部 ${major}.x`,
    versionThroughMajor: (min, maxMajor) => `${min} 至 ${maxMajor}.x 全部版本`,
    versionUpTo: (max) => `${max} 及更早版本`,
    versionMinorSeries: (major, minor) => `${major}.${minor}.x 全部版本`,
    versionThroughMinor: (min, major, minor) => `${min} 至 ${major}.${minor}.x`,
    versionOnly: (ver) => `仅限 v${ver}`,
    versionRange: (min, max) => `v${min} 至 v${max}`,
    versionTooltip: (range) => `授权版本范围：${range}`,
    billingNote: '一次性买断 · 无自动续费 · 税费由结账页按地区计算',
    emailLabel: '接收授权的邮箱',
    emailPlaceholder: 'you@example.com',
    buyNow: (price) => `立即购买 · ${price}`,
    openingCheckout: '正在打开结账页面…',
    consentPrefix: '我已核对接收邮箱，并阅读同意',
    termsLabel: '《服务条款》',
    privacyLabel: '《隐私政策》',
    refundLabel: '《14天退款政策》',
    consentSuffix: '（非产品缺陷原因退款将扣除第三方支付渠道不可退手续费）。',
    consentRequired: '请先阅读并勾选同意《服务条款》、《隐私政策》和《14天退款政策》。',
    footnoteDelivery: '付款与开票由名义销售方 waffo.ai 处理。确认收款后授权码将自动发送至上述邮箱，可在授权管理中心管理授权和关联的设备。',
    supportNote: '有疑问或需申请退款？请联系 ',
    modalLoading: '正在加载条款内容…',
    modalLoadError: '无法在页内加载该条款文档，请在新标签页中打开查看。',
    modalOpenNewTab: '新标签页打开',
    modalClose: '关闭',
    modalAgreeClose: '已阅读并同意',
    checkoutUnavailable: '结账服务不可用。',
    currencyLabel: '结算币种',
    discountBadge: (percent) => `${formatChineseDiscount(percent)} 折`,
    originalPriceAria: (price) => `原价 ${price}`,
    cnyPaymentHint: (currency) => `人民币结账支持微信和支付宝；如需使用银行卡或 Apple Pay，请切换为 ${currency}。`,
    manageLicenseLink: '前往授权管理中心',
    errors: {
      invalid_request: '请输入有效的邮箱地址。',
      origin_not_allowed: '当前来源未被允许发起结账请求。',
      sku_not_found: '所选 SKU 不可用。',
      currency_not_supported: '当前版本不支持所选币种。',
      license_already_exists: '该邮箱已拥有所选产品。',
      repurchase_not_allowed: '此授权不符合再次购买条件。',
      rate_limited: '请求过于频繁，请稍后再试。',
      checkout_status_unavailable: '结账状态暂时不可用，请稍后重试。',
      checkout_unavailable: '结账服务暂时不可用。',
    },
  },
};

class PurchasePageController {
  constructor() {
    const siteEnv = resolveSiteEnv();
    this.apiBase = siteEnv.apiBase;
    this.portalUrl = siteEnv.portalUrl;
    this.products = [];
    this.salesPaused = false;
    this.requestedProductSlugs = readRequestedProductSlugs();
    this.selectedProductSlug = this.requestedProductSlugs[0] || '';
    this.selectedSkuId = '';
    this.selectedCurrencies = new Map();
    this.pendingFocus = null;
    this.email = '';
    this.termsAccepted = false;
    this.consentInvalid = false;
    this.loading = true;
    this.catalogError = '';
    this.checkoutError = '';
    this.checkoutErrorCode = '';
    this.buying = false;
    this.fetchSequence = 0;
    this.loadedLocale = '';
    this.legalDocCache = new Map();
    this.legalModal = null;
    this.activeLegalPath = '';
    this.legalLoadSequence = 0;

    this.heroTitleEl = document.getElementById('purchaseHeroTitle');
    this.tabsEl = document.getElementById('purchaseProductTabs');
    this.rootEl = document.getElementById('purchaseRoot');
    this.checkoutSectionEl = document.getElementById('purchaseCheckoutSection');
    this.checkoutRootEl = document.getElementById('purchaseCheckoutRoot');
  }

  init() {
    document.addEventListener('aria2suite:languagechange', () => {
      this.selectedCurrencies.clear();
      void this.loadCatalog();
      this.syncLegalModalLanguage();
    });
    document.addEventListener('aria2suite:ready', () => {
      if (this.apiLocale() !== this.loadedLocale) {
        void this.loadCatalog();
      }
    });
    // Reset button busy state if the user navigates back from the hosted checkout page via BFCache.
    window.addEventListener('pageshow', () => {
      if (this.buying) {
        this.buying = false;
        this.render();
      }
    });
    document.addEventListener('click', (event) => {
      if (!(event.target instanceof Element) || !event.target.closest('.sku-version-tooltip-wrap')) {
        this.closeVersionTooltips();
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        this.closeVersionTooltips();
        const active = document.activeElement;
        if (active && active.classList && active.classList.contains('sku-version-trigger')) {
          active.blur();
        }
      }
    });

    void this.loadCatalog();
  }

  closeVersionTooltips(exceptWrap = null) {
    if (!this.rootEl) return;
    for (const wrap of this.rootEl.querySelectorAll('.sku-version-tooltip-wrap.is-open')) {
      if (wrap === exceptWrap) continue;
      wrap.classList.remove('is-open');
      const btn = wrap.querySelector('.sku-version-trigger');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  }

  currentLang() {
    const app = window.Aria2Suite;
    const mgr = app && typeof app.getLanguageManager === 'function' ? app.getLanguageManager() : null;
    if (mgr && typeof mgr.getCurrentLanguage === 'function') {
      return mgr.getCurrentLanguage() === 'zh' ? 'zh' : 'en';
    }
    try {
      const rawQuery = (new URLSearchParams(window.location.search).get('lang') || '').trim().toLowerCase();
      if (rawQuery === 'zh' || rawQuery === 'zh-cn') {
        return 'zh';
      }
      if (rawQuery === 'en') {
        return 'en';
      }
    } catch {
      // Ignore query parsing issues.
    }
    const stored = (localStorage.getItem('language') || '').trim().toLowerCase();
    if (stored === 'zh' || stored === 'en') {
      return stored;
    }
    const htmlLang = (document.documentElement.getAttribute('lang') || '').trim().toLowerCase();
    if (htmlLang.startsWith('zh')) {
      return 'zh';
    }
    const browserLang = (navigator.language || navigator.userLanguage || '').trim().toLowerCase();
    return browserLang.startsWith('zh') ? 'zh' : 'en';
  }

  apiLocale() {
    return this.currentLang() === 'zh' ? 'zh-CN' : 'en';
  }

  copy() {
    return TEXTS[this.currentLang()];
  }

  async loadCatalog() {
    const seq = ++this.fetchSequence;
    const requestLocale = this.apiLocale();
    this.loadedLocale = requestLocale;
    const copy = this.copy();
    document.title = copy.pageTitle;
    this.loading = true;
    this.catalogError = '';
    this.salesPaused = false;
    this.render();

    try {
      const query = new URLSearchParams({
        product: this.requestedProductSlugs.join(','),
        locale: requestLocale,
      });
      const response = await fetch(
        `${this.apiBase}/api/v1/catalog/products?${query.toString()}`,
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = await response.json();
      if (seq !== this.fetchSequence) return;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('Invalid catalog payload');
      }
      if (payload.salesPaused === true) {
        this.salesPaused = true;
        this.products = [];
      } else {
        if (!Array.isArray(payload.products) || !payload.products.every(isValidCatalogProduct)) {
          throw new Error('Invalid catalog products');
        }
        this.salesPaused = false;
        this.products = payload.products;
      }
    } catch {
      if (seq !== this.fetchSequence) return;
      this.products = [];
      this.salesPaused = false;
      this.catalogError = this.copy().catalogError;
    } finally {
      if (seq === this.fetchSequence) {
        this.loading = false;
        this.render();
      }
    }
  }

  activeProduct() {
    if (this.products.length === 0) return null;
    if (this.selectedProductSlug) {
      const matched = this.products.find((item) => item.slug === this.selectedProductSlug);
      if (matched) return matched;
    }
    return this.products.find((item) => item.slug === DEFAULT_PRODUCT_SLUGS[0]) || this.products[0];
  }

  activeSku(product) {
    if (!product || !Array.isArray(product.skus) || product.skus.length === 0) {
      return null;
    }
    return product.skus.find((sku) => sku.id === this.selectedSkuId) || product.skus[0];
  }

  resolveDefaultCurrency(sku) {
    const prices = getSkuPrices(sku);
    const preferred = this.currentLang() === 'zh' ? 'CNY' : 'USD';
    const matchedPreferred = prices.find((item) => item.currency === preferred);
    if (matchedPreferred) {
      return matchedPreferred.currency;
    }
    const primaryCode = typeof sku.currency === 'string' ? sku.currency.trim().toUpperCase() : '';
    const matchedPrimary = prices.find((item) => item.currency === primaryCode);
    return (matchedPrimary || prices[0]).currency;
  }

  activePriceForSku(sku) {
    const prices = getSkuPrices(sku);
    const manual = this.selectedCurrencies.get(sku.id);
    if (manual) {
      const matchedManual = prices.find((item) => item.currency === manual);
      if (matchedManual) {
        return matchedManual;
      }
    }
    const defaultCurrency = this.resolveDefaultCurrency(sku);
    return prices.find((item) => item.currency === defaultCurrency) || prices[0];
  }

  render() {
    const copy = this.copy();
    const apiLocale = this.apiLocale();
    document.title = copy.pageTitle;

    const product = this.activeProduct();
    if (this.heroTitleEl) {
      this.heroTitleEl.textContent = copy.heroFallbackSubtitle;
    }
    this.renderProductTabs(product);

    if (this.checkoutSectionEl) {
      this.checkoutSectionEl.hidden = true;
    }
    if (this.checkoutRootEl) {
      this.checkoutRootEl.replaceChildren();
    }

    if (!this.rootEl) return;
    this.rootEl.replaceChildren();

    if (this.loading) {
      const card = element('div', 'purchase-state-card');
      card.append(element('div', 'purchase-spinner'));
      card.append(element('p', '', copy.loading));
      this.rootEl.append(card);
      return;
    }

    if (this.catalogError) {
      const card = element('div', 'purchase-state-card');
      card.append(element('p', 'checkout-error', this.catalogError));
      const retry = element('button', 'btn btn-secondary', copy.retry);
      retry.type = 'button';
      retry.addEventListener('click', () => {
        void this.loadCatalog();
      });
      card.append(retry);
      this.rootEl.append(card);
      return;
    }

    if (this.salesPaused) {
      this.rootEl.append(this.renderSupportEmpty(copy.salesPausedTitle, copy));
      return;
    }

    if (!product) {
      this.rootEl.append(this.renderSupportEmpty(copy.noProductsTitle, copy));
      return;
    }

    const skus = Array.isArray(product.skus) ? product.skus : [];
    if (skus.length === 0) {
      this.rootEl.append(this.renderSupportEmpty(copy.noSkusTitle, copy));
      return;
    }

    if (typeof product.description === 'string' && product.description.trim()) {
      this.rootEl.append(element('p', 'purchase-product-desc', product.description.trim()));
    }

    const selectedSku = this.activeSku(product);
    const grid = element('div', 'sku-grid');
    grid.setAttribute('role', 'radiogroup');
    for (const sku of skus) {
      const active = selectedSku && sku.id === selectedSku.id;
      const prices = getSkuPrices(sku);
      const activePrice = this.activePriceForSku(sku);
      const selectSku = () => {
        this.selectedSkuId = sku.id;
        this.checkoutError = '';
        this.checkoutErrorCode = '';
        this.render();
      };

      const card = element('div', `sku-card${active ? ' active' : ''}`);
      card.setAttribute('role', 'radio');
      card.tabIndex = 0;
      card.dataset.skuId = sku.id;
      card.setAttribute('aria-checked', active ? 'true' : 'false');
      card.addEventListener('click', selectSku);
      card.addEventListener('keydown', (event) => {
        if (event.target === card && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          this.pendingFocus = { type: 'card', skuId: sku.id };
          selectSku();
        }
      });

      const top = element('div', 'sku-card-top');
      top.append(element('h2', 'sku-card-name', sku.name));
      top.append(renderPriceBlock(activePrice, normalizeDiscountPercent(sku), apiLocale, copy, 'sku-card'));
      card.append(top);

      if (prices.length > 1) {
        const currencyRow = element('div', 'sku-card-currency-row');
        currencyRow.append(element('span', 'sku-card-currency-label', copy.currencyLabel));

        const switchGroup = element('div', 'sku-currency-switch');
        switchGroup.setAttribute('role', 'group');
        switchGroup.setAttribute('aria-label', `${sku.name} ${copy.currencyLabel}`);

        for (const price of prices) {
          const isSelected = price.currency === activePrice.currency;
          const option = element(
            'button',
            `sku-currency-option${isSelected ? ' is-active' : ''}`,
            price.currency,
          );
          option.type = 'button';
          option.dataset.skuId = sku.id;
          option.dataset.currency = price.currency;
          option.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
          option.addEventListener('click', (event) => {
            event.stopPropagation();
            if (event.detail === 0) {
              this.pendingFocus = { type: 'currency', skuId: sku.id, currency: price.currency };
            }
            this.selectedSkuId = sku.id;
            this.selectedCurrencies.set(sku.id, price.currency);
            this.checkoutError = '';
            this.checkoutErrorCode = '';
            this.render();
          });
          switchGroup.append(option);
        }

        currencyRow.append(switchGroup);
        card.append(currencyRow);
      }

      const meta = element('dl', 'sku-card-meta');
      meta.append(metaRow(copy.devicesLabel, copy.upToDevices(sku.maxDevices)));
      meta.append(metaRow(copy.validityLabel, formatValidity(sku, apiLocale, copy)));
      const versionInfo = formatVersionRange(sku, copy);
      if (versionInfo) {
        meta.append(
          versionMetaRow(
            copy.versionLabel,
            sku.id,
            versionInfo,
            (wrap) => this.closeVersionTooltips(wrap),
          ),
        );
      }
      card.append(meta);
      grid.append(card);
    }
    this.rootEl.append(grid);

    if (selectedSku && this.checkoutSectionEl && this.checkoutRootEl) {
      this.checkoutRootEl.append(this.renderCheckoutPanel(product, selectedSku, apiLocale, copy));
      this.checkoutSectionEl.hidden = false;
    }

    this.restorePendingFocus();
  }

  restorePendingFocus() {
    const pending = this.pendingFocus;
    this.pendingFocus = null;
    if (!pending || !this.rootEl) return;

    let target = null;
    if (pending.type === 'card') {
      target = Array.from(this.rootEl.querySelectorAll('.sku-card'))
        .find((el) => el.dataset.skuId === pending.skuId);
    } else if (pending.type === 'currency') {
      target = Array.from(this.rootEl.querySelectorAll('.sku-currency-option'))
        .find((el) => el.dataset.skuId === pending.skuId && el.dataset.currency === pending.currency);
    }
    if (target && typeof target.focus === 'function') {
      target.focus({ preventScroll: true });
    }
  }

  renderProductTabs(selectedProduct) {
    if (!this.tabsEl) return;
    if (this.products.length <= 1) {
      this.tabsEl.hidden = true;
      this.tabsEl.replaceChildren();
      return;
    }

    this.tabsEl.hidden = false;
    this.tabsEl.replaceChildren();
    for (const product of this.products) {
      const active = selectedProduct && product.slug === selectedProduct.slug;
      const button = element('button', `purchase-tab${active ? ' active' : ''}`, product.name);
      button.type = 'button';
      button.addEventListener('click', () => {
        this.selectedProductSlug = product.slug;
        this.selectedSkuId = '';
        this.checkoutError = '';
        this.checkoutErrorCode = '';
        this.render();
      });
      this.tabsEl.append(button);
    }
  }

  renderSupportEmpty(title, copy) {
    const card = element('div', 'purchase-state-card');
    card.append(element('h2', '', title));
    const line = element('p');
    line.append(`${copy.needHelp} `);
    const link = element('a', 'purchase-support-link', SUPPORT_EMAIL);
    link.href = `mailto:${SUPPORT_EMAIL}`;
    line.append(link);
    card.append(line);
    return card;
  }

  renderCheckoutPanel(product, sku, apiLocale, copy) {
    const panel = element('div', 'checkout-panel');
    const prices = getSkuPrices(sku);
    const activePrice = this.activePriceForSku(sku);
    const formattedPrice = formatMoney(activePrice.displayPriceMinor, activePrice.currency, apiLocale);

    const summary = element('div', 'checkout-summary');
    summary.append(element('p', 'checkout-product', product.name));
    const summaryHead = element('div', 'checkout-summary-head');
    summaryHead.append(element('h2', 'checkout-sku-title', sku.name));
    summaryHead.append(renderPriceBlock(activePrice, normalizeDiscountPercent(sku), apiLocale, copy, 'checkout'));
    summary.append(summaryHead);
    const versionInfo = formatVersionRange(sku, copy);
    const specParts = [
      copy.upToDevices(sku.maxDevices),
      formatValidity(sku, apiLocale, copy),
    ];
    if (versionInfo) {
      specParts.push(versionInfo.summary);
    }
    summary.append(element('p', 'checkout-specs', specParts.join(' · ')));
    summary.append(element('p', 'checkout-billing-note', copy.billingNote));
    const altCurrency =
      prices.find((item) => item.currency === 'USD')?.currency
      || prices.find((item) => item.currency !== 'CNY')?.currency
      || '';
    if (prices.length > 1 && activePrice.currency === 'CNY' && altCurrency) {
      summary.append(element('p', 'checkout-currency-note', copy.cnyPaymentHint(altCurrency)));
    }
    panel.append(summary);

    const action = element('div', 'checkout-action');
    const form = element('form', 'checkout-form');
    const label = element('label', 'checkout-label', copy.emailLabel);
    label.htmlFor = 'purchaseEmailInput';
    form.append(label);

    const inputRow = element('div', 'checkout-input-row');
    const input = element('input', 'checkout-input');
    input.id = 'purchaseEmailInput';
    input.type = 'email';
    input.required = true;
    input.autocomplete = 'email';
    input.placeholder = copy.emailPlaceholder;
    input.value = this.email;
    input.addEventListener('input', (event) => {
      this.email = event.target.value;
    });
    inputRow.append(input);

    const submit = element(
      'button',
      'btn btn-primary checkout-submit',
      this.buying ? copy.openingCheckout : copy.buyNow(formattedPrice),
    );
    submit.type = 'submit';
    submit.disabled = this.buying;
    inputRow.append(submit);
    form.append(inputRow);

    const consent = this.renderConsentRow(copy, this.currentLang());
    form.append(consent);

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!this.termsAccepted) {
        this.consentInvalid = true;
        this.checkoutError = '';
        this.checkoutErrorCode = '';
        this.render();
        const checkbox = document.getElementById('purchaseTermsCheckbox');
        if (checkbox) checkbox.focus();
        return;
      }
      void this.submitCheckout(sku);
    });
    action.append(form);

    const activeError = this.checkoutError || (this.consentInvalid ? copy.consentRequired : '');
    if (activeError) {
      const err = element('p', 'checkout-error', activeError);
      err.setAttribute('role', 'alert');
      if (this.checkoutError && this.checkoutErrorCode === 'license_already_exists') {
        const portalLink = element('a', 'checkout-error-link', copy.manageLicenseLink);
        portalLink.href = this.buildPortalUrl();
        portalLink.setAttribute('data-license-link', '');
        err.append(portalLink);
      }
      action.append(err);
    }

    action.append(element('p', 'checkout-note', copy.footnoteDelivery));
    action.append(renderSupportNote(copy));
    panel.append(action);
    return panel;
  }

  renderConsentRow(copy, lang) {
    const label = element('label', `checkout-consent${this.consentInvalid ? ' is-invalid' : ''}`);
    label.htmlFor = 'purchaseTermsCheckbox';

    const checkbox = document.createElement('input');
    checkbox.id = 'purchaseTermsCheckbox';
    checkbox.type = 'checkbox';
    checkbox.className = 'checkout-checkbox';
    checkbox.checked = this.termsAccepted;
    checkbox.addEventListener('change', (event) => {
      this.termsAccepted = event.target.checked;
      if (this.termsAccepted && this.consentInvalid) {
        this.consentInvalid = false;
        this.render();
      }
    });

    const text = element('span', 'checkout-consent-text');
    const makeLink = (href, linkLabel) => {
      const link = document.createElement('a');
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = linkLabel;
      link.addEventListener('click', (event) => {
        // Allow modifier clicks (Ctrl/Cmd/Shift/middle-click) to open naturally in a new tab.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        void this.openLegalModal(href, linkLabel);
      });
      return link;
    };

    const termsLink = makeLink('terms.html', copy.termsLabel);
    const privacyLink = makeLink('privacy.html', copy.privacyLabel);
    const refundLink = makeLink('refund.html', copy.refundLabel);

    if (lang === 'zh') {
      text.append(
        copy.consentPrefix,
        termsLink,
        '、',
        privacyLink,
        '和',
        refundLink,
        copy.consentSuffix,
      );
    } else {
      text.append(
        copy.consentPrefix,
        termsLink,
        ', ',
        privacyLink,
        ', and ',
        refundLink,
        copy.consentSuffix,
      );
    }

    label.append(checkbox, text);
    return label;
  }

  ensureLegalModal() {
    if (this.legalModal) return this.legalModal;

    const dialog = document.createElement('dialog');
    dialog.className = 'legal-modal';
    dialog.setAttribute('aria-labelledby', 'legalModalTitle');

    const shell = element('div', 'legal-modal-shell');

    const header = element('header', 'legal-modal-header');
    const heading = element('div', 'legal-modal-heading');
    const title = element('h2', 'legal-modal-title');
    title.id = 'legalModalTitle';
    const updated = element('div', 'legal-modal-updated');
    updated.hidden = true;
    heading.append(title, updated);

    const actions = element('div', 'legal-modal-actions');
    const externalLink = element('a', 'legal-modal-external');
    externalLink.target = '_blank';
    externalLink.rel = 'noopener';
    externalLink.innerHTML =
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg><span></span>';

    const closeIconBtn = element('button', 'legal-modal-close');
    closeIconBtn.type = 'button';
    closeIconBtn.innerHTML =
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    closeIconBtn.addEventListener('click', () => dialog.close());
    actions.append(externalLink, closeIconBtn);
    header.append(heading, actions);

    const body = element('div', 'legal-modal-body');
    body.tabIndex = -1;

    const footer = element('footer', 'legal-modal-footer');
    const closeBtn = element('button', 'btn btn-secondary legal-modal-close-btn');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => dialog.close());

    const agreeBtn = element('button', 'btn btn-primary legal-modal-agree-btn');
    agreeBtn.type = 'button';
    agreeBtn.addEventListener('click', () => {
      this.termsAccepted = true;
      this.consentInvalid = false;
      dialog.close();
      this.render();
    });
    footer.append(closeBtn, agreeBtn);

    shell.append(header, body, footer);
    dialog.append(shell);

    // Close when clicking the backdrop outside the modal shell.
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) {
        dialog.close();
      }
    });

    // Intercept cross-links between policy documents (e.g. Terms -> Refund Policy) inside the modal.
    body.addEventListener('click', (event) => {
      const anchor = event.target.closest('a[href]');
      if (!anchor) return;
      const href = anchor.getAttribute('href') || '';
      if (!['terms.html', 'privacy.html', 'refund.html'].includes(href)) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      void this.openLegalModal(href, anchor.textContent.trim());
    });

    document.body.append(dialog);
    this.legalModal = {
      dialog,
      title,
      updated,
      externalLink,
      externalLabel: externalLink.querySelector('span'),
      closeIconBtn,
      body,
      closeBtn,
      agreeBtn,
    };
    this.syncLegalModalChrome();
    return this.legalModal;
  }

  syncLegalModalChrome() {
    if (!this.legalModal) return;
    const copy = this.copy();
    this.legalModal.externalLabel.textContent = copy.modalOpenNewTab;
    this.legalModal.externalLink.title = copy.modalOpenNewTab;
    this.legalModal.closeIconBtn.setAttribute('aria-label', copy.modalClose);
    this.legalModal.closeBtn.textContent = copy.modalClose;
    this.legalModal.agreeBtn.textContent = copy.modalAgreeClose;
  }

  syncLegalModalLanguage() {
    if (!this.legalModal) return;
    this.syncLegalModalChrome();
    if (this.legalModal.dialog.open) {
      this.applySiteTranslations();
    }
  }

  applySiteTranslations() {
    const app = window.Aria2Suite;
    const mgr = app && typeof app.getLanguageManager === 'function' ? app.getLanguageManager() : null;
    if (mgr && typeof mgr.applyLanguage === 'function') {
      mgr.applyLanguage();
    }
  }

  async openLegalModal(path, fallbackTitle) {
    if (typeof HTMLDialogElement === 'undefined' || typeof document.createElement('dialog').showModal !== 'function') {
      window.open(path, '_blank', 'noopener');
      return;
    }

    const modal = this.ensureLegalModal();
    const copy = this.copy();
    const loadSeq = ++this.legalLoadSequence;
    this.activeLegalPath = path;
    this.syncLegalModalChrome();

    modal.externalLink.href = path;
    modal.title.removeAttribute('data-i18n');
    modal.title.textContent = fallbackTitle;
    modal.updated.hidden = true;
    modal.updated.replaceChildren();

    const loadingBox = element('div', 'legal-modal-state');
    const spinner = element('div', 'purchase-spinner');
    spinner.setAttribute('aria-hidden', 'true');
    loadingBox.append(spinner, element('p', '', copy.modalLoading));
    modal.body.replaceChildren(loadingBox);
    modal.body.scrollTop = 0;

    if (!modal.dialog.open) {
      modal.dialog.showModal();
    }
    // Move initial focus to scrollable body so keyboard scrolling works immediately without a distracting ring on header links.
    modal.body.focus({ preventScroll: true });

    try {
      const parsed = await this.fetchLegalDocument(path);
      if (loadSeq !== this.legalLoadSequence) return;

      if (parsed.titleKey) {
        modal.title.setAttribute('data-i18n', parsed.titleKey);
      }
      modal.title.textContent = parsed.titleText || fallbackTitle;

      if (parsed.updatedNode) {
        modal.updated.replaceChildren(document.importNode(parsed.updatedNode, true));
        modal.updated.hidden = false;
      } else {
        modal.updated.hidden = true;
      }

      const contentClone = document.importNode(parsed.contentNode, true);
      modal.body.replaceChildren(contentClone);
      modal.body.scrollTop = 0;
      this.applySiteTranslations();
    } catch {
      if (loadSeq !== this.legalLoadSequence) return;
      const errBox = element('div', 'legal-modal-state');
      errBox.append(element('p', '', copy.modalLoadError));
      const openLink = element('a', 'btn btn-primary', copy.modalOpenNewTab);
      openLink.href = path;
      openLink.target = '_blank';
      openLink.rel = 'noopener';
      errBox.append(openLink);
      modal.body.replaceChildren(errBox);
    }
  }

  async fetchLegalDocument(path) {
    if (this.legalDocCache.has(path)) {
      return this.legalDocCache.get(path);
    }

    const response = await fetch(path, { credentials: 'same-origin' });
    if (!response.ok) {
      throw new Error(`Failed to fetch ${path}: ${response.status}`);
    }
    const html = await response.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const contentNode = doc.querySelector('.legal-content');
    if (!contentNode) {
      throw new Error(`Missing .legal-content in ${path}`);
    }

    const titleEl = doc.querySelector('.legal-title');
    const updatedEl = doc.querySelector('.legal-updated');
    const record = {
      titleKey: titleEl ? titleEl.getAttribute('data-i18n') || '' : '',
      titleText: titleEl ? titleEl.textContent.trim() : '',
      updatedNode: updatedEl || null,
      contentNode,
    };
    this.legalDocCache.set(path, record);
    return record;
  }

  buildPortalUrl() {
    const app = window.Aria2Suite;
    const themeMgr = app && typeof app.getThemeManager === 'function' ? app.getThemeManager() : null;
    const theme = (themeMgr && typeof themeMgr.getCurrentTheme === 'function' ? themeMgr.getCurrentTheme() : '')
      || document.documentElement.getAttribute('data-theme')
      || 'auto';
    const url = new URL(this.portalUrl);
    url.searchParams.set('theme', theme);
    url.searchParams.set('lang', this.currentLang());
    return url.toString();
  }

  async submitCheckout(sku) {
    if (this.buying) return;
    const trimmedEmail = this.email.trim();
    this.email = trimmedEmail;
    this.buying = true;
    this.checkoutError = '';
    this.checkoutErrorCode = '';
    this.render();

    const copy = this.copy();
    const activePrice = this.activePriceForSku(sku);
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(20_000)
      : undefined;
    try {
      const response = await fetch(`${this.apiBase}/api/v1/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        ...(signal ? { signal } : {}),
        body: JSON.stringify({
          skuId: sku.id,
          email: trimmedEmail,
          locale: this.apiLocale(),
          currency: activePrice.currency,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || typeof payload.checkoutUrl !== 'string') {
        const code = payload && payload.error && typeof payload.error.code === 'string'
          ? payload.error.code
          : '';
        this.checkoutErrorCode = code;
        this.checkoutError = copy.errors[code] || copy.checkoutUnavailable;
        this.buying = false;
        this.render();
        return;
      }
      const target = new URL(payload.checkoutUrl);
      const isAllowedLocalHttp =
        target.protocol === 'http:'
        && isLocalHost(window.location.hostname)
        && isLocalHost(target.hostname);
      if (target.protocol !== 'https:' && !isAllowedLocalHttp) {
        throw new Error('Unsupported checkout redirect protocol');
      }
      window.location.assign(target.toString());
    } catch {
      this.checkoutErrorCode = '';
      this.checkoutError = copy.checkoutUnavailable;
      this.buying = false;
      this.render();
    }
  }
}

function renderSupportNote(copy) {
  const support = element('p', 'checkout-support');
  const link = element('a', 'purchase-support-link', SUPPORT_EMAIL);
  link.href = `mailto:${SUPPORT_EMAIL}`;
  support.append(copy.supportNote, link);
  return support;
}

function isValidCatalogProduct(item) {
  return Boolean(
    item
    && typeof item === 'object'
    && !Array.isArray(item)
    && typeof item.slug === 'string'
    && item.slug.trim()
    && typeof item.name === 'string'
    && item.name.trim(),
  );
}

function readRequestedProductSlugs() {
  const raw = new URLSearchParams(window.location.search).get('product');
  if (!raw) {
    return DEFAULT_PRODUCT_SLUGS;
  }
  const slugs = [];
  const seen = new Set();
  for (const part of raw.split(',')) {
    const normalized = part.trim().toLowerCase();
    if (!normalized || normalized.length > 80 || !PRODUCT_SLUG_PATTERN.test(normalized)) {
      return DEFAULT_PRODUCT_SLUGS;
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      slugs.push(normalized);
    }
  }
  if (slugs.length === 0 || slugs.length > MAX_REQUESTED_PRODUCTS) {
    return DEFAULT_PRODUCT_SLUGS;
  }
  return slugs;
}

const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF',
  'UGX', 'UYI', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
]);
const THREE_DECIMAL_CURRENCIES = new Set([
  'BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND',
]);

function currencyDecimalPlaces(currency) {
  const code = String(currency || '').toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
  return 2;
}

function getSkuPrices(sku) {
  const prices = [];
  const seen = new Set();
  if (sku && Array.isArray(sku.prices)) {
    for (const item of sku.prices) {
      const code = typeof item?.currency === 'string' ? item.currency.trim().toUpperCase() : '';
      if (
        /^[A-Z]{3}$/.test(code)
        && typeof item.displayPriceMinor === 'number'
        && Number.isSafeInteger(item.displayPriceMinor)
        && item.displayPriceMinor >= 0
        && !seen.has(code)
      ) {
        seen.add(code);
        prices.push({ currency: code, displayPriceMinor: item.displayPriceMinor });
      }
    }
  }
  if (prices.length > 0) {
    return prices;
  }
  const fallbackCode = typeof sku?.currency === 'string' && /^[A-Z]{3}$/i.test(sku.currency.trim())
    ? sku.currency.trim().toUpperCase()
    : 'USD';
  const fallbackMinor = typeof sku?.displayPriceMinor === 'number' && Number.isFinite(sku.displayPriceMinor)
    ? sku.displayPriceMinor
    : 0;
  return [{ currency: fallbackCode, displayPriceMinor: fallbackMinor }];
}

function formatMoney(minor, currency, locale) {
  const divisor = 10 ** currencyDecimalPlaces(currency);
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(minor / divisor);
}

function normalizeDiscountPercent(sku) {
  const value = sku?.discountPercent;
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value < 100
    ? value
    : 0;
}

function computeOriginalPriceMinor(salePriceMinor, discountPercent) {
  if (
    !Number.isSafeInteger(salePriceMinor)
    || salePriceMinor <= 0
    || !Number.isSafeInteger(discountPercent)
    || discountPercent <= 0
    || discountPercent >= 100
  ) {
    return null;
  }
  const originalMinor = Math.round((salePriceMinor * 100) / (100 - discountPercent));
  return originalMinor > salePriceMinor ? originalMinor : null;
}

function formatChineseDiscount(discountPercent) {
  return ((100 - discountPercent) / 10).toFixed(1).replace(/\.0$/, '');
}

function renderPriceBlock(activePrice, discountPercent, locale, copy, prefix) {
  const formattedSale = formatMoney(activePrice.displayPriceMinor, activePrice.currency, locale);
  const priceEl = element('strong', `${prefix}-price`, formattedSale);
  const originalMinor = computeOriginalPriceMinor(activePrice.displayPriceMinor, discountPercent);
  if (originalMinor === null) {
    return priceEl;
  }

  const formattedOriginal = formatMoney(originalMinor, activePrice.currency, locale);
  const wrap = element('div', `${prefix}-pricing`);
  const discountRow = element('div', `${prefix}-discount-row`);
  const originalEl = element('del', `${prefix}-original-price`, formattedOriginal);
  originalEl.setAttribute('aria-label', copy.originalPriceAria(formattedOriginal));
  const badgeEl = element('span', 'purchase-discount-badge', copy.discountBadge(discountPercent));

  discountRow.append(originalEl, badgeEl);
  wrap.append(priceEl, discountRow);
  return wrap;
}

function formatValidity(sku, locale, copy) {
  if (sku.licenseValidityMode === 'duration' && sku.licenseValidityDays) {
    return copy.daysValidity(sku.licenseValidityDays);
  }
  if (sku.licenseValidityMode === 'fixed_date' && sku.licenseFixedExpiresAt) {
    const formatted = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
      new Date(sku.licenseFixedExpiresAt),
    );
    return copy.expiresOn(formatted);
  }
  return copy.permanent;
}

const VERSION_PATTERN = /^(\d{1,2})\.(\d{1,2})\.(\d{1,2})$/;

function parseVersionParts(raw) {
  if (typeof raw !== 'string') return null;
  const match = VERSION_PATTERN.exec(raw.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersionParts(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function formatShortVersion(parts, raw) {
  return parts[2] === 0 ? `${parts[0]}.${parts[1]}` : raw;
}

function formatMajorSeries(minMaj, maxMaj) {
  const span = maxMaj - minMaj + 1;
  if (span <= 3) {
    const items = [];
    for (let major = minMaj; major <= maxMaj; major += 1) {
      items.push(`${major}.x`);
    }
    return items.join(' / ');
  }
  return `${minMaj}.x–${maxMaj}.x`;
}

function formatVersionRange(sku, copy) {
  const minRaw = typeof sku?.minVersion === 'string' ? sku.minVersion.trim() : '';
  const maxRaw = typeof sku?.maxVersion === 'string' ? sku.maxVersion.trim() : '';
  const min = parseVersionParts(minRaw);
  const max = parseVersionParts(maxRaw);
  if (!min || !max) return null;

  const cmp = compareVersionParts(min, max);
  const exactRange = cmp === 0 ? minRaw : `${minRaw} – ${maxRaw}`;
  const tooltip = copy.versionTooltip(exactRange);
  if (cmp > 0) {
    return { summary: copy.versionRange(minRaw, maxRaw), tooltip };
  }

  const [minMaj, minMin, minPat] = min;
  const [maxMaj, maxMin, maxPat] = max;
  const isZeroMin = minMaj === 0 && minMin === 0 && minPat === 0;
  const isTimeLimited =
    (sku.licenseValidityMode === 'duration' && Boolean(sku.licenseValidityDays))
    || (sku.licenseValidityMode === 'fixed_date' && Boolean(sku.licenseFixedExpiresAt));
  const isPerpetual = !isTimeLimited;
  const majorSpan = maxMaj - minMaj + 1;
  const shortMin = formatShortVersion(min, minRaw);

  if (cmp === 0) {
    return { summary: copy.versionOnly(minRaw), tooltip };
  }
  if (majorSpan >= 9) {
    return {
      summary: isPerpetual ? copy.versionLifetime : copy.versionAllInTerm,
      tooltip,
    };
  }
  if (maxMin === 99 && maxPat === 99) {
    if (minMaj === maxMaj) {
      const summary = minMin === 0 && minPat === 0
        ? copy.versionSingleMajor(minMaj)
        : copy.versionFromToMajor(shortMin, maxMaj);
      return { summary, tooltip };
    }
    if (isZeroMin) {
      return { summary: copy.versionUpTo(`${maxMaj}.x`), tooltip };
    }
    const summary = minMin === 0 && minPat === 0
      ? copy.versionMajorRange(formatMajorSeries(minMaj, maxMaj))
      : copy.versionThroughMajor(shortMin, maxMaj);
    return { summary, tooltip };
  }
  if (maxPat === 99) {
    if (minMaj === maxMaj && minMin === maxMin && minPat === 0) {
      return { summary: copy.versionMinorSeries(minMaj, minMin), tooltip };
    }
    if (isZeroMin) {
      return { summary: copy.versionUpTo(`${maxMaj}.${maxMin}.x`), tooltip };
    }
    return { summary: copy.versionThroughMinor(shortMin, maxMaj, maxMin), tooltip };
  }
  if (isZeroMin) {
    return { summary: copy.versionUpTo(`v${maxRaw}`), tooltip };
  }
  return { summary: copy.versionRange(minRaw, maxRaw), tooltip };
}

function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function metaRow(term, description) {
  const row = document.createElement('div');
  row.append(element('dt', '', term));
  row.append(element('dd', '', description));
  return row;
}

function versionMetaRow(term, skuId, versionInfo, closeOthers) {
  const row = element('div', 'sku-meta-version');
  const wrap = element('span', 'sku-version-tooltip-wrap');
  const tooltipId = `sku-version-tip-${String(skuId || '').replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const trigger = element('button', 'sku-version-trigger', versionInfo.summary);
  trigger.type = 'button';
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-describedby', tooltipId);
  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    const willOpen = !wrap.classList.contains('is-open');
    closeOthers(wrap);
    wrap.classList.toggle('is-open', willOpen);
    trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  });

  const tooltip = element('span', 'sku-version-tooltip', versionInfo.tooltip);
  tooltip.id = tooltipId;
  tooltip.setAttribute('role', 'tooltip');
  tooltip.addEventListener('click', (event) => {
    event.stopPropagation();
  });

  wrap.append(trigger, tooltip);
  const dd = element('dd', 'sku-version-value');
  dd.append(wrap);
  row.append(element('dt', '', term), dd);
  return row;
}

new PurchasePageController().init();
