// src/core/story.ts
// п27.2 (ADR-0220 п. 2–3, п. 9–10; ADR-0221): ядро сюжетних карток — каталог, тригери, черга, вибір з наслідком.
// Тригери читають стан партії (протоколи, загроза, ростер, статус кампанії) і журнал геосцени власним курсором
// (як threatCursor і trustCursor); кожна картка — один раз за партію (перелік seen); кілька тригерів одним
// тіком — у чергу за порядком каталогу; показ — по одній з голови черги (UI — п27.3).
// Вибір (3–4 картки за партію, рішення власника «Іноді вибір»): кредити — одразу (журнал економіки), загроза
// й довіра району — подією 'story_choice' журналу геосцени, яку рахують threatDelta і trustDelta наступним
// campaignTick (поразка на 100 — тим самим шляхом, що й від інших подій). Тексти карток — п27.3.
// ADR-0002: чисте ядро; ADR-0003: RNG не викликається — траєкторія геосцени незмінна, той самий сід і ті самі
// дії дають ті самі картки й наслідки. Звільнення оперативника гравцем у грі немає (fireSoldier без виклику),
// тож «hired більше за живих» — загибель.

import { itemAt } from './lookup';
import { careerOf } from './squad';
import { rankOf, VETERAN_RANK } from './career';
import { spend } from './economy';
import { PATRON_LOSS_PCT, REGION_IDS, TRUST_BONUS_MIN, bonusActive, patronOf, type RegionId } from './regions';
import { gateKeyDone, gateOpen } from './assault';
import { ASSAULT_THRESHOLDS, THREAT_MAX, threatDelta, type AllyId } from './campaign';
import { DOCTRINE_IDS, DOCTRINE_WINS, botDoctrine, type DoctrineId } from './doctrine';
import { geoDay } from './geo';
import type { Party } from './save';
import { accuse, traitorExposed } from './betrayal';

export type StorySpeaker = 'curator' | 'technomancer' | 'district' | 'rift' | 'soldier' | 'guide'; // п30.9: Провідниця

/** Наслідок варіанта вибору: кредити, довіра району картки, загроза (кандидати ADR-0220 п. 9). */
export interface StoryEffect {
  money?: number;
  trust?: number;
  threat?: number;
  ally?: AllyId | RegionId; // п30.2 (ADR-0247): союзник розвилки — до кінця партії
  doctrine?: DoctrineId; // п30.3 (ADR-0248): доктрина загону — до кінця партії
  patron?: RegionId; // п30.3: район-покровитель — до кінця партії
  deal?: { gain: RegionId; loss: RegionId }; // п30.3: угода голови району — +STORY_TRUST одному, −STORY_TRUST іншому
  // п36.7 (ADR-0270 п. 5): картка сліду «Зради в місті» — null «Чекати слідів», район — звинуватити його голову
  // (наслідки — betrayal.ts `accuse`, подія 'betrayal_accused'; 'story_choice' не пишеться)
  accuse?: RegionId | null;
}

// Числа наслідків (ADR-0220 п. 9, кандидати; рішення власника на п27.2 — ADR-0221).
export const STORY_MONEY = 100;
export const STORY_TRUST = 10;
export const STORY_THREAT = 3;

/** «Дар»: одне з двох — кредити або менше загрози. */
const GIFT: readonly [StoryEffect, StoryEffect] = [{ money: STORY_MONEY }, { threat: -STORY_THREAT }];
/** «Торг загрозою»: заплатити — загроза нижче, взяти — загроза вище. */
const THREAT_TRADE: readonly [StoryEffect, StoryEffect] = [
  { money: -STORY_MONEY, threat: -STORY_THREAT },
  { money: STORY_MONEY, threat: STORY_THREAT },
];
/** «Торг довірою»: заплатити — довіра району вище, взяти внесок — нижче. */
const TRUST_TRADE: readonly [StoryEffect, StoryEffect] = [
  { money: -STORY_MONEY, trust: STORY_TRUST },
  { money: STORY_MONEY, trust: -STORY_TRUST },
];

// п30.2 (ADR-0247; ADR-0246 п. 11, рішення власника «Три, як в ADR»): розвилки із союзниками.
/** Куратор чи головна техномантка — після «Анатомії Розриву». */
const ALLY_SCIENCE: readonly [StoryEffect, StoryEffect] = [{ ally: 'curator' }, { ally: 'technomancer' }];
/** Угода Голосу Розриву чи клятва загону — на загрозі ALLY_PACT_THREAT. */
const ALLY_PACT: readonly [StoryEffect, StoryEffect] = [{ ally: 'rift' }, { ally: 'squad' }];
export const ALLY_PACT_THREAT = 30; // = ALLY_PACT_FLOOR (campaign.ts): угода приходить там, де вона діє

