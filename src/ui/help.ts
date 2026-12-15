// П9.1 (Фаза 9, EARS): екран «Як грати» — онбординг нового гравця без README:
// легенда геосцени, мета кампанії (ADR-0033), час і старт; п24.6 (ADR-0205) — вкладка «Бій» (керування мишею,
// клавішами й дотиком, AP, зброя, укриття, вороги). Числа економіки і ваги рахунку читаються з констант ядра
// (economy.ts/campaign.ts) — єдине джерело правди, без дублювання у тексті
// (урок П8.6: числа балансу мінялись тунінгом, статичні тексти дрейфують).
// Показ: перший візит (усі слоти сейвів порожні або сховище недоступне) —
// автоматично; кнопка «?» у топбарі — будь-коли. Ядро src/core не
// змінюється (ADR-0002) — модуль лише імпортує його константи.

import { DAILY_ALLOWANCE, HIRE_PRICE, MISSION_BONUS, hirePrice, incidentBonus } from '../core/economy';
import {
  BALCONY_ACCURACY,
  BALCONY_VISION,
  EVAC_AP_COST,
  GRENADE_RANGE,
  OVERWATCH_ACC_PENALTY,
  STIM_AP_BONUS,
  JAM_RADIUS,
  SMOKE_TURNS,
  VISION_RANGE,
} from '../core/combat';
import { WEAPONS, WEAPON_IDS } from '../core/weapons';
import { ZOOM_MAX } from './field-zoom';
import { iconSvgHtml, type IconName } from './icons';
import { FIGHTER_REPAIR_COST, MAX_FIGHTERS } from '../core/intercept';
import {
  REGION_NAMES,
  TRUST_BONUS_MIN,
  PATRON_LOSS_PCT,
  TRUST_INCIDENT_LOST,
  TRUST_INCIDENT_REWARD,
  TRUST_INCIDENT_WON,
  TRUST_MISSION_WON,
  TRUST_PROBE_LEFT_DETECTED,
  TRUST_PROBE_LEFT_UNDETECTED,
  createRegions,
  type RegionId,
} from '../core/regions';
import { INCIDENT_WINDOW_MINUTES, PAIR_CHANCE, REWARD_TROPHY_MULT } from '../core/incidents';
import { SENSOR_RANGE, TICK_MINUTES } from '../core/geo';
import { BONUS_TEXT } from './regions-panel';
import { THEMES as COLOR_THEMES } from './theme';
import { THEMES as MUSIC_THEMES } from './music';
import { DAY_FROM, DAY_TO } from './daylight';
import {
  BREW_LEVEL,
  HEAVY_ARMOR,
  HEAVY_ARMOR_AP_PENALTY,
  INTERCEPTOR_COST,
  LIGHT_ARMOR_AP_BONUS,
  LIGHT_ARMOR_HP_BONUS,
  WORKSHOP_CATALOG,
  itemName,
} from '../core/workshop';
import {
  forgePrice,
  SCORE_PER_MISSION_WON,
  SCORE_PER_MONEY,
  SCORE_PER_PROBE_SHOT_DOWN,
  SCORE_PER_VETERAN_ALIVE,
  THREAT_BATTLE_LOST,
  THREAT_HEART_LOST,
  THREAT_MISSION_WON,
  THREAT_PER_DAY,
  THREAT_PER_EXTRA_TURN,
  THREAT_PROBE_LEFT_DETECTED,
  THREAT_PROBE_LEFT_UNDETECTED,
  ALLY_ALLOWANCE_PCT,
  ALLY_PACT_FLOOR,
  ALLY_SALARY_PCT,
  ALLY_THREAT_PER_DAY,
  ALLY_TROPHY_MULT,
  HOLD_DAYS_PER_ENEMY,
  HOLD_ENEMIES_MAX,
  HOLD_ENEMY_STEP,
  NG_PLUS_ENEMIES,
  NG_PLUS_ENEMIES_FROM,
  NG_PLUS_MAX,
  NG_PLUS_THREAT_PCT,
} from '../core/campaign';
import { NG_PLUS_VETERANS } from '../core/new-game-plus';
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
import { ENEMY_KINDS, ENEMY_NAMES, SWARM_SIZE, VOICE_DAMAGE, VOICE_EVERY, type EnemyKind } from '../core/enemies';
import { enemyFaceStyle, esc } from './enemy-menu';
import { FINALE_ESCORT, FINALE_ESCORT_BY_PRESET, SORTIES, SORTIE_ENEMIES, SORTIE_OVER_CAP, SORTIE_TURN_LIMIT } from '../core/third-goal';
import { BEYOND_SIZE } from '../core/beyond';
import { SCENARIOS } from '../core/scenarios';
import { RANK_NAMES } from '../core/career';
import {
  ALCHEMY_NEAR_LAB_PCT,
  BARRACKS_HIRE_CUT_PCT,
  BASE_FLOORS,
  BASE_PLACES,
  BOILER_NEAR_FORGE_CUT,
  BOILER_TICKS_CUT,
  BUILD_TICKS,
  HIRE_CUT_CAP_PCT,
  INFIRMARY_CUT_PCT,
  INFIRMARY_NEAR_BARRACKS_PCT,
  MAX_BASE_TURRETS,
  MECHANIC_TICKS_CUT,
  POST_TURRET_HP,
  ROOMS,
  SENSOR_BONUS_CAP,
  SENSOR_RADAR_CAP,
  type RoomKind,
} from '../core/base';
import { hoursText } from './text';
import { CHAMPION_BROOD_MULT, CHAMPION_CHANCE, CHAMPION_HP_MULT, CHAMPION_THREAT, ENEMY_BROODS } from '../core/broods';
import {
  ANCHOR_ARMOR,
  ANCHOR_EVERY,
  ANCHOR_HP,
  ANCHOR_MAX,
  CIVILIANS,
  CIVILIAN_HP,
  DARK_VISION,
  COURIER_ARMOR,
  COURIER_HP,
  COURIER_TURNS,
  DEFENSE_TURNS,
  SABOTAGE_FUSE,
  DEFENSE_WAVE,
  DEFENSE_WAVES_AFTER,
  EXTRA_ENEMY_FROM,
  GENERATOR_ARMOR,
  GENERATOR_HP,
  NEST_CAP,
  NEST_EVERY,
  REINFORCE_THREAT,
  REINFORCE_THREAT_2,
  REINFORCE_WARN_AFTER,
  RESCUE_NEED,
} from '../core/mission';
import { AI_WAIT_LIMIT, RETREAT_HP } from '../core/ai';
import { ALLY_PACT_THREAT, DEAL_DAYS, PATRON_DAY, STORY_MONEY, STORY_THREAT, STORY_THREATS, STORY_TRUST } from '../core/story';
import { SEAL_RETRY_MINUTES, SEAL_RETURN_TRUST } from '../core/second-goal';
import { HEART_ENEMIES, HEART_ESCORT, NODE_HP } from '../core/assault';
import { CAST_RANGE, MEND_AMOUNT, PLANT_AP_COST, WARD_AMOUNT } from '../core/combat';
import { COURIER_THREAT, NEST_GAP_DAYS, NEST_THREAT, SABOTAGE_THREAT } from '../core/incidents';
import { DOCTRINE_NAMES, DOCTRINE_TIER1, DOCTRINE_TIER2, PATRON_LOSS_LABEL, STORY_SPEAKERS } from './story-texts';
import { DOCTRINE_IDS, DOCTRINE_WINS } from '../core/doctrine';
import { el } from './dom';
import { itemIconHtml, type ItemIconId } from './item-icon';
import { ROOM_CELLS } from './base-view';
import { missionSceneUrl, type MissionSceneId } from './loadout';
import { weaponIconHtml } from './weapon-icon';
import { speakerHtml } from './story-card';
import { INCIDENT_TITLE } from './incidents-panel';
import roomsUrl from '../../assets/base-rooms.webp';
import floorWestUrl from '../../assets/district-floor-west.webp';
import floorNorthUrl from '../../assets/district-floor-north.webp';
import floorEastUrl from '../../assets/district-floor-east.webp';
import floorSouthUrl from '../../assets/district-floor-south.webp';
import {
  apScheme,
  betrayalScheme,
  coverScheme,
  firstDayScheme,
  gateChainScheme,
  goalsScheme,
  probeCycleScheme,
  siegeScheme,
} from './help-schemes';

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
// клас .panel з src/styles/; клавіші — за ev.code, друковані як латиниця).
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
    // п24.6 (ADR-0200 п. 7, 16): четверта вкладка «Бій» — друга, як у плані «Основи · Бій · Розвиток · Місто»
    '<button type="button" id="btn-help-tab-battle" role="tab" aria-selected="false" aria-controls="help-battle">Бій</button>' +
    '<button type="button" id="btn-help-tab-growth" role="tab" aria-selected="false" aria-controls="help-growth">Розвиток</button>' +
    '<button type="button" id="btn-help-tab-city" role="tab" aria-selected="false" aria-controls="help-city">Місто</button>' +
    // п27.8 (ADR-0227): п'ята вкладка — сюжетні картки, друга мета, звук і погода Фази 27
    '<button type="button" id="btn-help-tab-story" role="tab" aria-selected="false" aria-controls="help-story">Сюжет</button>' +
    // п30.5 (ADR-0250; рішення власника «Сьома вкладка «Рішення»»): розвилки, доктрина, покровитель, угоди, нагорода й пари
    '<button type="button" id="btn-help-tab-decisions" role="tab" aria-selected="false" aria-controls="help-decisions">Рішення</button>' +
    // п29.6 (ADR-0240; рішення власника «Шоста вкладка»): істоти, місії й боси Фази 29
    '<button type="button" id="btn-help-tab-foes" role="tab" aria-selected="false" aria-controls="help-foes">Вороги й спорядження</button>' +
    '</div></div>' +
    '<div class="help-cols" id="help-basics" role="tabpanel">' +
    '<div><h3>Легенда</h3><ul>' +
    '<li><b>Вузол «Рубіж»</b> — ваш штаб: загін і перший перехоплювач живуть у ньому.</li>' +
    // п19.4: «зона виявлення» прибрано — місце для рядка «Регіони» (гейт висоти 736 px)
    // п24.6 (173): рамка сітки — бірюзова, межі районів — бурштиновий пунктир (src/ui/panels.ts, regions-panel.ts)
    '<li><b>Сенсорна сітка</b> (бірюзова пунктирна рамка навколо вузла й ангарів) — зонди Розриву видно лише всередині неї.</li>' +
    // п35.4 (Т.362, ADR-0268 п. 4): цикл зонда — схемою замість рядків «Зонди Розриву», «Перехоплення» і «Місії»
    '</ul>' +
    probeCycleScheme() +
    '<ul>' +
    '<li><b>Зонди</b> — «розвідник» і «збирач». <b>Перехоплення</b>: дистанцію вибираєте щораунду, можна відступити. <b>Місія</b>: трофеї — по одному за ворога, убитого у виграній місії (їх потребують протоколи); поразка — рани; досвід дає звання, з «Бійця» — роль із дією раз за бій (R).</li>' +
    // Т.90 (рішення власника 20.11.2026, кандидат 91): правило евакуації (ADR-0075); ціна — з ядра
    '<li><b>Евакуація</b> — плитка «Евакуація» або клавіша V, ' +
    EVAC_AP_COST +
    ' AP, лише з синьої клітинки висадки. Якщо евакуювати всіх, хто лишився на полі, премії за місію немає; останнього бійця гра перепитає.</li>' +
    '</ul></div>' +
    // п18.5 (ADR-0157; рішення власника «А. Повні»): ланцюжок до Брами, загроза з числами, поразка, вороги
    // за загрозою; числа й назви — з констант ядра (урок П9.1); «Рахунок» — коротший рядок (висота 1366 × 768)
    // п35.4 (Т.362, ADR-0268 п. 4): ланцюжок до Брами і шкала загрози — схемою замість рядків «Перемога» і «Поразка»
    // та порогів штурмів у рядку «Загроза»
    '<div><h3>Мета кампанії</h3>' +
    gateChainScheme() +
    '<ul>' +
    '<li><b>Загроза</b>: +' +
    THREAT_PER_DAY +
    ' за добу, +' +
    THREAT_PROBE_LEFT_DETECTED +
    ' за виявлений зонд, що відлетів без бою (+' +
    THREAT_PROBE_LEFT_UNDETECTED +
    ' — невиявлений), −' +
    -THREAT_MISSION_WON +
    ' за виграну місію, ±' + // п34.2 (Т.351, ADR-0267 Т1): вибір на сюжетній картці
    STORY_THREAT +
    ' — сюжетна картка. Штурм без боєготових програно без бою; банкрутство (немає боєготових і кредитів на вербування) — теж поразка.</li>' +
    '<li>Кредити: дотація до ' +
    DAILY_ALLOWANCE +
    '/добу · премії за місію ' +
    bonusScout +
    ' (розвідник) / ' +
    bonusHarvester +
    // п24.6 (231 (г)): у дужках — з бонусом району (★, на старті діють усі чотири): ціна, яку гравець бачить у грі
    ' (збирач) · вербування оперативника ' +
    HIRE_PRICE +
    ' (★ ' +
    REGION_NAMES.south +
    ' — ' +
    hirePrice(undefined, createRegions()) +
    ') · ремонт перехоплювача ' +
    FIGHTER_REPAIR_COST +
    ' · перехоплювач ' +
    INTERCEPTOR_COST +
    ' (★ ' +
    REGION_NAMES.west +
    ' — ' +
    forgePrice(INTERCEPTOR_COST, undefined, createRegions()) +
    ').</li>' +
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
    // п24.6 (ADR-0200 п. 16): керування боєм — у вкладці «Бій»; тут — геосцена, старт, навчання, «Сценарії» (215 (в))
    '<div><h3>Час і старт</h3><ul>' +
    // Т.43: «До події» і зупинки «+1 доба» одним пунктом; п23.8 (ADR-0199): зупинка на інциденті (time-control.ts);
    // п24.6: перелік подій «До події» — у README (гейт висоти 736 px)
    '<li>Час: <b>T</b> — «+1 тік (30 хв)», <b>пробіл</b> — «До події», <b>D</b> — «+1 доба»; зонди шукаються, лише поки йде час. «До події» стає на першій події, «+1 доба» — на зонді, штурмі чи інциденті.</li>' +
    '<li><b>«Наступний крок»</b> (N) підказує, що зробити далі.</li>' +
    // п24.4 (ADR-0203): смуга вкладок геосцени на дотику до 1100 px
    // GEO_TABS_QUERY: дотик і ширина до 1100 px — телефон, iPad 11″ у портреті (аудит PR #570)
    '<li>На дотику до 1100 px (телефон, iPad у портреті) геосцена — вкладками внизу.</li>' +
    // п24.5 (ADR-0204): картки навчання, «Пропустити навчання», тумблер у «Налаштуваннях»
    '<li><b>Навчання</b> — підказки за першими подіями партії; вимкнути — у «Налаштуваннях».</li>' +
    // Т.218 (ADR-0172): «Сценарії» — посилання в рядку версії стартового екрана
    '<li><b>«Сценарії»</b> (рядок версії на старті) — ' +
    SCENARIOS.length +
    ' віх пізньої гри від бота; ваші збереження не змінюються.</li>' +
    '</ul></div>' +
    // T.39: блок «Наука і спорядження» — числа з констант ядра, базова ціна
    // (SCIENTIST_SALARY, BASE_LAB_SLOTS); розкладка сітки — в index.html (.help-cols)
    '<div><h3>Наука і спорядження</h3><ul>' +
    // п19.4 (ADR-0159 п. 1–5, 15): рядки «Техноманти», «Протокол», «Кузня» — коротші, той самий зміст (рішення
    // власника Т.207); п24.6 (ADR-0205): рядок довіри районів — у «Місті», «Укриття» — у «Бою»
    '<li><b>Техноманти</b> досліджують протоколи: від 1 очка потоку і ' +
    SCIENTIST_SALARY +
    ' кр. за добу кожен; до ' +
    BASE_LAB_SLOTS +
    ' протоколів одночасно.</li>' +
    // п24.6 (173): «Пробивний заряд» — кредити й трофей гончака
    '<li><b>«Кузня»</b>: протокол відкриває предмет чи зброю — замовте виготовлення («Пробивний заряд» — ще й трофей гончака); там же — до ' +
    MAX_FIGHTERS +
    ' перехоплювачів.</li>' +
    // п20.5 (рішення власника «А. Як на аркуші»): «Кузня» і «Видача» коротші — місце для «Укриття» (гейт 736 px)
    // п24.6 (173): гарматний модуль ставиться в картці перехоплювача (панель «Перехоплювачі»)
    '<li><b>Видача</b>: зброя й предмети — у вікні перед вильотом, гарматний модуль — у картці перехоплювача; гель, граната й заряд витрачаються в бою.</li>' +
    '</ul>' +
    // п41.4 (Т.410, ADR-0279): схема «Перша доба» — поради Яреми ланцюжком, під «Наукою і спорядженням»
    firstDayScheme() +
    '</div>' +
    '</div>' +
    battleHtml() +
    growthHtml() +
    cityHtml() +
    storyHtml() +
    decisionsHtml() + // п30.5
    foesHtml() + // п29.6
    // П10.2: версія гри — константа __APP_VERSION__ зі зборки (vite define з
    // package.json, vite.config.ts); число не дублюється у тексті (урок П9.1).
    '<p class="help-version">Версія ' +
    __APP_VERSION__ +
    '</p>' +
    '<button id="btn-help-close">Грати</button>' +
    '</div>'
  );
}

