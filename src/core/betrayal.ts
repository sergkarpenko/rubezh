// src/core/betrayal.ts
// п36.6 (ADR-0270; рішення власника «Як радиш, схвалюю»): ядро «Зради в місті» — режим після третьої перемоги.
// Вхід (enterBetrayal) — як «Тримати місто»: хвіст подій до третьої перемоги дораховується, статус знову «триває»,
// інциденти — з поточної доби. Зрадник — один із чотирьох голів районів, таємно за сідом партії й добою входу.
// «Обряд» — щодоби в одному з районів, вікно 12 годин (як інцидент); виграний дає слід (одного невинного знято з підозри),
// програний чи пропущений — +5 загрози. Поки зрадника не викрито, кожні 2 доби ритуал — +5 загрози. Після сліду —
// звинувачення: влучне — викрито; хибне — довіра його району −20, загроза +10, його знято з підозри. Три сліди чи один
// підозрюваний — викрито і так. Тоді фінал «Зірвати ритуал» у районі зрадника: перемога — четвертий рядок рахунку
// («Зраду викрито»), поразка — +20 загрози (на «складному» — +10, Т.677), повтор через добу. Числа —
// кандидати (ADR-0270 п. 10), підбирає п36.9.
// Місії «Обряду» й фіналу, «Культист», картки й тексти — п36.7; тут — стан, правила й події журналу.
// ADR-0002: чисте ядро; ADR-0003: кидки — власний генератор від сіду партії (як incidentSeed), geo.rng не витягається.

import { campaignScore, type CampaignScore, type CampaignState, type DifficultyPreset } from './campaign';
import { mulberry32, type Vec2 } from './combat';
import { geoDay, type GeoEvent } from './geo';
import { INCIDENT_WINDOW_MINUTES, fnv, regionCells } from './incidents';
import { REGION_IDS, REGION_OF, type RegionId, type Regions } from './regions';
import { LATE_VICTORIES, settleTail, validScore } from './second-goal';
import type { Party } from './save';

export const RITE_THREAT = 5; // програний чи пропущений «Обряд»
const RITUAL_DAYS = 2; // ритуал — кожні 2 доби від входу, поки зрадника не викрито
export const RITUAL_THREAT = 5;
export const ACCUSE_TRUST = -20; // хибне звинувачення — довіра району звинуваченого
export const ACCUSE_THREAT = 10;
export const BETRAYAL_CLUES = 3; // після трьох слідів зрадник відомий і так
export const RITUAL_CIRCLES = 3; // фінал: три ритуальні кола (місія — п36.7)
// п36.9 (ADR-0272; рішення власника): на «складному» фінал коротший — до «Зради» там доходять лише сильні партії, і з
// 10 ходами бот вигравав 97,5 % замість цілі ≈ 70 % (ADR-0270 п. 10); 5 ходів — 72,5 % (docs/reports/p36.9-balance.md).
// п37.5 (Т.382; рішення власника «Пакет · схвалюю»): після сильнішого бота Фази 37 «норма» — теж 5 ходів (бот вигравав
// 97,6 %; з 5 ходами й +1 культистом — 80,3 %, docs/reports/p37.5-balance.md); 10 — лише «легкий».
// Т.493 (ADR-0292; «Пакет · схвалюю»): бот руйнує кола й під вогнем (`ritualRush`) — 5 → 4 ходи (норма 87,7 %).
export const BETRAYAL_FINALE_TURNS = 4; // фінал: ходів загону, щоб зруйнувати кола («норма» і «складний»)
export const BETRAYAL_FINALE_TURNS_EASY = 10;

