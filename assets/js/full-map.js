// Kaghan Properties — Interactive Vector GIS Plot Map Engine (MapLibre GL JS)
// Renders 9,700+ clickable DHA Margalla Enclave plots, land-use zones, rotated labels,
// architectural plot blueprints with neighbors & north compass, 2014–2025 Esri Wayback
// satellite land history, live Firestore "For sale" listings sync, and GIS rulers.

(function () {
    const MAPS_CATALOG_URL = 'assets/maps/maps.json';
    const DEFAULT_CENTER = [73.18696, 33.69732];
    const DEFAULT_ZOOM = 14.5;
    const SAVED_STORAGE_KEY = 'kaghan_saved_plots_v1';

    const STREET_THUMB_FALLBACK = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="#eef2f6"/><path d="M0 52 L80 28 M24 0 L48 80 M0 18 L80 42" stroke="#ffffff" stroke-width="6"/><path d="M0 52 L80 28" stroke="#f59e0b" stroke-width="2.5"/><rect x="8" y="8" width="18" height="14" rx="2" fill="#bbf7d0"/><rect x="52" y="50" width="20" height="16" rx="2" fill="#fde68a"/></svg>');
    const SAT_THUMB_FALLBACK = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e3a2f"/><stop offset="0.55" stop-color="#365314"/><stop offset="1" stop-color="#4d3d2a"/></linearGradient></defs><rect width="80" height="80" fill="url(#g)"/><path d="M0 54 Q34 42 80 26" fill="none" stroke="#cbd5e1" stroke-width="2.6" stroke-opacity="0.75"/><path d="M26 0 L48 80" fill="none" stroke="#e2e8f0" stroke-width="1.8" stroke-opacity="0.6"/><circle cx="38" cy="40" r="10" fill="#15803d" fill-opacity="0.6"/></svg>');
    const STREET_THUMB = 'https://mt1.google.com/vt/lyrs=m&x=11522&y=6561&z=14';
    const SAT_THUMB = 'https://mt1.google.com/vt/lyrs=y&x=11522&y=6561&z=14';

    let map = null;
    let styleReady = false;
    let mapsCatalog = [];
    let activeSlug = 'margalla-enclave';
    let activeSocietyCfg = null;
    let activeAssetBase = 'assets/maps/margalla-enclave';
    let societyCache = new Map();

    let metaData = null;
    let waybackList = [];
    let streetsList = [];
    let blocksList = [];
    let blockLabels = [];

    let plotsList = [];              // Array of normalized plot objects
    let plotBySid = new Map();       // sid -> plot object
    let plotByNumId = new Map();     // numeric MapLibre feature id -> plot object
    let landmarksList = [];          // POI landmarks for search
    let dimShardCache = new Map();   // `${slug}:${first-hex}` -> Promise<object>

    let allListings = [];            // Firestore published listings
    let listingBySid = new Map();    // sid -> Firestore listing
    let unmatchedListings = [];      // Firestore listings outside polygons
    let priceMarkers = [];           // Active MapLibre HTML Markers
    let sitePhone = '';

    // UI State
    let selectedPlot = null;
    let hoveredNumId = null;
    let basemapMode = 'street';      // 'street' | 'satellite'
    let mapOpacity = 1.0;            // 0..1
    let waybackIdx = 13;             // 13 = 'Now' (Live Google Sat), 0..12 = historical Esri Wayback
    let saleMode = false;
    let activeBlock = 'all';
    let activeClassFilter = null;    // null or '5M'|'8M'|'10M'|'1K'|'COM'|'APT'
    let cadRasterOn = false;
    let historyOpen = false;
    let marlaSqFt = 225;
    let savedPlotSids = new Set();

    // Measurement Tool State
    let measureMode = 'none';        // 'none' | 'distance' | 'area'
    let measurePts = [];             // Array of [lng, lat]

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function toast(title, msg, kind = 'info') {
        if (window.KaghanSharedUI && window.KaghanSharedUI.toast) {
            window.KaghanSharedUI.toast(title, msg, kind);
        }
    }

    function formatShortPrice(val) {
        if (!val || isNaN(val)) return 'On Req.';
        if (window.KaghanSharedUI && window.KaghanSharedUI.formatShortPrice) {
            return window.KaghanSharedUI.formatShortPrice(val);
        }
        const n = Number(val);
        if (n >= 10000000) return `PKR ${(n / 10000000).toFixed(2).replace(/\.00$/, '')} Crore`;
        if (n >= 100000) return `PKR ${(n / 100000).toFixed(1).replace(/\.0$/, '')} Lac`;
        return `PKR ${n.toLocaleString('en-US')}`;
    }

    function formatFullPrice(val) {
        if (!val || isNaN(val)) return 'On Request';
        if (window.KaghanSharedUI && window.KaghanSharedUI.formatPrice) {
            return window.KaghanSharedUI.formatPrice(val);
        }
        return formatShortPrice(val);
    }

    function haversineMeters(lat1, lng1, lat2, lng2) {
        const R = 6371000;
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLng = (lng2 - lng1) * Math.PI / 180;
        const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
        return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    function latLngToTileFrac(lat, lng, z) {
        const n = Math.pow(2, z);
        const x = ((lng + 180) / 360) * n;
        const rad = (lat * Math.PI) / 180;
        const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
        return { x, y, tx: Math.floor(x), ty: Math.floor(y), fx: x - Math.floor(x), fy: y - Math.floor(y) };
    }

    function loadSavedPlots() {
        try {
            const raw = JSON.parse(localStorage.getItem(SAVED_STORAGE_KEY) || '[]');
            if (Array.isArray(raw)) savedPlotSids = new Set(raw);
        } catch (e) {}
        updateSavedBadge();
    }

    function persistSavedPlots() {
        try {
            localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(Array.from(savedPlotSids)));
        } catch (e) {}
        updateSavedBadge();
    }

    function updateSavedBadge() {
        const el = document.getElementById('saved-cnt');
        if (el) el.textContent = String(savedPlotSids.size);
    }

    function isValidIslamabadCoord(lng, lat) {
        return isFinite(lat) && isFinite(lng) && lat >= 33.45 && lat <= 33.90 && lng >= 72.80 && lng <= 73.50;
    }

    function getListingCoords(p) {
        if (!p) return null;
        const lat = p.lat != null && p.lat !== '' ? parseFloat(p.lat) : (Array.isArray(p.coords) ? parseFloat(p.coords[0]) : NaN);
        const lng = p.lng != null && p.lng !== '' ? parseFloat(p.lng) : (Array.isArray(p.coords) ? parseFloat(p.coords[1]) : NaN);
        if (!isValidIslamabadCoord(lng, lat)) return null;
        return [lng, lat];
    }

    function pointInRing(lng, lat, ring) {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const xi = ring[i][0], yi = ring[i][1];
            const xj = ring[j][0], yj = ring[j][1];
            const intersect = ((yi > lat) !== (yj > lat)) &&
                (lng < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi);
            if (intersect) inside = !inside;
        }
        return inside;
    }

    function getWhatsAppUrl(msg) {
        if (window.KaghanSharedUI && window.KaghanSharedUI.getWhatsAppHref) {
            return window.KaghanSharedUI.getWhatsAppHref(msg);
        }
        const digits = (sitePhone || '923005551234').replace(/\D/g, '');
        return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
    }

    function getTelUrl() {
        if (window.KaghanSharedUI && window.KaghanSharedUI.siteSettings && window.KaghanSharedUI.siteSettings.phone) {
            return `tel:${window.KaghanSharedUI.siteSettings.phone}`;
        }
        return `tel:${sitePhone || '+923005551234'}`;
    }

    // -------------------------------------------------------------------------
    // Unpack Compact Vector Files -> Native MapLibre GL GeoJSON
    // -------------------------------------------------------------------------
    function unpackCompactData(plotsRaw, luRaw, labelsRaw) {
        const [oLng, oLat, Q] = plotsRaw.q;
        const _streets = plotsRaw.streets || [];
        const _blocks = plotsRaw.blocks || [];
        const _blockLabels = plotsRaw.blockLabels || _blocks;

        const _plotsList = [];
        const _plotBySid = new Map();
        const _plotByNumId = new Map();
        const plotFeatures = [];
        const numberFeatures = [];

        const rawPlots = plotsRaw.plots || [];
        for (let i = 0; i < rawPlots.length; i++) {
            const row = rawPlots[i];
            const sid = row[0];
            const n = row[1];
            const sIdx = row[2];
            const bIdx = row[3];
            const k = row[4];
            const tCode = row[5];
            const cat = row[6];
            const sqyd = row[7];
            const sqft = row[8];
            const sizeLabel = row[9];
            const dimStr = row[10];
            const lng = oLng + row[11] / Q;
            const lat = oLat + row[12] / Q;
            const rot = row[13] || 0;
            const qring = row[14];

            const ring = [];
            for (let j = 0; j < qring.length; j += 2) {
                ring.push([oLng + qring[j] / Q, oLat + qring[j + 1] / Q]);
            }
            if (ring.length >= 3) ring.push(ring[0]);

            const numId = i + 1;
            const streetName = _streets[sIdx] || '';
            const blockId = _blocks[bIdx] || '';
            const blockLabel = _blockLabels[bIdx] || blockId;
            const typeLabel = tCode === 'C' ? 'Commercial' : (tCode === 'A' ? 'Apartments' : 'Residential');

            const rec = {
                numId, sid, n, sIdx, street: streetName, bIdx, blockId, blockLabel,
                k, type: typeLabel, category: cat, sqyd, sqft, sizeLabel, dimStr,
                lng, lat, rot, ring,
                searchKey: `${n} ${streetName} ${blockId} ${blockLabel} ${sizeLabel}`.toLowerCase()
            };
            _plotsList.push(rec);
            _plotBySid.set(sid, rec);
            _plotByNumId.set(numId, rec);

            plotFeatures.push({
                type: 'Feature',
                id: numId,
                properties: { sid, n, k, b: blockId },
                geometry: { type: 'Polygon', coordinates: [ring] }
            });

            numberFeatures.push({
                type: 'Feature',
                id: numId,
                properties: { sid, n, k, b: blockId, r: rot },
                geometry: { type: 'Point', coordinates: [lng, lat] }
            });
        }

        // Unpack land-use polygons
        const [luOLng, luOLat, luQ] = luRaw.q;
        const luFeatures = [];
        for (const [uType, qring] of (luRaw.features || [])) {
            const ring = [];
            for (let j = 0; j < qring.length; j += 2) {
                ring.push([luOLng + qring[j] / luQ, luOLat + qring[j + 1] / luQ]);
            }
            if (ring.length >= 3) {
                ring.push(ring[0]);
                luFeatures.push({
                    type: 'Feature',
                    properties: { u: uType },
                    geometry: { type: 'Polygon', coordinates: [ring] }
                });
            }
        }

        const canvasFeatures = [];
        for (const qring of (luRaw.canvas || [])) {
            const ring = [];
            for (let j = 0; j < qring.length; j += 2) {
                ring.push([luOLng + qring[j] / luQ, luOLat + qring[j + 1] / luQ]);
            }
            if (ring.length >= 3) {
                ring.push(ring[0]);
                canvasFeatures.push({
                    type: 'Feature',
                    properties: {},
                    geometry: { type: 'Polygon', coordinates: [ring] }
                });
            }
        }

        // Unpack labels
        const streetLabelFeatures = [];
        const poiLabelFeatures = [];
        const _landmarksList = [];
        for (const l of (labelsRaw.labels || [])) {
            const feat = {
                type: 'Feature',
                properties: { t: l.t, k: l.k, u: l.u || '', a: l.a || 0, z: l.z || 15.0 },
                geometry: { type: 'Point', coordinates: [l.x, l.y] }
            };
            if (l.k === 'lu') {
                poiLabelFeatures.push(feat);
                _landmarksList.push({
                    t: l.t.replace(/\n/g, ' '),
                    u: l.u || 'Landmark',
                    lng: l.x,
                    lat: l.y,
                    searchKey: l.t.replace(/\n/g, ' ').toLowerCase()
                });
            } else {
                streetLabelFeatures.push(feat);
            }
        }

        return {
            streetsList: _streets,
            blocksList: _blocks,
            blockLabels: _blockLabels,
            plotsList: _plotsList,
            plotBySid: _plotBySid,
            plotByNumId: _plotByNumId,
            landmarksList: _landmarksList,
            plotsGeoJSON: { type: 'FeatureCollection', features: plotFeatures },
            numbersGeoJSON: { type: 'FeatureCollection', features: numberFeatures },
            landuseGeoJSON: { type: 'FeatureCollection', features: luFeatures },
            canvasGeoJSON: { type: 'FeatureCollection', features: canvasFeatures },
            streetLabelsGeoJSON: { type: 'FeatureCollection', features: streetLabelFeatures },
            poiLabelsGeoJSON: { type: 'FeatureCollection', features: poiLabelFeatures }
        };
    }

    // -------------------------------------------------------------------------
    // Dynamic Paint Expressions (Opacity, For-Sale Mode, Map-Key Highlighting)
    // -------------------------------------------------------------------------
    function applyMapVisualState() {
        if (!map || !styleReady) return;

        const isSat = basemapMode === 'satellite';
        const showWayback = isSat && waybackIdx < waybackList.length;

        if (map.getLayer('base-street')) {
            map.setLayoutProperty('base-street', 'visibility', isSat ? 'none' : 'visible');
        }
        if (map.getLayer('base-satellite')) {
            map.setLayoutProperty('base-satellite', 'visibility', (isSat && !showWayback) ? 'visible' : 'none');
        }
        if (map.getLayer('base-wayback')) {
            map.setLayoutProperty('base-wayback', 'visibility', showWayback ? 'visible' : 'none');
        }
        if (map.getLayer('cad-raster-16k')) {
            map.setLayoutProperty('cad-raster-16k', 'visibility', cadRasterOn ? 'visible' : 'none');
            map.setPaintProperty('cad-raster-16k', 'raster-opacity', Math.max(0.15, mapOpacity));
        }

        // Subtle society canvas in Street mode so real surrounding/underlying roads remain clear; hidden in Satellite mode
        if (map.getLayer('society-canvas')) {
            map.setLayoutProperty('society-canvas', 'visibility', isSat ? 'none' : 'visible');
            map.setPaintProperty('society-canvas', 'fill-opacity', Math.min(0.68, mapOpacity * 0.68));
        }

        // Land-use fill opacity
        if (map.getLayer('landuse-fill')) {
            const luAlpha = (saleMode ? 0.52 : 0.88) * mapOpacity;
            map.setPaintProperty('landuse-fill', 'fill-opacity', luAlpha);
        }
        if (map.getLayer('landuse-outline')) {
            map.setPaintProperty('landuse-outline', 'line-opacity', 0.75 * mapOpacity);
        }

        // Plots fill color & opacity (supports all society plot sizes + zone mode translucency)
        if (map.getLayer('plots-fill')) {
            const isZoneMode = metaData && metaData.mode === 'vector-zones';
            const baseColorExpr = [
                'match', ['get', 'k'],
                '5M', '#DB878E',
                '8M', '#E2A384',
                '9M', '#E6B57E',
                '10M', '#EFCA5D',
                '14M', '#FFE5A6',
                '1K', '#F7C0AD',
                '2K', '#9CC8B0',
                'COM', '#5DA5EF',
                'APT', '#DFCFAD',
                '#CBD5E1'
            ];

            const colorExpr = saleMode
                ? ['case', ['boolean', ['feature-state', 'forSale'], false], '#0B7A52', baseColorExpr]
                : baseColorExpr;

            const stdAlpha = isZoneMode ? (isSat ? 0.36 : 0.44) : (isSat ? 0.84 : 0.92);
            let opacityExpr;
            if (saleMode) {
                opacityExpr = [
                    'case',
                    ['boolean', ['feature-state', 'forSale'], false], 0.96 * mapOpacity,
                    ['boolean', ['feature-state', 'hover'], false], 0.55 * mapOpacity,
                    (isZoneMode ? 0.16 : 0.22) * mapOpacity
                ];
            } else if (activeClassFilter) {
                opacityExpr = [
                    'case',
                    ['==', ['get', 'k'], activeClassFilter], (isZoneMode ? 0.65 : 0.96) * mapOpacity,
                    ['boolean', ['feature-state', 'hover'], false], 0.52 * mapOpacity,
                    0.16 * mapOpacity
                ];
            } else {
                opacityExpr = [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false], Math.min(1, (isZoneMode ? 0.62 : 0.98) * mapOpacity + 0.08),
                    stdAlpha * mapOpacity
                ];
            }

            map.setPaintProperty('plots-fill', 'fill-color', colorExpr);
            map.setPaintProperty('plots-fill', 'fill-opacity', opacityExpr);
        }

        if (map.getLayer('plots-outline')) {
            map.setPaintProperty('plots-outline', 'line-opacity', Math.min(1, mapOpacity * 0.95));
        }

        if (map.getLayer('plots-numbers')) {
            const numColor = saleMode
                ? ['case', ['boolean', ['feature-state', 'forSale'], false], '#FFFFFF', '#475569']
                : '#1E293B';
            map.setPaintProperty('plots-numbers', 'text-color', numColor);
            map.setPaintProperty('plots-numbers', 'text-opacity', mapOpacity < 0.12 ? 0 : Math.min(1, mapOpacity * 1.1));
        }

        if (map.getLayer('labels-streets')) {
            map.setPaintProperty('labels-streets', 'text-color', isSat ? '#FFFFFF' : '#334155');
            map.setPaintProperty('labels-streets', 'text-halo-color', isSat ? 'rgba(15,23,42,0.88)' : 'rgba(255,255,255,0.95)');
            map.setPaintProperty('labels-streets', 'text-opacity', mapOpacity < 0.08 ? 0.35 : 1);
        }

        if (map.getLayer('labels-landuse')) {
            map.setPaintProperty('labels-landuse', 'text-opacity', mapOpacity < 0.1 ? 0.25 : 1);
        }

        // Update basemap switcher thumbnail & label
        const thumb = document.getElementById('kp-basemap-thumb');
        const lbl = document.getElementById('kp-basemap-label');
        const btn = document.getElementById('kp-basemap-toggle');
        if (thumb && lbl && btn) {
            if (isSat) {
                thumb.onerror = () => { thumb.onerror = null; thumb.src = STREET_THUMB_FALLBACK; };
                thumb.src = STREET_THUMB;
                lbl.textContent = 'Street';
                btn.setAttribute('aria-label', 'Show street map');
            } else {
                thumb.onerror = () => { thumb.onerror = null; thumb.src = SAT_THUMB_FALLBACK; };
                thumb.src = SAT_THUMB;
                lbl.textContent = 'Satellite';
                btn.setAttribute('aria-label', 'Show satellite');
            }
        }

        // Show price pills whenever For sale is active OR at zoomed-in view
        updatePriceMarkerVisibility();
    }

    function setWaybackIndex(idx) {
        const clamped = Math.max(0, Math.min(waybackList.length, idx));
        waybackIdx = clamped;

        const sl = document.getElementById('sl-year');
        const valEl = document.getElementById('sl-year-val');
        const histLbl = document.getElementById('pc-history-active-lbl');
        if (sl) sl.value = String(clamped);

        if (clamped >= waybackList.length) {
            if (valEl) valEl.textContent = 'Now';
            if (histLbl) histLbl.textContent = 'Now (Live)';
            applyMapVisualState();
            highlightHistoryThumb(-1);
            return;
        }

        const rel = waybackList[clamped];
        if (valEl) valEl.textContent = rel.lbl;
        if (histLbl) histLbl.textContent = rel.lbl;
        basemapMode = 'satellite';

        const wbUrl = `https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${rel.id}/{z}/{y}/{x}`;
        if (map && styleReady) {
            const beforeId = map.getLayer('society-canvas') ? 'society-canvas' : undefined;
            if (map.getLayer('base-wayback')) map.removeLayer('base-wayback');
            if (map.getSource('base-wayback')) map.removeSource('base-wayback');
            map.addSource('base-wayback', {
                type: 'raster',
                tiles: [wbUrl],
                tileSize: 256,
                maxzoom: 19,
                attribution: 'Esri Wayback'
            });
            map.addLayer({
                id: 'base-wayback',
                type: 'raster',
                source: 'base-wayback'
            }, beforeId);
        }
        applyMapVisualState();
        highlightHistoryThumb(clamped);
    }

    // -------------------------------------------------------------------------
    // Firestore Live Listings Sync & Clustered Price Pins
    // -------------------------------------------------------------------------
    function listingMatchesActiveSociety(p) {
        if (!p) return false;
        const pMapSlug = String(p.mapSlug || '').toLowerCase().trim();
        if (pMapSlug) return pMapSlug === activeSlug;
        const text = `${p.area || ''} ${p.projectName || ''} ${p.projectId || ''} ${p.societyId || ''} ${p.title || ''}`.toLowerCase();
        if (activeSlug === 'margalla-enclave' && /margalla\s*enclave/.test(text)) return true;
        if (activeSlug === 'bahria-enclave' && /bahria\s*enclave/.test(text)) return true;
        if (activeSlug === 'park-view-city' && /park\s*view/.test(text)) return true;
        if (activeSlug === 'margalla-orchards' && /margalla\s*orchard/.test(text)) return true;
        return false;
    }

    function syncFirestoreListings() {
        listingBySid.clear();
        unmatchedListings = [];
        const isZoneMode = metaData && metaData.mode === 'vector-zones';
        const bbox = (metaData && metaData.bbox) || [73.15, 33.64, 73.28, 33.74];

        if (map && styleReady && map.getSource('plots')) {
            try { map.removeFeatureState({ source: 'plots' }); } catch (e) {}
            try { map.removeFeatureState({ source: 'plots-numbers' }); } catch (e) {}
        }

        for (const p of allListings) {
            const coords = getListingCoords(p);
            const rawNum = String(p.plotNumber || '').replace(/^plot\s*#?/i, '').trim().toLowerCase();
            let matched = null;

            // 1. Exact Admin-Pinned plotSid match (100% deterministic!)
            if (p.plotSid && (!p.mapSlug || p.mapSlug === activeSlug) && plotBySid.has(p.plotSid)) {
                matched = plotBySid.get(p.plotSid);
            }

            // 2. Exact containment by GPS coords (for plot-level societies)
            if (!matched && coords && !isZoneMode) {
                const [lng, lat] = coords;
                let bestDist = 42;
                for (const rec of plotsList) {
                    if (Math.abs(rec.lng - lng) > 0.0012 || Math.abs(rec.lat - lat) > 0.0012) continue;
                    if (pointInRing(lng, lat, rec.ring)) {
                        matched = rec;
                        break;
                    }
                    const d = haversineMeters(lat, lng, rec.lat, rec.lng);
                    if (d < bestDist) {
                        bestDist = d;
                        matched = rec;
                    }
                }
            }

            // 3. Fallback: exact plotNumber match ONLY if listing belongs to active society
            if (!matched && rawNum && !isZoneMode && listingMatchesActiveSociety(p)) {
                const secHint = String(p.plotSector || p.sector || '').toLowerCase();
                const stHint = String(p.plotStreet || '').toLowerCase();
                const cands = plotsList.filter(r => r.n.toLowerCase() === rawNum);
                if (cands.length === 1) {
                    matched = cands[0];
                } else if (cands.length > 1) {
                    matched = cands.find(r =>
                        (stHint && r.street.toLowerCase().includes(stHint)) ||
                        (secHint && (r.blockId.toLowerCase().includes(secHint) || r.blockLabel.toLowerCase().includes(secHint)))
                    ) || cands[0];
                }
            }

            if (matched && !isZoneMode) {
                listingBySid.set(matched.sid, p);
                if (map && styleReady && map.getSource('plots')) {
                    map.setFeatureState({ source: 'plots', id: matched.numId }, { forSale: true });
                    map.setFeatureState({ source: 'plots-numbers', id: matched.numId }, { forSale: true });
                }
            } else if (coords) {
                const [ulng, ulat] = coords;
                const pad = 0.008;
                const inBbox = ulng >= (bbox[0] - pad) && ulng <= (bbox[2] + pad) && ulat >= (bbox[1] - pad) && ulat <= (bbox[3] + pad);
                if (inBbox || listingMatchesActiveSociety(p)) {
                    unmatchedListings.push({ prop: p, lng: ulng, lat: ulat });
                }
            }
        }

        const totalForSale = listingBySid.size + unmatchedListings.length;
        const cntEl = document.getElementById('fm-forsale-count');
        if (cntEl) cntEl.textContent = String(totalForSale);
        buildMapKeyLegend();
        rebuildPriceMarkers();
        applyMapVisualState();
    }

    function rebuildPriceMarkers() {
        for (const item of priceMarkers) item.marker.remove();
        priceMarkers = [];
        if (!map) return;

        // Collect all for-sale points
        const items = [];
        listingBySid.forEach((prop, sid) => {
            const rec = plotBySid.get(sid);
            if (rec) items.push({ lng: rec.lng, lat: rec.lat, prop, plot: rec });
        });
        for (const u of unmatchedListings) {
            items.push({ lng: u.lng, lat: u.lat, prop: u.prop, plot: null });
        }

        // Light proximity clustering (~22m) so adjacent price pills show "+1" cleanly
        const used = new Set();
        for (let i = 0; i < items.length; i++) {
            if (used.has(i)) continue;
            used.add(i);
            const group = [items[i]];
            for (let j = i + 1; j < items.length; j++) {
                if (used.has(j)) continue;
                if (haversineMeters(items[i].lat, items[i].lng, items[j].lat, items[j].lng) < 22) {
                    used.add(j);
                    group.push(items[j]);
                }
            }

            const primary = group[0];
            const el = document.createElement('button');
            el.type = 'button';
            el.className = 'kp-price-pin';
            const priceText = formatShortPrice(primary.prop.price);
            el.innerHTML = group.length > 1
                ? `<span>${esc(priceText)}</span><span class="kp-price-pin-cluster">+${group.length - 1}</span>`
                : `<span>${esc(priceText)}</span>`;
            el.setAttribute('aria-label', `For sale, ${priceText}`);

            el.addEventListener('click', (ev) => {
                ev.stopPropagation();
                if (primary.plot) {
                    selectPlot(primary.plot, { fly: true, minZoom: 17.2 });
                } else {
                    openStandaloneListingCard(primary.prop, primary.lng, primary.lat);
                }
            });

            const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
                .setLngLat([primary.lng, primary.lat])
                .addTo(map);
            priceMarkers.push({ marker, el, plot: primary.plot, prop: primary.prop });
        }
        updatePriceMarkerVisibility();
    }

    function updatePriceMarkerVisibility() {
        const z = map ? map.getZoom() : 14;
        const show = saleMode || z >= 15.2;
        for (const pm of priceMarkers) {
            pm.el.style.display = show ? 'inline-flex' : 'none';
            const isSel = selectedPlot && pm.plot && pm.plot.sid === selectedPlot.sid;
            pm.el.classList.toggle('is-active', !!isSel);
        }
    }

    function toggleSaleMode(forceState) {
        saleMode = typeof forceState === 'boolean' ? forceState : !saleMode;
        const btn = document.getElementById('fm-forsale-toggle');
        const icon = document.getElementById('fm-forsale-icon');
        const cnt = document.getElementById('fm-forsale-count');
        if (btn) {
            btn.setAttribute('aria-pressed', String(saleMode));
            if (saleMode) {
                btn.className = 'h-9 md:h-12 px-3.5 rounded-xl md:rounded-2xl bg-[#0B7A52] hover:bg-[#085F40] border border-[#0B7A52] kp-shadow-float flex items-center gap-2 text-[13px] font-extrabold text-white cursor-pointer transition-all shrink-0';
                if (icon) icon.className = 'fa-solid fa-check text-white text-xs';
                if (cnt) cnt.className = 'min-w-[22px] h-[22px] px-1.5 rounded-full bg-white text-[#0B7A52] text-[11px] font-extrabold inline-flex items-center justify-center font-mono-num';
            } else {
                btn.className = 'h-9 md:h-12 px-3.5 rounded-xl md:rounded-2xl bg-white hover:bg-emerald-50 border border-slate-200 kp-shadow-float flex items-center gap-2 text-[13px] font-extrabold text-slate-900 cursor-pointer transition-all shrink-0';
                if (icon) icon.className = 'fa-solid fa-tag text-[#0B7A52] text-xs';
                if (cnt) cnt.className = 'min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#0B7A52] text-white text-[11px] font-extrabold inline-flex items-center justify-center font-mono-num';
            }
        }

        // Sync URL param
        try {
            const u = new URL(window.location.href);
            if (saleMode) u.searchParams.set('sale', '1');
            else u.searchParams.delete('sale');
            window.history.replaceState({}, '', u.toString());
        } catch (e) {}

        applyMapVisualState();

        // Fit map cleanly onto for-sale plots if turned on
        if (saleMode && priceMarkers.length && map) {
            const bounds = new maplibregl.LngLatBounds();
            priceMarkers.forEach(pm => bounds.extend(pm.marker.getLngLat()));
            if (priceMarkers.length === 1) {
                map.flyTo({ center: priceMarkers[0].marker.getLngLat(), zoom: 16.8, duration: 700 });
            } else {
                map.fitBounds(bounds, {
                    padding: { top: 90, right: 80, bottom: 90, left: window.innerWidth >= 768 ? 390 : 50 },
                    maxZoom: 16.8,
                    duration: 700
                });
            }
        } else if (saleMode && !priceMarkers.length) {
            toast('No Active Listed Plots Yet', 'Add plots with coordinates in Admin Panel to highlight live inventory here.', 'info');
        }
    }

    // -------------------------------------------------------------------------
    // Plot Selection & Inspector Card Rendering
    // -------------------------------------------------------------------------
    function getCameraTarget(rec, targetZ) {
        if (window.innerWidth < 768) {
            // Shift center slightly south so selected plot sits cleanly in the upper visible half above the bottom sheet
            // Avoids MapLibre GL asymmetric mobile padding tile-culling quirks
            const latShift = 0.00048 * Math.pow(2, 17.4 - targetZ);
            return { center: [rec.lng, rec.lat - latShift], padding: { top: 0, right: 0, bottom: 0, left: 0 } };
        }
        return { center: [rec.lng, rec.lat], padding: { top: 80, right: 70, bottom: 60, left: 390 } };
    }

    function selectPlot(rec, opts = {}) {
        if (!rec) return;
        selectedPlot = rec;

        // Highlight selected plot polygon on dedicated 1-feature source (zero 15K-plot re-scan!)
        if (map && map.getSource('selected-plot')) {
            const feat = rec.ring && rec.ring.length >= 4
                ? [{ type: 'Feature', properties: { sid: rec.sid }, geometry: { type: 'Polygon', coordinates: [rec.ring] } }]
                : [];
            map.getSource('selected-plot').setData({ type: 'FeatureCollection', features: feat });
        }

        // Fly smoothly if requested
        if ((opts.fly || opts.instant) && map) {
            const targetZ = Math.max(map.getZoom(), opts.minZoom || 17.0);
            const cam = getCameraTarget(rec, targetZ);
            map.flyTo({
                center: cam.center,
                zoom: targetZ,
                padding: cam.padding,
                duration: opts.instant ? 450 : 650,
                essential: true
            });
        }

        // Populate Plot Card
        const card = document.getElementById('kp-plot-card');
        card.classList.remove('hidden');
        document.body.classList.add('kp-plot-open');

        const listing = listingBySid.get(rec.sid) || null;
        const isZoneMode = metaData && metaData.mode === 'vector-zones' && !listing;
        const socName = (metaData && metaData.name) || 'Kaghan Properties';
        document.getElementById('pc-title').textContent = isZoneMode
            ? (rec.blockLabel || rec.n)
            : (/^C\d/i.test(rec.n) ? `Plot ${rec.n}` : `Plot No. ${rec.n}`);

        const dimsBtn = document.getElementById('pc-dims-btn');
        if (dimsBtn) {
            const hasDims = activeSocietyCfg ? activeSocietyCfg.hasDims !== false : true;
            dimsBtn.classList.toggle('hidden', isZoneMode || !hasDims);
        }

        const priceBadge = document.getElementById('pc-price-badge');
        if (listing && listing.price) {
            priceBadge.textContent = formatShortPrice(listing.price);
            priceBadge.classList.remove('hidden');
        } else {
            priceBadge.classList.add('hidden');
        }

        document.getElementById('pc-street').textContent = rec.street || 'Internal Street';
        document.getElementById('pc-street').title = rec.street || '';
        document.getElementById('pc-block').textContent = rec.blockLabel || rec.blockId;
        document.getElementById('pc-size').textContent = rec.sizeLabel;
        document.getElementById('pc-area').textContent = `${rec.sqyd.toLocaleString('en-US')} sq yd`;
        document.getElementById('pc-dims').textContent = rec.dimStr;
        document.getElementById('pc-type').textContent = rec.type;
        document.getElementById('pc-category').textContent = rec.category || 'General';
        const coordsCardEl = document.getElementById('pc-coords');
        if (coordsCardEl) coordsCardEl.textContent = `${rec.lat.toFixed(6)}, ${rec.lng.toFixed(6)}`;
        document.getElementById('pc-dims-sub').textContent = `${rec.dimStr.replace(/\s*ft$/, '').replace(/(\d+(?:\.\d+)?)/g, '$1′')} · ${rec.sqyd.toLocaleString('en-US')} sq yd`;

        // Sale vs Non-sale conversion row
        const saleRow = document.getElementById('pc-sale-actions');
        const inqRow = document.getElementById('pc-inquire-row');
        const shareUrl = buildPlotShareUrl(rec.sid);

        if (listing) {
            saleRow.classList.remove('hidden');
            inqRow.classList.add('hidden');
            document.getElementById('pc-view-details').href = `property.html?slug=${encodeURIComponent(listing.slug || listing.id)}`;
            document.getElementById('pc-call-btn').href = getTelUrl();
            const waText = `Hi, I am interested in Plot No. ${rec.n} (${rec.street}, ${rec.blockLabel}, ${rec.sizeLabel}) listed at ${formatShortPrice(listing.price)} on Kaghan Properties Map: ${shareUrl}`;
            document.getElementById('pc-wa-btn').href = getWhatsAppUrl(waText);
        } else {
            saleRow.classList.add('hidden');
            inqRow.classList.remove('hidden');
            const waText = `Hi, I am inspecting Plot No. ${rec.n} (${rec.street}, ${rec.blockLabel}, ${rec.sizeLabel}, ${rec.dimStr}) on Kaghan Properties Map: ${shareUrl}. Please share availability & market rate.`;
            document.getElementById('pc-inquire-wa').href = getWhatsAppUrl(waText);
        }

        // Google Maps Directions link
        document.getElementById('pc-dir-btn').href = `https://www.google.com/maps/dir/?api=1&destination=${rec.lat.toFixed(6)},${rec.lng.toFixed(6)}`;

        // Save/bookmark button state
        updateSaveIconState(rec.sid);

        // Render mini thumbnail & land history strip for this exact plot
        renderLandHistoryForPlot(rec);

        // Pre-warm this plot's Blueprint Dimension shard in background for 0ms modal open
        if (rec.sid && (!activeSocietyCfg || activeSocietyCfg.hasDims !== false)) {
            loadBlueprintData(rec.sid).catch(() => {});
        }

        // If dimensions modal is already open, refresh it cleanly
        const dm = document.getElementById('kp-dims-modal');
        if (dm && !dm.classList.contains('hidden')) {
            openDimensionsModal(rec);
        }

        // Sync URL (?map=<slug>&plot=<sid>) & Page Title
        try {
            const u = new URL(window.location.href);
            u.searchParams.set('map', activeSlug);
            u.searchParams.set('plot', rec.sid);
            u.searchParams.delete('lat');
            u.searchParams.delete('lng');
            window.history.replaceState({}, '', u.toString());
            document.title = isZoneMode
                ? `${rec.blockLabel || rec.n} — ${socName} | Kaghan Properties Map`
                : `Plot No. ${rec.n}, ${rec.street}, ${rec.blockLabel} — ${socName} | Kaghan Properties Map`;
        } catch (e) {}

        updatePriceMarkerVisibility();
    }

    function openStandaloneListingCard(prop, lng, lat) {
        const fakeRec = {
            sid: String(prop.slug || prop.id || 'listing'),
            n: String(prop.plotNumber || prop.title || 'Listed').replace(/^plot\s*#?/i, ''),
            street: prop.plotStreet || prop.area || 'Islamabad',
            blockId: prop.plotSector || prop.sector || prop.projectName || 'Listing',
            blockLabel: prop.plotSector || prop.sector || prop.projectName || 'Listing',
            k: '10M',
            type: prop.propertyType || 'Residential',
            category: prop.urgency || 'Verified Listing',
            sqyd: Math.round(((window.KaghanSharedUI && window.KaghanSharedUI.getListingSqFt(prop)) || 2250) / 9),
            sqft: (window.KaghanSharedUI && window.KaghanSharedUI.getListingSqFt(prop)) || 2250,
            sizeLabel: prop.size ? `${prop.size} ${prop.sizeUnit || ''}`.trim() : '10 Marla',
            dimStr: prop.plotDimensions || '35 × 65 ft',
            lng,
            lat,
            ring: [[lng - 0.00008, lat - 0.0001], [lng + 0.00008, lat - 0.0001], [lng + 0.00008, lat + 0.0001], [lng - 0.00008, lat + 0.0001], [lng - 0.00008, lat - 0.0001]]
        };
        listingBySid.set(fakeRec.sid, prop);
        selectPlot(fakeRec, { fly: true, minZoom: 16.5 });
    }

    function closePlotCard() {
        selectedPlot = null;
        document.getElementById('kp-plot-card').classList.add('hidden');
        document.getElementById('kp-dims-modal').classList.add('hidden');
        document.body.classList.remove('kp-plot-open');
        if (map && map.getSource('selected-plot')) {
            map.getSource('selected-plot').setData({ type: 'FeatureCollection', features: [] });
        }
        try {
            const u = new URL(window.location.href);
            u.searchParams.delete('plot');
            window.history.replaceState({}, '', u.toString());
            const socName = (metaData && metaData.name) || 'DHA Margalla Enclave';
            document.title = `${socName} Interactive Plot Map | Kaghan Properties`;
        } catch (e) {}
        updatePriceMarkerVisibility();
    }

    function buildPlotShareUrl(sid) {
        const u = new URL(window.location.href);
        u.searchParams.set('map', activeSlug);
        u.searchParams.set('plot', sid);
        return u.toString();
    }

    function updateSaveIconState(sid) {
        const ic = document.getElementById('pc-save-icon');
        const btn = document.getElementById('pc-save-btn');
        if (!ic || !btn) return;
        const isSaved = savedPlotSids.has(sid);
        ic.className = isSaved ? 'fa-solid fa-bookmark text-sm text-[#0B7A52]' : 'fa-regular fa-bookmark text-sm';
        btn.classList.toggle('bg-[#E8F5EE]', isSaved);
    }

    // -------------------------------------------------------------------------
    // Land History Filmstrip (2014–2025 Esri Wayback + Exact White Plot Outline)
    // -------------------------------------------------------------------------
    function buildPlotOverlaySvgPoints(rec, tileZoom, tileCenterFracX, tileCenterFracY, thumbPx) {
        // Project the plot's exact WGS84 ring into the 0..100 SVG viewBox centered on the plot!
        const tileSize = 256;
        const scale = thumbPx / 100; // We zoom the tile slightly so plot sits crisply centered
        const centerPxX = tileCenterFracX * tileSize;
        const centerPxY = tileCenterFracY * tileSize;
        const pts = [];
        for (let i = 0; i < rec.ring.length - 1; i++) {
            const [plng, plat] = rec.ring[i];
            const tf = latLngToTileFrac(plat, plng, tileZoom);
            const dxPx = (tf.x - Math.floor(latLngToTileFrac(rec.lat, rec.lng, tileZoom).x)) * tileSize - centerPxX;
            const dyPx = (tf.y - Math.floor(latLngToTileFrac(rec.lat, rec.lng, tileZoom).y)) * tileSize - centerPxY;
            // Map tile px -> 0..100 SVG centered at (50, 50) with 2.2x zoom-in for clarity
            const sx = 50 + dxPx * 1.9;
            const sy = 50 + dyPx * 1.9;
            pts.push(`${sx.toFixed(1)},${sy.toFixed(1)}`);
        }
        return pts.join(' ');
    }

    function buildWaybackMosaicHtml(relId, z, tf, boxPx, zoomFactor) {
        // 2x2 tile mosaic around the plot so thumbnails NEVER show dark clipped tile boundaries!
        const ts = Math.round(256 * zoomFactor);
        const dx = tf.fx < 0.5 ? -1 : 0;
        const dy = tf.fy < 0.5 ? -1 : 0;
        const baseTx = tf.tx + dx;
        const baseTy = tf.ty + dy;
        // Plot position inside the 2x2 mosaic (width = 2*ts, height = 2*ts)
        const plotPxX = (tf.x - baseTx) * ts;
        const plotPxY = (tf.y - baseTy) * ts;
        const left = Math.round(boxPx / 2 - plotPxX);
        const top = Math.round(boxPx / 2 - plotPxY);

        let imgs = '';
        for (let r = 0; r < 2; r++) {
            for (let c = 0; c < 2; c++) {
                const u = `https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${relId}/${z}/${baseTy + r}/${baseTx + c}`;
                imgs += `<img src="${u}" alt="" style="position:absolute;left:${c * ts}px;top:${r * ts}px;width:${ts}px;height:${ts}px;max-width:none;pointer-events:none;">`;
            }
        }
        return `<div style="position:absolute;left:${left}px;top:${top}px;width:${ts * 2}px;height:${ts * 2}px;">${imgs}</div>`;
    }

    function renderLandHistoryForPlot(rec) {
        const strip = document.getElementById('pc-history-strip');
        const miniBox = document.getElementById('pc-hist-mini');
        if (!strip || !waybackList.length) return;

        const z = 17;
        const tf = latLngToTileFrac(rec.lat, rec.lng, z);
        const polyPts = buildPlotOverlaySvgPoints(rec, z, tf.fx, tf.fy, 78);

        const latestRel = waybackList[waybackList.length - 1];
        if (miniBox) {
            miniBox.innerHTML = `
                ${buildWaybackMosaicHtml(latestRel.id, z, tf, 28, 0.72)}
                <svg viewBox="0 0 100 100" class="absolute inset-0 w-full h-full pointer-events-none">
                    <polygon points="${polyPts}" fill="rgba(255,255,255,0.18)" stroke="#FFFFFF" stroke-width="5.5" stroke-linejoin="round" />
                </svg>
            `;
        }

        // Build all 13 Wayback release thumbnails with seamless 2x2 satellite mosaic
        strip.innerHTML = waybackList.map((rel, idx) => {
            const isAct = basemapMode === 'satellite' && waybackIdx === idx;
            return `
                <button type="button" data-wb-idx="${idx}" class="kp-hist-card ${isAct ? 'is-active' : ''}">
                    <div class="kp-hist-thumb">
                        ${buildWaybackMosaicHtml(rel.id, z, tf, 78, 1.5)}
                        <svg viewBox="0 0 100 100" class="absolute inset-0 w-full h-full pointer-events-none">
                            <polygon points="${polyPts}" fill="rgba(255,255,255,0.14)" stroke="#FFFFFF" stroke-width="3.2" stroke-linejoin="round" />
                        </svg>
                    </div>
                    <span class="text-[10.5px] font-bold text-slate-700 whitespace-nowrap">${esc(rel.lbl)}</span>
                </button>
            `;
        }).join('');

        strip.querySelectorAll('[data-wb-idx]').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.getAttribute('data-wb-idx'));
                setWaybackIndex(idx);
            });
        });

        requestAnimationFrame(() => { strip.scrollLeft = strip.scrollWidth; });
    }

    function highlightHistoryThumb(activeIdx) {
        const strip = document.getElementById('pc-history-strip');
        if (!strip) return;
        strip.querySelectorAll('[data-wb-idx]').forEach(btn => {
            btn.classList.toggle('is-active', Number(btn.getAttribute('data-wb-idx')) === activeIdx);
        });
    }

    // -------------------------------------------------------------------------
    // Architectural Blueprint Dimensions Modal (Lazy 16-Shard Loader + SVG + PNG Export)
    // -------------------------------------------------------------------------
    async function loadBlueprintData(sid) {
        if (!sid || (activeSocietyCfg && activeSocietyCfg.hasDims === false)) return null;
        const prefix = String(sid || '0')[0].toLowerCase();
        if (!/^[0-9a-f]$/.test(prefix)) return null;
        const cacheKey = `${activeSlug}:${prefix}`;
        if (!dimShardCache.has(cacheKey)) {
            dimShardCache.set(cacheKey, fetch(`${activeAssetBase}/dims/${prefix}.json`).then(r => r.ok ? r.json() : {}).catch(() => ({})));
        }
        const shard = await dimShardCache.get(cacheKey);
        return shard[sid] || null;
    }

    async function openDimensionsModal(rec) {
        if (!rec) return;
        const modal = document.getElementById('kp-dims-modal');
        modal.classList.remove('hidden');

        document.getElementById('dm-subtitle').textContent = `Plot ${rec.n} · ${rec.street} · ${rec.blockLabel} · ${rec.sizeLabel}`;
        document.getElementById('dm-facing-note').textContent = `Left and right as seen from ${rec.street}, facing the plot.`;

        const dim = await loadBlueprintData(rec.sid);
        renderBlueprintSvgAndTables(rec, dim);
    }

    function renderBlueprintSvgAndTables(rec, dim) {
        const svg = document.getElementById('dm-svg');
        const cornerBadge = document.getElementById('dm-corner-badge');

        // Fallback synthetic rectangle if standalone listing without shard entry
        const wD = (dim && dim.w) ? dim.w : 350;
        const hD = (dim && dim.h) ? dim.h : 650;
        let outline = [0, hD, wD, hD, wD, 0, 0, 0];
        if (dim && Array.isArray(dim.o) && dim.o.length >= 6) {
            outline = dim.o;
        } else if (dim && Array.isArray(dim.p) && dim.p.length >= 3) {
            outline = [];
            for (const pt of dim.p) {
                if (Array.isArray(pt) && pt.length >= 2) outline.push(pt[0], pt[1]);
            }
        }
        const sides = (dim && Array.isArray(dim.s) && dim.s.length) ? dim.s : [
            ['Front', wD, 0, hD, wD, hD],
            ['Right', hD, wD, hD, wD, 0],
            ['Back', wD, wD, 0, 0, 0],
            ['Left', hD, 0, 0, 0, hD]
        ];
        const neighbors = dim ? (dim.nb || []) : [];
        const northDeg = dim ? (dim.n != null ? dim.n : (dim.nd != null ? dim.nd : 0)) : 0;
        const exactSqft = (dim && dim.ea) ? dim.ea : rec.sqft;
        const planSqft = (dim && dim.pa) ? dim.pa : rec.sqft;
        const isCorner = dim && dim.c != null ? !!dim.c : /corner/i.test(rec.category || '');
        const ps = dim && dim.ps ? dim.ps : [Math.round(wD / 10), Math.round(hD / 10)];

        if (cornerBadge) cornerBadge.classList.toggle('hidden', !isCorner);

        // Map local decifeet coordinates cleanly into 420x345 SVG viewport
        const VW = 420, VH = 345;
        const padLeft = 84, padRight = 84, padTop = 58, padBottom = 80;
        const availW = VW - padLeft - padRight;
        const availH = VH - padTop - padBottom;
        const scale = Math.min(availW / Math.max(100, wD), availH / Math.max(100, hD));
        const offX = (VW - wD * scale) / 2;
        const offY = padTop + (availH - hD * scale) / 2;

        const tx = (x) => offX + x * scale;
        const ty = (y) => offY + y * scale;

        // Build neighboring plot polygons (supports both flat-tuple [n, flatCoords, lx, ly] and object {n, p: [[x,y],...]} schemas)
        const nbSvg = neighbors.map((nb) => {
            let nbNum = '', coords = [], lx = 0, ly = 0;
            if (Array.isArray(nb)) {
                [nbNum, coords, lx, ly] = nb;
            } else if (nb && Array.isArray(nb.p) && nb.p.length >= 3) {
                nbNum = nb.n != null ? nb.n : '';
                let sx = 0, sy = 0;
                for (const pt of nb.p) {
                    if (Array.isArray(pt) && pt.length >= 2) {
                        coords.push(pt[0], pt[1]);
                        sx += pt[0];
                        sy += pt[1];
                    }
                }
                lx = sx / nb.p.length;
                ly = sy / nb.p.length;
            }
            if (!coords || coords.length < 6) return '';
            const pts = [];
            for (let i = 0; i < coords.length; i += 2) {
                pts.push(`${tx(coords[i]).toFixed(1)},${ty(coords[i + 1]).toFixed(1)}`);
            }
            const cx = tx(lx), cy = ty(ly);
            const showLbl = nbNum && cx > 18 && cx < VW - 18 && cy > 18 && cy < VH - 55;
            return `
                <polygon points="${pts.join(' ')}" fill="#F3F5F7" stroke="#CBD5E1" stroke-width="1" />
                ${showLbl ? `<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" dominant-baseline="middle" fill="#64748B" font-size="10.5" font-weight="600" font-family="Inter, sans-serif">${esc(nbNum)}</text>` : ''}
            `;
        }).join('');

        // Target plot polygon points & vertex dots
        const polyPts = [];
        const vertexDots = [];
        for (let i = 0; i < outline.length; i += 2) {
            const sx = tx(outline[i]), sy = ty(outline[i + 1]);
            polyPts.push(`${sx.toFixed(1)},${sy.toFixed(1)}`);
            vertexDots.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="2.6" fill="#0B7A52" />`);
        }

        // Group best longest segment per side (Front, Back, Left, Right) for crisp architectural dimension lines
        const bestSide = {};
        for (const s of sides) {
            const [sName, lenD, x1, y1, x2, y2] = s;
            if (!bestSide[sName] || lenD > bestSide[sName][1]) {
                bestSide[sName] = s;
            }
        }

        // Dimension callouts offset neatly outside the plot
        const fmtFt = (d) => `${(d / 10).toFixed(1).replace(/\.0$/, '')}′`;
        const backY = ty(0);
        const frontY = ty(hD);
        const leftX = tx(0);
        const rightX = tx(wD);
        const midX = (leftX + rightX) / 2;
        const midY = (backY + frontY) / 2;

        const frontVal = bestSide.Front ? fmtFt(bestSide.Front[1]) : fmtFt(wD);
        const backVal = bestSide.Back ? fmtFt(bestSide.Back[1]) : fmtFt(wD);
        const leftVal = bestSide.Left ? fmtFt(bestSide.Left[1]) : fmtFt(hD);
        const rightVal = bestSide.Right ? fmtFt(bestSide.Right[1]) : fmtFt(hD);

        const dimLinesSvg = `
            <!-- BACK (Top) -->
            <line x1="${leftX}" y1="${backY - 12}" x2="${rightX}" y2="${backY - 12}" stroke="#475569" stroke-width="1" />
            <line x1="${leftX}" y1="${backY - 16}" x2="${leftX}" y2="${backY - 7}" stroke="#475569" stroke-width="1" />
            <line x1="${rightX}" y1="${backY - 16}" x2="${rightX}" y2="${backY - 7}" stroke="#475569" stroke-width="1" />
            <text x="${midX}" y="${backY - 30}" text-anchor="middle" fill="#64748B" font-size="8.5" font-weight="700" letter-spacing="1.2">BACK</text>
            <text x="${midX}" y="${backY - 18}" text-anchor="middle" fill="#0F172A" font-size="13" font-weight="800" font-family="Plus Jakarta Sans, sans-serif">${backVal}</text>

            <!-- FRONT (Bottom) -->
            <line x1="${leftX}" y1="${frontY + 12}" x2="${rightX}" y2="${frontY + 12}" stroke="#0B7A52" stroke-width="1.2" />
            <line x1="${leftX}" y1="${frontY + 7}" x2="${leftX}" y2="${frontY + 16}" stroke="#0B7A52" stroke-width="1.2" />
            <line x1="${rightX}" y1="${frontY + 7}" x2="${rightX}" y2="${frontY + 16}" stroke="#0B7A52" stroke-width="1.2" />
            <text x="${midX}" y="${frontY + 28}" text-anchor="middle" fill="#0B7A52" font-size="13" font-weight="800" font-family="Plus Jakarta Sans, sans-serif">${frontVal}</text>

            <!-- LEFT -->
            <line x1="${leftX - 16}" y1="${backY}" x2="${leftX - 16}" y2="${frontY}" stroke="#475569" stroke-width="1" />
            <line x1="${leftX - 20}" y1="${backY}" x2="${leftX - 11}" y2="${backY}" stroke="#475569" stroke-width="1" />
            <line x1="${leftX - 20}" y1="${frontY}" x2="${leftX - 11}" y2="${frontY}" stroke="#475569" stroke-width="1" />
            <g transform="translate(${leftX - 30}, ${midY}) rotate(-90)">
                <text x="0" y="0" text-anchor="middle" fill="#0F172A" font-size="12.5" font-weight="800" font-family="Plus Jakarta Sans, sans-serif">${leftVal}</text>
                <text x="0" y="-12" text-anchor="middle" fill="#64748B" font-size="8" font-weight="700" letter-spacing="1.2">LEFT</text>
            </g>

            <!-- RIGHT -->
            <line x1="${rightX + 16}" y1="${backY}" x2="${rightX + 16}" y2="${frontY}" stroke="#475569" stroke-width="1" />
            <line x1="${rightX + 11}" y1="${backY}" x2="${rightX + 20}" y2="${backY}" stroke="#475569" stroke-width="1" />
            <line x1="${rightX + 11}" y1="${frontY}" x2="${rightX + 20}" y2="${frontY}" stroke="#475569" stroke-width="1" />
            <g transform="translate(${rightX + 30}, ${midY}) rotate(90)">
                <text x="0" y="0" text-anchor="middle" fill="#0F172A" font-size="12.5" font-weight="800" font-family="Plus Jakarta Sans, sans-serif">${rightVal}</text>
                <text x="0" y="-12" text-anchor="middle" fill="#64748B" font-size="8" font-weight="700" letter-spacing="1.2">RIGHT</text>
            </g>
        `;

        // Scale bar (10 ft or 20 ft)
        const scaleBarFt = wD >= 450 ? 20 : 10;
        const scaleBarPx = Math.max(28, scaleBarFt * 10 * scale);
        const roadLabel = `${String(rec.street || 'FRONT STREET').toUpperCase()} · FRONT`;

        svg.innerHTML = `
            <defs>
                <clipPath id="dm-clip-canvas">
                    <rect x="0" y="0" width="${VW}" height="${VH - 52}" />
                </clipPath>
            </defs>
            <rect x="0" y="0" width="${VW}" height="${VH}" fill="#FFFFFF" />
            <!-- Neighboring Plot Polygons -->
            <g clip-path="url(#dm-clip-canvas)">
                ${nbSvg}
            </g>
            <!-- Target Plot Polygon -->
            <polygon points="${polyPts.join(' ')}" fill="#E8F5EE" stroke="#0B7A52" stroke-width="2.4" stroke-linejoin="round" />
            ${vertexDots.join('')}
            ${dimLinesSvg}

            <!-- Rotating True North Compass -->
            <g transform="translate(${VW - 34}, 32)">
                <circle cx="0" cy="0" r="15" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.2" />
                <g transform="rotate(${northDeg})">
                    <path d="M0 -10 L3.5 2 L0 -0.5 L-3.5 2 Z" fill="#0F172A" />
                    <path d="M0 10 L2.8 2 L-2.8 2 Z" fill="#CBD5E1" />
                </g>
                <text x="0" y="25" text-anchor="middle" fill="#0F172A" font-size="9" font-weight="800" font-family="JetBrains Mono, monospace">N</text>
            </g>

            <!-- Front Street Strip -->
            <rect x="0" y="${VH - 50}" width="${VW}" height="24" fill="#E9EEF2" />
            <text x="${VW / 2}" y="${VH - 34.5}" text-anchor="middle" fill="#475569" font-size="9.5" font-weight="800" letter-spacing="0.9" font-family="Plus Jakarta Sans, sans-serif">${esc(roadLabel)}</text>

            <!-- Scale Bar -->
            <g transform="translate(18, ${VH - 13})">
                <line x1="0" y1="0" x2="${scaleBarPx.toFixed(1)}" y2="0" stroke="#64748B" stroke-width="1.4" />
                <line x1="0" y1="-4" x2="0" y2="4" stroke="#64748B" stroke-width="1.4" />
                <line x1="${scaleBarPx.toFixed(1)}" y1="-4" x2="${scaleBarPx.toFixed(1)}" y2="4" stroke="#64748B" stroke-width="1.4" />
                <text x="${(scaleBarPx + 6).toFixed(1)}" y="3.5" fill="#64748B" font-size="9.5" font-weight="700" font-family="JetBrains Mono, monospace">${scaleBarFt} ft</text>
            </g>
        `;

        // Summary Tiles
        document.getElementById('dm-plan-size').textContent = `${ps[0]} × ${ps[1]} ft`;
        document.getElementById('dm-plan-area').textContent = `${Math.round(planSqft / 9).toLocaleString('en-US')} sq yd`;
        document.getElementById('dm-approx-area').textContent = `${Math.round(exactSqft / 9).toLocaleString('en-US')} sq yd`;

        // Sides Breakdown Table
        const order = ['Front', 'Left', 'Back', 'Right'];
        document.getElementById('dm-sides-list').innerHTML = order.map(sName => {
            const val = bestSide[sName] ? fmtFt(bestSide[sName][1]) : (sName === 'Front' || sName === 'Back' ? fmtFt(wD) : fmtFt(hD));
            return `
                <div class="py-2 flex items-center justify-between gap-2">
                    <span class="font-semibold text-slate-600 w-16">${sName}</span>
                    <span class="font-extrabold text-slate-900 font-mono-num">${val}</span>
                    <span class="text-[11px] text-slate-400">as on the plan</span>
                </div>
            `;
        }).join('');

        // Area Units Table
        const approxMarla = (exactSqft / marlaSqFt).toFixed(2).replace(/\.00$/, '');
        const planMarla = (planSqft / marlaSqFt).toFixed(2).replace(/\.00$/, '');
        const approxSqm = (exactSqft / 10.76391).toFixed(1);
        document.getElementById('dm-marla-toggle').textContent = `${marlaSqFt} sq ft / Marla`;
        document.getElementById('dm-area-table').innerHTML = `
            <div class="py-2 flex items-center justify-between gap-2">
                <span class="font-semibold text-slate-600">Approx. area</span>
                <span class="font-extrabold text-slate-900 font-mono-num">${Math.round(exactSqft).toLocaleString('en-US')} sq ft</span>
                <span class="text-[11px] text-slate-500 font-mono-num">${Math.round(exactSqft / 9)} sq yd · ${approxMarla} M</span>
            </div>
            <div class="py-2 flex items-center justify-between gap-2">
                <span class="font-semibold text-slate-600">Plan area</span>
                <span class="font-extrabold text-slate-900 font-mono-num">${Math.round(planSqft).toLocaleString('en-US')} sq ft</span>
                <span class="text-[11px] text-slate-500 font-mono-num">${Math.round(planSqft / 9)} sq yd · ${planMarla} M</span>
            </div>
            <div class="py-2 flex items-center justify-between gap-2">
                <span class="font-semibold text-slate-600">Metric / Kanal</span>
                <span class="font-extrabold text-slate-900 font-mono-num">${approxSqm} sq m</span>
                <span class="text-[11px] text-slate-500 font-mono-num">${(exactSqft / (marlaSqFt * 20)).toFixed(2)} Kanal</span>
            </div>
        `;

        // WhatsApp share link
        const socNm = (metaData && metaData.name) || 'Islamabad';
        const shareUrl = buildPlotShareUrl(rec.sid);
        const waMsg = `Plot No. ${rec.n} · ${rec.street}, ${rec.blockLabel} (${socNm})\nDimensions: ${rec.dimStr} (${Math.round(exactSqft / 9)} sq yd / ${approxMarla} Marla)\nMap Link: ${shareUrl}`;
        document.getElementById('dm-share-wa').href = getWhatsAppUrl(waMsg);
    }

    function exportBlueprintPng() {
        if (!selectedPlot) return;
        const svg = document.getElementById('dm-svg');
        if (!svg) return;

        const svgData = new XMLSerializer().serializeToString(svg);
        const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(svgBlob);
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = 920;
            canvas.height = 860;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            // Header bar
            ctx.fillStyle = '#0B7A52';
            ctx.fillRect(0, 0, canvas.width, 86);
            ctx.fillStyle = '#FFFFFF';
            ctx.font = '800 28px "Plus Jakarta Sans", Arial, sans-serif';
            const socTitle = (metaData && metaData.name) || 'Kaghan Properties';
            ctx.fillText(`Plot No. ${selectedPlot.n} — ${socTitle}`, 34, 42);
            ctx.font = '600 16px Inter, Arial, sans-serif';
            ctx.fillStyle = '#D1FAE5';
            ctx.fillText(`${selectedPlot.street} · ${selectedPlot.blockLabel} · ${selectedPlot.sizeLabel} (${selectedPlot.dimStr})`, 34, 68);

            // Draw blueprint SVG scaled crisply
            ctx.drawImage(img, 40, 108, 840, 690);

            // Footer watermark
            ctx.fillStyle = '#64748B';
            ctx.font = '600 14px Inter, Arial, sans-serif';
            ctx.fillText('Kaghan Properties GIS Map · kaghanproperties.com · Approximate dimensions from society master plan', 34, 834);

            URL.revokeObjectURL(url);
            const a = document.createElement('a');
            a.download = `Kaghan-Plot-${selectedPlot.n}-${selectedPlot.blockId}.png`;
            a.href = canvas.toDataURL('image/png');
            a.click();
            toast('Blueprint Saved', `Downloaded Plot No. ${selectedPlot.n} dimension card.`, 'success');
        };
        img.src = url;
    }

    // -------------------------------------------------------------------------
    // Instant Client-Side Search (Plots, "63/15", Streets, Blocks, Landmarks, GPS)
    // -------------------------------------------------------------------------
    function runSearch(rawQuery) {
        const q = String(rawQuery || '').trim();
        const box = document.getElementById('fm-search-results');
        const clr = document.getElementById('fm-search-clear');
        if (clr) clr.classList.toggle('hidden', !q);
        if (!q) {
            box.classList.add('hidden');
            return [];
        }

        const results = [];

        // 1. Direct GPS Coordinates ("33.6875, 73.1813")
        const coordM = q.match(/^\s*(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)\s*$/);
        if (coordM) {
            const lat = parseFloat(coordM[1]), lng = parseFloat(coordM[2]);
            results.push({
                title: `Fly to ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
                sub: 'Direct GPS Coordinates',
                badge: 'GPS',
                action: () => {
                    map.flyTo({ center: [lng, lat], zoom: 17.5, duration: 700 });
                    // Try selecting plot at exact coordinate
                    const hit = plotsList.find(r => Math.abs(r.lng - lng) < 0.0005 && Math.abs(r.lat - lat) < 0.0005 && pointInRing(lng, lat, r.ring));
                    if (hit) selectPlot(hit, { fly: false });
                }
            });
        }

        const ql = q.toLowerCase();
        const scopedPlots = activeBlock === 'all' ? plotsList : plotsList.filter(p => p.blockId === activeBlock);

        // 2. Smart "Street/Plot" or "Plot/Street" shorthand (e.g. "63/15" or "15/63")
        const slashM = q.match(/^\s*([a-z0-9-]+)\s*[/\\]\s*([a-z0-9-]+)\s*$/i);
        if (slashM) {
            const a = slashM[1].toLowerCase(), b = slashM[2].toLowerCase();
            const matched = scopedPlots.filter(p =>
                (p.n.toLowerCase() === b && p.street.toLowerCase().includes(a)) ||
                (p.n.toLowerCase() === a && p.street.toLowerCase().includes(b))
            );
            matched.slice(0, 10).forEach(p => {
                const l = listingBySid.get(p.sid);
                results.push({
                    title: `Plot No. ${p.n}`,
                    sub: `${p.street} · ${p.blockLabel} · ${p.sizeLabel}`,
                    badge: l ? formatShortPrice(l.price) : p.k,
                    isSale: !!l,
                    action: () => selectPlot(p, { fly: true, minZoom: 17.5 })
                });
            });
        }

        // 3. Exact plot number matches first (prioritize For-Sale plots!)
        const exactPlots = [];
        const partialPlots = [];
        const tokens = ql.split(/\s+/).filter(Boolean);

        for (let i = 0; i < scopedPlots.length; i++) {
            const p = scopedPlots[i];
            if (p.n.toLowerCase() === ql) {
                exactPlots.push(p);
            } else if (tokens.every(tok => p.searchKey.includes(tok))) {
                if (partialPlots.length < 25) partialPlots.push(p);
            }
        }
        exactPlots.sort((a, b) => (listingBySid.has(b.sid) ? 1 : 0) - (listingBySid.has(a.sid) ? 1 : 0));

        for (const p of exactPlots.slice(0, 12)) {
            const l = listingBySid.get(p.sid);
            results.push({
                title: `Plot No. ${p.n}`,
                sub: `${p.street} · ${p.blockLabel} · ${p.sizeLabel}`,
                badge: l ? formatShortPrice(l.price) : p.k,
                isSale: !!l,
                action: () => selectPlot(p, { fly: true, minZoom: 17.5 })
            });
        }

        // 4. Matching Landmarks / Parks / Mosques
        if (results.length < 14) {
            for (const lm of landmarksList) {
                if (lm.searchKey.includes(ql)) {
                    results.push({
                        title: lm.t,
                        sub: `${(metaData && metaData.name) || 'Society'} · ${lm.u}`,
                        badge: 'Place',
                        action: () => map.flyTo({ center: [lm.lng, lm.lat], zoom: 16.6, duration: 700 })
                    });
                    if (results.length >= 16) break;
                }
            }
        }

        // 5. Partial street / block / plot matches
        if (results.length < 14) {
            const seenSids = new Set(exactPlots.map(x => x.sid));
            for (const p of partialPlots) {
                if (seenSids.has(p.sid)) continue;
                const l = listingBySid.get(p.sid);
                results.push({
                    title: `Plot No. ${p.n}`,
                    sub: `${p.street} · ${p.blockLabel} · ${p.sizeLabel}`,
                    badge: l ? formatShortPrice(l.price) : p.k,
                    isSale: !!l,
                    action: () => selectPlot(p, { fly: true, minZoom: 17.4 })
                });
                if (results.length >= 16) break;
            }
        }

        if (!results.length) {
            box.innerHTML = `<div class="p-4 text-xs text-slate-500">No plot or street matched "<strong>${esc(q)}</strong>". Try a plot number (e.g. <strong>15</strong>), street/plot (<strong>63/15</strong>), or landmark (<strong>Botanical</strong>).</div>`;
        } else {
            box.innerHTML = results.slice(0, 14).map((r, idx) => `
                <button type="button" data-sr-i="${idx}" class="w-full text-left px-4 py-2.5 hover:bg-[#E8F5EE]/70 flex items-center justify-between gap-2.5 cursor-pointer transition-colors">
                    <div class="min-w-0">
                        <div class="text-[13px] font-extrabold text-slate-900 truncate">${esc(r.title)}</div>
                        <div class="text-[11.5px] font-medium text-slate-500 truncate mt-0.5">${esc(r.sub)}</div>
                    </div>
                    <span class="text-[10.5px] font-extrabold px-2 py-0.5 rounded-full shrink-0 ${r.isSale ? 'bg-[#0B7A52] text-white' : 'bg-slate-100 text-slate-600'}">${esc(r.badge)}</span>
                </button>
            `).join('');

            box.querySelectorAll('[data-sr-i]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const hit = results[Number(btn.getAttribute('data-sr-i'))];
                    box.classList.add('hidden');
                    if (hit && hit.action) hit.action();
                });
            });
        }

        box.classList.remove('hidden');
        return results;
    }

    // -------------------------------------------------------------------------
    // Map Key Interactive Legend Builder
    // -------------------------------------------------------------------------
    function buildMapKeyLegend() {
        const plotsGrid = document.getElementById('mk-plots-grid');
        const luGrid = document.getElementById('mk-landuse-grid');
        if (!plotsGrid || !luGrid || !metaData) return;

        const totalSale = listingBySid.size + unmatchedListings.length;
        const saleBtnHtml = `
            <button type="button" data-mk-sale="1" class="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg text-left cursor-pointer transition-colors ${saleMode ? 'bg-[#E8F5EE] ring-1 ring-[#0B7A52]' : 'hover:bg-slate-100'}">
                <span class="flex items-center gap-1.5 min-w-0">
                    <span class="w-3 h-3 rounded-[4px] bg-[#0B7A52] shrink-0"></span>
                    <span class="truncate font-bold text-slate-900">For sale</span>
                </span>
                <span class="font-mono-num text-[10px] font-extrabold text-[#0B7A52]">${totalSale}</span>
            </button>
        `;

        const clsHtml = (metaData.classes || []).filter(c => c.plots > 0).map(c => {
            const isAct = activeClassFilter === c.k;
            return `
                <button type="button" data-mk-cls="${esc(c.k)}" class="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-left cursor-pointer transition-colors ${isAct ? 'bg-slate-900 text-white' : 'hover:bg-slate-100'}">
                    <span class="w-3 h-3 rounded-[4px] shrink-0 border border-black/10" style="background:${c.color}"></span>
                    <span class="truncate">${esc(c.label)}</span>
                </button>
            `;
        }).join('');

        plotsGrid.innerHTML = saleBtnHtml + clsHtml;

        plotsGrid.querySelector('[data-mk-sale]')?.addEventListener('click', () => {
            activeClassFilter = null;
            toggleSaleMode();
            buildMapKeyLegend();
        });
        plotsGrid.querySelectorAll('[data-mk-cls]').forEach(btn => {
            btn.addEventListener('click', () => {
                const k = btn.getAttribute('data-mk-cls');
                if (saleMode) toggleSaleMode(false);
                activeClassFilter = activeClassFilter === k ? null : k;
                const clrBtn = document.getElementById('mk-clear-filter');
                if (clrBtn) clrBtn.classList.toggle('hidden', !activeClassFilter);
                buildMapKeyLegend();
                applyMapVisualState();
            });
        });

        luGrid.innerHTML = (metaData.landuse || []).map(l => `
            <div class="flex items-center gap-1.5 px-1 py-0.5">
                <span class="w-3 h-3 rounded-[4px] shrink-0 border border-black/10" style="background:${l.color}"></span>
                <span class="truncate">${esc(l.label)}</span>
            </div>
        `).join('');
    }

    // -------------------------------------------------------------------------
    // GIS Measurement Tools (Distance Ruler & Polygon Area in MapLibre GL)
    // -------------------------------------------------------------------------
    function computeAreaSqFt(pts) {
        if (pts.length < 3) return 0;
        const lat0 = pts.reduce((s, p) => s + p[1], 0) / pts.length;
        const mLat = 110920;
        const mLng = 111320 * Math.cos((lat0 * Math.PI) / 180);
        const xy = pts.map(p => [p[0] * mLng, p[1] * mLat]);
        let sum = 0;
        for (let i = 0; i < xy.length; i++) {
            const j = (i + 1) % xy.length;
            sum += xy[i][0] * xy[j][1] - xy[j][0] * xy[i][1];
        }
        return (Math.abs(sum) / 2) * 10.76391;
    }

    function updateMeasureOverlay() {
        const src = map && map.getSource('measure-source');
        const readout = document.getElementById('measure-readout');
        const features = [];

        if (measurePts.length) {
            measurePts.forEach(pt => {
                features.push({ type: 'Feature', properties: { kind: 'pt' }, geometry: { type: 'Point', coordinates: pt } });
            });
            if (measureMode === 'area' && measurePts.length >= 3) {
                features.push({
                    type: 'Feature',
                    properties: { kind: 'poly' },
                    geometry: { type: 'Polygon', coordinates: [[...measurePts, measurePts[0]]] }
                });
                const sqft = computeAreaSqFt(measurePts);
                const marla = (sqft / marlaSqFt).toFixed(2);
                const sqyd = Math.round(sqft / 9).toLocaleString('en-US');
                if (readout) readout.textContent = `${marla} Marla · ${sqyd} sq yd (${Math.round(sqft).toLocaleString('en-US')} sq ft)`;
            } else if (measurePts.length >= 2) {
                features.push({
                    type: 'Feature',
                    properties: { kind: 'line' },
                    geometry: { type: 'LineString', coordinates: measurePts }
                });
                let totalM = 0;
                for (let i = 1; i < measurePts.length; i++) {
                    totalM += haversineMeters(measurePts[i - 1][1], measurePts[i - 1][0], measurePts[i][1], measurePts[i][0]);
                }
                const ft = Math.round(totalM * 3.28084).toLocaleString('en-US');
                const mTxt = totalM >= 1000 ? `${(totalM / 1000).toFixed(2)} km` : `${Math.round(totalM)} m`;
                if (readout) readout.textContent = `${ft} ft (${mTxt})`;
            } else if (readout) {
                readout.textContent = measureMode === 'area' ? 'Click 2+ more corners' : 'Click next point';
            }
        } else if (readout) {
            readout.textContent = measureMode === 'area' ? '0 Marla (Click 3+ corners)' : '0 ft (Click start point)';
        }

        if (src) src.setData({ type: 'FeatureCollection', features });
    }

    function setMeasureMode(next) {
        measureMode = measureMode === next ? 'none' : next;
        const mapEl = document.getElementById('kp-vector-map');
        const hud = document.getElementById('kp-measure-hud');
        const lbl = document.getElementById('measure-mode-label');
        const bDist = document.getElementById('tool-ruler-dist');
        const bArea = document.getElementById('tool-ruler-area');

        bDist.classList.toggle('bg-[#0B7A52]', measureMode === 'distance');
        bDist.classList.toggle('text-white', measureMode === 'distance');
        bArea.classList.toggle('bg-[#0B7A52]', measureMode === 'area');
        bArea.classList.toggle('text-white', measureMode === 'area');

        if (measureMode === 'none') {
            hud.classList.add('hidden');
            mapEl.classList.remove('kp-measuring');
            measurePts = [];
            updateMeasureOverlay();
        } else {
            hud.classList.remove('hidden');
            mapEl.classList.add('kp-measuring');
            lbl.textContent = measureMode === 'area'
                ? 'Area Tool: Click plot corners'
                : 'Distance Ruler: Click points on map';
            updateMeasureOverlay();
        }
    }

    // -------------------------------------------------------------------------
    // Saved Plots Popover
    // -------------------------------------------------------------------------
    function renderSavedPlotsList() {
        const listEl = document.getElementById('kp-saved-list');
        if (!listEl) return;
        const arr = Array.from(savedPlotSids).map(sid => plotBySid.get(sid)).filter(Boolean);
        if (!arr.length) {
            listEl.innerHTML = `<div class="p-5 text-center text-slate-400">No saved plots yet. Tap the bookmark icon on any plot card.</div>`;
            return;
        }
        listEl.innerHTML = arr.map(p => `
            <div class="flex items-center justify-between gap-2 p-2 hover:bg-slate-50 rounded-xl">
                <button type="button" data-sv-go="${esc(p.sid)}" class="text-left min-w-0 flex-1 cursor-pointer">
                    <div class="font-extrabold text-slate-900 truncate">Plot No. ${esc(p.n)} · ${esc(p.sizeLabel)}</div>
                    <div class="text-[11px] text-slate-500 truncate">${esc(p.street)} · ${esc(p.blockLabel)}</div>
                </button>
                <button type="button" data-sv-rm="${esc(p.sid)}" aria-label="Remove saved plot" class="w-7 h-7 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 flex items-center justify-center cursor-pointer">
                    <i class="fa-solid fa-trash-can text-[11px]"></i>
                </button>
            </div>
        `).join('');

        listEl.querySelectorAll('[data-sv-go]').forEach(btn => {
            btn.addEventListener('click', () => {
                const rec = plotBySid.get(btn.getAttribute('data-sv-go'));
                document.getElementById('kp-saved-modal').classList.add('hidden');
                if (rec) selectPlot(rec, { fly: true, minZoom: 17.4 });
            });
        });
        listEl.querySelectorAll('[data-sv-rm]').forEach(btn => {
            btn.addEventListener('click', () => {
                const sid = btn.getAttribute('data-sv-rm');
                savedPlotSids.delete(sid);
                persistSavedPlots();
                if (selectedPlot && selectedPlot.sid === sid) updateSaveIconState(sid);
                renderSavedPlotsList();
            });
        });
    }

    // -------------------------------------------------------------------------
    // Multi-Society Loader, Caching & Cross-Society Outlines
    // -------------------------------------------------------------------------
    const fetchJson = (u) => fetch(u).then(r => {
        if (!r.ok) throw new Error(`Failed ${u}: ${r.status}`);
        return r.json();
    });

    function buildOtherSocietiesGeoJSON() {
        const polyFeats = [];
        const labelFeats = [];
        for (const s of mapsCatalog) {
            if (s.slug === activeSlug) continue;
            for (const ring of (s.outline || [])) {
                if (ring.length >= 3) {
                    const closed = ring.concat([ring[0]]);
                    polyFeats.push({
                        type: 'Feature',
                        properties: { slug: s.slug, name: s.name, badge: s.badge || '' },
                        geometry: { type: 'Polygon', coordinates: [closed] }
                    });
                }
            }
            if (Array.isArray(s.center) && s.center.length === 2) {
                labelFeats.push({
                    type: 'Feature',
                    properties: { slug: s.slug, name: `${s.name}\n${s.badge || ''}`.trim() },
                    geometry: { type: 'Point', coordinates: s.center }
                });
            }
        }
        return {
            polys: { type: 'FeatureCollection', features: polyFeats },
            labels: { type: 'FeatureCollection', features: labelFeats }
        };
    }

    function updateOtherSocietiesLayer() {
        if (!map || !styleReady) return;
        const { polys, labels } = buildOtherSocietiesGeoJSON();
        if (map.getSource('other-societies-poly')) map.getSource('other-societies-poly').setData(polys);
        if (map.getSource('other-societies-lbl')) map.getSource('other-societies-lbl').setData(labels);
    }

    async function loadSocietyBundle(slug) {
        if (societyCache.has(slug)) return societyCache.get(slug);
        const cfg = mapsCatalog.find(s => s.slug === slug) || {
            slug,
            name: slug,
            assetBase: `assets/maps/${slug}`,
            hasDims: true,
            hasCadRaster: slug === 'margalla-enclave'
        };
        const base = cfg.assetBase || `assets/maps/${slug}`;
        const [meta, plotsRaw, luRaw, labelsRaw] = await Promise.all([
            fetchJson(`${base}/meta.json`),
            fetchJson(`${base}/plots-compact.json`),
            fetchJson(`${base}/landuse-compact.json`),
            fetchJson(`${base}/labels.json`)
        ]);
        const unpacked = unpackCompactData(plotsRaw, luRaw, labelsRaw);
        const bundle = { cfg, base, meta, unpacked };
        societyCache.set(slug, bundle);
        return bundle;
    }

    function populateSocietySelectors() {
        const sels = [document.getElementById('fm-society-select'), document.getElementById('fm-mob-society-select')].filter(Boolean);
        for (const sel of sels) {
            sel.innerHTML = mapsCatalog.map(s =>
                `<option value="${esc(s.slug)}" ${s.slug === activeSlug ? 'selected' : ''}>${esc(s.name)}</option>`
            ).join('');
            sel.value = activeSlug;
        }
    }

    function applySocietyBundle(bundle, opts = {}) {
        const { cfg, base, meta, unpacked } = bundle;
        activeSlug = cfg.slug;
        activeSocietyCfg = cfg;
        activeAssetBase = base;
        metaData = meta;

        streetsList = unpacked.streetsList;
        blocksList = unpacked.blocksList;
        blockLabels = unpacked.blockLabels;
        plotsList = unpacked.plotsList;
        plotBySid = unpacked.plotBySid;
        plotByNumId = unpacked.plotByNumId;
        landmarksList = unpacked.landmarksList;

        activeBlock = 'all';
        activeClassFilter = null;
        hoveredNumId = null;
        if (!cfg.hasCadRaster) {
            cadRasterOn = false;
            const cadBtn = document.getElementById('tool-cad-raster');
            if (cadBtn) {
                cadBtn.classList.remove('bg-[#0B7A52]', 'text-white');
                cadBtn.classList.add('hidden');
            }
        } else {
            const cadBtn = document.getElementById('tool-cad-raster');
            if (cadBtn) cadBtn.classList.remove('hidden');
        }

        // Wayback slider setup
        waybackList = meta.wayback || [];
        waybackIdx = waybackList.length;
        const yrSlider = document.getElementById('sl-year');
        const yrVal = document.getElementById('sl-year-val');
        if (yrSlider) {
            yrSlider.max = String(waybackList.length);
            yrSlider.value = String(waybackList.length);
        }
        if (yrVal) yrVal.textContent = 'Now';

        // Sync Society Selectors
        ['fm-society-select', 'fm-mob-society-select'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = activeSlug;
        });

        // Populate Blocks dropdown
        const blkSel = document.getElementById('fm-block-select');
        if (blkSel) {
            const blks = meta.blocks || [];
            blkSel.innerHTML = `<option value="all">All blocks (${blks.length})</option>` + blks.map(b =>
                `<option value="${esc(b.id)}">${esc(b.label)}${b.plots ? ` (${b.plots})` : ''}</option>`
            ).join('');
            blkSel.value = 'all';
        }

        // Update search placeholder, clear stale query & update info modal
        const sInp = document.getElementById('fm-search-input');
        const sClr = document.getElementById('fm-search-clear');
        const sRes = document.getElementById('fm-search-results');
        if (sInp) {
            if (opts.clearPlot !== false) sInp.value = '';
            sInp.placeholder = meta.mode === 'vector-zones'
                ? `Search block, landmark or coordinates in ${meta.name}…`
                : `Plot #, street, sector or park in ${meta.name}…`;
        }
        if (sClr && opts.clearPlot !== false) sClr.classList.add('hidden');
        if (sRes && opts.clearPlot !== false) sRes.classList.add('hidden');
        const infoTitle = document.getElementById('info-map-title');
        if (infoTitle) infoTitle.textContent = `${meta.name} Interactive Map`;
        const infoTotal = document.getElementById('info-plot-total');
        if (infoTotal) infoTotal.textContent = Number(meta.plots || plotsList.length || 0).toLocaleString('en-US');

        // Push data into live MapLibre sources if switching societies (skip duplicate push on initial boot!)
        if (!opts.skipSourcePush && map && styleReady && map.getSource('plots')) {
            map.getSource('society-canvas').setData(unpacked.canvasGeoJSON);
            map.getSource('landuse').setData(unpacked.landuseGeoJSON);
            map.getSource('plots').setData(unpacked.plotsGeoJSON);
            map.getSource('plots-numbers').setData(unpacked.numbersGeoJSON);
            map.getSource('labels-streets').setData(unpacked.streetLabelsGeoJSON);
            map.getSource('labels-poi').setData(unpacked.poiLabelsGeoJSON);
            updateOtherSocietiesLayer();
        }

        // Hide plot numbers on zone-only maps (labels-poi already labels each block cleanly)
        if (map && map.getLayer('plots-numbers')) {
            map.setLayoutProperty('plots-numbers', 'visibility', meta.mode === 'vector-zones' ? 'none' : 'visible');
        }

        const clrFlt = document.getElementById('mk-clear-filter');
        if (clrFlt) clrFlt.classList.add('hidden');

        // Update URL (?map=<slug>)
        if (opts.updateUrl !== false) {
            try {
                const u = new URL(window.location.href);
                u.searchParams.set('map', activeSlug);
                if (opts.clearPlot) {
                    u.searchParams.delete('plot');
                    u.searchParams.delete('lat');
                    u.searchParams.delete('lng');
                }
                window.history.replaceState({}, '', u.toString());
                document.title = `${meta.name} Interactive Plot Map | Kaghan Properties`;
            } catch (e) {}
        }

        // Fit camera smoothly to society bounds unless caller handles camera (e.g. deep link)
        if (opts.fit !== false && map && meta.bbox) {
            const [w, s, ea, n] = meta.bbox;
            map.fitBounds([[w, s], [ea, n]], { padding: 44, duration: opts.instant ? 0 : 800 });
        }

        syncFirestoreListings();
        buildMapKeyLegend();
        applyMapVisualState();
    }

    async function switchSociety(slug, opts = {}) {
        const target = mapsCatalog.find(s => s.slug === slug);
        if (!target) return false;
        if (slug === activeSlug && !opts.force) {
            if (metaData && metaData.bbox && opts.fit !== false) {
                const [w, s, ea, n] = metaData.bbox;
                map.fitBounds([[w, s], [ea, n]], { padding: 44, duration: 700 });
            }
            return true;
        }

        closePlotCard();
        const loader = document.getElementById('kp-boot-loader');
        const loaderTxt = document.getElementById('kp-boot-loader-text');
        if (loader) {
            loader.classList.remove('hidden');
            if (loaderTxt) loaderTxt.textContent = `Loading ${target.name} (${target.badge || 'map'})…`;
        }
        try {
            const bundle = await loadSocietyBundle(slug);
            applySocietyBundle(bundle, { fit: opts.fit !== false, clearPlot: opts.clearPlot !== false, updateUrl: opts.updateUrl !== false });
            if (loader) loader.classList.add('hidden');
            return true;
        } catch (err) {
            console.error(`Failed switching to society ${slug}:`, err);
            if (loader) loader.classList.add('hidden');
            toast('Map Load Error', `Could not load ${target.name}.`, 'error');
            return false;
        }
    }

    // Quietly pre-warm remaining societies' vector JSONs into browser CacheStorage during idle
    // so switching between DHA Margalla Enclave, Bahria Enclave, Park View City & Margalla Orchards is instant (<100ms)
    let prewarmScheduled = false;
    function scheduleSocietyVectorPrewarm() {
        if (prewarmScheduled || !Array.isArray(mapsCatalog) || mapsCatalog.length <= 1) return;
        prewarmScheduled = true;
        const run = () => {
            const urls = [];
            for (const s of mapsCatalog) {
                if (!s || s.slug === activeSlug) continue;
                const base = '/' + String(s.assetBase || `assets/maps/${s.slug}`).replace(/^\/+/, '');
                urls.push(`${base}/meta.json`, `${base}/plots-compact.json`, `${base}/landuse-compact.json`, `${base}/labels.json`);
            }
            if (!urls.length) return;
            if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
                navigator.serviceWorker.controller.postMessage({ type: 'PREWARM_MAPS', urls });
            } else if ('caches' in window) {
                caches.open('kaghan-maps-v21').then((cache) => {
                    urls.forEach((u) => {
                        cache.match(u).then((hit) => {
                            if (!hit) fetch(u).then((res) => { if (res && res.ok) cache.put(u, res.clone()); }).catch(() => {});
                        }).catch(() => {});
                    });
                }).catch(() => {});
            }
        };
        const delayStart = () => {
            if (typeof window.requestIdleCallback === 'function') {
                window.requestIdleCallback(run, { timeout: 6000 });
            } else {
                setTimeout(run, 1500);
            }
        };
        setTimeout(delayStart, 2500);
    }

    // -------------------------------------------------------------------------
    // Bootstrap MapLibre GL + Multi-Society Vector Overlays + Firestore Sync
    // -------------------------------------------------------------------------
    async function bootstrap() {
        loadSavedPlots();
        if (window.KaghanSharedUI && window.KaghanSharedUI.marlaSqFt) {
            marlaSqFt = window.KaghanSharedUI.marlaSqFt;
        }

        const loader = document.getElementById('kp-boot-loader');
        const loaderTxt = document.getElementById('kp-boot-loader-text');
        const ssrState = (typeof window !== 'undefined' && window.__KAGHAN_SSR__) ? window.__KAGHAN_SSR__ : null;

        // Instant 0ms catalog hydration from Netlify SSR if present, else fast cached fetch
        if (ssrState && Array.isArray(ssrState.mapsCatalog) && ssrState.mapsCatalog.length) {
            mapsCatalog = ssrState.mapsCatalog;
        } else {
            try {
                const cat = await fetchJson(MAPS_CATALOG_URL);
                mapsCatalog = Array.isArray(cat.societies) ? cat.societies : [];
            } catch (e) {
                mapsCatalog = [{
                    slug: 'margalla-enclave', name: 'DHA Margalla Enclave', assetBase: 'assets/maps/margalla-enclave',
                    center: DEFAULT_CENTER, defaultZoom: DEFAULT_ZOOM, hasDims: true, hasCadRaster: true, badge: '9,727 CAD Plots'
                }];
            }
        }

        // Detect requested society from URL (/maps/:slug, ?map=..., ?society=..., SSR hint, or GPS bbox hit)
        const params = new URLSearchParams(window.location.search);
        const pathMatch = (window.location.pathname || '').match(/^\/maps\/([a-z0-9-]+)/i);
        const paramMap = (params.get('map') || params.get('society') || (pathMatch && pathMatch[1]) || (ssrState && ssrState.mapSlug) || '').toLowerCase().trim();
        const paramPlot = params.get('plot');
        const paramLat = parseFloat(params.get('lat'));
        const paramLng = parseFloat(params.get('lng'));

        let initialSlug = 'margalla-enclave';
        if (paramMap && mapsCatalog.some(s => s.slug === paramMap)) {
            initialSlug = paramMap;
        } else if (!isNaN(paramLat) && !isNaN(paramLng)) {
            const hitSoc = mapsCatalog.find(s => Array.isArray(s.bbox) &&
                paramLng >= s.bbox[0] - 0.005 && paramLng <= s.bbox[2] + 0.005 &&
                paramLat >= s.bbox[1] - 0.005 && paramLat <= s.bbox[3] + 0.005);
            if (hitSoc) initialSlug = hitSoc.slug;
        }

        const initCfg = mapsCatalog.find(s => s.slug === initialSlug) || mapsCatalog[0];
        activeSlug = initCfg.slug;
        activeSocietyCfg = initCfg;
        activeAssetBase = initCfg.assetBase || `assets/maps/${activeSlug}`;
        populateSocietySelectors();
        if (loaderTxt) loaderTxt.textContent = `Loading ${initCfg.name} (${initCfg.badge || 'vector map'})…`;

        const bundlePromise = loadSocietyBundle(activeSlug);

        const firestorePromise = (async () => {
            try {
                if (!window.KaghanDB) return { settings: {}, props: [], projects: [] };
                const [settings, props, projects] = await Promise.all([
                    window.KaghanDB.getSiteSettings ? window.KaghanDB.getSiteSettings() : Promise.resolve({}),
                    window.KaghanDB.getProperties ? window.KaghanDB.getProperties({ status: 'published' }) : Promise.resolve([]),
                    window.KaghanDB.getProjects ? window.KaghanDB.getProjects(true) : Promise.resolve([])
                ]);
                return { settings: settings || {}, props: Array.isArray(props) ? props : [], projects: Array.isArray(projects) ? projects : [] };
            } catch (e) {
                console.warn('Firestore fetch fallback on vector map:', e);
                return { settings: {}, props: [], projects: [] };
            }
        })();

        // Initialize MapLibre GL immediately centered on target society
        map = new maplibregl.Map({
            container: 'kp-vector-map',
            center: initCfg.center || DEFAULT_CENTER,
            zoom: initCfg.defaultZoom || DEFAULT_ZOOM,
            minZoom: 11,
            maxZoom: 20.5,
            pitchWithRotate: false,
            dragRotate: false,
            attributionControl: false,
            style: {
                version: 8,
                glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
                sources: {
                    'base-street': {
                        type: 'raster',
                        tiles: [
                            'https://mt0.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
                            'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
                            'https://mt2.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
                            'https://mt3.google.com/vt/lyrs=m&x={x}&y={y}&z={z}'
                        ],
                        tileSize: 256,
                        maxzoom: 20,
                        attribution: '© Google Maps'
                    },
                    'base-satellite': {
                        type: 'raster',
                        tiles: [
                            'https://mt0.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
                            'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
                            'https://mt2.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
                            'https://mt3.google.com/vt/lyrs=y&x={x}&y={y}&z={z}'
                        ],
                        tileSize: 256,
                        maxzoom: 20,
                        attribution: '© Google Satellite'
                    },
                    'cad-raster-16k': {
                        type: 'raster',
                        tiles: ['/assets/cad-tiles/margalla-enclave/geo/{z}/{x}/{y}.webp?v=3'],
                        tileSize: 256,
                        minzoom: 12,
                        maxzoom: 18,
                        bounds: [73.16301, 33.68003, 73.21013, 33.71602]
                    }
                },
                layers: [
                    { id: 'bg', type: 'background', paint: { 'background-color': '#E5E7EB' } },
                    { id: 'base-street', type: 'raster', source: 'base-street' },
                    { id: 'base-satellite', type: 'raster', source: 'base-satellite', layout: { visibility: 'none' } }
                ]
            }
        });

        const mapReady = new Promise(resolve => {
            if (map.isStyleLoaded()) {
                styleReady = true;
                resolve();
                return;
            }
            map.once('style.load', () => {
                styleReady = true;
                resolve();
            });
        });

        let initBundle;
        try {
            const [bundle] = await Promise.all([bundlePromise, mapReady]);
            initBundle = bundle;
            if (loaderTxt) loaderTxt.textContent = 'Rendering vector layers…';
        } catch (err) {
            console.error('Failed loading society vector overlay:', err);
            if (loaderTxt) loaderTxt.textContent = 'Could not load vector overlay files.';
            return;
        }

        const unpacked = initBundle.unpacked;
        const otherInit = buildOtherSocietiesGeoJSON();

        // Mount GPU Vector Sources & Layers onto MapLibre GL (tuned buffer & tolerance for fast 15K+ plot tiling)
        map.addSource('other-societies-poly', { type: 'geojson', data: otherInit.polys });
        map.addSource('other-societies-lbl', { type: 'geojson', data: otherInit.labels });
        map.addSource('society-canvas', { type: 'geojson', data: unpacked.canvasGeoJSON, maxzoom: 14, buffer: 32 });
        map.addSource('landuse', { type: 'geojson', data: unpacked.landuseGeoJSON, maxzoom: 15, buffer: 48, tolerance: 0.45 });
        map.addSource('plots', { type: 'geojson', data: unpacked.plotsGeoJSON, maxzoom: 15, buffer: 48, tolerance: 0.45 });
        map.addSource('plots-numbers', { type: 'geojson', data: unpacked.numbersGeoJSON, maxzoom: 15, buffer: 32 });
        map.addSource('selected-plot', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addSource('labels-streets', { type: 'geojson', data: unpacked.streetLabelsGeoJSON, maxzoom: 15, buffer: 48 });
        map.addSource('labels-poi', { type: 'geojson', data: unpacked.poiLabelsGeoJSON, maxzoom: 15, buffer: 48 });
        map.addSource('measure-source', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });

        // 0. Neighboring Societies Clickable Outlines (click to switch society!)
        map.addLayer({
            id: 'other-societies-fill',
            type: 'fill',
            source: 'other-societies-poly',
            paint: { 'fill-color': '#0B7A52', 'fill-opacity': 0.08 }
        });
        map.addLayer({
            id: 'other-societies-line',
            type: 'line',
            source: 'other-societies-poly',
            paint: { 'line-color': '#0B7A52', 'line-width': 2.2, 'line-dasharray': [4, 2.5], 'line-opacity': 0.85 }
        });
        map.addLayer({
            id: 'other-societies-label',
            type: 'symbol',
            source: 'other-societies-lbl',
            maxzoom: 16.5,
            layout: {
                'text-field': ['get', 'name'],
                'text-font': ['Noto Sans Bold'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 11, 11, 14, 13],
                'text-anchor': 'center',
                'text-allow-overlap': true
            },
            paint: {
                'text-color': '#065F46',
                'text-halo-color': 'rgba(255,255,255,0.96)',
                'text-halo-width': 2.2
            }
        });

        // 1. Clean society road-canvas (visible in Street mode)
        map.addLayer({
            id: 'society-canvas',
            type: 'fill',
            source: 'society-canvas',
            paint: { 'fill-color': '#F8FAFC', 'fill-opacity': 0.68 }
        });

        // 2. Land-use zones (Parks, Lakes, Greenbelts, Civic, Schools, Utilities)
        map.addLayer({
            id: 'landuse-fill',
            type: 'fill',
            source: 'landuse',
            paint: {
                'fill-color': [
                    'match', ['get', 'u'],
                    'park', '#5DEF5D',
                    'water', '#5DEFEF',
                    'green', '#C0E799',
                    'civic', '#EF5D5D',
                    'education', '#EFEF5D',
                    'utility', '#93E7B9',
                    '#E2E8F0'
                ],
                'fill-opacity': 0.88
            }
        });
        map.addLayer({
            id: 'landuse-outline',
            type: 'line',
            source: 'landuse',
            filter: ['==', ['get', 'u'], 'water'],
            paint: {
                'line-color': '#0284C7',
                'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.7, 17, 1.5],
                'line-opacity': 0.78
            }
        });

        // 3. All 9,727 Selectable Plot Polygons
        map.addLayer({
            id: 'plots-fill',
            type: 'fill',
            source: 'plots',
            paint: {
                'fill-color': [
                    'match', ['get', 'k'],
                    '5M', '#DB878E',
                    '8M', '#E2A384',
                    '10M', '#EFCA5D',
                    '1K', '#F7C0AD',
                    'COM', '#5DA5EF',
                    'APT', '#DFCFAD',
                    '#CBD5E1'
                ],
                'fill-opacity': 0.92
            }
        });

        // Crisp white borders between individual plots (starts at Z15 so overview Z13-14 renders 3x faster!)
        map.addLayer({
            id: 'plots-outline',
            type: 'line',
            source: 'plots',
            minzoom: 15.0,
            paint: {
                'line-color': '#FFFFFF',
                'line-width': ['interpolate', ['linear'], ['zoom'], 15, 0.5, 16.5, 0.9, 18.5, 1.4],
                'line-opacity': 0.95
            }
        });

        // Optional 16K Civil 3D Raster Sheet overlay (off by default)
        map.addLayer({
            id: 'cad-raster-16k',
            type: 'raster',
            source: 'cad-raster-16k',
            layout: { visibility: 'none' },
            paint: { 'raster-opacity': 0.9 }
        });

        // Selected Plot Highlight Halo + Bold Crisp Black Stroke (dedicated 1-feature source!)
        map.addLayer({
            id: 'plots-selected-halo',
            type: 'line',
            source: 'selected-plot',
            paint: {
                'line-color': '#FFFFFF',
                'line-width': 6.5,
                'line-opacity': 0.78
            }
        });
        map.addLayer({
            id: 'plots-selected-line',
            type: 'line',
            source: 'selected-plot',
            paint: {
                'line-color': '#0A0D12',
                'line-width': 3.2
            }
        });

        // 4. Rotated Amenity / Park / Mosque Labels
        map.addLayer({
            id: 'labels-landuse',
            type: 'symbol',
            source: 'labels-poi',
            minzoom: 13.5,
            layout: {
                'text-field': ['get', 't'],
                'text-font': ['Noto Sans Bold'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 9, 16, 11.5, 18, 13.5],
                'text-rotate': ['get', 'a'],
                'text-rotation-alignment': 'map',
                'text-allow-overlap': false,
                'text-padding': 4
            },
            paint: {
                'text-color': '#1E293B',
                'text-halo-color': 'rgba(255,255,255,0.92)',
                'text-halo-width': 1.4
            }
        });

        // 5. Rotated Street & Boulevard Labels
        map.addLayer({
            id: 'labels-streets',
            type: 'symbol',
            source: 'labels-streets',
            minzoom: 14.2,
            layout: {
                'text-field': ['get', 't'],
                'text-font': ['Noto Sans Bold'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 14.5, 9, 16.5, 11, 18.5, 13],
                'text-rotate': ['get', 'a'],
                'text-rotation-alignment': 'map',
                'text-allow-overlap': false,
                'text-padding': 6
            },
            paint: {
                'text-color': '#334155',
                'text-halo-color': 'rgba(255,255,255,0.95)',
                'text-halo-width': 1.5
            }
        });

        // 6. Rotated Plot Numbers inside every plot (appears cleanly from zoom 15.2+)
        map.addLayer({
            id: 'plots-numbers',
            type: 'symbol',
            source: 'plots-numbers',
            minzoom: 15.1,
            layout: {
                'text-field': ['get', 'n'],
                'text-font': ['Noto Sans Bold'],
                'text-size': ['interpolate', ['linear'], ['zoom'], 15.1, 7.5, 16.8, 10.5, 18.5, 13],
                'text-rotate': ['get', 'r'],
                'text-rotation-alignment': 'map',
                'text-allow-overlap': true,
                'text-ignore-placement': false,
                'text-padding': 1
            },
            paint: {
                'text-color': '#1E293B',
                'text-halo-color': 'rgba(255,255,255,0.55)',
                'text-halo-width': 0.8
            }
        });

        // 7. Measurement Layers
        map.addLayer({
            id: 'measure-fill',
            type: 'fill',
            source: 'measure-source',
            filter: ['==', ['get', 'kind'], 'poly'],
            paint: { 'fill-color': '#0B7A52', 'fill-opacity': 0.22 }
        });
        map.addLayer({
            id: 'measure-line',
            type: 'line',
            source: 'measure-source',
            filter: ['in', ['get', 'kind'], ['literal', ['line', 'poly']]],
            paint: { 'line-color': '#0B7A52', 'line-width': 2.8, 'line-dasharray': [3, 2] }
        });
        map.addLayer({
            id: 'measure-pts',
            type: 'circle',
            source: 'measure-source',
            filter: ['==', ['get', 'kind'], 'pt'],
            paint: { 'circle-radius': 5, 'circle-color': '#0B7A52', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2 }
        });

        // Hide boot loader and apply active society metadata/UI immediately!
        if (loader) loader.classList.add('hidden');
        applySocietyBundle(initBundle, { fit: false, clearPlot: false, updateUrl: false, skipSourcePush: true });
        bindMapInteractions();
        bindUiEvents();

        // Pre-warm the other 3 societies' vector JSONs into browser CacheStorage once initial render is idle
        map.once('idle', () => scheduleSocietyVectorPrewarm());

        // Process URL Deep-Link IMMEDIATELY without blocking on Firestore!
        let deepLinkHandled = false;

        if (params.get('sale') === '1') {
            toggleSaleMode(true);
        }
        if (paramPlot) {
            let found = plotBySid.get(paramPlot);
            if (!found) {
                const qLow = paramPlot.toLowerCase().replace(/^plot\s*#?/i, '');
                found = plotsList.find(r => r.n.toLowerCase() === qLow);
            }
            if (found) {
                deepLinkHandled = true;
                map.once('idle', () => selectPlot(found, { instant: true, minZoom: 17.5 }));
            }
        } else if (!isNaN(paramLat) && !isNaN(paramLng)) {
            deepLinkHandled = true;
            map.once('idle', () => {
                map.flyTo({ center: [paramLng, paramLat], zoom: 17.2, duration: 500 });
                const hit = plotsList.find(r => Math.abs(r.lng - paramLng) < 0.0005 && Math.abs(r.lat - paramLat) < 0.0005 && pointInRing(paramLng, paramLat, r.ring));
                if (hit) selectPlot(hit, { fly: false });
            });
        }

        // Hydrate live Firestore listings asynchronously in the background
        firestorePromise.then((fsData) => {
            allListings = fsData.props;
            sitePhone = (fsData.settings && fsData.settings.phone) || '';
            syncFirestoreListings();

            // Refresh open plot card if it turned out to be listed for sale!
            if (selectedPlot && listingBySid.has(selectedPlot.sid)) {
                selectPlot(selectedPlot, { fly: false });
            }

            // If URL had a listing slug not found in static plot IDs, switch society if needed and open it now
            if (paramPlot && !deepLinkHandled) {
                const listMatch = allListings.find(p =>
                    String(p.slug || p.id).toLowerCase() === paramPlot.toLowerCase() ||
                    String(p.plotNumber || '').toLowerCase() === paramPlot.toLowerCase()
                );
                if (listMatch) {
                    const c = getListingCoords(listMatch);
                    if (listMatch.mapSlug && listMatch.mapSlug !== activeSlug && mapsCatalog.some(s => s.slug === listMatch.mapSlug)) {
                        switchSociety(listMatch.mapSlug, { fit: false, clearPlot: false }).then(() => {
                            if (listMatch.plotSid && plotBySid.has(listMatch.plotSid)) {
                                selectPlot(plotBySid.get(listMatch.plotSid), { fly: true, minZoom: 17.4 });
                            } else if (c) {
                                openStandaloneListingCard(listMatch, c[0], c[1]);
                            }
                        });
                    } else if (c) {
                        openStandaloneListingCard(listMatch, c[0], c[1]);
                    }
                }
            }
        });
    }

    function bindMapInteractions() {
        // Hover highlight across 9,727 plots at 60 FPS
        map.on('mousemove', 'plots-fill', (e) => {
            if (measureMode !== 'none') return;
            map.getCanvas().style.cursor = 'pointer';
            if (e.features && e.features.length) {
                const nid = e.features[0].id;
                if (hoveredNumId !== null && hoveredNumId !== nid) {
                    map.setFeatureState({ source: 'plots', id: hoveredNumId }, { hover: false });
                }
                hoveredNumId = nid;
                map.setFeatureState({ source: 'plots', id: hoveredNumId }, { hover: true });
            }
        });

        map.on('mouseleave', 'plots-fill', () => {
            if (measureMode === 'none') map.getCanvas().style.cursor = '';
            if (hoveredNumId !== null) {
                map.setFeatureState({ source: 'plots', id: hoveredNumId }, { hover: false });
                hoveredNumId = null;
            }
        });

        // Hover pointer on neighboring society outlines
        map.on('mouseenter', 'other-societies-fill', () => { if (measureMode === 'none') map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', 'other-societies-fill', () => { if (measureMode === 'none' && hoveredNumId === null) map.getCanvas().style.cursor = ''; });

        // Click any plot polygon -> open rich Plot Card, OR click neighboring society -> switch directly to it!
        map.on('click', (e) => {
            if (measureMode !== 'none') {
                measurePts.push([e.lngLat.lng, e.lngLat.lat]);
                updateMeasureOverlay();
                return;
            }
            const feats = map.queryRenderedFeatures(e.point, { layers: ['plots-fill'] });
            if (feats && feats.length) {
                const sid = feats[0].properties.sid;
                const rec = plotBySid.get(sid);
                if (rec) {
                    const isZone = metaData && metaData.mode === 'vector-zones';
                    selectPlot(rec, { fly: map.getZoom() < (isZone ? 15.2 : 16.5), minZoom: isZone ? 15.5 : 16.8 });
                    return;
                }
            }
            const otherFeats = map.queryRenderedFeatures(e.point, { layers: ['other-societies-fill', 'other-societies-label'] });
            if (otherFeats && otherFeats.length) {
                const nextSlug = otherFeats[0].properties.slug;
                if (nextSlug && nextSlug !== activeSlug) {
                    switchSociety(nextSlug);
                }
            }
        });

        // Live coordinate readout & price pin zoom visibility
        const coordEl = document.getElementById('kp-live-coords');
        const updateHud = (lng, lat) => {
            if (coordEl && map) {
                coordEl.innerHTML = `<span>${lat.toFixed(5)}&deg; N, ${lng.toFixed(5)}&deg; E</span><span class="text-slate-400">Z${map.getZoom().toFixed(1)}</span>`;
            }
        };
        map.on('mousemove', e => updateHud(e.lngLat.lng, e.lngLat.lat));
        map.on('zoomend', () => {
            const c = map.getCenter();
            updateHud(c.lng, c.lat);
            updatePriceMarkerVisibility();
        });
    }

    function bindUiEvents() {
        // Site Nav Slide-down
        const nav = document.getElementById('kp-site-nav');
        document.getElementById('kp-menu-btn').addEventListener('click', () => nav.classList.toggle('hidden'));
        document.getElementById('kp-nav-close').addEventListener('click', () => nav.classList.add('hidden'));

        // Currency dropdown sync
        const curSel = document.getElementById('fm-currency');
        if (curSel && window.KaghanSharedUI) {
            curSel.value = window.KaghanSharedUI.currency || 'PKR';
            curSel.addEventListener('change', (e) => {
                window.KaghanSharedUI.setCurrency(e.target.value);
                rebuildPriceMarkers();
                if (selectedPlot) selectPlot(selectedPlot, { fly: false });
            });
        }

        // Search Box
        const sInp = document.getElementById('fm-search-input');
        const sBox = document.getElementById('fm-search-results');
        sInp.addEventListener('input', () => runSearch(sInp.value));
        sInp.addEventListener('focus', () => { if (sInp.value.trim()) runSearch(sInp.value); });
        sInp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const res = runSearch(sInp.value);
                if (res && res[0] && res[0].action) {
                    sBox.classList.add('hidden');
                    res[0].action();
                }
            } else if (e.key === 'Escape') {
                sBox.classList.add('hidden');
            }
        });
        document.getElementById('fm-search-clear').addEventListener('click', () => {
            sInp.value = '';
            sBox.classList.add('hidden');
            document.getElementById('fm-search-clear').classList.add('hidden');
        });
        document.addEventListener('click', (e) => {
            if (!e.target.closest('#fm-search-input') && !e.target.closest('#fm-search-results')) {
                sBox.classList.add('hidden');
            }
        });

        // Block Filter Selector
        document.getElementById('fm-block-select').addEventListener('change', (e) => {
            activeBlock = e.target.value || 'all';
            if (activeBlock === 'all' && metaData && metaData.bbox) {
                const [w, s, ea, n] = metaData.bbox;
                map.fitBounds([[w, s], [ea, n]], { padding: 40, duration: 700 });
            } else if (metaData && metaData.blocks) {
                const blk = metaData.blocks.find(b => b.id === activeBlock);
                if (blk) {
                    map.flyTo({ center: [blk.lon, blk.lat], zoom: 15.8, duration: 700 });
                }
            }
            if (sInp.value.trim()) runSearch(sInp.value);
        });

        // Society Switchers (Desktop + Mobile)
        const handleSocietyChange = (e) => {
            const val = e.target.value;
            if (mapsCatalog.some(s => s.slug === val)) {
                switchSociety(val);
            }
        };
        const deskSocSel = document.getElementById('fm-society-select');
        const mobSocSel = document.getElementById('fm-mob-society-select');
        if (deskSocSel) deskSocSel.addEventListener('change', handleSocietyChange);
        if (mobSocSel) mobSocSel.addEventListener('change', handleSocietyChange);

        // For Sale Toggle
        document.getElementById('fm-forsale-toggle').addEventListener('click', () => toggleSaleMode());

        // Plot Card Buttons
        document.getElementById('pc-close-btn').addEventListener('click', closePlotCard);
        document.getElementById('pc-dims-btn').addEventListener('click', () => {
            if (selectedPlot) openDimensionsModal(selectedPlot);
        });
        document.getElementById('dm-close-btn').addEventListener('click', () => {
            document.getElementById('kp-dims-modal').classList.add('hidden');
        });
        document.getElementById('dm-save-img').addEventListener('click', exportBlueprintPng);
        document.getElementById('dm-marla-toggle').addEventListener('click', () => {
            marlaSqFt = marlaSqFt === 225 ? 272.25 : 225;
            if (selectedPlot) openDimensionsModal(selectedPlot);
        });

        // Land History Accordion
        document.getElementById('pc-history-btn').addEventListener('click', () => {
            historyOpen = !historyOpen;
            const wrap = document.getElementById('pc-history-strip-wrap');
            const chev = document.getElementById('pc-history-chev');
            wrap.classList.toggle('hidden', !historyOpen);
            if (chev) chev.classList.toggle('rotate-180', historyOpen);
            document.getElementById('pc-history-btn').setAttribute('aria-expanded', String(historyOpen));
            if (historyOpen) {
                const strip = document.getElementById('pc-history-strip');
                requestAnimationFrame(() => { strip.scrollLeft = strip.scrollWidth; });
            }
        });

        // Share Plot Link
        document.getElementById('pc-share-btn').addEventListener('click', async () => {
            const url = window.location.href;
            try {
                if (navigator.share && selectedPlot) {
                    const socNm = (metaData && metaData.name) || 'Kaghan Properties';
                    await navigator.share({ title: `Plot No. ${selectedPlot.n} — ${socNm}`, url });
                    return;
                }
                await navigator.clipboard.writeText(url);
                toast('Plot Link Copied', 'Anyone opening this link zooms directly to this plot.', 'success');
            } catch (e) {
                toast('Share Plot Link', url, 'info');
            }
        });

        // Copy exact plot GPS coordinates
        const copyCoordsBtn = document.getElementById('pc-copy-coords');
        if (copyCoordsBtn) {
            copyCoordsBtn.addEventListener('click', async () => {
                if (!selectedPlot) return;
                const txt = `${selectedPlot.lat.toFixed(6)}, ${selectedPlot.lng.toFixed(6)}`;
                try {
                    await navigator.clipboard.writeText(txt);
                    toast('Coordinates Copied', `${txt} copied to clipboard.`, 'success');
                } catch (e) {
                    toast('GPS Coordinates', txt, 'info');
                }
            });
        }

        // Save / Bookmark Plot
        document.getElementById('pc-save-btn').addEventListener('click', () => {
            if (!selectedPlot) return;
            if (savedPlotSids.has(selectedPlot.sid)) {
                savedPlotSids.delete(selectedPlot.sid);
                toast('Removed from Saved', `Plot No. ${selectedPlot.n} removed.`, 'info');
            } else {
                savedPlotSids.add(selectedPlot.sid);
                toast('Plot Saved', `Plot No. ${selectedPlot.n} bookmarked on this device.`, 'success');
            }
            persistSavedPlots();
            updateSaveIconState(selectedPlot.sid);
            renderSavedPlotsList();
        });

        // Map Key Panel
        const mkPanel = document.getElementById('kp-mapkey-panel');
        const mkBtn = document.getElementById('kp-mapkey-btn');
        const mkChev = document.getElementById('kp-mapkey-chev');
        const toggleMapKey = () => {
            const isOpen = mkPanel.classList.toggle('hidden') === false;
            mkBtn.setAttribute('aria-expanded', String(isOpen));
            if (mkChev) mkChev.classList.toggle('rotate-180', isOpen);
        };
        mkBtn.addEventListener('click', toggleMapKey);
        document.getElementById('mk-close-btn').addEventListener('click', toggleMapKey);
        document.getElementById('mk-clear-filter').addEventListener('click', () => {
            activeClassFilter = null;
            document.getElementById('mk-clear-filter').classList.add('hidden');
            buildMapKeyLegend();
            applyMapVisualState();
        });

        // Info Modal
        const infoModal = document.getElementById('kp-info-modal');
        document.getElementById('kp-info-btn').addEventListener('click', () => infoModal.classList.toggle('hidden'));
        document.getElementById('kp-info-close').addEventListener('click', () => infoModal.classList.add('hidden'));

        // Sliders Popover (Map Opacity + Wayback Year + GIS Tools)
        const slPanel = document.getElementById('kp-sliders-panel');
        const slBtn = document.getElementById('kp-sliders-btn');
        const slChev = document.getElementById('kp-sliders-chev');
        const toggleSliders = () => {
            const isOpen = slPanel.classList.toggle('hidden') === false;
            slBtn.setAttribute('aria-expanded', String(isOpen));
            if (slChev) slChev.classList.toggle('rotate-180', isOpen);
        };
        slBtn.addEventListener('click', toggleSliders);
        document.getElementById('sl-close-btn').addEventListener('click', toggleSliders);

        document.getElementById('sl-opacity').addEventListener('input', (e) => {
            const v = Number(e.target.value);
            mapOpacity = v / 100;
            document.getElementById('sl-opacity-val').textContent = `${v}%`;
            applyMapVisualState();
        });

        document.getElementById('sl-year').addEventListener('input', (e) => {
            setWaybackIndex(Number(e.target.value));
        });

        // GIS Tools inside Sliders popover
        document.getElementById('tool-ruler-dist').addEventListener('click', () => setMeasureMode('distance'));
        document.getElementById('tool-ruler-area').addEventListener('click', () => setMeasureMode('area'));
        document.getElementById('measure-undo-btn').addEventListener('click', () => { measurePts.pop(); updateMeasureOverlay(); });
        document.getElementById('measure-clear-btn').addEventListener('click', () => { measurePts = []; updateMeasureOverlay(); });
        document.getElementById('measure-done-btn').addEventListener('click', () => setMeasureMode('none'));

        document.getElementById('tool-cad-raster').addEventListener('click', (e) => {
            cadRasterOn = !cadRasterOn;
            e.currentTarget.classList.toggle('bg-[#0B7A52]', cadRasterOn);
            e.currentTarget.classList.toggle('text-white', cadRasterOn);
            applyMapVisualState();
        });

        const savedModal = document.getElementById('kp-saved-modal');
        document.getElementById('tool-saved-plots').addEventListener('click', () => {
            renderSavedPlotsList();
            savedModal.classList.toggle('hidden');
        });
        document.getElementById('kp-saved-close').addEventListener('click', () => savedModal.classList.add('hidden'));

        // Zoom & Reset Controls
        document.getElementById('tool-zoom-in').addEventListener('click', () => map.zoomIn({ duration: 250 }));
        document.getElementById('tool-zoom-out').addEventListener('click', () => map.zoomOut({ duration: 250 }));
        document.getElementById('tool-fit-society').addEventListener('click', () => {
            if (metaData && metaData.bbox) {
                const [w, s, ea, n] = metaData.bbox;
                map.fitBounds([[w, s], [ea, n]], { padding: 40, duration: 700 });
            } else {
                map.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, duration: 700 });
            }
        });

        // Satellite / Street Thumbnail Switcher
        document.getElementById('kp-basemap-toggle').addEventListener('click', () => {
            basemapMode = basemapMode === 'satellite' ? 'street' : 'satellite';
            applyMapVisualState();
        });

        // Keyboard Escape closes open modals cleanly
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                const dm = document.getElementById('kp-dims-modal');
                if (dm && !dm.classList.contains('hidden')) {
                    dm.classList.add('hidden');
                } else if (!nav.classList.contains('hidden')) {
                    nav.classList.add('hidden');
                } else if (measureMode !== 'none') {
                    setMeasureMode('none');
                }
            }
        });
    }

    // Public API for console / external hooks
    window.KaghanFullMap = {
        switchSociety,
        getSocieties: () => mapsCatalog.map(s => ({ slug: s.slug, name: s.name, plots: s.plots, mode: s.mode })),
        selectPlotBySid: (sid) => {
            const rec = plotBySid.get(sid);
            if (rec) selectPlot(rec, { fly: true, minZoom: 17.5 });
        },
        setBasemap: (mode) => {
            basemapMode = mode === 'satellite' ? 'satellite' : 'street';
            applyMapVisualState();
        },
        toggleSaleMode,
        getStats: () => ({
            activeSlug,
            societyName: metaData ? metaData.name : '',
            totalPlots: plotsList.length,
            forSalePlots: listingBySid.size + unmatchedListings.length,
            selectedSid: selectedPlot ? selectedPlot.sid : null
        })
    };

    document.addEventListener('DOMContentLoaded', bootstrap);
})();
