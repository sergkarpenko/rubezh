// src/ui/pwa.ts — встановлювана гра (п56.6, Т.555, ADR-0303 п. 15–17): реєстрація service worker і перелік файлів
// поточної збірки для офлайн-кешу. Сам service worker — public/sw.js (Vite копіює його в корінь dist/).
//
// Реєстрація — лише у збірці з base /rubezh/ (Pages, e2e): `vite dev` і прев'ю гілок (інший base) service worker
// не ставлять. Після реєстрації гра надсилає service worker перелік — сторінка, власні <script> і <link>, маніфест,
// значки й усі картинки assets/ (той самий хешований URL, що й у статичних import); він довантажує відсутнє, прибирає
// застарілі файли збірки й відповідає. Відповідь — атрибут data-pwa на <html>: «ready» — кеш готовий, гра відкриється
// без мережі; «failed» — частину не довантажено (спробує при наступному запуску). Атрибут читає e2e/pwa.scenario.ts.
//
// Оновлення — мовчки (п. 6): сторінка береться з мережі першою, тож новий index.html з новими іменами файлів
// вмикається при наступному запуску з мережею; кнопки й повідомлення немає.

// Усі картинки assets/ (і вкладені scenes/, missions/): `?url` — ті самі хешовані файли, що дають статичні import;
// terrain-tiles.png гра не вживає — поза переліком (інакше збірка викладала б зайвий файл).
const IMAGE_URLS = import.meta.glob<string>(['../../assets/**/*.{webp,png}', '!../../assets/terrain-tiles.png'], {
  eager: true,
  query: '?url',
  import: 'default',
});

// Файли без хешу в імені (public/): маніфест і значки — мережа першою, з відкатом на кеш
const PUBLIC_FILES = [
  'manifest.webmanifest',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-512-maskable.png',
];

/** Повідомлення service worker: перелік файлів збірки; відповідь — через MessageChannel. */
interface PrecacheMessage {
  type: 'rubezh-precache';
  urls: string[];
}

/** Перелік для офлайн-кешу: абсолютні URL у межах `scope` (сторінка — сам `scope`). */
function precacheList(scope: string, doc: Document, images: readonly string[]): string[] {
  const urls = new Set<string>([scope]);
  const add = (raw: string): void => {
    if (raw.startsWith('data:')) return; // дрібні картинки Vite вбудовує в код — кешувати нічого
    const abs = new URL(raw, scope).href;
    if (abs.startsWith(scope)) urls.add(abs);
  };
  for (const s of doc.querySelectorAll<HTMLScriptElement>('script[src]')) add(s.src);
  for (const l of doc.querySelectorAll<HTMLLinkElement>('link[href]')) add(l.href);
  for (const f of PUBLIC_FILES) add(f);
  for (const i of images) add(i);
  return [...urls];
}

async function precache(reg: ServiceWorkerRegistration, scope: string): Promise<void> {
  await navigator.serviceWorker.ready;
  const worker = reg.active;
  if (!worker) return;
  const msg: PrecacheMessage = { type: 'rubezh-precache', urls: precacheList(scope, document, Object.values(IMAGE_URLS)) };
  const ch = new MessageChannel();
  const done = new Promise<boolean>((resolve) => {
    ch.port1.onmessage = (e: MessageEvent<{ ok?: boolean }>) => resolve(e.data.ok === true);
  });
  worker.postMessage(msg, [ch.port2]);
  document.documentElement.dataset.pwa = (await done) ? 'ready' : 'failed';
}

/** Ставить service worker після завантаження сторінки; помилки реєстрації гра мовчки пропускає (працює як без нього). */
export function initPwa(): void {
  const base = import.meta.env.BASE_URL;
  if (!import.meta.env.PROD || base !== '/rubezh/' || !('serviceWorker' in navigator)) return;
  const scope = new URL(base, location.origin).href;
  const start = (): void => {
    navigator.serviceWorker
      .register(`${base}sw.js`, { scope: base })
      .then((reg) => precache(reg, scope))
      .catch(() => {
        document.documentElement.dataset.pwa = 'failed';
      });
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
