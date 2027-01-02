// src/core/save.test.ts
// Тести збереження/відновлення партії (П5.2, ADR-0026).
// Критерії приймання: (1) детермінізм байт-у-байт після save→load;
// (2) пошкоджений JSON / невідома версія — throw українською, без часткового
// стану; (3) покриття ядра ≥ 80% (ADR-0017).

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { advanceTime } from './geo';
import { economyTick } from './economy';
import { hireSoldier, hospitalTick } from './squad';
import { evacuate, mulberry32, type StatefulRng } from './combat';
import { completeMission, createMission, textSeed } from './mission';
import { CAMPAIGN_POLICY, simulateParty } from './party-bot';
import { createResearch, hireScientist, researchTick, startProject } from './research';
import { createWorkshop, equipItem, installGunModule, orderItem, removeGunModule, workshopTick, WORKSHOP_CATALOG } from './workshop';
import {
  SAVE_SLOTS,
  SAVE_VERSION,
  claimHint,
  createParty,
  defaultHints,
  deserializeParty,
  eraseSlot,
  loadFromSlot,
  saveToSlot,
  serializeParty,
  slotIsEmpty,
  slotMeta,
  toDisk,
  fromDisk,
  type Party,
  type SlotStore,
} from './save';

// Один «партійний» тік: геосцена + економіка + лікарня (як partyTick у main.ts).
// П8.4a: дотація — з пресетом партії (campaign.preset), як у шарі застосунку.
function partyTick(p: Party): void {
  advanceTime(p.geo, 1);
  economyTick(p.econ, p.geo, p.campaign.preset);
  hospitalTick(p.roster);
}

// Мок сховища (ADR-0026: тести ядра — на моках, без localStorage).
function memoryStore(): SlotStore & { dump: Map<number, string> } {
  const dump = new Map<number, string>();
  return {
    dump,
    read: (slot) => dump.get(slot) ?? null,
    write: (slot, data) => dump.set(slot, data),
    remove: (slot) => dump.delete(slot),
  };
}

// Порівняння «без функції rng»: усе, що серіалізується, має збігатися.
function snapshot(p: Party): string {
  return JSON.stringify({
    minute: p.geo.minute,
    base: p.geo.base,
    probes: p.geo.probes,
    log: p.geo.log,
    spawnChance: p.geo.spawnChance,
    maxProbes: p.geo.maxProbes,
    nextId: p.geo.nextId,
    soldiers: p.roster.soldiers,
    hired: p.roster.hired,
    hospital: p.roster.hospital,
    money: p.econ.money,
    lastAllowanceDay: p.econ.lastAllowanceDay,
    econLog: p.econ.log,
    research: p.research,
    workshop: p.workshop,
  });
}

describe('save: формат', () => {
  it('round-trip: збереження → завантаження відтворює стан повністю', () => {
    const p = createParty(42);
    for (let i = 0; i < 120; i++) partyTick(p);
    hireSoldier(p.econ, p.roster); // змінити економіку й ростер
    const restored = deserializeParty(serializeParty(p, '2026-10-14T00:00:00Z'));
    expect(snapshot(restored)).toBe(snapshot(p));
    // стабільність формату: load → save того самого стану — ідентичний рядок
    expect(serializeParty(restored, '2026-10-14T00:00:00Z')).toBe(serializeParty(p, '2026-10-14T00:00:00Z'));
  });

  it('той самий стан і savedAt — той самий JSON-рядок (стабільний формат)', () => {
    const p = createParty(7);
    for (let i = 0; i < 10; i++) partyTick(p);
    const a = serializeParty(p, 'T0');
    const b = serializeParty(p, 'T0');
    expect(a).toBe(b);
    const data = JSON.parse(a) as { version: number; seed: number; savedAt: string };
    expect(data.version).toBe(SAVE_VERSION);
    expect(data.seed).toBe(7);
    expect(data.savedAt).toBe('T0');
  });

  it('savedAt за замовчуванням — порожній рядок (мітку ставить шар застосунку)', () => {
    const data = JSON.parse(serializeParty(createParty(1))) as { savedAt: string };
    expect(data.savedAt).toBe('');
  });
});

describe('save: детермінізм (критерій П5.2)', () => {
  it('save → load → подальші тики: лог байт-у-байт оригіналу', () => {
    const p = createParty(42);
    for (let i = 0; i < 200; i++) partyTick(p);
    const restored = deserializeParty(serializeParty(p, 'T'));
    for (let i = 0; i < 300; i++) {
      partyTick(p);
      partyTick(restored);
    }
    expect(snapshot(restored)).toBe(snapshot(p));
  });

  it('відновлений rng дає ті самі значення, що оригінальний', () => {
    const rng = mulberry32(42);
    for (let i = 0; i < 1234; i++) rng();
    const resumed = mulberry32(rng.state);
    for (let i = 0; i < 100; i++) {
      expect(resumed()).toBe(rng());
    }
  });

  it('geo.rng не викликається під час збереження — траєкторія не зсувається', () => {
    const p = createParty(42);
    const stateBefore = (p.geo.rng as StatefulRng).state;
    serializeParty(p, 'T');
    expect((p.geo.rng as StatefulRng).state).toBe(stateBefore);
  });

  it('rng без стану — явна українська помилка', () => {
    const p = createParty(42);
    p.geo.rng = () => 0.5;
    expect(() => serializeParty(p, 'T')).toThrow('geo.rng не має стану');
  });
});

