const FALLBACK_CACHE = 'meo-cafe-shell-v2';
const RELATIVE_CORE_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './art/mascot-coffee-cat.jpg',
  './art/cat-mochi.jpg',
  './art/cat-matcha.jpg',
  './art/cat-yuzu.jpg',
  './art/cat-boba.jpg',
  './art/cat-kuro.jpg',
  './art/cat-banhmi.jpg',
  './art/gacha-capsule-cat.jpg',
];

function scopeUrl(rel) {
  return new URL(rel, self.registration.scope).href;
}

async function resolvePrecacheList() {
  try {
    const res = await fetch(scopeUrl('./precache-manifest.json'), { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.assets) && data.assets.length > 0) {
        return { cacheName: data.version || FALLBACK_CACHE, assets: data.assets };
      }
    }
  } catch {
    // Fallback during dev server or offline reinstall
  }
  return {
    cacheName: FALLBACK_CACHE,
    assets: RELATIVE_CORE_SHELL.map(scopeUrl),
  };
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const { cacheName, assets } = await resolvePrecacheList();
      const cache = await caches.open(cacheName);
      await Promise.allSettled(assets.map((url) => cache.add(url)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const { cacheName } = await resolvePrecacheList();
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith('meo-') && k !== cacheName)
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      if (cached) return cached;

      try {
        const networkResponse = await fetch(request);
        if (networkResponse.ok) {
          const keys = await caches.keys();
          const targetCache = keys[0] || FALLBACK_CACHE;
          const cache = await caches.open(targetCache);
          cache.put(request, networkResponse.clone());
        }
        return networkResponse;
      } catch {
        if (request.mode === 'navigate') {
          const fallback = await caches.match(scopeUrl('./index.html'));
          if (fallback) return fallback;
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      }
    })(),
  );
});
