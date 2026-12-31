// src/core/weapons.test.ts
// Тести модуля (ADR-0299): злито з weapons, weapons-p29-8.

import { completeAssault } from './assault';
import {
  RIFLE,
  calculateHitChance,
  createGame,
  endTurn,
  makeUnit,
  moveUnit,
  mulberry32,
  resolveAttack,
  roleActionBlock,
  setOverwatch,
  weaponHasMode,
  GRENADE_DAMAGE,
  jetCells,
  launchShell,
  shellsLeft,
  shotBonus,
  steamJet,
  type GameState,
  type Unit,
  type Weapon,
  type GameMap,
  type RNG,
  type Vec2,
} from './combat';
import { createEconomy } from './economy';
import { makeSoldier } from './mission';
import { PROJECTS, PROJECT_CATALOG, WEAPON_PROJECTS, startProject, HEAVY_PROJECTS, createResearch, type ResearchState } from './research';
import { SAVE_VERSION, createParty, deserializeParty, serializeParty, type Party } from './save';
import {
  FORGE_WEAPONS,
  MACHINE_GUN,
  SHOTGUN,
  SNIPER_RIFLE,
  WEAPONS,
  WEAPON_IDS,
  isForgeWeapon,
  ALL_FORGE_WEAPONS,
  BARREL_JET_RANGE,
  BARREL_RANGE,
  HEAVY_WEAPONS,
  LAUNCHER,
  SCOPE_ACCURACY,
  STEAM_GUN,
  moduleFits,
  weaponWith,
} from './weapons';
import {
  ITEM_IDS,
  WORKSHOP_CATALOG,
  emptyStore,
  equipItem,
  equipWeapon,
  orderItem,
  removeLostEquipment,
  settleConsumables,
  unequipItem,
  workshopTick,
  createWorkshop,
  deployConsumables,
  fitStockMod,
  fitWeaponMod,
  removeWeaponMod,
  stripStockMod,
  stockOf,
  type WorkshopState,
} from './workshop';
import { describe, expect, it } from 'vitest';

