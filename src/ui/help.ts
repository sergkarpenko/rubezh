// П9.1 (Фаза 9, EARS): екран «Як грати» — онбординг нового гравця без README:
// легенда геосцени, мета кампанії (ADR-0033), керування (тап-тап, гарячі
// клавіші). Числа економіки і ваги рахунку читаються з констант ядра
// (economy.ts/campaign.ts) — єдине джерело правди, без дублювання у тексті
// (урок П8.6: числа балансу мінялись тунінгом, статичні тексти дрейфують).
// Показ: перший візит (усі слоти сейвів порожні або сховище недоступне) —
// автоматично; кнопка «?» у топбарі — будь-коли. Ядро src/core не
// змінюється (ADR-0002) — модуль лише імпортує його константи.

import { DAILY_ALLOWANCE, HIRE_PRICE, MISSION_BONUS, incidentBonus } from '../core/economy';
import { COVER_MULT, EVAC_AP_COST, STIM_AP_BONUS } from '../core/combat';
import { FIGHTER_REPAIR_COST, MAX_FIGHTERS } from '../core/intercept';
import {
  TRUST_BONUS_MIN,
  TRUST_INCIDENT_LOST,
  TRUST_INCIDENT_WON,
  TRUST_MISSION_WON,
  TRUST_PROBE_LEFT_DETECTED,
  TRUST_PROBE_LEFT_UNDETECTED,
} from '../core/regions';
import { INCIDENT_WINDOW_MINUTES } from '../core/incidents';
import { SENSOR_RANGE } from '../core/geo';
import { BONUS_TEXT } from './regions-panel';
import { INTERCEPTOR_COST, WORKSHOP_CATALOG } from '../core/workshop';
import {
  ASSAULT_THRESHOLDS,
  SCORE_PER_MISSION_WON,
  SCORE_PER_MONEY,
  SCORE_PER_PROBE_SHOT_DOWN,
  SCORE_PER_VETERAN_ALIVE,
  THREAT_MAX,
  THREAT_MISSION_WON,
  THREAT_PER_DAY,
  THREAT_PROBE_LEFT_DETECTED,
  THREAT_PROBE_LEFT_UNDETECTED,
} from '../core/campaign';
import {
  BASE_LAB_SLOTS,
  BASE_SQUAD_SIZE,
  CHAMPION_TROPHY_NAME,
  KEY_PROJECTS,
  LEVEL_THRESHOLDS,
  MAX_SQUAD_SIZE,
  SCIENTIST_SALARY,
  SQUAD_PROJECTS,
} from '../core/research';
import { ENEMY_KINDS } from '../core/enemies';
import { RANK_NAMES } from '../core/career';
import { BOILER_TICKS_CUT, MECHANIC_TICKS_CUT, MODULES } from '../core/base';
import { CHAMPION_BROOD_MULT, CHAMPION_CHANCE, CHAMPION_HP_MULT, CHAMPION_THREAT, ENEMY_BROODS } from '../core/broods';
import { ANCHOR_ARMOR, ANCHOR_EVERY, ANCHOR_HP, ANCHOR_MAX, CIVILIANS, EXTRA_ENEMY_FROM, RESCUE_NEED } from '../core/mission';
import { el } from './dom';

// Залежності від шару застосунку (main.ts): стан слотів і сховища від панелі
// збереження (ADR-0026). Екран не знає, як саме зберігаються сейви.
export interface HelpDeps {
  storageOk(): boolean; // localStorage доступний
  slotsEmpty(): boolean; // усі 3 слоти сейвів порожні
}

export interface Help {
  open(): void;
  close(): void;
  isOpen(): boolean;
  maybeShowOnFirstVisit(): void; // EARS Фази 9: перший візит — показати
}

// EARS Фази 9: «якщо гравець уперше відкриває прев'ю (немає сейвів у слотах),
// то показується екран "Як грати"». Недоступне сховище — сейвів теж немає.
export function isFirstVisit(storageOk: boolean, slotsEmpty: boolean): boolean {
  return !storageOk || slotsEmpty;
}

// Контент екрана (конкатенація рядків — стиль шару відображення, панель —
// клас .panel з index.html; клавіші — за ev.code, друковані як латиниця).
// п20.5: множник укриття — «×0,5», з комою, як у меню на ворогові
const mult = (k: number): string => '×' + String(k).replace('.', ',');

