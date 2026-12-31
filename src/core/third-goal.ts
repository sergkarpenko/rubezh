// src/core/third-goal.ts
// п30.7 (ADR-0252; ADR-0246 п. 17, EARS 7–8, 10): третя мета «По той бік» після перемоги над «Серцем Розриву».
// «Грати далі» (застосунок) кличе enterThirdGoal: хвіст подій до перемоги над «Серцем» дораховується (рішення власника
// «Дораховувати», як settleFirstGoal на вході в другу мету), статус знову «триває», місто живе далі — загроза, довіра,
// дотація й інциденти з цієї миті (курсори — на кінець журналу, ADR-0223); рахунки першої й другої перемог лишаються.
// Мета — SORTIES вилазок по черзі на мапі «того боку» (createSortieMission, beyond.ts): без евакуації, ліміт ходів
// SORTIE_TURN_LIMIT — за кожен хід загону понад нього (не більше SORTIE_OVER_CAP, п32.2) загроза +1 по завершенні бою (і виграного); програна вилазка —
// повтор через добу і +10 загрози, як печать (рішення власника «Як в ADR»).
// п30.8 (ADR-0253; ADR-0246 п. 18, EARS 9): після вилазок — фінал «джерело Голосу» (createFinaleMission, beyond.ts):
// Аватар Голосу і FINALE_ESCORT супровідників, без евакуації, той самий ліміт ходів; поразка — +20 загрози (як «Серце»)
// і повтор через добу; перемога — статус «перемога», третій рядок рахунку (third.score) і 'campaign_victory3'.
// Після третьої перемоги — кінець кампанії (рішення власника «Кінець кампанії»): нової мети немає.
// п33.3 (ADR-0265 п. 4): після третьої перемоги замість «Грати далі» — «Тримати місто» (enterHoldCity): хвіст подій до
// третьої перемоги дораховується, статус знову «триває», загроза, інциденти й місії тривають; доба входу — third.holdDay,
// від неї — надбавка ворогів (holdEnemies, campaign.ts) і рядок «Протримались N діб». Кінець — як поразка в кампанії.
// ADR-0002: чисте ядро; ADR-0003: RNG не викликається.

import { itemAt } from './lookup';
import { DEFAULT_PRESET, campaignScore, type CampaignState, type DifficultyPreset, type ThirdGoalState } from './campaign';
import type { GameState } from './combat';
import { geoDay } from './geo';
import { LATE_VICTORIES, SEAL_RETRY_MINUTES, settleTail, validScore } from './second-goal';
import type { Party } from './save';

export const SORTIES = 3;
export const SORTIE_ENEMIES: readonly number[] = [5, 6, 7]; // ворогів k-ї вилазки (+ надбавка за п'ятого бійця)
export const SORTIE_TURN_LIMIT = 12;
// п32.2 (ADR-0263, рішення власника, правило 1 «Б»): ходів понад ліміт рахується не більше SORTIE_OVER_CAP за бій —
// загроза за затягнуту вилазку (і програний фінал) не більша за +10; події старих сейвів зберігають записаний over
export const SORTIE_OVER_CAP = 10;
export const SORTIE_RETRY_MINUTES = SEAL_RETRY_MINUTES; // повтор програної вилазки через добу
// п30.8: супровідників Аватара (+ надбавка за п'ятого бійця); п30.10 (ADR-0255; рішення власника «Супровід 5»): 7 → 5
// п37.5 (Т.382; рішення власника «Пакет · схвалюю»): супровід за пресетом — FINALE_ESCORT_BY_PRESET 5 / 6 / 7; «норма» — 6.
// п73.5 (Т.696, ADR-0343): 5 / 7 / 8 — баланс після «Рунника» у загоні бота; «норма» — 7.
// п87.2 (Т.824, ADR-0375; рішення власника «+2 і +2»): 5 / 9 / 10 — разом із супроводом «Серця»; «норма» — 9.
// п88.2 (Т.829, ADR-0376; рішення власника «Супровід +1 і +1»): 5 / 10 / 11 — разом із супроводом «Серця»; «норма» — 10.
export const FINALE_ESCORT = 10;
// Т.493 (ADR-0292; «Пакет · схвалюю»): «складний» 7 → 6 — третя мета на «складному» 65,9 → 75,0 %.
// п70.5 (Т.670, ADR-0334): «складний» 6 → 7 — з «Ткачем» у вилазках і фіналі 83,1 → 75,2 % (сіди 1–400; ціль 70 ± 5).
export const FINALE_ESCORT_BY_PRESET: Readonly<Record<DifficultyPreset, number>> = { легкий: 5, норма: FINALE_ESCORT, складний: 11 };
/** Супровідників Аватара за пресетом партії (без надбавки за п'ятого й щабля НГ+). */
export function finaleEscort(preset: DifficultyPreset = DEFAULT_PRESET): number {
  return FINALE_ESCORT_BY_PRESET[preset];
}

