// src/core/intercept-wing.test.ts
// п69.2 (ADR-0332): ланка — ведучий і ведений одного ангара в одній погоні й одному повітряному бою: вибір веденого,
// швидкість за повільнішою, кидок веденого після кидків ведучого, зонд б'є ведучого, збитий — тому, хто добив, вихід
// ведучого з 0 HP, відступ і зрив погоні всією ланкою, навичка веденого в бою, сейв посеред бою, детермінізм.

import { describe, expect, it } from 'vitest';
import { createEconomy } from './economy';
import { createGeoGame, type GeoState, type Probe } from './geo';
import {
  FIGHTER_MAX_HP,
  HANGARS,
  addFighter,
  assignFighter,
  choosePilotSkill,
  createIntercept,
  fighterById,
  fighterInBattle,
  interceptRound,
  interceptTick,
  pilotSkillOptions,
  startIntercept,
  wingCandidate,
  wingmanOf,
  type InterceptState,
} from './intercept';
import { createParty, deserializeParty, serializeParty } from './save';

function mkProbe(id: string, pos: { x: number; y: number }, kind: Probe['kind'] = 'розвідник'): Probe {
  return { id, kind, pos: { ...pos }, target: { ...pos }, detected: true, status: 'летить', landedTicksLeft: 8 };
}

function geoWith(...probes: Probe[]): GeoState {
  const geo = createGeoGame({ seed: 1, spawnChance: 0 });
  geo.probes.push(...probes);
  return geo;
}

// Машина 1 — «Шпилі»; 2 і 3 — «Промзона» (ангар (13, 4)).
function eastPair(geo: GeoState): InterceptState {
  const ic = createIntercept(7);
  addFighter(ic, geo, 'east');
  addFighter(ic, geo, 'east');
  return ic;
}

// Кидки з переліку; рахує, скільки взято.
function seq(ic: InterceptState, values: number[]): () => number {
  let i = 0;
  ic.rng = () => {
    if (i >= values.length) throw new Error('кидків більше, ніж очікувано: ' + (i + 1));
    return values[i++]!;
  };
  return () => i;
}

// Ланка 2 + 3 у бою з зондом поруч з ангаром «Промзона».
function wingInBattle(kind: Probe['kind'] = 'розвідник'): { geo: GeoState; ic: InterceptState } {
  const geo = geoWith(mkProbe('u1', { x: 14, y: 4 }, kind));
  const ic = eastPair(geo);
  startIntercept(ic, geo, 'u1', 2, { wing: true });
  interceptTick(ic, geo);
  return { geo, ic };
}

describe('п69.2: вибір веденого (ADR-0332 кандидатне 3)', () => {
  it('ведений — боєготова машина того самого ангара з більшим досвідом; рівні — менший id; третя — резерв', () => {
    const geo = geoWith();
    const ic = eastPair(geo);
    assignFighter(ic, geo, 1, 'east');
    expect(wingCandidate(ic, fighterById(ic, 1))?.id).toBe(2);
    fighterById(ic, 3).pilot.downed = 1;
    expect(wingCandidate(ic, fighterById(ic, 1))?.id).toBe(3);
    fighterById(ic, 2).pilot.mentored = 2; // досвід — збиті плюс наставництво
    expect(wingCandidate(ic, fighterById(ic, 1))?.id).toBe(2);
    fighterById(ic, 2).hp = 1; // пошкоджена — не ведений
    expect(wingCandidate(ic, fighterById(ic, 1))?.id).toBe(3);
  });

  it('інший ангар не дає веденого; без веденого ланкою не летіти, стан не змінюється', () => {
    const geo = geoWith(mkProbe('u1', { x: 9, y: 4 }));
    const ic = createIntercept(7);
    addFighter(ic, geo, 'east');
    expect(wingCandidate(ic, fighterById(ic, 1))).toBeNull();
    expect(() => startIntercept(ic, geo, 'u1', 1, { wing: true })).toThrow('другої боєготової');
    expect(ic.fighters.every((f) => f.status === 'на базі')).toBe(true);
    expect(ic.log).toEqual([]);
  });

  it('старт ланкою: обидві в погоні за тим самим зондом; у журналі — поле wing; третя лишається в ангарі', () => {
    const geo = geoWith(mkProbe('u1', { x: 3, y: 0 }));
    const ic = eastPair(geo);
    assignFighter(ic, geo, 1, 'east');
    startIntercept(ic, geo, 'u1', 3, { wing: true });
    const [f1, f2, f3] = ic.fighters;
    expect(f3).toMatchObject({ status: 'погоня', targetId: 'u1', wing: 1 });
    expect(f1).toMatchObject({ status: 'погоня', targetId: 'u1', wingOf: 3, pos: HANGARS.east });
    expect(f2).toMatchObject({ status: 'на базі', targetId: null });
    expect(ic.log.at(-1)).toMatchObject({ type: 'intercept_start', fighter: 3, region: 'east', wing: 1 });
    expect(wingmanOf(ic, f3)).toBe(f1);
    expect(() => startIntercept(ic, geo, 'u1', 2)).toThrow('інший перехоплювач');
  });
});

