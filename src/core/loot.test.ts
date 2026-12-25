// src/core/loot.test.ts
// п75.3 (Т.722; ADR-0352 п. 5–12, 17–22, EARS 4–14, 18, 20): шість виробів зі здобичі — «Кузня», один слот бійця, дії в бою.
// Рішення власника на картці п75.3: «Отрута рою» — лише постріл; «Плащ тіні» знімає будь-яка атака; «Стрибок» — лише на
// клітинку, яку бачить загін, «Авто» ним не користується.

import { describe, expect, it } from 'vitest';
import { aiStep } from './ai';
import { botTurn } from './ai-bot';
import { makeNode } from './assault';
import {
  FUSE_DAMAGE,
  GRENADE_AP_COST,
  GRENADE_DAMAGE,
  GRENADE_RANGE,
  VENOM_DAMAGE,
  WARD_AMOUNT,
  WEB_AP,
  castRoleWard,
  createGame,
  detonate,
  endTurn,
  hiddenFrom,
  launchShell,
  makeUnit,
  moveUnit,
  mulberry32,
  preciseShot,
  resolveAttack,
  seenEnemies,
  setOverwatch,
  shootBarrel,
  steamJet,
  throwGrenade,
  type GameMap,
  type GameState,
  type RNG,
  type StatefulRng,
  type Unit,
  type UnitItems,
  type Vec2,
} from './combat';
import { createBasePlan } from './base';
import { createEconomy } from './economy';
import { BLINK_AP, BLINK_RANGE, makeEnemy, type EnemyKind } from './enemies';
import { throwWeb, useBlink } from './loot';
import { makeAnchor, makeSoldier } from './mission';
import { createResearch } from './research';
import { createParty, deserializeParty, serializeParty } from './save';
import { applyMissionResult } from './squad';
import { WEAPONS } from './weapons';
import {
  LOOT_IDS,
  WORKSHOP_CATALOG,
  createWorkshop,
  deployConsumables,
  equipItem,
  isLootItem,
  itemUnlocked,
  orderItem,
  removeLostEquipment,
  settleConsumables,
  unequipItem,
  workshopTick,
  type LootItemId,
} from './workshop';

const minRoll: RNG = () => 0; // влучання, найменша шкода
const at = (x: number, y: number): Vec2 => ({ x, y });
const openMap = (blocked: string[] = []): GameMap => ({ width: 24, height: 24, blocked: new Set(blocked) });
const op = (id: string, pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, ...init });
const foe = (kind: EnemyKind, id: string, pos: Vec2): Unit => makeEnemy(kind, id, 0, pos);
const kit = (loot?: LootItemId, more: Partial<UnitItems> = {}): UnitItems => ({
  medkit: false,
  grenade: false,
  ...more,
  ...(loot ? { loot } : {}),
});
const battle = (units: Unit[], items: Record<string, UnitItems> = {}, map = openMap(), rng: RNG = minRoll): GameState =>
  createGame({ map, units, items, rng });
const types = (s: GameState, from = 0): string[] => s.log.slice(from).map((e) => e.type);
const last = <T extends string>(s: GameState, type: T) => s.log.filter((e) => e.type === type).at(-1);
const sturdy = (kind: EnemyKind, id: string, pos: Vec2): Unit => Object.assign(foe(kind, id, pos), { hp: 99, maxHp: 99 });

