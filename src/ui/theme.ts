// src/ui/theme.ts (п28.4, ADR-0231): теми кольору інтерфейсу — «Неон + латунь» (чинна), «Світанок», «Латунь і пара»,
// з Т.705 (ADR-0348) — «Полудень» (світла), «Лагуна», «Оранжерея».
// Палітра — змінні CSS у src/styles/theme.css (`:root` — чинна, `:root[data-theme='…']` — інші); модуль лише ставить
// data-theme на <html>, просить рамку панелей своєї теми і зберігає вибір у localStorage поза сейвом (ADR-0026).
// Картини й кадри канви (мапа міста, поле бою), портрети, картини бази й аркуші Gemini — без змін; з п31.2 (ADR-0261
// п. 2) лінії, підсвітки, туман і тло канви — у палітрі теми (onApply у main.ts ставить її в render.ts).
// Помилки сховища — тихо (контракт аудіо-модуля, ADR-0059). Без анімацій переходу (ADR-0029).

// п31.2: тип — у ядрі (src/core/canvas-palette.ts), бо за темою обирається палітра канви
import type { ThemeId } from '../core/canvas-palette';
export type { ThemeId };

/** Теми в порядку кнопок перемикача; назви — рішення власника Т.280 (ADR-0228 п. 3). */
export const THEMES: readonly { id: ThemeId; name: string; swatch?: readonly string[] }[] = [
  { id: 'neon', name: 'Неон + латунь' },
  { id: 'dawn', name: 'Світанок' },
  { id: 'brass', name: 'Латунь і пара' },
  // Т.705 (ADR-0348): вибір власника «Б · три схеми»; swatch — --accent, --action, --bg теми (theme.test.ts звіряє)
  { id: 'noon', name: 'Полудень', swatch: ['#06576b', '#8b3104', '#faeedd'] },
  { id: 'lagoon', name: 'Лагуна', swatch: ['#8bfee5', '#fbdb67', '#07484f'] },
  { id: 'garden', name: 'Оранжерея', swatch: ['#c9fa61', '#fec799', '#07422d'] },
];

export const THEME_KEY = 'rubezh.settings.theme';

export interface ThemeStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ThemeDeps {
  store?: ThemeStore | null; // типово — localStorage (недоступне — вибір живе до перезавантаження)
  root?: HTMLElement; // типово — document.documentElement
  onApply?: (id: ThemeId) => void; // рамка панелей теми (src/ui/panel-frame.ts)
}

export interface Theme {
  current(): ThemeId;
  set(id: ThemeId): void; // перефарбувати одразу й зберегти
}

const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);

function defaultStore(): ThemeStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function createTheme(deps: ThemeDeps = {}): Theme {
  const store = deps.store === undefined ? defaultStore() : deps.store;
  const root = deps.root ?? document.documentElement;
  let id: ThemeId = 'neon';
  try {
    const saved = store?.getItem(THEME_KEY);
    if (isTheme(saved)) id = saved; // невідоме значення — чинна тема
  } catch {
    // сховище недоступне — чинна тема
  }
  const apply = (): void => {
    root.dataset.theme = id;
    deps.onApply?.(id);
  };
  apply();
  return {
    current: () => id,
    set(next) {
      if (!isTheme(next)) return;
      id = next;
      apply();
      try {
        store?.setItem(THEME_KEY, id);
      } catch {
        // тихо: вибір діє до перезавантаження
      }
    },
  };
}
