// src/core/regions.ts
// п19.2 (ADR-0159 п. 1–3, 9–12): чотири регіони мапи геосцени з довірою 0–100.
// Розклад — константа ядра (без RNG і без залежності від картини тла): west («Порт», п21.2) — стовпці 0–4,
// east («Промзона») — 12–15, north («Шпилі») — 5–11 × рядки 0–4 (з вузлом «Рубіж» (8, 4)), south («Нетрі») — 5–11 × рядки 5–8.
// Довіра змінюється подіями журналу геосцени від окремого курсора (як загроза, ADR-0155):
// відліт зонда без бою −30 (виявлений) / −15 (невиявлений), виграна місія +10 (не вище 100);
// збитий зонд не відлітає, програна місія й евакуація довіри не змінюють. Довіра 0 — регіон
// виходить (подія 'region_out' один раз), далі з подій не змінюється; повернути район може лише печать
// другої мети (п27.4, ADR-0223: completeSeal, довіра 25).
// ADR-0002: чисте ядро; ADR-0003: RNG не викликається — траєкторія геосцени незмінна.
// Назви регіонів і рядки журналу — рішення власника п19.2 (Т.205, кнопками).

import { itemAt } from './lookup';
import type { Vec2 } from './combat';
import { probeLeftKind, type GeoEvent } from './geo';
import { ACCUSE_TRUST } from './betrayal';
import { SIEGE_STORM_TRUST } from './siege';

export type RegionId = 'west' | 'north' | 'east' | 'south';
export const REGION_IDS: readonly RegionId[] = ['west', 'north', 'east', 'south'];
// Рішення власника п21.1 (ADR-0175 п. 3) «А. Порт · Шпилі · Промзона · Нетрі» — райони мегаполіса;
// ідентифікатори й розклад — з п19.2 («А. Захід · Північ · Схід · Південь», ADR-0160).
export const REGION_NAMES: Record<RegionId, string> = { west: 'Порт', north: 'Шпилі', east: 'Промзона', south: 'Нетрі' };

export const TRUST_MAX = 100; // старт і стеля довіри регіону
export const TRUST_TOTAL_MAX = TRUST_MAX * REGION_IDS.length; // Σ довір за повної довіри — дотація як у v0.10.0
export const TRUST_PROBE_LEFT_DETECTED = -30; // виявлений зонд відлетів без бою
export const TRUST_PROBE_LEFT_UNDETECTED = -15; // невиявлений зонд відлетів без бою
export const TRUST_MISSION_WON = 10; // виграна місія в регіоні
// п23.4 (ADR-0192 п. 12, кандидати): інцидент виграно / програно чи пропущено (і евакуація загону).
export const TRUST_INCIDENT_WON = 10;
export const TRUST_INCIDENT_LOST = -15;
// п30.4 (ADR-0249; рішення власника «Три, як в ADR»): нагорода «довіра» за виграний інцидент — +20 замість +10, без премії.
export const TRUST_INCIDENT_REWARD = 20;

// п23.2 (ADR-0192 п. 10, ADR-0193): бонус високої довіри району — поки довіра ≥ TRUST_BONUS_MIN і район
// не вийшов. Числа — кандидати; probe п23.8 (ADR-0199) лишив їх без змін; відсотки цілі — без похибки дробів у double.
export const TRUST_BONUS_MIN = 75;
export const PORT_FORGE_PRICE_PCT = 80; // Порт: вироби «Кузні» (предмети, зброя, перехоплювач) ×0,8 ціни
export const SPIRES_RADAR_BONUS = 1; // Шпилі: радар вузла +1 (4 → 5, з «Пеленгом брами» 6 → 7)
export const INDUSTRY_FORGE_TICKS_PCT = 75; // Промзона: тіки черги «Кузні» ×0,75 (вгору, не менше 1)
export const SLUMS_HIRE_PCT = 80; // Нетрі: найм оперативника ×0,8 ціни
// п30.3 (ADR-0248; ADR-0246 п. 13, рішення власника «Втрати довіри ×1,5»): район-покровитель — один на партію; його
// бонус високої довіри подвоєний (знижка 20 % → 40 %, 25 % → 50 %, радар +1 → +2), а кожна втрата довіри в інших
// районах — ×1,5 (вгору за модулем).
export const PATRON_LOSS_PCT = 150;

