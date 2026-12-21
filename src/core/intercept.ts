// src/core/intercept.ts
// П7.2 (ADR-0032): ядро перехоплення НЛО у повітрі — винищувач, погоня, раундовий бій.
// ADR-0002: чисте ядро без DOM/Canvas.
// ADR-0003: детермінізм через ін'єктований RNG — окремо від geo.rng: траєкторія
// геосцени не витягається і не зсувається, перехоплення байт-у-байт не змінює світ.
// ADR-0006: запуск — лише на виявлений НЛО у стані «летить» (невиявлені невидимі).
//
// Патерн ізоляції шарів (як economy.ts, ADR-0008/0021): geo.ts нічого не знає про
// винищувача; стан перехоплення живе в InterceptState поруч із GeoState.
// Погоня триває на тіках геосцени: винищувач швидший за НЛО (рух за Чебишевим
// з замиканням по X, як радар), геосцена живе своїм життям — час не «заморожений».
// Раунди не споживають тіки геосцени (як у тактичному бою — час «заморожений»
// на час бою). Винищувач не знищується — MVP-спрощення (ADR-0032): HP до нуля →
// вимушене переривання бою.
//
// Числа (швидкості, HP, шанси за дистанціями, ремонт) — константи; підбір масивними
// симуляціями — П7.6, тут початкові MVP-значення.

import { RuleError } from './rules';
import { mulberry32, type RNG, type StatefulRng, type Vec2 } from './combat';
import { creditShotDownBonus, hirePrice, spend, type EconomyState } from './economy';
import { WORLD_W, chebyshevWrap, type GeoState, type Probe, type SensorCell } from './geo';
import { DEFAULT_PRESET, type DifficultyPreset } from './campaign';
import { readySoldiers, type Roster } from './squad';
import { REGION_NAMES, type RegionId, type Regions } from './regions';
import { CALLSIGNS, PILOT_CALLSIGN_POOL } from './career';

export const FIGHTER_MAX_HP = 4; // базове HP машини; з бронеплитами — fighterMaxHp (п59.2)
export const FIGHTER_STEPS_PER_TICK = 2; // до 2 клітин за тік — швидший за будь-який НЛО (1 кл./тік)
// п67.2 (ADR-0329 п. 2): «Форсаж» — у погоні до 3 клітин за тік
export const AFTERBURNER_STEPS_PER_TICK = 3;
// п67.2 (ADR-0329 п. 1): «Сенсорна щогла» — сенсор ангара машини радіусом 3 замість SENSOR_RANGE (2)
export const MAST_SENSOR_RANGE = 3;
export const FIGHTER_REPAIR_TICKS = 16; // ремонт: 16 тіків (8 год) — гроші + тіки (П7.4)
export const FIGHTER_REPAIR_COST = 50; // MVP-значення; фіналізація — П7.6
// П11.3 (ADR-0058): гарматний модуль (виробництво цеху, екіпірування на
// геосцені) — +2 пошкодлення за раунд ПОВІТРЯНОГО БОЮ, доки встановлено.
// Додається до урону влучання (промах не«дограє» бонусом); на шанси і
// споживання rng не впливає — бої без модуля байт-у-байт незмінні.
export const GUN_MODULE_DAMAGE = 2;
// п59.2 (ADR-0314 п. 4, 17): модуль «Бронеплити» — +2 до найбільшого HP машини, доки встановлено (4 → 6).
export const ARMOR_PLATES_HP = 2;

// п59.2 (ADR-0314 п. 1–3, 15): пілот перехоплювача — позивний і збиті зонди. Звання не зберігається — обчислюється
// з досвіду (`pilotRank` від `pilotExperience`, п68.2; як `rankOf` у career.ts): 0 «Курсант», 1 ★ «Пілот» (3), 2 ★★ «Ас» (8), 3 ★★★ «Легенда» (15).
export const PILOT_RANK_THRESHOLDS = [0, 3, 8, 15] as const;
const PILOT_HIT_BONUS = 0.1; // ★: шанс влучання перехоплювача +10 пп на кожній дистанції (не вище 100 %)
const PILOT_EVADE_BONUS = 0.1; // ★★: шанс влучання зонда −10 пп (не нижче 5 %)
const PILOT_PROBE_HIT_MIN = 0.05;
const PILOT_DAMAGE_BONUS = 1; // «Удар»: +1 урону при влучанні
const PILOT_TOUGHNESS_HP = 1; // п68.2 (ADR-0331 п. 1, 6): «Живучість» — +1 до найбільшого HP машини (4 → 5, з плитами 6 → 7)
const PILOT_QUICK_REPAIR_TICKS = 8; // п68.2 (ADR-0331 п. 6): «Швидкий ремонт» — 8 тіків (4 год) замість 16
export const MENTOR_RANK = 2; // п68.2 (ADR-0331 п. 3, кандидатне 4): наставник — ★★ «Ас» і вище; молодшим — +1 досвіду за збитий

// п68.2 (ADR-0331, кандидатне рішення 1–3): навичка пілота — одна на кожне звання з пари; ідентифікатори — не текст.
export type PilotSkill = 'accuracy' | 'evasion' | 'toughness' | 'strike' | 'quickRepair';

export interface Pilot {
  callsign: string; // з хвоста пулу позивних (`pilotCallsign`)
  downed: number; // збиті зонди за всю службу (+1 за зонд)
  skills?: PilotSkill[]; // п68.2: обрані навички — [i] для звання i + 1, по порядку; без поля — типові (перша з пари)
  mentored?: number; // п68.2: досвід наставництва понад збиті (+1 за зонд поруч з Асом чи Легендою); без поля — 0
}

