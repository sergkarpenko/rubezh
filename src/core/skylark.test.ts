// «Жайвір» (ADR-0366 п. 9–14, 16; EARS 1–10, 14): виріб «Кузні» без протоколу, запуск, огляд апарата, відлік ходів і місця,
// де правило «бачить сторона» дає через нього іншу відповідь.
import { describe, expect, it } from 'vitest';
import {
  SKYLARK_AP,
  SKYLARK_RANGE,
  SKYLARK_TURNS,
  SKYLARK_VISION,
  createGame,
  endTurn,
  evacuate,
  exposedAt,
  hasLineOfSight,
  launchShell,
  launchSkylark,
  makeUnit,
  moveUnit,
  mulberry32,
  resolveAttack,
  seenEnemies,
  setOverwatch,
  sideSees,
  sightBlockers,
  type GameMap,
  type GameState,
  type StatefulRng,
  type Unit,
  type UnitItems,
  type Vec2,
} from './combat';
import { autoBattle } from './ai-bot';
import { overwatchZone } from './ai-utils';
import { createEconomy } from './economy';
import { makeEnemy } from './enemies';
import { EQUIP_BUTTON_RULE, equipPlan } from './equip-plan';
import { createGeoGame } from './geo';
import { useBlink } from './loot';
import { findPath, makeTestMap, sideVisibleCells } from './map';
import { createMission, makeSoldier, missionOutcome } from './mission';
import { createResearch } from './research';
import { RuleError } from './rules';
import { createParty, deserializeParty, serializeParty } from './save';
import { WEAPONS } from './weapons';
import {
  ITEM_IDS,
  WORKSHOP_CATALOG,
  createWorkshop,
  deployConsumables,
  equipItem,
  itemUnlocked,
  orderItem,
  removeLostEquipment,
  settleConsumables,
  unequipItem,
  workshopTick,
} from './workshop';

const at = (x: number, y: number): Vec2 => ({ x, y });
const key = (p: Vec2): string => p.x + ',' + p.y;
const field = (extra: Partial<GameMap> = {}, blocked: string[] = []): GameMap => ({
  width: 30,
  height: 30,
  blocked: new Set(blocked),
  ...extra,
});
const op = (id: string, pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, ...init });
const foe = (id: string, pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'alien', pos, ...init });
const kit = (more: Partial<UnitItems> = {}): UnitItems => ({ medkit: false, grenade: false, skylark: true, ...more });
// бій, де «Жайвір» — у p0 і p1
const battle = (units: Unit[], map = field(), p0: Partial<UnitItems> = {}): GameState =>
  createGame({ map, units, rng: mulberry32(7), startingSide: 'player', items: { p0: kit(p0), p1: kit() } });
const snap = (s: GameState): string =>
  JSON.stringify([s.units, s.items, s.skylarks, s.log, s.turn, s.activeSide, (s.rng as StatefulRng).state]);
const ids = (us: Unit[]): string[] => us.map((u) => u.id);
const round = (s: GameState): void => {
  endTurn(s);
  endTurn(s);
};
// клітинки, які загін бачить лише завдяки апарату
const gained = (s: GameState): Set<string> => {
  const without = sideVisibleCells({ ...s, skylarks: undefined }, 'player');
  return new Set([...sideVisibleCells(s, 'player')].filter((c) => !without.has(c)));
};

