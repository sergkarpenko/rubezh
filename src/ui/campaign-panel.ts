// п18.5 (ADR-0157; EARS 10 Фази 18): мета кампанії в UI — чип загрози в шапці, панель «Мета кампанії»
// першою на вкладці «Вузол» (рішення власника «А. Шапка + панель») і екрани кінця партії з причиною,
// добою і розкладом рахунку (рішення власника «А. Два вікна + зупинка»). Чисті функції тексту — для
// юніт-тестів; render* лише пишуть DOM. Числа — з констант ядра (урок П9.1), ядро не змінюється (ADR-0002).

import { canStartNewGamePlus } from '../core/new-game-plus';
import {
  ASSAULT_THRESHOLDS,
  THREAT_MAX,
  THREAT_PER_EXTRA_TURN,
  campaignScore,
  heldDays,
  ngThreatShown,
  type CampaignScore,
} from '../core/campaign';
import { SCORE_PER_MISSION_WON, SCORE_PER_MONEY, SCORE_PER_PROBE_SHOT_DOWN, SCORE_PER_VETERAN_ALIVE } from '../core/campaign';
import { gateKeyDone, gateOpen } from '../core/assault';
import { heartOpen, sealOpen, sealsDone } from '../core/second-goal';
import { SORTIES, SORTIE_OVER_CAP, SORTIE_TURN_LIMIT, canHoldCity, finaleOpen, sortieOpen } from '../core/third-goal';
import { REGION_IDS } from '../core/regions';
import { BETRAYAL_CLUES, betrayalFinaleOpen, canEnterBetrayal, traitorExposed } from '../core/betrayal';
import { SIEGE_ASSAULT_DAYS, SIEGE_DAYS, canEnterSiege, lastStandOpen, siegeDay, siegeLatest } from '../core/siege';
import { cap, headAcc, headNom, headShort, traitorAcc, traitorWord } from './betrayal-texts';
import { TROPHY_KINDS } from '../core/enemies';
import { TICK_MINUTES, geoDay } from '../core/geo';
import { KEY_PROJECTS, type ProjectDef, type ProjectId, type TrophyCost } from '../core/research';
import { projectText, trophyLackText } from './core-names';
import type { Party } from '../core/save';
import { el } from './dom';
import { trophyFacesHtml } from './loot-icon';
import { enemyFaceStyle } from './enemy-menu';
import { iconSvgHtml, type IconName } from './icons';
import { isMissionScene, missionSceneUrl, type MissionSceneId } from './mission-scene';
import { projectPicHtml } from './project-icon';
import { STORY_MOTION, sceneHtml } from './scene-motion';
import { sceneFileUrl } from './story-card';
import { hoursText, lowerNoun, regionIn, regionName, ticksText } from './text';
import { t } from './i18n';

export type ThreatLevel = '' | 'warn' | 'crit';

// Колір чипа: бурштин — від першого порога штурму, червоний — від останнього.
export function threatLevel(threat: number): ThreatLevel {
  if (threat >= ASSAULT_THRESHOLDS[ASSAULT_THRESHOLDS.length - 1]) return 'crit';
  if (threat >= ASSAULT_THRESHOLDS[0]) return 'warn';
  return '';
}

// Підказка чипа — правило загрози словами (пороги з ядра).
export function threatTitle(threat: number): string {
  return t('goal.threatTitle', { threat, max: THREAT_MAX, list: ASSAULT_THRESHOLDS.join(', ') });
}

// Трофеї складу порядком типів: «демон 2 · гончак 0 · голем 1 · око 0 · чемпіон 0».
// п22.7 (ADR-0189): рідкісний трофей «чемпіон» — останнім (рецепт «Еліксиру чемпіона»).
// п75.2 (ADR-0352): шість нових типів — лише здобуті хоч раз; остаточний вигляд рядка (обличчями) — п75.4.
export function trophiesText(party: Party): string {
  return [
    ...TROPHY_KINDS.filter((k) => party.research.trophies[k] !== undefined).map(
      (k) => lowerNoun(t(`enemy.${k}`)) + ' ' + party.research.trophies[k]
    ),
    t('trophy.champion') + ' ' + (party.research.trophies.champion ?? 0),
  ].join(' · ');
}

// Перший незавершений ключовий протокол ланцюжка; null — усі три завершено.
export function nextKeyProject(party: Party): ProjectDef | null {
  return KEY_PROJECTS.find((p) => !party.research.completed.includes(p.id)) ?? null;
}

