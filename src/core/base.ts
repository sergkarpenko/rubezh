// src/core/base.ts
// п25.2 (ADR-0207, ADR-0208): план бази — сітка місць підземного вузла під «Шпилями» (3 поверхи × 4 місця),
// приміщення з рівнями I / II, будівництво за кредити й добу (одне за раз, «Знести» — без повернення),
// дублі зі стелями і сусідство. Модулі Фази 22 (ADR-0187) стали приміщеннями: котел → «Котельня» I / II,
// казан → «Алхімічна» I / II, стенд → «Лабораторія» II (рішення власника п25.1 «Стають приміщеннями»).
// Числа — кандидати ADR-0207 п. 9–10, п. 21 (рішення власника п25.2 «Кандидати як є»), перемір — п25.6.
// Без RNG: план і ефекти — чисті функції стану.

import { RuleError, type RuleCode } from './rules';
import { spend, type EconomyState } from './economy';
import { type DifficultyPreset, DEFAULT_PRESET, sciencePrice } from './campaign';
import { LAB_EXTENSION_PROJECT, bestLevel, type ResearchState } from './research';
import { INDUSTRY_FORGE_TICKS_PCT, bonusActive, bonusPct, type Regions } from './regions';
import { recruitSoldier, type Roster } from './squad';

// ── Сітка ──────────────────────────────────────────────────────────────────────────────
export const BASE_FLOORS = 3; // поверхи під вулицею: 0 — перший (під «Шпилями»), 2 — найглибший
export const BASE_COLS = 4; // місць на поверсі; колонка 0 — біля шахти ліфта
export const BASE_PLACES = BASE_FLOORS * BASE_COLS; // 12 (кандидат ADR-0207 п. 8)
export const LAB_PLACE = 0; // «Лабораторія» — місце 1 першого поверху (з першої доби)
export const FORGE_PLACE = 1; // «Кузня» — місце 2 першого поверху
export const BUILD_TICKS = 48; // будівництво — доба гри (рішення власника «Кредити + доба»)

// п66.2 (ADR-0327): «Тир» (range) і «Ефірний генератор» (generator) — рішення власника «Як радиш · фаза».
export type RoomKind = 'lab' | 'forge' | 'boiler' | 'alchemy' | 'infirmary' | 'barracks' | 'sensor' | 'post' | 'range' | 'generator';
// Види, які будують на вільному місці (шість — рішення власника п25.1); «Лабораторія» і «Кузня» стоять зі старту.
export const BUILD_KINDS: readonly RoomKind[] = ['boiler', 'alchemy', 'infirmary', 'barracks', 'sensor', 'post', 'range', 'generator'];

export interface RoomDef {
  name: string;
  prices: readonly number[]; // ціна рівня i + 1 до множника науки; довжина — найвищий рівень (рівень I «Лабораторії» і «Кузні» — зі старту)
}

export const ROOMS: Record<RoomKind, RoomDef> = {
  lab: { name: 'Лабораторія', prices: [0, 160] },
  forge: { name: 'Кузня', prices: [0] },
  // п66.2 (ADR-0327): рівень III — «Котельня», «Алхімічна», «Лазарет», «Казарма», «Оборонний пост» («Радарна» — без III)
  boiler: { name: 'Котельня', prices: [120, 200, 280] },
  alchemy: { name: 'Алхімічна', prices: [100, 180, 260] },
  infirmary: { name: 'Лазарет', prices: [120, 180, 260] },
  barracks: { name: 'Казарма', prices: [140, 200, 280] },
  sensor: { name: 'Радарна', prices: [160, 240] },
  post: { name: 'Оборонний пост', prices: [180, 260, 360] },
  range: { name: 'Тир', prices: [160, 240] },
  generator: { name: 'Ефірний генератор', prices: [200, 300] },
};

export interface Room {
  kind: RoomKind;
  level: number; // 1..roomMaxLevel
}

// Будівництво на місці place: новий вид на вільному місці (level 1) або рівень II того ж виду.
// Поки триває покращення, на місці діє рівень I (EARS 3 ADR-0207: «Лабораторія» й «Кузня» працюють).
export interface Construction {
  place: number;
  kind: RoomKind;
  level: number; // рівень, який стане готовим
  ticksLeft: number;
}

