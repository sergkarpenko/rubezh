// П12.2 (ADR-0065): каркас екранів і навігації — стартовий екран, діалог
// нової партії, вікно «Меню» гри, підтвердження виходу. Модуль шару
// відображення (ADR-0037): не знає про ядро партії — дії подає через deps
// (старт нової партії, продовжити зі слота, «Як грати», вихід). Стан екранів
// ('стартовий' | 'гра') живе тут; ігровий екран — чинний каркас ADR-0027,
// який модуль лише показує/ховає класами. Переходи — миттєві перемикання
// класів, без rAF-анімацій (idle → 0 перерисовок, ADR-0029). id нових
// елементів — з префіксами start-/new-game-/menu-/exit- без колізій з
// контрактами DOM-тестів (урок П11.6). Ядро src/core не змінюється (ADR-0002).

import { DIFFICULTY_MULTIPLIERS, type DifficultyPreset } from '../core/campaign';
import { iconSvgHtml, type IconName } from './icons';
import { SCENARIOS, type ScenarioId } from '../core/scenarios';
import { el } from './dom';
import { esc } from './enemy-menu';
import { storySceneUrl } from './story-card';
import { INCIDENT_SCENE, isMissionScene, missionSceneUrl } from './mission-scene';
import { LANGS, lang, t, type Key, type Lang } from './i18n';
import { retext } from './relang';
import { flagSvg } from './flags';
import { START_UK } from './i18n/uk/start';
import logoUrl from '../../assets/logo.webp';
import logoLatinUrl from '../../assets/logo-latin.webp';
import startBgUrl from '../../assets/start-bg.webp';

// Стан шару відображення (ADR-0065): до вибору гравця партії немає —
// показується стартовий екран; після старту/продовження — ігровий екран.
export type ScreenName = 'стартовий' | 'гра';

// П12.3 (ADR-0065): вікно «Налаштування» — окремий модуль src/ui/settings.ts;
// екрани лише відкривають його (deps.onSettings) зі стартового екрана і з меню.

export interface ScreensDeps {
  version: string; // версія гри (ADR-0054; у застосунку — __APP_VERSION__, патерн help.ts)
  hasSaves(): boolean; // «Продовжити» доступне: сховище живе і є хоч один слот (ADR-0026)
  continueDisabledReason(): string; // '' — доступно; інакше причина для тултіпа
  onNewGame(seed: number, preset: DifficultyPreset): void; // старт нової партії (ADR-0033)
  onContinue(): boolean; // завантажити останній активний слот; true — перехід у гру
  onScenario(id: ScenarioId): boolean; // Т.218: партія сценарію для перевірки; true — перехід у гру
  onHelp(): void; // «Як грати» — help.ts без змін (П9.1)
  onSettings(): void; // «Налаштування» — вікно settings.ts (П12.3, ADR-0065)
  onSave(): void; // Т.128 (ADR-0117): «Збереження» — вікно зі слотами (було вкладкою «Система»)
  hasUnsavedChanges(): boolean; // зміни після останнього збереження (ADR-0026: сейв лише вручну)
  onExitToStart(): void; // вихід на стартовий екран (після підтвердження, якщо потрібно)
  // п55.7 (ADR-0301 п. 2), п56.2 (ADR-0303 п. 5): посилання з назвами інших мов у рядку версії; без залежності посилань немає
  onLang?(next: Lang): void;
}

export interface Screens {
  showStart(): void; // стартовий екран (логотип, меню, версія)
  showGame(): void; // ігровий екран — каркас ADR-0027 без змін
  current(): ScreenName;
  openMenu(): void; // вікно «Меню» у грі (кнопка «Меню» у топбарі)
  closeMenu(): void;
  requestExit(): void; // Т.58: вихід на стартовий екран з підтвердженням, якщо є незбережені дії (меню і екран перемоги)
  render(): void; // синхронізувати стани пунктів (наприклад, «Продовжити»)
  relang(): void; // п55.7: тексти екранів мовою інтерфейсу (обробники й стан лишаються)
}

