// src/core/incident-dilemmas.test.ts
// п30.4 (ADR-0249; ADR-0246 п. 14–15, EARS 5–6): дилеми інцидентів — парний інцидент (1 з 4 появ, коли активних немає;
// старт одного закриває другий як пропущений) і нагорода, обрана на старті місії («премія», «довіра» +20, «трофеї» ×2).

import { describe, expect, it } from 'vitest';
import {
  INCIDENT_REWARDS,
  INCIDENT_WINDOW_MINUTES,
  PAIR_CHANCE,
  REWARD_TROPHY_MULT,
  completeIncident,
  createIncidents,
  incidentsTick,
  rewardPremium,
  rewardTrophyMult,
  rollIncident,
  startIncident,
  type IncidentReward,
  type IncidentsState,
} from './incidents';
import {
  REGION_IDS,
  TRUST_INCIDENT_LOST,
  TRUST_INCIDENT_REWARD,
  TRUST_INCIDENT_WON,
  createRegions,
  trustDelta,
  type RegionId,
} from './regions';
import type { GeoEvent } from './geo';
import { campaignTick } from './campaign';
import { incidentBonus } from './economy';
import { CAMPAIGN_POLICY, botIncidentReward, partyBotIncidentStep } from './party-bot';
import { createParty, deserializeParty, serializeParty, type Party } from './save';

// аудит PR #625 (1): сід, на якому бот виграє «Порятунок» пари withPair (Порт — нижчий порядок переліку)
const WIN_SEED = 42;
const tick = (p: Party): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);

// Перша доба (з 2-ї), на якій сід seed дає пару за повного міста.
function pairDay(seed: number): number {
  for (let d = 2; d < 400; d++) if (rollIncident(seed, d, createRegions(), false, true)?.second) return d;
  throw new Error('пари немає');
}

function withPair(p: Party, a: RegionId = 'west', b: RegionId = 'south'): [string, string] {
  const s = p.campaign.incidents;
  const m = p.geo.minute;
  const ids: [string, string] = ['incident' + s.nextId, 'incident' + (s.nextId + 1)];
  s.nextId += 2;
  s.list.push(
    { id: ids[0], type: 'порятунок', region: a, pos: { x: 1, y: 4 }, spawnedAt: m, expiresAt: m + INCIDENT_WINDOW_MINUTES, pair: ids[1] },
    { id: ids[1], type: 'якір', region: b, pos: posIn(b), spawnedAt: m, expiresAt: m + INCIDENT_WINDOW_MINUTES, pair: ids[0] }
  );
  return ids;
}

// Клітинка району — з розіграшу (клітинки районів не вгадувати руками).
function posIn(region: RegionId): { x: number; y: number } {
  for (let d = 2; d < 400; d++) {
    const r = rollIncident(7, d, createRegions());
    if (r?.region === region) return r.pos;
  }
  throw new Error('немає клітинки');
}

