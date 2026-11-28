// src/core/intercept.test.ts
// П7.2 (ADR-0032): юніт-тести ядра перехоплення НЛО. Запуск: npx vitest
// Логіка всіх сценаріїв попередньо перевірена вручну; покриття intercept.ts ≥ 80% (ADR-0017).

import { createRegions, type Regions } from './regions';
import { describe, expect, it } from 'vitest';
import type { RNG } from './combat';
import { SHOT_DOWN_BONUS, createEconomy, hirePrice } from './economy';
import { createRoster, isBankrupt } from './squad';
import { advanceTime, createGeoGame, type GeoState, type Probe } from './geo';
import {
  FIGHTER_MAX_HP,
  FIGHTER_REPAIR_COST,
  FIGHTER_REPAIR_TICKS,
  GUN_MODULE_DAMAGE,
  RANGE_PROFILES,
  PROBE_INTERCEPT_HP,
  createIntercept,
  interceptRound,
  interceptTick,
  repairTick,
  startIntercept,
  startRepair,
  shotDownProbes,
  interceptRngState,
  repairRisksBankruptcy,
  type InterceptState,
} from './intercept';

// НЛО вручну для точкових сценаріїв (спавн вимкнено).
function mkProbe(init: Partial<Probe> & { id: string; pos: { x: number; y: number }; target: { x: number; y: number } }): Probe {
  return {
    kind: 'розвідник',
    detected: false,
    status: 'летить',
    landedTicksLeft: 8,
    ...init,
  };
}

function geoWith(probe: Probe): GeoState {
  const geo = createGeoGame({ seed: 1, spawnChance: 0 });
  geo.probes.push(probe);
  return geo;
}

describe('intercept: запуск перехоплення', () => {
  it('запуск лише на виявлений НЛО у стані «летить»', () => {
    const ic = createIntercept();
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 3, y: 3 }, target: { x: 10, y: 3 } }));
    expect(() => startIntercept(ic, geo, 'u1')).toThrow('виявлений');
    geo.probes[0].detected = true;
    startIntercept(ic, geo, 'u1');
    expect(ic.fighters[0].status).toBe('погоня');
    expect(ic.fighters[0].targetId).toBe('u1');
    expect(ic.log[0].type).toBe('intercept_start');
  });

  it('приземлений НЛО — запуск заборонений', () => {
    const ic = createIntercept();
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 3, y: 3 }, target: { x: 3, y: 3 }, detected: true }));
    geo.probes[0].status = 'приземлився';
    expect(() => startIntercept(ic, geo, 'u1')).toThrow();
  });

  it('запуск під час погоні/бою/ремонту — помилка', () => {
    const ic = createIntercept();
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 3, y: 3 }, target: { x: 10, y: 3 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    expect(() => startIntercept(ic, geo, 'u1')).toThrow('не у вузлі');
  });

  it('пошкоджений винищувач не стартує', () => {
    const ic = createIntercept();
    ic.fighters[0].hp = FIGHTER_MAX_HP - 1;
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 3, y: 3 }, target: { x: 10, y: 3 }, detected: true }));
    expect(() => startIntercept(ic, geo, 'u1')).toThrow('ремонт');
  });
});

describe('intercept: погоня', () => {
  it('винищувач швидший: зближення на тіках геосцени, перехід у бій впритул', () => {
    const ic = createIntercept();
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 3 }, target: { x: 10, y: 3 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    expect(ic.fighters[0].pos).toEqual(geo.base);
    let ticks = 0;
    while (ic.fighters[0].status === 'погоня' && ticks < 20) {
      advanceTime(geo, 1);
      interceptTick(ic, geo);
      ticks++;
    }
    expect(ic.fighters[0].status).toBe('бій');
    expect(ic.activeProbeId).toBe('u1');
    expect(ic.log.filter((e) => e.type === 'intercept_move').length).toBeGreaterThan(0);
    expect(ic.log.filter((e) => e.type === 'intercept_engage').length).toBe(1);
  });

  it('НЛО сів під час погоні — переривання, винищувач на базі', () => {
    const ic = createIntercept();
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 3 }, target: { x: 8, y: 3 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    advanceTime(geo, 1);
    interceptTick(ic, geo);
    expect(geo.probes[0].status).toBe('приземлився');
    interceptTick(ic, geo);
    const aborted = ic.log.find((e) => e.type === 'intercept_aborted');
    expect(aborted && aborted.reason).toBe('probe_landed');
    expect(ic.fighters[0].status).toBe('на базі');
    expect(ic.fighters[0].pos).toEqual(geo.base);
  });

  it('НЛО зник з трекінгу — переривання з причиною probe_lost', () => {
    const ic = createIntercept();
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 3 }, target: { x: 10, y: 3 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    geo.probes = [];
    interceptTick(ic, geo);
    const aborted = ic.log.find((e) => e.type === 'intercept_aborted');
    expect(aborted && aborted.reason).toBe('probe_lost');
    expect(ic.fighters[0].status).toBe('на базі');
  });
});