// п24.6 (ADR-0200 п. 7, 16): вкладка «Бій» — керування мишею, клавішами й дотиком (235 (в)), хід і AP з числами карток
// навчання (237 (д)), зброя з силою й дальністю (208 (е)), укриття з трьома видами низьких перешкод (207 (г)), вороги
// з іменами й бюстами (215 (в)), «загін вибув — поразка» (231 (г)). Числа — з констант ядра (урок П9.1).
const range = (d: [number, number]): string => d[0] + '–' + d[1];
function weaponText(id: (typeof WEAPON_IDS)[number]): string {
  const w = WEAPONS[id];
  const name = w.name.slice(w.name.indexOf('«')); // «Гарт», «Шквал» … — назва без типу
  return '<b>' + name + '</b> ' + range(w.damage) + ' / ' + w.range;
}
// п47.4 (Т.460, ADR-0287 п. 1): рядок «Клавіші» — клавіша і значок дії (той самий, що на кнопці тулбара), без слова:
// слово — у підказці (title) і aria-label; на дотику рядок схований (CSS, pointer: coarse). Висота вкладки не росте (гейт висоти).
export const HELP_KEYS: readonly (readonly [key: string, icon: IconName, word: string])[] = [
  ['1', 'snap', 'швидкий'],
  ['2', 'aimed', 'прицільний'],
  ['3', 'auto', 'черга'],
  ['O', 'ow', 'дозор'],
  ['M', 'medkit', 'гель'],
  ['G', 'grenade', 'граната'],
  ['S', 'stim', 'стимулятор'],
  ['H', 'shell', 'снаряд / струмінь'],
  ['D', 'smoke', 'шашка'],
  ['J', 'jammer', 'глушник'],
  ['R', 'dash', 'дія ролі'],
  ['P', 'position', '«Позиція»'],
  ['V', 'evac', 'евакуація'],
  ['C', 'charge', 'заряд'],
  ['E', 'end', 'кінець ходу'],
  ['Esc', 'cancel', 'скасувати'],
];
function keysHtml(): string {
  const key = ([k, icon, word]: (typeof HELP_KEYS)[number]): string =>
    `<span class="help-key" role="img" aria-label="${k} — ${word}" title="${word}"><kbd>${k}</kbd>${iconSvgHtml(icon, 'help-key-icon')}</span>`;
  return '<li class="help-keys"><b>Клавіші</b>: ' + HELP_KEYS.map(key).join(' ') + '</li>';
}
function battleHtml(): string {
  const k = ENEMY_KINDS;
  return (
    '<div class="help-cols hidden" id="help-battle" role="tabpanel">' +
    '<div><h3>Керування</h3><ul>' +
    '<li><b>Мишею</b>: клік по бійцю чи його картці в смузі загону — вибір (Q — наступний); клік по клітинці — шлях і ціна в AP, повторний — хід; клік по демону — меню пострілів; «Авто» — авто-бій (з «Позицією» — у дозорі), «Стоп» — вручну; колесо чи щипок трекпада — масштаб до ×' +
    String(ZOOM_MAX).replace('.', ',') +
    '.</li>' +
    keysHtml() +
    // field-zoom.ts: подвійний тап у клітинку з прев’ю (зона ходу, ціль) — тап-тап дії, а не масштаб (аудит PR #570)
    '<li><b>Дотиком</b>: те саме тапом (тап — прев’ю, повторний тап — дія); розведіть два пальці або двічі тапніть поза зоною ходу — поле до ×' +
    String(ZOOM_MAX).replace('.', ',') +
    ', тягніть пальцем — зсув, «Усе поле» — назад; без збільшення палець на полі гортає сторінку.</li>' +
    '</ul></div>' +
    '<div><h3>Хід і вогонь</h3><ul>' +
    // п35.4 (Т.362, ADR-0268 п. 4): ціна AP — схемою замість рядка «AP»
    '</ul>' +
    apScheme() +
    '<ul>' +
    // triggerOverwatch: ціль, що рухається, у межах дальності зброї на лінії вогню (аудит PR #570)
    '<li><b>Дозор</b> (O): у хід демонів боєць один раз стріляє (точність ' +
    mult(OVERWATCH_ACC_PENALTY) +
    ') у демона, що рушив у межах дальності на лінії вогню.</li>' +
    '<li><b>Зброя</b> (шкода / дальність): ' +
    WEAPON_IDS.map(weaponText).join(', ') +
    '; «Шквал» — лише швидкий, «Голка» — прицільний, «Град» — черга з ' +
    WEAPONS.mg.modes.auto.shots +
    ' куль; граната — до ' +
    GRENADE_RANGE +
    ' клітинок; відстань у межах дальності на шанс не впливає.</li>' +
    '<li><b>Огляд</b> — ' +
    VISION_RANGE +
    ' клітинок; живий юніт, якого видно, закриває огляд і вогонь за собою.</li>' +
    '</ul></div>' +
    // п35.4 (Т.362, ADR-0268 п. 4): укриття — схемою замість рядка «Стіна … низька перешкода … фланг»
    '<div><h3>Укриття</h3>' +
    coverScheme() +
    '<ul>' +
    '<li><b>Низька</b> (ящики, відбійник, уламки) — не пройти, огляду й вогню не закриває. Граната й кігті укриття не знають.</li>' +
    '<li><b>Щиток</b> на місці кола цілі ходу — найслабше укриття клітинки від видимих демонів; меню на ворогові — укриття цілі.</li>' +
    '</ul>' +
    battleWorldHtml() + // п26.5 (ADR-0217)
    '</div>' +
    '<div><h3>Вороги й результат</h3><ul>' +
    // п21.5 (ADR-0179): «<Тип> <ім'я>» і бюст у меню на ворогові
    '<li><b>Вороги</b> — з іменем («' +
    k.demon.name +
    ' ' +
    ENEMY_NAMES.demon[0] +
    '») і мальованим бюстом у меню на ворогові: демон; із загрози ' +
    k.hound.fromThreat +
    ' гончак (кігті впритул), з ' +
    k.golem.fromThreat +
    ' голем (броня ' +
    k.golem.armor +
    '), з ' +
    k.eye.fromThreat +
    ' око (промінь до ' +
    k.eye.weapon.range +
    ').</li>' +
    // mission.ts: «Порятунок» — евакуйовано RESCUE_NEED = половину цивільних (без числа — «1 цивільних»)
    '<li><b>Перемога</b> — знищено всіх ворогів (у «Якорі» — якір), у «Порятунку» — евакуйовано половину цивільних; трофеї, а за місію зонда чи інциденту — ще й премія.</li>' +
    // mission.ts missionOutcome: живих бійців на полі немає і ніхто з загону не евакуйований — поразка
    '<li><b>Загін вибув</b> (живих бійців на полі немає і жодного бійця не евакуйовано) — поразка, навіть якщо цивільних уже врятовано.</li>' +
    '</ul>' +
    battleMapsHtml() + // п26.5 (ADR-0217)
    '</div>' +
    '</div>'
  );
}

