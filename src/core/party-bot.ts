// src/core/party-bot.ts — бот-гравець наскрізного циклу партії (П8.5).
// Оркеструє ПОВНУ партію «Рубіжа» від createParty(seed, preset) до поразки за
// загрозою (п18.3, ADR-0155), перемоги або банкрутства (ADR-0021): тіки геоцени →
// перехоплення НЛО → тактичні місії → найм/лікування/ремонт.
//
// ADR-0002: чисте ядро без DOM/Canvas — лише публічне API наявних модулів
// (ядро НЕ змінюється, критерій П8.5.2). Патерн DemoSteps (ai-bot.ts) —
// покроковий драйвер бою autoBattle; прецедент масової симуляції з метриками —
// simulateInterceptCampaign (intercept-bot.ts).
//
// ADR-0003 (детермінізм): оркестратор НЕ має власного RNG — усі кидки
// лишаються в ін'єктованих RNG наявних станів (геосцена, перехоплення, сід
// місії з missionSeed). Рішення бота залежать лише від стану, тому
// сід + пресет + політика = байт-у-байт той самий лог і результат.
//
// Критерій П8.5.3: усі рантайм-виклики передають пресет партії
// (party.campaign.preset) — economyTick/hireSoldier/creditMissionBonus/
// interceptRound (прецедент шару застосунку main.ts/battle.ts/panels.ts,
// П8.4a). Без цього симуляції ×2 пресети міряли б однакові партії.
//
// П11.8: політика науки (ADR-0058) — вчені, проєкти, цех, екіпірування.
// Патерн ізоляції П11.2/П11.4: усі поля науки в DEFAULT_PARTY_POLICY вимкнені,
// наука нікого не викликає — партії без науки байт-у-байт незмінні
// (критерій П11.8.2). Політика SCIENCE_POLICY — базова для probe-симуляцій
// П11.8 (scripts/sim-p11.8.ts).

import { ALL_FORGE_WEAPONS, WEAPON_MOD_IDS, moduleFits, type ForgeWeaponId, type WeaponModId } from './weapons';
import type { Unit } from './combat';
import { installBotSystems, systemDeficit } from './bot-systems';
import { hangarSensorGain } from './hangar-sensor';
import { TICK_MINUTES, advanceTime, chebyshevWrap, geoDay, missionTargets, type GeoState, type Probe } from './geo';
import { creditIncidentBonus, creditMissionBonus, economyTick, hirePrice } from './economy';
import { completeIncident, rewardPremium, rewardTrophyMult, startIncident, type IncidentReward, type IncidentType } from './incidents';
import { bonusActive, REGION_IDS, totalTrust, TRUST_BONUS_MIN, TRUST_INCIDENT_WON, type RegionId } from './regions';
import {
  applyMissionResult,
  assignBotBranches,
  assignBotRoles,
  deployRoles,
  hireSoldier,
  hospitalTick,
  isBankrupt,
  missionRisksBankruptcy,
  missionSquad,
  readySoldiers,
  careerOf,
} from './squad';
import {
  atBase,
  fighterMaxHp,
  FIGHTER_REPAIR_COST,
  MAX_FIGHTERS,
  fighterInBattle,
  hangarPos,
  hangarSensors,
  interceptRound,
  interceptTick,
  repairTick,
  startIntercept,
  startRepair,
  wingCandidate,
  type Fighter,
} from './intercept';
import { BALANCED_POLICY, type InterceptPolicy } from './intercept-bot';
import { autoBattle, type BotTactics, type EvacPolicy, type HoldMode } from './ai-bot';
import {
  completeMission,
  createIncidentMission,
  createMission,
  createRiteMission,
  createStormMission,
  createRitualMission,
  createSealMission,
  type Mission,
} from './mission';
import { betrayalFinaleOpen, betrayalFinaleTurns, canEnterBetrayal, completeBetrayalFinale, completeRite, enterBetrayal } from './betrayal';
import { completeAssault, completeGate, createAssault, createGateMission, createHeartMission, createLastStand, gateOpen } from './assault';
import { canEnterSiege, completeLastStand, completeStorm, enterSiege, lastStandOpen, siegeActive, siegeEnemies } from './siege';
import { canEnterSecondGoal, completeHeart, completeSeal, enterSecondGoal, heartOpen, sealOpen } from './second-goal';
import {
  canEnterThirdGoal,
  completeFinale,
  completeSortie,
  enterThirdGoal,
  finaleOpen,
  sortieOpen,
  sortieOver,
  sortieTurns,
} from './third-goal';
import { createFinaleMission, createSortieMission } from './beyond';
import {
  DEFAULT_PRESET,
  allowancePct,
  salaryPct,
  trophyMult,
  bonusEnemies,
  forgePrice,
  sciencePrice,
  campaignScore,
  campaignTick,
  type CampaignScore,
  type DifficultyPreset,
} from './campaign';
import { createParty, type Party } from './save';
// П11.8: наука (research.ts) і цех (workshop.ts) — публічне API ядра, ядро не змінюється.
import {
  HIRE_SCIENTIST_PRICE,
  LAB_EXTENSION_PROJECT,
  awardTrophies,
  PROJECT_CATALOG,
  BASE_SQUAD_SIZE,
  MAX_SQUAD_SIZE,
  squadSize,
  fireScientist,
  hireScientist,
  missingTrophies,
  radarRange,
  researchTick,
  startProject,
  type ProjectId,
  type ScientistSpec,
  type TrophyCost,
} from './research';
import {
  BASE_COLS,
  MODULE_IDS,
  baseTick,
  buildModule,
  buildPrice,
  creditGenerators,
  healPct,
  hireCutPct,
  moduleLevel,
  rangeXp,
  modulePrice,
  placeFloor,
  placeNeighbors,
  roomsOf,
  sensorRadar,
  startBuild,
  type BasePlan,
  type ModuleId,
  type RoomKind,
} from './base';
import { TROPHY_KINDS } from './enemies';
import { rankOf, type SoldierRole } from './career';
import { botStoryStep, storyTick, type StoryBotRule } from './story';
import { deployDoctrine } from './doctrine';
import {
  INTERCEPTOR_COST,
  WORKSHOP_CATALOG,
  brewItem,
  canBrew,
  deployConsumables,
  equipItem,
  equipWeapon,
  fitWeaponMod,
  installGunModule,
  installArmorPlates,
  interceptorCount,
  itemUnlocked,
  orderInterceptor,
  orderItem,
  removeLostEquipment,
  settleConsumables,
  stockOf,
  unequipItem,
  workshopTick,
  type BrewItemId,
  type ItemId,
  type LootItemId,
  type SoldierEquipment,
  equipmentOf,
} from './workshop';

export const TICKS_PER_DAY = 1440 / TICK_MINUTES; // 48 тіків на добу геоцени
export const MISSION_SQUAD_SIZE = 3; // повний загін (SQUAD_SPAWN.length, mission.ts)

// Політика бот-гравця партії: детерміновані рішення лише за станом (ADR-0003).
// п20.4 (ADR-0168): предмети, які бот замовляє й видає, — без зброї «Кузні» (зброя бота — п20.6)
export type BotItemId = Exclude<ItemId, ForgeWeaponId | WeaponModId | LootItemId>; // п29.8: модулі — окремо (п37.3, `weaponMods`)

export interface PartyBotPolicy {
  name: string;
  intercept: InterceptPolicy; // політика перехоплень (intercept-bot.ts)
  missions: boolean; // запускати тактичні місії з приземлених/збитих НЛО
  missionSquadSize: number; // боєготових для запуску місії (повний загін)
  hireUpTo: number; // тримати боєготових не менше (найм, ADR-0021)
  hireReserve: number; // мінімальний залишок грошей після найму (резерв на ремонт)
  // П11.8 (ADR-0058): політика науки. Усі поля вимкнені в DEFAULT — партії
  // без науки байт-у-байт незмінні (критерій П11.8.2, патерн ізоляції П11.2).
  scientistsUpTo: number; // тримати штат вчених не менше (0 = не наймати)
  projects: ProjectId[]; // порядок запуску проєктів (пріоритет; порожній = без проєктів)
  workshopOrders: BotItemId[]; // порядок замовлень цеху (виготовляти за дефіцитом складу); п20.4 — без зброї
  equip: boolean; // екіпірувати готові предмети боєготових + гарматний модуль
  fireScientistsWhenDone: boolean; // Т.28: усі протоколи політики завершено — звільнити штат і більше не наймати
  // Т.76 (П15.5, ADR-0075): політика евакуації бота в бою (ai-bot.ts). Немає —
  // бот не евакуює, партії байт-у-байт як до Т.76.
  evac?: EvacPolicy;
  // п18.6 (ADR-0158): трофеї, ще потрібні незапущеним ключовим протоколам політики, не витрачати
  // на предмети цеху («Пробивний заряд» бере трофей гончака). Немає — без резерву.
  reserveTrophies?: boolean;
  // п18.6: фінал «Брама Розриву» — лише коли в загоні стільки бійців зі званням від «Боєць» і вище
  // (missionSquad — ветерани перші). Немає — фінал одразу, щойно брама відкрита і загін повний.
  gateMinRanked?: number;
  // п18.6 (ADR-0158): дозор бота — тримати позицію в дозорі (ai-bot.ts holdStep): 'all' — у кожному бою,
  // 'gate' — лише у фіналі. Немає — бій байт-у-байт як до п18.6.
  hold?: 'all' | 'gate';
  // п19.6 (ADR-0159 п. 17): тримати перехоплювачів (разом із замовленими) не менше — купівля в «Кузні»,
  // коли черга порожня і гроші після оплати не нижчі за резерв найму; ангар — регіон з найнижчою довірою.
  // Немає — без купівлі, партії байт-у-байт як до п19.6.
  interceptorsUpTo?: number;
  // п20.6 (ADR-0170; ADR-0165 EARS 10): дозор з укриттям — у бою, де бот тримає позицію (`hold`), перед
  // дозором перейти в досяжну клітинку з кращим укриттям від видимих ворогів (ai-bot.ts, режим 'cover').
  // Немає — дозор з місця, як до п20.6.
  holdCover?: boolean;
  // п37.2 (ADR-0273, 252 (а)): розвідка «Авто» у бою партії (`autoBattle(…, scout)`: вихід з тупика «розминулись»,
  // патруль «Позиції») — як у «Авто» гравця. Немає — бій без розвідки, як до п37.2.
  scout?: boolean;
  // п37.4 (ADR-0273, 231 (а)): типи інцидентів, у бою яких бот тримає позицію (`holdMode` з `holdCover`) — як «Авто»
  // гравця з «Позицією». Немає — інциденти без дозору, як до п37.4.
  incidentHold?: readonly IncidentType[];
  // п20.6 (ADR-0170; ADR-0165 п. 14): зброя «Кузні» за роллю — снайперові «Голка», штурмовикові «Шквал»,
  // решті «Град» (зброя, чий протокол завершено); виріб — за дефіцитом після предметів workshopOrders,
  // видача — зі складу. Протоколи зброї — у `projects` політики. Немає — без зброї, як до п20.6.
  weapons?: boolean;
  // п22.8 (ADR-0190; ADR-0182 п. 17): склад штату техномантів — спеціалізація кожного наступного найму —
  // перша з переліку, якої в штаті менше, ніж у переліку (понад перелік — «Дослідник»). Немає — усі
  // «Дослідники», як до п22.8.
  scientistSpecs?: readonly ScientistSpec[];
  // п22.8: модулі бази — до рівня (порядок MODULE_IDS), купівля з резервом найму повного загону, як
  // перехоплювач; «Казан алхіміка» — лише з алхіміком у штаті. Немає — без модулів.
  modules?: Partial<Record<ModuleId, number>>;
  // п25.6 (ADR-0212; ADR-0207 п. 19): план бази — замовлення по черзі (`partyBotBaseStep`): замовлення виду й
  // приміщення цього виду зіставляються за рівнем (вищий — першим), приміщення — до рівня `level`; нове — на вільному місці з бонусом сусідства
  // (`botPlace`); одне будівництво за раз, гроші — з резервом найму повного загону, як модулі; «Алхімічна» —
  // лише з алхіміком у штаті. Немає — бот базу не будує (як до п25.6).
  base?: readonly BaseOrder[];
  // п22.8: витратники казана за пріоритетом — варіння за дефіцитом у загоні (одне активне варіння),
  // видача першим бійцям загону; алхімік лишається в штаті й після протоколів. Немає — без казана.
  brew?: readonly BrewItemId[];
  // п75.6 (ADR-0352 п. 5–10): вироби зі здобичі за пріоритетом — один на бійця загону (`partyBotLootStep`): замовлення в
  // «Кузні» за трофеї, коли черга порожня (після броні, зброї й модулів), видача — зі складу. Немає — бот їх не робить.
  loot?: readonly LootItemId[];
  // п23.8 (ADR-0199; ADR-0192 п. 20): місії інцидентів районів — коли в тіку не було місії зонда, загін
  // повний і запобіжник останнього загону дозволяє; інцидент — з найменшим часом до кінця вікна.
  // Немає — бот на інциденти не ходить (без появи інцидентів поле нічого не міняє).
  incidents?: boolean;
  // п30.4 (ADR-0249): нагорода за інцидент — завжди ця (probe); немає — правило `botIncidentReward`.
  incidentReward?: IncidentReward;
  // п27.2 (ADR-0221; ADR-0220 п. 9): сюжетні картки — бот показує чергу після campaignTick і на картках з вибором
  // обирає за правилом (`botStoryOption`). Немає — картки лишаються в черзі без наслідків (партії байт-у-байт як до п27.2).
  story?: StoryBotRule;
  // п29.11 (ADR-0245; ADR-0235 п. 23): зброя за роллю понад `weapons` — роль (`none` — ще без ролі) → зброя «Кузні»
  // замість типової (снайпер «Голка», штурмовик «Шквал», решта «Град»); протокол — у `projects`. Немає — як до п29.11.
  weaponRoles?: Partial<Record<BotRole, ForgeWeaponId>>;
  // п29.11: ролі, яким броня — легка («Легка броня» у `workshopOrders`), решті — важка (`armor`). Немає — лише важка.
  lightArmor?: readonly BotRole[];
  // п37.3 (ADR-0273, 285 (в)): модуль на зброю «Кузні» — зброя → модуль, що їй пасує (`moduleFits`); протокол «Збройові
  // модулі» — у `projects`. Модуль замовляється за дефіцитом, коли черга порожня (після зброї), і ставиться на зброю
  // бійця; зброя з модулем на складі видається першою. Немає — без модулів, як до п37.3.
  weaponMods?: Partial<Record<ForgeWeaponId, WeaponModId>>;
  // п37.3 (285 (г), (е)): тактика бою бота партії понад «Авто» гравця (`BotTactics`, ai-bot.ts). Немає — як до п37.3.
  tactics?: BotTactics;
}

