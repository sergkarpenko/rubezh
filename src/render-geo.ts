// src/render-geo.ts — геосцена (п53.12, поділ render.ts): цілісна картина світу,
// вогні міст, радарна вежа, значки й вузли, база, Брама, інциденти, сенсори,
// перехоплювачі, зонди, ангари і терен геосцени.

import { GEO_ICON_CELL, GEO_ICON_ORDER, GEO_ICON_PX, geoIsLand, GEO_LAND_ROWS, type GeoIcon } from './core/render-core';
import { INCIDENT_TYPES, type IncidentType } from './core/incidents';
import {
  BASE_SPRITE,
  FIGHTER_SPRITE,
  SPRITE_SCALE,
  PROBE_HARVESTER_SPRITE,
  PROBE_LANDED_SPRITE,
  PROBE_SCOUT_SPRITE,
  type BaseSprite,
  type FighterSprite,
  type PixelSprite,
  type ProbeSprite,
} from './core/sprites';
import geoMapUrl from '../assets/geo-map.webp';
import geoMapDayUrl from '../assets/geo-map-day.webp';
import geoLights1Url from '../assets/geo-lights-1.webp';
import geoLights2Url from '../assets/geo-lights-2.webp';
import geoLights3Url from '../assets/geo-lights-3.webp';
import radarTowerUrl from '../assets/radar-tower.png';
import geoIconsUrl from '../assets/geo-icons.png';
import geoNodeDawnUrl from '../assets/geo-node-dawn.png';
import geoNodeBrassUrl from '../assets/geo-node-brass.png';
import geoNodeNoonUrl from '../assets/geo-node-noon.png';
import geoNodeLagoonUrl from '../assets/geo-node-lagoon.png';
import geoNodeGardenUrl from '../assets/geo-node-garden.png';
import incidentIconsUrl from '../assets/incident-icons.png';
import { CANVAS_PALETTES, type CanvasPalette, type ThemeId } from './core/canvas-palette';
import { dayArt, imgSize, themeOf, pal, drawPixelSprite, type LoadMetroAsset } from './render-theme';
import { GATE_COLOR, RELAY_COLOR, SABOTAGE_COLOR, drawRelayMast } from './render-units';

// Прозорість піксель-спрайта зонда (фолбек без аркуша значків).
const PROBE_SOFT_ALPHA = 0.85;

// --- Геосцена — ОДНА цілісна картина світу (позафазна лінія «візуальні порівняння», 2026-10-21;
// з п19.5, ADR-0163, — картина «Живі береги»; з п21.2, ADR-0176, — картина мегаполіса) ---
// Фон — assets/geo-map.webp (1120×630, 16:9; аркуш Gemini п21.2 — чотири райони міста на місцях
// REGION_OF між ріками й каналами, конвертер scripts/assets/convert_geo_t220.py): малюється cover на всю
// канву геосцени (1120/768 = 630/432 — точний 16:9, без швів); розклад суші GEO_LAYOUT
// (render-core) ВИВЕДЕНО тим самим конвертером з цієї ж картини (ознака r + g - b, поріг Отсу),
// тож розклад збігається з картиною. Вогні міст намальовані на самій карті (оверлей вимкнено).
// Значок вузла — з аркуша значків (initGeoIcons нижче); без аркуша — вежа-радар
// assets/radar-tower.png (flood-fill альфа по чорному тлу сирця, 96×95 — 2× клітинки), по
// центру клітинки бази. Фолбек без ассетів — розклад двома тонами (суша/океан; поведінка не
// залежить від ассета, тести від ассета не залежать, сейви не зачіпаються — ADR-0026).
// Ліниве завантаження — той самий патерн, що initUnitAtlas (ADR-0072).
export type LoadGeoAsset = (url: string, onLoad: (img: CanvasImageSource) => void) => void;
let geoMapImg: CanvasImageSource | null = null;
let geoMapDayImg: CanvasImageSource | null = null; // Т.702 (ADR-0344): денна мапа — перероблена з нічної, береги ті самі
let geoTowerImg: CanvasImageSource | null = null;

