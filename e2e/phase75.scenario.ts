// e2e/phase75.scenario.ts — п75.7 (Т.726, ADR-0352): гейти «Здобич Розриву» у справжньому браузері.
// - EARS 1, 12: виграний бій інциденту з новими ворогами й «Трофеї ×2» — подвоєні трофеї в «Меті» й журналі; виріб
//   лишається в живого бійця, виріб загиблого — на складі; «Авто» «Стрибком» не стрибає.
// - EARS 5: «Кузня» замовляє виріб, коли трофеїв досить (списує трофеї й кредити), і вимикає з причиною, коли бракує.
// - EARS 8, 11, 19, 20: вироби видаються у вікні перед вильотом; «Тенета» (раз за бій, сітка на полі) й «Стрибок» — мишею,
//   клавішею й пальцем; «Стрибок» — лише на видиму клітинку; «Вибухова суміш» видна в підтвердженні гранати й журналі.
// - EARS 6, 9, 10: «Руна оберегу» на початку бою, «Плащ тіні» спадає й від гранати, «Отрута рою» +3 на пострілі.
// - EARS 15: сім вікон п75.1 × uk, en, de — «Мета» щонайбільше два ряди значків (виняток — Issue #1246), «Здобич», список
//   виробів перед вильотом і картка «Тактика»; цілі дотику 44 px.
// Решту правил (поразка, боси, «раз за бій» сумішей і «Стрибка», ворог проти плаща, шкода крізь «Оберіг») тримають
// тести ядра й інтерфейсу — `src/core/loot.test.ts`, `src/ui/battle.test.ts`.
// - Сейви до фази (v1.8.0 і v1.11.0) вантажаться з тими самими трофеями й спорядженням.
// Аркуші й вигляд вікна перед вильотом (карусель) — e2e/item-pics.scenario.ts. Партії готує ядро в Node й кладе в слот 1.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { DemoSteps, aliensTurn } from '../src/core/ai-bot';
import { distance, endTurn, hasTerrainLine, isImpassable, throwGrenade, type GameState, type Unit, type Vec2 } from '../src/core/combat';
import { throwWeb, useBlink } from '../src/core/loot';
import { enemyKind, TROPHY_KINDS, type TrophyKind } from '../src/core/enemies';
import { deployDoctrine } from '../src/core/doctrine';
import { INCIDENT_WINDOW_MINUTES } from '../src/core/incidents';
import { sideVisibleCells } from '../src/core/map';
import { createIncidentMission, MISSION_MAP_H, MISSION_MAP_W, missionOutcome } from '../src/core/mission';
import { REGION_GRID_H, REGION_GRID_W, regionOf } from '../src/core/regions';
import { squadSize } from '../src/core/research';
import { createParty, deserializeParty, serializeParty, type Party } from '../src/core/save';
import { chosenSquad, deployRoles } from '../src/core/squad';
import { deployConsumables, equipItem, LOOT_IDS, type ItemId, type LootItemId } from '../src/core/workshop';
import { CoreMirror, unitLine } from './mirror';
import { watchErrors, type Lang } from './lang-gates';

const LANGS: readonly Lang[] = ['uk', 'en', 'de'];
const SHOTS = process.env.PHASE75_SHOTS; // тека для знімків пристроїв (не в CI)

async function openSave(page: Page, save: string, lang: Lang = 'uk'): Promise<void> {
  await page.goto(`./?lang=${lang}`);
  await page.evaluate((s) => {
    localStorage.clear();
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.sound', '0');
    localStorage.setItem('rubezh.settings.fullBattleLow', '0');
    localStorage.setItem('rubezh.save.1', s);
  }, save);
  await page.reload();
  const help = page.locator('#btn-help-close');
  if (await help.isVisible()) await help.click();
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo-panel')).toBeAttached();
}

interface Stored {
  econ: { money: number };
  research: { trophies: Record<string, number> };
  workshop: { queue: unknown[]; equipped: Record<string, Record<string, unknown>>; store: Record<string, number> };
}

// Зберегти поточну партію в слот 2 і повернути її стан
async function savedState(page: Page): Promise<Stored> {
  await page.locator('#btn-menu').click();
  await page.locator('#btn-menu-save').click();
  await page.locator('#btn-save-2').click();
  await expect(page.locator('#log')).toContainText('Збережено: слот 2.');
  await page.locator('#btn-save-close').click();
  return page.evaluate(() => (JSON.parse(localStorage.getItem('rubezh.save.2')!) as { state: Stored }).state);
}

const give = (p: Party, unit: Unit, ...ids: ItemId[]): void => {
  for (const id of ids) {
    p.workshop.store[id] += 1;
    equipItem(p.workshop, unit, id);
  }
};

const cellPosition = async (page: Page, cell: Vec2): Promise<{ x: number; y: number }> => {
  const box = (await page.locator('#battle').boundingBox())!;
  return { x: ((cell.x + 0.5) * box.width) / MISSION_MAP_W, y: ((cell.y + 0.5) * box.height) / MISSION_MAP_H };
};

