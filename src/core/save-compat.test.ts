// src/core/save-compat.test.ts
// П12.6 (Фаза 12, ADR-0064/0026): сейв-сумісність партій ≤0.3.0 — критерії 1 і 3
// кроку. Фікстура — РЕАЛЬНИЙ serializeParty кодом ДО перейменувань П12.6 (сід 42,
// «норма»): українські значення ProjectId/ItemId виступають ключами у сейві
// (completed/store/queue/логи). Після П12.6 ключі каталогів англійські, назви —
// відображувані значення; сейви ≤0.3.0 мігруються при завантаженні (save.ts,
// LEGACY_PROJECT_KEYS), version 1 не зростала (ADR-0026); п16.2 — v2 з міграцією кар'єр (кінець файла).
//
// Генерація фікстури (детермінований сценарій, код до серії П12.6):
// createParty(42) → 60 тіків → 2 техноманти, старт «аптечки» і «оптичного
// прицілу» (пул +47 — завершуються обидва) → 96 тіків → 2 замовлення «аптечки»
// (перше домотоване до 1 тіка) → екіпірування s1 → старт «осколкової гранати»
// (Т2) → замовлення «оптичного прицілу» → найм s7 → 24 тіки → serializeParty.
//
// Критерій 3: продовження партії (96 тіків у контурі partyTick шару застосунку)
// — послідовність ВИДІВ подій і rng.state байт-у-байт як до перейменувань
// (golden знято з коду до серії); payloads з перейменованими ключами —
// відображувані тексти, порядок і rng — незмінні (EARS П12.6).

import { describe, expect, it } from 'vitest';
import { advanceTime } from './geo';
import { economyTick } from './economy';
import { researchTick } from './research';
import { workshopTick } from './workshop';
import { hospitalTick } from './squad';
import { interceptTick, repairTick } from './intercept';
import { campaignTick } from './campaign';
import { createParty, deserializeParty, migrateThreat, SAVE_VERSION, serializeParty, TUT_KEYS, type Party } from './save';
import { awaitingRole, BIOGRAPHIES, CALLSIGNS, rankOf } from './career';