describe('save: зіпсовані дані (критерій П5.2)', () => {
  it('некоректний JSON — throw українською', () => {
    expect(() => deserializeParty('{не json')).toThrow('Пошкоджені дані збереження');
    expect(() => deserializeParty('')).toThrow('Пошкоджені дані збереження');
  });

  it('не об’єкт (число, масив, null) — throw українською', () => {
    expect(() => deserializeParty('42')).toThrow('очікувався об’єкт');
    expect(() => deserializeParty('[1,2]')).toThrow('очікувався об’єкт');
    expect(() => deserializeParty('null')).toThrow('очікувався об’єкт');
  });

  it('невідома/майбутня версія — throw українською', () => {
    const p = createParty(42);
    const json = serializeParty(p, 'T');
    const v10 = JSON.stringify({ ...JSON.parse(json), version: 10 }); // п59.2: v9 — чинна
    expect(() => deserializeParty(v10)).toThrow('Невідома версія збереження: 10');
    const vStr = JSON.stringify({ ...JSON.parse(json), version: '1' });
    expect(() => deserializeParty(vStr)).toThrow('Невідома версія збереження');
  });

  it('відсутні/пошкоджені поля стану — throw, без часткового стану', () => {
    const p = createParty(42);
    const json = JSON.parse(serializeParty(p, 'T')) as Record<string, unknown>;
    const broken = (mutate: (d: Record<string, unknown>) => void): string => {
      const d = JSON.parse(JSON.stringify(json)) as Record<string, unknown>;
      mutate(d);
      return JSON.stringify(d);
    };
    expect(() => deserializeParty(broken((d) => delete d.seed))).toThrow('seed');
    expect(() => deserializeParty(broken((d) => delete d.savedAt))).toThrow('savedAt');
    expect(() => deserializeParty(broken((d) => delete d.state))).toThrow('state');
    expect(() => deserializeParty(broken((d) => delete (d.state as Record<string, unknown>).geo))).toThrow('гео-стан');
    expect(() => deserializeParty(broken((d) => delete (d.state as Record<string, unknown>).roster))).toThrow('ростер');
    expect(() => deserializeParty(broken((d) => delete (d.state as Record<string, unknown>).econ))).toThrow('економіка');
    // П7.4 (ADR-0032): поле intercept опційне (старі сейви) — але якщо є, мусить бути цілим:
    // пошкоджений rngState або fighter — throw українською без часткового стану
    expect(() =>
      deserializeParty(broken((d) => ((d.state as Record<string, unknown>).intercept = { rngState: 'x', fighter: {} })))
    ).toThrow('перехоплення');
    expect(() => deserializeParty(broken((d) => ((d.state as Record<string, unknown>).intercept = { rngState: 7 })))).toThrow(
      'перехоплення'
    );
  });
  it('П7.4: старий сейв без поля intercept — боєготовий винищувач на базі (зворотна сумісність)', () => {
    const p = createParty(42);
    for (let i = 0; i < 10; i++) partyTick(p);
    const legacy = JSON.parse(serializeParty(p, 'T')) as Record<string, unknown>;
    delete (legacy.state as Record<string, unknown>).intercept; // сейв до П7.4
    const restored = deserializeParty(JSON.stringify(legacy));
    expect(restored.intercept.fighters[0].status).toBe('на базі');
    expect(restored.intercept.fighters[0].hp).toBe(4);
    expect(restored.intercept.activeProbeId).toBeNull();
  });
});

describe('save: слоти (абстракція сховища)', () => {
  it('зберегти → завантажити: round-trip через слот', () => {
    const store = memoryStore();
    const p = createParty(42);
    for (let i = 0; i < 50; i++) partyTick(p);
    saveToSlot(store, 2, p, '2026-10-14T01:00:00Z');
    expect(slotIsEmpty(store, 2)).toBe(false);
    const restored = loadFromSlot(store, 2);
    expect(snapshot(restored)).toBe(snapshot(p));
  });

  it('слоти ізольовані; видалення звільняє слот', () => {
    const store = memoryStore();
    const a = createParty(1);
    const b = createParty(2);
    saveToSlot(store, 1, a, 'A');
    saveToSlot(store, 3, b, 'B');
    expect(loadFromSlot(store, 3).seed).toBe(2);
    eraseSlot(store, 1);
    expect(slotIsEmpty(store, 1)).toBe(true);
    expect(slotIsEmpty(store, 3)).toBe(false);
  });

  it('завантаження порожнього слота — українська помилка', () => {
    const store = memoryStore();
    expect(() => loadFromSlot(store, 1)).toThrow('Слот 1 порожній');
  });

  it('номер слота поза 1..' + SAVE_SLOTS + ' — помилка', () => {
    const store = memoryStore();
    const p = createParty(1);
    expect(() => saveToSlot(store, 0, p)).toThrow('Номер слоту');
    expect(() => saveToSlot(store, 4, p)).toThrow('Номер слоту');
    expect(() => loadFromSlot(store, 1.5)).toThrow('Номер слоту');
    expect(() => eraseSlot(store, -1)).toThrow('Номер слоту');
    expect(() => slotIsEmpty(store, 99)).toThrow('Номер слоту');
  });

  it('метадані слоту — похідні від стану (ADR-0026)', () => {
    const store = memoryStore();
    const p = createParty(42);
    for (let i = 0; i < 96; i++) partyTick(p); // 48 тіків = доба
    hireSoldier(p.econ, p.roster); // -100 грошей, +1 солдат
    saveToSlot(store, 1, p, '2026-10-14T02:00:00Z');
    const meta = slotMeta(store.read(1) as string);
    expect(meta.savedAt).toBe('2026-10-14T02:00:00Z');
    expect(meta.seed).toBe(42);
    expect(meta.day).toBe(3); // 96 тіків × 30 хв = 2880 хв = початок 3-ї доби
    expect(meta.minute).toBe(2880);
    expect(meta.money).toBe(p.econ.money);
    expect(meta.aliveSoldiers).toBe(p.roster.soldiers.length);
  });

  it('метадані з пошкодженого JSON — throw українською', () => {
    expect(() => slotMeta('[]')).toThrow();
  });
});

// П8.4a (борг П8.4): пресет у партії — передається в geo/roster/econ/campaign;
// критерії: (1) сід + пресет + дії = детермінований лог; (2) тести обох пресетів.
describe('save: пресети партії (П8.4a)', () => {
  it('createParty(seed, "легкий") — множники у geo/roster/econ + пресет у campaign', () => {
    const p = createParty(42, 'легкий');
    expect(p.campaign.preset).toBe('легкий');
    // частота НЛО 0.7: spawnChance 0.03×0.7, maxProbes Math.round(3×0.7)
    expect(p.geo.spawnChance).toBeCloseTo(0.03 * 0.7, 12);
    expect(p.geo.maxProbes).toBe(2);
    // HP солдатів 1.2: стартовий ростер 10 → 12
    expect(p.roster.soldiers.length).toBe(6);
    expect(p.roster.soldiers.every((s) => s.maxHp === 12)).toBe(true);
    // економіка 1.2: стартовий баланс 300 → 360
    expect(p.econ.money).toBe(360);
  });

  it('createParty без пресета — дефолт «норма» (сумісність старих викликів)', () => {
    const p = createParty(42);
    expect(p.campaign.preset).toBe('норма');
    expect(p.geo.spawnChance).toBeCloseTo(0.03, 12);
    expect(p.geo.maxProbes).toBe(3);
    expect(p.roster.soldiers.every((s) => s.maxHp === 10)).toBe(true);
    expect(p.econ.money).toBe(300);
  });

  it('сід + пресет + дії = детермінований лог; дотація йде з множником пресета', () => {
    const a = createParty(7, 'легкий');
    const b = createParty(7, 'легкий');
    const c = createParty(7); // «норма»
    for (let i = 0; i < 96; i++) {
      // 96 тіків = 2 добі: дотація за кожну завершену добу
      partyTick(a);
      partyTick(b);
      partyTick(c);
    }
    // критерій 1: однакові сід + пресет + дії — ідентичні журнал і гроші
    expect(JSON.stringify(a.geo.log)).toBe(JSON.stringify(b.geo.log));
    expect(a.geo.minute).toBe(b.geo.minute);
    expect(a.econ.money).toBe(b.econ.money);
    // легкий: 360 + 2×90 дотації (П8.6: 75 × 1.2); норма: 300 + 2×75 — економіка розходиться
    expect(a.econ.money).toBe(540);
    expect(c.econ.money).toBe(450);
    expect(a.geo.spawnChance).not.toBe(c.geo.spawnChance); // партії різні
  });

  // П10.3: третій пресет «складний» — каркас + початкові числа за probe П8.6
  // (спавн — не ручка тиску); числа затверджено П10.4 (×0.9/×0.9, 120 сідів).
  it('П10.3/П10.4: createParty(seed, "складний") — geo як у «нормі», HP ×0.9, кошти ×0.9', () => {
    const p = createParty(42, 'складний');
    expect(p.campaign.preset).toBe('складний');
    // спавн — не ручка тиску (probe П8.6): частота НЛО як у «нормі»
    expect(p.geo.spawnChance).toBeCloseTo(0.03, 12);
    expect(p.geo.maxProbes).toBe(3);
    // HP солдатів 0.9: стартовий ростер 10 → 9 (Math.round, ручка дискретна)
    expect(p.roster.soldiers.every((s) => s.maxHp === 9)).toBe(true);
    // економіка 0.9: стартовий баланс 300 → 270
    expect(p.econ.money).toBe(270);
  });

  it('П10.3: сейв зберігає пресет «складний»; сейв до Фази 10 — без змін (ADR-0026)', () => {
    const p = createParty(42, 'складний');
    const restored = deserializeParty(serializeParty(p));
    expect(restored.campaign.preset).toBe('складний');
    // прецедент П9.2: старий сейв без поля campaign — пресет «норма», версія формату не зросла
    const json = JSON.parse(serializeParty(createParty(12)));
    json.version = 2; // п18.3: у v3 поле campaign обов'язкове
    delete json.state.campaign; // сейв до П8.2 (прецедент сейв-сумісності Фази 10)
    const old = deserializeParty(JSON.stringify(json));
    expect(old.campaign.preset).toBe('норма');
  });

  it('П10.3: три пресети — різні траєкторії; «складний» не тягне geo.rng', () => {
    const a = createParty(7, 'легкий');
    const b = createParty(7); // «норма»
    const c = createParty(7, 'складний');
    for (let i = 0; i < 96; i++) {
      partyTick(a);
      partyTick(b);
      partyTick(c);
    }
    // економіка розходиться за всіма трьома: 540 / 450 / 406 (дотація з множником)
    expect(a.econ.money).toBe(540);
    expect(b.econ.money).toBe(450);
    expect(c.econ.money).toBe(406); // 270 + 2×68 (75 × 0.9 = 67.5 → Math.round 68)
    // критерій П10.3.2: geo.rng не викликається — конфіг спавну «складного»
    // як у «норми», тож траєкторія геоцени байт-у-байт та сама (тиск — не спавн)
    expect(JSON.stringify(c.geo.log)).toBe(JSON.stringify(b.geo.log));
  });
});

