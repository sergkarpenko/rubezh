// src/core/base-map.test.ts
// п25.5 (ADR-0211; ADR-0207 п. 11, п. 18; EARS 7 Фази 25): мапа штурму бази за планом — поверхи смугами,
// кімнати збудованих місць з дверима, незбудоване — скеля, шахта ліфта — вхід ворогів згори, загін — у
// кінці коридору найглибшого поверху, турелі постів — у дверях, «Ключа брами» — біля загону; зв'язність.

import { describe, expect, it } from 'vitest';
import { isImpassable, mulberry32, type GameMap, type Vec2 } from './combat';
import { BASE_COLS, BASE_PLACES, BUILD_KINDS, createBasePlan, type BasePlan, type RoomKind } from './base';
import {
  BASE_ENTRY,
  BASE_GATE_TURRETS,
  BASE_MAP_H,
  BASE_MAP_W,
  BASE_SQUAD_ZONE,
  ROOM_H,
  ROOM_LOW,
  ROOM_W,
  SHAFT_W,
  baseAssaultMap,
  baseCellKind,
  corridorY,
  roomDoor,
  roomOrigin,
} from './base-map';

const k = (p: Vec2): string => p.x + ',' + p.y;

function roomCells(place: number): Vec2[] {
  const o = roomOrigin(place);
  const out: Vec2[] = [];
  for (let dy = 0; dy < ROOM_H; dy++) for (let dx = 0; dx < ROOM_W; dx++) out.push({ x: o.x + dx, y: o.y + dy });
  return out;
}

// Усі прохідні клітинки, досяжні від входу (4 напрямки).
function reach(map: GameMap, from: Vec2): Set<string> {
  const seen = new Set([k(from)]);
  const q = [from];
  while (q.length > 0) {
    const p = q.shift()!;
    for (const n of [
      { x: p.x + 1, y: p.y },
      { x: p.x - 1, y: p.y },
      { x: p.x, y: p.y + 1 },
      { x: p.x, y: p.y - 1 },
    ]) {
      if (n.x < 0 || n.y < 0 || n.x >= map.width || n.y >= map.height || seen.has(k(n)) || isImpassable(map, n)) continue;
      seen.add(k(n));
      q.push(n);
    }
  }
  return seen;
}

// Випадковий план: кожне вільне місце — з імовірністю ½ один із видів, рівень I чи II.
function randomPlan(seed: number): BasePlan {
  const rng = mulberry32(seed);
  const plan = createBasePlan();
  for (let p = 0; p < BASE_PLACES; p++) {
    if (plan.places[p] !== null || rng() < 0.5) continue;
    const kind: RoomKind = BUILD_KINDS[Math.floor(rng() * BUILD_KINDS.length)];
    plan.places[p] = { kind, level: rng() < 0.5 ? 1 : 2 };
  }
  return plan;
}