// п68.2 (ADR-0331 кандидатне 1): досвід — збиті плюс наставництво; звання — з досвіду.
export function pilotExperience(p: Readonly<Pilot>): number {
  return p.downed + (p.mentored ?? 0);
}

export function pilotLevel(p: Readonly<Pilot>): number {
  return pilotRank(pilotExperience(p));
}

// Пара навичок звання `rank` (1..3); перша — типова, доки гравець не обрав. ★★: друга з пари ★ (від обраної чи
// типової ★) або «Живучість».
export function pilotSkillOptions(p: Readonly<Pilot>, rank: number): readonly [PilotSkill, PilotSkill] {
  if (rank === 1) return ['accuracy', 'evasion'];
  if (rank === 2) return [(p.skills?.[0] ?? 'accuracy') === 'accuracy' ? 'evasion' : 'accuracy', 'toughness'];
  return ['strike', 'quickRepair'];
}

// Чинні навички за досягнутими званнями: обрана або перша з пари. Без вибору — «Влучність», «Ухил», «Удар», як у v1.3.0.
export function pilotSkills(p: Readonly<Pilot>): PilotSkill[] {
  const out: PilotSkill[] = [];
  const rank = pilotLevel(p);
  for (let r = 1; r <= rank; r++) {
    const chosen = p.skills?.[r - 1];
    out.push(chosen ?? pilotSkillOptions({ ...p, skills: out }, r)[0]);
  }
  return out;
}

function hasPilotSkill(p: Readonly<Pilot>, skill: PilotSkill): boolean {
  return pilotSkills(p).includes(skill);
}

// Звання пілота за збитими: найвищий досягнутий поріг.
export function pilotRank(downed: number): number {
  let rank = 0;
  for (let r = 1; r < PILOT_RANK_THRESHOLDS.length; r++) if (downed >= PILOT_RANK_THRESHOLDS[r]) rank = r;
  return rank;
}

// Збитих до наступного звання (для «збито N / M»); null — «Легенда».
export function pilotNextThreshold(downed: number): number | null {
  const rank = pilotRank(downed);
  return rank + 1 < PILOT_RANK_THRESHOLDS.length ? PILOT_RANK_THRESHOLDS[rank + 1] : null;
}

// п59.2 (ADR-0314 п. 19, п. 11): позивний пілота — чиста функція від сіду партії й id машини, без rng. Пілоти беруть
// останні PILOT_CALLSIGN_POOL позивних пулу — бійцям їх не дають (`newCareer`). Три машини — три різні позивні.
export function pilotCallsign(seed: number, fighterId: number): string {
  const offset = (Math.imul(seed >>> 0, 0x9e3779b1) >>> 0) % PILOT_CALLSIGN_POOL;
  return CALLSIGNS[CALLSIGNS.length - PILOT_CALLSIGN_POOL + ((offset + fighterId - 1) % PILOT_CALLSIGN_POOL)];
}

// Найбільше HP машини: базове і бронеплити.
// п68.2 (ADR-0331 п. 1): «Живучість» пілота — +1; типовою не буває, тож без вибору HP як у v1.3.0. Пілот необов'язковий —
// перевірка сейвів до v9 (без пілотів) кличе цю саму функцію без нього.
export function fighterMaxHp(f: Pick<Fighter, 'armorPlates'> & { pilot?: Readonly<Pilot> }): number {
  const tough = f.pilot !== undefined && hasPilotSkill(f.pilot, 'toughness');
  return FIGHTER_MAX_HP + (f.armorPlates ? ARMOR_PLATES_HP : 0) + (tough ? PILOT_TOUGHNESS_HP : 0);
}

// Шанси та урон за дистанціями (ADR-0032): впритул — максимальна ефективність
// винищувача і максимальна небезпека у відповідь; далека — безпечно, але шанси низькі.
export type InterceptRange = 'далека' | 'середня' | 'впритул';

export interface RangeProfile {
  fighterHitChance: number;
  fighterDamage: [number, number];
  probeHitChance: number;
  probeDamage: [number, number];
}

export const RANGE_PROFILES: Record<InterceptRange, RangeProfile> = {
  далека: { fighterHitChance: 0.25, fighterDamage: [1, 1], probeHitChance: 0.1, probeDamage: [1, 1] },
  середня: { fighterHitChance: 0.45, fighterDamage: [1, 2], probeHitChance: 0.3, probeDamage: [1, 2] },
  впритул: { fighterHitChance: 0.7, fighterDamage: [2, 3], probeHitChance: 0.55, probeDamage: [1, 3] },
};

export const PROBE_INTERCEPT_HP = { розвідник: 3, збирач: 5 } as const; // HP НЛО у повітряному бою

// п19.3 (ADR-0159 п. 4, 13; ADR-0161): до трьох перехоплювачів, кожен — в ангарі свого регіону.
// Перший (id 1) — безкоштовний, регіон «Північ», ангар — вузол «Рубіж» (`geo.base`), тож без
// купівлі погоні, бої й журнал перехоплень — байт-у-байт як у v0.10.0. Ангари решти регіонів —
// константи (власні числа, без імпорту regions.ts — цикл імпортів, урок Т.205).
export const MAX_FIGHTERS = 3;
export const HANGARS: Record<RegionId, Vec2> = {
  west: { x: 2, y: 4 },
  north: { x: 8, y: 4 }, // = вузол «Рубіж» (geo.base) — тест звіряє
  east: { x: 13, y: 4 },
  south: { x: 8, y: 7 },
};

