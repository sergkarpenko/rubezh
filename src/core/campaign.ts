// src/core/campaign.ts
// Ітерація П8.2: мета кампанії (ADR-0033) — перемога на 30-ту добу з підсумковим рахунком.
// п18.3 (ADR-0153 п. 13–15, ADR-0155): перемоги на межі 30-ї доби більше немає — шкала
// загрози 0–100 рахується з подій журналу геоцени, 100 — поразка партії; перемога —
// виграна фінальна місія (п18.4). Рахунок фіксується в мить кінця партії.
// ADR-0002: чисте ядро без DOM; ADR-0003: campaign не має власного RNG — усі кидки
// лишаються в наявних ін'єктованих RNG (геоцени, перехоплення), geo.rng не викликається.
// Патерн ізоляції шарів (як economy.ts/squad.ts, ADR-0008/0021): geo.ts не знає про
// кампанію, стан кампанії живе в Party (save.ts) поруч із GeoState/EconomyState/Roster.
// Підсумковий рахунок — похідні метрики партії без нового стану (ADR-0033): збиті в
// повітрі НЛО та переможні місії — з журналу геоцени, живі ветерани — з ростера,
// залишок коштів — з економіки. Вагові коефіцієнти — константи, калібруються
// масовими симуляціями Фази 8 (П8.5/П8.6). Пресети складності ('легкий'/'норма' —
// П8.4, 'складний' — П10.3); тут лише ім'я пресета в стані (дефолт «норма», ADR-0033).

import { geoDay, probeLeftKind, type GeoEvent, type GeoState } from './geo';
import {
  PORT_FORGE_PRICE_PCT,
  REGION_IDS,
  bonusActive,
  bonusPct,
  createRegions,
  regionsTick,
  type RegionId,
  type Regions,
} from './regions';
import type { Roster } from './squad';
import type { EconomyState } from './economy';
import { createIncidents, incidentsTick, type IncidentsState } from './incidents';
import type { DoctrineId } from './doctrine';
import { betrayalThreat, betrayalTick, type BetrayalState } from './betrayal';
import { siegeActive, siegeAssaultTick, siegeThreat, siegeTick, type SiegeState } from './siege';

// п18.3 (ADR-0153 п. 13): числа шкали загрози — перемір probe п18.6 без змін (ADR-0158).
export const THREAT_MAX = 100; // загроза 100 — поразка партії
export const THREAT_PER_DAY = 2; // за кожну завершену добу (подія 'day')
export const THREAT_PROBE_LEFT_DETECTED = 6; // виявлений зонд відлетів без бою
export const THREAT_PROBE_LEFT_UNDETECTED = 2; // невиявлений зонд відлетів (радар має ціну)
export const THREAT_MISSION_WON = -1; // виграна місія стримує загрозу
export const THREAT_BATTLE_LOST = 10; // п18.4: програний штурм бази чи фінал (ADR-0153 п. 13)
// п30.6 (ADR-0251; рішення власника «Супровід 7, поразка +20»): програне «Серце Розриву» — +20 (печать — як і раніше +10).
export const THREAT_HEART_LOST = 20;
// п30.7 (ADR-0252; рішення власника «Як в ADR»): вилазка «по той бік» — за кожен хід загону понад ліміт вилазки
export const THREAT_PER_EXTRA_TURN = 1;
// п18.4 (ADR-0153 п. 16): штурм бази — коли загроза вперше досягає порога (по одному на поріг).
export const ASSAULT_THRESHOLDS: readonly number[] = [60, 75, 90];

// Вагові коефіцієнти рахунку — константи (ADR-0033); зафіксовано П8.6 за симуляціями
// (120 сідів × 2 пресети, docs/reports/p8.6-tuning.md): ветерани ×2 (ростер — головний
// актив кампанії, ADR-0021), гроші ×0.5 — рахунок про людей і перемоги, а не про купу грошей.
export const SCORE_PER_PROBE_SHOT_DOWN = 100;
export const SCORE_PER_MISSION_WON = 150;
export const SCORE_PER_VETERAN_ALIVE = 50;
export const SCORE_PER_MONEY = 0.25;

export type DifficultyPreset = 'легкий' | 'норма' | 'складний'; // множники — П8.4; «складний» — П10.3
export const DEFAULT_PRESET: DifficultyPreset = 'норма'; // ADR-0033: дефолт «норма»

