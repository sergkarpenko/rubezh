// src/core/combat.test.ts
// Юніт-тести бойового ядра (ітерації 0–2). Запуск: npx vitest
// Логіка всіх сценаріїв попередньо перевірена в пісочниці.
// 2026-10-13: узгоджено з ядром після першого запуску CI (3 тести дозору/атаки).

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ALIEN_CUTTER,
  calculateHitChance,
  createGame,
  endTurn,
  evacuate,
  EVAC_AP_COST,
  GRENADE_AP_COST,
  grenadeZone,
  hasLineOfSight,
  lineCells,
  HEAL_AP_COST,
  makeUnit,
  moveUnit,
  mulberry32,
  resolveAttack,
  setOverwatch,
  throwGrenade,
  unitAt,
  useMedkit,
  type GameEvent,
  type GameMap,
  type GameState,
  type RNG,
  type StatefulRng,
  type UnitItems,
} from './combat';

const alwaysHit: RNG = () => 0;
const alwaysMiss: RNG = () => 0.9999;
// послідовний RNG для точкових перевірок порогів шансів
const seqRng = (vals: number[]): RNG => {
  let i = 0;
  return () => vals[i++ % vals.length];
};

const map = (blocked: string[] = []): GameMap => ({
  width: 20,
  height: 20,
  blocked: new Set(blocked),
});

// Ціль із 3 HP: мінімальне пошкодження гвинтівки (3) убиває точно.
function setupGame(rng: RNG = alwaysHit, blocked: string[] = []): GameState {
  return createGame({
    map: map(blocked),
    rng,
    units: [
      makeUnit({ id: 's1', side: 'player', name: 'Капітан', pos: { x: 2, y: 2 } }),
      makeUnit({ id: 'a1', side: 'alien', name: 'Скаут', pos: { x: 8, y: 2 }, hp: 3, maxHp: 3 }),
    ],
  });
}

describe('формула влучності', () => {
  it('точність 0.6: snap 48%, aimed 69%, auto 30%', () => {
    const s = setupGame().units[0];
    expect(calculateHitChance(s, 'snap')).toBeCloseTo(0.48);
    expect(calculateHitChance(s, 'aimed')).toBeCloseTo(0.69);
    expect(calculateHitChance(s, 'auto')).toBeCloseTo(0.3);
  });

  it('межі: кап 0.95 і підлога 0.02', () => {
    const sniper = makeUnit({ id: 'sn', side: 'player', pos: { x: 0, y: 0 }, firingAccuracy: 1.0 });
    expect(calculateHitChance(sniper, 'aimed')).toBe(0.95);
    const rookie = makeUnit({ id: 'rk', side: 'player', pos: { x: 0, y: 0 }, firingAccuracy: 0.01 });
    expect(calculateHitChance(rookie, 'auto')).toBe(0.02);
  });
});

describe('лінія вогню', () => {
  it('відкрита місцевість — видно', () => {
    expect(hasLineOfSight(setupGame(), { x: 2, y: 2 }, { x: 8, y: 2 }, 'player')).toBe(true);
  });

  it('стіна між — не видно', () => {
    const g = setupGame(alwaysHit, ['5,2']);
    expect(hasLineOfSight(g, { x: 2, y: 2 }, { x: 8, y: 2 }, 'player')).toBe(false);
    expect(hasLineOfSight(g, { x: 2, y: 2 }, { x: 3, y: 2 }, 'player')).toBe(true);
  });
});

describe('лінія вогню симетрична (Т.18, ADR-0087)', () => {
  // Растеризація (2,0)→(0,1) йде через (1,0), а (0,1)→(2,0) — через (1,1).
  const A = { x: 2, y: 0 };
  const B = { x: 0, y: 1 };

  it('стіна лише на лінії A→B — видно в обидва боки', () => {
    const g = setupGame(alwaysHit, ['1,0']);
    expect(hasLineOfSight(g, A, B, 'player')).toBe(true);
    expect(hasLineOfSight(g, B, A, 'player')).toBe(true);
  });

  it('стіна лише на лінії B→A — видно в обидва боки', () => {
    const g = setupGame(alwaysHit, ['1,1']);
    expect(hasLineOfSight(g, A, B, 'player')).toBe(true);
    expect(hasLineOfSight(g, B, A, 'player')).toBe(true);
  });

  it('кінці лінії не перевіряються: між двома стінами видно в обидва боки', () => {
    const g = setupGame(alwaysHit, ['2,0', '0,1']);
    expect(hasLineOfSight(g, A, B, 'player')).toBe(true);
    expect(hasLineOfSight(g, B, A, 'player')).toBe(true);
  });

  it('стіни на обох лініях — не видно в жоден бік', () => {
    const g = setupGame(alwaysHit, ['1,0', '1,1']);
    expect(hasLineOfSight(g, A, B, 'player')).toBe(false);
    expect(hasLineOfSight(g, B, A, 'player')).toBe(false);
  });
});

describe('лінія вогню по вертикалі (Т.11)', () => {
  it('стіна між стрільцем і ціллю в одній колонці — не видно', () => {
    const g = setupGame(alwaysHit, ['2,5']);
    expect(hasLineOfSight(g, { x: 2, y: 2 }, { x: 2, y: 8 }, 'player')).toBe(false);
    expect(hasLineOfSight(g, { x: 2, y: 2 }, { x: 2, y: 4 }, 'player')).toBe(true);
  });
});