export interface BasePlan {
  places: (Room | null)[]; // BASE_PLACES місць, рахунок поверхами зліва (від шахти)
  build: Construction | null; // одне будівництво за раз (рішення власника п25.2)
  // Новобранців «Казарм» уже видано (аудит PR #575): новобранець — лише за рівень понад цей лічильник,
  // тож «Знести» і збудувати знову нового не дає.
  recruited: number;
}

export function createBasePlan(): BasePlan {
  const places: (Room | null)[] = Array.from({ length: BASE_PLACES }, () => null);
  places[LAB_PLACE] = { kind: 'lab', level: 1 };
  places[FORGE_PLACE] = { kind: 'forge', level: 1 };
  return { places, build: null, recruited: 0 };
}

export function roomMaxLevel(kind: RoomKind): number {
  return ROOMS[kind].prices.length;
}

export function placeFloor(place: number): number {
  return Math.floor(place / BASE_COLS);
}

// Сусіди за ADR-0207 п. 8: по горизонталі в межах поверху і по вертикалі — до чотирьох.
export function placeNeighbors(place: number): number[] {
  const f = placeFloor(place);
  const c = place % BASE_COLS;
  const out: number[] = [];
  if (c > 0) out.push(place - 1);
  if (c < BASE_COLS - 1) out.push(place + 1);
  if (f > 0) out.push(place - BASE_COLS);
  if (f < BASE_FLOORS - 1) out.push(place + BASE_COLS);
  return out;
}

// Збудовані приміщення виду kind (місце в будівництві нового виду не рахується; при покращенні — чинний рівень).
export function roomsOf(plan: BasePlan, kind: RoomKind): { place: number; level: number }[] {
  const out: { place: number; level: number }[] = [];
  plan.places.forEach((r, place) => {
    if (r !== null && r.kind === kind) out.push({ place, level: r.level });
  });
  return out;
}

function levelSum(plan: BasePlan, kind: RoomKind): number {
  return roomsOf(plan, kind).reduce((s, r) => s + r.level, 0);
}

function nextTo(plan: BasePlan, place: number, kind: RoomKind): boolean {
  return placeNeighbors(place).some((n) => plan.places[n]?.kind === kind);
}

// ── Будівництво ─────────────────────────────────────────────────────────────────────────

// Причина, чому будувати kind на place не можна (без перевірки кредитів), або undefined.
// Джерело правди для ядра і карток (EARS 2: «картка пояснює причину»). п55.7б (Т.545): відмова кодом
// (`RuleError`, не кинута) — картка показує її мовою гравця, `startBuild` кидає.
export function buildRefusal(
  plan: BasePlan,
  research: Pick<ResearchState, 'completed'>,
  place: number,
  kind: RoomKind
): RuleError | undefined {
  const refuse = (code: RuleCode, room: RoomKind): RuleError => new RuleError(code, { room }, { room: ROOMS[room].name });
  if (!Object.prototype.hasOwnProperty.call(ROOMS, kind)) return new RuleError('build.room', { id: String(kind) });
  if (!Number.isInteger(place) || place < 0 || place >= BASE_PLACES) return new RuleError('build.place', { id: String(place) });
  if (plan.build !== null) return refuse('build.busy', plan.build.kind);
  const room = plan.places[place];
  if (room === null) {
    if (!BUILD_KINDS.includes(kind)) return refuse('build.free', kind);
    return undefined;
  }
  if (room.kind !== kind) return refuse('build.taken', room.kind);
  if (room.level >= roomMaxLevel(kind)) return refuse('build.max', kind);
  // рішення власника п25.1: стенд → «Лабораторія» II — як «Стенд», лише після «Розширення лабораторії»
  if (kind === 'lab' && !research.completed.includes(LAB_EXTENSION_PROJECT)) return new RuleError('build.lab2');
  return undefined;
}

// Причина українським текстом (тести ядра).
export function buildBlocker(
  plan: BasePlan,
  research: Pick<ResearchState, 'completed'>,
  place: number,
  kind: RoomKind
): string | undefined {
  return buildRefusal(plan, research, place, kind)?.message;
}

// Ціна наступного рівня kind на place з множником пресета; undefined — будувати не можна.
export function buildPrice(
  plan: BasePlan,
  research: Pick<ResearchState, 'completed'>,
  place: number,
  kind: RoomKind,
  preset: DifficultyPreset = DEFAULT_PRESET
): number | undefined {
  if (buildBlocker(plan, research, place, kind) !== undefined) return undefined;
  const level = plan.places[place]?.level ?? 0;
  return sciencePrice(ROOMS[kind].prices[level], preset);
}

