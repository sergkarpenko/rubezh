// e2e/layout-gates.scenario.ts — гейти вигляду на трьох вікнах: 1366 × 768, 375 × 667, 568 × 320 (ADR-0298).
// Закріплюють, що поділ коду (мета бою, drawBattle, render.ts, main.ts) і CSS у src/styles/ не змінили вигляд: на кожному
// вікні — стартовий екран, геосцена, вікно спорядження і бій без помилок сторінки, без прокрутки вбік, із видимими
// панелями в межах вікна, з непорожніми полотнами й з усіма правилами CSS (кожен екран — свій файл теки src/styles/).
// Піксельне порівняння «до/після» — разове (scripts/device-shots.ts: 73 стани × 3 вікна, різниця — лише пульс виділення);
// тут — стійкі перевірки без знімків: сторожове правило кожного файла CSS у каскаді (падіння називає файл) і геометрія
// ключових панелей екрана (шапка, мапа й «Операції», кнопки, поле бою).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { TICK_MINUTES } from '../src/core/geo';
import { CoreMirror } from './mirror';

const SEED = 42;
const PRESET = 'норма';
// Сторожові правила: по одному простому селектору (клас чи id) із кожного файла теки src/styles/ (окрім index.css).
const STYLES_DIR = fileURLToPath(new URL('../src/styles/', import.meta.url));
const STYLE_GUARDS = readdirSync(STYLES_DIR)
  .filter((f) => f.endsWith('.css') && f !== 'index.css')
  .map((file) => {
    const css = readFileSync(STYLES_DIR + file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const simple = [...css.matchAll(/^\s*([.#][\w-]+)\s*\{/gm)].map((m) => m[1]!);
    return { file, selector: simple[Math.floor(simple.length / 2)] ?? ':root' };
  });

const TICKS_PER_DAY = 1440 / TICK_MINUTES;

const WINDOWS = [
  { width: 1366, height: 768, touch: false },
  { width: 375, height: 667, touch: true },
  { width: 568, height: 320, touch: true },
] as const;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

// Картка поради Яреми (п41.3) і сюжетна картка (початок, віха) накривають кнопки геосцени.
async function clearCards(page: Page): Promise<void> {
  for (let i = 0; i < 6; i++) {
    if (await page.locator('#tut-card').isVisible()) await page.locator('#btn-tut-ok').click();
    else if (await page.locator('#story-card').isVisible()) await page.locator('#story-card .story-pick').first().click();
    else return;
  }
}

// Прокрутки вбік немає, кожна видима з перелічених панелей — у межах вікна по ширині.
async function expectFits(page: Page, label: string, ids: readonly string[]): Promise<void> {
  const m = await page.evaluate((ids) => {
    const vw = document.documentElement.clientWidth;
    const boxes = ids.map((id) => {
      const el = document.getElementById(id);
      const r = el?.getBoundingClientRect();
      return { id, found: !!el, shown: !!r && r.width > 0 && r.height > 0, left: r?.left ?? 0, right: r?.right ?? 0 };
    });
    return { vw, scroll: document.documentElement.scrollWidth, boxes };
  }, ids);
  expect(m.scroll, `${label}: прокрутки вбік немає`).toBeLessThanOrEqual(m.vw);
  for (const b of m.boxes) {
    expect(b.found && b.shown, `${label}: #${b.id} видно`).toBe(true);
    expect(b.left, `${label}: #${b.id} за лівим краєм`).toBeGreaterThanOrEqual(-0.5);
    expect(b.right, `${label}: #${b.id} за правим краєм`).toBeLessThanOrEqual(m.vw + 0.5);
  }
}

// Полотно не порожнє: у вибірці точок — кілька різних кольорів (а не суцільна заливка чи прозорість).
async function expectPainted(page: Page, label: string, id: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate((id) => {
          const c = document.getElementById(id) as HTMLCanvasElement;
          const ctx = c.getContext('2d')!;
          const seen = new Set<string>();
          for (let y = 8; y < c.height; y += Math.max(8, Math.floor(c.height / 24))) {
            for (let x = 8; x < c.width; x += Math.max(8, Math.floor(c.width / 24))) {
              seen.add(ctx.getImageData(x, y, 1, 1).data.join(','));
            }
          }
          return seen.size;
        }, id),
      { message: `${label}: полотно #${id} намальовано` }
    )
    .toBeGreaterThan(12);
}

for (const win of WINDOWS) {
  test.describe(`гейти вигляду — ${win.width} × ${win.height}`, () => {
    test.use({ hasTouch: win.touch, isMobile: win.touch, viewport: { width: win.width, height: win.height } });

    test(`старт, геосцена, спорядження, бій — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      const label = `${win.width} × ${win.height}`;
      const tap = (sel: string) => (win.touch ? page.locator(sel).tap() : page.locator(sel).click());
      await page.addInitScript(() => {
        localStorage.setItem('rubezh.settings.tutorial', 'off');
        localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
      });
      await page.goto('./');

      // кожен файл src/styles/ у каскаді: його сторожове правило (простий селектор із середини файла) є в таблицях стилів
      const missing = await page.evaluate((guards) => {
        const sels: string[] = [];
        const walk = (list: CSSRuleList): void => {
          for (const r of Array.from(list)) {
            if ('selectorText' in r) sels.push((r as CSSStyleRule).selectorText);
            if ('cssRules' in r) walk((r as CSSGroupingRule).cssRules);
          }
        };
        for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules);
        return guards.filter((g) => !sels.some((s) => s.includes(g.selector))).map((g) => g.file);
      }, STYLE_GUARDS);
      expect(missing, `${label}: файли CSS без правил у каскаді`).toEqual([]);

      await expect(page.locator('#btn-help-close'), '«Як грати» першого запуску').toBeVisible();
      await expectFits(page, `${label}, «Як грати»`, ['btn-help-close']);
      await tap('#btn-help-close');
      await expectFits(page, `${label}, старт`, ['btn-start-new']);
      await tap('#btn-start-new');
      await page
        .locator('#new-game-more summary')
        .tap()
        .catch(() => page.locator('#new-game-more summary').click());
      await page.locator('#new-game-seed').fill(String(SEED));
      await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check();
      await expectFits(page, `${label}, нова гра`, ['btn-new-game-start']);
      await tap('#btn-new-game-start');

      await expect(page.locator('#btn-tick')).toBeVisible();
      // карти початку партії з'являються не одразу
      await page
        .locator('#story-card, #tut-card')
        .first()
        .waitFor({ timeout: 5000 })
        .catch(() => undefined);
      await clearCards(page);
      await expectFits(page, `${label}, геосцена`, ['topbar', 'btn-tick']);
      // перша місія сіду: тіки до кнопки місії, спорядження, бій
      if (await page.locator('#geo-tab-map').isVisible()) await tap('#geo-tab-map');
      await expectFits(page, `${label}, мапа`, ['geo', 'ops']);
      await expectPainted(page, label + ', геосцена', 'geo');
      const mirror = new CoreMirror(SEED, PRESET);
      for (let i = 0; i < 2 * TICKS_PER_DAY && mirror.targets().length === 0; i++) {
        // картка поради й сюжетна картка накривають кнопки — «Зрозуміло» і «Далі» закривають їх, час не йде
        await clearCards(page);
        await tap('#btn-tick');
        mirror.tick();
      }
      await clearCards(page);
      const mission = page.locator('#ops button.mission').first();
      await expect(mission, `${label}: кнопка місії`).toBeVisible();
      await tap('#ops button.mission');
      await expect(page.locator('#btn-deploy')).toBeVisible();
      await expectFits(page, `${label}, спорядження`, ['btn-deploy']);
      await tap('#btn-deploy');
      await expect(page.locator('#battle')).toBeVisible();
      await expectFits(page, `${label}, бій`, ['battle']);
      await expectPainted(page, label + ', бій', 'battle');
      const field = await page.evaluate(() => {
        const r = document.getElementById('battle')!.getBoundingClientRect();
        return { w: r.width, h: r.height, vw: document.documentElement.clientWidth, vh: innerHeight };
      });
      expect(field.w, `${label}: поле бою займає більшу частину вікна по меншій стороні`).toBeGreaterThan(
        Math.min(field.vw, field.vh) * 0.5
      );
      expect(field.h, `${label}: поле бою не вище за вікно`).toBeLessThanOrEqual(field.vh + 1);

      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });
  });
}