// п30.3 (ADR-0248; рішення власника «Три, як в ADR», «Три, вибір обов'язковий»): картка доктрини — три варіанти.
const DOCTRINE_CHOICE: readonly StoryEffect[] = DOCTRINE_IDS.map((doctrine) => ({ doctrine }));
// п30.3 (рішення власника «Втрати довіри ×1,5», «2 угоди, покровитель назавжди»): картка покровителя — на PATRON_DAY-й
// добі (варіанти — райони, що не вийшли); дві угоди голів районів — з DEAL_DAYS (кандидати).
export const PATRON_DAY = 8;
export const DEAL_DAYS = [12, 24] as const;

export const STORY_THREATS = [20, 40, 60, 75, 90] as const; // пороги загрози (ADR-0220 п. 10)
export const THREAT_TRADE_THREAT = 40; // поріг загрози, картка якого — з вибором THREAT_TRADE (#764)
export const STORY_KEYS = ['rift-anatomy', 'gate-bearing', 'gate-key'] as const; // ключові протоколи (research.ts)
export const BEYOND_DAY_MIN = 1440; // п30.9: картка «перша доба по той бік» — через добу після входу в третю мету

export interface StoryCard {
  id: string;
  speaker: StorySpeaker;
  region?: RegionId; // картка району — мовець голова району, довіра вибору — цього району
  choice?: readonly StoryEffect[]; // п30.3: варіантів — довільно (було два)
  // група вибору: вибір має лише перша картка групи за партію (інциденти чотирьох районів — одна картка з вибором)
  choiceGroup?: string;
  // п30.2: розвилка голів районів — варіанти (два райони) визначає стан партії в мить тригера (StoryEntry.regions)
  districtAlly?: true;
  // п30.3 (ADR-0248): картка покровителя (варіанти — райони, що не вийшли) і угода голови району (пара районів:
  // перший — мовець і вигода, другий — втрата; варіанти — «прийняти» і «відмовити»)
  patron?: true;
  deal?: true;
  // п36.7 (ADR-0270 п. 5): картка сліду — варіанти «Чекати слідів» і підозрювані (StoryEntry.regions); приходить
  // після кожного сліду, а не раз за партію (як і картка хибного звинувачення — repeat)
  accuse?: true;
  repeat?: true;
}

function districtCards(kind: string, choice?: readonly StoryEffect[], choiceGroup?: string): StoryCard[] {
  return REGION_IDS.map((region) => ({
    id: kind + '-' + region,
    speaker: 'district' as const,
    region,
    ...(choice ? { choice, choiceGroup } : {}),
  }));
}

