// src/render-fx.ts — кадри анімаційного шару (П6.8, ADR-0029; п53.12 — поділ render.ts):
// ефекти другої половини зброї (п29.10), трасери, вибухи, числа шкоди, рух, смерть,
// поява, ролі, геосцена; диспетчер drawAnimFrame — вичерпний switch за kind.
// Анімація суто візуальна: лог бою незмінний, RNG не викликається.

import {
  RING_DY,
  DISSOLVE_STRIP,
  SPARKS,
  UNIT_DRAW,
  dissolveKept,
  recoilPx,
  sparkOffset,
  tracerShare,
  unitFrameOrigin,
  BOOM_PARTICLES,
  animT,
  throwFlight,
  boomParticleOffset,
  cellHash,
  moveAnimPos,
  movePathT,
  walkPhase,
  walkStep,
  walkBob,
  deathFall,
  DEATH_FALL_RAD,
  moveFacing,
  UNIT_TORSO_DY,
  type Anim,
  type RoleAnim,
  type AppearAnim,
  BROOD_COLORS,
  APPEAR_SPARKS,
  appearRift,
  appearReveal,
  appearSparkOffset,
  geoEase,
  geoPathPoint,
  GEO_FX_SPARKS,
} from './core/render-core';
// П14.5: розмір світу для замикання скан-зони по X (куля; як RADAR_RANGE у geo.ts).
import { WORLD_W } from './core/geo';
import { grenadeZone, type Vec2 } from './core/combat';
import type { EnemyKind } from './core/enemies';
import { pal } from './render-theme';
import { t as tr } from './ui/i18n'; // `t` у кадрах — прогрес анімації
import {
  alphaOf,
  JAM_COLOR,
  JAM_ALT,
  type UnitSpriteView,
  unitRing,
  drawUnitSprite,
  hasAimFrames,
  robotMuzzle,
  turretMuzzle,
  muzzlePoint,
  drawWardFrame,
  isUnitAtlasReady,
  RELAY_COLOR,
  OWN_WEB_COLOR,
  WEB_COLOR,
  drawOwnWeb,
  drawWeb,
  drawRiftMarker,
} from './render-units';
import { CHANCE_LABEL_BG } from './render-aim';
import { aimStep } from './unit-aim';
import { drawSightFrame } from './render-sight';
import { drawSkylarkFrame } from './render-skylark';
import { drawTrapFrame } from './render-traps';

// --- п29.10 (ADR-0244; рішення власника «Ефекти кодом, зброя — Gemini»): ефекти другої половини Фази 29 ---
// Кольори: пара — біло-блакитна, дим шашки — сизий, перешкоди глушника — ціан «Рубежу» з фіолетом Розриву.
const STEAM_COLOR = 'rgba(226,240,246,'; // + альфа і ')'
export const SMOKE_COLOR = '#c3ccd8';
const SMOKE_ALPHA = 0.7; // статична хмара: юніт у ній видно крізь серпанок
const SHELL_ARC = 0.9; // висота дуги снаряда — частка відстані (у клітинках), не менше клітинки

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

// #1297: дуло бійця, що стріляє з «Грому» чи «Гейзера», — з віддачею кадру, як у трасера; без підказки — центр клітинки
function launchPoint(
  a: Extract<Anim, { kind: 'shell' | 'jet' }>,
  to: Vec2,
  t: number,
  cell: number,
  hint?: MuzzleHint
): { x: number; y: number } {
  const c = { x: a.from.x * cell + cell / 2, y: a.from.y * cell + cell / 2 };
  const back = a.calm === true ? 0 : recoilPx(t, 1);
  return hint === undefined ? c : muzzlePoint(hint.side, hint.flip, c.x, c.y, back, undefined, aimStep(a.from, to));
}

// start — де починається дуга, px (Т.715: граната летить з піднятої руки, #1297: снаряд — з дула)
function drawShellFrame(
  ctx: CanvasRenderingContext2D,
  a: Extract<Anim, { kind: 'shell' | 'throw' }>,
  t: number,
  cell: number,
  start: { x: number; y: number }
): void {
  const { x: x0, y: y0 } = start;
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

// Т.715 (ADR-0351): кидок — доки замах, граната намальована в руці бійця; далі летить дугою, як снаряд «Грому». «Менше
// руху» — той самий пунктир траєкторії, що згасає
const THROW_HAND_DY = 22; // рука над центром клітинки в кадрі «кинув», px
function drawThrowFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'throw' }>, t: number, cell: number): void {
  const k = a.calm === true ? t : throwFlight(t);
  const hand = { x: a.from.x * cell + cell / 2, y: a.from.y * cell + cell / 2 - THROW_HAND_DY };
  if (k !== undefined) drawShellFrame(ctx, a, k, cell, hand);
}