// Рядок «що далі» панелі: протокол і чого бракує, або стан Брами.
export function goalNextText(party: Party): string {
  const c = party.campaign;
  if (siegeLatest(c)) return siegeNextText(party); // п40.3 (ADR-0277)
  if (c.betrayal && c.third?.holdDay === undefined) return betrayalNextText(party); // п36.7 (ADR-0270)
  if (c.status === 'перемога' && c.third) return thirdNextText(party); // п30.8 (ADR-0253): третя перемога
  if (c.status === 'перемога') return c.second ? t('goal.heartWon') : t('goal.gateWon');
  if (c.third) return thirdNextText(party); // п30.7 (ADR-0252)
  if (c.second) return secondNextText(party); // п27.4 (ADR-0223)
  const next = nextKeyProject(party);
  if (next === null) {
    if (gateOpen(party)) return t('goal.gateOpen');
    if (gateKeyDone(party) && c.status === 'триває') {
      const left = Math.max(1, Math.ceil(((c.gateReadyAt ?? 0) - party.geo.minute) / TICK_MINUTES));
      return t('goal.gateRetry', { ticks: ticksText(left) });
    }
    return t('goal.gateClosed');
  }
  const head = t('goal.nextStep', { name: projectText(next.id) });
  const active = party.research.active.find((p) => p.id === next.id);
  if (active) return t('goal.nextActive', { head, invested: active.invested, points: next.points });
  if (goalLackText(party) !== null) return head; // аудит PR #516: «Бракує трофеїв» — окремим рядком, як у превʼю
  return t('goal.nextReady', { head });
}

// п36.7 (ADR-0270; рішення власника «Тексти як є · схвалюю»): «що далі» «Зради в місті» — сліди й підозрювані, після
// викриття — зрадник і ритуал у його районі.
function betrayalNextText(party: Party): string {
  const b = party.campaign.betrayal;
  if (!b) return '';
  if (b.score !== undefined) return t('goal.betrayalWon');
  if (traitorExposed(b)) {
    const head = cap(traitorWord(b.traitor)) + ' — ' + headNom(b.traitor) + '.';
    if (party.campaign.status !== 'триває' || betrayalFinaleOpen(party)) return t('goal.ritualStop', { head, region: regionIn(b.traitor) });
    const left = Math.max(1, Math.ceil(((b.finaleReadyAt ?? 0) - party.geo.minute) / TICK_MINUTES));
    return t('goal.ritualRetry', { head, ticks: ticksText(left) });
  }
  return t('goal.betrayal', { clues: b.clues, max: BETRAYAL_CLUES, list: b.suspects.map((id) => headShort(id)).join(', ') });
}
// п40.3 (ADR-0277; рішення власника на картці п40.3): «що далі» облоги — доба й район штурму, «Остання оборона»
function siegeNextText(party: Party): string {
  const s = party.campaign.siege;
  if (!s) return '';
  if (s.score !== undefined) return t('goal.siegeWon');
  if (lastStandOpen(party)) return t('goal.lastStandOpen');
  // аудит PR #772: поразка партії (загроза 100) — «Остання оборона» вже не відкрита
  if (s.finaleReadyAt !== undefined && party.campaign.status === 'триває') {
    const left = Math.max(0.5, Math.ceil((s.finaleReadyAt - party.geo.minute) / TICK_MINUTES) / 2); // години, крок — тік (30 хв)
    return t('goal.lastStandRetry', { hours: hoursText(left) });
  }
  const head = t('goal.siegeDay', { day: siegeDayShown(party), max: SIEGE_DAYS });
  return s.storm === undefined ? head : t('goal.siegeStorm', { head, region: regionIn(s.storm.region) });
}
// доба облоги для показу: 1..SIEGE_DAYS (після 10-ї — 10, поки «Остання оборона» не виграна)
function siegeDayShown(party: Party): number {
  const s = party.campaign.siege;
  if (!s) return 0;
  return Math.min(SIEGE_DAYS, Math.max(1, siegeDay(s, s.victoryDay ?? geoDay(party.geo))));
}

