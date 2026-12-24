// src/core/save.ts
// Ітерація П5.2: збереження/відновлення партії — ядро без DOM (ADR-0026).
// ADR-0002: чисте ядро; конкретне сховище (localStorage у main.ts) підключається
// через абстракцію слоту «рядок-значення» (SlotStore).
// ADR-0003: geo.rng не викликається під час збереження — траєкторія не зсувається;
// позиція потоку зберігається як число (rng.state, mulberry32), тому відновлена
// партія продовжує траєкторію оригіналу байт-у-байт.
// ADR-0026: активна місія не зберігається (кнопки активні лише на геосцені);
// метадані слоту — похідні від збереженого стану.
// Формат: { version: 8, seed, savedAt, state } (п16.2, ADR-0147 п. 15: v2 —
// кар'єри оперативників roster.careers; сейв v1 мігрує на вході, migrateCareers;
// п18.3, ADR-0153 п. 18: v3 — загроза кампанії, сейви v1 і v2 мігрують, migrateThreat;
// п19.2, ADR-0159 п. 14: v4 — довіра регіонів, сейви v1–v3 мігрують з довірою 100;
// п22.2, ADR-0182 п. 8: v5 — гілки кар'єри `branches`, сейв v4 відкривається без гілок;
// п23.4, ADR-0192 п. 19, ADR-0195: v6 — інциденти районів, сейви v1–v5 — без інцидентів;
// п25.2, ADR-0207 п. 14, ADR-0208: v7 — план бази `base` замість `modules`, сейви v1–v6 — модулі на типових місцях;
// п27.2, ADR-0220 п. 9, ADR-0221: v8 — сюжетні картки `story`, сейви v1–v7 — пройдені віхи показано без черги). Невідома версія або пошкоджений
// JSON — throw з українським текстом, без часткового стану. Зміни схеми —
// новою версією + міграцією на вході.

import { RuleError } from './rules';
import { copySecond, validSecond } from './second-goal';
import { copyThird, validThird } from './third-goal';
import { copyBetrayal, validBetrayal, type BetrayalState } from './betrayal';
import { copySiege, validSiege, type SiegeState } from './siege';
import { mulberry32, type StatefulRng, type Unit, type Vec2 } from './combat';
import { isForgeWeapon, isWeaponMod, moduleFits, weaponWith, type ForgeWeaponId, type WeaponModId } from './weapons';
import { WORLD_H, WORLD_W, createGeoGame, geoDay, type GeoEvent, type GeoState, type Probe } from './geo';
import { careerOf, createRoster, type Roster } from './squad';
import { entryOf } from './lookup';
import {
  applyRankBonus,
  CAREER_TREE,
  newCareer,
  PLATING_ARMOR,
  rankOf,
  SERGEANT_RANK,
  SOLDIER_ROLES,
  VETERAN_RANK,
  type SoldierCareer,
  type SoldierRole,
} from './career';
import { createEconomy, type EconomyEvent, type EconomyState } from './economy';
import {
  createIntercept,
  newPilot,
  fighterMaxHp,
  inFlight,
  FIGHTER_REPAIR_TICKS,
  pilotLevel,
  pilotSkillOptions,
  type Pilot,
  type PilotSkill,
  interceptRngState,
  MAX_FIGHTERS,
  type Fighter,
  type InterceptEvent,
  type InterceptState,
} from './intercept';
import {
  createCampaign,
  DEFAULT_PRESET,
  THREAT_MAX,
  ASSAULT_THRESHOLDS,
  ALLY_IDS,
  NG_PLUS_MAX,
  type AllyId,
  type CampaignState,
  type DifficultyPreset,
  type SecondGoalState,
  type ThirdGoalState,
} from './campaign';
import { isTrophyKind } from './enemies';
import { DOCTRINE_IDS, type DoctrineId } from './doctrine';
import { createRegions, patronOf, regionOf, REGION_IDS, TRUST_MAX, type RegionId, type Regions } from './regions';
import {
  copyIncidents,
  INCIDENT_MAX_ACTIVE,
  INCIDENT_TYPES,
  INCIDENT_WINDOW_MINUTES,
  migratedIncidents,
  type Incident,
  type IncidentsState,
  type IncidentType,
} from './incidents';
import {
  createResearch,
  emptyTrophies,
  type ProjectId,
  type ResearchEvent,
  type ResearchState,
  type Scientist,
  type TrophyStore,
  SCIENTIST_SPECS,
  BASE_LAB_SLOTS,
  LAB_EXTENSION_PROJECT,
} from './research';
import {
  BASE_PLACES,
  BUILD_KINDS,
  BUILD_TICKS,
  FORGE_PLACE,
  LAB_PLACE,
  MODULE_IDS,
  ROOMS,
  copyBasePlan,
  createBasePlan,
  moduleMaxLevel,
  planFromModules,
  roomMaxLevel,
  type BasePlan,
  type ModuleId,
} from './base';
import {
  createWorkshop,
  emptyStore,
  isLootItem,
  isBrewItem,
  migrateCompositeArmor,
  type ItemId,
  type SoldierEquipment,
  type SoldierItemId,
  type WorkshopEvent,
  type WorkshopState,
} from './workshop';
import { createStory, migratedStory, storyCard, type StoryEntry, type StoryState } from './story';

// п59.2 (ADR-0314 п. 10, 18): v9 — пілот при кожному перехоплювачі й бронеплити; сейви v1–v8 — пілоти-курсанти (pilotsV9).
export const SAVE_VERSION = 9;
// п27.2 (ADR-0220 п. 9, ADR-0221): сейв v8 (Фази 27–58) — сюжетні картки й решта полів чинного формату, без пілотів.
export const SAVE_VERSION_V8 = 8;
// п27.2 (ADR-0220 п. 9, ADR-0221): сейв v7 (Фази 25–26) вантажиться без черги карток — пройдені віхи показані.
export const SAVE_VERSION_V7 = 7;
// п25.2 (ADR-0207 п. 14, ADR-0208): сейв v6 (Фази 23–24) вантажиться з модулями на типових місцях плану.
const SAVE_VERSION_V6 = 6;
// п23.4 (ADR-0192 п. 19, ADR-0195): сейв v5 (Фаза 22, п23.2–п23.3) вантажиться без інцидентів.
export const SAVE_VERSION_V5 = 5;
// п22.2 (ADR-0182 п. 8, ADR-0183): сейв v4 (Фази 19–21) вантажиться без гілок кар'єри.
export const SAVE_VERSION_V4 = 4;
// п19.2 (ADR-0159 п. 14): сейв v3 (Фаза 18) вантажиться з довірою 100 в усіх регіонах.
const SAVE_VERSION_V3 = 3;
// п18.3 (ADR-0153 п. 18): сейв v2 (Фази 16–17) вантажиться з міграцією загрози.
const SAVE_VERSION_V2 = 2;
export const SAVE_SLOTS = 3; // ADR-0026: три слоти, ключі rubezh.save.1..3 у main.ts

// П12.6 (ADR-0064/0026): міграція ключів каталогів при завантаженні сейвів
// ≤0.3.0. До П12.6 значення ProjectId/ItemId були українськими рядками і
// водночас ключами у сейві (completed/store/queue/логи подій); відображувані
// назви перейменовані за мапою ADR-0064, ключі стали стабільними
// англійськими ідентифікаторами, незалежними від назв. Формат (структура,
// version 1) не зростає: міграція — на вході при deserializeParty (прецедент
// опційних полів П7.4/П8.2). Невідомий ключ лишяється як є — дані не
// знищуємо, ядро відмовляється явно (throw «Невідомий протокол/предмет»).
const LEGACY_PROJECT_KEYS: Record<string, ProjectId> = {
  'легка броня': 'armor',
  'оптичний приціл': 'optics',
  аптечка: 'medkit',
  'осколкова граната': 'grenade',
  'гарматний модуль': 'gun-module',
  'розширення лабораторії': 'lab-extension',
};

function migrateProjectKey(id: string): ProjectId {
  return LEGACY_PROJECT_KEYS[id] ?? (id as ProjectId);
}

// Ключі предметів «Кузні» — ті самі, крім «Розширення лабораторії» (слот
// відкриває, предмета не виробляє — ItemId виключає його за визначенням).
const LEGACY_ITEM_KEYS: Record<string, ItemId> = {
  'легка броня': 'armor',
  'оптичний приціл': 'optics',
  аптечка: 'medkit',
  'осколкова граната': 'grenade',
  'гарматний модуль': 'gun-module',
};

function migrateItemKey(id: string): ItemId {
  return LEGACY_ITEM_KEYS[id] ?? (id as ItemId);
}

// П9.2 (Фаза 9): прапорці показаних підказок журналу — «один раз за партію».
// true = підказку вже показано; false = ще не показано. Сейв-сумісність (ADR-0026,
// прецедент П7.4): старий сейв без поля hints = усі прапорці false — підказки
// ще не показано (рішення власника зафіксовано в сесії П9.2, 2026-10-16).
export interface HintFlags {
  intercept: boolean; // «Можна перехопити»
  mission: boolean; // «Доступна місія»
  repair: boolean; // «Ремонт завершено»
  evac: boolean; // Т.72: «Можна евакуюватись»
  // п24.5 (ADR-0204, ADR-0200 п. 15): картки навчання — показано (true); ключа немає = «не показано».
  // п41.3 (ADR-0279, лічильник «лише показані»): false — пройдено без показу (дія до картки, «Пропустити навчання»).
  // Необов'язкові: нова партія їх не пише (золотий сейв без змін), сейви v6 без них і v1–v5 через міграції — «не показано»
  'tut-select'?: boolean;
  'tut-zoom'?: boolean;
  'tut-move'?: boolean;
  'tut-cover'?: boolean;
  'tut-shot'?: boolean;
  'tut-overwatch'?: boolean;
  'tut-evac'?: boolean;
  'tut-geo'?: boolean;
  'tut-forge'?: boolean;
  // п41.2 (ADR-0279): поради Куратора Яреми 1–7 — ті самі необов'язкові ключі навчання (сейв без нової версії)
  'tut-adv-probe'?: boolean;
  'tut-adv-landing'?: boolean;
  'tut-adv-trophy'?: boolean;
  'tut-adv-lab'?: boolean;
  'tut-adv-wounded'?: boolean;
  'tut-adv-day'?: boolean;
  'tut-adv-credits'?: boolean;
}

export type HintKey = keyof HintFlags;
/** п24.5: ключі навчання — порядок карток (ADR-0204). */
export const TUT_KEYS = [
  'tut-select',
  'tut-zoom',
  'tut-move',
  'tut-cover',
  'tut-shot',
  'tut-overwatch',
  'tut-evac',
  'tut-geo',
  'tut-forge',
  // п41.2 (ADR-0279): поради Яреми в порядку переліку власника (1–7)
  'tut-adv-probe',
  'tut-adv-landing',
  'tut-adv-trophy',
  'tut-adv-lab',
  'tut-adv-wounded',
  'tut-adv-day',
  'tut-adv-credits',
] as const;
export type TutKey = (typeof TUT_KEYS)[number];

export function defaultHints(): HintFlags {
  return { intercept: false, mission: false, repair: false, evac: false };
}

// Атомарне «бронювання» підказки: true — лише перший виклик (підказку щойно
// показано і прапорець стоїтиме в сейві); далі — false. Чистий стан, без RNG.
export function claimHint(hints: HintFlags, key: HintKey): boolean {
  if (hints[key]) return false;
  hints[key] = true;
  return true;
}

// п24.5 (ADR-0204; кандидат 224 (б)): прапорці без ключів навчання — показ картки не робить партію «брудною»
// (контрольна точка незбережених змін рахується без них, src/main.ts)
export function hintsWithoutTutorial(hints: HintFlags): HintFlags {
  const rest: HintFlags = { ...hints };
  for (const k of TUT_KEYS) delete rest[k];
  return rest;
}

