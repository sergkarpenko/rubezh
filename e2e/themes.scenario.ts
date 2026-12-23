// e2e/themes.scenario.ts — Т.705 (ADR-0348): гейти тем «Полудень», «Лагуна», «Оранжерея» у справжньому браузері.
// EARS 1 — кнопка в «Налаштуваннях» перефарбовує сторінку, вибір переживає перезавантаження; EARS 3 — бій удень і вночі,
// у звичайному вигляді й на весь екран: імена, числа й плитки читаються на своєму тлі — панелі, крізь яку просвічує поле.
// Партію готує ядро в Node і кладе в слот 1; сторінка — «Продовжити».
import { expect, test, type Page } from '@playwright/test';
import { INCIDENT_WINDOW_MINUTES } from '../src/core/incidents';
import { REGION_GRID_H, REGION_GRID_W, regionOf } from '../src/core/regions';
import { createParty, serializeParty } from '../src/core/save';

const NEW = [
  ['noon', 'Полудень', 'light'],
  ['lagoon', 'Лагуна', 'dark'],
  ['garden', 'Оранжерея', 'dark'],
] as const;

// Партія з інцидентом у районі о заданій годині: виліт — одразу з геосцени
function partyAt(hour: number): string {
  const p = createParty(42, 'норма');
  p.geo.minute = 24 * 60 + hour * 60;
  let pos = { x: 0, y: 0 };
  for (let y = 0; y < REGION_GRID_H; y++) for (let x = REGION_GRID_W - 1; x >= 0; x--) if (regionOf({ x, y }) === 'west') pos = { x, y };
  const inc = p.campaign.incidents;
  inc.list = [
    {
      id: 'incident' + inc.nextId,
      type: 'порятунок',
      region: 'west',
      pos,
      spawnedAt: p.geo.minute,
      expiresAt: p.geo.minute + INCIDENT_WINDOW_MINUTES,
    },
  ];
  inc.nextId += 1;
  return serializeParty(p);
}

// Контраст тексту на складеному тлі: шари фону елемента й предків, під ними — середній колір поля бою в цьому місці
const faint = (page: Page, selector: string): Promise<{ n: number; bad: string[] }> =>
  page.evaluate((sel) => {
    type C = [number, number, number, number];
    const parse = (s: string): C[] =>
      [...s.matchAll(/rgba?\(([^)]*)\)/g)].map((m) => {
        const v = m[1]!
          .split(/[ ,/]+/)
          .filter(Boolean)
          .map(Number);
        return [v[0]!, v[1]!, v[2]!, v[3] ?? 1];
      });
    const over = (t: C, b: C): C => [t[0] * t[3] + b[0] * (1 - t[3]), t[1] * t[3] + b[1] * (1 - t[3]), t[2] * t[3] + b[2] * (1 - t[3]), 1];
    const lin = (c: number): number => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
    const lum = (c: C): number => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const canvas = document.querySelector<HTMLCanvasElement>('#battle')!;
    const box = canvas.getBoundingClientRect();
    const field = (r: DOMRect): C | null => {
      const k = canvas.width / box.width;
      if (r.left < box.left || r.top < box.top || r.right > box.right || r.bottom > box.bottom) return null;
      const w = Math.max(1, Math.round(r.width * k));
      const h = Math.max(1, Math.round(r.height * k));
      const d = canvas.getContext('2d')!.getImageData(Math.round((r.left - box.left) * k), Math.round((r.top - box.top) * k), w, h).data;
      const sum = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (const c of [0, 1, 2]) sum[c]! += d[i + c]!;
      return [sum[0]! / (d.length / 4), sum[1]! / (d.length / 4), sum[2]! / (d.length / 4), 1];
    };
    const own = parse(`rgb(${getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()})`)[0]!;
    const texts = [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => e.checkVisibility() && e.textContent!.trim() !== '');
    const bad: string[] = [];
    for (const el of texts) {
      const layers: C[][] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        // кілька градієнтів — кілька шарів, верхній перший
        for (const g of cs.backgroundImage.split(/,\s*(?=(?:linear|radial)-gradient)/)) if (parse(g).length > 0) layers.push(parse(g));
        layers.push([parse(cs.backgroundColor)[0]!]);
        if (e.contains(canvas)) break;
      }
      let grounds: C[] = [field(el.getBoundingClientRect()) ?? own];
      for (const l of layers.reverse()) grounds = grounds.flatMap((b) => l.map((c) => over(c, b))).slice(0, 64);
      const ink = parse(getComputedStyle(el).color)[0]!;
      const worst = Math.min(
        ...grounds.map((b) => {
          const [hi, lo] = [lum(over(ink, b)), lum(b)].sort((x, y) => y - x);
          return (hi! + 0.05) / (lo! + 0.05);
        })
      );
      if (worst < 4.5) bad.push(`${el.id || el.className}: ${worst.toFixed(1)} «${el.textContent!.trim().slice(0, 20)}»`);
    }
    return { n: texts.length, bad };
  }, selector);

