// src/core/ai.test.ts
// Тести ітерації 3.5: жадібні ШІ-вороги. Запуск: npx vitest
// Логіка всіх сценаріїв попередньо перевірена в пісочниці.

import { describe, expect, it } from 'vitest';
import {
  createGame,
  distance,
  endTurn,
  evacuate,
  type GameMap,
  type GameState,
  isImpassable,
  makeUnit,
  mulberry32,
  resolveAttack,
  type RNG,
  seenEnemies,
  setOverwatch,
  unitAt,
  type Vec2,
} from './combat';
import { makeTestMap, visibleEnemies } from './map';
import { aiStep, SWARM_RING, SWARM_SECTORS, swarmSpot } from './ai';
import { makeSoldier, missionOutcome, SQUAD_SPAWN } from './mission';
import { completeGate } from './assault';
import { campaignTick } from './campaign';
import { type EnemyKind, makeEnemy } from './enemies';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { completeSortie, enterThirdGoal } from './third-goal';
import { createFinaleMission, createSortieMission } from './beyond';
import { REGION_IDS } from './regions';
import { createParty, type Party } from './save';
const alwaysHit: RNG = () => 0;

const map = (blocked: string[] = []): GameMap => ({
  width: 20,
  height: 20,
  blocked: new Set(blocked),
});

// Програти весь хід прибульців через aiStep (з захистом від зациклення).
// patrol? — режим 5.1.5; без нього всі тести лишаються поведінкою 3.5 (регресія).
function playAlienTurn(state: GameState, maxSteps = 100, patrol?: Vec2[]): number {
  let steps = 0;
  while (aiStep(state, patrol) && steps < maxSteps) steps++;
  return steps;
}