// Сейс-фікстура ≤0.3.0 (див. шапку; відображувані назви — ДО мапи ADR-0064).
const FIXTURE = `{"version":1,"seed":42,"savedAt":"2026-10-18T12:00:00.000Z","state":{"geo":{"rngState":1177001285,"minute":5460,"base":{"x":8,"y":4},"probes":[],"log":[{"type":"probe_spawned","probeId":"probe1","kind":"розвідник","pos":{"x":13,"y":0},"minute":570},{"type":"probe_move","probeId":"probe1","from":{"x":13,"y":0},"to":{"x":12,"y":0},"minute":570},{"type":"probe_detected","probeId":"probe1","pos":{"x":12,"y":0},"minute":570},{"type":"probe_move","probeId":"probe1","from":{"x":12,"y":0},"to":{"x":11,"y":0},"minute":600},{"type":"probe_move","probeId":"probe1","from":{"x":11,"y":0},"to":{"x":10,"y":0},"minute":630},{"type":"probe_move","probeId":"probe1","from":{"x":10,"y":0},"to":{"x":9,"y":0},"minute":660},{"type":"probe_landed","probeId":"probe1","pos":{"x":9,"y":0},"minute":660},{"type":"probe_spawned","probeId":"probe2","kind":"розвідник","pos":{"x":13,"y":3},"minute":750},{"type":"probe_move","probeId":"probe2","from":{"x":13,"y":3},"to":{"x":12,"y":3},"minute":750},{"type":"probe_detected","probeId":"probe2","pos":{"x":12,"y":3},"minute":750},{"type":"probe_move","probeId":"probe2","from":{"x":12,"y":3},"to":{"x":12,"y":2},"minute":780},{"type":"probe_landed","probeId":"probe2","pos":{"x":12,"y":2},"minute":780},{"type":"probe_left","probeId":"probe1","minute":900},{"type":"probe_left","probeId":"probe2","minute":1020},{"type":"day","day":2,"minute":1440},{"type":"probe_spawned","probeId":"probe3","kind":"розвідник","pos":{"x":7,"y":4},"minute":1560},{"type":"probe_move","probeId":"probe3","from":{"x":7,"y":4},"to":{"x":8,"y":4},"minute":1560},{"type":"probe_detected","probeId":"probe3","pos":{"x":8,"y":4},"minute":1560},{"type":"probe_move","probeId":"probe3","from":{"x":8,"y":4},"to":{"x":9,"y":4},"minute":1590},{"type":"probe_move","probeId":"probe3","from":{"x":9,"y":4},"to":{"x":10,"y":4},"minute":1620},{"type":"probe_move","probeId":"probe3","from":{"x":10,"y":4},"to":{"x":11,"y":4},"minute":1650},{"type":"probe_move","probeId":"probe3","from":{"x":11,"y":4},"to":{"x":11,"y":3},"minute":1680},{"type":"probe_move","probeId":"probe3","from":{"x":11,"y":3},"to":{"x":12,"y":3},"minute":1710},{"type":"probe_move","probeId":"probe3","from":{"x":12,"y":3},"to":{"x":12,"y":2},"minute":1740},{"type":"probe_move","probeId":"probe3","from":{"x":12,"y":2},"to":{"x":13,"y":2},"minute":1770},{"type":"probe_move","probeId":"probe3","from":{"x":13,"y":2},"to":{"x":13,"y":1},"minute":1800},{"type":"probe_move","probeId":"probe3","from":{"x":13,"y":1},"to":{"x":14,"y":1},"minute":1830},{"type":"probe_move","probeId":"probe3","from":{"x":14,"y":1},"to":{"x":14,"y":0},"minute":1860},{"type":"probe_landed","probeId":"probe3","pos":{"x":14,"y":0},"minute":1860},{"type":"probe_left","probeId":"probe3","minute":2100},{"type":"day","day":3,"minute":2880},{"type":"probe_spawned","probeId":"probe4","kind":"збирач","pos":{"x":10,"y":7},"minute":3180},{"type":"probe_move","probeId":"probe4","from":{"x":10,"y":7},"to":{"x":10,"y":6},"minute":3180},{"type":"probe_detected","probeId":"probe4","pos":{"x":10,"y":6},"minute":3180},{"type":"probe_move","probeId":"probe4","from":{"x":10,"y":6},"to":{"x":10,"y":5},"minute":3240},{"type":"probe_move","probeId":"probe4","from":{"x":10,"y":5},"to":{"x":11,"y":5},"minute":3300},{"type":"probe_move","probeId":"probe4","from":{"x":11,"y":5},"to":{"x":11,"y":4},"minute":3360},{"type":"probe_move","probeId":"probe4","from":{"x":11,"y":4},"to":{"x":12,"y":4},"minute":3420},{"type":"probe_spawned","probeId":"probe5","kind":"розвідник","pos":{"x":15,"y":4},"minute":3480},{"type":"probe_move","probeId":"probe4","from":{"x":12,"y":4},"to":{"x":12,"y":3},"minute":3480},{"type":"probe_move","probeId":"probe5","from":{"x":15,"y":4},"to":{"x":15,"y":3},"minute":3480},{"type":"probe_move","probeId":"probe5","from":{"x":15,"y":3},"to":{"x":15,"y":2},"minute":3510},{"type":"probe_move","probeId":"probe4","from":{"x":12,"y":3},"to":{"x":13,"y":3},"minute":3540},{"type":"probe_move","probeId":"probe5","from":{"x":15,"y":2},"to":{"x":15,"y":1},"minute":3540},{"type":"probe_landed","probeId":"probe5","pos":{"x":15,"y":1},"minute":3540},{"type":"probe_move","probeId":"probe4","from":{"x":13,"y":3},"to":{"x":13,"y":2},"minute":3600},{"type":"probe_move","probeId":"probe4","from":{"x":13,"y":2},"to":{"x":14,"y":2},"minute":3660},{"type":"probe_move","probeId":"probe4","from":{"x":14,"y":2},"to":{"x":14,"y":1},"minute":3720},{"type":"probe_landed","probeId":"probe4","pos":{"x":14,"y":1},"minute":3720},{"type":"probe_left","probeId":"probe5","minute":3780},{"type":"probe_left","probeId":"probe4","minute":4200},{"type":"day","day":4,"minute":4320}],"spawnChance":0.03,"maxProbes":3,"nextId":6},"roster":{"soldiers":[{"name":"Іван","hp":10,"maxHp":10,"ap":10,"maxAp":10,"firingAccuracy":0.6,"weapon":{"name":"АР-14 «Гарт»","damage":[3,6],"range":12,"modes":{"auto":{"apCost":4,"accuracyMod":0.5,"shots":3},"snap":{"apCost":3,"accuracyMod":0.8,"shots":1},"aimed":{"apCost":5,"accuracyMod":1.15,"shots":1}}},"alive":true,"kills":0,"overwatch":false,"id":"s1","side":"player","pos":{"x":0,"y":0}},{"name":"Олена","hp":10,"maxHp":10,"ap":10,"maxAp":10,"firingAccuracy":0.6,"weapon":{"name":"АР-14 «Гарт»","damage":[3,6],"range":12,"modes":{"auto":{"apCost":4,"accuracyMod":0.5,"shots":3},"snap":{"apCost":3,"accuracyMod":0.8,"shots":1},"aimed":{"apCost":5,"accuracyMod":1.15,"shots":1}}},"alive":true,"kills":0,"overwatch":false,"id":"s2","side":"player","pos":{"x":0,"y":0}},{"name":"Тарас","hp":10,"maxHp":10,"ap":10,"maxAp":10,"firingAccuracy":0.6,"weapon":{"name":"АР-14 «Гарт»","damage":[3,6],"range":12,"modes":{"auto":{"apCost":4,"accuracyMod":0.5,"shots":3},"snap":{"apCost":3,"accuracyMod":0.8,"shots":1},"aimed":{"apCost":5,"accuracyMod":1.15,"shots":1}}},"alive":true,"kills":0,"overwatch":false,"id":"s3","side":"player","pos":{"x":0,"y":0}},{"name":"Марія","hp":10,"maxHp":10,"ap":10,"maxAp":10,"firingAccuracy":0.6,"weapon":{"name":"АР-14 «Гарт»","damage":[3,6],"range":12,"modes":{"auto":{"apCost":4,"accuracyMod":0.5,"shots":3},"snap":{"apCost":3,"accuracyMod":0.8,"shots":1},"aimed":{"apCost":5,"accuracyMod":1.15,"shots":1}}},"alive":true,"kills":0,"overwatch":false,"id":"s4","side":"player","pos":{"x":0,"y":0}},{"name":"Богдан","hp":10,"maxHp":10,"ap":10,"maxAp":10,"firingAccuracy":0.6,"weapon":{"name":"АР-14 «Гарт»","damage":[3,6],"range":12,"modes":{"auto":{"apCost":4,"accuracyMod":0.5,"shots":3},"snap":{"apCost":3,"accuracyMod":0.8,"shots":1},"aimed":{"apCost":5,"accuracyMod":1.15,"shots":1}}},"alive":true,"kills":0,"overwatch":false,"id":"s5","side":"player","pos":{"x":0,"y":0}},{"name":"Софія","hp":10,"maxHp":10,"ap":10,"maxAp":10,"firingAccuracy":0.6,"weapon":{"name":"АР-14 «Гарт»","damage":[3,6],"range":12,"modes":{"auto":{"apCost":4,"accuracyMod":0.5,"shots":3},"snap":{"apCost":3,"accuracyMod":0.8,"shots":1},"aimed":{"apCost":5,"accuracyMod":1.15,"shots":1}}},"alive":true,"kills":0,"overwatch":false,"id":"s6","side":"player","pos":{"x":0,"y":0}},{"name":"Дмитро","hp":10,"maxHp":10,"ap":10,"maxAp":10,"firingAccuracy":0.6,"weapon":{"name":"АР-14 «Гарт»","damage":[3,6],"range":12,"modes":{"auto":{"apCost":4,"accuracyMod":0.5,"shots":3},"snap":{"apCost":3,"accuracyMod":0.8,"shots":1},"aimed":{"apCost":5,"accuracyMod":1.15,"shots":1}}},"alive":true,"kills":0,"overwatch":false,"id":"s7","side":"player","pos":{"x":0,"y":0}}],"hired":7,"hospital":{}},"econ":{"money":3685,"lastAllowanceDay":3,"log":[{"type":"allowance","day":1,"amount":75},{"type":"spend","amount":100},{"type":"spend","amount":100},{"type":"spend","amount":100},{"type":"spend","amount":90},{"type":"allowance","day":2,"amount":75},{"type":"spend","amount":40},{"type":"allowance","day":3,"amount":75},{"type":"spend","amount":40},{"type":"spend","amount":40},{"type":"spend","amount":40},{"type":"spend","amount":140},{"type":"spend","amount":50},{"type":"spend","amount":100}]},"intercept":{"rngState":42,"fighter":{"hp":4,"pos":{"x":0,"y":0},"status":"на базі","targetId":null},"probeHp":{},"activeProbeId":null,"round":0,"log":[]},"campaign":{"status":"триває","preset":"норма","score":null,"victoryDay":null},"hints":{"intercept":false,"mission":false,"repair":false},"research":{"scientists":[{"id":"в1","name":"Зінаїда"},{"id":"в2","name":"Ярослав"}],"hired":2,"slots":2,"active":[{"id":"осколкова граната","invested":4}],"completed":["оптичний приціл","аптечка"],"pool":0,"lastSalaryDay":3,"log":[{"type":"hire","name":"Зінаїда"},{"type":"hire","name":"Ярослав"},{"type":"project_started","id":"аптечка"},{"type":"project_started","id":"оптичний приціл"},{"type":"salary","day":2,"amount":40},{"type":"points","day":2,"amount":2},{"type":"project_completed","id":"оптичний приціл"},{"type":"project_completed","id":"аптечка"},{"type":"salary","day":3,"amount":40},{"type":"points","day":3,"amount":2},{"type":"project_started","id":"осколкова граната"}]},"workshop":{"queue":[{"id":"оптичний приціл","ticksLeft":7}],"store":{"аптечка":1,"осколкова граната":0,"оптичний приціл":0,"легка броня":0,"гарматний модуль":0},"equipped":{"s1":{"armor":false,"optics":false,"medkit":true,"grenade":false}},"log":[{"type":"order","id":"аптечка","ticks":12},{"type":"order","id":"аптечка","ticks":12},{"type":"produced","id":"аптечка"},{"type":"equip","soldierId":"s1","id":"аптечка"},{"type":"order","id":"оптичний приціл","ticks":20},{"type":"produced","id":"аптечка"}]}}}`;

