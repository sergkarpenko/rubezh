// п62.5 (Т.610, ADR-0322 п. 6–7): звук раунду й репліка пілота на полі перехоплення — чисті функції.
import { describe, expect, it } from 'vitest';
import { airBarkEvent, airBarkKey, airCues } from './air-voice';
import type { RoundEvent } from './air-fx';
import { t, type Key } from './i18n';

const round = (o: Partial<RoundEvent> = {}): RoundEvent => ({
  type: 'intercept_round',
  round: 1,
  choice: 'далека',
  fighterHit: false,
  fighterDamage: 0,
  probeHit: false,
  probeDamage: 0,
  minute: 0,
  ...o,
});
const HIT = { fighterHit: true, fighterDamage: 2 };
const HURT = { probeHit: true, probeDamage: 1 };

describe('репліка пілота: подія за пріоритетом збив > поранений > влучив > промах, відступ — своя', () => {
  it('подія раунду', () => {
    expect(airBarkEvent(round(), null)).toBe('miss');
    expect(airBarkEvent(round(HIT), null)).toBe('hit');
    expect(airBarkEvent(round({ ...HIT, ...HURT }), null)).toBe('hurt');
    expect(airBarkEvent(round(HURT), 'damaged')).toBe('hurt');
    expect(airBarkEvent(round({ ...HIT, ...HURT }), 'shot')).toBe('down');
    expect(airBarkEvent(round({ choice: 'відступ' }), 'retreat')).toBe('retreat');
  });

  it('варіант — від сіду, раунду й машини; той самий вхід — той самий рядок; є текст у словнику', () => {
    const e = round(HIT);
    expect(airBarkKey(5, 1, e, null)).toBe(airBarkKey(5, 1, e, null));
    expect(airBarkKey(5, 1, e, null)).toMatch(/^bark\.air\.hit\.[0-2]$/);
    const seen = new Set<Key>();
    for (let seed = 0; seed < 60; seed++)
      for (const id of [1, 2]) for (const r of [1, 2, 3]) seen.add(airBarkKey(seed, id, round({ ...HIT, round: r }), null));
    expect([...seen].sort()).toEqual(['bark.air.hit.0', 'bark.air.hit.1', 'bark.air.hit.2']); // усі три варіанти трапляються
    for (const ev of ['hit', 'miss', 'hurt', 'down', 'retreat'])
      for (const v of [0, 1, 2]) expect(t(`bark.air.${ev}.${v}` as Key)).not.toMatch(/^bark\./);
  });
});

describe('звук раунду: один на подію, у мить свого ефекту', () => {
  it('постріл машини — shot-auto; влучання — hit (у зонд 0,3 с, у машину 0,6 с)', () => {
    expect(airCues(round(), null)).toEqual([{ sound: 'shot-auto', at: 0 }]);
    expect(airCues(round({ ...HIT, ...HURT }), null)).toEqual([
      { sound: 'shot-auto', at: 0 },
      { sound: 'hit', at: 300 },
      { sound: 'hit', at: 600 },
    ]);
  });
  it('збиття — hit у мить влучання і barrel разом з вибухом зонда; відступ — launch', () => {
    expect(airCues(round(HIT), 'shot')).toEqual([
      { sound: 'shot-auto', at: 0 },
      { sound: 'hit', at: 300 },
      { sound: 'barrel', at: 600 },
    ]);
    expect(airCues(round({ choice: 'відступ' }), 'retreat')).toEqual([{ sound: 'launch', at: 0 }]);
  });
  it('п69.3: влучання веденого — hit о 0,45 с; промах веденого — без звуку', () => {
    expect(airCues(round({ wingHit: true, wingDamage: 1 }), null)).toEqual([
      { sound: 'shot-auto', at: 0 },
      { sound: 'hit', at: 450 },
    ]);
    expect(airCues(round({ wingHit: false, wingDamage: 0 }), null)).toEqual([{ sound: 'shot-auto', at: 0 }]);
  });
});