describe('ШІ прибульців (жадібний)', () => {
  it('видима ціль: дві авто-серії, потім рух на 2 клітинки, AP 0', () => {
    const g = createGame({
      map: map(),
      rng: alwaysHit,
      startingSide: 'alien',
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 }, hp: 100, maxHp: 100 }),
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 8, y: 2 } }),
      ],
    });
    playAlienTurn(g);
    const shots = g.log.filter((e) => e.type === 'shot');
    const moves = g.log.filter((e) => e.type === 'move');
    expect(shots).toHaveLength(6); // 2 × auto (3 кулі)
    expect(shots[0].mode).toBe('auto');
    expect(moves).toHaveLength(2); // AP 2 → рух 2 клітинки
    expect(g.units[1].ap).toBe(0);
    expect(aiStep(g)).toBe(false); // дій більше немає
  });

  it('цілі не видно → дозор, без пострілів (не «читерить»)', () => {
    const g = createGame({
      map: map(),
      rng: alwaysHit,
      startingSide: 'alien',
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 18, y: 18 } }), // відстань 16 > зору 12
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 2, y: 2 } }),
      ],
    });
    const steps = playAlienTurn(g);
    expect(steps).toBe(1);
    expect(g.units[1].overwatch).toBe(true);
    expect(g.units[1].ap).toBe(7);
    expect(g.log.filter((e) => e.type === 'shot')).toHaveLength(0);
    expect(aiStep(g)).toBe(false); // у дозорі, повторно не діє
  });

  it('стіна між → дозор, без пострілів і руху', () => {
    const g = createGame({
      map: map(['5,2', '5,3', '5,4', '5,5']),
      rng: alwaysHit,
      startingSide: 'alien',
      units: [makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } }), makeUnit({ id: 'a1', side: 'alien', pos: { x: 7, y: 2 } })],
    });
    playAlienTurn(g);
    expect(g.units[1].overwatch).toBe(true);
    expect(g.log.filter((e) => e.type === 'shot')).toHaveLength(0);
    expect(g.log.filter((e) => e.type === 'move')).toHaveLength(0);
  });

  it('AP замало на постріл → рух до видимої цілі', () => {
    const g = createGame({
      map: map(),
      rng: alwaysHit,
      startingSide: 'alien',
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 10, y: 10 } }),
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 3, y: 10 }, ap: 2, maxAp: 2 }),
      ],
    });
    playAlienTurn(g);
    expect(g.log.filter((e) => e.type === 'move')).toHaveLength(2);
    expect(g.log.filter((e) => e.type === 'shot')).toHaveLength(0);
    expect(g.units[1].pos).toEqual({ x: 5, y: 10 });
  });

  it('не діє поза ходом прибульців', () => {
    const g = createGame({
      map: map(),
      rng: alwaysHit,
      units: [makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } })],
    });
    expect(aiStep(g)).toBe(false);
  });

  it('смерть прибульця від дозору під час його руху не ламає aiStep', () => {
    const g = createGame({
      map: map(),
      rng: alwaysHit,
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } }),
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 14, y: 2 }, hp: 3, maxHp: 3 }),
      ],
    });
    setOverwatch(g, 's1');
    endTurn(g);
    let guard = 0;
    while (aiStep(g) && guard++ < 50); // не зациклюється
    expect(guard).toBeLessThan(50);
    expect(aiStep(g)).toBe(false);
  });

  it('повний раунд ШІ + endTurn повертає хід гравцеві (раунд 2, AP відновлені)', () => {
    const g = createGame({
      map: map(),
      rng: alwaysHit,
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 3, y: 3 }, hp: 100, maxHp: 100 }),
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 6, y: 3 } }),
      ],
    });
    endTurn(g);
    playAlienTurn(g);
    endTurn(g);
    expect(g.activeSide).toBe('player');
    expect(g.turn).toBe(2);
    expect(g.units[0].ap).toBe(10);
  });

  it('детермінізм: один сід — однаковий лог раунду ШІ', () => {
    const play = (seed: number) => {
      const g = createGame({
        map: makeTestMap(seed),
        rng: mulberry32(seed + 1),
        startingSide: 'alien',
        units: [
          makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 }, firingAccuracy: 0.7 }),
          makeUnit({ id: 's2', side: 'player', pos: { x: 3, y: 2 }, firingAccuracy: 0.6 }),
          makeUnit({ id: 'a1', side: 'alien', pos: { x: 17, y: 2 } }),
          makeUnit({ id: 'a2', side: 'alien', pos: { x: 17, y: 3 } }),
          makeUnit({ id: 'a3', side: 'alien', pos: { x: 16, y: 2 } }),
        ],
      });
      playAlienTurn(g);
      return JSON.stringify(g.log);
    };
    expect(play(11)).toBe(play(11));
  });

  it('5.1.5 patrol: цілей не видно → рух до зони висадки + дозор (резерв 3 AP)', () => {
    const g = createGame({
      map: map(),
      rng: alwaysHit,
      startingSide: 'alien',
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 18, y: 18 } }), // далеко, невидимий
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 17, y: 2 } }),
      ],
    });
    const steps = playAlienTurn(g, 100, [{ x: 2, y: 2 }]);
    expect(steps).toBe(2); // рух бюджетом 7, потім дозор
    expect(g.log.filter((e) => e.type === 'move')).toHaveLength(7);
    expect(g.units[1].pos).toEqual({ x: 10, y: 2 }); // 17 → 10, до сусіда зони
    expect(g.units[1].overwatch).toBe(true);
    expect(g.units[1].ap).toBe(0);
    expect(aiStep(g, [{ x: 2, y: 2 }])).toBe(false); // дій більше немає
  });

  it('5.1.5 patrol: зона висадки зайнята загоном — шлях у сусіда, після контакту постріл', () => {
    const g = createGame({
      map: map(),
      rng: alwaysHit,
      startingSide: 'alien',
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 }, hp: 100, maxHp: 100 }),
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 17, y: 2 } }),
      ],
    });
    const steps = playAlienTurn(g, 100, [{ x: 2, y: 2 }]);
    expect(g.log.filter((e) => e.type === 'move')).toHaveLength(7); // v2: ціль — сусід зони, не зайнята клітинка
    expect(g.units[1].pos).toEqual({ x: 10, y: 2 });
    const shots = g.log.filter((e) => e.type === 'shot');
    expect(shots).toHaveLength(1); // дистанція 8 ≤ огляду 12 → snap з решти 3 AP
    expect(shots[0].mode).toBe('snap');
    expect(steps).toBe(2);
  });

  it('5.1.5 patrol: AP 3 — руху немає (бюджет 0), лише дозор', () => {
    const g = createGame({
      map: map(),
      rng: alwaysHit,
      startingSide: 'alien',
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 18, y: 18 } }),
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 17, y: 2 }, ap: 3, maxAp: 3 }),
      ],
    });
    const steps = playAlienTurn(g, 100, [{ x: 2, y: 2 }]);
    expect(steps).toBe(1);
    expect(g.log.filter((e) => e.type === 'move')).toHaveLength(0);
    expect(g.units[1].overwatch).toBe(true);
  });
});

