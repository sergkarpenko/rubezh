// п23.4 (ADR-0192 п. 12–13, 19; ADR-0195; EARS 4, 5, 8): інциденти районів — поява, вікно, довіра,
// премія, місія, сейв v6.
import { describe, expect, it } from 'vitest';
import { advanceTime, TICK_MINUTES, type GeoEvent } from './geo';
import {
  completeIncident,
  createIncidents,
  incidentsTick,
  INCIDENT_MAX_ACTIVE,
  INCIDENT_TYPES,
  INCIDENT_WINDOW_MINUTES,
  INCIDENT_WINDOW_TICKS,
  regionCells,
  rollIncident,
  type IncidentsState,
} from './incidents';
import { createRegions, REGION_IDS, regionOf, TRUST_INCIDENT_LOST, TRUST_INCIDENT_WON, trustDelta } from './regions';
import { campaignTick, DIFFICULTY_MULTIPLIERS, threatDelta, type DifficultyPreset } from './campaign';
import { createEconomy, creditIncidentBonus, incidentBonus, INCIDENT_BONUS } from './economy';
import { createIncidentMission, districtMap, extraEnemies, INCIDENT_ALIENS, makeSoldier, textSeed } from './mission';
import { createParty, deserializeParty, SAVE_VERSION, SAVE_VERSION_V5, serializeParty, type Party } from './save';

// on — поява інцидентів (сід партії в campaignTick); off — без сіду, як до п23.4.
const tick = (p: Party, on = true): void => {
  advanceTime(p.geo, 1);
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: on ? p.seed : undefined }, p.campaign);
};
const ticks = (p: Party, n: number, on = true): void => {
  for (let i = 0; i < n; i++) tick(p, on);
};
const ofType = (log: GeoEvent[], t: GeoEvent['type']): GeoEvent[] => log.filter((e) => e.type === t);
// Партія, у якій до кінця доби d є хоча б один активний інцидент.
function withIncident(seed = 7): Party {
  const p = createParty(seed);
  for (let i = 0; i < 48 * 40 && p.campaign.incidents.list.length === 0; i++) tick(p);
  if (p.campaign.incidents.list.length === 0) throw new Error('інциденту немає');
  return p;
}

describe('п23.4: розіграш доби (ADR-0192 п. 12, EARS 4)', () => {
  it('вікно — 24 тіки; число в incidents.ts дорівнює TICK_MINUTES', () => {
    expect(INCIDENT_WINDOW_TICKS).toBe(24);
    expect(INCIDENT_WINDOW_MINUTES).toBe(24 * TICK_MINUTES);
    expect(createIncidents()).toEqual({ list: [], nextId: 1, day: 1 });
  });

  it('детермінований; ≈ половина діб; район — з тих, що не вийшли; клітинка — в межах району; усі типи', () => {
    const regions = createRegions();
    expect(rollIncident(7, 5, regions)).toEqual(rollIncident(7, 5, regions));
    let hits = 0;
    const seen = new Set<string>();
    for (let d = 2; d < 2002; d++) {
      const r = rollIncident(11, d, regions);
      if (r === null) continue;
      hits += 1;
      expect(regionOf(r.pos)).toBe(r.region);
      seen.add(r.region + ':' + r.type);
    }
    expect(hits / 2000).toBeGreaterThan(0.45);
    expect(hits / 2000).toBeLessThan(0.55);
    expect(seen.size).toBe(REGION_IDS.length * INCIDENT_TYPES.indexOf('гніздо')); // п29.4: чотири типи; п29.5 — без «Гнізда»; п33.4 — без «Диверсії»
    regions.west = { trust: 0, out: true };
    regions.east = { trust: 0, out: true };
    for (let d = 2; d < 400; d++) {
      const r = rollIncident(11, d, regions);
      if (r !== null) expect(['north', 'south']).toContain(r.region);
    }
    for (const id of REGION_IDS) regions[id] = { trust: 0, out: true };
    for (let d = 2; d < 50; d++) expect(rollIncident(11, d, regions)).toBeNull();
  });

  it('клітинки районів покривають мапу 16 × 9 без перетинів', () => {
    const all = REGION_IDS.flatMap((id) => regionCells(id).map((c) => c.x + ',' + c.y));
    expect(all.length).toBe(16 * 9);
    expect(new Set(all).size).toBe(16 * 9);
  });
});

