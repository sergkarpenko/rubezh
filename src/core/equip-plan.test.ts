// src/core/equip-plan.test.ts
// План спорядження: кожен рядок таблиці кнопки «Спорядити», межі режиму «лише порожні слоти», заміни бота (ADR-0362 п. 6)
// і кнопка «видає й міняє на краще» (ADR-0374 п. 7–12).
import { describe, expect, it } from 'vitest';
import { SOLDIER_ROLES, type SoldierRole } from './career';
import { mulberry32, type RNG, type Unit } from './combat';
import { EQUIP_BUTTON_RULE, applyEquipPlan, equipCount, equipPlan, equipShare, type EquipPlanOptions, type EquipStep } from './equip-plan';
import { CAMPAIGN_POLICY } from './party-bot';
import { createParty, type Party } from './save';
import { squadSize } from './research';
import { readySoldiers } from './squad';
import { ALL_FORGE_WEAPONS, WEAPON_MOD_IDS, isForgeWeapon, isWeaponMod, moduleFits, type ForgeWeaponId, type WeaponModId } from './weapons';
import {
  ALL_BREW_IDS,
  LOOT_IDS,
  addStock,
  equipItem,
  equipKeyItem,
  equipWeapon,
  equipmentOf,
  fitWeaponMod,
  stockOf,
  type ItemId,
  type ItemSlot,
  type SoldierEquipment,
} from './workshop';

type Role = SoldierRole | null;

// Загін із заданими ролями, протоколи зброї й модулів завершено, склад — лише `stock`.
function crew(roles: readonly Role[], stock: Partial<Record<ItemId, number>> = {}): Party {
  const p = createParty(42, 'норма');
  p.roster.soldiers = p.roster.soldiers.slice(0, roles.length);
  roles.forEach((role, i) => (p.roster.careers[p.roster.soldiers[i].id].role = role));
  p.research.completed.push('armor', 'shotgun', 'sniper', 'mg', 'launcher', 'jet', 'weapon-mods');
  Object.assign(p.workshop.store, stock);
  return p;
}

// Видати річ повз план: спорядження, яке в бійця вже є.
function wear(p: Party, i: number, ...ids: ItemId[]): void {
  for (const id of ids) {
    p.workshop.store[id] += 1;
    equipItem(p.workshop, p.roster.soldiers[i], id);
  }
}

function button(p: Party, squad = p.roster.soldiers.length, soldiers: readonly Unit[] = p.roster.soldiers): EquipStep[] {
  return equipPlan(p, soldiers, { rule: EQUIP_BUTTON_RULE, squad });
}

// План рядками «номер бійця: речі»: `['1: sniper+scope', …]`.
function brief(p: Party, steps: readonly EquipStep[]): string[] {
  return p.roster.soldiers.flatMap((s, i) => {
    const mine = steps.filter((x) => x.soldierId === s.id);
    const names = mine.map((x) => (x.off ? '−' : '') + x.id + (x.mod === undefined ? '' : '+' + x.mod));
    return names.length === 0 ? [] : [i + 1 + ': ' + names.join(', ')];
  });
}