describe('атака', () => {
  it('aimed при завжди-влучному RNG: ціль гине, AP і kills враховані', () => {
    const g = setupGame();
    const r = resolveAttack(g, 's1', 'a1', 'aimed');
    expect(r.targetDown).toBe(true);
    expect(r.shots).toHaveLength(1);
    expect(r.shots[0].hit).toBe(true);
    expect(r.shots[0].damage).toBeGreaterThanOrEqual(3);
    expect(r.shots[0].damage).toBeLessThanOrEqual(6);
    expect(g.units[0].ap).toBe(5); // 10 − 5
    expect(g.units[0].kills).toBe(1);
    expect(g.units[1].alive).toBe(false);
    expect(g.units[1].hp).toBe(0);
    expect(g.log).toContainEqual(expect.objectContaining({ type: 'death', unitId: 'a1' }));
  });

  it('авто-серія зупиняється, коли ціль гине', () => {
    const g = setupGame();
    const r = resolveAttack(g, 's1', 'a1', 'auto');
    expect(r.shots).toHaveLength(1); // перше ж влучання вбило
    expect(g.units[0].ap).toBe(6); // 10 − 4
  });

  it('промах: 0 пошкоджень', () => {
    const g = setupGame(alwaysMiss);
    const r = resolveAttack(g, 's1', 'a1', 'snap');
    expect(r.shots[0].hit).toBe(false);
    expect(r.shots[0].damage).toBe(0);
    expect(g.units[1].hp).toBe(3);
  });

  it('заборонені випадки: по своїх, поза дальністю, без LOS, без AP', () => {
    const g = setupGame();
    expect(() => resolveAttack(g, 's1', 's1', 'snap')).toThrow('по своїх');
    g.units[1].pos = { x: 18, y: 18 };
    expect(() => resolveAttack(g, 's1', 'a1', 'aimed')).toThrow('дальністю');

    const walled = setupGame(alwaysHit, ['5,2']);
    expect(() => resolveAttack(walled, 's1', 'a1', 'aimed')).toThrow('лінії вогню');

    // без стіни: ядро перевіряє LOS раніше за AP, тож для винятку про AP
    // лінія вогню має бути чистою
    const tired = setupGame(alwaysHit);
    tired.units[0].ap = 2;
    expect(() => resolveAttack(tired, 's1', 'a1', 'snap')).toThrow('очок дій');
  });
});

describe('атака: хто і по кому може стріляти (Т.11)', () => {
  it('не свій хід або мертвий стрілець — помилка, пострілу немає', () => {
    const g = setupGame();
    endTurn(g); // хід демонів; у s1 лишилось 10 AP
    expect(() => resolveAttack(g, 's1', 'a1', 'snap')).toThrow('Зараз хід не сторони player');
    endTurn(g);
    g.units[0].alive = false;
    expect(() => resolveAttack(g, 's1', 'a1', 'snap')).toThrow('Юніт s1 мертвий');
    expect(g.log.some((e) => e.type === 'shot')).toBe(false);
    expect(g.units[0].ap).toBe(10);
  });

  it('«Фазовий різак» демонів: черга — 3 постріли за 4 AP, snap — 1 за 3, aimed — 1 за 5', () => {
    const g = setupGame(alwaysMiss);
    g.units[1].weapon = ALIEN_CUTTER;
    endTurn(g); // хід демонів: у a1 10 AP
    expect(resolveAttack(g, 'a1', 's1', 'auto').shots).toHaveLength(3);
    expect(resolveAttack(g, 'a1', 's1', 'snap').shots).toHaveLength(1);
    expect(g.units[1].ap).toBe(3);
    g.units[1].ap = 5;
    expect(resolveAttack(g, 'a1', 's1', 'aimed').shots).toHaveLength(1);
    expect(g.units[1].ap).toBe(0);
  });

  it('кидок, що дорівнює шансу влучання, — промах; ціль стоїть', () => {
    const chance = calculateHitChance(setupGame().units[0], 'snap');
    const g = setupGame(seqRng([chance]));
    expect(resolveAttack(g, 's1', 'a1', 'snap')).toEqual({ shots: [{ hit: false, damage: 0 }], targetDown: false });
  });

  it('мертва ціль — помилка, AP не витрачено', () => {
    const g = setupGame();
    g.units[1].alive = false;
    expect(() => resolveAttack(g, 's1', 'a1', 'snap')).toThrow('Ціль уже мертва');
    expect(g.units[0].ap).toBe(10);
    expect(g.log.some((e) => e.type === 'shot')).toBe(false);
  });
});

describe('рух', () => {
  it('дві клітинки = 2 AP, позиція оновлена, події в лозі', () => {
    const g = setupGame();
    moveUnit(g, 's1', [
      { x: 3, y: 2 },
      { x: 4, y: 2 },
    ]);
    expect(g.units[0].pos).toEqual({ x: 4, y: 2 });
    expect(g.units[0].ap).toBe(8);
    expect(g.log.filter((e) => e.type === 'move')).toHaveLength(2);
  });

  it('заборонені випадки: діагональ, розрив, перешкода, зайнята клітинка, без AP, не свій хід', () => {
    const g = setupGame();
    expect(() => moveUnit(g, 's1', [{ x: 5, y: 3 }])).toThrow(); // діагональ
    expect(() => moveUnit(g, 's1', [{ x: 6, y: 4 }])).toThrow(); // не суміжний
    expect(() =>
      moveUnit(g, 's1', [
        { x: 5, y: 2 },
        { x: 6, y: 2 },
        { x: 7, y: 2 },
        { x: 8, y: 2 },
      ])
    ).toThrow(); // зайнята

    const walled = setupGame(alwaysHit, ['3,2']);
    expect(() => moveUnit(walled, 's1', [{ x: 3, y: 2 }])).toThrow(); // перешкода

    const empty = setupGame();
    empty.units[0].ap = 0;
    expect(() => moveUnit(empty, 's1', [{ x: 2, y: 3 }])).toThrow(); // без AP

    const g2 = setupGame();
    expect(() => moveUnit(g2, 'a1', [{ x: 8, y: 3 }])).toThrow(); // не свій хід
  });
});

describe('рух: зайнята клітинка, край мапи, подія (Т.11)', () => {
  it('крок у зайняту сусідню клітинку — «Клітинка зайнята», юніт стоїть', () => {
    const g = setupGame();
    g.units[1].pos = { x: 3, y: 2 };
    expect(() => moveUnit(g, 's1', [{ x: 3, y: 2 }])).toThrow('Клітинка зайнята');
    expect(g.units[0].pos).toEqual({ x: 2, y: 2 });
    expect(g.units[0].ap).toBe(10);
  });

  it('край мапи 20×20: крок на x = 20 або y = 20 — «Крок за межі мапи»', () => {
    const g = setupGame();
    g.units[0].pos = { x: 19, y: 19 };
    expect(() => moveUnit(g, 's1', [{ x: 20, y: 19 }])).toThrow('Крок за межі мапи');
    expect(() => moveUnit(g, 's1', [{ x: 19, y: 20 }])).toThrow('Крок за межі мапи');
    expect(g.units[0].pos).toEqual({ x: 19, y: 19 });
  });

  it('подія move несе клітинки «звідки» і «куди»', () => {
    const g = setupGame();
    moveUnit(g, 's1', [
      { x: 3, y: 2 },
      { x: 3, y: 3 },
    ]);
    expect(g.log).toEqual([
      { type: 'move', unitId: 's1', from: { x: 2, y: 2 }, to: { x: 3, y: 2 } },
      { type: 'move', unitId: 's1', from: { x: 3, y: 2 }, to: { x: 3, y: 3 } },
    ]);
  });
});