export function initGeoMap(load: LoadGeoAsset): void {
  geoMapImg = null;
  geoMapDayImg = null;
  load(geoMapUrl, (img) => {
    geoMapImg = img;
  });
  load(geoMapDayUrl, (img) => {
    geoMapDayImg = img;
  });
}

// п42.5 (Т.421, ADR-0281 — «Анімації Gemini»): вогні нічного міста — три кадри світла тієї самої картини
// (assets/geo-lights-{1,2,3}.webp: 1 — вогні всього міста, 2 і 3 — інші набори вікон і ліхтарів; 1120×630, конвертер scripts/assets/convert_geo_lights_t421.py): кадр Gemini
// «вогні ввімкнено», вирівняний по geo-map.webp, мінус сама картина — лише світло на чорному. Малюються
// поверх картини накладанням «lighter» (чорне нічого не додає), тож вогні лягають на свої вікна й дороги.
// Рівні кадрів (0..1) дає ambient-цикл; без «Анімації», за «менше руху», без кадрів чи без самої картини — картина як є.
const geoLightsImg: (CanvasImageSource | null)[] = [null, null, null];

export function initGeoLights(load: LoadGeoAsset): void {
  [geoLights1Url, geoLights2Url, geoLights3Url].forEach((url, i) => {
    geoLightsImg[i] = null;
    load(url, (img) => {
      geoLightsImg[i] = img;
    });
  });
}

export function isGeoLightsReady(): boolean {
  return geoLightsImg.every((img) => img !== null);
}

// Кадри світла cover на всю канву — той самий вписаний прямокутник, що й картина (drawGeoTerrain).
export function drawGeoLights(ctx: CanvasRenderingContext2D, w: number, h: number, levels: readonly number[]): void {
  if (geoMapImg === null) return; // фолбек двома тонами — вогні картини лягли б не на свої місця
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.imageSmoothingEnabled = true;
  geoLightsImg.forEach((img, i) => {
    const a = levels[i] ?? 0;
    if (img === null || a <= 0) return;
    const { w: iw, h: ih } = imgSize(img);
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.globalAlpha = Math.min(1, a);
    ctx.drawImage(img, Math.round((w - dw) / 2), Math.round((h - dh) / 2), Math.round(dw), Math.round(dh));
  });
  ctx.restore();
}

export function initGeoTower(load: LoadGeoAsset): void {
  geoTowerImg = null;
  load(radarTowerUrl, (img) => {
    geoTowerImg = img;
  });
}

// Прапорці готовності (фолбеки — !ready).
export function isGeoMapReady(): boolean {
  return geoMapImg !== null;
}

export function isGeoTowerReady(): boolean {
  return geoTowerImg !== null;
}

// п19.5 (ADR-0163): аркуш значків геосцени (assets/geo-icons.png, шість клітинок 96 × 96 —
// зонд-розвідник, зонд-збирач, перехоплювач, вузол, ангар, Брама) — ліниве завантаження, як карта;
// без аркуша — чинні значки кодом (ADR-0072).
let geoIconsImg: CanvasImageSource | null = null;
// п38.3 (ADR-0275): значок вузла тем, крім чинної, — кільце вежі в акценті теми
// (assets/geo-node-<тема>.png 96 × 96, scripts/assets/theme_node_icon_t387.py); поки не завантажено — з аркуша
const GEO_NODE_URLS: Readonly<Record<Exclude<ThemeId, 'neon'>, string>> = {
  dawn: geoNodeDawnUrl,
  brass: geoNodeBrassUrl,
  noon: geoNodeNoonUrl,
  lagoon: geoNodeLagoonUrl,
  garden: geoNodeGardenUrl,
};
const geoNodeImgs: Partial<Record<ThemeId, CanvasImageSource>> = {};