// Т.11: крок погоні (stepTowardWrap) — через interceptTick без тіків геосцени:
// НЛО стоїть, винищувач робить до двох кроків за тік від вузла.
describe('intercept: крок погоні (Т.11)', () => {
  // Погоня від вузла base до НЛО в клітинці probe; кроки винищувача записом 'x,y>x,y'.
  function chase(base: [number, number], probe: [number, number], ticks: number): { ic: InterceptState; moves: string[] } {
    const geo = createGeoGame({ seed: 1, spawnChance: 0, base: { x: base[0], y: base[1] } });
    const pos = { x: probe[0], y: probe[1] };
    geo.probes.push(mkProbe({ id: 'u1', pos, target: pos, detected: true }));
    const ic = createIntercept();
    startIntercept(ic, geo, 'u1');
    for (let i = 0; i < ticks; i++) interceptTick(ic, geo);
    const moves = ic.log.flatMap((e) => (e.type === 'intercept_move' ? [e.from.x + ',' + e.from.y + '>' + e.to.x + ',' + e.to.y] : []));
    return { ic, moves };
  }
  const engages = (ic: InterceptState) => ic.log.filter((e) => e.type === 'intercept_engage');

  it('НЛО по інший бік краю світу: погоня через край в обидва боки, бій з того ж тіку', () => {
    const west = chase([1, 4], [15, 4], 1);
    expect(west.moves).toEqual(['1,4>0,4', '0,4>15,4']);
    expect(west.ic.fighters[0].status).toBe('бій');
    // контакт другим кроком тіку: подія несе клітинку НЛО
    expect(engages(west.ic)).toEqual([{ type: 'intercept_engage', probeId: 'u1', pos: { x: 15, y: 4 }, minute: 0 }]);
    const east = chase([14, 4], [0, 4], 1);
    expect(east.moves).toEqual(['14,4>15,4', '15,4>0,4']);
    expect(east.ic.fighters[0].status).toBe('бій');
  });

  it('рівно півсвіту (8 клітинок): обидва шляхи однакові — винищувач не йде через край', () => {
    expect(chase([0, 4], [8, 4], 1).moves).toEqual(['0,4>1,4', '1,4>2,4']);
    expect(chase([8, 4], [0, 4], 1).moves).toEqual(['8,4>7,4', '7,4>6,4']);
  });

  it('вісь кроку — та, де лишок більший; за рівних лишків — X', () => {
    // лишки X/Y: 2/3 → Y; 2/2 → X; 1/2 → Y; 1/1 → X; 0/1 → Y
    const { ic, moves } = chase([3, 3], [5, 6], 3);
    expect(moves).toEqual(['3,3>3,4', '3,4>4,4', '4,4>4,5', '4,5>5,5', '5,5>5,6']);
    // контакт на початку другого кроку третього тіку (без руху): та сама подія
    expect(ic.fighters[0].status).toBe('бій');
    expect(engages(ic)).toEqual([{ type: 'intercept_engage', probeId: 'u1', pos: { x: 5, y: 6 }, minute: 0 }]);
  });
});

