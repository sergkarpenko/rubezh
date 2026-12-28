// src/party.property.test.ts
// Т.15 (ADR-0085): property-тести партії. fast-check генерує послідовність команд
// гравця на геосцені — тіки часу, вербування, наука, цех, екіпірування,
// перехоплення, місії авто-боєм, сейв і лоад посеред партії — і після кожної
// команди перевіряються твердження про стан партії. Сід фіксований (ADR-0003).

import { REGION_IDS, TRUST_MAX, type RegionId } from './core/regions';
import { SEAL_RETURN_TRUST } from './core/second-goal';
import { RuleError } from './core/rules';
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import type { Vec2 } from './core/combat';
import { WORLD_H, WORLD_W, advanceTime, geoDay, missionTargets, type Probe } from './core/geo';
import { createEconomy, creditIncidentBonus, creditMissionBonus, economyTick } from './core/economy';
import { completeIncident, INCIDENT_MAX_ACTIVE, INCIDENT_REWARDS, rewardPremium, startIncident } from './core/incidents';
import {
  applyMissionResult,
  assignBotBranches,
  assignBotRoles,
  deployRoles,
  hireSoldier,
  hospitalTick,
  isBankrupt,
  missionSquad,
  readySoldiers,
} from './core/squad';
import {
  KEY_PROJECTS,
  WEAPON_PROJECTS,
  HEAVY_PROJECTS,
  SQUAD_PROJECTS,
  PROJECTS,
  PROJECT_CATALOG,
  awardTrophies,
  fireScientist,
  hireScientist,
  scientistLevel,
  SCIENTIST_SPECS,
  radarRange,
  researchTick,
  squadSize,
  startProject,
} from './core/research';
import { ENEMY_ORDER, TROPHY_KINDS, enemyKind, kindsForThreat, makeEnemy } from './core/enemies';
import {
  HEAVY_ARMOR,
  HEAVY_ARMOR_AP_PENALTY,
  LIGHT_ARMOR_AP_BONUS,
  LIGHT_ARMOR_HP_BONUS,
  ITEM_IDS,
  OPTICS_ACCURACY_BONUS,
  WORKSHOP_CATALOG,
  deployConsumables,
  equipItem,
  equipWeapon,
  fitStockMod,
  stripStockMod,
  installArmorPlates,
  installGunModule,
  itemUnlocked,
  orderItem,
  brewItem,
  ALL_BREW_IDS,
  removeArmorPlates,
  removeGunModule,
  removeLostEquipment,
  interceptorCount,
  orderInterceptor,
  settleConsumables,
  unequipItem,
  workshopTick,
  type ItemId,
  type ItemSlot,
} from './core/workshop';
import {
  fighterMaxHp,
  FIGHTER_REPAIR_TICKS,
  MAX_FIGHTERS,
  assignFighter,
  fighterInBattle,
  hangarPos,
  interceptRound,
  interceptTick,
  repairTick,
  startIntercept,
  startRepair,
} from './core/intercept';
import {
  ASSAULT_THRESHOLDS,
  DIFFICULTY_MULTIPLIERS,
  THREAT_MAX,
  ALLY_PACT_FLOOR,
  ALLY_THREAT_PER_DAY,
  allowancePct,
  campaignTick,
  salaryPct,
  threatDelta,
  trophyMult,
  type DifficultyPreset,
} from './core/campaign';
import {
  GATE_RETRY_MINUTES,
  completeAssault,
  completeGate,
  createAssault,
  createGateMission,
  createHeartMission,
  gateKeyDone,
  gateOpen,
} from './core/assault';
import { completeMission, createMission, createSealMission } from './core/mission';
import { SEAL_RETRY_MINUTES, completeHeart, completeSeal, enterSecondGoal, sealOpen, validSecond } from './core/second-goal';
import {
  SORTIES,
  SORTIE_RETRY_MINUTES,
  completeFinale,
  completeSortie,
  finaleOpen,
  sortieTurns,
  enterThirdGoal,
  sortieOpen,
  validThird,
} from './core/third-goal';
import { createFinaleMission, createSortieMission } from './core/beyond';
import { ALL_FORGE_WEAPONS, FORGE_WEAPONS, HEAVY_WEAPONS, isForgeWeapon, isWeaponMod, WEAPON_MOD_IDS, weaponWith } from './core/weapons';
import { autoBattle } from './core/ai-bot';
import { createParty, deserializeParty, serializeParty, type Party } from './core/save';
import { chooseStory, dismissStory, isLastingChoice, storyCard, storyChoices, storyTick } from './core/story';
import {
  BASE_PLACES,
  BUILD_KINDS,
  BUILD_TICKS,
  FORGE_PLACE,
  LAB_PLACE,
  ROOMS,
  baseTick,
  demolishRoom,
  healPct,
  hireCutPct,
  MAX_BASE_TURRETS,
  roomMaxLevel,
  sensorRadar,
  startBuild,
  type RoomKind,
} from './core/base';
import {
  awaitingBranch,
  awaitingRole,
  HARDENED_HP_BONUS,
  KILL_XP,
  MISSION_XP,
  PLATING_ARMOR,
  RANK_ACCURACY_BONUS,
  RANK_HP_BONUS,
  rankOf,
  ROLE_RANK,
  TACTICIAN_AP_BONUS,
} from './core/career';

const RUN = { seed: 20261111, numRuns: 100 };
// п18.2: генератор бере й ключові протоколи та «Пробивний заряд» (у панелях до п18.5 сховані).
// п20.4 (ADR-0168): і протоколи та виріб зброї; видача зброї — equipItem (делегує equipWeapon)
// п29.8 (ADR-0242): і «Грім», «Гейзер», «Збройові модулі» та модулі
const ALL_PROJECTS = [...PROJECTS, ...KEY_PROJECTS, ...WEAPON_PROJECTS, ...SQUAD_PROJECTS, ...HEAVY_PROJECTS]; // п22.4: і «Тактична мережа»
// п22.5: і витратники казана; п29.9: легка броня, глушник і шашка
const ALL_ITEMS: ItemId[] = [
  ...ITEM_IDS,
  'breach-charge',
  ...FORGE_WEAPONS,
  ...ALL_BREW_IDS,
  ...HEAVY_WEAPONS,
  ...WEAPON_MOD_IDS,
  'light-armor',
  'jammer',
  'armor-plates', // п59.2 (аудит PR #1010): бронеплити перехоплювача — останніми, номери решти ті самі
  'skylark', // ADR-0366: «Жайвір»
  'mole', // ADR-0368: «Кріт»
];
const CHOICES = ['далека', 'середня', 'впритул', 'відступ'] as const;

// Команда: тип і два «сирі» числа — скільки часу минає або який за порядком об'єкт.
// Вага — як часто команда трапляється: часу більше за решту, бо наука, цех і зонди
// живуть добами, а до екіпірування партія доходить лише через науку і цех.
const WEIGHTS = {
  tick: 2,
  days: 3,
  wait: 3,
  hire: 1,
  scientist: 3,
  dismiss: 1,
  project: 3,
  order: 3,
  equip: 3,
  unequip: 2,
  rearm: 1, // п29.8: видати зі складу зброю з модулем (equipWeapon з mod)
  stockmod: 1, // п29.8 (аудит PR #617): модуль на зброю на складі чи з неї (fitStockMod / stripStockMod)
  loot: 2,
  key: 1,
  module: 1, // п22.5: модуль бази чи наступний рівень
  brew: 2, // п22.5: варіння в казані
  unlock: 0, // лише в дебюті OPENING_GATE
  arm: 0, // п29.8: лише в дебюті OPENING_ARMS
  story: 2, // п27.2 (ADR-0221): поточна сюжетна картка — «Далі» чи варіант вибору
  win: 0, // Т.299 (281 в): лише в дебюті OPENING_SECOND — перемога над Брамою без бою
  // Т.299 (281 в, ADR-0223): second — «Грати далі» після Брами, seal — печать району, heart — «Серце Розриву»
  second: 1,
  seal: 3,
  heart: 2,
  // п30.7 (ADR-0252): third — «Грати далі» після «Серця», sortie — вилазка «по той бік»
  third: 1,
  sortie: 3,
  finale: 2, // п30.8 (ADR-0253): фінал «джерело Голосу»
  incident: 2, // п30.4 (ADR-0249): старт інциденту з нагородою (пара — другий пропущено) і підсумок без бою
} as const;
// п19.3: buy — замовлення перехоплювача в «Кузні», assign — перепризначення ангара.
const WEIGHTS_AIR = { gun: 1, intercept: 3, round: 1, repair: 2, mission: 3, reload: 2, gate: 2, buy: 1, assign: 1 } as const;
type Kind = keyof typeof WEIGHTS | keyof typeof WEIGHTS_AIR;
const cmdArb = fc.record({
  t: fc.constantFrom(...Object.entries({ ...WEIGHTS, ...WEIGHTS_AIR }).flatMap(([kind, weight]) => Array<Kind>(weight).fill(kind as Kind))),
  n: fc.nat(95),
  i: fc.nat(11),
});
type Cmd = typeof cmdArb extends fc.Arbitrary<infer T> ? T : never;

