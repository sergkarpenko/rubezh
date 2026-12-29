// src/core/incidents.test.ts
// Тести модуля (ADR-0299): злито з incidents, incidents-p29-4.

import { aliensTurn, alienPatrol, autoBattle, botTurn } from './ai-bot';
import { campaignTick, DIFFICULTY_MULTIPLIERS, threatDelta, type DifficultyPreset } from './campaign';
import {
  endTurn,
  evacuate,
  fieldAid,
  moveUnit,
  resolveAttack,
  setOverwatch,
  shootBarrel,
  useMedkit,
  sideSees,
  type GameState,
  type Unit,
} from './combat';
import { createEconomy, creditIncidentBonus, incidentBonus, INCIDENT_BONUS } from './economy';
import { advanceTime, TICK_MINUTES, createGeoGame, type GeoEvent } from './geo';
import {
  nestAllowed,
  sabotageAllowed,
  courierAllowed,
  shardAllowed,
  relayAllowed,
  cordonAllowed,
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
  type IncidentType,
} from './incidents';
import { sideVisibleCells } from './map';
import {
  createIncidentMission,
  districtMap,
  extraEnemies,
  INCIDENT_ALIENS,
  makeSoldier,
  textSeed,
  CIVILIAN_HP,
  DEFENSE_TURNS,
  DEFENSE_WAVE,
  DEFENSE_WAVES_AFTER,
  ESCORT_START,
  GENERATOR_ARMOR,
  GENERATOR_CELLS,
  GENERATOR_HP,
  SPAWN_CELLS,
  escortZone,
  generatorCell,
  missionOutcome,
  type Mission,
} from './mission';
import { objectiveOf, objectiveWaves } from './objective';
import { createRegions, REGION_IDS, regionOf, TRUST_INCIDENT_LOST, TRUST_INCIDENT_WON, trustDelta, type RegionId } from './regions';
import { unitFigure } from './render-core';
import { createParty, deserializeParty, SAVE_VERSION, SAVE_VERSION_V5, serializeParty, type Party } from './save';
import { applyMissionResult, createRoster, missionSquad } from './squad';
import { describe, expect, it } from 'vitest';

// п23.4 (ADR-0192 п. 12–13, 19; ADR-0195; EARS 4, 5, 8): інциденти районів — поява, вікно, довіра,
// премія, місія, сейв v6.
describe('incidents: incidents', () => {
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
        // п70.3 (Т.668, ADR-0333): «Ретранслятор» (загроза 22+) пари не має — очікуване рахуємо за загрозою тієї самої доби
        for (let d = 2; d <= 31; d++) {
          ticks(on, 47);
          const { threat, incidents: inc } = on.campaign;
          const nest = nestAllowed(inc, threat, d);
          const allow = [sabotageAllowed, courierAllowed, shardAllowed, relayAllowed, cordonAllowed].map((f) => f(threat));
          const r = rollIncident(seed, d, createRegions(), nest, true, ...allow);
          rolled += r === null ? 0 : r.second ? 2 : 1;
          ticks(on, 1);
        }
        ticks(off, 48 * 30, false);
        expect(on.campaign.status).toBe('триває');
        expect(on.campaign.incidents.day).toBe(31);
        spawned += ofType(on.geo.log, 'incident_spawned').length;
        // п30.4 (ADR-0249): пара — два інциденти (вікно менше за добу — на межі доби активних немає)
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
      expect(SAVE_VERSION).toBe(9); // п59.2: v9 — пілоти; п27.2: v8 — сюжетні картки; п25.2: v7 — план бази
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
});

