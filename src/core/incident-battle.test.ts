// п23.5 (ADR-0192 п. 14–16; ADR-0196; EARS 6, 7): місії інциденту «Порятунок» і «Якір Розриву» —
// цивільні, якір, підкріплення, умови перемоги, ШІ ворогів, авто-бій і бот загону.
import { describe, expect, it } from 'vitest';
import {
  createGame,
  endTurn,
  evacuate,
  makeUnit,
  moveUnit,
  mulberry32,
  resolveAttack,
  setOverwatch,
  sideSees,
  type GameMap,
  type GameState,
  type Unit,
} from './combat';
import { createGeoGame, type GeoState } from './geo';
import type { IncidentType, IncidentsState } from './incidents';
import {
  ANCHOR_ARMOR,
  ANCHOR_EVERY,
  ANCHOR_HP,
  ANCHOR_MAX,
  ANCHOR_POS,
  CIVILIAN_HP,
  CIVILIAN_SPAWN,
  CIVILIANS,
  RESCUE_NEED,
  createIncidentMission,
  makeAnchor,
  makeCivilian,
  makeSoldier,
  missionOutcome,
  squadZone,
  type Mission,
} from './mission';
import { aiStep } from './ai';
import { autoBattle, botTurn } from './ai-bot';
import { sideVisibleCells, visibleEnemies } from './map';
import { makeNode } from './assault';
import { applyMissionResult, createRoster, missionSquad } from './squad';
import { makeEnemy } from './enemies';
import type { RegionId } from './regions';
import { awardTrophies, createResearch } from './research';
import { objectiveOf } from './objective';

