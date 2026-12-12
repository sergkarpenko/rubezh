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
import { REGION_IDS, REGION_NAMES } from '../core/regions';
import { BETRAYAL_CLUES, betrayalFinaleOpen, canEnterBetrayal, traitorExposed } from '../core/betrayal';
import { SIEGE_ASSAULT_DAYS, SIEGE_DAYS, canEnterSiege, lastStandOpen, siegeDay, siegeLatest } from '../core/siege';
import { HEAD_ACC, HEAD_NOM, HEAD_SHORT, cap, traitorAcc, traitorWord } from './betrayal-texts';
import { BASE_KINDS, ENEMY_KINDS } from '../core/enemies';
import { TICK_MINUTES, geoDay } from '../core/geo';
import { CHAMPION_TROPHY_NAME, KEY_PROJECTS, missingTrophies, type ProjectDef } from '../core/research';
import type { Party } from '../core/save';
import { el } from './dom';
import { iconSvgHtml, type IconName } from './icons';
import { REGION_IN, hoursText, plural, ticksText } from './text';

export type ThreatLevel = '' | 'warn' | 'crit';

// Колір чипа: бурштин — від першого порога штурму, червоний — від останнього.
export function threatLevel(threat: number): ThreatLevel {
  if (threat >= ASSAULT_THRESHOLDS[ASSAULT_THRESHOLDS.length - 1]) return 'crit';
  if (threat >= ASSAULT_THRESHOLDS[0]) return 'warn';
  return '';
}

// Підказка чипа — правило загрози словами (пороги з ядра).
export function threatTitle(threat: number): string {
  return (
    'Загроза Розриву ' +
    threat +
    ' з ' +
    THREAT_MAX +
    ': на ' +
    ASSAULT_THRESHOLDS.join(', ') +
    ' — штурм вузла, на ' +
    THREAT_MAX +
    ' — поразка'
  );
}

