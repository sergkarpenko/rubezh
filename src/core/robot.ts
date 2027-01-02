// src/core/robot.ts
// ADR-0381 (Фаза 91): «Борсук» — наземний робот загону. Тут — перемикач, юніт, клітинка старту, склад до бою й після нього.
// Правила бою — там само, де й для решти юнітів (combat.ts, mission.ts): робот — юніт сторони загону з прапорцями `turret`
// (машина поза ростером, не боєць) і `robot` (їздить). ADR-0002: без DOM; ADR-0003: без RNG.

import { RIFLE, isFighter, makeUnit, unitAt, type GameState, type Unit, type Vec2 } from './combat';
import { openCells } from './map';
import type { MissionOutcome } from './mission';
import type { WorkshopState } from './workshop';

// п. 37: увімкнено п91.4 (Т.850) разом із ботом, «Авто» й виміром балансу. Вимкнений — «Кузня» робота не робить (`itemUnlocked`),
// тож і в бій узяти нікого.
export const ROBOT_IN_PLAY: boolean = true;

// п. 14 (вибір власника «12 HP, 10 AP»): числа турелі поста I; пост II бази на робота не діє.
export const ROBOT_ID = 'robot';
const ROBOT_HP = 12;
const ROBOT_AP = 10;
const ROBOT_ACCURACY = 0.6;

export function makeRobot(pos: Vec2): Unit {
  return makeUnit({
    id: ROBOT_ID,
    side: 'player',
    name: 'Борсук',
    pos: { ...pos },
    hp: ROBOT_HP,
    maxHp: ROBOT_HP,
    ap: ROBOT_AP,
    maxAp: ROBOT_AP,
    firingAccuracy: ROBOT_ACCURACY,
    weapon: RIFLE,
    turret: true,
    robot: true,
  });
}

// п. 19: робот стає останнім — найближча до першого бійця вільна клітинка без пастки: обхід у ширину крізь юнітів, сусіди
// +x, −x, +y, −y. Бійці, вороги, пастки й зона висадки — ті самі, що й без нього.
export function landRobot(state: GameState): void {
  const first = state.units.find(isFighter);
  const cells = first === undefined ? [] : [...openCells(state.map, first.pos)];
  const pos = cells
    .map((k) => k.split(',').map(Number))
    .map(([x, y]) => ({ x, y }))
    .find((c) => !unitAt(state, c) && !state.traps?.some((t) => t.pos.x === c.x && t.pos.y === c.y));
  if (pos === undefined) throw new Error('Немає клітинки для робота');
  state.units.push(makeRobot(pos));
}

// п. 16: узяти робота зі складу на бій — після створення місії, щоб відмова місії складу не зачепила.
export function takeRobot(workshop: WorkshopState): void {
  if (workshop.store.robot <= 0) throw new Error('Робота немає на складі');
  workshop.store.robot -= 1;
}

// п. 25, 31: що з роботом після бою — для складу й рядка підсумку; undefined — у бою його не було. Вийшов сам — на складі за
// будь-якого підсумку; живий на полі — лише за перемоги (де б не стояв).
export type RobotFate = 'stock' | 'lost';
type BattleEnd = Exclude<MissionOutcome, 'триває'>;
export function robotFate(state: Pick<GameState, 'units' | 'robotOut'>, outcome: BattleEnd): RobotFate | undefined {
  if (state.robotOut) return 'stock';
  const robot = state.units.find((u) => u.robot);
  if (robot === undefined) return undefined;
  return robot.alive && outcome === 'перемога' ? 'stock' : 'lost';
}

// Розрахунок робота після бою — раз, поруч із applyMissionResult: уцілілий вертається на склад цілим (ремонту немає).
export function settleRobot(
  workshop: WorkshopState,
  state: Pick<GameState, 'units' | 'robotOut'>,
  outcome: BattleEnd
): RobotFate | undefined {
  const fate = robotFate(state, outcome);
  if (fate === 'stock') workshop.store.robot += 1;
  if (fate === 'lost') workshop.log.push({ type: 'robot_lost' });
  return fate;
}
