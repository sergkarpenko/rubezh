// e2e/battle-log.scenario.ts — п58.3 (Т.570, ADR-0307 п. 3, 8, 9, EARS 7, 8): журнал у бою — висувна панель знизу поверх
// поля з ручкою. Гейти висоти й перекриття на 320 × 568, 375 × 667, 568 × 320, 834 × 1194 (панель) і 1366 × 768 (колонка
// праворуч, як до п58.3): перший бій — панель відкрита на найменшій висоті, фільтр «Бій»; панель — у межах поля і не
// перекриває тулбар бою і смугу загону ні на найменшій, ні на найбільшій висоті; ручка тягне висоту до всього поля,
// висота зберігається в налаштуваннях пристрою; «✕» ховає, «Журнал» у стрічці бою відкриває.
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

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

async function boxes(page: Page) {
  return page.evaluate(() => {
    const box = (id: string) => {
      const r = document.getElementById(id)!.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    return { journal: box('journal'), field: box('battle'), toolbar: box('btoolbar'), squad: box('bsquad'), vh: innerHeight };
  });
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
}

function expectPanel(m: Awaited<ReturnType<typeof boxes>>, label: string): void {
  expect(overlaps(m.journal, m.toolbar), `${label}: панель не перекриває тулбар бою`).toBe(false);
  expect(overlaps(m.journal, m.squad), `${label}: панель не перекриває смугу загону`).toBe(false);
  expect(m.journal.bottom, `${label}: нижній край панелі — нижній край поля`).toBeCloseTo(m.field.bottom, 0);
  expect(m.journal.top, `${label}: панель не вища за поле`).toBeGreaterThanOrEqual(m.field.top - 0.5);
  expect(m.journal.left, `${label}: панель — на ширину поля (ліворуч)`).toBeCloseTo(m.field.left, 0);
  expect(m.journal.right, `${label}: панель — на ширину поля (праворуч)`).toBeCloseTo(m.field.right, 0);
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
  test.describe(`п58.3: журнал бою — ${win.width} × ${win.height}`, () => {
    test.use({ hasTouch: win.touch, isMobile: win.touch, viewport: { width: win.width, height: win.height } });

    test(`п58.3: ${win.column ? 'колонка журналу' : 'висувна панель з ручкою'} і фільтр «Бій» — ${win.width} × ${win.height}`, async ({
      page,
    }) => {
      const errors = watchErrors(page);
      const label = `${win.width} × ${win.height}`;
      const tap = (sel: string) => (win.touch ? page.locator(sel).tap() : page.locator(sel).click());
      await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off'));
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
      // до бою — фільтр «Усе»; бій вмикає «Бій» (EARS 8)
      await expect(page.locator('#log-tab-all')).toHaveClass(/active/);
      await tap('#ops button.mission');
      await tap('#btn-deploy');
      await expect(page.locator('#battle')).toBeVisible();
      await expect(page.locator('#log-tab-battle'), `${label}: у бою — фільтр «Бій»`).toHaveClass(/active/);

      if (win.column) {
        // ≥ 1280 px і 8:5 — колонка праворуч, як до п58.3: журнал не в полі, кнопки «Журнал» у стрічці немає
        await expect(page.locator('#btn-blog')).toBeHidden();
        await expect(page.locator('#journal')).toBeVisible();
        const inStage = await page.evaluate(() => document.getElementById('battle-stage')!.contains(document.getElementById('journal')));
        expect(inStage, `${label}: журнал — колонкою, не панеллю над полем`).toBe(false);
        const m = await boxes(page);
        expect(m.journal.left, `${label}: колонка праворуч від поля`).toBeGreaterThan(m.field.right);
        // аудит PR #994: вікно вужчає посеред бою — колонка стає панеллю над полем, ширшає — знову колонка
        const inField = () => page.evaluate(() => document.getElementById('battle-stage')!.contains(document.getElementById('journal')));
        await page.setViewportSize({ width: 1100, height: 768 });
        await expect.poll(inField, `${label} → 1100 × 768: панель над полем`).toBe(true);
        await expect(page.locator('#journal')).toBeVisible();
        await expect(page.locator('#btn-blog')).toBeVisible();
        expectPanel(await boxes(page), '1100 × 768');
        await page.setViewportSize({ width: win.width, height: win.height });
        await expect.poll(inField, `${label}: знову колонка`).toBe(false);
        await expect(page.locator('#journal')).toBeVisible();
        await expect(page.locator('#log-tab-battle')).toHaveClass(/active/);
        expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
        return;
      }

      // перший бій — панель відкрита на найменшій висоті: ≈ третина вікна (не менше 140 px, не більше половини поля)
      const journal = page.locator('#journal');
      await expect(journal).toBeVisible();
      await expect(page.locator('#btn-blog')).toHaveAttribute('aria-expanded', 'true');
      const low = await boxes(page);
      const fieldH = low.field.bottom - low.field.top;
      const minH = Math.min(Math.max(low.vh / 3, 140), fieldH / 2);
      expect(low.journal.bottom - low.journal.top, `${label}: найменша висота`).toBeCloseTo(minH, -1);
      expectPanel(low, `${label}, найменша висота`);
      // фільтри панелі — одним рядком (на 320 × 568 — не більше двох), і видно записи
      await expect(page.locator('#log-tab-battle')).toBeVisible();
      await expect(page.locator('#log li').first()).toBeVisible();
      const rows = await page.evaluate(
        () => new Set([...document.querySelectorAll('#log-tabs button')].map((b) => Math.round(b.getBoundingClientRect().top))).size
      );
      expect(rows, `${label}: фільтри одним рядком`).toBe(1);
      const logH = await page.evaluate(() => document.getElementById('log')!.getBoundingClientRect().height);
      expect(logH, `${label}: на найменшій висоті записам лишається хоч два рядки`).toBeGreaterThanOrEqual(36);

      // ручка: тягнути вгору за межі — уся висота поля; панель і тоді не на тулбарі й загоні
      const grip = page.locator('#blog-grip');
      await grip.scrollIntoViewIfNeeded();
      const g = (await grip.boundingBox())!;
      await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
      await page.mouse.down();
      await page.mouse.move(g.x + g.width / 2, g.y - 2000, { steps: 4 });
      await page.mouse.up();
      const high = await boxes(page);
      expect(high.journal.bottom - high.journal.top, `${label}: найбільша висота — усе поле`).toBeCloseTo(fieldH, 0);
      expectPanel(high, `${label}, найбільша висота`);
      await expect(grip).toHaveAttribute('aria-valuenow', '100');
      const saved = await page.evaluate(() => localStorage.getItem('rubezh.settings.battleLog'));
      expect(JSON.parse(saved ?? '{}'), `${label}: висота збережена в налаштуваннях пристрою`).toEqual({ open: true, frac: 1 });
      // клавіатура на ручці: «Home» — найменша
      await grip.focus();
      await page.keyboard.press('Home');
      expect((await boxes(page)).journal.top, `${label}: Home — найменша висота`).toBeCloseTo(low.journal.top, 0);

      // «✕» ховає панель (у низькому альбомі телефона «✕» немає — ховає «Журнал»), «Журнал» у стрічці бою відкриває
      // вузька панель (поле ≤ 300 px: 320 × 568, 568 × 320) — без «✕»
      const narrow = win.width === 320 || win.height <= 480;
      const closeSel = narrow ? '#btn-blog' : '#blog-close';
      await expect(page.locator('#blog-close'), `${label}: «✕» ${narrow ? 'схований' : 'видно'}`).toBeVisible({ visible: !narrow });
      await tap(closeSel);
      await expect(journal).toBeHidden();
      await expect(page.locator('#btn-blog')).toHaveAttribute('aria-expanded', 'false');
      await tap('#btn-blog');
      await expect(journal).toBeVisible();
      // пункт «Журнал» «Меню» у бою — панель, фокус на «✕»; клавіша L ховає (фокус — на «Журнал»)
      await tap(closeSel);
      await tap('#btn-menu');
      await tap('#btn-menu-log');
      await expect(journal).toBeVisible();
      await expect(page.locator(closeSel)).toBeFocused();
      await page.keyboard.press('l');
      await expect(journal).toBeHidden();
      await expect(page.locator('#btn-blog')).toBeFocused();
      await page.keyboard.press('l');
      await expect(journal).toBeVisible();
      // кінець бою (вихід на старт) повертає фільтр до бою і журнал на його місце (EARS 8, аудит PR #994)
      await tap('#btn-menu');
      await tap('#btn-menu-exit');
      await tap('#btn-exit-yes');
      await expect(page.locator('#btn-start-new')).toBeVisible();
      const after = await page.evaluate(() => ({
        inField: document.getElementById('battle-stage')!.contains(document.getElementById('journal')),
        next: document.getElementById('journal')!.nextElementSibling?.id,
        panel: document.body.classList.contains('blog-panel'),
      }));
      expect(after, `${label}: після бою журнал на своєму місці`).toEqual({ inField: false, next: 'side', panel: false });
      await expect(page.locator('#log-tab-all'), `${label}: після бою — фільтр до бою`).toHaveClass(/active/);
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });
  });
}
