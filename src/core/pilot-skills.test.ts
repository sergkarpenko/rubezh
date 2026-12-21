// src/core/pilot-skills.test.ts
// п68.2 (ADR-0331, кандидатні рішення 1–9; EARS п68.2): навички пілота на званнях замість готових бонусів — типові до
// вибору, вибір дією ядра (по порядку, незворотно, поза боєм), «Живучість» і «Швидкий ремонт»; наставництво Аса /
// Легенди в ангарі; сейв з новими полями.

import { describe, expect, it } from 'vitest';
import type { RNG } from './combat';
import { createEconomy } from './economy';
import { createGeoGame, type GeoState, type Probe } from './geo';
import {
  FIGHTER_REPAIR_COST,
  FIGHTER_REPAIR_TICKS,
  addFighter,
  choosePilotSkill,
  createIntercept,
  fighterMaxHp,
  interceptRound,
  interceptTick,
  pilotExperience,
  pilotLevel,
  pilotSkillOptions,
  pilotSkills,
  repairTick,
  startIntercept,
  startRepair,
  type Fighter,
  type InterceptState,
  type Pilot,
} from './intercept';
import { RuleError } from './rules';
import { createParty, deserializeParty, serializeParty } from './save';
import { installArmorPlates, removeArmorPlates } from './workshop';

const code = (fn: () => void): string => {
  try {
    fn();
  } catch (e) {
    return e instanceof RuleError ? e.code : 'не RuleError: ' + String(e);
  }
  return 'без відмови';
};

const pilot = (downed: number, extra: Partial<Pilot> = {}): Pilot => ({ callsign: 'Сапсан', downed, ...extra });

// Зонд на клітинці вузла з 1 HP: перший раунд впритул з кидком 0 — влучання й збиття.
function killWith(ic: InterceptState, geo: GeoState, fighterId: number, id: string): void {
  const u: Probe = {
    id,
    kind: 'розвідник',
    detected: true,
    status: 'летить',
    landedTicksLeft: 8,
    pos: { ...geo.base },
    target: { x: 0, y: 0 },
  };
  geo.probes.push(u);
  const f = ic.fighters.find((x) => x.id === fighterId)!;
  f.hp = fighterMaxHp(f); // кидок 0 — влучає й зонд: перед новим боєм машина знову ціла
  startIntercept(ic, geo, id, fighterId);
  interceptTick(ic, geo);
  expect(f.status).toBe('бій');
  ic.probeHp[id] = 1;
  interceptRound(ic, geo, 'впритул');
  expect(f.status).toBe('на базі');
}

function hangar(): { ic: InterceptState; geo: GeoState } {
  const geo = createGeoGame({ seed: 1, spawnChance: 0 });
  const zero: RNG = () => 0;
  const ic = createIntercept({ seed: 5, rng: zero });
  return { ic, geo };
}

describe('п68.2: типові навички (ADR-0331 п. 2, кандидатне 1)', () => {
  it('без вибору — «Влучність», «Ухил», «Удар» за званнями, як готові бонуси v1.3.0', () => {
    expect([0, 3, 8, 15].map((d) => pilotSkills(pilot(d)))).toEqual([
      [],
      ['accuracy'],
      ['accuracy', 'evasion'],
      ['accuracy', 'evasion', 'strike'],
    ]);
    expect(fighterMaxHp({ pilot: pilot(40) })).toBe(4); // «Живучість» типовою не буває
  });

  it('пари звань: ★ — «Влучність» / «Ухил»; ★★ — друга з пари ★ / «Живучість»; ★★★ — «Удар» / «Швидкий ремонт»', () => {
    expect(pilotSkillOptions(pilot(3), 1)).toEqual(['accuracy', 'evasion']);
    expect(pilotSkillOptions(pilot(8), 2)).toEqual(['evasion', 'toughness']);
    expect(pilotSkillOptions(pilot(8, { skills: ['evasion'] }), 2)).toEqual(['accuracy', 'toughness']);
    expect(pilotSkillOptions(pilot(15), 3)).toEqual(['strike', 'quickRepair']);
    // обрано лише ★ «Ухил» — типова ★★ стає «Влучністю»
    expect(pilotSkills(pilot(15, { skills: ['evasion'] }))).toEqual(['evasion', 'accuracy', 'strike']);
  });

  it('досвід — збиті плюс наставництво; звання — з досвіду', () => {
    const p = pilot(7, { mentored: 2 });
    expect([pilotExperience(p), pilotLevel(p)]).toEqual([9, 2]);
  });
});

