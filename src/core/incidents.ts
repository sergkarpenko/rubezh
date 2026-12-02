// src/core/incidents.ts
// п23.4 (ADR-0192 п. 2, 7, 12–13; ADR-0195): інциденти районів — окрема подія геосцени поряд із зондами.
// Інцидент з'являється на межі доби в районі, що не вийшов, з вікном часу; місто повідомляє про нього
// без радара. Виграний — довіра району +10 і премія; пропущений чи програний — довіра −15; загроза від
// подій інциденту не змінюється (threatDelta їх не знає). Числа — кандидати ADR-0192 п. 12; п23.8 (ADR-0199) лишив їх без змін.
// ADR-0002: чисте ядро; ADR-0003: поява — власний генератор від сіду партії і номера доби (FNV-1a рядка,
// як сід місії), geo.rng не витягається: за тих самих дій гравця траєкторії зондів ті самі.
// Стан — у кампанії поряд із довірою районів (сейв v6), а не в GeoState: поява залежить від того, які
// райони вийшли (campaign.regions), а виклик campaignTick уже є в кожному циклі партії.

import { mulberry32, type Vec2 } from './combat';
import { geoDay, type GeoEvent, type GeoState } from './geo';
import { REGION_GRID_H, REGION_GRID_W, REGION_IDS, REGION_OF, type RegionId, type Regions } from './regions';

// п29.4 (ADR-0238; рішення власника «Чотири рівні»): «Оборона» й «Ескорт» — третій і четвертий типи, вага кожного
// типу 1/4 (rollIncident бере тип рівно з цього переліку). Порядок не міняти: індекс — частина розіграшу сіду.
// п29.5 (ADR-0239; рішення власника «З 17, раз на 3 доби»): «Гніздо» — п'ятий тип, у кінці переліку. Поки загроза нижча
// за NEST_THREAT або з доби останнього «Гнізда» минуло менше NEST_GAP_DAYS діб — тип з перших чотирьох по 1/4 (як на
// п29.4), інакше — з п'яти по 1/5.
export type IncidentType = 'порятунок' | 'якір' | 'оборона' | 'ескорт' | 'гніздо';
export const INCIDENT_TYPES: readonly IncidentType[] = ['порятунок', 'якір', 'оборона', 'ескорт', 'гніздо'];
export const NEST_THREAT = 17;
export const NEST_GAP_DAYS = 3;

export const INCIDENT_CHANCE = 0.5; // імовірність появи на межі доби (кандидат)
// Не більше двох активних (кандидат). З вікном 24 тіки (< доби) і появою лише на межі доби попередній
// інцидент минає до наступної появи — ліміт стає чинним, лише якщо вікно перевищить добу (п23.8, ADR-0199 п. 10:
// вікно лишилось, ліміт — запобіжник).
export const INCIDENT_MAX_ACTIVE = 2;
export const INCIDENT_WINDOW_TICKS = 24; // вікно — 24 тіки, 12 годин (кандидат)
// 30 — TICK_MINUTES (geo.ts): числом, бо цикл імпортів geo.ts → campaign.ts → incidents.ts → geo.ts
// обчислює цей файл раніше за константи geo.ts (як REGION_GRID_W у regions.ts; тест звіряє).
export const INCIDENT_WINDOW_MINUTES = INCIDENT_WINDOW_TICKS * 30;

export interface Incident {
  id: string; // 'incident1', 'incident2', …
  type: IncidentType;
  region: RegionId;
  pos: Vec2; // клітинка геосцени в межах району
  spawnedAt: number; // хвилина геосцени
  expiresAt: number; // хвилина кінця вікна (spawnedAt + INCIDENT_WINDOW_MINUTES)
}

export interface IncidentsState {
  list: Incident[]; // активні (≤ INCIDENT_MAX_ACTIVE)
  nextId: number; // лічильник id (з 1)
  day: number; // остання доба, для якої поява вже розіграна
  nestDay?: number; // п29.5: доба появи останнього «Гнізда» (без поля — «Гнізда» ще не було; сейв v8 без змін)
}

// Нова партія — доба 1 уже «розіграна»: перша поява — на межі 2-ї доби.
export function createIncidents(): IncidentsState {
  return { list: [], nextId: 1, day: 1 };
}

// п23.4 (ADR-0192 п. 19): сейв v1–v5 — порожній перелік, лічильник 1, поточна доба
// (без появи заднім числом за доби, прожиті до міграції).
export function migratedIncidents(geo: GeoState): IncidentsState {
  return { list: [], nextId: 1, day: geoDay(geo) };
}

export function copyIncidents(s: IncidentsState): IncidentsState {
  // поля — явно (аудит PR #559): зайві ключі сейва не переживають save → load → save, як у copyRegions
  return {
    list: s.list.map((i) => ({
      id: i.id,
      type: i.type,
      region: i.region,
      pos: { x: i.pos.x, y: i.pos.y },
      spawnedAt: i.spawnedAt,
      expiresAt: i.expiresAt,
    })),
    nextId: s.nextId,
    day: s.day,
    ...(s.nestDay !== undefined ? { nestDay: s.nestDay } : {}),
  };
}

