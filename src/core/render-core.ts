// src/core/render-core.ts — чиста логіка кадрів і анімацій (пR.3, ADR-0038;
// П6.8 ADR-0029, П6.13): типи анімацій і фабрики, прогрес/позиція/тряска,
// черга AnimEngine з ін'єктованим планувальником, перетворювач подій логу в
// анімації (лог — джерело істини, байт-у-байт незмінний) і палітра терену
// нічного бойовища (хеш-варіація без RNG, ADR-0003). Жодного посилання на
// Canvas/DOM API (ADR-0002) — Canvas-виклики живуть у шарі відображення
// (src/render.ts), планувальник кадрів ін'єктується викликачем.

import { itemAt } from './lookup';
import type { BroodId } from './broods';
import { CANVAS_PALETTES, type CanvasPalette } from './canvas-palette';
import {
  JAM_RADIUS,
  SKYLARK_TURNS,
  VISION_RANGE,
  distance,
  exposedAt,
  lineCells,
  sightless,
  type GameEvent,
  type Side,
  type Trap,
  type Unit,
  type Vec2,
} from './combat';
import type { EnemyKind } from './enemies';
import { TECH_ID } from './mission';
// П14.5: розкладка геосцени 16×8 і хвіст перехоплення читають розміри світу та
// події журналу з geo.ts (лише типи/константи — ядро не змінюється, ADR-0002).
import { WORLD_H, WORLD_W, type GeoEvent } from './geo';

// --- П6.13 (П12.7, ADR-0064): неонова палітра — синьо-чорна основа, неонові акценти ---
// Ціан — гравець/«Рубіж», пурпур — Розрив, бурштин — спалахи (ADR-0064).

// Фон канви — той самий колір, що й CSS-тло елемента (src/styles/): при трясці
// translate оголює край 1–2px, і збіг кольорів лишає його непомітним.
// П12.7: фон поглиблено до синьо-чорного (ніч кібернетичної епохи).
export const NIGHT_BG = '#060a14'; // = CANVAS_PALETTES.neon.bg (п31.2: тло теми — у палітрі канви)
// Двотоновий терен: відкритий / завалений, у тумані — приглушені ті самі
// тони (туман — лише рельєф, ADR-0006). «Легка варіація клітинок» — по одному
// з чотирьох відтінків на клітинку за детермінованим хешем координат (без RNG,
// ADR-0003): сусідні клітинки розрізняються, мозаїка стабільна між кадрами.
// П12.7: тони зсунуті в синьо-чорну гаму під неонові акценти.
// п31.2 (ADR-0261 п. 2): чотири таблиці тонів — у палітрі канви теми (src/core/canvas-palette.ts,
// terrainOpen / terrainBlocked / terrainOpenFog / terrainBlockedFog; неон — ті самі кольори, що були тут).
// Тонка напівпрозора НЕОНОВА сітка (П12.7): 1px у проміжках між клітинками
// (клітинки малюються зі стороною cell−1 — сітка заповнює проміжок, урок П6.6).
export const GRID_COLOR = 'rgba(0,229,255,0.08)';
// М'який край туману: клітинка туману з видимим сусідом (4 напрямки)
// перекривається напівпрозорим тоном відкритої видимої клітинки — межа
// «видимо → туман» стає градієнтною. Сенс туману незмінний (ADR-0006):
// рельєф туману видно і так, вміст клітинки (юніти) не розкривається,
// перекриття однакове для порожньої і заваленої клітинки.
// П12.7: край м'якший — прозоріша заливка, перехід плавніший.
export const FOG_EDGE = 'rgba(11,18,32,0.4)';

// --- П12.7 (ADR-0064): терен геосцени — двотоновий із неоновою сіткою ---
// Геосцена не має рельєфу (туман лише в бойовищі, ADR-0006): фолбек без
// ассета картини — два синьо-чорні тони, океан GEO_CELL_A і суша GEO_CELL_B,
// за розкладом GEO_LAYOUT нижче; сітка — тонкі напівпрозорі неонові лінії
// (циан «Рубіжу»). Хеш-мозаїку П12.7 `geoCellTone` з П14.5 не викликав
// ніхто — видалено в Т.161.
export const GEO_CELL_A = '#0a1120';
export const GEO_CELL_B = '#0d1526';
export const GEO_GRID_COLOR = 'rgba(0,229,255,0.10)';

// --- п21.2 (ADR-0176): розклад кварталів геосцени з картини мегаполіса ---
// Терену геосцени НЕ існує в ядрі і сейвах (GeoState без мапи рельєфу, ADR-0026): розклад —
// суто шар відображення (фолбек без ассета малює його двома тонами: «суша» — квартали, «океан» —
// ріки, канали й море). Джерело — картина нічного мегаполіса згори assets/geo-map.webp (аркуш
// Gemini п21.2, чотири райони під REGION_OF), виведення — scripts/assets/convert_geo_t220.py тим
// самим способом, що п19.5 (convert_geo_t208.py): пікселі розмитої картини ділить поріг Отсу за
// ознакою r + g - b (темна синя вода — від'ємна, теплі дахи — додатна), клітинка 16 × 9 — квартал,
// якщо квартали займають ≥ 50 % її площі; частки й поріг — у звіті scripts/assets/geo-t220-report.json.
// Канали між районами здебільшого вужчі за пів клітинки: у розкладі — море (стовпці 0–1, крім (1, 5)),
// ріка Шпилі | Нетрі (рядок 5, клітинки 4–11) і окремі клітинки води (5, 2), (11, 4), (12, 8). Перевірки конвертера: вузол (8, 4) і ангари (2, 4),
// (13, 4), (8, 7) — квартали, кожен район має квартали.
// B — клітинка вузла (8, 4), суша (геометрія радара geo.ts без змін, ADR-0032). Розклад не
// залежить від сіда партії (константа, ADR-0003); світ циліндричний по X (wrap у geoIsLand).
// До п19.5 — розклад картини «нічний супутник» (scripts/geo-layout.py, історичний).
// п19.5–п21.1 — картина світу «Живі береги» (convert_geo_t208.py, звіт geo-t208-report.json).
export const GEO_LAYOUT: ReadonlyArray<string> = [
  '..LLLLLLLLLLLLLL',
  '..LLLLLLLLLLLLLL',
  '..LLL.LLLLLLLLLL',
  '..LLLLLLLLLLLLLL',
  '..LLLLLLBLL.LLLL',
  '.LLL........LLLL',
  '..LLLLLLLLLLLLLL',
  '..LLLLLLLLLLLLLL',
  '..LLLLLLLLLL.LLL',
];

// п19.5 (ADR-0163): аркуш значків геосцени assets/geo-icons.png — шість клітинок 96 × 96 у порядку
// аркуша Gemini (п21.2, ADR-0176: два дрони Розриву, гравідирижабль, вузол, ангар, Брама —
// scripts/assets/convert_geo_t220.py; ключі scout / harvester / interceptor — з п19.5) і сторона значка на канві геосцени (GCELL 48).
export type GeoIcon = 'scout' | 'harvester' | 'interceptor' | 'node' | 'hangar' | 'gate';
export const GEO_ICON_CELL = 96;
export const GEO_ICON_ORDER: readonly GeoIcon[] = ['scout', 'harvester', 'interceptor', 'node', 'hangar', 'gate'];
export const GEO_ICON_PX: Readonly<Record<GeoIcon, number>> = {
  scout: 34,
  harvester: 40,
  interceptor: 34,
  node: 48,
  hangar: 42, // п39.5: значок Gemini по діагоналі з тінню — 36 px читався дрібно
  gate: 46,
};

// Розклад суші WORLD_H×WORLD_W (9×16): [y][x] = суша/океан. Константа.
export type GeoLayout = ReadonlyArray<ReadonlyArray<boolean>>;

export const GEO_LAND_ROWS: GeoLayout = GEO_LAYOUT.map((r) => [...r].map((c) => c === 'L' || c === 'B'));

// Чи суша в клітинці (x, y) розкладу — X замикається (куля по X), y — ні.
export function geoIsLand(layout: GeoLayout, x: number, y: number): boolean {
  if (y < 0 || y >= WORLD_H) return false;
  const wx = (((x % WORLD_W) + WORLD_W) % WORLD_W) | 0;
  return layout[y]?.[wx] === true;
}

// Клітинка терену: blocked — завалення (рельєф туману видно і в тумані,
// ADR-0006), visible — у зоні видимості гравця.
export interface TerrainCell {
  x: number;
  y: number;
  blocked: boolean;
  visible: boolean;
  low?: boolean; // п20.2 (ADR-0166): низька перешкода — тимчасовий ящик кодом до тайла п20.5
  water?: boolean; // п23.3 (ADR-0194): вода Порту — кодом до аркуша п23.7
  // п26.5 (ADR-0217): особливість мапи району — бочка (вона ж low), балкон, ліхтар (світло — довкола ліхтаря)
  feature?: 'barrel' | 'balcony' | 'lamp';
}

// Детермінований хеш від координат (П6.13, без RNG — ADR-0003): той самий
// (x, y) завжди дає той самий відтінок — мозаїка терену стабільна між кадрами.
export function cellHash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) | 0;
  h = (h * 1274126177) | 0;
  return (h ^ (h >>> 16)) >>> 0;
}

// Відтінок клітинки терену (чисте перетворення стану → колір, без Canvas):
// два тони (відкритий / завалений) × туман/видимо, варіація — хеш клітинки.
// п31.2 (ADR-0261 п. 2): відтінки — з палітри теми; типово — неон
export function terrainShade(x: number, y: number, blocked: boolean, visible: boolean, pal: CanvasPalette = CANVAS_PALETTES.neon): string {
  const shades = blocked ? (visible ? pal.terrainBlocked : pal.terrainBlockedFog) : visible ? pal.terrainOpen : pal.terrainOpenFog;
  return shades[cellHash(x, y) % shades.length] ?? shades[0];
}

// Ключі видимих клітинок — для м'якого краю туману (сусідство за 4 напрямками).
export function visibleKeys(cells: readonly TerrainCell[]): Set<string> {
  return new Set(cells.filter((c) => c.visible).map((c) => c.x + ',' + c.y));
}

// Чи є у клітинки туману видимий сусід по прямій (4 напрямки, без діагоналей).
export function hasVisibleNeighbor(vis: ReadonlySet<string>, x: number, y: number): boolean {
  return vis.has(x - 1 + ',' + y) || vis.has(x + 1 + ',' + y) || vis.has(x + ',' + (y - 1)) || vis.has(x + ',' + (y + 1));
}

// Т.44, Т.119: крок діагоналей штриха туману, px buffer'а: 8 px, на зменшеній канві (телефон) —
// 5,5 CSS px (px — px buffer'а на CSS px). Т.143: спільний для рендера і гейта e2e штриха.
export const FOG_HATCH_STEP = 8;
export function fogHatchStep(px: number): number {
  return Math.max(FOG_HATCH_STEP, 5.5 * px);
}

// Т.44: межа зору — відрізки на спільній стороні пари «видима клітинка —
// невидима сусідка» (4 напрямки). Координати — у клітинках (вузли сітки);
// край поля межею не є: сусідки поза переліком клітинок немає.
export interface CellEdge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export function fogBorderSegments(cells: readonly TerrainCell[]): CellEdge[] {
  const fog = new Set(cells.filter((c) => !c.visible).map((c) => c.x + ',' + c.y));
  const out: CellEdge[] = [];
  for (const c of cells) {
    if (!c.visible) continue;
    if (fog.has(c.x + 1 + ',' + c.y)) out.push({ x1: c.x + 1, y1: c.y, x2: c.x + 1, y2: c.y + 1 });
    if (fog.has(c.x - 1 + ',' + c.y)) out.push({ x1: c.x, y1: c.y, x2: c.x, y2: c.y + 1 });
    if (fog.has(c.x + ',' + (c.y + 1))) out.push({ x1: c.x, y1: c.y + 1, x2: c.x + 1, y2: c.y + 1 });
    if (fog.has(c.x + ',' + (c.y - 1))) out.push({ x1: c.x, y1: c.y, x2: c.x + 1, y2: c.y });
  }
  return out;
}

// Т.44: контур множини клітинок (зона ходу) — сторони клітинок множини, за якими
// сусідки з множини немає (зокрема край поля і стіни всередині зони). Координати
// в клітинках; (nx, ny) — одиничний зсув усередину клітинки, щоб лінію малювати в її межах.
// e1, e2 — подовження вертикального відрізка вгору і вниз, px (0 або 2): на увігнутому куті зони
// зсунуті лінії двох клітинок не сходяться, і без подовження в куті лишається дірка 2 × 2 px.
export interface ZoneEdge extends CellEdge {
  nx: number;
  ny: number;
  e1: number;
  e2: number;
}
export function zoneOutlineSegments(keys: ReadonlySet<string>): ZoneEdge[] {
  const out: ZoneEdge[] = [];
  for (const k of keys) {
    const i = k.indexOf(',');
    const x = Number(k.slice(0, i));
    const y = Number(k.slice(i + 1));
    const has = (dx: number, dy: number): boolean => keys.has(x + dx + ',' + (y + dy));
    // увігнутий кут: сусідка згори (знизу) і клітинка за нею по діагоналі — обидві в множині
    const ext = (dx: number, dy: number): number => (has(0, dy) && has(dx, dy) ? 2 : 0);
    if (!has(1, 0)) out.push({ x1: x + 1, y1: y, x2: x + 1, y2: y + 1, nx: -1, ny: 0, e1: ext(1, -1), e2: ext(1, 1) });
    if (!has(-1, 0)) out.push({ x1: x, y1: y, x2: x, y2: y + 1, nx: 1, ny: 0, e1: ext(-1, -1), e2: ext(-1, 1) });
    if (!has(0, 1)) out.push({ x1: x, y1: y + 1, x2: x + 1, y2: y + 1, nx: 0, ny: -1, e1: 0, e2: 0 });
    if (!has(0, -1)) out.push({ x1: x, y1: y, x2: x + 1, y2: y, nx: 0, ny: 1, e1: 0, e2: 0 });
  }
  return out;
}

// Т.146 (рішення власника «А. Стик кодом», ADR-0127): сусідні стіни — одна маса з чинного
// тайла стіни (¾ згори: ціановий кант угорі, верхня грань, темна передня грань унизу, рамка
// по краях). Стіна без сусідки-стіни за 4 напрямками — тайл цілком, як раніше (null); інакше —
// чотири чверті: чверть біля сусідки-стіни бере середину тайла замість краю. По горизонталі —
// стовпці tile/4..¾ tile (без бічної рамки); по вертикалі — рядки верхньої грані без канта
// і без передньої грані (WALL_FACE_Y0..Y1 тайла 48 px), розтягнуті на чверть. Діагональ
// не враховується. Координати джерела — px тайла (кол. 0 атласа), dx/dy — зсув чверті
// в частках клітинки.
export const WALL_FACE_Y0 = 8 / 48; // перший рядок, що береться з верхньої грані (6–33): 6–7 — відблиск канта
export const WALL_FACE_Y1 = 24 / 48; // половина тайла (межа верхніх і нижніх чвертей)
export interface WallQuad {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
}
// п43.5 (Т.430, ADR-0282; беклог 230 (в)): строкатий дах «Нетрів» (латки бляхи) чвертями з одного вирізу тайла давав
// сітку того самого візерунка через 24 px. З vary чверть біля сусідки-стіни бере виріз зі зсувом за хешем своєї
// чверті (ADR-0003, без RNG): по горизонталі — WALL_VARY_SX (у межах без бічної рамки), по вертикалі — WALL_VARY_SY
// (у межах верхньої грані без канта, рядки 6–33). Без vary і на краю маси — як Т.146.
export const WALL_VARY_SX = [6, 12, 18] as const; // px тайла 48 (× tile / 48)
export const WALL_VARY_SY = [8, 12, 16] as const;
export function wallQuads(blocked: (x: number, y: number) => boolean, x: number, y: number, tile: number, vary = false): WallQuad[] | null {
  const l = blocked(x - 1, y);
  const r = blocked(x + 1, y);
  const u = blocked(x, y - 1);
  const d = blocked(x, y + 1);
  if (!l && !r && !u && !d) return null;
  const half = tile / 2;
  const out: WallQuad[] = [];
  for (const qy of [0, 1]) {
    for (const qx of [0, 1]) {
      const h = qx === 0 ? l : r;
      const v = qy === 0 ? u : d;
      const hq = vary ? cellHash(2 * x + qx, 2 * y + qy) : 0;
      const sx = h ? (vary ? (WALL_VARY_SX[hq % 3] * tile) / 48 : tile / 4) : qx * half;
      const sy = v ? (vary ? (WALL_VARY_SY[Math.floor(hq / 3) % 3] * tile) / 48 : tile * WALL_FACE_Y0) : qy * half;
      const sh = v ? tile * (WALL_FACE_Y1 - WALL_FACE_Y0) : half;
      out.push({ sx, sy, sw: half, sh, dx: qx / 2, dy: qy / 2 });
    }
  }
  return out;
}

