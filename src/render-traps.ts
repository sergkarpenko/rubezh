// ADR-0368 п. 41 (Т.792): міна загону — апарат «Кріт» — і знак поміченої «Пастки Розриву» на клітинці поля та кадри їхньої
// появи й зникнення. Обидва — малюнки Gemini (п. 44; assets/mole.webp і assets/rift-trap.webp, 96 × 96, конвертер —
// scripts/assets/convert_p83_t794.py), а доки їх не завантажено — кодом. Доїхавши, «Кріт» закопується (ADR-0370,
// вибір власника «А. Закопався»): з ями видно лише кришку корпуса з червоною лампою.
import type { Trap, Vec2 } from './core/combat';
import type { TrapAnim } from './core/render-core';
import type { LoadMetroAsset } from './render-theme';
import moleUrl from '../assets/mole.webp';
import riftUrl from '../assets/rift-trap.webp';

const AMBER = '#ffb454';
const RIFT = '#ff2e88';
const ARMED = '#ff4a2a';
const FULL = Math.PI * 2;
// кадр малюнка на полі, px світу; самі фігури вужчі (поля кадру) і не виходять за клітинку: край поля їх не зріже
const FRAME_PX = 50;

const pics: Record<Trap['kind'], CanvasImageSource | null> = { mole: null, rift: null };
export function initTraps(load: LoadMetroAsset): void {
  for (const [kind, url] of [
    ['mole', moleUrl],
    ['rift', riftUrl],
  ] as const) {
    pics[kind] = null;
    load(url, (img) => {
      pics[kind] = img;
    });
  }
}

// Малюнок у клітинці; сяйво — щоб не губився на денній підлозі
function drawPic(ctx: CanvasRenderingContext2D, img: CanvasImageSource, glow: string): void {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.shadowColor = glow;
  ctx.shadowBlur = 8;
  ctx.drawImage(img, -FRAME_PX / 2, -FRAME_PX / 2, FRAME_PX, FRAME_PX);
}

// край валу навколо ями: відстані від центра, px світу
const MOUND = [20, 22, 18.5, 21, 19, 22.5, 20, 18, 21.5, 19.5, 22, 18.5, 20.5, 22, 19, 21, 18.5];
// каміння на валу: x, y, радіус
const STONES = [
  [-17, -7, 2.6],
  [-10, -16, 2],
  [4, -17.5, 2.8],
  [15.5, -9, 2.2],
  [17.5, 5, 2.8],
  [9, 15.5, 2.2],
  [-5, 17, 2.8],
  [-16, 9, 2.1],
] as const;
// корпус без бура й гусениць у малюнку «Крота» (96 × 96): x, y, ширина, висота
const HULL = [7, 23, 46, 37] as const;
const LID = [-11.5, -9.2, 23, 18.5] as const;

// «Кріт» на місці: вал ґрунту, яма, кришка корпуса, лампа; cx, cy — центр клітинки, px світу
function drawDugMole(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const mound = (k: number, fill: string): void => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    MOUND.forEach((r, i) => {
      const a = (i / MOUND.length) * FULL;
      ctx.lineTo(Math.cos(a) * r * k, Math.sin(a) * r * k * 0.94);
    });
    ctx.closePath();
    ctx.fill();
  };
  const dot = (x: number, y: number, r: number, fill: string): void => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, FULL);
    ctx.fill();
  };
  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = AMBER;
  ctx.shadowBlur = 8;
  mound(1, '#4a3a2b');
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#1d1610';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  mound(0.88, '#75604a');
  for (const [x, y, r] of STONES) {
    dot(x + 0.6, y + 0.8, r, '#2c2219');
    dot(x, y, r * 0.85, '#a08a6c');
  }
  ctx.fillStyle = '#15100c';
  ctx.beginPath();
  ctx.ellipse(0, 0, 15, 13.8, 0, 0, FULL);
  ctx.fill();
  if (pics.mole !== null) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(pics.mole, ...HULL, ...LID);
  } else {
    ctx.fillStyle = '#b08d57';
    ctx.fillRect(...LID);
  }
  ctx.shadowColor = ARMED;
  ctx.shadowBlur = 10;
  dot(3.3, -0.3, 4.2, ARMED);
  ctx.shadowBlur = 0;
  dot(2.25, -1.35, 1.7, '#ffe3c2');
  ctx.restore();
}

// Апарат у дорозі; cx, cy — центр клітинки, px світу; back — буром ліворуч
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
  if (pics.mole !== null) {
    drawPic(ctx, pics.mole, AMBER);
    ctx.restore();
    return;
  }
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
  if (pics.rift !== null) {
    drawPic(ctx, pics.rift, RIFT);
    ctx.restore();
    return;
  }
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

/** Встановлена міна чи знак пастки на клітинці. */
export function drawTrap(ctx: CanvasRenderingContext2D, kind: Trap['kind'], at: Vec2, cell: number, size = 1): void {
  const [cx, cy] = [(at.x + 0.5) * cell, (at.y + 0.5) * cell];
  const draw = kind === 'mole' ? drawDugMole : drawRiftSign;
  if (size === 1) {
    draw(ctx, cx, cy);
    return;
  }
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(size, size);
  draw(ctx, 0, 0);
  ctx.restore();
}

// ADR-0371 п. 53 (#1352): «Кріт» на поміченій пастці — її знак на всю клітинку, міна меншою посередині
const OVER_TRAP = { rift: 1.12, mole: 0.55 } as const;
let onField: readonly Pick<Trap, 'kind' | 'pos'>[] = []; // що поле намалювало цього кадру — для розміру в кадрі появи чи зникнення
const paired = (kind: Trap['kind'], at: Vec2): boolean => onField.some((x) => x.kind !== kind && x.pos.x === at.x && x.pos.y === at.y);

/** Міни загону й помічені пастки поля: спершу знаки пасток, поверх — міни. */
export function drawTraps(ctx: CanvasRenderingContext2D, all: readonly Pick<Trap, 'kind' | 'pos'>[], cell: number): void {
  onField = all;
  for (const kind of ['rift', 'mole'] as const)
    for (const x of all) if (x.kind === kind) drawTrap(ctx, kind, x.pos, cell, paired(kind, x.pos) ? OVER_TRAP[kind] : 1);
}

// Пуск — апарат їде від бійця й закопується, доїхавши; решта — проступає чи гасне на місці. «Менше руху» — і пуск лише
// проступає, одразу встановленим
export function drawTrapFrame(ctx: CanvasRenderingContext2D, a: TrapAnim, t: number, cell: number): void {
  const from = a.calm === true ? undefined : a.from;
  if (from !== undefined && t < 1) {
    const at = (p: number, q: number): number => (p + (q - p) * t + 0.5) * cell;
    drawMole(ctx, at(from.x, a.at.x), at(from.y, a.at.y), a.at.x < from.x);
    return;
  }
  ctx.save();
  if (from === undefined) ctx.globalAlpha = a.gone === true ? 1 - t : t;
  drawTrap(ctx, a.trap, a.at, cell, paired(a.trap, a.at) ? OVER_TRAP[a.trap] : 1);
  ctx.restore();
}