function helpHtml(): string {
  const bonusScout = MISSION_BONUS['розвідник'];
  const bonusHarvester = MISSION_BONUS['збирач'];
  return (
    '<div class="panel help-box">' +
    // п22.7 (ADR-0189, рішення власника «А. Вкладки»): вкладки «Основи» / «Розвиток» — у рядку заголовка
    // (висота «Основ» — як до п22.7, гейт 736 px на 1366 × 768)
    '<div class="help-head"><h2>Як грати</h2><div class="help-tabs" role="tablist">' +
    '<button type="button" id="btn-help-tab-basics" role="tab" aria-selected="true" aria-controls="help-basics">Основи</button>' +
    '<button type="button" id="btn-help-tab-growth" role="tab" aria-selected="false" aria-controls="help-growth">Розвиток</button>' +
    '<button type="button" id="btn-help-tab-city" role="tab" aria-selected="false" aria-controls="help-city">Місто</button>' +
    '</div></div>' +
    '<div class="help-cols" id="help-basics" role="tabpanel">' +
    '<div><h3>Легенда</h3><ul>' +
    '<li><b>Вузол «Рубіж»</b> — ваш штаб: загін і перший перехоплювач живуть у ньому.</li>' +
    // п19.4: «зона виявлення» прибрано — місце для рядка «Регіони» (гейт висоти 736 px)
    '<li><b>Сенсорна сітка</b> (пунктирна рамка навколо вузла) — зонди Розриву видно лише всередині неї.</li>' +
    '<li><b>Зонди Розриву</b> — «розвідник» і «збирач»: у повітрі їх можна перехопити, приземлений відкриває вікно місії.</li>' +
    '<li><b>Перехоплення</b> — перехоплювач атакує зонд у повітрі; дистанцію бою вибираєте кожен раунд, можна відступити.</li>' +
    '<li><b>Місії</b> — загін оперативників висаджується до приземленого зонду; перемога дає премію, поразка — рани; досвід підвищує звання, з «Бійця» — роль із дією раз за бій (клавіша R).</li>' +
    // Т.90 (рішення власника 20.11.2026, кандидат 91): правило евакуації (ADR-0075); ціна — з ядра
    '<li><b>Евакуація</b> — плитка «Евакуація» або клавіша V, ' +
    EVAC_AP_COST +
    ' AP, лише з синьої клітинки висадки. Якщо евакуювати всіх, хто лишився на полі, премії за місію немає; останнього бійця гра перепитає.</li>' +
    '</ul></div>' +
    // п18.5 (ADR-0157; рішення власника «А. Повні»): ланцюжок до Брами, загроза з числами, поразка, вороги
    // за загрозою; числа й назви — з констант ядра (урок П9.1); «Рахунок» — коротший рядок (висота 1366 × 768)
    '<div><h3>Мета кампанії</h3><ul>' +
    '<li><b>Перемога</b> — виграти фінальну місію «Брама Розриву». Її відкривають протоколи ' +
    KEY_PROJECTS.map((p) => '«' + p.name + '»').join(' → ') +
    '; їм потрібні трофеї — по одному за ворога, вбитого у виграній місії.</li>' +
    '<li><b>Загроза</b> 0–' +
    THREAT_MAX +
    ': +' +
    THREAT_PER_DAY +
    ' за добу, +' +
    THREAT_PROBE_LEFT_DETECTED +
    ' за виявлений зонд, що відлетів без бою (+' +
    THREAT_PROBE_LEFT_UNDETECTED +
    ' — невиявлений), −' +
    -THREAT_MISSION_WON +
    ' за виграну місію. На ' +
    ASSAULT_THRESHOLDS.slice(0, -1).join(', ') +
    ' і ' +
    ASSAULT_THRESHOLDS[ASSAULT_THRESHOLDS.length - 1] +
    ' демони штурмують вузол; на ' +
    THREAT_MAX +
    ' — поразка.</li>' +
    '<li><b>Поразка</b> — загроза ' +
    THREAT_MAX +
    ' або банкрутство (немає боєготових і кредитів на вербування).</li>' +
    '<li><b>Вороги</b>: із загрози ' +
    ENEMY_KINDS.hound.fromThreat +
    ' гончак (кігті впритул), з ' +
    ENEMY_KINDS.golem.fromThreat +
    ' голем (броня ' +
    ENEMY_KINDS.golem.armor +
    '), з ' +
    ENEMY_KINDS.eye.fromThreat +
    ' око (промінь до ' +
    ENEMY_KINDS.eye.weapon.range +
    ').</li>' +
    '<li>Кредити: дотація до ' +
    DAILY_ALLOWANCE +
    '/добу · премії за місію ' +
    bonusScout +
    ' (розвідник) / ' +
    bonusHarvester +
    ' (збирач) · вербування оперативника ' +
    HIRE_PRICE +
    ' · ремонт перехоплювача ' +
    FIGHTER_REPAIR_COST +
    ' · перехоплювач ' +
    INTERCEPTOR_COST +
    '.</li>' +
    '<li>Рахунок: ' +
    SCORE_PER_PROBE_SHOT_DOWN +
    ' за зонд · ' +
    SCORE_PER_MISSION_WON +
    ' за місію · ' +
    SCORE_PER_VETERAN_ALIVE +
    ' за живого · ' +
    String(SCORE_PER_MONEY).replace('.', ',') +
    ' за кредит.</li>' +
    '</ul></div>' +
    '<div><h3>Керування</h3><ul>' +
    // Т.43: «До події» і зупинки «+1 доба» одним пунктом — довідка має вміщатись у 1366 × 768 (гейт e2e)
    // п23.8 (ADR-0199, звірка ADR-0135): зупинка на інциденті (п23.6, time-control.ts) — і в тексті; рядок «+1 доба»
    // коротший за попередній (гейт висоти 736 px)
    '<li>Час: «+1 тік (30 хв)» (T), «До події» (пробіл) і «+1 доба» (D) — сенсорна сітка шукає зонди лише під час руху часу. «До події» стає на першій події (зонд, протокол, «Кузня», одужання, ремонт, штурм, інцидент), «+1 доба» — на зонді, штурмі чи інциденті.</li>' +
    // Т.130: рядок «Q — наступний боєць» додав рядок довідки зі шрифтом CI (757 > 736 px) — прибрано «мишка і дотик працюють однаково»
    // Т.131: «тап по демону — меню пострілів» — коротшим текстом рядка, без нового рядка довідки (висота з DejaVu — на межі гейта)
    '<li>Бій: дії — плитки тулбара збоку; тап по клітинці — прев’ю ходу, повторний тап — хід; тап по демону — меню пострілів.</li>' +
    '<li>Гарячі клавіші: <b>1</b> — швидкий постріл · <b>2</b> — прицільний · <b>3</b> — черга · <b>Q</b> — наступний боєць · <b>O</b> — дозор · <b>M</b> — гель · <b>G</b> — граната · <b>V</b> — евакуація · <b>E</b> — кінець ходу · <b>Esc</b> — скасувати · <b>N</b> — «Наступний крок».</li>' +
    '</ul></div>' +
    // T.39: блок «Наука і спорядження» — числа з констант ядра, базова ціна
    // (SCIENTIST_SALARY, BASE_LAB_SLOTS); розкладка сітки — в index.html (.help-cols)
    '<div><h3>Наука і спорядження</h3><ul>' +
    // п19.4 (ADR-0159 п. 1–5, 15): регіони й перехоплювачі — у четвертому блоці (перші два — на межі гейта
    // висоти 736 px); рядки «Техноманти», «Протокол», «Кузня» — коротші, той самий зміст (рішення власника Т.207)
    '<li><b>Райони</b>: довіра −' +
    -TRUST_PROBE_LEFT_DETECTED +
    ' / −' +
    -TRUST_PROBE_LEFT_UNDETECTED +
    ' за зонд, що відлетів без бою (виявлений / ні), +' +
    TRUST_MISSION_WON +
    ' за виграну місію; дотація — за довірою, на 0 район виходить.</li>' +
    '<li><b>Техноманти</b> досліджують протоколи: від 1 очка потоку і ' +
    SCIENTIST_SALARY +
    ' кр. за добу кожен; до ' +
    BASE_LAB_SLOTS +
    ' протоколів одночасно.</li>' +
    '<li><b>«Кузня»</b>: протокол відкриває предмет чи зброю — замовте виготовлення; там же — до ' +
    MAX_FIGHTERS +
    ' перехоплювачів.</li>' +
    // п20.5 (рішення власника «А. Як на аркуші»): «Кузня» і «Видача» коротші — місце для «Укриття» (гейт 736 px)
    '<li><b>Видача</b>: зброя й предмети — у вікні перед вильотом; гель, граната й заряд витрачаються в бою.</li>' +
    // п20.5 (ADR-0169; рішення власника «А. Як на аркуші»): укриття одним рядком — множники з COVER_MULT
    '<li><b>Укриття</b>: стіна — шанс ' +
    mult(COVER_MULT.full) +
    ', ящик — ' +
    mult(COVER_MULT.half) +
    ', фланг — ' +
    mult(COVER_MULT.none) +
    '.</li>' +
    '</ul></div>' +
    '</div>' +
    growthHtml() +
    cityHtml() +
    // П10.2: версія гри — константа __APP_VERSION__ зі зборки (vite define з
    // package.json, vite.config.ts); число не дублюється у тексті (урок П9.1).
    '<p class="help-version">Версія ' +
    __APP_VERSION__ +
    '</p>' +
    '<button id="btn-help-close">Грати</button>' +
    '</div>'
  );
}