// Каталог у порядку черги (ADR-0220 п. 10): віхи, пороги загрози, райони, загін.
export const STORY_CARDS: readonly StoryCard[] = [
  { id: 'start', speaker: 'curator' },
  { id: 'first-probe', speaker: 'curator' },
  { id: 'first-win', speaker: 'curator', choice: GIFT },
  { id: 'doctrine', speaker: 'curator', choice: DOCTRINE_CHOICE }, // п30.3: після DOCTRINE_WINS перемог
  { id: 'rift-anatomy', speaker: 'technomancer' },
  { id: 'ally-science', speaker: 'curator', choice: ALLY_SCIENCE }, // п30.2: розвилка — після «Анатомії Розриву»
  { id: 'gate-bearing', speaker: 'technomancer', choice: THREAT_TRADE },
  { id: 'gate-key', speaker: 'technomancer' },
  { id: 'gate-open', speaker: 'rift' },
  { id: 'victory', speaker: 'curator' },
  // п27.4 (ADR-0223): друга мета — вхід, «Серце» відкрите, друга перемога; печаті — картки районів нижче
  { id: 'second-goal', speaker: 'curator' },
  { id: 'doctrine-2', speaker: 'curator' }, // п30.3: другий щабель доктрини — з входом у другу мету
  { id: 'heart-open', speaker: 'rift' },
  { id: 'victory-2', speaker: 'curator' },
  // п30.9 (ADR-0254; рішення власника «8 карток, лише репліки»): третя мета «По той бік» — без вибору й нових правил;
  // репліка входу — за союзником науки, першої вилазки — за доктриною, перемоги — за угодою з Голосом чи клятвою
  { id: 'third-goal', speaker: 'guide' },
  { id: 'beyond-day', speaker: 'guide' }, // перша доба по той бік (BEYOND_DAY_MIN після входу)
  { id: 'sortie-1', speaker: 'guide' },
  { id: 'sortie-2', speaker: 'rift' },
  { id: 'sortie-3', speaker: 'guide' }, // третя вилазка — фінал відкрито
  { id: 'sortie-lost', speaker: 'guide' }, // перша поразка вилазки
  { id: 'finale-lost', speaker: 'rift' }, // перша поразка фіналу
  { id: 'victory-3', speaker: 'guide' },
  // п36.7 (ADR-0270 п. 5–6, 8): «Зрада в місті» — вхід, слід з вибором звинувачення, хибне звинувачення (мовець —
  // звинувачений), викриття й програний фінал (мовець — зрадник), перемога. Голову-мовця визначає стан «Зради».
  { id: 'betrayal', speaker: 'curator' },
  { id: 'betrayal-clue', speaker: 'curator', accuse: true, repeat: true },
  { id: 'accuse-wrong', speaker: 'district', repeat: true },
  { id: 'betrayal-exposed', speaker: 'district' },
  { id: 'betrayal-finale-lost', speaker: 'district' },
  { id: 'victory-4', speaker: 'curator' },
  // п40.3 (ADR-0277 п. 8; рішення власника на картці п40.3): «Облога міста» — вхід, перший штурм бази облоги, «Остання
  // оборона» відкрита й програна (мовець — Голос Розриву), перемога
  { id: 'siege', speaker: 'rift' },
  { id: 'siege-assault', speaker: 'curator' },
  { id: 'last-stand', speaker: 'rift' },
  { id: 'last-stand-lost', speaker: 'rift' },
  { id: 'victory-5', speaker: 'curator' },
  ...STORY_THREATS.map((t) => ({
    id: 'threat-' + t,
    speaker: 'rift' as const,
    ...(t === THREAT_TRADE_THREAT ? { choice: THREAT_TRADE } : {}),
  })),
  { id: 'ally-pact', speaker: 'rift', choice: ALLY_PACT }, // п30.2: розвилка — на загрозі ALLY_PACT_THREAT
  { id: 'ally-district', speaker: 'district', districtAlly: true }, // п30.2: розвилка — район уперше без бонусу
  { id: 'patron', speaker: 'curator', patron: true }, // п30.3: район-покровитель — на PATRON_DAY-й добі
  ...DEAL_DAYS.map((_, i) => ({ id: 'deal-' + (i + 1), speaker: 'district' as const, deal: true as const })), // п30.3
  ...districtCards('incident', TRUST_TRADE, 'incident'),
  ...districtCards('bonus-lost'),
  ...districtCards('bonus-back'),
  ...districtCards('out'),
  ...districtCards('seal'), // п27.4: печать району закрито
  { id: 'first-rank', speaker: 'soldier' },
  { id: 'first-death', speaker: 'soldier' },
  { id: 'first-veteran', speaker: 'soldier' },
];

const CARD_BY_ID: ReadonlyMap<string, StoryCard> = new Map(STORY_CARDS.map((c) => [c.id, c]));

export function storyCard(id: string): StoryCard {
  const c = CARD_BY_ID.get(id);
  if (!c) throw new Error('Невідома сюжетна картка: ' + id);
  return c;
}

/** Картка в черзі: id, боєць картки загону, прапорець вибору (лише перша картка групи має вибір). */
export interface StoryEntry {
  card: string;
  soldier?: string;
  choice?: true;
  // п30.2: варіанти розвилки голів районів (перший — мовець картки); п30.3: райони картки покровителя (1–4) й пара угоди
  regions?: RegionId[];
}

export interface StoryState {
  seen: string[]; // картки, що вже спрацювали (у черзі чи показані) — кожна раз за партію
  queue: StoryEntry[]; // чекають показу; голова — поточна картка
  cursor: number; // скільки подій geo.log уже переглянуто
}

/** Нова партія: картка старту — одразу в черзі. */
export function createStory(): StoryState {
  return { seen: ['start'], queue: [{ card: 'start' }], cursor: 0 };
}

export type StoryParty = Pick<Party, 'geo' | 'roster' | 'research' | 'campaign' | 'econ'>;

