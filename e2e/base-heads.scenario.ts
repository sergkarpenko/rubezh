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

// #1111: зсув картини (гортання вбік у вузькому кадрі) після «✕» той самий — base-view.ts запам'ятовує його до того,
// як картка сховає картину (display: none), і повертає після закриття, не покладаючись на рушій (Safari, WebKit)
for (const [w, h] of [
  [375, 667],
  [844, 390],
] as const) {
  test.describe(`зсув картини після «✕» — ${w} × ${h}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: w, height: h } });
    test(`#1111: зсув картини зберігається після «✕» — ${w} × ${h}`, async ({ page }) => {
      await openBase(page);
      await expect(page.locator('#base-view .bv-place')).toHaveCount(12);
      const pic = page.locator('#base-view .bv-scroll');
      await expect(pic).toBeVisible();
      for (const place of [2, 0]) {
        // натиск через click() елемента — Playwright не гортає картину до місця перед натиском
        const before = await page.evaluate((p) => {
          const sc = document.querySelector<HTMLElement>('#base-view .bv-scroll')!;
          sc.scrollLeft = Math.round((sc.scrollWidth - sc.clientWidth) / 3);
          const r = { x: sc.scrollLeft, max: sc.scrollWidth - sc.clientWidth };
          document.getElementById('bv-place-' + p)!.click();
          return r;
        }, place);
        expect(before.max, 'картина гортається вбік').toBeGreaterThan(0);
        expect(before.x).toBeGreaterThan(0);
        await expect(pic, `місце ${place + 1}: картину сховано`).toBeHidden();
        await page.locator('#bv-close').tap();
        await expect(pic).toBeVisible();
        expect(await pic.evaluate((sc) => sc.scrollLeft), `місце ${place + 1}: зсув після «✕»`).toBe(before.x);
      }
    });
  });
}