// п26.5 (ADR-0217; ADR-0213 п. 19): розділ «Ворог і мапа» вкладки «Бій» — ШІ, значки наміру, підкріплення,
// засідка, бочки, темрява, балкони; числа — з констант ядра (урок П9.1)
function battleWorldHtml(): string {
  // у клітинці «Укриття», мапи районів — у клітинці «Вороги й результат» (battleMapsHtml): окремий ряд сітки
  // (+343 px) не вміщається в гейт висоти 736 px на 1366 × 768 і 1024 × 768
  return (
    '<h3>Ворог і мапа</h3><ul>' +
    '<li><b>ШІ</b> оминає ваш дозор (чекає ≤ ' +
    AI_WAIT_LIMIT +
    ' ходи), іде з флангу (легкий і норма — з укриття чи здалеку), поранений (≤ ' +
    Math.round(RETREAT_HP * 100) +
    ' % HP) раз відступає; над ворогом — <b>око</b> (дозор) чи <b>стрілка</b> (відступ).</li>' +
    '<li><b>⚑ Підкріплення</b> місії зонда з загрози ' +
    REINFORCE_THREAT +
    ' (з ' +
    REINFORCE_THREAT_2 +
    ' — двоє): розрив на краю після ' +
    REINFORCE_WARN_AFTER +
    '-го ходу демонів. ≈ Кожна третя висадка зонда — <b>засідка</b>.</li>' +
    '</ul>'
  );
}

