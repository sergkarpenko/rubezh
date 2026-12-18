// src/ui/air-sky.ts — тло поля перехоплення (п62.3, Т.608, ADR-0322 п. 2): нічне небо й силует міста кодом у кольорах
// палітри канви теми (Neon, Dawn, Brass), без картин Gemini. Розмітка SVG — чиста функція від сіду партії, номера раунду
// й палітри: зорі й будинки — від сіду (тло бою не скаче), мерехтіння зір і вікон — від сіду й раунду (ADR-0322 п. 2,
// критерій 5б). Без `Math.random()`, `state.rng` і годинника.

import type { CanvasPalette } from '../core/canvas-palette';

const SKY_W = 800;
const SKY_H = 300;
const STARS = 46;
const HORIZON = 250; // верх ближнього кварталу в середньому

// 32-бітний хеш чисел (FNV-1a + murmur3 fmix): той самий вхід — те саме число.
function mix(...xs: number[]): number {
  let h = 0x811c9dc5;
  for (const x of xs) {
    h ^= x | 0;
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
const unit = (...xs: number[]): number => mix(...xs) / 0x100000000; // 0..1

const STAR = 2;
const TWINKLE = 3;
const FAR = 4;
const NEAR = 5;
const WIN = 6;
const LIT = 7;
const BEAM = 8;

// Квартал: будинки зліва направо, ширина й висота — від сіду.
function skyline(seed: number, layer: number, minH: number, maxH: number): { x: number; w: number; h: number }[] {
  const out: { x: number; w: number; h: number }[] = [];
  for (let x = -10, i = 0; x < SKY_W + 10; i++) {
    const w = 26 + Math.floor(unit(seed, layer, i, 1) * 46);
    const h = minH + Math.floor(unit(seed, layer, i, 2) * (maxH - minH));
    out.push({ x, w, h });
    x += w + Math.floor(unit(seed, layer, i, 3) * 6);
  }
  return out;
}

const n = (v: number): string => String(Math.round(v * 10) / 10);

/** SVG тла поля: градієнт неба, сяйво над містом, промені прожекторів, зорі, дальній і ближній квартали з вікнами. */
export function airSkySvg(seed: number, round: number, pal: CanvasPalette): string {
  const parts: string[] = [];
  parts.push(
    '<defs><linearGradient id="air-sky-g" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="' +
      pal.bg +
      '"/><stop offset="0.75" stop-color="' +
      pal.geoCellB +
      '"/><stop offset="1" stop-color="' +
      pal.tracer +
      '" stop-opacity="0.35"/></linearGradient></defs>'
  );
  parts.push('<rect width="' + SKY_W + '" height="' + SKY_H + '" fill="url(#air-sky-g)"/>');
  // промені прожекторів — від сіду; світять у бік поля
  for (let i = 0; i < 2; i++) {
    const x = 120 + unit(seed, BEAM, i) * 560;
    const lean = (unit(seed, BEAM, i, 1) - 0.5) * 260;
    parts.push(
      '<path class="air-beam" d="M' +
        n(x - 3) +
        ' ' +
        HORIZON +
        'L' +
        n(x + lean - 40) +
        ' 0L' +
        n(x + lean + 40) +
        ' 0L' +
        n(x + 3) +
        ' ' +
        HORIZON +
        'Z" fill="' +
        pal.tracer +
        '" opacity="0.07"/>'
    );
  }
  // зорі: місце й розмір — від сіду, яскравість — від сіду й раунду
  for (let i = 0; i < STARS; i++) {
    const x = unit(seed, STAR, i, 1) * SKY_W;
    const y = unit(seed, STAR, i, 2) * (HORIZON - 40);
    const r = 0.6 + unit(seed, STAR, i, 3) * 1.1;
    const o = 0.25 + unit(seed, TWINKLE, round, i) * 0.65;
    parts.push(
      '<circle class="air-star" cx="' + n(x) + '" cy="' + n(y) + '" r="' + n(r) + '" fill="' + pal.hpNum + '" opacity="' + n(o) + '"/>'
    );
  }
  // дальній квартал — тьмяний силует
  for (const b of skyline(seed, FAR, 30, 84)) {
    parts.push(
      '<rect x="' +
        b.x +
        '" y="' +
        (SKY_H - 30 - b.h) +
        '" width="' +
        b.w +
        '" height="' +
        (b.h + 30) +
        '" fill="' +
        pal.terrainBlockedFog[1] +
        '"/>'
    );
  }
  // ближній квартал — темний, з вікнами (горять — від сіду, мерехтять — від раунду) і вогнями на дахах
  const near = skyline(seed, NEAR, 16, 58);
  near.forEach((b, i) => {
    const top = SKY_H - b.h;
    parts.push(
      '<rect class="air-house" x="' +
        b.x +
        '" y="' +
        top +
        '" width="' +
        b.w +
        '" height="' +
        b.h +
        '" fill="' +
        pal.terrainOpenFog[0] +
        '"/>'
    );
    if (unit(seed, NEAR, i, 4) < 0.3)
      parts.push(
        '<rect x="' + n(b.x + b.w / 2 - 1) + '" y="' + (top - 14) + '" width="2" height="14" fill="' + pal.terrainOpenFog[0] + '"/>'
      );
    if (unit(seed, NEAR, i, 4) < 0.3)
      parts.push('<circle cx="' + n(b.x + b.w / 2) + '" cy="' + (top - 15) + '" r="1.6" fill="' + pal.owFlash + '"/>');
    for (let wy = top + 8, row = 0; wy < SKY_H - 6; wy += 11, row++) {
      for (let wx = b.x + 5, col = 0; wx < b.x + b.w - 7; wx += 9, col++) {
        const lit = unit(seed, WIN, i, row * 16 + col) < 0.28;
        if (!lit) continue;
        const warm = unit(seed, WIN, i, row * 16 + col, 1) < 0.7;
        const o = 0.45 + unit(seed, LIT, round, i, row * 16 + col) * 0.45;
        parts.push(
          '<rect class="air-win" x="' +
            wx +
            '" y="' +
            wy +
            '" width="4" height="5" fill="' +
            (warm ? pal.trustMid : pal.hangarLight) +
            '" opacity="' +
            n(o) +
            '"/>'
        );
      }
    }
  });
  return (
    '<svg viewBox="0 0 ' +
    SKY_W +
    ' ' +
    SKY_H +
    '" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">' +
    parts.join('') +
    '</svg>'
  );
}

// Кадр аркуша значків геосцени (assets/geo-icons.png): зонд-розвідник — перша клітинка, збирач — друга (ADR-0163).
export const PROBE_CELL: Readonly<Record<'розвідник' | 'збирач', number>> = { розвідник: 0, збирач: 1 };
