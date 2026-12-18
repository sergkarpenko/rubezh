// e2e/barks.scenario.ts — п61.3 (Т.595, ADR-0318 п. 1, 6, 10; критерії 1, 2е, 3): репліки бою. Авто-бій на 320 × 568,
// 375 × 667 і 568 × 320 (і 1366 × 768): кожна хмарка — у межах поля й не перекриває кнопок дій, та сама репліка — рядком
// у журналі бою; тумблер «Репліки» вимкнено — ні хмарки, ні рядка, ні репліки на картці результату.
import { expect, test, type Page } from '@playwright/test';
import { TICK_MINUTES } from '../src/core/geo';
import { CoreMirror } from './mirror';

const SEED = 42;
const PRESET = 'норма';
const TICKS_PER_DAY = 1440 / TICK_MINUTES;

const WINDOWS = [
  { width: 320, height: 568, touch: true },
  { width: 375, height: 667, touch: true },
  { width: 568, height: 320, touch: true },
  { width: 1366, height: 768, touch: false },
] as const;

interface Shown {
  text: string;
  bark: number[];
  field: number[];
  overlaps: string[];
}

async function clearCards(page: Page): Promise<void> {
  for (let i = 0; i < 6; i++) {
    if (await page.locator('#tut-card').isVisible()) await page.locator('#btn-tut-ok').click();
    else if (await page.locator('#story-card').isVisible()) await page.locator('#story-card .story-pick').first().click();
    else return;
  }
}

// хмарка щойно показана: її прямокутник, поле і кнопки дій чи смуга ходу демонів, які вона перекриває (замір — у мить показу)
async function watchBarks(page: Page): Promise<void> {
  await page.evaluate(() => {
    const box = document.getElementById('bbark')!;
    const shown: Shown[] = [];
    (window as unknown as { shownBarks: Shown[] }).shownBarks = shown;
    const rect = (r: DOMRect): number[] => [r.left, r.top, r.right, r.bottom];
    new MutationObserver(() => {
      if (box.classList.contains('hidden')) return;
      const b = box.getBoundingClientRect();
      const overlaps = [
        ...document.querySelectorAll<HTMLElement>('#btoolbar button, #bsquad > *, #bturn:not(.hidden), #bfit:not([hidden])'),
      ]
        .filter((x) => {
          const r = x.getBoundingClientRect();
          return r.width > 0 && r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom;
        })
        .map((x) => x.id || x.className);
      shown.push({
        text: box.textContent ?? '',
        bark: rect(b),
        field: rect(document.getElementById('battle')!.getBoundingClientRect()),
        overlaps,
      });
    }).observe(box, { attributes: true, attributeFilter: ['class', 'style'] });
  });
}

async function autoBattle(page: Page, touch: boolean, barksOff: boolean): Promise<Shown[]> {
  const tap = (sel: string) => (touch ? page.locator(sel).tap() : page.locator(sel).click());
  await page.addInitScript((off) => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    if (off) localStorage.setItem('rubezh.settings.barks', '0');
  }, barksOff);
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
  await tap('#ops button.mission');
  await tap('#btn-deploy');
  await expect(page.locator('#battle')).toBeVisible();
  await watchBarks(page);
  await tap('#btn-auto-battle');
  await expect(page.locator('#bresult .rcard')).toBeVisible({ timeout: 150_000 });
  return page.evaluate(() => (window as unknown as { shownBarks: Shown[] }).shownBarks);
}

for (const win of WINDOWS) {
  test.describe(`п61.3: репліки бою — ${win.width} × ${win.height}`, () => {
    test.use({ hasTouch: win.touch, isMobile: win.touch, viewport: { width: win.width, height: win.height } });

    test(`п61.3: хмарка в межах поля, не на кнопках дій; рядок у журналі — ${win.width} × ${win.height}`, async ({ page }) => {
      test.setTimeout(240_000);
      const label = `${win.width} × ${win.height}`;
      const shown = await autoBattle(page, win.touch, false);
      expect(shown.length, `${label}: хоч одна хмарка за бій`).toBeGreaterThan(0);
      for (const s of shown) {
        expect(s.text, `${label}: «Ім'я: репліка»`).toMatch(/^.+: .+$/);
        expect(s.bark[0], `${label}: «${s.text}» — у межах поля`).toBeGreaterThanOrEqual(s.field[0] - 0.5);
        expect(s.bark[1]).toBeGreaterThanOrEqual(s.field[1] - 0.5);
        expect(s.bark[2]).toBeLessThanOrEqual(s.field[2] + 0.5);
        expect(s.bark[3]).toBeLessThanOrEqual(s.field[3] + 0.5);
        expect(s.overlaps, `${label}: «${s.text}» не перекриває кнопок дій і смуги ходу`).toEqual([]);
      }
      const rows = await page.locator('#log .j-bark').allTextContents();
      expect(rows.length, `${label}: рядки реплік у журналі`).toBeGreaterThanOrEqual(1);
      // хмарка «Ім'я: репліка» — у журналі «Ім'я: «репліка»»
      const quoted = shown.map((s) => s.text.replace(/^(.+?): (.+)$/, '$1: «$2»'));
      expect(rows, `${label}: перша хмарка — рядком журналу`).toContain(quoted[0]);
    });
  });
}

test.describe('п61.3: тумблер «Репліки» вимкнено (критерій 3)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 667 } });

  test('п61.3: ні хмарки, ні рядка в журналі, ні репліки на картці результату', async ({ page }) => {
    test.setTimeout(240_000);
    const shown = await autoBattle(page, true, true);
    expect(shown).toEqual([]);
    await expect(page.locator('#log .j-bark')).toHaveCount(0);
    await expect(page.locator('#bresult .rbark')).toHaveCount(0);
  });
});
