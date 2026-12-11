// src/core/district-map-t451.test.ts — Т.451 (п46.3, ADR-0286): живі мутанти district-map.ts (прогін п46.1 — 80,8 %).
// Характеризаційний еталон рельєфу: відбиток стін, низьких і води для чотирьох видів району на сідах 0–59 і трьох
// розмірах мапи (зокрема непарних — межі відрізків біля правого краю). Еталон — main до Т.451; навмисна зміна
// генератора оновлює його тим самим PR з поясненням (ADR-0003: сід + дії = той самий результат).
import { describe, expect, it } from 'vitest';
import { mulberry32, type RNG } from './combat';
import {
  PIPE_ALONG_WALL,
  PORT_CONTAINER,
  SLUM_MAX,
  SLUM_MIN,
  SPIRE_BENCHES,
  SPIRE_COLUMN,
  districtRelief,
  zoneCells,
} from './district-map';
import { REGION_IDS, type RegionId } from './regions';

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