describe('save: прапорці підказок (П9.2, ADR-0026)', () => {
  it('createParty: нова партія — усі підказки ще не показано (false)', () => {
    const p = createParty(42);
    expect(p.hints).toEqual({ intercept: false, mission: false, repair: false, evac: false });
  });

  it('claimHint: перший виклик — true, повторні — false; ключі незалежні', () => {
    const h = defaultHints();
    expect(claimHint(h, 'intercept')).toBe(true);
    expect(claimHint(h, 'intercept')).toBe(false); // один раз за партію
    expect(claimHint(h, 'mission')).toBe(true); // інші ключі не зачіпаються
    expect(h).toEqual({ intercept: true, mission: true, repair: false, evac: false });
  });

  it('round-trip: показані підказки зберігаються і відновлюються (стабільний формат)', () => {
    const p = createParty(42);
    for (let i = 0; i < 30; i++) partyTick(p);
    claimHint(p.hints, 'intercept');
    claimHint(p.hints, 'repair');
    const restored = deserializeParty(serializeParty(p, 'T'));
    expect(restored.hints).toEqual({ intercept: true, mission: false, repair: true, evac: false });
    // load → save того самого стану — ідентичний рядок (прапорці в форматі)
    expect(serializeParty(restored, 'T')).toBe(serializeParty(p, 'T'));
  });

  it('старий сейв без поля hints — усі підказки ще не показано (зворотна сумісність)', () => {
    const p = createParty(42);
    for (let i = 0; i < 10; i++) partyTick(p);
    const legacy = JSON.parse(serializeParty(p, 'T')) as Record<string, unknown>;
    delete (legacy.state as Record<string, unknown>).hints; // сейв до П9.2
    const restored = deserializeParty(JSON.stringify(legacy));
    expect(restored.hints).toEqual({ intercept: false, mission: false, repair: false, evac: false });
  });

  it('поле hints не об’єкт — throw українською, без часткового стану', () => {
    const p = createParty(42);
    const broken = JSON.parse(serializeParty(p, 'T')) as Record<string, unknown>;
    (broken.state as Record<string, unknown>).hints = 5;
    expect(() => deserializeParty(JSON.stringify(broken))).toThrow('підказки');
  });
});

describe('save: наука (П11.2, ADR-0026)', () => {
  it('createParty: нова партія — порожня наука (без вчених, 2 слоти)', () => {
    const p = createParty(42);
    expect(p.research).toEqual(createResearch());
  });

  it('round-trip: штат, активні і завершені проєкти, пул відновлюються; стабільний формат', () => {
    const p = createParty(42);
    hireScientist(p.econ, p.research);
    hireScientist(p.econ, p.research);
    startProject(p.econ, p.research, 'optics');
    for (let i = 0; i < 48; i++) {
      advanceTime(p.geo, 1);
      economyTick(p.econ, p.geo, p.campaign.preset);
      researchTick(p.research, p.econ, p.geo, p.campaign.preset);
    }
    // одна завершена доба: 2 точки з потоку пішли у проєкт, зарплата списана
    expect(p.research.active[0].invested).toBe(2);
    const restored = deserializeParty(serializeParty(p, 'T'));
    expect(restored.research).toEqual(p.research);
    expect(serializeParty(restored, 'T')).toBe(serializeParty(p, 'T'));
  });

  it('старий сейв без поля research — порожня наука (сейв до Фази 11, версія формату не зросла)', () => {
    const p = createParty(42);
    for (let i = 0; i < 10; i++) partyTick(p);
    const legacy = JSON.parse(serializeParty(p, 'T')) as Record<string, unknown>;
    delete (legacy.state as Record<string, unknown>).research; // сейв до П11.2
    const restored = deserializeParty(JSON.stringify(legacy));
    expect(restored.research).toEqual(createResearch());
    // і траєкторія далі без науки: тік після завантаження — no-op у науці
    const before = JSON.stringify(restored.research);
    advanceTime(restored.geo, 48);
    economyTick(restored.econ, restored.geo, restored.campaign.preset);
    researchTick(restored.research, restored.econ, restored.geo, restored.campaign.preset);
    expect(restored.research.log).toEqual([]);
    expect(JSON.stringify(restored.research)).not.toBe(before); // лише lastSalaryDay рушив
    expect(restored.research.lastSalaryDay).toBe(1);
  });

  it('поле research пошкоджене — throw українською, без часткового стану', () => {
    const p = createParty(42);
    const broken = JSON.parse(serializeParty(p, 'T')) as Record<string, unknown>;
    (broken.state as Record<string, unknown>).research = { scientists: 'хмарина' };
    expect(() => deserializeParty(JSON.stringify(broken))).toThrow('наука');
  });
});