// п22.7 (ADR-0189): вкладка «Розвиток» — рядки Фази 22 (дерево, загін, техноманти, модулі, казан, виводки,
// чемпіони); числа й назви — з констант ядра (урок П9.1).
const pctText = (k: number): string => Math.round(k * 100) + ' %';
function growthHtml(): string {
  const brood = (id: 'ash' | 'rust' | 'shadow'): string => '«' + ENEMY_BROODS[id].name + '»';
  return (
    '<div class="help-cols hidden" id="help-growth" role="tabpanel">' +
    '<div><h3>Загін</h3><ul>' +
    '<li><b>Шлях бійця</b>: ' +
    RANK_NAMES.map((r) => '«' + r + '»').join(' → ') +
    // «двох» — словом: тип CAREER_TREE — пара (кортеж із двох), інше число не скомпілюється
    '. Із «Бійця» — роль, із «Сержанта» — одна з двох спеціалізацій ролі, із «Ветерана» — одна з двох навичок; вибір — у вікні після місії, смуга шляху — у картці ростера.</li>' +
    '<li><b>Розмір загону</b>: ' +
    BASE_SQUAD_SIZE +
    ' бійці, протоколи ' +
    SQUAD_PROJECTS.map((p) => '«' + p.name + '»').join(' і ') +
    ' — до ' +
    MAX_SQUAD_SIZE +
    // п22.8 (ADR-0190): надбавка — лише з п'ятим (EXTRA_ENEMY_FROM)
    '; із ' +
    EXTRA_ENEMY_FROM +
    '-м бійцем — ще один ворог у бою.</li>' +
    '</ul></div>' +
    '<div><h3>Лабораторія</h3><ul>' +
    '<li><b>Техноманти</b>: дослідник — очки потоку за рівнем, алхімік — варить у казані, механік — «Кузня» −' +
    pctText(MECHANIC_TICKS_CUT) +
    ' часу за рівень (діє найкращий механік). Рівні ' +
    LEVEL_THRESHOLDS.slice(1)
      .map((_, i) => i + 2)
      .join(' і ') +
    ' — після ' +
    LEVEL_THRESHOLDS.slice(1).join(' і ') +
    ' протоколів у штаті.</li>' +
    '<li><b>Модулі бази</b>: «' +
    MODULES.stand.name +
    '» — четвертий слот після «Розширення лабораторії», «' +
    MODULES.boiler.name +
    '» — «Кузня» −' +
    pctText(BOILER_TICKS_CUT) +
    ' часу за рівень, «' +
    MODULES.cauldron.name +
    '» II — дві порції за раз.</li>' +
    '<li><b>Казан</b>: «Стимулятор» (+' +
    STIM_AP_BONUS +
    ' AP за 0 AP, клавіша S; «Авто» вживає сам), «Щит» (поглинає перше влучання), «' +
    WORKSHOP_CATALOG.elixir.name +
    '» (обидва); кредити й трофеї, видача — у вікні перед вильотом.</li>' +
    '</ul></div>' +
    '<div><h3>Розрив</h3><ul>' +
    '<li><b>Виводки</b>: ' +
    brood('ash') +
    ' +' +
    ENEMY_BROODS.ash.damage +
    ' шкоди, ' +
    brood('rust') +
    ' +' +
    ENEMY_BROODS.rust.armor +
    ' броні, ' +
    brood('shadow') +
    ' — шанс по ній ' +
    mult(ENEMY_BROODS.shadow.evade) +
    ' (демон — лише аурою); виводок — за районом посадки, на штурмі — один, у Брамі — усі три.</li>' +
    '<li><b>Чемпіони</b>: із загрози ' +
    CHAMPION_THREAT +
    ' — у ' +
    pctText(CHAMPION_CHANCE) +
    ' місій зонда й інциденту (не на штурмі й не в Брамі) іменний ворог із вінцем ♛: HP ' +
    mult(CHAMPION_HP_MULT) +
    ', особливість виводку ' +
    mult(CHAMPION_BROOD_MULT) +
    ' (у «Тіні» шанс по ньому ' +
    mult(Math.round((1 - (1 - ENEMY_BROODS.shadow.evade) * CHAMPION_BROOD_MULT) * 100) / 100) +
    '); убитий дає трофей «' +
    CHAMPION_TROPHY_NAME +
    '» для «' +
    WORKSHOP_CATALOG.elixir.name +
    '».</li>' +
    '</ul></div>' +
    '</div>'
  );
}

