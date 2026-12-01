// src/core/base-map.ts
// п25.5 (ADR-0207 п. 11, п. 18; ADR-0211): мапа штурму бази за планом бази. ADR-0002: чисте ядро без DOM;
// ADR-0003: детермінізм — стіни й кімнати з плану, низькі перешкоди — окремим генератором від сіду бою.
//
// Мапа 20 × 20 (як мапа штурму до п25.5). Кожен поверх плану — смуга з 7 рядків (останній — 6):
// коридор у 2 рядки, ряд стіни з дверима, кімнати в 3 рядки, ряд скелі між поверхами. Шахта ліфта —
// три стовпці ліворуч (x 0–2), з'єднує коридори всіх поверхів; вороги заходять у шахту згори (рядки 0–1
// — коридор першого поверху). Чотири місця поверху — кімнати 3 × 3 праворуч від шахти (колонка 0 — біля
// шахти, як на картині бази); двері — посередині верхньої стіни кімнати, у коридор свого поверху.
// Незбудоване місце — скеля (кімнати немає). Загін — у кінці коридору найглибшого поверху (оборона вглиб);
// турелі «Оборонних постів» — у дверях своїх кімнат, турелі «Ключа брами» — біля загону.

import { mulberry32, type GameMap, type Vec2 } from './combat';
import { BASE_COLS, BASE_FLOORS, BASE_PLACES, placeFloor, type BasePlan, type RoomKind } from './base';
import { reachable } from './mission';

export const BASE_MAP_W = 20;
export const BASE_MAP_H = 20;
export const SHAFT_W = 3; // шахта ліфта — x 0..2
export const FLOOR_ROWS = 7; // смуга поверху: коридор 2, стіна з дверима 1, кімнати 3, скеля 1
export const ROOM_W = 3;
export const ROOM_H = 3;

// Верхній рядок коридору поверху f.
export function corridorY(f: number): number {
  return f * FLOOR_ROWS;
}

// Ліва верхня клітинка кімнати місця place (кімнати x 4–6, 8–10, 12–14, 16–18; стіни між ними).
export function roomOrigin(place: number): Vec2 {
  const f = placeFloor(place);
  const c = place % BASE_COLS;
  return { x: SHAFT_W + 1 + c * (ROOM_W + 1), y: corridorY(f) + 3 };
}

// Двері кімнати — посередині верхньої стіни (ряд під коридором свого поверху).
export function roomDoor(place: number): Vec2 {
  const o = roomOrigin(place);
  return { x: o.x + 1, y: o.y - 1 };
}

// Вхід ворогів — шахта згори: 6 клітинок (4 вороги штурму і надбавка за загін, ADR-0186).
export const BASE_ENTRY: readonly Vec2[] = [
  { x: 1, y: 0 },
  { x: 0, y: 0 },
  { x: 2, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: 2, y: 1 },
];

// Зона загону — правий кінець коридору найглибшого поверху (до п'яти бійців, порядок SPAWN_CELLS).
const DEEP = corridorY(BASE_FLOORS - 1);
export const BASE_SQUAD_ZONE: readonly Vec2[] = [
  { x: 19, y: DEEP + 1 },
  { x: 18, y: DEEP + 1 },
  { x: 19, y: DEEP },
  { x: 18, y: DEEP },
  { x: 17, y: DEEP + 1 },
];

// Турелі «Ключа брами» — перед загоном, у верхньому ряду коридору (нижній лишається вільним для ходу).
export const BASE_GATE_TURRETS: readonly Vec2[] = [
  { x: 17, y: DEEP },
  { x: 16, y: DEEP },
];

// Низькі перешкоди: у кімнаті — обладнання (кандидат 2 на кімнату), у коридорах — ящики (кандидат 1 на поверх
// на кожні 6 клітинок довжини). Окремий генератор від сіду бою, як низькі перешкоди місій (ADR-0166).
export const ROOM_LOW = 2;
const LOW_SALT = 0xba5e_0f25;

const k = (p: Vec2): string => p.x + ',' + p.y;

export interface BaseAssaultLayout {
  map: GameMap;
  entry: Vec2[]; // клітинки входу ворогів (ASSAULT_ENEMIES + надбавка — перші n)
  squad: Vec2[]; // зона загону (перші n — бійці)
  gateTurrets: Vec2[]; // турелі «Ключа брами»
  posts: { place: number; pos: Vec2; level: number }[]; // двері «Оборонних постів» у порядку видачі турелей
}

// Збудоване приміщення на місці (місце в будівництві нового виду — ще скеля з риштуванням, тобто незбудоване).
function roomAt(plan: BasePlan, place: number): RoomKind | null {
  return plan.places[place]?.kind ?? null;
}

// п27.7 (ADR-0226, 246 (е)): вид клітинки мапи штурму для тайлів рендера. Відкрита: шахта (x < SHAFT_W) — ґрати,
// кімната (ряди 3–5 смуги поверху, праворуч від шахти) — підлога кімнати, решта (коридор і двері) — підлога коридорів.
// Закрита: стіна приміщення — торкається (8 сусідів) відкритої клітинки кімнати чи дверей; інакше — скеля.
export type BaseCellKind = 'shaft' | 'corridor' | 'room' | 'wall' | 'rock';

