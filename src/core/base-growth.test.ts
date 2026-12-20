// п66.2 (Т.639, ADR-0327): рівень III п'яти приміщень, «Тир» і «Ефірний генератор», сейв — ядро.
import { describe, expect, it } from 'vitest';
import {
  BUILD_KINDS,
  BUILD_TICKS,
  GENERATOR_INCOME,
  RANGE_XP,
  baseTick,
  buildPrice,
  createBasePlan,
  demolishRoom,
  creditGenerators,
  forgeTicks,
  healPct,
  hireCutPct,
  moduleMaxLevel,
  modulePrice,
  postTurrets,
  rangeXp,
  roomMaxLevel,
  sensorRadar,
  startBuild,
  type BasePlan,
  type RoomKind,
} from './base';
import { settleCareer, newCareer } from './career';
import { createEconomy, economyTick, type EconomyState } from './economy';
import { advanceTime, createGeoGame, geoDay } from './geo';
import { makeSoldier } from './mission';
import { createResearch, LEVEL_THRESHOLDS } from './research';
import { CAMPAIGN_POLICY, DEFAULT_PARTY_POLICY, partyBotModuleStep, simulateParty } from './party-bot';
import { createParty, deserializeParty, serializeParty } from './save';
import { createRoster } from './squad';
import { brewItem, brewPortions, createWorkshop, workshopTick } from './workshop';

const rich = (money = 10_000): EconomyState => ({ ...createEconomy('норма'), money });
function planWith(rooms: Record<number, [RoomKind, number]>): BasePlan {
  const plan = createBasePlan();
  for (const [place, [kind, level]] of Object.entries(rooms)) plan.places[Number(place)] = { kind, level };
  return plan;
}
const finish = (plan: BasePlan, research = createResearch(), roster = createRoster()): void => {
  while (plan.build !== null) baseTick(plan, research, roster);
};