// --- П15.3 (ADR-0075): евакуйований — не ціль ШІ (EARS 5) ---
// Евакуйований вилучається з units (combat.ts evacuate) — усі шляхи ШІ
// (visibleEnemies/aiStep) фільтрують лише по state.units, тож він
// природно невидимий; 0 видимих неевакуйованих → patrol (ADR-0022).

describe('П15.3: ШІ і евакуйовані (ADR-0075, EARS 5)', () => {
  it('евакуйований не у visibleEnemies і не ціль пострілів: 0 видимих → patrol до зони висадки', () => {
    const g = createGame({
      map: map(),
      rng: alwaysHit,
      startingSide: 'player',
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } }), // у зоні висадки
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 8, y: 2 } }), // бачив би s1 (дистанція 6)
      ],
      evacZone: [{ x: 2, y: 2 }],
    });
    expect(visibleEnemies(g, 'alien').map((u) => u.id)).toEqual(['s1']); // до евакуації — видима ціль
    evacuate(g, 's1');
    expect(visibleEnemies(g, 'alien')).toEqual([]); // EARS 5: евакуйований невидимий для ШІ
    endTurn(g); // хід прибульців
    const steps = playAlienTurn(g, 100, [{ x: 2, y: 2 }]);
    expect(steps).toBeGreaterThan(0);
    expect(g.log.filter((e) => e.type === 'shot')).toHaveLength(0); // жодного пострілу по евакуйованому
    expect(g.log.filter((e) => e.type === 'move').length).toBeGreaterThan(0); // patrol: рух до зони висадки
  });

  it('повністю евакуйований загін (0 солдатів у units): patrol працює, не падає (ADR-0022)', () => {
    const g = createGame({
      map: map(),
      rng: alwaysHit,
      startingSide: 'player',
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } }),
        makeUnit({ id: 's2', side: 'player', pos: { x: 3, y: 2 } }),
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 8, y: 2 } }),
      ],
      evacZone: SQUAD_SPAWN.map((c) => ({ ...c })),
    });
    evacuate(g, 's1');
    evacuate(g, 's2');
    expect(g.units.filter((u) => u.side === 'player')).toHaveLength(0); // загін повністю евакуйований
    endTurn(g); // хід прибульців
    expect(() => playAlienTurn(g, 100, SQUAD_SPAWN)).not.toThrow(); // patrol при 0 солдатів не падає
    expect(g.log.filter((e) => e.type === 'shot')).toHaveLength(0); // цілей немає — пострілів немає
    expect(g.log.filter((e) => e.type === 'move').length).toBeGreaterThan(0); // patrol до зони висадки
  });
});