describe('п75.3: «Кузня» і слот бійця (EARS 4, 5, 12, 13)', () => {
  it('каталог — ціни п75.6; протоколу не треба; усі шість — у переліку', () => {
    const line = LOOT_IDS.map((id) => {
      const d = WORKSHOP_CATALOG[id];
      return [d.name, d.cost, d.ticks, d.trophies];
    });
    expect(line).toEqual([
      ['Отрута рою', 90, 24, { swarm: 60 }],
      ['Вибухова суміш', 90, 24, { bomber: 15 }],
      ['Тенета', 120, 32, { weaver: 8 }],
      ['Плащ тіні', 120, 32, { shadow: 6 }],
      ['Руна оберегу', 120, 32, { caster: 3 }],
      ['Стрибок', 150, 32, { blinker: 2 }],
    ]);
    for (const id of LOOT_IDS) expect(itemUnlocked({ completed: [] }, id)).toBe(true);
    expect([isLootItem('web'), isLootItem('jammer')]).toEqual([true, false]);
  });

  it('замовлення без протоколу списує кредити й трофеї; трофеїв бракує — відмова, стан той самий', () => {
    const econ = createEconomy();
    econ.money = 1000;
    const w = createWorkshop();
    const r = createResearch();
    r.trophies.weaver = 3;
    expect(() => orderItem(econ, w, r, 'web')).toThrow('Бракує трофеїв: ткач 3 з 8');
    expect([econ.money, r.trophies.weaver, w.queue.length, w.log.length]).toEqual([1000, 3, 0, 0]);
    r.trophies.weaver = 9;
    orderItem(econ, w, r, 'web', 'норма', createBasePlan());
    expect([econ.money, r.trophies.weaver]).toEqual([880, 1]);
    for (let i = 0; i < 32; i++) workshopTick(w);
    expect(w.store.web).toBe(1);
  });

  it('один виріб на бійця: другий — відмова; знятий — на склад, порожній запис не лишається', () => {
    const w = createWorkshop();
    const s = makeSoldier('s1', 'Іван');
    expect(() => equipItem(w, s, 'venom')).toThrow('Предмета немає на складі: Отрута рою');
    w.store.venom = 2;
    w.store.rune = 1;
    equipItem(w, s, 'venom');
    expect(w.equipped.s1).toEqual({ armor: false, optics: false, medkit: false, grenade: false, loot: 'venom' });
    expect(() => equipItem(w, s, 'rune')).toThrow('Оперативник уже має виріб зі здобичі: Отрута рою');
    expect(() => equipItem(w, s, 'venom')).toThrow('Предмет уже при оперативникові: Отрута рою');
    expect(() => unequipItem(w, s, 'rune')).toThrow('Предмета немає на оперативникові: Руна оберегу');
    expect([w.store.venom, w.store.rune]).toEqual([1, 1]);
    unequipItem(w, s, 'venom');
    expect(w.equipped.s1).toBeUndefined();
    expect(w.store.venom).toBe(2);
    expect(w.log).toEqual([
      { type: 'equip', soldierId: 's1', id: 'venom' },
      { type: 'unequip', soldierId: 's1', id: 'venom' },
    ]);
  });

  it('після бою вжитий виріб лишається в живого, а в наступному бою діє знову; загиблого — на склад', () => {
    const w = createWorkshop();
    const s = makeSoldier('s1', 'Іван');
    w.store.web = 1;
    equipItem(w, s, 'web');
    const items = deployConsumables(w, [s]);
    expect(items.s1).toEqual({ medkit: false, grenade: false, loot: 'web' });
    items.s1.lootUsed = true;
    settleConsumables(w, [s], items);
    expect(w.equipped.s1.loot).toBe('web');
    expect(deployConsumables(w, [s]).s1.lootUsed).toBeUndefined();
    removeLostEquipment(w, [s]);
    expect([w.equipped.s1, w.store.web]).toEqual([undefined, 1]);
    expect(w.log.at(-1)).toEqual({ type: 'equipment_returned', soldierId: 's1', items: ['web'] });
  });

  it('сейв: слот — лише за наявності, туди й назад той самий; чужий ключ — пошкоджений сейв; старий склад — нулі', () => {
    const p = createParty(7, 'норма');
    expect(serializeParty(p)).not.toContain('"loot"');
    const s = p.roster.soldiers[0];
    p.workshop.store.cloak = 1;
    equipItem(p.workshop, s, 'cloak');
    const json = serializeParty(p);
    const q = deserializeParty(json);
    expect(q.workshop.equipped[s.id].loot).toBe('cloak');
    expect(serializeParty(q)).toBe(json);
    expect(() => deserializeParty(json.replace('"loot":"cloak"', '"loot":"jammer"'))).toThrow('Пошкоджені дані збереження: Кузня');
    const old = JSON.parse(serializeParty(createParty(7, 'норма')));
    for (const id of LOOT_IDS) delete old.state.workshop.store[id];
    expect(deserializeParty(JSON.stringify(old)).workshop.store).toEqual(createWorkshop().store);
  });
});

