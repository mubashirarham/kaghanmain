// Kaghan Properties — Multi-Tier Browser Cache Service Worker (v21)
// Instant 0ms repeat loads for ALL 37,003 vector plots, CAD tiles, blueprint shards,
// CSS/JS bundles, images, Durable API responses, and Netlify SSR HTML pages.

const STATIC_CACHE = 'kaghan-static-v21';
const HTML_CACHE = 'kaghan-html-v21';
const IMAGE_CACHE = 'kaghan-images-v21';
const MAPS_CACHE = 'kaghan-maps-v21';
const TILES_CACHE = 'kaghan-tiles-v21';
const API_CACHE = 'kaghan-api-v21';
const VALID_CACHES = new Set([STATIC_CACHE, HTML_CACHE, IMAGE_CACHE, MAPS_CACHE, TILES_CACHE, API_CACHE]);

const PRECACHE_ASSETS = [
  '/assets/css/style.css',
  '/assets/js/db.js',
  '/assets/js/shared.js',
  '/assets/js/plot-map.js',
  '/assets/js/spatial-explorer.js',
  '/assets/js/full-map.js',
  '/assets/images/logo.png',
  '/assets/maps/maps.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) =>
      Promise.allSettled(PRECACHE_ASSETS.map(url => cache.add(url).catch(() => {})))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((k) => (!VALID_CACHES.has(k) ? caches.delete(k) : Promise.resolve()))))
      .then(() => self.clients.claim())
  );
});

// Optional background pre-warming of vector map JSON files initiated during browser idle
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'PREWARM_MAPS' || !Array.isArray(data.urls)) return;
  event.waitUntil(
    caches.open(MAPS_CACHE).then((cache) =>
      Promise.allSettled(
        data.urls.slice(0, 20).map(async (rawUrl) => {
          try {
            const u = new URL(rawUrl, self.location.origin);
            if (u.origin !== self.location.origin || !u.pathname.startsWith('/assets/maps/')) return;
            const hit = await cache.match(u.href);
            if (hit) return;
            const res = await fetch(u.href, { credentials: 'same-origin' });
            if (res && res.status === 200 && res.type === 'basic') {
              await cache.put(u.href, res.clone());
            }
          } catch (e) {}
        })
      )
    )
  );
});

// Helper: Stale-While-Revalidate (returns cached response immediately, refreshes cache in background)
function staleWhileRevalidate(cacheName, request, event) {
  return caches.open(cacheName).then((cache) =>
    cache.match(request).then((cached) => {
      const netPromise = fetch(request).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          cache.put(request, res.clone()).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      if (cached) {
        if (event && event.waitUntil) event.waitUntil(netPromise.catch(() => {}));
        return cached;
      }
      return netPromise;
    })
  );
}

// Helper: Cache-First (0ms disk hit for immutable vector plots, blueprint shards, CAD tiles & images)
function cacheFirst(cacheName, request) {
  return caches.open(cacheName).then((cache) =>
    cache.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          cache.put(request, res.clone()).catch(() => {});
        }
        return res;
      });
    })
  );
}

// Helper: Fast Network-First with 1.5s timeout fallback to cached SSR HTML
function fastNetworkFirstHtml(request) {
  return caches.open(HTML_CACHE).then((cache) =>
    cache.match(request).then((cached) => {
      const netPromise = fetch(request).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          cache.put(request, res.clone()).catch(() => {});
        }
        return res;
      });

      if (!cached) {
        return netPromise.catch(() => cache.match('/'));
      }

      // Race live Netlify Edge SSR against 1500ms budget; on slow mobile networks, serve cached SSR immediately
      return new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(cached);
          }
        }, 1500);
        netPromise.then((res) => {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            resolve(res);
          }
        }).catch(() => {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            resolve(cached);
          }
        });
      });
    })
  );
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // Never intercept cross-origin APIs (Firebase, Cloudinary, Google/Esri tiles), Admin, Functions, or Range/Video streams
  if (url.origin !== self.location.origin ||
      url.pathname.startsWith('/admin') ||
      url.pathname.startsWith('/.netlify/') ||
      url.pathname.endsWith('.mp4') ||
      url.pathname.endsWith('.pdf') ||
      event.request.headers.has('range')) {
    return;
  }

  // 1. Vector Maps, Plot Geometries, Land-Use Layers, Labels & Blueprint Dimension Shards
  if (url.pathname.startsWith('/assets/maps/')) {
    if (url.pathname.endsWith('/maps.json')) {
      event.respondWith(staleWhileRevalidate(MAPS_CACHE, event.request, event));
    } else {
      event.respondWith(cacheFirst(MAPS_CACHE, event.request));
    }
    return;
  }

  // 2. 16K CAD WebP Raster Tiles (immutable — instant 0ms pan/zoom)
  if (url.pathname.startsWith('/assets/cad-tiles/')) {
    event.respondWith(cacheFirst(TILES_CACHE, event.request));
    return;
  }

  // 3. Build-On-Demand Durable Live API (/api/live-data, /api/plot-pins)
  if (url.pathname === '/api/live-data' || url.pathname === '/api/plot-pins') {
    event.respondWith(staleWhileRevalidate(API_CACHE, event.request, event));
    return;
  }

  // 4. Images & icons (Cache-First, 0ms repeat loads)
  if (url.pathname.startsWith('/assets/images/') || /\.(png|jpg|jpeg|webp|svg|ico)$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(IMAGE_CACHE, event.request));
    return;
  }

  // 5. CSS & JS assets (Stale-While-Revalidate — instant 0ms load + silent refresh on deploy)
  if (url.pathname.startsWith('/assets/css/') || url.pathname.startsWith('/assets/js/')) {
    event.respondWith(staleWhileRevalidate(STATIC_CACHE, event.request, event));
    return;
  }

  // 6. Netlify SSR HTML pages (Fast Network-First backed by Durable Edge Cache + 1.5s fallback to cached HTML)
  const isHtml = (event.request.headers.get('accept') || '').includes('text/html') ||
                 url.pathname === '/' ||
                 url.pathname === '/map' ||
                 url.pathname.startsWith('/maps/') ||
                 url.pathname.endsWith('.html');
  if (isHtml) {
    event.respondWith(fastNetworkFirstHtml(event.request));
  }
});
