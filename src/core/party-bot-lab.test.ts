// п22.8 (ADR-0190; ADR-0182 п. 17): бот партії з механіками Фази 22 — склад штату за спеціалізацією,
// модулі бази, варіння казана, видача витратників казана загону, поріг фіналу під загін 4–5,
// «Стимулятор» в авто-бою. Політика без нових полів — як до п22.8.
import { describe, expect, it } from 'vitest';
import { createParty, type Party } from './save';
import { readySoldiers } from './squad';
import { MODULE_PLACE, ROOMS, baseTick, createBasePlan, moduleLevel, modulePrice, planFromModules, roomsOf } from './base';
import { WORKSHOP_CATALOG } from './workshop';
import { sciencePrice } from './campaign';
import { createGame, makeUnit, type GameState, type RNG } from './combat';
import { botTurn } from './ai-bot';
import { gateOpen } from './assault';
import { RANK_THRESHOLDS } from './career';
import {
  CAMPAIGN_POLICY,
  DEFAULT_PARTY_POLICY,
  partyBotBrewStep,
  partyBotGateStep,
  botPlace,
  botPlaceBonus,
  partyBotBaseStep,
  partyBotModuleStep,
  partyBotScienceStep,
  simulateParty,
  type PartyBotPolicy,
} from './party-bot';

const LAB: PartyBotPolicy = {
  ...DEFAULT_PARTY_POLICY,
  name: 'lab',
  scientistSpecs: ['researcher', 'alchemist'],
  modules: { cauldron: 2 },
  brew: ['elixir', 'stim', 'shield'],
};

function rich(seed = 42): Party {
  const p = createParty(seed, 'норма');
  p.econ.money = 5000;
  p.research.trophies.demon = 9; // «Стимулятор» — трофей демона, «Щит» — гончака
  p.research.trophies.hound = 9;
  return p;
}

// Алхімік рівня level у штаті (рівень — за завершеними протоколами в штаті, LEVEL_THRESHOLDS 0 / 2 / 5).
function withAlchemist(p: Party, level: 1 | 2 | 3): void {
  p.research.scientists.push({ id: 'в9', name: 'Тест', spec: 'alchemist', done: [0, 2, 5][level - 1] });
}

describe('п22.8: штат за спеціалізацією (scientistSpecs)', () => {
  it('найм — перша спеціалізація переліку, якої бракує; понад перелік — «Дослідник»; без поля — усі «Дослідники»', () => {
    const p = rich();
    partyBotScienceStep(p, { ...LAB, scientistsUpTo: 3, modules: undefined, brew: undefined });
    expect(p.research.scientists.map((s) => s.spec)).toEqual(['researcher', 'alchemist', 'researcher']);
    const q = rich();
    q.research.scientists.push({ id: 'в9', name: 'Тест', spec: 'alchemist', done: 0 }); // алхімік уже є — першим дослідник
    partyBotScienceStep(q, { ...LAB, scientistsUpTo: 2, modules: undefined, brew: undefined });
    expect(q.research.scientists.map((s) => s.spec)).toEqual(['alchemist', 'researcher']);
    const r = rich();
    partyBotScienceStep(r, { ...DEFAULT_PARTY_POLICY, scientistsUpTo: 2 });
    expect(r.research.scientists.map((s) => s.spec)).toEqual(['researcher', 'researcher']);
  });

  it('усі протоколи завершено: з казаном (`brew`) алхімік лишається, решта — звільнені; без `brew` — усі', () => {
    const p = rich();
    p.research.completed.push('armor');
    p.research.scientists.push({ id: 'в1', name: 'А', spec: 'researcher', done: 0 }, { id: 'в2', name: 'Б', spec: 'alchemist', done: 0 });
    const pol: PartyBotPolicy = { ...LAB, projects: ['armor'], fireScientistsWhenDone: true, scientistsUpTo: 2, modules: undefined };
    partyBotScienceStep(p, pol);
    expect(p.research.scientists.map((s) => s.id)).toEqual(['в2']);
    const q = rich();
    q.research.completed.push('armor');
    q.research.scientists.push({ id: 'в2', name: 'Б', spec: 'alchemist', done: 0 });
    partyBotScienceStep(q, { ...pol, brew: undefined });
    expect(q.research.scientists).toEqual([]);
  });

  it('політика лише з `modules` чи `brew` — крок науки не пропускається', () => {
    const p = rich();
    withAlchemist(p, 1);
    partyBotScienceStep(p, { ...DEFAULT_PARTY_POLICY, modules: { cauldron: 1 } });
    expect(p.base.build).toMatchObject({ kind: 'alchemy', level: 1 }); // п25.2: будівництво почато
    const q = rich();
    withAlchemist(q, 1);
    q.base = planFromModules({ cauldron: 1 });
    partyBotScienceStep(q, { ...DEFAULT_PARTY_POLICY, brew: ['stim'] });
    expect(q.workshop.brew.map((o) => o.id)).toEqual(['stim']);
  });
});