// п29.11: роль бійця для правил бота — роль кар'єри або `none` (звання без ролі).
export type BotRole = SoldierRole | 'none';

// п25.6: замовлення плану бази — вид і рівень, до якого будувати (I — нове приміщення, II — і покращення).
export interface BaseOrder {
  kind: RoomKind;
  level: number;
}

// Стандартна політика (X-COM-стиль): перехоплення — balanced (intercept-bot),
// місії — повним загоном, найм — до трьох боєготових із резервом на ремонт.
export const DEFAULT_PARTY_POLICY: PartyBotPolicy = {
  name: 'balanced',
  intercept: BALANCED_POLICY,
  missions: true,
  missionSquadSize: MISSION_SQUAD_SIZE,
  hireUpTo: MISSION_SQUAD_SIZE,
  hireReserve: FIGHTER_REPAIR_COST,
  scientistsUpTo: 0,
  projects: [],
  workshopOrders: [],
  equip: false,
  fireScientistsWhenDone: false,
};

// Політика науки (Т.28, ADR-0091; до того — П11.8: три вчені й усі шість
// протоколів, починаючи з гелю): два техноманти, лише протокол броні, після
// його завершення штат звільнено; цех виготовляє броню за дефіцитом. Виміряно
// probe Т.23–Т.27 (docs/reports/t27-science-entry.md): броня — єдиний предмет,
// що окуповується, а зарплата після протоколу — чиста витрата.
export const SCIENCE_POLICY: PartyBotPolicy = {
  ...DEFAULT_PARTY_POLICY,
  name: 'science',
  scientistsUpTo: 2,
  projects: ['armor'],
  workshopOrders: ['armor'],
  equip: true,
  fireScientistsWhenDone: true,
};

// п18.6 (ADR-0158): політика кампанії — ланцюжок до Брами. Три техноманти (п20.6 — п'ять, CAMPAIGN_SCIENTISTS; 90 точок ланцюжка ≈ 30 діб;
// точки копляться в пулі, поки бракує трофеїв), броня першою, далі ключові протоколи за порядком;
// цех — броня і «Пробивний заряд» з резервом трофеїв; дозор у кожному бою (рішення власника
// «А. У кожному бою»); фінал — коли в загоні троє зі званням від «Боєць» (п22.8 — і по одному за місце понад три). Виміри —
// docs/reports/p18.6-balance.md.
// п19.6 (ADR-0159 п. 17): перехоплювачів політики кампанії — перший і ще один із «Кузні».
// п67.5 (ADR-0329 п. 6): третя машина — під щоглу й форсаж слота «система».
export const CAMPAIGN_INTERCEPTORS = 3;
// п20.6 (ADR-0170): зброя бота кампанії — протоколи «Шквал», «Град», «Кібернетичне око» (передумова
// «Голки») і «Голка» після ключових (у вільному слоті, поки ключовому бракує трофеїв); точки ділить пул,
// тож техномантів п'ятеро (з чотирма — перемога на 52-гу добу, з шістьма — на 37-му і банкрутства).
// Видача — за роллю (`weapons`), дозор — з укриттям (`holdCover`). Виміри — docs/reports/p20.6-balance.md.
export const CAMPAIGN_SCIENTISTS = 5;
export const CAMPAIGN_POLICY: PartyBotPolicy = {
  ...DEFAULT_PARTY_POLICY,
  name: 'campaign',
  scientistsUpTo: CAMPAIGN_SCIENTISTS,
  // п22.8 (ADR-0190): «Тактична мережа I / II» — одразу після ключових (раніше — більше загиблих у ранніх місіях)
  // п29.11 (ADR-0245; рішення власника «Усе, крім «Гейзера»»): «Гель» і «Граната» (передумови), «Грім» і «Глушник» — перед
  // зброєю «Кузні»; наприкінці списку бот до них не доходив до перемоги (probe п29.11)
  projects: [
    'armor',
    'rift-anatomy',
    'gate-bearing',
    'gate-key',
    'tac-net-1',
    'tac-net-2',
    'medkit',
    'grenade',
    'launcher',
    'jammer',
    'shotgun',
    'mg',
    'optics',
    'sniper',
    // п37.3 (ADR-0273, 285 (в), (г)): «Збройові модулі» і «Гейзер» — наприкінці: до Брами бот їх майже не встигає,
    // далі — у другій і третій меті (probe п37.3, docs/reports/p37.3-bot.md)
    'weapon-mods',
    'jet',
  ],
  // п59.2: бронеплити — після броні й зарядів; п67.5 (ADR-0329): щогла й форсаж — після гармати й плит
  workshopOrders: ['armor', 'light-armor', 'breach-charge', 'jammer', 'armor-plates', 'sensor-mast', 'afterburner'],
  equip: true,
  fireScientistsWhenDone: true,
  reserveTrophies: true,
  hold: 'all',
  holdCover: true,
  scout: true,
  gateMinRanked: MISSION_SQUAD_SIZE,
  interceptorsUpTo: CAMPAIGN_INTERCEPTORS,
  weapons: true,
  // п22.8 (ADR-0190): штат — чотири дослідники й алхімік, «Казан алхіміка» II (дві порції; п25.6 — «Алхімічна» II плану бази), витратники
  // казана за пріоритетом (еліксир з трофеєм «чемпіон» першим); варіанти з механіком і «Паровим котлом»
  // дали пізнішу перемогу (менше очок науки) — docs/reports/p22.8-balance.md.
  scientistSpecs: ['researcher', 'researcher', 'researcher', 'researcher', 'alchemist'],
  // п25.6 (ADR-0212): план бази замість модулів — «Оборонний пост» (до першого штурму), «Алхімічна» II біля
  // «Лабораторії» (варіння −25 %; як «Казан алхіміка» II — лише з алхіміком), «Лазарет», «Казарма» поруч з ним.
  // «Радарна» відсуває перемогу, «Котельня» першою, другий пост чи пост II — не краще (docs/reports/p25.6-balance.md).
  // п66.5 (ADR-0327 п. 4; рішення власника «Тир» I у боті»): «Тир» I останнім у плані («Алхімічна» без алхіміка
  // пропускається — тоді «Тир» може стати раніше) — досвід бійців після місії; «Тир» II — близько за probe,
  // «Ефірний генератор» і рівні III боту користі не дають (кредитів лишається 4–10 тис.); числа й відхилення від
  // допуску — docs/steps/T.642.md.
  base: [
    { kind: 'post', level: 1 },
    { kind: 'alchemy', level: 2 },
    { kind: 'infirmary', level: 1 },
    { kind: 'barracks', level: 1 },
    { kind: 'range', level: 1 },
  ],
  brew: ['elixir', 'stim', 'shield', 'smoke'], // п29.11: і «Димова шашка»
  // п75.6 (ADR-0352): рідкісна здобич — першою; «Стрибка» немає: «Авто» й бот бою ним не користуються (рішення власника п75.3)
  loot: ['cloak', 'rune', 'web', 'fuse', 'venom'],
  incidents: true, // п23.8 (ADR-0199)
  story: 'rule', // п27.2 (ADR-0221)
  // п29.11 (ADR-0245): легка броня всім (важка −2 AP коштувала боту ≈ 5–12 п. п. перемог), «Грім» медикам і бійцям
  // без ролі; «Гейзер» до п37.3 бот не брав (сам по собі — 81,7 → 65,0 % на «нормі»: без дозору й дальнього пострілу). Глушник — один
  // на загін. Виміри — ADR-0245.
  // п73.5 (ADR-0340 п. 9): рунникові — теж «Грім» і легка броня.
  lightArmor: ['assault', 'sniper', 'medic', 'runesmith', 'none'],
  weaponRoles: { medic: 'launcher', runesmith: 'launcher', none: 'launcher', assault: 'jet' },
  // п37.3 (ADR-0273, 285 (в)–(е)): «Гейзер» штурмовику (поки протоколу немає — «Шквал») з ходом під лінію струменя;
  // приціл «Голці», магазин «Граду» й «Грому»; шашка — на поранених своїх. Важку броню перед боями з босами (285 (д))
  // переміряно й не взято: «Серце» на «нормі» 90,6 → 70,9 %, третя мета 95,8 → 78,4 % (-2 AP, docs/reports/p37.3-bot.md).
  weaponMods: { sniper: 'scope', mg: 'mag', launcher: 'mag' },
  tactics: { smokeAllies: true, jetLine: true, beamDodge: true, bomberFirst: true, courierHunt: true, ritualRush: true, anchorPush: true },
  // п37.4 (ADR-0273, 281 (а), 231 (а)): промінь боса й підривник — прапорами тактики; дозор з укриттям в «Якорі» й «Ескорті»
  // (партії на «складному»: загиблих 51,5 → 47,4 за партію, docs/reports/p37.4-bot.md).
  incidentHold: ['якір', 'ескорт'],
};

export type PartyOutcome = 'триває' | 'перемога' | 'банкрутство' | 'поразка'; // п18.3: «поразка» — загроза 100

// п18.3 (ADR-0153 п. 15, ADR-0155): типовий горизонт simulateParty замість VICTORY_DAY —
// партія без перемоги триває до поразки за загрозою (≈ 64-та доба на «нормі» за темпом п18.1);
// горизонт — запобіжник, якщо загроза не досягла 100.
export const PARTY_HORIZON_DAYS = 120;

// Метрики однієї зіграної партії (П8.5: % до 30 діб, банкрутства/поранення/
// ремонти, крива балансу). Криві — знімки наприкінці кожної завершеної доби.
export interface PartySimResult {
  seed: number;
  preset: DifficultyPreset;
  policy: string;
  outcome: PartyOutcome;
  endDay: number; // перемога, поразка, банкрутство — доба настання; «триває» = завершені доби
  firstVictoryDay?: number; // п27.4: доба переходу в другу мету (опція second) — перемога над Брамою
  secondVictoryDay?: number; // п30.10: доба переходу в третю мету (опція third) — перемога над «Серцем»
  thirdVictoryDay?: number; // п36.9: доба входу в «Зраду в місті» (опція betrayal) — перемога над Аватаром
  siegeDay?: number; // п40.5: доба входу в «Облогу міста» (опція siege)
  ticks: number; // виконаних тіків геосцени
  score: CampaignScore; // підсумковий рахунок (похідні метрики, campaign.ts)
  missionsLaunched: number;
  missionsWon: number;
  missionsLost: number;
  missionsEvacuated: number; // Т.76: місії з результатом «евакуйовано» (не входять у missionsLost)
  soldiersEvacuated: number; // Т.76: евакуйовані солдати за партію (зокрема в місіях-перемогах)
  hiredTotal: number;
  hireSpent: number;
  soldiersLost: number; // перма-смерть (ADR-0021)
  soldiersWounded: number; // госпіталізації після місій
  launches: number; // перехоплень
  engagements: number;
  shotDown: number;
  repairs: number;
  repairSpent: number;
  repairsWhenPoor: number; // бої з HP=0 без грошей на ремонт («запаркований» винищувач)
  moneyByDay: number[]; // крива балансу: гроші наприкінці доби 1..N
  readyByDay: number[]; // крива ростера: боєготові наприкінці доби 1..N
  // П11.8: метрики науки (ADR-0058) — з подій журналів research/workshop
  // (патерн econCursor; призначення spend не несе — суми за каталогами подій).
  scientistsHired: number;
  scientistsFired: number; // авто-звільнення за невиплату (спіраль П11.2)
  salaryShortfallDays: number; // доб з невиплатою зарплати (спіраль П11.2)
  salarySpent: number;
  projectSpent: number; // кошти за стартовані проєкти
  workshopSpent: number; // кошти за замовлення цеху
  projectsCompleted: number;
  completedProjects: ProjectId[]; // у порядку завершення
  workshopProduced: number; // предмети, що дійшли до складу
  equippedItems: number; // екіпірування на солдатів (після втрат — повторне)
  scientistsByDay: number[]; // крива штату вчених наприкінці доби 1..N
  // п18.4 (ADR-0156): штурми бази і спроби фіналу
  assaults: number; // штурмів (зокрема програних без бою)
  assaultsLost: number;
  // п23.8 (ADR-0199): інциденти районів (поява — опція incidents; бот — поле політики incidents)
  incidentsSpawned: number;
  incidentsLaunched: number;
  incidentsWon: number;
  incidentsMissed: number; // вікно минуло без місії (і евакуація загону — як пропущений)
  gateAttempts: number; // боїв «Брама Розриву»
  // п30.10 (ADR-0255): третя мета (опція third)
  sortiesFought: number; // боїв вилазок (виграні й програні)
  sortiesOver: number; // ходів понад ліміт вилазок і фіналу (загроза +1 за кожен)
  finaleAttempts: number; // боїв фіналу «джерело Голосу»
  // п36.9 (ADR-0270): «Зрада в місті» (опція betrayal)
  ritesFought: number; // боїв «Обряду»
  ritesWon: number;
  ritesMissed: number; // вікно «Обряду» минуло без бою
  ritualAttempts: number; // боїв фіналу «Зірвати ритуал»
  // п40.5 (ADR-0277): «Облога міста» (опція siege)
  stormsFought: number; // боїв «Штурму району»
  stormsWon: number;
  stormsMissed: number; // вікно «Штурму району» минуло без бою
  lastStandAttempts: number; // боїв «Останньої оборони»
}

