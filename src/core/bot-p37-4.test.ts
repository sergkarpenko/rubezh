// src/core/bot-p37-4.test.ts
// п37.4 (ADR-0273; 281 (а), 231 (а), 380 (д)): бот у фіналах та інцидентах — промінь боса (`tactics.beamDodge`),
// підривник першою ціллю (`tactics.bomberFirst`), «Ескорт» з «Позицією» (і «Авто» гравця: дозор лише бійцеві попереду
// техноманта), поранений виходить з хмари шашки в «Порятунку» й «Ескорті», дозор бота в «Якорі» й «Ескорті» (`incidentHold`).

import { describe, expect, it } from 'vitest';
import { RIFLE, createGame, makeUnit, type GameMap, type GameState, type RNG, type Unit, type Vec2 } from './combat';
import { DemoSteps, botTurn, type BotTactics } from './ai-bot';
import { makeEnemy } from './enemies';
import { CAMPAIGN_POLICY } from './party-bot';

const minRoll: RNG = () => 0;
const openMap = (w = 20, h = 20): GameMap => ({ width: w, height: h, blocked: new Set<string>() });
const at = (x: number, y: number): Vec2 => ({ x, y });
const op = (id: string, pos: Vec2, extra: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, ...extra });
const battle = (units: Unit[], cover = false): GameState =>
  createGame({ map: openMap(), units, rng: minRoll, startingSide: 'player', ...(cover ? { cover: true } : {}) });
const moved = (st: GameState, id: string): boolean => st.log.some((e) => e.type === 'move' && e.unitId === id);
const BEAM: BotTactics = { beamDodge: true };
const BOMB: BotTactics = { bomberFirst: true };

describe('п37.4 (281 (а)): промінь боса — дозор бота не на одній лінії з напарником', () => {
  // боєць зі зброєю на 1 клітинку (пострілу немає) стоїть між Вартовим і напарником — на лінії променя
  const mk = () => {
    const u = op('u', at(6, 10), { weapon: { ...RIFLE, range: 1 } });
    const m = op('m', at(9, 10), { ap: 0 });
    const st = battle([u, m, makeEnemy('warden', 'w', 0, at(2, 10))], true);
    return { st, u };
  };

  it('з прапором сходить з лінії, лишивши AP на дозор; без прапора — укриття на тій самій лінії (як до п37.4)', () => {
    const a = mk();
    botTurn(a.st, undefined, 'cover', false, BEAM);
    expect(moved(a.st, 'u')).toBe(true);
    expect(a.u.pos.y).not.toBe(10);
    expect(a.u.overwatch).toBe(true);

    const b = mk();
    botTurn(b.st, undefined, 'cover');
    expect(b.u.pos.y).toBe(10); // промінь у напарника (9, 10) зачепив би й його
  });

  it('боса з променем не видно — вибір як без прапора', () => {
    const end = (t: BotTactics) => {
      const u = op('u', at(6, 10), { weapon: { ...RIFLE, range: 1 } });
      const st = battle([u, op('m', at(9, 10), { ap: 0 }), makeEnemy('golem', 'g', 0, at(2, 10))], true);
      botTurn(st, undefined, 'cover', false, t);
      return u.pos;
    };
    expect(end(BEAM)).toEqual(end({}));
  });
});

describe('п37.4 (281 (а)): підривник — перша ціль бота партії', () => {
  const mk = () => battle([op('s', at(5, 5)), makeEnemy('demon', 'd', 0, at(8, 5)), makeEnemy('bomber', 'b', 1, at(5, 12))]);
  const firstTarget = (st: GameState): string | undefined => {
    const e = st.log.find((x) => x.type === 'shot');
    return e && e.type === 'shot' ? e.targetId : undefined;
  };

  it('з прапором стріляє в дальшого підривника, без прапора — в найближчого (як до п37.4)', () => {
    const a = mk();
    botTurn(a, undefined, false, false, BOMB);
    expect(firstTarget(a)).toBe('b');
    const b = mk();
    botTurn(b);
    expect(firstTarget(b)).toBe('d');
  });
});

