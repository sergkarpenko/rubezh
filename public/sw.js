// public/sw.js — service worker встановлюваної гри (п56.6, Т.555, ADR-0303 п. 15–18). Власний, без залежностей;
// Vite копіює public/ у корінь dist/ без зміни vite.config.ts. Область — /rubezh/ (реєструє src/ui/pwa.ts).
//
// Стратегії (у межах області):
// - /rubezh/preview/ і /rubezh/api/ — повз service worker (прев'ю гілок і довідка мають свої файли); перевірка — першою;
// - сторінка (/rubezh/, /rubezh/index.html, з ?lang= теж) — мережа першою з no-cache (Pages віддає max-age=600) і
//   тайм-аутом 3 с, відкат — кеш під одним ключем /rubezh/: онлайн кожен запуск бере свіжий index.html, а з ним нові
//   імена файлів збірки — нова версія вмикається при наступному запуску мовчки (п. 6);
// - /rubezh/assets/ (імена з хешами, незмінні) — кеш першим; промах — з мережі із записом у кеш (лише response.ok);
// - маніфест і значки (без хешів) — мережа першою, як сторінка;
// - решта адрес і інші походження — повз service worker.
// Перелік для офлайну надсилає гра (повідомлення rubezh-precache): service worker довантажує відсутнє і лише після
// успіху всього переліку видаляє кешовані /rubezh/assets/*, яких у ньому немає (обрив мережі старого не стирає).
//
// Аварійне відкликання (п. 18): замінити вміст цього файла на
//   self.addEventListener('install', () => self.skipWaiting());
//   self.addEventListener('activate', (e) => e.waitUntil((async () => {
//     for (const k of await caches.keys()) await caches.delete(k);
//     await self.registration.unregister();
//     for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url);
//   })()));
// і змержити: браузер перевіряє sw.js при кожному запуску, гра без service worker працює як до п56.6.

const CACHE = 'rubezh-v1';
const NETWORK_TIMEOUT_MS = 3000;
const SCOPE = new URL(self.registration.scope);
const ROOT = SCOPE.pathname; // '/rubezh/'
const PUBLIC_FILES = ['manifest.webmanifest'];
// Vary: Origin сервера не має розводити записи: <script crossorigin> шле Origin, запит переліку — ні
const MATCH = { ignoreVary: true };

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

/** Шлях відносно області або null — поза областю чи іншого походження. */
function relPath(url) {
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(ROOT)) return null;
  return url.pathname.slice(ROOT.length);
}

function isPage(rel) {
  return rel === '' || rel === 'index.html';
}

function isPublic(rel) {
  return PUBLIC_FILES.includes(rel) || rel.startsWith('icons/');
}

/** Мережа першою (no-cache, тайм-аут), відкат — кеш під ключем `key`. */
async function networkFirst(url, key) {
  const cache = await caches.open(CACHE);
  const net = fetch(url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => {
    if (res.ok) cache.put(key, res.clone()).catch(() => {});
    return res;
  });
  net.catch(() => {}); // відповідь могла прийти з кешу — відмова мережі тоді не помилка
  try {
    const res = await Promise.race([net, new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS, null))]);
    if (res) return res;
  } catch {
    // без мережі — кеш
  }
  const hit = await cache.match(key, MATCH);
  return hit ?? net;
}

/** Кеш першим; промах — з мережі із записом у кеш. */
async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, MATCH);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone()).catch(() => {});
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const rel = relPath(url);
  if (rel === null || rel.startsWith('preview/') || rel.startsWith('api/')) return;
  if (isPage(rel)) {
    if (req.mode === 'navigate') event.respondWith(networkFirst(url.href, SCOPE.href));
    return;
  }
  if (rel.startsWith('assets/')) event.respondWith(cacheFirst(req));
  else if (isPublic(rel)) event.respondWith(networkFirst(url.href, url.origin + url.pathname));
});

/** Довантажує перелік; true — увесь перелік у кеші (тоді застарілі файли збірки видалено). */
async function precache(urls) {
  const cache = await caches.open(CACHE);
  const keep = new Set();
  const results = await Promise.allSettled(
    urls.map(async (raw) => {
      const url = new URL(raw, SCOPE);
      const rel = relPath(url);
      if (rel === null || rel.startsWith('preview/') || rel.startsWith('api/')) return;
      const key = isPage(rel) ? SCOPE.href : url.origin + url.pathname;
      keep.add(key);
      // файли з хешами, що вже в кеші, не змінюються — повторно не тягнути
      if (rel.startsWith('assets/') && (await cache.match(key, MATCH))) return;
      const res = await fetch(key, { cache: 'no-cache', credentials: 'same-origin' });
      if (!res.ok) throw new Error(`${res.status} ${key}`);
      await cache.put(key, res);
    })
  );
  if (results.some((r) => r.status === 'rejected')) return false;
  for (const req of await cache.keys()) {
    const rel = relPath(new URL(req.url));
    if (rel !== null && rel.startsWith('assets/') && !keep.has(req.url)) await cache.delete(req);
  }
  return true;
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'rubezh-precache' || !Array.isArray(data.urls)) return;
  const port = event.ports[0];
  event.waitUntil(
    precache(data.urls)
      .catch(() => false)
      .then((ok) => port?.postMessage({ ok }))
  );
});