// Контур тіка партії — дзеркало partyTick у main.ts (порядок викликів фіксований,
// ADR-0003: жоден виклик не витягує geo.rng, траєкторія не залежить від перейменувань).
function tickAll(p: Party): void {
  advanceTime(p.geo, 1);
  economyTick(p.econ, p.geo, p.campaign.preset);
  researchTick(p.research, p.econ, p.geo, p.campaign.preset);
  workshopTick(p.workshop);
  hospitalTick(p.roster);
  interceptTick(p.intercept, p.geo);
  repairTick(p.intercept, p.geo);
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
}

const kinds = (arr: ReadonlyArray<{ type: string }>): string[] => arr.map((e) => e.type);

describe('П12.6: сейви ≤0.3.0 вантажаться (критерій 1)', () => {
  it('ключі каталогів мігруються: протоколи/предмети/склад/черга/логи — стан у памʼяті як у нової партії', () => {
    const p = deserializeParty(FIXTURE);
    // наука: завершені протоколи — англійські ключі, порядок збережено
    expect(p.research.completed).toEqual(['optics', 'medkit']);
    expect(p.research.active).toEqual([{ id: 'grenade', invested: 4 }]);
    expect(p.research.scientists).toHaveLength(2);
    expect(p.research.pool).toBe(0);
    expect(p.research.lastSalaryDay).toBe(3);
    // лог подій науки: id подій project_* — мігровані ключі, види і порядок — ті самі
    expect(kinds(p.research.log)).toEqual([
      'hire',
      'hire',
      'project_started',
      'project_started',
      'salary',
      'points',
      'project_completed',
      'project_completed',
      'salary',
      'points',
      'project_started',
    ]);
    expect(p.research.log[2]).toEqual({ type: 'project_started', id: 'medkit' });
    expect(p.research.log[6]).toEqual({ type: 'project_completed', id: 'optics' });
    expect(p.research.log[10]).toEqual({ type: 'project_started', id: 'grenade' });
    // «Кузня»: черга, склад (нулі мержаться з emptyStore), екіпірування
    expect(p.workshop.queue).toEqual([{ id: 'optics', ticksLeft: 7 }]);
    expect(p.workshop.store).toEqual({
      medkit: 1,
      grenade: 0,
      optics: 0,
      armor: 0,
      'gun-module': 0,
      'armor-plates': 0, // п59.2 (ADR-0314)
      'sensor-mast': 0, // п67.2 (ADR-0329)
      afterburner: 0,
      venom: 0, // п75.3 (ADR-0352)
      fuse: 0,
      web: 0,
      cloak: 0,
      rune: 0,
      blink: 0,
      'breach-charge': 0,
      shotgun: 0,
      sniper: 0,
      mg: 0,
      stim: 0,
      shield: 0,
      elixir: 0, // п22.7 (ADR-0189)
      launcher: 0, // п29.8 (ADR-0242): «Грім», «Гейзер», модулі
      jet: 0,
      scope: 0,
      mag: 0,
      'long-barrel': 0,
      'light-armor': 0, // п29.9 (ADR-0243): легка броня, глушник, шашка
      jammer: 0,
      smoke: 0,
      skylark: 0, // ADR-0366
      mole: 0, // ADR-0368
      robot: 0, // ADR-0381
    }); // п18.2, п20.4, п22.5, п29.8, п29.9: нові ключі складу — 0
    expect(p.workshop.equipped).toEqual({ s1: { armor: false, optics: false, medkit: true, grenade: false } });
    expect(kinds(p.workshop.log)).toEqual(['order', 'order', 'produced', 'equip', 'order', 'produced']);
    expect(p.workshop.log[0]).toEqual({ type: 'order', id: 'medkit', ticks: 12 });
    expect(p.workshop.log[3]).toEqual({ type: 'equip', soldierId: 's1', id: 'medkit' });
    expect(p.workshop.log[4]).toEqual({ type: 'order', id: 'optics', ticks: 20 });
    // решта партії — без змін (сід, кампанія, економіка)
    expect(p.seed).toBe(42);
    expect(p.campaign.status).toBe('триває');
    expect(p.econ.money).toBe(3685);
  });

  it('завантажена партія зберігається в новому форматі і вантажиться повторно (round-trip)', () => {
    const p = deserializeParty(FIXTURE);
    const json = serializeParty(p, 'T');
    expect(json).toContain('"completed":["optics","medkit"]');
    expect(json).toContain('"store":{"medkit":1');
    expect(json).not.toContain('аптечка');
    const again = deserializeParty(json);
    expect(again.research).toEqual(p.research);
    expect(again.workshop.store).toEqual(p.workshop.store);
    expect(again.workshop.queue).toEqual(p.workshop.queue);
  });
});

