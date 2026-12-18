// e2e/air-field-rounds.scenario.ts
// п62.6 (Т.611, ADR-0322 п. 5–6, 8; критерії 4, 6): раунди поля перехоплення в справжньому браузері —
// - раунди до кінця бою: лічильник росте, ефекти раунду в полі, збиття (сид 7 — на 2-му раунді) — клас `end-down`, вибух і рядок
//   результату після ефекту, «На мапу» повертає на геосцену, час іде знову;
// - відступ кнопкою: рядок результату, `end-leave`, повернення;
// - «менше руху»: раунд без очікування ефекту — кнопки одразу вільні, лічильник 1, поле читається.
// Партія й стан — як у e2e/air-field.scenario.ts (сид 7, зонд-збирач на клітинці машини).
import { expect, test, type Page } from '@playwright/test';
import { createIntercept, interceptTick, startIntercept } from '../src/core/intercept';
import { createParty, serializeParty } from '../src/core/save';

function battleSave(): string {
  const p = createParty(7, 'норма');
  p.intercept = createIntercept(7);
  p.geo.probes.push({
    id: 'probe90',
    kind: 'збирач',
    detected: true,
    status: 'летить',
    landedTicksLeft: 8,
    pos: { x: 8, y: 4 },
    target: { x: 15, y: 7 },
  });
  startIntercept(p.intercept, p.geo, 'probe90');
  p.intercept.fighters[0].pos = { x: 8, y: 4 };
  interceptTick(p.intercept, p.geo);
  return serializeParty(p);
}
const SAVE = battleSave();

async function openField(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((s) => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.save.1', s);
  }, SAVE);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#air-field')).toBeVisible();
  return errors;
}

const SIZES = [
  ['1366 × 768', 1366, 768],
  ['375 × 667', 375, 667],
  ['320 × 568', 320, 568],
  ['568 × 320 (альбом)', 568, 320],
] as const;

// Один раунд «впритул»: клік, коли кнопки вільні; далі чекаємо кінця ефекту (кнопки знову вільні чи бій скінчено).
async function playRoundClose(page: Page): Promise<void> {
  const btn = page.locator('#air-actions button[data-choice="впритул"]');
  await expect(btn).toHaveAttribute('aria-disabled', 'false');
  await btn.click();
}

for (const [name, width, height] of SIZES) {
  test(`п62.6: раунди до кінця бою й повернення на геосцену: ${name}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 600, isMobile: width < 600 });
    const page = await ctx.newPage();
    const errors = await openField(page);
    await expect(page.locator('#btn-tick')).toBeDisabled();
    const result = page.locator('#air-result');
    for (const n of [1, 2]) {
      await playRoundClose(page);
      // після кліка — лічильник і ефекти раунду в полі (кінцевий кадр лишається до наступного раунду)
      await expect(page.locator('#air-round')).toHaveText('раунд ' + n);
      await expect(page.locator('#air-stage .air-fxn').first()).toBeAttached();
      if (n === 1) {
        await expect(result).toBeEmpty();
        await expect(page.locator('#air-actions button[data-choice="впритул"]')).toHaveAttribute('aria-disabled', 'false', {
          timeout: 8000,
        });
      }
    }
    await expect(result).not.toBeEmpty({ timeout: 8000 });
    await expect(page.locator('#air-stage')).toHaveClass(/end-down/);
    await expect(page.locator('#air-stage .air-boom')).toBeAttached();
    await expect(page.locator('#air-actions')).toBeHidden();
    await expect(page.locator('#btn-air-close')).toBeFocused();
    await expect(page.locator('#btn-tick')).toBeDisabled();
    await page.locator('#btn-air-close').click();
    await expect(page.locator('#air-field')).toBeHidden();
    await expect(page.locator('#btn-tick')).toBeEnabled();
    await expect(page.locator('#btn-event')).toBeFocused();
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test('п62.6: відступ кнопкою — рядок результату, end-leave, фокус «На мапу», повернення', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const errors = await openField(page);
  await page.locator('#air-actions button[data-choice="відступ"]').click();
  await expect(page.locator('#air-result')).toHaveText('Відступ — зонд летить далі');
  await expect(page.locator('#air-stage')).toHaveClass(/end-leave/);
  await expect(page.locator('#air-actions')).toBeHidden();
  await expect(page.locator('#btn-air-close')).toBeFocused();
  await page.locator('#btn-air-close').click();
  await expect(page.locator('#air-field')).toBeHidden();
  await expect(page.locator('#btn-tick')).toBeEnabled();
  expect(errors).toEqual([]);
});

for (const [name, width, height] of SIZES) {
  test(`п62.6: «менше руху» — раунд без очікування ефекту: ${name}`, async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width, height },
      hasTouch: width < 600,
      isMobile: width < 600,
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();
    const errors = await openField(page);
    await page.locator('#air-actions button[data-choice="впритул"]').click();
    await expect(page.locator('#air-round')).toHaveText('раунд 1');
    // без таймера ефекту: бій іде (сид 7 — кінець на 2-му раунді), кнопки одразу вільні, результат порожній
    const free = await page.evaluate(
      () => document.querySelector('#air-actions button[data-choice="впритул"]')?.getAttribute('aria-disabled') === 'false'
    );
    expect(free, 'без очікування ефекту').toBe(true);
    await expect(page.locator('#air-result')).toBeEmpty();
    await expect(page.locator('#air-stage .air-pop').first()).toBeVisible();
    const bad = await page.evaluate(() => {
      const st = document.getElementById('air-stage')!.getBoundingClientRect();
      return [...document.querySelectorAll('#air-stage .air-fxn')]
        .map((n) => n.getBoundingClientRect())
        .filter((r) => r.width > 0 && (r.right < st.left - 1 || r.left > st.right + 1 || r.bottom < st.top - 1 || r.top > st.bottom + 1))
        .length;
    });
    expect(bad, 'ефекти в межах поля').toBe(0);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