describe('п68.2: вибір навички (ADR-0331 кандидатне 3)', () => {
  it('лише досягнуте звання, по порядку, незворотно; повтор — відмова', () => {
    const { ic } = hangar();
    const f = ic.fighters[0];
    expect(code(() => choosePilotSkill(ic, 1, 1, 'accuracy'))).toBe('skill.rank'); // Курсант
    f.pilot.downed = 8;
    expect(code(() => choosePilotSkill(ic, 1, 2, 'toughness'))).toBe('skill.order');
    expect(code(() => choosePilotSkill(ic, 1, 1, 'toughness'))).toBe('skill.pair');
    expect(code(() => choosePilotSkill(ic, 1, 4, 'strike'))).toBe('skill.rank');
    choosePilotSkill(ic, 1, 1, 'evasion');
    expect(code(() => choosePilotSkill(ic, 1, 1, 'accuracy'))).toBe('skill.chosen');
    expect(code(() => choosePilotSkill(ic, 1, 2, 'evasion'))).toBe('skill.pair'); // ★★ — друга з пари ★
    choosePilotSkill(ic, 1, 2, 'accuracy');
    expect(code(() => choosePilotSkill(ic, 1, 3, 'strike'))).toBe('skill.rank'); // ★★★ ще не досягнуто
    expect(f.pilot.skills).toEqual(['evasion', 'accuracy']);
  });

  it('відкладений вибір — заднім числом для Легенди старого сейва; у повітряному бою — відмова', () => {
    const { ic } = hangar();
    const f = ic.fighters[0];
    f.pilot.downed = 15;
    f.status = 'бій';
    expect(code(() => choosePilotSkill(ic, 1, 1, 'accuracy'))).toBe('skill.battle');
    expect(() => choosePilotSkill(ic, 1, 1, 'accuracy')).toThrow('Навичку не обирають у повітряному бою');
    f.status = 'на базі';
    for (const [rank, skill] of [
      [1, 'accuracy'],
      [2, 'toughness'],
      [3, 'quickRepair'],
    ] as const)
      choosePilotSkill(ic, 1, rank, skill);
    expect(pilotSkills(f.pilot)).toEqual(['accuracy', 'toughness', 'quickRepair']);
  });
});