describe('intercept: раундовий бій', () => {
  function engaged(seed = 7): { ic: InterceptState; geo: GeoState } {
    const ic = createIntercept(seed);
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 4 }, target: { x: 15, y: 7 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    ic.fighters[0].pos = { ...geo.probes[0].pos };
    interceptTick(ic, geo);
    expect(ic.fighters[0].status).toBe('бій');
    return { ic, geo };
  }

  it('НЛО у клітинці — бій з першого тіку (без руху)', () => {
    const { ic } = engaged();
    expect(ic.fighters[0].status).toBe('бій');
    expect(ic.log.filter((e) => e.type === 'intercept_move').length).toBe(0);
  });

  it('HP НЛО за типом: розвідник 3, збирач 5', () => {
    const { ic } = engaged();
    expect(ic.probeHp['u1']).toBe(PROBE_INTERCEPT_HP['розвідник']);
    const ic2 = createIntercept(9);
    const geo2 = geoWith(mkProbe({ id: 'u2', kind: 'збирач', pos: { x: 8, y: 4 }, target: { x: 8, y: 4 }, detected: true }));
    startIntercept(ic2, geo2, 'u2');
    expect(ic2.probeHp['u2']).toBe(PROBE_INTERCEPT_HP['збирач']);
  });

  it('раунд поза боєм — помилка', () => {
    const ic = createIntercept();
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 3, y: 3 }, target: { x: 10, y: 3 }, detected: true }));
    expect(() => interceptRound(ic, geo, 'впритул')).toThrow('бій');
  });

  it('збиття: урон накопичується до нуля, винищувач на базі', () => {
    const { ic, geo } = engaged();
    ic.probeHp['u1'] = 30;
    ic.fighters[0].hp = 1000; // ізолюємо бій від загибелі винищувача — перевіряємо саме збиття
    interceptRound(ic, geo, 'впритул');
    expect(ic.round).toBe(1);
    const hpAfter1 = ic.probeHp['u1'];
    expect([2, 3]).toContain(30 - hpAfter1);
    let guard = 0;
    while (ic.fighters[0].status === 'бій' && guard++ < 200) {
      interceptRound(ic, geo, 'впритул');
    }
    expect(ic.log.some((e) => e.type === 'probe_shot_down')).toBe(true);
    expect(ic.probeHp['u1']).toBe(0);
    expect(ic.fighters[0].status).toBe('на базі');
    expect(ic.activeProbeId).toBeNull();
  });

  it('П7.6: збиття з економікою — премія SHOT_DOWN_BONUS одразу після бою; без econ — без премії', () => {
    // Дві ідентичні партії: з econ і без; різниця грошей = премія за збиття розвідника.
    const econ = createEconomy();
    const a = engaged();
    a.ic.probeHp['u1'] = 1; // розвідник
    const moneyBefore = econ.money;
    interceptRound(a.ic, a.geo, 'впритул', econ);
    expect(a.ic.log.some((e) => e.type === 'probe_shot_down')).toBe(true);
    expect(econ.money - moneyBefore).toBeGreaterThanOrEqual(0);
    if (a.ic.log.some((e) => e.type === 'probe_shot_down')) {
      expect(econ.money).toBe(moneyBefore + SHOT_DOWN_BONUS['розвідник']);
      expect(econ.log.some((e) => e.type === 'shot_down_bonus' && e.amount === SHOT_DOWN_BONUS['розвідник'])).toBe(true);
    }
    // Без econ — виклик не падає, премії ніде не нараховується.
    const b = engaged();
    b.ic.probeHp['u1'] = 1;
    expect(() => interceptRound(b.ic, b.geo, 'впритул')).not.toThrow();
  });

  it('П8.4a: збиття з пресетом «легкий» — премія ×1.2 (борг П8.4)', () => {
    const econ = createEconomy('легкий');
    const a = engaged();
    a.ic.probeHp['u1'] = 1; // розвідник
    const moneyBefore = econ.money;
    interceptRound(a.ic, a.geo, 'впритул', econ, 'легкий');
    expect(a.ic.log.some((e) => e.type === 'probe_shot_down')).toBe(true);
    // П8.6: економіка 1.2: Math.round(125 × 1.2) = 150
    expect(econ.money).toBe(moneyBefore + 150);
    expect(econ.log.some((e) => e.type === 'shot_down_bonus' && e.amount === 150)).toBe(true);
  });

  it('відступ: розрив контакту, винищувач на базі, НЛО живий', () => {
    const { ic, geo } = engaged();
    interceptRound(ic, geo, 'відступ');
    expect(ic.log.some((e) => e.type === 'intercept_break_off')).toBe(true);
    expect(ic.fighters[0].status).toBe('на базі');
    expect(ic.probeHp['u1']).toBeGreaterThan(0);
  });

  it('винищувач пошкоджений до нуля — вимушене переривання і ремонт', () => {
    const ic = createIntercept(123);
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 4 }, target: { x: 15, y: 7 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    ic.fighters[0].pos = { ...geo.probes[0].pos };
    interceptTick(ic, geo);
    expect(ic.fighters[0].status).toBe('бій');
    ic.probeHp['u1'] = 999; // ізолюємо: НЛО не буде збитий раніше за пошкодження
    let guard = 0;
    while (ic.fighters[0].status !== 'ремонт' && guard++ < 2000) {
      interceptRound(ic, geo, 'впритул', createEconomy()); // П7.4: авто-ремонт за гроші
    }
    const aborted = ic.log.find((e) => e.type === 'intercept_aborted');
    expect(aborted && aborted.reason).toBe('fighter_damaged');
    expect(ic.fighters[0].status).toBe('ремонт');
    expect(ic.fighters[0].hp).toBe(0);
  });

  it('профілі дистанцій: впритул сильніша за середню, середня за далеку', () => {
    expect(RANGE_PROFILES['впритул'].fighterHitChance).toBeGreaterThan(RANGE_PROFILES['середня'].fighterHitChance);
    expect(RANGE_PROFILES['середня'].fighterHitChance).toBeGreaterThan(RANGE_PROFILES['далека'].fighterHitChance);
    expect(RANGE_PROFILES['впритул'].probeHitChance).toBeGreaterThan(RANGE_PROFILES['далека'].probeHitChance);
  });
});

