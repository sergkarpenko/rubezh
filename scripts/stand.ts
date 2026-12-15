/// <reference types="vite/client" />
// scripts/stand.ts — стенд терену бою (Т.146, кандидат процесу 124, Т.163): `drawNightTerrain` справжніми
// ассетами (`assets/metro-bg.webp`, `assets/metro-tiles.png`) на мапі `makeTestMap` без решти гри — варіант
// малювання канви перевіряти тут правкою `src/render-*.ts` чи `src/core/render-core.ts` у гілці (docs/agents/ui.md).
// Поза збіркою гри: `npx vite --port 4180` з кореня клону, сторінка
//   http://localhost:4180/rubezh/scripts/stand.html?seed=1&density=0.08&fog=0
// seed і density — аргументи `makeTestMap` (поле 20 × 20); fog — стовпчик, з якого клітинки в тумані (0 — без
// туману); district=west|north|east|south (п23.7, ADR-0198) — мапа району `districtMap` (seed — сід мапи) з тайлами
// й підлогою району, низькими перешкодами й водою; п26.5 (ADR-0217) — і з особливостями району (бочки, балкони, ліхтарі,
// темрява «Нетрів»); base=1 (п27.7, ADR-0226) — мапа штурму бази (`baseAssaultMap`, план з п'ятьма приміщеннями, пост
// біля шахти) з тайлами й підлогою бази; units=1 — зразки бійців і ворогів зі значками наміру (око, стрілка) і ⚑ розриву на краю;
// п30.9 (ADR-0254): beyond=1 — мапа «того боку» (`beyondMap`, seed — сід мапи) з тайлами й підлогою «того боку»; з units=1 — і Аватар
// п28.6 (ADR-0233): day=0..1 — сила денного відтінку (як `battleDayLevel`), sky=clear|fog|rain|downpour і t=<мс> —
// погода місії й риса району ambient-шаром на кадрі t (без `sky` і `t` — терен без ambient, як до п28.6); geo=1 — мапа міста (`drawGeoTerrain`, 768 × 432) з тим самим day. Готовність — `data-ready="1"` на `body`, невдале завантаження ассета — `data-error`; знімок — scripts/stand-shot.ts.
import {
  initBaseTiles,
  initBeyondTiles,
  drawGeoTerrain,
  drawNightTerrain,
  initGeoMap,
  drawRiftMarker,
  drawUnitSprite,
  initDistrictFloors,
  initDistrictTiles,
  initMetroMap,
  initMetroTiles,
  initPixelSprites,
  initUnitAtlas,
  isMetroTerrainReady,
  unitRing,
} from '../src/render';
import { makeTestMap } from '../src/core/map';
import { districtMap } from '../src/core/mission';
import { baseAssaultMap } from '../src/core/base-map';
import { beyondMap } from '../src/core/beyond';
import { createBasePlan } from '../src/core/base';
import { REGION_IDS, type RegionId } from '../src/core/regions';
import type { TerrainCell } from '../src/core/render-core';
import { BCELL, GCELL } from '../src/ui/grid';
import { districtFeature, paintBattleAmbient, SKIES, type Sky } from '../src/ui/ambient';
import { paintDaylight } from '../src/ui/daylight';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number): number => {
  const v = Number(q.get(k));
  return q.has(k) && Number.isFinite(v) ? v : d;
};
const dq = q.get('district');
const district = REGION_IDS.find((r) => r === dq) as RegionId | undefined;
// п26.4 (ADR-0216): corners=1 — мапа місії зонда (чотири чисті кути); без нього — мапа інциденту
const base = num('base', 0) === 1;
const beyond = num('beyond', 0) === 1;
const plan = createBasePlan();
plan.places[5] = { kind: 'alchemy', level: 1 };
plan.places[6] = { kind: 'infirmary', level: 1 };
plan.places[8] = { kind: 'post', level: 1 };
plan.places[10] = { kind: 'barracks', level: 1 };
const map = base
  ? baseAssaultMap(plan, num('seed', 1)).map
  : beyond
    ? beyondMap(num('seed', 1))
    : district !== undefined
      ? districtMap(district, num('seed', 1), num('corners', 0) === 1)
      : makeTestMap(num('seed', 1), 20, 20, num('density', 0.08));
