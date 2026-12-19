// п25.2 (ADR-0207, ADR-0208): план бази — сітка місць, будівництво за добу, ефекти приміщень, дублі, сусідство,
// турелі постів, сейв v7 і міграція модулів Фази 22.
import { describe, expect, it } from 'vitest';
import {
  BASE_PLACES,
  BUILD_TICKS,
  FORGE_CUT_CAP,
  FORGE_PLACE,
  LAB_PLACE,
  MODULE_PLACE,
  ROOMS,
  alchemyLevel,
  baseTick,
  brewLines,
  brewTicks,
  buildBlocker,
  buildModule,
  buildPrice,
  createBasePlan,
  demolishRoom,
  forgeTicks,
  healPct,
  hireCutPct,
  moduleLevel,
  modulePlace,
  placeNeighbors,
  planFromModules,
  postTurrets,
  sensorRadar,
  startBuild,
  type BasePlan,
  type RoomKind,
} from './base';
import { createEconomy, hirePrice, type EconomyState } from './economy';
import {
  BASE_LAB_SLOTS,
  LAB_EXTENSION_PROJECT,
  LEVEL_THRESHOLDS,
  RADAR_RANGE_BASE,
  RADAR_RANGE_WIDE,
  createResearch,
  radarRange,
} from './research';
import { createRegions } from './regions';
import { createRoster, hireSoldier } from './squad';
import { brewItem, createWorkshop, workshopTick } from './workshop';
import { createParty, deserializeParty, SAVE_VERSION, serializeParty } from './save';

const rich = (money = 10_000): EconomyState => ({ ...createEconomy('норма'), money });
const finish = (plan: BasePlan, research = createResearch(), roster = createRoster()): void => {
  while (plan.build !== null) baseTick(plan, research, roster);
};
// План з готовими приміщеннями на місцях (без будівництва)
function planWith(rooms: Record<number, [RoomKind, number]>): BasePlan {
  const plan = createBasePlan();
  for (const [place, [kind, level]] of Object.entries(rooms)) plan.places[Number(place)] = { kind, level };
  return plan;
}
const staff = (spec: 'mechanic' | 'alchemist', level: number) => {
  const r = createResearch();
  r.scientists.push({ id: 'в1', name: 'Зінаїда', spec, done: LEVEL_THRESHOLDS[level - 1] });
  return r;
};