// п19.3 (аудит PR #522): де стоїть перехоплювач — для текстів відмов: north («Шпилі», п21.2) —
// «у вузлі «Рубіж»» (як до п19.3), решта — «в ангарі «Промзона»» тощо (REGION_NAMES).
export function baseWhere(f: Pick<Fighter, 'region'>): string {
  return f.region === 'north' ? 'у вузлі «Рубіж»' : 'в ангарі «' + REGION_NAMES[f.region] + '»';
}

// Клітинка ангара регіону: north («Шпилі») — вузол «Рубіж» (geo.base), решта — HANGARS.
export function hangarPos(region: RegionId, geo: GeoState): Vec2 {
  return region === 'north' ? { ...geo.base } : { ...HANGARS[region] };
}

// п23.2 (ADR-0192 п. 9, ADR-0193): сенсори геосцени — клітинки ангарів, до яких приписано перехоплювач
// (будь-який статус), без повторів, за id перехоплювача; «Шпилі» — вузол (нового покриття не дає).
// п67.2 (ADR-0329, друга картка п. 5): машина зі щоглою (будь-який стан) — у клітинки поле `range` (MAST_SENSOR_RANGE);
// дві щогли в ангарі не додаються. Без щогли поля немає — радіус SENSOR_RANGE, сенсори як до п67.2.
export function hangarSensors(state: { readonly fighters: readonly Pick<Fighter, 'region' | 'system'>[] }, geo: GeoState): SensorCell[] {
  const out: SensorCell[] = [];
  for (const f of state.fighters) {
    const p: SensorCell = hangarPos(f.region, geo);
    const seen = out.find((c) => c.x === p.x && c.y === p.y);
    const cell = seen ?? p;
    if (f.system === 'mast') cell.range = MAST_SENSOR_RANGE;
    if (seen === undefined) out.push(cell);
  }
  return out;
}

// п67.2: кроки погони за тік — з «Форсажем» 3, інакше 2
function fighterSteps(f: Pick<Fighter, 'system'>): number {
  return f.system === 'afterburner' ? AFTERBURNER_STEPS_PER_TICK : FIGHTER_STEPS_PER_TICK;
}

// п67.2 (ADR-0329 п. 3): модуль слота «система» — «Сенсорна щогла» або «Форсаж», один на машину
export type FighterSystem = 'mast' | 'afterburner';

export type FighterStatus = 'на базі' | 'погоня' | 'бій' | 'ремонт';

// п59.2: машина в ангарі — одна перевірка замість літерала в кожному правилі (храповик ADR-0301 п. 12)
export function atBase(f: Readonly<{ status: FighterStatus }>): boolean {
  return f.status === 'на базі';
}

export interface Fighter {
  id: number; // п19.3: 1..3, порядок кидків RNG і обробки в тіку — за id
  region: RegionId; // п19.3: регіон ангара (погоня стартує з ангара, повернення — туди)
  hp: number;
  pos: Vec2;
  status: FighterStatus;
  targetId: string | null; // НЛО погоні (стан «погоня»)
  repairTicksLeft?: number; // тики ремонту, що залишилися (стан «ремонт»)
  gunModule?: boolean; // П11.3 (ADR-0058): встановлений гарматний модуль (+2 урону за раунд)
  armorPlates?: boolean; // п59.2 (ADR-0314 п. 4): встановлені бронеплити (+2 HP)
  system?: FighterSystem; // п67.2 (ADR-0329 п. 3): слот «система» — щогла або форсаж; без поля — порожній
  pilot: Pilot; // п59.2 (ADR-0314 п. 3): пілот при машині — перебазування й ремонт його не змінюють
  // п69.2 (ADR-0332 кандидатне 1): ланка — у ведучого id веденого, у веденого id ведучого; лише в погоні й бою
  wing?: number;
  wingOf?: number;
}

export type InterceptChoice = InterceptRange | 'відступ';

// п19.3: поле `fighter` (id перехоплювача) — лише коли перехоплювачів два і більше на момент
// події (з одним журнал байт-у-байт як у v0.10.0); `region` — ангар у рядках вильоту й повернення.
export interface FighterTag {
  fighter?: number;
  region?: RegionId;
}

// п69.2 (ADR-0332 кандидатне 5, 8): поля ланки — лише в бою ланкою (без ланки журнал байт-у-байт як у v1.4.0)
interface WingRound {
  wingHit?: boolean; // влучання веденого
  wingDamage?: number; // урон веденого зондові (0, якщо зонд уже добив ведучий)
}

export type InterceptEvent = (
  | { type: 'intercept_start'; probeId: string; pos: Vec2; minute: number; wing?: number }
  | { type: 'intercept_move'; from: Vec2; to: Vec2; minute: number }
  | { type: 'intercept_engage'; probeId: string; pos: Vec2; minute: number; wing?: number }
  | ({
      type: 'intercept_round';
      round: number;
      choice: InterceptChoice;
      fighterHit: boolean;
      fighterDamage: number;
      probeHit: boolean;
      probeDamage: number;
      minute: number;
    } & WingRound)
  | { type: 'intercept_break_off'; probeId: string; minute: number } // винищувач відступив
  | { type: 'intercept_aborted'; probeId: string; reason: 'probe_lost' | 'probe_landed' | 'fighter_damaged'; pos: Vec2; minute: number }
  | { type: 'probe_shot_down'; probeId: string; pos: Vec2; minute: number }
  | { type: 'fighter_returned'; pos: Vec2; minute: number }
  | { type: 'fighter_repair_start'; minute: number }
  | { type: 'fighter_repair_done'; minute: number }
  | { type: 'fighter_assigned'; from: RegionId; to: RegionId; minute: number } // п19.3: перепризначення
  | { type: 'wing_lead_out'; probeId: string; pos: Vec2; minute: number } // п69.2: ведучий з 0 HP виходить, ведений б'ється далі
) &
  FighterTag;