describe('«Жайвір»: виріб «Кузні» і пояс бійця (EARS 9, 10, 14)', () => {
  it('каталог — 60 кр., 16 тіків, з першого дня без протоколу; у `ITEM_IDS` не входить', () => {
    expect(WORKSHOP_CATALOG.skylark).toEqual({ name: 'Жайвір', cost: 60, ticks: 16, open: true });
    expect(ITEM_IDS).not.toContain('skylark');
    const research = createResearch();
    expect(itemUnlocked(research, 'skylark')).toBe(true);
    const econ = createEconomy('норма');
    const money = econ.money;
    const w = createWorkshop();
    orderItem(econ, w, research, 'skylark', 'норма');
    expect(money - econ.money).toBe(60);
    for (let i = 0; i < 15; i++) workshopTick(w);
    expect(w.store.skylark).toBe(0);
    workshopTick(w);
    expect(w.store.skylark).toBe(1);
  });

  it('по одному на бійця; у бій — поле лише за наявності; незапущений лишається при бійці, запущений зникає', () => {
    const w = createWorkshop();
    w.store.skylark = 3;
    const [a, b, c] = ['s1', 's2', 's3'].map((id) => makeSoldier(id, id));
    equipItem(w, a, 'skylark');
    equipItem(w, b, 'skylark');
    expect(() => equipItem(w, a, 'skylark')).toThrow('Предмет уже при оперативникові: Жайвір');
    expect(w.store.skylark).toBe(1);
    const items = deployConsumables(w, [a, b, c]);
    expect(items).toEqual({ s1: { medkit: false, grenade: false, skylark: true }, s2: { medkit: false, grenade: false, skylark: true } });
    items.s1.skylark = false;
    settleConsumables(w, [a, b, c], items);
    expect(w.equipped).toEqual({ s2: { armor: false, optics: false, medkit: false, grenade: false, skylark: true } });
    unequipItem(w, b, 'skylark');
    expect([w.equipped, w.store.skylark]).toEqual([{}, 2]);
  });

  it('загиблий: «Жайвір» зникає разом з ним, як решта витратників', () => {
    const w = createWorkshop();
    w.store.skylark = 1;
    const s = makeSoldier('s1', 'Іван');
    equipItem(w, s, 'skylark');
    removeLostEquipment(w, [s]);
    expect(w.log.at(-1)).toEqual({ type: 'equipment_lost', soldierId: 's1', items: ['skylark'] });
    expect([w.store.skylark, w.equipped]).toEqual([0, {}]);
  });

  it('сейв — туди й назад зі складом і поясом; сейв без ключа вантажиться з нулем; версія — 9', () => {
    const p = createParty(42);
    p.workshop.store.skylark = 2;
    equipItem(p.workshop, p.roster.soldiers[0], 'skylark');
    const json = serializeParty(p, 'T');
    expect(JSON.parse(json).version).toBe(9);
    const back = deserializeParty(json);
    expect(back.workshop.store.skylark).toBe(1);
    expect(back.workshop.equipped).toEqual(p.workshop.equipped);
    const old = JSON.parse(serializeParty(createParty(42), 'T'));
    delete old.state.workshop.store.skylark;
    expect(deserializeParty(JSON.stringify(old)).workshop.store.skylark).toBe(0);
  });

  it('EARS 17: кнопка «Спорядити» видає його загонові місії, доки є на складі, й виданого не знімає', () => {
    const p = createParty(42);
    p.workshop.store.skylark = 3;
    const [first, second, third] = p.roster.soldiers;
    equipItem(p.workshop, first, 'skylark');
    const plan = equipPlan(p, p.roster.soldiers, { rule: EQUIP_BUTTON_RULE, squad: 6 });
    expect(plan).toEqual([
      { soldierId: second.id, id: 'skylark' },
      { soldierId: third.id, id: 'skylark' },
    ]);
  });

  it('EARS 17: «Авто» його запускає — апарат витрачено, у журналі подія; без «Жайворів» — жодної', () => {
    const fight = (skylark: boolean): GameState => {
      const g = createGeoGame({ seed: 5, spawnChance: 0 });
      g.probes.push({
        id: 'u1',
        kind: 'збирач',
        pos: at(6, 3), // мапа, на якій дорогу ворога видно не одразу: у клітинці (3, 3) бій до запуску не доходить
        target: at(6, 3),
        detected: true,
        status: 'приземлився',
        landedTicksLeft: 16,
      });
      const squad = ['s1', 's2', 's3', 's4'].map((id) => makeSoldier(id, id));
      const s = createMission(g, 'u1', { squad, threat: 30 }).state;
      if (skylark) s.items = Object.fromEntries(squad.map((u) => [u.id, kit()]));
      autoBattle(s, 240, undefined, true, true);
      return s;
    };
    const launched = (s: GameState): number => s.log.filter((e) => e.type === 'skylark').length;
    const left = (s: GameState): number => Object.values(s.items ?? {}).filter((have) => have.skylark === true).length;
    const s = fight(true);
    expect(launched(s)).toBeGreaterThan(0);
    expect(left(s)).toBe(4 - launched(s));
    expect(fight(true).log).toEqual(s.log); // детермінізм: той самий бій — той самий журнал
    expect(launched(fight(false))).toBe(0);
  });
});