describe('П12.6: продовження сіда 42 — види подій і rng.state байт-у-байт (критерій 3)', () => {
  it('96 тіків після завантаження: порядок подій, rng і числа — як до перейменувань', () => {
    const p = deserializeParty(FIXTURE);
    const before = {
      geo: p.geo.log.length,
      econ: p.econ.log.length,
      research: p.research.log.length,
      workshop: p.workshop.log.length,
    };
    for (let i = 0; i < 96; i++) tickAll(p);
    // послідовність видів подій геосцени — байт-у-байт golden (код до серії)
    // WORLD_H 9 (фідбек П14.8): траєкторії НЛО у вищому світі — на один
    // probe_move менше до приземлення в обох серіях; rng/гроші — ті самі.
    // п19.2: події довіри регіонів пише campaignTick поверх траєкторії — golden без них, окремо нижче
    const added = p.geo.log.slice(before.geo);
    expect(kinds(added.filter((e) => e.type !== 'region_trust' && e.type !== 'region_out'))).toEqual([
      'day',
      'probe_spawned',
      'probe_move',
      'probe_detected',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_landed',
      'probe_left',
      'probe_spawned',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_landed',
      'probe_left',
      'day',
      'probe_spawned',
      'probe_move',
      'probe_detected',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_move',
      'probe_landed',
      'probe_left',
    ]);
    expect(added.filter((e) => e.type === 'region_trust' || e.type === 'region_out')).toMatchInlineSnapshot(`
      [
        {
          "delta": -30,
          "minute": 6150,
          "reason": "probe_left",
          "region": "east",
          "trust": 70,
          "type": "region_trust",
        },
        {
          "delta": -15,
          "minute": 7020,
          "reason": "probe_left",
          "region": "east",
          "trust": 55,
          "type": "region_trust",
        },
        {
          "delta": -30,
          "minute": 7950,
          "reason": "probe_left",
          "region": "east",
          "trust": 25,
          "type": "region_trust",
        },
      ]
    `);
    expect(kinds(p.econ.log.slice(before.econ))).toEqual(['allowance', 'spend', 'allowance', 'spend']);
    expect(kinds(p.research.log.slice(before.research))).toEqual(['salary', 'points', 'salary', 'points']);
    expect(kinds(p.workshop.log.slice(before.workshop))).toEqual(['produced']);
    // позиції потоку rng — байт-у-байт golden (traєкторія не залежить від перейменувань)
    expect((p.geo.rng as unknown as { state: number }).state).toBe(-1677623680);
    expect((p.intercept.rng as unknown as { state: number }).state).toBe(42);
    // числа стану — як до перейменувань
    expect(p.econ.money).toBe(3795); // Т.28 (ADR-0091): зарплата 20 → 10, два техноманти × дві доби
    expect(p.research.pool).toBe(0);
    expect(p.research.active).toEqual([{ id: 'grenade', invested: 8 }]);
    expect(p.workshop.queue).toEqual([]);
    expect(p.workshop.store).toEqual({
      medkit: 1,
      grenade: 0,
      optics: 1,
      armor: 0,
      'gun-module': 0,
      'armor-plates': 0, // п59.2 (ADR-0314)
      'sensor-mast': 0, // п67.2 (ADR-0329)
      afterburner: 0,
      venom: 0, // п75.3 (ADR-0352)
      fuse: 0,
      web: 0,
      cloak: 0,
      rune: 0,
      blink: 0,
      'breach-charge': 0,
      shotgun: 0,
      sniper: 0,
      mg: 0,
      stim: 0,
      shield: 0,
      elixir: 0, // п22.7 (ADR-0189)
      launcher: 0, // п29.8 (ADR-0242)
      jet: 0,
      scope: 0,
      mag: 0,
      'long-barrel': 0,
      'light-armor': 0, // п29.9 (ADR-0243)
      jammer: 0,
      smoke: 0,
      skylark: 0, // ADR-0366
      mole: 0, // ADR-0368
      robot: 0, // ADR-0381
    });
  });
});