describe('save: цех (П11.3, ADR-0026)', () => {
  it('createParty: нова партія — порожній цех', () => {
    const p = createParty(42);
    expect(p.workshop).toEqual(createWorkshop());
  });

  it('round-trip: черга, склад і журнал цеху відновлюються; стабільний формат', () => {
    const p = createParty(42);
    // гейт виробництва: «гель» завершений (скорочення — наука не чекається)
    p.research.completed.push('medkit');
    orderItem(p.econ, p.workshop, p.research, 'medkit');
    orderItem(p.econ, p.workshop, p.research, 'medkit');
    const ticks = WORKSHOP_CATALOG['medkit'].ticks;
    for (let i = 0; i < ticks + 3; i++) {
      advanceTime(p.geo, 1);
      workshopTick(p.workshop);
    }
    // один гель зданий, другий у роботі
    expect(p.workshop.store['medkit']).toBe(1);
    expect(p.workshop.queue.length).toBe(1);
    const restored = deserializeParty(serializeParty(p, 'T'));
    expect(restored.workshop).toEqual(p.workshop);
    expect(serializeParty(restored, 'T')).toBe(serializeParty(p, 'T'));
  });

  it('старий сейв без поля workshop — порожній цех (сейви до П11.3, версія формату не зросла)', () => {
    const p = createParty(42);
    for (let i = 0; i < 10; i++) partyTick(p);
    const legacy = JSON.parse(serializeParty(p, 'T')) as Record<string, unknown>;
    delete (legacy.state as Record<string, unknown>).workshop; // сейв до П11.3
    const restored = deserializeParty(JSON.stringify(legacy));
    expect(restored.workshop).toEqual(createWorkshop());
    // і цех далі no-op: тік після завантаження нічого не міняє
    advanceTime(restored.geo, 48);
    workshopTick(restored.workshop);
    expect(restored.workshop).toEqual(createWorkshop());
  });

  it('поле workshop пошкоджене — throw українською, без часткового стану', () => {
    const p = createParty(42);
    const broken = JSON.parse(serializeParty(p, 'T')) as Record<string, unknown>;
    (broken.state as Record<string, unknown>).workshop = { queue: 'очередь' };
    expect(() => deserializeParty(JSON.stringify(broken))).toThrow('Кузня');
  });

  it('round-trip: екіпірування ростеру відновлюється разом зі складом (П11.3)', () => {
    const p = createParty(42);
    p.workshop.store['armor'] = 1;
    p.workshop.store['medkit'] = 1;
    equipItem(p.workshop, p.roster.soldiers[0], 'armor');
    equipItem(p.workshop, p.roster.soldiers[0], 'medkit');
    expect(p.roster.soldiers[0].maxAp).toBe(8); // п29.9: важка броня — −2 AP і броня 1; міграції немає
    const restored = deserializeParty(serializeParty(p, 'T'));
    expect(restored.workshop.equipped).toEqual(p.workshop.equipped);
    expect(restored.roster.soldiers[0].maxAp).toBe(8);
    expect(restored.roster.soldiers[0].armor).toBe(1);
    expect(serializeParty(restored, 'T')).toBe(serializeParty(p, 'T'));
  });

  it('сейв без поля equipped (сейв кроку виробництва П11.3) — порожнє екіпірування', () => {
    const p = createParty(42);
    p.workshop.store['medkit'] = 1;
    const older = JSON.parse(serializeParty(p, 'T')) as Record<string, unknown>;
    delete ((older.state as Record<string, unknown>).workshop as Record<string, unknown>).equipped;
    const restored = deserializeParty(JSON.stringify(older));
    expect(restored.workshop.equipped).toEqual({});
    expect(restored.workshop.store['medkit']).toBe(1);
  });

  it('поле equipped пошкоджене — throw українською', () => {
    const p = createParty(42);
    const broken = JSON.parse(serializeParty(p, 'T')) as Record<string, unknown>;
    ((broken.state as Record<string, unknown>).workshop as Record<string, unknown>).equipped = 'сумка';
    expect(() => deserializeParty(JSON.stringify(broken))).toThrow('Кузня');
  });

  it('round-trip: гарматний модуль на винищувачі відновлюється (П11.3, ADR-0058)', () => {
    const p = createParty(42);
    p.workshop.store['gun-module'] = 1;
    installGunModule(p.workshop, p.intercept);
    const restored = deserializeParty(serializeParty(p, 'T'));
    expect(restored.intercept.fighters[0].gunModule).toBe(true);
    // модуль можна зняти після відновлення — повертається на склад
    removeGunModule(restored.workshop, restored.intercept);
    expect(restored.workshop.store['gun-module']).toBe(1);
    expect(restored.intercept.fighters[0].gunModule).toBe(false);
  });
});

// --- П15.2 (ADR-0075/0026): сейв-контракт третього результату місії ---

describe('save: П15.2 — «евакуйовано» (EARS 7)', () => {
  it('mission_evacuated у журналі партії переживає round-trip', () => {
    const p = createParty(42);
    p.geo.probes.push({
      id: 'uV1',
      kind: 'розвідник',
      pos: { ...p.geo.base },
      target: { ...p.geo.base },
      detected: true,
      status: 'приземлився',
      landedTicksLeft: 8,
    });
    const squad = p.roster.soldiers.slice(0, 3);
    const m = createMission(p.geo, 'uV1', { squad });
    evacuate(m.state, squad[0].id);
    for (const u of m.state.units.filter((x) => x.side === 'player')) {
      u.alive = false;
      u.hp = 0;
    }
    completeMission(p.geo, 'uV1', 'евакуйовано');
    const json = serializeParty(p, 'T');
    expect(SAVE_VERSION).toBe(9); // п59.2: v9 — пілоти; п27.2: v8 — сюжетні картки; п25.2: v7 — план бази; п16.2: v2 — кар'єри; п18.3: v3 — загроза; п19.2: v4 — довіра; п22.2: v5 — гілки; п23.4: v6 — інциденти; П15.2 формат не міняв
    expect(json.includes('mission_evacuated')).toBe(true);
    expect(json.includes('evacuated') === json.includes('mission_evacuated')).toBe(true); // стан бою поза сейвом
    const restored = deserializeParty(json);
    expect(restored.geo.log.some((e) => e.type === 'mission_evacuated' && e.probeId === 'uV1')).toBe(true);
    expect(restored.geo.probes.some((u) => u.id === 'uV1')).toBe(true); // НЛО лишається після евакуації
  });
});