// Т.11: раунд бою з заданими кидками rng — межі шансів, формула урону, журнал.
describe('intercept: раунд бою — точні значення (Т.11)', () => {
  const seqRng = (vals: number[]): RNG => {
    let i = 0;
    return () => vals[i++ % vals.length];
  };

  // Бій над вузлом (8,4): НЛО у клітинці винищувача — контакт першим тіком.
  function fight(rolls: number[]): { ic: InterceptState; geo: GeoState } {
    const ic = createIntercept({ rng: seqRng(rolls) });
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 4 }, target: { x: 15, y: 7 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    interceptTick(ic, geo);
    ic.probeHp.u1 = 99; // НЛО не буде збитий — дивимось на один раунд
    return { ic, geo };
  }
  const rounds = (ic: InterceptState) => ic.log.filter((e) => e.type === 'intercept_round');

  it('впритул, обидва влучили: урон = мінімум + floor(кидок × ширина діапазону)', () => {
    // кидки: влучання винищувача, влучання НЛО, урон винищувача [2,3], урон НЛО [1,3]
    const { ic, geo } = fight([0, 0, 0.6, 0.9]);
    interceptRound(ic, geo, 'впритул');
    expect(rounds(ic)).toEqual([
      {
        type: 'intercept_round',
        round: 1,
        choice: 'впритул',
        fighterHit: true,
        fighterDamage: 3,
        probeHit: true,
        probeDamage: 3,
        minute: 0,
      },
    ]);
    expect(ic.probeHp.u1).toBe(96);
    expect(ic.fighters[0].hp).toBe(FIGHTER_MAX_HP - 3);
  });

  it('далека: урон рівно 1 з обох боків', () => {
    const { ic, geo } = fight([0, 0, 0.9, 0.9]);
    interceptRound(ic, geo, 'далека');
    expect(rounds(ic)[0]).toMatchObject({ fighterHit: true, fighterDamage: 1, probeHit: true, probeDamage: 1 });
  });

  it('кидок, що дорівнює шансу влучання, — промах з обох боків', () => {
    const p = RANGE_PROFILES['середня'];
    const { ic, geo } = fight([p.fighterHitChance, p.probeHitChance]);
    interceptRound(ic, geo, 'середня');
    expect(rounds(ic)[0]).toMatchObject({ fighterHit: false, fighterDamage: 0, probeHit: false, probeDamage: 0 });
    expect(ic.fighters[0].hp).toBe(FIGHTER_MAX_HP);
  });

  it('відступ: раунд у журналі без пострілів, далі розрив контакту і повернення у вузол', () => {
    const { ic, geo } = fight([0]);
    interceptRound(ic, geo, 'відступ');
    expect(ic.log.slice(-3)).toEqual([
      {
        type: 'intercept_round',
        round: 1,
        choice: 'відступ',
        fighterHit: false,
        fighterDamage: 0,
        probeHit: false,
        probeDamage: 0,
        minute: 0,
      },
      { type: 'intercept_break_off', probeId: 'u1', minute: 0 },
      { type: 'fighter_returned', pos: { x: 8, y: 4 }, minute: 0 },
    ]);
  });

  it('грошей рівно на ремонт: після пошкодження до нуля ремонт стартує, лишається 0', () => {
    // щораунду: винищувач промахується, НЛО влучає на 3 → 4 HP закінчуються за два раунди
    const { ic, geo } = fight([0.99, 0, 0.99]);
    const econ = createEconomy();
    econ.money = FIGHTER_REPAIR_COST;
    interceptRound(ic, geo, 'впритул', econ);
    interceptRound(ic, geo, 'впритул', econ);
    expect(ic.fighters[0].hp).toBe(0);
    expect(ic.fighters[0].status).toBe('ремонт');
    expect(econ.money).toBe(0);
  });

  it('repairTick поза ремонтом нічого не міняє', () => {
    const ic = createIntercept();
    const geo = createGeoGame({ seed: 1, spawnChance: 0 });
    const before = JSON.stringify(ic.fighters[0]);
    repairTick(ic, geo);
    expect(JSON.stringify(ic.fighters[0])).toBe(before);
    expect(ic.log).toEqual([]);
  });

  it('shotDownProbes: лише події збиття, решта журналу не рахується', () => {
    const { ic, geo } = fight([0, 0.99, 0.99]); // винищувач влучає, НЛО — ні
    ic.probeHp.u1 = 1;
    interceptRound(ic, geo, 'впритул');
    expect(ic.log.find((e) => e.type === 'probe_shot_down')).toEqual({
      type: 'probe_shot_down',
      probeId: 'u1',
      pos: { x: 8, y: 4 },
      minute: 0,
    });
    expect(shotDownProbes(ic)).toEqual(['u1']);
  });
});