describe('таблиця кнопки «Спорядити» (EQUIP_BUTTON_RULE)', () => {
  it('перший прохід — таблиця бота кампанії, крім зброї штурмовика (#1384); легка броня — усім; другий — «Ствол», «Приціл», «Магазин», «Стрибок»', () => {
    const { weaponRoles, weaponMods, lightArmor, brew, loot } = CAMPAIGN_POLICY;
    expect(weaponRoles?.assault).toBe('launcher'); // бот — ADR-0374 п. 6; таблиця кнопки — «Гейзер», ADR-0362 п. 6
    expect(EQUIP_BUTTON_RULE).toEqual({
      weaponRoles: { ...weaponRoles, assault: 'jet' },
      weaponMods,
      lightArmor,
      brew,
      loot,
      extraMods: ['long-barrel', 'scope', 'mag'],
      extraLoot: ['blink'],
    });
    expect([...EQUIP_BUTTON_RULE.lightArmor!].sort()).toEqual([...SOLDIER_ROLES, 'none'].sort());
  });

  it('броня: легка — кожному без броні за чергою; важкої кнопка не дає і не знімає', () => {
    const p = crew([null, 'assault', 'sniper', 'medic'], { 'light-armor': 2, armor: 5 });
    wear(p, 0, 'armor');
    expect(brief(p, button(p))).toEqual(['2: light-armor', '3: light-armor']);
    wear(p, 1, 'light-armor');
    expect(brief(p, button(p))).toEqual(['3: light-armor', '4: light-armor']);
  });

  it('око, гель, граната, заряд — кожен у свій порожній слот, усім бійцям області, не лише першим', () => {
    const p = crew([null, null], { optics: 2, medkit: 1, grenade: 2, 'breach-charge': 1 });
    wear(p, 0, 'optics', 'breach-charge');
    expect(brief(p, button(p, 0))).toEqual(['1: medkit, grenade', '2: optics, grenade, breach-charge']);
  });

  it('зброя замість «Гарту» — за роллю; рольової немає — лишається «Гарт», хоч інша на складі є', () => {
    const all: Role[] = ['sniper', 'assault', 'medic', 'runesmith', null];
    const p = crew(all, { sniper: 9, shotgun: 9, mg: 9, launcher: 9, jet: 9 });
    expect(brief(p, button(p))).toEqual(['1: sniper', '2: jet', '3: launcher', '4: launcher', '5: launcher']);
    expect(button(crew(all, { shotgun: 9, mg: 9 }))).toEqual([]);
  });

  it('протоколу «Гейзера» чи «Грому» ще немає — «Шквал» і «Град»; немає й цих — нічого', () => {
    const p = crew(['assault', 'medic'], { shotgun: 9, mg: 9 });
    p.research.completed = ['shotgun', 'mg'];
    expect(brief(p, button(p))).toEqual(['1: shotgun', '2: mg']);
    p.research.completed = [];
    expect(button(p)).toEqual([]);
  });

  it('кованої зброї не замінює, хоч вона й не за роллю', () => {
    const p = crew(['sniper'], { sniper: 1 });
    wear(p, 0, 'mg');
    expect(button(p)).toEqual([]);
  });

  it('примірник зброї: з модулем за таблицею, далі без модуля, далі з іншим — одна видача кожен', () => {
    const p = crew(['sniper', 'sniper', 'sniper', 'sniper'], { sniper: 1 });
    p.workshop.modded = { sniper: { 'long-barrel': 1, scope: 1 } };
    expect(brief(p, button(p))).toEqual(['1: sniper+scope', '2: sniper', '3: sniper+long-barrel']);
  });

  it('модуль — на ковану зброю без модуля: «Приціл» «Голці», «Магазин» «Граду» й «Грому»; поставленого не міняє', () => {
    const p = crew(['sniper', 'medic', null, 'sniper'], { sniper: 1, launcher: 1, scope: 1, mag: 2 });
    wear(p, 2, 'mg');
    wear(p, 3, 'sniper', 'long-barrel');
    expect(brief(p, button(p))).toEqual(['1: sniper, scope', '2: launcher, mag', '3: mag']);
    expect(button(crew([null], { scope: 1 }))).toEqual([]); // «Гарт» модуля не має
  });

  it('другий прохід — після першого для всіх: єдиний «Приціл» дістається «Голці», а не першому в черзі', () => {
    const p = crew([null, 'sniper'], { scope: 1 });
    wear(p, 0, 'mg');
    wear(p, 1, 'sniper');
    expect(brief(p, button(p))).toEqual(['2: scope']);
    p.workshop.store.scope = 2;
    expect(brief(p, button(p))).toEqual(['1: scope', '2: scope']);
  });

  it('другий прохід модулів — перший, що пасує, у порядку «Ствол», «Приціл», «Магазин»', () => {
    const p = crew(['assault', 'assault', 'assault', null], { 'long-barrel': 1, scope: 3, mag: 0 });
    wear(p, 0, 'shotgun');
    wear(p, 1, 'jet'); // «Приціл» на «Гейзер» не стає
    wear(p, 2, 'shotgun');
    wear(p, 3, 'mg');
    expect(brief(p, button(p))).toEqual(['1: long-barrel', '3: scope', '4: scope']);
    p.workshop.store['long-barrel'] = 2;
    expect(brief(p, button(p))).toEqual(['1: long-barrel', '2: long-barrel', '3: scope', '4: scope']);
  });

  it('виріб — перший зі складу за таблицею, один на бійця; «Стрибок» — лише коли решти немає', () => {
    const p = crew([null, null, null, null], { venom: 1, rune: 1, cloak: 1, blink: 3 });
    wear(p, 1, 'web');
    expect(brief(p, button(p))).toEqual(['1: cloak', '3: rune', '4: venom']);
    p.workshop.store.venom = 0;
    expect(brief(p, button(p))).toEqual(['1: cloak', '3: rune', '4: blink']);
  });

  it('«Вибухова суміш» — лише бійцеві з гранатою (виданою чи з цього плану) або з «Громом»', () => {
    const p = crew(['sniper', 'sniper', 'medic', 'sniper'], { fuse: 9, grenade: 1, launcher: 1 });
    wear(p, 0, 'grenade');
    expect(brief(p, button(p))).toEqual(['1: fuse', '2: grenade, fuse', '3: launcher, fuse']);
  });

  it('зілля: «Еліксир» — без стимулятора й щита; інакше «Стимулятор» і «Щит» у порожні слоти; дим — свій слот', () => {
    const p = crew([null, null, null, null, null], { elixir: 1, stim: 9, shield: 9, smoke: 4 });
    wear(p, 0, 'stim');
    wear(p, 3, 'elixir');
    wear(p, 4, 'stim', 'shield', 'smoke');
    expect(brief(p, button(p))).toEqual(['1: shield, smoke', '2: elixir, smoke', '3: stim, shield, smoke', '4: smoke']);
  });

  // «Кріт» — п83.5 (ADR-0368 п. 36, 39), вибір власника
  it.each(['jammer', 'mole'] as const)('%s — один, першому; є в когось із загону — немає; у бійця поза загоном — не рахується', (id) => {
    const p = crew([null, null, null], { [id]: 3 });
    expect(brief(p, button(p, 2))).toEqual(['1: ' + id]);
    expect(button(p, 0)).toEqual([]);
    wear(p, 2, id);
    expect(brief(p, button(p, 2))).toEqual(['1: ' + id]);
    wear(p, 1, id);
    expect(button(p, 2)).toEqual([]);
  });

  // п82.5 (ADR-0366 п. 16)
  it('«Жайвір» — кожному з перших `squad` бійців, поки є на складі; виданого не чіпає', () => {
    const p = crew([null, null, null, null], { skylark: 3 });
    wear(p, 0, 'skylark');
    expect(brief(p, button(p, 3))).toEqual(['2: skylark', '3: skylark']); // третій на складі лишається: четвертий — поза загоном
    p.workshop.store.skylark = 1;
    expect(brief(p, button(p))).toEqual(['2: skylark']);
    expect(brief(p, equipPlan(p, p.roster.soldiers, { rule: EQUIP_BUTTON_RULE, squad: 4, groups: ['brew', 'loot'] }))).toEqual([]);
  });

  it('вироби, зілля, дим і «Стрибок» — лише першим `squad` бійцям; решта речей — усім', () => {
    const p = crew([null, null], { cloak: 1, blink: 2, elixir: 2, smoke: 2, 'light-armor': 2, launcher: 2, mag: 2 });
    expect(brief(p, button(p, 1))).toEqual(['1: launcher, mag, light-armor, elixir, smoke, cloak', '2: launcher, mag, light-armor']);
  });

  it('черга — порядок переліку бійців (загін місії), а не ростера', () => {
    const p = crew([null, null, null], { optics: 1, jammer: 1 });
    const [, b, c] = p.roster.soldiers;
    expect(brief(p, button(p, 2, [c, b]))).toEqual(['3: optics, jammer']);
  });
});

