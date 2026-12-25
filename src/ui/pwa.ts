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

// Усі картинки assets/ (і вкладені scenes/, missions/, portraits/): `?url` — ті самі хешовані файли, що дають статичні import;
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

/** Чи ставити service worker: лише збірка з base /rubezh/ (Pages, e2e), не `vite dev` і не прев'ю гілок. */
export function shouldRegister(prod: boolean, base: string): boolean {
  return prod && base === '/rubezh/';
}

/** Надсилає перелік service worker, що керує сторінкою, і пише відповідь у data-pwa. */
function sendList(worker: ServiceWorker, scope: string): void {
  const msg: PrecacheMessage = { type: 'rubezh-precache', urls: precacheList(scope, document, Object.values(IMAGE_URLS)) };
  const ch = new MessageChannel();
  ch.port1.onmessage = (e: MessageEvent<{ ok?: boolean }>) => {
    document.documentElement.dataset.pwa = e.data.ok === true ? 'ready' : 'failed';
  };
  worker.postMessage(msg, [ch.port2]);
}

/** Ставить service worker після завантаження сторінки; помилки реєстрації гра мовчки пропускає (працює як без нього). */
export function initPwa(): void {
  const base = import.meta.env.BASE_URL;
  if (!shouldRegister(import.meta.env.PROD, base) || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  const scope = new URL(base, location.origin).href;
  // новий sw.js (skipWaiting + clients.claim) змінює керівника — перелік, надісланий старому, міг лишитися без
  // відповіді: надіслати ще раз новому
  sw.addEventListener('controllerchange', () => {
    if (sw.controller) sendList(sw.controller, scope);
  });
  const start = (): void => {
    sw.register(`${base}sw.js`, { scope: base })
      .then(() => sw.ready)
      .then((reg) => {
        const worker = sw.controller ?? reg.active;
        if (worker) sendList(worker, scope);
      })
      .catch(() => {
        document.documentElement.dataset.pwa = 'failed';
      });
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
