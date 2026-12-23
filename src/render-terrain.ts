// src/render-terrain.ts — терен бою (п53.12, поділ render.ts): ассети метро, районів,
// «того боку» й бази, низькі укриття, і нічна палітра бойовища (П6.13) — drawNightTerrain
// з туманом, водою, бочками й ліхтарями.

import {
  fogBorderSegments,
  fogHatchStep,
  cellHash,
  hasVisibleNeighbor,
  terrainShade,
  visibleKeys,
  wallQuads,
  type TerrainCell,
} from './core/render-core';
import metroBgUrl from '../assets/metro-bg.webp';
import metroTilesUrl from '../assets/metro-tiles.png';
import lowCoverUrl from '../assets/low-cover.png';
import districtTilesUrl from '../assets/district-tiles.png';
import floorWestUrl from '../assets/district-floor-west.webp';
import floorNorthUrl from '../assets/district-floor-north.webp';
import floorEastUrl from '../assets/district-floor-east.webp';
import floorSouthUrl from '../assets/district-floor-south.webp';
import districtTilesDayUrl from '../assets/district-tiles-day.png';
import floorWestDayUrl from '../assets/district-floor-west-day.webp';
import floorNorthDayUrl from '../assets/district-floor-north-day.webp';
import floorEastDayUrl from '../assets/district-floor-east-day.webp';
import floorSouthDayUrl from '../assets/district-floor-south-day.webp';
import baseTilesUrl from '../assets/base-tiles.png';
import beyondTilesUrl from '../assets/beyond-tiles.png';
import beyondFloorUrl from '../assets/beyond-floor.webp';
import baseFloorUrl from '../assets/base-floor.webp';
import { baseCellKind } from './core/base-map';
import type { RegionId } from './core/regions';
import { type LoadMetroAsset, dayArt, pal, imgSize } from './render-theme';

// --- Позафазна лінія «візуальні порівняння» (кандидат «Мегаполіс», крок 2,
// ADR-0072): терен бою — ЦІЛА картина підлоги + згенеровані об'єкти ---
// Пер-тайлові підлоги відкладені рішенням власника (крок 1 — відхилено
// 2026-10-22): фон бою — ОДНА картина assets/metro-bg.webp (1024×1024,
// нічна вулиця згори) cover-кропом на весь buffer канви 960×960; стіна —
// спрайт з assets/metro-tiles.png (192×48, тайли 48×48: кол. 0 стіна з
// ціановим кантом, 1 пляма світла, 2 решітка в підлозі — пласкі деталі
// Т.44 замість лампи й голограми, схожих на юнітів; 3 уламки) на blocked-клітинках
// (з Т.135, ADR-0123 — «мальовані» з аркуша Gemini: стіна ¾ згори, лампа, решітка, авто;
// з Т.146, ADR-0127 — сусідні стіни стикуються чвертями того самого тайла);
// декори — за хешем координат (~8% відкритих, чинний контракт П14.3
// cellHash % 37); туман — чинне приглушення rgba(5,8,15,0.55) поверх
// фону (рельєф видно, вміст не розкривається — ADR-0006), м'який край —
// як і раніше. Фолбек без ассетів — чинні два тони terrainShade
// (обов'язковий, тести від ассета не залежать, сейви не зачіпаються —
// ADR-0026). Подієві ефекти/тряска/HP-бейджі П14.4 — без змін.
export const METRO_TILE = 48; // сторона тайла, px (= BCELL, 1:1)
export const METRO_WALL_COL = 0; // стіна блоку з ціановим кантом
export const METRO_DECOR_COL = { світло: 1, решітка: 2, уламки: 3 } as const;

// Розклад декорів — чиста функція координат (детермінований хеш, без RNG —
// ADR-0003/0072; чинний контракт П14.3): рідкі декори на відкритих
// клітинках, мозаїка стабільна між кадрами. ~3/37 відкритих (~8%).
export function decorCol(x: number, y: number): number | null {
  const h = cellHash(x, y) % 37;
  if (h === 0) return METRO_DECOR_COL['світло'];
  if (h === 1) return METRO_DECOR_COL['решітка'];
  if (h === 2) return METRO_DECOR_COL['уламки'];
  return null;
}

// Приглушення фону у тумані (рельєф видно, вміст не розкривається —
// ADR-0006): напівпрозоре перекриття поверх картини, патерн фолбеку.
// п31.2 (ADR-0261 п. 2): колір приглушення, штриха й межі зору — з палітри теми (tileFog, fogHatch, fogBorder;
// неон — rgba(5,8,15,0.55), rgba(150,170,190,0.16), rgba(125,215,255,0.6), як було).
// Т.44 (рішення власника 15.11.2026): туман відрізняється від тіні підлоги —
// клітинки туману знебарвлено (накладання 'saturation' сірим) і злегка
// заштриховано діагоналями, межу зору обведено лінією.
const FOG_GREY = '#808080';
const FOG_BORDER_W = 2;

// Ліниве завантаження ассетів «Мегаполісу» — той самий патерн, що
// initUnitAtlas (ADR-0072 п.3): фабрика інжектиться, невдача — тихий
// фолбек на два тони. Фон і тайли — окремі джерела з окремими
// прапорцями; нова гілка рендера вимагає ОБИДВА (частина картин без
// стін читалась б гравцем як помилка).
let metroBgImg: CanvasImageSource | null = null;
let metroTilesImg: CanvasImageSource | null = null;