describe('п25.5: геометрія мапи бази (ADR-0211)', () => {
  it('20 × 20; три поверхи — смуги по 7 рядків: коридор у 2 рядки, двері, кімнати 3 × 3; шахта — x 0–2', () => {
    expect([BASE_MAP_W, BASE_MAP_H]).toEqual([20, 20]);
    expect([0, 1, 2].map(corridorY)).toEqual([0, 7, 14]);
    // місця поверху: колонка 0 — біля шахти, як на картині бази; кімнати не перетинаються зі стінами між ними
    expect([0, 1, 2, 3].map((p) => roomOrigin(p))).toEqual([
      { x: 4, y: 3 },
      { x: 8, y: 3 },
      { x: 12, y: 3 },
      { x: 16, y: 3 },
    ]);
    expect(roomOrigin(BASE_COLS + 1)).toEqual({ x: 8, y: 10 });
    expect(roomOrigin(BASE_PLACES - 1)).toEqual({ x: 16, y: 17 });
    expect(roomDoor(0)).toEqual({ x: 5, y: 2 });
    const all = new Set<string>();
    for (let p = 0; p < BASE_PLACES; p++) for (const c of roomCells(p)) all.add(k(c));
    expect(all.size).toBe(BASE_PLACES * ROOM_W * ROOM_H);
    for (const c of all) expect(Number(c.split(',')[0])).toBeGreaterThanOrEqual(SHAFT_W + 1);
  });

  it('старт (лише «Лабораторія» і «Кузня»): відкриті коридори, шахта і дві кімнати з дверима; решта місць — скеля', () => {
    const { map } = baseAssaultMap(createBasePlan(), 1);
    const open = new Set<string>();
    for (let y = 0; y < BASE_MAP_H; y++) for (let x = 0; x < BASE_MAP_W; x++) if (!map.blocked.has(x + ',' + y)) open.add(x + ',' + y);
    const want = new Set<string>();
    for (const f of [0, 1, 2]) for (const y of [corridorY(f), corridorY(f) + 1]) for (let x = 0; x < BASE_MAP_W; x++) want.add(x + ',' + y);
    for (let y = 0; y < corridorY(2) + 2; y++) for (let x = 0; x < SHAFT_W; x++) want.add(x + ',' + y);
    for (const p of [0, 1]) for (const c of [...roomCells(p), roomDoor(p)]) want.add(k(c));
    expect([...open].sort()).toEqual([...want].sort());
    for (let p = 2; p < BASE_PLACES; p++) for (const c of roomCells(p)) expect(map.blocked.has(k(c))).toBe(true);
  });

  it('місце в будівництві нового виду — ще скеля; покращення збудованого — кімната лишається', () => {
    const plan = createBasePlan();
    plan.build = { place: 5, kind: 'post', level: 1, ticksLeft: 10 };
    expect(baseAssaultMap(plan, 3).map.blocked.has(k(roomOrigin(5)))).toBe(true);
    expect(baseAssaultMap(plan, 3).posts).toEqual([]);
    plan.places[6] = { kind: 'post', level: 1 };
    plan.build = { place: 6, kind: 'post', level: 2, ticksLeft: 10 };
    const l = baseAssaultMap(plan, 3);
    expect(l.map.blocked.has(k(roomOrigin(6)))).toBe(false);
    expect(l.posts).toEqual([{ place: 6, pos: roomDoor(6), level: 1 }]); // поки йде покращення — рівень I
  });

  it('вхід ворогів — шахта згори (6 клітинок), загін — кінець коридору найглибшого поверху, «Ключ брами» — перед загоном', () => {
    expect(BASE_ENTRY).toHaveLength(6);
    for (const c of BASE_ENTRY) expect(c.x < SHAFT_W && c.y < 2).toBe(true);
    expect(BASE_SQUAD_ZONE).toHaveLength(5); // до п'яти бійців (п22.4)
    for (const c of [...BASE_SQUAD_ZONE, ...BASE_GATE_TURRETS]) expect([corridorY(2), corridorY(2) + 1]).toContain(c.y);
    const cells = [...BASE_ENTRY, ...BASE_SQUAD_ZONE, ...BASE_GATE_TURRETS].map(k);
    expect(new Set(cells).size).toBe(cells.length);
  });

  it('пости: двері кімнат, вищий рівень першим, далі — місце', () => {
    const plan = createBasePlan();
    plan.places[9] = { kind: 'post', level: 1 };
    plan.places[4] = { kind: 'post', level: 1 };
    plan.places[11] = { kind: 'post', level: 2 };
    plan.places[5] = { kind: 'infirmary', level: 2 };
    expect(baseAssaultMap(plan, 1).posts).toEqual([
      { place: 11, pos: roomDoor(11), level: 2 },
      { place: 4, pos: roomDoor(4), level: 1 },
      { place: 9, pos: roomDoor(9), level: 1 },
    ]);
  });
});