// Партія — єдиний стан збереження: GeoState + Roster + EconomyState + сід.
// Сід окремо: GeoState не зберігає походження свого rng, а він потрібен
// у форматі сейва (ADR-0026) і для подальших планів на авто-продовження.
export interface Party {
  seed: number;
  geo: GeoState;
  roster: Roster;
  econ: EconomyState;
  intercept: InterceptState; // П7.4 (ADR-0032): стан винищувача — у Party
  campaign: CampaignState; // П8.2 (ADR-0033): стан кампанії — у Party
  hints: HintFlags; // П9.2: прапорці підказок — у Party (один раз за партію)
  research: ResearchState; // П11.2 (ADR-0058): штат вчених і проєкти — у Party
  workshop: WorkshopState; // П11.3 (ADR-0058): черга цеху і склад — у Party
  base: BasePlan; // п25.2 (ADR-0208): план бази — місця, приміщення, будівництво (модулі Фази 22 — у ньому)
  story: StoryState; // п27.2 (ADR-0221): сюжетні картки — показані, черга, курсор журналу
}

// П8.4a (борг П8.4): пресет партії передається в усі фабрики ядра — geo
// (частота НЛО), roster (HP солдатів), econ (стартові кошти), campaign (ім'я
// пресету в стані, сейв фіксує — П8.2). Дефолт «норма» — старі виклики без
// змін; runtime-множники дотацій/премій шар застосунку бере з campaign.preset.
export function createParty(seed: number, preset: DifficultyPreset = DEFAULT_PRESET): Party {
  return {
    seed,
    geo: createGeoGame({ seed, preset }),
    roster: createRoster(undefined, preset),
    econ: createEconomy(preset),
    intercept: createIntercept(seed),
    campaign: createCampaign(preset),
    hints: defaultHints(),
    research: createResearch(),
    workshop: createWorkshop(),
    base: createBasePlan(),
    story: createStory(),
  };
}

// Серіалізований стан: усе, що описує подальшу траєкторію. rng.state — позиція
// потоку mulberry32 (не сам файл-функція: функції не серіалізуються).
interface GeoSave {
  rngState: number;
  minute: number;
  base: Vec2;
  probes: Probe[];
  log: GeoEvent[];
  spawnChance: number;
  maxProbes: number;
  nextId: number;
}

interface RosterSave {
  soldiers: Unit[];
  hired: number;
  hospital: Record<string, number>;
  careers?: Record<string, SoldierCareer>; // п16.2: обов'язкове у v2, немає у v1
  pick?: string[]; // п58.2 (ADR-0307 п. 6): загін, обраний гравцем; необов'язкове у v8 без нової версії (прецедент ADR-0168)
}

// п58.2 (ADR-0307 п. 2, 6): пам'ять вибору загону — як є, без повторів; id загиблих лишаються (їхнє число
// каже chosenSquad, скільки бійців добрати на заміну — інакше сейв → завантаження міняв би загін; невідомі id
// chosenSquad і так не бере). Порожньо чи немає поля — гравець не обирав: поле не пишеться.
function copyPick(pick: readonly string[] | undefined): { pick?: string[] } {
  const kept = [...new Set(pick ?? [])];
  return kept.length > 0 ? { pick: kept } : {};
}

// п16.2 (ADR-0147): копія кар'єр у порядку ростеру — save → load → save дає
// той самий рядок (детермінізм, ADR-0003).
function copyCareers(soldiers: Unit[], careers: Record<string, SoldierCareer>): Record<string, SoldierCareer> {
  const out: Record<string, SoldierCareer> = {};
  for (const s of soldiers) {
    const c = careers[s.id];
    out[s.id] = c.branches === undefined ? { ...c } : { ...c, branches: { ...c.branches } };
  }
  return out;
}

const ROLES: readonly (SoldierRole | null)[] = [...SOLDIER_ROLES, null];

// Кар'єра v2: типи полів, невід'ємні лічильники і зараховані вбивства не
// більше за kills юніта (інакше settleCareer зменшив би досвід — аудит PR #499).
// п22.2: гілки — лише в сейві v5, лише варіант своєї розвилки і лише з досягнутим званням.
function validBranches(b: unknown, k: Record<string, unknown>): boolean {
  if (b === undefined) return true;
  if (b === null || typeof b !== 'object' || Array.isArray(b)) return false;
  const { sergeant, veteran, ...rest } = b as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return false;
  const rank = rankOf(k.xp as number);
  const role = k.role as SoldierRole | null;
  const sergeantOk =
    sergeant === undefined ||
    (role !== null && rank >= SERGEANT_RANK && (CAREER_TREE.sergeant[role] as readonly unknown[]).includes(sergeant));
  const veteranOk =
    veteran === undefined ||
    (sergeant !== undefined && rank >= VETERAN_RANK && (CAREER_TREE.veteran as readonly unknown[]).includes(veteran));
  return sergeantOk && veteranOk;
}

function validCareer(c: unknown, kills: number, withBranches: boolean): boolean {
  if (c === null || typeof c !== 'object') return false;
  const k = c as Record<string, unknown>;
  return (
    typeof k.callsign === 'string' &&
    typeof k.bio === 'string' &&
    Number.isInteger(k.xp) &&
    (k.xp as number) >= 0 &&
    Number.isInteger(k.missions) &&
    (k.missions as number) >= 0 &&
    Number.isInteger(k.killsCounted) &&
    (k.killsCounted as number) >= 0 &&
    (k.killsCounted as number) <= kills &&
    ROLES.includes(k.role as SoldierRole | null) &&
    (withBranches ? validBranches(k.branches, k) : k.branches === undefined)
  );
}

// п16.2 (ADR-0147 п. 15, EARS 10): міграція ростеру сейву v1. Оперативник
// старого сейву: досвід = kills (вбивства вже зараховано), місій 0, позивний і
// біографія з пулів за порядковим номером найму (id «sN» → номер N − 1), без
// ролі; звання з досвіду — прирости в запис юніта (soldiers — уже копії).
// п18.3 (ADR-0153 п. 18): загроза сейва v1 / v2 — min(99, 2 × (доба − 1)) мінус виграні
// місії з журналу, не менше 0; події, що вже були, загрозу більше не змінюють (курсор — кінець журналу).
export function migrateThreat(geo: Pick<GeoState, 'minute' | 'log'>): number {
  const won = geo.log.filter((e) => e.type === 'mission_won').length;
  return Math.max(0, Math.min(THREAT_MAX - 1, 2 * (geoDay(geo) - 1)) - won);
}

function migrateCareers(soldiers: Unit[]): Record<string, SoldierCareer> {
  const out: Record<string, SoldierCareer> = {};
  for (const s of soldiers) {
    const m = /^s(\d+)$/.exec(s.id);
    if (!m || Number(m[1]) < 1) fail(ROSTER_DAMAGED);
    const career = newCareer(Number(m[1]) - 1);
    career.xp = s.kills;
    career.killsCounted = s.kills;
    applyRankBonus(s, rankOf(career.xp));
    out[s.id] = career;
  }
  return out;
}

interface EconSave {
  money: number;
  lastAllowanceDay: number;
  log: EconomyEvent[];
}
// П7.4 (ADR-0032): стан перехоплення в сейві; відсутнє поле (старі сейви) =
// «боєготовий на базі» — версія формату не зростає.
// п19.3 (ADR-0161): сейв v4 пише перелік `fighters`; `fighter` — один перехоплювач сейвів v1–v3
// і v4 до п19.3 (без id і регіону): мігрує в перелік з одного (id 1, регіон north — «Шпилі»).
interface InterceptSave {
  rngState: number;
  fighter?: Omit<Fighter, 'id' | 'region'> & Partial<Pick<Fighter, 'id' | 'region'>>;
  fighters?: Fighter[]; // п59.2: `pilot` і `armorPlates` — з v9; у v4–v8 їх немає (pilotsV9)
  probeHp: Record<string, number>;
  activeProbeId: string | null;
  round: number;
  log: InterceptEvent[];
}

// П8.2 (ADR-0033): стан кампанії в сейві; відсутні поля (старі сейви) = «триває»
// і пресет «норма» (версія формату не зростає).
interface CampaignSave {
  status: CampaignState['status']; // «поразка» — лише у v3
  preset: DifficultyPreset;
  score: CampaignState['score'];
  victoryDay: number | null;
  // п18.3 (ADR-0153 п. 18): у v3 — обов'язкові; у v1 / v2 їх немає (migrateThreat)
  defeatDay?: number | null;
  threat?: number;
  threatCursor?: number;
  // п18.4 (ADR-0155 п. 9, ADR-0156): необов'язкові й у v3 — без поля 0 / false
  assaults?: number;
  assaultPending?: boolean;
  gateReadyAt?: number;
  // п19.2 (ADR-0159 п. 14): у v4 — обов'язкові; у v1–v3 їх немає (migratedRegions)
  regions?: Regions;
  trustCursor?: number;
  // п23.4 (ADR-0192 п. 19): у v6 — обов'язкове; у v1–v5 його немає (migratedIncidents)
  incidents?: IncidentsState;
  // п27.4 (ADR-0223): друга мета — лише у v8, необов'язкове (без поля — першої мети)
  second?: SecondGoalState;
  // п30.2 (ADR-0247): союзники розвилок — лише у v8, необов'язкове (без поля — немає)
  allies?: AllyId[];
  // п30.3 (ADR-0248): доктрина загону — лише у v8, необов'язкове
  doctrine?: DoctrineId;
  // п30.7 (ADR-0252): третя мета — лише у v8, необов'язкове (без поля — першої чи другої мети)
  third?: ThirdGoalState;
  // п33.2 (ADR-0265): щабель «Нової гри+» і дробова частка загрози щабля — лише у v8, необов'язкові
  ngPlus?: number;
  threatCarry?: number;
  // п36.6 (ADR-0270): «Зрада в місті» — лише у v8, необов'язкове
  betrayal?: BetrayalState;
  siege?: SiegeState; // п40.2 (ADR-0277): «Облога міста» — лише у v8, необов'язкове
}

// п23.4: інциденти сейва v6 — до двох, id `incidentN` з N < nextId без повторів, тип і район з каталогу,
// клітинка в межах свого району, вікно — рівно INCIDENT_WINDOW_MINUTES, доба розіграшу — 1..поточна.
// п29.5: тип — з INCIDENT_TYPES (п33.4: шість, з «Диверсією»; п51.2: сім, з «Кур'єром»; п63.2: вісім, з «Уламком»; п70.2: дев'ять, з «Ретранслятором»), nestDay — необов'язковий.
// п30.4 (ADR-0249): pair — лише у v8 (pairOk): парний інцидент є в переліку, вказує назад, інший район, те саме вікно.
function validIncidents(v: unknown, geo: GeoSave, pairOk: boolean): boolean {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const s = v as Partial<IncidentsState>;
  if (!Number.isInteger(s.nextId) || (s.nextId as number) < 1) return false;
  const day = Math.floor(geo.minute / 1440) + 1;
  if (!Number.isInteger(s.day) || (s.day as number) < 1 || (s.day as number) > day) return false;
  if (!Array.isArray(s.list) || s.list.length > INCIDENT_MAX_ACTIVE) return false;
  // п29.5 (ADR-0239): доба останнього «Гнізда» — необов'язкова, 2..доба розіграшу (сейв v8 без поля — «Гнізда» не було)
  if (s.nestDay !== undefined && (!Number.isInteger(s.nestDay) || s.nestDay < 2 || s.nestDay > (s.day as number))) return false;
  const ids = new Set<string>();
  return s.list.every((i: Partial<Incident> | null) => {
    if (i === null || typeof i !== 'object') return false;
    const m = typeof i.id === 'string' ? /^incident([1-9]\d*)$/.exec(i.id) : null;
    if (m === null || Number(m[1]) >= (s.nextId as number) || ids.has(i.id as string)) return false;
    ids.add(i.id as string);
    if (i.pair !== undefined) {
      const mate = (s.list as (Partial<Incident> | null)[]).find(
        (o): o is Partial<Incident> => o !== i && o !== null && typeof o === 'object' && o.id === i.pair
      );
      if (!pairOk || mate === undefined || mate.pair !== i.id || mate.region === i.region || mate.spawnedAt !== i.spawnedAt) return false;
    }
    const p = i.pos as Vec2 | null | undefined; // п53.3: з диска — і null
    return (
      INCIDENT_TYPES.includes(i.type as IncidentType) &&
      REGION_IDS.includes(i.region as RegionId) &&
      p !== null &&
      typeof p === 'object' &&
      Number.isInteger(p.x) &&
      Number.isInteger(p.y) &&
      p.x >= 0 &&
      p.y >= 0 &&
      p.x < WORLD_W &&
      p.y < WORLD_H &&
      regionOf(p) === i.region &&
      Number.isInteger(i.spawnedAt) &&
      (i.spawnedAt as number) >= 0 &&
      (i.spawnedAt as number) <= geo.minute &&
      i.expiresAt === (i.spawnedAt as number) + INCIDENT_WINDOW_MINUTES
    );
  });
}

