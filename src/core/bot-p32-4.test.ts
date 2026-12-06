// п32.4 (Т.338, ADR-0263): бот загону за правилом 7 — Вартового шукає лише за видимим (279 (г)), і шлях бота — з
// туманом, як у гравця (277 (д), ADR-0081): невидимий юніт шляху не закриває, рух зупиняється перед ним.
import { describe, expect, it } from 'vitest';
import {
  createGame,
  endTurn,
  hiddenFrom,
  makeUnit,
  type GameEvent,
  type GameMap,
  type GameState,
  type RNG,
  type Unit,
  type Vec2,
} from './combat';
import { makeEnemy } from './enemies';
import { sideVisibleCells } from './map';
import { bestPathToNeighbors, reachable } from './ai-utils';
import { botTurn } from './ai-bot';

const alwaysMiss: RNG = () => 0.99;
const openMap = (w = 20, h = 20, blocked: string[] = []): GameMap => ({ width: w, height: h, blocked: new Set(blocked) });
const op = (id: string, pos: Vec2, hp = 40): Unit => makeUnit({ id, side: 'player', pos, hp, maxHp: hp, firingAccuracy: 0.7 });
const at = (x: number, y: number): Vec2 => ({ x, y });
const moves = (s: GameState, id: string): Extract<GameEvent, { type: 'move' }>[] =>
  s.log.filter((e): e is Extract<GameEvent, { type: 'move' }> => e.type === 'move' && e.unitId === id);
const dist = (a: Vec2, b: Vec2): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

// Вартовий на другій стадії (вузлів немає) у кутку висадки; загін — далі за огляд.
function rage(): Unit {
  const w = makeEnemy('warden', 'warden', 0, at(2, 2));
  w.hp = 20;
  w.raged = true;
  return w;
}

describe('п32.4: правило 7 — бот шукає Вартового лише за видимим', () => {
  it('Вартового в тумані загін не бачив — не йде до нього, а шукає: з «Позицією» — не дозор, а до зони ворогів', () => {
    const w = rage();
    const s1 = op('s1', at(15, 15));
    const s = createGame({ map: openMap(), units: [s1, op('s2', at(16, 16)), w], rng: alwaysMiss, enemyZone: [at(18, 18)] });
    const before = dist(s1.pos, w.pos);
    botTurn(s, undefined, true);
    expect(moves(s, 's1').length).toBeGreaterThan(0);
    // перший хід — до зони ворогів (18, 18), а не до Вартового (2, 2); далі — наступна ланка маршруту
    expect(dist(moves(s, 's1')[0].to, w.pos)).toBeGreaterThan(before);
  });

  it('загін бачив Вартового — іде до клітинки, де бачив, і коли той уже поза оглядом', () => {
    const w = rage();
    const s1 = op('s1', at(2, 9));
    const s2 = op('s2', at(16, 16));
    const s = createGame({ map: openMap(), units: [s1, s2, w], rng: alwaysMiss });
    botTurn(s, undefined, true); // s1 бачить Вартового — бот запам'ятовує клітинку
    endTurn(s); // хід ворогів — без дій
    s1.pos = at(15, 15); // Вартового більше ніхто не бачить
    const before = dist(s2.pos, w.pos);
    const moved = moves(s, 's2').length;
    botTurn(s, undefined, true);
    expect(moves(s, 's2').length).toBeGreaterThan(moved);
    expect(dist(s2.pos, w.pos)).toBeLessThan(before);
  });

  it('клітинку, де бачили Вартового, видно, а його там немає — бот забуває її', () => {
    const w = rage();
    const s1 = op('s1', at(2, 9));
    const s2 = op('s2', at(16, 16));
    const s = createGame({ map: openMap(), units: [s1, s2, w], rng: alwaysMiss });
    botTurn(s, undefined, true);
    endTurn(s);
    w.pos = at(19, 0); // пішов за огляд загону
    s2.pos = at(10, 10);
    s1.pos = at(3, 3); // клітинку (2, 2) видно, Вартового на ній немає
    const before = dist(s2.pos, at(2, 2));
    botTurn(s, undefined, true);
    expect(dist(s2.pos, at(2, 2))).toBeGreaterThanOrEqual(before); // не до забутої клітинки, а маршрутом пошуку
  });
});

describe('п32.4: 277 (д) — шлях бота з туманом', () => {
  // Коридор y = 1 на мапі 20 × 3: обходу немає.
  const corridor = (): GameMap => {
    const blocked: string[] = [];
    for (let x = 0; x < 20; x++) blocked.push(x + ',0', x + ',2');
    return openMap(20, 3, blocked);
  };

  it('невидимий привид у коридорі: шлях з туманом іде крізь нього, без туману — шляху немає', () => {
    const p = op('s1', at(0, 1));
    const ghost = makeEnemy('shadow', 'g1', 0, at(8, 1));
    const s = createGame({ map: corridor(), units: [p, ghost], rng: alwaysMiss });
    expect(hiddenFrom(s, ghost, 'player')).toBe(true);
    const seen = sideVisibleCells(s, 'player');
    expect(bestPathToNeighbors(s, p, [at(15, 1)], 20)).toBeNull();
    expect(bestPathToNeighbors(s, p, [at(15, 1)], 20, seen)?.some((c) => c.x === 8)).toBe(true);
    expect(reachable(s, p.pos, 10).some((r) => r.pos.x === 9)).toBe(false);
    expect(reachable(s, p.pos, 10, undefined, seen).some((r) => r.pos.x === 9)).toBe(true);
  });

  it('бот іде коридором і зупиняється перед невидимим привидом — той розкритий, помилки ходу немає', () => {
    const p = op('s1', at(4, 1));
    const ghost = makeEnemy('shadow', 'g1', 0, at(8, 1));
    const s = createGame({ map: corridor(), units: [p, ghost], rng: alwaysMiss, enemyZone: [at(15, 1)] });
    expect(() => botTurn(s)).not.toThrow();
    expect(moves(s, 's1').length).toBeGreaterThan(0);
    expect(p.pos.x).toBeLessThan(8);
    expect(hiddenFrom(s, ghost, 'player')).toBe(false);
  });
});
