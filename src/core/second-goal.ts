// src/core/second-goal.ts
// п27.4 (ADR-0223; ADR-0220 п. 13, EARS 5–6): друга мета кампанії після перемоги над Брамою.
// «Грати далі» (застосунок) чи бот партії кличе enterSecondGoal: статус знову «триває», campaignTick веде
// інциденти, довіру, дотацію й загрозу з цієї миті (курсори — на кінець журналу: події, прожиті з
// замороженою кампанією, не рахуються заднім числом); рахунок першої перемоги (score, victoryDay) лишається.
// Мета — закрити Розрив у районах: печать — бій «Якоря» на мапі району (createSealMission, mission.ts) без
// вікна часу, програна — повтор через добу і +10 загрози; після потрібних печатей — фінал «Серце Розриву»
// (createHeartMission, assault.ts), його перемога — другий рядок рахунку (second.score) і знову «перемога».
// ADR-0002: чисте ядро; ADR-0003: RNG не викликається — сід бою — FNV-1a рядка (textSeed).

import { campaignScore, sealsDone, type CampaignState, type SecondGoalState } from './campaign';

export { sealsDone };
import { geoDay } from './geo';
import { REGION_IDS, type RegionId } from './regions';
import type { Party } from './save';

export const SEAL_RETRY_MINUTES = 1440; // повтор печаті й «Серця» через добу — як Брама (GATE_RETRY_MINUTES)
export const SEAL_RETURN_TRUST = 25; // довіра району, що вийшов, після закритої печаті (рішення власника «Печать повертає район»)

/** Після Брами можна перейти в другу мету: перемога і другої мети ще не було. */
export function canEnterSecondGoal(c: CampaignState): boolean {
  return c.status === 'перемога' && c.second === undefined;
}

/** Перехід у другу мету («Грати далі» після Брами). Повторний виклик чи інший статус — throw. */
export function enterSecondGoal(party: Party): void {
  const c = party.campaign;
  if (!canEnterSecondGoal(c)) throw new Error('Друга мета — лише після перемоги над Брамою');
  const log = party.geo.log;
  c.status = 'триває';
  c.second = { sealed: [], victoryDay: null, score: null };
  // інциденти — з поточної доби, без старих вікон (як migratedIncidents)
  c.incidents.list = [];
  c.incidents.day = geoDay(party.geo);
  log.push({ type: 'second_goal', threat: c.threat, minute: party.geo.minute });
  c.threatCursor = log.length;
  c.trustCursor = log.length;
}

/** Печать району доступна: друга мета триває, печать потрібна й не закрита, минула пауза після поразки. */
export function sealOpen(party: Pick<Party, 'campaign' | 'geo'>, region: RegionId): boolean {
  const c = party.campaign;
  const s = c.second;
  if (c.status !== 'триває' || !s || s.sealed.includes(region)) return false;
  return party.geo.minute >= (s.sealReadyAt?.[region] ?? 0);
}

/** Наслідки печаті: перемога — 'rift_sealed' (і район, що вийшов, повертається з довірою SEAL_RETURN_TRUST);
 *  поразка чи евакуація — 'seal_lost' (+10 загрози) і повтор через добу. */
export function completeSeal(party: Party, region: RegionId, outcome: 'перемога' | 'поразка' | 'евакуйовано'): void {
  if (!sealOpen(party, region)) throw new Error('Печать району зараз недоступна: ' + region);
  const s = party.campaign.second as NonNullable<CampaignState['second']>;
  const minute = party.geo.minute;
  if (outcome !== 'перемога') {
    s.sealReadyAt = { ...s.sealReadyAt, [region]: minute + SEAL_RETRY_MINUTES };
    party.geo.log.push({ type: 'seal_lost', region, minute });
    return;
  }
  s.sealed.push(region);
  // Т.294: повтор після програної печаті знято — інакше сейв неузгоджений (validSecond до Т.294 відмовляв у завантаженні)
  if (s.sealReadyAt?.[region] !== undefined) {
    const rest = { ...s.sealReadyAt };
    delete rest[region];
    if (Object.keys(rest).length > 0) s.sealReadyAt = rest;
    else delete s.sealReadyAt;
  }
  party.geo.log.push({ type: 'rift_sealed', region, minute });
  const r = party.campaign.regions[region];
  if (r.out) {
    r.out = false;
    r.trust = SEAL_RETURN_TRUST;
    party.geo.log.push({ type: 'region_trust', region, delta: SEAL_RETURN_TRUST, trust: SEAL_RETURN_TRUST, reason: 'rift_sealed', minute });
  }
}

