// e2e/pwa.scenario.ts — встановлювана гра (п56.6, Т.555, ADR-0303 п. 6–8, 15–19, EARS 5–7). Єдиний сценарій з
// увімкненим service worker (решта — serviceWorkers: 'block' у playwright.e2e.config.ts). Гейти:
// (1) маніфест і значки віддаються, сторінка посилається на них;
// (2) service worker ставиться, кешує всі картинки збірки, і без мережі гра відкривається трьома мовами й грається
//     (сейв → «Продовжити» → геосцена, жоден запит не падає);
// (3) нова версія сторінки на сервері — показана при наступному запуску з мережею без дій гравця, і саме вона далі
//     відкривається без мережі;
// (4) прев'ю гілок і довідка /api/ — повз service worker;
// (5) застарілі файли збірки прибираються лише після довантаження всього переліку (ADR-0303 п. 16);
// (6) аварійний sw.js з коментаря public/sw.js знімає кеші й реєстрацію, гра відкривається без нього (п. 18, EARS 10).
// Режим встановленої гри на iOS (значок, весь екран) Playwright не відтворює — перевірка власником перед релізом (п56.8).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { createParty, serializeParty } from '../src/core/save';

test.use({ serviceWorkers: 'allow' });
// ADR-0305: файл — по черзі на одному воркері: «аварійний sw.js» підміняє dist/sw.js спільного vite preview, і
// паралельний тест цього файла отримав би аварійний service worker
test.describe.configure({ mode: 'default' });

const BG = '#060a14';

