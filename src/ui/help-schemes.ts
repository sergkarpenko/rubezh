// п35.4 (Т.362, ADR-0268 п. 4): п'ять схем «Як грати», які малює код (HTML і SVG, без зображень), замість абзаців:
// цикл зонда і ланцюжок до Брами зі шкалою загрози («Основи»), укриття і ціна AP («Бій»), три мети («Сюжет»).
// Числа й назви — з констант ядра (урок П9.1); схема — role="img" з підписом aria-label тими самими словами,
// тож екранний диктор і тести читають її як текст. Стилі — src/styles/help.css (`.hs-*`).
import { COVER_MULT, EVAC_AP_COST, GRENADE_AP_COST, HEAL_AP_COST, MOVE_AP_PER_CELL, OVERWATCH_AP_COST, RIFLE } from '../core/combat';
import { ASSAULT_THRESHOLDS, THREAT_MAX, THREAT_PER_DAY } from '../core/campaign';
import { KEY_PROJECTS } from '../core/research';
import { SORTIES } from '../core/third-goal';
import { makeSoldier } from '../core/mission';
import { BETRAYAL_FINALE_TURNS, BETRAYAL_FINALE_TURNS_EASY, RITUAL_CIRCLES } from '../core/betrayal';
import { LAST_STAND_TURNS, LAST_STAND_WAVES, SIEGE_ASSAULT_DAYS, SIEGE_DAYS, SIEGE_ENEMY_DAYS, SIEGE_ENEMY_DAYS_HARD } from '../core/siege';
import { ACCUSE_WAIT } from './story-texts';

