// src/core/siege.ts
// п40.2 (ADR-0277; рішення власника «Як радиш · схвалюю»): ядро «Облоги міста» — режим після третьої перемоги.
// Вхід (enterSiege) — як «Зрада в місті»: хвіст подій до останньої перемоги дораховується, статус знову «триває».
// Доба входу — 1-ша доба облоги. Щодоби в одному з районів — «Штурм району» (місія «Оборона», вікно 12 годин) замість
// звичайних інцидентів; програний чи пропущений — +10 загрози і −15 довіри району. Кожні 2 доби облоги у штурмах +1
// ворог (siegeEnemies). На 4-ту і 8-му добу — штурм бази механізмом порогів (assaultPending; збіглися — один бій).
// На 10-ту добу — «Остання оборона» на мапі бази: перемога — рядок рахунку «Місто втримано», поразка — +20 загрози
// і повтор через добу. Поразка партії — загроза 100, як у кампанії. Числа — кандидати (ADR-0277 п. 10), підбирає п40.5.
// Бої «Штурму району» й «Останньої оборони», картки й тексти — п40.3; тут — стан, правила й події журналу.
// ADR-0002: чисте ядро; ADR-0003: район штурму — власний генератор від сіду партії й доби, geo.rng не витягається.

import { campaignScore, type CampaignScore, type CampaignState, type DifficultyPreset } from './campaign';
import { mulberry32 } from './combat';
import { geoDay, type GeoEvent } from './geo';
import { INCIDENT_WINDOW_MINUTES, fnv, regionCells } from './incidents';
import { REGION_IDS, type Regions } from './regions';
import { validRite, type Rite } from './betrayal';
import { LATE_VICTORIES, settleTail, validScore } from './second-goal';
import type { Party } from './save';

export const SIEGE_DAYS = 10; // втримати місто 10 діб; на 10-ту — «Остання оборона»
// Т.493 (ADR-0292; рішення власника «Пакет · схвалюю»): на «легкому» й «нормі» +1 ворог кожні 3 доби (норма 78,5 → 85,5 %),
// на «складному» — як було, кожні 2 (docs/reports/t493-balance.md).
export const SIEGE_ENEMY_DAYS = 3; // кожні 3 доби облоги у штурмах +1 ворог («легкий» і «норма»)
export const SIEGE_ENEMY_DAYS_HARD = 2;
/** Діб облоги на +1 ворога у штурмах за пресетом партії. */
export function siegeEnemyDays(preset: DifficultyPreset): number {
  return preset === 'складний' ? SIEGE_ENEMY_DAYS_HARD : SIEGE_ENEMY_DAYS;
}
export const SIEGE_STORM_THREAT = 10; // програний чи пропущений «Штурм району»
export const SIEGE_STORM_TRUST = -15;
export const SIEGE_ASSAULT_DAYS: readonly number[] = [4, 8]; // доби облоги зі штурмом бази
// «Остання оборона»: штурм бази і дві хвилі, тримати 8 ходів ворогів (бій — п40.3)
export const LAST_STAND_WAVES = 2;
export const LAST_STAND_TURNS = 8;
export const LAST_STAND_LOST = 20;
export const LAST_STAND_RETRY_MINUTES = 1440; // повтор через добу (як BETRAYAL_RETRY_MINUTES)

/** «Штурм району» — та сама форма, що «Обряд»: район, клітинка геосцени, вікно. */
export type Storm = Rite;

export interface SiegeState {
  day: number; // доба входу — 1-ша доба облоги
  stormDay: number; // остання доба, для якої «Штурм району» вже розіграно
  storm?: Storm; // активний «Штурм району»
  assaults: number; // штурмів бази облоги вже спрацювало (0..SIEGE_ASSAULT_DAYS.length)
  finaleReadyAt?: number; // «Остання оборона» відкрита: хвилина, з якої бій доступний
  victoryDay?: number; // «Місто втримано» — разом із рахунком
  score?: CampaignScore;
}

