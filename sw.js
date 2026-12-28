// Service worker: makes the app work offline.
// Bump VERSION whenever you change any file below, so phones pick up the update.
const VERSION = 'hmp-v10';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/store.js',
  'js/pricing.js',
  'js/planner.js',
  'js/shopping.js',
  'js/ios.js',
  'js/util.js',
  'js/parse.js',
  'js/importer.js',
  'js/measures.js',
  'js/receipt.js',
  'data/recipes.json',
  'data/prices.json',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache, so every file in the new
  // copy comes from the same deploy (a mix of old and new files breaks the app).
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network first: when online always use the latest files, so the app never
// runs a mix of old and new code. Offline (or on a very slow connection) fall
// back to the saved copy.
const TIMEOUT_MS = 4000;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const fresh = req.mode === 'navigate' ? req : new Request(req, { cache: 'no-cache' });
      const res = await Promise.race([
        fetch(fresh),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT_MS)),
      ]);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
      if (req.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
      return Response.error();
    }
  })());
});