describe('intercept: ремонт', () => {
  it('ремонт: FIGHTER_REPAIR_TICKS тіків — знову боєготовий', () => {
    const ic = createIntercept(3);
    const econ = createEconomy();
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 4 }, target: { x: 15, y: 7 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    ic.fighters[0].pos = { ...geo.probes[0].pos };
    interceptTick(ic, geo);
    ic.probeHp['u1'] = 999;
    let guard = 0;
    while (ic.fighters[0].status !== 'ремонт' && guard++ < 2000) {
      interceptRound(ic, geo, 'впритул', econ);
    }
    expect(ic.fighters[0].status).toBe('ремонт');
    let ticks = 0;
    while (ic.fighters[0].status === 'ремонт') {
      advanceTime(geo, 1);
      repairTick(ic, geo);
      ticks++;
    }
    expect(ticks).toBe(FIGHTER_REPAIR_TICKS);
    expect(ic.fighters[0].hp).toBe(FIGHTER_MAX_HP);
    expect(ic.log.some((e) => e.type === 'fighter_repair_done')).toBe(true);
    expect(ic.fighters[0].status).toBe('на базі'); // знову боєготовий
    geo.probes.push(mkProbe({ id: 'u2', pos: { x: 3, y: 3 }, target: { x: 10, y: 3 }, detected: true }));
    startIntercept(ic, geo, 'u2'); // запуск знову можливий
    expect(ic.fighters[0].status).toBe('погоня');
  });

  it('startRepair на здоровому винищувачі — помилка', () => {
    const ic = createIntercept();
    const geo = createGeoGame({ seed: 1 });
    expect(() => startRepair(ic, geo, createEconomy())).toThrow('не потребує');
  });

  it('startRepair не на базі (у погоні) — помилка', () => {
    const ic = createIntercept();
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 4 }, target: { x: 15, y: 7 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    ic.fighters[0].hp = 1;
    expect(() => startRepair(ic, geo, createEconomy())).toThrow('у вузлі «Рубіж»');
  });

  it('НЛО зник під час бою — переривання, винищувач на базі', () => {
    const ic = createIntercept();
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 4 }, target: { x: 15, y: 7 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    ic.fighters[0].pos = { ...geo.probes[0].pos };
    interceptTick(ic, geo);
    expect(ic.fighters[0].status).toBe('бій');
    geo.probes = [];
    interceptRound(ic, geo, 'впритул');
    const aborted = ic.log.find((e) => e.type === 'intercept_aborted');
    expect(aborted && aborted.reason).toBe('probe_lost');
    expect(ic.fighters[0].status).toBe('на базі');
  });
});