// п40.3 (ADR-0277 п. 7; рішення власника на картці п40.3): шкала облоги — SIEGE_DAYS клітинок, прожиті заповнені,
// ⚔ на добах штурму бази, ◎ на останній; з `storm` — район і вікно штурму поруч (згорнута смуга «Мети»).
export function siegeBarHtml(party: Party, storm: boolean): string {
  const s = party.campaign.siege;
  if (!s) return '';
  const now = siegeDayShown(party);
  const won = s.score !== undefined;
  let cells = '';
  for (let d = 1; d <= SIEGE_DAYS; d++) {
    const cls = won || d < now ? 'done' : d === now ? 'now' : 'later';
    const mark = d === SIEGE_DAYS ? '◎' : SIEGE_ASSAULT_DAYS.includes(d) ? '⚔' : '';
    cells += '<i class="' + cls + (mark === '' ? '' : ' mark') + '">' + mark + '</i>';
  }
  const left =
    storm && s.storm !== undefined && !won
      ? '<span class="siege-storm">⚠ ' +
        regionName(s.storm.region) +
        ' · ' +
        hoursText(Math.max(0, s.storm.expiresAt - party.geo.minute) / 60) +
        '</span>'
      : '';
  // екран перемоги (без `storm`) — лише шкала, без підпису (поліпшення 2 на картці п40.3; аудит PR #772)
  const label = storm ? '<span class="siege-label">' + t('goal.siegeLabel', { day: now, max: SIEGE_DAYS }) + '</span>' : '';
  return label + '<span class="siege-bar" aria-hidden="true">' + cells + '</span>' + left;
}

// п27.4 (ADR-0223): «що далі» другої мети — печаті, повтор після поразки, «Серце».
function secondNextText(party: Party): string {
  const c = party.campaign;
  const s = c.second;
  if (!s) return '';
  if (heartOpen(party)) return t('goal.heartOpen');
  if (s.heartReadyAt !== undefined) {
    const left = Math.max(1, Math.ceil((s.heartReadyAt - party.geo.minute) / TICK_MINUTES));
    return t('goal.heartRetry', { ticks: ticksText(left) });
  }
  // аудит PR #592: усі печаті закрито, а «Серце» відкриває наступний тік кампанії
  if (sealsDone(c)) return t('goal.sealsDone');
  const open = REGION_IDS.filter((id) => sealOpen(party, id));
  const head = t('goal.second', { n: s.sealed.length, max: REGION_IDS.length });
  if (open.length > 0) return t('goal.sealWaiting', { head, list: open.map((id) => regionName(id)).join(', ') });
  return t('goal.sealRetry', { head });
}

// п30.7 (ADR-0252): «що далі» третьої мети — наступна вилазка «по той бік» чи повтор після поразки.
export function thirdNextText(party: Party): string {
  const th = party.campaign.third;
  if (!th) return '';
  if (th.holdDay !== undefined) return t('goal.hold', { held: heldText(party) }); // п33.3 (ADR-0265 п. 4, 7)
  const head = t('goal.third', { n: th.sorties, max: SORTIES });
  if (th.score !== undefined) return t('goal.avatarWon'); // п30.8 (ADR-0253)
  if (party.campaign.status !== 'триває') return head; // аудит PR #628: поразка — без «нової спроби»
  const tail = t('goal.sortieTail', {
    limit: SORTIE_TURN_LIMIT,
    per: ngThreatShown(party.campaign, THREAT_PER_EXTRA_TURN),
    cap: ngThreatShown(party.campaign, SORTIE_OVER_CAP * THREAT_PER_EXTRA_TURN),
  });
  // п30.8 (ADR-0253): після вилазок — фінал «джерело Голосу»
  if (th.sorties >= SORTIES) {
    if (finaleOpen(party)) return t('goal.finaleOpen', { tail });
    const wait = Math.max(1, Math.ceil(((th.finaleReadyAt ?? 0) - party.geo.minute) / TICK_MINUTES));
    return t('goal.finaleRetry', { ticks: ticksText(wait) });
  }
  if (sortieOpen(party)) return t('goal.sortieOpen', { head, n: th.sorties + 1, tail });
  const left = Math.max(1, Math.ceil(((th.sortieReadyAt ?? 0) - party.geo.minute) / TICK_MINUTES));
  return t('goal.sortieRetry', { head, ticks: ticksText(left) });
}

// Ціна трофеями наступного ключового протоколу, поки він не в роботі; null — нема чого збирати.
function nextTrophyCost(party: Party): TrophyCost | null {
  const next = nextKeyProject(party);
  if (next === null || party.campaign.status !== 'триває' || party.research.active.some((p) => p.id === next.id)) return null;
  return next.trophies ?? null;
}

// Рядок «Бракує трофеїв: …» для наступного ключового протоколу (не в роботі); null — не бракує.
export function goalLackText(party: Party): string | null {
  return trophyLackText(party.research.trophies, nextTrophyCost(party) ?? undefined) ?? null;
}

// #1166: той самий рядок мініатюрами для згорнутої смуги «Мети»: обличчя типу й «зібрано/треба» на кожен трофей, якого
// бракує (у ключових протоколів трофея «чемпіон» немає); слова — aria-label і title рядка.
function lackPicsHtml(party: Party): string {
  const cost = nextTrophyCost(party) ?? {};
  const have = party.research.trophies;
  return TROPHY_KINDS.filter((k) => (cost[k] ?? 0) > (have[k] ?? 0))
    .map((k) => `<span class="lack-pic"><i class="lack-face" style="${enemyFaceStyle(k, '')}"></i>${have[k] ?? 0}/${cost[k] ?? 0}</span>`)
    .join('');
}