// Трофеї складу порядком типів: «демон 2 · гончак 0 · голем 1 · око 0 · чемпіон 0».
// п22.7 (ADR-0189): рідкісний трофей «чемпіон» — останнім (рецепт «Еліксиру чемпіона»).
export function trophiesText(party: Party): string {
  return [
    ...BASE_KINDS.map((k) => ENEMY_KINDS[k].name.toLowerCase() + ' ' + party.research.trophies[k]),
    CHAMPION_TROPHY_NAME + ' ' + (party.research.trophies.champion ?? 0),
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
  if (c.status === 'перемога') return c.second ? 'Серце Розриву знищено — місто вільне.' : 'Браму Розриву зачинено — кампанію виграно.';
  if (c.third) return thirdNextText(party); // п30.7 (ADR-0252)
  if (c.second) return secondNextText(party); // п27.4 (ADR-0223)
  const next = nextKeyProject(party);
  if (next === null) {
    if (gateOpen(party)) return 'Брама Розриву відкрита — атакуйте її в «Операціях» або тапом по порталу на геосцені.';
    if (gateKeyDone(party) && c.status === 'триває') {
      const left = Math.max(1, Math.ceil(((c.gateReadyAt ?? 0) - party.geo.minute) / TICK_MINUTES));
      return 'Брама Розриву — нова спроба через ' + ticksText(left) + '.';
    }
    return 'Брама Розриву недоступна.';
  }
  const head = 'Наступний крок до Брами: «' + next.name + '»';
  const active = party.research.active.find((p) => p.id === next.id);
  if (active) return head + ' — у роботі, ' + active.invested + ' з ' + next.points + ' очок потоку.';
  if (goalLackText(party) !== null) return head; // аудит PR #516: «Бракує трофеїв» — окремим рядком, як у превʼю
  return head + ' — трофеїв досить, дослідіть у «Лабораторії» на картині бази.';
}

// п36.7 (ADR-0270; рішення власника «Тексти як є · схвалюю»): «що далі» «Зради в місті» — сліди й підозрювані, після
// викриття — зрадник і ритуал у його районі.
export function betrayalNextText(party: Party): string {
  const b = party.campaign.betrayal;
  if (!b) return '';
  if (b.score !== undefined) return 'Зраду викрито.';
  if (traitorExposed(b)) {
    const head = cap(traitorWord(b.traitor)) + ' — ' + HEAD_NOM[b.traitor] + '.';
    if (party.campaign.status !== 'триває' || betrayalFinaleOpen(party)) return head + ' Зірвіть ритуал у ' + REGION_IN[b.traitor] + '.';
    const left = Math.max(1, Math.ceil(((b.finaleReadyAt ?? 0) - party.geo.minute) / TICK_MINUTES));
    return head + ' Нова спроба ритуалу — через ' + ticksText(left) + '.';
  }
  return (
    'Зрада в місті: слідів ' +
    b.clues +
    ' з ' +
    BETRAYAL_CLUES +
    '. Підозрювані: ' +
    b.suspects.map((id) => HEAD_SHORT[id]).join(', ') +
    '.'
  );
}
// п40.3 (ADR-0277; рішення власника на картці п40.3): «що далі» облоги — доба й район штурму, «Остання оборона»
export function siegeNextText(party: Party): string {
  const s = party.campaign.siege;
  if (!s) return '';
  if (s.score !== undefined) return 'Місто втримано.';
  if (lastStandOpen(party)) return 'Остання оборона відкрита — бій в «Операціях».';
  // аудит PR #772: поразка партії (загроза 100) — «Остання оборона» вже не відкрита
  if (s.finaleReadyAt !== undefined && party.campaign.status === 'триває') {
    const left = Math.max(0.5, Math.ceil((s.finaleReadyAt - party.geo.minute) / TICK_MINUTES) / 2); // години, крок — тік (30 хв)
    return 'Остання оборона — нова спроба через ' + hoursText(left) + '.';
  }
  const head = 'Облога: доба ' + siegeDayShown(party) + ' з ' + SIEGE_DAYS + '.';
  return s.storm === undefined ? head : head + ' Штурм району — у «' + REGION_IN[s.storm.region] + '».';
}
// доба облоги для показу: 1..SIEGE_DAYS (після 10-ї — 10, поки «Остання оборона» не виграна)
export function siegeDayShown(party: Party): number {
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
        REGION_NAMES[s.storm.region] +
        ' · ' +
        hoursText(Math.max(0, s.storm.expiresAt - party.geo.minute) / 60) +
        '</span>'
      : '';
  // екран перемоги (без `storm`) — лише шкала, без підпису (поліпшення 2 на картці п40.3; аудит PR #772)
  const label = storm ? '<span class="siege-label">Облога: доба ' + now + ' з ' + SIEGE_DAYS + '</span>' : '';
  return label + '<span class="siege-bar" aria-hidden="true">' + cells + '</span>' + left;
}

// п27.4 (ADR-0223): «що далі» другої мети — печаті, повтор після поразки, «Серце».
export function secondNextText(party: Party): string {
  const c = party.campaign;
  const s = c.second;
  if (!s) return '';
  if (heartOpen(party)) return 'Серце Розриву відкрите — атакуйте його в «Операціях».';
  if (s.heartReadyAt !== undefined) {
    const left = Math.max(1, Math.ceil((s.heartReadyAt - party.geo.minute) / TICK_MINUTES));
    return 'Серце Розриву — нова спроба через ' + ticksText(left) + '.';
  }
  // аудит PR #592: усі печаті закрито, а «Серце» відкриває наступний тік кампанії
  if (sealsDone(c)) return 'Усі печаті закрито — Серце Розриву відкриється з плином часу.';
  const open = REGION_IDS.filter((id) => sealOpen(party, id));
  const head = 'Друга мета: закрийте Розрив у районах — печатей ' + s.sealed.length + ' з ' + REGION_IDS.length + '.';
  if (open.length > 0) return head + ' Печать чекає в «Операціях»: ' + open.map((id) => REGION_NAMES[id]).join(', ') + '.';
  return head + ' Нова спроба печаті — через добу після поразки.';
}

// п30.7 (ADR-0252): «що далі» третьої мети — наступна вилазка «по той бік» чи повтор після поразки.
export function thirdNextText(party: Party): string {
  const t = party.campaign.third;
  if (!t) return '';
  if (t.holdDay !== undefined) return 'Тримати місто. ' + heldText(party) + '.'; // п33.3 (ADR-0265 п. 4, 7)
  const head = 'Третя мета: вилазки по той бік — ' + t.sorties + ' з ' + SORTIES + '.';
  if (t.score !== undefined) return 'Аватара Голосу знищено — кампанію завершено.'; // п30.8 (ADR-0253)
  if (party.campaign.status !== 'триває') return head; // аудит PR #628: поразка — без «нової спроби»
  // п30.8 (ADR-0253): після вилазок — фінал «джерело Голосу»
  if (t.sorties >= SORTIES) {
    const tail =
      ' понад ' +
      SORTIE_TURN_LIMIT +
      ' ходів — загроза +' +
      ngThreatShown(party.campaign, THREAT_PER_EXTRA_TURN) +
      ' за хід, до +' +
      ngThreatShown(party.campaign, SORTIE_OVER_CAP * THREAT_PER_EXTRA_TURN) +
      '.';
    if (finaleOpen(party)) return 'Усі вилазки виграно. Фінал «джерело Голосу» чекає в «Операціях»: Аватар Голосу, евакуації немає,' + tail;
    const wait = Math.max(1, Math.ceil(((t.finaleReadyAt ?? 0) - party.geo.minute) / TICK_MINUTES));
    return 'Усі вилазки виграно. Нова спроба фіналу — через ' + ticksText(wait) + '.';
  }
  if (sortieOpen(party))
    return (
      head +
      ' Вилазка ' +
      (t.sorties + 1) +
      ' чекає в «Операціях»: евакуації немає, понад ' +
      SORTIE_TURN_LIMIT +
      ' ходів — загроза +' +
      ngThreatShown(party.campaign, THREAT_PER_EXTRA_TURN) +
      ' за хід, до +' +
      ngThreatShown(party.campaign, SORTIE_OVER_CAP * THREAT_PER_EXTRA_TURN) +
      '.'
    );
  const left = Math.max(1, Math.ceil(((t.sortieReadyAt ?? 0) - party.geo.minute) / TICK_MINUTES));
  return head + ' Нова спроба — через ' + ticksText(left) + '.';
}

// Рядок «Бракує трофеїв: …» для наступного ключового протоколу (не в роботі); null — не бракує.
export function goalLackText(party: Party): string | null {
  const next = nextKeyProject(party);
  if (next === null || party.campaign.status !== 'триває' || party.research.active.some((p) => p.id === next.id)) return null;
  return missingTrophies(party.research.trophies, next.trophies) ?? null;
}

// Короткі назви ланцюжка (превʼю власника: «◉ Анатомія → ○ Пеленг → ○ Ключ → ○ Брама»).
const SHORT_NAMES: Readonly<Record<string, string>> = { 'rift-anatomy': 'Анатомія', 'gate-bearing': 'Пеленг', 'gate-key': 'Ключ' };

// Ланцюжок: ✓ завершено, ◉ поточний крок, ○ далі; останній крок — Брама.
export function goalChain(party: Party): { text: string; cls: 'done' | 'now' | 'later' }[] {
  const out: { text: string; cls: 'done' | 'now' | 'later' }[] = [];
  let current = false;
  for (const p of KEY_PROJECTS) {
    const name = SHORT_NAMES[p.id] ?? p.name;
    if (party.research.completed.includes(p.id)) out.push({ text: '✓ ' + name, cls: 'done' });
    else if (!current) {
      current = true;
      out.push({ text: '◉ ' + name, cls: 'now' });
    } else out.push({ text: '○ ' + name, cls: 'later' });
  }
  const c = party.campaign;
  const won = c.status === 'перемога' || c.second !== undefined;
  out.push(won ? { text: '✓ Брама', cls: 'done' } : current ? { text: '○ Брама', cls: 'later' } : { text: '◉ Брама', cls: 'now' });
  // п27.4 (ADR-0223): друга мета — печаті районів і «Серце»
  const s = c.second;
  if (!s) return out;
  for (const id of REGION_IDS)
    out.push(s.sealed.includes(id) ? { text: '✓ ' + REGION_NAMES[id], cls: 'done' } : { text: '○ ' + REGION_NAMES[id], cls: 'later' });
  const heartWon = s.victoryDay !== null;
  out.push(
    heartWon ? { text: '✓ Серце', cls: 'done' } : sealsDone(c) ? { text: '◉ Серце', cls: 'now' } : { text: '○ Серце', cls: 'later' }
  );
  // п30.7 (ADR-0252): третя мета — вилазки «по той бік» по черзі
  const t = c.third;
  if (!t) return out;
  for (let i = 0; i < SORTIES; i++)
    out.push(
      i < t.sorties
        ? { text: '✓ Вилазка ' + (i + 1), cls: 'done' }
        : i === t.sorties
          ? { text: '◉ Вилазка ' + (i + 1), cls: 'now' }
          : { text: '○ Вилазка ' + (i + 1), cls: 'later' }
    );
  // п30.8 (ADR-0253): фінал «джерело Голосу»
  out.push(
    t.score !== undefined
      ? { text: '✓ Джерело', cls: 'done' }
      : t.sorties >= SORTIES
        ? { text: '◉ Джерело', cls: 'now' }
        : { text: '○ Джерело', cls: 'later' }
  );
  return out;
}

// «Штурми вузла: 1 з 3 (наступний — на загрозі 75)».
export function assaultsText(party: Party): string {
  const n = party.campaign.assaults ?? 0;
  const all = ASSAULT_THRESHOLDS.length;
  const head = 'Штурми вузла: ' + n + ' з ' + all;
  return n < all ? head + ' (наступний — на загрозі ' + ASSAULT_THRESHOLDS[n] + ')' : head;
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
  const first = 'Брама Розриву — ' + (c.victoryDay ?? geoDay(party.geo)) + '-а доба, рахунок ' + scoreNumber(c.score.total);
  const s = c.second;
  if (c.third?.score === undefined || s.score === null || s.victoryDay === null) return first;
  const second = first + ' · Серце Розриву — ' + s.victoryDay + '-а доба, рахунок ' + scoreNumber(s.score.total);
  // п36.7 (ADR-0270 п. 6): після «Зради» — і рядок третьої перемоги, і четвертий «Зраду викрито»
  // п40.3 (ADR-0277 п. 6): після облоги — і «Місто втримано»; режими — у порядку перемог
  const b = c.betrayal;
  const sg = c.siege;
  const later: { day: number; text: string }[] = [];
  if (b?.score !== undefined) later.push({ day: b.victoryDay ?? 0, text: 'Зраду викрито: ' + scoreNumber(b.score.total) });
  if (sg?.score !== undefined) later.push({ day: sg.victoryDay ?? 0, text: 'Місто втримано: ' + scoreNumber(sg.score.total) });
  if (later.length === 0 || c.third.victoryDay === undefined) return second;
  later.sort((x, y) => x.day - y.day);
  return (
    second +
    ' · Аватар Голосу — ' +
    c.third.victoryDay +
    '-а доба, рахунок ' +
    scoreNumber(c.third.score.total) +
    later.map((x) => ' · ' + x.text).join('')
  );
}

// Розклад рахунку: «зонди 3 × 100 · місії 5 × 150 · живі 4 × 50 · кредити 0,25 × 400».
// п47.4 (Т.460, ADR-0287 п. 3): на екрані — чотири плитки (значок, число, множник); слово кожної — у title
// й aria-label плитки (частина рядка дослівно), сам рядок — scoreLinesText (тести, диктор — через плитки).
type ScorePart = { icon: IconName; count: string; mult: string; label: string };
export function scoreParts(s: CampaignScore): ScorePart[] {
  const money = String(SCORE_PER_MONEY).replace('.', ',');
  return [
    {
      icon: 'probe',
      count: String(s.probesShotDown),
      mult: String(SCORE_PER_PROBE_SHOT_DOWN),
      label: 'зонди ' + s.probesShotDown + ' × ' + SCORE_PER_PROBE_SHOT_DOWN,
    },
    {
      icon: 'battle',
      count: String(s.missionsWon),
      mult: String(SCORE_PER_MISSION_WON),
      label: 'місії ' + s.missionsWon + ' × ' + SCORE_PER_MISSION_WON,
    },
    {
      icon: 'squad',
      count: String(s.veteransAlive),
      mult: String(SCORE_PER_VETERAN_ALIVE),
      label: 'живі ' + s.veteransAlive + ' × ' + SCORE_PER_VETERAN_ALIVE,
    },
    { icon: 'finance', count: scoreNumber(s.moneyLeft), mult: money, label: 'кредити ' + money + ' × ' + s.moneyLeft },
  ];
}
export function scoreLinesText(s: CampaignScore): string {
  return scoreParts(s)
    .map((x) => x.label)
    .join(' · ');
}
export function scoreTilesHtml(s: CampaignScore): string {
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
export function heldText(party: Party): string {
  const c = party.campaign;
  // аудит п33.3: після «протримались» — знахідний відмінок («1 добу», «2 доби», «5 діб»)
  return 'Протримались ' + plural(heldDays(c, c.defeatDay ?? geoDay(party.geo)), 'добу', 'доби', 'діб');
}

function defeatCause(party: Party): string {
  const c = party.campaign;
  if (c.status === 'поразка') {
    const head = 'Загроза Розриву досягла ' + THREAT_MAX + ' на ' + (c.defeatDay ?? geoDay(party.geo)) + '-й добі.';
    // п27.4 (ADR-0223): поразка в другій меті — перша перемога лишається в рахунку
    // п30.7 (аудит PR #628): поразка в третій меті — вилазки
    // п30.8 (аудит PR #629): після всіх вилазок — і фінал
    if (c.third?.holdDay !== undefined || c.betrayal || c.siege) return head; // п40.3: і в облозі; п33.3: «Тримати місто» — вилазки вже позаду; п36.7 — і в «Зраді»
    if (c.third)
      return (
        head +
        ' Третя мета: вилазок ' +
        c.third.sorties +
        ' з ' +
        SORTIES +
        (c.third.sorties >= SORTIES ? ', фінал «джерело Голосу» не взято.' : '.')
      );
    return c.second ? head + ' Друга мета: печатей ' + c.second.sealed.length + ' з ' + REGION_IDS.length + '.' : head;
  }
  return 'Банкрутство — немає боєготових і кредитів на вербування.'; // превʼю власника дослівно
}

export function victoryText(party: Party): string {
  // п30.8 (ADR-0253; рішення власника «Кінець кампанії»): третя перемога — кінець, п33.3 — «Нова гра+» чи «Тримати місто»
  // п40.3 (ADR-0277; рішення власника на картці п40.3): перемога в облозі — «Місто втримано»
  const sg = party.campaign.siege;
  if (siegeLatest(party.campaign) && sg?.victoryDay !== undefined)
    return 'Місто втримано: десять діб облоги, остання оборона виграна на ' + sg.victoryDay + '-й добі.';
  const b = party.campaign.betrayal;
  // п36.7 (ADR-0270; рішення власника «Тексти як є · схвалюю»): четверта перемога — «Зраду викрито»
  if (b?.victoryDay !== undefined)
    return traitorAcc(b.traitor) + ', ' + HEAD_ACC[b.traitor] + ', викрито, ритуал зірвано на ' + b.victoryDay + '-й добі.';
  const t = party.campaign.third;
  if (t?.victoryDay !== undefined) return 'Аватара Голосу знищено на ' + t.victoryDay + '-й добі — Розрив замовк, кампанію завершено.';
  const s = party.campaign.second;
  // п30.7 (ADR-0252): після «Серця» «Грати далі» — третя мета «По той бік»
  if (s?.victoryDay != null)
    return (
      'Серце Розриву знищено на ' +
      s.victoryDay +
      '-й добі — місто вільне. «Грати далі» — третя мета: вилазки по той бік Розриву, до джерела Голосу.'
    );
  // п27.4 (ADR-0223): після Брами «Грати далі» — друга мета
  return (
    'Брама Розриву зачинена на ' +
    (party.campaign.victoryDay ?? geoDay(party.geo)) +
    '-й добі. «Грати далі» — друга мета: закрити Розрив у районах і знищити його Серце.'
  );
}

// Чип загрози в шапці: число, смужка 0–100 з рисками порогів штурму, колір за рівнем.
export function renderThreatChip(party: Party): void {
  const t = party.campaign.threat;
  const chip = el('threat');
  const ticks = ASSAULT_THRESHOLDS.map((v) => '<s style="left:' + (v / THREAT_MAX) * 100 + '%"></s>').join('');
  chip.innerHTML =
    'Загроза <b id="threat-num">' +
    t +
    '</b><span class="tbar" aria-hidden="true"><i style="width:' +
    Math.min(100, (t / THREAT_MAX) * 100) +
    '%"></i>' +
    ticks +
    '</span>';
  chip.className = 'chip' + (threatLevel(t) === '' ? '' : ' ' + threatLevel(t));
  chip.title = threatTitle(t);
}

// Панель «Мета кампанії» (вкладка «Вузол»).
export function renderGoalPanel(party: Party): void {
  const box = el('campaign-goal');
  box.innerHTML = '';
  const line = (text: string, cls = ''): HTMLElement => {
    const d = document.createElement('div');
    d.textContent = text;
    if (cls !== '') d.className = cls;
    box.appendChild(d);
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
    box.appendChild(bar);
  }
  line(goalNextText(party), 'goal-next');
  const lack = goalLackText(party);
  if (lack !== null) line(lack, 'goal-lack').title = lack; // згорнута смуга обрізає рядок трьома крапками
  line('Трофеї: ' + trophiesText(party), 'goal-trophies');
  const chain = line('Ланцюжок: ', 'goal-chain');
  goalChain(party).forEach((step, i) => {
    if (i > 0) chain.append(' → ');
    const s = document.createElement('span');
    s.className = step.cls;
    s.textContent = step.text;
    chain.appendChild(s);
  });
  line(assaultsText(party), 'meta goal-assaults');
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
  }
  if (defeatShown) {
    const s = endScore(party);
    el('campaign-defeat-text').textContent = defeatText(party);
    el('campaign-defeat-score').textContent = scoreNumber(s.total);
    el('campaign-defeat-lines').innerHTML = scoreTilesHtml(s);
    // п33.6 (ADR-0265 п. 4, 7; Т.348): «Тримати місто» — рядок «Протримались N діб» під рахунком
    const held = party.campaign.third?.holdDay !== undefined;
    el('campaign-defeat-held').textContent = held ? heldText(party) + '.' : '';
    el('campaign-defeat-held').classList.toggle('hidden', !held);
  }
}