describe('«Жайвір»: запуск (EARS 1, 2)', () => {
  it('3 AP, предмет витрачено, апарат над клітинкою з відліком 2; RNG не витягає', () => {
    const s = battle([op('p0', at(2, 2)), foe('a0', at(25, 25))]);
    const rng = (s.rng as StatefulRng).state;
    const target = at(8, 9);
    launchSkylark(s, 'p0', target);
    target.x = 0; // клітинка — копія, а не об'єкт викликача
    expect(s.units[0].ap).toBe(10 - 3);
    expect(s.items?.p0.skylark).toBe(false);
    expect(s.skylarks).toEqual([{ pos: at(8, 9), side: 'player', by: 'p0', left: 2 }]);
    expect(s.log).toEqual([{ type: 'skylark', unitId: 'p0', pos: at(8, 9) }]);
    expect((s.rng as StatefulRng).state).toBe(rng);
    expect([SKYLARK_AP, SKYLARK_RANGE, SKYLARK_VISION, SKYLARK_TURNS]).toEqual([3, 10, 4, 2]);
  });

  it('можна: рівно 10 клітинок, рівно 3 AP, у туман за стіну, над водою, низькою перешкодою, юнітом і над собою', () => {
    const wall = Array.from({ length: 30 }, (_, y) => '5,' + y);
    const map = field({ water: new Set(['9,2']), low: new Set(['9,3']) }, wall);
    for (const c of [at(12, 12), at(9, 2), at(9, 3), at(8, 8), at(2, 2)]) {
      const s = battle([op('p0', at(2, 2)), foe('a0', at(8, 8))], map);
      s.units[0].ap = SKYLARK_AP;
      launchSkylark(s, 'p0', c);
      expect(s.skylarks?.map((k) => k.pos)).toEqual([c]);
      expect(s.units[0].ap).toBe(0);
    }
  });

  it('відмови — з причиною й без зміни стану', () => {
    const s = battle(
      [op('p0', at(2, 2), { name: 'Олена' }), op('p2', at(3, 2), { name: 'Іван' }), foe('a0', at(25, 25))],
      field({}, ['4,4'])
    );
    const refuse = (id: string, c: Vec2, text: string): void => {
      const before = snap(s);
      expect(() => launchSkylark(s, id, c)).toThrow(new RegExp('^' + text.replace(/[().]/g, '\\$&') + '$'));
      expect(() => launchSkylark(s, id, c)).toThrow(RuleError);
      expect(snap(s)).toBe(before);
    };
    refuse('p2', at(5, 5), 'Іван: «Жайвора» немає (видайте у вікні спорядження перед вильотом).');
    refuse('p0', at(2, 13), 'Задалеко: «Жайвір» летить до 10 клітинок.');
    refuse('p0', at(13, 2), 'Задалеко: «Жайвір» летить до 10 клітинок.');
    refuse('p0', at(4, 4), 'Над стіною «Жайвір» не зависає.');
    refuse('p0', at(-1, 2), 'Клітинка за межами мапи');
    refuse('p0', at(2, -1), 'Клітинка за межами мапи');
    s.units[0].ap = SKYLARK_AP - 1;
    refuse('p0', at(5, 5), 'Недостатньо очок дій для «Жайвора»');
    s.units[0].ap = 10;
    launchSkylark(s, 'p0', at(5, 5));
    refuse('p0', at(6, 6), 'Олена: «Жайвора» вже запущено.');
    endTurn(s);
    expect(() => launchSkylark(s, 'p1', at(6, 6))).toThrow('Невідомий юніт');
    expect(() => launchSkylark(s, 'p0', at(6, 6))).toThrow('Зараз хід не сторони');
  });

  it('дозору ворогів не провокує: та сама сцена, де рух бійця пострілом карають', () => {
    const scene = (): GameState => {
      const s = battle([op('p0', at(2, 2)), foe('a0', at(6, 2))]);
      s.units[1].overwatch = true;
      return s;
    };
    const s = scene();
    launchSkylark(s, 'p0', at(6, 6));
    expect(s.log.map((e) => e.type)).toEqual(['skylark']);
    expect(s.units[1].overwatch).toBe(true);
    const moved = scene();
    moveUnit(moved, 'p0', [at(2, 3)]);
    expect(moved.log.map((e) => e.type)).toContain('shot');
  });

  it('не атака: «Плаща тіні» не знімає', () => {
    const s = battle([op('p0', at(2, 2)), foe('a0', at(6, 2))]);
    s.units[0].cloak = true;
    launchSkylark(s, 'p0', at(6, 6));
    expect(s.units[0].revealed).toBeUndefined();
  });
});

