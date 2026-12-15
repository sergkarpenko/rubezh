// src/core/ai-scout.test.ts — п26.3 (ADR-0215; ADR-0213 п. 12–13, EARS 4): розвідка «Авто» —
// вихід з тупика «розминулись» без «Позиції» і патруль «Позиції» після тихих ходів; бот партії
// (без scout) — як до п26.3.

import { describe, expect, it } from 'vitest';
import { createGame, endTurn, makeUnit, OVERWATCH_AP_COST, type GameState, type Unit } from './combat';
import { autoBattle, botTurn, DemoSteps, PATROL_QUIET_TURNS, type HoldMode } from './ai-bot';
import { createGeoGame } from './geo';
import { REGION_IDS } from './regions';
import { createIncidentMission, makeSoldier } from './mission';
import type { IncidentsState } from './incidents';

const open = { width: 20, height: 20, blocked: new Set<string>() };
// ворог за оглядом (12): відстань 19 — бійця не видно жодній стороні
const far = (): Unit[] => [
  makeUnit({ id: 's1', side: 'player', pos: { x: 19, y: 19 } }),
  makeUnit({ id: 'a1', side: 'alien', pos: { x: 0, y: 0 } }),
];
const game = (extra: Partial<Parameters<typeof createGame>[0]> = {}): GameState =>
  createGame({ map: open, units: far(), enemyZone: [{ x: 0, y: 0 }], evacZone: [{ x: 19, y: 19 }], ...extra });

// Свій хід бота і порожній хід ворога (ворог стоїть — його ШІ тут не перевіряємо).
function round(st: GameState, hold: HoldMode, scout: boolean): void {
  botTurn(st, undefined, hold, scout);
  endTurn(st);
}
const moves = (st: GameState): number => st.log.filter((e) => e.type === 'move' && e.unitId === 's1').length;

describe('п26.3: патруль «Позиції» (кандидат ADR-0213 п. 12 — 3 своїх ходи без контакту)', () => {
  it('перші 3 ходи — дозор на місці; 4-й — хід до зони ворогів з AP на дозор, далі дозор', () => {
    const st = game();
    for (let i = 0; i < PATROL_QUIET_TURNS; i++) round(st, 'cover', true);
    expect(moves(st)).toBe(0);
    expect(st.log.filter((e) => e.type === 'overwatch').length).toBe(PATROL_QUIET_TURNS);
    const before = { ...st.units[0].pos };
    botTurn(st, undefined, 'cover', true);
    const s1 = st.units[0];
    expect(moves(st)).toBeGreaterThan(0); // подія move — на кожну клітинку шляху
    expect(s1.pos.x + s1.pos.y).toBeLessThan(before.x + before.y); // ближче до (0, 0)
    expect(s1.overwatch).toBe(true); // AP на дозор лишено
    expect(s1.ap).toBeLessThan(OVERWATCH_AP_COST + 1);
  });

  it('без розвідки (бот партії) — дозор на місці щоходу, як до п26.3', () => {
    const st = game();
    for (let i = 0; i < 6; i++) round(st, 'cover', false);
    expect(moves(st)).toBe(0);
    expect(st.units[0].pos).toEqual({ x: 19, y: 19 });
  });

  it('штурм бази (homeZone) — патруля немає: дозор на місці й після 6 тихих ходів', () => {
    const st = game({ homeZone: [{ x: 19, y: 19 }] });
    for (let i = 0; i < 6; i++) round(st, 'cover', true);
    expect(moves(st)).toBe(0);
  });

  it('штурм з вимкненою «Позицією» — «Авто» як у місії: хід до зони ворогів', () => {
    const st = game({ homeZone: [{ x: 19, y: 19 }] });
    round(st, false, true);
    expect(moves(st)).toBeGreaterThan(0);
    const old = game({ homeZone: [{ x: 19, y: 19 }] });
    round(old, false, false); // бот партії у штурмі — дозор на місці (ADR-0212 п. 1)
    expect(moves(old)).toBe(0);
  });
});

