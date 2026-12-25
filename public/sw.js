// Keeps the app shell available offline. Game data always comes from the network.
const CACHE = 'laojie-2';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icons/192.png'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Every build has new hashed names, so drop files the current page no longer mentions.
async function prune(cache, page) {
  const html = await page.text();
  for (const req of await cache.keys()) {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith('/assets/') && !html.includes(pathname)) await cache.delete(req);
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || /^\/(api|ws)\//.test(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(request);
        if (res.ok) {
          const copy = res.clone(), look = res.clone();
          event.waitUntil(cache.put('/', copy).then(() => prune(cache, look)));
        }
        return res;
      } catch {
        return (await cache.match('/')) ?? Response.error();
      }
    })());
    return;
  }

  // Hashed assets never change, so the first copy is good forever.
  if (/^\/(assets|icons)\//.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(request);
      if (hit) return hit;
      const res = await fetch(request);
      if (res.ok) event.waitUntil(cache.put(request, res.clone()));
      return res;
    })());
  }
});
