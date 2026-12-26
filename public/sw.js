// v83 — Nuevo logo corporativo integrado: transporte & contabilidad
const CACHE_NAME = 'contamedina-v244';

// All app shell files to pre-cache on install
const SHELL = [
    './',
    './index.html',
    './styles.css?v=166',
    './receipt-scan.css?v=6',
    './distribution.css?v=5',
    './balance-gauge.css?v=7',
    './record-detail.css?v=3',
    './payments.css?v=1',
    './sidebar.css?v=5',
    './card.css?v=14',
    './bank.css?v=24',
    './insights.css?v=1',
    './web.css?v=8',
    './fonts/source-sans-3.woff2',
    './fonts/exo-2.woff2',
    './fonts/iconos.woff2?v=1',
    './firebase-config.js',
    './escenas.js?v=73',
    './app.js?v=171',
    './yei-activo.webp',
    './yei-preocupado.webp',
    './yei-descanso.webp',
    './payments.js?v=7',
    './apple-pay.js?v=3',
    './distribution.js?v=8',
    './balance-gauge.js?v=7',
    './record-detail.js?v=3',
    './receipt-scan.js?v=9',
    './ui-controls.js?v=1',
    './mobile-shell.js?v=106',
    './card.js?v=19',
    './report.js?v=3',
    './fixed.js?v=2',
    './ask.js?v=2',
    './web.js?v=4',
    './fonts/report-regular.ttf',
    './fonts/report-bold.ttf',
    './fonts/report-title.ttf',
    './logos/applepay.webp',
    './logos/banbif.webp',
    './logos/bbva.webp',
    './logos/bcp.webp',
    './logos/cajaarequipa.webp',
    './logos/cajahuancayo.webp',
    './logos/efectivo.webp',
    './logos/interbank.webp',
    './logos/mibanco.webp',
    './logos/nacion.webp',
    './logos/pichincha.webp',
    './logos/plin.webp',
    './logos/scotiabank.webp',
    './logos/yape.webp',
    './icon.svg?v=2',
    './icon.png?v=2',
    './icon-192.png?v=2',
    './manifest.json?v=3',
];

// External CDN resources to cache on first use
const CDN_HOSTS = [
    'cdn.jsdelivr.net',
    'cdnjs.cloudflare.com',
    'www.gstatic.com',
];

// ====== INSTALL — pre-cache app shell ======
self.addEventListener('install', (e) => {
    self.skipWaiting(); // Activate immediately
    e.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return cache.addAll(SHELL);
        }).catch(err => console.warn('[SW] Pre-cache partial failure:', err))
    );
});

// ====== ACTIVATE — remove old caches ======
self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((k) => k !== CACHE_NAME)
                    .map((k) => caches.delete(k))
            )
        ).then(() => self.clients.claim())
    );
});

// ====== FETCH — smart routing strategy ======
self.addEventListener('fetch', (e) => {
    const { request } = e;

    // Skip non-GET requests (Firebase writes, etc.)
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.origin === self.location.origin &&
        (request.headers.has('Authorization') || url.pathname.startsWith('/api/apple-pay')
        || url.pathname.startsWith('/api/yape-shortcut') || url.pathname.startsWith('/api/comprobantes/yape~')
        || url.pathname === '/guardado.html' || url.pathname.endsWith('.shortcut'))) return;

    // 1. Firebase Realtime DB & Auth — Network only (real-time data must be fresh)
    if (url.hostname.includes('firebaseio.com') ||
        url.hostname.includes('firebase.com') ||
        url.hostname.includes('googleapis.com') && url.pathname.includes('identitytoolkit')) {
        e.respondWith(fetch(request));
        return;
    }

    // 2. CDN Resources (Chart.js, jsPDF) — Stale-While-Revalidate
    const isCDN = CDN_HOSTS.some(h => url.hostname.includes(h));
    if (isCDN) {
        e.respondWith(
            caches.open(CACHE_NAME).then(async (cache) => {
                const cached = await cache.match(request);
                const fetchPromise = fetch(request).then((res) => {
                    if (res.ok) cache.put(request, res.clone());
                    return res;
                }).catch(() => null);
                return cached || fetchPromise;
            })
        );
        return;
    }

    // 2.2 Comprobantes de Drive (/api/comprobantes/:id) — Cache-First (los fileId son inmutables)
    if (url.pathname.startsWith('/api/comprobantes/')) {
        e.respondWith(
            caches.open('contamedina-comprobantes-v1').then(async (cache) => {
                const cached = await cache.match(request);
                if (cached) return cached;
                try {
                    const res = await fetch(request);
                    if (res && res.ok) {
                        cache.put(request, res.clone());
                    }
                    return res;
                } catch (err) {
                    return cached || new Response('Error cargando comprobante', { status: 502 });
                }
            })
        );
        return;
    }

    // 2.5 Localhost live development — Network-first
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
        e.respondWith(
            fetch(request).then((res) => {
                if (res && res.ok) {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then(c => c.put(request, clone));
                }
                return res;
            }).catch(() => caches.match(request))
        );
        return;
    }

    // 2.8 Página de inicio — la copia guardada abre al instante y se renueva por detrás.
    // Una versión publicada cambia CACHE_NAME: este archivo se reinstala y la app recarga sola.
    if (request.mode === 'navigate') {
        const home = url.origin === self.location.origin && (url.pathname === '/' || url.pathname === '/index.html');
        const fresh = caches.open(CACHE_NAME).then(async cache => {
            const res = await fetch(request);
            if (home && res.ok && !res.redirected) await cache.put('./index.html', res.clone());
            return res;
        });
        if (home) e.waitUntil(fresh.catch(() => {}));
        e.respondWith((async () => {
            const saved = await caches.match('./index.html', { cacheName: CACHE_NAME });
            if (home && saved) return saved;
            try { return await fresh; } catch (err) {
                return saved || new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
            }
        })());
        return;
    }

    // 3. App Shell (HTML, CSS, JS, icons) — Cache-First, then network update
    e.respondWith(
        caches.open(CACHE_NAME).then(async (cache) => {
            const cached = await cache.match(request);
            const fetchPromise = fetch(request).then((res) => {
                if (res && res.ok) cache.put(request, res.clone());
                return res;
            }).catch(() => null);

            // Return cached immediately if available; update in background
            if (cached) {
                fetchPromise.catch(() => {}); // Update silently
                return cached;
            }

            // No cache — try network, fallback to index.html for navigation
            const networkRes = await fetchPromise;
            if (networkRes) return networkRes;

            // Offline fallback: serve index.html for HTML navigation requests
            if (request.headers.get('accept')?.includes('text/html')) {
                return cache.match('./index.html');
            }

            return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
        })
    );
});

// ====== BACKGROUND SYNC (if supported) ======
// This fires when the device reconnects after being offline
self.addEventListener('sync', (e) => {
    if (e.tag === 'sync-expenses') {
        console.log('[SW] Background sync triggered — reconnected!');
        // The app's own Firebase listener will sync when it comes back online
        // Notify all open clients to re-sync
        e.waitUntil(
            self.clients.matchAll().then((clients) => {
                clients.forEach(client => client.postMessage({ type: 'BACK_ONLINE' }));
            })
        );
    }
});