describe('п30.4: парний інцидент (EARS 5)', () => {
  it('розіграш з парою: перший інцидент — той самий, що й без пари; другий — інший район, без «Гнізда»', () => {
    let pairs = 0;
    let spawns = 0;
    for (let d = 2; d < 402; d++) {
      const one = rollIncident(11, d, createRegions(), true);
      const two = rollIncident(11, d, createRegions(), true, true);
      if (one === null) {
        expect(two).toBeNull();
        continue;
      }
      spawns += 1;
      const { second, ...first } = two!;
      expect(first).toEqual(one);
      if (second === undefined) continue;
      pairs += 1;
      expect(second.region).not.toBe(one.region);
      expect(second.type).not.toBe('гніздо');
    }
    // 1 з 4 появ (PAIR_CHANCE) — у межах шуму на ≈ 200 появах
    expect(pairs / spawns).toBeGreaterThan(PAIR_CHANCE - 0.1);
    expect(pairs / spawns).toBeLessThan(PAIR_CHANCE + 0.1);
  });

  it('пари немає, коли відкритий лише один район', () => {
    const regions = createRegions();
    for (const id of REGION_IDS.slice(1)) regions[id] = { trust: 0, out: true };
    for (let d = 2; d < 200; d++) expect(rollIncident(7, d, regions, false, true)?.second).toBeUndefined();
  });

  it('тік: пара — два інциденти зі спільним вікном і взаємними посиланнями; з активним інцидентом — пари немає', () => {
    const d = pairDay(7);
    const s: IncidentsState = { ...createIncidents(), day: d - 1 };
    const log: GeoEvent[] = [];
    incidentsTick(s, log, createRegions(), 7, (d - 1) * 1440, d);
    expect(s.list).toHaveLength(2);
    const [a, b] = s.list;
    expect(a.pair).toBe(b.id);
    expect(b.pair).toBe(a.id);
    expect(a.expiresAt).toBe(b.expiresAt);
    expect(a.region).not.toBe(b.region);
    expect(log.filter((e) => e.type === 'incident_spawned').map((e) => ('pair' in e ? e.pair : null))).toEqual([b.id, a.id]);
    // той самий день з активним інцидентом — лише один, без пари
    const busy: IncidentsState = { ...createIncidents(), day: d - 1 };
    busy.list.push({ ...a, id: 'incident9', pair: undefined, expiresAt: (d + 5) * 1440 });
    busy.nextId = 10;
    delete busy.list[0].pair;
    incidentsTick(busy, [], createRegions(), 7, (d - 1) * 1440, d);
    expect(busy.list).toHaveLength(2);
    expect(busy.list.every((i) => i.pair === undefined)).toBe(true);
  });

  it('старт одного з пари закриває другий як пропущений: довіра там −15, з покровителем в іншому районі −23', () => {
    const p = createParty(7);
    const [a, b] = withPair(p);
    expect(startIncident(p.campaign.incidents, p.geo.log, a, p.geo.minute)).toBe(b);
    expect(p.campaign.incidents.list.map((i) => i.id)).toEqual([a]);
    expect(p.campaign.incidents.list[0].pair).toBeUndefined();
    expect(p.geo.log.at(-1)).toEqual({ type: 'incident_missed', incidentId: b, region: 'south', paired: true, minute: p.geo.minute });
    tick(p);
    expect(p.campaign.regions.south.trust).toBe(100 + TRUST_INCIDENT_LOST);
    // покровитель — Порт: втрата Нетрів ×1,5
    const q = createParty(7);
    q.campaign.regions.west.patron = true;
    const [c] = withPair(q);
    startIncident(q.campaign.incidents, q.geo.log, c, q.geo.minute);
    tick(q);
    expect(q.campaign.regions.south.trust).toBe(77);
  });

  it('старт без пари — нічого не закриває; невідомий інцидент — помилка', () => {
    const p = createParty(7);
    const [a, b] = withPair(p);
    p.campaign.incidents.list = p.campaign.incidents.list.filter((i) => i.id === a); // партнер уже минув
    expect(startIncident(p.campaign.incidents, p.geo.log, a, 0)).toBeNull();
    expect(startIncident(p.campaign.incidents, p.geo.log, a, 0)).toBeNull();
    expect(p.geo.log).toHaveLength(0);
    expect(() => startIncident(p.campaign.incidents, p.geo.log, b, 0)).toThrow('Невідомий інцидент');
  });

  it('пара, яку не почали, — обидва пропущено вікном (−15 у кожному районі)', () => {
    const p = createParty(7);
    withPair(p);
    p.geo.minute += INCIDENT_WINDOW_MINUTES;
    tick(p);
    expect(p.campaign.incidents.list).toHaveLength(0);
    expect(p.campaign.regions.west.trust).toBe(85);
    expect(p.campaign.regions.south.trust).toBe(85);
  });
});