describe('п66.2: рівень III (ADR-0327 п. 1)', () => {
  it('III — у «Котельні», «Алхімічної», «Лазарету», «Казарми», «Оборонного поста»; «Радарна», «Лабораторія», «Кузня» — без III', () => {
    const three = BUILD_KINDS.filter((k) => roomMaxLevel(k) === 3);
    expect(three).toEqual(['boiler', 'alchemy', 'infirmary', 'barracks', 'post']);
    expect([roomMaxLevel('sensor'), roomMaxLevel('lab'), roomMaxLevel('forge')]).toEqual([2, 2, 1]);
    const plan = planWith({ 4: ['boiler', 2], 5: ['alchemy', 2], 6: ['infirmary', 2], 7: ['barracks', 2], 8: ['post', 2] });
    const r = createResearch();
    expect([4, 5, 6, 7, 8].map((p) => buildPrice(plan, r, p, plan.places[p]!.kind))).toEqual([280, 260, 260, 280, 360]);
    expect(buildPrice(plan, r, 4, 'boiler', 'легкий')).toBe(140); // множник науки «легкого» ×0,5
  });

  it('ефекти III: «Котельня» −60 % (стеля −70 %), «Лазарет» 25 %, «Казарма» −30 %, пост — 20 HP', () => {
    expect(forgeTicks(20, undefined, planWith({ 4: ['boiler', 3] }))).toBe(8);
    expect(forgeTicks(20, undefined, planWith({ 2: ['boiler', 3] }))).toBe(6); // біля «Кузні» — ще −10 %, стеля −70 %
    expect(forgeTicks(20, undefined, planWith({ 2: ['boiler', 3], 4: ['boiler', 1] }))).toBe(6); // стеля та сама
    expect(healPct(planWith({ 4: ['infirmary', 3] }))).toBe(25);
    expect(healPct(planWith({ 4: ['infirmary', 3], 5: ['barracks', 1] }))).toBe(25); // не швидше 25 %
    expect(hireCutPct(planWith({ 4: ['barracks', 3] }))).toBe(30);
    expect(postTurrets(planWith({ 4: ['post', 3], 8: ['post', 1] }), 2)).toEqual([20, 12]);
  });

  it('«Казарма» III — третій новобранець; знести й збудувати знову нового не дає', () => {
    const econ = rich();
    const r = createResearch();
    const roster = createRoster();
    const plan = createBasePlan();
    const n0 = roster.soldiers.length;
    for (let l = 1; l <= 3; l++) {
      startBuild(econ, r, plan, 6, 'barracks');
      finish(plan, r, roster);
    }
    expect(plan.places[6]).toEqual({ kind: 'barracks', level: 3 });
    expect([roster.soldiers.length - n0, plan.recruited]).toEqual([3, 3]);
    expect(econ.money).toBe(10_000 - 140 - 200 - 280);
    demolishRoom(plan, r, 6);
    for (let l = 1; l <= 3; l++) {
      startBuild(econ, r, plan, 6, 'barracks');
      finish(plan, r, roster);
    }
    expect([roster.soldiers.length - n0, plan.recruited]).toEqual([3, 3]);
  });

  it('«Алхімічна» III — три порції за варіння; сейв несе count 3', () => {
    expect([0, 1, 2, 3].map((l) => brewPortions(l === 0 ? createBasePlan() : planWith({ 7: ['alchemy', l] })))).toEqual([1, 1, 2, 3]);
    const econ = rich();
    const w = createWorkshop();
    const r = createResearch();
    r.scientists.push({ id: 'в1', name: 'Зінаїда', spec: 'alchemist', done: LEVEL_THRESHOLDS[0] });
    r.trophies.demon = 4;
    const plan = planWith({ 7: ['alchemy', 3] });
    const o = brewItem(econ, w, r, plan, 'stim');
    expect(o.count).toBe(3);
    const ticks = o.ticksLeft;
    for (let t = 0; t < ticks; t++) workshopTick(w, undefined, undefined, plan);
    expect(w.store.stim).toBe(3);
  });

  it('адаптер модулів Фази 22 III не будує (бот — власною політикою, п66.5)', () => {
    const plan = planWith({ 6: ['boiler', 2] });
    expect(modulePrice(plan, createResearch(), 'boiler')).toBeUndefined();
    expect([moduleMaxLevel('boiler'), moduleMaxLevel('cauldron'), moduleMaxLevel('stand')]).toEqual([2, 2, 1]);
    const p = createParty(42, 'норма');
    p.econ.money = 10_000;
    p.base.places[6] = { kind: 'boiler', level: 2 };
    partyBotModuleStep(p, { ...DEFAULT_PARTY_POLICY, modules: { boiler: 3 } });
    expect([p.base.build, p.econ.money]).toEqual([null, 10_000]);
  });
});

describe('п66.2: «Тир» (ADR-0327 п. 2)', () => {
  it('будується на вільному місці I / II за 160 / 240; досвід — найвищий рівень, не сума', () => {
    const econ = rich();
    const r = createResearch();
    const plan = createBasePlan();
    expect(rangeXp(plan)).toBe(0);
    expect(rangeXp()).toBe(0);
    startBuild(econ, r, plan, 9, 'range');
    expect(plan.build).toEqual({ place: 9, kind: 'range', level: 1, ticksLeft: BUILD_TICKS });
    finish(plan, r);
    expect(rangeXp(plan)).toBe(RANGE_XP[0]);
    startBuild(econ, r, plan, 9, 'range');
    finish(plan, r);
    expect(rangeXp(plan)).toBe(2);
    expect(buildPrice(plan, r, 9, 'range')).toBeUndefined(); // II — найвищий
    expect(econ.money).toBe(10_000 - 160 - 240);
    expect(rangeXp(planWith({ 4: ['range', 2], 5: ['range', 1], 6: ['range', 2] }))).toBe(2);
  });

  it('підсумок місії: досвід за місію + досвід «Тиру»; звання — лише тут', () => {
    const s = makeSoldier('s1', 'Іван');
    const c = newCareer(0);
    expect(settleCareer(s, c, 1)).toBe(1); // 1 + 1 = 2 → «Боєць»
    expect(c).toMatchObject({ xp: 2, missions: 1 });
    expect(settleCareer(s, c, 2)).toBe(1); // 2 + 1 + 2 = 5 → наступне звання
    expect(c.xp).toBe(5);
    expect(settleCareer(s, c)).toBe(0); // без «Тиру» — як раніше
    expect(c.xp).toBe(6);
  });
});

