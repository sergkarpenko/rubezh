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
  if (await helpClose.isVisible()) await helpClose.tap();
  await page.locator('#btn-start-new').tap();
  await page.locator('#btn-new-game-start').tap();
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
  await page.locator('#geo-tab-base').tap();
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