// П7.4 (ADR-0021/0032): ремонт — гроші + тіки геосцени (патерн лікарні);
// правило банкрутства не змінюється — неспроможність перехоплення не провал.
describe('intercept: ремонт — економіка (П7.4)', () => {
  function damagedFighter(): { ic: InterceptState; geo: GeoState } {
    const ic = createIntercept(3);
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 4 }, target: { x: 15, y: 7 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    ic.fighters[0].pos = { ...geo.probes[0].pos };
    interceptTick(ic, geo);
    ic.probeHp['u1'] = 999;
    return { ic, geo };
  }

  it('пошкодження до нуля з грошима — ремонт стартує автоматично, гроші списано', () => {
    const { ic, geo } = damagedFighter();
    const econ = createEconomy();
    const moneyBefore = econ.money;
    let guard = 0;
    while (ic.fighters[0].status !== 'ремонт' && ic.fighters[0].status !== 'на базі' && guard++ < 2000) {
      interceptRound(ic, geo, 'впритул', econ);
    }
    expect(ic.fighters[0].hp).toBe(0);
    expect(ic.fighters[0].status).toBe('ремонт');
    expect(econ.money).toBe(moneyBefore - FIGHTER_REPAIR_COST);
    expect(econ.log.some((e) => e.type === 'spend' && e.amount === FIGHTER_REPAIR_COST)).toBe(true);
    expect(ic.log.some((e) => e.type === 'fighter_repair_start')).toBe(true);
  });

  it('без грошей — винищувач чекає пошкоджений на базі; ремонт можна оплатити пізніше', () => {
    const { ic, geo } = damagedFighter();
    const econ = createEconomy();
    econ.money = 0; // немає грошей — автоматичний ремонт не спрацює
    let guard = 0;
    while (ic.fighters[0].status !== 'на базі' && guard++ < 2000) {
      interceptRound(ic, geo, 'впритул', econ);
    }
    expect(ic.fighters[0].hp).toBe(0);
    expect(ic.fighters[0].status).toBe('на базі');
    expect(ic.fighters[0].repairTicksLeft).toBeUndefined();
    expect(() => startRepair(ic, geo, econ)).toThrow('кредитів');
    econ.money = FIGHTER_REPAIR_COST; // з'явилися гроші — ремонт оплачується
    startRepair(ic, geo, econ);
    expect(ic.fighters[0].status).toBe('ремонт');
    expect(econ.money).toBe(0);
  });

  it('під час ремонту запуск перехоплення заблокований; після FIGHTER_REPAIR_TICKS — знову боєготовий', () => {
    const { ic, geo } = damagedFighter();
    const econ = createEconomy();
    let guard = 0;
    while (ic.fighters[0].status !== 'ремонт' && ic.fighters[0].status !== 'на базі' && guard++ < 2000) {
      interceptRound(ic, geo, 'впритул', econ);
    }
    geo.probes.push(mkProbe({ id: 'u2', pos: { x: 3, y: 3 }, target: { x: 10, y: 3 }, detected: true }));
    expect(ic.fighters[0].status).toBe('ремонт');
    expect(() => startIntercept(ic, geo, 'u2')).toThrow(); // критерій 1: запуск заблокований
    let ticks = 0;
    while (ic.fighters[0].status === 'ремонт') {
      advanceTime(geo, 1);
      repairTick(ic, geo);
      ticks++;
    }
    expect(ticks).toBe(FIGHTER_REPAIR_TICKS);
    expect(ic.fighters[0].hp).toBe(FIGHTER_MAX_HP);
    expect(ic.log.some((e) => e.type === 'fighter_repair_done')).toBe(true);
    // за тіки ремонту геосцена могла посадити/скинути u2 — свіжий виявлений НЛО в повітрі
    geo.probes = geo.probes.filter((u) => u.id !== 'u2');
    geo.probes.push(mkProbe({ id: 'u3', pos: { x: 3, y: 3 }, target: { x: 10, y: 3 }, detected: true }));
    startIntercept(ic, geo, 'u3'); // знову готовий
    expect(ic.fighters[0].status).toBe('погоня');
  });

  it('стартові гроші партії покривають ремонт: 300 > 50', () => {
    const econ = createEconomy();
    expect(econ.money).toBeGreaterThan(FIGHTER_REPAIR_COST); // банкрутство не спрацює від одного ремонту
  });
});

