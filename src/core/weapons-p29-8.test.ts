// src/core/weapons-p29-8.test.ts
// п29.8 (ADR-0242; ADR-0235 п. 19, п. 22, EARS 11, 14, 15): гранатомет «Грім» (снаряд по площі, 3 на бій, і постріл
// «Гарта»), паромет «Гейзер» (струмінь по лінії, без пострілу й дозору), модулі до зброї (приціл, магазин, ствол),
// протоколи й вироби «Кузні», склад зброї з модулем, загиблий, сейв v8 з необов'язковими полями.

import { describe, expect, it } from 'vitest';
import {
  GRENADE_DAMAGE,
  RIFLE,
  calculateHitChance,
  createGame,
  jetCells,
  launchShell,
  makeUnit,
  resolveAttack,
  setOverwatch,
  shellsLeft,
  shotBonus,
  steamJet,
  type GameMap,
  type GameState,
  type RNG,
  type Unit,
  type Vec2,
} from './combat';
import {
  ALL_FORGE_WEAPONS,
  BARREL_RANGE,
  FORGE_WEAPONS,
  HEAVY_WEAPONS,
  LAUNCHER,
  SCOPE_ACCURACY,
  STEAM_GUN,
  WEAPONS,
  WEAPON_IDS,
  isForgeWeapon,
  moduleFits,
  weaponWith,
} from './weapons';
import {
  createWorkshop,
  deployConsumables,
  equipItem,
  equipWeapon,
  fitStockMod,
  fitWeaponMod,
  orderItem,
  removeLostEquipment,
  removeWeaponMod,
  stripStockMod,
  stockOf,
  unequipItem,
  workshopTick,
  WORKSHOP_CATALOG,
} from './workshop';
import { HEAVY_PROJECTS, PROJECT_CATALOG, WEAPON_PROJECTS, createResearch, startProject } from './research';
import { createEconomy } from './economy';
import { makeSoldier } from './mission';
import { botTurn } from './ai-bot';
import { createParty, deserializeParty, serializeParty } from './save';
import { completeAssault } from './assault';

const minRoll: RNG = () => 0;
const openMap = (w = 20, h = 20, blocked: string[] = []): GameMap => ({ width: w, height: h, blocked: new Set(blocked) });
const at = (x: number, y: number): Vec2 => ({ x, y });
const op = (id: string, pos: Vec2, weapon = RIFLE): Unit => makeUnit({ id, side: 'player', pos, weapon });
const foe = (id: string, pos: Vec2, armor?: number): Unit =>
  makeUnit({ id, side: 'alien', pos, ...(armor !== undefined ? { armor } : {}) });
const battle = (units: Unit[], map = openMap(), rng: RNG = minRoll): GameState => createGame({ map, units, rng, startingSide: 'player' });

describe('п29.8: каталог зброї', () => {
  it('«Грім» і «Гейзер» — у ядрі; базові переліки — чинні чотири (UI — `UI_WEAPON_IDS` з п29.10, бот — `weaponRoles` з п29.11)', () => {
    expect(WEAPONS.launcher.name).toBe('Гранатомет «Грім»');
    expect(WEAPONS.jet.name).toBe('Паромет «Гейзер»');
    expect(WEAPON_IDS).toEqual(['rifle', 'shotgun', 'sniper', 'mg']);
    expect(FORGE_WEAPONS).toEqual(['shotgun', 'sniper', 'mg']);
    expect(HEAVY_WEAPONS).toEqual(['launcher', 'jet']);
    expect(ALL_FORGE_WEAPONS.every(isForgeWeapon)).toBe(true);
    expect(isForgeWeapon('rifle')).toBe(false);
  });

  it('числа — рішення власника: «Грім» 10 / 3 снаряди / 6 AP і постріл «Гарта»; «Гейзер» 3 кл., 4–7, 4 AP', () => {
    expect(LAUNCHER.launcher).toEqual({ range: 10, ammo: 3, apCost: 6 });
    expect(LAUNCHER.modes).toEqual(RIFLE.modes);
    expect(LAUNCHER.range).toBe(RIFLE.range);
    expect(STEAM_GUN.range).toBe(3);
    expect(STEAM_GUN.damage).toEqual([4, 7]);
    expect(STEAM_GUN.jet).toEqual({ apCost: 4 });
    expect(STEAM_GUN.only).toEqual([]);
  });
});