describe('«Жайвір»: що бачить (EARS 3, 5)', () => {
  // p0 відгороджено стіною x = 3: усе праворуч загін бачить лише через апарат
  const WALL = Array.from({ length: 30 }, (_, y) => '3,' + y);
  const beyond = (units: Unit[], extra: Partial<GameMap> = {}, blocked: string[] = []): GameState => {
    const s = battle([op('p0', at(1, 10)), ...units], field(extra, [...WALL, ...blocked]));
    launchSkylark(s, 'p0', at(10, 10));
    return s;
  };

  it('на відкритому полі — рівно квадрат 9 × 9 довкола себе', () => {
    const got = gained(beyond([]));
    const square = new Set<string>();
    for (let x = 6; x <= 14; x++) for (let y = 6; y <= 14; y++) square.add(x + ',' + y);
    expect([...got].sort()).toEqual([...square].sort());
  });

  it('ворог у радіусі 4 — видимий загону, на п’ятій клітинці — ні; ворогам апарат огляду не дає', () => {
    const s = beyond([foe('near', at(14, 14)), foe('far', at(15, 10))]);
    expect(ids(seenEnemies(s, 'player'))).toEqual(['near']);
    expect([sideSees(s, 'player', at(14, 14)), sideSees(s, 'player', at(15, 10))]).toEqual([true, false]);
    expect(seenEnemies(s, 'alien')).toEqual([]);
    const alone = beyond([]);
    expect(sideVisibleCells(alone, 'alien').size).toBe(0);
  });

  it('стіна й хмара закривають клітинки за собою; низька перешкода — ні', () => {
    const far = foe('a0', at(13, 10));
    expect(ids(seenEnemies(beyond([far]), 'player'))).toEqual(['a0']);
    expect(seenEnemies(beyond([far], {}, ['12,10']), 'player')).toEqual([]);
    expect(ids(seenEnemies(beyond([far], { low: new Set(['12,10']) }), 'player'))).toEqual(['a0']);
    const s = beyond([far]);
    s.smoke = [{ cells: [at(12, 10)], left: 3, side: 'player' }];
    expect(seenEnemies(s, 'player')).toEqual([]);
    expect(sideVisibleCells(s, 'player').has('13,10')).toBe(false);
  });

  it('над клітинкою в хмарі бачить лише впритул', () => {
    const s = beyond([foe('a0', at(12, 10)), foe('a1', at(9, 11))]);
    s.smoke = [{ cells: [at(10, 10)], left: 3, side: 'player' }];
    expect(ids(seenEnemies(s, 'player'))).toEqual(['a1']);
    expect(gained(s).size).toBe(9);
  });

  it('свій юніт і видимий ворог закривають тих, хто за ними; юніт під апаратом — ні', () => {
    const behind = foe('a1', at(13, 10));
    expect(ids(seenEnemies(beyond([foe('a0', at(12, 10)), behind]), 'player'))).toEqual(['a0']);
    expect(ids(seenEnemies(beyond([op('p1', at(12, 10), { anchor: true }), behind]), 'player'))).toEqual([]);
    expect(ids(seenEnemies(beyond([foe('a0', at(10, 10)), behind]), 'player'))).toEqual(['a0', 'a1']);
  });

  it('радіус — 4 і в «Нетрях», і над балконом; підсвічену клітинку видно до 12 — за лінією огляду', () => {
    expect(gained(beyond([], { balconies: new Set(['10,10']) })).size).toBe(81);
    const lit = new Set(['22,10', '23,10', '10,16', '18,18']);
    const dark = beyond([], { vision: 8, lit }, ['10,15']);
    const got = gained(dark);
    expect([got.has('22,10'), got.has('23,10'), got.has('10,16'), got.has('18,18')]).toEqual([true, false, false, true]);
    expect(got.size).toBe(81 + 2);
    expect([sideSees(dark, 'player', at(22, 10)), sideSees(dark, 'player', at(23, 10))]).toEqual([true, false]);
    expect(ids(seenEnemies(beyond([foe('a0', at(22, 10)), foe('a1', at(15, 10))], { vision: 8, lit }), 'player'))).toEqual(['a0']);
  });

  it('привида не розкриває; розкриває юніт загону впритул', () => {
    const s = beyond([makeEnemy('shadow', 'g', 0, at(11, 10))]);
    expect(exposedAt(s.units, at(11, 10), 'player')).toBe(false);
    expect(seenEnemies(s, 'player')).toEqual([]);
    expect(sideSees(s, 'player', at(11, 10))).toBe(true); // клітинку видно, а привида на ній — ні
    s.units.push(op('p1', at(11, 11)));
    expect(ids(seenEnemies(s, 'player'))).toEqual(['g']);
  });

  it('загиблий боєць за сторону не дивиться, а його апарат — так', () => {
    const s = battle([op('p0', at(1, 10)), foe('a0', at(1, 12)), foe('a1', at(9, 25))]);
    launchSkylark(s, 'p0', at(9, 20));
    s.units[0].alive = false;
    expect([sideSees(s, 'player', at(1, 11)), sideSees(s, 'player', at(9, 21))]).toEqual([false, true]);
    expect([...sideVisibleCells(s, 'player')].length).toBe(81);
    expect(seenEnemies(s, 'player')).toEqual([]);
  });

  it('огляд міняється одразу із запуском і зникненням (кеш огляду впізнає апарат)', () => {
    const s = battle([op('p0', at(1, 10)), foe('a0', at(12, 10))], field({}, WALL));
    expect(seenEnemies(s, 'player')).toEqual([]);
    launchSkylark(s, 'p0', at(10, 10));
    expect(ids(seenEnemies(s, 'player'))).toEqual(['a0']);
    s.skylarks![0].pos = at(20, 20);
    expect(seenEnemies(s, 'player')).toEqual([]);
    s.skylarks![0].pos = at(10, 10);
    expect(ids(seenEnemies(s, 'player'))).toEqual(['a0']);
    s.skylarks![0].side = 'alien';
    expect(seenEnemies(s, 'player')).toEqual([]);
  });

  it('`sideSees`, `sideVisibleCells` і `seenEnemies` відповідають однаково на випадкових полях', () => {
    let through = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rng = mulberry32(seed);
      const cell = (): Vec2 => at(Math.floor(rng() * 20), Math.floor(rng() * 20));
      const map: GameMap = { ...makeTestMap(seed, 20, 20, 0.15), vision: 5, lit: new Set([key(cell()), key(cell())]) };
      const free = (): Vec2 => Array.from({ length: 60 }, cell).find((c) => !map.blocked.has(key(c)))!;
      const s = createGame({
        map,
        units: [op('p0', free()), op('p1', free()), foe('a0', free()), foe('a1', free()), foe('a2', free())],
        rng,
        startingSide: 'player',
      });
      s.smoke = [{ cells: [free()], left: 2, side: 'player' }];
      s.skylarks = [{ pos: free(), side: 'player', by: 'p0', left: 2 }];
      const vis = sideVisibleCells(s, 'player');
      const one = new Set<string>();
      for (let x = 0; x < 20; x++) for (let y = 0; y < 20; y++) if (sideSees(s, 'player', at(x, y))) one.add(x + ',' + y);
      expect([...one].sort(), 'сід ' + seed).toEqual([...vis].sort());
      const seen = ids(seenEnemies(s, 'player'));
      expect(seen, 'сід ' + seed).toEqual(ids(s.units.filter((u) => u.side === 'alien' && vis.has(key(u.pos)))));
      through += seen.length - seenEnemies({ ...s, skylarks: undefined }, 'player').length;
    }
    expect(through).toBeGreaterThan(5); // апарат справді показує нових ворогів
  });
});

