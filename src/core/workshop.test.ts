// src/core/workshop.test.ts
// П11.3 (Фаза 11): тести ядра «Цех і склад» (ADR-0058).
// ADR-0003: детермінізм — жодного RNG у цеху; тести з фіксованим станом.
// Інваріант ізоляції: workshopTick не витягує geo.rng — траєкторія
// геосцени з цехом і без нього байт-у-байт однакова (критерій П11.3).
// Числа балансу — кандидати П11.8: тести фіксують механіку, не твердження
// про баланс. Інтеграція стану у Party/сейв — у save.test.ts.

import { describe, expect, it } from 'vitest';
import { advanceTime, createGeoGame, geoTick, type GeoState } from './geo';
import type { StatefulRng } from './combat';
import { createResearch, type ResearchState } from './research';
import {
  createWorkshop,
  emptyStore,
  equipKeyItem,
  equipWeapon,
  fitWeaponMod,
  itemName,
  orderItem,
  removeWeaponMod,
  swapArmor,
  swapWeaponMod,
  WORKSHOP_CATALOG,
  workshopTick,
} from './workshop';
import { WEAPONS } from './weapons';
import {
  HEAVY_ARMOR,
  HEAVY_ARMOR_AP_PENALTY,
  OPTICS_ACCURACY_BONUS,
  deployConsumables,
  equipItem,
  installGunModule,
  removeGunModule,
  removeLostEquipment,
  settleConsumables,
  unequipItem,
  type ItemId,
  type WorkshopState,
} from './workshop';
import type { EconomyState } from './economy';
import { makeSoldier } from './mission';
import { createRoster, missionSquad, type Roster } from './squad';
import { createIntercept, MAX_FIGHTERS } from './intercept';
import type { Unit } from './combat';

// Геосцена без НЛО, щоб тести не залежали від спавну (прецедент research.test.ts).
function geoNoProbe(seed = 7): GeoState {
  return createGeoGame({ seed, spawnChance: 0, maxProbes: 0 });
}

// Економіка з великим балансом — тести замовлень не про банкрутство.
function richEcon(money = 5000): EconomyState {
  return { money, lastAllowanceDay: 0, log: [] };
}

// Наука із завершеним проєктом «гель» (гейт виробництва — П11.3).
function researchWith(...completed: ResearchState['completed']): ResearchState {
  return { ...createResearch(), completed };
}

describe('createWorkshop', () => {
  it('порожній цех: без черги, усі лічильники складу нульові', () => {
    const workshop = createWorkshop();
    expect(workshop.queue).toEqual([]);
    expect(workshop.store).toEqual(emptyStore());
    expect(workshop.log).toEqual([]);
  });
});

describe('замовлення (ADR-0058: оплата при замовленні, гейт дослідження)', () => {
  it('замовлення списує ціну, ставить в кінець черги, подія в журналі', () => {
    const econ = richEcon();
    const workshop = createWorkshop();
    const order = orderItem(econ, workshop, researchWith('medkit'), 'medkit');
    expect(econ.money).toBe(5000 - WORKSHOP_CATALOG['medkit'].cost);
    expect(order).toEqual({ id: 'medkit', ticksLeft: WORKSHOP_CATALOG['medkit'].ticks });
    expect(workshop.queue).toEqual([order]);
    expect(workshop.log).toEqual([{ type: 'order', id: 'medkit', ticks: WORKSHOP_CATALOG['medkit'].ticks }]);
  });

  it('не досліджений предмет — throw, гроші й черга не змінюються', () => {
    const econ = richEcon();
    const workshop = createWorkshop();
    expect(() => orderItem(econ, workshop, createResearch(), 'medkit')).toThrow('Предмет ще не досліджено: Регенеративний гель');
    expect(econ.money).toBe(5000);
    expect(workshop.queue).toEqual([]);
    expect(workshop.log).toEqual([]);
  });

  it('невідомий предмет — throw українською', () => {
    const econ = richEcon();
    const workshop = createWorkshop();
    expect(() => orderItem(econ, workshop, researchWith(), 'фотонна гармата' as never)).toThrow('Невідомий предмет');
  });

  it('недостатньо грошей — throw черги не змінюється (spend, у мінус неможливо)', () => {
    const econ = richEcon(10);
    const workshop = createWorkshop();
    expect(() => orderItem(econ, workshop, researchWith('medkit'), 'medkit')).toThrow('Недостатньо кредитів');
    expect(workshop.queue).toEqual([]);
  });

  it('множник пресету діє на ціну, тики — без множників (ADR-0033/0058)', () => {
    const econ = richEcon();
    const workshop = createWorkshop();
    orderItem(econ, workshop, researchWith('medkit'), 'medkit', 'складний');
    expect(econ.money).toBe(5000 - Math.round(WORKSHOP_CATALOG['medkit'].cost * 0.9));
    expect(workshop.queue[0].ticksLeft).toBe(WORKSHOP_CATALOG['medkit'].ticks);
  });

  it('Т.29: на «легкому» броня в цеху — 30 кредитів (половина «норми»)', () => {
    const econ = richEcon();
    orderItem(econ, createWorkshop(), researchWith('armor'), 'armor', 'легкий');
    expect(econ.money).toBe(5000 - 30);
  });

  it('друге замовлення стає в кінець черги (одне активне — ADR-0058)', () => {
    const econ = richEcon();
    const workshop = createWorkshop();
    const research = researchWith('medkit', 'armor');
    orderItem(econ, workshop, research, 'medkit');
    orderItem(econ, workshop, research, 'armor');
    expect(workshop.queue.map((o) => o.id)).toEqual(['medkit', 'armor']);
  });
});