export interface SimulatePartyOptions {
  policy?: PartyBotPolicy;
  maxDays?: number; // горизонт симуляції (дефолт PARTY_HORIZON_DAYS — до кінця партії)
  // п18.6 (кандидат 180): спостерігач стану партії наприкінці кожного тіку — для вимірів скриптів;
  // лише читає (зміна стану — порушення контракту), на результат і лог не впливає.
  onTick?: (party: Readonly<Party>, tick: number) => void;
  // Т.218 (сценарії для перевірки): зупинка партії, коли умова справдилась, — після тіку часу й загрози,
  // до рішень бота (штурм, найм, наука, Брама, місія), тобто в стані, який гравець бачить перед своїм
  // ходом. Лише читає; результат — «триває», endDay — завершені доби.
  until?: (party: Readonly<Party>) => boolean;
  // п23.4 (ADR-0195): інциденти районів з'являються (сід партії в campaignTick); бот на них не ходить
  // до п23.8 — пропущені знімають довіру. Без поля — як до п23.4 (поява вимкнена).
  incidents?: boolean;
  // п27.4 (ADR-0223): після перемоги над Брамою — друга мета (печаті, «Серце»); без поля — кінець партії, як до п27.4.
  second?: boolean;
  // п30.10 (ADR-0255): після перемоги над «Серцем» — третя мета (вилазки, фінал); лише разом із second.
  third?: boolean;
  // п36.9 (ADR-0270): після третьої перемоги (над Аватаром) — «Зрада в місті» («Обряди», сліди, фінал); лише разом із third.
  betrayal?: boolean;
  // п40.5 (ADR-0277): після третьої перемоги (над Аватаром) — «Облога міста» (штурми районів і бази, «Остання оборона»);
  // лише разом із third. З betrayal — спершу «Зрада», після перемоги в ній — облога (ADR-0277 п. 1).
  siege?: boolean;
  // п33.6 (ADR-0265 п. 8): партія, з якої почати замість createParty(seed, preset) — «Нова гра+» (createNewGamePlus)
  // чи кампанія після входу в «Тримати місто» (enterHoldCity); симуляція її змінює. Сід інцидентів — seed.
  start?: Party;
}

// Виявлені НЛО у повітрі, яких ще не переслідує жоден перехоплювач, — цілі запуску в порядку
// списку геосцени (дзеркало intercept-bot.ts; з одним перехоплювачем — лише перша).
export function freeFlyingProbes(party: Readonly<Party>): Probe[] {
  const chased = new Set(party.intercept.fighters.filter((f) => f.status === 'погоня' || f.status === 'бій').map((f) => f.targetId));
  return party.geo.probes.filter((u) => u.detected && u.status === 'летить' && !chased.has(u.id));
}

// п19.6 (ADR-0159 п. 17): найближчий до цілі боєготовий перехоплювач (від ангара, Чебишев із
// замиканням по X); рівні — менший id.
export function nearestFighter(ready: Fighter[], geo: GeoState, probe: Probe): Fighter | null {
  let best: Fighter | null = null;
  let bestDist = Infinity;
  for (const f of ready) {
    const d = chebyshevWrap(hangarPos(f.region, geo), probe.pos);
    if (d < bestDist) {
      best = f;
      bestDist = d;
    }
  }
  return best;
}

// Раунд повітряного бою бота: дистанція — за політикою; зонда вже немає — interceptRound сам перериває
// бій (`probe_lost`), вибір для нього не важить. п19.6 (аудит PR #525): до п19.6 охорона «є зонд» лишала
// перехоплювач у «бою» назавжди, коли бот вигравав місію на зонді, з яким той ще бився.
function botRound(party: Party, policy: InterceptPolicy, f: Fighter): void {
  const ic = party.intercept;
  const probe = party.geo.probes.find((u) => u.id === ic.activeProbeId);
  const choice = probe ? policy.chooseRange(probe.kind, f.hp) : 'відступ';
  interceptRound(ic, party.geo, choice, party.econ, party.campaign.preset, party.roster, party.campaign.regions);
}

// Запобіжник повітряного бою одного тіку (бій з кидками RNG закінчується за кілька раундів).
export const AIR_BATTLE_MAX_ROUNDS = 100;

// п19.6 (ADR-0164; рішення власника «А. Бій як у грі»): повітряний бій, що почався цим тіком, бот
// доводить до кінця, поки час стоїть, — як гравець у застосунку (час у бою не йде, раунди тіків не
// споживають). Викликати одразу після interceptTick, до advanceTime. Повертає зіграні раунди.
export function partyBotAirBattle(party: Party, policy: InterceptPolicy): number {
  let rounds = 0;
  for (
    let f = fighterInBattle(party.intercept);
    f && party.intercept.activeProbeId && rounds < AIR_BATTLE_MAX_ROUNDS;
    f = fighterInBattle(party.intercept)
  ) {
    botRound(party, policy, f);
    rounds += 1;
  }
  return rounds;
}

// Крок бот-гравця перехопленням — дзеркало interceptBotStep (intercept-bot.ts),
// але раунд бою викликається З ПРЕСЕТОМ ПАРТІЇ (критерій П8.5.3): множник
// премії за збиття береться з party.campaign.preset (прецедент panels.ts, П8.4a).
// п19.6 (ADR-0159 п. 17): кожен перехоплювач — за станом на початку кроку (одна дія на крок):
// бій — раунд, пошкоджений у ангарі — ремонт, боєготові — погоня найближчим на кожну вільну ціль за
// порядком; перша ціль, на яку політика не запускає, зупиняє запуски кроку. З одним перехоплювачем —
// байт-у-байт як до п19.6.
export function partyBotInterceptStep(party: Party, policy: InterceptPolicy): void {
  const ic = party.intercept;
  const fighters = [...ic.fighters];
  const inBattle = fighterInBattle(ic);
  const damaged = fighters.filter((f) => atBase(f) && f.hp < fighterMaxHp(f) && !f.repairTicksLeft);
  const ready = fighters.filter((f) => atBase(f) && f.hp === fighterMaxHp(f));
  if (inBattle && ic.activeProbeId) botRound(party, policy, inBattle);
  for (const f of damaged) {
    // Пошкоджений без ремонту: платимо одразу, як лише є гроші (X-COM досвід, ADR-0021).
    // Т.22 (ADR-0089): без боєготових ремонт чекає — цей крок іде раніше за найм,
    // і ремонт забрав би гроші, на які після розгрому наймають новий загін.
    if (party.econ.money >= FIGHTER_REPAIR_COST && readySoldiers(party.roster).length > 0) {
      startRepair(ic, party.geo, party.econ, f.id);
    }
  }
  for (const target of freeFlyingProbes(party)) {
    const f = nearestFighter(ready, party.geo, target);
    if (!f) break;
    if (!policy.shouldLaunch(target.kind, chebyshevWrap(hangarPos(f.region, party.geo), target.pos))) break;
    // п69.4 (ADR-0332 перелік п. 9, кандидатне 9): ланкою — завжди, коли в ангарі найближчої є друга боєготова;
    // після запуску з боєготових виходять обидві (список — за станом, урок Т.660)
    const wing = wingCandidate(ic, f) !== null;
    startIntercept(ic, party.geo, target.id, f.id, wing ? { wing } : {});
    for (let i = ready.length - 1; i >= 0; i--) if (!atBase(ready[i])) ready.splice(i, 1);
  }
}

// п22.4 (ADR-0186, ADR-0182 п. 10): розмір загону бота і ціль найму — від squadSize, а не від
// MISSION_SQUAD_SIZE: кожен завершений протокол «Тактичної мережі» додає місце до обох чисел
// політики (до п22.8 бот протоколів не вчить — числа партій бота без змін).
export function botSquadSize(party: Party, policy: PartyBotPolicy): number {
  return Math.min(MAX_SQUAD_SIZE, policy.missionSquadSize + squadSize(party.research) - BASE_SQUAD_SIZE);
}
export function botHireUpTo(party: Party, policy: PartyBotPolicy): number {
  return policy.hireUpTo <= 0 ? policy.hireUpTo : policy.hireUpTo + squadSize(party.research) - BASE_SQUAD_SIZE;
}

// Крок найму: тримати боєготових не менше hireUpTo, лишаючи резерв на ремонт
// винищувача. Виживання понад резерв: ready = 0 → найм, поки є гроші (інакше
// партія застрягне без солдатів і без місій). hireUpTo <= 0 — політика
// «не наймати» (для симуляцій банкрутства). Пресет — party.campaign.preset
// (HP новобранця ×1.2 на «легкому», критерій П8.5.3). Повертає кількість найнятих.
export function partyBotHireStep(party: Party, policy: PartyBotPolicy): number {
  if (policy.hireUpTo <= 0) return 0;
  const upTo = botHireUpTo(party, policy); // п22.4
  let hired = 0;
  // П11.8: ціна найму за пресетом (hirePrice, ADR-0058) — «норма» 100 байт-у-байт.
  const cost = hirePrice(party.campaign.preset, party.campaign.regions, hireCutPct(party.base)); // п23.2: «Нетрі»; п25.2: «Казарма»
  // ADR-0320 (Т.602): межа — нестача до upTo (кожен найм — плюс один готовий), гроші — вихід усередині
  for (const n of Array.from({ length: upTo - readySoldiers(party.roster).length }, (_, k) => k + 1)) {
    if (party.econ.money < cost) break;
    if (party.econ.money - cost < policy.hireReserve && readySoldiers(party.roster).length > 0) break;
    hireSoldier(party.econ, party.roster, party.campaign.preset, party.campaign.regions, hireCutPct(party.base));
    hired = n;
  }
  return hired;
}

// П11.8: ціна за пресетом — дзеркало формул research.ts/workshop.ts для
// перевірок «заплатимо без резерву» до виклику (spend сам кидає помилку,
// але бот не має «примх» — рішення лише за станом, ADR-0003).
function presetPrice(base: number, preset: DifficultyPreset): number {
  return sciencePrice(base, preset);
}

// п23.2 (ADR-0193): ціна виробу «Кузні» з бонусом «Порт» — дзеркало orderItem / orderInterceptor.
function forgeCost(party: Party, base: number): number {
  return forgePrice(base, party.campaign.preset, party.campaign.regions);
}

// П11.8: дефіцит предмета цеху — скільки ще потрібно виготовити: готових на
// складі + замовлених бракує, щоб екіпірувати всіх, кому предмета не вистача
// (для гарматного модуля — один на винищувач). Порядок — за ростером
// (ветерани перші, прецедент missionSquad), жодного RNG.
function workshopDeficit(party: Party, policy: PartyBotPolicy, id: BotItemId): number {
  // п29.11 (ADR-0245): броня — кому вона за політикою (легка чи важка), а не надіта жодна; глушник — один на загін
  if (id === 'armor' || id === 'light-armor') {
    const lackingArmor = readySoldiers(party.roster).filter((s) => {
      const eq = equipmentOf(party.workshop, s.id);
      return botArmor(party, policy, s) === id && !(id === 'armor' ? eq?.armor : eq?.light);
    }).length;
    return Math.max(0, lackingArmor - party.workshop.store[id] - party.workshop.queue.filter((o) => o.id === id).length);
  }
  if (id === 'jammer') {
    if (squadOf(party, policy).some((s) => equipmentOf(party.workshop, s.id)?.jammer)) return 0;
    return Math.max(0, 1 - party.workshop.store.jammer - party.workshop.queue.filter((o) => o.id === 'jammer').length);
  }
  if (id === 'gun-module') {
    // п19.6 (аудит PR #525): на кожен перехоплювач без модуля, мінус склад і черга — інакше, поки
    // перехоплювач у польоті (модуль ставиться лише на базі), бот замовляв модулі без кінця
    const lackingModule = party.intercept.fighters.filter((f) => !f.gunModule).length;
    const supplyModule = party.workshop.store['gun-module'] + party.workshop.queue.filter((o) => o.id === 'gun-module').length;
    return Math.max(0, lackingModule - supplyModule);
  }
  if (id === 'sensor-mast' || id === 'afterburner') return systemDeficit(party, id); // п67.5 (ADR-0329 п. 6)
  if (id === 'armor-plates') {
    // п59.2 (ADR-0314 п. 12): бронеплити — як гарматний модуль: по одних на машину без них, мінус склад і черга
    const lacking = party.intercept.fighters.filter((f) => !f.armorPlates).length;
    const supply = party.workshop.store['armor-plates'] + party.workshop.queue.filter((o) => o.id === 'armor-plates').length;
    return Math.max(0, lacking - supply);
  }
  const key: keyof SoldierEquipment = soldierEquipKey(id);
  const lacking = readySoldiers(party.roster).filter((s) => !equipmentOf(party.workshop, s.id)?.[key]).length;
  const supply = party.workshop.store[id] + party.workshop.queue.filter((o) => o.id === id).length;
  return Math.max(0, lacking - supply);
}

// п20.6: режим дозору бою бота — з укриттям, коли політика просить (holdCover), інакше як до п20.6.
function holdMode(policy: PartyBotPolicy, hold: boolean): HoldMode {
  return hold && policy.holdCover ? 'cover' : hold;
}

// п20.6 (ADR-0170; ADR-0165 п. 14): зброя бота за роллю оперативника — снайпер «Голка», штурмовик
// «Шквал», решта (медик і ще без ролі) «Град»; протокол не завершено — null (лишається чинна зброя).
// п29.11 (ADR-0245): `weaponRoles` політики замінює типову зброю ролі; протокол заміни не завершено — типова.
export function botWeapon(
  party: Pick<Party, 'roster' | 'research'>,
  soldier: Unit,
  roles?: Partial<Record<BotRole, ForgeWeaponId>>
): ForgeWeaponId | null {
  const role = botRole(party, soldier);
  const alt = roles?.[role];
  if (alt !== undefined && itemUnlocked(party.research, alt)) return alt;
  const want: ForgeWeaponId = role === 'sniper' ? 'sniper' : role === 'assault' ? 'shotgun' : 'mg';
  return itemUnlocked(party.research, want) ? want : null;
}