describe('п69.2: погоня ланкою (ADR-0332 кандидатне 1, 4)', () => {
  it('ланку веде ведучий, ведений на його клітинці; форсаж лише в одного — 2 клітинки за тік', () => {
    const geo = geoWith(mkProbe('u1', { x: 7, y: 4 }));
    const ic = eastPair(geo);
    fighterById(ic, 2).system = 'afterburner';
    startIntercept(ic, geo, 'u1', 2, { wing: true });
    interceptTick(ic, geo);
    expect(fighterById(ic, 2).pos).toEqual({ x: 11, y: 4 });
    expect(fighterById(ic, 3).pos).toEqual({ x: 11, y: 4 });
    expect(ic.log.filter((e) => e.type === 'intercept_move').map((e) => e.fighter)).toEqual([2, 2]);
  });

  it('форсаж в обох — 3 клітинки за тік', () => {
    const geo = geoWith(mkProbe('u1', { x: 7, y: 4 }));
    const ic = eastPair(geo);
    fighterById(ic, 2).system = 'afterburner';
    fighterById(ic, 3).system = 'afterburner';
    startIntercept(ic, geo, 'u1', 2, { wing: true });
    interceptTick(ic, geo);
    expect(fighterById(ic, 3).pos).toEqual({ x: 10, y: 4 });
  });

  it('бій: обидві «бій», у бою — ведучий; у журналі вступу — поле wing', () => {
    const { ic } = wingInBattle();
    expect(ic.fighters.map((f) => f.status)).toEqual(['на базі', 'бій', 'бій']);
    expect(fighterInBattle(ic)?.id).toBe(2);
    expect(ic.log.at(-1)).toMatchObject({ type: 'intercept_engage', fighter: 2, wing: 3 });
  });

  it('ведений з меншим id — у бою все одно ведучий', () => {
    const geo = geoWith(mkProbe('u1', { x: 14, y: 4 }));
    const ic = eastPair(geo);
    startIntercept(ic, geo, 'u1', 3, { wing: true });
    interceptTick(ic, geo);
    expect(fighterInBattle(ic)?.id).toBe(3);
  });

  it('зонд сів під час погоні — повертаються обидві, ведучий першим', () => {
    const geo = geoWith(mkProbe('u1', { x: 3, y: 4 }));
    const ic = eastPair(geo);
    startIntercept(ic, geo, 'u1', 2, { wing: true });
    interceptTick(ic, geo);
    geo.probes[0]!.status = 'приземлився';
    interceptTick(ic, geo);
    expect(ic.log.slice(-3).map((e) => [e.type, e.fighter])).toEqual([
      ['intercept_aborted', 2],
      ['fighter_returned', 2],
      ['fighter_returned', 3],
    ]);
    expect(ic.fighters.slice(1).map((f) => [f.status, f.pos, f.wing, f.wingOf])).toEqual([
      ['на базі', HANGARS.east, undefined, undefined],
      ['на базі', HANGARS.east, undefined, undefined],
    ]);
  });
});