// Випадковий стан: ролі, частина спорядження вже видана, склад 0–2 кожної речі, зокрема зброя з модулями.
function randomParty(rng: RNG): Party {
  const roles: Role[] = [...SOLDIER_ROLES, null];
  const some = <T>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
  const p = crew(Array.from({ length: 6 }, () => some(roles)));
  if (rng() < 0.3) p.research.completed = ['shotgun', 'sniper', 'mg'];
  p.roster.soldiers.forEach((s, i) => {
    const one = (id: ItemId): void => (rng() < 0.3 ? wear(p, i, id) : undefined);
    one(some(['armor', 'light-armor']));
    for (const id of ['optics', 'medkit', 'grenade', 'breach-charge', 'smoke', 'jammer'] as const) one(id);
    if (rng() < 0.2) wear(p, i, 'elixir');
    else for (const id of ['stim', 'shield'] as const) one(id);
    one(some(LOOT_IDS));
    if (rng() < 0.4) {
      const weapon = some(ALL_FORGE_WEAPONS);
      wear(p, i, weapon);
      const mod = some(WEAPON_MOD_IDS);
      if (rng() < 0.4 && moduleFits(weapon, mod)) wear(p, i, mod);
    }
    if (rng() < 0.1) p.roster.hospital[s.id] = 5;
  });
  for (const id of ['armor', 'light-armor', 'optics', 'medkit', 'grenade', 'breach-charge', 'jammer'] as const)
    p.workshop.store[id] = Math.floor(rng() * 3);
  for (const id of [...ALL_BREW_IDS, ...LOOT_IDS, ...ALL_FORGE_WEAPONS, ...WEAPON_MOD_IDS]) p.workshop.store[id] = Math.floor(rng() * 3);
  for (const weapon of ALL_FORGE_WEAPONS)
    for (const mod of WEAPON_MOD_IDS) if (moduleFits(weapon, mod) && rng() < 0.2) addStock(p.workshop, weapon, mod, 1);
  return p;
}

const gear = (p: Party): string => JSON.stringify([p.workshop, p.roster]);