// Розгін: дебют, що доводить партію до науки, цеху й екіпірування — випадкові команди
// самі доходять до них рідко. Генератор бере довільний початок дебюту (може й порожній)
// і номер протоколу: броня, око, гель або розширення лабораторії.
const OPENING = ['scientist', 'project', 'days', 'scientist', 'days', 'scientist', 'wait', 'order', 'wait', 'equip'] as const;
// п18.2 (аудит PR #513): номер протоколу 4 — дебют із трофеями: два «loot» по 4 трофеї кожного
// типу, далі той самий дебют — п'ятий відкритий протокол «Анатомія Розриву», замовлення і
// видача — «Пробивний заряд» (єдиний відкритий предмет).
const OPENING_CHARGE = ['loot', 'loot', ...OPENING] as const;
// п18.4: номер протоколу 5 — дебют із відкритою брамою. Ланцюжок ключових протоколів командами
// не встигає до загрози 100 (вимір: 90 точок — ≈ 30 діб трьох техномантів, партія без місій
// програє на ≈ 12-й добі), тож «unlock» записує ланцюжок узгоджено з обліком (точки і трофеї —
// подіями журналу науки); далі — атака брами і випадкові команди (штурми — з турелями).
const OPENING_GATE = ['unlock', 'gate', 'days', 'gate'] as const;
// Т.299 (281 в): номер протоколу 7 — дебют другої мети: «unlock», перемога над Брамою без бою («win» — completeGate,
// як після виграного фіналу), «Грати далі» і печаті; бої печаток і «Серця» сирим загоном майже завжди програні, тож
// команда «seal» / «heart» за i % 3 === 2 записує підсумок без бою тими самими completeSeal / completeHeart. Непарна
// довжина дебюту — усі чотири печаті без бою і тік (відкриває «Серце»; за довжини 1 mod 4 — ще й перемога над ним без
// бою), парна — перша без бою, друга програна без бою, за дві доби закрита (повтор після поразки знято — Т.294), третя — боєм.
const OPENING_SECOND: Cmd[] = [
  { t: 'unlock', n: 0, i: 7 },
  { t: 'win', n: 0, i: 7 },
  { t: 'second', n: 0, i: 7 },
  { t: 'seal', n: 0, i: 2 },
];
const SEALS_ALL: Cmd[] = [1, 2, 3].map((n) => ({ t: 'seal', n, i: 2 }) as Cmd).concat({ t: 'tick', n: 0, i: 0 });
// п30.7 (ADR-0252): після перемоги над «Серцем» — «Грати далі» в третю мету і дві вилазки без бою
const HEART_WON: Cmd[] = [
  { t: 'heart', n: 0, i: 2 },
  { t: 'third', n: 0, i: 0 },
  { t: 'sortie', n: 16, i: 2 }, // перемога, 4 ходи понад ліміт
  { t: 'sortie', n: 13, i: 2 }, // поразка, 1 хід понад ліміт — повтор через добу
];
// п30.8 (ADR-0253): довжина дебюту 1 mod 8 — ще доба, дві вилазки без бою і фінал: бій, доба, підсумок без бою (перемога)
const FINALE: Cmd[] = [
  { t: 'days', n: 0, i: 0 },
  { t: 'sortie', n: 0, i: 2 },
  { t: 'sortie', n: 1, i: 2 },
  { t: 'finale', n: 3, i: 0 },
  { t: 'days', n: 0, i: 0 }, // програний бій — повтор через добу (виграний — наступний «finale» відмова)
  { t: 'finale', n: 16, i: 2 },
];
const SEALS_FIGHT: Cmd[] = [
  { t: 'seal', n: 5, i: 2 },
  { t: 'days', n: 1, i: 0 },
  { t: 'seal', n: 1, i: 2 },
  { t: 'seal', n: 2, i: 0 },
];
// п29.8 (ADR-0242): номер протоколу 6 — дебют зі зброєю й модулями: «arm» записує протоколи гелю, броні, «Шквалу», «Граду»,
// гранати, «Грому», «Гейзера» й «Збройових модулів» узгоджено з обліком (точки — подіями журналу науки); далі «Град» і
// магазин — замовлення й очікування, видача «Граду», магазин на нього, «Град» з магазином на склад, назад у руки, модуль
// знято (номери предметів — порядок досліджених у ALL_ITEMS: 4 — «Град», 8 — магазин).
const OPENING_ARMS: Cmd[] = [
  { t: 'arm', n: 0, i: 0 },
  { t: 'order', n: 0, i: 4 },
  { t: 'order', n: 0, i: 8 },
  { t: 'wait', n: 0, i: 0 },
  { t: 'wait', n: 0, i: 0 },
  { t: 'equip', n: 0, i: 0 },
  { t: 'equip', n: 0, i: 1 },
  { t: 'unequip', n: 0, i: 0 },
  { t: 'rearm', n: 0, i: 0 },
  { t: 'unequip', n: 0, i: 1 },
];

// Один тік партії — у тому порядку, що й partyTick шару відображення (src/main.ts).
// Т.16: у повітряному бою час заморожено — тік нічого не робить, як і в partyTick.
// п18.4 (ADR-0156): штурм, що чекає бою, — бій замість тіку; поріг на цьому тіку — бій одразу.
function tick(p: Party): void {
  if (fighterInBattle(p.intercept)) return; // п19.3: бій будь-якого перехоплювача
  if (assault(p)) return;
  const preset = p.campaign.preset;
  advanceTime(p.geo, 1, sensorRadar(radarRange(p.research), p.base)); // п18.2; п25.2: «Радарна»
  economyTick(p.econ, p.geo, preset, undefined, allowancePct(p.campaign)); // п30.2: союзник-куратор
  researchTick(p.research, p.econ, p.geo, preset, salaryPct(p.campaign)); // п30.2: союзниця-техномантка
  workshopTick(p.workshop, p.intercept, p.geo, p.base);
  baseTick(p.base, p.research, p.roster, preset); // п25.2 (ADR-0208): будівництво — тим самим тіком, що й partyTick
  hospitalTick(p.roster);
  interceptTick(p.intercept, p.geo);
  repairTick(p.intercept, p.geo);
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign); // п30.4: інциденти з сідом партії
  storyTick(p, p.story); // п27.2 (ADR-0221): як partyTick
  assault(p);
}

// п18.4: бій кампанії від запуску до підсумку — у тому порядку, що й src/ui/battle.ts (finish).
// п18.6 (ADR-0158): hold — бот тримає позицію в дозорі, як політика кампанії бота партії.
// Т.299 (281 в, ADR-0223): і бої другої мети — печать району (бій «Якоря», без дозору) і «Серце Розриву».
function campaignBattle(p: Party, op: 'штурм' | 'брама' | 'серце' | 'вилазка' | 'джерело' | RegionId, hold = false): void {
  // печать не перевіряє доступність сама (createSealMission) — відмова до бою, як кнопка в «Операціях»
  if (op !== 'штурм' && op !== 'брама' && op !== 'серце' && op !== 'вилазка' && op !== 'джерело' && !sealOpen(p, op))
    throw new Error('Печать недоступна: ' + op);
  const squad = missionSquad(p.roster, squadSize(p.research)); // п22.4: як start у src/ui/battle.ts
  const roles = deployRoles(p.roster, squad) ?? undefined;
  const opts = { squad, items: deployConsumables(p.workshop, squad), ...(roles ? { roles } : {}) };
  const m =
    op === 'штурм'
      ? createAssault(p, opts)
      : op === 'брама'
        ? createGateMission(p, opts)
        : op === 'серце'
          ? createHeartMission(p, opts)
          : op === 'вилазка'
            ? createSortieMission(p, opts) // п30.7 (ADR-0252)
            : op === 'джерело'
              ? createFinaleMission(p, opts) // п30.8 (ADR-0253)
              : createSealMission(p.geo, op, { ...opts, threat: p.campaign.threat, preset: p.campaign.preset });
  // п29.8 (поза кроком; вада тесту з п25.5, ADR-0211): і турелі «Оборонних постів» плану бази — у межах MAX_BASE_TURRETS
  // (оракул незалежний від `postTurrets`: пости — приміщення `post` плану, разом із «Ключем» — до MAX_BASE_TURRETS)
  const gate = gateKeyDone(p) ? 2 : 0;
  const posts = p.base.places.filter((r) => r?.kind === 'post').length;
  if (op === 'штурм') expect(m.state.units.filter((u) => u.turret).length, 'турелі штурму').toBe(Math.min(MAX_BASE_TURRETS, gate + posts));
  const fought = autoBattle(m.state, undefined, undefined, hold).outcome;
  const outcome = fought === 'триває' ? 'поразка' : fought;
  const aftermath = applyMissionResult(p.roster, m.state, healPct(p.base));
  assignBotRoles(p.roster);
  assignBotBranches(p.roster); // п22.2: як бот партії (party-bot.ts)
  removeLostEquipment(p.workshop, aftermath.lost);
  settleConsumables(p.workshop, aftermath.survivors, m.state.items);
  if (op === 'штурм') completeAssault(p, outcome === 'перемога' ? 'перемога' : 'поразка');
  else if (op === 'брама') completeGate(p, outcome);
  else if (op === 'серце') completeHeart(p, outcome);
  else if (op === 'вилазка')
    completeSortie(p, outcome, sortieTurns(m.state)); // п30.7: ходи — для ліміту
  else if (op === 'джерело')
    completeFinale(p, outcome, sortieTurns(m.state)); // п30.8
  else completeSeal(p, op, outcome);
  awardTrophies(p.research, m.state, outcome, trophyMult(p.campaign));
}