function botRole(party: Pick<Party, 'roster'>, soldier: Unit): BotRole {
  return careerOf(party.roster, soldier.id)?.role ?? 'none';
}

// п29.11 (ADR-0245): броня бійця за політикою — легка для ролей `lightArmor`, інакше важка.
export function botArmor(party: Pick<Party, 'roster'>, policy: PartyBotPolicy, soldier: Unit): 'armor' | 'light-armor' {
  return policy.lightArmor?.includes(botRole(party, soldier)) ? 'light-armor' : 'armor';
}

// п29.11: глушник — один на загін (радіус 3 від бійця; витратник), першому бійцю загону без глушника.
function squadOf(party: Party, policy: PartyBotPolicy): Unit[] {
  return readySoldiers(party.roster).slice(0, botSquadSize(party, policy));
}

// п20.6: дефіцит зброї — боєготові, кому вона за роллю, а в руках інша, мінус склад і черга.
function weaponDeficit(party: Party, policy: PartyBotPolicy, id: ForgeWeaponId): number {
  const lacking = readySoldiers(party.roster).filter(
    (s) => botWeapon(party, s, policy.weaponRoles) === id && (equipmentOf(party.workshop, s.id)?.weapon ?? 'rifle') !== id
  ).length;
  const mod = botWeaponMod(party, policy, id);
  const modded = mod !== undefined ? stockOf(party.workshop, id, mod) : 0; // п37.3: зброя з модулем на складі — теж запас
  const supply = party.workshop.store[id] + modded + party.workshop.queue.filter((o) => o.id === id).length;
  return Math.max(0, lacking - supply);
}

// п37.3 (ADR-0273, 285 (в)): модуль за політикою для зброї бійця — пасує й протокол завершено; інакше undefined.
function botWeaponMod(party: Party, policy: PartyBotPolicy, weapon: ForgeWeaponId | undefined): WeaponModId | undefined {
  if (weapon === undefined) return undefined;
  const mod = policy.weaponMods?.[weapon];
  return mod !== undefined && moduleFits(weapon, mod) && itemUnlocked(party.research, mod) ? mod : undefined;
}

// п37.3: дефіцит модуля — боєготові, чия зброя «Кузні» без модуля, а політика дає їй цей, мінус склад і черга.
function modDeficit(party: Party, policy: PartyBotPolicy, mod: WeaponModId): number {
  const lacking = readySoldiers(party.roster).filter((s) => {
    const eq = equipmentOf(party.workshop, s.id);
    return eq?.mod === undefined && botWeaponMod(party, policy, eq?.weapon) === mod;
  }).length;
  const supply = party.workshop.store[mod] + party.workshop.queue.filter((o) => o.id === mod).length;
  return Math.max(0, lacking - supply);
}

// Ключ екіпірування за предметом каталогу (дзеркало SoldierItemIdOf у
// workshop.ts; тут гарматний модуль — помилкою, а не мовчки).
// Гарматний модуль на солдатові не носиться — недосяжно за конструкцією
// (workshopDeficit відсікає його до виклику).
// п20.4 (ADR-0168): зброя — свій слот (equipWeapon); бот зброю до п20.6 не замовляє — тип її не пускає
function soldierEquipKey(id: BotItemId): 'armor' | 'light' | 'optics' | 'medkit' | 'grenade' | 'charge' | 'jammer' {
  switch (id) {
    case 'armor':
      return 'armor';
    case 'optics':
      return 'optics';
    case 'medkit':
      return 'medkit';
    case 'grenade':
      return 'grenade';
    case 'breach-charge':
      return 'charge'; // п18.2; замовляє політика кампанії (п18.6, CAMPAIGN_POLICY)
    case 'gun-module':
    case 'armor-plates': // п59.2
    case 'sensor-mast': // п67.2
    case 'afterburner':
      throw new Error('Модуль перехоплювача — на машині, ключ екіпірування оперативника недосяжний');
    case 'stim':
    case 'shield':
    case 'elixir':
    case 'smoke':
      throw new Error('Витратники казана — варіння, не цех «Кузні»'); // недосяжно: казан бота — partyBotBrewStep і brewCovered
    case 'light-armor':
      return 'light'; // п29.11 (ADR-0245)
    case 'jammer':
      return 'jammer';
  }
}

// Крок бот-гравця наукою (П11.8, ADR-0058): найм вчених до policy.
// scientistsUpTo, старт першого доступного проєкту за пріоритетом (один за
// крок), замовлення цеху за дефіцитом (черга порожня — одне активне
// замовлення, прецедент UI), екіпірування готових предметів боєготових і
// встановлення гарматного модуля. Резерв грошей — спільний hireReserve
// (ремонт винищувача лишають на кращі часи). Уся політика вимкнена — no-op
// (партії без науки байт-у-байт незмінні, критерій П11.8.2).
// eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
export function partyBotScienceStep(party: Party, policy: PartyBotPolicy): void {
  if (
    policy.scientistsUpTo <= 0 &&
    policy.projects.length === 0 &&
    policy.workshopOrders.length === 0 &&
    !policy.equip &&
    !policy.interceptorsUpTo &&
    !policy.weapons &&
    !policy.weaponMods &&
    !policy.modules &&
    !policy.base &&
    !policy.brew &&
    !policy.loot
  )
    return;
  const preset = party.campaign.preset;
  const reserve = policy.hireReserve;
  // 1) штат вчених: тримати не менше scientistsUpTo, лишаючи резерв. Т.28:
  // усі протоколи політики завершено — штат звільнити й більше не наймати.
  const done =
    policy.fireScientistsWhenDone && policy.projects.length > 0 && policy.projects.every((id) => party.research.completed.includes(id));
  // п22.8: з казаном (`brew`) алхімік лишається — варить і після протоколів
  if (done)
    for (const sc of [...party.research.scientists]) if (!(policy.brew && sc.spec === 'alchemist')) fireScientist(party.research, sc.id);
  // ADR-0320 (Т.602): межа — нестача до scientistsUpTo (кожен найм — плюс один), гроші — вихід усередині
  const missing = done ? 0 : policy.scientistsUpTo - party.research.scientists.length;
  // every — до першої нестачі грошей
  Array.from({ length: missing }).every(() => {
    const afford = party.econ.money - presetPrice(HIRE_SCIENTIST_PRICE, preset) >= reserve;
    if (afford) hireScientist(party.econ, party.research, preset, nextSpec(party, policy));
    return afford;
  });
  // 2) проєкти: перший за пріоритетом, який можна запустити (не завершений,
  // не активний, передумова виконана, є слот, кошти з резервом) — один за крок.
  for (const id of policy.projects) {
    const r = party.research;
    if (r.completed.includes(id) || r.active.some((p) => p.id === id)) continue;
    if (r.active.length >= r.slots) break; // слоти зайняті — нижчі пріоритети не стартувати
    const def = PROJECT_CATALOG[id];
    if (def.prerequisite !== undefined && !r.completed.includes(def.prerequisite)) continue;
    if (party.econ.money - presetPrice(def.cost, preset) < reserve) continue;
    if (missingTrophies(r.trophies, def.trophies) !== undefined) continue; // п18.2: ключовий протокол без трофеїв (аудит PR #513)
    startProject(party.econ, r, id, preset);
    break;
  }
  // 3) цех: замовлення за дефіцитом, перший за пріоритетом; одне активне
  // замовлення (черга порожня) — виробництво не випереджає потребу.
  if (policy.workshopOrders.length > 0 && party.workshop.queue.length === 0) {
    for (const id of policy.workshopOrders) {
      if (!itemUnlocked(party.research, id)) continue; // гейт завершеного проєкту
      if (workshopDeficit(party, policy, id) <= 0) continue;
      if (!trophiesAfford(party, policy, WORKSHOP_CATALOG[id].trophies)) continue; // п18.6: трофеї предмета (заряд)
      if (party.econ.money - forgeCost(party, WORKSHOP_CATALOG[id].cost) < reserve) continue;
      orderItem(party.econ, party.workshop, party.research, id, preset, party.base, party.campaign.regions);
      break;
    }
  }
  // 3.2) п20.6 (ADR-0170): зброя за роллю — коли черга порожня (предмети workshopOrders першими).
  if (policy.weapons && party.workshop.queue.length === 0) {
    for (const id of ALL_FORGE_WEAPONS) {
      if (!itemUnlocked(party.research, id) || weaponDeficit(party, policy, id) <= 0) continue;
      if (party.econ.money - forgeCost(party, WORKSHOP_CATALOG[id].cost) < reserve) continue;
      orderItem(party.econ, party.workshop, party.research, id, preset, party.base, party.campaign.regions);
      break;
    }
  }
  // 3.3) п37.3 (ADR-0273, 285 (в)): модулі зброї за дефіцитом — коли черга й далі порожня (зброя першою).
  if (policy.weaponMods && party.workshop.queue.length === 0) {
    for (const id of WEAPON_MOD_IDS) {
      if (!itemUnlocked(party.research, id) || modDeficit(party, policy, id) <= 0) continue;
      if (party.econ.money - forgeCost(party, WORKSHOP_CATALOG[id].cost) < reserve) continue;
      orderItem(party.econ, party.workshop, party.research, id, preset, party.base, party.campaign.regions);
      break;
    }
  }
  partyBotLootStep(party, policy); // 3.4) п75.6 (ADR-0352): вироби зі здобичі — видача і замовлення, коли черга й далі порожня
  // 3.5) п19.6 (ADR-0159 п. 17): перехоплювач — коли черга й далі порожня (предмети цеху першими).
  partyBotFleetStep(party, policy);
  // 3.6) п22.8 (ADR-0190): модулі бази і варіння казана.
  partyBotModuleStep(party, policy);
  partyBotBaseStep(party, policy); // п25.6 (ADR-0212): план бази
  partyBotBrewStep(party, policy);
  // 3.7) п20.6 (ADR-0170): видача зброї за роллю — зі складу (без `equip` теж); попередня зброя «Кузні» повертається на склад.
  if (policy.weapons) {
    for (const soldier of readySoldiers(party.roster)) {
      const want = botWeapon(party, soldier, policy.weaponRoles);
      if (want === null || (equipmentOf(party.workshop, soldier.id)?.weapon ?? 'rifle') === want) continue;
      const mod = botWeaponMod(party, policy, want); // п37.3: зброя з модулем зі складу — першою
      if (mod !== undefined && stockOf(party.workshop, want, mod) > 0) equipWeapon(party.workshop, soldier, want, mod);
      else if (party.workshop.store[want] > 0) equipWeapon(party.workshop, soldier, want);
    }
    // 3.75) п37.3 (285 (в)): модуль зі складу — на зброю бійця без модуля
    for (const soldier of readySoldiers(party.roster)) {
      const eq = equipmentOf(party.workshop, soldier.id);
      const mod = eq?.mod === undefined ? botWeaponMod(party, policy, eq?.weapon) : undefined;
      if (mod !== undefined && party.workshop.store[mod] > 0) fitWeaponMod(party.workshop, soldier, mod);
    }
  }
  // 3.8) п22.8 (поза `equip`, урок Т.217): витратники казана — першим бійцям загону (missionSquad бере перших боєготових);
  // «Еліксир» — тому, в кого ще немає ні стимулятора, ні щита (equipItem разом їх не видає).
  if (policy.brew) {
    for (const soldier of readySoldiers(party.roster).slice(0, botSquadSize(party, policy))) {
      for (const id of policy.brew) {
        if (party.workshop.store[id] <= 0 || brewCovered(party.workshop.equipped[soldier.id], id)) continue;
        equipItem(party.workshop, soldier, id);
      }
    }
  }
  if (!policy.equip) return;
  // 4) екіпірування: готові предмети зі складу — боєготовим у порядку ростера
  // (броня/оптика постійні, гель/граната — витратники на наступну місію).
  for (const soldier of readySoldiers(party.roster)) {
    equipArmor(party, policy, soldier);
    for (const id of ['optics', 'medkit', 'grenade', 'breach-charge'] as const) {
      if (equipmentOf(party.workshop, soldier.id)?.[soldierEquipKey(id)]) continue;
      if (party.workshop.store[id] <= 0) continue;
      equipItem(party.workshop, soldier, id);
    }
  }
  // п29.11 (ADR-0245): глушник — першому бійцю загону, коли в загоні його ще немає
  const squad = squadOf(party, policy);
  if (party.workshop.store.jammer > 0 && !squad.some((s) => equipmentOf(party.workshop, s.id)?.jammer) && squad.length > 0)
    equipItem(party.workshop, squad[0], 'jammer');
  // 5) гарматний модуль: зі складу на перехоплювач, лише в ангарі (ADR-0058); п19.6 — за id.
  for (const f of party.intercept.fighters) {
    if (party.workshop.store['gun-module'] <= 0) break;
    if (atBase(f) && !f.gunModule) installGunModule(party.workshop, party.intercept, f.id);
  }
  // 6) п59.2 (ADR-0314 п. 12): бронеплити — так само, зі складу на машину в ангарі; п59.3 (ADR-0315) — лише на цілу.
  for (const f of party.intercept.fighters) {
    if (party.workshop.store['armor-plates'] <= 0) break;
    if (atBase(f) && !f.armorPlates && f.hp === fighterMaxHp(f)) installArmorPlates(party.workshop, party.intercept, f.id);
  }
  installBotSystems(party); // 7) п67.5 (ADR-0329 п. 6): щогла чи форсаж — зі складу на машину в ангарі
}

// п29.11 (ADR-0245): броня за політикою — надіти потрібну зі складу; інша броня на бійці (роль змінилась чи
// політика легкої броні) знімається на склад лише тоді, коли потрібна вже є. Без `lightArmor` — як до п29.11.
function equipArmor(party: Party, policy: PartyBotPolicy, soldier: Unit): void {
  const want = botArmor(party, policy, soldier);
  const eq = equipmentOf(party.workshop, soldier.id);
  const has = want === 'armor' ? eq?.armor : eq?.light;
  if (has || party.workshop.store[want] <= 0) return;
  if (want === 'armor' && eq?.light) unequipItem(party.workshop, soldier, 'light-armor');
  if (want === 'light-armor' && eq?.armor) unequipItem(party.workshop, soldier, 'armor');
  equipItem(party.workshop, soldier, want);
}