function drawJetFrame(
  ctx: CanvasRenderingContext2D,
  a: Extract<Anim, { kind: 'jet' }>,
  t: number,
  cell: number,
  muzzle?: MuzzleHint
): void {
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
  const start = launchPoint(a, a.cells[n - 1], t, cell, muzzle); // #1297: з дула
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(l.x * cell + cell / 2, l.y * cell + cell / 2 - (muzzle !== undefined ? UNIT_TORSO_DY : 0)); // як трасер — на висоті корпусу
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

// п70.3 (Т.668, ADR-0333 п. 7): тенета — нитка від видимого Ткача до сітки й сітка, що розростається; спалах на тому, хто
// в них застряг; сітка тане. «Менше руху» — сітка лише проявляється чи згасає.
const WEB_THREAD_SHARE = 0.4; // частка кадру, поки летить нитка
function drawWebFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'web' }>, t: number, cell: number): void {
  const net = a.own === true ? drawOwnWeb : drawWeb; // п75.4
  if (a.phase !== 'cast') {
    net(ctx, a.cells, cell, 1 - t);
    return;
  }
  if (a.calm === true) {
    net(ctx, a.cells, cell, t);
    return;
  }
  // ADR-0363: «Тенета» бійця прилетіли кидком — без нитки, сітка росте одразу
  const thread = a.own === true && a.from === undefined ? 0 : WEB_THREAD_SHARE;
  const grow = Math.max(0, (t - thread) / (1 - thread));
  if (grow > 0) net(ctx, a.cells, cell, grow, 0.4 + 0.6 * grow);
  if (a.from === undefined || a.cells.length === 0) return;
  const mid = (k: 'x' | 'y'): number => (a.cells.reduce((s, c) => s + c[k], 0) / a.cells.length + 0.5) * cell;
  const x0 = (a.from.x + 0.5) * cell;
  const y0 = (a.from.y + 0.5) * cell - UNIT_TORSO_DY;
  const k = Math.min(1, t / WEB_THREAD_SHARE);
  ctx.save();
  ctx.globalAlpha = 1 - grow;
  ctx.strokeStyle = a.own === true ? OWN_WEB_COLOR : WEB_COLOR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x0 + (mid('x') - x0) * k, y0 + (mid('y') - y0) * k);
  ctx.stroke();
  ctx.restore();
}