describe('рух у туман (ADR-0081)', () => {
  // s1 стоїть у (2,2), a1 — у (8,2): прямий шлях упирається в демона
  const intoAlien = [3, 4, 5, 6, 7, 8].map((x) => ({ x, y: 2 }));

  it('stopAtUnit: зайнята клітинка на шляху — рух закінчується перед нею, AP за пройдене', () => {
    const g = setupGame();
    const apBefore = g.units[0].ap;
    const blocker = moveUnit(g, 's1', intoAlien, true);
    expect(blocker?.id).toBe('a1');
    expect(g.units[0].pos).toEqual({ x: 7, y: 2 });
    expect(g.units[0].ap).toBe(apBefore - 5);
    expect(g.log.filter((e) => e.type === 'move')).toHaveLength(5);
  });

  it('stopAtUnit: вільний шлях — як звичайний рух, повертає undefined; інші заборони лишаються помилками', () => {
    const g = setupGame();
    expect(moveUnit(g, 's1', intoAlien.slice(0, 2), true)).toBeUndefined();
    expect(g.units[0].pos).toEqual({ x: 4, y: 2 });
    const walled = setupGame(alwaysHit, ['3,2']);
    expect(() => moveUnit(walled, 's1', [{ x: 3, y: 2 }], true)).toThrow(); // перешкода
  });
});

describe('ходи', () => {
  it('передача ходу відновлює AP сторони; turn рахує кола гравця', () => {
    const g = setupGame();
    g.units[0].ap = 1;
    endTurn(g);
    expect(g.activeSide).toBe('alien');
    expect(g.turn).toBe(1);
    expect(g.units[1].ap).toBe(10);
    endTurn(g);
    expect(g.activeSide).toBe('player');
    expect(g.turn).toBe(2);
    expect(g.units[0].ap).toBe(10);
  });
});

describe('ходи: старт бою і подія turn (Т.11)', () => {
  const pair = () => [
    makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 }, ap: 3 }),
    makeUnit({ id: 'a1', side: 'alien', pos: { x: 8, y: 2 }, ap: 3 }),
  ];

  it('на старті повні AP отримує лише сторона, що ходить першою', () => {
    expect(createGame({ map: map(), units: pair() }).units.map((u) => u.ap)).toEqual([10, 3]);
    expect(createGame({ map: map(), units: pair(), startingSide: 'alien' }).units.map((u) => u.ap)).toEqual([3, 10]);
  });

  it('подія turn: номер кола і сторона, що отримала хід', () => {
    const g = setupGame();
    endTurn(g);
    endTurn(g);
    expect(g.log).toEqual([
      { type: 'turn', turn: 1, side: 'alien' },
      { type: 'turn', turn: 2, side: 'player' },
    ]);
  });
});

describe('дозор (overwatch)', () => {
  it('резервація: 3 AP, прапор і подія в лозі', () => {
    const g = setupGame();
    setOverwatch(g, 's1');
    expect(g.units[0].ap).toBe(7);
    expect(g.units[0].overwatch).toBe(true);
    expect(g.log).toContainEqual({ type: 'overwatch', unitId: 's1', armed: true });
    // озброєний дозор ігнорується повторним викликом — скидаємо прапор,
    // щоб перевірити саме брак AP
    g.units[0].overwatch = false;
    g.units[0].ap = 2;
    expect(() => setOverwatch(g, 's1')).toThrow('очок дій');
  });

  it('реакційний вогонь: один постріл за рух ворога, дозор розряджається', () => {
    const g = setupGame();
    // ціль 10 HP: мінімальна шкода гвинтівки (3) при alwaysHit не вбиває —
    // перевіряємо саме «поранений, але живий»
    g.units[1].hp = 10;
    g.units[1].maxHp = 10;
    setOverwatch(g, 's1');
    endTurn(g);
    expect(g.units[0].overwatch).toBe(true); // тримається під час ходу ворога
    moveUnit(g, 'a1', [
      { x: 7, y: 2 },
      { x: 6, y: 2 },
    ]);
    const shots = g.log.filter((e) => e.type === 'shot' && e.shooterId === 's1');
    expect(shots).toHaveLength(1);
    expect(g.units[0].overwatch).toBe(false);
    expect(g.units[1].alive).toBe(true);
    expect(g.units[1].hp).toBeLessThanOrEqual(7); // поранений, але живий
  });

  it('смерть у русі: дозор вбиває на першому кроці, рух перервано', () => {
    const g = setupGame(); // a1 має 3 HP
    setOverwatch(g, 's1');
    endTurn(g);
    moveUnit(g, 'a1', [
      { x: 7, y: 2 },
      { x: 6, y: 2 },
    ]);
    expect(g.units[1].alive).toBe(false);
    expect(g.units[1].pos).toEqual({ x: 7, y: 2 });
    expect(g.log.filter((e) => e.type === 'move' && e.unitId === 'a1')).toHaveLength(1);
  });

  it('без лінії вогню дозор не спрацьовує і залишається озброєним', () => {
    // стіна 4,1 закриває й зворотну лінію (6,1)→(2,2): лінія вогню симетрична (ADR-0087)
    const g = setupGame(alwaysHit, ['4,1', '4,2', '4,3', '4,4']);
    g.units[1].pos = { x: 6, y: 2 };
    setOverwatch(g, 's1');
    endTurn(g);
    moveUnit(g, 'a1', [{ x: 6, y: 1 }]);
    expect(g.log.some((e) => e.type === 'shot')).toBe(false);
    expect(g.units[0].overwatch).toBe(true);
  });

  it('на початку свого ходу дозор скидається, AP відновлюються', () => {
    const g = setupGame();
    setOverwatch(g, 's1');
    endTurn(g);
    endTurn(g);
    expect(g.units[0].overwatch).toBe(false);
    expect(g.units[0].ap).toBe(10);
  });

  it('штраф точності реакційного пострілу: 0.6×0.8×0.7 = 0.336', () => {
    const hit = setupGame(seqRng([0.33, 0.5]));
    setOverwatch(hit, 's1');
    endTurn(hit);
    moveUnit(hit, 'a1', [{ x: 7, y: 2 }]);
    const s = hit.log.find((e) => e.type === 'shot' && e.shooterId === 's1') as Extract<GameEvent, { type: 'shot' }>;
    expect(s.hit).toBe(true);
    expect(s.damage).toBe(5); // 3 + floor(0.5×4)

    const miss = setupGame(seqRng([0.34]));
    setOverwatch(miss, 's1');
    endTurn(miss);
    moveUnit(miss, 'a1', [{ x: 7, y: 2 }]);
    const s2 = miss.log.find((e) => e.type === 'shot' && e.shooterId === 's1') as Extract<GameEvent, { type: 'shot' }>;
    expect(s2.hit).toBe(false);
    expect(s2.damage).toBe(0);
  });

  it('симетрія: прибульці теж можуть ставати в дозор і стріляти по гравцю', () => {
    const g = setupGame();
    endTurn(g);
    setOverwatch(g, 'a1');
    endTurn(g);
    moveUnit(g, 's1', [{ x: 3, y: 2 }]);
    expect(g.log.some((e) => e.type === 'shot' && e.shooterId === 'a1')).toBe(true);
    expect(g.units[0].alive).toBe(true);
    expect(g.units[0].hp).toBeLessThanOrEqual(7);
  });
});

