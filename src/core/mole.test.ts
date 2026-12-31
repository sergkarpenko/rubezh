// «Кріт» (ADR-0368 п. 16–25, 37, 39; EARS 1–9, 16–18, 23): виріб «Кузні» без протоколу, пуск, що зводить міну, вибух,
// кому вбивство й місця, де міна не діє.
import { describe, expect, it } from 'vitest';
import {
  RIFT_TRAP_ID,
  GRENADE_DAMAGE,
  MOLE_AP,
  MOLE_RANGE,
  createGame,
  detonate,
  endTurn,
  evacuate,
  launchMole,
  launchShell,
  makeUnit,
  moveUnit,
  mulberry32,
  seenEnemies,
  shootBarrel,
  steamJet,
  throwGrenade,
  throwSmoke,
  type GameEvent,
  type GameMap,
  type GameState,
  type ReinforceRule,
  type StatefulRng,
  type Unit,
  type UnitItems,
  type Vec2,
} from './combat';
import { aiStep } from './ai';
import { makeNode } from './assault';
import { createEconomy } from './economy';
import { ENEMY_ORDER, makeEnemy, type EnemyKind } from './enemies';
import { useBlink } from './loot';
import { makeCivilian, makeSoldier, makeTechnomancer, missionOutcome } from './mission';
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
const field = (extra: Partial<GameMap> = {}, blocked: string[] = []): GameMap => ({
  width: 20,
  height: 20,
  blocked: new Set(blocked),
  ...extra,
});
const op = (id: string, pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, hp: 20, maxHp: 20, ...init });
const foe = (id: string, pos: Vec2, init: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'alien', pos, hp: 20, maxHp: 20, ...init });
const kit = (more: Partial<UnitItems> = {}): UnitItems => ({ medkit: false, grenade: false, mole: true, ...more });
// бій, де «Кріт» — у p0 і p1
const battle = (units: Unit[], map = field(), p0: Partial<UnitItems> = {}): GameState =>
  createGame({ map, units, rng: mulberry32(7), startingSide: 'player', items: { p0: kit(p0), p1: kit() } });
const rngOf = (s: GameState): number => (s.rng as StatefulRng).state;
const snap = (s: GameState): string => JSON.stringify([s.units, s.items, s.traps, s.log, s.turn, s.activeSide, rngOf(s)]);
const types = (s: GameState): string[] => s.log.map((e) => e.type);
type Blast = Extract<GameEvent, { type: 'grenade' }>;
const mines = (s: GameState): Blast[] => s.log.filter((e): e is Blast => e.type === 'grenade' && e.mine === true);
const unit = (s: GameState, id: string): Unit => s.units.find((u) => u.id === id)!;
// p0 у (2, 2) пускає «Крота» на клітинку, далі — хід ворогів
const mined = (units: Unit[], pos: Vec2, map = field(), p0: Partial<UnitItems> = {}): GameState => {
  const s = battle([op('p0', at(2, 2)), ...units], map, p0);
  launchMole(s, 'p0', pos);
  endTurn(s);
  return s;
};