// п19.6 (ADR-0159 п. 17): регіон ангара нового перехоплювача — найнижча довіра серед регіонів,
// що не вийшли; рівні — регіон без перехоплювача, далі порядок REGION_IDS. Усі вийшли — north («Шпилі», вузол).
export function weakestRegion(party: Pick<Party, 'campaign' | 'intercept'>): RegionId {
  const regions = party.campaign.regions;
  const manned = new Set(party.intercept.fighters.map((f) => f.region));
  const open = REGION_IDS.filter((id) => !regions[id].out);
  if (open.length === 0) return 'north';
  return [...open].sort((a, b) => regions[a].trust - regions[b].trust || Number(manned.has(a)) - Number(manned.has(b)))[0];
}

// п23.8 (ADR-0199; ADR-0192 п. 9, 20, кандидат 225 (г)): ангар нового перехоплювача з урахуванням сенсора —
// спершу райони (що не вийшли), де сенсор ангара дасть нові клітинки мапи — поза радаром вузла (з бонусом
// «Шпилів» і «Пеленгом») і поза сенсорами вже приписаних ангарів; з них — найнижча довіра (рівні — порядок
// REGION_IDS). Таких немає (ангар «Шпилів» — вузол, «Нетрі» радар 4 покриває цілком) — weakestRegion, як до п23.8.
export function sensorGain(party: Pick<Party, 'campaign' | 'intercept' | 'geo' | 'research' | 'base'>, region: RegionId): number {
  const radar = sensorRadar(radarRange(party.research, party.campaign.regions), party.base); // п25.2: «Радарна»
  return hangarSensorGain(party.intercept.fighters, party.geo, radar, region); // #1109: те саме число — підказка гравцеві
}
export function sensorRegion(party: Pick<Party, 'campaign' | 'intercept' | 'geo' | 'research' | 'base'>): RegionId {
  const regions = party.campaign.regions;
  const fresh = REGION_IDS.filter((id) => !regions[id].out && sensorGain(party, id) > 0);
  if (fresh.length === 0) return weakestRegion(party);
  return [...fresh].sort((a, b) => regions[a].trust - regions[b].trust)[0];
}

// п69.4 (ADR-0332 перелік п. 9, кандидатне 9): третя машина — у вузол «Рубіж» (`north`) до №1, щоб бот літав ланкою;
// «Шпилі» вийшли чи у вузлі немає машини — `sensorRegion`, як для другої.
function fleetRegion(party: Pick<Party, 'campaign' | 'intercept' | 'geo' | 'research' | 'base' | 'workshop'>): RegionId {
  const third = interceptorCount(party.workshop, party.intercept) === 2;
  const pair = party.intercept.fighters.some((f) => f.region === 'north'); // аудит PR #1139: сейв гравця, де №1 перенесено
  return third && pair && !party.campaign.regions.north.out ? 'north' : sensorRegion(party);
}

// п19.6: купівля перехоплювача політикою — до interceptorsUpTo разом із замовленими, черга «Кузні»
// порожня (одне активне замовлення, як предмети), гроші після оплати — не нижче резерву найму
// (hireUpTo × ціна найму пресета + hireReserve).
export function partyBotFleetStep(party: Party, policy: PartyBotPolicy): void {
  const upTo = Math.min(policy.interceptorsUpTo ?? 0, MAX_FIGHTERS); // аудит Vibe PR #525: понад ліміт — не кидати
  if (upTo <= 0 || party.workshop.queue.length > 0) return;
  if (interceptorCount(party.workshop, party.intercept) >= upTo) return;
  // резерв найму — повний загін за ціною пресета і залишок на ремонт (купівля не з'їдає найм після розгрому)
  const reserve = buildReserve(party, policy);
  if (party.econ.money - forgeCost(party, INTERCEPTOR_COST) < reserve) return;
  orderInterceptor(
    party.econ,
    party.workshop,
    party.intercept,
    fleetRegion(party), // п23.8: з урахуванням сенсора ангара; п69.4: третя — у вузол до №1
    party.campaign.preset,
    party.research,
    party.base,
    party.campaign.regions
  );
}

// п22.8 (ADR-0190): спеціалізація наступного найму — перша з `scientistSpecs`, якої в штаті менше, ніж
// у переліку; перелік вичерпано чи його немає — «Дослідник» (як до п22.8).
function nextSpec(party: Party, policy: PartyBotPolicy): ScientistSpec {
  const want = policy.scientistSpecs ?? [];
  for (const spec of want) {
    const need = want.filter((s) => s === spec).length;
    if (party.research.scientists.filter((s) => s.spec === spec).length < need) return spec;
  }
  return 'researcher';
}

// п22.8: резерв купівель бази (перехоплювач, модулі) — повний загін за ціною найму пресета і ремонт.
function buildReserve(party: Party, policy: PartyBotPolicy): number {
  return hirePrice(party.campaign.preset, party.campaign.regions, hireCutPct(party.base)) * botHireUpTo(party, policy) + policy.hireReserve;
}

// п22.8 (ADR-0190): модулі бази до рівнів політики, по одному за крок, у порядку MODULE_IDS (п25.2: будівництво
// приміщення на місці модуля, одне за раз — buildModule); «Стенд» —
// лише після «Розширення лабораторії», «Казан» — лише з алхіміком у штаті; гроші — з резервом найму.
export function partyBotModuleStep(party: Party, policy: PartyBotPolicy): void {
  if (!policy.modules) return;
  for (const id of MODULE_IDS) {
    if (moduleLevel(party.base, id) >= (policy.modules[id] ?? 0)) continue;
    if (id === 'stand' && !party.research.completed.includes(LAB_EXTENSION_PROJECT)) continue;
    if (id === 'cauldron' && !party.research.scientists.some((s) => s.spec === 'alchemist')) continue;
    if (party.base.build !== null) return; // п25.2: одне будівництво за раз — чекати готовності
    const price = modulePrice(party.base, party.research, id, party.campaign.preset);
    if (price === undefined || party.econ.money - price < buildReserve(party, policy)) continue;
    buildModule(party.econ, party.research, party.base, id, party.campaign.preset);
    return;
  }
}

// п25.6 (ADR-0212; ADR-0207 п. 21): чи дає вільне місце place бонус сусідства виду kind — «Котельня» біля
// «Кузні», «Алхімічна» біля «Лабораторії», «Лазарет» і «Казарма» поруч, «Радарна» на першому поверсі,
// «Оборонний пост» біля шахти ліфта (колонка 0 другого чи третього поверху — його турель бачить шахту, ADR-0211).
export function botPlaceBonus(plan: BasePlan, place: number, kind: RoomKind): boolean {
  const near = (k: RoomKind): boolean => placeNeighbors(place).some((n) => plan.places[n]?.kind === k);
  switch (kind) {
    case 'boiler':
      return near('forge');
    case 'alchemy':
      return near('lab');
    case 'infirmary':
      return near('barracks');
    case 'barracks':
      return near('infirmary');
    case 'sensor':
      return placeFloor(place) === 0;
    case 'post':
      return place % BASE_COLS === 0 && placeFloor(place) > 0;
    case 'generator':
      return near('boiler'); // п66.2: біля «Котельні» — ще +5 кр. за добу
    case 'range':
    case 'forge':
    case 'lab':
      return false; // без бонусу сусідства
  }
}

// п25.6: місце нового приміщення бота — вільне (і не під будівництвом), з бонусом сусідства першим, далі —
// глибше (більший номер місця: перший поверх лишається «Радарній» і «Котельні»); вільних немає — undefined.
export function botPlace(plan: BasePlan, kind: RoomKind): number | undefined {
  let best: number | undefined;
  let bestBonus = false;
  plan.places.forEach((r, place) => {
    if (r !== null || plan.build?.place === place) return;
    const bonus = botPlaceBonus(plan, place, kind);
    if (best === undefined || (bonus && !bestBonus) || (bonus === bestBonus && place > best)) {
      best = place;
      bestBonus = bonus;
    }
  });
  return best;
}

// п25.6 (ADR-0212): план бази бота — перше невиконане замовлення політики `base`: покращення приміщення того самого
// рангу (замовлення й приміщення виду — за рівнем, вищий першим) чи нове на botPlace; одне будівництво за раз; замовлення, якого зараз не можна (немає алхіміка, рівень II
// «Лабораторії» без протоколу, немає місця), пропускається; на наступне бракує грошей з резервом — чекати.
export function partyBotBaseStep(party: Party, policy: PartyBotPolicy): void {
  if (!policy.base || party.base.build !== null) return;
  const orders = policy.base;
  for (let i = 0; i < orders.length; i++) {
    const o = orders[i];
    // аудит PR #579: замовлення виду й приміщення зіставляються за рівнем (вищий — першим; рівний — за порядком у
    // політиці й за місцем), а не за місцем: інакше друге приміщення на місці з меншим номером «забирало» замовлення
    // вищого рівня і бот будував зайвий рівень II
    const rank = orders.filter((x, j) => x.kind === o.kind && (x.level > o.level || (x.level === o.level && j < i))).length;
    const room = roomsOf(party.base, o.kind)
      .sort((a, b) => b.level - a.level || a.place - b.place)
      .at(rank);
    if (room !== undefined && room.level >= o.level) continue;
    if (o.kind === 'alchemy' && !party.research.scientists.some((s) => s.spec === 'alchemist')) continue;
    const place = room !== undefined ? room.place : botPlace(party.base, o.kind);
    if (place === undefined) continue;
    const price = buildPrice(party.base, party.research, place, o.kind, party.campaign.preset);
    if (price === undefined) continue;
    if (party.econ.money - price < buildReserve(party, policy)) return;
    startBuild(party.econ, party.research, party.base, place, o.kind, party.campaign.preset);
    return;
  }
}

// п22.8: чи вже покриває спорядження бійця витратник казана (еліксир = стимулятор + щит).
function brewCovered(eq: SoldierEquipment | undefined, id: BrewItemId): boolean {
  if (!eq) return false;
  if (id === 'smoke') return !!eq.smoke; // п29.11: еліксир шашки не містить
  if (eq.elixir) return true;
  return id === 'elixir' ? !!(eq.stim || eq.shield) : !!eq[id];
}

// п22.8: дефіцит витратника казана — бійці загону (перші botSquadSize боєготових), яких він не
// покриває, мінус склад (варять лише з порожнім казаном — порцій у черзі немає).
function brewDeficit(party: Party, policy: PartyBotPolicy, id: BrewItemId): number {
  const squad = readySoldiers(party.roster).slice(0, botSquadSize(party, policy));
  const lacking = squad.filter((s) => !brewCovered(party.workshop.equipped[s.id], id)).length;
  return Math.max(0, lacking - party.workshop.store[id]);
}

// п22.8 (ADR-0190): варіння — казан порожній, перший рецепт політики, який штат може зварити, з
// дефіцитом у загоні, трофеями (резерв ключових протоколів) і грошима з резервом найму (hireReserve).
export function partyBotBrewStep(party: Party, policy: PartyBotPolicy): void {
  if (!policy.brew || party.workshop.brew.length > 0) return;
  for (const id of policy.brew) {
    if (!canBrew(party.research, party.base, id) || brewDeficit(party, policy, id) <= 0) continue;
    const cost = WORKSHOP_CATALOG[id].trophies;
    // трофей «чемпіон» — поза TROPHY_KINDS, тож спершу наявність усіх трофеїв (як missingTrophies у brewItem)
    if (missingTrophies(party.research.trophies, cost) !== undefined || !trophiesAfford(party, policy, cost)) continue;
    if (party.econ.money - presetPrice(WORKSHOP_CATALOG[id].cost, party.campaign.preset) < policy.hireReserve) continue;
    brewItem(party.econ, party.workshop, party.research, party.base, id, party.campaign.preset);
    return;
  }
}

// п75.6 (ADR-0352 п. 7): чи дасть виріб щось цьому бійцеві — «Вибухова суміш» діє лише з гранатою чи «Громом».
function lootFits(party: Party, soldier: Unit, id: LootItemId): boolean {
  const eq = equipmentOf(party.workshop, soldier.id);
  return id !== 'fuse' || eq?.grenade === true || eq?.weapon === 'launcher';
}

// п75.6 (ADR-0352 п. 5–10): вироби зі здобичі — загонові (перші botSquadSize боєготових), один на бійця. Спершу зняти
// виріб, що бійцеві вже нічого не дає (змінив зброю), далі видати зі складу перший за пріоритетом, що пасує; кому не
// дісталось — замовити перший за пріоритетом, на який вистачає трофеїв (резерв ключових протоколів) і грошей з
// резервом найму. Одне замовлення за раз, лише з порожньою чергою «Кузні».
export function partyBotLootStep(party: Party, policy: PartyBotPolicy): void {
  if (!policy.loot) return;
  const { workshop } = party;
  const worn = (s: Unit): LootItemId | undefined => equipmentOf(workshop, s.id)?.loot;
  const squad = squadOf(party, policy);
  for (const s of squad) {
    const old = worn(s);
    if (old !== undefined && !lootFits(party, s, old)) unequipItem(workshop, s, old);
  }
  for (const s of squad) {
    const id = worn(s) === undefined ? policy.loot.find((k) => workshop.store[k] > 0 && lootFits(party, s, k)) : undefined;
    if (id !== undefined) equipItem(workshop, s, id);
  }
  if (workshop.queue.length > 0) return;
  const bare = squad.filter((s) => worn(s) === undefined);
  const next = policy.loot.find(
    (id) =>
      bare.some((s) => lootFits(party, s, id)) &&
      trophiesAfford(party, policy, WORKSHOP_CATALOG[id].trophies) &&
      party.econ.money - forgeCost(party, WORKSHOP_CATALOG[id].cost) >= policy.hireReserve
  );
  if (next !== undefined) orderItem(party.econ, workshop, party.research, next, party.campaign.preset, party.base, party.campaign.regions);
}

