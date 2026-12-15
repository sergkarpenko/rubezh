// п53.3 (ADR-0294): доступ за ключем чи індексом, якого може не бути. Без `noUncheckedIndexedAccess` (tsconfig.json
// не змінюємо) `rec[key]` і `xs[i]` мають тип `T`, тож перевірку на відсутність лінт вважає зайвою умовою, а tsc
// не вимагає. Ці функції кажуть правду типом: `T | undefined`.

/** Запис за рядковим ключем (id, недовірений ключ із сейва чи тесту) — або undefined. */
export function entryOf<T>(rec: Readonly<Record<string, T>>, key: string): T | undefined {
  return rec[key];
}

/** Елемент за індексом (зокрема поза межами й від'ємним — без загортання, як у `Array.prototype.at`) — або undefined. */
export function itemAt<T>(xs: readonly T[], i: number): T | undefined {
  return xs[i];
}