// п26.5: особливості мап районів — під «Вороги й результат» (у правій клітинці другого ряду є місце)
function battleMapsHtml(): string {
  return (
    '<h3>Мапи районів</h3><ul>' +
    '<li><b>Промзона</b>: бочка (постріл 1–3 чи граната) вибухає, як граната. <b>Нетрі</b>: огляд ' +
    DARK_VISION +
    ', ліхтар — 3 × 3. <b>Шпилі</b>: балкон +' +
    BALCONY_VISION +
    ' огляду, +' +
    Math.round(BALCONY_ACCURACY * 100) +
    ' % влучності.</li>' +
    '</ul>'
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
    // п27.7 (ADR-0226 п. 11): від 761 px «База» (найвищий стовпчик) — праворуч на всю висоту вкладки (`.help-base`, index.html),
    // «Загін», «Розрив» і «Лабораторія» — ліворуч одне під одним (гейт e2e висоти «Розвитку» на 1024 × 768 — 736 px);
    // вужче — один стовпчик у порядку розмітки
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
    ' (демон — лише аурою); виводок — за районом посадки, на штурмі — один, у Брамі й «Серці» — усі три.</li>' +
    '<li><b>Чемпіони</b>: із загрози ' +
    CHAMPION_THREAT +
    ' — у ' +
    pctText(CHAMPION_CHANCE) +
    ' місій зонда, інциденту, печаті й «Серця» (не на штурмі й не в Брамі) іменний ворог із вінцем ♛: HP ' +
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
    '<div><h3>Лабораторія</h3><ul>' +
    '<li><b>Техноманти</b>: дослідник — очки потоку за рівнем, алхімік — варить в «Алхімічній», механік — «Кузня» −' +
    pctText(MECHANIC_TICKS_CUT) +
    ' часу за рівень (діє найкращий механік). Рівні ' +
    LEVEL_THRESHOLDS.slice(1)
      .map((_, i) => i + 2)
      .join(' і ') +
    ' — після ' +
    LEVEL_THRESHOLDS.slice(1).join(' і ') +
    ' протоколів у штаті.</li>' +
    // п49.3 (Т.475, ADR-0289 A): значок рецепта (item-icons.png) перед назвою — aria-hidden, назва поруч
    '<li><b>Варіння</b> («Алхімічна»): ' +
    brewIcon('stim') +
    '«Стимулятор» (+' +
    STIM_AP_BONUS +
    ' AP за 0 AP, клавіша S; «Авто» вживає сам), ' +
    brewIcon('shield') +
    '«Щит» (поглинає перше влучання; алхімік ' + // п34.2 (Т.351, ADR-0267 Т4): рівні рецептів
    BREW_LEVEL.shield +
    '), ' +
    brewIcon('elixir') +
    '«' +
    WORKSHOP_CATALOG.elixir.name +
    '» (обидва; алхімік ' +
    BREW_LEVEL.elixir +
    '); кредити й трофеї, видача — у вікні перед вильотом.</li>' +
    '</ul></div>' +
    baseColHtml() +
    '</div>'
  );
}

// п25.6 (ADR-0212; ADR-0207 п. 19, 244 (б), 245 (б)): стовпчик «База» вкладки «Розвиток» — план, будівництво,
// приміщення з ефектами, сусідство, штурм на мапі бази; числа — з констант ядра (урок П9.1).
const roomName = (k: RoomKind): string => '«' + ROOMS[k].name + '»';
// п49.3 (Т.475, ADR-0289 A): значок рецепта «Варіння» — спрайт item-icons.png, поруч із назвою (aria-hidden)
const brewIcon = (id: 'stim' | 'shield' | 'elixir'): string => itemIconHtml(id, 16, 'itm-icon help-ico', true);
// п49.3 (Т.475, ADR-0289 A): ряд мініатюр восьми приміщень над «Приміщеннями» — клітинки атласа base-rooms.webp
// (ROOM_CELLS, як на картині бази); назва — у підказці (title), ряд — aria-hidden: назви вже є в тексті рядка.
// Фон — background-image, а не <img>: прихована вкладка не вантажить картинку до відкриття.
function roomsRowHtml(): string {
  const kinds = Object.keys(ROOM_CELLS).filter((k): k is RoomKind => k !== 'scaffold');
  return (
    '<li class="help-pics help-rooms" aria-hidden="true">' +
    kinds
      .map(
        (k) =>
          '<span class="help-room" data-room="' +
          k +
          '" title="' +
          esc(ROOMS[k].name) +
          '" style="background-image:url(' +
          roomsUrl +
          ');background-position:' +
          (ROOM_CELLS[k] % 3) * 50 +
          '% ' +
          Math.floor(ROOM_CELLS[k] / 3) * 50 +
          '%"></span>'
      )
      .join('') +
    '</li>'
  );
}
function baseColHtml(): string {
  return (
    '<div class="help-base"><h3>База</h3><ul>' + // п27.7: праворуч на всю висоту вкладки (index.html)
    '<li><b>План</b>: ' +
    BASE_PLACES +
    ' місць на ' +
    BASE_FLOORS +
    ' поверхах — «Місто · База» на панелі мапи (на дотику — вкладка «Вузол»). Тап по вільному місцю — будівництво: кредити одразу, готове за ' +
    (BUILD_TICKS * TICK_MINUTES === 1440 ? 'добу' : hoursText((BUILD_TICKS * TICK_MINUTES) / 60)) +
    ', одне за раз; «Знести» — без повернення.</li>' +
    roomsRowHtml() +
    '<li><b>Приміщення</b> (I і II, дублі складаються; дубль «Алхімічної» — ще одна черга): ' + // п27.7 (ADR-0226, 247 (б))
    roomName('boiler') +
    ' — «Кузня» −' +
    pctText(BOILER_TICKS_CUT) +
    ' часу за рівень; ' +
    roomName('alchemy') +
    ' — алхімік варить, II — дві порції; ' +
    roomName('infirmary') +
    ' — одужання −' +
    INFIRMARY_CUT_PCT +
    ' % за рівень; ' +
    roomName('barracks') +
    ' — найм −' +
    BARRACKS_HIRE_CUT_PCT +
    ' % за рівень (до −' +
    HIRE_CUT_CAP_PCT +
    ' %) і новобранець за рівень; ' +
    roomName('sensor') +
    ' — радар +1 за рівень (до ' +
    SENSOR_RADAR_CAP +
    '); ' +
    roomName('post') +
    ' — турель у штурмі (' +
    POST_TURRET_HP.join(' / ') +
    ' HP); «Лабораторія» II — четвертий слот після «Розширення лабораторії».</li>' +
    '<li><b>Сусідство</b> (бурштинова лінія): «Котельня» біля «Кузні» — ще −' +
    pctText(BOILER_NEAR_FORGE_CUT) +
    ', «Алхімічна» біля «Лабораторії» — варіння −' +
    (100 - ALCHEMY_NEAR_LAB_PCT) +
    ' %, «Лазарет» біля «Казарми» — одужання ще −' +
    (100 - INFIRMARY_NEAR_BARRACKS_PCT) +
    ' %, «Радарна» на першому поверсі — ще +1 (разом до +' +
    SENSOR_BONUS_CAP +
    ').</li>' +
    '<li><b>Штурм вузла</b> — на мапі бази: демони спускаються шахтою ліфта, загін — у глибині нижнього поверху, незбудоване — скеля; турелі постів — у дверях (пост біля шахти б’є і по шахті), після «Ключа брами» — ще дві біля загону (разом до ' +
    MAX_BASE_TURRETS +
    ').</li>' +
    '</ul></div>'
  );
}