describe('п37.4 (281 (а), ADR-0273): «Ескорт» з «Позицією» — дозор лише бійцеві попереду техноманта', () => {
  const zone = [at(16, 16), at(17, 16), at(16, 17), at(17, 17)];
  const mk = (fighter: Vec2) => {
    const s = op('s', fighter);
    const t = op('tech', at(3, 3), { civilian: true, ap: 0 });
    const st = battle([s, t, makeEnemy('golem', 'g', 0, at(3, 15))]);
    st.escort = { id: 'tech', zone };
    return { st, s };
  };

  it('боєць позаду техноманта йде, а не стоїть у дозорі; попереду (не далі ESCORT_RANGE) — дозор', () => {
    const behind = mk(at(2, 2));
    behind.s.weapon = { ...RIFLE, range: 1 };
    botTurn(behind.st, undefined, 'cover', true);
    expect(moved(behind.st, 's')).toBe(true);

    const ahead = mk(at(5, 5));
    ahead.s.weapon = { ...RIFLE, range: 1 };
    botTurn(ahead.st, undefined, 'cover', true);
    expect(moved(ahead.st, 's')).toBe(false);
    expect(ahead.s.overwatch).toBe(true);
  });

  it('«Авто» гравця (DemoSteps) з «Позицією» — те саме, що бот загону', () => {
    const a = mk(at(2, 2));
    a.s.weapon = { ...RIFLE, range: 1 };
    const demo = new DemoSteps(240, 'cover');
    for (let i = 0; i < 10 && a.st.activeSide === 'player'; i++) demo.step(a.st);
    expect(moved(a.st, 's')).toBe(true);
  });

  it('без «Ескорту» з «Позицією» — дозор на місці (як до п37.4)', () => {
    const s = op('s', at(2, 2), { weapon: { ...RIFLE, range: 1 } });
    const st = battle([s, makeEnemy('golem', 'g', 0, at(3, 12))]);
    botTurn(st, undefined, 'cover', true);
    expect(moved(st, 's')).toBe(false);
  });
});

describe('п37.4 (380 (д)): поранений у хмарі своєї сторони таки виходить', () => {
  const cloud = (c: Vec2) => ({ cells: [c], left: 3, side: 'player' as const });

  it('«Ескорт»: техномант за ESCORT_RANGE і далі — поранений іде за ним; поруч — лишається в хмарі', () => {
    const run = (tech: Vec2) => {
      const w = op('w', at(5, 5), { hp: 4 });
      const st = battle([w, op('tech', tech, { civilian: true, ap: 0 })]);
      st.escort = { id: 'tech', zone: [at(17, 17)] };
      st.smoke = [cloud(at(5, 5))];
      botTurn(st, undefined, false, false, { smokeAllies: true });
      return moved(st, 'w');
    };
    expect(run(at(9, 5))).toBe(true);
    expect(run(at(6, 5))).toBe(false);
  });

  it('«Порятунок»: з клітинки точки евакуації сходить, поки на полі цивільні', () => {
    const w = op('w', at(2, 2), { hp: 4 });
    const st = battle([w, op('c', at(10, 10), { civilian: true, ap: 0 })]);
    st.rescue = { need: 1 } as GameState['rescue'];
    st.evacZone = [at(2, 2), at(3, 2)];
    st.smoke = [cloud(at(2, 2))];
    botTurn(st, undefined, false, false, { smokeAllies: true });
    expect(moved(st, 'w')).toBe(true);
  });
});

describe('п37.4 (231 (а)): політика бота партії', () => {
  it('прапори тактики й дозор в «Якорі» та «Ескорті»', () => {
    expect(CAMPAIGN_POLICY.tactics).toMatchObject({ beamDodge: true, bomberFirst: true });
    expect(CAMPAIGN_POLICY.incidentHold).toEqual(['якір', 'ескорт']);
  });
});