describe('п22.8 → п25.2: модулі бази — будівництво приміщень (partyBotModuleStep)', () => {
  // п25.2 (ADR-0208): крок бота починає будівництво (доба); готовність — тіком бази, як у циклі бота
  const finish = (p: Party): void => {
    while (p.base.build !== null) baseTick(p.base, p.research, p.roster, p.campaign.preset);
  };
  it('без поля — нічого; «Алхімічна» — лише з алхіміком; по одному рівню, поки йде будівництво — чекає', () => {
    const p = rich();
    partyBotModuleStep(p, DEFAULT_PARTY_POLICY);
    partyBotModuleStep(p, LAB);
    expect(moduleLevel(p.base, 'cauldron')).toBe(0); // алхіміка немає
    expect(p.base.build).toBeNull();
    withAlchemist(p, 1);
    const money = p.econ.money;
    partyBotModuleStep(p, LAB);
    expect(p.base.build).toMatchObject({ kind: 'alchemy', level: 1, place: MODULE_PLACE.cauldron });
    expect(money - p.econ.money).toBe(sciencePrice(ROOMS.alchemy.prices[0], 'норма'));
    partyBotModuleStep(p, LAB); // одне будівництво за раз — без нової оплати
    expect(money - p.econ.money).toBe(sciencePrice(ROOMS.alchemy.prices[0], 'норма'));
    finish(p);
    expect(moduleLevel(p.base, 'cauldron')).toBe(1);
    partyBotModuleStep(p, LAB);
    finish(p);
    partyBotModuleStep(p, LAB);
    expect(moduleLevel(p.base, 'cauldron')).toBe(2); // рівень політики — далі не будує
    expect(p.base.build).toBeNull();
    expect(p.research.log.filter((e) => e.type === 'build')).toHaveLength(2);
    expect(p.research.log.filter((e) => e.type === 'built')).toHaveLength(2);
  });

  it('«Лабораторія» II — лише після «Розширення лабораторії»; найвищий рівень — не будує; гроші — з резервом найму повного загону', () => {
    const p = rich();
    const pol: PartyBotPolicy = { ...DEFAULT_PARTY_POLICY, modules: { stand: 1, boiler: 3 } };
    partyBotModuleStep(p, pol);
    finish(p);
    expect([moduleLevel(p.base, 'stand'), moduleLevel(p.base, 'boiler')]).toEqual([0, 1]); // «Лабораторія» II пропущено
    p.research.completed.push('lab-extension');
    const slots = p.research.slots;
    partyBotModuleStep(p, pol);
    finish(p);
    expect(moduleLevel(p.base, 'stand')).toBe(1);
    expect(p.research.slots).toBe(slots + 1);
    partyBotModuleStep(p, pol);
    finish(p);
    partyBotModuleStep(p, pol);
    expect(moduleLevel(p.base, 'boiler')).toBe(2); // рівень 3 політики — понад найвищий, без помилки
    expect(p.base.build).toBeNull();
    const poor = createParty(42, 'норма');
    const price = modulePrice(poor.base, poor.research, 'boiler', 'норма') ?? 0;
    poor.econ.money = price + 240 + DEFAULT_PARTY_POLICY.hireReserve - 1; // резерв: 3 × 80 (п23.2: бонус «Нетрі») + ремонт
    partyBotModuleStep(poor, { ...DEFAULT_PARTY_POLICY, modules: { boiler: 1 } });
    expect(poor.base.build).toBeNull();
    poor.econ.money += 1;
    partyBotModuleStep(poor, { ...DEFAULT_PARTY_POLICY, modules: { boiler: 1 } });
    expect(poor.base.build).toMatchObject({ kind: 'boiler', level: 1 });
  });
});