// Короткі назви ланцюжка (превʼю власника: «◉ Анатомія → ○ Пеленг → ○ Ключ → ○ Брама»).
const SHORT_NAMES: Readonly<Partial<Record<string, () => string>>> = {
  'rift-anatomy': () => t('goal.chain.anatomy'),
  'gate-bearing': () => t('goal.chain.bearing'),
  'gate-key': () => t('goal.chain.key'),
};

// п71.2 (Т.675, ADR-0335 п. 4): картинка кроку — «Анатомія», «Пеленг», «Ключ» з аркуша проєктів, решта — сцени місій
type ChainPic = ProjectId | MissionSceneId;
type ChainCls = 'done' | 'now' | 'later';
export interface ChainStep {
  text: string; // «◉ Анатомія» — знак стану й назва: підпис картинки (aria-label)
  name: string; // «Анатомія» — видно лише в поточного кроку й печатей
  cls: ChainCls;
  pic: ChainPic;
}
const CHAIN_MARK: Record<ChainCls, string> = { done: '✓', now: '◉', later: '○' };
const chainStep = (name: string, cls: ChainCls, pic: ChainPic): ChainStep => ({ text: CHAIN_MARK[cls] + ' ' + name, name, cls, pic });

// Ланцюжок: ✓ завершено, ◉ поточний крок, ○ далі; останній крок — Брама.
export function goalChain(party: Party): ChainStep[] {
  const out: ChainStep[] = [];
  let current = false;
  for (const p of KEY_PROJECTS) {
    const name = SHORT_NAMES[p.id]?.() ?? projectText(p.id);
    const cls = party.research.completed.includes(p.id) ? 'done' : current ? 'later' : 'now';
    if (cls === 'now') current = true;
    out.push(chainStep(name, cls, p.id));
  }
  const c = party.campaign;
  const won = c.status === 'перемога' || c.second !== undefined;
  out.push(chainStep(t('goal.chain.gate'), won ? 'done' : current ? 'later' : 'now', 'gate'));
  // п27.4 (ADR-0223): друга мета — печаті районів і «Серце»
  const s = c.second;
  if (!s) return out;
  for (const id of REGION_IDS) out.push(chainStep(regionName(id), s.sealed.includes(id) ? 'done' : 'later', 'seal'));
  out.push(chainStep(t('goal.chain.heart'), s.victoryDay !== null ? 'done' : sealsDone(c) ? 'now' : 'later', 'heart'));
  // п30.7 (ADR-0252): третя мета — вилазки «по той бік» по черзі
  const th = c.third;
  if (!th) return out;
  for (let i = 0; i < SORTIES; i++)
    out.push(chainStep(t('goal.chain.sortie', { n: i + 1 }), i < th.sorties ? 'done' : i === th.sorties ? 'now' : 'later', 'sortie'));
  // п30.8 (ADR-0253): фінал «джерело Голосу»
  out.push(chainStep(t('goal.chain.source'), th.score !== undefined ? 'done' : th.sorties >= SORTIES ? 'now' : 'later', 'finale'));
  return out;
}

// п71.2: крок ланцюжка — картинка зі станом (✓ на пройденому); словом — лише поточний крок і печаті районів (вони відкриті
// всі водночас, картинка в них одна). Стрілка — всередині кроку: згорнута смуга переставляє кроки (src/styles/campaign.css).
const CHAIN_PIC_PX = 34;
function chainStepHtml(step: ChainStep, first: boolean): string {
  const scene = isMissionScene(step.pic) ? missionSceneUrl(step.pic) : null;
  const pic = isMissionScene(step.pic) ? `<img src="${scene ?? ''}" alt="" decoding="sync" />` : projectPicHtml(step.pic, CHAIN_PIC_PX);
  const named = step.cls === 'now' || step.pic === 'seal';
  return (
    `<span class="chain-step ${step.cls}${step.pic === 'seal' ? ' seal' : ''}" role="img" aria-label="${step.text}" title="${step.name}">` +
    (first ? '' : '<i class="chain-arr">→</i>') +
    `<span class="chain-pic">${pic}</span>` +
    (named ? `<span class="chain-name">${step.name}</span>` : '') +
    '</span>'
  );
}

