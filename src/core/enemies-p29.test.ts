// src/core/enemies-p29.test.ts
// п29.2 (ADR-0236; ADR-0235 п. 9–11, EARS 1–3): «рій» трутнів і «підривник» — пороги загрози, склад місій,
// зграя поруч зі своїм місцем, вибух підривника (сам, після смерті, ланцюгом), ШІ обох, трофеї.

import { describe, expect, it } from 'vitest';
import {
  BOMB_AP_COST,
  GRENADE_DAMAGE,
  createGame,
  detonate,
  distance,
  endTurn,
  grenadeZone,
  isImpassable,
  makeUnit,
  resolveAttack,
  setOverwatch,
  throwGrenade,
  type GameMap,
  type GameState,
  type RNG,
  type Unit,
  type Vec2,
} from './combat';
import { SWARM_RING, aiStep, swarmSpot } from './ai';
import {
  BASE_KINDS,
  BOMBER_CHARGE,
  ENEMY_KINDS,
  SWARM_LIMIT,
  SWARM_SIZE,
  SWARM_STING,
  enemyKind,
  enemyMix,
  enemyName,
  isBaseKind,
  kindsForThreat,
  limitPool,
  makeEnemies,
  makeEnemy,
  swarmCells,
} from './enemies';
import { gateMix } from './assault';
import { awardTrophies, createResearch } from './research';
import { createMission, missionSeed, textSeed } from './mission';
import { createGeoGame, type GeoState } from './geo';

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
// Геосцена з приземленим зондом u1 (як geoOnDay у enemies.test.ts).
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