describe('п75.3: «Отрута рою» — перший влучний постріл (EARS 6)', () => {
  const duel = (loot?: LootItemId, target = sturdy('demon', 'a1', at(5, 2)), init: Partial<Unit> = {}) =>
    battle([op('s1', at(2, 2), { ap: 40, maxAp: 40, ...init }), target], { s1: kit(loot, { grenade: true }) });

  it('+3 до першого влучання, далі — без надбавки; подія — перед пострілом', () => {
    const s = duel('venom');
    const base = resolveAttack(duel(), 's1', 'a1', 'aimed').shots[0].damage;
    const from = s.log.length;
    expect(resolveAttack(s, 's1', 'a1', 'aimed').shots[0].damage).toBe(base + VENOM_DAMAGE);
    expect(types(s, from)).toEqual(['loot', 'shot']);
    expect(s.log[from]).toEqual({ type: 'loot', unitId: 's1', id: 'venom', bonus: 3 });
    expect(resolveAttack(s, 's1', 'a1', 'aimed').shots[0].damage).toBe(base);
  });

  it('промах надбавки не витрачає', () => {
    let roll = 0.999;
    const s = battle(
      [op('s1', at(2, 2), { ap: 40, maxAp: 40 }), sturdy('demon', 'a1', at(5, 2))],
      { s1: kit('venom') },
      openMap(),
      () => roll
    );
    expect(resolveAttack(s, 's1', 'a1', 'aimed').shots[0].hit).toBe(false);
    expect(s.items!.s1.lootUsed).toBeUndefined();
    roll = 0;
    resolveAttack(s, 's1', 'a1', 'aimed');
    expect(s.items!.s1.lootUsed).toBe(true);
  });

  it('+3 — до броні й після множника «Точного пострілу»', () => {
    const golem = (): Unit => Object.assign(sturdy('golem', 'a1', at(5, 2)), { armor: 2 });
    const plain = duel(undefined, golem());
    const venom = duel('venom', golem());
    const shot = (s: GameState): number => resolveAttack(s, 's1', 'a1', 'aimed').shots[0].damage;
    const [dmin] = op('x', at(0, 0)).weapon.damage;
    expect(shot(plain)).toBe(Math.max(1, dmin - 2));
    expect(shot(venom)).toBe(dmin + 3 - 2);
    const sniper = duel('venom');
    sniper.roles = { s1: { role: 'sniper', used: false } };
    expect(preciseShot(sniper, 's1', 'a1').shots[0].damage).toBe(Math.floor(dmin * 1.5) + 3);
  });

  it('постріл з дозору — теж влучання; граната й струмінь — ні', () => {
    const s = duel('venom', sturdy('demon', 'a1', at(5, 4)));
    setOverwatch(s, 's1');
    endTurn(s);
    moveUnit(s, 'a1', [at(5, 3)]);
    expect(types(s)).toContain('loot');

    const g = duel('venom');
    expect(throwGrenade(g, 's1', at(5, 2)).damage).toBe(GRENADE_DAMAGE[0]);
    expect(g.items!.s1.lootUsed).toBeUndefined();

    const j = duel('venom', sturdy('demon', 'a1', at(4, 2)), { weapon: WEAPONS.jet });
    expect(steamJet(j, 's1', at(1, 0)).damage).toBe(WEAPONS.jet.damage[0]);
    expect(j.items!.s1.lootUsed).toBeUndefined();
  });

  it('RNG — ті самі кидки, що й без виробу', () => {
    const run = (loot?: LootItemId): unknown => {
      const s = battle(
        [op('s1', at(2, 2)), sturdy('demon', 'a1', at(5, 2))],
        { s1: kit(loot, { grenade: true }) },
        openMap(),
        mulberry32(7)
      );
      resolveAttack(s, 's1', 'a1', 'snap');
      throwGrenade(s, 's1', at(5, 2));
      expect(s.items!.s1.lootUsed).toBe(loot ? true : undefined);
      return (s.rng as StatefulRng).state;
    };
    expect(run('venom')).toBe(run());
    expect(run('fuse')).toBe(run());
  });
});