// Контент стартового екрана (конкатенація рядків — стиль шару відображення,
// патерн help.ts). П13.4 (ADR-0068/0071): текстовий логотип — фолбек; ассет
// завантажується ліниво (loadLogo нижче) і вбудовується у той самий
// #start-logo — навігація не змінюється. Фолбек — єдине місце правди для
// тестів: у headless/офлайн/без файла onload не спрацює — текст лишається.
// Термінологія Розриву — одразу за мапою перейменувань ADR-0064 (щоб П12.6
// не перероблював стартовий екран).
// П14.7 (ADR-0072): вільна повноекранна компоновка — панель-коробку
// прибрано; .start-box лишається лише координатною сіткою CSS (лого+tagline
// у центрі — темний просвіт кільця кадру Б1, меню lower-center, версія
// внизу). Діалоги лишаються панелями .panel.screen-dialog з 9-slice (П14.6)
// і тут не зачіпаються.
function startScreenHtml(version: string, langLinks: boolean): string {
  return (
    '<div class="start-box">' +
    // Т.93 (рішення власника 21.11.2026): пояснення невдалого «Продовжити» — банер угорі екрана,
    // поза стеком меню: над кнопками воно накривало підпис під логотипом (кандидат 63 (а))
    '<p class="start-note hidden" id="start-note" role="status"></p>' +
    '<div class="start-hero">' +
    `<h1 class="start-logo" id="start-logo"><span class="start-logo-text">${t('start.logo')}</span></h1>` +
    // п21.7 (рішення власника «…міста проти Розриву»): слова словника сетингу, дія — в одному місті
    `<p class="start-tagline">${t('start.tagline')}</p>` +
    '</div>' +
    '<div class="start-menu">' +
    `<button id="btn-start-new">${t('start.new')}</button>` +
    `<button id="btn-start-continue">${t('start.continue')}</button>` +
    `<button id="btn-start-settings" title="${t('start.settingsTitle')}">${t('start.settings')}</button>` +
    `<button id="btn-start-help">${t('start.help')}</button>` +
    '</div>' +
    '<p class="start-version">' +
    t('start.version', { version }) +
    // Т.218 (рішення власника «7 віх, кнопка на старті»): сценарії для перевірки — посилання в рядку
    // версії, щоб не міняти висоту меню стартового екрана (гейти низьких вікон Т.94, Т.96)
    ` · <button id="btn-start-scenarios" class="start-link" title="${t('start.scenariosTitle')}">${t('start.scenarios')}</button>` +
    // п55.7 (Т.532, ADR-0301 п. 2): мови — після «Сценаріїв»; Т.575 (ADR-0309 п. 3, макет t575/start-flags.jpg): не
    // посиланнями, схожими на «Сценарії», а прапорцями всіх трьох мов, поточна — підсвічена (aria-pressed ставить
    // markLang: `retext` стану не переносить). Назва мови її мовою — у title і aria-label кнопки; група прапорців
    // (`.start-langs`) не розривається переносом рядка
    (langLinks
      ? ` <span class="start-langs" role="group" aria-label="${t('lang.title')}">` +
        LANGS.map(
          (l) =>
            `<button id="btn-start-lang-${l}" class="start-flag" lang="${l}" title="${t(`lang.${l}`)}" aria-label="${t(`lang.${l}`)}">${flagSvg(l)}</button>`
        ).join('') +
        '</span>'
      : '') +
    '</p>' +
    '</div>'
  );
}

/** Т.575: прапорець поточної мови — натиснутий (підсвічений CSS), решта — ні. */
function markLang(): void {
  for (const l of LANGS) document.getElementById(`btn-start-lang-${l}`)?.setAttribute('aria-pressed', String(l === lang()));
}