export interface InterceptState {
  rng: RNG; // окремий від geo.rng (ADR-0003/0032); спільний для всіх перехоплювачів (п19.3)
  seed: number; // п59.2: сід партії — для позивних пілотів нових машин (`pilotCallsign`); у сейв не пишеться
  fighters: Fighter[]; // п19.3: 1..MAX_FIGHTERS за зростанням id; [0] — перший (id 1)
  probeHp: Record<string, number>; // HP НЛО у повітряному бою (погоня не змінює geo)
  activeProbeId: string | null; // НЛО активного бою (стан «бій»; бій одночасно — один, п19.3)
  round: number; // номер раунду активного бою (1..)
  log: InterceptEvent[];
}

export interface InterceptOptions {
  seed?: number; // з rng — лише для позивних пілотів (п59.2)
  rng?: RNG;
}

export function createIntercept(seedOrOpts: number | InterceptOptions = 4242): InterceptState {
  const opts = typeof seedOrOpts === 'number' ? { seed: seedOrOpts } : seedOrOpts;
  const seed = opts.seed ?? 4242;
  return {
    rng: opts.rng ?? mulberry32(seed),
    seed,
    fighters: [
      { id: 1, region: 'north', hp: FIGHTER_MAX_HP, pos: { x: 0, y: 0 }, status: 'на базі', targetId: null, pilot: newPilot(seed, 1) },
    ],
    probeHp: {},
    activeProbeId: null,
    round: 0,
    log: [],
  };
}

// п59.2 (ADR-0314 п. 3, 18): новий пілот — Курсант без збитих.
export function newPilot(seed: number, fighterId: number): Pilot {
  return { callsign: pilotCallsign(seed, fighterId), downed: 0 };
}

// П7.3 (ADR-0032): подія перехоплення в журнал геосцени. Туман (ADR-0006):
// перехоплення можливе лише на виявлений НЛО, тож усі події — про виявлених;
// шар застосунку фільтрує журнал як завжди (невиявлені НЛО у подіях не трапляються).
function geoLog(state: InterceptState, geo: GeoState, e: InterceptEvent): void {
  state.log.push(e);
  geo.log.push(e);
}

// п19.3: позначка перехоплювача в події — лише коли їх два і більше (з одним — байт-у-байт).
function tag(state: InterceptState, f: Fighter, withRegion = false): FighterTag {
  if (state.fighters.length < 2) return {};
  return withRegion ? { fighter: f.id, region: f.region } : { fighter: f.id };
}

// п19.3: перехоплювач за id; без id — перший (виклики до п19.3 без змін).
export function fighterById(state: InterceptState, fighterId?: number): Fighter {
  const f = fighterId === undefined ? state.fighters[0] : state.fighters.find((x) => x.id === fighterId);
  if (!f) throw new Error('Немає перехоплювача ' + String(fighterId));
  return f;
}

// п19.3: перехоплювач у повітряному бою (бій одночасно — один) або null.
// п69.2 (ADR-0332 кандидатне 1): у ланці — ведучий; ведений — `wingmanOf`.
export function fighterInBattle(state: InterceptState): Fighter | null {
  return state.fighters.find((f) => f.status === 'бій' && isLead(f)) ?? null;
}

// п69.2 (ADR-0332 кандидатне 1): ведучий ланки чи машина без ланки — та, за якою читають погоню й бій.
function isLead(f: Readonly<Pick<Fighter, 'wingOf'>>): boolean {
  return f.wingOf === undefined;
}

// п69.2: ведений ланки ведучого `lead` або null (без ланки).
export function wingmanOf(state: InterceptState, lead: Readonly<Fighter>): Fighter | null {
  return lead.wing === undefined ? null : (state.fighters.find((g) => g.id === lead.wing) ?? null);
}

// п69.2: боєготова — на базі з повним HP (як вимагає startIntercept).
function combatReady(f: Readonly<Fighter>): boolean {
  return atBase(f) && f.hp >= fighterMaxHp(f);
}

// п69.2 (ADR-0332 кандидатне 3; перелік п. 2): ведений для ведучого `lead` — боєготова машина того самого ангара, крім
// ведучого, з найбільшим досвідом (рівні — менший id); третя лишається резервом. Немає — null (ланкою не летіти).
export function wingCandidate(state: InterceptState, lead: Readonly<Fighter>): Fighter | null {
  let best: Fighter | null = null;
  for (const g of state.fighters) {
    if (g === lead || g.region !== lead.region || !combatReady(g)) continue;
    if (best === null || pilotExperience(g.pilot) > pilotExperience(best.pilot)) best = g;
  }
  return best;
}

// п19.3: перехоплювач, що вже веде погоню чи бій за цим зондом (двоє на один зонд — ні).
function chaserOf(state: InterceptState, probeId: string): Fighter | null {
  return state.fighters.find((f) => inFlight(f) && f.targetId === probeId) ?? null;
}

// п69.2: машина в погоні чи бою (одна перевірка для ядра й сейва).
export function inFlight(f: Readonly<{ status: FighterStatus }>): boolean {
  return f.status === 'погоня' || f.status === 'бій';
}

