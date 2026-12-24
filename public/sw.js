// Keeps a copy of the app itself (not its data) so it opens without a connection.
// The network is always tried first, so a new version is picked up as soon as there is one;
// the kept copy is used when the network fails or takes too long.
const CACHE = 'app-v2';
const FILES = ['/', '/app.js', '/offline.js', '/theme.js', '/app.css', '/xlsx.js', '/icon.svg', '/manifest.webmanifest'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(Promise.all([
  self.clients.claim(), caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
])));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const key = e.request.mode === 'navigate' ? '/' : url.pathname;
  const fresh = caches.open(CACHE).then((cache) => fetch(e.request).then((res) => {
    if (res.ok) cache.put(key, res.clone());
    return res;
  }));
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith(caches.match(key).then((kept) => (kept
    ? Promise.race([fresh.catch(() => kept), new Promise((done) => setTimeout(() => done(kept), 4000))])
    : fresh)));
});
