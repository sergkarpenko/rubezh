// src/render-theme.ts — спільне для шару відображення (п53.12, поділ render.ts):
// палітра канви за темою (п31.2, ADR-0261 п. 2), піксель-спрайти в offscreen-канвасі
// (П6.12, ADR-0031), тип завантажувача ассетів і розміри завантаженого зображення.
// Решта шару — render-units.ts, render-terrain.ts, render-geo.ts, render-aim.ts, render-fx.ts;
// зовнішній код імпортує все з фасаду src/render.ts.

import { entryOf } from './core/lookup';
import { type PixelSprite } from './core/sprites';
import { CANVAS_PALETTES, type CanvasPalette, type ThemeId } from './core/canvas-palette';

// П12.7: рамка вибору (#9adfff) і пульс сенсорної сітки (#00e5ff) — гама ціану «Рубіжу» (ADR-0064);
// п31.2 (ADR-0261 п. 2): ці й інші кольори ліній, підсвіток, туману й тла — з палітри канви теми (pal нижче)

// --- п31.2 (ADR-0261 п. 2): палітра канви за темою ---
// Тема — вибір гравця поза сейвом (src/ui/theme.ts); шар відображення ставить її сюди (onApply), рендер поля бою
// й мапи читає кольори з pal. Типово — «Неон + латунь» (кольори як до п31.2): тести без теми малюють як раніше.
export let pal: CanvasPalette = CANVAS_PALETTES.neon;
export function setCanvasTheme(id: ThemeId): void {
  pal = CANVAS_PALETTES[id];
}
export function canvasPalette(): CanvasPalette {
  return pal;
}
export function themeOf(p: CanvasPalette): ThemeId {
  return (Object.keys(CANVAS_PALETTES) as ThemeId[]).find((id) => CANVAS_PALETTES[id] === p) ?? 'neon';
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
  dayMix = new WeakMap();
}

// Т.702 (ADR-0344): картина за силою дня `k` (0 — ніч, 1 — день). Уночі й удень — сама картина; світанок і смеркання —
// точна суміш обох (ніч × (1 − k) + день × k, разом з альфою тайлів) в offscreen-канвасі, раз на пару картин і силу:
// сила міняється лише з тіком гри, тож кадр малює готову суміш. Денна картина ще не завантажена — нічна, без плівки;
// немає канвасу — ближча з двох.
let dayMix = new WeakMap<object, { day: CanvasImageSource; k: number; img: CanvasImageSource }>();
export function dayArt(night: CanvasImageSource, day: CanvasImageSource | null | undefined, k: number): CanvasImageSource {
  if (day === null || day === undefined || k <= 0) return night;
  if (k >= 1) return day;
  const cached = dayMix.get(night);
  if (cached !== undefined && cached.day === day && cached.k === k) return cached.img;
  const { w, h } = imgSize(night);
  const cv = makeOffscreen?.(w, h) ?? null;
  const g = cv?.getContext('2d') ?? null;
  if (g === null) return k < 0.5 ? night : day;
  g.globalAlpha = 1 - k;
  g.drawImage(night, 0, 0, w, h);
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = k;
  g.drawImage(day, 0, 0, w, h);
  const img = cv as unknown as CanvasImageSource;
  dayMix.set(night, { day, k, img });
  return img;
}

// Т.702 (ADR-0344): тонкі лінії підказок розраховано на темну підлогу; на світлій денній — та сама лінія на темній
// підкладці, ширшій на DAY_CASING_W. Колір і товщина самої лінії — без змін, уночі (day = 0) підкладки немає.
const DAY_CASING = 'rgba(8,14,26,0.6)';
const DAY_CASING_W = 2.5;
export function strokeOnDay(ctx: CanvasRenderingContext2D, day: number, stroke: () => void): void {
  if (day > 0) {
    ctx.save();
    ctx.globalAlpha *= Math.min(1, day);
    ctx.strokeStyle = DAY_CASING;
    ctx.lineWidth += DAY_CASING_W;
    stroke();
    ctx.restore();
  }
  stroke();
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
export function drawPixelSprite(ctx: CanvasRenderingContext2D, def: PixelSprite, cx: number, cy: number, scale: number): void {
  const s = rasterSprite(def);
  const w = s.w * scale;
  const h = s.h * scale;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(s.img, Math.round(cx - w / 2), Math.round(cy - h / 2), w, h);
}

// Завантажувач ассета: фабрика інжектиться (браузер — Image, тести — мок), невдача — тихий фолбек.
export type LoadMetroAsset = (url: string, onLoad: (img: CanvasImageSource) => void) => void;

// Джерело з вимірюваними сторонами: CanvasImageSource — union без гарантії
// width/height (VideoFrame тощо); браузерний загрузчик дає HTMLImageElement.
type SizedImageSource = CanvasImageSource & { width: number; height: number };

// Розміри завантаженого ассета (звуження union — джерело завжди HTMLImageElement).
export function imgSize(img: CanvasImageSource): { w: number; h: number } {
  const sized = img as SizedImageSource;
  return { w: sized.width, h: sized.height };
}