const fog = num('fog', 0);
const cells: TerrainCell[] = [];
for (let y = 0; y < map.height; y++)
  for (let x = 0; x < map.width; x++) {
    const k = x + ',' + y;
    const c: TerrainCell = { x, y, blocked: map.blocked.has(k), visible: fog <= 0 || x < fog };
    if (map.low?.has(k) === true) c.low = true;
    if (map.water?.has(k) === true) c.water = true;
    if (map.barrels?.has(k) === true) c.feature = 'barrel';
    else if (map.balconies?.has(k) === true) c.feature = 'balcony';
    else if (map.lamps?.has(k) === true) c.feature = 'lamp';
    cells.push(c);
  }

// ассет не завантажився — `data-error` з адресою на `body` замість безкінечного очікування
let pending = 0;
const load = (url: string, onLoad: (img: CanvasImageSource) => void): void => {
  const img = new Image();
  pending++;
  img.onload = () => {
    pending--;
    onLoad(img);
  };
  img.onerror = () => {
    document.body.dataset.error = url;
  };
  img.src = url;
};
initMetroMap(load);
initMetroTiles(load);
const units = num('units', 0) === 1;
if (units) {
  initUnitAtlas(load);
  initPixelSprites((w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h }));
}
if (base) initBaseTiles(load);
if (beyond) initBeyondTiles(load);
if (district !== undefined) {
  initDistrictTiles(load);
  initDistrictFloors(load);
}

const day = num('day', 0);
const sky = SKIES.find((k) => k === q.get('sky')) as Sky | undefined;
const geo = num('geo', 0) === 1;
if (geo) initGeoMap(load);

const canvas = document.getElementById('stand') as HTMLCanvasElement;
if (geo) Object.assign(canvas, { width: 16 * GCELL, height: 9 * GCELL });
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
const draw = (): void => {
  if (!isMetroTerrainReady() || pending > 0) {
    if (document.body.dataset.error === undefined) requestAnimationFrame(draw);
    return;
  }
  if (geo) {
    drawGeoTerrain(ctx, canvas.width, canvas.height, GCELL);
    paintDaylight(ctx, 0, 0, canvas.width, canvas.height, day);
    document.body.dataset.ready = '1';
    return;
  }
  drawNightTerrain(ctx, canvas.width, canvas.height, cells, BCELL, 1, beyond ? 'beyond' : district, map.vision !== undefined, base, day);
  if (units) {
    // зразки (п26.5): перші вільні клітинки ряду — бійці ліворуч, вороги праворуч; ⚑ — на правому краю
    const free = (y: number, xs: number[]): number => xs.find((x) => !map.blocked.has(x + ',' + y) && !map.low?.has(x + ',' + y)) ?? xs[0];
    const at = (x: number, y: number) => ({ cx: x * BCELL + BCELL / 2, cy: y * BCELL + BCELL / 2, r: 8, hp: 6, maxHp: 8 });
    for (const [i, y] of [8, 11].entries())
      drawUnitSprite(ctx, {
        side: 'player',
        ...at(free(y, [3, 4, 5, 2]), y),
        selected: i === 0,
        ring: unitRing('player', 'p' + i),
        overwatch: i === 1,
      });
    const demons: { y: number; intent?: 'watch' | 'retreat'; kind: 'demon' | 'golem' | 'eye' | 'avatar' }[] = [
      { y: 6, intent: 'watch', kind: 'demon' },
      { y: 10, intent: 'retreat', kind: beyond ? 'avatar' : 'golem' },
      { y: 13, kind: 'eye' },
    ];
    for (const d of demons)
      drawUnitSprite(ctx, {
        side: 'alien',
        ...at(free(d.y, [14, 15, 13, 16]), d.y),
        selected: false,
        overwatch: false,
        kind: d.kind,
        ring: unitRing('alien', 'a', d.kind),
        ...(d.intent ? { intent: [d.intent] } : {}),
      });
    drawRiftMarker(ctx, map.width - 1, 9, BCELL);
  }
  const feature = districtFeature(district);
  // аудит PR #607: ambient-шар — лише з `sky` чи `t`, без них стенд малює терен, як до п28.6
  if ((sky !== undefined || q.has('t')) && (sky !== undefined || feature !== undefined))
    paintBattleAmbient(
      ctx,
      {
        cell: BCELL,
        cw: canvas.width,
        ch: canvas.height,
        cells,
        units: [],
        ...(sky !== undefined ? { sky } : {}),
        ...(feature !== undefined ? { feature } : {}),
      },
      num('t', 1000)
    );
  document.body.dataset.ready = '1';
};
draw();