// Нові події журналу від курсора — тригери карток журналу (перша подія свого роду).
function logTriggers(party: StoryParty, from: number): Set<string> {
  const hit = new Set<string>();
  const log = party.geo.log;
  for (let i = from; i < log.length; i++) {
    const e = log[i];
    if (e.type === 'probe_detected') hit.add('first-probe');
    else if (e.type === 'mission_won' || e.type === 'incident_won') hit.add('first-win');
    else if (e.type === 'incident_spawned') hit.add('incident-' + e.region);
    else if (e.type === 'region_out') hit.add('out-' + e.region);
    // п27.4 (ADR-0223): друга мета
    else if (e.type === 'second_goal') hit.add('second-goal');
    else if (e.type === 'rift_sealed') hit.add('seal-' + e.region);
    else if (e.type === 'heart_open') hit.add('heart-open');
    else if (e.type === 'campaign_victory2') hit.add('victory-2');
    // п30.9 (ADR-0254): третя мета
    else if (e.type === 'third_goal') hit.add('third-goal');
    else if (e.type === 'sortie_won') hit.add('sortie-' + e.n);
    else if (e.type === 'sortie_lost') hit.add('sortie-lost');
    else if (e.type === 'finale_lost') hit.add('finale-lost');
    else if (e.type === 'campaign_victory3') hit.add('victory-3');
    // п36.7 (ADR-0270): «Зрада в місті» — разові картки; слід і хибне звинувачення — repeatTriggers
    else if (e.type === 'betrayal_start') hit.add('betrayal');
    else if (e.type === 'betrayal_finale_lost') hit.add('betrayal-finale-lost');
    else if (e.type === 'betrayal_victory') hit.add('victory-4');
    // п40.3 (ADR-0277): «Облога міста» — разові картки
    else if (e.type === 'siege_start') hit.add('siege');
    else if (e.type === 'siege_assault') hit.add('siege-assault');
    else if (e.type === 'last_stand_open') hit.add('last-stand');
    else if (e.type === 'last_stand_lost') hit.add('last-stand-lost');
    else if (e.type === 'siege_victory') hit.add('victory-5');
    else if (e.type === 'region_trust' && party.campaign.regions[e.region].ally !== true) {
      // п30.2 (аудит PR #623): у району-союзника бонус не зникає — картки втрати й повернення бонусу не для нього
      const before = e.trust - e.delta;
      if (e.trust < TRUST_BONUS_MIN && before >= TRUST_BONUS_MIN) hit.add('bonus-lost-' + e.region);
      if (e.trust >= TRUST_BONUS_MIN && before < TRUST_BONUS_MIN) hit.add('bonus-back-' + e.region);
    }
  }
  return hit;
}

// Перший оперативник ростеру (за порядком) зі званням не нижче rank — або null.
function soldierWithRank(party: StoryParty, rank: number): string | null {
  for (const s of party.roster.soldiers) {
    const c = careerOf(party.roster, s.id);
    if (c && rankOf(c.xp) >= rank) return s.id;
  }
  return null;
}

// Загиблий з найменшим номером: id s1..s{hired}, яких немає серед живих (звільнення в грі немає).
function fallenSoldier(party: StoryParty): string | null {
  if (party.roster.hired <= party.roster.soldiers.length) return null;
  const alive = new Set(party.roster.soldiers.map((s) => s.id));
  for (let i = 1; i < party.roster.hired; i++) if (!alive.has('s' + i)) return 's' + i;
  return 's' + party.roster.hired; // живих менше, ніж найнятих, а s1..s{hired−1} живі — загинув останній
}

// Найвища загроза партії (міграція, аудит PR #590): повтор threatDelta по журналу з межами 0..THREAT_MAX, поріг
// штурму, що вже спрацював, і поточна — загроза, що впала нижче порога, порога не «відміняє».
function peakThreat(party: StoryParty): number {
  const log = party.geo.log;
  let t = 0;
  let peak = party.campaign.threat;
  for (let i = 0; i < log.length; i++) {
    t = Math.max(0, Math.min(THREAT_MAX, t + threatDelta(log, i)));
    peak = Math.max(peak, t);
  }
  const done = party.campaign.assaults ?? 0;
  return done > 0 ? Math.max(peak, ASSAULT_THRESHOLDS[done - 1]) : peak;
}