// P8.4: множники для пресетів. П10.3: «складний» — початкові числа за probe П8.6
// (спавн — не ручка тиску: більше НЛО → більше місій → більше премій → легше,
// docs/reports/p8.6-tuning.md), тож probeSpawnMultiplier = 1.0; тиск — HP солдатів
// і економіка (менше грошей). П10.4: числа затверджено власником 2026-10-17 за
// симуляціями 120 сідів (docs/reports/p10.4-tuning.md): HP ×0.9 (ефективно 9 HP,
// ручка дискретна через Math.round) + економіка ×0.9 → 58.3% перемог бот-гравця
// проти 90% у «норми» (32.5% на початкових числах — надто жорстко). Спавн знову
// не міняли: probe на «складному» дав обернений знак (spawn 1.2 → 19.2% перемог).
export const DIFFICULTY_MULTIPLIERS = {
  легкий: {
    probeSpawnMultiplier: 0.7,
    hpBonusMultiplier: 1.2,
    economyMultiplier: 1.2,
    scienceMultiplier: 0.5,
  },
  норма: {
    probeSpawnMultiplier: 1.0,
    hpBonusMultiplier: 1.0,
    economyMultiplier: 1.0,
    scienceMultiplier: 1.0,
  },
  складний: {
    probeSpawnMultiplier: 1.0,
    hpBonusMultiplier: 0.9,
    economyMultiplier: 0.9,
    scienceMultiplier: 0.9,
  },
} as const;

// Т.29 (ADR-0092): ціни науки — найм і зарплата техноманта, протоколи, предмети
// цеху — множаться на scienceMultiplier пресету, а не на economyMultiplier.
// «Норма» і «складний» — ті самі числа, що й раніше (1.0 і 0.9); «легкий» —
// 0.5 замість 1.2: втрат там мало, і за цінами ×1.2 броня не окуповувалась
// (probe на 480 сідах — docs/reports/t29-easy-science.md).
export function sciencePrice(base: number, preset: DifficultyPreset = DEFAULT_PRESET): number {
  return Math.round(base * DIFFICULTY_MULTIPLIERS[preset].scienceMultiplier);
}

// п23.2 (ADR-0193): ціна виробу «Кузні» (предмет, зброя, перехоплювач) — sciencePrice з бонусом «Порт»
// (×0,8, PORT_FORGE_PRICE_PCT), одне округлення; без regions — sciencePrice байт-у-байт.
export function forgePrice(base: number, preset: DifficultyPreset = DEFAULT_PRESET, regions?: Regions): number {
  if (!bonusActive(regions, 'west')) return sciencePrice(base, preset);
  return Math.round((base * DIFFICULTY_MULTIPLIERS[preset].scienceMultiplier * bonusPct(regions, 'west', PORT_FORGE_PRICE_PCT)) / 100); // п30.3: покровитель
}

export type CampaignStatus = 'триває' | 'перемога' | 'поразка';

export interface CampaignScore {
  probesShotDown: number; // збиті в повітрі НЛО (intercept, ADR-0032)
  missionsWon: number; // переможні тактичні місії (mission.ts)
  veteransAlive: number; // живі ветерани кампанії (ростер)
  moneyLeft: number; // залишок коштів (economy.ts)
  total: number; // сума зважених метрик
}

export interface CampaignState {
  status: CampaignStatus;
  preset: DifficultyPreset;
  score: CampaignScore | null; // фіксується один раз у мить кінця партії (перемога чи поразка)
  victoryDay: number | null;
  defeatDay: number | null; // п18.3: доба поразки за загрозою
  threat: number; // п18.3: шкала загрози 0–100
  threatCursor: number; // п18.3: скільки подій geo.log уже враховано в загрозі
  // п19.2 (ADR-0159 п. 11, 14): довіра регіонів і окремий курсор журналу геоцени (сейв v4).
  regions: Regions;
  trustCursor: number;
  // п23.4 (ADR-0192 п. 12, 19; ADR-0195): інциденти районів (сейв v6).
  incidents: IncidentsState;
  // п18.4 (ADR-0155 п. 9, ADR-0156): необов'язкові поля сейва v3 — без поля 0 / false.
  assaults?: number; // скільки порогів штурму вже спрацювало (0..3)
  assaultPending?: boolean; // штурм почався і чекає бою (застосунок — бій одразу, бот — авто-бій)
  gateReadyAt?: number; // хвилина геоцени, з якої брама знову доступна (після поразки — +1440)
  // п27.4 (ADR-0223; ADR-0220 п. 13): друга мета — з «Грати далі» після Брами; без поля — першої мети.
  second?: SecondGoalState;
  // п30.2 (ADR-0247): союзники сюжетних розвилок, крім голови району (його — RegionState.ally); без поля — немає.
  allies?: AllyId[];
  // п30.3 (ADR-0248): доктрина загону (одна на партію; щабель — doctrineTier); без поля — не обрано.
  doctrine?: DoctrineId;
  // п30.7 (ADR-0252): третя мета «По той бік» — з «Грати далі» після «Серця»; без поля — першої чи другої мети.
  third?: ThirdGoalState;
  // п33.2 (ADR-0265 п. 3): щабель «Нової гри+» 1..NG_PLUS_MAX; без поля — 0, кампанія як досі.
  ngPlus?: number;
  // п33.2: накопичена дробова частка загрози щабля — ціле 0 ≤ x < 100^ngPlus (ngThreatDelta); без поля — 0.
  threatCarry?: number;
  // п36.6 (ADR-0270): «Зрада в місті» — після третьої перемоги; без поля — режиму не було.
  betrayal?: BetrayalState;
  // п40.2 (ADR-0277): «Облога міста» — після третьої перемоги; без поля — облоги не було.
  siege?: SiegeState;
}