// п70.3 (ADR-0333 п. 14): рахунок «Ретранслятора» — зона спалахує синім, зірваний зв'язок — червоним
const RELAY_LOST_COLOR = '#ff4d5e';
function drawRelayFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'relay' }>, t: number, cell: number): void {
  ctx.save();
  ctx.globalAlpha = 0.5 * (1 - t);
  ctx.fillStyle = a.lost ? RELAY_LOST_COLOR : RELAY_COLOR;
  for (const c of a.cells) ctx.fillRect(c.x * cell, c.y * cell, cell, cell);
  ctx.restore();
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

// Підказка якоря дула для трасера бою (фідбек власника 2026-10-22), снаряда «Грому» і струменя «Гейзера» (#1297): сторона
// стрільця і ЧИ ФЛІПНУТИЙ кадр (фактичний напрямок погляду цього кадру —
// його знає лише викликаючий шар бою, battle.ts). Суто відображення: без
// підказки постріл малюється від центру клітинки, як раніше (геосцена).
export interface MuzzleHint {
  side: 'player' | 'alien';
  flip: boolean;
  kind?: EnemyKind; // п17.5: тип стрільця-ворога — якір дула (без поля — демон)
  turret?: boolean; // п18.5 (ADR-0157): стрілець — турель, дуло — кінчик ствола (turretMuzzle)
  robot?: boolean; // ADR-0381 п. 35: башта «Борсука» менша за турель — дуло ближче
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
  // п59.4 (ADR-0314 п. 6): у польоті хвіст тягнеться за значком — до точки, де він зараз; згасає повільніше
  const fly = a.fly !== undefined && a.still !== true && a.calm !== true;
  const k = fly ? geoEase(t) : 1;
  const from = a.fly?.from ?? 0;
  const n = a.points.length - 1 - from;
  const upto = fly ? from + Math.floor(k * n) : a.points.length - 1;
  ctx.globalAlpha = fly ? 1 - t * t : 1 - t;
  ctx.strokeStyle = TRACER_PLAYER;
  ctx.lineWidth = 2;
  ctx.shadowColor = TRACER_PLAYER; // П6.13: неонове свічення хвоста
  ctx.shadowBlur = TRACER_GLOW;
  ctx.beginPath();
  const pts: { cx: number; cy: number }[] = a.points
    .slice(0, upto + 1)
    .map((p) => ({ cx: p.x * cell + cell / 2, cy: p.y * cell + cell / 2 }));
  if (fly && upto < a.points.length - 1) pts.push(geoPathPoint(a.points.slice(from), k, cell));
  for (let i = 0; i < pts.length; i++) {
    const px = Math.min(Math.max(pts[i].cx, 0), cw - 1);
    const py = Math.min(Math.max(pts[i].cy, 0), ch - 1);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}

// п59.4 (ADR-0314 п. 6): збиття зонда — спалах-кільце й іскри врозліт; посадка — два кільця, що розходяться по землі
// (сплющені еліпси), і клуби пилу. Без RNG: кути іскор — рівномірно по колу (ADR-0003). «Менше руху» — кільце на місці.
function drawGeoFxFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'gfx' }>, t: number, cell: number): void {
  const cx = a.at.x * cell + cell / 2;
  const cy = a.at.y * cell + cell / 2;
  const calm = a.calm === true;
  const col = a.fx === 'downed' ? IMPACT : 'rgba(214,190,150,1)';
  ctx.globalAlpha = 1 - t;
  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  ctx.lineWidth = 2;
  ctx.shadowColor = col;
  ctx.shadowBlur = IMPACT_GLOW;
  ctx.beginPath();
  if (a.fx === 'downed') ctx.arc(cx, cy, calm ? cell * 0.35 : cell * (0.15 + 0.45 * t), 0, Math.PI * 2);
  else
    for (const d of calm ? [0.5] : [0, 0.35]) {
      const k = Math.max(0, t - d) / (1 - d);
      ctx.moveTo(cx + cell * (0.2 + 0.5 * k), cy + cell * 0.25);
      ctx.ellipse(cx, cy + cell * 0.25, cell * (0.2 + 0.5 * k), cell * (0.08 + 0.18 * k), 0, 0, Math.PI * 2);
    }
  ctx.stroke();
  ctx.shadowBlur = 0;
  if (!calm)
    for (let i = 0; i < GEO_FX_SPARKS; i++) {
      const ang = (i / GEO_FX_SPARKS) * Math.PI * 2 + (cellHash(a.at.x, a.at.y) % 50) / 100;
      const r = cell * (a.fx === 'downed' ? 0.1 + 0.55 * t : 0.25 + 0.35 * t);
      const x = cx + Math.cos(ang) * r;
      const y =
        a.fx === 'downed' ? cy + Math.sin(ang) * r + cell * 0.3 * t * t : cy + cell * 0.25 + Math.sin(ang) * r * 0.3 - cell * 0.12 * t;
      ctx.beginPath();
      ctx.arc(x, y, a.fx === 'downed' ? 1.5 : 2.5 + 2 * t, 0, Math.PI * 2);
      ctx.fill();
    }
  ctx.lineWidth = 1;
  ctx.globalAlpha = 1;
}

