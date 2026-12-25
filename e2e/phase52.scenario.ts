// e2e/phase52.scenario.ts
// п52.5 (Т.499, ADR-0293): гейти на графіку Фази 52 у справжньому браузері —
// - журнал (п52.2, п52.4): атлас значків assets/journal-icons.png віддається як image/* (200) і декодується (320 × 64,
//   клітинки 64 × 64); значки вкладок і записів мають розмір і фон-атлас; записи групуються за добою (data-head);
// - «Операції» (п52.3): рядок місії має мініатюру сцени, що завантажилась (naturalWidth > 0), і смужку часу вікна;
// - брифінг «Спорядження перед вильотом» (п52.3): загін 5 бійців з багатшим спорядженням — плитки бійців, без прокрутки вбік,
//   вікно в межах екрана на 1366 × 768 і 375 × 667 (висота — з виміру, п52.3 гейтив лише стартовий загін).
import { expect, test, type Page } from '@playwright/test';
import { INCIDENT_WINDOW_MINUTES } from '../src/core/incidents';
import { REGION_GRID_H, REGION_GRID_W, regionOf } from '../src/core/regions';
import { closeZone, pickInZone } from './loadout';

type Raw = { state: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text());
  });
  return errors;
}

// картинки Фази 52 — лише 200 image/*
function watchImages(page: Page): string[] {
  const bad: string[] = [];
  page.on('response', (r) => {
    if (
      /(journal-icons|missions\/)[\w./-]*\.(png|webp)/.test(r.url()) &&
      (r.status() !== 200 || !(r.headers()['content-type'] ?? '').startsWith('image/'))
    )
      bad.push(`${r.url()} → ${r.status()}`);
  });
  return bad;
}

async function newGame(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

// Сейв правиться між «Зберегти» і «Завантажити» (як в album.scenario.ts)
async function editSave(page: Page, edit: (raw: Raw) => void): Promise<void> {
  const text = await page.evaluate(() => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    (document.getElementById('btn-save-1') as HTMLButtonElement).click();
    return localStorage.getItem('rubezh.save.1')!;
  });
  const raw = JSON.parse(text) as Raw;
  edit(raw);
  await page.evaluate((data) => {
    localStorage.setItem('rubezh.save.1', data);
    (document.getElementById('btn-load-1') as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  }, JSON.stringify(raw));
  await expect(page.locator('#save-dialog')).toBeHidden();
}

const DESKTOP = { width: 1366, height: 768 };

test.describe('п52.4: журнал — значки Gemini', () => {
  test.use({ viewport: DESKTOP });

  test('атлас декодується, значки вкладок і записів малюються, записи — групами за добою', async ({ page }) => {
    const errors = watchErrors(page);
    const bad = watchImages(page);
    await newGame(page);
    // доба 1 → доба 2: записи двох діб (тік = 15 хв гри; «+1 доба» зупиняється на подіях — тому тіки)
    for (let i = 0; i < 100; i++) await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
    await page.locator('#btn-log').click(); // Т.575: значок журналу в шапці
    await expect(page.locator('#journal')).toHaveClass(/expanded/);
    const m = await page.evaluate(async () => {
      const cell = (el: HTMLElement): { w: number; h: number; sheet: boolean } => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height, sheet: getComputedStyle(el).backgroundImage.includes('journal-icons') };
      };
      const tabs = [...document.querySelectorAll<HTMLElement>('#log-tabs button .tab-ic')].map(cell);
      const entries = [...document.querySelectorAll<HTMLElement>('#log li:not([style*="none"]) .j-ic-img')].map(cell);
      const url = /url\("?([^")]+)"?\)/.exec(getComputedStyle(document.querySelector('#log-tabs .tab-ic')!).backgroundImage)![1]!;
      const img = new Image();
      img.src = url;
      await img.decode();
      return {
        tabs,
        entries,
        atlas: [img.naturalWidth, img.naturalHeight],
        heads: document.querySelectorAll('#log li[data-head]').length,
        total: document.querySelectorAll('#log li').length,
        docX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect(m.atlas, 'атлас значків 5 клітинок 64 × 64').toEqual([320, 64]);
    expect(m.tabs.length, 'п’ять вкладок-фільтрів зі значком').toBe(5);
    for (const t of m.tabs) expect([t.sheet, t.w, t.h], 'значок вкладки: атлас, 24 px (п65.2)').toEqual([true, 24, 24]);
    expect(m.entries.length, 'записи журналу є').toBeGreaterThan(0);
    for (const e of m.entries) expect([e.sheet, e.w, e.h], 'значок запису: атлас, 28 px (п65.2)').toEqual([true, 28, 28]);
    expect(m.heads, 'записи двох діб — щонайменше дві групи').toBeGreaterThanOrEqual(2);
    expect(m.heads, 'груп не більше, ніж записів').toBeLessThanOrEqual(m.total);
    expect(m.docX, 'прокрутка вбік').toBeLessThanOrEqual(0);
    expect(bad, 'ресурси — лише 200 image/*').toEqual([]);
    expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
  });
});

const BRIEFING_WINDOWS = [
  { width: 1366, height: 768, touch: false, maxScroll: 0 },
  { width: 375, height: 667, touch: true, maxScroll: 0 },
  { width: 320, height: 568, touch: true, maxScroll: 88 }, // межа ADR-0356 для загону з п'яти; виміряно 84
] as const;