describe('план кнопки на випадкових станах', () => {
  const SEEDS = Array.from({ length: 300 }, (_, i) => i + 1);
  // Кнопка «Загону»: боєготові в порядку ростера, вироби й зілля — першим за розміром загону.
  const scene = (seed: number): { p: Party; ready: Unit[]; options: EquipPlanOptions; steps: EquipStep[] } => {
    const p = randomParty(mulberry32(seed));
    const ready = readySoldiers(p.roster);
    const options = { rule: EQUIP_BUTTON_RULE, squad: squadSize(p.research) };
    return { p, ready, options, steps: equipPlan(p, ready, options) };
  };

  it('план не міняє партії і для того самого входу той самий; повторний після видачі — порожній', () => {
    let issued = 0;
    for (const seed of SEEDS) {
      const { p, ready, options, steps } = scene(seed);
      const before = gear(p);
      expect(equipPlan(p, ready, options)).toEqual(steps);
      expect(gear(p)).toBe(before);
      applyEquipPlan(p.workshop, ready, steps);
      expect(equipPlan(p, ready, options)).toEqual([]);
      issued += steps.length;
    }
    expect(issued).toBeGreaterThan(SEEDS.length * 5); // стани не порожні: у середньому понад п'ять видач
  });

  it('видане не чіпає, пораненим не дає, зі складу бере рівно видане; стан — як після тих самих видач по одній', () => {
    for (const seed of SEEDS) {
      const { p, ready, steps } = scene(seed);
      const q = randomParty(mulberry32(seed));
      const was = JSON.parse(JSON.stringify(p.workshop)) as Party['workshop'];
      applyEquipPlan(p.workshop, ready, steps);
      expect(steps.filter((x) => x.off === true || !ready.some((s) => s.id === x.soldierId))).toEqual([]);
      for (const [id, eq] of Object.entries(was.equipped))
        expect(p.workshop.equipped[id]).toMatchObject(Object.fromEntries(Object.entries(eq).filter(([, v]) => v !== false)));
      const count = (id: ItemId, mod?: WeaponModId): number => steps.filter((x) => x.id === id && x.mod === mod).length;
      for (const id of Object.keys(was.store) as ItemId[]) expect(p.workshop.store[id]).toBe(was.store[id] - count(id));
      for (const w of ALL_FORGE_WEAPONS)
        for (const m of WEAPON_MOD_IDS) expect(stockOf(p.workshop, w, m)).toBe(stockOf(was, w, m) - count(w, m));
      for (const x of steps) {
        const s = q.roster.soldiers.find((u) => u.id === x.soldierId)!;
        if (isForgeWeapon(x.id)) equipWeapon(q.workshop, s, x.id, x.mod);
        else if (isWeaponMod(x.id)) fitWeaponMod(q.workshop, s, x.id);
        else equipItem(q.workshop, s, x.id);
      }
      expect(gear(p)).toBe(gear(q));
    }
  });

  it('після видачі порожнім лишається лише слот, для якого на складі нічого немає (таблиця ADR-0362 п. 6)', () => {
    for (const seed of SEEDS) {
      const { p, ready, options, steps } = scene(seed);
      applyEquipPlan(p.workshop, ready, steps);
      const { store } = p.workshop;
      const has = (id: ItemId): boolean => store[id] > 0;
      const any = (w: ForgeWeaponId): boolean => has(w) || WEAPON_MOD_IDS.some((m) => stockOf(p.workshop, w, m) > 0);
      ready.forEach((s, i) => {
        const eq: Partial<SoldierEquipment> = equipmentOf(p.workshop, s.id) ?? {};
        const role = p.roster.careers[s.id].role;
        const heavy = p.research.completed.includes('launcher');
        const mine: ForgeWeaponId =
          role === 'sniper' ? 'sniper' : role === 'assault' ? (heavy ? 'jet' : 'shotgun') : heavy ? 'launcher' : 'mg';
        const left = {
          armor: !eq.armor && !eq.light && has('light-armor'),
          optics: !eq.optics && has('optics'),
          medkit: !eq.medkit && has('medkit'),
          grenade: !eq.grenade && has('grenade'),
          charge: !eq.charge && has('breach-charge'),
          weapon: eq.weapon === undefined && any(mine),
          mod: eq.weapon !== undefined && eq.mod === undefined && WEAPON_MOD_IDS.some((m) => moduleFits(eq.weapon!, m) && has(m)),
          loot: eq.loot === undefined && LOOT_IDS.some((id) => has(id) && (id !== 'fuse' || eq.grenade || eq.weapon === 'launcher')),
          stim: !eq.stim && !eq.elixir && has('stim'),
          shield: !eq.shield && !eq.elixir && has('shield'),
          smoke: !eq.smoke && has('smoke'),
        };
        const squadOnly = ['loot', 'stim', 'shield', 'smoke'];
        const open = Object.entries(left).filter(([slot, yes]) => yes && (i < options.squad || !squadOnly.includes(slot)));
        expect({ seed, soldier: i, open }).toEqual({ seed, soldier: i, open: [] });
      });
    }
  });

  it('частка бійця — той самий план із переліком з одного бійця: рівно його речі, решті — нічого', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const { p, ready, steps } = scene(seed);
      const s = ready[ready.length - 1];
      const others = JSON.stringify(ready.slice(0, -1).map((u) => [u, p.workshop.equipped[u.id]]));
      const log = p.workshop.log.length;
      applyEquipPlan(p.workshop, [s], steps);
      const mine = steps.filter((x) => x.soldierId === s.id);
      expect(p.workshop.log.slice(log).map((e) => ('id' in e ? e.id : null))).toEqual(mine.map((x) => x.id));
      expect(JSON.stringify(ready.slice(0, -1).map((u) => [u, p.workshop.equipped[u.id]]))).toBe(others);
    }
  });
});