// Штурм бази одразу, як startPendingAssault у src/main.ts; без боєготових — програно без бою. true — бій був.
function assault(p: Party): boolean {
  if (p.campaign.status !== 'триває' || !p.campaign.assaultPending || fighterInBattle(p.intercept)) return false;
  if (readySoldiers(p.roster).length === 0) {
    completeAssault(p, 'поразка');
    return false;
  }
  campaignBattle(p, 'штурм');
  return true;
}

// Місія від запуску до підсумку — у тому порядку, що й src/ui/battle.ts; бій веде авто-бій.
function mission(p: Party, i: number): void {
  const targets = missionTargets(p.geo);
  const squad = missionSquad(p.roster, squadSize(p.research)); // п22.4: як start у src/ui/battle.ts
  const roles = deployRoles(p.roster, squad) ?? undefined; // п16.3: ролі загону — як у бота партії
  const m = createMission(p.geo, targets[i % (targets.length || 1)]?.id ?? '', {
    squad,
    items: deployConsumables(p.workshop, squad),
    roles,
    threat: p.campaign.threat, // п18.3: склад ворогів за загрозою — як src/ui/battle.ts
  });
  // п18.3: склад ворогів — лише з типів, доступних на загрозі партії
  const avail = kindsForThreat(p.campaign.threat);
  for (const u of m.state.units)
    if (u.side === 'alien') expect(avail.includes(enemyKind(u)), 'склад за загрозою ' + p.campaign.threat).toBe(true);
  const fought = autoBattle(m.state, undefined, undefined, i % 2 === 1).outcome; // п18.6: непарний i — дозор бота
  const outcome = fought === 'триває' ? 'поразка' : fought;
  const aftermath = applyMissionResult(p.roster, m.state, healPct(p.base));
  assignBotRoles(p.roster);
  assignBotBranches(p.roster); // п22.2: як бот партії (party-bot.ts)
  removeLostEquipment(p.workshop, aftermath.lost);
  settleConsumables(p.workshop, aftermath.survivors, m.state.items);
  completeMission(p.geo, m.briefing.probeId, outcome);
  awardTrophies(p.research, m.state, outcome, trophyMult(p.campaign)); // п18.2
  if (outcome === 'перемога') creditMissionBonus(p.econ, m.briefing.kind, p.campaign.preset);
}

// Ключ запису екіпірування за предметом (п18.2: заряд — «charge»).
const slotOf = (id: ItemId): ItemSlot => (id === 'breach-charge' ? 'charge' : id === 'light-armor' ? 'light' : (id as ItemSlot));

// Виконати команду. Три рази з чотирьох вона бере придатний об'єкт (досліджений
// предмет, протокол із виконаною передумовою, зонд у повітрі), раз — будь-який, тож
// серед команд є й недозволені: така кидає помилку. Повертає партію (після лоаду — нову).
// Т.299 (281 в): курсор загрози на мить «Грати далі» (= на мить перемоги над Брамою: заморожена кампанія курсора не
// рухає); ключ — журнал геоцени партії
const frozenAt = new WeakMap<object, number>();
// п30.7 (ADR-0252): те саме для «Грати далі» після «Серця» (вхід у третю мету)
const frozenAt3 = new WeakMap<object, number>();