describe('п26.3: вихід з тупика «розминулись» без «Позиції»', () => {
  it('дійшов до зони ворогів і нікого не бачить — до зони висадки (без розвідки — лишається там)', () => {
    const near = (): Unit[] => [
      makeUnit({ id: 's1', side: 'player', pos: { x: 1, y: 1 } }),
      makeUnit({ id: 'a1', side: 'alien', pos: { x: 19, y: 19 } }),
    ];
    const zones = { enemyZone: [{ x: 0, y: 0 }], evacZone: [{ x: 19, y: 18 }] };
    const st = createGame({ map: open, units: near(), ...zones });
    round(st, false, true);
    expect(st.units[0].pos.x + st.units[0].pos.y).toBeGreaterThan(2); // пішов від зони ворогів до зони висадки
    const old = createGame({ map: open, units: near(), ...zones });
    round(old, false, false);
    expect(old.units[0].pos.x + old.units[0].pos.y).toBeLessThanOrEqual(2); // як на main: кружляє біля зони ворогів
  });
});

// Голі бої, що на `main` стояли до межі 240 півходів (таблиця ADR-0214 «Контекст»): сід 11 без дозору,
// сід 122 у дозорі з укриттям; загроза 0, зачистка (якір прибрано), загін із трьох.
function naked(seed: number, kind: 'зачистка' | 'порятунок' = 'зачистка') {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  const incidents: IncidentsState = {
    list: [
      {
        id: 'i' + seed,
        type: kind === 'порятунок' ? 'порятунок' : 'якір',
        region: REGION_IDS[seed % 4],
        pos: { x: 0, y: 0 },
        spawnedAt: 0,
        expiresAt: 720,
      },
    ],
    nextId: seed + 1,
    day: 1,
  };
  const squad = Array.from({ length: 3 }, (_, i) => makeSoldier('s' + (i + 1), 'Боєць ' + (i + 1)));
  const m = createIncidentMission(geo, incidents, 'i' + seed, { squad, threat: 0 });
  if (kind === 'зачистка') {
    m.state.units = m.state.units.filter((u) => !u.anchor);
    delete m.state.objective;
    delete m.state.enemyZone;
  }
  return m.state;
}

describe('п26.3: голі бої тупиків main — «Авто» (DemoSteps) доводить до результату', () => {
  for (const [seed, hold] of [
    [11, false],
    [122, 'cover'],
  ] as const) {
    it(`сід ${seed}, «Позиція» ${hold ? 'увімкнена' : 'вимкнена'}`, () => {
      expect(autoBattle(naked(seed), 240, undefined, hold).outcome).toBe('триває'); // бот без розвідки — тупик, як на main
      const st = naked(seed);
      const drv = new DemoSteps(240, hold);
      for (let r = drv.step(st); !r.over; r = drv.step(st));
      expect(drv.halfTurnsDone).toBeLessThan(240);
      expect(['перемога', 'поразка']).toContain(autoBattle(naked(seed), 240, undefined, hold, true).outcome);
    });
  }
});

describe('п26.3 (аудит PR #583): «Порятунок» з «Позицією» — супровід цивільних, а не дозор у зоні евакуації', () => {
  // п37.2 (ADR-0273, 251 (б)): бійці більше не займають точку евакуації — і бот без розвідки з дозором доводить бій до кінця
  it('сід 1, загроза 0: бот партії з дозором і «Авто» з «Позицією» — результат до межі (до п37.2 бот — тупик)', () => {
    expect(autoBattle(naked(1, 'порятунок'), 240, undefined, 'cover').halfTurns).toBeLessThan(240);
    const st = naked(1, 'порятунок');
    const drv = new DemoSteps(240, 'cover');
    for (let r = drv.step(st); !r.over; r = drv.step(st));
    expect(drv.halfTurnsDone).toBeLessThan(240);
  });
});

describe("п26.3: DemoSteps з «Позицією» = autoBattle(…, 'cover', true) байт-у-байт", () => {
  for (const seed of [3, 122]) {
    it(`сід ${seed}`, () => {
      const a = naked(seed);
      const b = naked(seed);
      const res = autoBattle(a, 240, undefined, 'cover', true);
      const drv = new DemoSteps(240, 'cover');
      for (let r = drv.step(b); !r.over; r = drv.step(b));
      expect(JSON.stringify(b.log)).toBe(JSON.stringify(a.log));
      expect(drv.halfTurnsDone).toBe(res.halfTurns);
    });
  }
});
