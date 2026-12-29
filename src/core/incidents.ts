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
// п33.4 (ADR-0265 п. 5; рішення власника «Як радиш, схвалюю»): «Диверсія» — шостий тип, від загрози SABOTAGE_THREAT.
// Тип доби — рівними частками з дозволених: перші чотири завжди, «Гніздо» — за nestAllowed, «Диверсія» — за
// sabotageAllowed (порядок — порядок переліку). Без «Диверсії» кидки й типи — байт-у-байт як до п33.4.
// п51.2 (ADR-0291; рішення власника «Кур'єр Розриву · фаза»): «Кур'єр Розриву» — сьомий тип, від загрози COURIER_THREAT,
// у кінці переліку, за courierAllowed. Без «Кур'єра» кидки й типи — байт-у-байт як до п51.2 (новий тип — лише ще один
// елемент переліку типів першого кидка, нових викликів rng() немає).
// п63.2 (ADR-0323 п. 5, 13; рішення власника «Як радиш · фаза»): «Уламок Розриву» — восьмий тип, від загрози SHARD_THREAT,
// у кінці переліку, за shardAllowed; парним не буває. Без «Уламка» кидки й типи — байт-у-байт як до п63.2.
// п70.2 (ADR-0333 п. 5, 16; рішення власника «Як радиш · фаза»): «Ретранслятор» — дев'ятий тип, від загрози RELAY_THREAT,
// у кінці переліку, за relayAllowed; парним не буває. Без нього кидки й типи — байт-у-байт як до п70.2.
// п84.2 (ADR-0371 п. 16, 30): «Заслін» — десятий тип, від загрози CORDON_THREAT, у кінці переліку, за cordonAllowed; у парі
// буває першим, другим — ні. Без нього кидки й типи — байт-у-байт як до п84.2.
export type IncidentType =
  'порятунок' | 'якір' | 'оборона' | 'ескорт' | 'гніздо' | 'диверсія' | "кур'єр" | 'уламок' | 'ретранслятор' | 'заслін';
export const INCIDENT_TYPES: readonly IncidentType[] = [
  'порятунок',
  'якір',
  'оборона',
  'ескорт',
  'гніздо',
  'диверсія',
  "кур'єр",
  'уламок',
  'ретранслятор',
  'заслін',
];
export const NEST_THREAT = 17;
export const NEST_GAP_DAYS = 3;
export const SABOTAGE_THREAT = 20;
// п33.4: прапорець «Диверсії» в кампанії (main одразу йде на Pages — без вигляду інцидент був вимкнений);
// п33.5 (Т.347): плитка «Заряд», заряди й «Вибух через N» на полі є — увімкнено.
export const SABOTAGE_IN_PLAY = true;
export const COURIER_THREAT = 25; // п51.2 (ADR-0291): кандидат, підбирає probe п51.5
// п51.2: прапорець «Кур'єра» в кампанії; п51.3 (Т.488): назва, брифінг, розлом і руна на полі є — увімкнено.
export const COURIER_IN_PLAY = true;
export const SHARD_THREAT = 28; // п63.2 (ADR-0323 п. 5)
// п63.2: прапорець «Уламка» в кампанії; п63.3 (Т.616): назва, брифінг, уламок на полі й плитка «Підібрати» є — увімкнено.
export const SHARD_IN_PLAY = true;
export const RELAY_THREAT = 22; // п70.2 (ADR-0333 п. 5)
// п70.2 (ADR-0333 п. 19): прапорець «Ретранслятора» в кампанії — увімкнено з п70.3 (Т.668).
export const RELAY_IN_PLAY = true;
export const CORDON_THREAT = 15; // п84.2 (ADR-0371 п. 16)
// п84.2 (ADR-0371 п. 30): прапорець «Засліну» в кампанії; п84.4 (Т.804): вигляд, політика бота й баланс є — увімкнено.
export const CORDON_IN_PLAY = true;
const BASE_TYPES = 4; // «Порятунок», «Якір», «Оборона», «Ескорт» — завжди

