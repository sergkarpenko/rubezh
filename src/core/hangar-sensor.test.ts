import { describe, expect, it } from 'vitest';
import { createParty, type Party } from './save';
import { addFighter } from './intercept';
import { REGION_IDS } from './regions';
import { sensorGain } from './party-bot';
import { fighterReserve, hangarSensorGain, hangarZone } from './hangar-sensor';
import { radarRange } from './research';
import { sensorRadar } from './base';

const nodeRadar = (p: Party): number => sensorRadar(radarRange(p.research, p.campaign.regions), p.base);

// #1109: підказка гравцеві про ангар — те саме правило, що бот (sensorGain, п23.8)
describe('#1109: сенсор ангара й резерв', () => {
  it('нові клітинки — як у бота: Порт 15, Шпилі 0, Промзона 10, Нетрі 0 (ангар (8, 7) усередині радара вузла)', () => {
    const p = createParty(42, 'норма');
    const radar = nodeRadar(p); // 5 — бонус «Шпилів» на старті
    expect(REGION_IDS.map((r) => hangarSensorGain(p.intercept.fighters, p.geo, radar, r))).toEqual([15, 0, 10, 0]);
    expect(REGION_IDS.map((r) => sensorGain(p, r))).toEqual([15, 0, 10, 0]);
    expect(REGION_IDS.map((r) => hangarZone(p.geo, radar, r))).toEqual(['west', 'node', 'east', 'node']);
  });
  it('друга машина в зоні — резерв, перша — ні, навіть у радарі вузла', () => {
    const p = createParty(42, 'норма');
    const radar = nodeRadar(p);
    addFighter(p.intercept, p.geo, 'west'); // №2
    addFighter(p.intercept, p.geo, 'south'); // №3 — друга в радарі вузла після №1 у «Шпилях»
    const fs = p.intercept.fighters;
    expect(fs.map((f) => fighterReserve(fs, p.geo, radar, f.id))).toEqual([false, false, true]);
    expect(hangarSensorGain(fs, p.geo, radar, 'west')).toBe(0); // Порт уже бачить №2
    expect(
      hangarSensorGain(
        fs.filter((f) => f.id !== 2),
        p.geo,
        radar,
        'west'
      )
    ).toBe(15); // перебазування №2 — без її сенсора
    expect(fighterReserve(fs, p.geo, radar, 99)).toBe(false);
  });
  it('дві машини в одному ангарі з сенсором — резерв друга за id', () => {
    const p = createParty(42, 'норма');
    const radar = nodeRadar(p);
    addFighter(p.intercept, p.geo, 'east');
    addFighter(p.intercept, p.geo, 'east');
    const fs = p.intercept.fighters;
    expect(fs.map((f) => fighterReserve(fs, p.geo, radar, f.id))).toEqual([false, false, true]);
  });
});