// Т.12: прогалини перевірки сейву, знайдені мутаційним прогоном (звіт Т.10, групи 4–5).
describe('save: Т.12 — кожне поле сейву перевіряється окремо', () => {
  // Сейв нової партії, у якому зіпсовано одне поле (шлях через крапку).
  const corrupt = (path: string, value: unknown): string => {
    const d = JSON.parse(serializeParty(createParty(42), 'T')) as Record<string, unknown>;
    const keys = path.split('.');
    let node = d;
    for (const k of keys.slice(0, -1)) node = node[k] as Record<string, unknown>;
    node[keys[keys.length - 1]] = value;
    return JSON.stringify(d);
  };

  it.each([
    ['state', null, 'state'],
    ...[
      ['rngState', 1.5],
      ['minute', 'x'],
      ['nextId', 2.5],
      ['spawnChance', '0.1'],
      ['maxProbes', 1.5],
      ['probes', {}],
      ['log', 'x'],
      ['base', null],
      ['base.x', '8'],
      ['base.y', null],
    ].map(([f, v]) => ['state.geo.' + f, v, 'гео-стан']),
    ...[
      ['soldiers', {}],
      ['hired', 7.5],
      ['hospital', null],
      ['hospital', 'x'],
    ].map(([f, v]) => ['state.roster.' + f, v, 'ростер']),
    ...[
      ['money', 1.5],
      ['lastAllowanceDay', '3'],
      ['log', {}],
    ].map(([f, v]) => ['state.econ.' + f, v, 'економіка']),
    ['state.campaign.status', 'нічия', 'кампанія'],
    ['state.campaign', null, 'кампанія'],
    ['state.campaign', 5, 'кампанія'],
    // п18.3 (ADR-0153 п. 18): загроза v3 — ціле 0–100, курсор у межах журналу, доба поразки — null чи ціле
    ...[
      ['threat', -1],
      ['threat', 101],
      ['threat', 1.5],
      ['threat', null],
      ['threatCursor', -1],
      ['threatCursor', 1e9],
      ['threatCursor', '0'],
      ['defeatDay', 'x'],
      ['defeatDay', -5],
    ].map(([f, v]) => ['state.campaign.' + f, v, 'загроза кампанії']),
    ['state.campaign.preset', 'жорсткий', 'кампанія'],
    ['state.hints', null, 'підказки'],
    ...[
      ['scientists', {}],
      ['hired', 1.5],
      ['slots', '2'],
      ['active', {}],
      ['completed', 'x'],
      ['pool', 0.5],
      ['lastSalaryDay', null],
      ['log', {}],
    ].map(([f, v]) => ['state.research.' + f, v, 'наука']),
    ...[
      ['queue', {}],
      ['store', null],
      ['store', 5],
      ['store', []],
      ['store', { medkit: 'x' }], // #1162: лічильник складу — ціле число ≥ 0
      ['store', { medkit: -1 }],
      ['store', { medkit: 1.5 }],
      ['store', { medkit: null }],
      ['store', { medkit: 1, аптечка: '1' }],
      ['log', {}],
      ['equipped', null],
    ].map(([f, v]) => ['state.workshop.' + f, v, 'Кузня']),
  ])('%s = %j — throw «%s»', (path, value, message) => {
    expect(() => deserializeParty(corrupt(path as string, value))).toThrow(message as string);
  });

  it('припустимі значення проходять: дробовий шанс спавну, статус «перемога», пресет «легкий»', () => {
    expect(deserializeParty(corrupt('state.geo.spawnChance', 0.5)).geo.spawnChance).toBe(0.5);
    expect(deserializeParty(corrupt('state.campaign.status', 'перемога')).campaign.status).toBe('перемога');
    expect(deserializeParty(corrupt('state.campaign.preset', 'легкий')).campaign.preset).toBe('легкий');
    expect(deserializeParty(corrupt('state.campaign.threat', 99)).campaign.threat).toBe(99);
    // #1162: склад — нуль, старий український ключ і предмети без запису
    const store = deserializeParty(corrupt('state.workshop.store', { аптечка: 2, grenade: 0 })).workshop.store;
    expect([store.medkit, store.grenade, store.armor]).toEqual([2, 0, 0]);
  });

  it('п18.3 (аудит PR #514): загроза, статус і доба поразки узгоджені — «поразка» рівно на 100 з добою', () => {
    const withCampaign = (c: Record<string, unknown>): string => {
      const json = JSON.parse(serializeParty(createParty(42)));
      Object.assign(json.state.campaign, c);
      return JSON.stringify(json);
    };
    const score = { probesShotDown: 0, missionsWon: 0, veteransAlive: 6, moneyLeft: 300, total: 375 };
    expect(deserializeParty(withCampaign({ status: 'поразка', threat: 100, defeatDay: 61, score })).campaign.defeatDay).toBe(61);
    for (const bad of [
      { status: 'триває', threat: 100 },
      { status: 'поразка', threat: 99, defeatDay: 61 },
      { status: 'поразка', threat: 100, defeatDay: null },
      { status: 'триває', defeatDay: 5 },
      { status: 'перемога', defeatDay: 5 },
    ])
      expect(() => deserializeParty(withCampaign(bad)), JSON.stringify(bad)).toThrow('Пошкоджені дані збереження: загроза кампанії');
  });

  it('п18.3: у v3 без поля campaign чи defeatDay — відмова «загроза кампанії»', () => {
    for (const drop of ['campaign', 'defeatDay']) {
      const json = JSON.parse(serializeParty(createParty(42)));
      if (drop === 'campaign') delete json.state.campaign;
      else delete json.state.campaign.defeatDay;
      expect(() => deserializeParty(JSON.stringify(json))).toThrow('Пошкоджені дані збереження: загроза кампанії');
    }
  });

  it('п18.3: «поразка» у сейві v2 — відмова «кампанія»', () => {
    const json = JSON.parse(serializeParty(createParty(42)));
    json.version = 2;
    json.state.campaign.status = 'поразка';
    expect(() => deserializeParty(JSON.stringify(json))).toThrow('Пошкоджені дані збереження: кампанія');
  });

  it('тексти відмов називають причину: некоректний JSON, очікувана версія', () => {
    expect(() => deserializeParty('{не json')).toThrow('Пошкоджені дані збереження: некоректний JSON');
    expect(() => deserializeParty(corrupt('version', 10))).toThrow(`Невідома версія збереження: 10 (очікується ${SAVE_VERSION})`);
  });

  it('round-trip стану не за замовчуванням: лікарня, погоня винищувача, НЛО в бою, рахунок кампанії', () => {
    const p = createParty(42);
    p.roster.hospital = { s2: 5 };
    p.intercept.fighters[0] = { ...p.intercept.fighters[0], pos: { x: 3, y: 2 }, status: 'бій', targetId: 'probe1' }; // аудит PR #522: «бій» ⇔ активний зонд
    p.intercept.probeHp = { probe1: 2 };
    p.intercept.activeProbeId = 'probe1';
    p.intercept.round = 2;
    p.campaign.score = { probesShotDown: 1, missionsWon: 2, veteransAlive: 3, moneyLeft: 400, total: 77 };
    p.intercept.rng(); // потік rng перехоплення зрушив від стартового сіда
    const r = deserializeParty(serializeParty(p, 'T'));
    expect(r.intercept.rng()).toBe(p.intercept.rng());
    expect(r.roster.hospital).toEqual({ s2: 5 });
    expect(r.intercept.fighters[0]).toEqual(p.intercept.fighters[0]);
    expect(r.intercept.probeHp).toEqual({ probe1: 2 });
    expect(r.intercept.activeProbeId).toBe('probe1');
    expect(r.intercept.round).toBe(2);
    expect(r.campaign.score).toEqual(p.campaign.score);
    // рахунку ще немає — після завантаження теж null, а не порожній об'єкт
    expect(deserializeParty(serializeParty(createParty(42))).campaign.score).toBeNull();
  });

  it('старі українські ключі протоколів і подій «Кузні» мігрують; події без предмета не отримують id', () => {
    const d = JSON.parse(serializeParty(createParty(42), 'T')) as {
      state: { research: { completed: string[]; log: object[] }; workshop: { log: object[] } };
    };
    d.state.research.completed = ['легка броня', 'гарматний модуль', 'розширення лабораторії'];
    d.state.research.log = [
      { type: 'project_started', id: 'аптечка' },
      { type: 'hire', name: 'Зінаїда' },
    ];
    d.state.workshop.log = [
      { type: 'unequip', soldierId: 's1', id: 'легка броня' },
      { type: 'gun_module_installed' },
      { type: 'equipment_lost', soldierId: 's2', items: ['medkit'] },
    ];
    const r = deserializeParty(JSON.stringify(d));
    expect(r.research.completed).toEqual(['armor', 'gun-module', 'lab-extension']);
    expect(r.research.log).toStrictEqual([
      { type: 'project_started', id: 'medkit' },
      { type: 'hire', name: 'Зінаїда' },
    ]);
    expect(r.workshop.log).toStrictEqual([
      { type: 'unequip', soldierId: 's1', id: 'armor' },
      { type: 'gun_module_installed' },
      { type: 'equipment_lost', soldierId: 's2', items: ['medkit'] },
    ]);
  });

  it('saveToSlot без мітки часу — savedAt порожній', () => {
    const store = memoryStore();
    saveToSlot(store, 1, createParty(42));
    expect(slotMeta(store.dump.get(1)!).savedAt).toBe('');
  });
});

