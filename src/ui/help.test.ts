// @vitest-environment jsdom
// П9.1 (Фаза 9, ADR-0013): тести екрана «Як грати» (src/ui/help.ts) — чиста
// логіка показу isFirstVisit і DOM-поведінка модуля на розмітці з реального
// index.html (без дублювання). Інтеграцію у складі застосунку (перший візит
// при порожніх слотах, кнопка «?» відкриває/закриває) покриває main.ui.test.ts.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AI_WAIT_LIMIT, RETREAT_HP } from '../core/ai';
import { AMBUSH_CHANCE } from '../core/landing';
import { enemyFaceStyle } from './enemy-menu';
import htmlRaw from '../../index.html?raw';
import { CSS } from '../styles/styles';
// П10.2: version з package.json — єдине джерело числа (урок П9.1); тест
// звіряє показ екрана з ним, дублювати версію в твердженні не можна.
import pkg from '../../package.json';
import {
  BALCONY_ACCURACY,
  BALCONY_VISION,
  COVER_MULT,
  EVAC_AP_COST,
  GRENADE_AP_COST,
  MOVE_AP_PER_CELL,
  OVERWATCH_AP_COST,
  VISION_RANGE,
} from '../core/combat';
import { CIVILIANS, DARK_VISION, REINFORCE_THREAT, REINFORCE_THREAT_2, RESCUE_NEED, makeSoldier } from '../core/mission';
import { WEAPONS } from '../core/weapons';
import { BASE_LAB_SLOTS, KEY_PROJECTS, SCIENTIST_SALARY } from '../core/research';
import {
  HOLD_DAYS_PER_ENEMY,
  HOLD_ENEMIES_MAX,
  HOLD_ENEMY_STEP,
  NG_PLUS_ENEMIES,
  NG_PLUS_ENEMIES_FROM,
  NG_PLUS_MAX,
  NG_PLUS_THREAT_PCT,
  forgePrice,
} from '../core/campaign';
import { hirePrice } from '../core/economy';
import { PATRON_LOSS_PCT, REGION_IDS, REGION_NAMES, createRegions, type RegionId } from '../core/regions';
import { ROOMS, type RoomKind } from '../core/base';
import { INTERCEPTOR_COST, WORKSHOP_CATALOG, itemName } from '../core/workshop';
import { SCENARIOS } from '../core/scenarios';
import { ALLY_PACT_THREAT, DEAL_DAYS, PATRON_DAY, STORY_CARDS, STORY_MONEY, STORY_THREAT, STORY_THREATS, STORY_TRUST } from '../core/story';
import { DOCTRINE_ACCURACY, DOCTRINE_AID_BONUS, DOCTRINE_ASSAULT_AP, DOCTRINE_OVERWATCH, DOCTRINE_WINS } from '../core/doctrine';
import { SEAL_RETRY_MINUTES, SEAL_RETURN_TRUST } from '../core/second-goal';
import { HEART_ENEMIES, HEART_ESCORT, NODE_HP } from '../core/assault';
import { ENEMY_KINDS, ENEMY_NAMES, VOICE_DAMAGE, VOICE_EVERY, type EnemyKind } from '../core/enemies';
import { FINALE_ESCORT, FINALE_ESCORT_BY_PRESET, SORTIES, SORTIE_ENEMIES, SORTIE_TURN_LIMIT } from '../core/third-goal';
import { BETRAYAL_FINALE_TURNS, BETRAYAL_FINALE_TURNS_EASY, RITUAL_CIRCLES } from '../core/betrayal';
import { dayOrd } from './help-schemes';
import { HELP_DE } from './i18n/de/help';
import { HELP_EN } from './i18n/en/help';
import { HELP_UK } from './i18n/uk/help';
import { LAST_STAND_TURNS, LAST_STAND_WAVES, SIEGE_ASSAULT_DAYS, SIEGE_DAYS, SIEGE_ENEMY_DAYS } from '../core/siege';
import { BEYOND_SIZE } from '../core/beyond';
import {
  ALLY_ALLOWANCE_PCT,
  ALLY_SALARY_PCT,
  ALLY_THREAT_PER_DAY,
  ALLY_TROPHY_MULT,
  THREAT_BATTLE_LOST,
  THREAT_HEART_LOST,
  THREAT_PER_DAY,
  THREAT_PER_EXTRA_TURN,
} from '../core/campaign';
import { STORY_SPEAKERS } from './story-texts';
import { CHAMPION_CHANCE, CHAMPION_THREAT } from '../core/broods';
import { GEO_TABS_QUERY } from './geo-tabs';
import { geoThemeIndex } from './music';
import { DAY_FROM, DAY_TO } from './daylight';
import { SKY_WEIGHTS } from './ambient';
import { HELP_KEYS, HELP_SPEAKER_PX, createHelp, isFirstVisit, type Help } from './help';

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
// п35.4 (Т.362): схема «Як грати» — role="img", її текст для диктора — aria-label
const scheme = (cls: string): string | null =>
  document.querySelector(`#help-screen .hs.${cls}[role="img"]`)?.getAttribute('aria-label') ?? null;

// Розмітка #help-screen — з реального index.html (дрейф розмітки ловиться тут).
beforeAll(() => {
  document.body.innerHTML = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
});

// #help-screen — спільний DOM-елемент між тестами: чистий старт — примусово
// приховано, щоб стан попереднього тесту не протікав у наступний.
function freshHelp(storageOk = true, slotsEmpty = true): Help {
  const help = createHelp({
    storageOk: () => storageOk,
    slotsEmpty: () => slotsEmpty,
  });
  help.close();
  return help;
}

const BETRAYAL_STORY = ['betrayal', 'betrayal-clue', 'accuse-wrong', 'betrayal-exposed', 'betrayal-finale-lost', 'victory-4'];
// п40.3 (ADR-0277): 5 карток «Облоги міста»; README описує їх з п40.6 (Т.405): «66 сюжетних карток … і п'ять в «Облозі міста»»
const SIEGE_STORY = ['siege', 'siege-assault', 'last-stand', 'last-stand-lost', 'victory-5'];

describe('П9.1: логіка показу isFirstVisit (EARS Фази 9)', () => {
  it('перший візит: сховище доступне, усі слоти порожні', () => {
    expect(isFirstVisit(true, true)).toBe(true);
  });
  it('є сейв у слотах — не перший візит, екран сам не показується', () => {
    expect(isFirstVisit(true, false)).toBe(false);
  });
  it('сховище недоступне — сейвів немає, перший візит', () => {
    expect(isFirstVisit(false, false)).toBe(true);
  });
});

