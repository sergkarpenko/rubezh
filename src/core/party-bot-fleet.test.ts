// п19.6 (ADR-0159 п. 17): бот партії з кількома перехоплювачами — купівля в «Кузні» політикою
// кампанії, ангар у регіоні з найнижчою довірою, погоня найближчим вільним, ремонт і модуль на кожен.
// З одним перехоплювачем і без купівлі — байт-у-байт як до п19.6 (повні партії нижче).

import { describe, expect, it } from 'vitest';
import { createParty } from './save';
import type { Party } from './save';
import type { Probe } from './geo';
import { addFighter, FIGHTER_MAX_HP, hangarPos } from './intercept';
import { BALANCED_POLICY, CAUTIOUS_POLICY } from './intercept-bot';
import {
  AIR_BATTLE_MAX_ROUNDS,
  CAMPAIGN_INTERCEPTORS,
  CAMPAIGN_POLICY,
  DEFAULT_PARTY_POLICY,
  partyBotAirBattle,
  partyBotFleetStep,
  partyBotInterceptStep,
  partyBotScienceStep,
  simulateParty,
  weakestRegion,
} from './party-bot';

function probe(id: string, x: number, y: number, kind: Probe['kind'] = 'розвідник'): Probe {
  return { id, kind, pos: { x, y }, target: { x, y }, detected: true, status: 'летить', landedTicksLeft: 8 };
}

function twoFighters(): Party {
  const p = createParty(42, 'норма');
  p.geo.probes = [];
  p.intercept.fighters[0].pos = hangarPos('north', p.geo);
  addFighter(p.intercept, p.geo, 'east');
  return p;
}

