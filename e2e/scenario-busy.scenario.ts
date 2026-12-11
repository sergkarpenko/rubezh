// e2e/scenario-busy.scenario.ts — п46.6 (Т.454, ADR-0286): гейт п46.5 (беклог 209 (д)). Після вибору віхи в «Сценаріях» бот
// ≈ 0,6–1,3 с збирає партію; весь цей час натиснутий пункт показує «Бот веде партію…», кнопки вікна вимкнено, а коли гра
// відкрилась — напис і кнопки повернуто. Юніт-тест (screens.test.ts) ганяє це без rAF; тут — у справжньому браузері,
// де збірка йде після малювання кадру. Гру не змінює.
import { expect, test } from '@playwright/test';

const BUSY = 'Бот веде партію…';
const WINDOWS = [
  { label: '1366 × 768', width: 1366, height: 768, touch: false },
  { label: '375 × 667', width: 375, height: 667, touch: true },
  { label: '568 × 320', width: 568, height: 320, touch: true },
];

for (const win of WINDOWS) {
  test.describe(`п46.6: «Сценарії» — ${win.label}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch });

    test(`п46.6: «${BUSY}» видно, поки бот збирає партію, — ${win.label}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.addInitScript(() => {
        localStorage.setItem('rubezh.settings.story', 'off');
        localStorage.setItem('rubezh.settings.tutorial', 'off');
      });
      await page.goto('./');
      const helpClose = page.locator('#btn-help-close');
      if (await helpClose.isVisible()) await helpClose.click();
      await page.locator('#btn-start-scenarios').click();
      const item = page.locator('.scenario-item[data-scenario="kinds"]');
      await expect(item).toBeVisible();
      const idle = (await item.locator('.scenario-desc').textContent()) ?? '';
      expect(idle, 'опис пункту до натискання').not.toBe(BUSY);
      expect(idle.length).toBeGreaterThan(0);
      // спостерігач у сторінці: збірка тримає головний потік, тож стан «зайнято» з Playwright не спіймати — пишемо його зсередини
      await page.evaluate((busy) => {
        const w = window as unknown as { __busy: { text: string; disabled: number; total: number; cls: boolean; aria: string | null }[] };
        w.__busy = [];
        const it = document.querySelector<HTMLElement>('.scenario-item[data-scenario="kinds"]')!;
        const desc = it.querySelector<HTMLElement>('.scenario-desc')!;
        const dlg = it.closest('.dialog, [role="dialog"], div')!.parentElement ?? document.body;
        new MutationObserver(() => {
          if (desc.textContent !== busy) return;
          const bs = [...document.querySelectorAll<HTMLButtonElement>('.scenario-item, #btn-scenario-cancel')];
          w.__busy.push({
            text: desc.textContent ?? '',
            disabled: bs.filter((b) => b.disabled).length,
            total: bs.length,
            cls: it.classList.contains('busy'),
            aria: it.getAttribute('aria-busy'),
          });
        }).observe(dlg, { childList: true, subtree: true, characterData: true, attributes: true });
      }, BUSY);
      await item.click();
      await expect(page.locator('#geo-panel')).toBeVisible({ timeout: 20_000 });
      const seen = await page.evaluate(() => (window as unknown as { __busy: unknown[] }).__busy);
      expect(seen.length, `«${BUSY}» з'явилось у пункті`).toBeGreaterThan(0);
      const first = seen[0] as { disabled: number; total: number; cls: boolean; aria: string | null };
      expect(first.cls, 'клас busy').toBe(true);
      expect(first.aria, 'aria-busy').toBe('true');
      expect(first.disabled, 'усі кнопки вікна вимкнено').toBe(first.total);
      expect(first.total).toBeGreaterThan(1);
      // після відкриття гри вікно закрите, а пункт повернуто до опису й кнопки — до робочих (старт «Сценаріїв» знову відкривається)
      await expect(page.locator('.scenario-item.busy')).toHaveCount(0);
      await expect(item.locator('.scenario-desc')).toHaveText(idle);
      expect(await page.locator('.scenario-item[disabled], #btn-scenario-cancel[disabled]').count()).toBe(0);
      expect(errors).toEqual([]);
    });
  });
}