describe('тик виробництва (1 виклик = 1 тік геосцени)', () => {
  it('без замовлень — no-op', () => {
    const workshop = createWorkshop();
    workshopTick(workshop);
    expect(workshop.queue).toEqual([]);
    expect(workshop.store).toEqual(emptyStore());
    expect(workshop.log).toEqual([]);
  });

  it('тик зменшує лічильник активного замовлення', () => {
    const econ = richEcon();
    const workshop = createWorkshop();
    orderItem(econ, workshop, researchWith('medkit'), 'medkit');
    workshopTick(workshop);
    expect(workshop.queue[0].ticksLeft).toBe(WORKSHOP_CATALOG['medkit'].ticks - 1);
    expect(workshop.store['medkit']).toBe(0);
  });

  it('виготовлення: предмет на склад, подія в журналі, черга порожніє', () => {
    const econ = richEcon();
    const workshop = createWorkshop();
    orderItem(econ, workshop, researchWith('medkit'), 'medkit');
    for (let i = 0; i < WORKSHOP_CATALOG['medkit'].ticks; i++) workshopTick(workshop);
    expect(workshop.queue).toEqual([]);
    expect(workshop.store['medkit']).toBe(1);
    expect(workshop.log.at(-1)).toEqual({ type: 'produced', id: 'medkit' });
  });

  it('чергу веде лише активне замовлення; наступне стартує з наступного тіку', () => {
    const econ = richEcon();
    const workshop = createWorkshop();
    const research = researchWith('medkit', 'armor');
    orderItem(econ, workshop, research, 'medkit'); // 12 тиків
    orderItem(econ, workshop, research, 'armor'); // 24 тики
    const total = WORKSHOP_CATALOG['medkit'].ticks + WORKSHOP_CATALOG['armor'].ticks;
    for (let i = 0; i < total; i++) workshopTick(workshop);
    expect(workshop.store).toEqual({ ...emptyStore(), medkit: 1, armor: 1 });
    // на тік раніше броня ще не готова: активне замовлення стартує після здачі попереднього
    const workshop2 = createWorkshop();
    orderItem(richEcon(), workshop2, research, 'medkit');
    orderItem(richEcon(), workshop2, research, 'armor');
    for (let i = 0; i < total - 1; i++) workshopTick(workshop2);
    expect(workshop2.store['medkit']).toBe(1);
    expect(workshop2.store['armor']).toBe(0);
    expect(workshop2.queue[0].ticksLeft).toBe(1);
  });

  it('склад накопичує кілька предметів того самого типу', () => {
    const econ = richEcon();
    const workshop = createWorkshop();
    const research = researchWith('medkit');
    orderItem(econ, workshop, research, 'medkit');
    orderItem(econ, workshop, research, 'medkit');
    for (let i = 0; i < WORKSHOP_CATALOG['medkit'].ticks * 2; i++) workshopTick(workshop);
    expect(workshop.store['medkit']).toBe(2);
  });
});

describe('ізоляція від геосцени (критерій П11.3: geo.rng не витягується)', () => {
  it('траєкторія геосцени з цехом і без нього — байт-у-байт однакова', () => {
    const withWorkshop = geoNoProbe(42);
    const withoutWorkshop = geoNoProbe(42);
    const econ = richEcon();
    const workshop = createWorkshop();
    orderItem(econ, workshop, researchWith('medkit'), 'medkit');
    for (let i = 0; i < 120; i++) {
      geoTick(withWorkshop);
      geoTick(withoutWorkshop);
      workshopTick(workshop);
    }
    expect(JSON.stringify(withWorkshop.log)).toBe(JSON.stringify(withoutWorkshop.log));
    expect(withWorkshop.minute).toBe(withoutWorkshop.minute);
    expect((withWorkshop.rng as StatefulRng).state).toBe((withoutWorkshop.rng as StatefulRng).state);
    // 120 тиків: замовлення здано (12 тиків), склад наповнений
    expect(workshop.store['medkit']).toBe(1);
    expect(workshop.queue).toEqual([]);
  });

  it('партія без замовлень: тік цеху — no-op поряд із геосценою', () => {
    const geo = geoNoProbe(42);
    const workshop = createWorkshop();
    advanceTime(geo, 48);
    workshopTick(workshop);
    expect(workshop).toEqual(createWorkshop());
  });
});