/** Ходів загону на фінал «Зірвати ритуал» за пресетом партії. */
export function betrayalFinaleTurns(preset: DifficultyPreset): number {
  return preset === 'легкий' ? BETRAYAL_FINALE_TURNS_EASY : BETRAYAL_FINALE_TURNS;
}
export const BETRAYAL_FINALE_LOST = 20; // програний фінал: загроза («легкий» і «норма»; подія без поля threat)
// Т.677 (п71.4, ADR-0335 п. 9; рішення власника «Як радиш · фаза»): «складний» — +10: бот викривав «Зраду» в 62,0 %
// партій за допуску 65–75, з +10 — 72,9 % (сіди 1–400).
// п73.5 (Т.696, ADR-0343): «складний» +10 → +15 — бот із «Рунником» викривав «Зраду» в 80,9 % партій, тепер 68,9 %.
export const BETRAYAL_FINALE_LOST_BY_PRESET: Readonly<Record<DifficultyPreset, number>> = {
  легкий: BETRAYAL_FINALE_LOST,
  норма: BETRAYAL_FINALE_LOST,
  складний: 15,
};

/** Загроза за програний фінал «Зірвати ритуал» за пресетом партії (до множника «Нової гри+»). */
export function betrayalFinaleLost(preset?: DifficultyPreset): number {
  return preset === undefined ? BETRAYAL_FINALE_LOST : BETRAYAL_FINALE_LOST_BY_PRESET[preset];
}
export const BETRAYAL_RETRY_MINUTES = 1440; // повтор фіналу через добу (як SEAL_RETRY_MINUTES)

export interface Rite {
  region: RegionId;
  pos: Vec2; // клітинка геосцени в районі
  spawnedAt: number;
  expiresAt: number; // spawnedAt + INCIDENT_WINDOW_MINUTES
}

export interface BetrayalState {
  traitor: RegionId; // таємно: голова цього району веде культ
  suspects: RegionId[]; // підозрювані в порядку REGION_IDS; один — зрадника викрито
  clues: number; // слідів (виграних «Обрядів»), 0..BETRAYAL_CLUES
  day: number; // доба входу
  ritualDay: number; // доба останнього ритуалу (спершу — доба входу)
  riteDay: number; // остання доба, для якої «Обряд» уже розіграно
  rite?: Rite; // активний «Обряд»
  accuse?: true; // після сліду — картка звинувачення чекає вибору
  finaleReadyAt?: number; // зрадника викрито: хвилина, з якої фінал доступний
  victoryDay?: number; // четверта перемога — разом із рахунком
  score?: CampaignScore; // четвертий рядок рахунку «Зраду викрито»
}

export function betrayalSeed(seed: number, day: number, what: 'traitor' | 'rite'): number {
  return fnv(seed + ':betrayal-' + what + ':' + day);
}

/** Зрадника викрито — лишився один підозрюваний. */
export function traitorExposed(b: Pick<BetrayalState, 'suspects'>): boolean {
  return b.suspects.length === 1;
}

/** «Зрада в місті» відкрита: третя перемога є, «Тримати місто» й «Зради» в партії ще не було (і після перемоги в
 *  «Облозі міста» — статус знову «перемога», п40.2). */
export function canEnterBetrayal(c: Pick<CampaignState, 'status' | 'third' | 'betrayal'>): boolean {
  return c.status === 'перемога' && c.third?.victoryDay !== undefined && c.third.holdDay === undefined && c.betrayal === undefined;
}

/** Вхід у «Зраду в місті». Не після третьої перемоги чи вдруге — throw. */
export function enterBetrayal(party: Party): void {
  const c = party.campaign;
  if (!canEnterBetrayal(c)) throw new Error('«Зрада в місті» — лише раз після третьої перемоги');
  const log = party.geo.log;
  settleTail(party, LATE_VICTORIES); // п40.2: після перемоги в облозі — до неї
  const day = geoDay(party.geo);
  const traitor = REGION_IDS[Math.floor(mulberry32(betrayalSeed(party.seed, day, 'traitor'))() * REGION_IDS.length)];
  c.status = 'триває';
  c.betrayal = { traitor, suspects: [...REGION_IDS], clues: 0, day, ritualDay: day, riteDay: day };
  c.incidents.list = []; // інциденти — з поточної доби, без старих вікон (як enterHoldCity)
  c.incidents.day = day;
  log.push({ type: 'betrayal_start', threat: c.threat, minute: party.geo.minute });
  c.threatCursor = log.length;
  c.trustCursor = log.length;
}