// п49.3 (Т.475, ADR-0289 B): чотири плитки районів — картина підлоги (district-floor-<район>.webp, як на полі бою)
// з назвою району (таблиця URL — як DISTRICT_FLOOR_URL у src/render-terrain.ts: його імпорт для «Як грати» важкий); ряд aria-hidden — назви вже є в рядках «Бонус довіри» і «Мапи місій».
const FLOOR_URL: Readonly<Record<RegionId, string>> = {
  west: floorWestUrl,
  north: floorNorthUrl,
  east: floorEastUrl,
  south: floorSouthUrl,
};
function districtsRowHtml(): string {
  return (
    '<li class="help-pics help-districts" aria-hidden="true">' +
    (Object.keys(FLOOR_URL) as RegionId[])
      .map(
        (r) =>
          '<span class="help-district" data-region="' +
          r +
          '" title="' +
          esc(REGION_NAMES[r]) +
          '" style="background-image:url(' +
          FLOOR_URL[r] +
          ')">' +
          esc(REGION_NAMES[r]) +
          '</span>'
      )
      .join('') +
    '</li>'
  );
}
// п49.3 (Т.475, ADR-0289 B): сцена інциденту (assets/missions/<id>.webp, як у вікні спорядження) ліворуч від рядка;
// назва — у підказці, aria-hidden — назва вже є жирним у рядку.
function sceneHtml(id: MissionSceneId, title: string): string {
  const url = missionSceneUrl(id);
  return url === null
    ? ''
    : '<span class="help-scene" data-scene="' +
        id +
        '" aria-hidden="true" title="' +
        esc(title) +
        '" style="background-image:url(' +
        url +
        ')"></span>';
}
// п23.6 (ADR-0197): вкладка «Місто» — рядки Фази 23 (інциденти, «Порятунок», «Якір», бонуси районів, сенсор
// ангара, мапи районів і вода); окремою вкладкою — «Основи» і «Розвиток» уже на межі гейта висоти 1024 × 768.
// Числа — з констант ядра (урок П9.1).
// п28.7: хвилина доби — «06:00»
const clock = (m: number): string => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function cityHtml(): string {
  return (
    '<div class="help-cols hidden" id="help-city" role="tabpanel">' +
    '<div><h3>Інциденти</h3><ul>' +
    '<li><b>Інцидент</b> — подія району, видна без радара (ромб на мапі, рядок у «Операціях»): з’являється на межі доби, вікно ' +
    INCIDENT_WINDOW_MINUTES / 60 +
    ' год. Розв’язаний — довіра району +' +
    TRUST_INCIDENT_WON +
    ' і премія ' +
    incidentBonus() +
    ' кр. (інша нагорода й пари — вкладка «Рішення»); провалений, пропущений чи покинутий евакуацією — −' +
    -TRUST_INCIDENT_LOST +
    '.</li>' +
    '<li class="help-scene-li">' +
    sceneHtml('inc-rescue', INCIDENT_TITLE.порятунок) +
    '<b>Порятунок цивільних</b>: ' +
    CIVILIANS +
    ' цивільних без зброї в дальньому куті — ведіть їх, як бійців, до синьої клітинки висадки і евакуюйте (V); врятуйте хоча б ' +
    RESCUE_NEED +
    '.</li>' +
    '<li class="help-scene-li">' +
    sceneHtml('inc-anchor', INCIDENT_TITLE.якір) +
    '<b>Якір Розриву</b>: нерухомий, не стріляє, HP ' +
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
    districtsRowHtml() +
    // п24.6: рядок довіри районів — з «Основ» (гейт висоти 736 px), поруч із бонусом довіри
    '<li><b>Довіра</b>: −' +
    -TRUST_PROBE_LEFT_DETECTED +
    ' / −' +
    -TRUST_PROBE_LEFT_UNDETECTED +
    ' за зонд, що відлетів без бою (виявлений / ні), +' +
    TRUST_MISSION_WON +
    ' за виграну місію, ±' + // п34.2 (Т.351, ADR-0267 Т1): вибір на сюжетній картці
    STORY_TRUST +
    ' — сюжетна картка; дотація — за довірою, на 0 район виходить.</li>' +
    '<li><b>Бонус довіри</b> (★ у картці району) — від ' + // п42.3 (ADR-0281): панелі «Райони» немає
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
    // п28.7 (ADR-0234; ADR-0228 п. 15, EARS 12): компоновка геосцени (п28.2–п28.3), день і ніч (п28.6), теми (п28.4)
    '<div><h3>Геосцена і вигляд</h3><ul>' +
    '<li><b>«Операції»</b> під мапою — усі старти: Брама, печаті й «Серце», інциденти, місії зондів, перехоплення (з двома й більше перехоплювачами — «✦ 1», «✦ 2»…); «✦ Перехопити» є й у картці «Ангара».</li>' + // п40.3 (ADR-0277 п. 9, хвіст 392 (а))
    // п39.3 (Т.393, ADR-0276 п. 3; рішення власника «Новий рядок · схвалюю» 09.12.2026): журнал — пункт «Меню»
    // Т.414 (ADR-0280): журнал — вікно поверх гри, клавіша L; «До події» і «+1 доба» на події — плашка під шапкою
    '<li><b>Журнал</b> — вікно з пункту «Журнал» у «Меню» чи клавішею <b>L</b>; крапка на «Меню» — є нові записи.</li>' +
    '<li><b>День і ніч</b>: удень гри (' +
    clock(DAY_FROM) +
    '–' +
    clock(DAY_TO) +
    ') мапа й поле бою світліші, у «Нетрях» — тьмяніше; бій бере годину старту, штурм, Брама й «Серце» — нічні. Лише вигляд — правила ті самі.</li>' +
    '<li><b>Тема кольору</b> — ' +
    COLOR_THEMES.map((t) => '«' + t.name + '»').join(', ') +
    ' — у «Налаштуваннях»: панелі, рамки й кнопки, лінії, підсвітки, туман і тло поля бою, назви й межі на мапі; картина підлоги, бійці, портрети й старт — ті самі.</li>' +
    '</ul></div>' +
    '</div>'
  );
}

