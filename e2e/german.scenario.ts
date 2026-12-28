// e2e/german.scenario.ts — гейти німецької на п'яти вікнах (п56.8, Т.557, ADR-0303 п. 13, критерій 4): 1366 × 768,
// 834 × 1194, 375 × 667, 320 × 568, 568 × 320. За зразком `english.scenario.ts` (спільне — `lang-gates.ts`):
// (1) той самий прохід від старту до бою, що українською: кирилиці немає (крім назв мов з lang="uk"), нічого нового не
//     обрізано й не виходить за край, нових блоків із вертикальною прокруткою немає;
// (2) мова змінюється посеред партії (геосцена → спорядження → бій) без перезапуску: місії, журнал, цифри шапки ті самі;
// (3) перемикання трьох мов по колу на старті — без перезапуску сторінки (вибір після перезавантаження — в english.scenario);
// (4) причини під плитками бою (`.tb-cap.tb-why`, ≈ 58 px, без переносу — урок п56.4): кожна німецька причина вміщається
//     в плитку на всіх п'яти вікнах, висота плитки не росте. Прохід (1) бачить лише ті причини, що видно в стані бою,
//     тому причини підставлено в підписи плиток напряму.
// Гру не змінює; вади гри — Issue, не правка тут.
import { expect, test, type Page } from '@playwright/test';
import { BATTLE_DE } from '../src/ui/i18n/de/battle';
import { COMBAT_DE } from '../src/ui/i18n/de/combat';
import { expectNotWorse, flow, helpers, measure, watchErrors, WINDOWS, type Run } from './lang-gates';

// Причини, що з'являються під кожною плиткою тулбара (`tileReason` у `src/ui/battle.ts`, `shortReason` у `roles.ts`)
const AP = 'role.reason.ap';
const ROLE = ['role.reason.noRole', 'role.reason.used', 'role.reason.noAimed', 'role.reason.other', AP];
const KEYS_BY_TILE: Record<string, string[]> = {
  'btn-snap': ['em.block.mode', AP],
  'btn-aimed': ['em.block.mode', AP],
  'btn-auto': ['em.block.mode', AP],
  'btn-ow': ['tile.civ', AP],
  'btn-grenade': ['em.block.none', AP],
  'btn-medkit': ['tile.noGel', AP],
  'btn-stim': ['tac.spent', 'tile.none'],
  'btn-plant': ['tile.notCircle', 'tile.notCharge', AP],
  'btn-heavy': ['hv.empty', 'em.block.mode', AP],
  'btn-smoke': ['tac.noSmoke', 'tac.spent', AP],
  'btn-jammer': ['tac.noJammer', 'tac.spent', AP],
  'btn-web': ['tac.noLoot', 'tac.spent', AP],
  'btn-blink': ['tac.noLoot', 'tac.spent', AP],
  'btn-skylark': ['tac.noLoot', 'tac.spent', AP],
  'btn-mole': ['tac.noLoot', 'tac.spent', AP],
  'btn-role': ROLE,
  'btn-evac': ['tile.onlyPoint', 'tile.outZone', AP],
};
const DE: Record<string, unknown> = { ...BATTLE_DE, ...COMBAT_DE };
const reasonsOf = (keys: string[]): string[] =>
  keys.map((k) => DE[k]).filter((v): v is string => typeof v === 'string' && !v.includes('{'));
const REASONS_BY_TILE: Record<string, string[]> = Object.fromEntries(Object.entries(KEYS_BY_TILE).map(([id, k]) => [id, reasonsOf(k)]));

// кожна причина — у підписі своєї плитки тулбара: підпис у межах плитки, висота плитки та сама
async function checkReasons(page: Page): Promise<void> {
  for (const [id, r] of Object.entries(REASONS_BY_TILE)) expect(r.length, `німецькі причини плитки ${id}`).toBeGreaterThan(0);
  // Т.703 (ADR-0346): телефон боком відкриває бій на весь екран, плитки там без підписів — підписи звичайного вигляду
  if (await page.evaluate(() => document.body.classList.contains('battle-full'))) await page.locator('#btn-bfull').click();
  const bad = await page.evaluate((byTile) => {
    const out: string[] = [];
    for (const [id, reasons] of Object.entries(byTile)) {
      // прихована плитка (немає в стані бою) міряється на видимій плитці тієї ж сітки: ширина в усіх однакова
      let b = document.getElementById(id);
      if (b === null || b.getBoundingClientRect().width <= 0) b = document.getElementById('btn-snap');
      if (b === null || b.getBoundingClientRect().width <= 0) {
        out.push(`${id}: немає видимої плитки для виміру`);
        continue;
      }
      const cap = b.querySelector<HTMLElement>('.tb-cap');
      if (cap === null) continue;
      const h0 = b.getBoundingClientRect().height;
      const text0 = cap.textContent;
      const cls0 = cap.className;
      for (const r of reasons) {
        cap.textContent = r;
        cap.classList.add('tb-why');
        const bb = b.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(cap);
        const rr = range.getBoundingClientRect();
        if (rr.left < bb.left - 0.5 || rr.right > bb.right + 0.5 || cap.scrollWidth > cap.clientWidth + 1)
          out.push(`${id}: «${r}» ${Math.round(rr.width)} px, плитка ${Math.round(bb.width)} px`);
        if (Math.abs(bb.height - h0) > 0.5) out.push(`${id}: «${r}» міняє висоту плитки ${h0} → ${Math.round(bb.height)}`);
      }
      cap.textContent = text0;
      cap.className = cls0;
    }
    return out;
  }, REASONS_BY_TILE);
  expect(bad, 'причини під плитками бою вміщаються').toEqual([]);
}