// Розіграш «Обряду» доби: район — з тих, що не вийшли (порядок REGION_IDS), далі клітинка; null — усі вийшли.
export function rollRite(seed: number, day: number, regions: Regions): Pick<Rite, 'region' | 'pos'> | null {
  const open = REGION_IDS.filter((id) => !regions[id].out);
  if (open.length === 0) return null;
  const rng = mulberry32(betrayalSeed(seed, day, 'rite'));
  const region = open[Math.floor(rng() * open.length)];
  const cells = regionCells(region);
  return { region, pos: { ...cells[Math.floor(rng() * cells.length)] } };
}

/** Тік «Зради» (campaignTick — до загрози): минуле вікно «Обряду», ритуал кожні RITUAL_DAYS діб, новий «Обряд» на
 *  межі доби. Після викриття ритуалів і «Обрядів» більше немає. Без сіду «Обряди» не з'являються (як інциденти). */
export function betrayalTick(
  b: BetrayalState,
  log: GeoEvent[],
  regions: Regions,
  seed: number | undefined,
  minute: number,
  day: number
): void {
  if (b.rite && minute >= b.rite.expiresAt) {
    log.push({ type: 'rite_missed', region: b.rite.region, minute });
    delete b.rite;
  }
  if (b.score !== undefined || traitorExposed(b)) return;
  while (day >= b.ritualDay + RITUAL_DAYS) {
    b.ritualDay += RITUAL_DAYS;
    log.push({ type: 'betrayal_ritual', minute });
  }
  while (b.riteDay < day) {
    b.riteDay += 1;
    if (seed === undefined || b.rite) continue;
    const roll = rollRite(seed, b.riteDay, regions);
    if (roll === null) continue;
    b.rite = { ...roll, spawnedAt: minute, expiresAt: minute + INCIDENT_WINDOW_MINUTES };
    log.push({ type: 'rite_spawned', region: roll.region, pos: { ...roll.pos }, minute });
  }
}

function betrayalOf(party: Pick<Party, 'campaign'>): BetrayalState {
  const b = party.campaign.betrayal;
  if (party.campaign.status !== 'триває' || b === undefined || b.score !== undefined) throw new Error('«Зрада в місті» зараз не триває');
  return b;
}

// Викрито: лишається зрадник, фінал — одразу; активний «Обряд» більше нічого не дає — знято.
function expose(b: BetrayalState, minute: number): void {
  b.suspects = [b.traitor];
  delete b.accuse;
  delete b.rite;
  b.finaleReadyAt = minute;
}

/** Наслідки «Обряду» (раз після бою). Перемога — слід: знято голову району «Обряду», якщо він невинний, інакше
 *  першого невинного за REGION_IDS; далі — картка звинувачення або викриття. Поразка чи евакуація — +5 загрози. */
export function completeRite(party: Party, outcome: 'перемога' | 'поразка' | 'евакуйовано'): void {
  const b = betrayalOf(party);
  const rite = b.rite;
  if (!rite) throw new Error('«Обряду» зараз немає');
  const minute = party.geo.minute;
  delete b.rite;
  if (outcome !== 'перемога') {
    party.geo.log.push({ type: 'rite_lost', region: rite.region, minute });
    return;
  }
  party.geo.log.push({ type: 'rite_won', region: rite.region, minute });
  if (traitorExposed(b)) return;
  const cleared =
    rite.region !== b.traitor && b.suspects.includes(rite.region) ? rite.region : (b.suspects.find((id) => id !== b.traitor) as RegionId);
  b.clues += 1;
  b.suspects = b.suspects.filter((id) => id !== cleared);
  party.geo.log.push({ type: 'betrayal_clue', region: cleared, minute });
  if (traitorExposed(b) || b.clues >= BETRAYAL_CLUES) expose(b, minute);
  else b.accuse = true;
}

