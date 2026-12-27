// ADR-0366 п. 18: «Жайвір» над полем — фігура з гвинтами й ціановим оком, тінь, пунктир клітинок, які він бачить, лічильник
// ходів і кадри запуску та зникнення. Фігура — малюнок Gemini (п. 20; assets/skylark.webp, 96 × 96, конвертер —
// scripts/assets/convert_p82_t783.py), а доки його не завантажено — кодом.
import type { Vec2 } from './core/combat';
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

export function drawSkylarkZone(ctx: CanvasRenderingContext2D, keys: ReadonlySet<string>, cell: number, day: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(84,224,255,0.07)';
  for (const k of keys) {
    const [x, y] = k.split(',').map(Number);
    ctx.fillRect(x * cell, y * cell, cell, cell);
  }
  ctx.strokeStyle = 'rgba(84,224,255,0.85)';
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  traceZone(ctx, keys, cell);
  strokeOnDay(ctx, day, () => ctx.stroke());
  ctx.restore();
}

// cx, cy — точка підлоги під апаратом, px світу
function drawFigure(ctx: CanvasRenderingContext2D, cx: number, cy: number, width: number): void {
  const oval = (x: number, y: number, rx: number, ry: number): void => {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, FULL);
    ctx.fill();
  };
  const y = cy - HOVER_PX;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  oval(cx, cy + 14, 12, 4.5);
  if (figureImg !== null) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.shadowColor = EYE;
    ctx.shadowBlur = 8;
    // кадр ширший за клітинку: біля країв поля його притиснуто до них, щоб гвинти не зрізало
    const x = Math.min(Math.max(cx - FIGURE_PX / 2, 0), width - FIGURE_PX);
    const top = Math.max(y - FIGURE_PX / 2, FIGURE_TOP_MIN);
    ctx.drawImage(figureImg, x, top, FIGURE_PX, FIGURE_PX);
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
    oval(cx + dx, y + dy, 7, 4.5);
    ctx.stroke();
  }
  ctx.fillStyle = '#26323f';
  ctx.strokeStyle = FRAME;
  ctx.lineWidth = 1.5;
  oval(cx, y, 7, 6);
  ctx.stroke();
  ctx.fillStyle = EYE;
  ctx.shadowColor = EYE;
  ctx.shadowBlur = 8;
  oval(cx, y + 1, 2.4, 2.4);
  ctx.shadowBlur = 0;
}

/** Апарат над клітинкою; left — скільки ходів лишилось, width — ширина поля, px світу. */
export function drawSkylark(ctx: CanvasRenderingContext2D, at: Vec2, cell: number, left: number, width: number): void {
  const cx = (at.x + 0.5) * cell;
  const cy = (at.y + 0.5) * cell;
  ctx.save();
  drawFigure(ctx, cx, cy, width);
  ctx.fillStyle = 'rgba(10,16,24,0.85)';
  ctx.strokeStyle = EYE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx + 15, cy + 13, 8, 0, FULL);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#eaf6ff';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(left), cx + 15, cy + 13.5);
  ctx.restore();
}

// Запуск — летить від бійця й гальмує над клітинкою; кінець — гасне на місці. «Менше руху» — лише проявляється
export function drawSkylarkFrame(ctx: CanvasRenderingContext2D, a: SkylarkAnim, t: number, cell: number, width: number): void {
  const from = a.calm === true ? a.at : (a.launch?.from ?? a.at);
  const k = 1 - (1 - t) * (1 - t);
  ctx.save();
  if (a.launch === undefined || a.calm === true) ctx.globalAlpha = a.launch === undefined ? 1 - t : t;
  drawFigure(ctx, (from.x + (a.at.x - from.x) * k + 0.5) * cell, (from.y + (a.at.y - from.y) * k + 0.5) * cell, width);
  ctx.restore();
}