describe('п30.4: нагорода за інцидент (EARS 5)', () => {
  it('три нагороди в порядку кнопок; премія — лише «премія» (і без нагороди); трофеї ×2 — лише «трофеї»', () => {
    expect(INCIDENT_REWARDS).toEqual(['премія', 'довіра', 'трофеї']);
    expect([undefined, ...INCIDENT_REWARDS].map((r) => rewardPremium(r))).toEqual([true, true, false, false]);
    expect([undefined, ...INCIDENT_REWARDS].map((r) => rewardTrophyMult(r))).toEqual([1, 1, 1, REWARD_TROPHY_MULT]);
  });

  it('довіра за перемогу: «довіра» — +20, решта — +10; нагорода — у події перемоги', () => {
    const won = (reward?: IncidentReward): number => {
      const s = createIncidents();
      s.list.push({ id: 'incident1', type: 'якір', region: 'east', pos: posIn('east'), spawnedAt: 0, expiresAt: INCIDENT_WINDOW_MINUTES });
      const log: GeoEvent[] = [];
      completeIncident(s, log, 'incident1', 'перемога', 10, reward);
      expect('reward' in log[0] ? log[0].reward : undefined).toBe(reward);
      return trustDelta(log, 0)!.delta;
    };
    expect(won()).toBe(TRUST_INCIDENT_WON);
    expect(won('премія')).toBe(TRUST_INCIDENT_WON);
    expect(won('довіра')).toBe(TRUST_INCIDENT_REWARD);
    expect(won('трофеї')).toBe(TRUST_INCIDENT_WON);
  });

  it('поразка з нагородою — довіра −15, нагороди в події немає', () => {
    const s = createIncidents();
    s.list.push({ id: 'incident1', type: 'якір', region: 'east', pos: posIn('east'), spawnedAt: 0, expiresAt: INCIDENT_WINDOW_MINUTES });
    const log: GeoEvent[] = [];
    completeIncident(s, log, 'incident1', 'поразка', 10, 'довіра');
    expect(log).toEqual([{ type: 'incident_lost', incidentId: 'incident1', region: 'east', minute: 10 }]);
  });
});

