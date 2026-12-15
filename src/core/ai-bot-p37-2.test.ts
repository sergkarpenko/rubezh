// src/core/ai-bot-p37-2.test.ts — п37.2 (ADR-0273): «Порятунок» без тупиків (251 (б)), контакт розвідки «Авто» в хід
// ворогів (251 (в)), бот партії з розвідкою (252 (а), поле політики `scout`).

import { describe, expect, it } from 'vitest';
import { createGame, endTurn, makeUnit, type GameState, type Unit } from './combat';
import { autoBattle, botTurn, DemoSteps, PATROL_QUIET_TURNS, RESCUE_STANDOFF, scoutEnemyTurn } from './ai-bot';
import { createGeoGame } from './geo';
import { type RegionId } from './regions';
import { createIncidentMission, makeSoldier } from './mission';
import { CAMPAIGN_POLICY, DEFAULT_PARTY_POLICY } from './party-bot';

const zone = [
  { x: 2, y: 2 },
  { x: 3, y: 2 },
  { x: 2, y: 3 },
];
const inZone = (u: Unit) => zone.some((z) => z.x === u.pos.x && z.y === u.pos.y);
// бій «Порятунку» без видимого ворога: ворог за оглядом у дальньому куті
function rescue(units: Unit[], blocked: string[] = []): GameState {
  const st = createGame({
    map: { width: 40, height: 40, blocked: new Set(blocked) },
    units: [...units, makeUnit({ id: 'a1', side: 'alien', pos: { x: 39, y: 39 } })],
    evacZone: zone,
  });
  st.objective = { kind: 'rescue', need: 1 };
  return st;
}
const civ = (id: string, x: number, y: number) => makeUnit({ id, side: 'player', pos: { x, y }, civilian: true });
const soldier = (id: string, x: number, y: number) => makeUnit({ id, side: 'player', pos: { x, y } });