// п59.4 (ADR-0314 п. 5): виліт загону — пунктир маршруту від вузла до місця посадки і слід за значком (значок малює
// renderGeo поверх, geoFlyer)
function drawGeoSortieFrame(ctx: CanvasRenderingContext2D, a: Extract<Anim, { kind: 'gsortie' }>, t: number, cell: number): void {
  const p0 = geoPathPoint([a.from], 0, cell);
  const p1 = geoPathPoint([a.to], 0, cell);
  const k = a.calm === true ? 1 : geoEase(t);
  ctx.strokeStyle = TRACER_PLAYER;
  ctx.globalAlpha = 0.5;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.moveTo(p0.cx, p0.cy);
  ctx.lineTo(p1.cx, p1.cy);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 2;
  ctx.shadowColor = TRACER_PLAYER;
  ctx.shadowBlur = TRACER_GLOW;
  ctx.beginPath();
  ctx.moveTo(p0.cx, p0.cy);
  ctx.lineTo(p0.cx + (p1.cx - p0.cx) * k, p0.cy + (p1.cy - p0.cy) * k);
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
    a.miss === true
      ? tr('cv.miss')
      : !a.heal && a.amount === 0
        ? a.ward === true
          ? tr('cv.ward')
          : tr('cv.shield')
        : (a.heal ? '+' : '-') + a.amount;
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
  const k = movePathT(a, t); // п58.4 (ADR-0307 п. 5): розгін і гальмування за той самий час
  const p = moveAnimPos(a, k, cell);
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
      robot: a.robot,
      ...(a.rune === true ? { rune: true } : {}), // п51.3 (аудит PR #887): руна кур'єра і в русі
      ...(a.shard === true ? { shard: true } : {}), // п63.3 (Т.616): кристал носія і в русі
      ward: a.ward, // п73.3: «Оберіг» бійця і в русі
      cloak: a.cloak, // п75.4
      flip: dir !== 0 && dir !== (a.side === 'player' ? 1 : -1),
    });
    ctx.globalAlpha = 1;
    return;
  }
  // П6.12 (ADR-0031): кадри ходьби детерміновано, без RNG; у статиці малюється кадр «стій».
  // п58.4 (ADR-0307 п. 5, 11): цикл із чотирьох фаз від часу ходу — walk1, стійка, walk2, стійка — і погойдування
  // фігури (тінь на підлозі); тумблер «Анімація» вимкнено (still) — без погойдування
  const elapsed = t * a.dur;
  const step = walkStep(walkPhase(elapsed));
  const lift = a.still === true ? 0 : walkBob(elapsed, k);
  // П14.3 (фідбек П14.2): фліп за напрямком руху — дзеркало кодом у шарі
  // відображення (детерміновано, без RNG; ядро і розкладка кадрів без змін);
  // нативні напрямки кадрів: оперативник — вправо, демон Розриву — вліво.
  // п43.5 (Т.430, ADR-0282): напрям — за відрізком шляху, яким боєць іде зараз (moveFacing), а не за кінцями шляху
  const dir = moveFacing(a.path, k);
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
    robot: a.robot,
    ...(a.rune === true ? { rune: true } : {}), // п51.3 (аудит PR #887): руна кур'єра і в русі
    ...(a.shard === true ? { shard: true } : {}), // п63.3 (Т.616): кристал носія і в русі
    ward: a.ward, // п73.3: «Оберіг» бійця і в русі
    cloak: a.cloak, // п75.4
    frame: step === undefined ? 0 : 1, // фолбек без атласа — матриця кроку
    ...(step !== undefined ? { step } : {}), // П14.3: walk1/walk2; п58.4 — між ними стійка
    ...(lift > 0 && !a.robot ? { lift } : {}), // колеса від підлоги не відриваються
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
  // цілі круто вгорі / внизу (від ≈ 56° над горизонталлю чи під нею, Т.704) дав би промінь перпендикулярно стволу — з
  // центру бійця. п21.6 (ADR-0180): вигляд з кадрами «угору» / «униз» стріляє з дула свого кадру;
  // з центру — лише вигляди без них (гончак; голем і око — з Т.226, ADR-0184).
  const aim = aimStep(a.from, a.to); // Т.704 (ADR-0347): дуло — кадру, довернутого до цілі
  const fromCentre = muzzle !== undefined && muzzle.turret !== true && Math.abs(aim) >= 3 && !hasAimFrames(muzzle.side, muzzle.kind);
  if (muzzle !== undefined && !fromCentre) {
    let m =
      muzzle.turret === true
        ? turretMuzzle(muzzle.flip, x0, y0, calm ? 0 : recoilPx(t, share), aim)
        : muzzlePoint(muzzle.side, muzzle.flip, x0, y0, calm ? 0 : recoilPx(t, share), muzzle.kind, aim);
    if (muzzle.robot === true) m = robotMuzzle(m, x0, y0);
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
      ctx.arc(x0, y0, 7 + 7 * k, 0, Math.PI * 2); // п58.4 (ADR-0307 п. 5): ширший ореол (було 5 + 5k)
      ctx.fill();
      // п58.4: язик полум'я вздовж пострілу — витягнутий еліпс перед дулом
      const ang = Math.atan2(y1 - y0, x1 - x0);
      ctx.globalAlpha = 0.7 * k;
      ctx.beginPath();
      ctx.ellipse(x0 + Math.cos(ang) * 7, y0 + Math.sin(ang) * 7, 8 + 8 * k, 2 + 2 * k, ang, 0, Math.PI * 2);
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

// п58.4 (ADR-0307 п. 5; аудит: світло — на підлозі, не на ногах): світло пострілу — пляма кольору сторони під ногами
// стрільця на час польоту кулі, гасне; викликач малює її до шару юнітів (той самий прохід канви). Два еліпси «lighter»
// без градієнта (мок-контексти тестів його не мають). «Менше руху», удар гончака і попадання після польоту — без світла.
const FLOOR_LIGHT_ALPHA = 0.22;
export function drawShotFloorLight(ctx: CanvasRenderingContext2D, a: Anim, now: number, cell: number): void {
  if (a.kind !== 'tracer' || a.calm === true || a.melee === true || a.fog === true) return;
  const share = tracerShare(a);
  const t = animT(a, now);
  if (a.start === null || t >= share) return;
  const k = 1 - t / share;
  const cx = a.from.x * cell + cell / 2;
  const cy = a.from.y * cell + cell / 2 + RING_DY;
  const op = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = a.side === 'player' ? pal.tracer : TRACER_RIFT;
  for (const [rx, ry, w] of [
    [cell * 0.62, cell * 0.24, 0.5],
    [cell * 0.36, cell * 0.14, 1],
  ] as const) {
    ctx.globalAlpha = FLOOR_LIGHT_ALPHA * w * k;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = op;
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
    robot: a.robot,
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
  // п58.4 (ADR-0307 п. 4): спершу падає — фігура «стій» валиться назад навколо ніг; далі кадр «лежить» розсипається.
  // Турель і фігури місій (свої силуети) — лише розсипаються, як було; тумблер «Анімація» вимкнено — теж.
  // Без атласа (фолбек матрицями) нахилу немає — теж лише розсипання (аудит PR п58.4)
  const fall = a.turret === true || a.figure !== undefined || !isUnitAtlasReady() ? { tilt: -1, dissolve: t } : deathFall(a, t);
  if (fall.tilt >= 0) {
    drawUnitSprite(ctx, {
      side: a.side,
      cx,
      cy,
      r,
      hp: 0,
      maxHp: a.hpMax,
      selected: false,
      overwatch: false,
      kind: a.enemyKind, // поза «стій» свого типу (hp 0 — без кільця й тіні)
      tilt: DEATH_FALL_RAD * fall.tilt,
    });
    return;
  }
  const d = fall.dissolve;
  ctx.save();
  ctx.beginPath();
  for (let k = 0; k * DISSOLVE_STRIP < cell; k++) {
    if (dissolveKept(k, d)) ctx.rect(cx - UNIT_DRAW / 2, top + k * DISSOLVE_STRIP, UNIT_DRAW, DISSOLVE_STRIP);
  }
  ctx.clip();
  ctx.globalAlpha = 1 - 0.6 * d;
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
    robot: a.robot,
    figure: a.figure, // п23.6: цивільний і якір — своїм силуетом
  });
  ctx.restore();
  if (d > 0) {
    ctx.globalAlpha = 1 - d;
    ctx.fillStyle = a.side === 'player' ? TRACER_PLAYER : TRACER_RIFT;
    for (let i = 0; i < DUST; i++) {
      const dx = -20 + i * 5;
      const dy = 10 - Math.round((30 * d * ((i % 3) + 1)) / 3);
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
    case 'gfx':
      drawGeoFxFrame(ctx, a, t, cell);
      return;
    case 'gsortie':
      drawGeoSortieFrame(ctx, a, t, cell);
      return;
    case 'boom':
      drawBoomFrame(ctx, a, t, cell, cw, ch);
      return;
    // п29.10 (ADR-0244): снаряд «Грому», струмінь «Гейзера», поява хмари шашки, хвиля глушника
    case 'shell':
      drawShellFrame(ctx, a, t, cell, launchPoint(a, a.to, t, cell, muzzle));
      return;
    case 'throw': // Т.715 (ADR-0351)
      drawThrowFrame(ctx, a, t, cell);
      return;
    case 'jet':
      drawJetFrame(ctx, a, t, cell, muzzle);
      return;
    case 'smoke':
      drawSmokePuffFrame(ctx, a, t, cell);
      return;
    case 'jam':
      drawJamFrame(ctx, a, t, cell);
      return;
    case 'web': // п70.3 (Т.668, ADR-0333)
      drawWebFrame(ctx, a, t, cell);
      return;
    case 'skylark': // ADR-0366 п. 18
      drawSkylarkFrame(ctx, a, t, cell, cw, ch);
      return;
    case 'sight': // ADR-0379 п. 20
      drawSightFrame(ctx, a, t, cell);
      return;
    case 'trap': // ADR-0368 п. 41
      drawTrapFrame(ctx, a, t, cell);
      return;
    case 'relay':
      drawRelayFrame(ctx, a, t, cell);
      return;
    case 'rift': // ADR-0371 п. 19: хибний ⚑ гасне
      ctx.save();
      ctx.globalAlpha = 1 - t;
      drawRiftMarker(ctx, a.fake.x, a.fake.y, cell, true);
      ctx.restore();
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
