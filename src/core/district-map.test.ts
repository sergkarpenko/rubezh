// п23.3 (ADR-0194): види мап за районом — districtRelief і districtMap.
import { describe, expect, it } from 'vitest';
import {
  coverOf,
  createGame,
  hasLineOfSight,
  hasTerrainLine,
  isImpassable,
  isWater,
  makeUnit,
  mulberry32,
  RIFLE,
  type GameMap,
} from './combat';
import { findPath } from './map';
import { districtRelief, PORT_ROWS, SLUM_MAX, SLUM_MIN, WORKSHOP_ROWS, zoneCells } from './district-map';
import {
  ALIEN_EXTRA_CELLS,
  ALIEN_SPAWN,
  CIVILIAN_CENTER,
  CIVILIAN_SPAWN,
  SPAWN_CELLS,
  connectedMap,
  createMission,
  districtMap,
  missionSeed,
} from './mission';
import { REGION_IDS, regionOf, type RegionId } from './regions';
import { createGeoGame, type GeoState } from './geo';

const SEEDS = Array.from({ length: 200 }, (_, i) => (i * 2654435761 + 17) >>> 0);
const cells = (m: GameMap): string[] => Array.from({ length: m.width * m.height }, (_, i) => (i % m.width) + ',' + Math.floor(i / m.width));
const centers = [{ x: 2, y: 2 }, { x: 17, y: 2 }, CIVILIAN_CENTER];

// BFS по прохідних клітинках (стіни, низькі, вода — ні).
function reach(m: GameMap, from: { x: number; y: number }): Set<string> {
  const seen = new Set([from.x + ',' + from.y]);
  const q = [from];
  while (q.length > 0) {
    const p = q.shift()!;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = { x: p.x + dx, y: p.y + dy };
      const k = n.x + ',' + n.y;
      if (n.x < 0 || n.y < 0 || n.x >= m.width || n.y >= m.height || seen.has(k) || isImpassable(m, n)) continue;
      seen.add(k);
      q.push(n);
    }
  }
  return seen;
}

describe('п23.3: districtMap — спільні гарантії (EARS 3)', () => {
  for (const region of REGION_IDS) {
    it(`${region}: 20 × 20, чисті зони висадки, ворогів і цивільних, усі досяжні з (2, 2) — 200 сідів`, () => {
      for (const seed of SEEDS) {
        const m = districtMap(region, seed);
        expect([m.width, m.height]).toEqual([20, 20]);
        const zone = zoneCells(centers);
        for (const c of zone) {
          expect(m.blocked.has(c)).toBe(false);
          expect(m.water?.has(c) ?? false).toBe(false);
        }
        for (const c of [...SPAWN_CELLS, ...ALIEN_SPAWN, ...ALIEN_EXTRA_CELLS, ...CIVILIAN_SPAWN])
          expect(m.low?.has(c.x + ',' + c.y) ?? false).toBe(false);
        const r = reach(m, { x: 2, y: 2 });
        for (const c of [...SPAWN_CELLS, ...ALIEN_SPAWN, ...CIVILIAN_SPAWN]) expect(r.has(c.x + ',' + c.y)).toBe(true);
        // шари не перетинаються
        for (const c of m.low ?? []) expect(m.blocked.has(c) || (m.water?.has(c) ?? false)).toBe(false);
        for (const c of m.water ?? []) expect(m.blocked.has(c)).toBe(false);
      }
    });
  }

  it('детерміновано: той самий район і сід — та сама мапа; сусідні сіди — різні', () => {
    for (const region of REGION_IDS) {
      const a = districtMap(region, 42);
      const b = districtMap(region, 42);
      expect([...a.blocked]).toEqual([...b.blocked]);
      expect([...(a.low ?? [])]).toEqual([...(b.low ?? [])]);
      expect([...(a.water ?? [])]).toEqual([...(b.water ?? [])]);
      expect([...districtMap(region, 43).blocked]).not.toEqual([...a.blocked]);
    }
  });

  it('чотири види різні між собою і не збігаються з connectedMap на тому самому сіді', () => {
    const sig = (m: GameMap): string => [...m.blocked].sort().join(';');
    const all = REGION_IDS.map((r) => sig(districtMap(r, 7)));
    expect(new Set([...all, sig(connectedMap(7))]).size).toBe(5);
  });

  it('вода — лише в Порту', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      expect((districtMap('west', seed).water?.size ?? 0) > 0).toBe(true);
      for (const r of ['north', 'east', 'south'] as RegionId[]) expect(districtMap(r, seed).water).toBeUndefined();
    }
  });
});

