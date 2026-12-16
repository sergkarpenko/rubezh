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
// і змержити: браузер перевіряє sw.js при кожному запуску, гра без service worker працює як до п56.6. pwa.ts далі
// реєструє цей файл при кожному запуску — нешкідливо: він знову знімає себе, вікон, якими не керує, не чіпає.
// Рецепт перевіряє e2e/pwa.scenario.ts (EMERGENCY_SW — той самий текст).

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

/** Мережа першою (no-cache, тайм-аут), відкат — кеш під ключем `key`; запис у кеш — під event.waitUntil. */
async function networkFirst(event, url, key) {
  const cache = await caches.open(CACHE);
  // redirect: 'manual' — переадресацію сторінки віддати браузерові як є (opaqueredirect), не кешувати: відповідь
  // з redirected=true на навігацію Chrome і Safari вважають мережевою помилкою
  const net = fetch(url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' }).then((res) => {
    if (res.ok) event.waitUntil(cache.put(key, res.clone()).catch(() => {}));
    return res;
  });
  net.catch(() => {}); // відповідь могла прийти з кешу — відмова мережі тоді не помилка
  let res = null;
  try {
    res = await Promise.race([net, new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS, null))]);
  } catch {
    // без мережі — кеш
  }
  if (res && (res.ok || res.type === 'opaqueredirect')) return res;
  // 404 / 5xx (напр. посеред деплою Pages), тайм-аут чи без мережі — кешована версія, якщо є
  const hit = await cache.match(key, MATCH);
  return hit ?? res ?? net;
}

/** Кеш першим; промах — з мережі із записом у кеш. */
async function cacheFirst(event, request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, MATCH);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) event.waitUntil(cache.put(request, res.clone()).catch(() => {}));
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const rel = relPath(url);
  if (rel === null || rel.startsWith('preview/') || rel.startsWith('api/')) return;
  if (isPage(rel)) {
    if (req.mode === 'navigate') event.respondWith(networkFirst(event, url.href, SCOPE.href));
    return;
  }
  if (rel.startsWith('assets/')) event.respondWith(cacheFirst(event, req));
  else if (isPublic(rel)) event.respondWith(networkFirst(event, url.href, url.origin + url.pathname));
});

/** Ключ кешу для адреси переліку або null — повз service worker. */
function keyOf(raw) {
  const url = new URL(raw, SCOPE);
  const rel = relPath(url);
  if (rel === null || rel.startsWith('preview/') || rel.startsWith('api/')) return null;
  return isPage(rel) ? SCOPE.href : url.origin + url.pathname;
}

/** Файли збірки, на які посилається сторінка (`src` / `href` під assets/). */
function pageAssets(html) {
  const out = [];
  for (const m of html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)) out.push(new URL(m[1], SCOPE).href);
  return out;
}

/**
 * Довантажує перелік; true — увесь перелік у кеші (тоді застарілі файли збірки видалено).
 * Сторінку тут не оновлює: свіжою її тримає networkFirst при кожному запуску. Якщо сторінки в кеші ще немає — бере
 * її без no-cache (та сама, що в документі, з HTTP-кешу) і кладе лише тоді, коли всі її файли збірки є в переліку:
 * інакше (деплой між відкриттям гри й переліком) у кеші опинилась би нова сторінка зі старими файлами.
 */
async function precache(urls) {
  const cache = await caches.open(CACHE);
  const keep = new Set(urls.map(keyOf).filter((k) => k !== null));
  const results = await Promise.allSettled(
    [...keep].map(async (key) => {
      if (await cache.match(key, MATCH)) {
        // файли з хешами незмінні, сторінку оновлює networkFirst — повторно не тягнути
        if (key.startsWith(SCOPE.href + 'assets/') || key === SCOPE.href) return;
      }
      const page = key === SCOPE.href;
      const res = await fetch(key, { cache: page ? 'default' : 'no-cache', credentials: 'same-origin' });
      if (!res.ok || res.redirected) throw new Error(`${res.status} ${key}`);
      if (page && !pageAssets(await res.clone().text()).every((a) => keep.has(a))) throw new Error(`stale ${key}`);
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
