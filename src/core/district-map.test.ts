// src/core/district-map.test.ts
// Тести модуля (ADR-0299): злито з district-map, district-map-t451.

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
  type RNG,
} from './combat';
import {
  districtRelief,
  PORT_ROWS,
  SLUM_MAX,
  SLUM_MIN,
  WORKSHOP_ROWS,
  zoneCells,
  PIPE_ALONG_WALL,
  PORT_CONTAINER,
  SPIRE_BENCHES,
  SPIRE_COLUMN,
} from './district-map';
import { createGeoGame, type GeoState } from './geo';
import { findPath } from './map';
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
import { describe, expect, it } from 'vitest';

// п23.3 (ADR-0194): види мап за районом — districtRelief і districtMap.
describe('district-map: district-map', () => {
  const SEEDS = Array.from({ length: 200 }, (_, i) => (i * 2654435761 + 17) >>> 0);
  const cells = (m: GameMap): string[] =>
    Array.from({ length: m.width * m.height }, (_, i) => (i % m.width) + ',' + Math.floor(i / m.width));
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
});

// (колишній файл тесту) — Т.451 (п46.3, ADR-0286): живі мутанти district-map.ts (прогін п46.1 — 80,8 %).
// Характеризаційний еталон рельєфу: відбиток стін, низьких і води для чотирьох видів району на сідах 0–59 і трьох
// розмірах мапи (зокрема непарних — межі відрізків біля правого краю). Еталон — main до Т.451; навмисна зміна
// генератора оновлює його тим самим PR з поясненням (ADR-0003: сід + дії = той самий результат).
describe('district-map: district-map-t451', () => {
  function fnv(s: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(16).padStart(8, '0');
  }

  const sorted = (s: ReadonlySet<string>): string => [...s].sort().join(' ');
  const SIZES = [
    [20, 20],
    [17, 13],
    [9, 7],
  ] as const;
  const KEEP = zoneCells([
    { x: 2, y: 2 },
    { x: 14, y: 2 },
    { x: 8, y: 10 },
  ]);

  function print(region: RegionId, w: number, h: number): string {
    const lines: string[] = [];
    for (let seed = 0; seed < 60; seed++) {
      const r = districtRelief(region, mulberry32(seed), w, h, KEEP);
      lines.push(sorted(r.blocked) + '|' + sorted(r.low) + '|' + sorted(r.water));
    }
    return fnv(lines.join('\n'));
  }

  // Еталон main `ceb182c`: вид району × розмір мапи.
  const GOLDEN: Record<RegionId, readonly string[]> = {
    west: ['eae29d81', 'e42b3736', '1490c7ae'],
    north: ['5253f5ed', '15c5aadd', '6fd2875e'],
    east: ['7645bf2e', '614ff143', '308286fb'],
    south: ['bc949932', '686fb641', 'f6280d13'],
  };

  describe('Т.451: еталон рельєфу districtRelief за сідом', () => {
    it.each(REGION_IDS)('%s — відбиток на сідах 0–59 і трьох розмірах', (region) => {
      expect(SIZES.map(([w, h]) => print(region, w, h))).toEqual(GOLDEN[region]);
    });

    // Межі — на розмірі мапи місії 20 × 20: ряди Порту (до y = 14) і цехів Промзони (до y = 15) — на меншій мапі вони виходять за край.
    it('мапа місії: усі клітинки — у межах; низькі не на стінах і не у воді', () => {
      const [w, h] = [20, 20];
      for (const region of REGION_IDS)
        for (let seed = 0; seed < 30; seed++) {
          const r = districtRelief(region, mulberry32(seed), w, h, KEEP);
          for (const c of [...r.blocked, ...r.low, ...r.water]) {
            const [x, y] = c.split(',').map(Number);
            expect(x >= 0 && x < w && y >= 0 && y < h, `${region} ${w}×${h} сід ${seed}: ${c}`).toBe(true);
          }
          for (const c of r.low) expect(r.blocked.has(c) || r.water.has(c)).toBe(false);
        }
    });
  });

  describe('Т.451: правила видів на крайніх кидках', () => {
    const always =
      (v: number): RNG =>
      () =>
        v;

    it('Порт: кидок 0 — контейнер у кожному відрізку з x = 0 кроком 4, вода — один нижній рядок', () => {
      const r = districtRelief('west', always(0), 10, 16, new Set());
      expect(sorted(r.blocked)).toBe(sorted(new Set([2, 5, 8, 11, 14].flatMap((y) => [0, 1, 2, 4, 5, 6, 8, 9].map((x) => x + ',' + y)))));
      expect(sorted(r.water)).toBe(sorted(new Set(Array.from({ length: 10 }, (_, x) => x + ',15'))));
      expect(r.low.size).toBe(0);
    });

    it('Порт: кидок ≥ PORT_CONTAINER — жодного контейнера, вода — до трьох рядків', () => {
      const r = districtRelief('west', always(PORT_CONTAINER), 8, 16, new Set());
      expect(r.blocked.size).toBe(0);
      // глибина 1 + ⌊0,7·3⌋ = 3, далі +⌊0,7·3⌋ − 1 = +1, обмежено трьома
      expect(r.water.size).toBe(8 * 3);
      expect(r.water.has('0,12')).toBe(false);
      expect(r.water.has('7,13')).toBe(true);
    });

    it('Шпилі: кидок 0 — колони на решітці зі зсувом −1, лави — по одній парі, решта перетинів відкинута', () => {
      const r = districtRelief('north', always(0), 12, 12, new Set());
      // gx = 3, 7 (11 — не < w − 1); gy = 2, 6, 10 (10 < 11) — зсув −1
      expect(sorted(r.blocked)).toBe(sorted(new Set(['2,1', '6,1', '2,5', '6,5', '2,9', '6,9'])));
      // across: 0 < 0,5 — так; x = y = 1: (1,1) і (1,2); наступні лави ті самі клітинки — відкинуто
      expect(sorted(r.low)).toBe(sorted(new Set(['1,1', '1,2'])));
    });

    it('Шпилі: кидок ≥ SPIRE_COLUMN — колон немає; кидок ≥ 0,5 — лава вздовж', () => {
      const r = districtRelief('north', always(SPIRE_COLUMN), 12, 12, new Set());
      expect(r.blocked.size).toBe(0);
      const x = 1 + Math.floor(SPIRE_COLUMN * 9);
      const y = 1 + Math.floor(SPIRE_COLUMN * 9);
      expect(sorted(r.low)).toBe(sorted(new Set([x + ',' + y, x + 1 + ',' + y])));
      expect(SPIRE_BENCHES).toBe(10);
    });

    it('Промзона: кидок 0 — стіни по 4 з проломом 1 від x = 0, труби над кожною клітинкою стіни', () => {
      const r = districtRelief('east', always(0), 11, 18, new Set());
      const xs = [0, 1, 2, 3, 5, 6, 7, 8, 10];
      expect(sorted(r.blocked)).toBe(sorted(new Set([3, 7, 11, 15].flatMap((y) => xs.map((x) => x + ',' + y)))));
      expect(sorted(r.low)).toBe(sorted(new Set([2, 6, 10, 14].flatMap((y) => xs.map((x) => x + ',' + y)))));
    });

    it('Промзона: низька мапа — рядок стіни не нижче h − 2; кидок ≥ PIPE_ALONG_WALL — без труб', () => {
      const r = districtRelief('east', always(PIPE_ALONG_WALL), 6, 9, new Set());
      // рядки 3 і 7 (+⌊0,35·2⌋ = 0), 11 і 15 → h − 2 = 7
      const ys = new Set([...r.blocked].map((c) => Number(c.split(',')[1])));
      expect([...ys].sort()).toEqual([3, 7]);
      expect(r.low.size).toBe(0);
    });

    it('Промзона: стіна в рядку 0 не дає труби над краєм', () => {
      const r = districtRelief('east', always(0), 6, 2, new Set());
      // усі рядки → min(h − 2, …) = 0
      expect([...r.blocked].every((c) => c.endsWith(',0'))).toBe(true);
      expect(r.low.size).toBe(0);
    });

    it('Нетрі: ціль стін — між SLUM_MIN і SLUM_MAX клітинок, квартали — поза keep з обідком', () => {
      for (let seed = 0; seed < 40; seed++) {
        const r = districtRelief('south', mulberry32(seed), 20, 20, KEEP);
        expect(r.blocked.size).toBeGreaterThanOrEqual(Math.floor(400 * SLUM_MIN));
        expect(r.blocked.size).toBeLessThanOrEqual(Math.floor(400 * SLUM_MAX) + 8);
        for (const c of r.blocked) {
          const [x, y] = c.split(',').map(Number);
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) expect(KEEP.has(x + dx + ',' + (y + dy))).toBe(false);
        }
      }
    });

    it('Нетрі: квартал 2 × 2 у куті (кидок 0) — сусідні не стають впритул, ціль — floor(w·h·SLUM_MIN)', () => {
      const r = districtRelief('south', always(0), 10, 10, new Set());
      expect(sorted(r.blocked)).toBe(sorted(new Set(['0,0', '1,0', '0,1', '1,1'])));
    });

    it('Нетрі: кидок ≈ 1 — квартали 3 × 3 у правому нижньому куті', () => {
      const r = districtRelief('south', always(0.999), 10, 10, new Set());
      expect(sorted(r.blocked)).toBe(sorted(new Set([7, 8, 9].flatMap((x) => [7, 8, 9].map((y) => x + ',' + y)))));
    });

    it('zoneCells — 3 × 3 навколо кожного центру', () => {
      expect(sorted(zoneCells([{ x: 5, y: 5 }]))).toBe(sorted(new Set([4, 5, 6].flatMap((x) => [4, 5, 6].map((y) => x + ',' + y)))));
      expect(zoneCells([]).size).toBe(0);
      expect(
        zoneCells([
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ]).size
      ).toBe(12);
    });
  });
});