describe('п66.5: бот кампанії і нові приміщення (ADR-0327 п. 4)', () => {
  it('будує «Тир» I після поста, «Лазарету» й «Казарми»; «Тир» II, «Генератор» і рівень III — ні', () => {
    let last: Readonly<ReturnType<typeof createParty>> | undefined;
    let rangeDay: number | undefined;
    let before: string[] = [];
    const r = simulateParty(1, 'норма', {
      policy: CAMPAIGN_POLICY,
      incidents: true,
      onTick: (p) => {
        last = p;
        if (rangeDay === undefined && p.base.places.some((x) => x?.kind === 'range')) {
          rangeDay = geoDay(p.geo);
          before = p.base.places.flatMap((x) => (x === null || x.kind === 'range' ? [] : [x.kind]));
        }
      },
    });
    expect(r.outcome).toBe('перемога');
    const rooms = last!.base.places.filter((x) => x !== null);
    expect(rooms.filter((x) => x.kind === 'range')).toEqual([{ kind: 'range', level: 1 }]);
    expect(rooms.some((x) => x.kind === 'generator' || x.level > 2)).toBe(false);
    for (const kind of ['post', 'alchemy', 'infirmary', 'barracks'] as const) expect(rooms.some((x) => x.kind === kind)).toBe(true);
    expect(rangeDay).toBeLessThan(r.endDay);
    // замовлення — по черзі: на добу «Тиру» вже стоять пост, «Лазарет» і «Казарма» («Алхімічна» — лише з алхіміком)
    for (const kind of ['post', 'infirmary', 'barracks']) expect(before).toContain(kind);
  }, 30_000); // повна партія з інцидентами; п67.5: з третьою машиною довша — 5 с у CI не вистачило (PR #1120)
});

describe('п66.2: «Ефірний генератор» (ADR-0327 п. 2)', () => {
  it('+15 / +30 кр. за кожну завершену добу, біля «Котельні» +5, без множника пресета; рядок журналу економіки', () => {
    expect(GENERATOR_INCOME).toEqual([15, 30]);
    for (const preset of ['легкий', 'складний'] as const) {
      const econ = createEconomy(preset);
      const geo = createGeoGame({ seed: 5, spawnChance: 0, maxProbes: 0 });
      const plan = planWith({ 11: ['generator', 1], 4: ['generator', 2], 8: ['boiler', 1] }); // 4 і 8 — сусіди, 11 — ні
      const money0 = econ.money;
      let allowance = 0;
      for (let t = 0; t < 48 * 3; t++) {
        advanceTime(geo, 1);
        const day0 = econ.lastAllowanceDay;
        economyTick(econ, geo, preset);
        creditGenerators(econ, plan, day0);
      }
      for (const e of econ.log) if (e.type === 'allowance') allowance += e.amount;
      const gen = econ.log.filter((e) => e.type === 'generator');
      expect(gen.length).toBe(econ.lastAllowanceDay);
      expect(gen.every((e) => e.amount === 15 + 30 + 5)).toBe(true);
      expect(econ.money - money0 - allowance).toBe(50 * gen.length);
    }
  });

  it('цикл партії (simulateParty, як partyTick): рядок генератора на кожну завершену добу, без дублів', () => {
    const p = createParty(5, 'норма');
    p.base.places[11] = { kind: 'generator', level: 1 };
    simulateParty(5, 'норма', { start: p, maxDays: 4 });
    const gen = p.econ.log.filter((e) => e.type === 'generator');
    expect(p.econ.lastAllowanceDay).toBeGreaterThanOrEqual(3);
    expect(gen.map((e) => e.day)).toEqual(Array.from({ length: p.econ.lastAllowanceDay }, (_, i) => i + 1));
    expect(gen.every((e) => e.amount === 15)).toBe(true);
  });

  it('без генераторів і без нових діб — no-op; повтор того самого тіку дохід не дублює', () => {
    const econ = rich(100);
    creditGenerators(econ, createBasePlan(), 0);
    econ.lastAllowanceDay = 2;
    creditGenerators(econ, planWith({ 9: ['generator', 1] }), 2);
    expect([econ.money, econ.log.length]).toEqual([100, 0]);
    creditGenerators(econ, planWith({ 9: ['generator', 1] }), 0);
    expect(econ.money).toBe(130);
    expect(econ.log).toEqual([
      { type: 'generator', day: 1, amount: 15 },
      { type: 'generator', day: 2, amount: 15 },
    ]);
  });
});