export function initGeoIcons(load: LoadGeoAsset): void {
  geoIconsImg = null;
  for (const id of Object.keys(geoNodeImgs) as ThemeId[]) delete geoNodeImgs[id];
  load(geoIconsUrl, (img) => {
    geoIconsImg = img;
  });
  for (const [id, url] of Object.entries(GEO_NODE_URLS) as [ThemeId, string][])
    load(url, (img) => {
      geoNodeImgs[id] = img;
    });
}

export function isGeoIconsReady(): boolean {
  return geoIconsImg !== null;
}

// Значок аркуша по центру (cx, cy), сторона side (типово — GEO_ICON_PX); false — аркуша немає.
function drawGeoIcon(ctx: CanvasRenderingContext2D, icon: GeoIcon, cx: number, cy: number, side: number = GEO_ICON_PX[icon]): boolean {
  if (geoIconsImg === null) return false;
  ctx.imageSmoothingEnabled = true; // мальований значок, масштаб 96 → 34–48 не цілий
  const node = icon === 'node' ? geoNodeImgs[themeOf(pal)] : undefined;
  if (node !== undefined) {
    ctx.drawImage(node, 0, 0, GEO_ICON_CELL, GEO_ICON_CELL, Math.round(cx - side / 2), Math.round(cy - side / 2), side, side);
    return true;
  }
  const sx = GEO_ICON_ORDER.indexOf(icon) * GEO_ICON_CELL;
  ctx.drawImage(geoIconsImg, sx, 0, GEO_ICON_CELL, GEO_ICON_CELL, Math.round(cx - side / 2), Math.round(cy - side / 2), side, side);
  return true;
}

export function drawBaseSprite(ctx: CanvasRenderingContext2D, b: BaseSprite): void {
  // спрайт — трохи вище центру клітинки; підпис «ВУЗОЛ» прибрано (фідбек
  // власника 2026-10-23: текст на геосцені зайвий)
  drawPixelSprite(ctx, themedBaseSprite(), b.cx, b.cy - 6, SPRITE_SCALE);
}

// п38.3 (ADR-0275): вежа вузла в кольорах теми — свій спрайт на палітру (кеш растру — за об'єктом спрайта)
const themedBaseSprites = new Map<CanvasPalette, PixelSprite>();
function themedBaseSprite(): PixelSprite {
  if (pal === CANVAS_PALETTES.neon) return BASE_SPRITE;
  let def = themedBaseSprites.get(pal);
  if (def === undefined) {
    def = { rows: BASE_SPRITE.rows, palette: { P: pal.nodeBeacon, O: pal.nodeEdge, F: pal.nodeFill, D: pal.nodeWall } };
    themedBaseSprites.set(pal, def);
  }
  return def;
}

