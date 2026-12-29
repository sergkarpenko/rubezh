// @vitest-environment jsdom
// П12.2 (ADR-0065): юніт-тести каркасу екранів і навігації (src/ui/screens.ts).
// Критерії П12.2: флоу екранів і діалогів через DOM, пункти з причинами
// вимкнення (продовжити без сейвів, налаштування — п12.3), переходи без
// rAF-анімацій (idle → 0 перерисовок, ADR-0029). Повний флоу із сейвами —
// у src/main.ui.test.ts (там живе панель збереження).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONTINUE_FAILED_TEXT,
  PRESET_TEXT,
  SCENARIO_BUSY_TEXT,
  SCENARIO_FAILED_TEXT,
  SCENARIO_SCENES,
  createScreens,
  scenarioShortText,
  type ScreensDeps,
} from './screens';
import { SCENARIOS } from '../core/scenarios';
import { setLang } from './i18n';
import LOGO_UK from '../../assets/logo.webp';
import LOGO_LATIN from '../../assets/logo-latin.webp';

// Т.218: складність у «Новій партії» — радіогрупа карток (обрана / вибрати)
function presetOf(): string | undefined {
  return document.querySelector<HTMLInputElement>('input[name="new-game-preset"]:checked')?.value;
}
function pickPreset(v: string): void {
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="new-game-preset"]')) r.checked = r.value === v;
}

// Скелетні секції — ті самі id, що й в index.html (контент генерує модуль).
const SKELETON =
  '<header id="topbar" class="hidden"></header>' +
  '<main id="layout" class="hidden"></main>' +
  '<section id="start-screen" class="hidden"></section>' +
  '<section id="new-game-dialog" class="hidden"></section>' +
  '<section id="scenario-dialog" class="hidden"></section>' +
  '<section id="game-menu" class="hidden"></section>' +
  '<section id="exit-confirm" class="hidden"></section>';

const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const btn = (id: string): HTMLButtonElement => $(id) as HTMLButtonElement;
const visible = (id: string): boolean => !$(id).classList.contains('hidden');

// Лічильник rAF-викликів: переходи екранів — лише перемикання класів (ADR-0029).
let rafCalls = 0;

function makeDeps(overrides: Partial<ScreensDeps> = {}): ScreensDeps {
  return {
    version: '0.3.0-тест',
    hasSaves: () => false,
    continueDisabledReason: () => 'Немає збережених партій',
    onNewGame: vi.fn(),
    onContinue: vi.fn(() => true),
    onScenario: vi.fn(() => true),
    onHelp: vi.fn(),
    onSettings: vi.fn(),
    onSave: vi.fn(),
    hasUnsavedChanges: () => false,
    onExitToStart: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  document.body.innerHTML = SKELETON;
  rafCalls = 0;
  vi.stubGlobal('requestAnimationFrame', () => {
    rafCalls++;
  });
});

