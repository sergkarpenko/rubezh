// п26.4 (ADR-0216; ADR-0213 п. 14–18; EARS 5–7 Фази 26): ядро ситуацій — висадка за сідом і засідка,
// підкріплення місії зонда, бочки «Промзони», темрява «Нетрів», балкони «Шпилів».
import { describe, expect, it } from 'vitest';
import {
  BALCONY_ACCURACY,
  BALCONY_VISION,
  RIFLE,
  VISION_RANGE,
  barrelChainZone,
  calculateHitChance,
  coverOf,
  createGame,
  endTurn,
  getUnit,
  hasTerrainLine,
  inView,
  inViewRange,
  isImpassable,
  makeUnit,
  moveUnit,
  mulberry32,
  resolveAttack,
  shootBarrel,
  shotBonus,
  setOverwatch,
  sideSees,
  throwGrenade,
  viewRange,
  type GameMap,
  type GameState,
  type Unit,
  type Vec2,
} from './combat';
import { sideVisibleCells } from './map';
import { aiStep } from './ai';
import { coverStep } from './ai-utils';
import { autoBattle } from './ai-bot';
import { advanceTime, createGeoGame, type GeoState } from './geo';
import { GOLEM_LIMIT, enemyMix, kindsForThreat, makeEnemy } from './enemies';
import { REGION_IDS, REGION_OF, type RegionId } from './regions';
import {
  ALIEN_SPAWN,
  BALCONIES,
  BARRELS,
  DARK_VISION,
  FLANK_COVER_PRESETS,
  LANTERNS,
  REINFORCE_WARN_AFTER,
  SQUAD_SPAWN,
  createIncidentMission,
  createMission,
  districtMap,
  flankCoverFor,
  makeSoldier,
  missionSeed,
  reachable,
  reinforceCount,
  squadZone,
  type Mission,
} from './mission';
import { AMBUSH_CHANCE, MISSION_CORNERS, missionLanding, mirrorZone } from './landing';
import { zoneCells } from './district-map';
import type { IncidentsState } from './incidents';

