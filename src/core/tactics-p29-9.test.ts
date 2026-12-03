// src/core/tactics-p29-9.test.ts
// п29.9 (ADR-0243; ADR-0235 п. 20–21, EARS 12, 13, 15): броня двох видів (легка — +HP і +AP, важка — броня і −AP;
// «Композитна» сейву до п29.9 стає важкою), «Димова шашка» (казан; хмара закриває огляд обом сторонам на 3 ходи),
// «Глушник» («Кузня» за протоколом; голем і рій у радіусі 3 пропускають хід), слоти, бій, сейв v8.

import { describe, expect, it } from 'vitest';
import {
  JAM_AP_COST,
  JAM_RADIUS,
  SMOKE_AP_COST,
  SMOKE_RANGE,
  createGame,
  endTurn,
  hasLineOfSight,
  hasTerrainLine,
  makeUnit,
  moveUnit,
  resolveAttack,
  seenEnemies,
  setOverwatch,
  smokeCells,
  throwGrenade,
  throwSmoke,
  useJammer,
  type GameMap,
  type GameState,
  type RNG,
  type Unit,
  type Vec2,
} from './combat';
import { makeEnemy } from './enemies';
import {
  ALL_BREW_IDS,
  BREW_IDS,
  HEAVY_ARMOR,
  HEAVY_ARMOR_AP_PENALTY,
  ITEM_IDS,
  LIGHT_ARMOR_AP_BONUS,
  LIGHT_ARMOR_HP_BONUS,
  brewItem,
  createWorkshop,
  deployConsumables,
  equipItem,
  migrateCompositeArmor,
  orderItem,
  removeLostEquipment,
  settleConsumables,
  unequipItem,
  WORKSHOP_CATALOG,
} from './workshop';
import { HEAVY_PROJECTS, LEVEL_THRESHOLDS, PROJECT_CATALOG, createResearch } from './research';
import { createEconomy } from './economy';
import { createBasePlan } from './base';
import { makeSoldier } from './mission';
import { PLATING_ARMOR, applyBranchBonus } from './career';
import { createParty, deserializeParty, serializeParty } from './save';

const minRoll: RNG = () => 0;
const openMap = (w = 20, h = 20, blocked: string[] = []): GameMap => ({ width: w, height: h, blocked: new Set(blocked) });
const at = (x: number, y: number): Vec2 => ({ x, y });
const op = (id: string, pos: Vec2): Unit => makeUnit({ id, side: 'player', pos });
const foe = (id: string, pos: Vec2): Unit => makeUnit({ id, side: 'alien', pos });
const battle = (units: Unit[], map = openMap(), rng: RNG = minRoll): GameState => createGame({ map, units, rng, startingSide: 'player' });
const withItems = (st: GameState, id: string, items: { smoke?: boolean; jammer?: boolean }): GameState => {
  st.items = { ...(st.items ?? {}), [id]: { medkit: false, grenade: false, ...items } };
  return st;
};
// хід ворогів і назад до загону
const round = (st: GameState): void => {
  endTurn(st);
  endTurn(st);
};