// п30.2 (ADR-0247; ADR-0246 п. 11, рішення власника «Три, як в ADR»): союзник розвилки діє до кінця партії.
// Куратор — дотація ×1,25; головна техномантка — зарплата техномантів ×0,5; Голос Розриву — загроза за добу 2 → 1;
// загін — трофей ×2 за ворога (усі TROPHY_KINDS). Голова району — бонус високої довіри за будь-якої довіри (regions.ts).
export const ALLY_IDS = ['curator', 'technomancer', 'rift', 'squad'] as const;
export type AllyId = (typeof ALLY_IDS)[number];
export const ALLY_ALLOWANCE_PCT = 125;
export const ALLY_SALARY_PCT = 50;
export const ALLY_THREAT_PER_DAY = 1;
// рішення власника на п30.2 «Угода — лише від 30»: доба +1 лише поки загроза ≥ ALLY_PACT_FLOOR (нижче — +2, як без
// угоди), інакше загроза застрягає нижче порога ока (27) і без його трофеїв немає «Ключа брами» (скан сідів 1, 4).
export const ALLY_PACT_FLOOR = 30;
export const ALLY_TROPHY_MULT = 2;

export function hasAlly(c: Pick<CampaignState, 'allies'>, id: AllyId): boolean {
  return c.allies?.includes(id) ?? false;
}
/** Відсоток дотації за добу (куратор — 125, інакше 100). */
export function allowancePct(c: Pick<CampaignState, 'allies'>): number {
  return hasAlly(c, 'curator') ? ALLY_ALLOWANCE_PCT : 100;
}
/** Відсоток зарплати техномантів (головна техномантка — 50, інакше 100). */
export function salaryPct(c: Pick<CampaignState, 'allies'>): number {
  return hasAlly(c, 'technomancer') ? ALLY_SALARY_PCT : 100;
}
/** Трофеїв за ворога трофейного типу (загін — 2, інакше 1). */
export function trophyMult(c: Pick<CampaignState, 'allies'>): number {
  return hasAlly(c, 'squad') ? ALLY_TROPHY_MULT : 1;
}

// п27.4 (ADR-0223): стан другої мети — печаті районів і фінал «Серце Розриву».
export interface SecondGoalState {
  sealed: RegionId[]; // закриті печаті в порядку закриття
  sealReadyAt?: Partial<Record<RegionId, number>>; // хвилина повтору печаті району після поразки
  heartReadyAt?: number; // хвилина повтору «Серця» після поразки
  victoryDay: number | null; // доба перемоги над «Серцем»
  score: CampaignScore | null; // другий рядок рахунку — у мить перемоги над «Серцем»
}

// п30.7 (ADR-0252): стан третьої мети — виграні вилазки «по той бік» (по черзі) і повтор після поразки.
export interface ThirdGoalState {
  sorties: number; // виграних вилазок (0..SORTIES)
  sortieReadyAt?: number; // хвилина повтору вилазки після поразки
  // п30.8 (ADR-0253): фінал «джерело Голосу» — повтор після поразки, доба й рахунок третьої перемоги (разом)
  finaleReadyAt?: number;
  victoryDay?: number;
  score?: CampaignScore; // третій рядок рахунку — у мить перемоги над Аватаром Голосу
  // п33.3 (ADR-0265 п. 4): «Тримати місто» — доба входу (після третьої перемоги); без поля — режиму немає
  holdDay?: number;
}