describe('п75.3: «Вибухова суміш» — перший вибух (EARS 7)', () => {
  it('граната +2 усім у зоні, раз за бій; наступний снаряд — без надбавки', () => {
    const s = battle(
      [
        op('s1', at(2, 2), { ap: 40, maxAp: 40, weapon: WEAPONS.launcher }),
        sturdy('demon', 'a1', at(6, 2)),
        sturdy('demon', 'a2', at(7, 2)),
      ],
      { s1: kit('fuse', { grenade: true }) }
    );
    throwGrenade(s, 's1', at(6, 2));
    expect(last(s, 'grenade')).toMatchObject({ hits: [5, 5].map((damage, i) => ({ unitId: 'a' + (i + 1), damage })) });
    expect(types(s)).toEqual(['loot', 'grenade']);
    expect(launchShell(s, 's1', at(6, 2)).damage).toBe(GRENADE_DAMAGE[0]);
  });

  it('снаряд «Грому» першим — теж +2; бочка ланцюга й постріл — без надбавки', () => {
    const map: GameMap = { ...openMap(), low: new Set(['7,2']), barrels: new Set(['7,2']) };
    const s = battle(
      [op('s1', at(2, 2), { ap: 40, maxAp: 40, weapon: WEAPONS.launcher }), sturdy('demon', 'a1', at(6, 2))],
      { s1: kit('fuse') },
      map
    );
    expect(launchShell(s, 's1', at(6, 2)).damage).toBe(GRENADE_DAMAGE[0] + FUSE_DAMAGE);
    expect(last(s, 'grenade')).toMatchObject({ barrel: true, hits: [{ unitId: 'a1', damage: GRENADE_DAMAGE[0] }] });
    const b = battle([op('s1', at(2, 2), { ap: 40, maxAp: 40 })], { s1: kit('fuse') }, map);
    shootBarrel(b, 's1', at(7, 2), 'aimed');
    expect(b.items!.s1.lootUsed).toBeUndefined();
  });
});

