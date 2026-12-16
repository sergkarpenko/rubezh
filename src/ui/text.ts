// src/ui/text.ts
// Т.7: граматика гравцевих текстів шару відображення (ADR-0037) — узгодження
// числівника з «тік» і роду дієслова з іменем оперативника. Чисті функції без
// DOM; ядро не зачіпається (тексти — відображення, ADR-0064).

import type { RegionId } from '../core/regions';
import { lang, t } from './i18n';

// «1 тік», «3 тіки», «8 тіків», «21 тік» — замість «тік(и)»/«тик(и)»
// (глосарій: «тік»). Правило української: 1 → однина; 2–4 → «тіки»;
// решта і 11–14 → «тіків».
// п55.3а (Т.528): форма — словником за `Intl.PluralRules` (українська: one / few / many, як правило вище).
export function ticksText(n: number): string {
  return t('unit.ticks', { n });
}

// Рід за іменем: перше слово на «-а»/«-я» — жіночий («Олена», «Марія 2»).
// Правило точне для пулу імен ядра (SOLDIER_NAMES, squad.ts) — розбиття пулу
// зафіксовано тестом text.test.ts: нове ім'я змушує звірити правило.
// Решта назв юнітів («Демон Карх», п21.5: перше слово — тип) — чоловічий рід; п18.4 (аудит PR #515): «Турель N» — жіночий;
// «Око <ім'я>» — середній (isNeuterName нижче, п21.7).
export function isFeminineName(name: string): boolean {
  const first = name.split(' ')[0];
  return first.endsWith('а') || first.endsWith('я') || first === 'Турель';
}

// п21.7 (кандидат 213 а, рішення власника «Рід «Око»»): «Око <ім'я>» — середній рід.
export function isNeuterName(name: string): boolean {
  return name.split(' ')[0] === 'Око';
}

// Форма слова за родом імені: byGender('Олена', 'загинув', 'загинула').
// Середній рід (neut) — лише там, де його передано; без нього — чоловічий, як до п21.7.
export function byGender(name: string, masc: string, fem: string, neut: string = masc): string {
  if (isNeuterName(name)) return neut;
  return isFeminineName(name) ? fem : masc;
}

// T.39: «1 доба», «2 доби», «5 діб», «21 доба» — узгодження слова «доба» з
// числом (те саме українське правило, що й у ticksText для «тик»).
export function daysText(n: number): string {
  return t('unit.days', { n });
}

// T.39: число + іменник у відмінку: plural(2, 'техномант', 'техноманти', 'техномантів').
export function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return n + ' ' + one;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return n + ' ' + few;
  return n + ' ' + many;
}

// Т.218 (рішення власника «probe / «зонд»»): номер зонда для тексту — «№3» з id `probe3` (старий сейв — `ufo3`
// на диску, у пам'яті теж `probe3`); id без номера — як є.
export function probeNo(id: string): string {
  const m = /\d+$/.exec(id);
  return m ? t('shell.no', { n: m[0] }) : id;
}

// п24.4 (ADR-0203; кандидат 231 (в)): години вікна з кроком 0,5 — з десятковою комою, як пише українська
// («11,5 год», а не «11.5 год»); цілі — без змін («4 год»).
export function hoursText(h: number): string {
  return t('unit.hours', { h: String(h).replace('.', t('newGame.decimal')) });
}

// «у Промзоні» — місцевий відмінок назв районів («Зрада»: «Зірвіть ритуал у Промзоні»; п40.3: «Штурм у «Порту» відбито»)
// п55.3а (Т.528): рядок — словник `names` (`regionIn.<id>`).
export const regionIn = (id: RegionId): string => t(`regionIn.${id}`);
/** Назва району (називний) за ідентифікатором — словник `names` (`region.<id>`; ядро — `REGION_NAMES`). */
export const regionName = (id: RegionId): string => t(`region.${id}`);

// п56.3 (Т.552): назва в середині рядка — з малої літери («демон 3», «demon 3»); німецькою іменник лишається з великої
// («Dämon 3»), тож малою — лише українською й англійською.
export const lowerNoun = (s: string): string => (lang() === 'de' ? s : s.toLowerCase());