// п30.2 (ADR-0247): пара районів розвилки голів — район без бонусу високої довіри, що не вийшов (найвища довіра,
// нічия — порядок REGION_IDS), і найдовіреніший з інших, що не вийшли; немає пари — null (картка чекає).
// Усі райони стартують з довірою 100 (бонус є в усіх), тож розвилка — коли перший район бонус утратив.
export function allyDistrictPair(party: Pick<Party, 'campaign'>): [RegionId, RegionId] | null {
  const r = party.campaign.regions;
  const best = (ids: RegionId[]): RegionId | null =>
    ids.reduce<RegionId | null>((acc, id) => (acc === null || r[id].trust > r[acc].trust ? id : acc), null);
  const a = best(REGION_IDS.filter((id) => !r[id].out && !bonusActive(r, id)));
  if (a === null) return null;
  const b = best(REGION_IDS.filter((id) => id !== a && !r[id].out));
  return b === null ? null : [a, b];
}

// п30.3 (ADR-0248): пара угоди — район, що не вийшов, з найнижчою довірою (вигода; нічия — порядок REGION_IDS), і
// найдовіреніший з інших, що не вийшли (втрата); угода — лише коли довіра першого нижча, інакше картка чекає.
export function dealPair(party: Pick<Party, 'campaign'>): [RegionId, RegionId] | null {
  const r = party.campaign.regions;
  const live = REGION_IDS.filter((id) => !r[id].out);
  if (live.length < 2) return null;
  const a = live.reduce((acc, id) => (r[id].trust < r[acc].trust ? id : acc));
  const b = live.filter((id) => id !== a).reduce((acc, id) => (r[id].trust > r[acc].trust ? id : acc));
  return r[a].trust < r[b].trust ? [a, b] : null;
}

// п30.3: виграні місії партії (місії зондів і інциденти — як тригер «першої перемоги»).
function winsCount(party: StoryParty): number {
  let n = 0;
  for (const e of party.geo.log) if (e.type === 'mission_won' || e.type === 'incident_won') n += 1;
  return n;
}

// Райони картки, чиї варіанти будує стан партії в мить тригера: undefined — картка не така; null — ще не час (чекає).
function dynamicRegions(party: StoryParty, card: StoryCard, story: StoryState): RegionId[] | null | undefined {
  if (card.districtAlly) return allyDistrictPair(party);
  const day = geoDay(party.geo);
  if (card.patron) {
    const live = REGION_IDS.filter((id) => !party.campaign.regions[id].out);
    return day >= PATRON_DAY && live.length > 0 ? live : null;
  }
  if (card.deal) {
    // аудит PR #624: наступна угода — лише коли попередню вже розв'язано (не з тією самою парою тим самим тіком)
    const n = Number(card.id.slice('deal-'.length));
    const prev = 'deal-' + (n - 1);
    if (n > 1 && (!story.seen.includes(prev) || story.queue.some((e) => e.card === prev))) return null;
    return day >= DEAL_DAYS[n - 1] ? dealPair(party) : null;
  }
  return undefined;
}

// п30.9 (ADR-0254): минула доба після входу в третю мету (подія third_goal), третя перемога ще не здобута.
function beyondDay(party: StoryParty): boolean {
  if (party.campaign.third === undefined || party.campaign.third.victoryDay !== undefined) return false;
  const entry = party.geo.log.find((e) => e.type === 'third_goal');
  return entry !== undefined && party.geo.minute >= entry.minute + BEYOND_DAY_MIN;
}

// Тригер стану: true — спрацював; рядок — спрацював з бійцем картки загону.
// migrate — міграція сейва: «Брама доступна» — з «Ключем брами» і на паузі після поразки, пороги — за найвищою загрозою.
function stateTrigger(party: StoryParty, id: string, migrate: boolean): boolean | string {
  if (id === 'start') return true;
  if ((STORY_KEYS as readonly string[]).includes(id)) return party.research.completed.includes(id as never);
  if (id === 'ally-science') return party.research.completed.includes('rift-anatomy'); // п30.2
  if (id === 'ally-pact') return (migrate ? peakThreat(party) : party.campaign.threat) >= ALLY_PACT_THREAT; // п30.2
  if (id === 'doctrine') return winsCount(party) >= DOCTRINE_WINS; // п30.3
  if (id === 'doctrine-2') return party.campaign.doctrine !== undefined && party.campaign.second !== undefined; // п30.3
  if (id === 'gate-open') return migrate ? gateKeyDone(party) : gateOpen(party);
  if (id === 'victory') return party.campaign.status === 'перемога';
  if (id === 'beyond-day') return beyondDay(party); // п30.9
  if (id === 'betrayal-exposed') return party.campaign.betrayal !== undefined && traitorExposed(party.campaign.betrayal); // п36.7
  if (id.startsWith('threat-')) return (migrate ? peakThreat(party) : party.campaign.threat) >= Number(id.slice('threat-'.length));
  if (id === 'first-rank') return soldierWithRank(party, 1) ?? false;
  if (id === 'first-veteran') return soldierWithRank(party, VETERAN_RANK) ?? false;
  if (id === 'first-death') return fallenSoldier(party) ?? false;
  return false;
}