/** Вибір на картці звинувачення: null — «Чекати слідів»; район — звинуватити його голову. Влучно — викрито;
 *  хибно — довіра району −20, загроза +10 (події 'betrayal_accused'), голову знято з підозри. */
export function accuse(party: Pick<Party, 'campaign' | 'geo'>, region: RegionId | null): void {
  const b = betrayalOf(party);
  if (!b.accuse) throw new Error('Звинувачення — лише після сліду');
  if (region !== null && !b.suspects.includes(region)) throw new Error('Не підозрюваний: ' + region);
  delete b.accuse;
  if (region === null) return;
  const minute = party.geo.minute;
  const right = region === b.traitor;
  party.geo.log.push({ type: 'betrayal_accused', region, right, minute });
  if (right) return expose(b, minute);
  b.suspects = b.suspects.filter((id) => id !== region);
  if (traitorExposed(b)) expose(b, minute);
}

/** Фінал «Зірвати ритуал» доступний: зрадника викрито, четвертої перемоги немає, минула пауза після поразки. */
export function betrayalFinaleOpen(party: Pick<Party, 'campaign' | 'geo'>): boolean {
  const c = party.campaign;
  const b = c.betrayal;
  if (c.status !== 'триває' || !b || b.finaleReadyAt === undefined || b.score !== undefined) return false;
  return party.geo.minute >= b.finaleReadyAt;
}

/** Наслідки фіналу. Перемога — «перемога», четвертий рядок рахунку, 'betrayal_victory'; поразка (і евакуація) —
 *  'betrayal_finale_lost' (+20 загрози; «складний» — +15, до п73.5 — +10; число несе подія, тож старі сейви й журнал не міняються)
 *  і повтор через добу. */
export function completeBetrayalFinale(party: Party, outcome: 'перемога' | 'поразка' | 'евакуйовано'): void {
  if (!betrayalFinaleOpen(party)) throw new Error('Фінал «Зірвати ритуал» зараз недоступний');
  const c = party.campaign;
  const b = c.betrayal as BetrayalState;
  const minute = party.geo.minute;
  if (outcome !== 'перемога') {
    b.finaleReadyAt = minute + BETRAYAL_RETRY_MINUTES;
    const threat = betrayalFinaleLost(c.preset);
    party.geo.log.push({ type: 'betrayal_finale_lost', ...(threat !== BETRAYAL_FINALE_LOST ? { threat } : {}), minute });
    return;
  }
  const score = campaignScore(party.geo, party.roster, party.econ);
  c.status = 'перемога';
  delete b.finaleReadyAt;
  b.score = score;
  b.victoryDay = geoDay(party.geo);
  party.geo.log.push({ type: 'betrayal_victory', day: b.victoryDay, score: score.total, minute });
}

// Загроза від подій «Зради» (threatDelta); решта — 0.
export function betrayalThreat(e: GeoEvent): number {
  if (e.type === 'rite_lost' || e.type === 'rite_missed') return RITE_THREAT;
  if (e.type === 'betrayal_ritual') return RITUAL_THREAT;
  if (e.type === 'betrayal_accused') return e.right ? 0 : ACCUSE_THREAT;
  if (e.type === 'betrayal_finale_lost') return e.threat ?? BETRAYAL_FINALE_LOST;
  return 0;
}