// п19.2 (ADR-0159 п. 14): довіра сейва v1–v3 — 100 скрізь; курсор — кінець журналу, щоб
// відльоти зі старого журналу не знімали довіру заднім числом.
function migratedRegions(geo: Pick<GeoState, 'log'>): Pick<CampaignState, 'regions' | 'trustCursor'> {
  return { regions: createRegions(), trustCursor: geo.log.length };
}

// п19.2: регіони сейва v4 — рівно чотири, довіра ціла 0–100, «вийшов» ⇔ довіра 0.
function validRegions(r: unknown): boolean {
  if (r === null || typeof r !== 'object' || Array.isArray(r)) return false;
  const keys = Object.keys(r);
  if (keys.length !== REGION_IDS.length || !REGION_IDS.every((id) => keys.includes(id))) return false;
  // п30.2 (ADR-0247): голова району-союзник — ally: true, не більше одного району
  const allies = REGION_IDS.filter((id) => ((r as Record<string, { ally?: unknown } | null>)[id] ?? {}).ally !== undefined);
  if (allies.length > 1) return false;
  // п30.3 (ADR-0248): район-покровитель — patron: true, не більше одного району
  const patrons = REGION_IDS.filter((id) => ((r as Record<string, { patron?: unknown } | null>)[id] ?? {}).patron !== undefined);
  if (patrons.length > 1) return false;
  return REGION_IDS.every((id) => {
    const x = (r as Record<string, unknown>)[id] as { trust?: unknown; out?: unknown; ally?: unknown; patron?: unknown } | null;
    return (
      x !== null &&
      typeof x === 'object' &&
      (x.ally === undefined || x.ally === true) &&
      (x.patron === undefined || x.patron === true) &&
      Number.isInteger(x.trust) &&
      (x.trust as number) >= 0 &&
      (x.trust as number) <= TRUST_MAX &&
      typeof x.out === 'boolean' &&
      x.out === (x.trust === 0)
    );
  });
}

function copyRegions(r: Regions): Regions {
  const out = createRegions();
  for (const id of REGION_IDS) {
    out[id] = {
      trust: r[id].trust,
      out: r[id].out,
      ...(r[id].ally ? { ally: true as const } : {}),
      ...(r[id].patron ? { patron: true as const } : {}), // п30.3 (ADR-0248)
    };
  }
  return out;
}

// п30.2 (ADR-0247): союзники — відомі, без повторів, з кожної розвилки не більше одного.
const ALLY_FORKS: readonly (readonly AllyId[])[] = [
  ['curator', 'technomancer'],
  ['rift', 'squad'],
];
function validAllies(v: unknown): boolean {
  if (!Array.isArray(v) || v.length === 0 || new Set(v).size !== v.length) return false;
  if (!v.every((a) => (ALLY_IDS as readonly unknown[]).includes(a))) return false;
  return ALLY_FORKS.every((fork) => fork.filter((a) => v.includes(a)).length <= 1);
}

// п18.3 (ADR-0153 п. 18): кампанія v1 / v2 → v3. п18.4 (аудит PR #515): пороги штурму, які
// мігрована загроза вже перейшла, вважаються минулими — старий сейв не отримує штурми заднім числом.
function migratedCampaign(
  geo: Pick<GeoState, 'minute' | 'log'>
): Pick<CampaignState, 'defeatDay' | 'threat' | 'threatCursor' | 'assaults'> {
  const threat = migrateThreat(geo);
  const assaults = ASSAULT_THRESHOLDS.filter((t) => threat >= t).length;
  return { defeatDay: null, threat, threatCursor: geo.log.length, ...(assaults > 0 ? { assaults } : {}) };
}

// п18.4: поля штурмів і брами — копія лише заданих (сейв без них — як у п18.3).
function campaignBattleFields(c: Pick<CampaignSave, 'assaults' | 'assaultPending' | 'gateReadyAt'>): Partial<CampaignSave> {
  return {
    ...(c.assaults !== undefined ? { assaults: c.assaults } : {}),
    ...(c.assaultPending !== undefined ? { assaultPending: c.assaultPending } : {}),
    ...(c.gateReadyAt !== undefined ? { gateReadyAt: c.gateReadyAt } : {}),
  };
}

// п33.2 (ADR-0265): поля «Нової гри+» — копія лише заданих (сейв звичайної партії — як до п33.2).
function ngFields(c: Pick<CampaignSave, 'ngPlus' | 'threatCarry'>): Partial<CampaignSave> {
  return {
    ...(c.ngPlus !== undefined ? { ngPlus: c.ngPlus } : {}),
    ...(c.threatCarry !== undefined ? { threatCarry: c.threatCarry } : {}),
  };
}

// П9.2: прапорці підказок у сейві; відсутнє поле (старі сейви) = усі false.
interface HintsSave {
  intercept: boolean;
  mission: boolean;
  repair: boolean;
  evac?: boolean; // Т.72: нове поле; у сейвах до Т.72 його немає — злиття з defaultHints() у deserializeParty дає false
  // п24.5 (ADR-0204): ключі навчання — необов'язкові; v0.15.0 читає сейв з ними (розбір перевіряє лише, що hints — об'єкт)
  [tut: `tut-${string}`]: boolean | undefined;
}

// П11.2 (ADR-0058): стан науки в сейві; відсутнє поле (сейви до Фази 11) =
// порожня наука (createResearch) — версія формату не зростає (прецедент П7.4).
// П12.6: id — ключі каталогу; у сейвах ≤0.3.0 — старі українські значення
// (мігруються на вході, LEGACY_PROJECT_KEYS).
interface ResearchSave {
  scientists: (Pick<Scientist, 'id' | 'name'> & Partial<Pick<Scientist, 'spec' | 'done'>>)[]; // п22.5: v4 — без spec / done
  hired: number;
  slots: number;
  active: { id: string; invested: number }[];
  completed: string[];
  pool: number;
  lastSalaryDay: number;
  log: ResearchEvent[];
  // п18.2 (ADR-0153 п. 9, ADR-0154): трофеї; відсутнє поле (сейви до п18.2) = 0 кожного типу.
  // Версія формату не зростає — v3 з загрозою і брамою — п18.3.
  trophies?: Partial<TrophyStore>;
}

// П11.3 (ADR-0058): стан «Кузні» і складу в сейві; відсутнє поле (сейви до
// П11.3) = порожній цех (createWorkshop) — версія формату не зростає.
// П12.6: id/store — ключі каталогу; у сейвах ≤0.3.0 — старі українські
// значення (мігруються на вході).
interface WorkshopSave {
  queue: { id: string; ticksLeft: number; region?: RegionId }[]; // п19.3: region — лише 'interceptor'
  store: Record<string, number>;
  equipped?: Record<string, SoldierEquipment>; // П11.3 екіпірування (старіші сейви — порожньо)
  log: WorkshopEvent[];
  brew?: { id: string; ticksLeft: number; count?: number }[]; // п22.5: черга казана (без поля — порожня)
  modded?: Partial<Record<ForgeWeaponId, Partial<Record<WeaponModId, number>>>>; // п29.8: зброя з модулем (без поля — немає)
}

export interface SaveData {
  version: number;
  seed: number;
  savedAt: string;
  state: {
    geo: GeoSave;
    roster: RosterSave;
    econ: EconSave;
    intercept?: InterceptSave;
    campaign?: CampaignSave;
    hints?: HintsSave;
    research?: ResearchSave;
    workshop?: WorkshopSave;
    modules?: Partial<Record<ModuleId, number>>; // п22.5: лише сейви v1–v6; без поля — модулів немає (EARS 7)
    base?: BasePlan; // п25.2: у v7–v8 — обов'язкове, у v1–v6 його немає
    story?: StoryState; // п27.2: у v8 — обов'язкове, у v1–v7 не читається (migratedStory)
  };
}

// п24.5 (ADR-0204; кандидат 224 (б)): контрольна точка «незбережених змін» — серіалізація без ключів навчання
export function progressSnapshot(party: Party): string {
  return serializeParty({ ...party, hints: hintsWithoutTutorial(party.hints) });
}

// Зберігає партію у JSON-рядок. savedAt — мітка часу для панелі слотів;
// передається параметром, щоб ядро лишалося чистим і тестованим.

export function serializeParty(party: Party, savedAt: string = ''): string {
  const rng = party.geo.rng as StatefulRng;
  if (typeof rng.state !== 'number') {
    // ADR-0026: без стану rng відновити траєкторію неможливо — відмовляємо явно.
    throw new Error('geo.rng не має стану: збереження можливе лише з mulberry32 (ADR-0003)');
  }
  const data: SaveData = {
    version: SAVE_VERSION,
    seed: party.seed,
    savedAt,
    state: {
      geo: {
        // >>> 0: стан mulberry32 — знакове int32 після |0; без нормалізації
        // формат «дрифтував» б (save → load → save давав інший рядок).
        // Біти ті самі, тож траєкторія не залежить від подання (ADR-0003).
        rngState: rng.state >>> 0,
        minute: party.geo.minute,
        base: { ...party.geo.base },
        probes: party.geo.probes.map((u) => ({ ...u, pos: { ...u.pos }, target: { ...u.target } })),
        log: party.geo.log.slice(),
        spawnChance: party.geo.spawnChance,
        maxProbes: party.geo.maxProbes,
        nextId: party.geo.nextId,
      },
      roster: {
        soldiers: party.roster.soldiers.map((s) => ({ ...s, pos: { ...s.pos }, weapon: { ...s.weapon } })),
        hired: party.roster.hired,
        hospital: { ...party.roster.hospital },
        careers: copyCareers(party.roster.soldiers, party.roster.careers),
        ...copyPick(party.roster.pick),
      },
      econ: {
        money: party.econ.money,
        lastAllowanceDay: party.econ.lastAllowanceDay,
        log: party.econ.log.slice(),
      },
      intercept: {
        rngState: interceptRngState(party.intercept),
        fighters: party.intercept.fighters.map((f) => ({ ...f, pos: { ...f.pos } })), // п19.3
        probeHp: { ...party.intercept.probeHp },
        activeProbeId: party.intercept.activeProbeId,
        round: party.intercept.round,
        log: party.intercept.log.slice(),
      },
      campaign: {
        status: party.campaign.status,
        preset: party.campaign.preset,
        score: party.campaign.score ? { ...party.campaign.score } : null,
        victoryDay: party.campaign.victoryDay,
        defeatDay: party.campaign.defeatDay,
        threat: party.campaign.threat,
        threatCursor: party.campaign.threatCursor,
        ...campaignBattleFields(party.campaign), // п18.4: лише задані поля
        regions: copyRegions(party.campaign.regions), // п19.2 (ADR-0159 п. 14)
        trustCursor: party.campaign.trustCursor,
        incidents: copyIncidents(party.campaign.incidents), // п23.4 (ADR-0195)
        ...(party.campaign.second ? { second: copySecond(party.campaign.second) } : {}), // п27.4 (ADR-0223)
        ...(party.campaign.allies?.length ? { allies: party.campaign.allies.slice() } : {}), // п30.2 (ADR-0247)
        ...(party.campaign.doctrine !== undefined ? { doctrine: party.campaign.doctrine } : {}), // п30.3 (ADR-0248)
        ...(party.campaign.third ? { third: copyThird(party.campaign.third) } : {}), // п30.7 (ADR-0252)
        ...(party.campaign.betrayal ? { betrayal: copyBetrayal(party.campaign.betrayal) } : {}), // п36.6 (ADR-0270)
        ...(party.campaign.siege ? { siege: copySiege(party.campaign.siege) } : {}), // п40.2 (ADR-0277)
        ...ngFields(party.campaign), // п33.2 (ADR-0265): щабель «Нової гри+» — лише заданий
      },
      hints: { ...party.hints },
      research: {
        scientists: party.research.scientists.map((s) => ({ ...s })),
        hired: party.research.hired,
        slots: party.research.slots,
        active: party.research.active.map((p) => ({ ...p })),
        completed: party.research.completed.slice(),
        pool: party.research.pool,
        lastSalaryDay: party.research.lastSalaryDay,
        log: party.research.log.slice(),
        trophies: { ...party.research.trophies },
      },
      workshop: {
        queue: party.workshop.queue.map((o) => ({ ...o })),
        store: { ...party.workshop.store },
        equipped: Object.fromEntries(Object.entries(party.workshop.equipped).map(([id, eq]) => [id, { ...eq }])),
        log: party.workshop.log.slice(),
        brew: party.workshop.brew.map((o) => ({ ...o })),
        // п29.8 (ADR-0242): поле — лише коли на складі є зброя з модулем (сейв без модулів — як до п29.8)
        ...(party.workshop.modded ? { modded: copyModded(party.workshop.modded) } : {}),
      },
      base: copyBasePlan(party.base),
      story: copyStory(party.story),
    },
  };
  return JSON.stringify(toDisk(data)); // Т.218: ключі `ufo` на диску
}