// п18.6 (ADR-0158): чи вистачає трофеїв на предмет цеху з резервом незапущених ключових
// протоколів політики (reserveTrophies) — бот не витрачає гончаків «Анатомії» на заряди.
function trophiesAfford(party: Party, policy: PartyBotPolicy, cost: TrophyCost | undefined): boolean {
  if (!cost) return true;
  const r = party.research;
  const keep: TrophyCost = {};
  if (policy.reserveTrophies) {
    for (const pid of policy.projects) {
      const need = PROJECT_CATALOG[pid].trophies;
      if (!need || r.completed.includes(pid) || r.active.some((p) => p.id === pid)) continue;
      for (const k of TROPHY_KINDS) keep[k] = (keep[k] ?? 0) + (need[k] ?? 0);
    }
  }
  // тип, якого предмет не просить, не перевіряється (резерв голема й ока заряду не стосується)
  return TROPHY_KINDS.every((k) => (cost[k] ?? 0) === 0 || (r.trophies[k] ?? 0) - (keep[k] ?? 0) >= (cost[k] ?? 0));
}

export interface MissionStepInfo {
  launched: boolean;
  outcome: 'перемога' | 'поразка' | 'евакуйовано' | null;
  lost: number; // загиблі (перма-смерть)
  evacuated: number; // Т.76: евакуйовані цієї місії (і при перемозі — частковий відступ)
  wounded: number; // поранені → лікарня
}

// Крок тактичних місій: перший кандидат missionTargets (приземлений/збитий),
// боєготових — на повний загін. Бій — синхронний autoBattle (ai-bot.ts, патерн
// DemoSteps); час геосцени на бій не тікає (mission.ts). Результат — у ростер
// (лікарня/перма-смерть, squad.ts) і геосцену; премія — з пресетом партії
// (критерій П8.5.3, прецедент battle.ts П8.4a). П11.8: витратники загону —
// копія екіпірування в бій (deployConsumables) і розрахунок після
// (settleConsumables + removeLostEquipment, дзеркало finish у ui/battle.ts).
// Без екіпірованих витратників items не передається — бій байт-у-байт
// як до П11.8 (критерій П11.8.2). Одна місія за крок.
export function partyBotMissionStep(party: Party, policy: PartyBotPolicy): MissionStepInfo {
  const info: MissionStepInfo = { launched: false, outcome: null, lost: 0, wounded: 0, evacuated: 0 };
  if (!policy.missions) return info;
  if (party.campaign.status !== 'триває') return info; // п18.3: кінець партії — місій немає (gameOver у main.ts)
  const size = botSquadSize(party, policy); // п22.4: 3–5 за протоколами
  if (readySoldiers(party.roster).length < size) return info;
  // Т.22 (ADR-0089): запобіжник останнього загону — без грошей на найм
  // останні боєготові в бій не йдуть (розгром був би банкрутством).
  if (missionRisksBankruptcy(party.econ, party.roster, size, party.campaign.preset, party.campaign.regions, hireCutPct(party.base)))
    return info;
  const target = missionTargets(party.geo).at(0);
  if (!target) return info;
  const squad = missionSquad(party.roster, size);
  const consumables = deployConsumables(party.workshop, squad);
  const roles = deployRoles(party.roster, squad); // п16.3: ролі загону; без ролей — бій як до п16.3
  const doctrine = deployDoctrine(party.campaign, squad, roles, consumables); // п30.3 (ADR-0248)
  const hasItems = Object.keys(consumables).length > 0;
  const mission = createMission(party.geo, target.id, {
    squad,
    ...(hasItems ? { items: consumables } : {}),
    ...(roles ? { roles } : {}),
    ...(doctrine ? { doctrine } : {}),
    threat: party.campaign.threat, // п18.3 (ADR-0153 п. 14): склад ворогів за загрозою
    preset: party.campaign.preset, // п26.6 (ADR-0218): фланг ворога за пресетом
    ngEnemies: bonusEnemies(party), // п33.2: щабель НГ+; п33.3: «Тримати місто»
  });
  const battle = autoBattle(
    mission.state,
    undefined,
    policy.evac,
    holdMode(policy, policy.hold === 'all'),
    policy.scout === true,
    policy.tactics
  ); // ліміт півходів — рідкісний тупик
  // Т.76: «евакуйовано» — НЛО лишається, премії немає (completeMission); тупик — поразка, як і раніше.
  const outcome: 'перемога' | 'поразка' | 'евакуйовано' =
    battle.outcome === 'перемога' ? 'перемога' : battle.outcome === 'евакуйовано' ? 'евакуйовано' : 'поразка';
  completeMission(party.geo, mission.briefing.probeId, outcome);
  awardTrophies(party.research, mission.state, outcome, trophyMult(party.campaign)); // п18.2 (ADR-0153 п. 9): трофеї лише за перемогу
  const aftermath = applyMissionResult(party.roster, mission.state, healPct(party.base), rangeXp(party.base));
  assignBotRoles(party.roster); // п16.3 (ADR-0147 п. 12): роль кожному, хто дослужився до «Боєць»
  assignBotBranches(party.roster); // п22.2 (ADR-0182 п. 7): гілки «Сержанта» і «Ветерана»
  removeLostEquipment(party.workshop, aftermath.lost); // броня й око — на склад (ADR-0091)
  settleConsumables(party.workshop, aftermath.survivors, mission.state.items); // витратники (П11.4)
  if (outcome === 'перемога') {
    creditMissionBonus(party.econ, mission.briefing.kind, party.campaign.preset);
  }
  info.launched = true;
  info.outcome = outcome;
  info.lost = aftermath.lost.length;
  info.wounded = aftermath.wounded.length;
  info.evacuated = mission.state.evacuated?.length ?? 0;
  return info;
}

// п23.8 (ADR-0199; ADR-0192 п. 20): місія інциденту бот-гравцем — ті самі умови, що й місія зонда (повний
// загін, запобіжник останнього загону, ADR-0089); інцидент — з найближчим кінцем вікна (рівні — порядок
// переліку). Мапа, склад, цивільні й якір — createIncidentMission; наслідки — completeIncident і премія
// за перемогу (дзеркало finish у ui/battle.ts). Без поля політики incidents — нічого.
export function partyBotIncidentStep(party: Party, policy: PartyBotPolicy): MissionStepInfo {
  const info: MissionStepInfo = { launched: false, outcome: null, lost: 0, wounded: 0, evacuated: 0 };
  if (!policy.missions || policy.incidents !== true) return info;
  if (party.campaign.status !== 'триває') return info;
  const list = party.campaign.incidents.list;
  if (list.length === 0) return info;
  const size = botSquadSize(party, policy);
  if (readySoldiers(party.roster).length < size) return info;
  if (missionRisksBankruptcy(party.econ, party.roster, size, party.campaign.preset, party.campaign.regions, hireCutPct(party.base)))
    return info;
  // п30.4 (ADR-0249; ADR-0246 п. 15): пара (спільне вікно) — район нижчої довіри; нічия — порядок переліку
  // аудит PR #625 (2): район, що вийшов, — останнім (довіра там не змінюється, перемога не дає нічого)
  const trust = (r: RegionId): number => (party.campaign.regions[r].out ? Infinity : party.campaign.regions[r].trust);
  const target = [...list].sort((a, b) => a.expiresAt - b.expiresAt || trust(a.region) - trust(b.region))[0];
  const reward = policy.incidentReward ?? botIncidentReward(party, policy, target.region);
  const squad = missionSquad(party.roster, size);
  const consumables = deployConsumables(party.workshop, squad);
  const roles = deployRoles(party.roster, squad);
  const doctrine = deployDoctrine(party.campaign, squad, roles, consumables); // п30.3 (ADR-0248)
  const mission = createIncidentMission(party.geo, party.campaign.incidents, target.id, {
    squad,
    ...(Object.keys(consumables).length > 0 ? { items: consumables } : {}),
    ...(roles ? { roles } : {}),
    ...(doctrine ? { doctrine } : {}),
    threat: party.campaign.threat,
    preset: party.campaign.preset, // п26.6 (ADR-0218)
    ngEnemies: bonusEnemies(party), // п33.2: щабель НГ+; п33.3: «Тримати місто»
  });
  startIncident(party.campaign.incidents, party.geo.log, target.id, party.geo.minute); // п30.4: пара — другий пропущено
  // до п37.4 — без дозору в усіх інцидентах: тримаючи позицію, загін не йшов ні до якоря, ні назустріч цивільним (поразка);
  // з п37.4 дозор — лише в типах `incidentHold` («Якір», «Ескорт» — голі бої й загиблі, docs/reports/p37.4-bot.md);
  // виміри ADR-0199 — з дозором ≈ 20 % перемог, без нього ≈ 93 % (до п37.2: з п37.2 «Порятунок» з дозором без тупиків —
  // голі бої 69,1 % проти 78,8 % без дозору, docs/reports/p37.2-bot.md)
  const hold = holdMode(policy, policy.incidentHold?.includes(target.type) === true); // п37.4 (231 (а))
  const battle = autoBattle(mission.state, undefined, policy.evac, hold, policy.scout === true, policy.tactics);
  const outcome: 'перемога' | 'поразка' | 'евакуйовано' =
    battle.outcome === 'перемога' ? 'перемога' : battle.outcome === 'евакуйовано' ? 'евакуйовано' : 'поразка';
  completeIncident(party.campaign.incidents, party.geo.log, target.id, outcome, party.geo.minute, reward);
  awardTrophies(party.research, mission.state, outcome, trophyMult(party.campaign) * rewardTrophyMult(reward));
  const aftermath = applyMissionResult(party.roster, mission.state, healPct(party.base), rangeXp(party.base));
  assignBotRoles(party.roster);
  assignBotBranches(party.roster);
  removeLostEquipment(party.workshop, aftermath.lost);
  settleConsumables(party.workshop, aftermath.survivors, mission.state.items);
  if (outcome === 'перемога' && rewardPremium(reward)) creditIncidentBonus(party.econ, party.campaign.preset);
  info.launched = true;
  info.outcome = outcome;
  info.lost = aftermath.lost.length;
  info.wounded = aftermath.wounded.length;
  info.evacuated = (mission.state.evacuated ?? []).filter((u) => u.civilian !== true).length; // 228 (б): цивільні — не бійці
  return info;
}

// п30.4 (ADR-0249; ADR-0246 п. 15 «нагорода — за станом каси», правило агента): «довіра» — район без бонусу високої
// довіри, якому +10 його не поверне (TRUST_BONUS_MIN); «трофеї» — протоколу політики бракує трофеїв, а грошей не менше
// за резерв будівництва (найм повного загону + hireReserve); інакше «премія».
export function botIncidentReward(party: Party, policy: PartyBotPolicy, region: RegionId): IncidentReward {
  const regions = party.campaign.regions;
  // аудит PR #625 (2): району, що вийшов, довіра не росте (regionsTick) — «довіра» нічого б не дала
  if (!regions[region].out && !bonusActive(regions, region) && regions[region].trust + TRUST_INCIDENT_WON < TRUST_BONUS_MIN)
    return 'довіра';
  // перший за пріоритетом протокол, який бот ще не почав і може почати (передумова виконана)
  const r = party.research;
  const next = policy.projects.find((id) => {
    const def = PROJECT_CATALOG[id];
    return (
      !r.completed.includes(id) &&
      !r.active.some((x) => x.id === id) &&
      (def.prerequisite === undefined || r.completed.includes(def.prerequisite))
    );
  });
  const lacks = next !== undefined && missingTrophies(r.trophies, PROJECT_CATALOG[next].trophies) !== undefined;
  if (lacks && party.econ.money >= buildReserve(party, policy)) return 'трофеї';
  return 'премія';
}

// п18.4 (ADR-0156): бій кампанії авто-боєм — розрахунок ростеру, складу і трофеїв, як у місії
// (без премії); евакуацію політика бота може вмикати лише там, де є зона (брама).
function botCampaignBattle(
  party: Party,
  policy: PartyBotPolicy,
  make: (p: Party, o: { squad: ReturnType<typeof missionSquad> }) => Mission,
  final = make === createGateMission, // п27.4: «Серце» — фінал, як Брама (policy.hold 'gate')
  anchor = false // п27.4: бій «Якоря» — без дозору, як інцидент (тримаючи позицію, загін до якоря не йде)
): { mission: Mission; outcome: 'перемога' | 'поразка' | 'евакуйовано'; lost: number; wounded: number } {
  const squad = missionSquad(party.roster, Math.min(botSquadSize(party, policy), readySoldiers(party.roster).length));
  const consumables = deployConsumables(party.workshop, squad);
  const roles = deployRoles(party.roster, squad);
  const doctrine = deployDoctrine(party.campaign, squad, roles, consumables); // п30.3 (ADR-0248)
  const mission = make(party, {
    squad,
    ...(Object.keys(consumables).length > 0 ? { items: consumables } : {}),
    ...(roles ? { roles } : {}),
    ...(doctrine ? { doctrine } : {}),
  });
  const hold = !anchor && (policy.hold === 'all' || (policy.hold === 'gate' && final));
  const battle = anchor
    ? autoBattle(mission.state, undefined, policy.evac, false, policy.scout === true, policy.tactics)
    : autoBattle(mission.state, undefined, policy.evac, holdMode(policy, hold), policy.scout === true, policy.tactics);
  const outcome: 'перемога' | 'поразка' | 'евакуйовано' =
    battle.outcome === 'перемога' ? 'перемога' : battle.outcome === 'евакуйовано' ? 'евакуйовано' : 'поразка';
  awardTrophies(party.research, mission.state, outcome, trophyMult(party.campaign));
  const aftermath = applyMissionResult(party.roster, mission.state, healPct(party.base), rangeXp(party.base));
  assignBotRoles(party.roster);
  assignBotBranches(party.roster);
  removeLostEquipment(party.workshop, aftermath.lost);
  settleConsumables(party.workshop, aftermath.survivors, mission.state.items);
  return { mission, outcome, lost: aftermath.lost.length, wounded: aftermath.wounded.length };
}

export interface CampaignBattleInfo {
  fought: boolean; // штурм відбувся (зокрема програний без бою) / фінал зіграно
  outcome: 'перемога' | 'поразка' | 'евакуйовано' | null;
  lost: number;
  wounded: number;
}

