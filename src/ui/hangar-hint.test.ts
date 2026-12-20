// п67.3 (ADR-0329, друга картка п. 2; аудит PR #1118): марна щогла і підказка ангара для машини зі щоглою
import { describe, expect, it } from 'vitest';
import { addFighter } from '../core/intercept';
import { createParty } from '../core/save';
import { hangarGain, mastUseless } from './hangar-hint';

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