describe('п29.2: пороги й склад (EARS 1)', () => {
  it('рій — з загрози 12, підривник — з 22; нижче 12 — лише чотири типи Фази 17', () => {
    expect(ENEMY_KINDS.swarm.fromThreat).toBe(12);
    expect(ENEMY_KINDS.bomber.fromThreat).toBe(22);
    for (let t = 0; t < 12; t++) expect(kindsForThreat(t).every((k) => isBaseKind(k))).toBe(true);
    expect(kindsForThreat(12)).toContain('swarm');
    expect(kindsForThreat(21)).not.toContain('bomber');
    expect(kindsForThreat(22)).toContain('bomber');
  });

  it('нижче порога рою склад місії — лише старі типи, ворогів стільки, скільки місць (як до п29.2)', () => {
    for (const [day, threat] of [
      [1, 0],
      [3, 8],
      [7, 11],
      [12, 11],
    ]) {
      const g = geoOnDay(day);
      const id = 'u1';
      const m = createMission(g, id, { threat });
      const aliens = m.state.units.filter((u) => u.side === 'alien');
      expect(aliens.every((u) => isBaseKind(enemyKind(u)))).toBe(true);
      expect(aliens.map((u) => u.id)).toEqual(aliens.map((_, i) => 'a' + (i + 1)));
      expect(m.briefing.aliens).toBe(aliens.length);
      expect(aliens.map((u) => enemyKind(u))).toEqual(enemyMix(kindsForThreat(threat), aliens.length, missionSeed(g, id)));
    }
  });

  // аудит PR #611: еталон — FNV-1a складу (юніти, наступне число RNG, брифінг), виміряний на `main` `b799319` до п29.2
  it('нижче 12 — склад місії й Брами байт у байт як на `main` `b799319` (еталон FNV-1a)', () => {
    const MAIN = [2607616808, 2894622317, 2889229855, 3632360328, 75839527, 679490440, 1580468240, 238338535, 757140938, 2362913635];
    const got: number[] = [];
    for (const day of [1, 3, 7, 12, 20])
      for (const threat of [0, 5, 8, 11]) {
        const m = createMission(geoOnDay(day), 'u1', { threat });
        const s = JSON.stringify(m.state.units.filter((u) => u.side === 'alien')) + ':' + m.state.rng() + ':' + m.briefing.aliens;
        got.push(textSeed(s));
      }
    expect(got).toEqual(MAIN.flatMap((h) => [h, h])); // загроза 0 і 5 (8 і 11) — той самий набір типів
    const gates = Array.from({ length: 40 }, (_, seed) => gateMix(kindsForThreat(11), seed, 8).join(','));
    expect(textSeed(gates.join(';'))).toBe(2349195680);
  });

  it('зграя — одна на бій (SWARM_LIMIT) у місії, Брамі й «Серці»; пул без зграї, коли вона вже є', () => {
    expect(SWARM_LIMIT).toBe(1);
    expect(limitPool(kindsForThreat(30), ['demon', 'swarm'], 1)).not.toContain('swarm');
    const avail = kindsForThreat(30);
    expect(limitPool(avail, ['demon'], 1)).toBe(avail); // той самий масив — витягання як до п29.2
    let swarms = 0;
    for (let seed = 0; seed < 300; seed++) {
      const mix = enemyMix(kindsForThreat(40), 6, seed);
      expect(mix.filter((k) => k === 'swarm').length).toBeLessThanOrEqual(SWARM_LIMIT);
      expect(gateMix(kindsForThreat(40), seed, 8).filter((k) => k === 'swarm').length).toBeLessThanOrEqual(SWARM_LIMIT);
      if (mix.includes('swarm')) swarms++;
    }
    expect(swarms).toBeGreaterThan(0);
  });

  it('Брама: по одному — чотири типи Фази 17, нові — лише серед решти', () => {
    for (let seed = 0; seed < 50; seed++) {
      const kinds = gateMix(kindsForThreat(40), seed);
      expect(kinds.slice(0, 4)).toEqual(BASE_KINDS);
    }
  });

  it('трофеї: трутень і підривник трофея не дають (кандидат п29.8–п29.9)', () => {
    const r = createResearch();
    const dead = (k: 'swarm' | 'bomber' | 'demon', id: string): Unit => ({ ...makeEnemy(k, id, 0, at(0, 0)), alive: false });
    const got = awardTrophies(r, { units: [dead('swarm', 'a1'), dead('bomber', 'a2'), dead('demon', 'a3')] }, 'перемога');
    expect(got).toEqual({ demon: 1 });
    expect(Object.keys(r.trophies).sort()).toEqual(['demon', 'eye', 'golem', 'hound']);
  });
});