describe('п30.4: бот партії (ADR-0246 п. 15)', () => {
  it('нагорода: район без бонусу, якому +10 не вистачає, — «довіра»; бракує трофеїв і є резерв — «трофеї»; інакше «премія»', () => {
    const p = createParty(7);
    p.econ.money = 0;
    expect(botIncidentReward(p, CAMPAIGN_POLICY, 'east')).toBe('премія');
    p.campaign.regions.east.trust = 64;
    expect(botIncidentReward(p, CAMPAIGN_POLICY, 'east')).toBe('довіра');
    p.campaign.regions.east = { trust: 0, out: true }; // аудит PR #625 (2): вийшов — довіра не росте
    expect(botIncidentReward(p, CAMPAIGN_POLICY, 'east')).toBe('премія');
    p.campaign.regions.east = { trust: 64, out: false };
    p.campaign.regions.east.trust = 65; // +10 повертає бонус (75) — довіри не треба
    expect(botIncidentReward(p, CAMPAIGN_POLICY, 'east')).toBe('премія');
    p.campaign.regions.east.trust = 40;
    p.campaign.regions.east.ally = true; // союзник — бонус за будь-якої довіри
    expect(botIncidentReward(p, CAMPAIGN_POLICY, 'east')).toBe('премія');
    p.econ.money = 100_000;
    // наступному протоколу («Анатомія Розриву» — демон 6, гончак 3) бракує трофеїв — «трофеї»
    const anatomy = { ...CAMPAIGN_POLICY, projects: ['rift-anatomy', 'gate-bearing'] as typeof CAMPAIGN_POLICY.projects };
    expect(botIncidentReward(p, anatomy, 'east')).toBe('трофеї');
    expect(botIncidentReward(p, { ...CAMPAIGN_POLICY, projects: [] }, 'east')).toBe('премія');
    p.research.trophies.demon = 6;
    p.research.trophies.hound = 3; // трофеїв досить — «премія»
    expect(botIncidentReward(p, anatomy, 'east')).toBe('премія');
    p.research.completed.push('rift-anatomy'); // далі «Пеленг брами» — голем 2, око 2
    expect(botIncidentReward(p, anatomy, 'east')).toBe('трофеї');
    p.econ.money = 0; // без резерву — «премія»
    expect(botIncidentReward(p, anatomy, 'east')).toBe('премія');
  });

  it('пара: бот іде в район нижчої довіри, другий — пропущено; нагорода з політики', () => {
    const p = createParty(42, 'норма');
    p.campaign.regions.south.trust = 90;
    const [a, b] = withPair(p, 'west', 'south');
    const money = p.econ.money;
    const info = partyBotIncidentStep(p, { ...CAMPAIGN_POLICY, incidentReward: 'довіра' });
    expect(info.launched).toBe(true);
    const missed = p.geo.log.find((e) => e.type === 'incident_missed');
    expect(missed).toMatchObject({ incidentId: a, region: 'west', paired: true });
    expect(p.campaign.incidents.list).toHaveLength(0);
    const end = p.geo.log.at(-1)!;
    if (info.outcome === 'перемога') {
      expect(end).toMatchObject({ type: 'incident_won', incidentId: b, reward: 'довіра' });
      expect(p.econ.money).toBe(money); // без премії
    }
  });

  it('пара з районом, що вийшов: бот іде в живий район (аудит PR #625, 2)', () => {
    const p = createParty(42, 'норма');
    p.campaign.regions.south = { trust: 0, out: true };
    const [a] = withPair(p, 'west', 'south');
    partyBotIncidentStep(p, CAMPAIGN_POLICY);
    expect(p.geo.log.find((e) => e.type === 'incident_missed')).toMatchObject({ region: 'south', paired: true });
    expect(p.geo.log.at(-1)).toMatchObject({ incidentId: a });
  });

  // аудит PR #625 (1): перемога — та сама битва за будь-якої нагороди (сід місії — id інциденту й хвилина)
  it('перемога бота: «премія» — премія і трофеї ×1; «трофеї» — без премії, трофеї ×2; «довіра» — без премії, у події', () => {
    const run = (reward: IncidentReward): { p: Party; money: number; info: ReturnType<typeof partyBotIncidentStep> } => {
      const p = createParty(WIN_SEED, 'норма');
      withPair(p);
      const money = p.econ.money;
      return { p, money, info: partyBotIncidentStep(p, { ...CAMPAIGN_POLICY, incidentReward: reward }) };
    };
    const prem = run('премія');
    const trop = run('трофеї');
    const trust = run('довіра');
    for (const r of [prem, trop, trust]) expect(r.info.outcome).toBe('перемога');
    expect(prem.p.econ.money).toBe(prem.money + incidentBonus('норма'));
    expect(trop.p.econ.money).toBe(trop.money);
    expect(trust.p.econ.money).toBe(trust.money);
    const gained = (p: Party): number => Object.values(p.research.trophies).reduce((s, n) => s + (n ?? 0), 0);
    expect(gained(prem.p)).toBeGreaterThan(0);
    expect(gained(trop.p)).toBe(2 * gained(prem.p));
    expect(trust.p.geo.log.at(-1)).toMatchObject({ type: 'incident_won', reward: 'довіра' });
  });
});

describe('п30.4: сейв v8 (EARS 10)', () => {
  it('пара — save → load → save байт у байт', () => {
    const p = createParty(7);
    withPair(p);
    const json = serializeParty(p, 'T');
    const back = deserializeParty(json);
    expect(back.campaign.incidents.list.map((i) => i.pair)).toEqual(['incident2', 'incident1']);
    expect(serializeParty(back, 'T')).toBe(json);
  });

  it('зіпсована пара — відмова: однобічна, той самий район, інше вікно, неіснуюча', () => {
    const p = createParty(7);
    p.geo.minute = 600;
    withPair(p);
    const base = JSON.parse(serializeParty(p, 'T'));
    const bad = (f: (d: typeof base) => void): (() => unknown) => {
      const d = JSON.parse(JSON.stringify(base));
      f(d);
      return () => deserializeParty(JSON.stringify(d));
    };
    expect(bad(() => undefined)).not.toThrow();
    expect(bad((d) => delete d.state.campaign.incidents.list[1].pair)).toThrow();
    expect(
      bad((d) => {
        const [x, y] = d.state.campaign.incidents.list;
        y.region = x.region;
        y.pos = x.pos;
      })
    ).toThrow();
    expect(
      bad((d) => {
        const y = d.state.campaign.incidents.list[1];
        y.spawnedAt -= 30;
        y.expiresAt -= 30;
      })
    ).toThrow();
    expect(bad((d) => (d.state.campaign.incidents.list[0].pair = 'incident7'))).toThrow();
  });
});