// п19.3 (ADR-0161): новий перехоплювач (після виготовлення в «Кузні») — у стані «на базі»
// в ангарі регіону, повний HP, без модуля; id — наступний за найбільшим. п59.2: нова машина — новий Курсант.
export function addFighter(state: InterceptState, geo: GeoState, region: RegionId): Fighter {
  if (state.fighters.length >= MAX_FIGHTERS) {
    throw new Error('Перехоплювачів уже ' + MAX_FIGHTERS + ': більше не буває');
  }
  const id = Math.max(...state.fighters.map((f) => f.id)) + 1;
  const f: Fighter = {
    id,
    region,
    hp: FIGHTER_MAX_HP,
    pos: hangarPos(region, geo),
    status: 'на базі',
    targetId: null,
    pilot: newPilot(state.seed, id),
  };
  state.fighters.push(f);
  return f;
}

// п19.3 (ADR-0159 п. 4; рішення власника «А. Кілька в одному»): перепризначення — лише «на базі»,
// миттєве, у будь-який регіон (і той, що вийшов); у ангарі може стояти кілька перехоплювачів.
export function assignFighter(state: InterceptState, geo: GeoState, fighterId: number, region: RegionId): void {
  const f = fighterById(state, fighterId);
  if (!atBase(f)) {
    throw new RuleError('assign.away');
  }
  if (f.region === region) {
    throw new RuleError('assign.same');
  }
  const from = f.region;
  f.region = region;
  f.pos = hangarPos(region, geo);
  geoLog(state, geo, { type: 'fighter_assigned', from, to: region, minute: geo.minute, ...tag(state, f) });
}

// Позначити збитий НЛО у геосцені (П7.3, ADR-0032): НЛО сідає на місці падіння
// зі статусом «збитий» і стає місією через missionTargets (правила mission.ts
// не змінюються — воно, як і раніше, шукає приземлених/збитих за статусом).
function markShotDown(geo: GeoState, probeId: string): void {
  const probe = geo.probes.find((u) => u.id === probeId);
  if (probe) {
    probe.status = 'збитий';
    probe.landedTicksLeft = 0; // не зникає сам — чекає тактичної місії
  }
}

// Запуск перехоплення: лише виявлений НЛО у стані «летить» (ADR-0006); винищувач
// боєготовий (на базі, повний HP — ремонт блокує запуск, П7.4).
// п19.3: fighterId — обраний перехоплювач (без нього — перший); погоня стартує з його ангара.
// п69.2 (ADR-0332 кандидатне 3): `wing` — ланкою: ведений — `wingCandidate`; без нього — помилка виклику (кнопку
// «✦✦ Ланкою» інтерфейс показує, лише коли ведений є; текст відмови для гравця — картка п69.3).
export function startIntercept(
  state: InterceptState,
  geo: GeoState,
  probeId: string,
  fighterId?: number,
  opts: { wing?: boolean } = {}
): void {
  const f = fighterById(state, fighterId);
  if (!atBase(f)) {
    throw new RuleError('chase.away', { region: f.region }, { where: baseWhere(f) });
  }
  if (f.hp < fighterMaxHp(f)) {
    throw new RuleError('chase.damaged');
  }
  const probe = geo.probes.find((u) => u.id === probeId);
  if (!probe || !probe.detected || probe.status !== 'летить') {
    throw new RuleError('chase.target');
  }
  if (chaserOf(state, probeId)) {
    throw new RuleError('chase.taken');
  }
  const w = opts.wing ? wingCandidate(state, f) : null;
  if (opts.wing && w === null) {
    throw new Error('Ланкою не летіти: в ангарі немає другої боєготової машини');
  }
  f.status = 'погоня';
  f.targetId = probeId;
  f.pos = hangarPos(f.region, geo);
  if (w) {
    f.wing = w.id;
    w.wingOf = f.id;
    w.status = f.status;
    w.targetId = probeId;
    w.pos = { ...f.pos };
  }
  state.probeHp[probeId] = state.probeHp[probeId] ?? PROBE_INTERCEPT_HP[probe.kind];
  geoLog(state, geo, {
    type: 'intercept_start',
    probeId,
    pos: { ...probe.pos },
    minute: geo.minute,
    ...tag(state, f, true),
    ...(w ? { wing: w.id } : {}),
  });
}

// Крок погоні до НЛО за Чебишевим з замиканням по X (куля по горизонталі, як радар).
function stepTowardWrap(pos: Vec2, target: Vec2): Vec2 {
  let dx = target.x - pos.x;
  if (dx > WORLD_W / 2) dx -= WORLD_W;
  if (dx < -WORLD_W / 2) dx += WORLD_W;
  const dy = target.y - pos.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return { x: (pos.x + Math.sign(dx) + WORLD_W) % WORLD_W, y: pos.y };
  }
  return { x: pos.x, y: pos.y + Math.sign(dy) };
}

// Один тік геосцени для перехоплення (викликає шар застосунку після geoTick).
// Погоня: зближення; НЛО сів чи зник з трекінгу до завершення погоні — переривання,
// винищувач повертається на базу (EARS, ADR-0032). Виявлений НЛО продовжує рух
// у geoTick як завжди — траєкторія геосцени не залежить від перехоплення.
// п19.3: перехоплювачі — за зростанням id; бій одночасно — один: поки хтось у бою, решта погонь
// цього і наступних тіків чекає на місці (без руху й переривань), доки бій не скінчиться.
// п69.2 (ADR-0332 кандидатне 1): ланку веде ведучий, ведений стоїть на його клітинці.
export function interceptTick(state: InterceptState, geo: GeoState): void {
  for (const f of state.fighters) {
    if (f.status !== 'погоня' || !isLead(f)) continue;
    if (fighterInBattle(state)) return;
    chaseTick(state, geo, f);
  }
}