// Т.72 (рішення власника 18.11.2026): прапорець разової підказки «Можна евакуюватись» — у сейві.
describe('Т.72: прапорець підказки «Можна евакуюватись» у сейві', () => {
  it('Т.72: показана підказка evac зберігається; сейв до Т.72 (hints без evac) — підказку ще не показано', () => {
    const p = createParty(42);
    expect(claimHint(p.hints, 'evac')).toBe(true);
    expect(claimHint(p.hints, 'evac')).toBe(false);
    expect(deserializeParty(serializeParty(p, 'T')).hints.evac).toBe(true);
    const legacy = JSON.parse(serializeParty(p, 'T')) as { state: { hints: Record<string, boolean> } };
    delete legacy.state.hints.evac; // сейв до Т.72: три прапорці
    legacy.state.hints.mission = true;
    const restored = deserializeParty(JSON.stringify(legacy));
    expect(restored.hints).toEqual({ intercept: false, mission: true, repair: false, evac: false });
  });
});

describe('Т.218: сутність у коді — `probe`, на диску — старі ключі `ufo` (сейв v4 байт у байт)', () => {
  it('сейв після партії з зондами: на диску лише `ufo`, у пам’яті — `probe`; save → load → save — той самий рядок', () => {
    const party = createParty(42);
    for (let i = 0; i < 400 && party.geo.probes.length === 0; i++) advanceTime(party.geo, 1);
    expect(party.geo.probes.length).toBeGreaterThan(0);
    const s = serializeParty(party);
    expect(s).not.toMatch(/probe/i);
    expect(s).toContain('"ufos":[{"id":"ufo');
    expect(s).toContain('"type":"ufo_spawned"');
    const back = deserializeParty(s);
    expect(back.geo.probes[0].id).toMatch(/^probe\d+$/);
    expect(back.geo.log.some((e) => e.type === 'probe_spawned')).toBe(true);
    expect(serializeParty(back)).toBe(s);
  });

  it('toDisk / fromDisk: ключі й значення-ідентифікатори в обидва боки, решта рядків — як є', () => {
    const mem = {
      probeHp: { probe3: 2 },
      activeProbeId: 'probe3',
      log: [{ type: 'probe_landed', probeId: 'probe3' }],
      name: 'probe',
      maxProbes: 4,
    };
    const disk = { ufoHp: { ufo3: 2 }, activeUfoId: 'ufo3', log: [{ type: 'ufo_landed', ufoId: 'ufo3' }], name: 'probe', maxUfos: 4 };
    expect(toDisk(mem)).toEqual(disk);
    expect(fromDisk(disk)).toEqual({ ...mem, name: 'probe' });
    expect(fromDisk({ id: 'ufo', note: 'ufology' })).toEqual({ id: 'ufo', note: 'ufology' });
  });
});

