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
  SENSOR_BONUS_CAP,
  SENSOR_RADAR_CAP,
  type RoomKind,
} from '../core/base';
import { hoursText, regionName } from './text';
import { lang, t, type Key } from './i18n';
import { broodText, itemText, projectText, rankText, unitNameText, weaponText } from './core-names';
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
import { DOCTRINE_NAMES, DOCTRINE_TIER1, DOCTRINE_TIER2, STORY_SPEAKERS, patronLossLabel } from './story-texts';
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
  enOrd,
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
const dec = (x: number): string => String(x).replace('.', t('newGame.decimal'));
const mult = (k: number): string => '×' + dec(k);
// п55.6а (Т.531): рядок списку — текст словника з розміткою
const li = (html: string): string => '<li>' + html + '</li>';

function helpHtml(): string {
  const bonusScout = MISSION_BONUS['розвідник'];
  const bonusHarvester = MISSION_BONUS['збирач'];
  return (
    '<div class="panel help-box">' +
    // п22.7 (ADR-0189, рішення власника «А. Вкладки»): вкладки «Основи» / «Розвиток» — у рядку заголовка
    // (висота «Основ» — як до п22.7, гейт 736 px на 1366 × 768)
    '<div class="help-head"><h2>' +
    t('help.title') +
    '</h2><div class="help-tabs" role="tablist">' +
    '<button type="button" id="btn-help-tab-basics" role="tab" aria-selected="true" aria-controls="help-basics">' +
    t('help.tab.basics') +
    '</button>' +
    // п24.6 (ADR-0200 п. 7, 16): четверта вкладка «Бій» — друга, як у плані «Основи · Бій · Розвиток · Місто»
    '<button type="button" id="btn-help-tab-battle" role="tab" aria-selected="false" aria-controls="help-battle">' +
    t('help.tab.battle') +
    '</button>' +
    '<button type="button" id="btn-help-tab-growth" role="tab" aria-selected="false" aria-controls="help-growth">' +
    t('help.tab.growth') +
    '</button>' +
    '<button type="button" id="btn-help-tab-city" role="tab" aria-selected="false" aria-controls="help-city">' +
    t('help.tab.city') +
    '</button>' +
    // п27.8 (ADR-0227): п'ята вкладка — сюжетні картки, друга мета, звук і погода Фази 27
    '<button type="button" id="btn-help-tab-story" role="tab" aria-selected="false" aria-controls="help-story">' +
    t('help.tab.story') +
    '</button>' +
    // п30.5 (ADR-0250; рішення власника «Сьома вкладка «Рішення»»): розвилки, доктрина, покровитель, угоди, нагорода й пари
    '<button type="button" id="btn-help-tab-decisions" role="tab" aria-selected="false" aria-controls="help-decisions">' +
    t('help.tab.decisions') +
    '</button>' +
    // п29.6 (ADR-0240; рішення власника «Шоста вкладка»): істоти, місії й боси Фази 29
    '<button type="button" id="btn-help-tab-foes" role="tab" aria-selected="false" aria-controls="help-foes">' +
    t('help.tab.foes') +
    '</button>' +
    '</div></div>' +
    '<div class="help-cols" id="help-basics" role="tabpanel">' +
    '<div><h3>' +
    t('help.h.legend') +
    '</h3><ul>' +
    li(t('help.node')) +
    // п19.4: «зона виявлення» прибрано — місце для рядка «Регіони» (гейт висоти 736 px)
    // п24.6 (173): рамка сітки — бірюзова, межі районів — бурштиновий пунктир (src/ui/panels.ts, regions-panel.ts)
    li(t('help.grid')) +
    // п35.4 (Т.362, ADR-0268 п. 4): цикл зонда — схемою замість рядків «Зонди Розриву», «Перехоплення» і «Місії»
    '</ul>' +
    probeCycleScheme() +
    '<ul>' +
    li(t('help.probes')) +
    // Т.90 (рішення власника 20.11.2026, кандидат 91): правило евакуації (ADR-0075); ціна — з ядра
    li(t('help.evac', { ap: EVAC_AP_COST })) +
    '</ul></div>' +
    // п18.5 (ADR-0157; рішення власника «А. Повні»): ланцюжок до Брами, загроза з числами, поразка, вороги
    // за загрозою; числа й назви — з констант ядра (урок П9.1); «Рахунок» — коротший рядок (висота 1366 × 768)
    // п35.4 (Т.362, ADR-0268 п. 4): ланцюжок до Брами і шкала загрози — схемою замість рядків «Перемога» і «Поразка»
    // та порогів штурмів у рядку «Загроза»
    '<div><h3>' +
    t('help.h.goal') +
    '</h3>' +
    gateChainScheme() +
    '<ul>' +
    li(
      t('help.threat', {
        day: THREAT_PER_DAY,
        left: THREAT_PROBE_LEFT_DETECTED,
        leftHidden: THREAT_PROBE_LEFT_UNDETECTED,
        won: -THREAT_MISSION_WON,
        story: STORY_THREAT, // п34.2 (Т.351, ADR-0267 Т1): вибір на сюжетній картці
      })
    ) +
    // п24.6 (231 (г)): у дужках — з бонусом району (★, на старті діють усі чотири): ціна, яку гравець бачить у грі
    li(
      t('help.credits', {
        allowance: DAILY_ALLOWANCE,
        scout: bonusScout,
        harvester: bonusHarvester,
        hire: HIRE_PRICE,
        south: regionName('south'),
        hireStar: hirePrice(undefined, createRegions()),
        repair: FIGHTER_REPAIR_COST,
        interceptor: INTERCEPTOR_COST,
        west: regionName('west'),
        interceptorStar: forgePrice(INTERCEPTOR_COST, undefined, createRegions()),
      })
    ) +
    li(
      t('help.score', {
        probe: SCORE_PER_PROBE_SHOT_DOWN,
        mission: SCORE_PER_MISSION_WON,
        veteran: SCORE_PER_VETERAN_ALIVE,
        money: dec(SCORE_PER_MONEY),
      })
    ) +
    '</ul></div>' +
    // п24.6 (ADR-0200 п. 16): керування боєм — у вкладці «Бій»; тут — геосцена, старт, навчання, «Сценарії» (215 (в))
    '<div><h3>' +
    t('help.h.time') +
    '</h3><ul>' +
    // Т.43: «До події» і зупинки «+1 доба» одним пунктом; п23.8 (ADR-0199): зупинка на інциденті (time-control.ts);
    // п24.6: перелік подій «До події» — у README (гейт висоти 736 px)
    li(t('help.time')) +
    li(t('help.next')) +
    // п24.4 (ADR-0203): смуга вкладок геосцени на дотику до 1100 px
    // GEO_TABS_QUERY: дотик і ширина до 1100 px — телефон, iPad 11″ у портреті (аудит PR #570)
    li(t('help.geoTabs')) +
    // п24.5 (ADR-0204): картки навчання, «Пропустити навчання», тумблер у «Налаштуваннях»
    li(t('help.tutorial')) +
    // Т.218 (ADR-0172): «Сценарії» — посилання в рядку версії стартового екрана
    li(t('help.scenarios', { n: SCENARIOS.length })) +
    '</ul></div>' +
    // T.39: блок «Наука і спорядження» — числа з констант ядра, базова ціна
    // (SCIENTIST_SALARY, BASE_LAB_SLOTS); розкладка сітки — в index.html (.help-cols)
    '<div><h3>' +
    t('help.h.science') +
    '</h3><ul>' +
    // п19.4 (ADR-0159 п. 1–5, 15): рядки «Техноманти», «Протокол», «Кузня» — коротші, той самий зміст (рішення
    // власника Т.207); п24.6 (ADR-0205): рядок довіри районів — у «Місті», «Укриття» — у «Бою»
    li(t('help.technomancers', { salary: SCIENTIST_SALARY, slots: BASE_LAB_SLOTS })) +
    // п24.6 (173): «Пробивний заряд» — кредити й трофей гончака
    li(t('help.forge', { max: MAX_FIGHTERS })) +
    // п20.5 (рішення власника «А. Як на аркуші»): «Кузня» і «Видача» коротші — місце для «Укриття» (гейт 736 px)
    // п24.6 (173): гарматний модуль ставиться в картці перехоплювача (панель «Перехоплювачі»)
    li(t('help.issue')) +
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
    '<p class="help-version">' +
    t('help.version', { v: __APP_VERSION__ }) +
    '</p>' +
    '<button id="btn-help-close">' +
    t('help.play') +
    '</button>' +
    '</div>'
  );
}