describe('п75.3: «Тенета» бійця (EARS 8)', () => {
  const net = (foes: Unit[], map = openMap()): GameState => battle([op('s1', at(2, 5))].concat(foes), { s1: kit('web') }, map);

  it('4 AP, сітка 3 × 3 на два ходи ворогів: −4 AP тому, хто починає хід у ній; далі зникає', () => {
    const a1 = sturdy('demon', 'a1', at(8, 5));
    const a2 = sturdy('demon', 'a2', at(12, 5));
    const s = net([a1, a2]);
    const cells = throwWeb(s, 's1', at(7, 5));
    expect(cells).toHaveLength(9);
    expect(s.units[0].ap).toBe(s.units[0].maxAp - GRENADE_AP_COST);
    expect(last(s, 'web')).toMatchObject({ unitId: 's1', own: true });
    endTurn(s);
    expect([a1.ap, a2.ap]).toEqual([a1.maxAp - WEB_AP, a2.maxAp]);
    expect(last(s, 'web_caught')).toEqual({ type: 'web_caught', unitId: 'a1', own: true });
    endTurn(s);
    expect(s.webs).toHaveLength(1);
    expect(s.units[0].ap).toBe(s.units[0].maxAp); // свого бійця сітка не ловить
    endTurn(s);
    expect(a1.ap).toBe(a1.maxAp - WEB_AP);
    endTurn(s);
    expect(s.webs).toBeUndefined();
    expect(types(s).slice(-2)).toEqual(['web_end', 'turn']);
    expect(last(s, 'web_end')).toMatchObject({ own: true }); // п75.4: сітка бійця тане своїм виглядом
    endTurn(s);
    expect(a1.ap).toBe(a1.maxAp);
  });

  it('свого бійця в сітці не чіпає; боса, якір і вузол щита — теж; тенета Ткача — ловлять загін, як досі', () => {
    const bosses = (['queen', 'warden', 'avatar'] as const).map((k, i) => foe(k, 'b' + i, at(6 + i, 4)));
    const anchor = Object.assign(sturdy('demon', 'n1', at(6, 5)), { anchor: true });
    const node = Object.assign(sturdy('demon', 'n2', at(8, 5)), { node: true });
    const plain = sturdy('demon', 'a1', at(7, 6));
    const s = net([...bosses, anchor, node, plain]);
    s.units.push(op('s2', at(7, 5)));
    throwWeb(s, 's1', at(7, 5));
    s.webs!.push({ cells: [at(2, 5), at(7, 6)], left: 2, by: 'w1' });
    endTurn(s);
    expect(s.log.filter((e) => e.type === 'web_caught')).toEqual([{ type: 'web_caught', unitId: 'a1', own: true }]);
    endTurn(s);
    expect(s.log.filter((e) => e.type === 'web_caught').slice(1)).toEqual([{ type: 'web_caught', unitId: 's1' }]);
    expect(s.webs!.map((w) => w.left)).toEqual([1, 1]);
  });

  it('відмови — з причиною й без витрат: удруге, AP, край мапи, дальність, лінія, самі стіни, не свій виріб', () => {
    const wall = Array.from({ length: 24 }, (_, y) => '5,' + y);
    const s = net([], openMap(wall));
    const u = s.units[0];
    const refuse = (c: Vec2, text: string): void => {
      const before = JSON.stringify([s.units, s.items, s.webs, s.log]);
      expect(() => throwWeb(s, 's1', c)).toThrow(text);
      expect(JSON.stringify([s.units, s.items, s.webs, s.log])).toBe(before);
    };
    refuse(at(-1, 5), 'Епіцентр за межами мапи');
    refuse(at(2 + GRENADE_RANGE + 1, 5), 'Епіцентр поза дальністю кидка');
    refuse(at(7, 5), 'Немає лінії кидка');
    u.ap = GRENADE_AP_COST - 1;
    refuse(at(3, 5), 'Недостатньо очок дій для кидка');
    u.ap = u.maxAp;
    throwWeb(s, 's1', at(3, 5));
    u.ap = u.maxAp;
    refuse(at(3, 5), '«Тенета» вже кинуто в цьому бою');
    s.items!.s1 = kit('blink');
    refuse(at(3, 5), 'Виробу немає');
    const box = net([], openMap(['3', '4', '5'].flatMap((x) => [4, 5, 6].map((y) => x + ',' + y))));
    expect(() => throwWeb(box, 's1', at(3, 5))).not.toThrow(); // клітинка бійця — теж у сітці
    const far = battle(
      [op('s1', at(1, 5))],
      { s1: kit('web') },
      openMap(['3', '4', '5'].flatMap((x) => [4, 5, 6].map((y) => x + ',' + y)))
    );
    expect(() => throwWeb(far, 's1', at(4, 5))).toThrow('Немає лінії кидка');
    endTurn(far);
    expect(() => throwWeb(far, 's1', at(2, 5))).toThrow('Зараз хід не сторони');
  });

  it('«Авто» кидає, коли в сітку потрапляє двоє; одного, боса чи вже спійманих — ні', () => {
    const thrown = (foes: Unit[], prep: (s: GameState) => void = () => undefined): boolean => {
      const s = net(foes);
      prep(s);
      botTurn(s);
      return types(s).includes('web');
    };
    const pair = (): Unit[] => [sturdy('demon', 'a1', at(7, 4)), sturdy('demon', 'a2', at(7, 6))];
    expect(thrown(pair())).toBe(true);
    expect(thrown(pair().slice(1))).toBe(false);
    expect(thrown([pair()[0], foe('queen', 'q', at(7, 6))])).toBe(false);
    expect(thrown(pair(), (s) => (s.webs = [{ cells: [at(7, 4)], left: 2, by: 's9', side: 'player' }]))).toBe(false);
    expect(thrown(pair(), (s) => (s.items!.s1.lootUsed = true))).toBe(false);
    expect(thrown(pair(), (s) => ((s.units[0].hp = 0), (s.units[0].alive = false)))).toBe(false);
  });
});