describe('режим бота «із замінами» (replace)', () => {
  const swap = (p: Party, options: Partial<EquipPlanOptions> = {}): string[] =>
    brief(p, equipPlan(p, p.roster.soldiers, { rule: EQUIP_BUTTON_RULE, squad: p.roster.soldiers.length, replace: true, ...options }));

  it('інша зброя «Кузні» — на рольову; зняту бере наступний у черзі', () => {
    const p = crew(['sniper', null, 'medic'], { sniper: 1 });
    wear(p, 0, 'launcher');
    wear(p, 1, 'launcher');
    expect(swap(p)).toEqual(['1: sniper', '3: launcher']);
    expect(brief(p, button(p))).toEqual([]);
  });

  it('важка броня — на легку, коли легка є на складі; легка — на важку, коли таблиця легкої не дає', () => {
    const p = crew([null, null], { 'light-armor': 1 });
    wear(p, 0, 'armor');
    wear(p, 1, 'armor');
    expect(swap(p)).toEqual(['1: −armor, light-armor']);
    applyEquipPlan(p.workshop, p.roster.soldiers, equipPlan(p, p.roster.soldiers, { rule: EQUIP_BUTTON_RULE, squad: 0, replace: true }));
    expect(p.workshop.store).toMatchObject({ armor: 1, 'light-armor': 0 });
    expect(swap(p, { rule: {} })).toEqual(['1: −light-armor, armor']);
  });

  it('«Вибухова суміш» без гранати й «Грому» — на склад і тому, кому вона щось дасть, хоч він і раніше в черзі', () => {
    const p = crew([null, null, null, null]);
    wear(p, 0, 'grenade');
    wear(p, 1, 'fuse');
    wear(p, 2, 'cloak'); // виріб, що діє, не знімається
    wear(p, 3, 'grenade', 'fuse');
    expect(swap(p)).toEqual(['1: fuse', '2: −fuse']);
    expect(button(p)).toEqual([]);
  });

  it('скасування плану (його вертає applyEquipPlan) повертає й зняте на склад: важку броню й непридатну суміш', () => {
    const p = crew([null, null], { 'light-armor': 1 });
    wear(p, 0, 'armor', 'fuse');
    const state = (): object => structuredClone([p.roster.soldiers, p.workshop.store, p.workshop.equipped]);
    const before = state();
    const steps = equipPlan(p, p.roster.soldiers, { rule: EQUIP_BUTTON_RULE, squad: 2, replace: true });
    expect(brief(p, steps)).toEqual(['1: −armor, light-armor, −fuse']);
    const undo = applyEquipPlan(p.workshop, p.roster.soldiers, steps);
    expect(p.workshop.store).toMatchObject({ armor: 1, 'light-armor': 0, fuse: 1 });
    applyEquipPlan(p.workshop, p.roster.soldiers, undo);
    expect(state()).toEqual(before);
  });

  it('groups — лише названі групи слотів', () => {
    const stock = { launcher: 1, mag: 1, optics: 1, jammer: 1, smoke: 1, cloak: 1 };
    const p = crew([null], stock);
    expect(swap(p, { groups: ['weapon'] })).toEqual(['1: launcher, mag']);
    expect(swap(p, { groups: ['gear'] })).toEqual(['1: optics, jammer']);
    expect(swap(p, { groups: ['brew'] })).toEqual(['1: smoke']);
    expect(swap(p, { groups: ['loot'] })).toEqual(['1: cloak']);
  });

  it('модуль за таблицею, що зброї не пасує, не ставиться — ні зі складу зброї, ні окремо', () => {
    const p = crew(['sniper', 'assault'], { sniper: 1, shotgun: 1, mag: 5, scope: 5 });
    p.research.completed = p.research.completed.filter((id) => id !== 'jet');
    expect(swap(p, { rule: { weaponMods: { sniper: 'mag', shotgun: 'scope' } } })).toEqual(['1: sniper', '2: shotgun, scope']);
  });

  it('порожня таблиця: типова зброя ролі, важка броня; ні модулів, ні зілля, ні виробів', () => {
    const p = crew(['assault', null], { shotgun: 1, jet: 1, mg: 1, launcher: 1, armor: 1, 'light-armor': 2, scope: 2, stim: 2, venom: 2 });
    expect(swap(p, { rule: {} })).toEqual(['1: shotgun, armor', '2: mg']);
  });
});