function apply(p: Party, c: Cmd): Party {
  if (c.t === 'reload') {
    const q = deserializeParty(serializeParty(p));
    const at = frozenAt.get(p.geo.log);
    if (at !== undefined) frozenAt.set(q.geo.log, at); // Т.299: курсор заморожених діб — і після лоаду
    const at3 = frozenAt3.get(p.geo.log);
    if (at3 !== undefined) frozenAt3.set(q.geo.log, at3);
    return q;
  }
  const { econ, research, workshop, intercept, geo } = p;
  const preset = p.campaign.preset;
  const pick = <T>(fit: T[], any: readonly T[], n = c.i): T | undefined => {
    const from = fit.length > 0 && n % 4 !== 3 ? fit : any;
    return from[n % (from.length || 1)];
  };
  const item = (fit: (id: ItemId) => boolean): ItemId => pick(ALL_ITEMS.filter(fit), ALL_ITEMS)!;
  // екіпірують найчастіше тих, хто піде в бій (перші троє боєготових), знімають — з тих, хто щось носить
  const soldiers = p.roster.soldiers;
  const fighter = pick(soldiers.slice(0, 3), soldiers, c.n);
  const equipped = pick(
    soldiers.filter((s) => workshop.equipped[s.id]),
    soldiers,
    c.n
  );
  const researched = (id: ItemId): boolean => itemUnlocked(research, id);
  const inStore = (id: ItemId): boolean => workshop.store[id] > 0;
  const wears = (id: ItemId): boolean => {
    const eq = workshop.equipped[equipped?.id ?? ''];
    if (isWeaponMod(id)) return eq?.mod === id; // п29.8
    return isForgeWeapon(id) ? eq?.weapon === id : eq?.[slotOf(id)] === true;
  };
  const flying = (): Probe[] => geo.probes.filter((u) => u.detected && u.status === 'летить');
  const open = ALL_PROJECTS.filter(
    (d) => !research.completed.includes(d.id) && (!d.prerequisite || research.completed.includes(d.prerequisite))
  );
  const ticks = (count: number, until: () => boolean = () => false): void => {
    for (let k = 0; k < count && !until(); k++) tick(p);
  };
  const finished = research.completed.length + workshop.queue.length;
  const started = [...research.active.map((a) => a.id), ...research.completed];
  // Раунд повітряного бою з ростером партії (як panels.ts і бот). Т.26 (ADR-0090):
  // ремонт, що стартував сам у цьому раунді, не робить партію банкрутом.
  const round = (choice: (typeof CHOICES)[number]): void => {
    const starts = intercept.log.filter((e) => e.type === 'fighter_repair_start').length;
    const solvent = !isBankrupt(econ, p.roster, preset);
    interceptRound(intercept, geo, choice, econ, preset, p.roster);
    const auto = intercept.log.filter((e) => e.type === 'fighter_repair_start').length > starts;
    if (solvent && auto) expect(isBankrupt(econ, p.roster, preset), 'авторемонт довів до банкрутства').toBe(false);
  };
  const commands: Record<Exclude<Kind, 'reload'>, () => void> = {
    tick: () => ticks(1 + (c.n % 12)),
    days: () => ticks(48 * (1 + (c.n % 3))),
    // «+1 доба», доки не завершиться протокол або замовлення цеху (не довше 10 діб)
    wait: () => ticks(480, () => research.completed.length + workshop.queue.length !== finished),
    hire: () => hireSoldier(econ, p.roster, preset, undefined, hireCutPct(p.base)),
    scientist: () => hireScientist(econ, research, preset, SCIENTIST_SPECS[c.i % SCIENTIST_SPECS.length]), // п22.5
    dismiss: () => fireScientist(research, pick([], research.scientists)?.id ?? ''),
    project: () => startProject(econ, research, pick(open, ALL_PROJECTS)!.id, preset),
    order: () => orderItem(econ, workshop, research, item(researched), preset, p.base),
    // п25.2 (ADR-0208): будівництво будь-якого виду на будь-якому місці (зокрема відмови: «Кузня», зайняте, II без протоколу) і «Знести»
    module: () =>
      c.i % 5 === 4
        ? demolishRoom(p.base, research, c.n % BASE_PLACES)
        : startBuild(econ, research, p.base, c.n % BASE_PLACES, ALL_ROOM_KINDS[c.i % ALL_ROOM_KINDS.length], preset),
    brew: () => brewItem(econ, workshop, research, p.base, ALL_BREW_IDS[c.i % ALL_BREW_IDS.length], preset), // п29.9: і шашка
    equip: () => fighter && equipItem(workshop, fighter, item(inStore)),
    unequip: () => equipped && unequipItem(workshop, equipped, item(wears)),
    stockmod: () => {
      const w = ALL_FORGE_WEAPONS[c.i % ALL_FORGE_WEAPONS.length];
      const m = WEAPON_MOD_IDS[c.n % WEAPON_MOD_IDS.length];
      (c.n % 2 === 0 ? fitStockMod : stripStockMod)(workshop, w, m);
    },
    rearm: () => {
      const all = Object.entries(workshop.modded ?? {}).flatMap(([w, per]) => Object.keys(per).map((m) => [w, m] as const));
      const [w, m] = all[c.i % (all.length || 1)] ?? [ALL_FORGE_WEAPONS[c.i % ALL_FORGE_WEAPONS.length], WEAPON_MOD_IDS[c.n % 3]];
      if (fighter) equipWeapon(workshop, fighter, w as (typeof ALL_FORGE_WEAPONS)[number], m as (typeof WEAPON_MOD_IDS)[number]);
    },
    gun: () => {
      const f = pick(intercept.fighters, intercept.fighters, c.n)!; // п19.3: модуль — на обраний перехоплювач
      // п59.2 (аудит PR #1010): за непарного i — бронеплити (встановити / зняти), інакше гарматний модуль
      if (c.i % 2 === 1) (f.armorPlates ? removeArmorPlates : installArmorPlates)(workshop, intercept, f.id);
      else (f.gunModule ? removeGunModule : installGunModule)(workshop, intercept, f.id);
    },
    buy: () => orderInterceptor(econ, workshop, intercept, REGION_IDS[c.n % REGION_IDS.length], preset, research, p.base),
    assign: () => assignFighter(intercept, geo, pick(intercept.fighters, intercept.fighters, c.n)!.id, REGION_IDS[c.i % REGION_IDS.length]),
    // три рази з чотирьох — «полювання»: «+1 тік», доки радар не покаже зонд у повітрі
    // (не довше двох діб), запуск, погоня до зустрічі і до п'яти раундів бою
    intercept: () => {
      // п19.3: перехоплювач — за номером команди; полюють на зонд, за яким ще ніхто не летить
      const f = pick(intercept.fighters, intercept.fighters, c.n)!;
      const free = (): Probe[] => flying().filter((u) => !intercept.fighters.some((x) => x.targetId === u.id));
      const hunt = c.n % 4 !== 3 && f.status === 'на базі' && f.hp === fighterMaxHp(f);
      // п19.3 (аудит PR #522): за c.i % 3 === 2 і вільного другого — чекати двох зондів і підняти обидва
      const g = intercept.fighters.find((x) => x !== f && x.status === 'на базі' && x.hp === fighterMaxHp(x));
      const pair = hunt && c.i % 3 === 2 && g !== undefined;
      if (hunt) ticks(96, () => free().length > (pair ? 1 : 0));
      if (hunt && free().length === 0) return;
      const second = pair ? free()[1] : undefined;
      startIntercept(intercept, geo, (hunt ? free()[0] : pick(flying(), geo.probes))?.id ?? '', f.id);
      if (second && g) {
        startIntercept(intercept, geo, second.id, g.id);
        ticks(6); // обидва в повітрі: бій одного — погоня другого чекає
      }
      // за c.i % 3 === 2 погоня лишається в повітрі — наступні команди йдуть під час неї
      if (hunt && c.i % 3 !== 2) ticks(12, () => f.status !== 'погоня');
      for (let k = c.n % 6; hunt && c.i % 3 !== 2 && k > 0 && f.status === 'бій'; k--) round(CHOICES[c.i % 3]);
    },
    round: () => round(CHOICES[c.i % CHOICES.length]),
    repair: () => startRepair(intercept, geo, econ, pick(intercept.fighters, intercept.fighters, c.n)!.id),
    mission: () => mission(p, c.i),
    gate: () => campaignBattle(p, 'брама', c.i % 2 === 1), // п18.4: фінал; брама закрита — відмова ядра; п18.6: непарний i — дозор
    // Т.299 (281 в): перемога над Брамою без бою — як completeGate виграного фіналу; брама закрита — відмова (completeGate
    // доступність не перевіряє — її перевіряє createGateMission, тож тут — gateOpen)
    win: () => {
      if (!gateOpen(p)) throw new Error('Брама Розриву зараз недоступна');
      completeGate(p, 'перемога');
    },
    // «Грати далі»: друга мета — лише після Брами, раз (інакше відмова ядра); курсор загрози на мить перемоги — для
    // повтору загрози в broken (події від нього до second_goal гра не рахує, ADR-0223)
    second: () => {
      const at = p.campaign.threatCursor;
      enterSecondGoal(p);
      frozenAt.set(p.geo.log, at);
    },
    // печать району n % 4: i % 3 === 2 — підсумок без бою (перемога за n % 8 < 4), інакше бій; закрита — відмова
    seal: () => {
      const region = REGION_IDS[c.n % REGION_IDS.length];
      if (c.i % 3 === 2) completeSeal(p, region, c.n % 8 < 4 ? 'перемога' : 'поразка');
      else campaignBattle(p, region);
    },
    // «Серце»: i % 3 === 2 — підсумок без бою (перемога за n % 3 === 0), інакше бій (непарний i — дозор); закрите — відмова
    // п30.7 (ADR-0252): «Грати далі» після «Серця» — третя мета (інакше відмова ядра); вилазка: i % 3 === 2 — підсумок
    // без бою (перемога за n % 8 < 5, ходів — n % 20), інакше бій; закрита — відмова
    third: () => {
      const at = p.campaign.threatCursor;
      enterThirdGoal(p);
      frozenAt3.set(p.geo.log, at);
    },
    sortie: () => {
      if (!sortieOpen(p)) throw new Error('Вилазка недоступна');
      if (c.i % 3 === 2) completeSortie(p, c.n % 8 < 5 ? 'перемога' : 'поразка', c.n % 20);
      else campaignBattle(p, 'вилазка', c.i % 2 === 1);
    },
    // п30.8 (ADR-0253): фінал — i % 3 === 2 — підсумок без бою (перемога за n % 8 < 5, ходів — n % 20), інакше бій
    finale: () => {
      if (!finaleOpen(p)) throw new Error('Фінал недоступний');
      if (c.i % 3 === 2) completeFinale(p, c.n % 8 < 5 ? 'перемога' : 'поразка', c.n % 20);
      else campaignBattle(p, 'джерело', c.i % 2 === 1);
    },
    heart: () => (c.i % 3 === 2 ? completeHeart(p, c.n % 3 === 0 ? 'перемога' : 'поразка') : campaignBattle(p, 'серце', c.i % 2 === 1)),
    arm: () => {
      const ids = ['medkit', 'armor', 'shotgun', 'mg', 'grenade', 'launcher', 'jet', 'weapon-mods', 'jammer'] as const; // п29.9: і глушник
      for (const id of ids.filter((x) => !research.completed.includes(x))) {
        research.completed.push(id);
        research.log.push({ type: 'points', day: geoDay(geo), amount: PROJECT_CATALOG[id].points });
      }
    },
    unlock: () => {
      for (const d of KEY_PROJECTS) {
        research.completed.push(d.id);
        research.log.push({ type: 'points', day: geoDay(geo), amount: d.points }, { type: 'trophies', gained: { ...d.trophies } });
      }
    },
    // п18.4: наступний ключовий протокол ланцюжка (гравець обирає його в панелі «Дослідження»)
    key: () => startProject(econ, research, (KEY_PROJECTS.find((d) => !started.includes(d.id)) ?? KEY_PROJECTS[0]).id, preset),
    // п18.2 (аудит PR #513): трофеї з випадкових місій рідко доходять до ключових протоколів —
    // команда нараховує їх тим самим awardTrophies, як за виграний бій з 1–4 ворогами кожного типу
    loot: () =>
      void awardTrophies(
        research,
        {
          units: ENEMY_ORDER.flatMap((k) =>
            Array.from({ length: 1 + ((c.n + c.i) % 4) }, (_, j) => ({ ...makeEnemy(k, k + j, j, { x: 0, y: 0 }), alive: false }))
          ),
        },
        'перемога'
      ),
    story: () => storyCmd(p, c),
    // п30.4 (ADR-0249): інцидент n — старт з нагородою i % 3 (як кнопка «Операцій»: пара — другий пропущено), підсумок без
    // бою за n % 3 (перемога — премія лише з «премією», як finish у src/ui/battle.ts); інцидентів немає — відмова
    incident: () => {
      const list = p.campaign.incidents.list;
      if (list.length === 0) throw new Error('інцидентів немає');
      const inc = list[c.n % list.length];
      const reward = INCIDENT_REWARDS[c.i % INCIDENT_REWARDS.length];
      const outcome = (['перемога', 'поразка', 'евакуйовано'] as const)[c.n % 3];
      startIncident(p.campaign.incidents, geo.log, inc.id, geo.minute);
      completeIncident(p.campaign.incidents, geo.log, inc.id, outcome, geo.minute, reward);
      if (outcome === 'перемога' && rewardPremium(reward)) creditIncidentBonus(econ, preset);
    },
  };
  commands[c.t]();
  return p;
}

// п27.2 (ADR-0221): «Далі» на картці без вибору, на картці з вибором — варіант i % (кількість варіантів; п30.3 —
// доктрина три, покровитель до чотирьох) (і недоступний — відмова); раз з чотирьох — навпаки (відмови: «Далі» на
// виборі, вибір без вибору чи на порожній черзі)
function storyCmd(p: Party, c: Cmd): void {
  const options = storyChoices(p.story);
  if ((options !== null) === (c.n % 4 !== 3)) chooseStory(p, p.story, c.i % (options?.length ?? 2));
  else dismissStory(p.story);
}

