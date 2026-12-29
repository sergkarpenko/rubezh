// src/core/loot.ts
// п75.3 (Т.722; ADR-0352 п. 5, 18, 22): дії бійця з виробами зі здобичі — «Тенета» і «Стрибок». Решта виробів діє сама
// в `combat.ts` («Отрута рою», «Вибухова суміш», «Плащ тіні», «Руна оберегу»). Кожна дія — раз за бій, без RNG;
// порушення — throw, стан не змінюється.

import {
  GRENADE_AP_COST,
  GRENADE_RANGE,
  WEB_TURNS,
  distance,
  getUnit,
  hasTerrainLine,
  isImpassable,
  isInside,
  noteRifts,
  requireActive,
  sideSees,
  spotTraps,
  springTrap,
  unitAt,
  unitItems,
  webCells,
  type GameState,
  type Unit,
  type UnitItems,
  type Vec2,
} from './combat';
import { BLINK_AP, BLINK_RANGE } from './enemies';
import { RuleError } from './rules';

// Боєць у свій хід із виробом id, якого ще не вжито в цьому бою, і з AP на дію.
function requireLoot(state: GameState, unitId: string, id: 'web' | 'blink', ap: number): { u: Unit; items: UnitItems } {
  const u = getUnit(state, unitId);
  requireActive(state, u);
  const items = unitItems(state, u.id);
  if (items?.loot !== id) throw new Error('Виробу немає у юніта: ' + id + ', ' + u.id);
  if (items.lootUsed) throw new RuleError(`${id}.used`);
  if (u.ap < ap) throw new RuleError(id === 'web' ? 'throw.ap' : 'blink.ap');
  return { u, items };
}

/**
 * «Тенета» бійця: AP, дальність і лінія кидка гранати; сітка 3 × 3 (без стін) на WEB_TURNS ходів ворогів — хто починає
 * в ній хід, має −WEB_AP (`webCatch`). Дозору не провокує. Повертає клітинки сітки.
 */
export function throwWeb(state: GameState, unitId: string, center: Vec2): Vec2[] {
  const { u, items } = requireLoot(state, unitId, 'web', GRENADE_AP_COST);
  if (!isInside(state.map, center)) throw new RuleError('throw.outside');
  if (distance(u.pos, center) > GRENADE_RANGE) throw new RuleError('throw.range');
  if (!hasTerrainLine(state, u.pos, center)) throw new RuleError('throw.los');
  const cells = webCells(state.map, center);
  u.ap -= GRENADE_AP_COST;
  items.lootUsed = true;
  state.webs = [...(state.webs ?? []), { cells, left: WEB_TURNS, by: u.id, side: 'player' }];
  state.log.push({ type: 'web', unitId: u.id, center: { ...center }, cells: cells.map((c) => ({ ...c })), own: true });
  return cells;
}

/**
 * «Стрибок» бійця (правило Мерехтуна, ADR-0323 п. 2, 9, 10): вільна прохідна клітинка не далі BLINK_RANGE (Чебишев),
 * крізь стіни й юнітів. Перенесення — не рух для дозору: він не стріляє. Клітинку мусить бачити загін (рішення власника п75.3) —
 * ця відмова раніше за «зайнята», щоб туман не видавав ворога. Невидимого привида на видимій клітинці «зайнята» видає:
 * стати туди справді не можна; підсвітка п75.4 такої клітинки вирізати не має. Непомічену «Пастку Розриву» туман теж не
 * видає: стрибок відбувається, і вона вибухає (ADR-0368 п. 28).
 */
export function useBlink(state: GameState, unitId: string, to: Vec2): void {
  const { u, items } = requireLoot(state, unitId, 'blink', BLINK_AP);
  if (!isInside(state.map, to)) throw new RuleError('blink.outside');
  if (distance(u.pos, to) > BLINK_RANGE) throw new RuleError('blink.range', { n: BLINK_RANGE });
  if (!sideSees(state, u.side, to)) throw new RuleError('blink.unseen');
  if (isImpassable(state.map, to)) throw new RuleError('blink.blocked');
  if (unitAt(state, to)) throw new RuleError('blink.occupied');
  const from = { ...u.pos };
  u.pos = { ...to };
  u.ap -= BLINK_AP;
  items.lootUsed = true;
  state.log.push({ type: 'blink', unitId: u.id, from, to: { ...to }, own: true });
  springTrap(state, u); // ADR-0368 п. 28: на пастку — вибух
  spotTraps(state, u.side, [u]); // п. 28, 31: для пасток «Стрибок» — теж рух, помічає той, хто став
  noteRifts(state); // ADR-0371 п. 19
}
