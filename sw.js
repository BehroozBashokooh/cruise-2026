/* جزیره‌گرد service worker: app shell cache-first; map tiles & photos cached as viewed */
const V = 'jg-2026-12-18a';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'data.js', 'islands.js', 'geo.js', 'maps.js', 'manifest.webmanifest',
  'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/images/marker-icon.png', 'vendor/images/marker-shadow.png', 'vendor/images/layers.png',
  'fonts/vazirmatn-arabic-400-normal.woff2', 'fonts/vazirmatn-arabic-700-normal.woff2', 'fonts/vazirmatn-arabic-800-normal.woff2',
  'fonts/vazirmatn-latin-400-normal.woff2', 'fonts/vazirmatn-latin-700-normal.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
const TILES = 'jg-tiles', PHOTOS = 'jg-photos', MAX_TILES = 9000;
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('jg-2') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
async function trim(name, max) { const c = await caches.open(name); const ks = await c.keys(); for (let i = 0; i < ks.length - max; i++) await c.delete(ks[i]); }
async function runtime(req, name) {
  const c = await caches.open(name);
  const hit = await c.match(req, { ignoreVary: true });
  const net = fetch(req).then(r => { if (r && (r.ok || r.type === 'opaque')) { c.put(req, r.clone()); if (name === TILES && Math.random() < .01) trim(TILES, MAX_TILES); } return r; }).catch(() => hit);
  return hit || net;
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.hostname === 'tile.openstreetmap.org') { e.respondWith(runtime(e.request, TILES)); return; }
  if (u.hostname === 'upload.wikimedia.org') { e.respondWith(runtime(e.request, PHOTOS)); return; }
  if (u.origin === location.origin) {
    // network first (so updates show up right away), cached copy when offline or slow
    e.respondWith((async () => {
      const cache = await caches.open(V);
      try {
        const r = await Promise.race([fetch(e.request, { cache: 'no-cache' }), new Promise((_, rej) => setTimeout(() => rej('slow'), 4000))]);
        if (r && r.ok) cache.put(e.request, r.clone());
        return r;
      } catch (err) {
        return (await cache.match(e.request, { ignoreSearch: true })) || (await cache.match('index.html'));
      }
    })());
  }
});
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then(cs => cs.length ? cs[0].focus() : self.clients.openWindow('./'))); });
