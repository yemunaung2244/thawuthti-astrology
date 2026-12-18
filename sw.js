// Keep the installed calculator usable offline without caching records or archive pages.
const CACHE = 'thawuthti-shell-v1';
const HOME = new URL('./', self.registration.scope).href;
const INDEX = new URL('index.html', HOME).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await fetch(HOME, {cache: 'reload'});
    if (!isApp(response)) throw new Error('Calculator page not available for offline use');
    const cache = await caches.open(CACHE);
    await cache.put(HOME, response);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('thawuthti-shell-') && name !== CACHE)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

function isApp(response) {
  return response.ok && response.type !== 'opaque' && !response.redirected &&
    (response.url === HOME || response.url === INDEX ||
     (response.url && [HOME, INDEX].includes(response.url.split('?')[0]))) &&
    (response.headers.get('content-type') || '').includes('text/html');
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.mode !== 'navigate' || event.request.method !== 'GET' ||
      ![HOME, INDEX].includes(url.origin + url.pathname)) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(event.request);
      if (!isApp(response)) throw new Error('Calculator page temporarily unavailable');
      try {
        const cache = await caches.open(CACHE);
        await cache.put(HOME, response.clone());
      } catch (_) {
        // A full cache must not block normal online use.
      }
      return response;
    } catch (_) {
      return await caches.match(HOME, {cacheName: CACHE}) || new Response('Page unavailable.', {
        status: 503, headers: {'Content-Type': 'text/plain; charset=UTF-8'}
      });
    }
  })());
});