// Живі мутанти ai.ts. Характеризаційний еталон: бої «того боку» з усім бестіарієм (рій, око, заклинач, підривник, гончак, голем, Аватар…)
// за сідом, загін діє простим правилом цього файла (а не ботом гравця: зміна ai-bot.ts еталон не ламає), вороги — aiStep.
// Журнал бою відтворний (ADR-0003); відбиток журналу кожного бою — еталон main до Т.450. Навмисна зміна поведінки
// ворогів оновлює еталон тим самим PR з поясненням; невмисна — ловиться тут.
describe('Еталон боїв ворожого ШІ: відбитки журналу', () => {
  function heartWon(): Party {
    const p = createParty(42);
    p.research.completed.push('gate-key');
    p.geo.minute = 600;
    p.campaign.threat = 30;
    completeGate(p, 'перемога');
    enterSecondGoal(p);
    for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
    p.geo.minute = 6000;
    completeHeart(p, 'перемога');
    enterThirdGoal(p);
    return p;
  }

  function squad(n: number) {
    return ['Іван', 'Олена', 'Тарас', 'Марко', 'Ліна'].slice(0, n).map((name, i) => makeSoldier('s' + (i + 1), name));
  }

  function fnv(s: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(16).padStart(8, '0');
  }

  // Хід загону: кожен живий боєць б'є найближчого видимого ворога «прицільним»/«швидким», доки стріляється; решта AP — дозор.
  // Бійці не рухаються — вороги підходять самі, тож задіяні підхід, укриття, відступ поранених і обхід.
  function playerTurn(st: GameState, shoot: boolean): void {
    for (const u of st.units) {
      if (!u.alive || u.side !== 'player') continue;
      if (shoot) {
        for (const mode of ['aimed', 'snap'] as const) {
          const seen = seenEnemies(st, 'player')
            .filter((e) => e.alive)
            .sort((a, b) => distance(u.pos, a.pos) - distance(u.pos, b.pos) || a.id.localeCompare(b.id));
          for (const t of seen) {
            try {
              resolveAttack(st, u.id, t.id, mode);
              break;
            } catch {
              /* не досягає — наступна ціль */
            }
          }
        }
      }
      try {
        setOverwatch(st, u.id);
      } catch {
        /* без AP чи зброї дозору */
      }
    }
  }

  function play(st: GameState, patrol: Vec2[], turns: number, shoot: boolean): string {
    for (let t = 0; t < turns && missionOutcome(st) === 'триває'; t++) {
      playerTurn(st, shoot);
      endTurn(st);
      let guard = 0;
      while (guard++ < 200 && aiStep(st, patrol));
      expect(guard).toBeLessThan(200);
      if (missionOutcome(st) !== 'триває') break;
      endTurn(st);
    }
    return fnv(JSON.stringify(st.log)) + ':' + st.log.length;
  }

  const TURNS = 8;

  describe('Т.450: поведінка ворогів — еталон журналу боїв «того боку»', () => {
    it('вилазки за різних хвилин, загрози й складу загону', () => {
      const out: string[] = [];
      for (let i = 0; i < 12; i++) {
        const p = heartWon();
        p.geo.minute = 6000 + i * 97;
        p.campaign.threat = (i * 37) % 100;
        const sq = squad(3 + (i % 3));
        const m = createSortieMission(p, { squad: sq });
        out.push(
          play(
            m.state,
            sq.map((u) => ({ ...u.pos })),
            TURNS,
            i % 4 !== 3
          )
        );
      }
      expect(out).toEqual(SORTIES);
    });

    it('фінал «джерело Голосу» — Аватар і супровід', () => {
      const out: string[] = [];
      for (let i = 0; i < 4; i++) {
        const p = heartWon();
        for (let k = 0; k < 3; k++) completeSortie(p, 'перемога', 3);
        p.geo.minute += 200 + i * 61;
        p.campaign.threat = 20 + i * 20;
        const sq = squad(4 + (i % 2));
        const m = createFinaleMission(p, { squad: sq });
        out.push(
          play(
            m.state,
            sq.map((u) => ({ ...u.pos })),
            TURNS,
            true
          )
        );
      }
      expect(out).toEqual(FINALES);
    });
  });

  describe('Т.450: сектори трутнів (swarmSpot)', () => {
    // Поворот напрямку на n кроків по 45° від +x до +y (кут — незалежно від порядку DIRS8 у ai.ts).
    const turn = (d: Vec2, n: number): Vec2 => {
      const a = Math.atan2(d.y, d.x) + (n * Math.PI) / 4;
      return { x: Math.round(Math.cos(a)) + 0, y: Math.round(Math.sin(a)) + 0 };
    };
    it('трутень k — на кільці SWARM_RING у напрямку від цілі до ведучого, повернутому на SWARM_SECTORS[k] × 45°', () => {
      const target = { x: 10, y: 10 };
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          if (dx === 0 && dy === 0) continue;
          const lead = { x: target.x + dx * 4, y: target.y + dy * 2 };
          const dir = { x: dx, y: dy };
          for (let k = 0; k < 6; k++) {
            const steps = k < SWARM_SECTORS.length ? SWARM_SECTORS[k] : k * 3;
            const d = turn(dir, steps);
            expect(swarmSpot(target, lead, k), `${dx},${dy} k=${k}`).toEqual({
              x: target.x + d.x * SWARM_RING,
              y: target.y + d.y * SWARM_RING,
            });
          }
        }
      // ведучий на цілі — напрямок +x
      expect(swarmSpot(target, target, 0)).toEqual({ x: target.x + SWARM_RING, y: target.y });
    });
  });

  // Вільні клітинки (без стін, води й юнітів) у порядку обходу мапи на відстані [lo, hi] від c.
  function freeNear(st: GameState, c: Vec2, lo: number, hi: number): Vec2[] {
    const out: Vec2[] = [];
    for (let y = 0; y < st.map.height; y++)
      for (let x = 0; x < st.map.width; x++) {
        const p = { x, y };
        const d = distance(p, c);
        if (d >= lo && d <= hi && !isImpassable(st.map, p) && !unitAt(st, p) && !st.map.barrels?.has(x + ',' + y)) out.push(p);
      }
    return out;
  }

  interface Variant {
    only?: readonly EnemyKind[]; // лишити ворогів лише цих типів
    close?: boolean; // загін — упритул до зони ворогів (відхід ока, відступ, рій навколо цілі)
    ambush?: boolean; // усі вороги — у засідці (п26.4)
    barrels?: boolean; // бочки «Промзони» між загоном і ворогами
    cover?: false; // бій без укриттів (п20.3)
    queen?: boolean; // королева — до складу
    wounded?: boolean; // бійці з HP 40 % (гончак іде під дозор до пораненого, п26.2)
    barrelCross?: boolean; // двоє бійців обабіч бочки (хрест вибуху накриває обох, п26.4)
  }

  // Перша трійка вільних клітинок (x − 1, y), (x, y), (x + 1, y) від (12, 12) і далі по мапі.
  function triple(st: GameState): Vec2 | null {
    for (const c of freeNear(st, { x: 12, y: 12 }, 0, 10)) {
      const l = { x: c.x - 1, y: c.y };
      const r = { x: c.x + 1, y: c.y };
      if ([l, r].every((q) => freeNear(st, q, 0, 0).length === 1)) return c;
    }
    return null;
  }

  function variant(i: number, v: Variant): string {
    const p = heartWon();
    p.geo.minute = 6000 + i * 131;
    p.campaign.threat = (i * 29) % 100;
    const sq = squad(3 + (i % 3));
    const st = createSortieMission(p, { squad: sq }).state;
    delete st.traps; // п83.5: поведінку ворогів пастки не міняють, а загін «упритул» помітив би їх подією журналу
    if (v.only) {
      st.units = st.units.filter((u) => u.side === 'player' || v.only!.includes((u.kind ?? 'demon') as EnemyKind));
      // типу немає в складі за цим сідом — по одному на вільних клітинках зони ворогів
      for (const [k, kind] of v.only.entries())
        if (!st.units.some((u) => (u.kind ?? 'demon') === kind))
          st.units.push(makeEnemy(kind, 't450-' + kind, k, freeNear(st, { x: 17, y: 17 }, 0, 2)[0], 11 + i));
    }
    if (v.close) {
      const near = freeNear(st, { x: 17, y: 17 }, 3, 4);
      for (const [k, u] of st.units.filter((x) => x.side === 'player').entries()) if (near[k * 3]) u.pos = near[k * 3];
    }
    if (v.ambush) for (const u of st.units) if (u.side === 'alien') u.ambush = true;
    if (v.barrels) {
      const cells = freeNear(st, { x: 9, y: 9 }, 0, 6).filter((_, k) => k % 5 === 0);
      st.map = { ...st.map, barrels: new Set(cells.map((c) => c.x + ',' + c.y)) };
    }
    if (v.cover === false) delete st.cover;
    if (v.wounded) for (const u of st.units) if (u.side === 'player') u.hp = Math.floor(u.maxHp * 0.4);
    if (v.barrelCross) {
      const players = st.units.filter((u) => u.side === 'player');
      const c = triple(st)!;
      players[0].pos = { x: c.x - 1, y: c.y };
      players[1].pos = { x: c.x + 1, y: c.y };
      st.map = { ...st.map, barrels: new Set([c.x + ',' + c.y]) };
    }
    if (v.queen) {
      const spot = freeNear(st, { x: 17, y: 17 }, 0, 2)[0];
      st.units.push(makeEnemy('queen', 'queen-t450', 0, spot, 7));
    }
    const patrol = st.units.filter((u) => u.side === 'player').map((u) => ({ ...u.pos }));
    return play(st, patrol, TURNS, i % 2 === 0);
  }

  describe('Т.450: поведінка окремих типів — еталон журналу', () => {
    // Модифікатор діє не на кожному з чотирьох сідів (око впритул гине першим пострілом, бійці з повним HP — поза
    // порогом гончака), тож відбитки варіантів частково збігаються; повний збіг усіх чотирьох — дубль, такий прибрано.
    const kinds: [string, Variant][] = [
      ['око', { only: ['eye'] }],
      ['око впритул', { only: ['eye'], close: true }],
      ['око без укриттів', { only: ['eye'], close: true, cover: false }],
      ['заклинач', { only: ['caster'] }],
      ['заклинач з големом', { only: ['caster', 'golem'], close: true }],
      ['рій', { only: ['swarm'] }],
      ['рій впритул', { only: ['swarm'], close: true }],
      ['підривник', { only: ['bomber', 'demon'] }],
      ['гончак і демон впритул', { only: ['hound', 'demon'], close: true }],
      ['привид', { only: ['shadow', 'golem'] }],
      ['засідка', { ambush: true }],
      ['засідка впритул', { ambush: true, close: true }],
      ['бочки', { barrels: true }],
      ['без укриттів', { cover: false, close: true }],
      ['королева', { queen: true, only: ['demon'] }],
      ['гончак', { only: ['hound'] }],
      ['гончак до поранених', { only: ['hound'], wounded: true }],
      ['заклинач впритул', { only: ['caster'], close: true }],
      ['заклинач до поранених', { only: ['caster', 'demon'], wounded: true }],
      ['бочка між бійцями', { barrelCross: true }],
      ['бочка між бійцями: демон, голем, око, рій', { barrelCross: true, only: ['demon', 'golem', 'eye', 'swarm'] }],
      ['бочка між бійцями: гончак, підривник, заклинач', { barrelCross: true, only: ['hound', 'bomber', 'caster'] }],
    ];
    it.each(kinds)('%s', (name, v) => {
      const out = [0, 1, 2, 3].map((i) => variant(i, v));
      expect(out).toEqual(VARIANTS[name]);
    });
  });

  // Еталони — main до Т.450 (b087d11).
  const SORTIES: string[] = [
    'e1b2f4ec:165',
    '9d85fe0a:148',
    '41133240:191',
    'a01b6eda:176',
    'ad0182ba:124',
    '2c385c1f:205',
    '0d3b4556:135',
    '375b40ba:178',
    '940f6f25:290',
    '686bb8d1:134',
    'acfd60a9:111',
    '21b335ce:135',
  ];
  // п63.3 (Т.616, ADR-0323 п. 21): Мерехтун у пулі вилазок із загрози 36 — відбитки SORTIES, FINALES і VARIANTS оновлено явно
  // п70.3 (Т.668, ADR-0333 п. 13): Ткач у пулі вилазок із загрози 24 — SORTIES, FINALES і VARIANTS оновлено явно
  // п73.5 (Т.696, ADR-0343): біля Аватара 7 супровідників — FINALES оновлено явно
  // п90.4 (Т.842, ADR-0379): Погляд Розриву в грі — варіанти із заклиначем, одна вилазка й три фінали; решта байт у байт та сама
  const VARIANTS: Record<string, string[]> = {
    око: ['5a2c86ae:23', '89cb4efa:57', 'c34e0e02:26', '2115bca9:12'],
    'око впритул': ['beb5ec3b:6', '271f3b9a:39', '987e3ad6:9', '28b7774b:28'],
    'око без укриттів': ['beb5ec3b:6', '58a3facf:43', '987e3ad6:9', '3dddc66d:8'],
    заклинач: ['773d5729:45', '36397475:97', '4bee0784:54', '5618027e:33'],
    'заклинач з големом': ['6f25fa50:23', 'e5b01c1e:93', '3e97fbf5:75', '979a850a:40'],
    рій: ['41307cbe:24', '88cc50af:16', '0ee263c4:45', '2fca769f:7'],
    'рій впритул': ['f60e6ded:6', '4a85f0cb:9', '73c0716a:11', '37f801c3:38'],
    підривник: ['ad67749c:38', '4f483d04:108', '6904a923:42', '73d3c2ba:40'],
    'гончак і демон впритул': ['7f6de745:26', '71f7d3e3:94', '3765564f:31', 'b50a2a89:45'],
    привид: ['07447e92:107', '67fa6fd9:105', '95fadb65:99', 'a16ba5be:63'],
    засідка: ['bef2f9e5:64', 'dd48a5f5:72', 'e272fbd5:104', 'bef2f9e5:64'],
    'засідка впритул': ['bfc8d841:72', '0aad4535:86', 'a5c49e39:153', '30f27c04:73'],
    бочки: ['9a6688c8:153', '058205d4:218', '87b0abb9:179', 'c0677013:124'],
    'без укриттів': ['3c0c661e:43', '4c94bd38:94', '9054fb18:206', 'e7504cc8:43'],
    королева: ['31449a4f:61', 'e2f79a02:119', '3a1da0ae:77', '333497ca:58'],
    гончак: ['2155656d:69', '56670e3f:131', '4ad1176e:49', '1e6eea09:88'],
    'гончак до поранених': ['2155656d:69', '665ab3d4:102', '4ad1176e:49', 'ab276c31:68'],
    'заклинач впритул': ['784c7f9e:6', 'cde3a573:22', 'f4b5393e:9', '5fb1be83:18'],
    'заклинач до поранених': ['952c3883:44', '6458ddf8:118', 'cbe09700:82', '162df8c8:44'],
    'бочка між бійцями': ['3db27e99:164', '3186e42a:166', '0505301c:242', 'c2f77fef:168'],
    'бочка між бійцями: демон, голем, око, рій': ['2553e33f:94', 'aacba143:127', 'de52514b:217', '7dc8f10c:110'],
    'бочка між бійцями: гончак, підривник, заклинач': ['e4fbbf5f:136', 'b2a7fd41:175', '6c5f2e28:122', '3d836c17:140'],
  };
  // п88.2 (Т.829, ADR-0376): біля Аватара 10 супровідників (п87.2 — 9) — оновлено
  const FINALES: string[] = ['13fbe4ce:381', '64957bf4:261', 'e0ba4fd7:349', '77427d72:257'];
});