describe('п23.3: вид кожного району', () => {
  const mean = (region: RegionId, f: (m: GameMap) => number): number =>
    SEEDS.reduce((a, s) => a + f(districtMap(region, s)), 0) / SEEDS.length;

  it('Порт: контейнери — відрізки 1 × 3 лише в рядках PORT_ROWS; вода — 1–3 нижні рядки, кожен стовпець має воду поза зоною цивільних', () => {
    for (const seed of SEEDS) {
      const m = districtMap('west', seed);
      for (const c of m.blocked) expect(PORT_ROWS).toContain(Number(c.split(',')[1]));
      const civ = zoneCells([CIVILIAN_CENTER]);
      for (const c of m.water ?? []) expect(Number(c.split(',')[1])).toBeGreaterThanOrEqual(17);
      for (let x = 0; x < 20; x++) if (!civ.has(x + ',19')) expect(m.water?.has(x + ',19')).toBe(true);
    }
    // рельєф до чистих зон: відрізки рівно по 3 клітинки
    // аудит PR #558: відрізки рівно по 3 на 20 сідах; коротший — лише обрізаний правим краєм
    for (const seed of SEEDS.slice(0, 20)) {
      const r = districtRelief('west', mulberry32(seed), 20, 20, new Set());
      for (const y of PORT_ROWS) {
        const xs = [...r.blocked].filter((c) => Number(c.split(',')[1]) === y).map((c) => Number(c.split(',')[0]));
        xs.sort((a, b) => a - b);
        const runs: { start: number; len: number }[] = [];
        xs.forEach((x, i) => (i > 0 && xs[i - 1] === x - 1 ? runs[runs.length - 1].len++ : runs.push({ start: x, len: 1 })));
        for (const run of runs) expect(run.len === 3 || (run.len < 3 && run.start + run.len === 20)).toBe(true);
      }
    }
  });

  it('Шпилі: стін найменше (одиночні колони), низьких — більше, ніж у connectedMap (лави)', () => {
    const walls = mean('north', (m) => m.blocked.size);
    expect(walls).toBeLessThan(15);
    const lowMain = SEEDS.reduce((a, s) => a + (connectedMap(s).low?.size ?? 0), 0) / SEEDS.length;
    expect(mean('north', (m) => m.low?.size ?? 0)).toBeGreaterThan(lowMain);
    // колони одиночні: жодна колона не має сусідки-стіни за 4 напрямками
    for (const seed of SEEDS.slice(0, 50)) {
      const m = districtMap('north', seed);
      for (const c of m.blocked) {
        const [x, y] = c.split(',').map(Number);
        for (const n of [x + 1 + ',' + y, x - 1 + ',' + y, x + ',' + (y + 1), x + ',' + (y - 1)]) expect(m.blocked.has(n)).toBe(false);
      }
    }
  });

  it('Промзона: стіни лише в рядках цехів (WORKSHOP_ROWS зі зсувом 0–1), відрізки 4–6 до краю; труби над стінами', () => {
    for (const seed of SEEDS.slice(0, 20)) checkWorkshops(seed);
  });

  function checkWorkshops(seed: number): void {
    const r = districtRelief('east', mulberry32(seed), 20, 20, new Set());
    const rows = new Set([...r.blocked].map((c) => Number(c.split(',')[1])));
    expect(rows.size).toBe(WORKSHOP_ROWS.length);
    for (const y of rows) expect(WORKSHOP_ROWS.some((w) => y === w || y === w + 1)).toBe(true);
    for (const y of rows) {
      const xs = [...r.blocked]
        .filter((c) => Number(c.split(',')[1]) === y)
        .map((c) => Number(c.split(',')[0]))
        .sort((a, b) => a - b);
      const runs: { start: number; len: number }[] = [];
      xs.forEach((x, i) => (i > 0 && xs[i - 1] === x - 1 ? runs[runs.length - 1].len++ : runs.push({ start: x, len: 1 })));
      for (const run of runs) {
        if (run.start + run.len >= 20) continue; // відрізок обрізано краєм мапи
        expect(run.len).toBeGreaterThanOrEqual(4);
        expect(run.len).toBeLessThanOrEqual(6);
      }
      expect(runs.length).toBeGreaterThanOrEqual(2); // є пролом
    }
    for (const c of r.low) {
      const [x, y] = c.split(',').map(Number);
      expect(r.blocked.has(x + ',' + (y + 1))).toBe(true);
    }
  }

  it('низькі перешкоди Фази 20 — у кожному районі другий прохід додає низькі поза власними (аудит PR #558)', () => {
    for (const region of REGION_IDS) {
      let extra = 0;
      for (const seed of SEEDS.slice(0, 30)) {
        const own = districtRelief(region, mulberry32(seed), 20, 20, zoneCells(centers)).low;
        const m = districtMap(region, seed);
        extra += [...(m.low ?? [])].filter((c) => !own.has(c)).length;
      }
      expect(extra).toBeGreaterThan(30);
    }
  });

  it('Нетрі: стіни 15–18 % (кидок цілі) і провулки — квартали не торкаються навіть кутами', () => {
    let inRange = 0;
    for (const seed of SEEDS) {
      const r = districtRelief('south', mulberry32(seed), 20, 20, zoneCells(centers));
      if (r.blocked.size >= Math.floor(400 * SLUM_MIN) && r.blocked.size <= Math.floor(400 * SLUM_MAX)) inRange++;
      expect(r.blocked.size).toBeLessThanOrEqual(Math.floor(400 * SLUM_MAX) + 8); // останній квартал — до 9 клітинок понад ціль
    }
    expect(inRange / SEEDS.length).toBeGreaterThan(0.5);
    expect(mean('south', (m) => m.blocked.size)).toBeGreaterThan(mean('east', (m) => m.blocked.size));
  });
});