// Що в стані партії порушено (порожній список — усе гаразд).
function broken(p: Party): string[] {
  const { geo, econ, roster, research, workshop, campaign } = p;
  const bad: string[] = [];
  const must = (ok: boolean, what: string): void => void (ok || bad.push(what));
  const inWorld = (c: Vec2): boolean => c.x >= 0 && c.y >= 0 && c.x < WORLD_W && c.y < WORLD_H;
  const day = geoDay(geo);

  // п30.4 (ADR-0249): інциденти — не більше двох; пара — взаємна, у різних районах, з тим самим вікном
  const incs = campaign.incidents.list;
  must(incs.length <= INCIDENT_MAX_ACTIVE, 'інциденти: понад ліміт');
  must(
    incs.every((i) => {
      if (i.pair === undefined) return true;
      const mate = incs.find((o) => o.id === i.pair);
      return mate !== undefined && mate.pair === i.id && mate.region !== i.region && mate.expiresAt === i.expiresAt;
    }),
    'інциденти: пара без партнера'
  );

  // п27.2 (ADR-0221): сюжетні картки — кожна раз за партію, черга — з показаних, курсор у межах журналу;
  // вибір — лише на картках з вибором, і не більше одного на картку
  const st = p.story;
  must(new Set(st.seen).size === st.seen.length && st.seen[0] === 'start', 'сюжет: показані з повтором чи без старту');
  must(st.queue.every((e) => st.seen.includes(e.card)) && new Set(st.queue.map((e) => e.card)).size === st.queue.length, 'сюжет: черга');
  must(st.cursor <= geo.log.length, 'сюжет: курсор за журналом');
  const picked = geo.log.flatMap((e) => (e.type === 'story_choice' ? [e.card] : []));
  must(
    new Set(picked).size === picked.length &&
      picked.every((id) => st.seen.includes(id) && (storyCard(id).choice !== undefined || isLastingChoice(storyCard(id)))),
    'сюжет: вибір двічі чи на картці без вибору'
  );
  // аудит PR #590: вибір групи (інциденти районів) — раз за партію, у журналі й у черзі разом
  const grouped = [...picked, ...st.queue.filter((e) => e.choice).map((e) => e.card)].filter((id) => storyCard(id).choiceGroup);
  must(grouped.length <= 1, 'сюжет: вибір групи двічі');
  // п30.2 (ADR-0247): союзники — з кожної розвилки один, голова району — не більше одного, і кожен — з вибору в журналі
  const allies = p.campaign.allies ?? [];
  const regionAllies = REGION_IDS.filter((id) => p.campaign.regions[id].ally);
  const chosen = geo.log.flatMap((e) => (e.type === 'story_choice' && e.ally !== undefined ? [e.ally] : []));
  must(
    new Set(allies).size === allies.length &&
      !(allies.includes('curator') && allies.includes('technomancer')) &&
      !(allies.includes('rift') && allies.includes('squad')) &&
      regionAllies.length <= 1 &&
      [...allies, ...regionAllies].every((a) => chosen.includes(a)) &&
      chosen.length === allies.length + regionAllies.length,
    'союзники: дві з розвилки чи без вибору'
  );
  // п30.3 (ADR-0248): доктрина й покровитель — не більше одного і лише з вибору в журналі
  const doctrines = geo.log.flatMap((e) => (e.type === 'story_choice' && e.doctrine !== undefined ? [e.doctrine] : []));
  const patrons = REGION_IDS.filter((id) => p.campaign.regions[id].patron);
  const patronPicks = geo.log.flatMap((e) => (e.type === 'story_choice' && e.patron !== undefined ? [e.patron] : []));
  must(
    doctrines.length <= 1 &&
      doctrines[0] === p.campaign.doctrine &&
      patrons.length <= 1 &&
      patronPicks.length === patrons.length &&
      patrons.every((id) => patronPicks.includes(id)),
    'доктрина чи покровитель: двічі чи без вибору'
  );

  // Геосцена: зонди в межах світу й ліміту, журнал іде за часом.
  must(
    geo.probes.filter((u) => u.status !== 'збитий').length <= geo.maxProbes &&
      new Set(geo.probes.map((u) => u.id)).size === geo.probes.length,
    'зонди: ліміт або повтор id'
  );
  for (const u of geo.probes) must(inWorld(u.pos) && inWorld(u.target) && u.landedTicksLeft >= 0, 'зонд ' + u.id + ' поза світом');
  const cleared = new Set(geo.log.map((e) => (e.type === 'mission_won' ? e.probeId : '')));
  must(!geo.probes.some((u) => cleared.has(u.id)), 'зонд лишився після виграної місії');
  must(
    geo.log.every((e, i) => i === 0 || geo.log[i - 1].minute <= e.minute),
    'журнал геосцени не за часом'
  );

  // Гроші: баланс дорівнює стартовій сумі плюс усе, що записано в журналі економіки.
  const ledger = econ.log.reduce((sum, e) => sum + (e.type === 'spend' ? -e.amount : e.amount), createEconomy(campaign.preset).money);
  must(econ.money === ledger && econ.money >= 0 && Number.isInteger(econ.money), 'кредити ' + econ.money + ', за журналом ' + ledger);
  must(econ.lastAllowanceDay === day - 1 && research.lastSalaryDay === day - 1, 'дотація або зарплата не за добу ' + day);

  // Ростер: поранений — лише в лікарні; характеристики — база плюс те, що надягнуто.
  const ids = new Set(roster.soldiers.map((s) => s.id));
  must(ids.size === roster.soldiers.length, 'повтор id оперативника');
  for (const s of roster.soldiers) {
    const eq = workshop.equipped[s.id];
    must(s.alive && s.hp > 0 && s.hp <= s.maxHp, s.id + ': hp ' + s.hp + '/' + s.maxHp);
    must(s.hp === s.maxHp || roster.hospital[s.id] !== undefined, s.id + ': поранений поза лікарнею');
    // п16.2 (ADR-0147): кар'єра є в кожного; досвід — місії й зараховані вбивства;
    // прирости звання — поверх бази й екіпірування.
    const career = roster.careers[s.id];
    must(career !== undefined, s.id + ": без кар'єри");
    if (career === undefined) continue;
    must(
      career.killsCounted === s.kills && career.xp === career.missions * MISSION_XP + career.killsCounted * KILL_XP,
      s.id + ': досвід ' + career.xp + ' не з місій і вбивств'
    );
    const rank = rankOf(career.xp);
    // п16.3 (ADR-0147 п. 12): роль — лише зі звання «Боєць»; після місії ніхто не чекає ролі
    must(career.role === null || rank >= ROLE_RANK, s.id + ': роль у рекрута');
    must(!awaitingRole(career), s.id + ': чекає ролі після місії');
    // п22.2 (ADR-0183): після місії ніхто не чекає гілки; прирости гілок — поверх звань
    must(awaitingBranch(career) === null, s.id + ': чекає гілки після місії');
    const vet = career.branches?.veteran;
    // п29.9 (ADR-0243): броня двох видів — легка +AP і +HP, важка — броня поверх «Панцира» і −AP; одна на бійця
    must(!(eq?.armor && eq?.light), s.id + ': дві броні');
    const apArmor = eq?.light ? LIGHT_ARMOR_AP_BONUS : eq?.armor ? -HEAVY_ARMOR_AP_PENALTY : 0;
    must(s.maxAp === 10 + (vet === 'tactician' ? TACTICIAN_AP_BONUS : 0) + apArmor, s.id + ': AP не за гілкою і бронею');
    const armor = (career.branches?.sergeant === 'plating' ? PLATING_ARMOR : 0) + (eq?.armor ? HEAVY_ARMOR : 0);
    must(s.armor === (armor > 0 ? armor : undefined), s.id + ': броня не за гілкою і екіпіруванням');
    const maxHp =
      Math.round(10 * DIFFICULTY_MULTIPLIERS[campaign.preset].hpBonusMultiplier) +
      (eq?.light ? LIGHT_ARMOR_HP_BONUS : 0) +
      rank * RANK_HP_BONUS +
      (vet === 'hardened' ? HARDENED_HP_BONUS : 0);
    const accuracy = 0.6 + (eq?.optics ? OPTICS_ACCURACY_BONUS : 0) + rank * RANK_ACCURACY_BONUS;
    // п20.4 (ADR-0168): зброя ростеру — об'єкт каталогу за слотом екіпірування (без слоту — «Гарт»)
    // п29.8: з модулем — зброя каталогу з його бонусом (`weaponWith`)
    must(JSON.stringify(s.weapon) === JSON.stringify(weaponWith(eq?.weapon ?? 'rifle', eq?.mod)), s.id + ': зброя ' + s.weapon.name);
    must(
      s.maxHp === maxHp && Math.abs(s.firingAccuracy - accuracy) < 1e-9,
      s.id + ': характеристики не відповідають екіпіруванню і званню'
    );
  }
  must(Object.keys(roster.careers).length === ids.size, "кар'єра без оперативника");
  must(
    Object.entries(roster.hospital).every(([id, left]) => ids.has(id) && left >= 1),
    'лікарня: чужий запис або нуль тіків'
  );

  // Наука: слоти, передумови, і жодна наукова точка не зникає й не береться нізвідки.
  const started = [...research.active.map((a) => a.id), ...research.completed];
  must(research.active.length <= research.slots && new Set(started).size === started.length, 'протоколи: слоти або повтор');
  // п22.5 (ADR-0187): +1 протоколом «Розширення», +1 модулем «Стенд техномантів»
  must(
    research.slots === 2 + (research.completed.includes('lab-extension') ? 1 : 0) + (p.base.places[LAB_PLACE]!.level - 1),
    'слоти лабораторії: ' + research.slots
  );
  // п22.5: рівень техноманта — з протоколів, завершених у штаті (не більше завершених загалом)
  must(
    research.scientists.every((sc) => sc.done >= 0 && sc.done <= research.completed.length && scientistLevel(sc) <= 3),
    'техномант: протоколів у штаті більше, ніж завершено'
  );
  // п25.2 (ADR-0208): план бази — «Лабораторія» і «Кузня» на своїх місцях, рівні в межах, будівництво одне й узгоджене
  must(
    p.base.places.length === BASE_PLACES &&
      p.base.places[LAB_PLACE]?.kind === 'lab' &&
      p.base.places[FORGE_PLACE]?.kind === 'forge' &&
      p.base.places.every(
        (r, i) => r === null || ((i <= FORGE_PLACE || BUILD_KINDS.includes(r.kind)) && r.level >= 1 && r.level <= roomMaxLevel(r.kind))
      ),
    'план бази: місця'
  );
  const b = p.base.build;
  must(
    b === null ||
      (b.ticksLeft >= 1 &&
        b.ticksLeft <= BUILD_TICKS &&
        (p.base.places[b.place] === null
          ? b.level === 1
          : p.base.places[b.place]!.kind === b.kind && b.level === p.base.places[b.place]!.level + 1)),
    'план бази: будівництво'
  );
  for (const id of started) {
    const before = PROJECT_CATALOG[id].prerequisite;
    must(before === undefined || research.completed.includes(before), 'протокол ' + id + ' без передумови');
  }
  must(
    research.active.every((a) => a.invested >= 0 && a.invested < PROJECT_CATALOG[a.id].points),
    'активний протокол уже заповнено'
  );
  must(research.pool === 0 || research.active.length === 0, 'потік лежить без діла при активному протоколі');
  const earned = research.log.reduce((sum, e) => sum + (e.type === 'points' ? e.amount : 0), 0);
  const placed =
    research.pool +
    research.active.reduce((sum, a) => sum + a.invested, 0) +
    research.completed.reduce((sum, id) => sum + PROJECT_CATALOG[id].points, 0);
  must(earned === placed, 'наукові точки: нараховано ' + earned + ', на обліку ' + placed);

  // Цех: кожен виготовлений предмет — на складі, на оперативникові, на перехоплювачі
  // або (лише витратник) втрачений із загиблим; витратники ще й витрачаються в бою.
  for (const id of ALL_ITEMS) {
    // п22.5: витратники казана — події brewed з числом порцій
    const made =
      workshop.log.filter((e) => e.type === 'produced' && e.id === id).length +
      workshop.log.reduce((sum, e) => sum + (e.type === 'brewed' && e.id === id ? e.count : 0), 0);
    const slot = slotOf(id);
    // п29.8: зброя з модулем на складі (`modded`) — і для зброї, і для модуля
    const modded = Object.entries(workshop.modded ?? {}).reduce(
      (sum, [w, per]) => sum + Object.entries(per).reduce((k, [m, n]) => k + (w === id || m === id ? (n ?? 0) : 0), 0),
      0
    );
    const worn =
      modded +
      (id === 'gun-module'
        ? p.intercept.fighters.filter((f) => f.gunModule).length
        : id === 'armor-plates'
          ? p.intercept.fighters.filter((f) => f.armorPlates).length
          : isWeaponMod(id)
            ? Object.values(workshop.equipped).filter((eq) => eq.mod === id).length
            : isForgeWeapon(id) // п20.4: зброя — свій слот; із загиблим повертається на склад
              ? Object.values(workshop.equipped).filter((eq) => eq.weapon === id).length
              : Object.values(workshop.equipped).filter((eq) => eq[slot]).length);
    const lost = workshop.log.filter((e) => e.type === 'equipment_lost' && e.items.includes(slot)).length;
    // п18.4: програний штурм бази забирає половину складу — подія store_lost
    // п29.8 (аудит PR #617): і половина зброї з модулем — для зброї й для модуля
    const raided = workshop.log.reduce(
      (sum, e) =>
        sum +
        (e.type === 'store_lost'
          ? (e.lost[id] ?? 0) +
            Object.entries(e.modded ?? {}).reduce(
              (k, [w, per]) => k + Object.entries(per).reduce((q, [m, n]) => q + (w === id || m === id ? (n ?? 0) : 0), 0),
              0
            )
          : 0),
      0
    );
    const kept = workshop.store[id] + worn + lost + raided;
    const usedUp = ['medkit', 'grenade', 'breach-charge', 'stim', 'shield', 'smoke', 'jammer', 'skylark', 'mole'].includes(id); // п29.9: шашка, глушник
    must(workshop.store[id] >= 0 && (usedUp ? kept <= made : kept === made), id + ': виготовлено ' + made + ', на обліку ' + kept);
  }
  // Т.28 (ADR-0091): броня й око із загиблим не гинуть — у подіях втрати лише витратники.
  must(
    workshop.log.every(
      (e) =>
        e.type !== 'equipment_lost' ||
        e.items.every((k) => ['medkit', 'grenade', 'charge', 'stim', 'shield', 'smoke', 'jammer', 'skylark', 'mole'].includes(k))
    ),
    'броня чи око загинули разом з оперативником'
  );
  must(
    workshop.queue.every((o) => o.ticksLeft >= 1),
    'замовлення цеху з нулем тіків'
  );
  must(
    Object.entries(workshop.equipped).every(
      ([id, eq]) =>
        ids.has(id) &&
        (eq.armor ||
          eq.light ||
          eq.optics ||
          eq.medkit ||
          eq.grenade ||
          eq.charge ||
          eq.stim ||
          eq.shield ||
          eq.smoke ||
          eq.jammer ||
          eq.skylark ||
          eq.mole ||
          eq.weapon !== undefined)
    ),
    'екіпірування без власника або порожнє'
  );

  // п18.2 (ADR-0153 п. 9–11): трофеї — нараховане за перемоги мінус списане стартами
  // протоколів і замовленнями цеху; не менше нуля.
  for (const k of TROPHY_KINDS) {
    const have = research.trophies[k] ?? 0; // п75.2: лічильник нового типу — лише за наявності
    const gained = research.log.reduce((sum, e) => sum + (e.type === 'trophies' ? (e.gained[k] ?? 0) : 0), 0);
    const spentP = started.reduce((sum, id) => sum + (PROJECT_CATALOG[id].trophies?.[k] ?? 0), 0);
    const spentW = workshop.log.reduce(
      (sum, e) => sum + (e.type === 'order' || e.type === 'brew' ? (WORKSHOP_CATALOG[e.id].trophies?.[k] ?? 0) : 0),
      0
    );
    must(have >= 0 && have === gained - spentP - spentW, 'трофеї ' + k + ': ' + have);
  }

  // п19.3: перехоплювачі — 1..3 разом із замовленими, id за зростанням, у бою — не більше одного,
  // на один зонд — один; на базі й у ремонті — в клітинці ангара свого регіону.
  const fs = p.intercept.fighters;
  must(
    fs.length >= 1 && interceptorCount(workshop, p.intercept) <= MAX_FIGHTERS && fs.every((x, i) => i === 0 || x.id > fs[i - 1].id),
    'перехоплювачі: ' + fs.map((x) => x.id).join(',')
  );
  const battling = fs.filter((x) => x.status === 'бій');
  const chased = fs.filter((x) => x.targetId !== null).map((x) => x.targetId);
  must(battling.length <= 1 && new Set(chased).size === chased.length, 'перехоплювачі: бій або ціль удвох');
  must(
    workshop.log.filter((e) => e.type === 'interceptor_produced').length === fs.length - 1,
    'перехоплювачі: виготовлено ' + workshop.log.filter((e) => e.type === 'interceptor_produced').length
  );
  for (const x of fs) {
    const home = hangarPos(x.region, geo);
    if (x.status === 'на базі' || x.status === 'ремонт')
      must(
        (x.pos.x === home.x && x.pos.y === home.y) || (x.id === 1 && x.pos.x === 0 && x.pos.y === 0),
        'перехоплювач ' + x.id + ' не в ангарі'
      );
  }
  // Перехоплювач: статус, ціль і ремонт узгоджені.
  const f = battling[0] ?? fs[0];
  for (const x of fs) {
    must(x.hp >= 0 && x.hp <= fighterMaxHp(x) && inWorld(x.pos), 'перехоплювач: hp ' + x.hp); // п59.2: з бронеплитами — 6
    const inAir = x.status === 'погоня' || x.status === 'бій';
    must(inAir === (x.targetId !== null), 'перехоплювач ' + x.id + ': ' + x.status);
    const left = x.repairTicksLeft;
    must(x.status === 'ремонт' ? left !== undefined && left >= 1 && left <= FIGHTER_REPAIR_TICKS : left === undefined, 'ремонт: ' + left);
  }
  must((battling.length === 1) === (p.intercept.activeProbeId !== null), 'перехоплювач у бою і активний зонд');
  for (const u of geo.probes)
    must((u.status === 'збитий') === (p.intercept.probeHp[u.id] === 0), 'зонд ' + u.id + ': статус і HP у повітрі');
  // Т.16: бій іде там, де зустрілись, — перехоплювач у клітинці зонда, зонд у повітрі.
  const target = geo.probes.find((u) => u.id === p.intercept.activeProbeId);
  must(
    f.status !== 'бій' || (target !== undefined && target.status === 'летить' && target.pos.x === f.pos.x && target.pos.y === f.pos.y),
    'повітряний бій: зонд ' +
      (target ? target.status + ' у ' + target.pos.x + ',' + target.pos.y : 'зник') +
      ', перехоплювач у ' +
      f.pos.x +
      ',' +
      f.pos.y
  );

  // п18.4 (ADR-0156): штурм відбувся одразу (жодного очікування між командами), порогів не більше трьох
  // і в порядку 60 / 75 / 90; турель — поза ростером; пауза брами — не довше доби; перемога — лише
  // з подією фіналу після «Ключа брами».
  const assaults = geo.log.filter((e) => e.type === 'base_assault').map((e) => (e as { threshold: number }).threshold);
  must(
    campaign.assaultPending !== true &&
      (campaign.assaults ?? 0) === assaults.length &&
      assaults.every((t, i) => t === ASSAULT_THRESHOLDS[i]) &&
      geo.log.filter((e) => e.type === 'assault_won' || e.type === 'assault_lost').length === assaults.length,
    'штурми: ' + JSON.stringify(assaults) + ', очікує ' + campaign.assaultPending
  );
  must(!roster.soldiers.some((s) => /^t\d+$/.test(s.id)), 'турель у ростері');
  const gateLost = geo.log.filter((e) => e.type === 'gate_lost').at(-1);
  must((campaign.gateReadyAt ?? 0) === (gateLost ? gateLost.minute + GATE_RETRY_MINUTES : 0), 'пауза брами — не доба після gate_lost');
  // Т.299 (281 в): у другій меті статус «перемога» — лише з перемогою над «Серцем» (campaign_victory2)
  const sec = campaign.second;
  must(
    // п30.7: у третій меті «перемога» — лише з перемогою фіналу (п30.8, campaign_victory3)
    (campaign.status === 'перемога') ===
      geo.log.some((e) => e.type === (campaign.third ? 'campaign_victory3' : sec ? 'campaign_victory2' : 'campaign_victory')) &&
      (campaign.status !== 'перемога' || (gateKeyDone(p) && campaign.victoryDay !== null)),
    'перемога без фіналу'
  );
  // Т.299 (281 в, ADR-0223): друга мета ⇔ одна подія second_goal після перемоги над Брамою; закриті печаті — рівно райони
  // подій rift_sealed; повтор печаті — лише незакритої, програної: остання seal_lost + доба; «Серце» відкрите ⇔ закрито всі
  // чотири ⇔ одна подія heart_open, повтор — остання heart_lost + доба (без неї — хвилина heart_open); перемога над
  // «Серцем» ⇔ campaign_victory2 ⇔ доба й рахунок другої мети; стан проходить перевірку сейву (validSecond).
  const seconds = geo.log.filter((e) => e.type === 'second_goal').length;
  const won1 = geo.log.findIndex((e) => e.type === 'campaign_victory');
  must(
    seconds === (sec ? 1 : 0) && (!sec || (won1 >= 0 && won1 < geo.log.findIndex((e) => e.type === 'second_goal'))),
    'друга мета: подій second_goal ' + seconds + ', стан ' + (sec ? 'є' : 'немає')
  );
  if (sec) {
    const sealedLog = geo.log.flatMap((e) => (e.type === 'rift_sealed' ? [e.region] : []));
    must(
      new Set(sec.sealed).size === sec.sealed.length && JSON.stringify(sealedLog) === JSON.stringify(sec.sealed),
      'печаті: ' + JSON.stringify(sec.sealed) + ', у журналі ' + JSON.stringify(sealedLog)
    );
    for (const id of REGION_IDS) {
      const lost = geo.log.filter((e) => e.type === 'seal_lost' && e.region === id).at(-1);
      const want = lost && !sec.sealed.includes(id) ? lost.minute + SEAL_RETRY_MINUTES : undefined;
      must(sec.sealReadyAt?.[id] === want, 'повтор печаті ' + id + ': ' + sec.sealReadyAt?.[id] + ', очікувано ' + want);
    }
    must(sec.sealReadyAt === undefined || Object.keys(sec.sealReadyAt).length > 0, 'порожній перелік повторів печаток');
    const opened = geo.log.filter((e) => e.type === 'heart_open');
    const allSealed = REGION_IDS.every((id) => sec.sealed.includes(id));
    const heartLost = geo.log.filter((e) => e.type === 'heart_lost').at(-1);
    const heartAt = opened.length === 0 ? undefined : heartLost ? heartLost.minute + SEAL_RETRY_MINUTES : opened[0].minute;
    must(
      opened.length <= 1 && (opened.length === 1) === (sec.heartReadyAt !== undefined) && sec.heartReadyAt === heartAt,
      '«Серце»: повтор ' + sec.heartReadyAt + ', очікувано ' + heartAt + ', heart_open ' + opened.length
    );
    // відкривається тим самим тіком кампанії, що бачить усі печаті закритими (між командами — ще ні, якщо статус не «триває»)
    must(!(opened.length === 1) || allSealed, '«Серце» відкрите без усіх печаток');
    // і навпаки: закрито всі чотири, кампанія триває і тік після останньої печаті минув — «Серце» відкрите (аудит PR #621, С2)
    const lastSeal = geo.log.filter((e) => e.type === 'rift_sealed').at(-1);
    must(
      !(allSealed && campaign.status === 'триває' && lastSeal !== undefined && geo.minute > lastSeal.minute) || opened.length === 1,
      '«Серце» не відкрилось після всіх печаток'
    );
    const won2 = geo.log.filter((e) => e.type === 'campaign_victory2').length;
    must(
      won2 <= 1 && (won2 === 1) === (sec.victoryDay !== null) && (won2 === 1) === (sec.score !== null),
      'перемога над «Серцем»: подій ' + won2 + ', доба ' + sec.victoryDay
    );
    const secStatus = campaign.third ? 'перемога' : campaign.status; // п30.7: у третій меті «Серце» переможене
    must(validSecond(JSON.parse(JSON.stringify(sec)), secStatus), 'стан другої мети не проходить перевірку сейву');
  }
  // п30.7 (ADR-0252): третя мета ⇔ одна подія third_goal після перемоги над «Серцем»; виграні вилазки — рівно події
  // sortie_won (не більше SORTIES); повтор — лише після програної: остання з sortie_won / sortie_lost — програна + доба;
  // стан проходить перевірку сейву (validThird).
  const third = campaign.third;
  const thirds = geo.log.filter((e) => e.type === 'third_goal').length;
  const won2At = geo.log.findIndex((e) => e.type === 'campaign_victory2');
  must(
    thirds === (third ? 1 : 0) && (!third || (won2At >= 0 && won2At < geo.log.findIndex((e) => e.type === 'third_goal'))),
    'третя мета: подій third_goal ' + thirds + ', стан ' + (third ? 'є' : 'немає')
  );
  if (third) {
    const wins = geo.log.filter((e) => e.type === 'sortie_won').length;
    const last = geo.log.filter((e) => e.type === 'sortie_won' || e.type === 'sortie_lost').at(-1);
    const want = last?.type === 'sortie_lost' ? last.minute + SORTIE_RETRY_MINUTES : undefined;
    must(
      third.sorties === wins && wins <= SORTIES && third.sortieReadyAt === want,
      'вилазки: ' + third.sorties + ' (подій ' + wins + '), повтор ' + third.sortieReadyAt + ', очікувано ' + want
    );
    must(validThird(JSON.parse(JSON.stringify(third)), campaign), 'стан третьої мети не проходить перевірку сейву');
    // п30.8 (ADR-0253): фінал — лише після всіх вилазок; повтор — остання finale_lost + доба, поки третьої перемоги немає;
    // третя перемога ⇔ одна campaign_victory3 ⇔ доба й рахунок
    const finLost = geo.log.filter((e) => e.type === 'finale_lost');
    const won3 = geo.log.filter((e) => e.type === 'campaign_victory3').length;
    const finAt = won3 === 0 && finLost.length > 0 ? (finLost.at(-1) as { minute: number }).minute + SORTIE_RETRY_MINUTES : undefined;
    must(
      (finLost.length + won3 === 0 || third.sorties === SORTIES) &&
        won3 <= 1 &&
        (won3 === 1) === (third.score !== undefined) &&
        (won3 === 1) === (third.victoryDay !== undefined) &&
        third.finaleReadyAt === finAt,
      'фінал: програно ' + finLost.length + ', перемог ' + won3 + ', повтор ' + third.finaleReadyAt + ', очікувано ' + finAt
    );
  }

  // п18.3 (ADR-0153 п. 13, 15): перемоги до фінальної місії (п18.4) немає; загроза — ціле 0–100 і
  // дорівнює повтору threatDelta по врахованих подіях журналу (межі 0 і 100, зупинка на 100);
  // поразка — рівно на 100; рахунок і доба поразки — лише з кінцем партії.
  let replay = 0;
  // Т.299 (281 в, ADR-0223): події від курсора загрози на мить перемоги над Брамою до «Грати далі» (кампанія заморожена)
  // загрози не змінюють — і ті, що стали між останнім тіком і перемогою (аудит PR #621, С1)
  // п30.2 (ADR-0247, рішення власника «Виправити»): хвіст першої мети — від курсора на мить перемоги до 'campaign_victory' —
  // дораховується на вході в другу мету з межею THREAT_MAX − 1; заморожено лише після перемоги. Голос Розриву — доба +1
  // після вибору союзника (подія 'story_choice' з ally 'rift').
  const tailFrom = campaign.second ? (frozenAt.get(geo.log) ?? -1) : -1; // без курсора — хвоста немає (межа не діє)
  const frozenFrom = campaign.second ? geo.log.findIndex((e) => e.type === 'campaign_victory') : -1;
  const frozenTo = campaign.second ? geo.log.findIndex((e) => e.type === 'second_goal') : -1;
  // припущення (аудит PR #623): подія 'day' з'являється лише в tick() разом із campaignTick того ж тіку, тож на мить
  // вибору союзника всі доби журналу вже враховано — «після події вибору» рівносильне «союзник є в мить обробки» ядра
  const riftAt = geo.log.findIndex((e) => e.type === 'story_choice' && e.ally === 'rift');
  const delta = (i: number): number =>
    riftAt >= 0 && i > riftAt && geo.log[i].type === 'day' && replay >= ALLY_PACT_FLOOR ? ALLY_THREAT_PER_DAY : threatDelta(geo.log, i);
  // п30.7 (ADR-0252, рішення власника «Дораховувати»): так само хвіст другої мети до 'campaign_victory2' і заморожені
  // події від перемоги над «Серцем» до third_goal
  const tail3From = campaign.third ? (frozenAt3.get(geo.log) ?? -1) : -1;
  const frozen3From = campaign.third ? geo.log.findIndex((e) => e.type === 'campaign_victory2') : -1;
  const frozen3To = campaign.third ? geo.log.findIndex((e) => e.type === 'third_goal') : -1;
  for (let i = 0; i < campaign.threatCursor && replay < THREAT_MAX; i++) {
    if (i >= frozenFrom && i <= frozenTo) continue;
    if (i >= frozen3From && i <= frozen3To) continue;
    const top =
      (tailFrom >= 0 && i >= tailFrom && i < frozenFrom) || (tail3From >= 0 && i >= tail3From && i < frozen3From)
        ? THREAT_MAX - 1
        : THREAT_MAX;
    replay = Math.max(0, Math.min(top, replay + delta(i)));
  }
  must(
    Number.isInteger(campaign.threat) &&
      campaign.threat === replay &&
      campaign.threatCursor <= geo.log.length &&
      (campaign.status === 'поразка') === (campaign.threat === THREAT_MAX) &&
      (campaign.score !== null) === (campaign.status !== 'триває' || campaign.second !== undefined) && // Т.299: рахунок Брами лишається
      (campaign.defeatDay !== null) === (campaign.status === 'поразка') &&
      (campaign.defeatDay === null || campaign.defeatDay <= day),
    'кампанія на добу ' + day + ': загроза ' + campaign.threat + ' (повтор ' + replay + '), ' + campaign.status
  );

  // п19.2 (ADR-0159 п. 11): довіра регіону — ціле 0–100, дорівнює 100 + Σ змін 'region_trust' у журналі;
  // «вийшов» ⇔ довіра 0 ⇔ рівно одна подія 'region_out'; курсор довіри — у межах журналу.
  for (const id of REGION_IDS) {
    const r = campaign.regions[id];
    let t = TRUST_MAX;
    for (const e of geo.log) if (e.type === 'region_trust' && e.region === id) t += e.delta;
    // Т.299 (281 в, ADR-0223): закрита печать повертає район, що вийшов (region_trust з причиною rift_sealed)
    const back = geo.log.filter((e) => e.type === 'region_trust' && e.region === id && e.reason === 'rift_sealed').length;
    const outs = geo.log.filter((e) => e.type === 'region_out' && e.region === id).length - back;
    must(
      Number.isInteger(r.trust) &&
        r.trust >= 0 &&
        r.trust <= TRUST_MAX &&
        r.trust === t &&
        r.out === (r.trust === 0) &&
        outs === (r.out ? 1 : 0),
      'регіон ' + id + ': довіра ' + r.trust + ' (повтор ' + t + '), вийшов ' + r.out + ', подій виходу ' + outs
    );
  }
  must(campaign.trustCursor <= geo.log.length, 'курсор довіри поза журналом');
  return bad;
}