describe('п25.2: сітка і будівництво (EARS 1–2)', () => {
  it('нова партія: 12 місць на трьох поверхах, «Лабораторія» і «Кузня» збудовані, решта вільні', () => {
    const p = createParty(42);
    expect(p.base.places).toHaveLength(BASE_PLACES);
    expect(BASE_PLACES).toBe(12);
    expect(p.base.places[LAB_PLACE]).toEqual({ kind: 'lab', level: 1 });
    expect(p.base.places[FORGE_PLACE]).toEqual({ kind: 'forge', level: 1 });
    expect(p.base.places.filter((r) => r === null)).toHaveLength(10);
    expect(p.base.build).toBeNull();
  });

  it('ціни рівнів (кандидати ADR-0207 п. 9, рішення власника «Кандидати як є»)', () => {
    expect(Object.fromEntries(Object.entries(ROOMS).map(([k, d]) => [k, d.prices]))).toEqual({
      lab: [0, 160],
      forge: [0],
      boiler: [120, 200, 280], // п66.2 (ADR-0327): рівень III
      alchemy: [100, 180, 260],
      infirmary: [120, 180, 260],
      barracks: [140, 200, 280],
      sensor: [160, 240],
      post: [180, 260, 360],
      range: [160, 240], // п66.2: «Тир»
      generator: [200, 300], // п66.2: «Ефірний генератор»
    });
  });

  it('сусіди — по поверху і по вертикалі, до чотирьох', () => {
    expect(placeNeighbors(0)).toEqual([1, 4]);
    expect(placeNeighbors(5)).toEqual([4, 6, 1, 9]);
    expect(placeNeighbors(11)).toEqual([10, 7]);
  });

  it('будівництво: оплата одразу, доба — готове, подія в журналі; ефект лише після готовності', () => {
    const econ = rich(1000);
    const r = createResearch();
    const plan = createBasePlan();
    expect(buildPrice(plan, r, 5, 'boiler')).toBe(120);
    expect(buildPrice(plan, r, 5, 'boiler', 'легкий')).toBe(60); // множник науки «легкого» ×0,5
    startBuild(econ, r, plan, 6, 'boiler');
    expect(econ.money).toBe(880);
    expect(plan.build).toEqual({ place: 6, kind: 'boiler', level: 1, ticksLeft: BUILD_TICKS });
    expect(plan.places[6]).toBeNull();
    expect(forgeTicks(20, undefined, plan)).toBe(20); // ще будується
    for (let t = 1; t < BUILD_TICKS; t++) expect(baseTick(plan, r, createRoster())).toBeUndefined();
    expect(baseTick(plan, r, createRoster())).toEqual({ kind: 'boiler', level: 1 });
    expect(plan.build).toBeNull();
    expect(forgeTicks(20, undefined, plan)).toBe(16);
    expect(r.log).toEqual([
      { type: 'build', kind: 'boiler', level: 1, place: 6 },
      { type: 'built', kind: 'boiler', level: 1, place: 6 },
    ]);
    expect(baseTick(plan, r, createRoster())).toBeUndefined(); // без будівництва — no-op
  });

  it('одне будівництво за раз; покращення — на тому ж місці, рівень I діє, поки йде II', () => {
    const econ = rich();
    const r = createResearch();
    const plan = createBasePlan();
    startBuild(econ, r, plan, 6, 'boiler');
    expect(buildBlocker(plan, r, 7, 'alchemy')).toBe('Уже йде будівництво «Котельня» — одне за раз');
    expect(() => startBuild(econ, r, plan, 7, 'alchemy')).toThrow('одне за раз');
    finish(plan, r);
    startBuild(econ, r, plan, 6, 'boiler');
    expect(plan.build).toMatchObject({ level: 2 });
    expect(forgeTicks(20, undefined, plan)).toBe(16); // рівень I діє
    finish(plan, r);
    expect(forgeTicks(20, undefined, plan)).toBe(12);
    expect(econ.money).toBe(10_000 - 120 - 200);
    startBuild(econ, r, plan, 6, 'boiler'); // п66.2: рівень III
    finish(plan, r);
    expect(forgeTicks(20, undefined, plan)).toBe(8); // −60 %
    expect(econ.money).toBe(10_000 - 120 - 200 - 280);
    expect(buildPrice(plan, r, 6, 'boiler')).toBeUndefined();
    expect(() => startBuild(econ, r, plan, 6, 'boiler')).toThrow('«Котельня» уже на найвищому рівні');
  });

  it('відмови без зміни стану: кредити, зайняте місце, «Кузня» і «Лабораторія» на вільному, II без протоколу, місце поза планом', () => {
    const econ = rich(50);
    const r = createResearch();
    const plan = createBasePlan();
    const before = JSON.stringify(plan);
    expect(() => startBuild(econ, r, plan, 4, 'barracks')).toThrow();
    expect(buildBlocker(plan, r, FORGE_PLACE, 'boiler')).toBe('Місце зайняте: «Кузня»');
    expect(buildBlocker(plan, r, 4, 'forge')).toBe('«Кузня» не будують на вільному місці');
    expect(buildBlocker(plan, r, 4, 'lab')).toBe('«Лабораторія» не будують на вільному місці');
    expect(buildBlocker(plan, r, FORGE_PLACE, 'forge')).toBe('«Кузня» уже на найвищому рівні');
    expect(buildBlocker(plan, r, LAB_PLACE, 'lab')).toBe('«Лабораторія» II — четвертий слот: спершу протокол «Розширення лабораторії»');
    expect(buildBlocker(plan, r, 12, 'boiler')).toBe('Немає такого місця на плані: 12');
    expect(buildBlocker(plan, r, 3, 'pool' as never)).toBe('Невідоме приміщення: pool');
    expect([JSON.stringify(plan), econ.money, r.log.length]).toEqual([before, 50, 0]);
  });

  it('«Лабораторія» II — +1 слот після готовності (як «Стенд»)', () => {
    const econ = rich();
    const r = createResearch();
    r.completed.push(LAB_EXTENSION_PROJECT);
    r.slots = BASE_LAB_SLOTS + 1;
    const plan = createBasePlan();
    expect(buildPrice(plan, r, LAB_PLACE, 'lab')).toBe(160);
    startBuild(econ, r, plan, LAB_PLACE, 'lab');
    expect(r.slots).toBe(BASE_LAB_SLOTS + 1);
    finish(plan, r);
    expect(r.slots).toBe(BASE_LAB_SLOTS + 2);
    expect(plan.places[LAB_PLACE]).toEqual({ kind: 'lab', level: 2 });
  });

  it('«Знести»: місце вільне одразу, без повернення; «Лабораторію», «Кузню» і місце будівництва — ні', () => {
    const econ = rich();
    const r = createResearch();
    const plan = planWith({ 3: ['sensor', 2] });
    expect(demolishRoom(plan, r, 3)).toEqual({ kind: 'sensor', level: 2 });
    expect(plan.places[3]).toBeNull();
    expect(econ.money).toBe(10_000);
    expect(r.log).toEqual([{ type: 'demolish', kind: 'sensor', place: 3 }]);
    expect(() => demolishRoom(plan, r, LAB_PLACE)).toThrow('«Лабораторія» не зносять');
    expect(() => demolishRoom(plan, r, FORGE_PLACE)).toThrow('«Кузня» не зносять');
    expect(() => demolishRoom(plan, r, 3)).toThrow('На цьому місці немає приміщення');
    plan.places[4] = { kind: 'post', level: 1 };
    startBuild(econ, r, plan, 4, 'post');
    expect(() => demolishRoom(plan, r, 4)).toThrow('Тут іде будівництво');
    expect(plan.places[4]).toEqual({ kind: 'post', level: 1 });
  });
});