// п24.6 (ADR-0200 п. 7, 16): вкладка «Бій» — керування мишею, клавішами й дотиком (235 (в)), хід і AP з числами карток
// навчання (237 (д)), зброя з силою й дальністю (208 (е)), укриття з трьома видами низьких перешкод (207 (г)), вороги
// з іменами й бюстами (215 (в)), «загін вибув — поразка» (231 (г)). Числа — з констант ядра (урок П9.1).
const range = (d: [number, number]): string => d[0] + '–' + d[1];
// назва без типу: «Гарт», «Шквал» … (англійською — ‘Temper’, ‘Squall’ …)
const shortWeapon = (id: (typeof WEAPON_IDS)[number]): string => {
  const full = weaponText(id);
  return /«[^»]*»|‘[^’]*’/.exec(full)?.[0] ?? full;
};
function weaponLine(id: (typeof WEAPON_IDS)[number]): string {
  const w = WEAPONS[id];
  return '<b>' + shortWeapon(id) + '</b> ' + range(w.damage) + ' / ' + w.range;
}
// п47.4 (Т.460, ADR-0287 п. 1): рядок «Клавіші» — клавіша і значок дії (той самий, що на кнопці тулбара), без слова:
// слово — у підказці (title) і aria-label; на дотику рядок схований (CSS, pointer: coarse). Висота вкладки не росте (гейт висоти).
// п55.6а (Т.531): слово — гетером мовою на мить звертання (тест читає `HELP_KEYS` як кортежі)
type HelpKey = readonly [key: string, icon: IconName, word: string];
const helpKey = (key: string, icon: IconName, word: Key): HelpKey =>
  Object.defineProperty([key, icon], 2, { get: () => t(word), enumerable: true }) as unknown as HelpKey;