// Будівництво: оплата одразу (у мінус неможливо), місце в будівництві BUILD_TICKS тиків, ефект — після
// готовності (baseTick). Порушення → throw з українським текстом, стан не змінюється. Подія — у журналі науки.
export function startBuild(
  econ: EconomyState,
  research: ResearchState,
  plan: BasePlan,
  place: number,
  kind: RoomKind,
  preset: DifficultyPreset = DEFAULT_PRESET
): Construction {
  const why = buildRefusal(plan, research, place, kind);
  if (why !== undefined) throw why;
  const level = (plan.places[place]?.level ?? 0) + 1;
  spend(econ, sciencePrice(ROOMS[kind].prices[level - 1], preset));
  plan.build = { place, kind, level, ticksLeft: BUILD_TICKS };
  research.log.push({ type: 'build', kind, level, place });
  return plan.build;
}

// «Знести»: місце вільне одразу, кредити не повертаються (рішення власника п25.2); «Лабораторію» і «Кузню»
// не зносять; місце, де йде будівництво, — теж ні. Новобранці «Казарми» лишаються в ростері, поранені —
// з тиками, що вже стоять. Порушення → throw, стан не змінюється.
export function demolishRoom(plan: BasePlan, research: ResearchState, place: number): Room {
  const room = Number.isInteger(place) ? plan.places[place] : undefined;
  if (room === undefined || room === null) throw new RuleError('demolish.empty');
  if (room.kind === 'lab' || room.kind === 'forge')
    throw new RuleError('demolish.core', { room: room.kind }, { room: ROOMS[room.kind].name });
  if (plan.build?.place === place) throw new RuleError('demolish.busy');
  plan.places[place] = null;
  research.log.push({ type: 'demolish', kind: room.kind, place });
  return room;
}

// Тік будівництва — один виклик на тік геосцени в усіх трьох циклах (partyTick у main.ts, дзеркало e2e,
// цикл бота). Готове приміщення: «Лабораторія» II — +1 слот; «Казарма» — безкоштовний новобранець за
// рівень (рішення власника п25.2 «(б) Новобранці, без ліміту»); «Лазарет» — і для поранених у лікарні
// (тики, що лишились, × новий / старий відсоток, вгору). Без будівництва — no-op (партії без бази — як раніше).
export function baseTick(
  plan: BasePlan,
  research: ResearchState,
  roster: Roster,
  preset: DifficultyPreset = DEFAULT_PRESET
): Room | undefined {
  const b = plan.build;
  if (b === null) return undefined;
  b.ticksLeft -= 1;
  if (b.ticksLeft > 0) return undefined;
  const heal0 = healPct(plan);
  const room: Room = { kind: b.kind, level: b.level };
  plan.places[b.place] = room;
  plan.build = null;
  if (room.kind === 'lab') research.slots += 1;
  // «Казарма»: новобранець за кожен рівень, якого разом у «Казармах» ще не було (I — одного, II — ще одного)
  if (room.kind === 'barracks' && levelSum(plan, 'barracks') > plan.recruited) {
    plan.recruited += 1;
    recruitSoldier(roster, preset);
  }
  const heal1 = healPct(plan);
  if (heal1 !== heal0)
    for (const id of Object.keys(roster.hospital)) roster.hospital[id] = Math.max(1, Math.ceil((roster.hospital[id] * heal1) / heal0));
  research.log.push({ type: 'built', kind: room.kind, level: room.level, place: b.place });
  return room;
}

// ── Ефекти (числа — кандидати ADR-0207 п. 9–10, п. 21) ─────────────────────────────────

export const BOILER_TICKS_CUT = 0.2; // «Котельня»: −20 % тиків замовлення «Кузні» за рівень (як «Паровий котел»)
export const MECHANIC_TICKS_CUT = 0.1; // механік: −10 % тиків за рівень найкращого механіка в штаті
export const BOILER_NEAR_FORGE_CUT = 0.1; // сусідство: кожна «Котельня» біля «Кузні» — ще −10 %
// Стеля знижки котелень і механіка разом — −70 %: стільки вже давав котел II з механіком рівня 3
// (рішення власника п25.2 «Стеля −70 %»: без нових приміщень — як на `main`).
export const FORGE_CUT_CAP = 0.7;

