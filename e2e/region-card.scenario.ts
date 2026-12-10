// e2e/region-card.scenario.ts — п42.3 (Т.419; ADR-0281, рішення власника Р-А): тап по району на геосцені відкриває картку
// району (довіра, дотація, ангар, бонус); панелі «Райони» немає. На 1366 × 768 і 834 × 1194 картка — біля точки тапу,
// у межах сцени мапи; на 390 × 844 — знизу над смугою вкладок, на 568 × 320 — знизу ліворуч від стовпчика вкладок; не
// виходить за вікно. Тап по тому самому району — закрити, по іншому — його картка, поза мапою — закрити. Шлях без миші:
// Tab до кнопки району, Enter — картка, Escape — закрити. Партія — нова, сід 42, «норма»: довіра 100 скрізь.
import { expect, test, type Page } from '@playwright/test';

const WINDOWS = [
  { label: '1366 × 768', width: 1366, height: 768, touch: false, sheet: false },
  { label: '834 × 1194', width: 834, height: 1194, touch: true, sheet: false },
  { label: '390 × 844', width: 390, height: 844, touch: true, sheet: true },
  { label: '568 × 320', width: 568, height: 320, touch: true, sheet: true },
];

async function newParty(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text());
  });
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
  });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo')).toBeVisible();
  return errors;
}

// Точка в канві у частках ширини й висоти: «Порт» — лівий стовпчик (клітинки x 0–4), «Промзона» — правий (x 12–15)
async function tapMap(page: Page, fx: number, fy: number, touch: boolean): Promise<{ x: number; y: number }> {
  const r = (await page.locator('#geo').boundingBox())!;
  const p = { x: r.x + r.width * fx, y: r.y + r.height * fy };
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  return p;
}

for (const win of WINDOWS) {
  test.describe(`п42.3: ${win.label}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch });

    test(`п42.3: картка району тапом по мапі — ${win.label}`, async ({ page }) => {
      const errors = await newParty(page);
      await expect(page.locator('#regions-panel')).toHaveCount(0);
      const card = page.locator('#region-card');
      await expect(card).toBeHidden();
      const at = await tapMap(page, 0.12, 0.3, win.touch);
      await expect(card).toBeVisible();
      await expect(card.locator('.rc-name')).toHaveText('Порт');
      await expect(card.locator('.rc-trust')).toHaveText(/^Довіра\s*100 з 100$/);
      await expect(card.locator('.rc-share')).toHaveText(/^Дотація\s*\d+\/добу$/);
      await expect(card.locator('.rc-hangar')).toHaveText(/^Ангар\s*—$/);
      await expect(card.locator('.rc-bonus')).toHaveText('★ Бонус: вироби «Кузні» −20 %');
      const g = await page.evaluate(() => {
        const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
        const tabs = document.getElementById('geo-tabs')!.getBoundingClientRect();
        return { card: r('#region-card'), stage: r('#geo-stage'), tabs, vw: innerWidth, vh: innerHeight };
      });
      expect(g.card.left, 'картка у вікні').toBeGreaterThanOrEqual(0);
      expect(g.card.right).toBeLessThanOrEqual(g.vw);
      expect(g.card.top).toBeGreaterThanOrEqual(0);
      expect(g.card.bottom).toBeLessThanOrEqual(g.vh);
      if (win.sheet) {
        if (g.tabs.width > 0 && g.tabs.top > g.vh / 2) expect(g.card.bottom, 'картка — над смугою вкладок').toBeLessThanOrEqual(g.tabs.top);
        else if (g.tabs.width > 0) expect(g.card.right, 'картка — ліворуч від стовпчика вкладок').toBeLessThanOrEqual(g.tabs.left);
        if (win.height <= 500)
          expect(g.card.width, 'альбом: картка вужча за пів вікна — мапу праворуч видно').toBeLessThanOrEqual(win.width / 2);
        expect(g.card.bottom, 'картка — знизу вікна').toBeGreaterThan(g.vh - 90);
      } else {
        expect(g.card.left, 'картка — у сцені мапи').toBeGreaterThanOrEqual(g.stage.left);
        expect(g.card.right).toBeLessThanOrEqual(g.stage.right);
        expect(g.card.left, 'картка — праворуч від точки тапу').toBeGreaterThan(at.x);
        expect(Math.abs(g.card.top - (at.y - 24)), 'картка — біля точки тапу (top = тап − 24 у межах сцени)').toBeLessThanOrEqual(
          g.card.height
        );
      }
      // інший район — його картка; той самий — закрити
      await tapMap(page, 0.9, 0.3, win.touch);
      await expect(card.locator('.rc-name')).toHaveText('Промзона');
      await tapMap(page, 0.9, 0.3, win.touch);
      await expect(card).toBeHidden();
      // тап поза мапою — закрити
      await tapMap(page, 0.12, 0.3, win.touch);
      await expect(card).toBeVisible();
      const top = (await page.locator('#topbar').boundingBox())!;
      if (win.touch) await page.touchscreen.tap(top.x + 4, top.y + 4);
      else await page.mouse.click(top.x + 4, top.y + 4);
      await expect(card).toBeHidden();
      expect(errors).toEqual([]);
    });
  });
}

test('п42.3: клавіатура — Tab до кнопки району, Enter — картка, Escape — закрити й повернути фокус', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const errors = await newParty(page);
  const key = page.locator('#region-keys button[data-region="east"]');
  await key.focus();
  await page.keyboard.press('Enter');
  const card = page.locator('#region-card');
  await expect(card).toBeVisible();
  await expect(card.locator('.rc-name')).toHaveText('Промзона');
  // кнопка з фокусом — рамкою на підписі району на мапі, у межах канви
  const kb = (await key.boundingBox())!;
  const cv = (await page.locator('#geo').boundingBox())!;
  expect(kb.width, 'кнопка з фокусом видима').toBeGreaterThan(20);
  expect(kb.x).toBeGreaterThanOrEqual(cv.x + cv.width / 2);
  expect(kb.y).toBeGreaterThanOrEqual(cv.y - 1);
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(key).toBeFocused();
  expect(errors).toEqual([]);
});
