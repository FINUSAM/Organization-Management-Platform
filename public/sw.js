// Keeps a copy of the app itself (not its data) on the device, and opens the app from that copy,
// so it starts at once and works without a connection. A newer version is downloaded in the
// background each time the app is opened or brought back to the front (the page asks for it), and the page
// is told when it is ready.
const CACHE = 'app-v14';
const FILES = ['/', '/app.js', '/offline.js', '/theme.js', '/app.css', '/xlsx.js', '/icon.svg', '/manifest.webmanifest', '/posters.js', '/poster-art.js', '/qr.js'];
const FONTS = 'fonts-v1'; // the letters for posters, kept as they are used

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
  // Where the browser can, it hands over the kept files without even starting this worker, which is what
  // takes the time when the app is opened cold. Elsewhere the fetch handler below does the same job.
  try {
    e.addRoutes?.(FILES.map((f) => ({ condition: { urlPattern: new URLPattern({ pathname: f }), requestMethod: 'GET' }, source: { cacheName: CACHE } })))?.catch(() => {});
  } catch { /* no routes in this browser */ }
});
self.addEventListener('activate', (e) => e.waitUntil(Promise.all([
  self.clients.claim(), caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== FONTS).map((k) => caches.delete(k)))),
])));

// Downloads every file again and swaps them in only when all of them arrived and something changed,
// so the kept copy is never a mix of two versions.
let checking = null;
function refresh() {
  return checking ||= (async () => {
    const cache = await caches.open(CACHE);
    const fresh = await Promise.all(FILES.map((f) => fetch(f, { cache: 'no-cache' })));
    if (fresh.some((r) => !r.ok)) return;
    const [now, kept] = await Promise.all([
      Promise.all(fresh.map((r) => r.clone().text())),
      Promise.all(FILES.map(async (f) => (await cache.match(f))?.text())),
    ]);
    if (now.every((text, i) => text === kept[i])) return;
    await Promise.all(FILES.map((f, i) => cache.put(f, fresh[i])));
    for (const page of await self.clients.matchAll()) page.postMessage('updated');
  })().catch(() => {}).finally(() => { checking = null; });
}
self.addEventListener('message', (e) => { if (e.data === 'check') e.waitUntil(refresh()); });

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/fonts/')) {
    return e.respondWith(caches.open(FONTS).then(async (cache) => await cache.match(e.request) || fetch(e.request).then((r) => { if (r.ok) cache.put(e.request, r.clone()); return r; })));
  }
  const key = e.request.mode === 'navigate' ? '/' : url.pathname;
  if (!FILES.includes(key)) return;
  e.respondWith(caches.open(CACHE).then((cache) => cache.match(key)).then((kept) => kept || fetch(e.request)));
});
