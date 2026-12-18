// Keeps the whole page (code, map data, feed definitions: about 0.6 MB compressed) on the phone, so
// the map opens with no signal. Each build has its own copy, downloaded completely before it
// replaces the last one, so a page never mixes two versions. Live data (api/) is never kept here.
// The build fills in BUILD and FILES (vite.config.js); with an empty BUILD (development) nothing is kept.
// Also here so arrival alerts can be shown as system notifications (Android Chrome needs it).
const BUILD = '', FILES = [];
const CACHE = 'subway-page-' + BUILD, PAGE = new URL('./', self.registration.scope).href;

self.addEventListener('install', (e) => e.waitUntil((async () => {
  if (BUILD) {
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map(async (f) => {
      const url = new URL(f, PAGE).href;
      if (await cache.match(url)) return; // an install cut short goes on where it stopped
      // files named by their content are the same in every build: no need to download them again
      const had = f.startsWith('assets/') && await caches.match(url);
      const res = had || await fetch(url, { cache: 'no-cache' });
      if (!res.ok) throw new Error(url + ' ' + res.status);
      await cache.put(url, res);
    }));
  }
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('subway-page-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (!BUILD || e.request.method !== 'GET' || !url.href.startsWith(PAGE) || url.href.startsWith(PAGE + 'api/')) return;
  url.search = url.hash = ''; // ?station= and ?ride= open the same page
  e.respondWith((async () => (await (await caches.open(CACHE)).match(url.href)) || fetch(e.request))());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow(PAGE))));
});