const roomBand = (x: number, y: number): boolean => x >= SHAFT_W && y % FLOOR_ROWS >= 2;

export function baseCellKind(open: (x: number, y: number) => boolean, x: number, y: number): BaseCellKind {
  if (open(x, y)) {
    if (x < SHAFT_W) return 'shaft';
    return y % FLOOR_ROWS > 2 ? 'room' : 'corridor';
  }
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx !== 0 || dy !== 0) && roomBand(x + dx, y + dy) && open(x + dx, y + dy)) return 'wall';
    }
  return 'rock';
}

export function baseAssaultMap(plan: BasePlan, seed: number): BaseAssaultLayout {
  const open = new Set<string>();
  // коридори всіх поверхів і шахта між ними
  for (let f = 0; f < BASE_FLOORS; f++) {
    const y0 = corridorY(f);
    for (let y = y0; y < y0 + 2; y++) for (let x = 0; x < BASE_MAP_W; x++) open.add(x + ',' + y);
  }
  for (let y = 0; y < corridorY(BASE_FLOORS - 1) + 2; y++) for (let x = 0; x < SHAFT_W; x++) open.add(x + ',' + y);
  // кімнати збудованих місць з дверима
  const rooms: number[] = [];
  for (let place = 0; place < BASE_PLACES; place++) {
    if (roomAt(plan, place) === null) continue;
    rooms.push(place);
    const o = roomOrigin(place);
    for (let dy = 0; dy < ROOM_H; dy++) for (let dx = 0; dx < ROOM_W; dx++) open.add(o.x + dx + ',' + (o.y + dy));
    open.add(k(roomDoor(place)));
  }
  const blocked = new Set<string>();
  for (let y = 0; y < BASE_MAP_H; y++) for (let x = 0; x < BASE_MAP_W; x++) if (!open.has(x + ',' + y)) blocked.add(x + ',' + y);

  // турелі постів: вищий рівень першим, далі — місце (детерміновано; кількість обрізає викликач, postTurrets)
  const posts = rooms
    .filter((p) => roomAt(plan, p) === 'post')
    .map((place) => ({ place, pos: roomDoor(place), level: plan.places[place]!.level }))
    .sort((a, b) => b.level - a.level || a.place - b.place);

  // клітинки без перешкод: вхід, загін, турелі, двері й клітинки перед ними (у коридорі й у кімнаті)
  const keep = new Set<string>([...BASE_ENTRY, ...BASE_SQUAD_ZONE, ...BASE_GATE_TURRETS].map(k));
  for (const place of rooms) {
    const d = roomDoor(place);
    for (const c of [d, { x: d.x, y: d.y - 1 }, { x: d.x, y: d.y + 1 }]) keep.add(k(c));
  }

  const rng = mulberry32((seed ^ LOW_SALT) >>> 0);
  const low = new Set<string>();
  // обладнання кімнат: ROOM_LOW клітинок з шести бічних (стовпці кімнати 0 і 2)
  for (const place of rooms) {
    const o = roomOrigin(place);
    const side: Vec2[] = [];
    for (let dy = 0; dy < ROOM_H; dy++) for (const dx of [0, ROOM_W - 1]) side.push({ x: o.x + dx, y: o.y + dy });
    for (let i = 0; i < ROOM_LOW; i++) {
      const j = Math.floor(rng() * side.length);
      low.add(k(side.splice(j, 1)[0]));
    }
  }
  // ящики коридорів: стовпці праворуч від шахти, по одному на відрізок у 6 клітинок, ряд — кидком;
  // ящик не стає під чи навскіс від ящика іншого ряду чи чистої клітинки (коридор у 2 рядки не перекривається)
  for (let f = 0; f < BASE_FLOORS; f++) {
    for (let x0 = SHAFT_W + 1; x0 + 5 < BASE_MAP_W; x0 += 6) {
      const x = x0 + Math.floor(rng() * 6);
      const y = corridorY(f) + (rng() < 0.5 ? 0 : 1);
      const other = y === corridorY(f) ? y + 1 : y - 1;
      // ні в цьому стовпці, ні навскіс від сусіднього ящика іншого ряду — прохід лишається (4 напрямки)
      const shut = [x - 1, x, x + 1].some((xx) => keep.has(k({ x: xx, y: other })) || low.has(k({ x: xx, y: other })));
      if (keep.has(k({ x, y })) || shut) continue;
      low.add(k({ x, y }));
    }
  }

  const map: GameMap = { width: BASE_MAP_W, height: BASE_MAP_H, blocked, ...(low.size > 0 ? { low } : {}) };
  // інваріант: загін, турелі й двері досяжні від входу (коридори і шахта відкриті завжди)
  const targets = [...BASE_SQUAD_ZONE, ...BASE_GATE_TURRETS, ...rooms.map(roomDoor)];
  if (!reachable(map, BASE_ENTRY[0], targets)) throw new Error('Мапа штурму бази не зв’язна');
  return {
    map,
    entry: BASE_ENTRY.map((c) => ({ ...c })),
    squad: BASE_SQUAD_ZONE.map((c) => ({ ...c })),
    gateTurrets: BASE_GATE_TURRETS.map((c) => ({ ...c })),
    posts,
  };
}
