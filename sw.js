/**
 * Офлайн-оболочка: приложение открывается без сети, клетки города
 * подтягиваются из кэша, когда он есть.
 */
const SHELL = 'krs-shell-v1';
const DATA = 'krs-data-v2';
const SHELL_FILES = [
  './',
  'index.html',
  'css/style.css',
  'css/fixes.css',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'js/main.js',
  'vendor/three.module.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(SHELL)
      .then((c) => c.addAll(SHELL_FILES))
      .catch(() => null)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // meta.json — единственный файл данных, который читаем из сети: в нём метка
  // сборки. Если она другая, старые клетки выбрасываем, иначе игрок ходит по
  // городу, которого уже нет.
  if (/\/data\/meta\.json(\.gz)?$/.test(url.pathname)) {
    e.respondWith((async () => {
      const cache = await caches.open(DATA);
      try {
        const res = await fetch(req);
        if (!res.ok) throw new Error('нет сети');
        const fresh = await res.clone().json().catch(() => null);
        const old = await cache.match(req);
        const prev = old ? await old.json().catch(() => null) : null;
        if (prev && fresh && prev.build !== fresh.build) await caches.delete(DATA);
        await (await caches.open(DATA)).put(req, res.clone());
        return res;
      } catch (err) {
        const hit = await cache.match(req);
        if (hit) return hit;
        throw err;
      }
    })());
    return;
  }

  // данные клеток: сначала кэш (город не меняется на ходу), потом сеть
  if (url.pathname.includes('/data/')) {
    e.respondWith(
      caches.open(DATA).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => fetch(req)),
    );
    return;
  }

  // оболочка: сеть, при обрыве — кэш
  e.respondWith(
    caches.open(SHELL).then(async (cache) => {
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch {
        const hit = await cache.match(req);
        if (hit) return hit;
        if (req.mode === 'navigate') {
          const root = await cache.match('index.html') || await cache.match('./');
          if (root) return root;
        }
        throw new Error('offline');
      }
    }),
  );
});