describe('П12.2: екрани — стартовий і ігровий (ADR-0065)', () => {
  it('showStart: стартовий екран видимий, каркас гри прихований; showGame — навпаки', () => {
    const screens = createScreens(makeDeps());
    screens.showStart();
    expect(visible('start-screen')).toBe(true);
    expect(visible('topbar')).toBe(false);
    expect(visible('layout')).toBe(false);
    expect(screens.current()).toBe('стартовий');
    screens.showGame();
    expect(visible('start-screen')).toBe(false);
    expect(visible('topbar')).toBe(true);
    expect(visible('layout')).toBe(true);
    expect(screens.current()).toBe('гра');
  });

  it('переходи і діалоги — без rAF-анімацій (0 викликів, ADR-0029)', () => {
    const screens = createScreens(makeDeps({ hasSaves: () => true, hasUnsavedChanges: () => true }));
    screens.showStart();
    btn('btn-start-new').click();
    btn('btn-new-game-start').click();
    screens.showGame();
    screens.openMenu();
    btn('btn-menu-exit').click(); // бруд → підтвердження
    btn('btn-exit-yes').click();
    screens.showStart();
    expect(rafCalls).toBe(0);
  });

  it('стартовий екран: логотип, меню, версія; «Налаштування» відкривають вікно (п12.3)', () => {
    const deps = makeDeps();
    createScreens(deps).showStart();
    expect($('start-logo').textContent).toBe('РУБІЖ');
    // ADR-0064: термінологія одразу; п21.7 — підпис за словником сетингу (рішення власника)
    expect(document.querySelector('.start-tagline')!.textContent).toBe('Остання лінія оборони міста проти Розриву');
    expect(btn('btn-start-new').textContent).toBe('Нова партія');
    expect(btn('btn-start-continue').textContent).toBe('Продовжити');
    expect(btn('btn-start-help').textContent).toBe('Як грати');
    expect(document.querySelector('.start-version')!.textContent).toContain('Версія 0.3.0-тест'); // ADR-0054
    expect(btn('btn-start-settings').disabled).toBe(false); // п12.3: пункт активний
    btn('btn-start-settings').click();
    expect(deps.onSettings).toHaveBeenCalled(); // вікно — settings.ts (ADR-0065)
  });

  it('«Продовжити»: без сейвів — вимкнений з причиною; з сейвами — активний (EARS Фази 12)', () => {
    const screens = createScreens(makeDeps());
    screens.showStart();
    expect(btn('btn-start-continue').disabled).toBe(true);
    expect(btn('btn-start-continue').title).toBe('Немає збережених партій');
    // render() синхронізує стан: сейви з'явились → пункт доступний
    const live = createScreens(makeDeps({ hasSaves: () => true, continueDisabledReason: () => '' }));
    live.showStart();
    expect(btn('btn-start-continue').disabled).toBe(false);
    expect(btn('btn-start-continue').title).not.toContain('Немає');
  });
});

describe('П12.2: діалог «Нова партія» — сід і складність (ADR-0033/0065)', () => {
  it('відкриття з стартового екрана, дефолти сід 42 / «норма»; скасування — без дії', () => {
    const deps = makeDeps();
    createScreens(deps).showStart();
    btn('btn-start-new').click();
    expect(visible('new-game-dialog')).toBe(true);
    expect(($('new-game-seed') as HTMLInputElement).value).toBe('42');
    expect(presetOf()).toBe('норма');
    btn('btn-new-game-cancel').click();
    expect(visible('new-game-dialog')).toBe(false);
    expect(deps.onNewGame).not.toHaveBeenCalled();
  });

  it('підтвердження: сід і пресет передаються; нечисловий сід — 42 (валідація топбара)', () => {
    const deps = makeDeps();
    createScreens(deps).showStart();
    btn('btn-start-new').click();
    ($('new-game-seed') as HTMLInputElement).value = '7';
    pickPreset('легкий');
    btn('btn-new-game-start').click();
    expect(deps.onNewGame).toHaveBeenCalledWith(7, 'легкий');
    expect(visible('new-game-dialog')).toBe(false);
    btn('btn-start-new').click();
    ($('new-game-seed') as HTMLInputElement).value = 'не число';
    pickPreset('казус'); // невідомий — «норма»
    btn('btn-new-game-start').click();
    expect(deps.onNewGame).toHaveBeenLastCalledWith(42, 'норма');
  });

  it('Т.218: картки складності з описом пресета, сід — у «Додатково», «Випадковий» дає число 1–999999', () => {
    createScreens(makeDeps()).showStart();
    btn('btn-start-new').click();
    const cards = [...document.querySelectorAll<HTMLElement>('#new-game-preset .preset-card')];
    expect(cards.map((c) => c.querySelector('.preset-name')?.textContent)).toEqual(['Легкий', 'Норма', 'Складний']);
    // п47.4 (Т.460, ADR-0287 п. 2): «Легкий» і «Складний» — значки з числами з DIFFICULTY_MULTIPLIERS (множник 1 не показано),
    // слово — у title; опис власника дослівно — aria-label рядка значків; «Норма» — текстом
    const chips = (c: HTMLElement): string[] => [...c.querySelectorAll('.preset-chip')].map((x) => x.textContent ?? '');
    // порядок — як у переліку ADR-0287 п. 2
    expect(cards.map(chips)).toEqual([['×0,7', '×1,2', '×0,5', '×1,2'], [], ['×0,9', '×0,9', '×0,9']]);
    expect(cards.map((c) => [...c.querySelectorAll('.preset-chip')].map((x) => x.getAttribute('title')))).toEqual([
      ['зонди ×0,7', 'HP бійців ×1,2', 'ціни науки ×0,5', 'дотація, премії й найм ×1,2'],
      [],
      ['HP бійців ×0,9', 'дотація, премії й найм ×0,9', 'ціни науки ×0,9'],
    ]);
    expect(cards.map((c) => c.querySelectorAll('.preset-chip svg').length)).toEqual([4, 0, 3]);
    expect(
      cards.map((c) => c.querySelector('.preset-desc')?.getAttribute('aria-label') ?? c.querySelector('.preset-desc')?.textContent)
    ).toEqual([PRESET_TEXT['легкий'], 'Базові числа гри', PRESET_TEXT['складний']]);
    expect(PRESET_TEXT['легкий']).toBe('Зондів менше (×0,7), бійці міцніші (HP ×1,2), наука вдвічі дешевша, дотація, премії й найм ×1,2');
    expect(PRESET_TEXT['складний']).toBe('Бійці слабші (HP ×0,9), дотація, премії, найм і ціни науки ×0,9');
    expect(PRESET_TEXT['норма']).toBe('Базові числа гри');
    expect($('new-game-seed').closest('details')?.querySelector('summary')?.textContent).toBe('Додатково');
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      btn('btn-new-game-random').click();
    } finally {
      rnd.mockRestore();
    }
    expect(($('new-game-seed') as HTMLInputElement).value).toBe('500000');
  });

  it('після старту партії діалоги приховані (глибина навігації — один діалог, ADR-0065)', () => {
    const deps = makeDeps();
    const screens = createScreens(deps);
    screens.showStart();
    btn('btn-start-new').click();
    btn('btn-new-game-start').click();
    screens.showGame();
    expect(visible('new-game-dialog')).toBe(false);
    expect(visible('exit-confirm')).toBe(false);
    expect(visible('game-menu')).toBe(false);
  });
});