export const INCIDENT_CHANCE = 0.5; // імовірність появи на межі доби (кандидат)
// Не більше двох активних (кандидат). З вікном 24 тіки (< доби) і появою лише на межі доби попередній
// інцидент минає до наступної появи — ліміт стає чинним, лише якщо вікно перевищить добу (п23.8, ADR-0199 п. 10:
// вікно лишилось, ліміт — запобіжник).
export const INCIDENT_MAX_ACTIVE = 2;
export const INCIDENT_WINDOW_TICKS = 24; // вікно — 24 тіки, 12 годин (кандидат)
// 30 — TICK_MINUTES (geo.ts): числом, бо цикл імпортів geo.ts → campaign.ts → incidents.ts → geo.ts
// обчислює цей файл раніше за константи geo.ts (як REGION_GRID_W у regions.ts; тест звіряє).
export const INCIDENT_WINDOW_MINUTES = INCIDENT_WINDOW_TICKS * 30;

// п30.4 (ADR-0249; ADR-0246 п. 14, рішення власника «1 з 4 появ»): парний інцидент — на межі доби, коли активних немає,
// 1 з 4 появ дає ще один інцидент в іншому районі зі спільним вікном; старт одного закриває другий як пропущений.
export const PAIR_CHANCE = 0.25;
// п30.4 (рішення власника «Три, як в ADR», «Перед боєм»): нагорода за виграний інцидент — обирає гравець на старті місії.
// «премія» — як досі (премія і довіра +10); «довіра» — довіра +20 без премії (TRUST_INCIDENT_REWARD, regions.ts);
// «трофеї» — трофеї бою ×2 і довіра +10 без премії. Порядок — порядок кнопок.
export type IncidentReward = 'премія' | 'довіра' | 'трофеї';
export const INCIDENT_REWARDS: readonly IncidentReward[] = ['премія', 'довіра', 'трофеї'];
export const REWARD_TROPHY_MULT = 2;

// Чи нараховувати премію за перемогу (без нагороди — як досі, премія).
export function rewardPremium(reward?: IncidentReward): boolean {
  return reward === undefined || reward === 'премія';
}

// Множник трофеїв бою інциденту за нагородою (поверх множника союзника, trophyMult у campaign.ts).
export function rewardTrophyMult(reward?: IncidentReward): number {
  return reward === 'трофеї' ? REWARD_TROPHY_MULT : 1;
}

export interface Incident {
  id: string; // 'incident1', 'incident2', …
  type: IncidentType;
  region: RegionId;
  pos: Vec2; // клітинка геосцени в межах району
  spawnedAt: number; // хвилина геосцени
  expiresAt: number; // хвилина кінця вікна (spawnedAt + INCIDENT_WINDOW_MINUTES)
  pair?: string; // п30.4 (ADR-0249): id парного інциденту (інший район, те саме вікно); сейв v8 — необов'язкове поле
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
export function migratedIncidents(geo: Pick<GeoState, 'minute'>): IncidentsState {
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
      ...(i.pair !== undefined ? { pair: i.pair } : {}),
    })),
    nextId: s.nextId,
    day: s.day,
    ...(s.nestDay !== undefined ? { nestDay: s.nestDay } : {}),
  };
}

