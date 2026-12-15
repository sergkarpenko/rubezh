// src/render.ts — шар відображення (ADR-0010/0029/0031, П6.7/П6.8/П6.12/П6.13):
// піксель-арт спрайти Canvas 2D + кадри анімаційного шару + нічна палітра
// бойовища (терен з хеш-варіацією, тонка сітка, м'який край туману, тряска).
// пR.3 (ADR-0038): чисті дані (матриці, палітри, типи) — src/core/sprites.ts,
// чиста логіка кадрів/анімацій (AnimEngine, анімації, палітра терену) —
// src/core/render-core.ts; тут — лише розгортання в offscreen-канвас
// і Canvas-виклики. Спрайти розгортаються ліниво в offscreen-канвас
// низької роздільності з кешем і малюються drawImage з nearest-neighbor
// (imageSmoothingEnabled = false) у ціле кратному масштабі — крайові пікселі
// без розмиття. Кадри ходьби — окремі матриці, чергуються у анімації руху.
// Чисті функції малювання: без DOM-стану і без RNG (ADR-0002/0003 — ядро не зачіпається);
// експортовані для юніт-тестів (мок-контекст записує виклики).
// П6.8 (ADR-0029): анімація — суто візуальний шар. Дії ядра застосовуються миттєво,
// анімація лише відтворює результат поверх фактичного стану: лог бою
// байт-у-байт незмінний, RNG не викликається, туман (видимість) вирішує викликаюч.

import { entryOf } from './core/lookup';
import {
  ENEMY_LOOK,
  BOSS_FRAME,
  LOOK_AS,
  SHADOW_ALPHA,
  RING_DY,
  RING_RX,
  RING_RY,
  AURA_ALPHA,
  CROWN_DY,
  CROWN_H,
  CROWN_W,
  BREATH_SCALE,
  DISSOLVE_STRIP,
  HP_BAR_H,
  HP_BAR_W,
  HP_BAR_Y,
  SPARKS,
  UNIT_DRAW,
  dissolveKept,
  recoilPx,
  sparkOffset,
  tracerShare,
  unitFrameOrigin,
  BOOM_PARTICLES,
  fighterLook,
  fogBorderSegments,
  fogHatchStep,
  PATH_LABEL_CHAR_W,
  pathLabelBox,
  type LabelArea,
  pathLabelScale,
  zoneOutlineSegments,
  GEO_ICON_CELL,
  GEO_ICON_ORDER,
  GEO_ICON_PX,
  animT,
  boomParticleOffset,
  cellHash,
  geoIsLand,
  GEO_LAND_ROWS,
  hasVisibleNeighbor,
  moveAnimPos,
  moveFacing,
  UNIT_TORSO_DY,
  terrainShade,
  visibleKeys,
  wallQuads,
  type Anim,
  type RoleAnim,
  type WardAnim,
  type AppearAnim,
  BROOD_COLORS,
  APPEAR_SPARKS,
  appearRift,
  appearReveal,
  appearSparkOffset,
  type GeoIcon,
  type TerrainCell,
  type UnitFigure,
} from './core/render-core';
// П14.5: розмір світу для замикання скан-зони по X (куля; як RADAR_RANGE у geo.ts).
import { WORLD_W } from './core/geo';
import { grenadeZone } from './core/combat';
import type { EnemyKind } from './core/enemies';
import { INCIDENT_TYPES, type IncidentType } from './core/incidents';
import {
  ALIEN_STAND,
  ALIEN_STEP,
  BASE_SPRITE,
  FIGHTER_SPRITE,
  OW_BOLT,
  SOLDIER_STAND,
  SOLDIER_STEP,
  SPRITE_SCALE,
  PROBE_HARVESTER_SPRITE,
  PROBE_LANDED_SPRITE,
  PROBE_SCOUT_SPRITE,
  type BaseSprite,
  type FighterSprite,
  type PixelSprite,
  type UnitSprite,
  type ProbeSprite,
} from './core/sprites';
import unitAtlasUrl from '../assets/units-atlas.png';
import metroBgUrl from '../assets/metro-bg.webp';
import metroTilesUrl from '../assets/metro-tiles.png';
import geoMapUrl from '../assets/geo-map.webp';
import geoLights1Url from '../assets/geo-lights-1.webp';
import geoLights2Url from '../assets/geo-lights-2.webp';
import geoLights3Url from '../assets/geo-lights-3.webp';
import radarTowerUrl from '../assets/radar-tower.png';
import geoIconsUrl from '../assets/geo-icons.png';
import geoNodeDawnUrl from '../assets/geo-node-dawn.png';
import geoNodeBrassUrl from '../assets/geo-node-brass.png';
import lowCoverUrl from '../assets/low-cover.png';
import missionObjectsUrl from '../assets/mission-objects.png';
import turretDawnUrl from '../assets/turret-dawn.png';
import turretBrassUrl from '../assets/turret-brass.png';
import incidentIconsUrl from '../assets/incident-icons.png';
import districtTilesUrl from '../assets/district-tiles.png';
import floorWestUrl from '../assets/district-floor-west.webp';
import floorNorthUrl from '../assets/district-floor-north.webp';
import floorEastUrl from '../assets/district-floor-east.webp';
import floorSouthUrl from '../assets/district-floor-south.webp';
import baseTilesUrl from '../assets/base-tiles.png';
import beyondTilesUrl from '../assets/beyond-tiles.png';
import beyondFloorUrl from '../assets/beyond-floor.webp';
import baseFloorUrl from '../assets/base-floor.webp';
import { baseCellKind } from './core/base-map';
import type { RegionId } from './core/regions';
import { paintDaylight } from './ui/daylight';
import { CANVAS_PALETTES, type CanvasPalette, type ThemeId } from './core/canvas-palette';

// П12.7: рамка вибору (#9adfff) і пульс сенсорної сітки (#00e5ff) — гама ціану «Рубіжу» (ADR-0064);
// п31.2 (ADR-0261 п. 2): ці й інші кольори ліній, підсвіток, туману й тла — з палітри канви теми (pal нижче)
const PROBE_SOFT_ALPHA = 0.85;

// --- п31.2 (ADR-0261 п. 2): палітра канви за темою ---
// Тема — вибір гравця поза сейвом (src/ui/theme.ts); шар відображення ставить її сюди (onApply), рендер поля бою
// й мапи читає кольори з pal. Типово — «Неон + латунь» (кольори як до п31.2): тести без теми малюють як раніше.
let pal: CanvasPalette = CANVAS_PALETTES.neon;
export function setCanvasTheme(id: ThemeId): void {
  pal = CANVAS_PALETTES[id];
}
export function canvasPalette(): CanvasPalette {
  return pal;
}
function themeOf(p: CanvasPalette): ThemeId {
  return p === CANVAS_PALETTES.dawn ? 'dawn' : p === CANVAS_PALETTES.brass ? 'brass' : 'neon';
}

// --- П6.12 (ADR-0031): піксель-арт — offscreen-канваси ---

// Offscreen-канвас, структурно сумісний із HTMLCanvasElement. Фабрика
// ін'єктується (браузер: document.createElement; тести: мок) — render.ts
// не знає DOM-глобалів (той самий патерн, що й планувальник AnimEngine, ADR-0029).
export interface OffscreenCanvasLike {
  width: number;
  height: number;
  getContext(type: '2d'): CanvasRenderingContext2D | null;
}
export type MakeOffscreen = (w: number, h: number) => OffscreenCanvasLike;

let makeOffscreen: MakeOffscreen | null = null;

// Ініціалізація піксельного рушія: реєструє фабрику offscreen-канвасів і
// скидає кеш (тестовий код передає свій мок на кожен тест).
export function initPixelSprites(make: MakeOffscreen): void {
  makeOffscreen = make;
  spriteCache.clear();
}

// Кеш розгорнутих спрайтів: матриця → offscreen-канвас (ліниво, один раз на
// спрайт — ADR-0031). Ключ — сам об'єкт матриці (константи модуля, стабільні).
const spriteCache = new Map<PixelSprite, { img: CanvasImageSource; w: number; h: number }>();

// Розгортання матриці в offscreen-канвас 1 піксель на клітинку (детерміновано,
// без RNG — ADR-0003; помилка явно краще за мовчки порожній кадр).
function rasterSprite(def: PixelSprite): { img: CanvasImageSource; w: number; h: number } {
  const cached = spriteCache.get(def);
  if (cached !== undefined) return cached;
  if (makeOffscreen === null) {
    throw new Error('Піксельний рушій не ініціалізований — виклич initPixelSprites (ADR-0031)');
  }
  const h = def.rows.length;
  const w = def.rows[0]?.length ?? 0;
  const cv = makeOffscreen(w, h);
  const g = cv.getContext('2d');
  if (g === null) throw new Error('Offscreen-канвас без 2d-контексту (ADR-0031)');
  for (let y = 0; y < h; y++) {
    const row = def.rows[y] ?? '';
    for (let x = 0; x < row.length; x++) {
      const color = entryOf(def.palette, row.charAt(x)); // п53.3: символ поза палітрою — прозора клітинка
      if (color !== undefined) {
        g.fillStyle = color;
        g.fillRect(x, y, 1, 1); // один піксель матриці
      }
    }
  }
  const built = { img: cv as unknown as CanvasImageSource, w, h };
  spriteCache.set(def, built);
  return built;
}

// Малювання розгорнутого спрайта: nearest-neighbor (без розмиття крайових
// пікселів — ADR-0031), позиція — цілі пікселі (Math.round).
function drawPixelSprite(ctx: CanvasRenderingContext2D, def: PixelSprite, cx: number, cy: number, scale: number): void {
  const s = rasterSprite(def);
  const w = s.w * scale;
  const h = s.h * scale;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(s.img, Math.round(cx - w / 2), Math.round(cy - h / 2), w, h);
}

// --- П14.2/П14.3 (ADR-0072): атлас спрайтів юнітів бою — згенеровані кадри ---
// Джерело — assets/units-atlas.png: з п17.5 (ADR-0152) 480 × 480 — сітка 5 × 5 кадрів 96 × 96, з п21.6
// (ADR-0180) 672 × 480 — ще два стовпці пострілу вгору / вниз (ATLAS_AIM_COL)
// (до п17.5 — 480 × 192, 5 × 2), порядок колонок idle → walk1 → walk2 → fire → death; ряди —
// оперативник, демон, гончак, голем, око (ATLAS_ROW); з п29.6 (ADR-0240) — 672 × 1056, ряди 5–10 нових типів Фази 29. П14.3: walk2 — окремий кадр (фідбек П14.2, константи кадрів
// 0/1/2/3/4); план — джерело правди чисел (style-references.md, Фаза 14).
// Т.133 (ADR-0122): кадри «мальовані» (аркуші Gemini, плавна альфа), геометрія та сама;
// стиль, промпти й конвертер — style-references.md, розділ «Т.133».
// Т.132 (ADR-0121): кадр 96 × 96 малюється 68 × 68 зі згладжуванням (масштаб не цілий),
// ноги — на UNIT_FEET_DY нижче центру клітинки, фігура росте вгору в межах клітинки
// (було 44 × 44 nearest-neighbor, ADR-0068); геометрія — UNIT_DRAW і unitFrameOrigin у ядрі.
export const ATLAS_FRAME = 96; // кадр атласу, px
export const ATLAS_UNIT = UNIT_DRAW; // сторона кадру на полі (Т.132: 68)
// п29.6 (ADR-0240): розмір атласа — 7 стовпців × 11 рядів (запасний шар бюста в меню на ворогові); п30.9 (ADR-0254) — 12 рядів;
// п31.5 (Т.330, ADR-0261 п. 6) — 13: ряд 12 — цивільний (CIVILIAN_ATLAS_ROW); п31.6 (Т.331) — 14: ряд 13 — техномант;
// п36.8 (Т.374) — 15: ряд 14 — «Культист»
export const UNIT_ATLAS_W = ATLAS_FRAME * 7;
export const UNIT_ATLAS_H = ATLAS_FRAME * 15;
// п31.5 (Т.330): цивільний «Порятунку» з аркуша Gemini (`scripts/assets/convert_p31_t330.py`) — натив праворуч, як оперативник;
// стовпці 0–2 — стоїть і крок, 3 — пригнувся (поза вогню, цивільний не стріляє), 4 — лежить. Без атласа — кодом.
export const CIVILIAN_ATLAS_ROW = 12;
// п31.6 (Т.331, ADR-0261 п. 6; 280 (е)): техномант «Ескорту» без статичного кадру — ряд з аркуша Gemini
// (`scripts/assets/convert_p31_t331.py`), розклад стовпців — як у цивільного. Без атласа — кадр аркуша місій, далі кодом.
export const TECHNOMANCER_ATLAS_ROW = 13;

export type UnitPose = 'idle' | 'walk' | 'fire' | 'death';

// Колонка атласа за позою: walk1 — кол. 1; walk2 (крок іншою ногою) — кол. 2
// (П14.3: окремий кадр, дубль walk1 у П14.2 замінено).
export const ATLAS_POSE_COL: Readonly<Record<UnitPose, number>> = {
  idle: 0,
  walk: 1,
  fire: 3,
  death: 4,
};
export const ATLAS_WALK2_COL = 2;

// п21.6 (ADR-0180; Supersedes ADR-0171 — промінь з центру на крутих): атлас 672 × 480 — стовпці 5 і 6:
// «постріл угору» і «постріл униз» (аркуші Gemini, `scripts/assets/convert_aim_t224.py`). Кадр бере
// стрілець, чия ціль круто вгорі / внизу (steepShot); вигляди без кадрів (гончак — удар упритул,
// турель — силует кодом) лишають бічний кадр і промінь з центру бійця (ADR-0171); голем і око — з Т.226
// (ADR-0184), до того — з центру за рішенням власника «Два зараз, два пізніше».
export type ShotAim = 'up' | 'down';
export const ATLAS_AIM_COL: Readonly<Record<ShotAim, number>> = { up: 5, down: 6 };

// Фідбек власника 2026-10-22 (юніт-атласи Gemini, PR #241): трасер бою стартує з ДУЛА
// стрільця, а не з центру клітинки. Т.132 (ADR-0121): якір — координати дулового спалаху
// в просторі кадру 96 × 96 fire у НАТИВНІЙ орієнтації (солдат вправо, демон вліво),
// виміряні по атласу скриптом конвертації (Т.133: `scripts/assets/units-t133-report.json`, поле muzzle);
// дзеркалення — x → 96 − x. Підказку
// передає ЛИШЕ бойовище (battle.ts); трасер перехоплення на геосцені — від центру.
// п17.5 (ADR-0152): атлас п'яти рядів — якір дула за типом ворога (`alien` — демон),
// поле muzzle звіту `scripts/assets/units-t194-report.json`; у гончака — край риски удару
// (трасера немає, якір лишається для повноти).
export const MUZZLE_ANCHOR: Readonly<Record<'player' | 'alien' | Exclude<EnemyKind, 'demon'>, { x: number; y: number }>> = {
  player: { x: 78, y: 45 }, // дуловий спалах АР-14 «Гарт» — правий край кадру fire (Т.134: нові аркуші)
  alien: { x: 4, y: 49 }, // дуло гармати демона — лівий край кадру fire (п17.5: новий аркуш)
  hound: { x: 14, y: 56 }, // край риски кігтів
  golem: { x: 10, y: 52 }, // дуло гармати-руки (п21.5, ADR-0179: латунний голем, `enemies-t223-report.json`)
  eye: { x: 26, y: 64 }, // кінець променя зі зіниці
  // п29.6 (ADR-0240): поле muzzle звіту `scripts/assets/p29-t293-report.json`
  swarm: { x: 40, y: 91 }, // кінчик жала трутня (жовта іскра, аудит PR #615)
  bomber: { x: 3, y: 55 }, // спалах заряду підривника (вибух упритул — трасера немає)
  shadow: { x: 12, y: 44 }, // дуло довгої гвинтівки привида
  caster: { x: 10, y: 48 }, // іскри руни-фокуса заклинача
  queen: { x: 35, y: 24 }, // кінчик жала на хвості матки над головою (аудит PR #615: не лапа)
  warden: { x: 2, y: 44 }, // край променя з кристала Вартового
  avatar: { x: 3, y: 40 }, // п31.5 (Т.330): Аватар на ногах — край променя з кристала (`p31-t330-report.json`)
  cultist: { x: 5, y: 46 }, // п36.8 (Т.374): кристал жезла культиста (`p36-t374-report.json`)
};

