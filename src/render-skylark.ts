// ADR-0366 п. 18: «Жайвір» над полем — фігура з гвинтами й ціановим оком, тінь, пунктир клітинок, які він бачить, лічильник
// ходів і кадри запуску, зникнення та (ADR-0379 п. 20) падіння від променя Ока. Фігура — малюнок Gemini (п. 20; assets/skylark.webp, 96 × 96, конвертер —
// scripts/assets/convert_p82_t783.py), а доки його не завантажено — кодом.
import type { Side, Vec2 } from './core/combat';
import type { SkylarkAnim } from './core/render-core';
import { traceZone } from './render-aim';
import { strokeOnDay, type LoadMetroAsset } from './render-theme';
import skylarkUrl from '../assets/skylark.webp';

const EYE = '#54e0ff';
const FRAME = '#9fb2c4';
const HOVER_PX = 9; // фігура вища за центр своєї клітинки
const FIGURE_PX = 60; // кадр малюнка на полі, px світу: на 48 губився на денній підлозі телефона
const FIGURE_TOP_MIN = -10; // над фігурою в кадрі ≈ 13 px порожнього
const FULL = Math.PI * 2;
const ROTORS = [
  [-12, -8],
  [12, -8],
  [-12, 8],
  [12, 8],
] as const;

let figureImg: CanvasImageSource | null = null;
export function initSkylark(load: LoadMetroAsset): void {
  figureImg = null;
  load(skylarkUrl, (img) => {
    figureImg = img;
  });
}

// Клітинки, які бачить апарат загону чи (ADR-0379 п. 20) Погляд Розриву демонів: колір — за стороною
const ZONE: Readonly<Record<Side, { fill: string; line: string; width: number; dash: number[] }>> = {
  player: { fill: 'rgba(84,224,255,0.07)', line: 'rgba(84,224,255,0.85)', width: 2, dash: [7, 5] },
  alien: { fill: 'rgba(150,60,220,0.07)', line: 'rgba(208,123,255,0.85)', width: 1.6, dash: [5, 4] },
};
export function drawSkylarkZone(
  ctx: CanvasRenderingContext2D,
  keys: ReadonlySet<string>,
  cell: number,
  day: number,
  side: Side = 'player'
): void {
  const look = ZONE[side];
  ctx.save();
  ctx.fillStyle = look.fill;
  for (const k of keys) {
    const [x, y] = k.split(',').map(Number);
    ctx.fillRect(x * cell, y * cell, cell, cell);
  }
  ctx.strokeStyle = look.line;
  ctx.lineWidth = look.width;
  ctx.setLineDash(look.dash);
  traceZone(ctx, keys, cell);
  strokeOnDay(ctx, day, () => ctx.stroke());
  ctx.restore();
}

function oval(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, FULL);
  ctx.fill();
}

// cx, cy — точка підлоги під апаратом, px світу
function drawFigure(ctx: CanvasRenderingContext2D, cx: number, cy: number, width: number): void {
  const y = cy - HOVER_PX;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  oval(ctx, cx, cy + 14, 12, 4.5);
  // кадр ширший за клітинку: біля країв поля його притиснуто до них, щоб гвинти не зрізало
  drawBody(ctx, cx, y, Math.min(Math.max(cx - FIGURE_PX / 2, 0), width - FIGURE_PX), Math.max(y - FIGURE_PX / 2, FIGURE_TOP_MIN));
}

// Сам апарат: cx, y — центр фігури кодом, left, top — кут кадру малюнка
function drawBody(ctx: CanvasRenderingContext2D, cx: number, y: number, left: number, top: number): void {
  if (figureImg !== null) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.shadowColor = EYE;
    ctx.shadowBlur = 8;
    ctx.drawImage(figureImg, left, top, FIGURE_PX, FIGURE_PX);
    ctx.shadowBlur = 0;
    return;
  }
  ctx.strokeStyle = FRAME;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (const [dx, dy] of ROTORS) {
    ctx.moveTo(cx, y);
    ctx.lineTo(cx + dx, y + dy);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(190,225,240,0.28)';
  ctx.strokeStyle = 'rgba(190,225,240,0.75)';
  ctx.lineWidth = 1;
  for (const [dx, dy] of ROTORS) {
    oval(ctx, cx + dx, y + dy, 7, 4.5);
    ctx.stroke();
  }
  ctx.fillStyle = '#26323f';
  ctx.strokeStyle = FRAME;
  ctx.lineWidth = 1.5;
  oval(ctx, cx, y, 7, 6);
  ctx.stroke();
  ctx.fillStyle = EYE;
  ctx.shadowColor = EYE;
  ctx.shadowBlur = 8;
  oval(ctx, cx, y + 1, 2.4, 2.4);
  ctx.shadowBlur = 0;
}

