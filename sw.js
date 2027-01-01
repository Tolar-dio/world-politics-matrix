/* Offline support. Fresh first: everything comes from the network when there is one, and the last
   copy seen is used when there isn't (or when the network takes too long). Libraries never change
   under the same name, so those come from the cache. */
const CACHE = 'wpm-1';
const CORE = ['./', 'news.html', 'data/index.json', 'data/world.topo.json', 'data/military.json', 'data/news.json', 'data/threads.json', 'data/tours.json', 'data/outlook.json', 'data/many.json'];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(CORE.map((u) => c.add(u)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (ev) => {
  ev.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (url.origin !== location.origin && !font) return; // live feeds and market odds are never cached
  const key = url.origin === location.origin ? url.origin + url.pathname : req.url;
  const put = (res) => { if (res && (res.ok || res.type === 'opaque')) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); } return res; };

  if (font || url.pathname.includes('/vendor/')) {
    ev.respondWith(caches.match(key).then((hit) => hit || fetch(req).then(put)));
    return;
  }
  ev.respondWith((async () => {
    const net = fetch(req).then(put);
    const hit = await caches.match(key);
    if (!hit) return net;
    const slow = new Promise((resolve) => { setTimeout(() => resolve(hit), 5000); });
    return Promise.race([net.catch(() => hit), slow]);
  })());
});