describe('п75.3: «Авто» й «Тенета» — межі (аудит PR #1236)', () => {
  const run = (units: Unit[], map = openMap(), prep: (s: GameState) => void = () => undefined): GameState => {
    const s = battle(units, { s1: kit('web') }, map);
    prep(s);
    botTurn(s);
    return s;
  };
  const pair = (): Unit[] => [sturdy('demon', 'a1', at(7, 4)), sturdy('demon', 'a2', at(7, 6))];

  it('край мапи: центр — лише на мапі', () => {
    const s = run([op('s1', at(3, 3)), sturdy('demon', 'a1', at(6, 0)), sturdy('demon', 'a2', at(8, 0))]);
    expect(last(s, 'web')).toMatchObject({ center: at(7, 0) });
  });

  it('пару ворогів за стіною бачить лише напарник — кидка немає', () => {
    const wall = Array.from({ length: 24 }, (_, y) => '5,' + y);
    const s = run([op('s1', at(3, 5)), op('s2', at(9, 9))].concat(pair()), openMap(wall));
    expect(types(s)).not.toContain('web');
  });

  it.each([
    [GRENADE_AP_COST - 1, false],
    [GRENADE_AP_COST, true],
  ])('%i AP — кидок: %s', (ap, thrown) => {
    const s = run([op('s1', at(2, 5))].concat(pair()), openMap(), (g) => (g.units[0].ap = ap));
    expect(types(s).includes('web')).toBe(thrown);
  });

  it('ворог у тенетах Ткача ще не спійманий: Ткачеві тенета ворогів не ловлять', () => {
    const s = run([op('s1', at(2, 5))].concat(pair()), openMap(), (g) => (g.webs = [{ cells: [at(7, 4)], left: 2, by: 'w1' }]));
    expect(types(s)).toContain('web');
  });

  it('«Гейзер»: «Ривок» не йде на тенета замість струменя', () => {
    const jet = (used: boolean): string[] => {
      const s = run(
        [op('s1', at(5, 5), { weapon: WEAPONS.jet }), sturdy('demon', 'a1', at(7, 5)), sturdy('demon', 'a2', at(7, 6))],
        openMap(),
        (g) => {
          g.units[0].ap = GRENADE_AP_COST - 1;
          g.roles = { s1: { role: 'assault', used: false } };
          if (used) g.items!.s1.lootUsed = true;
        }
      );
      return types(s);
    };
    expect(jet(true)).toContain('dash');
    expect(jet(false)).not.toContain('dash');
  });
});