describe('П12.2: «Продовжити» і вікно «Меню» гри (ADR-0026/0065)', () => {
  it('продовжити: завантаження вдалось → ігровий екран; невдалось — залишаємось на стартовому', () => {
    const deps = makeDeps({ hasSaves: () => true, continueDisabledReason: () => '', onContinue: vi.fn(() => true) });
    const screens = createScreens(deps);
    screens.showStart();
    btn('btn-start-continue').click();
    expect(deps.onContinue).toHaveBeenCalled();
    expect(screens.current()).toBe('гра');
    const fail = makeDeps({ hasSaves: () => true, continueDisabledReason: () => '', onContinue: vi.fn(() => false) });
    const s2 = createScreens(fail);
    s2.showStart();
    btn('btn-start-continue').click();
    expect(s2.current()).toBe('стартовий');
  });

  it('вимкнений «Продовжити» — клік no-op (навіть якщо стан розійшовся з render)', () => {
    const deps = makeDeps(); // hasSaves: false
    createScreens(deps).showStart();
    btn('btn-start-continue').click(); // прихований клік по disabled — обробник страхує
    expect(deps.onContinue).not.toHaveBeenCalled();
  });

  it('меню: відкриття/закриття, «Як грати» закриває меню, «Налаштування» — теж (п12.3)', () => {
    const deps = makeDeps();
    const screens = createScreens(deps);
    screens.showGame();
    screens.openMenu();
    expect(visible('game-menu')).toBe(true);
    btn('btn-menu-help').click();
    expect(deps.onHelp).toHaveBeenCalled();
    expect(visible('game-menu')).toBe(false);
    screens.openMenu();
    expect(btn('btn-menu-settings').disabled).toBe(false); // п12.3: пункт активний
    btn('btn-menu-settings').click();
    expect(deps.onSettings).toHaveBeenCalled(); // вікно — settings.ts (ADR-0065)
    expect(visible('game-menu')).toBe(false); // один діалог одночасно (ADR-0065)
    screens.openMenu();
    btn('btn-menu-close').click();
    expect(visible('game-menu')).toBe(false);
    screens.openMenu();
    screens.closeMenu();
    expect(visible('game-menu')).toBe(false);
  });

  it('Т.128 (ADR-0117): «Збереження» — перший пункт меню, перед «Налаштуваннями»; клік закриває меню і відкриває вікно (onSave)', () => {
    const deps = makeDeps();
    const screens = createScreens(deps);
    screens.showGame();
    screens.openMenu();
    const items = [...$('game-menu').querySelectorAll('button')].map((b) => b.id);
    // п39.3 (ADR-0276 п. 3): «Журнал» — під «Як грати»
    expect(items).toEqual(['btn-menu-save', 'btn-menu-settings', 'btn-menu-help', 'btn-menu-exit', 'btn-menu-close']);
    expect(btn('btn-menu-save').textContent).toBe('Збереження');
    expect(btn('btn-menu-save').dataset.icon).toBe('save'); // іконку ставить decorateIcons (main.ts)
    // п64.3 (Т.626): значок у кожної кнопки «Меню», не лише в «Збереження» (прохання власника)
    expect(items.slice(0, 4).map((id) => btn(id).dataset.icon)).toEqual(['save', 'gear', 'help', 'exit']);
    // п71.2 (ADR-0335 п. 1): «Закрити» — хрестик, слово — в aria-label і title
    const close = btn('btn-menu-close');
    expect([close.dataset.glyph, close.textContent, close.getAttribute('aria-label'), close.title]).toEqual([
      'close',
      '',
      'Закрити',
      'Закрити',
    ]);
    btn('btn-menu-save').click();
    expect(deps.onSave).toHaveBeenCalledTimes(1);
    expect(visible('game-menu')).toBe(false); // один діалог одночасно (ADR-0065)
  });

  it('вихід без незбережених дій — миттєвий; «на стартовий екран» без зайвих діалогів', () => {
    const deps = makeDeps({ hasUnsavedChanges: () => false });
    const screens = createScreens(deps);
    screens.showGame();
    screens.openMenu();
    btn('btn-menu-exit').click();
    expect(deps.onExitToStart).toHaveBeenCalled();
    expect(visible('exit-confirm')).toBe(false);
    expect(visible('game-menu')).toBe(false);
  });

  it('вихід з незбереженими діями — підтвердження; «Скасувати» лишає в грі, «Вийти» — onExitToStart', () => {
    const deps = makeDeps({ hasUnsavedChanges: () => true });
    const screens = createScreens(deps);
    screens.showGame();
    screens.openMenu();
    btn('btn-menu-exit').click();
    expect(deps.onExitToStart).not.toHaveBeenCalled();
    expect(visible('exit-confirm')).toBe(true);
    btn('btn-exit-no').click();
    expect(visible('exit-confirm')).toBe(false);
    expect(screens.current()).toBe('гра');
    btn('btn-menu-exit').click();
    btn('btn-exit-yes').click();
    expect(deps.onExitToStart).toHaveBeenCalled();
    expect(visible('exit-confirm')).toBe(false);
    expect(visible('game-menu')).toBe(false);
  });
});

