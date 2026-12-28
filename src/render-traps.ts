// ADR-0368 п. 41 (Т.792): міна загону — апарат «Кріт» — і знак поміченої «Пастки Розриву» на клітинці поля та кадри їхньої
// появи й зникнення. Обидва — кодом, як на макеті п83.1, до малюнків п83.6.
import type { Trap, Vec2 } from './core/combat';
import type { TrapAnim } from './core/render-core';

const AMBER = '#ffb454';
const RIFT = '#ff2e88';
const FULL = Math.PI * 2;

// cx, cy — центр клітинки, px світу; back — буром ліворуч
function drawMole(ctx: CanvasRenderingContext2D, cx: number, cy: number, back: boolean): void {
  const box = (x: number, y: number, w: number, h: number, r: number): void => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
    ctx.stroke();
  };
  ctx.save();
  ctx.translate(cx, cy);
  if (back) ctx.scale(-1, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(0, 9, 15, 5, 0, 0, FULL);
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.fillStyle = '#1b232c';
  ctx.strokeStyle = '#6f8193';
  for (const y of [-8, 6]) box(-14, y, 28, 6, 3);
  ctx.fillStyle = '#b08d57';
  ctx.strokeStyle = '#5b4215';
  box(-10, -6, 18, 14, 4);
  ctx.fillStyle = '#9fb2c4';
  ctx.strokeStyle = '#3c4a57';
  ctx.beginPath();
  ctx.moveTo(8, -4);
  ctx.lineTo(18, 1);
  ctx.lineTo(8, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = AMBER;
  ctx.shadowColor = AMBER;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(-3, 1, 2.6, 0, FULL);
  ctx.fill();
  ctx.restore();
}

function drawRiftSign(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = RIFT;
  ctx.shadowColor = RIFT;
  ctx.shadowBlur = 10;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, FULL);
  ctx.stroke();
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.lineTo(-7, 2);
  ctx.lineTo(7, 2);
  ctx.closePath();
  ctx.moveTo(-9, 7);
  ctx.lineTo(9, 7);
  ctx.moveTo(0, 2);
  ctx.lineTo(0, 11);
  ctx.stroke();
  ctx.restore();
}

/** Міна чи знак пастки на клітинці; back — апарат приїхав справа наліво. */
export function drawTrap(ctx: CanvasRenderingContext2D, kind: Trap['kind'], at: Vec2, cell: number, back = false): void {
  const cx = (at.x + 0.5) * cell;
  const cy = (at.y + 0.5) * cell;
  if (kind === 'mole') drawMole(ctx, cx, cy, back);
  else drawRiftSign(ctx, cx, cy);
}

// Пуск — їде від бійця; решта — проступає чи гасне на місці. «Менше руху» — і пуск лише проступає
export function drawTrapFrame(ctx: CanvasRenderingContext2D, a: TrapAnim, t: number, cell: number): void {
  const from = a.calm === true ? undefined : a.from;
  ctx.save();
  if (from === undefined) ctx.globalAlpha = a.gone === true ? 1 - t : t;
  const at = from === undefined ? a.at : { x: from.x + (a.at.x - from.x) * t, y: from.y + (a.at.y - from.y) * t };
  drawTrap(ctx, a.trap, at, cell, a.from !== undefined && a.at.x < a.from.x);
  ctx.restore();
}