function chaseTick(state: InterceptState, geo: GeoState, f: Fighter): void {
  const probe = geo.probes.find((u) => u.id === f.targetId);
  if (!probe || !probe.detected || probe.status !== 'летить') {
    const reason = !probe || !probe.detected ? 'probe_lost' : 'probe_landed';
    geoLog(state, geo, {
      type: 'intercept_aborted',
      probeId: f.targetId!,
      reason,
      pos: { ...f.pos },
      minute: geo.minute,
      ...tag(state, f),
    });
    returnWithWing(state, geo, f);
    return;
  }
  const w = wingmanOf(state, f);
  // п69.2 (ADR-0332 кандидатне 4): ланка йде за повільнішою — форсаж лише якщо в обох
  const steps = w ? Math.min(fighterSteps(f), fighterSteps(w)) : fighterSteps(f);
  for (let step = 0; step < steps; step++) {
    if (chebyshevWrap(f.pos, probe.pos) === 0) {
      engage(state, geo, f, w, probe);
      return;
    }
    const from = { ...f.pos };
    f.pos = stepTowardWrap(f.pos, probe.pos);
    if (w) w.pos = { ...f.pos };
    geoLog(state, geo, { type: 'intercept_move', from, to: { ...f.pos }, minute: geo.minute, ...tag(state, f) });
  }
  // фінальна перевірка: останнім кроком досягли клітинки НЛО — бій з цього ж тіку
  if (chebyshevWrap(f.pos, probe.pos) === 0) {
    engage(state, geo, f, w, probe);
  }
}

function engage(state: InterceptState, geo: GeoState, f: Fighter, w: Fighter | null, probe: Probe): void {
  f.status = 'бій';
  if (w) w.status = f.status;
  state.activeProbeId = probe.id;
  state.round = 0;
  geoLog(state, geo, {
    type: 'intercept_engage',
    probeId: probe.id,
    pos: { ...probe.pos },
    minute: geo.minute,
    ...tag(state, f),
    ...(w ? { wing: w.id } : {}),
  });
}