// «Штурми вузла: 1 з 3 (наступний — на загрозі 75)».
export function assaultsText(party: Party): string {
  const n = party.campaign.assaults ?? 0;
  const all = ASSAULT_THRESHOLDS.length;
  const head = t('goal.assaults', { n, max: all });
  return n < all ? t('goal.assaultsNext', { head, at: ASSAULT_THRESHOLDS[n] }) : head;
}

// Рахунок партії: зафіксований у мить кінця або (банкрутство — рахунку ядро не фіксує) поточний.
// п27.4 (ADR-0223): у другій меті рахунок першої перемоги лишається в score — кінець партії рахує свій:
// перемога над «Серцем» — second.score, поразка й банкрутство — поточний.
export function endScore(party: Party): CampaignScore {
  const c = party.campaign;
  // п40.3 (ADR-0277 п. 6): облога — рядок рахунку «Місто втримано» (siege.score), поразка — поточний
  if (siegeLatest(c)) return c.siege?.score ?? campaignScore(party.geo, party.roster, party.econ);
  // п36.7 (ADR-0270 п. 6): «Зрада в місті» — четвертий рядок рахунку (betrayal.score), поразка — поточний
  if (c.betrayal && c.third?.holdDay === undefined) return c.betrayal.score ?? campaignScore(party.geo, party.roster, party.econ);
  // п33.3 (ADR-0265 п. 4): «Тримати місто» закінчується як поразка в кампанії — рахунок поточний
  if (c.third?.holdDay !== undefined) return campaignScore(party.geo, party.roster, party.econ);
  if (c.third) return c.third.score ?? campaignScore(party.geo, party.roster, party.econ); // п30.8: третій рядок рахунку
  if (c.second) return c.second.score ?? campaignScore(party.geo, party.roster, party.econ);
  return c.score ?? campaignScore(party.geo, party.roster, party.econ);
}

// Рахунок екрана перемоги і рядка журналу «Перемогу зафіксовано»: третя перемога — third.score (п30.8), друга —
// second.score, перша — score.
export function victoryScore(party: Party): CampaignScore {
  const c = party.campaign;
  if (siegeLatest(c) && c.siege?.score !== undefined) return c.siege.score; // п40.3 (ADR-0277 п. 6)
  return party.campaign.betrayal?.score ?? party.campaign.third?.score ?? party.campaign.second?.score ?? endScore(party);
}

// п27.4: рядок першої перемоги під рахунком другої (null — другої мети ще немає).
// п30.8 (ADR-0253): після третьої перемоги — і рядок другої («Серце»), через « · ».
export function firstVictoryText(party: Party): string | null {
  const c = party.campaign;
  if (!c.second || c.score === null) return null;
  const first = t('end.firstGate', { day: c.victoryDay ?? geoDay(party.geo), score: scoreNumber(c.score.total) });
  const s = c.second;
  if (c.third?.score === undefined || s.score === null || s.victoryDay === null) return first;
  const second = first + t('end.firstHeart', { day: s.victoryDay, score: scoreNumber(s.score.total) });
  // п36.7 (ADR-0270 п. 6): після «Зради» — і рядок третьої перемоги, і четвертий «Зраду викрито»
  // п40.3 (ADR-0277 п. 6): після облоги — і «Місто втримано»; режими — у порядку перемог
  const b = c.betrayal;
  const sg = c.siege;
  const later: { day: number; text: string }[] = [];
  if (b?.score !== undefined) later.push({ day: b.victoryDay ?? 0, text: t('end.firstBetrayal', { score: scoreNumber(b.score.total) }) });
  if (sg?.score !== undefined) later.push({ day: sg.victoryDay ?? 0, text: t('end.firstSiege', { score: scoreNumber(sg.score.total) }) });
  if (later.length === 0 || c.third.victoryDay === undefined) return second;
  later.sort((x, y) => x.day - y.day);
  return (
    second +
    t('end.firstAvatar', { day: c.third.victoryDay, score: scoreNumber(c.third.score.total) }) +
    later.map((x) => ' · ' + x.text).join('')
  );
}