describe('п22.8: варіння казана (partyBotBrewStep) і видача загону', () => {
  it('без поля чи з варінням у казані — нічого; алхімік 1 — «Стимулятор» (еліксир і щит недоступні)', () => {
    const p = rich();
    withAlchemist(p, 1);
    p.base = planFromModules({ cauldron: 1 });
    partyBotBrewStep(p, DEFAULT_PARTY_POLICY);
    expect(p.workshop.brew).toEqual([]);
    partyBotBrewStep(p, LAB);
    expect(p.workshop.brew.map((o) => o.id)).toEqual(['stim']);
    partyBotBrewStep(p, LAB); // одне активне варіння
    expect(p.workshop.brew).toHaveLength(1);
  });

  it('«Еліксир» — з трофеєм «чемпіон» (без нього — стимулятор); дефіцит рахує склад', () => {
    const p = rich();
    withAlchemist(p, 3);
    p.base = planFromModules({ cauldron: 2 });
    partyBotBrewStep(p, LAB);
    expect(p.workshop.brew.map((o) => [o.id, o.count])).toEqual([['stim', 2]]); // чемпіона немає
    p.workshop.brew = [];
    p.research.trophies.champion = 1;
    partyBotBrewStep(p, LAB);
    expect(p.workshop.brew.map((o) => o.id)).toEqual(['elixir']);
    expect(p.research.trophies.champion).toBe(0);
    const q = rich();
    withAlchemist(q, 3);
    q.base = planFromModules({ cauldron: 1 });
    q.workshop.store.stim = 3; // стимуляторів на загін досить — далі щит
    partyBotBrewStep(q, LAB);
    expect(q.workshop.brew.map((o) => o.id)).toEqual(['shield']);
  });

  it('гроші — з резервом hireReserve; трофеї незапущених ключових протоколів не витрачаються (reserveTrophies)', () => {
    const p = rich();
    withAlchemist(p, 1);
    p.base = planFromModules({ cauldron: 1 });
    p.econ.money = sciencePrice(WORKSHOP_CATALOG.stim.cost, 'норма') + LAB.hireReserve - 1;
    partyBotBrewStep(p, LAB);
    expect(p.workshop.brew).toEqual([]);
    p.econ.money += 1;
    partyBotBrewStep(p, LAB);
    expect(p.workshop.brew.map((o) => o.id)).toEqual(['stim']);
    const q = rich();
    withAlchemist(q, 1);
    q.base = planFromModules({ cauldron: 1 });
    q.research.trophies.demon = 2; // «Анатомія Розриву» просить демонів — резерв
    partyBotBrewStep(q, { ...LAB, reserveTrophies: true, projects: ['rift-anatomy'] });
    expect(q.workshop.brew).toEqual([]);
  });

  it('видача: «Еліксир» — бійцеві без стимулятора й щита, далі стимулятор і щит; лише першим бійцям загону', () => {
    const p = rich();
    const [s1, s2, s3, s4] = readySoldiers(p.roster);
    expect(s4).toBeDefined(); // ростер старту — більше за загін
    p.workshop.store.elixir = 1;
    p.workshop.store.stim = 5;
    p.workshop.store.shield = 1;
    p.workshop.equipped[s1.id] = { armor: false, optics: false, medkit: false, grenade: false, stim: true };
    partyBotScienceStep(p, { ...LAB, modules: undefined, brew: ['elixir', 'stim', 'shield'] });
    expect(p.workshop.equipped[s1.id]).toMatchObject({ stim: true, shield: true }); // з стимулятором — еліксир не дати, щит — так
    expect(p.workshop.equipped[s1.id].elixir).toBeUndefined();
    expect(p.workshop.equipped[s2.id]).toMatchObject({ elixir: true });
    expect(p.workshop.equipped[s2.id].stim).toBeUndefined();
    expect(p.workshop.equipped[s3.id]).toMatchObject({ stim: true });
    expect(p.workshop.equipped[s4.id]?.stim).toBeUndefined(); // четвертий — поза загоном 3
    expect([p.workshop.store.elixir, p.workshop.store.stim, p.workshop.store.shield]).toEqual([0, 4, 0]);
  });
});