export function siegeSeed(seed: number, day: number): number {
  return fnv(seed + ':siege-storm:' + day);
}

/** Облога триває: є, без перемоги, кампанія — «триває». */
export function siegeActive(c: Pick<CampaignState, 'status' | 'siege'>): boolean {
  return c.status === 'триває' && c.siege !== undefined && c.siege.score === undefined;
}

/** п40.3: облога — останній режим партії (є, «Тримати місто» не почато, «Зрада» — раніше або її не було): тексти
 *  «Мети», рахунок і екрани кінця партії — за облогою. */
export function siegeLatest(c: Pick<CampaignState, 'siege' | 'third' | 'betrayal'>): boolean {
  const s = c.siege;
  return s !== undefined && c.third?.holdDay === undefined && (c.betrayal === undefined || c.betrayal.day <= s.day);
}

/** Номер доби облоги (доба входу — 1-ша). */
export function siegeDay(s: Pick<SiegeState, 'day'>, day: number): number {
  return day - s.day + 1;
}

/** Надбавка ворогів облоги на добі `day`: +1 кожні siegeEnemyDays(пресет) діб від входу; без облоги чи після перемоги — 0. */
export function siegeEnemies(c: Pick<CampaignState, 'siege' | 'preset'>, day: number): number {
  const s = c.siege;
  if (s === undefined || s.score !== undefined) return 0;
  return Math.floor(Math.max(0, day - s.day) / siegeEnemyDays(c.preset));
}

/** «Облога міста» відкрита: третя перемога є, «Тримати місто» й облоги в партії ще не було, жоден режим не триває
 *  (статус «перемога» — і після перемоги в «Зраді»). */
export function canEnterSiege(c: Pick<CampaignState, 'status' | 'third' | 'siege'>): boolean {
  return c.status === 'перемога' && c.third?.victoryDay !== undefined && c.third.holdDay === undefined && c.siege === undefined;
}

/** Вхід в «Облогу міста». Не після третьої перемоги чи вдруге — throw. */
export function enterSiege(party: Party): void {
  const c = party.campaign;
  if (!canEnterSiege(c)) throw new Error('«Облога міста» — лише раз після третьої перемоги');
  const log = party.geo.log;
  settleTail(party, LATE_VICTORIES); // до останньої перемоги: третьої чи в «Зраді»
  const day = geoDay(party.geo);
  c.status = 'триває';
  c.siege = { day, stormDay: day, assaults: 0 }; // 1-ша доба минає без штурму району (як «Обряд» «Зради»)
  c.incidents.list = []; // інциденти — без старих вікон; під час облоги нових немає (campaignTick)
  c.incidents.day = day;
  log.push({ type: 'siege_start', threat: c.threat, minute: party.geo.minute });
  c.threatCursor = log.length;
  c.trustCursor = log.length;
}

// Розіграш «Штурму району» доби: район — з тих, що не вийшли (порядок REGION_IDS), далі клітинка; null — усі вийшли.
export function rollStorm(seed: number, day: number, regions: Regions): Pick<Storm, 'region' | 'pos'> | null {
  const open = REGION_IDS.filter((id) => !regions[id].out);
  if (open.length === 0) return null;
  const rng = mulberry32(siegeSeed(seed, day));
  const region = open[Math.floor(rng() * open.length)];
  const cells = regionCells(region);
  return { region, pos: { ...cells[Math.floor(rng() * cells.length)] } };
}

/** Тік облоги (campaignTick — до довіри й загрози): минуле вікно штурму, новий штурм на межі доби, на 10-ту добу —
 *  «Остання оборона». Після перемоги — нічого. Без сіду штурми районів не з'являються (як інциденти). */