export function createCampaign(preset: DifficultyPreset = DEFAULT_PRESET): CampaignState {
  return {
    status: 'триває',
    preset,
    score: null,
    victoryDay: null,
    defeatDay: null,
    threat: 0,
    threatCursor: 0,
    regions: createRegions(),
    trustCursor: 0,
    incidents: createIncidents(),
  };
}

// Зонд відлетів: виявлений і без бою — +6, невиявлений — +2, після бою — 0 (probeLeftKind, geo.ts).
function probeLeftDelta(log: GeoEvent[], i: number, probeId: string): number {
  const kind = probeLeftKind(log, i, probeId);
  return kind === 'fought' ? 0 : kind === 'detected' ? THREAT_PROBE_LEFT_DETECTED : THREAT_PROBE_LEFT_UNDETECTED;
}

// Зміна загрози від однієї події журналу геоцени (ADR-0153 п. 13); решта подій — 0.
export function threatDelta(log: GeoEvent[], i: number): number {
  const e = log[i];
  if (e.type === 'day') return THREAT_PER_DAY;
  if (e.type === 'mission_won') return THREAT_MISSION_WON;
  if (e.type === 'probe_left') return probeLeftDelta(log, i, e.probeId);
  if (e.type === 'assault_lost' || e.type === 'gate_lost') return THREAT_BATTLE_LOST; // п18.4
  // п27.4 (ADR-0223, рішення власника «Як до Брами»): програна печать чи «Серце» — як програна Брама
  if (e.type === 'seal_lost') return THREAT_BATTLE_LOST;
  if (e.type === 'heart_lost') return THREAT_HEART_LOST; // п30.6 (ADR-0251)
  // п30.7 (ADR-0252): вилазка — +1 за кожен хід понад ліміт; програна — ще +10, як печать
  if (e.type === 'sortie_won') return e.over * THREAT_PER_EXTRA_TURN;
  if (e.type === 'sortie_lost') return THREAT_BATTLE_LOST + e.over * THREAT_PER_EXTRA_TURN;
  // п30.8 (ADR-0253, рішення власника: поразка — як «Серце»): програний фінал — +20 і ходи понад ліміт
  if (e.type === 'finale_lost') return THREAT_HEART_LOST + e.over * THREAT_PER_EXTRA_TURN;
  if (e.type === 'story_choice') return e.threat ?? 0; // п27.2 (ADR-0221): вибір на сюжетній картці
  return betrayalThreat(e) + siegeThreat(e); // п36.6 (ADR-0270), п40.2 (ADR-0277)
}

function countEvents(log: GeoEvent[], type: GeoEvent['type']): number {
  let n = 0;
  for (const e of log) if (e.type === type) n += 1;
  return n;
}

// п30.2 (ADR-0247): зміна загрози від події з урахуванням союзника — Голос Розриву: доба +1 замість +2, поки загроза
// кампанії не нижча за ALLY_PACT_FLOOR.
export function campaignThreatDelta(c: Pick<CampaignState, 'allies' | 'threat'>, log: GeoEvent[], i: number): number {
  if (log[i].type === 'day' && hasAlly(c, 'rift') && c.threat >= ALLY_PACT_FLOOR) return ALLY_THREAT_PER_DAY;
  return threatDelta(log, i);
}

// п33.2 (ADR-0265 п. 3): щабель «Нової гри+» — до НГ+3; приріст загрози від подій множиться на NG_PLUS_THREAT_PCT %
// на щабель (складно: щабель n — ×1,1^n), а з щабля NG_PLUS_ENEMIES_FROM у кожному бою +NG_PLUS_ENEMIES ворог на
// кожен щабель від нього (НГ+2 — +1, НГ+3 — +2). п33.6 (Т.348; рішення власника): числа за probe «норми» — НГ+1
// ×1,1 без ворога ≈ 51 % перемог бота (ціль 60 ± 10); з +1 ворогом і ×1,25 — 9,9 %.
export const NG_PLUS_MAX = 3;
export const NG_PLUS_ENEMIES = 1;
export const NG_PLUS_ENEMIES_FROM = 2;
export const NG_PLUS_THREAT_PCT = 110;

/** Щабель «Нової гри+» кампанії (0 — звичайна партія). */
export function ngTier(c: Pick<CampaignState, 'ngPlus'>): number {
  return c.ngPlus ?? 0;
}