// Т.218 (рішення власника «probe / «зонд»»): у коді сутність — `probe`, на диску — старі ключі й
// значення `ufo` (сейв v4 байт у байт: старі сейви вантажаться, нові читає й попередня версія гри).
// Ключі з `probe` ↔ `ufo` (регістр зберігається: `probes` ↔ `ufos`, `activeProbeId` ↔ `activeUfoId`),
// рядкові значення ідентифікаторів і типів подій: `probe3` ↔ `ufo3`, `probe_landed` ↔ `ufo_landed`.
const DISK = { probe: 'ufo', Probe: 'Ufo', PROBE: 'UFO' } as const;
const MEM = { ufo: 'probe', Ufo: 'Probe', UFO: 'PROBE' } as const;
function renameKey(k: string, map: Readonly<Record<string, string>>): string {
  return k.replace(/probe|Probe|PROBE|ufo|Ufo|UFO/g, (m) => map[m] ?? m);
}
function renameValue(v: string, from: string, to: string): string {
  return v.startsWith(from) && /^[_0-9]/.test(v.charAt(from.length)) ? to + v.slice(from.length) : v;
}
function translate(v: unknown, map: Readonly<Record<string, string>>, from: string, to: string): unknown {
  if (typeof v === 'string') return renameValue(v, from, to);
  if (Array.isArray(v)) return v.map((x) => translate(x, map, from, to));
  if (v !== null && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[renameKey(k, map)] = translate(x, map, from, to);
    return out;
  }
  return v;
}
export function toDisk(v: unknown): unknown {
  return translate(v, DISK, 'probe', 'ufo');
}
export function fromDisk(v: unknown): unknown {
  return translate(v, MEM, 'ufo', 'probe');
}

// п53.7 (Т.508): міграції сейва кроками. Крок N бере дані версії N (уже перевірені checkSource) і повертає нові дані
// версії N + 1: поля, яких у N ще не було, — з міграції, вхід не змінюється. deserializeParty читає лише формат v8;
// нова версія формату — ще одна функція в кінці SAVE_MIGRATIONS (індекс — версія мінус 1).
type Migration = (data: SaveData) => SaveData;

// v1 → v2 (п16.2, ADR-0147 п. 15): кар'єри з вбивств; прирости звань — у копії оперативників.
function careersV2(d: SaveData): SaveData {
  const soldiers = d.state.roster.soldiers.map((s) => ({ ...s, pos: { ...s.pos } }));
  const roster = { ...d.state.roster, soldiers, careers: migrateCareers(soldiers) };
  return { ...d, version: SAVE_VERSION_V2, state: { ...d.state, roster } };
}

// v2 → v3 (п18.3, ADR-0153 п. 18): кампанія обов'язкова (без поля — «триває» і «норма», П8.2), загроза — з доби
// й виграних місій (migratedCampaign). Решту полів кампанії v1–v2 не читаємо: крок бере лише status / preset / score / victoryDay.
function threatV3(d: SaveData): SaveData {
  const cc = d.state.campaign ?? { status: 'триває' as const, preset: DEFAULT_PRESET, score: null, victoryDay: null };
  const campaign: CampaignSave = {
    status: cc.status,
    preset: cc.preset,
    score: cc.score,
    victoryDay: cc.victoryDay,
    ...migratedCampaign(d.state.geo),
  };
  return { ...d, version: SAVE_VERSION_V3, state: { ...d.state, campaign } };
}

// v3 → v4 (п19.2–п19.3, ADR-0159 п. 14, ADR-0161): довіра 100 в усіх регіонах, курсор — кінець журналу; один
// перехоплювач v1–v3 — перелік з одного (поле `fighters` у v1–v3 не читається, крім першого запису без `fighter`).
function regionsV4(d: SaveData): SaveData {
  const campaign = { ...d.state.campaign!, ...migratedRegions(d.state.geo) };
  const sv = d.state.intercept;
  const state = { ...d.state, campaign };
  if (sv !== undefined) {
    state.intercept = { ...sv, fighters: [oneFighter(sv)] };
    delete state.intercept.fighter;
  }
  return { ...d, version: SAVE_VERSION_V4, state };
}

// Перехоплювач сейва без переліку (v1–v3 і v4 до п19.3): id 1, регіон north — «Шпилі» (вузол).
function oneFighter(sv: InterceptSave): Fighter {
  const one = sv.fighter ?? sv.fighters![0];
  return { ...one, id: 1, region: 'north', pos: { ...one.pos } };
}

// v4 → v5 (п22.2, ADR-0182 п. 8): кар'єри без гілок — чинні й у v5, нових полів немає.
function branchesV5(d: SaveData): SaveData {
  return { ...d, version: SAVE_VERSION_V5 };
}

// v5 → v6 (п23.4, ADR-0192 п. 19): без інцидентів, розіграш — з поточної доби (migratedIncidents).
function incidentsV6(d: SaveData): SaveData {
  const campaign = { ...d.state.campaign!, incidents: migratedIncidents(d.state.geo) };
  return { ...d, version: SAVE_VERSION_V6, state: { ...d.state, campaign } };
}

// v6 → v7 (п25.2, ADR-0207 п. 14): план бази замість `modules` — модулі на типових місцях (без модулів — план нової партії).
function basePlanV7(d: SaveData): SaveData {
  const { modules, ...rest } = d.state;
  return { ...d, version: SAVE_VERSION_V7, state: { ...rest, base: planFromModules(modules) } };
}

// v7 → v8 (п27.2, ADR-0220 п. 9, EARS 3): сюжетні картки виводить зібрана партія (migratedStory — пройдені віхи
// показані без черги), тож крок лишає `story` порожнім, а deserializeParty доповнює його після збирання.
function storyV8(d: SaveData): SaveData {
  const state = { ...d.state };
  delete state.story;
  return { ...d, version: SAVE_VERSION_V8, state };
}

// v8 → v9 (п59.2, ADR-0314 п. 18, EARS 3): кожен перехоплювач — з пілотом-курсантом без збитих (позивний — від сіду й id
// машини, як у нової партії); бронеплит у v1–v8 не було — поле, якщо є, не читається (HP понад 4 — помилка перевірки).
function pilotsV9(d: SaveData): SaveData {
  const sv = d.state.intercept;
  if (sv === undefined) return { ...d, version: SAVE_VERSION };
  // аудит PR #1010: v8 приходить без checkSource — зіпсоване перехоплення лишаємо як є, відмовить checkCurrent
  const list: unknown = isObj(sv) ? (sv.fighters ?? (isObj(sv.fighter) ? [oneFighter(sv)] : undefined)) : undefined;
  if (!Array.isArray(list) || !list.every((f) => isObj(f) && isObj(f.pos))) return { ...d, version: SAVE_VERSION };
  const fighters = (list as Fighter[]).map((f) => {
    const next: Fighter = { ...f, pos: { ...f.pos }, pilot: newPilot(d.seed, f.id) };
    delete next.armorPlates;
    delete next.system; // п67.2: слота «система» до v9 теж не було
    return next;
  });
  const intercept: InterceptSave = { ...sv, fighters };
  delete intercept.fighter; // v4 до п19.3 — один перехоплювач без переліку (oneFighter)
  return { ...d, version: SAVE_VERSION, state: { ...d.state, intercept } };
}

export const SAVE_MIGRATIONS: readonly Migration[] = [
  careersV2,
  threatV3,
  regionsV4,
  branchesV5,
  incidentsV6,
  basePlanV7,
  storyV8,
  pilotsV9,
];

// Дані будь-якої відомої версії — у формат v9 (крім `story` сейвів до v8, див. storyV8).
export function migrateSave(data: SaveData): SaveData {
  return SAVE_MIGRATIONS.slice(data.version - 1).reduce((d, step) => step(d), data);
}

// Одна відмова розділу «ростер» на три перевірки (міграція кар'єр v1, обгортка, оперативники — #1074)
const ROSTER_DAMAGED = 'Пошкоджені дані збереження: ростер';

function fail(msg: string): never {
  throw new Error(msg);
}

// п53.8 (Т.509): розбір сейва з диска. Дані невідомого вигляду (`unknown`) звужуються перевірками: обгортка й поля,
// які читають усі версії (readSave), — поля, що відрізняють старі версії формату (checkSource), — міграції кроками
// (migrateSave) — одна перевірка чинного формату (checkCurrent). Будь-яка проблема — throw з українським текстом;
// частковий стан не виникає (перевірка до конструювання партії).
type Rec = Record<string, unknown>;
// Об'єкт з диска; масив — теж (як у розборі до п53.8: «typeof … === 'object'»).
function isObj(v: unknown): v is Rec {
  return v !== null && typeof v === 'object';
}
function isInt(v: unknown): v is number {
  return Number.isInteger(v);
}
// Поле значення з диска; у null, числа чи рядка — undefined.
function at(v: unknown, key: string): unknown {
  return isObj(v) ? v[key] : undefined;
}
// Перелік записів (журнал, зонди, проєкти): розбір читає поля кожного запису, тож `null` чи число в ньому — відмова.
function records(v: unknown): boolean {
  return Array.isArray(v) && v.every(isObj);
}

// Версія формату, з якої поле є в сейві (SAVE_MIGRATIONS доповнюють його старшим версіям); у старших сейвах поле або
// не читається (крок міграції його замінює), або його бути не може — це звіряє checkSource.
const SINCE = {
  careers: SAVE_VERSION_V2, // п16.2: кар'єри
  threat: SAVE_VERSION_V3, // п18.3: загроза, «поразка», штурми і брама; кампанія обов'язкова
  regions: SAVE_VERSION_V4, // п19.2–п19.3: райони, перелік перехоплювачів, замовлення перехоплювача
  branches: SAVE_VERSION_V5, // п22.2: гілки кар'єри
  incidents: SAVE_VERSION_V6, // п23.4: інциденти
  basePlan: SAVE_VERSION_V7, // п25.2: план бази замість модулів
  current: SAVE_VERSION_V8, // п27.2 і далі (пілоти v9 — pilotsV9 переписує завжди): сюжетні картки, друга й третя мета, союзники, доктрина, «Зрада», облога, НГ+, пари інцидентів
} as const;