// п22.2 (ADR-0182 п. 8, ADR-0183): новий еталон — сейв v5 (версія 4 → 5) і гілки «Сержанта» й «Ветерана» в бота
// (поле `branches` у кар'єрах, прирости гілок у записах юнітів, інша траєкторія партії): довжина 104 761 → 105 408,
// FNV-1a 4154294394 → 3555835768. До п22.2 еталон фіксував рядок v0.12.0 до перейменування (`main` 0e812fd, Т.218).
// п22.5 (ADR-0187): новий еталон — поля техномантів `spec` і `done`, склад «Стимулятора» і «Щита», черга казана,
// модулі бази, очки дослідників за рівнем (інша траєкторія): 105 408 → 106 110, FNV-1a 3555835768 → 3431235091.
// п22.6 (ADR-0188): новий еталон — виводки й чемпіони змінили бої (траєкторія партії; полів сейва не додано):
// 106 110 → 106 104, FNV-1a 3431235091 → 2489726208.
// п22.7 (ADR-0189): новий еталон — склад «Кузні» має ключ «Еліксиру чемпіона» (`"elixir":0`, +11 символів;
// траєкторія партії та сама): 106 104 → 106 115, FNV-1a 2489726208 → 194120959.
// п22.8 (ADR-0190): новий еталон — бот з «Тактичною мережею», алхіміком, казаном і витратниками, надбавка
// «+1 лише за п'ятого» (траєкторія партії; полів сейва не додано): 106 115 → 107 309, FNV-1a 194120959 → 3525092436.
// п23.2 (ADR-0193): новий еталон — сенсор ангара і бонуси довіри змінили траєкторію партії (більше виявлених зондів,
// місій і подій журналу; полів сейва не додано): 107 309 → 117 182, FNV-1a 3525092436 → 3126916568.
// п23.3 (ADR-0194): новий еталон — мапи місій за районом змінили бої і траєкторію партії (полів сейва не додано;
// мапа бою в сейв не йде): 117 182 → 118 400, FNV-1a 3126916568 → 1862105148.
// п23.4 (ADR-0195): новий еталон — сейв v6 (версія 5 → 6) з полем інцидентів `"incidents":{"list":[],"nextId":1,"day":21}`
// (+44 символи; бот без появи інцидентів — траєкторія партії та сама): 118 400 → 118 444, FNV-1a 1862105148 → 602501796.
// п25.2 (ADR-0208): новий еталон — сейв v7: план бази `base` замість `modules`, події `build` / `built` замість `module`
// (бот будує «Алхімічну» I і II за добу кожну); решта сейва без цих полів і подій — та сама, що на `main` `021954b`
// (звірено скриптом): 118 444 → 118 699, FNV-1a 602501796 → 2168479157.
// п25.6 (ADR-0212): новий еталон — бот кампанії будує план бази (пост, «Алхімічна» II біля «Лабораторії», «Лазарет»,
// «Казарма» з новобранцем) замість модуля «Казан» — інша траєкторія партії (полів сейва не додано): 118 699 → 114 007,
// FNV-1a 2168479157 → 1355985817.
// п26.2 (ADR-0214): новий ШІ ворога — інша траєкторія боїв і партії; полів сейва не додано (пам'ять ШІ — у юнітах бою,
// бій у сейв не пишеться): 114 007 → 112 572, FNV-1a 1355985817 → 3909419464.
// п26.4 (ADR-0216): висадка за сідом, засідки, підкріплення й особливості мап — інша траєкторія боїв і партії; полів
// сейва не додано (кути, засідка, бочки — у стані бою, бій у сейв не пишеться): 112 572 → 112 524, FNV-1a 3909419464 → 3498909409.
// п26.6 (ADR-0218): фланг ворога лише з укриття на «нормі» — інша траєкторія боїв і партії; полів сейва не додано
// (flankCover — у стані бою): 112 524 → 112 647, FNV-1a 3498909409 → 3897455138.
// п27.2 (ADR-0221): сейв v8 — поле `story` і вибір бота в сюжетних картках. Без вибору бота (політика без поля `story`) сейв
// без поля `story` з версією 7 — байт у байт еталон п26.6 (112 647); з вибором — інша траєкторія: 112 647 → 112 769,
// FNV-1a 3897455138 → 163235682.
// п29.2 (ADR-0236): рій і підривник — інша траєкторія боїв і партії; полів сейва не додано (трофеї — чотири типи Фази 17,
// `blasted` — у юніті бою, бій у сейв не пишеться): 112 769 → 113 231, FNV-1a 163235682 → 1189644315; без вибору бота
// (версія 7, без `story`) — 112 647 → 112 268, FNV-1a 3897455138 → 3041155518.
// п29.8 (ADR-0242): склад — п'ять нових ключів із нулями (`emptyStore`: «Грім», «Гейзер», три модулі), траєкторія та сама
// (без цих ключів — байт у байт еталон п29.2): 113 231 → 113 286, FNV-1a 1189644315 → 3990431634; версія 7 без `story` —
// 112 268 → 112 323, FNV-1a 3041155518 → 2875985385.
// п29.9 (ADR-0243): склад — три нові ключі з нулями (легка броня, глушник, шашка: +37 байтів) і «Композитна броня» бота
// стає важкою (броня 1, −2 AP замість +2 HP) — інша траєкторія боїв і партії (зі старою дією броні — лише +37 байтів):
// 113 286 → 112 990, FNV-1a 3990431634 → 2993838324; версія 7 без `story` — 112 323 → 112 414, FNV-1a 2875985385 → 1288293055.
// п29.11 (ADR-0245): бот кампанії в легкій броні з «Громом», шашкою й глушником — інша траєкторія; полів сейва не додано
// (ключі складу й слоти — з п29.8–п29.9): 112 990 → 113 109, FNV-1a 2993838324 → 295442748; версія 7 без `story` —
// 112 414 → 112 477, FNV-1a 1288293055 → 4232937704.
// п30.2 (ADR-0247): бот обирає союзника на розвилці «Анатомії Розриву» (16-та доба: куратор — дотація ×1,25) — інша
// траєкторія з 16-ї доби, у сейві — поле `allies` і подія вибору з `ally`: 113 109 → 113 234, FNV-1a 295442748 → 698534956.
// п30.3 (ADR-0248): бот обирає доктрину («Штурм» після третьої перемоги), покровителя (Порт на 8-й добі) і відмовляє в першій
// угоді — інша траєкторія, у сейві — поле `doctrine`, `patron` району і події вибору: 113 234 → 113 065, FNV-1a 698534956 → 2428354875.
// п37.2 (ADR-0273): розвідка «Авто» в бою бота партії й «Порятунок» без тупиків — інша траєкторія; полів сейва не додано:
// 113 065 → 113 187, FNV-1a 2428354875 → 3444784901; версія 7 без `story` — 112 477 → 112 197, FNV-1a 4232937704 → 4192076029.
// п37.3 (ADR-0273): модулі, «Гейзер» і шашка бота партії — інша траєкторія; полів сейва не додано: 113 187 → 113 375,
// FNV-1a 3444784901 → 2481538118; версія 7 без `story` — 112 197 → 112 391, FNV-1a 4192076029 → 3584211573.
// п59.2 (ADR-0314): сейв v9 — пілот при кожному перехоплювачі, бронеплити бота кампанії й бонуси звання пілота в повітряному
// бою (коротші бої, менше ремонтів) — інша траєкторія, у сейві — поля `pilot`, `armorPlates` і ключ складу: 113 375 → 95 594,
// FNV-1a 2481538118 → 2277173919; версія 7 без `story` — 112 391 → 96 039, FNV-1a 3584211573 → 3924179110.
// п66.5 (ADR-0327 п. 4): «Тир» I у плані бази бота кампанії — інша траєкторія, полів сейва не додано: 95 594 → 95 816,
// FNV-1a 2277173919 → 1051631401; версія 7 без `story` — 96 039 → 96 238, FNV-1a 3924179110 → 1144881274.
// п67.2 (ADR-0329): два ключі складу (`sensor-mast`, `afterburner`), траєкторія та сама (без них — еталон п66.5 байт у байт):
// 95 816 → 95 848, FNV-1a 1051631401 → 4111477457; версія 7 без `story` — 96 238 → 96 270, FNV-1a 1144881274 → 497066082.
// п67.5 (ADR-0329 п. 6): бот кампанії купує третю машину, щоглу й форсаж — інша траєкторія, у сейві — третій перехоплювач
// з полем `system`: 95 848 → 99 885, FNV-1a 4111477457 → 2732658737; версія 7 без `story` — 96 270 → 104 492,
// FNV-1a 497066082 → 1779491456.
// п69.4 (ADR-0332 перелік п. 9): бот летить ланкою, третя машина — у вузлі: 99 885 → 84 229, FNV-1a 2732658737 → 338189207;
// версія 7 без `story` — 104 492 → 100 288, FNV-1a 1779491456 → 997628151.
// п73.5 (ADR-0340 п. 9): бот бере «Рунника» — інша траєкторія, полів сейва не додано: 84 229 → 84 335, FNV-1a 338189207 → 1192548332;
// версія 7 без `story` — 100 288 → 99 367, FNV-1a 997628151 → 570064081.
// п75.2 (ADR-0352 п. 1, 4): лічильники й записи журналу нових трофеїв, траєкторія та сама (без них — еталон п73.5 байт у байт):
// 84 335 → 84 355, FNV-1a 1192548332 → 3720440964; версія 7 без `story` — 99 367 → 99 448, FNV-1a 570064081 → 2035727623.
// п75.3 (ADR-0352 п. 17): шість ключів складу (`venom` … `blink`), траєкторія та сама (без них — еталон п75.2 байт у байт):
// 84 355 → 84 411, FNV-1a 3720440964 → 1478140930; версія 7 без `story` — 99 448 → 99 504, FNV-1a 2035727623 → 3414322597.
// п82.2 (Т.781, ADR-0366): у сейві з'явився лічильник складу `"skylark":0,` — 12 знаків в одному місці. Без нього сейв —
// байт у байт еталон п75.3 (довжина й хеш ті самі), тож партія бота не змінилась.
// п82.5 (Т.784, ADR-0366): бот кампанії замовляє й видає «Жайвора» — інша траєкторія, полів сейва не додано: 84 423 → 87 036,
// FNV-1a → 2120174525; версія 7 без `story` — 99 516 → 84 527, FNV-1a → 98038919.
// п83.2 (Т.790, ADR-0368): лічильник складу `"mole":0,` — 9 знаків в одному місці; без нього — еталон п82.5 байт у байт.
// п83.5 (Т.793, ADR-0368): бот кампанії замовляє й видає «Крота» — інша траєкторія, полів сейва не додано: 87 045 → 89 592,
// FNV-1a → 3884888649; версія 7 без `story` — 84 536 → 103 259, FNV-1a → 3817922332. Без «Крота» — еталон п82.5 байт у байт.
// п90.4 (Т.842, ADR-0379): демони відповідають на апарати, бот стріляє по Погляду Розриву — інша траєкторія, полів сейва не додано:
// 89 592 → 89 590, FNV-1a → 1298671217; решта три еталони — байт у байт ті самі.
// ADR-0381 п. 37: лічильник складу `"robot":0,` — 10 знаків в одному місці. п91.4 (Т.850): бот кампанії кує й бере «Борсука» —
// інша траєкторія: 89 600 → 104 537, FNV-1a → 3958746831; без нього (`robot` немає) — усі чотири еталони байт у байт ті самі.
const without = (s: string, item: string): string => {
  const entry = `"${item}":0,`;
  const old = s.replace(entry, '');
  expect(s.length - old.length).toBe(entry.length);
  return old;
};
const noRobot = (s: string): string => without(s, 'robot');
const noMole = (s: string): string => without(noRobot(s), 'mole');

