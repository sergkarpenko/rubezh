// src/core/bosses.test.ts
// п29.5 (ADR-0239; ADR-0235 п. 14, 17–18, EARS 6, 9–10): «Гніздо» — п'ятий тип інциденту з загрози 17 і не частіше,
// ніж раз на 3 доби; лігво з маткою (HP 40, броня 1, нерухома, кличе зграю); «Вартовий Серця» з променем по лінії
// і щитом другої стадії, який тримають два вузли; друга стадія босів; бот загону.
import { describe, expect, it } from 'vitest';
import {
  beamCells,
  bossStage,
  castMend,
  createGame,
  mulberry32,
  endTurn,
  makeUnit,
  moveUnit,
  resolveAttack,
  throwGrenade,
  wardenShielded,
  type GameEvent,
  type GameMap,
  type GameState,
  type RNG,
  type Unit,
  type Vec2,
} from './combat';
import { createGeoGame } from './geo';
import {
  INCIDENT_TYPES,
  NEST_GAP_DAYS,
  NEST_THREAT,
  copyIncidents,
  createIncidents,
  incidentsTick,
  nestAllowed,
  regionCells,
  rollIncident,
  type IncidentsState,
} from './incidents';
import {
  LAIR_POS,
  NEST_CAP,
  NEST_EVERY,
  QUEEN_ID,
  createIncidentMission,
  makeSoldier,
  missionOutcome,
  reachable,
  SQUAD_SPAWN,
  type Mission,
} from './mission';
import { BOSS_KINDS, ENEMY_KINDS, ENEMY_ORDER, QUEEN_STING, SWARM_SIZE, WARDEN_BEAM, isBoss, kindsForThreat, makeEnemy } from './enemies';
import { GATE_ZONE_CENTER, HEART_ENEMIES, NODE_HP, WARDEN_CELL, WARDEN_ID, completeGate, createHeartMission, nodeCell } from './assault';
import { completeSeal, enterSecondGoal } from './second-goal';
import { campaignTick } from './campaign';
import { aiStep } from './ai';
import { autoBattle, botTurn } from './ai-bot';
import { awardTrophies, createResearch } from './research';
import { createRegions, REGION_IDS, type RegionId } from './regions';
import { createParty, deserializeParty, serializeParty, type Party } from './save';

const alwaysHit: RNG = () => 0;
const alwaysMiss: RNG = () => 0.99;
const openMap = (w = 20, h = 20, blocked: string[] = []): GameMap => ({ width: w, height: h, blocked: new Set(blocked) });
const op = (id: string, pos: Vec2, hp = 10): Unit => makeUnit({ id, side: 'player', pos, hp, maxHp: hp, firingAccuracy: 0.7 });
const at = (x: number, y: number): Vec2 => ({ x, y });
const unit = (s: GameState, id: string): Unit => s.units.find((u) => u.id === id) as Unit;
const events = <T extends GameEvent['type']>(s: GameState, type: T): Extract<GameEvent, { type: T }>[] =>
  s.log.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

