// e2e/siege.scenario.ts — п40.5 (Т.404; ADR-0277): гейти «Облоги міста». Партія — бот у Node до третьої перемоги, стан
// готує ядро і кладе в слот 1; сторінка — «Продовжити». Числа й тексти — літералами (зміна правил валить гейт), як
// e2e/betrayal.scenario.ts.
import { expect, test, type Page } from '@playwright/test';
import { campaignTick } from '../src/core/campaign';
import { CAMPAIGN_POLICY, simulateParty } from '../src/core/party-bot';
import { geoClock } from '../src/core/geo';
import { REGION_NAMES } from '../src/core/regions';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';
import { canEnterSiege, enterSiege, type SiegeState } from '../src/core/siege';
import { botStoryStep, storyTick } from '../src/core/story';

let won = '';
test.beforeAll(() => {
  const p = createParty(2, 'легкий');
  simulateParty(2, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true, start: p });
  expect(p.campaign.status).toBe('перемога');
  won = serializeParty(p);
});

// Партія облоги: вхід, картка входу показана (бот), загін у строю.
function inSiege(): Party {
  const p = deserializeParty(won);
  for (const u of p.roster.soldiers) u.hp = u.maxHp;
  p.roster.hospital = {};
  enterSiege(p);
  storyTick(p, p.story);
  botStoryStep(p, p.story);
  return p;
}
const sg = (p: Party): SiegeState => p.campaign.siege as SiegeState;
// тік облоги вперед по 30 хвилин, доки умова не справдиться; штурм бази, що чекає бою, знято; з `clear` — і штурм району
// (інакше пропущені штурми, +10 загрози кожен, доводять загрозу до 100 раніше за 10-ту добу)
function until(p: Party, done: () => boolean, clear = false): void {
  for (let i = 0; i < 1000 && !done(); i++) {
    p.geo.minute += 30;
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
    delete p.campaign.assaultPending;
    if (clear && !done()) delete sg(p).storm;
  }
  expect(done(), 'ядро: умову облоги досягнуто').toBe(true);
}

async function open(page: Page, save: string): Promise<void> {
  await page.addInitScript((s) => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.save.1', s);
  }, save);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo')).toBeVisible();
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(m.text() + ' ' + m.location().url);
  });
  return errors;
}

test('п40.5: «Облога міста» з екрана третьої перемоги — шкала «доба 1 з 10» з позначками штурмів, партія триває', async ({ page }) => {
  const errors = watchErrors(page);
  expect(canEnterSiege(deserializeParty(won).campaign)).toBe(true);
  await open(page, won);
  await expect(page.locator('#campaign-victory')).toBeVisible();
  await expect(page.locator('#btn-siege')).toBeVisible();
  await page.locator('#btn-siege').click();
  await expect(page.locator('#campaign-victory')).toBeHidden();
  await expect(page.locator('#log')).toContainText('Партію продовжено.');
  const bar = page.locator('#campaign-goal .goal-siege');
  await expect(bar).toContainText('Облога: доба 1 з 10');
  await expect(bar.locator('.siege-bar i')).toHaveCount(10);
  await expect(bar.locator('.siege-bar i.mark')).toHaveText(['⚔', '⚔', '◎']); // штурми бази 4-ї і 8-ї доби, «Остання оборона»
  await expect(page.locator('#op-storm')).toHaveCount(0); // 1-ша доба — без штурму району
  expect(errors).toEqual([]);
});

test('п40.5: «Штурм району» в «Операціях» — «Оборона» в районі штурму', async ({ page }) => {
  const errors = watchErrors(page);
  const p = inSiege();
  until(p, () => sg(p).storm !== undefined);
  const storm = sg(p).storm!;
  p.campaign.incidents.list = [];
  await open(page, serializeParty(p));
  await expect(page.locator('#op-storm')).toContainText('Штурм району · «' + REGION_NAMES[storm.region] + '»');
  await expect(page.locator('#op-storm')).toContainText('втримайте генератор 8 ходів');
  await page.locator('#btn-storm').click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await expect(page.locator('#bctx-kind')).toHaveText('Штурм району');
  await expect(page.locator('#log')).toContainText(
    '▶ Штурм району: загін висаджено в районі «' + REGION_NAMES[storm.region] + '» — втримайте генератор 8 ходів'
  );
  expect(errors).toEqual([]);
});

// #778: «Штурм району» зупиняє «+1 доба» (як «Обряд» «Зради»): інакше прогін на добу проскакує вікно штурму (12 год).
// Хвилину появи штурму знаходить копія партії в Node; сторінка стартує за тік до неї. Інша подія може зупинити
// раніше — тоді ще клік; без зупинки на штурмі годинник пройшов би далі, а штурм — пропущено.
test('#778: «+1 доба» зупиняється на появі «Штурму району»', async ({ page }) => {
  const errors = watchErrors(page);
  const q = inSiege();
  until(q, () => sg(q).storm !== undefined);
  const at = sg(q).storm!.spawnedAt;
  const p = inSiege();
  until(p, () => p.geo.minute >= at - 30);
  expect(sg(p).storm, 'ядро: до появи штурму ще немає').toBeUndefined();
  p.campaign.incidents.list = [];
  await open(page, serializeParty(p));
  await expect(page.locator('#op-storm')).toHaveCount(0);
  for (let i = 0; i < 5 && (await page.locator('#op-storm').count()) === 0; i++) await page.locator('#btn-day').click();
  await expect(page.locator('#op-storm')).toContainText('Штурм району');
  await expect(page.locator('#clock')).toHaveText(geoClock({ ...p.geo, minute: at }));
  expect(errors).toEqual([]);
});

test('п40.5: «Остання оборона» на 10-ту добу — бій на мапі бази, без евакуації', async ({ page }) => {
  const errors = watchErrors(page);
  const p = inSiege();
  until(p, () => sg(p).finaleReadyAt !== undefined, true);
  delete sg(p).storm;
  p.campaign.incidents.list = [];
  await open(page, serializeParty(p));
  await expect(page.locator('#campaign-goal .goal-siege')).toContainText('Облога: доба 10 з 10');
  const row = page.locator('#btn-last-stand').locator('..');
  await expect(row).toContainText('Остання оборона · вузол «Рубіж»');
  await expect(row).toContainText('штурм і 2 хвилі · тримайте 8 ходів · без евакуації');
  await page.locator('#btn-last-stand').click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await expect(page.locator('#bctx-kind')).toHaveText('Остання оборона');
  await expect(page.locator('#log')).toContainText('▶ Остання оборона: евакуації немає — тримайте вузол «Рубіж» 8 ходів');
  expect(errors).toEqual([]);
});
