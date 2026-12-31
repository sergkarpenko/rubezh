// src/core/map.ts
// Ітерація 2: пошук шляху (A*), туман війни, генератор тестових мап.
// ADR-0002: Чисте ядро логіки без DOM/Canvas
// ADR-0006: Туман війни — лише рельєф (юніти не блокують огляд)
//
// Чиста логіка без DOM/Canvas; туман рахується лише по рельєфу (юніти не блокують огляд — MVP-спрощення).

import {
  MOVE_AP_PER_CELL,
  sightLines,
  hiddenFrom,
  inViewRange,
  viewersOf,
  seenEnemies,
  isImpassable,
  isInside,
  knownTrapAt,
  mulberry32,
  unitAt,
  type GameMap,
  type GameState,
  type Side,
  type Unit,
  type Vec2,
  VISION_RANGE,
} from './combat';

// п17.3: константа переїхала в combat.ts (її бере дозор); тут — реекспорт для чинних імпортів.
export { VISION_RANGE };

function key(pos: Vec2): string {
  return pos.x + ',' + pos.y;
}

// --- Пошук шляху (A*, 4 напрямки, евристика Мангеттен) ---

/**
 * Коротший шлях від start до goal (не включаючи start) або null, якщо ціль недосяжна.
 * Перешкоди та зайняті юнітами клітинки непрохідні; ціль, зайнята юнітом → null.
 * Вартість: path.length × MOVE_AP_PER_CELL (див. pathApCost).
 * seen (ADR-0081) — клітинки, які бачить той, хто планує шлях (ключі "x,y"):
 * юніт поза ними шляху не перекриває — планувальник про нього не знає, і шлях
 * не видає його позицію. Без seen — усі юніти відомі (ШІ, боти).
 */
// Чи займає клітинку юніт, відомий тому, хто планує з клітинки start (ADR-0081): без seen — будь-який; з seen
// (туман сторони юніта на start, без юніта — гравця) — лише на видимій клітинці і не невидимий для неї привид
// (п29.3, ADR-0237 п. 4).
// п32.4 (Т.338): туман планувальника — будь-що з `has` (Set клітинок або лінива перевірка бота загону `fog`).
export type SeenCells = Pick<ReadonlySet<string>, 'has'>;
export function knownUnitAt(state: GameState, start: Vec2, p: Vec2, seen?: SeenCells): boolean {
  const u = unitAt(state, p);
  if (u === undefined) return false;
  return seen === undefined || (seen.has(p.x + ',' + p.y) && !hiddenFrom(state, u, unitAt(state, start)?.side ?? 'player'));
}

// ADR-0368 п. 32: через помічену чужу «Пастку Розриву» маршруту немає — лише в саму її клітинку. Чия пастка чужа, каже юніт
// на start; без юніта (гадана дорога бота чи ШІ) пасток не рахувати. Непоміченої планувальник не знає — шлях її не видає.
export function trapAhead(state: GameState, start: Vec2): (p: Vec2) => boolean {
  const side = state.traps && unitAt(state, start)?.side;
  return side ? (p) => knownTrapAt(state, side, p) !== undefined : () => false;
}

export function findPath(state: GameState, start: Vec2, goal: Vec2, maxNodes = 2000, seen?: SeenCells): Vec2[] | null {
  const k = (p: Vec2) => p.x + ',' + p.y;
  if (k(start) === k(goal)) return []; // спершу старт = ціль, потім перевірка зайнятості
  const occupied = (p: Vec2): boolean => knownUnitAt(state, start, p, seen);
  const passable = (p: Vec2): boolean => isInside(state.map, p) && !isImpassable(state.map, p) && !occupied(p);
  if (!passable(goal)) return null;
  const trapped = trapAhead(state, start);

  const h = (p: Vec2) => Math.abs(p.x - goal.x) + Math.abs(p.y - goal.y);
  interface Node {
    pos: Vec2;
    g: number;
    f: number;
  }
  const open: Node[] = [{ pos: start, g: 0, f: h(start) }];
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>([[k(start), 0]]);
  const closed = new Set<string>();
  let visited = 0;

  while (open.length > 0 && visited < maxNodes) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (closed.has(k(cur.pos))) continue;
    closed.add(k(cur.pos));
    visited++;
    if (k(cur.pos) === k(goal)) {
      const path: Vec2[] = [];
      let ck: string | undefined = k(cur.pos);
      while (ck && ck !== k(start)) {
        const [x, y] = ck.split(',').map(Number);
        path.unshift({ x, y });
        ck = cameFrom.get(ck);
      }
      return path;
    }
    const nb: Vec2[] = [
      { x: cur.pos.x + 1, y: cur.pos.y },
      { x: cur.pos.x - 1, y: cur.pos.y },
      { x: cur.pos.x, y: cur.pos.y + 1 },
      { x: cur.pos.x, y: cur.pos.y - 1 },
    ];
    for (const n of nb) {
      if (closed.has(k(n)) || !passable(n) || (trapped(n) && k(n) !== k(goal))) continue;
      const ng = cur.g + 1;
      if (ng < (gScore.get(k(n)) ?? Infinity)) {
        gScore.set(k(n), ng);
        cameFrom.set(k(n), k(cur.pos));
        open.push({ pos: n, g: ng, f: ng + h(n) });
      }
    }
  }
  return null;
}

export function pathApCost(path: Vec2[]): number {
  return path.length * MOVE_AP_PER_CELL;
}

