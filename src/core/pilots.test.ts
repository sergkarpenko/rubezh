// src/core/pilots.test.ts
// п59.2 (ADR-0314 п. 1–4, 10–12, 15–19; EARS 1–3а, 5): пілот перехоплювача — позивний, збиті, звання й бонуси
// повітряного бою; модуль «Бронеплити»; сейв v9 і пілоти-курсанти старих сейвів; бот ставить бронеплити.

import { describe, expect, it } from 'vitest';
import type { RNG } from './combat';
import { CALLSIGNS, PILOT_CALLSIGN_POOL, newCareer } from './career';
import { createEconomy } from './economy';
import { createGeoGame, type GeoState, type Probe } from './geo';
import {
  ARMOR_PLATES_HP,
  FIGHTER_MAX_HP,
  FIGHTER_REPAIR_COST,
  FIGHTER_REPAIR_TICKS,
  PILOT_RANK_THRESHOLDS,
  RANGE_PROFILES,
  addFighter,
  assignFighter,
  createIntercept,
  fighterMaxHp,
  interceptRound,
  interceptTick,
  pilotCallsign,
  pilotNextThreshold,
  pilotOdds,
  pilotRank,
  repairTick,
  startIntercept,
  startRepair,
  type InterceptRange,
  type InterceptState,
  type PilotSkill,
} from './intercept';
import { CAMPAIGN_POLICY, partyBotScienceStep, simulateParty } from './party-bot';
import { createParty, deserializeParty, SAVE_VERSION, SAVE_VERSION_V8, serializeParty } from './save';
import { WORKSHOP_CATALOG, equipItem, installArmorPlates, itemUnlocked, orderItem, removeArmorPlates, createWorkshop } from './workshop';

function probeAt(geo: GeoState, id = 'u1', kind: Probe['kind'] = 'розвідник'): Probe {
  const p: Probe = { id, kind, detected: true, status: 'летить', landedTicksLeft: 8, pos: { ...geo.base }, target: { x: 0, y: 0 } };
  geo.probes.push(p);
  return p;
}

// Бій першого перехоплювача із зондом на клітинці вузла: погоня — і бій з того самого тіку.
function engaged(rng?: RNG, kind: Probe['kind'] = 'розвідник'): { ic: InterceptState; geo: GeoState } {
  const geo = createGeoGame({ seed: 1, spawnChance: 0 });
  const ic = createIntercept({ seed: 5, ...(rng ? { rng } : {}) });
  probeAt(geo, 'u1', kind);
  startIntercept(ic, geo, 'u1');
  interceptTick(ic, geo);
  expect(ic.fighters[0].status).toBe('бій');
  return { ic, geo };
}

// rng, що рахує виклики й повертає задані значення по колу.
function counted(values: number[]): RNG & { calls: number } {
  const f = (() => {
    const v = values[f.calls % values.length];
    f.calls += 1;
    return v;
  }) as RNG & { calls: number };
  f.calls = 0;
  return f;
}