describe('дозор: хід, дальність, свої, кілька дозорів (Т.11)', () => {
  const shotsBy = (g: GameState, id: string) => g.log.filter((e) => e.type === 'shot' && e.shooterId === id);

  it('не свій хід або мертвий юніт — помилка, дозор не озброєно', () => {
    const g = setupGame();
    endTurn(g); // хід демонів; у s1 лишилось 10 AP
    expect(() => setOverwatch(g, 's1')).toThrow('Зараз хід не сторони player');
    endTurn(g);
    g.units[0].alive = false;
    expect(() => setOverwatch(g, 's1')).toThrow('Юніт s1 мертвий');
    expect(g.units[0].overwatch).toBe(false);
    expect(g.units[0].ap).toBe(10);
  });

  it('повторний дозор того ж ходу нічого не коштує і не пише подію', () => {
    const g = setupGame();
    setOverwatch(g, 's1');
    setOverwatch(g, 's1');
    expect(g.units[0].ap).toBe(7);
    expect(g.log.filter((e) => e.type === 'overwatch')).toHaveLength(1);
  });

  it('дальність зброї: на 13 клітинках дозор мовчить і лишається озброєним, на 12 — стріляє', () => {
    const g = setupGame(); // s1 у (2,2), гвинтівка б'є на 12
    g.units[1].hp = 10;
    g.units[1].maxHp = 10;
    g.units[1].pos = { x: 16, y: 2 };
    setOverwatch(g, 's1');
    endTurn(g);
    moveUnit(g, 'a1', [{ x: 15, y: 2 }]); // відстань 13: лінія вогню чиста, але далеко
    expect(shotsBy(g, 's1')).toHaveLength(0);
    expect(g.units[0].overwatch).toBe(true);
    moveUnit(g, 'a1', [{ x: 14, y: 2 }]); // відстань 12: межа дальності — постріл
    expect(shotsBy(g, 's1')).toHaveLength(1);
    expect(g.units[0].overwatch).toBe(false);
  });

  it('дозор не стріляє по своїх: рух союзника його не розряджає', () => {
    const g = itemsGame(); // s1 (2,2) і s2 (3,2) — одна сторона
    setOverwatch(g, 's2');
    moveUnit(g, 's1', [{ x: 2, y: 3 }]);
    expect(g.log.some((e) => e.type === 'shot')).toBe(false);
    expect(g.units[1].overwatch).toBe(true);
    expect(g.units[0].hp).toBe(10);
  });

  it('два дозори, рухомий гине від першого: другий не стріляє і лишається озброєним', () => {
    const g = itemsGame(); // alwaysHit: пошкодження 3
    g.units[2].hp = 3; // a1 гине від одного влучання
    setOverwatch(g, 's1');
    setOverwatch(g, 's2');
    endTurn(g);
    moveUnit(g, 'a1', [{ x: 7, y: 2 }]);
    expect(g.units[2].alive).toBe(false);
    expect(shotsBy(g, 's1')).toHaveLength(1);
    expect(shotsBy(g, 's2')).toHaveLength(0);
    expect(g.units[1].overwatch).toBe(true);
    expect(g.log.filter((e) => e.type === 'death')).toEqual([{ type: 'death', unitId: 'a1', killerId: 's1' }]);
    expect(g.units.map((u) => u.kills)).toEqual([1, 0, 0, 0]);
  });

  it('два дозори, рухомий вижив після першого: стріляють обидва, у порядку масиву юнітів', () => {
    const g = itemsGame(); // a1 має 10 HP: два влучання по 3
    setOverwatch(g, 's1');
    setOverwatch(g, 's2');
    endTurn(g);
    moveUnit(g, 'a1', [{ x: 7, y: 2 }]);
    expect(g.log.filter((e) => e.type === 'shot')).toEqual([
      { type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 3 },
      { type: 'shot', shooterId: 's2', targetId: 'a1', mode: 'snap', hit: true, damage: 3 },
    ]);
    expect(g.units[2].hp).toBe(4);
    expect(g.units[0].overwatch).toBe(false);
    expect(g.units[1].overwatch).toBe(false);
  });
});

describe('детермінізм', () => {
  it('один сід RNG — повністю однаковий лог і стан', () => {
    const play = (seed: number) => {
      const g = createGame({
        map: map(['5,4']),
        rng: mulberry32(seed),
        units: [
          makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } }),
          makeUnit({ id: 'a1', side: 'alien', pos: { x: 8, y: 2 }, hp: 20, maxHp: 20 }),
        ],
      });
      moveUnit(g, 's1', [
        { x: 2, y: 3 },
        { x: 3, y: 3 },
      ]);
      resolveAttack(g, 's1', 'a1', 'auto');
      resolveAttack(g, 's1', 'a1', 'snap');
      endTurn(g);
      resolveAttack(g, 'a1', 's1', 'aimed');
      return JSON.stringify(g.log) + '|' + g.units.map((u) => u.hp + ':' + u.ap + ':' + u.alive).join(',');
    };
    expect(play(7)).toBe(play(7));
  });
});