// п21.6 (ADR-0180): якір дула кадрів «угору» / «униз» у НАТИВНІЙ орієнтації (поле muzzle звіту
// `scripts/assets/aim-t224-report.json`); вигляд без запису — кадрів немає (гончак — удар упритул).
// Т.226 (ADR-0184): голем і око — з аркушів Gemini 28.11.2026.
export const MUZZLE_AIM: Readonly<Partial<Record<keyof typeof MUZZLE_ANCHOR, Readonly<Record<ShotAim, { x: number; y: number }>>>>> = {
  // п31.5 (Т.330; 214 (б), 218 (б)): кадри «униз» оперативника й демона — ствол майже вертикально (аркуші Gemini 05.12.2026)
  player: { up: { x: 76, y: 26 }, down: { x: 67, y: 86 } }, // кінчик бластера «Гарт» — угору-праворуч / униз біля носків
  alien: { up: { x: 17, y: 12 }, down: { x: 38, y: 84 } }, // дуло гармати демона — угору-ліворуч / униз біля носків
  golem: { up: { x: 18, y: 24 }, down: { x: 26, y: 85 } }, // дуло гармати-руки голема — угору-ліворуч / униз-ліворуч
  eye: { up: { x: 32, y: 53 }, down: { x: 31, y: 88 } }, // кінець променя зі зіниці — угору-ліворуч / униз-ліворуч
  // п29.6 (ADR-0240): поле aim звіту `scripts/assets/p29-t293-report.json`; підривник — без кадрів (вибух упритул)
  swarm: { up: { x: 37, y: 81 }, down: { x: 42, y: 88 } },
  shadow: { up: { x: 22, y: 27 }, down: { x: 22, y: 83 } },
  caster: { up: { x: 20, y: 17 }, down: { x: 17, y: 91 } },
  queen: { up: { x: 44, y: 41 }, down: { x: 28, y: 91 } },
  warden: { up: { x: 12, y: 7 }, down: { x: 13, y: 91 } },
  // п34.3 (Т.352, ADR-0267 В1): кадри з аркуша Gemini в одному чаті з кадрами ходу Т.330 — поле avatarAim звіту `p34-t352-report.json`;
  // «униз» — п38.2 (Т.386, ADR-0275 п. 2): промінь майже вертикально, поле avatarDown звіту `p38-t386-report.json`
  avatar: { up: { x: 17, y: 12 }, down: { x: 39, y: 91 } },
  // п36.8 (Т.374, ADR-0270 п. 7): кристал жезла культиста — поле cultist.aim звіту `p36-t374-report.json`
  cultist: { up: { x: 15, y: 22 }, down: { x: 15, y: 74 } },
};

// п17.5: ряд атласа за типом ворога (ряд 0 — оперативник); без типу — демон.
// п29.6 (ADR-0240): атлас 672 × 1056 — ряди 5–10 нових типів Фази 29 з аркушів Gemini (`convert_p29_t293.py`);
// малюється ряд вигляду (LOOK_AS) — тип без своїх кадрів бере ряд чинного.
export const ATLAS_ROW: Readonly<Record<EnemyKind, number>> = {
  demon: 1,
  hound: 2,
  golem: 3,
  eye: 4,
  swarm: 5,
  bomber: 6,
  shadow: 7,
  caster: 8,
  queen: 9,
  warden: 10,
  avatar: 11, // п30.9 (ADR-0254): свій ряд з аркуша Gemini (`convert_p30_t308.py`)
  cultist: 14, // п36.8 (Т.374, ADR-0270 п. 7): свій ряд з аркуша Gemini (`convert_p36_t374.py`)
};
export function atlasRowOf(kind: EnemyKind | undefined): number {
  return ATLAS_ROW[LOOK_AS[kind ?? 'demon']];
}

function muzzleKey(side: 'player' | 'alien', kind?: EnemyKind): keyof typeof MUZZLE_ANCHOR {
  const look = kind === undefined ? 'demon' : LOOK_AS[kind]; // п29.6: якір вигляду (LOOK_AS)
  return side === 'player' || look === 'demon' ? side : look;
}

// п21.6: чи має вигляд кадри «угору» / «униз» (без них — бічний кадр, промінь з центру).
export function hasAimFrames(side: 'player' | 'alien', kind?: EnemyKind): boolean {
  return MUZZLE_AIM[muzzleKey(side, kind)] !== undefined;
}

// п21.6: напрям кадру пострілу — ціль круто вгорі (менший y) чи внизу; не крутий постріл — бічний кадр.
export function shotAim(from: { x: number; y: number }, to: { x: number; y: number }): ShotAim | undefined {
  if (!steepShot(from, to)) return undefined;
  return to.y < from.y ? 'up' : 'down';
}

// п21.6: віддача кадру «угору» / «униз» — уздовж кадру вниз / вгору (фігура осідає від пострілу),
// бічного — назад від погляду. Повертає зсув { x, y } у просторі екрана (до дзеркала — dx у нативі).
function recoilShift(side: 'player' | 'alien', flip: boolean, recoil: number, aim?: ShotAim): { dx: number; dy: number } {
  if (aim === 'up') return { dx: 0, dy: recoil };
  if (aim === 'down') return { dx: 0, dy: -recoil };
  return { dx: -recoil * facingSign(side, flip), dy: 0 };
}

// Точка дула на полі для центру клітинки стрільця (cx, cy); recoil — віддача, px (назад);
// kind — тип стрільця-ворога (п17.5; без нього — демон).
export function muzzlePoint(
  side: 'player' | 'alien',
  flip: boolean,
  cx: number,
  cy: number,
  recoil = 0,
  kind?: EnemyKind,
  aim?: ShotAim // п21.6: кадр «угору» / «униз»; вигляд без таких кадрів — бічний якір
): { x: number; y: number } {
  const key = muzzleKey(side, kind);
  const framed = aim === undefined ? undefined : MUZZLE_AIM[key];
  const m = framed === undefined ? MUZZLE_ANCHOR[key] : framed[aim!];
  const o = unitFrameOrigin(cx, cy);
  const r = recoilShift(side, flip, recoil, framed === undefined ? undefined : aim);
  const mx = flip ? ATLAS_FRAME - m.x : m.x;
  return { x: o.x + Math.round((mx * UNIT_DRAW) / ATLAS_FRAME) + r.dx, y: o.y + Math.round((m.y * UNIT_DRAW) / ATLAS_FRAME) + r.dy };
}

// Т.218: постріл «крутий» — кут до горизонталі понад 60° (dy² > 3 · dx², цілочисельно; ціль у тій
// самій клітинці — ні).
export function steepShot(from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return dy !== 0 && dy * dy > 3 * dx * dx;
}

// Напрям погляду: +1 — праворуч; нативи — солдат праворуч, демон ліворуч.
function facingSign(side: 'player' | 'alien', flip: boolean): 1 | -1 {
  const native = side === 'player' ? 1 : -1;
  return (flip ? -native : native) as 1 | -1;
}

// Юніт бою з погляду шару відображення: поза вогонь/смерть — надбудова над
// UnitSprite ядра (ядровий frame 0/1 лишається семантикою стій/крок, ADR-0031);
// step — фаза двокадрової ходьби атласа (walk1/walk2, П14.3); flip — дзеркало
// за напрямком (детерміновано у battle.ts, без RNG; ядро не зачіпається).
export interface UnitSpriteView extends UnitSprite {
  pose?: 'fire' | 'death';
  aim?: ShotAim; // п21.6 (ADR-0180): поза «вогонь» — кадр «угору» / «униз» (вигляд без них — бічний)
  step?: 1 | 2;
  flip?: boolean;
  maxHp: number; // П14.4: показник життя — частка hp/maxHp у смузі HP
  recoil?: number; // Т.132: віддача пострілу, px — фігура відходить назад від погляду
  breath?: number; // Т.132: «дихання» у спокої, 0..1 (ambient-шар; стискання по висоті від ніг)
  kind?: EnemyKind; // п17.5 (ADR-0152): тип ворога — ряд атласа; без поля — демон
  turret?: boolean; // п18.5 (ADR-0157): турель бази — власний силует кодом замість кадру атласа
  figure?: UnitFigure; // п23.6 (ADR-0197): цивільний «Порятунку» і якір Розриву — силуети кодом
  aura?: string; // п22.6 (ADR-0188): колір виводку — аура під ногами ворога
  crown?: boolean; // п22.6: чемпіон — вінець кольору виводку над головою
  // п26.5 (ADR-0217; ADR-0213 п. 19): наміри видимого ворога — око (дозор), стрілка (відступає); обидва — двома
  // значками згори вниз; без поля чи порожньо — значків немає
  intent?: readonly ('watch' | 'retreat')[];
  ward?: number; // п29.3 (ADR-0237 п. 5): «Оберіг» заклинача — скільки шкоди ще поглине (бульбашка і число)
  boss?: boolean; // п29.5 (ADR-0239): бос — подвійна золота рамка під ногами
  shielded?: boolean; // п29.5: Вартовий під щитом вузлів — золота бульбашка
  jammed?: boolean; // п29.10 (ADR-0244): голем чи трутень під «Глушником» — значок перешкод над клітинкою
  rune?: boolean; // п51.3 (ADR-0291): кур'єр «Кур'єра Розриву» — фіолетова руна над головою
  flash?: number; // п43.4 (ADR-0282): підсвічування силуета при влучанні, 0..1 — той самий кадр ще раз, «lighter»
}

// Поза за станом юніта — чиста функція, детермінована (без RNG, ADR-0003):
// вогонь/смерть мають пріоритет (подієві кадри), двокадрова ходьба (step,
// П14.3) і кадр ходьби ядра — далі, інакше стій.
export function unitPose(u: Pick<UnitSpriteView, 'frame' | 'pose' | 'step'>): UnitPose {
  if (u.pose === 'fire' || u.pose === 'death') return u.pose;
  if (u.step === 1 || u.step === 2) return 'walk';
  return (u.frame ?? 0) === 1 ? 'walk' : 'idle';
}

// Ліниве завантаження атласа (ADR-0072 п.3): фабрика-завантажувач інжектиться
// (браузер: Image + onload; тести: мок, синхронний або «ніколи») — render.ts
// не знає DOM-глобалів (той самий патерн, що initPixelSprites). Невдача
// завантаження — тихий перехід на матриці ADR-0031 (onload не кликнувся —
// прапорець лишається зайнятим матрицями, тести від ассета не залежать).
export type LoadUnitAtlas = (url: string, onLoad: (img: CanvasImageSource) => void) => void;
let unitAtlasImg: CanvasImageSource | null = null;

// Реєстрація завантажувача (і скидання стану — як initPixelSprites: кожен
// тест ставить свій мок перед першим рендером).
export function initUnitAtlas(load: LoadUnitAtlas): void {
  unitAtlasImg = null;
  load(unitAtlasUrl, (img) => {
    unitAtlasImg = img;
  });
}

// Прапорець завантаженості (готовність атласа; фолбек — !isUnitAtlasReady).
export function isUnitAtlasReady(): boolean {
  return unitAtlasImg !== null;
}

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
export type LoadMetroAsset = (url: string, onLoad: (img: CanvasImageSource) => void) => void;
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