describe('п23.4: incidentsTick — поява на межі доби, ліміт, вікно', () => {
  it('поява — у мить межі доби, вікно 24 тіки, потім «пропущено»; без сіду доби минають без появи', () => {
    const s: IncidentsState = createIncidents();
    const log: GeoEvent[] = [];
    const regions = createRegions();
    incidentsTick(s, log, regions, undefined, 1440, 2);
    expect(s).toEqual({ list: [], nextId: 1, day: 2 });
    expect(log).toEqual([]);
    // сід, у якого доба 3 дає інцидент
    let seed = 1;
    while (rollIncident(seed, 3, regions) === null) seed += 1;
    incidentsTick(s, log, regions, seed, 2880, 3);
    expect(s.list).toHaveLength(1);
    const inc = s.list[0];
    expect(inc).toMatchObject({ id: 'incident1', spawnedAt: 2880, expiresAt: 2880 + INCIDENT_WINDOW_MINUTES });
    expect(log).toEqual([
      { type: 'incident_spawned', incidentId: 'incident1', incident: inc.type, region: inc.region, pos: inc.pos, minute: 2880 },
    ]);
    incidentsTick(s, log, regions, seed, 2880 + INCIDENT_WINDOW_MINUTES - TICK_MINUTES, 3);
    expect(s.list).toHaveLength(1);
    incidentsTick(s, log, regions, seed, 2880 + INCIDENT_WINDOW_MINUTES, 3);
    expect(s.list).toEqual([]);
    expect(log[1]).toEqual({
      type: 'incident_missed',
      incidentId: 'incident1',
      region: inc.region,
      minute: 2880 + INCIDENT_WINDOW_MINUTES,
    });
    expect(s.nextId).toBe(2);
  });

  it('не більше двох активних: третя доба з інцидентом минає без появи; кілька діб за один виклик — кожна', () => {
    const regions = createRegions();
    let seed = 1;
    while (![2, 3, 4].every((d) => rollIncident(seed, d, regions) !== null)) seed += 1;
    const s = createIncidents();
    const log: GeoEvent[] = [];
    incidentsTick(s, log, regions, seed, 3 * 1440, 4); // доби 2, 3, 4 разом — вікна не минули
    expect(s.list.map((i) => i.id)).toEqual(['incident1', 'incident2']);
    expect(s.list).toHaveLength(INCIDENT_MAX_ACTIVE);
    expect(s.day).toBe(4);
  });

  it('партія без зондів: інцидент — на кожній межі доби, де розіграш вдався (≈ половина), і лише з сідом', () => {
    // spawnChance 0 — без зондів довіра й загроза не падають від відльотів (без бота райони за кілька діб виходять)
    let spawned = 0;
    let rolled = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const on = createParty(seed);
      const off = createParty(seed);
      on.geo.spawnChance = 0;
      off.geo.spawnChance = 0;
      ticks(on, 48 * 30);
      ticks(off, 48 * 30, false);
      expect(on.campaign.status).toBe('триває');
      expect(on.campaign.incidents.day).toBe(31);
      spawned += ofType(on.geo.log, 'incident_spawned').length;
      // п30.4 (ADR-0249): пара — два інциденти (вікно менше за добу — на межі доби активних немає)
      for (let d = 2; d <= 31; d++) {
        const r = rollIncident(seed, d, createRegions(), false, true);
        rolled += r === null ? 0 : r.second ? 2 : 1;
      }
      expect(ofType(off.geo.log, 'incident_spawned')).toEqual([]);
    }
    expect(spawned).toBe(rolled); // 4 × 30 меж доби
    expect(spawned).toBeGreaterThanOrEqual(45);
    expect(spawned).toBeLessThanOrEqual(90); // п30.4: пари — ≈ ×1,25 (до п30.4 — до 75)
  });

  it('траєкторія зондів з появою інцидентів та сама (geo.rng не витягається)', () => {
    const on = createParty(5);
    const off = createParty(5);
    ticks(on, 48 * 10);
    ticks(off, 48 * 10, false);
    expect(ofType(on.geo.log, 'incident_spawned').length).toBeGreaterThan(0);
    const probes = (log: GeoEvent[]): GeoEvent[] => log.filter((e) => e.type.startsWith('probe_') || e.type === 'day');
    expect(probes(on.geo.log)).toEqual(probes(off.geo.log));
    expect(on.geo.rng()).toBe(off.geo.rng());
  });
});

