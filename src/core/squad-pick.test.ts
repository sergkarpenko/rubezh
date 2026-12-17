// п58.2 (Т.569, ADR-0307 п. 2, 6; EARS 4, 6, 6а, 6б): пам'ять вибору загону — chosenSquad і поле roster.pick у сейві v8.
import { describe, expect, it } from 'vitest';
import { chosenSquad, chosenSquadSize, missionRisksBankruptcy, missionSquad, type Roster } from './squad';
import { createParty, deserializeParty, serializeParty } from './save';
import { createAssault } from './assault';

const ids = (r: Roster, size: number): string[] => chosenSquad(r, size).map((s) => s.id);
const roster = (): Roster => createParty(42).roster;

describe('chosenSquad (ADR-0307 п. 2)', () => {
  it('без вибору (поля немає чи порожнє) — той самий загін, що missionSquad (EARS 4)', () => {
    const r = roster();
    for (const size of [1, 3, 4, 5]) expect(chosenSquad(r, size)).toEqual(missionSquad(r, size));
    r.pick = [];
    expect(chosenSquad(r, 3)).toEqual(missionSquad(r, 3));
  });

  it('обрані — у порядку ростеру, стільки, скільки обрано (менше за ліміт — теж)', () => {
    const r = roster();
    const [a, b, c, d, e] = r.soldiers.map((s) => s.id);
    r.pick = [e, b];
    expect(ids(r, 3)).toEqual([b, e]);
    r.pick = [d, a, c];
    expect(ids(r, 3)).toEqual([a, c, d]);
    expect(ids(r, 5)).toEqual([a, c, d]); // ліміт зріс — загін той самий, гравець додає сам
    r.pick = [a, b, c, d, e];
    expect(ids(r, 4)).toEqual([a, b, c, d]); // ліміт менший за вибір — не більше ліміту
  });

  it('вибулих (поранених, загиблих) заміщують перші вільні боєготові згори ростеру (EARS 6а)', () => {
    const r = roster();
    const [a, b, c, d, e, f] = r.soldiers.map((s) => s.id);
    r.pick = [c, e, f];
    r.hospital[e] = 4; // поранений
    r.soldiers = r.soldiers.filter((s) => s.id !== f); // загиблий
    expect(ids(r, 5)).toEqual([a, b, c]);
    r.hospital[a] = 2;
    expect(ids(r, 5)).toEqual([b, c, d]);
  });

  it('боєготових менше, ніж обрано, — скільки є; нікого — та сама помилка, що missionSquad', () => {
    const r = roster();
    r.pick = r.soldiers.slice(0, 3).map((s) => s.id);
    for (const s of r.soldiers.slice(1)) r.hospital[s.id] = 3;
    expect(ids(r, 3)).toEqual([r.soldiers[0].id]);
    r.hospital[r.soldiers[0].id] = 3;
    expect(() => chosenSquad(r, 3)).toThrow();
    expect(chosenSquadSize(r, 3)).toBe(0);
  });

  it('вороги й попередження — за обраним загоном (EARS 6б, ADR-0190): 4 з 5 — на одного ворога менше', () => {
    const p = createParty(42);
    p.campaign.assaultPending = true;
    const full = missionSquad(p.roster, 5);
    p.roster.pick = full.slice(0, 4).map((s) => s.id);
    const four = chosenSquad(p.roster, 5);
    expect(four).toHaveLength(4);
    expect(chosenSquadSize(p.roster, 5)).toBe(4);
    const a = createAssault(p, { squad: full });
    const b = createAssault(p, { squad: four });
    const enemies = (m: typeof a): number => m.state.units.filter((u) => u.side === 'alien').length;
    expect(enemies(a) - enemies(b)).toBe(1);
    // попередження: боєготових 6, у бій — 4 — не останній загін
    expect(missionRisksBankruptcy({ ...p.econ, money: 0 }, p.roster, chosenSquadSize(p.roster, 5))).toBe(false);
  });
});

describe('roster.pick у сейві v8 (ADR-0307 п. 6; EARS 6)', () => {
  it('без вибору — поля в сейві немає, завантаження — без поля', () => {
    const p = createParty(42);
    const text = serializeParty(p, 'T0');
    expect(text).not.toContain('"pick"');
    expect(deserializeParty(text).roster.pick).toBeUndefined();
  });

  it('круговий прохід: той самий вибір і той самий рядок; повтори id прибрано', () => {
    const p = createParty(42);
    const [a, , c] = p.roster.soldiers.map((s) => s.id);
    p.roster.pick = [c, a, c];
    const text = serializeParty(p, 'T0');
    const back = deserializeParty(text);
    expect(back.roster.pick).toEqual([c, a]);
    expect(serializeParty(back, 'T0')).toBe(text);
    expect(chosenSquad(back.roster, 5).map((s) => s.id)).toEqual([a, c]);
  });

  it("загиблий у пам'яті вибору: після сейва й завантаження — той самий загін (аудит PR #993)", () => {
    const p = createParty(42);
    const [a, b, c, d] = p.roster.soldiers.map((s) => s.id);
    p.roster.pick = [a, b, c];
    p.roster.soldiers = p.roster.soldiers.filter((s) => s.id !== c); // загинув у бою
    expect(ids(p.roster, 3)).toEqual([a, b, d]);
    const back = deserializeParty(serializeParty(p, 'T0'));
    expect(ids(back.roster, 3)).toEqual([a, b, d]);
    // загинули всі обрані — однаково до і після сейва
    p.roster.pick = [c, 'нема'];
    const before = ids(p.roster, 3);
    expect(before).toHaveLength(2);
    expect(ids(deserializeParty(serializeParty(p, 'T0')).roster, 3)).toEqual(before);
  });

  it('поле не масив рядків — сейв пошкоджено', () => {
    const data = JSON.parse(serializeParty(createParty(42), 'T0')) as { state: { roster: { pick: unknown } } };
    for (const bad of [3, 'а', [1], {}]) {
      data.state.roster.pick = bad;
      expect(() => deserializeParty(JSON.stringify(data))).toThrow('ростер');
    }
  });
});