function play(seed: number, preset: DifficultyPreset, cmds: Cmd[], check: boolean): Party {
  let p = createParty(seed, preset);
  let score: string | undefined;
  let score2: string | undefined; // аудит PR #629
  let score3: string | undefined;
  for (const c of cmds) {
    const before = check ? serializeParty(p) : '';
    try {
      p = apply(p, c);
    } catch (e) {
      if ((e as Error).constructor !== Error && !(e instanceof RuleError)) throw e; // TypeError тощо — дефект, а не відмова (RuleError — відмова, п55.4в)
      if (check) expect(serializeParty(p), 'відмова змінила партію: ' + c.t).toBe(before);
    }
    if (!check) continue;
    expect(broken(p), 'після команди ' + JSON.stringify(c)).toEqual([]);
    if (p.campaign.score !== null)
      expect(JSON.stringify(p.campaign.score), 'рахунок перемоги змінився').toBe((score ??= JSON.stringify(p.campaign.score)));
    // аудит PR #629: рахунки другої й третьої перемог після перемоги теж не змінюються
    const s2 = p.campaign.second?.score;
    if (s2) expect(JSON.stringify(s2), 'рахунок другої перемоги змінився').toBe((score2 ??= JSON.stringify(s2)));
    const s3 = p.campaign.third?.score;
    if (s3) expect(JSON.stringify(s3), 'рахунок третьої перемоги змінився').toBe((score3 ??= JSON.stringify(s3)));
  }
  return p;
}