function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => errors.push(`${r.failure()?.errorText ?? 'failed'} ${r.url()}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

async function openReady(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('data-pwa', 'ready', { timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
}

/** Ширина й висота PNG з заголовка IHDR. */
function pngSize(buf: Buffer): [number, number] {
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

test('маніфест і значки: назва «Рубіж», весь екран, темний колір, значки PNG своїх розмірів', async ({ page, request }) => {
  await page.goto('./');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/rubezh/manifest.webmanifest');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/rubezh/icons/icon-180.png');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', BG);
  const res = await request.get('manifest.webmanifest');
  expect(res.ok()).toBe(true);
  const m = (await res.json()) as Record<string, unknown> & { icons: { src: string; sizes: string; purpose: string }[] };
  expect(m).toMatchObject({
    name: 'Рубіж',
    short_name: 'Рубіж',
    display: 'standalone',
    orientation: 'any',
    start_url: './',
    scope: './',
    background_color: BG,
    theme_color: BG,
  });
  expect(m.icons.map((i) => i.purpose)).toEqual(['any', 'any', 'maskable']);
  for (const { src, sizes } of [...m.icons, { src: 'icons/icon-180.png', sizes: '180x180' }]) {
    const icon = await request.get(src);
    expect(icon.ok(), src).toBe(true);
    expect(icon.headers()['content-type']).toBe('image/png');
    expect(pngSize(await icon.body()).join('x'), src).toBe(sizes);
  }
});

test('без мережі: усі картинки в кеші, гра відкривається трьома мовами й грається', async ({ page, context }) => {
  const save = serializeParty(createParty(7, 'норма'));
  await page.addInitScript((s) => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.save.1', s);
  }, save);
  await openReady(page);
  // кеш тримає кожну картинку збірки (крім terrain-tiles, якого гра не вживає), JS, CSS, сторінку, маніфест і значки
  const built = readdirSync('dist/assets').filter((f) => /\.(webp|png|js|css)$/.test(f) && !f.startsWith('terrain-tiles'));
  expect(built.filter((f) => /\.(webp|png)$/.test(f)).length).toBeGreaterThan(80);
  // п76.5 (ADR-0356, рішення 9): фігура бійця — окремим файлом збірки, тож далі перевіряється й у кеші
  expect(built.filter((f) => /^operative-figure-.*\.webp$/.test(f))).toHaveLength(1);
  const cached = await page.evaluate(async () => {
    const keys = await (await caches.open('rubezh-v1')).keys();
    return keys.map((r) => new URL(r.url).pathname);
  });
  for (const f of built) expect(cached, f).toContain(`/rubezh/assets/${f}`);
  for (const p of ['/rubezh/', '/rubezh/manifest.webmanifest', '/rubezh/icons/icon-180.png', '/rubezh/icons/icon-512-maskable.png']) {
    expect(cached, p).toContain(p);
  }

  await context.setOffline(true);
  const errors = watch(page);
  for (const [query, lang, text] of [
    ['./', 'uk', 'Продовжити'],
    ['./?lang=en', 'en', 'Continue'],
    ['./?lang=de', 'de', 'Fortsetzen'],
  ] as const) {
    await page.goto(query);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('#btn-start-continue')).toHaveText(text);
    // тло старту — картинка з кешу
    const bgOk = await page.evaluate(async () => {
      const m = /url\("?([^")]+)"?\)/.exec(getComputedStyle(document.getElementById('start-screen')!).backgroundImage);
      if (!m) return false;
      const img = new Image();
      img.src = m[1];
      await img.decode();
      return img.naturalWidth > 0;
    });
    expect(bgOk, query).toBe(true);
  }
  // усі картинки збірки віддає service worker без мережі
  const failed = await page.evaluate(
    async (files) => {
      const bad: string[] = [];
      for (const f of files) if (!(await fetch(`/rubezh/assets/${f}`)).ok) bad.push(f);
      return bad;
    },
    built.filter((f) => /\.(webp|png)$/.test(f))
  );
  expect(failed).toEqual([]);
  // партія зі слота відкривається й грається: геосцена, час іде
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo')).toBeVisible();
  const clock = await page.locator('#clock').textContent();
  await page.locator('#btn-tick').click();
  await expect(page.locator('#clock')).not.toHaveText(clock ?? '');
  expect(errors).toEqual([]);
});

test('оновлення мовчки: нова версія сторінки — при наступному запуску з мережею, далі й без мережі', async ({ page, context }) => {
  await openReady(page);
  await expect(page.locator('meta[name="e2e-build"]')).toHaveCount(0);
  // «новий деплой»: сервер віддає іншу сторінку (запит service worker теж іде через маршрут контексту)
  await context.route(/\/rubezh\/(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const html = (await res.text()).replace('<head>', '<head><meta name="e2e-build" content="next" />');
    await route.fulfill({ response: res, body: html });
  });
  await page.reload();
  await expect(page.locator('meta[name="e2e-build"]')).toHaveAttribute('content', 'next');
  await context.unroute(/\/rubezh\/(\?.*)?$/);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('meta[name="e2e-build"]')).toHaveAttribute('content', 'next');
  await expect(page.locator('#btn-start-new')).toBeVisible();
});

test('прев’ю гілок і /api/ — повз service worker', async ({ page }) => {
  await openReady(page);
  const passed = await page.evaluate(async () => {
    const out: Record<string, boolean> = {};
    for (const p of ['/rubezh/preview/x/', '/rubezh/preview/x/assets/a.js', '/rubezh/api/']) {
      await fetch(p).catch(() => null);
      const hit = await (await caches.open('rubezh-v1')).match(p);
      out[p] = hit === undefined;
    }
    return out;
  });
  expect(passed).toEqual({ '/rubezh/preview/x/': true, '/rubezh/preview/x/assets/a.js': true, '/rubezh/api/': true });
  // запит прев'ю не віддає service worker
  const res = await page.goto('./preview/x/');
  expect(res?.fromServiceWorker()).toBe(false);
});

test('застарілі файли збірки: прибираються лише після довантаження всього переліку', async ({ page, context }) => {
  await openReady(page);
  const OLD = '/rubezh/assets/old-build-e2e.webp';
  const putOld = () =>
    page.evaluate(
      async (u) => (await caches.open('rubezh-v1')).put(u, new Response('old', { headers: { 'content-type': 'image/webp' } })),
      OLD
    );
  const hasOld = () => page.evaluate(async (u) => (await (await caches.open('rubezh-v1')).match(u)) !== undefined, OLD);
  // збій одного файла переліку (маніфест тягнеться щоразу) — «кеш не готовий», старе лишається.
  // Старий файл кладеться ЛИШЕ після «failed»: service worker шле перелік двічі (controllerchange і завантаження), і
  // другий успішний прогін першого запуску міг ще йти та прибрати файл, покладений до перезавантаження (нестійкість п56.7)
  await context.route('**/rubezh/manifest.webmanifest', (route) => route.fulfill({ status: 503, body: '' }));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-pwa', 'failed', { timeout: 60_000 });
  await putOld();
  // збійні прогони нічого не прибирають: файл лишається, і після ще одного невдалого переліку теж
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-pwa', 'failed', { timeout: 60_000 });
  expect(await hasOld()).toBe(true);
  // мережа є — перелік довантажено, файла, якого в ньому немає, у кеші вже немає
  await context.unroute('**/rubezh/manifest.webmanifest');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-pwa', 'ready', { timeout: 60_000 });
  expect(await hasOld()).toBe(false);
});

test('аварійний sw.js: кеші й реєстрацію знято, гра відкривається без service worker', async ({ page }) => {
  test.skip(process.env.E2E_URL !== undefined, 'підміна dist/sw.js — лише на власному vite preview');
  // рецепт — рядки коментаря public/sw.js між «замінити вміст цього файла на» і «і змержити»
  const lines = readFileSync('public/sw.js', 'utf-8').split('\n');
  const from = lines.findIndex((l) => l.includes('замінити вміст цього файла на'));
  const to = lines.findIndex((l) => l.startsWith('// і змержити'));
  const EMERGENCY_SW = lines
    .slice(from + 1, to)
    .map((l) => l.replace(/^\/\/ {3}/, ''))
    .join('\n');
  expect(EMERGENCY_SW).toContain('unregister()');
  await openReady(page);
  // «наступний мерж»: dist/sw.js на сервері замінено рецептом. vite preview запам'ятовує розмір файла при старті —
  // рецепт доповнено пробілами в коментарі до того самого числа байтів; після тесту файл повертається
  const SW = 'dist/sw.js';
  const original = readFileSync(SW);
  const body = Buffer.from(EMERGENCY_SW + '\n//', 'utf-8');
  expect(body.length).toBeLessThan(original.length);
  writeFileSync(SW, Buffer.concat([body, Buffer.alloc(original.length - body.length, ' ')]));
  try {
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())?.update();
    });
    await expect
      .poll(() => page.evaluate(async () => (await caches.keys()).length + (await navigator.serviceWorker.getRegistrations()).length), {
        timeout: 30_000,
      })
      .toBe(0);
    await page.reload();
    await expect(page.locator('#btn-start-new')).toBeVisible();
    expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
  } finally {
    writeFileSync(SW, original);
  }
});

// п72.4 (Т.688, ADR-0339, план Фази 72): встановлена гра показує картини без мережі — світло картини бере той самий файл
test('без мережі: картина картки старту — з кешу, зі світлом і рухом', async ({ page, context }) => {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'on');
  });
  await openReady(page);
  await context.setOffline(true);
  const errors = watch(page);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  const img = page.locator('#story-card .story-scene img');
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(688);
  // копія-світло — фоном за тим самим URL: картинка з кешу декодується
  const light = await page.locator('#story-card .lv-light').evaluate(async (e) => {
    const bg = new Image();
    bg.src = /url\("?([^")]+)"?\)/.exec(getComputedStyle(e).backgroundImage)![1]!;
    await bg.decode();
    return { src: bg.src, width: bg.naturalWidth };
  });
  expect(light).toEqual({ src: await img.evaluate((i) => (i as HTMLImageElement).src), width: 688 });
  expect(await page.locator('#story-card .lv').evaluate((e) => e.getAnimations({ subtree: true }).length)).toBeGreaterThan(1);
  expect(errors).toEqual([]);
});