// п18.4 (ADR-0153 п. 16): штурм бази — одразу, як у застосунку (main.ts startPendingAssault):
// загін до 3 боєготових (без запобіжника останнього загону — штурм не обирають), без боєготових —
// програно без бою. Один штурм за крок.
export function partyBotAssaultStep(party: Party, policy: PartyBotPolicy): CampaignBattleInfo {
  const info: CampaignBattleInfo = { fought: false, outcome: null, lost: 0, wounded: 0 };
  if (party.campaign.status !== 'триває' || !party.campaign.assaultPending) return info;
  info.fought = true;
  if (readySoldiers(party.roster).length === 0) {
    completeAssault(party, 'поразка');
    info.outcome = 'поразка';
    return info;
  }
  const b = botCampaignBattle(party, policy, createAssault);
  const outcome = b.outcome === 'перемога' ? 'перемога' : 'поразка'; // евакуації в штурмі немає
  completeAssault(party, outcome);
  return { fought: true, outcome, lost: b.lost, wounded: b.wounded };
}

// п18.4 (ADR-0153 п. 17, 19): фінал — щойно брама відкрита і загін повний; п18.6 (ADR-0158):
// з gateMinRanked — ще й коли в загоні (missionSquad, ветерани перші) стільки бійців від «Боєць».
export function partyBotGateStep(party: Party, policy: PartyBotPolicy): CampaignBattleInfo {
  const info: CampaignBattleInfo = { fought: false, outcome: null, lost: 0, wounded: 0 };
  if (!policy.missions || !gateOpen(party)) return info;
  const size = botSquadSize(party, policy); // п22.4
  if (readySoldiers(party.roster).length < size) return info;
  if (policy.gateMinRanked !== undefined) {
    const squad = missionSquad(party.roster, size);
    // п22.8 (ADR-0190): поріг росте з загоном — gateMinRanked на базовий загін + місця понад базовий
    const need = Math.min(size, policy.gateMinRanked + squadSize(party.research) - BASE_SQUAD_SIZE);
    if (squad.filter((u) => rankOf(careerOf(party.roster, u.id)?.xp ?? 0) >= 1).length < need) return info;
  }
  const b = botCampaignBattle(party, policy, createGateMission);
  completeGate(party, b.outcome);
  return { fought: true, outcome: b.outcome, lost: b.lost, wounded: b.wounded };
}

// п27.4 (ADR-0223): готовність загону до бою другої мети — ті самі умови, що й Брами (повний загін, gateMinRanked).
function finalSquadReady(party: Party, policy: PartyBotPolicy): boolean {
  const size = botSquadSize(party, policy);
  if (readySoldiers(party.roster).length < size) return false;
  if (policy.gateMinRanked === undefined) return true;
  const squad = missionSquad(party.roster, size);
  const need = Math.min(size, policy.gateMinRanked + squadSize(party.research) - BASE_SQUAD_SIZE);
  return squad.filter((u) => rankOf(careerOf(party.roster, u.id)?.xp ?? 0) >= 1).length >= need;
}

// п27.4 (ADR-0223): печать другої мети — перший доступний район у порядку REGION_IDS, загін — як до Брами.
export function partyBotSealStep(party: Party, policy: PartyBotPolicy): CampaignBattleInfo {
  const info: CampaignBattleInfo = { fought: false, outcome: null, lost: 0, wounded: 0 };
  if (!policy.missions) return info;
  const region = REGION_IDS.find((id) => sealOpen(party, id));
  if (region === undefined || !finalSquadReady(party, policy)) return info;
  const b = botCampaignBattle(
    party,
    policy,
    (p, o) => createSealMission(p.geo, region, { ...o, threat: p.campaign.threat, preset: p.campaign.preset, ngEnemies: bonusEnemies(p) }),
    false,
    true
  );
  completeSeal(party, region, b.outcome);
  return { fought: true, outcome: b.outcome, lost: b.lost, wounded: b.wounded };
}

// п27.4 (ADR-0223): «Серце Розриву» — щойно відкрите і загін готовий, як Брама.
export function partyBotHeartStep(party: Party, policy: PartyBotPolicy): CampaignBattleInfo {
  const info: CampaignBattleInfo = { fought: false, outcome: null, lost: 0, wounded: 0 };
  if (!policy.missions || !heartOpen(party) || !finalSquadReady(party, policy)) return info;
  const b = botCampaignBattle(party, policy, createHeartMission, true);
  completeHeart(party, b.outcome);
  return { fought: true, outcome: b.outcome, lost: b.lost, wounded: b.wounded };
}

// п30.10 (ADR-0255): вилазка третьої мети — щойно доступна і загін готовий (умови Брами). Дозор — за політикою, як
// у звичайній місії: у CAMPAIGN_POLICY (`hold: 'all'`) — з «Позицією» (аудит PR #631: без неї «норма» — 59,6 % замість 83,0 %).
export function partyBotSortieStep(party: Party, policy: PartyBotPolicy): CampaignBattleInfo & { over: number } {
  const info = { fought: false, outcome: null, lost: 0, wounded: 0, over: 0 };
  if (!policy.missions || !sortieOpen(party) || !finalSquadReady(party, policy)) return info;
  const b = botCampaignBattle(party, policy, createSortieMission);
  const turns = sortieTurns(b.mission.state);
  completeSortie(party, b.outcome, turns);
  return { fought: true, outcome: b.outcome, lost: b.lost, wounded: b.wounded, over: sortieOver(turns) };
}

// п30.10 (ADR-0255): фінал «джерело Голосу» — щойно відкритий і загін готовий, як «Серце».
export function partyBotFinaleStep(party: Party, policy: PartyBotPolicy): CampaignBattleInfo & { over: number } {
  const info = { fought: false, outcome: null, lost: 0, wounded: 0, over: 0 };
  if (!policy.missions || !finaleOpen(party) || !finalSquadReady(party, policy)) return info;
  const b = botCampaignBattle(party, policy, createFinaleMission, true);
  const turns = sortieTurns(b.mission.state);
  completeFinale(party, b.outcome, turns);
  // ходи понад ліміт дорожчають лише в програному фіналі (перемога — кінець кампанії, completeFinale їх не пише)
  const over = b.outcome === 'перемога' ? 0 : sortieOver(turns);
  return { fought: true, outcome: b.outcome, lost: b.lost, wounded: b.wounded, over };
}

// п36.9 (ADR-0270 «Бот»): «Обряд» «Зради в місті» — щойно є і загін повний (без перевірки банкрутства інциденту: премії
// немає). Бій — зачистка, як місія зонда: дозор — за політикою (`hold`). Склад — культ (місія).
export function partyBotRiteStep(party: Party, policy: PartyBotPolicy): CampaignBattleInfo {
  const info: CampaignBattleInfo = { fought: false, outcome: null, lost: 0, wounded: 0 };
  const rite = party.campaign.betrayal?.rite;
  if (!policy.missions || party.campaign.status !== 'триває' || rite === undefined) return info;
  const size = botSquadSize(party, policy);
  if (readySoldiers(party.roster).length < size) return info;
  const b = botCampaignBattle(party, policy, (p, o) =>
    createRiteMission(p.geo, rite.region, { ...o, threat: p.campaign.threat, preset: p.campaign.preset, ngEnemies: bonusEnemies(p) })
  );
  completeRite(party, b.outcome);
  return { fought: true, outcome: b.outcome, lost: b.lost, wounded: b.wounded };
}

// п36.9 (ADR-0270 «Бот»): фінал «Зірвати ритуал» — щойно відкритий і загін готовий (умови Брами). Без дозору: тримаючи
// позицію, загін до кіл не йде; до кола боєць іде сам (sabotageStep у ai-bot.ts — найближче незруйноване коло).
export function partyBotRitualStep(party: Party, policy: PartyBotPolicy): CampaignBattleInfo {
  const info: CampaignBattleInfo = { fought: false, outcome: null, lost: 0, wounded: 0 };
  const traitor = party.campaign.betrayal?.traitor;
  if (!policy.missions || traitor === undefined || !betrayalFinaleOpen(party) || !finalSquadReady(party, policy)) return info;
  const b = botCampaignBattle(
    party,
    policy,
    (p, o) =>
      createRitualMission(p.geo, traitor, betrayalFinaleTurns(p.campaign.preset), {
        ...o,
        threat: p.campaign.threat,
        preset: p.campaign.preset,
        ngEnemies: bonusEnemies(p),
      }),
    false,
    true
  );
  completeBetrayalFinale(party, b.outcome);
  return { fought: true, outcome: b.outcome, lost: b.lost, wounded: b.wounded };
}

// п40.5 (ADR-0277 «Бот»): «Штурм району» — щойно є і загін повний, як інцидент. Дозор: «оборона» є в `incidentHold`
// політики — за `policy.hold` (botCampaignBattle), інакше без дозору; у CAMPAIGN_POLICY «Оборони» там немає — без дозору,
// як інцидент «Оборона» (тримаючи позицію, загін генератор не прикриває). Надбавки — НГ+ і облоги, як launchStorm.
export function partyBotStormStep(party: Party, policy: PartyBotPolicy): CampaignBattleInfo {
  const info: CampaignBattleInfo = { fought: false, outcome: null, lost: 0, wounded: 0 };
  const storm = party.campaign.siege?.storm;
  if (!policy.missions || !siegeActive(party.campaign) || storm === undefined) return info;
  const size = botSquadSize(party, policy);
  if (readySoldiers(party.roster).length < size) return info;
  const b = botCampaignBattle(
    party,
    policy,
    (p, o) =>
      createStormMission(p.geo, storm.region, {
        ...o,
        threat: p.campaign.threat,
        preset: p.campaign.preset,
        ngEnemies: bonusEnemies(p) + siegeEnemies(p.campaign, geoDay(p.geo)),
      }),
    false,
    policy.incidentHold?.includes('оборона') !== true
  );
  completeStorm(party, b.outcome);
  return { fought: true, outcome: b.outcome, lost: b.lost, wounded: b.wounded };
}

// п40.5 (ADR-0277 «Бот»): «Остання оборона» — щойно відкрита, штурм бази не чекає і загін готовий (умови Брами); бій —
// як штурм бази (дозор за політикою). Евакуації немає: не перемога — поразка. На відміну від штурму бази (б'ється одразу
// будь-яким складом) бот чекає повного загону: «Останню оборону» гравець запускає сам, як фінали; зависнути не може —
// пропущені штурми районів (+10 загрози щодоби) ведуть до поразки (probe: горизонт 0 %).
export function partyBotLastStandStep(party: Party, policy: PartyBotPolicy): CampaignBattleInfo {
  const info: CampaignBattleInfo = { fought: false, outcome: null, lost: 0, wounded: 0 };
  if (!policy.missions || party.campaign.assaultPending === true || !lastStandOpen(party) || !finalSquadReady(party, policy)) return info;
  const b = botCampaignBattle(party, policy, createLastStand);
  const outcome = b.outcome === 'перемога' ? 'перемога' : 'поразка';
  completeLastStand(party, outcome);
  return { fought: true, outcome, lost: b.lost, wounded: b.wounded };
}