describe('п29.8: снаряд «Грому»', () => {
  it('хрест гранати, шкода гранати всім у зоні (і своїм), 6 AP, подія з shell; убивства — лише чужих', () => {
    const s = op('p0', at(2, 2), LAUNCHER);
    const ally = op('p1', at(9, 6));
    const a = foe('a0', at(9, 5));
    const b = foe('a1', at(10, 5));
    const far = foe('a2', at(11, 5));
    a.hp = 3;
    const st = battle([s, ally, a, b, far]);
    const r = launchShell(st, 'p0', at(9, 5));
    expect(r.damage).toBe(GRENADE_DAMAGE[0]);
    expect(r.affected).toEqual(['p1', 'a0', 'a1']);
    expect(ally.hp).toBe(10 - GRENADE_DAMAGE[0]);
    expect(a.alive).toBe(false);
    expect(far.hp).toBe(10);
    expect(s.ap).toBe(4);
    expect(s.kills).toBe(1);
    expect(shellsLeft(s)).toBe(2);
    const ev = st.log.find((e) => e.type === 'grenade');
    expect(ev).toMatchObject({ type: 'grenade', unitId: 'p0', center: at(9, 5), shell: true });
  });

  it('три снаряди на бій; четвертий — відмова без зміни стану; звичайний постріл лишається', () => {
    const s = op('p0', at(2, 2), LAUNCHER);
    const st = battle([s, foe('a0', at(8, 2)), foe('a1', at(15, 15))]);
    for (let i = 0; i < 3; i++) {
      s.ap = 10;
      launchShell(st, 'p0', at(6, 6));
    }
    s.ap = 10;
    expect(shellsLeft(s)).toBe(0);
    expect(() => launchShell(st, 'p0', at(6, 6))).toThrow('Снаряди «Гранатомет «Грім»» скінчились');
    expect(s.ap).toBe(10);
    resolveAttack(st, 'p0', 'a0', 'snap');
    expect(s.ap).toBe(10 - RIFLE.modes.snap.apCost);
    setOverwatch(st, 'p0');
    expect(s.overwatch).toBe(true);
  });

  it('відмови: без снарядів у зброї, AP, дальність 10 (Чебишов), край мапи, стіна на лінії, невидимий епіцентр', () => {
    const s = op('p0', at(2, 2), LAUNCHER);
    const st = battle([s, foe('a0', at(19, 19))], openMap(20, 20, ['5,2']));
    expect(() => launchShell(st, 'p0', at(2, 13))).toThrow('поза дальністю');
    expect(() => launchShell(st, 'p0', at(-1, 2))).toThrow('за межами мапи');
    expect(() => launchShell(st, 'p0', at(8, 2))).toThrow('Немає лінії');
    s.ap = 5;
    expect(() => launchShell(st, 'p0', at(4, 4))).toThrow('Недостатньо очок дій');
    s.ap = 10;
    launchShell(st, 'p0', at(12, 6)); // 10 клітинок — у дальності
    const r = op('p1', at(3, 3));
    const st2 = battle([r, foe('a0', at(9, 9))]);
    expect(() => launchShell(st2, 'p1', at(5, 5))).toThrow('не стріляє снарядами');
    // ствол: дальність 13 більша за огляд 12 — епіцентр має бачити сторона стрільця
    const b = op('p2', at(0, 0), weaponWith('launcher', 'long-barrel'));
    const st3 = battle([b, foe('a0', at(19, 19))]);
    expect(() => launchShell(st3, 'p2', at(13, 0))).toThrow('Епіцентра не видно');
    launchShell(st3, 'p2', at(12, 0));
  });
});

