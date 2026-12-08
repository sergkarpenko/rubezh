// e2e/betrayal.scenario.ts
// п36.9 (Т.375; ADR-0270, ADR-0272): гейти «Зради в місті» в браузері. Партія — бот у Node (simulateParty, сід 2,
// «легкий») до третьої перемоги; далі стан готує ядро (enterBetrayal, campaignTick, storyTick) і кладе в слот 1, сторінка
// завантажує його «Продовжити». Гейти: кнопка «Зрада в місті» на екрані третьої перемоги; «Обряд» в «Операціях» і бій
// культу; картка сліду з «Чекати слідів» і підозрюваними; фінал «Зірвати ритуал» на «складному» — 5 ходів (рішення власника
// «Складному 5 · схвалюю»). Числа й тексти — літералами: зміна правил мусить валити гейт (як creatures.scenario.ts).
// Гру не змінює.
import { expect, test, type Page } from '@playwright/test';
import { canEnterBetrayal, enterBetrayal, type BetrayalState } from '../src/core/betrayal';
import { campaignTick } from '../src/core/campaign';
import { CAMPAIGN_POLICY, simulateParty } from '../src/core/party-bot';
import { REGION_NAMES } from '../src/core/regions';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';
import { botStoryStep, storyTick } from '../src/core/story';

let won = '';
test.beforeAll(() => {
  const p = createParty(2, 'легкий');
  simulateParty(2, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true, start: p });
  expect(p.campaign.status).toBe('перемога');
  won = serializeParty(p);
});

function healed(p: Party): Party {
  for (const u of p.roster.soldiers) u.hp = u.maxHp;
  p.roster.hospital = {};
  return p;
}
// Партія «Зради»: вхід, картка входу показана (бот), загін у строю.
function inBetrayal(): Party {
  const p = healed(deserializeParty(won));
  enterBetrayal(p);
  storyTick(p, p.story);
  botStoryStep(p, p.story);
  return p;
}
const bt = (p: Party): BetrayalState => p.campaign.betrayal as BetrayalState;

async function open(page: Page, save: string, story: boolean): Promise<void> {
  await page.addInitScript(
    ([s, st]) => {
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', st);
      localStorage.setItem('rubezh.save.1', s);
    },
    [save, story ? 'on' : 'off'] as const
  );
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

test('п36.9: «Зрада в місті» з екрана третьої перемоги — рядок журналу, партія триває', async ({ page }) => {
  const errors = watchErrors(page);
  expect(canEnterBetrayal(deserializeParty(won).campaign)).toBe(true);
  await open(page, won, false);
  await expect(page.locator('#campaign-victory')).toBeVisible();
  await expect(page.locator('#btn-betrayal')).toBeVisible();
  await page.locator('#btn-betrayal').click();
  await expect(page.locator('#campaign-victory')).toBeHidden();
  await expect(page.locator('#log')).toContainText('⚠ Зрада в місті: культ веде хтось із голів районів');
  await expect(page.locator('#log')).toContainText('Партію продовжено.');
  await expect(page.locator('#op-rite')).toHaveCount(0); // «Обряд» — з межі доби
  expect(errors).toEqual([]);
});

test('п36.9: «Обряд» в «Операціях» — бій культу в районі обряду', async ({ page }) => {
  const errors = watchErrors(page);
  const p = inBetrayal();
  for (let i = 0; i < 200 && bt(p).rite === undefined; i++) {
    p.geo.minute += 30;
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
  }
  const rite = bt(p).rite!;
  expect(rite, 'ядро: «Обряд» з’явився на межі доби').toBeDefined();
  p.campaign.incidents.list = []; // лише «Обряд» в «Операціях»
  await open(page, serializeParty(p), false);
  await expect(page.locator('#op-rite')).toContainText('Обряд · «' + REGION_NAMES[rite.region] + '»');
  await expect(page.locator('#op-rite')).toContainText('культисти · перемога — слід');
  await page.locator('#btn-rite').click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await expect(page.locator('#bctx-kind')).toHaveText('Обряд');
  await expect(page.locator('#log')).toContainText('▶ Обряд: загін висаджено в районі «' + REGION_NAMES[rite.region] + '» — культисти');
  expect(errors).toEqual([]);
});

test('п36.9: картка сліду — «Чекати слідів» і троє підозрюваних; «Чекати» нікого не звинувачує', async ({ page }) => {
  const errors = watchErrors(page);
  const p = inBetrayal();
  const b = bt(p);
  const cleared = b.suspects.find((id) => id !== b.traitor)!;
  b.suspects = b.suspects.filter((id) => id !== cleared);
  b.clues = 1;
  b.accuse = true;
  p.geo.log.push({ type: 'betrayal_clue', region: cleared, minute: p.geo.minute });
  storyTick(p, p.story);
  expect(p.story.queue.map((x) => x.card)).toEqual(['betrayal-clue']);
  await open(page, serializeParty(p), true);
  const picks = page.locator('#story-card .story-pick');
  await expect(picks).toHaveCount(4);
  await expect(picks.first()).toHaveText('Чекати слідів');
  await picks.first().click();
  await expect(page.locator('#story-card')).toBeHidden();
  await expect(page.locator('#log')).not.toContainText('Звинувачення');
  expect(errors).toEqual([]);
});

test('п36.9: фінал «Зірвати ритуал» на «складному» — 3 кола за 5 ходів (ADR-0272)', async ({ page }) => {
  const errors = watchErrors(page);
  const p = inBetrayal();
  p.campaign.preset = 'складний';
  const b = bt(p);
  b.suspects = [b.traitor];
  b.clues = 3;
  delete b.rite;
  delete b.accuse;
  b.finaleReadyAt = p.geo.minute;
  await open(page, serializeParty(p), false);
  const row = page.locator('#btn-ritual').locator('..');
  await expect(row).toContainText('Зірвати ритуал · «' + REGION_NAMES[b.traitor] + '» · 3 кола за 5 ходів · без евакуації');
  await page.locator('#btn-ritual').click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await expect(page.locator('#bctx-kind')).toHaveText('Зірвати ритуал');
  await expect(page.locator('#log')).toContainText('▶ Зірвати ритуал: евакуації немає; 5 ходів, щоб зруйнувати 3 кола');
  expect(errors).toEqual([]);
});