function regionAtCell(x: number, y: number): RegionId {
  if (x <= 4) return 'west';
  if (x >= 12) return 'east';
  return y <= 4 ? 'north' : 'south';
}

// Розклад 16 × 9 — REGION_OF[y][x] (ADR-0159 п. 9). Розміри — власні числа, а не WORLD_W / WORLD_H:
// цикл імпортів regions.ts → geo.ts → campaign.ts → regions.ts — коли точка входу geo.ts, regions.ts
// обчислюється раніше за константи geo.ts (тест звіряє розміри з geo.ts).
export const REGION_GRID_W = 16;
export const REGION_GRID_H = 9;
export const REGION_OF: readonly (readonly RegionId[])[] = Array.from({ length: REGION_GRID_H }, (_, y) =>
  Array.from({ length: REGION_GRID_W }, (_, x) => regionAtCell(x, y))
);

export function regionOf(p: Vec2): RegionId {
  const row = itemAt(REGION_OF, p.y); // п53.3: клітинка поза мапою — throw нижче, не падіння
  const id = row === undefined ? undefined : itemAt(row, p.x);
  if (id === undefined) throw new Error('Клітинка поза мапою: (' + p.x + ', ' + p.y + ')');
  return id;
}

export interface RegionState {
  trust: number; // 0–100
  out: boolean; // вийшов (довіра 0); повертає лише печать другої мети (п27.4)
  ally?: true; // п30.2 (ADR-0247): голова району — союзник розвилки; бонус високої довіри — за будь-якої довіри
  patron?: true; // п30.3 (ADR-0248): район-покровитель — бонус високої довіри подвоєний
}
export type Regions = Record<RegionId, RegionState>;

export function createRegions(): Regions {
  return {
    west: { trust: TRUST_MAX, out: false },
    north: { trust: TRUST_MAX, out: false },
    east: { trust: TRUST_MAX, out: false },
    south: { trust: TRUST_MAX, out: false },
  };
}

// п23.2: чи діє бонус району; без стану районів (старі виклики, тести) — не діє, тож поведінка байт-у-байт.
export function bonusActive(regions: Regions | undefined, id: RegionId): boolean {
  if (!regions) return false;
  const r = regions[id];
  return !r.out && (r.ally === true || r.trust >= TRUST_BONUS_MIN);
}

// п30.3 (ADR-0248): район-покровитель партії, або null.
export function patronOf(regions: Regions): RegionId | null {
  return REGION_IDS.find((id) => regions[id].patron === true) ?? null;
}

/** Відсоток ціни чи тиків бонусу району: у покровителя знижка подвоєна (80 → 60, 75 → 50), інакше pct. */
export function bonusPct(regions: Regions | undefined, id: RegionId, pct: number): number {
  return regions?.[id].patron === true ? 100 - 2 * (100 - pct) : pct;
}

/** Бонус радара «Шпилів»: покровитель — удвічі. */
export function spiresRadarBonus(regions: Regions | undefined): number {
  return regions?.north.patron === true ? 2 * SPIRES_RADAR_BONUS : SPIRES_RADAR_BONUS;
}

// п30.3: втрата довіри району, що не покровитель, коли покровителя обрано, — ×1,5 (вгору за модулем).
function patronDelta(regions: Regions, id: RegionId, delta: number): number {
  const p = patronOf(regions);
  return delta < 0 && p !== null && p !== id ? -Math.ceil((-delta * PATRON_LOSS_PCT) / 100) : delta;
}

// Σ довір — вхід дотації (ADR-0159 п. 12); регіон, що вийшов, має довіру 0.
export function totalTrust(regions: Regions): number {
  let sum = 0;
  for (const id of REGION_IDS) sum += regions[id].out ? 0 : regions[id].trust;
  return sum;
}

// Остання позиція зонда probeId у журналі до індексу i (ADR-0159 п. 10): рух, посадка, падіння,
// виявлення чи поява; подія 'probe_left' позиції не має. Немає — null.
export function probeLastPos(log: GeoEvent[], i: number, probeId: string): Vec2 | null {
  for (let j = i - 1; j >= 0; j--) {
    const e = log[j];
    if (!('probeId' in e) || e.probeId !== probeId) continue;
    if (e.type === 'probe_move') return e.to;
    if (e.type === 'probe_landed' || e.type === 'probe_shot_down' || e.type === 'probe_detected' || e.type === 'probe_spawned') {
      return e.pos;
    }
  }
  return null;
}

