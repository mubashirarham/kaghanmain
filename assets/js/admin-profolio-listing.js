// Kaghan Properties — Profolio-Style Structured Property Listing Engine
// Implements the 6-section Profolio listing UX, Purpose + 3-Tab Property Subtypes,
// 6-Tab Features & Amenities modal, Conditional Installments/Fees, Quality Tips,
// Price Check calculator, and Reusable Image Bank picker.

(function () {
    const PROPERTY_CATEGORIES = {
        Home: [
            { value: 'house', label: 'House', icon: 'fa-house' },
            { value: 'flat', label: 'Flat', icon: 'fa-building' },
            { value: 'upper_portion', label: 'Upper Portion', icon: 'fa-layer-group' },
            { value: 'lower_portion', label: 'Lower Portion', icon: 'fa-door-open' },
            { value: 'farm_house', label: 'Farm House', icon: 'fa-tree-city' },
            { value: 'room', label: 'Room', icon: 'fa-bed' },
            { value: 'penthouse', label: 'Penthouse', icon: 'fa-city' }
        ],
        Plots: [
            { value: 'residential_plot', label: 'Residential Plot', icon: 'fa-vector-square' },
            { value: 'commercial_plot', label: 'Commercial Plot', icon: 'fa-store' },
            { value: 'agricultural_land', label: 'Agricultural Land', icon: 'fa-seedling' },
            { value: 'industrial_land', label: 'Industrial Land', icon: 'fa-industry' },
            { value: 'plot_file', label: 'Plot File', icon: 'fa-file-contract' },
            { value: 'plot_form', label: 'Plot Form', icon: 'fa-file-lines' }
        ],
        Commercial: [
            { value: 'office', label: 'Office', icon: 'fa-briefcase' },
            { value: 'shop', label: 'Shop', icon: 'fa-shop' },
            { value: 'warehouse', label: 'Warehouse', icon: 'fa-warehouse' },
            { value: 'factory', label: 'Factory', icon: 'fa-gears' },
            { value: 'building', label: 'Building', icon: 'fa-hotel' },
            { value: 'other_commercial', label: 'Other', icon: 'fa-ellipsis' }
        ]
    };

    const AMENITY_TABS = [
        {
            key: 'main',
            label: 'Main Features',
            fields: [
                { key: 'flooring', label: 'Flooring', kind: 'select', options: ['', 'Tiles', 'Marble', 'Wooden', 'Chip', 'Cement', 'Other'] },
                { key: 'electricityBackup', label: 'Electricity Backup', kind: 'select', options: ['', 'None', 'Generator', 'UPS', 'Solar', 'Generator + UPS'] },
                { key: 'view', label: 'View', kind: 'text', placeholder: 'e.g. Margalla Hills / Park' },
                { key: 'otherMain', label: 'Other Main Features', kind: 'text', placeholder: 'e.g. Corner / Boulevard' },
                { key: 'doubleGlazedWindows', label: 'Double Glazed Windows', kind: 'check' },
                { key: 'centralAC', label: 'Central Air Conditioning', kind: 'check' },
                { key: 'centralHeating', label: 'Central Heating', kind: 'check' },
                { key: 'wasteDisposal', label: 'Waste Disposal', kind: 'check' },
                { key: 'furnished', label: 'Furnished', kind: 'check' },
                { key: 'builtInYear', label: 'Built in Year', kind: 'number', placeholder: '2026' },
                { key: 'parkingSpaces', label: 'Parking Spaces', kind: 'number', placeholder: '2' },
                { key: 'floors', label: 'Floors', kind: 'number', placeholder: '2' },
                { key: 'cornerPlot', label: 'Corner Plot', kind: 'check' },
                { key: 'parkFacing', label: 'Park Facing', kind: 'check' }
            ]
        },
        {
            key: 'rooms',
            label: 'Rooms',
            fields: [
                { key: 'otherRooms', label: 'Other Rooms', kind: 'number', placeholder: '0' },
                { key: 'drawingRoom', label: 'Drawing Room', kind: 'check' },
                { key: 'diningRoom', label: 'Dining Room', kind: 'check' },
                { key: 'studyRoom', label: 'Study Room', kind: 'check' },
                { key: 'prayerRoom', label: 'Prayer Room', kind: 'check' },
                { key: 'powderRoom', label: 'Powder Room', kind: 'check' },
                { key: 'gymRoom', label: 'Gym', kind: 'check' },
                { key: 'steamRoom', label: 'Steam Room', kind: 'check' },
                { key: 'loungeRoom', label: 'Lounge or Sitting Room', kind: 'check' },
                { key: 'laundryRoom', label: 'Laundry Room', kind: 'check' },
                { key: 'bedroomsCount', label: 'Bedrooms', kind: 'number', placeholder: '0' },
                { key: 'bathroomsCount', label: 'Bathrooms', kind: 'number', placeholder: '0' },
                { key: 'servantQuarters', label: 'Servant Quarters', kind: 'number', placeholder: '0' },
                { key: 'kitchens', label: 'Kitchens', kind: 'number', placeholder: '0' },
                { key: 'storeRooms', label: 'Store Rooms', kind: 'number', placeholder: '0' }
            ]
        },
        {
            key: 'business',
            label: 'Business and Communication',
            fields: [
                { key: 'otherBusiness', label: 'Other Business and Communication Facilities', kind: 'text', placeholder: 'Fiber / Conference' },
                { key: 'broadband', label: 'Broadband Internet Access', kind: 'check' },
                { key: 'cableTv', label: 'Satellite or Cable TV Ready', kind: 'check' },
                { key: 'intercom', label: 'Intercom', kind: 'check' }
            ]
        },
        {
            key: 'community',
            label: 'Community Features',
            fields: [
                { key: 'otherCommunity', label: 'Other Community Facilities', kind: 'text', placeholder: 'Gated Security / CCTV' },
                { key: 'communityLawn', label: 'Community Lawn or Garden', kind: 'check' },
                { key: 'communityPool', label: 'Community Swimming Pool', kind: 'check' },
                { key: 'communityGym', label: 'Community Gym', kind: 'check' },
                { key: 'medicalCentre', label: 'First Aid or Medical Centre', kind: 'check' },
                { key: 'dayCare', label: 'Day Care Centre', kind: 'check' },
                { key: 'kidsPlay', label: 'Kids Play Area', kind: 'check' },
                { key: 'bbqArea', label: 'Barbeque Area', kind: 'check' },
                { key: 'mosque', label: 'Mosque', kind: 'check' },
                { key: 'communityCentre', label: 'Community Centre', kind: 'check' }
            ]
        },
        {
            key: 'healthcare',
            label: 'Healthcare Recreational',
            fields: [
                { key: 'otherHealthcare', label: 'Other Healthcare and Recreation Facilities', kind: 'text', placeholder: 'Jogging Track / Lake' },
                { key: 'lawnGarden', label: 'Lawn or Garden', kind: 'check' },
                { key: 'swimmingPool', label: 'Swimming Pool', kind: 'check' },
                { key: 'sauna', label: 'Sauna', kind: 'check' },
                { key: 'jacuzzi', label: 'Jacuzzi', kind: 'check' }
            ]
        },
        {
            key: 'nearby',
            label: 'Nearby Locations and Other Facilities',
            fields: [
                { key: 'nearbySchools', label: 'Nearby Schools', kind: 'text', placeholder: 'e.g. Beaconhouse / Froebels' },
                { key: 'nearbyHospitals', label: 'Nearby Hospitals', kind: 'text', placeholder: 'e.g. Shifa / PIMS' },
                { key: 'nearbyMalls', label: 'Nearby Shopping Malls', kind: 'text', placeholder: 'e.g. Centaurus / Civic Center' },
                { key: 'nearbyRestaurants', label: 'Nearby Restaurants', kind: 'text', placeholder: 'e.g. Lake District Promenade' },
                { key: 'airportDistKm', label: 'Distance from Airport (Kms)', kind: 'number', placeholder: '28' },
                { key: 'nearbyTransport', label: 'Nearby Public Transport Service', kind: 'text', placeholder: 'e.g. Park Road / Jinnah Ave' },
                { key: 'otherNearby', label: 'Other Nearby Places', kind: 'text', placeholder: 'e.g. Botanical Garden' }
            ]
        }
    ];

    const state = {
        purpose: 'sale',
        categoryTab: 'Plots',
        subType: 'residential_plot',
        bedrooms: '',
        bathrooms: '',
        amenities: {},
        activeAmenityTab: 'main',
        mobileNumbers: [''],
        platforms: ['kaghanproperties', 'gis_map']
    };

    function esc(s) {
        return String(s || '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function detectCategoryTabFromType(typeVal, explicitGroup) {
        if (explicitGroup && PROPERTY_CATEGORIES[explicitGroup]) return explicitGroup;
        const norm = String(typeVal || 'residential_plot').toLowerCase();
        for (const [tab, list] of Object.entries(PROPERTY_CATEGORIES)) {
            if (list.some(item => item.value === norm)) return tab;
        }
        if (norm.includes('shop') || norm.includes('office') || norm.includes('warehouse')) return 'Commercial';
        if (norm.includes('house') || norm.includes('flat') || norm.includes('villa')) return 'Home';
        return 'Plots';
    }

    function setPurpose(p) {
        state.purpose = (p === 'rent') ? 'rent' : 'sale';
        ['sale', 'rent'].forEach(k => {
            const btn = document.getElementById(`pf-purpose-${k}`);
            if (!btn) return;
            const act = state.purpose === k;
            btn.className = act
                ? 'px-4 py-2 rounded-full border-2 border-emerald-600 bg-emerald-50 text-emerald-800 font-bold flex items-center gap-1.5 transition-colors cursor-pointer'
                : 'px-4 py-2 rounded-full border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 font-semibold flex items-center gap-1.5 transition-colors cursor-pointer';
        });
    }

    function setCategoryTab(tab) {
        if (!PROPERTY_CATEGORIES[tab]) tab = 'Plots';
        state.categoryTab = tab;

        ['Home', 'Plots', 'Commercial'].forEach(k => {
            const btn = document.getElementById(`pf-cat-tab-${k}`);
            if (!btn) return;
            const act = tab === k;
            btn.className = act
                ? 'px-3 py-2 text-xs font-extrabold text-emerald-700 border-b-2 border-emerald-600 cursor-pointer'
                : 'px-3 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 border-b-2 border-transparent cursor-pointer';
        });

        const validList = PROPERTY_CATEGORIES[tab];
        if (!validList.some(item => item.value === state.subType)) {
            state.subType = validList[0].value;
        }
        renderSubTypePills();

        const roomsBar = document.getElementById('pf-home-rooms-wrap');
        if (roomsBar) {
            roomsBar.classList.toggle('hidden', tab !== 'Home');
        }
    }

    function setSubType(val) {
        state.subType = val;
        const hiddenSel = document.getElementById('list-type');
        if (hiddenSel) hiddenSel.value = val;
        renderSubTypePills();
    }

    function renderSubTypePills() {
        const box = document.getElementById('pf-subtype-pills');
        if (!box) return;
        const items = PROPERTY_CATEGORIES[state.categoryTab] || [];
        box.innerHTML = items.map(item => {
            const act = state.subType === item.value;
            return `
                <button type="button" onclick="window.AdminProfolioListing.setSubType('${item.value}')" class="${act
                    ? 'px-3.5 py-2 rounded-full border-2 border-emerald-600 bg-emerald-50 text-emerald-800 font-bold flex items-center gap-1.5 transition-colors cursor-pointer'
                    : 'px-3.5 py-2 rounded-full border border-slate-300 bg-white text-slate-700 hover:border-emerald-400 font-semibold flex items-center gap-1.5 transition-colors cursor-pointer'}">
                    <i class="fa-solid ${item.icon} text-[11px] ${act ? 'text-emerald-700' : 'text-slate-400'}"></i>
                    <span>${esc(item.label)}</span>
                </button>
            `;
        }).join('');
    }

    function setRoomsPill(kind, val) {
        state[kind] = (state[kind] === val) ? '' : val;
        if (kind === 'bedrooms') state.amenities.bedroomsCount = state[kind];
        if (kind === 'bathrooms') state.amenities.bathroomsCount = state[kind];
        renderRoomPills();
    }

    function renderRoomPills() {
        const bedVals = ['Studio', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '10+'];
        const bathVals = ['1', '2', '3', '4', '5', '6', '6+'];
        const bedEl = document.getElementById('pf-bed-pills');
        const bathEl = document.getElementById('pf-bath-pills');
        if (bedEl) {
            bedEl.innerHTML = bedVals.map(v => {
                const act = String(state.bedrooms) === v;
                return `<button type="button" onclick="window.AdminProfolioListing.setRoomsPill('bedrooms','${v}')" class="${act
                    ? 'px-3 py-1.5 rounded-full bg-emerald-600 text-white font-bold text-[11px] cursor-pointer'
                    : 'px-3 py-1.5 rounded-full border border-slate-300 bg-white hover:border-emerald-500 text-slate-700 font-semibold text-[11px] cursor-pointer'}">${v}</button>`;
            }).join('');
        }
        if (bathEl) {
            bathEl.innerHTML = bathVals.map(v => {
                const act = String(state.bathrooms) === v;
                return `<button type="button" onclick="window.AdminProfolioListing.setRoomsPill('bathrooms','${v}')" class="${act
                    ? 'px-3 py-1.5 rounded-full bg-emerald-600 text-white font-bold text-[11px] cursor-pointer'
                    : 'px-3 py-1.5 rounded-full border border-slate-300 bg-white hover:border-emerald-500 text-slate-700 font-semibold text-[11px] cursor-pointer'}">${v}</button>`;
            }).join('');
        }
    }

    // ---- Conditional Price & Fee Toggles ----
    function syncPriceConditionalPanels() {
        const instOn = !!document.getElementById('pf-toggle-installment')?.checked;
        const ballOn = !!document.getElementById('pf-toggle-balloon')?.checked;
        const boxInst = document.getElementById('pf-installment-panel');
        const boxBall = document.getElementById('pf-balloon-panel');
        if (boxInst) boxInst.classList.toggle('hidden', !instOn);
        if (boxBall) boxBall.classList.toggle('hidden', !ballOn);

        [
            ['pf-toggle-ballot-fee', 'list-ballot-fee'],
            ['pf-toggle-poss-fee', 'list-poss-fee'],
            ['pf-toggle-dev-fee', 'list-dev-fee']
        ].forEach(([chkId, inpId]) => {
            const chk = document.getElementById(chkId);
            const inp = document.getElementById(inpId);
            if (chk && inp) {
                inp.disabled = !chk.checked;
                inp.classList.toggle('bg-slate-100', !chk.checked);
                inp.classList.toggle('bg-white', chk.checked);
            }
        });
    }

    function runPriceCheck() {
        const price = parseFloat(document.getElementById('list-price')?.value) || 0;
        const size = parseFloat(document.getElementById('list-size')?.value) || 0;
        const unit = (document.getElementById('list-sizeunit')?.value || 'Marla').toLowerCase();
        const out = document.getElementById('pf-price-check-out');
        if (!out) return;

        if (!price) {
            out.classList.remove('hidden');
            out.innerText = 'Enter a Price (PKR) first to inspect per-Marla, USD & AED breakdown.';
            return;
        }
        let marlas = size || 0;
        if (unit.includes('kanal')) marlas = size * 20;
        else if (unit.includes('yard') || unit.includes('yd')) marlas = size / 25;
        else if (unit.includes('ft')) marlas = size / 225;

        const perMarla = marlas > 0 ? Math.round(price / marlas) : 0;
        const usd = Math.round(price / 278);
        const aed = Math.round(price / 75.8);
        out.classList.remove('hidden');
        out.innerHTML = `
            <span class="font-bold text-emerald-800">Price Check:</span>
            ${perMarla ? `<span>PKR ${perMarla.toLocaleString()} / Marla</span> &bull; ` : ''}
            <span>~$${usd.toLocaleString()} USD</span> &bull;
            <span>~AED ${aed.toLocaleString()}</span>
        `;
    }

    // ---- 6-Tab Feature & Amenities Modal ----
    function openAmenitiesModal() {
        const modal = document.getElementById('modal-profolio-amenities');
        if (!modal) return;
        modal.classList.remove('hidden');
        renderAmenityTabsHeader();
        renderAmenityTabBody();
    }

    function closeAmenitiesModal() {
        document.getElementById('modal-profolio-amenities')?.classList.add('hidden');
        updateAmenityQualityTip();
    }

    function switchAmenityTab(tabKey) {
        state.activeAmenityTab = tabKey;
        renderAmenityTabsHeader();
        renderAmenityTabBody();
    }

    function renderAmenityTabsHeader() {
        const box = document.getElementById('pf-amenity-tabs-header');
        if (!box) return;
        box.innerHTML = AMENITY_TABS.map(t => {
            const act = t.key === state.activeAmenityTab;
            return `<button type="button" onclick="window.AdminProfolioListing.switchAmenityTab('${t.key}')" class="${act
                ? 'px-3 py-2.5 text-xs font-extrabold text-emerald-700 border-b-2 border-emerald-600 whitespace-nowrap cursor-pointer'
                : 'px-3 py-2.5 text-xs font-semibold text-slate-600 hover:text-slate-900 border-b-2 border-transparent whitespace-nowrap cursor-pointer'}">${esc(t.label)}</button>`;
        }).join('');
    }

    function renderAmenityTabBody() {
        const body = document.getElementById('pf-amenity-tabs-body');
        if (!body) return;
        const tab = AMENITY_TABS.find(t => t.key === state.activeAmenityTab) || AMENITY_TABS[0];

        body.innerHTML = tab.fields.map(f => {
            const val = state.amenities[f.key];
            if (f.kind === 'check') {
                return `
                    <label class="flex items-center justify-between gap-2 bg-white border border-slate-200 hover:border-emerald-400 rounded-xl px-3.5 py-2.5 cursor-pointer transition-colors">
                        <span class="text-xs font-semibold text-slate-800">${esc(f.label)}</span>
                        <input type="checkbox" ${val ? 'checked' : ''} onchange="window.AdminProfolioListing.setAmenityField('${f.key}', this.checked)" class="w-4 h-4 accent-emerald-600 rounded cursor-pointer">
                    </label>
                `;
            }
            if (f.kind === 'select') {
                return `
                    <div class="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3.5 py-2">
                        <span class="text-xs font-semibold text-slate-800 shrink-0">${esc(f.label)}</span>
                        <select onchange="window.AdminProfolioListing.setAmenityField('${f.key}', this.value)" class="w-36 bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:border-emerald-600">
                            ${(f.options || []).map(o => `<option value="${esc(o)}" ${val === o ? 'selected' : ''}>${o || 'Select'}</option>`).join('')}
                        </select>
                    </div>
                `;
            }
            return `
                <div class="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3.5 py-2">
                    <span class="text-xs font-semibold text-slate-800 truncate">${esc(f.label)}</span>
                    <input type="${f.kind === 'number' ? 'number' : 'text'}" value="${esc(val || '')}" placeholder="${esc(f.placeholder || '')}" oninput="window.AdminProfolioListing.setAmenityField('${f.key}', this.value)" class="w-32 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:border-emerald-600">
                </div>
            `;
        }).join('');
    }

    function setAmenityField(key, val) {
        if (val === false || val === '' || val == null) {
            delete state.amenities[key];
        } else {
            state.amenities[key] = val;
        }
        updateAmenityQualityTip();
    }

    function flattenAmenitiesList() {
        const badges = [];
        for (const tab of AMENITY_TABS) {
            for (const f of tab.fields) {
                const v = state.amenities[f.key];
                if (!v) continue;
                if (f.kind === 'check' && v === true) badges.push(f.label);
                else if (f.kind !== 'check' && String(v).trim()) badges.push(`${f.label}: ${String(v).trim()}`);
            }
        }
        return badges;
    }

    function updateAmenityQualityTip() {
        const list = flattenAmenitiesList();
        const pct = Math.min(100, Math.round((list.length / 5) * 100));
        const pctEl = document.getElementById('pf-amenity-quality-pct');
        const msgEl = document.getElementById('pf-amenity-quality-msg');
        const previewEl = document.getElementById('pf-amenity-preview-chips');

        if (pctEl) {
            pctEl.innerText = `${pct}%`;
            pctEl.className = pct >= 100
                ? 'px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-extrabold text-[11px] font-mono'
                : 'px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 font-extrabold text-[11px] font-mono';
        }
        if (msgEl) {
            msgEl.innerText = list.length >= 5
                ? `${list.length} amenities added — optimal listing quality`
                : `Add at least ${5 - list.length} more amenity item(s)`;
        }
        if (previewEl) {
            previewEl.innerHTML = list.length
                ? list.slice(0, 12).map(b => `<span class="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">${esc(b)}</span>`).join('') +
                  (list.length > 12 ? `<span class="px-2 py-1 text-[10px] font-bold text-slate-500">+${list.length - 12} more</span>` : '')
                : '<span class="text-[11px] text-slate-400">No amenities selected yet. Click Add Amenities to configure all 6 categories.</span>';
        }
    }

    function updateMediaQualityTip(gallery) {
        const imgs = (gallery || []).filter(g => g.type === 'image');
        const pct = Math.min(100, Math.round((imgs.length / 5) * 100));
        const pctEl = document.getElementById('pf-media-quality-pct');
        const msgEl = document.getElementById('pf-media-quality-msg');
        if (pctEl) {
            pctEl.innerText = `${pct}%`;
            pctEl.className = pct >= 100
                ? 'px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-extrabold text-[11px] font-mono'
                : 'px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 font-extrabold text-[11px] font-mono';
        }
        if (msgEl) {
            msgEl.innerText = imgs.length >= 5
                ? `${imgs.length} photos attached — 5x engagement ready (double-click a photo to set Cover)`
                : `Add at least ${5 - imgs.length} more image(s) (Double-click any photo to set cover)`;
        }
    }

    // ---- Reusable Image Bank Modal ----
    function openImageBankModal(cachedListings, cachedProjects, onPickUrl) {
        const modal = document.getElementById('modal-image-bank');
        const grid = document.getElementById('pf-image-bank-grid');
        if (!modal || !grid) return;

        const urls = new Set();
        (cachedProjects || []).forEach(pr => {
            if (pr.coverImage) urls.add(pr.coverImage);
            (pr.images || []).forEach(i => urls.add(typeof i === 'string' ? i : i.url));
        });
        (cachedListings || []).forEach(p => {
            (p.images || []).forEach(i => urls.add(typeof i === 'string' ? i : i.url));
            (p.gallery || []).forEach(g => { if (g.type === 'image' && g.url) urls.add(g.url); });
        });

        const unique = Array.from(urls).filter(Boolean);
        window.__pfOnBankPick = onPickUrl;

        grid.innerHTML = unique.length
            ? unique.map(u => {
                const src = /^(https?:|data:|\/|\.\.)/i.test(u) ? u : `../${u.replace(/^\//, '')}`;
                return `
                    <button type="button" onclick="window.AdminProfolioListing.pickBankImage('${esc(u)}')" class="group relative aspect-[4/3] rounded-xl overflow-hidden border-2 border-slate-200 hover:border-emerald-600 bg-slate-100 cursor-pointer">
                        <img src="${esc(src)}" class="w-full h-full object-cover group-hover:scale-105 transition-transform">
                        <span class="absolute inset-x-0 bottom-0 bg-slate-900/75 text-white text-[10px] font-bold py-1 opacity-0 group-hover:opacity-100 transition-opacity">+ Add Photo</span>
                    </button>
                `;
            }).join('')
            : '<div class="col-span-full py-10 text-center text-xs text-slate-400">No existing uploaded photos found in your library yet.</div>';

        modal.classList.remove('hidden');
    }

    function pickBankImage(url) {
        if (typeof window.__pfOnBankPick === 'function') window.__pfOnBankPick(url);
        document.getElementById('modal-image-bank')?.classList.add('hidden');
    }

    // ---- Multi-Mobile Phone Numbers ----
    function renderMobileNumbers() {
        const box = document.getElementById('pf-mobiles-list');
        if (!box) return;
        if (!state.mobileNumbers.length) state.mobileNumbers = [''];
        box.innerHTML = state.mobileNumbers.map((num, idx) => `
            <div class="flex items-center gap-1.5">
                <span class="px-2.5 py-2 rounded-xl bg-slate-100 border border-slate-300 text-[11px] font-bold text-slate-700 shrink-0">+92</span>
                <input type="tel" value="${esc(num)}" placeholder="300 0000000" oninput="window.AdminProfolioListing.updateMobile(${idx}, this.value)" class="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono focus:outline-none focus:border-emerald-600">
                ${idx === 0
                    ? `<button type="button" onclick="window.AdminProfolioListing.addMobile()" title="Add another mobile" class="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-700 hover:bg-emerald-100 font-bold cursor-pointer">+</button>`
                    : `<button type="button" onclick="window.AdminProfolioListing.removeMobile(${idx})" title="Remove number" class="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 hover:bg-rose-100 font-bold cursor-pointer">&times;</button>`}
            </div>
        `).join('');
    }

    function addMobile() { state.mobileNumbers.push(''); renderMobileNumbers(); }
    function removeMobile(idx) { state.mobileNumbers.splice(idx, 1); renderMobileNumbers(); }
    function updateMobile(idx, val) { state.mobileNumbers[idx] = val; }

    function populateFromProperty(prop, settings) {
        const p = prop || {};
        setPurpose(p.purpose || 'sale');
        const catTab = detectCategoryTabFromType(p.type || p.subType, p.categoryGroup);
        state.subType = p.subType || p.type || 'residential_plot';
        setCategoryTab(catTab);

        state.bedrooms = p.bedrooms != null ? String(p.bedrooms) : '';
        state.bathrooms = p.bathrooms != null ? String(p.bathrooms) : '';
        renderRoomPills();

        state.amenities = (p.amenities && typeof p.amenities === 'object') ? { ...p.amenities } : {};
        // Merge legacy features strings back gently if structured amenities empty
        if (!Object.keys(state.amenities).length && Array.isArray(p.features)) {
            p.features.forEach(fStr => {
                const low = String(fStr).toLowerCase();
                for (const t of AMENITY_TABS) {
                    const match = t.fields.find(fd => fd.kind === 'check' && fd.label.toLowerCase() === low);
                    if (match) state.amenities[match.key] = true;
                }
            });
        }
        updateAmenityQualityTip();

        // Installment & Fees
        const inst = p.installments || {};
        const hasInst = !!(p.installmentAvailable || p.downPaymentAmount || p.quarterlyAmount || inst.advance || inst.monthly);
        const togInst = document.getElementById('pf-toggle-installment');
        if (togInst) togInst.checked = hasInst;

        const togBall = document.getElementById('pf-toggle-balloon');
        if (togBall) togBall.checked = !!(inst.balloonAmount || inst.balloonCount);

        const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
        setV('list-dp', p.downPaymentAmount || inst.advance || '');
        setV('list-inst-count', inst.count || '');
        setV('list-qtr', p.quarterlyAmount || inst.monthly || '');
        setV('list-inst-freq', inst.frequency || 'Monthly');
        setV('list-balloon-amt', inst.balloonAmount || '');
        setV('list-balloon-count', inst.balloonCount || '');

        const bFee = p.ballotingFee || inst.ballotingFee || '';
        const pFee = p.possessionFee || inst.possessionFee || '';
        const dFee = p.developmentFee || inst.developmentFee || '';
        const togBF = document.getElementById('pf-toggle-ballot-fee'); if (togBF) togBF.checked = !!bFee;
        const togPF = document.getElementById('pf-toggle-poss-fee'); if (togPF) togPF.checked = !!pFee;
        const togDF = document.getElementById('pf-toggle-dev-fee'); if (togDF) togDF.checked = !!dFee;
        setV('list-ballot-fee', bFee);
        setV('list-poss-fee', pFee);
        setV('list-dev-fee', dFee);

        const togPoss = document.getElementById('pf-toggle-possession');
        if (togPoss) togPoss.checked = !!p.readyForPossession;

        syncPriceConditionalPanels();

        // Contact
        const defEmail = (settings && settings.contact && settings.contact.email) || '';
        const defPhone = (settings && settings.contact && settings.contact.phone) || '';
        setV('list-posting-as', p.postingAs || 'Admin');
        setV('list-contact-email', p.agentEmail || defEmail);
        setV('list-contact-landline', p.agentLandline || '');
        state.mobileNumbers = Array.isArray(p.agentPhones) && p.agentPhones.length
            ? [...p.agentPhones]
            : [p.agentPhone || defPhone || ''];
        renderMobileNumbers();

        const plats = Array.isArray(p.platforms) ? p.platforms : ['kaghanproperties', 'gis_map'];
        const cWeb = document.getElementById('pf-plat-web'); if (cWeb) cWeb.checked = plats.includes('kaghanproperties');
        const cMap = document.getElementById('pf-plat-map'); if (cMap) cMap.checked = plats.includes('gis_map');
        const cWa = document.getElementById('pf-plat-wa'); if (cWa) cWa.checked = plats.includes('whatsapp');

        setV('list-ballot-phase', p.ballotPhase || p.phase || '');
        document.getElementById('pf-price-check-out')?.classList.add('hidden');
    }

    function collectPayloadExtras() {
        const subObj = (PROPERTY_CATEGORIES[state.categoryTab] || []).find(i => i.value === state.subType);
        const instOn = !!document.getElementById('pf-toggle-installment')?.checked;
        const ballOn = !!document.getElementById('pf-toggle-balloon')?.checked;

        const adv = parseFloat(document.getElementById('list-dp')?.value) || 0;
        const cnt = parseInt(document.getElementById('list-inst-count')?.value, 10) || 0;
        const mth = parseFloat(document.getElementById('list-qtr')?.value) || 0;
        const freq = document.getElementById('list-inst-freq')?.value || 'Monthly';
        const bAmt = ballOn ? (parseFloat(document.getElementById('list-balloon-amt')?.value) || 0) : 0;
        const bCnt = ballOn ? (parseInt(document.getElementById('list-balloon-count')?.value, 10) || 0) : 0;

        const ballotingFee = document.getElementById('pf-toggle-ballot-fee')?.checked ? (parseFloat(document.getElementById('list-ballot-fee')?.value) || 0) : 0;
        const possessionFee = document.getElementById('pf-toggle-poss-fee')?.checked ? (parseFloat(document.getElementById('list-poss-fee')?.value) || 0) : 0;
        const developmentFee = document.getElementById('pf-toggle-dev-fee')?.checked ? (parseFloat(document.getElementById('list-dev-fee')?.value) || 0) : 0;

        const mobiles = state.mobileNumbers.map(s => String(s || '').trim()).filter(Boolean);
        const platforms = [];
        if (document.getElementById('pf-plat-web')?.checked) platforms.push('kaghanproperties');
        if (document.getElementById('pf-plat-map')?.checked) platforms.push('gis_map');
        if (document.getElementById('pf-plat-wa')?.checked) platforms.push('whatsapp');

        return {
            purpose: state.purpose,
            categoryGroup: state.categoryTab,
            type: state.subType,
            subType: state.subType,
            propertyType: subObj ? subObj.label : 'Residential Plot',
            ballotPhase: document.getElementById('list-ballot-phase')?.value.trim() || '',
            bedrooms: state.bedrooms || '',
            bathrooms: state.bathrooms || '',
            readyForPossession: !!document.getElementById('pf-toggle-possession')?.checked,
            installmentAvailable: instOn,
            downPaymentAmount: instOn ? adv : 0,
            quarterlyAmount: instOn ? mth : 0,
            ballotingFee,
            possessionFee,
            developmentFee,
            installments: {
                enabled: instOn,
                advance: adv,
                count: cnt,
                monthly: mth,
                frequency: freq,
                balloonAmount: bAmt,
                balloonCount: bCnt,
                ballotingFee,
                possessionFee,
                developmentFee
            },
            amenities: { ...state.amenities },
            features: flattenAmenitiesList(),
            postingAs: document.getElementById('list-posting-as')?.value || 'Admin',
            agentEmail: document.getElementById('list-contact-email')?.value.trim() || '',
            agentPhone: mobiles[0] || '',
            agentPhones: mobiles,
            agentLandline: document.getElementById('list-contact-landline')?.value.trim() || '',
            platforms
        };
    }

    window.AdminProfolioListing = {
        setPurpose,
        setCategoryTab,
        setSubType,
        setRoomsPill,
        syncPriceConditionalPanels,
        runPriceCheck,
        openAmenitiesModal,
        closeAmenitiesModal,
        switchAmenityTab,
        setAmenityField,
        updateAmenityQualityTip,
        updateMediaQualityTip,
        openImageBankModal,
        pickBankImage,
        addMobile,
        removeMobile,
        updateMobile,
        populateFromProperty,
        collectPayloadExtras
    };
})();