/** Після «Серця» можна перейти в третю мету: друга перемога є, третьої мети ще не було. */
export function canEnterThirdGoal(c: CampaignState): boolean {
  return c.status === 'перемога' && c.second?.score != null && c.third === undefined;
}

/** Перехід у третю мету («Грати далі» після «Серця»). Повторний виклик чи інший стан — throw. */
export function enterThirdGoal(party: Party): void {
  const c = party.campaign;
  if (!canEnterThirdGoal(c)) throw new Error('Третя мета — лише після перемоги над «Серцем Розриву»');
  const log = party.geo.log;
  settleTail(party, 'campaign_victory2');
  c.status = 'триває';
  c.third = { sorties: 0 };
  // інциденти — з поточної доби, без старих вікон (як enterSecondGoal)
  c.incidents.list = [];
  c.incidents.day = geoDay(party.geo);
  log.push({ type: 'third_goal', threat: c.threat, minute: party.geo.minute });
  c.threatCursor = log.length;
  c.trustCursor = log.length;
}

/** Усі вилазки виграно. */
export function sortiesDone(c: Pick<CampaignState, 'third'>): boolean {
  return (c.third?.sorties ?? 0) >= SORTIES;
}

/** Наступна вилазка доступна: третя мета триває, не всі вилазки виграно, минула пауза після поразки. */
export function sortieOpen(party: Pick<Party, 'campaign' | 'geo'>): boolean {
  const c = party.campaign;
  const t = c.third;
  if (c.status !== 'триває' || !t || t.sorties >= SORTIES) return false;
  return party.geo.minute >= (t.sortieReadyAt ?? 0);
}

/** Ходів понад ліміт вилазки (turns — номер ходу загону в мить кінця бою, sortieTurns), не більше SORTIE_OVER_CAP. */
export function sortieOver(turns: number): number {
  return Math.min(SORTIE_OVER_CAP, Math.max(0, turns - SORTIE_TURN_LIMIT));
}

/** п30.8: фінал «джерело Голосу» доступний — усі вилазки виграно, третьої перемоги ще немає, минула пауза після поразки. */
export function finaleOpen(party: Pick<Party, 'campaign' | 'geo'>): boolean {
  const c = party.campaign;
  const t = c.third;
  if (c.status !== 'триває' || !t || t.sorties < SORTIES || t.score !== undefined) return false;
  return party.geo.minute >= (t.finaleReadyAt ?? 0);
}

/** Номер ходу загону, на якому скінчився бій (і «Ходів» картки результату — п32.2, ADR-0263, правило 3). Аудит PR #628: хід ворогів завершується endTurn і тоді, коли загін уже
 *  загинув (чи останнього ворога вбив дозор), — GameState.turn уже наступний; ознака — остання подія 'turn' журналу бою
 *  (початок ходу загону) без дій після неї ('jammed' — частина того самого початку ходу). */
export function sortieTurns(state: Pick<GameState, 'turn' | 'log'>): number {
  let i = state.log.length - 1;
  while (i >= 0 && state.log[i].type === 'jammed') i--;
  const e = itemAt(state.log, i); // п53.3: i = −1, коли журнал порожній або весь із «jammed»
  return e !== undefined && e.type === 'turn' && e.side === 'player' && state.turn > 1 ? state.turn - 1 : state.turn;
}

/** Наслідки вилазки: перемога — 'sortie_won' (лічильник +1); поразка — 'sortie_lost' (+10 загрози) і повтор через добу.
 *  Обидві події несуть ходи понад ліміт (не більше SORTIE_OVER_CAP; загроза +1 за кожен — threatDelta). Евакуації «по той бік» немає: про всяк
 *  випадок 'евакуйовано' — як поразка. */
export function completeSortie(party: Party, outcome: 'перемога' | 'поразка' | 'евакуйовано', turns: number): void {
  if (!sortieOpen(party)) throw new Error('Вилазка «по той бік» зараз недоступна');
  const t = party.campaign.third as ThirdGoalState;
  const minute = party.geo.minute;
  const n = t.sorties + 1;
  const over = sortieOver(turns);
  if (outcome !== 'перемога') {
    t.sortieReadyAt = minute + SORTIE_RETRY_MINUTES;
    party.geo.log.push({ type: 'sortie_lost', n, over, minute });
    return;
  }
  t.sorties = n;
  delete t.sortieReadyAt;
  party.geo.log.push({ type: 'sortie_won', n, over, minute });
}

/** п30.8: наслідки фіналу. Перемога — «перемога», третій рядок рахунку, 'campaign_victory3' (кінець кампанії);
 *  поразка (і про всяк випадок евакуація) — 'finale_lost' (+20 загрози і ходи понад ліміт) і повтор через добу. */