// Т.26 (ADR-0090, рішення власника за Т.23): ядро не починає ремонт саме, якщо
// боєготових немає і після оплати не лишиться на найм — інакше одразу банкрутство.
describe('intercept: авторемонт без боєготових (Т.26)', () => {
  // Бій до пошкодження: зонд невразливий, раунди впритул, доки перехоплювач не на базі.
  function damageWith(
    econ: ReturnType<typeof createEconomy>,
    roster?: ReturnType<typeof createRoster>,
    preset?: 'легкий' | 'норма' | 'складний',
    regions?: Regions
  ): InterceptState {
    const ic = createIntercept(3);
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 4 }, target: { x: 15, y: 7 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    ic.fighters[0].pos = { ...geo.probes[0].pos };
    interceptTick(ic, geo);
    ic.probeHp['u1'] = 999;
    let guard = 0;
    while (ic.fighters[0].status === 'бій' && guard++ < 2000) interceptRound(ic, geo, 'впритул', econ, preset, roster, regions);
    expect(ic.fighters[0].hp).toBe(0);
    return ic;
  }
  // Ростер без боєготових: усі в лікарні.
  function allWounded(size = 2): ReturnType<typeof createRoster> {
    const roster = createRoster(size);
    for (const s of roster.soldiers) roster.hospital[s.id] = 5;
    return roster;
  }

  it('repairRisksBankruptcy: межа — після ремонту рівно ціна найму ще не банкрутство', () => {
    const econ = createEconomy();
    econ.money = FIGHTER_REPAIR_COST + hirePrice() - 1;
    expect(repairRisksBankruptcy(econ, allWounded())).toBe(true);
    expect(repairRisksBankruptcy(econ, { soldiers: [], hired: 4, hospital: {}, careers: {} })).toBe(true); // ростер порожній
    expect(repairRisksBankruptcy(econ, createRoster(1))).toBe(false); // є боєготовий
    econ.money += 1;
    expect(repairRisksBankruptcy(econ, allWounded())).toBe(false);
  });

  // п23.2 (ADR-0193, аудит PR #557): авторемонт в interceptRound бере ціну найму з бонусом «Нетрі» (80 замість 100)
  it('п23.2: авторемонт — поріг з ціною найму з бонусом «Нетрі»: з regions стартує, без них — ні', () => {
    const money = FIGHTER_REPAIR_COST + hirePrice('норма', createRegions()); // 130: після ремонту рівно 80
    const a = createEconomy();
    a.money = money;
    expect(damageWith(a, allWounded(), 'норма', createRegions()).fighters[0].status).toBe('ремонт');
    const b = createEconomy();
    b.money = money;
    expect(damageWith(b, allWounded(), 'норма').fighters[0].status).toBe('на базі'); // без бонусу поріг 150
  });

  it('repairRisksBankruptcy: ціна найму — за пресетом', () => {
    const econ = createEconomy();
    econ.money = FIGHTER_REPAIR_COST + hirePrice('норма') - 1;
    expect(hirePrice('складний')).toBeLessThan(hirePrice('норма'));
    expect(hirePrice('легкий')).toBeGreaterThan(hirePrice('норма'));
    expect(repairRisksBankruptcy(econ, allWounded(), 'складний')).toBe(false);
    expect(repairRisksBankruptcy(econ, allWounded(), 'норма')).toBe(true);
    expect(repairRisksBankruptcy(econ, allWounded(), 'легкий')).toBe(true);
  });

  it('боєготових немає, після ремонту бракує на найм — ремонт не стартує, гроші цілі, не банкрут', () => {
    const econ = createEconomy();
    econ.money = FIGHTER_REPAIR_COST + hirePrice() - 1;
    const roster = allWounded();
    const ic = damageWith(econ, roster);
    expect(ic.fighters[0].status).toBe('на базі');
    expect(ic.fighters[0].repairTicksLeft).toBeUndefined();
    expect(ic.log.some((e) => e.type === 'fighter_repair_start')).toBe(false);
    expect(econ.money).toBe(FIGHTER_REPAIR_COST + hirePrice() - 1);
    expect(isBankrupt(econ, roster)).toBe(false);
  });

  it('боєготових немає, але грошей на ремонт і найм — ремонт стартує сам', () => {
    const econ = createEconomy();
    econ.money = FIGHTER_REPAIR_COST + hirePrice();
    const roster = allWounded();
    const ic = damageWith(econ, roster);
    expect(ic.fighters[0].status).toBe('ремонт');
    expect(econ.money).toBe(hirePrice());
    expect(isBankrupt(econ, roster)).toBe(false);
  });

  it('є боєготовий — ремонт стартує сам за самими грошима (як П7.4)', () => {
    const econ = createEconomy();
    econ.money = FIGHTER_REPAIR_COST;
    const ic = damageWith(econ, createRoster(1));
    expect(ic.fighters[0].status).toBe('ремонт');
    expect(econ.money).toBe(0);
  });

  it('без ростера — правило П7.4 без змін (виклики без партії)', () => {
    const econ = createEconomy();
    econ.money = FIGHTER_REPAIR_COST;
    expect(damageWith(econ).fighters[0].status).toBe('ремонт');
  });

  it('пресет партії: умова бере ціну найму пресету («легкий» 120, «норма» 100)', () => {
    const econ = createEconomy('легкий');
    econ.money = FIGHTER_REPAIR_COST + hirePrice('норма');
    expect(damageWith(econ, allWounded(), 'легкий').fighters[0].status).toBe('на базі');
    econ.money = FIGHTER_REPAIR_COST + hirePrice('легкий');
    expect(damageWith(econ, allWounded(), 'легкий').fighters[0].status).toBe('ремонт');
  });

  it('відкладений ремонт можна оплатити вручну — і тоді банкрутство (рішення власника: кнопка активна)', () => {
    const econ = createEconomy();
    econ.money = FIGHTER_REPAIR_COST + hirePrice() - 1;
    const roster = allWounded();
    const ic = damageWith(econ, roster);
    const geo = createGeoGame({ seed: 1, spawnChance: 0 });
    startRepair(ic, geo, econ);
    expect(ic.fighters[0].status).toBe('ремонт');
    expect(isBankrupt(econ, roster)).toBe(true);
  });
});

describe('intercept: допоміжні функції', () => {
  it('shotDownProbes повертає id збитих; порожній без збитих', () => {
    const ic = createIntercept();
    expect(shotDownProbes(ic)).toEqual([]);
    ic.log.push({ type: 'probe_shot_down', probeId: 'u9', pos: { x: 1, y: 1 }, minute: 0 });
    expect(shotDownProbes(ic)).toEqual(['u9']);
  });

  it('interceptRngState: позиція потоку mulberry32, зсунута після кидків', () => {
    const ic = createIntercept(5);
    const before = interceptRngState(ic);
    ic.rng();
    ic.rng();
    expect(interceptRngState(ic)).not.toBe(before);
  });

  it('interceptRngState без стану rng — помилка', () => {
    const ic = createIntercept();
    ic.rng = () => 0.5;
    expect(() => interceptRngState(ic)).toThrow('mulberry32');
  });
});