// Т.44: плашка ціни шляху «<число> AP» біля цілі: ширина — ширина тексту + 10 px, висота 21 px
// (× k, Т.119). Координати — px канви, цілі.
export const PATH_LABEL_H = 21;
export const PATH_LABEL_PAD = 10; // сумарний запас ширини навколо тексту, px
export const PATH_LABEL_CHAR_W = 9; // ширина знака bold 15px monospace (0,6 em)
export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
// Т.119 (рішення власника, варіант А): текст плашки — не дрібніший за 12 CSS px. px — px buffer'а
// на CSS px; множник розміру плашки ≥ 1 (1366 × 768 — ≈ 1,17, iPad 1024 × 768 — ≈ 1,38,
// телефон 390 × 844 — ≈ 3,96).
export const PATH_LABEL_MIN_CSS = 12;
export function pathLabelScale(px: number): number {
  return Math.max(1, (px * PATH_LABEL_MIN_CSS) / 15);
}
// Т.119 (рішення власника, варіант А; замість «над ціллю» Т.44, що закривало клітинку над ціллю):
// плашка збоку від клітинки цілі з відступом 2 px × k — праворуч, а якщо шлях приходить у ціль справа
// (fromRight; аудит PR #434: інакше плашка лягала на кінець шляху і клітинку оперативника) — ліворуч;
// якщо обраний бік не вміщується (ближче 2 px до краю канви) — інший. По вертикалі — по центру
// клітинки, притиснута в межі квадратної канви з відступом 2 px. Клітинку над ціллю не закриває.
// п41.5 (ADR-0279, UX 3; 235 (а)): area — видима частина світу (збільшене поле бою); без неї — уся квадратна канва cw × cw.
// Краї й притискання — за area: плашка біля краю збільшеного виду не обрізається.
export interface LabelArea {
  x: number;
  y: number;
  w: number;
  h: number;
}
export function pathLabelBox(
  goal: { x: number; y: number },
  cell: number,
  textW: number,
  cw: number,
  k = 1,
  fromRight = false,
  view: LabelArea = { x: 0, y: 0, w: cw, h: cw }
): LabelBox {
  // ціль за краєм виду (поле відсунуто після прев'ю) — плашка біля цілі в межах канви, а не відірвана біля краю виду
  const inView =
    (goal.x + 1) * cell > view.x && goal.x * cell < view.x + view.w && (goal.y + 1) * cell > view.y && goal.y * cell < view.y + view.h;
  const area = inView ? view : { x: 0, y: 0, w: cw, h: cw };
  const cy = goal.y * cell + cell / 2;
  const w = Math.ceil(textW + PATH_LABEL_PAD * k);
  const h = Math.round(PATH_LABEL_H * k);
  const m = Math.round(2 * k);
  const right = goal.x * cell + cell + m;
  const left = goal.x * cell - m - w;
  const x0 = area.x + 2;
  const x1 = area.x + area.w - 2;
  const x = fromRight ? (left >= x0 ? left : Math.min(right, x1 - w)) : right + w <= x1 ? right : Math.max(x0, left);
  return { x, y: Math.round(Math.min(Math.max(cy - h / 2, area.y + 2), area.y + area.h - h - 2)), w, h };
}

// --- П6.8 (ADR-0029): анімаційний рушій — черга + rAF лише під час активних анімацій ---

// Тривалості фаз (мс): стримана анімація, без поспіху (дизайн-сесія 6b).
export const MOVE_MS_PER_CELL = 90; // хід: 90 мс на клітинку шляху
// Найбільший крок часу анімації за кадр (AnimEngine.maxFrameStep): нижче 20 кадрів/с анімація сповільнюється, а не
// проскакує — хід на клітинку (90 мс) завжди має проміжний кадр
export const ANIM_MAX_FRAME_STEP_MS = 50;
export const TRACER_MS = 150; // трасер кулі від стрільця до цілі
export const IMPACT_MS = 200; // спалах влучання (лише при попаданні)
export const DEATH_MS = 350; // згасання силуета загиблого
export const OW_FLASH_MS = 300; // спалах дозору (озброєння реакційного вогню)
export const RADAR_PULSE_MS = 1200; // П6.9: пульс радара — від бази до краю зони виявлення
// П14.4 (ADR-0072/0064): подієві ефекти 2.0 — тривалості у чинній шкалі
// AnimEngine; вибух довший за спалах влучання (орієнтир 400–450 мс,
// зафіксовано у коміті кроку — затверджує прев'ю), число — як згасання смерті.
export const BOOM_MS = 430; // вибух гранати: спалах-кільце + розліт частинок
export const DNUM_MS = 350; // плаваюче число пошкодження/зцілення над ціллю
// п29.10 (ADR-0244; рішення власника «Ефекти кодом, зброя — Gemini»): ефекти другої половини Фази 29 — кодом
export const SHELL_MS = 380; // снаряд «Грому»: дуга від стрільця до епіцентру (далі — вибух гранати)
// Т.715 (ADR-0351; рішення власника «Замах, політ, вибух»): кидок гранати, шашки чи «Тенет» (ADR-0363) — замах, політ дугою, далі вибух, хмара чи сітка
const THROW_WINDUP_MS = 350; // ADR-0363 (рішення власника «Б»): було 200
const THROW_FLY_MS = 300;
const THROW_SNAP = 0.3; // частка польоту, за яку фігура проходить від замаху до викиду
export const THROW_MS = THROW_WINDUP_MS + THROW_FLY_MS;
export const JET_MS = 560; // струмінь пари «Гейзера»: клуби біжать клітинками струменя і розсіюються
export const SMOKE_MS = 620; // шашка: хмара наростає на своїх клітинках (далі — статична хмара зі стану)
export const JAM_MS = 560; // глушник: хвиля перешкод до радіуса глушника й іскри на заглушених
// п43.4 (ADR-0282; 229 (г)): поява покликаного демона — розрив розкривається, демон проступає знизу вгору
export const APPEAR_MS = 600;
export const APPEAR_SPARKS = 8; // іскор розриву (≤ 12, як частинок вибуху — П14.4)
export const BOOM_PARTICLES = 12; // ≤ 12 одночасних частинок на вибух (П14.4)
export const BOOM_SHAKE_PX = 4; // тряска вибуху — ×2 від пострілу (SHAKE_PX 2)
// П14.5 (ADR-0072/0064): скан-радар і хвіст перехоплення — тривалості у
// чинній шкалі AnimEngine (числа узгоджені власником ДО прев'ю 2026-10-20,
// урок iter-13.5): розгортка 1200 мс як у пульсу П6.9, хвіст коротший за крок.
export const GEO_TRAIL_MS = 600; // хвіст перехоплення: згасання лінії останніх позицій
export const GEO_TRAIL_POINTS = 8; // останніх позицій польоту винищувача (≈4 тіки)
// п59.4 (ADR-0314 п. 6, 13): подієві кадри геосцени — збиття й посадка зонда, виліт загону (не довше 1000 мс, EARS 6)
export const GEO_FX_MS = 700;
export const GEO_SORTIE_MS = 1000;
export const GEO_FX_SPARKS = 8; // іскор збиття і клубів пилу посадки (≤ 12, як частинок вибуху — П14.4)

// Т.144 (ADR-0125, рішення власника «А. Спокійно»): системне «менше руху» —
// подієва анімація без руху: прапорець calm ставить calmAnim; тривалість ≈ ½.
export interface CalmFlag {
  calm?: boolean;
}
// Т.218 (відгук власника 27.11.2026: «вбитий демон … сразу світиться 0, а постріли йдуть далі»):
// зміна HP юніта, яку кадр черги ще має відтворити. Ядро застосовує шкоду миттєво, тож
// смуга й число HP на полі показують `before`, поки кадр з цією зміною не відіграв.
export interface HpFx {
  unitId: string;
  before: number;
  after: number;
}
export interface HpFxFlag {
  hpFx?: HpFx[];
  wardFx?: HpFx[]; // п31.6 (Т.331; 284 (а)): «Оберіг» цілі до і після кадру — бульбашка лусне разом із влучанням
}
export const CALM_DUR_K = 0.5;

// п23.6 (ADR-0197; рішення власника «Кандидати ADR-0192»): фігури місій інциденту, які шар відображення
// малює кодом замість кадру атласа — цивільний «Порятунку» (силует без зброї) і якір Розриву (вир).
// п29.4 (ADR-0238): генератор «Оборони» — корпус кодом; техномант «Ескорту» — силует цивільного.
// п29.6 (ADR-0240): вузол щита Вартового і техномант «Ескорту» — свої фігури з аркуша місій (без аркуша — кодом,
// як якір і цивільний).
export type UnitFigure = 'civilian' | 'anchor' | 'generator' | 'node' | 'technomancer';
export function unitFigure(u: Pick<Unit, 'civilian' | 'anchor' | 'objective' | 'node' | 'id'>): UnitFigure | undefined {
  if (u.objective === true) return 'generator';
  if (u.node === true) return 'node';
  if (u.civilian === true) return u.id === TECH_ID ? 'technomancer' : 'civilian';
  return u.anchor === true ? 'anchor' : undefined;
}

// Один елемент черги анімацій. start — мітка часу початку відтворення
// (призначає рушій на першому кадрі; null — ще не починалось).
export interface MoveAnim extends CalmFlag {
  kind: 'move';
  unitId: string;
  side: Side;
  enemyKind?: EnemyKind; // п17.2: тип ворога — кільце й літера їдуть разом із ним (без поля — демон)
  figure?: UnitFigure; // п23.6 (ADR-0197): цивільний «Порятунку» — силует кодом і в русі
  robot?: true; // ADR-0381 п. 35: «Борсук» їде своєю фігурою, а не кадром бійця
  rune?: boolean; // п51.3 (ADR-0291): кур'єр «Кур'єра Розриву» — руна над головою і в русі
  shard?: boolean; // п63.3 (Т.616): носій «Уламка Розриву» — кристал над головою і в русі
  cloak?: true; // п75.4: боєць у «Плащі тіні» — напівпрозорий і в русі (ставить кадр поля)
  ward?: number; // п73.3 (ADR-0340 п. 12): «Оберіг» бійця — бульбашка їде разом із ним (число ставить кадр поля)
  path: Vec2[]; // [from, to1, ...] — клітинкові координати
  hp: number; // знімок стану на момент постановки в чергу
  hpMax: number; // П14.4: показник життя — частка hp/maxHp у смузі HP
  overwatch: boolean;
  selected: boolean;
  // п31.6 (Т.331; 284 (а)): хід привида, ще невидимого в мить ходу (розкрився пізніше в тій самій пачці), — кадри
  // лише там, де його видно (впритул до бійця, `veiledSeen`), а не весь шлях за станом після пачки
  veiled?: true;
  still?: true; // п58.4 (ADR-0307 п. 5): тумблер «Анімація» вимкнено — без погойдування
  dur: number;
  start: number | null;
}
export interface TracerAnim extends CalmFlag, HpFxFlag {
  kind: 'tracer';
  side: Side; // сторона стрільця — колір трасера
  from: Vec2;
  to: Vec2;
  hit: boolean;
  dur: number; // TRACER_MS (+ IMPACT_MS при влучанні)
  start: number | null;
  fog?: true; // п17.3: стрілець у тумані — from = перша видима клітинка лінії, пози «вогонь» і спалаху дула немає
  enemyKind?: EnemyKind; // п17.5: тип стрільця-ворога — ряд атласа і якір дула (без поля — демон)
  melee?: true; // п17.5 (рішення власника «А. Удар без трасера»): удар гончака — риски кігтів на цілі, без кулі
  shooterId?: string; // #1220: хто стріляв — `from` може бути вже чужою клітинкою (стрілець пішов у тій самій пачці)
  targetId?: string; // п43.4 (ADR-0282): ціль пострілу — підсвічування її силуета у фазі влучання
  still?: true; // п43.4: тумблер «Анімація» вимкнено — без підсвічування силуета (трасер і кільце — як були)
}
// п43.4 (ADR-0282; 229 (г)): поява покликаного ворога (підкріплення, якір, матка) — розрив-еліпс під ногами
// розкривається з іскрами, фігура проступає знизу вгору. Поки кадр у черзі, статичний прохід юніта не малює
// (`pendingAppear`). За «менше руху» чи вимкненого тумблера «Анімація» — фігура лише проявляється, без розриву.
export interface AppearAnim extends CalmFlag {
  kind: 'appear';
  unitId: string;
  side: Side;
  at: Vec2;
  hp: number;
  hpMax: number;
  enemyKind?: EnemyKind;
  figure?: UnitFigure;
  brood?: BroodId; // аудит PR #810: аура виводку і вінець чемпіона — уже в кадрі появи, без стрибка після нього
  champion?: true;
  // п63.3 (Т.616, аудит PR #1067): стрибок Мерехтуна — до свого кадру юніт стоїть на клітинці, звідки стрибнув
  from?: Vec2;
  dur: number;
  start: number | null;
}
export function makeAppearAnim(u: Unit, at: Vec2, hp: number): AppearAnim {
  const a: AppearAnim = { kind: 'appear', unitId: u.id, side: u.side, at: { ...at }, hp, hpMax: u.maxHp, dur: APPEAR_MS, start: null };
  if (u.kind !== undefined) a.enemyKind = u.kind;
  if (u.brood !== undefined) a.brood = u.brood;
  if (u.champion === true) a.champion = true;
  const fig = unitFigure(u);
  if (fig !== undefined) a.figure = fig;
  return a;
}
// п43.4: прогрес розкриття розриву (перша половина кадру) і частка фігури, що вже проступила (з ¼ до кінця)
export function appearRift(t: number): number {
  return Math.min(1, Math.max(0, t / 0.5));
}
export function appearReveal(t: number): number {
  return Math.min(1, Math.max(0, (t - 0.25) / 0.75));
}
// п43.4: іскра розриву i з APPEAR_SPARKS — кут рівномірно по колу зі зсувом за клітинкою (без RNG, ADR-0003);
// злітає вгору і в боки до ≈ ½ клітинки, у клітинках
export function appearSparkOffset(at: Vec2, i: number, t: number): { dx: number; dy: number } {
  if (t <= 0) return { dx: 0, dy: 0 };
  const ang = (i / APPEAR_SPARKS) * Math.PI * 2 + (cellHash(at.x, at.y) % 50) / 100;
  const reach = 0.45 * (1 - (1 - t) * (1 - t));
  // + 0 нормалізує -0 (той самий прийом, що boomParticleOffset)
  return { dx: Math.cos(ang) * reach + 0, dy: Math.sin(ang) * reach * 0.35 - 0.4 * t + 0 };
}
// п43.4: тумблер «Анімація» вимкнено (а системного «менше руху» немає) — нові ефекти без руху: поява — спокійна,
// трасер — без підсвічування силуета, «промах» — без підйому; решта кадрів як була (тумблер досі гасив лише ambient, ADR-0073)
export function quietFx(a: Anim): Anim {
  if (a.kind === 'appear') return calmAnim(a);
  if (a.kind === 'tracer') return { ...a, still: true };
  if (a.kind === 'move' || a.kind === 'death' || a.kind === 'throw') return { ...a, still: true }; // п58.4 (ADR-0307): без погойдування й падіння
  if (a.kind === 'dnum' && a.miss === true) return calmAnim(a); // аудит PR #810: «промах» — на місці
  if (a.kind === 'gtrail' && a.fly !== undefined) return { ...a, still: true }; // п59.4: без польоту — значок у кінці
  if (a.kind === 'web' || a.kind === 'skylark' || a.kind === 'trap' || a.kind === 'sight') return calmAnim(a); // п70.3: тенета — без нитки й росту; «Жайвір» і «Кріт» — без дороги
  if (a.kind === 'gfx') return calmAnim(a); // п59.4: спалах і кільця на місці, без розльоту
  return a;
}
export interface DeathAnim extends CalmFlag {
  kind: 'death';
  unitId: string; // фікс фідбеку валідації: юніт очікує відтворення — статичний прохід тримає його на полі
  side: Side;
  at: Vec2;
  hpMax: number; // П14.4: показник життя загиблого — порожня смуга (hp 0)
  enemyKind?: EnemyKind; // п17.5: тип загиблого ворога — ряд атласа (без поля — демон)
  turret?: boolean; // п18.5 (ADR-0157, аудит PR #516): загибла турель — силует кодом, не кадр оперативника
  robot?: true; // ADR-0381 п. 35: знищений «Борсук» — свій силует
  figure?: UnitFigure; // п23.6 (ADR-0197): загиблий цивільний чи знищений якір — свій силует
  still?: true; // п58.4 (ADR-0307 п. 4): тумблер «Анімація» вимкнено — без падіння, лише розсипається
  dur: number;
  start: number | null;
}
export interface OwFlashAnim extends CalmFlag {
  kind: 'owflash';
  side: Side;
  at: Vec2;
  dur: number;
  start: number | null;
}
// П6.9 (ADR-0029): пульс радара геосцени — кільце, що розходиться від бази
// до краю зони виявлення і гасне. Суто візуальний: не читає ні НЛО, ні geo.rng;
// невиявлені НЛО не показуються і не анімуються (туман — ADR-0006/0029).
export interface GeoPulseAnim extends CalmFlag {
  kind: 'gpulse';
  cx: number; // центр бази в пікселях buffer'а
  cy: number;
  maxR: number; // радіус зони виявлення в пікселях
  dur: number;
  start: number | null;
}
// #816: події бою, чиї звуки грають на старті кадру (AnimEngine → onStart). Лише відображення: лог не змінюється
export interface SfxFlag {
  sfx?: GameEvent[];
  uncloak?: string; // п75.4 (аудит PR #1237): боєць, з якого цей кадр знімає «Плащ тіні» (постріл, кидок)
}
// #816: ці події ядро пише раніше за постріл чи вибух, що їх спричинив (і `soundOrder` ставить їх після причини) —
// без свого кадру звучать з наступним
export const SFX_BEFORE_CAUSE: ReadonlySet<GameEvent['type']> = new Set<GameEvent['type']>(['death', 'shield', 'ward_hit', 'boss_shield']);
// п59.4 (ADR-0314 п. 6): збиття зонда — спалах і іскри; посадка — кільця, що розходяться, і пил понад землею
export interface GeoFxAnim extends CalmFlag {
  kind: 'gfx';
  fx: 'downed' | 'landed';
  at: Vec2;
  dur: number;
  start: number | null;
}
// п59.4 (ADR-0314 п. 5, 20): виліт загону — значок перехоплювача летить від вузла «Рубіж» до місця посадки
export interface GeoSortieAnim extends CalmFlag {
  kind: 'gsortie';
  from: Vec2;
  to: Vec2;
  dur: number;
  start: number | null;
}
export type Anim = (
  | GeoFxAnim
  | GeoSortieAnim
  | MoveAnim
  | TracerAnim
  | DeathAnim
  | OwFlashAnim
  | GeoPulseAnim
  | BoomAnim
  | DNumAnim
  | GeoScanAnim
  | GeoTrailAnim
  | RoleAnim
  | ShellAnim
  | ThrowAnim // Т.715 (ADR-0351)
  | JetAnim
  | SmokeAnim
  | JamAnim
  | VoiceAnim // п30.9 (ADR-0254)
  | WardAnim // п31.6 (Т.331)
  | AppearAnim // п43.4 (ADR-0282)
  | WebAnim // п70.3 (Т.668, ADR-0333)
  | RelayAnim
  | RiftKnownAnim // ADR-0371
  | SkylarkAnim // ADR-0366
  | SightAnim // ADR-0379 п. 20
  | TrapAnim // ADR-0368
) &
  SfxFlag;