const k = (p: Vec2): string => p.x + ',' + p.y;
const cellOf = (c: string): Vec2 => {
  const [x, y] = c.split(',').map(Number);
  return { x, y };
};
// Клітинка геосцени в районі r (перша за розкладом REGION_OF).
function regionCell(r: RegionId): Vec2 {
  for (let y = 0; y < REGION_OF.length; y++) for (let x = 0; x < REGION_OF[y].length; x++) if (REGION_OF[y][x] === r) return { x, y };
  throw new Error(r);
}
function geoWith(region: RegionId, seed: number): GeoState {
  const g = createGeoGame({ seed: 9, spawnChance: 0 });
  advanceTime(g, 0);
  g.minute = seed * 30;
  const pos = regionCell(region);
  g.probes.push({
    id: 'probe' + seed,
    kind: 'збирач',
    pos: { ...pos },
    target: { ...pos },
    detected: true,
    status: 'приземлився',
    landedTicksLeft: 16,
  });
  return g;
}
function probeMission(region: RegionId, seed: number, threat = 0): { m: Mission; seed: number } {
  const g = geoWith(region, seed);
  const squad = [makeSoldier('s1', 'Іван'), makeSoldier('s2', 'Олена'), makeSoldier('s3', 'Тарас')];
  return { m: createMission(g, 'probe' + seed, { squad, threat }), seed: missionSeed(g, 'probe' + seed) };
}
function incidentMission(region: RegionId, seed: number, threat = 0): Mission {
  const g = geoWith(region, seed);
  const incidents: IncidentsState = {
    list: [{ id: 'incident' + seed, type: 'якір', region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
    nextId: seed + 1,
    day: 1,
  };
  return createIncidentMission(g, incidents, 'incident' + seed, { threat });
}
const open = (map: GameMap, units: Unit[], side: 'player' | 'alien' = 'player', rng: () => number = mulberry32(5)): GameState =>
  createGame({ map, units, rng, startingSide: side, cover: true });
const field = (extra: Partial<GameMap> = {}): GameMap => ({ width: 20, height: 20, blocked: new Set(), ...extra });
const soldier = (id: string, pos: Vec2): Unit => makeUnit({ id, side: 'player', pos, weapon: { ...RIFLE }, firingAccuracy: 0.6 });
const always = (v: number) => () => v;

describe('п26.4: висадка за сідом (missionLanding, EARS 6)', () => {
  it('кут загону — будь-який з чотирьох, ворогів — сусідній по горизонталі чи вертикалі; засідка ≈ 1 з 3', () => {
    const squads = new Set<string>();
    let ambush = 0;
    let vertical = 0;
    for (let seed = 1; seed <= 3000; seed++) {
      const l = missionLanding(seed);
      squads.add(k(l.squad));
      expect(MISSION_CORNERS.some((c) => k(c) === k(l.enemy))).toBe(true);
      // протилежні кути по одній осі: інша координата та сама (діагоналі немає — рішення власника)
      expect((l.squad.x === l.enemy.x) !== (l.squad.y === l.enemy.y)).toBe(true);
      if (l.squad.x === l.enemy.x) vertical++;
      if (l.ambush) ambush++;
    }
    expect(squads.size).toBe(4);
    expect(vertical / 3000).toBeGreaterThan(0.45);
    expect(vertical / 3000).toBeLessThan(0.55);
    expect(ambush / 3000).toBeGreaterThan(AMBUSH_CHANCE - 0.04);
    expect(ambush / 3000).toBeLessThan(AMBUSH_CHANCE + 0.04);
  });

  it('mirrorZone: зона кута (2, 2) — віддзеркалення до іншого кута; до того самого кута — без змін', () => {
    expect(mirrorZone(SQUAD_SPAWN, { x: 2, y: 2 }, { x: 2, y: 2 })).toEqual(SQUAD_SPAWN);
    expect(mirrorZone(SQUAD_SPAWN, { x: 2, y: 2 }, { x: 17, y: 17 })).toEqual([
      { x: 17, y: 17 },
      { x: 16, y: 17 },
      { x: 17, y: 16 },
    ]);
    expect(mirrorZone(ALIEN_SPAWN, { x: 17, y: 2 }, { x: 2, y: 2 })).toEqual([
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 2, y: 3 },
    ]);
  });

  it('мапа місії зонда: чотири кути 3 × 3 чисті й досяжні з (2, 2) — 4 райони × 40 сідів', () => {
    const corners = [...zoneCells(MISSION_CORNERS)].map(cellOf);
    for (const r of REGION_IDS)
      for (let seed = 1; seed <= 40; seed++) {
        const map = districtMap(r, seed * 7919, true);
        for (const c of corners) expect(isImpassable(map, c)).toBe(false);
        expect(reachable(map, { x: 2, y: 2 }, corners)).toBe(true);
      }
  });

  it('місія зонда: загін і вороги — у кутах за сідом, зона евакуації й патруль — кут загону; бойовий RNG і склад — ті самі', () => {
    let ambushes = 0;
    for (let s = 1; s <= 40; s++) {
      const { m, seed } = probeMission(REGION_IDS[s % 4], s);
      const l = missionLanding(seed);
      const squad = m.state.units.filter((u) => u.side === 'player');
      expect(squad.map((u) => u.pos)).toEqual(mirrorZone(SQUAD_SPAWN, SQUAD_SPAWN[0], l.squad));
      expect(m.state.evacZone).toEqual(mirrorZone(squadZone(3), SQUAD_SPAWN[0], l.squad));
      expect(m.state.landing).toEqual(mirrorZone(SQUAD_SPAWN, SQUAD_SPAWN[0], l.squad));
      expect(m.state.enemyZone).toEqual(mirrorZone(ALIEN_SPAWN, ALIEN_SPAWN[0], l.enemy));
      const aliens = m.state.units.filter((u) => u.side === 'alien');
      const zone = zoneCells([l.enemy]);
      for (const a of aliens) expect(zone.has(k(a.pos)) || a.ambush === true).toBe(true);
      if (aliens.some((a) => a.ambush)) ambushes++;
      // бойовий RNG не зсувається, склад — той самий генератор
      const ref = mulberry32(seed);
      expect(m.state.rng()).toBe(ref());
      expect(aliens.map((a) => a.kind ?? 'demon')).toEqual(enemyMix(kindsForThreat(0), aliens.length, seed));
    }
    expect(ambushes).toBeGreaterThan(0);
  });

  it('засідка: 1–2 не гончаки в дозорі на клітинці з укриттям від кута загону, без лінії огляду з клітинок зони загону', () => {
    let seen = 0;
    for (let s = 1; s <= 80; s++) {
      const { m, seed } = probeMission(REGION_IDS[s % 4], s, 30);
      const l = missionLanding(seed);
      const amb = m.state.units.filter((u) => u.ambush);
      if (!l.ambush) {
        expect(amb).toHaveLength(0);
        continue;
      }
      seen++;
      const n = m.state.units.filter((u) => u.side === 'alien').length;
      expect(amb.length).toBeLessThanOrEqual(Math.min(2, Math.max(1, Math.floor(n / 2))));
      const range = m.state.map.vision ?? VISION_RANGE;
      for (const a of amb) {
        expect(a.kind).not.toBe('hound');
        expect(a.overwatch).toBe(true);
        expect(coverOf(m.state.map, a.pos, l.squad)).not.toBe('none');
        for (const z of m.state.evacZone ?? [])
          expect(Math.max(Math.abs(z.x - a.pos.x), Math.abs(z.y - a.pos.y)) > range || !hasTerrainLine(m.state, z, a.pos)).toBe(true);
      }
    }
    expect(seen).toBeGreaterThan(10);
  });

  // ADR-0377 п. 7: трутень у дозорі в кишені без шляху з висадки — загін його не бачить і не дійде, бій стояв до межі
  // півходів (#1376, #1397). На цих місіях раніше найближча клітинка засідки, що дісталась трутневі, була саме такою.
  it('засідка зі зграєю: трутень — лише на клітинці, досяжній з висадки', () => {
    for (const s of [3773, 3963, 5791, 6478, 7901, 8415]) {
      const { m, seed } = probeMission(REGION_IDS[s % 4], s, 20);
      const drones = m.state.units.filter((u) => u.kind === 'swarm');
      expect(drones).toHaveLength(3);
      expect(drones.some((u) => u.ambush)).toBe(true);
      expect(new Set(m.state.units.map((u) => k(u.pos))).size).toBe(m.state.units.length);
      for (const u of drones) expect(reachable(m.state.map, missionLanding(seed).squad, [u.pos]), `місія ${s}, ${u.id}`).toBe(true);
    }
  });

  it('п26.6 (252 (д)): засідка в «Нетрях» — засідник не на освітленій клітинці, яку видно з зони загону (ліхтарі — огляд до 12)', () => {
    let seen = 0;
    for (let s = 1; s <= 160 && seen < 12; s++) {
      const { m, seed } = probeMission('south', s, 30);
      if (!missionLanding(seed).ambush) continue;
      const amb = m.state.units.filter((u) => u.ambush);
      if (amb.length === 0) continue;
      seen++;
      expect(m.state.map.vision).toBe(DARK_VISION);
      for (const a of amb)
        for (const z of m.state.evacZone ?? [])
          expect(inViewRange(m.state, z, DARK_VISION, a.pos) && hasTerrainLine(m.state, z, a.pos)).toBe(false);
      // освітлені клітинки на мапі є — правило ліхтарів (огляд до 12) справді в грі
      expect([...(m.state.map.lit ?? [])].length).toBeGreaterThan(0);
    }
    expect(seen).toBeGreaterThanOrEqual(5);
  }, 30_000);

  it('засідник до контакту тримає дозор на місці, контакт знімає позначку', () => {
    const a = makeEnemy('demon', 'a1', 0, { x: 10, y: 10 });
    a.ambush = true;
    // темрява: огляд 8, боєць за 9 клітинок — сторона ворогів його не бачить
    const st = open(field({ vision: DARK_VISION }), [soldier('s1', { x: 19, y: 19 }), a], 'alien');
    while (aiStep(st, [{ x: 18, y: 18 }]));
    expect(a.pos).toEqual({ x: 10, y: 10 }); // патрулем не пішов
    expect(a.overwatch).toBe(true);
    expect(a.ambush).toBe(true);
    endTurn(st);
    getUnit(st, 's1').pos = { x: 10, y: 14 }; // боєць у полі зору
    endTurn(st);
    aiStep(st, [{ x: 18, y: 18 }]);
    expect(a.ambush).toBe(false);
  });

  it('інцидент — кути (2, 2) і (17, 2), як до п26.4: висадки за сідом і засідки немає', () => {
    for (let s = 1; s <= 12; s++) {
      const m = incidentMission(REGION_IDS[s % 4], s);
      expect(m.state.units.filter((u) => u.side === 'player').map((u) => u.pos)).toEqual(SQUAD_SPAWN);
      expect(m.state.landing).toBeUndefined();
      expect(m.state.units.some((u) => u.ambush)).toBe(false);
    }
  });
});

describe('п26.4: підкріплення місії зонда (EARS 5)', () => {
  it('reinforceCount: < 20 — 0, з 20 — 1, з 40 — 2; брифінг показує число; інцидент — без підкріплень', () => {
    expect([0, 19, 20, 39, 40, 90].map(reinforceCount)).toEqual([0, 0, 1, 1, 2, 2]);
    expect(probeMission('west', 3, 19).m.state.reinforce).toBeUndefined();
    expect(probeMission('west', 3, 19).m.briefing.reinforce).toBeUndefined();
    const { m } = probeMission('west', 3, 45);
    expect(m.state.reinforce?.count).toBe(2);
    expect(m.briefing.reinforce).toBe(2);
    expect(incidentMission('west', 3, 45).state.reinforce).toBeUndefined();
  });

  it('⚑ після 3-го ходу ворогів — клітинка краю поза оглядом загону; поява на початку 4-го — з AP, бойовий RNG не зсувається', () => {
    const { m, seed } = probeMission('east', 11, 45);
    const st = m.state;
    const before = st.units.length;
    const ref = mulberry32(seed);
    for (let t = 0; t < REINFORCE_WARN_AFTER; t++) {
      endTurn(st); // кінець ходу загону
      expect(st.log.some((e) => e.type === 'reinforce_warn')).toBe(false);
      endTurn(st); // кінець ходу ворогів
    }
    const warn = st.log.find((e) => e.type === 'reinforce_warn');
    expect(warn).toBeDefined();
    const cells = warn?.type === 'reinforce_warn' ? warn.cells : [];
    expect(cells).toHaveLength(2);
    for (const c of cells) {
      expect(c.x === 0 || c.y === 0 || c.x === 19 || c.y === 19).toBe(true);
      expect(isImpassable(st.map, c)).toBe(false);
      expect(sideSees(st, 'player', c)).toBe(false);
    }
    expect(st.units.length).toBe(before);
    endTurn(st); // кінець ходу загону → початок 4-го ходу ворогів
    const arrived = st.units.slice(before);
    expect(arrived).toHaveLength(2);
    expect(st.log.filter((e) => e.type === 'reinforce')).toHaveLength(2);
    for (const u of arrived) {
      expect(u.side).toBe('alien');
      expect(u.ap).toBe(u.maxAp);
      expect(u.champion).toBeUndefined();
    }
    expect(new Set(arrived.map((u) => k(u.pos))).size).toBe(2); // друга — найближча вільна до розриву
    expect(st.units.filter((u) => u.kind === 'golem').length).toBeLessThanOrEqual(GOLEM_LIMIT);
    expect(st.rng()).toBe(ref());
    // одна хвиля за бій
    for (let t = 0; t < 6; t++) endTurn(st);
    expect(st.units.length).toBe(before + 2);
  });

  it('клітинка розриву зайнята — поява на найближчій вільній', () => {
    const { m } = probeMission('north', 5, 25);
    const st = m.state;
    for (let t = 0; t < REINFORCE_WARN_AFTER * 2; t++) endTurn(st);
    const warn = st.log.find((e) => e.type === 'reinforce_warn');
    const rift = warn?.type === 'reinforce_warn' ? warn.cells[0] : { x: -1, y: -1 };
    st.units[0].pos = { ...rift }; // боєць став на клітинку розриву
    endTurn(st);
    const u = st.units[st.units.length - 1];
    expect(k(u.pos)).not.toBe(k(rift));
    // аудит PR #584 (ADR-0213 п. 14): найближча вільна клітинка краю мапи, не глибше в мапу
    const onEdge = (c: Vec2): boolean => c.x === 0 || c.y === 0 || c.x === 19 || c.y === 19;
    expect(onEdge(u.pos)).toBe(true);
    let best = Infinity;
    for (let y = 0; y < 20; y++)
      for (let x = 0; x < 20; x++) {
        const c = { x, y };
        if (!onEdge(c) || isImpassable(st.map, c) || st.units.some((o) => o !== u && o.alive && k(o.pos) === k(c))) continue;
        best = Math.min(best, Math.abs(x - rift.x) + Math.abs(y - rift.y));
      }
    expect(Math.abs(u.pos.x - rift.x) + Math.abs(u.pos.y - rift.y)).toBe(best);
  });
});

describe('п26.4: особливості мап районів (EARS 7)', () => {
  it('«Промзона» — 2–3 бочки: низька перешкода, досяжність кутів; «Нетрі» — огляд 8 і ліхтарі; «Шпилі» — 2–4 балкони; «Порт» — без змін', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const east = districtMap('east', seed * 31, true);
      const n = east.barrels?.size ?? 0;
      expect(n).toBeGreaterThanOrEqual(BARRELS[0]);
      expect(n).toBeLessThanOrEqual(BARRELS[1]);
      for (const b of east.barrels ?? []) {
        expect(east.low?.has(b)).toBe(true);
        expect(east.blocked.has(b)).toBe(false);
      }
      expect(reachable(east, { x: 2, y: 2 }, [...zoneCells(MISSION_CORNERS)].map(cellOf))).toBe(true);
      const south = districtMap('south', seed * 31, true);
      expect(south.vision).toBe(DARK_VISION);
      expect((south.lit?.size ?? 0) > 0).toBe(true);
      expect(south.lit?.size ?? 0).toBeLessThanOrEqual(LANTERNS[1] * 9);
      const north = districtMap('north', seed * 31, true);
      expect(north.balconies?.size ?? 0).toBeGreaterThanOrEqual(BALCONIES[0]);
      expect(north.balconies?.size ?? 0).toBeLessThanOrEqual(BALCONIES[1]);
      const west = districtMap('west', seed * 31, true);
      expect(west.barrels ?? west.balconies ?? west.vision ?? west.lit).toBeUndefined();
    }
  });

  it('інцидент: особливості району теж (бочки «Промзони»); рельєф — без чотирьох кутів', () => {
    const map = incidentMission('east', 4).state.map;
    expect((map.barrels?.size ?? 0) > 0).toBe(true);
  });

  it('темрява: огляд 8 — клітинку за 10 не видно, підсвічену ліхтарем — видно', () => {
    const lit = new Set(['12,2']);
    const map = field({ vision: DARK_VISION, lit });
    const s = soldier('s1', { x: 2, y: 2 });
    const a = makeEnemy('demon', 'a1', 0, { x: 12, y: 3 });
    const st = open(map, [s, a]);
    expect(viewRange(st, s)).toBe(DARK_VISION);
    const cells = sideVisibleCells(st, 'player');
    expect(cells.has('10,2')).toBe(true);
    expect(cells.has('11,2')).toBe(false);
    expect(cells.has('12,2')).toBe(true); // ліхтар
    expect(sideSees(st, 'player', a.pos)).toBe(false); // ворог за 10 у темряві
    expect(inView(st, s, { x: 12, y: 2 })).toBe(true);
    // без особливостей — як до п26.4
    expect(viewRange(open(field(), [s]), s)).toBe(VISION_RANGE);
  });

  it('ліхтар світить не далі VISION_RANGE: підсвічену клітинку за 12 видно, за 13 — ні', () => {
    const s = soldier('s1', { x: 0, y: 2 });
    const st = open(field({ vision: DARK_VISION, lit: new Set(['12,2', '13,5']) }), [s]);
    const cells = sideVisibleCells(st, 'player');
    expect(cells.has('12,2')).toBe(true);
    expect(cells.has('13,5')).toBe(false);
  });

  it('дозор у темряві: ворог за 9 клітинок (у дальності зброї, поза оглядом 8) — без реакційного пострілу; за 8 — постріл', () => {
    const run = (x: number): number => {
      const s = soldier('s1', { x: 2, y: 2 });
      const a = makeEnemy('demon', 'a1', 0, { x, y: 3 });
      const st = open(field({ vision: DARK_VISION }), [s, a]);
      setOverwatch(st, 's1');
      endTurn(st);
      moveUnit(st, 'a1', [{ x, y: 2 }]);
      return st.log.filter((e) => e.type === 'shot').length;
    };
    expect(run(11)).toBe(0); // d = 9: сторона загону ворога не бачить
    expect(run(10)).toBe(1); // d = 8
  });

  it('балкон: огляд +2 і точність +0,1 тому, хто на ньому', () => {
    const map = field({ balconies: new Set(['2,2']) });
    const s = soldier('s1', { x: 2, y: 2 });
    const t = makeEnemy('demon', 'a1', 0, { x: 10, y: 2 });
    const st = open(map, [s, t]);
    expect(viewRange(st, s)).toBe(VISION_RANGE + BALCONY_VISION);
    expect(shotBonus(st, s)).toBe(BALCONY_ACCURACY);
    expect(shotBonus(st, t)).toBe(0);
    const p = calculateHitChance(s, 'snap', undefined, undefined, shotBonus(st, s));
    expect(p).toBeCloseTo((0.6 + BALCONY_ACCURACY) * RIFLE.modes.snap.accuracyMod * 1, 10);
    // кидок між шансом без балкона і з ним — влучання лише з балкона
    const base = calculateHitChance(s, 'snap', 'none');
    const roll = (base + calculateHitChance(s, 'snap', 'none', undefined, BALCONY_ACCURACY)) / 2;
    const st2 = createGame({
      map,
      units: [soldier('s1', { x: 2, y: 2 }), makeEnemy('demon', 'a1', 0, { x: 10, y: 2 })],
      rng: always(roll),
      cover: true,
    });
    expect(resolveAttack(st2, 's1', 'a1', 'snap').shots[0].hit).toBe(true);
    const st3 = createGame({
      map: field(),
      units: [soldier('s1', { x: 2, y: 2 }), makeEnemy('demon', 'a1', 0, { x: 10, y: 2 })],
      rng: always(roll),
      cover: true,
    });
    expect(resolveAttack(st3, 's1', 'a1', 'snap').shots[0].hit).toBe(false);
  });

  it('балкон: бонус точності і в реакційному пострілі дозору', () => {
    const shot = (balcony: boolean): boolean => {
      const s = soldier('s1', { x: 2, y: 2 });
      const a = makeEnemy('demon', 'a1', 0, { x: 10, y: 3 });
      const map = field(balcony ? { balconies: new Set(['2,2']) } : {});
      // кидок між шансом реакції без балкона і з ним (0,7 — штраф дозору, ×1,2 — ціль без укриття)
      const base = 0.6 * RIFLE.modes.snap.accuracyMod * 0.7 * 1.2;
      const up = (0.6 + BALCONY_ACCURACY) * RIFLE.modes.snap.accuracyMod * 0.7 * 1.2;
      const st = open(map, [s, a], 'player', always((base + up) / 2));
      setOverwatch(st, 's1');
      endTurn(st);
      moveUnit(st, 'a1', [{ x: 10, y: 2 }]);
      const e = st.log.find((x) => x.type === 'shot');
      return e?.type === 'shot' && e.hit;
    };
    expect(shot(true)).toBe(true);
    expect(shot(false)).toBe(false);
  });

  it('ШІ серед рівних клітинок ходу обирає балкон (coverStep)', () => {
    // стіна (3, 10) — до цілі (15, 10) рівні клітинки (4, 9) і (4, 11): відстань 11, шлях 3
    for (const b of ['4,9', '4,11']) {
      const d = makeEnemy('demon', 'a1', 0, { x: 2, y: 10 });
      const t = soldier('s1', { x: 15, y: 10 });
      const st = open(field({ blocked: new Set(['3,10']), balconies: new Set([b]) }), [t, d], 'alien');
      const greedy = [
        { x: 2, y: 9 },
        { x: 3, y: 9 },
        { x: 4, y: 9 },
      ];
      const path = coverStep(st, d, t, [t], greedy, 3);
      expect(path && k(path[path.length - 1])).toBe(b);
    }
  });
});