// Обгортка (версія, сід, мітка часу) і поля, які читають і кроки міграції, і чинний формат: геостан, ростер, кампанія.
function readSave(json: string): { version: number; st: Rec; data: SaveData } {
  let raw: unknown;
  try {
    raw = fromDisk(JSON.parse(json)); // Т.218: ключі `ufo` з диска — у `probe`
  } catch {
    fail('Пошкоджені дані збереження: некоректний JSON');
  }
  if (!isObj(raw) || Array.isArray(raw)) fail('Пошкоджені дані збереження: очікувався об’єкт');
  const version = raw.version;
  if (!isInt(version) || version < 1 || version > SAVE_VERSION) {
    fail('Невідома версія збереження: ' + String(version) + ' (очікується ' + SAVE_VERSION + ')');
  }
  if (!isInt(raw.seed)) fail('Пошкоджені дані збереження: seed');
  if (typeof raw.savedAt !== 'string') fail('Пошкоджені дані збереження: savedAt');
  const st = raw.state;
  if (!isObj(st)) fail('Пошкоджені дані збереження: state');
  const geo = st.geo;
  if (
    !isInt(at(geo, 'rngState')) ||
    !isInt(at(geo, 'minute')) ||
    !isInt(at(geo, 'nextId')) ||
    typeof at(geo, 'spawnChance') !== 'number' ||
    !isInt(at(geo, 'maxProbes')) ||
    !records(at(geo, 'probes')) ||
    !records(at(geo, 'log')) ||
    typeof at(at(geo, 'base'), 'x') !== 'number' ||
    typeof at(at(geo, 'base'), 'y') !== 'number'
  ) {
    fail('Пошкоджені дані збереження: гео-стан');
  }
  const roster = st.roster;
  // п58.2 (ADR-0307 п. 6): вибір загону необов'язковий; якщо є — масив рядків (невідомі id не бере chosenSquad)
  const pick = at(roster, 'pick');
  if (
    !records(at(roster, 'soldiers')) ||
    !isInt(at(roster, 'hired')) ||
    !isObj(at(roster, 'hospital')) ||
    (pick !== undefined && !(Array.isArray(pick) && pick.every((id) => typeof id === 'string')))
  ) {
    fail(ROSTER_DAMAGED);
  }
  // П8.2 (ADR-0033): поле campaign опційне у v1–v2 — але якщо є, має бути об'єктом (аудит PR #514); п18.3: з v3 — обов'язкове
  if (st.campaign !== undefined && !isObj(st.campaign)) fail('Пошкоджені дані збереження: кампанія');
  if (version >= SINCE.threat && st.campaign === undefined) fail('Пошкоджені дані збереження: загроза кампанії');
  return { version, st, data: raw as unknown as SaveData };
}

// Старий сейв (до чинної версії) — до міграцій: поля, які кроки міграції читають, і поля новіших форматів, яких у
// версії сейва бути не може (крок міграції їх не перевірив би — переписав би чи пропустив).
function checkSource(version: number, st: Rec): void {
  const cc = st.campaign;
  const soldiers = at(st.roster, 'soldiers') as unknown[];
  const careers = at(st.roster, 'careers');
  // п22.2: гілки кар'єри — лише з v5 (v1 кар'єр не має — careersV2)
  if (
    version >= SINCE.careers &&
    version < SINCE.branches &&
    soldiers.some((s) => at(at(careers, at(s, 'id') as string), 'branches') !== undefined)
  ) {
    fail("Пошкоджені дані збереження: кар'єри оперативників");
  }
  // п19.3: у v1–v3 — один перехоплювач `fighter` (перелік `fighters`, якщо є, лише коректний — regionsV4 бере перший)
  const ic = st.intercept;
  if (version < SINCE.regions && ic !== undefined) {
    const fs = at(ic, 'fighters');
    if (ic === null || !isInt(at(ic, 'rngState')) || (fs !== undefined ? !validFighters(fs) : !isObj(at(ic, 'fighter')))) {
      fail('Пошкоджені дані збереження: перехоплення');
    }
  }
  // п18.3: у v1–v2 немає «поразки», штурмів і брами (threatV3 бере лише статус і пресет)
  if (version < SINCE.threat && at(cc, 'status') === 'поразка') fail('Пошкоджені дані збереження: кампанія');
  if (version < SINCE.threat && ['assaults', 'assaultPending', 'gateReadyAt'].some((k) => at(cc, k) !== undefined)) {
    fail('Пошкоджені дані збереження: штурми і брама');
  }
  // п30.4 (ADR-0249): пари інцидентів — лише у v8
  const incidents = at(at(cc, 'incidents'), 'list');
  if (version >= SINCE.incidents && Array.isArray(incidents) && incidents.some((i) => at(i, 'pair') !== undefined)) {
    fail('Пошкоджені дані збереження: інциденти');
  }
  checkSourceCurrentOnly(cc);
  // п25.2 (ADR-0208): у v1–v6 модулі необов'язкові, рівні 0..найвищий; «Стенд» — слот понад «Розширення лабораторії»
  // (аудит PR #551); поле `base` не читається (basePlanV7)
  // (у v7 поле `modules` — помилка «план бази», як у чинному форматі; наука — до слотів, як у чинному форматі)
  const modules = st.modules;
  if (version < SINCE.basePlan) {
    if (modules !== undefined && !validModules(modules)) fail('Пошкоджені дані збереження: модулі бази');
    checkResearch(st.research);
    checkLabSlots((at(modules, 'stand') as number | undefined) ?? 0, st.research, 'модулі бази');
  }
  // п19.3: замовлення перехоплювача в черзі «Кузні» — лише з v4
  const queue = at(st.workshop, 'queue');
  if (version < SINCE.regions && Array.isArray(queue) && queue.some((o) => at(o, 'id') === 'interceptor')) {
    fail('Пошкоджені дані збереження: Кузня');
  }
}

// Поля лише чинного формату (SINCE.current) у старому сейві — помилка.
function checkSourceCurrentOnly(cc: unknown): void {
  const only: readonly (readonly [string, string])[] = [
    ['second', 'друга мета'], // п27.4 (ADR-0223)
    ['allies', 'союзники'], // п30.2 (ADR-0247)
    ['doctrine', 'доктрина'], // п30.3 (ADR-0248)
    ['third', 'третя мета'], // п30.7 (ADR-0252)
    ['betrayal', '«Зрада в місті»'], // п36.6 (ADR-0270)
    ['siege', '«Облога міста»'], // п40.2 (ADR-0277)
    ['ngPlus', '«Нова гра+»'], // п33.2 (ADR-0265)
    ['threatCarry', '«Нова гра+»'],
  ];
  for (const [key, what] of only) if (at(cc, key) !== undefined) fail('Пошкоджені дані збереження: ' + what);
  // п30.2 (аудит PR #623): голова району-союзник і покровитель (п30.3) — лише у v8
  const regions = at(cc, 'regions');
  if (REGION_IDS.some((id) => at(at(regions, id), 'ally') !== undefined || at(at(regions, id), 'patron') !== undefined)) {
    fail('Пошкоджені дані збереження: союзники');
  }
}

// аудит PR #551: «Стенд» («Лабораторія» II) — слот понад «Розширення лабораторії»: слотів не менше 3 + стенд
function checkLabSlots(lab2: number, research: unknown, what: string): void {
  if (lab2 > 0 && !((at(research, 'slots') as number) >= BASE_LAB_SLOTS + 1 + lab2)) fail('Пошкоджені дані збереження: ' + what);
}

// Сейв чинного формату (після міграцій). Сюжетні картки — лише сейва v8: старшим їх доповнює deserializeParty (storyV8).
function checkCurrent(st: Rec, withStory: boolean): void {
  const logLength = (at(st.geo, 'log') as unknown[]).length;
  // п16.2 (ADR-0147): кар'єра — у кожного оперативника ростеру
  const careers = at(st.roster, 'careers');
  const soldiers = at(st.roster, 'soldiers') as unknown[];
  if (!soldiers.every(validSoldier)) fail(ROSTER_DAMAGED); // #1074
  if (!isObj(careers) || !soldiers.every((s) => isObj(s) && validCareer(careers[s.id as string], s.kills as number, true))) {
    fail("Пошкоджені дані збереження: кар'єри оперативників");
  }
  const econ = st.econ;
  if (!isInt(at(econ, 'money')) || !isInt(at(econ, 'lastAllowanceDay')) || !records(at(econ, 'log'))) {
    fail('Пошкоджені дані збереження: економіка');
  }
  // П7.4 (ADR-0032): поле intercept опційне (старі сейви) — але якщо є, мусить бути цілим
  const ic = st.intercept;
  const fighters = at(ic, 'fighters');
  if (
    ic !== undefined &&
    (ic === null ||
      !isInt(at(ic, 'rngState')) ||
      !records(at(ic, 'log')) ||
      (fighters !== undefined
        ? !validFighters(fighters, true) ||
          // аудит PR #522: «бій» у переліку ⇔ активний зонд бою
          (fighters as Fighter[]).some((f) => f.status === 'бій') !== (at(ic, 'activeProbeId') != null)
        : !isObj(at(ic, 'fighter'))))
  ) {
    fail('Пошкоджені дані збереження: перехоплення');
  }
  checkCampaign(st.campaign as Rec, st.geo as GeoSave, logLength);
  // П9.2: поле hints опційне (старі сейви) — але якщо є, має бути об'єктом.
  if (st.hints !== undefined && !isObj(st.hints)) fail('Пошкоджені дані збереження: підказки');
  checkResearch(st.research);
  // п25.2 (ADR-0208): план бази обов'язковий, поля `modules` немає
  const completed = (at(st.research, 'completed') as string[] | undefined) ?? [];
  if (st.modules !== undefined || !validBasePlan(st.base, completed)) fail('Пошкоджені дані збереження: план бази');
  checkLabSlots(st.base.places[LAB_PLACE]!.level - 1, st.research, 'план бази');
  checkWorkshop(st.workshop, Array.isArray(fighters) ? fighters.length : 1);
  // п27.2 (ADR-0221): сюжетні картки обов'язкові
  if (withStory && !validStory(st.story, logLength)) fail('Пошкоджені дані збереження: сюжетні картки');
}

// П8.2 (ADR-0033), п18.3 (ADR-0153 п. 18), п18.4 (ADR-0156), п19.2 (ADR-0159 п. 14), п23.4 (ADR-0192 п. 19): кампанія
// чинного формату; друга й третя мета, союзники, доктрина, «Зрада», облога й «Нова гра+» — необов'язкові.
function checkCampaign(cc: Rec, geo: GeoSave, logLength: number): void {
  // П10.3: третій пресет «складний»
  const status = cc.status;
  if (
    (status !== 'триває' && status !== 'перемога' && status !== 'поразка') ||
    (cc.preset !== 'легкий' && cc.preset !== 'норма' && cc.preset !== 'складний')
  ) {
    fail('Пошкоджені дані збереження: кампанія');
  }
  // загроза 0–100, курсор — у межах журналу геоцени; узгодженість (аудит PR #514): «поразка» — рівно на 100 з добою
  // поразки; «триває» — нижче 100
  const { threat, threatCursor: cursor, defeatDay: defeat } = cc;
  if (
    !isInt(threat) ||
    threat < 0 ||
    threat > THREAT_MAX ||
    !isInt(cursor) ||
    cursor < 0 ||
    cursor > logLength ||
    (defeat !== null && (!isInt(defeat) || defeat < 1)) ||
    (status === 'поразка') !== (threat === THREAT_MAX && defeat !== null) ||
    (status !== 'поразка' && defeat !== null) ||
    (status === 'триває' && threat === THREAT_MAX)
  ) {
    fail('Пошкоджені дані збереження: загроза кампанії');
  }
  checkAssaults(cc);
  const trust = cc.trustCursor;
  if (!validRegions(cc.regions) || !isInt(trust) || trust < 0 || trust > logLength) fail('Пошкоджені дані збереження: райони');
  if (!validIncidents(cc.incidents, geo, true)) fail('Пошкоджені дані збереження: інциденти');
  checkGoals(cc, status);
}