describe('п29.2: «рій» трутнів (EARS 2; рішення власника «Легкий рій»)', () => {
  it('числа: HP 3, AP 12, жало 1–3 на 5 клітинок лише швидким пострілом за 2 AP, точність 0,55; ім’я «Трутень …»', () => {
    const d = makeEnemy('swarm', 'a1', 0, at(3, 3), 7);
    expect([d.hp, d.maxHp, d.ap, d.maxAp, d.firingAccuracy, d.kind]).toEqual([3, 3, 12, 12, 0.55, 'swarm']);
    expect(d.weapon).toBe(SWARM_STING);
    expect(SWARM_STING).toMatchObject({ damage: [1, 3], range: 5, only: ['snap'] });
    expect(SWARM_STING.modes.snap.apCost).toBe(2);
    expect(d.name).toBe(enemyName('swarm', 0, 7));
    expect(d.name.startsWith('Трутень ')).toBe(true);
  });

  it('місце зграї — три трутні: перший на місці, решта — на вільних клітинках поруч; id підряд', () => {
    const map = openMap(10, 10, ['4,3']);
    const us = makeEnemies(['demon', 'swarm', 'hound'], [at(1, 1), at(4, 4), at(8, 8)], 0, map, [at(5, 5)]);
    expect(us.map((u) => u.id)).toEqual(['a1', 'a2', 'a3', 'a4', 'a5']);
    expect(us.map((u) => enemyKind(u))).toEqual(['demon', 'swarm', 'swarm', 'swarm', 'hound']);
    expect(SWARM_SIZE).toBe(3);
    const drones = us.filter((u) => u.kind === 'swarm');
    expect(drones[0].pos).toEqual(at(4, 4));
    for (const d of drones.slice(1)) {
      expect(distance(d.pos, at(4, 4))).toBe(1);
      expect(isImpassable(map, d.pos)).toBe(false);
      expect(d.pos).not.toEqual(at(5, 5)); // avoid
    }
    expect(new Set(drones.map((d) => d.name)).size).toBe(3);
    // без мапи — лише перший трутень місця
    expect(makeEnemies(['swarm'], [at(4, 4)]).length).toBe(1);
  });

  it('swarmCells: кільце 1, потім 2; поза мапою, стіни й зайняті — пропуск; вільних менше — менше клітинок', () => {
    const map = openMap(3, 3, ['1,0', '0,1', '2,1', '1,2', '0,0', '2,0', '0,2']);
    expect(swarmCells(map, at(1, 1), [], 2)).toEqual([at(2, 2)]);
    expect(swarmCells(openMap(5, 5), at(0, 0), [at(1, 0)], 2)).toEqual([at(0, 1), at(1, 1)]);
    const far = swarmCells(openMap(5, 5, ['1,0', '0,1', '1,1']), at(0, 0), [], 2);
    expect(far.every((c) => distance(c, at(0, 0)) === 2)).toBe(true);
  });

  it('сектори: три трутні йдуть до цілі з різних боків і стріляють раз за хід кожен', () => {
    const t = op('s1', at(10, 10), 30);
    const drones = [at(2, 10), at(2, 9), at(2, 11)].map((p, i) => makeEnemy('swarm', 'a' + (i + 1), i, p));
    const st = battle([t, ...drones], alwaysMiss);
    alienTurn(st);
    const shots = st.log.filter((e) => e.type === 'shot');
    expect(shots.map((e) => (e.type === 'shot' ? e.shooterId : '')).sort()).toEqual(['a1', 'a2', 'a3']);
    for (const d of drones) expect(distance(d.pos, t.pos)).toBeLessThanOrEqual(SWARM_STING.range);
    // різні боки: напрямки від цілі до трутнів — не однакові
    const dirs = new Set(drones.map((d) => Math.sign(d.pos.x - 10) + ',' + Math.sign(d.pos.y - 10)));
    expect(dirs.size).toBe(3);
  });

  it('swarmSpot: сектор k від напрямку «ціль → перший трутень» на відстані SWARM_RING', () => {
    expect(swarmSpot(at(10, 10), at(2, 10), 0)).toEqual(at(10 - SWARM_RING, 10));
    expect(swarmSpot(at(10, 10), at(2, 10), 1)).toEqual(at(10 + SWARM_RING, 10 - SWARM_RING));
    expect(swarmSpot(at(10, 10), at(2, 10), 2)).toEqual(at(10 + SWARM_RING, 10 + SWARM_RING));
    // k ≥ 3 — k · 3 восьмих: k = 3 — 9 % 8 = 1 → (1, 1); перший трутень на цілі — напрям (1, 0)
    expect(swarmSpot(at(10, 10), at(10, 10), 3)).toEqual(at(10 + SWARM_RING, 10 + SWARM_RING));
  });

  it('аудит PR #611: по бочці трутень теж стріляє лише раз за хід', () => {
    const map: GameMap = { ...openMap(), barrels: new Set(['10,6']), low: new Set(['10,6']) };
    const d = makeEnemy('swarm', 'a1', 0, at(10, 2));
    const st = createGame({ map, units: [d, op('s1', at(10, 7), 30), op('s2', at(11, 6), 30)], rng: alwaysMiss, startingSide: 'alien' });
    alienTurn(st);
    const fired = st.log.filter((e) => (e.type === 'barrel_shot' || e.type === 'shot') && e.shooterId === 'a1');
    expect(fired).toHaveLength(1);
    expect(fired[0].type).toBe('barrel_shot');
  });

  it('нікого не видно — трутень стає в дозор (як демон); бачить, але не дістає — іде ближче', () => {
    const d = makeEnemy('swarm', 'a1', 0, at(1, 1));
    const st = battle([d, op('s1', at(18, 18))]);
    alienTurn(st);
    expect(d.overwatch).toBe(true);
    const d2 = makeEnemy('swarm', 'a1', 0, at(1, 10));
    const st2 = battle([d2, op('s1', at(12, 10))]);
    alienTurn(st2);
    expect(distance(d2.pos, at(12, 10))).toBeLessThan(11);
  });
});

