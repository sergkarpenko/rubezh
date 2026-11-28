// src/core/district-map.ts
// п23.3 (ADR-0192 п. 5 і п. 11, ADR-0194): рельєф мапи місії за районом — чотири види.
// Порт — ряди контейнерів (відрізки стін 1 × 3 з проходами) і смуга води біля нижнього краю;
// Шпилі — рідкі одиночні колони і лави (низькі перешкоди) на відкритих площах;
// Промзона — довгі стіни цехів (відрізки 4–6 клітинок із проломами) і труби (низькі вздовж стін);
// Нетрі — щільні квартали стін (15–18 % клітинок) з провулками щонайменше в одну клітинку.
// Тут — лише рельєф одного сіду; чисті зони, досяжність і низькі перешкоди Фази 20 — `districtMap`
// у mission.ts (поряд із `connectedMap`). Чиста логіка без DOM; RNG — лише переданий (ADR-0003).

import type { RNG, Vec2 } from './combat';
import type { RegionId } from './regions';

export interface DistrictRelief {
  blocked: Set<string>; // стіни
  low: Set<string>; // низькі перешкоди виду (лави, труби) — до низьких Фази 20
  water: Set<string>; // вода (лише Порт)
}

const k = (x: number, y: number): string => x + ',' + y;
const int = (rng: RNG, n: number): number => Math.floor(rng() * n); // 0…n−1

// Порт: контейнери — п'ять рядів (y = 2, 5, 8, 11, 14) відрізків 1 × 3 з проходами 1–2;
// відрізок є з імовірністю PORT_CONTAINER; вода — 1–3 нижні рядки (глибина — випадкове
// блукання по стовпцях).
export const PORT_ROWS = [2, 5, 8, 11, 14] as const;
export const PORT_CONTAINER = 0.7;
function port(rng: RNG, w: number, h: number): DistrictRelief {
  const blocked = new Set<string>();
  for (const y of PORT_ROWS) {
    let x = int(rng, 3);
    while (x < w) {
      const has = rng() < PORT_CONTAINER;
      for (let i = 0; i < 3 && x + i < w; i++) if (has) blocked.add(k(x + i, y));
      x += 3 + 1 + int(rng, 2);
    }
  }
  const water = new Set<string>();
  let depth = 1 + int(rng, 3);
  for (let x = 0; x < w; x++) {
    depth = Math.min(3, Math.max(1, depth + int(rng, 3) - 1));
    for (let d = 0; d < depth; d++) water.add(k(x, h - 1 - d));
  }
  return { blocked, low: new Set(), water };
}

// Шпилі: колони — решітка кроком 4 від (3, 2) зі зсувом ±1 і імовірністю SPIRE_COLUMN;
// лави — SPIRE_BENCHES пар низьких клітинок (вздовж чи впоперек) на відкритих клітинках.
export const SPIRE_COLUMN = 0.6;
export const SPIRE_BENCHES = 10;
function spires(rng: RNG, w: number, h: number): DistrictRelief {
  const blocked = new Set<string>();
  for (let gy = 2; gy < h - 1; gy += 4) {
    for (let gx = 3; gx < w - 1; gx += 4) {
      const x = gx + int(rng, 3) - 1;
      const y = gy + int(rng, 3) - 1;
      if (rng() < SPIRE_COLUMN) blocked.add(k(x, y));
    }
  }
  const low = new Set<string>();
  for (let b = 0; b < SPIRE_BENCHES; b++) {
    const across = rng() < 0.5;
    const x = 1 + int(rng, w - 3);
    const y = 1 + int(rng, h - 3);
    const cells = [k(x, y), across ? k(x, y + 1) : k(x + 1, y)];
    if (cells.some((c) => blocked.has(c) || low.has(c))) continue;
    for (const c of cells) low.add(c);
  }
  return { blocked, low, water: new Set() };
}

// Промзона: чотири довгі стіни цехів (рядки 3, 7, 11, 15 зі зсувом 0–1) — відрізки 4–6 клітинок,
// між ними пролом 1–2; труби — клітинка над стіною низька з імовірністю PIPE_ALONG_WALL.
export const WORKSHOP_ROWS = [3, 7, 11, 15] as const;
export const PIPE_ALONG_WALL = 0.35;
function industrial(rng: RNG, w: number, h: number): DistrictRelief {
  const blocked = new Set<string>();
  for (const row of WORKSHOP_ROWS) {
    const y = Math.min(h - 2, row + int(rng, 2));
    let x = int(rng, 4);
    while (x < w) {
      const len = 4 + int(rng, 3);
      for (let i = 0; i < len && x + i < w; i++) blocked.add(k(x + i, y));
      x += len + 1 + int(rng, 2);
    }
  }
  const low = new Set<string>();
  for (const c of blocked) {
    const [x, y] = c.split(',').map(Number);
    const up = k(x, y - 1);
    if (y > 0 && !blocked.has(up) && rng() < PIPE_ALONG_WALL) low.add(up);
  }
  return { blocked, low, water: new Set() };
}

// Нетрі: квартали — прямокутники 2–3 × 2–3, кожен з порожнім обідком в 1 клітинку від інших
// (провулки), поки стіни не займуть ціль 15–18 % клітинок (ціль — кидком); клітинки поза
// `keep` — для чистих зон (центри 3 × 3).
export const SLUM_MIN = 0.15;
export const SLUM_MAX = 0.18;
const SLUM_ATTEMPTS = 400;
function slums(rng: RNG, w: number, h: number, keep: ReadonlySet<string>): DistrictRelief {
  const blocked = new Set<string>();
  const target = Math.floor(w * h * (SLUM_MIN + rng() * (SLUM_MAX - SLUM_MIN)));
  for (let a = 0; a < SLUM_ATTEMPTS && blocked.size < target; a++) {
    const bw = 2 + int(rng, 2);
    const bh = 2 + int(rng, 2);
    const x0 = int(rng, w - bw + 1);
    const y0 = int(rng, h - bh + 1);
    let ok = true;
    for (let y = y0 - 1; y <= y0 + bh && ok; y++)
      for (let x = x0 - 1; x <= x0 + bw; x++) if (blocked.has(k(x, y)) || keep.has(k(x, y))) ok = false;
    if (!ok) continue;
    for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) blocked.add(k(x, y));
  }
  return { blocked, low: new Set(), water: new Set() };
}

// Рельєф одного сіду для району; keep — клітинки чистих зон (Нетрі будують квартали поза ними,
// решта видів — `districtMap` чистить їх після генерації).
export function districtRelief(region: RegionId, rng: RNG, w: number, h: number, keep: ReadonlySet<string>): DistrictRelief {
  switch (region) {
    case 'west':
      return port(rng, w, h);
    case 'north':
      return spires(rng, w, h);
    case 'east':
      return industrial(rng, w, h);
    case 'south':
      return slums(rng, w, h, keep);
  }
}

// Клітинки 3 × 3 навколо центрів (чисті зони мапи).
export function zoneCells(centers: readonly Vec2[]): Set<string> {
  const s = new Set<string>();
  for (const c of centers) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s.add(k(c.x + dx, c.y + dy));
  return s;
}