export function initMetroMap(load: LoadMetroAsset): void {
  metroBgImg = null;
  load(metroBgUrl, (img) => {
    metroBgImg = img;
  });
}

export function initMetroTiles(load: LoadMetroAsset): void {
  metroTilesImg = null;
  load(metroTilesUrl, (img) => {
    metroTilesImg = img;
  });
}

// п20.5 (ADR-0169; EARS 9): тайли низьких перешкод (assets/low-cover.png, 144 × 48 — ящики,
// відбійник, уламки; конвертер scripts/assets/convert_t216.py) — ліниве завантаження, як тайли терену;
// вид — за хешем координат (без RNG, стабільно між кадрами); без аркуша — ящик кодом (п20.2).
export const LOW_COVER_KINDS = 3;
let lowCoverImg: CanvasImageSource | null = null;
export function initLowCover(load: LoadMetroAsset): void {
  lowCoverImg = null;
  load(lowCoverUrl, (img) => {
    lowCoverImg = img;
  });
}
export function isLowCoverReady(): boolean {
  return lowCoverImg !== null;
}
export function lowCoverCol(x: number, y: number): number {
  return cellHash(x, y) % LOW_COVER_KINDS;
}

// п23.7 (ADR-0198): тайли й підлоги районів з аркушів Gemini (конвертер scripts/assets/convert_districts_t243.py).
// assets/district-tiles.png 240 × 192: ряд — район (DISTRICT_ROW), кол. 0 — стіна, 1–3 — низькі перешкоди
// (вид — lowCoverCol, як low-cover.png), 4 — вода (лише ряд Порту); п26.5 (ADR-0217; 288 × 192,
// convert_features_t266.py): 5 — особливість району (балкон «Шпилів», бочка «Промзони», ліхтар «Нетрів»). Підлога — district-floor-<район>.webp,
// одна картина на район cover, як metro-bg. Бій без району (штурм, Брама) і незавантажені ассети — як до п23.7
// (metro-bg, metro-tiles, low-cover, вода кодом). Ліниве завантаження — той самий патерн, що initMetroTiles.
export const DISTRICT_ROW: Readonly<Record<RegionId, number>> = { west: 0, north: 1, east: 2, south: 3 };
const DISTRICT_LOW_COL0 = 1;
export const DISTRICT_WATER_COL = 4;
export const DISTRICT_FEATURE_COL = 5;
const DISTRICT_FLOOR_URL: Readonly<Record<RegionId, string>> = {
  west: floorWestUrl,
  north: floorNorthUrl,
  east: floorEastUrl,
  south: floorSouthUrl,
};
// Т.702 (ADR-0344): денні підлоги й атлас — перероблені з нічних (convert_day_t702.py), та сама розкладка й альфа
const DISTRICT_FLOOR_DAY_URL: Readonly<Record<RegionId, string>> = {
  west: floorWestDayUrl,
  north: floorNorthDayUrl,
  east: floorEastDayUrl,
  south: floorSouthDayUrl,
};
let districtTilesImg: CanvasImageSource | null = null;
let districtTilesDayImg: CanvasImageSource | null = null;
const districtFloorImg: Partial<Record<RegionId, CanvasImageSource>> = {};
const districtFloorDayImg: Partial<Record<RegionId, CanvasImageSource>> = {};
export function initDistrictTiles(load: LoadMetroAsset): void {
  districtTilesImg = null;
  districtTilesDayImg = null;
  load(districtTilesUrl, (img) => {
    districtTilesImg = img;
  });
  load(districtTilesDayUrl, (img) => {
    districtTilesDayImg = img;
  });
}
export function initDistrictFloors(load: LoadMetroAsset): void {
  for (const r of Object.keys(DISTRICT_FLOOR_URL) as RegionId[]) {
    delete districtFloorImg[r];
    load(DISTRICT_FLOOR_URL[r], (img) => {
      districtFloorImg[r] = img;
    });
    delete districtFloorDayImg[r];
    load(DISTRICT_FLOOR_DAY_URL[r], (img) => {
      districtFloorDayImg[r] = img;
    });
  }
}
export function isDistrictTilesReady(): boolean {
  return districtTilesImg !== null;
}
// Т.702 (ADR-0344 п. 8): сила дня поля — 0, поки немає всіх картин району, нічних і денних: без однієї з них кадр цілком нічний,
// а не нічна підлога з денними тайлами, тінями й підкладками ліній.
export function districtDay(district: RegionId | undefined, day: number): number {
  if (district === undefined || !isMetroTerrainReady()) return 0;
  const pictures = [districtTilesImg, districtTilesDayImg, districtFloorImg[district], districtFloorDayImg[district]];
  return pictures.every((img) => img !== null && img !== undefined) ? day : 0;
}
// п30.9 (ADR-0254; рішення власника «Пурпурова пустка»): «той бік» — вилазки й фінал третьої мети. Атлас
// assets/beyond-tiles.png 240 × 48 у стовпцях атласа районів (BEYOND_TILE_COL: стіна-кристали, три низькі перешкоди,
// безодня розломів — шар води), підлога — beyond-floor.webp cover; конвертер scripts/assets/convert_p30_t308.py.
// Вигляд терену — район або «той бік» (TerrainLook); без ассетів — як до п30.9 (metro-bg, metro-tiles, вода кодом).
export type TerrainLook = RegionId | 'beyond';
export const BEYOND_TILE_COL = { wall: 0, low: DISTRICT_LOW_COL0, abyss: DISTRICT_WATER_COL } as const;
// п31.5 (Т.330, ADR-0261 п. 6; 295 (в)): 384 × 48 — стовпці 5–7 — ще три варіанти стіни (`convert_p31_t330.py`);
// варіант — cellHash першої клітинки суцільної маси стін (сусідство з діагоналями): маса складається з чвертей одного
// тайла (ADR-0127), тож варіант — один на масу, без швів між варіантами (аудит PR #676); «шапки» кристалів не повторюються
// від маси до маси
export const BEYOND_WALL_COLS = [BEYOND_TILE_COL.wall, 5, 6, 7] as const;
export function beyondWallCol(x: number, y: number): number {
  return BEYOND_WALL_COLS[cellHash(x, y) % BEYOND_WALL_COLS.length];
}
export function beyondWallMassCols(walls: ReadonlySet<string>): Map<string, number> {
  const out = new Map<string, number>();
  const keys = [...walls].map((k) => k.split(',').map(Number) as [number, number]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  for (const [x0, y0] of keys) {
    if (out.has(x0 + ',' + y0)) continue;
    const col = beyondWallCol(x0, y0); // перша клітинка маси в порядку рядків
    const stack: [number, number][] = [[x0, y0]];
    out.set(x0 + ',' + y0, col);
    while (stack.length > 0) {
      const [x, y] = stack.pop()!;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const k = x + dx + ',' + (y + dy);
          if (!walls.has(k) || out.has(k)) continue;
          out.set(k, col);
          stack.push([x + dx, y + dy]);
        }
    }
  }
  return out;
}
let beyondTilesImg: CanvasImageSource | null = null;
let beyondFloorImg: CanvasImageSource | null = null;
export function initBeyondTiles(load: LoadMetroAsset): void {
  beyondTilesImg = null;
  beyondFloorImg = null;
  load(beyondTilesUrl, (img) => {
    beyondTilesImg = img;
  });
  load(beyondFloorUrl, (img) => {
    beyondFloorImg = img;
  });
}
function lookFloor(look: TerrainLook | undefined, day: number): CanvasImageSource | undefined {
  if (look === undefined) return undefined;
  if (look === 'beyond') return beyondFloorImg ?? undefined;
  const night = districtFloorImg[look];
  return night === undefined ? undefined : dayArt(night, districtFloorDayImg[look], day);
}
// п27.7 (ADR-0226, 246 (е)): тайли й підлога мапи штурму бази з аркуша Gemini (конвертер
// scripts/assets/convert_base_tiles_t276.py). assets/base-tiles.png 288 × 48: стовпці BASE_TILE_COL — скеля,
// стіна приміщення, ґрати шахти, підлога кімнати; BASE_LOW_COL0.. — низькі перешкоди (ящики, пульт; вид — cellHash).
// Підлога коридорів — base-floor.webp cover, як підлога району. Вид клітинки — baseCellKind ядра. Без ассетів — як до п27.7.
export const BASE_TILE_COL = { rock: 0, wall: 1, shaft: 2, room: 3 } as const;
export const BASE_LOW_COL0 = 4;
const BASE_LOW_KINDS = 2;
let baseTilesImg: CanvasImageSource | null = null;
let baseFloorImg: CanvasImageSource | null = null;
export function initBaseTiles(load: LoadMetroAsset): void {
  baseTilesImg = null;
  baseFloorImg = null;
  load(baseTilesUrl, (img) => {
    baseTilesImg = img;
  });
  load(baseFloorUrl, (img) => {
    baseFloorImg = img;
  });
}
export function isBaseTilesReady(): boolean {
  return baseTilesImg !== null && baseFloorImg !== null;
}
interface BaseArt {
  tiles: CanvasImageSource;
  floor: CanvasImageSource;
  kind: (x: number, y: number) => ReturnType<typeof baseCellKind>;
}
// #765: множини ключів «x,y» відкритих і заблокованих клітинок — кеш між кадрами. Клітинки бою будуються щокадру
// (battle.ts), тож кеш тримає копію x / y / blocked і віддає ті самі множини, поки рельєф не змінився.
let cellSetsCache: { xyb: Int32Array; open: Set<string>; walls: Set<string> } | null = null;
export function cellSets(cells: readonly TerrainCell[]): { open: ReadonlySet<string>; walls: ReadonlySet<string> } {
  const c = cellSetsCache;
  if (c !== null && c.xyb.length === cells.length * 3) {
    let same = true;
    for (let i = 0; i < cells.length && same; i++) {
      const t = cells[i];
      same = c.xyb[i * 3] === t.x && c.xyb[i * 3 + 1] === t.y && c.xyb[i * 3 + 2] === (t.blocked ? 1 : 0);
    }
    if (same) return c;
  }
  const xyb = new Int32Array(cells.length * 3);
  const open = new Set<string>();
  const walls = new Set<string>();
  cells.forEach((t, i) => {
    xyb[i * 3] = t.x;
    xyb[i * 3 + 1] = t.y;
    xyb[i * 3 + 2] = t.blocked ? 1 : 0;
    (t.blocked ? walls : open).add(t.x + ',' + t.y);
  });
  cellSetsCache = { xyb, open, walls };
  return cellSetsCache;
}