// Кружок з числом ходів біля фігури (ADR-0379: і біля знака демонів; ✕ — апарат збито)
export function drawCounter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  look: { ink: string; fill: string; text: string } = { ink: EYE, fill: 'rgba(10,16,24,0.85)', text: '#eaf6ff' }
): void {
  ctx.fillStyle = look.fill;
  ctx.strokeStyle = look.ink;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, FULL);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = look.text;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
}

// ADR-0379 п. 20: іскри влучання — розлітаються за k (0…1)
const SPARKS = [
  [0.3, 9, 17],
  [1.4, 8, 15],
  [2.5, 10, 19],
  [3.6, 8, 14],
  [4.7, 9, 18],
  [5.6, 8, 15],
] as const;
export function drawSparks(ctx: CanvasRenderingContext2D, x: number, y: number, k: number): void {
  ctx.strokeStyle = '#ffd36b';
  ctx.lineWidth = 1.6;
  ctx.shadowColor = '#ffb020';
  ctx.shadowBlur = 6;
  ctx.beginPath();
  for (const [a, r1, r2] of SPARKS) {
    ctx.moveTo(x + Math.cos(a) * (r1 + 8 * k), y + Math.sin(a) * (r1 + 8 * k));
    ctx.lineTo(x + Math.cos(a) * (r2 + 8 * k), y + Math.sin(a) * (r2 + 8 * k));
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
}

/** Апарат над клітинкою; left — скільки ходів лишилось, width — ширина поля, px світу. */
export function drawSkylark(ctx: CanvasRenderingContext2D, at: Vec2, cell: number, left: number, width: number): void {
  const cx = (at.x + 0.5) * cell;
  const cy = (at.y + 0.5) * cell;
  ctx.save();
  drawFigure(ctx, cx, cy, width);
  drawCounter(ctx, cx + 15, cy + 13, String(left));
  ctx.restore();
}

// ADR-0379 п. 20: збитий апарат — промінь Ока догоряє, іскри влучання над клітинкою, фігура з «✕» падає вправо-вниз, перекидаючись, і гасне.
// «Менше руху» — лежить уже внизу й гасне. Біля країв поля не виходить за них
const BEAM = [
  ['rgba(255,95,220,0.95)', 4],
  ['#fff', 1.2],
] as const;
const FALL = { dx: 16, dy: 24, turn: 0.55 } as const;
function drawFall(ctx: CanvasRenderingContext2D, a: SkylarkAnim, from: Vec2, t: number, cell: number, width: number, height: number): void {
  const [cx, cy] = [(a.at.x + 0.5) * cell, (a.at.y + 0.5) * cell];
  const k = a.calm === true ? 1 : Math.min(1, t / 0.7) ** 2;
  const half = FIGURE_PX / 2;
  const x = Math.min(Math.max(cx + FALL.dx * k, half), width - half);
  const y = Math.max(Math.min(cy - HOVER_PX + (FALL.dy + HOVER_PX) * k, height - half + 6), half + FIGURE_TOP_MIN);
  const hit = Math.max(cy - HOVER_PX, half + FIGURE_TOP_MIN);
  const glow = Math.max(0, 1 - t / 0.6);
  if (glow > 0) {
    ctx.save();
    ctx.globalAlpha = glow;
    ctx.lineCap = 'round';
    ctx.shadowColor = '#ff4fd8';
    ctx.shadowBlur = 12;
    for (const [ink, w] of BEAM) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo((from.x + 0.5) * cell, (from.y + 0.5) * cell);
      ctx.lineTo(cx, hit);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.restore();
  }
  ctx.save();
  ctx.globalAlpha = Math.min(1, (1 - t) / 0.4);
  ctx.translate(x, y);
  ctx.rotate(FALL.turn * k);
  drawBody(ctx, 0, 0, -half, -half);
  drawCounter(ctx, -9, -19, '✕');
  ctx.restore();
  if (glow === 0) return;
  ctx.save();
  ctx.globalAlpha = glow;
  drawSparks(ctx, cx, hit, a.calm === true ? 0 : t);
  ctx.restore();
}

// Запуск — летить від бійця й гальмує над клітинкою; кінець — гасне на місці. «Менше руху» — лише проявляється
export function drawSkylarkFrame(
  ctx: CanvasRenderingContext2D,
  a: SkylarkAnim,
  t: number,
  cell: number,
  width: number,
  height: number
): void {
  if (a.shot) {
    drawFall(ctx, a, a.shot.from, t, cell, width, height);
    return;
  }
  const from = a.calm === true ? a.at : (a.launch?.from ?? a.at);
  const k = 1 - (1 - t) * (1 - t);
  ctx.save();
  if (a.launch === undefined || a.calm === true) ctx.globalAlpha = a.launch === undefined ? 1 - t : t;
  drawFigure(ctx, (from.x + (a.at.x - from.x) * k + 0.5) * cell, (from.y + (a.at.y - from.y) * k + 0.5) * cell, width);
  ctx.restore();
}