// Розклад рахунку: «зонди 3 × 100 · місії 5 × 150 · живі 4 × 50 · кредити 0,25 × 400».
// п47.4 (Т.460, ADR-0287 п. 3): на екрані — чотири плитки (значок, число, множник); слово кожної — у title
// й aria-label плитки (частина рядка дослівно), сам рядок — scoreLinesText (тести, диктор — через плитки).
type ScorePart = { icon: IconName; count: string; mult: string; label: string };
function scoreParts(s: CampaignScore): ScorePart[] {
  const money = String(SCORE_PER_MONEY).replace('.', t('newGame.decimal'));
  return [
    {
      icon: 'probe',
      count: String(s.probesShotDown),
      mult: String(SCORE_PER_PROBE_SHOT_DOWN),
      label: t('score.probes', { n: s.probesShotDown, k: SCORE_PER_PROBE_SHOT_DOWN }),
    },
    {
      icon: 'battle',
      count: String(s.missionsWon),
      mult: String(SCORE_PER_MISSION_WON),
      label: t('score.missions', { n: s.missionsWon, k: SCORE_PER_MISSION_WON }),
    },
    {
      icon: 'squad',
      count: String(s.veteransAlive),
      mult: String(SCORE_PER_VETERAN_ALIVE),
      label: t('score.alive', { n: s.veteransAlive, k: SCORE_PER_VETERAN_ALIVE }),
    },
    { icon: 'finance', count: scoreNumber(s.moneyLeft), mult: money, label: t('score.money', { k: money, n: s.moneyLeft }) },
  ];
}
export function scoreLinesText(s: CampaignScore): string {
  return scoreParts(s)
    .map((x) => x.label)
    .join(' · ');
}
function scoreTilesHtml(s: CampaignScore): string {
  return scoreParts(s)
    .map(
      (x) =>
        `<span class="score-tile" role="img" aria-label="${x.label}" title="${x.label}">${iconSvgHtml(x.icon, 'score-tile-icon')}` +
        `<b>${x.count}</b><i>×${x.mult}</i></span>`
    )
    .join('');
}

// Число рахунку з пробілом розрядів, як у превʼю («1 250»; нерозривний вузький пробіл не потрібен — звичайний нерозривний).
export function scoreNumber(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
}

// Причина поразки: загроза 100 (доба поразки ядра) або банкрутство (доба геоцени).
export function defeatText(party: Party): string {
  // п33.6 (ADR-0265 п. 4, 7; Т.348): «Протримались N діб» — не тут, а рядком у блоці рахунку (renderEndScreens)
  return defeatCause(party);
}

// п33.3 (ADR-0265 п. 7): «Протримались N діб» — від доби входу в «Тримати місто» до поразки (чи поточної доби).
function heldText(party: Party): string {
  const c = party.campaign;
  // аудит п33.3: після «протримались» — знахідний відмінок («1 добу», «2 доби», «5 діб»)
  return t('end.held', { n: heldDays(c, c.defeatDay ?? geoDay(party.geo)) });
}

function defeatCause(party: Party): string {
  const c = party.campaign;
  if (c.status === 'поразка') {
    const head = t('end.threat', { max: THREAT_MAX, day: c.defeatDay ?? geoDay(party.geo) });
    // п27.4 (ADR-0223): поразка в другій меті — перша перемога лишається в рахунку
    // п30.7 (аудит PR #628): поразка в третій меті — вилазки
    // п30.8 (аудит PR #629): після всіх вилазок — і фінал
    if (c.third?.holdDay !== undefined || c.betrayal || c.siege) return head; // п40.3: і в облозі; п33.3: «Тримати місто» — вилазки вже позаду; п36.7 — і в «Зраді»
    if (c.third)
      return t('end.third', {
        head,
        n: c.third.sorties,
        max: SORTIES,
        tail: c.third.sorties >= SORTIES ? t('end.thirdFinale') : '.',
      });
    return c.second ? t('end.second', { head, n: c.second.sealed.length, max: REGION_IDS.length }) : head;
  }
  return t('end.bankrupt'); // превʼю власника дослівно
}

export function victoryText(party: Party): string {
  // п30.8 (ADR-0253; рішення власника «Кінець кампанії»): третя перемога — кінець, п33.3 — «Нова гра+» чи «Тримати місто»
  // п40.3 (ADR-0277; рішення власника на картці п40.3): перемога в облозі — «Місто втримано»
  const sg = party.campaign.siege;
  if (siegeLatest(party.campaign) && sg?.victoryDay !== undefined) return t('end.siegeWon', { day: sg.victoryDay });
  const b = party.campaign.betrayal;
  // п36.7 (ADR-0270; рішення власника «Тексти як є · схвалюю»): четверта перемога — «Зраду викрито»
  if (b?.victoryDay !== undefined) return t('end.betrayalWon', { who: traitorAcc(b.traitor), head: headAcc(b.traitor), day: b.victoryDay });
  const th = party.campaign.third;
  if (th?.victoryDay !== undefined) return t('end.avatarWon', { day: th.victoryDay });
  const s = party.campaign.second;
  // п30.7 (ADR-0252): після «Серця» «Грати далі» — третя мета «По той бік»
  if (s?.victoryDay != null) return t('end.heartWon', { day: s.victoryDay });
  // п27.4 (ADR-0223): після Брами «Грати далі» — друга мета
  return t('end.gateWon', { day: party.campaign.victoryDay ?? geoDay(party.geo) });
}