describe('«Кріт»: виріб «Кузні» і пояс бійця (EARS 9, 17, 18, 23)', () => {
  it('каталог — 60 кр., 16 тіків, з першого дня без протоколу; у `ITEM_IDS` не входить', () => {
    expect(WORKSHOP_CATALOG.mole).toEqual({ name: 'Кріт', cost: 60, ticks: 16, open: true });
    expect(ITEM_IDS).not.toContain('mole');
    const research = createResearch();
    expect(itemUnlocked(research, 'mole')).toBe(true);
    const econ = createEconomy('норма');
    const money = econ.money;
    const w = createWorkshop();
    orderItem(econ, w, research, 'mole', 'норма');
    expect(money - econ.money).toBe(60);
    for (let i = 0; i < 15; i++) workshopTick(w);
    expect(w.store.mole).toBe(0);
    workshopTick(w);
    expect(w.store.mole).toBe(1);
  });

  it('по одному на бійця; у бій — поле лише за наявності; непущений лишається при бійці, пущений зникає', () => {
    const w = createWorkshop();
    w.store.mole = 3;
    const [a, b, c] = ['s1', 's2', 's3'].map((id) => makeSoldier(id, id));
    equipItem(w, a, 'mole');
    equipItem(w, b, 'mole');
    expect(() => equipItem(w, a, 'mole')).toThrow('Предмет уже при оперативникові: Кріт');
    expect(w.store.mole).toBe(1);
    const items = deployConsumables(w, [a, b, c]);
    expect(items).toEqual({ s1: { medkit: false, grenade: false, mole: true }, s2: { medkit: false, grenade: false, mole: true } });
    items.s1.mole = false;
    settleConsumables(w, [a, b, c], items);
    expect(w.equipped).toEqual({ s2: { armor: false, optics: false, medkit: false, grenade: false, mole: true } });
    unequipItem(w, b, 'mole');
    expect([w.equipped, w.store.mole]).toEqual([{}, 2]);
  });

  it('загиблий: «Кріт» зникає разом з ним, як решта витратників', () => {
    const w = createWorkshop();
    w.store.mole = 1;
    const s = makeSoldier('s1', 'Іван');
    equipItem(w, s, 'mole');
    removeLostEquipment(w, [s]);
    expect(w.log.at(-1)).toEqual({ type: 'equipment_lost', soldierId: 's1', items: ['mole'] });
    expect([w.store.mole, w.equipped]).toEqual([0, {}]);
  });

  it('сейв — туди й назад зі складом і поясом; сейв без ключа вантажиться з нулем; версія — 9', () => {
    const p = createParty(42);
    p.workshop.store.mole = 2;
    equipItem(p.workshop, p.roster.soldiers[0], 'mole');
    const json = serializeParty(p, 'T');
    expect(JSON.parse(json).version).toBe(9);
    const back = deserializeParty(json);
    expect(back.workshop.store.mole).toBe(1);
    expect(back.workshop.equipped).toEqual(p.workshop.equipped);
    const old = JSON.parse(serializeParty(createParty(42), 'T'));
    delete old.state.workshop.store.mole;
    expect(deserializeParty(JSON.stringify(old)).workshop.store.mole).toBe(0);
  });
});