describe('п19.6: купівля перехоплювача політикою кампанії', () => {
  // «норма»: ціна 200, резерв найму — 3 × 100 + 50 = 350 → купівля від 550 кредитів.
  // п23.2 (ADR-0193): довіра 100 — бонуси «Порт» (ціна ×0,8 → 160), «Нетрі» (найм ×0,8 → 80, резерв 290)
  // і «Промзона» (тіки ×0,75 → 36): купівля від 450 кредитів.
  it('політика кампанії тримає три перехоплювачі (п67.5, ADR-0329 п. 6); без поля — не купує', () => {
    expect(CAMPAIGN_INTERCEPTORS).toBe(3);
    expect(CAMPAIGN_POLICY.interceptorsUpTo).toBe(3);
    expect(DEFAULT_PARTY_POLICY.interceptorsUpTo).toBeUndefined();
    const p = createParty(42, 'норма');
    p.econ.money = 5000;
    partyBotFleetStep(p, DEFAULT_PARTY_POLICY);
    expect(p.workshop.queue).toEqual([]);
  });

  it('межа грошей: 450 — замовлення з оплатою 160, 449 — ні (п23.2: бонуси довіри 100)', () => {
    const p = createParty(42, 'норма');
    p.econ.money = 449;
    partyBotFleetStep(p, CAMPAIGN_POLICY);
    expect(p.workshop.queue).toEqual([]);
    p.econ.money = 450;
    partyBotFleetStep(p, CAMPAIGN_POLICY);
    expect(p.econ.money).toBe(290);
    expect(p.workshop.queue).toEqual([{ id: 'interceptor', ticksLeft: 36, region: 'west' }]);
  });

  it('резерв за пресетом: «легкий» — найм 120 × 3 + 50 і ціна 100 (наука ×0,5); з бонусами — 96 × 3 + 50 і 80', () => {
    const p = createParty(42, 'легкий');
    p.campaign.regions.west.trust = 74; // без бонусів «Порт» і «Нетрі» — як до п23.2
    p.campaign.regions.south.trust = 74;
    p.econ.money = 509;
    partyBotFleetStep(p, CAMPAIGN_POLICY);
    expect(p.workshop.queue).toEqual([]);
    p.econ.money = 510;
    partyBotFleetStep(p, CAMPAIGN_POLICY);
    expect(p.econ.money).toBe(410);
    const q = createParty(42, 'легкий'); // довіра 100: резерв 338, ціна 80 → від 418
    q.econ.money = 417;
    partyBotFleetStep(q, CAMPAIGN_POLICY);
    expect(q.workshop.queue).toEqual([]);
    q.econ.money = 418;
    partyBotFleetStep(q, CAMPAIGN_POLICY);
    expect(q.econ.money).toBe(338);
  });

  it('черга «Кузні» не порожня чи ліміт разом із замовленими — не купує', () => {
    const p = createParty(42, 'норма');
    p.econ.money = 5000;
    p.workshop.queue.push({ id: 'armor', ticksLeft: 10 });
    partyBotFleetStep(p, CAMPAIGN_POLICY);
    expect(p.workshop.queue).toHaveLength(1);
    p.workshop.queue = [];
    partyBotFleetStep(p, CAMPAIGN_POLICY);
    p.workshop.queue = [];
    addFighter(p.intercept, p.geo, 'west'); // уже два
    partyBotFleetStep(p, { ...CAMPAIGN_POLICY, interceptorsUpTo: 2 });
    expect(p.workshop.queue).toEqual([]);
    partyBotFleetStep(p, CAMPAIGN_POLICY);
    expect(p.workshop.queue).toHaveLength(1);
    partyBotFleetStep(p, CAMPAIGN_POLICY); // разом із замовленим — уже три
    expect(p.workshop.queue).toHaveLength(1);
    p.workshop.queue = [];
    addFighter(p.intercept, p.geo, 'south'); // три — понад ліміт політика не замовляє і не кидає
    expect(() => partyBotFleetStep(p, { ...CAMPAIGN_POLICY, interceptorsUpTo: 4 })).not.toThrow();
    expect(p.workshop.queue).toEqual([]);
  });

  it('купівля — у кроці науки після предметів цеху, коли черга й далі порожня', () => {
    const p = createParty(42, 'норма');
    p.econ.money = 5000;
    p.intercept.fighters[0].system = 'afterburner'; // п67.5: інакше першим — модуль слота «система» (предмет цеху)
    partyBotScienceStep(p, { ...CAMPAIGN_POLICY, scientistsUpTo: 0, projects: [], equip: false, robot: undefined });
    expect(p.workshop.queue.map((o) => o.id)).toEqual(['interceptor']);
    const q = createParty(42, 'норма');
    q.econ.money = 5000;
    q.research.completed.push('armor');
    partyBotScienceStep(q, { ...CAMPAIGN_POLICY, scientistsUpTo: 0, projects: [], equip: false, robot: undefined });
    expect(q.workshop.queue.map((o) => o.id)).toEqual(['light-armor']); // броня першою (п29.11, ADR-0245 — легка)
  });

  it('регіон ангара — найнижча довіра серед тих, що не вийшли; рівні — без перехоплювача, далі порядок', () => {
    const p = createParty(42, 'норма');
    expect(weakestRegion(p)).toBe('west'); // усі 100, «Шпилі» з перехоплювачем
    p.campaign.regions.east.trust = 70;
    expect(weakestRegion(p)).toBe('east');
    p.campaign.regions.north.trust = 70;
    expect(weakestRegion(p)).toBe('east'); // рівні 70 — «Шпилі» з перехоплювачем далі
    p.campaign.regions.west.trust = 0;
    p.campaign.regions.west.out = true;
    p.campaign.regions.south.trust = 40;
    expect(weakestRegion(p)).toBe('south'); // «Порт» вийшов — не рахується
    for (const id of ['north', 'east', 'south'] as const) p.campaign.regions[id] = { trust: 0, out: true };
    expect(weakestRegion(p)).toBe('north');
  });
});

