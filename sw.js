/**
 * Service worker: app shell offline con estrategia «caché primero y
 * actualización en segundo plano». Al cambiar la versión se invalida la caché.
 */
const VERSION = 'v3';
const CACHE = `fotos-obra-${VERSION}`;

const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './src/styles.css',
  './src/app.js',
  './src/audio.js',
  './src/camera.js',
  './src/capture.js',
  './src/db.js',
  './src/export.js',
  './src/geo.js',
  './src/hooks.js',
  './src/manifest.js',
  './src/record.js',
  './src/store.js',
  './src/ui.js',
  './src/util.js',
  './src/video.js',
  './src/views.js',
  './src/zip.js',
  './src/assets/icon-192.png',
  './src/assets/icon-512.png',
  './src/assets/icon-maskable-512.png',
  './src/assets/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
