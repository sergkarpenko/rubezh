// п53.3 (Т.504): доступ за ключем чи індексом, якого може не бути — тип `T | undefined` і поведінка без загортання.
import { describe, expect, it } from 'vitest';
import { entryOf, itemAt } from './lookup';

describe('lookup', () => {
  it('entryOf: запис за ключем або undefined', () => {
    const rec: Record<string, number> = { a: 1 };
    expect(entryOf(rec, 'a')).toBe(1);
    expect(entryOf(rec, 'b')).toBeUndefined();
  });

  it('itemAt: індекс поза межами й від’ємний — undefined, не загортання, як у Array.prototype.at', () => {
    const xs = ['x', 'y'];
    expect(itemAt(xs, 1)).toBe('y');
    expect(itemAt(xs, 2)).toBeUndefined();
    expect(itemAt(xs, -1)).toBeUndefined();
    expect(xs.at(-1)).toBe('y');
  });
});