const partyArb = fc
  .tuple(
    fc.nat(),
    fc.constantFrom<DifficultyPreset>('легкий', 'норма', 'складний'),
    fc.nat(OPENING_CHARGE.length),
    fc.nat(7),
    fc.array(cmdArb, { maxLength: 80, size: 'max' })
  )
  .map(([seed, preset, length, protocol, cmds]): [number, DifficultyPreset, Cmd[]] => {
    if (protocol === 6) return [seed, preset, [...OPENING_ARMS, ...cmds]];
    if (protocol === 7) {
      const heart = length % 8 === 1 ? [...SEALS_ALL, ...HEART_WON, ...FINALE] : [...SEALS_ALL, ...HEART_WON]; // п30.8
      const tail = length % 2 === 0 ? SEALS_FIGHT : length % 4 === 1 ? heart : SEALS_ALL;
      return [seed, preset, [...OPENING_SECOND, ...tail, ...cmds]]; // Т.299 (281 в)
    }
    const opening = (protocol === 5 ? OPENING_GATE : protocol === 4 ? OPENING_CHARGE : OPENING)
      .slice(0, protocol === 5 ? OPENING_GATE.length : length)
      .map((t) => ({ t, n: protocol === 4 ? 3 : 0, i: protocol }));
    return [seed, preset, [...opening, ...cmds]];
  });