describe('П9.1: екран «Як грати» — контент з констант ядра', () => {
  // п22.8 (ADR-0190; аудит PR #554): надбавка ворогів — лише з п'ятим бійцем, як extraEnemies
  it('«Розвиток»: надбавка ворогів — із 5-м бійцем; «Авто» вживає стимулятор', () => {
    freshHelp();
    const text = $('help-screen').textContent ?? '';
    expect(text).toContain('із 5-м бійцем — ще один ворог у бою');
    expect(text).toContain('«Авто» вживає сам');
  });

  it('легенда, мета кампанії (ланцюжок, загроза, ваги рахунку), керування з гарячими клавішами', () => {
    freshHelp();
    const text = $('help-screen').textContent ?? '';
    expect(text).toContain('Як грати');
    // Легенда
    expect(text).toContain('Вузол «Рубіж»');
    expect(text).toContain('Сенсорна сітка');
    // п35.4 (Т.362, ADR-0268 п. 4): рядки «Зонди Розриву», «Перехоплення», «Місії» — схемою циклу зонда і коротким рядком
    expect(scheme('hs-probe')).toBe(
      'Цикл зонда: сенсорна сітка бачить зонд; у повітрі — перехоплення, приземлений — місія; перемога — премія і трофеї.'
    );
    expect(text).toContain(
      'Зонди — «розвідник» і «збирач». Перехоплення: дистанцію вибираєте щораунду, можна відступити. Місія: трофеї — по одному за ворога, убитого у виграній місії (їх потребують протоколи); поразка — рани; досвід дає звання, з «Бійця» — роль із дією раз за бій (R).'
    );
    // Мета кампанії (ADR-0033): ваги рахунку (ветерани 50 / кредити 0.25 — глосарій П12.6:
    // «кредити», не «гроші»); п18.3 (рішення власника «А. Мінімум»): рядка «Вистояти 30 діб» немає
    expect(text).not.toContain('30 діб');
    expect(text).not.toContain('Вистояти');
    // п18.5 (ADR-0157; рішення власника «А. Повні»): ланцюжок, загроза з числами, поразка, вороги за загрозою;
    // «Рахунок» — коротший рядок
    // п35.4 (Т.362): ланцюжок, пороги штурмів і поразка на 100 — схемою; банкрутство — у рядку «Загроза»
    expect(scheme('hs-gate')).toBe(
      'Протоколи «Анатомія Розриву» → «Пеленг брами» → «Ключ брами» → Брама Розриву — фінальна місія, перемога. Загроза 0–100: штурми на 60, 75, 90, на 100 — поразка.'
    );
    expect(text).toContain('«Анатомія Розриву»→«Пеленг брами»→«Ключ брами»→Брама Розриву');
    expect(text).toContain(
      'Загроза: +2 за добу, +6 за виявлений зонд, що відлетів без бою (+2 — невиявлений), −1 за виграну місію, ±3 — сюжетна картка. Штурм без боєготових програно без бою; банкрутство (немає боєготових і кредитів на вербування) — теж поразка.'
    );
    // п24.6 (ADR-0205): рядок «Вороги» — у вкладці «Бій», з іменем і бюстом
    expect(text).toContain(
      'з іменем («Демон Вирг») і мальованим бюстом у меню на ворогові: демон; із загрози 8 гончак (кігті впритул), з 17 голем (броня 2), з 27 око (промінь до 16).'
    );
    expect(text).toContain('Рахунок: 100 за зонд · 150 за місію · 50 за живого · 0,25 за кредит.');
    // п24.6 (рішення власника «А. Як на аркуші»): перелік подій «До події» — лише в README
    expect(text).toContain('«До події» стає на першій події, «+1 доба» — на зонді, штурмі чи інциденті.');
    // Числа економіки (П8.6): дотація 75, премії 110/170
    expect(text).toContain('дотація до 75/добу'); // п19.4 (рішення власника Т.207): дотація — за довірою регіонів
    // п24.6 (231 (г)): ціни з бонусом району — з hirePrice / forgePrice ядра (на старті ★ діють усі чотири)
    expect(text).toContain(
      'вербування оперативника 100 (★ Нетрі — ' +
        hirePrice(undefined, createRegions()) +
        ') · ремонт перехоплювача 50 · перехоплювач 200 (★ Порт — ' +
        forgePrice(INTERCEPTOR_COST, undefined, createRegions()) +
        ').'
    );
    expect(hirePrice(undefined, createRegions())).toBe(80);
    expect(forgePrice(INTERCEPTOR_COST, undefined, createRegions())).toBe(160);
    // п19.4: рядок «Регіони» — числа з констант ядра; п24.6 — рядок «Довіра» вкладки «Місто»
    expect(text).toContain(
      'Довіра: −30 / −15 за зонд, що відлетів без бою (виявлений / ні), +10 за виграну місію, ±10 — сюжетна картка; дотація — за довірою, на 0 район виходить.'
    );
    // п34.2 (Т.351, ADR-0267 Т4; 239 (б)): рівні рецептів «Алхімічної» — з BREW_LEVEL
    expect(text).toContain('«Щит» (поглинає перше влучання; алхімік 2), «Еліксир чемпіона» (обидва; алхімік 3)');
    expect(text).toContain(
      '«Кузня»: протокол відкриває предмет чи зброю — замовте виготовлення («Пробивний заряд» — ще й трофей гончака); там же — до 3 перехоплювачів.'
    );
    expect(WORKSHOP_CATALOG['breach-charge'].trophies).toEqual({ hound: 1 }); // «трофей гончака» — з каталогу // п20.5
    expect(text).toContain('110 (розвідник) / 170 (збирач)');
    // Керування: тулбар дій (П13.2) + тап-тап + гарячі клавіші 1/2/3/O/M/G/V/E/Esc (урок П11.9)
    // п32.7 (Т.341): рядок «Мишею» скорочено — без «дії — плитки тулбара збоку» (висота вкладки «Бій» на 1366 × 768)
    expect(text).toContain('«Авто» — авто-бій');
    // п24.6: керування боєм — вкладка «Бій» (мишею / клавіші / дотиком)
    expect(text).toContain('повторний — хід');
    expect(text).toContain('клік по демону — меню пострілів'); // Т.131
    expect(text).toContain('1');
    expect(text).toContain('O');
    expect(text).toContain('гель');
    expect(text).toContain('граната');
    // П15.6: клавіша евакуації (Т.71) у довідці; п47.4 (Т.460): слово — в aria-label значка клавіші
    expect(document.querySelector('#help-battle .help-key[aria-label="V — евакуація"]')).not.toBeNull();
    expect(text).toContain('E');
    expect(text).toContain('Esc');
  });
  it('T.39: блок «Наука і спорядження» — числа з констант ядра (зарплата, слоти лабораторії)', () => {
    freshHelp();
    const text = $('help-screen').textContent ?? '';
    expect(text).toContain('Наука і спорядження');
    expect(text).toContain('Техноманти');
    // п19.4 (рішення власника Т.207 «А»): «Техноманти» і «Протокол» — один рядок
    expect(text).toContain(
      'від 1 очка потоку і ' + SCIENTIST_SALARY + ' кр. за добу кожен; до ' + BASE_LAB_SLOTS + ' протоколів одночасно'
    );
    expect(text).toContain('«Кузня»');
    expect(text).toContain('Видача');
    // п20.5 (рішення власника «А. Як на аркуші»): видача — у вікні перед вильотом; ADR-0364 п. 17 — і кнопкою «Спорядити»; укриття — числа з COVER_MULT
    // п24.6 (173): гарматний модуль — у картці перехоплювача; укриття — у вкладці «Бій»
    expect(text).toContain(
      'Видача: зброя й предмети — перед вильотом чи кнопкою «Спорядити» в «Ростері», гарматний модуль — у картці перехоплювача; гель, граната й заряд витрачаються в бою.'
    );
    expect(text).not.toContain('Укриття: стіна — шанс');
  });
  it('П10.2: показує версію гри зі зборки (vite define ← package.json)', () => {
    freshHelp();
    const text = $('help-screen').textContent ?? '';
    // Значення інжектиться vite define з package.json (vite.config.ts);
    // твердження читає той самий package.json — джерело одне, дублів немає.
    expect(text).toContain('Версія ' + pkg.version);
  });
});

describe('Т.49: слово «перехоплювач» без друкарської помилки', () => {
  it('довідка і розмітка сторінки: «перехоплювач», а не «перехоплюач»', () => {
    freshHelp();
    const text = $('help-screen').textContent ?? '';
    expect(text).toContain('загін і перший перехоплювач живуть у ньому'); // п19.4
    expect(text).toContain('ремонт перехоплювача');
    expect(text).not.toContain('ерехоплюач');
    expect(htmlRaw).toContain('Перехоплювач: <b id="ictx-fighter">');
    expect(htmlRaw).toContain('<h2 data-icon="fighter">Ангар</h2>'); // Т.128: іконка заголовка; п39.2 (ADR-0276) — «Ангар»
    expect(htmlRaw).not.toContain('ерехоплюач');
  });
});

describe('П9.1: відкриття/закриття і перший візит', () => {
  it('maybeShowOnFirstVisit: порожні слоти — показано', () => {
    const help = freshHelp(true, true);
    help.maybeShowOnFirstVisit();
    expect(help.isOpen()).toBe(true);
    expect($('help-screen').classList.contains('hidden')).toBe(false);
  });
  it('maybeShowOnFirstVisit: зайняті слоти — не показано', () => {
    const help = freshHelp(true, false);
    help.maybeShowOnFirstVisit();
    expect(help.isOpen()).toBe(false);
    expect($('help-screen').classList.contains('hidden')).toBe(true);
  });
  it('open відкриває будь-коли; кнопка «Грати» закриває', () => {
    const help = freshHelp(true, false); // навіть якщо не перший візит
    help.open();
    expect(help.isOpen()).toBe(true);
    ($('btn-help-close') as HTMLButtonElement).click();
    expect(help.isOpen()).toBe(false);
    expect($('help-screen').classList.contains('hidden')).toBe(true);
  });
});

describe('Т.90: правило евакуації в «Як грати» (кандидат 91)', () => {
  it('пункт «Евакуація» у легенді: плитка, клавіша V, ціна з ядра, без премії, перепитування', () => {
    freshHelp();
    const legend = [...$('help-screen').querySelectorAll('.help-cols > div')].find((d) => d.querySelector('h3')?.textContent === 'Легенда');
    const text = legend?.textContent ?? '';
    expect(text).toContain(
      'Евакуація — плитка «Евакуація» або клавіша V, ' +
        EVAC_AP_COST +
        ' AP, лише з синьої клітинки висадки. Якщо евакуювати всіх, хто лишився на полі, премії за місію немає; останнього бійця гра перепитає.'
    );
  });
});