// --- П11.4 (ADR-0058): дії з витратниками ---

// Гра з трьома юнітами гравця й двома прибульцями; витратники — через items.
function itemsGame(items?: Record<string, UnitItems>, blocked: string[] = [], rng: RNG = alwaysHit): GameState {
  return createGame({
    map: map(blocked),
    rng,
    items,
    units: [
      makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } }),
      makeUnit({ id: 's2', side: 'player', pos: { x: 3, y: 3 }, hp: 4, maxHp: 10 }),
      makeUnit({ id: 'a1', side: 'alien', pos: { x: 8, y: 2 }, hp: 10, maxHp: 10 }),
      makeUnit({ id: 'a2', side: 'alien', pos: { x: 8, y: 3 }, hp: 10, maxHp: 10 }),
    ],
  });
}

describe('П11.4: лікування (гель)', () => {
  it('союзнику поруч: +3 HP, −4 AP, гель списаний, подія в логу', () => {
    const g = itemsGame({ s1: { medkit: true, grenade: false } });
    const r = useMedkit(g, 's1', 's2');
    expect(r.healed).toBe(3);
    expect(g.units[1].hp).toBe(7);
    expect(g.units[0].ap).toBe(6);
    expect(g.items?.s1.medkit).toBe(false);
    expect(g.log).toContainEqual({ type: 'heal', unitId: 's1', targetId: 's2', healed: 3 });
  });

  it('соба з капом: +3 не вище maxHp', () => {
    const g = itemsGame({ s2: { medkit: true, grenade: false } });
    g.units[1].hp = 9;
    const r = useMedkit(g, 's2', 's2');
    expect(r.healed).toBe(1); // 9 + 3 → кап 10
    expect(g.units[1].hp).toBe(10);
  });

  it('діагональний сусід (Чебишев ≤1) — валідна ціль', () => {
    const g = itemsGame({ s1: { medkit: true, grenade: false } }); // п17.4: s2 у фікстурі — (3,3), діагональ від s1 (2,2)
    useMedkit(g, 's1', 's2');
    expect(g.units[1].hp).toBe(7);
  });

  it('сусід по горизонталі — валідна ціль', () => {
    const g = itemsGame({ s1: { medkit: true, grenade: false } });
    g.units[1].pos = { x: 3, y: 2 };
    useMedkit(g, 's1', 's2');
    expect(g.units[1].hp).toBe(7);
  });

  it('гель один на місію: повторний виклик — throw', () => {
    const g = itemsGame({ s1: { medkit: true, grenade: false } });
    useMedkit(g, 's1', 's2');
    expect(() => useMedkit(g, 's1', 's1')).toThrow('Гелю немає');
  });

  it('помилки правил: без гелю, AP, ворог, відстань 2, здорова ціль, мертва ціль, не свій хід', () => {
    const g = itemsGame({ s1: { medkit: true, grenade: false } });
    expect(() => useMedkit(g, 's2', 's2')).toThrow('Гелю немає'); // запису items немає = предметів немає
    g.units[0].ap = 3;
    expect(() => useMedkit(g, 's1', 's2')).toThrow('Недостатньо очок дій');
    g.units[0].ap = 10;
    expect(() => useMedkit(g, 's1', 'a1')).toThrow('Лікування можливе лише по своїх');
    g.units[1].pos = { x: 5, y: 2 };
    expect(() => useMedkit(g, 's1', 's2')).toThrow('поза межами лікування');
    g.units[1].pos = { x: 2, y: 2 }; // той самий квадрат — відстань 0
    g.units[1].hp = 10;
    expect(() => useMedkit(g, 's1', 's2')).toThrow('Ціль не поранена');
    g.units[1].alive = false;
    expect(() => useMedkit(g, 's1', 's2')).toThrow('Ціль уже мертва');
    endTurn(g);
    expect(() => useMedkit(g, 's1', 's1')).toThrow('Зараз хід не сторони player');
  });

  it('бій без витратників (items не задано): «Гелю немає», а не аварія (Т.11)', () => {
    expect(() => useMedkit(setupGame(), 's1', 's1')).toThrow('Гелю немає');
  });

  it('рівно 4 AP — лікування дозволене, лишається 0 (Т.11)', () => {
    const g = itemsGame({ s1: { medkit: true, grenade: false } });
    g.units[0].ap = HEAL_AP_COST;
    expect(useMedkit(g, 's1', 's2').healed).toBe(3);
    expect(g.units[0].ap).toBe(0);
  });

  it('без RNG: лікування не споживає бойовий генератор (детермінізм)', () => {
    const g = itemsGame({ s1: { medkit: true, grenade: false } }, [], mulberry32(5));
    const s0 = (g.rng as StatefulRng).state;
    useMedkit(g, 's1', 's2');
    expect((g.rng as StatefulRng).state).toBe(s0);
  });
});

