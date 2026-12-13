// Kaghan Properties — Shared Header, Footer, Global Currency/Unit State, ⌘K Search, Tools Dock & Progressive Inquiry Drawer
// 100% Firestore-hydrated brand details, live listings/projects search, and maintenance mode.

window.KaghanSharedUI = {
    currency: localStorage.getItem('kaghan_currency') || 'PKR',
    areaUnit: localStorage.getItem('kaghan_area_unit') || 'marla',
    marlaSqFt: parseFloat(localStorage.getItem('kaghan_marla_sqft')) || 225,
    siteSettings: null,
    _cachedProjects: [],
    _cachedProperties: [],
    _cmdItems: [],
    _cmdIndex: 0,
    _activeToolTab: 'converter',
    _inquiryStep: 1,

    init: function () {
        if (window.KaghanMaintenance) window.KaghanMaintenance.init();
        this.renderHeader();
        this.renderFooter();
        this.renderModals();
        this.renderFloatingWhatsApp();
        this.ensureToastStack();
        this.initScrollHandlers();
        this.initKeyboardShortcuts();
        this.hydrateSiteSettings();
    },

    getActivePage: function () {
        const path = window.location.pathname.toLowerCase();
        if (path.includes('map.html') || /\/map\/?$/.test(path)) return 'map';
        if (path.includes('project-detail')) return 'project-detail';
        if (path.includes('projects.html') || path.includes('/projects') || path.includes('/properties')) return 'projects';
        if (path.includes('property.html') || path.includes('/property')) return 'property-detail';
        if (path.includes('blog.html') || path.includes('/blog')) return 'blog';
        if (path.includes('contact.html') || path.includes('/contact')) return 'contact';
        if (path.includes('about.html') || path.includes('/about')) return 'about';
        if (path.includes('privacy')) return 'privacy';
        return 'home';
    },

    esc: function (str) {
        return String(str || '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    },

    convertFromPKR: function (priceInPKR) {
        const cur = (this.currency || 'PKR').toUpperCase();
        const rates = { PKR: 1, USD: 1 / 278, AED: 1 / 75.8 };
        return Number(priceInPKR || 0) * (rates[cur] || 1);
    },

    formatPrice: function (priceInPKR) {
        if (!priceInPKR || isNaN(priceInPKR)) return 'Call for Price';
        const cur = (this.currency || 'PKR').toUpperCase();
        const converted = this.convertFromPKR(priceInPKR);

        if (cur === 'PKR') {
            if (converted >= 10000000) return `PKR ${(converted / 10000000).toFixed(2).replace(/\.00$/, '')} Crore`;
            if (converted >= 100000) return `PKR ${(converted / 100000).toFixed(2).replace(/\.00$/, '')} Lakh`;
            return `PKR ${Math.round(converted).toLocaleString('en-US')}`;
        }
        if (cur === 'USD') return `$${Math.round(converted).toLocaleString('en-US')}`;
        if (cur === 'AED') return `AED ${Math.round(converted).toLocaleString('en-US')}`;
        return `PKR ${Math.round(converted).toLocaleString('en-US')}`;
    },

    formatShortPrice: function (priceInPKR) {
        if (!priceInPKR || isNaN(priceInPKR)) return 'On Req.';
        const cur = (this.currency || 'PKR').toUpperCase();
        const converted = this.convertFromPKR(priceInPKR);

        if (cur === 'PKR') {
            if (converted >= 10000000) return `${(converted / 10000000).toFixed(2).replace(/\.00$/, '')} Cr`;
            if (converted >= 100000) return `${(converted / 100000).toFixed(1).replace(/\.0$/, '')} Lac`;
            return `${Math.round(converted).toLocaleString('en-US')}`;
        }
        if (cur === 'USD') {
            return converted >= 1000 ? `$${(converted / 1000).toFixed(converted >= 100000 ? 0 : 1).replace(/\.0$/, '')}K` : `$${Math.round(converted)}`;
        }
        if (cur === 'AED') {
            return converted >= 1000 ? `AED ${(converted / 1000).toFixed(converted >= 100000 ? 0 : 1).replace(/\.0$/, '')}K` : `AED ${Math.round(converted)}`;
        }
        return this.formatPrice(priceInPKR);
    },

    // Derive size in square feet from a plot/listing object regardless of source units
    getListingSqFt: function (p) {
        if (!p) return 0;
        if (p.sqYards && !isNaN(p.sqYards)) return Number(p.sqYards) * 9;
        const sizeNum = parseFloat(p.size);
        if (!sizeNum || isNaN(sizeNum)) return 0;
        const u = String(p.sizeUnit || 'marla').toLowerCase();
        if (u.includes('kanal')) return sizeNum * 20 * (this.marlaSqFt || 225);
        if (u.includes('yard') || u.includes('yd') || u.includes('gaz')) return sizeNum * 9;
        if (u.includes('sq.m') || u.includes('sqm') || u.includes('meter')) return sizeNum * 10.76391;
        if (u.includes('ft')) return sizeNum;
        return sizeNum * (this.marlaSqFt || 225);
    },

    formatAreaFromSqFt: function (sqft) {
        if (!sqft || isNaN(sqft)) return '';
        const unit = (this.areaUnit || 'marla').toLowerCase();
        const mFactor = this.marlaSqFt || 225;
        if (unit === 'sqft') return `${Math.round(sqft).toLocaleString('en-US')} Sq.Ft`;
        if (unit === 'sqyd') return `${Math.round(sqft / 9).toLocaleString('en-US')} Sq.Yd`;
        if (unit === 'sqm') return `${(sqft / 10.76391).toFixed(1).replace(/\.0$/, '')} Sq.M`;
        if (unit === 'kanal') return `${(sqft / (mFactor * 20)).toFixed(2).replace(/\.00$/, '')} Kanal`;
        return `${(sqft / mFactor).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')} Marla`;
    },

    formatListingArea: function (p) {
        const sqft = this.getListingSqFt(p);
        if (sqft > 0) return this.formatAreaFromSqFt(sqft);
        if (p && p.plotDimensions) return String(p.plotDimensions);
        return '';
    },

    setCurrency: function (cur) {
        this.currency = String(cur || 'PKR').toUpperCase();
        localStorage.setItem('kaghan_currency', this.currency);
        this.syncHeaderSelectors();
        this.recalcToolsIfOpen();
        window.dispatchEvent(new CustomEvent('marketStateChanged', {
            detail: { currency: this.currency, areaUnit: this.areaUnit }
        }));
    },

    setAreaUnit: function (unit) {
        this.areaUnit = String(unit || 'marla').toLowerCase();
        localStorage.setItem('kaghan_area_unit', this.areaUnit);
        this.syncHeaderSelectors();
        this.recalcToolsIfOpen();
        window.dispatchEvent(new CustomEvent('marketStateChanged', {
            detail: { currency: this.currency, areaUnit: this.areaUnit }
        }));
    },

    syncHeaderSelectors: function () {
        document.querySelectorAll('[data-kp-currency]').forEach(btn => {
            const active = btn.getAttribute('data-kp-currency') === this.currency;
            btn.className = active
                ? 'px-2 py-0.5 rounded bg-teal-600 text-white font-bold transition-colors cursor-pointer'
                : 'px-2 py-0.5 rounded text-slate-300 hover:text-white font-semibold transition-colors cursor-pointer';
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        document.querySelectorAll('[data-kp-unit]').forEach(btn => {
            const active = btn.getAttribute('data-kp-unit') === this.areaUnit;
            btn.className = active
                ? 'px-2 py-0.5 rounded bg-white/15 text-teal-300 border border-teal-400/50 font-bold transition-colors cursor-pointer'
                : 'px-2 py-0.5 rounded text-slate-400 hover:text-white border border-transparent font-medium transition-colors cursor-pointer';
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        const selUnit = document.getElementById('header-area-select');
        if (selUnit) selUnit.value = this.areaUnit;
        const selCur = document.getElementById('header-currency-select');
        if (selCur) selCur.value = this.currency;
    },

    getWhatsAppHref: function (message = '') {
        const phone = (this.siteSettings && this.siteSettings.contact && this.siteSettings.contact.phone) || '';
        const digits = phone.replace(/[^0-9]/g, '');
        if (!digits) return 'contact.html';
        return message ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : `https://wa.me/${digits}`;
    },

    getPhoneHref: function () {
        const phone = (this.siteSettings && this.siteSettings.contact && this.siteSettings.contact.phone) || '';
        const clean = phone.replace(/[^0-9+]/g, '');
        return clean ? `tel:${clean}` : 'contact.html';
    },

    renderHeader: function () {
        const active = this.getActivePage();
        const headerContainer = document.getElementById('site-header') || document.querySelector('nav');
        if (!headerContainer) return;

        const navCls = (isAct) => isAct
            ? 'px-3 py-1.5 rounded-lg bg-teal-50 text-teal-800 border border-teal-600/30 font-bold transition-colors'
            : 'px-3 py-1.5 rounded-lg text-slate-700 hover:text-teal-800 hover:bg-slate-100/80 font-semibold transition-colors';

        const currencies = ['PKR', 'USD', 'AED'];
        const units = [
            { k: 'marla', l: 'Marla' },
            { k: 'kanal', l: 'Kanal' },
            { k: 'sqyd', l: 'Sq.Yd' },
            { k: 'sqft', l: 'Sq.Ft' },
            { k: 'sqm', l: 'Sq.M' }
        ];

        const navHtml = `
            <header id="main-site-header" class="sticky top-0 z-50 w-full bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-xs">
                <!-- Layer 1: Slim 32px Obsidian Utility Bar -->
                <div class="bg-[#0A0D12] text-slate-300 border-b border-white/10 text-[11px] h-8 hidden sm:flex items-center">
                    <div class="maximized-container w-full flex items-center justify-between gap-3">
                        <div class="flex items-center gap-3 min-w-0">
                            <div class="flex items-center gap-1 bg-white/5 border border-white/10 rounded-md p-0.5 font-mono-num" role="group" aria-label="Currency Selector">
                                ${currencies.map(c => `<button type="button" data-kp-currency="${c}" onclick="window.KaghanSharedUI.setCurrency('${c}')" class="px-2 py-0.5 rounded">${c}</button>`).join('')}
                            </div>
                            <div class="hidden md:flex items-center gap-0.5 bg-white/5 border border-white/10 rounded-md p-0.5 font-mono-num" role="group" aria-label="Area Unit Preference">
                                ${units.map(u => `<button type="button" data-kp-unit="${u.k}" onclick="window.KaghanSharedUI.setAreaUnit('${u.k}')" class="px-2 py-0.5 rounded">${u.l}</button>`).join('')}
                            </div>
                            <span class="hidden xl:inline-flex items-center gap-1.5 text-slate-400 truncate">
                                <i class="fa-solid fa-location-dot text-amber-500 text-[10px]" aria-hidden="true"></i>
                                <span class="shared-address-text truncate"></span>
                            </span>
                        </div>

                        <div class="flex items-center gap-3 shrink-0">
                            <a href="contact.html" target="_blank" rel="noopener" class="shared-wa-link inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-950/90 border border-teal-500/40 text-emerald-300 hover:text-white font-semibold transition-colors">
                                <span class="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true"></span>
                                <span>Advisor Online &bull; WhatsApp</span>
                            </a>
                            <a href="contact.html" class="shared-phone-link hidden lg:inline-flex items-center gap-1.5 text-white hover:text-amber-400 font-semibold font-mono-num transition-colors">
                                <i class="fa-solid fa-phone text-teal-400 text-[10px]" aria-hidden="true"></i>
                                <span class="shared-phone-text">Contact Desk</span>
                            </a>
                        </div>
                    </div>
                </div>

                <!-- Layer 2: 56px Sticky Architectural Nav Bar -->
                <div class="h-14 flex items-center">
                    <div class="maximized-container w-full flex items-center justify-between gap-3 text-xs">
                        <!-- Left: Official Kaghan Properties Logo & Wordmark -->
                        <a href="index.html" class="flex items-center gap-2.5 group shrink-0">
                            <div class="p-1.5 rounded-xl bg-white border border-slate-200 shadow-xs group-hover:border-teal-600 transition-colors flex items-center justify-center shrink-0">
                                <img src="assets/images/logo.png" alt="Kaghan Properties" class="shared-logo-img h-7 sm:h-8 w-auto object-contain" onerror="this.src='assets/images/logo.png'">
                            </div>
                            <div class="flex flex-col" translate="no">
                                <span class="shared-site-name text-sm sm:text-base font-extrabold tracking-tight uppercase font-display text-[#0A0D12] leading-none group-hover:text-teal-700 transition-colors">Kaghan Properties</span>
                                <span class="shared-site-subtitle text-[9px] text-amber-700 tracking-[0.2em] uppercase font-bold mt-0.5">Islamabad &bull; Northern Estates</span>
                            </div>
                        </a>

                        <!-- Center: Strictly 5 Primary Links -->
                        <nav aria-label="Main Navigation" class="hidden lg:flex items-center gap-1 text-[13px]">
                            <a href="map.html" class="${navCls(active === 'map')} inline-flex items-center gap-1.5">
                                <i class="fa-solid fa-map-location-dot text-teal-700 text-xs" aria-hidden="true"></i>
                                <span>Plot Map</span>
                            </a>
                            <a href="projects.html" class="${navCls(active === 'projects')}">Listings</a>
                            <a href="index.html#home-projects-section" class="${navCls(active === 'project-detail')}">Projects</a>
                            <button type="button" onclick="window.KaghanSharedUI.openToolsDock('converter')" class="${navCls(false)} cursor-pointer inline-flex items-center gap-1.5">
                                <i class="fa-solid fa-sliders text-teal-700 text-[11px]" aria-hidden="true"></i>
                                <span>Tools</span>
                            </button>
                            <a href="contact.html" class="${navCls(active === 'contact')}">Contact</a>
                        </nav>

                        <!-- Right: ⌘K Trigger & High-Impact Action CTA -->
                        <div class="flex items-center gap-2 shrink-0">
                            <button type="button" onclick="window.KaghanSharedUI.openCmdPalette()" aria-label="Quick Search Command Palette" class="inline-flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 border border-slate-300 text-slate-700 text-xs font-semibold transition-colors cursor-pointer">
                                <i class="fa-solid fa-magnifying-glass text-teal-700 text-[11px]" aria-hidden="true"></i>
                                <span class="hidden sm:inline text-slate-500">Search Plot / Tool</span>
                                <kbd class="font-mono-num text-[10px] font-bold bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-700 hidden md:inline">⌘K</kbd>
                            </button>

                            <button type="button" onclick="window.KaghanSharedUI.openInquiryDrawer()" class="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-xs shadow-xs transition-colors cursor-pointer">
                                <i class="fa-solid fa-phone-volume text-[11px]" aria-hidden="true"></i>
                                <span>Get Callback</span>
                            </button>

                            <button type="button" onclick="window.KaghanSharedUI.toggleMobileMenu()" aria-label="Open Navigation Menu" class="lg:hidden w-9 h-9 inline-flex items-center justify-center rounded-xl bg-slate-100 border border-slate-300 text-[#0A0D12] hover:border-teal-600 cursor-pointer">
                                <i class="fa-solid fa-bars text-sm" aria-hidden="true"></i>
                            </button>
                        </div>
                    </div>
                </div>
            </header>

            <!-- Mobile Navigation Sheet -->
            <div id="mobile-menu-drawer" onclick="if(event.target === this) window.KaghanSharedUI.toggleMobileMenu()" class="fixed inset-0 bg-[#0A0D12]/75 backdrop-blur-xs z-[90] hidden flex flex-col justify-end" data-lenis-prevent>
                <div class="bg-white rounded-t-3xl border-t-4 border-teal-700 p-5 space-y-4 shadow-2xl max-h-[88dvh] overflow-y-auto">
                    <div class="flex justify-between items-center border-b border-slate-200 pb-3">
                        <div class="flex items-center gap-2.5" translate="no">
                            <img src="assets/images/logo.png" alt="Kaghan Properties" class="shared-logo-img h-7 w-auto object-contain" onerror="this.src='assets/images/logo.png'">
                            <span class="shared-site-name font-extrabold font-display text-base text-[#0A0D12] uppercase">Kaghan Properties</span>
                        </div>
                        <button type="button" onclick="window.KaghanSharedUI.toggleMobileMenu()" aria-label="Close Menu" class="w-8 h-8 rounded-full bg-slate-100 border border-slate-300 text-slate-700 flex items-center justify-center cursor-pointer">
                            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                        </button>
                    </div>

                    <!-- Mobile Currency & Area Unit Controls -->
                    <div class="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
                        <div>
                            <label for="header-currency-select" class="text-[10px] font-bold uppercase text-slate-500 block mb-1">Currency</label>
                            <select id="header-currency-select" onchange="window.KaghanSharedUI.setCurrency(this.value)" class="w-full bg-white border border-slate-300 rounded-lg px-2 py-1.5 font-bold font-mono-num text-[#0A0D12]">
                                <option value="PKR" ${this.currency === 'PKR' ? 'selected' : ''}>PKR</option>
                                <option value="USD" ${this.currency === 'USD' ? 'selected' : ''}>USD</option>
                                <option value="AED" ${this.currency === 'AED' ? 'selected' : ''}>AED</option>
                            </select>
                        </div>
                        <div>
                            <label for="header-area-select" class="text-[10px] font-bold uppercase text-slate-500 block mb-1">Area Unit</label>
                            <select id="header-area-select" onchange="window.KaghanSharedUI.setAreaUnit(this.value)" class="w-full bg-white border border-slate-300 rounded-lg px-2 py-1.5 font-bold font-mono-num text-[#0A0D12]">
                                ${units.map(u => `<option value="${u.k}" ${this.areaUnit === u.k ? 'selected' : ''}>${u.l}</option>`).join('')}
                            </select>
                        </div>
                    </div>

                    <div class="space-y-1 text-sm font-bold text-[#0A0D12] divide-y divide-slate-200">
                        <a href="map.html" onclick="window.KaghanSharedUI.toggleMobileMenu()" class="block py-2.5 text-teal-700">Full-Screen Plot Map (GIS)</a>
                        <a href="projects.html" class="block py-2.5 hover:text-teal-700">All Listings</a>
                        <a href="index.html#home-projects-section" onclick="window.KaghanSharedUI.toggleMobileMenu()" class="block py-2.5 hover:text-teal-700">Projects</a>
                        <button type="button" onclick="window.KaghanSharedUI.toggleMobileMenu(); window.KaghanSharedUI.openToolsDock('converter');" class="w-full text-left py-2.5 hover:text-teal-700 cursor-pointer">Financial &amp; Area Tools</button>
                        <a href="about.html" class="block py-2.5 hover:text-teal-700">About Advisory</a>
                        <a href="contact.html" class="block py-2.5 hover:text-teal-700">Contact</a>
                    </div>

                    <div class="grid grid-cols-2 gap-2.5 pt-1">
                        <button type="button" onclick="window.KaghanSharedUI.toggleMobileMenu(); window.KaghanSharedUI.openInquiryDrawer();" class="py-2.5 rounded-xl bg-[#D97706] text-white text-xs font-bold text-center cursor-pointer">Get Callback</button>
                        <a href="contact.html" target="_blank" rel="noopener" class="shared-wa-link py-2.5 rounded-xl bg-teal-700 text-white text-xs font-bold text-center">WhatsApp Advisor</a>
                    </div>
                </div>
            </div>
        `;

        if (headerContainer.tagName === 'NAV' || headerContainer.tagName === 'HEADER') {
            headerContainer.outerHTML = navHtml;
        } else {
            headerContainer.innerHTML = navHtml;
        }
        this.syncHeaderSelectors();
    },

    toggleMobileMenu: function () {
        const drawer = document.getElementById('mobile-menu-drawer');
        if (drawer) {
            drawer.classList.toggle('hidden');
            document.body.style.overflow = drawer.classList.contains('hidden') ? '' : 'hidden';
        }
    },

    // Clean Obsidian Footer without duplicate calculator blocks
    renderFooter: function () {
        const footerContainer = document.getElementById('site-footer') || document.querySelector('footer');
        if (!footerContainer) return;

        const footerHtml = `
            <footer class="bg-[#0A0D12] text-slate-300 text-xs border-t border-white/10 relative z-10">
                <div class="maximized-container py-12">
                    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-8 pb-10 border-b border-white/10">
                        <div class="lg:col-span-4 space-y-4 lg:pr-6 lg:border-r lg:border-white/10">
                            <a href="index.html" class="inline-flex items-center gap-3" translate="no">
                                <div class="p-1.5 rounded-xl bg-white border border-emerald-500/70 shadow-xs flex items-center justify-center shrink-0">
                                    <img src="assets/images/logo.png" alt="Kaghan Properties" class="shared-logo-img h-8 w-auto object-contain" onerror="this.src='assets/images/logo.png'">
                                </div>
                                <div>
                                    <div class="shared-site-name font-extrabold font-display text-white text-base uppercase tracking-tight leading-none">Kaghan Properties</div>
                                    <div class="shared-site-subtitle text-[9px] text-amber-400 uppercase tracking-[0.2em] font-bold mt-1">Real Estate &amp; Spatial Advisory</div>
                                </div>
                            </a>
                            <p class="shared-footer-bio text-slate-400 leading-relaxed text-xs max-w-sm"></p>
                            <div class="flex items-center gap-2 pt-1">
                                <a href="contact.html" target="_blank" rel="noopener" aria-label="WhatsApp" class="shared-wa-link w-9 h-9 rounded-xl bg-white/5 border border-white/10 hover:border-teal-500 hover:bg-teal-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors">
                                    <i class="fa-brands fa-whatsapp text-sm" aria-hidden="true"></i>
                                </a>
                                <a href="contact.html" aria-label="Call Office" class="shared-phone-link w-9 h-9 rounded-xl bg-white/5 border border-white/10 hover:border-teal-500 hover:bg-teal-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors">
                                    <i class="fa-solid fa-phone text-xs" aria-hidden="true"></i>
                                </a>
                                <a href="contact.html" aria-label="Email Office" class="shared-email-link w-9 h-9 rounded-xl bg-white/5 border border-white/10 hover:border-teal-500 hover:bg-teal-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors">
                                    <i class="fa-solid fa-envelope text-xs" aria-hidden="true"></i>
                                </a>
                            </div>
                        </div>

                        <div class="lg:col-span-2 space-y-3">
                            <h3 class="text-white font-bold font-display text-xs uppercase tracking-wider pb-2 border-b border-white/10">Navigation</h3>
                            <ul class="space-y-2.5 text-slate-400 font-medium">
                                <li><a href="map.html" class="hover:text-teal-400 transition-colors">Full-Screen Plot Map (GIS)</a></li>
                                <li><a href="projects.html" class="hover:text-teal-400 transition-colors">Verified Listings</a></li>
                                <li><a href="about.html" class="hover:text-teal-400 transition-colors">Advisory Desk</a></li>
                                <li><a href="blog.html" class="hover:text-teal-400 transition-colors">Market Insights</a></li>
                                <li><a href="contact.html" class="hover:text-teal-400 transition-colors">Contact Us</a></li>
                            </ul>
                        </div>

                        <div class="lg:col-span-3 space-y-3">
                            <h3 class="text-white font-bold font-display text-xs uppercase tracking-wider pb-2 border-b border-white/10">Projects &amp; Workbench</h3>
                            <ul id="shared-footer-projects" class="space-y-2.5 text-slate-400 font-medium">
                                <li><a href="projects.html?type=residential_plot" class="hover:text-teal-400 transition-colors">Residential Plots</a></li>
                                <li><a href="projects.html?type=commercial_plot" class="hover:text-teal-400 transition-colors">Commercial Plots</a></li>
                                <li><button type="button" onclick="window.KaghanSharedUI.openToolsDock('converter')" class="hover:text-amber-400 transition-colors cursor-pointer">Open Real-Estate Tools Dock</button></li>
                            </ul>
                        </div>

                        <div class="lg:col-span-3 space-y-3">
                            <h3 class="text-white font-bold font-display text-xs uppercase tracking-wider pb-2 border-b border-white/10">Direct Advisory</h3>
                            <div class="bg-white/[0.03] border border-white/10 rounded-2xl p-4 space-y-2.5">
                                <div class="flex items-start gap-2.5">
                                    <i class="fa-solid fa-location-dot text-teal-400 mt-0.5" aria-hidden="true"></i>
                                    <span class="shared-address-text text-slate-300 leading-snug"></span>
                                </div>
                                <div class="flex items-center gap-2.5">
                                    <i class="fa-solid fa-phone text-teal-400" aria-hidden="true"></i>
                                    <a href="contact.html" class="shared-phone-link text-white hover:text-teal-400 font-bold font-mono-num"><span class="shared-phone-text">Contact Us</span></a>
                                </div>
                                <div class="flex items-center gap-2.5">
                                    <i class="fa-solid fa-envelope text-amber-400" aria-hidden="true"></i>
                                    <a href="contact.html" class="shared-email-link text-slate-300 hover:text-teal-400 truncate"><span class="shared-email-text"></span></a>
                                </div>
                                <button type="button" onclick="window.KaghanSharedUI.openInquiryDrawer()" class="mt-1 w-full py-2.5 px-3 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer">
                                    <i class="fa-solid fa-calendar-check text-xs" aria-hidden="true"></i> Request Advisor Callback
                                </button>
                            </div>
                        </div>
                    </div>

                    <div class="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-500">
                        <div>&copy; ${new Date().getFullYear()} <span class="shared-site-name text-slate-300 font-bold" translate="no">Kaghan Properties</span>. All rights reserved.</div>
                        <div class="flex items-center gap-4">
                            <a href="privacy-policy.html" class="hover:text-teal-400 transition-colors">Privacy Policy</a>
                            <span class="text-slate-700">&bull;</span>
                            <a href="contact.html" class="hover:text-teal-400 transition-colors">Contact</a>
                            <span class="text-slate-700">&bull;</span>
                            <a href="admin/index.html" class="hover:text-teal-400 transition-colors">Admin CMS</a>
                        </div>
                    </div>
                </div>
            </footer>

            <button type="button" id="back-to-top" onclick="window.scrollTo({top: 0, behavior: 'smooth'})" class="back-to-top-btn" aria-label="Back to top">
                <i class="fa-solid fa-arrow-up text-sm" aria-hidden="true"></i>
            </button>
        `;

        if (footerContainer.tagName === 'FOOTER') {
            footerContainer.outerHTML = footerHtml;
        } else {
            footerContainer.innerHTML = footerHtml;
        }
    },

    ensureToastStack: function () {
        if (!document.getElementById('kp-toast-stack')) {
            const stack = document.createElement('div');
            stack.id = 'kp-toast-stack';
            stack.setAttribute('aria-live', 'polite');
            document.body.appendChild(stack);
        }
    },

    toast: function (title, description = '', type = 'success') {
        this.ensureToastStack();
        const stack = document.getElementById('kp-toast-stack');
        const el = document.createElement('div');
        el.className = `kp-toast ${type === 'error' ? 'kp-toast-error' : (type === 'warn' ? 'kp-toast-warn' : '')}`;
        const iconCls = type === 'error' ? 'fa-circle-exclamation text-rose-400' : (type === 'warn' ? 'fa-triangle-exclamation text-amber-400' : 'fa-circle-check text-emerald-400');
        el.innerHTML = `
            <i class="fa-solid ${iconCls} text-sm mt-0.5 shrink-0" aria-hidden="true"></i>
            <div class="flex-1 min-w-0">
                <div class="font-bold text-white leading-snug">${this.esc(title)}</div>
                ${description ? `<div class="text-slate-300 text-[11px] mt-0.5 leading-snug">${this.esc(description)}</div>` : ''}
            </div>
        `;
        stack.appendChild(el);
        setTimeout(() => {
            el.style.opacity = '0';
            el.style.transform = 'translateY(-6px)';
            el.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
            setTimeout(() => el.remove(), 220);
        }, 4200);
    },

    renderModals: function () {
        if (document.getElementById('global-modals-root')) return;
        const div = document.createElement('div');
        div.id = 'global-modals-root';
        div.innerHTML = `
            <!-- 1. Global ⌘K Command Palette -->
            <div id="kp-cmdk-modal" onclick="if(event.target === this) window.KaghanSharedUI.closeCmdPalette()" class="fixed inset-0 bg-[#0A0D12]/80 backdrop-blur-sm z-[130] hidden flex items-start justify-center pt-[10vh] p-4" role="dialog" aria-modal="true" aria-label="Quick Search Command Palette" data-lenis-prevent>
                <div class="bg-white border border-slate-300 rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[75vh]">
                    <div class="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 bg-slate-50">
                        <i class="fa-solid fa-magnifying-glass text-teal-700 text-sm" aria-hidden="true"></i>
                        <input id="kp-cmdk-input" type="text" autocomplete="off" spellcheck="false" placeholder="Jump to Plot # (e.g. D-318), Project, Ballot Phase, or Tool…" oninput="window.KaghanSharedUI.updateCmdResults()" class="flex-1 bg-transparent text-sm font-semibold text-[#0A0D12] placeholder-slate-400 border-0 focus:outline-none">
                        <button type="button" onclick="window.KaghanSharedUI.closeCmdPalette()" class="text-[11px] font-mono-num px-2 py-1 rounded bg-white border border-slate-300 text-slate-500 hover:text-[#0A0D12] cursor-pointer">ESC</button>
                    </div>
                    <div id="kp-cmdk-results" class="overflow-y-auto p-2 space-y-1 text-xs kp-scroll-thin"></div>
                    <div class="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
                        <span>Use <kbd class="font-mono-num bg-white border border-slate-300 px-1 rounded">&uarr;</kbd> <kbd class="font-mono-num bg-white border border-slate-300 px-1 rounded">&darr;</kbd> &amp; <kbd class="font-mono-num bg-white border border-slate-300 px-1 rounded">Enter</kbd> to navigate</span>
                        <span class="font-mono-num text-teal-700 font-semibold">Firestore Live Index</span>
                    </div>
                </div>
            </div>

            <!-- 2. Unified Real-Estate Financial & Utility Tools Dock -->
            <div id="kp-tools-modal" onclick="if(event.target === this) window.KaghanSharedUI.closeToolsDock()" class="fixed inset-0 bg-[#0A0D12]/80 backdrop-blur-sm z-[125] hidden flex items-center justify-center p-3 sm:p-5" role="dialog" aria-modal="true" aria-label="Real Estate Tools Workbench" data-lenis-prevent>
                <div class="bg-white rounded-2xl border border-slate-300 max-w-3xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                    <div class="bg-[#0A0D12] text-white px-5 py-4 flex items-center justify-between gap-3 border-b border-white/10">
                        <div class="flex items-center gap-3">
                            <span class="w-8 h-8 rounded-lg bg-teal-600/25 border border-teal-400/40 text-emerald-400 flex items-center justify-center"><i class="fa-solid fa-compass-drafting text-sm" aria-hidden="true"></i></span>
                            <div>
                                <h3 class="text-base font-extrabold font-display text-white leading-tight">Precision Property Workbench</h3>
                                <p class="text-[11px] text-slate-400">Active Currency: <span id="tools-active-cur" class="font-mono-num text-amber-400 font-bold">PKR</span></p>
                            </div>
                        </div>
                        <button type="button" onclick="window.KaghanSharedUI.closeToolsDock()" aria-label="Close Workbench" class="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer">
                            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                        </button>
                    </div>

                    <!-- Tool Tabs -->
                    <div class="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-1.5 text-xs" role="tablist">
                        <button type="button" role="tab" id="tool-tab-converter" onclick="window.KaghanSharedUI.switchToolTab('converter')" class="px-3.5 py-1.5 rounded-lg font-bold cursor-pointer">Area Unit Converter</button>
                        <button type="button" role="tab" id="tool-tab-loan" onclick="window.KaghanSharedUI.switchToolTab('loan')" class="px-3.5 py-1.5 rounded-lg font-bold cursor-pointer">Payment &amp; Loan Calculator</button>
                        <button type="button" role="tab" id="tool-tab-construction" onclick="window.KaghanSharedUI.switchToolTab('construction')" class="px-3.5 py-1.5 rounded-lg font-bold cursor-pointer">Construction Cost Estimator</button>
                    </div>

                    <div class="p-5 overflow-y-auto kp-scroll-thin flex-1">
                        <!-- TAB 1: AREA CONVERTER -->
                        <div id="tool-panel-converter" class="space-y-4 text-xs">
                            <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                                <span class="text-slate-600 font-medium">Bidirectional Pakistani Real-Estate Area Measurement</span>
                                <div class="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200 font-mono-num">
                                    <button type="button" id="marla-std-225" onclick="window.KaghanSharedUI.setMarlaStandard(225)" class="px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer">225 Sq.Ft (DHA / Urban)</button>
                                    <button type="button" id="marla-std-272" onclick="window.KaghanSharedUI.setMarlaStandard(272.25)" class="px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer">272.25 Sq.Ft (Revenue)</button>
                                </div>
                            </div>
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label for="converter-input-val" class="font-bold text-[#0A0D12] block mb-1">Input Value</label>
                                    <input type="number" id="converter-input-val" value="5" min="0" step="any" oninput="window.KaghanSharedUI.recalcUnits()" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-bold font-mono-num text-[#0A0D12]">
                                </div>
                                <div>
                                    <label for="converter-from-unit" class="font-bold text-[#0A0D12] block mb-1">From Unit</label>
                                    <select id="converter-from-unit" onchange="window.KaghanSharedUI.recalcUnits()" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 font-semibold text-[#0A0D12]">
                                        <option value="marla">Marla</option>
                                        <option value="kanal">Kanal (20 Marla)</option>
                                        <option value="sqyd">Square Yards (Gaz)</option>
                                        <option value="sqft">Square Feet (Sq.Ft)</option>
                                        <option value="sqm">Square Meters (Sq.M)</option>
                                    </select>
                                </div>
                            </div>
                            <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
                                <div class="p-3.5 rounded-xl bg-teal-50/70 border border-teal-600/25">
                                    <div class="text-[10px] font-bold uppercase text-teal-800">Marla</div>
                                    <div id="res-marla" class="text-base font-extrabold font-mono-num text-[#0A0D12] mt-1">5.00</div>
                                </div>
                                <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                                    <div class="text-[10px] font-bold uppercase text-slate-500">Kanal</div>
                                    <div id="res-kanal" class="text-base font-extrabold font-mono-num text-[#0A0D12] mt-1">0.25</div>
                                </div>
                                <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                                    <div class="text-[10px] font-bold uppercase text-slate-500">Sq. Yards</div>
                                    <div id="res-sqyd" class="text-base font-extrabold font-mono-num text-[#0A0D12] mt-1">125</div>
                                </div>
                                <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                                    <div class="text-[10px] font-bold uppercase text-slate-500">Sq. Feet</div>
                                    <div id="res-sqft" class="text-base font-extrabold font-mono-num text-[#0A0D12] mt-1">1,125</div>
                                </div>
                                <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 col-span-2 sm:col-span-1">
                                    <div class="text-[10px] font-bold uppercase text-slate-500">Sq. Meters</div>
                                    <div id="res-sqm" class="text-base font-extrabold font-mono-num text-[#0A0D12] mt-1">104.5</div>
                                </div>
                            </div>
                        </div>

                        <!-- TAB 2: LOAN & PAYMENT PLAN CALCULATOR -->
                        <div id="tool-panel-loan" class="hidden grid grid-cols-1 md:grid-cols-12 gap-5 text-xs items-center">
                            <div class="md:col-span-7 space-y-3.5">
                                <div>
                                    <div class="flex justify-between font-bold text-[#0A0D12] mb-1">
                                        <label for="calc-price">Property Price (PKR Base)</label>
                                        <span id="calc-price-lbl" class="font-mono-num text-teal-700">PKR 3.5 Crore</span>
                                    </div>
                                    <input type="range" id="calc-price" min="5000000" max="250000000" step="500000" value="35000000" oninput="window.KaghanSharedUI.recalcLoan()" class="w-full accent-teal-700 cursor-pointer">
                                </div>
                                <div>
                                    <div class="flex justify-between font-bold text-[#0A0D12] mb-1">
                                        <label for="calc-dp">Down Payment</label>
                                        <span id="calc-dp-lbl" class="font-mono-num text-teal-700">25%</span>
                                    </div>
                                    <input type="range" id="calc-dp" min="10" max="70" step="5" value="25" oninput="window.KaghanSharedUI.recalcLoan()" class="w-full accent-teal-700 cursor-pointer">
                                </div>
                                <div class="grid grid-cols-2 gap-3">
                                    <div>
                                        <div class="flex justify-between font-bold text-[#0A0D12] mb-1">
                                            <label for="calc-years">Tenure</label>
                                            <span id="calc-years-lbl" class="font-mono-num text-teal-700">4 Years</span>
                                        </div>
                                        <input type="range" id="calc-years" min="1" max="20" step="1" value="4" oninput="window.KaghanSharedUI.recalcLoan()" class="w-full accent-teal-700 cursor-pointer">
                                    </div>
                                    <div>
                                        <div class="flex justify-between font-bold text-[#0A0D12] mb-1">
                                            <label for="calc-rate">Annual Rate</label>
                                            <span id="calc-rate-lbl" class="font-mono-num text-teal-700">0%</span>
                                        </div>
                                        <input type="range" id="calc-rate" min="0" max="22" step="0.5" value="0" oninput="window.KaghanSharedUI.recalcLoan()" class="w-full accent-teal-700 cursor-pointer">
                                    </div>
                                </div>
                            </div>

                            <div class="md:col-span-5 bg-[#0A0D12] text-white rounded-2xl p-4 space-y-3 border border-white/10">
                                <div class="flex items-center justify-between gap-3">
                                    <svg viewBox="0 0 100 100" class="w-24 h-24 shrink-0" aria-hidden="true">
                                        <circle cx="50" cy="50" r="38" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="14"></circle>
                                        <circle id="calc-donut-dp" cx="50" cy="50" r="38" fill="none" stroke="#0F766E" stroke-width="14" stroke-dasharray="60 240" transform="rotate(-90 50 50)"></circle>
                                        <circle id="calc-donut-markup" cx="50" cy="50" r="38" fill="none" stroke="#D97706" stroke-width="14" stroke-dasharray="0 240" transform="rotate(-90 50 50)"></circle>
                                    </svg>
                                    <div class="min-w-0">
                                        <div class="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Quarterly Installment</div>
                                        <div id="calc-quarterly-out" class="text-lg font-extrabold font-mono-num text-emerald-400">—</div>
                                        <div class="text-[10px] text-slate-400 mt-1">Monthly: <span id="calc-monthly-out" class="font-mono-num text-white font-bold">—</span></div>
                                    </div>
                                </div>
                                <div class="pt-2 border-t border-white/10 space-y-1.5 text-[11px]">
                                    <div class="flex justify-between"><span class="text-slate-400 flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-teal-600"></span>Down Payment</span><span id="calc-dp-amount" class="font-mono-num font-bold text-white">—</span></div>
                                    <div class="flex justify-between"><span class="text-slate-400 flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-amber-500"></span>Total Financing Cost</span><span id="calc-markup-amount" class="font-mono-num font-bold text-amber-400">—</span></div>
                                </div>
                            </div>
                        </div>

                        <!-- TAB 3: CONSTRUCTION COST ESTIMATOR -->
                        <div id="tool-panel-construction" class="hidden space-y-4 text-xs">
                            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label for="const-finish" class="font-bold text-[#0A0D12] block mb-1">Specification Standard</label>
                                    <select id="const-finish" onchange="window.KaghanSharedUI.recalcConstruction()" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold text-[#0A0D12]">
                                        <option value="2950">Grey Structure (PKR 2,950 / sq.ft)</option>
                                        <option value="6200" selected>Turnkey Luxury A+ (PKR 6,200 / sq.ft)</option>
                                        <option value="7800">Signature Imported Finish (PKR 7,800 / sq.ft)</option>
                                    </select>
                                </div>
                                <div>
                                    <label for="const-area" class="font-bold text-[#0A0D12] block mb-1">Covered Area (Sq.Ft)</label>
                                    <input type="number" id="const-area" value="3200" min="500" max="30000" step="100" oninput="window.KaghanSharedUI.recalcConstruction()" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-bold font-mono-num text-[#0A0D12]">
                                </div>
                                <div>
                                    <label for="const-preset" class="font-bold text-[#0A0D12] block mb-1">Quick Villa Preset</label>
                                    <select id="const-preset" onchange="const v=Number(this.value); if(v){ document.getElementById('const-area').value=v; window.KaghanSharedUI.recalcConstruction(); }" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 font-semibold text-[#0A0D12]">
                                        <option value="2000">5 Marla Double Storey (~2,000 sq.ft)</option>
                                        <option value="3200" selected>10 Marla Double Storey (~3,200 sq.ft)</option>
                                        <option value="5400">1 Kanal Double + Basement (~5,400 sq.ft)</option>
                                    </select>
                                </div>
                            </div>
                            <div class="bg-[#0A0D12] text-white rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                                <div>
                                    <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Estimated Total Budget</div>
                                    <div id="const-total-out" class="text-2xl font-extrabold font-mono-num text-emerald-400 mt-0.5">—</div>
                                </div>
                                <div class="grid grid-cols-3 gap-4 text-right font-mono-num">
                                    <div><span class="text-[10px] text-slate-400 block">Structure (48%)</span><strong id="const-struct-out" class="text-white">—</strong></div>
                                    <div><span class="text-[10px] text-slate-400 block">MEP &amp; HVAC (18%)</span><strong id="const-mep-out" class="text-white">—</strong></div>
                                    <div><span class="text-[10px] text-slate-400 block">Finishing (34%)</span><strong id="const-fin-out" class="text-amber-400">—</strong></div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- 3. Progressive 2-Step Advisor Inquiry Drawer -->
            <div id="kp-inquiry-drawer" onclick="if(event.target === this) window.KaghanSharedUI.closeInquiryDrawer()" class="fixed inset-0 bg-[#0A0D12]/75 backdrop-blur-xs z-[135] hidden flex justify-end" role="dialog" aria-modal="true" aria-label="Request Senior Advisor Callback" data-lenis-prevent>
                <div class="bg-white w-full max-w-md h-full shadow-2xl border-l border-slate-200 flex flex-col">
                    <div class="bg-[#0A0D12] text-white px-5 py-4 flex items-center justify-between border-b border-white/10">
                        <div>
                            <div class="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                                <span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span> Priority Concierge Desk
                            </div>
                            <h3 class="text-base font-extrabold font-display text-white mt-0.5">Advisor Callback &amp; Site Visit</h3>
                        </div>
                        <button type="button" onclick="window.KaghanSharedUI.closeInquiryDrawer()" aria-label="Close Inquiry Drawer" class="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer">
                            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                        </button>
                    </div>

                    <form id="kp-drawer-form" onsubmit="window.KaghanSharedUI.submitInquiryDrawer(event)" class="p-5 flex-1 overflow-y-auto space-y-4 text-xs flex flex-col justify-between">
                        <div class="space-y-4">
                            <!-- Progress bar -->
                            <div class="flex items-center gap-2 text-[11px] font-bold">
                                <span id="inq-step-badge-1" class="px-2.5 py-1 rounded-full bg-teal-700 text-white font-mono-num">1. Intent</span>
                                <div class="h-px flex-1 bg-slate-200"></div>
                                <span id="inq-step-badge-2" class="px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 font-mono-num">2. Contact</span>
                            </div>

                            <!-- Step 1 -->
                            <div id="inq-step-1" class="space-y-3.5">
                                <div>
                                    <span class="font-bold text-[#0A0D12] block mb-1.5">What are you looking to do?</span>
                                    <div class="grid grid-cols-1 gap-2">
                                        <label class="flex items-center gap-2.5 p-3 rounded-xl border border-slate-300 has-[:checked]:border-teal-700 has-[:checked]:bg-teal-50/60 cursor-pointer">
                                            <input type="radio" name="inq-intent" value="Buy & Invest Plots" checked class="accent-teal-700">
                                            <div>
                                                <div class="font-bold text-[#0A0D12]">Buy &amp; Invest in Plots</div>
                                                <div class="text-[11px] text-slate-500">DHA Margalla Enclave, Bahria Enclave &amp; Ballot files</div>
                                            </div>
                                        </label>
                                        <label class="flex items-center gap-2.5 p-3 rounded-xl border border-slate-300 has-[:checked]:border-teal-700 has-[:checked]:bg-teal-50/60 cursor-pointer">
                                            <input type="radio" name="inq-intent" value="Stays & Resorts" class="accent-teal-700">
                                            <div>
                                                <div class="font-bold text-[#0A0D12]">Book Northern Stays &amp; Resorts</div>
                                                <div class="text-[11px] text-slate-500">Nathia Gali &amp; Kaghan Valley villas and suites</div>
                                            </div>
                                        </label>
                                        <label class="flex items-center gap-2.5 p-3 rounded-xl border border-slate-300 has-[:checked]:border-teal-700 has-[:checked]:bg-teal-50/60 cursor-pointer">
                                            <input type="radio" name="inq-intent" value="Build & Manage / JV" class="accent-teal-700">
                                            <div>
                                                <div class="font-bold text-[#0A0D12]">Asset Management &amp; Construction</div>
                                                <div class="text-[11px] text-slate-500">8–12% yield management, turnkey villas &amp; joint ventures</div>
                                            </div>
                                        </label>
                                    </div>
                                </div>
                                <div>
                                    <label for="inq-project" class="font-bold text-[#0A0D12] block mb-1">Preferred Project / Plot Reference</label>
                                    <input type="text" id="inq-project" autocomplete="off" placeholder="e.g. Plot #D-318 or DHA Margalla Enclave…" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 font-semibold text-[#0A0D12]">
                                </div>
                                <div>
                                    <label for="inq-budget" class="font-bold text-[#0A0D12] block mb-1">Target Budget Range</label>
                                    <select id="inq-budget" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 font-semibold text-[#0A0D12]">
                                        <option value="Flexible / Advisory">Flexible — Recommend Best Options</option>
                                        <option value="Under 3 Crore">Under PKR 3 Crore</option>
                                        <option value="3 - 10 Crore">PKR 3 – 10 Crore</option>
                                        <option value="10 Crore+">PKR 10 Crore+</option>
                                    </select>
                                </div>
                                <button type="button" onclick="window.KaghanSharedUI.goInquiryStep(2)" class="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold cursor-pointer">
                                    Continue to Contact Details &rarr;
                                </button>
                            </div>

                            <!-- Step 2 -->
                            <div id="inq-step-2" class="hidden space-y-3.5">
                                <div>
                                    <label for="inq-name" class="font-bold text-[#0A0D12] block mb-1">Full Name *</label>
                                    <input type="text" id="inq-name" required autocomplete="name" placeholder="Muhammad Ali…" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 font-semibold text-[#0A0D12]">
                                </div>
                                <div>
                                    <label for="inq-phone" class="font-bold text-[#0A0D12] block mb-1">Phone / WhatsApp *</label>
                                    <input type="tel" id="inq-phone" required autocomplete="tel" placeholder="+92 300 0000000…" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 font-semibold font-mono-num text-[#0A0D12]">
                                </div>
                                <div>
                                    <label for="inq-email" class="font-bold text-[#0A0D12] block mb-1">Email (Optional)</label>
                                    <input type="email" id="inq-email" autocomplete="email" spellcheck="false" placeholder="you@example.com…" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 font-semibold text-[#0A0D12]">
                                </div>
                                <div>
                                    <label for="inq-notes" class="font-bold text-[#0A0D12] block mb-1">Notes / Visit Preference</label>
                                    <textarea id="inq-notes" rows="2" placeholder="Schedule site visit or request official transfer fee sheet…" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 font-medium text-[#0A0D12]"></textarea>
                                </div>

                                <div class="p-3 rounded-xl bg-teal-50 border border-teal-200 flex items-center gap-2.5 text-teal-900">
                                    <i class="fa-solid fa-shield-halved text-teal-700 text-base shrink-0" aria-hidden="true"></i>
                                    <span class="text-[11px] font-semibold">Verified Senior Advisor responds within <strong>2&ndash;4 business hours</strong> with verified transfer &amp; map brief.</span>
                                </div>

                                <div class="flex items-center gap-2 pt-1">
                                    <button type="button" onclick="window.KaghanSharedUI.goInquiryStep(1)" class="px-4 py-3 rounded-xl bg-slate-100 border border-slate-300 text-slate-700 font-bold cursor-pointer">&larr; Back</button>
                                    <button type="submit" id="inq-submit-btn" class="flex-1 py-3 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold cursor-pointer">Confirm Callback Request</button>
                                </div>
                            </div>
                        </div>

                        <div class="pt-4 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
                            <span>Prefer instant chat?</span>
                            <a href="contact.html" target="_blank" rel="noopener" class="shared-wa-link font-bold text-teal-700 hover:underline flex items-center gap-1">
                                <i class="fa-brands fa-whatsapp text-sm" aria-hidden="true"></i> Message on WhatsApp
                            </a>
                        </div>
                    </form>
                </div>
            </div>
        `;
        document.body.appendChild(div);
        this.switchToolTab('converter');
        this.setMarlaStandard(this.marlaSqFt, true);
    },

    // ---- Command Palette (⌘K) ----
    openCmdPalette: function () {
        const modal = document.getElementById('kp-cmdk-modal');
        if (!modal) return;
        modal.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
        const inp = document.getElementById('kp-cmdk-input');
        if (inp) {
            inp.value = '';
            setTimeout(() => inp.focus(), 40);
        }
        this.updateCmdResults();
    },

    closeCmdPalette: function () {
        const modal = document.getElementById('kp-cmdk-modal');
        if (modal) modal.classList.add('hidden');
        document.body.style.overflow = '';
    },

    updateCmdResults: function () {
        const box = document.getElementById('kp-cmdk-results');
        const q = (document.getElementById('kp-cmdk-input')?.value || '').trim().toLowerCase();
        if (!box) return;

        const items = [];
        // Listings
        (this._cachedProperties || []).forEach(p => {
            const hay = `${p.title || ''} ${p.plotNumber || ''} ${p.plotSector || p.sector || ''} ${p.ballotPhase || ''} ${p.area || ''}`.toLowerCase();
            if (!q || hay.includes(q)) {
                items.push({
                    group: 'Plot / Property',
                    title: p.plotNumber ? `${p.plotNumber} — ${p.title}` : p.title,
                    meta: `${this.formatShortPrice(p.price)} • ${p.plotSector || p.sector || p.area || ''}`,
                    href: `property.html?slug=${encodeURIComponent(p.slug || p.id)}`,
                    icon: 'fa-map-pin text-teal-700'
                });
            }
        });
        // Projects
        (this._cachedProjects || []).forEach(pr => {
            const hay = `${pr.name || ''} ${pr.location || ''} ${pr.city || ''}`.toLowerCase();
            if (!q || hay.includes(q)) {
                items.push({
                    group: 'Project',
                    title: pr.name,
                    meta: [pr.location, pr.city].filter(Boolean).join(', '),
                    href: `project-detail.html?slug=${encodeURIComponent(pr.slug || pr.id)}`,
                    icon: 'fa-city text-amber-600'
                });
            }
        });
        // Quick Tools & Intents
        const builtIns = [
            { group: 'Tools', title: 'Area Unit Converter (Marla / Kanal / Sq.Yd)', meta: '225 & 272.25 sq.ft standards', action: () => { this.closeCmdPalette(); this.openToolsDock('converter'); }, icon: 'fa-ruler-combined text-teal-700' },
            { group: 'Tools', title: 'Payment Plan & Loan Calculator', meta: 'Sliders + visual installment donut', action: () => { this.closeCmdPalette(); this.openToolsDock('loan'); }, icon: 'fa-chart-pie text-amber-600' },
            { group: 'Tools', title: 'Construction Cost Estimator', meta: 'Grey Structure vs Turnkey Luxury', action: () => { this.closeCmdPalette(); this.openToolsDock('construction'); }, icon: 'fa-helmet-safety text-teal-700' },
            { group: 'Navigation', title: 'Full-Screen GIS Plot Finder & Ruler', meta: '100% map, live CAD fade slider & SVG plot blueprints', href: 'map.html', icon: 'fa-map-location-dot text-teal-700' },
            { group: 'Navigation', title: 'Split-Screen Spatial Plot Explorer', meta: 'Interactive 16K CAD + Pinned Plots', href: 'index.html#spatial-explorer', icon: 'fa-layer-group text-teal-700' },
            { group: 'Advisory', title: 'Request Advisor Callback', meta: '2-step concierge desk inquiry', action: () => { this.closeCmdPalette(); this.openInquiryDrawer(); }, icon: 'fa-phone-volume text-amber-600' }
        ];
        builtIns.forEach(b => {
            if (!q || b.title.toLowerCase().includes(q) || b.meta.toLowerCase().includes(q)) items.push(b);
        });

        this._cmdItems = items.slice(0, 14);
        this._cmdIndex = 0;

        if (!this._cmdItems.length) {
            box.innerHTML = `<div class="p-6 text-center text-slate-500">No matches found for &ldquo;${this.esc(q)}&rdquo;.</div>`;
            return;
        }
        box.innerHTML = this._cmdItems.map((it, idx) => `
            <button type="button" data-cmd-idx="${idx}" onclick="window.KaghanSharedUI.executeCmdItem(${idx})" class="w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${idx === 0 ? 'bg-teal-50 border border-teal-600/30' : 'hover:bg-slate-50 border border-transparent'}">
                <div class="flex items-center gap-3 min-w-0">
                    <span class="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0"><i class="fa-solid ${it.icon}" aria-hidden="true"></i></span>
                    <div class="min-w-0">
                        <div class="font-bold text-[#0A0D12] truncate">${this.esc(it.title)}</div>
                        <div class="text-[11px] text-slate-500 truncate">${this.esc(it.meta)}</div>
                    </div>
                </div>
                <span class="text-[10px] font-mono-num font-bold uppercase text-slate-400 shrink-0">${this.esc(it.group)}</span>
            </button>
        `).join('');
    },

    executeCmdItem: function (idx) {
        const it = this._cmdItems[idx];
        if (!it) return;
        if (it.action) {
            it.action();
        } else if (it.href) {
            this.closeCmdPalette();
            window.location.href = it.href;
        }
    },

    // ---- Tools Dock ----
    openToolsDock: function (tab = 'converter') {
        const m = document.getElementById('kp-tools-modal');
        if (!m) return;
        m.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
        const curLbl = document.getElementById('tools-active-cur');
        if (curLbl) curLbl.innerText = this.currency;
        this.switchToolTab(tab);
    },

    openAreaUnitModal: function () {
        this.openToolsDock('converter');
    },

    closeToolsDock: function () {
        const m = document.getElementById('kp-tools-modal');
        if (m) m.classList.add('hidden');
        document.body.style.overflow = '';
    },

    closeAreaUnitModal: function () {
        this.closeToolsDock();
    },

    switchToolTab: function (tab) {
        this._activeToolTab = tab;
        ['converter', 'loan', 'construction'].forEach(t => {
            const btn = document.getElementById(`tool-tab-${t}`);
            const panel = document.getElementById(`tool-panel-${t}`);
            const active = t === tab;
            if (btn) {
                btn.className = active
                    ? 'px-3.5 py-1.5 rounded-lg font-bold bg-[#0A0D12] text-white cursor-pointer'
                    : 'px-3.5 py-1.5 rounded-lg font-bold text-slate-600 hover:text-[#0A0D12] hover:bg-white border border-transparent cursor-pointer';
                btn.setAttribute('aria-selected', active ? 'true' : 'false');
            }
            if (panel) panel.classList.toggle('hidden', !active);
        });
        if (tab === 'converter') this.recalcUnits();
        if (tab === 'loan') this.recalcLoan();
        if (tab === 'construction') this.recalcConstruction();
    },

    setMarlaStandard: function (sqftVal, skipDispatch = false) {
        this.marlaSqFt = Number(sqftVal) || 225;
        localStorage.setItem('kaghan_marla_sqft', String(this.marlaSqFt));
        const b225 = document.getElementById('marla-std-225');
        const b272 = document.getElementById('marla-std-272');
        if (b225) b225.className = this.marlaSqFt === 225 ? 'px-2.5 py-1 rounded text-[11px] font-bold bg-[#0A0D12] text-white cursor-pointer' : 'px-2.5 py-1 rounded text-[11px] font-semibold text-slate-600 cursor-pointer';
        if (b272) b272.className = this.marlaSqFt > 250 ? 'px-2.5 py-1 rounded text-[11px] font-bold bg-[#0A0D12] text-white cursor-pointer' : 'px-2.5 py-1 rounded text-[11px] font-semibold text-slate-600 cursor-pointer';
        this.recalcUnits();
        if (!skipDispatch) {
            window.dispatchEvent(new CustomEvent('marketStateChanged', { detail: { currency: this.currency, areaUnit: this.areaUnit } }));
        }
    },

    recalcUnits: function () {
        const val = parseFloat(document.getElementById('converter-input-val')?.value) || 0;
        const unit = document.getElementById('converter-from-unit')?.value || 'marla';
        const m = this.marlaSqFt || 225;
        const factors = { marla: m, sqft: 1, sqyd: 9, sqm: 10.76391, kanal: m * 20 };
        const sqft = val * (factors[unit] || m);
        const set = (id, txt) => { const el = document.getElementById(id); if (el) el.innerText = txt; };
        set('res-marla', (sqft / m).toFixed(2));
        set('res-kanal', (sqft / (m * 20)).toFixed(2));
        set('res-sqyd', Math.round(sqft / 9).toLocaleString('en-US'));
        set('res-sqft', Math.round(sqft).toLocaleString('en-US'));
        set('res-sqm', (sqft / 10.76391).toFixed(1));
    },

    recalcLoan: function () {
        const price = Number(document.getElementById('calc-price')?.value) || 35000000;
        const dpPct = Number(document.getElementById('calc-dp')?.value) || 25;
        const years = Number(document.getElementById('calc-years')?.value) || 4;
        const rate = Number(document.getElementById('calc-rate')?.value) || 0;

        const dpAmt = price * (dpPct / 100);
        const principal = price - dpAmt;
        const months = years * 12;
        const r = rate / 100 / 12;
        let monthly = principal / months;
        if (r > 0) {
            monthly = principal * (r * Math.pow(1 + r, months)) / (Math.pow(1 + r, months) - 1);
        }
        const totalPaid = dpAmt + monthly * months;
        const totalInterest = Math.max(0, totalPaid - price);

        const set = (id, t) => { const el = document.getElementById(id); if (el) el.innerText = t; };
        set('calc-price-lbl', this.formatPrice(price));
        set('calc-dp-lbl', `${dpPct}%`);
        set('calc-years-lbl', `${years} Yr${years > 1 ? 's' : ''}`);
        set('calc-rate-lbl', `${rate}%`);
        set('calc-quarterly-out', this.formatPrice(monthly * 3));
        set('calc-monthly-out', this.formatPrice(monthly));
        set('calc-dp-amount', this.formatPrice(dpAmt));
        set('calc-markup-amount', this.formatPrice(totalInterest));

        // Update SVG Donut (circumference ~= 238.76)
        const C = 238.76;
        const dpFrac = dpAmt / totalPaid;
        const mkFrac = totalInterest / totalPaid;
        const dpDash = (dpFrac * C).toFixed(1);
        const mkDash = (mkFrac * C).toFixed(1);
        const dpEl = document.getElementById('calc-donut-dp');
        const mkEl = document.getElementById('calc-donut-markup');
        if (dpEl) dpEl.setAttribute('stroke-dasharray', `${dpDash} ${C}`);
        if (mkEl) {
            mkEl.setAttribute('stroke-dasharray', `${mkDash} ${C}`);
            mkEl.setAttribute('stroke-dashoffset', `-${dpDash}`);
        }
    },

    recalcConstruction: function () {
        const rate = Number(document.getElementById('const-finish')?.value) || 6200;
        const area = Number(document.getElementById('const-area')?.value) || 3200;
        const total = rate * area;
        const set = (id, t) => { const el = document.getElementById(id); if (el) el.innerText = t; };
        set('const-total-out', this.formatPrice(total));
        set('const-struct-out', this.formatShortPrice(total * 0.48));
        set('const-mep-out', this.formatShortPrice(total * 0.18));
        set('const-fin-out', this.formatShortPrice(total * 0.34));
    },

    recalcToolsIfOpen: function () {
        const m = document.getElementById('kp-tools-modal');
        const curLbl = document.getElementById('tools-active-cur');
        if (curLbl) curLbl.innerText = this.currency;
        if (m && !m.classList.contains('hidden')) {
            this.switchToolTab(this._activeToolTab || 'converter');
        }
    },

    // ---- Progressive 2-Step Inquiry Drawer ----
    openInquiryDrawer: function (prefill = {}) {
        const dr = document.getElementById('kp-inquiry-drawer');
        if (!dr) return;
        dr.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
        if (prefill.intent) {
            const radio = dr.querySelector(`input[name="inq-intent"][value="${prefill.intent}"]`);
            if (radio) radio.checked = true;
        }
        if (prefill.project) {
            const pInp = document.getElementById('inq-project');
            if (pInp) pInp.value = prefill.project;
        }
        if (prefill.notes) {
            const nInp = document.getElementById('inq-notes');
            if (nInp) nInp.value = prefill.notes;
        }
        this.goInquiryStep(prefill.step || 1);
    },

    closeInquiryDrawer: function () {
        const dr = document.getElementById('kp-inquiry-drawer');
        if (dr) dr.classList.add('hidden');
        document.body.style.overflow = '';
    },

    goInquiryStep: function (step) {
        this._inquiryStep = step;
        const s1 = document.getElementById('inq-step-1');
        const s2 = document.getElementById('inq-step-2');
        const b1 = document.getElementById('inq-step-badge-1');
        const b2 = document.getElementById('inq-step-badge-2');
        if (s1) s1.classList.toggle('hidden', step !== 1);
        if (s2) s2.classList.toggle('hidden', step !== 2);
        if (b1) b1.className = step === 1 ? 'px-2.5 py-1 rounded-full bg-teal-700 text-white font-mono-num' : 'px-2.5 py-1 rounded-full bg-emerald-100 text-teal-800 font-mono-num';
        if (b2) b2.className = step === 2 ? 'px-2.5 py-1 rounded-full bg-teal-700 text-white font-mono-num' : 'px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 font-mono-num';
        if (step === 2) {
            setTimeout(() => document.getElementById('inq-name')?.focus(), 50);
        }
    },

    submitInquiryDrawer: async function (e) {
        e.preventDefault();
        const btn = document.getElementById('inq-submit-btn');
        const name = document.getElementById('inq-name')?.value.trim();
        const phone = document.getElementById('inq-phone')?.value.trim();
        if (!name || !phone) {
            this.goInquiryStep(2);
            this.toast('Missing Required Details', 'Please provide your name and phone/WhatsApp number.', 'error');
            return;
        }
        const intent = document.querySelector('input[name="inq-intent"]:checked')?.value || 'Buy & Invest Plots';
        const project = document.getElementById('inq-project')?.value.trim() || intent;
        const budget = document.getElementById('inq-budget')?.value || '';
        const email = document.getElementById('inq-email')?.value.trim() || '';
        const notes = document.getElementById('inq-notes')?.value.trim() || '';

        if (btn) { btn.disabled = true; btn.innerText = 'Sending…'; }
        try {
            if (window.KaghanDB && window.KaghanDB.createLead) {
                await window.KaghanDB.createLead({
                    name,
                    phone,
                    email,
                    propertyTitle: `${intent}${project ? ' — ' + project : ''}`,
                    message: [budget ? `Budget: ${budget}` : '', notes].filter(Boolean).join(' | ') || 'Concierge Callback Request',
                    sourcePage: window.location.href,
                    status: 'new'
                });
            }
            this.toast('Callback Request Confirmed', 'A Senior Advisor will reach out within 2–4 business hours.', 'success');
            document.getElementById('kp-drawer-form')?.reset();
            this.closeInquiryDrawer();
        } catch (err) {
            this.toast('Submission Notice', 'Could not reach database — use WhatsApp Advisor for immediate help.', 'warn');
        } finally {
            if (btn) { btn.disabled = false; btn.innerText = 'Confirm Callback Request'; }
        }
    },

    initKeyboardShortcuts: function () {
        document.addEventListener('keydown', (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                const cmd = document.getElementById('kp-cmdk-modal');
                if (cmd && !cmd.classList.contains('hidden')) this.closeCmdPalette();
                else this.openCmdPalette();
                return;
            }
            const cmd = document.getElementById('kp-cmdk-modal');
            if (cmd && !cmd.classList.contains('hidden')) {
                if (e.key === 'Escape') { this.closeCmdPalette(); return; }
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    if (!this._cmdItems.length) return;
                    this._cmdIndex = (this._cmdIndex + (e.key === 'ArrowDown' ? 1 : -1) + this._cmdItems.length) % this._cmdItems.length;
                    document.querySelectorAll('[data-cmd-idx]').forEach((el, i) => {
                        el.className = i === this._cmdIndex
                            ? 'w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer bg-teal-50 border border-teal-600/30'
                            : 'w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer hover:bg-slate-50 border border-transparent';
                    });
                } else if (e.key === 'Enter') {
                    e.preventDefault();
                    this.executeCmdItem(this._cmdIndex);
                }
                return;
            }
            if (e.key === 'Escape') {
                this.closeToolsDock();
                this.closeInquiryDrawer();
            }
        });
    },

    initScrollHandlers: function () {
        window.addEventListener('scroll', () => {
            const btn = document.getElementById('back-to-top');
            if (btn) btn.classList.toggle('visible', window.scrollY > 360);
        });
    },

    renderFloatingWhatsApp: function () {
        if (this.getActivePage() === 'map') return;
        if (document.getElementById('global-floating-whatsapp')) return;
        const a = document.createElement('a');
        a.id = 'global-floating-whatsapp';
        a.href = 'contact.html';
        a.target = '_blank';
        a.rel = 'noopener';
        a.setAttribute('aria-label', 'Chat with Advisor on WhatsApp');
        a.className = 'shared-wa-link fixed bottom-6 right-5 z-40 bg-[#16A34A] hover:bg-[#15803D] text-white w-13 h-13 w-[52px] h-[52px] rounded-full flex items-center justify-center shadow-xl hover:scale-105 transition-transform border border-white/25';
        a.innerHTML = '<i class="fa-brands fa-whatsapp text-2xl" aria-hidden="true"></i>';
        document.body.appendChild(a);
    },

    hydrateSiteSettings: async function () {
        try {
            if (!window.KaghanDB || !window.KaghanDB.getSiteSettings) return;
            const [settings, projects, props] = await Promise.all([
                window.KaghanDB.getSiteSettings(),
                window.KaghanDB.getProjects ? window.KaghanDB.getProjects(true) : Promise.resolve([]),
                window.KaghanDB.getProperties ? window.KaghanDB.getProperties({ status: 'published' }) : Promise.resolve([])
            ]);
            this.siteSettings = settings || {};
            this._cachedProjects = projects || [];
            this._cachedProperties = props || [];

            if (settings.siteName) {
                document.querySelectorAll('.shared-site-name').forEach(el => { el.innerText = settings.siteName; });
            }
            if (settings.logoUrl && /^(https?:\/\/|\/|assets\/)/i.test(String(settings.logoUrl).trim())) {
                const safeLogo = String(settings.logoUrl).trim();
                document.querySelectorAll('.shared-logo-img').forEach(el => { el.src = safeLogo; });
            }
            if (settings.tagline) {
                document.querySelectorAll('.shared-site-subtitle').forEach(el => { el.innerText = settings.tagline; });
            }
            if (settings.footerBio) {
                document.querySelectorAll('.shared-footer-bio').forEach(el => { el.innerText = settings.footerBio; });
            } else if (settings.seoDefaults && settings.seoDefaults.defaultMetaDescription) {
                document.querySelectorAll('.shared-footer-bio').forEach(el => { el.innerText = settings.seoDefaults.defaultMetaDescription; });
            }

            if (settings.contact && settings.contact.phone) {
                const phone = settings.contact.phone;
                const cleanPhone = phone.replace(/[^0-9+]/g, '');
                const waNum = cleanPhone.replace(/[^0-9]/g, '');
                const waUrl = `https://wa.me/${waNum}?text=${encodeURIComponent(`Hi ${settings.siteName || 'Kaghan Properties'}, I am inquiring about your listings.`)}`;

                document.querySelectorAll('.shared-phone-link').forEach(el => { el.href = `tel:${cleanPhone}`; });
                document.querySelectorAll('.shared-phone-text').forEach(el => { el.innerText = phone; });
                document.querySelectorAll('.shared-wa-link, #global-floating-whatsapp').forEach(el => { el.href = waUrl; });
            }

            if (settings.contact && settings.contact.email) {
                document.querySelectorAll('.shared-email-link').forEach(el => { el.href = `mailto:${settings.contact.email}`; });
                document.querySelectorAll('.shared-email-text').forEach(el => { el.innerText = settings.contact.email; });
            }

            if (settings.contact && settings.contact.address) {
                document.querySelectorAll('.shared-address-text').forEach(el => { el.innerText = settings.contact.address; });
            }

            const footerProjList = document.getElementById('shared-footer-projects');
            if (footerProjList && Array.isArray(projects) && projects.length > 0) {
                const projItems = projects.slice(0, 4).map(pr =>
                    `<li><a href="project-detail.html?slug=${encodeURIComponent(pr.slug || pr.id)}" class="hover:text-teal-400 transition-colors">${this.esc(pr.name)}</a></li>`
                ).join('');
                footerProjList.innerHTML = projItems +
                    `<li><button type="button" onclick="window.KaghanSharedUI.openToolsDock('converter')" class="hover:text-amber-400 transition-colors cursor-pointer">Open Real-Estate Tools Dock</button></li>`;
            }

            window.dispatchEvent(new CustomEvent('kaghanSettingsHydrated', { detail: this.siteSettings }));
        } catch (e) {
            console.warn('Error hydrating shared site settings from Firestore:', e);
        }
    }
};

// Under-Construction / Maintenance Mode (Driven strictly by Firestore siteSettings.underConstruction)
window.KaghanMaintenance = {
    isExemptPage: function () {
        const path = window.location.pathname.toLowerCase();
        return path.includes('/admin/') || path.includes('admin/index.html') || path.includes('populate-firestore.html');
    },
    init: async function () {
        if (this.isExemptPage() || !window.KaghanDB || !window.KaghanDB.getSiteSettings) return;
        const settings = await window.KaghanDB.getSiteSettings();
        this.evaluate(settings);
        window.addEventListener('siteSettingsUpdated', (e) => { if (e.detail) this.evaluate(e.detail); });
    },
    evaluate: function (settings) {
        if (this.isExemptPage()) return;
        const maint = settings && settings.underConstruction;
        const existing = document.getElementById('kaghan-under-construction-overlay');
        if (!maint || !maint.enabled) {
            if (existing) existing.remove();
            document.body.style.overflow = '';
            return;
        }
        const user = window.KaghanDB && window.KaghanDB.getCurrentUser ? window.KaghanDB.getCurrentUser() : null;
        const key = localStorage.getItem('kaghan_maintenance_bypass') || '';
        const check = window.KaghanDB.canUserBypassMaintenance(settings, user, key);
        if (check.allowed) {
            if (existing) existing.remove();
            document.body.style.overflow = '';
            return;
        }
        document.body.style.overflow = 'hidden';
        let overlay = existing;
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'kaghan-under-construction-overlay';
            overlay.className = 'fixed inset-0 z-[999999] bg-[#0A0D12] text-white flex items-center justify-center p-6 text-center';
            document.body.appendChild(overlay);
        }
        overlay.innerHTML = `
            <div class="max-w-lg space-y-4">
                <span class="inline-block px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-bold uppercase">${maint.noticeBadge || 'Maintenance'}</span>
                <h1 class="text-3xl font-extrabold font-display text-white">${maint.headline || 'Site Under Maintenance'}</h1>
                <p class="text-sm text-slate-300">${maint.subheadline || ''}</p>
            </div>
        `;
    }
};

document.addEventListener('DOMContentLoaded', () => {
    window.KaghanSharedUI.init();
    if ('serviceWorker' in navigator && !window.location.pathname.toLowerCase().includes('/admin')) {
        navigator.serviceWorker.register('/service-worker.js').catch(() => {});
    }
});