// Пікселі кольору в клітинці внутрішньої канви поля
const colorHits = (page: Page, cell: Vec2, rgb: readonly [number, number, number], tol = 40): Promise<number> =>
  page.locator('#battle').evaluate(
    (c, [x, y, w, h, col, t]) => {
      const canvas = c as HTMLCanvasElement;
      const cw = canvas.width / w;
      const ch = canvas.height / h;
      const d = canvas.getContext('2d')!.getImageData(x * cw, y * ch, cw, ch).data;
      let hits = 0;
      for (let i = 0; i < d.length; i += 4)
        if (Math.abs(d[i]! - col[0]) < t && Math.abs(d[i + 1]! - col[1]) < t && Math.abs(d[i + 2]! - col[2]) < t) hits++;
      return hits;
    },
    [cell.x, cell.y, MISSION_MAP_W, MISSION_MAP_H, rgb, tol] as const
  );
const CLOAK = [180, 140, 255] as const; // #B48CFF — пунктир «Плаща тіні»
const OWN_WEB = [125, 249, 255] as const; // #7DF9FF — сітка «Тенет» бійця

// ---------- EARS 5: «Кузня» ----------

// Ціни в трофеях (п75.6, рішення власника): трутень / підривник / Ткач / привид / заклинач / Мерехтун
const PRICE: readonly [LootItemId, TrophyKind, string, number][] = [
  ['venom', 'swarm', 'трутень', 60],
  ['fuse', 'bomber', 'підривник', 15],
  ['web', 'weaver', 'ткач', 8],
  ['cloak', 'shadow', 'привид', 6],
  ['rune', 'caster', 'заклинач', 3],
  ['blink', 'blinker', 'мерехтун', 2],
];

function forgeParty(delta: number): string {
  const p = createParty(42, 'норма');
  p.econ.money = 5000;
  for (const [, kind, , n] of PRICE) p.research.trophies[kind] = n + delta;
  return serializeParty(p);
}

async function openLootTab(page: Page): Promise<void> {
  const baseTab = page.locator('#geo-tab-base');
  await ((await baseTab.isVisible()) ? baseTab : page.locator('#geo-view-base')).click();
  await page.locator('#bv-place-1').click();
  await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'forge');
  await page.locator('#rc-fgrp-4').click();
}