// Діалог нової партії (ADR-0033): сід + пресет складності — інпути
// мігрували з топбара (ADR-0065); дефолти ті самі, що були в топбарі.
function newGameDialogHtml(): string {
  // Т.218 (відгук власника 27.11.2026: «сід та дропдаун, не зручно, не зрозуміло»; рішення —
  // картки складності): радіогрупа карток з описом, що змінює пресет (числа — DIFFICULTY_MULTIPLIERS);
  // сід — у «Додатково» з кнопкою «Випадковий». Т.221 (ADR-0177): вигляд — у стилі старту (src/styles/dialogs.css).
  const card = (value: DifficultyPreset, name: string, desc: string): string =>
    '<label class="preset-card">' +
    `<input type="radio" name="new-game-preset" value="${value}"${value === 'норма' ? ' checked' : ''} />` +
    `<span class="preset-name">${name}</span>${presetDescHtml(value, desc)}</label>`;
  return (
    '<div class="panel screen-dialog">' +
    `<h2>${t('newGame.title')}</h2>` +
    `<div class="preset-cards" id="new-game-preset" role="radiogroup" aria-label="${t('newGame.difficulty')}">` +
    card('легкий', t('newGame.easy'), t('newGame.easyDesc')) +
    card('норма', t('newGame.normal'), t('newGame.normalDesc')) +
    card('складний', t('newGame.hard'), t('newGame.hardDesc')) +
    '</div>' +
    `<details class="dialog-more" id="new-game-more"><summary>${t('newGame.more')}</summary>` +
    `<label class="dialog-field">${t('newGame.seed')} <input id="new-game-seed" type="number" value="42" /></label>` +
    `<button id="btn-new-game-random" type="button" title="${t('newGame.randomTitle')}">${t('newGame.random')}</button>` +
    '</details>' +
    '<div class="dialog-actions">' +
    `<button id="btn-new-game-start">${t('newGame.start')}</button>` +
    `<button id="btn-new-game-cancel">${t('common.cancel')}</button>` +
    '</div>' +
    '</div>'
  );
}

// п47.4 (Т.460, ADR-0287 п. 2): описи «Легкий» і «Складний» — значки з числами (множники пресету з ядра,
// DIFFICULTY_MULTIPLIERS; множник 1 — не показується), «Норма» — текстом як є. Слово кожного значка — у title
// і aria-label; опис власника дослівно (PRESET_TEXT) — aria-label рядка значків для екранного диктора.
// Множник не переноситься (Т.221, 209 (ж)): кожен значок — white-space: nowrap (index.html).
// Порядок значків — як у переліку власника (ADR-0287 п. 2): «Легкий» — зонди, HP, наука, дотація; «Складний» — HP, дотація, наука.
type ChipKey = keyof (typeof DIFFICULTY_MULTIPLIERS)['норма'];
const PRESET_CHIPS: Readonly<Record<ChipKey, readonly [icon: IconName, word: Key]>> = {
  probeSpawnMultiplier: ['probe', 'newGame.chipProbes'],
  hpBonusMultiplier: ['aid', 'newGame.chipHp'],
  scienceMultiplier: ['research', 'newGame.chipScience'],
  economyMultiplier: ['finance', 'newGame.chipEconomy'],
};
const CHIP_ORDER: Readonly<Record<DifficultyPreset, readonly ChipKey[]>> = {
  легкий: ['probeSpawnMultiplier', 'hpBonusMultiplier', 'scienceMultiplier', 'economyMultiplier'],
  норма: [],
  складний: ['probeSpawnMultiplier', 'hpBonusMultiplier', 'economyMultiplier', 'scienceMultiplier'],
};
const multiplierText = (m: number): string => '×' + String(m).replace('.', t('newGame.decimal'));
function presetDescHtml(preset: DifficultyPreset, desc: string): string {
  const m = DIFFICULTY_MULTIPLIERS[preset];
  const chips = CHIP_ORDER[preset].filter((k) => m[k] !== 1);
  if (chips.length === 0) return `<span class="preset-desc">${desc}</span>`;
  const chip = (k: ChipKey): string => {
    const [icon, word] = PRESET_CHIPS[k];
    return `<span class="preset-chip" title="${t(word)} ${multiplierText(m[k])}">${iconSvgHtml(icon, 'preset-chip-icon')}${multiplierText(m[k])}</span>`;
  };
  return `<span class="preset-desc preset-chips" role="img" aria-label="${desc}">${chips.map(chip).join('')}</span>`;
}

// Т.218: описи карток складності (тексти власника дослівно).
// п34.2 (Т.351, ADR-0267 Т7; 209 (г)): «Складний» — і ціни науки ×0,9 (scienceMultiplier).
// п55.2 (Т.527): текст — у словнику; тут — українські рядки для тестів і README
export const PRESET_TEXT: Readonly<Record<DifficultyPreset, string>> = {
  легкий: START_UK['newGame.easyDesc'],
  норма: START_UK['newGame.normalDesc'],
  складний: START_UK['newGame.hardDesc'],
};