// Мистецтво штурму бази: null — бій не штурм чи ассети ще не завантажені.
function baseArt(base: boolean, cells: readonly TerrainCell[]): BaseArt | null {
  if (!base || baseTilesImg === null || baseFloorImg === null) return null;
  const { open } = cellSets(cells);
  const isOpen = (x: number, y: number): boolean => open.has(x + ',' + y);
  return { tiles: baseTilesImg, floor: baseFloorImg, kind: (x, y) => baseCellKind(isOpen, x, y) };
}

// Атлас району для бою: null — тайли як до п23.7.
type DistrictAtlas = { img: CanvasImageSource; sy: number };
function districtAtlas(district: TerrainLook | undefined, day: number): DistrictAtlas | null {
  if (district === 'beyond') return beyondTilesImg === null ? null : { img: beyondTilesImg, sy: 0 }; // п30.9: один ряд
  if (district === undefined || districtTilesImg === null) return null;
  return { img: dayArt(districtTilesImg, districtTilesDayImg, day), sy: DISTRICT_ROW[district] * METRO_TILE };
}

// Прапорець готовності терену «Мегаполіс» (фолбек — !isMetroTerrainReady).
export function isMetroTerrainReady(): boolean {
  return metroBgImg !== null && metroTilesImg !== null;
}