// п20.4 (ADR-0165 п. 5–8, 12–13; ADR-0168; EARS 6, 8): каталог зброї, протоколи, вироби «Кузні»,
// склад і видача зброї, зброя загиблого, сейв, режими зброї в бою і «Точний постріл».
describe('weapons: weapons', () => {
  const rich = (p: Party): Party => {
    p.econ.money = 10_000;
    return p;
  };
  const done = (r: ResearchState, ...ids: (typeof r.completed)[number][]): void => {
    r.completed.push(...ids);
  };
  const stock = (w: WorkshopState, id: (typeof FORGE_WEAPONS)[number], n = 1): void => {
    w.store[id] += n;
  };

  describe('каталог зброї (ADR-0165 п. 5; назви — рішення власника п20.4 «А. Тип + назва»)', () => {
    it('чотири види: «Гарт» — чинний RIFLE, решта — числа плану фази, один режим (`only`)', () => {
      expect(WEAPON_IDS).toEqual(['rifle', 'shotgun', 'sniper', 'mg']);
      expect(FORGE_WEAPONS).toEqual(['shotgun', 'sniper', 'mg']);
      expect(WEAPONS.rifle).toBe(RIFLE);
      expect(RIFLE.name).toBe('АР-14 «Гарт»');
      const row = (w: Weapon) => [w.name, w.damage, w.range, w.only, w.modes[w.only![0]]];
      expect(row(SHOTGUN)).toEqual(['Дробовик «Шквал»', [4, 8], 6, ['snap'], { apCost: 3, accuracyMod: 1, shots: 1 }]);
      expect(row(SNIPER_RIFLE)).toEqual(['Гвинтівка «Голка»', [4, 7], 18, ['aimed'], { apCost: 6, accuracyMod: 1.3, shots: 1 }]);
      expect(row(MACHINE_GUN)).toEqual(['Кулемет «Град»', [3, 5], 12, ['auto'], { apCost: 5, accuracyMod: 0.6, shots: 4 }]); // п20.6: ×0,45 → ×0,6 (ADR-0170)
    });

    it('профілі недоступних режимів дорівнюють дозволеному — дозор (`modes.snap`) бере профіль зброї', () => {
      for (const w of [SHOTGUN, SNIPER_RIFLE, MACHINE_GUN]) {
        const p = w.modes[w.only![0]];
        expect(w.modes.snap).toEqual(p);
        expect(w.modes.aimed).toEqual(p);
        expect(w.modes.auto).toEqual(p);
        expect(['snap', 'aimed', 'auto'].filter((m) => weaponHasMode(w, m as 'snap'))).toEqual(w.only);
      }
    });

    it('isForgeWeapon — лише зброя «Кузні»', () => {
      expect(FORGE_WEAPONS.every(isForgeWeapon)).toBe(true);
      expect(isForgeWeapon('rifle')).toBe(false);
      expect(isForgeWeapon('armor')).toBe(false);
    });
  });

  describe('протоколи і вироби зброї (ADR-0165 п. 6, 12; EARS 6)', () => {
    it('свій протокол на кожну: назва — назва зброї, числа-кандидати, передумови; PROJECTS без змін', () => {
      expect(WEAPON_PROJECTS.map((p) => [p.id, p.name, p.cost, p.points, p.prerequisite])).toEqual([
        ['shotgun', 'Дробовик «Шквал»', 80, 20, undefined],
        ['sniper', 'Гвинтівка «Голка»', 96, 24, 'optics'],
        ['mg', 'Кулемет «Град»', 110, 28, 'armor'],
      ]);
      for (const p of WEAPON_PROJECTS) expect(PROJECT_CATALOG[p.id]).toBe(p);
      expect(PROJECTS.map((p) => p.id)).toEqual(['armor', 'optics', 'medkit', 'lab-extension', 'grenade', 'gun-module']);
      expect(ITEM_IDS).toEqual(['medkit', 'grenade', 'optics', 'armor', 'gun-module']); // бот і скрипти — без зброї (п20.6)
      expect([WORKSHOP_CATALOG.shotgun, WORKSHOP_CATALOG.sniper, WORKSHOP_CATALOG.mg].map((d) => [d.name, d.cost, d.ticks])).toEqual([
        ['Дробовик «Шквал»', 60, 16],
        ['Гвинтівка «Голка»', 70, 20],
        ['Кулемет «Град»', 80, 24],
      ]);
      expect(emptyStore()).toMatchObject({ shotgun: 0, sniper: 0, mg: 0 });
    });

    it('«Голка» — після «Кібернетичного ока», «Град» — після «Композитної броні»; виріб — лише після протоколу', () => {
      const p = rich(createParty(42));
      expect(() => startProject(p.econ, p.research, 'sniper')).toThrow('Передумову не завершено: Кібернетичне око');
      expect(() => startProject(p.econ, p.research, 'mg')).toThrow('Передумову не завершено: Композитна броня');
      expect(() => orderItem(p.econ, p.workshop, p.research, 'shotgun')).toThrow('Предмет ще не досліджено: Дробовик «Шквал»');
      startProject(p.econ, p.research, 'shotgun');
      expect(p.econ.money).toBe(10_000 - 80);
      done(p.research, 'shotgun');
      orderItem(p.econ, p.workshop, p.research, 'shotgun');
      expect(p.econ.money).toBe(10_000 - 80 - 60);
      for (let i = 0; i < 16; i++) workshopTick(p.workshop);
      expect(p.workshop.store.shotgun).toBe(1);
      expect(p.workshop.log.at(-1)).toEqual({ type: 'produced', id: 'shotgun' });
    });

    it('ціни — з множником науки пресета («легкий» ×0,5)', () => {
      const p = rich(createParty(42, 'легкий'));
      startProject(p.econ, p.research, 'shotgun', 'легкий');
      done(p.research, 'shotgun');
      orderItem(p.econ, p.workshop, p.research, 'shotgun', 'легкий');
      expect(p.econ.money).toBe(10_000 - 40 - 30);
    });
  });

  describe('видача зброї (ADR-0165 п. 13; EARS 6)', () => {
    it('equipWeapon: зі складу на оперативника, попередня — на склад, «Гарт» — без складу; Unit.weapon — з каталогу', () => {
      const p = createParty(42);
      const s = p.roster.soldiers[0];
      stock(p.workshop, 'shotgun');
      stock(p.workshop, 'sniper');
      equipWeapon(p.workshop, s, 'shotgun');
      expect(s.weapon).toBe(SHOTGUN);
      expect(p.workshop.equipped[s.id]).toEqual({ armor: false, optics: false, medkit: false, grenade: false, weapon: 'shotgun' });
      expect(p.workshop.store.shotgun).toBe(0);
      equipWeapon(p.workshop, s, 'sniper');
      expect(s.weapon).toBe(SNIPER_RIFLE);
      expect([p.workshop.store.shotgun, p.workshop.store.sniper]).toEqual([1, 0]);
      equipWeapon(p.workshop, s, 'rifle');
      expect(s.weapon).toBe(RIFLE);
      expect(p.workshop.store.sniper).toBe(1);
      expect(p.workshop.equipped[s.id]).toBeUndefined(); // порожній запис не тримаємо
      expect(p.workshop.log).toEqual([
        { type: 'equip', soldierId: s.id, id: 'shotgun' },
        { type: 'unequip', soldierId: s.id, id: 'shotgun' },
        { type: 'equip', soldierId: s.id, id: 'sniper' },
        { type: 'unequip', soldierId: s.id, id: 'sniper' },
      ]);
    });

    it('відмови — стан без змін: та сама зброя, немає на складі, невідома', () => {
      const p = createParty(42);
      const s = p.roster.soldiers[0];
      expect(() => equipWeapon(p.workshop, s, 'rifle')).toThrow('Ця зброя вже в оперативника: АР-14 «Гарт»');
      expect(() => equipWeapon(p.workshop, s, 'mg')).toThrow('Зброї немає на складі: Кулемет «Град»');
      expect(() => equipWeapon(p.workshop, s, 'laser' as 'mg')).toThrow('Невідома зброя: laser');
      stock(p.workshop, 'mg');
      equipWeapon(p.workshop, s, 'mg');
      expect(() => equipWeapon(p.workshop, s, 'mg')).toThrow('Ця зброя вже в оперативника: Кулемет «Град»');
      expect(p.workshop.store.mg).toBe(0);
      expect(s.weapon).toBe(MACHINE_GUN);
    });

    it('equipItem / unequipItem зі зброєю — той самий слот; запис з іншими предметами лишається', () => {
      const p = createParty(42);
      const s = p.roster.soldiers[0];
      stock(p.workshop, 'shotgun');
      p.workshop.store.medkit = 1;
      equipItem(p.workshop, s, 'medkit');
      equipItem(p.workshop, s, 'shotgun');
      expect(p.workshop.equipped[s.id]?.weapon).toBe('shotgun');
      expect(() => unequipItem(p.workshop, s, 'mg')).toThrow('Зброї немає в оперативника: Кулемет «Град»');
      expect(() => unequipItem(p.workshop, p.roster.soldiers[1], 'mg')).toThrow('Зброї немає в оперативника'); // без запису
      unequipItem(p.workshop, s, 'shotgun');
      expect(s.weapon).toBe(RIFLE);
      expect(p.workshop.store.shotgun).toBe(1);
      expect(p.workshop.equipped[s.id]).toEqual({ armor: false, optics: false, medkit: true, grenade: false });
    });

    it('загиблий: зброя з «Кузні» — на склад разом з бронею (equipment_returned); витратники — втрачено', () => {
      const p = createParty(42);
      const s = p.roster.soldiers[0];
      stock(p.workshop, 'sniper');
      p.workshop.store.armor = 1;
      p.workshop.store.grenade = 1;
      equipItem(p.workshop, s, 'armor');
      equipItem(p.workshop, s, 'grenade');
      equipWeapon(p.workshop, s, 'sniper');
      removeLostEquipment(p.workshop, [s]);
      expect(p.workshop.equipped[s.id]).toBeUndefined();
      expect([p.workshop.store.sniper, p.workshop.store.armor, p.workshop.store.grenade]).toEqual([1, 1, 0]);
      expect(p.workshop.log.slice(-2)).toEqual([
        { type: 'equipment_returned', soldierId: s.id, items: ['armor', 'sniper'] },
        { type: 'equipment_lost', soldierId: s.id, items: ['grenade'] },
      ]);
    });

    it('після місії зброя лишається при уцілілому (settleConsumables); запис лише зі зброєю не зникає', () => {
      const p = createParty(42);
      const s = p.roster.soldiers[0];
      stock(p.workshop, 'mg');
      equipWeapon(p.workshop, s, 'mg');
      settleConsumables(p.workshop, [s], {});
      expect(p.workshop.equipped[s.id]?.weapon).toBe('mg');
    });
  });

  describe('сейв (ADR-0165 п. 13; EARS 8): v4 з необов’язковими полями', () => {
    it('новий сейв зберігає склад зброї, зброю кожного і протоколи; версія — v4', () => {
      const p = createParty(42);
      const s = p.roster.soldiers[1];
      done(p.research, 'shotgun');
      stock(p.workshop, 'shotgun', 2);
      equipWeapon(p.workshop, s, 'shotgun');
      const json = serializeParty(p);
      expect(JSON.parse(json).version).toBe(SAVE_VERSION);
      expect(SAVE_VERSION).toBe(9); // п59.2: v9 — пілоти; п27.2: v8 — сюжетні картки; п25.2: v7 — план бази; п22.2: v5 — гілки кар'єри; п23.4: v6 — інциденти; поля зброї — ті самі
      const q = deserializeParty(json);
      expect(q.research.completed).toContain('shotgun');
      expect(q.workshop.store.shotgun).toBe(1);
      expect(q.workshop.equipped[s.id]?.weapon).toBe('shotgun');
      expect(q.roster.soldiers[1].weapon).toEqual(SHOTGUN);
      expect(serializeParty(q)).toBe(json);
    });

    it('п20.6 (ADR-0170, аудит PR #533): видана зброя «Кузні» — профіль з каталогу, а не зі старого сейва («Град» ×0,45 → ×0,6)', () => {
      const p = createParty(42);
      const s = p.roster.soldiers[0];
      done(p.research, 'mg');
      stock(p.workshop, 'mg', 1);
      equipWeapon(p.workshop, s, 'mg');
      const data = JSON.parse(serializeParty(p));
      data.state.roster.soldiers[0].weapon.modes.auto.accuracyMod = 0.45; // сейв між п20.4 і п20.6
      data.state.roster.soldiers[1].weapon.name = 'стара назва «Гарта»'; // «Гарт» — як у сейві
      const q = deserializeParty(JSON.stringify(data));
      expect(q.roster.soldiers[0].weapon).toEqual(MACHINE_GUN);
      expect(q.roster.soldiers[0].weapon.modes.auto.accuracyMod).toBe(0.6);
      expect(q.roster.soldiers[1].weapon.name).toBe('стара назва «Гарта»');
    });

    it('ADR-0376 EARS 11: «Гейзер» зі сейва v1.24.0 (без пострілу, довжина й шкода — у зброї) — з новим правилом', () => {
      const p = createParty(42);
      const s = p.roster.soldiers[0];
      done(p.research, 'jet');
      stock(p.workshop, 'jet', 1);
      p.workshop.store['long-barrel'] = 1;
      equipWeapon(p.workshop, s, 'jet');
      fitWeaponMod(p.workshop, s, 'long-barrel');
      const data = JSON.parse(serializeParty(p));
      const mode = { apCost: 99, accuracyMod: 0, shots: 0 };
      data.state.roster.soldiers[0].weapon = {
        name: STEAM_GUN.name,
        damage: [4, 7],
        range: 4, // зі «Стволом»
        modes: { snap: mode, aimed: mode, auto: mode },
        only: [],
        jet: { apCost: 4 },
        mod: 'long-barrel',
      };
      const q = deserializeParty(JSON.stringify(data));
      expect(q.roster.soldiers[0].weapon).toEqual(weaponWith('jet', 'long-barrel'));
      expect(JSON.parse(serializeParty(q)).version).toBe(data.version);
    });

    it('сейв v4 без полів зброї: у кожного «Гарт», склад зброї порожній, протоколи зброї не досліджено', () => {
      const p = createParty(42);
      const data = JSON.parse(serializeParty(p));
      for (const k of FORGE_WEAPONS) delete data.state.workshop.store[k]; // сейв v0.11.0 цих ключів не мав
      const q = deserializeParty(JSON.stringify(data));
      expect(q.roster.soldiers.every((u) => u.weapon.name === RIFLE.name && u.weapon.only === undefined)).toBe(true);
      expect(FORGE_WEAPONS.map((k) => q.workshop.store[k])).toEqual([0, 0, 0]);
      expect(q.research.completed.some(isForgeWeapon)).toBe(false);
      expect(Object.values(q.workshop.equipped).every((eq) => eq.weapon === undefined)).toBe(true);
    });
  });

  describe('зброя в бою (EARS 6; рішення власника п20.4 «А. Вимкнена з причиною», «А. Як є»)', () => {
    const open = { width: 20, height: 20, blocked: new Set<string>() };
    function duel(weapon: Weapon, gap = 4, role?: 'sniper'): { s: GameState; me: Unit; foe: Unit } {
      const me = makeUnit({ id: 'p', side: 'player', pos: { x: 2, y: 2 }, weapon, firingAccuracy: 0.6 });
      const foe = makeUnit({ id: 'a', side: 'alien', pos: { x: 2 + gap, y: 2 }, hp: 40, maxHp: 40 });
      const s = createGame({ map: open, units: [me, foe], rng: mulberry32(7), ...(role ? { roles: { p: { role, used: false } } } : {}) });
      return { s, me, foe };
    }

    it('режим, якого зброя не має, — відмова ядра; єдиний — стріляє своїм профілем', () => {
      const { s } = duel(SHOTGUN);
      expect(() => resolveAttack(s, 'p', 'a', 'aimed')).toThrow('не має режиму «Прицільний»');
      expect(resolveAttack(s, 'p', 'a', 'snap').shots).toHaveLength(1);
      const g = duel(MACHINE_GUN);
      expect(g.me.ap).toBe(g.me.maxAp);
      expect(resolveAttack(g.s, 'p', 'a', 'auto').shots).toHaveLength(4);
      expect(g.me.ap).toBe(g.me.maxAp - 5);
    });

    it('дальність за зброєю: «Шквал» — 6, «Голка» — 18 (далі огляду — лише по цілі, яку бачить сторона)', () => {
      expect(() => resolveAttack(duel(SHOTGUN, 7).s, 'p', 'a', 'snap')).toThrow();
      expect(resolveAttack(duel(SHOTGUN, 6).s, 'p', 'a', 'snap').shots).toHaveLength(1);
      expect(resolveAttack(duel(SNIPER_RIFLE, 12).s, 'p', 'a', 'aimed').shots).toHaveLength(1);
    });

    it('шанс новобранця: «Шквал» 60 %, «Голка» 78 %, «Град» 36 % за кулю (п20.6); дозор — ×0,7 профілю (34 / 42 / 55 / 25 %)', () => {
      const u = (w: Weapon): Unit => makeUnit({ id: 'p', side: 'player', pos: { x: 0, y: 0 }, weapon: w, firingAccuracy: 0.6 });
      expect(calculateHitChance(u(SHOTGUN), 'snap')).toBeCloseTo(0.6, 10);
      expect(calculateHitChance(u(SNIPER_RIFLE), 'aimed')).toBeCloseTo(0.78, 10);
      expect(calculateHitChance(u(MACHINE_GUN), 'auto')).toBeCloseTo(0.36, 10);
      const ow = (w: Weapon): number => Math.round(0.6 * w.modes.snap.accuracyMod * 0.7 * 100);
      expect([RIFLE, SHOTGUN, SNIPER_RIFLE, MACHINE_GUN].map(ow)).toEqual([34, 42, 55, 25]);
      const { s } = duel(SNIPER_RIFLE);
      setOverwatch(s, 'p'); // дозор — 3 AP і для «Голки»
      expect(s.units[0].ap).toBe(s.units[0].maxAp - 3);
    });

    it('«Точний постріл»: зі «Шквалом» і «Градом» — причина «не має прицільного режиму»; з «Гартом» і «Голкою» — доступний', () => {
      expect(roleActionBlock(duel(SHOTGUN, 4, 'sniper').s, 'p', 'sniper')).toBe(
        '«Точний постріл»: зброя «Дробовик «Шквал»» не має прицільного режиму'
      );
      expect(roleActionBlock(duel(MACHINE_GUN, 4, 'sniper').s, 'p', 'sniper')).toContain('не має прицільного режиму');
      expect(roleActionBlock(duel(RIFLE, 4, 'sniper').s, 'p', 'sniper')).toBeNull();
      expect(roleActionBlock(duel(SNIPER_RIFLE, 4, 'sniper').s, 'p', 'sniper')).toBeNull();
      // інші ролі зброя не обмежує
      const role = (r: 'assault' | 'medic'): string | null => {
        const { s } = duel(SHOTGUN);
        s.roles = { p: { role: r, used: false } };
        return roleActionBlock(s, 'p', r);
      };
      expect([role('assault'), role('medic')]).toEqual([null, null]);
    });
  });
});