// п48.4 (Т.468, ADR-0288 п. B; макет п48.1 `t465/`): мініатюра наявної сцени віхи (assets/scenes/, ядро не змінюється)
export const SCENARIO_SCENES: Record<ScenarioId, string> = {
  kinds: 'first-probe',
  shard: 'inc-shard', // Т.623: сцени місій (assets/missions/) — коли сцени сюжетної картки немає
  cordon: INCIDENT_SCENE['заслін'],
  arsenal: 'rift-anatomy',
  assault: 'siege-assault',
  gate: 'gate-key',
  edge: 'finale-lost',
  ace: 'probe-scout',
  heart: 'heart-open',
  source: 'sortie-3',
  avatar: 'victory-3',
};

// Т.623: мініатюра — сцена сюжетної картки, інакше сцена місії (`inc-shard`, `probe-scout`)
function scenarioSceneUrl(id: ScenarioId): string | null {
  const scene = SCENARIO_SCENES[id];
  return storySceneUrl(scene) ?? (isMissionScene(scene) ? missionSceneUrl(scene) : null);
}

/** п49.2: стислий опис віхи (п48.4 — перша частина опису до « — », без доби в дужках; таблиця ADR-0289 — свої тексти).
 * п49.2 (ADR-0289, #867): стислі описи віх «Нові типи ворогів» і «На межі поразки» — дослівно з рішення власника.
 * п55.5б (Т.543): назва, опис і стислий опис віхи — словником `guide` (`scenario.<віха>.*`) мовою інтерфейсу. */
export function scenarioShortText(s: { id: ScenarioId }): string {
  return t(`scenario.${s.id}.short`);
}

// Т.218: вікно «Сценарії для перевірки» — віхи `SCENARIOS` (src/core/scenarios.ts; з Т.804 — одинадцять).
export function scenarioDialogHtml(): string {
  return (
    '<div class="panel screen-dialog">' +
    `<h2>${t('scenarios.title')}</h2>` +
    `<p class="dialog-hint">${t('scenarios.hint')}</p>` +
    '<div class="scenario-list">' +
    SCENARIOS.map((s) => {
      const url = scenarioSceneUrl(s.id);
      const img = url === null ? '' : `<img class="scenario-scene" src="${esc(url)}" alt="" loading="lazy" decoding="async">`;
      const title = t(`scenario.${s.id}.title`);
      const desc = t(`scenario.${s.id}.desc`);
      return (
        `<button class="scenario-item" data-scenario="${s.id}" title="${esc(desc)}" aria-label="${esc(title + '. ' + desc)}">` +
        img +
        `<span class="scenario-title">${title}</span>` +
        `<span class="scenario-desc">${esc(scenarioShortText(s))}</span></button>`
      );
    }).join('') +
    '</div>' +
    `<div class="dialog-actions"><button id="btn-scenario-cancel">${t('common.cancel')}</button></div>` +
    '</div>'
  );
}

// Вікно «Меню» у грі (ADR-0065): Т.128 — «Збереження» (ADR-0117), налаштування (п12.3), «Як грати», вихід;
// п39.3 (ADR-0276 п. 3) — «Журнал» під «Як грати»; Т.575 (ADR-0309 п. 1): пункту немає — журнал окремою кнопкою в шапці.
// п71.2 (ADR-0335 п. 1): чотири плитки з великими значками; «Закрити» — хрестик у куті (слово — aria-label і title)
function gameMenuHtml(): string {
  return (
    '<div class="panel screen-dialog">' +
    `<h2>${t('menu.title')}</h2>` +
    '<div class="start-menu menu-tiles">' +
    `<button id="btn-menu-save" data-icon="save" title="${t('menu.saveTitle')}">${t('menu.save')}</button>` +
    `<button id="btn-menu-settings" data-icon="gear" title="${t('start.settingsTitle')}">${t('start.settings')}</button>` +
    `<button id="btn-menu-help" data-icon="help">${t('start.help')}</button>` +
    `<button id="btn-menu-exit" data-icon="exit">${t('menu.exit')}</button>` +
    '</div>' +
    `<button id="btn-menu-close" class="glyph" data-glyph="close" aria-label="${t('common.close')}" title="${t('common.close')}"></button>` +
    '</div>'
  );
}

// Підтвердження виходу з незбереженими діями (ADR-0026: сейв лише вручну —
// вихід не зберігає автоматично).
function exitConfirmHtml(): string {
  return (
    '<div class="panel screen-dialog">' +
    `<h2>${t('exit.title')}</h2>` +
    `<p>${t('exit.text')}</p>` +
    '<div class="dialog-actions">' +
    `<button id="btn-exit-yes">${t('exit.yes')}</button>` +
    `<button id="btn-exit-no">${t('common.cancel')}</button>` +
    '</div>' +
    '</div>'
  );
}