describe('П11.4: кидок гранати', () => {
  it('епіцентр + хрест: усіх у зоні уражено однаковим пошкодженням, подія в логу', () => {
    const g = itemsGame({ s1: { medkit: false, grenade: true } });
    const r = throwGrenade(g, 's1', { x: 8, y: 2 }); // епіцентр a1, сусід a2
    expect(r.damage).toBeGreaterThanOrEqual(3);
    expect(r.damage).toBeLessThanOrEqual(5);
    expect(r.affected).toEqual(['a1', 'a2']);
    expect(g.units[2].hp).toBe(10 - r.damage);
    expect(g.units[3].hp).toBe(10 - r.damage);
    expect(g.units[0].ap).toBe(6);
    expect(g.items?.s1.grenade).toBe(false);
    const ev = g.log.find((e) => e.type === 'grenade');
    expect(ev).toEqual({
      type: 'grenade',
      unitId: 's1',
      center: { x: 8, y: 2 },
      hits: [
        { unitId: 'a1', damage: r.damage },
        { unitId: 'a2', damage: r.damage },
      ],
    });
  });

  it('friendly fire: союзник у зоні уражений, за нього kills не ростуть; за ворогів — ростуть', () => {
    const g = itemsGame({ s1: { medkit: false, grenade: true } }, [], seqRng([0.999]));
    g.units[1].pos = { x: 8, y: 2 }; // s2 накладено на епіцентр
    g.units[1].hp = 5; // 5 − 5 = 0: гине від дружнього вибуху
    g.units[2].hp = 4; // 4 − 5 = 0: гине ворог
    const r = throwGrenade(g, 's1', { x: 8, y: 2 });
    expect(r.damage).toBe(5);
    expect(g.units[1].alive).toBe(false);
    expect(g.units[2].alive).toBe(false);
    expect(g.units[0].kills).toBe(1); // лише ворог
    expect(g.log).toContainEqual({ type: 'death', unitId: 's2', killerId: 's1' });
    expect(g.log).toContainEqual({ type: 'death', unitId: 'a1', killerId: 's1' });
  });

  it('порожня зона: кидок валідний, пошкодження немає нікому', () => {
    const g = itemsGame({ s1: { medkit: false, grenade: true } });
    const r = throwGrenade(g, 's1', { x: 5, y: 6 }); // сідло — нікого в зоні
    expect(r.affected).toEqual([]);
    expect(g.log.find((e) => e.type === 'grenade')).toEqual({
      type: 'grenade',
      unitId: 's1',
      center: { x: 5, y: 6 },
      hits: [],
    });
  });

  it('один кидок RNG на вибух незалежно від кількості уражених', () => {
    const g = itemsGame({ s1: { medkit: false, grenade: true } }, [], mulberry32(9));
    throwGrenade(g, 's1', { x: 8, y: 2 }); // дві цілі в зоні
    const one = mulberry32(9);
    one(); // рівно один кидок
    expect((g.rng as StatefulRng).state).toBe(one.state);
  });

  it('детермінізм: той самий сід → той самий лог і стани (критерій 3)', () => {
    const play = (seed: number) => {
      const g = itemsGame({ s1: { medkit: true, grenade: true } }, ['6,5'], mulberry32(seed));
      useMedkit(g, 's1', 's2'); // 4 AP
      throwGrenade(g, 's1', { x: 8, y: 2 }); // ще 4 AP — серія різних дій з предметами
      endTurn(g);
      return JSON.stringify(g.log) + '|' + g.units.map((u) => u.hp + ':' + u.ap + ':' + u.alive + ':' + u.kills).join(',');
    };
    expect(play(11)).toBe(play(11));
  });

  it('помилки правил: без гранати, AP, межі мапи, дальність 7, стіна на лінії кидка', () => {
    const g = itemsGame({ s1: { medkit: false, grenade: true } });
    expect(() => throwGrenade(g, 's2', { x: 8, y: 2 })).toThrow('Гранати немає');
    g.units[0].ap = 3;
    expect(() => throwGrenade(g, 's1', { x: 8, y: 2 })).toThrow('Недостатньо очок дій');
    g.units[0].ap = 10;
    expect(() => throwGrenade(g, 's1', { x: -1, y: 2 })).toThrow('за межами мапи');
    expect(() => throwGrenade(g, 's1', { x: 9, y: 2 })).toThrow('поза дальністю кидка');
    const w = itemsGame({ s1: { medkit: false, grenade: true } }, ['6,2']);
    expect(() => throwGrenade(w, 's1', { x: 8, y: 2 })).toThrow('Немає лінії кидка');
  });

  it('зона вибуху — епіцентр і чотири сусіди по сторонах, без діагоналей (Т.11)', () => {
    const cells = grenadeZone({ x: 5, y: 7 }).map((c) => c.x + ',' + c.y);
    expect(cells.sort()).toEqual(['4,7', '5,6', '5,7', '5,8', '6,7']);
  });

  it('kills кидача: 0 за вбитого союзника, +1 за кожного вбитого ворога (Т.11)', () => {
    const ally = itemsGame({ s1: { medkit: false, grenade: true } }); // alwaysHit: пошкодження 3
    ally.units[1].pos = { x: 6, y: 2 };
    ally.units[1].hp = 3;
    throwGrenade(ally, 's1', { x: 6, y: 2 });
    expect(ally.units[1].alive).toBe(false);
    expect(ally.units[0].kills).toBe(0);

    const foes = itemsGame({ s1: { medkit: false, grenade: true } });
    foes.units[2].hp = 3;
    foes.units[3].hp = 3;
    throwGrenade(foes, 's1', { x: 8, y: 2 });
    expect(foes.units[0].kills).toBe(2);
  });

  it('рівно 4 AP — кидок дозволений, лишається 0 (Т.11)', () => {
    const g = itemsGame({ s1: { medkit: false, grenade: true } });
    g.units[0].ap = GRENADE_AP_COST;
    expect(throwGrenade(g, 's1', { x: 8, y: 2 }).affected).toEqual(['a1', 'a2']);
    expect(g.units[0].ap).toBe(0);
  });

  it('не свій хід або мертвий кидач — помилка, граната і rng цілі (Т.11)', () => {
    const g = itemsGame({ s1: { medkit: false, grenade: true } }, [], mulberry32(5));
    const rngBefore = (g.rng as StatefulRng).state;
    endTurn(g); // хід демонів; у s1 лишилось 10 AP
    expect(() => throwGrenade(g, 's1', { x: 8, y: 2 })).toThrow('Зараз хід не сторони player');
    endTurn(g);
    g.units[0].alive = false;
    expect(() => throwGrenade(g, 's1', { x: 8, y: 2 })).toThrow('Юніт s1 мертвий');
    expect(g.items?.s1.grenade).toBe(true);
    expect((g.rng as StatefulRng).state).toBe(rngBefore);
    expect(g.log.some((e) => e.type === 'grenade')).toBe(false);
  });

  it('епіцентр — видима кидачу клітинка: дальність 6 < радіуса огляду, LOS достатній', () => {
    // дзеркало computeVisibleCells (map.ts): клітинка в зоні кидка з чистою
    // лінією від кидача завжди видима йому (туман — лише рельєф, ADR-0006)
    const g = itemsGame({ s1: { medkit: false, grenade: true } });
    expect(() => throwGrenade(g, 's1', { x: 8, y: 2 })).not.toThrow();
  });
});

