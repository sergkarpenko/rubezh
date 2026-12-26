// п67.3 (ADR-0329, друга картка п. 2; аудит PR #1118): марна щогла і підказка ангара для машини зі щоглою
import { describe, expect, it } from 'vitest';
import { PILOT_RANK_THRESHOLDS, addFighter, pilotSkills } from '../core/intercept';
import { createParty } from '../core/save';
import { hangarGain, hangarPending, mastUseless, moduleSlotFree, pendingRank } from './hangar-hint';

describe('п67.3: щогла в ангарі', () => {
  it('«Шпилі» й «Південний» за радара 4 — щогла нічого не додає; бічні ангари — додає', () => {
    const p = createParty(42);
    expect(mastUseless(p, 'north')).toBe(true);
    expect(mastUseless(p, 'south')).toBe(true);
    expect(mastUseless(p, 'west')).toBe(false);
    expect(mastUseless(p, 'east')).toBe(false);
  });

  it('перебазування машини зі щоглою в ангар з машиною без щогли — «сенсор +N», не «резерв»', () => {
    const p = createParty(42);
    addFighter(p.intercept, p.geo, 'west');
    addFighter(p.intercept, p.geo, 'east');
    const moving = p.intercept.fighters[2];
    expect(hangarGain(p, 'west', moving.id)?.text).toBe('резерв'); // без щогли — те саме кільце радіуса 2
    moving.system = 'mast';
    expect(hangarGain(p, 'west', moving.id)?.text).toMatch(/^сенсор \+\d+$/);
  });
});

// ADR-0362 п. 10, EARS 15
describe('число дій на «Ангарі»', () => {
  it('по одному на вільний слот, модуль до якого є на складі, і на пілота без навички; зайнятий слот не рахується', () => {
    const p = createParty(42);
    addFighter(p.intercept, p.geo, 'west');
    const [a, b] = p.intercept.fighters;
    expect(hangarPending(p)).toBe(0);
    Object.assign(p.workshop.store, { 'gun-module': 1, 'sensor-mast': 1, afterburner: 1 });
    expect(hangarPending(p)).toBe(4); // дві машини: гарматний слот і «система» — щогла й форсаж в одному слоті
    a!.gunModule = true;
    b!.system = 'mast';
    expect(hangarPending(p)).toBe(2);
    a!.pilot.downed = PILOT_RANK_THRESHOLDS[1]!;
    expect([pendingRank(a!), hangarPending(p)]).toEqual([1, 3]); // перша ★ — вибір уже чекає
    a!.pilot.downed = 99;
    expect(hangarPending(p)).toBe(3); // три звання без вибору — один пілот
    a!.pilot.skills = pilotSkills(a!.pilot);
    expect(hangarPending(p)).toBe(2);
    p.workshop.store = { ...p.workshop.store, 'gun-module': 0, 'sensor-mast': 0, afterburner: 0, medkit: 5 };
    expect(hangarPending(p)).toBe(0);
  });

  it('слот вільний: «система» — без щогли й форсажу', () => {
    const f = createParty(42).intercept.fighters[0]!;
    expect((['gun-module', 'armor-plates', 'sensor-mast', 'afterburner'] as const).map((id) => moduleSlotFree(f, id))).toEqual([
      true,
      true,
      true,
      true,
    ]);
    Object.assign(f, { armorPlates: true, system: 'afterburner' });
    expect((['gun-module', 'armor-plates', 'sensor-mast', 'afterburner'] as const).map((id) => moduleSlotFree(f, id))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });
});