describe('п26.6 (ADR-0218): фланг ворога за пресетом — місія зонда й інцидент', () => {
  it('flankCoverFor: «легкий» і «норма» — так, «складний» і без пресету — ні; поле стану бою — за пресетом', () => {
    expect(FLANK_COVER_PRESETS).toEqual(['легкий', 'норма']);
    expect([flankCoverFor('легкий'), flankCoverFor('норма'), flankCoverFor('складний'), flankCoverFor()]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    for (const [preset, want] of [
      ['норма', true],
      ['складний', undefined],
      [undefined, undefined],
    ] as const) {
      const g = geoWith('west', 3);
      const squad = [makeSoldier('s1', 'Іван'), makeSoldier('s2', 'Олена'), makeSoldier('s3', 'Тарас')];
      expect(createMission(g, 'probe3', { squad, ...(preset ? { preset } : {}) }).state.flankCover).toBe(want);
      const incidents: IncidentsState = {
        list: [{ id: 'incident3', type: 'якір', region: 'west', pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
        nextId: 4,
        day: 1,
      };
      expect(createIncidentMission(g, incidents, 'incident3', { ...(preset ? { preset } : {}) }).state.flankCover).toBe(want);
    }
  });
});

describe('п26.4: бочки «Промзони» — постріл, граната, ланцюг (EARS 7)', () => {
  const barrels = (cells: string[]): GameMap => field({ barrels: new Set(cells), low: new Set(cells) });

  it('влучання по бочці — вибух у хресті: шкода обом сторонам, бочка зникає з мапи', () => {
    const st = open(
      barrels(['10,5']),
      [soldier('s1', { x: 2, y: 5 }), soldier('s2', { x: 10, y: 6 }), makeEnemy('demon', 'a1', 0, { x: 11, y: 5 })],
      'player',
      always(0)
    );
    expect(shootBarrel(st, 's1', { x: 10, y: 5 }, 'snap').hit).toBe(true);
    const boom = st.log.find((e) => e.type === 'grenade');
    expect(boom?.type === 'grenade' && boom.barrel).toBe(true);
    expect(boom?.type === 'grenade' && boom.hits.map((h) => h.unitId).sort()).toEqual(['a1', 's2']);
    expect(getUnit(st, 's2').hp).toBeLessThan(10);
    expect(getUnit(st, 'a1').hp).toBeLessThan(10);
    expect(st.map.barrels?.has('10,5')).toBe(false);
    expect(st.map.low?.has('10,5')).toBe(false);
    expect(getUnit(st, 's1').ap).toBe(10 - RIFLE.modes.snap.apCost);
  });

  it('промах — бочка стоїть; черга — до першого влучання; без бочки, поза дальністю — помилка', () => {
    const st = open(barrels(['10,5']), [soldier('s1', { x: 2, y: 5 })], 'player', always(0.99));
    expect(shootBarrel(st, 's1', { x: 10, y: 5 }, 'auto').hit).toBe(false);
    expect(st.log.filter((e) => e.type === 'barrel_shot')).toHaveLength(RIFLE.modes.auto.shots);
    expect(st.map.barrels?.has('10,5')).toBe(true);
    expect(() => shootBarrel(st, 's1', { x: 9, y: 5 }, 'snap')).toThrow('Тут немає бочки');
    const far = open(barrels(['19,19']), [soldier('s1', { x: 0, y: 0 })], 'player');
    expect(() => shootBarrel(far, 's1', { x: 19, y: 19 }, 'snap')).toThrow('поза дальністю');
  });

  it('ланцюг: бочка в хресті вибуху вибухає слідом; граната підриває бочку у своїй зоні', () => {
    const st = open(barrels(['10,5', '11,5']), [soldier('s1', { x: 2, y: 5 })], 'player', always(0));
    shootBarrel(st, 's1', { x: 10, y: 5 }, 'snap');
    expect(st.log.filter((e) => e.type === 'grenade' && e.barrel)).toHaveLength(2);
    expect(st.map.barrels?.size).toBe(0);
    const g = createGame({
      map: barrels(['6,5']),
      units: [soldier('s1', { x: 2, y: 5 }), makeEnemy('demon', 'a1', 0, { x: 6, y: 6 })],
      rng: always(0),
      items: { s1: { medkit: false, grenade: true } },
      cover: true,
    });
    throwGrenade(g, 's1', { x: 5, y: 5 });
    const events = g.log.filter((e) => e.type === 'grenade');
    expect(events.map((e) => (e.type === 'grenade' && e.barrel) === true)).toEqual([false, true]);
    expect(getUnit(g, 'a1').hp).toBeLessThan(10);
  });

  it('ШІ стріляє по бочці, коли в хресті ≥ 2 видимих бійців і жодного свого; свій у зоні — ні', () => {
    const units = (): Unit[] => [
      soldier('s1', { x: 10, y: 4 }),
      soldier('s2', { x: 10, y: 6 }),
      makeEnemy('demon', 'a1', 0, { x: 4, y: 5 }),
    ];
    const st = open(barrels(['10,5']), units(), 'alien', always(0));
    aiStep(st);
    expect(st.log.some((e) => e.type === 'barrel_shot')).toBe(true);
    const u2 = units();
    u2.push(makeEnemy('demon', 'a2', 1, { x: 11, y: 5 }));
    const st2 = open(barrels(['10,5']), u2, 'alien', always(0));
    aiStep(st2);
    expect(st2.log.some((e) => e.type === 'barrel_shot')).toBe(false);
    // один боєць у хресті — поріг BARREL_MIN_FOES 2 не досягнуто (другий боєць поза хрестом)
    const u3 = [soldier('s1', { x: 10, y: 4 }), soldier('s2', { x: 14, y: 9 }), makeEnemy('demon', 'a1', 0, { x: 4, y: 5 })];
    const st3 = open(barrels(['10,5']), u3, 'alien', always(0));
    aiStep(st3);
    expect(st3.log.some((e) => e.type === 'barrel_shot')).toBe(false);
  });

  it('п26.6 (252 (д)): ШІ не стріляє по бочці, коли ланцюг дістане свого (свій — у хресті другої бочки)', () => {
    const units = (): Unit[] => [
      soldier('s1', { x: 10, y: 4 }),
      soldier('s2', { x: 10, y: 6 }),
      makeEnemy('demon', 'a1', 0, { x: 4, y: 5 }),
      makeEnemy('demon', 'a2', 1, { x: 12, y: 5 }),
    ];
    const st = open(barrels(['10,5', '11,5']), units(), 'alien', always(0));
    expect(barrelChainZone(st.map, { x: 10, y: 5 }).map(k)).toContain('12,5');
    aiStep(st);
    expect(st.log.some((e) => e.type === 'barrel_shot')).toBe(false);
    // без другої бочки свій поза хрестом — ШІ стріляє, як до п26.6
    const st2 = open(barrels(['10,5']), units(), 'alien', always(0));
    aiStep(st2);
    expect(st2.log.some((e) => e.type === 'barrel_shot')).toBe(true);
  });

  it("п26.6: barrelChainZone — об'єднання хрестів бочок ланцюга без повторів; не бочка — порожньо", () => {
    const map = barrels(['10,5', '11,5', '15,15']);
    const zone = barrelChainZone(map, { x: 10, y: 5 }).map(k).sort();
    expect(zone).toEqual(['10,4', '10,5', '10,6', '11,4', '11,5', '11,6', '12,5', '9,5'].sort());
    expect(barrelChainZone(map, { x: 3, y: 3 })).toEqual([]);
  });
});

describe('п26.4: голі бої з новими ситуаціями — без тупика (гейт, урок Т.264)', () => {
  it('місія зонда 4 райони × загроза 0 / 45 × без «Позиції» і з нею — авто-бій з розвідкою дає результат', () => {
    for (const r of REGION_IDS)
      for (const threat of [0, 45])
        for (const hold of [false, 'cover'] as const)
          for (let s = 1; s <= 6; s++) {
            const { m } = probeMission(r, s * 13, threat);
            const res = autoBattle(m.state, 240, undefined, hold, true);
            expect(res.outcome).not.toBe('триває');
          }
  }, 30_000); // 96 авто-боїв: у CI понад 5 с (файл — 6,7 с; preview / build на `16ca2f6`)
});

// п26.5 (ADR-0217): клітинки ліхтарів — центри світла (для малювання); правила їх не читають
describe('п26.5: ліхтарі «Нетрів» на мапі', () => {
  it('lamps — LANTERNS штук, світло lit — рівно їхні 3 × 3 у межах мапи; інші райони — без lamps', () => {
    for (const seed of [7]) {
      const m = districtMap('south', seed, true);
      const lamps = [...(m.lamps ?? [])];
      expect(lamps.length).toBeGreaterThanOrEqual(LANTERNS[0]);
      expect(lamps.length).toBeLessThanOrEqual(LANTERNS[1]);
      const lit = new Set<string>();
      for (const c of lamps) {
        const [x, y] = c.split(',').map(Number);
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++)
            if (x + dx >= 0 && y + dy >= 0 && x + dx < m.width && y + dy < m.height) lit.add(x + dx + ',' + (y + dy));
      }
      expect(lit).toEqual(m.lit);
      for (const r of ['west', 'north', 'east'] as const) expect(districtMap(r, seed, true).lamps).toBeUndefined();
    }
  }, 30_000); // мапи з досяжністю під покриттям у CI повільніші ≈ ×3 (5 с не вистачило, PR #585)
});