// п33.6 (Т.348; рішення власника): число загрози в текстах (журнал, банери, «що далі») — з множником щабля, округлене
// до цілого; щабель 0 і від'ємні — як є (як ngThreatDelta, але без частки: показ, не стан).
export function ngThreatShown(c: Pick<CampaignState, 'ngPlus'>, base: number): number {
  const n = ngTier(c);
  return n === 0 || base <= 0 ? base : Math.round((base * NG_PLUS_THREAT_PCT ** n) / 100 ** n);
}

/** Скільки ворогів додає щабель «Нової гри+» у кожному бою (з щабля NG_PLUS_ENEMIES_FROM). */
export function ngEnemies(c: Pick<CampaignState, 'ngPlus'>): number {
  return Math.max(0, ngTier(c) - NG_PLUS_ENEMIES_FROM + 1) * NG_PLUS_ENEMIES;
}

// п33.2: приріст загрози з урахуванням щабля — ціла арифметика без кидків RNG. Лише додатні прирости множаться на
// (NG_PLUS_THREAT_PCT / 100)^n; дробова частка лишається в `threatCarry` (у сотих^n), тож округлення нічого не губить.
// Від'ємні (виграна місія −1) і нульові — як без щабля. Щабель 0 — delta байт-у-байт, `threatCarry` не з'являється.
export function ngThreatDelta(c: Pick<CampaignState, 'ngPlus' | 'threatCarry'>, delta: number): number {
  const n = ngTier(c);
  if (n === 0 || delta <= 0) return delta;
  const den = 100 ** n;
  const num = delta * NG_PLUS_THREAT_PCT ** n + (c.threatCarry ?? 0);
  const carry = num % den;
  if (carry > 0) c.threatCarry = carry;
  else delete c.threatCarry;
  return (num - carry) / den;
}

// п33.3 (ADR-0265 п. 4; числа — кандидати, п33.6 підбирає): «Тримати місто» — кожні HOLD_DAYS_PER_ENEMY діб від входу
// у кожному бою на HOLD_ENEMY_STEP ворога більше, не більше HOLD_ENEMIES_MAX. Без поля holdDay — 0.
export const HOLD_DAYS_PER_ENEMY = 5;
export const HOLD_ENEMY_STEP = 1;
export const HOLD_ENEMIES_MAX = 5;

/** Скільки діб протримались у «Тримати місто» до доби `day` (0 — режиму немає). */
export function heldDays(c: Pick<CampaignState, 'third'>, day: number): number {
  const h = c.third?.holdDay;
  return h === undefined ? 0 : Math.max(0, day - h);
}

/** Скільки ворогів додає «Тримати місто» в кожному бою на добі `day`. */
export function holdEnemies(c: Pick<CampaignState, 'third'>, day: number): number {
  return Math.min(HOLD_ENEMIES_MAX, Math.floor(heldDays(c, day) / HOLD_DAYS_PER_ENEMY) * HOLD_ENEMY_STEP);
}

/** Надбавка ворогів у кожному бою: щабель «Нової гри+» і «Тримати місто» (доба — з геоцени). */
export function bonusEnemies(p: { campaign: Pick<CampaignState, 'ngPlus' | 'third'>; geo: GeoState }): number {
  return ngEnemies(p.campaign) + holdEnemies(p.campaign, geoDay(p.geo));
}

// Підсумковий рахунок партії — похідні метрики без нового стану (ADR-0033).
export function campaignScore(geo: GeoState, roster: Roster, econ: EconomyState): CampaignScore {
  const probesShotDown = countEvents(geo.log, 'probe_shot_down');
  const missionsWon = countEvents(geo.log, 'mission_won');
  const veteransAlive = roster.soldiers.length;
  const moneyLeft = econ.money;
  const total =
    probesShotDown * SCORE_PER_PROBE_SHOT_DOWN +
    missionsWon * SCORE_PER_MISSION_WON +
    veteransAlive * SCORE_PER_VETERAN_ALIVE +
    moneyLeft * SCORE_PER_MONEY;
  return { probesShotDown, missionsWon, veteransAlive, moneyLeft, total: Math.round(total) };
}

export interface CampaignContext {
  geo: GeoState;
  roster: Roster;
  econ: EconomyState;
  // п23.4 (ADR-0195): сід партії — поява інцидентів; без нього інциденти не з'являються (вікна активних
  // минають, як завжди). Поява вмикається там, де виклик передає сід (рішення п23.4).
  seed?: number;
}