// П8.5: зіграти повну партію бот-гравцем і зібрати метрики. Порядок фаз тіка —
// partyTick (main.ts) + рішення гравця між тіками; перехоплення — порядок
// simulateInterceptCampaign (intercept-bot.ts). Завершення (п18.3): поразка за загрозою
// чи перемога (campaignTick), банкрутство (isBankrupt) або горизонт maxDays
// (для коротких смоук-симуляцій). Детермінізм (ADR-0003): без власного RNG,
// сід + пресет + політика = байт-у-байт той самий результат.
// eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
export function simulateParty(seed: number, preset: DifficultyPreset = DEFAULT_PRESET, opts: SimulatePartyOptions = {}): PartySimResult {
  const policy = opts.policy ?? DEFAULT_PARTY_POLICY;
  const maxDays = opts.maxDays ?? PARTY_HORIZON_DAYS;
  const party = opts.start ?? createParty(seed, preset);
  const incSeed = opts.incidents === true ? seed : undefined; // п23.4: поява інцидентів — з опцією
  const res: PartySimResult = {
    seed,
    preset,
    policy: policy.name,
    outcome: 'триває',
    endDay: 0,
    ticks: 0,
    score: { probesShotDown: 0, missionsWon: 0, veteransAlive: 0, moneyLeft: 0, total: 0 },
    missionsLaunched: 0,
    missionsWon: 0,
    missionsLost: 0,
    missionsEvacuated: 0,
    soldiersEvacuated: 0,
    hiredTotal: 0,
    hireSpent: 0,
    soldiersLost: 0,
    soldiersWounded: 0,
    launches: 0,
    engagements: 0,
    shotDown: 0,
    repairs: 0,
    repairSpent: 0,
    repairsWhenPoor: 0,
    moneyByDay: [],
    readyByDay: [],
    scientistsHired: 0,
    scientistsFired: 0,
    salaryShortfallDays: 0,
    salarySpent: 0,
    projectSpent: 0,
    workshopSpent: 0,
    projectsCompleted: 0,
    completedProjects: [],
    workshopProduced: 0,
    equippedItems: 0,
    scientistsByDay: [],
    assaults: 0,
    assaultsLost: 0,
    gateAttempts: 0,
    sortiesFought: 0,
    sortiesOver: 0,
    finaleAttempts: 0,
    ritesFought: 0,
    ritesWon: 0,
    ritesMissed: 0,
    ritualAttempts: 0,
    stormsFought: 0,
    stormsWon: 0,
    stormsMissed: 0,
    lastStandAttempts: 0,
    incidentsSpawned: 0,
    incidentsLaunched: 0,
    incidentsWon: 0,
    incidentsMissed: 0,
  };
  // п33.6 (аудит PR #695): курсори — від довжини журналів, тож зі `start` метрики рахують лише нові події
  // (у createParty журнали порожні — 0, як досі)
  let icCursor = party.intercept.log.length; // курсор журналу перехоплень (метрики — з нових подій)
  let econCursor = party.econ.log.length; // курсор журналу економіки
  let researchCursor = party.research.log.length; // П11.8: курсор журналу науки
  let workshopCursor = party.workshop.log.length; // П11.8: курсор журналу цеху
  let lastDay = geoDay(party.geo);
  let geoCursor = party.geo.log.length; // п23.8: курсор журналу геосцени (метрики інцидентів)

  for (let t = 0; t < maxDays * TICKS_PER_DAY; t++) {
    // Фаза 1: рішення перехоплень + погоня/ремонт (порядок intercept-bot.ts).
    partyBotInterceptStep(party, policy.intercept);
    interceptTick(party.intercept, party.geo);
    partyBotAirBattle(party, policy.intercept); // п19.6: бій — до кінця, поки час стоїть
    repairTick(party.intercept, party.geo);
    for (const e of party.intercept.log.slice(icCursor)) {
      if (e.type === 'intercept_start') res.launches += 1;
      if (e.type === 'intercept_engage') res.engagements += 1;
      if (e.type === 'probe_shot_down') res.shotDown += 1;
      if (e.type === 'fighter_repair_start') res.repairs += 1;
      if (e.type === 'intercept_aborted' && e.reason === 'fighter_damaged') {
        // Гроші міряємо в мить події — до дотації цієї доби (семантика intercept-bot.ts).
        if (party.econ.money < FIGHTER_REPAIR_COST) res.repairsWhenPoor += 1;
      }
      // п69.4: ведучий ланки з 0 HP виходить подією `wing_lead_out` (ADR-0332 кандидатне 6) — той самий лічильник
      if (e.type === 'wing_lead_out' && party.econ.money < FIGHTER_REPAIR_COST) res.repairsWhenPoor += 1;
    }
    icCursor = party.intercept.log.length;

    // Фаза 2: тік партії — той самий порядок, що partyTick (main.ts, П8.4a);
    // П11.8: researchTick/workshopTick додано дзеркально partyTick — без
    // вчених і замовлень no-op (критерій П11.8.2).
    // п18.2 (ADR-0153 п. 12); п23.2 (ADR-0193): бонус «Шпилі» і сенсори ангарів
    // п25.2 (ADR-0208): «Радарна» — радар вузла (sensorRadar), як partyTick у main.ts
    advanceTime(
      party.geo,
      1,
      sensorRadar(radarRange(party.research, party.campaign.regions), party.base),
      hangarSensors(party.intercept, party.geo)
    );
    const day0 = party.econ.lastAllowanceDay;
    economyTick(party.econ, party.geo, party.campaign.preset, totalTrust(party.campaign.regions), allowancePct(party.campaign)); // п19.2, п30.2
    creditGenerators(party.econ, party.base, day0); // п66.2 (ADR-0327): «Ефірний генератор» — як partyTick
    researchTick(party.research, party.econ, party.geo, party.campaign.preset, salaryPct(party.campaign));
    workshopTick(party.workshop, party.intercept, party.geo, party.base); // п25.2: черги варіння «Алхімічних»
    baseTick(party.base, party.research, party.roster, party.campaign.preset); // п25.2: будівництво — як partyTick
    hospitalTick(party.roster);
    // п18.3 (аудит PR #514): загроза — наприкінці тіку, до рішень гравця, як partyTick у main.ts:
    // склад місії цього тіку бачить події доби й відльотів цього тіку; поразка — місій немає.
    campaignTick({ geo: party.geo, roster: party.roster, econ: party.econ, seed: incSeed }, party.campaign);
    // Фаза 2.2 (п27.2, ADR-0221): сюжетні картки — після загрози, до рішень гравця (як partyTick у main.ts);
    // вибір бота — лише з полем політики `story`.
    storyTick(party, party.story);
    if (policy.story) botStoryStep(party, party.story, policy.story);
    if (opts.until?.(party) === true) {
      res.ticks = t + 1;
      break;
    }

    // Фаза 2.5 (п18.4): штурм бази — до рішень гравця, як startPendingAssault у partyTick.
    const a = partyBotAssaultStep(party, policy);
    if (a.fought) {
      res.assaults += 1;
      if (a.outcome !== 'перемога') res.assaultsLost += 1;
      res.soldiersLost += a.lost;
      res.soldiersWounded += a.wounded;
    }

    // Фаза 3: найм (перед місіями — загін має бути повним).
    const hireCost = hirePrice(preset, party.campaign.regions, hireCutPct(party.base)); // п23.2: ціна в мить найму («Нетрі», п25.2 — «Казарма»)
    const hiredNow = partyBotHireStep(party, policy);
    res.hiredTotal += hiredNow;
    res.hireSpent += hiredNow * hireCost;

    // Фаза 3.5 (П11.8): рішення науки — вчені/проєкти/цех/екіпірування
    // (перед місією: витратники цього тика йдуть у бій).
    partyBotScienceStep(party, policy);

    // Фаза 3.8 (п18.4): фінал «Брама Розриву» — перед звичайною місією.
    const g = partyBotGateStep(party, policy);
    if (g.fought) {
      res.gateAttempts += 1;
      res.soldiersLost += g.lost;
      res.soldiersWounded += g.wounded;
    }
    // Фаза 3.9 (п27.4, ADR-0223): друга мета — печать, потім «Серце».
    for (const b of [partyBotSealStep(party, policy), partyBotHeartStep(party, policy)]) {
      if (!b.fought) continue;
      res.soldiersLost += b.lost;
      res.soldiersWounded += b.wounded;
    }
    // Фаза 3.95 (п30.10, ADR-0255): третя мета — вилазка, потім фінал.
    const sortie = partyBotSortieStep(party, policy);
    const finale = sortie.fought ? { fought: false, outcome: null, lost: 0, wounded: 0, over: 0 } : partyBotFinaleStep(party, policy); // один бій за тік
    if (sortie.fought) res.sortiesFought += 1;
    if (finale.fought) res.finaleAttempts += 1;
    for (const b of [sortie, finale]) {
      res.sortiesOver += b.over;
      res.soldiersLost += b.lost;
      res.soldiersWounded += b.wounded;
    }
    // Фаза 3.97 (п36.9, ADR-0270): «Зрада в місті» — фінал «Зірвати ритуал», інакше «Обряд» (один бій за тік).
    const ritual = partyBotRitualStep(party, policy);
    const rite = ritual.fought ? null : partyBotRiteStep(party, policy);
    if (ritual.fought) res.ritualAttempts += 1;
    if (rite?.fought) {
      res.ritesFought += 1;
      if (rite.outcome === 'перемога') res.ritesWon += 1;
    }
    for (const b of [ritual, rite]) {
      if (!b?.fought) continue;
      res.soldiersLost += b.lost;
      res.soldiersWounded += b.wounded;
    }
    // Фаза 3.98 (п40.5, ADR-0277): «Облога міста» — «Остання оборона», інакше «Штурм району» (один бій за тік).
    const stand = partyBotLastStandStep(party, policy);
    const storm = stand.fought ? null : partyBotStormStep(party, policy);
    if (stand.fought) res.lastStandAttempts += 1;
    if (storm?.fought) {
      res.stormsFought += 1;
      if (storm.outcome === 'перемога') res.stormsWon += 1;
    }
    for (const b of [stand, storm]) {
      if (!b?.fought) continue;
      res.soldiersLost += b.lost;
      res.soldiersWounded += b.wounded;
    }

    // Фаза 4: тактична місія (час геосцени заморожено — синхронний бій).
    const m = partyBotMissionStep(party, policy);
    if (m.launched) {
      res.missionsLaunched += 1;
      if (m.outcome === 'перемога') res.missionsWon += 1;
      else if (m.outcome === 'евакуйовано') res.missionsEvacuated += 1;
      else res.missionsLost += 1;
      res.soldiersEvacuated += m.evacuated;
      res.soldiersLost += m.lost;
      res.soldiersWounded += m.wounded;
    }

    // Фаза 4.5 (п23.8, ADR-0199): місія інциденту — лише якщо в тіку не було місії зонда (штурм і Брама — окремо, як і для зонда).
    const inc = m.launched ? null : partyBotIncidentStep(party, policy);
    if (inc?.launched) {
      res.incidentsLaunched += 1;
      if (inc.outcome === 'перемога') res.incidentsWon += 1;
      res.soldiersEvacuated += inc.evacuated;
      res.soldiersLost += inc.lost;
      res.soldiersWounded += inc.wounded;
    }
    for (const e of party.geo.log.slice(geoCursor)) {
      if (e.type === 'incident_spawned') res.incidentsSpawned += 1;
      if (e.type === 'incident_missed') res.incidentsMissed += 1;
      if (e.type === 'rite_missed') res.ritesMissed += 1;
      if (e.type === 'storm_missed') res.stormsMissed += 1;
    }
    geoCursor = party.geo.log.length;

    // Фаза 5: витрати з журналу економіки (spend не несе призначення —
    // розрізняємо за сумою: ремонт 50; патерн intercept-bot.ts). Найм
    // П11.8 сумою не розрізнити (hirePrice збігається з наймом вченого) —
    // hireSpent рахуємо за фактом: найняті × ціна найму в мить найму (фаза 3, п23.2).
    for (const e of party.econ.log.slice(econCursor)) {
      if (e.type === 'spend' && e.amount === FIGHTER_REPAIR_COST) res.repairSpent += e.amount;
    }
    econCursor = party.econ.log.length;

    // Фаза 5.5 (П11.8): метрики науки з журналів research/workshop — ті самі
    // курсори, що й економіка; суми витрат — за каталогами подій (призначення
    // spend не несе, суми науку/найм солдатів не завжди розрізнити за сумою).
    for (const e of party.research.log.slice(researchCursor)) {
      if (e.type === 'hire') res.scientistsHired += 1;
      if (e.type === 'salary') res.salarySpent += e.amount;
      if (e.type === 'salary_shortfall') {
        res.salaryShortfallDays += 1;
        res.scientistsFired += e.fired.length;
      }
      if (e.type === 'project_started') res.projectSpent += presetPrice(PROJECT_CATALOG[e.id].cost, preset);
      if (e.type === 'project_completed') {
        res.projectsCompleted += 1;
        res.completedProjects.push(e.id);
      }
    }
    researchCursor = party.research.log.length;
    for (const e of party.workshop.log.slice(workshopCursor)) {
      // п23.2: ціна з бонусом «Порт» — довіра між замовленням і цим підрахунком (той самий прохід) не змінюється
      if (e.type === 'order') res.workshopSpent += forgeCost(party, WORKSHOP_CATALOG[e.id].cost);
      if (e.type === 'interceptor_order') res.workshopSpent += forgeCost(party, INTERCEPTOR_COST); // п19.6
      if (e.type === 'produced') res.workshopProduced += 1;
      if (e.type === 'equip') res.equippedItems += 1;
    }
    workshopCursor = party.workshop.log.length;

    res.ticks = t + 1;
    opts.onTick?.(party, t);

    // Кінець доби — знімок кривих балансу (гроші + боєготові + штат вчених).
    const day = geoDay(party.geo);
    if (day !== lastDay) {
      res.moneyByDay.push(party.econ.money);
      res.readyByDay.push(readySoldiers(party.roster).length);
      res.scientistsByDay.push(party.research.scientists.length);
      lastDay = day;
    }

    // Банкрутство (ADR-0021): боєготових немає і грошей на найм немає
    // (П11.8: поріг найму за пресетом — 120/100/90).
    if (isBankrupt(party.econ, party.roster, party.campaign.preset, party.campaign.regions, hireCutPct(party.base))) {
      res.outcome = 'банкрутство';
      break;
    }

    // п18.3: загроза кампанії — поразка на 100 (перемога — фінальна місія, п18.4); події місії
    // цього тіку враховує вже цей виклик (у main.ts — наступний partyTick; послідовність загрози та сама).
    campaignTick({ geo: party.geo, roster: party.roster, econ: party.econ, seed: incSeed }, party.campaign);
    // п27.4 (ADR-0223): з опцією second перемога над Брамою — «Грати далі» в другу мету тим самим тіком.
    if (opts.second === true && canEnterSecondGoal(party.campaign)) {
      res.firstVictoryDay = geoDay(party.geo);
      enterSecondGoal(party);
    }
    // п30.10 (ADR-0255): з опцією third перемога над «Серцем» — «Грати далі» в третю мету тим самим тіком.
    if (opts.third === true && canEnterThirdGoal(party.campaign)) {
      res.secondVictoryDay = geoDay(party.geo);
      enterThirdGoal(party);
    }
    // п36.9 (ADR-0270): з опцією betrayal третя перемога — «Зрада в місті» тим самим тіком.
    if (opts.betrayal === true && canEnterBetrayal(party.campaign)) {
      res.thirdVictoryDay = geoDay(party.geo);
      enterBetrayal(party);
    }
    // п40.5 (ADR-0277): з опцією siege третя перемога (чи перемога в «Зраді») — «Облога міста» тим самим тіком.
    if (opts.siege === true && canEnterSiege(party.campaign)) {
      if (res.thirdVictoryDay === undefined) res.thirdVictoryDay = geoDay(party.geo);
      res.siegeDay = geoDay(party.geo);
      enterSiege(party);
    }
    if (party.campaign.status !== 'триває') {
      res.outcome = party.campaign.status;
      // п30.7 (ADR-0252): віха сценарію може бути й самою перемогою («Після «Серця»») — until бачить її стан
      if (party.campaign.status === 'перемога') opts.until?.(party);
      break;
    }
  }

  if (res.outcome === 'перемога' || res.outcome === 'поразка' || res.outcome === 'банкрутство')
    res.endDay = geoDay(party.geo); // доба настання
  else res.endDay = res.moneyByDay.length; // «триває» = завершені доби горизонту
  // П11.8: витрати на найм — за фактом найнятих × ціна за пресетом (детерміновано;
  // spend-події суму не розрізняють після синхронізації hirePrice з наукою).
  // п23.2: hireSpent — сумою за ціною в мить кожного найму (фаза 3 циклу)
  res.score = campaignScore(party.geo, party.roster, party.econ);
  return res;
}
