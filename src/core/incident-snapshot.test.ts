// #770 (беклог 228 (г)): тест-знімок місії інциденту без цивільних і якоря — «Порятунок» і «Якір» мають ту саму
// основу бою п23.4 (мапа району, загін, вороги, бойовий RNG), цивільні й якір — лише додані юніти (п23.5, ADR-0196).
// Еталон — FNV-1a основи, виміряний на `main` `f03d6b0`; зміна генерації такої місії валить тест (оновлювати — лише
// разом із рішенням, що змінило генерацію: нові числа — з повідомлення про падіння, «Received»). Нове поле юніта теж
// змінює знімок — це навмисно: основа бою — уся серіалізація юнітів.
import { describe, expect, it } from 'vitest';
import { createGeoGame } from './geo';
import type { IncidentType, IncidentsState } from './incidents';
import { createIncidentMission, textSeed } from './mission';
import { REGION_IDS, type RegionId } from './regions';

function base(type: IncidentType, seed: number, region: RegionId, threat: number): string {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  const incidents: IncidentsState = {
    list: [{ id: 'incident' + seed, type, region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
    nextId: seed + 1,
    day: 1,
  };
  const m = createIncidentMission(geo, incidents, 'incident' + seed, { threat });
  const s = m.state;
  const units = s.units.filter((u) => !u.civilian && !u.anchor);
  const blocked = [...s.map.blocked].sort();
  return JSON.stringify([s.map.width, s.map.height, blocked, units, s.rng(), s.rng(), m.briefing.aliens]);
}

const CASES = REGION_IDS.flatMap((region) => [3, 11].flatMap((seed) => [0, 30].map((threat) => ({ region, seed, threat }))));

describe('#770: місія інциденту без цивільних і якоря — знімок основи п23.4', () => {
  it('«Порятунок» і «Якір» без доданих юнітів — та сама основа', () => {
    for (const c of CASES) expect(base('порятунок', c.seed, c.region, c.threat)).toBe(base('якір', c.seed, c.region, c.threat));
  });

  it('основа — байт у байт як на еталоні', () => {
    const got = CASES.map((c) => textSeed(base('якір', c.seed, c.region, c.threat)));
    // п70.3 (Т.668, ADR-0333 п. 13): кожен другий — загроза 30, у пулі Ткач — нові; загроза 0 — без змін
    expect(got).toEqual([
      419063416, 375970234, 3822899849, 1536123247, 1674297610, 1715812536, 1182277962, 2917737930, 3053609100, 458944060, 2382125888,
      4007065874, 3807187527, 1457398465, 533931485, 2705719497,
    ]);
  });
});