describe('п19.6: перехоплення кількома перехоплювачами', () => {
  it('дві цілі — дві погоні: кожна найближчим вільним від ангара', () => {
    const p = twoFighters();
    p.geo.probes.push(probe('a', 14, 4), probe('b', 7, 4)); // «a» біля «Сходу», «b» біля вузла
    partyBotInterceptStep(p, BALANCED_POLICY);
    const [f1, f2] = p.intercept.fighters;
    expect([f1.status, f1.targetId, f2.status, f2.targetId]).toEqual(['погоня', 'b', 'погоня', 'a']);
  });

  it('одна ціль — найближчий; рівна відстань — менший id', () => {
    const p = twoFighters();
    p.geo.probes.push(probe('a', 12, 4));
    partyBotInterceptStep(p, BALANCED_POLICY);
    expect(p.intercept.fighters.map((f) => f.status)).toEqual(['на базі', 'погоня']);
    const q = twoFighters();
    q.intercept.fighters[1].region = 'south'; // ангар (8, 7): до (8, 1) — 6, вузол (8, 4) — 3
    q.geo.probes.push(probe('c', 11, 1)); // вузол — 3, «Нетрі» — 6
    partyBotInterceptStep(q, BALANCED_POLICY);
    expect(q.intercept.fighters.map((f) => f.status)).toEqual(['погоня', 'на базі']);
    const r = twoFighters();
    r.intercept.fighters[1].region = 'north'; // обидва у вузлі — рівно: менший id ведучий, другий — ведений (п69.4, ланка)
    r.geo.probes.push(probe('d', 10, 4));
    partyBotInterceptStep(r, BALANCED_POLICY);
    expect(r.intercept.fighters.map((f) => [f.status, f.wing, f.wingOf])).toEqual([
      ['погоня', 2, undefined],
      ['погоня', undefined, 1],
    ]);
  });

  it('ціль уже переслідують — не друга погоня; вільна — найближчим із вільних', () => {
    const p = twoFighters();
    p.geo.probes.push(probe('a', 14, 4));
    partyBotInterceptStep(p, BALANCED_POLICY);
    partyBotInterceptStep(p, BALANCED_POLICY);
    expect(p.intercept.fighters.map((f) => f.status)).toEqual(['на базі', 'погоня']);
    p.geo.probes.push(probe('b', 15, 4)); // ближче до «Сходу», але той зайнятий
    partyBotInterceptStep(p, BALANCED_POLICY);
    expect([p.intercept.fighters[0].status, p.intercept.fighters[0].targetId]).toEqual(['погоня', 'b']);
  });

  it('перша ціль, на яку політика не запускає, зупиняє запуски кроку (як з одним)', () => {
    const p = twoFighters();
    p.geo.probes.push(probe('a', 9, 4, 'збирач'), probe('b', 14, 4));
    partyBotInterceptStep(p, CAUTIOUS_POLICY);
    expect(p.intercept.fighters.map((f) => f.status)).toEqual(['на базі', 'на базі']);
  });

  it('пошкоджені — ремонт кожного за id, поки є гроші й боєготові', () => {
    const p = twoFighters();
    for (const f of p.intercept.fighters) f.hp = 1;
    p.econ.money = 120;
    partyBotInterceptStep(p, BALANCED_POLICY);
    expect(p.intercept.fighters.map((f) => f.status)).toEqual(['ремонт', 'ремонт']);
    expect(p.econ.money).toBe(20);
    const q = twoFighters();
    for (const f of q.intercept.fighters) f.hp = 1;
    q.econ.money = 70;
    partyBotInterceptStep(q, BALANCED_POLICY);
    expect(q.intercept.fighters.map((f) => f.status)).toEqual(['ремонт', 'на базі']);
  });

  it('один у бою — раунд, другий боєготовий тим самим кроком іде на іншу ціль; той, що вийшов із бою, — ні', () => {
    const p = twoFighters();
    p.geo.probes.push(probe('a', 8, 4));
    partyBotInterceptStep(p, BALANCED_POLICY); // перший — погоня; він уже на клітинці цілі
    const ic = p.intercept;
    ic.fighters[0].status = 'бій';
    ic.activeProbeId = 'a';
    ic.round = 0;
    p.geo.probes.push(probe('b', 14, 4));
    const rounds = ic.log.filter((e) => e.type === 'intercept_round').length;
    partyBotInterceptStep(p, BALANCED_POLICY);
    expect(ic.log.filter((e) => e.type === 'intercept_round').length).toBe(rounds + 1);
    expect([ic.fighters[1].status, ic.fighters[1].targetId]).toEqual(['погоня', 'b']);
    // запуск — лише з тих, хто був боєготовим на початку кроку: у бою й у ремонті — ні
    const q = twoFighters();
    q.geo.probes.push(probe('a', 8, 4));
    partyBotInterceptStep(q, BALANCED_POLICY);
    Object.assign(q.intercept.fighters[0], { status: 'бій', hp: FIGHTER_MAX_HP });
    q.intercept.activeProbeId = 'a';
    q.intercept.fighters[1].hp = 1;
    q.intercept.fighters[1].repairTicksLeft = 5;
    q.intercept.fighters[1].status = 'ремонт';
    q.geo.probes.push(probe('c', 9, 4));
    partyBotInterceptStep(q, { ...BALANCED_POLICY, chooseRange: () => 'далека' });
    expect(q.intercept.log.filter((e) => e.type === 'intercept_start').length).toBe(1);
  });

  it('гарматний модуль — на кожен перехоплювач у ангарі за id, поки є на складі', () => {
    const p = twoFighters();
    p.workshop.store['gun-module'] = 1;
    partyBotScienceStep(p, { ...DEFAULT_PARTY_POLICY, equip: true });
    expect(p.intercept.fighters.map((f) => !!f.gunModule)).toEqual([true, false]);
    p.workshop.store['gun-module'] = 2;
    partyBotScienceStep(p, { ...DEFAULT_PARTY_POLICY, equip: true });
    expect(p.intercept.fighters.map((f) => !!f.gunModule)).toEqual([true, true]);
    expect(p.workshop.store['gun-module']).toBe(1);
  });

  it('дефіцит модуля — за кількістю перехоплювачів без модуля', () => {
    const p = twoFighters();
    p.econ.money = 5000;
    p.research.completed.push('gun-module');
    const pol = { ...DEFAULT_PARTY_POLICY, workshopOrders: ['gun-module' as const] };
    p.intercept.fighters[0].gunModule = true;
    partyBotScienceStep(p, pol);
    expect(p.workshop.queue.map((o) => o.id)).toEqual(['gun-module']); // другому бракує
    p.workshop.queue = [];
    p.workshop.store['gun-module'] = 1; // другий у польоті — модуль уже на складі, не замовляти ще
    p.intercept.fighters[1].status = 'погоня';
    partyBotScienceStep(p, pol);
    expect(p.workshop.queue).toEqual([]);
    p.workshop.store['gun-module'] = 0;
    p.intercept.fighters[1].gunModule = true;
    partyBotScienceStep(p, pol);
    expect(p.workshop.queue).toEqual([]);
  });

  it('політика лише з interceptorsUpTo — крок науки не виходить раніше і купує', () => {
    const p = createParty(42, 'норма');
    p.econ.money = 5000;
    partyBotScienceStep(p, { ...DEFAULT_PARTY_POLICY, interceptorsUpTo: 2 });
    expect(p.workshop.queue.map((o) => o.id)).toEqual(['interceptor']);
  });

  it('той, хто вийшов із бою цим кроком (відступ), не злітає тим самим кроком на вільну ціль', () => {
    const p = createParty(42, 'норма');
    p.geo.probes = [probe('a', 8, 4), probe('b', 10, 4)];
    partyBotInterceptStep(p, BALANCED_POLICY); // погоня на «a»
    const ic = p.intercept;
    ic.fighters[0].status = 'бій';
    ic.activeProbeId = 'a';
    const retreat = { ...BALANCED_POLICY, chooseRange: () => 'відступ' as unknown as 'далека' };
    partyBotInterceptStep(p, retreat);
    expect([ic.fighters[0].status, ic.fighters[0].targetId]).toEqual(['на базі', null]);
    expect(ic.log.filter((e) => e.type === 'intercept_start')).toHaveLength(1);
    partyBotInterceptStep(p, BALANCED_POLICY); // наступним кроком — так
    expect(ic.fighters[0].status).toBe('погоня');
  });
});