// п18.4 (ADR-0155 п. 9, ADR-0156): штурми і брама — кожне поле необов'язкове; п40.2 (ADR-0277; аудит PR #757): штурм бази облоги чекає бою і без
// порогу загрози
function checkAssaults(cc: Rec): void {
  const { assaults, assaultPending: pending, gateReadyAt: gate } = cc;
  if (
    (assaults !== undefined && (!isInt(assaults) || assaults < 0 || assaults > ASSAULT_THRESHOLDS.length)) ||
    (pending !== undefined && typeof pending !== 'boolean') ||
    (pending === true && (assaults ?? 0) === 0 && !(((at(cc.siege, 'assaults') as number | undefined) ?? 0) > 0)) ||
    (gate !== undefined && (!isInt(gate) || gate < 0))
  ) {
    fail('Пошкоджені дані збереження: штурми і брама');
  }
}

// Друга й третя мета, союзники, доктрина, «Зрада», облога й «Нова гра+» — необов'язкові, якщо є — коректні.
function checkGoals(cc: Rec, status: CampaignState['status']): void {
  // п30.7 (ADR-0252): у третій меті «Серце» переможене за будь-якого статусу — друга мета звіряється як «перемога»
  const secondStatus = cc.third !== undefined ? 'перемога' : status;
  if (cc.second !== undefined && !validSecond(cc.second, secondStatus)) fail('Пошкоджені дані збереження: друга мета');
  if (cc.allies !== undefined && !validAllies(cc.allies)) fail('Пошкоджені дані збереження: союзники');
  if (cc.doctrine !== undefined && !(DOCTRINE_IDS as readonly unknown[]).includes(cc.doctrine))
    fail('Пошкоджені дані збереження: доктрина');
  const c = cc as unknown as CampaignSave;
  if (cc.third !== undefined && !validThird(cc.third, c)) fail('Пошкоджені дані збереження: третя мета');
  if (cc.betrayal !== undefined && !validBetrayal(cc.betrayal, c)) fail('Пошкоджені дані збереження: «Зрада в місті»');
  if (cc.siege !== undefined && !validSiege(cc.siege, c)) fail('Пошкоджені дані збереження: «Облога міста»');
  // п33.2 (ADR-0265): щабель «Нової гри+» — ціле 1..NG_PLUS_MAX; дробова частка загрози — лише зі щаблем,
  // ціле 0 < x < 100^щабель (ngThreatDelta)
  const { ngPlus: ng, threatCarry: carry } = cc;
  if (
    (ng !== undefined && (!isInt(ng) || ng < 1 || ng > NG_PLUS_MAX)) ||
    (carry !== undefined && (ng === undefined || !isInt(carry) || carry <= 0 || carry >= 100 ** ng))
  ) {
    fail('Пошкоджені дані збереження: «Нова гра+»');
  }
}

// П11.2: поле research опційне (сейви до Фази 11) — але якщо є, має бути коректним.
function checkResearch(rs: unknown): void {
  if (rs === undefined) return;
  const scientists = at(rs, 'scientists');
  const trophies = at(rs, 'trophies');
  if (
    !Array.isArray(scientists) ||
    !isInt(at(rs, 'hired')) ||
    !isInt(at(rs, 'slots')) ||
    !records(at(rs, 'active')) ||
    !Array.isArray(at(rs, 'completed')) ||
    !isInt(at(rs, 'pool')) ||
    !isInt(at(rs, 'lastSalaryDay')) ||
    !records(at(rs, 'log')) ||
    (trophies !== undefined && !validTrophies(trophies)) ||
    !scientists.every(validScientist)
  ) {
    fail('Пошкоджені дані збереження: наука');
  }
}

// П11.3: поле workshop опційне (сейви до П11.3) — але якщо є, має бути коректним.
function checkWorkshop(ws: unknown, fighters: number): void {
  if (ws === undefined) return;
  const queue = at(ws, 'queue');
  const equipped = at(ws, 'equipped') as Record<string, SoldierEquipment | null> | undefined;
  const brew = at(ws, 'brew');
  const modded = at(ws, 'modded');
  if (
    !Array.isArray(queue) ||
    !queue.every(validQueueOrder) ||
    !validStore(at(ws, 'store')) ||
    !records(at(ws, 'log')) ||
    (equipped !== undefined && !isObj(equipped)) ||
    (brew !== undefined && !validBrew(brew)) ||
    (modded !== undefined && !validModded(modded)) ||
    !validWeaponMods(equipped) ||
    !validArmor(equipped) ||
    !validLoot(equipped) ||
    !validInterceptorOrders(queue, fighters)
  ) {
    fail('Пошкоджені дані збереження: Кузня');
  }
}

// Розбір JSON-рядка сейва будь-якої відомої версії у перевірені дані чинного формату (крім `story` старших — storyV8).
function loadSave(json: string): SaveData {
  const { version, st, data } = readSave(json);
  if (version < SINCE.current) checkSource(version, st);
  const current = migrateSave(data);
  checkCurrent(current.state, version >= SINCE.current);
  return current;
}

// #1162: склад «Кузні» — лічильники, цілі числа ≥ 0; ключі — чинні чи старі українські (migrateItemKey), предмета без запису — 0.
function validStore(store: unknown): boolean {
  return isObj(store) && !Array.isArray(store) && Object.values(store).every((n) => isInt(n) && n >= 0);
}

// п29.8 (ADR-0242): зброя з модулем на складі — зброя «Кузні» → модуль, що пасує, → ціле число > 0; хоч один запис.
function validModded(m: unknown): boolean {
  if (m === null || typeof m !== 'object' || Array.isArray(m) || Object.keys(m).length === 0) return false;
  return Object.entries(m as Record<string, unknown>).every(
    ([w, per]) =>
      isForgeWeapon(w) &&
      per !== null &&
      typeof per === 'object' &&
      !Array.isArray(per) &&
      Object.keys(per).length > 0 &&
      Object.entries(per as Record<string, unknown>).every(
        ([k, n]) => isWeaponMod(k) && moduleFits(w, k) && typeof n === 'number' && Number.isInteger(n) && n > 0
      )
  );
}

// п29.9 (ADR-0243): боєць носить одну броню — легку або важку.
function validArmor(equipped: Readonly<Record<string, SoldierEquipment | null>> | undefined): boolean {
  return Object.values(equipped ?? {}).every((eq) => !(eq?.armor && eq.light));
}

// п75.3 (ADR-0352 п. 7, 17): виріб зі здобичі — один із шести, поле лише за наявності.
function validLoot(equipped: Readonly<Record<string, SoldierEquipment | null>> | undefined): boolean {
  return Object.values(equipped ?? {}).every((eq) => eq?.loot === undefined || isLootItem(eq.loot));
}

// п29.8: модуль у записі екіпірування — лише на зброї «Кузні», якій пасує.
function validWeaponMods(equipped: Readonly<Record<string, SoldierEquipment | null>> | undefined): boolean {
  return Object.values(equipped ?? {}).every(
    (eq) =>
      eq?.mod === undefined || (isWeaponMod(eq.mod) && eq.weapon !== undefined && isForgeWeapon(eq.weapon) && moduleFits(eq.weapon, eq.mod))
  );
}

function copyModded(
  m: Partial<Record<ForgeWeaponId, Partial<Record<WeaponModId, number>>>>
): Partial<Record<ForgeWeaponId, Partial<Record<WeaponModId, number>>>> {
  return Object.fromEntries(Object.entries(m).map(([w, per]) => [w, { ...per }]));
}

// п19.3 (ADR-0161): перелік перехоплювачів — 1..MAX_FIGHTERS, id цілі за зростанням, відомий
// регіон і стан, HP 0..макс., у бою — не більше одного.
const FIGHTER_STATUSES: readonly string[] = ['на базі', 'погоня', 'бій', 'ремонт'];
const FIGHTER_SYSTEMS: readonly (string | undefined)[] = [undefined, 'mast', 'afterburner'];
// п59.2 (ADR-0314 п. 10): у чинному форматі (`withPilot`) — пілот з позивним і цілим числом збитих ≥ 0, бронеплити — так чи
// відсутні; HP — до найбільшого машини (з бронеплитами — 6).
// п68.2 (ADR-0331 кандидатне 7): навички — відомі, по одній на звання з його пари, не вище досягнутого; наставництво — ціле
// від 0 до збитих. Поля необов'язкові: без них — типові навички й досвід зі збитих (сейв v1.3.0).
function validPilot(p: unknown): boolean {
  const callsign = at(p, 'callsign');
  const downed = at(p, 'downed');
  const mentored = at(p, 'mentored');
  const skills = at(p, 'skills');
  if (typeof callsign !== 'string' || callsign.length === 0 || !isInt(downed) || downed < 0) return false;
  if (mentored !== undefined && !(isInt(mentored) && mentored >= 0 && mentored <= downed)) return false; // +1 лише разом зі збитим
  if (skills === undefined) return true;
  if (!Array.isArray(skills) || skills.length === 0) return false;
  const pilot = p as Pilot;
  if (skills.length > pilotLevel(pilot)) return false;
  return skills.every((s, i) =>
    pilotSkillOptions({ ...pilot, skills: skills.slice(0, i) as PilotSkill[] }, i + 1).includes(s as PilotSkill)
  );
}
function validFighters(list: unknown, withPilot = false): boolean {
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_FIGHTERS) return false;
  let prev = 0;
  for (const f of list as (Fighter | null)[]) {
    if (f === null || typeof f !== 'object' || !Number.isInteger(f.id) || f.id <= prev || f.id > MAX_FIGHTERS) return false;
    if (!(REGION_IDS as readonly string[]).includes(f.region) || !FIGHTER_STATUSES.includes(f.status)) return false;
    if (withPilot && (!validPilot(f.pilot) || ![undefined, true].includes(f.armorPlates))) return false;
    if (!FIGHTER_SYSTEMS.includes(f.system)) return false; // п67.2 (ADR-0329): слот «система» — щогла, форсаж чи порожній
    const pos = f.pos as Vec2 | null; // п53.3: з диска — і null
    if (
      !Number.isInteger(f.hp) ||
      f.hp < 0 ||
      f.hp > fighterMaxHp(withPilot ? f : { armorPlates: f.armorPlates }) ||
      pos === null ||
      typeof pos !== 'object'
    )
      return false;
    // аудит Vibe PR #522: клітинка — цілі в межах світу; лічильник ремонту — лише в ремонті, 1..16
    if (!Number.isInteger(pos.x) || !Number.isInteger(pos.y) || pos.x < 0 || pos.y < 0 || pos.x >= WORLD_W || pos.y >= WORLD_H)
      return false;
    const left = f.repairTicksLeft;
    if (f.status === 'ремонт' ? !Number.isInteger(left) || left! < 1 || left! > FIGHTER_REPAIR_TICKS : left !== undefined) return false;
    prev = f.id;
  }
  // аудит PR #522: на один зонд — один перехоплювач; п69.2 (ADR-0332 кандидатне 2): або одна ланка (ведений не рахується)
  const all = list as Fighter[];
  if (!all.every((f) => validWing(f, all))) return false;
  const leads = all.filter((f) => f.wingOf === undefined);
  const chased = leads.filter((f) => f.targetId != null).map((f) => f.targetId);
  return leads.filter((f) => f.status === 'бій').length <= 1 && new Set(chased).size === chased.length;
}

// п69.2 (ADR-0332 кандидатне 2): ланка — рівно пара `wing` ↔ `wingOf` одного ангара, з тим самим зондом, обидві в погоні
// чи обидві в бою; ведений сам не веде; без полів — машина без ланки (сейви до v1.5.0).
function validWing(f: Fighter, all: readonly Fighter[]): boolean {
  if (f.wing === undefined && f.wingOf === undefined) return true;
  if (f.wing !== undefined && f.wingOf !== undefined) return false;
  const other = all.find((g) => g.id === (f.wing ?? f.wingOf));
  if (other === undefined || other === f) return false;
  const pair = f.wing !== undefined ? other.wingOf === f.id && other.wing === undefined : other.wing === f.id && other.wingOf === undefined;
  return (
    pair && other.region === f.region && f.targetId != null && other.targetId === f.targetId && other.status === f.status && inFlight(f)
  );
}