describe('п69.2: раунд ланки (ADR-0332 кандидатне 5, 6; перелік п. 3–6)', () => {
  it('ведений кидає після ведучого своїм модулем; добив ведений — йому збитий і наставництво від Аса ангара', () => {
    const { geo, ic } = wingInBattle();
    const [, lead, wing] = ic.fighters;
    lead!.pilot.downed = 8; // Ас — наставник
    wing!.gunModule = true;
    // ведучий: влучання, промах зонда, урон 2; ведений: влучання, урон 2 + модуль 2
    const used = seq(ic, [0, 0.9, 0, 0, 0]);
    interceptRound(ic, geo, 'впритул', createEconomy());
    expect(used()).toBe(5);
    expect(ic.log.find((e) => e.type === 'intercept_round')).toMatchObject({
      fighterHit: true,
      fighterDamage: 2,
      probeHit: false,
      probeDamage: 0,
      wingHit: true,
      wingDamage: 4,
      fighter: 2,
    });
    expect(ic.log.find((e) => e.type === 'probe_shot_down')).toMatchObject({ fighter: 3 });
    expect(wing!.pilot).toMatchObject({ downed: 1, mentored: 1 });
    expect(lead!.pilot.downed).toBe(8);
    expect(ic.log.slice(-2).map((e) => [e.type, e.fighter])).toEqual([
      ['fighter_returned', 2],
      ['fighter_returned', 3],
    ]);
    expect(ic.activeProbeId).toBeNull();
    expect(geo.probes[0]!.status).toBe('збитий');
  });

  it('добив ведучий — ведений кидає однаково, але урону не завдає; збитий — ведучому', () => {
    const { geo, ic } = wingInBattle();
    const used = seq(ic, [0, 0.9, 0.99, 0, 0]);
    interceptRound(ic, geo, 'впритул');
    expect(used()).toBe(5);
    expect(ic.log.find((e) => e.type === 'intercept_round')).toMatchObject({ fighterDamage: 3, wingHit: true, wingDamage: 0 });
    expect(ic.log.find((e) => e.type === 'probe_shot_down')).toMatchObject({ fighter: 2 });
    expect(ic.fighters.map((f) => f.pilot.downed)).toEqual([0, 1, 0]);
  });

  it("зонд б'є ведучого; ведений з 0 HP не виходить, бо його не б'ють", () => {
    const { geo, ic } = wingInBattle('збирач');
    seq(ic, [0.9, 0, 0.5, 0.9]); // ведучий промахнувся, зонд влучив (урон 2), ведений промахнувся
    interceptRound(ic, geo, 'впритул');
    expect(ic.fighters.map((f) => f.hp)).toEqual([FIGHTER_MAX_HP, FIGHTER_MAX_HP - 2, FIGHTER_MAX_HP]);
    expect(ic.log.at(-1)).toMatchObject({ type: 'intercept_round', wingHit: false, wingDamage: 0 });
  });

  it('ведучий з 0 HP, зонд живий — виходить на ремонт, ведений веде бій тим самим номером раунду', () => {
    const { geo, ic } = wingInBattle('збирач');
    const [, lead, wing] = ic.fighters;
    lead!.hp = 1;
    const econ = createEconomy();
    seq(ic, [0.9, 0, 0.5, 0.9]);
    interceptRound(ic, geo, 'впритул', econ);
    expect(ic.log.slice(-4).map((e) => [e.type, e.fighter])).toEqual([
      ['intercept_round', 2],
      ['wing_lead_out', 2],
      ['fighter_returned', 2],
      ['fighter_repair_start', 2],
    ]);
    expect(lead).toMatchObject({ status: 'ремонт', targetId: null });
    expect(wing).toMatchObject({ status: 'бій', targetId: 'u1' });
    expect(['wing' in lead!, 'wingOf' in wing!]).toEqual([false, false]);
    expect(fighterInBattle(ic)).toBe(wing);
    expect([ic.activeProbeId, ic.round]).toEqual(['u1', 1]);
    const used = seq(ic, [0.9, 0.9]); // далі сам: два кидки, без полів ланки
    interceptRound(ic, geo, 'впритул', econ);
    expect(used()).toBe(2);
    const last = ic.log.at(-1)!;
    expect(last).toMatchObject({ type: 'intercept_round', round: 2, fighter: 3 });
    expect('wingHit' in last).toBe(false);
  });

  it('ведений — зі своїми навичками: «Влучність» піднімає його поріг, «Удар» додає урону; ведучий-Курсант — без них', () => {
    const { geo, ic } = wingInBattle();
    fighterById(ic, 3).pilot.downed = 15; // Легенда: «Влучність», «Ухил», «Удар»
    // 0,75: ведучий-Курсант (поріг 0,7) мимо, ведений (0,8) влучає; урон 2 + «Удар» 1 = 3 — зонд збито
    const used = seq(ic, [0.75, 0.9, 0.75, 0]);
    interceptRound(ic, geo, 'впритул');
    expect(used()).toBe(4);
    expect(ic.log.find((e) => e.type === 'intercept_round')).toMatchObject({ fighterHit: false, wingHit: true, wingDamage: 3 });
    expect(ic.log.find((e) => e.type === 'probe_shot_down')).toMatchObject({ fighter: 3 });
  });

  it('ведучий з 0 HP, а ведений добив тим самим раундом — без авторемонту, як машина без ланки', () => {
    const { geo, ic } = wingInBattle();
    const lead = fighterById(ic, 2);
    lead.hp = 1;
    seq(ic, [0.9, 0, 0.5, 0, 0.99]); // ведучий мимо, зонд влучив (урон 2), ведений влучив (урон 3)
    interceptRound(ic, geo, 'впритул', createEconomy());
    expect(ic.log.slice(-3).map((e) => [e.type, e.fighter])).toEqual([
      ['probe_shot_down', 3],
      ['fighter_returned', 2],
      ['fighter_returned', 3],
    ]);
    expect(ic.log.some((e) => e.type === 'fighter_repair_start' || e.type === 'wing_lead_out')).toBe(false);
    expect(lead).toMatchObject({ status: 'на базі', hp: 0 });
  });

  it('поки ланка в бою, інша погоня чекає на місці', () => {
    const geo = geoWith(mkProbe('u1', { x: 14, y: 4 }), mkProbe('far', { x: 3, y: 0 }));
    const ic = eastPair(geo);
    startIntercept(ic, geo, 'u1', 2, { wing: true });
    startIntercept(ic, geo, 'far', 1);
    interceptTick(ic, geo);
    expect(fighterInBattle(ic)?.id).toBe(2);
    const at = { ...fighterById(ic, 1).pos };
    interceptTick(ic, geo);
    expect(fighterById(ic, 1).pos).toEqual(at);
  });

  it('зонд зник з трекінгу під час погоні — повертаються обидві', () => {
    const geo = geoWith(mkProbe('u1', { x: 3, y: 4 }));
    const ic = eastPair(geo);
    startIntercept(ic, geo, 'u1', 2, { wing: true });
    geo.probes[0]!.detected = false;
    interceptTick(ic, geo);
    expect(ic.log.slice(-3).map((e) => [e.type, e.fighter])).toEqual([
      ['intercept_aborted', 2],
      ['fighter_returned', 2],
      ['fighter_returned', 3],
    ]);
    expect(ic.log.at(-3)).toMatchObject({ reason: 'probe_lost' });
  });

  it('відступ — усією ланкою; у раунді поля ланки нульові', () => {
    const { geo, ic } = wingInBattle();
    seq(ic, []);
    interceptRound(ic, geo, 'відступ');
    expect(ic.log.slice(-4).map((e) => [e.type, e.fighter])).toEqual([
      ['intercept_round', 2],
      ['intercept_break_off', 2],
      ['fighter_returned', 2],
      ['fighter_returned', 3],
    ]);
    expect(ic.log.at(-4)).toMatchObject({ wingHit: false, wingDamage: 0 });
    expect(ic.fighters.every((f) => f.status === 'на базі' && f.wing === undefined && f.wingOf === undefined)).toBe(true);
    expect(ic.activeProbeId).toBeNull();
  });

  it('зонд зник посеред бою — повертаються обидві', () => {
    const { geo, ic } = wingInBattle();
    geo.probes.length = 0;
    interceptRound(ic, geo, 'впритул');
    expect(ic.log.slice(-3).map((e) => [e.type, e.fighter])).toEqual([
      ['intercept_aborted', 2],
      ['fighter_returned', 2],
      ['fighter_returned', 3],
    ]);
  });

  it('без ланки — ті самі кидки й журнал без полів ланки (байт-у-байт)', () => {
    const geo = geoWith(mkProbe('u1', { x: 14, y: 4 }));
    const ic = eastPair(geo);
    startIntercept(ic, geo, 'u1', 2);
    interceptTick(ic, geo);
    const used = seq(ic, [0, 0, 0, 0]);
    interceptRound(ic, geo, 'впритул');
    expect(used()).toBe(4);
    for (const e of ic.log) expect(Object.keys(e).some((k) => k.startsWith('wing'))).toBe(false);
  });

  it('вибір навички веденого в бою — відмова', () => {
    const { ic } = wingInBattle();
    const wing = fighterById(ic, 3);
    wing.pilot.downed = 3;
    const skill = pilotSkillOptions(wing.pilot, 1)[0];
    expect(() => choosePilotSkill(ic, 3, 1, skill)).toThrow();
    expect(wing.pilot.skills).toBeUndefined();
  });
});