test('п75.7: «Кузня» — виріб зі здобичі: трофеїв досить — замовити й списати, бракує — вимкнено з причиною', async ({ page }) => {
  const errors = watchErrors(page);
  await openSave(page, forgeParty(-1));
  await openLootTab(page);
  for (const [id, , name, n] of PRICE) {
    await page.locator('#rc-itm-' + id).click();
    await expect(page.locator('#btn-order-' + id), `${id}: бракує одного трофея`).toBeDisabled();
    await expect(page.locator('#bv-card .btn-why')).toHaveText(`Бракує трофеїв: ${name} ${n - 1} з ${n}`);
  }
  await openSave(page, forgeParty(0));
  await openLootTab(page);
  for (const [id, , name, n] of PRICE) {
    await page.locator('#rc-itm-' + id).click();
    await page.locator('#btn-order-' + id).click();
    await expect(page.locator('#btn-order-' + id), `${id}: списано все`).toBeDisabled();
    await expect(page.locator('#bv-card .btn-why')).toHaveText(`Бракує трофеїв: ${name} 0 з ${n}`);
  }
  await page.locator('#bv-close').click();
  // ціни 90, 90, 120, 120, 120, 150 зі знижкою «Заходу» 20 % (покровитель на старті)
  expect((await savedState(page)).econ.money, 'кредити списано за шість виробів').toBe(5000 - 552);
  // черга — 176 тіків виробництва (по одному виробу); із запасом, доки загроза не дійшла до штурму
  for (let i = 0; i < 250; i++) await page.evaluate(() => (document.getElementById('btn-tick') as HTMLButtonElement).click());
  const state = await savedState(page);
  expect(state.workshop.queue, 'черга порожня').toEqual([]);
  expect(
    LOOT_IDS.map((id) => state.workshop.store[id]),
    'по одному виробу на складі'
  ).toEqual([1, 1, 1, 1, 1, 1]);
  expect(PRICE.map(([, kind]) => state.research.trophies[kind])).toEqual([0, 0, 0, 0, 0, 0]);
  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

// ---------- EARS 1, 12: трофеї виграного бою ----------

const WIN_INCIDENT = 190; // «ретранслятор», загроза 36, «легкий»: демон, мерехтун, Ткач і підривник; один боєць гине, «Авто» перемагає
const WIN_THREAT = 36;

function winParty(): Party {
  const p = createParty(7, 'легкий');
  let west = { x: 0, y: 0 };
  for (let y = 0; y < REGION_GRID_H; y++) for (let x = REGION_GRID_W - 1; x >= 0; x--) if (regionOf({ x, y }) === 'west') west = { x, y };
  const m = p.geo.minute;
  p.campaign.incidents.list = [
    {
      id: 'incident' + WIN_INCIDENT,
      type: 'ретранслятор',
      region: 'west',
      pos: west,
      spawnedAt: m,
      expiresAt: m + INCIDENT_WINDOW_MINUTES,
    },
  ];
  p.campaign.incidents.nextId = WIN_INCIDENT + 1;
  p.campaign.threat = WIN_THREAT;
  for (const s of p.roster.soldiers) give(p, s, 'blink');
  return p;
}

function winMission(): GameState {
  const p = winParty();
  const squad = chosenSquad(p.roster, squadSize(p.research));
  const roles = deployRoles(p.roster, squad);
  const items = deployConsumables(p.workshop, squad);
  const doctrine = deployDoctrine(p.campaign, squad, roles, items);
  return createIncidentMission(p.geo, p.campaign.incidents, 'incident' + WIN_INCIDENT, {
    squad,
    items,
    ...(roles !== null ? { roles } : {}),
    ...(doctrine ? { doctrine } : {}),
    threat: p.campaign.threat,
    preset: p.campaign.preset,
  }).state;
}

test('п75.7: перемога в бою з новими ворогами — трофеї ×2 у «Меті» й журналі, виріб лишається, «Авто» не стрибає', async ({ page }) => {
  const errors = watchErrors(page);
  const s = winMission();
  const steps = new DemoSteps();
  for (let i = 0; i < 3000 && missionOutcome(s) === 'триває'; i++) if (steps.step(s).over) break;
  expect(missionOutcome(s), 'оракул довів бій до перемоги').toBe('перемога');
  const killed: Partial<Record<TrophyKind, number>> = {};
  for (const u of s.units.filter((x) => x.side === 'alien' && !x.alive && !x.anchor)) {
    const k = enemyKind(u) as TrophyKind;
    if (TROPHY_KINDS.includes(k)) killed[k] = (killed[k] ?? 0) + 1;
  }
  const fresh = (['swarm', 'bomber', 'shadow', 'caster', 'blinker', 'weaver'] as const).filter((k) => killed[k] !== undefined);
  expect(fresh.length, 'нові вороги серед убитих (інакше перепідібрати WIN_INCIDENT)').toBeGreaterThanOrEqual(2);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await openSave(page, serializeParty(winParty()));
  const mapTab = page.locator('#geo-tab-map');
  if (await mapTab.isVisible()) await mapTab.click();
  await page.locator(`#btn-incident-incident${WIN_INCIDENT}-trophy`).click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await page.locator('#btn-auto-battle').click();
  const result = page.locator('#bresult .banner');
  for (let i = 0; i < 600 && !(await result.isVisible()); i++) await page.clock.fastForward(2000);
  await expect(result).toContainText('✓');
  await expect(page.locator('#log'), '«Авто» стрибок не вживає').not.toContainText('«Стрибок»');
  await page.clock.resume(); // далі — звичайні кліки: їхня перевірка стійкості чекає кадрів
  await page.locator('#btn-close').click();
  // після бою — вікна підвищення: обрати перше з кожного
  const promotion = page.locator('#role-dialog');
  for (let i = 0; i < 8 && (await promotion.isVisible()); i++) await promotion.locator('button:not([disabled])').first().click();

  const gained = Object.fromEntries(Object.entries(killed).map(([k, n]) => [k, n * 2]));
  const state = await savedState(page);
  const stored = state.research.trophies;
  expect(Object.fromEntries(Object.entries(stored).filter(([, n]) => n > 0)), 'трофеї бою — подвоєні').toEqual(gained);
  const words: Record<TrophyKind, string> = {
    demon: 'демон',
    hound: 'гончак',
    golem: 'голем',
    eye: 'око',
    swarm: 'трутень',
    bomber: 'підривник',
    shadow: 'привид',
    caster: 'заклинач',
    blinker: 'мерехтун',
    weaver: 'ткач',
  };
  const list = TROPHY_KINDS.filter((k) => gained[k] !== undefined).map((k) => `${words[k]} +${gained[k]}`);
  await expect(page.locator('#log')).toContainText('⚑ Трофеї: ' + list.join(', '));
  await page.locator('#goal-panel h2').click();
  const faces = page.locator('#campaign-goal .goal-trophies .tr-faces');
  await expect(faces).toBeVisible();
  for (const k of fresh) await expect(faces.locator(`.lack-pic[title="${words[k]}"]`)).toHaveText(String(gained[k]));

  // виріб: у живих лишився, у загиблих — повернувся на склад
  const roster = winParty().roster.soldiers.map((u) => u.id);
  const fallen = s.units.filter((u) => u.side === 'player' && !u.alive && roster.includes(u.id)).map((u) => u.id);
  expect(fallen.length, 'у бою хтось гине (інакше перепідібрати WIN_INCIDENT)').toBeGreaterThan(0);
  const equipped = state.workshop.equipped;
  const holders = Object.keys(equipped).filter((id) => equipped[id]!.loot === 'blink');
  expect(holders.sort(), 'виріб — у всіх, крім загиблих').toEqual(roster.filter((id) => !fallen.includes(id)).sort());
  expect(state.workshop.store['blink'], 'виріб загиблого — на складі').toBe(fallen.length);
  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

// ---------- Дії з виробами: «Тенета», «Стрибок», «Вибухова суміш» ----------

const ACTION_SEED = 4; // є клітинка в тумані в межах «Стрибка» (підібрано в Node)

// Партія з виробами на складі (видача — вікном перед вильотом) і гранатою в третього
function actionParty(): { save: string; probe: string } {
  const p = createParty(ACTION_SEED, 'норма');
  p.workshop.store.web = 1;
  p.workshop.store.blink = 1;
  p.workshop.store.fuse = 1;
  give(p, p.roster.soldiers[2]!, 'grenade');
  const m = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 200 && m.targets().length === 0; i++) m.tick();
  return { save: serializeParty(m.party), probe: m.targets()[0]!.id };
}

async function toLoadout(page: Page, probe: string): Promise<void> {
  const mapTab = page.locator('#geo-tab-map');
  if (await mapTab.isVisible()) await mapTab.click();
  await page.locator(`#op-probe-${probe} button.mission`).click();
  await expect(page.locator('#loadout-dialog')).toBeVisible();
}

// Тап обраного бюста з чужою карткою показує його картку (показаного — прибрав би з загону, ADR-0354).
// touch — дотиком, як палець гравця
async function showCard(page: Page, id: string, touch = false): Promise<void> {
  const pick = page.locator('#btn-lo-pick-' + id);
  if ((await pick.getAttribute('aria-current')) !== 'true') await (touch ? pick.tap() : pick.click());
}

async function takeLoot(page: Page, unit: string, id: LootItemId, touch: boolean): Promise<void> {
  await showCard(page, unit, touch);
  for (const sel of ['#btn-lo-loot-' + unit, `#btn-lo-l-${unit}-${id}`]) {
    const b = page.locator(sel);
    await (touch ? b.tap() : b.click());
  }
}

// Видима клітинка в межах дальності, куди можна дивитись з бійця (вільна й прохідна — для «Стрибка»)
function findCell(s: GameState, u: Unit, from: number, to: number, visible: boolean): Vec2 {
  const vis = sideVisibleCells(s, 'player');
  for (let d = from; d <= to; d++)
    for (let y = 0; y < MISSION_MAP_H; y++)
      for (let x = 0; x < MISSION_MAP_W; x++) {
        const c = { x, y };
        if (distance(u.pos, c) !== d || vis.has(x + ',' + y) !== visible || isImpassable(s.map, c)) continue;
        if (s.units.some((o) => o.alive && o.pos.x === x && o.pos.y === y)) continue;
        if (visible && !hasTerrainLine(s, u.pos, c)) continue;
        return c;
      }
  throw new Error('немає клітинки');
}

type Input = 'миша' | 'клавіші' | 'палець';

for (const input of ['миша', 'клавіші', 'палець'] as const satisfies readonly Input[]) {
  test.describe(`п75.7: вироби в бою — ${input}`, () => {
    test.use(
      input === 'палець'
        ? { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true, contextOptions: { reducedMotion: 'reduce' } }
        : { viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } }
    );

    test(`видача перед вильотом, «Тенета», «Стрибок», «Вибухова суміш» — ${input}`, async ({ page }) => {
      const errors = watchErrors(page);
      const { save, probe } = actionParty();
      await openSave(page, save);
      await toLoadout(page, probe);
      const press = async (sel: string): Promise<void> => {
        const l = page.locator(sel);
        await (input === 'палець' ? l.tap() : l.click());
      };
      const squad = chosenSquad(deserializeParty(save).roster, 3).map((u) => u.id);
      const [a, b, c] = squad as [string, string, string];
      await takeLoot(page, a, 'web', input === 'палець');
      await takeLoot(page, b, 'blink', input === 'палець');
      await takeLoot(page, c, 'fuse', input === 'палець');
      await press('#btn-deploy');
      await expect(page.locator('#battle-panel')).toBeVisible();

      const party = deserializeParty(save);
      const by = (id: string): Unit => party.roster.soldiers.find((u) => u.id === id)!;
      equipItem(party.workshop, by(a), 'web');
      equipItem(party.workshop, by(b), 'blink');
      equipItem(party.workshop, by(c), 'fuse');
      const mirror = new CoreMirror(0, 'норма', party);
      mirror.launch(probe);
      const s = mirror.state;
      const unit = (id: string): Unit => s.units.find((u) => u.id === id)!;
      const card = (id: string): string => `#bsquad .sq-card[data-unit="${id}"]`;
      for (const id of squad) await expect(page.locator(card(id))).toHaveAttribute('aria-label', unitLine(unit(id)));
      const tap = async (cell: Vec2): Promise<void> => {
        const canvas = page.locator('#battle');
        if (input === 'палець') await canvas.scrollIntoViewIfNeeded();
        const position = await cellPosition(page, cell);
        await (input === 'палець' ? canvas.tap({ position }) : canvas.click({ position }));
      };
      const arm = async (id: 'web' | 'blink', key: 't' | 'b'): Promise<void> => {
        if (input === 'клавіші') await page.keyboard.press(key);
        else {
          await press('#btn-tactics');
          await press('#btn-' + id);
        }
      };

      // «Тенета»: сітка тапом-тапом; раз за бій
      await press(card(a));
      const center = findCell(s, unit(a), 3, 6, true);
      expect(await colorHits(page, center, OWN_WEB, 45), 'до кидка сітки немає').toBeLessThan(10);
      await arm('web', 't');
      await expect(page.locator('#binfo')).toContainText('Тенета: тапніть клітинку центру (≤6');
      await tap(center);
      await expect(page.locator('#binfo')).toContainText('Повторний тап у цю клітинку — кидок (4 AP)');
      await tap(center);
      throwWeb(s, a, center);
      await expect(page.locator('#binfo')).toHaveText(`${unit(a).name}: «Тенета» кинуто. AP ${unit(a).ap}/${unit(a).maxAp}.`);
      await expect(page.locator('#log')).toContainText('⌗ ' + unit(a).name + ' кидає тенета');
      await expect.poll(() => colorHits(page, center, OWN_WEB, 45), { message: 'сітка на полі' }).toBeGreaterThan(20);
      await press('#btn-tactics');
      await expect(page.locator('#btn-web'), '«Тенета» — раз за бій').toBeDisabled();
      await press('#btn-tactics');

      // «Стрибок»: у туман — відмова без витрат, у видиму клітинку — боєць переноситься
      await press(card(b));
      await arm('blink', 'b');
      await expect(page.locator('#binfo')).toContainText('Стрибок: тапніть підсвічену клітинку (≤5');
      const fog = findCell(s, unit(b), 2, 5, false);
      await tap(fog);
      await expect(page.locator('#binfo'), 'у туман стрибати не можна').toContainText('✗');
      await expect(page.locator(card(b))).toHaveAttribute('aria-label', unitLine(unit(b)));
      const goal = findCell(s, unit(b), 2, 5, true);
      await tap(goal);
      await expect(page.locator('#binfo')).toHaveText('Повторний тап у цю клітинку — стрибок (4 AP).');
      await tap(goal);
      useBlink(s, b, goal);
      await expect(page.locator('#binfo')).toHaveText(`${unit(b).name}: «Стрибок». AP ${unit(b).ap}/${unit(b).maxAp}.`);
      await expect(page.locator('#log')).toContainText('⇝ ' + unit(b).name + ': «Стрибок»');
      await press(card(a)); // інший боєць обраний — тап по новій клітинці обирає того, хто стрибнув
      await tap(goal);
      await expect(page.locator(card(b))).toHaveAttribute('aria-pressed', 'true');

      // «Вибухова суміш»: у підтвердженні гранати і в журналі
      await press(card(c));
      if (input === 'клавіші') await page.keyboard.press('g');
      else await press('#btn-grenade');
      const boom = findCell(s, unit(c), 4, 6, true);
      await tap(boom);
      await expect(page.locator('#binfo')).toContainText('«Вибухова суміш»: +2 шкоди.');
      await tap(boom);
      await expect(page.locator('#log')).toContainText('«Вибухова суміш» +2 шкоди');
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}

// ---------- Пасивні вироби: «Руна оберегу», «Плащ тіні», «Отрута рою» ----------

const PASSIVE_SEED = 4; // після одного ходу ворога демона видно й третьому, постріл «навскидку» влучає (підібрано в Node)

// loot = false — та сама партія без виробів, щоб порівняти клітинки поля
function passiveParty(loot: boolean): { save: string; probe: string } {
  const p = createParty(PASSIVE_SEED, 'норма');
  const [a, b, c] = p.roster.soldiers;
  give(p, b!, 'grenade');
  if (loot) {
    give(p, a!, 'rune');
    give(p, b!, 'cloak');
    give(p, c!, 'venom');
  }
  const m = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 200 && m.targets().length === 0; i++) m.tick();
  return { save: serializeParty(m.party), probe: m.targets()[0]!.id };
}

async function deployPassive(page: Page, loot: boolean): Promise<CoreMirror> {
  const { save, probe } = passiveParty(loot);
  await openSave(page, save);
  await toLoadout(page, probe);
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  const mirror = new CoreMirror(0, 'норма', deserializeParty(save));
  mirror.launch(probe);
  for (const u of mirror.squad())
    await expect(page.locator(`#bsquad .sq-card[data-unit="${u.id}"]`)).toHaveAttribute('aria-label', unitLine(u));
  return mirror;
}

const cellImage = (page: Page, cell: Vec2): Promise<number[]> =>
  page.locator('#battle').evaluate(
    (c, [x, y, w, h]) => {
      const canvas = c as HTMLCanvasElement;
      const cw = canvas.width / w!;
      const ch = canvas.height / h!;
      return [...canvas.getContext('2d')!.getImageData(x! * cw, y! * ch, cw, ch).data];
    },
    [cell.x, cell.y, MISSION_MAP_W, MISSION_MAP_H]
  );
const changed = (a: readonly number[], b: readonly number[]): number => {
  let n = 0;
  for (let i = 0; i < a.length; i += 4)
    if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 30) n++;
  return n;
};

test.describe('п75.7: пасивні вироби', () => {
  test.use({ viewport: { width: 1366, height: 768 }, contextOptions: { reducedMotion: 'reduce' } });

  test('«Оберіг» з початку бою, «Плащ тіні» спадає від гранати, «Отрута рою» — в підтвердженні пострілу', async ({ page }) => {
    const errors = watchErrors(page);
    const plain = await deployPassive(page, false);
    await page.waitForTimeout(1000); // анімація появи догоряє
    const [a, b] = plain.squad().map((u) => u.pos) as [Vec2, Vec2];
    const plainA = await cellImage(page, a);
    const plainB = await cellImage(page, b);
    expect(await colorHits(page, b, CLOAK), 'без плаща пунктиру немає').toBeLessThan(10);

    const mirror = await deployPassive(page, true);
    const s = mirror.state;
    const [rune, cloak, venom] = mirror.squad() as [Unit, Unit, Unit];
    expect([rune.ward, cloak.cloak], 'ядро: «Оберіг» 4 і плащ').toEqual([4, true]);
    await expect.poll(async () => changed(plainA, await cellImage(page, a)), { message: 'бульбашка «Оберегу»' }).toBeGreaterThan(1000);
    await expect.poll(() => colorHits(page, b, CLOAK), { message: 'пунктир «Плаща тіні»' }).toBeGreaterThan(20);
    expect(changed(plainB, await cellImage(page, b)), 'боєць у плащі виглядає інакше').toBeGreaterThan(100);

    // «Плащ тіні» спадає від гранати, не лише від пострілу
    await page.locator(`#bsquad .sq-card[data-unit="${cloak.id}"]`).click();
    await page.locator('#btn-grenade').click();
    const boom = findCell(s, cloak, 4, 6, true);
    await page.locator('#battle').click({ position: await cellPosition(page, boom) });
    await page.locator('#battle').click({ position: await cellPosition(page, boom) });
    await expect(page.locator('#log')).toContainText('◌ ' + cloak.name + ': «Плащ тіні» знято — вороги бачать бійця');
    await expect.poll(() => colorHits(page, b, CLOAK), { message: 'пунктиру немає' }).toBeLessThan(10);

    // «Отрута рою»: ворог іде назустріч, перший влучний постріл несе «+3» (що граната її не несе — loot.test.ts)
    await page.locator('#btn-end').click();
    await page.keyboard.press('Space');
    await expect(page.locator('#bturn')).toHaveClass('done', { timeout: 30_000 });
    throwGrenade(s, cloak.id, boom);
    endTurn(s);
    aliensTurn(s);
    const vis = sideVisibleCells(s, 'player');
    const target = s.units.find(
      (u) => u.side === 'alien' && u.alive && vis.has(u.pos.x + ',' + u.pos.y) && distance(venom.pos, u.pos) <= venom.weapon.range
    )!;
    expect(target, 'ворога видно (інакше перепідібрати PASSIVE_SEED)').toBeTruthy();
    await page.locator(`#bsquad .sq-card[data-unit="${venom.id}"]`).click();
    await page.keyboard.press('1');
    await page.locator('#battle').click({ position: await cellPosition(page, target.pos) });
    await expect(page.locator('#binfo')).toContainText('«Отрута рою»: +3 шкоди.');
    await page.locator('#battle').click({ position: await cellPosition(page, target.pos) });
    await expect(page.locator('#log')).toContainText('✦ ' + venom.name + ': «Отрута рою» +3 шкоди');
    expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
  });
});

// ---------- EARS 15: вікна п75.1 трьома мовами ----------

const WINDOWS = [
  { width: 320, height: 568, touch: true, mobile: true },
  { width: 375, height: 667, touch: true, mobile: true },
  { width: 440, height: 956, touch: true, mobile: true },
  { width: 568, height: 320, touch: true, mobile: true },
  { width: 956, height: 440, touch: true, mobile: true },
  { width: 834, height: 1194, touch: true, mobile: false },
  { width: 1366, height: 768, touch: false, mobile: false },
] as const;

// Прокрутка карток перед вильотом із відкритим списком шести виробів, px: межа з невеликим запасом на шрифти
// (виміряно 151, 20, 155, 18; Issue #1249); на решті вікон прокрутки немає
const LIST_SCROLL: Record<number, number> = { 320: 170, 375: 40, 568: 170, 956: 36 };

function crowdedParty(): { save: string; probe: string } {
  const p = createParty(ACTION_SEED, 'норма');
  p.econ.money = 5000;
  // склад партії бота наприкінці кампанії (вимір п75.1): тризначні — демон і трутень
  const stock: Record<TrophyKind, number> = {
    demon: 140,
    hound: 12,
    golem: 39,
    eye: 27,
    swarm: 120,
    bomber: 39,
    shadow: 11,
    caster: 9,
    blinker: 8,
    weaver: 18,
  };
  for (const k of TROPHY_KINDS) p.research.trophies[k] = stock[k];
  p.research.trophies.champion = 1;
  for (const id of LOOT_IDS) p.workshop.store[id] = 3;
  const [a, b] = p.roster.soldiers;
  give(p, a!, 'web');
  give(p, b!, 'blink');
  const m = new CoreMirror(0, 'норма', p);
  for (let i = 0; i < 200 && m.targets().length === 0; i++) m.tick();
  return { save: serializeParty(m.party), probe: m.targets()[0]!.id };
}

const fits = (page: Page, root: string): Promise<{ x: number; doc: number; out: number; small: string[] }> =>
  page.locator(root).evaluate((r) => {
    const btns = [...r.querySelectorAll('button')].filter((b) => b.getClientRects().length > 0).map((b) => b.getBoundingClientRect());
    return {
      x: r.scrollWidth - r.clientWidth,
      doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      out: btns.filter((b) => b.left < -0.5 || b.right > document.documentElement.clientWidth + 0.5).length,
      small: btns.filter((b) => Math.min(b.width, b.height) < 44).map((b) => Math.round(b.width) + '×' + Math.round(b.height)),
    };
  });

for (const win of WINDOWS) {
  test.describe(`п75.7: ${win.width} × ${win.height}`, () => {
    test.use({
      viewport: { width: win.width, height: win.height },
      hasTouch: win.touch,
      isMobile: win.mobile,
      contextOptions: { reducedMotion: 'reduce' },
    });

    test('«Мета», «Здобич» і список виробів, «Тактика» без прокрутки вбік — uk, en, de', async ({ page }) => {
      const errors = watchErrors(page);
      const { save, probe } = crowdedParty();
      for (const lang of LANGS) {
        const label = `${win.width} × ${win.height} ${lang}`;
        await openSave(page, save, lang);
        const faces = page.locator('#campaign-goal .goal-trophies .tr-faces');
        await expect(faces.locator('.lack-pic'), `${label}: одинадцять значків`).toHaveCount(11);
        // згорнута смуга «Мети» трофеїв не показує — розгорнути, інакше міряти нічого
        const title = page.locator('#goal-panel h2');
        await (win.touch ? title.tap() : title.click());
        await expect(faces, `${label}: трофеї видно`).toBeVisible();
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/goal-${win.width}x${win.height}-${lang}.png` });
        const goal = await faces.evaluate((f) => ({
          rows: new Set([...f.querySelectorAll('.lack-pic')].map((p) => Math.round(p.getBoundingClientRect().top))).size,
          hidden: [...f.querySelectorAll('.lack-pic')].filter((p) => p.getBoundingClientRect().width < 1).length,
          right: Math.max(...[...f.querySelectorAll('.lack-pic')].map((p) => p.getBoundingClientRect().right)),
          vw: document.documentElement.clientWidth,
          over: f.closest('#goal-panel')!.scrollWidth - f.closest('#goal-panel')!.clientWidth,
          doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }));
        expect(goal.hidden, `${label}: усі значки намальовані`).toBe(0);
        // Issue #1246: на 320 × 568 і на 568 × 320 німецькою всі 11 значків стають у три ряди; виправлять — лишити лише ≤ 2
        const narrow = win.width === 320 || (win.width === 568 && lang === 'de');
        if (narrow) expect(goal.rows, `${label}: трофеї — три ряди (Issue #1246)`).toBe(3);
        else expect(goal.rows, `${label}: трофеї — ряди значків`).toBeLessThanOrEqual(2);
        expect(goal.right, `${label}: значки у вікні`).toBeLessThanOrEqual(goal.vw);
        expect(Math.max(goal.over, goal.doc), `${label}: «Мета» без прокрутки вбік`).toBeLessThanOrEqual(0);
        for (const sel of ['#goal-panel', '#campaign-goal'])
          expect(await page.locator(sel).evaluate((e) => e.scrollHeight - e.clientHeight), `${label}: ${sel} без прокрутки`).toBe(0);

        await openLootTab(page);
        const card = page.locator('#bv-card');
        for (const id of LOOT_IDS) {
          await page.locator('#rc-itm-' + id).click();
          const m = await card.evaluate((c) => ({ x: c.scrollWidth - c.clientWidth, y: c.scrollHeight - c.clientHeight }));
          expect([m.x, m.y], `${label}: «Здобич», ${id} — без прокрутки картки`).toEqual([0, 0]);
        }
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/forge-${win.width}x${win.height}-${lang}.png` });
        await page.locator('#bv-close').click();

        await toLoadout(page, probe);
        const third = chosenSquad(deserializeParty(save).roster, 3)[2]!.id;
        await showCard(page, third);
        await page.locator('#btn-lo-loot-' + third).click();
        await expect(page.locator('.lo-loot-row'), `${label}: усі вироби складу`).toHaveCount(6);
        const list = await fits(page, '#loadout-dialog');
        expect([list.x, list.doc, list.out], `${label}: список виробів перед вильотом`).toEqual([0, 0, 0]);
        const scroll = await page.locator('.lo-cards').evaluate((e) => e.scrollHeight - e.clientHeight);
        expect(scroll, `${label}: прокрутка карток зі списком виробів`).toBeLessThanOrEqual(LIST_SCROLL[win.width] ?? 0);
        if (win.touch) {
          expect(list.small, `${label}: кнопки вікна — цілі 44 px`).toEqual([]);
          const rows = await page.locator('.lo-loot-row').evaluateAll((r) => r.map((x) => x.getBoundingClientRect().height));
          expect(Math.min(...rows), `${label}: рядок виробу — ціль 44 px`).toBeGreaterThanOrEqual(44);
        }
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/loadout-${win.width}x${win.height}-${lang}.png` });
        await page.locator('#btn-deploy-cancel').click(); // «Назад» — до карток
        await page.locator('#btn-deploy').click();
        await expect(page.locator('#battle-panel')).toBeVisible();
        await page.locator(`#bsquad .sq-card[data-unit="${chosenSquad(deserializeParty(save).roster, 3)[0]!.id}"]`).click();
        const pageHeight = (): Promise<number> => page.evaluate(() => document.documentElement.scrollHeight);
        const before = await pageHeight();
        await page.locator('#btn-tactics').click();
        await expect(page.locator('#btactics button:visible'), `${label}: дві дії картки й два вироби`).toHaveCount(4);
        const tactics = await page.locator('#btactics').evaluate((t) => {
          const r = t.getBoundingClientRect();
          return { left: r.left, right: r.right };
        });
        expect(tactics.left, `${label}: «Тактика» — лівий край`).toBeGreaterThanOrEqual(0);
        expect(tactics.right, `${label}: «Тактика» — правий край`).toBeLessThanOrEqual(win.width);
        expect(await pageHeight(), `${label}: «Тактика» не подовжує сторінку`).toBe(before);
        // Issue #1247: у низькому альбомі (568 × 320) вся панель дій — 36 px заввишки, так і до фази
        const min = win.height === 320 ? 36 : 44;
        const buttons = await page
          .locator('#btactics button:visible')
          .evaluateAll((b) => b.map((x) => x.getBoundingClientRect()).map((r) => ({ width: r.width, height: r.height })));
        for (const r of buttons) {
          expect(r.width, `${label}: кнопка картки «Тактика» — ширина`).toBeGreaterThanOrEqual(44);
          expect(r.height, `${label}: кнопка картки «Тактика» — висота`).toBeGreaterThanOrEqual(min);
        }
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/tactics-${win.width}x${win.height}-${lang}.png` });
      }
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}

// ---------- Сейви, записані до фази ----------

// v1.8.0 — файл фази 73 без трофеїв і спорядження: доводить лише, що вантажиться. v1.11.0 записано `serializeParty` коду тегу v1.11.0 (сід 42, «норма»): трофеї чотирьох типів і
// «чемпіон», гель, броня, дробовик із прицілом, граната, стимулятор. Не перезаписувати новим кодом.
interface Old {
  state: Stored;
}

for (const tag of ['v1.8.0', 'v1.11.0'] as const) {
  test(`п75.7: сейв гри ${tag} вантажиться з тими самими трофеями й спорядженням`, async ({ page }) => {
    const errors = watchErrors(page);
    const file = readFileSync(new URL(`./save-${tag}.json`, import.meta.url), 'utf8');
    const old = JSON.parse(file) as Old;
    await openSave(page, file);
    const dialog = page.locator('#role-dialog'); // v1.8.0: боєць без ролі — спершу вікно підвищення
    if (await dialog.isVisible()) await page.locator('#btn-role-assault').click();
    const faces = page.locator('#campaign-goal .goal-trophies .tr-faces .lack-pic');
    const titles = await faces.evaluateAll((f) => f.map((x) => x.getAttribute('title') + ' ' + x.textContent!.replace('★', '')));
    const names: Record<string, string> = { demon: 'демон', hound: 'гончак', golem: 'голем', eye: 'око', champion: 'чемпіон' };
    expect(titles, 'трофеї «Мети» — лише чинні й «чемпіон»').toEqual(
      ['demon', 'hound', 'golem', 'eye', 'champion'].map((k) => `${names[k]} ${old.state.research.trophies[k] ?? 0}`)
    );
    const state = await savedState(page);
    expect(state.research.trophies).toEqual(old.state.research.trophies);
    expect(state.workshop.equipped, 'спорядження без змін').toEqual(old.state.workshop.equipped);
    const store = state.workshop.store;
    for (const [id, n] of Object.entries(old.state.workshop.store)) expect(store[id], `склад: ${id}`).toBe(n);
    expect(LOOT_IDS.map((id) => store[id] ?? 0)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
  });
}
