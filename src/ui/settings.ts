// src/ui/settings.ts (П12.3, ADR-0065): вікно «Налаштування» — модальний діалог
// шару відображення (ADR-0037). Скелет #settings-dialog — в index.html
// (мінімальні зміни розмітки, патерн screens.ts/help.ts), контент генерує
// модуль. Секція «Звук»: тумблер мігрував з топбара (П11.7); єдине джерело
// стану — аудіо-модуль (enabled()/toggle(), ADR-0059), модуль не кешує стан.
// Секція «Анімація» (П14.8, ADR-0073): тумблер ambient-анімацій — єдине
// джерело стану ambient-модуль (src/ui/ambient.ts), той самий патерн.
// Збереження — одразу в localStorage поза сейвом (ADR-0026, ключі
// rubezh.settings.* — розширюваний формат); помилки сховища — тихо
// (контракт аудіо-модуля). Без анімацій: перемикання класів, idle → 0
// перерисовок (ADR-0029). id нових елементів — префікс settings- без
// колізій з контрактами DOM-тестів (урок П11.6).

import { el } from './dom';
import { THEMES, type ThemeId } from './theme';
import { CANVAS_PALETTES } from '../core/canvas-palette';
import { LANGS, t, type Key, type Lang } from './i18n';
import { retext } from './relang';
import { START_UK } from './i18n/uk/start';

// Мінімальний інтерфейс тумблера звуку: стан і персист живуть в аудіо-модулі
// (ADR-0059) — вікно лише читає/перемикає, не дублюючи сховище.
export interface SettingsSound {
  enabled(): boolean; // увімкнено (дефолт — так, ADR-0059)
  toggle(): boolean; // перемкнути і персистити; новий стан
}

// П14.8 (ADR-0073): тумблер ambient-анімацій — той самий контракт, що й звук:
// стан і персист (rubezh.settings.ambient) живуть в ambient-модулі
// (src/ui/ambient.ts); вікно лише читає/перемикає.
export interface SettingsAmbient {
  enabled(): boolean; // увімкнено (дефолт — так, ADR-0073 п.3)
  toggle(): boolean; // перемкнути і персистити; новий стан
}

// п24.5 (ADR-0204): тумблер «Навчання» — той самий контракт; стан і персист (rubezh.settings.tutorial) — у модулі
// навчання (src/ui/tutorial.ts). Без залежності секції немає (тести вікна без навчання)
export type SettingsTutorial = SettingsSound;

export interface SettingsDeps {
  sound: SettingsSound;
  music?: SettingsSound; // п27.5 (ADR-0224): тумблер «Музика» під «Звуком»; стан і персист — у модулі музики
  tutorial?: SettingsTutorial;
  barks?: SettingsSound; // п61.3 (ADR-0318 п. 6): тумблер «Репліки» у розділі «Анімація»; стан і персист — у src/ui/bark-view.ts
  ambient: SettingsAmbient; // П14.8: секція «Анімація»
  // Т.145 (рішення власника «А»): системне «менше руху» (ADR-0124/0125) — рядок-пояснення під тумблером;
  // без залежності рядка немає. Тумблер і підпис кнопки — вибір гравця, без змін
  reducedMotion?: () => boolean;
  // п28.4 (ADR-0231): секція «Тема» — три кнопки; стан і персист (rubezh.settings.theme) — у модулі тем
  // (src/ui/theme.ts). Без залежності секції немає (тести вікна без тем)
  theme?: SettingsTheme;
  // п55.7 (Т.532, ADR-0301 п. 2): перший розділ «Мова · Language» — дві кнопки, як «Тема»; стан і персист — у i18n.ts,
  // перемальовування інтерфейсу — у main.ts. Без залежності розділу немає (тести вікна без мови)
  lang?: SettingsLang;
}

export interface SettingsLang {
  current(): Lang;
  set(next: Lang): void;
}

export interface SettingsTheme {
  current(): ThemeId;
  set(id: ThemeId): void;
}

/** п28.4: рядок під заголовком «Тема»; п31.2 (ADR-0261 п. 2) — текст власника «2». п48.3 (Т.467, ADR-0288 C): описи розділів —
 *  підказка заголовка (title) без «зберігається…», яке тепер одним рядком SETTINGS_NOTE внизу вікна. */
/** п55.2 (Т.527): тексти — у словнику (на екрані — t()); сталі — українські рядки словника для тестів і README. */
export const THEME_NOTE = START_UK['settings.themeNote'];
export const SOUND_NOTE = START_UK['settings.soundNote'];
export const AMBIENT_NOTE = START_UK['settings.ambientNote'];
export const TUTORIAL_NOTE = START_UK['settings.tutorialNote'];
/** п48.3 (ADR-0288 C): єдиний рядок вікна — текст з переліку п48.1, погоджений власником. */
export const SETTINGS_NOTE = START_UK['settings.note'];

/** Т.145: рядок під тумблером «Анімація» за системного «менше руху» (текст — рішення власника). */
export const MOTION_NOTE = START_UK['settings.motionNote'];