describe('п29.2: «підривник» (EARS 3; рішення власника «Швидкий, як гончак»)', () => {
  it('числа: HP 6, AP 14, заряд — шкода гранати впритул; не стріляє й не стає в дозор', () => {
    const b = makeEnemy('bomber', 'a1', 0, at(3, 3));
    expect([b.hp, b.ap, b.kind, b.weapon]).toEqual([6, 14, 'bomber', BOMBER_CHARGE]);
    expect(BOMBER_CHARGE.damage).toEqual(GRENADE_DAMAGE);
    expect(b.name.startsWith('Підривник ')).toBe(true);
    const st = battle([b, op('s1', at(3, 4))]);
    expect(() => resolveAttack(st, 'a1', 's1', 'snap')).toThrow('Підривник не стріляє');
    expect(() => setOverwatch(st, 'a1')).toThrow('Підривник не стає в дозор');
  });

  it('detonate: гине сам, хрест із п’яти клітинок б’є всіх, і своїх; один кидок RNG; убивства — лише по іншій стороні', () => {
    const b = makeEnemy('bomber', 'a1', 0, at(5, 5));
    const s1 = op('s1', at(5, 4), 3);
    const s2 = op('s2', at(6, 6), 10); // по діагоналі — поза хрестом
    const ally = makeEnemy('demon', 'a2', 0, at(4, 5));
    let calls = 0;
    const st = battle([b, s1, s2, ally], () => {
      calls++;
      return 0.99; // шкода 5
    });
    detonate(st, 'a1');
    expect(calls).toBe(1);
    expect(b.alive).toBe(false);
    expect([s1.alive, s1.hp, s2.hp, ally.hp]).toEqual([false, 0, 10, 5]);
    expect(b.ap).toBe(ENEMY_KINDS.bomber.ap - BOMB_AP_COST);
    expect(b.kills).toBe(1);
    const ev = st.log.find((e) => e.type === 'grenade');
    expect(ev).toMatchObject({ unitId: 'a1', center: at(5, 5), bomb: true });
    expect(st.log.map((e) => e.type)).toEqual(['death', 'death', 'grenade']);
    expect(grenadeZone(at(5, 5))).toHaveLength(5);
  });

  it('аудит PR #611: «Попіл» виводку (dmgBonus) — і до шкоди вибуху, як у меню на ворогові', () => {
    const b = makeEnemy('bomber', 'a1', 0, at(5, 5));
    b.dmgBonus = 1;
    const s = op('s1', at(5, 6), 20);
    const st = battle([b, s], () => 0); // мінімальна шкода 3
    detonate(st, 'a1');
    expect(s.hp).toBe(20 - GRENADE_DAMAGE[0] - 1);
  });

  it('detonate: лише підривник, лише в його хід, з AP', () => {
    const b = makeEnemy('bomber', 'a1', 0, at(5, 5));
    const d = makeEnemy('demon', 'a2', 0, at(1, 1));
    const st = battle([b, d, op('s1', at(5, 6))]);
    expect(() => detonate(st, 'a2')).toThrow('Вибухає лише підривник');
    b.ap = 0;
    expect(() => detonate(st, 'a1')).toThrow('Недостатньо очок дій');
    const st2 = battle([makeEnemy('bomber', 'a1', 0, at(5, 5)), op('s1', at(5, 6))], alwaysMiss, 'player');
    expect(() => detonate(st2, 'a1')).toThrow();
  });

  it('убитий пострілом здалеку — вибухає серед своїх (подія після пострілу)', () => {
    const b = makeEnemy('bomber', 'a1', 0, at(10, 5));
    b.hp = 1;
    const ally = makeEnemy('demon', 'a2', 0, at(10, 6));
    const s = op('s1', at(2, 5));
    const st = battle([s, b, ally], alwaysHit, 'player');
    resolveAttack(st, 's1', 'a1', 'snap');
    expect(b.alive).toBe(false);
    expect(ally.hp).toBe(10 - GRENADE_DAMAGE[0]);
    const types = st.log.map((e) => e.type);
    expect(types.indexOf('grenade')).toBeGreaterThan(types.indexOf('shot'));
    expect(s.kills).toBe(1); // підривник — убивство стрільця; його вибух — не стрільцеві
  });

  it('ланцюг: граната вбиває підривника — він вибухає й підриває сусіднього підривника і бочку', () => {
    const b1 = makeEnemy('bomber', 'a1', 0, at(10, 5));
    const b2 = makeEnemy('bomber', 'a2', 1, at(11, 5));
    b1.hp = 1;
    b2.hp = 1;
    const map: GameMap = { ...openMap(), barrels: new Set(['10,6']), low: new Set(['10,6']) };
    const s = op('s1', at(6, 5));
    const st = createGame({ map, units: [s, b1, b2], rng: alwaysMiss, items: { s1: { medkit: false, grenade: true } } });
    throwGrenade(st, 's1', at(9, 5));
    expect([b1.alive, b2.alive, b1.blasted, b2.blasted]).toEqual([false, false, true, true]);
    const bombs = st.log.filter((e) => e.type === 'grenade' && e.bomb === true);
    expect(bombs).toHaveLength(2);
    expect(st.log.some((e) => e.type === 'grenade' && e.barrel === true)).toBe(true);
    expect(st.map.barrels?.has('10,6')).toBe(false);
  });

  it('ШІ: біжить до найближчого бійця на клітинку поруч по стороні й вибухає тим самим ходом', () => {
    const b = makeEnemy('bomber', 'a1', 0, at(2, 5));
    const s = op('s1', at(12, 5), 20);
    const st = battle([b, s, op('s2', at(19, 19))], alwaysMiss);
    alienTurn(st);
    expect(b.alive).toBe(false);
    expect(Math.abs(b.pos.x - 12) + Math.abs(b.pos.y - 5)).toBe(1);
    expect(s.hp).toBeLessThan(20);
    expect(st.log.some((e) => e.type === 'overwatch')).toBe(false);
  });

  it('ШІ: далеко — бігом і лишає AP на вибух; нікого не видно — патруль без дозору', () => {
    const b = makeEnemy('bomber', 'a1', 0, at(0, 0));
    b.maxAp = 5; // бійця видно (10 клітинок), але за хід не дійти
    const st = battle([b, op('s1', at(0, 10))]);
    alienTurn(st);
    expect(b.alive).toBe(true);
    expect(b.ap).toBe(BOMB_AP_COST);
    expect(b.pos).toEqual(at(0, 4));
    const lone = makeEnemy('bomber', 'a1', 0, at(0, 0));
    const st2 = battle([lone, op('s1', at(19, 19))]);
    expect(alienTurn(st2)).toBe(0);
    expect(lone.overwatch).toBe(false);
    endTurn(st2);
  });

  it('засідка: підривник дозору не тримає', () => {
    const b = makeEnemy('bomber', 'a1', 0, at(0, 0));
    b.ambush = true;
    const st = battle([b, op('s1', at(19, 19))]);
    alienTurn(st);
    expect(b.overwatch).toBe(false);
  });
});