describe('п69.2: сейв і детермінізм (ADR-0332 кандидатне 2, 10)', () => {
  function partyInWingBattle(): ReturnType<typeof createParty> {
    const p = createParty(42);
    addFighter(p.intercept, p.geo, 'north');
    addFighter(p.intercept, p.geo, 'north');
    p.geo.probes.push(mkProbe('w1', { x: p.geo.base.x + 1, y: p.geo.base.y }, 'збирач'));
    startIntercept(p.intercept, p.geo, 'w1', 1, { wing: true });
    interceptTick(p.intercept, p.geo);
    return p;
  }

  function fight(p: ReturnType<typeof createParty>): void {
    for (let i = 0; i < 20 && fighterInBattle(p.intercept); i++) interceptRound(p.intercept, p.geo, 'впритул', p.econ);
  }

  it('сейв посеред бою ланкою — та сама ланка й той самий результат', () => {
    const p = partyInWingBattle();
    interceptRound(p.intercept, p.geo, 'середня', p.econ);
    const json = serializeParty(p);
    const q = deserializeParty(json);
    expect(q.intercept.fighters).toEqual(p.intercept.fighters);
    expect(serializeParty(q)).toBe(json);
    fight(p);
    fight(q);
    expect(q.intercept.log).toEqual(p.intercept.log);
    expect(q.intercept.fighters).toEqual(p.intercept.fighters);
  });

  it('сейв посеред погоні ланкою — та сама ланка', () => {
    const p = createParty(42);
    addFighter(p.intercept, p.geo, 'north');
    addFighter(p.intercept, p.geo, 'north');
    p.geo.probes.push(mkProbe('w2', { x: p.geo.base.x + 5, y: p.geo.base.y }));
    startIntercept(p.intercept, p.geo, 'w2', 2, { wing: true });
    const json = serializeParty(p);
    const q = deserializeParty(json);
    expect(q.intercept.fighters).toEqual(p.intercept.fighters);
    expect(q.intercept.fighters.map((f) => [f.status, f.wing, f.wingOf])).toEqual([
      ['погоня', undefined, 2],
      ['погоня', 1, undefined],
      ['на базі', undefined, undefined],
    ]);
  });

  it('сід + дії = той самий результат', () => {
    const a = partyInWingBattle();
    const b = partyInWingBattle();
    fight(a);
    fight(b);
    expect(b.intercept.log).toEqual(a.intercept.log);
    expect(a.intercept.log.some((e) => e.type === 'intercept_round' && 'wingHit' in e)).toBe(true);
  });

  it('зіпсована ланка в сейві — відмова', () => {
    const good = JSON.parse(serializeParty(partyInWingBattle()));
    type F = { id: number; wing?: number; wingOf?: number; region: string; status: string; targetId: string | null };
    const cases: [string, (fs: F[]) => void][] = [
      ['ведений без ведучого', (fs) => delete fs[0]!.wing],
      ['ведучий без веденого', (fs) => delete fs[1]!.wingOf],
      ['ланка на себе', (fs) => ((fs[0]!.wing = 1), delete fs[1]!.wingOf)],
      ['ведений і ведучий водночас', (fs) => ((fs[1]!.wing = 3), (fs[2]!.wingOf = 2))],
      ['різні ангари', (fs) => (fs[1]!.region = 'east')],
      ['різні зонди', (fs) => (fs[1]!.targetId = 'інший')],
      ['ведений у погоні, ведучий у бою', (fs) => (fs[1]!.status = 'погоня')],
      ['ланка на базі', (fs) => fs.forEach((f) => ((f.status = 'на базі'), (f.targetId = null)))], // activeProbeId — нижче
      ['неіснуючий ведений', (fs) => (fs[0]!.wing = 3)],
    ];
    for (const [name, spoil] of cases) {
      const s = structuredClone(good);
      spoil(s.state.intercept.fighters as F[]);
      if (name === 'ланка на базі') s.state.intercept.activeProbeId = null; // інакше відмовить і перевірка «бій ⇔ зонд»
      expect(() => deserializeParty(JSON.stringify(s)), name).toThrow('перехоплення');
    }
  });
});