for (const win of WINDOWS) {
  const label = `${win.width} × ${win.height}`;
  test.describe(`німецька — ${label}`, () => {
    test.use({ hasTouch: win.touch, isMobile: win.mobile, viewport: { width: win.width, height: win.height } });
    test.setTimeout(480_000); // два проходи від старту до бою

    test(`прохід німецькою не гірший за український; причини під плитками вміщаються — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await helpers(page, win).noTutorial();
      const uk = await flow(page, win, 'uk', null);
      const de = await flow(page, win, 'de', null, checkReasons);
      expectNotWorse(label + ' (de)', uk, de);
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });

    test(`німецька посеред партії без перезапуску — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      await helpers(page, win).noTutorial();
      const uk = await flow(page, win, 'uk', null);
      const mid = await flow(page, win, 'uk', 'de');
      const after = ['settings switched', 'loadout', 'battle'];
      const sub = (r: Run): Run => Object.fromEntries(after.map((k) => [k, r[k]!]));
      expectNotWorse(label + ' (de посеред партії)', sub({ ...uk, 'settings switched': uk['settings in game']! }), sub(mid));
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });

    test(`три мови по колу на старті без перезапуску — ${label}`, async ({ page }) => {
      const errors = watchErrors(page);
      const { tap } = helpers(page, win);
      await helpers(page, win).noTutorial();
      await page.goto('./?lang=uk');
      await tap('#btn-help-close');
      const marker = await page.evaluate(() => {
        (window as unknown as { __noReload: number }).__noReload = 1;
        return 1;
      });
      expect(marker).toBe(1);
      // на старті: українська → «English» → «Deutsch» → «Українська»; сторінка та сама (маркер у window лишається)
      await tap('#btn-start-lang-en');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await tap('#btn-start-lang-de');
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(page.locator('#btn-start-new')).toHaveText('Neues Spiel');
      expect((await measure(page)).cyrillic, 'кирилиця на старті німецькою').toEqual([]);
      await tap('#btn-start-lang-uk');
      await expect(page.locator('html')).toHaveAttribute('lang', 'uk');
      expect(await page.evaluate(() => (window as unknown as { __noReload?: number }).__noReload), 'сторінку не перезавантажено').toBe(1);
      await expect(page.locator('#btn-start-new')).toHaveText('Нова партія');
      expect(errors, `${label}: помилок сторінки немає`).toEqual([]);
    });
  });
}

// #1232: висоту вкладок «Як грати» гейт «п'ять вікон» acceptance.scenario міряє лише українською, а німецькі тексти довші.
// Гейт той самий — вікно − 32 px на 1366 × 768 і 1024 × 768 (scripts/measure-help.ts)
for (const lang of ['de', 'en'] as const)
  test(`«Як грати» (${lang}): кожна вкладка — у висоту вікна 1366 × 768 і 1024 × 768`, async ({ page }) => {
    await page.goto(`./?lang=${lang}`);
    const box = page.locator('#help-screen .help-box');
    await expect(box).toBeVisible();
    const tabs = page.locator('#help-screen .help-tabs [id^="btn-help-tab-"]');
    await expect(tabs).toHaveCount(7);
    for (const width of [1366, 1024]) {
      await page.setViewportSize({ width, height: 768 });
      for (let i = 0; i < 7; i++) {
        await tabs.nth(i).click();
        const h = await box.evaluate((e) => Math.round(e.getBoundingClientRect().height));
        expect(h, `${width} × 768, ${await tabs.nth(i).getAttribute('id')}`).toBeLessThanOrEqual(768 - 32);
      }
    }
  });