describe('Т.218 (аудит PR #536): золотий сейв — еталон сейва партії бота (п27.2: v8)', () => {
  it('сід 7, політика кампанії, 20 діб: FNV-1a і довжина сейва — еталон п91.4', () => {
    let s = '';
    simulateParty(7, 'норма', {
      policy: CAMPAIGN_POLICY,
      maxDays: 20,
      onTick: (p) => {
        s = serializeParty(p as Party);
      },
    });
    expect([s.length, textSeed(s)]).toEqual([104537, 3958746831]);
  }, 30_000);

  it('сід 7 без «Борсука» (`robot` немає): сейв без лічильника — байт у байт еталон п90.4', () => {
    let s = '';
    simulateParty(7, 'норма', {
      policy: { ...CAMPAIGN_POLICY, robot: undefined },
      maxDays: 20,
      onTick: (p) => {
        s = serializeParty(p as Party);
      },
    });
    const old = noRobot(s);
    expect(old.length).toBe(89590);
    expect(textSeed(old)).toBe(1298671217);
  }, 30_000);

  it('сід 7 без «Крота» (`moles` немає): сейв без лічильника — байт у байт еталон п82.5', () => {
    let s = '';
    simulateParty(7, 'норма', {
      policy: { ...CAMPAIGN_POLICY, robot: undefined, moles: undefined },
      maxDays: 20,
      onTick: (p) => {
        s = serializeParty(p as Party);
      },
    });
    const old = noMole(s);
    expect(old.length).toBe(87036);
    expect(textSeed(old)).toBe(2120174525);
  }, 30_000);

  // Аудит Т.784: бот без «Жайвора» веде партію, як до п82.5, — у сейві лиш порожній лічильник складу п82.2.
  it('сід 7 без «Жайвора» й «Крота» (`skylarks` і `moles` немає): сейв без лічильника — байт у байт еталон п75.3', () => {
    let s = '';
    simulateParty(7, 'норма', {
      policy: { ...CAMPAIGN_POLICY, robot: undefined, skylarks: undefined, moles: undefined },
      maxDays: 20,
      onTick: (p) => {
        s = serializeParty(p as Party);
      },
    });
    const now = noMole(s);
    const old = now.replace('"skylark":0,', '');
    expect([now.length, old.length, textSeed(old)]).toEqual([84411 + 12, 84411, 1478140930]);
  }, 30_000);

  it('аудит PR #590: без вибору бота — сейв без поля `story` з версією 7 — еталон п83.5 (до п29.2 — байт у байт еталон п26.6)', () => {
    let s = '';
    simulateParty(7, 'норма', {
      policy: { ...CAMPAIGN_POLICY, robot: undefined, story: undefined },
      maxDays: 20,
      onTick: (p) => {
        s = serializeParty(p as Party);
      },
    });
    const d = JSON.parse(s);
    delete d.state.story;
    const v7 = noRobot(JSON.stringify({ ...d, version: 7 }));
    expect(v7.length).toBe(103259);
    expect(textSeed(v7)).toBe(3817922332);
  }, 30_000);
});

// Контракт К7 (docs/design/contracts.md): сейв на диску зберігає старі імена `ufo`, у пам'яті — `probe`. Переклад
// туди й назад нічого не губить для будь-яких даних пам'яті, де старого імені немає (ключі, значення, вкладеність).
describe('контракт К7: toDisk / fromDisk взаємно обернені', () => {
  const OLD = /ufo|Ufo|UFO/;
  const word = fc
    .array(fc.constantFrom('probe', 'Probe', 'PROBE', 'probes', 'active', '_', '1', 'u', 'f', 'o', 'U', 'F', 'O', 'x'), { maxLength: 4 })
    .map((p) => p.join(''))
    .filter((s) => !OLD.test(s));
  const mem = fc.letrec((tie) => ({
    v: fc.oneof(
      { depthSize: 'small' },
      word,
      fc.integer(),
      fc.boolean(),
      fc.constant(null),
      fc.array(tie('v'), { maxLength: 3 }),
      fc.dictionary(word, tie('v'), { maxKeys: 3 })
    ),
  })).v;
  it('fromDisk(toDisk(x)) = x; на диску немає `probe`-ідентифікаторів', async () => {
    await fc.assert(
      fc.property(mem, (x) => {
        expect(fromDisk(toDisk(x))).toEqual(x);
        expect(JSON.stringify(toDisk(x))).not.toMatch(/"probe[_0-9]/);
      }),
      { seed: 20261219, numRuns: 500 }
    );
  });
});
