// п35.4 (Т.362, ADR-0268 п. 4): п'ять схем «Як грати», які малює код (HTML і SVG, без зображень), замість абзаців:
// цикл зонда і ланцюжок до Брами зі шкалою загрози («Основи»), укриття і ціна AP («Бій»), три мети («Сюжет»).
// Числа й назви — з констант ядра (урок П9.1); схема — role="img" з підписом aria-label тими самими словами,
// тож екранний диктор і тести читають її як текст. Стилі — src/styles/help.css (`.hs-*`).
// п55.6а (Т.531, ADR-0301 п. 8–9): слова схем і підписи — зі словника (`hs.*`, `i18n/*/help.ts`), мовою інтерфейсу.
import { COVER_MULT, EVAC_AP_COST, GRENADE_AP_COST, HEAL_AP_COST, MOVE_AP_PER_CELL, OVERWATCH_AP_COST, RIFLE } from '../core/combat';
import { ASSAULT_THRESHOLDS, THREAT_MAX, THREAT_PER_DAY } from '../core/campaign';
import { KEY_PROJECTS } from '../core/research';
import { SORTIES } from '../core/third-goal';
import { makeSoldier } from '../core/mission';
import { BETRAYAL_FINALE_TURNS, BETRAYAL_FINALE_TURNS_EASY, RITUAL_CIRCLES } from '../core/betrayal';
import { LAST_STAND_TURNS, LAST_STAND_WAVES, SIEGE_ASSAULT_DAYS, SIEGE_DAYS, SIEGE_ENEMY_DAYS, SIEGE_ENEMY_DAYS_HARD } from '../core/siege';
import { ARMOR_PLATES_HP, GUN_MODULE_DAMAGE, PILOT_RANK_THRESHOLDS } from '../core/intercept';
import { accuseWait } from './story-texts';
import { lang, t } from './i18n';
import { projectText } from './core-names';