describe('п29.8: струмінь «Гейзера»', () => {
  it('3 клітинки в напрямку, один кидок на всіх (і своїх), броня — мінус, AP 4, подія jet', () => {
    const s = op('p0', at(5, 5), STEAM_GUN);
    const ally = op('p1', at(6, 5));
    const a = foe('a0', at(7, 5), 2);
    const b = foe('a1', at(8, 5));
    const beyond = foe('a2', at(9, 5));
    b.hp = 4;
    const st = battle([s, ally, a, b, beyond]);
    const r = steamJet(st, 'p0', at(1, 0));
    expect(r.damage).toBe(4);
    expect(r.affected).toEqual(['p1', 'a0', 'a1']);
    expect(ally.hp).toBe(6);
    expect(a.hp).toBe(8); // 4 − броня 2
    expect(b.alive).toBe(false);
    expect(beyond.hp).toBe(10);
    expect(s.ap).toBe(6);
    expect(s.kills).toBe(1);
    expect(st.log.at(-1)).toEqual({
      type: 'jet',
      unitId: 'p0',
      cells: [at(6, 5), at(7, 5), at(8, 5)],
      hits: [
        { unitId: 'p1', damage: 4 },
        { unitId: 'a0', damage: 2 },
        { unitId: 'a1', damage: 4 },
      ],
    });
  });

  it('стіна й край мапи зупиняють, низька перешкода — ні; діагональ; ствол — +1 клітинка', () => {
    const map: GameMap = { width: 10, height: 10, blocked: new Set(['7,5']), low: new Set(['6,5']) };
    const st = battle([op('p0', at(5, 5), STEAM_GUN)], map);
    expect(jetCells(st, at(5, 5), at(1, 0), 3)).toEqual([at(6, 5)]);
    expect(jetCells(st, at(5, 5), at(1, 1), 3)).toEqual([at(6, 6), at(7, 7), at(8, 8)]);
    expect(jetCells(st, at(8, 8), at(1, 1), 3)).toEqual([at(9, 9)]);
    expect(jetCells(st, at(5, 5), at(2, 0), 3)).toEqual([]);
    expect(jetCells(st, at(5, 5), at(0, 0), 3)).toEqual([]);
    expect(weaponWith('jet', 'long-barrel').range).toBe(4);
  });

  it('відмови без зміни стану: чужа зброя, AP, нікуди йти; пострілу й дозору «Гейзер» не має', () => {
    const s = op('p0', at(0, 0), STEAM_GUN);
    const a = foe('a0', at(1, 1));
    const st = battle([s, a, op('p1', at(5, 5))]);
    expect(() => steamJet(st, 'p0', at(-1, 0))).toThrow('нікуди');
    expect(() => steamJet(st, 'p1', at(1, 0))).toThrow('не має струменя');
    expect(() => resolveAttack(st, 'p0', 'a0', 'snap')).toThrow('не має режиму');
    expect(() => setOverwatch(st, 'p0')).toThrow('не стріляє з дозору');
    s.ap = 3;
    expect(() => steamJet(st, 'p0', at(1, 1))).toThrow('Недостатньо очок дій');
    expect(st.log).toEqual([]);
  });

  it('бот загону з «Гейзером» не стає в дозор і не падає (з п29.11 — `jetStep`, тести — bot-p29-11.test.ts)', () => {
    const st = battle([op('p0', at(0, 0), STEAM_GUN), foe('a0', at(19, 19))]);
    expect(() => botTurn(st, undefined, true)).not.toThrow();
    expect(st.units[0].overwatch).toBe(false);
  });
});