// п29.4 (ADR-0238; ADR-0235 п. 14–16, EARS 6–8): місії інциденту «Оборона» й «Ескорт» — типи інциденту з
// рівними вагами, генератор і хвилі «Оборони», техномант і точка евакуації «Ескорту», умови перемоги, бот загону.
describe('incidents: incidents-p29-4', () => {
  function incidentMission(type: IncidentType, seed = 5, region: RegionId = 'west', squad?: Unit[], threat = 30): Mission {
    const geo = createGeoGame({ seed });
    geo.minute = seed * 30;
    const incidents: IncidentsState = {
      list: [{ id: 'incident' + seed, type, region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
      nextId: seed + 1,
      day: 1,
    };
    return createIncidentMission(geo, incidents, 'incident' + seed, { squad, threat });
  }

  const unit = (s: GameState, id: string): Unit => s.units.find((u) => u.id === id) as Unit;
  const kill = (u: Unit): void => {
    u.alive = false;
    u.hp = 0;
  };
  const killAliens = (s: GameState): void => s.units.filter((u) => u.side === 'alien').forEach(kill);
  const fighters = (s: GameState): Unit[] => s.units.filter((u) => u.side === 'player' && !u.civilian && !u.objective);

  describe('п29.4 (EARS 6): чотири типи інциденту з рівними вагами', () => {
    it("перелік — «Порятунок», «Якір», «Оборона», «Ескорт» у цьому порядку (п29.5: «Гніздо» — п'ятим, у кінці)", () => {
      expect(INCIDENT_TYPES.slice(0, 4)).toEqual(['порятунок', 'якір', 'оборона', 'ескорт']);
    });

    it('розіграш дає всі чотири типи приблизно порівну (400 діб)', () => {
      const regions = createRegions();
      const count: Record<string, number> = {};
      let n = 0;
      for (let day = 2; day < 402; day++) {
        const r = rollIncident(77, day, regions);
        if (r === null) continue;
        n++;
        count[r.type] = (count[r.type] ?? 0) + 1;
      }
      // п29.5: без дозволу «Гнізда» — лише перші чотири
      for (const t of INCIDENT_TYPES.slice(0, 4)) expect(count[t] / n).toBeGreaterThan(0.17);
      for (const t of INCIDENT_TYPES.slice(0, 4)) expect(count[t] / n).toBeLessThan(0.33);
      expect(count['гніздо']).toBeUndefined();
    });
  });

  describe('п29.4 (EARS 7): «Оборона» — генератор, хвилі, умова перемоги', () => {
    it('генератор: сторона загону, HP 20, броня 1, у чистій зоні висадки, фігура «generator»', () => {
      for (const region of REGION_IDS) {
        const m = incidentMission('оборона', 9, region);
        const g = unit(m.state, 'gen');
        expect(g.side).toBe('player');
        expect([g.hp, g.maxHp, g.armor, g.objective]).toEqual([GENERATOR_HP, GENERATOR_HP, GENERATOR_ARMOR, true]);
        expect(GENERATOR_CELLS.some((c) => c.x === g.pos.x && c.y === g.pos.y)).toBe(true);
        expect(SPAWN_CELLS.some((c) => c.x === g.pos.x && c.y === g.pos.y)).toBe(false);
        expect(unitFigure(g)).toBe('generator');
        expect({ ...objectiveOf(m.state, 'defense'), waves: undefined }).toEqual({
          kind: 'defense',
          id: 'gen',
          turns: DEFENSE_TURNS,
          waves: undefined,
        });
        expect(objectiveWaves(m.state).map((w) => [w.warnAfter, w.count])).toEqual(DEFENSE_WAVES_AFTER.map((a) => [a, DEFENSE_WAVE]));
        expect(m.briefing.incident).toBe('оборона');
      }
    });

    it('клітинка генератора: зайнята перша — наступна з переліку', () => {
      const m = incidentMission('оборона', 9);
      const first = unit(m.state, 'gen').pos;
      expect(generatorCell(m.state)).not.toEqual(first); // генератор уже стоїть на першій придатній
      // усі клітинки переліку зайняті — відмова
      for (const [i, c] of GENERATOR_CELLS.entries()) m.state.units[i].pos = { ...c };
      expect(() => generatorCell(m.state)).toThrow('Немає клітинки для генератора');
    });

    it('генератор не ходить, не стріляє, не стає в дозор, не лікується, не евакуюється', () => {
      const m = incidentMission('оборона', 11);
      const s = m.state;
      const g = unit(s, 'gen');
      const foe = s.units.find((u) => u.side === 'alien') as Unit;
      expect(() => moveUnit(s, g.id, [{ x: g.pos.x + 1, y: g.pos.y }])).toThrow('Генератор нерухомий');
      expect(() => resolveAttack(s, g.id, foe.id, 'snap')).toThrow('Генератор не стріляє');
      expect(() => shootBarrel(s, g.id, { x: 0, y: 0 }, 'snap')).toThrow('Генератор не стріляє');
      expect(() => setOverwatch(s, g.id)).toThrow('Генератор не стає в дозор');
      expect(() => evacuate(s, g.id)).toThrow('Генератор не евакуюється');
      g.hp = 10;
      const medic = s.units.find((u) => u.side === 'player' && !u.objective) as Unit;
      medic.pos = { x: g.pos.x, y: g.pos.y - 1 };
      s.items = { [medic.id]: { medkit: true, grenade: false } };
      expect(() => useMedkit(s, medic.id, g.id)).toThrow('Генератор не лікується');
      s.roles = { [medic.id]: { role: 'medic', used: false } };
      expect(() => fieldAid(s, medic.id, g.id)).toThrow('Генератор не лікується');
    });

    it('хвилі: ⚑ у кінці 2-го і 4-го ходу ворогів, по 2 ворогів на початку наступного, id без повторів', () => {
      const m = incidentMission('оборона', 13);
      const s = m.state;
      const aliens = (): number => s.units.filter((u) => u.side === 'alien').length;
      const start = aliens();
      const counts: number[] = [];
      for (let t = 0; t < 6; t++) {
        endTurn(s); // хід загону → хід ворогів (поява — на його початку)
        counts.push(aliens() - start);
        endTurn(s); // хід ворогів → хід загону (⚑ — у кінці)
      }
      expect(counts).toEqual([0, 0, DEFENSE_WAVE, DEFENSE_WAVE, 2 * DEFENSE_WAVE, 2 * DEFENSE_WAVE]);
      expect(s.log.filter((e) => e.type === 'reinforce_warn').length).toBe(2);
      const ids = s.units.map((u) => u.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(objectiveWaves(s).every((w) => w.done)).toBe(true);
    });

    it('перемога — генератор цілий після 8-го ходу ворогів (ворогів може й лишатись)', () => {
      const s = incidentMission('оборона', 15).state;
      for (let t = 0; t < DEFENSE_TURNS; t++) {
        expect(missionOutcome(s)).toBe('триває');
        endTurn(s);
        endTurn(s);
      }
      expect(s.turn).toBe(DEFENSE_TURNS + 1);
      expect(s.units.some((u) => u.side === 'alien' && u.alive)).toBe(true);
      expect(missionOutcome(s)).toBe('перемога');
    });

    it('усіх ворогів старту вбито до хвиль — бій триває; хвилі з’явились і знищені — перемога', () => {
      const s = incidentMission('оборона', 17).state;
      killAliens(s);
      expect(missionOutcome(s)).toBe('триває');
      for (let t = 0; t < 5; t++) {
        endTurn(s);
        endTurn(s);
      }
      expect(objectiveWaves(s).every((w) => w.done)).toBe(true);
      expect(missionOutcome(s)).toBe('триває');
      killAliens(s);
      expect(missionOutcome(s)).toBe('перемога');
    });

    it('поразка — генератор знищено; загін загинув — поразка; вийшов — «евакуйовано»', () => {
      const a = incidentMission('оборона', 19).state;
      kill(unit(a, 'gen'));
      expect(missionOutcome(a)).toBe('поразка');
      const b = incidentMission('оборона', 19).state;
      fighters(b).forEach(kill);
      expect(missionOutcome(b)).toBe('поразка');
      const c = incidentMission('оборона', 19).state;
      const [first, ...rest] = fighters(c);
      rest.forEach(kill);
      evacuate(c, first.id);
      expect(missionOutcome(c)).toBe('евакуйовано');
    });

    it('аудит PR #613: генератор не бачить — ні туман сторони, ні sideSees', () => {
      const s = incidentMission('оборона', 5).state;
      const g = unit(s, 'gen');
      fighters(s).forEach((f, i) => (f.pos = { x: 17, y: 16 + (i % 3) }));
      const foe = s.units.find((u) => u.side === 'alien') as Unit;
      foe.pos = { x: g.pos.x + 2, y: g.pos.y };
      expect(sideVisibleCells(s, 'player').has(foe.pos.x + ',' + foe.pos.y)).toBe(false);
      expect(sideSees(s, 'player', foe.pos)).toBe(false);
    });

    it('вороги без цілі йдуть до генератора; генератор — не оперативник ростеру', () => {
      const s = incidentMission('оборона', 21).state;
      expect(alienPatrol(s)).toEqual([unit(s, 'gen').pos]);
      kill(unit(s, 'gen'));
      expect(alienPatrol(s)).not.toEqual([unit(s, 'gen').pos]);
      const roster = createRoster();
      const squad = missionSquad(roster, 3);
      const m = incidentMission('оборона', 21, 'west', squad);
      const res = applyMissionResult(roster, m.state);
      expect(res.survivors.map((u) => u.id)).not.toContain('gen');
    });

    it('бот загону: генератор не діє; без видимого ворога боєць стає в дозор; бій доходить до кінця', () => {
      const s = incidentMission('оборона', 23).state;
      const g = unit(s, 'gen');
      s.units.filter((u) => u.side === 'alien').forEach((u) => (u.pos = { x: 18, y: 18 }));
      botTurn(s);
      expect(g.pos).toEqual(unit(incidentMission('оборона', 23).state, 'gen').pos);
      expect(s.log.some((e) => e.type === 'overwatch')).toBe(true);
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
        const r = autoBattle(incidentMission('оборона', seed, REGION_IDS[seed % 4]).state);
        expect(r.outcome).not.toBe('триває');
      }
    });
  });

  describe('п29.4 (EARS 8): «Ескорт» — техномант і точка евакуації', () => {
    it('техномант: цивільний без зброї (HP 6) на (3, 3), точка — 3 × 3 дальнього кута, прохідна', () => {
      for (const region of REGION_IDS) {
        const s = incidentMission('ескорт', 25, region).state;
        const t = unit(s, 'tech');
        expect([t.side, t.civilian, t.hp, t.maxHp, t.name]).toEqual(['player', true, CIVILIAN_HP, CIVILIAN_HP, 'Техномант']);
        expect(t.pos).toEqual(ESCORT_START);
        expect(objectiveOf(s, 'escort')).toEqual({ kind: 'escort', id: 'tech', zone: escortZone() });
        expect(escortZone()).toHaveLength(9);
        for (const c of escortZone()) expect(s.map.blocked.has(c.x + ',' + c.y) || s.map.low?.has(c.x + ',' + c.y)).toBeFalsy();
        expect(unitFigure(t)).toBe('technomancer'); // п29.6 (ADR-0240): своя фігура з аркуша місій
      }
    });

    it('техномант не евакуюється дією і не стріляє', () => {
      const s = incidentMission('ескорт', 27).state;
      const t = unit(s, 'tech');
      t.pos = { ...SPAWN_CELLS[0] };
      s.units.filter((u) => u.side === 'player' && u !== t).forEach((u, i) => (u.pos = { x: 6 + i, y: 6 }));
      expect(() => evacuate(s, t.id)).toThrow('Техномант виходить лише в точці евакуації');
    });

    it('перемога — техномант ступив у точку живим; ворогів знищено — ще триває', () => {
      const s = incidentMission('ескорт', 29).state;
      killAliens(s);
      expect(missionOutcome(s)).toBe('триває');
      unit(s, 'tech').pos = { x: 16, y: 18 };
      expect(missionOutcome(s)).toBe('перемога');
    });

    it('поразка — техномант загинув чи загін загинув; бійці вийшли — «евакуйовано»', () => {
      const a = incidentMission('ескорт', 31).state;
      kill(unit(a, 'tech'));
      expect(missionOutcome(a)).toBe('поразка');
      const b = incidentMission('ескорт', 31).state;
      fighters(b).forEach(kill);
      expect(missionOutcome(b)).toBe('поразка');
      const c = incidentMission('ескорт', 31).state;
      const [first, ...rest] = fighters(c);
      rest.forEach(kill);
      evacuate(c, first.id);
      expect(missionOutcome(c)).toBe('евакуйовано');
    });

    it('бот загону веде техноманта: техномант не відривається від бійців далі ESCORT_RANGE', () => {
      const s = incidentMission('ескорт', 33).state;
      s.units.filter((u) => u.side === 'alien').forEach((u) => (u.pos = { x: 18, y: 0 }));
      const t = unit(s, 'tech');
      const from = { ...t.pos };
      botTurn(s);
      expect(t.pos).not.toEqual(from);
      const near = fighters(s).some((f) => Math.max(Math.abs(f.pos.x - t.pos.x), Math.abs(f.pos.y - t.pos.y)) <= 4);
      expect(near).toBe(true);
    });

    it('без ворогів бот доводить техноманта до точки — перемога', () => {
      const s = incidentMission('ескорт', 35).state;
      killAliens(s);
      let guard = 0;
      while (missionOutcome(s) === 'триває' && guard++ < 40) {
        if (s.activeSide === 'player') botTurn(s);
        else aliensTurn(s);
      }
      expect(missionOutcome(s)).toBe('перемога');
    });

    it('авто-бій доходить до кінця на всіх районах', () => {
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
        const r = autoBattle(incidentMission('ескорт', seed, REGION_IDS[seed % 4]).state);
        expect(r.outcome).not.toBe('триває');
      }
    });

    it('техномант «Ескорту» — не оперативник ростеру', () => {
      const roster = createRoster();
      const squad = missionSquad(roster, 3);
      const m = incidentMission('ескорт', 37, 'west', squad);
      const res = applyMissionResult(roster, m.state);
      expect([...res.survivors, ...res.lost].map((u) => u.id)).not.toContain('tech');
    });
  });

  describe('п29.4: місії інших типів — без полів «Оборони» й «Ескорту»', () => {
    it('«Порятунок» і «Якір» — без defense, waves, escort, генератора й техноманта', () => {
      for (const type of ['порятунок', 'якір'] as const) {
        const s = incidentMission(type, 39).state;
        expect([objectiveOf(s, 'defense'), objectiveWaves(s), objectiveOf(s, 'escort')]).toEqual([undefined, [], undefined]);
        expect(s.units.some((u) => u.objective || u.id === 'tech')).toBe(false);
      }
    });

    it('бійці загону — makeSoldier (перевірка хелпера)', () => {
      const s = incidentMission('оборона', 41, 'west', [makeSoldier('s1', 'А'), makeSoldier('s2', 'Б')]).state;
      expect(fighters(s).map((u) => u.id)).toEqual(['s1', 's2']);
    });
  });

  describe('п29.4 (EARS 15; ADR-0235 п. 25): сейв — v8 без нових полів', () => {
    it('інциденти «Оборона» й «Ескорт» у сейві v8: save → load → save — байт-у-байт; невідомий тип — відмова', () => {
      const p = createParty(9);
      p.campaign.incidents = {
        list: [
          { id: 'incident1', type: 'оборона', region: 'west', pos: regionCells('west')[0], spawnedAt: 0, expiresAt: 720 },
          { id: 'incident2', type: 'ескорт', region: 'east', pos: regionCells('east')[0], spawnedAt: 0, expiresAt: 720 },
        ],
        nextId: 3,
        day: 1,
      };
      const json = serializeParty(p, 'T');
      expect(JSON.parse(json).version).toBe(SAVE_VERSION);
      expect(SAVE_VERSION).toBe(9); // п59.2: v9 — пілоти й бронеплити
      const q = deserializeParty(json);
      expect(q.campaign.incidents.list.map((i) => i.type)).toEqual(['оборона', 'ескорт']);
      expect(serializeParty(q, 'T')).toBe(json);
      const bad = JSON.parse(json);
      bad.state.campaign.incidents.list[0].type = 'вулик'; // п29.5: «гніздо» — уже з каталогу
      expect(() => deserializeParty(JSON.stringify(bad))).toThrow();
    });
  });
});