const mult = (k: number): string => '×' + String(k).replace('.', t('newGame.decimal'));
const arrow = '<span class="hs-arr" aria-hidden="true">→</span>';
const node = (text: string, cls = ''): string => '<span class="hs-node' + (cls ? ' ' + cls : '') + '">' + text + '</span>';
const scheme = (cls: string, label: string, body: string): string =>
  '<div class="hs ' + cls + '" role="img" aria-label="' + label.replace(/"/g, '&quot;') + '">' + body + '</div>';

// 1. Цикл зонда: сітка → зонд → у повітрі — перехоплення; сів — місія → премія і трофеї.
export function probeCycleScheme(): string {
  return scheme(
    'hs-probe',
    t('hs.probe.label'),
    '<div class="hs-chain">' +
      node(t('hs.probe.grid'), 'hs-teal') +
      arrow +
      node(t('hs.probe.probe'), 'hs-rift') +
      '<span class="hs-fork">' +
      '<span class="hs-chain"><i>' +
      t('hs.probe.air') +
      '</i>' +
      arrow +
      node(t('hs.probe.intercept')) +
      '</span>' +
      '<span class="hs-chain"><i>' +
      t('hs.probe.landed') +
      '</i>' +
      arrow +
      node(t('hs.probe.mission')) +
      arrow +
      node(t('hs.probe.reward'), 'hs-good') +
      '</span>' +
      '</span>' +
      '</div>'
  );
}

// 2. Ланцюжок протоколів до Брами і шкала загрози 0–THREAT_MAX з порогами штурмів.
export function gateChainScheme(): string {
  const names = KEY_PROJECTS.map((p) => t('help.q', { s: projectText(p.id) }));
  const marks = ASSAULT_THRESHOLDS.map(
    (th) => '<span class="hs-mark" style="left:' + (th / THREAT_MAX) * 100 + '%">' + th + '</span>'
  ).join('');
  return scheme(
    'hs-gate',
    t('hs.gate.label', { chain: names.join(' → '), max: THREAT_MAX, marks: ASSAULT_THRESHOLDS.join(', ') }),
    '<div class="hs-chain">' +
      names.map((n) => node(n, 'hs-amber')).join(arrow) +
      arrow +
      node(t('hs.gate.gate'), 'hs-rift') +
      '</div>' +
      '<div class="hs-threat"><span class="hs-bar"></span>' +
      '<span class="hs-mark hs-end" style="left:0">0</span>' +
      marks +
      '<span class="hs-mark hs-end hs-lose" style="left:100%">' +
      THREAT_MAX +
      '</span></div>' +
      '<div class="hs-legend"><span>' +
      t('hs.gate.threat') +
      '</span><span class="hs-assault">' +
      t('hs.gate.assault') +
      '</span><span class="hs-lose">' +
      t('hs.gate.lose', { max: THREAT_MAX }) +
      '</span></div>'
  );
}

// 3. Укриття: стрілець знизу (бірюзова стрілка), ціль — коло; стіна, низька перешкода, відкрита з флангу.
const coverSvg = (kind: 'full' | 'half' | 'none'): string =>
  '<svg viewBox="0 0 40 34" aria-hidden="true">' +
  (kind === 'full' ? '<rect x="7" y="16" width="26" height="5" class="hs-wall"/>' : '') +
  (kind === 'half' ? '<rect x="11" y="17" width="18" height="4" rx="1" class="hs-low"/>' : '') +
  (kind === 'none' ? '<rect x="4" y="2" width="4" height="24" class="hs-wall"/>' : '') +
  '<circle cx="20" cy="10" r="6" class="hs-target"/>' +
  '<path d="M20 31 V22 M16 25 L20 20 L24 25" class="hs-shot"/>' +
  '</svg>';
export function coverScheme(): string {
  const tile = (kind: 'full' | 'half' | 'none', name: string, cls: string): string =>
    '<span class="hs-tile">' +
    coverSvg(kind) +
    '<span><b class="' +
    cls +
    '">' +
    mult(COVER_MULT[kind]) +
    '</b><small>' +
    name +
    '</small></span></span>';
  return scheme(
    'hs-cover',
    t('hs.cover.label', { full: mult(COVER_MULT.full), half: mult(COVER_MULT.half), none: mult(COVER_MULT.none) }),
    tile('full', t('hs.cover.full'), 'hs-good') +
      tile('half', t('hs.cover.half'), 'hs-amber-t') +
      tile('none', t('hs.cover.none'), 'hs-bad')
  );
}

// 4. Ціна AP: смуга AP бійця і дії з ціною — клітинками тієї самої смуги.
export function apScheme(): string {
  const ap = makeSoldier('help', '').maxAp;
  const pips = (n: number): string => '<span class="hs-pips" aria-hidden="true">' + '<i></i>'.repeat(n) + '</span><b>' + n + '</b>';
  // аудит PR #711 (1): ціна пострілів — «Гарта» (у «Голки», «Шквала» й «Града» своя, ядро — WEAPONS.*.modes)
  const shots = RIFLE.modes.auto.shots;
  // [слово, ціна, вид]: 'shot' — постріл «Гарта», 'auto' — черга (у підписі — своїм рядком із числом куль)
  const rifle = t('hs.ap.rifle');
  const acts: [string, number, '' | 'shot' | 'auto'][] = [
    [t('hs.ap.move'), MOVE_AP_PER_CELL, ''],
    [t('hs.ap.evac'), EVAC_AP_COST, ''],
    [t('hs.ap.snap'), RIFLE.modes.snap.apCost, 'shot'],
    [t('hs.ap.overwatch'), OVERWATCH_AP_COST, ''],
    [t('hs.ap.auto', { shots }), RIFLE.modes.auto.apCost, 'auto'],
    [t('hs.ap.grenade'), GRENADE_AP_COST, ''],
    [t('hs.ap.medkit'), HEAL_AP_COST, ''],
    [t('hs.ap.aimed'), RIFLE.modes.aimed.apCost, 'shot'],
  ];
  const said = (n: string, c: number, kind: '' | 'shot' | 'auto'): string =>
    kind === 'auto' ? t('hs.ap.autoSaid', { rifle, ap: c, shots }) : n + (kind === 'shot' ? rifle : '') + ' ' + c;
  return scheme(
    'hs-ap',
    t('hs.ap.label', { ap, list: acts.map(([n, c, kind]) => said(n, c, kind)).join(', ') }),
    '<div class="hs-aprow hs-apfull"><span>' +
      t('hs.ap.turn') +
      '</span>' +
      pips(ap) +
      '<small>' +
      t('hs.ap.shots') +
      '</small></div>' +
      acts.map(([n, c]) => '<div class="hs-aprow"><span>' + n + '</span>' + pips(c) + '</div>').join('')
  );
}

// 5. Три мети: Брама → «Серце» → «По той бік».
export function goalsScheme(): string {
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: текст під чинне значення сталої; зміниться стала — спрацює загальна гілка
  const sorties = SORTIES === 3 ? t('hs.goals.three') : String(SORTIES);
  const goal = (name: string, sub: string, cls: string): string =>
    '<span class="hs-goal ' + cls + '"><b>' + name + '</b><small>' + sub + '</small></span>';
  return scheme(
    'hs-goals',
    t('hs.goals.label', { n: KEY_PROJECTS.length, sorties }),
    '<div class="hs-chain">' +
      goal(t('hs.goals.gate'), t('hs.goals.protocols', { n: KEY_PROJECTS.length }), 'hs-amber') +
      arrow +
      goal(t('hs.goals.heart'), t('hs.goals.seals'), 'hs-rift') +
      arrow +
      goal(t('hs.goals.beyond'), t('hs.goals.sorties', { sorties }), 'hs-teal') +
      '</div>'
  );
}

// 6. «Зрада в місті» (п36.8, Т.374, ADR-0270 п. 8; рішення власника «Як радиш · схвалюю»): вузли й підпис — дослівно з
// переліку: «Обряд» → «Слід» → «Звинуватити» / «Чекати слідів» → «Зірвати ритуал»; кола й ходи — з констант ядра.
// п36.10 (Т.376, беклог 375 (а); рішення власника «Дописати · схвалюю»): ходи «складного» — у дужках (ADR-0272);
// п37.5 (Т.382): у дужках — «легкий» (10), «норма» й «складний» — 5.
// Фіолет культу — як кільце «Культиста».
// Множина — формами словника (`hs.circles`, `hs.turns`, `hs.waves`, `unit.days`) за `Intl.PluralRules` мови.
export function betrayalScheme(): string {
  return scheme(
    'hs-betrayal',
    // п37.5 (Т.382): «норма» — як «складний»
    t('hs.betrayal.label', {
      circles: t('hs.circles', { n: RITUAL_CIRCLES }),
      turns: t('hs.turns', { n: BETRAYAL_FINALE_TURNS }),
      easy: BETRAYAL_FINALE_TURNS_EASY,
    }),
    '<div class="hs-chain">' +
      '<i>' +
      t('hs.betrayal.head') +
      '</i>' +
      node(t('hs.betrayal.rite'), 'hs-cult') +
      arrow +
      node(t('hs.betrayal.trail')) +
      arrow +
      node(t('hs.betrayal.accuse'), 'hs-amber') +
      '<i>/</i>' +
      node(t('hs.betrayal.wait', { s: accuseWait() })) +
      arrow +
      node(t('hs.betrayal.ritual'), 'hs-good') +
      '</div>'
  );
}

// 7. «Облога міста» (п40.4, Т.403, ADR-0277 п. 7; рішення власника «Як у переліку · схвалюю»): вузли й підпис — дослівно
// з переліку потоку; доби, хвилі й ходи — з констант ядра (п40.5 може їх змінити, ADR-0277 п. 10).
// Порядковий жіночого роду «доба»: називний (4-та, 8-ма) і знахідний (4-ту, 8-му); 11–19 — -та / -ту (аудит PR #773).
export function dayOrd(n: number, acc: boolean): string {
  const d = n % 10;
  const teen = n % 100 >= 11 && n % 100 <= 19;
  const [nom, a] = teen
    ? ['та', 'ту']
    : d === 1
      ? ['ша', 'шу']
      : d === 2
        ? ['га', 'гу']
        : d === 3
          ? ['тя', 'тю']
          : d === 7 || d === 8
            ? ['ма', 'му']
            : ['та', 'ту'];
  return n + '-' + (acc ? a : nom);
}
// п55.6а (Т.531): порядковий англійською — 1st, 2nd, 3rd, 4th; 11–13 — th
const enOrd = (n: number): string => {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const d = n % 10;
  return n + (teen ? 'th' : d === 1 ? 'st' : d === 2 ? 'nd' : d === 3 ? 'rd' : 'th');
};
// п56.5 (Т.554): порядковий німецькою — «4.», «10.» (рід і відмінок не змінюють запису)
export const langOrd = (n: number): string => (lang() === 'uk' ? String(n) : lang() === 'de' ? n + '.' : enOrd(n));
const dayOrdText = (n: number, acc: boolean): string => (lang() === 'uk' ? dayOrd(n, acc) : langOrd(n));
export function siegeScheme(): string {
  // аудит PR #773: перелік діб — комами, «і» лише перед останньою; +1 ворог щодоби, якщо SIEGE_ENEMY_DAYS = 1
  const days = (acc: boolean): string => {
    const l = SIEGE_ASSAULT_DAYS.map((d) => dayOrdText(d, acc));
    return l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + t('help.and') + l[l.length - 1];
  };
  const every =
    (SIEGE_ENEMY_DAYS as number) === 1 ? t('hs.siege.daily') : t('hs.siege.every', { days: t('unit.days', { n: SIEGE_ENEMY_DAYS }) });
  // Т.493 (ADR-0292): на «складному» — своє число діб
  const hard = (SIEGE_ENEMY_DAYS_HARD as number) === SIEGE_ENEMY_DAYS ? '' : t('hs.siege.hard', { n: SIEGE_ENEMY_DAYS_HARD });
  return scheme(
    'hs-siege',
    t('hs.siege.label', {
      days: t('unit.days', { n: SIEGE_DAYS }),
      every,
      hard,
      assaultDays: days(true),
      lastDay: dayOrdText(SIEGE_DAYS, true),
      waves: t('hs.waves', { n: LAST_STAND_WAVES }),
      turns: t('hs.turns', { n: LAST_STAND_TURNS }),
    }),
    '<div class="hs-chain">' +
      '<i>' +
      t('hs.siege.head') +
      '</i>' +
      node(t('hs.siege.storm'), 'hs-rift') +
      arrow +
      node(t('hs.siege.assault', { days: days(false) }), 'hs-amber') +
      arrow +
      node(t('hs.siege.stand', { day: dayOrdText(SIEGE_DAYS, false) }), 'hs-rift') +
      arrow +
      node(t('hs.siege.held'), 'hs-good') +
      '</div>'
  );
}

// 8. «Перша доба» (п41.4, Т.410, ADR-0279: «Схема «Перша доба» в «Як грати» — кодом»): поради Яреми 4, 1, 2 і 6
// ланцюжком — техномант у «Лабораторії», перехоплення зонда, місія після посадки, загроза за добу (з ядра).
export function firstDayScheme(): string {
  return scheme(
    'hs-firstday',
    t('hs.firstDay.label', { n: THREAT_PER_DAY }),
    '<div class="hs-chain">' +
      '<i>' +
      t('hs.firstDay.head') +
      '</i>' +
      node(t('hs.firstDay.lab'), 'hs-amber') +
      arrow +
      node(t('hs.firstDay.probe'), 'hs-teal') +
      arrow +
      node(t('hs.firstDay.landed'), 'hs-good') +
      arrow +
      node(t('hs.firstDay.end', { n: THREAT_PER_DAY }), 'hs-rift') +
      '</div>'
  );
}

// 9. Пілот перехоплювача (п59.3, Т.582, ADR-0314 п. 9): збитий зонд → зірка пілота (пороги з ядра); «Кузня» → модулі
// машини (гарматний і «Бронеплити», числа з ядра).
export function pilotScheme(): string {
  const [, one, two, three] = PILOT_RANK_THRESHOLDS;
  return scheme(
    'hs-pilot',
    t('hs.pilot.label', { one, two, three, gun: GUN_MODULE_DAMAGE, hp: ARMOR_PLATES_HP }),
    '<div class="hs-chain">' +
      node(t('hs.pilot.downed'), 'hs-rift') +
      arrow +
      node('★ ' + one) +
      node('★★ ' + two) +
      node('★★★ ' + three, 'hs-good') +
      '</div>' +
      '<div class="hs-chain">' +
      node(t('hs.pilot.forge'), 'hs-teal') +
      arrow +
      node(t('hs.pilot.gun', { n: GUN_MODULE_DAMAGE })) +
      node(t('hs.pilot.plates', { n: ARMOR_PLATES_HP })) +
      '</div>'
  );
}
