// Т.218 (відгук власника 27.11.2026): HP юнітів після останньої пачки подій бою, перетвореної
// в анімації (`animsFromEvents`), — HP «до» наступної пачки. Ключ — стан бою: нова місія —
// новий стан, знімка ще немає (перша пачка відновлює HP назад від стану після неї).
import type { GameState } from '../core/combat';
import { hpSnapshot, veiledSnapshot } from '../core/render-core';

const lastHp = new WeakMap<GameState, Map<string, number>>();

// Повертає знімок до пачки (або undefined) і запам'ятовує стан після неї.
export function takeHpBefore(state: GameState): Map<string, number> | undefined {
  const before = lastHp.get(state);
  lastHp.set(state, hpSnapshot(state.units));
  return before;
}

// п31.6 (Т.331; 284 (а)): нерозкриті привиди після останньої пачки — `veiled` наступної (хід привида, що розкрився
// в пачці, не видає шлях, пройдений невидимим). Перша пачка бою — undefined: animsFromEvents рахує з самої пачки.
const lastVeiled = new WeakMap<GameState, Set<string>>();
export function takeVeiledBefore(state: GameState): Set<string> | undefined {
  const before = lastVeiled.get(state);
  lastVeiled.set(state, veiledSnapshot(state.units));
  return before;
}

// аудит PR #677: знімок до першої пачки бою — з першого кадру місії (інакше перша пачка вгадує з самої пачки й пропускає
// привида, що вистрілив уже впритул, без події unveil). Наявного знімка не міняє.
export function noteVeiledStart(state: GameState): void {
  if (!lastVeiled.has(state)) lastVeiled.set(state, veiledSnapshot(state.units));
}