// п24.6 (ADR-0205; ADR-0200 п. 7, 16; рішення власника «А. Як на аркуші»): вкладка «Бій» — керування мишею,
// клавішами й дотиком, AP і дозор (числа карток навчання, 237 (д)), зброя (208 (е)), укриття (207 (г)),
// вороги (215 (в)), «загін вибув — поразка» (231 (г)); «Основи» — «Час і старт» зі «Сценаріями».
describe('п24.6: вкладка «Бій» і «Час і старт»', () => {
  const pane = (id: string): string => $(id).textContent ?? '';

  it('сім вкладок у порядку «Основи · Бій · Розвиток · Місто · Сюжет · Рішення · Вороги й спорядження» (п30.5); «Бій» показує свою панель, інші ховає', () => {
    const help = freshHelp();
    help.open();
    const tabs = [...document.querySelectorAll('.help-tabs [role=tab]')].map((b) => b.textContent);
    expect(tabs).toEqual(['Основи', 'Бій', 'Розвиток', 'Місто', 'Сюжет', 'Рішення', 'Вороги й спорядження']); // п29.10: нова назва; п30.5: «Рішення»
    expect($('help-battle').classList.contains('hidden')).toBe(true);
    $('btn-help-tab-battle').click();
    expect($('help-battle').classList.contains('hidden')).toBe(false);
    expect($('help-basics').classList.contains('hidden')).toBe(true);
    expect($('btn-help-tab-battle').getAttribute('aria-selected')).toBe('true');
    expect($('btn-help-tab-basics').getAttribute('aria-selected')).toBe('false');
    expect($('btn-help-tab-battle').getAttribute('aria-controls')).toBe('help-battle');
    help.close();
    help.open(); // кожне відкриття — з «Основ»
    expect($('help-battle').classList.contains('hidden')).toBe(true);
    expect($('help-basics').classList.contains('hidden')).toBe(false);
    help.close();
  });

  // п30.5 (ADR-0250; рішення власника «Сьома вкладка «Рішення»»): числа — з констант ядра
  it('«Рішення» — розвилки, доктрина обох щаблів, покровитель, угоди, нагорода й пара; «Місто» посилається на неї', () => {
    freshHelp();
    $('btn-help-tab-decisions').click();
    expect($('help-decisions').classList.contains('hidden')).toBe(false);
    const t = pane('help-decisions');
    for (const part of [
      'Ярема — дотація +25 % або Зоряна — утримання техномантів −50 %',
      'угода — від загрози 30 доба +1 замість +2, або клятва загону — трофеї ×2',
      'Доктрина — після 3-ї виграної місії, одна з трьох назавжди: «Штурм» — штурмовики +2 AP за хід; «Дозор» — снайпери й «Голка» +10 % точності; «Техномагія» — «Польова допомога» +2 HP.',
      'Другий щабель — з входом у другу мету: «Штурм» — «Шквал» +10 % точності;',
      'Покровитель — на 8-й добі, назавжди: бонус обраного району подвоєний (★★), втрати довіри інших районів ×1,5.',
      'Угоди — на 12-й і 24-й добі: голова району з найнижчою довірою просить +10 собі ціною −10 (з покровителем в іншому районі — −15) району з найвищою',
      'Нагорода інциденту — кнопкою старту: «Премія 140» (і довіра +10), «Довіра +20» чи «Трофеї ×2» — обидві без премії',
      'Пара — інколи (1 з 4 появ) два інциденти разом (пунктир на мапі): старт одного закриває другий як пропущений (−15 довіри, з покровителем в іншому районі — −23).',
    ])
      expect(t).toContain(part);
    expect(pane('help-city')).toContain('(інша нагорода й пари — вкладка «Рішення»)');
  });

  it('«Бій» — числа з констант ядра: AP бійця, ціни дій, дозор, зброя, огляд, укриття', () => {
    freshHelp();
    const t = pane('help-battle');
    const ap = makeSoldier('t', '').maxAp;
    // п35.4 (Т.362, ADR-0268 п. 4): рядок «AP» — схемою ціни AP; ціна дозору — в ній
    expect(scheme('hs-ap')).toBe(
      'AP бійця — ' +
        ap +
        ' на хід. Ціна (постріли — «Гарт»): клітинка ' +
        MOVE_AP_PER_CELL +
        ', евакуація ' +
        EVAC_AP_COST +
        ', швидкий «Гарта» 3, дозор ' +
        OVERWATCH_AP_COST +
        ', черга «Гарта» 4 (3 кулі), граната ' +
        GRENADE_AP_COST +
        ', гель 4, прицільний «Гарта» 5.'
    );
    expect(ap).toBe(10);
    // смуга: клітинок AP — стільки, скільки AP (хід — 10, прицільний — 5)
    const pips = [...document.querySelectorAll('#help-battle .hs-ap .hs-pips')].map((p) => p.children.length);
    expect(pips).toEqual([ap, 1, 2, 3, 3, 4, 4, 4, 5]);
    expect(t).toContain(
      'Дозор (O): у хід демонів боєць один раз стріляє (точність ×0,7) у демона, що рушив у межах дальності на лінії вогню.'
    );
    expect(t).toContain('граната — до 6 клітинок; відстань у межах дальності на шанс не впливає.');
    // літерали тексту, що спираються на ядро: режими зброї з одним режимом (Weapon.only)
    expect([WEAPONS.shotgun.only, WEAPONS.sniper.only, WEAPONS.mg.only]).toEqual([['snap'], ['aimed'], ['auto']]);
    expect(t).toContain('Зброя (шкода / дальність): «Гарт» 3–6 / 12, «Шквал» 4–8 / 6, «Голка» 4–7 / 18, «Град» 3–5 / 12;');
    expect(t).toContain('«Град» — черга з ' + WEAPONS.mg.modes.auto.shots + ' куль;');
    expect(t).toContain('Огляд — ' + VISION_RANGE + ' клітинок');
    // 207 (г): три види низьких перешкод; множники — COVER_MULT
    // п35.4 (Т.362): множники укриття — схемою (плитки ×0,5 / ×0,75 / ×1,2)
    expect(scheme('hs-cover')).toBe('Шанс по цілі: стіна з боку стрільця ×0,5, низька перешкода ×0,75, відкрита з флангу чи впритул ×1,2.');
    expect(t).toContain('×0,5стіна×0,75низька×1,2фланг');
    expect(t).toContain('Низька (ящики, відбійник, уламки) — не пройти, огляду й вогню не закриває. Граната й кігті укриття не знають.');
    expect(COVER_MULT).toEqual({ none: 1.2, half: 0.75, full: 0.5 });
  });

  it('п26.5 (ADR-0217): «Бій» — розділи «Ворог і мапа» (під «Укриттям») і «Мапи районів» з числами ядра', () => {
    freshHelp();
    const t = pane('help-battle');
    expect(t).toContain('Ворог і мапа');
    expect(t).toContain(
      'ШІ оминає ваш дозор (чекає ≤ 2 ходи), іде з флангу (легкий і норма — з укриття чи здалеку), поранений (≤ 50 % HP) раз відступає; над ворогом — око (дозор) чи стрілка (відступ).'
    );
    expect(t).toContain('⚑ Підкріплення місії зонда з загрози 20 (з 40 — двоє): розрив на краю після 3-го ходу демонів.');
    expect(t).toContain('≈ Кожна третя висадка зонда — засідка.');
    expect(AMBUSH_CHANCE).toBeCloseTo(1 / 3);
    expect(t).toContain('Мапи районів');
    expect(t).toContain(
      'Промзона: бочка (постріл 1–3 чи граната) вибухає, як граната. Нетрі: огляд 8, ліхтар — 3 × 3. Шпилі: балкон +2 огляду, +10 % влучності.'
    );
    expect([AI_WAIT_LIMIT, RETREAT_HP, REINFORCE_THREAT, REINFORCE_THREAT_2, DARK_VISION, BALCONY_VISION, BALCONY_ACCURACY]).toEqual([
      2, 0.5, 20, 40, 8, 2, 0.1,
    ]);
    // чотири клітинки сітки, як до п26.5: розділи — у клітинках «Укриття» і «Вороги й результат»
    expect($('help-battle').children).toHaveLength(4);
  });

  it('«Бій» — керування дотиком (235 (в)), клавіші з R і S (173), вороги й «загін вибув — поразка»', () => {
    freshHelp();
    const t = pane('help-battle');
    expect(t).toContain(
      'розведіть два пальці або двічі тапніть поза зоною ходу — поле до ×2,5, тягніть пальцем — зсув, «Усе поле» — назад'
    );
    expect(t).toContain('без збільшення палець на полі гортає сторінку');
    // п26.6: P (ADR-0215); п29.11: H, D, J (ADR-0245); п33.6: C (Т.348); п47.4 (Т.460, ADR-0287 п. 1): клавіша і значок,
    // слово — у title і aria-label, на дотику рядок схований (CSS)
    const keys = [...document.querySelectorAll<HTMLElement>('#help-battle .help-keys .help-key')];
    expect(keys.map((k) => k.getAttribute('aria-label')).join(' · ')).toBe(
      '1 — швидкий · 2 — прицільний · 3 — черга · O — дозор · M — гель · G — граната · S — стимулятор · H — снаряд / струмінь · ' +
        'D — шашка · J — глушник · R — дія ролі · P — «Позиція» · V — евакуація · C — заряд · E — кінець ходу · Esc — скасувати'
    );
    expect(keys.every((k) => k.getAttribute('role') === 'img' && k.querySelector('kbd') && k.querySelector('svg.help-key-icon'))).toBe(
      true
    );
    expect(keys.map((k) => k.title)).toEqual(HELP_KEYS.map(([, , w]) => w));
    expect(keys.map((k) => k.textContent).join(' ')).toBe(HELP_KEYS.map(([k]) => k).join(' ')); // без слова — лише клавіша
    expect(t).toContain('«Авто» — авто-бій (з «Позицією» — у дозорі)');
    expect(t).toContain('Загін вибув (живих бійців на полі немає і жодного бійця не евакуйовано) — поразка');
    expect(t).toContain('у «Порятунку» — евакуйовано половину цивільних');
    expect(RESCUE_NEED).toBe(Math.ceil(CIVILIANS / 2));
  });

  it('«Основи» — «Час і старт»: вкладки геосцени на дотику, навчання, «Сценарії»; без керування боєм', () => {
    freshHelp();
    const t = pane('help-basics');
    expect(t).toContain('Дотик до 1100 px (телефон, iPad у портреті): вкладки внизу; змах убік гортає їх і бійців перед вильотом.');
    expect(GEO_TABS_QUERY).toBe('(pointer: coarse) and (max-width: 1100px)');
    expect(t).toContain('Навчання — підказки за першими подіями партії; вимкнути — у «Налаштуваннях».');
    expect(t).toContain(
      '«Сценарії» (рядок версії на старті) — ' + SCENARIOS.length + ' віх пізньої гри від бота; ваші збереження не змінюються.'
    );
    expect(t).toContain('Сенсорна сітка (бірюзова пунктирна рамка навколо вузла й ангарів)');
    expect(t).not.toContain('Гарячі клавіші');
    expect(t).not.toContain('Укриття');
    expect(pane('help-city')).toContain('Довіра: −30 / −15');
  });
});