// п71.2 (ADR-0335 п. 6): сцена екрана кінця — та сама, що на сюжетній картці цієї перемоги (порядок — як у victoryText);
// поразка — своя сцена (п71.3)
export function victorySceneId(party: Party): string {
  const c = party.campaign;
  if (siegeLatest(c) && c.siege?.victoryDay !== undefined) return 'victory-5';
  if (c.betrayal?.victoryDay !== undefined) return 'victory-4';
  if (c.third?.victoryDay !== undefined) return 'victory-3';
  return c.second?.victoryDay != null ? 'victory-2' : 'victory';
}
const DEFEAT_SCENE_ID = 'defeat';

function showScene(id: string, scene: string): void {
  const box = el(id);
  const url = sceneFileUrl(scene);
  // п72.2: та сама сцена — вузол не чіпати: поява й наїзд починались би заново
  if (url === null || box.dataset.scene === scene) return;
  box.dataset.scene = scene;
  box.innerHTML = sceneHtml(url, STORY_MOTION[scene]);
}

// #1174: сцена стискається до 72 px (CSS); коли й тоді екран довший за вікно, вона виштовхує нижні кнопки за край —
// її немає. Міряє рендер (текст і кнопки змінились) і ResizeObserver (вікно змінилось; у jsdom його немає).
const sceneObserved = new WeakSet<HTMLElement>();
function fitEndScene(id: string): void {
  const root = el(id);
  const scene = root.querySelector<HTMLElement>('.end-scene');
  if (scene === null) return;
  const fit = (): void => {
    scene.classList.remove('no-room');
    scene.classList.toggle('no-room', root.scrollHeight > root.clientHeight);
  };
  fit();
  if (sceneObserved.has(root) || typeof ResizeObserver === 'undefined') return;
  sceneObserved.add(root);
  new ResizeObserver(fit).observe(root);
}

// Чип загрози в шапці: число, смужка 0–100 з рисками порогів штурму, колір за рівнем.
export function renderThreatChip(party: Party): void {
  const v = party.campaign.threat;
  const chip = el('threat');
  const ticks = ASSAULT_THRESHOLDS.map((x) => '<s style="left:' + (x / THREAT_MAX) * 100 + '%"></s>').join('');
  chip.innerHTML =
    '<i class="chip-ic" aria-hidden="true"></i><span class="chip-word">' +
    t('chip.threat') +
    '</span> <b id="threat-num">' +
    v +
    '</b><span class="tbar" aria-hidden="true"><i style="width:' +
    Math.min(100, (v / THREAT_MAX) * 100) +
    '%"></i>' +
    ticks +
    '</span>';
  chip.className = 'chip' + (threatLevel(v) === '' ? '' : ' ' + threatLevel(v));
  chip.title = threatTitle(v);
}

// Панель «Мета кампанії» (вкладка «Вузол»).
export function renderGoalPanel(party: Party): void {
  const box = el('campaign-goal');
  // #1172: рядки збираються поза сторінкою й стають на місце разом — одна зміна DOM на рендер замість п'яти
  const rows = document.createDocumentFragment();
  const line = (text: string, cls = ''): HTMLElement => {
    const d = document.createElement('div');
    d.textContent = text;
    if (cls !== '') d.className = cls;
    rows.appendChild(d);
    return d;
  };
  // аудит PR #516: порядок і вигляд — як у превʼю власника «А. Шапка + панель»
  // п39.2 (ADR-0276 п. 1): панель — смуга над мапою; класи рядків — для згорнутої смуги (видно ланцюжок і «Бракує»,
  // решта — тапом по смузі, src/ui/goal-strip.ts); тексти рядків — без змін
  // п40.3 (ADR-0277 п. 7): облога — шкала першим рядком; у згорнутій смузі — замість ланцюжка (він уже весь пройдений)
  const sieging = siegeLatest(party.campaign) && party.campaign.siege?.score === undefined;
  box.classList.toggle('sieging', sieging);
  if (sieging) {
    const bar = document.createElement('div');
    bar.className = 'goal-siege';
    bar.innerHTML = siegeBarHtml(party, true);
    rows.appendChild(bar);
  }
  line(goalNextText(party), 'goal-next');
  const lack = goalLackText(party);
  if (lack !== null) {
    const row = line('', 'goal-lack');
    row.title = lack;
    // згорнута смуга в один рядок — мініатюри, розгорнута й телефон — слова (layout.css)
    row.innerHTML = `<span class="lack-words">${lack}</span><span class="lack-pics" role="img" aria-label="${lack}">${lackPicsHtml(party)}</span>`;
  }
  // п75.4 (ADR-0352 п. 13, вибір власника п75.1): трофеї — обличчями ворогів; слова — у підказках і читачеві екрана
  line('', 'goal-trophies').innerHTML = trophyFacesHtml(
    { ...party.research.trophies, champion: party.research.trophies.champion ?? 0 },
    t('goal.trophies', { list: trophiesText(party) })
  );
  // п71.2 (ADR-0335 п. 4): слово «Ланцюжок» — лише зчитувачу
  line('', 'goal-chain').innerHTML =
    `<span class="sr-only">${t('goal.chainLabel')}</span>` +
    goalChain(party)
      .map((step, i) => chainStepHtml(step, i === 0))
      .join('');
  line(assaultsText(party), 'meta goal-assaults');
  box.replaceChildren(rows);
}