/**
 * Тік сюжету: картки, чиї тригери вперше спрацювали, — у чергу за порядком каталогу.
 * silent — лише позначити спрацьовані показаними (міграція сейва v7: пройдені віхи без черги).
 * Викликається після campaignTick (застосунок — partyTick, бот — фаза 2.2); geo.rng не викликається.
 */
export function storyTick(party: StoryParty, story: StoryState, silent = false): void {
  const fromLog = logTriggers(party, story.cursor);
  if (!silent) repeatTriggers(party, story, story.cursor);
  story.cursor = party.geo.log.length;
  for (const card of STORY_CARDS) {
    if (story.seen.includes(card.id) || card.repeat) continue;
    // п30.2 (аудит PR #623): міграція сейва v7 розвилку не «з'їдає» — вона приходить у черзі на наступному тіку;
    // п30.3 — так само доктрина, покровитель і угоди
    if (silent && isLastingChoice(card)) continue;
    // аудит PR #624: доктрину чи покровителя вже обрано (сейв без показаної картки) — картка не приходить удруге
    if ((card.id === 'doctrine' && party.campaign.doctrine !== undefined) || (card.patron && patronOf(party.campaign.regions) !== null)) {
      story.seen.push(card.id);
      continue;
    }
    const dyn = dynamicRegions(party, card, story);
    const pair = dyn ?? null;
    const hit = dyn !== undefined ? pair !== null : fromLog.has(card.id) || stateTrigger(party, card.id, silent);
    if (hit === false) continue;
    const groupUsed = card.choiceGroup !== undefined && story.seen.some((id) => CARD_BY_ID.get(id)?.choiceGroup === card.choiceGroup);
    story.seen.push(card.id);
    if (silent) continue;
    const entry: StoryEntry = { card: card.id };
    if (typeof hit === 'string') entry.soldier = hit;
    if (card.choice && !groupUsed) entry.choice = true;
    if (pair !== null) {
      entry.choice = true;
      entry.regions = pair;
    }
    story.queue.push(entry);
  }
}

// п36.7 (ADR-0270 п. 5): картки, що приходять щоразу: слід (поки картка звинувачення чекає вибору — одна в черзі,
// з підозрюваними на зараз) і хибне звинувачення. У seen — щоб черга сейва лишалась перевірною (validStory).
function repeatTriggers(party: StoryParty, story: StoryState, from: number): void {
  const log = party.geo.log;
  const b = party.campaign.betrayal;
  const push = (entry: StoryEntry): void => {
    if (!story.seen.includes(entry.card)) story.seen.push(entry.card);
    if (story.queue.some((x) => x.card === entry.card)) return;
    story.queue.push(entry);
  };
  for (let i = from; i < log.length; i++) {
    const e = log[i];
    if (e.type === 'betrayal_accused' && !e.right) push({ card: 'accuse-wrong', regions: [e.region] });
    else if (e.type === 'betrayal_clue' && b?.accuse) push({ card: 'betrayal-clue', choice: true, regions: b.suspects.slice() });
  }
  // слід, що чекає вибору: підозрювані — на зараз; звинувачення вже немає — картка без вибору зникає
  const clue = story.queue.find((x) => x.card === 'betrayal-clue');
  if (clue !== undefined) {
    if (b?.accuse) clue.regions = b.suspects.slice();
    else story.queue = story.queue.filter((x) => x !== clue);
  }
}

/**
 * Міграція сейва v7 (ADR-0220 п. 9, EARS 3): віхи, які партія вже пройшла, — показані без черги. Звання бійця, що вже
 * загинув, зі стану не відновити — така картка загону може прийти пізніше (ризик ADR-0221).
 */
export function migratedStory(party: StoryParty): StoryState {
  const story: StoryState = { seen: [], queue: [], cursor: 0 };
  storyTick(party, story, true);
  return story;
}

/** п30.2: розвилка із союзником (картка, чий вибір дає союзника). */
export function isAllyFork(card: StoryCard): boolean {
  return card.districtAlly === true || (card.choice?.some((fx) => fx.ally !== undefined) ?? false);
}

