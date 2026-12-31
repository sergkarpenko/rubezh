// ADR-0379 п. 20: Погляд Розриву над полем — пурпуровий шестикутник з оком, лічильник ходів і кадри появи та зникнення.
// Малює код (К8), як на аркушах p90-1. Пунктир зони — `drawSkylarkZone` кольором демонів.
import type { SightAnim } from './core/render-core';
import type { Vec2 } from './core/combat';
import { drawCounter, drawSparks } from './render-skylark';

const INK = '#d07bff';
const GLOW = '#b04dff';
const DARK = 'rgba(24,8,36,0.9)';
const HEX_R = 17;
const HOVER = 10; // знак вищий за центр своєї клітинки
const TOP_MIN = HEX_R + 3; // у верхньому рядку поля шестикутник не зрізано
const FULL = Math.PI * 2;

// x, y — центр знака; k — частка повного розміру
function drawHex(ctx: CanvasRenderingContext2D, x: number, y: number, k: number): void {
  ctx.shadowColor = GLOW;
  ctx.shadowBlur = 14;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.fillStyle = 'rgba(40,10,60,0.55)';
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    const p = [x + Math.cos(a) * HEX_R * k, y + Math.sin(a) * HEX_R * k] as const;
    if (i === 0) ctx.moveTo(...p);
    else ctx.lineTo(...p);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // око: повіки й зіниця
  const [w, h] = [9 * k, 7.5 * k];
  ctx.shadowBlur = 8;
  ctx.fillStyle = DARK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x - w, y);
  ctx.quadraticCurveTo(x, y - h, x + w, y);
  ctx.quadraticCurveTo(x, y + h, x - w, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(x, y, 2.5 * k, 0, FULL);
  ctx.fill();
}

const centre = (at: Vec2, cell: number): [number, number, number] => {
  const cy = (at.y + 0.5) * cell;
  return [(at.x + 0.5) * cell, Math.max(cy - HOVER, TOP_MIN), cy];
};

/** Знак над клітинкою; left — скільки ходів лишилось; paired — над нею ж висить «Жайвір»: знак і його число — ліворуч. */
export function drawRiftSight(ctx: CanvasRenderingContext2D, at: Vec2, cell: number, left: number, paired = false): void {
  const [cx, y, cy] = centre(at, cell);
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 14, 13, 5, 0, 0, FULL);
  ctx.fill();
  drawHex(ctx, paired ? cx - 14 : cx, y, 1);
  drawCounter(ctx, paired ? cx - 15 : cx + 15, cy + 13, String(left), { ink: INK, fill: DARK, text: '#f3e6ff' });
  ctx.restore();
}

// Поява — розкривається з точки; кінець — стискається й гасне, від пострілу — з іскрами. «Менше руху» — лише прозорість
export function drawSightFrame(ctx: CanvasRenderingContext2D, a: SightAnim, t: number, cell: number): void {
  const [cx, y] = centre(a.at, cell);
  const share = a.by === undefined ? 1 - t : t;
  ctx.save();
  ctx.globalAlpha = share;
  drawHex(ctx, cx, y, a.calm === true ? 1 : 0.3 + 0.7 * share);
  if (a.shot) drawSparks(ctx, cx, y, a.calm === true ? 0 : t);
  ctx.restore();
}