// п31.6 (Т.331, ADR-0261 п. 6; 284 (а)): «Оберіг» заклинача — бульбашка виростає на цілі в черзі анімацій (після ходу
// заклинача), а не з'являється з поточного стану на початку пачки. Несе `wardFx` (0 → WARD_AMOUNT), як влучання — HpFx.
export interface WardAnim extends CalmFlag {
  kind: 'ward';
  side: Side; // п73.3 (ADR-0340 п. 12): сторона цілі — своєму бульбашка кольором своїх, ворогові — кольором Заклинача
  at: Vec2;
  wardFx: HpFx[];
  dur: number;
  start: number | null;
}
export const WARD_MS = 400;
export function makeWardAnim(side: Side, at: Vec2, unitId: string, amount: number): WardAnim {
  return { kind: 'ward', side, at: { ...at }, wardFx: [{ unitId, before: 0, after: amount }], dur: WARD_MS, start: null };
}

// п31.6: «Оберіг», який показати на полі, поки черга не відіграла кадр зі зміною (патерн pendingHp, Т.218)
export function pendingWard(queue: readonly Anim[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const a of queue) {
    const fx = a.kind === 'ward' ? a.wardFx : carriesHp(a) ? a.wardFx : undefined;
    if (fx === undefined) continue;
    for (const f of fx) if (!out.has(f.unitId)) out.set(f.unitId, f.before);
  }
  return out;
}

// п75.4 (аудит PR #1237): бійці, чий «Плащ тіні» зніме кадр, що ще не почався, — до нього вони в плащі
export function pendingCloak(queue: readonly Anim[]): Set<string> {
  return new Set(queue.flatMap((a) => (a.start === null && a.uncloak !== undefined ? [a.uncloak] : [])));
}

// п31.6 (284 (а)): невидимого привида видно лише впритул до живого юніта гравця з оглядом (правило hiddenFrom, ADR-0359).
// Живі — за станом після пачки: боєць, загиблий у ній, уже не «відкриває» привида (аудит PR #677: це ховає зайве, не видає)
export function veiledSeen(at: Vec2, units: readonly Unit[]): boolean {
  return exposedAt(units, at, 'player');
}

// п31.6 (284 (а)): id привидів, ще не розкритих (знімок після пачки — `veiled` наступної пачки)
export function veiledSnapshot(units: readonly Unit[]): Set<string> {
  return new Set(units.filter((u) => u.alive && u.kind === 'shadow' && !u.revealed).map((u) => u.id));
}

// п29.10 (ADR-0244; ADR-0242, ADR-0243): снаряд «Грому» — дуга від стрільця до епіцентру перед вибухом; струмінь
// «Гейзера» — клуби пари клітинками струменя (зміна HP — на цьому кадрі, Т.218); шашка — хмара наростає на своїх
// клітинках; глушник — хвиля перешкод до радіуса і іскри на заглушених (лише видимих). «Менше руху» — без руху.
export interface ShellAnim extends CalmFlag {
  kind: 'shell';
  from: Vec2;
  to: Vec2;
  dur: number;
  start: number | null;
}
// Т.715 (ADR-0351): боєць кидає гранату, «Димову шашку» чи «Тенета» (ADR-0363); unitId — кого малювати кадром кидка (кидач міг і загинути)
export interface ThrowAnim extends CalmFlag {
  kind: 'throw';
  unitId: string;
  from: Vec2;
  to: Vec2;
  still?: true; // ADR-0363: «Анімація» вимкнена — фігура не хитається
  dur: number;
  start: number | null;
}
export interface JetAnim extends CalmFlag, HpFxFlag {
  kind: 'jet';
  from: Vec2;
  cells: Vec2[];
  dur: number;
  start: number | null;
}
export interface SmokeAnim extends CalmFlag {
  kind: 'smoke';
  cells: Vec2[];
  dur: number;
  start: number | null;
}
export interface JamAnim extends CalmFlag {
  kind: 'jam';
  at: Vec2;
  radius: number;
  targets: Vec2[];
  dur: number;
  start: number | null;
}
// п30.9 (ADR-0254; рішення власника «Маска на тілі з диму»): «Хвиля Голосу» — пурпурове кільце від Аватара до
// найдальшого ураженого (радіус — у клітинках, евклідів), спалах на кожному ураженому; несе зміну HP (як вибух).
export interface VoiceAnim extends CalmFlag, HpFxFlag {
  kind: 'voice';
  at: Vec2;
  radius: number;
  targets: Vec2[];
  fog?: true; // аудит PR #630: Аватар у тумані — кадр без кільця й центру, лише спалахи на уражених
  dur: number;
  start: number | null;
}
export const VOICE_MS = 650;
export function makeVoiceAnim(at: Vec2, targets: readonly Vec2[]): VoiceAnim {
  const radius = Math.max(1, ...targets.map((p) => Math.hypot(p.x - at.x, p.y - at.y)));
  return { kind: 'voice', at: { ...at }, radius, targets: targets.map((c) => ({ ...c })), dur: VOICE_MS, start: null };
}
export function makeShellAnim(from: Vec2, to: Vec2): ShellAnim {
  return { kind: 'shell', from: { ...from }, to: { ...to }, dur: SHELL_MS, start: null };
}
export function makeThrowAnim(unitId: string, from: Vec2, to: Vec2): ThrowAnim {
  return { kind: 'throw', unitId, from: { ...from }, to: { ...to }, dur: THROW_MS, start: null };
}
// Т.715: частка польоту 0..1 за прогресом кадру кидка; undefined — ще замах, граната в руці
export function throwFlight(t: number): number | undefined {
  const windup = THROW_WINDUP_MS / THROW_MS;
  return t < windup ? undefined : (t - windup) / (1 - windup);
}
// ADR-0363: рух фігури в кидку, частка від −1 (замах до кінця, відхилився назад) до 1 (викид руки); на кінець польоту — 0.
// «Менше руху» і вимкнена «Анімація» — фігура на місці
export function throwSway(a: Pick<ThrowAnim, 'calm' | 'still'>, t: number): number {
  if (a.calm === true || a.still === true) return 0;
  const fly = throwFlight(t);
  if (fly === undefined) return -Math.sin((t / (THROW_WINDUP_MS / THROW_MS)) * (Math.PI / 2));
  return fly < THROW_SNAP ? (2 * fly) / THROW_SNAP - 1 : Math.max(0, 1 - (fly - THROW_SNAP) / (1 - THROW_SNAP));
}
export function makeJetAnim(from: Vec2, cells: readonly Vec2[]): JetAnim {
  return { kind: 'jet', from: { ...from }, cells: cells.map((c) => ({ ...c })), dur: JET_MS, start: null };
}
export function makeSmokeAnim(cells: readonly Vec2[]): SmokeAnim {
  return { kind: 'smoke', cells: cells.map((c) => ({ ...c })), dur: SMOKE_MS, start: null };
}
export function makeJamAnim(at: Vec2, radius: number, targets: readonly Vec2[]): JamAnim {
  return { kind: 'jam', at: { ...at }, radius, targets: targets.map((c) => ({ ...c })), dur: JAM_MS, start: null };
}
// п70.3 (Т.668, ADR-0333 п. 9–10): тенета Ткача — нитка від нього (лише видимого) і сітка, що розростається клітинками
// (cast); спалах на тому, хто почав хід у тенетах (caught); сітка тане (end). Клітинки — з події, не з центру.
export interface WebAnim extends CalmFlag {
  kind: 'web';
  phase: 'cast' | 'caught' | 'end';
  by?: string; // cast: чиї тенета — статичну сітку поле показує після кадру (shownWebs)
  own?: true; // п75.4: тенета бійця — свій вигляд (drawOwnWeb)
  from?: Vec2;
  cells: Vec2[];
  dur: number;
  start: number | null;
}
export const WEB_MS = 520;
export function makeWebAnim(phase: WebAnim['phase'], cells: readonly Vec2[], cast: { by?: string; from?: Vec2; own?: true } = {}): WebAnim {
  return {
    kind: 'web',
    phase,
    ...(cast.by !== undefined ? { by: cast.by } : {}),
    ...(cast.from !== undefined ? { from: { ...cast.from } } : {}),
    ...(cast.own === true ? { own: true } : {}),
    cells: cells.map((c) => ({ ...c })),
    dur: WEB_MS,
    start: null,
  };
}
// Сітки, які поле малює статично (патерн pendingDeathStarts): тенета ядра, крім тих, чий кадр кидка ще в черзі, і ті, що
// вже скінчились у ядрі, а кадр зникнення ще чекає (активний, перший у черзі, малює їх сам) — інакше сітка блимала б
// п75.4: own — сітки бійців («Тенета» зі здобичі), без нього — Ткача: вигляд різний
export function shownWebs(
  webs: readonly { by: string; side?: 'player'; cells: readonly Vec2[] }[],
  queue: readonly Anim[],
  own = false
): (readonly Vec2[])[] {
  const casting = new Set(queue.flatMap((a) => (a.kind === 'web' && a.phase === 'cast' ? [a.by] : [])));
  const ending = queue.flatMap((a, i) => (i > 0 && a.kind === 'web' && a.phase === 'end' && (a.own === true) === own ? [a.cells] : []));
  return [...webs.filter((w) => (w.side === 'player') === own && !casting.has(w.by)).map((w) => w.cells), ...ending];
}

// ADR-0366 п. 18: «Жайвір» підлітає від бійця (launch) або гасне над клітинкою; ADR-0379 п. 20: shot — збитий, падає (from — звідки промінь:
// край туману, коли Ока не видно)
export interface SkylarkAnim extends CalmFlag {
  kind: 'skylark';
  launch?: { by: string; from: Vec2 };
  shot?: { from: Vec2 };
  at: Vec2;
  dur: number;
  start: number | null;
}
export const SKYLARK_MS = 600;
export function makeSkylarkAnim(at: Vec2, launch?: SkylarkAnim['launch'], shot?: SkylarkAnim['shot']): SkylarkAnim {
  return { kind: 'skylark', at: { ...at }, ...(launch ? { launch } : {}), ...(shot ? { shot } : {}), dur: SKYLARK_MS, start: null };
}
// Апарати, які поле малює статично (патерн shownWebs): без тих, чий кадр запуску ще в черзі, і з тими, чий кадр зникнення
// ще чекає: до нього грає хід ворогів, у який апарат ще світив (EARS 6), — останній. held — ходи до цього ходу ворогів:
// ядро їх уже зменшило. Боєць запускає одного за бій, тож апарат впізнаємо за ним. was — намальовані досі: збитий
// (ADR-0379) чекає свого кадру з числом, яке мав
type Hover = { pos: Vec2; left: number };
const over = (list: readonly Hover[], at: Vec2): Hover | undefined => list.find((s) => s.pos.x === at.x && s.pos.y === at.y);
// Апарати чи знаки, чий кадр зникнення ще чекає; чий кадр появи стоїть у черзі раніше — ще не з'явились (хід скінчено під час запуску)
function waitingEnds(queue: readonly Anim[], kind: 'skylark' | 'sight', was: readonly Hover[]): Hover[] {
  const coming: Hover[] = [];
  return queue.flatMap((a) => {
    if ((a.kind !== 'skylark' && a.kind !== 'sight') || a.kind !== kind) return [];
    if (a.kind === 'skylark' ? a.launch !== undefined : a.by !== undefined) coming.push({ pos: a.at, left: 0 });
    else if (a.start === null && (over(was, a.at) || !over(coming, a.at))) {
      const left = a.kind === 'skylark' && !a.shot ? 1 : (over(was, a.at)?.left ?? (a.shot ? SKYLARK_TURNS : 1));
      return [{ pos: a.at, left }];
    }
    return [];
  });
}
export function shownSkylarks(
  all: readonly { by: string; pos: Vec2; left: number }[],
  queue: readonly Anim[],
  held?: ReadonlyMap<string, number>,
  was: readonly Hover[] = []
): Hover[] {
  const coming = new Set(queue.flatMap((a) => (a.kind === 'skylark' && a.launch ? [a.launch.by] : [])));
  const up = all.filter((s) => !coming.has(s.by)).map((s) => ({ pos: s.pos, left: held?.get(s.by) ?? s.left }));
  return [...up, ...waitingEnds(queue, 'skylark', was)];
}
export const endingSkylarks = (queue: readonly Anim[]): Vec2[] =>
  queue.flatMap((a) => (a.start === null && a.kind === 'skylark' && !a.launch ? [a.at] : []));
// ADR-0366 EARS 6: клітинки «Жайворів», що скінчились у подіях log: до своєї події кожен ще світив
export const endedSkylarks = (log: readonly GameEvent[]): Vec2[] => log.flatMap((e) => (e.type === 'skylark_end' ? [e.pos] : []));

// ADR-0379 п. 13, 20: Погляд Розриву розкривається над клітинкою (by — заклинач; звідки знак — не видно) або зникає: за
// відліком чи (shot) від пострілу бійця
export interface SightAnim extends CalmFlag {
  kind: 'sight';
  by?: string;
  shot?: true;
  at: Vec2;
  dur: number;
  start: number | null;
}
export const SIGHT_MS = 500;
export function makeSightAnim(at: Vec2, how: Pick<SightAnim, 'by' | 'shot'> = {}): SightAnim {
  return { kind: 'sight', at: { ...at }, ...how, dur: SIGHT_MS, start: null };
}
// Знаки, які поле малює статично: без тих, чий кадр появи ще чекає (заклинач відкриває один за бій), і з тими, чий кадр
// зникнення ще не почався, — з числом, яке було. Відлік меншає на початку ходу демонів, тож число нове від його перших кадрів
export function shownSights(all: readonly (Hover & { by: string })[], queue: readonly Anim[], was: readonly Hover[] = []): Hover[] {
  const coming = new Set(queue.flatMap((a) => (a.kind === 'sight' && a.by !== undefined ? [a.by] : [])));
  return [...all.filter((s) => !coming.has(s.by)).map(({ pos, left }) => ({ pos, left })), ...waitingEnds(queue, 'sight', was)];
}

// ADR-0368 п. 41: «Кріт» їде від бійця на клітинку (from) чи зникає під чужим вибухом; помічена «Пастка Розриву» проступає
// чи гасне, коли її знято. Спрацювання — кадр вибуху (BoomAnim.trap)
export interface TrapAnim extends CalmFlag {
  kind: 'trap';
  trap: Trap['kind'];
  at: Vec2;
  from?: Vec2;
  gone?: true; // зникає; без поля — з'являється
  dur: number;
  start: number | null;
}
export const MOLE_MS = 700;
export const TRAP_MS = 350;
export function makeTrapAnim(trap: Trap['kind'], at: Vec2, how: Pick<TrapAnim, 'from' | 'gone'> = {}): TrapAnim {
  return { kind: 'trap', trap, at: { ...at }, ...how, dur: how.from === undefined ? TRAP_MS : MOLE_MS, start: null };
}
// Міни загону й помічені пастки, які поле малює статично (патерн shownWebs): без тих, чий кадр появи ще в черзі, і з тими,
// що в стані вже спрацювали чи зникли, а їхній кадр ще чекає. was — намальовані досі: непоміченої пастки вибух, що чекає,
// не видає (EARS 11)
type TrapSpot = Pick<Trap, 'kind' | 'pos'>;
export function shownTraps(all: readonly Trap[], queue: readonly Anim[], was: readonly TrapSpot[] = []): TrapSpot[] {
  const same = (t: TrapSpot, kind: Trap['kind'] | undefined, at: Vec2): boolean => t.kind === kind && t.pos.x === at.x && t.pos.y === at.y;
  const coming = (t: TrapSpot): boolean => queue.some((a) => a.kind === 'trap' && a.gone !== true && same(t, a.trap, a.at));
  const going = (t: TrapSpot): boolean =>
    queue.some((a, i) => i > 0 && (a.kind === 'boom' || (a.kind === 'trap' && a.gone === true)) && same(t, a.trap, a.at));
  const up = all.filter((t) => (t.side === 'player' || t.seen === true) && !coming(t));
  return [...up, ...was.filter((t) => !all.some((x) => same(x, t.kind, t.pos)) && going(t))];
}

