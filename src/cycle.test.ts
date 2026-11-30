// src/cycle.test.ts
// Фаза 2, П8: інтеграційні тести повного циклу гри — як у шарі застосунку (main.ts):
//   геосцена (geo.ts) → місія (mission.ts) → бій (combat.ts через bot.autoBattle)
//   → результат (squad.applyMissionResult + mission.completeMission) → геосцена.
// ADR-0002: ядро чисте — тест іде лише через публічне API, без DOM.
// ADR-0003: детермінізм — фіксовані сіди; geo.rng не витягається місією.
// ADR-0008: ростер персистентний між місіями, перма-смерть наскрізна.
// Тест не дублює юніт-тести модулів: він перевіряє зв'язки шарів,
// інваріанти циклу (заморожений час, цілісність ростеру, події геосцени).

import { describe, expect, it } from 'vitest';
import { advanceTime, createGeoGame, geoTick, missionTargets, type GeoEvent, type GeoState, type Probe } from './core/geo';
import { completeMission, createMission, missionOutcome, type Mission } from './core/mission';
import {
  applyMissionResult,
  createRoster,
  hireSoldier,
  hospitalTick,
  isBankrupt,
  missionSquad,
  readySoldiers,
  type Roster,
} from './core/squad';
import { createEconomy, spend } from './core/economy';
import { autoBattle } from './core/ai-bot';
import { createIntercept, interceptRound, interceptTick, startIntercept } from './core/intercept';

// Геопартія, де перший НЛО вже приземлився в зоні радара (кандидат на місію).
// Спавн кожен тік (spawnChance: 1) — ціль не довго чекати; сід фіксований → детермінізм.
function geoWithTarget(seed = 11, ticks = 48 * 20): { geo: GeoState; probe: Probe } {
  const geo = createGeoGame({ seed, spawnChance: 1 });
  for (let t = 0; t < ticks; t++) {
    geoTick(geo);
    const target = missionTargets(geo)[0];
    if (target) return { geo, probe: target };
  }
  throw new Error('за ' + ticks + ' тіків жодного НЛО в зоні радара (seed ' + seed + ')');
}

// Загін із ростеру, посилений до практично гарантованої перемоги:
// точність під стелею ADR-0004 (HIT_CHANCE_CAP) і запас HP — звичайні поля Unit.
function strongSquad(roster: Roster): Mission['state']['units'] {
  const squad = missionSquad(roster);
  for (const u of squad) {
    u.firingAccuracy = 0.95;
    u.maxHp = 30;
    u.hp = 30;
  }
  return squad;
}

// Приречений загін: 1 HP і мінімальна точність — практично гарантована поразка.
function doomedSquad(roster: Roster): Mission['state']['units'] {
  const squad = missionSquad(roster);
  for (const u of squad) {
    u.firingAccuracy = 0.02;
    u.maxHp = 1;
    u.hp = 1;
  }
  return squad;
}

// Звуження результату бою до фінального ('триває' — це помилка сценарію, бій мав завершитись).
function finalOutcome(outcome: ReturnType<typeof missionOutcome>): Exclude<ReturnType<typeof missionOutcome>, 'триває'> {
  if (outcome === 'триває') throw new Error('бій не завершився за ліміт півходів');
  return outcome;
}

// Зняти події місії з логу геосцени (порівняння траєкторій різних партій).
function withoutMissionEvents(log: GeoEvent[]): GeoEvent[] {
  return log.filter((e) => e.type !== 'mission_won' && e.type !== 'mission_lost');
}