describe('п25.2: ефекти приміщень і дублі (EARS 3)', () => {
  it('без нових приміщень і сусідства — тики «Кузні» як «Паровий котел» на `main` (котел 0–2 × механік 0–3)', () => {
    for (const boiler of [0, 1, 2])
      for (const mech of [0, 1, 2, 3]) {
        const r = mech === 0 ? createResearch() : staff('mechanic', mech);
        const cut = 20 * boiler + 10 * mech; // формула `main` 021954b
        for (const ticks of [1, 20, 24, 48]) {
          const old = cut === 0 ? ticks : Math.max(1, Math.ceil((ticks * (100 - cut)) / 100));
          expect(forgeTicks(ticks, r, planFromModules({ boiler }))).toBe(old);
        }
      }
  });

  it('«Котельні» складаються, сусідство з «Кузнею» — ще −10 %; разом із механіком не більше −70 %', () => {
    expect(FORGE_CUT_CAP).toBe(0.7);
    expect(forgeTicks(100, undefined, planWith({ 4: ['boiler', 1], 8: ['boiler', 1] }))).toBe(60); // дві I — −40 %
    expect(forgeTicks(100, undefined, planWith({ 2: ['boiler', 1] }))).toBe(70); // місце 3 першого поверху — біля «Кузні»
    expect(forgeTicks(100, undefined, planWith({ 5: ['boiler', 2] }))).toBe(50); // під «Кузнею»: −40 % − 10 %
    const many = planWith({ 2: ['boiler', 2], 5: ['boiler', 2], 3: ['boiler', 2] });
    expect(forgeTicks(100, staff('mechanic', 3), many)).toBe(30); // −150 % → стеля −70 %
    expect(forgeTicks(1, staff('mechanic', 3), many)).toBe(1);
  });

  it('«Алхімічна»: найвищий рівень — порції; кожна друга — ще одна черга; біля «Лабораторії» — варіння × 0,75', () => {
    expect(alchemyLevel(createBasePlan())).toBe(0);
    expect(alchemyLevel(planWith({ 7: ['alchemy', 1], 8: ['alchemy', 2] }))).toBe(2);
    expect(
      [0, 1, 2, 3, 4].map((n) => brewLines(planWith(Object.fromEntries([...Array(n)].map((_, i) => [4 + i, ['alchemy', 1]])))))
    ).toEqual([1, 1, 2, 2, 3]);
    expect(brewLines()).toBe(1);
    expect(brewTicks(12, planWith({ 7: ['alchemy', 1] }))).toBe(12);
    expect(brewTicks(12, planWith({ 4: ['alchemy', 1] }))).toBe(9); // місце 1 другого поверху — під «Лабораторією»
    const econ = rich();
    const w = createWorkshop();
    const r = staff('alchemist', 1);
    r.trophies.demon = 4;
    const plan = planWith({ 4: ['alchemy', 1], 6: ['alchemy', 1] });
    expect(brewItem(econ, w, r, plan, 'stim').ticksLeft).toBe(9);
    brewItem(econ, w, r, plan, 'stim');
    brewItem(econ, w, r, plan, 'stim');
    for (let t = 0; t < 9; t++) workshopTick(w, undefined, undefined, plan);
    expect([w.store.stim, w.brew.length]).toEqual([2, 1]); // дві черги — два готові разом
    for (let t = 0; t < 9; t++) workshopTick(w);
    expect(w.store.stim).toBe(3);
  });

  it('«Лазарет»: I — 1,5, II — 1 тік на HP, дублі складаються, біля «Казарми» × 0,9, не швидше 0,5 тіка на HP', () => {
    expect(healPct(createBasePlan())).toBe(100);
    expect(healPct()).toBe(100);
    expect(healPct(planWith({ 4: ['infirmary', 1] }))).toBe(75);
    expect(healPct(planWith({ 4: ['infirmary', 2] }))).toBe(50);
    expect(healPct(planWith({ 4: ['infirmary', 2], 5: ['barracks', 1] }))).toBe(45);
    expect(healPct(planWith({ 4: ['infirmary', 1], 5: ['barracks', 1] }))).toBe(67.5); // аудит PR #575: без округлення відсотка
    expect(healPct(planWith({ 4: ['infirmary', 2], 9: ['infirmary', 2] }))).toBe(25); // −100 % → стеля 25 %
  });

  it('«Лазарет» з готовності — і для поранених у лікарні: тики × новий / старий відсоток, вгору', () => {
    const econ = rich();
    const r = createResearch();
    const roster = createRoster();
    roster.hospital.s1 = 10;
    roster.hospital.s2 = 1;
    const plan = createBasePlan();
    startBuild(econ, r, plan, 4, 'infirmary');
    finish(plan, r, roster);
    expect(roster.hospital).toEqual({ s1: 8, s2: 1 }); // ceil(7,5) = 8; ceil(0,75) = 1
    startBuild(econ, r, plan, 5, 'barracks'); // «Казарма» поруч — × 0,9 і для тих, хто в лікарні
    finish(plan, r, roster);
    expect(roster.hospital).toEqual({ s1: 8, s2: 1 }); // ceil(8 × 67,5 / 75) = ceil(7,2) = 8
  });

  it('аудит PR #575: одне округлення тиків лікарні — 20 HP з «Лазаретом» I біля «Казарми» — 27 тіків, а не 28', () => {
    expect(Math.ceil((20 * 2 * healPct(planWith({ 4: ['infirmary', 1], 5: ['barracks', 1] }))) / 100)).toBe(27);
  });

  it('«Казарма»: новобранець безкоштовно з готовності кожного рівня; знижка найму −10 % / −20 %, разом не більше 30 %', () => {
    const econ = rich(1000);
    const r = createResearch();
    const roster = createRoster();
    const plan = createBasePlan();
    startBuild(econ, r, plan, 4, 'barracks');
    expect(roster.soldiers).toHaveLength(6);
    finish(plan, r, roster);
    expect([roster.soldiers.length, roster.hired, econ.money]).toEqual([7, 7, 860]);
    expect(roster.careers[roster.soldiers[6].id]).toBeDefined();
    startBuild(econ, r, plan, 4, 'barracks');
    finish(plan, r, roster);
    expect(roster.soldiers).toHaveLength(8);
    // аудит PR #575: «Знести» і збудувати знову — нового новобранця немає (лічильник recruited)
    demolishRoom(plan, r, 4);
    startBuild(econ, r, plan, 4, 'barracks');
    finish(plan, r, roster);
    startBuild(econ, r, plan, 4, 'barracks');
    finish(plan, r, roster);
    expect([roster.soldiers.length, plan.recruited]).toEqual([8, 2]);
    startBuild(econ, r, plan, 5, 'barracks'); // друга «Казарма» — рівень понад видані
    finish(plan, r, roster);
    expect([roster.soldiers.length, plan.recruited]).toEqual([9, 3]);
    demolishRoom(plan, r, 5);
    expect(hireCutPct(plan)).toBe(20);
    expect(hireCutPct(planWith({ 4: ['barracks', 2], 5: ['barracks', 2] }))).toBe(30);
    expect(hireCutPct(createBasePlan())).toBe(0);
    expect(hirePrice('норма', undefined, 20)).toBe(80);
    expect(hirePrice('норма', createRegions(), 20)).toBe(64); // «Нетрі» × 0,8 і «Казарма» × 0,8 — одне округлення
    expect(hirePrice('легкий', undefined, 30)).toBe(84); // 120 × 0,7
    const money = econ.money;
    hireSoldier(econ, roster, 'норма', undefined, hireCutPct(plan));
    expect(money - econ.money).toBe(80);
  });

  it('«Радарна»: +1 / +2, на першому поверсі — ще +1; разом не більше +2, радар не більше 7', () => {
    expect(sensorRadar(RADAR_RANGE_BASE)).toBe(4);
    expect(sensorRadar(RADAR_RANGE_BASE, createBasePlan())).toBe(4);
    expect(sensorRadar(RADAR_RANGE_BASE, planWith({ 6: ['sensor', 1] }))).toBe(5);
    expect(sensorRadar(RADAR_RANGE_BASE, planWith({ 6: ['sensor', 2] }))).toBe(6); // II без «Пеленгу» = «Пеленг»
    expect(sensorRadar(RADAR_RANGE_BASE, planWith({ 2: ['sensor', 1] }))).toBe(6); // перший поверх
    expect(sensorRadar(RADAR_RANGE_BASE, planWith({ 2: ['sensor', 2], 3: ['sensor', 2] }))).toBe(6); // стеля +2
    expect(sensorRadar(RADAR_RANGE_WIDE, planWith({ 6: ['sensor', 2] }))).toBe(7); // стеля радара 7
    expect(sensorRadar(7, planWith({ 6: ['sensor', 1] }))).toBe(7);
    const r = createResearch();
    r.completed.push('gate-bearing');
    expect(sensorRadar(radarRange(r, createRegions()), planWith({ 6: ['sensor', 1] }))).toBe(7); // «Пеленг» + «Шпилі» — уже 7
  });

  it('«Оборонний пост»: турель за пост (II — 16 HP), разом із турелями «Ключа брами» — не більше чотирьох', () => {
    expect(postTurrets(createBasePlan(), 0)).toEqual([]);
    const plan = planWith({ 4: ['post', 1], 8: ['post', 2], 9: ['post', 1] });
    expect(postTurrets(plan, 0)).toEqual([16, 12, 12]);
    expect(postTurrets(plan, 2)).toEqual([16, 12]);
    expect(postTurrets(planWith({ 4: ['post', 1], 5: ['post', 1], 6: ['post', 1], 7: ['post', 1], 8: ['post', 1] }), 0)).toHaveLength(4);
  });
});