export const HELP_KEYS: readonly HelpKey[] = [
  helpKey('1', 'snap', 'help.key.snap'),
  helpKey('2', 'aimed', 'help.key.aimed'),
  helpKey('3', 'auto', 'help.key.auto'),
  helpKey('O', 'ow', 'help.key.ow'),
  helpKey('M', 'medkit', 'help.key.medkit'),
  helpKey('G', 'grenade', 'help.key.grenade'),
  helpKey('S', 'stim', 'help.key.stim'),
  helpKey('H', 'shell', 'help.key.shell'),
  helpKey('D', 'smoke', 'help.key.smoke'),
  helpKey('J', 'jammer', 'help.key.jammer'),
  helpKey('R', 'dash', 'help.key.dash'),
  helpKey('P', 'position', 'help.key.position'),
  helpKey('V', 'evac', 'help.key.evac'),
  helpKey('C', 'charge', 'help.key.charge'),
  helpKey('E', 'end', 'help.key.end'),
  helpKey('Esc', 'cancel', 'help.key.cancel'),
];
function keysHtml(): string {
  const key = ([k, icon, word]: HelpKey): string =>
    `<span class="help-key" role="img" aria-label="${k} — ${word}" title="${word}"><kbd>${k}</kbd>${iconSvgHtml(icon, 'help-key-icon')}</span>`;
  return '<li class="help-keys"><b>' + t('help.keys') + '</b>: ' + HELP_KEYS.map(key).join(' ') + '</li>';
}
function battleHtml(): string {
  const k = ENEMY_KINDS;
  return (
    '<div class="help-cols hidden" id="help-battle" role="tabpanel">' +
    '<div><h3>' +
    t('help.h.controls') +
    '</h3><ul>' +
    li(t('help.mouse', { zoom: dec(ZOOM_MAX) })) +
    keysHtml() +
    // field-zoom.ts: подвійний тап у клітинку з прев’ю (зона ходу, ціль) — тап-тап дії, а не масштаб (аудит PR #570)
    li(t('help.touch', { zoom: dec(ZOOM_MAX) })) +
    '</ul></div>' +
    '<div><h3>' +
    t('help.h.turn') +
    '</h3><ul>' +
    // п35.4 (Т.362, ADR-0268 п. 4): ціна AP — схемою замість рядка «AP»
    '</ul>' +
    apScheme() +
    '<ul>' +
    // triggerOverwatch: ціль, що рухається, у межах дальності зброї на лінії вогню (аудит PR #570)
    li(t('help.overwatch', { acc: mult(OVERWATCH_ACC_PENALTY) })) +
    li(
      t('help.weapons', {
        list: WEAPON_IDS.map(weaponLine).join(', '),
        shotgun: shortWeapon('shotgun'),
        sniper: shortWeapon('sniper'),
        mg: shortWeapon('mg'),
        shots: WEAPONS.mg.modes.auto.shots,
        grenade: GRENADE_RANGE,
      })
    ) +
    li(t('help.vision', { n: VISION_RANGE })) +
    '</ul></div>' +
    // п35.4 (Т.362, ADR-0268 п. 4): укриття — схемою замість рядка «Стіна … низька перешкода … фланг»
    '<div><h3>' +
    t('help.h.cover') +
    '</h3>' +
    coverScheme() +
    '<ul>' +
    li(t('help.low')) +
    li(t('help.shield')) +
    '</ul>' +
    battleWorldHtml() + // п26.5 (ADR-0217)
    '</div>' +
    '<div><h3>' +
    t('help.h.foes') +
    '</h3><ul>' +
    // п21.5 (ADR-0179): «<Тип> <ім'я>» і бюст у меню на ворогові
    li(
      t('help.enemies', {
        example: unitNameText(k.demon.name + ' ' + (ENEMY_NAMES.demon[0] ?? '')),
        hound: k.hound.fromThreat,
        golem: k.golem.fromThreat,
        armor: k.golem.armor,
        eye: k.eye.fromThreat,
        beam: k.eye.weapon.range,
      })
    ) +
    // mission.ts: «Порятунок» — евакуйовано RESCUE_NEED = половину цивільних (без числа — «1 цивільних»)
    li(t('help.victory')) +
    // mission.ts missionOutcome: живих бійців на полі немає і ніхто з загону не евакуйований — поразка
    li(t('help.wiped')) +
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
    '<h3>' +
    t('help.h.world') +
    '</h3><ul>' +
    li(t('help.ai', { wait: AI_WAIT_LIMIT, hp: Math.round(RETREAT_HP * 100) })) +
    li(t('help.reinforce', { threat: REINFORCE_THREAT, threat2: REINFORCE_THREAT_2, after: REINFORCE_WARN_AFTER })) +
    '</ul>'
  );
}