describe('П11.4: ізоляція (критерій 1: бій без предметів байт-у-байт незмінний)', () => {
  it('наявність невикористаних предметів не міняє бій: лог і rng.state збігаються', () => {
    const play = (items?: Record<string, UnitItems>) => {
      const g = itemsGame(items, ['5,4'], mulberry32(42));
      resolveAttack(g, 's1', 'a1', 'auto');
      moveUnit(g, 's1', [{ x: 2, y: 1 }]);
      resolveAttack(g, 's1', 'a2', 'snap');
      endTurn(g);
      resolveAttack(g, 'a1', 's1', 'aimed');
      return JSON.stringify(g.log) + '|' + (g.rng as StatefulRng).state;
    };
    expect(play()).toBe(play({ s1: { medkit: true, grenade: true }, s2: { medkit: true, grenade: true } }));
  });
});

// --- П15.2 (ADR-0075): евакуація з місії ---

describe('П15.2: евакуація (ADR-0075)', () => {
  const zone = [
    { x: 2, y: 2 },
    { x: 3, y: 2 },
    { x: 2, y: 3 },
  ];

  // Бій із зоною висадки: солдат на першій клітинці зони, демон Розриву неподалік.
  function evacGame(evacZone?: { x: number; y: number }[]): GameState {
    return createGame({
      map: map(),
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } }),
        makeUnit({ id: 's2', side: 'player', pos: { x: 4, y: 4 } }),
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 10, y: 10 } }),
      ],
      rng: mulberry32(7),
      evacZone,
    });
  }

  it('EARS 1: у зоні з ≥2 AP — знімається з поля, evac_unit у лог, AP −2', () => {
    const g = evacGame(zone);
    evacuate(g, 's1');
    expect(g.units.some((u) => u.id === 's1')).toBe(false); // знятий з поля
    expect(g.evacuated?.map((u) => u.id)).toEqual(['s1']);
    expect(g.log.filter((e) => e.type === 'evac_unit')).toEqual([{ type: 'evac_unit', unitId: 's1' }]);
    const s1 = g.evacuated![0];
    expect(s1.ap).toBe(s1.maxAp - EVAC_AP_COST);
    expect(s1.alive).toBe(true); // евакуйований — живий (уцілілий, EARS 6)
  });

  it('EARS 1: одна подія evac_unit на солдата; кілька евакуацій — у порядку викликів', () => {
    const g = evacGame(zone);
    g.units[1].pos = { x: 3, y: 2 }; // s2 у зону
    evacuate(g, 's1');
    evacuate(g, 's2');
    expect(g.log.filter((e) => e.type === 'evac_unit').map((e) => (e as { unitId: string }).unitId)).toEqual(['s1', 's2']);
  });

  it('EARS 2: поза зоною висадки → відхилення з причиною', () => {
    const g = evacGame(zone);
    expect(() => evacuate(g, 's2')).toThrow('Евакуація доступна лише з клітинки зони висадки');
    expect(g.evacuated?.length ?? 0).toBe(0);
    expect(g.log.some((e) => e.type === 'evac_unit')).toBe(false);
  });

  it('EARS 2: <2 AP → відхилення з причиною', () => {
    const g = evacGame(zone);
    g.units[0].ap = EVAC_AP_COST - 1;
    expect(() => evacuate(g, 's1')).toThrow('Недостатньо очок дій для евакуації');
  });

  it('рівно 2 AP — евакуація дозволена, лишається 0 (Т.11)', () => {
    const g = evacGame(zone);
    g.units[0].ap = EVAC_AP_COST;
    expect(evacuate(g, 's1').unit.ap).toBe(0);
    expect(g.evacuated?.map((u) => u.id)).toEqual(['s1']);
  });

  it('зона — це клітинка: збіг лише колонки або лише рядка з клітинкою зони не рахується (Т.11)', () => {
    const g = evacGame([{ x: 2, y: 2 }]);
    g.units[0].pos = { x: 2, y: 5 }; // та сама колонка, інший рядок
    expect(() => evacuate(g, 's1')).toThrow('Евакуація доступна лише з клітинки зони висадки');
    g.units[0].pos = { x: 5, y: 2 }; // той самий рядок, інша колонка
    expect(() => evacuate(g, 's1')).toThrow('Евакуація доступна лише з клітинки зони висадки');
    expect(g.evacuated?.length ?? 0).toBe(0);
  });

  it('евакуйований знятий з дозору (Т.11)', () => {
    const g = evacGame(zone);
    setOverwatch(g, 's1'); // 3 AP, прапор дозору
    const { unit } = evacuate(g, 's1');
    expect(unit.overwatch).toBe(false);
    expect(unit.ap).toBe(10 - 3 - EVAC_AP_COST);
  });

  it('порядок перевірок фіксований: спершу зона, потім AP (детермінізм, ADR-0003)', () => {
    const g = evacGame(zone);
    const s2 = g.units[1]; // поза зоною (4,4) І без AP одночасно
    s2.ap = 0;
    expect(() => evacuate(g, 's2')).toThrow('Евакуація доступна лише з клітинки зони висадки');
  });

  it('лише гравець і лише свій хід: демон/чужий хід/мертвий — відхилення', () => {
    const g = evacGame(zone);
    expect(() => evacuate(g, 'нема')).toThrow('Невідомий юніт');
    g.units[2].pos = { x: 3, y: 2 }; // демон у зоні
    expect(() => evacuate(g, 'a1')).toThrow('Зараз хід не сторони alien');
    endTurn(g); // хід демонів
    expect(() => evacuate(g, 'a1')).toThrow('Евакуюватись можуть лише оперативники гравця');
    expect(() => evacuate(g, 's1')).toThrow('Зараз хід не сторони player');
    endTurn(g); // знову хід гравця
    g.units[0].alive = false;
    expect(() => evacuate(g, 's1')).toThrow('мертвий');
  });

  it('без evacZone (демо-бій) евакуація недоступна; зона — копія, не мутується', () => {
    const g = evacGame();
    expect(() => evacuate(g, 's1')).toThrow('Евакуація доступна лише з клітинки зони висадки');
    const src = [{ x: 2, y: 2 }];
    const g2 = evacGame(src);
    src[0] = { x: 9, y: 9 };
    evacuate(g2, 's1'); // зона скопійована при createGame
    expect(g2.evacuated?.length).toBe(1);
  });

  it('не провокує реакційний вогонь і не витягає RNG (ADR-0003/0075)', () => {
    const g = evacGame([{ x: 2, y: 2 }]);
    g.units[2].pos = { x: 5, y: 5 }; // демон у радіусі та лінії огляду
    g.units[2].overwatch = true;
    const rngBefore = (g.rng as StatefulRng).state;
    evacuate(g, 's1');
    expect(g.log.some((e) => e.type === 'shot')).toBe(false); // не рух — дозор мовчить
    expect(g.units.find((u) => u.id === 'a1')?.overwatch).toBe(true); // дозор не розряджений
    expect((g.rng as StatefulRng).state).toBe(rngBefore);
  });

  it('евакуйований поза полем: не юніт, не ціль — getUnit/unitAt його не бачать', () => {
    const g = evacGame([{ x: 2, y: 2 }]);
    evacuate(g, 's1');
    expect(g.units.some((u) => u.id === 's1')).toBe(false);
    expect(unitAt(g, { x: 2, y: 2 })).toBeUndefined(); // клітинка звільнилась
    expect(() => evacuate(g, 's1')).toThrow('Невідомий юніт'); // повторна евакуація неможлива
  });

  it('детермінізм: той самий сід і дії → той самий лог (критерій EARS 7)', () => {
    const play = () => {
      const g = evacGame(zone);
      const s2 = g.units[1];
      evacuate(g, 's1');
      resolveAttack(g, 's2', 'a1', 'snap'); // постріл до евакуації (евакуйований — не стрілець)
      s2.pos = { x: 2, y: 3 }; // units — новий масив після евакуації, тримаємо посилання
      evacuate(g, 's2');
      endTurn(g);
      return JSON.stringify(g.log) + '|' + (g.rng as StatefulRng).state;
    };
    expect(play()).toBe(play());
  });
});