describe('п29.8: модулі до зброї', () => {
  it('що куди пасує: приціл — не «Гейзер», магазин — «Град» і «Грім», ствол — уся', () => {
    expect(ALL_FORGE_WEAPONS.filter((w) => moduleFits(w, 'scope'))).toEqual(['shotgun', 'sniper', 'mg', 'launcher']);
    expect(ALL_FORGE_WEAPONS.filter((w) => moduleFits(w, 'mag'))).toEqual(['mg', 'launcher']);
    expect(ALL_FORGE_WEAPONS.filter((w) => moduleFits(w, 'long-barrel'))).toEqual([...ALL_FORGE_WEAPONS]);
  });

  it('бонуси: приціл +0,1 точності, магазин +1 куля «Граду» / +1 снаряд «Грому», ствол +3 дальності; каталог цілий', () => {
    expect(weaponWith('sniper', 'scope')).toMatchObject({ accBonus: SCOPE_ACCURACY, mod: 'scope', range: 18 });
    expect(weaponWith('mg', 'mag').modes.auto.shots).toBe(5);
    expect(weaponWith('launcher', 'mag').launcher?.ammo).toBe(4);
    expect(weaponWith('shotgun', 'long-barrel').range).toBe(6 + BARREL_RANGE);
    expect(weaponWith('launcher', 'long-barrel')).toMatchObject({ range: 12 + BARREL_RANGE, launcher: { range: 10 + BARREL_RANGE } });
    expect(weaponWith('shotgun', 'mag')).toBe(WEAPONS.shotgun); // не пасує — каталог
    expect(weaponWith('rifle', 'scope')).toBe(RIFLE);
    expect(WEAPONS.mg.modes.auto.shots).toBe(4);
    expect(WEAPONS.launcher.launcher?.ammo).toBe(3);
  });

  it('приціл підіймає шанс пострілу (shotBonus); без модуля — як до п29.8', () => {
    const plain = op('p0', at(0, 0), WEAPONS.sniper);
    const scoped = op('p1', at(1, 0), weaponWith('sniper', 'scope'));
    const st = battle([plain, scoped, foe('a0', at(9, 9))]);
    expect(shotBonus(st, plain)).toBe(0);
    expect(shotBonus(st, scoped)).toBe(SCOPE_ACCURACY);
    expect(calculateHitChance(scoped, 'aimed', undefined, undefined, shotBonus(st, scoped))).toBeCloseTo(
      (scoped.firingAccuracy + SCOPE_ACCURACY) * WEAPONS.sniper.modes.aimed.accuracyMod
    );
  });
});

describe('п29.8: протоколи, «Кузня», склад', () => {
  it('протоколи: «Грім» після гранати, «Гейзер» після «Шквалу», «Збройові модулі» — без передумови; панель їх не показує', () => {
    expect(HEAVY_PROJECTS.map((p) => [p.id, p.cost, p.prerequisite])).toEqual([
      ['launcher', 120, 'grenade'],
      ['jet', 96, 'shotgun'],
      ['weapon-mods', 80, undefined],
      ['jammer', 80, 'grenade'], // п29.9 (ADR-0243): протокол «Глушник»
    ]);
    expect(PROJECT_CATALOG['weapon-mods'].name).toBe('Збройові модулі');
    expect(WEAPON_PROJECTS.map((p) => p.id)).toEqual(['shotgun', 'sniper', 'mg']);
    const econ = createEconomy();
    econ.money = 1000;
    const r = createResearch();
    expect(() => startProject(econ, r, 'launcher')).toThrow('Передумову не завершено');
    expect(() => startProject(econ, r, 'jet')).toThrow('Передумову не завершено');
    startProject(econ, r, 'weapon-mods');
    expect(r.active.map((p) => p.id)).toEqual(['weapon-mods']);
  });

  it('вироби: «Грім» 90, «Гейзер» 70, модулі по 40 за протоколом «Збройові модулі»', () => {
    expect([WORKSHOP_CATALOG.launcher.cost, WORKSHOP_CATALOG.jet.cost]).toEqual([90, 70]);
    expect(['scope', 'mag', 'long-barrel'].map((m) => WORKSHOP_CATALOG[m as 'scope'].cost)).toEqual([40, 40, 40]);
    const econ = createEconomy();
    econ.money = 1000;
    const r = createResearch();
    const w = createWorkshop();
    expect(() => orderItem(econ, w, r, 'scope')).toThrow('ще не досліджено');
    r.completed.push('weapon-mods', 'launcher');
    orderItem(econ, w, r, 'scope');
    orderItem(econ, w, r, 'launcher');
    for (let i = 0; i < 60; i++) workshopTick(w);
    expect([w.store.scope, w.store.launcher]).toEqual([1, 1]);
  });

  it('модуль: на зброю «Кузні» солдата, один на зброю, лише що пасує; зняти — на склад; зброя з модулем іде на склад з ним', () => {
    const w = createWorkshop();
    const sol = makeSoldier('s1', 'Тест');
    w.store.mg = 1;
    w.store.mag = 1;
    w.store.scope = 1;
    w.store['long-barrel'] = 1;
    expect(() => fitWeaponMod(w, sol, 'mag')).toThrow('лише на зброю з «Кузні»');
    equipWeapon(w, sol, 'mg');
    fitWeaponMod(w, sol, 'mag');
    expect(sol.weapon.modes.auto.shots).toBe(5);
    expect(w.equipped.s1).toMatchObject({ weapon: 'mg', mod: 'mag' });
    expect(() => equipItem(w, sol, 'scope')).toThrow('На зброї вже модуль');
    unequipItem(w, sol, 'mag');
    expect(sol.weapon).toBe(WEAPONS.mg);
    expect(w.store.mag).toBe(1);
    equipItem(w, sol, 'long-barrel');
    // зброю з модулем на склад — разом із модулем (`modded`), «Гарт» — у руки
    unequipItem(w, sol, 'mg');
    expect(sol.weapon).toBe(RIFLE);
    expect(w.store.mg).toBe(0);
    expect(w.modded).toEqual({ mg: { 'long-barrel': 1 } });
    expect(stockOf(w, 'mg', 'long-barrel')).toBe(1);
    expect(() => equipWeapon(w, sol, 'mg')).toThrow('Зброї немає на складі');
    equipWeapon(w, sol, 'mg', 'long-barrel');
    expect(sol.weapon.range).toBe(12 + BARREL_RANGE);
    expect(w.modded).toBeUndefined();
    expect(() => equipWeapon(w, sol, 'mg', 'long-barrel')).toThrow('вже в оперативника');
    removeWeaponMod(w, sol);
    expect(() => removeWeaponMod(w, sol)).toThrow('немає модуля');
    expect(() => equipWeapon(w, sol, 'shotgun', 'mag')).toThrow('не ставиться');
    expect(() => unequipItem(w, sol, 'scope')).toThrow('Модуля немає');
    w.store.jet = 1;
    equipWeapon(w, sol, 'jet');
    expect(() => fitWeaponMod(w, sol, 'scope')).toThrow('не ставиться на «Паромет «Гейзер»»');
    expect(w.log.filter((e) => e.type === 'mod_fit' || e.type === 'mod_remove').map((e) => e.type)).toEqual([
      'mod_fit',
      'mod_remove',
      'mod_fit',
      'mod_remove',
    ]);
  });

  it('загиблий: зброя з модулем — на склад разом із ним; снаряди «Грому» — повні на кожен бій', () => {
    const w = createWorkshop();
    const sol = makeSoldier('s1', 'Тест');
    w.store.launcher = 1;
    w.store.mag = 1;
    equipWeapon(w, sol, 'launcher');
    fitWeaponMod(w, sol, 'mag');
    sol.shells = 4;
    expect(shellsLeft(sol)).toBe(0);
    deployConsumables(w, [sol]);
    expect(shellsLeft(sol)).toBe(4);
    removeLostEquipment(w, [sol]);
    expect(w.modded).toEqual({ launcher: { mag: 1 } });
    expect(w.log.at(-1)).toEqual({ type: 'equipment_returned', soldierId: 's1', items: ['launcher'], mod: 'mag' });
  });
});

