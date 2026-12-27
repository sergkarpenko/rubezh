// e2e/battle-log.scenario.ts — журнал у бою. п58.3 (Т.570, ADR-0307 EARS 8): фільтр «Бій» на час бою. Т.575 (ADR-0309
// п. 2; Supersedes ADR-0307 п. 3, 8, 9 — висувну панель з ручкою прибрано): поза колонкою ≥ 1280 px і 8:5 журнал у бою
// схований і відкривається вікном поверх гри — кнопкою «Журнал» у стрічці бою, значком у шапці чи клавішею L; вікно — у
// межах вікна браузера, «✕» зверху, «✕» і Esc закривають (фокус — на кнопку, що відкривала). На 1366 × 768 — колонка
// праворуч, як до п58.3; вужче вікно посеред бою — колонка ховається. ADR-0313 (хвіст #1003): кнопка «Журнал» у стрічці — лише на телефоні
// (шапку прокручено за край), інакше журнал відкриває значок у шапці — одна кнопка.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { TICK_MINUTES } from '../src/core/geo';
import { CoreMirror } from './mirror';

const SEED = 42;
const PRESET = 'норма';
const TICKS_PER_DAY = 1440 / TICK_MINUTES;

const WINDOWS = [
  { width: 320, height: 568, touch: true, column: false },
  { width: 375, height: 667, touch: true, column: false },
  { width: 568, height: 320, touch: true, column: false },
  { width: 834, height: 1194, touch: true, column: false },
  { width: 1366, height: 768, touch: false, column: true },
] as const;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

async function clearCards(page: Page): Promise<void> {
  for (let i = 0; i < 6; i++) {
    if (await page.locator('#tut-card').isVisible()) await page.locator('#btn-tut-ok').click();
    else if (await page.locator('#story-card').isVisible()) await page.locator('#story-card .story-pick').first().click();
    else return;
  }
}

// вікно журналу поверх гри: у межах вікна, «✕» зверху (не під тлом чи полем), стрічка записів видно
async function expectWindow(page: Page, label: string): Promise<void> {
  await expect(page.locator('body'), `${label}: журнал — вікно поверх гри`).toHaveClass(/log-modal/);
  const m = await page.evaluate(() => {
    const r = document.getElementById('journal')!.getBoundingClientRect();
    const x = document.getElementById('btn-log-expand')!.getBoundingClientRect();
    return {
      box: [r.left, r.top, r.right, r.bottom],
      vw: document.documentElement.clientWidth,
      vh: innerHeight,
      log: document.getElementById('log')!.clientHeight,
      close: document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2)?.id,
    };
  });
  expect(m.box[0], `${label}: вікно у вікні браузера`).toBeGreaterThanOrEqual(0);
  expect(m.box[1]).toBeGreaterThanOrEqual(0);
  expect(m.box[2]).toBeLessThanOrEqual(m.vw);
  expect(m.box[3]).toBeLessThanOrEqual(m.vh);
  expect(m.log, `${label}: стрічка журналу`).toBeGreaterThanOrEqual(60);
  expect(m.close, `${label}: «✕» зверху`).toBe('btn-log-expand');
}

// аудит PR #994: умова колонки журналу в JS (COLUMN_QUERY) — та сама, що медіазапит колонки в CSS
test('п58.3: умова колонки журналу однакова в battle-log.ts і responsive.css', () => {
  const ts = readFileSync(new URL('../src/ui/battle-log.ts', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/responsive.css', import.meta.url), 'utf8');
  const query = /COLUMN_QUERY = '([^']+)'/.exec(ts)?.[1];
  expect(query, 'COLUMN_QUERY у battle-log.ts').toBeDefined();
  expect(css).toContain(`@media ${query!} {`);
});