// (колишній файл тесту)
// п29.8 (ADR-0242; ADR-0235 п. 19, п. 22, EARS 11, 14, 15): гранатомет «Грім» (снаряд по площі, 3 на бій, і постріл
// «Гарта»), паромет «Гейзер» (струмінь по лінії і постріл «Гарта», ADR-0376), модулі до зброї (приціл, магазин, ствол),
// протоколи й вироби «Кузні», склад зброї з модулем, загиблий, сейв v8 з необов'язковими полями.
describe('weapons: weapons-p29-8', () => {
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

    it('числа — рішення власника: «Грім» 10 / 3 снаряди / 6 AP і постріл «Гарта»; «Гейзер» 3 кл., 4–7, 4 AP і постріл «Гарта»', () => {
      expect(LAUNCHER.launcher).toEqual({ range: 10, ammo: 3, apCost: 6 });
      expect(LAUNCHER.modes).toEqual(RIFLE.modes);
      expect(LAUNCHER.range).toBe(RIFLE.range);
      expect(STEAM_GUN).toEqual({ ...RIFLE, name: 'Паромет «Гейзер»', jet: { apCost: 4, range: 3, damage: [4, 7] } });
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
      expect([BARREL_JET_RANGE, weaponWith('jet', 'long-barrel')]).toEqual([
        1,
        { ...STEAM_GUN, mod: 'long-barrel', jet: { apCost: 4, range: 4, damage: [4, 7] } }, // дальність пострілу — та сама
      ]);
      expect(STEAM_GUN.jet?.range).toBe(3); // каталог цілий
    });

    it('відмови без зміни стану: чужа зброя, AP, нікуди йти', () => {
      const s = op('p0', at(0, 0), STEAM_GUN);
      const a = foe('a0', at(1, 1));
      const st = battle([s, a, op('p1', at(5, 5))]);
      expect(() => steamJet(st, 'p0', at(-1, 0))).toThrow('нікуди');
      expect(() => steamJet(st, 'p1', at(1, 0))).toThrow('не має струменя');
      s.ap = 3;
      expect(() => steamJet(st, 'p0', at(1, 1))).toThrow('Недостатньо очок дій');
      expect(st.log).toEqual([]);
    });

    // ADR-0376, EARS 1: числа пострілу й дозору — «Гарта», а не струменя
    it('постріл кожним режимом і дозор — подія в подію, як у «Гарта»; струмінь зі «Стволом» дістає четверту клітинку', () => {
      for (const mode of ['snap', 'aimed', 'auto'] as const) {
        const shoot = (weapon: Weapon) => {
          const st = battle([op('p0', at(2, 2), weapon), foe('a0', at(13, 2))], openMap(), mulberry32(7));
          resolveAttack(st, 'p0', 'a0', mode);
          return [st.log, st.units.map((u) => [u.ap, u.hp])];
        };
        expect(shoot(STEAM_GUN), mode).toEqual(shoot(RIFLE));
      }
      const watch = (weapon: Weapon) => {
        const st = battle([op('p0', at(2, 2), weapon), foe('a0', at(8, 8))], openMap(), mulberry32(7));
        setOverwatch(st, 'p0');
        endTurn(st);
        moveUnit(st, 'a0', [at(8, 7), at(8, 6)]);
        return st.log;
      };
      expect(watch(STEAM_GUN).some((e) => e.type === 'shot' && e.shooterId === 'p0')).toBe(true);
      expect(watch(STEAM_GUN)).toEqual(watch(RIFLE));
      const st = battle([op('p0', at(2, 2), weaponWith('jet', 'long-barrel')), foe('a0', at(6, 2)), foe('a1', at(7, 2))]);
      expect(steamJet(st, 'p0', at(1, 0)).affected).toEqual(['a0']);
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
});
