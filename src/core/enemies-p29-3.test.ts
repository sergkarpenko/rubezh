// src/core/enemies-p29-3.test.ts
// п29.3 (ADR-0237; ADR-0235 п. 12–13, EARS 4–5): «привид» — невидимий для сторони гравця, доки не вистрілить чи
// боєць не стане впритул; «заклинач» — «Оберіг» і лікування своїх, не стріляє; пороги 30 і 34, по одному на бій.

import { describe, expect, it } from 'vitest';
import {
  CAST_AP_COST,
  CAST_RANGE,
  MEND_AMOUNT,
  WARD_AMOUNT,
  castMend,
  castWard,
  createGame,
  endTurn,
  hiddenFrom,
  makeUnit,
  mendedThisTurn,
  moveUnit,
  resolveAttack,
  seenEnemies,
  setOverwatch,
  shootBarrel,
  throwGrenade,
  wardActive,
  type GameMap,
  type GameState,
  type RNG,
  type Unit,
  type Vec2,
} from './combat';
import { aiStep } from './ai';
import { CASTER_FOCUS, ENEMY_KINDS, SHADOW_RIFLE, SOLO_KINDS, enemyKind, enemyMix, kindsForThreat, limitPool, makeEnemy } from './enemies';
import { gateMix } from './assault';
import { createMission, textSeed } from './mission';
import { createGeoGame, type GeoState } from './geo';
import { findPath, reachableCells, sideVisibleCells } from './map';
import { CHAMPION_ORDER } from './broods';

const alwaysHit: RNG = () => 0;
const alwaysMiss: RNG = () => 0.99;
const openMap = (w = 20, h = 20, blocked: string[] = []): GameMap => ({ width: w, height: h, blocked: new Set(blocked) });
const op = (id: string, pos: Vec2, hp = 10): Unit => makeUnit({ id, side: 'player', pos, hp, maxHp: hp });
const at = (x: number, y: number): Vec2 => ({ x, y });

function battle(units: Unit[], rng: RNG = alwaysMiss, side: 'player' | 'alien' = 'alien', map = openMap()): GameState {
  return createGame({ map, units, rng, startingSide: side });
}
function alienTurn(st: GameState): number {
  let n = 0;
  while (n < 200 && aiStep(st)) n++;
  return n;
}
function geoOnDay(day: number): GeoState {
  const g = createGeoGame({ seed: 9, spawnChance: 0 });
  g.minute = (day - 1) * 1440 + 600;
  g.probes.push({
    id: 'u1',
    kind: 'збирач',
    pos: { ...g.base },
    target: { ...g.base },
    detected: true,
    status: 'приземлився',
    landedTicksLeft: 8,
  });
  return g;
}