// FNV-1a рядка — як textSeed у mission.ts (тут своя копія: mission.ts тягне бойові модулі, а цей файл
// імпортує campaign.ts — без циклу імпортів через бойове ядро).
function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Сід появи інциденту доби day у партії seed.
export function incidentSeed(seed: number, day: number): number {
  return fnv(seed + ':incident:' + day);
}

// Клітинки району в порядку рядків (REGION_OF) — для вибору клітинки інциденту.
export function regionCells(region: RegionId): Vec2[] {
  const cells: Vec2[] = [];
  for (let y = 0; y < REGION_GRID_H; y++) for (let x = 0; x < REGION_GRID_W; x++) if (REGION_OF[y][x] === region) cells.push({ x, y });
  return cells;
}

// Чи може доба day дати «Гніздо» (п29.5): загроза з порога і пауза після останнього «Гнізда».
export function nestAllowed(state: Pick<IncidentsState, 'nestDay'>, threat: number, day: number): boolean {
  return threat >= NEST_THREAT && (state.nestDay === undefined || day - state.nestDay >= NEST_GAP_DAYS);
}

// Розіграш доби: null — інциденту немає. Порядок кидків фіксований: шанс → район → клітинка → тип;
// райони — з тих, що не вийшли (порядок REGION_IDS). п29.5: nest — «Гніздо» дозволено (п'ять типів замість чотирьох).
export function rollIncident(
  seed: number,
  day: number,
  regions: Regions,
  nest = false
): Omit<Incident, 'id' | 'spawnedAt' | 'expiresAt'> | null {
  const rng = mulberry32(incidentSeed(seed, day));
  if (rng() >= INCIDENT_CHANCE) return null;
  const open = REGION_IDS.filter((id) => !regions[id].out);
  if (open.length === 0) return null;
  const region = open[Math.floor(rng() * open.length)];
  const cells = regionCells(region);
  const pos = cells[Math.floor(rng() * cells.length)];
  const types = nest ? INCIDENT_TYPES.length : INCIDENT_TYPES.length - 1;
  const type = INCIDENT_TYPES[Math.floor(rng() * types)];
  return { type, region, pos: { ...pos } };
}

// Тік інцидентів (викликає campaignTick до довіри): спершу минуле вікно — 'incident_missed',
// далі поява за кожну нову добу (межа доби — geoDay зріс). Активних уже два — доба минає без появи.
// Без сіду (seed undefined) доби минають без появи — поява вмикається викликом із сідом партії.
// п29.5: threat — загроза кампанії («Гніздо» — з NEST_THREAT); без поля — 0.
export function incidentsTick(
  state: IncidentsState,
  log: GeoEvent[],
  regions: Regions,
  seed: number | undefined,
  minute: number,
  day: number,
  threat = 0
): void {
  for (const inc of [...state.list]) {
    if (minute < inc.expiresAt) continue;
    state.list = state.list.filter((i) => i !== inc);
    log.push({ type: 'incident_missed', incidentId: inc.id, region: inc.region, minute });
  }
  while (state.day < day) {
    state.day += 1;
    if (seed === undefined || state.list.length >= INCIDENT_MAX_ACTIVE) continue;
    const roll = rollIncident(seed, state.day, regions, nestAllowed(state, threat, state.day));
    if (roll === null) continue;
    if (roll.type === 'гніздо') state.nestDay = state.day;
    const inc: Incident = { id: 'incident' + state.nextId++, ...roll, spawnedAt: minute, expiresAt: minute + INCIDENT_WINDOW_MINUTES };
    state.list.push(inc);
    log.push({ type: 'incident_spawned', incidentId: inc.id, incident: inc.type, region: inc.region, pos: { ...inc.pos }, minute });
  }
}

export type IncidentOutcome = 'перемога' | 'поразка' | 'евакуйовано';

// Результат місії інциденту (викликати один раз після бою): інцидент зникає за будь-якого результату.
// Перемога — 'incident_won' (довіра +10; премію нараховує creditIncidentBonus, economy.ts);
// поразка — 'incident_lost' (−15); евакуація загону — як пропущений: 'incident_missed' з
// evacuated (−15, ADR-0192 п. 12, рішення п23.4 — ADR-0195).
export function completeIncident(
  state: IncidentsState,
  log: GeoEvent[],
  incidentId: string,
  outcome: IncidentOutcome,
  minute: number
): void {
  const inc = state.list.find((i) => i.id === incidentId);
  if (!inc) throw new Error('Невідомий інцидент: ' + incidentId);
  state.list = state.list.filter((i) => i !== inc);
  if (outcome === 'перемога') log.push({ type: 'incident_won', incidentId, region: inc.region, minute });
  else if (outcome === 'поразка') log.push({ type: 'incident_lost', incidentId, region: inc.region, minute });
  else log.push({ type: 'incident_missed', incidentId, region: inc.region, evacuated: true, minute });
}
