// Zero-cache pass-through Service Worker: keeps client a 100% live mirror of the server
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))),
    ])
  );
});

// Intentionally do not intercept or cache fetches so every open mirrors the live server
self.addEventListener('fetch', () => {});