describe('«Жайвір»: де знання стає дією (EARS 4)', () => {
  it('дозор «Голки» далі власного огляду — лише по цілі, яку показав апарат, і лише з чистою лінією', () => {
    const watch = (skylark: boolean, blocked: string[] = []): number => {
      const s = battle([op('p0', at(2, 10)), op('p1', at(1, 1), { weapon: WEAPONS.sniper }), foe('a0', at(17, 1))], field({}, blocked));
      if (skylark) launchSkylark(s, 'p0', at(12, 4));
      setOverwatch(s, 'p1');
      const zone = overwatchZone(s, s.units[2], [s.units[1]]); // та сама відповідь — для ШІ ворога
      endTurn(s);
      moveUnit(s, 'a0', [at(16, 1)]);
      const shots = s.log.filter((e) => e.type === 'shot').length;
      expect(zone?.(at(16, 1))).toBe(shots > 0);
      return shots;
    };
    expect([watch(false), watch(true), watch(true, ['8,1'])]).toEqual([0, 1, 0]);
  });

  it('«Грім»: епіцентр у темряві «Нетрів» видно апаратом — постріл є; за стіну — ні', () => {
    const shell = (skylark: boolean, blocked: string[] = []): GameState => {
      const s = battle([op('p0', at(2, 2), { weapon: WEAPONS.launcher }), foe('a0', at(25, 25))], field({ vision: 8 }, blocked));
      if (skylark) launchSkylark(s, 'p0', at(11, 4));
      launchShell(s, 'p0', at(12, 2));
      return s;
    };
    expect(() => shell(false)).toThrow('Епіцентра не видно');
    expect(shell(true).log.some((e) => e.type === 'grenade' && e.shell)).toBe(true);
    expect(() => shell(true, ['7,2'])).toThrow('Немає лінії пострілу');
  });

  it('«Стрибок» — і на клітинку за стіною, яку видно лише апаратом', () => {
    const wall = Array.from({ length: 30 }, (_, y) => '4,' + y);
    const s = battle([op('p0', at(2, 2)), foe('a0', at(25, 25))], field({}, wall), { loot: 'blink' });
    expect(() => useBlink(s, 'p0', at(6, 2))).toThrow('Загін не бачить цієї клітинки');
    launchSkylark(s, 'p0', at(8, 2));
    useBlink(s, 'p0', at(6, 2));
    expect(s.units[0].pos).toEqual(at(6, 2));
  });

  it('розрив підкріплення не обирає клітинки краю, яку показує апарат', () => {
    const g = createGeoGame({ seed: 3, spawnChance: 0 });
    g.probes.push({
      id: 'u1',
      kind: 'збирач',
      pos: at(1, 4),
      target: at(1, 4),
      detected: true,
      status: 'приземлився',
      landedTicksLeft: 16,
    });
    const s = createMission(g, 'u1', { squad: [makeSoldier('s1', 'Іван')], threat: 45 }).state;
    const pick = s.reinforce!.pick;
    const [rift] = pick(s, 1);
    // лишаємо на краю одну клітинку — ту, яку обрано
    for (let i = 0; i < Math.max(s.map.width, s.map.height); i++)
      for (const c of [at(i, 0), at(i, s.map.height - 1), at(0, i), at(s.map.width - 1, i)])
        if (key(c) !== key(rift)) (s.map.blocked as Set<string>).add(key(c));
    expect(pick(s, 1)).toEqual([rift]);
    s.skylarks = [{ pos: rift, side: 'player', by: 's1', left: 2 }];
    expect(pick(s, 1)).toEqual([]);
  });

  it('зворотний бік: показаний ворог закриває лінію вогню по цілі за ним', () => {
    const s = battle([
      op('p0', at(1, 10)),
      op('p1', at(1, 1), { weapon: WEAPONS.sniper }),
      foe('a0', at(15, 1)),
      foe('a1', at(17, 1), { hp: 99, maxHp: 99 }),
    ]);
    expect(hasLineOfSight(s, at(1, 1), at(17, 1), 'player')).toBe(true);
    launchSkylark(s, 'p0', at(11, 4));
    expect(ids(seenEnemies(s, 'player'))).toEqual(['a0']);
    expect(sightBlockers(s, 'player').has('15,1')).toBe(true);
    expect(() => resolveAttack(s, 'p1', 'a1', 'aimed')).toThrow('Немає лінії вогню');
    resolveAttack(s, 'p1', 'a0', 'aimed'); // сам він — ціль
  });
});

