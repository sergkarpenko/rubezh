// п29.4 (ADR-0238; ADR-0235 п. 14–16, EARS 6–8): місії інциденту «Оборона» й «Ескорт» — типи інциденту з
// рівними вагами, генератор і хвилі «Оборони», техномант і точка евакуації «Ескорту», умови перемоги, бот загону.
import { describe, expect, it } from 'vitest';
import {
  endTurn,
  evacuate,
  fieldAid,
  moveUnit,
  resolveAttack,
  setOverwatch,
  shootBarrel,
  useMedkit,
  type GameState,
  type Unit,
} from './combat';
import { createGeoGame } from './geo';
import { INCIDENT_TYPES, regionCells, rollIncident, type IncidentType, type IncidentsState } from './incidents';
import {
  CIVILIAN_HP,
  DEFENSE_TURNS,
  DEFENSE_WAVE,
  DEFENSE_WAVES_AFTER,
  ESCORT_START,
  GENERATOR_ARMOR,
  GENERATOR_CELLS,
  GENERATOR_HP,
  SPAWN_CELLS,
  createIncidentMission,
  escortZone,
  generatorCell,
  makeSoldier,
  missionOutcome,
  type Mission,
} from './mission';
import { aliensTurn, alienPatrol, autoBattle, botTurn } from './ai-bot';
import { sideVisibleCells } from './map';
import { sideSees } from './combat';
import { createRegions, REGION_IDS, type RegionId } from './regions';
import { applyMissionResult, createRoster, missionSquad } from './squad';
import { unitFigure } from './render-core';
import { createParty, deserializeParty, SAVE_VERSION, serializeParty } from './save';
import { objectiveOf, objectiveWaves } from './objective';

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
    expect(SAVE_VERSION).toBe(8);
    const q = deserializeParty(json);
    expect(q.campaign.incidents.list.map((i) => i.type)).toEqual(['оборона', 'ескорт']);
    expect(serializeParty(q, 'T')).toBe(json);
    const bad = JSON.parse(json);
    bad.state.campaign.incidents.list[0].type = 'вулик'; // п29.5: «гніздо» — уже з каталогу
    expect(() => deserializeParty(JSON.stringify(bad))).toThrow();
  });
});