export function siegeTick(s: SiegeState, log: GeoEvent[], regions: Regions, seed: number | undefined, minute: number, day: number): void {
  if (s.storm && minute >= s.storm.expiresAt) {
    log.push({ type: 'storm_missed', region: s.storm.region, minute });
    delete s.storm;
  }
  if (s.score !== undefined) return;
  while (s.stormDay < day) {
    s.stormDay += 1;
    if (seed === undefined || s.storm) continue;
    const roll = rollStorm(seed, s.stormDay, regions);
    if (roll === null) continue;
    s.storm = { ...roll, spawnedAt: minute, expiresAt: minute + INCIDENT_WINDOW_MINUTES };
    log.push({ type: 'storm_spawned', region: roll.region, pos: { ...roll.pos }, minute });
  }
  if (s.finaleReadyAt === undefined && siegeDay(s, day) >= SIEGE_DAYS) {
    s.finaleReadyAt = minute;
    log.push({ type: 'last_stand_open', minute });
  }
}

/** Штурм бази облоги (кінець campaignTick, після порогів загрози): на 4-ту і 8-му добу — assaultPending; штурм уже
 *  чекає бою (поріг спрацював) — один бій, доба зарахована без нового. */
export function siegeAssaultTick(c: CampaignState, log: GeoEvent[], minute: number, day: number): void {
  const s = c.siege;
  if (s === undefined || s.score !== undefined) return;
  while (s.assaults < SIEGE_ASSAULT_DAYS.length && siegeDay(s, day) >= SIEGE_ASSAULT_DAYS[s.assaults]) {
    s.assaults += 1;
    const merged = c.assaultPending === true;
    c.assaultPending = true;
    log.push({ type: 'siege_assault', n: s.assaults, merged, minute });
  }
}

function siegeOf(party: Pick<Party, 'campaign'>): SiegeState {
  if (!siegeActive(party.campaign)) throw new Error('«Облога міста» зараз не триває');
  return party.campaign.siege as SiegeState;
}

/** Наслідки «Штурму району» (раз після бою): перемога — 'storm_won'; поразка чи евакуація — 'storm_lost'
 *  (+10 загрози, −15 довіри району). */
export function completeStorm(party: Party, outcome: 'перемога' | 'поразка' | 'евакуйовано'): void {
  const s = siegeOf(party);
  const storm = s.storm;
  if (!storm) throw new Error('«Штурму району» зараз немає');
  delete s.storm;
  party.geo.log.push({ type: outcome === 'перемога' ? 'storm_won' : 'storm_lost', region: storm.region, minute: party.geo.minute });
}

/** «Остання оборона» доступна: облога триває, 10-та доба настала, минула пауза після поразки. */
export function lastStandOpen(party: Pick<Party, 'campaign' | 'geo'>): boolean {
  const s = party.campaign.siege;
  if (!siegeActive(party.campaign) || s?.finaleReadyAt === undefined) return false;
  return party.geo.minute >= s.finaleReadyAt;
}

/** Наслідки «Останньої оборони». Перемога — «перемога», рядок рахунку «Місто втримано», 'siege_victory';
 *  поразка (і про всяк випадок евакуація) — 'last_stand_lost' (+20 загрози) і повтор через добу. */
export function completeLastStand(party: Party, outcome: 'перемога' | 'поразка' | 'евакуйовано'): void {
  if (!lastStandOpen(party)) throw new Error('«Остання оборона» зараз недоступна');
  const c = party.campaign;
  // аудит PR #757: штурм бази, що чекає бою, — спершу він (інакше лишився б після перемоги)
  if (c.assaultPending) throw new Error('Спершу — штурм бази');
  const s = c.siege as SiegeState;
  const minute = party.geo.minute;
  if (outcome !== 'перемога') {
    s.finaleReadyAt = minute + LAST_STAND_RETRY_MINUTES;
    party.geo.log.push({ type: 'last_stand_lost', minute });
    return;
  }
  const score = campaignScore(party.geo, party.roster, party.econ);
  c.status = 'перемога';
  delete s.finaleReadyAt;
  delete s.storm; // місто втримано — штурм району більше нічого не важить
  s.score = score;
  s.victoryDay = geoDay(party.geo);
  party.geo.log.push({ type: 'siege_victory', day: s.victoryDay, score: score.total, minute });
}