/** п30.3 (ADR-0248): картка з тривалим рішенням — розвилка, доктрина, покровитель, угода. */
export function isLastingChoice(card: StoryCard): boolean {
  return isAllyFork(card) || card.patron === true || card.deal === true || (card.choice?.some((fx) => fx.doctrine !== undefined) ?? false);
}

/** Поточна картка — голова черги, або null. */
export function currentStory(story: StoryState): StoryEntry | null {
  return story.queue[0] ?? null;
}

/** Варіанти вибору поточної картки (null — картка без вибору чи черга порожня). */
export function storyChoices(story: StoryState): readonly StoryEffect[] | null {
  const e = currentStory(story);
  if (!e?.choice) return null;
  const card = storyCard(e.card);
  if (e.regions && card.accuse) return [{ accuse: null }, ...e.regions.map((region) => ({ accuse: region }))]; // п36.7
  if (e.regions && card.patron) return e.regions.map((patron) => ({ patron })); // п30.3: покровитель
  if (e.regions && card.deal) return [{ deal: { gain: e.regions[0], loss: e.regions[1] } }, {}]; // п30.3: угода чи відмова
  if (e.regions) return e.regions.map((ally) => ({ ally })); // п30.2: розвилка голів районів
  return card.choice ?? null;
}

/** п30.2 (ADR-0247): союзник — до кінця партії; голова району — прапорець району, решта — перелік кампанії. */
export function addAlly(party: Pick<Party, 'campaign'>, ally: AllyId | RegionId): void {
  const c = party.campaign;
  if ((REGION_IDS as readonly string[]).includes(ally)) c.regions[ally as RegionId].ally = true;
  else c.allies = [...(c.allies ?? []), ally as AllyId];
}

/** Чи доступний варіант: кредитів вистачає на витрату. */
export function canChoose(party: Pick<Party, 'econ'>, effect: StoryEffect): boolean {
  return (effect.money ?? 0) >= 0 || party.econ.money >= -(effect.money ?? 0);
}

/** «Далі» на картці без вибору — знімає її з черги. */
export function dismissStory(story: StoryState): void {
  const e = currentStory(story);
  if (e === null) throw new Error('Сюжетних карток у черзі немає');
  if (e.choice) throw new Error('Картка з вибором — потрібен вибір');
  story.queue.shift();
}

/**
 * Вибір на поточній картці: кредити — одразу (spend чи подія 'story_bonus'), загроза й довіра — подією
 * 'story_choice' (threatDelta, trustDelta). Недоступний варіант (кредитів бракує) — throw, стан без змін.
 */
export function chooseStory(party: Pick<Party, 'econ' | 'geo' | 'campaign'>, story: StoryState, option: number): StoryEffect {
  const e = currentStory(story);
  const options = storyChoices(story);
  if (e === null || options === null) throw new Error('Поточна картка без вибору');
  const fx = itemAt(options, option); // п53.3: номер варіанта — з кнопки чи тесту, може бути поза переліком
  if (fx === undefined) throw new Error('Невідомий варіант вибору: ' + String(option));
  if (!canChoose(party, fx)) throw new Error('Недостатньо кредитів для цього вибору');
  // п36.7 (ADR-0270 п. 5): звинувачення — наслідки й подія журналу в ядрі «Зради»; вибору вже немає — лише знято
  if (fx.accuse !== undefined) {
    story.queue.shift();
    if (party.campaign.betrayal?.accuse) accuse(party, fx.accuse);
    return fx;
  }
  const money = fx.money ?? 0;
  if (money < 0) spend(party.econ, -money);
  else if (money > 0) {
    party.econ.money += money;
    party.econ.log.push({ type: 'story_bonus', amount: money });
  }
  const region = fx.deal?.gain ?? storyCard(e.card).region;
  const trust = fx.deal ? STORY_TRUST : fx.trust;
  if (fx.ally !== undefined) addAlly(party, fx.ally);
  if (fx.doctrine !== undefined) party.campaign.doctrine = fx.doctrine; // п30.3
  if (fx.patron !== undefined) party.campaign.regions[fx.patron].patron = true; // п30.3
  party.geo.log.push({
    type: 'story_choice',
    card: e.card,
    option,
    ...(money !== 0 ? { money } : {}),
    ...(fx.threat ? { threat: fx.threat } : {}),
    ...(trust && region ? { trust, region } : {}),
    ...(fx.ally !== undefined ? { ally: fx.ally } : {}),
    ...(fx.doctrine !== undefined ? { doctrine: fx.doctrine } : {}),
    ...(fx.patron !== undefined ? { patron: fx.patron } : {}),
    ...(fx.deal ? { loss: fx.deal.loss } : {}), // п30.3: угода — втрата іншого району (trustLoss, regions.ts)
    minute: party.geo.minute,
  });
  story.queue.shift();
  // п30.2 (аудит PR #623): район став союзником — картка втрати його бонусу (того самого тіку) уже хибна
  if (fx.ally !== undefined && (REGION_IDS as readonly string[]).includes(fx.ally)) {
    story.queue = story.queue.filter((x) => x.card !== 'bonus-lost-' + fx.ally);
  }
  return fx;
}