// --- П6.13: нічна палітра бойовища — терен, сітка, м'який край туману ---
// Палітра, хеш-варіація і сусідство туману — чиста логіка src/core/render-core.ts
// (terrainShade/visibleKeys/hasVisibleNeighbor); тут — лише Canvas-виклики.

// Нічний терен: фон → (Мегаполіс: цілісна картина cover → стіни → декори →
// знебарвлення туману → приглушення туману → штрих туману | фолбек: клітинки
// двома тонами і сітка) → м'який край туману → межа зору (Т.44).
// Позафазна лінія «візуальні порівняння» (крок 2): ассети готові — фон
// ОДНІМ кадром cover на весь buffer (фото — згладжування увімкнене),
// стіна — за мапою (blocked), декори — за хешем координат (піксель-арт
// атлас — nearest-neighbor), туман — чинне напівпрозоре приглушення
// rgba(5,8,15,0.55) поверх фону (рельєф видно, ADR-0006). Фолбек без
// ассетів — чинні два тони terrainShade (обов'язковий, тести від ассета
// не залежать). Чиста функція без RNG і DOM-стану; викликається кожен
// кадр після clearRect (урок П6.6) — кадр еквівалентний малюванню з
// нуля. w/h — розмір buffer'а канви в пікселях, cell — BCELL.
// п20.2 (ADR-0166, рішення власника «А. Тимчасово кодом»): низька перешкода — темний ящик
// з рамкою і двома планками; з п20.5 — мальований тайл з аркуша (lowCoverImg), ящик — фолбек. З ассетами малюється до
// накладок туману — у тумані ящик приглушено, як стіну (рельєф видно, ADR-0006); у фолбеку туман
// «запечено» в заливку клітинки (terrainShade), тож ящик у тумані — з прозорістю LOW_CRATE_FOG_ALPHA
// (vibe-audit PR #529).
export const LOW_CRATE_FILL = '#2b3036';
export const LOW_CRATE_EDGE = '#8a96a3';
export const LOW_CRATE_FOG_ALPHA = 0.4;
function drawLowCrates(
  ctx: CanvasRenderingContext2D,
  cells: readonly TerrainCell[],
  cell: number,
  dimFog: boolean,
  da: DistrictAtlas | null, // п23.7 (ADR-0198): у бою району — тайл району того самого виду
  art: BaseArt | null = null // п27.7: штурм бази — ящики й пульт з атласа бази
): void {
  if (!cells.some((c) => c.low === true)) return; // без низьких — потік операцій як до п20.2 (аудит PR #529)
  const inset = Math.round(cell * 0.18);
  const size = cell - 2 * inset;
  ctx.save();
  ctx.lineWidth = Math.max(1, Math.round(cell / 22));
  for (const c of cells) {
    if (c.low !== true) continue;
    ctx.globalAlpha = dimFog && !c.visible ? LOW_CRATE_FOG_ALPHA : 1;
    // п20.5: мальований тайл (клітинка 1:1, як стіна); туман накладе гілка терену поверх
    if (c.feature === 'barrel') {
      drawFeatureTile(ctx, c, cell, da);
      continue;
    }
    if (art !== null) {
      const sx = (BASE_LOW_COL0 + (cellHash(c.x, c.y) % BASE_LOW_KINDS)) * METRO_TILE;
      ctx.drawImage(art.tiles, sx, 0, METRO_TILE, METRO_TILE, c.x * cell, c.y * cell, cell, cell);
      continue;
    }
    if (da !== null) {
      const sx = (DISTRICT_LOW_COL0 + lowCoverCol(c.x, c.y)) * METRO_TILE;
      ctx.drawImage(da.img, sx, da.sy, METRO_TILE, METRO_TILE, c.x * cell, c.y * cell, cell, cell);
      continue;
    }
    if (lowCoverImg !== null) {
      ctx.drawImage(lowCoverImg, lowCoverCol(c.x, c.y) * METRO_TILE, 0, METRO_TILE, METRO_TILE, c.x * cell, c.y * cell, cell, cell);
      continue;
    }
    const x0 = c.x * cell + inset;
    const y0 = c.y * cell + inset;
    ctx.fillStyle = LOW_CRATE_FILL;
    ctx.fillRect(x0, y0, size, size);
    ctx.strokeStyle = LOW_CRATE_EDGE;
    ctx.strokeRect(x0, y0, size, size);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + size, y0 + size);
    ctx.moveTo(x0 + size, y0);
    ctx.lineTo(x0, y0 + size);
    ctx.stroke();
  }
  ctx.restore();
}