// п27.8 (ADR-0227; ADR-0220 п. 19): вкладка «Сюжет» — картки й вибір, друга мета, музика, звуки й погода; числа — з ядра.
describe('п27.8: вкладка «Сюжет»', () => {
  const pane = (id: string): string => $(id).textContent ?? '';

  it('сюжетні картки: мовці, пороги загрози, час стоїть; вибір на чотирьох картках — числа з STORY_*', () => {
    const help = freshHelp();
    help.open();
    $('btn-help-tab-story').click();
    expect($('help-story').classList.contains('hidden')).toBe(false);
    expect($('btn-help-tab-story').getAttribute('aria-controls')).toBe('help-story');
    const t = pane('help-story');
    expect(t).toContain('говорять Куратор ' + STORY_SPEAKERS.curator.name + ', техномантка ' + STORY_SPEAKERS.technomancer.name);
    expect(t).toContain('на загрозі ' + STORY_THREATS.join(', '));
    expect(t).toContain('Поки картка відкрита, час стоїть');
    expect([STORY_MONEY, STORY_THREAT, STORY_TRUST]).toEqual([100, 3, 10]);
    expect(t).toContain('перша перемога — +100 кр. або −3 загрози');
    expect(t).toContain('«Пеленг брами» і загроза ' + STORY_THREATS[1] + ' — −100 кр. і −3 загрози або +100 і +3');
    expect(t).toContain('перший інцидент — −100 кр. і +10 довіри його району або +100 і −10');
    // вибір — рівно на чотирьох картках (група інцидентів — одна картка з вибором за партію); аудит PR #597: які саме
    // картки — явно, бо текст вкладки бере «загрозу 40» з STORY_THREATS[1], а ядро — літералом
    // п30.2 (ADR-0247): розвилки із союзниками (ally) — поза цим реченням вкладки (тексти — на п30.5)
    // п30.3 (ADR-0248): доктрина — теж поза реченням (тексти — на п30.5)
    const groups = new Set(
      STORY_CARDS.filter((c) => c.choice && !c.choice.some((fx) => fx.ally || fx.doctrine)).map((c) => c.choiceGroup ?? c.id)
    );
    expect([...groups]).toEqual(['first-win', 'gate-bearing', 'threat-' + STORY_THREATS[1], 'incident']);
    expect(t).toContain('закриває її «Далі» чи вибір');
    help.close();
  });

  it('друга мета: печаті з довірою повернення і повтором через добу, «Серце» — склад з ядра', () => {
    freshHelp();
    const t = pane('help-story');
    expect(SEAL_RETRY_MINUTES).toBe(1440);
    expect(REGION_IDS.length).toBe(4);
    expect(t).toContain('по одній у кожному з чотирьох районів');
    expect(t).toContain('повертається з довірою ' + SEAL_RETURN_TRUST);
    expect(t).toContain('поразка чи евакуація — +' + THREAT_BATTLE_LOST + ' загрози і повтор через добу');
    expect(t).toContain(
      'Серце Розриву — після всіх печатей: бій за правилами Брами, ' +
        HEART_ENEMIES +
        ' ворогів (на «легкому» — ' +
        HEART_ESCORT.легкий +
        ', на «складному» — ' +
        HEART_ESCORT.складний +
        '; +1 з 5-м бійцем)'
    ); // п32.5; п37.5 (Т.382): і «складний»
    expect(t).toContain('і бос «Вартовий» (вкладка «Вороги й спорядження»)'); // п29.7 (ADR-0241)
    expect(t).toContain('другий рядок рахунку; поразка чи евакуація — +' + THREAT_HEART_LOST + ' загрози і повтор через добу'); // п30.6
    expect(t).toContain('+' + THREAT_PER_DAY + ' за добу');
  });

  it('аудит PR #597: літерали README про сюжет і другу мету — числа ядра (README будується не з констант)', () => {
    expect(STORY_THREATS).toEqual([20, 40, 60, 75, 90]);
    expect([SEAL_RETURN_TRUST, HEART_ENEMIES, THREAT_BATTLE_LOST, THREAT_HEART_LOST, THREAT_PER_DAY]).toEqual([25, 13, 10, 20, 2]); // п88.2: 13; п87.2: 12; п73.5: 10; п37.5: 9; п30.6; п32.5: супровід «Серця» «норми» — 8
    expect([CHAMPION_THREAT, CHAMPION_CHANCE]).toEqual([40, 0.5]);
    // п36.7: 6 карток «Зради в місті» README опише з релізом ч.2 (п36.10)
    expect(STORY_CARDS.filter((c) => !BETRAYAL_STORY.includes(c.id) && !SIEGE_STORY.includes(c.id)).length).toBe(55); // README: «55 сюжетних карток (39 у першій меті, вісім у другій і вісім у третій)» (п30.9)
    // п30.3 (ADR-0248): README — доктрина, покровитель, угоди — числа ядра
    expect([DOCTRINE_WINS, DOCTRINE_ASSAULT_AP, DOCTRINE_ACCURACY, DOCTRINE_AID_BONUS, DOCTRINE_OVERWATCH]).toEqual([3, 2, 0.1, 2, 0.85]);
    expect([PATRON_DAY, ...DEAL_DAYS, PATRON_LOSS_PCT]).toEqual([8, 12, 24, 150]);
    // п30.2 (ADR-0247): README — розвилки із союзниками, числа ядра
    expect([ALLY_ALLOWANCE_PCT, ALLY_SALARY_PCT, ALLY_THREAT_PER_DAY, ALLY_TROPHY_MULT, ALLY_PACT_THREAT]).toEqual([125, 50, 1, 2, 30]);
  });

  // п30.10 (ADR-0255; ADR-0246 EARS 12): колонка «Третя мета» у «Сюжеті» й Аватар у «Босах» — числа з ядра
  it('третя мета: вилазки, ліміт ходів, фінал з Аватаром і «Хвилею Голосу» — числа ядра', () => {
    const help = freshHelp();
    const t = pane('help-story');
    expect(SORTIES).toBe(3); // «трьох» — словом
    expect(KEY_PROJECTS.length).toBe(3); // п35.4: «3 протоколи» у схемі трьох мет — форма для 2–4
    // п35.4 (Т.362): «Грати далі» другої й третьої мети — схемою трьох цілей і одним рядком
    expect(scheme('hs-goals')).toBe(
      'Три мети: Брама Розриву (3 протоколи) → «Серце Розриву» (печаті районів) → «По той бік» (три вилазки і джерело Голосу).'
    );
    expect(t).toContain('Брама3 протоколи→«Серце»печаті→«По той бік»три вилазки');
    expect(t).toContain(
      '«Грати далі» після перемоги: загроза — з того самого числа (+2 за добу), місто живе далі, рахунки перемог лишаються.'
    );
    expect(t).toContain(
      'мапа ' +
        BEYOND_SIZE +
        ' × ' +
        BEYOND_SIZE +
        ' з кристалами й безоднею, ' +
        SORTIE_ENEMIES[0] +
        ', ' +
        SORTIE_ENEMIES[1] +
        ' і ' +
        SORTIE_ENEMIES[2] +
        ' ворогів (+1 з 5-м бійцем), без евакуації'
    );
    expect(t).toContain(
      'Ліміт ' +
        SORTIE_TURN_LIMIT +
        ' ходів — за кожен понад +' +
        THREAT_PER_EXTRA_TURN +
        ' загрози, не більше +10 за бій; поразка — +' +
        THREAT_BATTLE_LOST +
        ' і повтор через добу'
    );
    const a = ENEMY_KINDS.avatar;
    expect(t).toContain(
      'після трьох вилазок: Аватар Голосу (HP ' +
        a.hp +
        ', броня ' +
        a.armor +
        ', промінь) і ' +
        FINALE_ESCORT +
        ' ворогів (на «легкому» — ' +
        FINALE_ESCORT_BY_PRESET.легкий +
        ', на «складному» — ' +
        FINALE_ESCORT_BY_PRESET.складний +
        '; +1 з 5-м бійцем), той самий ліміт' // п37.5 (Т.382); п70.5 (ADR-0334) — «складний» знову зі своїм числом
    );
    expect(t).toContain('кожен ' + VOICE_EVERY + '-й хід ворогів −' + VOICE_DAMAGE + ' HP кожному, кого Аватар бачить');
    expect(t).toContain('третій рядок рахунку і кінець кампанії; поразка — +' + THREAT_HEART_LOST + ' загрози і повтор через добу');
    expect(pane('help-foes')).toContain('Аватар Голосу — у фіналі третьої мети: HP ' + a.hp + ', броня ' + a.armor);
    // п33.5 (Т.347; рішення власника «Як радиш, схвалюю»): рядок «Диверсії» — числа з ядра
    expect(pane('help-foes')).toContain(
      'Диверсія — із загрози 20: три заряди в кутах, кожен коштує 2 AP на його клітинці. Після третього лишається 5 ходів до вибуху, і хто поза зоною висадки, гине. Перемога — евакуюватись після третього заряду.'
    );
    // README будується не з констант — його літерали третьої мети
    expect([BEYOND_SIZE, ...SORTIE_ENEMIES, SORTIE_TURN_LIMIT, THREAT_PER_EXTRA_TURN, FINALE_ESCORT]).toEqual([20, 5, 6, 7, 12, 1, 10]);
    expect(FINALE_ESCORT_BY_PRESET).toEqual({ легкий: 5, норма: 10, складний: 11 }); // п88.2: README — «10 ворогів (на «легкому» — 5, на «складному» — 11; …)»
    expect([a.hp, a.armor, VOICE_EVERY, VOICE_DAMAGE, THREAT_HEART_LOST, THREAT_BATTLE_LOST]).toEqual([60, 2, 3, 2, 20, 10]);
    help.close();
  });

  // п36.8 (Т.374, ADR-0270 п. 8; рішення власника «Як радиш · схвалюю»): «Зрада в місті» — схемою під третьою метою
  it('«Зрада в місті»: схема в колонці «Третя мета» — «Обряд», слід, звинувачення, «Зірвати ритуал»; числа ядра', () => {
    freshHelp();
    expect([RITUAL_CIRCLES, BETRAYAL_FINALE_TURNS, BETRAYAL_FINALE_TURNS_EASY]).toEqual([3, 4, 10]); // п37.5 (Т.382)
    expect(scheme('hs-betrayal')).toBe(
      'Зрада в місті: кожен виграний «Обряд» дає слід, і з одного голови знято підозру. Влучне звинувачення відкриває «Зірвати ритуал»: 3 кола за 4 ходи (на «легкому» — 10).'
    );
    const col = document.querySelector('#help-story .hs-betrayal')!.parentElement!;
    expect(col.querySelector('h3')!.textContent).toBe('Третя мета');
    expect(col.querySelector('.hs-betrayal')!.textContent).toBe(
      '«Зрада в місті»:«Обряд»→«Слід»→«Звинуватити»/«Чекати слідів»→«Зірвати ритуал»'
    );
  });

  // п40.4 (Т.403, ADR-0277 п. 7; рішення власника «Як у переліку · схвалюю»): «Облога міста» — схемою; у «Сюжеті» не
  // вміщалась гейтом висоти (782 px на 1366 × 768) — під «Після кампанії» вкладки «Рішення» (картка власникові)
  it('«Облога міста»: схема в «Рішеннях» під «Після кампанії» — штурм району, штурм бази, «Остання оборона», «Місто втримано»', () => {
    freshHelp();
    expect([SIEGE_DAYS, SIEGE_ENEMY_DAYS, [...SIEGE_ASSAULT_DAYS], LAST_STAND_WAVES, LAST_STAND_TURNS]).toEqual([10, 3, [4, 8], 2, 8]);
    expect(scheme('hs-siege')).toBe(
      'Облога міста: 10 діб щодоби «Штурм району» в одному з районів, кожні 3 доби (на «складному» — 2) +1 ворог. На 4-ту і 8-му добу — штурм бази. На 10-ту — «Остання оборона»: 2 хвилі, тримати 8 ходів ворогів. Виграв — «Місто втримано».'
    );
    const col = document.querySelector('#help-decisions .hs-siege')!.parentElement!;
    expect(col.querySelector('h3')!.textContent).toBe('Після кампанії');
    expect(document.querySelector('#help-story .hs-siege')).toBeNull();
    // аудит PR #773: порядкові «доби» для інших значень констант
    expect([1, 2, 3, 4, 7, 8, 10, 11, 13, 17, 18, 21, 23].map((n) => dayOrd(n, false)).join(' ')).toBe(
      '1-ша 2-га 3-тя 4-та 7-ма 8-ма 10-та 11-та 13-та 17-та 18-та 21-ша 23-тя'
    );
    expect([1, 3, 8, 12].map((n) => dayOrd(n, true)).join(' ')).toBe('1-шу 3-тю 8-му 12-ту');
    expect(col.querySelector('.hs-siege')!.textContent).toBe(
      '«Облога міста»:«Штурм району» щодоби→штурм бази: 4-та і 8-ма доба→«Остання оборона»: 10-та доба→«Місто втримано»'
    );
  });

  // п41.4 (Т.410, ADR-0279: «Схема «Перша доба» в «Як грати» — кодом»): поради Яреми 4, 1, 2 і 6 ланцюжком у «Основах»
  // під «Наукою і спорядженням»; загроза за добу — з ядра
  it('«Перша доба»: схема в «Основах» під «Наукою і спорядженням» — техномант, перехоплення, місія, загроза за добу', () => {
    freshHelp();
    expect(THREAT_PER_DAY).toBe(2);
    expect(scheme('hs-firstday')).toBe(
      'Перша доба: найміть техноманта в «Лабораторії»; зонд у повітрі — перехопіть; зонд сів — запускайте місію; кінець доби — загроза +2.'
    );
    const fd = document.querySelector('#help-basics .hs-firstday')!;
    expect(fd.parentElement!.querySelector('h3')!.textContent).toBe('Наука і спорядження');
    expect(fd.previousElementSibling!.tagName).toBe('UL'); // під переліком «Науки і спорядження», останньою в колонці
    expect(fd.nextElementSibling).toBeNull();
    expect(fd.textContent).toBe('Перша доба:техномант у «Лабораторії»→зонд у повітрі — перехопити→сів — місія→кінець доби: загроза +2');
  });

  it('звук і погода: теми музики за сценою, тумблери, погода за місією і без неї на штурмі', () => {
    freshHelp();
    const t = pane('help-story');
    // п28.7 (271 (б)): теми п28.5 — назви з THEMES music.ts і правило musicVariant (вдень — geo[1], уночі — geo[0] і geo[2])
    expect(t).toContain(
      'на старті — «Неонова затока»; на геосцені вдень — «Ранок над затокою», уночі — «Місто під дощем» і «Пара над Промзоною» по черзі; у бою — «Розрив» чи «Вогонь на дахах» за місією'
    );
    expect(geoThemeIndex(DAY_FROM)).toBe(1);
    expect([geoThemeIndex(DAY_TO), geoThemeIndex(DAY_TO + 1440)].sort()).toEqual([0, 2]);
    expect(t).toContain('тумблер «Музика» — у «Налаштуваннях»');
    expect(t).toContain('під тумблером «Звук»');
    // п28.7 (272 (а)): погода — за місією з вагами району (SKY_WEIGHTS), а не «за районом»
    expect(t).toContain('бою — за місією: ясно, туман, дощ чи злива (Нетрі дощовіші, Шпилі ясніші)');
    expect(SKY_WEIGHTS.south[0]).toBeLessThan(SKY_WEIGHTS.north[0]); // Нетрі дощовіші, Шпилі ясніші
    expect(SKY_WEIGHTS.south[2] + SKY_WEIGHTS.south[3]).toBeGreaterThan(SKY_WEIGHTS.north[2] + SKY_WEIGHTS.north[3]);
    expect(t).toContain('штурм, Брама й «Серце» — без погоди');
    expect(t).not.toContain('за районом:');
  });

  it('п28.7, п39.3: «Місто» — «Операції», журнал у «Меню», день і ніч, теми кольору', () => {
    freshHelp();
    const t = pane('help-city');
    expect(t).toContain('«Операції» під мапою — усі старти');
    expect(t).toContain('«✦ Перехопити» є й у картці «Ангара»'); // п40.3 (ADR-0277 п. 9, хвіст 392 (а))
    expect(t).toMatch(/Журнал — вікно зі значка +у шапці перед «Меню» чи клавішею L/); // п60.2: між словами — значок (svg)
    expect(t).not.toContain('значок із лічильником');
    expect(t).toContain('удень гри (06:00–20:00)');
    expect([DAY_FROM, DAY_TO]).toEqual([360, 1200]); // і README: «вдень гри (06:00–20:00…»
    expect(t).toContain('Тема кольору — у «Налаштуваннях»');
    expect(t).toContain('штурм, Брама й «Серце» — нічні');
  });
});