// --- П15.3 (ADR-0075): евакуйований не ціль дозору і реакційного вогню (EARS 5) ---
// Евакуйований поза units: triggerOverwatch спрацьовує лише по рухомому
// (moveUnit), а evacuate реакційного вогню не провокує — евакуйований
// не може бути ні рухомим, ні ціллю пострілу.

describe('П15.3: дозор/реакційний вогонь і евакуйований (ADR-0075, EARS 5)', () => {
  it('евакуація не провокує реакційний вогонь; дозор лишається озброєним', () => {
    const g = createGame({
      map: map(),
      rng: alwaysMiss,
      startingSide: 'player',
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } }), // у зоні висадки, в зоні вогню дозору
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 5, y: 2 } }), // дистанція 3 ≤ 12, LOS чистий
      ],
      evacZone: [{ x: 2, y: 2 }],
    });
    g.units[1].overwatch = true; // прибульець у дозорі
    evacuate(g, 's1');
    expect(g.log.filter((e) => e.type === 'shot')).toHaveLength(0); // жодного реакційного пострілу
    expect(g.units.find((u) => u.id === 'a1')!.overwatch).toBe(true); // дозор не розряджено
  });

  it('реакційний вогонь після евакуації — лише по рухомому; евакуйований не уражений', () => {
    const g = createGame({
      map: map(),
      rng: alwaysMiss,
      startingSide: 'player',
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 }, hp: 4 }), // поранений, евакуйований
        makeUnit({ id: 's2', side: 'player', pos: { x: 3, y: 4 } }), // рухомий
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 5, y: 2 } }),
      ],
      evacZone: [{ x: 2, y: 2 }],
    });
    g.units[2].overwatch = true; // прибульець у дозорі
    evacuate(g, 's1');
    moveUnit(g, 's2', [{ x: 4, y: 4 }]); // рух у зоні вогню дозору
    const shots = g.log.filter((e) => e.type === 'shot');
    expect(shots).toHaveLength(1); // один реакційний постріл
    expect(shots[0].targetId).toBe('s2'); // ціль — лише рухомий
    expect(g.evacuated![0].hp).toBe(4); // EARS 5: евакуйований не уражений
    expect(g.evacuated![0].alive).toBe(true);
    expect(g.units.find((u) => u.id === 'a1')!.overwatch).toBe(false); // дозор розряджено по рухомому
  });
});

// Т.600: лінія Брезенгема — від a до b включно, max(dx, dy) + 1 сусідніх клітинок.
describe('Т.600: lineCells', () => {
  it('веде від a до b сусідніми клітинками, по одній на крок головної осі', () => {
    for (const a of [
      { x: 1, y: -2 },
      { x: -5, y: 7 },
    ]) {
      for (let bx = -6; bx <= 6; bx++) {
        for (let by = -6; by <= 6; by++) {
          const b = { x: bx, y: by };
          const line = lineCells(a, b);
          expect(line).toHaveLength(Math.max(Math.abs(bx - a.x), Math.abs(by - a.y)) + 1);
          expect(line[0]).toEqual(a);
          expect(line[line.length - 1]).toEqual(b);
          for (let i = 1; i < line.length; i++) {
            expect(Math.max(Math.abs(line[i].x - line[i - 1].x), Math.abs(line[i].y - line[i - 1].y))).toBe(1);
          }
        }
      }
    }
  });

  it('пологу лінію веде Брезенгемом: (0,0)→(4,2)', () => {
    expect(lineCells({ x: 0, y: 0 }, { x: 4, y: 2 })).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
      { x: 4, y: 2 },
    ]);
  });
});

// Контракт К9 (docs/design/contracts.md): генератор mulberry32 — єдине джерело випадковості ядра; сейв зберігає лише
// його стан, тож генератор зі збереженого стану мусить продовжити той самий потік, а значення — лишатись у [0, 1).
describe('контракт К9: mulberry32', () => {
  it('значення в [0, 1); генератор зі стану продовжує потік байт-у-байт', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: -(2 ** 31), max: 2 ** 32 - 1 }), fc.nat(50), fc.integer({ min: 1, max: 20 }), (seed, skip, n) => {
        const a = mulberry32(seed);
        Array.from({ length: skip }, () => a());
        const b = mulberry32(a.state);
        const xs = Array.from({ length: n }, () => a());
        expect(Array.from({ length: n }, () => b())).toEqual(xs);
        for (const x of xs) expect(x >= 0 && x < 1).toBe(true);
      }),
      { seed: 20261219, numRuns: 300 }
    );
  });
});