describe('кнопка «видає й міняє на краще» (better, ADR-0374 п. 7–12)', () => {
  const better = (p: Party): EquipStep[] =>
    equipPlan(p, p.roster.soldiers, { rule: EQUIP_BUTTON_RULE, squad: p.roster.soldiers.length, better: true });
  const plan = (p: Party): string[] => brief(p, better(p));
  const share = (p: Party, i: number): string[] => brief(p, equipShare(better(p), p.roster.soldiers[i].id));
  // Те, що «Повернути» має відновити: спорядження, склад із модулями на зброї й показники бійців; порядок полів — байдуже.
  const kit = ({ roster, workshop: { store, equipped, modded } }: Party): object =>
    structuredClone({ soldiers: roster.soldiers, store, equipped, modded });

  it.each([['shotgun'], ['jet'], ['shotgun', 'scope'], ['jet', 'long-barrel']] as ItemId[][])(
    'штурмовик із %s %s → «Грім»: з «Магазином», далі без модуля, далі з іншим; колишня зброя — на склад своєю копією',
    (weapon, mod) => {
      const p = crew(['assault', 'assault', 'assault', 'assault'], { launcher: 1 });
      p.workshop.modded = { launcher: { scope: 1, mag: 1 } };
      for (const i of [0, 1, 2, 3]) wear(p, i, weapon, ...(mod ? [mod] : []));
      const steps = better(p);
      expect(brief(p, steps)).toEqual(['1: launcher+mag', '2: launcher', '3: launcher+scope']);
      expect(brief(p, button(p))).toEqual([]);
      applyEquipPlan(p.workshop, p.roster.soldiers, steps);
      expect(stockOf(p.workshop, weapon as ForgeWeaponId, mod as WeaponModId | undefined)).toBe(3);
    }
  );

  it('інших пар немає: рівне й невиміряне — не краще, хоч воно й за таблицею ролей', () => {
    const all = Object.fromEntries(ALL_FORGE_WEAPONS.map((w) => [w, 5]));
    for (const role of [...SOLDIER_ROLES, null])
      for (const held of ALL_FORGE_WEAPONS) {
        const p = crew([role], all);
        wear(p, 0, held);
        const yes = role === 'assault' && (held === 'shotgun' || held === 'jet');
        expect({ role, held, plan: plan(p) }).toEqual({ role, held, plan: yes ? ['1: launcher'] : [] });
      }
  });

  it('спершу порожні слоти всіх, далі «Грім», що лишився, — штурмовикам за чергою, хоч би що в руках', () => {
    const p = crew(['assault', 'assault', 'medic'], { launcher: 1, jet: 2 });
    wear(p, 1, 'shotgun');
    expect(plan(p)).toEqual(['1: jet', '3: launcher']);
    p.workshop.store.launcher = 2;
    expect(plan(p)).toEqual(['1: jet, launcher', '3: launcher']);
    p.workshop.store.launcher = 3;
    expect(plan(p)).toEqual(['1: jet, launcher', '2: launcher', '3: launcher']);
    p.workshop.store.jet = 0;
    expect(plan(p)).toEqual(['1: launcher', '2: launcher', '3: launcher']); // замість «Гарту»
  });

  it('звільнену зброю бере наступний із «Гартом», якщо вона йому за таблицею; у його частку вона не входить', () => {
    const p = crew(['assault', 'assault', 'sniper'], { launcher: 1, 'long-barrel': 1 });
    wear(p, 0, 'jet');
    expect(plan(p)).toEqual(['1: launcher, long-barrel', '2: jet']);
    p.workshop.store['long-barrel'] = 2;
    expect(plan(p)).toEqual(['1: launcher, long-barrel', '2: jet, long-barrel']);
    expect(share(p, 0)).toEqual(['1: launcher, long-barrel']);
    expect(share(p, 1)).toEqual([]); // і модуль на звільнену зброю — теж не його
    const q = crew(['assault', 'assault'], { launcher: 1 });
    wear(q, 0, 'shotgun');
    expect(plan(q)).toEqual(['1: launcher']); // «Шквал» після протоколу «Гейзера» — не за таблицею
  });

  it('одна копія на складі — в частці одного: повернуту на склад тим самим планом бере наступний, звільнену — поза часткою', () => {
    const p = crew(['assault', 'assault', 'assault', 'assault'], { launcher: 2, jet: 1 });
    wear(p, 1, 'jet');
    expect(plan(p)).toEqual(['1: jet, launcher', '2: launcher', '3: jet', '4: jet']);
    expect([0, 1, 2, 3].flatMap((i) => share(p, i))).toEqual(['1: launcher', '2: launcher', '3: jet']);
  });

  it('частка — остання копія, яку боєць бере зі складу: звільнену кращу дістане лише тап загону', () => {
    const p = crew(['assault', 'assault'], { launcher: 1, jet: 1 });
    wear(p, 0, 'jet', 'long-barrel');
    expect(plan(p)).toEqual(['1: launcher', '2: jet, jet+long-barrel']);
    expect(share(p, 1)).toEqual(['2: jet']);
    expect(equipCount(better(p))).toBe(2);
  });

  it('та сама зброя з модулем замість голої: за таблицею, далі «Ствол», «Приціл», «Магазин»; гола — на склад', () => {
    const p = crew(['sniper', 'sniper', 'sniper', 'sniper'], { sniper: 1 });
    p.workshop.modded = { sniper: { 'long-barrel': 1, scope: 1 } };
    for (const i of [0, 1, 2]) wear(p, i, 'sniper');
    wear(p, 3, 'sniper', 'long-barrel'); // модуля на інший не міняє
    const steps = better(p);
    expect(brief(p, steps)).toEqual(['1: sniper+scope', '2: sniper+long-barrel']);
    applyEquipPlan(p.workshop, p.roster.soldiers, steps);
    expect(p.workshop.store.sniper).toBe(3);
    const q = crew(['medic', 'medic', 'medic']);
    q.workshop.modded = { mg: { mag: 1, scope: 1, 'long-barrel': 1 } };
    for (const i of [0, 1, 2]) wear(q, i, 'mg');
    expect(plan(q)).toEqual(['1: mg+mag', '2: mg+long-barrel', '3: mg+scope']);
  });

  it('окремий модуль — раніше за копію з модулем', () => {
    const p = crew(['sniper', 'sniper'], { 'long-barrel': 1 });
    p.workshop.modded = { sniper: { scope: 2 } };
    wear(p, 0, 'sniper');
    wear(p, 1, 'sniper');
    expect(plan(p)).toEqual(['1: long-barrel', '2: sniper+scope']);
  });

  it('не міняє модуля, важкої броні, виробу (і непридатної «Вибухової суміші»), стимулятора чи щита', () => {
    const p = crew([null, null], { mag: 1, 'light-armor': 1, cloak: 1, elixir: 1 });
    wear(p, 0, 'launcher', 'scope', 'armor', 'venom', 'stim');
    wear(p, 1, 'launcher', 'mag', 'armor', 'fuse', 'shield');
    expect(plan(p)).toEqual([]);
    const q = crew(['sniper'], { cloak: 1 });
    wear(q, 0, 'fuse');
    expect(plan(q)).toEqual([]);
  });

  it('решта груп — як без замін: «Вибухова суміш» дістається й штурмовикові, що щойно взяв «Грім»', () => {
    const p = crew(['assault'], { launcher: 1, fuse: 1, 'light-armor': 1, optics: 1 });
    wear(p, 0, 'jet');
    expect(plan(p)).toEqual(['1: launcher, light-armor, optics, fuse']);
  });

  it('число — підсумок тапу: зброя бійця одна, хоч план міняв її двічі; окремий модуль і кожна інша річ — ще по одній', () => {
    const p = crew(['assault', 'sniper'], { jet: 1, launcher: 1, mag: 1, optics: 2 });
    p.workshop.modded = { sniper: { scope: 1 } };
    const steps = better(p);
    expect(brief(p, steps)).toEqual(['1: jet, launcher, mag, optics', '2: sniper+scope, optics']);
    expect(equipCount(steps)).toBe(5);
    expect(equipCount(equipShare(steps, p.roster.soldiers[0].id))).toBe(3);
    expect(equipCount([])).toBe(0);
  });

  it('«Повернути» — план, який вертає applyEquipPlan: колишня зброя тією самою копією, з модулем', () => {
    const p = crew(['assault', 'assault', 'sniper'], { jet: 1, launcher: 2, mag: 1, 'light-armor': 3, optics: 1 });
    p.workshop.modded = { sniper: { scope: 1 } };
    wear(p, 1, 'shotgun', 'scope');
    wear(p, 2, 'sniper');
    const before = kit(p);
    const undo = applyEquipPlan(p.workshop, p.roster.soldiers, better(p));
    expect(kit(p)).not.toEqual(before);
    applyEquipPlan(p.workshop, p.roster.soldiers, undo);
    expect(kit(p)).toEqual(before);
    expect(equipmentOf(p.workshop, p.roster.soldiers[1].id)).toMatchObject({ weapon: 'shotgun', mod: 'scope' });
  });

  describe('на випадкових станах', () => {
    const SEEDS = Array.from({ length: 600 }, (_, i) => i + 1);
    // Кожен другий стан — «тісний»: майже всі — штурмовики, у частини вже «Гейзер» чи «Шквал», а на складі зброї обмаль, тож
    // заміни звільняють речі одна одній.
    const partyOf = (seed: number): Party => {
      const rng = mulberry32(seed);
      const p = randomParty(rng);
      if (seed % 2 === 0) return p;
      p.roster.soldiers.forEach((s, i) => {
        if (rng() < 0.8) p.roster.careers[s.id].role = 'assault';
        if (p.workshop.equipped[s.id]?.weapon === undefined && rng() < 0.5) wear(p, i, rng() < 0.7 ? 'jet' : 'shotgun');
      });
      for (const id of [...ALL_FORGE_WEAPONS, ...WEAPON_MOD_IDS]) p.workshop.store[id] = Math.floor(rng() * 2);
      p.workshop.store.launcher += 1;
      if (rng() < 0.7) delete p.workshop.modded;
      return p;
    };
    const scene = (seed: number): { p: Party; ready: Unit[]; options: EquipPlanOptions; steps: EquipStep[] } => {
      const p = partyOf(seed);
      const ready = readySoldiers(p.roster);
      const options = { rule: EQUIP_BUTTON_RULE, squad: squadSize(p.research), better: true };
      return { p, ready, options, steps: equipPlan(p, ready, options) };
    };
    // Скільки в партії кожної речі: склад і видане разом; зброя — окремо за модулем на ній.
    const total = ({ workshop: { store, modded, equipped } }: Party): Record<string, number> => {
      const n: Record<string, number> = { ...store };
      const add = (key: string, k = 1): void => void (n[key] = (n[key] ?? 0) + k);
      for (const [id, mods] of Object.entries(modded ?? {})) for (const [mod, k] of Object.entries(mods)) add(id + '+' + mod, k);
      for (const { weapon, mod, loot, ...slots } of Object.values(equipped)) {
        if (weapon !== undefined) add(weapon + (mod ? '+' + mod : ''));
        if (loot !== undefined) add(loot);
        for (const [slot, on] of Object.entries(slots)) if (on) add(equipKeyItem(slot as ItemSlot));
      }
      return Object.fromEntries(Object.entries(n).filter(([, k]) => k !== 0));
    };

    it('план партії не міняє; повторний після видачі — порожній; «Повернути» вертає стан до тапу', () => {
      let swaps = 0;
      for (const seed of SEEDS) {
        const { p, ready, options, steps } = scene(seed);
        const [text, before] = [gear(p), kit(p)];
        expect(equipPlan(p, ready, options)).toEqual(steps);
        expect(gear(p)).toBe(text);
        const undo = applyEquipPlan(p.workshop, ready, steps);
        expect({ seed, again: equipPlan(p, ready, options) }).toEqual({ seed, again: [] });
        expect(equipCount(steps)).toBeLessThanOrEqual(steps.length);
        applyEquipPlan(p.workshop, ready, undo);
        expect({ seed, kit: kit(p) }).toEqual({ seed, kit: before });
        swaps += steps.length - equipCount(steps);
      }
      expect(swaps).toBeGreaterThan(20); // стани зачіпають і проміжні кроки
    });

    it('речі не зникають і не беруться в інших; видане змінюється лише парами ADR-0374 п. 7', () => {
      const seen = new Set<string>();
      for (const seed of SEEDS) {
        const { p, ready, steps } = scene(seed);
        const was = structuredClone(p.workshop.equipped);
        const bag = total(p);
        applyEquipPlan(p.workshop, ready, steps);
        for (const x of steps) {
          if (!isWeaponMod(x.id)) continue;
          const { weapon } = p.workshop.equipped[x.soldierId]; // окремий модуль став на цю зброю
          bag[weapon!] -= 1;
          bag[x.id] -= 1;
          bag[weapon + '+' + x.id] = (bag[weapon + '+' + x.id] ?? 0) + 1;
        }
        expect({ seed, bag: total(p) }).toEqual({ seed, bag: Object.fromEntries(Object.entries(bag).filter(([, k]) => k !== 0)) });
        for (const s of p.roster.soldiers) {
          const old: Partial<SoldierEquipment> = was[s.id] ?? {};
          const now: Partial<SoldierEquipment> = p.workshop.equipped[s.id] ?? {};
          const { weapon, mod, ...rest } = old;
          expect(now).toMatchObject(Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== false)));
          if (weapon === undefined || (now.weapon === weapon && now.mod === mod)) continue;
          const role = p.roster.careers[s.id].role;
          if (now.weapon === weapon) expect(mod).toBeUndefined();
          else expect([role, now.weapon, weapon === 'shotgun' || weapon === 'jet']).toEqual(['assault', 'launcher', true]);
          seen.add(now.weapon === weapon ? 'модуль' : weapon + ' → ' + now.weapon);
        }
      }
      expect([...seen].sort()).toEqual(['jet → launcher', 'shotgun → launcher', 'модуль']);
    });

    it('після видачі кращого за п. 7 на складі немає', () => {
      for (const seed of SEEDS) {
        const { p, ready, steps } = scene(seed);
        applyEquipPlan(p.workshop, ready, steps);
        const modded = (w: ForgeWeaponId): boolean => WEAPON_MOD_IDS.some((m) => stockOf(p.workshop, w, m) > 0);
        for (const s of ready) {
          const { weapon, mod } = p.workshop.equipped[s.id] ?? {};
          const open =
            (p.roster.careers[s.id].role === 'assault' &&
              (weapon === undefined || weapon === 'shotgun' || weapon === 'jet') &&
              (p.workshop.store.launcher > 0 || modded('launcher'))) ||
            (weapon !== undefined && mod === undefined && modded(weapon));
          expect({ seed, id: s.id, open }).toEqual({ seed, id: s.id, open: false });
        }
      }
    });

    it('частка виконується сама, без замін в інших; частки всіх разом беруть зі складу лише те, що там є', () => {
      let freed = 0;
      for (const seed of SEEDS) {
        const { p, ready, options, steps } = scene(seed);
        const start = structuredClone(p.workshop.store);
        for (const s of ready) {
          const q = partyOf(seed);
          const soldier = q.roster.soldiers.find((u) => u.id === s.id)!;
          const mine = equipShare(steps, s.id);
          const others = JSON.stringify(q.roster.soldiers.filter((u) => u !== soldier).map((u) => [u, q.workshop.equipped[u.id]]));
          applyEquipPlan(q.workshop, [soldier], mine);
          expect(JSON.stringify(q.roster.soldiers.filter((u) => u !== soldier).map((u) => [u, q.workshop.equipped[u.id]]))).toBe(others);
          expect({ seed, id: s.id, left: equipShare(equipPlan(q, ready, options), s.id) }).toEqual({ seed, id: s.id, left: [] });
          freed += steps.filter((x) => x.soldierId === s.id && x.freed).length;
        }
        // з останнього до першого: порядок часток не має значення, доки жодна не чекає іншої
        for (const s of [...ready].reverse()) applyEquipPlan(p.workshop, [s], equipShare(steps, s.id));
        for (const id of Object.keys(start) as ItemId[]) expect(p.workshop.store[id]).toBeGreaterThanOrEqual(0);
      }
      expect(freed).toBeGreaterThan(20);
    });
  });
});