// п31.7 (Т.332, ADR-0261 EARS 6): «Як грати» звірено з кодом п31.2–п31.3
describe('п31.7: тема на полі й мапі, значки союзу й броні', () => {
  const pane = (id: string): string => $(id).textContent ?? '';
  it('п31.7 (Т.332): тема фарбує поле бою й мапу, союз — значком, броня — щитом на портреті', () => {
    freshHelp();
    expect(pane('help-city')).toContain(
      'панелі, рамки й кнопки, лінії, підсвітки, туман і тло поля бою, назви й межі на мапі; картина підлоги, бійці, портрети й старт — ті самі.'
    );
    expect(pane('help-city')).not.toContain('мапа, поле бою, портрети й старт — ті самі');
    expect(pane('help-decisions')).toContain('Союзники — рядком і значком двох кілець у картці району');
    expect(pane('help-foes')).toContain('На портреті картки загону — щит із числом броні.');
  });
});

// Т.717 (#1212): рядок власника («А», 24.12.2026) — останній у «Керуванні»; значок і перше слово назви — разом
it('#1212: «Керування» кінчається рядком про бій на весь екран зі значком кнопки', () => {
  freshHelp();
  const line = document.querySelector('#help-battle ul')!.lastElementChild!;
  expect(line.textContent).toBe('«На весь екран» — поле на все вікно, палець його тягне.');
  expect(line.querySelector('.nobr > svg.btn-word-icon')!.innerHTML).toContain('M9 3H3v6'); // значок `fullOn`
  expect(line.querySelector('.nobr')!.textContent).toBe('«На');
});