describe('п29.9: каталог, протокол і переліки', () => {
  it('назви й ціни — рішення власника; «Композитна» стає «Важкою» (ключ armor), легку відкриває протокол броні', () => {
    expect(WORKSHOP_CATALOG.armor).toEqual({ name: 'Важка броня', cost: 60, ticks: 24 });
    expect(WORKSHOP_CATALOG['light-armor']).toEqual({ name: 'Легка броня', cost: 50, ticks: 20, unlockedBy: 'armor' });
    expect(WORKSHOP_CATALOG.jammer).toEqual({ name: 'Глушник', cost: 50, ticks: 16 });
    expect(WORKSHOP_CATALOG.smoke).toEqual({ name: 'Димова шашка', cost: 30, ticks: 12, trophies: { demon: 1 }, brewed: true });
    expect(PROJECT_CATALOG.jammer).toMatchObject({ name: 'Глушник', cost: 80, prerequisite: 'grenade' });
    expect(HEAVY_PROJECTS.map((p) => p.id)).toContain('jammer');
  });

  it('базові переліки — без нових предметів (UI — з п29.10, бот — політикою з п29.11); ядро знає шашку', () => {
    expect(ITEM_IDS).toEqual(['medkit', 'grenade', 'optics', 'armor', 'gun-module']);
    expect(BREW_IDS).toEqual(['stim', 'shield', 'elixir']);
    expect(ALL_BREW_IDS).toEqual(['stim', 'shield', 'elixir', 'smoke']);
  });

  it('«Кузня»: легка броня — після протоколу броні, глушник — після свого протоколу', () => {
    const econ = { ...createEconomy('норма'), money: 1000 };
    const w = createWorkshop();
    const r = createResearch();
    expect(() => orderItem(econ, w, r, 'light-armor')).toThrow();
    expect(() => orderItem(econ, w, r, 'jammer')).toThrow();
    r.completed.push('armor', 'jammer');
    orderItem(econ, w, r, 'light-armor');
    orderItem(econ, w, r, 'jammer');
    expect(w.queue.map((o) => o.id)).toEqual(['light-armor', 'jammer']);
  });

  it('казан: шашку варить алхімік рівня 1 за трофей демона', () => {
    const econ = { ...createEconomy('норма'), money: 1000 };
    const w = createWorkshop();
    const r = createResearch();
    r.scientists.push({ id: 'в1', name: 'Зінаїда', spec: 'alchemist', done: LEVEL_THRESHOLDS[0] });
    const plan = createBasePlan();
    plan.places[7] = { kind: 'alchemy', level: 1 };
    expect(() => brewItem(econ, w, r, plan, 'smoke')).toThrow('Бракує трофеїв');
    r.trophies.demon = 1;
    brewItem(econ, w, r, plan, 'smoke');
    expect(r.trophies.demon).toBe(0);
    expect(w.brew[0].id).toBe('smoke');
  });
});