const mult = (k: number): string => '×' + String(k).replace('.', ',');
const arrow = '<span class="hs-arr" aria-hidden="true">→</span>';
const node = (text: string, cls = ''): string => '<span class="hs-node' + (cls ? ' ' + cls : '') + '">' + text + '</span>';
const scheme = (cls: string, label: string, body: string): string =>
  '<div class="hs ' + cls + '" role="img" aria-label="' + label.replace(/"/g, '&quot;') + '">' + body + '</div>';

// 1. Цикл зонда: сітка → зонд → у повітрі — перехоплення; сів — місія → премія і трофеї.
export function probeCycleScheme(): string {
  return scheme(
    'hs-probe',
    'Цикл зонда: сенсорна сітка бачить зонд; у повітрі — перехоплення, приземлений — місія; перемога — премія і трофеї.',
    '<div class="hs-chain">' +
      node('Сітка', 'hs-teal') +
      arrow +
      node('Зонд', 'hs-rift') +
      '<span class="hs-fork">' +
      '<span class="hs-chain"><i>у повітрі</i>' +
      arrow +
      node('Перехоплення') +
      '</span>' +
      '<span class="hs-chain"><i>сів</i>' +
      arrow +
      node('Місія') +
      arrow +
      node('Премія · трофеї', 'hs-good') +
      '</span>' +
      '</span>' +
      '</div>'
  );
}

// 2. Ланцюжок протоколів до Брами і шкала загрози 0–THREAT_MAX з порогами штурмів.
export function gateChainScheme(): string {
  const names = KEY_PROJECTS.map((p) => '«' + p.name + '»');
  const marks = ASSAULT_THRESHOLDS.map((t) => '<span class="hs-mark" style="left:' + (t / THREAT_MAX) * 100 + '%">' + t + '</span>').join(
    ''
  );
  return scheme(
    'hs-gate',
    'Протоколи ' +
      names.join(' → ') +
      ' → Брама Розриву — фінальна місія, перемога. Загроза 0–' +
      THREAT_MAX +
      ': штурми на ' +
      ASSAULT_THRESHOLDS.join(', ') +
      ', на ' +
      THREAT_MAX +
      ' — поразка.',
    '<div class="hs-chain">' +
      names.map((n) => node(n, 'hs-amber')).join(arrow) +
      arrow +
      node('Брама Розриву', 'hs-rift') +
      '</div>' +
      '<div class="hs-threat"><span class="hs-bar"></span>' +
      '<span class="hs-mark hs-end" style="left:0">0</span>' +
      marks +
      '<span class="hs-mark hs-end hs-lose" style="left:100%">' +
      THREAT_MAX +
      '</span></div>' +
      '<div class="hs-legend"><span>загроза</span><span class="hs-assault">▲ штурм вузла</span><span class="hs-lose">' +
      THREAT_MAX +
      ' — поразка</span></div>'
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
    'Шанс по цілі: стіна з боку стрільця ' +
      mult(COVER_MULT.full) +
      ', низька перешкода ' +
      mult(COVER_MULT.half) +
      ', відкрита з флангу чи впритул ' +
      mult(COVER_MULT.none) +
      '.',
    tile('full', 'стіна', 'hs-good') + tile('half', 'низька', 'hs-amber-t') + tile('none', 'фланг', 'hs-bad')
  );
}

// 4. Ціна AP: смуга AP бійця і дії з ціною — клітинками тієї самої смуги.
export function apScheme(): string {
  const ap = makeSoldier('help', '').maxAp;
  const pips = (n: number): string => '<span class="hs-pips" aria-hidden="true">' + '<i></i>'.repeat(n) + '</span><b>' + n + '</b>';
  // аудит PR #711 (1): ціна пострілів — «Гарта» (у «Голки», «Шквала» й «Града» своя, ядро — WEAPONS.*.modes)
  const shots = RIFLE.modes.auto.shots;
  const acts: [string, number, string][] = [
    ['клітинка', MOVE_AP_PER_CELL, ''],
    ['евакуація', EVAC_AP_COST, ''],
    ['швидкий', RIFLE.modes.snap.apCost, ' «Гарта»'],
    ['дозор', OVERWATCH_AP_COST, ''],
    ['черга ×' + shots, RIFLE.modes.auto.apCost, ' «Гарта»'],
    ['граната', GRENADE_AP_COST, ''],
    ['гель', HEAL_AP_COST, ''],
    ['прицільний', RIFLE.modes.aimed.apCost, ' «Гарта»'],
  ];
  const said = (n: string, c: number, w: string): string =>
    n.startsWith('черга') ? 'черга' + w + ' ' + c + ' (' + shots + ' кулі)' : n + w + ' ' + c;
  return scheme(
    'hs-ap',
    'AP бійця — ' + ap + ' на хід. Ціна (постріли — «Гарт»): ' + acts.map(([n, c, w]) => said(n, c, w)).join(', ') + '.',
    '<div class="hs-aprow hs-apfull"><span>хід</span>' +
      pips(ap) +
      '<small>постріли — «Гарт»</small></div>' +
      acts.map(([n, c]) => '<div class="hs-aprow"><span>' + n + '</span>' + pips(c) + '</div>').join('')
  );
}

// 5. Три мети: Брама → «Серце» → «По той бік».
export function goalsScheme(): string {
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: текст під чинне значення сталої; зміниться стала — спрацює загальна гілка
  const sorties = SORTIES === 3 ? 'три' : String(SORTIES);
  const goal = (name: string, sub: string, cls: string): string =>
    '<span class="hs-goal ' + cls + '"><b>' + name + '</b><small>' + sub + '</small></span>';
  return scheme(
    'hs-goals',
    'Три мети: Брама Розриву (' +
      KEY_PROJECTS.length +
      ' протоколи) → «Серце Розриву» (печаті районів) → «По той бік» (' +
      sorties +
      ' вилазки і джерело Голосу).',
    '<div class="hs-chain">' +
      goal('Брама', KEY_PROJECTS.length + ' протоколи', 'hs-amber') +
      arrow +
      goal('«Серце»', 'печаті', 'hs-rift') +
      arrow +
      goal('«По той бік»', sorties + ' вилазки', 'hs-teal') +
      '</div>'
  );
}

// 6. «Зрада в місті» (п36.8, Т.374, ADR-0270 п. 8; рішення власника «Як радиш · схвалюю»): вузли й підпис — дослівно з
// переліку: «Обряд» → «Слід» → «Звинуватити» / «Чекати слідів» → «Зірвати ритуал»; кола й ходи — з констант ядра.
// п36.10 (Т.376, беклог 375 (а); рішення власника «Дописати · схвалюю»): ходи «складного» — у дужках (ADR-0272);
// п37.5 (Т.382): у дужках — «легкий» (10), «норма» й «складний» — 5.
// Фіолет культу — як кільце «Культиста».
// Множина: 1 коло / ходу (не вживається), 2–4 кола / ходи, 5+ кіл / ходів (11–14 — кіл / ходів).
function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return n + ' ' + one;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return n + ' ' + few;
  return n + ' ' + many;
}
export function betrayalScheme(): string {
  return scheme(
    'hs-betrayal',
    'Зрада в місті: кожен виграний «Обряд» дає слід, і з одного голови знято підозру. Влучне звинувачення відкриває «Зірвати ритуал»: ' +
      plural(RITUAL_CIRCLES, 'коло', 'кола', 'кіл') +
      ' за ' +
      plural(BETRAYAL_FINALE_TURNS, 'хід', 'ходи', 'ходів') +
      ' (на «легкому» — ' + // п37.5 (Т.382): «норма» — як «складний»
      BETRAYAL_FINALE_TURNS_EASY +
      ').',
    '<div class="hs-chain">' +
      '<i>«Зрада в місті»:</i>' +
      node('«Обряд»', 'hs-cult') +
      arrow +
      node('«Слід»') +
      arrow +
      node('«Звинуватити»', 'hs-amber') +
      '<i>/</i>' +
      node('«' + ACCUSE_WAIT + '»') +
      arrow +
      node('«Зірвати ритуал»', 'hs-good') +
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
export function siegeScheme(): string {
  // аудит PR #773: перелік діб — комами, «і» лише перед останньою; +1 ворог щодоби, якщо SIEGE_ENEMY_DAYS = 1
  const days = (acc: boolean): string => {
    const l = SIEGE_ASSAULT_DAYS.map((d) => dayOrd(d, acc));
    return l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' і ' + l[l.length - 1];
  };
  const every = (SIEGE_ENEMY_DAYS as number) === 1 ? 'щодоби' : 'кожні ' + plural(SIEGE_ENEMY_DAYS, 'доба', 'доби', 'діб');
  // Т.493 (ADR-0292): на «складному» — своє число діб
  const hard = (SIEGE_ENEMY_DAYS_HARD as number) === SIEGE_ENEMY_DAYS ? '' : ' (на «складному» — ' + SIEGE_ENEMY_DAYS_HARD + ')';
  return scheme(
    'hs-siege',
    'Облога міста: ' +
      plural(SIEGE_DAYS, 'доба', 'доби', 'діб') +
      ' щодоби «Штурм району» в одному з районів, ' +
      every +
      hard +
      ' +1 ворог. На ' +
      days(true) +
      ' добу — штурм бази. На ' +
      dayOrd(SIEGE_DAYS, true) +
      ' — «Остання оборона»: ' +
      plural(LAST_STAND_WAVES, 'хвиля', 'хвилі', 'хвиль') +
      ', тримати ' +
      plural(LAST_STAND_TURNS, 'хід', 'ходи', 'ходів') +
      ' ворогів. Виграв — «Місто втримано».',
    '<div class="hs-chain">' +
      '<i>«Облога міста»:</i>' +
      node('«Штурм району» щодоби', 'hs-rift') +
      arrow +
      node('штурм бази: ' + days(false) + ' доба', 'hs-amber') +
      arrow +
      node('«Остання оборона»: ' + dayOrd(SIEGE_DAYS, false) + ' доба', 'hs-rift') +
      arrow +
      node('«Місто втримано»', 'hs-good') +
      '</div>'
  );
}

// 8. «Перша доба» (п41.4, Т.410, ADR-0279: «Схема «Перша доба» в «Як грати» — кодом»): поради Яреми 4, 1, 2 і 6
// ланцюжком — техномант у «Лабораторії», перехоплення зонда, місія після посадки, загроза за добу (з ядра).
export function firstDayScheme(): string {
  return scheme(
    'hs-firstday',
    'Перша доба: найміть техноманта в «Лабораторії»; зонд у повітрі — перехопіть; зонд сів — запускайте місію; кінець доби — загроза +' +
      THREAT_PER_DAY +
      '.',
    '<div class="hs-chain">' +
      '<i>Перша доба:</i>' +
      node('техномант у «Лабораторії»', 'hs-amber') +
      arrow +
      node('зонд у повітрі — перехопити', 'hs-teal') +
      arrow +
      node('сів — місія', 'hs-good') +
      arrow +
      node('кінець доби: загроза +' + THREAT_PER_DAY, 'hs-rift') +
      '</div>'
  );
}