describe('п23.4: довіра, загроза, премія (ADR-0192 п. 7, 12; EARS 5)', () => {
  const ev = (type: 'incident_won' | 'incident_lost' | 'incident_missed'): GeoEvent => ({
    type,
    incidentId: 'incident1',
    region: 'east',
    minute: 0,
  });

  it('trustDelta: виграний +10, програний і пропущений −15 у районі події; threatDelta — 0', () => {
    expect(TRUST_INCIDENT_WON).toBe(10);
    expect(TRUST_INCIDENT_LOST).toBe(-15);
    expect(trustDelta([ev('incident_won')], 0)).toEqual({ region: 'east', delta: 10, reason: 'incident_won' });
    expect(trustDelta([ev('incident_lost')], 0)).toEqual({ region: 'east', delta: -15, reason: 'incident_lost' });
    expect(trustDelta([ev('incident_missed')], 0)).toEqual({ region: 'east', delta: -15, reason: 'incident_missed' });
    for (const t of ['incident_won', 'incident_lost', 'incident_missed'] as const) expect(threatDelta([ev(t)], 0)).toBe(0);
    const sp: GeoEvent = {
      type: 'incident_spawned',
      incidentId: 'incident1',
      incident: 'якір',
      region: 'east',
      pos: { x: 13, y: 1 },
      minute: 0,
    };
    expect(trustDelta([sp], 0)).toBeNull();
    expect(threatDelta([sp], 0)).toBe(0);
  });

  it('пропущений інцидент знімає 15 довіри свого району тим самим тіком; загроза — як у партії без інцидентів', () => {
    const p = withIncident();
    const inc = p.campaign.incidents.list[0];
    const trust = p.campaign.regions[inc.region].trust;
    while (p.campaign.incidents.list.some((i) => i.id === inc.id)) tick(p);
    const missed = p.geo.log.find((e) => e.type === 'incident_missed' && e.incidentId === inc.id);
    const last = p.geo.log.filter((e) => e.type === 'region_trust').at(-1);
    expect(last).toMatchObject({ region: inc.region, reason: 'incident_missed', delta: Math.max(-15, -trust), minute: missed?.minute });
    // контроль — та сама партія без появи (аудит PR #559: порівняння з такою самою партією з сідом — хибно-зелене)
    const off = createParty(p.seed);
    ticks(off, p.geo.minute / TICK_MINUTES, false);
    expect(ofType(off.geo.log, 'incident_spawned')).toEqual([]);
    expect(off.geo.minute).toBe(p.geo.minute);
    expect(p.campaign.threat).toBe(off.campaign.threat);
    expect(p.campaign.threatCursor).toBe(p.geo.log.length);
  });

  it.each([
    ['перемога', 'incident_won', 10],
    ['поразка', 'incident_lost', -15],
    ['евакуйовано', 'incident_missed', -15],
  ] as const)('completeIncident «%s» — подія %s, довіра %i, інцидент зникає', (outcome, type, delta) => {
    const p = withIncident();
    const inc = p.campaign.incidents.list[0];
    p.campaign.regions[inc.region].trust = 50;
    completeIncident(p.campaign.incidents, p.geo.log, inc.id, outcome, p.geo.minute);
    expect(p.campaign.incidents.list.some((i) => i.id === inc.id)).toBe(false);
    expect(p.geo.log.at(-1)).toEqual({
      type,
      incidentId: inc.id,
      region: inc.region,
      ...(outcome === 'евакуйовано' ? { evacuated: true } : {}),
      minute: p.geo.minute,
    });
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
    expect(p.campaign.regions[inc.region].trust).toBe(50 + delta);
    expect(() => completeIncident(p.campaign.incidents, p.geo.log, inc.id, outcome, p.geo.minute)).toThrow('Невідомий інцидент');
  });

  it.each(['легкий', 'норма', 'складний'] as DifficultyPreset[])('премія «%s» — 140 × множник економіки', (preset) => {
    expect(INCIDENT_BONUS).toBe(140);
    const want = Math.round(140 * DIFFICULTY_MULTIPLIERS[preset].economyMultiplier);
    expect(incidentBonus(preset)).toBe(want);
    const e = createEconomy(preset);
    const before = e.money;
    creditIncidentBonus(e, preset);
    expect(e.money).toBe(before + want);
    expect(e.log.at(-1)).toEqual({ type: 'incident_bonus', amount: want });
  });
});

describe('п23.4: місія інциденту (ADR-0192 п. 13)', () => {
  it('мапа — вид району інциденту з сіду id:хвилина; ворогів — як у збирача + надбавка; детермінована', () => {
    const p = withIncident();
    const inc = p.campaign.incidents.list[0];
    const squad = ['a', 'b', 'c', 'd', 'e'].map((id) => makeSoldier(id, id));
    const m = createIncidentMission(p.geo, p.campaign.incidents, inc.id, { squad, threat: p.campaign.threat });
    const seed = textSeed(inc.id + ':' + p.geo.minute);
    expect(m.state.map).toEqual(districtMap(inc.region, seed));
    expect(INCIDENT_ALIENS).toBe(3);
    expect(m.briefing).toEqual({
      probeId: inc.id,
      kind: 'збирач',
      incident: inc.type,
      region: inc.region,
      aliens: 3 + extraEnemies(5),
      minute: p.geo.minute,
    });
    expect(m.state.units.filter((u) => u.side === 'alien')).toHaveLength(m.briefing.aliens);
    const again = createIncidentMission(p.geo, p.campaign.incidents, inc.id, {
      squad: squad.map((u) => ({ ...u })),
      threat: p.campaign.threat,
    });
    expect(again.state.units.map((u) => [u.id, u.pos])).toEqual(m.state.units.map((u) => [u.id, u.pos]));
    expect(p.campaign.incidents.list).toContain(inc); // запуск стану не змінює
    expect(() => createIncidentMission(p.geo, p.campaign.incidents, 'incident999')).toThrow('активного інциденту');
  });
});