/**
 * Т.44: клітинки, до яких юніт зі start дійде за ap очок дій (ключі "x,y"; start не входить).
 * Те саме, що «findPath дає шлях із pathApCost <= ap», але одним обходом у ширину — на мапах,
 * де findPath не впирається в maxNodes (ігрова 20 × 20 — завжди; на мапі 100 × 100 findPath здається раніше).
 * Прохідність — як у findPath: перешкоди непрохідні; юніт перекриває клітинку,
 * лише коли seen не задано або клітинка в seen (ADR-0081: юніт у тумані зони не обрізає); клітинка поміченої пастки —
 * у зоні, але далі через неї обхід не йде (ADR-0368 п. 32).
 */
export function reachableCells(state: GameState, start: Vec2, ap: number, seen?: ReadonlySet<string>): Set<string> {
  const steps = Math.floor(ap / MOVE_AP_PER_CELL);
  const startKey = key(start);
  const out = new Set<string>();
  const trapped = trapAhead(state, start);
  let frontier: Vec2[] = [start];
  for (let d = 1; d <= steps && frontier.length > 0; d++) {
    const next: Vec2[] = [];
    for (const cur of frontier) {
      for (const n of [
        { x: cur.x + 1, y: cur.y },
        { x: cur.x - 1, y: cur.y },
        { x: cur.x, y: cur.y + 1 },
        { x: cur.x, y: cur.y - 1 },
      ]) {
        const nk = key(n);
        if (nk === startKey || out.has(nk)) continue;
        if (!isInside(state.map, n) || isImpassable(state.map, n)) continue;
        if (knownUnitAt(state, start, n, seen)) continue;
        out.add(nk);
        if (!trapped(n)) next.push(n);
      }
    }
    frontier = next;
  }
  return out;
}

/** Клітинки, досяжні з from самою мапою — без юнітів і пасток (ключі "x,y"; from входить). */
export function openCells(map: GameMap, from: Vec2): Set<string> {
  const seen = new Set<string>([key(from)]);
  const queue: Vec2[] = [from];
  while (queue.length > 0) {
    const p = queue.shift()!;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const n = { x: p.x + dx, y: p.y + dy };
      if (!isInside(map, n) || isImpassable(map, n) || seen.has(key(n))) continue;
      seen.add(key(n));
      queue.push(n);
    }
  }
  return seen;
}

// --- Туман війни ---

/**
 * Клітинки, видимі з pos глядачем сторони side (ключі "x,y"): клітинка видима, якщо лінія
 * огляду до неї чиста (`hasLineOfSight` — рельєф і закривачі сторони, п17.4); стіни й юніти
 * самі видимі, але ховають клітинки за собою. range — радіус Чебишова; квадрат дальності
 * обрізується межами мапи. ignore — як у `hasLineOfSight`; skip — клітинки, яких не рахувати (уже відомі викликачеві).
 */
// п26.4 (ADR-0216): клітинки, підсвічені ліхтарем (`map.lit`), видно й далі за range — до VISION_RANGE.
export function computeVisibleCells(
  state: GameState,
  pos: Vec2,
  side: Side,
  range = VISION_RANGE,
  ignore?: Vec2,
  skip?: ReadonlySet<string>
): Set<string> {
  const visible = new Set<string>();
  visible.add(key(pos));
  const r = state.map.lit ? Math.max(range, VISION_RANGE) : range;
  const clear = sightLines(state, side, ignore);
  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      const cell = { x: pos.x + dx, y: pos.y + dy };
      if (!isInside(state.map, cell)) continue;
      if (r !== range && !inViewRange(state, pos, range, cell)) continue;
      if (!skip?.has(key(cell)) && clear(pos, cell)) visible.add(key(cell));
    }
  }
  return visible;
}

/**
 * Туман сторони (п17.4): клітинки, які бачить хоч один її глядач (юніт чи «Жайвір»), і клітинки ворогів,
 * яких вона бачить (`seenEnemies`; рідко такого ворога інший видимий ворог ховає від усіх
 * своїх — він лишається видимим, бо закриває огляд, ADR-0151).
 */
export function sideVisibleCells(state: GameState, side: Side): Set<string> {
  return addVisibleCells(state, side, new Set<string>());
}

/** Додає до seen клітинки, видимі стороні зараз; лінію огляду до вже доданих не рахує. Повертає seen. */
export function addVisibleCells(state: GameState, side: Side, seen: Set<string>): Set<string> {
  // п26.4: огляд мапи й балкона; #1266: ті самі глядачі, що в `sightOf`
  for (const v of viewersOf(state, side)) for (const kk of computeVisibleCells(state, v.pos, side, v.range, undefined, seen)) seen.add(kk);
  for (const e of seenEnemies(state, side)) seen.add(key(e.pos));
  return seen;
}

/**
 * Ворожі юніти, видимі даною стороною (п17.4 — `seenEnemies`, порядок масиву юнітів).
 */
export function visibleEnemies(state: GameState, side: Side): Unit[] {
  return seenEnemies(state, side);
}

// --- Генератор тестових мап ---

/**
 * Детермінована сідом мапа зі розкиданими перешкодами.
 * Спавн-зони (2,2) і (17,2) завжди чисті. Без гарантії зв'язності —
 * для масових тестових боїв; сюжетні мапи пишемо вручну.
 */
export function makeTestMap(seed: number, width = 20, height = 20, density = 0.08): GameMap {
  const rng = mulberry32(seed);
  const blocked = new Set<string>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rng() < density) blocked.add(x + ',' + y);
    }
  }
  for (const [sx, sy] of [
    [2, 2],
    [17, 2],
  ] as const) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        blocked.delete(sx + dx + ',' + (sy + dy));
      }
    }
  }
  return { width, height, blocked };
}