describe('«Кріт»: пуск (EARS 1, 2)', () => {
  it('4 AP, предмет витрачено, міна на клітинці; RNG не витягає', () => {
    const s = battle([op('p0', at(2, 2)), foe('a0', at(18, 18))]);
    const rng = rngOf(s);
    const target = at(5, 6);
    launchMole(s, 'p0', target);
    target.x = 0; // клітинка — копія, а не об'єкт викликача
    expect(unit(s, 'p0').ap).toBe(10 - 4);
    expect(s.items?.p0.mole).toBe(false);
    expect(s.traps).toEqual([{ kind: 'mole', pos: at(5, 6), side: 'player', by: 'p0' }]);
    expect(s.log).toEqual([{ type: 'mole', unitId: 'p0', pos: at(5, 6) }]);
    expect(rngOf(s)).toBe(rng);
    expect([MOLE_AP, MOLE_RANGE]).toEqual([4, 6]);
  });

  it('можна: рівно 6 клітинок, рівно 4 AP, поруч, через воду й ящик, у хмару, на клітинку розриву', () => {
    const map = field({ water: new Set(['4,2']), low: new Set(['2,4']) });
    for (const c of [at(8, 8), at(3, 2), at(6, 2), at(2, 6), at(0, 2)]) {
      const s = battle([op('p0', at(2, 2)), foe('a0', at(18, 18))], map);
      s.smoke = [{ cells: [at(3, 2)], left: 3, side: 'player' }];
      s.reinforce = { ...wave([at(0, 2)]), turns: 1 };
      unit(s, 'p0').ap = MOLE_AP;
      launchMole(s, 'p0', c);
      expect(s.traps?.map((t) => t.pos)).toEqual([c]);
      expect(unit(s, 'p0').ap).toBe(0);
    }
  });

  it('відмови — з причиною, у порядку ADR-0368 п. 17 і без зміни стану', () => {
    const s = battle(
      [op('p0', at(2, 2), { name: 'Олена' }), op('p1', at(3, 2)), op('p2', at(2, 3), { name: 'Іван' }), foe('a0', at(5, 2))],
      field({ water: new Set(['1,1']), low: new Set(['1,2', '1,3', '6,7']), barrels: new Set(['1,3']) }, ['2,0', '4,4'])
    );
    const cell = 'Сюди «Кріт» не стане: клітинка зайнята чи непрохідна.';
    const refuse = (id: string, c: Vec2, text: string): void => {
      const before = snap(s);
      expect(() => launchMole(s, id, c)).toThrow(RuleError);
      expect(() => launchMole(s, id, c)).toThrow(new RegExp('^' + text.replace(/[().]/g, '\\$&') + '$'));
      expect(snap(s)).toBe(before);
    };
    refuse('p2', at(-1, 2), 'Іван: «Крота» немає (видайте у вікні спорядження перед вильотом).');
    refuse('p0', at(-1, 2), 'Клітинка за межами мапи');
    refuse('p0', at(2, -7), 'Клітинка за межами мапи');
    refuse('p0', at(2, 9), 'Задалеко: «Кріт» їде до 6 клітинок.');
    refuse('p0', at(9, 9), 'Задалеко: «Кріт» їде до 6 клітинок.');
    refuse('p0', at(6, 6), 'До клітинки немає прямої лінії');
    refuse('p0', at(6, 7), 'До клітинки немає прямої лінії'); // ящик за стіною: лінія — раніше за клітинку
    refuse('p0', at(2, 0), cell); // стіна
    refuse('p0', at(1, 1), cell); // вода
    refuse('p0', at(1, 2), cell); // ящик
    refuse('p0', at(1, 3), cell); // бочка
    refuse('p0', at(2, 2), cell); // сам
    refuse('p0', at(3, 2), cell); // свій
    refuse('p1', at(5, 2), cell); // видимий ворог
    launchMole(s, 'p1', at(4, 6));
    refuse('p0', at(4, 6), cell); // своя міна
    s.traps!.push({ kind: 'rift', pos: at(5, 7), side: 'alien', by: 'rift-trap', seen: true });
    refuse('p0', at(5, 7), cell); // помічена чужа
    unit(s, 'p0').ap = MOLE_AP - 1;
    refuse('p0', at(-1, 2), 'Недостатньо очок дій для «Крота»');
    unit(s, 'p0').ap = 10;
    launchMole(s, 'p0', at(5, 6));
    unit(s, 'p0').ap = 0;
    refuse('p0', at(-1, 2), 'Олена: «Крота» вже пущено.');
    endTurn(s);
    expect(() => launchMole(s, 'p0', at(6, 6))).toThrow('Зараз хід не сторони');
  });

  it('непомічена чужа пастка пускові не заважає: обидві лежать на клітинці', () => {
    const s = battle([op('p0', at(2, 2)), foe('a0', at(18, 18))]);
    s.traps = [{ kind: 'rift', pos: at(4, 4), side: 'alien', by: 'rift-trap' }];
    launchMole(s, 'p0', at(4, 4));
    expect(s.traps?.map((t) => t.side)).toEqual(['alien', 'player']);
    expect(types(s)).toEqual(['mole']);
  });

  it('дозору ворогів не провокує (та сама сцена, де рух карають) і «Плаща тіні» не знімає — і з вибухом', () => {
    const scene = (): GameState => {
      const s = battle([op('p0', at(2, 2)), foe('a0', at(6, 2)), makeEnemy('shadow', 'g', 0, at(2, 8))]);
      unit(s, 'a0').overwatch = true;
      return s;
    };
    const s = scene();
    launchMole(s, 'p0', at(2, 8)); // привид, якого загін не бачить: вибух одразу
    expect(types(s)).toEqual(['mole', 'grenade']);
    expect(unit(s, 'a0').overwatch).toBe(true);
    const moved = scene();
    moveUnit(moved, 'p0', [at(2, 3)]);
    expect(types(moved)).toContain('shot');
    const hidden = scene();
    unit(hidden, 'p0').cloak = true;
    launchMole(hidden, 'p0', at(2, 8));
    expect(unit(hidden, 'p0').revealed).toBeUndefined();
  });
});

// хвиля, що вже показала ⚑ і з'явиться на початку найближчого ходу ворогів
const wave = (cells: Vec2[], make: ReinforceRule['make'] = (k, pos) => foe('r' + k, pos)): ReinforceRule => ({
  count: cells.length,
  warnAfter: 1,
  turns: 1,
  cells,
  done: false,
  pick: () => cells,
  make,
});