// Т.715 (ADR-0351): хмари шашок, які поле малює статично, — крім тих, чий кадр появи ще чекає (граната летить)
export function shownSmoke<T extends { cells: readonly Vec2[] }>(clouds: readonly T[], queue: readonly Anim[]): T[] {
  const key = (cells: readonly Vec2[]): string => cells.map((c) => c.x + ',' + c.y).join(' ');
  const coming = queue.flatMap((a, i) => (i > 0 && a.kind === 'smoke' ? [key(a.cells)] : []));
  // з кінця: на тих самих клітинках могла вже стояти стара хмара — чекає лише нова (аудит PR #1224)
  return clouds.reduceRight<T[]>((out, c) => {
    const i = coming.indexOf(key(c.cells));
    if (i < 0) return [c, ...out];
    coming.splice(i, 1);
    return out;
  }, []);
}

// Т.715 (аудит PR #1224): бочки, яких у стані вже немає, а вибух ще чекає в черзі, — поле малює їх до свого спалаху
export function waitingBarrels(queue: readonly Anim[]): Set<string> {
  return new Set(queue.flatMap((a, i) => (i > 0 && a.kind === 'boom' && a.barrel === true ? [a.at.x + ',' + a.at.y] : [])));
}

// п70.3 (ADR-0333 п. 14): зона «Ретранслятора» спалахує — рахунок зв'язку зріс чи (lost) зірвано
export interface RelayAnim extends CalmFlag {
  kind: 'relay';
  cells: Vec2[];
  lost: boolean;
  dur: number;
  start: number | null;
}
export const RELAY_MS = 600;
export function makeRelayAnim(cells: readonly Vec2[], lost: boolean): RelayAnim {
  return { kind: 'relay', cells: cells.map((c) => ({ ...c })), lost, dur: RELAY_MS, start: null };
}

// ADR-0371 п. 19: загін розрізнив пару ⚑ — хибний гасне, справжній лишається без «?»
export interface RiftKnownAnim extends CalmFlag {
  kind: 'rift';
  fake: Vec2;
  dur: number;
  start: number | null;
}
export const RIFT_KNOWN_MS = 500;
export function makeRiftKnownAnim(fake: Vec2): RiftKnownAnim {
  return { kind: 'rift', fake: { ...fake }, dur: RIFT_KNOWN_MS, start: null };
}
// ⚑, які поле малює статично (патерн shownTraps): доки кадр розкриття чекає в черзі, — ті, що були досі (was)
export interface RiftFlag {
  pos: Vec2;
  doubt: boolean; // зі знаком «?»
}
export function shownRifts(now: readonly RiftFlag[], queue: readonly Anim[], was: readonly RiftFlag[] = []): readonly RiftFlag[] {
  return queue.some((a) => a.kind === 'rift' && a.start === null) ? was : now;
}
// Крок відкрив ⚑ посеред шляху: подія — після останнього кроку, щоб хід бійця лишився одним кадром
function riftsAfterMove(events: readonly GameEvent[]): readonly GameEvent[] {
  if (!events.some((e) => e.type === 'rift_known')) return events;
  const out: GameEvent[] = [];
  let held: GameEvent[] = [];
  for (const e of events) {
    const last = out.at(-1);
    if (e.type === 'rift_known' && last?.type === 'move') {
      held.push(e);
      continue;
    }
    if (held.length > 0 && !(e.type === 'move' && last?.type === 'move' && last.unitId === e.unitId)) {
      out.push(...held);
      held = [];
    }
    out.push(e);
  }
  return [...out, ...held];
}

// Кадри, що несуть зміну HP (Т.218): трасер, вибух, число, струмінь (п29.10) і хвиля Голосу (п30.9)
export function carriesHp(a: Anim): a is TracerAnim | BoomAnim | DNumAnim | JetAnim | VoiceAnim {
  return a.kind === 'tracer' || a.kind === 'boom' || a.kind === 'dnum' || a.kind === 'jet' || a.kind === 'voice';
}

// п27.6 (ADR-0220 п. 15, ADR-0225; 168 (а)): дія ролі на полі — «Польова допомога» (хрест і кільця на цілі),
// «Ривок» (риски швидкості довкола бійця), «Точний постріл» (приціл, що стискається на цілі перед пострілом).
// За «менше руху» — нерухомий знак, що згасає (ADR-0125).
export type RoleAct = 'aid' | 'dash' | 'precise';
export interface RoleAnim extends CalmFlag {
  kind: 'role';
  act: RoleAct;
  at: Vec2;
  dur: number;
  start: number | null;
}
export const ROLE_MS = 450;
export function makeRoleAnim(act: RoleAct, at: Vec2): RoleAnim {
  return { kind: 'role', act, at: { ...at }, dur: ROLE_MS, start: null };
}

// П14.4 (ADR-0072/0064): подієві ефекти 2.0 — вибух гранати і плаваючі
// числа. Ефекти — суто відображення над фактичним станом (патерн П6.8):
// дії ядра вже застосовані, анімація лише відтворює результат. Boom —
// спалах-кільце і розліт частинок з епіцентру (зона «епіцентр + хрест»
// малює шар відображення — дзеркало прев'ю гранати у battle.ts); DNum —
// число над ціллю: підйом і згасання за прогресом кадру (пошкодження —
// бурштин, зцілення — зелений, ADR-0064).
export interface BoomAnim extends CalmFlag, HpFxFlag {
  kind: 'boom';
  at: Vec2; // епіцентр вибуху
  barrel?: true; // вибухає бочка: доки кадр чекає, поле її малює (waitingBarrels)
  trap?: Trap['kind']; // ADR-0368: спрацювала міна чи пастка — так само (shownTraps)
  dur: number;
  start: number | null;
}
export interface DNumAnim extends CalmFlag, HpFxFlag {
  kind: 'dnum';
  at: Vec2; // клітинка цілі
  amount: number; // N пошкодження або зцілення; п22.7: пошкодження 0 — напис «щит» (поглинув «Щит»)
  heal: boolean; // true — «+N» зцілення, false — «-N» пошкодження
  ward?: true; // п29.10 (280 (а), 277 (б)): шкоду 0 поглинув «Оберіг» заклинача — напис «оберіг», а не «щит»
  miss?: true; // п43.4 (ADR-0282): промах — слово «промах» біля цілі (amount 0)
  dur: number;
  start: number | null;
}
// П14.5 (ADR-0072/0064): скан-радар геосцени 2.0 — розвиток пульсу П6.9:
// у зоні виявлення (RADAR_RANGE 4, Чебишев із замиканням по X від бази)
// обертається сектор-розгортка і розходяться кільця, що гаснуть. Подієво
// (пульс у черзі на тік часу, coalesce за busy — патерн П6.9), без вічного
// циклу (ADR-0029); невиявлені НЛО не підсвічуються (туман — ADR-0006/0032).
export interface GeoScanAnim extends CalmFlag {
  kind: 'gscan';
  cx: number; // центр бази в пікселях buffer'а
  cy: number;
  maxR: number; // радіус зони виявлення в пікселях
  dur: number;
  start: number | null;
}
// П14.5: хвіст траєкторії перехоплення — лінія останніх позицій польоту
// винищувача (джерело — події intercept_move у журналі, лог лише читається),
// що згасає за прогресом; малюється лише в кадрах анімаційного шару
// (idle → 0, ADR-0029). points — клітинкові координати, старша → новіша.
export interface GeoTrailAnim extends CalmFlag {
  kind: 'gtrail';
  points: Vec2[];
  // п59.4 (ADR-0314 п. 6): плавний політ — значок перехоплювача `fighter` летить точками від індексу `flyFrom` до
  // останньої (статичний прохід цю машину на кадрі не малює); без поля — лише хвіст, як до п59.4
  fly?: { fighter: number; from: number };
  still?: true; // тумблер «Анімація» вимкнено (quietFx) — значок одразу в кінці, хвіст лише згасає
  dur: number;
  start: number | null;
}

// Знімки стану беруться ПІСЛЯ застосування дії ядром (позиція/HP уже фінальні,
// лог — джерело істини про те, що відбулося).
export function makeMoveAnim(u: Unit, path: Vec2[], selected: boolean): MoveAnim {
  const anim: MoveAnim = {
    kind: 'move',
    unitId: u.id,
    side: u.side,
    path,
    hp: u.hp,
    hpMax: u.maxHp, // П14.4: смуга HP під час руху
    overwatch: u.overwatch,
    selected,
    dur: Math.max(1, path.length - 1) * MOVE_MS_PER_CELL,
    start: null,
  };
  if (u.kind !== undefined) anim.enemyKind = u.kind; // п17.2: демон — без поля, як раніше
  const fig = unitFigure(u);
  if (fig !== undefined) anim.figure = fig; // п23.6: поле лише для фігур місій (UnitFigure)
  if (u.robot) anim.robot = true;
  if (u.courier === true) anim.rune = true; // п51.3 (аудит PR #887): руна кур'єра — і на кадрах руху
  return anim;
}
export function makeTracerAnim(side: Side, from: Vec2, to: Vec2, hit: boolean, shooterId?: string): TracerAnim {
  const a: TracerAnim = { kind: 'tracer', side, from, to, hit, dur: TRACER_MS + (hit ? IMPACT_MS : 0), start: null };
  if (shooterId !== undefined) a.shooterId = shooterId;
  return a;
}
export function makeDeathAnim(u: Unit): DeathAnim {
  const a: DeathAnim = { kind: 'death', unitId: u.id, side: u.side, at: { ...u.pos }, hpMax: u.maxHp, dur: DEATH_MS, start: null };
  if (u.kind !== undefined) a.enemyKind = u.kind; // п17.5: демон — без поля, як раніше
  if (u.turret === true) a.turret = true; // п18.5: поле лише для турелі
  if (u.robot) a.robot = true;
  const fig = unitFigure(u);
  if (fig !== undefined) a.figure = fig; // п23.6: поле лише для фігур місій (UnitFigure)
  return a;
}
export function makeOwFlashAnim(u: Unit): OwFlashAnim {
  return { kind: 'owflash', side: u.side, at: { ...u.pos }, dur: OW_FLASH_MS, start: null };
}
export function makeGeoPulseAnim(cx: number, cy: number, maxR: number): GeoPulseAnim {
  return { kind: 'gpulse', cx, cy, maxR, dur: RADAR_PULSE_MS, start: null };
}
// П14.4: фабрики подієвих ефектів 2.0 — вибух за епіцентром кидка і число
// над ціллю (знімок позиції ПІСЛЯ застосування дії ядром, патерн П6.8).
export function makeBoomAnim(at: Vec2, barrel?: true, trap?: Trap['kind']): BoomAnim {
  return {
    kind: 'boom',
    at: { ...at },
    ...(barrel === true ? { barrel } : {}),
    ...(trap !== undefined ? { trap } : {}),
    dur: BOOM_MS,
    start: null,
  };
}
// Чий вибух, крім кинутої гранати: міна «Кріт» чи «Пастка Розриву» (ADR-0368)
type GrenadeEvent = Extract<GameEvent, { type: 'grenade' }>;
const trapOf = (e: GrenadeEvent): Trap['kind'] | undefined => (e.mine === true ? 'mole' : e.trap === true ? 'rift' : undefined);
// Гранату кинуто рукою — перед вибухом кадр кидка; бочку, підривника, міну й пастку — ні
const isTossed = (e: GrenadeEvent): boolean => e.barrel !== true && e.bomb !== true && e.shell !== true && trapOf(e) === undefined;
export function makeMissAnim(at: Vec2): DNumAnim {
  return { kind: 'dnum', at: { ...at }, amount: 0, heal: false, miss: true, dur: DNUM_MS, start: null };
}
export function makeDNumAnim(at: Vec2, amount: number, heal: boolean): DNumAnim {
  return { kind: 'dnum', at: { ...at }, amount, heal, dur: DNUM_MS, start: null };
}
// П14.5: фабрики скан-радара і хвоста перехоплення (знімки позицій — після
// застосування дій ядром; лог — джерело істини, патерн П6.8).
export function makeGeoScanAnim(cx: number, cy: number, maxR: number): GeoScanAnim {
  return { kind: 'gscan', cx, cy, maxR, dur: RADAR_PULSE_MS, start: null };
}
export function makeGeoTrailAnim(points: Vec2[], fly?: { fighter: number; from: Vec2 }): GeoTrailAnim {
  const a: GeoTrailAnim = { kind: 'gtrail', points: points.map((p) => ({ ...p })), dur: GEO_TRAIL_MS, start: null };
  if (fly !== undefined && points.length >= 2) {
    // п59.4: старт польоту — остання точка хвоста, що збігається з початком першого кроку цієї серії подій
    let from = 0;
    for (let i = points.length - 2; i >= 0; i--)
      if (points[i].x === fly.from.x && points[i].y === fly.from.y) {
        from = i;
        break;
      }
    a.fly = { fighter: fly.fighter, from };
  }
  return a;
}
export function makeGeoFxAnim(fx: GeoFxAnim['fx'], at: Vec2): GeoFxAnim {
  return { kind: 'gfx', fx, at: { ...at }, dur: GEO_FX_MS, start: null };
}
export function makeGeoSortieAnim(from: Vec2, to: Vec2): GeoSortieAnim {
  return { kind: 'gsortie', from: { ...from }, to: { ...to }, dur: GEO_SORTIE_MS, start: null };
}
// п59.4: машина, чий політ ще в черзі (не активний кадр), стоїть на старті польоту — не стрибає в кінець і назад
// (те саме правило, що pendingMoveStarts бою)
export function pendingFlyStarts(queue: readonly Anim[]): Map<number, Vec2> {
  const out = new Map<number, Vec2>();
  for (let i = 1; i < queue.length; i++) {
    const a = queue[i];
    if (a.kind !== 'gtrail' || a.fly === undefined || out.has(a.fly.fighter)) continue;
    out.set(a.fly.fighter, a.points[a.fly.from]);
  }
  return out;
}
// #1050 (аудит PR #1051): кут машини на старті польоту в черзі — за першим відрізком цього польоту (журнал уже
// містить рухи майбутнього кадру — за ним машина дивилася б у кінець шляху і розверталася б стрибком)
export function pendingFlyHeadings(queue: readonly Anim[]): Map<number, number | undefined> {
  const out = new Map<number, number | undefined>();
  for (let i = 1; i < queue.length; i++) {
    const a = queue[i];
    if (a.kind !== 'gtrail' || a.fly === undefined || out.has(a.fly.fighter)) continue;
    out.set(a.fly.fighter, geoHeading(a.points.slice(a.fly.from), 0));
  }
  return out;
}
// п59.4 (ADR-0314 п. 6): плавний хід — згладжений прогрес 0..1 (розгін і гальмування; без руху — одразу 1)
export function geoEase(t: number): number {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
}
// Точка ламаної клітинок за прогресом k (0..1) — центр клітинки в px
export function geoPathPoint(pts: readonly Vec2[], k: number, cell: number): { cx: number; cy: number } {
  const n = pts.length - 1;
  const at = (x: number, y: number) => ({ cx: x * cell + cell / 2, cy: y * cell + cell / 2 });
  if (n < 1 || k <= 0) return at(pts[0].x, pts[0].y);
  if (k >= 1) return at(pts[n].x, pts[n].y);
  const prog = k * n;
  const i = Math.min(Math.floor(prog), n - 1);
  const f = prog - i;
  return at(pts[i].x + (pts[i + 1].x - pts[i].x) * f, pts[i].y + (pts[i + 1].y - pts[i].y) * f);
}
// п59.4: значок у польоті на кадрі — політ перехоплювача (`fighter` — чия машина) чи виліт загону (без `fighter`);
// інший кадр — null. «Менше руху» чи вимкнена «Анімація» — значок одразу в кінці шляху.
export function geoFlyer(
  a: Anim,
  now: number,
  cell: number
): { fighter?: number; cx: number; cy: number; path: Vec2[]; k: number; angle?: number } | null {
  let path: Vec2[];
  let still = a.calm === true;
  if (a.kind === 'gsortie') path = [a.from, a.to];
  else if (a.kind === 'gtrail' && a.fly !== undefined) {
    path = a.points.slice(a.fly.from);
    still ||= a.still === true;
  } else return null;
  const k = still ? 1 : geoEase(animT(a, now));
  const p = geoPathPoint(path, k, cell);
  const angle = geoHeading(path, k);
  return {
    ...(a.kind === 'gtrail' && a.fly !== undefined ? { fighter: a.fly.fighter } : {}),
    ...p,
    path,
    k,
    ...(angle === undefined ? {} : { angle }),
  };
}
// #1050: кут повороту значка носом за рухом (значок на аркуші дивиться носом угору; 0 — угору, за годинниковою в
// радіанах, як ctx.rotate); undefined — руху немає. Відрізок ламаної — той, на якому прогрес k; у кінці — останній.
function headingOf(from: Vec2, to: Vec2): number | undefined {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return dx === 0 && dy === 0 ? undefined : Math.atan2(dx, -dy);
}
export function geoHeading(pts: readonly Vec2[], k: number): number | undefined {
  const n = pts.length - 1;
  if (n < 1) return undefined;
  const at = Math.min(Math.max(Math.floor(k * n), 0), n - 1);
  for (let i = at; i >= 0; i--) {
    const h = headingOf(pts[i], pts[i + 1]); // стоянка на відрізку — кут попереднього руху
    if (h !== undefined) return h;
  }
  for (let i = at + 1; i < n; i++) {
    const h = headingOf(pts[i], pts[i + 1]);
    if (h !== undefined) return h;
  }
  return undefined;
}
// #1050: машина в погоні чи бою між тіками — носом за останнім своїм рухом у журналі (з одним перехоплювачем
// поле fighter події порожнє — це він, як у geoTrailPoints); не знайдено — undefined (носом угору). only — за
// нинішнім флотом: якщо флот змінився посеред погоні, кут старих рухів без fighter може загубитися — лише вигляд
export function lastFlightHeading(log: readonly GeoEvent[], fighter: number, only: boolean): number | undefined {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e.type !== 'intercept_move') continue;
    const m = e as { from: Vec2; to: Vec2; fighter?: number };
    if ((m.fighter ?? (only ? fighter : undefined)) !== fighter) continue;
    const h = headingOf(m.from, m.to);
    if (h !== undefined) return h;
  }
  return undefined;
}