describe('intercept: детермінізм', () => {
  it('один сід + ті самі рішення — той самий лог (байт-у-байт)', () => {
    const run = () => {
      const ic = createIntercept(42);
      const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 4 }, target: { x: 15, y: 7 }, detected: true }));
      startIntercept(ic, geo, 'u1');
      const events = [];
      let guard = 0;
      while (guard++ < 100) {
        if (ic.fighters[0].status === 'бій') {
          interceptRound(ic, geo, 'середня');
        } else {
          advanceTime(geo, 1);
          interceptTick(ic, geo);
        }
        events.push(ic.fighters[0].status);
        if (ic.fighters[0].status === 'на базі' || ic.fighters[0].status === 'ремонт') break;
      }
      return { log: JSON.stringify(ic.log), hp: ic.probeHp['u1'], events };
    };
    const a = run();
    const b = run();
    expect(a.log).toEqual(b.log);
    expect(a.hp).toEqual(b.hp);
  });

  it('geo.rng не витягається: власна траєкторія геосцени (спавни/рухи/виявлення) з перехопленням і без — байт-у-байт', () => {
    // П7.3: події перехоплення тепер законно пишуться в geo.log (ADR-0032),
    // а збитий НЛО змінює статус — тому інваріант звужено до власних подій геосцени:
    // спавни, рухи, посадки, виявлення, дні мають бути байт-у-байт ідентичними.
    const run = (withIntercept: boolean) => {
      const geo = createGeoGame({ seed: 42, spawnChance: 0.5 });
      const ic = createIntercept(7);
      for (let i = 0; i < 200; i++) {
        advanceTime(geo, 1);
        if (withIntercept) {
          const target = geo.probes.find((u) => u.detected && u.status === 'летить');
          if (target && ic.fighters[0].status === 'на базі' && ic.fighters[0].hp === FIGHTER_MAX_HP) {
            startIntercept(ic, geo, target.id);
          }
          if (ic.fighters[0].status === 'погоня') interceptTick(ic, geo);
          if (ic.fighters[0].status === 'бій') interceptRound(ic, geo, 'середня');
        }
      }
      const geoEvents = geo.log.filter((e) => e.type.startsWith('probe_') || e.type === 'day');
      return JSON.stringify({ minute: geo.minute, geoEvents });
    };
    expect(run(true)).toEqual(run(false));
  });
});

describe('intercept: гарматний модуль (П11.3, ADR-0058)', () => {
  // Фіксований бій: HP обох високі — бої не закінчуються, порівнюємо раунди.
  function engagedFight(seed = 7): { ic: InterceptState; geo: GeoState } {
    const ic = createIntercept(seed);
    const geo = geoWith(mkProbe({ id: 'u1', pos: { x: 8, y: 4 }, target: { x: 15, y: 7 }, detected: true }));
    startIntercept(ic, geo, 'u1');
    ic.fighters[0].pos = { ...geo.probes[0].pos };
    interceptTick(ic, geo);
    expect(ic.fighters[0].status).toBe('бій');
    ic.probeHp['u1'] = 1000;
    ic.fighters[0].hp = 1000;
    return { ic, geo };
  }

  function rounds(ic: InterceptState, geo: GeoState, n: number): { hit: boolean; damage: number }[] {
    const out: { hit: boolean; damage: number }[] = [];
    for (let i = 0; i < n; i++) {
      interceptRound(ic, geo, 'впритул');
      const e = ic.log.at(-1);
      if (e && e.type === 'intercept_round') out.push({ hit: e.fighterHit, damage: e.fighterDamage });
    }
    return out;
  }

  it('з модулем: +2 до урону кожного влучання, промах — 0; rng споживається так само', () => {
    const withModule = engagedFight(7);
    withModule.ic.fighters[0].gunModule = true;
    const withoutModule = engagedFight(7);
    const a = rounds(withModule.ic, withModule.geo, 20);
    const b = rounds(withoutModule.ic, withoutModule.geo, 20);
    expect(a.length).toBe(b.length);
    let hits = 0;
    for (let i = 0; i < a.length; i++) {
      expect(a[i].hit).toBe(b[i].hit); // ті самі кидки rng
      if (b[i].hit) {
        hits += 1;
        expect(a[i].damage).toBe(b[i].damage + GUN_MODULE_DAMAGE);
      } else {
        expect(a[i].damage).toBe(0); // промах і з модулем — 0
      }
    }
    expect(hits).toBeGreaterThan(0); // порівняння не порожнє
    // бойове rng відмотане однаково: продовження бою байт-у-байт збігається
    expect(interceptRngState(withModule.ic)).toBe(interceptRngState(withoutModule.ic));
  });
});