// п27.8 (ADR-0227; ADR-0220 п. 19, EARS 11): вкладка «Сюжет» — сюжетні картки й вибір (ADR-0221, ADR-0222), друга мета
// (ADR-0223), музика (ADR-0224), звуки, фон району й погода (ADR-0225). Числа — з констант ядра (урок П9.1).
const signed = (n: number): string => (n > 0 ? '+' : '−') + Math.abs(n);
// п49.4 (Т.476, ADR-0289 D): вісім облич мовців сюжетних карток (speakers.png, speakerHtml — як на картці), ім'я й роль —
// у підказці (title); ряд aria-hidden — мовців названо в рядку «Сюжетні картки».
export const HELP_SPEAKER_PX = 22;
function speakersRowHtml(): string {
  return (
    '<span class="help-speakers" aria-hidden="true">' +
    Object.values(STORY_SPEAKERS)
      .map((s) => '<span title="' + esc(s.name + ' — ' + s.role) + '">' + speakerHtml(s.col, HELP_SPEAKER_PX) + '</span>')
      .join('') +
    '</span>'
  );
}
function storyHtml(): string {
  const sp = STORY_SPEAKERS;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: текст під чинне значення сталої; зміниться стала — спрацює загальна гілка
  const retry = SEAL_RETRY_MINUTES === 1440 ? 'через добу' : 'через ' + hoursText(SEAL_RETRY_MINUTES / 60);
  return (
    '<div class="help-cols hidden" id="help-story" role="tabpanel">' +
    // п49.4 (Т.476, ADR-0289 D): обличчя мовців — у рядку заголовка «Сюжет» (над «Сюжетними картками»), не окремим рядом:
    // запас гейта висоти на 1024 × 768 — 4 px
    '<div><h3>Сюжет' +
    speakersRowHtml() +
    '</h3><ul>' +
    '<li><b>Сюжетні картки</b>: говорять Куратор ' +
    sp.curator.name +
    ', техномантка ' +
    sp.technomancer.name +
    ', голови районів, бійці загону й Голос Розриву — на віхах кампанії, на загрозі ' +
    STORY_THREATS.join(', ') +
    ', на подіях районів і загону; кожна — раз за партію. Поки картка відкрита, час стоїть; закриває її «Далі» чи вибір.</li>' +
    '<li><b>Вибір</b> — на чотирьох картках: перша перемога — ' +
    signed(STORY_MONEY) +
    ' кр. або ' +
    signed(-STORY_THREAT) +
    ' загрози; «' +
    KEY_PROJECTS[1].name +
    '» і загроза ' +
    STORY_THREATS[1] +
    ' — ' +
    signed(-STORY_MONEY) +
    ' кр. і ' +
    signed(-STORY_THREAT) +
    ' загрози або ' +
    signed(STORY_MONEY) +
    ' і ' +
    signed(STORY_THREAT) +
    '; перший інцидент — ' +
    signed(-STORY_MONEY) +
    ' кр. і ' +
    signed(STORY_TRUST) +
    ' довіри його району або ' +
    signed(STORY_MONEY) +
    ' і ' +
    signed(-STORY_TRUST) +
    '. Бракує кредитів — варіант вимкнено.</li>' +
    '</ul>' +
    // п35.4 (Т.362, ADR-0268 п. 4): три мети — схемою замість рядків «Грати далі» другої й третьої мети; у колонці
    // «Сюжет» — вона нижча за «Другу мету», тож на 1024 × 768 вкладка не росте (гейт висоти)
    goalsScheme() +
    '</div>' +
    '<div><h3>Друга мета</h3><ul>' +
    '<li><b>«Грати далі»</b> після перемоги: загроза — з того самого числа (+' +
    THREAT_PER_DAY +
    ' за добу), місто живе далі, рахунки перемог лишаються.</li>' +
    // «чотирьох» — словом (REGION_IDS — чотири райони; тест п27.8)
    '<li><b>Печаті Розриву</b> — по одній у кожному з чотирьох районів, і в тому, що вийшов: бій із якорем на мапі району, без вікна часу, запуск — в «Операціях». Перемога закриває печать (район, що вийшов, повертається з довірою ' +
    SEAL_RETURN_TRUST +
    '); поразка чи евакуація — +' +
    THREAT_BATTLE_LOST +
    ' загрози і повтор ' +
    retry +
    '.</li>' +
    '<li><b>Серце Розриву</b> — після всіх печатей: бій за правилами Брами, ' +
    HEART_ENEMIES +
    ' ворогів (на «легкому» — ' + // п32.5 (ADR-0264): супровід за пресетом, текст власника
    HEART_ESCORT.легкий +
    ', на «складному» — ' + // п37.5 (Т.382): «складний» — свій супровід
    HEART_ESCORT.складний +
    '; +1 з ' +
    EXTRA_ENEMY_FROM +
    '-м бійцем), чемпіон — як у місії, і бос «Вартовий» (вкладка «Вороги й спорядження»). Перемога — другий рядок рахунку; поразка чи евакуація — +' +
    THREAT_HEART_LOST + // п30.6 (ADR-0251)
    ' загрози і повтор ' +
    retry +
    '.</li>' +
    '</ul></div>' +
    thirdGoalHtml(retry) +
    '<div><h3>Звук і погода</h3><ul>' +
    // п28.7 (272 (а), 271 (б)): теми музики за сценою (п28.5) і погода за місією (п28.6); назви — з `THEMES` music.ts
    '<li><b>Музика</b> «темний синтвейв»: на старті — ' +
    MUSIC_THEMES.start.map((t) => '«' + t.name + '»').join(', ') +
    '; на геосцені вдень — «' +
    MUSIC_THEMES.geo[1].name +
    '», уночі — «' +
    MUSIC_THEMES.geo[0].name +
    '» і «' +
    MUSIC_THEMES.geo[2].name +
    '» по черзі; у бою — ' +
    MUSIC_THEMES.battle.map((t) => '«' + t.name + '»').join(' чи ') +
    ' за місією. Грає після першого кліку чи клавіші; тумблер «Музика» — у «Налаштуваннях».</li>' +
    '<li><b>Звуки</b> — свій у кожної зброї, типу ворога й дії ролі, у протоколу, приміщення, інциденту й сюжетної картки; у бою на мапі району — тихий фон району. Усе це — під тумблером «Звук».</li>' +
    '<li><b>Погода</b> бою — за місією: ясно, туман, дощ чи злива (Нетрі дощовіші, Шпилі ясніші); неон Шпилів, іскри й пара Промзони — поверх; штурм, Брама й «Серце» — без погоди. Вимкнена «Анімація» чи системне «менше руху» — без погоди.</li>' +
    '</ul></div>' +
    '</div>'
  );
}

// п30.10 (ADR-0255; ADR-0246 EARS 12): третя мета «По той бік» (ADR-0252) і фінал «джерело Голосу» (ADR-0253).
// Числа — з констант ядра (урок П9.1); «три» — словом (SORTIES; тест п30.10).
function thirdGoalHtml(retry: string): string {
  const av = ENEMY_KINDS.avatar;
  return (
    '<div><h3>Третя мета</h3><ul>' +
    '<li><b>Вилазки «по той бік»</b> — три по черзі, з «Операцій»: мапа ' +
    BEYOND_SIZE +
    ' × ' +
    BEYOND_SIZE +
    ' з кристалами й безоднею, ' +
    SORTIE_ENEMIES.slice(0, -1).join(', ') +
    ' і ' +
    SORTIE_ENEMIES[SORTIE_ENEMIES.length - 1] +
    ' ворогів (+1 з ' +
    EXTRA_ENEMY_FROM +
    '-м бійцем), без евакуації. Ліміт ' +
    SORTIE_TURN_LIMIT +
    ' ходів — за кожен понад +' +
    THREAT_PER_EXTRA_TURN +
    ' загрози, не більше +' +
    SORTIE_OVER_CAP * THREAT_PER_EXTRA_TURN +
    ' за бій; поразка — +' +
    THREAT_BATTLE_LOST +
    ' і повтор ' +
    retry +
    '.</li>' +
    '<li><b>Джерело Голосу</b> — після ' +
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: текст під чинне значення сталої; зміниться стала — спрацює загальна гілка
    (SORTIES === 3 ? 'трьох' : String(SORTIES)) +
    ' вилазок: Аватар Голосу (HP ' +
    av.hp +
    ', броня ' +
    av.armor +
    ', промінь) і ' +
    FINALE_ESCORT +
    ' ворогів (на «легкому» — ' + // п37.5 (Т.382): супровід Аватара за пресетом
    FINALE_ESCORT_BY_PRESET.легкий +
    // Т.493 (ADR-0292): «складний» = «норма» — без окремого числа
    (FINALE_ESCORT_BY_PRESET.складний === FINALE_ESCORT ? '' : ', на «складному» — ' + FINALE_ESCORT_BY_PRESET.складний) +
    '; +1 з ' +
    EXTRA_ENEMY_FROM +
    '-м бійцем), той самий ліміт. «Хвиля Голосу» — кожен ' +
    VOICE_EVERY +
    '-й хід ворогів −' +
    VOICE_DAMAGE +
    ' HP кожному, кого Аватар бачить (укриття не рятує), з половини HP — щоходу. Перемога — третій рядок рахунку і кінець кампанії; поразка — +' +
    THREAT_HEART_LOST +
    ' загрози і повтор ' +
    retry +
    '.</li>' +
    '</ul>' +
    // п36.8 (Т.374, ADR-0270 п. 8): «Зрада в місті» — схемою під третьою метою (після неї й відкривається); колонка
    // нижча за «Звук і погода», тож на 1366 і 1024 × 768 вкладка не росте (гейт висоти, урок Т.362)
    betrayalScheme() +
    '</div>'
  );
}