// П13.4 (ADR-0068/0071): лого стартового екрана — ассет (WebP) з текстовим фолбеком.
// Фолбек — єдине місце правди для тестів: у headless jsdom ассет не
// завантажується, тож DOM-тести стартового екрана від ассета не залежать
// (критерій 1). Image стабиться фейком (детермінізм: onload/onerror — лише
// явні виклики в тесті, ADR-0003-дух без випадкових подій).
class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  src = '';
}

describe('П13.4: лого стартового екрана — ассет з текстовим фолбеком (ADR-0068/0071)', () => {
  let probes: FakeImage[];

  beforeEach(() => {
    probes = [];
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        src = '';
        constructor() {
          probes.push(this as unknown as FakeImage);
        }
      }
    );
  });

  afterEach(() => {
    // Т.150: знімає й стаб rAF верхнього beforeEach — безпечно, бо той ставить його знову перед кожним тестом файла
    vi.unstubAllGlobals();
  });

  it('критерій 1 — headless без ассета: текстовий фолбек «РУБІЖ», без img', () => {
    createScreens(makeDeps()).showStart();
    expect(probes).toHaveLength(1); // запит іде, але onload не спрацював
    const h1 = $('start-logo');
    expect(h1.textContent).toBe('РУБІЖ'); // фолбек — місце правди
    expect(h1.querySelector('img')).toBeNull();
    expect(h1.classList.contains('logo-loaded')).toBe(false);
  });

  it('успіх: <img> у #start-logo з alt «РУБІЖ», клас logo-loaded, текст лишається у DOM', () => {
    createScreens(makeDeps()).showStart();
    probes[0].onload!();
    const h1 = $('start-logo');
    const img = h1.querySelector('img');
    expect(img).not.toBeNull();
    expect(img!.id).toBe('start-logo-img');
    expect(img!.alt).toBe('РУБІЖ');
    expect(img!.getAttribute('src')).toContain('logo');
    expect(h1.classList.contains('logo-loaded')).toBe(true); // CSS ховає текст
    expect(h1.textContent).toBe('РУБІЖ'); // фолбек — джерело для тверджень
  });

  it('ліниво і один раз: повторні showStart не дублюють запит і <img>', () => {
    const screens = createScreens(makeDeps());
    screens.showStart();
    screens.showGame();
    screens.showStart(); // вихід у меню → назад на стартовий
    expect(probes).toHaveLength(1);
    probes[0].onload!();
    screens.showStart();
    expect($('start-logo').querySelectorAll('img')).toHaveLength(1);
  });

  it('недоступний ассет (провал завантаження): фолбек лишається, без img і класу', () => {
    createScreens(makeDeps()).showStart();
    // провал: жоден колбек не спрацював (onerror модуль не підписує — фолбек
    // і нічого не робити — еквівалентні за DOM-станом)
    const h1 = $('start-logo');
    expect(h1.textContent).toBe('РУБІЖ');
    expect(h1.querySelector('img')).toBeNull();
    expect(h1.classList.contains('logo-loaded')).toBe(false);
  });

  it('Т.576: напис за мовою — RUBIZH (logo-latin) англійською й німецькою, РУБІЖ (logo) українською, через пробу', () => {
    setLang('en');
    try {
      const screens = createScreens(makeDeps());
      screens.showStart();
      expect(probes[0].src).toBe(LOGO_LATIN);
      probes[0].onload!();
      const img = (): HTMLImageElement => $('start-logo').querySelector('img')!;
      expect(img().getAttribute('src')).toBe(LOGO_LATIN);
      expect(img().alt).toBe('RUBIZH');
      setLang('de'); // той самий файл — без нової проби
      screens.relang();
      expect(probes).toHaveLength(1);
      expect(img().alt).toBe('RUBIZH');
      setLang('uk');
      screens.relang();
      expect(probes).toHaveLength(2);
      expect(img().getAttribute('src')).toBe(LOGO_LATIN); // до onload проби — старий файл
      expect(img().alt).toBe('РУБІЖ');
      probes[1].onload!();
      expect(img().getAttribute('src')).toBe(LOGO_UK);
      expect($('start-logo').querySelectorAll('img')).toHaveLength(1);
    } finally {
      setLang('uk');
    }
  });

  it('Т.576: мову змінено до onload першої проби — стара проба нічого не вставляє, нова вставляє свій файл', () => {
    const screens = createScreens(makeDeps());
    screens.showStart(); // uk
    setLang('en');
    try {
      screens.relang(); // <img> ще немає — нова проба
      expect(probes).toHaveLength(2);
      probes[0].onload!(); // догнала проба «РУБІЖ»
      expect($('start-logo').querySelector('img')).toBeNull();
      probes[1].onload!();
      expect($('start-logo').querySelector('img')!.getAttribute('src')).toBe(LOGO_LATIN);
    } finally {
      setLang('uk');
    }
  });

  it('Т.576: провал файла іншої мови — <img> прибрано, текстовий фолбек знову видно', () => {
    const screens = createScreens(makeDeps());
    screens.showStart();
    probes[0].onload!();
    setLang('en');
    try {
      screens.relang();
      probes[1].onerror!();
      expect($('start-logo').querySelector('img')).toBeNull();
      expect($('start-logo').classList.contains('logo-loaded')).toBe(false);
      expect($('start-logo').textContent).toBe('RUBIZH');
    } finally {
      setLang('uk');
    }
  });

  it('ліниво до показу: createScreens без showStart не завантажує ассет', () => {
    const screens = createScreens(makeDeps());
    screens.showGame();
    expect(probes).toHaveLength(0); // запит лише при першому showStart
  });
});

