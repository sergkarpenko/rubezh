// Т.319 (#642, аудит PR #585): підкріплення — ⚑ і журнал збігаються з фактичною появою.
import { describe, expect, it } from 'vitest';
import {
  RIFLE,
  createGame,
  endTurn,
  makeUnit,
  mulberry32,
  pendingRiftSpots,
  reinforceSpots,
  type GameMap,
  type GameState,
  type ReinforceRule,
  type Vec2,
} from './combat';

const openMap = (): GameMap => ({ width: 20, height: 20, blocked: new Set() });
const soldier = (pos: Vec2) => makeUnit({ id: 's1', side: 'player', name: 'Іван', pos, firingAccuracy: 0.6, weapon: RIFLE });
const alien = (id: string, pos: Vec2) => makeUnit({ id, side: 'alien', name: 'Демон ' + id, pos, firingAccuracy: 0.5, weapon: RIFLE });

function rule(picks: Vec2[][], count = 2): ReinforceRule {
  let i = 0;
  return {
    count,
    warnAfter: 1,
    turns: 0,
    done: false,
    pick: () => picks[Math.min(i++, picks.length - 1)].map((c) => ({ ...c })),
    make: (k, pos) => alien('r' + k, pos),
  };
}

function game(units = [soldier({ x: 10, y: 10 }), alien('a1', { x: 15, y: 15 })]): GameState {
  return createGame({ map: openMap(), units, rng: mulberry32(7), startingSide: 'player' });
}

// хід загону + хід ворогів
const round = (st: GameState): void => {
  endTurn(st);
  endTurn(st);
};

describe('Т.319 (#642): підкріплення', () => {
  it('клітинок розриву не знайшлось — ⚑ з’являється наступного ходу ворогів, а не губиться', () => {
    const st = game();
    st.reinforce = rule([
      [],
      [
        { x: 0, y: 5 },
        { x: 0, y: 5 },
      ],
    ]);
    round(st);
    expect(st.log.some((e) => e.type === 'reinforce_warn')).toBe(false);
    expect(st.reinforce.cells).toBeUndefined();
    round(st);
    expect(st.log.filter((e) => e.type === 'reinforce_warn')).toHaveLength(1);
    endTurn(st); // початок ходу ворогів — поява
    expect(st.log.filter((e) => e.type === 'reinforce')).toHaveLength(2);
    round(st);
    expect(st.log.filter((e) => e.type === 'reinforce_warn')).toHaveLength(1); // одна хвиля
  });

  it('⚑ (reinforceSpots) — там, де юніти справді з’являються: зайнята клітинка й другий юніт зсуваються', () => {
    const st = game();
    st.reinforce = rule([
      [
        { x: 0, y: 5 },
        { x: 0, y: 5 },
      ],
    ]);
    round(st);
    const cells = st.reinforce.cells ?? [];
    st.units[0].pos = { x: 0, y: 5 }; // боєць став на клітинку розриву
    const spots = reinforceSpots(st, cells);
    expect(spots).toEqual([
      { x: 0, y: 4 },
      { x: 0, y: 6 },
    ]);
    endTurn(st);
    const arrived = st.log.flatMap((e) => (e.type === 'reinforce' ? [e.pos] : []));
    expect(arrived).toEqual(spots);
  });

  it('видимість появи — у події, у мить появи', () => {
    const st = game([soldier({ x: 2, y: 5 }), alien('a1', { x: 15, y: 15 })]);
    st.reinforce = rule([
      [
        { x: 0, y: 5 },
        { x: 19, y: 19 },
      ],
    ]);
    round(st);
    endTurn(st);
    const seen = st.log.flatMap((e) => (e.type === 'reinforce' ? [e.seen] : []));
    expect(seen).toEqual([true, false]);
  });
  it('аудит PR #663: ⚑ двох хвиль на одній клітинці — спільні зайняті клітинки, як у появі', () => {
    const st = game();
    st.reinforce = { ...rule([]), cells: [{ x: 0, y: 5 }] };
    st.objective = { kind: 'hold', turns: 9, waves: [{ ...rule([], 1), cells: [{ x: 0, y: 5 }] }] };
    expect(pendingRiftSpots(st)).toEqual([
      { x: 0, y: 5 },
      { x: 0, y: 4 },
    ]);
  });

  it('аудит PR #663: ворог у тумані ⚑ для загону не зсуває (не видає себе); видимий — зсуває', () => {
    const st = game([soldier({ x: 19, y: 19 }), alien('a1', { x: 0, y: 5 })]);
    st.reinforce = { ...rule([]), cells: [{ x: 0, y: 5 }] };
    expect(pendingRiftSpots(st, 'player')).toEqual([{ x: 0, y: 5 }]);
    expect(pendingRiftSpots(st)).toEqual([{ x: 0, y: 4 }]); // поява — з усіма юнітами
    st.units[0].pos = { x: 2, y: 5 }; // загін бачить ворога
    expect(pendingRiftSpots(st, 'player')).toEqual([{ x: 0, y: 4 }]);
  });
});