// Раунд бою — рішення гравця (дистанція або відступ); тіки геосцени не споживає.
// Відступ: розрив контакту, винищувач повертається на базу (НЛО продовжує цикл).
// П8.4a: пресет (борг П8.4) — для множника премії за збиття (campaign.ts) і,
// з Т.26, для ціни найму в умові авторемонту; дефолт «норма» — старі виклики без змін.
// Т.26 (ADR-0090): roster — для умови авторемонту (repairRisksBankruptcy); без
// ростера ремонт стартує за самими грошима, як до Т.26 (виклики без партії).
export function interceptRound(
  state: InterceptState,
  geo: GeoState,
  choice: InterceptChoice,
  econ?: EconomyState,
  preset: DifficultyPreset = DEFAULT_PRESET,
  roster?: Roster,
  regions?: Regions // п23.2: ціна найму з бонусом «Нетрі» — в умові авторемонту
): void {
  const f = fighterInBattle(state); // п19.3: бій одночасно — один; п69.2: у ланці — ведучий
  if (!f) {
    throw new RuleError('chase.idle');
  }
  const w = wingmanOf(state, f);
  const probe = geo.probes.find((u) => u.id === state.activeProbeId);
  if (!probe) {
    geoLog(state, geo, {
      type: 'intercept_aborted',
      probeId: state.activeProbeId!,
      reason: 'probe_lost',
      pos: { ...f.pos },
      minute: geo.minute,
      ...tag(state, f),
    });
    returnWithWing(state, geo, f);
    return;
  }
  state.round += 1;
  if (choice === 'відступ') {
    geoLog(state, geo, {
      type: 'intercept_round',
      round: state.round,
      choice,
      fighterHit: false,
      fighterDamage: 0,
      probeHit: false,
      probeDamage: 0,
      minute: geo.minute,
      ...tag(state, f),
      ...(w ? { wingHit: false, wingDamage: 0 } : {}),
    });
    // п69.2 (ADR-0332 кандидатне 7): відступ — усією ланкою
    geoLog(state, geo, { type: 'intercept_break_off', probeId: probe.id, minute: geo.minute, ...tag(state, f) });
    returnWithWing(state, geo, f);
    return;
  }
  const p = RANGE_PROFILES[choice];
  const odds = pilotOdds(p, pilotSkills(f.pilot));
  const fighterHit = state.rng() < odds.fighterHitChance;
  const probeHit = state.rng() < odds.probeHitChance;
  // П11.3 (ADR-0058): бонус модуля додається ПІСЛЯ кидка урону — споживання
  // rng те саме, що й без модуля (промах — 0, як і раніше). п59.2: так само й бонус «Легенди».
  const fighterDamage = fighterHit ? shotDamage(state, p, f, odds.damageBonus) : 0;
  const probeDamage = probeHit ? p.probeDamage[0] + Math.floor(state.rng() * (p.probeDamage[1] - p.probeDamage[0] + 1)) : 0;
  state.probeHp[probe.id] = Math.max(0, (state.probeHp[probe.id] ?? 0) - fighterDamage);
  f.hp = Math.max(0, f.hp - probeDamage); // п69.2 (перелік п. 4): зонд б'є ведучого
  let killer = f;
  let wingRound: WingRound = {};
  if (w) {
    // п69.2 (ADR-0332 кандидатне 5): ведений кидає після ведучого своїм профілем навичок і модулем — завжди, коли в бою
    // (кидків раунду ланки стала кількість); урону не завдає, якщо зонд уже добив ведучий
    const wOdds = pilotOdds(p, pilotSkills(w.pilot));
    const wingHit = state.rng() < wOdds.fighterHitChance;
    const rolled = wingHit ? shotDamage(state, p, w, wOdds.damageBonus) : 0;
    const wingDamage = state.probeHp[probe.id] === 0 ? 0 : rolled;
    if (wingDamage > 0) {
      state.probeHp[probe.id] = Math.max(0, state.probeHp[probe.id] - wingDamage);
      if (state.probeHp[probe.id] === 0) killer = w;
    }
    wingRound = { wingHit, wingDamage };
  }
  geoLog(state, geo, {
    type: 'intercept_round',
    round: state.round,
    choice,
    fighterHit,
    fighterDamage,
    probeHit,
    probeDamage,
    minute: geo.minute,
    ...tag(state, f),
    ...wingRound,
  });
  if (state.probeHp[probe.id] === 0) {
    // п69.2 (перелік п. 5): збитий і досвід — тому, хто добив
    geoLog(state, geo, { type: 'probe_shot_down', probeId: probe.id, pos: { ...probe.pos }, minute: geo.minute, ...tag(state, killer) });
    // п68.2 (ADR-0331 п. 3, кандидатне 4): нижчий за ★★ (до цього збиття) з Асом чи Легендою, приписаним до того самого
    // ангара (будь-який стан), — +1 досвіду наставництва; скільки б наставників не було — одне
    if (
      pilotLevel(killer.pilot) < MENTOR_RANK &&
      state.fighters.some((g) => g !== killer && g.region === killer.region && pilotLevel(g.pilot) >= MENTOR_RANK)
    )
      killer.pilot.mentored = (killer.pilot.mentored ?? 0) + 1;
    killer.pilot.downed += 1; // п59.2 (ADR-0314 п. 1): «збито» — лише за збиті зонди
    markShotDown(geo, probe.id);
    returnWithWing(state, geo, f);
    // П7.6: премія за збиття у повітрі — одразу після бою (економічна крива П7.6, ADR-0021).
    if (econ) creditShotDownBonus(econ, probe.kind, preset);
    return;
  }
  if (f.hp === 0) {
    if (w) {
      // п69.2 (ADR-0332 кандидатне 6): ведучий виходить на ремонт, ведений веде бій далі тим самим раундом і номером
      geoLog(state, geo, { type: 'wing_lead_out', probeId: probe.id, pos: { ...f.pos }, minute: geo.minute, ...tag(state, f) });
      delete f.wing;
      delete w.wingOf;
      returnToBase(state, geo, f, false);
    } else {
      geoLog(state, geo, {
        type: 'intercept_aborted',
        probeId: probe.id,
        reason: 'fighter_damaged',
        pos: { ...f.pos },
        minute: geo.minute,
        ...tag(state, f),
      });
      returnToBase(state, geo, f);
    }
    // П7.4: ремонт платний; за наявності грошей стартує автоматично (досвід X-COM),
    // без грошей — винищувач чекає пошкоджений, ремонт можна оплатити пізніше.
    // Неспроможність перехоплення — не провал (ADR-0021).
    // Т.26 (ADR-0090): ремонт не стартує сам, якщо боєготових немає і після оплати
    // не лишиться на найм — інакше ядро саме доводить партію до банкрутства
    // (третій шлях Т.22). Пізніше сам не стартує: оплата кнопкою або ботом.
    if (econ && econ.money >= FIGHTER_REPAIR_COST && !(roster && repairRisksBankruptcy(econ, roster, preset, regions))) {
      startRepair(state, geo, econ, f.id);
    }
  }
}

// Урон влучання машини: кидок профілю, потім доданки модуля й «Удару» (споживання rng — один кидок).
function shotDamage(state: InterceptState, p: RangeProfile, f: Readonly<Fighter>, damageBonus: number): number {
  return (
    p.fighterDamage[0] +
    Math.floor(state.rng() * (p.fighterDamage[1] - p.fighterDamage[0] + 1)) +
    (f.gunModule ? GUN_MODULE_DAMAGE : 0) +
    damageBonus
  );
}

// п59.2 (ADR-0314 п. 2, 15): пороги раунду з навичками пілота — кидки ті самі й у тому самому порядку, змінюються
// лише пороги порівняння й доданок урону після кидка (як гарматний модуль). Курсант — профіль дистанції як є.
// п68.2 (ADR-0331 кандидатне 2): навички замість звання — «Влучність», «Ухил», «Удар»; межі 5 % і 100 % ті самі.
export function pilotOdds(
  p: RangeProfile,
  skills: readonly PilotSkill[]
): { fighterHitChance: number; probeHitChance: number; damageBonus: number } {
  return {
    fighterHitChance: skills.includes('accuracy') ? Math.min(1, p.fighterHitChance + PILOT_HIT_BONUS) : p.fighterHitChance,
    probeHitChance: skills.includes('evasion') ? Math.max(PILOT_PROBE_HIT_MIN, p.probeHitChance - PILOT_EVADE_BONUS) : p.probeHitChance,
    damageBonus: skills.includes('strike') ? PILOT_DAMAGE_BONUS : 0,
  };
}