describe('п29.9: броня двох видів (EARS 13)', () => {
  const stocked = () => {
    const w = createWorkshop();
    w.store.armor = 1;
    w.store['light-armor'] = 1;
    return w;
  };

  it('легка: +1 HP і +2 AP; зняття вертає як було (поранений не «оздоровлюється»)', () => {
    const w = stocked();
    const s = makeSoldier('s1', 'Іван');
    equipItem(w, s, 'light-armor');
    expect([s.maxHp, s.hp, s.maxAp, s.armor]).toEqual([10 + LIGHT_ARMOR_HP_BONUS, 11, 10 + LIGHT_ARMOR_AP_BONUS, undefined]);
    expect(w.equipped.s1).toEqual({ armor: false, optics: false, medkit: false, grenade: false, light: true });
    expect(w.store['light-armor']).toBe(0);
    s.hp = 11;
    unequipItem(w, s, 'light-armor');
    expect([s.maxHp, s.hp, s.maxAp]).toEqual([10, 10, 10]);
    expect(w.equipped.s1).toBeUndefined();
    expect(w.store['light-armor']).toBe(1);
  });

  it('важка: броня 1 і −2 AP; з «Панциром» — броня 2 (і коли «Панцир» обрано вже в броні); знята — броня «Панцира»', () => {
    const w = stocked();
    const s = makeSoldier('s1', 'Іван');
    applyBranchBonus(s, 'plating');
    equipItem(w, s, 'armor');
    expect([s.armor, s.maxAp, s.maxHp]).toEqual([PLATING_ARMOR + HEAVY_ARMOR, 10 - HEAVY_ARMOR_AP_PENALTY, 10]);
    unequipItem(w, s, 'armor');
    expect([s.armor, s.maxAp]).toEqual([PLATING_ARMOR, 10]);
    const t = makeSoldier('s2', 'Олена');
    w.store.armor = 1;
    equipItem(w, t, 'armor');
    applyBranchBonus(t, 'plating');
    expect(t.armor).toBe(HEAVY_ARMOR + PLATING_ARMOR);
    unequipItem(w, t, 'armor');
    expect(t.armor).toBe(PLATING_ARMOR);
    const u = makeSoldier('s3', 'Павло');
    w.store.armor = 1;
    equipItem(w, u, 'armor');
    unequipItem(w, u, 'armor');
    expect(u.armor).toBeUndefined();
  });

  it('одна броня на бійця: другу не видати, стан не змінюється', () => {
    const w = stocked();
    const s = makeSoldier('s1', 'Іван');
    equipItem(w, s, 'armor');
    expect(() => equipItem(w, s, 'light-armor')).toThrow('Оперативник уже в броні: Важка броня');
    expect(w.store['light-armor']).toBe(1);
    unequipItem(w, s, 'armor');
    equipItem(w, s, 'light-armor');
    expect(() => equipItem(w, s, 'armor')).toThrow('Оперативник уже в броні: Легка броня');
  });

  it('у бою важка броня — мінус від кожного влучання по бійцеві (мінімум 1)', () => {
    const w = stocked();
    const s = makeSoldier('s1', 'Іван');
    s.pos = at(2, 2);
    equipItem(w, s, 'armor');
    const a = foe('a0', at(5, 2));
    const st = createGame({ map: openMap(), units: [s, a], rng: minRoll, startingSide: 'alien' });
    resolveAttack(st, 'a0', 's1', 'snap');
    const shot = st.log.find((e) => e.type === 'shot');
    expect(shot).toMatchObject({ hit: true, damage: a.weapon.damage[0] - HEAVY_ARMOR });
  });

  it('загиблий: легка й важка броня — на склад (equipment_returned)', () => {
    const w = stocked();
    const s1 = makeSoldier('s1', 'Іван');
    const s2 = makeSoldier('s2', 'Олена');
    equipItem(w, s1, 'armor');
    equipItem(w, s2, 'light-armor');
    removeLostEquipment(w, [s1, s2]);
    expect([w.store.armor, w.store['light-armor']]).toEqual([1, 1]);
    expect(w.log.filter((e) => e.type === 'equipment_returned').map((e) => e.type === 'equipment_returned' && e.items)).toEqual([
      ['armor'],
      ['light-armor'],
    ]);
  });

  it('міграція: «Композитна» (+2 HP, без броні) стає важкою; з «Панциром» — броня 2; нова важка — без змін', () => {
    const w = createWorkshop();
    const old = makeSoldier('s1', 'Іван');
    old.maxHp = 12;
    old.hp = 12;
    const wounded = makeSoldier('s2', 'Олена');
    wounded.maxHp = 12;
    wounded.hp = 5;
    wounded.armor = PLATING_ARMOR;
    const fresh = makeSoldier('s3', 'Павло');
    fresh.armor = HEAVY_ARMOR;
    fresh.maxAp = 8;
    fresh.ap = 8;
    const bare = makeSoldier('s4', 'Ліда');
    for (const id of ['s1', 's2', 's3']) w.equipped[id] = { armor: true, optics: false, medkit: false, grenade: false };
    migrateCompositeArmor(w, [old, wounded, fresh, bare], (id) => (id === 's2' ? PLATING_ARMOR : 0));
    expect([old.maxHp, old.hp, old.armor, old.maxAp]).toEqual([10, 10, HEAVY_ARMOR, 8]);
    expect([wounded.maxHp, wounded.hp, wounded.armor, wounded.maxAp]).toEqual([10, 5, PLATING_ARMOR + HEAVY_ARMOR, 8]);
    expect([fresh.maxHp, fresh.armor, fresh.maxAp]).toEqual([10, HEAVY_ARMOR, 8]);
    expect([bare.maxHp, bare.armor, bare.maxAp]).toEqual([10, undefined, 10]);
  });

  it('сейв v8 до п29.9 з «Композитною» на бійці вантажиться (EARS 15): боєць у важкій; новий сейв — байт у байт', () => {
    const p = createParty(42);
    const s = p.roster.soldiers[0];
    const hp = s.maxHp;
    p.workshop.store.armor = 1;
    equipItem(p.workshop, s, 'armor');
    const now = serializeParty(p, 'T');
    expect(serializeParty(deserializeParty(now), 'T')).toBe(now);
    // сейв до п29.9: «Композитна» — +2 maxHp, без броні й без −AP
    const old = JSON.parse(now);
    const so = old.state.roster.soldiers[0];
    so.maxHp = hp + 2;
    so.hp = hp + 2;
    so.maxAp = 10;
    so.ap = 10;
    delete so.armor;
    const back = deserializeParty(JSON.stringify(old));
    const b = back.roster.soldiers[0];
    expect([b.maxHp, b.hp, b.armor, b.maxAp]).toEqual([hp, hp, HEAVY_ARMOR, 10 - HEAVY_ARMOR_AP_PENALTY]);
  });

  it('сейв із двома бронями на бійці — «Пошкоджені дані збереження: Кузня»', () => {
    const p = createParty(42);
    const d = JSON.parse(serializeParty(p, 'T'));
    d.state.workshop.equipped = { [p.roster.soldiers[0].id]: { armor: true, optics: false, medkit: false, grenade: false, light: true } };
    expect(() => deserializeParty(JSON.stringify(d))).toThrow('Пошкоджені дані збереження: Кузня');
  });
});