// Т.58 (рішення власника 17.11.2026): текст на стартовому екрані після невдалого «Продовжити»;
// п55.2 (Т.527): на екрані — t('start.continueFailed'), сталі — українські рядки словника для тестів і README
export const CONTINUE_FAILED_TEXT = START_UK['start.continueFailed'];
// п46.5 (ADR-0286): напис натиснутого пункту «Сценаріїв», поки бот збирає партію
export const SCENARIO_BUSY_TEXT = START_UK['start.scenarioBusy'];
export const SCENARIO_FAILED_TEXT = START_UK['start.scenarioFailed'];

export function createScreens(deps: ScreensDeps): Screens {
  // Скелетні секції — у index.html (мінімальні зміни розмітки, патерн
  // #help-screen); контент генерується тут.
  const startScreen = el('start-screen');
  const newGameDialog = el('new-game-dialog');
  const scenarioDialog = el('scenario-dialog');
  const gameMenu = el('game-menu');
  const exitConfirm = el('exit-confirm');
  const topbar = el('topbar');
  const layout = el('layout');
  const startHtml = (): string => startScreenHtml(deps.version, deps.onLang !== undefined);
  startScreen.innerHTML = startHtml();
  // П14.7 (ADR-0072/0071): фон стартового екрана — assets/start-bg.webp; з Т.221 (ADR-0177) — картина
  // Gemini «Б. Портал над затокою» (scripts/assets/convert_start_t221.py, WebP q82, 1376×768); з Т.576 (ADR-0310) —
  // «світловий бар'єр через затоку» без рун (scripts/assets/convert_start_t576.py), до Т.221 —
  // кадр Б1 «Лінія оборони». URL — з vite-імпорту (base-аварійний); це
  // CSS-фон, не Image-завантаження (прецедент П13.4): headless/офлайн/без
  // файла бачать суцільний колір #060a14 з CSS (фолбек — той самий вигляд
  // без зображення, тести від ассета не залежать).
  startScreen.style.backgroundImage = `url("${startBgUrl}")`;
  newGameDialog.innerHTML = newGameDialogHtml();
  scenarioDialog.innerHTML = scenarioDialogHtml();
  gameMenu.innerHTML = gameMenuHtml();
  exitConfirm.innerHTML = exitConfirmHtml();

  let current: ScreenName = 'стартовий';

  // П13.4 (ADR-0068/0071): ліниве завантаження ассета лого (WebP) — один раз, при
  // першому показі стартового екрана. URL — з vite-імпорту (base-аварійний:
  // і корінь, і прев'ю гілок, ADR-0060). При успіху <img> вбудовується у
  // #start-logo, клас logo-loaded ховає текст; при недоступності ассета
  // (headless/офлайн/відсутній файл) onload/onerror не змінює DOM —
  // текстовий фолбек лишається. Без rAF-анімацій (idle → 0 перерисовок).
  // Т.576 (ADR-0310): напис за мовою — «РУБІЖ» українською, «RUBIZH» англійською й німецькою
  const logoSrc = (): string => (lang() === 'uk' ? logoUrl : logoLatinUrl);
  // Кожен файл спершу пробується (і при зміні мови): у <img> іде лише завантажений; провал — назад до тексту.
  // Проба старої мови, що догнала після зміни мови, нічого не робить — свою пробу вже пустив relang.
  let logoRequested = false;
  function probeLogo(): void {
    const src = logoSrc();
    const probe = new Image();
    probe.onload = () => {
      if (src !== logoSrc()) return;
      let logo = document.getElementById('start-logo-img') as HTMLImageElement | null;
      if (!logo) {
        logo = document.createElement('img');
        logo.id = 'start-logo-img';
        logo.className = 'start-logo-img';
        el('start-logo').insertBefore(logo, el('start-logo').firstChild);
      }
      logo.alt = t('start.logo');
      logo.src = src;
      el('start-logo').classList.add('logo-loaded');
    };
    probe.onerror = () => {
      if (src !== logoSrc()) return;
      document.getElementById('start-logo-img')?.remove();
      el('start-logo').classList.remove('logo-loaded');
    };
    probe.src = src;
  }
  function loadLogo(): void {
    if (logoRequested) return;
    logoRequested = true;
    probeLogo();
  }

  // Продовжити: доступне лише при живих сейвах; причина — у тултіп (EARS
  // Фази 12: за відсутності сейвів пункт недоступний з причиною).
  function render(): void {
    const b = el<HTMLButtonElement>('btn-start-continue');
    const reason = deps.continueDisabledReason();
    b.disabled = !deps.hasSaves();
    b.title = reason === '' ? t('start.continueTitle') : reason;
  }

  function showStart(): void {
    current = 'стартовий';
    showNote(''); // Т.58: пояснення невдалого «Продовжити» живе до наступного показу екрана
    render();
    loadLogo(); // П13.4: ліниво, один раз (ADR-0068)
    startScreen.classList.remove('hidden');
    topbar.classList.add('hidden');
    layout.classList.add('hidden');
    closeMenu();
    hideDialogs();
  }

  function showGame(): void {
    current = 'гра';
    startScreen.classList.add('hidden');
    topbar.classList.remove('hidden');
    layout.classList.remove('hidden');
    closeMenu();
    hideDialogs();
  }

  // Т.58: рядок-пояснення стартового екрана (з Т.93 — банер угорі); порожній текст — сховати
  function showNote(text: string): void {
    const note = el('start-note');
    // Т.93: спершу показати, потім текст — live-регіон role="status" уже в дереві доступності, і зчитувач оголосить зміну
    note.classList.toggle('hidden', text === '');
    note.textContent = text;
  }

  function hideDialogs(): void {
    newGameDialog.classList.add('hidden');
    scenarioDialog.classList.add('hidden');
    exitConfirm.classList.add('hidden');
  }

  function openMenu(): void {
    closeMenu();
    gameMenu.classList.remove('hidden'); // перемикання класу — без анімацій (ADR-0029)
    el<HTMLButtonElement>('btn-menu-close').focus(); // Т.73: фокус на безпечну кнопку «Закрити»
  }

  function closeMenu(): void {
    gameMenu.classList.add('hidden');
    exitConfirm.classList.add('hidden');
  }

  // Вихід на стартовий екран: з підтвердженням, якщо після останнього
  // збереження були дії (ADR-0026); інакше — миттєво.
  function requestExit(): void {
    closeMenu();
    if (deps.hasUnsavedChanges()) {
      exitConfirm.classList.remove('hidden');
      el<HTMLButtonElement>('btn-exit-no').focus(); // Т.73: фокус на безпечну кнопку «Скасувати»
      return;
    }
    deps.onExitToStart();
  }

  const onLang = deps.onLang;
  if (onLang)
    for (const l of LANGS) {
      const flag = document.getElementById(`btn-start-lang-${l}`);
      if (flag) flag.onclick = () => (l === lang() ? undefined : onLang(l)); // поточна мова — нічого не робить
    }
  markLang();
  el('btn-start-new').onclick = () => {
    newGameDialog.classList.remove('hidden');
  };
  // Т.218: випадковий сід — у шарі UI (ядро детерміноване, ADR-0003: сід лише вхід партії)
  el('btn-new-game-random').onclick = () => {
    el<HTMLInputElement>('new-game-seed').value = String(1 + Math.floor(Math.random() * 999999));
  };
  el('btn-new-game-cancel').onclick = () => {
    newGameDialog.classList.add('hidden');
  };
  el('btn-new-game-start').onclick = () => {
    // Ті самі правила, що були в топбарі: порожній/нечисловий сід — 42;
    // невідомий пресет — «норма» (детермінізм валідації не міняється).
    const seed = Number(el<HTMLInputElement>('new-game-seed').value) || 42;
    const raw = newGameDialog.querySelector<HTMLInputElement>('input[name="new-game-preset"]:checked')?.value;
    const preset: DifficultyPreset = raw === 'легкий' || raw === 'складний' ? raw : 'норма';
    hideDialogs();
    deps.onNewGame(seed, preset);
  };
  el('btn-start-continue').onclick = () => {
    if (!deps.hasSaves()) return; // вимкнений пункт — no-op (страхування від прихованих кліків)
    if (deps.onContinue()) showGame();
    else showNote(t('start.continueFailed')); // Т.58: слот не розібрано — пояснити, а не мовчати
  };
  // Т.218: сценарії для перевірки — вікно зі списком віх; вибір збирає партію і відкриває гру
  el('btn-start-scenarios').onclick = () => {
    scenarioDialog.classList.remove('hidden');
    scenarioDialog.querySelector<HTMLButtonElement>('.scenario-item')?.focus();
  };
  el('btn-scenario-cancel').onclick = () => {
    scenarioDialog.classList.add('hidden');
    el<HTMLButtonElement>('btn-start-scenarios').focus(); // фокус — туди, звідки відкрили (аудит PR #535)
  };
  // п46.5 (ADR-0286, 209 (д), рішення власника «А»): бот збирає партію ≈ 0,6–1,3 с і тримає головний потік —
  // натиснутий пункт спершу показує SCENARIO_BUSY_TEXT (кадр малюється), кнопки вікна вимкнено (повторне
  // натискання й Esc нічого не роблять), потім — збірка; невдача повертає опис пункту
  for (const b of scenarioDialog.querySelectorAll<HTMLButtonElement>('.scenario-item')) {
    b.onclick = () => {
      const desc = b.querySelector<HTMLElement>('.scenario-desc');
      const before = desc?.textContent ?? '';
      const label = b.getAttribute('aria-label'); // п48.4 (аудит PR #862): мітка перекриває вміст — стан «зайнято» і в ній
      const title = b.querySelector<HTMLElement>('.scenario-title')?.textContent ?? '';
      const buttons = [...scenarioDialog.querySelectorAll<HTMLButtonElement>('button')];
      if (desc !== null) desc.textContent = t('start.scenarioBusy');
      b.setAttribute('aria-label', title + '. ' + t('start.scenarioBusy'));
      b.classList.add('busy');
      b.setAttribute('aria-busy', 'true');
      for (const x of buttons) x.disabled = true;
      const run = (): void => {
        let ok = false;
        try {
          ok = deps.onScenario(b.dataset.scenario as ScenarioId);
        } finally {
          // аудит PR #842: і після винятку вікно не лишається з вимкненими кнопками — старт робочий, як до п46.5
          if (desc !== null) desc.textContent = before;
          if (label !== null) b.setAttribute('aria-label', label);
          b.classList.remove('busy');
          b.removeAttribute('aria-busy');
          for (const x of buttons) x.disabled = false;
          hideDialogs();
        }
        if (ok) showGame();
        else showNote(t('start.scenarioFailed'));
      };
      // rAF — перед малюванням кадру, setTimeout у ньому — після: збірка не затримує кадр з написом.
      // Без rAF (тести сторінки, П6.8) — одразу, як до п46.5
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(run, 0));
      else run();
    };
  }
  el('btn-start-settings').onclick = () => deps.onSettings(); // п12.3: вікно налаштувань
  el('btn-start-help').onclick = () => deps.onHelp();

  el('btn-menu-save').onclick = () => {
    closeMenu(); // один діалог одночасно (ADR-0065)
    deps.onSave();
  };
  el('btn-menu-settings').onclick = () => {
    closeMenu(); // один діалог одночасно (глибина навігації — ADR-0065)
    deps.onSettings();
  };
  el('btn-menu-help').onclick = () => {
    closeMenu();
    deps.onHelp();
  };
  el('btn-menu-exit').onclick = requestExit;
  el('btn-menu-close').onclick = closeMenu;
  el('btn-exit-yes').onclick = () => {
    hideDialogs();
    deps.onExitToStart();
  };
  el('btn-exit-no').onclick = () => {
    exitConfirm.classList.add('hidden');
  };

  return {
    showStart,
    showGame,
    current: () => current,
    openMenu,
    closeMenu,
    requestExit,
    render,
    relang: () => {
      retext(startScreen, startHtml());
      markLang();
      retext(newGameDialog, newGameDialogHtml());
      retext(scenarioDialog, scenarioDialogHtml());
      retext(gameMenu, gameMenuHtml());
      retext(exitConfirm, exitConfirmHtml());
      showNote(''); // пояснення невдалого «Продовжити» — старою мовою; зникає, як при наступному показі екрана
      const logoImg = document.getElementById('start-logo-img');
      logoImg?.setAttribute('alt', t('start.logo'));
      // Т.576: файл напису іншої мови — через пробу (en ↔ de — той самий файл, без проби)
      if (logoRequested && logoImg?.getAttribute('src') !== logoSrc()) probeLogo();
      render();
    },
  };
}