// п23.6 (ADR-0197): вкладка «Місто» — рядки Фази 23 (інциденти, «Порятунок», «Якір», бонуси районів, сенсор
// ангара, мапи районів і вода); окремою вкладкою — «Основи» і «Розвиток» уже на межі гейта висоти 1024 × 768.
// Числа — з констант ядра (урок П9.1).
function cityHtml(): string {
  return (
    '<div class="help-cols hidden" id="help-city" role="tabpanel">' +
    '<div><h3>Інциденти</h3><ul>' +
    '<li><b>Інцидент</b> — подія району, видна без радара (ромб на мапі, панель «Інциденти»): з’являється на межі доби, вікно ' +
    INCIDENT_WINDOW_MINUTES / 60 +
    ' год. Розв’язаний — довіра району +' +
    TRUST_INCIDENT_WON +
    ' і премія ' +
    incidentBonus() +
    ' кр.; провалений, пропущений чи покинутий евакуацією — −' +
    -TRUST_INCIDENT_LOST +
    '.</li>' +
    '<li><b>Порятунок цивільних</b>: ' +
    CIVILIANS +
    ' цивільних без зброї в дальньому куті — ведіть їх, як бійців, до синьої клітинки висадки і евакуюйте (V); врятуйте хоча б ' +
    RESCUE_NEED +
    '.</li>' +
    '<li><b>Якір Розриву</b>: нерухомий, не стріляє, HP ' +
    ANCHOR_HP +
    ', броня ' +
    ANCHOR_ARMOR +
    '; кожні ' +
    ANCHOR_EVERY +
    ' ходи демонів кличе демона (до ' +
    ANCHOR_MAX +
    ' за бій). Знищено якір — перемога, навіть якщо демони лишились.</li>' +
    '</ul></div>' +
    '<div><h3>Райони</h3><ul>' +
    '<li><b>Бонус довіри</b> (★ у «Районах») — від ' +
    TRUST_BONUS_MIN +
    ': Порт — ' +
    BONUS_TEXT.west +
    ', Шпилі — ' +
    BONUS_TEXT.north +
    ', Промзона — ' +
    BONUS_TEXT.east +
    ', Нетрі — ' +
    BONUS_TEXT.south +
    '.</li>' +
    '<li><b>Сенсор ангара</b>: ангар з перехоплювачем бачить зонди на ' +
    SENSOR_RANGE +
    ' клітинки довкола (пунктирна рамка); ангар «Шпилів» — сам вузол.</li>' +
    '<li><b>Мапи місій</b> — за районом: Порт — контейнери й вода, Шпилі — колони й лави, Промзона — цехи й труби, Нетрі — провулки. Воду не пройти, але стріляти над нею можна.</li>' +
    '</ul></div>' +
    '</div>'
  );
}