// Екрани кінця партії. victoryShown — екран перемоги видимий (не закрито «Грати далі»);
// defeatShown — поразка (загроза чи банкрутство) поза боєм.
export function renderEndScreens(party: Party, victoryShown: boolean, defeatShown: boolean): void {
  el('campaign-victory').classList.toggle('hidden', !victoryShown);
  el('campaign-defeat').classList.toggle('hidden', !defeatShown);
  // п33.2 (ADR-0265 п. 1): «Нова гра+» — лише після третьої перемоги; схована й вимкнена — поза колом Tab екрана
  const ng = el<HTMLButtonElement>('btn-ng-plus');
  ng.disabled = !canStartNewGamePlus(party.campaign);
  ng.classList.toggle('hidden', ng.disabled);
  // п33.3 (ADR-0265 п. 1, 4): після третьої перемоги «Тримати місто» замінює «Грати далі»
  const hold = el<HTMLButtonElement>('btn-hold-city');
  hold.disabled = !canHoldCity(party.campaign);
  hold.classList.toggle('hidden', hold.disabled);
  // п36.7 (ADR-0270 п. 1): «Зрада в місті» — третя кнопка після третьої перемоги, раз за партію
  const betray = el<HTMLButtonElement>('btn-betrayal');
  betray.disabled = !canEnterBetrayal(party.campaign);
  betray.classList.toggle('hidden', betray.disabled);
  // п40.3 (ADR-0277 п. 1): «Облога міста» — четверта кнопка після третьої перемоги, раз за партію
  const siege = el<HTMLButtonElement>('btn-siege');
  siege.disabled = !canEnterSiege(party.campaign);
  siege.classList.toggle('hidden', siege.disabled);
  const cont = el<HTMLButtonElement>('btn-continue');
  cont.disabled = !hold.disabled;
  cont.classList.toggle('hidden', cont.disabled);
  if (party.campaign.status === 'перемога') {
    // П8.3a: рахунок перемоги лишається і після «Грати далі» (екран схований)
    const s = victoryScore(party);
    el('campaign-victory-text').textContent = victoryText(party);
    showScene('campaign-victory-scene', victorySceneId(party));
    const first = firstVictoryText(party); // п27.4: другий рядок — перша перемога
    el('campaign-first-score').textContent = first ?? '';
    el('campaign-first-score').classList.toggle('hidden', first === null);
    el('campaign-score').textContent = scoreNumber(s.total);
    el('campaign-score-lines').innerHTML = scoreTilesHtml(s);
    // п40.3 (поліпшення 2 на картці п40.3): перемога в облозі — шкала з 10 заповнених клітинок над рахунком
    const bar = el('campaign-siege-bar');
    const siegeWon = siegeLatest(party.campaign) && party.campaign.siege?.score !== undefined;
    bar.innerHTML = siegeWon ? siegeBarHtml(party, false) : '';
    bar.classList.toggle('hidden', !siegeWon);
    if (victoryShown) fitEndScene('campaign-victory');
  }
  if (defeatShown) {
    const s = endScore(party);
    el('campaign-defeat-text').textContent = defeatText(party);
    showScene('campaign-defeat-scene', DEFEAT_SCENE_ID);
    el('campaign-defeat-score').textContent = scoreNumber(s.total);
    el('campaign-defeat-lines').innerHTML = scoreTilesHtml(s);
    // п33.6 (ADR-0265 п. 4, 7; Т.348): «Тримати місто» — рядок «Протримались N діб» під рахунком
    const held = party.campaign.third?.holdDay !== undefined;
    el('campaign-defeat-held').textContent = held ? heldText(party) + '.' : '';
    el('campaign-defeat-held').classList.toggle('hidden', !held);
    fitEndScene('campaign-defeat');
  }
}