// Тики замовлення «Кузні» з «Котельнями», сусідством і механіком: не менше 1, округлення вгору.
// Без котелень і механіків — ті самі тики каталогу. п23.2 (ADR-0193): бонус «Промзона» — ще ×0,75
// (INDUSTRY_FORGE_TICKS_PCT) після котелень і механіка, вгору, не менше 1; без regions — як до п23.2.
export function forgeTicks(ticks: number, research?: Pick<ResearchState, 'scientists'>, plan?: BasePlan, regions?: Regions): number {
  let pctCut = 0; // цілі відсотки — без похибки дробів (0,1 + 0,2 у double)
  if (plan) {
    pctCut += Math.round(BOILER_TICKS_CUT * 100) * levelSum(plan, 'boiler');
    pctCut +=
      Math.round(BOILER_NEAR_FORGE_CUT * 100) * roomsOf(plan, 'boiler').filter((r) => placeNeighbors(r.place).includes(FORGE_PLACE)).length;
  }
  if (research) pctCut += Math.round(MECHANIC_TICKS_CUT * 100) * bestLevel(research, 'mechanic');
  pctCut = Math.min(pctCut, Math.round(FORGE_CUT_CAP * 100));
  const t = pctCut === 0 ? ticks : Math.max(1, Math.ceil((ticks * (100 - pctCut)) / 100));
  if (!bonusActive(regions, 'east')) return t;
  return Math.max(1, Math.ceil((t * bonusPct(regions, 'east', INDUSTRY_FORGE_TICKS_PCT)) / 100)); // п30.3: покровитель ×0,5
}

// «Алхімічна»: найвищий рівень (0 — немає, алхімік не варить; II — дві порції, як «Казан алхіміка» II; III — три, п66.2).
export function alchemyLevel(plan: BasePlan): number {
  return roomsOf(plan, 'alchemy').reduce((m, r) => Math.max(m, r.level), 0);
}

// Черги варіння: кожна друга «Алхімічна» — ще одна (1 → 1, 2 → 2, 3 → 2, 4 → 3); без «Алхімічної» — 1 (черга стоїть порожня).
export function brewLines(plan?: BasePlan): number {
  return plan ? 1 + Math.floor(roomsOf(plan, 'alchemy').length / 2) : 1;
}

export const ALCHEMY_NEAR_LAB_PCT = 75; // сусідство: «Алхімічна» біля «Лабораторії» — варіння на 25 % швидше (тики × 0,75, вгору)

export function brewTicks(ticks: number, plan: BasePlan): number {
  const near = roomsOf(plan, 'alchemy').some((r) => placeNeighbors(r.place).includes(LAB_PLACE));
  return near ? Math.max(1, Math.ceil((ticks * ALCHEMY_NEAR_LAB_PCT) / 100)) : ticks;
}

// «Лазарет»: відсоток тиків одужання (100 — як `HEAL_TICKS_PER_HP`); I — −25 %, II — −50 % (1,5 / 1 тік на HP),
// дублі складаються, сусідство з «Казармою» — ще × 0,9 (без округлення: 67,5 — двійково точне, аудит PR #575 —
// одне округлення тиків); не швидше 0,5 тіка на HP (25 %).
export const INFIRMARY_CUT_PCT = 25;
export const INFIRMARY_NEAR_BARRACKS_PCT = 90;
export const HEAL_PCT_MIN = 25;

export function healPct(plan?: BasePlan): number {
  if (!plan) return 100;
  const rooms = roomsOf(plan, 'infirmary');
  if (rooms.length === 0) return 100;
  let pct = 100 - INFIRMARY_CUT_PCT * levelSum(plan, 'infirmary');
  if (rooms.some((r) => nextTo(plan, r.place, 'barracks'))) pct = (pct * INFIRMARY_NEAR_BARRACKS_PCT) / 100;
  return Math.max(HEAL_PCT_MIN, pct);
}

// «Казарма»: знижка найму в відсотках — I −10 %, II −20 %, дублі разом не більше 30 %.
export const BARRACKS_HIRE_CUT_PCT = 10;
export const HIRE_CUT_CAP_PCT = 30;