describe('п68.2: «Живучість» і «Швидкий ремонт» (ADR-0331 п. 1, кандидатне 6)', () => {
  function tough(withPlates: boolean): { ic: InterceptState; f: Fighter; ws: ReturnType<typeof createParty>['workshop'] } {
    const p = createParty(3);
    const f = p.intercept.fighters[0];
    f.pilot.downed = 8;
    p.workshop.store['armor-plates'] = 1;
    if (withPlates) installArmorPlates(p.workshop, p.intercept);
    choosePilotSkill(p.intercept, 1, 1, 'accuracy');
    choosePilotSkill(p.intercept, 1, 2, 'toughness');
    return { ic: p.intercept, f, ws: p.workshop };
  }

  it('найбільше й поточне HP +1: 4 → 5, з плитами 6 → 7; зняття плит лишає 5, встановлення — 5 → 7', () => {
    const a = tough(false);
    expect([a.f.hp, fighterMaxHp(a.f)]).toEqual([5, 5]);
    installArmorPlates(a.ws, a.ic);
    expect([a.f.hp, fighterMaxHp(a.f)]).toEqual([7, 7]);
    const b = tough(true);
    expect([b.f.hp, fighterMaxHp(b.f)]).toEqual([7, 7]);
    removeArmorPlates(b.ws, b.ic);
    expect([b.f.hp, fighterMaxHp(b.f)]).toEqual([5, 5]);
  });

  it('ремонт після вибору — 8 тіків за ту саму ціну; ремонт, що вже триває, не скорочується', () => {
    const { ic, geo } = hangar();
    const f = ic.fighters[0];
    f.pilot.downed = 15;
    f.hp = 1;
    const econ = createEconomy();
    startRepair(ic, geo, econ);
    expect(f.repairTicksLeft).toBe(FIGHTER_REPAIR_TICKS);
    choosePilotSkill(ic, 1, 1, 'accuracy');
    choosePilotSkill(ic, 1, 2, 'evasion');
    choosePilotSkill(ic, 1, 3, 'quickRepair');
    expect(f.repairTicksLeft).toBe(FIGHTER_REPAIR_TICKS); // що триває — як було
    for (let i = 0; i < FIGHTER_REPAIR_TICKS; i++) repairTick(ic, geo);
    f.hp = 1;
    const money = econ.money;
    startRepair(ic, geo, econ);
    expect([money - econ.money, f.repairTicksLeft]).toEqual([FIGHTER_REPAIR_COST, 8]);
    for (let i = 0; i < 8; i++) repairTick(ic, geo);
    expect([f.status, f.hp]).toEqual(['на базі', 4]);
  });
});

it('п68.2: авторемонт після бою з «Швидким ремонтом» — 8 тіків за ту саму ціну', () => {
  const geo = createGeoGame({ seed: 1, spawnChance: 0 });
  const ic = createIntercept({ seed: 5, rng: () => 0 }); // кидок 0 — влучають обидва
  const f = ic.fighters[0];
  f.pilot.downed = 15;
  for (const [rank, skill] of [
    [1, 'accuracy'],
    [2, 'evasion'],
    [3, 'quickRepair'],
  ] as const)
    choosePilotSkill(ic, 1, rank, skill);
  geo.probes.push({
    id: 'u1',
    kind: 'збирач',
    detected: true,
    status: 'летить',
    landedTicksLeft: 8,
    pos: { ...geo.base },
    target: { x: 0, y: 0 },
  });
  startIntercept(ic, geo, 'u1');
  interceptTick(ic, geo);
  const econ = createEconomy();
  const money = econ.money;
  f.hp = 1;
  ic.probeHp.u1 = 99;
  interceptRound(ic, geo, 'впритул', econ);
  expect([f.status, f.repairTicksLeft, money - econ.money]).toEqual(['ремонт', 8, FIGHTER_REPAIR_COST]);
});

describe('п68.2: наставництво (ADR-0331 п. 3, кандидатне 4)', () => {
  it('Курсант поруч з Асом: збито +1, досвід +2; двоє наставників — так само +2', () => {
    const { ic, geo } = hangar();
    addFighter(ic, geo, 'north').pilot.downed = 8;
    killWith(ic, geo, 1, 'u1');
    expect(ic.fighters[0].pilot).toMatchObject({ downed: 1, mentored: 1 });
    addFighter(ic, geo, 'north').pilot.downed = 15;
    killWith(ic, geo, 1, 'u2');
    expect(ic.fighters[0].pilot).toMatchObject({ downed: 2, mentored: 2 });
    expect(pilotExperience(ic.fighters[0].pilot)).toBe(4);
  });

  it('наставник — за припискою в будь-якому стані; інший ангар — без бонусу', () => {
    const { ic, geo } = hangar();
    const ace = addFighter(ic, geo, 'north');
    ace.pilot.downed = 8;
    ace.status = 'ремонт';
    ace.repairTicksLeft = 3;
    killWith(ic, geo, 1, 'u1');
    expect(ic.fighters[0].pilot.mentored).toBe(1);
    ace.status = 'погоня'; // і в повітрі — за припискою
    killWith(ic, geo, 1, 'u0');
    expect(ic.fighters[0].pilot.mentored).toBe(2);
    ace.region = 'west';
    killWith(ic, geo, 1, 'u2');
    expect(ic.fighters[0].pilot).toMatchObject({ downed: 3, mentored: 2 });
  });

  it('досвід 7 + 2 = 9 — ★★; з ★★ бонус припиняється, накопичене лишається; без наставника поля немає', () => {
    const { ic, geo } = hangar();
    ic.fighters[0].pilot.downed = 7;
    addFighter(ic, geo, 'north').pilot.downed = 8;
    killWith(ic, geo, 1, 'u1');
    expect(ic.fighters[0].pilot).toMatchObject({ downed: 8, mentored: 1 });
    expect(pilotLevel(ic.fighters[0].pilot)).toBe(2);
    killWith(ic, geo, 1, 'u2');
    expect(ic.fighters[0].pilot).toMatchObject({ downed: 9, mentored: 1 });
    killWith(ic, geo, 2, 'u3'); // Ас поруч з Асом — без бонусу
    expect(ic.fighters[1].pilot).toEqual({ callsign: ic.fighters[1].pilot.callsign, downed: 9 });
  });
});