describe('«Кріт»: що зводить (EARS 3, 4, 5)', () => {
  it('крок ворога: міна зникає, вибух — хрест 3–5 одним кидком; хто вижив — іде далі', () => {
    const s = mined([foe('a0', at(8, 2)), foe('a1', at(6, 3)), foe('far', at(7, 3))], at(6, 2));
    const rng = rngOf(s);
    moveUnit(s, 'a0', [at(7, 2), at(6, 2), at(5, 2)]);
    const [b] = mines(s);
    const dmg = b.hits[0].damage;
    expect(b).toEqual({
      type: 'grenade',
      unitId: 'p0',
      center: at(6, 2),
      hits: [
        { unitId: 'a0', damage: dmg },
        { unitId: 'a1', damage: dmg },
      ],
      mine: true,
    });
    const once = mulberry32(0);
    once.state = rng;
    expect(dmg).toBe(GRENADE_DAMAGE[0] + Math.floor(once() * (GRENADE_DAMAGE[1] - GRENADE_DAMAGE[0] + 1)));
    expect(GRENADE_DAMAGE).toEqual([3, 5]);
    expect(rngOf(s)).toBe(once.state);
    expect(types(s).slice(-4)).toEqual(['move', 'move', 'grenade', 'move']);
    expect([unit(s, 'a0').pos, unit(s, 'a0').hp, unit(s, 'a1').hp, unit(s, 'far').hp]).toEqual([at(5, 2), 20 - dmg, 20 - dmg, 20]);
    expect('traps' in s).toBe(false);
  });

  it('вибух — до дозору: хто вижив, дістає постріл після вибуху; хто загинув — далі не йде, дозор цілий', () => {
    const scene = (hp: number): GameState => {
      const s = battle([op('p0', at(2, 2)), op('p1', at(2, 5)), foe('a0', at(7, 2), { hp })]);
      launchMole(s, 'p0', at(6, 2));
      unit(s, 'p1').overwatch = true;
      s.activeSide = 'alien';
      unit(s, 'a0').ap = 10;
      moveUnit(s, 'a0', [at(6, 2), at(5, 2)]);
      return s;
    };
    const alive = scene(20);
    expect(types(alive)).toEqual(['mole', 'move', 'grenade', 'shot', 'move']);
    const dead = scene(3);
    expect(types(dead)).toEqual(['mole', 'move', 'death', 'grenade']);
    expect([unit(dead, 'a0').pos, unit(dead, 'p1').overwatch]).toEqual([at(6, 2), true]);
  });

  it('поява з розриву — кожен у мить своєї появи: наступний по хвилі стає вже після вибуху', () => {
    const cells = [at(0, 3), at(0, 4), at(0, 9)];
    for (const how of ['reinforce', 'waves'] as const)
      for (const [k, cell] of [at(0, 3), at(0, 4)].entries()) {
        const s = battle([op('p0', at(2, 2)), foe('a0', at(18, 18))]);
        launchMole(s, 'p0', cell);
        const w = wave(cells);
        if (how === 'reinforce') s.reinforce = w;
        else s.objective = { kind: 'defense', id: 'gen', waves: [w] } as unknown as GameState['objective'];
        endTurn(s);
        const came = ['reinforce', 'reinforce', 'reinforce'];
        came.splice(k + 1, 0, 'grenade');
        expect(types(s), how).toEqual(['mole', ...came, 'turn']);
        expect(mines(s)[0].hits.map((h) => h.unitId)).toEqual(['r0', 'r1'].slice(0, k + 1));
        expect(unit(s, 'r0').ap).toBe(unit(s, 'r0').maxAp); // хто вижив — ходить цього ж ходу
        expect(s.traps).toBeUndefined();
      }
  });

  it('виклик «Якоря» і зграя Матки «Гнізда» на міну — вибух після події появи', () => {
    const anchor = Object.assign(foe('anchor', at(6, 3)), { anchor: true });
    const map = field({}, ['5,2', '7,2', '5,3', '7,3', '5,4', '6,4', '7,4']); // вільна сусідня — лише (6, 2)
    const s = battle([op('p0', at(6, 0)), anchor], map);
    launchMole(s, 'p0', at(6, 2));
    s.objective = {
      kind: 'anchor',
      id: 'anchor',
      every: 1,
      max: 1,
      turns: 0,
      called: 0,
      rng: mulberry32(1),
      make: (k, pos) => foe('r' + k, pos),
    };
    endTurn(s);
    endTurn(s);
    expect(types(s)).toEqual(['mole', 'turn', 'anchor_call', 'grenade', 'turn']);
    expect(mines(s)[0].hits.map((h) => h.unitId)).toEqual(['anchor', 'r0']);

    for (const [k, cell] of [at(6, 2), at(6, 3)].entries()) {
      const n = battle([op('p0', at(2, 2)), makeEnemy('queen', 'q', 0, at(12, 12))]);
      launchMole(n, 'p0', cell);
      n.objective = {
        kind: 'nest',
        id: 'q',
        every: 1,
        size: 2,
        cap: 6,
        turns: 0,
        called: 0,
        pick: () => [at(6, 2), at(6, 3)],
        make: (i, pos) => makeEnemy('swarm', 'd' + i, i, pos),
      };
      endTurn(n);
      endTurn(n);
      expect(types(n).filter((t) => t !== 'death')).toEqual(['mole', 'turn', 'nest_call', 'grenade', 'turn']);
      expect(n.log.find((e) => e.type === 'nest_call')).toEqual({ type: 'nest_call', unitId: 'q', spawned: ['d0', 'd1'] });
      expect(mines(n)[0].hits.map((h) => h.unitId)).toEqual(['d0', 'd1'].slice(0, k + 1));
    }
  });

  it('стрибок Мерехтуна на міну — вибух після стрибка, дозор по ньому не стріляє', () => {
    // сцена blinker-shard.test.ts: безодня на рядку 6 — до бійця лише стрибком
    const scene = (mine?: Vec2): GameState => {
      const water = new Set(Array.from({ length: 20 }, (_, x) => x + ',6'));
      const s = battle([op('p0', at(10, 2)), makeEnemy('blinker', 'a1', 0, at(10, 9))], field({ water }));
      s.cover = true;
      if (mine) launchMole(s, 'p0', mine);
      unit(s, 'p0').overwatch = true;
      endTurn(s);
      expect(aiStep(s)).toBe(true);
      return s;
    };
    const to = unit(scene(), 'a1').pos;
    const s = scene(to);
    expect(types(s).filter((t) => t !== 'death')).toEqual(['mole', 'turn', 'blink', 'grenade']);
    expect(mines(s)[0].center).toEqual(to);
    expect(unit(s, 'p0').overwatch).toBe(true);
  });

  it('туман: під ворогом, якого загін не бачить, — вибух одразу; і під «Якорем», Маткою та привидом', () => {
    const wall = Array.from({ length: 5 }, (_, y) => '4,' + (y + 3)); // p0 бачить (5, 2), але не (6, 5)
    const hidden: [string, Unit][] = [
      ['демон', foe('a0', at(6, 5))],
      ['«Якір»', Object.assign(foe('a0', at(6, 5)), { anchor: true })],
      ['Матка', makeEnemy('queen', 'a0', 0, at(6, 5))],
    ];
    for (const [name, u] of hidden) {
      const s = battle([op('p0', at(2, 2)), u], field({ vision: 3 }, wall));
      s.map = { ...s.map, blocked: new Set() }; // лінія рельєфу є, а огляд «Нетрів» — 3
      expect(seenEnemies(s, 'player'), name).toEqual([]);
      const hp = u.hp;
      launchMole(s, 'p0', at(6, 5));
      expect(types(s), name).toEqual(['mole', 'grenade']);
      expect(u.hp, name).toBe(hp - mines(s)[0].hits[0].damage);
      expect(s.traps, name).toBeUndefined();
    }
    const ghost = makeEnemy('shadow', 'g', 0, at(6, 2));
    ghost.hp = ghost.maxHp = 20;
    const s = battle([op('p0', at(2, 2)), ghost]);
    launchMole(s, 'p0', at(6, 2));
    expect(mines(s)).toHaveLength(1);
    expect(ghost.revealed).toBeUndefined(); // ADR-0368 п. 22: вибух привида не розкриває
    expect(seenEnemies(s, 'player')).toEqual([]);
  });

  it('свої — боєць кроком і «Стрибком», цивільний, техномант ескорту — міни не зводять', () => {
    const civ = makeCivilian(0);
    civ.pos = at(5, 3);
    const s = battle([op('p0', at(2, 2)), op('p1', at(4, 2)), civ, foe('a0', at(18, 18))], field(), { loot: 'blink' });
    launchMole(s, 'p0', at(5, 2));
    moveUnit(s, 'p1', [at(5, 2), at(6, 2)]);
    moveUnit(s, civ.id, [at(5, 2), at(5, 1)]);
    const tech = Object.assign(makeTechnomancer(), { pos: at(4, 2) });
    s.units.push(tech);
    tech.ap = 10;
    moveUnit(s, tech.id, [at(5, 2), at(5, 3)]);
    useBlink(s, 'p0', at(5, 2));
    expect(mines(s)).toEqual([]);
    expect(s.traps).toHaveLength(1);
  });

  it('демони міни не бачать: патруль іде просто на неї, до вибуху хід ШІ — той самий, що й без неї', () => {
    const run = (mine: boolean): GameEvent[] => {
      const walls = Array.from({ length: 14 }, (_, i) => [`${i + 4},9`, `${i + 4},11`]).flat(); // коридор — рядок 10
      const s = battle([op('p0', at(2, 10)), foe('a0', at(17, 10)), makeEnemy('hound', 'a1', 0, at(18, 12))], field({ vision: 3 }, walls));
      if (mine) launchMole(s, 'p0', at(8, 10));
      else unit(s, 'p0').ap -= MOLE_AP;
      for (let turn = 0; turn < 3; turn++) {
        endTurn(s);
        while (mines(s).length === 0 && aiStep(s, [at(2, 10)]));
        if (mines(s).length > 0) break;
        endTurn(s);
      }
      return s.log.filter((e) => e.type !== 'mole');
    };
    const [a, b] = [run(true), run(false)];
    const until = a.findIndex((e) => e.type === 'grenade');
    expect(until).toBeGreaterThan(3);
    expect(a[until]).toMatchObject({ center: at(8, 10), mine: true });
    expect(b.slice(0, until)).toEqual(a.slice(0, until));
  });
});