describe('інтеграція: повний цикл (геосцена → місія → бій → результат)', () => {
  it('вікно місії: НЛО виявляється радаром і приземляється', () => {
    const { geo, probe } = geoWithTarget();
    expect(probe.detected).toBe(true);
    expect(probe.status).toBe('приземлився');
    expect(geo.log.some((e) => e.type === 'probe_detected' && e.probeId === probe.id)).toBe(true);
    expect(geo.log.some((e) => e.type === 'probe_landed' && e.probeId === probe.id)).toBe(true);
  });

  it('перемога: НЛО зачищено, поранені йдуть у лікарню і одужують тіками; час заморожено під час бою', () => {
    // п26.4 (ADR-0216): висадка за сідом міняє бій сіду 11 (боєць гине) — сід 12: перемога без втрат, є поранений
    const { geo, probe } = geoWithTarget(12);
    const roster = createRoster();
    const mission = createMission(geo, probe.id, { squad: strongSquad(roster) });
    expect(mission.briefing.probeId).toBe(probe.id);
    expect(mission.briefing.minute).toBe(geo.minute);

    const minuteBefore = geo.minute;
    const res = autoBattle(mission.state, 240);
    const outcome = finalOutcome(res.outcome);
    expect(outcome).toBe('перемога');
    expect(res.halfTurns).toBeGreaterThan(0);
    expect(geo.minute).toBe(minuteBefore); // геосцена не тікає, поки триває бій

    const aftermath = applyMissionResult(roster, mission.state);
    completeMission(geo, mission.briefing.probeId, outcome);

    // наслідки для геосцени: НЛО зник, подія «зачищено»
    expect(geo.probes.find((u) => u.id === probe.id)).toBeUndefined();
    expect(geo.log.at(-1)).toMatchObject({ type: 'mission_won', probeId: probe.id, minute: geo.minute });

    // наслідки для ростеру (ADR-0021): миттєвого лікування немає — виживший
    // або боєготовий, або поранений у лікарні на (maxHp − hp) × 2 тиків
    expect(aftermath.lost).toHaveLength(0);
    expect(aftermath.survivors).toHaveLength(3);
    for (const s of aftermath.survivors) {
      expect(s.overwatch).toBe(false);
      expect(roster.soldiers).toContain(s);
      if (s.hp < s.maxHp) {
        expect(aftermath.wounded).toContain(s);
        expect(roster.hospital[s.id]).toBe((s.maxHp - s.hp) * 2);
      } else {
        expect(roster.hospital[s.id]).toBeUndefined();
      }
    }
    // бій справді був: хтось із солдатів мав убивства (стаж ветерана, ADR-0008)
    expect(mission.state.units.some((u) => u.side === 'player' && u.kills > 0)).toBe(true);

    // поранені не потрапляють у наступний загін (ADR-0021)
    expect(missionSquad(roster).every((s) => roster.hospital[s.id] === undefined)).toBe(true);

    // одужання тіками геосцени: після максимального терміну лікарня порожня
    const maxTicks = Math.max(0, ...aftermath.wounded.map((s) => roster.hospital[s.id]));
    for (let i = 0; i < maxTicks; i++) hospitalTick(roster);
    expect(Object.keys(roster.hospital)).toEqual([]);
    for (const s of aftermath.survivors) expect(s.hp).toBe(s.maxHp);
    expect(readySoldiers(roster)).toHaveLength(6);
  });

  it('поразка: перма-смерть у ростері, НЛО лишається, місію можна повторити', () => {
    const { geo, probe } = geoWithTarget(23);
    const roster = createRoster();
    const mission = createMission(geo, probe.id, { squad: doomedSquad(roster) });
    const res = autoBattle(mission.state, 240);
    const outcome = finalOutcome(res.outcome);
    expect(outcome).toBe('поразка');

    const aftermath = applyMissionResult(roster, mission.state);
    completeMission(geo, mission.briefing.probeId, outcome);

    // перма-смерть: весь загін вилучено, ростер порідів
    expect(aftermath.lost).toHaveLength(3);
    expect(aftermath.survivors).toHaveLength(0);
    expect(roster.soldiers.map((s) => s.id)).toEqual(['s4', 's5', 's6']);

    // НЛО лишається активним до кінця вікна
    expect(geo.probes.find((u) => u.id === probe.id)).toBeDefined();
    expect(geo.log.at(-1)).toMatchObject({ type: 'mission_lost', probeId: probe.id });

    // повторна місія тим самим НЛО — з решти ростеру
    const second = createMission(geo, probe.id, { squad: doomedSquad(roster) });
    expect(second.briefing.probeId).toBe(probe.id);
    expect(second.state.units.filter((u) => u.side === 'player').map((u) => u.id)).toEqual(['s4', 's5', 's6']);

    // вікно закінчується — НЛО відлітає, місія більше недоступна
    advanceTime(geo, 48 * 20);
    expect(geo.probes.find((u) => u.id === probe.id)).toBeUndefined();
    expect(geo.log.some((e) => e.type === 'probe_left' && e.probeId === probe.id)).toBe(true);
    expect(() => createMission(geo, probe.id)).toThrow();
  });
});