// Склад, поповнений напряму (тести екіпірування не про виробництво).
function stockedWorkshop(): WorkshopState {
  const workshop = createWorkshop();
  workshop.store['armor'] = 1;
  workshop.store['optics'] = 1;
  workshop.store['medkit'] = 2;
  workshop.store['grenade'] = 1;
  return workshop;
}

describe('екіпірування ростеру (ADR-0058: броня/оптика постійні, гель/граната витратні)', () => {
  it('важка броня (п29.9): з складу на солдата, броня і −AP, HP без змін', () => {
    const workshop = stockedWorkshop();
    const soldier = makeSoldier('s1', 'Іван');
    equipItem(workshop, soldier, 'armor');
    expect(workshop.store['armor']).toBe(0);
    expect(soldier.maxHp).toBe(10);
    expect(soldier.armor).toBe(HEAVY_ARMOR);
    expect(soldier.maxAp).toBe(10 - HEAVY_ARMOR_AP_PENALTY);
    expect(soldier.hp).toBe(soldier.maxHp);
    expect(workshop.equipped['s1']).toEqual({ armor: true, optics: false, medkit: false, grenade: false });
    expect(workshop.log.at(-1)).toEqual({ type: 'equip', soldierId: 's1', id: 'armor' });
  });

  it('оптика: +0.05 точності з капом 0.95 (ADR-0004)', () => {
    const workshop = stockedWorkshop();
    const soldier = makeSoldier('s1', 'Іван');
    equipItem(workshop, soldier, 'optics');
    expect(soldier.firingAccuracy).toBeCloseTo(0.6 + OPTICS_ACCURACY_BONUS, 10);
    expect(workshop.store['optics']).toBe(0);
    // кап: снайпер на межі 0.95 вище не піднімається
    const sniperShop = stockedWorkshop();
    const sniper = makeSoldier('s2', 'Олена');
    sniper.firingAccuracy = 0.95;
    equipItem(sniperShop, sniper, 'optics');
    expect(sniper.firingAccuracy).toBe(0.95);
  });

  it('гель і граната: по одній на місію — друга не надягається', () => {
    const workshop = stockedWorkshop();
    const soldier = makeSoldier('s1', 'Іван');
    equipItem(workshop, soldier, 'medkit');
    equipItem(workshop, soldier, 'grenade');
    expect(workshop.equipped['s1']).toEqual({ armor: false, optics: false, medkit: true, grenade: true });
    expect(() => equipItem(workshop, soldier, 'medkit')).toThrow('Предмет уже при оперативникові: Регенеративний гель');
    expect(workshop.store['medkit']).toBe(1); // невдала спроба нічого не списала
  });

  it('порожній склад — throw, стан солдата не змінюється', () => {
    const workshop = createWorkshop();
    const soldier = makeSoldier('s1', 'Іван');
    expect(() => equipItem(workshop, soldier, 'medkit')).toThrow('Предмета немає на складі: Регенеративний гель');
    expect(soldier.maxHp).toBe(10);
    expect(workshop.equipped).toEqual({});
  });

  it('гарматний модуль на солдатові не носиться — throw українською', () => {
    const workshop = stockedWorkshop();
    const soldier = makeSoldier('s1', 'Іван');
    expect(() => equipItem(workshop, soldier, 'gun-module')).toThrow('озброєння перехоплювача');
    expect(() => unequipItem(workshop, soldier, 'gun-module')).toThrow('озброєння перехоплювача');
  });

  it('зняття броні: предмет на склад, hp клемується новим maxHp', () => {
    const workshop = stockedWorkshop();
    const soldier = makeSoldier('s1', 'Іван');
    equipItem(workshop, soldier, 'armor');
    soldier.hp = 5; // поранений у броні
    unequipItem(workshop, soldier, 'armor');
    expect(soldier.maxHp).toBe(10);
    expect(soldier.hp).toBe(5);
    expect(workshop.store['armor']).toBe(1);
    expect(workshop.equipped).toEqual({}); // порожній запис не тримали
    expect(workshop.log.at(-1)).toEqual({ type: 'unequip', soldierId: 's1', id: 'armor' });
  });

  it('зняття оптики: точність повертається', () => {
    const workshop = stockedWorkshop();
    const soldier = makeSoldier('s1', 'Іван');
    equipItem(workshop, soldier, 'optics');
    unequipItem(workshop, soldier, 'optics');
    expect(soldier.firingAccuracy).toBeCloseTo(0.6, 10);
    expect(workshop.store['optics']).toBe(1);
  });

  it('зняття одного предмету з кількох: запис екіпірування лишається', () => {
    const workshop = stockedWorkshop();
    const soldier = makeSoldier('s1', 'Іван');
    equipItem(workshop, soldier, 'armor');
    equipItem(workshop, soldier, 'medkit');
    unequipItem(workshop, soldier, 'armor');
    expect(workshop.equipped['s1']).toEqual({ armor: false, optics: false, medkit: true, grenade: false });
    expect(workshop.store['armor']).toBe(1);
    expect(workshop.store['medkit']).toBe(1); // аптечина залишилась при солдатові
  });

  it('зняття того, чого немає на солдатові — throw', () => {
    const workshop = stockedWorkshop();
    const soldier = makeSoldier('s1', 'Іван');
    expect(() => unequipItem(workshop, soldier, 'medkit')).toThrow('Предмета немає на оперативникові: Регенеративний гель');
  });
});