/** Т.603 (рішення власника «А»): тумблер — кнопка role="switch" з назвою і доріжкою; стан — aria-checked і вигляд
 *  доріжки, тож «: увімк» / «: вимк» з підпису прибрано. Стан ставить render(), розмітка — типово увімкнено. */
const switchHtml = (id: string, name: Key): string =>
  '<button type="button" id="' +
  id +
  '" class="settings-switch" role="switch" aria-checked="true"><span class="settings-switch-name">' +
  t(name) +
  '</span><span class="settings-switch-track" aria-hidden="true"></span></button>';
/** Ряд тумблерів розділу — дві колонки (висота вікна — гейт п48.6). */
const switchRow = (inner: string): string => '<div class="settings-switches">' + inner + '</div>';

export interface Settings {
  open(): void; // показати (синхронізує секції з актуальним станом)
  close(): void;
  isOpen(): boolean;
  render(): void; // синхронізувати стан тумблерів (стан живе в аудіо-модулі)
  relang(): void; // п55.7: тексти вікна мовою інтерфейсу (обробники й стан лишаються)
}

// Контент вікна (конкатенація рядків — стиль шару відображення, патерн
// screens.ts). Формат розширювальний (ADR-0065): нові опції — нові секції
// з id префіксу settings-, без змін каркасу вікна.
function settingsHtml(tutorial: boolean, music: boolean, theme: boolean, langs: boolean, barks: boolean): string {
  // п48.3 (Т.467, ADR-0288 C; рішення власника «Усі 3 · місц. час · фаза»): описи під розділами прибрано — опис
  // лишається підказкою заголовка (title), а внизу вікна — один рядок SETTINGS_NOTE
  // note — рядки словника без лапок і «<», тож в атрибут — без екранування
  const h3 = (text: Key, note: Key): string => '<h3 title="' + t(note) + '">' + t(text) + '</h3>';
  // ADR-0365 п. 15: розділ — свій блок: боком на телефоні стилі ставлять розділи у два стовпчики, порядок розмітки той самий
  const section = (name: string, inner: string): string => '<div class="settings-section" data-section="' + name + '">' + inner + '</div>';
  return (
    '<div class="panel screen-dialog">' +
    '<h2>' +
    t('start.settings') +
    '</h2>' +
    (langs
      ? section(
          'lang',
          h3('lang.title', 'lang.title') +
            '<div id="settings-lang" role="group" aria-label="' +
            t('lang.title') +
            '">' +
            // п56.2 (ADR-0303 п. 5): кнопка на кожну мову, назва мови — її власною мовою (однакова в усіх інтерфейсах)
            LANGS.map(
              (l) =>
                '<button type="button" id="settings-lang-' + l + '" lang="' + l + '" aria-pressed="false">' + t(`lang.${l}`) + '</button>'
            ).join('') +
            '</div>'
        )
      : '') +
    section(
      'sound',
      h3('settings.sound', 'settings.soundNote') +
        switchRow(switchHtml('settings-sound', 'settings.sound') + (music ? switchHtml('settings-music', 'settings.music') : ''))
    ) +
    section(
      'ambient',
      h3('settings.ambient', 'settings.ambientNote') +
        // п61.3 (ADR-0318 п. 6): тумблер «Репліки» — у розділі «Анімація», поруч з іншим показом поверх поля (без нового
        // заголовка: висота вікна — гейт п48.6)
        switchRow(switchHtml('settings-ambient', 'settings.ambient') + (barks ? switchHtml('settings-barks', 'settings.barks') : '')) +
        '<p id="settings-motion-note" class="hidden">' +
        t('settings.motionNote') +
        '</p>'
    ) +
    (theme
      ? section(
          'theme',
          h3('settings.theme', 'settings.themeNote') +
            '<div id="settings-theme" role="group" aria-label="' +
            t('settings.theme') +
            '">' +
            THEMES.map(
              (th) =>
                '<button type="button" id="settings-theme-' +
                th.id +
                '" aria-pressed="false"><span class="theme-swatch" aria-hidden="true" style="' +
                themeSwatchStyle(th.id) +
                '"></span>' +
                t(`settings.theme.${th.id}`) +
                '</button>'
            ).join('') +
            '</div>'
        )
      : '') +
    (tutorial
      ? section(
          'tutorial',
          h3('settings.tutorial', 'settings.tutorialNote') + switchRow(switchHtml('settings-tutorial', 'settings.tutorial'))
        )
      : '') +
    '<p id="settings-note">' +
    t('settings.note') +
    '</p>' +
    '<div class="dialog-actions">' +
    '<button id="settings-close">' +
    t('common.close') +
    '</button>' +
    '</div>' +
    '</div>'
  );
}

/** п48.3 (ADR-0288 C): смужка кольорів теми на її кнопці — з полів палітри канви теми (CANVAS_PALETTES), не літерали:
 *  Т.705: у «Полудня», «Лагуни» й «Оранжереї» тло інтерфейсу — не тло кадру, тож смужка — змінні теми (THEMES.swatch):
 *  акцент (назва району з високою довірою), дія (середня довіра), тло кадру (як темна третя частка смужки на макеті п48.1). */