// ADR-0379 п. 12 (EARS 5, 6, 16): з відповідями демонів трутень і Око «Крота» не зводять, де б на ньому не опинились
describe('«Літуни не зводять»', () => {
  // міна — на (8, 2), поруч із літуном; кроки тест веде просто через неї
  const walk = (kind: EnemyKind, answers: boolean): GameState => {
    const s = battle([op('p0', at(2, 2)), makeEnemy(kind, 'a0', 0, at(9, 2)), makeEnemy('demon', 'a1', 0, at(12, 2))]);
    if (answers) s.answers = true;
    launchMole(s, 'p0', at(8, 2));
    endTurn(s);
    return s;
  };

  it('крок трутня й Ока — міна лежить, RNG не рушив, рух іде далі; вимкнено — вибух, як досі', () => {
    for (const kind of ['swarm', 'eye'] as const) {
      const s = walk(kind, true);
      const rng = rngOf(s);
      moveUnit(s, 'a0', [at(8, 2), at(8, 3)]);
      expect([unit(s, 'a0').pos, mines(s), rngOf(s)]).toEqual([at(8, 3), [], rng]);
      expect(s.traps).toEqual([{ kind: 'mole', pos: at(8, 2), side: 'player', by: 'p0' }]);
      const off = walk(kind, false);
      moveUnit(off, 'a0', [at(8, 2)]);
      expect([mines(off).length, off.traps]).toEqual([1, undefined]);
    }
  });

  it('далі на ту саму клітинку стає інший ворог — вибух; решта видів зводить, як досі', () => {
    const s = walk('swarm', true);
    moveUnit(s, 'a0', [at(8, 2), at(7, 2), at(6, 2), at(5, 2)]);
    moveUnit(s, 'a1', [at(11, 2), at(10, 2), at(9, 2), at(8, 2)]);
    expect(mines(s)).toMatchObject([{ center: at(8, 2), hits: [{ unitId: 'a1' }] }]);
    for (const kind of ENEMY_ORDER.filter((k) => k !== 'swarm' && k !== 'eye')) {
      const t = walk(kind, true);
      moveUnit(t, 'a0', [at(8, 2)]);
      expect([kind, mines(t).length]).toEqual([kind, 1]);
    }
  });

  it('пуск під невидимого трутня чи Око й поява зграї Матки — міна лежить; «Пастку Розриву» правило не чіпає', () => {
    for (const kind of ['swarm', 'eye'] as const) {
      const s = battle([op('p0', at(2, 2)), makeEnemy(kind, 'a0', 0, at(6, 2))], field({ vision: 3 }));
      s.answers = true;
      launchMole(s, 'p0', at(6, 2));
      expect([types(s), s.traps?.length]).toEqual([['mole'], 1]);
    }
    const nest = battle([op('p0', at(2, 2)), makeEnemy('queen', 'q', 0, at(12, 12))]);
    nest.answers = true;
    nest.traps = [{ kind: 'mole', pos: at(11, 11), side: 'player', by: 'p0' }];
    nest.objective = {
      kind: 'nest',
      id: 'q',
      every: 1,
      size: 1,
      cap: 9,
      turns: 0,
      called: 0,
      pick: () => [at(11, 11)],
      make: (i: number, pos: Vec2) => makeEnemy('swarm', 'n' + i, 0, pos),
    } as unknown as GameState['objective'];
    endTurn(nest);
    endTurn(nest);
    expect([unit(nest, 'n0').pos, mines(nest), nest.traps?.length]).toEqual([at(11, 11), [], 1]);

    // літуна в загону немає — він тут, щоб перевірити саме вид пастки
    const rift = battle([op('p0', at(2, 2), { kind: 'swarm' }), foe('z', at(18, 18))]);
    rift.answers = true;
    rift.traps = [{ kind: 'rift', pos: at(3, 2), side: 'alien', by: RIFT_TRAP_ID }];
    moveUnit(rift, 'p0', [at(3, 2)]);
    expect(types(rift)).toContain('grenade');
  });
});