describe('п29.9: слоти й витратники в бій (рішення власника «Свій слот кожному»)', () => {
  it('шашка й глушник — по одному на бійця, разом із гранатою; у бій — поля лише за наявності; витрачені зникають', () => {
    const w = createWorkshop();
    w.store.smoke = 2;
    w.store.jammer = 2;
    w.store.grenade = 1;
    const s = makeSoldier('s1', 'Іван');
    const t = makeSoldier('s2', 'Олена');
    equipItem(w, s, 'smoke');
    equipItem(w, s, 'jammer');
    equipItem(w, s, 'grenade');
    expect(() => equipItem(w, s, 'smoke')).toThrow('Предмет уже при оперативникові: Димова шашка');
    equipItem(w, t, 'smoke');
    const items = deployConsumables(w, [s, t]);
    expect(items).toEqual({
      s1: { medkit: false, grenade: true, smoke: true, jammer: true },
      s2: { medkit: false, grenade: false, smoke: true },
    });
    items.s1.smoke = false;
    settleConsumables(w, [s, t], items);
    expect(w.equipped.s1).toEqual({ armor: false, optics: false, medkit: false, grenade: true, jammer: true });
    expect(w.equipped.s2?.smoke).toBe(true);
    unequipItem(w, s, 'jammer');
    expect(w.equipped.s1?.jammer).toBeUndefined();
    expect(w.store.jammer).toBe(2);
  });

  it('загиблий: шашка й глушник зникають (equipment_lost)', () => {
    const w = createWorkshop();
    w.store.smoke = 1;
    w.store.jammer = 1;
    const s = makeSoldier('s1', 'Іван');
    equipItem(w, s, 'smoke');
    equipItem(w, s, 'jammer');
    removeLostEquipment(w, [s]);
    expect(w.log.at(-1)).toEqual({ type: 'equipment_lost', soldierId: 's1', items: ['smoke', 'jammer'] });
    expect([w.store.smoke, w.store.jammer]).toEqual([0, 0]);
  });
});