describe('п25.5: низькі перешкоди і зв’язність', () => {
  it('на 400 випадкових планах і сідах: усе відкрите досяжне від входу; обладнання — ROOM_LOW на кімнату, у бічних стовпцях', () => {
    for (let s = 1; s <= 400; s++) {
      const plan = s === 1 ? createBasePlan() : randomPlan(s);
      const { map, entry, squad, gateTurrets, posts } = baseAssaultMap(plan, s * 7919);
      const r = reach(map, entry[0]);
      for (let y = 0; y < BASE_MAP_H; y++)
        for (let x = 0; x < BASE_MAP_W; x++) {
          const c = { x, y };
          if (!isImpassable(map, c)) expect(r.has(k(c)), `сід ${s}, клітинка ${k(c)}`).toBe(true);
        }
      for (const c of [...entry, ...squad, ...gateTurrets, ...posts.map((p) => p.pos)]) {
        expect(map.low?.has(k(c)) ?? false).toBe(false);
        expect(map.blocked.has(k(c))).toBe(false);
      }
      for (let p = 0; p < BASE_PLACES; p++) {
        if (plan.places[p] === null) continue;
        const low = roomCells(p).filter((c) => map.low?.has(k(c)));
        expect(low).toHaveLength(ROOM_LOW);
        const o = roomOrigin(p);
        for (const c of low) expect([o.x, o.x + ROOM_W - 1]).toContain(c.x);
        // клітинка за дверима — вільна (вхід у кімнату)
        expect(map.low?.has(k({ x: roomDoor(p).x, y: o.y })) ?? false).toBe(false);
      }
    }
  });

  it('ящики коридорів — лише праворуч від шахти, не на клітинках перед дверима', () => {
    const plan = randomPlan(5);
    for (let s = 0; s < 100; s++) {
      const { map } = baseAssaultMap(plan, s);
      for (const c of map.low ?? []) {
        const [x, y] = c.split(',').map(Number);
        if (![0, 1, 2].some((f) => y === corridorY(f) || y === corridorY(f) + 1)) continue;
        expect(x).toBeGreaterThan(SHAFT_W);
        for (let p = 0; p < BASE_PLACES; p++)
          if (plan.places[p] !== null) expect(k({ x: roomDoor(p).x, y: roomDoor(p).y - 1 })).not.toBe(c);
      }
    }
  });

  it('детермінізм: той самий план і сід — та сама мапа; інший сід — ті самі стіни', () => {
    const plan = randomPlan(11);
    const a = baseAssaultMap(plan, 42);
    const b = baseAssaultMap(plan, 42);
    expect([...a.map.blocked]).toEqual([...b.map.blocked]);
    expect([...(a.map.low ?? [])]).toEqual([...(b.map.low ?? [])]);
    const c = baseAssaultMap(plan, 43);
    expect([...c.map.blocked].sort()).toEqual([...a.map.blocked].sort());
    let differ = false;
    for (let s = 44; s < 60 && !differ; s++)
      differ = [...(baseAssaultMap(plan, s).map.low ?? [])].sort().join() !== [...(a.map.low ?? [])].sort().join();
    expect(differ).toBe(true);
  });

  it('план не змінюється', () => {
    const plan = randomPlan(3);
    const before = JSON.stringify(plan);
    baseAssaultMap(plan, 1);
    expect(JSON.stringify(plan)).toBe(before);
  });
});