describe('п37.2 (251 (б)): «Порятунок» — бійці не займають точку евакуації і шлях цивільного до неї', () => {
  it('троє бійців на всіх клітинках точки — сходять з неї, цивільний евакуюється (на main — тупик)', () => {
    const st = rescue([soldier('s1', 2, 2), soldier('s2', 3, 2), soldier('s3', 2, 3), civ('c1', 4, 5)]);
    botTurn(st, undefined, false, true);
    expect(st.units.filter((u) => u.side === 'player' && !u.civilian && inZone(u))).toHaveLength(0);
    endTurn(st);
    botTurn(st, undefined, false, true);
    expect((st.evacuated ?? []).map((u) => u.id)).toContain('c1');
  });

  it('боєць у єдиному проході стіни — переходить з нього, і цивільний іде до точки', () => {
    // стіна y = 5 на всю ширину з проходом у (6, 5); боєць стоїть у проході, цивільний — за стіною
    const wall = Array.from({ length: 40 }, (_, x) => x + ',5').filter((k) => k !== '6,5');
    const st = rescue([soldier('s1', 6, 5), civ('c1', 6, 8)], wall);
    botTurn(st, undefined, 'cover', true);
    const s1 = st.units.find((u) => u.id === 's1')!;
    expect(s1.pos).not.toEqual({ x: 6, y: 5 });
    expect(st.units.find((u) => u.id === 'c1')!.pos.y).toBeLessThan(8); // пройшов прохід
  });

  it('біля цивільного — попереду до точки, але не ближче за RESCUE_STANDOFF і не на шляху цивільного; далі дозор', () => {
    const st = rescue([soldier('s1', 10, 10), civ('c1', 11, 11)]);
    botTurn(st, undefined, false, true);
    const s1 = st.units.find((u) => u.id === 's1')!;
    const toZone = Math.min(...zone.map((z) => Math.max(Math.abs(z.x - s1.pos.x), Math.abs(z.y - s1.pos.y))));
    expect(toZone).toBeLessThan(7); // з (10, 10) — ближче до точки
    expect(toZone).toBeGreaterThanOrEqual(RESCUE_STANDOFF);
    expect(s1.overwatch).toBe(true);
    const c1 = st.units.find((u) => u.id === 'c1')!;
    expect(c1.pos.x + c1.pos.y).toBeLessThan(22); // цивільний пішов своїм шляхом
  });

  it('аудит PR #731: двоє бійців разом замикають прохід шириною 2 (кожен окремо — ні) — обидва сходять', () => {
    // стіна y = 5 з проходом (6, 5)–(7, 5); бійці — в обох клітинках проходу, цивільний — за стіною
    const wall = Array.from({ length: 40 }, (_, x) => x + ',5').filter((k) => k !== '6,5' && k !== '7,5');
    const st = rescue([soldier('s1', 6, 5), soldier('s2', 7, 5), civ('c1', 6, 8)], wall);
    botTurn(st, undefined, 'cover', true);
    expect(st.units.find((u) => u.id === 'c1')!.pos.y).toBeLessThan(8); // пройшов прохід
  });

  it('аудит PR #731: боєць ближче за RESCUE_STANDOFF до точки, поза шляхом цивільного і біля нього — дозор на місці', () => {
    const st = rescue([soldier('s1', 4, 4), civ('c1', 2, 7)]);
    botTurn(st, undefined, false, true);
    const s1 = st.units.find((u) => u.id === 's1')!;
    expect(s1.pos).toEqual({ x: 4, y: 4 });
    expect(s1.overwatch).toBe(true);
  });

  // голий бій, що на main стояв до межі 240 півходів і з «Позицією», і без неї (бійці замикали прохід до точки)
  it('сід 412, «Схід»: результат до межі і з «Позицією», і без неї; DemoSteps = autoBattle', () => {
    const naked = () => {
      const geo = createGeoGame({ seed: 412 });
      geo.minute = 412 * 30;
      const region: RegionId = 'east';
      const incidents = {
        list: [{ id: 'i412', type: 'порятунок' as const, region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
        nextId: 413,
        day: 1,
      };
      const squad = [1, 2, 3].map((i) => makeSoldier('s' + i, 'Боєць ' + i));
      return createIncidentMission(geo, incidents, 'i412', { squad, threat: 0 }).state;
    };
    for (const hold of [false, 'cover'] as const) expect(autoBattle(naked(), 240, undefined, hold, true).halfTurns).toBeLessThan(240);
    const a = naked();
    const b = naked();
    autoBattle(a, 240, undefined, 'cover', true);
    const drv = new DemoSteps(240, 'cover');
    for (let r = drv.step(b); !r.over; r = drv.step(b));
    expect(JSON.stringify(b.log)).toBe(JSON.stringify(a.log));
  });
});

describe('п37.2 (251 (в)): постріл у хід ворогів — контакт розвідки «Авто»', () => {
  const open = { width: 20, height: 20, blocked: new Set<string>() };
  const game = () =>
    createGame({
      map: open,
      units: [makeUnit({ id: 's1', side: 'player', pos: { x: 19, y: 19 } }), makeUnit({ id: 'a1', side: 'alien', pos: { x: 0, y: 0 } })],
      enemyZone: [{ x: 0, y: 0 }],
      evacZone: [{ x: 19, y: 19 }],
    });
  const quiet = (st: GameState) => {
    for (let i = 0; i < PATROL_QUIET_TURNS; i++) {
      botTurn(st, undefined, 'cover', true);
      endTurn(st);
    }
  };
  const moved = (st: GameState, from: number) => st.log.slice(from).some((e) => e.type === 'move' && e.unitId === 's1');

  it('без пострілу — після тихих ходів патруль; постріл ворога в його хід скидає тихі ходи — дозор на місці', () => {
    const calm = game();
    quiet(calm);
    const c0 = calm.log.length;
    botTurn(calm, undefined, 'cover', true);
    expect(moved(calm, c0)).toBe(true);

    const st = game();
    quiet(st);
    const from = st.log.length;
    st.log.push({ type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: false, damage: 0 });
    scoutEnemyTurn(st, from);
    const s0 = st.log.length;
    botTurn(st, undefined, 'cover', true);
    expect(moved(st, s0)).toBe(false);
  });

  const patrolFrom = (place: (st: GameState) => void) => {
    const st = game();
    place(st);
    const from = st.log.length;
    st.log.push({ type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: false, damage: 0 });
    scoutEnemyTurn(st, from);
    quiet(st); // перший кінець ходу лише гасить контакт: тихих ходів після нього — PATROL_QUIET_TURNS - 1
    quiet(st);
    return st.units[0].pos;
  };

  it('`lastSeen` — клітинка, де ворог упав після обміну вогнем: патруль іде першою ланкою до неї', () => {
    const s1 = patrolFrom((st) => {
      st.units[1].pos = { x: 19, y: 5 };
      st.units[1].alive = false; // убитий дозором у свій хід
    });
    expect(19 - s1.y).toBeGreaterThan(2 * (19 - s1.x)); // до (19, 5) — угору, а не по діагоналі до зони ворогів (0, 0)
  });

  it('аудит PR #731: ворог стріляв і пішов поза огляд — його клітинки бот не знає (до зони ворогів, не до (19, 5))', () => {
    const s1 = patrolFrom((st) => {
      st.units[1].pos = { x: 19, y: 5 };
    });
    expect(19 - s1.x).toBeGreaterThan(2); // по діагоналі до (0, 0)
  });
});

describe('п37.2 (252 (а)): бот партії з розвідкою — полем політики', () => {
  it('CAMPAIGN_POLICY — з розвідкою; DEFAULT_PARTY_POLICY — без неї (як до п37.2)', () => {
    expect(CAMPAIGN_POLICY.scout).toBe(true);
    expect(DEFAULT_PARTY_POLICY.scout).toBeUndefined();
  });
});