// #1074 (#1070): запис оперативника ростеру — поля, які читає бій і панелі: HP 0..maxHp, живий ⇔ HP > 0 (загиблих
// прибирає підсумок бою), AP 0..maxAp, клітинка — цілі, зброя — профіль пострілу (зброю «Кузні» deserializeParty бере
// з каталогу за видачею, «Гарт» — з сейва). Інакше сейв ламав би бій пізніше, а не відмовою при завантаженні (К6).
function validSoldier(s: unknown): boolean {
  if (!isObj(s) || typeof s.id !== 'string' || typeof s.name !== 'string' || s.side !== 'player') return false;
  const { hp, maxHp, ap, maxAp, kills, firingAccuracy: acc, armor } = s;
  if (!isInt(maxHp) || !isInt(hp) || hp < 0 || hp > maxHp || s.alive !== hp > 0) return false;
  if (!isInt(maxAp) || !isInt(ap) || ap < 0 || ap > maxAp) return false;
  if (!isInt(kills) || kills < 0 || typeof acc !== 'number' || !(acc >= 0) || typeof s.overwatch !== 'boolean') return false;
  if (armor !== undefined && !(isInt(armor) && armor >= 0)) return false;
  return isInt(at(s.pos, 'x')) && isInt(at(s.pos, 'y')) && validWeapon(s.weapon);
}
// Профіль зброї: цілі шкода й дальність не від'ємні, у кожного режиму ціна в AP — ціле від 1 (дозор і постріл
// віднімають її з AP), постріли — цілі.
function validWeapon(w: unknown): boolean {
  const nat = (n: unknown): boolean => isInt(n) && n >= 0;
  if (!isObj(w) || typeof w.name !== 'string' || !nat(w.range) || !isObj(w.modes)) return false;
  const dmg = w.damage;
  if (!Array.isArray(dmg) || dmg.length !== 2 || !nat(dmg[0]) || !nat(dmg[1]) || dmg[0] > dmg[1]) return false;
  const modes = w.modes;
  return (['auto', 'snap', 'aimed'] as const).every((m) => {
    const apCost = at(modes[m], 'apCost');
    return isInt(apCost) && apCost >= 1 && typeof at(modes[m], 'accuracyMod') === 'number' && nat(at(modes[m], 'shots'));
  });
}

// Issue #917: елемент черги «Кузні» — об'єкт з рядком id і цілим ticksLeft (розбір читає o.id — інакше null
// у черзі давав TypeError замість відмови «Кузня»).
function validQueueOrder(o: unknown): boolean {
  return typeof at(o, 'id') === 'string' && isInt(at(o, 'ticksLeft'));
}
// п19.3: замовлення перехоплювача в черзі «Кузні» — з відомим регіоном (у сейвах v1–v3 їх немає — checkSource), а перехоплювачів
// разом із замовленими — не більше MAX_FIGHTERS.
function validInterceptorOrders(queue: readonly unknown[], fighters: number): boolean {
  const orders = queue.filter((o): o is { id: string; region?: unknown } => at(o, 'id') === 'interceptor');
  return orders.every((o) => (REGION_IDS as readonly string[]).includes(o.region as string)) && fighters + orders.length <= MAX_FIGHTERS;
}
// п18.2: трофеї в сейві — об'єкт лише з відомими типами і цілими ≥ 0.
// п22.5 (ADR-0187): техномант — id і ім'я; spec і done необов'язкові (v4), якщо є — відомі.
function validScientist(s: unknown): boolean {
  if (s === null || typeof s !== 'object') return false;
  const r = s as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.name === 'string' &&
    (r.spec === undefined || SCIENTIST_SPECS.includes(r.spec as never)) &&
    (r.done === undefined || (Number.isInteger(r.done) && (r.done as number) >= 0))
  );
}

// п25.2: план v7 — 12 місць; «Лабораторія» (I–II) і «Кузня» (I) на своїх місцях, решта — вільні чи шість видів
// з рівнем 1..найвищий; будівництво — null або новий вид на вільному місці (рівень I) чи наступний рівень того ж виду.
function validRoom(r: unknown): r is { kind: string; level: number } {
  if (r === null || typeof r !== 'object' || Array.isArray(r)) return false;
  const o = r as Record<string, unknown>;
  return (
    Object.keys(o).length === 2 &&
    typeof o.kind === 'string' &&
    Object.prototype.hasOwnProperty.call(ROOMS, o.kind) &&
    Number.isInteger(o.level) &&
    (o.level as number) >= 1 &&
    (o.level as number) <= roomMaxLevel(o.kind as never)
  );
}

function validBasePlan(b: unknown, completed: readonly string[]): b is BasePlan {
  if (b === null || typeof b !== 'object' || Array.isArray(b)) return false;
  const o = b as Record<string, unknown>;
  if (Object.keys(o).length !== 3 || !Array.isArray(o.places) || o.places.length !== BASE_PLACES) return false;
  // аудит PR #575: новобранців «Казарм» — не більше, ніж рівнів «Казарм», що вже були (лічильник не меншає при зносі)
  if (!Number.isInteger(o.recruited) || (o.recruited as number) < 0 || (o.recruited as number) > BASE_PLACES * 3) return false; // п66.2: «Казарма» III
  const places = o.places as unknown[];
  for (let p = 0; p < BASE_PLACES; p++) {
    const r = places[p];
    if (p === LAB_PLACE || p === FORGE_PLACE) {
      if (!validRoom(r) || r.kind !== (p === LAB_PLACE ? 'lab' : 'forge')) return false;
    } else if (r !== null && (!validRoom(r) || !BUILD_KINDS.includes(r.kind as never))) return false;
  }
  if (o.build === null) return true;
  const c = o.build as Record<string, unknown> | undefined;
  if (c === undefined || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).length !== 4) return false;
  if (!Number.isInteger(c.place) || (c.place as number) < 0 || (c.place as number) >= BASE_PLACES) return false;
  if (!Number.isInteger(c.ticksLeft) || (c.ticksLeft as number) < 1 || (c.ticksLeft as number) > BUILD_TICKS) return false;
  const here = places[c.place as number] as { kind: string; level: number } | null;
  if (here === null) return BUILD_KINDS.includes(c.kind as never) && c.level === 1;
  // аудит PR #575: «Лабораторія» II будується лише після «Розширення лабораторії» (buildBlocker)
  if (c.kind === 'lab' && !completed.includes(LAB_EXTENSION_PROJECT)) return false;
  return c.kind === here.kind && c.level === here.level + 1 && here.level < roomMaxLevel(here.kind as never);
}

function validModules(m: unknown): boolean {
  if (m === null || typeof m !== 'object' || Array.isArray(m)) return false;
  const r = m as Record<string, unknown>;
  return (
    Object.keys(r).every((k) => MODULE_IDS.includes(k as never)) &&
    MODULE_IDS.every(
      (k) => r[k] === undefined || (Number.isInteger(r[k]) && (r[k] as number) >= 0 && (r[k] as number) <= moduleMaxLevel(k))
    )
  );
}

function validBrew(q: unknown): boolean {
  return (
    Array.isArray(q) &&
    q.every(
      (o) =>
        o !== null &&
        typeof o === 'object' &&
        typeof o.id === 'string' &&
        isBrewItem(o.id) && // п22.7 (ADR-0189): і «Еліксир чемпіона» (аудит PR #553)
        Number.isInteger(o.ticksLeft) &&
        o.ticksLeft > 0 &&
        (o.count === undefined || o.count === 2 || o.count === 3) // п66.2: «Алхімічна» III
    )
  );
}

// п22.6 (ADR-0188): і необов'язковий `champion` — трофей чемпіона; п75.2 (ADR-0352 п. 4): і шість нових типів.
function validTrophies(t: unknown): boolean {
  if (t === null || typeof t !== 'object' || Array.isArray(t)) return false;
  // аудит PR #513: не `in` — він бачить ключі прототипу («constructor», «toString»)
  return Object.entries(t).every(([k, v]) => (isTrophyKind(k) || k === 'champion') && Number.isInteger(v) && (v as number) >= 0);
}

// п27.2 (ADR-0221): сюжетні картки v8 — показані: відомі id без повторів (старт — завжди); черга — показані без
// повторів, боєць — рядок, вибір — лише true і лише на картці з вибором; курсор — ціле 0..довжина журналу.
function validStoryEntry(e: unknown, seen: readonly string[]): e is StoryEntry {
  if (e === null || typeof e !== 'object' || Array.isArray(e)) return false;
  const o = e as Record<string, unknown>;
  if (!Object.keys(o).every((k) => k === 'card' || k === 'soldier' || k === 'choice' || k === 'regions')) return false;
  if (typeof o.card !== 'string' || !seen.includes(o.card)) return false;
  if (o.soldier !== undefined && typeof o.soldier !== 'string') return false;
  // п30.2 (ADR-0247): розвилка голів районів — вибір і пара різних районів, лише на своїй картці;
  // п30.3 (ADR-0248): угода — так само пара, покровитель — від одного до чотирьох різних районів
  const card = storyCard(o.card);
  // п36.7 (ADR-0270 п. 5): слід «Зради» — вибір і підозрювані (від двох, без повторів); хибне звинувачення — один
  // район без вибору (мовець — звинувачений)
  if (card.accuse || o.card === 'accuse-wrong') {
    const rg = o.regions;
    const many = card.accuse === true;
    return (
      (many ? o.choice === true : o.choice === undefined) &&
      Array.isArray(rg) &&
      (many ? rg.length >= 2 : rg.length === 1) &&
      new Set(rg as unknown[]).size === rg.length &&
      (rg as unknown[]).every((id) => REGION_IDS.includes(id as RegionId))
    );
  }
  if (card.districtAlly || card.deal || card.patron) {
    const rg = o.regions;
    const sizeOk = card.patron ? Array.isArray(rg) && rg.length >= 1 : Array.isArray(rg) && rg.length === 2;
    return (
      o.choice === true &&
      sizeOk &&
      new Set(rg as unknown[]).size === (rg as unknown[]).length &&
      (rg as unknown[]).every((id) => REGION_IDS.includes(id as RegionId))
    );
  }
  if (o.regions !== undefined) return false;
  return o.choice === undefined || (o.choice === true && storyCard(o.card).choice !== undefined);
}

function validStory(v: unknown, logLength: number): v is StoryState {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).length !== 3 || !Array.isArray(o.seen) || !Array.isArray(o.queue)) return false;
  if (!Number.isInteger(o.cursor) || (o.cursor as number) < 0 || (o.cursor as number) > logLength) return false;
  const seen = o.seen as unknown[];
  if (!seen.includes('start') || new Set(seen).size !== seen.length) return false;
  for (const id of seen) {
    if (typeof id !== 'string') return false;
    try {
      storyCard(id);
    } catch {
      return false;
    }
  }
  const queue = o.queue as unknown[];
  if (!queue.every((e) => validStoryEntry(e, seen as string[]))) return false;
  // аудит PR #590: вибір групи (інциденти районів) — не більше ніж на одній картці черги
  const groups = queue.flatMap((e) => (e.choice ? [storyCard(e.card).choiceGroup ?? e.card] : []));
  return new Set(queue.map((e) => e.card)).size === queue.length && new Set(groups).size === groups.length;
}

function copyStory(s: StoryState): StoryState {
  return {
    seen: s.seen.slice(),
    queue: s.queue.map((e) => ({ ...e, ...(e.regions ? { regions: e.regions.slice() } : {}) })),
    cursor: s.cursor,
  };
}