describe('передача ефектів у місію (критерій П11.3)', () => {
  it('загін місії — ті самі юніти ростеру: броня і оптика з ними (ADR-0058)', () => {
    const workshop = stockedWorkshop();
    const roster: Roster = createRoster(3);
    equipItem(workshop, roster.soldiers[0], 'armor');
    equipItem(workshop, roster.soldiers[0], 'optics');
    const squad = missionSquad(roster);
    expect(squad[0].maxHp).toBe(roster.soldiers[0].maxHp);
    expect(squad[0].armor).toBe(HEAVY_ARMOR); // п29.9: важка броня
    expect(squad[0].maxAp).toBe(10 - HEAVY_ARMOR_AP_PENALTY);
    expect(squad[0].firingAccuracy).toBeCloseTo(0.6 + OPTICS_ACCURACY_BONUS, 10);
    // решта загону без предметів — бій без предметів байт-у-байт незмінний
    expect(squad[1].maxHp).toBe(10);
    expect(squad[1].firingAccuracy).toBe(0.6);
  });
});

describe('спорядження загиблого (Т.28, ADR-0091: броня й око — на склад, витратники зникають)', () => {
  it('броня й око повертаються на склад, гель і граната зникають; запис вилучається, дві події', () => {
    const workshop = stockedWorkshop();
    const roster = createRoster(3);
    for (const id of ['armor', 'optics', 'medkit', 'grenade'] as const) equipItem(workshop, roster.soldiers[0], id);
    const s = { ...workshop.store };
    const logBefore = workshop.log.length;
    removeLostEquipment(workshop, [roster.soldiers[0]]);
    expect(workshop.equipped).toEqual({});
    expect(workshop.store).toEqual({ ...s, armor: s.armor + 1, optics: s.optics + 1 });
    expect(workshop.log.slice(logBefore)).toEqual([
      { type: 'equipment_returned', soldierId: 's1', items: ['armor', 'optics'] },
      { type: 'equipment_lost', soldierId: 's1', items: ['medkit', 'grenade'] },
    ]);
  });

  it('лише броня — одна подія повернення; лише гель — одна подія втрати, склад без змін', () => {
    const workshop = stockedWorkshop();
    const roster = createRoster(3);
    equipItem(workshop, roster.soldiers[0], 'armor');
    equipItem(workshop, roster.soldiers[1], 'medkit');
    const s = { ...workshop.store };
    const logBefore = workshop.log.length;
    removeLostEquipment(workshop, [roster.soldiers[0], roster.soldiers[1]]);
    expect(workshop.store).toEqual({ ...s, armor: s.armor + 1 });
    expect(workshop.log.slice(logBefore)).toEqual([
      { type: 'equipment_returned', soldierId: 's1', items: ['armor'] },
      { type: 'equipment_lost', soldierId: 's2', items: ['medkit'] },
    ]);
  });

  it('уцілілий зі спорядженням лишається при своєму', () => {
    const workshop = stockedWorkshop();
    const roster = createRoster(3);
    equipItem(workshop, roster.soldiers[0], 'optics');
    equipItem(workshop, roster.soldiers[1], 'armor');
    removeLostEquipment(workshop, [roster.soldiers[0]]);
    expect(Object.keys(workshop.equipped)).toEqual([roster.soldiers[1].id]);
  });

  it('загиблий без предметів — no-op без події', () => {
    const workshop = stockedWorkshop();
    const roster = createRoster(3);
    const logBefore = workshop.log.length;
    removeLostEquipment(workshop, [roster.soldiers[1]]);
    expect(workshop.log.length).toBe(logBefore);
    expect(workshop.equipped).toEqual({});
  });
});