describe('п29.3: пороги й склад', () => {
  it('привид — з загрози 30, заклинач — з 34; нові типи — в кінці порядку; чемпіоном не стають', () => {
    expect(ENEMY_KINDS.shadow).toMatchObject({ name: 'Привид', hp: 7, ap: 12, accuracy: [0.6], fromThreat: 30 });
    expect(ENEMY_KINDS.caster).toMatchObject({ name: 'Заклинач', hp: 8, ap: 10, fromThreat: 34 });
    expect(kindsForThreat(29)).not.toContain('shadow');
    expect(kindsForThreat(30).slice(-1)).toEqual(['shadow']);
    expect(kindsForThreat(33)).not.toContain('caster');
    expect(kindsForThreat(34).slice(-2)).toEqual(['shadow', 'caster']);
    expect(CHAMPION_ORDER).not.toContain('shadow');
    expect(CHAMPION_ORDER).not.toContain('caster');
  });

  // еталон — FNV-1a складу (юніти, наступне число RNG, брифінг) і Брами, виміряний на `main` `dc296d6` до п29.3
  it('нижче 30 — склад місії й Брами байт у байт як на `main` `dc296d6`', () => {
    const MAIN = [
      1719504888, 1677438227, 1719504888, 1719504888, 3906283053, 2855813546, 3816660507, 3816660507, 2357258019, 2568967884, 2906298549,
      2906298549, 1182850482, 2814247640, 2814247640, 2814247640, 2362913635, 550676095, 1938072587, 1938072587,
    ];
    const got: number[] = [];
    for (const day of [1, 3, 7, 12, 20])
      for (const threat of [12, 22, 27, 29]) {
        const m = createMission(geoOnDay(day), 'u1', { threat });
        const s = JSON.stringify(m.state.units.filter((u) => u.side === 'alien')) + ':' + m.state.rng() + ':' + m.briefing.aliens;
        got.push(textSeed(s));
      }
    expect(got).toEqual(MAIN);
    const gates = Array.from({ length: 40 }, (_, seed) => gateMix(kindsForThreat(29), seed, 8).join(','));
    expect(textSeed(gates.join(';'))).toBe(1898603205);
  });

  it('по одному привиду й заклиначу на бій (SOLO_KINDS); без них у складі — той самий масив пулу', () => {
    expect(SOLO_KINDS).toEqual(['shadow', 'caster']);
    const avail = kindsForThreat(40);
    expect(limitPool(avail, ['demon', 'hound'], 1)).toBe(avail);
    expect(limitPool(avail, ['demon', 'shadow'], 1)).not.toContain('shadow');
    expect(limitPool(avail, ['demon', 'shadow'], 1)).toContain('caster');
    expect(limitPool(avail, ['demon', 'caster', 'shadow'], 1)).toEqual(avail.filter((k) => k !== 'shadow' && k !== 'caster'));
    for (let seed = 0; seed < 200; seed++) {
      for (const kinds of [enemyMix(avail, 8, seed), gateMix(avail, seed, 9)]) {
        expect(kinds.filter((k) => k === 'shadow').length).toBeLessThanOrEqual(1);
        expect(kinds.filter((k) => k === 'caster').length).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('п29.3: «привид» (EARS 4; рішення власника «Пізня снайперка», «Видна до кінця + брифінг»)', () => {
  it('зброя: 3–6 на 10 клітинок, лише швидкий і прицільний', () => {
    expect(SHADOW_RIFLE).toMatchObject({ damage: [3, 6], range: 10, only: ['snap', 'aimed'] });
    expect(makeEnemy('shadow', 'a1', 0, at(0, 0)).weapon).toBe(SHADOW_RIFLE);
  });

  it('невидимий для гравця, доки не стріляв і ніхто не впритул; ворогам свій видимий; впритул — видно', () => {
    const s = makeEnemy('shadow', 'a1', 0, at(10, 5));
    const d = makeEnemy('demon', 'a2', 0, at(13, 7));
    const p = op('p1', at(10, 10));
    const st = battle([p, s, d], alwaysMiss, 'player');
    expect(hiddenFrom(st, s, 'player')).toBe(true);
    expect(hiddenFrom(st, s, 'alien')).toBe(false);
    expect(hiddenFrom(st, d, 'player')).toBe(false);
    expect(seenEnemies(st, 'player').map((u) => u.id)).toEqual(['a2']);
    expect(sideVisibleCells(st, 'player').has('10,5')).toBe(true); // клітинка видима — юніт ні
    p.pos = at(11, 6); // по діагоналі впритул
    expect(hiddenFrom(st, s, 'player')).toBe(false);
    expect(seenEnemies(st, 'player').map((u) => u.id)).toEqual(['a1', 'a2']);
    p.pos = at(12, 6);
    expect(hiddenFrom(st, s, 'player')).toBe(true);
    s.alive = false;
    expect(hiddenFrom(st, s, 'player')).toBe(false); // загиблий — не прихований
  });

  it('невидимий привид не закриває гравцеві огляд: ворог за ним видно', () => {
    const p = op('p1', at(2, 5));
    const s = makeEnemy('shadow', 'a1', 0, at(4, 5));
    const d = makeEnemy('demon', 'a2', 0, at(6, 5));
    const st = battle([p, s, d], alwaysMiss, 'player');
    expect(seenEnemies(st, 'player').map((u) => u.id)).toEqual(['a2']);
    s.revealed = true; // розкритий — закриває, як будь-який видимий юніт
    expect(seenEnemies(st, 'player').map((u) => u.id)).toEqual(['a1']);
  });

  it('перший постріл розкриває до кінця бою: подія unveil перед пострілом — один раз', () => {
    const p = op('p1', at(10, 10), 30);
    const s = makeEnemy('shadow', 'a1', 0, at(10, 4));
    const st = battle([p, s], alwaysMiss);
    resolveAttack(st, 'a1', 'p1', 'snap');
    expect(s.revealed).toBe(true);
    expect(st.log.map((e) => e.type)).toEqual(['unveil', 'shot']);
    expect(hiddenFrom(st, s, 'player')).toBe(false);
    resolveAttack(st, 'a1', 'p1', 'snap');
    expect(st.log.filter((e) => e.type === 'unveil')).toHaveLength(1);
  });

  it('постріл по бочці теж розкриває; інші типи подій unveil не дають', () => {
    const map: GameMap = { ...openMap(), barrels: new Set(['10,7']) };
    const s = makeEnemy('shadow', 'a1', 0, at(10, 4));
    const d = makeEnemy('demon', 'a2', 0, at(5, 4));
    const st = battle([op('p1', at(10, 15)), s, d], alwaysMiss, 'alien', map);
    resolveAttack(st, 'a2', 'p1', 'snap');
    expect(st.log.some((e) => e.type === 'unveil')).toBe(false);
    shootBarrel(st, 'a1', at(10, 7), 'snap');
    expect(st.log.filter((e) => e.type === 'unveil')).toEqual([{ type: 'unveil', unitId: 'a1' }]);
  });

  it('дозор гравця по невидимому привиду не стріляє; по розкритому — стріляє', () => {
    for (const revealed of [false, true]) {
      const p = op('p1', at(10, 10));
      const s = makeEnemy('shadow', 'a1', 0, at(10, 4));
      s.revealed = revealed;
      const st = battle([p, s], alwaysMiss, 'player');
      setOverwatch(st, 'p1');
      endTurn(st);
      moveUnit(st, 'a1', [at(11, 4)]);
      expect(st.log.some((e) => e.type === 'shot' && e.shooterId === 'p1')).toBe(revealed);
    }
  });

  it('граната б’є і невидимого привида (зона, а не ціль)', () => {
    const p = op('p1', at(10, 10));
    const s = makeEnemy('shadow', 'a1', 0, at(10, 6));
    const st = battle([p, s], alwaysHit, 'player');
    st.items = { p1: { medkit: false, grenade: true } };
    throwGrenade(st, 'p1', at(10, 6));
    expect(s.hp).toBeLessThan(7);
  });

  it('шлях гравця (туман, ADR-0081) планується крізь невидимого привида, рух зупиняється перед ним', () => {
    const p = op('p1', at(2, 5));
    const s = makeEnemy('shadow', 'a1', 0, at(4, 5));
    const st = battle([p, s], alwaysMiss, 'player', openMap(10, 10));
    const seen = sideVisibleCells(st, 'player');
    const path = findPath(st, p.pos, at(6, 5), 2000, seen) as Vec2[];
    expect(path.map((c) => c.x + ',' + c.y)).toContain('4,5');
    expect(reachableCells(st, p.pos, 6, seen).has('4,5')).toBe(true);
    s.revealed = true;
    expect(reachableCells(st, p.pos, 6, sideVisibleCells(st, 'player')).has('4,5')).toBe(false);
    s.revealed = false;
    moveUnit(st, 'p1', path, true);
    expect(p.pos).toEqual(at(3, 5));
  });

  it('ШІ: ходить, як демон — бачить бійця в дальності — стріляє і розкривається', () => {
    const p = op('p1', at(10, 12), 30);
    const s = makeEnemy('shadow', 'a1', 0, at(10, 4));
    const st = battle([p, s], alwaysMiss);
    alienTurn(st);
    expect(st.log.some((e) => e.type === 'shot' && e.shooterId === 'a1')).toBe(true);
    expect(s.revealed).toBe(true);
  });
});

describe('п29.3: «заклинач» (EARS 5; рішення власника «Як в ADR», «Привид і «Оберіг»»)', () => {
  it('числа: «Оберіг» 4, лікування +3, радіус 6, 4 AP; не стріляє і не стає в дозор', () => {
    expect([WARD_AMOUNT, MEND_AMOUNT, CAST_RANGE, CAST_AP_COST]).toEqual([4, 3, 6, 4]);
    expect(CASTER_FOCUS.range).toBe(CAST_RANGE);
    const c = makeEnemy('caster', 'a1', 0, at(5, 5));
    const st = battle([op('p1', at(5, 8)), c]);
    expect(() => resolveAttack(st, 'a1', 'p1', 'snap')).toThrow('Заклинач не стріляє');
    expect(() => setOverwatch(st, 'a1')).toThrow('Заклинач не стає в дозор');
    expect(() => shootBarrel({ ...st, map: { ...st.map, barrels: new Set(['5,6']) } }, 'a1', at(5, 6), 'snap')).toThrow(
      'Заклинач не стріляє'
    );
  });

  it('«Оберіг» поглинає шкоду пострілу після броні, подія ward_hit — перед шкодою; вичерпався — знято', () => {
    const c = makeEnemy('caster', 'a1', 0, at(5, 5));
    const g = makeEnemy('golem', 'a2', 0, at(5, 7));
    const p = op('p1', at(5, 12));
    const st = battle([p, c, g], alwaysHit);
    castWard(st, 'a1', 'a2');
    expect([g.ward, g.wardBy, c.ap]).toEqual([4, 'a1', 10 - CAST_AP_COST]);
    expect(wardActive(st, 'a1')).toBe(true);
    endTurn(st);
    resolveAttack(st, 'p1', 'a2', 'snap'); // «Гарт» 3 (rng 0) − броня 2 = 1 → «Оберіг» 4 → 3
    const hit = st.log.slice(-2);
    expect(hit[0]).toEqual({ type: 'ward_hit', unitId: 'a2', absorbed: 1, left: 3 });
    expect(hit[1]).toMatchObject({ type: 'shot', damage: 0 });
    expect(g.hp).toBe(16);
    g.ward = 1;
    resolveAttack(st, 'p1', 'a2', 'snap');
    expect(g.ward).toBeUndefined();
    expect(g.wardBy).toBeUndefined();
    expect(wardActive(st, 'a1')).toBe(false);
  });

  it('«Оберіг» — і на вибух гранати (після «Щита»), до смертей', () => {
    const c = makeEnemy('caster', 'a1', 0, at(5, 2));
    const d = makeEnemy('demon', 'a2', 0, at(5, 6));
    const p = op('p1', at(5, 10));
    const st = battle([p, c, d], alwaysHit);
    castWard(st, 'a1', 'a2');
    endTurn(st);
    st.items = { p1: { medkit: false, grenade: true } };
    throwGrenade(st, 'p1', at(5, 6)); // шкода 3 — уся в «Оберіг»
    const g = st.log.find((e) => e.type === 'grenade');
    expect(g).toMatchObject({ hits: [{ unitId: 'a2', damage: 0 }] });
    expect(st.log.some((e) => e.type === 'ward_hit' && e.unitId === 'a2' && e.absorbed === 3)).toBe(true);
    expect(d.hp).toBe(10);
  });

  it('один активний «Оберіг» на заклинача; на цілі з «Оберегом» — ні; перевірки чар', () => {
    const c = makeEnemy('caster', 'a1', 0, at(5, 5));
    const d1 = makeEnemy('demon', 'a2', 0, at(5, 7));
    const d2 = makeEnemy('demon', 'a3', 0, at(5, 12));
    const st = battle([op('p1', at(15, 15)), c, d1, d2]);
    expect(() => castWard(st, 'a1', 'a3')).toThrow('поза радіусом');
    expect(() => castWard(st, 'a1', 'a1')).toThrow('іншого свого');
    expect(() => castWard(st, 'a1', 'p1')).toThrow('іншого свого');
    expect(() => castWard(st, 'a2', 'a1')).toThrow('Чаклує лише заклинач');
    castWard(st, 'a1', 'a2');
    d2.pos = at(5, 9);
    expect(() => castWard(st, 'a1', 'a3')).toThrow('вже стоїть');
    c.ap = 1;
    expect(() => castMend(st, 'a1', 'a2')).toThrow('Недостатньо');
  });

  it('лікування: +3 до maxHp, раз на хід; не поранений — ні', () => {
    const c = makeEnemy('caster', 'a1', 0, at(5, 5));
    const d = makeEnemy('demon', 'a2', 0, at(5, 7));
    const st = battle([op('p1', at(15, 15)), c, d]);
    expect(() => castMend(st, 'a1', 'a2')).toThrow('не поранена');
    d.hp = 9;
    expect(castMend(st, 'a1', 'a2')).toEqual({ healed: 1 });
    expect(mendedThisTurn(st, 'a1')).toBe(true);
    d.hp = 2;
    expect(() => castMend(st, 'a1', 'a2')).toThrow('уже лікував');
    endTurn(st);
    endTurn(st);
    expect(mendedThisTurn(st, 'a1')).toBe(false);
    expect(castMend(st, 'a1', 'a2')).toEqual({ healed: MEND_AMOUNT });
    expect(st.log.slice(-1)).toEqual([{ type: 'mend', unitId: 'a1', targetId: 'a2', healed: 3 }]);
  });

  it('ШІ: лікує найбільш пораненого свого, «Оберіг» — найближчому до бійців, не стріляє', () => {
    const c = makeEnemy('caster', 'a1', 0, at(10, 2));
    const d1 = makeEnemy('demon', 'a2', 0, at(8, 4));
    const d2 = makeEnemy('demon', 'a3', 0, at(12, 6));
    d1.hp = 4;
    d2.hp = 9;
    const p = op('p1', at(12, 14), 30);
    const st = battle([p, c, d1, d2]);
    alienTurn(st);
    const mine = st.log.filter((e) => (e.type === 'mend' || e.type === 'ward' || e.type === 'shot') && 'unitId' in e && e.unitId === 'a1');
    expect(mine[0]).toEqual({ type: 'mend', unitId: 'a1', targetId: 'a2', healed: 3 });
    expect(mine[1]).toEqual({ type: 'ward', unitId: 'a1', targetId: 'a3', amount: WARD_AMOUNT });
    expect(st.log.some((e) => e.type === 'shot' && e.shooterId === 'a1')).toBe(false);
    expect(c.overwatch).toBe(false);
  });

  it('ШІ: свої є, бійців не видно — стоїть (без дозору)', () => {
    const c = makeEnemy('caster', 'a1', 0, at(2, 2));
    const d = makeEnemy('demon', 'a2', 0, at(3, 2));
    const st = battle([op('p1', at(18, 18)), c, d], alwaysMiss, 'alien', openMap(20, 20, ['10,9', '10,10', '10,11', '9,10', '11,10']));
    st.units[0].pos = at(19, 19);
    const before = { ...c.pos };
    // огляд 12 не дістає (19,19) з (2,2)
    alienTurn(st);
    expect(c.pos).toEqual(before);
    expect(c.overwatch).toBe(false);
  });

  it('ШІ: лишився сам — раз відходить поза огляд бійців, потім іде до них (бій не стоїть)', () => {
    const c = makeEnemy('caster', 'a1', 0, at(10, 8));
    const p = op('p1', at(10, 12));
    const map = openMap(20, 20, ['9,5', '10,5', '11,5', '8,5', '12,5']);
    const st = battle([p, c], alwaysMiss, 'alien', map);
    alienTurn(st);
    expect(c.retreat).toBe('on');
    const hidden = { ...c.pos };
    expect(hidden).not.toEqual(at(10, 8));
    for (let t = 0; t < 6 && c.retreat !== 'done'; t++) {
      endTurn(st);
      endTurn(st);
      alienTurn(st);
    }
    expect(c.retreat).toBe('done');
    expect(Math.max(Math.abs(c.pos.x - p.pos.x), Math.abs(c.pos.y - p.pos.y))).toBeLessThan(
      Math.max(Math.abs(hidden.x - p.pos.x), Math.abs(hidden.y - p.pos.y))
    );
  });

  it('засідка: заклинач стоїть без дозору; склад місії з загрози 34 — заклинач трапляється', () => {
    const c = makeEnemy('caster', 'a1', 0, at(10, 10));
    c.ambush = true;
    const st = battle([op('p1', at(1, 1)), c, makeEnemy('demon', 'a2', 0, at(18, 18))], alwaysMiss, 'alien', openMap(20, 20));
    st.units[0].pos = at(0, 0);
    st.units[0].alive = true;
    const n = alienTurn(st);
    expect(c.overwatch).toBe(false);
    expect(n).toBeLessThan(200);
    let found = false;
    for (let d = 1; d <= 25 && !found; d++)
      found = createMission(geoOnDay(d), 'u1', { threat: 34 }).state.units.some((u) => enemyKind(u) === 'caster');
    expect(found).toBe(true);
  });
});

// аудит PR #612: заклинач-засідник без дозору; дозором не стріляє; unveil — лише з невидимості; укриття — без заклинача
describe('п29.3: виправлення аудиту PR #612', () => {
  it('засідка зі складу місії: заклинач-засідник — ambush без дозору', () => {
    let found = 0;
    for (let seed = 1; seed <= 6 && found === 0; seed++)
      for (let day = 1; day <= 20; day++) {
        const g = createGeoGame({ seed, spawnChance: 0 });
        g.minute = (day - 1) * 1440 + 600;
        g.probes.push({
          id: 'u1',
          kind: 'збирач',
          pos: { ...g.base },
          target: { ...g.base },
          detected: true,
          status: 'приземлився',
          landedTicksLeft: 8,
        });
        for (const u of createMission(g, 'u1', { threat: 40 }).state.units)
          if (u.kind === 'caster' && u.ambush === true) {
            found++;
            expect(u.overwatch).toBe(false);
          }
      }
    expect(found).toBeGreaterThan(0);
  });

  it('заклинач і підривник з дозором (поставленим напряму) не стріляють по тому, хто рухається', () => {
    for (const kind of ['caster', 'bomber'] as const) {
      const w = makeEnemy(kind, 'a1', 0, at(5, 2));
      w.overwatch = true;
      w.dmgBonus = 1;
      const st = battle([op('p1', at(5, 8)), w], alwaysHit, 'player');
      moveUnit(st, 'p1', [at(5, 7)]);
      expect(st.log.some((e) => e.type === 'shot')).toBe(false);
    }
  });

  it('unveil — лише коли привид у мить пострілу невидимий: впритул до бійця — без події, але розкритий', () => {
    const s = makeEnemy('shadow', 'a1', 0, at(5, 5));
    const st = battle([op('p1', at(5, 6), 30), s]);
    resolveAttack(st, 'a1', 'p1', 'snap');
    expect(st.log.some((e) => e.type === 'unveil')).toBe(false);
    expect(s.revealed).toBe(true);
  });

  it('coverRank: від заклинача укриття не рахується (не стріляє)', async () => {
    const { coverRank, COVER_SCORE } = await import('./ai-utils');
    const p = op('p1', at(5, 5));
    const c = makeEnemy('caster', 'a1', 0, at(5, 2));
    const st = battle([p, c]);
    expect(coverRank(st, p, p.pos, [c])).toBe(COVER_SCORE.out);
  });
});
