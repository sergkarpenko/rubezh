// п69.4 (Т.663, ADR-0332 перелік п. 9, кандидатне 9): бот партії летить ланкою, коли в ангарі найближчої машини є друга
// боєготова, і ставить третю машину у вузол «Рубіж» (`north`) до №1; «Шпилі» вийшли — як для другої (`sensorRegion`).
import { describe, expect, it } from 'vitest';
import { createParty, type Party } from './save';
import type { Probe } from './geo';
import { addFighter, hangarPos } from './intercept';
import { BALANCED_POLICY } from './intercept-bot';
import { CAMPAIGN_POLICY, partyBotFleetStep, partyBotInterceptStep, sensorRegion, simulateParty } from './party-bot';

function probe(id: string, x: number, y: number): Probe {
  return { id, kind: 'розвідник', pos: { x, y }, target: { x, y }, detected: true, status: 'летить', landedTicksLeft: 8 };
}

// №1 і №2 — у вузлі, №3 — у «Промзоні»
function threeFighters(): Party {
  const p = createParty(42, 'норма');
  p.geo.probes = [];
  p.intercept.fighters[0].pos = hangarPos('north', p.geo);
  addFighter(p.intercept, p.geo, 'north');
  addFighter(p.intercept, p.geo, 'east');
  return p;
}

describe('п69.4: бот летить ланкою', () => {
  it('у ангарі найближчої дві боєготові — ланка; наступна ціль — машиною іншого ангара', () => {
    const p = threeFighters();
    p.geo.probes.push(probe('a', 9, 4), probe('b', 10, 4)); // обидві ближче до вузла
    partyBotInterceptStep(p, BALANCED_POLICY);
    const [f1, f2, f3] = p.intercept.fighters;
    expect([f1.status, f1.targetId, f1.wing]).toEqual(['погоня', 'a', 2]);
    expect([f2.status, f2.targetId, f2.wingOf]).toEqual(['погоня', 'a', 1]);
    expect([f3.status, f3.targetId, f3.wing]).toEqual(['погоня', 'b', undefined]); // ведений не лишився в списку боєготових
    expect(p.intercept.log.find((e) => e.type === 'intercept_start')).toMatchObject({ probeId: 'a', fighter: 1, wing: 2 });
  });

  it('друга машина ангара пошкоджена — летить одна, без ланки', () => {
    const p = threeFighters();
    p.intercept.fighters[1].hp = 1;
    p.econ.money = 0; // без ремонту — лишається пошкодженою на базі
    p.geo.probes.push(probe('a', 9, 4));
    partyBotInterceptStep(p, BALANCED_POLICY);
    const [f1, f2] = p.intercept.fighters;
    expect([f1.status, f1.wing, f2.status, f2.wingOf]).toEqual(['погоня', undefined, 'на базі', undefined]);
  });

  it('третя машина — у вузол «Рубіж» до №1; «Шпилі» вийшли — `sensorRegion`, як друга', () => {
    const p = createParty(42, 'норма');
    addFighter(p.intercept, p.geo, 'west'); // друга вже є
    p.econ.money = 5000;
    partyBotFleetStep(p, CAMPAIGN_POLICY);
    expect(p.workshop.queue[0]).toMatchObject({ id: 'interceptor', region: 'north' });
    const q = createParty(42, 'норма');
    addFighter(q.intercept, q.geo, 'west');
    q.campaign.regions.north.out = true;
    q.econ.money = 5000;
    const want = sensorRegion(q);
    partyBotFleetStep(q, CAMPAIGN_POLICY);
    expect(want).not.toBe('north');
    expect(q.workshop.queue[0]).toMatchObject({ id: 'interceptor', region: want });
    const m = createParty(42, 'норма'); // аудит PR #1139: №1 перенесено з вузла — третя без пари у вузлі не йде
    m.intercept.fighters[0].region = 'east';
    addFighter(m.intercept, m.geo, 'west');
    m.econ.money = 5000;
    const sensor = sensorRegion(m);
    partyBotFleetStep(m, CAMPAIGN_POLICY);
    expect(m.workshop.queue[0]).toMatchObject({ id: 'interceptor', region: sensor });
    const r = createParty(42, 'норма'); // друга — як до п69.4: `sensorRegion`
    r.econ.money = 5000;
    const second = sensorRegion(r);
    partyBotFleetStep(r, CAMPAIGN_POLICY);
    expect(r.workshop.queue[0]).toMatchObject({ id: 'interceptor', region: second });
  });

  it('партія кампанії сіду 10 «норма»: третя машина у вузлі, ланкою — частина боїв', () => {
    let wingEngage = 0;
    let cursor = 0;
    let last: Readonly<Party> | null = null;
    const r = simulateParty(10, 'норма', {
      policy: CAMPAIGN_POLICY,
      onTick: (p) => {
        last = p;
        for (const e of p.intercept.log.slice(cursor)) {
          if (e.type === 'intercept_engage' && e.wing !== undefined) wingEngage += 1;
        }
        cursor = p.intercept.log.length;
      },
    });
    const fin = last as unknown as Party;
    expect(fin.intercept.fighters.find((f) => f.id === 3)?.region).toBe('north');
    expect(wingEngage).toBeGreaterThan(0);
    expect(wingEngage).toBeLessThan(r.engagements);
  }, 30_000);
});