describe('гарматний модуль винищувача (ADR-0058: один модуль, екіпірування на геосцені)', () => {
  it('встановлення: з складу на винищувач, подія в журналі', () => {
    const workshop = stockedWorkshop();
    workshop.store['gun-module'] = 1;
    const ic = createIntercept(11);
    installGunModule(workshop, ic);
    expect(ic.fighters[0].gunModule).toBe(true);
    expect(workshop.store['gun-module']).toBe(0);
    expect(workshop.log.at(-1)).toEqual({ type: 'gun_module_installed' });
  });

  it('порожній склад — throw, винищувач без змін', () => {
    const workshop = createWorkshop();
    const ic = createIntercept(11);
    expect(() => installGunModule(workshop, ic)).toThrow('Предмета немає на складі: Гарматний модуль перехоплювача');
    expect(ic.fighters[0].gunModule).toBeUndefined();
  });

  it('подвійне встановлення — throw', () => {
    const workshop = stockedWorkshop();
    workshop.store['gun-module'] = 1;
    const ic = createIntercept(11);
    installGunModule(workshop, ic);
    workshop.store['gun-module'] = 1;
    expect(() => installGunModule(workshop, ic)).toThrow('уже встановлено');
  });

  it('винищувач у польоті — обслуговування неможливе', () => {
    const workshop = stockedWorkshop();
    workshop.store['gun-module'] = 1;
    const ic = createIntercept(11);
    ic.fighters[0].status = 'погоня';
    expect(() => installGunModule(workshop, ic)).toThrow('лише у вузлі «Рубіж»');
    expect(() => removeGunModule(workshop, ic)).toThrow('лише у вузлі «Рубіж»');
  });

  it('зняття: модуль назад на склад, прапорець скинуто', () => {
    const workshop = stockedWorkshop();
    workshop.store['gun-module'] = 1;
    const ic = createIntercept(11);
    installGunModule(workshop, ic);
    removeGunModule(workshop, ic);
    expect(ic.fighters[0].gunModule).toBe(false);
    expect(workshop.store['gun-module']).toBe(1);
    expect(workshop.log.at(-1)).toEqual({ type: 'gun_module_removed' });
  });

  it('зняття не встановленого — throw', () => {
    const workshop = createWorkshop();
    const ic = createIntercept(11);
    expect(() => removeGunModule(workshop, ic)).toThrow('не встановлено');
  });
});

// --- П11.4 (ADR-0058): витратники загону на місію і назад ---

describe('deployConsumables / settleConsumables (П11.4)', () => {
  it('деплой: копія екіпірування в стан бою — лише витратники, лише озброєні', () => {
    const workshop = stockedWorkshop();
    const roster = createRoster(3);
    equipItem(workshop, roster.soldiers[0], 'medkit');
    equipItem(workshop, roster.soldiers[1], 'grenade');
    equipItem(workshop, roster.soldiers[1], 'optics'); // постійний — у витратники не йде
    const items = deployConsumables(workshop, missionSquad(roster));
    expect(items).toEqual({
      [roster.soldiers[0].id]: { medkit: true, grenade: false },
      [roster.soldiers[1].id]: { medkit: false, grenade: true },
    });
  });

  it('деплой без екіпірованих — порожній список (бій без предметів)', () => {
    const workshop = createWorkshop();
    expect(deployConsumables(workshop, missionSquad(createRoster(2)))).toEqual({});
  });

  it('розрахунок: використаний гель зникає, невикористана граната лишається', () => {
    const workshop = stockedWorkshop();
    const roster = createRoster(2);
    equipItem(workshop, roster.soldiers[0], 'medkit');
    equipItem(workshop, roster.soldiers[0], 'grenade');
    const s = roster.soldiers[0];
    const items = deployConsumables(workshop, [s]);
    items[s.id].medkit = false; // гель витрачений в бою
    settleConsumables(workshop, [s], items);
    expect(workshop.equipped[s.id]).toEqual({ armor: false, optics: false, medkit: false, grenade: true });
    expect(workshop.store['medkit']).toBe(1); // 2 − 1 екіпірована; використана на склад не повертається
  });

  it('розрахунок: всі витратники використані — порожній запис екіпірування вилучено', () => {
    const workshop = stockedWorkshop();
    const roster = createRoster(1);
    equipItem(workshop, roster.soldiers[0], 'medkit');
    const s = roster.soldiers[0];
    settleConsumables(workshop, [s], { [s.id]: { medkit: false, grenade: false } });
    expect(workshop.equipped).toEqual({}); // чистий стан у сейві
  });

  it('розрахунок: солдат з гелем не ходив у бій — запис не чіпається', () => {
    const workshop = stockedWorkshop();
    const roster = createRoster(2);
    equipItem(workshop, roster.soldiers[1], 'medkit'); // не в загоні місії
    const s = roster.soldiers[0];
    settleConsumables(workshop, [s], {});
    expect(workshop.equipped[roster.soldiers[1].id]).toEqual({ armor: false, optics: false, medkit: true, grenade: false });
  });

  it('розрахунок без стану бою (бій до П11.4/старий виклик) — витратники втрачаються', () => {
    const workshop = stockedWorkshop();
    const roster = createRoster(1);
    equipItem(workshop, roster.soldiers[0], 'medkit');
    settleConsumables(workshop, [roster.soldiers[0]], undefined);
    expect(workshop.equipped).toEqual({});
  });

  it('наскрізний цикл: деплой → «використання» в бою → розрахунок (критерій 3)', () => {
    const workshop = stockedWorkshop();
    const roster = createRoster(2);
    equipItem(workshop, roster.soldiers[0], 'medkit');
    equipItem(workshop, roster.soldiers[0], 'grenade');
    equipItem(workshop, roster.soldiers[1], 'medkit');
    const squad = missionSquad(roster);
    const items = deployConsumables(workshop, squad);
    // бій: обидва витратники першого солдата використано, другий не чіпав
    items[squad[0].id] = { medkit: false, grenade: false };
    settleConsumables(workshop, [squad[0], squad[1]], items);
    expect(workshop.equipped[squad[0].id]).toBeUndefined();
    expect(workshop.equipped[squad[1].id]).toEqual({ armor: false, optics: false, medkit: true, grenade: false });
  });
});