describe('п22.8: поріг фіналу під загін 4–5 (gateMinRanked)', () => {
  it('з «Тактичною мережею I» — потрібно на одного бійця зі званням більше', () => {
    const p = rich();
    p.research.completed.push('gate-key', 'tac-net-1');
    expect(gateOpen(p)).toBe(true);
    const squad = readySoldiers(p.roster).slice(0, 4);
    for (const u of squad.slice(0, 3)) p.roster.careers[u.id].xp = RANK_THRESHOLDS[1];
    const pol: PartyBotPolicy = { ...DEFAULT_PARTY_POLICY, gateMinRanked: 3 };
    expect(partyBotGateStep(p, pol).fought).toBe(false); // троє зі званням із чотирьох — мало
    p.roster.careers[squad[3].id].xp = RANK_THRESHOLDS[1];
    expect(partyBotGateStep(p, pol).fought).toBe(true);
  });
});

describe('п22.8: «Стимулятор» в авто-бою (ai-bot)', () => {
  const alwaysMiss: RNG = () => 0.99;
  function game(items: GameState['items']): GameState {
    return createGame({
      map: { width: 12, height: 6, blocked: new Set() },
      rng: alwaysMiss,
      items,
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } }),
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 8, y: 2 }, hp: 10, maxHp: 10 }),
      ],
    });
  }

  it('ворога видно, а на чергу AP бракує — «Стимулятор» (+3 AP), далі постріл; без витратника — без нього', () => {
    const g = game({ s1: { medkit: false, grenade: false, stim: true } });
    botTurn(g);
    const i = g.log.findIndex((e) => e.type === 'stim');
    expect(i).toBeGreaterThan(0); // спершу постріли, стимулятор — коли AP < 4
    expect(g.log.slice(i + 1).some((e) => e.type === 'shot')).toBe(true);
    expect(g.log.filter((e) => e.type === 'stim')).toHaveLength(1);
    const plain = game(undefined);
    botTurn(plain);
    expect(plain.log.some((e) => e.type === 'stim')).toBe(false);
  });
});

describe('п22.8: повна партія політики кампанії', () => {
  // п29.2 (рій і підривник, ADR-0236): на сіді 7 перемога в день «Ключа брами» — дослідників ще не звільнено; скан 1–20 —
  // лише алхімік на кінці в сідів 1, 3, 5, 6, 10, 12–20 — сід 3
  // п30.3 (доктрина, покровитель, угоди — ADR-0248): сід 3 перемагає до звільнення дослідників; скан 1–20 — лише алхімік на
  // кінці в сідів 5–11, 13–15, 17–19 — сід 5
  // п37.3 (ADR-0273: «Збройові модулі» і «Гейзер» наприкінці переліку протоколів): сід 5 перемагає до звільнення дослідників;
  // скан 1–20 — лише алхімік на кінці в сідів 6, 7, 8, 10, 14, 15, 19 — сід 6
  // п67.5 (третя машина, щогла й форсаж бота, ADR-0329): сід 6 перемагає до звільнення дослідників; скан 1–20 — лише алхімік
  // на кінці в сідів 2, 4, 7, 9, 12, 13, 14, 19 — сід 2
  // п70.3 (Ткач і «Ретранслятор», ADR-0333): сід 2 перемагає до звільнення дослідників; скан 1–14 — лише алхімік на кінці в
  // сідів 5, 7, 8, 11, 12 — сід 5
  // п83.5 («Кріт» у бота, ADR-0368): на сіді 5 дослідники ще є на мить перемоги; скан 1–12 — лише алхімік у сідів 1, 2, 8, 9, 10 — сід 1
  it('сід 1 «норма»: бот вчить обидві «Тактичні мережі», купує казан II, варить витратники (вжиток — тест `botTurn` вище)', () => {
    let last: Party | null = null;
    const r = simulateParty(1, 'норма', { policy: CAMPAIGN_POLICY, onTick: (p) => (last = p as Party) });
    const fin = last as unknown as Party;
    expect(r.outcome).toBe('перемога');
    expect(r.completedProjects).toEqual(expect.arrayContaining(['tac-net-1', 'tac-net-2']));
    expect(moduleLevel(fin.base, 'cauldron')).toBe(2);
    expect(fin.research.scientists.map((s) => s.spec)).toEqual(['alchemist']); // протоколи завершено — алхімік лишився
    expect(fin.workshop.log.filter((e) => e.type === 'brew').length).toBeGreaterThan(0);
  }, 30_000);
});