// п26.5 (ADR-0217): особливості мапи району — тайл стовпця DISTRICT_FEATURE_COL ряду району; без атласа —
// кодом: бочка — червоний барабан з бурштиновою смугою, балкон — латунна рамка з поруччям, ліхтар — стовп
// з бурштиновою головою. Світло ліхтаря — теплі кола довкола ліхтаря під туманом (туман його приглушить).
export const BARREL_FILL = '#a8402a';
export const FEATURE_BRASS = '#b5893a';
export const LAMP_GLOW = 'rgba(255,179,71,0.11)';
export const DARK_FOG = 'rgba(2,3,8,0.45)'; // «Нетрі»: туман темніший — ніч без вогнів (неон; п31.2 — pal.darkFog)
function drawFeatureTile(ctx: CanvasRenderingContext2D, c: TerrainCell, cell: number, da: DistrictAtlas | null): void {
  const x0 = c.x * cell;
  const y0 = c.y * cell;
  if (da !== null) {
    ctx.drawImage(da.img, DISTRICT_FEATURE_COL * METRO_TILE, da.sy, METRO_TILE, METRO_TILE, x0, y0, cell, cell);
    return;
  }
  const m = cell / 2;
  if (c.feature === 'barrel') {
    ctx.fillStyle = BARREL_FILL;
    ctx.fillRect(x0 + cell * 0.3, y0 + cell * 0.2, cell * 0.4, cell * 0.66);
    ctx.fillStyle = FEATURE_BRASS;
    ctx.fillRect(x0 + cell * 0.3, y0 + cell * 0.45, cell * 0.4, cell * 0.08);
  } else if (c.feature === 'balcony') {
    ctx.strokeStyle = FEATURE_BRASS;
    ctx.lineWidth = Math.max(1, Math.round(cell / 16));
    ctx.strokeRect(x0 + 3, y0 + 3, cell - 6, cell - 6);
    ctx.beginPath();
    ctx.moveTo(x0 + 3, y0 + 8);
    ctx.lineTo(x0 + cell - 3, y0 + 8);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#3a3f48';
    ctx.fillRect(x0 + m - 1.5, y0 + cell * 0.25, 3, cell * 0.7);
    ctx.fillStyle = '#ffb347';
    ctx.beginPath();
    ctx.arc(x0 + m, y0 + cell * 0.22, cell * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }
}
// п26.6 (аудит Vibe PR #585): у фолбеку (dimFog) туман «запечено» в заливку — балкон, ліхтар і світло ліхтаря
// в тумані — з прозорістю LOW_CRATE_FOG_ALPHA, як ящик і бочка; з картиною — до накладання туману, як було.
function drawFeatures(
  ctx: CanvasRenderingContext2D,
  cells: readonly TerrainCell[],
  cell: number,
  da: DistrictAtlas | null,
  dimFog = false,
  day = 0
): void {
  if (!cells.some((c) => c.feature === 'balcony' || c.feature === 'lamp')) return; // без особливостей — канва як до п26.5
  const alpha = (c: TerrainCell): number => (dimFog && !c.visible ? LOW_CRATE_FOG_ALPHA : 1);
  ctx.save();
  for (const c of cells) {
    if (c.feature !== 'lamp' || day >= 1) continue; // Т.702 (ADR-0344): удень ліхтар не світить
    if (dimFog || day > 0) ctx.globalAlpha = alpha(c) * (1 - day);
    ctx.fillStyle = LAMP_GLOW;
    for (const r of [1.6, 1.1, 0.6]) {
      ctx.beginPath();
      ctx.arc((c.x + 0.5) * cell, (c.y + 0.5) * cell, r * cell, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (const c of cells)
    if (c.feature === 'balcony' || c.feature === 'lamp') {
      if (dimFog || day > 0) ctx.globalAlpha = alpha(c);
      drawFeatureTile(ctx, c, cell, da);
    }
  ctx.restore();
}

// п23.3 (ADR-0194): вода Порту — кодом до аркуша п23.7: темна синя заливка клітинки і дві
// хвилі бірюзовою лінією; у фолбеку в тумані — з прозорістю LOW_CRATE_FOG_ALPHA, як ящик.
// Без води — потік операцій канви як до п23.3.
export const WATER_FILL = '#10293a';
export const WATER_WAVE = '#3a9fc0';
function drawWater(
  ctx: CanvasRenderingContext2D,
  cells: readonly TerrainCell[],
  cell: number,
  dimFog: boolean,
  district: TerrainLook | undefined,
  da: DistrictAtlas | null
): void {
  if (!cells.some((c) => c.water === true)) return;
  // п23.7 (ADR-0198): у бою району — мальований тайл води (ряд Порту атласа районів); п30.9 — безодня «того боку»
  if (da !== null) {
    const img = da.img;
    const sy = district === 'beyond' ? da.sy : DISTRICT_ROW.west * METRO_TILE;
    ctx.save();
    for (const c of cells) {
      if (c.water !== true) continue;
      ctx.globalAlpha = dimFog && !c.visible ? LOW_CRATE_FOG_ALPHA : 1;
      const sx = DISTRICT_WATER_COL * METRO_TILE;
      ctx.drawImage(img, sx, sy, METRO_TILE, METRO_TILE, c.x * cell, c.y * cell, cell, cell);
    }
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.lineWidth = Math.max(1, Math.round(cell / 24));
  ctx.strokeStyle = WATER_WAVE;
  for (const c of cells) {
    if (c.water !== true) continue;
    ctx.globalAlpha = dimFog && !c.visible ? LOW_CRATE_FOG_ALPHA : 1;
    const x0 = c.x * cell;
    const y0 = c.y * cell;
    ctx.fillStyle = WATER_FILL;
    ctx.fillRect(x0, y0, cell, cell);
    ctx.beginPath();
    for (const fy of [0.38, 0.7]) {
      const y = y0 + Math.round(cell * fy);
      ctx.moveTo(x0 + cell * 0.15, y);
      ctx.quadraticCurveTo(x0 + cell * 0.32, y - cell * 0.1, x0 + cell * 0.5, y);
      ctx.quadraticCurveTo(x0 + cell * 0.68, y + cell * 0.1, x0 + cell * 0.85, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// Т.514 (п53.12): шари drawNightTerrain — окремі функції, порядок малювання той самий.
// Підлога з ассетами: картина cover на весь buffer, у штурмі бази — шахта й кімнати своїми тайлами.
function drawArtFloor(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cells: readonly TerrainCell[],
  cell: number,
  district: TerrainLook | undefined,
  art: BaseArt | null,
  metroBg: CanvasImageSource,
  day: number
): void {
  // цілісна картина підлоги: cover на весь buffer, центр — у центрі канви
  // (квадратний ассет у квадратну канву 960×960 — рівномірний масштаб)
  const floor = art?.floor ?? lookFloor(district, day) ?? metroBg;
  const { w: iw, h: ih } = imgSize(floor);
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(floor, Math.round((w - dw) / 2), Math.round((h - dh) / 2), Math.round(dw), Math.round(dh));
  // об'єкти поверх підлоги: піксель-арт атлас — nearest-neighbor, 1:1
  ctx.imageSmoothingEnabled = false;
  // п27.7: штурм бази — шахта й кімнати своїми тайлами поверх підлоги коридорів
  if (art !== null)
    for (const c of cells) {
      if (c.blocked) continue;
      const k = art.kind(c.x, c.y);
      if (k !== 'shaft' && k !== 'room') continue;
      ctx.drawImage(art.tiles, BASE_TILE_COL[k] * METRO_TILE, 0, METRO_TILE, METRO_TILE, c.x * cell, c.y * cell, cell, cell);
    }
}

// Т.702 (ADR-0344): денні тіні району — сонце ліворуч угорі. Стіна кидає тінь праворуч униз на SHADOW_LEN клітинки,
// низька перешкода й бочка — овал під собою. Усе — одним контуром (nonzero), тож тіні сусідів не темнішають удвічі.
// Під стінами, водою й перешкодами; сила — за силою дня. Ліхтар і балкон тіні не кидають: вони не укриття.
const SHADOW_RGB = '22,26,48';
const SHADOW_ALPHA = 0.42;
const SHADOW_LEN = 0.42;
function drawDayShadows(ctx: CanvasRenderingContext2D, cells: readonly TerrainCell[], cell: number, day: number): void {
  if (day <= 0) return;
  ctx.save();
  ctx.fillStyle = 'rgba(' + SHADOW_RGB + ',' + (SHADOW_ALPHA * day).toFixed(3) + ')';
  ctx.beginPath();
  for (const c of cells) {
    const x = c.x * cell;
    const y = c.y * cell;
    if (c.blocked) {
      const d = cell * SHADOW_LEN;
      ctx.moveTo(x, y);
      ctx.lineTo(x + cell, y);
      ctx.lineTo(x + cell + d, y + d);
      ctx.lineTo(x + cell + d, y + cell + d);
      ctx.lineTo(x + d, y + cell + d);
      ctx.lineTo(x, y + cell);
      ctx.closePath();
    } else if (c.low === true || c.feature === 'barrel') {
      ctx.moveTo(x + cell * 1.06, y + cell * 0.86);
      ctx.ellipse(x + cell * 0.62, y + cell * 0.86, cell * 0.44, cell * 0.17, 0, 0, Math.PI * 2);
    }
  }
  ctx.fill();
  ctx.restore();
}

// Стіни на blocked-клітинках: тайл цілком або чверті (wallQuads) — район, «той бік», штурм бази.
function drawArtWalls(
  ctx: CanvasRenderingContext2D,
  cells: readonly TerrainCell[],
  cell: number,
  district: TerrainLook | undefined,
  da: DistrictAtlas | null,
  art: BaseArt | null,
  metroTiles: CanvasImageSource
): void {
  // стіни — на blocked-клітинках (за мапою рельєфу); Т.146 (ADR-0127): сусідні стіни — одна
  // маса з чвертей того самого тайла (wallQuads), одиночна — тайл цілком, як раніше
  const { walls } = cellSets(cells); // #765: кеш між кадрами
  const isWall = (x: number, y: number): boolean => walls.has(x + ',' + y);
  // п23.7 (ADR-0198): у бою району — стіна району (кол. 0 його ряду), стик чвертями — той самий
  const wallImg = art?.tiles ?? da?.img ?? metroTiles;
  const wy = art !== null ? 0 : (da?.sy ?? 0);
  // п31.5: варіант стіни «того боку» — один на суцільну масу
  const mass = art === null && district === 'beyond' && da !== null ? beyondWallMassCols(walls) : null;
  for (const c of cells) {
    if (!c.blocked) continue;
    // п27.7: у штурмі — скеля чи стіна приміщення (baseCellKind); стик чвертями — у межах свого тайла
    const k = art?.kind(c.x, c.y);
    const wx = (k === 'rock' || k === 'wall' ? BASE_TILE_COL[k] : (mass?.get(c.x + ',' + c.y) ?? METRO_WALL_COL)) * METRO_TILE;
    // п43.5 (Т.430, 230 (в)): дах «Нетрів» — вирізи чвертей за хешем, без сітки одного візерунка
    const quads = wallQuads(isWall, c.x, c.y, METRO_TILE, art === null && district === 'south' && da !== null);
    if (quads === null) {
      ctx.drawImage(wallImg, wx, wy, METRO_TILE, METRO_TILE, c.x * cell, c.y * cell, cell, cell);
      continue;
    }
    for (const q of quads) {
      ctx.drawImage(wallImg, wx + q.sx, wy + q.sy, q.sw, q.sh, (c.x + q.dx) * cell, (c.y + q.dy) * cell, cell / 2, cell / 2);
    }
  }
}

// Декори метро на відкритих клітинках (без RNG).
function drawArtDecor(
  ctx: CanvasRenderingContext2D,
  cells: readonly TerrainCell[],
  cell: number,
  district: TerrainLook | undefined,
  art: BaseArt | null,
  metroTiles: CanvasImageSource
): void {
  // декори — рідкий детермінований розклад на відкритих (без RNG); п20.2: не під ящиком
  for (const c of cells) {
    if (art !== null || (district === 'beyond' && beyondTilesImg !== null)) break; // п27.7: у штурмі бази декору метро (уламки авто, голограми) немає; п30.9 — і «по той бік»
    if (c.blocked || c.low === true || c.water === true || c.feature !== undefined) continue; // п26.5: не під особливістю
    const dcol = decorCol(c.x, c.y);
    if (dcol === null) continue;
    // п43.5 (Т.430, ADR-0282; 230 (б)): уламки авто з атласа метро — лише на підлозі метро; на підлогах районів вони
    // читались як перешкода (клітинка прохідна)
    if (district !== undefined && district !== 'beyond' && dcol === METRO_DECOR_COL['уламки']) continue; // «той бік» без ассетів — як метро
    ctx.drawImage(metroTiles, dcol * METRO_TILE, 0, METRO_TILE, METRO_TILE, c.x * cell, c.y * cell, cell, cell);
  }
}

// Туман з ассетами: знебарвлення, відтінок теми, приглушення і штрих клітинок поза оглядом.
function drawArtFog(ctx: CanvasRenderingContext2D, cells: readonly TerrainCell[], cell: number, px: number): void {
  // Т.44: знебарвлення клітинок туману — до приглушення; режим накладання
  // повертає restore
  ctx.save();
  ctx.globalCompositeOperation = 'saturation';
  ctx.fillStyle = FOG_GREY;
  for (const c of cells) {
    if (!c.visible) ctx.fillRect(c.x * cell, c.y * cell, cell, cell);
  }
  // п31.2 (ADR-0261 п. 2; макет Б): туман у тоні теми — відтінок поверх знебарвлення (неон — без нього)
  if (pal.fogTint !== null) {
    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle = pal.fogTint;
    for (const c of cells) {
      if (!c.visible) ctx.fillRect(c.x * cell, c.y * cell, cell, cell);
    }
  }
  ctx.restore();
  // туман: приглушення клітинок поза зоною видимості (вміст не розкривається)
  ctx.fillStyle = pal.tileFog;
  for (const c of cells) {
    if (!c.visible) ctx.fillRect(c.x * cell, c.y * cell, cell, cell);
  }
  // Т.44: штрих — діагоналі в межах кожної клітинки туману
  ctx.save();
  ctx.strokeStyle = pal.fogHatch;
  // Т.119: на зменшеній канві (телефон) штрих 1 px buffer'а ставав 0,2 CSS px — товщина
  // і крок тримаються в CSS px (як на 1366 × 768: ≈ 0,7 і 5,5 px); на більшій канві — як було
  ctx.lineWidth = Math.max(1, 0.7 * px);
  const step = fogHatchStep(px);
  ctx.beginPath();
  for (const c of cells) {
    if (c.visible) continue;
    const x0 = c.x * cell;
    const y0 = c.y * cell;
    for (let d = 0; d < 2 * cell; d += step) {
      ctx.moveTo(x0 + Math.max(0, d - cell), y0 + Math.min(d, cell));
      ctx.lineTo(x0 + Math.min(d, cell), y0 + Math.max(0, d - cell));
    }
  }
  ctx.stroke();
  ctx.restore();
}

// Фолбек без ассетів: два тони, особливості, вода, ящики і тонка сітка.
function drawFallbackTerrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cells: readonly TerrainCell[],
  cell: number,
  district: TerrainLook | undefined
): void {
  // фолбек: два тони (відкритий / завалений) × туман/видимо, відтінок — хеш
  for (const c of cells) {
    ctx.fillStyle = terrainShade(c.x, c.y, c.blocked, c.visible, pal);
    ctx.fillRect(c.x * cell, c.y * cell, cell - 1, cell - 1);
  }
  const da = districtAtlas(district, 0); // фолбек — нічні два тони, день його не міняє
  drawFeatures(ctx, cells, cell, da, true);
  drawWater(ctx, cells, cell, true, district, da);
  drawLowCrates(ctx, cells, cell, true, da);
  // тонка сітка: 1px у проміжках між клітинками (стовпці і рядки)
  ctx.fillStyle = pal.grid;
  const cols = Math.floor(w / cell);
  const rows = Math.floor(h / cell);
  for (let i = 1; i < cols; i++) ctx.fillRect(i * cell - 1, 0, 1, h);
  for (let j = 1; j < rows; j++) ctx.fillRect(0, j * cell - 1, w, 1);
}

// Над тереном в обох гілках: темніший туман «Нетрів», м'який край і межа зору.
function drawFogEdges(
  ctx: CanvasRenderingContext2D,
  cells: readonly TerrainCell[],
  cell: number,
  vis: ReturnType<typeof visibleKeys>,
  px: number,
  dark: boolean
): void {
  if (dark) {
    ctx.fillStyle = pal.darkFog;
    for (const c of cells) if (!c.visible) ctx.fillRect(c.x * cell, c.y * cell, cell, cell);
  }
  // м'який край туману: напівпрозоре перекриття на клітинках туману біля видимих
  ctx.fillStyle = pal.fogEdge;
  for (const c of cells) {
    if (c.visible) continue;
    if (hasVisibleNeighbor(vis, c.x, c.y)) ctx.fillRect(c.x * cell, c.y * cell, cell - 1, cell - 1);
  }
  // Т.44: межа зору — лінія між видимою клітинкою і туманом (з ассетами і у фолбеку)
  const border = fogBorderSegments(cells);
  if (border.length > 0) {
    ctx.save();
    ctx.strokeStyle = pal.fogBorder;
    ctx.lineWidth = Math.max(FOG_BORDER_W, 1.4 * px);
    ctx.beginPath();
    for (const e of border) {
      ctx.moveTo(e.x1 * cell, e.y1 * cell);
      ctx.lineTo(e.x2 * cell, e.y2 * cell);
    }
    ctx.stroke();
    ctx.restore();
  }
}
export function drawNightTerrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cells: readonly TerrainCell[],
  cell: number,
  px = 1, // Т.119: px buffer'а на CSS px — штрих і межа туману тримають товщину в CSS px
  district?: TerrainLook, // п23.7 (ADR-0198): район бойовища — тайли й підлога району; п30.9 — «той бік»; без нього — як до п23.7
  dark = false, // п26.5 (ADR-0217): «Нетрі» — туман темніший (DARK_FOG)
  base = false, // п27.7 (ADR-0226): штурм бази — підлога коридорів, ґрати шахти, підлога кімнат, скеля і стіни з атласа бази
  day = 0 // п28.6 (ADR-0233): сила дня 0..1; Т.702 (ADR-0344) — денні картини району й тіні (0 — ніч)
): void {
  // фон на весь buffer (при трясці translate оголює край — колір збігається з CSS-тлом); п31.2 — тло теми
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);
  // мапа видимості для м'якого краю туману (сусідство за 4 напрямками)
  const vis = visibleKeys(cells);
  const art = baseArt(base, cells);
  if (metroBgImg !== null && metroTilesImg !== null) {
    // Т.702 (ADR-0344): день — денні картини району (світанок і смеркання — суміш з нічними) і тіні кодом; під туманом:
    // клітинки поза оглядом знебарвлюються й приглушуються, як уночі
    const da = districtAtlas(district, day);
    drawArtFloor(ctx, w, h, cells, cell, district, art, metroBgImg, day);
    drawDayShadows(ctx, cells, cell, day);
    drawArtWalls(ctx, cells, cell, district, da, art, metroTilesImg);
    drawArtDecor(ctx, cells, cell, district, art, metroTilesImg);
    drawFeatures(ctx, cells, cell, da, false, day); // п26.5: балкони й ліхтарі — під бійцями й туманом
    drawWater(ctx, cells, cell, false, district, da);
    drawLowCrates(ctx, cells, cell, false, da, art);
    drawArtFog(ctx, cells, cell, px);
  } else {
    drawFallbackTerrain(ctx, w, h, cells, cell, district);
  }
  drawFogEdges(ctx, cells, cell, vis, px, dark);
}