// п68.2 (ADR-0331 кандидатне 3, 6): вибір навички звання `rank` — лише досягнутого, по порядку звань, незворотно, поза
// повітряним боєм; відкладений вибір доступний завжди (і заднім числом у старому сейві). «Живучість» додає 1 і до
// поточного HP (як плити). Бот цієї дії не виконує — у нього діють типові навички.
export function choosePilotSkill(state: InterceptState, fighterId: number, rank: number, skill: PilotSkill): void {
  const f = fighterById(state, fighterId);
  const p = f.pilot;
  const chosen = p.skills?.length ?? 0;
  if (!Number.isInteger(rank) || rank < 1 || rank > PILOT_RANK_THRESHOLDS.length - 1) throw new RuleError('skill.rank');
  if (rank <= chosen) throw new RuleError('skill.chosen');
  if (rank > pilotLevel(p)) throw new RuleError('skill.rank');
  if (rank > chosen + 1) throw new RuleError('skill.order');
  if (!pilotSkillOptions(p, rank).includes(skill)) throw new RuleError('skill.pair');
  if (f.status === 'бій') throw new RuleError('skill.battle'); // п69.2: і ведений ланки в бою
  p.skills = [...(p.skills ?? []), skill];
  if (skill === 'toughness') f.hp += PILOT_TOUGHNESS_HP;
}

// Т.26 (ADR-0090): чи доведе оплата ремонту партію до банкрутства — боєготових
// немає, а після ремонту грошей менше за ціну найму (тобто одразу настане
// isBankrupt, squad.ts). Одна умова для авторемонту в interceptRound і для
// рядка-попередження біля кнопки «Ремонт» в UI.
export function repairRisksBankruptcy(
  econ: EconomyState,
  roster: Roster,
  preset: DifficultyPreset = DEFAULT_PRESET,
  regions?: Regions
): boolean {
  return readySoldiers(roster).length === 0 && econ.money - FIGHTER_REPAIR_COST < hirePrice(preset, regions);
}

// Повернення на базу: миттєве (MVP-спрощення ADR-0032: без окремої фази дороги додому).
// п19.3: в ангар свого регіону; бій скидається, лише якщо повертається той, хто бився.
// п69.2: `endBattle` false — ведучий виходить з бою ланки, а ведений б'ється далі.
function returnToBase(state: InterceptState, geo: GeoState, f: Fighter, endBattle = f.status === 'бій'): void {
  f.status = 'на базі';
  f.pos = hangarPos(f.region, geo);
  f.targetId = null;
  delete f.wing;
  delete f.wingOf;
  if (endBattle) {
    state.activeProbeId = null;
    state.round = 0;
  }
  geoLog(state, geo, { type: 'fighter_returned', pos: hangarPos(f.region, geo), minute: geo.minute, ...tag(state, f, true) });
}

// п69.2 (ADR-0332 кандидатне 6, 7): кінець погоні чи бою ланкою — повертаються обидві, ведучий першим.
function returnWithWing(state: InterceptState, geo: GeoState, f: Fighter): void {
  const w = wingmanOf(state, f);
  returnToBase(state, geo, f);
  if (w) returnToBase(state, geo, w);
}

// Ремонт (гроші — П7.4, тут тіки): пошкоджений винищувач йде в ремонт і не може
// стартувати нове перехоплення до завершення (EARS, ADR-0032).
// п19.3: ремонт — на кожен перехоплювач окремо, в його ангарі; без fighterId — перший.
export function startRepair(state: InterceptState, geo: GeoState, econ: EconomyState, fighterId?: number): void {
  const f = fighterById(state, fighterId);
  if (!atBase(f)) {
    throw new RuleError('repair.away', { region: f.region }, { where: baseWhere(f) });
  }
  if (f.hp >= fighterMaxHp(f)) {
    throw new RuleError('repair.none');
  }
  spend(econ, FIGHTER_REPAIR_COST); // П7.4: гроші + тіки, патерн лікарні (ADR-0021)
  f.status = 'ремонт';
  f.pos = hangarPos(f.region, geo);
  // п68.2 (ADR-0331 п. 6): «Швидкий ремонт» — 8 тіків за ту саму ціну, для ремонтів, що стартують після вибору
  f.repairTicksLeft = hasPilotSkill(f.pilot, 'quickRepair') ? PILOT_QUICK_REPAIR_TICKS : FIGHTER_REPAIR_TICKS;
  geoLog(state, geo, { type: 'fighter_repair_start', minute: geo.minute, ...tag(state, f) });
}

// п19.3: ремонт усіх перехоплювачів — за зростанням id.
export function repairTick(state: InterceptState, geo: GeoState): void {
  for (const f of state.fighters) {
    if (f.status !== 'ремонт') continue;
    f.repairTicksLeft! -= 1;
    if (f.repairTicksLeft! <= 0) {
      f.hp = fighterMaxHp(f); // п59.2: з бронеплитами — 6, ціна й час ті самі (ADR-0314 п. 17)
      f.status = 'на базі';
      delete f.repairTicksLeft;
      geoLog(state, geo, { type: 'fighter_repair_done', minute: geo.minute, ...tag(state, f) });
    }
  }
}

// Збите НЛО для шару geo/mission (П7.3): подія probe_shot_down — джерело місії падіння.
export function shotDownProbes(state: InterceptState): string[] {
  return state.log.filter((e) => e.type === 'probe_shot_down').map((e) => (e as { probeId: string }).probeId);
}

// Стан rng перехоплення для збереження (ADR-0026: функції не серіалізуються —
// зберігається позиція потоку mulberry32; формат сейва — П7.5).
export function interceptRngState(state: InterceptState): number {
  const rng = state.rng as StatefulRng;
  if (typeof rng.state !== 'number') {
    throw new Error('intercept.rng не має стану: потрібен mulberry32 (ADR-0003)');
  }
  return rng.state >>> 0;
}