export function themeSwatchColors(id: ThemeId): readonly string[] {
  const ui = THEMES.find((th) => th.id === id)?.swatch;
  if (ui) return ui;
  const p = CANVAS_PALETTES[id];
  return [p.trustHigh, p.trustMid, p.bg];
}

function themeSwatchStyle(id: ThemeId): string {
  const c = themeSwatchColors(id);
  const stops = c.map((col, i) => col + ' ' + Math.round((i * 100) / c.length) + '% ' + Math.round(((i + 1) * 100) / c.length) + '%');
  return 'background:linear-gradient(90deg,' + stops.join(',') + ')';
}

export function createSettings(deps: SettingsDeps): Settings {
  const dialog = el('settings-dialog');
  const html = (): string =>
    settingsHtml(
      deps.tutorial !== undefined,
      deps.music !== undefined,
      deps.theme !== undefined,
      deps.lang !== undefined,
      deps.barks !== undefined
    );
  dialog.innerHTML = html();
  const soundBtn = el<HTMLButtonElement>('settings-sound');
  const ambientBtn = el<HTMLButtonElement>('settings-ambient');
  const motionNote = el('settings-motion-note');
  const tutorialBtn = document.getElementById('settings-tutorial'); // п24.5
  const musicBtn = document.getElementById('settings-music'); // п27.5
  const barksBtn = document.getElementById('settings-barks'); // п61.3

  function render(): void {
    soundBtn.setAttribute('aria-checked', String(deps.sound.enabled()));
    if (musicBtn !== null && deps.music) musicBtn.setAttribute('aria-checked', String(deps.music.enabled()));
    ambientBtn.setAttribute('aria-checked', String(deps.ambient.enabled()));
    if (barksBtn !== null && deps.barks) barksBtn.setAttribute('aria-checked', String(deps.barks.enabled()));
    motionNote.classList.toggle('hidden', deps.reducedMotion?.() !== true); // Т.145
    if (tutorialBtn !== null && deps.tutorial) tutorialBtn.setAttribute('aria-checked', String(deps.tutorial.enabled()));
    const cur = deps.theme?.current();
    for (const th of THEMES) document.getElementById('settings-theme-' + th.id)?.setAttribute('aria-pressed', String(th.id === cur));
    const lang = deps.lang?.current();
    for (const l of LANGS) document.getElementById('settings-lang-' + l)?.setAttribute('aria-pressed', String(l === lang));
  }

  function open(): void {
    render();
    dialog.classList.remove('hidden'); // перемикання класу — без анімацій (ADR-0029)
    // Т.73: фокус на безпечну кнопку «Закрити»; Т.268 (254 (в)): вікно вище за екран (844 × 390) відкривається з верху —
    // фокус унизу не прокручує його до кнопки
    el<HTMLButtonElement>('settings-close').focus({ preventScroll: true });
    dialog.scrollTop = 0;
  }

  function close(): void {
    dialog.classList.add('hidden');
  }

  soundBtn.onclick = () => {
    deps.sound.toggle(); // персист — в аудіо-модулі, тихо при помилках сховища
    render();
  };
  // П14.8 (ADR-0073): тумблер «Анімація» — той самий патерн; персист
  // (rubezh.settings.ambient) і старт/стоп циклу — в ambient-модулі.
  ambientBtn.onclick = () => {
    deps.ambient.toggle();
    render();
  };
  // п27.5 (ADR-0224): тумблер «Музика» — той самий патерн; «Звук» вимкнено — тиша і музики (модуль музики)
  if (musicBtn !== null && deps.music) {
    const m = deps.music;
    musicBtn.onclick = () => {
      m.toggle();
      render();
    };
  }
  // п61.3 (ADR-0318 п. 6): тумблер «Репліки» — вимкнено: ні хмарок, ні рядків реплік у журналі
  if (barksBtn !== null && deps.barks) {
    const b = deps.barks;
    barksBtn.onclick = () => {
      b.toggle();
      render();
    };
  }
  // п24.5 (ADR-0204): тумблер «Навчання» — вимкнено: карток немає ні в нових, ні в чинних партіях
  if (tutorialBtn !== null && deps.tutorial) {
    const tut = deps.tutorial;
    tutorialBtn.onclick = () => {
      tut.toggle();
      render();
    };
  }
  // п28.4 (ADR-0231): кнопка теми — перефарбування одразу, вікно лишається відкритим
  const themeDep = deps.theme;
  if (themeDep)
    for (const th of THEMES) {
      el<HTMLButtonElement>('settings-theme-' + th.id).onclick = () => {
        themeDep.set(th.id);
        render();
      };
    }
  // п55.7: кнопка мови — інтерфейс перемальовується одразу, вікно лишається відкритим
  const langDep = deps.lang;
  if (langDep)
    for (const l of LANGS) {
      el<HTMLButtonElement>('settings-lang-' + l).onclick = () => {
        langDep.set(l);
        render();
      };
    }
  el('settings-close').onclick = close;

  return {
    open,
    close,
    isOpen: () => !dialog.classList.contains('hidden'),
    render,
    relang: () => {
      retext(dialog, html());
      render();
    },
  };
}