export function createHelp(deps: HelpDeps): Help {
  const screen = el('help-screen');
  screen.innerHTML = helpHtml();

  function open(): void {
    showTab('btn-help-tab-basics'); // кожне відкриття — з «Основ»
    screen.classList.remove('hidden');
    el<HTMLButtonElement>('btn-help-close').focus(); // Т.73: фокус на кнопку «Грати»
  }
  function close(): void {
    screen.classList.add('hidden');
  }
  // Кнопка «Грати» — створюється контентом вище, зв'язує її сам модуль
  // (патерн динамічних кнопок панелей); статичну «?» у топбарі зв'язує main.ts.
  el('btn-help-close').onclick = close;
  // п22.7: перемикання вкладок — лише вигляд (стан гри не змінюється)
  const tabs: [string, string][] = [
    ['btn-help-tab-basics', 'help-basics'],
    ['btn-help-tab-growth', 'help-growth'],
    ['btn-help-tab-city', 'help-city'], // п23.6
  ];
  function showTab(id: string): void {
    for (const [btn, pane] of tabs) {
      el(btn).setAttribute('aria-selected', String(btn === id));
      el(pane).classList.toggle('hidden', btn !== id);
    }
  }
  for (const [btn] of tabs) el(btn).onclick = () => showTab(btn);

  return {
    open,
    close,
    isOpen: () => !screen.classList.contains('hidden'),
    maybeShowOnFirstVisit: () => {
      if (isFirstVisit(deps.storageOk(), deps.slotsEmpty())) open();
    },
  };
}