export function hireCutPct(plan?: BasePlan): number {
  return plan ? Math.min(HIRE_CUT_CAP_PCT, BARRACKS_HIRE_CUT_PCT * levelSum(plan, 'barracks')) : 0;
}

// «Радарна»: радар бази +1 за рівень, на першому поверсі (під вулицею) — ще +1; разом не більше +2,
// радар разом не більше 7 (рішення власника п25.2 «+1 / +2, стеля 7»: радар 8 покриває все місто).
export const SENSOR_BONUS_CAP = 2;
export const SENSOR_RADAR_CAP = 7;

export function sensorRadar(range: number, plan?: BasePlan): number {
  if (!plan) return range;
  const rooms = roomsOf(plan, 'sensor');
  const bonus = Math.min(SENSOR_BONUS_CAP, levelSum(plan, 'sensor') + rooms.filter((r) => placeFloor(r.place) === 0).length);
  return range + Math.max(0, Math.min(bonus, SENSOR_RADAR_CAP - range));
}

// «Оборонний пост»: турель у штурмі за кожен пост незалежно від «Ключа брами» (II — 16 HP замість 12, III — 20, п66.2);
// разом із двома турелями «Ключа» — не більше чотирьох. Повертає HP турелей постів, сильніші першими;
// розстановка на мапі — п25.5 (ADR-0207 п. 11, п. 18).
export const POST_TURRET_HP = [12, 16, 20];
export const MAX_BASE_TURRETS = 4;

export function postTurrets(plan: BasePlan, gateKeyTurrets: number): number[] {
  const hp = roomsOf(plan, 'post')
    .map((r) => POST_TURRET_HP[r.level - 1])
    .sort((a, b) => b - a);
  return hp.slice(0, Math.max(0, MAX_BASE_TURRETS - gateKeyTurrets));
}

// «Тир» (п66.2, ADR-0327): кожен уцілілий боєць місії — ще +1 досвіду (II — +2) у підсумку місії
// (`applyMissionResult` → `settleCareer`); кілька «Тирів» — найвищий рівень, не сума.
export const RANGE_XP = [1, 2];

export function rangeXp(plan?: BasePlan): number {
  if (!plan) return 0;
  const level = roomsOf(plan, 'range').reduce((m, r) => Math.max(m, r.level), 0);
  return level === 0 ? 0 : RANGE_XP[level - 1];
}

// «Ефірний генератор» (п66.2, ADR-0327): +15 / +30 кр. за кожну завершену добу, біля «Котельні» — ще +5;
// число стале — без множника пресета й куратора; дублі складаються, як інші приміщення.
export const GENERATOR_INCOME = [15, 30];
export const GENERATOR_NEAR_BOILER = 5;

function generatorIncome(plan?: BasePlan): number {
  if (!plan) return 0;
  return roomsOf(plan, 'generator').reduce(
    (s, r) => s + GENERATOR_INCOME[r.level - 1] + (nextTo(plan, r.place, 'boiler') ? GENERATOR_NEAR_BOILER : 0),
    0
  );
}

// Дохід генераторів за доби, що завершились після `fromDay` (межа доби — `econ.lastAllowanceDay` до і після
// `economyTick`, без нового поля сейва): по рядку журналу економіки на добу. Без генераторів — no-op.
export function creditGenerators(econ: EconomyState, plan: BasePlan, fromDay: number): void {
  const amount = generatorIncome(plan);
  if (amount === 0) return;
  for (let day = fromDay + 1; day <= econ.lastAllowanceDay; day++) {
    econ.money += amount;
    econ.log.push({ type: 'generator', day, amount });
  }
}

// ── Адаптер модулів Фази 22 (п25.2): тимчасовий блок «Приміщення бази» панелі «Дослідження» і бот ──
// До карток п25.3–п25.4 UI і бот будують три колишні модулі на «їхньому» місці. Типові місця — ті самі,
// що в міграції сейву v6 → v7 (ADR-0207 п. 14): «Котельня» — місце 3, «Алхімічна» — місце 4 другого поверху.