describe('п59.2: звання пілота (ADR-0314 п. 1, EARS 1)', () => {
  it('пороги 3 / 8 / 15 збитих; «збито N / M» — до наступного звання, на «Легенді» — без M', () => {
    expect(PILOT_RANK_THRESHOLDS).toEqual([0, 3, 8, 15]);
    expect([0, 2, 3, 7, 8, 14, 15, 40].map(pilotRank)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect([0, 3, 8, 14, 15].map(pilotNextThreshold)).toEqual([3, 8, 15, 15, null]);
  });

  it('збитий зонд — +1 пілотові, що збив; звання росте за порогом', () => {
    const { ic, geo } = engaged(() => 0); // усі влучають, урон — мінімальний
    ic.fighters[0].pilot.downed = 2;
    while (ic.fighters[0].status === 'бій') interceptRound(ic, geo, 'впритул');
    expect(ic.log.some((e) => e.type === 'probe_shot_down')).toBe(true);
    expect(ic.fighters[0].pilot.downed).toBe(3);
    expect(pilotRank(ic.fighters[0].pilot.downed)).toBe(1);
  });

  it('відступ, переривання й поразка машини збитих не додають', () => {
    const a = engaged(() => 0.99);
    interceptRound(a.ic, a.geo, 'відступ');
    expect(a.ic.fighters[0].pilot.downed).toBe(0);
    const b = engaged(counted([0.99, 0, 0.99])); // зонд влучає щораунду — машина виходить з ладу
    while (b.ic.fighters[0].status === 'бій') interceptRound(b.ic, b.geo, 'впритул');
    expect(b.ic.fighters[0].hp).toBe(0);
    expect(b.ic.fighters[0].pilot.downed).toBe(0);
  });
});

// Типові навички за званням (ADR-0331 п. 2): без вибору — як готові бонуси v1.3.0.
const BY_RANK: readonly (readonly PilotSkill[])[] = [[], ['accuracy'], ['accuracy', 'evasion'], ['accuracy', 'evasion', 'strike']];

describe('п59.2: бонуси звання в повітряному бою (ADR-0314 п. 2, 15, EARS 2)', () => {
  it('★ — +10 пп влучання (не вище 100 %), ★★ — зонд −10 пп (не нижче 5 %), ★★★ — +1 урону', () => {
    const p = RANGE_PROFILES['впритул'];
    expect(pilotOdds(p, BY_RANK[0])).toEqual({ fighterHitChance: p.fighterHitChance, probeHitChance: p.probeHitChance, damageBonus: 0 });
    expect(pilotOdds(p, BY_RANK[1]).fighterHitChance).toBeCloseTo(p.fighterHitChance + 0.1);
    expect(pilotOdds(p, BY_RANK[1]).probeHitChance).toBe(p.probeHitChance);
    expect(pilotOdds(p, BY_RANK[2]).probeHitChance).toBeCloseTo(p.probeHitChance - 0.1);
    expect(pilotOdds(p, BY_RANK[3])).toMatchObject({ damageBonus: 1 });
    expect(pilotOdds({ ...p, fighterHitChance: 0.95 }, BY_RANK[1]).fighterHitChance).toBe(1);
    expect(pilotOdds({ ...p, probeHitChance: 0.1 }, BY_RANK[2]).probeHitChance).toBe(0.05); // «далека»: 10 % → 5 %, не 0
    expect(pilotOdds(RANGE_PROFILES['далека'], BY_RANK[3]).probeHitChance).toBe(0.05);
  });

  it('пороги порівняння: кидок між старим і новим порогом — влучання «Пілота», промах зонда в «Аса»', () => {
    const range: InterceptRange = 'середня'; // перехоплювач 45 %, зонд 30 %
    const roll = [0.5, 0.25, 0.0]; // перехоплювач 0,5 (<0,55 лише з ★), зонд 0,25 (<0,30, але не <0,20 з ★★), урон
    const cadet = engaged(counted(roll));
    interceptRound(cadet.ic, cadet.geo, range);
    const legend = engaged(counted(roll));
    legend.ic.fighters[0].pilot.downed = 15;
    interceptRound(legend.ic, legend.geo, range);
    const last = (ic: InterceptState) => ic.log.filter((e) => e.type === 'intercept_round').at(-1)!;
    expect(last(cadet.ic)).toMatchObject({ fighterHit: false, fighterDamage: 0, probeHit: true });
    expect(last(legend.ic)).toMatchObject({ fighterHit: true, fighterDamage: 2, probeHit: false, probeDamage: 0 }); // 1 + ★★★
  });

  it('кидків стільки ж і в тому самому порядку — звання змінює лише пороги й доданок', () => {
    const rolls = [0.3, 0.6, 0.4, 0.1, 0.7, 0.2];
    for (const downed of [0, 3, 8, 15]) {
      const rng = counted(rolls);
      const { ic, geo } = engaged(rng);
      ic.fighters[0].pilot.downed = downed;
      interceptRound(ic, geo, 'впритул');
      const r = ic.log.filter((e) => e.type === 'intercept_round').at(-1)!;
      const expected = 2 + (r.type === 'intercept_round' && r.fighterHit ? 1 : 0) + (r.type === 'intercept_round' && r.probeHit ? 1 : 0);
      expect(rng.calls, 'збитих ' + downed).toBe(expected);
    }
  });

  it('той самий сід і дії — той самий лог партії (EARS 2а)', () => {
    const run = (): string => {
      let s = '';
      simulateParty(7, 'норма', { policy: CAMPAIGN_POLICY, maxDays: 12, onTick: (p) => (s = serializeParty(p as never)) });
      return s;
    };
    const a = run();
    expect(run()).toBe(a);
    expect((JSON.parse(a).state.intercept.fighters as { pilot: { downed: number } }[]).some((f) => f.pilot.downed > 0)).toBe(true);
  }, 30_000);
});

describe('п59.2: пілот при машині (ADR-0314 п. 3, 19, EARS 3а)', () => {
  it('позивний — від сіду й id машини, без rng; три машини — три різні позивні з хвоста пулу, не з позивних найму', () => {
    const ic = createIntercept(42);
    const before = (ic.rng as RNG & { state: number }).state;
    expect(ic.fighters[0].pilot).toEqual({ callsign: pilotCallsign(42, 1), downed: 0 });
    expect((ic.rng as RNG & { state: number }).state).toBe(before);
    for (const seed of [1, 2, 7, 42, 1234567, 0xffffffff]) {
      const names = [1, 2, 3].map((id) => pilotCallsign(seed, id));
      expect(new Set(names).size).toBe(3);
      for (const n of names) expect(CALLSIGNS.indexOf(n)).toBeGreaterThanOrEqual(CALLSIGNS.length - PILOT_CALLSIGN_POOL);
      expect(
        // аудит PR #1010: і після 54-го найму (бот наймає до ≈ 330) — бійці хвоста пулу не беруть, понад коло — з номером
        names.some((n) => Array.from({ length: 400 }, (_, i) => newCareer(i).callsign).includes(n))
      ).toBe(false);
    }
    expect(new Set([1, 2, 3, 4, 5, 6].map((seed) => pilotCallsign(seed, 1))).size).toBeGreaterThan(1); // сід змінює позивний
  });

  it('перебазування й ремонт лишають того самого пілота; нова машина — новий Курсант', () => {
    const geo = createGeoGame({ seed: 1, spawnChance: 0 });
    const ic = createIntercept(9);
    ic.fighters[0].pilot.downed = 9;
    assignFighter(ic, geo, 1, 'west');
    expect(ic.fighters[0].pilot).toEqual({ callsign: pilotCallsign(9, 1), downed: 9 });
    ic.fighters[0].hp = 1;
    startRepair(ic, geo, createEconomy());
    for (let i = 0; i < FIGHTER_REPAIR_TICKS; i++) repairTick(ic, geo);
    expect(ic.fighters[0]).toMatchObject({ hp: FIGHTER_MAX_HP, pilot: { downed: 9 } });
    const f = addFighter(ic, geo, 'east');
    expect(f.pilot).toEqual({ callsign: pilotCallsign(9, 2), downed: 0 });
  });
});

describe('п59.2: «Бронеплити» (ADR-0314 п. 4, 17, EARS 5)', () => {
  it('виріб «Кузні» за протоколом броні: 80 кр., 32 тіки; на оперативника — ні', () => {
    expect(WORKSHOP_CATALOG['armor-plates']).toEqual({ name: 'Бронеплити', cost: 80, ticks: 32, unlockedBy: 'armor' });
    expect(itemUnlocked({ completed: [] }, 'armor-plates')).toBe(false);
    expect(itemUnlocked({ completed: ['armor'] }, 'armor-plates')).toBe(true);
    const p = createParty(1);
    expect(() => orderItem(p.econ, p.workshop, p.research, 'armor-plates')).toThrow();
    p.research.completed.push('armor');
    orderItem(p.econ, p.workshop, p.research, 'armor-plates');
    expect(p.workshop.queue.at(-1)?.id).toBe('armor-plates');
    p.workshop.store['armor-plates'] = 1;
    expect(() => equipItem(p.workshop, p.roster.soldiers[0], 'armor-plates')).toThrow('модуль перехоплювача');
  });

  it('встановлення — +2 і до найбільшого, і до поточного HP; зняття — HP 4; ремонт — до 6 за ту саму ціну й час; п59.3 (ADR-0315): лише на цілій машині', () => {
    const geo = createGeoGame({ seed: 1, spawnChance: 0 });
    const ic = createIntercept(3);
    const ws = createWorkshop();
    const f = ic.fighters[0];
    expect(() => installArmorPlates(ws, ic)).toThrow('Бронеплити');
    ws.store['armor-plates'] = 1;
    f.hp = 3;
    expect(() => installArmorPlates(ws, ic)).toThrow('спершу ремонт'); // п59.3 (ADR-0315): пошкоджена — ні
    expect([f.armorPlates, f.hp, ws.store['armor-plates']]).toEqual([undefined, 3, 1]);
    f.hp = FIGHTER_MAX_HP;
    installArmorPlates(ws, ic);
    expect([f.armorPlates, f.hp, fighterMaxHp(f), ws.store['armor-plates']]).toEqual([true, FIGHTER_MAX_HP + ARMOR_PLATES_HP, 6, 0]);
    expect(() => installArmorPlates(ws, ic)).toThrow('вже встановлено');
    f.hp = 3;
    expect(() => removeArmorPlates(ws, ic)).toThrow('спершу ремонт'); // зняти й поставити — не безкоштовний ремонт
    expect([f.armorPlates, f.hp, ws.store['armor-plates']]).toEqual([true, 3, 0]); // стан без змін (ADR-0315 EARS 1)
    const econ = createEconomy();
    const money = econ.money;
    startRepair(ic, geo, econ);
    expect([money - econ.money, f.repairTicksLeft]).toEqual([FIGHTER_REPAIR_COST, FIGHTER_REPAIR_TICKS]);
    expect(() => removeArmorPlates(ws, ic)).toThrow('у польоті');
    for (let i = 0; i < FIGHTER_REPAIR_TICKS; i++) repairTick(ic, geo);
    expect(f.hp).toBe(6);
    removeArmorPlates(ws, ic);
    expect([f.armorPlates, f.hp, fighterMaxHp(f), ws.store['armor-plates']]).toEqual([undefined, FIGHTER_MAX_HP, 4, 1]);
    expect(() => removeArmorPlates(ws, ic)).toThrow('не встановлено');
    expect(ws.log.map((e) => e.type)).toEqual(['armor_plates_installed', 'armor_plates_removed']);
  });

  it('з бронеплитами погоня — лише з HP 6 (повний — найбільше машини)', () => {
    const geo = createGeoGame({ seed: 1, spawnChance: 0 });
    const ic = createIntercept(3);
    const ws = createWorkshop();
    ws.store['armor-plates'] = 1;
    installArmorPlates(ws, ic);
    ic.fighters[0].hp = 4; // 4 з 6
    probeAt(geo);
    expect(() => startIntercept(ic, geo, 'u1')).toThrow('пошкоджений');
    ic.fighters[0].hp = 6;
    startIntercept(ic, geo, 'u1');
    expect(ic.fighters[0].status).toBe('погоня');
  });

  it('бот кампанії замовляє бронеплити і ставить їх на машину в ангарі', () => {
    // п67.5 (ADR-0329 п. 6): після плит — лише модулі слота «система»
    expect(CAMPAIGN_POLICY.workshopOrders.slice(-3)).toEqual(['armor-plates', 'sensor-mast', 'afterburner']);
    const p = createParty(2);
    p.research.completed.push('armor');
    p.econ.money = 5000;
    const orders = { ...CAMPAIGN_POLICY, workshopOrders: ['armor-plates' as const], projects: [], scientistsUpTo: 0, robot: undefined };
    partyBotScienceStep(p, orders);
    expect(p.workshop.queue.map((o) => o.id)).toEqual(['armor-plates']);
    p.workshop.queue = [];
    p.workshop.store['armor-plates'] = 1;
    partyBotScienceStep(p, orders);
    expect(p.intercept.fighters[0]).toMatchObject({ armorPlates: true, hp: 6 });
    expect(p.workshop.queue.some((o) => o.id === 'armor-plates')).toBe(false); // на машині вже стоять — дефіциту немає
  });
});

describe('п59.2: сейв v9 (ADR-0314 п. 10, 18, EARS 3)', () => {
  it('пілот і бронеплити переживають save → load → save байт-у-байт', () => {
    const p = createParty(11);
    p.intercept.fighters[0].pilot.downed = 8;
    p.workshop.store['armor-plates'] = 1;
    installArmorPlates(p.workshop, p.intercept);
    const json = serializeParty(p, 'T');
    expect(JSON.parse(json).version).toBe(SAVE_VERSION);
    const q = deserializeParty(json);
    expect(q.intercept.fighters[0]).toMatchObject({ armorPlates: true, hp: 6, pilot: { callsign: pilotCallsign(11, 1), downed: 8 } });
    expect(serializeParty(q, 'T')).toBe(json);
    const geo = q.geo;
    expect(addFighter(q.intercept, geo, 'east').pilot.callsign).toBe(pilotCallsign(11, 2)); // сід — з сейва
  });

  it('сейв v8 — перехоплювачі з пілотами-курсантами без збитих; бронеплит і HP понад 4 у v8 не буває', () => {
    const p = createParty(11);
    const geo = p.geo;
    addFighter(p.intercept, geo, 'west');
    const d = JSON.parse(serializeParty(p, 'T'));
    d.version = SAVE_VERSION_V8;
    for (const f of d.state.intercept.fighters) delete f.pilot;
    const q = deserializeParty(JSON.stringify(d));
    expect(q.intercept.fighters.map((f) => f.pilot)).toEqual([
      { callsign: pilotCallsign(11, 1), downed: 0 },
      { callsign: pilotCallsign(11, 2), downed: 0 },
    ]);
    d.state.intercept.fighters[0].armorPlates = true;
    d.state.intercept.fighters[0].hp = 6;
    expect(() => deserializeParty(JSON.stringify(d))).toThrow('перехоплення');
  });

  it('пошкоджений пілот чи бронеплити — відмова «перехоплення»', () => {
    const ok = JSON.parse(serializeParty(createParty(11), 'T'));
    const spoils: ((f: Record<string, unknown>) => void)[] = [
      (f) => delete f.pilot,
      (f) => (f.pilot = { callsign: '', downed: 0 }),
      (f) => (f.pilot = { callsign: 'Сапсан', downed: -1 }),
      (f) => (f.pilot = { callsign: 'Сапсан', downed: 1.5 }),
      (f) => (f.pilot = null),
      (f) => (f.armorPlates = 'так'),
      (f) => (f.armorPlates = false),
      (f) => (f.hp = 5), // HP понад 4 без бронеплит
      (f) => ((f.armorPlates = true), (f.hp = 7)),
    ];
    for (const spoil of spoils) {
      const d = structuredClone(ok);
      spoil(d.state.intercept.fighters[0]);
      expect(() => deserializeParty(JSON.stringify(d))).toThrow('Пошкоджені дані збереження: перехоплення');
    }
  });

  // аудит PR #1010: v8 іде без checkSource — міграція не падає TypeError, а відмова та сама, що й до v9
  it('зіпсоване перехоплення сейва v8 — відмова «перехоплення», не TypeError', () => {
    const ok = JSON.parse(serializeParty(createParty(11), 'T'));
    ok.version = SAVE_VERSION_V8;
    for (const f of ok.state.intercept.fighters) delete f.pilot;
    const spoils: ((d: { state: { intercept: Record<string, unknown> | null } }) => void)[] = [
      (d) => (d.state.intercept = null),
      (d) => (d.state.intercept!.fighters = [null]),
      (d) => (d.state.intercept!.fighters = 'x'),
      (d) => (d.state.intercept!.fighters = 5),
      (d) => (delete d.state.intercept!.fighters, (d.state.intercept!.fighter = null)),
    ];
    for (const spoil of spoils) {
      const d = structuredClone(ok);
      spoil(d);
      expect(() => deserializeParty(JSON.stringify(d))).toThrow('Пошкоджені дані збереження: перехоплення');
    }
  });
});
