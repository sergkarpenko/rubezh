// п55.2 (Т.527, ADR-0301 п. 7–8, 11): модуль перекладу без бібліотеки — `t(ключ, параметри)`, `{назва}` у рядку
// замінює параметр, множина — `Intl.PluralRules` мови. Словники — за ділянками (`./i18n/<мова>/<ділянка>.ts`):
// тип ключів задає `uk`, `en` оголошено як `Dict<…>` — пропущений чи зайвий ключ ловить tsc. Мова — не в сейві:
// п55.7 (Т.532, ADR-0301 п. 1–2) — вибір гравця в `localStorage` (`rubezh.settings.lang`), інакше мова браузера;
// `?lang=en` / `?lang=uk` — понад усе (перевірки й прев'ю).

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

export type Lang = 'uk' | 'en';

/** Форми множини за `Intl.PluralRules`: українська — one / few / many (+ other для дробів), англійська — one / other. */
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

/** Мова браузера за першою мовою списку: `en…` — англійська, інше — українська (ADR-0301 п. 1). */
export function langFromBrowser(languages: readonly string[]): Lang {
  return /^en\b/i.test(languages[0] ?? '') ? 'en' : 'uk';
}

/** Збережений вибір гравця; немає чи сховище недоступне — null. */
function storedLang(): Lang | null {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v === 'en' || v === 'uk' ? v : null;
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

/** `?lang=en` / `?lang=uk` у рядку адреси; інше — null (мова за замовчуванням). */
export function langFromSearch(search: string): Lang | null {
  const v = new URLSearchParams(search).get('lang');
  return v === 'en' || v === 'uk' ? v : null;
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
const POOLS: Readonly<Record<Lang, Readonly<Record<Pool, readonly string[]>>>> = { uk: PEOPLE_UK, en: PEOPLE_EN };

/** Рядок сейва з пулу ядра (`PEOPLE_UK`) — рядком того самого індексу мовою інтерфейсу; поза пулом — null. */
export function pooled(pool: Pool, s: string): string | null {
  const i = PEOPLE_UK[pool].indexOf(s);
  return i < 0 ? null : (POOLS[current][pool][i] ?? s);
}

/** Форма множини для числа мовою інтерфейсу; бракує форми (few / many) — `other`. */
const RULES: Readonly<Record<Lang, Intl.PluralRules>> = { uk: new Intl.PluralRules('uk'), en: new Intl.PluralRules('en') };

export function plural(p: Plural, n: number): string {
  const form = RULES[current].select(n);
  return (form === 'one' || form === 'few' || form === 'many' ? p[form] : undefined) ?? p.other;
}