for (const win of WINDOWS) {
  test.describe(`Т.575: журнал у бою — ${win.width} × ${win.height}`, () => {
    test.use({ hasTouch: win.touch, isMobile: win.touch, viewport: { width: win.width, height: win.height } });

    test(`Т.575: ${win.column ? 'колонка журналу' : 'вікно журналу поверх гри'} і фільтр «Бій» — ${win.width} × ${win.height}`, async ({
      page,
    }) => {
      const errors = watchErrors(page);
      const label = `${win.width} × ${win.height}`;
      const tap = (sel: string) => (win.touch ? page.locator(sel).tap() : page.locator(sel).click());
      await page.addInitScript(() => {
        localStorage.setItem('rubezh.settings.tutorial', 'off');
        localStorage.setItem('rubezh.settings.fullBattleLow', '0'); // Т.703 (ADR-0346): тут — звичайний вигляд
        localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
      });
      await page.goto('./');
      await tap('#btn-help-close');
      await tap('#btn-start-new');
      await page.locator('#new-game-more summary').click();
      await page.locator('#new-game-seed').fill(String(SEED));
      await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check();
      await tap('#btn-new-game-start');
      await expect(page.locator('#btn-tick')).toBeVisible();
      await page
        .locator('#story-card, #tut-card')
        .first()
        .waitFor({ timeout: 5000 })
        .catch(() => undefined);
      await clearCards(page);
      if (await page.locator('#geo-tab-map').isVisible()) await tap('#geo-tab-map');
      const mirror = new CoreMirror(SEED, PRESET);
      for (let i = 0; i < 2 * TICKS_PER_DAY && mirror.targets().length === 0; i++) {
        await clearCards(page);
        await tap('#btn-tick');
        mirror.tick();
      }
      await clearCards(page);
      // до бою — фільтр «Усе»; бій вмикає «Бій» (ADR-0307 EARS 8)
      await expect(page.locator('#log-tab-all')).toHaveClass(/active/);
      await tap('#ops button.mission');
      await tap('#btn-deploy');
      await expect(page.locator('#battle')).toBeVisible();
      await expect(page.locator('#log-tab-battle'), `${label}: у бою — фільтр «Бій»`).toHaveClass(/active/);
      // висувної панелі п58.3 немає: ні ручки, ні «✕» панелі
      await expect(page.locator('#blog-grip')).toHaveCount(0);
      await expect(page.locator('#blog-close')).toHaveCount(0);
      const journal = page.locator('#journal');
      const btn = page.locator('#btn-blog');

      if (win.column) {
        // ≥ 1280 px і 8:5 — колонка праворуч, як до п58.3: кнопки «Журнал» у стрічці немає
        await expect(btn).toBeHidden();
        await expect(journal).toBeVisible();
        const m = await page.evaluate(() => ({
          journal: document.getElementById('journal')!.getBoundingClientRect().left,
          field: document.getElementById('battle')!.getBoundingClientRect().right,
        }));
        expect(m.journal, `${label}: колонка праворуч від поля`).toBeGreaterThan(m.field);
        // значок у шапці — вікно поверх колонки; «✕» — знову колонка
        await page.locator('#btn-log').click();
        await expectWindow(page, `${label}, вікно з колонки`);
        await page.locator('#btn-log-expand').click();
        await expect(page.locator('body')).not.toHaveClass(/log-modal/);
        await expect(journal, `${label}: знову колонка`).toBeVisible();
        // аудит PR #994: вікно вужчає посеред бою — колонка ховається, журнал відкриває значок у шапці (ADR-0313: другої
        // кнопки в стрічці немає); ширшає — знову колонка
        await page.setViewportSize({ width: 1100, height: 768 });
        await expect(btn, '1100 × 768: другої кнопки журналу немає').toBeHidden();
        await expect(journal, '1100 × 768: журнал схований').toBeHidden();
        await page.locator('#btn-log').click();
        await expectWindow(page, '1100 × 768');
        await page.keyboard.press('Escape');
        await expect(journal).toBeHidden();
        await page.setViewportSize({ width: win.width, height: win.height });
        await expect(journal, `${label}: знову колонка`).toBeVisible();
        await expect(btn).toBeHidden();
        await expect(page.locator('#log-tab-battle')).toHaveClass(/active/);
        expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
        return;
      }

      // поза колонкою: журнал схований; ADR-0313 (хвіст #1003, фідбек власника «дві кнопки журналу в бою») — кнопка «Журнал» у стрічці
      // лише на телефоні, де шапку прокручено за край; на iPad шапка видна — стрічка без кнопки, вхід — значок у шапці
      await expect(journal, `${label}: у бою журнал схований`).toBeHidden();
      if (win.width >= 600 && win.height > 480) {
        await expect(btn, `${label}: друга кнопка журналу в стрічці`).toBeHidden();
        await expect(page.locator('#btn-log')).toBeInViewport();
        await tap('#btn-log');
        await expectWindow(page, `${label}, значок`);
        await expect(page.locator('#btn-log')).toHaveAttribute('aria-expanded', 'true');
        await tap('#btn-log-expand');
        await expect(journal).toBeHidden();
        await expect(page.locator('#btn-log')).toBeFocused();
        await expect(page.locator('#btn-log')).toHaveAttribute('aria-expanded', 'false');
        // клавіша L — те саме вікно; Esc — закриває
        await page.keyboard.press('l');
        await expectWindow(page, `${label}, L`);
        await page.keyboard.press('Escape');
        await expect(journal).toBeHidden();
        expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
        return;
      }
      await expect(btn).toBeVisible();
      await btn.scrollIntoViewIfNeeded();
      const b = (await btn.boundingBox())!;
      expect(Math.min(b.width, b.height), `${label}: «Журнал» — ціль 44 px`).toBeGreaterThanOrEqual(win.touch ? 44 : 24);
      // Т.577 (ADR-0311): значок без підпису, назва в aria-label
      await expect(btn).toHaveAttribute('aria-label', 'Журнал');
      await expect(btn.locator(':scope > svg.btn-glyph')).toHaveCount(1);
      await tap('#btn-blog');
      await expectWindow(page, label);
      await expect(btn).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('#log-tab-battle')).toHaveClass(/active/);
      await expect(page.locator('#log li').first()).toBeVisible();
      // аудит PR #999: клавіші бою під вікном журналу не діють — E не завершує хід, Esc лише закриває вікно
      const turn = await page.locator('#bctx-turn').innerText();
      await page.keyboard.press('e');
      await expect(page.locator('#bctx-turn'), `${label}: E під вікном журналу хід не завершує`).toHaveText(turn);
      await expect(page.locator('body')).toHaveClass(/log-modal/);
      // «✕» закриває, фокус — на «Журнал»
      await tap('#btn-log-expand');
      await expect(journal).toBeHidden();
      await expect(page.locator('body')).not.toHaveClass(/log-modal/);
      await expect(btn).toBeFocused();
      await expect(btn).toHaveAttribute('aria-expanded', 'false');
      // клавіша L — відкриває й закриває те саме вікно; Esc — закриває
      await page.keyboard.press('l');
      await expectWindow(page, `${label}, L`);
      await page.keyboard.press('l');
      await expect(journal).toBeHidden();
      await page.keyboard.press('l');
      await page.keyboard.press('Escape');
      await expect(journal).toBeHidden();
      // #1089 (рішення власника «В»): у шапці бою на телефоні другого значка журналу немає; у портреті немає й шапки —
      // «Меню» у стрічці бою, в альбомі — у шапці (прокручується за край)
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(page.locator('#btn-log'), `${label}: значка журналу в шапці немає`).toBeHidden();
      const portrait = win.height > win.width;
      await expect(page.locator('#topbar'), `${label}: шапка в бою`).toBeVisible({ visible: !portrait });
      // кінець бою (вихід на старт) повертає фільтр до бою (ADR-0307 EARS 8, аудит PR #994), кнопки «Журнал» немає
      await tap(portrait ? '#btn-bmenu' : '#btn-menu');
      await tap('#btn-menu-exit');
      await tap('#btn-exit-yes');
      await expect(page.locator('#btn-start-new')).toBeVisible();
      expect(await page.evaluate(() => document.body.classList.contains('blog-btn')), `${label}: після бою кнопки немає`).toBe(false);
      await expect(page.locator('#log-tab-all'), `${label}: після бою — фільтр до бою`).toHaveClass(/active/);
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });
  });
}