export type ModuleId = 'stand' | 'boiler' | 'cauldron';
export const MODULE_IDS: readonly ModuleId[] = ['stand', 'boiler', 'cauldron'];
const MODULE_KIND: Record<ModuleId, RoomKind> = { stand: 'lab', boiler: 'boiler', cauldron: 'alchemy' };
// Назви для рядків блоку і старих подій журналу 'module' (сейви v6): модуль → приміщення
export const MODULES: Record<ModuleId, { name: string }> = {
  stand: { name: ROOMS.lab.name + ' II' },
  boiler: { name: ROOMS.boiler.name },
  cauldron: { name: ROOMS.alchemy.name },
};
export const MODULE_PLACE: Record<ModuleId, number> = { stand: LAB_PLACE, boiler: BASE_COLS + 2, cauldron: BASE_COLS + 3 };

// Модулі Фази 22 мали рівні I / II: рівень III приміщень (п66.2) адаптер модулів не будує — сейв v6
// з модулем рівня 3 пошкоджений, а бот будує III лише власною політикою бази (п66.5).
const MODULE_LEVEL_CAP = 2;

export function moduleMaxLevel(id: ModuleId): number {
  return id === 'stand' ? 1 : Math.min(MODULE_LEVEL_CAP, roomMaxLevel(MODULE_KIND[id]));
}

// Місце модуля: перше приміщення виду (за номером), інакше типове місце, якщо вільне, інакше перше вільне.
export function modulePlace(plan: BasePlan, id: ModuleId): number | undefined {
  const kind = MODULE_KIND[id];
  const own = roomsOf(plan, kind).at(0);
  if (own) return own.place;
  if (plan.build !== null && plan.build.kind === kind && plan.places[plan.build.place] === null) return plan.build.place;
  const free = (p: number): boolean => plan.places[p] === null && plan.build?.place !== p;
  if (free(MODULE_PLACE[id])) return MODULE_PLACE[id];
  for (let p = 0; p < BASE_PLACES; p++) if (free(p)) return p;
  return undefined;
}

// Рівень модуля (0 — немає): «Стенд» — рівень «Лабораторії» мінус один.
export function moduleLevel(plan: BasePlan, id: ModuleId): number {
  if (id === 'stand') return (plan.places[LAB_PLACE]?.level ?? 1) - 1;
  const p = modulePlace(plan, id);
  return p === undefined ? 0 : plan.places[p]?.kind === MODULE_KIND[id] ? plan.places[p].level : 0;
}

// Ціна наступного рівня модуля (undefined — найвищий рівень модуля, немає місця чи йде інше будівництво);
// бот будує модуль лише з ціною (partyBotModuleStep).
export function modulePrice(
  plan: BasePlan,
  research: Pick<ResearchState, 'completed'>,
  id: ModuleId,
  preset: DifficultyPreset = DEFAULT_PRESET
): number | undefined {
  const p = modulePlace(plan, id);
  if (p === undefined || moduleLevel(plan, id) >= moduleMaxLevel(id)) return undefined;
  return buildPrice(plan, research, p, MODULE_KIND[id], preset);
}

// Будівництво наступного рівня модуля на його місці (startBuild); порушення → throw, стан не змінюється.
export function buildModule(
  econ: EconomyState,
  research: ResearchState,
  plan: BasePlan,
  id: ModuleId,
  preset: DifficultyPreset = DEFAULT_PRESET
): Construction {
  if (!Object.prototype.hasOwnProperty.call(MODULE_KIND, id)) throw new Error('Невідомий модуль бази: ' + String(id));
  const p = modulePlace(plan, id);
  if (p === undefined) throw new Error('Немає вільного місця на плані бази');
  return startBuild(econ, research, plan, p, MODULE_KIND[id], preset);
}

// Міграція модулів сейва v6 і старіших (ADR-0207 п. 14): рівні → приміщення на типових місцях («Казарм» у них немає).
export function planFromModules(m: Partial<Record<ModuleId, number>> | undefined): BasePlan {
  const plan = createBasePlan();
  if ((m?.stand ?? 0) > 0) plan.places[LAB_PLACE] = { kind: 'lab', level: 2 };
  if ((m?.boiler ?? 0) > 0) plan.places[MODULE_PLACE.boiler] = { kind: 'boiler', level: m!.boiler! };
  if ((m?.cauldron ?? 0) > 0) plan.places[MODULE_PLACE.cauldron] = { kind: 'alchemy', level: m!.cauldron! };
  return plan;
}

export function copyBasePlan(plan: BasePlan): BasePlan {
  return {
    places: plan.places.map((r) => (r === null ? null : { ...r })),
    build: plan.build === null ? null : { ...plan.build },
    recruited: plan.recruited,
  };
}