// Т.12: прогалини, знайдені мутаційним прогоном (звіт Т.10, група 6).
describe('цех: Т.12 — зняття саме того предмета, що знімають', () => {
  it('зняття витратника не чіпає ні броню, ні оптику', () => {
    const workshop = stockedWorkshop();
    const soldier = makeSoldier('s1', 'Іван');
    for (const id of ['armor', 'optics', 'medkit'] as const) equipItem(workshop, soldier, id);
    unequipItem(workshop, soldier, 'medkit');
    expect(soldier.armor).toBe(HEAVY_ARMOR); // п29.9: важка броня
    expect(soldier.maxAp).toBe(10 - HEAVY_ARMOR_AP_PENALTY);
    expect(soldier.firingAccuracy).toBeCloseTo(0.6 + OPTICS_ACCURACY_BONUS, 10);
  });

  it.each(['armor', 'optics'] as const)('запис екіпірування лишається, доки на солдатові %s', (keep) => {
    // зняття гранати вручну
    const workshop = stockedWorkshop();
    const soldier = makeSoldier('s1', 'Іван');
    equipItem(workshop, soldier, keep);
    equipItem(workshop, soldier, 'grenade');
    unequipItem(workshop, soldier, 'grenade');
    expect(workshop.equipped['s1']?.[keep]).toBe(true);
    // гель витрачено на місії; у items немає запису солдата — без падіння
    equipItem(workshop, soldier, 'medkit');
    settleConsumables(workshop, [soldier], {});
    expect(workshop.equipped['s1']).toEqual({ armor: false, optics: false, medkit: false, grenade: false, [keep]: true });
  });

  it('каталог «Кузні» — назви, ціни, тики (ADR-0058); невідомий ключ — як є', () => {
    expect(WORKSHOP_CATALOG).toEqual({
      medkit: { name: 'Регенеративний гель', cost: 40, ticks: 12 },
      grenade: { name: 'Імпульсна граната', cost: 60, ticks: 16 },
      optics: { name: 'Кібернетичне око', cost: 50, ticks: 20 },
      armor: { name: 'Важка броня', cost: 60, ticks: 24 }, // п29.9 (ADR-0243): колишня «Композитна»
      'light-armor': { name: 'Легка броня', cost: 50, ticks: 20, unlockedBy: 'armor' },
      jammer: { name: 'Глушник', cost: 50, ticks: 16 },
      smoke: { name: 'Димова шашка', cost: 30, ticks: 12, trophies: { demon: 1 }, brewed: true },
      skylark: { name: 'Жайвір', cost: 60, ticks: 16, open: true }, // п82.2 (ADR-0366)
      mole: { name: 'Кріт', cost: 60, ticks: 16, open: true }, // п83.2 (ADR-0368)
      robot: { name: 'Борсук', cost: 150, ticks: 24, open: true }, // ADR-0381 п. 15
      'gun-module': { name: 'Гарматний модуль перехоплювача', cost: 80, ticks: 32 },
      'armor-plates': { name: 'Бронеплити', cost: 80, ticks: 32, unlockedBy: 'armor' }, // п59.2 (ADR-0314 п. 4)
      'sensor-mast': { name: 'Сенсорна щогла', cost: 80, ticks: 32, open: true }, // п67.2 (ADR-0329 п. 4)
      afterburner: { name: 'Форсаж', cost: 80, ticks: 32, open: true },
      // п75.3 (ADR-0352 п. 6): вироби зі здобичі
      venom: { name: 'Отрута рою', cost: 90, ticks: 24, trophies: { swarm: 60 }, open: true },
      fuse: { name: 'Вибухова суміш', cost: 90, ticks: 24, trophies: { bomber: 15 }, open: true },
      web: { name: 'Тенета', cost: 120, ticks: 32, trophies: { weaver: 8 }, open: true },
      cloak: { name: 'Плащ тіні', cost: 120, ticks: 32, trophies: { shadow: 6 }, open: true },
      rune: { name: 'Руна оберегу', cost: 120, ticks: 32, trophies: { caster: 3 }, open: true },
      blink: { name: 'Стрибок', cost: 150, ticks: 32, trophies: { blinker: 2 }, open: true },
      'breach-charge': { name: 'Пробивний заряд', cost: 50, ticks: 16, unlockedBy: 'rift-anatomy', trophies: { hound: 1 } },
      // п20.4 (ADR-0165 п. 12, ADR-0168): вироби зброї
      shotgun: { name: 'Дробовик «Шквал»', cost: 60, ticks: 16 },
      sniper: { name: 'Гвинтівка «Голка»', cost: 70, ticks: 20 },
      mg: { name: 'Кулемет «Град»', cost: 80, ticks: 24 },
      // п22.5 (ADR-0187): витратники казана алхіміка
      stim: { name: 'Стимулятор', cost: 30, ticks: 12, trophies: { demon: 1 }, brewed: true },
      shield: { name: 'Щит', cost: 40, ticks: 16, trophies: { hound: 1 }, brewed: true },
      // п22.7 (ADR-0189): рецепт із трофеєм чемпіона
      elixir: { name: 'Еліксир чемпіона', cost: 60, ticks: 16, trophies: { champion: 1 }, brewed: true },
      // п29.8 (ADR-0242): «Грім», «Гейзер» і модулі до зброї
      launcher: { name: 'Гранатомет «Грім»', cost: 90, ticks: 24 },
      jet: { name: 'Паромет «Гейзер»', cost: 70, ticks: 20 },
      scope: { name: 'Приціл', cost: 40, ticks: 16, unlockedBy: 'weapon-mods' },
      mag: { name: 'Магазин', cost: 40, ticks: 16, unlockedBy: 'weapon-mods' },
      'long-barrel': { name: 'Ствол', cost: 40, ticks: 16, unlockedBy: 'weapon-mods' },
    });
    expect(itemName('гаубиця' as ItemId)).toBe('гаубиця');
  });
});