// п29.6 (ADR-0240; рішення власника «Один аркуш Gemini»): фігури місій з аркуша (assets/mission-objects.png, 384 × 96,
// кадри 96 × 96 як в атласі бійців; конвертер scripts/assets/convert_p29_t293.py) — генератор «Оборони», вузол щита
// Вартового, лігво матки, техномант «Ескорту». Без аркуша, а також знищений чи загиблий — кодом, як на п29.4–п29.5.
// п31.5 (Т.330, ADR-0261 п. 6; 230 (а)): 576 × 96 — якір Розриву і зруйнований якір (`convert_p31_t330.py`).
// п39.5 (Т.395, ADR-0276 п. 6): 768 × 96 — стовпці 6–7: турель штурму і знищена турель (`convert_p39_t395.py`).
export const MISSION_OBJECT_COL = {
  generator: 0,
  node: 1,
  lair: 2,
  technomancer: 3,
  anchor: 4,
  anchorBroken: 5,
  turret: 6,
  turretDead: 7,
} as const;
export type MissionObject = keyof typeof MISSION_OBJECT_COL;
let missionObjectsImg: CanvasImageSource | null = null;
// п39.5 (Т.395; ADR-0275 п. 3 — сенсор турелі в акценті теми): жива турель тем «Світанок» і «Латунь і пара» — кадр
// з перефарбованими вогнями (assets/turret-{dawn,brass}.png 96 × 96, scripts/assets/theme_turret_t395.py); поки не
// завантажено — кадр неону з аркуша
const turretThemeImgs: Partial<Record<ThemeId, CanvasImageSource>> = {};
export function initMissionObjects(load: LoadMetroAsset): void {
  missionObjectsImg = null;
  delete turretThemeImgs.dawn;
  delete turretThemeImgs.brass;
  load(missionObjectsUrl, (img) => {
    missionObjectsImg = img;
  });
  load(turretDawnUrl, (img) => {
    turretThemeImgs.dawn = img;
  });
  load(turretBrassUrl, (img) => {
    turretThemeImgs.brass = img;
  });
}
// кадр фігури — та сама геометрія, що в бійця (unitFrameOrigin: ноги на UNIT_FEET_DY нижче центру клітинки)
export function drawMissionObject(ctx: CanvasRenderingContext2D, obj: MissionObject, cx: number, cy: number): boolean {
  if (missionObjectsImg === null) return false;
  const o = unitFrameOrigin(cx, cy);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(missionObjectsImg, MISSION_OBJECT_COL[obj] * ATLAS_FRAME, 0, ATLAS_FRAME, ATLAS_FRAME, o.x, o.y, UNIT_DRAW, UNIT_DRAW);
  ctx.restore();
  return true;
}
// п29.6: лігво матки — під маткою на LAIR_POS «Гнізда» (видно й у тумані, як точку евакуації «Ескорту»): бурштиновий
// еліпс кодом (і без аркуша) і кадр аркуша в 1,6 раза більший за кадр бійця — щоб виглядав з-під матки (аудит PR #615)
export const LAIR_COLOR = '#FFB454';
const LAIR_SCALE = 1.6;
export function drawLair(ctx: CanvasRenderingContext2D, pos: { x: number; y: number }, cell: number): void {
  const cx = pos.x * cell + cell / 2;
  const cy = pos.y * cell + cell / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(255,180,84,0.18)';
  ctx.strokeStyle = LAIR_COLOR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(cx, cy + RING_DY, RING_RX + 14, RING_RY + 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (missionObjectsImg !== null) {
    const w = UNIT_DRAW * LAIR_SCALE;
    const o = unitFrameOrigin(cx, cy);
    const feet = o.y + UNIT_DRAW;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(missionObjectsImg, MISSION_OBJECT_COL.lair * ATLAS_FRAME, 0, ATLAS_FRAME, ATLAS_FRAME, cx - w / 2, feet - w, w, w);
  }
  ctx.restore();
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
let districtTilesImg: CanvasImageSource | null = null;
const districtFloorImg: Partial<Record<RegionId, CanvasImageSource>> = {};
export function initDistrictTiles(load: LoadMetroAsset): void {
  districtTilesImg = null;
  load(districtTilesUrl, (img) => {
    districtTilesImg = img;
  });
}
export function initDistrictFloors(load: LoadMetroAsset): void {
  for (const r of Object.keys(DISTRICT_FLOOR_URL) as RegionId[]) {
    delete districtFloorImg[r];
    load(DISTRICT_FLOOR_URL[r], (img) => {
      districtFloorImg[r] = img;
    });
  }
}
export function isDistrictTilesReady(): boolean {
  return districtTilesImg !== null;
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
function lookFloor(look: TerrainLook | undefined): CanvasImageSource | undefined {
  if (look === undefined) return undefined;
  return look === 'beyond' ? (beyondFloorImg ?? undefined) : districtFloorImg[look];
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
function districtAtlas(district: TerrainLook | undefined): { img: CanvasImageSource; sy: number } | null {
  if (district === 'beyond') return beyondTilesImg === null ? null : { img: beyondTilesImg, sy: 0 }; // п30.9: один ряд
  if (district === undefined || districtTilesImg === null) return null;
  return { img: districtTilesImg, sy: DISTRICT_ROW[district] * METRO_TILE };
}

// Прапорець готовності терену «Мегаполіс» (фолбек — !isMetroTerrainReady).
export function isMetroTerrainReady(): boolean {
  return metroBgImg !== null && metroTilesImg !== null;
}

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
let geoTowerImg: CanvasImageSource | null = null;

export function initGeoMap(load: LoadGeoAsset): void {
  geoMapImg = null;
  load(geoMapUrl, (img) => {
    geoMapImg = img;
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

// Джерело з вимірюваними сторонами: CanvasImageSource — union без гарантії
// width/height (VideoFrame тощо); браузерний загрузчик дає HTMLImageElement.
type SizedImageSource = CanvasImageSource & { width: number; height: number };

// Розміри завантаженого ассета (звуження union — джерело завжди HTMLImageElement).
function imgSize(img: CanvasImageSource): { w: number; h: number } {
  const sized = img as SizedImageSource;
  return { w: sized.width, h: sized.height };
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
// п38.3 (ADR-0275): значок вузла тем «Світанок» і «Латунь і пара» — кільце вежі в акценті теми
// (assets/geo-node-{dawn,brass}.png 96 × 96, scripts/assets/theme_node_icon_t387.py); поки не завантажено — з аркуша
const geoNodeImgs: Partial<Record<ThemeId, CanvasImageSource>> = {};

export function initGeoIcons(load: LoadGeoAsset): void {
  geoIconsImg = null;
  delete geoNodeImgs.dawn;
  delete geoNodeImgs.brass;
  load(geoIconsUrl, (img) => {
    geoIconsImg = img;
  });
  load(geoNodeDawnUrl, (img) => {
    geoNodeImgs.dawn = img;
  });
  load(geoNodeBrassUrl, (img) => {
    geoNodeImgs.brass = img;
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

// Кадр з атласа: 96 × 96 → UNIT_DRAW × UNIT_DRAW (Т.132, ADR-0121), ноги на UNIT_FEET_DY
// нижче центру; згладжування увімкнене — масштаб 68/96 не цілий, без нього пікселі рвуться.
// П14.3: двокадрова ходьба — step 2 обирає колонку walk2; фліп за напрямком
// (flip) — дзеркало scale(-1,1) навколо центру кадру, детерміновано (без RNG;
// напрямок рахує викликач — battle.ts, ядро і розкладка кадрів без змін).
// Т.132: віддача (recoil) — зсув назад від погляду; дихання (breath) — лише в позі «стій».
function drawAtlasUnit(ctx: CanvasRenderingContext2D, u: UnitSpriteView, row: number, img: CanvasImageSource): void {
  const pose = unitPose(u);
  // п21.6: кадр «угору» / «униз» — лише в позі «вогонь» і лише у вигляду з такими кадрами
  const aim = pose === 'fire' && u.aim !== undefined && hasAimFrames(u.side, u.kind) ? u.aim : undefined;
  const col = aim !== undefined ? ATLAS_AIM_COL[aim] : pose === 'walk' && u.step === 2 ? ATLAS_WALK2_COL : ATLAS_POSE_COL[pose];
  const o = unitFrameOrigin(u.cx, u.cy);
  // віддача — назад від РІДНОГО напрямку кадру: зсув рахується до дзеркала, і scale(-1,1)
  // сам перевертає його на екрані (аудит PR #445: зі знаком погляду дзеркальний боєць сіпався вперед);
  // п21.6: у кадрі «угору» / «униз» — уздовж кадру (вертикально, дзеркало не чіпає)
  const r = recoilShift(u.side, false, u.recoil ?? 0, aim);
  const x = o.x + r.dx;
  const y = o.y + r.dy;
  const breath = pose === 'idle' ? (u.breath ?? 0) : 0;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (u.flip === true) {
    ctx.translate(u.cx, u.cy);
    ctx.scale(-1, 1);
    ctx.translate(-u.cx, -u.cy);
  }
  if (breath > 0) {
    const feet = o.y + UNIT_DRAW; // низ кадру — точка опори
    ctx.translate(0, feet);
    ctx.scale(1, 1 - BREATH_SCALE * breath);
    ctx.translate(0, -feet);
  }
  ctx.drawImage(img, col * ATLAS_FRAME, row * ATLAS_FRAME, ATLAS_FRAME, ATLAS_FRAME, x, y, UNIT_DRAW, UNIT_DRAW);
  // п43.4 (ADR-0282): спалах на силуеті цілі — кадр поверх себе в режимі «lighter» (світлішає лише фігура) з ореолом
  const flash = u.flash ?? 0;
  if (flash > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alphaOf(ctx) * Math.min(1, flash);
    ctx.shadowColor = HIT_GLOW;
    ctx.shadowBlur = HIT_GLOW_BLUR;
    ctx.drawImage(img, col * ATLAS_FRAME, row * ATLAS_FRAME, ATLAS_FRAME, ATLAS_FRAME, x, y, UNIT_DRAW, UNIT_DRAW);
  }
  ctx.restore();
}
// п43.4: ореол підсвічування силуета — світло-рожевий, як спалах на макеті `t426/`
const HIT_GLOW = '#ffd0ec';
const HIT_GLOW_BLUR = 14;

// п26.5 (ADR-0217; ADR-0213 п. 19): значок наміру ворога кодом (лінії ADR-0114, без тексту) — темний кружок
// у верхньому лівому куті клітинки (місце знака дозору): око — у дозорі, стрілка — відступає.
const INTENT_R = 8;
export const INTENT_STEP = 18; // другий значок (відступ + дозор) — під першим, у лівому краї клітинки
export const INTENT_BG = 'rgba(8,12,20,0.85)';
export const INTENT_WATCH = '#ff2e88';
export const INTENT_RETREAT = '#ffb347';
export function drawIntentBadge(ctx: CanvasRenderingContext2D, x: number, y: number, intent: 'watch' | 'retreat'): void {
  const color = intent === 'watch' ? INTENT_WATCH : INTENT_RETREAT;
  ctx.save();
  ctx.fillStyle = INTENT_BG;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, INTENT_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (intent === 'watch') {
    ctx.moveTo(x - 5.5, y);
    ctx.quadraticCurveTo(x, y - 5.5, x + 5.5, y);
    ctx.quadraticCurveTo(x, y + 5.5, x - 5.5, y);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 1.8, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.moveTo(x + 4.5, y);
    ctx.lineTo(x - 4.5, y);
    ctx.moveTo(x - 1, y - 3.5);
    ctx.lineTo(x - 4.5, y);
    ctx.lineTo(x - 1, y + 3.5);
    ctx.stroke();
  }
  ctx.restore();
}

// п26.5 (ADR-0217; ADR-0213 п. 14, 19–20): ⚑ розриву — клітинка, де наступного ходу з'явиться підкріплення:
// пурпурова пунктирна рамка й прапорець кодом; видно і в тумані (гравцеві про розрив сказано).
export const RIFT_COLOR = '#ff2e88';
export function drawRiftMarker(ctx: CanvasRenderingContext2D, gx: number, gy: number, cell: number): void {
  const x0 = gx * cell;
  const y0 = gy * cell;
  ctx.save();
  ctx.strokeStyle = RIFT_COLOR;
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 3]);
  ctx.strokeRect(x0 + 3, y0 + 3, cell - 6, cell - 6);
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,46,136,0.18)';
  ctx.fillRect(x0 + 3, y0 + 3, cell - 6, cell - 6);
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(x0 + cell * 0.38, y0 + cell * 0.78);
  ctx.lineTo(x0 + cell * 0.38, y0 + cell * 0.22);
  ctx.stroke();
  ctx.fillStyle = RIFT_COLOR;
  ctx.beginPath();
  ctx.moveTo(x0 + cell * 0.4, y0 + cell * 0.24);
  ctx.lineTo(x0 + cell * 0.7, y0 + cell * 0.34);
  ctx.lineTo(x0 + cell * 0.4, y0 + cell * 0.46);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawOverwatchMarker(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  // Т.132: верхній лівий кут клітинки для обох сторін — правий верхній зайняло число HP,
  // нижній край — смуга HP; більша фігура (68 px) стоїть по центру між ними.
  // п17.5 (рішення власника «Б. Без літери»): плашки літери типу ворога немає — знак у куті й у ворога
  drawPixelSprite(ctx, OW_BOLT, u.cx - OW_OFF, u.cy - OW_OFF, SPRITE_SCALE);
}

// Рамка вибору (доробка П6.12 за валідацією власника): кутові дужки по кутах
// спрайта — не перекривають силует (кільце навколо центру лягало на пікселі);
// кути матриць спрайтів прозорі — дужки лягають на чисте місце; нижні дужки
// перетинають кільце кольору бійця (Т.129) і малюються поверх нього.
// Т.132: фігура 68 px займає клітинку — дужки по кутах клітинки (±23), плече 7 px.
const OW_OFF = 16; // зсув знака дозору від центру — у кут клітинки
function drawSelectionBrackets(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const s = 23; // кут клітинки BCELL 48 (лінія 2 px — у межах клітинки)
  const arm = 7; // довжина плеча дужки
  ctx.strokeStyle = pal.selectRing;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - s, cy - s + arm);
  ctx.lineTo(cx - s, cy - s);
  ctx.lineTo(cx - s + arm, cy - s);
  ctx.moveTo(cx + s - arm, cy - s);
  ctx.lineTo(cx + s, cy - s);
  ctx.lineTo(cx + s, cy - s + arm);
  ctx.moveTo(cx + s, cy + s - arm);
  ctx.lineTo(cx + s, cy + s);
  ctx.lineTo(cx + s - arm, cy + s);
  ctx.moveTo(cx - s + arm, cy + s);
  ctx.lineTo(cx - s, cy + s);
  ctx.lineTo(cx - s, cy + s - arm);
  ctx.stroke();
  ctx.lineWidth = 1;
}

// П14.4 (фідбек прев'ю): показники життя юнітів — смуга HP і число HP у кутковій зоні
// клітини. Т.132 (ADR-0121, рішення власника): смуга — під ногами, ширина кільця
// (HP_BAR_* у ядрі: ambient-шар підсвічує по тих самих константах), число — плашка
// у верхньому правому куті клітинки. Колір смуги за часткою: зелений → бурштин →
// червоний; число — кольори сторін (ціан «Рубіжу» / світлий пурпур Розриву, ADR-0064).
// Ширина числа — оцінка 6px на символ (без measureText — мок-контексти jsdom, урок П6.14).
const HP_BACKING = 'rgba(5,8,15,0.75)'; // підкладка смуги
const HP_PLATE_BG = 'rgba(5,8,15,0.8)'; // плашка числа HP
// число свого — pal.hpNum (п38.3, ADR-0275: акцент теми; неон — ціан «Рубіжу» #9adfff, ADR-0064)
const HP_NUM_ALIEN = '#ff9ecb'; // світлий пурпур Розриву (ADR-0064)

// Колір заповнення смуги HP за часткою (детерміновано, без RNG).
function hpBarColor(hp: number, maxHp: number): string {
  const f = maxHp > 0 ? hp / maxHp : 0;
  return f > 0.5 ? '#7fe2a0' : f > 0.25 ? '#ffcf5c' : '#ff5c7a';
}

function drawHpBadge(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  // смуга HP під ногами: темна підкладка з 1 px облямівкою + заповнення за часткою
  const x = u.cx - HP_BAR_W / 2;
  const y = u.cy + HP_BAR_Y;
  ctx.fillStyle = HP_BACKING;
  ctx.fillRect(x - 1, y - 1, HP_BAR_W + 2, HP_BAR_H + 2);
  const f = Math.max(0, Math.min(1, u.maxHp > 0 ? u.hp / u.maxHp : 0));
  ctx.fillStyle = hpBarColor(u.hp, u.maxHp);
  ctx.fillRect(x, y, u.hp > 0 ? Math.max(2, HP_BAR_W * f) : 0, HP_BAR_H);
  // число HP: плашка у верхньому правому куті клітинки (у межах BCELL 48); у позі «вогонь»
  // не малюється — вона накрила б ствол і спалах дула солдата (аудит PR #445)
  if (u.pose === 'fire') return;
  const text = String(u.hp);
  const w = text.length * 6 + 3;
  const px = u.cx + 24 - w - 1;
  ctx.fillStyle = HP_PLATE_BG;
  ctx.fillRect(px, u.cy - 23, w, 11);
  ctx.fillStyle = u.side === 'player' ? pal.hpNum : HP_NUM_ALIEN;
  ctx.font = '10px monospace';
  ctx.textBaseline = 'top';
  ctx.fillText(text, px + 1, u.cy - 21);
}

// Т.129 (ADR-0118): колір кільця за стороною — свій боєць за id, ворог — пурпур.
// п17.2 (ADR-0149 п. 15): ворог — колір свого типу (без типу — демон, пурпур).
export function unitRing(side: 'player' | 'alien', id: string, kind?: EnemyKind): string {
  return side === 'player' ? fighterLook(id).color : ENEMY_LOOK[kind ?? 'demon'].ring;
}

// п17.5 (ADR-0152; рішення власника «Б. Без літери»): тимчасову літеру типу ворога (п17.2)
// прибрано — тип видно з малюнка ряду атласа і кільця кольору типу.

// Т.129 (ADR-0118): кільце кольору бійця під ногами — еліпс 34 × 12 px біля
// низу клітинки, лінія 2 px зі світінням; малюється до силуету (ноги поверх)
// і до рамки вибору (нижні дужки лягають поверх кільця).
// Загиблому (hp 0) кільця немає.
const RING_GLOW = 6;

// Т.132 (ADR-0121): м'яка тінь під ногами — два напівпрозорі еліпси (без градієнта:
// мок-контексти тестів його не мають); малюється до кільця. Загиблому тіні немає.
const SHADOW = 'rgba(0,0,0,0.32)';
function drawFootShadow(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (u.hp <= 0) return;
  ctx.fillStyle = SHADOW;
  for (const [rx, ry] of [
    [RING_RX + 3, RING_RY + 1],
    [RING_RX - 5, RING_RY - 2],
  ] as const) {
    ctx.beginPath();
    ctx.ellipse(u.cx, u.cy + RING_DY, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFootRing(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  drawFootShadow(ctx, u);
  if (u.ring === undefined || u.hp <= 0) return;
  ctx.strokeStyle = u.ring;
  ctx.lineWidth = 2;
  ctx.shadowColor = u.ring;
  ctx.shadowBlur = RING_GLOW;
  ctx.beginPath();
  ctx.ellipse(u.cx, u.cy + RING_DY, RING_RX, RING_RY, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1;
}

// п18.5 (ADR-0157; рішення власника «А. Кодом»): турель бази — шестикутна основа, башта і ствол
// у бік погляду (flip) на висоті башти — нижче плашки HP у куті клітинки; трасер пострілу турелі
// стартує з кінчика ствола (turretMuzzle; підказку MuzzleHint.turret дає battle.ts).
// п39.5 (Т.395, ADR-0276 п. 6; рішення власника «Як радиш · схвалюю»): кадр Gemini з аркуша mission-objects
// (стовпці turret / turretDead, натив — праворуч, як оперативник); без аркуша — кодом, як було.
// Кінчик ствола кадру — (85, 58) у кадрі 96 (scripts/assets/p39-t395-report.json, «muzzle»): на полі
// unitFrameOrigin + 85 × 68/96 = cx + 26, cy − 47 + 58 × 68/96 = cy − 6 (кодом — та сама точка).
const TURRET_HEAD_DY = -6; // висота ствола — 6 px вище центру клітинки
const TURRET_BARREL = 26; // кінчик ствола — 26 px від центру по горизонталі
export function turretMuzzle(flip: boolean, cx: number, cy: number, recoil = 0): { x: number; y: number } {
  const dir = flip ? -1 : 1;
  return { x: cx + dir * (TURRET_BARREL - recoil), y: cy + TURRET_HEAD_DY };
}
// Без атласа і без RNG; загибла турель (hp 0) — лише основа, темніша.
const TURRET_BODY = '#5d6470';
const TURRET_EDGE = '#c9ced6';
function drawTurretSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  const flip = u.flip === true;
  const recoil = u.recoil ?? 0;
  if (missionObjectsImg !== null) {
    // кадр аркуша: віддача — назад від погляду (як у бійця), загибла — основа без башти; дзеркало — навколо cx
    const o = unitFrameOrigin(u.cx, u.cy);
    const themed = u.hp > 0 ? turretThemeImgs[themeOf(pal)] : undefined; // вогні — в акценті теми (ADR-0275 п. 3)
    const col = themed !== undefined ? 0 : MISSION_OBJECT_COL[u.hp > 0 ? 'turret' : 'turretDead'];
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (flip) {
      ctx.translate(u.cx, 0);
      ctx.scale(-1, 1);
      ctx.translate(-u.cx, 0);
    }
    ctx.drawImage(
      themed ?? missionObjectsImg,
      col * ATLAS_FRAME,
      0,
      ATLAS_FRAME,
      ATLAS_FRAME,
      o.x - (u.hp > 0 ? recoil : 0),
      o.y,
      UNIT_DRAW,
      UNIT_DRAW
    );
    ctx.restore();
    return;
  }
  const by = u.cy + 9; // центр основи — над кільцем (нижня дуга кільця лишається видимою)
  ctx.fillStyle = u.hp > 0 ? TURRET_BODY : '#3a3f47';
  ctx.strokeStyle = TURRET_EDGE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    const x = u.cx + Math.cos(a) * 13;
    const y = by + Math.sin(a) * 7;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (u.hp <= 0) {
    ctx.lineWidth = 1;
    return;
  }
  const m = turretMuzzle(flip, u.cx, u.cy, recoil);
  const hx = u.cx - (flip ? -1 : 1) * recoil; // башта відходить з віддачею
  const hy = u.cy + TURRET_HEAD_DY;
  ctx.strokeStyle = TURRET_EDGE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.lineTo(m.x, m.y);
  ctx.stroke();
  ctx.fillStyle = TURRET_BODY;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(hx, hy, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = pal.turretSensor; // сенсор башти — акцент теми (п38.3; неон — ціан «Рубіжу»)
  ctx.beginPath();
  ctx.arc(hx + (flip ? -3 : 3), hy - 1, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1;
}

// п23.6 (ADR-0197; рішення власника «Кандидати ADR-0192»): цивільний «Порятунку» — силует без зброї
// кодом до аркуша п23.7: голова, тулуб і ноги в теплому світлі вікон, руки вздовж тіла; без атласа і RNG.
// Загиблий (hp 0) — сірий, лежить (тулуб поперек клітинки).
const CIVILIAN_BODY = '#d8b98a';
export const CIVILIAN_COAT = '#6f5a7a';
export function drawCivilianSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  const dead = u.hp <= 0;
  const sq = 1 - BREATH_SCALE * (u.breath ?? 0); // дихання — стискання від ніг, як у бійців
  const foot = u.cy + 14;
  ctx.fillStyle = dead ? '#4a4d55' : CIVILIAN_COAT;
  ctx.strokeStyle = '#0A0A12';
  ctx.lineWidth = 1;
  if (dead) {
    ctx.fillRect(u.cx - 14, u.cy + 6, 22, 7);
    ctx.beginPath();
    ctx.arc(u.cx + 12, u.cy + 9, 4, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const h = (y: number): number => foot - (foot - y) * sq;
  ctx.fillRect(u.cx - 4, h(u.cy + 4), 3, foot - h(u.cy + 4)); // ноги
  ctx.fillRect(u.cx + 1, h(u.cy + 4), 3, foot - h(u.cy + 4));
  ctx.beginPath(); // тулуб — пальто
  ctx.moveTo(u.cx - 7, h(u.cy + 5));
  ctx.lineTo(u.cx - 5, h(u.cy - 9));
  ctx.lineTo(u.cx + 5, h(u.cy - 9));
  ctx.lineTo(u.cx + 7, h(u.cy + 5));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = CIVILIAN_BODY; // голова і кисті
  ctx.beginPath();
  ctx.arc(u.cx, h(u.cy - 14), 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillRect(u.cx - 8, h(u.cy + 3), 2, 3);
  ctx.fillRect(u.cx + 6, h(u.cy + 3), 2, 3);
}

// п23.6 (ADR-0197): якір Розриву — вир кодом, як портал Брами (ADR-0157), у пурпурі Розриву: еліпс із
// внутрішнім кільцем і шістьма іскрами; HP-смуга — як у ворогів. Знищений (hp 0) — темний згаслий еліпс.
export const ANCHOR_COLOR = '#FF2E88';
export function drawAnchorSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  const r = 15;
  const cy = u.cy - 2;
  const dead = u.hp <= 0;
  ctx.fillStyle = dead ? 'rgba(60,40,60,0.5)' : 'rgba(255,46,136,0.22)';
  ctx.beginPath();
  ctx.ellipse(u.cx, cy, r, r * 1.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = dead ? '#5a4560' : ANCHOR_COLOR;
  ctx.lineWidth = 2;
  ctx.stroke();
  if (dead) {
    ctx.lineWidth = 1;
    return;
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = GATE_COLOR;
  ctx.beginPath();
  ctx.ellipse(u.cx, cy, r * 0.55, r * 0.7, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffd1e6';
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ctx.fillRect(Math.round(u.cx + Math.cos(a) * r * 1.25) - 1, Math.round(cy + Math.sin(a) * r * 1.4) - 1, 2, 2);
  }
}

// п29.4 (ADR-0238; рішення власника «Генератор і техномант»): генератор «Оборони» кодом до аркушів п29.6 — латунний
// корпус із бірюзовим ядром і кільцем; знищений — темний корпус без ядра.
export const GENERATOR_COLOR = '#4FE0C8';
export function drawGeneratorSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  const w = 26;
  const h = 30;
  const x = Math.round(u.cx - w / 2);
  const y = Math.round(u.cy - h / 2 - 4);
  const dead = u.hp <= 0;
  ctx.fillStyle = dead ? '#2a2630' : '#6b5330';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = dead ? '#4a4450' : '#c9a24a';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.lineWidth = 1;
  if (dead) return;
  ctx.fillStyle = 'rgba(79,224,200,0.28)';
  ctx.beginPath();
  ctx.arc(u.cx, y + h / 2, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = GENERATOR_COLOR;
  ctx.stroke();
  ctx.fillStyle = GENERATOR_COLOR;
  ctx.beginPath();
  ctx.arc(u.cx, y + h / 2, 4, 0, Math.PI * 2);
  ctx.fill();
}

// п33.5 (Т.347; рішення власника «Як радиш, схвалюю»): заряд «Диверсії» на полі кодом (ADR-0265 п. 6) — видно й у тумані,
// як точку «Ескорту». Незакладений — помаранчеве кільце пунктиром і темна бомба з ґнотом; закладений — бомба світиться,
// після останнього заряду на ній число ходів до вибуху (blastIn ядра).
export const SABOTAGE_COLOR = '#FF6B35';
export function drawSabotageCharge(
  ctx: CanvasRenderingContext2D,
  pos: { x: number; y: number },
  cell: number,
  planted: boolean,
  left?: number,
  k = 1 // масштаб числа, як у напису «Вибух через N» (аудит PR: на телефоні число не дрібніше за ≈ 12 CSS px)
): void {
  const cx = pos.x * cell + cell / 2;
  const cy = pos.y * cell + cell / 2;
  const r = cell * 0.2;
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = SABOTAGE_COLOR;
  ctx.fillStyle = planted ? 'rgba(255,107,53,0.28)' : 'rgba(255,107,53,0.1)';
  ctx.beginPath();
  ctx.arc(cx, cy, cell * 0.42, 0, Math.PI * 2);
  ctx.fill();
  if (!planted) ctx.setLineDash([5, 3]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = planted ? SABOTAGE_COLOR : 'rgba(10,10,18,0.85)';
  ctx.beginPath(); // тіло бомби
  ctx.arc(cx - r * 0.15, cy + r * 0.2, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath(); // ґніт
  ctx.moveTo(cx + r * 0.45, cy - r * 0.55);
  ctx.quadraticCurveTo(cx + r * 0.9, cy - r * 1.3, cx + r * 1.35, cy - r * 1.2);
  ctx.stroke();
  ctx.fillStyle = planted ? '#FFE08A' : SABOTAGE_COLOR; // іскра
  ctx.beginPath();
  ctx.arc(cx + r * 1.4, cy - r * 1.25, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  if (planted && left !== undefined) {
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold ' + Math.ceil(Math.max(r * 1.3, 15 * k) - 1e-9) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(left), cx - r * 0.15, cy + r * 0.25);
  }
  ctx.restore();
}
// п36.7 (ADR-0270 п. 8; кодом до сцен п36.8): ритуальне коло фіналу «Зірвати ритуал» — фіолетове кільце з рунами
// (шість рисок по колу й трикутник усередині); зруйноване — тьмяне, розірване, без рун.
const RITUAL_COLOR = '#b26bff';
export function drawRitualCircle(ctx: CanvasRenderingContext2D, pos: { x: number; y: number }, cell: number, broken: boolean): void {
  const cx = pos.x * cell + cell / 2;
  const cy = pos.y * cell + cell / 2;
  const R = cell * 0.42;
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = broken ? 'rgba(178,107,255,0.35)' : RITUAL_COLOR;
  ctx.fillStyle = broken ? 'rgba(40,20,60,0.25)' : 'rgba(178,107,255,0.18)';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  if (broken) ctx.setLineDash([4, 6]);
  ctx.stroke();
  ctx.setLineDash([]);
  if (!broken) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * R * 0.72, cy + Math.sin(a) * R * 0.72);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.stroke();
    }
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3;
      const x = cx + Math.cos(a) * R * 0.6;
      const y = cy + Math.sin(a) * R * 0.6;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

// п36.7 (ADR-0270 п. 8): знак «Обряду» на мапі геосцени — фіолетове коло з трикутником і дугою залишку вікна
// (як дуга інциденту); share — частка вікна, що лишилась.
export function drawRiteSprite(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, share: number): void {
  const R = size * 0.42;
  ctx.save();
  ctx.lineWidth = Math.max(1.5, size * 0.07);
  ctx.fillStyle = 'rgba(20,8,32,0.85)';
  ctx.strokeStyle = RITUAL_COLOR;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3;
    const x = cx + Math.cos(a) * R * 0.5;
    const y = cy + Math.sin(a) * R * 0.5;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, share)));
  ctx.stroke();
  ctx.restore();
}

// п33.5: напис «Вибух через N» над зоною висадки (під нею, якщо зона біля верхнього краю); k — масштаб, як у плашки
// шляху (pathLabelScale: на зменшеній канві напис не дрібніший за 12 CSS px)
export function drawBlastLabel(
  ctx: CanvasRenderingContext2D,
  zone: readonly { x: number; y: number }[],
  cell: number,
  left: number,
  k = 1
): void {
  if (zone.length === 0) return;
  const xs = zone.map((c) => c.x);
  const ys = zone.map((c) => c.y);
  const x0 = Math.min(...xs) * cell;
  const x1 = (Math.max(...xs) + 1) * cell;
  const top = Math.min(...ys) * cell;
  const bottom = (Math.max(...ys) + 1) * cell;
  const text = 'Вибух через ' + left;
  ctx.save();
  ctx.font = 'bold ' + Math.ceil(15 * k - 1e-9) + 'px sans-serif';
  const w = ctx.measureText(text).width + 12 * k;
  const h = 22 * k;
  const x = Math.max(2, Math.min(ctx.canvas.width - w - 2, (x0 + x1) / 2 - w / 2));
  const y = top - h - 4 >= 0 ? top - h - 4 : bottom + 4;
  ctx.fillStyle = 'rgba(10,10,18,0.85)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = SABOTAGE_COLOR;
  ctx.lineWidth = Math.max(1, Math.round(k));
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.fillStyle = SABOTAGE_COLOR;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, y + h / 2 + 0.5);
  ctx.restore();
}

// п29.4 (ADR-0238): точка евакуації «Ескорту» — салатова пунктирна рамка навколо клітинок (видно й у тумані).
export const ESCORT_ZONE_COLOR = '#B8F36B';
export function drawEscortZone(ctx: CanvasRenderingContext2D, cells: readonly { x: number; y: number }[], cell: number): void {
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = ESCORT_ZONE_COLOR;
  ctx.lineWidth = 2;
  for (const p of cells) ctx.strokeRect(p.x * cell + 3, p.y * cell + 3, cell - 7, cell - 7);
  ctx.restore();
}

export function drawSoldierSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  drawFootRing(ctx, u);
  // П14.2 (ADR-0072): атлас готовий — кадр з нього; інакше матриці ADR-0031.
  if (u.turret === true) drawTurretSprite(ctx, u);
  else if (u.figure === 'civilian') {
    // п31.5 (Т.330): кадр з атласа (ряд цивільного), загиблий — кадр «лежить»; без атласа — кодом
    if (unitAtlasImg !== null) drawAtlasUnit(ctx, u.hp <= 0 ? { ...u, pose: 'death' } : u, CIVILIAN_ATLAS_ROW, unitAtlasImg);
    else drawCivilianSprite(ctx, u);
  } else if (u.figure === 'technomancer') {
    if (unitAtlasImg !== null) drawAtlasUnit(ctx, u.hp <= 0 ? { ...u, pose: 'death' } : u, TECHNOMANCER_ATLAS_ROW, unitAtlasImg);
    else if (u.hp <= 0 || !drawMissionObject(ctx, 'technomancer', u.cx, u.cy)) drawCivilianSprite(ctx, u); // п29.6
  } else if (u.figure === 'generator') {
    if (u.hp <= 0 || !drawMissionObject(ctx, 'generator', u.cx, u.cy)) drawGeneratorSprite(ctx, u); // п29.6
  } else if (unitAtlasImg !== null) drawAtlasUnit(ctx, u, 0, unitAtlasImg);
  else drawPixelSprite(ctx, (u.frame ?? 0) === 1 ? SOLDIER_STEP : SOLDIER_STAND, u.cx, u.cy, SPRITE_SCALE);
  if (u.overwatch) drawOverwatchMarker(ctx, u);
  drawHpBadge(ctx, u); // П14.4: смуга HP + число у кутковій зоні (читабельність)
  if (u.selected) drawSelectionBrackets(ctx, u.cx, u.cy);
}

// п22.6 (ADR-0188): аура виводку — напівпрозорий еліпс ширший за кільце, до тіні й кільця.
function drawAura(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (u.aura === undefined || u.hp <= 0) return;
  ctx.globalAlpha = AURA_ALPHA;
  ctx.fillStyle = u.aura;
  ctx.beginPath();
  ctx.ellipse(u.cx, u.cy + RING_DY, RING_RX + 6, RING_RY + 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

// п22.6: вінець чемпіона — три зубці кольору виводку з темним контуром, над головою фігури.
function drawCrown(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (!u.crown || u.hp <= 0) return;
  const x0 = u.cx - CROWN_W / 2;
  const y0 = u.cy - CROWN_DY;
  ctx.fillStyle = u.aura ?? '#FFB454';
  ctx.strokeStyle = '#0A0A12';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + CROWN_H);
  ctx.lineTo(x0, y0);
  ctx.lineTo(x0 + CROWN_W / 4, y0 + CROWN_H / 2);
  ctx.lineTo(x0 + CROWN_W / 2, y0);
  ctx.lineTo(x0 + (CROWN_W * 3) / 4, y0 + CROWN_H / 2);
  ctx.lineTo(x0 + CROWN_W, y0);
  ctx.lineTo(x0 + CROWN_W, y0 + CROWN_H);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// п29.5 (ADR-0239; рішення власника «Матка і Вартовий»): рамка боса до аркушів п29.6 — два золоті еліпси ширші за кільце.
export function drawBossFrame(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (!u.boss || u.hp <= 0) return;
  ctx.strokeStyle = BOSS_FRAME;
  ctx.lineWidth = 2;
  for (const d of [5, 10]) {
    ctx.beginPath();
    ctx.ellipse(u.cx, u.cy + RING_DY, RING_RX + d, RING_RY + d / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

// п29.5: щит Вартового — золота бульбашка (як «Оберіг», без числа: шкоди не бере зовсім).
export function drawBossShield(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (!u.shielded || u.hp <= 0) return;
  const a0 = alphaOf(ctx);
  ctx.globalAlpha = a0 * 0.2;
  ctx.fillStyle = BOSS_FRAME;
  ctx.beginPath();
  ctx.arc(u.cx, u.cy - 4, WARD_R + 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = a0 * 0.95;
  ctx.strokeStyle = BOSS_FRAME;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.globalAlpha = a0;
}

export function drawAlienSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  drawAura(ctx, u);
  drawBossFrame(ctx, u); // п29.5
  drawFootRing(ctx, u);
  if (u.figure === 'anchor') {
    if (!drawMissionObject(ctx, u.hp <= 0 ? 'anchorBroken' : 'anchor', u.cx, u.cy)) drawAnchorSprite(ctx, u); // п31.5
  } else if (u.figure === 'node') {
    if (u.hp <= 0 || !drawMissionObject(ctx, 'node', u.cx, u.cy)) drawAnchorSprite(ctx, u); // п29.6: вузол щита
  } else {
    // п29.3 (ADR-0237 п. 6): привид — напівпрозорий, від прозорості виклику (згасання смерті, «менше руху» — аудит PR #612)
    const a0 = alphaOf(ctx);
    if (u.kind === 'shadow') ctx.globalAlpha = a0 * SHADOW_ALPHA;
    if (unitAtlasImg !== null)
      drawAtlasUnit(ctx, u, atlasRowOf(u.kind), unitAtlasImg); // п17.5: ряд за типом (п29.6: вигляду)
    else drawPixelSprite(ctx, (u.frame ?? 0) === 1 ? ALIEN_STEP : ALIEN_STAND, u.cx, u.cy, SPRITE_SCALE);
    ctx.globalAlpha = a0;
  }
  drawWard(ctx, u);
  drawBossShield(ctx, u); // п29.5
  drawCrown(ctx, u);
  if (u.intent !== undefined && u.intent.length > 0)
    u.intent.forEach((k, i) => drawIntentBadge(ctx, u.cx - OW_OFF, u.cy - OW_OFF + i * INTENT_STEP, k)); // п26.5: замість OW_BOLT
  else if (u.overwatch) drawOverwatchMarker(ctx, u);
  drawHpBadge(ctx, u); // П14.4: смуга HP + число у кутковій зоні (читабельність)
  if (u.selected) drawSelectionBrackets(ctx, u.cx, u.cy);
}

// п29.3 (аудит PR #612): поточна прозорість канви (мок-контексти тестів без числа — 1)
function alphaOf(ctx: CanvasRenderingContext2D): number {
  const a = ctx.globalAlpha as unknown;
  return typeof a === 'number' ? a : 1;
}

// п29.3 (ADR-0237 п. 5): «Оберіг» — бульбашка кольору заклинача навколо фігури і число поглинання в куті.
export const WARD_R = 30;
export function drawWard(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (u.ward === undefined || u.ward <= 0) return;
  const color = ENEMY_LOOK.caster.ring;
  const a0 = alphaOf(ctx);
  ctx.globalAlpha = a0 * 0.18;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(u.cx, u.cy - 4, WARD_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = a0 * 0.9;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.globalAlpha = a0;
  ctx.fillStyle = color;
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('◈' + u.ward, u.cx + WARD_R - 6, u.cy - WARD_R + 4);
}

// п31.6 (Т.331, ADR-0261 п. 6; 284 (а)): «Оберіг» ставиться — бульбашка виростає з третини до WARD_R і спалахує
// контуром; за «менше руху» (ADR-0125) — на повний радіус одразу, лише проявляється. Число — уже статичним проходом.
function drawWardFrame(ctx: CanvasRenderingContext2D, a: WardAnim, t: number, cell: number): void {
  const cx = a.at.x * cell + cell / 2;
  const cy = a.at.y * cell + cell / 2 - 4; // як drawWard
  const calm = a.calm === true;
  const e = 1 - (1 - t) * (1 - t); // згасаюча швидкість росту
  const r = calm ? WARD_R : WARD_R * (0.35 + 0.65 * e);
  const color = ENEMY_LOOK.caster.ring;
  ctx.save();
  ctx.globalAlpha = 0.18 * (calm ? t : 1);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = calm ? 0.9 * t : 0.9;
  ctx.strokeStyle = color;
  ctx.lineWidth = calm ? 2 : 2 + 2 * (1 - t); // спалах контуру на появі
  ctx.stroke();
  ctx.restore();
}

// Диспетчер за стороною — єдина точка виклику з renderBattle.
export function drawUnitSprite(ctx: CanvasRenderingContext2D, u: UnitSpriteView): void {
  if (u.side === 'player') drawSoldierSprite(ctx, u);
  else drawAlienSprite(ctx, u);
  if (u.jammed === true) drawJammedMark(ctx, u.cx, u.cy);
  if (u.rune === true && u.hp > 0) drawCourierRune(ctx, u.cx, u.cy - CROWN_DY);
}

// п51.3 (ADR-0291; рішення власника карткою п51.3): «Кур'єр Розриву» — колір інциденту (рядок «Операцій», значок на
// мапі міста, розлом на полі); руна над кур'єром — ромб з рискою кодом; розлом — пунктирні рамки зони 3 × 3 і вир
// у центральній клітинці (видно й у тумані, як точку евакуації «Ескорту»).
export const COURIER_COLOR = '#B36BFF';
const RUNE_R = 7;
function drawCourierRune(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(10,10,18,0.85)';
  ctx.strokeStyle = COURIER_COLOR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y - RUNE_R);
  ctx.lineTo(x + RUNE_R * 0.75, y);
  ctx.lineTo(x, y + RUNE_R);
  ctx.lineTo(x - RUNE_R * 0.75, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y - RUNE_R * 0.5);
  ctx.lineTo(x, y + RUNE_R * 0.5);
  ctx.moveTo(x - RUNE_R * 0.3, y - RUNE_R * 0.15);
  ctx.lineTo(x + RUNE_R * 0.3, y + RUNE_R * 0.15);
  ctx.stroke();
  ctx.restore();
}
export function drawCourierRift(ctx: CanvasRenderingContext2D, cells: readonly { x: number; y: number }[], cell: number): void {
  if (cells.length === 0) return;
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = COURIER_COLOR;
  ctx.lineWidth = 2;
  for (const p of cells) ctx.strokeRect(p.x * cell + 3, p.y * cell + 3, cell - 7, cell - 7);
  ctx.setLineDash([]);
  const xs = cells.map((p) => p.x);
  const ys = cells.map((p) => p.y);
  const cx = ((Math.min(...xs) + Math.max(...xs) + 1) / 2) * cell;
  const cy = ((Math.min(...ys) + Math.max(...ys) + 1) / 2) * cell;
  ctx.fillStyle = 'rgba(179,107,255,0.22)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, cell * 0.42, cell * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx, cy, cell * 0.2, cell * 0.14, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// --- п29.10 (ADR-0244; рішення власника «Ефекти кодом, зброя — Gemini»): ефекти другої половини Фази 29 ---
// Кольори: пара — біло-блакитна, дим шашки — сизий, перешкоди глушника — ціан «Рубежу» з фіолетом Розриву.
const STEAM_COLOR = 'rgba(226,240,246,'; // + альфа і ')'
export const SMOKE_COLOR = '#c3ccd8';
const SMOKE_ALPHA = 0.7; // статична хмара: юніт у ній видно крізь серпанок
export const JAM_COLOR = '#7df9ff';
export const JAM_ALT = '#b48cff';
const SHELL_ARC = 0.9; // висота дуги снаряда — частка відстані (у клітинках), не менше клітинки

// Значок «заглушено»: темне коло з ламаною перешкод у правому верхньому куті клітинки.
export function drawJammedMark(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const x = cx + 15;
  const y = cy - 17;
  const a0 = alphaOf(ctx);
  ctx.fillStyle = 'rgba(10,14,24,0.85)';
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = JAM_COLOR;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - 4, y + 1);
  ctx.lineTo(x - 2, y - 3);
  ctx.lineTo(x, y + 3);
  ctx.lineTo(x + 2, y - 3);
  ctx.lineTo(x + 4, y + 1);
  ctx.stroke();
  ctx.strokeStyle = JAM_ALT;
  ctx.beginPath();
  ctx.moveTo(x - 5, y + 5);
  ctx.lineTo(x + 5, y - 5);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.globalAlpha = a0;
}

// Клуби диму / пари на клітинці: детерміновані (cellHash, ADR-0003) кола довкола центру; scale — частка радіуса.
function puffs(ctx: CanvasRenderingContext2D, gx: number, gy: number, cell: number, scale: number, seed: number): void {
  for (let i = 0; i < 5; i++) {
    const h = cellHash(gx * 7 + i + seed, gy * 13 - i * 3 + seed);
    const ang = ((h % 360) / 360) * Math.PI * 2;
    const d = ((h >> 4) % 100) / 100;
    const rr = cell * (0.22 + ((h >> 9) % 100) / 500) * scale;
    const x = gx * cell + cell / 2 + Math.cos(ang) * d * cell * 0.28;
    const y = gy * cell + cell / 2 + Math.sin(ang) * d * cell * 0.28;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1, rr), 0, Math.PI * 2);
    ctx.fill();
  }
}

// Статична хмара шашки (стан бою, `GameState.smoke`): усі клітинки хмари (її бачать обидві сторони) — сизі клуби поверх юнітів.
export function drawSmokeCloud(ctx: CanvasRenderingContext2D, cells: readonly { x: number; y: number }[], cell: number): void {
  if (cells.length === 0) return;
  const a0 = alphaOf(ctx);
  ctx.fillStyle = SMOKE_COLOR;
  ctx.globalAlpha = a0 * SMOKE_ALPHA * 0.45;
  for (const c of cells) ctx.fillRect(c.x * cell, c.y * cell, cell, cell);
  ctx.globalAlpha = a0 * SMOKE_ALPHA * 0.55;
  for (const c of cells) puffs(ctx, c.x, c.y, cell, 1.6, 0); // клуби виходять за клітинку — хмара суцільна
  for (const c of cells) puffs(ctx, c.x, c.y, cell, 1.1, 17);
  ctx.globalAlpha = a0;
}

function drawShellFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'shell' }>, t: number, cell: number): void {
  const x0 = a.from.x * cell + cell / 2;
  const y0 = a.from.y * cell + cell / 2;
  const x1 = a.to.x * cell + cell / 2;
  const y1 = a.to.y * cell + cell / 2;
  if (a.calm === true) {
    // «менше руху»: пунктир траєкторії і мітка в епіцентрі, що згасають
    ctx.globalAlpha = 1 - t;
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = IMPACT;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    return;
  }
  const lift = Math.max(cell, Math.hypot(x1 - x0, y1 - y0) * SHELL_ARC * 0.5);
  const at = (k: number): { x: number; y: number } => ({ x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k - lift * 4 * k * (1 - k) });
  ctx.strokeStyle = IMPACT;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  const tail = Math.max(0, t - 0.25);
  for (let k = tail; k <= t + 1e-6; k += 0.05) {
    const p = at(Math.min(k, t));
    if (k === tail) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  const p = at(t);
  ctx.fillStyle = '#2b2f38';
  ctx.strokeStyle = IMPACT;
  ctx.shadowColor = IMPACT;
  ctx.shadowBlur = 6;
  ctx.beginPath();
  ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1;
}

function drawJetFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'jet' }>, t: number, cell: number): void {
  const n = a.cells.length;
  if (n === 0) return;
  const head = a.calm === true ? n : Math.min(n, t * 1.6 * n); // голова струменя пробігає клітинки за ~60 % кадру
  const fade = a.calm === true ? 1 - t : t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
  for (let k = 0; k < n; k++) {
    if (k >= head) break;
    const c = a.cells[k];
    const grow = a.calm === true ? 1 : Math.min(1, head - k) * (0.8 + 0.5 * t);
    ctx.fillStyle = STEAM_COLOR + (0.75 * fade).toFixed(3) + ')';
    puffs(ctx, c.x, c.y, cell, grow, 31 + k);
  }
  // ціановий край «Гейзера» вздовж осі струменя
  const l = a.cells[Math.max(0, Math.min(n, Math.ceil(head)) - 1)];
  ctx.globalAlpha = 0.6 * fade;
  ctx.strokeStyle = JAM_COLOR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(a.from.x * cell + cell / 2, a.from.y * cell + cell / 2);
  ctx.lineTo(l.x * cell + cell / 2, l.y * cell + cell / 2);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}

function drawSmokePuffFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'smoke' }>, t: number, cell: number): void {
  const grow = a.calm === true ? 1 : 0.4 + 0.9 * (1 - (1 - t) * (1 - t));
  ctx.globalAlpha = 0.7 * (1 - t);
  ctx.fillStyle = '#d6dde6';
  for (const c of a.cells) puffs(ctx, c.x, c.y, cell, grow, 7);
  ctx.globalAlpha = 1;
}

function drawJamFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'jam' }>, t: number, cell: number): void {
  const cx = a.at.x * cell + cell / 2;
  const cy = a.at.y * cell + cell / 2;
  const maxR = (a.radius + 0.5) * cell;
  const r = a.calm === true ? maxR : 6 + (maxR - 6) * t;
  ctx.globalAlpha = a.calm === true ? 0.6 * (1 - t) : 1 - t;
  ctx.strokeStyle = JAM_COLOR;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(cx - r, cy - r, r * 2, r * 2); // радіус — Чебишев: квадрат
  ctx.setLineDash([]);
  ctx.strokeStyle = JAM_ALT;
  ctx.lineWidth = 1.5;
  for (const p of a.targets) {
    const x = p.x * cell + cell / 2;
    const y = p.y * cell + cell / 2 - 6;
    const j = a.calm === true ? 0 : Math.round(Math.sin(t * Math.PI * 6) * 3);
    ctx.beginPath();
    ctx.moveTo(x - 10, y + j);
    ctx.lineTo(x - 4, y - 6);
    ctx.lineTo(x + 1, y + 4);
    ctx.lineTo(x + 6, y - 5);
    ctx.lineTo(x + 10, y - j);
    ctx.stroke();
  }
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}

// п30.9 (ADR-0254): «Хвиля Голосу» — пурпурове кільце з Аватара росте до найдальшого ураженого і гасне, на кожному
// ураженому — спалах-кільце; «менше руху» — кільце на повний радіус, що згасає (ADR-0125). Аудит PR #630: спалах — коли
// кільце дійшло до центру клітинки ураженого (кадр t = 1 рушій не малює); Аватар у тумані (`fog`) — без кільця й центру,
// лише спалахи на уражених (стрілець у тумані позиції не видає, ADR-0150).
export const VOICE_COLOR = '#ff2e88';
export const VOICE_ALT = '#b45cff';
function drawVoiceFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'voice' }>, t: number, cell: number): void {
  const cx = a.at.x * cell + cell / 2;
  const cy = a.at.y * cell + cell / 2;
  const maxR = (a.radius + 0.5) * cell;
  const r = a.calm === true ? maxR : 8 + (maxR - 8) * t;
  ctx.globalAlpha = a.calm === true ? 0.6 * (1 - t) : 1 - t * 0.8;
  if (a.fog !== true) {
    ctx.strokeStyle = VOICE_COLOR;
    ctx.lineWidth = 3;
    ctx.shadowColor = VOICE_COLOR;
    ctx.shadowBlur = IMPACT_GLOW;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  ctx.strokeStyle = VOICE_ALT;
  ctx.lineWidth = 2;
  for (const p of a.targets) {
    const d = Math.hypot(p.x - a.at.x, p.y - a.at.y) * cell;
    if (a.calm !== true && a.fog !== true && r < d) continue; // спалах — коли кільце дійшло до ураженого
    ctx.beginPath();
    ctx.arc(p.x * cell + cell / 2, p.y * cell + cell / 2, cell * 0.32, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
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

// п18.5 (ADR-0157; рішення власника «А. Кодом»): Брама Розриву на геосцені — пурпуровий портал
// у клітинці біля вузла: два кільця і шість іскор; `open` false (пауза після поразки) — приглушено.
const GATE_COLOR = '#c45cff';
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

// п23.6 (ADR-0197): сенсор ангара — пунктирна рамка Чебишева SENSOR_RANGE навколо ангара з перехоплювачем,
// як рамка радара вузла, тьмяніша; по вертикалі — у межах канви.
export const SENSOR_FRAME = 'rgba(0,229,255,0.16)'; // неон; п31.2 — колір теми pal.sensorFrame
export function drawSensorFrame(
  ctx: CanvasRenderingContext2D,
  at: { x: number; y: number },
  range: number,
  cell: number,
  ch: number
): void {
  ctx.setLineDash([3, 4]);
  ctx.strokeStyle = pal.sensorFrame;
  const y0 = Math.max(0, (at.y - range) * cell);
  const y1 = Math.min(ch, (at.y + range + 1) * cell);
  ctx.strokeRect((at.x - range) * cell, y0, (2 * range + 1) * cell, y1 - y0);
  ctx.setLineDash([]);
}

export function drawFighterSprite(ctx: CanvasRenderingContext2D, f: FighterSprite): void {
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
  dimFog = false,
  district?: TerrainLook,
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
    // п23.7 (ADR-0198): у бою району — тайл району того самого виду
    const da = districtAtlas(district);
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
function drawFeatureTile(
  ctx: CanvasRenderingContext2D,
  c: TerrainCell,
  cell: number,
  da: { img: CanvasImageSource; sy: number } | null
): void {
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
  district?: TerrainLook,
  dimFog = false
): void {
  if (!cells.some((c) => c.feature === 'balcony' || c.feature === 'lamp')) return; // без особливостей — канва як до п26.5
  const da = districtAtlas(district);
  const alpha = (c: TerrainCell): number => (dimFog && !c.visible ? LOW_CRATE_FOG_ALPHA : 1);
  ctx.save();
  for (const c of cells) {
    if (c.feature !== 'lamp') continue;
    if (dimFog) ctx.globalAlpha = alpha(c);
    ctx.fillStyle = LAMP_GLOW;
    for (const r of [1.6, 1.1, 0.6]) {
      ctx.beginPath();
      ctx.arc((c.x + 0.5) * cell, (c.y + 0.5) * cell, r * cell, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (const c of cells)
    if (c.feature === 'balcony' || c.feature === 'lamp') {
      if (dimFog) ctx.globalAlpha = alpha(c);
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
  dimFog = false,
  district?: TerrainLook
): void {
  if (!cells.some((c) => c.water === true)) return;
  // п23.7 (ADR-0198): у бою району — мальований тайл води (ряд Порту атласа районів); п30.9 — безодня «того боку»
  const da = districtAtlas(district);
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

// eslint-disable-next-line complexity -- Т.503 (п53.2): знімає п53.12 (поділ render.ts)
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
  day = 0 // п28.6 (ADR-0233): сила дня 0..1 — відтінок поверх терену, під туманом (0 — ніч, як до п28.6)
): void {
  // фон на весь buffer (при трясці translate оголює край — колір збігається з CSS-тлом); п31.2 — тло теми
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);
  // мапа видимості для м'якого краю туману (сусідство за 4 напрямками)
  const vis = visibleKeys(cells);
  const art = baseArt(base, cells);
  if (metroBgImg !== null && metroTilesImg !== null) {
    // цілісна картина підлоги: cover на весь buffer, центр — у центрі канви
    // (квадратний ассет у квадратну канву 960×960 — рівномірний масштаб)
    const floor = art?.floor ?? lookFloor(district) ?? metroBgImg;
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
    // стіни — на blocked-клітинках (за мапою рельєфу); Т.146 (ADR-0127): сусідні стіни — одна
    // маса з чвертей того самого тайла (wallQuads), одиночна — тайл цілком, як раніше
    const { walls } = cellSets(cells); // #765: кеш між кадрами
    const isWall = (x: number, y: number): boolean => walls.has(x + ',' + y);
    // п23.7 (ADR-0198): у бою району — стіна району (кол. 0 його ряду), стик чвертями — той самий
    const da = districtAtlas(district);
    const wallImg = art?.tiles ?? da?.img ?? metroTilesImg;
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
    // декори — рідкий детермінований розклад на відкритих (без RNG); п20.2: не під ящиком
    for (const c of cells) {
      if (art !== null || (district === 'beyond' && beyondTilesImg !== null)) break; // п27.7: у штурмі бази декору метро (уламки авто, голограми) немає; п30.9 — і «по той бік»
      if (c.blocked || c.low === true || c.water === true || c.feature !== undefined) continue; // п26.5: не під особливістю
      const dcol = decorCol(c.x, c.y);
      if (dcol === null) continue;
      // п43.5 (Т.430, ADR-0282; 230 (б)): уламки авто з атласа метро — лише на підлозі метро; на підлогах районів вони
      // читались як перешкода (клітинка прохідна)
      if (district !== undefined && district !== 'beyond' && dcol === METRO_DECOR_COL['уламки']) continue; // «той бік» без ассетів — як метро
      ctx.drawImage(metroTilesImg, dcol * METRO_TILE, 0, METRO_TILE, METRO_TILE, c.x * cell, c.y * cell, cell, cell);
    }
    drawFeatures(ctx, cells, cell, district); // п26.5: балкони й ліхтарі — під бійцями й туманом
    drawWater(ctx, cells, cell, false, district);
    drawLowCrates(ctx, cells, cell, false, district, art);
    // п28.6 (ADR-0233): денне світло — до туману: клітинки поза оглядом знебарвлюються й приглушуються, як уночі
    paintDaylight(ctx, 0, 0, w, h, day);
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
  } else {
    // фолбек: два тони (відкритий / завалений) × туман/видимо, відтінок — хеш
    for (const c of cells) {
      ctx.fillStyle = terrainShade(c.x, c.y, c.blocked, c.visible, pal);
      ctx.fillRect(c.x * cell, c.y * cell, cell - 1, cell - 1);
    }
    drawFeatures(ctx, cells, cell, district, true);
    drawWater(ctx, cells, cell, true, district);
    drawLowCrates(ctx, cells, cell, true, district);
    // тонка сітка: 1px у проміжках між клітинками (стовпці і рядки)
    ctx.fillStyle = pal.grid;
    const cols = Math.floor(w / cell);
    const rows = Math.floor(h / cell);
    for (let i = 1; i < cols; i++) ctx.fillRect(i * cell - 1, 0, 1, h);
    for (let j = 1; j < rows; j++) ctx.fillRect(0, j * cell - 1, w, 1);
  }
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
export function drawGeoTerrain(ctx: CanvasRenderingContext2D, w: number, h: number, cell: number): void {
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
    const { w: iw, h: ih } = imgSize(geoMapImg);
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(geoMapImg, Math.round((w - dw) / 2), Math.round((h - dh) / 2), Math.round(dw), Math.round(dh));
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

// --- П6.14: UX прицілювання — обведення валідних цілей і шанс попадання ---

// Обведення цілі — бурштиновий неон П12.7 (ADR-0064), плашка шансу — бурштин.
// Т.44 (рішення власника «контур + легка заливка»): зона ходу вибраного оперативника.
// keys — досяжні клітинки (ключі "x,y", без клітинки оперативника); контур обводить
// зону разом із клітинкою оперативника і зсунутий на 1 px усередину клітинок.
// Порожня зона — нічого не малюється.
export const REACH_FILL = 'rgba(127,226,160,0.09)';
export const REACH_OUTLINE = 'rgba(127,226,160,0.75)'; // REACH_* — неон; п31.2 — pal.reachFill / pal.reachOutline
const REACH_OUTLINE_W = 2;
export function drawReachZone(
  ctx: CanvasRenderingContext2D,
  keys: ReadonlySet<string>,
  origin: { x: number; y: number },
  cell: number
): void {
  if (keys.size === 0) return;
  const zone = new Set(keys).add(origin.x + ',' + origin.y);
  ctx.save();
  ctx.fillStyle = pal.reachFill;
  for (const k of keys) {
    const i = k.indexOf(',');
    ctx.fillRect(Number(k.slice(0, i)) * cell + 1, Number(k.slice(i + 1)) * cell + 1, cell - 2, cell - 2);
  }
  ctx.strokeStyle = pal.reachOutline;
  ctx.lineWidth = REACH_OUTLINE_W;
  ctx.beginPath();
  for (const e of zoneOutlineSegments(zone)) {
    ctx.moveTo(e.x1 * cell + e.nx, e.y1 * cell + e.ny - e.e1);
    ctx.lineTo(e.x2 * cell + e.nx, e.y2 * cell + e.ny + e.e2);
  }
  ctx.stroke();
  ctx.restore();
}

// Т.44: прев'ю шляху — ламана через центри клітинок від оперативника до цілі, коло в кінці
// і плашка ціни «<число> AP» біля цілі. Колір: AP вистачає — зелений, не вистачає — червоний.
// Ширина тексту — оцінка 9 px на знак (як у drawChanceLabel: без measureText, якого немає
// в мок-контексті jsdom); текст вирівняно по центру плашки, тож похибка оцінки симетрична.
// Порожній шлях — нічого не малюється.
const PATH_OK = 'rgba(127,226,160,0.95)';
const PATH_SHORT = 'rgba(255,156,156,0.95)';
const PATH_LABEL_BG = 'rgba(6,10,20,0.9)';
const PATH_W = 4;
const PATH_END_R = 7;
export interface PathPreview {
  from: { x: number; y: number }; // клітинка оперативника
  path: ReadonlyArray<{ x: number; y: number }>; // клітинки шляху без стартової
  ap: number; // ціна шляху
  affordable: boolean;
  cell: number;
  cw: number; // ширина buffer'а канви, px
  px?: number; // px buffer'а на CSS px (> 1 — канву показано зменшеною); 1 — без масштабу
  area?: LabelArea; // п41.5 (ADR-0279; 235 (а)): видима частина світу збільшеного поля — плашка «N AP» у її межах
  cover?: 'half' | 'full' | null; // п20.5: щиток укриття на клітинці цілі (previewCover); без поля — без щитка
}
export function drawPathPreview(ctx: CanvasRenderingContext2D, p: PathPreview): void {
  const goal = p.path.at(-1);
  if (!goal) return;
  const mid = (c: { x: number; y: number }): [number, number] => [c.x * p.cell + p.cell / 2, c.y * p.cell + p.cell / 2];
  const color = p.affordable ? PATH_OK : PATH_SHORT;
  // Т.119: канву показано зменшеною (iPad — ×0,58, телефон — ×0,2) — текст плашки не дрібніший
  // за PATH_LABEL_MIN_CSS CSS px, лінія шляху — за 2 CSS px, коло цілі — за 3,5 CSS px
  const px = p.px ?? 1;
  const k = pathLabelScale(px);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(PATH_W, 2 * px);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(...mid(p.from));
  for (const c of p.path) ctx.lineTo(...mid(c));
  ctx.stroke();
  const [gx, gy] = mid(goal);
  // п20.5: укриття на цілі — щиток замість кола (колір шляху лишається на лінії й плашці)
  if (p.cover) drawCoverShield(ctx, gx, gy, p.cover, Math.max(1, (3.5 * px) / PATH_END_R));
  else {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(gx, gy, Math.max(PATH_END_R, 3.5 * px), 0, Math.PI * 2);
    ctx.fill();
  }
  const text = p.ap + ' AP';
  const prev = p.path.length > 1 ? p.path[p.path.length - 2] : p.from; // клітинка перед ціллю
  const box = pathLabelBox(goal, p.cell, text.length * PATH_LABEL_CHAR_W * k, p.cw, k, prev.x > goal.x, p.area);
  ctx.fillStyle = PATH_LABEL_BG;
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.lineWidth = Math.max(1, Math.round(k));
  ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
  ctx.fillStyle = color;
  ctx.font = 'bold ' + Math.ceil(15 * k - 1e-9) + 'px monospace'; // угору — не дрібніше за 12 CSS px
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, box.x + box.w / 2, box.y + box.h / 2 + 0.5);
  ctx.restore();
}

// п20.5 (ADR-0169; рішення власника п20.1 «А. Щиток у прев'ю ходу»): щиток на місці кола цілі ходу —
// повне укриття — залитий, пів — залита ліва половина, порожня — темна; контур кольору щитка.
// k — масштаб, як у кола цілі: на зменшеній канві (телефон) щиток не дрібніший за 3,5 CSS px радіуса кола.
// п38.3 (ADR-0275): колір щитка — pal.coverShield (акцент теми); стала — колір неону, як до п38.3
export const COVER_SHIELD_COLOR = '#7fd8ff';
export const COVER_SHIELD_H = 24;
export function drawCoverShield(ctx: CanvasRenderingContext2D, cx: number, cy: number, level: 'half' | 'full', k = 1): void {
  const h = COVER_SHIELD_H * k;
  const w = h * 0.8;
  const top = cy - h / 2;
  const shield = (): void => {
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, top);
    ctx.lineTo(cx + w / 2, top);
    ctx.lineTo(cx + w / 2, top + h * 0.45);
    ctx.quadraticCurveTo(cx + w / 2, top + h * 0.85, cx, top + h);
    ctx.quadraticCurveTo(cx - w / 2, top + h * 0.85, cx - w / 2, top + h * 0.45);
    ctx.closePath();
  };
  ctx.save();
  shield();
  ctx.fillStyle = PATH_LABEL_BG;
  ctx.fill();
  ctx.save();
  if (level === 'half') {
    ctx.beginPath();
    ctx.rect(cx - w / 2 - 1, top - 1, w / 2 + 1, h + 2);
    ctx.clip();
  }
  shield();
  ctx.fillStyle = pal.coverShield;
  ctx.fill();
  ctx.restore();
  shield();
  ctx.lineWidth = Math.max(1.5, 1.5 * k);
  ctx.strokeStyle = pal.coverShield;
  ctx.stroke();
  ctx.restore();
}

export const TARGET_FRAME_COLOR = 'rgba(255,179,71,0.9)';
export const CHANCE_LABEL_BG = 'rgba(10,13,18,0.85)';
export const CHANCE_LABEL_TEXT = '#ffcf5c';

export interface TargetFrame {
  gx: number; // клітинка цілі
  gy: number;
  cell: number;
}

// Обведення клітинки валідної цілі у зведеному режимі пострілу: пунктирна рамка
// строго в межах клітинки (урок П6.6 — не бруднити проміжки), dash скидається
// save/restore (стан кадру не витікає у подальше малювання).
export function drawTargetFrame(ctx: CanvasRenderingContext2D, f: TargetFrame): void {
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = TARGET_FRAME_COLOR;
  ctx.lineWidth = 2;
  ctx.strokeRect(f.gx * f.cell + 2, f.gy * f.cell + 2, f.cell - 4, f.cell - 4);
  ctx.restore();
}

export interface ChanceLabel {
  gx: number; // клітинка цілі
  gy: number;
  cell: number;
  cw: number; // ширина buffer'а канви (px) — clamp правого краю
  text: string; // наприклад '~62%'
  area?: LabelArea; // п41.5 (ADR-0279; 235 (а)): видима частина світу збільшеного поля — краї плашки за нею
}

// Шанс попадання біля клітинки цілі: темна плашка з неоновим текстом над
// клітинкою (біля верхнього краю канви — під нею). Ширина — оцінка 6px на
// символ моноширинного шрифту 10px (без measureText — мок-контекст jsdom його
// не реалізує), за правий край канви не виходить.
export function drawChanceLabel(ctx: CanvasRenderingContext2D, l: ChanceLabel): void {
  const w = l.text.length * 6 + 4;
  const h = 13;
  const v = l.area;
  // ціль за краєм виду — межі канви, як без збільшення (плашка лишається біля цілі)
  const inView =
    v !== undefined && (l.gx + 1) * l.cell > v.x && l.gx * l.cell < v.x + v.w && (l.gy + 1) * l.cell > v.y && l.gy * l.cell < v.y + v.h;
  const a = inView ? v : { x: 0, y: 0, w: l.cw, h: Infinity };
  let x = l.gx * l.cell + 1;
  if (x + w > a.x + a.w) x = a.x + a.w - w - 1;
  if (x < a.x + 1) x = a.x + 1;
  let y = l.gy * l.cell >= a.y + h + 1 ? l.gy * l.cell - (h + 1) : (l.gy + 1) * l.cell + 1;
  if (y + h > a.y + a.h) y = a.y + a.h - h - 1; // ціль біля нижнього краю видимого — плашка в межах
  ctx.fillStyle = CHANCE_LABEL_BG;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = CHANCE_LABEL_TEXT;
  ctx.font = '10px monospace';
  ctx.textBaseline = 'top';
  ctx.fillText(l.text, x + 2, y + 2);
}

// П6.13 (П12.7, ADR-0064): неонові трасери/спалахи у гамі Рубіжу — холодний
// ціан у гравця («Рубіж»), пурпур-маджента у демонів Розриву, спалах влучання
// і маркери дозору — бурштин; свічення — shadowBlur навколо лінії/кільця
// (обов'язково скидається). Глітч-акценти — лише в подієвих кадрах нижче,
// статичний шар не зашумлюється (читабельність пріоритет, ADR-0064).
// трасер своїх — pal.tracer (п38.3, ADR-0275: акцент теми; неон — ціан #00e5ff); хвіст перехоплювача й пил смерті
// свого — поза шістьма знаками рішення 3 ADR-0275, лишаються ціаном «Рубіжу» в усіх темах (аудит PR #742)
const TRACER_PLAYER = '#00e5ff';
const TRACER_RIFT = '#ff2e88';
const IMPACT = '#ffb347';
const TRACER_GLOW = 6; // радіус свічення трасера
const IMPACT_GLOW = 8; // радіус свічення спалаху
// П14.4 (ADR-0064): подієві ефекти 2.0 — вибух гранати і числа пошкоджень.
// Зона вибуху — дзеркало прев'ю гранати у battle.ts (пунктирні бурштинові
// рамки); частинки — бурштин/помаранчевий спалах; числа: пошкодження —
// бурштин, зцілення — зелений (колір крапок шляху, П6.14).
const BOOM_ZONE = 'rgba(255,159,64,0.8)';
const BOOM_SPARK_ALT = '#ff7b2e';
const DMG_NUM = '#ffb347';
const HEAL_NUM = '#7fe2a0';
const MISS_WORD = '#e6edf7'; // п43.4: «промах» — світле слово, не колір шкоди
const DNUM_RISE = 16; // підйом числа за тривалість анімації, px
const BOOM_CALM_R = 14; // Т.144 (ADR-0125): нерухоме кільце вибуху за «менше руху», px
const IMPACT_CALM_R = 6; // Т.144: нерухоме кільце влучання, px

// п17.5 (рішення власника «А. Удар без трасера»): удар гончака — три паралельні риски кігтів
// навскіс через ціль (колір гончака), ростуть за grow 0..1 і гаснуть за alpha; без кулі,
// спалаху дула й іскор. «Менше руху» — одразу повні риски.
const CLAW = '#ff3b30';
const CLAW_LEN = 13; // півдовжина риски, px
const CLAW_GAP = 6; // відстань між рисками, px
function drawClawSlash(ctx: CanvasRenderingContext2D, x: number, y: number, grow: number, alpha: number): void {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = CLAW;
  ctx.lineWidth = 2;
  ctx.shadowColor = CLAW;
  ctx.shadowBlur = IMPACT_GLOW;
  for (let k = -1; k <= 1; k++) {
    const ox = x + k * CLAW_GAP;
    const oy = y - CLAW_LEN;
    ctx.beginPath();
    ctx.moveTo(ox + CLAW_LEN * 0.6, oy);
    ctx.lineTo(ox + CLAW_LEN * 0.6 - 1.2 * CLAW_LEN * grow, oy + 2 * CLAW_LEN * grow);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}
const OW_CALM_R = 8; // Т.144: нерухоме кільце дозору, px
// Т.132 (ADR-0121): спалах дула, іскри влучання, пил розчинення
const MUZZLE_FLASH_SHARE = 0.35; // частка польоту кулі зі спалахом дула
const FLASH_CORE = '#f4fdff'; // світле ядро спалаху
const SPARK_HOT = '#fff3b0'; // гарячі іскри (через одну — бурштин IMPACT)
const DUST = 8; // частинок розчинення

// Підказка якоря дула для трасера бою (фідбек власника 2026-10-22): сторона
// стрільця і ЧИ ФЛІПНУТИЙ кадр (фактичний напрямок погляду цього кадру —
// його знає лише викликаючий шар бою, battle.ts). Суто відображення: без
// підказки трасер малюється від центру клітинки, як раніше (геосцена).
export interface MuzzleHint {
  side: 'player' | 'alien';
  flip: boolean;
  kind?: EnemyKind; // п17.5: тип стрільця-ворога — якір дула (без поля — демон)
  turret?: boolean; // п18.5 (ADR-0157): стрілець — турель, дуло — кінчик ствола (turretMuzzle)
}

// п27.6 (ADR-0225): кадр дії ролі — кольори наявних констант: зелений числа зцілення, колір трасера своїх (pal.tracer),
// бурштин головної дії (ADR-0115).
const ROLE_AID = HEAL_NUM;
const ROLE_AIM = '#FFB454';
export function drawRoleFrame(ctx: CanvasRenderingContext2D, a: RoleAnim, t: number, cell: number): void {
  const cx = a.at.x * cell + cell / 2;
  const cy = a.at.y * cell + cell / 2;
  const calm = a.calm === true;
  ctx.globalAlpha = calm ? 1 - t : t < 0.7 ? 1 : (1 - t) / 0.3;
  ctx.lineWidth = 2;
  if (a.act === 'aid') {
    ctx.strokeStyle = ROLE_AID;
    ctx.fillStyle = ROLE_AID;
    const s = cell * (calm ? 0.18 : 0.1 + 0.12 * Math.min(1, t * 2)); // хрест виростає
    const lift = calm ? 0 : cell * 0.2 * t;
    ctx.fillRect(cx - s / 3, cy - s - lift, (2 * s) / 3, 2 * s);
    ctx.fillRect(cx - s, cy - s / 3 - lift, 2 * s, (2 * s) / 3);
    for (let k = 0; k < 2; k++) {
      const r = calm ? cell * 0.42 : cell * (0.2 + 0.3 * Math.max(0, t - k * 0.25));
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (a.act === 'dash') {
    ctx.strokeStyle = pal.tracer;
    for (let k = 0; k < 3; k++) {
      const y = cy - cell * 0.25 + k * cell * 0.25;
      const off = calm ? cell * 0.15 : cell * (0.1 + 0.45 * t);
      const len = cell * (calm ? 0.25 : 0.15 + 0.25 * (1 - t));
      for (const sgn of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + sgn * (cell * 0.3 + off), y);
        ctx.lineTo(cx + sgn * (cell * 0.3 + off + len), y);
        ctx.stroke();
      }
    }
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.45, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.strokeStyle = ROLE_AIM;
    const r = calm ? cell * 0.3 : cell * (0.7 - 0.4 * Math.min(1, t * 1.6)); // приціл стискається на цілі
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    for (let k = 0; k < 4; k++) {
      const ang = (k * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * (r - 5), cy + Math.sin(ang) * (r - 5));
      ctx.lineTo(cx + Math.cos(ang) * (r + 6), cy + Math.sin(ang) * (r + 6));
      ctx.stroke();
    }
  }
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}

// п43.4 (ADR-0282; 229 (г)): поява покликаного ворога. Розрив — еліпс пурпуру Розриву під ногами: розкривається
// (перша половина кадру) з іскрами, наприкінці гасне; фігура проступає знизу вгору (кліп від ніг) і проявляється.
// «Менше руху» чи вимкнений тумблер «Анімація» (calm) — без розриву й іскор: фігура лише проявляється на місці.
const APPEAR_RIFT = '#ff2e88';
const APPEAR_CORE = '#ffb8e0';
function drawAppearFrame(ctx: CanvasRenderingContext2D, a: AppearAnim, t: number, cell: number, r: number, cw: number): void {
  const cx = a.at.x * cell + cell / 2;
  const cy = a.at.y * cell + cell / 2;
  const view: UnitSpriteView = {
    side: a.side,
    cx,
    cy,
    r,
    hp: a.hp,
    maxHp: a.hpMax,
    selected: false,
    overwatch: false,
    kind: a.enemyKind,
    figure: a.figure,
    ring: unitRing(a.side, a.unitId, a.enemyKind),
    ...(a.brood !== undefined ? { aura: BROOD_COLORS[a.brood] } : {}),
    ...(a.champion === true ? { crown: true } : {}),
  };
  if (a.calm === true) {
    ctx.globalAlpha = t;
    drawUnitSprite(ctx, view);
    ctx.globalAlpha = 1;
    return;
  }
  const ry0 = cy + RING_DY; // центр розриву — під ногами, як кільце
  const open = appearRift(t);
  const fade = t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25; // розрив гасне в останній чверті
  const rx = 4 + (cell * 0.42 - 4) * open;
  const ry = 2 + (cell * 0.14 - 2) * open;
  ctx.save();
  ctx.globalAlpha = 0.35 * fade;
  ctx.fillStyle = APPEAR_RIFT;
  ctx.beginPath();
  ctx.ellipse(cx, ry0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = fade;
  ctx.strokeStyle = APPEAR_CORE;
  ctx.lineWidth = 2;
  ctx.shadowColor = APPEAR_RIFT;
  ctx.shadowBlur = IMPACT_GLOW;
  ctx.beginPath();
  ctx.ellipse(cx, ry0, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  // фігура: кліп від низу клітинки вгору — проступає знизу; прозорість росте разом із кліпом
  const k = appearReveal(t);
  if (k > 0) {
    const bottom = a.at.y * cell + cell;
    const top = unitFrameOrigin(cx, cy).y; // верх кадру фігури
    const edge = bottom - (bottom - top) * k;
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - cell / 2, edge, cell, bottom - edge);
    ctx.clip();
    ctx.globalAlpha = 0.4 + 0.6 * k;
    drawUnitSprite(ctx, view);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  // іскри розриву — поверх фігури, гаснуть разом із розривом
  ctx.globalAlpha = fade;
  for (let i = 0; i < APPEAR_SPARKS; i++) {
    const o = appearSparkOffset(a.at, i, t);
    ctx.fillStyle = i % 2 === 0 ? APPEAR_CORE : APPEAR_RIFT;
    ctx.fillRect(Math.min(Math.max(Math.round(cx + o.dx * cell) - 1, 0), cw - 3), Math.max(Math.round(ry0 + o.dy * cell) - 1, 0), 3, 3);
  }
  ctx.globalAlpha = 1;
}

// П6.9: пульс радара геосцени — кільце від бази до maxR, що гасне.
// Клітинка і радіус силуету не потрібні (cell/r — параметри бойовища).
function drawGeoPulseFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'gpulse' }>, t: number): void {
  ctx.globalAlpha = 0.6 * (1 - t);
  ctx.strokeStyle = pal.radar;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(a.cx, a.cy, a.calm === true ? a.maxR : 2 + (a.maxR - 2) * t, 0, Math.PI * 2); // Т.144: спокійно — кільце на місці
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}

// П14.5 (ADR-0072/0064): скан-радар 2.0 — розвиток пульсу П6.9. У зоні
// виявлення (замикання по X — світ циліндричний): сектор-розгортка робить
// повний оберт за тривалість і гасне; два кільця розходяться від бази до
// краю зони і гаснуть. Свічення скидається; невиявлені НЛО не підсвічуються
// (туман — ADR-0006/0032). Копії зони за межами канви з'являються з краю
// (куля по X): малюємо зсунуті копії, що перетинають канву (cw — ширина).
function drawGeoScanFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'gscan' }>, t: number, cell: number, cw: number): void {
  const fade = 1 - t;
  const offsets = [0, -WORLD_W * cell, WORLD_W * cell].filter(
    (o) => o === 0 || (cw !== Number.POSITIVE_INFINITY && a.cx + o - a.maxR < cw && a.cx + o + a.maxR > 0)
  );
  for (const o of offsets) {
    const cx = a.cx + o;
    // Т.144 (ADR-0125): «менше руху» — нерухоме кільце-спалах на краю зони, без розгортки
    if (a.calm === true) {
      ctx.globalAlpha = 0.6 * fade;
      ctx.strokeStyle = pal.radar;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, a.cy, a.maxR, 0, Math.PI * 2);
      ctx.stroke();
      continue;
    }
    // кільце, що розходиться (спадкоємець пульсу П6.9)
    ctx.globalAlpha = 0.6 * fade;
    ctx.strokeStyle = pal.radar;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, a.cy, 2 + (a.maxR - 2) * t, 0, Math.PI * 2);
    ctx.stroke();
    // друге кільце — ближче до бази, слабше (глибина розгортки)
    ctx.globalAlpha = 0.35 * fade;
    ctx.beginPath();
    ctx.arc(cx, a.cy, 2 + (a.maxR - 2) * t * 0.55, 0, Math.PI * 2);
    ctx.stroke();
    // сектор-розгортка: клин ~30°, що обертається на повний оберт за тривалість
    const ang = -Math.PI / 2 + t * Math.PI * 2;
    ctx.globalAlpha = 0.12 * fade;
    ctx.fillStyle = pal.radar;
    ctx.beginPath();
    ctx.moveTo(cx, a.cy);
    ctx.arc(cx, a.cy, a.maxR, ang - Math.PI / 6, ang);
    ctx.closePath();
    ctx.fill();
    // передній край розгортки — неоновий промінь (циан «Рубіжу», ADR-0064)
    ctx.globalAlpha = 0.5 * fade;
    ctx.beginPath();
    ctx.moveTo(cx, a.cy);
    ctx.lineTo(cx + Math.cos(ang) * a.maxR, a.cy + Math.sin(ang) * a.maxR);
    ctx.stroke();
  }
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}

// П14.5: хвіст траєкторії перехоплення — лінія останніх позицій винищувача
// (клітинки → px), згасає за прогресом; ціан «Рубіжу» з неоновим свіченням
// (свічення скидається); точки клімпляться у межі канви. Лише ≥ 2 точки.
function drawGeoTrailFrame(
  ctx: CanvasRenderingContext2D,
  a: Extract<Anim, { kind: 'gtrail' }>,
  t: number,
  cell: number,
  cw: number,
  ch: number
): void {
  if (a.points.length < 2) return;
  ctx.globalAlpha = 1 - t;
  ctx.strokeStyle = TRACER_PLAYER;
  ctx.lineWidth = 2;
  ctx.shadowColor = TRACER_PLAYER; // П6.13: неонове свічення хвоста
  ctx.shadowBlur = TRACER_GLOW;
  ctx.beginPath();
  for (let i = 0; i < a.points.length; i++) {
    const p = a.points[i];
    const px = Math.min(Math.max(p.x * cell + cell / 2, 0), cw - 1);
    const py = Math.min(Math.max(p.y * cell + cell / 2, 0), ch - 1);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}

// П14.4 (ADR-0072/0064): вибух гранати — зона «епіцентр + хрест»
// (дзеркало прев'ю гранати у battle.ts), спалах-кільце з епіцентру і
// розліт детермінованих частинок (≤ 12, без RNG — ADR-0003) з клімпом
// у межі канви.
function drawBoomFrame(
  ctx: CanvasRenderingContext2D,
  a: Extract<Anim, { kind: 'boom' }>,
  t: number,
  cell: number,
  cw: number,
  ch: number
): void {
  const cx = a.at.x * cell + cell / 2;
  const cy = a.at.y * cell + cell / 2;
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = BOOM_ZONE;
  for (const c of grenadeZone(a.at)) ctx.strokeRect(c.x * cell + 2, c.y * cell + 2, cell - 5, cell - 5);
  ctx.setLineDash([]);
  ctx.globalAlpha = 1 - t;
  ctx.strokeStyle = IMPACT;
  ctx.lineWidth = 3;
  ctx.shadowColor = IMPACT; // П6.13: свічення спалаху вибуху
  ctx.shadowBlur = IMPACT_GLOW;
  ctx.beginPath();
  ctx.arc(cx, cy, a.calm === true ? BOOM_CALM_R : 4 + 20 * t, 0, Math.PI * 2); // Т.144: спокійно — кільце на місці
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1;
  for (let i = 0; a.calm !== true && i < BOOM_PARTICLES; i++) {
    const o = boomParticleOffset(a.at, i, t);
    const px = Math.min(Math.max(cx + o.dx * cell, 0), cw - 2);
    const py = Math.min(Math.max(cy + o.dy * cell, 0), ch - 2);
    ctx.fillStyle = i % 2 === 0 ? IMPACT : BOOM_SPARK_ALT;
    ctx.fillRect(Math.round(px), Math.round(py), 2, 2);
  }
  ctx.globalAlpha = 1;
}

// П14.4: плаваюче число над ціллю — підйом (y спадає) і згасання (alpha) за
// прогресом кадру; ширина — оцінка N×6px без measureText (урок П6.14 —
// мок-контексти jsdom його не реалізують), клімп правого краю як
// drawChanceLabel; текст у межах канви.
function drawDamageNumberFrame(
  ctx: CanvasRenderingContext2D,
  a: Extract<Anim, { kind: 'dnum' }>,
  t: number,
  cell: number,
  cw: number
): void {
  // п22.7: 0 — поглинув «Щит»; п29.10 (280 (а)): поглинув «Оберіг» заклинача — «оберіг»
  // п43.4 (ADR-0282): промах — «промах» світлим
  const text =
    a.miss === true ? 'промах' : !a.heal && a.amount === 0 ? (a.ward === true ? 'оберіг' : 'щит') : (a.heal ? '+' : '-') + a.amount;
  const w = text.length * 6 + 4;
  const h = 13;
  let x = a.at.x * cell + (cell - w) / 2;
  if (x + w > cw) x = cw - w - 1;
  const base = a.at.y * cell >= h + 1 ? a.at.y * cell - (h + 1) : (a.at.y + 1) * cell + 1;
  const y = Math.round(base - (a.calm === true ? 0 : DNUM_RISE * t)); // підйом над ціллю; Т.144: спокійно — на місці
  ctx.globalAlpha = 1 - t; // згасання до кінця кадру
  ctx.fillStyle = CHANCE_LABEL_BG;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = a.miss === true ? MISS_WORD : a.heal ? HEAL_NUM : DMG_NUM;
  ctx.font = '11px monospace';
  ctx.textBaseline = 'top';
  ctx.fillText(text, x + 2, y + 2);
  ctx.globalAlpha = 1;
}

function drawMoveFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'move' }>, t: number, cell: number, r: number): void {
  const p = moveAnimPos(a, t, cell);
  // Т.144 (ADR-0125): «менше руху» — без ходьби по клітинках: боєць проявляється в цілі
  if (a.calm === true) {
    const dir = moveFacing(a.path, 1); // п43.5 (Т.430): у ціль — за останнім горизонтальним відрізком шляху
    ctx.globalAlpha = t;
    drawUnitSprite(ctx, {
      side: a.side,
      cx: p.cx,
      cy: p.cy,
      r,
      hp: a.hp,
      maxHp: a.hpMax,
      selected: a.selected,
      overwatch: a.overwatch,
      ring: unitRing(a.side, a.unitId, a.enemyKind),
      kind: a.enemyKind, // п17.5: ряд атласа за типом
      figure: a.figure, // п23.6: цивільний — свій силует і в русі
      ...(a.rune === true ? { rune: true } : {}), // п51.3 (аудит PR #887): руна кур'єра і в русі
      flip: dir !== 0 && dir !== (a.side === 'player' ? 1 : -1),
    });
    ctx.globalAlpha = 1;
    return;
  }
  // П6.12 (ADR-0031): кадри ходьби — з прогресу шляху, детерміновано
  // (2 кадри на клітинку, без RNG); у статиці малюється кадр «стій».
  const frame = Math.floor(t * Math.max(1, a.path.length - 1) * 2) % 2;
  // П14.3 (фідбек П14.2): фліп за напрямком руху — дзеркало кодом у шарі
  // відображення (детерміновано, без RNG; ядро і розкладка кадрів без змін);
  // нативні напрямки кадрів: оперативник — вправо, демон Розриву — вліво.
  // п43.5 (Т.430, ADR-0282): напрям — за відрізком шляху, яким боєць іде зараз (moveFacing), а не за кінцями шляху
  const dir = moveFacing(a.path, t);
  const native = a.side === 'player' ? 1 : -1;
  drawUnitSprite(ctx, {
    side: a.side,
    cx: p.cx,
    cy: p.cy,
    r,
    hp: a.hp,
    maxHp: a.hpMax, // П14.4: смуга HP під час руху
    selected: a.selected,
    overwatch: a.overwatch,
    ring: unitRing(a.side, a.unitId, a.enemyKind), // Т.129: кільце їде разом із бійцем
    kind: a.enemyKind, // п17.5: ряд атласа за типом
    figure: a.figure, // п23.6: цивільний — свій силует і в русі
    ...(a.rune === true ? { rune: true } : {}), // п51.3 (аудит PR #887): руна кур'єра і в русі
    frame,
    step: frame === 1 ? 2 : 1, // П14.3: двокадрова ходьба — walk1/walk2 (фолбек — frame)
    flip: dir !== 0 && dir !== native,
  });
}

function drawTracerFrame(
  ctx: CanvasRenderingContext2D,
  a: Extract<Anim, { kind: 'tracer' }>,
  t: number,
  cell: number,
  cw: number,
  ch: number,
  muzzle: MuzzleHint | undefined
): void {
  // п43.5 (Т.430, ADR-0282; фідбек власника 10.12.2026): у бою (є підказка дула) куля летить у корпус цілі
  // (UNIT_TORSO_DY над центром клітинки), а не в ноги — дуло теж на висоті корпусу, лінія пострілу не косить униз;
  // геосцена (без підказки) — як була, центр у центр; трасер бою з туману (стрілець не на полі, підказки немає) —
  // теж центр у центр (аудит PR #813: свідомий виняток, лінія з туману починається в першій видимій клітинці)
  const torso = muzzle !== undefined ? UNIT_TORSO_DY : 0;
  let x0 = a.from.x * cell + cell / 2;
  let y0 = a.from.y * cell + cell / 2;
  const x1 = a.to.x * cell + cell / 2;
  const y1 = a.to.y * cell + cell / 2 - torso;
  // Фідбек власника 2026-10-22: куля стартує з дулового спалаху кадру fire
  // (якір — MUZZLE_ANCHOR, геометрія та ж, що drawAtlasUnit, з віддачею кадру)
  // — лише з підказкою бойовища; без неї (геосцена) — від центру клітинки.
  const share = tracerShare(a);
  const calm = a.calm === true; // Т.144 (ADR-0125): «менше руху» — лінія пострілу на місці, без віддачі, спалаху дула й іскор
  if (a.melee === true) {
    // промах — бліді риски (удар повз), влучання — яскраві і гаснуть у фазі влучання
    const fade = calm || t < share ? 1 : 1 - (t - share) / (1 - share);
    drawClawSlash(ctx, x1, y1, calm ? 1 : Math.min(1, t / share), fade * (a.hit ? 1 : 0.45));
    return;
  }
  // Т.218 (відгук власника 27.11.2026; рішення «Центр корпусу на крутих»): бічний кадр пострілу на
  // цілі круто вгорі / внизу (понад 60° від горизонталі) дав би промінь перпендикулярно стволу — з
  // центру бійця. п21.6 (ADR-0180): вигляд з кадрами «угору» / «униз» стріляє з дула свого кадру;
  // з центру — лише вигляди без них (гончак; голем і око — з Т.226, ADR-0184).
  const aim = shotAim(a.from, a.to);
  const fromCentre = muzzle !== undefined && muzzle.turret !== true && aim !== undefined && !hasAimFrames(muzzle.side, muzzle.kind);
  if (muzzle !== undefined && !fromCentre) {
    const m =
      muzzle.turret === true
        ? turretMuzzle(muzzle.flip, x0, y0, calm ? 0 : recoilPx(t, share))
        : muzzlePoint(muzzle.side, muzzle.flip, x0, y0, calm ? 0 : recoilPx(t, share), muzzle.kind, aim);
    x0 = m.x;
    y0 = m.y;
  } else y0 -= torso; // з центру (крутий кут без своїх кадрів) — з корпусу стрільця
  const color = a.side === 'player' ? pal.tracer : TRACER_RIFT;
  if (t < share) {
    // фаза 1: куля летить — відрізок від стрільця до поточного «заголовка»
    const f = t / share;
    if (calm) {
      ctx.globalAlpha = 1 - 0.5 * f;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.globalAlpha = 1;
      return;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.shadowColor = color; // П6.13: неонове свічення трасера
    ctx.shadowBlur = TRACER_GLOW;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
    ctx.stroke();
    // Т.132 (ADR-0121): спалах дула — перша третина польоту кулі, гасне;
    // два кола: світле ядро і ореол кольору сторони
    if (muzzle !== undefined && !fromCentre && f < MUZZLE_FLASH_SHARE) {
      // Т.218: з центру — без спалаху дула
      const k = 1 - f / MUZZLE_FLASH_SHARE;
      ctx.shadowBlur = IMPACT_GLOW;
      ctx.globalAlpha = 0.55 * k;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x0, y0, 5 + 5 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = k;
      ctx.fillStyle = FLASH_CORE;
      ctx.beginPath();
      ctx.arc(x0, y0, 2 + 2 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1;
  } else if (a.hit) {
    // фаза 2: спалах у цілі — кільце, що росте і гасне, і іскри (Т.132, ADR-0121):
    // SPARKS квадратиків 3 px розлітаються й падають, у межах канви
    const f = (t - share) / (1 - share);
    ctx.globalAlpha = 1 - f;
    ctx.strokeStyle = IMPACT;
    ctx.lineWidth = 2;
    ctx.shadowColor = IMPACT; // П6.13: свічення спалаху
    ctx.shadowBlur = IMPACT_GLOW;
    ctx.beginPath();
    ctx.arc(x1, y1, calm ? IMPACT_CALM_R : 3 + 5 * f, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1;
    for (let i = 0; !calm && i < SPARKS; i++) {
      const o = sparkOffset(a.to, i, f);
      ctx.fillStyle = i % 2 === 0 ? SPARK_HOT : IMPACT;
      ctx.fillRect(Math.min(Math.max(x1 + o.dx - 1, 0), cw - 3), Math.min(Math.max(y1 + o.dy - 1, 0), ch - 3), 3, 3);
    }
    ctx.globalAlpha = 1;
  }
}

// Т.144 (ADR-0125): «менше руху» — загиблий просто згасає, без смуг і частинок
function drawCalmDeathFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'death' }>, t: number, cell: number, r: number): void {
  ctx.globalAlpha = 1 - t;
  drawUnitSprite(ctx, {
    side: a.side,
    cx: a.at.x * cell + cell / 2,
    cy: a.at.y * cell + cell / 2,
    r,
    hp: 0,
    maxHp: a.hpMax,
    selected: false,
    overwatch: false,
    pose: 'death',
    kind: a.enemyKind, // п17.5: кадр смерті свого типу
    turret: a.turret, // п18.5 (аудит PR #516): турель розчиняється своїм силуетом
    figure: a.figure, // п23.6: цивільний і якір — своїм силуетом
  });
  ctx.globalAlpha = 1;
}

function drawDeathFrame(
  ctx: CanvasRenderingContext2D,
  a: Extract<Anim, { kind: 'death' }>,
  t: number,
  cell: number,
  r: number,
  cw: number
): void {
  // Т.132 (ADR-0121): розчинення — кадр смерті розсипається смугами DISSOLVE_STRIP px
  // (поріг смуги — dissolveKept, без RNG) і блідне; угору летять частинки кольору сторони.
  const cx = a.at.x * cell + cell / 2;
  const cy = a.at.y * cell + cell / 2;
  const top = a.at.y * cell;
  ctx.save();
  ctx.beginPath();
  for (let k = 0; k * DISSOLVE_STRIP < cell; k++) {
    if (dissolveKept(k, t)) ctx.rect(cx - UNIT_DRAW / 2, top + k * DISSOLVE_STRIP, UNIT_DRAW, DISSOLVE_STRIP);
  }
  ctx.clip();
  ctx.globalAlpha = 1 - 0.6 * t;
  drawUnitSprite(ctx, {
    side: a.side,
    cx,
    cy,
    r,
    hp: 0,
    maxHp: a.hpMax, // П14.4: порожня смуга HP загиблого
    selected: false,
    overwatch: false,
    pose: 'death', // П14.2 (ADR-0072): кадр смерті з атласа; фолбек — матриця
    kind: a.enemyKind, // п17.5: кадр смерті свого типу
    turret: a.turret, // п18.5 (аудит PR #516): турель розчиняється своїм силуетом
    figure: a.figure, // п23.6: цивільний і якір — своїм силуетом
  });
  ctx.restore();
  if (t > 0) {
    ctx.globalAlpha = 1 - t;
    ctx.fillStyle = a.side === 'player' ? TRACER_PLAYER : TRACER_RIFT;
    for (let i = 0; i < DUST; i++) {
      const dx = -20 + i * 5;
      const dy = 10 - Math.round((30 * t * ((i % 3) + 1)) / 3);
      ctx.fillRect(Math.min(Math.max(cx + dx, 0), cw - 2), Math.max(cy + dy, 0), 2, 2);
    }
    ctx.globalAlpha = 1;
  }
}

// owflash: кільце дозору, що росте і гасне (неон — колір маркера дозору; п31.2 — колір дозору теми pal.owFlash)
function drawOwFlashFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'owflash' }>, t: number, cell: number): void {
  ctx.globalAlpha = 1 - t;
  ctx.strokeStyle = pal.owFlash;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(a.at.x * cell + cell / 2, a.at.y * cell + cell / 2, a.calm === true ? OW_CALM_R : 4 + 6 * t, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}

// Один кадр анімаційного шару (малюється поверх статичного стану).
// move — силует у проміжній позиції; tracer — куля летить від стрільця до цілі,
// при влучанні друга фаза — спалах-кільце; death — згасання силуета; owflash —
// пульсуюче кільце дозору; gpulse — пульс радара геосцени; boom (П14.4) —
// вибух гранати: зона «епіцентр + хрест», спалах-кільце і розліт частинок;
// dnum (П14.4) — плаваюче число пошкодження/зцілення над ціллю; role (п27.6) — кадр дії ролі; gscan (П14.5)
// — скан-радар 2.0: сектор-розгортка + кільця, що гаснуть; gtrail (П14.5) —
// хвіст перехоплення, що згасає. Усі
// координати — у межах клітинок (урок П6.6); cw/ch — розміри buffer'а канви
// (клімп частинок і тексту у межі; за замовчуванням — без обмеження).
export function drawAnimFrame(
  ctx: CanvasRenderingContext2D,
  a: Anim,
  now: number,
  cell: number,
  r: number,
  cw = Number.POSITIVE_INFINITY,
  ch = Number.POSITIVE_INFINITY,
  muzzle?: MuzzleHint
): void {
  const t = animT(a, now);
  switch (a.kind) {
    case 'gpulse':
      drawGeoPulseFrame(ctx, a, t);
      return;
    case 'gscan':
      drawGeoScanFrame(ctx, a, t, cell, cw);
      return;
    case 'gtrail':
      drawGeoTrailFrame(ctx, a, t, cell, cw, ch);
      return;
    case 'boom':
      drawBoomFrame(ctx, a, t, cell, cw, ch);
      return;
    // п29.10 (ADR-0244): снаряд «Грому», струмінь «Гейзера», поява хмари шашки, хвиля глушника
    case 'shell':
      drawShellFrame(ctx, a, t, cell);
      return;
    case 'jet':
      drawJetFrame(ctx, a, t, cell);
      return;
    case 'smoke':
      drawSmokePuffFrame(ctx, a, t, cell);
      return;
    case 'jam':
      drawJamFrame(ctx, a, t, cell);
      return;
    case 'voice':
      drawVoiceFrame(ctx, a, t, cell);
      return;
    // п27.6 (ADR-0225; 168 (а)): дії ролей — кадр поверх клітинки; «менше руху» — нерухомий знак, що згасає
    case 'role':
      drawRoleFrame(ctx, a, t, cell);
      return;
    case 'ward':
      drawWardFrame(ctx, a, t, cell);
      return;
    case 'appear':
      drawAppearFrame(ctx, a, t, cell, r, cw);
      return;
    case 'dnum':
      drawDamageNumberFrame(ctx, a, t, cell, cw);
      return;
    case 'move':
      drawMoveFrame(ctx, a, t, cell, r);
      return;
    case 'tracer':
      drawTracerFrame(ctx, a, t, cell, cw, ch, muzzle);
      return;
    case 'death':
      if (a.calm === true) drawCalmDeathFrame(ctx, a, t, cell, r);
      else drawDeathFrame(ctx, a, t, cell, r, cw);
      return;
    case 'owflash':
      drawOwFlashFrame(ctx, a, t, cell);
      return;
  }
}