// П14.5: останні позиції польоту винищувача з журналу геосцени — чиста
// функція (лог лише читається, байт-у-байт не змінюється). Збирає хвіст
// послідовних подій intercept_move з кінця журналу: хвіст подій після
// останнього руху (engage/round тощо) пропускається, будь-яка інша подія
// обриває ланцюжок (свіжий сегмент польоту). points: [from старшої, to...],
// максимум max останніх позицій (GEO_TRAIL_POINTS), старша → новіша.
export function geoTrailPoints(log: readonly GeoEvent[], max = GEO_TRAIL_POINTS): Vec2[] {
  const moves: { from: Vec2; to: Vec2 }[] = [];
  let i = log.length - 1;
  while (i >= 0 && log[i].type !== 'intercept_move') i--; // хвіст не-рухів пропускаємо
  // п19.4 (аудит PR #522): з двома і більше перехоплювачами рухи в тіку чергуються — хвіст лише того,
  // чий рух останній (поле fighter; з одним його немає — як до п19.4); рухи інших пропускаються
  const who = i >= 0 ? (log[i] as { fighter?: number }).fighter : undefined;
  while (i >= 0 && log[i].type === 'intercept_move') {
    const m = log[i] as { type: 'intercept_move'; from: Vec2; to: Vec2; fighter?: number };
    if (m.fighter === who) moves.unshift({ from: { ...m.from }, to: { ...m.to } });
    i--;
  }
  if (moves.length === 0) return [];
  const pts: Vec2[] = [{ ...moves[0].from }];
  for (const m of moves) pts.push({ ...m.to });
  return pts.slice(-max);
}

// Прогрес анімації 0..1 (за межами — клімпиться; start === null → ще не почалась).
export function animT(a: Anim, now: number): number {
  if (a.start === null) return 0;
  return Math.min(1, Math.max(0, (now - a.start) / a.dur));
}

// Т.144 (ADR-0125): спокійна копія анімації — той самий кадр без руху (хід — поява в цілі,
// без тряски, віддачі, іскор, розльоту, підйому числа, розгортки), тривалість ≈ ½.
export function calmAnim(a: Anim): Anim {
  return { ...a, calm: true, dur: Math.max(1, Math.round(a.dur * CALM_DUR_K)) };
}
// Частка польоту кулі в тривалості трасера — від пропорції, а не від dur (спокійна копія коротша)
export function tracerShare(a: TracerAnim): number {
  return a.hit ? TRACER_MS / (TRACER_MS + IMPACT_MS) : 1;
}

// Позиція рухомого юніта на кадрі: інтерполяція вздовж ламаної шляху (клітинки → px).
export function moveAnimPos(a: MoveAnim, t: number, cell: number): { cx: number; cy: number } {
  const pts = a.path;
  const k = a.calm === true ? 1 : t; // Т.144: спокійний хід — одразу в цілі (поява згасанням малює render.ts)
  if (k <= 0 || pts.length < 2) return { cx: pts[0].x * cell + cell / 2, cy: pts[0].y * cell + cell / 2 };
  if (k >= 1) {
    const last = pts[pts.length - 1];
    return { cx: last.x * cell + cell / 2, cy: last.y * cell + cell / 2 };
  }
  const prog = k * (pts.length - 1);
  const i = Math.min(Math.floor(prog), pts.length - 2);
  const f = prog - i;
  const x = pts[i].x + (pts[i + 1].x - pts[i].x) * f;
  const y = pts[i].y + (pts[i + 1].y - pts[i].y) * f;
  return { cx: x * cell + cell / 2, cy: y * cell + cell / 2 };
}

// п58.4 (ADR-0307 п. 5, 11): плавний хід за той самий час — розгін на першій клітинці і гальмування на останній
// (на шляху з однієї клітинки — по половині). Швидкість на краях — MOVE_EDGE_SPEED від крейсерської, між ними —
// стала; крейсерська швидкість підібрана так, щоб увесь шлях ішов рівно dur (MOVE_MS_PER_CELL незмінний).
// Повертає прогрес уздовж шляху 0..1 для moveAnimPos / moveFacing; «менше руху» — як було (поява в цілі).
export const MOVE_EDGE_SPEED = 0.35;
export function movePathT(a: Pick<MoveAnim, 'path' | 'calm'>, t: number): number {
  const n = a.path.length - 1;
  if (a.calm === true || n < 1 || t <= 0) return Math.max(0, Math.min(1, t));
  if (t >= 1) return 1;
  const s = MOVE_EDGE_SPEED;
  const ramp = Math.min(1, n / 2); // клітинок розгону (і гальмування)
  const v = n - 2 * ramp + (4 * ramp) / (1 + s); // крейсерська швидкість, клітинок на весь хід
  const ta = (2 * ramp) / ((1 + s) * v); // частка часу розгону
  const acc = ((1 - s) * v) / ta;
  const run = (x: number): number => s * v * x + (acc * x * x) / 2; // шлях розгону за час x
  let d: number;
  if (t < ta) d = run(t);
  else if (t > 1 - ta) d = n - run(1 - t);
  else d = ramp + v * (t - ta);
  return Math.max(0, Math.min(1, d / n));
}

// п58.4 (ADR-0307 п. 5, 11): цикл кроку з чотирьох фаз на дві клітинки — крок (walk1) — стійка — крок (walk2) —
// стійка, по WALK_PHASE_MS; фаза — від часу ходу, тож на кадрі 50 мс фаза не застигає і не стрибає назад.
export const WALK_PHASE_MS = MOVE_MS_PER_CELL / 2;
export function walkPhase(elapsedMs: number): 0 | 1 | 2 | 3 {
  return (Math.floor(Math.max(0, elapsedMs) / WALK_PHASE_MS) % 4) as 0 | 1 | 2 | 3;
}
// Кадр атласа фази: 1 — walk1, 2 — walk2, undefined — стійка
export function walkStep(phase: 0 | 1 | 2 | 3): 1 | 2 | undefined {
  return phase === 0 ? 1 : phase === 2 ? 2 : undefined;
}
// Погойдування: фігура підіймається на стійці й опускається на кроці, до WALK_BOB_PX (ціле, px); на початку й наприкінці
// ходу амплітуда сходить до 0 (k — прогрес шляху), тож боєць стає на клітинку без стрибка. Тінь лишається на підлозі.
export const WALK_BOB_PX = 2;
export function walkBob(elapsedMs: number, k: number): number {
  const env = Math.max(0, Math.min(1, 4 * k, 4 * (1 - k)));
  const wave = 0.5 - 0.5 * Math.cos((2 * Math.PI * (elapsedMs - WALK_PHASE_MS / 2)) / MOVE_MS_PER_CELL);
  return Math.round(WALK_BOB_PX * wave * env);
}

// п58.4 (ADR-0307 п. 4, 11): відсмик цілі при влучанні — від стрільця на FLINCH_PX у першій чверті фази влучання,
// далі повертається; лише фігура (кільце й тінь на місці). Промах, «менше руху» і вимкнений тумблер «Анімація» — 0.
// Складається з тряски канви (SHAKE_PX), а не заміняє її.
export const FLINCH_PX = 3;
export function flinchOffset(a: TracerAnim, t: number): { dx: number; dy: number } {
  const share = tracerShare(a);
  if (!a.hit || a.calm === true || a.still === true || t <= share || t >= 1) return { dx: 0, dy: 0 };
  const f = (t - share) / (1 - share);
  const k = f < 0.25 ? f / 0.25 : (1 - f) / 0.75;
  const vx = a.to.x - a.from.x;
  const vy = a.to.y - a.from.y;
  const len = Math.hypot(vx, vy);
  if (len === 0) return { dx: 0, dy: 0 };
  // + 0 нормалізує -0 (той самий прийом, що shakeOffset)
  return { dx: Math.round((FLINCH_PX * k * vx) / len) + 0, dy: Math.round((FLINCH_PX * k * vy) / len) + 0 };
}

// п58.4 (ADR-0307 п. 4, 11): смерть — спершу падає (перші DEATH_FALL_SHARE часу: стоїть і валиться назад з
// прискоренням до DEATH_FALL_RAD), далі кадр «лежить» розсипається, як було; DEATH_MS незмінний.
// tilt 0..1 — частка нахилу (−1, коли падіння вже скінчилось); dissolve — прогрес розсипання 0..1.
export const DEATH_FALL_SHARE = 0.3;
export const DEATH_FALL_RAD = 1.15;
export function deathFall(a: Pick<DeathAnim, 'calm' | 'still'>, t: number): { tilt: number; dissolve: number } {
  if (a.calm === true || a.still === true) return { tilt: -1, dissolve: t };
  if (t < DEATH_FALL_SHARE) {
    const p = Math.max(0, t) / DEATH_FALL_SHARE;
    return { tilt: p * p, dissolve: 0 };
  }
  return { tilt: -1, dissolve: (t - DEATH_FALL_SHARE) / (1 - DEATH_FALL_SHARE) };
}

// п43.5 (Т.430, ADR-0282; фідбек власника 10.12.2026): напрям погляду бійця в ході — за відрізком шляху, яким він
// іде зараз (t — прогрес 0..1, як moveAnimPos), а не за різницею початку й кінця шляху: шлях «праворуч, потім
// ліворуч» ішов задом наперед. Відрізок по вертикалі — останній горизонтальний напрям перед ним (а на початку шляху —
// перший після); шлях без горизонталі — 0 (напрям не змінюється). +1 — праворуч, −1 — ліворуч.
export function moveFacing(path: readonly Vec2[], t: number): 1 | -1 | 0 {
  if (path.length < 2) return 0;
  const seg = Math.min(Math.max(Math.floor(Math.max(0, Math.min(1, t)) * (path.length - 1)), 0), path.length - 2);
  const dirOf = (i: number): 1 | -1 | 0 => Math.sign(path[i + 1].x - path[i].x) as 1 | -1 | 0;
  for (let i = seg; i >= 0; i--) if (dirOf(i) !== 0) return dirOf(i);
  for (let i = seg + 1; i < path.length - 1; i++) if (dirOf(i) !== 0) return dirOf(i);
  return 0;
}

