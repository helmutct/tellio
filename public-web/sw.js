const CACHE_NAME = 'tellio-web-__TELLIO_BUILD_ID__';
const CORE_ASSETS = ['/', '/manifest.json', '/icon.png', '/icon.svg'];
const STATIC_PATHS = new Set(CORE_ASSETS.concat(['/.vite/manifest.json']));
const STATIC_EXT_RE = /\.(?:css|js|mjs|png|svg|ico|woff2?)$/;

async function precacheStaticAssets() {
  const cache = await caches.open(CACHE_NAME);
  const urls = new Set(CORE_ASSETS);

  try {
    const response = await fetch('/.vite/manifest.json', { cache: 'no-store' });
    if (response.ok) {
      urls.add('/.vite/manifest.json');
      const manifest = await response.json();
      for (const entry of Object.values(manifest)) {
        if (entry && typeof entry === 'object') {
          if (typeof entry.file === 'string') urls.add(`/${entry.file}`);
          if (Array.isArray(entry.css)) entry.css.forEach((css) => urls.add(`/${css}`));
          if (Array.isArray(entry.assets)) entry.assets.forEach((asset) => urls.add(`/${asset}`));
        }
      }
    }
  } catch {
    // Best-effort precache: the app still works with runtime caching if the
    // Vite manifest is unavailable in a particular preview environment.
  }

  await cache.addAll([...urls]);
}

function isStaticAssetRequest(request) {
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  return STATIC_PATHS.has(url.pathname) || url.pathname.startsWith('/assets/') || STATIC_EXT_RE.test(url.pathname);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheStaticAssets().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        const cache = await caches.open(CACHE_NAME);
        cache.put('/', fresh.clone());
        return fresh;
      } catch {
        return (await caches.match('/')) || Response.error();
      }
    })());
    return;
  }

  if (!isStaticAssetRequest(request)) return;

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    const url = new URL(request.url);
    if (url.origin === self.location.origin && response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  })());
});