/** «Серце» доступне: відкрите і минула пауза після поразки. */
export function heartOpen(party: Pick<Party, 'campaign' | 'geo'>): boolean {
  const c = party.campaign;
  const at = c.second?.heartReadyAt;
  return c.status === 'триває' && at !== undefined && party.geo.minute >= at;
}

/** Наслідки «Серця»: перемога — знову «перемога», другий рядок рахунку і 'campaign_victory2';
 *  поразка чи евакуація — 'heart_lost' (+10 загрози) і повтор через добу. */
export function completeHeart(party: Party, outcome: 'перемога' | 'поразка' | 'евакуйовано'): void {
  if (!heartOpen(party)) throw new Error('«Серце Розриву» зараз недоступне');
  const c = party.campaign;
  const s = c.second as NonNullable<CampaignState['second']>;
  const minute = party.geo.minute;
  if (outcome !== 'перемога') {
    s.heartReadyAt = minute + SEAL_RETRY_MINUTES;
    party.geo.log.push({ type: 'heart_lost', minute });
    return;
  }
  const score = campaignScore(party.geo, party.roster, party.econ);
  c.status = 'перемога';
  s.score = score;
  s.victoryDay = geoDay(party.geo);
  party.geo.log.push({ type: 'campaign_victory2', day: s.victoryDay, score: score.total, minute });
}

// Сейв v8 (п27.4): копія полів явно — зайві ключі не переживають save → load → save (як copyIncidents).
// Т.294: повтор закритої печаті (сейви до виправлення completeSeal) — не копіюється; порожній перелік — без поля.
export function copySecond(s: SecondGoalState): SecondGoalState {
  const due = REGION_IDS.filter((id) => s.sealReadyAt?.[id] !== undefined && !s.sealed.includes(id));
  const ready = due.length > 0 ? Object.fromEntries(due.map((id) => [id, s.sealReadyAt?.[id]])) : undefined;
  return {
    sealed: s.sealed.slice(),
    ...(ready !== undefined ? { sealReadyAt: ready as Partial<Record<RegionId, number>> } : {}),
    ...(s.heartReadyAt !== undefined ? { heartReadyAt: s.heartReadyAt } : {}),
    victoryDay: s.victoryDay,
    score: s.score ? { ...s.score } : null,
  };
}

const minuteOk = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 0;

const SCORE_KEYS = ['probesShotDown', 'missionsWon', 'veteransAlive', 'moneyLeft', 'total'] as const;
// Рахунок «Серця»: усі п'ять полів — скінченні числа (екран перемоги не покаже NaN).
function validScore(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return SCORE_KEYS.every((k) => typeof o[k] === 'number' && Number.isFinite(o[k]));
}

// Сейв v8 (п27.4): стан другої мети — райони без повторів, хвилини — цілі ≥ 0; перемога над «Серцем» (доба і
// рахунок) — разом і лише за статусу «перемога», а статус «перемога» в другій меті — лише з нею.
export function validSecond(v: unknown, status: CampaignState['status']): boolean {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as Record<string, unknown>;
  const sealed = s.sealed;
  if (!Array.isArray(sealed) || new Set(sealed).size !== sealed.length || !sealed.every((id) => REGION_IDS.includes(id as RegionId)))
    return false;
  const ready = s.sealReadyAt;
  if (ready !== undefined) {
    if (typeof ready !== 'object' || ready === null || Array.isArray(ready)) return false;
    for (const [k, m] of Object.entries(ready)) if (!REGION_IDS.includes(k as RegionId) || !minuteOk(m)) return false;
  }
  // аудит PR #592: «Серце» — лише після всіх чотирьох печаток. Т.294: повтор закритої печаті — залишок сейвів до
  // виправлення completeSeal (програна, потім закрита печать) — не відмова: copySecond його відкидає.
  if (s.heartReadyAt !== undefined && (!minuteOk(s.heartReadyAt) || sealed.length !== REGION_IDS.length)) return false;
  const day = s.victoryDay;
  const score = s.score;
  if (day !== null && (!Number.isInteger(day) || (day as number) < 1)) return false;
  if (score !== null && !validScore(score)) return false;
  const won = day !== null && score !== null;
  if ((day === null) !== (score === null)) return false;
  if (won && s.heartReadyAt === undefined) return false; // перемога над «Серцем» — лише відкритим
  return won === (status === 'перемога');
}