// Позафазна лінія «візуальні порівняння» (кандидат А): позначка бази геосцени —
// вежа-радар з assets/radar-tower.png (фото-спрайт, альфа flood-fill по чорному
// тлу сирця), вписується у клітинку зі збереженням аспекта, згладжування
// увімкнене (фото, не піксель-арт). Фідбек власника 2026-10-23: вежа —
// строго по ЦЕНТРУ клітинки бази (звідки виходить промінь/розгортка
// радара), а під клітинкою в скорегованій картині — острів. Підпис
// «ВУЗОЛ» прибрано (фідбек власника 2026-10-23). З п19.5 (ADR-0163) першим іде
// значок вузла з аркуша, вежа — фолбек без аркуша; без обох — піксельний
// спрайт ADR-0031 (drawBaseSprite); тести від ассета не залежать.
export function drawGeoBaseSprite(ctx: CanvasRenderingContext2D, b: BaseSprite): void {
  if (drawGeoIcon(ctx, 'node', b.cx, b.cy, b.size)) return; // п19.5: значок вузла з аркуша
  if (geoTowerImg === null) {
    drawBaseSprite(ctx, b);
    return;
  }
  const { w: iw, h: ih } = imgSize(geoTowerImg);
  const scale = Math.min(b.size / iw, b.size / ih); // вписати в клітинку
  const dw = Math.round(iw * scale);
  const dh = Math.round(ih * scale);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(geoTowerImg, Math.round(b.cx - dw / 2), Math.round(b.cy - dh / 2), dw, dh);
}
export function drawGatePortal(ctx: CanvasRenderingContext2D, g: { cx: number; cy: number; size: number; open: boolean }): void {
  const r = g.size * 0.34;
  ctx.globalAlpha = g.open ? 1 : 0.45;
  if (drawGeoIcon(ctx, 'gate', g.cx, g.cy)) {
    ctx.globalAlpha = 1; // п19.5: значок Брами з аркуша, приглушення — те саме
    return;
  }
  ctx.fillStyle = 'rgba(196,92,255,0.18)';
  ctx.beginPath();
  ctx.ellipse(g.cx, g.cy, r, r * 1.15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = GATE_COLOR;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(g.cx, g.cy, r * 0.55, r * 0.7, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#f0d4ff';
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ctx.fillRect(Math.round(g.cx + Math.cos(a) * r * 1.3) - 1, Math.round(g.cy + Math.sin(a) * r * 1.45) - 1, 2, 2);
  }
  ctx.globalAlpha = 1;
}

// п23.6 (ADR-0197; рішення власника «Кандидати ADR-0192»): інцидент району на геосцені — ромб-сигнал кодом
// до аркушів п23.7: «Порятунок» — бурштин з фігуркою, «Якір» — пурпур Розриву з виром; навколо — дуга залишку
// вікна (share 1 — щойно з'явився, 0 — вікно минає), від верху за годинниковою стрілкою. Без атласа і RNG.
// п29.4 (ADR-0238): «Оборона» — бірюза з генератором (квадрат із блискавкою), «Ескорт» — салатовий зі стрілкою.
// п29.5 (ADR-0239): «Гніздо» — золото босів, три комірки гнізда.
export const INCIDENT_COLORS = {
  порятунок: '#FFB454',
  якір: '#FF2E88',
  оборона: '#4FE0C8',
  ескорт: '#B8F36B',
  гніздо: '#FFD23F',
  диверсія: SABOTAGE_COLOR, // п33.5 (Т.347; рішення власника): помаранчевий
  "кур'єр": '#B36BFF', // п51.3 (ADR-0291; рішення власника карткою п51.3): фіолетовий Розриву, як COURIER_COLOR
  уламок: '#7FE3FF', // п63.3 (Т.616, ADR-0323; картка власника п63.3): блакитний кристал, як SHARD_COLOR на полі
  ретранслятор: RELAY_COLOR, // п70.3 (Т.668, ADR-0333; картка власника п70.3): синій, як зона на полі
  заслін: '#E8E4D8', // ADR-0371 п. 39: кістяний — кораловий макета (#FF7A5C) зливався з «Диверсією»
} as const;
export interface IncidentSprite {
  cx: number;
  cy: number;
  size: number; // сторона клітинки геосцени (GCELL)
  type: IncidentType;
  share: number; // 0..1 — частка вікна, що лишилась
}
// п31.5 (Т.330, ADR-0261 п. 6; 230 (а)): значки інцидентів з аркуша Gemini (assets/incident-icons.png 320 × 64, клітинка 64,
// порядок INCIDENT_TYPES; `convert_p31_t330.py`) — ромб із символом типу; дуга вікна — кодом, як раніше. Без аркуша — кодом.
export const INCIDENT_ICON = 64;
export const INCIDENT_SHEET_TYPES = 5; // клітинок на аркуші (перші п'ять INCIDENT_TYPES)
const INCIDENT_ICON_SCALE = 2.6; // сторона значка — 2,6 × d (ромб кодом — діагональ 2d)
let incidentIconsImg: CanvasImageSource | null = null;
export function initIncidentIcons(load: LoadMetroAsset): void {
  incidentIconsImg = null;
  load(incidentIconsUrl, (img) => {
    incidentIconsImg = img;
  });
}
export function drawIncidentSprite(ctx: CanvasRenderingContext2D, g: IncidentSprite): void {
  const col = INCIDENT_COLORS[g.type];
  const d = g.size * 0.3;
  // п33.4: «Диверсії» на аркуші немає (5 клітинок) — ромб кодом; п33.5 (Т.347): з бомбою, як заряд на полі
  if (incidentIconsImg !== null && INCIDENT_TYPES.indexOf(g.type) < INCIDENT_SHEET_TYPES) {
    const w = d * INCIDENT_ICON_SCALE;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const sx = INCIDENT_TYPES.indexOf(g.type) * INCIDENT_ICON;
    ctx.drawImage(incidentIconsImg, sx, 0, INCIDENT_ICON, INCIDENT_ICON, g.cx - w / 2, g.cy - w / 2, w, w);
    ctx.restore();
    drawIncidentShare(ctx, g, col, w / 2 + 2); // дуга — за кутами значка (аудит PR #676)
    return;
  }
  ctx.fillStyle = 'rgba(10,10,18,0.8)';
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(g.cx, g.cy - d);
  ctx.lineTo(g.cx + d, g.cy);
  ctx.lineTo(g.cx, g.cy + d);
  ctx.lineTo(g.cx - d, g.cy);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = col;
  ctx.lineWidth = 1;
  if (g.type === 'порятунок') {
    ctx.beginPath(); // фігурка: голова і тулуб
    ctx.arc(g.cx, g.cy - d * 0.32, d * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(g.cx - d * 0.17, g.cy - d * 0.1, d * 0.34, d * 0.45);
  } else if (g.type === 'оборона') {
    ctx.strokeStyle = col; // генератор: квадрат і блискавка
    ctx.strokeRect(g.cx - d * 0.38, g.cy - d * 0.38, d * 0.76, d * 0.76);
    ctx.beginPath();
    ctx.moveTo(g.cx + d * 0.08, g.cy - d * 0.3);
    ctx.lineTo(g.cx - d * 0.14, g.cy + d * 0.04);
    ctx.lineTo(g.cx + d * 0.1, g.cy + d * 0.04);
    ctx.lineTo(g.cx - d * 0.08, g.cy + d * 0.3);
    ctx.stroke();
  } else if (g.type === 'ескорт') {
    ctx.beginPath(); // стрілка до точки евакуації
    ctx.moveTo(g.cx + d * 0.45, g.cy);
    ctx.lineTo(g.cx - d * 0.05, g.cy - d * 0.4);
    ctx.lineTo(g.cx - d * 0.05, g.cy - d * 0.14);
    ctx.lineTo(g.cx - d * 0.4, g.cy - d * 0.14);
    ctx.lineTo(g.cx - d * 0.4, g.cy + d * 0.14);
    ctx.lineTo(g.cx - d * 0.05, g.cy + d * 0.14);
    ctx.lineTo(g.cx - d * 0.05, g.cy + d * 0.4);
    ctx.closePath();
    ctx.fill();
  } else if (g.type === 'диверсія') {
    ctx.strokeStyle = col; // бомба з ґнотом
    ctx.beginPath();
    ctx.arc(g.cx - d * 0.06, g.cy + d * 0.1, d * 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(g.cx + d * 0.1, g.cy - d * 0.12);
    ctx.quadraticCurveTo(g.cx + d * 0.2, g.cy - d * 0.36, g.cx + d * 0.34, g.cy - d * 0.32);
    ctx.stroke();
    ctx.fillStyle = '#FFE08A'; // іскра
    ctx.beginPath();
    ctx.arc(g.cx + d * 0.36, g.cy - d * 0.34, d * 0.08, 0, Math.PI * 2);
    ctx.fill();
  } else if (g.type === "кур'єр") {
    ctx.strokeStyle = col; // п51.3 (ADR-0291): руна кур'єра — риска з навскісною
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(g.cx, g.cy - d * 0.42);
    ctx.lineTo(g.cx, g.cy + d * 0.42);
    ctx.moveTo(g.cx - d * 0.24, g.cy - d * 0.12);
    ctx.lineTo(g.cx + d * 0.24, g.cy + d * 0.12);
    ctx.stroke();
  } else if (g.type === 'уламок') {
    ctx.beginPath(); // п63.3 (Т.616): кристал уламка — ромб, як на полі бою
    ctx.moveTo(g.cx, g.cy - d * 0.42);
    ctx.lineTo(g.cx + d * 0.24, g.cy);
    ctx.lineTo(g.cx, g.cy + d * 0.42);
    ctx.lineTo(g.cx - d * 0.24, g.cy);
    ctx.closePath();
    ctx.fill();
  } else if (g.type === 'ретранслятор') {
    ctx.lineWidth = 1.5; // п70.3 (Т.668): щогла з хвилями, як на полі бою
    drawRelayMast(ctx, g.cx, g.cy + d * 0.08, d * 0.95);
  } else if (g.type === 'заслін') {
    const y = g.cy + d * 0.06; // ADR-0371 п. 39: міна — коло з променями
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(g.cx, y, d * 0.11, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(g.cx, y, d * 0.3, 0, Math.PI * 2);
    for (const a of [-90, -30, 30, 90, 150, 210].map((x) => (x * Math.PI) / 180)) {
      ctx.moveTo(g.cx + Math.cos(a) * d * 0.3, y + Math.sin(a) * d * 0.3);
      ctx.lineTo(g.cx + Math.cos(a) * d * 0.46, y + Math.sin(a) * d * 0.46);
    }
    ctx.stroke();
  } else if (g.type === 'гніздо') {
    for (const [ox, oy] of [
      [0, -0.2],
      [-0.2, 0.15],
      [0.2, 0.15],
    ]) {
      ctx.beginPath(); // комірки гнізда
      ctx.arc(g.cx + d * ox, g.cy + d * oy, d * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = col; // вир: два кільця
    ctx.beginPath();
    ctx.ellipse(g.cx, g.cy, d * 0.42, d * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(g.cx, g.cy, d * 0.18, d * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  drawIncidentShare(ctx, g, col, d + 4);
}
function drawIncidentShare(ctx: CanvasRenderingContext2D, g: IncidentSprite, col: string, radius: number): void {
  const share = Math.max(0, Math.min(1, g.share));
  if (share > 0) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(g.cx, g.cy, radius, -Math.PI / 2, -Math.PI / 2 + share * Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineWidth = 1;
}

// п23.6 (ADR-0197): сенсор ангара — пунктирна рамка Чебишева радіуса range (SENSOR_RANGE чи 3 зі щоглою, п67.3) навколо
// ангара з перехоплювачем, як рамка радара вузла, тьмяніша; по вертикалі — у межах канви, по X — через край (cw).
export const SENSOR_FRAME = 'rgba(0,229,255,0.16)'; // неон; п31.2 — колір теми pal.sensorFrame
export function drawSensorFrame(
  ctx: CanvasRenderingContext2D,
  at: { x: number; y: number },
  range: number,
  cell: number,
  ch: number,
  cw?: number
): void {
  ctx.setLineDash([3, 4]);
  ctx.strokeStyle = pal.sensorFrame;
  const y0 = Math.max(0, (at.y - range) * cell);
  const y1 = Math.min(ch, (at.y + range + 1) * cell);
  const x0 = (at.x - range) * cell;
  const w = (2 * range + 1) * cell;
  ctx.strokeRect(x0, y0, w, y1 - y0);
  // п67.3: світ замкнений по X (chebyshevWrap) — рамка, що виходить за край канви, продовжується з другого краю
  if (cw !== undefined && x0 < 0) ctx.strokeRect(x0 + cw, y0, w, y1 - y0);
  if (cw !== undefined && x0 + w > cw) ctx.strokeRect(x0 - cw, y0, w, y1 - y0);
  ctx.setLineDash([]);
}

export function drawFighterSprite(ctx: CanvasRenderingContext2D, f: FighterSprite): void {
  if (f.angle !== undefined && f.angle !== 0) {
    // #1050: у польоті — носом за рухом (поворот навколо центру значка)
    ctx.save();
    ctx.translate(Math.round(f.cx), Math.round(f.cy)); // ціле, як drawGeoIcon без повороту — без тремтіння на ½ px
    ctx.rotate(f.angle);
    drawFighterSprite(ctx, { cx: 0, cy: 0 });
    ctx.restore();
    return;
  }
  if (drawGeoIcon(ctx, 'interceptor', f.cx, f.cy)) return; // п19.5: значок перехоплювача з аркуша
  drawPixelSprite(ctx, FIGHTER_SPRITE, f.cx, f.cy, SPRITE_SCALE);
}

// п19.5: приземлений зонд зі значком — кільце посадки під ним і приглушений значок.
export const PROBE_LANDED_RING = 'rgba(255,46,136,0.75)';
export const PROBE_LANDED_ALPHA = 0.8;

// п21.7 (кандидат 210 а, рішення власника «Світіння дрона-розвідника»): темний дрон-розвідник (34 px)
// губився на темних дахах картини міста — під значком м'яке пурпурове світіння Розриву (радіус
// PROBE_SCOUT_GLOW_R, від PROBE_SCOUT_GLOW до прозорого) — лише в польоті: у приземленого того самого
// кольору кільце посадки, світіння його замивало (аудит PR #544). Мок-контекст без градієнтів — без світіння.
export const PROBE_SCOUT_GLOW = 'rgba(255,46,136,0.55)';
export const PROBE_SCOUT_GLOW_R = 24;

function drawScoutGlow(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const g = typeof ctx.createRadialGradient === 'function' ? ctx.createRadialGradient(cx, cy, 0, cx, cy, PROBE_SCOUT_GLOW_R) : undefined;
  if (!g) return;
  g.addColorStop(0, PROBE_SCOUT_GLOW);
  g.addColorStop(1, 'rgba(255,46,136,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, PROBE_SCOUT_GLOW_R, 0, Math.PI * 2);
  ctx.fill();
}

export function drawProbeSprite(ctx: CanvasRenderingContext2D, u: ProbeSprite): void {
  if (geoIconsImg !== null) {
    if (u.landed) {
      ctx.strokeStyle = PROBE_LANDED_RING;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(u.cx, u.cy + 10, 16, 6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.globalAlpha = PROBE_LANDED_ALPHA;
    }
    if (u.kind === 'розвідник' && !u.landed) drawScoutGlow(ctx, u.cx, u.cy); // приземлений — кільце посадки, без світіння
    drawGeoIcon(ctx, u.kind === 'розвідник' ? 'scout' : 'harvester', u.cx, u.cy);
    ctx.globalAlpha = 1;
    return;
  }
  ctx.globalAlpha = PROBE_SOFT_ALPHA;
  const def = u.landed ? PROBE_LANDED_SPRITE : u.kind === 'розвідник' ? PROBE_SCOUT_SPRITE : PROBE_HARVESTER_SPRITE;
  drawPixelSprite(ctx, def, u.cx, u.cy, SPRITE_SCALE); // П13.5: 12×12 → 24px у клітинці GCELL 44
  ctx.globalAlpha = 1;
}

// п19.5 (ADR-0163): ангар регіону, де стоїть перехоплювач, — значок з аркуша; без аркуша — кодом:
// темне півкругле склепіння зі смугою над воротами в акценті теми (п38.3, ADR-0275; неон — ціан).
export const HANGAR_FILL = '#1c2633';
export function drawHangarSprite(ctx: CanvasRenderingContext2D, h: { cx: number; cy: number }): void {
  if (drawGeoIcon(ctx, 'hangar', h.cx, h.cy)) return;
  ctx.fillStyle = HANGAR_FILL;
  ctx.beginPath();
  ctx.arc(h.cx, h.cy + 8, 15, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = pal.hangarEdge;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = pal.hangarLight;
  ctx.fillRect(Math.round(h.cx - 7), Math.round(h.cy + 1), 14, 2);
}

// --- Терен геосцени — ОДНА цілісна картина світу (позафазна лінія «візуальні порівняння»;
// з п19.5 — картина «Живі береги», ADR-0163; з п21.2 — картина мегаполіса, ADR-0176) ---
// Фон — geo-map.webp cover на всю канву (ассет 1120×630, 16:9, 1120/768 = 630/432 — точне
// вписування без швів; згладжування увімкнене — мальована картина, не піксель-арт). Розклад суші GEO_LAYOUT
// виведено з цієї ж картини (render-core; константа — не залежить ні від
// сіда партії, ні в рантаймі від ассета). Фолбек !loaded — ТОЙ САМИЙ
// розклад двома тонами: квартали («суша») GEO_CELL_B, вода («океан») GEO_CELL_A (мапа читається
// і без ассета; поведінка не залежає від ассета, тести від ассета не залежать).
// Розклад і палітра — чиста логіка src/core/render-core.ts; тут — лише
// Canvas-виклики. Кадр еквівалентний малюванню з нуля (патерн renderGeo,
// урок П6.6). Чиста функція без DOM-стану; викликається з src/ui/panels.ts.
// Т.702 (ADR-0344): day — сила дня 0..1 (dayLevel): денна картина, на світанку й смерканні — суміш з нічною.
export function drawGeoTerrain(ctx: CanvasRenderingContext2D, w: number, h: number, cell: number, day = 0): void {
  // фон на весь buffer — краї канви не блимають (і підкладка під cover); п31.2 — тло теми
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);
  // розклад суші — фіксована константа, виведена з картини (одна мапа для всіх партій)
  const layout = GEO_LAND_ROWS;
  const cols = Math.ceil(w / cell);
  const rows = Math.ceil(h / cell);
  if (geoMapImg !== null) {
    // cover: масштаб по більшій стороні, центр — у центрі канви (ассет
    // 16:9 лягає точно; формула коректна для будь-якого аспекта джерела)
    const map = dayArt(geoMapImg, geoMapDayImg, day);
    const { w: iw, h: ih } = imgSize(map);
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(map, Math.round((w - dw) / 2), Math.round((h - dh) / 2), Math.round(dw), Math.round(dh));
  } else {
    // фолбек: ТОЙ САМИЙ розклад блобів двома тонами — суша GEO_CELL_B,
    // океан GEO_CELL_A (мапа читається і без ассета; behavior не залежить від нього)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        ctx.fillStyle = geoIsLand(layout, x, y) ? pal.geoCellB : pal.geoCellA;
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }
  }
  // тонка неонова сітка: лінії по межах клітинок наскрізь (ціан «Рубіжу»)
  ctx.strokeStyle = pal.geoGrid;
  ctx.lineWidth = 1;
  for (let x = 0; x <= cols; x++) {
    ctx.beginPath();
    ctx.moveTo(x * cell, 0);
    ctx.lineTo(x * cell, rows * cell);
    ctx.stroke();
  }
  for (let y = 0; y <= rows; y++) {
    ctx.beginPath();
    ctx.moveTo(0, y * cell);
    ctx.lineTo(cols * cell, y * cell);
    ctx.stroke();
  }
}