// п27.4 (ADR-0223; рішення власника «Печать повертає район»): друга мета — печать у кожному з чотирьох районів,
// і в тому, що вийшов; закрито всі чотири — «Серце Розриву» відкривається.
export function sealsDone(c: CampaignState): boolean {
  const s = c.second;
  return s !== undefined && REGION_IDS.every((id) => s.sealed.includes(id));
}

// Тік кампанії (п18.3, ADR-0153 п. 13, 15): нові події журналу геоцени від курсора
// змінюють загрозу (межі 0 і THREAT_MAX після кожної події); щойно загроза досягла
// THREAT_MAX — статус «поразка», рахунок фіксується один раз, подія 'campaign_defeat'.
// Кінець партії (перемога чи поразка) — no-op, курсор далі не рухається.
// geo.rng не викликається — траєкторія геоцени незмінна (ADR-0003). Викликається шаром
// застосунку після geoTick (як economyTick); події місій між тіками враховує наступний тік.
export function campaignTick(ctx: CampaignContext, campaign: CampaignState): void {
  if (campaign.status !== 'триває') return;
  const log = ctx.geo.log;
  // п23.4: інциденти — до довіри, тож пропущений інцидент знімає довіру тим самим тіком.
  // п40.2 (ADR-0277 п. 3): під час облоги «Штурм району» замість звичайних інцидентів — доби минають без появи
  const incidentSeed = siegeActive(campaign) ? undefined : ctx.seed;
  incidentsTick(campaign.incidents, log, campaign.regions, incidentSeed, ctx.geo.minute, geoDay(ctx.geo), campaign.threat); // п29.5
  // п19.2 (ADR-0159 п. 11): довіра — до загрози; її події ('region_trust', 'region_out') загрози не змінюють.
  // п36.6 (ADR-0270): «Обряд» і ритуал — до довіри й загрози, тож їхні події рахує той самий тік.
  if (campaign.betrayal) betrayalTick(campaign.betrayal, log, campaign.regions, ctx.seed, ctx.geo.minute, geoDay(ctx.geo));
  if (campaign.siege) siegeTick(campaign.siege, log, campaign.regions, ctx.seed, ctx.geo.minute, geoDay(ctx.geo)); // п40.2
  campaign.trustCursor = regionsTick(campaign.regions, log, campaign.trustCursor, ctx.geo.minute);
  while (campaign.threatCursor < log.length) {
    const i = campaign.threatCursor;
    campaign.threatCursor += 1;
    // п33.2 (ADR-0265 п. 3): на щаблі «Нової гри+» приріст загрози множиться (ngThreatDelta)
    const delta = ngThreatDelta(campaign, campaignThreatDelta(campaign, log, i));
    campaign.threat = Math.max(0, Math.min(THREAT_MAX, campaign.threat + delta));
    if (campaign.threat >= THREAT_MAX) {
      const score = campaignScore(ctx.geo, ctx.roster, ctx.econ);
      campaign.status = 'поразка';
      if (!campaign.second) campaign.score = score; // п27.4: у другій меті рахунок першої перемоги лишається
      campaign.defeatDay = geoDay(ctx.geo);
      log.push({ type: 'campaign_defeat', day: campaign.defeatDay, score: score.total, minute: ctx.geo.minute });
      campaign.threatCursor = log.length;
      return;
    }
  }
  // п27.4 (ADR-0223): «Серце Розриву» відкривається, щойно закрито всі потрібні печаті (раз за партію).
  const s = campaign.second;
  if (s && s.heartReadyAt === undefined && sealsDone(campaign)) {
    s.heartReadyAt = ctx.geo.minute;
    log.push({ type: 'heart_open', minute: ctx.geo.minute });
    campaign.threatCursor = log.length;
  }
  // п18.4 (ADR-0153 п. 16): поріг штурму — по одному; наступний чекає, поки бій не відбувся.
  const done = campaign.assaults ?? 0;
  if (!campaign.assaultPending && done < ASSAULT_THRESHOLDS.length && campaign.threat >= ASSAULT_THRESHOLDS[done]) {
    campaign.assaults = done + 1;
    campaign.assaultPending = true;
    log.push({ type: 'base_assault', threshold: ASSAULT_THRESHOLDS[done], minute: ctx.geo.minute });
    campaign.threatCursor = log.length;
  }
  // п40.2 (ADR-0277 п. 4): штурм бази облоги на 4-ту і 8-му добу — після порогу (збіглися — один бій)
  if (campaign.siege) {
    siegeAssaultTick(campaign, log, ctx.geo.minute, geoDay(ctx.geo));
    campaign.threatCursor = log.length;
  }
}