const TEXTS =
  '#bsquad .sq-card:not(.dead) :is(b, .sq-name, .sq-hpn), #btoolbar button:not(:disabled) :is(.tb-cap, .tb-ap, .tb-key), #bctx > .chip';

for (const [id, name, scheme] of NEW) {
  test(`Т.705: «${name}» — кнопка перефарбовує сторінку, вибір переживає перезавантаження`, async ({ page }) => {
    await page.goto('./');
    if (await page.locator('#btn-help-close').isVisible()) await page.locator('#btn-help-close').click();
    await page.locator('#btn-start-settings').click();
    await expect(page.locator('#settings-theme button')).toHaveCount(6);
    await page.locator('#settings-theme-' + id).click();
    await expect(page.locator('#settings-theme-' + id)).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    const root = page.locator('html');
    await expect(root).toHaveAttribute('data-theme', id);
    await expect(root).toHaveCSS('color-scheme', scheme);
    expect(await page.evaluate(() => document.body.style.getPropertyValue('--panel-frame-url'))).toContain('panel-frame-' + id);
    // смуга під рядком стану встановленої гри: годинник системи білий, тож смуга темна; у світлій темі — ще й над вікнами
    const strip = await page.evaluate(() => {
      const cs = getComputedStyle(document.body, '::after');
      const z = [...document.querySelectorAll('body *')].map((e) => Number(getComputedStyle(e).zIndex) || 0);
      return { light: Math.max(...cs.backgroundColor.match(/\d+/g)!.slice(0, 3).map(Number)), over: Number(cs.zIndex) > Math.max(...z) };
    });
    expect(strip.light, 'смуга рядка стану темна').toBeLessThan(120);
    if (scheme === 'light') expect(strip.over, 'вікно не накриває смугу').toBe(true);
  });

  test(`Т.705: «${name}» — бій удень і вночі, звичайний і на весь екран: текст панелей читається`, async ({ page }) => {
    await page.setViewportSize({ width: 1194, height: 834 });
    await page.addInitScript((t) => {
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.theme', t);
      localStorage.removeItem('rubezh.settings.fullBattle'); // кожен бій — зі звичайного вигляду
    }, id);
    for (const hour of [12, 0]) {
      await page.goto('./');
      await page.evaluate((s) => localStorage.setItem('rubezh.save.1', s), partyAt(hour));
      await page.reload();
      if (await page.locator('#btn-help-close').isVisible()) await page.locator('#btn-help-close').click();
      await page.locator('#btn-start-continue').click();
      await page.locator('#ops button.mission').first().click();
      await page.locator('#btn-deploy').click();
      await expect(page.locator('#battle-panel')).toBeVisible();
      for (const full of [false, true]) {
        if (full) {
          await page.locator('#btn-bfull').click();
          await expect(page.locator('body')).toHaveClass(/battle-full/);
        }
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
        const m = await faint(page, TEXTS);
        expect(m.n, 'текстів знайдено').toBeGreaterThanOrEqual(12);
        expect(m.bad, `${hour}:00, ${full ? 'на весь екран' : 'звичайний'}: нижче 4,5 : 1`).toEqual([]);
        // зведена плитка — класом: ціль поруч є не в кожному бою, а міряємо лише вигляд
        await page.locator('#btn-aimed').evaluate((b) => b.classList.add('armed'));
        expect((await faint(page, TEXTS)).bad, `${hour}:00, зведена плитка: нижче 4,5 : 1`).toEqual([]);
        await page.locator('#btn-aimed').evaluate((b) => b.classList.remove('armed'));
      }
    }
  });
}
