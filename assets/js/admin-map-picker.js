// Kaghan Properties — Admin Multi-Society Interactive Vector Plot Picker (MapLibre GL)
// Allows Admin to switch between all Islamabad Society Site Maps (DHA Margalla Enclave,
// Bahria Enclave, Park View City, Margalla Orchards), search any plot/sector/street,
// click any vector plot polygon (or drag pin freely) to auto-fill exact plot specs & GPS,
// and publish live "For Sale" plot pins directly onto the public GIS map.

(function () {
    const MAPS_CATALOG_URL = '../assets/maps/maps.json';

    let catalog = [];
    let catalogLoaded = false;
    let map = null;
    let styleReady = false;
    let activeSlug = 'margalla-enclave';
    let basemapMode = 'satellite'; // Admin defaults to Satellite Hybrid so real ground + plots both show
    let overlayOpacity = 0.85;
    let bundleCache = new Map();

    let currentMeta = null;
    let currentPlots = [];
    let currentPlotBySid = new Map();
    let currentLandmarks = [];
    let selectedPlotRec = null;
    let pinMarker = null;
    let existingPinMarkers = [];
    let isFullscreen = false;

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    async function fetchJson(u) {
        const r = await fetch(u);
        if (!r.ok) throw new Error(`HTTP ${r.status} for ${u}`);
        return r.json();
    }

    async function ensureCatalog() {
        if (catalogLoaded) return catalog;
        try {
            const data = await fetchJson(MAPS_CATALOG_URL);
            catalog = Array.isArray(data.societies) ? data.societies : [];
        } catch (e) {
            console.warn('Could not load maps.json for Admin Map Picker:', e);
            catalog = [];
        }
        catalogLoaded = true;
        return catalog;
    }

    function unpackBundle(plotsRaw, luRaw, labelsRaw) {
        const [oLng, oLat, Q] = plotsRaw.q;
        const streets = plotsRaw.streets || [];
        const blocks = plotsRaw.blocks || [];
        const blockLabels = plotsRaw.blockLabels || blocks;

        const plots = [];
        const bySid = new Map();
        const plotFeats = [];
        const numFeats = [];

        for (let i = 0; i < (plotsRaw.plots || []).length; i++) {
            const row = plotsRaw.plots[i];
            const sid = row[0], n = row[1], sIdx = row[2], bIdx = row[3], k = row[4];
            const tCode = row[5], cat = row[6], sqyd = row[7], sqft = row[8];
            const sizeLabel = row[9], dimStr = row[10];
            const lng = oLng + row[11] / Q, lat = oLat + row[12] / Q;
            const rot = row[13] || 0;
            const qring = row[14];
            const ring = [];
            for (let j = 0; j < qring.length; j += 2) {
                ring.push([oLng + qring[j] / Q, oLat + qring[j + 1] / Q]);
            }
            if (ring.length >= 3) ring.push(ring[0]);

            const street = streets[sIdx] || '';
            const blockId = blocks[bIdx] || '';
            const blockLabel = blockLabels[bIdx] || blockId;
            const rec = {
                numId: i + 1, sid, n, street, blockId, blockLabel, k, tCode,
                category: cat, sqyd, sqft, sizeLabel, dimStr, lng, lat, rot, ring,
                searchKey: `${n} ${street} ${blockId} ${blockLabel} ${sizeLabel}`.toLowerCase()
            };
            plots.push(rec);
            bySid.set(sid, rec);
            plotFeats.push({
                type: 'Feature',
                id: i + 1,
                properties: { sid, n, k, b: blockId },
                geometry: { type: 'Polygon', coordinates: [ring] }
            });
            numFeats.push({
                type: 'Feature',
                id: i + 1,
                properties: { sid, n, k, r: rot },
                geometry: { type: 'Point', coordinates: [lng, lat] }
            });
        }

        const [luOLng, luOLat, luQ] = luRaw.q;
        const luFeats = [];
        for (const [u, qring] of (luRaw.features || [])) {
            const ring = [];
            for (let j = 0; j < qring.length; j += 2) {
                ring.push([luOLng + qring[j] / luQ, luOLat + qring[j + 1] / luQ]);
            }
            if (ring.length >= 3) {
                ring.push(ring[0]);
                luFeats.push({ type: 'Feature', properties: { u }, geometry: { type: 'Polygon', coordinates: [ring] } });
            }
        }

        const poiFeats = [];
        const landmarks = [];
        for (const l of (labelsRaw.labels || [])) {
            if (l.k === 'lu') {
                poiFeats.push({
                    type: 'Feature',
                    properties: { t: l.t, a: l.a || 0 },
                    geometry: { type: 'Point', coordinates: [l.x, l.y] }
                });
                landmarks.push({ t: l.t, lng: l.x, lat: l.y, searchKey: l.t.toLowerCase() });
            }
        }

        return {
            plots,
            bySid,
            landmarks,
            plotsGeoJSON: { type: 'FeatureCollection', features: plotFeats },
            numbersGeoJSON: { type: 'FeatureCollection', features: numFeats },
            landuseGeoJSON: { type: 'FeatureCollection', features: luFeats },
            poiGeoJSON: { type: 'FeatureCollection', features: poiFeats }
        };
    }

    async function loadSocietyData(slug) {
        if (bundleCache.has(slug)) return bundleCache.get(slug);
        const cfg = catalog.find(s => s.slug === slug);
        if (!cfg) return null;
        const base = `../${cfg.assetBase || ('assets/maps/' + slug)}`;
        const [meta, plotsRaw, luRaw, labelsRaw] = await Promise.all([
            fetchJson(`${base}/meta.json`),
            fetchJson(`${base}/plots-compact.json`),
            fetchJson(`${base}/landuse-compact.json`),
            fetchJson(`${base}/labels.json`)
        ]);
        const unpacked = unpackBundle(plotsRaw, luRaw, labelsRaw);
        const bundle = { cfg, meta, unpacked };
        bundleCache.set(slug, bundle);
        return bundle;
    }

    function parseSizeToFields(rec) {
        // Parse e.g. "10 Marla", "1 Kanal", "8 Marla", "4 Kanal" -> { val, unit }
        const sl = String(rec.sizeLabel || '');
        const m = sl.match(/(\d+(?:\.\d+)?)\s*(Kanal|Marla|Sq\.?\s*Yd|Sq\.?\s*Ft)/i);
        if (m) {
            const val = parseFloat(m[1]);
            const uRaw = m[2].toLowerCase();
            if (uRaw.startsWith('kanal')) return { val, unit: 'Kanal' };
            if (uRaw.startsWith('marla')) return { val, unit: 'Marla' };
            if (uRaw.includes('yd')) return { val, unit: 'Sq Yds' };
            if (uRaw.includes('ft')) return { val, unit: 'Sq Ft' };
        }
        if (rec.sqft && rec.sqft > 0) {
            const marlas = +(rec.sqft / 225).toFixed(1);
            if (marlas >= 20) return { val: +(marlas / 20).toFixed(1), unit: 'Kanal' };
            return { val: marlas, unit: 'Marla' };
        }
        return null;
    }

    function updatePinnedBanner() {
        const banner = document.getElementById('admin-pinned-plot-banner');
        const txt = document.getElementById('admin-pinned-plot-text');
        const link = document.getElementById('admin-pinned-preview-link');
        if (!banner || !txt) return;

        const latVal = parseFloat(document.getElementById('list-lat')?.value);
        const lngVal = parseFloat(document.getElementById('list-lng')?.value);
        const mapSlug = document.getElementById('list-map-slug')?.value || activeSlug;
        const plotSid = document.getElementById('list-plot-sid')?.value || '';
        const socName = (currentMeta && currentMeta.name) || (catalog.find(s => s.slug === mapSlug)?.name) || 'Custom Map';

        if (selectedPlotRec && plotSid) {
            banner.classList.remove('hidden');
            txt.innerHTML = `<strong class="text-emerald-900">Pinned Plot ${esc(selectedPlotRec.n)}</strong> · ${esc(selectedPlotRec.blockLabel || selectedPlotRec.blockId)} · ${esc(selectedPlotRec.sizeLabel)} (${esc(selectedPlotRec.dimStr)}) on <strong>${esc(socName)}</strong>`;
            if (link) {
                link.href = `../map.html?map=${encodeURIComponent(mapSlug)}&plot=${encodeURIComponent(plotSid)}`;
                link.classList.remove('hidden');
            }
        } else if (isFinite(latVal) && isFinite(lngVal)) {
            banner.classList.remove('hidden');
            const pNo = document.getElementById('list-plot-no')?.value.trim();
            txt.innerHTML = `<strong class="text-emerald-900">Custom Pin Set${pNo ? ` (Plot ${esc(pNo)})` : ''}</strong> · ${latVal.toFixed(5)}° N, ${lngVal.toFixed(5)}° E on <strong>${esc(socName)}</strong>`;
            if (link) {
                link.href = `../map.html?map=${encodeURIComponent(mapSlug)}&lat=${latVal.toFixed(6)}&lng=${lngVal.toFixed(6)}`;
                link.classList.remove('hidden');
            }
        } else {
            banner.classList.add('hidden');
        }
    }

    function syncFormFromPlot(rec, isZoneMode) {
        selectedPlotRec = isZoneMode ? null : rec;
        const setVal = (id, v) => { const el = document.getElementById(id); if (el && v != null) el.value = v; };

        setVal('list-map-slug', activeSlug);
        setVal('list-plot-sid', isZoneMode ? '' : rec.sid);
        setVal('list-lat', rec.lat.toFixed(6));
        setVal('list-lng', rec.lng.toFixed(6));
        setVal('list-plot-sector', rec.blockLabel || rec.blockId || '');
        if (currentMeta && currentMeta.name) {
            setVal('list-area', currentMeta.name);
        }
        const cityEl = document.getElementById('list-city');
        if (cityEl && !cityEl.value.trim()) cityEl.value = 'Islamabad';

        if (!isZoneMode) {
            setVal('list-plot-no', rec.n || '');
            setVal('list-plot-dim', rec.dimStr || '');
            setVal('list-plot-street', rec.street || '');

            const sz = parseSizeToFields(rec);
            if (sz) {
                setVal('list-size', sz.val);
                setVal('list-sizeunit', sz.unit);
            }

            // Auto-switch property type if commercial / residential
            if (window.AdminProfolioListing && window.AdminProfolioListing.setCategoryTab) {
                if (rec.tCode === 'C') {
                    window.AdminProfolioListing.setCategoryTab('Plots');
                    const lt = document.getElementById('list-type');
                    if (lt) lt.value = 'commercial_plot';
                } else if (rec.tCode === 'R') {
                    const lt = document.getElementById('list-type');
                    if (lt) lt.value = 'residential_plot';
                }
            }

            // Suggest crisp title if title box is empty
            const titleEl = document.getElementById('list-title');
            if (titleEl && !titleEl.value.trim()) {
                const socNm = (currentMeta && currentMeta.name) || 'Islamabad';
                const kindStr = rec.tCode === 'C' ? 'Commercial Plot' : 'Residential Plot';
                titleEl.value = `${rec.sizeLabel} ${kindStr} #${rec.n} — ${rec.blockLabel || rec.blockId}, ${socNm}`;
            }

            if (map && map.getLayer('admin-plots-selected')) {
                map.setFilter('admin-plots-selected', ['==', ['get', 'sid'], rec.sid]);
            }
        } else {
            if (map && map.getLayer('admin-plots-selected')) {
                map.setFilter('admin-plots-selected', ['==', ['get', 'sid'], '']);
            }
        }

        // Auto-match linked Firestore project dropdown if name matches society
        const projSel = document.getElementById('list-project');
        if (projSel && currentMeta && currentMeta.name) {
            const normSoc = currentMeta.name.toLowerCase();
            for (const opt of projSel.options) {
                if (opt.value && (opt.text.toLowerCase().includes(normSoc) || normSoc.includes(opt.text.toLowerCase()))) {
                    projSel.value = opt.value;
                    break;
                }
            }
        }

        placePin(rec.lng, rec.lat);
        updatePinnedBanner();
        if (window.AdminProfolioListing && window.AdminProfolioListing.recomputeScores) {
            window.AdminProfolioListing.recomputeScores();
        }
    }

    function placePin(lng, lat) {
        if (!map || !isFinite(lng) || !isFinite(lat)) return;
        if (!pinMarker) {
            const el = document.createElement('div');
            el.style.cssText = 'width:34px;height:34px;border-radius:50%;background:#059669;border:3px solid #fff;box-shadow:0 5px 16px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#fff;cursor:grab;';
            el.innerHTML = '<i class="fa-solid fa-location-dot" style="font-size:15px;"></i>';
            pinMarker = new maplibregl.Marker({ element: el, draggable: true })
                .setLngLat([lng, lat])
                .addTo(map);
            pinMarker.on('dragend', () => {
                const ll = pinMarker.getLngLat();
                selectedPlotRec = null;
                const sidEl = document.getElementById('list-plot-sid');
                if (sidEl) sidEl.value = '';
                if (map && map.getLayer('admin-plots-selected')) {
                    map.setFilter('admin-plots-selected', ['==', ['get', 'sid'], '']);
                }
                const latEl = document.getElementById('list-lat');
                const lngEl = document.getElementById('list-lng');
                if (latEl) latEl.value = ll.lat.toFixed(6);
                if (lngEl) lngEl.value = ll.lng.toFixed(6);
                updatePinnedBanner();
            });
        } else {
            pinMarker.setLngLat([lng, lat]);
        }
    }

    function renderExistingInventoryPins(listings) {
        for (const m of existingPinMarkers) m.remove();
        existingPinMarkers = [];
        if (!map || !Array.isArray(listings)) return;

        const bbox = currentMeta && currentMeta.bbox;
        for (const p of listings) {
            const lat = parseFloat(p.lat != null ? p.lat : (Array.isArray(p.coords) ? p.coords[0] : NaN));
            const lng = parseFloat(p.lng != null ? p.lng : (Array.isArray(p.coords) ? p.coords[1] : NaN));
            if (!isFinite(lat) || !isFinite(lng)) continue;
            if (bbox) {
                if (lng < bbox[0] - 0.01 || lng > bbox[2] + 0.01 || lat < bbox[1] - 0.01 || lat > bbox[3] + 0.01) continue;
            }
            const dot = document.createElement('div');
            dot.title = `${p.title || 'Listing'} (${p.plotNumber || 'Pinned'})`;
            dot.style.cssText = 'padding:2px 6px;border-radius:999px;background:#0f172a;color:#34d399;border:1.5px solid #fff;font-size:9px;font-weight:800;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);pointer-events:none;';
            dot.textContent = p.plotNumber ? `#${p.plotNumber}` : 'Listed';
            const mk = new maplibregl.Marker({ element: dot, anchor: 'bottom' }).setLngLat([lng, lat]).addTo(map);
            existingPinMarkers.push(mk);
        }
    }

    function applyVisuals() {
        if (!map || !styleReady) return;
        const isSat = basemapMode === 'satellite';
        if (map.getLayer('admin-base-sat')) map.setLayoutProperty('admin-base-sat', 'visibility', isSat ? 'visible' : 'none');
        if (map.getLayer('admin-base-str')) map.setLayoutProperty('admin-base-str', 'visibility', isSat ? 'none' : 'visible');
        const isZone = currentMeta && currentMeta.mode === 'vector-zones';
        if (map.getLayer('admin-plots-fill')) {
            map.setPaintProperty('admin-plots-fill', 'fill-opacity', (isZone ? 0.38 : 0.78) * overlayOpacity);
        }
        if (map.getLayer('admin-plots-outline')) {
            map.setPaintProperty('admin-plots-outline', 'line-opacity', Math.min(1, overlayOpacity * 1.05));
        }
        if (map.getLayer('admin-landuse-fill')) {
            map.setPaintProperty('admin-landuse-fill', 'fill-opacity', 0.65 * overlayOpacity);
        }
        if (map.getLayer('admin-plots-numbers')) {
            map.setLayoutProperty('admin-plots-numbers', 'visibility', isZone ? 'none' : 'visible');
        }

        const bSat = document.getElementById('admin-layer-sat');
        const bStr = document.getElementById('admin-layer-str');
        if (bSat && bStr) {
            bSat.className = isSat
                ? 'px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-bold text-[10px] cursor-pointer'
                : 'px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold text-[10px] cursor-pointer';
            bStr.className = !isSat
                ? 'px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-bold text-[10px] cursor-pointer'
                : 'px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold text-[10px] cursor-pointer';
        }
    }

    function ensureSourcesAndLayers() {
        if (!map || !styleReady || map.getSource('admin-plots')) return;
        const empty = { type: 'FeatureCollection', features: [] };
        map.addSource('admin-landuse', { type: 'geojson', data: empty, maxzoom: 15, buffer: 48, tolerance: 0.45 });
        map.addSource('admin-plots', { type: 'geojson', data: empty, maxzoom: 15, buffer: 48, tolerance: 0.45 });
        map.addSource('admin-plots-numbers', { type: 'geojson', data: empty, maxzoom: 15, buffer: 32 });
        map.addSource('admin-poi', { type: 'geojson', data: empty, maxzoom: 15, buffer: 48 });

        map.addLayer({
            id: 'admin-landuse-fill',
            type: 'fill',
            source: 'admin-landuse',
            paint: {
                'fill-color': ['match', ['get', 'u'], 'park', '#5DEF5D', 'water', '#5DEFEF', 'green', '#C0E799', 'civic', '#EF5D5D', 'education', '#EFEF5D', '#93E7B9'],
                'fill-opacity': 0.55
            }
        });
        map.addLayer({
            id: 'admin-plots-fill',
            type: 'fill',
            source: 'admin-plots',
            paint: {
                'fill-color': [
                    'match', ['get', 'k'],
                    '5M', '#DB878E', '8M', '#E2A384', '9M', '#E6B57E',
                    '10M', '#EFCA5D', '14M', '#FFE5A6', '1K', '#F7C0AD',
                    '2K', '#9CC8B0', 'COM', '#5DA5EF', 'APT', '#DFCFAD', '#CBD5E1'
                ],
                'fill-opacity': 0.72
            }
        });
        map.addLayer({
            id: 'admin-plots-outline',
            type: 'line',
            source: 'admin-plots',
            minzoom: 13.5,
            paint: {
                'line-color': '#FFFFFF',
                'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.45, 17, 1.1]
            }
        });
        map.addLayer({
            id: 'admin-plots-selected',
            type: 'line',
            source: 'admin-plots',
            filter: ['==', ['get', 'sid'], ''],
            paint: { 'line-color': '#059669', 'line-width': 3.6 }
        });
        map.addLayer({
            id: 'admin-poi-labels',
            type: 'symbol',
            source: 'admin-poi',
            minzoom: 13.2,
            layout: {
                'text-field': ['get', 't'],
                'text-font': ['Noto Sans Bold'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 9.5, 16.5, 12],
                'text-allow-overlap': false
            },
            paint: { 'text-color': '#FFFFFF', 'text-halo-color': 'rgba(15,23,42,0.88)', 'text-halo-width': 1.5 }
        });
        map.addLayer({
            id: 'admin-plots-numbers',
            type: 'symbol',
            source: 'admin-plots-numbers',
            minzoom: 15.2,
            layout: {
                'text-field': ['get', 'n'],
                'text-font': ['Noto Sans Bold'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 15.2, 8, 17.5, 11.5],
                'text-rotate': ['get', 'r'],
                'text-rotation-alignment': 'map',
                'text-allow-overlap': true
            },
            paint: { 'text-color': '#0F172A', 'text-halo-color': 'rgba(255,255,255,0.75)', 'text-halo-width': 0.9 }
        });

        map.on('mouseenter', 'admin-plots-fill', () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', 'admin-plots-fill', () => { map.getCanvas().style.cursor = ''; });

        map.on('click', (e) => {
            const feats = map.queryRenderedFeatures(e.point, { layers: ['admin-plots-fill'] });
            if (feats && feats.length) {
                const sid = feats[0].properties.sid;
                const rec = currentPlotBySid.get(sid);
                if (rec) {
                    const isZone = currentMeta && currentMeta.mode === 'vector-zones';
                    if (isZone) {
                        // Pin exact clicked point inside the block zone + auto-fill block & society!
                        syncFormFromPlot({ ...rec, lng: e.lngLat.lng, lat: e.lngLat.lat }, true);
                    } else {
                        syncFormFromPlot(rec, false);
                    }
                    return;
                }
            }
            // Free custom pin anywhere on Earth / Islamabad!
            selectedPlotRec = null;
            const sidEl = document.getElementById('list-plot-sid');
            if (sidEl) sidEl.value = '';
            const slugEl = document.getElementById('list-map-slug');
            if (slugEl) slugEl.value = activeSlug;
            if (map.getLayer('admin-plots-selected')) {
                map.setFilter('admin-plots-selected', ['==', ['get', 'sid'], '']);
            }
            const latEl = document.getElementById('list-lat');
            const lngEl = document.getElementById('list-lng');
            if (latEl) latEl.value = e.lngLat.lat.toFixed(6);
            if (lngEl) lngEl.value = e.lngLat.lng.toFixed(6);
            placePin(e.lngLat.lng, e.lngLat.lat);
            updatePinnedBanner();
        });
    }

    async function switchSociety(slug, opts = {}) {
        await ensureCatalog();
        const statusEl = document.getElementById('admin-map-status');
        const selEl = document.getElementById('admin-map-society-select');

        if (!slug || slug === 'custom') {
            activeSlug = 'custom';
            currentMeta = null;
            currentPlots = [];
            currentPlotBySid = new Map();
            currentLandmarks = [];
            if (selEl) selEl.value = 'custom';
            const slugInput = document.getElementById('list-map-slug');
            if (slugInput) slugInput.value = '';
            const empty = { type: 'FeatureCollection', features: [] };
            if (map && styleReady && map.getSource('admin-plots')) {
                map.getSource('admin-plots').setData(empty);
                map.getSource('admin-plots-numbers').setData(empty);
                map.getSource('admin-landuse').setData(empty);
                map.getSource('admin-poi').setData(empty);
            }
            if (statusEl) statusEl.textContent = 'Custom mode — click anywhere on Islamabad Satellite/Street map to drop pin';
            updatePinnedBanner();
            return;
        }

        const cfg = catalog.find(s => s.slug === slug);
        if (!cfg) return;
        activeSlug = slug;
        if (selEl) selEl.value = slug;
        const slugInput = document.getElementById('list-map-slug');
        if (slugInput) slugInput.value = slug;
        if (statusEl) statusEl.textContent = `Loading ${cfg.name} (${cfg.badge})…`;

        const bundle = await loadSocietyData(slug);
        if (!bundle) return;
        currentMeta = bundle.meta;
        currentPlots = bundle.unpacked.plots;
        currentPlotBySid = bundle.unpacked.bySid;
        currentLandmarks = bundle.unpacked.landmarks;

        if (map && styleReady) {
            ensureSourcesAndLayers();
            map.getSource('admin-plots').setData(bundle.unpacked.plotsGeoJSON);
            map.getSource('admin-plots-numbers').setData(bundle.unpacked.numbersGeoJSON);
            map.getSource('admin-landuse').setData(bundle.unpacked.landuseGeoJSON);
            map.getSource('admin-poi').setData(bundle.unpacked.poiGeoJSON);
            map.setFilter('admin-plots-selected', ['==', ['get', 'sid'], '']);
            applyVisuals();
            if (opts.fit !== false && bundle.meta.bbox) {
                const [w, s, ea, n] = bundle.meta.bbox;
                map.fitBounds([[w, s], [ea, n]], { padding: 28, duration: opts.instant ? 0 : 650 });
            }
            if (Array.isArray(opts.existingListings)) {
                renderExistingInventoryPins(opts.existingListings);
            }
        }

        const areaEl = document.getElementById('list-area');
        if (areaEl && (!areaEl.value.trim() || opts.syncArea)) {
            areaEl.value = bundle.meta.name;
        }
        const cityEl = document.getElementById('list-city');
        if (cityEl && !cityEl.value.trim()) cityEl.value = 'Islamabad';

        if (statusEl) {
            statusEl.textContent = bundle.meta.mode === 'vector-zones'
                ? `${bundle.meta.name} loaded · Click any block or exact spot on Satellite to drop your For Sale pin`
                : `${bundle.meta.name} loaded (${bundle.unpacked.plots.length.toLocaleString()} plots) · Search or click any plot polygon to auto-fill & pin`;
        }
        updatePinnedBanner();
    }

    function runPlotSearch(query) {
        const box = document.getElementById('admin-map-search-results');
        if (!box) return;
        const q = String(query || '').trim().toLowerCase();
        if (!q || !currentPlots.length) {
            box.classList.add('hidden');
            return;
        }

        const hits = [];
        // Slash notation "street/plot" e.g. "63/15"
        const sm = q.match(/^([a-z0-9-]+)\s*[/\\]\s*([a-z0-9-]+)$/i);
        if (sm) {
            const a = sm[1].toLowerCase(), b = sm[2].toLowerCase();
            for (const p of currentPlots) {
                if ((p.n.toLowerCase() === b && p.street.toLowerCase().includes(a)) ||
                    (p.n.toLowerCase() === a && p.street.toLowerCase().includes(b))) {
                    hits.push({ rec: p, label: `Plot ${p.n}`, sub: `${p.street} · ${p.blockLabel} · ${p.sizeLabel} (${p.dimStr})` });
                    if (hits.length >= 12) break;
                }
            }
        }

        if (hits.length < 12) {
            const tokens = q.split(/\s+/).filter(Boolean);
            const exact = [];
            const partial = [];
            for (const p of currentPlots) {
                if (p.n.toLowerCase() === q) exact.push(p);
                else if (tokens.every(t => p.searchKey.includes(t)) && partial.length < 18) partial.push(p);
            }
            const combined = exact.slice(0, 10).concat(partial.slice(0, 10));
            const seen = new Set(hits.map(h => h.rec.sid));
            for (const p of combined) {
                if (seen.has(p.sid)) continue;
                seen.add(p.sid);
                hits.push({
                    rec: p,
                    label: currentMeta && currentMeta.mode === 'vector-zones' ? p.blockLabel : `Plot ${p.n}`,
                    sub: `${p.street ? p.street + ' · ' : ''}${p.blockLabel} · ${p.sizeLabel}${p.dimStr ? ' (' + p.dimStr + ')' : ''}`
                });
                if (hits.length >= 14) break;
            }
        }

        if (!hits.length) {
            box.innerHTML = `<div class="p-3 text-[11px] text-slate-500">No plot matched "${esc(query)}" in ${esc(currentMeta ? currentMeta.name : 'active society')}.</div>`;
        } else {
            box.innerHTML = hits.map((h, i) => `
                <button type="button" data-am-hit="${i}" class="w-full text-left px-3 py-2 hover:bg-emerald-50 flex items-center justify-between gap-2 cursor-pointer border-b border-slate-100 last:border-0">
                    <div class="min-w-0">
                        <div class="font-bold text-slate-900 text-xs truncate">${esc(h.label)}</div>
                        <div class="text-[10.5px] text-slate-500 truncate">${esc(h.sub)}</div>
                    </div>
                    <span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold shrink-0">Pin Plot</span>
                </button>
            `).join('');
            box.querySelectorAll('[data-am-hit]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const hit = hits[Number(btn.getAttribute('data-am-hit'))];
                    box.classList.add('hidden');
                    if (!hit || !hit.rec) return;
                    const isZone = currentMeta && currentMeta.mode === 'vector-zones';
                    syncFormFromPlot(hit.rec, isZone);
                    if (map) {
                        map.flyTo({ center: [hit.rec.lng, hit.rec.lat], zoom: isZone ? 15.6 : 18.0, duration: 650 });
                    }
                });
            });
        }
        box.classList.remove('hidden');
    }

    function detectSlugForProp(prop, presetSlug) {
        if (presetSlug && catalog.some(s => s.slug === presetSlug)) return presetSlug;
        if (prop) {
            if (prop.mapSlug && catalog.some(s => s.slug === prop.mapSlug)) return prop.mapSlug;
            const lat = parseFloat(prop.lat != null ? prop.lat : (Array.isArray(prop.coords) ? prop.coords[0] : NaN));
            const lng = parseFloat(prop.lng != null ? prop.lng : (Array.isArray(prop.coords) ? prop.coords[1] : NaN));
            if (isFinite(lat) && isFinite(lng)) {
                const hit = catalog.find(s => Array.isArray(s.bbox) &&
                    lng >= s.bbox[0] - 0.005 && lng <= s.bbox[2] + 0.005 &&
                    lat >= s.bbox[1] - 0.005 && lat <= s.bbox[3] + 0.005);
                if (hit) return hit.slug;
            }
            const hay = `${prop.area || ''} ${prop.projectId || ''} ${prop.projectName || ''} ${prop.title || ''}`.toLowerCase();
            if (/bahria\s*enclave/.test(hay)) return 'bahria-enclave';
            if (/park\s*view/.test(hay)) return 'park-view-city';
            if (/margalla\s*orchard/.test(hay)) return 'margalla-orchards';
            if (/margalla\s*enclave/.test(hay)) return 'margalla-enclave';
        }
        return 'margalla-enclave';
    }

    async function initOrFocus(opts = {}) {
        const el = document.getElementById('admin-plot-picker-map');
        if (!el || typeof maplibregl === 'undefined') return;
        await ensureCatalog();

        // Populate society selector dropdown
        const selEl = document.getElementById('admin-map-society-select');
        if (selEl && selEl.options.length <= 1) {
            selEl.innerHTML = catalog.map(s =>
                `<option value="${esc(s.slug)}">${esc(s.name)} (${esc(s.badge)})</option>`
            ).join('') + `<option value="custom">Custom / Any Islamabad Location</option>`;
        }

        const prop = opts.prop || null;
        const targetSlug = detectSlugForProp(prop, opts.presetMapSlug);
        const initLat = parseFloat(opts.lat || (prop && (prop.lat || (prop.coords && prop.coords[0])))) || NaN;
        const initLng = parseFloat(opts.lng || (prop && (prop.lng || (prop.coords && prop.coords[1])))) || NaN;
        const targetCfg = catalog.find(s => s.slug === targetSlug) || catalog[0];

        if (!map) {
            map = new maplibregl.Map({
                container: el,
                center: (isFinite(initLng) && isFinite(initLat)) ? [initLng, initLat] : (targetCfg ? targetCfg.center : [73.1869, 33.6973]),
                zoom: (isFinite(initLng) && isFinite(initLat)) ? 17.2 : (targetCfg ? targetCfg.defaultZoom : 14.5),
                minZoom: 10.5,
                maxZoom: 20.5,
                pitchWithRotate: false,
                dragRotate: false,
                attributionControl: false,
                style: {
                    version: 8,
                    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
                    sources: {
                        'admin-base-sat': {
                            type: 'raster',
                            tiles: [
                                'https://mt0.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
                                'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
                                'https://mt2.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'
                            ],
                            tileSize: 256, maxzoom: 20
                        },
                        'admin-base-str': {
                            type: 'raster',
                            tiles: [
                                'https://mt0.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
                                'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
                                'https://mt2.google.com/vt/lyrs=m&x={x}&y={y}&z={z}'
                            ],
                            tileSize: 256, maxzoom: 20
                        }
                    },
                    layers: [
                        { id: 'bg', type: 'background', paint: { 'background-color': '#0f172a' } },
                        { id: 'admin-base-sat', type: 'raster', source: 'admin-base-sat' },
                        { id: 'admin-base-str', type: 'raster', source: 'admin-base-str', layout: { visibility: 'none' } }
                    ]
                }
            });

            map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

            await new Promise(resolve => {
                if (map.isStyleLoaded()) { styleReady = true; resolve(); return; }
                map.once('style.load', () => { styleReady = true; resolve(); });
            });
            ensureSourcesAndLayers();

            // Bind search & controls once
            const sInp = document.getElementById('admin-map-plot-search');
            if (sInp) {
                sInp.addEventListener('input', () => runPlotSearch(sInp.value));
                sInp.addEventListener('focus', () => { if (sInp.value.trim()) runPlotSearch(sInp.value); });
                sInp.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        const first = document.querySelector('#admin-map-search-results [data-am-hit="0"]');
                        if (first) first.click();
                    }
                });
            }
            document.addEventListener('click', (e) => {
                const box = document.getElementById('admin-map-search-results');
                if (box && !e.target.closest('#admin-map-plot-search') && !e.target.closest('#admin-map-search-results')) {
                    box.classList.add('hidden');
                }
            });
        }

        const hasCoords = isFinite(initLat) && isFinite(initLng);
        await switchSociety(targetSlug, {
            fit: !hasCoords,
            instant: true,
            syncArea: !!opts.presetMapSlug,
            existingListings: opts.existingListings || []
        });

        selectedPlotRec = null;
        if (prop && prop.plotSid && currentPlotBySid.has(prop.plotSid)) {
            const rec = currentPlotBySid.get(prop.plotSid);
            selectedPlotRec = rec;
            if (map.getLayer('admin-plots-selected')) {
                map.setFilter('admin-plots-selected', ['==', ['get', 'sid'], rec.sid]);
            }
            placePin(rec.lng, rec.lat);
            map.flyTo({ center: [rec.lng, rec.lat], zoom: 18.0, duration: 400 });
        } else if (hasCoords) {
            placePin(initLng, initLat);
            map.flyTo({ center: [initLng, initLat], zoom: 17.2, duration: 400 });
        } else if (pinMarker) {
            pinMarker.remove();
            pinMarker = null;
        }

        updatePinnedBanner();
        setTimeout(() => map && map.resize(), 180);
    }

    function setLayer(mode) {
        basemapMode = mode === 'streets' ? 'street' : 'satellite';
        applyVisuals();
    }

    function setOpacity(pct) {
        overlayOpacity = Math.max(0, Math.min(1, Number(pct) / 100));
        const lbl = document.getElementById('admin-map-opacity-val');
        if (lbl) lbl.textContent = `${Math.round(overlayOpacity * 100)}%`;
        applyVisuals();
    }

    function clearPlotLock() {
        selectedPlotRec = null;
        const sidEl = document.getElementById('list-plot-sid');
        if (sidEl) sidEl.value = '';
        if (map && map.getLayer('admin-plots-selected')) {
            map.setFilter('admin-plots-selected', ['==', ['get', 'sid'], '']);
        }
        updatePinnedBanner();
    }

    function toggleExpand() {
        const shell = document.getElementById('admin-plot-picker-shell');
        const wrap = document.getElementById('admin-plot-picker-wrap');
        const btn = document.getElementById('admin-map-expand-btn');
        if (!shell || !wrap) return;
        isFullscreen = !isFullscreen;
        shell.classList.toggle('fixed', isFullscreen);
        shell.classList.toggle('inset-3', isFullscreen);
        shell.classList.toggle('z-[9990]', isFullscreen);
        shell.classList.toggle('flex', isFullscreen);
        shell.classList.toggle('flex-col', isFullscreen);
        shell.classList.toggle('shadow-2xl', isFullscreen);
        wrap.classList.toggle('h-80', !isFullscreen);
        wrap.classList.toggle('flex-1', isFullscreen);
        wrap.classList.toggle('min-h-[420px]', isFullscreen);
        if (btn) btn.innerHTML = isFullscreen
            ? '<i class="fa-solid fa-compress mr-1"></i>Done Pinning'
            : '<i class="fa-solid fa-expand mr-1"></i>Full Map';
        setTimeout(() => map && map.resize(), 180);
    }

    function resize() {
        if (map) map.resize();
    }

    window.AdminMapPicker = {
        ensureCatalog,
        getCatalog: () => catalog,
        initOrFocus,
        switchSociety,
        setLayer,
        setOpacity,
        clearPlotLock,
        toggleExpand,
        resize,
        updatePinnedBanner
    };
})();
