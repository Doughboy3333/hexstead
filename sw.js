// Network-first service worker: always fetch the latest version when online, fall back to cache offline.
const CACHE = 'hexstead-v27';
const SHELL = ['./', 'index.html', 'css/style.css', 'js/app.js', 'js/engine.js', 'js/board.js', 'js/ai.js', 'js/render.js', 'js/fx.js', 'js/net.js', 'js/artmap.js', 'vendor/peerjs.min.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/maskable-512.png'];
// Painted art is precached and served cache-first (it only changes with a new CACHE name).
async function precache() {
  const c = await caches.open(CACHE);
  await c.addAll(SHELL).catch(() => {});
  try {
    const map = await (await fetch('js/artmap.js', { cache: 'no-cache' })).text();
    const names = [...map.matchAll(/"([a-z0-9_]+)":\[/g)].map(m => `art/${m[1]}.webp`);
    await c.addAll(names);
  } catch (e) {}
}
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(precache()); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (new URL(req.url).pathname.includes('/art/')) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => { if (res.ok) { const cl = res.clone(); caches.open(CACHE).then(c => c.put(req, cl)); } return res; })));
    return;
  }
  e.respondWith((async () => {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 4000);
      const res = await fetch(req, { cache: 'no-cache', signal: ctl.signal });
      clearTimeout(t);
      if (res.ok) { const c = await caches.open(CACHE); c.put(req, res.clone()); }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('index.html');
      throw err;
    }
  })());
});