// Сейв v8: копія полів явно — зайві ключі не переживають save → load → save (як copyThird).
export function copyBetrayal(b: BetrayalState): BetrayalState {
  return {
    traitor: b.traitor,
    suspects: b.suspects.slice(),
    clues: b.clues,
    day: b.day,
    ritualDay: b.ritualDay,
    riteDay: b.riteDay,
    ...(b.rite
      ? { rite: { region: b.rite.region, pos: { ...b.rite.pos }, spawnedAt: b.rite.spawnedAt, expiresAt: b.rite.expiresAt } }
      : {}),
    ...(b.accuse ? { accuse: true as const } : {}),
    ...(b.finaleReadyAt !== undefined ? { finaleReadyAt: b.finaleReadyAt } : {}),
    ...(b.victoryDay !== undefined ? { victoryDay: b.victoryDay } : {}),
    ...(b.score !== undefined ? { score: { ...b.score } } : {}),
  };
}

const int = (v: unknown, min = 0): boolean => Number.isInteger(v) && (v as number) >= min;

export function validRite(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  const pos = r.pos as Record<string, unknown> | null;
  if (!REGION_IDS.includes(r.region as RegionId) || typeof pos !== 'object' || pos === null || !int(pos.x) || !int(pos.y)) return false;
  return (
    REGION_OF[pos.y as number]?.[pos.x as number] === r.region &&
    int(r.spawnedAt) &&
    r.expiresAt === (r.spawnedAt as number) + INCIDENT_WINDOW_MINUTES
  );
}

// Сейв v8 (п36.6): «Зрада» — лише після третьої перемоги й до «Тримати місто» (вхід раніше); зрадник серед підозрюваних,
// підозрювані — без повторів у порядку REGION_IDS; доби — цілі, не раніші за входу; викрито — лише з фіналом чи
// четвертою перемогою; перемога (доба й рахунок разом) — статус «перемога», хіба що після неї вже «Тримати місто».
// eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
export function validBetrayal(v: unknown, c: { status: unknown; third?: unknown; defeatDay?: unknown; siege?: unknown }): boolean {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const t = c.third as { victoryDay?: unknown; holdDay?: unknown } | null | undefined;
  if (typeof t !== 'object' || t === null || !int(t.victoryDay, 1)) return false;
  const b = v as Record<string, unknown>;
  const s = b.suspects;
  if (!Array.isArray(s) || s.length === 0 || !REGION_IDS.includes(b.traitor as RegionId) || !s.includes(b.traitor)) return false;
  const order = REGION_IDS.filter((id) => s.includes(id));
  if (order.length !== s.length || order.some((id, i) => s[i] !== id)) return false;
  if (!int(b.clues) || (b.clues as number) > BETRAYAL_CLUES || !int(b.day, t.victoryDay as number)) return false;
  const day = b.day as number;
  if (!int(b.ritualDay, day) || ((b.ritualDay as number) - day) % RITUAL_DAYS !== 0 || !int(b.riteDay, day)) return false;
  if (b.rite !== undefined && !validRite(b.rite)) return false;
  const exposed = s.length === 1;
  if (b.rite !== undefined && exposed) return false;
  // аудит п36.6: слід знімає одного невинного, тож слідів не більше, ніж знятих; три сліди — викрито
  if ((b.clues as number) + s.length > REGION_IDS.length || (!exposed && b.clues === BETRAYAL_CLUES)) return false;
  if (b.accuse !== undefined && (b.accuse !== true || exposed)) return false;
  const won = b.victoryDay !== undefined || b.score !== undefined;
  if (won && (!exposed || !int(b.victoryDay, day) || !validScore(b.score) || b.rite !== undefined)) return false;
  if (b.finaleReadyAt !== undefined ? !int(b.finaleReadyAt) || !exposed || won : exposed && !won) return false;
  if (typeof c.defeatDay === 'number' && c.defeatDay < day) return false;
  if (t.holdDay !== undefined) return won && (t.holdDay as number) >= (b.victoryDay as number);
  if (c.siege !== undefined) return true; // п40.2 (ADR-0277): статус партії з облогою звіряє validSiege
  return won === (c.status === 'перемога');
}