describe('«Кріт»: вибух (EARS 3, 6, 8)', () => {
  it('б’є і своїх; «Щит», «Оберіг» і щит Вартового поглинають; «Вибухова суміш» не додає й не витрачається', () => {
    const warden = Object.assign(makeEnemy('warden', 'w', 0, at(6, 1)), { raged: true });
    const s = battle(
      [
        op('p0', at(2, 2)),
        op('p1', at(5, 2)),
        foe('a0', at(8, 2)),
        foe('a1', at(6, 3), { ward: 4, wardBy: 'x' }),
        warden,
        makeNode(0, at(15, 15)),
      ],
      field(),
      { loot: 'fuse' }
    );
    s.items!.a0 = kit({ shield: true });
    launchMole(s, 'p0', at(6, 2));
    endTurn(s);
    moveUnit(s, 'a0', [at(7, 2), at(6, 2)]);
    const hits = Object.fromEntries(mines(s)[0].hits.map((h) => [h.unitId, h.damage]));
    const dmg = hits.p1;
    expect(dmg).toBeGreaterThanOrEqual(3);
    expect(dmg).toBeLessThanOrEqual(5);
    expect(hits).toEqual({ p1: dmg, a0: 0, a1: Math.max(0, dmg - 4), w: 0 });
    expect(types(s)).toEqual(expect.arrayContaining(['shield', 'ward_hit', 'boss_shield']));
    expect(s.items?.p0.lootUsed).toBeUndefined();
    expect(types(s)).not.toContain('loot');
  });

  it('бочка в хресті вибухає ланцюгом, убитий підривник — теж', () => {
    const map = field({ low: new Set(['6,3', '6,4']), barrels: new Set(['6,3', '6,4']) });
    const s = mined([foe('a0', at(8, 2)), foe('a1', at(6, 5), { hp: 1 })], at(6, 2), map);
    moveUnit(s, 'a0', [at(7, 2), at(6, 2)]);
    const blasts = s.log.filter((e): e is Blast => e.type === 'grenade');
    expect(blasts.map((b) => [b.center, b.unitId, b.mine === true, b.barrel === true])).toEqual([
      [at(6, 2), 'p0', true, false],
      [at(6, 3), 'p0', false, true],
      [at(6, 4), 'p0', false, true],
    ]);
    expect(unit(s, 'a1')).toMatchObject({ hp: 0, alive: false });
    expect(unit(s, 'p0').kills).toBe(1); // і вбивство бочкою — тому, хто пустив
    const b = mined([makeEnemy('bomber', 'b0', 0, at(7, 2)), foe('a1', at(6, 3))], at(6, 2));
    unit(b, 'b0').hp = 1;
    moveUnit(b, 'b0', [at(6, 2)]);
    expect(b.log.filter((e): e is Blast => e.type === 'grenade').map((e) => [e.unitId, e.bomb === true])).toEqual([
      ['p0', false],
      ['b0', true],
    ]);
  });

  it('чужий вибух знищує міну без вибуху: граната, снаряд, бочка, підривник, інша міна; струмінь і дим — ні', () => {
    const lay = (units: Unit[], p0: Partial<UnitItems>, map = field()): GameState => {
      const s = battle([op('p0', at(2, 2)), op('p1', at(3, 2)), ...units, foe('z', at(18, 18))], map, p0);
      launchMole(s, 'p1', at(6, 2));
      return s;
    };
    const lost = (s: GameState): boolean => {
      expect(mines(s).some((b) => b.center.x === 6 && b.center.y === 2)).toBe(false);
      const gone = s.traps?.some((t) => t.by === 'p1') !== true;
      expect(s.log.filter((e) => e.type === 'mole_lost')).toEqual(gone ? [{ type: 'mole_lost', pos: at(6, 2) }] : []);
      return gone;
    };
    const grenade = lay([], { grenade: true });
    grenade.traps!.push({ kind: 'mole', pos: at(6, 4), side: 'alien', by: 'z' }); // запис сторони демонів — так само
    grenade.traps!.push({ kind: 'mole', pos: at(7, 4), side: 'alien', by: 'z' });
    throwGrenade(grenade, 'p0', at(6, 3));
    expect(grenade.traps?.map((t) => t.pos)).toEqual([at(7, 4)]);
    expect(grenade.log.pop()).toEqual({ type: 'mole_lost', pos: at(6, 4) });
    expect(lost(grenade)).toBe(true);
    expect(types(grenade).slice(-2)).toEqual(['grenade', 'mole_lost']);

    const past = lay([], { grenade: true });
    throwGrenade(past, 'p0', at(6, 4)); // хрест не дістає
    expect(lost(past)).toBe(false);

    const shell = lay([], {});
    unit(shell, 'p0').weapon = WEAPONS.launcher;
    launchShell(shell, 'p0', at(6, 3));
    expect(lost(shell)).toBe(true);

    const barrel = lay([], {}, field({ low: new Set(['6,3']), barrels: new Set(['6,3']) }));
    unit(barrel, 'p0').firingAccuracy = 9;
    unit(barrel, 'p1').pos = at(2, 9); // не на лінії вогню
    for (let i = 0; i < 20 && barrel.map.barrels!.size > 0; i++) {
      unit(barrel, 'p0').ap = 10;
      shootBarrel(barrel, 'p0', at(6, 3), 'snap');
    }
    expect(lost(barrel)).toBe(true);

    const bomber = lay([makeEnemy('bomber', 'b0', 0, at(7, 2))], {});
    endTurn(bomber);
    detonate(bomber, 'b0');
    expect(lost(bomber)).toBe(true);

    const other = lay([foe('a0', at(8, 3))], {});
    launchMole(other, 'p0', at(6, 3));
    endTurn(other);
    moveUnit(other, 'a0', [at(7, 3), at(6, 3)]);
    expect(mines(other)).toHaveLength(1);
    expect(lost(other)).toBe(true);
    expect(other.traps).toBeUndefined();

    const jet = lay([], { smoke: true });
    unit(jet, 'p0').weapon = WEAPONS.jet;
    unit(jet, 'p0').pos = at(5, 2);
    steamJet(jet, 'p0', at(1, 0));
    unit(jet, 'p0').ap = 10;
    throwSmoke(jet, 'p0', at(6, 2));
    expect(lost(jet)).toBe(false);
  });

  it('кур’єр гине на міні — перемога', () => {
    const c = Object.assign(makeEnemy('hound', 'courier', 0, at(7, 2)), { courier: true, hp: 3 });
    const s = mined([c, foe('a0', at(18, 18))], at(6, 2));
    s.objective = { kind: 'courier', id: 'courier', zone: [at(0, 19)] };
    expect(missionOutcome(s)).toBe('триває');
    moveUnit(s, 'courier', [at(6, 2)]);
    expect(missionOutcome(s)).toBe('перемога');
  });
});

