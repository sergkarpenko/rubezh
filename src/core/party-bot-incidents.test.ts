// src/core/party-bot-incidents.test.ts
// п23.8 (ADR-0199; ADR-0192 п. 20, EARS 9): бот партії ходить на інциденти районів і обирає ангар
// нового перехоплювача з урахуванням сенсора.

import { describe, expect, it } from 'vitest';
import { CAMPAIGN_POLICY, DEFAULT_PARTY_POLICY, partyBotIncidentStep, sensorRegion, simulateParty, weakestRegion } from './party-bot';
import { createParty, type Party } from './save';
import { incidentBonus } from './economy';
import type { IncidentType } from './incidents';
import type { RegionId } from './regions';

function withIncident(p: Party, type: IncidentType, region: RegionId, ticksLeft = 24): string {
  const id = 'incident' + p.campaign.incidents.nextId++;
  const m = p.geo.minute;
  p.campaign.incidents.list.push({ id, type, region, pos: { x: 1, y: 4 }, spawnedAt: m, expiresAt: m + ticksLeft * 30 });
  return id;
}

describe('п23.8: місія інциденту бот-гравцем', () => {
  it('без поля політики incidents — нічого; з ним — місія, інцидент зник, подія результату в журналі', () => {
    const p = createParty(42, 'норма');
    withIncident(p, 'порятунок', 'east');
    expect(partyBotIncidentStep(p, DEFAULT_PARTY_POLICY).launched).toBe(false);
    expect(p.campaign.incidents.list).toHaveLength(1);
    const money = p.econ.money;
    const info = partyBotIncidentStep(p, CAMPAIGN_POLICY);
    expect(info.launched).toBe(true);
    expect(p.campaign.incidents.list).toHaveLength(0);
    const last = p.geo.log[p.geo.log.length - 1];
    expect(['incident_won', 'incident_lost', 'incident_missed']).toContain(last.type);
    if (info.outcome === 'перемога') expect(p.econ.money).toBe(money + incidentBonus('норма'));
    else expect(p.econ.money).toBe(money);
  });
  it('ціль — інцидент з найближчим кінцем вікна', () => {
    const p = createParty(42, 'норма');
    withIncident(p, 'порятунок', 'east', 20);
    const soon = withIncident(p, 'якір', 'south', 6);
    partyBotIncidentStep(p, CAMPAIGN_POLICY);
    expect(p.campaign.incidents.list.map((i) => i.id)).not.toContain(soon);
    expect(p.campaign.incidents.list).toHaveLength(1);
  });
  it('неповний загін або ризик банкрутства — не йде', () => {
    const p = createParty(42, 'норма');
    withIncident(p, 'якір', 'west');
    for (const s of p.roster.soldiers.slice(1)) p.roster.hospital[s.id] = 10;
    expect(partyBotIncidentStep(p, CAMPAIGN_POLICY).launched).toBe(false);
    const q = createParty(42, 'норма');
    withIncident(q, 'якір', 'west');
    for (const s of q.roster.soldiers.slice(3)) q.roster.hospital[s.id] = 10; // боєготових — рівно загін
    q.econ.money = 0; // останній загін без кредитів на найм (ADR-0089)
    expect(partyBotIncidentStep(q, CAMPAIGN_POLICY).launched).toBe(false);
    expect(q.campaign.incidents.list).toHaveLength(1);
  });
  it('партія з появою: бот кампанії йде на кожен інцидент (сід 7 «норма» — 14 з 14, перемога на 34-й); без поля — усі пропущені', () => {
    const r = simulateParty(7, 'норма', { policy: CAMPAIGN_POLICY, incidents: true });
    expect([r.outcome, r.endDay, r.incidentsSpawned, r.incidentsLaunched, r.incidentsWon, r.incidentsMissed]).toEqual([
      'перемога',
      34,
      14,
      14,
      14,
      0,
    ]);
    const n = simulateParty(7, 'норма', { policy: { ...CAMPAIGN_POLICY, incidents: undefined }, incidents: true });
    expect([n.outcome, n.endDay, n.incidentsLaunched, n.incidentsMissed]).toEqual(['перемога', 30, 0, n.incidentsSpawned]);
  });
  it('без появи інцидентів поле політики нічого не міняє — партія байт-у-байт', () => {
    const a = simulateParty(7, 'норма', { policy: CAMPAIGN_POLICY, maxDays: 15 });
    const b = simulateParty(7, 'норма', { policy: { ...CAMPAIGN_POLICY, incidents: undefined }, maxDays: 15 });
    expect(JSON.stringify(a)).toBe(JSON.stringify({ ...b, policy: a.policy }));
    expect(a.incidentsSpawned).toBe(0);
  });
});

describe('п23.8: ангар нового перехоплювача з урахуванням сенсора', () => {
  it('«Шпилі» з найнижчою довірою — ангар там нового покриття не дає: обрано район без перехоплювача', () => {
    const p = createParty(42, 'норма');
    p.campaign.regions.north.trust = 40;
    expect(weakestRegion(p)).toBe('north');
    expect(sensorRegion(p)).toBe('west');
    p.campaign.regions.south.trust = 60;
    expect(sensorRegion(p)).toBe('south'); // серед нових — найнижча довіра
  });
  it('районів з новим покриттям немає — як weakestRegion', () => {
    const p = createParty(42, 'норма');
    for (const id of ['west', 'east', 'south'] as const) p.campaign.regions[id] = { trust: 0, out: true };
    expect(sensorRegion(p)).toBe(weakestRegion(p));
    expect(sensorRegion(p)).toBe('north');
  });
});
