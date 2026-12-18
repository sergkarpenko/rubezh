// п55.2 (Т.527, ADR-0301 п. 7–8, 11): модуль перекладу без бібліотеки — `t(ключ, параметри)`, `{назва}` у рядку
// замінює параметр, множина — `Intl.PluralRules` мови. Словники — за ділянками (`./i18n/<мова>/<ділянка>.ts`):
// тип ключів задає `uk`, `en` оголошено як `Dict<…>` — пропущений чи зайвий ключ ловить tsc. Мова — не в сейві:
// п55.7 (Т.532, ADR-0301 п. 1–2) — вибір гравця в `localStorage` (`rubezh.settings.lang`), інакше мова браузера;
// `?lang=en` / `?lang=uk` / `?lang=de` — понад усе (перевірки й прев'ю). п56.2 (Т.551, ADR-0303 п. 4–5, 13): третя
// мова `de`; п56.5 (Т.554) — перекладено цілком, німецьку пропонують перемикач, мова браузера й збережений вибір.

import { START_UK } from './i18n/uk/start';
import { START_EN } from './i18n/en/start';
import { NAMES_UK } from './i18n/uk/names';
import { NAMES_EN } from './i18n/en/names';
import { GEO_UK } from './i18n/uk/geo';
import { GEO_EN } from './i18n/en/geo';
import { BASE_UK } from './i18n/uk/base';
import { BASE_EN } from './i18n/en/base';
import { CATALOG_UK } from './i18n/uk/catalog';
import { CATALOG_EN } from './i18n/en/catalog';
import { PEOPLE_UK } from './i18n/uk/people';
import { PEOPLE_EN } from './i18n/en/people';
import { BATTLE_UK } from './i18n/uk/battle';
import { BATTLE_EN } from './i18n/en/battle';
import { COMBAT_UK } from './i18n/uk/combat';
import { COMBAT_EN } from './i18n/en/combat';
import { RULES_UK } from './i18n/uk/rules';
import { RULES_EN } from './i18n/en/rules';
import { INPUT_UK } from './i18n/uk/input';
import { INPUT_EN } from './i18n/en/input';
import { JOURNAL_UK } from './i18n/uk/journal';
import { JOURNAL_EN } from './i18n/en/journal';
import { GEOLOG_UK } from './i18n/uk/geolog';
import { GEOLOG_EN } from './i18n/en/geolog';
import { STORY_UK } from './i18n/uk/story';
import { STORY_EN } from './i18n/en/story';
import { GUIDE_UK } from './i18n/uk/guide';
import { GUIDE_EN } from './i18n/en/guide';
import { HELP_UK } from './i18n/uk/help';
import { HELP_EN } from './i18n/en/help';
import { SHELL_UK } from './i18n/uk/shell';
import { SHELL_EN } from './i18n/en/shell';
import { START_DE } from './i18n/de/start';
import { SHELL_DE } from './i18n/de/shell';
import { NAMES_DE } from './i18n/de/names';
import { GEO_DE } from './i18n/de/geo';
import { BASE_DE } from './i18n/de/base';
import { CATALOG_DE } from './i18n/de/catalog';
import { PEOPLE_DE } from './i18n/de/people';
import { GEOLOG_DE } from './i18n/de/geolog';
import { BATTLE_DE } from './i18n/de/battle';
import { COMBAT_DE } from './i18n/de/combat';
import { RULES_DE } from './i18n/de/rules';
import { INPUT_DE } from './i18n/de/input';
import { JOURNAL_DE } from './i18n/de/journal';
import { STORY_DE } from './i18n/de/story';
import { GUIDE_DE } from './i18n/de/guide';
import { HELP_DE } from './i18n/de/help';
import { BARKS_UK } from './i18n/uk/barks';
import { BARKS_EN } from './i18n/en/barks';
import { BARKS_DE } from './i18n/de/barks';

export type Lang = 'uk' | 'en' | 'de';

/** Мови в порядку перемикача (ADR-0303 п. 5). */
export const LANGS: readonly Lang[] = ['uk', 'en', 'de'];

/** Форми множини за `Intl.PluralRules`: українська — one / few / many (+ other для дробів), англійська й німецька — one / other. */
export interface Plural {
  readonly one: string;
  readonly few?: string;
  readonly many?: string;
  readonly other: string;
}

export type Entry = string | Plural;

/** Словник іншої мови — ті самі ключі, що в `uk`; рядок лишається рядком, множина — множиною. */
export type Dict<T extends Readonly<Record<string, Entry>>> = { readonly [K in keyof T]: T[K] extends string ? string : Plural };