// п26.5: особливості мап районів — під «Вороги й результат» (у правій клітинці другого ряду є місце)
function battleMapsHtml(): string {
  return (
    '<h3>' +
    t('help.h.maps') +
    '</h3><ul>' +
    li(t('help.maps', { dark: DARK_VISION, vision: BALCONY_VISION, accuracy: Math.round(BALCONY_ACCURACY * 100) })) +
    '</ul>'
  );
}

// п22.7 (ADR-0189): вкладка «Розвиток» — рядки Фази 22 (дерево, загін, техноманти, модулі, казан, виводки,
// чемпіони); числа й назви — з констант ядра (урок П9.1).
const pctText = (k: number): string => t('base.pct', { n: Math.round(k * 100) });
const quoted = (s: string): string => t('help.q', { s });
function growthHtml(): string {
  const brood = (id: 'ash' | 'rust' | 'shadow'): string => quoted(broodText(id));
  return (
    '<div class="help-cols hidden" id="help-growth" role="tabpanel">' +
    '<div><h3>' +
    t('help.h.squad') +
    '</h3><ul>' +
    // «двох» — словом: тип CAREER_TREE — пара (кортеж із двох), інше число не скомпілюється
    li(t('help.path', { ranks: RANK_NAMES.map((_, i) => quoted(rankText(i))).join(' → ') })) +
    // п22.8 (ADR-0190): надбавка — лише з п'ятим (EXTRA_ENEMY_FROM)
    li(
      t('help.squadSize', {
        base: BASE_SQUAD_SIZE,
        projects: SQUAD_PROJECTS.map((p) => quoted(projectText(p.id))).join(t('help.and')),
        max: MAX_SQUAD_SIZE,
        extra: lang() === 'uk' ? EXTRA_ENEMY_FROM : enOrd(EXTRA_ENEMY_FROM), // «5-м» / «5th»
      })
    ) +
    '</ul></div>' +
    // п27.7 (ADR-0226 п. 11): від 761 px «База» (найвищий стовпчик) — праворуч на всю висоту вкладки (`.help-base`, index.html),
    // «Загін», «Розрив» і «Лабораторія» — ліворуч одне під одним (гейт e2e висоти «Розвитку» на 1024 × 768 — 736 px);
    // вужче — один стовпчик у порядку розмітки
    '<div><h3>' +
    t('help.h.rift') +
    '</h3><ul>' +
    li(
      t('help.broods', {
        ash: brood('ash'),
        damage: ENEMY_BROODS.ash.damage,
        rust: brood('rust'),
        armor: ENEMY_BROODS.rust.armor,
        shadow: brood('shadow'),
        evade: mult(ENEMY_BROODS.shadow.evade),
      })
    ) +
    li(
      t('help.champions', {
        threat: CHAMPION_THREAT,
        pct: pctText(CHAMPION_CHANCE),
        hp: mult(CHAMPION_HP_MULT),
        brood: mult(CHAMPION_BROOD_MULT),
        shadow: mult(Math.round((1 - (1 - ENEMY_BROODS.shadow.evade) * CHAMPION_BROOD_MULT) * 100) / 100),
        trophy: t('trophy.champion'), // CHAMPION_TROPHY_NAME ядра
        elixir: itemText('elixir'),
      })
    ) +
    '</ul></div>' +
    '<div><h3>' +
    t('help.h.lab') +
    '</h3><ul>' +
    li(
      t('help.specs', {
        cut: pctText(MECHANIC_TICKS_CUT),
        levels: LEVEL_THRESHOLDS.slice(1)
          .map((_, i) => i + 2)
          .join(t('help.and')),
        after: LEVEL_THRESHOLDS.slice(1).join(t('help.and')),
      })
    ) +
    // п49.3 (Т.475, ADR-0289 A): значок рецепта (item-icons.png) перед назвою — aria-hidden, назва поруч
    // п34.2 (Т.351, ADR-0267 Т4): рівні рецептів
    li(
      t('help.brew', {
        stimIcon: brewIcon('stim'),
        ap: STIM_AP_BONUS,
        shieldIcon: brewIcon('shield'),
        shieldLevel: BREW_LEVEL.shield,
        elixirIcon: brewIcon('elixir'),
        elixir: itemText('elixir'),
        elixirLevel: BREW_LEVEL.elixir,
      })
    ) +
    '</ul></div>' +
    baseColHtml() +
    '</div>'
  );
}