describe('п75.3: «Плащ тіні» (EARS 9)', () => {
  const scene = (init: Partial<Unit> = {}, enemy = sturdy('demon', 'a1', at(8, 5)), map = openMap()): GameState =>
    battle([op('s1', at(3, 5), { ap: 40, maxAp: 40, ...init }), enemy], { s1: kit('cloak', { grenade: true, smoke: true }) }, map);

  it('вороги не бачать, не обирають ціллю й не стріляють з дозору, доки не стануть упритул', () => {
    const s = scene();
    expect(hiddenFrom(s, s.units[0], 'alien')).toBe(true);
    expect(hiddenFrom(s, s.units[0], 'player')).toBe(false);
    expect(seenEnemies(s, 'alien')).toEqual([]);
    s.units[1].overwatch = true;
    moveUnit(s, 's1', [at(4, 5), at(5, 5)]);
    expect(types(s)).toEqual(['move', 'move']);
    endTurn(s);
    aiStep(s, [at(20, 20)]);
    expect(types(s)).not.toContain('shot');
    s.units[1].pos = at(6, 5);
    expect(seenEnemies(s, 'alien')).toEqual([s.units[0]]);
    s.units[1].pos = at(8, 5);
    expect(seenEnemies(s, 'alien')).toEqual([]); // відійшов — знову не видно
  });

  it.each<[string, () => Unit]>([
    ['«Якір»', makeAnchor],
    ['вузол щита «Серця»', () => makeNode(0, at(0, 0))],
  ])('%s упритул бійця не викриває, демон упритул — викриває; атака — до кінця бою (ADR-0359)', (_, make) => {
    const s = scene();
    s.units.push(Object.assign(make(), { pos: at(4, 6) }));
    expect(hiddenFrom(s, s.units[0], 'alien')).toBe(true);
    expect(seenEnemies(s, 'alien')).toEqual([]);
    endTurn(s);
    aiStep(s, [at(20, 20)]);
    expect(types(s)).not.toContain('shot');
    s.units[1].pos = at(2, 4);
    expect(seenEnemies(s, 'alien')).toEqual([s.units[0]]);
    s.units[1].pos = at(8, 5);
    expect(seenEnemies(s, 'alien')).toEqual([]);
    s.units[0].revealed = true;
    expect(seenEnemies(s, 'alien')).toEqual([s.units[0]]);
  });

  it('без плаща той самий ворог стріляє', () => {
    const s = scene();
    delete s.units[0].cloak;
    endTurn(s);
    aiStep(s, [at(20, 20)]);
    expect(types(s)).toContain('shot');
  });

  const barrel: GameMap = { ...openMap(), low: new Set(['5,9']), barrels: new Set(['5,9']) };
  it.each<[string, Partial<Unit>, (s: GameState) => unknown]>([
    ['постріл', {}, (s) => resolveAttack(s, 's1', 'a1', 'snap')],
    ['постріл по бочці', {}, (s) => shootBarrel(s, 's1', at(5, 9), 'snap')],
    ['граната', {}, (s) => throwGrenade(s, 's1', at(6, 8))],
    ['снаряд «Грому»', { weapon: WEAPONS.launcher }, (s) => launchShell(s, 's1', at(6, 8))],
    ['струмінь «Гейзера»', { weapon: WEAPONS.jet }, (s) => steamJet(s, 's1', at(0, -1))],
  ])('%s знімає плащ до кінця бою, подія — раз', (_, init, act) => {
    const s = scene(init, undefined, barrel);
    act(s);
    expect(s.log[0]).toEqual({ type: 'unveil', unitId: 's1', own: true });
    expect(seenEnemies(s, 'alien')).toEqual([s.units[0]]);
    expect(types(s).filter((t) => t === 'unveil')).toHaveLength(1);
  });

  it('постріл упритул теж знімає плащ — з подією, хоч ворог бійця вже бачив', () => {
    const s = scene({}, sturdy('demon', 'a1', at(4, 5)));
    resolveAttack(s, 's1', 'a1', 'snap');
    expect(types(s)).toEqual(['unveil', 'shot']);
    s.units[1].pos = at(9, 5);
    expect(seenEnemies(s, 'alien')).toEqual([s.units[0]]);
  });

  it('відмова атаки плаща не знімає', () => {
    const s = scene();
    expect(() => throwGrenade(s, 's1', at(20, 5))).toThrow();
    expect(hiddenFrom(s, s.units[0], 'alien')).toBe(true);
  });

  it('«Хвиля Голосу» невидимого не дістає; підривник, що став упритул, — дістає', () => {
    const avatar = Object.assign(foe('avatar', 'a1', at(8, 5)), { raged: true });
    const s = scene({}, avatar);
    s.units.push(op('s2', at(3, 9)));
    s.objective = { kind: 'voice', id: 'a1', every: 1, damage: 2, turns: 0 };
    endTurn(s);
    endTurn(s);
    expect(last(s, 'voice_wave')).toMatchObject({ hits: [{ unitId: 's2' }] });

    const b = scene({}, foe('bomber', 'a1', at(4, 5)));
    endTurn(b);
    detonate(b, 'a1');
    expect(b.units[0].hp).toBeLessThan(b.units[0].maxHp);
  });
});

describe('п75.3: «Руна оберегу» (EARS 10)', () => {
  it('«Оберіг» на 4 з початку бою поглинає шкоду; рунник поверх не накладає', () => {
    const s = battle([op('s1', at(3, 5), { hp: 20, maxHp: 20 }), op('s2', at(3, 6)), sturdy('demon', 'a1', at(6, 5))], { s1: kit('rune') });
    expect(s.units.map((u) => u.ward)).toEqual([WARD_AMOUNT, undefined, undefined]);
    s.roles = { s2: { role: 'runesmith', used: false } };
    expect(() => castRoleWard(s, 's2', 's1')).toThrow('На цілі вже є «Оберіг»');
    endTurn(s);
    const { damage } = resolveAttack(s, 'a1', 's1', 'aimed').shots[0];
    const raw = s.units[2].weapon.damage[0];
    expect(damage).toBe(Math.max(0, raw - WARD_AMOUNT));
    expect(last(s, 'ward_hit')).toMatchObject({ unitId: 's1', absorbed: Math.min(raw, WARD_AMOUNT) });
  });

  it('після бою на бійцеві ростеру немає ні «Оберегу», ні плаща, ні позначки розкриття', () => {
    const p = createParty(7, 'норма');
    const [a, b] = p.roster.soldiers;
    const before = Object.keys(a).sort();
    const s = battle([a, b, sturdy('demon', 'a1', at(9, 9))], { [a.id]: kit('rune'), [b.id]: kit('cloak') });
    b.pos = at(9, 5);
    resolveAttack(s, b.id, 'a1', 'snap');
    expect([a.ward, b.cloak, b.revealed]).toEqual([WARD_AMOUNT, true, true]);
    applyMissionResult(p.roster, s);
    expect(Object.keys(a).sort()).toEqual(before);
    expect([b.cloak, b.revealed]).toEqual([undefined, undefined]);
  });
});