// п30.5 (ADR-0250; ADR-0246 п. 22; рішення власника «Сьома вкладка «Рішення»»): рішення з наслідками першої половини
// Фази 30 — розвилки із союзниками (ADR-0247), доктрина, покровитель і угоди (ADR-0248), нагорода й пари інцидентів
// (ADR-0249). Числа — з констант ядра (урок П9.1).
// аудит PR #626 (1–2): втрата довіри району, коли покровитель — інший район (ядро — patronDelta, regions.ts)
const patronLoss = (n: number): number => Math.ceil((n * PATRON_LOSS_PCT) / 100);
function decisionsHtml(): string {
  const sp = STORY_SPEAKERS;
  const doctrine = (tier: Record<(typeof DOCTRINE_IDS)[number], string>): string =>
    DOCTRINE_IDS.map((d) => '«' + DOCTRINE_NAMES[d] + '» — ' + tier[d]).join('; ');
  return (
    '<div class="help-cols hidden" id="help-decisions" role="tabpanel">' +
    '<div><h3>Розвилки</h3><ul>' +
    '<li><b>Розвилка</b> — сюжетна картка з двома союзниками: обраний діє до кінця партії, інший зникає. Союзники — рядком і значком двох кілець у картці району, клятва загону — у «Ростері».</li>' + // п42.3
    '<li><b>Наука</b> (після «' +
    KEY_PROJECTS[0].name +
    '»): ' +
    sp.curator.name +
    ' — дотація +' +
    (ALLY_ALLOWANCE_PCT - 100) +
    ' % або ' +
    sp.technomancer.name +
    ' — утримання техномантів −' +
    (100 - ALLY_SALARY_PCT) +
    ' %.</li>' +
    '<li><b>Голос Розриву</b> (загроза ' +
    ALLY_PACT_THREAT +
    '): угода — від загрози ' +
    ALLY_PACT_FLOOR +
    ' доба +' +
    ALLY_THREAT_PER_DAY +
    ' замість +' +
    THREAT_PER_DAY +
    ', або клятва загону — трофеї ×' +
    ALLY_TROPHY_MULT +
    '.</li>' +
    '<li><b>Голови районів</b> (район уперше без бонусу): союз з одним — бонус його району за будь-якої довіри.</li>' +
    '</ul></div>' +
    '<div><h3>Доктрина загону</h3><ul>' +
    '<li><b>Доктрина</b> — після ' +
    DOCTRINE_WINS +
    '-ї виграної місії, одна з трьох назавжди: ' +
    doctrine(DOCTRINE_TIER1) +
    '.</li>' +
    '<li><b>Другий щабель</b> — з входом у другу мету: ' +
    doctrine(DOCTRINE_TIER2) +
    '.</li>' +
    '<li>Рядок «Доктрина: … I» чи «II» — у «Ростері загону».</li>' +
    '</ul></div>' +
    '<div><h3>Покровитель, угоди, інциденти</h3><ul>' +
    '<li><b>Покровитель</b> — на ' +
    PATRON_DAY +
    '-й добі, назавжди: бонус обраного району подвоєний (★★), втрати довіри інших районів ' +
    PATRON_LOSS_LABEL +
    '.</li>' +
    '<li><b>Угоди</b> — на ' +
    DEAL_DAYS.join('-й і ') +
    '-й добі: голова району з найнижчою довірою просить +' +
    STORY_TRUST +
    ' собі ціною −' +
    STORY_TRUST +
    ' (з покровителем в іншому районі — −' +
    patronLoss(STORY_TRUST) +
    ') району з найвищою; можна відмовити.</li>' +
    '<li><b>Нагорода інциденту</b> — кнопкою старту: «Премія ' +
    incidentBonus() +
    '» (і довіра +' +
    TRUST_INCIDENT_WON +
    '), «Довіра +' +
    TRUST_INCIDENT_REWARD +
    '» чи «Трофеї ×' +
    REWARD_TROPHY_MULT +
    '» — обидві без премії; районові, що вийшов, — без «Довіри».</li>' +
    '<li><b>Пара</b> — ' +
    'інколи (1 з ' +
    Math.round(1 / PAIR_CHANCE) +
    ' появ) два інциденти разом (пунктир на мапі): старт одного закриває другий як пропущений (−' +
    -TRUST_INCIDENT_LOST +
    ' довіри, з покровителем в іншому районі — −' +
    patronLoss(-TRUST_INCIDENT_LOST) +
    ').</li>' +
    '</ul></div>' +
    afterCampaignHtml() +
    '</div>'
  );
}

// п33.6 (ADR-0265 п. 1–4, 7; Т.348): режими після третьої перемоги — блок вкладки «Рішення» (у «Сюжеті» не вміщався
// гейтом висоти). «три» — словом (NG_PLUS_VETERANS); числа — з констант ядра.
function afterCampaignHtml(): string {
  return (
    '<div><h3>Після кампанії</h3><ul>' +
    '<li><b>«Нова гра+»</b> після третьої перемоги: нова партія з ' +
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: текст під чинне значення сталої; зміниться стала — спрацює загальна гілка
    (NG_PLUS_VETERANS === 3 ? 'трьома' : String(NG_PLUS_VETERANS)) +
    ' ветеранами й протоколами, щабель до НГ+' +
    NG_PLUS_MAX +
    ': загроза ×' +
    String(NG_PLUS_THREAT_PCT / 100).replace('.', ',') +
    ' на щабель, з НГ+' +
    NG_PLUS_ENEMIES_FROM +
    ' — ще +' +
    NG_PLUS_ENEMIES +
    ' ворог у бою' +
    '. <b>«Тримати місто»</b>: кампанія триває, кожні ' +
    HOLD_DAYS_PER_ENEMY +
    ' діб +' +
    HOLD_ENEMY_STEP +
    ' ворог (до +' +
    HOLD_ENEMIES_MAX +
    '), рахунок — «Протримались N діб».</li>' +
    '</ul>' +
    // п40.4 (Т.403, ADR-0277 п. 7): «Облога міста» — схемою під режимами після кампанії; у «Третій меті» «Сюжету»
    // вкладка ставала 782 px на 1366 × 768 (гейт 736, урок Т.348) — місце погоджено з власником карткою
    siegeScheme() +
    '</div>'
  );
}

// п48.3 (Т.467, ADR-0288 A; рішення власника «Усі 3 · місц. час · фаза»): мальований бюст типу з атласу бюстів —
// тим самим способом, що меню ворога (enemyFaceStyle, обличчя 0); назва — поруч текстом, тож бюст aria-hidden, підпис — у title
function foeFace(kind: EnemyKind, label: string): string {
  return '<span class="help-face" aria-hidden="true" title="' + esc(label) + '" style="' + enemyFaceStyle(kind, '') + '"></span>';
}