// Відновлює партію з JSON-рядка. rng відновлюється з позиції потоку
// (mulberry32(rngState) продовжує з того самого місця), тож подальші
// тики/дії дають лог байт-у-байт оригіналу (ADR-0026, критерій П5.2).
// п53.7 (Т.508): старі версії — спершу міграції кроками (migrateSave), далі читається лише формат v8.
export function deserializeParty(json: string): Party {
  const data = loadSave(json);
  const g = data.state.geo;
  // П11.2: блок науки зі сейву (може бути відсутнім — сейви до Фази 11)
  const rsv = data.state.research;
  // П11.3: блок цеху зі сейву (може бути відсутнім — сейви до П11.3)
  const wsv = data.state.workshop;
  // mulberry32(S) робить перший виклик зі стану S + INC — ідентично
  // наступному виклику оригіналу, що зупинився на S.
  const geo = createGeoGame({ seed: data.seed, rng: mulberry32(g.rngState) });
  geo.minute = g.minute;
  geo.base = { x: g.base.x, y: g.base.y };
  geo.probes = g.probes.map((u) => ({ ...u, pos: { ...u.pos }, target: { ...u.target } }));
  geo.log = g.log.slice();
  geo.spawnChance = g.spawnChance;
  geo.maxProbes = g.maxProbes;
  geo.nextId = g.nextId;
  // П7.4 (ADR-0032): відсутнє поле intercept (старі сейви) = боєготовий на базі;
  // rng відновлюється з позиції потоку mulberry32 — бій продовжується байт-у-байт.
  const sv = data.state.intercept;
  const ic = sv !== undefined ? createIntercept({ rng: mulberry32(sv.rngState), seed: data.seed }) : createIntercept(data.seed);
  if (sv !== undefined) {
    // п19.3 (ADR-0161): перелік; сейв v4 до п19.3 — один перехоплювач (oneFighter; v1–v3 — у regionsV4)
    ic.fighters = sv.fighters ? sv.fighters.map((f) => ({ ...f, pos: { ...f.pos } })) : [oneFighter(sv)];
    ic.probeHp = { ...sv.probeHp };
    ic.activeProbeId = sv.activeProbeId;
    ic.round = sv.round;
    ic.log = sv.log.slice();
  }
  // П8.2 (ADR-0033): відсутні поля (старі сейви) = «триває» + пресет «норма» (DEFAULT_PRESET).
  const cc = data.state.campaign!; // з v3 — обов'язкова (v1–v2 — threatV3)
  const soldiers = data.state.roster.soldiers.map((s) => ({ ...s, pos: { ...s.pos } }));
  // п20.6 (ADR-0170, аудит PR #533): профіль зброї «Кузні» — з каталогу за видачею, а не з сейва: зміна чисел
  // зброї (тут — «Град» ×0,6) діє і на вже видану в старих сейвах. «Гарт» — як у сейві (RIFLE не змінювався).
  const weaponOfSv = data.state.workshop?.equipped ?? {};
  for (const s of soldiers) {
    const w = entryOf(weaponOfSv, s.id)?.weapon;
    if (w !== undefined && isForgeWeapon(w)) s.weapon = weaponWith(w, entryOf(weaponOfSv, s.id)?.mod); // п29.8: з модулем
  }
  const party: Party = {
    seed: data.seed,
    geo,
    roster: {
      soldiers,
      hired: data.state.roster.hired,
      hospital: { ...data.state.roster.hospital },
      careers: copyCareers(soldiers, data.state.roster.careers!), // п16.2: з v2 — обов'язкові (v1 — careersV2)
      ...copyPick(data.state.roster.pick),
    },
    econ: {
      money: data.state.econ.money,
      lastAllowanceDay: data.state.econ.lastAllowanceDay,
      log: data.state.econ.log.slice(),
    },
    intercept: ic,
    campaign: {
      status: cc.status,
      preset: cc.preset,
      score: cc.score ? { ...cc.score } : null,
      victoryDay: cc.victoryDay,
      // п18.3 (загроза, v1–v2 — threatV3), п19.2 (райони, v1–v3 — regionsV4), п23.4 (інциденти, v1–v5 — incidentsV6)
      defeatDay: cc.defeatDay ?? null,
      threat: cc.threat!,
      threatCursor: cc.threatCursor!,
      ...campaignBattleFields(cc),
      regions: copyRegions(cc.regions!),
      trustCursor: cc.trustCursor!,
      incidents: copyIncidents(cc.incidents!),
      ...('second' in cc && cc.second !== undefined ? { second: copySecond(cc.second) } : {}), // п27.4 (ADR-0223)
      ...('allies' in cc && cc.allies !== undefined ? { allies: cc.allies.slice() } : {}), // п30.2 (ADR-0247)
      ...('doctrine' in cc && cc.doctrine !== undefined ? { doctrine: cc.doctrine } : {}), // п30.3 (ADR-0248)
      ...('third' in cc && cc.third !== undefined ? { third: copyThird(cc.third) } : {}), // п30.7 (ADR-0252)
      ...('betrayal' in cc && cc.betrayal !== undefined ? { betrayal: copyBetrayal(cc.betrayal) } : {}), // п36.6 (ADR-0270)
      ...('siege' in cc && cc.siege !== undefined ? { siege: copySiege(cc.siege) } : {}), // п40.2 (ADR-0277)
      ...ngFields(cc), // п33.2 (ADR-0265)
    },
    // П9.2: відсутнє поле hints (старі сейви) = усі підказки ще не показано.
    hints: { ...defaultHints(), ...(data.state.hints ?? {}) },
    // П11.2 (ADR-0058): відсутнє поле research (сейви до Фази 11) = порожня
    // наука: без техномантів, 2 слоти, порожні протоколи і пул (критерій П11.2).
    // П12.6: ключі протоколів мігруються зі старих українських значень
    // (сейви ≤0.3.0) на англійські — стан у пам'яті однаковий з новою партією.
    research:
      rsv !== undefined
        ? {
            // п22.5 (EARS 7): v4 — «Дослідник» рівня 1 (done 0)
            scientists: rsv.scientists.map((s) => ({ id: s.id, name: s.name, spec: s.spec ?? 'researcher', done: s.done ?? 0 })),
            hired: rsv.hired,
            slots: rsv.slots,
            active: rsv.active.map((p) => ({ id: migrateProjectKey(p.id), invested: p.invested })),
            completed: rsv.completed.map(migrateProjectKey),
            pool: rsv.pool,
            lastSalaryDay: rsv.lastSalaryDay,
            log: rsv.log.map((e) =>
              e.type === 'project_started' || e.type === 'project_completed' ? { ...e, id: migrateProjectKey(e.id) } : e
            ),
            trophies: { ...emptyTrophies(), ...(rsv.trophies ?? {}) },
          }
        : createResearch(),
    // П11.3 (ADR-0058): відсутнє поле workshop (сейви до П11.3) = порожня
    // «Кузня»: без замовлень, порожній склад (критерій сейв-сумісності П11.3).
    // П12.6: ключі предметів мігруються зі старих українських значень.
    workshop:
      wsv !== undefined
        ? {
            queue: wsv.queue.map((o) =>
              o.id === 'interceptor'
                ? { id: 'interceptor' as const, ticksLeft: o.ticksLeft, region: o.region }
                : { id: migrateItemKey(o.id), ticksLeft: o.ticksLeft }
            ),
            store: {
              ...emptyStore(),
              ...Object.fromEntries(Object.entries(wsv.store).map(([k, v]) => [migrateItemKey(k), v])),
            },
            equipped: Object.fromEntries(Object.entries(wsv.equipped ?? {}).map(([id, eq]) => [id, { ...eq }])),
            log: wsv.log.map((e) => {
              if (e.type === 'order' || e.type === 'produced') return { ...e, id: migrateItemKey(e.id) };
              // equip/unequip — предмети оперативників (gun-module сюди не
              // потрапляє за конструкцією ядра — guard у equipItem/unequipItem)
              if (e.type === 'equip' || e.type === 'unequip') return { ...e, id: migrateItemKey(e.id) as SoldierItemId };
              return e;
            }),
            brew: (wsv.brew ?? []).map((o) => ({ ...o, id: o.id as ItemId })),
            ...(wsv.modded ? { modded: copyModded(wsv.modded) } : {}),
          }
        : createWorkshop(),
    base: copyBasePlan(data.state.base!), // п25.2: з v7 — обов'язковий (v1–v6 — basePlanV7)
    story: { seen: [], queue: [], cursor: 0 }, // нижче: копія v8 чи міграція (потрібна вся партія)
  };
  // п27.2 (ADR-0220 п. 9, EARS 3): v8 — копія; v1–v7 — пройдені віхи показані без черги (storyV8, migratedStory)
  party.story = data.state.story !== undefined ? copyStory(data.state.story) : migratedStory(party);
  reconcileLastingChoices(party); // #762: доктрина й покровитель — звірка з показаними картками
  // п29.9 (ADR-0243): надіта «Композитна броня» сейву до п29.9 стає важкою (броня «Панцира» — з кар'єри)
  migrateCompositeArmor(party.workshop, party.roster.soldiers, (id) =>
    careerOf(party.roster, id)?.branches?.sergeant === 'plating' ? PLATING_ARMOR : 0
  );
  return party;
}

// #762: доктрина й покровитель — тривалі рішення сюжетних карток (chooseStory ставить рішення й знімає картку
// одним кроком). Рішення є, а картки в seen немає (сейв, зібраний поза грою) — картка вважається показаною, як
// самоузгоджує storyTick; картка цього рішення ще чекає вибору в черзі — сейв пошкоджено (вибір удруге переписав би
// рішення).
function reconcileLastingChoices(party: Party): void {
  const story = party.story;
  const chosen: readonly (readonly [string, boolean])[] = [
    ['doctrine', party.campaign.doctrine !== undefined],
    ['patron', patronOf(party.campaign.regions) !== null],
  ];
  for (const [card, done] of chosen) {
    if (!done) continue;
    if (story.queue.some((e) => e.card === card)) fail('Пошкоджені дані збереження: сюжетні картки');
    if (!story.seen.includes(card)) story.seen.push(card);
  }
}

// Абстракція слоту (ADR-0026): ядро бачить лише рядок-значення за номером;
// localStorage підключається у main.ts, тести ядра — на моках сховища.
export interface SlotStore {
  read(slot: number): string | null;
  write(slot: number, data: string): void;
  remove(slot: number): void;
}

function assertSlot(slot: number): void {
  if (!Number.isInteger(slot) || slot < 1 || slot > SAVE_SLOTS) {
    throw new Error('Номер слоту має бути цілим від 1 до ' + SAVE_SLOTS);
  }
}

export function saveToSlot(store: SlotStore, slot: number, party: Party, savedAt: string = ''): void {
  assertSlot(slot);
  store.write(slot, serializeParty(party, savedAt));
}

export function loadFromSlot(store: SlotStore, slot: number): Party {
  assertSlot(slot);
  const json = store.read(slot);
  if (json === null) {
    throw new RuleError('save.empty', { n: slot });
  }
  return deserializeParty(json);
}

export function slotIsEmpty(store: SlotStore, slot: number): boolean {
  assertSlot(slot);
  return store.read(slot) === null;
}

export function eraseSlot(store: SlotStore, slot: number): void {
  assertSlot(slot);
  store.remove(slot);
}

// Метадані слоту (ADR-0026, п.4): дата/сід/тик/баланс/живі солдати —
// похідні від збереженого стану, окремо не дублюються.
export interface SlotMeta {
  savedAt: string;
  seed: number;
  day: number;
  minute: number;
  money: number;
  aliveSoldiers: number;
}

export function slotMeta(json: string): SlotMeta {
  const data = loadSave(json);
  return {
    savedAt: data.savedAt,
    seed: data.seed,
    // доба = floor(хвилини / 1440) + 1 — та сама формула, що geoDay (geo.ts)
    day: Math.floor(data.state.geo.minute / 1440) + 1,
    minute: data.state.geo.minute,
    money: data.state.econ.money,
    aliveSoldiers: data.state.roster.soldiers.length,
  };
}
