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
  ambient: SettingsAmbient; // П14.8: секція «Анімація»
  // Т.145 (рішення власника «А»): системне «менше руху» (ADR-0124/0125) — рядок-пояснення під тумблером;
  // без залежності рядка немає. Тумблер і підпис кнопки — вибір гравця, без змін
  reducedMotion?: () => boolean;
  // п28.4 (ADR-0231): секція «Тема» — три кнопки; стан і персист (rubezh.settings.theme) — у модулі тем
  // (src/ui/theme.ts). Без залежності секції немає (тести вікна без тем)
  theme?: SettingsTheme;
}

export interface SettingsTheme {
  current(): ThemeId;
  set(id: ThemeId): void;
}

/** п28.4: рядок під заголовком «Тема»; п31.2 (ADR-0261 п. 2) — текст власника «2». п48.3 (Т.467, ADR-0288 C): описи розділів —
 *  підказка заголовка (title) без «зберігається…», яке тепер одним рядком SETTINGS_NOTE внизу вікна. */
export const THEME_NOTE = 'Кольори інтерфейсу, ліній і підсвіток поля бою, назв на мапі.';
export const SOUND_NOTE = 'Синтезовані звукові ефекти.';
export const AMBIENT_NOTE = 'Живі ефекти: стартовий екран, свічення стін, радар.';
export const TUTORIAL_NOTE = 'Картки-підказки за першими подіями партії.';
/** п48.3 (ADR-0288 C): єдиний рядок вікна — текст з переліку п48.1, погоджений власником. */
export const SETTINGS_NOTE = 'Зберігається в браузері, поза сейвом.';

/** Т.145: рядок під тумблером «Анімація» за системного «менше руху» (текст — рішення власника). */
export const MOTION_NOTE = 'Увімкнено системне «менше руху»: живі ефекти вимкнено, анімації бою — спокійні.';

export interface Settings {
  open(): void; // показати (синхронізує секції з актуальним станом)
  close(): void;
  isOpen(): boolean;
  render(): void; // синхронізувати підписи (стан живе в аудіо-модулі)
}

// Контент вікна (конкатенація рядків — стиль шару відображення, патерн
// screens.ts). Формат розширювальний (ADR-0065): нові опції — нові секції
// з id префіксу settings-, без змін каркасу вікна.
function settingsHtml(tutorial: boolean, music: boolean, theme: boolean): string {
  // п48.3 (Т.467, ADR-0288 C; рішення власника «Усі 3 · місц. час · фаза»): описи під розділами прибрано — опис
  // лишається підказкою заголовка (title), а внизу вікна — один рядок SETTINGS_NOTE
  // note — сталі модуля без лапок і «<», тож в атрибут — без екранування
  const h3 = (text: string, note: string): string => '<h3 title="' + note + '">' + text + '</h3>';
  return (
    '<div class="panel screen-dialog">' +
    '<h2>Налаштування</h2>' +
    h3('Звук', SOUND_NOTE) +
    '<button id="settings-sound">Звук: увімк</button>' +
    (music ? '<button id="settings-music">Музика: увімк</button>' : '') +
    h3('Анімація', AMBIENT_NOTE) +
    '<button id="settings-ambient">Анімація: увімк</button>' +
    '<p id="settings-motion-note" class="hidden">' +
    MOTION_NOTE +
    '</p>' +
    (theme
      ? h3('Тема', THEME_NOTE) +
        '<div id="settings-theme" role="group" aria-label="Тема">' +
        THEMES.map(
          (t) =>
            '<button type="button" id="settings-theme-' +
            t.id +
            '" aria-pressed="false"><span class="theme-swatch" aria-hidden="true" style="' +
            themeSwatchStyle(t.id) +
            '"></span>' +
            t.name +
            '</button>'
        ).join('') +
        '</div>'
      : '') +
    (tutorial ? h3('Навчання', TUTORIAL_NOTE) + '<button id="settings-tutorial">Навчання: увімк</button>' : '') +
    '<p id="settings-note">' +
    SETTINGS_NOTE +
    '</p>' +
    '<div class="dialog-actions">' +
    '<button id="settings-close">Закрити</button>' +
    '</div>' +
    '</div>'
  );
}

/** п48.3 (ADR-0288 C): смужка кольорів теми на її кнопці — з полів палітри канви теми (CANVAS_PALETTES), не літерали:
 *  акцент (назва району з високою довірою), дія (середня довіра), тло кадру (як темна третя частка смужки на макеті п48.1). */
export function themeSwatchColors(id: ThemeId): readonly string[] {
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
  dialog.innerHTML = settingsHtml(deps.tutorial !== undefined, deps.music !== undefined, deps.theme !== undefined);
  const soundBtn = el<HTMLButtonElement>('settings-sound');
  const ambientBtn = el<HTMLButtonElement>('settings-ambient');
  const motionNote = el('settings-motion-note');
  const tutorialBtn = document.getElementById('settings-tutorial'); // п24.5
  const musicBtn = document.getElementById('settings-music'); // п27.5

  function render(): void {
    soundBtn.textContent = deps.sound.enabled() ? 'Звук: увімк' : 'Звук: вимк';
    if (musicBtn !== null && deps.music) musicBtn.textContent = deps.music.enabled() ? 'Музика: увімк' : 'Музика: вимк';
    ambientBtn.textContent = deps.ambient.enabled() ? 'Анімація: увімк' : 'Анімація: вимк';
    motionNote.classList.toggle('hidden', deps.reducedMotion?.() !== true); // Т.145
    if (tutorialBtn !== null && deps.tutorial) tutorialBtn.textContent = deps.tutorial.enabled() ? 'Навчання: увімк' : 'Навчання: вимк';
    const cur = deps.theme?.current();
    for (const t of THEMES) document.getElementById('settings-theme-' + t.id)?.setAttribute('aria-pressed', String(t.id === cur));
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
  // п24.5 (ADR-0204): тумблер «Навчання» — вимкнено: карток немає ні в нових, ні в чинних партіях
  if (tutorialBtn !== null && deps.tutorial) {
    const t = deps.tutorial;
    tutorialBtn.onclick = () => {
      t.toggle();
      render();
    };
  }
  // п28.4 (ADR-0231): кнопка теми — перефарбування одразу, вікно лишається відкритим
  const themeDep = deps.theme;
  if (themeDep)
    for (const t of THEMES) {
      el<HTMLButtonElement>('settings-theme-' + t.id).onclick = () => {
        themeDep.set(t.id);
        render();
      };
    }
  el('settings-close').onclick = close;

  return {
    open,
    close,
    isOpen: () => !dialog.classList.contains('hidden'),
    render,
  };
}