export function completeFinale(party: Party, outcome: 'перемога' | 'поразка' | 'евакуйовано', turns: number): void {
  if (!finaleOpen(party)) throw new Error('Фінал «джерело Голосу» зараз недоступний');
  const c = party.campaign;
  const t = c.third as ThirdGoalState;
  const minute = party.geo.minute;
  if (outcome !== 'перемога') {
    t.finaleReadyAt = minute + SORTIE_RETRY_MINUTES;
    party.geo.log.push({ type: 'finale_lost', over: sortieOver(turns), minute });
    return;
  }
  const score = campaignScore(party.geo, party.roster, party.econ);
  c.status = 'перемога';
  delete t.finaleReadyAt;
  t.score = score;
  t.victoryDay = geoDay(party.geo);
  party.geo.log.push({ type: 'campaign_victory3', day: t.victoryDay, score: score.total, minute });
}

/** п33.3 (ADR-0265 п. 4): «Тримати місто» відкрите — кампанію виграно третьою перемогою (як «Нова гра+»). */
export function canHoldCity(c: Pick<CampaignState, 'status' | 'third'>): boolean {
  return c.status === 'перемога' && c.third?.victoryDay !== undefined && c.third.holdDay === undefined;
}

/** п33.3: вхід у «Тримати місто». Не після третьої перемоги — throw. */
export function enterHoldCity(party: Party): void {
  const c = party.campaign;
  if (!canHoldCity(c)) throw new Error('«Тримати місто» — лише після третьої перемоги');
  const t = c.third as ThirdGoalState;
  const log = party.geo.log;
  settleTail(party, LATE_VICTORIES); // п36.6, п40.2: після «Зради» чи облоги — до останньої перемоги
  c.status = 'триває';
  t.holdDay = geoDay(party.geo);
  // інциденти — з поточної доби, без старих вікон (як enterThirdGoal)
  c.incidents.list = [];
  c.incidents.day = t.holdDay;
  c.threatCursor = log.length;
  c.trustCursor = log.length;
}

// Сейв v8 (п30.7): копія полів явно — зайві ключі не переживають save → load → save (як copySecond).
export function copyThird(t: ThirdGoalState): ThirdGoalState {
  return {
    sorties: t.sorties,
    ...(t.sortieReadyAt !== undefined ? { sortieReadyAt: t.sortieReadyAt } : {}),
    ...(t.finaleReadyAt !== undefined ? { finaleReadyAt: t.finaleReadyAt } : {}), // п30.8
    ...(t.victoryDay !== undefined ? { victoryDay: t.victoryDay } : {}),
    ...(t.score !== undefined ? { score: { ...t.score } } : {}),
    ...(t.holdDay !== undefined ? { holdDay: t.holdDay } : {}), // п33.3
  };
}

// Сейв v8 (п30.7): третя мета — лише після перемоги над «Серцем» (second.score), вилазок 0..SORTIES (ціле), повтор —
// ціла хвилина ≥ 0 і лише поки не всі вилазки виграно. п30.8 (ADR-0253): повтор фіналу — ціла хвилина ≥ 0 лише після
// всіх вилазок і до третьої перемоги; доба (ціла, не раніша за добу «Серця») і рахунок третьої перемоги — разом, лише після всіх вилазок і
// лише за статусу «перемога», а статус «перемога» в третій меті — лише з ними.
export function validThird(
  v: unknown,
  c: { status: unknown; second?: unknown; defeatDay?: unknown; betrayal?: unknown; siege?: unknown }
): boolean {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const s = c.second as { score?: unknown; victoryDay?: unknown } | null | undefined;
  if (s === undefined || s === null || s.score === null || s.score === undefined) return false;
  const t = v as Record<string, unknown>;
  const n = t.sorties;
  if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > SORTIES) return false;
  const all = n === SORTIES;
  const minute = (m: unknown): boolean => Number.isInteger(m) && (m as number) >= 0;
  if (t.sortieReadyAt !== undefined && (!minute(t.sortieReadyAt) || all)) return false;
  const won = t.victoryDay !== undefined || t.score !== undefined;
  // аудит PR #629: третя перемога — не раніше за другу
  const day2 = typeof s.victoryDay === 'number' ? s.victoryDay : 1;
  if (won && (!Number.isInteger(t.victoryDay) || (t.victoryDay as number) < day2 || !validScore(t.score) || !all)) return false;
  if (t.finaleReadyAt !== undefined && (!minute(t.finaleReadyAt) || !all || won)) return false;
  // п33.3 (ADR-0265 п. 4): «Тримати місто» — лише після третьої перемоги, доба входу (ціла) не раніша за її добу;
  // статус тоді — «триває» чи «поразка», не «перемога»
  // (аудит п33.3: доба поразки — не раніша за добу входу)
  if (t.holdDay !== undefined)
    return (
      won &&
      Number.isInteger(t.holdDay) &&
      (t.holdDay as number) >= (t.victoryDay as number) &&
      c.status !== 'перемога' &&
      !(typeof c.defeatDay === 'number' && c.defeatDay < (t.holdDay as number))
    );
  // п36.6 (ADR-0270): у «Зраді в місті» третю перемогу вже здобуто за будь-якого статусу — статус звіряє validBetrayal;
  // п40.2 (ADR-0277): в «Облозі міста» — так само, статус звіряє validSiege
  return c.betrayal !== undefined || c.siege !== undefined ? won : won === (c.status === 'перемога');
}