describe('п29.8: сейв v8 з необов’язковими полями (EARS 15)', () => {
  it('зброя з модулем на бійці й на складі — після завантаження та сама; без модулів поля `modded` немає', () => {
    const p = createParty(5);
    expect(JSON.parse(serializeParty(p)).state.workshop.modded).toBeUndefined();
    const sol = p.roster.soldiers[0];
    p.workshop.store.sniper = 2;
    p.workshop.store.scope = 2;
    equipWeapon(p.workshop, sol, 'sniper');
    fitWeaponMod(p.workshop, sol, 'scope');
    const other = p.roster.soldiers[1];
    equipWeapon(p.workshop, other, 'sniper');
    fitWeaponMod(p.workshop, other, 'scope');
    unequipItem(p.workshop, other, 'sniper');
    const q = deserializeParty(serializeParty(p));
    expect(q.roster.soldiers[0].weapon).toEqual(weaponWith('sniper', 'scope'));
    expect(q.workshop.equipped[sol.id]).toMatchObject({ weapon: 'sniper', mod: 'scope' });
    expect(q.workshop.modded).toEqual({ sniper: { scope: 1 } });
    expect(serializeParty(q)).toBe(serializeParty(p));
  });

  it('пошкоджені поля модулів — відмова «Кузня»', () => {
    const p = createParty(5);
    const data = JSON.parse(serializeParty(p));
    data.state.workshop.modded = { shotgun: { mag: 1 } };
    expect(() => deserializeParty(JSON.stringify(data))).toThrow('Кузня');
    data.state.workshop.modded = { mg: { mag: 0 } };
    expect(() => deserializeParty(JSON.stringify(data))).toThrow('Кузня');
    data.state.workshop.modded = {};
    expect(() => deserializeParty(JSON.stringify(data))).toThrow('Кузня');
    delete data.state.workshop.modded;
    data.state.workshop.equipped = {
      [p.roster.soldiers[0].id]: { armor: false, optics: false, medkit: false, grenade: false, mod: 'scope' },
    };
    expect(() => deserializeParty(JSON.stringify(data))).toThrow('Кузня');
  });
});

