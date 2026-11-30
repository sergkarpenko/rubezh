// src/core/landing.ts
// п26.4 (ADR-0216; ADR-0213 п. 6, п. 15; рішення власника «Горизонталь і вертикаль», «≈ 1 з 3»):
// висадка місії зонда за сідом — кут загону, кут ворогів (сусідній по горизонталі чи вертикалі,
// без діагоналі) і чи є засідка. Окремий генератор від сіду місії — бойовий RNG не зсувається.
// Окремий модуль: його підміняють UI-тести сторінки (main.ui.test.ts), що перевіряють флоу UI
// на класичних кутах (2, 2) і (17, 2); саме правило перевіряють тести ядра й сценарії e2e.
// Чиста логіка без DOM; RNG — лише свій (ADR-0003).

import { mulberry32, type Vec2 } from './combat';

// Чотири кути мапи місії зонда 20 × 20 — центри чистих зон 3 × 3 (districtMap з corners).
export const MISSION_CORNERS: readonly Vec2[] = [
  { x: 2, y: 2 },
  { x: 17, y: 2 },
  { x: 2, y: 17 },
  { x: 17, y: 17 },
];

export const AMBUSH_CHANCE = 1 / 3; // засідка — приблизно в кожній третій місії
export const AMBUSH_MAX = 2; // засідників не більше двох (половина складу, не менше одного)
const LANDING_SALT = 0x1a4d_e2b5;

export interface Landing {
  squad: Vec2; // кут загону
  enemy: Vec2; // кут ворогів
  ambush: boolean;
}

// Кидки генератора: кут загону (1 з 4), вісь пари (горизонталь / вертикаль), засідка.
export function missionLanding(seed: number): Landing {
  const rng = mulberry32((seed ^ LANDING_SALT) >>> 0);
  const squad = MISSION_CORNERS[Math.floor(rng() * MISSION_CORNERS.length)];
  const vertical = rng() < 0.5;
  const enemy = MISSION_CORNERS.find((c) => (vertical ? c.x === squad.x && c.y !== squad.y : c.y === squad.y && c.x !== squad.x)) as Vec2;
  return { squad: { ...squad }, enemy: { ...enemy }, ambush: rng() < AMBUSH_CHANCE };
}

// Клітинки зони, описаної відносно кута from, — віддзеркалені до кута to (по осях, де кути різняться):
// кути симетричні відносно середини мапи, тож по такій осі x' = from.x + to.x − x.
export function mirrorZone(cells: readonly Vec2[], from: Vec2, to: Vec2): Vec2[] {
  return cells.map((c) => ({
    x: from.x === to.x ? c.x : from.x + to.x - c.x,
    y: from.y === to.y ? c.y : from.y + to.y - c.y,
  }));
}