// #918: точкові тести мутантів workshop.ts — заміна модуля й броні одним кроком, ключі предметів,
// межі перехоплювачів, тексти порушень equipWeapon, залишок еліксиру/стимулятора/щита після бою.
describe('swapWeaponMod: заміна модуля одним кроком (Т.319)', () => {
  const armed = (): { w: WorkshopState; s: Unit } => {
    const w = createWorkshop();
    const s = makeSoldier('s1', 'Тест');
    w.store.mg = 1;
    w.store.mag = 1;
    w.store['long-barrel'] = 1;
    w.store.scope = 1;
    equipWeapon(w, s, 'mg');
    return { w, s };
  };

  it('без модуля — ставить; той самий — знімає; інший — старий на склад, новий зі складу', () => {
    const { w, s } = armed();
    swapWeaponMod(w, s, 'mag');
    expect(w.equipped.s1.mod).toBe('mag');
    expect(w.store.mag).toBe(0);
    swapWeaponMod(w, s, 'long-barrel');
    expect(w.equipped.s1.mod).toBe('long-barrel');
    expect(w.store.mag).toBe(1);
    expect(w.store['long-barrel']).toBe(0);
    swapWeaponMod(w, s, 'long-barrel');
    expect(w.equipped.s1.mod).toBeUndefined();
    expect(w.store['long-barrel']).toBe(1);
    expect(s.weapon).toBe(WEAPONS.mg);
  });

  it('порушення — throw без змін: немає зброї «Кузні», не пасує, немає на складі', () => {
    const w = createWorkshop();
    const bare = makeSoldier('s0', 'Без');
    w.store.mag = 1;
    expect(() => swapWeaponMod(w, bare, 'mag')).toThrow('лише на зброю з «Кузні»');
    const { w: w2, s } = armed();
    w2.store.jet = 1;
    expect(() => swapWeaponMod(w2, s, 'scope')).not.toThrow(); // «Кулемету» приціл пасує
    removeWeaponMod(w2, s);
    equipWeapon(w2, s, 'jet');
    expect(() => swapWeaponMod(w2, s, 'scope')).toThrow('не ставиться на «Паромет «Гейзер»»');
    const { w: w3, s: s3 } = armed();
    w3.store.mag = 0;
    expect(() => swapWeaponMod(w3, s3, 'mag')).toThrow('Модуля немає на складі: ' + itemName('mag'));
    expect(w3.equipped.s1.mod).toBeUndefined();
  });

  it('склад порожній для нового модуля — старий лишається на зброї', () => {
    const { w, s } = armed();
    swapWeaponMod(w, s, 'mag');
    w.store['long-barrel'] = 0;
    expect(() => swapWeaponMod(w, s, 'long-barrel')).toThrow('Модуля немає на складі');
    expect(w.equipped.s1.mod).toBe('mag');
    expect(w.store.mag).toBe(0);
  });
});

describe('swapArmor: заміна броні одним кроком (Т.319)', () => {
  const kit = (): { w: WorkshopState; s: Unit } => {
    const w = createWorkshop();
    w.store.armor = 1;
    w.store['light-armor'] = 1;
    return { w, s: makeSoldier('s1', 'Тест') };
  };

  it('з нічого — у легку, у важку; між ними — чинна на склад, обрана зі складу', () => {
    const { w, s } = kit();
    const base = s.armor ?? 0;
    swapArmor(w, s, 'light-armor');
    expect(w.equipped.s1.light).toBe(true);
    expect(w.store['light-armor']).toBe(0);
    swapArmor(w, s, 'armor');
    expect(w.equipped.s1.armor).toBe(true);
    expect(w.equipped.s1.light).toBeFalsy();
    expect(w.store['light-armor']).toBe(1);
    expect(w.store.armor).toBe(0);
    swapArmor(w, s, 'none');
    expect(w.store.armor).toBe(1);
    expect(s.armor ?? 0).toBe(base);
  });

  it('та сама броня й «none» без броні — нічого не змінюють', () => {
    const { w, s } = kit();
    swapArmor(w, s, 'none');
    expect(w.log).toEqual([]);
    swapArmor(w, s, 'armor');
    const n = w.log.length;
    swapArmor(w, s, 'armor');
    expect(w.log.length).toBe(n);
  });

  it('обраної немає на складі — throw, чинна броня лишається', () => {
    const { w, s } = kit();
    swapArmor(w, s, 'light-armor');
    w.store.armor = 0;
    expect(() => swapArmor(w, s, 'armor')).toThrow('Предмета немає на складі: ' + itemName('armor'));
    expect(w.equipped.s1.light).toBe(true);
  });
});

