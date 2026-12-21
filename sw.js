// Overpass: keeps the app working offline. The deploy workflow stamps VERSION, so every deploy refreshes the cache.
// The same build id goes into index.html and app.js; app.js reloads once if the two ever come from different versions.
const VERSION = 'overpass-__BUILD__';
const FILES = ['./', 'index.html', 'app.js', 'engine.js', 'lib.js', 'proj4.js', 'leaflet.css', 'world.json', 'places.csv', 'plans.csv', 'manifest.webmanifest',
  'fonts/archivo-latin.woff2', 'fonts/archivo-latin-ext.woff2', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url); if (r.method !== 'GET' || u.origin !== location.origin) return;
  const key = new Request(new URL(u.pathname, location.origin));            // one cache entry per file, whatever the query
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(key);
    const net = fetch(new Request(u.href, { cache: 'no-cache', credentials: 'same-origin' })).then(   // check with the server, never the browser's own cache
      res => { if (res.ok) c.put(key, res.clone()); return res; });
    if (u.pathname.endsWith('/plans.csv')) return net.catch(() => hit || Response.error());   // plans: newest first, cache when offline
    return hit || net;                                                                      // app files: cached copy, refreshed in the background
  }));
});