describe('інтеграція: детермінізм і ізоляція шарів', () => {
  it('той самий хід гри — байт-у-байт той самий бій', () => {
    const run = () => {
      const { geo, probe } = geoWithTarget(11);
      const mission = createMission(geo, probe.id, { squad: strongSquad(createRoster()) });
      const res = autoBattle(mission.state, 240);
      return {
        outcome: res.outcome,
        halfTurns: res.halfTurns,
        units: mission.state.units.map((u) => ({ id: u.id, hp: u.hp, ap: u.ap, pos: u.pos, alive: u.alive, kills: u.kills })),
        log: mission.state.log,
      };
    };
    const a = run();
    const b = run();
    expect(b.outcome).toBe(a.outcome);
    expect(b.halfTurns).toBe(a.halfTurns);
    expect(JSON.stringify(b.units)).toBe(JSON.stringify(a.units));
    expect(JSON.stringify(b.log)).toBe(JSON.stringify(a.log));
  });

  it('місія не витягає geo.rng: траєкторія геосцени не залежить від бою', () => {
    const a = geoWithTarget(11).geo;
    const b = geoWithTarget(11).geo;
    const target = missionTargets(a)[0];

    // партія A: повний цикл (поразка — НЛО лишається, тож траєкторії можна порівнювати)
    const mission = createMission(a, target.id, { squad: doomedSquad(createRoster()) });
    const res = autoBattle(mission.state, 240);
    const outcome = finalOutcome(res.outcome);
    expect(outcome).toBe('поразка');
    completeMission(a, target.id, outcome);

    // обидві партії йдуть далі однаковим ходом
    advanceTime(a, 96);
    advanceTime(b, 96);

    expect(a.minute).toBe(b.minute);
    expect(JSON.stringify(a.probes)).toBe(JSON.stringify(b.probes));
    expect(JSON.stringify(withoutMissionEvents(a.log))).toBe(JSON.stringify(withoutMissionEvents(b.log)));
  });
});

describe('інтеграція: економіка і лікарня (П4.4, ADR-0021)', () => {
  // Два програші поспіль висмоктують ростер (6 солдатів → 0);
  // наявних грошей (300 − витрати) не вистачає на третій найм → банкрутство.
  it('банкрутство настає на тіку геосцени: боєготових немає і грошей на найм немає', () => {
    const econ = createEconomy();
    const roster = createRoster();
    const { geo } = geoWithTarget(11);

    // два програші: усі 6 солдатів гинуть (перма-смерть)
    for (let missionNo = 0; missionNo < 2; missionNo++) {
      const target = missionTargets(geo)[0];
      expect(target).toBeDefined();
      const mission = createMission(geo, target.id, { squad: doomedSquad(roster) });
      const res = autoBattle(mission.state, 240);
      const outcome = finalOutcome(res.outcome);
      expect(outcome).toBe('поразка');
      applyMissionResult(roster, mission.state);
      completeMission(geo, target.id, outcome);
    }
    expect(roster.soldiers).toEqual([]);

    // гроші витрачено (лишилось 50 < HIRE_PRICE) — найм неможливий
    spend(econ, 250);
    expect(isBankrupt(econ, roster)).toBe(true);

    // перевірка на тіку геосцени: кінець партії фіксується під час руху часу
    geoTick(geo);
    expect(isBankrupt(econ, roster)).toBe(true);
  });

  it('поранені в лікарні + нестача грошей: найм рятує партію', () => {
    const econ = createEconomy();
    const roster = createRoster(3);
    // усі троє поранені важко (1 HP лишилось → 18 тиків одужання кожен)
    for (const s of roster.soldiers) s.hp = 1;
    roster.hospital['s1'] = 18;
    roster.hospital['s2'] = 18;
    roster.hospital['s3'] = 18;
    expect(readySoldiers(roster)).toHaveLength(0);
    expect(isBankrupt(econ, roster)).toBe(false); // 300 ≥ 100 — найм доступний

    hireSoldier(econ, roster);
    expect(readySoldiers(roster)).toHaveLength(1);
    expect(isBankrupt(econ, roster)).toBe(false);

    spend(econ, 150); // лишається 50
    expect(isBankrupt(econ, roster)).toBe(false); // найманий боєготовий

    // одужання: 18 тиків — усі ветерани повертаються в стрій
    for (let i = 0; i < 18; i++) hospitalTick(roster);
    expect(Object.keys(roster.hospital)).toEqual([]);
    expect(readySoldiers(roster)).toHaveLength(4);
  });
});