describe('п25.6 (ADR-0212): план бази бота — partyBotBaseStep, botPlace', () => {
  const finish = (p: Party): void => {
    while (p.base.build !== null) baseTick(p.base, p.research, p.roster, p.campaign.preset);
  };
  const BASE: PartyBotPolicy = {
    ...DEFAULT_PARTY_POLICY,
    base: [
      { kind: 'post', level: 1 },
      { kind: 'alchemy', level: 2 },
      { kind: 'barracks', level: 1 },
      { kind: 'infirmary', level: 1 },
    ],
  };

  it('місце з бонусом сусідства першим, далі — глибше; зайняте й під будівництвом — ні', () => {
    const plan = createBasePlan(); // «Лабораторія» — 0, «Кузня» — 1
    expect(botPlace(plan, 'post')).toBe(8); // колонка 0 другого й третього поверху — 4 і 8, глибше першим
    expect(botPlace(plan, 'alchemy')).toBe(4); // єдиний вільний сусід «Лабораторії»
    expect(botPlace(plan, 'boiler')).toBe(5); // сусіди «Кузні» — 2 і 5
    expect(botPlace(plan, 'sensor')).toBe(3); // перший поверх — 2 і 3
    expect(botPlace(plan, 'barracks')).toBe(11); // без «Лазарету» бонусу немає — найглибше
    plan.places[11] = { kind: 'barracks', level: 1 };
    expect(botPlace(plan, 'infirmary')).toBe(10); // сусіди «Казарми» — 7 і 10
    expect(botPlaceBonus(plan, 7, 'infirmary')).toBe(true);
    // п66.2: «Ефірний генератор» — біля «Котельні», «Тир» — без бонусу
    const gen = createParty(1);
    gen.base.places[8] = { kind: 'boiler', level: 1 };
    expect([
      botPlaceBonus(gen.base, 9, 'generator'),
      botPlaceBonus(gen.base, 11, 'generator'),
      botPlaceBonus(gen.base, 9, 'range'),
    ]).toEqual([true, false, false]);
    const inf = createBasePlan();
    inf.places[11] = { kind: 'infirmary', level: 1 };
    expect(botPlace(inf, 'barracks')).toBe(10); // аудит PR #579: «Казарма» — біля «Лазарету»
    expect(botPlaceBonus(inf, 7, 'barracks')).toBe(true);
    plan.build = { place: 8, kind: 'post', level: 1, ticksLeft: 48 };
    expect(botPlace(plan, 'post')).toBe(4);
    plan.places.fill({ kind: 'boiler', level: 1 });
    expect(botPlace(plan, 'post')).toBeUndefined();
    expect(botPlaceBonus(createBasePlan(), 0, 'lab')).toBe(false);
    expect(botPlaceBonus(createBasePlan(), 0, 'forge')).toBe(false); // Т.503: явна гілка замість default
  });

  it('без поля — нічого; замовлення по черзі, одне будівництво за раз; «Алхімічна» — лише з алхіміком', () => {
    const p = rich();
    partyBotBaseStep(p, DEFAULT_PARTY_POLICY);
    expect(p.base.build).toBeNull();
    partyBotBaseStep(p, BASE);
    expect(p.base.build).toMatchObject({ kind: 'post', level: 1, place: 8 });
    const money = p.econ.money;
    partyBotBaseStep(p, BASE); // будівництво йде — без нової оплати
    expect(p.econ.money).toBe(money);
    finish(p);
    partyBotBaseStep(p, BASE); // алхіміка немає — «Алхімічну» пропущено, далі «Казарма»
    expect(p.base.build).toMatchObject({ kind: 'barracks', place: 11 });
    finish(p);
    withAlchemist(p, 1);
    partyBotBaseStep(p, BASE);
    expect(p.base.build).toMatchObject({ kind: 'alchemy', level: 1, place: 4 });
    finish(p);
    partyBotBaseStep(p, BASE); // покращення того самого приміщення
    expect(p.base.build).toMatchObject({ kind: 'alchemy', level: 2, place: 4 });
    finish(p);
    partyBotBaseStep(p, BASE);
    expect(p.base.build).toMatchObject({ kind: 'infirmary', level: 1, place: 10 }); // біля «Казарми»
    finish(p);
    partyBotBaseStep(p, BASE);
    expect(p.base.build).toBeNull(); // усе виконано
    expect(roomsOf(p.base, 'post')).toEqual([{ place: 8, level: 1 }]);
  });

  it('замовлення виду — приміщення за рівнем, без зайвого рівня; гроші — з резервом найму повного загону, на нестачу — чекати', () => {
    const p = rich();
    const two: PartyBotPolicy = {
      ...DEFAULT_PARTY_POLICY,
      base: [
        { kind: 'post', level: 2 },
        { kind: 'post', level: 1 },
      ],
    };
    partyBotBaseStep(p, two);
    finish(p);
    partyBotBaseStep(p, two);
    expect(p.base.build).toMatchObject({ kind: 'post', level: 2, place: 8 });
    finish(p);
    partyBotBaseStep(p, two);
    expect(p.base.build).toMatchObject({ kind: 'post', level: 1, place: 4 });
    finish(p);
    partyBotBaseStep(p, two); // аудит PR #579: пост II на 8 і пост I на 4 — усе виконано, зайвого рівня II немає
    expect(p.base.build).toBeNull();
    expect(roomsOf(p.base, 'post')).toEqual([
      { place: 4, level: 1 },
      { place: 8, level: 2 },
    ]);
    // зворотний порядок замовлень — той самий підсумок: два пости, один II
    const q = rich();
    const rev: PartyBotPolicy = { ...DEFAULT_PARTY_POLICY, base: [...(two.base ?? [])].reverse() };
    for (let k = 0; k < 6; k++) {
      partyBotBaseStep(q, rev);
      finish(q);
    }
    expect(
      roomsOf(q.base, 'post')
        .map((r) => r.level)
        .sort()
    ).toEqual([1, 2]);
    const poor = createParty(42, 'норма');
    const price = sciencePrice(ROOMS.post.prices[0], 'норма');
    poor.econ.money = price + 240 + DEFAULT_PARTY_POLICY.hireReserve - 1; // резерв: 3 × 80 («Нетрі») + ремонт
    const pol: PartyBotPolicy = {
      ...DEFAULT_PARTY_POLICY,
      base: [
        { kind: 'post', level: 1 },
        { kind: 'alchemy', level: 1 },
      ],
    };
    withAlchemist(poor, 1); // аудит PR #579: «Алхімічну» можна — бот чекає грошей на пост, а не пропускає його
    partyBotBaseStep(poor, pol);
    expect(poor.base.build).toBeNull(); // на «Алхімічну» (дешевшу) не перескакує
    poor.econ.money += 1;
    partyBotScienceStep(poor, pol); // крок науки викликає план бази і без інших полів
    expect(poor.base.build).toMatchObject({ kind: 'post', level: 1 });
  });
});
