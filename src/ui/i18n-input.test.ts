// п55.4д (Т.541, ADR-0301): словник підказок вводу бою (`input`) — ті самі ключі й параметри в обох мовах;
// англійською — без кирилиці, і дієслово за родом не змінюється (`.m` = `.f`); українською `.m` і `.f`
// різняться лише дієсловом.
import { describe, expect, it } from 'vitest';
import type { Entry } from './i18n';
import { INPUT_UK } from './i18n/uk/input';
import { INPUT_EN } from './i18n/en/input';

const CYR = /[Ѐ-ӿ]/;
const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const UK: Readonly<Record<string, Entry>> = INPUT_UK;
const EN: Readonly<Record<string, Entry>> = INPUT_EN;

describe('словник input', () => {
  it('ті самі ключі; en — непорожні рядки без кирилиці з тими самими {параметрами}; без «"», «<», «>», «&»', () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(UK).sort());
    for (const [k, v] of Object.entries(EN)) {
      const u = UK[k]!;
      expect(typeof v, k).toBe(typeof u);
      for (const s of forms(v)) {
        expect(s, k).not.toBe('');
        expect(s, k).not.toMatch(CYR);
        expect(params(s), k).toEqual(params(forms(u)[0]!));
      }
      for (const s of [...forms(v), ...forms(u)]) expect(s, k).not.toMatch(/["<>&]/);
    }
  });

  it('рід: у кожного `.m` є `.f`; en — однакові, uk — різні', () => {
    const male = Object.keys(UK).filter((k) => k.endsWith('.m'));
    expect(male.length).toBeGreaterThan(0);
    for (const m of male) {
      const f = m.slice(0, -2) + '.f';
      expect(EN[f], f).toBe(EN[m]);
      expect(UK[f], f).not.toBe(UK[m]);
    }
  });
});