// Т.58 (кандидат 54; рішення власника 17.11.2026): пояснення невдалого «Продовжити» і вихід для екрана перемоги
describe('Т.58: пояснення невдалого «Продовжити», requestExit', () => {
  const TEXT = 'Не вдалося завантажити збереження. Почніть нову гру.';

  it('Т.58: невдале «Продовжити» показує рядок-пояснення (Т.93 — банер угорі); showStart його прибирає; вдале — рядка немає', () => {
    expect(CONTINUE_FAILED_TEXT).toBe(TEXT);
    let ok = false;
    const screens = createScreens(makeDeps({ hasSaves: () => true, continueDisabledReason: () => '', onContinue: () => ok }));
    screens.showStart();
    expect(visible('start-note')).toBe(false);
    expect($('start-note').textContent).toBe('');
    expect($('start-note').parentElement?.classList.contains('start-box')).toBe(true); // Т.93: банер поза стеком меню
    expect($('start-note').getAttribute('role')).toBe('status');
    btn('btn-start-continue').click();
    expect(screens.current()).toBe('стартовий');
    expect(visible('start-note')).toBe(true);
    expect($('start-note').textContent).toBe(TEXT);
    screens.showStart(); // наступний показ стартового екрана
    expect(visible('start-note')).toBe(false);
    expect($('start-note').textContent).toBe('');
    ok = true;
    btn('btn-start-continue').click();
    expect(screens.current()).toBe('гра');
    expect(visible('start-note')).toBe(false);
  });

  it('Т.58: requestExit — з незбереженими діями підтвердження, без них вихід одразу; меню закривається', () => {
    let dirty = true;
    const deps = makeDeps({ hasUnsavedChanges: () => dirty });
    const screens = createScreens(deps);
    screens.showGame();
    screens.openMenu();
    screens.requestExit();
    expect(visible('game-menu')).toBe(false);
    expect(visible('exit-confirm')).toBe(true);
    expect(deps.onExitToStart).not.toHaveBeenCalled();
    btn('btn-exit-no').click();
    dirty = false;
    screens.requestExit();
    expect(visible('exit-confirm')).toBe(false);
    expect(deps.onExitToStart).toHaveBeenCalledTimes(1);
  });
});