describe('«Жайвір»: відлік і що він не робить (EARS 6, 7)', () => {
  it('світить хід запуску, хід ворогів, наступний хід загону й ще один хід ворогів; на початку третього — згас', () => {
    const s = battle([op('p0', at(2, 2)), foe('a0', at(25, 25))]);
    launchSkylark(s, 'p0', at(10, 10));
    const left: (number | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      left.push(s.skylarks?.[0].left);
      endTurn(s);
    }
    expect(left).toEqual([2, 2, 1, 1]);
    expect('skylarks' in s).toBe(false);
    expect([s.turn, s.activeSide]).toEqual([3, 'player']);
    expect(s.log.slice(-2)).toEqual([
      { type: 'skylark_end', pos: at(10, 10) },
      { type: 'turn', turn: 3, side: 'player' },
    ]);
    round(s);
    expect(s.log.filter((e) => e.type === 'skylark_end')).toHaveLength(1);
  });

  it('два апарати висять водночас, кожен зі своїм відліком; апарат ворожої сторони рахує її ходи', () => {
    const s = battle([op('p0', at(2, 2)), op('p1', at(3, 2)), foe('a0', at(25, 25))]);
    s.items!.a0 = kit();
    launchSkylark(s, 'p0', at(8, 8));
    endTurn(s);
    launchSkylark(s, 'a0', at(20, 20));
    endTurn(s);
    launchSkylark(s, 'p1', at(9, 9));
    expect(s.skylarks?.map((k) => [k.by, k.left])).toEqual([
      ['p0', 1],
      ['a0', 2],
      ['p1', 2],
    ]);
    round(s);
    expect(s.skylarks?.map((k) => [k.by, k.left])).toEqual([
      ['a0', 1],
      ['p1', 1],
    ]);
    endTurn(s);
    expect(s.skylarks?.map((k) => k.by)).toEqual(['p1']);
    endTurn(s);
    expect(s.skylarks).toBeUndefined();
  });

  it('бійця вбито чи евакуйовано — апарат висить до кінця відліку й далі світить', () => {
    for (const gone of ['death', 'evac'] as const) {
      const s = battle([op('p0', at(2, 2)), op('p1', at(3, 2)), foe('a0', at(12, 20))]);
      s.evacZone = [at(2, 2)];
      launchSkylark(s, 'p0', at(12, 12));
      s.units[2].pos = at(12, 16);
      if (gone === 'evac') evacuate(s, 'p0');
      else Object.assign(s.units[0], { hp: 0, alive: false });
      round(s);
      expect(s.skylarks).toEqual([{ pos: at(12, 12), side: 'player', by: 'p0', left: 1 }]);
      expect(ids(seenEnemies(s, 'player')), gone).toEqual(['a0']);
    }
  });

  it('клітинки не займає: шлях, рух і лінія крізь неї ті самі; у підсумку бою його немає', () => {
    const s = battle([op('p0', at(2, 2)), foe('a0', at(10, 2))]);
    const path = findPath(s, at(2, 2), at(8, 2));
    launchSkylark(s, 'p0', at(4, 2));
    expect(findPath(s, at(2, 2), at(8, 2))).toEqual(path);
    expect(hasLineOfSight(s, at(2, 2), at(10, 2), 'alien')).toBe(true);
    moveUnit(s, 'p0', [at(3, 2), at(4, 2)]);
    expect(s.units[0].pos).toEqual(at(4, 2));
    s.units[0].alive = false;
    expect(missionOutcome(s)).toBe('поразка'); // над полем висить «Жайвір», а бійців немає
  });
});
