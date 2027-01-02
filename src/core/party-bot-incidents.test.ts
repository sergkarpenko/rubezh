// src/core/party-bot-incidents.test.ts
// п23.8 (ADR-0199; ADR-0192 п. 20, EARS 9): бот партії ходить на інциденти районів і обирає ангар
// нового перехоплювача з урахуванням сенсора.

import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_POLICY,
  DEFAULT_PARTY_POLICY,
  partyBotIncidentStep,
  sensorGain,
  sensorRegion,
  simulateParty,
  weakestRegion,
} from './party-bot';
import { addFighter } from './intercept';
import { createParty, type Party } from './save';
import { incidentBonus } from './economy';
import type { IncidentType } from './incidents';
import { REGION_IDS, type RegionId } from './regions';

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
  it('«Порятунок» виграно: врятовані цивільні — не евакуйовані бійці (228 (б))', () => {
    const p = createParty(42, 'норма');
    withIncident(p, 'порятунок', 'east');
    const info = partyBotIncidentStep(p, CAMPAIGN_POLICY);
    expect([info.outcome, info.evacuated]).toEqual(['перемога', 0]);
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
  // п25.6 (бот будує базу, ADR-0212): 11 з 11, перемога на 30-й (до п25.6 — 14 з 14, 34-та)
  // п26.2 (новий ШІ ворога, ADR-0214): 13 з 13 (виграно 12), перемога на 33-й
  // п26.4 (ситуації бою, ADR-0216): 11 з 11 (виграно 11), перемога на 31-й
  // п26.6 (фланг лише з укриття на «нормі», ADR-0218): 19 з 20 (виграно 17; 20-й — ще у вікні на мить перемоги), перемога на 44-й
  // п27.2 (вибір бота в сюжетних картках, ADR-0221): 12 з 12 (виграно 11), перемога на 32-й
  // п29.5 («Гніздо» з загрози 17, ADR-0239): 13 з 13 (виграно 12), перемога на 33-й
  // п30.4 (пари й нагорода, ADR-0249): 15 з 20 (виграно 13), пропущено 3 — другі з пар, перемога на 38-й
  // п32.4 (шлях бота з туманом, ADR-0263): 17 з 22 (виграно 15), пропущено 5 — другі з пар і ще у вікні, перемога на 39-й
  // п33.5 («Диверсія» в кампанії, Т.347): 15 з 20 (виграно 14), пропущено 3 — другі з пар (ще 2 у вікні), перемога на 38-й
  // п37.2 (розвідка бота партії й «Порятунок» без тупиків, ADR-0273): 15 з 20 (виграно 11), пропущено 3 — другі з пар (ще 2 у вікні), перемога на 38-й
  // п37.3 (модулі, «Гейзер», шашка бота, ADR-0273): 17 з 23 (виграно 11), пропущено 5 — другі з пар (ще 1 у вікні), перемога на 40-й
  // п37.4 (промінь, підривник, дозор в «Якорі» й «Ескорті», ADR-0273): 19 з 24 (виграно 12), пропущено 5, перемога на 42-й
  // п51.3 («Кур'єр Розриву» в кампанії, Т.488): 17 з 23 (виграно 13), пропущено 5, перемога на 40-й
  // п51.5 (бот полює на кур'єра, Т.490): 17 з 23 (виграно 10), пропущено 5, перемога на 40-й — кур'єра 23-ї доби вбито
  // і так, і так, а інший стан загону після бою змінив три пізніші бої («Ескорт» 31-ї і 37-ї, «Оборона» 33-ї)
  // п59.2 (пілоти й бронеплити бота, ADR-0314): 15 з 18 (виграно 10), пропущено 3, перемога на 36-й
  // п66.5 («Тир» I у плані бази бота, ADR-0327): 15 з 18 (виграно 12), пропущено 3, перемога на 36-й
  // п67.5 (третя машина, щогла й форсаж бота, ADR-0329): 19 з 24 (виграно 15), пропущено 5, перемога на 42-й
  // п69.4 (бот летить ланкою, ADR-0332): 19 з 24 (виграно 13), пропущено 5, перемога на 42-й
  // п70.3 (Ткач і «Ретранслятор», ADR-0333): 19 з 23 (виграно 14), пропущено 4, перемога на 42-й
  // п83.5 (міна в бота й пастки в місіях, ADR-0368): 19 з 23 (виграно 13), пропущено 4, перемога на 42-й
  // п84.4 (місія «Заслін» у грі, ADR-0372): 19 з 24 (виграно 14), пропущено 5, перемога на 42-й
  // #1384 («Грім» штурмовикові в бота, ADR-0374 п. 6): 19 з 24 (виграно 15), пропущено 5, перемога на 42-й
  it('партія з появою: бот кампанії йде на кожен інцидент, крім другого з пари (сід 7 «норма» — 19 з 24, пропущено 5, перемога на 42-й); без поля — усі пропущені', () => {
    const r = simulateParty(7, 'норма', { policy: CAMPAIGN_POLICY, incidents: true });
    expect([r.outcome, r.endDay, r.incidentsSpawned, r.incidentsLaunched, r.incidentsWon, r.incidentsMissed]).toEqual([
      'перемога',
      42,
      24,
      19,
      14,
      5,
    ]); // п90.4: виграно 15; п84.4: виграно 14; п82.5: виграно 14; п69.4: 19 з 24, виграно 13; п67.5: виграно 15; п66.5: 36-та, 15 з 18, виграно 12; п30.3 (доктрина, покровитель, угоди, ADR-0248): 38-ма, 15 з 16, виграно 14; п29.11 (бот з новим спорядженням, ADR-0245): 38-ма, 15 з 16 (16-й ще у вікні на мить перемоги), виграно 15; п29.9 (важка броня, ADR-0243): 34-та, 14 з 14, виграно 13 (п29.3 — 33-тя, 13 з 13, 12)
    const n = simulateParty(7, 'норма', { policy: { ...CAMPAIGN_POLICY, incidents: undefined }, incidents: true });
    // п25.6: 30-та → 33-тя; 13-й інцидент ще у вікні на мить перемоги — пропущено 12
    // п26.2: 36-та; пропущено всі 15
    // п26.4 (ситуації бою, ADR-0216): перемога на 43-й; пропущено всі 19
    // п26.6 (ADR-0218): перемога на 30-й; пропущено всі 11
    // п27.2 (ADR-0221): перемога на 32-й; 12-й інцидент ще у вікні на мить перемоги — пропущено 11
    // п29.2 (рій і підривник, ADR-0236): перемога на 38-й; 16-й інцидент ще у вікні на мить перемоги — пропущено 15
    // п29.9 (важка броня, ADR-0243): перемога на 37-й; пропущено всі 15
    // п29.11 (ADR-0245): перемога на 38-й; 16-й інцидент ще у вікні на мить перемоги — пропущено 15
    // п30.4 (ADR-0249): перемога на 38-й; 20 інцидентів (пари), два останні ще у вікні на мить перемоги — пропущено 18
    // п37.3 (ADR-0273): перемога на 42-й; пропущено всі 24
    // п59.2 (ADR-0314): перемога на 40-й; 23-й інцидент ще у вікні на мить перемоги — пропущено 22
    // п67.5 (ADR-0329): перемога на 42-й; пропущено всі 24
    // п70.3 (Ткач і «Ретранслятор», ADR-0333): «Ретранслятор» пари не має — 23 інциденти, пропущено всі
    // п83.5 (ADR-0368): перемога на 40-й; 22-й інцидент ще у вікні на мить перемоги — пропущено 21
    // п84.4 (ADR-0372): перемога на 40-й; 23-й інцидент ще у вікні на мить перемоги — пропущено 22
    expect([n.outcome, n.endDay, n.incidentsLaunched, n.incidentsMissed, n.incidentsSpawned]).toEqual(['перемога', 40, 0, 22, 23]);
  }, 30_000); // п26.4: дві партії (без поля — до 43-ї доби) — під покриттям у CI ≈ 10 с
  it('тік з місією зонда — без місії інциденту, навіть коли інцидент активний (231 (б), ADR-0199)', () => {
    const PROBE = new Set(['mission_won', 'mission_lost', 'mission_evacuated']);
    const INC = new Set(['incident_won', 'incident_lost']);
    let launched = 0;
    let probeTicks = 0;
    let skipped = 0; // тіки з місією зонда, у кінці яких інцидент лишився активним
    let both = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let cursor = 0;
      const r = simulateParty(seed, 'норма', {
        policy: CAMPAIGN_POLICY,
        incidents: true,
        maxDays: 3,
        onTick: (party) => {
          const fresh = party.geo.log.slice(cursor);
          cursor = party.geo.log.length;
          if (!fresh.some((e) => PROBE.has(e.type))) return;
          probeTicks += 1;
          if (fresh.some((e) => INC.has(e.type))) both += 1;
          if (party.campaign.incidents.list.length > 0) skipped += 1;
        },
      });
      launched += r.incidentsLaunched;
    }
    expect(launched).toBeGreaterThan(0);
    expect(probeTicks).toBeGreaterThan(0);
    expect(skipped).toBeGreaterThan(0); // у тіку з місією зонда інцидент лишився активним
    expect(both).toBe(0);
  });
  it('без появи інцидентів поле політики нічого не міняє — партія байт-у-байт', () => {
    const a = simulateParty(7, 'норма', { policy: CAMPAIGN_POLICY, maxDays: 15 });
    const b = simulateParty(7, 'норма', { policy: { ...CAMPAIGN_POLICY, incidents: undefined }, maxDays: 15 });
    expect(JSON.stringify(a)).toBe(JSON.stringify({ ...b, policy: a.policy }));
    expect(a.incidentsSpawned).toBe(0);
  });
});

