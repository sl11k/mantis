// Opens without internet after the first visit. Network first, so updates arrive when online.
const CACHE = 'mantis-simple-1';
const FILES = ['./', 'index.html', 'style.css', 'core.js', 'link.js', 'app.js', 'device.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'];
const FONTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((k) => Promise.all(k.filter((n) => n.startsWith('mantis-') && n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url), font = FONTS.includes(url.origin);
  if (e.request.method !== 'GET' || (!font && url.origin !== location.origin)) return;
  const net = () => fetch(e.request).then((r) => {
    if (r.ok || r.type === 'opaque') { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  });
  e.respondWith(font ? caches.match(e.request).then((hit) => hit || net())
    : net().catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