describe('п66.2: сейв (ADR-0327 п. 5)', () => {
  it('рівень III, «Тир», «Ефірний генератор», три порції й новобранці III — туди й назад без втрат', () => {
    const p = createParty(7);
    p.base.places[4] = { kind: 'boiler', level: 3 };
    p.base.places[5] = { kind: 'range', level: 2 };
    p.base.places[6] = { kind: 'generator', level: 1 };
    p.base.places[7] = { kind: 'post', level: 3 };
    p.base.build = { place: 8, kind: 'generator', level: 1, ticksLeft: 10 };
    p.base.recruited = 30;
    p.workshop.brew.push({ id: 'stim', ticksLeft: 3, count: 3 });
    p.econ.log.push({ type: 'generator', day: 1, amount: 15 });
    const back = deserializeParty(serializeParty(p, 'T'));
    expect(back.base).toEqual(p.base);
    expect(back.workshop.brew).toEqual(p.workshop.brew);
    expect(back.econ.log.at(-1)).toEqual({ type: 'generator', day: 1, amount: 15 });
  });

  it('пошкоджене — відмова: порція 4, «Тир» III, новобранців понад три на місце', () => {
    type D = { state: { workshop: { brew: unknown[] }; base: { places: unknown[]; recruited: number } } };
    const json = (): D => JSON.parse(serializeParty(createParty(7), 'T')) as D;
    const bad = (mut: (d: D) => void): void => {
      const d = json();
      mut(d);
      expect(() => deserializeParty(JSON.stringify(d))).toThrow();
    };
    bad((d) => (d.state.workshop.brew = [{ id: 'stim', ticksLeft: 3, count: 4 }]));
    bad((d) => (d.state.base.places[5] = { kind: 'range', level: 3 }));
    bad((d) => (d.state.base.places[5] = { kind: 'generator', level: 3 }));
    bad((d) => (d.state.base.recruited = 37));
  });

  it('детермінізм: той самий план і доби — той самий дохід і журнал', () => {
    const run = (): unknown => {
      const econ = createEconomy('норма');
      const geo = createGeoGame({ seed: 11 });
      const plan = planWith({ 4: ['generator', 2], 8: ['boiler', 3] });
      for (let t = 0; t < 48 * 5; t++) {
        advanceTime(geo, 1);
        const day0 = econ.lastAllowanceDay;
        economyTick(econ, geo);
        creditGenerators(econ, plan, day0);
      }
      return econ;
    };
    expect(run()).toEqual(run());
    expect(sensorRadar(4, planWith({ 4: ['generator', 2] }))).toBe(4); // інші ефекти генератор не чіпає
  });
});
