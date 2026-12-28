// п55.4г (Т.540, ADR-0301): словник журналу бою — ті самі ключі й параметри в обох мовах; рядок втрати мовою
// інтерфейсу українською дорівнює `lossLine` ядра; рядки подій бою й виводку англійською — без кирилиці.
import { afterEach, describe, expect, it } from 'vitest';
import { setLang, type Entry } from './i18n';
import { JOURNAL_UK } from './i18n/uk/journal';
import { JOURNAL_EN } from './i18n/en/journal';
import { lossLine, lossRecord, newCareer } from '../core/career';
import { makeUnit, type GameEvent } from '../core/combat';
import { battleEventText, broodLines, lossLineText } from './journal';

const CYR = /[Ѐ-ӿ]/;
const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const UK: Readonly<Record<string, Entry>> = JOURNAL_UK;
const EN: Readonly<Record<string, Entry>> = JOURNAL_EN;

afterEach(() => {
  setLang('uk');
});

describe('словник journal', () => {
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

  it('рядок втрати українською — як `lossLine` ядра для звань, місій і вбивств 0–25', () => {
    for (const xp of [0, 3, 8, 15, 40])
      for (const missions of [0, 1, 4, 10, 20])
        for (const kills of [0, 1, 2, 5, 11, 21, 25]) {
          const career = { ...newCareer(missions), xp, missions };
          const unit = makeUnit({ id: 's', side: 'player', pos: { x: 0, y: 0 }, kills });
          expect(lossLineText(lossRecord(unit, career))).toBe(lossLine(unit, career));
        }
  });

  it('англійською рядок втрати, рядки подій бою й виводку — без кирилиці', () => {
    setLang('en');
    const career = { ...newCareer(0), missions: 1 };
    const line = lossLineText(lossRecord(makeUnit({ id: 's', side: 'player', pos: { x: 0, y: 0 }, kills: 1 }), career));
    expect(line).toMatch(/^✝ Lost: recruit ‘[^‘’]+’ — 2 missions, 1 kill$/);
    expect(line).not.toMatch(CYR);
    const events = [
      { type: 'shot', shooterId: 'a', targetId: 'b', hit: false, damage: 0, mode: 'aimed' },
      { type: 'death', unitId: 'b' },
      { type: 'grenade', unitId: 'a', center: { x: 1, y: 2 }, hits: [] },
      { type: 'smoke_end' },
      { type: 'skylark', unitId: 'a', pos: { x: 1, y: 2 } },
      { type: 'skylark_end', pos: { x: 1, y: 2 } },
      { type: 'mole', unitId: 'a', pos: { x: 1, y: 2 } },
      { type: 'mole_lost', pos: { x: 1, y: 2 } },
      { type: 'grenade', unitId: 'a', center: { x: 1, y: 2 }, hits: [], mine: true },
      { type: 'trap_seen', unitId: 'a', pos: { x: 1, y: 2 } },
      { type: 'trap_seen', pos: { x: 1, y: 2 } },
      { type: 'grenade', unitId: 'rift-trap', center: { x: 1, y: 2 }, hits: [], trap: true },
      { type: 'trap_cleared', pos: { x: 1, y: 2 } },
    ] as unknown as GameEvent[];
    const texts = events.map((e) => battleEventText(e, (id) => (id === 'a' ? 'Olena' : 'Hound'))?.text);
    expect(texts).toEqual([
      'Olena → Hound (aimed): miss',
      '✝ Hound died',
      '✦ Olena throws a grenade at (1, 2): nobody in the area',
      '☁ The cloud has cleared',
      '⌖ Olena launches the Skylark over (1, 2)',
      '⌖ The Skylark is gone',
      '⊛ Olena deploys the Mole at (1, 2)',
      '⊛ The Mole is destroyed by a blast at (1, 2)',
      '⊛ The Mole explodes at (1, 2): nobody in the area',
      '◬ Olena spots a Rift Trap at (1, 2)',
      '◬ The Skylark spots a Rift Trap at (1, 2)',
      '◬ A Rift Trap goes off at (1, 2): nobody in the area',
      '◬ The Rift Trap is cleared',
    ]);
    const brood = broodLines([makeUnit({ id: 'x', side: 'alien', pos: { x: 0, y: 0 }, brood: 'ash', champion: true, maxHp: 12 })]);
    for (const l of brood) expect(l).not.toMatch(CYR);
  });
});