// --- п16.2 (ADR-0147 п. 15, EARS 10): сейв v1 → v2 з міграцією кар'єр ---

// Сейв v1 з ветеранами: та сама фікстура, у s1 — 5 вбивств і поранення 7/10 у
// лікарні, у s2 — 2 вбивства, у s3 — чужий id (сейв не з цього коду).
function v1With(edit: (soldiers: Record<string, unknown>[], roster: Record<string, unknown>) => void): string {
  const data = JSON.parse(FIXTURE) as { state: { roster: Record<string, unknown> & { soldiers: Record<string, unknown>[] } } };
  edit(data.state.roster.soldiers, data.state.roster);
  return JSON.stringify(data);
}

describe('п16.2: сейв v1 мігрує у v2 (ADR-0147 п. 15, EARS 10)', () => {
  it('новобранці фікстури: позивні й біографії за номером, досвід 0, без ролі', () => {
    const p = deserializeParty(FIXTURE);
    expect(p.roster.soldiers.map((s) => p.roster.careers[s.id].callsign)).toEqual(CALLSIGNS.slice(0, 7));
    expect(p.roster.careers.s7).toEqual({ callsign: 'Грім', bio: BIOGRAPHIES[6], xp: 0, missions: 0, killsCounted: 0, role: null });
    expect(p.roster.soldiers.every((s) => s.maxHp === 10 && s.firingAccuracy === 0.6)).toBe(true);
  });

  it('ветерани: досвід = kills, звання з приростами, тики лікарні без змін; роль чекає вибору', () => {
    const json = v1With((soldiers, roster) => {
      soldiers[0].kills = 5;
      soldiers[0].hp = 7;
      soldiers[1].kills = 2;
      roster.hospital = { s1: 6 };
    });
    const p = deserializeParty(json);
    const [s1, s2, s3] = p.roster.soldiers;
    expect(p.roster.careers.s1).toMatchObject({ xp: 5, missions: 0, killsCounted: 5, role: null });
    expect(rankOf(p.roster.careers.s1.xp)).toBe(2); // «Сержант»: два звання понад «Рекрут»
    expect([s1.hp, s1.maxHp, s1.firingAccuracy]).toEqual([9, 12, 0.66]);
    expect(p.roster.hospital).toEqual({ s1: 6 });
    expect([s2.maxHp, s2.firingAccuracy]).toEqual([11, 0.63]);
    expect([s3.maxHp, s3.firingAccuracy]).toEqual([10, 0.6]);
    expect(awaitingRole(p.roster.careers.s1)).toBe(true);
    expect(awaitingRole(p.roster.careers.s3)).toBe(false);
  });

  it('збережена після міграції — v2; v2 вантажиться і зберігається байт-у-байт', () => {
    const p = deserializeParty(v1With((soldiers) => void (soldiers[0].kills = 5)));
    const json = serializeParty(p, 'T');
    expect(JSON.parse(json).version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBe(9); // п59.2: v9 — пілоти; п27.2: v8 — сюжетні картки; п25.2: v7 — план бази; п18.3: v3 — загроза; п19.2: v4 — довіра регіонів; п22.2: v5 — гілки кар'єри; п23.4: v6 — інциденти
    const again = deserializeParty(json);
    expect(serializeParty(again, 'T')).toBe(json);
    expect(again.roster.soldiers[0].maxHp).toBe(12); // прирости не застосовуються вдруге
  });

  it('id оперативника не «sN» у сейві v1 → відмова, як пошкоджений ростер', () => {
    const json = v1With((soldiers) => void (soldiers[2].id = 'x3'));
    expect(() => deserializeParty(json)).toThrow('Пошкоджені дані збереження: ростер');
    expect(() => deserializeParty(v1With((soldiers) => void (soldiers[2].id = 's0')))).toThrow('ростер');
  });

  it("сейв v2 без кар'єри оперативника чи з хибною роллю → відмова", () => {
    const v2 = JSON.parse(serializeParty(deserializeParty(FIXTURE), 'T'));
    const bad = (edit: (c: Record<string, Record<string, unknown>>) => void): string => {
      const d = structuredClone(v2);
      edit(d.state.roster.careers);
      return JSON.stringify(d);
    };
    const msg = "Пошкоджені дані збереження: кар'єри оперативників";
    expect(() => deserializeParty(bad((c) => delete c.s3))).toThrow(msg);
    expect(() => deserializeParty(bad((c) => (c.s1.role = 'pilot')))).toThrow(msg);
    expect(() => deserializeParty(bad((c) => (c.s1.xp = 1.5)))).toThrow(msg);
    expect(() => deserializeParty(bad((c) => (c.s1.callsign = 7)))).toThrow(msg);
    expect(() => deserializeParty(bad((c) => (c.s1.bio = 1)))).toThrow(msg);
    expect(() => deserializeParty(bad((c) => (c.s1.missions = 1.5)))).toThrow(msg);
    expect(() => deserializeParty(bad((c) => (c.s1.killsCounted = '0')))).toThrow(msg);
    // аудит PR #499: від'ємні лічильники і зараховані вбивства понад kills юніта
    expect(() => deserializeParty(bad((c) => (c.s1.xp = -1)))).toThrow(msg);
    expect(() => deserializeParty(bad((c) => (c.s1.missions = -1)))).toThrow(msg);
    expect(() => deserializeParty(bad((c) => (c.s1.killsCounted = -1)))).toThrow(msg);
    expect(() => deserializeParty(bad((c) => (c.s1.killsCounted = 1)))).toThrow(msg); // у s1 фікстури kills 0
    const noCareers = structuredClone(v2);
    delete noCareers.state.roster.careers;
    expect(() => deserializeParty(JSON.stringify(noCareers))).toThrow(msg);
    for (const role of ['sniper', 'runesmith'])
      // п73.2 (ADR-0340 п. 15): четверта роль — без зміни версії
      expect(deserializeParty(bad((c) => (c.s1.role = role))).roster.careers.s1.role).toBe(role);
  });
});

// п18.3 (ADR-0153 п. 18; EARS 9): сейв v2 (і v1 через нього) мігрує у v3 — загроза з доби
// й виграних місій, курсор — кінець журналу, «перемога» лишається перемогою.
function v2Of(p: Party, edit: (c: Record<string, unknown>) => void = () => {}): string {
  const data = JSON.parse(serializeParty(p, 'T')) as { version: number; state: { campaign: Record<string, unknown> } };
  data.version = 2;
  delete data.state.campaign.threat;
  delete data.state.campaign.threatCursor;
  delete data.state.campaign.defeatDay;
  edit(data.state.campaign);
  return JSON.stringify(data);
}

describe('п18.3: сейв v2 мігрує у v3 (ADR-0153 п. 18, EARS 9)', () => {
  it('фікстура v1 (доба 4, без перемог): загроза 2 × 3 = 6, курсор — кінець журналу', () => {
    const p = deserializeParty(FIXTURE);
    expect(p.campaign).toMatchObject({ status: 'триває', threat: 6, threatCursor: p.geo.log.length, defeatDay: null });
    expect(JSON.parse(serializeParty(p, 'T')).version).toBe(SAVE_VERSION);
  });

  it('v2: загроза = min(99, 2 × (доба − 1)) − виграні місії, не менше 0', () => {
    const p = createParty(42);
    p.geo.minute = 19 * 1440 + 30; // доба 20
    for (let i = 0; i < 5; i++) p.geo.log.push({ type: 'mission_won', probeId: 'w' + i, minute: i });
    expect(deserializeParty(v2Of(p)).campaign.threat).toBe(38 - 5);
    p.geo.minute = 2 * 1440; // доба 3: 4 − 5 → 0
    expect(deserializeParty(v2Of(p)).campaign.threat).toBe(0);
    p.geo.minute = 80 * 1440; // доба 81: 160 → межа 99 (не поразка на завантаженні)
    const late = deserializeParty(v2Of(p));
    expect(late.campaign.threat).toBe(99 - 5);
    expect(late.campaign.status).toBe('триває');
    expect(migrateThreat(late.geo)).toBe(94);
  });

  it('після міграції старі події загрозу не змінюють, нова доба — +2; сейв v3 — байт-у-байт', () => {
    const p = deserializeParty(v2Of(createParty(42)));
    expect(p.campaign.threat).toBe(0);
    for (let i = 0; i < 48; i++) tickAll(p);
    const days = p.geo.log.slice(0).filter((e) => e.type === 'day').length;
    expect(days).toBe(1);
    expect(p.campaign.threat).toBeGreaterThanOrEqual(2);
    const json = serializeParty(p, 'T');
    expect(serializeParty(deserializeParty(json), 'T')).toBe(json);
  });

  it('v2 з перемогою — перемога лишається, тік кампанії — no-op', () => {
    const p = createParty(42);
    p.geo.minute = 30 * 1440;
    const won = deserializeParty(
      v2Of(p, (c) => {
        c.status = 'перемога';
        c.victoryDay = 30;
        c.score = { probesShotDown: 0, missionsWon: 0, veteransAlive: 6, moneyLeft: 300, total: 375 };
      })
    );
    expect(won.campaign).toMatchObject({ status: 'перемога', victoryDay: 30, threat: 60 });
    const before = JSON.stringify(won.campaign);
    for (let i = 0; i < 48; i++) tickAll(won);
    expect(JSON.stringify(won.campaign)).toBe(before);
  });
});

// п24.5 (ADR-0204; EARS 7 Фази 24; аудит PR #569): сейв v1 через міграції — ключі навчання «не показано»
describe('п24.5: сейв v1 після міграцій — ключів навчання немає', () => {
  it('фікстура v1: усі TUT_KEYS — undefined, решта прапорців — false', () => {
    const p = deserializeParty(FIXTURE);
    for (const k of TUT_KEYS) expect(p.hints[k]).toBeUndefined();
    expect(p.hints).toEqual({ intercept: false, mission: false, repair: false, evac: false });
  });
});