describe('п23.4: сейв v6 (ADR-0192 п. 19, EARS 8)', () => {
  it('v6 зберігає інциденти; save → load → save — байт-у-байт; далі партія йде так само', () => {
    const p = withIncident();
    const json = serializeParty(p, 'T');
    const data = JSON.parse(json);
    expect(data.version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBe(8); // п27.2: v8 — сюжетні картки; п25.2: v7 — план бази
    expect(data.state.campaign.incidents).toEqual(p.campaign.incidents);
    const q = deserializeParty(json);
    expect(serializeParty(q, 'T')).toBe(json);
    ticks(p, 48 * 3);
    ticks(q, 48 * 3);
    expect(serializeParty(q, 'T')).toBe(serializeParty(p, 'T'));
  });

  it.each([5, 4, 3])('v%i мігрує: інцидентів немає, лічильник 1, розіграш — з поточної доби; довіра й загроза — як у сейві', (v) => {
    const p = createParty(9);
    ticks(p, 48 * 4 + 5, false);
    p.campaign.regions.west.trust = 60;
    const data = JSON.parse(serializeParty(p, 'T'));
    data.version = v;
    delete data.state.campaign.incidents;
    if (v < SAVE_VERSION_V5) for (const c of Object.values(data.state.roster.careers) as { branches?: unknown }[]) delete c.branches;
    const m = deserializeParty(JSON.stringify(data));
    expect(m.campaign.incidents).toEqual({ list: [], nextId: 1, day: 5 });
    expect(m.campaign.threat).toBe(p.campaign.threat);
    if (v >= 4) expect(m.campaign.regions.west.trust).toBe(60);
    expect(JSON.parse(serializeParty(m, 'T')).version).toBe(SAVE_VERSION);
  });

  it('v5 з полем інцидентів — поле не читається', () => {
    const p = withIncident();
    const data = JSON.parse(serializeParty(p, 'T'));
    data.version = 5;
    expect(deserializeParty(JSON.stringify(data)).campaign.incidents.list).toEqual([]);
  });

  type Patch = (inc: Record<string, unknown>, s: Record<string, unknown>) => void;
  it.each<[string, Patch]>([
    ['немає поля', (_i, s) => void delete s.incidents],
    ["не об'єкт", (_i, s) => void (s.incidents = [])],
    ['лічильник 0', (_i, s) => void ((s.incidents as Record<string, unknown>).nextId = 0)],
    ['доба з майбутнього', (_i, s) => void ((s.incidents as Record<string, unknown>).day = 999)],
    ['id не менший за лічильник', (i) => void (i.id = 'incident999')],
    ['чужий тип', (i) => void (i.type = 'зонд')],
    ['чужий район', (i) => void (i.region = 'mars')],
    ['клітинка в іншому районі', (i) => void (i.pos = { x: i.region === 'west' ? 15 : 0, y: 0 })],
    ['клітинка поза мапою', (i) => void (i.pos = { x: 16, y: 0 })],
    ['вікно іншої довжини', (i) => void (i.expiresAt = (i.spawnedAt as number) + 30)],
    ['поява з майбутнього', (i) => void ((i.spawnedAt = 10 ** 9), (i.expiresAt = 10 ** 9 + INCIDENT_WINDOW_MINUTES))],
  ])('пошкоджене поле — %s → помилка без часткового стану', (_name, patch) => {
    const p = withIncident();
    const data = JSON.parse(serializeParty(p, 'T'));
    const s = data.state.campaign;
    patch(s.incidents?.list?.[0] ?? {}, s);
    expect(() => deserializeParty(JSON.stringify(data))).toThrow('Пошкоджені дані збереження: інциденти');
  });

  it('три активних і повтор id — помилка', () => {
    const p = withIncident();
    const data = JSON.parse(serializeParty(p, 'T'));
    const l = data.state.campaign.incidents;
    const first = l.list[0];
    l.list = [first, { ...first }];
    expect(() => deserializeParty(JSON.stringify(data))).toThrow('інциденти');
    l.nextId = 9;
    l.list = [1, 2, 3].map((n) => ({ ...first, id: 'incident' + n }));
    expect(() => deserializeParty(JSON.stringify(data))).toThrow('інциденти');
  });
});