// п25.6 (ADR-0212; ADR-0207 п. 19, 244 (б), 245 (б)): стовпчик «База» вкладки «Розвиток» — план, будівництво,
// приміщення з ефектами, сусідство, штурм на мапі бази; числа — з констант ядра (урок П9.1).
const roomName = (k: RoomKind): string => t('help.room', { s: t(`room.${k}`) });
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
          esc(t(`room.${k}`)) +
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
    '<div class="help-base"><h3>' + // п27.7: праворуч на всю висоту вкладки (index.html)
    t('help.h.base') +
    '</h3><ul>' +
    li(
      t('help.plan', {
        places: BASE_PLACES,
        floors: BASE_FLOORS,
        time: BUILD_TICKS * TICK_MINUTES === 1440 ? t('help.buildDay') : hoursText((BUILD_TICKS * TICK_MINUTES) / 60),
      })
    ) +
    roomsRowHtml() +
    // п27.7 (ADR-0226, 247 (б))
    li(
      t('help.rooms', {
        boiler: roomName('boiler'),
        boilerCut: pctText(BOILER_TICKS_CUT),
        alchemy: roomName('alchemy'),
        infirmary: roomName('infirmary'),
        infirmaryCut: INFIRMARY_CUT_PCT,
        barracks: roomName('barracks'),
        hireCut: BARRACKS_HIRE_CUT_PCT,
        hireCap: HIRE_CUT_CAP_PCT,
        sensor: roomName('sensor'),
        radarCap: SENSOR_RADAR_CAP,
        post: roomName('post'),
        hp: POST_TURRET_HP.join(' / '),
      })
    ) +
    li(
      t('help.near', {
        boiler: pctText(BOILER_NEAR_FORGE_CUT),
        alchemy: 100 - ALCHEMY_NEAR_LAB_PCT,
        infirmary: 100 - INFIRMARY_NEAR_BARRACKS_PCT,
        sensorCap: SENSOR_BONUS_CAP,
      })
    ) +
    li(t('help.nodeAssault', { max: MAX_BASE_TURRETS })) +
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
          esc(regionName(r)) +
          '" style="background-image:url(' +
          FLOOR_URL[r] +
          ')">' +
          esc(regionName(r)) +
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
    COLOR_THEMES.map((th) => '«' + th.name + '»').join(', ') +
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
    MUSIC_THEMES.start.map((th) => '«' + th.name + '»').join(', ') +
    '; на геосцені вдень — «' +
    MUSIC_THEMES.geo[1].name +
    '», уночі — «' +
    MUSIC_THEMES.geo[0].name +
    '» і «' +
    MUSIC_THEMES.geo[2].name +
    '» по черзі; у бою — ' +
    MUSIC_THEMES.battle.map((th) => '«' + th.name + '»').join(' чи ') +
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
    patronLossLabel() +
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