// п32.7 (Т.341, ADR-0263, правила 1 і 12): стеля загрози за вилазку і масштаб колесом миші й трекпадом
describe('п32.7: стеля загрози вилазки, масштаб мишею', () => {
  const pane = (id: string): string => $(id).textContent ?? '';
  it('п32.7 (Т.341): «Мишею» — колесо й щипок трекпада, вилазки — не більше +10 за бій', () => {
    freshHelp();
    expect(pane('help-battle')).toContain('«Стоп» — вручну; колесо чи щипок трекпада — масштаб до ×2,5.');
    expect(pane('help-story')).toContain('загрози, не більше +10 за бій; поразка — +10 і повтор через добу');
  });
});

// п24.7 (ADR-0206, 238 (а, б); рішення власника «А. Верх і липкі вкладки»): відкриття з верху, бокс догори,
// липкий рядок заголовка з вкладками.
describe('п24.7: «Як грати» з верху і з липкими вкладками', () => {
  it('п24.7: відкриття і перемикання вкладки — з верху довідки; фокус на «Грати» без прокрутки', () => {
    const help = freshHelp();
    const screen = $('help-screen');
    const close = $('btn-help-close') as HTMLButtonElement;
    const focus = vi.spyOn(close, 'focus');
    screen.scrollTop = 500;
    help.open();
    expect(screen.scrollTop).toBe(0);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(close);
    screen.scrollTop = 400;
    $('btn-help-tab-city').click();
    expect(screen.scrollTop).toBe(0);
    focus.mockRestore();
    help.close();
  });

  it('п24.7: CSS — бокс догори, рядок заголовка з вкладками липкий з тлом екрана', () => {
    const css = CSS;
    const rule = (sel: string): string => css.slice(css.indexOf(sel + ' {'), css.indexOf('}', css.indexOf(sel + ' {')));
    expect(rule('\n#help-screen')).toContain('align-items: flex-start');
    expect(rule('\n#help-screen .help-box')).toContain('margin: 0 auto');
    const head = rule('\n#help-screen .help-head');
    expect(head).toContain('position: sticky');
    // п34.4 (Т.353, П7): над полем екрана — 16 px чи виріз, що більше
    expect(head).toContain('top: calc(-1 * max(16px, env(safe-area-inset-top, 0px)))');
    // п28.4 (ADR-0231): тло рядка — та сама змінна палітри, що й тло екрана (у кожній темі)
    expect(head).toContain('background: rgb(var(--nk-17))');
    expect(rule('\n#help-screen')).toContain('background: rgb(var(--nk-17) / 0.95)');
  });
});

// п29.7 (ADR-0241; рішення власника «Слабший, супровід 5»): рядок Вартового у «Ворогах і місіях» — числа з ядра,
// промінь раз за хід (ціна променя — усі AP Вартового; рішення «Стоїть біля Серця»).
describe('п29.7: Вартовий у «Ворогах і місіях»', () => {
  it('HP, броня, шкода й дальність променя — з ENEMY_KINDS; «раз за хід»', () => {
    freshHelp();
    const t = $('help-foes').textContent ?? '';
    const w = ENEMY_KINDS.warden;
    expect(w.weapon.modes.aimed.apCost).toBe(w.ap); // промінь — увесь хід
    expect(t).toContain(
      'у фіналі «Серце Розриву»: HP ' +
        w.hp +
        ', броня ' +
        w.armor +
        '; промінь ' +
        w.weapon.damage.join('–') +
        ' раз за хід — по всіх на лінії (з дозору — лише ціль) до ' +
        w.weapon.range +
        ' клітинок; помітивши загін, не підходить — стоїть і б’є. На другій стадії — щит, поки живий хоч один вузол (HP ' +
        NODE_HP +
        ').'
    );
    expect([w.hp, w.weapon.damage, w.weapon.range]).toEqual([40, [3, 5], 12]);
  });
});