describe('п75.3: «Стрибок» (EARS 11)', () => {
  const wall = Array.from({ length: 24 }, (_, y) => '5,' + y);
  // s2 стоїть за стіною і бачить клітинки, куди стрибає s1
  const scene = (foes: Unit[] = [], map = openMap(wall)): GameState =>
    battle([op('s1', at(3, 5)), op('s2', at(9, 9))].concat(foes), { s1: kit('blink') }, map);

  it('4 AP, крізь стіну на 5 клітинок, дозор не стріляє, RNG той самий; раз за бій', () => {
    const watcher = Object.assign(sturdy('demon', 'a1', at(12, 5)), { overwatch: true });
    const s = scene([watcher]);
    const [u] = s.units;
    useBlink(s, 's1', at(3 + BLINK_RANGE, 5));
    expect([u.pos, u.ap]).toEqual([at(8, 5), u.maxAp - BLINK_AP]);
    expect(s.log).toEqual([{ type: 'blink', unitId: 's1', from: at(3, 5), to: at(8, 5), own: true }]);
    expect(watcher.overwatch).toBe(true);
    u.ap = u.maxAp;
    expect(() => useBlink(s, 's1', at(9, 5))).toThrow('«Стрибок» уже використано в цьому бою');
  });

  it('відмови — з причиною й без витрат; невидима клітинка — раніше за зайняту', () => {
    const s = scene([sturdy('demon', 'a1', at(8, 6))], openMap([...wall, '7,7']));
    const refuse = (c: Vec2, text: string): void => {
      const before = JSON.stringify([s.units, s.items, s.log]);
      expect(() => useBlink(s, 's1', c)).toThrow(text);
      expect(JSON.stringify([s.units, s.items, s.log])).toBe(before);
    };
    refuse(at(3, -1), 'Клітинка за межами мапи');
    refuse(at(9, 5), `Клітинка поза дальністю «Стрибка» (${BLINK_RANGE} клітинок)`);
    refuse(at(7, 7), 'На цю клітинку не стати');
    refuse(at(8, 6), 'Клітинка зайнята');
    refuse(at(3, 5), 'Клітинка зайнята');
    s.units[1].pos = at(1, 5); // за стіною більше нікого
    refuse(at(8, 6), 'Загін не бачить цієї клітинки');
    refuse(at(8, 5), 'Загін не бачить цієї клітинки');
    s.units[0].ap = BLINK_AP - 1;
    refuse(at(3, 6), 'Недостатньо очок дій для «Стрибка»');
    s.items!.s1 = kit();
    refuse(at(3, 6), 'Виробу немає');
  });

  it('невидимий привид на видимій клітинці: стати туди не можна — «зайнята», без витрат', () => {
    const s = scene([foe('shadow', 'g1', at(8, 5))]);
    expect(seenEnemies(s, 'player')).toEqual([]);
    expect(() => useBlink(s, 's1', at(8, 5))).toThrow('Клітинка зайнята');
    expect([s.units[0].ap, s.items!.s1.lootUsed]).toEqual([s.units[0].maxAp, undefined]);
  });

  it('«Авто» «Стрибком» не користується', () => {
    const s = scene([sturdy('demon', 'a1', at(9, 5))]);
    botTurn(s);
    expect(types(s)).not.toContain('blink');
    expect(s.items!.s1.lootUsed).toBeUndefined();
  });
});

it('бій без виробів — без нових полів юнітів і подій', () => {
  const s = battle([op('s1', at(3, 5)), sturdy('demon', 'a1', at(6, 5))], { s1: kit() });
  expect(s.units.some((u) => 'cloak' in u || 'ward' in u)).toBe(false);
});