describe('п29.9: «Димова шашка» (EARS 12)', () => {
  it('кидок: 4 AP, хрест без стін, подія smoke; витратник один на бій; RNG не витягає', () => {
    const s = op('p0', at(2, 2));
    let rolls = 0;
    const st = withItems(
      battle([s, foe('a0', at(15, 15))], openMap(20, 20, ['6,5']), () => {
        rolls++;
        return 0;
      }),
      'p0',
      { smoke: true }
    );
    const cells = throwSmoke(st, 'p0', at(5, 5));
    expect(cells).toEqual([at(5, 5), at(4, 5), at(5, 6), at(5, 4)]);
    expect(s.ap).toBe(10 - SMOKE_AP_COST);
    expect(st.items?.p0.smoke).toBe(false);
    expect(st.log.at(-1)).toEqual({ type: 'smoke', unitId: 'p0', center: at(5, 5), cells });
    expect(rolls).toBe(0);
    expect(() => throwSmoke(st, 'p0', at(5, 5))).toThrow('Шашки немає');
  });

  it('відмови: AP, дальність 6, край мапи, стіна на лінії — без зміни стану', () => {
    const s = op('p0', at(2, 2));
    const st = withItems(battle([s, foe('a0', at(15, 15))], openMap(20, 20, ['4,2'])), 'p0', { smoke: true });
    expect(() => throwSmoke(st, 'p0', at(2, 2 + SMOKE_RANGE + 1))).toThrow('поза дальністю');
    expect(() => throwSmoke(st, 'p0', at(-1, 2))).toThrow('за межами мапи');
    expect(() => throwSmoke(st, 'p0', at(6, 2))).toThrow('Немає лінії кидка');
    s.ap = SMOKE_AP_COST - 1;
    expect(() => throwSmoke(st, 'p0', at(2, 5))).toThrow('Недостатньо очок дій');
    expect(st.smoke).toBeUndefined();
    expect(st.items?.p0.smoke).toBe(true);
  });

  it('хмара закриває лінію обом сторонам; хто в хмарі — видно лише впритул і сам бачить лише впритул', () => {
    const s = op('p0', at(2, 5));
    const a = foe('a0', at(10, 5));
    const hid = foe('a1', at(6, 6));
    const st = withItems(battle([s, a, hid]), 'p0', { smoke: true });
    expect(hasLineOfSight(st, s.pos, a.pos, 'player')).toBe(true);
    expect(seenEnemies(st, 'player').map((u) => u.id)).toEqual(['a0', 'a1']);
    throwSmoke(st, 'p0', at(6, 5)); // хрест: (6,5), (7,5), (5,5), (6,6), (6,4)
    expect(hasLineOfSight(st, s.pos, a.pos, 'player')).toBe(false);
    expect(hasLineOfSight(st, a.pos, s.pos, 'alien')).toBe(false);
    expect(seenEnemies(st, 'player').map((u) => u.id)).toEqual([]);
    expect(seenEnemies(st, 'alien').map((u) => u.id)).toEqual([]);
    expect(hasLineOfSight(st, at(6, 7), hid.pos, 'player')).toBe(true); // впритул — видно
    expect(hasLineOfSight(st, hid.pos, at(6, 9), 'alien')).toBe(false); // з хмари назовні — лише впритул
    expect(() => resolveAttack(st, 'p0', 'a0', 'snap')).toThrow('Немає лінії вогню');
    expect(hasTerrainLine(st, s.pos, a.pos)).toBe(true); // лінія кидка хмари не бачить
  });

  it('граната в хмару летить; дозор крізь хмару не стріляє (без хмари — стріляє)', () => {
    const s = op('p0', at(2, 5));
    const a = foe('a0', at(9, 5));
    const st = withItems(battle([s, a]), 'p0', { smoke: true });
    st.items!.p0.grenade = true;
    throwSmoke(st, 'p0', at(6, 5));
    s.ap = 10;
    expect(throwGrenade(st, 'p0', at(6, 5)).affected).toEqual([]);
    const watchAndWalk = (g: GameState): boolean => {
      setOverwatch(g, 'p0');
      endTurn(g);
      moveUnit(g, 'a0', [at(9, 4)]); // ворог іде за хмарою в лінії дозору
      return g.log.some((e) => e.type === 'shot');
    };
    expect(watchAndWalk(st)).toBe(false);
    expect(watchAndWalk(battle([op('p0', at(2, 5)), foe('a0', at(9, 5))]))).toBe(true);
  });

  it('промінь Вартового крізь хмару не йде (аудит PR #618); боєць у хмарі впритул — дістає', () => {
    const w = makeEnemy('warden', 'w0', 0, at(2, 5));
    const near = op('p0', at(3, 5)); // у хмарі впритул до Вартового
    const mid = op('p3', at(5, 5));
    const hidden = op('p1', at(8, 5)); // у хмарі далеко — промінь до нього не доходить
    const st = createGame({ map: openMap(), units: [w, near, mid, hidden], rng: minRoll, startingSide: 'alien' });
    st.smoke = [{ cells: [at(3, 5), at(8, 5)], left: 3, side: 'player' }];
    resolveAttack(st, 'w0', 'p0', 'aimed');
    expect(st.log.filter((e) => e.type === 'shot').map((e) => e.type === 'shot' && e.targetId)).toEqual(['p0', 'p3']);
    expect(hidden.hp).toBe(10);
  });

  it('порожня хмара — відмова: усі клітинки хреста — стіни чи край мапи', () => {
    const s = op('p0', at(2, 2));
    const st = withItems(battle([s, foe('a0', at(9, 9))], openMap(20, 20, ['0,5', '1,5', '0,4', '0,6'])), 'p0', { smoke: true });
    expect(() => throwSmoke(st, 'p0', at(0, 5))).toThrow('Хмарі немає місця');
    expect([s.ap, st.items?.p0.smoke, st.smoke]).toEqual([10, true, undefined]);
  });

  it('хмара сторони ворогів рахує початки ходу ворогів — теж 3 ходи кожної сторони', () => {
    const st = withItems(battle([op('p0', at(2, 2)), foe('a0', at(9, 9))]), 'a0', { smoke: true });
    endTurn(st);
    throwSmoke(st, 'a0', at(9, 6));
    round(st);
    round(st);
    endTurn(st); // третій хід загону — ще в хмарі
    expect(smokeCells(st)?.size).toBe(5);
    endTurn(st);
    expect(st.smoke).toBeUndefined();
  });

  it('хмара стоїть 3 ходи кожної сторони і зникає на початку 4-го ходу загону (подія smoke_end)', () => {
    const s = op('p0', at(2, 2));
    const st = withItems(battle([s, foe('a0', at(15, 15))]), 'p0', { smoke: true });
    throwSmoke(st, 'p0', at(5, 5));
    round(st);
    round(st);
    expect(smokeCells(st)?.size).toBe(5);
    endTurn(st); // третій хід ворогів — ще в хмарі
    expect(smokeCells(st)?.size).toBe(5);
    endTurn(st);
    expect(smokeCells(st)).toBeUndefined();
    expect(st.smoke).toBeUndefined();
    expect(st.log.filter((e) => e.type === 'smoke_end')).toHaveLength(1);
  });

  it('дві хмари живуть кожна своїм строком', () => {
    const s = op('p0', at(2, 2));
    const t = op('p1', at(3, 2));
    const st = withItems(withItems(battle([s, t, foe('a0', at(15, 15))]), 'p0', { smoke: true }), 'p1', { smoke: true });
    throwSmoke(st, 'p0', at(5, 5));
    round(st);
    throwSmoke(st, 'p1', at(5, 8));
    round(st);
    round(st);
    expect(st.smoke?.map((c) => c.cells[0])).toEqual([at(5, 8)]);
  });
});

