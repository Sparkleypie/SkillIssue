// Keeps the app shell available offline. Scores always come live from the server.
const CACHE = 'skillissue-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil((async () => {
    // The first visit loads before this worker is in charge, so store that page and its files now.
    const cache = await caches.open(CACHE);
    const page = await fetch('/', { cache: 'no-cache' });
    const html = await page.clone().text();
    await cache.put('/', page);
    await cache.addAll([...html.matchAll(/"(\/assets\/[^"]+)"/g)].map(([, file]) => file));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener('push', (event) => {
  const { title, body, url, tag } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, {
    body, tag, renotify: true, icon: '/icons/icon-192.png', data: { url }
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { url } = event.notification.data;
  event.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: 'window' });
    if (!page) return self.clients.openWindow(url);
    // Not a page load, that would throw away whatever was being typed.
    page.postMessage({ open: url });
    return page.focus();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  // Every page is the same app shell, so they share one cache entry.
  const key = request.mode === 'navigate' ? '/' : request;

  if (url.pathname.startsWith('/assets/')) {
    // File names contain a content hash: once cached, always right.
    event.respondWith((async () => (await caches.match(key)) ?? fetchAndStore(request, key))());
  } else {
    event.respondWith(fetchAndStore(request, key).catch(async () => (await caches.match(key)) ?? Response.error()));
  }
});

async function fetchAndStore(request, key) {
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(key, response.clone());
  }
  return response;
}
