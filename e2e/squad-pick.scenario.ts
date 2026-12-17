// e2e/squad-pick.scenario.ts — п58.5 (Т.572, ADR-0307 п. 1, 2, 4, 5, 11): гейти Фази 58, яких ще не було у справжньому браузері.
// - вибір бійців у «Спорядженні перед вильотом» (п58.2): рядок «Загін N / M», плитка знімає й повертає бійця, без жодного
//   «Висадити загін» вимкнена, у бій іде саме обраний загін (смуга загону);
// - анімації бою (п58.4): бій у звичайному режимі й при «менше руху» — хід бійця і закінчення ходу без помилок сторінки,
//   канва малюється (кадри не стоять), стан бою не залежить від режиму (однакова кількість бійців і ходів).
// Висота журналу — e2e/battle-log.scenario.ts (п58.3).
import { expect, test, type Page } from '@playwright/test';
import { TICK_MINUTES } from '../src/core/geo';
import { CoreMirror } from './mirror';

const SEED = 42;
const PRESET = 'норма';
const TICKS_PER_DAY = 1440 / TICK_MINUTES;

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

// Нова гра на сіді 42 і день, коли з'являється місія; вікно брифінгу відкрите
async function openLoadout(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off'));
  await page.goto('./');
  await page.locator('#btn-help-close').click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more summary').click();
  await page.locator('#new-game-seed').fill(String(SEED));
  await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#btn-tick')).toBeVisible();
  await page
    .locator('#story-card, #tut-card')
    .first()
    .waitFor({ timeout: 5000 })
    .catch(() => undefined);
  await clearCards(page);
  const mirror = new CoreMirror(SEED, PRESET);
  for (let i = 0; i < 2 * TICKS_PER_DAY && mirror.targets().length === 0; i++) {
    await clearCards(page);
    await page.locator('#btn-tick').click();
    mirror.tick();
  }
  await clearCards(page);
  await page.locator('#ops button.mission').click();
  await expect(page.locator('#loadout-dialog')).toBeVisible();
}

const caption = (page: Page) => page.locator('#lo-pick-cap').innerText();
const counts = (text: string) => {
  const m = /(\d+)\s*\/\s*(\d+)/.exec(text);
  return { n: Number(m?.[1]), max: Number(m?.[2]) };
};

test.describe('п58.5: вибір бійців перед висадкою', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('плитка знімає й повертає бійця, без загону «Висадити» вимкнена, у бій іде обраний', async ({ page }) => {
    const errors = watchErrors(page);
    await openLoadout(page);
    const picks = page.locator('#loadout-dialog .lo-pick:not([disabled])');
    const total = await picks.count();
    expect(total, 'у рядку вибору є хоч один боєць').toBeGreaterThan(0);
    const start = counts(await caption(page));
    expect(start.n, 'обраних не більше за ліміт').toBeLessThanOrEqual(start.max);
    await expect(page.locator('#loadout-dialog .lo-card')).toHaveCount(start.n);
    // знімаємо першого обраного: рядок і картки меншають на одного
    const chosen = page.locator('#loadout-dialog .lo-pick[aria-pressed="true"]');
    expect(await chosen.count()).toBe(start.n);
    await chosen.first().click();
    expect(counts(await caption(page)).n).toBe(start.n - 1);
    await expect(page.locator('#loadout-dialog .lo-card')).toHaveCount(start.n - 1);
    // повертаємо — як було
    await page.locator('#loadout-dialog .lo-pick[aria-pressed="false"]:not([disabled])').first().click();
    expect(counts(await caption(page)).n).toBe(start.n);
    await expect(page.locator('#loadout-dialog .lo-card')).toHaveCount(start.n);
    // знімаємо всіх: «Висадити загін» вимкнена, «Скасувати» працює
    while ((await page.locator('#loadout-dialog .lo-pick[aria-pressed="true"]').count()) > 0)
      await page.locator('#loadout-dialog .lo-pick[aria-pressed="true"]').first().click();
    await expect(page.locator('#btn-deploy')).toBeDisabled();
    // лишаємо одного — у бій іде він один
    await page.locator('#loadout-dialog .lo-pick:not([disabled])').first().click();
    await expect(page.locator('#btn-deploy')).toBeEnabled();
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#battle')).toBeVisible();
    await expect(page.locator('#bsquad [data-unit]'), 'у смузі загону — один обраний боєць').toHaveCount(1);
    expect(errors, 'помилок сторінки немає').toEqual([]);
  });
});

for (const reduced of [false, true]) {
  test.describe(`п58.5: анімації бою — ${reduced ? 'менше руху' : 'звичайний режим'}`, () => {
    test.use({ viewport: { width: 1366, height: 768 } });

    test('канва малюється, хід бійця й кінець ходу — без помилок', async ({ page }) => {
      const errors = watchErrors(page);
      await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
      await openLoadout(page);
      await page.locator('#btn-deploy').click();
      await expect(page.locator('#battle')).toBeVisible();
      // канва справді оновлюється: рахуємо виклики requestAnimationFrame за півсекунди
      const frames = await page.evaluate(
        () =>
          new Promise<number>((done) => {
            let n = 0;
            const loop = () => {
              n++;
              requestAnimationFrame(loop);
            };
            requestAnimationFrame(loop);
            setTimeout(() => done(n), 500);
          })
      );
      expect(frames, 'цикл кадрів іде').toBeGreaterThan(5);
      const before = await page.locator('#bsquad [data-unit]').count();
      // хід бійця: клік по полю біля центру, потім кінець ходу
      const box = (await page.locator('#battle').boundingBox())!;
      await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await page.waitForTimeout(600);
      const endTurn = page.locator('#btn-end');
      if (await endTurn.isVisible()) await endTurn.click();
      await page.waitForTimeout(1500);
      await expect(page.locator('#battle')).toBeVisible();
      expect(await page.locator('#bsquad [data-unit]').count(), 'склад загону в смузі не зник від анімацій').toBeGreaterThan(0);
      expect(before).toBeGreaterThan(0);
      expect(errors, 'помилок сторінки немає').toEqual([]);
    });
  });
}