// Загроза від подій облоги (threatDelta); решта — 0.
export function siegeThreat(e: GeoEvent): number {
  if (e.type === 'storm_lost' || e.type === 'storm_missed') return SIEGE_STORM_THREAT;
  if (e.type === 'last_stand_lost') return LAST_STAND_LOST;
  return 0;
}

// Сейв v8: копія полів явно — зайві ключі не переживають save → load → save (як copyBetrayal).
export function copySiege(s: SiegeState): SiegeState {
  return {
    day: s.day,
    stormDay: s.stormDay,
    ...(s.storm
      ? { storm: { region: s.storm.region, pos: { ...s.storm.pos }, spawnedAt: s.storm.spawnedAt, expiresAt: s.storm.expiresAt } }
      : {}),
    assaults: s.assaults,
    ...(s.finaleReadyAt !== undefined ? { finaleReadyAt: s.finaleReadyAt } : {}),
    ...(s.victoryDay !== undefined ? { victoryDay: s.victoryDay } : {}),
    ...(s.score !== undefined ? { score: { ...s.score } } : {}),
  };
}

const int = (v: unknown, min = 0): boolean => Number.isInteger(v) && (v as number) >= min;

// Сейв v8 (п40.2): облога — лише після третьої перемоги; доби — цілі, не раніші за входу; штурмів бази — не більше, ніж
// настало діб зі штурмом; «Остання оборона» — лише з 10-ї доби; перемога (доба й рахунок разом) — з 10-ї доби, без
// відкритого бою й штурму. Статус партії звіряє тут разом із «Зрадою»: триває не більше одного режиму; «перемога» — коли
// жоден не триває (і «Тримати місто» не почато).
// eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
export function validSiege(v: unknown, c: { status: unknown; third?: unknown; defeatDay?: unknown; betrayal?: unknown }): boolean {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const t = c.third as { victoryDay?: unknown; holdDay?: unknown } | null | undefined;
  if (typeof t !== 'object' || t === null || !int(t.victoryDay, 1)) return false;
  const s = v as Record<string, unknown>;
  if (!int(s.day, t.victoryDay as number) || !int(s.stormDay, s.day as number)) return false;
  const day = s.day as number;
  const reached = (s.stormDay as number) - day + 1; // доба облоги, до якої тік дійшов
  if (s.storm !== undefined && !validRite(s.storm)) return false;
  if (!int(s.assaults) || (s.assaults as number) > SIEGE_ASSAULT_DAYS.filter((d) => d <= reached).length) return false;
  const won = s.victoryDay !== undefined || s.score !== undefined;
  if (won && (!int(s.victoryDay, day + SIEGE_DAYS - 1) || !validScore(s.score) || s.storm !== undefined)) return false;
  // аудит PR #757: до перемоги тік уже дійшов до її доби й зарахував обидва штурми бази
  if (won && ((s.stormDay as number) < (s.victoryDay as number) || s.assaults !== SIEGE_ASSAULT_DAYS.length)) return false;
  if (s.finaleReadyAt !== undefined && (!int(s.finaleReadyAt) || won || reached < SIEGE_DAYS)) return false;
  if (s.finaleReadyAt === undefined && !won && reached >= SIEGE_DAYS) return false; // тік відкриває бій тієї ж доби
  if (typeof c.defeatDay === 'number' && c.defeatDay < day) return false;
  if (t.holdDay !== undefined) return won && (t.holdDay as number) >= (s.victoryDay as number);
  const b = c.betrayal as { day?: unknown; victoryDay?: unknown; score?: unknown } | null | undefined;
  const bLive = b !== undefined && b !== null && b.score === undefined;
  if (bLive && !won) return false; // два режими разом не тривають
  // режим, що триває, — пізніший за перемогу в іншому
  if (bLive && !(typeof b.day === 'number' && b.day >= (s.victoryDay as number))) return false;
  if (!won && b?.victoryDay !== undefined && !(day >= (b.victoryDay as number))) return false;
  return (c.status === 'перемога') === (won && !bLive);
}