export interface TrustChange {
  region: RegionId;
  delta: number; // кандидат до меж 0..100
  reason: 'probe_left' | 'mission_won' | 'incident_won' | 'incident_lost' | 'incident_missed' | 'story_choice' | 'rift_sealed';
}

// Зміна довіри від однієї події журналу (ADR-0159 п. 11); решта подій — null.
export function trustDelta(log: GeoEvent[], i: number): TrustChange | null {
  const e = log[i];
  // п23.4: інцидент несе район у самій події
  if (e.type === 'incident_won')
    return { region: e.region, delta: e.reward === 'довіра' ? TRUST_INCIDENT_REWARD : TRUST_INCIDENT_WON, reason: e.type };
  if (e.type === 'incident_lost' || e.type === 'incident_missed') return { region: e.region, delta: TRUST_INCIDENT_LOST, reason: e.type };
  // п27.2 (ADR-0221): вибір на сюжетній картці району — довіра цього району
  if (e.type === 'story_choice') return e.trust && e.region ? { region: e.region, delta: e.trust, reason: 'story_choice' } : null;
  // п36.6 (ADR-0270 п. 5): хибне звинувачення — вибір на картці «Зради», довіра району звинуваченого
  if (e.type === 'betrayal_accused') return e.right ? null : { region: e.region, delta: ACCUSE_TRUST, reason: 'story_choice' };
  // п40.2 (ADR-0277 п. 3): програний чи пропущений «Штурм району» — як інцидент (причина в журналі — інцидентна)
  if (e.type === 'storm_lost') return { region: e.region, delta: SIEGE_STORM_TRUST, reason: 'incident_lost' };
  if (e.type === 'storm_missed') return { region: e.region, delta: SIEGE_STORM_TRUST, reason: 'incident_missed' };
  if (e.type !== 'probe_left' && e.type !== 'mission_won') return null;
  const pos = probeLastPos(log, i, e.probeId);
  if (pos === null) return null;
  if (e.type === 'mission_won') return { region: regionOf(pos), delta: TRUST_MISSION_WON, reason: 'mission_won' };
  const kind = probeLeftKind(log, i, e.probeId);
  if (kind === 'fought') return null; // відлетів після бою — не «без бою»
  return {
    region: regionOf(pos),
    delta: kind === 'detected' ? TRUST_PROBE_LEFT_DETECTED : TRUST_PROBE_LEFT_UNDETECTED,
    reason: 'probe_left',
  };
}

// п30.3 (ADR-0248): друга зміна довіри тієї самої події — угода голови району: район loss втрачає стільки, скільки
// дістає region; решта подій — null.
export function trustLoss(log: GeoEvent[], i: number): TrustChange | null {
  const e = log[i];
  return e.type === 'story_choice' && e.loss !== undefined && e.trust ? { region: e.loss, delta: -e.trust, reason: 'story_choice' } : null;
}

// Нові події журналу від курсора змінюють довіру; кожна фактична зміна — подія 'region_trust',
// довіра 0 — ще 'region_out' (один раз). Події, які пише сама функція, довіри не змінюють,
// курсор їх проходить. Повертає новий курсор.
// п30.2 (ADR-0247): end — межа журналу (дорахунок на вході в другу мету — до перемоги над Брамою), floor — нижня
// межа довіри (дорахунок: 1 — район від нього не виходить); без них — як раніше.
export function regionsTick(regions: Regions, log: GeoEvent[], cursor: number, minute: number, end?: number, floor = 0): number {
  let c = cursor;
  while (c < (end ?? log.length)) {
    const changes = [trustDelta(log, c), trustLoss(log, c)]; // п30.3: угода — дві зміни однієї події
    c += 1;
    for (const ch of changes) {
      if (ch === null) continue;
      const r = regions[ch.region];
      if (r.out) continue; // вийшов — з подій не змінюється (повертає лише печать, п27.4)
      const trust = Math.max(Math.min(floor, r.trust), Math.min(TRUST_MAX, r.trust + patronDelta(regions, ch.region, ch.delta)));
      if (trust === r.trust) continue;
      const delta = trust - r.trust;
      r.trust = trust;
      log.push({ type: 'region_trust', region: ch.region, delta, trust, reason: ch.reason, minute });
      if (trust === 0) {
        r.out = true;
        log.push({ type: 'region_out', region: ch.region, minute });
      }
    }
  }
  return c;
}