describe('equipKeyItem: ключ запису → предмет', () => {
  it('«charge» і «light» мають інші назви предмета, решта — як є', () => {
    expect(equipKeyItem('charge')).toBe('breach-charge');
    expect(equipKeyItem('light')).toBe('light-armor');
    expect(equipKeyItem('armor')).toBe('armor');
    expect(equipKeyItem('medkit')).toBe('medkit');
  });
});

describe('equipWeapon: тексти порушень', () => {
  it('невідома зброя, модуль не на ту зброю, «Гарт» з модулем, та сама зброя, немає на складі', () => {
    const w = createWorkshop();
    const s = makeSoldier('s1', 'Тест');
    expect(() => equipWeapon(w, s, 'бластер' as never)).toThrow('Невідома зброя: бластер');
    expect(() => equipWeapon(w, s, 'rifle', 'mag')).toThrow('Модуль не ставиться на цю зброю: rifle');
    expect(() => equipWeapon(w, s, 'shotgun', 'mag')).toThrow('Модуль не ставиться на цю зброю: shotgun');
    expect(() => equipWeapon(w, s, 'rifle')).toThrow('Ця зброя вже в оперативника');
    expect(() => equipWeapon(w, s, 'mg')).toThrow('Зброї немає на складі: ' + WEAPONS.mg.name);
    w.store.mg = 1;
    equipWeapon(w, s, 'mg');
    w.store.mg = 1;
    w.store.mag = 1;
    expect(() => equipWeapon(w, s, 'mg', 'mag')).toThrow(
      'Зброї немає на складі: ' + WEAPONS.mg.name + ' з модулем «' + itemName('mag') + '»'
    );
    expect(() => equipWeapon(w, s, 'mg')).toThrow('Ця зброя вже в оперативника');
    fitWeaponMod(w, s, 'mag');
    w.store.mg = 0;
    expect(() => equipWeapon(w, s, 'mg')).toThrow('Зброї немає на складі: ' + WEAPONS.mg.name + ' без модуля');
  });
});

describe('workshopTick: ліміт перехоплювачів', () => {
  it('готовий перехоплювач при повному ангарі — throw до зміни стану, замовлення не губиться', () => {
    const geo = geoNoProbe();
    const intercept = createIntercept();
    const workshop = createWorkshop();
    workshop.queue.push({ id: 'interceptor', ticksLeft: 1, region: intercept.fighters[0]?.region ?? 'spires' } as never);
    while (intercept.fighters.length < MAX_FIGHTERS)
      intercept.fighters.push({ ...intercept.fighters[0], id: intercept.fighters.length + 10 });
    expect(() => workshopTick(workshop, intercept, geo)).toThrow('Перехоплювачів уже ' + MAX_FIGHTERS);
    expect(workshop.queue[0].ticksLeft).toBe(1);
    expect(workshop.queue).toHaveLength(1);
  });
});

describe('settleConsumables: стимулятор, щит, еліксир після бою', () => {
  const geared = (...ids: ItemId[]) => {
    const workshop = stockedWorkshop();
    const s = createRoster(1).soldiers[0];
    for (const id of ids) {
      workshop.store[id] = 2;
      equipItem(workshop, s, id);
    }
    return { workshop, s };
  };

  it('стимулятор і щит: використаний зникає, невикористаний лишається', () => {
    const { workshop, s } = geared('stim', 'shield');
    settleConsumables(workshop, [s], { [s.id]: { stim: true, shield: false, medkit: false, grenade: false } });
    expect(workshop.equipped[s.id]?.stim).toBe(true);
    expect(workshop.equipped[s.id]?.shield).toBeFalsy();
    settleConsumables(workshop, [s], { [s.id]: { stim: false, shield: true, medkit: false, grenade: false } });
    expect(workshop.equipped[s.id]?.stim).toBeFalsy();
  });

  it('еліксир лишається лише коли обидві його частини не витрачено', () => {
    const full = geared('elixir');
    full.workshop.equipped[full.s.id].elixir = true;
    settleConsumables(full.workshop, [full.s], { [full.s.id]: { elixir: true, stim: true, shield: true, medkit: false, grenade: false } });
    expect(full.workshop.equipped[full.s.id]?.elixir).toBe(true);
    const spent = geared('elixir');
    spent.workshop.equipped[spent.s.id].elixir = true;
    settleConsumables(spent.workshop, [spent.s], {
      [spent.s.id]: { elixir: true, stim: true, shield: false, medkit: false, grenade: false },
    });
    expect(spent.workshop.equipped[spent.s.id]?.elixir).toBeFalsy();
  });
});