describe('п29.8: аудит PR #617', () => {
  it('струмінь по діагоналі не проходить стик двох стін; неправильний напрямок — своя відмова', () => {
    const map: GameMap = { width: 10, height: 10, blocked: new Set(['1,0', '0,1']) };
    const st = battle([op('p0', at(0, 0), STEAM_GUN), foe('a0', at(2, 2))], map);
    expect(jetCells(st, at(0, 0), at(1, 1), 3)).toEqual([]);
    expect(() => steamJet(st, 'p0', at(1, 1))).toThrow('нікуди');
    expect(() => steamJet(st, 'p0', at(2, 1))).toThrow('один із восьми');
    const one: GameMap = { width: 10, height: 10, blocked: new Set(['1,0']) };
    expect(jetCells(battle([op('p0', at(0, 0), STEAM_GUN)], one), at(0, 0), at(1, 1), 2)).toEqual([at(1, 1), at(2, 2)]);
  });

  it('модуль на зброю на складі й назад (`fitStockMod`, `stripStockMod`); «без модуля» в причині відмови', () => {
    const w = createWorkshop();
    w.store.mg = 1;
    w.store.mag = 1;
    expect(() => fitStockMod(w, 'shotgun', 'mag')).toThrow('не ставиться');
    expect(() => fitStockMod(w, 'sniper', 'scope')).toThrow('Зброї немає на складі: Гвинтівка «Голка» без модуля');
    w.store.sniper = 1;
    expect(() => fitStockMod(w, 'sniper', 'scope')).toThrow('Модуля немає на складі');
    fitStockMod(w, 'mg', 'mag');
    expect([w.store.mg, w.store.mag, w.modded]).toEqual([0, 0, { mg: { mag: 1 } }]);
    const sol = makeSoldier('s1', 'Тест');
    equipWeapon(w, sol, 'mg', 'mag');
    expect(() => equipWeapon(w, sol, 'mg')).toThrow('Кулемет «Град» без модуля');
    unequipItem(w, sol, 'mg');
    stripStockMod(w, 'mg', 'mag');
    expect([w.store.mg, w.store.mag, w.modded]).toEqual([1, 1, undefined]);
    expect(() => stripStockMod(w, 'mg', 'mag')).toThrow('На складі немає');
    expect(w.log.filter((e) => e.type === 'mod_fit' || e.type === 'mod_remove')).toEqual([
      { type: 'mod_fit', weapon: 'mg', id: 'mag' },
      { type: 'mod_remove', weapon: 'mg', id: 'mag' },
    ]);
  });

  it('програний штурм бази забирає й половину зброї з модулем (`store_lost.modded`)', () => {
    const p = createParty(3);
    p.workshop.modded = { mg: { mag: 3 }, sniper: { scope: 1 } };
    p.workshop.store.medkit = 2;
    p.campaign.assaultPending = true;
    completeAssault(p, 'поразка');
    expect(p.workshop.modded).toEqual({ mg: { mag: 2 }, sniper: { scope: 1 } });
    expect(p.workshop.log.at(-1)).toEqual({ type: 'store_lost', lost: { medkit: 1 }, modded: { mg: { mag: 1 } } });
    p.workshop.store.medkit = 0;
    p.workshop.modded = { jet: { 'long-barrel': 2 } };
    p.campaign.assaultPending = true;
    completeAssault(p, 'поразка');
    expect(p.workshop.modded).toEqual({ jet: { 'long-barrel': 1 } });
    expect(p.workshop.log.at(-1)).toEqual({ type: 'store_lost', lost: {}, modded: { jet: { 'long-barrel': 1 } } });
  });
});
