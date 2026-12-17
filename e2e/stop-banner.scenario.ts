// e2e/stop-banner.scenario.ts — Т.414 (ADR-0280; рішення власника «Як радиш» 09.12.2026): «До події» — одна, у шапці;
// плашка зупинки часу під шапкою з рядком події з журналу; журнал поза боєм — модальне вікно (L, Esc, тап по тлу, «✕»).
// Партія — нова, сід 42, «норма»: перша зупинка «До події» — виявлення зонда №1 о Д1 09:30 (як Т.43 у main.ui.test.ts).
import { expect, test, type Page } from '@playwright/test';

const WINDOWS = [
  { label: '1366 × 768', width: 1366, height: 768, touch: false },
  { label: '390 × 844', width: 390, height: 844, touch: true },
  { label: '568 × 320', width: 568, height: 320, touch: true },
];

async function newParty(page: Page, tutorial = false): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text());
  });
  await page.addInitScript((tut) => {
    if (!tut) localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
  }, tutorial);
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
      await expect(page.getByRole('button', { name: 'До події', exact: true })).toHaveCount(1); // Т.577: значок, назва в aria-label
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

// аудит PR #790: з навчанням перша зупинка «До події» — виявлення зонда, і тоді ж з'являється картка «Зонд»; угорі
// (телефон у портреті, iPad mini в альбомі) вона накривала плашку — плашка стає під неї, кнопки обох не накриті
for (const win of [
  { label: '390 × 844', width: 390, height: 844 },
  { label: '1133 × 744', width: 1133, height: 744 },
  { label: '568 × 320', width: 568, height: 320 },
]) {
  test.describe(`Т.414: з навчанням — ${win.label}`, () => {
    test.use({ viewport: { width: win.width, height: win.height }, hasTouch: true });

    test(`Т.414: картка навчання не накриває плашку зупинки — ${win.label}`, async ({ page }) => {
      const errors = await newParty(page, true);
      const card = page.locator('#tut-card');
      for (let i = 0; i < 5 && (await card.isVisible()); i++) await page.locator('#btn-tut-ok').tap();
      await page.locator('#btn-event').tap();
      await expect(page.locator('#stop-banner')).toBeVisible();
      await expect(card).toBeVisible();
      const hits = await page.evaluate(() =>
        [...document.querySelectorAll('#stop-banner button, #tut-card button')]
          .filter((e) => (e as HTMLElement).offsetParent !== null)
          .map((e) => {
            const r = e.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return e.id + ':' + (hit === e || e.contains(hit));
          })
      );
      expect(
        hits.filter((h) => h.endsWith(':false')),
        'кнопки плашки й картки не накриті'
      ).toEqual([]);
      expect(hits.filter((h) => h.startsWith('stop-banner'))).toHaveLength(2);
      // картку закрито — плашка повертається під шапку
      await page.locator('#btn-tut-ok').tap();
      const g = await page.evaluate(() => [
        document.getElementById('stop-banner')!.getBoundingClientRect().top,
        document.getElementById('topbar')!.getBoundingClientRect().bottom,
      ]);
      if (!(await card.isVisible())) expect(Math.round(g[0] - g[1]), 'плашка — під шапкою').toBe(6);
      expect(errors).toEqual([]);
    });
  });
}
