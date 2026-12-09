// e2e/stop-banner.scenario.ts — Т.414 (ADR-0280; рішення власника «Як радиш» 09.12.2026): «До події» — одна, у шапці;
// плашка зупинки часу під шапкою з рядком події з журналу; журнал поза боєм — модальне вікно (L, Esc, тап по тлу, «✕»).
// Партія — нова, сід 42, «норма»: перша зупинка «До події» — виявлення зонда №1 о Д1 09:30 (як Т.43 у main.ui.test.ts).
import { expect, test, type Page } from '@playwright/test';

const WINDOWS = [
  { label: '1366 × 768', width: 1366, height: 768, touch: false },
  { label: '390 × 844', width: 390, height: 844, touch: true },
  { label: '568 × 320', width: 568, height: 320, touch: true },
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

for (const win of WINDOWS) {
  test.describe(`Т.414: ${win.label}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: win.touch });

    test(`Т.414: одна «До події», плашка зупинки, журнал вікном — ${win.label}`, async ({ page }) => {
      const errors = await newParty(page);
      // 1. «До події» — одна, у шапці; у порожніх «Операціях» — лише рядок
      await expect(page.locator('#ops .op-empty')).toHaveText('Операцій немає — сенсорна сітка стежить за небом. Рухайте час.');
      await expect(page.locator('#ops button')).toHaveCount(0);
      await expect(page.locator('button', { hasText: 'До події' })).toHaveCount(1);
      // 2. плашка зупинки — під шапкою, у вікні, рядок — той самий, що в журналі
      const banner = page.locator('#stop-banner');
      await expect(banner).toBeHidden();
      await page.locator('#btn-event').click();
      await expect(banner).toBeVisible();
      await expect(page.locator('#stop-banner-head')).toHaveText('Зупинка · Д1 09:30');
      await expect(page.locator('#stop-banner-lines li')).toHaveText(['Виявлено зонд Розриву №1']);
      const g = await page.evaluate(() => {
        const b = document.getElementById('stop-banner')!.getBoundingClientRect();
        return {
          top: b.top,
          bottom: b.bottom,
          left: b.left,
          right: b.right,
          head: document.getElementById('topbar')!.getBoundingClientRect().bottom,
          vw: window.innerWidth,
          vh: window.innerHeight,
          hits: [...document.querySelectorAll('#stop-banner button')].map((e) => {
            const r = e.getBoundingClientRect();
            return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e;
          }),
        };
      });
      expect(g.top, 'плашка — під шапкою').toBeGreaterThanOrEqual(g.head);
      expect(g.left).toBeGreaterThanOrEqual(0);
      expect(g.right).toBeLessThanOrEqual(g.vw);
      expect(g.bottom, 'плашка у вікні').toBeLessThanOrEqual(g.vh);
      expect(g.hits, 'кнопки плашки не накриті').toEqual([true, true]);
      // «Журнал (L)» — вікно журналу, плашка зникає
      await page.locator('#stop-banner-log').click();
      await expect(banner).toBeHidden();
      await expect(page.locator('body')).toHaveClass(/log-modal/);
      await expect(page.locator('#log li').first()).toBeVisible();
      await expect(page.locator('#log')).toContainText('Виявлено зонд Розриву №1');
      const m = await page.evaluate(() => {
        const r = document.getElementById('journal')!.getBoundingClientRect();
        const x = document.getElementById('btn-log-expand')!.getBoundingClientRect();
        return {
          top: r.top,
          bottom: r.bottom,
          left: r.left,
          right: r.right,
          vw: window.innerWidth,
          vh: window.innerHeight,
          log: document.getElementById('log')!.clientHeight,
          closeTop: document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2)?.id,
          headCovered: document.elementFromPoint(window.innerWidth / 2, 4)?.closest('#topbar') === null,
        };
      });
      expect(m.top, 'вікно журналу у вікні').toBeGreaterThanOrEqual(0);
      expect(m.left).toBeGreaterThanOrEqual(0);
      expect(m.right).toBeLessThanOrEqual(m.vw);
      expect(m.bottom).toBeLessThanOrEqual(m.vh);
      expect(m.log, 'стрічка журналу').toBeGreaterThanOrEqual(120);
      expect(m.closeTop, '«✕» журналу — зверху').toBe('btn-log-expand');
      expect(m.headCovered, 'шапка — під вікном журналу').toBe(true);
      await page.keyboard.press('Escape');
      await expect(page.locator('body')).not.toHaveClass(/log-modal/);
      await expect(page.locator('#journal')).toBeHidden();
      // 3. L — журнал; під вікном пробіл час не рухає; L вдруге — закрити; тап по тлу — закрити
      await page.keyboard.press('l');
      await expect(page.locator('body')).toHaveClass(/log-modal/);
      // пробіл без фокуса на кнопці («✕» у фокусі пробіл натискає сам — закриває журнал, як кнопку браузера)
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press(' ');
      await expect(page.locator('#clock')).toHaveText('Д1 09:30');
      await expect(page.locator('body')).toHaveClass(/log-modal/);
      await page.keyboard.press('l');
      await expect(page.locator('body')).not.toHaveClass(/log-modal/);
      await page.keyboard.press('l');
      // до 599 px завширшки вікно журналу — на весь екран (тла не видно): закриває «✕»
      if (win.width >= 600) await page.mouse.click(2, win.height - 2);
      else await page.locator('#btn-log-expand').click();
      await expect(page.locator('body')).not.toHaveClass(/log-modal/);
      // наступний рух часу ховає плашку
      await page.locator('#btn-event').click();
      await expect(banner).toBeVisible();
      await page.locator('#btn-tick').click();
      await expect(banner).toBeHidden();
      expect(errors).toEqual([]);
    });
  });
}