describe('Т.218: «Сценарії для перевірки» — посилання в рядку версії і вікно віх', () => {
  it('посилання відкриває вікно з одинадцятьма віхами (п30.7 — «Після «Серця»», Т.623 — десять, Т.804 — «Заслін»), фокус — на першій; «Скасувати» закриває без дії', () => {
    const deps = makeDeps();
    createScreens(deps).showStart();
    expect(document.querySelector('.start-version #btn-start-scenarios')?.textContent).toBe('Сценарії');
    btn('btn-start-scenarios').click();
    expect(visible('scenario-dialog')).toBe(true);
    const items = [...document.querySelectorAll<HTMLButtonElement>('#scenario-dialog .scenario-item')];
    expect(items.map((b) => b.dataset.scenario)).toEqual([
      'kinds',
      'shard',
      'arsenal',
      'assault',
      'gate',
      'edge',
      'ace',
      'heart',
      'source',
      'avatar',
      'cordon', // останньою, як на макеті картки п84.1 (вибір 3)
    ]);
    expect(items[4].querySelector('.scenario-title')?.textContent).toBe('Перед Брамою');
    expect(document.activeElement).toBe(items[0]);
    btn('btn-scenario-cancel').click();
    expect(visible('scenario-dialog')).toBe(false);
    expect(document.activeElement).toBe(btn('btn-start-scenarios'));
    expect(deps.onScenario).not.toHaveBeenCalled();
  });

  it('п48.4: мініатюра сцени віхи над назвою, опис — перша частина; повний — у підказці й aria-label', () => {
    createScreens(makeDeps()).showStart();
    btn('btn-start-scenarios').click();
    const items = [...document.querySelectorAll<HTMLButtonElement>('#scenario-dialog .scenario-item')];
    for (const b of items) {
      const s = SCENARIOS.find((x) => x.id === b.dataset.scenario)!;
      const img = b.querySelector<HTMLImageElement>('img.scenario-scene');
      expect(img, s.id).not.toBeNull();
      expect(img!.getAttribute('src'), s.id).toContain(SCENARIO_SCENES[s.id]);
      expect(img!.getAttribute('alt')).toBe('');
      expect(b.firstElementChild).toBe(img);
      expect(b.title).toBe(s.desc);
      expect(b.getAttribute('aria-label')).toBe(s.title + '. ' + s.desc);
      const short = b.querySelector('.scenario-desc')!.textContent!;
      expect(short).toBe(scenarioShortText(s));
      expect(short).not.toMatch(/доба\)|[;,:]$/);
      if (s.id !== 'kinds' && s.id !== 'edge') expect(s.desc.startsWith(short)).toBe(true); // таблиця ADR-0289 — свої тексти
    }
    const shortOf = (id: string): string => items.find((b) => b.dataset.scenario === id)!.querySelector('.scenario-desc')!.textContent!;
    expect(shortOf('gate')).toBe('«Ключ брами» завершено');
    // п49.2 (ADR-0289, #867): дослівно з рішення власника — не обриваються на півфразі
    expect(shortOf('kinds')).toBe('Зонд приземлився: у місії три різні типи, серед них голем і око');
    expect(shortOf('edge')).toBe('Пресет «складний». Загроза 90+: третій штурм бази — з першим рухом часу');
  });

  it('вибір віхи — onScenario з id і перехід у гру; невдача — банер на стартовому екрані', () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16));
      const deps = makeDeps();
      createScreens(deps).showStart();
      btn('btn-start-scenarios').click();
      const gate = document.querySelector<HTMLButtonElement>('[data-scenario="gate"]')!;
      const desc = gate.querySelector('.scenario-desc')!.textContent;
      gate.click();
      // п46.5 (ADR-0286): до кадру — напис «Бот веде партію…», кнопки вікна вимкнено, бот ще не почав
      expect(gate.querySelector('.scenario-desc')!.textContent).toBe(SCENARIO_BUSY_TEXT);
      expect(gate.getAttribute('aria-label')).toBe('Перед Брамою. ' + SCENARIO_BUSY_TEXT); // п48.4: і для скрінрідера
      expect(gate.classList.contains('busy')).toBe(true);
      expect([...document.querySelectorAll<HTMLButtonElement>('#scenario-dialog button')].every((b) => b.disabled)).toBe(true);
      expect(deps.onScenario).not.toHaveBeenCalled();
      expect(visible('scenario-dialog')).toBe(true);
      btn('btn-scenario-cancel').click(); // вимкнена «Скасувати» (і Esc через неї) збірку не перериває
      gate.click(); // повторне натискання — ні
      vi.runAllTimers();
      expect(deps.onScenario).toHaveBeenCalledTimes(1);
      expect(deps.onScenario).toHaveBeenCalledWith('gate');
      expect(visible('scenario-dialog')).toBe(false);
      expect(visible('layout')).toBe(true);
      expect(gate.querySelector('.scenario-desc')!.textContent).toBe(desc);
      const bad = makeDeps({ onScenario: vi.fn(() => false) });
      document.body.innerHTML = SKELETON;
      createScreens(bad).showStart();
      btn('btn-start-scenarios').click();
      const edge = document.querySelector<HTMLButtonElement>('[data-scenario="edge"]')!;
      const edgeDesc = edge.querySelector('.scenario-desc')!.textContent;
      edge.click();
      vi.runAllTimers();
      expect(visible('start-screen')).toBe(true);
      expect($('start-note').textContent).toBe(SCENARIO_FAILED_TEXT);
      // невдача повертає опис пункту й кнопки — вікно можна відкрити знову
      expect(edge.querySelector('.scenario-desc')!.textContent).toBe(edgeDesc);
      expect(edge.getAttribute('aria-label')).toContain(' — '); // п48.4: повна мітка повернулась
      expect(edge.classList.contains('busy')).toBe(false);
      expect(edge.disabled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
