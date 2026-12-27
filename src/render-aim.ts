// src/render-aim.ts — підказки прицілювання (П6.14, п53.12 — поділ render.ts):
// зона досяжності, прев'ю шляху, щит укриття, рамка цілі і шанс попадання.

import { PATH_LABEL_CHAR_W, pathLabelBox, type LabelArea, pathLabelScale, zoneOutlineSegments } from './core/render-core';
import { pal, strokeOnDay } from './render-theme';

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
  cell: number,
  day = 0 // Т.702 (ADR-0344): сила дня — темна підкладка контуру (strokeOnDay)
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
  traceZone(ctx, zone, cell);
  strokeOnDay(ctx, day, () => ctx.stroke());
  ctx.restore();
}

// Контур зони клітинок — шляхом канви; колір, товщину й пунктир ставить викликач
export function traceZone(ctx: CanvasRenderingContext2D, zone: ReadonlySet<string>, cell: number): void {
  ctx.beginPath();
  for (const e of zoneOutlineSegments(zone)) {
    ctx.moveTo(e.x1 * cell + e.nx, e.y1 * cell + e.ny - e.e1);
    ctx.lineTo(e.x2 * cell + e.nx, e.y2 * cell + e.ny + e.e2);
  }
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
  day?: number; // Т.702 (ADR-0344): сила дня — темна підкладка лінії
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
  strokeOnDay(ctx, p.day ?? 0, () => ctx.stroke());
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
  day?: number; // Т.702 (ADR-0344): сила дня — темна підкладка рамки
}

// Обведення клітинки валідної цілі у зведеному режимі пострілу: пунктирна рамка
// строго в межах клітинки (урок П6.6 — не бруднити проміжки), dash скидається
// save/restore (стан кадру не витікає у подальше малювання).
export function drawTargetFrame(ctx: CanvasRenderingContext2D, f: TargetFrame): void {
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = TARGET_FRAME_COLOR;
  ctx.lineWidth = 2;
  strokeOnDay(ctx, f.day ?? 0, () => ctx.strokeRect(f.gx * f.cell + 2, f.gy * f.cell + 2, f.cell - 4, f.cell - 4));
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
