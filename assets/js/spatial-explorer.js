// Kaghan Properties — 55/45 Split-Screen Spatial Plot Explorer
// Synchronizes Leaflet Pinned Plot Map + 16K CAD Viewer with high-density Plot Inventory,
// Slide-Over Plot Detail Sheet, Inline Area Unit Converter, Visual Payment Schedule, and Comparison Tray.

(function () {
    const compareSet = new Set();

    function esc(s) {
        return String(s || '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function getPhoto(p) {
        if (Array.isArray(p.images) && p.images.length) {
            const first = p.images.find(i => !i.type || i.type === 'image') || p.images[0];
            if (first) return typeof first === 'string' ? first : (first.url || '');
        }
        if (Array.isArray(p.gallery)) {
            const img = p.gallery.find(g => g.type === 'image' && g.url);
            if (img) return img.url;
        }
        return '';
    }

    function fmtPrice(val) {
        return window.KaghanSharedUI ? window.KaghanSharedUI.formatPrice(val) : `PKR ${Number(val || 0).toLocaleString('en-US')}`;
    }

    function fmtArea(p) {
        if (window.KaghanSharedUI && window.KaghanSharedUI.formatListingArea) {
            return window.KaghanSharedUI.formatListingArea(p);
        }
        return p.sqYards ? `${p.sqYards} Sq.Yd` : (p.size ? `${p.size} ${p.sizeUnit || ''}` : '');
    }

    function getWaUrl(msg) {
        return window.KaghanSharedUI ? window.KaghanSharedUI.getWhatsAppHref(msg) : 'contact.html';
    }

    function buildPaymentVisualHtml(p) {
        const total = Number(p.price || 0);
        const dp = Number(p.downPaymentAmount || (p.installments && p.installments.advance) || 0);
        const qtr = Number(p.quarterlyAmount || (p.installments && p.installments.monthly) || 0);
        const lump = Number(p.lumpSumPrice || 0);
        if (!total && !dp && !qtr) return '';

        const baseTotal = total || (dp + qtr * 12) || 1;
        const dpPct = dp > 0 ? Math.min(85, Math.max(8, Math.round((dp / baseTotal) * 100))) : 25;
        const qtrPool = qtr > 0 ? Math.min(85 - dpPct, Math.max(15, Math.round(((qtr * 8) / baseTotal) * 100))) : 55;
        const balPct = Math.max(0, 100 - dpPct - qtrPool);

        return `
            <div class="bg-[#0A0D12] text-white rounded-2xl p-4 space-y-3 border border-white/10">
                <div class="flex items-center justify-between">
                    <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Payment Structure</span>
                    ${lump > 0 ? `<span class="text-[10px] font-mono-num text-amber-400 font-bold">Cash Lump: ${esc(fmtPrice(lump))}</span>` : ''}
                </div>
                <div class="h-3 rounded-full overflow-hidden bg-white/10 flex">
                    <div style="width:${dpPct}%" class="bg-[#0F766E]" title="Down Payment ${dpPct}%"></div>
                    <div style="width:${qtrPool}%" class="bg-[#D97706]" title="Installments ${qtrPool}%"></div>
                    <div style="width:${balPct}%" class="bg-slate-600" title="Possession / Balance ${balPct}%"></div>
                </div>
                <div class="grid grid-cols-3 gap-2 text-[11px] pt-1 font-mono-num">
                    <div>
                        <span class="text-slate-400 flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-[#0F766E]"></span>Down Pmt</span>
                        <strong class="text-white block mt-0.5">${dp > 0 ? esc(fmtPrice(dp)) : `${dpPct}%`}</strong>
                    </div>
                    <div>
                        <span class="text-slate-400 flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-[#D97706]"></span>Installment</span>
                        <strong class="text-amber-400 block mt-0.5">${qtr > 0 ? esc(fmtPrice(qtr)) : `${qtrPool}%`}</strong>
                    </div>
                    <div>
                        <span class="text-slate-400 flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-slate-500"></span>Possession</span>
                        <strong class="text-slate-200 block mt-0.5">${balPct}%</strong>
                    </div>
                </div>
            </div>
        `;
    }

    function buildInlineAreaGridHtml(p) {
        const sqft = window.KaghanSharedUI ? window.KaghanSharedUI.getListingSqFt(p) : (p.sqYards ? Number(p.sqYards) * 9 : 0);
        if (!sqft || sqft <= 0) return '';
        const m = (window.KaghanSharedUI && window.KaghanSharedUI.marlaSqFt) || 225;
        const rows = [
            ['Marla', (sqft / m).toFixed(2).replace(/\.00$/, '')],
            ['Kanal', (sqft / (m * 20)).toFixed(2).replace(/\.00$/, '')],
            ['Sq. Yards', Math.round(sqft / 9).toLocaleString('en-US')],
            ['Sq. Feet', Math.round(sqft).toLocaleString('en-US')],
            ['Sq. Meters', (sqft / 10.76391).toFixed(1)]
        ];
        return `
            <div class="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2.5">
                <div class="flex items-center justify-between">
                    <span class="text-[11px] font-bold uppercase tracking-wider text-slate-500">Instant Plot Size Breakdown</span>
                    ${p.plotDimensions ? `<span class="text-[11px] font-mono-num font-bold text-teal-700">${esc(p.plotDimensions)}</span>` : ''}
                </div>
                <div class="grid grid-cols-5 gap-1.5 text-center font-mono-num">
                    ${rows.map(([u, v]) => `
                        <div class="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-1">
                            <div class="text-[9px] uppercase text-slate-500 font-semibold">${u}</div>
                            <div class="text-[11px] font-extrabold text-[#0A0D12] mt-0.5">${v}</div>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    }

    function create(containerId, options = {}) {
        const root = document.getElementById(containerId);
        if (!root) return null;

        const uid = containerId.replace(/[^a-zA-Z0-9_-]/g, '');
        let allProps = Array.isArray(options.properties) ? options.properties : [];
        let allProjects = Array.isArray(options.projects) ? options.projects : [];
        let filtered = [...allProps];
        let activeFilter = 'all';
        let activeSector = 'all';
        let activeProject = options.initialProject || 'all';
        let searchQuery = '';
        let sortMode = 'default';
        let selectedPlot = null;
        let mobilePane = 'map'; // 'map' | 'list'
        let mapApi = null;

        root.innerHTML = `
            <div id="${uid}-explorer-frame" class="bg-white rounded-3xl border border-slate-200 shadow-lg overflow-hidden relative">
                <!-- Mobile Map/List Toggle Pill -->
                <div class="lg:hidden bg-[#0A0D12] px-3 py-2 border-b border-white/10 flex items-center justify-between gap-2 text-xs">
                    <span class="font-mono-num text-emerald-400 font-bold"><span id="${uid}-mob-count">0</span> Plots</span>
                    <div class="inline-flex bg-white/10 p-0.5 rounded-lg border border-white/15">
                        <button type="button" id="${uid}-mob-btn-map" class="px-3 py-1 rounded-md font-bold bg-[#0F766E] text-white cursor-pointer">Map View</button>
                        <button type="button" id="${uid}-mob-btn-list" class="px-3 py-1 rounded-md font-bold text-slate-300 cursor-pointer">Plot List</button>
                    </div>
                </div>

                <div class="grid grid-cols-1 lg:grid-cols-12 lg:h-[680px]">
                    <!-- 55% Primary Map Canvas (7 cols of 12) -->
                    <div id="${uid}-map-col" class="lg:col-span-7 relative bg-[#0A0D12] border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
                        <!-- Floating Top Filter Pills Over Map Header Bar -->
                        <div class="bg-[#0A0D12] border-b border-white/10 px-3 py-2 flex flex-wrap items-center gap-1.5 text-[11px]" data-lenis-prevent>
                            <button type="button" data-sp-chip="all" class="px-2.5 py-1 rounded-full font-bold bg-[#0F766E] text-white cursor-pointer">All Plots</button>
                            <button type="button" data-sp-chip="residential" class="px-2.5 py-1 rounded-full font-semibold bg-white/10 text-slate-300 hover:text-white cursor-pointer">Residential</button>
                            <button type="button" data-sp-chip="commercial" class="px-2.5 py-1 rounded-full font-semibold bg-white/10 text-slate-300 hover:text-white cursor-pointer">Commercial</button>
                            <button type="button" data-sp-chip="superhot" class="px-2.5 py-1 rounded-full font-semibold bg-white/10 text-amber-300 hover:text-white cursor-pointer">Hot &amp; Super Hot</button>
                            <select id="${uid}-sector-filter" aria-label="Filter by Sector or Ballot Phase" class="ml-auto bg-white/10 border border-white/15 text-white text-[11px] font-semibold rounded-lg px-2 py-1 focus:outline-none">
                                <option value="all" class="text-slate-900">All Sectors / Phases</option>
                            </select>
                        </div>
                        <div id="${uid}-map-host" class="flex-1"></div>
                    </div>

                    <!-- 45% Secondary Synchronized Inventory + Slide-Over Detail Sheet (5 cols of 12) -->
                    <div id="${uid}-rail-col" class="lg:col-span-5 hidden lg:flex flex-col bg-[#F8FAFC] relative overflow-hidden h-[560px] lg:h-full">
                        <!-- Search & Sort Rail Header -->
                        <div class="bg-white border-b border-slate-200 p-3 space-y-2 shrink-0">
                            <div class="flex items-center gap-2">
                                <div class="relative flex-1">
                                    <i class="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-teal-700 text-[11px]" aria-hidden="true"></i>
                                    <input type="text" id="${uid}-rail-search" autocomplete="off" placeholder="Filter by Plot # (e.g. D-318), street, or sector…" class="w-full bg-slate-50 border border-slate-300 focus:border-teal-700 rounded-xl pl-8 pr-3 py-1.5 text-xs font-semibold text-[#0A0D12]">
                                </div>
                                <select id="${uid}-rail-sort" aria-label="Sort plots" class="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-bold text-[#0A0D12]">
                                    <option value="default">Featured</option>
                                    <option value="price-asc">Lowest Price</option>
                                    <option value="price-desc">Highest Price</option>
                                </select>
                            </div>
                            <div class="flex items-center justify-between text-[11px] text-slate-500">
                                <span><strong id="${uid}-rail-count" class="font-mono-num text-[#0A0D12]">0</strong> verified listings synchronized</span>
                                <button type="button" id="${uid}-compare-open-btn" class="hidden px-2.5 py-0.5 rounded-full bg-[#0A0D12] text-amber-400 font-bold font-mono-num cursor-pointer">Compare (<span id="${uid}-compare-count">0</span>)</button>
                            </div>
                        </div>

                        <!-- Scrollable Synchronized Cards -->
                        <div id="${uid}-rail-list" class="flex-1 overflow-y-auto p-3 space-y-2.5 kp-scroll-thin" data-lenis-prevent></div>

                        <!-- Slide-Over Plot Detail Sheet -->
                        <div id="${uid}-detail-sheet" class="hidden absolute inset-0 z-30 bg-[#F8FAFC] flex flex-col overflow-hidden border-l border-slate-200 shadow-2xl" data-lenis-prevent>
                            <div class="bg-[#0A0D12] text-white px-4 py-3 flex items-center justify-between gap-2 border-b border-white/10 shrink-0">
                                <button type="button" id="${uid}-sheet-back" class="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                                    <i class="fa-solid fa-arrow-left text-[10px]" aria-hidden="true"></i> All Plots
                                </button>
                                <span id="${uid}-sheet-tag" class="font-mono-num text-xs font-bold text-emerald-400 truncate"></span>
                            </div>
                            <div id="${uid}-sheet-body" class="flex-1 overflow-y-auto p-4 space-y-4 text-xs kp-scroll-thin"></div>
                        </div>
                    </div>
                </div>

                <!-- Compact Comparison Modal inside Explorer -->
                <div id="${uid}-compare-modal" class="hidden fixed inset-0 bg-[#0A0D12]/80 backdrop-blur-xs z-[140] flex items-center justify-center p-4" data-lenis-prevent>
                    <div class="bg-white rounded-2xl border border-slate-300 max-w-4xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
                        <div class="bg-[#0A0D12] text-white px-5 py-3.5 flex items-center justify-between">
                            <h3 class="font-bold font-display text-base text-white">Side-by-Side Plot Comparison</h3>
                            <button type="button" id="${uid}-compare-close" aria-label="Close Comparison" class="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
                        </div>
                        <div id="${uid}-compare-table" class="p-4 overflow-auto flex-1 text-xs kp-scroll-thin"></div>
                    </div>
                </div>
            </div>
        `;

        const mapHostId = `${uid}-map-host`;
        if (window.KaghanPlotMap) {
            mapApi = window.KaghanPlotMap.create(mapHostId, {
                mode: 'multi',
                properties: filtered,
                height: window.innerWidth >= 1024 ? '626px' : '460px',
                hideStrip: true,
                onSelectPlot: (p) => {
                    openPlotSheet(p);
                    if (window.innerWidth < 1024) setMobilePane('list');
                }
            });
        }

        function setMobilePane(pane) {
            mobilePane = pane;
            const mapCol = document.getElementById(`${uid}-map-col`);
            const railCol = document.getElementById(`${uid}-rail-col`);
            const bMap = document.getElementById(`${uid}-mob-btn-map`);
            const bList = document.getElementById(`${uid}-mob-btn-list`);
            if (window.innerWidth < 1024) {
                mapCol.classList.toggle('hidden', pane !== 'map');
                railCol.classList.toggle('hidden', pane !== 'list');
                railCol.classList.toggle('flex', pane === 'list');
                if (pane === 'map' && mapApi) setTimeout(() => mapApi.invalidateSize(), 120);
            } else {
                mapCol.classList.remove('hidden');
                railCol.classList.remove('hidden');
                railCol.classList.add('flex');
            }
            if (bMap) bMap.className = pane === 'map' ? 'px-3 py-1 rounded-md font-bold bg-[#0F766E] text-white cursor-pointer' : 'px-3 py-1 rounded-md font-bold text-slate-300 cursor-pointer';
            if (bList) bList.className = pane === 'list' ? 'px-3 py-1 rounded-md font-bold bg-[#0F766E] text-white cursor-pointer' : 'px-3 py-1 rounded-md font-bold text-slate-300 cursor-pointer';
        }

        function populateSectorFilter() {
            const sel = document.getElementById(`${uid}-sector-filter`);
            if (!sel) return;
            const sectors = [...new Set(allProps.map(p => p.plotSector || p.sector || p.ballotPhase).filter(Boolean))];
            sel.innerHTML = `<option value="all" class="text-slate-900">All Sectors / Phases</option>` +
                sectors.map(s => `<option value="${esc(s)}" class="text-slate-900">${esc(s)}</option>`).join('');
        }

        function runFilter() {
            filtered = allProps.filter(p => {
                if (activeProject !== 'all' && p.projectId !== activeProject && !(!p.projectId && p.societyId === activeProject)) return false;
                if (activeFilter === 'residential') {
                    const t = (p.type || '').toLowerCase(), c = (p.category || '').toLowerCase();
                    if (t.includes('comm') || c.includes('comm')) return false;
                } else if (activeFilter === 'commercial') {
                    const t = (p.type || '').toLowerCase(), c = (p.category || '').toLowerCase();
                    if (!t.includes('comm') && !c.includes('comm')) return false;
                } else if (activeFilter === 'superhot') {
                    const u = String(p.urgency || p.badge || '').toLowerCase();
                    if (!u.includes('hot')) return false;
                }
                if (activeSector !== 'all') {
                    const matchSec = [p.plotSector, p.sector, p.ballotPhase].filter(Boolean).includes(activeSector);
                    if (!matchSec) return false;
                }
                if (searchQuery) {
                    const hay = `${p.title || ''} ${p.plotNumber || ''} ${p.plotSector || p.sector || ''} ${p.ballotPhase || ''} ${p.area || ''} ${p.plotStreet || ''}`.toLowerCase();
                    if (!hay.includes(searchQuery)) return false;
                }
                return true;
            });

            if (sortMode === 'price-asc') filtered.sort((a, b) => (a.price || 0) - (b.price || 0));
            else if (sortMode === 'price-desc') filtered.sort((a, b) => (b.price || 0) - (a.price || 0));
            else if (window.KaghanDB && window.KaghanDB.sortPropertiesByBadge) {
                filtered = window.KaghanDB.sortPropertiesByBadge(filtered);
            }

            const cnt = document.getElementById(`${uid}-rail-count`);
            const mcnt = document.getElementById(`${uid}-mob-count`);
            if (cnt) cnt.innerText = String(filtered.length);
            if (mcnt) mcnt.innerText = String(filtered.length);

            renderRailCards();
            if (mapApi) mapApi.updateProperties(filtered);
        }

        function renderRailCards() {
            const listEl = document.getElementById(`${uid}-rail-list`);
            if (!listEl) return;
            if (!filtered.length) {
                listEl.innerHTML = `<div class="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">No matching plots found in live inventory. Adjust filters or clear search.</div>`;
                return;
            }
            listEl.innerHTML = filtered.map(p => {
                const img = getPhoto(p);
                const price = fmtPrice(p.price);
                const area = fmtArea(p);
                const pid = p.id || p.slug;
                const isSelected = selectedPlot && (selectedPlot.id === p.id);
                const isCmp = compareSet.has(pid);
                const u = String(p.urgency || p.badge || '').toLowerCase();
                const badge = u.includes('super') ? `<span class="badge-urgency-superhot">Super Hot</span>` : (u === 'hot' ? `<span class="badge-urgency-hot">Hot</span>` : '');
                const sub = [p.plotSector || p.sector || p.ballotPhase, p.area, p.city].filter(Boolean).join(' • ');

                return `
                    <article data-sp-card="${esc(pid)}" class="bg-white rounded-2xl border ${isSelected ? 'border-teal-700 ring-2 ring-teal-700/20' : 'border-slate-200 hover:border-teal-600/50'} p-3 flex gap-3 transition-colors cursor-pointer shadow-xs">
                        <div class="w-24 h-24 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center relative">
                            ${img ? `<img src="${esc(img)}" alt="${esc(p.title)}" width="96" height="96" loading="lazy" class="w-full h-full object-cover">` : `<i class="fa-solid fa-map-pin text-slate-300 text-xl" aria-hidden="true"></i>`}
                            ${p.plotNumber ? `<span class="absolute bottom-1 left-1 bg-[#0A0D12]/90 text-white font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded">${esc(p.plotNumber)}</span>` : ''}
                        </div>
                        <div class="flex-1 min-w-0 flex flex-col justify-between">
                            <div>
                                <div class="flex items-center justify-between gap-1.5">
                                    <span class="font-extrabold font-display text-sm text-[#0F766E] font-mono-num truncate">${esc(price)}</span>
                                    ${badge}
                                </div>
                                <h3 class="font-bold text-xs text-[#0A0D12] line-clamp-1 mt-0.5">${esc(p.title)}</h3>
                                ${sub ? `<div class="text-[11px] text-slate-500 line-clamp-1 mt-0.5">${esc(sub)}</div>` : ''}
                            </div>
                            <div class="flex items-center justify-between gap-1.5 pt-2 mt-1 border-t border-slate-100 text-[11px]">
                                <span class="font-mono-num font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded whitespace-nowrap">${esc(area || 'Verified')}</span>
                                <div class="flex items-center gap-1.5 shrink-0">
                                    <button type="button" data-sp-cmp="${esc(pid)}" class="px-2 py-0.5 rounded border whitespace-nowrap ${isCmp ? 'bg-[#0A0D12] text-amber-400 border-[#0A0D12]' : 'bg-white text-slate-600 border-slate-300 hover:border-teal-600'} font-bold cursor-pointer">${isCmp ? 'Added ✓' : '+ Compare'}</button>
                                    <span class="text-teal-700 font-bold whitespace-nowrap">Inspect &rarr;</span>
                                </div>
                            </div>
                        </div>
                    </article>
                `;
            }).join('');

            listEl.querySelectorAll('[data-sp-card]').forEach(card => {
                const pid = card.getAttribute('data-sp-card');
                const plot = filtered.find(x => String(x.id || x.slug) === pid);
                card.addEventListener('mouseenter', () => {
                    if (mapApi && plot) mapApi.highlightPlot(plot.id || pid);
                });
                card.addEventListener('click', (e) => {
                    const cmpBtn = e.target.closest('[data-sp-cmp]');
                    if (cmpBtn) {
                        e.stopPropagation();
                        toggleCompare(pid);
                        return;
                    }
                    if (plot) {
                        if (mapApi) mapApi.flyToPlot(plot.id || pid, true);
                        openPlotSheet(plot);
                    }
                });
            });
        }

        function toggleCompare(pid) {
            if (compareSet.has(pid)) compareSet.delete(pid);
            else if (compareSet.size >= 3) {
                if (window.KaghanSharedUI) window.KaghanSharedUI.toast('Comparison Limit', 'Compare up to 3 plots at once.', 'warn');
                return;
            } else compareSet.add(pid);

            const btn = document.getElementById(`${uid}-compare-open-btn`);
            const cnt = document.getElementById(`${uid}-compare-count`);
            if (cnt) cnt.innerText = String(compareSet.size);
            if (btn) btn.classList.toggle('hidden', compareSet.size === 0);
            renderRailCards();
        }

        function openPlotSheet(p) {
            selectedPlot = p;
            const sheet = document.getElementById(`${uid}-detail-sheet`);
            const body = document.getElementById(`${uid}-sheet-body`);
            const tag = document.getElementById(`${uid}-sheet-tag`);
            if (!sheet || !body) return;

            const img = getPhoto(p);
            const price = fmtPrice(p.price);
            const proj = allProjects.find(pr => pr.id === (p.projectId || p.societyId));
            const plotUrl = `property.html?slug=${encodeURIComponent(p.slug || p.id)}`;
            const waUrl = getWaUrl(`Hi, I'm interested in Plot ${p.plotNumber || ''} (${p.title}) listed at ${price}.`);

            if (tag) {
                const rawPn = String(p.plotNumber || '').trim();
                tag.innerText = rawPn ? (/^plot\b/i.test(rawPn) ? rawPn.toUpperCase() : `PLOT ${rawPn.toUpperCase()}`) : 'PLOT DOSSIER';
            }

            body.innerHTML = `
                <div class="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                    ${img ? `<div class="h-44 bg-slate-100 relative overflow-hidden"><img src="${esc(img)}" alt="${esc(p.title)}" class="w-full h-full object-cover"></div>` : ''}
                    <div class="p-4 space-y-2">
                        <div class="flex flex-wrap items-center gap-1.5">
                            ${p.plotNumber ? `<span class="px-2 py-0.5 rounded bg-[#0F766E] text-white font-mono-num text-[10px] font-bold">${esc(p.plotNumber)}</span>` : ''}
                            ${p.ballotPhase ? `<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[10px]">${esc(p.ballotPhase)}</span>` : ''}
                            ${p.possession ? `<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">${esc(p.possession)}</span>` : ''}
                        </div>
                        <h3 class="text-base font-extrabold font-display text-[#0A0D12] leading-snug">${esc(p.title)}</h3>
                        <div class="text-xl font-extrabold font-mono-num text-[#0F766E]">${esc(price)}</div>
                        <div class="text-[11px] text-slate-500">${esc([proj && proj.name, p.plotSector || p.sector, p.plotStreet, p.area, p.city].filter(Boolean).join(' • '))}</div>
                    </div>
                </div>

                ${buildInlineAreaGridHtml(p)}
                ${buildPaymentVisualHtml(p)}

                <div class="grid grid-cols-2 gap-2 pt-1">
                    <a href="${esc(waUrl)}" ${waUrl.startsWith('http') ? 'target="_blank" rel="noopener"' : ''} class="py-2.5 px-3 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-center flex items-center justify-center gap-1.5">
                        <i class="fa-brands fa-whatsapp text-sm" aria-hidden="true"></i> WhatsApp Advisor
                    </a>
                    <button type="button" id="${uid}-sheet-visit-btn" class="py-2.5 px-3 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer">
                        <i class="fa-solid fa-calendar-check" aria-hidden="true"></i> Book Plot Visit
                    </button>
                </div>
                <a href="${plotUrl}" class="block w-full py-2.5 rounded-xl bg-[#0A0D12] hover:bg-[#0F766E] text-white font-bold text-center transition-colors">
                    Open Full Property Dossier &rarr;
                </a>
            `;

            sheet.classList.remove('hidden');
            const vBtn = document.getElementById(`${uid}-sheet-visit-btn`);
            if (vBtn && window.KaghanSharedUI) {
                vBtn.onclick = () => window.KaghanSharedUI.openInquiryDrawer({
                    intent: 'Buy & Invest Plots',
                    project: `${p.plotNumber ? p.plotNumber + ' — ' : ''}${p.title}`,
                    notes: `Requesting site visit & verification for ${p.title}`
                });
            }
        }

        function openCompareModal() {
            const modal = document.getElementById(`${uid}-compare-modal`);
            const tbl = document.getElementById(`${uid}-compare-table`);
            if (!modal || !tbl) return;
            const list = [...compareSet].map(id => allProps.find(p => String(p.id || p.slug) === id)).filter(Boolean);
            if (!list.length) return;
            tbl.innerHTML = `
                <table class="w-full text-left border-collapse">
                    <thead>
                        <tr class="border-b border-slate-200">
                            <th class="p-3 text-slate-500 font-bold uppercase text-[10px]">Specification</th>
                            ${list.map(p => `<th class="p-3 font-extrabold text-[#0A0D12] font-display">${esc(p.plotNumber ? p.plotNumber + ' • ' : '')}${esc(p.title)}</th>`).join('')}
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-200 font-mono-num">
                        <tr><td class="p-3 font-sans font-semibold text-slate-500">Price</td>${list.map(p => `<td class="p-3 font-extrabold text-[#0F766E]">${esc(fmtPrice(p.price))}</td>`).join('')}</tr>
                        <tr><td class="p-3 font-sans font-semibold text-slate-500">Converted Area</td>${list.map(p => `<td class="p-3 font-bold">${esc(fmtArea(p) || '—')}</td>`).join('')}</tr>
                        <tr><td class="p-3 font-sans font-semibold text-slate-500">Sector / Ballot</td>${list.map(p => `<td class="p-3 font-sans">${esc([p.plotSector || p.sector, p.ballotPhase].filter(Boolean).join(' • ') || '—')}</td>`).join('')}</tr>
                        <tr><td class="p-3 font-sans font-semibold text-slate-500">Down Payment</td>${list.map(p => `<td class="p-3">${p.downPaymentAmount ? esc(fmtPrice(p.downPaymentAmount)) : '—'}</td>`).join('')}</tr>
                        <tr><td class="p-3 font-sans font-semibold text-slate-500">Inspect</td>${list.map(p => `<td class="p-3 font-sans"><a href="property.html?slug=${encodeURIComponent(p.slug || p.id)}" class="text-teal-700 font-bold hover:underline">View Dossier &rarr;</a></td>`).join('')}</tr>
                    </tbody>
                </table>
            `;
            modal.classList.remove('hidden');
        }

        // Bind DOM Events
        root.querySelectorAll('[data-sp-chip]').forEach(btn => {
            btn.onclick = () => {
                activeFilter = btn.getAttribute('data-sp-chip');
                root.querySelectorAll('[data-sp-chip]').forEach(b => {
                    const act = b.getAttribute('data-sp-chip') === activeFilter;
                    b.className = act
                        ? 'px-2.5 py-1 rounded-full font-bold bg-[#0F766E] text-white cursor-pointer'
                        : 'px-2.5 py-1 rounded-full font-semibold bg-white/10 text-slate-300 hover:text-white cursor-pointer';
                });
                runFilter();
            };
        });
        document.getElementById(`${uid}-sector-filter`).onchange = (e) => { activeSector = e.target.value; runFilter(); };
        document.getElementById(`${uid}-rail-search`).oninput = (e) => { searchQuery = e.target.value.trim().toLowerCase(); runFilter(); };
        document.getElementById(`${uid}-rail-sort`).onchange = (e) => { sortMode = e.target.value; runFilter(); };
        document.getElementById(`${uid}-sheet-back`).onclick = () => {
            selectedPlot = null;
            document.getElementById(`${uid}-detail-sheet`).classList.add('hidden');
            renderRailCards();
        };
        document.getElementById(`${uid}-mob-btn-map`).onclick = () => setMobilePane('map');
        document.getElementById(`${uid}-mob-btn-list`).onclick = () => setMobilePane('list');
        document.getElementById(`${uid}-compare-open-btn`).onclick = openCompareModal;
        document.getElementById(`${uid}-compare-close`).onclick = () => document.getElementById(`${uid}-compare-modal`).classList.add('hidden');

        window.addEventListener('marketStateChanged', () => {
            renderRailCards();
            if (mapApi) mapApi.updateProperties(filtered);
            if (selectedPlot) openPlotSheet(selectedPlot);
        });

        populateSectorFilter();
        runFilter();

        return {
            setData: (props, projects = []) => {
                allProps = props || [];
                allProjects = projects || [];
                populateSectorFilter();
                runFilter();
            },
            filterBy: (opts = {}) => {
                if (opts.project !== undefined) activeProject = opts.project || 'all';
                if (opts.type !== undefined) activeFilter = opts.type;
                if (opts.keyword !== undefined) {
                    searchQuery = String(opts.keyword || '').trim().toLowerCase();
                    const inp = document.getElementById(`${uid}-rail-search`);
                    if (inp) inp.value = opts.keyword || '';
                }
                runFilter();
            },
            switchToCad: () => { if (mapApi) mapApi.switchToCad(); },
            invalidateSize: () => { if (mapApi) mapApi.invalidateSize(); }
        };
    }

    window.KaghanSpatialExplorer = { create };
})();