describe('п25.2: модулі Фази 22 — приміщення; сейв v7 і міграція v6 (EARS 4)', () => {
  it('адаптер модулів: місце — своє приміщення, інакше типове, інакше перше вільне; будує наступний рівень', () => {
    const econ = rich();
    const r = createResearch();
    const plan = createBasePlan();
    expect([modulePlace(plan, 'boiler'), modulePlace(plan, 'cauldron'), modulePlace(plan, 'stand')]).toEqual([6, 7, 0]);
    buildModule(econ, r, plan, 'cauldron');
    expect(modulePlace(plan, 'cauldron')).toBe(7); // місце будівництва
    finish(plan, r);
    expect(moduleLevel(plan, 'cauldron')).toBe(1);
    plan.places[6] = { kind: 'infirmary', level: 1 };
    expect(modulePlace(plan, 'boiler')).toBe(2); // типове зайняте — перше вільне
    expect(() => buildModule(econ, r, plan, 'lab' as never)).toThrow('Невідомий модуль бази: lab');
    for (let p = 0; p < BASE_PLACES; p++) plan.places[p] ??= { kind: 'post', level: 1 };
    expect(modulePlace(plan, 'boiler')).toBeUndefined();
    expect(() => buildModule(econ, r, plan, 'boiler')).toThrow('Немає вільного місця');
  });

  it('міграція: котел N → «Котельня» N, казан N → «Алхімічна» N на місцях 3 і 4 другого поверху, стенд → «Лабораторія» II; без сусідства', () => {
    const plan = planFromModules({ stand: 1, boiler: 2, cauldron: 1 });
    expect(plan.places[LAB_PLACE]).toEqual({ kind: 'lab', level: 2 });
    expect(plan.places[MODULE_PLACE.boiler]).toEqual({ kind: 'boiler', level: 2 });
    expect(plan.places[MODULE_PLACE.cauldron]).toEqual({ kind: 'alchemy', level: 1 });
    expect([MODULE_PLACE.boiler, MODULE_PLACE.cauldron]).toEqual([6, 7]);
    expect(placeNeighbors(MODULE_PLACE.boiler)).not.toContain(FORGE_PLACE);
    expect(placeNeighbors(MODULE_PLACE.cauldron)).not.toContain(LAB_PLACE);
    expect(brewTicks(12, plan)).toBe(12);
    expect(planFromModules(undefined)).toEqual(createBasePlan());
  });

  it('сейв v7 — план і будівництво без втрат; сейв v6 з модулями відкривається з тими самими тиками, варінням і слотами', () => {
    const p = createParty(7);
    p.econ.money = 10_000;
    startBuild(p.econ, p.research, p.base, 9, 'post');
    p.base.places[3] = { kind: 'sensor', level: 2 };
    const json = serializeParty(p, 'T');
    expect(JSON.parse(json).state.modules).toBeUndefined();
    const q = deserializeParty(json);
    expect(q.base).toEqual(p.base);
    expect(serializeParty(q, 'T')).toBe(json);
    // v6: модулі Фази 22
    const old = createParty(7);
    old.research.completed.push(LAB_EXTENSION_PROJECT);
    old.research.slots = BASE_LAB_SLOTS + 2;
    const d = JSON.parse(serializeParty(old, 'T'));
    delete d.state.base;
    const v6 = JSON.stringify({ ...d, version: 6, state: { ...d.state, modules: { stand: 1, boiler: 2, cauldron: 2 } } });
    const m = deserializeParty(v6);
    expect(m.base).toEqual(planFromModules({ stand: 1, boiler: 2, cauldron: 2 }));
    expect(forgeTicks(24, m.research, m.base)).toBe(15); // −40 %, як котел II на `main`
    expect(alchemyLevel(m.base)).toBe(2);
    expect(m.research.slots).toBe(BASE_LAB_SLOTS + 2);
    expect(JSON.parse(serializeParty(m, 'T')).version).toBe(SAVE_VERSION); // п27.2: v8
    // поле `base` у v1–v6 не читається (як поля регіонів у v3)
    const junk = JSON.stringify({ ...JSON.parse(v6), state: { ...JSON.parse(v6).state, base: 'garbage' } });
    expect(deserializeParty(junk).base).toEqual(m.base);
  });

  it('пошкоджений план v7 — відмова', () => {
    type D = { state: { base?: { places: unknown[]; build: unknown; recruited?: number }; modules?: unknown } };
    const json = (): D => JSON.parse(serializeParty(createParty(7), 'T')) as D;
    const bad = (mut: (d: D) => void): void => {
      const d = json();
      mut(d);
      expect(() => deserializeParty(JSON.stringify(d))).toThrow('план бази');
    };
    bad((d) => delete d.state.base);
    bad((d) => d.state.base!.places.pop());
    bad((d) => (d.state.base!.places[LAB_PLACE] = null));
    bad((d) => (d.state.base!.places[FORGE_PLACE] = { kind: 'boiler', level: 1 }));
    bad((d) => (d.state.base!.places[5] = { kind: 'forge', level: 1 }));
    bad((d) => (d.state.base!.places[5] = { kind: 'boiler', level: 4 }));
    bad((d) => (d.state.base!.places[5] = { kind: 'sensor', level: 3 })); // п66.2: «Радарна» — без III
    bad((d) => (d.state.base!.places[5] = { kind: 'range', level: 3 }));
    bad((d) => (d.state.base!.places[5] = { kind: 'boiler', level: 1, extra: 1 }));
    bad((d) => (d.state.base!.build = { place: 5, kind: 'boiler', level: 2, ticksLeft: 4 }));
    bad((d) => (d.state.base!.build = { place: 5, kind: 'boiler', level: 1, ticksLeft: 0 }));
    bad((d) => (d.state.base!.build = { place: FORGE_PLACE, kind: 'forge', level: 2, ticksLeft: 4 }));
    bad((d) => (d.state.base!.places[LAB_PLACE] = { kind: 'lab', level: 2 })); // «Лабораторія» II без четвертого слота
    bad((d) => (d.state.modules = { boiler: 1 }));
    bad((d) => (d.state.base!.recruited = -1));
    bad((d) => delete (d.state.base as Record<string, unknown>).recruited);
    bad((d) => (d.state.base!.build = { place: LAB_PLACE, kind: 'lab', level: 2, ticksLeft: 4 })); // без «Розширення лабораторії»
    expect(ROOMS.lab.prices).toHaveLength(2);
  });
});