// п29.6 (ADR-0240 п. 4; рішення власника «Шоста вкладка»): вкладка «Вороги й місії» — істоти Фази 29 за порогами загрози
// (ADR-0236, ADR-0237), місії «Оборона», «Ескорт», «Гніздо» (ADR-0238, ADR-0239) і боси. Числа — з констант ядра.
function foesHtml(): string {
  const k = ENEMY_KINDS;
  const q = k.queen;
  const w = k.warden;
  return (
    '<div class="help-cols hidden" id="help-foes" role="tabpanel">' +
    '<div><h3>Нові істоти</h3><ul class="help-faces">' +
    '<li>' +
    foeFace('swarm', 'Трутні') +
    '<b>Трутні</b> — із загрози ' +
    k.swarm.fromThreat +
    ': зграя з ' +
    SWARM_SIZE +
    ' дрібних дронів (HP ' +
    k.swarm.hp +
    ') на одне місце складу, жалять здалеку.</li>' +
    '<li>' +
    foeFace('bomber', 'Підривник') +
    '<b>Підривник</b> — з ' +
    k.bomber.fromThreat +
    ': біжить, як гончак, і вибухає хрестом поруч із бійцем; вибухає і загиблий — бочки й інші підривники ланцюгом.</li>' +
    '<li>' +
    foeFace('shadow', 'Привид') +
    '<b>Привид</b> — з ' +
    k.shadow.fromThreat +
    ': снайпер, невидимий, доки не вистрілить (далі видно до кінця бою); боєць упритул бачить його, поки стоїть поруч.</li>' +
    '<li>' +
    foeFace('caster', 'Заклинач') +
    '<b>Заклинач</b> — з ' +
    k.caster.fromThreat +
    ': не стріляє — ставить «Оберіг» ' +
    WARD_AMOUNT +
    ' чи лікує +' +
    MEND_AMOUNT +
    ' ворога в радіусі ' +
    CAST_RANGE +
    '. Бийте його першим.</li>' +
    '</ul></div>' +
    // п49.4 (Т.476, ADR-0289 C): сцена місії (assets/missions/inc-*.webp, як у вікні спорядження) ліворуч від рядка
    '<div><h3>Нові місії</h3><ul class="help-scenes-ul">' +
    '<li class="help-scene-li">' +
    sceneHtml('inc-defense', 'Оборона') +
    '<b>Оборона</b>: генератор (HP ' +
    GENERATOR_HP +
    ', броня ' +
    GENERATOR_ARMOR +
    ') у зоні висадки; хвилі по ' +
    DEFENSE_WAVE +
    ' ворогів після ' +
    DEFENSE_WAVES_AFTER.join('-го і ') +
    '-го ходу ворогів. Перемога — генератор цілий після ' +
    DEFENSE_TURNS +
    '-го ходу ворогів або коли хвилі скінчились і ворогів не лишилось.</li>' +
    '<li class="help-scene-li">' +
    sceneHtml('inc-escort', 'Ескорт') +
    '<b>Ескорт</b>: беззбройний техномант (HP ' +
    CIVILIAN_HP +
    ') має дійти до точки в дальньому куті живим.</li>' +
    '<li class="help-scene-li">' +
    sceneHtml('inc-nest', 'Гніздо') +
    '<b>Гніздо</b> — із загрози ' +
    NEST_THREAT +
    ', не частіше раз на ' +
    NEST_GAP_DAYS +
    ' доби: матка в лігві. Убито матку — перемога, хоч би охорона лишилась.</li>' +
    // п33.5 (Т.347; рішення власника «Як радиш, схвалюю»): «Диверсія»
    '<li class="help-scene-li">' +
    sceneHtml('inc-sabotage', 'Диверсія') +
    '<b>Диверсія</b> — із загрози ' +
    SABOTAGE_THREAT +
    ': три заряди в кутах, кожен коштує ' +
    PLANT_AP_COST +
    ' AP на його клітинці. Після третього лишається ' +
    SABOTAGE_FUSE +
    ' ходів до вибуху, і хто поза зоною висадки, гине. Перемога — евакуюватись після третього заряду.</li>' +
    // п51.4 (Т.489, ADR-0291): «Кур'єр Розриву» — сцена inc-courier (Gemini), числа з ядра
    '<li class="help-scene-li">' +
    sceneHtml('inc-courier', "Кур'єр Розриву") +
    "<b>Кур'єр Розриву</b> — із загрози " +
    COURIER_THREAT +
    ': гончак з руною (HP ' +
    COURIER_HP +
    ', броня ' +
    COURIER_ARMOR +
    ') не стріляє, біжить до розлому ≈ ' +
    COURIER_TURNS +
    ' ходів. Убито — перемога, утік — поразка.</li>' +
    '</ul></div>' +
    '<div><h3>Боси</h3><ul class="help-faces">' +
    // п48.3: «Друга стадія» — бюстом Аватара, як на макеті п48.1 (t465/A-foes-1366.jpg)
    '<li>' +
    foeFace('avatar', 'Друга стадія') +
    '<b>Друга стадія</b>: на половині HP бос лютішає, лікування її не знімає.</li>' +
    '<li>' +
    foeFace('queen', q.name) +
    '<b>' +
    q.name +
    ' ' +
    ENEMY_NAMES.queen[0] +
    '</b>: HP ' +
    q.hp +
    ', броня ' +
    q.armor +
    ', нерухома; кожен ' +
    NEST_EVERY +
    '-й хід кличе ' +
    SWARM_SIZE +
    ' трутнів, на другій стадії — щоходу, живих до ' +
    NEST_CAP +
    '.</li>' +
    '<li>' +
    foeFace('warden', w.name) +
    '<b>' +
    w.name +
    ' ' +
    ENEMY_NAMES.warden[0] +
    '</b> — у фіналі «Серце Розриву»: HP ' +
    w.hp +
    ', броня ' +
    w.armor +
    '; промінь ' +
    w.weapon.damage.join('–') +
    ' раз за хід — по всіх на лінії (з дозору — лише ціль) до ' +
    w.weapon.range +
    ' клітинок; помітивши загін, не підходить — стоїть і б’є. На другій стадії — щит, поки живий хоч один вузол (HP ' +
    NODE_HP +
    ').</li>' +
    // п30.10 (ADR-0255): третій бос — у фіналі третьої мети (вкладка «Сюжет»)
    '<li>' +
    foeFace('avatar', ENEMY_KINDS.avatar.name) +
    '<b>' +
    ENEMY_KINDS.avatar.name +
    ' ' +
    ENEMY_NAMES.avatar[0] +
    '</b> — у фіналі третьої мети: HP ' +
    ENEMY_KINDS.avatar.hp +
    ', броня ' +
    ENEMY_KINDS.avatar.armor +
    ', промінь, як у Вартового, і «Хвиля Голосу» (вкладка «Сюжет»).</li>' +
    '</ul></div>' +
    gearHtml() +
    '</div>'
  );
}

// п29.10 (ADR-0244; рішення власника «У вкладку «Вороги й місії»»): стислий блок «Спорядження» — нова зброя, модулі,
// броня, шашка й глушник (ADR-0242, ADR-0243); вкладка зветься «Вороги й спорядження». Числа — з констант ядра.
// п49.4 (Т.476, ADR-0289 C): значки «Грому», «Гейзера» (weapon-icons.png) і предметів (item-icons.png) перед назвою —
// aria-hidden, бо назва поруч текстом; назва — у підказці (title обгортки).
const gearPic = (title: string, html: string): string =>
  '<span class="help-gear" aria-hidden="true" title="' + esc(title) + '">' + html + '</span>';
const gearWeapon = (id: 'launcher' | 'jet'): string => gearPic(WEAPONS[id].name, weaponIconHtml(id, 42, 'wpn-icon help-ico', true));
const gearItems = (...ids: ItemIconId[]): string =>
  ids.map((id) => gearPic(itemName(id), itemIconHtml(id, 16, 'itm-icon help-ico', true))).join('');
function gearHtml(): string {
  const l = WEAPONS.launcher;
  const j = WEAPONS.jet;
  return (
    '<div><h3>Спорядження</h3><ul class="help-gear-ul">' +
    '<li>' +
    gearWeapon('launcher') +
    '<b>' +
    l.name +
    '</b> (вкладка «Арсенал» «Лабораторії»): плитка «Снаряд» чи H — снаряд по площі хрестом, ' +
    (l.launcher?.ammo ?? 0) +
    ' на бій, до ' +
    (l.launcher?.range ?? 0) +
    ' клітинок у видиму, ' +
    (l.launcher?.apCost ?? 0) +
    ' AP; б’є і своїх.</li>' +
    '<li>' +
    gearWeapon('jet') +
    '<b>' +
    j.name +
    '</b>: плитка «Струмінь» чи H — пара на ' +
    j.range +
    ' клітинки в один із восьми боків, усім на лінії ' +
    j.damage.join('–') +
    ', ' +
    (j.jet?.apCost ?? 0) +
    ' AP; стріляти інакше не вміє.</li>' +
    '<li>' +
    gearItems('scope', 'mag', 'long-barrel') +
    '<b>Модулі</b> «Кузні» — приціл, магазин, ствол: один на зброю «Кузні», ставиться у вікні перед вильотом.</li>' +
    '<li>' +
    gearItems('light-armor', 'armor') +
    '<b>Броня</b> — одна на бійця: легка +' +
    LIGHT_ARMOR_HP_BONUS +
    ' HP і +' +
    LIGHT_ARMOR_AP_BONUS +
    ' AP, важка −' +
    HEAVY_ARMOR +
    ' від влучання і −' +
    HEAVY_ARMOR_AP_PENALTY +
    ' AP. На портреті картки загону — щит із числом броні.</li>' +
    '<li>' +
    gearItems('smoke', 'jammer') +
    '<b>Тактика</b>: шашка казана (D) — хмара хрестом на ' +
    SMOKE_TURNS +
    ' ходи, крізь неї не видно нікому; глушник «Кузні» (J) — голем і трутні в радіусі ' +
    JAM_RADIUS +
    ' пропускають хід.</li>' +
    '</ul></div>'
  );
}

export function createHelp(deps: HelpDeps): Help {
  const screen = el('help-screen');
  screen.innerHTML = helpHtml();

  function open(): void {
    showTab('btn-help-tab-basics'); // кожне відкриття — з «Основ»
    screen.classList.remove('hidden');
    // Т.73: фокус на кнопку «Грати»; п24.7 (ADR-0206, 238 (б)): без прокрутки до неї — на телефоні довідка
    // вища за вікно, і фокус відкривав її прокрученою донизу, без заголовка й вкладок
    el<HTMLButtonElement>('btn-help-close').focus({ preventScroll: true });
    screen.scrollTop = 0;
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
    ['btn-help-tab-battle', 'help-battle'], // п24.6
    ['btn-help-tab-growth', 'help-growth'],
    ['btn-help-tab-city', 'help-city'], // п23.6
    ['btn-help-tab-story', 'help-story'], // п27.8
    ['btn-help-tab-decisions', 'help-decisions'], // п30.5
    ['btn-help-tab-foes', 'help-foes'], // п29.6
  ];
  function showTab(id: string): void {
    for (const [btn, pane] of tabs) {
      el(btn).setAttribute('aria-selected', String(btn === id));
      el(pane).classList.toggle('hidden', btn !== id);
    }
  }
  // п24.7 (ADR-0206, рішення власника «А. Верх і липкі вкладки»): інша вкладка — знову з верху
  for (const [btn] of tabs)
    el(btn).onclick = () => {
      showTab(btn);
      screen.scrollTop = 0;
    };

  return {
    open,
    close,
    isOpen: () => !screen.classList.contains('hidden'),
    maybeShowOnFirstVisit: () => {
      if (isFirstVisit(deps.storageOk(), deps.slotsEmpty())) open();
    },
  };
}