// п43.5 (Т.430, ADR-0282), Т.704 (ADR-0347): найближчий ворог — той, на кого боєць дивиться стоячи (квадрат евклідової
// відстані; рівні — перший у переліку, ADR-0003); -1 — ворогів немає.
export function nearestFoe(from: Vec2, foes: readonly Vec2[]): number {
  let best = -1;
  let bestD = Infinity;
  foes.forEach((f, i) => {
    const d = (f.x - from.x) ** 2 + (f.y - from.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

// П6.13: легка тряска канвасу при влучанні — зсув кадру на фазі спалаху
// трасера (той самий AnimEngine: тряска живе лише в кадрах анімації, idle →
// 0 перерисовок не порушується). Детерміновано, без RNG (ADR-0003): амплітуда
// спадає до кінця спалаху, коливання — синус/косинус від прогресу фази.
// П14.4: вибух гранати дає сильнішу тряску (амплітуда ×2 від пострілу,
// BOOM_SHAKE_PX) на всю тривалість вибуху; ядро тряски не міняється.
// Викликаюч робить ctx.translate(dx, dy) на весь кадр; фон канви збігається з
// CSS-тлом — оголений край непомітний. Промах не трясе.
export const SHAKE_PX = 2; // максимальна амплітуда (легка тряска)
export function shakeOffset(a: Anim | null, now: number): { dx: number; dy: number } {
  if (a === null || a.start === null || a.calm === true) return { dx: 0, dy: 0 }; // Т.144: спокійно — без тряски
  if (a.kind === 'boom') {
    const t = animT(a, now);
    if (t <= 0 || t >= 1) return { dx: 0, dy: 0 }; // лише кадри вибуху
    const amp = BOOM_SHAKE_PX * (1 - t); // спадає до нуля до кінця вибуху
    return { dx: Math.round(amp * Math.sin(t * Math.PI * 4)) + 0, dy: Math.round(amp * Math.cos(t * Math.PI * 4)) + 0 };
  }
  if (a.kind !== 'tracer' || !a.hit) return { dx: 0, dy: 0 };
  const t = animT(a, now);
  const share = tracerShare(a);
  if (t <= share || t >= 1) return { dx: 0, dy: 0 }; // лише фаза спалаху влучання
  const f = (t - share) / (1 - share);
  const amp = SHAKE_PX * (1 - f); // спадає до нуля до кінця спалаху
  // + 0 нормалізує -0 від Math.round малих від'ємних значень (0 === -0, але
  // зсув кадру лишається «строго нульовим» і детермінованим у тестах)
  return { dx: Math.round(amp * Math.sin(f * Math.PI * 4)) + 0, dy: Math.round(amp * Math.cos(f * Math.PI * 4)) + 0 };
}

// п43.5 (Т.430, ADR-0282; беклог 272 (б)): зсув тряски оголював край канви тлом теми (#060a14 у «Неоні») — уночі
// непомітно, вдень на висвітленій підлозі смуга контрастна. Кадр тряски ще й трохи збільшується від центру канви
// (w × h — buffer), щоб край лишався під сценою: масштаб 1 + 2·m / min(w, h), m — більший зі зсувів (≤ BOOM_SHAKE_PX,
// на 960 px — до 0,9 %); без тряски — 1 (кадр як був).
export function shakeCoverScale(shake: { dx: number; dy: number }, w: number, h: number): number {
  const m = Math.max(Math.abs(shake.dx), Math.abs(shake.dy));
  if (m === 0 || w <= 0 || h <= 0) return 1;
  return 1 + (2 * m) / Math.min(w, h);
}

// П14.4: детерміновані частинки вибуху (ADR-0003) — без Math.random і без
// geo.rng: напрямок/швидкість частинки №i — чиста функція від (епіцентр, i)
// за патерном cellHash. Зсув — у клітинках (шар відображення множить на
// cell і клімпить у межі канви); максимальний розліт ≈ 1 клітинка — у межах
// зони вибуху, політ сповільнюється (ease-out), t = 0 → епіцентр.
export function boomParticleOffset(at: Vec2, i: number, t: number): { dx: number; dy: number } {
  if (t <= 0) return { dx: 0, dy: 0 };
  const dir = cellHash(at.x * 31 + i, at.y * 17 - i);
  const spd = cellHash(at.x - i * 13, at.y + i * 7);
  const ang = ((dir % 360) / 360) * Math.PI * 2;
  const max = 0.45 + ((spd % 100) / 100) * 0.55; // 0.45..1.0 клітинки
  const dist = max * (1 - (1 - t) * (1 - t)); // ease-out: швидкий старт, гальмування
  // + 0 нормалізує -0 (той самий прийом, що shakeOffset)
  return { dx: Math.cos(ang) * dist + 0, dy: Math.sin(ang) * dist + 0 };
}

// Рушій: анімації відтворюються послідовно (черга), rAF-цикл живе ЛИШЕ поки
// черга непорожня — idle → 0 перерисовок (ADR-0029; батарея iPad). Останній
// кадр (черга спорожніла) малюється ще раз — статичний стан без шару анімації.
// schedule/cancel — ін'єктовані (rAF у браузері; у тестах — фейк): render-core
// не знає DOM-глобалів.
export interface AnimEngineDeps {
  schedule: (cb: (now: number) => void) => unknown;
  cancel: (handle: unknown) => void;
  draw: () => void; // повний кадр: clearRect + статика + анімаційний шар (урок П6.6)
  onIdle?: () => void; // П6.16: черга спорожніла після відтворення — рушій пішов у idle
  onStart?: (a: Anim) => void; // #816: кадр став активним — звуки його подій (`sfx`)
  // Найбільший крок часу анімації за один кадр (мс). Довший проміжок між кадрами (важкий кадр, пауза браузера)
  // не «з'їдає» анімацію: старт активної зсувається вперед на надлишок — хід демона на 1–2 клітинки (90 мс на
  // клітинку) більше не проскакує за один кадр. Без поля — як раніше (час кадру rAF без обмеження).
  maxFrameStep?: number;
}
export class AnimEngine {
  private queue: Anim[] = [];
  private handle: unknown = null;
  private lastNow = 0;
  private prevFrame: number | null = null; // мітка попереднього кадру цієї серії (null — серія щойно почалась)
  constructor(private readonly deps: AnimEngineDeps) {}
  get busy(): boolean {
    return this.queue.length > 0;
  }
  active(): Anim | null {
    return this.queue[0] ?? null;
  }
  // П14.4 (фідбек прев'ю): знімок черги (у порядку відтворення, перший елемент —
  // активний) — шар відображення вирішує, чи не показувати юніт у фінальній
  // клітинці до відтворення його ходу (спойлер синхронного ходу ШІ).
  queued(): readonly Anim[] {
    return this.queue;
  }
  get now(): number {
    return this.lastNow;
  }
  // #816: подія, чий звук гратиме кадр (поставлений у чергу), — журнал її не озвучує
  private readonly voiced = new WeakSet<GameEvent>();
  voices(e: GameEvent): boolean {
    return this.voiced.has(e);
  }
  push(...anims: Anim[]): void {
    for (const a of anims) for (const e of a.sfx ?? []) this.voiced.add(e);
    this.queue.push(...anims);
    if (this.handle === null) this.handle = this.deps.schedule(this.frame);
  }
  // #1015: прибрати з черги кадри, що вже не відповідають стану (активний теж — наступний стартує на своєму кадрі)
  drop(stale: (a: Anim) => boolean): void {
    this.queue = this.queue.filter((a) => !stale(a));
  }
  cancel(): void {
    this.queue = [];
    this.prevFrame = null;
    if (this.handle !== null) {
      this.deps.cancel(this.handle);
      this.handle = null;
    }
  }
  private readonly frame = (now: number): void => {
    this.lastNow = now;
    const a = this.queue.at(0);
    const step = this.deps.maxFrameStep;
    const gap = this.prevFrame === null ? 0 : now - this.prevFrame;
    this.prevFrame = now;
    if (a !== undefined) {
      if (a.start !== null && step !== undefined && gap > step) a.start += gap - step; // надлишок важкого кадру — пауза
      if (a.start === null) {
        a.start = now;
        this.deps.onStart?.(a);
      }
      if (now - a.start >= a.dur) {
        this.queue.shift();
        const n = this.queue.at(0);
        if (n !== undefined) {
          n.start = now;
          this.deps.onStart?.(n);
        }
      }
    }
    this.deps.draw();
    if (this.queue.length === 0) {
      this.handle = null; // idle: наступних кадрів не плануємо
      this.prevFrame = null;
      this.deps.onIdle?.(); // П6.16: серія анімацій відтворена (без push не викликається)
      return;
    }
    this.handle = this.deps.schedule(this.frame);
  };
}

// П14.4 (фідбек прев'ю): стартові клітинки демонів, чий хід у черзі ще НЕ
// відтворено. Хід ШІ виконується синхронно (aliensTurn) і стан уже фінальний —
// статичний прохід, малюючи демонів у фінальних клітинках, споїлить їхні
// ходи: демон «з'являється» одразу у цілі, анімація ходу не помітна (у
// туманній ділянці active-ходу — те саме). Правило відображення: до початку
// відтворення свого ходу демон стоїть на ПАЧАТКУ шляху (перший хід юніта,
// наступні — заміщаються відтвореними); туман не розкривається (ADR-0006).
// Чиста функція без RNG: перший хід юніта в черзі — його «теперішня» позиція.
export function pendingAlienMoveStarts(queue: readonly Anim[]): Map<string, Vec2> {
  return pendingMoveStarts(queue, 'alien');
}
// Вада «боєць смикається, коли в нього влучають»: реакційний вогонь посеред ходу ділить шлях бійця на кілька кадрів
// руху (трасер між ними), і між ними статичний прохід малював бійця вже в кінцевій клітинці — «зник і з'явився».
// Те саме правило, що для демонів: до відтворення свого (наступного) кадру руху юніт стоїть на початку його шляху.
// Без side — юніти обох сторін.
export function pendingMoveStarts(queue: readonly Anim[], side?: Side): Map<string, Vec2> {
  const out = new Map<string, Vec2>();
  for (const a of queue) {
    if (side !== undefined && a.kind === 'move' && a.side !== side) continue;
    // п63.3 (аудит PR #1067): кадр стрибка (поява з `from`) — як кадр руху: до нього юніт на клітинці відльоту
    if (a.kind === 'appear' && a.from !== undefined && (side === undefined || a.side === side) && !out.has(a.unitId))
      out.set(a.unitId, a.from);
    if (a.kind !== 'move') continue;
    const p0 = a.path.at(0);
    if (p0 !== undefined && !out.has(a.unitId)) out.set(a.unitId, p0);
  }
  return out;
}

// Фікс фідбеку валідації П14.8 («старий баг» блимання смерті): ядро
// застосовує смерть миттєво (alive=false), а кадр згасання відтворюється
// лише після попередніх анімацій черги (трасер, вибух) — статичний прохід,
// пропускаючи загиблих, давав «зник → з'явився (кадр смерті) → зник».
// Правило відображення: смерть у черзі ще НЕ відтворена — юніт лишається
// на полі до свого кадру. Активний кадр (queue[0]) не враховуємо — його
// уже малює анімаційний шар (інакше силует подвоїться). Чиста функція без
// RNG: перша смерть юніта в черзі — його позиція.
export function pendingDeathStarts(queue: readonly Anim[]): Map<string, Vec2> {
  const out = new Map<string, Vec2>();
  for (let i = 1; i < queue.length; i++) {
    const a = queue[i];
    if (a.kind !== 'death') continue;
    if (!out.has(a.unitId)) out.set(a.unitId, a.at);
  }
  return out;
}

// п43.4 (ADR-0282): покликані юніти, чия поява ще в черзі (зокрема активна), — статичний прохід їх не малює:
// до кадру появи юніта на полі ще немає, під час кадру його малює анімаційний шар (без подвійного силуету)
// п63.3 (аудит PR #1067): кадр стрибка ховає юніта лише поки грає (до нього юніт стоїть на `from`, pendingMoveStarts)
export function pendingAppear(queue: readonly Anim[]): Set<string> {
  const out = new Set<string>();
  queue.forEach((a, i) => {
    if (a.kind === 'appear' && (a.from === undefined || i === 0)) out.add(a.unitId);
  });
  return out;
}

// Т.218: HP, яке показати на полі, поки черга не відіграла кадр зі зміною: `before` першого
// кадру черги (зокрема активного) з HpFx юніта. Юніта без такого кадру в мапі немає — стан ядра.
export function pendingHp(queue: readonly Anim[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const a of queue) {
    if (!carriesHp(a) || a.hpFx === undefined) continue;
    for (const f of a.hpFx) if (!out.has(f.unitId)) out.set(f.unitId, f.before);
  }
  return out;
}

// Т.218: знімок HP юнітів — `hpBefore` наступної пачки.
export function hpSnapshot(units: readonly Unit[]): Map<string, number> {
  return new Map(units.map((u) => [u.id, u.hp]));
}

// Т.218: HP юнітів на початку пачки — назад від стану після пачки (шкода додається, зцілення
// віднімається, межі 0..maxHp). Це точно для всіх, крім юніта з HP 0: надлишкова шкода
// смертельного влучання невідома — для нього береться знімок (без знімка — межа maxHp).
function batchStartHp(events: readonly GameEvent[], units: readonly Unit[], hpBefore?: ReadonlyMap<string, number>): Map<string, number> {
  const delta = new Map<string, number>();
  const add = (id: string, d: number): void => {
    delta.set(id, (delta.get(id) ?? 0) + d);
  };
  for (const e of events) {
    if (e.type === 'shot' && e.hit) add(e.targetId, e.damage);
    else if (e.type === 'grenade' || e.type === 'jet' || e.type === 'voice_wave')
      for (const h of e.hits) add(h.unitId, h.damage); // п29.8: і струмінь; п30.8: і «Хвиля Голосу»
    else if (e.type === 'heal' || e.type === 'field_aid' || e.type === 'mend') add(e.targetId, -e.healed); // п29.3: лікування заклинача
  }
  const out = new Map<string, number>();
  for (const u of units) {
    const back = Math.max(0, Math.min(u.maxHp, u.hp + (delta.get(u.id) ?? 0)));
    const known = u.hp === 0 ? hpBefore?.get(u.id) : undefined;
    out.set(u.id, known !== undefined && known <= back ? known : back);
  }
  return out;
}

// ADR-0368 п. 20: ядро пише виклик зграї однією подією, а трутень, що з'явився на міні «Кріт», підривається до появи
// наступного — на кадрах виклик поділено там само: спершу він, вибух міни з ланцюгом бочок і підривників, далі решта
// (кожна поява — зі своїм звуком)
function swarmSteps(events: readonly GameEvent[], byId: ReadonlyMap<string, Unit>): readonly GameEvent[] {
  const sprung = new Set<string>();
  for (const e of events)
    if (e.type === 'grenade' && e.mine === true)
      for (const h of e.hits) {
        const at = byId.get(h.unitId)?.pos;
        if (at?.x === e.center.x && at.y === e.center.y) sprung.add(h.unitId);
      }
  if (sprung.size === 0) return events;
  const out: GameEvent[] = [];
  let call: Extract<GameEvent, { type: 'nest_call' }> | undefined;
  let rest: string[] = [];
  const callNext = (): void => {
    const k = rest.findIndex((id) => sprung.has(id));
    const spawned = rest.splice(0, k < 0 ? rest.length : k + 1);
    if (call !== undefined && spawned.length > 0) out.push({ ...call, spawned });
  };
  events.forEach((e, i) => {
    if (e.type === 'nest_call') {
      call = e;
      rest = [...e.spawned];
      callNext();
      return;
    }
    out.push(e);
    if (e.type !== 'grenade' || rest.length === 0) return;
    const next = events.slice(i + 1).find((x) => x.type === 'grenade' || x.type === 'turn');
    if (next?.type !== 'grenade' || (next.barrel !== true && next.bomb !== true)) callNext(); // інакше ланцюг ще триває
  });
  return out;
}

// Чистий перетворювач подій логу бою в анімації (П6.8, ADR-0029: анімація —
// відображення, лог — джерело істини). Лог і юніти тільки ЧИТАЮТЬСЯ:
// state.log/стан байт-у-байт не змінюються.
// Особливості порядку подій ядра: moveUnit пише окрему подію на кожен крок
// (реакційний вогонь між кроками перериває рух) — послідовні кроки одного
// юніта об'єднуються в один хід по шляху; fireOnce пише смерть РАНІШЕ за
// постріл, що її спричинив — відтворюємо спершу трасер, потім смерть;
// throwGrenade пише смерті уражених РАНІШЕ за подію grenade — відтворюємо
// спершу вибух, потім смерті і числа (переупорядкування лише у черзі кадрів).
// П14.4: третій параметр — видимість клітинок (туман, ADR-0006): числа
// пошкоджень/зцілення породжуються лише для видимих цілей; туман вирішує
// викликаюч (патерн П14.2), без набору — фільтрації нема (усе видиме).
// Т.218: четвертий параметр — HP юнітів до пачки (знімок після попередньої, `hpSnapshot`); без
// нього (перша пачка бою) — відновлення назад від стану після пачки, межа — maxHp.
// eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
export function animsFromEvents(
  log: readonly GameEvent[],
  units: readonly Unit[],
  // перелік — ADR-0379: огляд до кінця першого, другого … «Жайвора» пачки й після останнього: збитий посеред ходу демонів далі не світить
  vis?: ReadonlySet<string> | readonly ReadonlySet<string>[],
  hpBefore?: ReadonlyMap<string, number>,
  view = VISION_RANGE, // п26.5 (ADR-0217): огляд мапи («Нетрі» — 8): стрілець далі нього — з туману
  hidden?: ReadonlySet<string>, // п29.3 (аудит PR #612): id невидимих юнітів (привид) — їхня клітинка видима, а вони ні
  veiled?: ReadonlySet<string>, // п31.6 (284 (а)): нерозкриті привиди до пачки (`veiledSnapshot`); без знімка — з пачки
  carrier?: string, // п63.3 (Т.616): носій уламка після пачки — кристал над ним на кадрах руху (після підбору в пачці)
  relayZone: readonly Vec2[] = [] // п70.3 (Т.668): клітинки зони «Ретранслятора» — для спалаху рахунку
): Anim[] {
  const byId = new Map(units.map((u) => [u.id, u]));
  const events = riftsAfterMove(swarmSteps(log, byId));
  // п31.6 (284 (а)): привид розкривається першим своїм пострілом (unveil — перед ним); до цієї події пачки його ходи — veiled
  const revealAt = new Map<string, number>();
  events.forEach((e, k) => {
    const id = e.type === 'unveil' ? e.unitId : e.type === 'shot' || e.type === 'barrel_shot' ? e.shooterId : undefined;
    if (id !== undefined && !revealAt.has(id)) revealAt.set(id, k);
  });
  const veiledAtStart = (u: Unit): boolean =>
    u.kind === 'shadow' &&
    (veiled !== undefined ? veiled.has(u.id) : !u.revealed || events.some((e) => e.type === 'unveil' && e.unitId === u.id));
  const veiledAt = (u: Unit, k: number): boolean => veiledAtStart(u) && (revealAt.get(u.id) ?? Infinity) > k;
  // п31.6 (284 (а)): «Оберіг», поглинутий подією ward_hit, — на кадр шкоди, що йде за нею (fx тієї ж цілі)
  const wardPend = new Map<string, HpFx>();
  const sights = vis === undefined ? [] : 'has' in vis ? [vis] : vis;
  let ended = 0; // «Жайворів», чий кінець уже відтворено
  const seen = (p: Vec2): boolean => sights.length === 0 || sights[Math.min(ended, sights.length - 1)].has(p.x + ',' + p.y);
  const seenUnit = (u: Unit, p: Vec2 = u.pos): boolean => seen(p) && hidden?.has(u.id) !== true;
  const anims: Anim[] = [];
  const cur = batchStartHp(events, units, hpBefore);
  // п29.10 (280 (а), 277 (б)): число шкоди над ціллю; 0 після поглинання «Оберегом» (ward_hit цілі між попередньою подією
  // шкоди й цією) — напис «оберіг», інакше 0 — «щит» (п22.7)
  const dmgNum = (at: Vec2, unitId: string, amount: number, idx: number): DNumAnim => {
    const n = makeDNumAnim(at, amount, false);
    if (amount !== 0) return n;
    for (let k = idx - 1; k >= 0; k--) {
      const w = events[k];
      if (w.type === 'shot' || w.type === 'jet' || (w.type === 'grenade' && k !== idx)) break;
      if (w.type === 'ward_hit' && w.unitId === unitId) {
        n.ward = true;
        break;
      }
    }
    return n;
  };
  // Т.218: зміна HP події — на кадр, що її відтворює (трасер, вибух, «+N» зцілення)
  const fx = (idx: number, unitId: string, delta: number): void => {
    const u = byId.get(unitId);
    const a = itemAt(anims, idx);
    if (u === undefined) return;
    const before = cur.get(unitId) ?? u.hp;
    const after = Math.max(0, Math.min(u.maxHp, before + delta));
    cur.set(unitId, after);
    const w = wardPend.get(unitId);
    wardPend.delete(unitId);
    if (a === undefined || !carriesHp(a)) return;
    (a.hpFx ??= []).push({ unitId, before, after });
    if (w !== undefined) (a.wardFx ??= []).push(w);
  };
  // п17.3 (рішення власника «А. Від краю туману»; аудит PR #508): стрілець у тумані (око з
  // 13–16 клітинок) позиції не видає — трасер стартує з першої видимої клітинки лінії до
  // цілі (видимої немає — лише в клітинці цілі: її, бійця гравця, видно завжди). Пачка
  // подій — хід цілком, а units і vis — стан після неї, тож позиція стрільця — на момент
  // пострілу (`from` його першого ходу після події); у межах огляду ціль-боєць бачить
  // стрільця сама (лінія симетрична, ADR-0087) — туману немає, трасер як раніше.
  const posAt = (u: Unit, at: number): Vec2 => {
    for (let k = at + 1; k < events.length; k++) {
      const m = events[k];
      if ((m.type === 'move' || m.type === 'blink') && m.unitId === u.id) return m.from; // п63.3: стрибок — теж
    }
    return u.pos;
  };
  // п29.10: клітинка стрільця струменя чи снаряда на момент події (дія гравця — без туману)
  const jetFrom = (unitId: string, at: number): Vec2 => {
    const u = byId.get(unitId);
    return u === undefined ? { x: 0, y: 0 } : posAt(u, at);
  };
  // Т.715 (ADR-0351): кадр кидка перед вибухом гранати, хмарою шашки чи (ADR-0363) сіткою «Тенет» — лише в бійця загону
  const tossed = (unitId: string, at: number, to: Vec2): void => {
    const u = byId.get(unitId);
    if (u?.side === 'player') anims.push(makeThrowAnim(u.id, posAt(u, at), to));
  };
  // Числа вибуху — там, де вражений стояв у мить вибуху: ворог, що пережив міну, у тій самій пачці йде далі (ADR-0368 п. 20)
  const hitNums = (hits: readonly { unitId: string; damage: number }[], at: number): void => {
    for (const h of hits) {
      const u = byId.get(h.unitId);
      const p = u === undefined ? undefined : posAt(u, at);
      if (u !== undefined && p !== undefined && seenUnit(u, p)) anims.push(dmgNum(p, u.id, h.damage, at));
    }
  };
  // п17.5: тип стрільця — у трасер (ряд атласа і якір дула); удар гончака (зброя лише впритул) —
  // `melee`: риски кігтів на цілі замість кулі (рішення власника «А. Удар без трасера»).
  const typed = (a: TracerAnim, shooter: Unit): TracerAnim => {
    if (shooter.kind !== undefined) a.enemyKind = shooter.kind;
    if (shooter.kind === 'hound') a.melee = true;
    return a;
  };
  // п26.5 (аудит PR #585): targetSees — ціль бачить стрільця сама (боєць у межах огляду); бочка,
  // генератор і «Якір» (`sightless`, #1287) не бачать — трасер ворога по них з туману обрізається за видимістю клітинки стрільця, без перевірки відстані
  const tracer = (shooter: Unit, to: Vec2, hit: boolean, at: number, targetSees = true): void => {
    const p = posAt(shooter, at);
    if (shooter.side === 'player' || (targetSees && distance(p, to) <= view) || seen(p)) {
      anims.push(typed(makeTracerAnim(shooter.side, { ...p }, { ...to }, hit, shooter.id), shooter)); // #1220: не `shooter.pos` — та вже після ходу
      return;
    }
    const from = lineCells(p, to).find((c) => seen(c) || (c.x === to.x && c.y === to.y)) ?? to;
    const a = typed(makeTracerAnim(shooter.side, { ...from }, { ...to }, hit, shooter.id), shooter);
    a.fog = true;
    anims.push(a);
  };
  // #816: звук події — на старті її кадру (`sfx` кадру; AnimEngine кличе onStart). Подія без свого кадру звучить
  // з попереднім кадром; «Щит», «Оберіг», щит боса й смерть без кадру — з наступним (ядро пише їх раніше за причину)
  const sfxAt = new Map<number, number>(); // подія → кадр, заданий гілкою (смерть і її постріл чи вибух)
  // п75.4 (аудит PR #1237): подія, кадр якої сховав туман, — без звуку на чужому кадрі: рішення за журналом (`FOGGED`)
  const muted = new Set<number>();
  const uncloaks: [string, number][] = []; // «Плащ тіні» знято: боєць і номер кадру, що йде за подією
  let carry: GameEvent[] = [];
  const tagSfx = (from: number, to: number, first: number): void => {
    const a0 = itemAt(anims, first)?.kind === 'throw' ? first + 1 : first; // Т.715: замах і політ — без звуку, звук — на вибух чи хмару
    if (carry.length > 0 && a0 < anims.length) {
      const a = anims[a0]; // перенесені — на перший кадр причини (трасер, вибух), а не на смерть після нього
      a.sfx = [...carry, ...(a.sfx ?? [])];
      carry = [];
    }
    for (let k = from; k < to; k++) {
      if (muted.has(k)) continue;
      const ev = events[k];
      const own = sfxAt.get(k);
      const at = own ?? (a0 < anims.length ? a0 : undefined);
      if (at !== undefined) {
        const a = anims[at];
        (a.sfx ??= []).push(ev);
      } else if (SFX_BEFORE_CAUSE.has(ev.type) || anims.length === 0) carry.push(ev);
      else (anims[anims.length - 1].sfx ??= []).push(ev);
    }
  };
  let i = 0;
  let si0 = 0;
  let sa0 = 0;
  // ADR-0320 (Т.602): межа — число подій, не `for (;;)`; на вході в тіло i === ei, прохід бере з події i хоч одну,
  // тож події взятої пачки (рух, смерті одного стрільця, постріл зі смертю; ei < i) пропускаються
  for (const ei of events.keys()) {
    if (ei < i) continue;
    tagSfx(si0, i, sa0);
    si0 = i;
    sa0 = anims.length;
    const e = events[i];
    if (e.type === 'move') {
      const path: Vec2[] = [{ ...e.from }, { ...e.to }];
      let j = i + 1;
      while (j < events.length) {
        const m = events[j];
        if (m.type !== 'move' || m.unitId !== e.unitId) break;
        path.push({ ...m.to });
        j++;
      }
      const u = byId.get(e.unitId);
      if (u !== undefined) {
        const mv: MoveAnim = { ...makeMoveAnim(u, path, false), hp: cur.get(u.id) ?? u.hp }; // Т.218: HP на час ходу
        if (veiledAt(u, i)) mv.veiled = true; // п31.6 (284 (а))
        if (u.id === carrier && !events.some((p, k) => k > i && p.type === 'shard_pick')) mv.shard = true; // п63.3
        anims.push(mv);
      }
      i = j;
      continue;
    }
    // п43.4 (ADR-0282; 229 (г)): поява покликаного ворога — підкріплення й хвилі (видно в мить появи — `seen`),
    // виклик якоря, зграя матки; лише видимі клітинки й не невидимі юніти (туман, ADR-0006)
    if (e.type === 'reinforce' || e.type === 'anchor_call' || e.type === 'nest_call') {
      const ids = e.type === 'nest_call' ? e.spawned : [e.unitId];
      for (const id of ids) {
        const u = byId.get(id);
        if (u === undefined) continue;
        const at = e.type === 'nest_call' ? posAt(u, i) : e.pos;
        const shown = e.type === 'reinforce' && e.seen !== undefined ? e.seen : seen(at);
        if (!shown || hidden?.has(u.id) === true || veiledAt(u, i)) continue;
        anims.push(makeAppearAnim(u, at, cur.get(u.id) ?? u.hp));
      }
      i++;
      continue;
    }
    // п63.3 (Т.616, ADR-0323 п. 19): стрибок Мерехтуна — фігура зникає й проступає з розриву на новій клітинці (кадр
    // появи; «менше руху» — лише проявляється). Клітинка в тумані — без кадру: туман стрибка не видає (ADR-0006)
    if (e.type === 'blink') {
      const u = byId.get(e.unitId);
      if (u !== undefined && seenUnit(u, e.to)) {
        const a = makeAppearAnim(u, e.to, cur.get(u.id) ?? u.hp);
        if (seen(e.from)) a.from = { ...e.from }; // з туману — до кадру не видно (ADR-0006)
        anims.push(a);
      } else muted.add(i);
      i++;
      continue;
    }
    if (e.type === 'unveil' && e.own) uncloaks.push([e.unitId, anims.length]); // п75.4: далі — як подія без кадру
    if (e.type === 'ward_hit') {
      wardPend.set(e.unitId, { unitId: e.unitId, before: e.left + e.absorbed, after: e.left }); // п31.6 (284 (а))
      i++;
      continue;
    }
    if (e.type === 'ward') {
      // п31.6 (284 (а)): бульбашка виростає на видимій цілі; ціль у тумані — без кадру (її й так не видно)
      const t = byId.get(e.targetId);
      const at = t === undefined ? undefined : posAt(t, i); // ціль могла піти далі в тій самій пачці
      // аудит PR #677: на привиді, ще невидимому в мить чар, — лише впритул до бійця (кадр видав би його клітинку)
      const shown = t !== undefined && at !== undefined && seenUnit(t, at) && (!veiledAt(t, i) || veiledSeen(at, units));
      if (shown) anims.push(makeWardAnim(t.side, at, t.id, e.amount));
      else muted.add(i);
      i++;
      continue;
    }
    if (e.type === 'death') {
      const next = itemAt(events, i + 1);
      const victim = byId.get(e.unitId);
      if (next !== undefined && next.type === 'shot' && next.targetId === e.unitId) {
        const shooter = byId.get(next.shooterId);
        if (shooter !== undefined && victim !== undefined) {
          const ti = anims.length;
          tracer(shooter, victim.pos, next.hit, i + 1, !sightless(victim));
          if (next.hit) fx(ti, victim.id, -next.damage);
          sfxAt.set(i + 1, ti); // #816: постріл — на трасер, смерть — на згасання силуета
          sfxAt.set(i, anims.length);
          anims.push(makeDeathAnim(victim));
          // П14.4: число фатального пошкодження — після згасання силуета
          if (next.hit && next.damage > 0 && seen(victim.pos)) anims.push(makeDNumAnim(victim.pos, next.damage, false));
        }
        i += 2;
        continue;
      }
      // П14.4: смерті уражених вибухом — ядро логує їх РАНІШЕ за grenade
      // (цикл пошкоджень зони) — відтворюємо вибух, потім смерті і числа.
      // Т.160: граната може вбити кількох — гранату шукаємо за всією серією
      // смертей від того самого кидача (раніше — лише за наступною подією, і
      // перший загиблий згасав до вибуху).
      let g = i;
      for (; g < events.length; g++) {
        const d = events[g];
        if (d.type !== 'death' || d.killerId !== e.killerId) break;
      }
      const gr = itemAt(events, g); // п53.3: g може дійти до кінця журналу
      if (gr !== undefined && (gr.type === 'grenade' || gr.type === 'jet') && gr.unitId === e.killerId) {
        // п26.5 (аудит PR #585): вибух бочки в тумані не малюється і з загиблими — лише їхнє згасання й рахунок HP
        // п29.10 (ADR-0244): струмінь — свій кадр пари; снаряд «Грому» — дуга перед вибухом
        let bi = anims.length;
        if (gr.type === 'jet') anims.push(makeJetAnim(jetFrom(gr.unitId, g), gr.cells));
        else if ((gr.barrel !== true && gr.bomb !== true) || seen(gr.center)) {
          // п29.2: і підривник
          if (gr.shell === true) {
            anims.push(makeShellAnim(jetFrom(gr.unitId, g), gr.center));
          } else if (isTossed(gr)) tossed(gr.unitId, g, gr.center);
          bi = anims.length;
          anims.push(makeBoomAnim(gr.center, gr.barrel, trapOf(gr)));
        }
        for (const h of gr.hits) fx(bi, h.unitId, -h.damage);
        // #816: смерть серії — на згасання свого силуета (вибух — на перший кадр пари, як без смертей)
        for (let k = i; k < g; k++) {
          const v = byId.get((events[k] as Extract<GameEvent, { type: 'death' }>).unitId);
          if (v === undefined) continue;
          sfxAt.set(k, anims.length);
          anims.push(makeDeathAnim(v));
        }
        hitNums(gr.hits, g);
        i = g + 1; // events[g] — подія grenade, її вже відтворено
        continue;
      }
      if (victim !== undefined) anims.push(makeDeathAnim(victim));
      i++;
      continue;
    }
    if (e.type === 'shot') {
      const shooter = byId.get(e.shooterId);
      const target = byId.get(e.targetId);
      if (shooter !== undefined && target !== undefined) {
        const ti = anims.length;
        // п43.4 (аудит PR #810): клітинка цілі в мить пострілу (реакційний вогонь посеред ходу) — фінальна не споїлиться
        const tp = posAt(target, i);
        tracer(shooter, tp, e.hit, i, !sightless(target));
        const ta = itemAt(anims, ti);
        if (ta !== undefined && ta.kind === 'tracer') ta.targetId = target.id; // п43.4: підсвічування силуета цілі
        if (e.hit) fx(ti, target.id, -e.damage);
        // п43.4 (ADR-0282): промах — слово «промах» біля видимої цілі (туман не розкривається)
        else if (seenUnit(target, tp)) anims.push(makeMissAnim(tp));
        // П14.4: число пошкодження над ціллю — лише при влучанні з реальною
        // шкодою і лише для видимих цілей (туман не розкривається, ADR-0006)
        // п22.7 (ADR-0189): влучання з шкодою 0 — лише «Щит» (броня лишає ≥ 1) — число «щит» замість «−0»
        if (e.hit && seen(tp)) anims.push(dmgNum(tp, target.id, e.damage, i));
      }
      i++;
      continue;
    }
    if (e.type === 'barrel_shot') {
      // п26.5 (ADR-0217): постріл по бочці — трасер до бочки (влучання — вибух наступною подією grenade)
      const shooter = byId.get(e.shooterId);
      if (shooter !== undefined) tracer(shooter, e.pos, e.hit, i, false);
      i++;
      continue;
    }
    if (e.type === 'jet') {
      // п29.8 (ADR-0242): струмінь без смертей — числа шкоди; п29.10 (ADR-0244): свій кадр пари замість вибуху
      const bi = anims.length;
      anims.push(makeJetAnim(jetFrom(e.unitId, i), e.cells));
      for (const h of e.hits) fx(bi, h.unitId, -h.damage);
      for (const h of e.hits) {
        const t = byId.get(h.unitId);
        if (t !== undefined && seenUnit(t)) anims.push(dmgNum(t.pos, t.id, h.damage, i));
      }
      i++;
      continue;
    }
    if (e.type === 'voice_wave') {
      // п30.8 (ADR-0253): числа шкоди; смерті — наступними подіями (death), як після пострілу.
      // п30.9 (ADR-0254): один кадр — пурпурове кільце від Аватара (замість спалаху вибуху на кожному ураженому)
      const src = byId.get(e.unitId);
      const hit = e.hits.map((h) => byId.get(h.unitId)).filter((t): t is Unit => t !== undefined);
      if (src !== undefined && hit.length > 0) {
        const bi = anims.length;
        const wave = makeVoiceAnim(
          src.pos,
          hit.map((t) => t.pos)
        );
        if (!seenUnit(src)) wave.fog = true; // аудит PR #630: клітинку боса в тумані кільце не видає
        anims.push(wave);
        for (const h of e.hits) fx(bi, h.unitId, -h.damage);
        for (const h of e.hits) {
          const t = byId.get(h.unitId);
          if (t !== undefined && seenUnit(t)) anims.push(dmgNum(t.pos, t.id, h.damage, i));
        }
      }
      i++;
      continue;
    }
    if (e.type === 'grenade') {
      // П14.4: вибух без попередніх смертей (уражені вижили або зона порожня)
      const bi = anims.length;
      // п26.5 (ADR-0217): вибух бочки в тумані не малюється (туман не розкривається) — лише рахунок HP
      if ((e.barrel === true || e.bomb === true) && !seen(e.center)) {
        // п29.2 (ADR-0236 п. 3): вибух підривника — так само
        for (const h of e.hits) fx(bi, h.unitId, -h.damage);
        i++;
        continue;
      }
      let si = bi;
      if (e.shell === true) {
        anims.push(makeShellAnim(jetFrom(e.unitId, i), e.center)); // п29.10: дуга снаряда «Грому» перед вибухом
      } else if (isTossed(e)) tossed(e.unitId, i, e.center);
      si = anims.length;
      anims.push(makeBoomAnim(e.center, e.barrel, trapOf(e)));
      for (const h of e.hits) fx(si, h.unitId, -h.damage);
      hitNums(e.hits, i);
      i++;
      continue;
    }
    if (e.type === 'smoke') {
      // п29.10 (ADR-0244): хмара шашки наростає на своїх клітинках. Шашка гравця — на всіх (клітинку хмари видно лише
      // впритул, а набір видимості — після кидка: фільтр гасив кадр, аудит PR #619); чужа — лише на видимих
      const thrower = byId.get(e.unitId);
      const cells = thrower?.side === 'player' ? e.cells : e.cells.filter((c) => seen(c));
      if (cells.length > 0) {
        tossed(e.unitId, i, e.center);
        anims.push(makeSmokeAnim(cells));
      }
      i++;
      continue;
    }
    if (e.type === 'web') {
      // п70.3 (Т.668): тенета видно обом сторонам, як хмару шашки; нитка — лише від видимого Ткача (туман його не видає)
      const u = byId.get(e.unitId);
      const at = u === undefined ? undefined : posAt(u, i);
      // ADR-0363: «Тенета» бійця летять кидком, як граната, — без нитки Ткача
      const from = u !== undefined && at !== undefined && e.own !== true && seenUnit(u, at) ? at : undefined;
      if (e.own === true) tossed(e.unitId, i, e.center);
      anims.push(makeWebAnim('cast', e.cells, { by: e.unitId, own: e.own, from }));
      i++;
      continue;
    }
    if (e.type === 'web_caught') {
      const u = byId.get(e.unitId);
      // хто застряг того самого ходу — одним кадром, а не по черзі (аудит PR #1147)
      const last = anims.at(-1);
      // п75.3: ворог у тенетах бійця — лише видимий загонові: туман і невидимість його не видають (ADR-0006)
      const shown = u !== undefined && (e.own !== true || (seenUnit(u, posAt(u, i)) && !veiledAt(u, i)));
      // аудит PR #1237: лише з кадром застряглих тієї самої сітки — не з кінцем чи кидком чужої
      const same = last?.kind === 'web' && last.phase === 'caught' && last.own === e.own;
      if (!shown) muted.add(i);
      else if (events[i - 1]?.type === 'web_caught' && same) last.cells.push({ ...posAt(u, i) });
      else anims.push(makeWebAnim('caught', [posAt(u, i)], { own: e.own }));
      i++;
      continue;
    }
    if (e.type === 'web_end') {
      anims.push(makeWebAnim('end', e.cells, { own: e.own }));
      i++;
      continue;
    }
    if (e.type === 'skylark' || e.type === 'skylark_end') {
      const by = e.type === 'skylark' ? byId.get(e.unitId) : undefined;
      const beam = anims.at(-1); // трасер, що влучив, — перед подією кінця
      const shot =
        e.type === 'skylark_end' && e.shot === true ? { from: beam?.kind === 'tracer' ? { ...beam.from } : { ...e.pos } } : undefined;
      anims.push(makeSkylarkAnim(e.pos, by && { by: by.id, from: posAt(by, i) }, shot));
      if (e.type === 'skylark_end') ended++;
      i++;
      continue;
    }
    if (e.type === 'rift_sight' || e.type === 'rift_sight_end') {
      // ADR-0379 п. 13: знак гравець бачить завжди, і в тумані; самого заклинача кадр не видає
      anims.push(makeSightAnim(e.pos, e.type === 'rift_sight' ? { by: e.unitId } : e.shot ? { shot: e.shot } : {}));
      i++;
      continue;
    }
    if (e.type === 'mole') {
      const u = byId.get(e.unitId);
      anims.push(makeTrapAnim('mole', e.pos, u && { from: { ...posAt(u, i) } }));
      i++;
      continue;
    }
    if (e.type === 'mole_lost' || e.type === 'trap_seen' || e.type === 'trap_cleared') {
      const gone = e.type === 'trap_seen' ? {} : { gone: true as const };
      anims.push(makeTrapAnim(e.type === 'mole_lost' ? 'mole' : 'rift', e.pos, gone));
      i++;
      continue;
    }
    if (e.type === 'rift_known') {
      anims.push(makeRiftKnownAnim(e.fake));
      i++;
      continue;
    }
    if (e.type === 'relay_link' || e.type === 'relay_lost') {
      if (relayZone.length > 0) anims.push(makeRelayAnim(relayZone, e.type === 'relay_lost'));
      i++;
      continue;
    }
    if (e.type === 'jam') {
      // п29.10: хвиля глушника від бійця; іскри — лише на видимих заглушених
      const u = byId.get(e.unitId);
      const at = u === undefined ? undefined : posAt(u, i);
      if (at !== undefined && (u?.side === 'player' || seen(at))) {
        const targets = e.targets.flatMap((id) => {
          const t = byId.get(id);
          return t !== undefined && seenUnit(t) ? [t.pos] : [];
        });
        anims.push(makeJamAnim(at, JAM_RADIUS, targets));
      }
      i++;
      continue;
    }
    if (e.type === 'field_aid') {
      // п27.6 (168 (а)): «Польова допомога» — кадр ролі і «+N» на видимій цілі; рахунок HP — на «+N» (Т.218)
      const t = byId.get(e.targetId);
      if (t !== undefined && seen(t.pos)) anims.push(makeRoleAnim('aid', t.pos));
      const hi = anims.length;
      if (t !== undefined && e.healed > 0 && seen(t.pos)) anims.push(makeDNumAnim(t.pos, e.healed, true));
      fx(hi, e.targetId, e.healed);
      i++;
      continue;
    }
    if (e.type === 'dash') {
      // п27.6 (168 (а)): «Ривок» — риски швидкості довкола бійця (дія гравця — боєць видимий)
      const u = byId.get(e.unitId);
      if (u !== undefined) anims.push(makeRoleAnim('dash', posAt(u, i)));
      i++;
      continue;
    }
    if (e.type === 'precise_shot') {
      // п27.6 (168 (а)): «Точний постріл» — приціл на цілі перед трасером наступної події shot
      const t = byId.get(e.targetId);
      if (t !== undefined && seen(t.pos)) anims.push(makeRoleAnim('precise', t.pos));
      i++;
      continue;
    }
    if (e.type === 'heal' || e.type === 'mend') {
      // п29.3 (ADR-0237 п. 5): лікування заклинача — так само
      // П14.4: зцілення — зелене «+N» над ціллю (лише видима ціль)
      const t = byId.get(e.targetId);
      const hi = anims.length;
      if (t !== undefined && e.healed > 0 && seenUnit(t)) anims.push(makeDNumAnim(t.pos, e.healed, true));
      if (e.type === 'mend' && (t === undefined || !seenUnit(t))) muted.add(i);
      fx(hi, e.targetId, e.healed); // кадр — «+N»; без нього (туман) — лише рахунок, не чужий кадр (аудит PR #534)
      i++;
      continue;
    }
    if (e.type === 'overwatch' && e.armed) {
      const u = byId.get(e.unitId);
      // п17.5 (кандидат 178 д): спалах дозору ворога в тумані не малюється — позиція на момент
      // події (`posAt`: ворог міг піти після), і кільце стоїть там, де він узяв дозор
      if (u !== undefined) {
        const p = posAt(u, i);
        if (u.side === 'player' || seenUnit(u, p)) anims.push({ ...makeOwFlashAnim(u), at: { ...p } });
      }
    }
    i++; // turn — не анімується; overwatch(armed:false) ядра не логує
  }
  tagSfx(si0, i, sa0);
  if (carry.length > 0 && anims.length > 0) (anims[anims.length - 1].sfx ??= []).push(...carry);
  for (const [id, k] of uncloaks) {
    const a = itemAt(anims, k);
    if (a !== undefined) a.uncloak = id;
  }
  return anims;
}

// Т.129 (ADR-0118): колір і форма шолома бійця — за id ростера назавжди
// ('s1' → 0, 's7' → 6): шість кольорів × три форми шолома = 18 комбінацій;
// сьомий і далі завербовані — повтор кольору з іншою формою. Палітра відмінна
// від бірюзи своїх, пурпуру Розриву і бурштину головної дії (ADR-0064, ADR-0115).
export const FIGHTER_COLORS = ['#8ee35b', '#5b9bff', '#f5e050', '#ff8a5c', '#b58cff', '#f2f5fa'] as const;
export const ALIEN_RING = '#ff2e88'; // кільце ворогів — пурпур Розриву (ADR-0064)
// п17.2 (ADR-0149 п. 4, 15; рішення власника «Б. Контраст»): тип ворога видно кільцем кольору
// типу; демон — пурпур, як раніше; три нові кольори не збігаються з шістьма кольорами бійців.
// п17.5 (ADR-0152; рішення власника «Б. Без літери»): тимчасову літеру типу прибрано — тип видно
// з малюнка свого ряду атласа.
export const ENEMY_LOOK: Record<EnemyKind, { ring: string }> = {
  demon: { ring: ALIEN_RING },
  hound: { ring: '#ff3b30' },
  golem: { ring: '#8fa3b8' },
  eye: { ring: '#2ee6d6' },
  swarm: { ring: '#b8f03c' }, // п29.2 (ADR-0236 п. 5): кислотно-зелене — трутень
  bomber: { ring: '#ff9a1f' }, // п29.2: помаранчеве — підривник
  shadow: { ring: '#7a6cff' }, // п29.3 (ADR-0237 п. 6): індиго — привид
  caster: { ring: '#e86bff' }, // п29.3: орхідея — заклинач
  queen: { ring: '#ffd23f' }, // п29.5 (ADR-0239): боси — золоте кільце (і рамка боса, BOSS_FRAME)
  warden: { ring: '#ffd23f' },
  avatar: { ring: '#ffd23f' }, // п30.8 (ADR-0253): третій бос — те саме золото
  cultist: { ring: '#9b5cff' }, // п36.7 (ADR-0270 п. 8): фіолет культу
  weaver: { ring: '#ffb0d8' }, // п70.4 (Т.669, ADR-0333 п. 7): блідо-рожеве; колір тенет не взято — на полі як білий боєць
  blinker: { ring: '#3ec5ff' }, // п63.4 (Т.617, ADR-0323 п. 7): блакить розряду — між бірюзою ока й синім бійця
};
// п29.5 (ADR-0239): рамка боса на полі — подвійне кільце кольору боса (до аркушів п29.6)
export const BOSS_FRAME = '#ffd23f';
// п29.2 (ADR-0236 п. 5, рішення власника «Чинні кадри»): до аркушів п29.6 новий тип малювався кадрами чинного.
// п29.6 (ADR-0240): у кожного типу — свої кадри атласа, якір дула й бюст з аркушів Gemini; LOOK_AS — чий вигляд
// бере тип (ряд атласа, якір, портрет). Тип без сирця аркуша — рядок з чинним типом, як до п29.6.
export const LOOK_AS: Readonly<Record<EnemyKind, EnemyKind>> = {
  demon: 'demon',
  hound: 'hound',
  golem: 'golem',
  eye: 'eye',
  swarm: 'swarm',
  bomber: 'bomber',
  shadow: 'shadow', // п29.3 (ADR-0237 п. 6): привид напівпрозорий (SHADOW_ALPHA) і зі своїми кадрами
  caster: 'caster',
  queen: 'queen',
  warden: 'warden',
  avatar: 'avatar', // п30.9 (ADR-0254): свої кадри й бюст (до п30.9 — Вартового, ADR-0253)
  weaver: 'weaver', // п70.4 (Т.669, ADR-0333 п. 7): свої кадри й бюсти з аркушів Gemini (до п70.4 — заклинача)
  blinker: 'blinker', // п63.4 (Т.617, ADR-0323 п. 7): свої кадри й бюст з аркушів Gemini (до п63.4 — привида)
  cultist: 'cultist', // п36.8 (Т.374, ADR-0270 п. 7): свої кадри й бюст з аркушів Gemini (до п36.8 — привида)
};
// п29.6 (ADR-0240): ряд бюста ворога (assets/enemy-portraits.png) — порядок ENEMY_ORDER, далі боси
// п30.9 (ADR-0254): ряд 10 — бюст Аватара Голосу (явний перелік, урок 294 (е))
// п36.8 (Т.374): ряд 11 — бюст «Культиста»
// п63.2 (ADR-0323 п. 18): явний перелік — «Мерехтун» у кінці ENEMY_ORDER не зсуває ряди босів і культиста;
// п63.4 (Т.617): ряд 12 — бюст «Мерехтуна»; п70.4 (Т.669): ряд 13 — бюсти «Ткача»
export const FACE_ORDER: readonly EnemyKind[] = [
  'demon',
  'hound',
  'golem',
  'eye',
  'swarm',
  'bomber',
  'shadow',
  'caster',
  'queen',
  'warden',
  'avatar',
  'cultist',
  'blinker',
  'weaver',
];
// п29.3: прозорість привида на полі (лише видимого — невидимий не малюється)
export const SHADOW_ALPHA = 0.6;
export const HELMET_SHAPES = 3;
// Геометрія кільця під ногами (src/render.ts і гейт e2e — одне місце правди):
// еліпс 34 × 12 px, як на аркуші, який схвалив власник (Т.129); центр нижче
// центру клітинки, нижні дужки рамки вибору малюються поверх кільця.
export const RING_RX = 17;
export const RING_RY = 6;
export const RING_DY = 16;

export interface FighterLook {
  index: number; // порядковий номер у ростері від 0
  color: string;
  shape: number; // 0..HELMET_SHAPES-1
}

// п18.4 (ADR-0156): турель бази (id 't1', 't2'; п25.5 — до 't4' з турелями постів) — сіре кільце; сірий не збігається з кольорами
// бійців і типів ворогів. п18.5 (ADR-0157): силует турелі — кодом (drawTurretSprite у render.ts); п39.5 (ADR-0276) — кадр Gemini.
export const TURRET_RING = '#9aa1ab';

// п22.6 (ADR-0188): колір виводку — аура під ворогом, кільце бюста в меню і вінець чемпіона;
// кольори — з палітри «неон + латунь» (docs/design/setting.md): «Попіл» — бурштин, «Іржа» — мідь,
// «Тінь» — фіолет глітчу.
export const BROOD_COLORS: Readonly<Record<BroodId, string>> = { ash: '#FFB454', rust: '#B87333', shadow: '#8A2BE2' };
export const AURA_ALPHA = 0.35; // аура — напівпрозорий еліпс ширший за кільце (без градієнта, як тінь)
// Вінець чемпіона над головою: три зубці шириною CROWN_W, висотою CROWN_H, верх — CROWN_DY над центром клітинки.
export const CROWN_W = 14;
export const CROWN_H = 8;
export const CROWN_DY = 30;

export function fighterLook(id: string): FighterLook {
  if (/^t\d+$/.test(id)) return { index: 0, color: TURRET_RING, shape: 0 };
  const m = /^s(\d+)$/.exec(id);
  const index = m ? Math.max(0, Number(m[1]) - 1) : 0;
  const n = FIGHTER_COLORS.length;
  return { index, color: FIGHTER_COLORS[index % n], shape: Math.floor(index / n) % HELMET_SHAPES };
}

// --- Т.132 (ADR-0121): поле бою й анімація «Сміливіше» ---
// Геометрія бійця на полі (src/render.ts, ambient-шар і тести — одне місце правди):
// кадр атласа 96 × 96 малюється 68 × 68 (рішення власника, варіант «В/Г»), низ фігури
// (рядок 93 кадру) стоїть на UNIT_FEET_DY нижче центру клітинки — ноги на місці, фігура
// росте вгору в межах своєї клітинки; смуга HP — під ногами, у нижньому краї клітинки.
export const UNIT_DRAW = 68; // сторона кадру на полі, px (було 44)
export const ATLAS_FEET_ROW = 93; // рядок кадру 96 px, де стоять ноги
export const UNIT_FEET_DY = 19; // низ фігури — на 19 px нижче центру клітинки
// п43.5 (Т.430, ADR-0282; фідбек власника 10.12.2026 «напрям пострілу має трохи некоректний вигляд»): корпус фігури —
// на 13 px вище центру клітинки (кадр 96 px від рядка ≈ 6 до ніг 93, середина ≈ 49 → 68 px кадру). Дуло бічного кадру —
// на 12–15 px вище центру (MUZZLE_ANCHOR у src/render.ts), тож куля в центр клітинки летіла косо в ноги цілі.
export const UNIT_TORSO_DY = 13;
export const HP_BAR_W = 34; // смуга HP під ногами — ширина кільця
export const HP_BAR_H = 3;
export const HP_BAR_Y = 20; // верх смуги — 20 px нижче центру; з підкладкою 19..24 — у межах клітинки
export const RECOIL_PX = 3; // віддача стрільця на початку пострілу, px
export const SPARKS = 10; // іскор влучання (≤ 12, як частинок вибуху — П14.4)
export const DISSOLVE_STRIP = 3; // висота смуги розчинення, px
export const BREATH_SCALE = 0.03; // «дихання» — стискання фігури по висоті від ніг, частка

// Верхній лівий кут кадру на полі для центру клітинки (cx, cy).
export function unitFrameOrigin(cx: number, cy: number): { x: number; y: number } {
  return {
    x: Math.round(cx - UNIT_DRAW / 2),
    y: Math.round(cy + UNIT_FEET_DY - (UNIT_DRAW * ATLAS_FEET_ROW) / 96),
  };
}

// Віддача на кадрі трасера: перша чверть польоту кулі — RECOIL_PX, друга — 1 px, далі 0.
// share — частка трасера в тривалості анімації (TRACER_MS / dur).
export function recoilPx(t: number, share: number): number {
  if (t <= 0 || share <= 0) return 0;
  const f = t / share;
  return f < 0.25 ? RECOIL_PX : f < 0.5 ? 1 : 0;
}

// Іскра влучання i з SPARKS: кут — рівномірно по колу зі зсувом за клітинкою цілі
// (без RNG, ADR-0003), відліт ease-out до 22 px і падіння (+10 px · f²).
export function sparkOffset(at: Vec2, i: number, f: number): { dx: number; dy: number } {
  if (f <= 0) return { dx: 0, dy: 0 };
  const ang = (i / SPARKS) * Math.PI * 2 + (cellHash(at.x, at.y) % 60) / 100;
  const reach = (i % 3 === 0 ? 14 : 22) * (1 - (1 - f) * (1 - f));
  return { dx: Math.round(Math.cos(ang) * reach) + 0, dy: Math.round(Math.sin(ang) * reach * 0.8 + 10 * f * f) + 0 };
}

// Розчинення загиблого: смуга k (зверху вниз) зникає, щойно прогрес t перейшов її поріг
// 0..1 — поріг за хешем номера смуги, тож кадр розсипається нерівно, але детерміновано.
export function dissolveKept(k: number, t: number): boolean {
  if (t <= 0) return true;
  return ((k * 37) % 11) / 11 >= t;
}