// П7.3 (ADR-0032): наскрізний цикл «перехоплення → збиття → місія на місці падіння».
// Події перехоплення пишуться в geo.log (туман: лише про виявлені — запуск можливий
// лише на виявлений НЛО); збитий НЛО сидить на місці падіння зі статусом «збитий»
// і стає тактичною місією через missionTargets — правила mission.ts без змін.
describe('інтеграція П7.3: перехоплення → збиття → місія на падінні', () => {
  it('наскрізний цикл: погоня → бій → збитий → missionTargets → тактична місія → перемога', () => {
    const geo = createGeoGame({ seed: 42, spawnChance: 1 });
    const ic = createIntercept(7);
    // дочекатися виявленого НЛО у повітрі (spawnChance: 1 — ціль не довго чекати)
    let target: Probe | undefined;
    for (let t = 0; t < 48 * 20 && !target; t++) {
      geoTick(geo);
      target = geo.probes.find((u) => u.detected && u.status === 'летить');
    }
    expect(target).toBeDefined();
    const probeId = target!.id;
    // перехоплення: погоня на тіках геосцени, бій, раунди до результату
    startIntercept(ic, geo, probeId);
    let guard = 0;
    while (guard++ < 500) {
      if (ic.fighters[0].status === 'погоня') {
        geoTick(geo);
        interceptTick(ic, geo);
      } else if (ic.fighters[0].status === 'бій') {
        interceptRound(ic, geo, 'впритул');
      } else {
        break;
      }
    }
    // винищувач міг піти в ремонт (пошкодження) — тоді збиття не сталося; для
    // наскрізного сценарію гарантуємо збиття: боєготовий б'є поки не зіб'є
    if (ic.fighters[0].status !== 'на базі' || !geo.probes.some((u) => u.id === probeId && u.status === 'збитий')) {
      throw new Error('сценарій не привів до збиття — перевірити константи/сід');
    }
    const shotDown = geo.probes.find((u) => u.id === probeId)!;
    expect(shotDown.status).toBe('збитий');
    expect(shotDown.landedTicksLeft).toBe(0);
    // збитий НЕ зникає сам тіками геосцени — чекає тактичної місії
    const minuteAtCrash = geo.minute;
    for (let t = 0; t < 100; t++) geoTick(geo);
    expect(geo.probes.find((u) => u.id === probeId)?.status).toBe('збитий');
    // події перехоплення — у geo.log (туман: НЛО був виявлений)
    expect(geo.log.some((e) => e.type === 'intercept_start' && e.probeId === probeId)).toBe(true);
    expect(geo.log.some((e) => e.type === 'probe_shot_down' && e.probeId === probeId)).toBe(true);
    // місія на місці падіння — через missionTargets, правила mission.ts без змін
    const missionTarget = missionTargets(geo).find((u) => u.id === probeId);
    expect(missionTarget).toBeDefined();
    expect(missionTarget!.pos).toEqual(shotDown.pos);
    const roster = createRoster();
    const mission = createMission(geo, probeId, { squad: strongSquad(roster) });
    const res = autoBattle(mission.state, 240);
    const outcome = finalOutcome(res.outcome);
    expect(outcome).toBe('перемога');
    applyMissionResult(roster, mission.state);
    completeMission(geo, probeId, outcome);
    // після перемоги у місії на падінні — НЛО зник з геосцени
    expect(geo.probes.find((u) => u.id === probeId)).toBeUndefined();
    expect(geo.log.at(-1)).toMatchObject({ type: 'mission_won', probeId, minute: geo.minute });
    expect(geo.minute).toBeGreaterThan(minuteAtCrash);
  });
});