function incidentMission(type: IncidentType, seed = 5, region: RegionId = 'west', squad?: Unit[]): { m: Mission; geo: GeoState } {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  const incidents: IncidentsState = {
    list: [{ id: 'incident' + seed, type, region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
    nextId: seed + 1,
    day: 1,
  };
  const m = createIncidentMission(geo, incidents, 'incident' + seed, { squad, threat: 30 });
  return { m, geo };
}

const OPEN: GameMap = { width: 20, height: 20, blocked: new Set() };

describe('п23.7 (ADR-0198): район бойовища інциденту в брифінгу', () => {
  it('briefing.region — район інциденту (тайли й підлога району в UI)', () => {
    for (const r of ['west', 'north', 'east', 'south'] as RegionId[]) expect(incidentMission('якір', 5, r).m.briefing.region).toBe(r);
  });
});
const at = (x: number, y: number) => ({ x, y });
const units = (s: GameState, f: (u: Unit) => boolean) => s.units.filter(f).map((u) => u.id);

describe('п23.5: «Порятунок» — цивільні (ADR-0192 п. 14, EARS 6)', () => {
  it('два цивільних у куті (17, 17) і (16, 17): сторона загону, HP 6, без зброї; поріг — половина', () => {
    const { m } = incidentMission('порятунок');
    const civ = m.state.units.filter((u) => u.civilian);
    expect(CIVILIANS).toBe(2);
    expect(RESCUE_NEED).toBe(1);
    expect(m.state.objective).toEqual({ kind: 'rescue', need: 1 });
    expect(civ.map((u) => [u.id, u.side, u.pos, u.hp, u.maxHp, u.weapon.only])).toEqual([
      ['c1', 'player', CIVILIAN_SPAWN[0], CIVILIAN_HP, 6, []],
      ['c2', 'player', CIVILIAN_SPAWN[1], CIVILIAN_HP, 6, []],
    ]);
    expect(objectiveOf(m.state, 'anchor')).toBeUndefined();
    expect(m.state.items?.c1).toBeUndefined();
  });

  it('вороги, мапа і бойовий RNG — ті самі, що в «Якорі» того самого інциденту (цивільні — лише додані юніти)', () => {
    const r = incidentMission('порятунок').m.state;
    const a = incidentMission('якір').m.state;
    expect(r.map).toEqual(a.map);
    const plain = (s: GameState) => s.units.filter((u) => !u.civilian && !u.anchor).map((u) => [u.id, u.name, u.pos, u.hp, u.kind]);
    expect(plain(r)).toEqual(plain(a));
    expect(r.rng()).toBe(a.rng());
  });

  it('цивільний ходить і евакуюється з зони висадки, але не стріляє і не стає в дозор', () => {
    const c = makeCivilian(0);
    c.pos = at(3, 3);
    const foe = makeUnit({ id: 'e', side: 'alien', pos: at(5, 3) });
    const s = createGame({ map: OPEN, units: [c, foe], evacZone: [at(2, 3)] });
    expect(() => resolveAttack(s, 'c1', 'e', 'snap')).toThrow('Цивільний не стріляє');
    expect(() => setOverwatch(s, 'c1')).toThrow('не стає в дозор');
    moveUnit(s, 'c1', [at(2, 3)]);
    evacuate(s, 'c1');
    expect(s.evacuated?.map((u) => u.id)).toEqual(['c1']);
  });

  it('ворог цілить у цивільного, як у бійця', () => {
    const c = makeCivilian(0);
    c.pos = at(5, 5);
    const foe = makeUnit({ id: 'e', side: 'alien', pos: at(8, 5) });
    const s = createGame({ map: OPEN, units: [c, foe], startingSide: 'alien', rng: mulberry32(1) });
    expect(visibleEnemies(s, 'alien').map((u) => u.id)).toEqual(['c1']);
    expect(aiStep(s)).toBe(true);
    expect(s.log.some((e) => e.type === 'shot' && e.targetId === 'c1')).toBe(true);
  });

  it('результат: триває, поки на полі є живі цивільні й бійці, навіть без ворогів', () => {
    const { m } = incidentMission('порятунок');
    const s = m.state;
    for (const u of s.units) if (u.side === 'alien') u.alive = false;
    expect(missionOutcome(s)).toBe('триває');
  });

  it('результат: евакуйовано не менше половини — перемога (решта загинула, бійці на полі)', () => {
    const s = incidentMission('порятунок').m.state;
    const c1 = s.units.find((u) => u.id === 'c1') as Unit;
    s.units = s.units.filter((u) => u !== c1);
    s.evacuated = [c1];
    (s.units.find((u) => u.id === 'c2') as Unit).alive = false;
    expect(missionOutcome(s)).toBe('перемога');
  });

  it('результат: усі цивільні загинули — поразка, живі бійці — уцілілі (поза ростером лише цивільні)', () => {
    const roster = createRoster(3);
    const squad = missionSquad(roster, 3);
    const s = incidentMission('порятунок', 5, 'west', squad).m.state;
    for (const u of s.units) if (u.civilian) u.alive = false;
    expect(missionOutcome(s)).toBe('поразка');
    const after = applyMissionResult(roster, s);
    expect(after.survivors.map((u) => u.id)).toEqual(squad.map((u) => u.id));
    expect(after.lost).toEqual([]);
    expect(roster.soldiers).toHaveLength(3);
  });

  it('результат: бійці вибули — поразка, а з евакуйованим бійцем — «евакуйовано»; евакуйований цивільний не йде в ростер', () => {
    const s = incidentMission('порятунок', 5, 'west', missionSquad(createRoster(3), 3)).m.state;
    for (const u of s.units) if (u.side === 'player' && !u.civilian) u.alive = false;
    expect(missionOutcome(s)).toBe('поразка');
    const s2 = incidentMission('порятунок', 5, 'west', missionSquad(createRoster(3), 3)).m.state;
    const [f1] = s2.units.filter((u) => u.side === 'player' && !u.civilian);
    for (const u of s2.units) if (u.side === 'player' && !u.civilian && u !== f1) u.alive = false;
    s2.units = s2.units.filter((u) => u !== f1);
    s2.evacuated = [f1];
    expect(missionOutcome(s2)).toBe('евакуйовано');
    // евакуйований цивільний (і загиблий другий) — поза ростером: applyMissionResult не падає
    const roster = createRoster(3);
    const squad = missionSquad(roster, 3);
    const s3 = incidentMission('порятунок', 5, 'west', squad).m.state;
    const c1 = s3.units.find((u) => u.id === 'c1') as Unit;
    s3.units = s3.units.filter((u) => u !== c1);
    s3.evacuated = [c1];
    (s3.units.find((u) => u.id === 'c2') as Unit).alive = false;
    expect(applyMissionResult(roster, s3).survivors.map((u) => u.id)).toEqual(squad.map((u) => u.id));
  });
});

describe('п23.5: «Порятунок» — межові результати (аудит PR #560, критерій 6)', () => {
  const evac = (s: GameState, ids: string[]) => {
    const out = s.units.filter((u) => ids.includes(u.id));
    s.units = s.units.filter((u) => !ids.includes(u.id));
    s.evacuated = [...(s.evacuated ?? []), ...out];
  };
  it('c1 евакуйований, c2 і бійці на полі — бій триває', () => {
    const s = incidentMission('порятунок').m.state;
    evac(s, ['c1']);
    expect(missionOutcome(s)).toBe('триває');
  });
  it('c1 евакуйований, c2 на полі, загін загинув — поразка (поріг не рятує загиблий загін)', () => {
    const s = incidentMission('порятунок').m.state;
    evac(s, ['c1']);
    for (const u of s.units) if (u.side === 'player' && !u.civilian) u.alive = false;
    expect(missionOutcome(s)).toBe('поразка');
  });
  it('c1 і бійці евакуйовані, c2 на полі — перемога; без c1 — «евакуйовано»', () => {
    const s = incidentMission('порятунок').m.state;
    const fighters = s.units.filter((u) => u.side === 'player' && !u.civilian).map((u) => u.id);
    evac(s, ['c1', ...fighters]);
    expect(missionOutcome(s)).toBe('перемога');
    const t = incidentMission('порятунок').m.state;
    evac(t, fighters);
    expect(missionOutcome(t)).toBe('евакуйовано');
  });
  it('частину бійців евакуйовано, решта на полі, цивільні загинули — поразка', () => {
    const s = incidentMission('порятунок').m.state;
    const [f1] = s.units.filter((u) => u.side === 'player' && !u.civilian);
    evac(s, [f1.id]);
    for (const u of s.units) if (u.civilian) u.alive = false;
    expect(missionOutcome(s)).toBe('поразка');
  });
});

describe('п23.5: «Якір Розриву» (ADR-0192 п. 15, EARS 7)', () => {
  it('якір у куті (17, 17): сторона ворогів, HP 12, броня 1; правило — кожні 3 ходи, до двох; бот іде до якоря', () => {
    const { m } = incidentMission('якір');
    const a = m.state.units.find((u) => u.anchor) as Unit;
    expect([a.id, a.side, a.pos, a.hp, a.maxHp, a.armor]).toEqual(['anchor', 'alien', ANCHOR_POS, ANCHOR_HP, 12, ANCHOR_ARMOR]);
    expect([ANCHOR_ARMOR, ANCHOR_EVERY, ANCHOR_MAX]).toEqual([1, 3, 2]);
    expect(objectiveOf(m.state, 'anchor')).toMatchObject({ id: 'anchor', every: 3, max: 2, turns: 0, called: 0 });
    expect(m.state.enemyZone).toEqual([ANCHOR_POS]);
    expect(objectiveOf(m.state, 'rescue')).toBeUndefined();
    expect(m.briefing.aliens).toBe(m.state.units.filter((u) => u.side === 'alien' && !u.anchor).length);
  });

  it('якір не рухається, не стріляє, не стає в дозор, ШІ його пропускає і огляду він не має', () => {
    const a = makeAnchor();
    a.pos = at(5, 5);
    const p = makeUnit({ id: 'p', side: 'player', pos: at(7, 5) });
    const s = createGame({ map: OPEN, units: [p, a], startingSide: 'alien' });
    expect(() => moveUnit(s, 'anchor', [at(5, 6)])).toThrow('Якір нерухомий');
    expect(() => resolveAttack(s, 'anchor', 'p', 'snap')).toThrow('Якір не стріляє');
    expect(() => setOverwatch(s, 'anchor')).toThrow('Якір не стає в дозор');
    expect(aiStep(s)).toBe(false);
    expect(visibleEnemies(s, 'alien')).toEqual([]);
    expect(visibleEnemies(s, 'player').map((u) => u.id)).toEqual(['anchor']);
  });

  // #1266: туман сторони й `sideSees` мають тих самих глядачів, що й перелік видимих ворогів
  it.each([
    ['якір', makeAnchor],
    ['вузол щита «Серця»', () => makeNode(0, at(0, 0))],
  ])('%s клітинок стороні не відкриває: туман, sideSees і видимі вороги узгоджені', (_name, make) => {
    const a = make();
    a.pos = at(6, 10);
    const p = makeUnit({ id: 'p', side: 'player', pos: at(3, 10) });
    const s = createGame({ map: OPEN, units: [p, a], startingSide: 'alien' });
    expect(visibleEnemies(s, 'alien')).toEqual([]);
    expect(sideSees(s, 'alien', p.pos)).toBe(false);
    expect(sideVisibleCells(s, 'alien').size).toBe(0);
    // звичайний демон на тому самому місці бачить
    const d = makeEnemy('demon', 'd', 0, at(6, 11));
    const t = createGame({ map: OPEN, units: [p, a, d], startingSide: 'alien' });
    expect(visibleEnemies(t, 'alien')).toEqual([p]);
    expect(sideSees(t, 'alien', p.pos)).toBe(true);
    expect(sideVisibleCells(t, 'alien').has('3,10')).toBe(true);
  });

  it('дозор «Ока» за межами його огляду: якір біля бійця ціль не підсвічує, демон — підсвічує', () => {
    const shots = (spotter: Unit): number => {
      const eye = makeEnemy('eye', 'eye', 0, at(18, 10)); // зброя б'є на 16, огляд — 12
      const p = makeUnit({ id: 'p', side: 'player', pos: at(3, 10), hp: 99, maxHp: 99 });
      spotter.pos = at(4, 14);
      const s = createGame({ map: OPEN, units: [p, eye, spotter], startingSide: 'alien' });
      setOverwatch(s, 'eye');
      endTurn(s);
      moveUnit(s, 'p', [at(3, 11)]);
      return s.log.filter((e) => e.type === 'shot').length;
    };
    expect(shots(makeAnchor())).toBe(0);
    expect(shots(makeEnemy('demon', 'd', 0, at(0, 0)))).toBe(1);
  });

  it('кличе демона поруч у кінці кожного 3-го ходу ворогів, не більше двох; бойовий RNG не зсувається', () => {
    const s = incidentMission('якір').m.state;
    const ref = incidentMission('якір').m.state;
    const before = s.units.length;
    const calls: number[] = [];
    for (let t = 1; t <= 12; t++) {
      endTurn(s); // хід гравця
      endTurn(s); // хід ворогів
      if (s.log.at(-2)?.type === 'anchor_call') calls.push(t);
    }
    expect(calls).toEqual([3, 6]);
    expect(objectiveOf(s, 'anchor')).toMatchObject({ turns: 12, called: 2 });
    const added = s.units.slice(before);
    expect(added.map((u) => [u.id, u.side, u.kind, u.alive])).toEqual([
      ['a4', 'alien', undefined, true], // загін 3 — ворогів 3 (a1–a3), покликані — a4, a5
      ['a5', 'alien', undefined, true],
    ]);
    for (const u of added) expect(Math.max(Math.abs(u.pos.x - ANCHOR_POS.x), Math.abs(u.pos.y - ANCHOR_POS.y))).toBe(1);
    expect(new Set(s.units.map((u) => u.id)).size).toBe(s.units.length);
    const ev = s.log.filter((e) => e.type === 'anchor_call');
    expect(ev).toEqual(added.map((u) => ({ type: 'anchor_call', anchorId: 'anchor', unitId: u.id, pos: u.pos })));
    expect(s.rng()).toBe(ref.rng()); // підкріплення — окремий генератор
    // детерміновано: той самий інцидент — ті самі клітинки й імена
    const again = incidentMission('якір').m.state;
    for (let t = 0; t < 12; t++) endTurn(again);
    expect(again.units.slice(before).map((u) => [u.id, u.name, u.pos])).toEqual(added.map((u) => [u.id, u.name, u.pos]));
  });

  it('загиблий якір не кличе; без вільних сусідніх клітинок — без підкріплення, лічильник не росте', () => {
    const s = incidentMission('якір').m.state;
    (s.units.find((u) => u.anchor) as Unit).alive = false;
    for (let t = 0; t < 12; t++) endTurn(s);
    expect(objectiveOf(s, 'anchor')?.called).toBe(0);
    const a = makeAnchor();
    a.pos = at(0, 0);
    const walls: GameMap = { width: 5, height: 5, blocked: new Set(['1,0', '0,1']) };
    const p = makeUnit({ id: 'p', side: 'player', pos: at(1, 1) });
    const t = createGame({ map: walls, units: [p, a] });
    t.objective = {
      kind: 'anchor',
      id: 'anchor',
      every: 1,
      max: 2,
      turns: 0,
      called: 0,
      rng: mulberry32(1),
      make: (k, pos) => makeEnemy('demon', 'r' + k, k, pos),
    };
    endTurn(t);
    endTurn(t);
    expect(objectiveOf(t, 'anchor')).toMatchObject({ turns: 1, called: 0 });
    expect(t.units).toHaveLength(2);
  });

  it('результат: якір знищено — перемога, навіть з живими ворогами; інші вороги знищені — бій триває; загін вибув — поразка', () => {
    const s = incidentMission('якір').m.state;
    for (const u of s.units) if (u.side === 'alien' && !u.anchor) u.alive = false;
    expect(missionOutcome(s)).toBe('триває');
    const w = incidentMission('якір').m.state;
    (w.units.find((u) => u.anchor) as Unit).alive = false;
    expect(w.units.some((u) => u.side === 'alien' && !u.anchor && u.alive)).toBe(true);
    expect(missionOutcome(w)).toBe('перемога');
    const l = incidentMission('якір').m.state;
    for (const u of l.units) if (u.side === 'player') u.alive = false;
    expect(missionOutcome(l)).toBe('поразка');
  });
});

describe('п23.5: авто-бій і бот загону (ADR-0192 п. 16)', () => {
  it('«Порятунок»: цивільний іде до зони висадки найкоротшим шляхом і евакуюється в ній', () => {
    const c = makeCivilian(0);
    c.pos = at(8, 2);
    const f = makeUnit({ id: 'f', side: 'player', pos: at(2, 8) });
    const s = createGame({ map: OPEN, units: [f, c], evacZone: squadZone(3) });
    s.objective = { kind: 'rescue', need: 1 };
    botTurn(s);
    expect(c.pos).toEqual(at(3, 2)); // 5 кроків до (3, 2) — найближчої клітинки зони
    expect(s.evacuated?.map((u) => u.id)).toEqual(['c1']); // 5 + 2 AP евакуації з 10
    expect(missionOutcome(s)).toBe('перемога');
  });

  it('«Порятунок»: боєць без видимого ворога іде до живих цивільних, а не до зони ворогів', () => {
    const c = makeCivilian(0);
    c.pos = at(2, 17);
    const f = makeUnit({ id: 'f', side: 'player', pos: at(2, 2) });
    const foe = makeUnit({ id: 'e', side: 'alien', pos: at(19, 0) });
    const walls: GameMap = { width: 20, height: 20, blocked: new Set(['17,0', '17,1', '18,1', '19,1']) };
    const s = createGame({ map: walls, units: [f, c, foe], evacZone: [at(0, 0)] });
    s.objective = { kind: 'rescue', need: 1 };
    const fy = f.pos.y;
    botTurn(s);
    expect(f.pos.y).toBeGreaterThan(fy);
    expect(f.pos.x).toBe(2);
  });

  it('«Порятунок»: боєць поруч із цивільним (≤ 4) без видимого ворога іде попереду, до зони висадки', () => {
    const c = makeCivilian(0);
    c.pos = at(12, 12);
    const f = makeUnit({ id: 'f', side: 'player', pos: at(12, 10) });
    const s = createGame({ map: OPEN, units: [f, c], evacZone: squadZone(3) });
    s.objective = { kind: 'rescue', need: 1 };
    botTurn(s);
    expect(f.pos.x + f.pos.y).toBeLessThan(22); // ближче до (2, 2), а не до цивільного
    expect(Math.max(Math.abs(f.pos.x - 2), Math.abs(f.pos.y - 2))).toBeLessThan(10);
  });

  it('трофеї: знищений якір — не трофей, покликаний демон — трофей демона', () => {
    const s = incidentMission('якір').m.state;
    for (let t = 0; t < 6; t++) endTurn(s);
    for (const u of s.units) if (u.side === 'alien') u.alive = false;
    const r = createResearch();
    const got = awardTrophies(r, s, 'перемога');
    // п75.2 (ADR-0352 п. 1): трофей дає кожен ворог місії, крім якоря
    const foes = s.units.filter((u) => u.side === 'alien' && !u.anchor);
    expect(Object.values(got).reduce((a, b) => (a ?? 0) + (b ?? 0), 0)).toBe(foes.length);
  });

  it('«Якір»: ціль першою — якір у межах пострілу, а не найближчий ворог', () => {
    const f = makeUnit({ id: 'f', side: 'player', pos: at(5, 5) });
    const near = makeUnit({ id: 'e', side: 'alien', pos: at(6, 5) });
    const a = makeAnchor();
    a.pos = at(5, 9); // лінія вогню не через ближнього ворога
    const s = createGame({ map: OPEN, units: [f, near, a], rng: mulberry32(3) });
    s.objective = {
      kind: 'anchor',
      id: 'anchor',
      every: 3,
      max: 2,
      turns: 0,
      called: 0,
      rng: mulberry32(1),
      make: (k, pos) => makeEnemy('demon', 'r' + k, k, pos),
    };
    botTurn(s);
    const shots = s.log.filter((e) => e.type === 'shot');
    expect(shots.length).toBeGreaterThan(0);
    expect(shots[0]).toMatchObject({ shooterId: 'f', targetId: 'anchor' });
  });

  it.each(['порятунок', 'якір'] as const)('авто-бій «%s» завершується і детермінований на 12 сідах', (type) => {
    const outcomes: string[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const a = incidentMission(type, seed).m.state;
      const b = incidentMission(type, seed).m.state;
      const ra = autoBattle(a);
      const rb = autoBattle(b);
      expect(ra).toEqual(rb);
      expect(a.log).toEqual(b.log);
      expect(ra.outcome).not.toBe('триває');
      outcomes.push(ra.outcome);
      if (type === 'порятунок' && ra.outcome === 'перемога') {
        expect((a.evacuated ?? []).filter((u) => u.civilian).length).toBeGreaterThanOrEqual(RESCUE_NEED);
      }
      if (type === 'якір' && ra.outcome === 'перемога') expect(a.units.find((u) => u.anchor)?.alive).toBe(false);
    }
    expect(outcomes).toContain('перемога');
  });

  it('стандартний солдат місії — без поля civilian (загін і ростер як до п23.5)', () => {
    expect(makeSoldier('s', 'S').civilian).toBeUndefined();
    expect(units(incidentMission('якір').m.state, (u) => u.civilian === true)).toEqual([]);
  });
});