describe('п19.6: повітряний бій бота — до кінця, поки час стоїть (рішення власника «А. Бій як у грі»)', () => {
  function engaged(): Party {
    const p = createParty(42, 'норма');
    p.geo.probes = [probe('a', 8, 4)];
    partyBotInterceptStep(p, BALANCED_POLICY);
    const ic = p.intercept;
    Object.assign(ic.fighters[0], { status: 'бій', pos: { x: 8, y: 4 } });
    ic.activeProbeId = 'a';
    return p;
  }

  it('бій, що почався, бот доводить до кінця одним викликом; без бою — нуль раундів', () => {
    const p = engaged();
    const rounds = partyBotAirBattle(p, BALANCED_POLICY);
    expect(rounds).toBeGreaterThan(0);
    expect(p.intercept.log.filter((e) => e.type === 'intercept_round')).toHaveLength(rounds);
    expect(p.intercept.fighters[0].status).not.toBe('бій');
    expect(p.intercept.activeProbeId).toBeNull();
    expect(partyBotAirBattle(p, BALANCED_POLICY)).toBe(0);
  });

  it('зонд бою зник (бот виграв на ньому місію) — бій переривається «probe_lost», а не застрягає', () => {
    const p = engaged();
    p.geo.probes = [];
    partyBotInterceptStep(p, BALANCED_POLICY);
    const last = p.intercept.log[p.intercept.log.length - 2];
    expect(last).toMatchObject({ type: 'intercept_aborted', probeId: 'a', reason: 'probe_lost' });
    expect(p.intercept.fighters[0].status).toBe('на базі');
    const q = engaged();
    q.geo.probes = [];
    expect(partyBotAirBattle(q, BALANCED_POLICY)).toBe(1);
    expect(q.intercept.fighters[0].status).toBe('на базі');
  });

  it('запобіжник: бій без влучань — не довше AIR_BATTLE_MAX_ROUNDS раундів за виклик', () => {
    const p = engaged();
    p.intercept.rng = () => 0.999; // ніхто не влучає
    expect(partyBotAirBattle(p, BALANCED_POLICY)).toBe(AIR_BATTLE_MAX_ROUNDS);
    expect(p.intercept.fighters[0].status).toBe('бій');
  });
});