describe('п23.8: ангар нового перехоплювача з урахуванням сенсора', () => {
  it('нові клітинки сенсора — поза радаром вузла (4, з бонусом «Шпилів» 5): Порт 15, Промзона 10, Шпилі й Нетрі 0', () => {
    const p = createParty(42, 'норма');
    expect(REGION_IDS.map((r) => sensorGain(p, r))).toEqual([15, 0, 10, 0]);
    p.research.completed.push('gate-bearing'); // радар 7 — Промзона теж нічого нового
    expect(REGION_IDS.map((r) => sensorGain(p, r))).toEqual([5, 0, 0, 0]);
  });
  it('«Шпилі» чи «Нетрі» з найнижчою довірою — ангар там нового покриття не дає: обрано район з новими клітинками', () => {
    const p = createParty(42, 'норма');
    p.campaign.regions.north.trust = 40;
    expect(weakestRegion(p)).toBe('north');
    expect(sensorRegion(p)).toBe('west');
    p.campaign.regions.south.trust = 10;
    expect(weakestRegion(p)).toBe('south');
    expect(sensorRegion(p)).toBe('west');
    p.campaign.regions.east.trust = 60;
    expect(sensorRegion(p)).toBe('east'); // серед районів з новими клітинками — найнижча довіра
  });
  it('районів з новим покриттям немає — як weakestRegion', () => {
    const p = createParty(42, 'норма');
    p.research.completed.push('gate-bearing');
    addFighter(p.intercept, p.geo, 'west');
    expect(REGION_IDS.map((r) => sensorGain(p, r))).toEqual([0, 0, 0, 0]); // Порт уже з перехоплювачем
    expect(sensorRegion(p)).toBe(weakestRegion(p));
  });
});