describe('«Кріт»: строк і кому вбивство (EARS 7; п. 18, 19, 24)', () => {
  it('лежить до вибуху й тоді, коли бійця вбито чи евакуйовано; вбивство — живому й загиблому, евакуйованому — ні', () => {
    for (const how of ['alive', 'dead', 'gone'] as const) {
      const s = battle([op('p0', at(2, 2)), op('p1', at(3, 3)), foe('a0', at(8, 2), { hp: 3 })]);
      s.evacZone = [at(2, 2)];
      launchMole(s, 'p0', at(6, 2));
      if (how === 'gone') evacuate(s, 'p0');
      if (how === 'dead') Object.assign(unit(s, 'p0'), { hp: 0, alive: false });
      for (let i = 0; i < 9; i++) endTurn(s);
      expect(s.traps, how).toHaveLength(1);
      moveUnit(s, 'a0', [at(7, 2), at(6, 2)]);
      const who = [...s.units, ...s.evacuated!].find((u) => u.id === 'p0')!;
      expect([unit(s, 'a0').alive, who.kills, unit(s, 'p1').kills], how).toEqual([false, how === 'gone' ? 0 : 1, 0]);
      expect(s.log.slice(-2)).toMatchObject([
        { type: 'death', unitId: 'a0', killerId: 'p0' },
        { type: 'grenade', unitId: 'p0', mine: true },
      ]);
    }
  });

  it('убитий вибухом свій до лічильника не йде; міни двох бійців лежать водночас', () => {
    const s = battle([op('p0', at(2, 2)), op('p1', at(3, 2)), op('p2', at(6, 3), { hp: 1 }), foe('a0', at(8, 2))]);
    launchMole(s, 'p0', at(6, 2));
    launchMole(s, 'p1', at(3, 6));
    expect(s.traps?.map((t) => t.by)).toEqual(['p0', 'p1']);
    endTurn(s);
    moveUnit(s, 'a0', [at(7, 2), at(6, 2)]);
    expect([unit(s, 'p2').alive, unit(s, 'p0').kills]).toEqual([false, 0]);
    expect(s.traps?.map((t) => t.by)).toEqual(['p1']);
  });
});