describe('п27.7 (ADR-0226): baseCellKind — вид клітинки мапи штурму для тайлів', () => {
  it('шахта, коридор, двері, кімната; стіна — біля кімнати чи дверей, решта закритого — скеля', () => {
    const plan = createBasePlan(); // «Лабораторія» (місце 0) і «Кузня» (1) — перший поверх
    const { map } = baseAssaultMap(plan, 7);
    const open = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < map.width && y < map.height && !map.blocked.has(x + ',' + y);
    const kind = (x: number, y: number): string => baseCellKind(open, x, y);
    expect([kind(1, 0), kind(1, 10), kind(1, 15)]).toEqual(['shaft', 'shaft', 'shaft']); // шахта на всю глибину
    expect([kind(10, 0), kind(19, 1), kind(10, 15)]).toEqual(['corridor', 'corridor', 'corridor']);
    const door = roomDoor(0);
    expect(kind(door.x, door.y)).toBe('corridor'); // двері — підлога коридорів
    const o = roomOrigin(1);
    expect([kind(o.x, o.y), kind(o.x + 2, o.y + 2)]).toEqual(['room', 'room']);
    expect([kind(o.x - 1, o.y), kind(o.x, o.y - 1), kind(o.x + 1, o.y + 3)]).toEqual(['wall', 'wall', 'wall']); // стіни кімнати
    const empty = roomOrigin(3); // місце 4 першого поверху не збудоване — скеля, і її межа з коридором — теж
    expect([kind(empty.x + 1, empty.y + 1), kind(empty.x + 1, empty.y - 1)]).toEqual(['rock', 'rock']);
    expect(kind(SHAFT_W, 17)).toBe('rock'); // під коридором найглибшого поверху без кімнат
    expect(kind(1, 17)).toBe('rock'); // шахта закінчується на найглибшому поверсі
    // аудит PR #596: стовпець x = SHAFT_W між шахтою й кімнатою колонки 0 — стіна, коли місце збудоване, інакше скеля
    plan.places[8] = { kind: 'post', level: 1 };
    const deep = baseAssaultMap(plan, 7).map;
    const openD = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < deep.width && y < deep.height && !deep.blocked.has(x + ',' + y);
    const r8 = roomOrigin(8);
    expect([baseCellKind(openD, SHAFT_W, r8.y), baseCellKind(openD, SHAFT_W, r8.y + 2)]).toEqual(['wall', 'wall']);
    expect(baseCellKind(openD, 1, r8.y)).toBe('rock'); // низ шахти поруч із кімнатою — скеля (не торкається кімнати)
    expect(kind(SHAFT_W, roomOrigin(4).y)).toBe('rock'); // місце 5 (колонка 0 другого поверху) не збудоване
  });

  it('500 випадкових планів: кімната ⇔ 3 × 3 збудованого місця, шахта ⇔ x < SHAFT_W, стіна ⇔ закрита біля кімнати чи дверей', () => {
    const rng = mulberry32(276);
    for (let n = 0; n < 500; n++) {
      const plan = createBasePlan();
      for (let p = 2; p < BASE_PLACES; p++)
        if (rng() < 0.5) plan.places[p] = { kind: BUILD_KINDS[Math.floor(rng() * BUILD_KINDS.length)], level: 1 };
      const { map } = baseAssaultMap(plan, n);
      const open = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < map.width && y < map.height && !map.blocked.has(x + ',' + y);
      const room = new Set<string>();
      const near = new Set<string>(); // кімнати й двері — їхні 8 сусідів
      plan.places.forEach((r, p) => {
        if (r === null) return;
        const o = roomOrigin(p);
        const d = roomDoor(p);
        for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) room.add(o.x + dx + ',' + (o.y + dy));
        for (const c of [...[0, 1, 2].flatMap((dy) => [0, 1, 2].map((dx) => ({ x: o.x + dx, y: o.y + dy }))), d])
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) near.add(c.x + dx + ',' + (c.y + dy));
      });
      for (let y = 0; y < map.height; y++)
        for (let x = 0; x < map.width; x++) {
          const kind = baseCellKind(open, x, y);
          const key = x + ',' + y;
          expect(kind === 'room', key).toBe(room.has(key));
          if (open(x, y)) expect(kind === 'shaft', key).toBe(x < SHAFT_W);
          else expect(kind, key).toBe(near.has(key) ? 'wall' : 'rock');
        }
    }
  });
});
