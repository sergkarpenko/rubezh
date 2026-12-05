// Т.319 (#643; аудит PR #586 А9, PR #620): граната і снаряд «Грому» бота загону зважають на ланцюг бочок —
// свій у хресті бочки, яку зачепить вибух, забороняє цей епіцентр (як постріл по бочці, barrelStep).
import { describe, expect, it } from 'vitest';
import { blastChainZone, createGame, makeUnit, type GameMap, type GameState, type RNG, type Unit, type Vec2 } from './combat';
import { botTurn } from './ai-bot';
import { makeEnemy } from './enemies';
import { LAUNCHER } from './weapons';

const minRoll: RNG = () => 0;
const at = (x: number, y: number): Vec2 => ({ x, y });
const op = (id: string, pos: Vec2, extra: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, ...extra });
// бочка — і в `low` (пів-укриття, не проходиться), як на мапі «Промзони»
const barrelMap = (cells: string[]): GameMap => ({
  width: 20,
  height: 20,
  blocked: new Set(),
  barrels: new Set(cells),
  low: new Set(cells),
});
const battle = (units: Unit[], map: GameMap): GameState => createGame({ map, units, rng: minRoll, startingSide: 'player' });
const center = (st: GameState, id: string): Vec2 | null => {
  const ev = st.log.find((e) => e.type === 'grenade' && e.unitId === id);
  return ev && ev.type === 'grenade' ? ev.center : null;
};
const k = (p: Vec2): string => p.x + ',' + p.y;

describe('Т.319 (#643): граната і снаряд бота з ланцюгом бочок', () => {
  it('blastChainZone — хрест епіцентра і хрести всіх бочок ланцюга', () => {
    const zone = new Set(blastChainZone(barrelMap(['8,4', '8,3']), at(8, 5)).map(k));
    for (const c of ['8,5', '8,4', '7,5', '9,5', '8,6', '7,4', '9,4', '8,3', '7,3', '9,3', '8,2']) expect(zone.has(c)).toBe(true);
    expect(zone.size).toBe(11);
    expect(blastChainZone(barrelMap([]), at(8, 5))).toHaveLength(5);
  });

  it('граната: свій у хресті бочки, яку зачепить вибух, — інший епіцентр', () => {
    const s = op('s', at(2, 5));
    const st = battle(
      [s, op('mate', at(5, 4)), makeEnemy('demon', 'a', 0, at(6, 5)), makeEnemy('demon', 'b', 1, at(7, 5))],
      barrelMap(['6,4'])
    );
    st.items = { s: { medkit: false, grenade: true }, mate: { medkit: false, grenade: false } };
    botTurn(st);
    expect(center(st, 's')).toEqual(at(7, 5)); // (6, 5) зачепив би бочку (6, 4), а її хрест — свого (5, 4)
  });

  it('снаряд «Грому»: свій у хресті бочки — снаряд туди, де ланцюг своїх не дістане', () => {
    const g = op('g', at(2, 5), { weapon: LAUNCHER });
    const st = battle(
      [
        g,
        op('mate', at(7, 4)),
        makeEnemy('demon', 'a', 0, at(8, 5)),
        makeEnemy('demon', 'b', 1, at(9, 5)),
        makeEnemy('demon', 'c', 2, at(8, 9)),
      ],
      barrelMap(['8,4'])
    );
    st.items = { g: { medkit: false, grenade: false }, mate: { medkit: false, grenade: false } };
    botTurn(st);
    expect(center(st, 'g')).toEqual(at(9, 5)); // (8, 5) зачепив би бочку (8, 4) зі своїм (7, 4); у хресті (9, 5) — та сама пара
  });
});