// п29.10 (ADR-0244; рішення власника «У вкладку «Вороги й місії»»): стислий блок «Спорядження» — числа з ядра
describe('п29.10: «Спорядження» у вкладці «Вороги й спорядження»', () => {
  it('«Грім» і «Гейзер» з клавішею H, модулі, два види броні, шашка (D) і глушник (J)', () => {
    freshHelp();
    const t = $('help-foes').textContent ?? '';
    const l = WEAPONS.launcher.launcher!;
    expect(t).toContain('Спорядження');
    expect(t).toContain(
      WEAPONS.launcher.name +
        ' (вкладка «Арсенал» «Лабораторії»): плитка «Снаряд» чи H — снаряд по площі хрестом, ' +
        l.ammo +
        ' на бій, до ' +
        l.range
    );
    const j = WEAPONS.jet.jet!;
    expect(j.range).toBe(3); // «клітинки» — відмінок для 2–4
    expect(t).toContain(
      `${WEAPONS.jet.name}: плитка «Струмінь» чи H — пара на ${j.range} клітинки в один із восьми боків, усім на лінії ${j.damage.join('–')}, ${j.apCost} AP; постріл і дозор — як у «Гарта».`
    );
    expect(t).toContain('Модулі «Кузні» — приціл, магазин, ствол');
    expect(t).toContain('Броня — одна на бійця: легка +1 HP і +2 AP, важка −1 від влучання і −2 AP.');
    expect(t).toContain('шашка казана (D) — хмара хрестом на 3 ходи');
    expect(t).toContain('глушник «Кузні» (J) — голем і трутні в радіусі 3');
  });
});

// п48.3 (Т.467, ADR-0288 A; рішення власника «Усі 3 · місц. час · фаза»): бюст кожного ворога й боса з атласу бюстів
// поруч із назвою; бюст — aria-hidden з підписом у title, ряд атласу — як у меню ворога (enemyFaceStyle)
describe('п48.3: бюсти у «Ворогах і спорядженні»', () => {
  it('чотири істоти й чотири пункти босів — з бюстом перед назвою, без маркера', () => {
    freshHelp();
    const lists = [...$('help-foes').querySelectorAll<HTMLElement>('ul.help-faces')];
    expect(lists.map((u) => u.previousElementSibling?.textContent)).toEqual(['Нові істоти', 'Боси']);
    const rows = lists.flatMap((u) => [...u.querySelectorAll<HTMLElement>(':scope > li')]);
    expect(rows).toHaveLength(10); // п63.3 (Т.616): + Мерехтун; п70.3 (Т.668): + Ткач
    const kinds: EnemyKind[] = ['swarm', 'bomber', 'shadow', 'caster', 'blinker', 'weaver', 'avatar', 'queen', 'warden', 'avatar'];
    const k = ENEMY_KINDS;
    const titles = [
      'Трутні',
      'Підривник',
      'Привид',
      'Заклинач',
      'Мерехтун',
      'Ткач',
      'Друга стадія',
      k.queen.name,
      k.warden.name,
      k.avatar.name,
    ];
    rows.forEach((li, i) => {
      const face = li.firstElementChild as HTMLElement;
      expect(face.classList.contains('help-face')).toBe(true);
      expect(face.getAttribute('aria-hidden')).toBe('true');
      expect(face.getAttribute('title')).toBe(titles[i]);
      expect(face.nextElementSibling?.tagName).toBe('B');
      expect(face.getAttribute('style')).toBe(
        new DOMParser()
          .parseFromString('<i style="' + enemyFaceStyle(kinds[i], '') + '"></i>', 'text/html')
          .body.firstElementChild!.getAttribute('style')
      );
    });
    // п70.3 (аудит PR #1147): числа Ткача — на своїх місцях (ADR-0333: 2 ходи, −4 AP)
    expect(rows[5]!.textContent).toContain('на 2 ваші ходи; хто починає хід у них, має −4 AP');
    expect(rows.map((li) => li.querySelector('b')?.textContent)).toEqual([
      'Трутні',
      'Підривник',
      'Привид',
      'Заклинач',
      'Мерехтун',
      'Ткач',
      'Друга стадія',
      ENEMY_KINDS.queen.name + ' ' + ENEMY_NAMES.queen[0],
      ENEMY_KINDS.warden.name + ' ' + ENEMY_NAMES.warden[0],
      ENEMY_KINDS.avatar.name + ' ' + ENEMY_NAMES.avatar[0],
    ]);
  });

  it('CSS: бюст 40 px обтікається текстом, список без маркерів', () => {
    expect(CSS).toMatch(/\.help-cols ul\.help-faces \{[^}]*list-style: none/);
    expect(CSS).toMatch(/\.help-face \{[^}]*float: left;[^}]*width: 40px;[^}]*height: 40px/);
  });
});

// п49.3 (Т.475, ADR-0289 A, B): картинки «Розвитку» й «Міста» з аркушів гри — назви в підказці, поруч із текстом aria-hidden
describe('п49.3: картинки в «Розвитку» й «Місті»', () => {
  it('«Розвиток»: ряд приміщень над «Приміщеннями» і значки рецептів перед назвами «Варіння»', () => {
    freshHelp();
    const row = $('help-growth').querySelector<HTMLElement>('li.help-rooms')!;
    expect(row.getAttribute('aria-hidden')).toBe('true');
    expect(row.nextElementSibling?.querySelector('b')?.textContent).toBe('Приміщення');
    const rooms = [...row.querySelectorAll<HTMLElement>('.help-room')];
    expect(rooms.map((r) => r.dataset.room)).toEqual([
      'lab',
      'forge',
      'boiler',
      'alchemy',
      'infirmary',
      'barracks',
      'sensor',
      'post',
      'range',
      'generator',
    ]);
    expect(rooms.map((r) => r.title)).toEqual(rooms.map((r) => ROOMS[r.dataset.room as RoomKind].name));
    // клітинка атласа 3 × 4 — та сама, що на картині бази (ROOM_CELLS; п66.4, Т.641: «Тир» і «Генератор» — четвертий ряд)
    expect(rooms.map((r) => r.style.backgroundPosition)).toEqual([
      '0% 0%',
      '50% 0%',
      '100% 0%',
      '0% 33.333%',
      '50% 33.333%',
      '100% 33.333%',
      '0% 66.667%',
      '50% 66.667%',
      '0% 100%',
      '50% 100%',
    ]);
    const brew = [...$('help-growth').querySelectorAll('li')].find((li) => li.querySelector('b')?.textContent === 'Варіння')!;
    const icons = [...brew.querySelectorAll<HTMLElement>('.help-ico')];
    expect(icons.map((i) => i.dataset.item)).toEqual(['stim', 'shield', 'elixir']);
    icons.forEach((i) => expect(i.getAttribute('aria-hidden')).toBe('true'));
    expect(icons.map((i) => i.nextSibling?.textContent?.slice(0, 5))).toEqual(['«Стим', '«Щит»', '«Елік']);
  });

  it('«Місто»: чотири плитки районів над «Районами» і сцени «Порятунку» й «Якоря» перед рядками', () => {
    freshHelp();
    const row = $('help-city').querySelector<HTMLElement>('li.help-districts')!;
    expect(row.getAttribute('aria-hidden')).toBe('true');
    expect(row.closest('div')?.querySelector('h3')?.textContent).toBe('Райони');
    expect(row.nextElementSibling?.querySelector('b')?.textContent).toBe('Довіра');
    const tiles = [...row.querySelectorAll<HTMLElement>('.help-district')];
    expect(tiles.map((t) => t.dataset.region)).toEqual(['west', 'north', 'east', 'south']);
    expect(tiles.map((t) => t.textContent)).toEqual(tiles.map((t) => REGION_NAMES[t.dataset.region as RegionId]));
    expect(tiles.map((t) => t.title)).toEqual(tiles.map((t) => t.textContent));
    tiles.forEach((t) => expect(t.style.backgroundImage).toMatch(/district-floor-/));
    const scenes = [...$('help-city').querySelectorAll<HTMLElement>('.help-scene')];
    expect(scenes.map((s) => [s.dataset.scene, s.title, s.nextElementSibling?.textContent])).toEqual([
      ['inc-rescue', 'Порятунок цивільних', 'Порятунок цивільних'],
      ['inc-anchor', 'Якір Розриву', 'Якір Розриву'],
    ]);
    scenes.forEach((s) => {
      expect(s.getAttribute('aria-hidden')).toBe('true');
      expect(s.style.backgroundImage).toMatch(/missions\/inc-/);
    });
  });

  it('ADR-0374 п. 13: рядок про «Спорядити» й ромби — останній в «Інцидентах» «Міста»', () => {
    freshHelp();
    const list = $('help-city').querySelector('.help-scene[data-scene="inc-anchor"]')!.closest('ul')!;
    expect(list.lastElementChild!.textContent).toBe(
      'Кнопка «Спорядити» видає зі складу в порожні слоти й міняє видане з позначкою ▲ на краще. Ромби біля назви місії — небезпека: вона вища, коли хтось у загоні без броні.'
    );
  });

  it('CSS: сцена обтікається текстом, плитки й мініатюри — в один рядок без маркера', () => {
    expect(CSS).toMatch(/\.help-cols li\.help-pics \{[^}]*list-style: none;[^}]*display: flex/);
    expect(CSS).toMatch(/\.help-scene \{[^}]*float: left/);
    expect(CSS).toMatch(/\.help-room \{[^}]*aspect-ratio: 214 \/ 99/);
  });
});

