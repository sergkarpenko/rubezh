// src/unit-aim.ts — Т.704 (ADR-0347): кут до цілі й пози, довернуті до неї.
// Кадри — assets/units-aim.webp: їх робить `scripts/assets/convert_aim_t704.py` з чинних кадрів атласа (нових малюнків
// немає). Кадр 128 × 128 — кадр атласа 96 і поле 16 довкола: ствол виходить за клітинку атласа. Стовпці 0–8 — «постріл»
// (крок + 4), 9–17 — «наготові» (стоїть, зброя дивиться на ціль; без спалаху). Лише відображення — ядро про кут не знає.

import type { Vec2 } from './core/combat';
import type { MuzzleKey } from './render-units';
import unitAimUrl from '../assets/units-aim.webp';

/** Кут до цілі кроками по 22,5°: 0 — убік, 4 — рівно вгору, −4 — рівно вниз (бік дає дзеркало кадру). */
export type AimStep = -4 | -3 | -2 | -1 | 0 | 1 | 2 | 3 | 4;

export function aimStep(from: Vec2, to: Vec2): AimStep {
  const rad = Math.atan2(from.y - to.y, Math.abs(to.x - from.x)); // та сама клітинка — 0
  return (Math.round(rad / (Math.PI / 8)) + 0) as AimStep; // + 0: без «−0»
}

export const AIM_FRAME = 128;
export const AIM_PAD = 16;
const FIRE_COLS = 9;

/** Ряд аркуша; `ready` — є пози «наготові»; `muzzle` — дуло кадрів «постріл» від −4 до 4 у просторі кадру атласа 96, натив. */
interface AimRow {
  row: number;
  ready: boolean;
  muzzle: readonly (readonly [number, number])[];
}
// Числа — зі звіту `scripts/assets/aim-t704-report.json` (гейт — render.aim.test.ts). Матка жалить хвостом, Вартовий і
// Аватар б'ють променем з грудей: зброї в руках немає, тож стоять вони, як стояли. Гончак і підривник б'ють упритул.
// prettier-ignore
export const AIM_ROWS: Readonly<Partial<Record<MuzzleKey, AimRow>>> = {
  player: { row: 0, ready: true, muzzle: [[58, 88], [67, 86], [75, 81], [82, 57], [78, 45], [69, 36], [76, 26], [62, 19], [56, 18]] },
  alien: { row: 1, ready: true, muzzle: [[53, 93], [46, 90], [38, 84], [2, 67], [4, 49], [12, 33], [17, 12], [36, 4], [45, 3]] },
  golem: { row: 2, ready: true, muzzle: [[26, 85], [26, 85], [26, 85], [9, 67], [10, 52], [17, 38], [18, 24], [31, 17], [40, 14]] },
  eye: { row: 3, ready: true, muzzle: [[44, 94], [38, 92], [31, 88], [25, 72], [26, 64], [30, 56], [32, 53], [40, 48], [44, 47]] },
  swarm: { row: 4, ready: false, muzzle: [[47, 90], [45, 90], [42, 88], [44, 93], [40, 91], [37, 87], [37, 81], [38, 77], [40, 75]] },
  shadow: { row: 5, ready: true, muzzle: [[22, 83], [22, 83], [22, 83], [10, 60], [12, 44], [20, 30], [22, 27], [39, 18], [41, 18]] },
  caster: { row: 6, ready: true, muzzle: [[17, 91], [17, 91], [17, 91], [8, 64], [10, 48], [18, 34], [20, 17], [39, 9], [44, 8]] },
  queen: { row: 7, ready: false, muzzle: [[28, 91], [28, 91], [28, 91], [35, 24], [35, 24], [35, 24], [44, 41], [44, 41], [44, 41]] },
  warden: { row: 8, ready: false, muzzle: [[13, 91], [13, 91], [13, 91], [0, 64], [2, 44], [12, 26], [12, 7], [22, 1], [22, 1]] },
  avatar: { row: 9, ready: false, muzzle: [[39, 91], [39, 91], [-1, 63], [-1, 59], [3, 40], [14, 24], [17, 12], [38, 4], [43, 3]] },
  cultist: { row: 10, ready: true, muzzle: [[15, 74], [15, 74], [15, 74], [3, 64], [5, 46], [14, 30], [15, 22], [33, 12], [38, 11]] },
  blinker: { row: 11, ready: true, muzzle: [[8, 80], [8, 80], [8, 80], [7, 66], [9, 50], [17, 36], [18, 21], [30, 15], [41, 13]] },
  weaver: { row: 12, ready: true, muzzle: [[10, 84], [10, 84], [10, 84], [5, 68], [6, 50], [14, 34], [10, 26], [29, 13], [31, 12]] },
};

let aimImg: CanvasImageSource | null = null;
/** Ліниве завантаження аркуша — патерн initUnitAtlas; без аркуша — кадри атласа «угору» / «униз», як до Т.704. */
export function initUnitAim(load: (url: string, onLoad: (img: CanvasImageSource) => void) => void): void {
  aimImg = null;
  load(unitAimUrl, (img) => {
    aimImg = img;
  });
}

/** Довернута поза кроку: звідки малювати й де дуло. Немає — ціль збоку, вигляд без такої пози чи аркуш ще вантажиться. */
export function aimPose(
  key: MuzzleKey,
  step: AimStep | undefined,
  fire: boolean
): { img: CanvasImageSource; sx: number; sy: number; muzzle: readonly [number, number] } | undefined {
  const r = AIM_ROWS[key];
  if (aimImg === null || r === undefined || step === undefined || step === 0 || (!fire && !r.ready)) return undefined;
  const i = step + 4;
  return { img: aimImg, sx: (fire ? i : i + FIRE_COLS) * AIM_FRAME, sy: r.row * AIM_FRAME, muzzle: r.muzzle[i] };
}

/** Чи тримає вигляд зброю піднятою стоячи (плашка HP тоді не має її накривати). */
export const hasReadyPose = (key: MuzzleKey): boolean => aimImg !== null && AIM_ROWS[key]?.ready === true;