function nestMission(seed = 5, region: RegionId = 'west', threat = 20, squad?: Unit[]): Mission {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30;
  const incidents: IncidentsState = {
    list: [{ id: 'incident' + seed, type: 'гніздо', region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
    nextId: seed + 1,
    day: 1,
  };
  return createIncidentMission(geo, incidents, 'incident' + seed, { squad, threat });
}

// Кінець ходу ворогів n разів (загін нічого не робить).
function enemyTurns(s: GameState, n: number): void {
  for (let i = 0; i < n; i++) {
    if (s.activeSide === 'player') endTurn(s);
    endTurn(s);
  }
}

describe("п29.5 (EARS 6): «Гніздо» — п'ятий тип з загрози 17, не частіше, ніж раз на 3 доби", () => {
  it("перелік — п'ять типів, «Гніздо» в кінці; поріг 17, пауза 3 доби", () => {
    expect(INCIDENT_TYPES.slice(0, 5)).toEqual(['порятунок', 'якір', 'оборона', 'ескорт', 'гніздо']); // п33.4: шоста — «Диверсія»
    expect([NEST_THREAT, NEST_GAP_DAYS]).toEqual([17, 3]);
  });

  it('nestAllowed: загроза з 17; після «Гнізда» доби d — знову з доби d + 3', () => {
    expect(nestAllowed({}, 16, 5)).toBe(false);
    expect(nestAllowed({}, 17, 5)).toBe(true);
    expect(nestAllowed({ nestDay: 5 }, 40, 7)).toBe(false);
    expect(nestAllowed({ nestDay: 5 }, 40, 8)).toBe(true);
  });

  it("без дозволу розіграш — той самий, що чотири типи по 1/4 (як на п29.4); з дозволом — п'ять по 1/5", () => {
    const regions = createRegions();
    const count: Record<string, number> = {};
    let n = 0;
    for (let day = 2; day < 1002; day++) {
      const four = rollIncident(77, day, regions);
      const five = rollIncident(77, day, regions, true);
      expect(four === null).toBe(five === null); // шанс, район і клітинка — ті самі кидки
      if (four === null || five === null) continue;
      expect([five.region, five.pos]).toEqual([four.region, four.pos]);
      expect(four.type).not.toBe('гніздо');
      n++;
      count[five.type] = (count[five.type] ?? 0) + 1;
    }
    for (const t of INCIDENT_TYPES.slice(0, 5)) expect(count[t] / n).toBeGreaterThan(0.15); // п33.4: без «Диверсії»
    for (const t of INCIDENT_TYPES.slice(0, 5)) expect(count[t] / n).toBeLessThan(0.25);
  });

  it('incidentsTick: нижче 17 «Гнізда» немає; з 17 — є, і між двома «Гніздами» не менше 3 діб; nestDay — доба появи', () => {
    const run = (threat: number): { days: number[]; state: IncidentsState } => {
      const state = createIncidents();
      const log: Party['geo']['log'] = [];
      const days: number[] = [];
      for (let day = 2; day < 300; day++) {
        const n = log.length;
        incidentsTick(state, log, createRegions(), 31, day * 1440, day, threat);
        state.list = []; // інцидент розв'язано — ліміт активних не заважає
        if (log.slice(n).some((e) => e.type === 'incident_spawned' && e.incident === 'гніздо')) days.push(day);
      }
      return { days, state };
    };
    expect(run(16).days).toEqual([]);
    const { days, state } = run(17);
    expect(days.length).toBeGreaterThan(10);
    for (let i = 1; i < days.length; i++) expect(days[i] - days[i - 1]).toBeGreaterThanOrEqual(NEST_GAP_DAYS);
    expect(state.nestDay).toBe(days.at(-1));
  });

  it('сейв v8: nestDay — save → load → save байт-у-байт; без поля — як на main; хибна доба — відмова', () => {
    const p = createParty(9);
    p.geo.minute = 6 * 1440;
    p.campaign.incidents = {
      list: [{ id: 'incident1', type: 'гніздо', region: 'west', pos: regionCells('west')[0], spawnedAt: 0, expiresAt: 720 }],
      nextId: 2,
      day: 7,
      nestDay: 7,
    };
    const json = serializeParty(p, 'T');
    const q = deserializeParty(json);
    expect(q.campaign.incidents.nestDay).toBe(7);
    expect(q.campaign.incidents.list[0].type).toBe('гніздо');
    expect(serializeParty(q, 'T')).toBe(json);
    const none = JSON.parse(json);
    delete none.state.campaign.incidents.nestDay;
    expect(deserializeParty(JSON.stringify(none)).campaign.incidents.nestDay).toBeUndefined();
    for (const bad of [1, 8, 2.5, '5']) {
      const b = JSON.parse(json);
      b.state.campaign.incidents.nestDay = bad;
      expect(() => deserializeParty(JSON.stringify(b))).toThrow();
    }
    expect(copyIncidents({ list: [], nextId: 1, day: 3 })).toEqual({ list: [], nextId: 1, day: 3 });
  });
});

describe('п29.5 (EARS 9): «Гніздо» — лігво, матка, охорона, виклик зграї', () => {
  it('матка: HP 40, броня 1, у центрі лігва; охорона — склад місії поруч; бот загону йде до лігва', () => {
    for (const region of REGION_IDS) {
      const m = nestMission(7, region);
      const q = unit(m.state, QUEEN_ID);
      expect([q.kind, q.name, q.hp, q.maxHp, q.armor, q.weapon]).toEqual(['queen', 'Матка гнізда', 40, 40, 1, QUEEN_STING]);
      expect(q.pos).toEqual(LAIR_POS);
      const guard = m.state.units.filter((u) => u.side === 'alien' && u !== q);
      expect(guard.length).toBeGreaterThanOrEqual(3);
      for (const g of guard) expect(Math.max(Math.abs(g.pos.x - LAIR_POS.x), Math.abs(g.pos.y - LAIR_POS.y))).toBeLessThanOrEqual(2);
      expect(m.state.enemyZone).toEqual([LAIR_POS]);
      expect(m.briefing.aliens).toBe(guard.length - (guard.filter((u) => u.kind === 'swarm').length > 0 ? SWARM_SIZE - 1 : 0) + 1);
      expect(m.briefing.incident).toBe('гніздо');
      expect(q.champion).toBeUndefined(); // бос чемпіоном не стає
    }
  });

  it('матка нерухома: рух — відмова; ШІ стріляє з місця або стає в дозор', () => {
    const q = makeEnemy('queen', 'queen', 0, at(10, 10));
    const s = createGame({ map: openMap(), units: [op('s1', at(10, 14)), q], rng: alwaysMiss, startingSide: 'alien' });
    expect(() => moveUnit(s, 'queen', [at(10, 11)])).toThrow('Матка нерухома');
    while (aiStep(s));
    expect(q.pos).toEqual(at(10, 10));
    expect(events(s, 'shot').length).toBeGreaterThan(0);
    const far = createGame({
      map: openMap(),
      units: [op('s1', at(1, 1)), makeEnemy('queen', 'queen', 0, at(18, 18))],
      startingSide: 'alien',
    });
    while (aiStep(far));
    expect(unit(far, 'queen').overwatch).toBe(true);
  });

  it('кожен 3-й хід ворогів — зграя з 3 трутнів поруч з маткою; живих трутнів не більше 6', () => {
    const m = nestMission(11);
    const s = m.state;
    const drones0 = s.units.filter((u) => u.kind === 'swarm').length;
    enemyTurns(s, NEST_EVERY - 1);
    expect(events(s, 'nest_call')).toHaveLength(0);
    enemyTurns(s, 1);
    const call = events(s, 'nest_call');
    expect(call).toHaveLength(1);
    expect(call[0].spawned).toHaveLength(Math.min(SWARM_SIZE, NEST_CAP - drones0));
    for (const id of call[0].spawned) {
      const d = unit(s, id);
      expect(d.kind).toBe('swarm');
      expect(Math.max(Math.abs(d.pos.x - LAIR_POS.x), Math.abs(d.pos.y - LAIR_POS.y))).toBeLessThanOrEqual(2);
    }
    enemyTurns(s, NEST_EVERY * 3);
    expect(s.units.filter((u) => u.alive && u.kind === 'swarm').length).toBe(NEST_CAP);
    const ids = s.units.map((u) => u.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('друга стадія (HP ≤ 20): подія boss_stage один раз, і зграя — щоходу', () => {
    const m = nestMission(11);
    const s = m.state;
    for (const u of s.units) if (u.kind === 'swarm') u.alive = false;
    const q = unit(s, QUEEN_ID);
    const shooter = s.units.find((u) => u.side === 'player') as Unit;
    shooter.pos = at(LAIR_POS.x, LAIR_POS.y - 3);
    q.hp = 22;
    s.rng = alwaysHit;
    resolveAttack(s, shooter.id, QUEEN_ID, 'snap'); // 3–6 − броня 1 ≥ 2 → 20
    expect(bossStage(q)).toBe(2);
    expect(events(s, 'boss_stage')).toEqual([{ type: 'boss_stage', unitId: QUEEN_ID }]);
    resolveAttack(s, shooter.id, QUEEN_ID, 'snap');
    expect(events(s, 'boss_stage')).toHaveLength(1);
    enemyTurns(s, 1);
    expect(events(s, 'nest_call')).toHaveLength(1);
    for (const u of s.units) if (u.kind === 'swarm') u.alive = false;
    enemyTurns(s, 1);
    expect(events(s, 'nest_call')).toHaveLength(2);
  });

  it('перемога — матку вбито, хоч охорона жива; загін загинув — поразка; мертва матка не кличе', () => {
    const m = nestMission(5);
    const s = m.state;
    expect(missionOutcome(s)).toBe('триває');
    unit(s, QUEEN_ID).alive = false;
    expect(s.units.some((u) => u.side === 'alien' && u.alive)).toBe(true);
    expect(missionOutcome(s)).toBe('перемога');
    enemyTurns(s, NEST_EVERY);
    expect(events(s, 'nest_call')).toHaveLength(0);
    const l = nestMission(5);
    for (const u of l.state.units) if (u.side === 'player') u.alive = false;
    expect(missionOutcome(l.state)).toBe('поразка');
  });

  it('боси — поза складом місій (kindsForThreat, ENEMY_ORDER), трофеїв не дають', () => {
    expect(BOSS_KINDS).toEqual(['queen', 'warden', 'avatar']); // п30.8 (ADR-0253): третій бос
    expect(kindsForThreat(100).some((k) => BOSS_KINDS.includes(k))).toBe(false);
    expect(ENEMY_ORDER.some((k) => BOSS_KINDS.includes(k))).toBe(false);
    expect(isBoss({ kind: 'queen' })).toBe(true);
    expect(isBoss({ kind: 'golem' })).toBe(false);
    expect(isBoss({})).toBe(false);
    const r = createResearch();
    const q = makeEnemy('queen', 'queen', 0, at(1, 1));
    q.alive = false;
    expect(awardTrophies(r, { units: [q] }, 'перемога')).toEqual(awardTrophies(createResearch(), { units: [] }, 'перемога'));
  });

  it("бот загону: у «Гнізді» б'є матку першою, коли має постріл", () => {
    const q = makeEnemy('queen', 'queen', 0, at(10, 10));
    const d = makeEnemy('demon', 'a1', 0, at(12, 13)); // ближчий за матку, лінію до неї не закриває
    const s = createGame({ map: openMap(), units: [op('s1', at(10, 14)), d, q], rng: alwaysMiss });
    s.objective = { kind: 'nest', id: 'queen', every: 3, size: 3, cap: 6, turns: 0, called: 0, pick: () => [], make: () => d };
    botTurn(s);
    const shots = events(s, 'shot');
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.every((e) => e.targetId === 'queen')).toBe(true);
  });

  it('авто-бій «Гнізда» детермінований і завершується', () => {
    const a = nestMission(3, 'south', 20);
    const b = nestMission(3, 'south', 20);
    const ra = autoBattle(a.state, 200);
    const rb = autoBattle(b.state, 200);
    expect(ra).toEqual(rb);
    expect(ra.outcome).not.toBe('триває');
    expect(a.state.log).toEqual(b.state.log);
  });
});

// Партія з відкритим «Серцем».
function heartParty(): Party {
  const p = createParty(42);
  p.research.completed.push('gate-key');
  p.geo.minute = 600;
  p.campaign.threat = 30;
  completeGate(p, 'перемога');
  enterSecondGoal(p);
  for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
  return p;
}
const squad3 = (): Unit[] => [makeSoldier('s1', 'Іван'), makeSoldier('s2', 'Олена'), makeSoldier('s3', 'Тарас')];

describe('п29.5 (EARS 10): «Вартовий Серця», вузли щита, промінь', () => {
  it("«Серце»: Вартовий понад склад на дев'ятій клітинці зони; два вузли HP 8 — досяжні, не рвуть шлях до зони", () => {
    const p = heartParty();
    const m = createHeartMission(p, { squad: squad3() });
    const w = unit(m.state, WARDEN_ID);
    expect([w.kind, w.name, w.hp, w.armor, w.weapon, w.pos]).toEqual(['warden', 'Вартовий Серця', 40, 2, WARDEN_BEAM, WARDEN_CELL]);
    // п29.7 (ADR-0241, «Слабший, супровід 5», «Стоїть біля Серця»): промінь 3–5 — увесь хід, супровід — сім з п30.6 (+ надбавка)
    expect([WARDEN_BEAM.damage, WARDEN_BEAM.modes.aimed.apCost, w.ap, HEART_ENEMIES]).toEqual([[3, 5], 10, 10, 13]); // п30.6: супровід 7; п32.5: «норма» — 8; п37.5: 9; п73.5: 10; п87.2: 12; п88.2: 13
    expect(w.champion).toBeUndefined();
    const nodes = m.state.units.filter((u) => u.node);
    expect(nodes.map((n) => [n.id, n.name, n.hp, n.anchor, n.side])).toEqual([
      ['node1', 'Вузол щита 1', NODE_HP, true, 'alien'],
      ['node2', 'Вузол щита 2', NODE_HP, true, 'alien'],
    ]);
    const blocked = new Set(m.state.map.blocked);
    for (const n of nodes) {
      expect(reachable(m.state.map, SQUAD_SPAWN[0], [n.pos])).toBe(true);
      blocked.add(n.pos.x + ',' + n.pos.y);
    }
    expect(reachable({ ...m.state.map, blocked }, SQUAD_SPAWN[0], [GATE_ZONE_CENTER])).toBe(true);
    const cells = m.state.units.map((u) => u.pos.x + ',' + u.pos.y);
    expect(new Set(cells).size).toBe(cells.length);
    expect(ENEMY_KINDS.warden.hp).toBe(40); // п29.7 (ADR-0241): було 60
  });

  it('nodeCell: найближча вільна клітинка; немає досяжної — відмова', () => {
    const map = { width: 24, height: 24, blocked: new Set<string>() };
    expect(nodeCell(map, { x: 21, y: 11 }, [{ x: 21, y: 11 }])).toEqual({ x: 20, y: 10 });
    const walls = new Set<string>();
    for (let y = 0; y < 24; y++) walls.add('5,' + y);
    expect(() => nodeCell({ width: 24, height: 24, blocked: walls }, { x: 21, y: 11 }, [])).toThrow('Немає клітинки для вузла щита');
  });

  it('перемога «Серця» — убито всіх ворогів; вузли — не потрібні', () => {
    const m = createHeartMission(heartParty(), { squad: squad3() });
    for (const u of m.state.units) if (u.side === 'alien' && !u.node) u.alive = false;
    expect(missionOutcome(m.state)).toBe('перемога');
    unit(m.state, WARDEN_ID).alive = true;
    expect(missionOutcome(m.state)).toBe('триває');
  });

  it("промінь: лінія від Вартового через ціль до 12 клітинок, до стіни; б'є всіх бійців на лінії", () => {
    expect(beamCells(createGame({ map: openMap(), units: [] }), at(1, 1), at(3, 1), 12).map((c) => c.x)).toEqual([
      2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
    ]);
    expect(beamCells(createGame({ map: openMap(20, 20, ['5,1']), units: [] }), at(1, 1), at(3, 1), 12)).toHaveLength(3);
    const w = makeEnemy('warden', 'warden', 0, at(1, 5));
    const units = [w, op('s1', at(3, 5), 30), op('s2', at(6, 5), 30), op('s3', at(9, 5), 30), op('s4', at(3, 7), 30)];
    const s = createGame({ map: openMap(), units, rng: alwaysHit, startingSide: 'alien' });
    resolveAttack(s, 'warden', 's1', 'aimed'); // s2 і s3 — за s1 на тій самій лінії
    const hit = events(s, 'shot').map((e) => e.targetId);
    expect(hit).toEqual(['s1', 's2', 's3']);
    expect(unit(s, 's4').hp).toBe(30);
    for (const id of ['s1', 's2', 's3']) expect(unit(s, id).hp).toBeGreaterThanOrEqual(25); // п29.7: промінь 3–5
    for (const id of ['s1', 's2', 's3']) expect(unit(s, id).hp).toBeLessThanOrEqual(27);
  });

  it('друга стадія: поки живий вузол — шкоди немає (boss_shield), і від гранати; вузли знищено — шкода є', () => {
    const w = makeEnemy('warden', 'warden', 0, at(10, 10));
    const n1 = makeUnit({ id: 'node1', side: 'alien', pos: at(1, 18), hp: 8, maxHp: 8 });
    n1.node = true;
    n1.anchor = true;
    const s = createGame({
      map: openMap(),
      units: [op('s1', at(10, 14)), w, n1],
      rng: alwaysHit,
      items: { s1: { medkit: false, grenade: true } },
    });
    w.hp = 21; // п29.7: HP 40, половина — 20
    expect(wardenShielded(s, w)).toBe(false);
    resolveAttack(s, 's1', 'warden', 'snap');
    expect(w.hp).toBeLessThanOrEqual(20);
    expect(events(s, 'boss_stage')).toHaveLength(1);
    expect(wardenShielded(s, w)).toBe(true);
    const hp = w.hp;
    s.units[0].ap = 99;
    resolveAttack(s, 's1', 'warden', 'snap');
    expect(w.hp).toBe(hp);
    expect(events(s, 'boss_shield').length).toBeGreaterThan(0);
    throwGrenade(s, 's1', w.pos);
    expect(w.hp).toBe(hp);
    n1.alive = false;
    expect(wardenShielded(s, w)).toBe(false);
    resolveAttack(s, 's1', 'warden', 'snap');
    expect(w.hp).toBeLessThan(hp);
  });

  it('аудит PR #614: стадія не скидається — лікування заклинача не знімає щита; «Оберіг» під щитом не витрачається', () => {
    const w = makeEnemy('warden', 'warden', 0, at(10, 10));
    const c = makeEnemy('caster', 'c1', 0, at(11, 10));
    const n1 = makeUnit({ id: 'node1', side: 'alien', pos: at(1, 18), hp: 8, maxHp: 8 });
    n1.node = true;
    n1.anchor = true;
    const s = createGame({ map: openMap(), units: [op('s1', at(10, 14)), w, c, n1], rng: alwaysHit, startingSide: 'alien' });
    w.hp = 30;
    w.raged = true;
    castMend(s, 'c1', 'warden');
    expect(w.hp).toBe(33);
    expect(bossStage(w)).toBe(2);
    expect(wardenShielded(s, w)).toBe(true);
    w.ward = 4;
    endTurn(s);
    resolveAttack(s, 's1', 'warden', 'snap');
    expect([w.hp, w.ward]).toEqual([33, 4]);
    expect(events(s, 'ward_hit')).toHaveLength(0);
  });

  it('аудит PR #614: вузли знищено, Вартовий на другій стадії в дозорі біля висадки — бот іде до нього, бій закінчується', () => {
    const w = makeEnemy('warden', 'warden', 0, at(2, 2));
    w.hp = 20;
    w.raged = true;
    const n1 = makeUnit({ id: 'node1', side: 'alien', pos: at(18, 1), hp: 0, maxHp: 8 });
    n1.alive = false;
    n1.node = true;
    n1.anchor = true;
    // п32.4 (ADR-0263, правило 7): загін Вартового не бачив — шукає маршрутом розвідки (зона ворогів → висадка)
    const squad = [op('s1', at(15, 15), 40), op('s2', at(16, 15), 40), op('s3', at(15, 16), 40)];
    const s = createGame({ map: openMap(), units: [...squad, w, n1], rng: mulberry32(5), cover: true });
    const r = autoBattle(s, 240, undefined, 'cover');
    expect(r.outcome).not.toBe('триває');
  });

  it('бот загону: Вартовий під щитом — стріляє по вузлу щита', () => {
    const w = makeEnemy('warden', 'warden', 0, at(10, 10));
    w.hp = 20;
    w.raged = true;
    const n1 = makeUnit({ id: 'node1', side: 'alien', pos: at(12, 14), hp: 8, maxHp: 8 });
    n1.node = true;
    n1.anchor = true;
    const s = createGame({ map: openMap(), units: [op('s1', at(10, 14)), w, n1], rng: alwaysMiss });
    botTurn(s);
    const shots = events(s, 'shot');
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.every((e) => e.targetId === 'node1')).toBe(true);
  });

  it('ШІ (п29.7, «Стоїть біля Серця»): промінь — увесь хід; бійця видно поза дальністю — Вартовий не підходить, стоїть у дозорі', () => {
    const w = makeEnemy('warden', 'warden', 0, at(10, 10));
    const s = createGame({ map: openMap(), units: [op('s1', at(10, 14), 40), w], rng: alwaysMiss, startingSide: 'alien' });
    while (aiStep(s));
    expect(events(s, 'shot').filter((e) => e.shooterId === 'warden')).toHaveLength(1);
    expect(w.ap).toBe(0);
    // бійця бачить демон, а Вартовий — за 17 клітинок: не йде до нього (на `main` — 5 кроків і дозор, аудит PR #616)
    const far = makeEnemy('warden', 'warden', 0, at(1, 1));
    const spot = makeEnemy('demon', 'a1', 0, at(17, 15));
    const g = createGame({ map: openMap(), units: [op('s1', at(18, 18), 40), far, spot], rng: alwaysMiss, startingSide: 'alien' });
    while (aiStep(g));
    expect(far.pos).toEqual(at(1, 1));
    expect(events(g, 'move').some((e) => e.unitId === 'warden')).toBe(false);
  });

  it('ШІ: Вартовий не відступає пораненим (бос), стріляє променем', () => {
    const w = makeEnemy('warden', 'warden', 0, at(10, 10));
    w.hp = 10;
    const s = createGame({ map: openMap(), units: [op('s1', at(10, 14), 40), w], rng: alwaysMiss, startingSide: 'alien', cover: true });
    while (aiStep(s));
    expect(w.retreat).toBeUndefined();
    expect(events(s, 'shot').some((e) => e.shooterId === 'warden')).toBe(true);
  });
});