describe('п29.9: «Глушник» (EARS 12)', () => {
  it('голем і трутні в радіусі 3 пропускають наступний хід (AP 0, подія jammed) і втрачають дозор; далі — як завжди', () => {
    const s = op('p0', at(5, 5));
    const golem = makeEnemy('golem', 'g0', 0, at(8, 8));
    const drone = makeEnemy('swarm', 'd0', 1, at(2, 5));
    const far = makeEnemy('swarm', 'd1', 2, at(9, 5));
    const demon = makeEnemy('demon', 'x0', 3, at(6, 6));
    const st = withItems(battle([s, golem, drone, far, demon]), 'p0', { jammer: true });
    golem.overwatch = true;
    expect(useJammer(st, 'p0')).toEqual(['g0', 'd0']);
    expect(golem.overwatch).toBe(false);
    expect(s.ap).toBe(10 - JAM_AP_COST);
    expect(st.items?.p0.jammer).toBe(false);
    expect(st.log.at(-1)).toEqual({ type: 'jam', unitId: 'p0', targets: ['g0', 'd0'] });
    endTurn(st);
    expect([golem.ap, drone.ap, far.ap, demon.ap]).toEqual([0, 0, far.maxAp, demon.maxAp]);
    expect(st.log.filter((e) => e.type === 'jammed').map((e) => e.type === 'jammed' && e.unitId)).toEqual(['g0', 'd0']);
    expect(golem.jammed).toBeUndefined();
    round(st);
    expect(golem.ap).toBe(golem.maxAp);
    endTurn(st);
    expect(() => useJammer(st, 'p0')).toThrow('Глушника немає');
  });

  it('радіус — Чебишов 3, стіни не заважають; боси й свої турелі — ні; без цілей теж спрацьовує', () => {
    const s = op('p0', at(5, 5));
    const queen = makeEnemy('queen', 'q0', 0, at(6, 5));
    const warden = makeEnemy('warden', 'w0', 2, at(5, 7));
    const theirs = makeUnit({ id: 'x0', side: 'alien', pos: at(4, 4), turret: true }); // турель іншої сторони — не голем і не рій
    const turret = makeUnit({ id: 't0', side: 'player', pos: at(4, 5), turret: true });
    const behind = makeEnemy('golem', 'g0', 1, at(5 + JAM_RADIUS, 5 + JAM_RADIUS));
    const st = withItems(battle([s, queen, warden, theirs, turret, behind], openMap(20, 20, ['6,6', '7,7'])), 'p0', { jammer: true });
    expect(useJammer(st, 'p0')).toEqual(['g0']);
    const st2 = withItems(battle([op('p0', at(5, 5)), foe('a0', at(15, 15))]), 'p0', { jammer: true });
    expect(useJammer(st2, 'p0')).toEqual([]);
  });

  it('відмови: AP, не свій хід — без зміни стану', () => {
    const s = op('p0', at(5, 5));
    const golem = makeEnemy('golem', 'g0', 0, at(6, 5));
    const st = withItems(battle([s, golem]), 'p0', { jammer: true });
    s.ap = JAM_AP_COST - 1;
    expect(() => useJammer(st, 'p0')).toThrow('Недостатньо очок дій для глушника');
    expect(golem.jammed).toBeUndefined();
    s.ap = 10;
    endTurn(st);
    expect(() => useJammer(st, 'p0')).toThrow();
    expect(st.items?.p0.jammer).toBe(true);
  });

  it('заглушений, що загинув до свого ходу, події jammed не дає', () => {
    const s = op('p0', at(5, 5));
    const golem = makeEnemy('golem', 'g0', 0, at(6, 5));
    const st = withItems(battle([s, golem, foe('a1', at(15, 15))]), 'p0', { jammer: true });
    useJammer(st, 'p0');
    golem.alive = false;
    endTurn(st);
    expect(st.log.some((e) => e.type === 'jammed')).toBe(false);
    expect(golem.jammed).toBeUndefined();
  });
});