for (const win of BRIEFING_WINDOWS) {
  const label = `${win.width} × ${win.height}`;
  test.describe(`п52.3: «Операції» і брифінг — ${label}`, () => {
    test.use({ hasTouch: win.touch, isMobile: win.touch, viewport: { width: win.width, height: win.height } });

    test(`мініатюра сцени, смужка вікна; брифінг загону 5 з повним спорядженням — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      const bad = watchImages(page);
      await newGame(page);
      let west = { x: 0, y: 0 };
      for (let y = 0; y < REGION_GRID_H; y++)
        for (let x = REGION_GRID_W - 1; x >= 0; x--) if (regionOf({ x, y }) === 'west') west = { x, y };
      await editSave(page, (raw) => {
        const s = raw.state;
        const s0 = s.roster.soldiers[0];
        ['Кремінь', 'Сокира'].forEach((n, i) => {
          const id = 's' + (90 + i);
          s.roster.soldiers.push({ ...s0, id, name: n });
          s.roster.careers[id] = { ...s.roster.careers[s0.id], callsign: n };
        });
        s.research.completed.push('tac-net-1', 'tac-net-2');
        Object.assign(s.workshop.store, { launcher: 1, smoke: 1, jammer: 1, stim: 1 });
        s.econ.money = 5000;
        const inc = s.campaign.incidents;
        const at = s.geo.minute;
        inc.list = [
          {
            id: 'incident' + inc.nextId,
            type: 'диверсія',
            region: 'west',
            pos: west,
            spawnedAt: at,
            expiresAt: at + INCIDENT_WINDOW_MINUTES,
          },
        ];
        inc.nextId += 1;
      });
      const map = page.locator('#geo-tab-map');
      if (await map.isVisible()) await map.click();
      // «Операції»: мініатюра сцени завантажена, смужка часу вікна
      const row = page.locator('#ops .op.has-thumb').first();
      await expect(row, `${label}: рядок місії з мініатюрою`).toBeVisible();
      const ops = await row.evaluate(async (el) => {
        const img = el.querySelector<HTMLImageElement>('img.op-thumb')!;
        await img.decode();
        const bar = el.querySelector('.op-bar i') as HTMLElement | null;
        const r = img.getBoundingClientRect();
        return { w: img.naturalWidth, shown: [r.width, r.height], bar: bar === null ? null : parseFloat(bar.style.width) };
      });
      expect(ops.w, `${label}: мініатюра декодується`).toBeGreaterThan(0);
      expect(ops.shown[0]!, `${label}: мініатюра має розмір`).toBeGreaterThan(0);
      expect(ops.bar, `${label}: смужка часу вікна`).not.toBeNull();
      expect(ops.bar!, `${label}: смужка — частка 0–100 %`).toBeGreaterThan(0);
      expect(ops.bar!).toBeLessThanOrEqual(100);
      // брифінг
      await page.locator('#ops button[id^="btn-incident-"]').first().click();
      const dlg = page.locator('#loadout-dialog');
      await expect(dlg).toBeVisible();
      await expect(dlg.locator('.lo-card'), `${label}: загін 5 плитками`).toHaveCount(5);
      const id = await dlg.locator('.lo-card').first().getAttribute('data-unit');
      await pickInZone(page, id!, 'w', 'launcher');
      await closeZone(page); // плитки зброї — поверх пояса
      for (const item of ['smoke', 'jammer', 'stim']) await page.locator(`#btn-lo-i-${id}-${item}`).click();
      const m = await dlg.evaluate(async (d) => {
        const scene = d.querySelector<HTMLImageElement>('.lo-scene img');
        if (scene !== null) await scene.decode();
        const box = d.querySelector('.screen-dialog')!.getBoundingClientRect();
        const btns = [...d.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
        const cards = [...d.querySelectorAll('.lo-card')].map((c) => c.getBoundingClientRect());
        const lc = d.querySelector('.lo-cards') as HTMLElement;
        return {
          scene: scene === null ? null : scene.naturalWidth,
          boxTop: box.top,
          boxBottom: box.bottom,
          vh: innerHeight,
          maxRight: Math.max(...btns.map((b) => b.right)),
          vw: document.documentElement.clientWidth,
          xOver: d.scrollWidth - d.clientWidth,
          cardRight: Math.max(...cards.map((c) => c.right)),
          cardH: cards.map((c) => Math.round(c.height)),
          cOver: lc.scrollHeight - lc.clientHeight,
        };
      });
      expect(m.scene, `${label}: сцена брифінгу декодується`).toBeGreaterThan(0);
      expect(m.maxRight, `${label}: кнопка за правим краєм`).toBeLessThanOrEqual(m.vw);
      expect(m.cardRight, `${label}: плитка бійця за правим краєм`).toBeLessThanOrEqual(m.vw);
      expect(m.xOver, `${label}: прокрутка вбік у брифінгу`).toBeLessThanOrEqual(0);
      // висота: вікно — в межах екрана; картка одна (ADR-0354), тож прокрутка `.lo-cards` — лише на 320 × 568
      // (загін із п'яти картками поруч прокручувався на 288 і 464 px)
      expect(m.boxTop, `${label}: вікно брифінгу не вище за екран`).toBeGreaterThanOrEqual(0);
      expect(m.boxBottom, `${label}: вікно брифінгу не нижче за екран`).toBeLessThanOrEqual(m.vh);
      expect(m.cOver, `${label}: прокрутка карток брифінгу за виміром (${win.maxScroll} px)`).toBeLessThanOrEqual(win.maxScroll);
      expect(bad, 'ресурси — лише 200 image/*').toEqual([]);
      expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    });
  });
}