// FNV-1a рядка — як textSeed у mission.ts (тут своя копія: mission.ts тягне бойові модулі, а цей файл
// імпортує campaign.ts — без циклу імпортів через бойове ядро).
export function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Сід появи інциденту доби day у партії seed.
function incidentSeed(seed: number, day: number): number {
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

export type IncidentRoll = Pick<Incident, 'type' | 'region' | 'pos'>;

// Чи може доба дати «Диверсію» (п33.4): загроза з порога; on — прапорець кампанії (SABOTAGE_IN_PLAY).
export function sabotageAllowed(threat: number, on = SABOTAGE_IN_PLAY): boolean {
  return on && threat >= SABOTAGE_THREAT;
}

// Чи може доба дати «Кур'єра Розриву» (п51.2): загроза з порога; on — прапорець кампанії (COURIER_IN_PLAY).
export function courierAllowed(threat: number, on = COURIER_IN_PLAY): boolean {
  return on && threat >= COURIER_THREAT;
}

// Чи може доба дати «Уламок Розриву» (п63.2): загроза з порога; on — прапорець кампанії (SHARD_IN_PLAY).
export function shardAllowed(threat: number, on = SHARD_IN_PLAY): boolean {
  return on && threat >= SHARD_THREAT;
}

// Чи може доба дати «Ретранслятор» (п70.2): загроза з порога; on — прапорець кампанії (RELAY_IN_PLAY).
export function relayAllowed(threat: number, on = RELAY_IN_PLAY): boolean {
  return on && threat >= RELAY_THREAT;
}

// Чи може доба дати «Заслін» (п84.2): загроза з порога; on — прапорець кампанії (CORDON_IN_PLAY).
export function cordonAllowed(threat: number, on: boolean = CORDON_IN_PLAY): boolean {
  return on && threat >= CORDON_THREAT;
}

// Розіграш доби: null — інциденту немає. Порядок кидків фіксований: шанс → район → клітинка → тип;
// райони — з тих, що не вийшли (порядок REGION_IDS). п29.5: nest — «Гніздо» дозволено (п'ять типів замість чотирьох).
// п30.4 (ADR-0249): pair — пара дозволена (активних немає); кидки пари — після кидків першого (перший інцидент доби той
// самий, що й без пари): шанс пари → район з інших, що не вийшли → клітинка → тип з перших чотирьох (без «Гнізда»).
// п33.4: sabotage — «Диверсія» дозволена; парний інцидент «Диверсією» не буває (як і «Гніздом»).
// п51.2: courier — «Кур'єр Розриву» дозволений; парним теж не буває.
// п63.2: shard — «Уламок Розриву» дозволений; парним теж не буває.
// п70.2: relay — «Ретранслятор» дозволений; у парі не буває ні другим, ні першим (ADR-0333, EARS 17).
// п84.2: cordon — «Заслін» дозволений; другим у парі не буває.
export function rollIncident(
  seed: number,
  day: number,
  regions: Regions,
  nest = false,
  pair = false,
  sabotage = false,
  courier = false,
  shard = false,
  relay = false,
  cordon = false
): (IncidentRoll & { second?: IncidentRoll }) | null {
  const rng = mulberry32(incidentSeed(seed, day));
  if (rng() >= INCIDENT_CHANCE) return null;
  const open = REGION_IDS.filter((id) => !regions[id].out);
  if (open.length === 0) return null;
  const base = INCIDENT_TYPES.slice(0, BASE_TYPES);
  const types = [
    ...base,
    ...(nest ? (['гніздо'] as const) : []),
    ...(sabotage ? (['диверсія'] as const) : []),
    ...(courier ? (["кур'єр"] as const) : []),
    ...(shard ? (['уламок'] as const) : []),
    ...(relay ? (['ретранслятор'] as const) : []),
    ...(cordon ? (['заслін'] as const) : []),
  ];
  const first = rollOne(rng, open, types);
  if (first.type === 'ретранслятор') return first; // ADR-0333, EARS 17: лише одиночним (кидки пари — останні, інших не зсунуть)
  const rest = open.filter((id) => id !== first.region);
  if (!pair || rest.length === 0 || rng() >= PAIR_CHANCE) return first;
  return { ...first, second: rollOne(rng, rest, base) };
}

function rollOne(rng: () => number, open: RegionId[], types: readonly IncidentType[]): IncidentRoll {
  const region = open[Math.floor(rng() * open.length)];
  const cells = regionCells(region);
  const pos = cells[Math.floor(rng() * cells.length)];
  const type = types[Math.floor(rng() * types.length)];
  return { type, region, pos: { ...pos } };
}

// Тік інцидентів (викликає campaignTick до довіри): спершу минуле вікно — 'incident_missed',
// далі поява за кожну нову добу (межа доби — geoDay зріс). Активних уже два — доба минає без появи.
// Без сіду (seed undefined) доби минають без появи — поява вмикається викликом із сідом партії.
// п29.5: threat — загроза кампанії («Гніздо» — з NEST_THREAT); без поля — 0.
// п33.4: sabotageOn — «Диверсія» в грі (типово SABOTAGE_IN_PLAY; тести вмикають явно).
// п51.2: courierOn — «Кур'єр Розриву» в грі (типово COURIER_IN_PLAY; тести вмикають явно).
// п63.2: shardOn — «Уламок Розриву» в грі (типово SHARD_IN_PLAY; тести вмикають явно).
// п70.2: relayOn — «Ретранслятор» у грі (типово RELAY_IN_PLAY; тести вмикають явно).
// п84.2: cordonOn — «Заслін» у грі (типово CORDON_IN_PLAY; тести вмикають явно).
export function incidentsTick(
  state: IncidentsState,
  log: GeoEvent[],
  regions: Regions,
  seed: number | undefined,
  minute: number,
  day: number,
  threat = 0,
  sabotageOn = SABOTAGE_IN_PLAY,
  courierOn = COURIER_IN_PLAY,
  shardOn = SHARD_IN_PLAY,
  relayOn = RELAY_IN_PLAY,
  cordonOn: boolean = CORDON_IN_PLAY
): void {
  for (const inc of [...state.list]) {
    if (minute < inc.expiresAt) continue;
    state.list = state.list.filter((i) => i !== inc);
    log.push({ type: 'incident_missed', incidentId: inc.id, region: inc.region, minute });
  }
  while (state.day < day) {
    state.day += 1;
    if (seed === undefined || state.list.length >= INCIDENT_MAX_ACTIVE) continue;
    const roll = rollIncident(
      seed,
      state.day,
      regions,
      nestAllowed(state, threat, state.day),
      state.list.length === 0,
      sabotageAllowed(threat, sabotageOn),
      courierAllowed(threat, courierOn),
      shardAllowed(threat, shardOn),
      relayAllowed(threat, relayOn),
      cordonAllowed(threat, cordonOn)
    );
    if (roll === null) continue;
    if (roll.type === 'гніздо') state.nestDay = state.day;
    const { second, ...first } = roll;
    const made = [first, ...(second ? [second] : [])].map((r): Incident => ({
      id: 'incident' + state.nextId++,
      ...r,
      spawnedAt: minute,
      expiresAt: minute + INCIDENT_WINDOW_MINUTES,
    }));
    if (made.length === 2) {
      made[0].pair = made[1].id;
      made[1].pair = made[0].id;
    }
    for (const inc of made) {
      state.list.push(inc);
      log.push({
        type: 'incident_spawned',
        incidentId: inc.id,
        incident: inc.type,
        region: inc.region,
        pos: { ...inc.pos },
        minute,
        ...(inc.pair !== undefined ? { pair: inc.pair } : {}),
      });
    }
  }
}

// п30.4 (ADR-0249): старт місії інциденту — парний інцидент закривається як пропущений ('incident_missed' з paired:
// довіра там −15, з покровителем в іншому районі — ×1,5); сам інцидент лишається в переліку до completeIncident.
// Повертає id закритого або null. Викликати після створення місії (createIncidentMission бере інцидент з переліку).
export function startIncident(state: IncidentsState, log: GeoEvent[], incidentId: string, minute: number): string | null {
  const inc = state.list.find((i) => i.id === incidentId);
  if (!inc) throw new Error('Невідомий інцидент: ' + incidentId);
  if (inc.pair === undefined) return null;
  const partner = state.list.find((i) => i.id === inc.pair);
  delete inc.pair;
  if (!partner) return null;
  state.list = state.list.filter((i) => i !== partner);
  log.push({ type: 'incident_missed', incidentId: partner.id, region: partner.region, paired: true, minute });
  return partner.id;
}

export type IncidentOutcome = 'перемога' | 'поразка' | 'евакуйовано';

// Результат місії інциденту (викликати один раз після бою): інцидент зникає за будь-якого результату.
// п30.4 (ADR-0249): reward — нагорода, обрана на старті; у події перемоги — для довіри (trustDelta) і журналу.
// Перемога — 'incident_won' (довіра +10; премію нараховує creditIncidentBonus, economy.ts);
// поразка — 'incident_lost' (−15); евакуація загону — як пропущений: 'incident_missed' з
// evacuated (−15, ADR-0192 п. 12, рішення п23.4 — ADR-0195).
export function completeIncident(
  state: IncidentsState,
  log: GeoEvent[],
  incidentId: string,
  outcome: IncidentOutcome,
  minute: number,
  reward?: IncidentReward
): void {
  const inc = state.list.find((i) => i.id === incidentId);
  if (!inc) throw new Error('Невідомий інцидент: ' + incidentId);
  state.list = state.list.filter((i) => i !== inc);
  if (outcome === 'перемога') log.push({ type: 'incident_won', incidentId, region: inc.region, minute, ...(reward ? { reward } : {}) });
  else if (outcome === 'поразка') log.push({ type: 'incident_lost', incidentId, region: inc.region, minute });
  else log.push({ type: 'incident_missed', incidentId, region: inc.region, evacuated: true, minute });
}