const UK = {
  ...START_UK,
  ...NAMES_UK,
  ...GEO_UK,
  ...BASE_UK,
  ...CATALOG_UK,
  ...BATTLE_UK,
  ...COMBAT_UK,
  ...RULES_UK,
  ...INPUT_UK,
  ...JOURNAL_UK,
  ...GEOLOG_UK,
  ...STORY_UK,
  ...GUIDE_UK,
  ...HELP_UK,
  ...SHELL_UK,
  ...BARKS_UK,
};
const DICTS: Readonly<Record<Lang, Dict<typeof UK>>> = {
  uk: UK,
  en: {
    ...START_EN,
    ...NAMES_EN,
    ...GEO_EN,
    ...BASE_EN,
    ...CATALOG_EN,
    ...BATTLE_EN,
    ...COMBAT_EN,
    ...RULES_EN,
    ...INPUT_EN,
    ...JOURNAL_EN,
    ...GEOLOG_EN,
    ...STORY_EN,
    ...GUIDE_EN,
    ...HELP_EN,
    ...SHELL_EN,
    ...BARKS_EN,
  },
  // п56.2–п56.5 (ADR-0303 п. 13): усі ділянки — німецькі словники (тест `i18n-de-story`: жодного рядка `en` цілою
  // ділянкою). start, shell (п56.2); names, geo, base, catalog, geolog (п56.3); battle, combat, rules, input, journal
  // (п56.4); story, guide, help (п56.5).
  de: {
    ...START_DE,
    ...NAMES_DE,
    ...GEO_DE,
    ...BASE_DE,
    ...CATALOG_DE,
    ...BATTLE_DE,
    ...COMBAT_DE,
    ...RULES_DE,
    ...INPUT_DE,
    ...JOURNAL_DE,
    ...GEOLOG_DE,
    ...STORY_DE,
    ...GUIDE_DE,
    ...HELP_DE,
    ...SHELL_DE,
    ...BARKS_DE,
  },
};

export type Key = keyof typeof UK;

/** Чи є такий ключ у словнику (назва з ядра поза каталогом — п53.3 — показується як є). */
export const hasKey = (key: string): key is Key => Object.hasOwn(UK, key);
export type Params = Readonly<Record<string, string | number>>;

let current: Lang = 'uk';

export function lang(): Lang {
  return current;
}

/** Мова інтерфейсу й `<html lang>`; перемальовує інтерфейс той, хто перемикає (`main.ts`, п55.7). */
export function setLang(next: Lang): void {
  current = next;
  if (typeof document !== 'undefined') document.documentElement.lang = next;
}

/** п55.7 (ADR-0301 п. 1): ключ вибору мови гравцем — поза сейвом, як інші `rubezh.settings.*`. */
export const LANG_KEY = 'rubezh.settings.lang';

/** Мова браузера за першою мовою списку: `en…` — англійська, `de…` — німецька, інше — українська
 *  (ADR-0301 п. 1, ADR-0303 п. 4). */
export function langFromBrowser(languages: readonly string[]): Lang {
  const first = languages[0] ?? '';
  if (/^en\b/i.test(first)) return 'en';
  return /^de\b/i.test(first) ? 'de' : 'uk';
}

/** Рядок — код мови інтерфейсу, інакше null. */
const asLang = (v: string | null): Lang | null => (v === 'en' || v === 'uk' || v === 'de' ? v : null);

/** Збережений вибір гравця; немає чи сховище недоступне — null. */
function storedLang(): Lang | null {
  try {
    return asLang(localStorage.getItem(LANG_KEY));
  } catch {
    return null;
  }
}

/** Запам'ятати вибір гравця (помилку сховища — тихо, як інші налаштування). */
export function storeLang(next: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, next);
  } catch {
    /* сховище недоступне — мова лише на цей запуск */
  }
}

/** `?lang=en` / `?lang=uk` / `?lang=de` у рядку адреси; інше — null (мова за замовчуванням). */
export function langFromSearch(search: string): Lang | null {
  return asLang(new URLSearchParams(search).get('lang'));
}

/** Мова на старті застосунку: параметр адреси, далі вибір гравця, далі мова браузера (ADR-0301 п. 1–2). */
export function initLang(search: string, languages: readonly string[] = []): Lang {
  setLang(langFromSearch(search) ?? storedLang() ?? langFromBrowser(languages));
  return current;
}

const fill = (s: string, params: Params | undefined): string =>
  params === undefined ? s : s.replace(/\{(\w+)\}/g, (m, name: string) => (Object.hasOwn(params, name) ? String(params[name]) : m));

/** Текст за ключем мовою інтерфейсу; для множини — форма за `params.n`. */
export function t(key: Key, params?: Params): string {
  const e: Entry = DICTS[current][key];
  if (typeof e === 'string') return fill(e, params);
  return fill(plural(e, Number(params?.n ?? 0)), params);
}

/** Пул імен, позивних чи біографій (п55.3в, ADR-0301 п. 10). */
export type Pool = keyof typeof PEOPLE_UK;
const POOLS: Readonly<Record<Lang, Readonly<Record<Pool, readonly string[]>>>> = {
  uk: PEOPLE_UK,
  en: PEOPLE_EN,
  de: PEOPLE_DE, // п56.3: тієї самої довжини й порядку, що PEOPLE_UK
};

/** Рядок сейва з пулу ядра (`PEOPLE_UK`) — рядком того самого індексу мовою інтерфейсу; поза пулом — null. */
export function pooled(pool: Pool, s: string): string | null {
  const i = PEOPLE_UK[pool].indexOf(s);
  return i < 0 ? null : (POOLS[current][pool][i] ?? s);
}

/** Форма множини для числа мовою інтерфейсу; бракує форми (few / many) — `other`. */
const RULES: Readonly<Record<Lang, Intl.PluralRules>> = {
  uk: new Intl.PluralRules('uk'),
  en: new Intl.PluralRules('en'),
  de: new Intl.PluralRules('de'),
};

export function plural(p: Plural, n: number): string {
  const form = RULES[current].select(n);
  return (form === 'one' || form === 'few' || form === 'many' ? p[form] : undefined) ?? p.other;
}