// Правило бота (рішення власника, ADR-0221 п. 2): варіант, що не знижує довіру й не додає загрози; обидва чи жоден —
// перший доступний. 'first' / 'second' — завжди перший / другий (якщо доступний), для probe варіантів.
// п30.6 (ADR-0251): 'third' — третій варіант (доктрина «Техномагія», третій район-покровитель; угода — відмова) для probe.
export type StoryBotRule = 'rule' | 'first' | 'second' | 'third';

// п30.3 (ADR-0248; ADR-0246 п. 15): тривалі рішення за правилом 'rule' — доктрина найчисленнішої ролі (botDoctrine),
// покровитель — район найвищої довіри (нічия — перший варіант), угода — прийняти, лише коли вигода повертає бонус
// високої довіри району без бонусу, а втрата (з ×1,5 інших районів) не забирає бонус у другого; інакше відмова.
function botLasting(party: Pick<Party, 'campaign' | 'roster'>, options: readonly StoryEffect[]): number | null {
  const r = party.campaign.regions;
  if (options[0].doctrine !== undefined) {
    const d = botDoctrine(party.roster);
    return options.findIndex((fx) => fx.doctrine === d);
  }
  if (options[0].patron !== undefined) {
    return options.reduce((best, fx, i) => (r[fx.patron!].trust > r[options[best].patron!].trust ? i : best), 0);
  }
  const deal = options[0].deal;
  if (deal !== undefined) {
    const lossRegion = { ...r[deal.loss] };
    const tmp = { ...r, [deal.loss]: lossRegion };
    regionsLoss(tmp, deal.loss);
    // аудит PR #624: район-союзник бонус уже має — угода йому нічого не дає
    const accept = !bonusActive(r, deal.gain) && r[deal.gain].trust + STORY_TRUST >= TRUST_BONUS_MIN && bonusActive(tmp, deal.loss);
    return accept ? 0 : 1;
  }
  return null;
}

// Довіра району після втрати угоди (з ×1,5 покровительства, межа 0) — у копії районів для правила бота.
function regionsLoss(r: Party['campaign']['regions'], id: RegionId): void {
  const p = patronOf(r);
  const loss = p !== null && p !== id ? Math.ceil((STORY_TRUST * PATRON_LOSS_PCT) / 100) : STORY_TRUST;
  r[id].trust = Math.max(0, r[id].trust - loss);
}

export function botStoryOption(
  party: Pick<Party, 'econ'> & Partial<Pick<Party, 'campaign' | 'roster'>>,
  options: readonly StoryEffect[],
  rule: StoryBotRule = 'rule'
): number {
  const ok = (i: number): boolean => canChoose(party, options[i]);
  const safe = (i: number): boolean => (options[i].trust ?? 0) >= 0 && (options[i].threat ?? 0) <= 0;
  let pick = 0;
  const lasting =
    rule === 'rule' && party.campaign && party.roster ? botLasting({ campaign: party.campaign, roster: party.roster }, options) : null;
  if (lasting !== null) pick = lasting;
  else if (rule === 'second')
    pick = Math.min(1, options.length - 1); // аудит PR #624: покровитель з одним варіантом
  else if (rule === 'third')
    pick = Math.min(2, options.length - 1); // п30.6 (ADR-0251)
  else if (rule === 'rule' && !safe(0) && safe(1)) pick = 1;
  if (ok(pick)) return pick;
  return options.findIndex((_, i) => ok(i)); // усі варіанти одночасно недоступні не бувають: хоч один без витрати
}

/** Бот: показує всю чергу — картки без вибору знімає, на картках з вибором обирає за правилом. */
export function botStoryStep(
  party: Pick<Party, 'econ' | 'geo' | 'campaign' | 'roster'>,
  story: StoryState,
  rule: StoryBotRule = 'rule'
): void {
  while (story.queue.length > 0) {
    const options = storyChoices(story);
    if (options === null) dismissStory(story);
    else chooseStory(party, story, botStoryOption(party, options, rule));
  }
}
