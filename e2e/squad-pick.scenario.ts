// e2e/squad-pick.scenario.ts — п58.5 (Т.572, ADR-0307 п. 1, 2, 4, 5, 11): гейти Фази 58, яких ще не було у справжньому браузері.
// - вибір бійців у «Спорядженні перед вильотом» (п58.2): рядок «Загін N / M», плитка знімає й повертає бійця, без жодного
//   «Висадити загін» вимкнена, у бій іде саме обраний загін (смуга загону);
// - анімації бою (п58.4): перший хід демонів у звичайному режимі й при «менше руху» — канва намальована, помилок
//   сторінки немає, хід, загін і журнал в обох режимах однакові (EARS 9а: анімація не змінює стану).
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
    const firstId = (await chosen.first().getAttribute('id'))!;
    await chosen.first().click();
    await expect(page.locator('#lo-pick-cap')).toHaveText(new RegExp(`${start.n - 1}\\s*/\\s*${start.max}`));
    await expect(page.locator('#loadout-dialog .lo-card')).toHaveCount(start.n - 1);
    // повертаємо — як було
    await page.locator('#' + firstId).click();
    await expect(page.locator('#' + firstId)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#lo-pick-cap')).toHaveText(new RegExp(`${start.n}\\s*/\\s*${start.max}`));
    await expect(page.locator('#loadout-dialog .lo-card')).toHaveCount(start.n);
    // знімаємо всіх: «Висадити загін» вимкнена
    while ((await page.locator('#loadout-dialog .lo-pick[aria-pressed="true"]').count()) > 0)
      await page.locator('#loadout-dialog .lo-pick[aria-pressed="true"]').first().click();
    await expect(page.locator('#btn-deploy')).toBeDisabled();
    // лишаємо одного — у бій іде він один
    await page.locator('#' + firstId).click();
    await expect(page.locator('#btn-deploy')).toBeEnabled();
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#battle')).toBeVisible();
    await expect(page.locator('#bsquad [data-unit]'), 'у смузі загону — один обраний боєць').toHaveCount(1);
    expect(firstId).toBe('btn-lo-pick-' + (await page.locator('#bsquad [data-unit]').first().getAttribute('data-unit')));
    expect(errors, 'помилок сторінки немає').toEqual([]);
  });
});

// Бій до кінця першого ходу в одному режимі руху; повертає стан, що не мусить залежати від режиму
async function playFirstTurn(page: Page, reduced: boolean): Promise<{ turn: string; ids: string[]; log: string; painted: boolean }> {
  await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await openLoadout(page);
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle')).toBeVisible();
  const shot = () => page.evaluate(() => (document.getElementById('battle') as HTMLCanvasElement).toDataURL());
  // канва не порожня: у вибірці пікселів є хоч два різні кольори (за «менше руху» кадр після ходу може збігтися з попереднім)
  const painted = () =>
    page.evaluate(() => {
      const c = document.getElementById('battle') as HTMLCanvasElement;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      const seen = new Set<number>();
      for (let i = 0; i < d.length && seen.size < 2; i += 4 * 997) seen.add((d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!);
      return seen.size > 1;
    });
  const before = await shot();
  await page.locator('#btn-end').click();
  await expect(page.locator('#bctx-turn')).toContainText('хід 2');
  await expect(page.locator('#bturn')).toHaveClass(/done/); // хід демонів відпрацьовано, анімації дограли
  const after = await shot();
  return {
    turn: await page.locator('#bctx-turn').innerText(),
    ids: await page.locator('#bsquad [data-unit]').evaluateAll((els) => els.map((e) => e.getAttribute('data-unit') ?? '')),
    log: await page.locator('#journal').innerText(),
    painted: after !== before || (await painted()),
  };
}

test.describe('п58.5: анімації бою', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('хід демонів у звичайному режимі й при «менше руху»: однаковий стан, канва оновилась, без помилок', async ({ browser }) => {
    const results = [];
    for (const reduced of [false, true]) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      const page = await context.newPage();
      const errors = watchErrors(page);
      const r = await playFirstTurn(page, reduced);
      expect(r.ids.length, `${reduced ? 'менше руху' : 'звичайний'}: загін у смузі`).toBeGreaterThan(0);
      expect(r.painted, `${reduced ? 'менше руху' : 'звичайний'}: канва намальована`).toBe(true);
      expect(errors, 'помилок сторінки немає').toEqual([]);
      results.push(r);
      await context.close();
    }
    // EARS 9а: анімація не змінює стану — той самий хід, загін і журнал
    expect(results[1]!.turn).toBe(results[0]!.turn);
    expect(results[1]!.ids).toEqual(results[0]!.ids);
    expect(results[1]!.log).toBe(results[0]!.log);
  });
});