describe('п19.6: повні партії політики кампанії з купівлею', () => {
  // п20.2 (укриття і низькі перешкоди, ADR-0166): сід 6 — 24 погоні з 56, перемога на 43-й (було 22 з 53, 41-ша)
  // п20.3 (ШІ ворогів з укриттям, ADR-0167; бот кампанії в дозорі, з місця не йде): 21 погоня з 50, перемога на 38-й у другому фіналі
  // п20.6 (бот зі зброєю, ADR-0170): сід 6 купує в «Промзона» — сід 10: «Порт», 13 погонь з 50, перемога на 42-й у першому фіналі
  // п22.2 (гілки «Сержанта» й «Ветерана» в бота, ADR-0183): 12 погонь з 49, перемога — та сама 42-га
  // п22.6 (виводки й чемпіони, ADR-0188): 9 погонь з 33, перемога на 27-й з першої спроби
  // п22.8 (бот з «Тактичною мережею» і казаном, ADR-0190): 9 погонь з 41, перемога на 36-й з першої спроби
  // п23.2 (сенсор ангара і бонуси довіри, ADR-0193): 32 погоні з 91, перемога на 53-й з першої спроби
  // п23.3 (ADR-0194): мапи місій за районом — 91 і 62 → 89 і 61, другим — 32 → 31
  // п25.6 (бот будує базу, ADR-0212): 125 погонь, другим — 50, перемога на 71-й у третьому фіналі
  // п26.2 (новий ШІ ворога, ADR-0214): ті самі погоні й доба, перемога — у другому фіналі
  // п26.4 (висадка за сідом, засідки, підкріплення, особливості мап; ADR-0216): 115 погонь, другим — 46, перемога на 67-й у першому
  // п26.6 (фланг лише з укриття на «нормі», ADR-0218): 89 погонь, другим — 31, перемога на 52-й у першому
  // п27.2 (вибір бота в сюжетних картках, ADR-0221): 113 погонь, другим — 43, перемога на 68-й у першому
  // п29.2 (рій і підривник, ADR-0236): 108 погонь, другим — 40, перемога на 64-й у першому
  // п30.3 (доктрина, покровитель, угоди — ADR-0248): 117 погонь, другим — 46, перемога на 68-й у першому
  // п37.3 (модулі, «Гейзер», шашка бота — ADR-0273): 125 погонь, другим — 51, перемога на 72-й у першому
  // п59.2 (пілоти й бронеплити бота, ADR-0314): 106 погонь, другим — 38, збито 91, перемога на 69-й у першому
  // п66.5 («Тир» I у плані бази бота, ADR-0327): 105 погонь, другим — 37, збито 90, перемога на 68-й у першому
  // п67.5 (третя машина, щогла й форсаж бота — ADR-0329): 107 погонь, другим — 36, збито 99, перемога — та сама 68-ма
  // п69.4 (ланка бота, третя машина — у вузол до №1, ADR-0332): 107 погонь, другим — 31, ланкою — 58; збито 99, перемога на 68-й
  // п70.3 (Ткач і «Ретранслятор», ADR-0333): 109 погонь, другим — 33, ланкою — 58; збито 101, перемога на 69-й
  // п73.5 (бот бере «Рунника», ADR-0340): 110 погонь, другим — 33, ланкою — 59; збито 101, перемога — та сама 69-та
  // п75.6 (вироби зі здобичі, ADR-0352): 109 погонь, другим — 33, ланкою — 58; збито 101, перемога — та сама 69-та
  // п82.5 (бот замовляє й видає «Жайвора», ADR-0366): 110 погонь, другим — 33, ланкою — 59; збито 102, перемога — та сама 69-та
  // #1384 («Грім» штурмовикові в бота, ADR-0374 п. 6): 109 погонь, другим — 33, ланкою — 58; збито 101, перемога — та сама 69-та
  it('сід 10 «норма»: другий — у «Порту», третій — у вузлі до №1, 33 погоні другим зі 109; перемога на 69-й', () => {
    let last: Readonly<Party> | null = null;
    let chosen = 0; // п68.4 (ADR-0331 кандидатне 3): бот дії вибору навички не виконує — поле skills порожнє весь час
    const r = simulateParty(10, 'норма', {
      policy: CAMPAIGN_POLICY,
      onTick: (p) => {
        last = p;
        chosen += p.intercept.fighters.filter((f) => f.pilot.skills !== undefined).length;
      },
    });
    expect([r.outcome, r.endDay, r.gateAttempts, r.launches, r.shotDown]).toEqual(['перемога', 69, 1, 109, 101]); // п82.5 — 69-та, 110 і 102; п75.6 — 69-та, 109 і 101; п73.5 — 69-та, 110 і 101; п70.3 — 69-та, 109 і 101; п69.4 — 68-ма, 107 і 99; п67.5 — 68-ма, 107 і 99; п66.5 — 68-ма, 105 і 90; п59.2 — 69-та, 106 і 91; п37.3 — 72-га, 125 і 83; п30.3 — 68-ма, 117 і 80; п29.11 (бот з новим спорядженням, ADR-0245) — 63-тя, 106 і 74; п29.9 (важка броня) — 63-тя, 1 спроба, 106 і 73; п29.2 — 64-та, 1 спроба, 108 і 75; п27.2 — 68-ма, 1 спроба, 113 і 78; п26.6 — 52-га, 1 спроба, 89 і 61; п26.4 — 67-ма, 1 спроба, 115 і 77; п26.2 — 71-ша, 2 спроби, 125 і 82; п25.6 — 3; п23.3 — 53-тя, 1 спроба, 89 і 61; п22.8 — 36-та, 41 і 33; п22.6 — 27-ма, 33 і 28; п22.5 (ADR-0187): 29-та, 4 спроби, 37 і 32; до п22.5 — 42-га, 1 спроба, 49 і 36
    const fin = last as unknown as Party;
    expect(fin.intercept.fighters.map((f) => f.id + ':' + f.region)).toEqual(['1:north', '2:west', '3:north']); // п69.4: третя — у вузлі до №1; п67.5: третя — теж «Порт» (найнижча довіра)
    // п68.4 (ADR-0331 п. 3, кандидатне 4): навичок бот не обирає — діють типові; наставництво спрацьовує — п69.4: №3 у вузлі
    // з Асом №1 має досвід 26 + 4 (п68.4: у «Порту» з Асом №2 — 6 + 3)
    expect(chosen).toBe(0);
    expect(fin.intercept.fighters.map((f) => [f.pilot.downed, f.pilot.mentored])).toEqual([
      [46, undefined],
      [29, undefined],
      [26, 4], // #1384: 26; п82.5: 27
    ]);
    const log = fin.intercept.log.filter((e) => e.type === 'intercept_start');
    const starts = log.map((e) => e.fighter ?? 1);
    expect(log.filter((e) => e.wing !== undefined).length).toBe(58); // #1384: 58; п82.5: 59; п75.6: 58; п73.5: 59; п69.4: 58 — ланкою
    expect([starts.length, starts.filter((id) => id === 2).length]).toEqual([109, 33]); // #1384: 109 і 33; п82.5: 110 і 33; п75.6: 109 і 33; п73.5: 110 і 33; п70.3: 109 і 33; п69.4: 107 і 31; п67.5: 107 і 36; п66.5: 105 і 37; п59.2: 106 і 38; п37.3: 125 і 51; п30.3: 117 і 46; п29.11: 106 і 39; п29.9: 106 і 38 (п29.2 — 108 і 40)
    expect(fin.intercept.fighters.every((f) => f.status !== 'бій')).toBe(true); // бій не переживає тік
  }, 30_000);

  it('без купівлі (interceptorsUpTo 1) — сід 7 байт-у-байт як політика без поля; бій до кінця — 40 погонь, 39 збито', () => {
    const a = simulateParty(7, 'норма', { policy: { ...CAMPAIGN_POLICY, interceptorsUpTo: 1 } });
    const b = simulateParty(7, 'норма', { policy: { ...CAMPAIGN_POLICY, interceptorsUpTo: undefined } });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    // до п19.6 — 3 і 1: перехоплювач застрягав у «бою»; п20.2 — 41 і 31 → 38 і 29; п20.3 (ШІ ворогів з укриттям) — 43 і 33;
    // п20.6 (бот зі зброєю, ADR-0170) — 39 і 31; п22.5 (дослідники за рівнем, партія коротша, ADR-0187) — 25 і 20;
    // п22.6 (виводки й чемпіони, ADR-0188) — 32 і 24; п22.8 (бот з «Тактичною мережею» і казаном, ADR-0190) — 27 і 21;
    // п23.2 (сенсор і бонуси довіри, ADR-0193) — 27 і 22; п26.2 (новий ШІ ворога, ADR-0214) — 38 і 31;
    // п26.4 (ситуації бою, ADR-0216) — 39 і 31; п26.6 (фланг лише з укриття на «нормі», ADR-0218) — 35 і 28;
    // п27.2 (вибір бота в сюжетних картках, ADR-0221) — 26 і 23; п29.2 (рій і підривник, ADR-0236) — 30 і 26;
    // п29.3 (привид і заклинач, ADR-0237) — 26 і 23; п29.9 (важка броня замість «Композитної», ADR-0243) — 31 і 27;
    // п29.11 (бот з новим спорядженням, ADR-0245) — 31 і 26; п30.3 (доктрина, покровитель, угоди, ADR-0248) — 32 і 26;
    // п59.2 (звання пілота й бронеплити, ADR-0314) — 30 і 30: досвідчений пілот збиває кожен перехоплений зонд;
    // п66.5 («Тир» I у плані бази бота, ADR-0327) — 31 і 31; п67.5 (форсаж на машині «Шпилів», ADR-0329) — 30 і 30;
    // п70.3 (Ткач і «Ретранслятор», ADR-0333) — 40 і 39
    expect([a.launches, a.shotDown]).toEqual([40, 39]);
  }, 30_000);
});