describe('п23.3: вода в бою (ADR-0194)', () => {
  const water: GameMap = { width: 6, height: 3, blocked: new Set(), water: new Set(['2,0', '2,1', '2,2']) };

  it('не проходиться (findPath), огляд і вогонь не закриває, укриття не дає', () => {
    const a = makeUnit({ id: 'a', side: 'player', name: 'A', pos: { x: 0, y: 1 }, firingAccuracy: 0.6, weapon: RIFLE });
    const b = makeUnit({ id: 'b', side: 'alien', name: 'B', pos: { x: 5, y: 1 }, firingAccuracy: 0.6, weapon: RIFLE });
    const st = createGame({ map: water, units: [a, b], rng: mulberry32(1), cover: true });
    expect(isWater(water, { x: 2, y: 1 })).toBe(true);
    expect(isImpassable(water, { x: 2, y: 1 })).toBe(true);
    expect(findPath(st, a.pos, { x: 4, y: 1 })).toBeNull();
    expect(hasLineOfSight(st, a.pos, b.pos, 'player')).toBe(true);
    expect(hasTerrainLine(st, a.pos, b.pos)).toBe(true); // граната — теж крізь воду
    expect(coverOf(water, { x: 3, y: 1 }, { x: 0, y: 1 })).toBe('none');
  });

  it('без поля water — мапа як до п23.3 (isWater false)', () => {
    const m: GameMap = { width: 3, height: 3, blocked: new Set() };
    expect(cells(m).some((c) => isWater(m, { x: Number(c.split(',')[0]), y: Number(c.split(',')[1]) }))).toBe(false);
  });
});

describe('п23.3: createMission бере вид району посадки', () => {
  function geoWith(pos: { x: number; y: number }): GeoState {
    const g = createGeoGame({ seed: 9, spawnChance: 0 });
    g.probes.push({ id: 'u1', kind: 'розвідник', pos, target: pos, detected: true, status: 'приземлився', landedTicksLeft: 8 });
    return g;
  }

  it('Порт, Шпилі, Промзона, Нетрі: мапа місії — districtMap(район посадки, сід місії)', () => {
    const seen = new Set<RegionId>();
    for (const pos of [
      { x: 1, y: 3 },
      { x: 8, y: 2 },
      { x: 14, y: 5 },
      { x: 8, y: 7 },
    ]) {
      const g = geoWith(pos);
      const m = createMission(g, 'u1');
      const ref = districtMap(regionOf(pos), missionSeed(g, 'u1'), true); // п26.4: мапа місії зонда — чотири чисті кути
      seen.add(regionOf(pos));
      expect([...m.state.map.blocked]).toEqual([...ref.blocked]);
      expect([...(m.state.map.low ?? [])]).toEqual([...(ref.low ?? [])]);
      expect([...(m.state.map.water ?? [])]).toEqual([...(ref.water ?? [])]);
    }
    expect(seen.size).toBe(4);
  });
});