// Сто партій на тест: локально ≈ 1,5 с, у CI під покриттям — до 6–7 с на повільному
// раннері, понад типові 5 с vitest (PR #293). Ліміт — із запасом, сід фіксований.
// п29.3 (CI PR #612): привид і заклинач з загрози 30 подовжили партії — під покриттям у CI сейв-лоад перевищив 30 с
const PARTY_TIMEOUT = 90_000;

describe('property: партія під випадковими командами', () => {
  it(
    'жодна послідовність команд не ламає стан партії; відмова нічого не змінює',
    async () => {
      await fc.assert(
        fc.property(partyArb, ([seed, preset, cmds]) => void play(seed, preset, cmds, true)),
        RUN
      );
    },
    PARTY_TIMEOUT
  );

  it(
    'сейв і лоад у будь-який момент не змінюють подальшої партії (ADR-0003/0026)',
    async () => {
      await fc.assert(
        fc.property(partyArb, ([seed, preset, cmds]) => {
          const json = serializeParty(play(seed, preset, cmds, false));
          const straight = cmds.filter((c) => c.t !== 'reload');
          expect(serializeParty(play(seed, preset, straight, false))).toBe(json);
          expect(serializeParty(deserializeParty(json))).toBe(json);
        }),
        RUN
      );
    },
    PARTY_TIMEOUT
  );
});

// #649 (258 (д), 260 (г), 286 (б)): запобіжник покриття — скільки партій генератора доходить до сюжетного вибору,
// до «Грати далі» і до закритої печаті з довірою району ≥ 25; повернення району, що вийшов (286 (б), `r.out`), генератор не досягає — не покрито; без нього генератор міг би перестати їх досягати непомітно
describe('property: покриття генератора партій', () => {
  it(
    'до сюжетного вибору, «Грати далі» й закриття печаті з довірою району ≥ 25 доходить помітна частка партій',
    async () => {
      let choice = 0;
      let second = 0;
      let returned = 0;
      let games = 0;
      await fc.assert(
        fc.property(partyArb, ([seed, preset, cmds]) => {
          const p = play(seed, preset, cmds, false);
          games++;
          if (p.geo.log.some((e) => e.type === 'story_choice')) choice++;
          if (p.geo.log.some((e) => e.type === 'second_goal')) second++;
          if (p.geo.log.some((e) => e.type === 'rift_sealed' && p.campaign.regions[e.region].trust >= SEAL_RETURN_TRUST)) returned++;
        }),
        RUN
      );
      expect(games).toBe(RUN.numRuns);
      expect(choice, 'партій із сюжетним вибором (вимір 8 зі 100)').toBeGreaterThanOrEqual(4);
      expect(second, 'партій із «Грати далі» (вимір 14 зі 100)').toBeGreaterThanOrEqual(7);
      expect(returned, 'партій із закритою печаттю району, довіра ≥ 25 (вимір 12 зі 100)').toBeGreaterThanOrEqual(6);
    },
    PARTY_TIMEOUT
  );
});

// п25.2: усі види приміщень — для команди будівництва (зокрема «Лабораторія» і «Кузня», яких на вільному місці не будують)
const ALL_ROOM_KINDS = Object.keys(ROOMS) as RoomKind[];