describe('п68.2: сейв (ADR-0331 кандидатне 7)', () => {
  it('навички й наставництво переживають save → load → save байт-у-байт', () => {
    const p = createParty(11);
    const f = p.intercept.fighters[0];
    f.pilot.downed = 6;
    f.pilot.mentored = 3;
    choosePilotSkill(p.intercept, 1, 1, 'evasion');
    choosePilotSkill(p.intercept, 1, 2, 'toughness');
    const json = serializeParty(p, 'T');
    const q = deserializeParty(json);
    expect(q.intercept.fighters[0]).toMatchObject({ hp: 5, pilot: { downed: 6, mentored: 3, skills: ['evasion', 'toughness'] } });
    expect(serializeParty(q, 'T')).toBe(json);
  });

  it('зіпсовані навички чи наставництво — відмова «перехоплення»', () => {
    const ok = JSON.parse(serializeParty(createParty(11), 'T'));
    const spoils: ((pl: Record<string, unknown>) => void)[] = [
      (pl) => (pl.mentored = -1),
      (pl) => (pl.mentored = 1.5),
      (pl) => (pl.mentored = 1), // більше за збиті: +1 наставництва лише разом зі збитим
      (pl) => (pl.skills = []),
      (pl) => (pl.skills = 'accuracy'),
      (pl) => (pl.skills = ['accuracy']), // Курсант — звання не досягнуто
      (pl) => ((pl.downed = 3), (pl.skills = ['toughness'])), // не з пари ★
      (pl) => ((pl.downed = 8), (pl.skills = ['accuracy', 'accuracy'])),
      (pl) => ((pl.downed = 8), (pl.skills = ['accuracy', 'fly'])),
      (pl) => ((pl.downed = 2), (pl.mentored = 0), (pl.skills = ['accuracy'])),
    ];
    for (const spoil of spoils) {
      const d = structuredClone(ok);
      spoil(d.state.intercept.fighters[0].pilot);
      expect(() => deserializeParty(JSON.stringify(d)), JSON.stringify(d.state.intercept.fighters[0].pilot)).toThrow(
        'Пошкоджені дані збереження: перехоплення'
      );
    }
    // аудит PR #1129: старий формат (до v9) з `pilot: null` — межа HP без пілота, не TypeError
    const old = structuredClone(ok);
    old.version = 3;
    old.state.intercept.fighters[0].pilot = null;
    let err: unknown = null;
    try {
      deserializeParty(JSON.stringify(old));
    } catch (e) {
      err = e;
    }
    expect(err).not.toBeInstanceOf(TypeError);
    const d = structuredClone(ok);
    Object.assign(d.state.intercept.fighters[0].pilot, { downed: 2, mentored: 1, skills: ['evasion'] }); // досвід 3 — ★
    expect(deserializeParty(JSON.stringify(d)).intercept.fighters[0].pilot.skills).toEqual(['evasion']);
  });
});
