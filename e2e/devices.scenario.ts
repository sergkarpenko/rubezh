// e2e/devices.scenario.ts
// п64.3 (Т.626, ADR-0324 п. 3): вади, знайдені знімками пристроїв (`scripts/device-shots.ts`) перед 1.0.0.
// - «Налаштування» на вузькому телефоні: назва тумблера в один рядок трьома мовами — на 320 px доріжка 38 px лишала
//   назві 68 px, і «Навчання» / «Animation» рвалися посеред слова («Навчанн|я»); 360 px — найвужча ширина без
//   правила `max-width: 359px` (доріжка 46 px, запас ≈ 3 px).
import { expect, test } from '@playwright/test';

for (const lang of ['uk', 'en', 'de'] as const) {
  for (const width of [320, 360, 375]) {
    test.describe(`тумблери «Налаштувань» — ${lang}, ${width} px`, () => {
      test.use({ viewport: { width, height: 568 }, hasTouch: true, isMobile: true });
      test(`назва тумблера в один рядок — ${lang}, ${width} px`, async ({ page }) => {
        await page.goto('./?lang=' + lang);
        const helpClose = page.locator('#btn-help-close');
        if (await helpClose.isVisible()) await helpClose.click();
        await page.locator('#btn-start-settings').click();
        await expect(page.locator('.settings-switch').first()).toBeVisible();
        const names = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('.settings-switch-name')].map((n) => {
            const r = document.createRange();
            r.selectNodeContents(n);
            const tops = new Set([...r.getClientRects()].map((c) => Math.round(c.top)));
            return { text: n.textContent ?? '', lines: tops.size };
          })
        );
        expect(names.length, 'тумблерів').toBeGreaterThanOrEqual(4);
        for (const n of names) expect(n.lines, `«${n.text}» — один рядок`).toBe(1);
      });
    });
  }
}