// п49.4 (Т.476, ADR-0289 C, D): сцени місій і значки спорядження у «Ворогах і спорядженні», обличчя мовців у «Сюжеті»
describe('п49.4: картинки у «Ворогах і спорядженні» й «Сюжеті»', () => {
  it("«Нові місії»: сцени «Оборони», «Ескорту», «Гнізда», «Диверсії», «Кур'єра Розриву» (п51.4), «Ретранслятора» (п70.3), «Засліну» (п84.3) перед назвами", () => {
    freshHelp();
    const scenes = [...$('help-foes').querySelectorAll<HTMLElement>('.help-scene')];
    expect(scenes.map((s) => [s.dataset.scene, s.title, s.nextElementSibling?.textContent])).toEqual([
      ['inc-defense', 'Оборона', 'Оборона'],
      ['inc-escort', 'Ескорт', 'Ескорт'],
      ['inc-nest', 'Гніздо', 'Гніздо'],
      ['inc-sabotage', 'Диверсія', 'Диверсія'],
      ['inc-courier', "Кур'єр Розриву", "Кур'єр Розриву"],
      ['inc-shard', 'Уламок Розриву', 'Уламок Розриву'], // п63.4 (Т.617): своя сцена Gemini
      ['inc-relay', 'Ретранслятор', 'Ретранслятор'], // п70.4 (Т.669): своя сцена Gemini
      ['inc-cordon', 'Заслін', 'Заслін'], // п84.5 (Т.805): своя сцена Gemini
    ]);
    scenes.forEach((s) => {
      expect(s.getAttribute('aria-hidden')).toBe('true');
      expect(s.style.backgroundImage).toMatch(/missions\/inc-/);
    });
  });

  it('«Спорядження»: значки «Грому», «Гейзера», модулів, броні, шашки й глушника перед назвою рядка, назва — у підказці', () => {
    freshHelp();
    const gear = [...$('help-foes').querySelectorAll<HTMLElement>('.help-gear-ul > li')];
    const pics = gear.map((li) =>
      [...li.querySelectorAll<HTMLElement>('.help-gear')].map((g) => {
        const ico = g.firstElementChild as HTMLElement;
        expect(ico.getAttribute('aria-hidden')).toBe('true');
        return [ico.dataset.weapon ?? ico.dataset.item, g.title];
      })
    );
    expect(pics).toEqual([
      [['launcher', WEAPONS.launcher.name]],
      [['jet', WEAPONS.jet.name]],
      [
        ['scope', itemName('scope')],
        ['mag', itemName('mag')],
        ['long-barrel', itemName('long-barrel')],
      ],
      [
        ['light-armor', itemName('light-armor')],
        ['armor', itemName('armor')],
      ],
      [
        ['smoke', itemName('smoke')],
        ['jammer', itemName('jammer')],
        ['skylark', itemName('skylark')], // ADR-0366 п. 25
        ['mole', itemName('mole')], // ADR-0368 п. 43
      ],
    ]);
    // значки — перед назвою рядка (жирним)
    gear.forEach((li) => {
      const last = [...li.querySelectorAll('.help-gear')].at(-1);
      expect(last?.nextElementSibling?.tagName).toBe('B');
      expect(last?.getAttribute('aria-hidden')).toBe('true');
    });
    // картинки не додають тексту
    $('help-foes')
      .querySelectorAll('.help-gear, .help-scene')
      .forEach((e) => expect(e.textContent).toBe(''));
  });

  it('«Сюжет»: вісім облич мовців у рядку заголовка, ім’я й роль — у підказці', () => {
    freshHelp();
    const h3 = $('help-story').querySelector('h3')!;
    expect(h3.textContent).toBe('Сюжет');
    const row = h3.querySelector<HTMLElement>('.help-speakers')!;
    expect(row.getAttribute('aria-hidden')).toBe('true');
    expect(row.textContent).toBe('');
    const faces = [...row.children] as HTMLElement[];
    const speakers = Object.values(STORY_SPEAKERS);
    expect(faces.map((f) => f.title)).toEqual(speakers.map((s) => s.name + ' — ' + s.role));
    expect(faces.map((f) => (f.firstElementChild as HTMLElement).dataset.speaker)).toEqual(speakers.map((s) => String(s.col)));
    expect((faces[0].firstElementChild as HTMLElement).style.width).toBe(HELP_SPEAKER_PX + 'px');
    expect(row.closest('div')?.querySelector('li b')?.textContent).toBe('Сюжетні картки');
  });

  it('CSS: картинка рядка замість маркера, обличчя — колом', () => {
    expect(CSS).toMatch(/#help-foes \.help-scenes-ul,\s*#help-foes \.help-gear-ul \{[^}]*padding-left: 0;[^}]*list-style: none/);
    // п51.4 (Т.489): стовпчики «Ворогів» — колонки CSS; п63.3 (Т.616): розділ може перейти в другий стовпчик між пунктами
    // (пункт не рветься, заголовок не відривається), рядки щільніші — гейт висоти 736 px
    expect(CSS).toMatch(/#help-foes:not\(\.hidden\) \{[^}]*column-count: 2;[^}]*line-height: 1\.28;/);
    expect(CSS).toMatch(/#help-foes li \{[^}]*break-inside: avoid;/);
    expect(CSS).toMatch(/#help-foes h3 \{[^}]*break-after: avoid;/);
    expect(CSS).toMatch(/\.help-speakers \.story-face \{[^}]*border-radius: 50%;[^}]*zoom: 1;/);
  });
});

// п33.6 (ADR-0265 п. 1–4, 7; Т.348; рішення власника): блок «Після кампанії» у вкладці «Рішення» — числа з констант ядра
describe('п33.6: «Після кампанії» у вкладці «Рішення»', () => {
  it('«Нова гра+» і «Тримати місто» дослівно, числа — з констант', () => {
    freshHelp();
    const t = $('help-decisions').textContent ?? '';
    expect([NG_PLUS_MAX, NG_PLUS_THREAT_PCT, NG_PLUS_ENEMIES_FROM, NG_PLUS_ENEMIES]).toEqual([3, 110, 2, 1]);
    expect([HOLD_DAYS_PER_ENEMY, HOLD_ENEMY_STEP, HOLD_ENEMIES_MAX]).toEqual([5, 1, 5]);
    expect(t).toContain('Після кампанії');
    expect(t).toContain(
      '«Нова гра+» після третьої перемоги: нова партія з трьома ветеранами й протоколами, щабель до НГ+3: загроза ×1,1 на щабель, з НГ+2 — ще +1 ворог у бою. ' +
        '«Тримати місто»: кампанія триває, кожні 5 діб +1 ворог (до +5), рахунок — «Протримались N діб».'
    );
  });
});

// ADR-0364 п. 17, EARS 14: речення «Як грати» про «Спорядити» (#1294) — дослівно трьома мовами (гейт висоти — german і acceptance)
describe('ADR-0364 п. 17: видача й модулі «Кузні» дослівно', () => {
  it('uk / en / de', () => {
    expect([HELP_UK['help.issue'], HELP_EN['help.issue'], HELP_DE['help.issue']]).toEqual([
      '<b>Видача</b>: зброя й предмети — перед вильотом чи кнопкою «Спорядити» в «Ростері», гарматний модуль — у картці перехоплювача; гель, граната й заряд витрачаються в бою.',
      '<b>Issuing</b>: weapons and items — before the sortie or with Equip in the Roster, the gun module — on the interceptor card; gel, grenades and charges are used up in battle.',
      '<b>Ausgabe</b>: Waffen und Gegenstände — vor dem Einsatz oder mit „Ausrüsten“ in der Truppliste, das Geschützmodul — auf der Karte des Abfangjägers; Gel, Granaten und Ladungen werden im Kampf verbraucht.',
    ]);
    expect([HELP_UK['help.mods'], HELP_EN['help.mods'], HELP_DE['help.mods']]).toEqual([
      '<b>Модулі</b> «Кузні» — приціл, магазин, ствол: один на зброю «Кузні», ставиться перед вильотом чи кнопкою «Спорядити».',
      '<b>Mods</b> from the Forge — scope, magazine, barrel: one per Forge weapon, fitted before the sortie or with Equip.',
      '<b>Module</b> aus der Schmiede — Zielfernrohr, Magazin, Lauf: eins pro Schmiede-Waffe, angebracht vor dem Einsatz oder mit „Ausrüsten“.',
    ]);
  });
});
