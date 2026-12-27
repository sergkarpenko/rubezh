// e2e/base-heads.scenario.ts
// п66.4 (Т.641, ADR-0327 п. 3): шапка-картина приміщення накриває шапку картки на всю висоту — і звичайної картки
// («Котельня»), і широкої («Лабораторія», смуга у вкладці «Вузол» від 600 px заввишки), на портретних телефонах,
// де шапка вища за чверть ширини (аудит PR #1105: картина 4 : 1 лишала голі смуги згори й знизу).
import { expect, test, type Page } from '@playwright/test';

type Raw = { state: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any

async function openBase(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  // «Котельня» на місці 3 — правкою сейва між «Зберегти» і «Завантажити»
  const text = await page.evaluate(() => {
    (document.getElementById('btn-menu') as HTMLButtonElement).click();
    (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
    (document.getElementById('btn-save-1') as HTMLButtonElement).click();
    return localStorage.getItem('rubezh.save.1')!;
  });
  const raw = JSON.parse(text) as Raw;
  raw.state.base.places[2] = { kind: 'boiler', level: 1 };
  await page.evaluate((data) => {
    localStorage.setItem('rubezh.save.1', data);
    (document.getElementById('btn-load-1') as HTMLButtonElement).click();
    document.getElementById('btn-save-close')?.click();
  }, JSON.stringify(raw));
  await expect(page.locator('#save-dialog')).toBeHidden();
  // вкладка «Вузол» — до 1100 px; iPad в альбомі — перемикач «Місто · База» на сцені
  const tab = page.locator('#geo-tab-base');
  if (await tab.isVisible()) await tab.click();
  else await page.locator('#geo-view-base').click();
}

for (const [w, h] of [
  [320, 568],
  [390, 844],
] as const) {
  test.describe(`шапка-картина — ${w} × ${h}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: w, height: h } });
    test(`п66.4: картина накриває шапку звичайної і широкої картки — ${w} × ${h}`, async ({ page }) => {
      await openBase(page);
      for (const [place, kind] of [
        [2, 'boiler'],
        [0, 'lab'],
      ] as const) {
        await page.locator('#bv-place-' + place).tap();
        await expect(page.locator('#bv-card .bv-card-head.pic > b')).toContainText(kind === 'lab' ? 'Лабораторія' : 'Котельня');
        const m = await page.evaluate(() => {
          const head = document.querySelector('#bv-card .bv-card-head.pic')!.getBoundingClientRect();
          const pic = document.querySelector('#bv-card .bv-head-pic > i.head')!.getBoundingClientRect();
          return { head: [head.left, head.top, head.right, head.bottom], pic: [pic.left, pic.top, pic.right, pic.bottom] };
        });
        expect(m.pic[0], `${kind}: зліва`).toBeLessThanOrEqual(m.head[0] + 0.5);
        expect(m.pic[1], `${kind}: згори`).toBeLessThanOrEqual(m.head[1] + 0.5);
        expect(m.pic[2], `${kind}: справа`).toBeGreaterThanOrEqual(m.head[2] - 0.5);
        expect(m.pic[3], `${kind}: знизу`).toBeGreaterThanOrEqual(m.head[3] - 0.5);
        if (kind === 'lab' && h >= 600) expect(m.head[3] - m.head[1], 'широка: смуга на дотику').toBeGreaterThanOrEqual(84);
        await page.locator('#bv-close').tap();
      }
    });
  });
}

// Т.645 (ADR-0328, рішення власника «А»): на дотику й у вузькому вікні з мишею будь-яке приміщення відкривається на
// місці картини бази, як «Лабораторія» (до Т.645 — «Котельня» під картиною); верх картки — під шапкою, фокус — на «✕»,
// «✕» повертає картину
for (const [w, h, touch] of [
  [1194, 834, true],
  [834, 1194, true],
  [680, 800, false],
] as const) {
  test.describe(`картка на місці картини — ${w} × ${h}`, () => {
    test.use({ hasTouch: touch, isMobile: touch, viewport: { width: w, height: h } });
    test(`Т.645: «Котельня» і «Лабораторія» — замість картини — ${w} × ${h}`, async ({ page }) => {
      await openBase(page);
      const pic = page.locator('#base-view .bv-scroll');
      for (const place of [2, 0]) {
        await expect(pic).toBeVisible();
        await page.locator('#bv-place-' + place).click();
        await expect(page.locator('#bv-card')).toBeVisible();
        await expect(pic, `місце ${place + 1}: картину сховано`).toBeHidden();
        await expect(page.locator('#bv-close'), `місце ${place + 1}: фокус на «✕»`).toBeFocused();
        const m = await page.evaluate(() => {
          const bar = document.getElementById('topbar')!;
          const sticky = getComputedStyle(bar).position === 'sticky';
          return {
            top: document.getElementById('bv-card')!.getBoundingClientRect().top,
            bar: sticky ? bar.getBoundingClientRect().bottom : 0,
          };
        });
        expect(m.top, `місце ${place + 1}: верх картки — під шапкою, у вікні`).toBeGreaterThanOrEqual(m.bar);
        expect(m.top).toBeLessThan(h);
        await page.locator('#bv-close').click();
      }
      await expect(pic).toBeVisible();
    });
  });
}

// #1111: зсув картини (гортання вбік у вузькому кадрі) після «✕» той самий — base-view.ts запам'ятовує його, поки
// картину видно, і повертає після закриття картки, не покладаючись на рушій (Safari, WebKit; Chromium зсув схованого
// елемента зберігає сам — тому скидання тут моделюємо, аудит PR #1124)
async function panTo(page: Page, part: number): Promise<{ x: number; max: number }> {
  return page.evaluate(async (k) => {
    const sc = document.querySelector<HTMLElement>('#base-view .bv-scroll')!;
    sc.scrollLeft = Math.round((sc.scrollWidth - sc.clientWidth) * k);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // подія scroll — до натиску
    return { x: sc.scrollLeft, max: sc.scrollWidth - sc.clientWidth };
  }, part);
}
// як Safari: схована картина втрачає зсув (показуємо на мить, скидаємо, ховаємо знову — подія scroll прийде вже схованій)
async function dropPan(page: Page): Promise<void> {
  await page.evaluate(() => {
    const sc = document.querySelector<HTMLElement>('#base-view .bv-scroll')!;
    sc.style.display = 'block';
    sc.scrollLeft = 0;
    sc.style.display = '';
  });
}
// п81.2 (ADR-0365 п. 18): 375 × 667 і 844 × 390 більше не гортаються — гортання лишилось на 320 і 360 px завширшки
for (const [w, h] of [
  [320, 568],
  [360, 800],
] as const) {
  test.describe(`зсув картини після «✕» — ${w} × ${h}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: w, height: h } });
    test(`#1111: зсув картини зберігається після «✕» — ${w} × ${h}`, async ({ page }) => {
      await openBase(page);
      await expect(page.locator('#base-view .bv-place')).toHaveCount(12);
      const pic = page.locator('#base-view .bv-scroll');
      await expect(pic).toBeVisible();
      for (const place of [2, 0]) {
        const before = await panTo(page, place === 2 ? 1 / 3 : 2 / 3); // щоразу інший зсув — слухач бачить новий
        expect(before.max, 'картина гортається вбік').toBeGreaterThan(0);
        expect(before.x).toBeGreaterThan(0);
        // натиск через click() елемента — Playwright не гортає картину до місця перед натиском
        await page.evaluate((p) => document.getElementById('bv-place-' + p)!.click(), place);
        await expect(pic, `місце ${place + 1}: картину сховано`).toBeHidden();
        await dropPan(page);
        await page.locator('#bv-close').tap();
        await expect(pic).toBeVisible();
        expect(await pic.evaluate((sc) => sc.scrollLeft), `місце ${place + 1}: зсув після «✕»`).toBe(before.x);
      }
      // аудит PR #1124: картку відкрито, коли картину сховано вкладкою «Мапа», — зсув після «✕» той самий. З ADR-0364 п. 9
      // «Ангар» — на «Вузлі», тож з «Мапи» картку приміщення відкриває «Наступний крок», а «Кузню» — слот під картиною
      let before = await panTo(page, 1 / 2);
      await page.locator('#geo-tab-map').tap();
      await expect(pic).toBeHidden();
      await page.locator('#next-step').tap();
      await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'lab');
      await dropPan(page);
      await page.locator('#bv-close').tap();
      await expect(pic).toBeVisible();
      expect(await pic.evaluate((sc) => sc.scrollLeft), '«Наступний крок» з «Мапи»: зсув після «✕»').toBe(before.x);
      before = await panTo(page, 1 / 4);
      await page.locator('#btn-hangar-forge').tap();
      await expect(page.locator('#bv-card')).toContainText('Кузня');
      await dropPan(page);
      await page.locator('#bv-close').tap();
      await expect(pic).toBeVisible();
      expect(await pic.evaluate((sc) => sc.scrollLeft), '«Кузня» з «Ангара»: зсув після «✕»').toBe(before.x);
    });
  });
}
