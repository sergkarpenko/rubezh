// src/core/fighter-system.test.ts
// п67.2 (ADR-0329 п. 1–5; друга картка п. 3, 5; EARS): слот «система» перехоплювача — «Сенсорна щогла» (сенсор ангара 3)
// і «Форсаж» (погоня 3 клітинки за тік); без протоколу, 80 кр. / 32 тіки; лише в ангарі; сейв сумісний.

import { describe, expect, it } from 'vitest';
import { RuleError } from './rules';
import { SENSOR_RANGE, createGeoGame, geoTick, type GeoState, type Probe } from './geo';
import {
  AFTERBURNER_STEPS_PER_TICK,
  MAST_SENSOR_RANGE,
  addFighter,
  createIntercept,
  hangarSensors,
  interceptTick,
  startIntercept,
} from './intercept';
import { hangarSensorGain } from './hangar-sensor';
import { SAVE_VERSION_V8, createParty, deserializeParty, serializeParty } from './save';
import { WORKSHOP_CATALOG, createWorkshop, equipItem, installSystem, itemUnlocked, orderItem, removeSystem } from './workshop';

function quietGeo(): GeoState {
  const geo = createGeoGame({ seed: 7 });
  geo.spawnChance = 0;
  return geo;
}

function probe(geo: GeoState, x: number, y: number, over: Partial<Probe> = {}): Probe {
  const p: Probe = {
    id: 'probe' + geo.nextId++,
    kind: 'розвідник',
    pos: { x, y },
    target: { x, y },
    detected: false,
    status: 'приземлився',
    landedTicksLeft: 100,
    ...over,
  };
  geo.probes.push(p);
  return p;
}

function code(f: () => void): string {
  try {
    f();
  } catch (e) {
    return e instanceof RuleError ? e.code : 'не RuleError: ' + String(e);
  }
  return 'без відмови';
}

describe('п67.2: каталог «Кузні»', () => {
  it('щогла й форсаж — 80 кр. і 32 тіки, відкриті без протоколу; на оперативника — ні', () => {
    expect(WORKSHOP_CATALOG['sensor-mast']).toEqual({ name: 'Сенсорна щогла', cost: 80, ticks: 32, open: true });
    expect(WORKSHOP_CATALOG.afterburner).toEqual({ name: 'Форсаж', cost: 80, ticks: 32, open: true });
    expect(itemUnlocked({ completed: [] }, 'sensor-mast')).toBe(true);
    expect(itemUnlocked({ completed: [] }, 'afterburner')).toBe(true);
    expect(itemUnlocked({ completed: [] }, 'armor-plates')).toBe(false); // інші — як і були
    const p = createParty(1);
    orderItem(p.econ, p.workshop, p.research, 'afterburner');
    expect(p.workshop.queue.at(-1)).toMatchObject({ id: 'afterburner' });
    p.workshop.store['sensor-mast'] = 1;
    expect(code(() => equipItem(p.workshop, p.roster.soldiers[0], 'sensor-mast'))).toBe('equip.fighterSystem');
    expect(() => equipItem(p.workshop, p.roster.soldiers[0], 'sensor-mast')).toThrow('Сенсорна щогла — модуль перехоплювача');
  });
});

describe('п67.2: встановлення й зняття (друга картка п. 3, 5)', () => {
  it('один модуль слота на машину: зайнятий слот — «зніміть …»; зняття — на склад; журнал', () => {
    const geo = quietGeo();
    const ic = createIntercept();
    const ws = createWorkshop();
    expect(code(() => installSystem(ws, ic, 'sensor-mast'))).toBe('equip.noStock');
    expect(code(() => removeSystem(ws, ic))).toBe('system.none');
    ws.store['sensor-mast'] = 2;
    ws.store.afterburner = 1;
    installSystem(ws, ic, 'sensor-mast');
    expect(ic.fighters[0].system).toBe('mast');
    expect(ws.store['sensor-mast']).toBe(1);
    expect(code(() => installSystem(ws, ic, 'sensor-mast'))).toBe('system.installed');
    expect(() => installSystem(ws, ic, 'afterburner')).toThrow('Зніміть «Сенсорну щоглу», щоб поставити «Форсаж»');
    removeSystem(ws, ic);
    expect(ic.fighters[0].system).toBeUndefined();
    expect('system' in ic.fighters[0]).toBe(false);
    expect(ws.store['sensor-mast']).toBe(2);
    installSystem(ws, ic, 'afterburner');
    expect(() => installSystem(ws, ic, 'sensor-mast')).toThrow('Зніміть «Форсаж», щоб поставити «Сенсорну щоглу»');
    expect(ws.log).toEqual([
      { type: 'system_installed', id: 'sensor-mast' },
      { type: 'system_removed', id: 'sensor-mast' },
      { type: 'system_installed', id: 'afterburner' },
    ]);
    addFighter(ic, geo, 'west');
    installSystem(ws, ic, 'sensor-mast', 2);
    expect(ws.log.at(-1)).toEqual({ type: 'system_installed', id: 'sensor-mast', fighter: 2 });
  });

  it('лише в ангарі; на пошкодженій машині — можна, HP не змінюється', () => {
    const ic = createIntercept();
    const ws = createWorkshop();
    ws.store.afterburner = 1;
    ic.fighters[0].status = 'погоня';
    expect(code(() => installSystem(ws, ic, 'afterburner'))).toBe('system.installAway');
    expect(() => installSystem(ws, ic, 'afterburner')).toThrow('«Форсаж» ставиться лише у вузлі «Рубіж»: перехоплювач у польоті');
    expect(ws.store.afterburner).toBe(1);
    ic.fighters[0].status = 'на базі';
    ic.fighters[0].hp = 1;
    installSystem(ws, ic, 'afterburner');
    expect(ic.fighters[0].hp).toBe(1);
    ic.fighters[0].status = 'ремонт';
    ic.fighters[0].repairTicksLeft = 4;
    expect(() => removeSystem(ws, ic)).toThrow('«Форсаж» не міняється під час ремонту'); // в ангарі, але в ремонті
    ic.fighters[0].status = 'погоня';
    expect(code(() => removeSystem(ws, ic))).toBe('system.removeAway');
    ic.fighters[0].status = 'на базі';
    delete ic.fighters[0].repairTicksLeft;
    removeSystem(ws, ic);
    expect(ic.fighters[0].hp).toBe(1);
    expect(ic.fighters[0].system).toBeUndefined();
    expect(ws.store.afterburner).toBe(1);
  });
});

describe('п67.2: «Сенсорна щогла» (EARS: виявлення)', () => {
  it('сенсор ангара зі щоглою — радіус 3 за будь-якого стану; дві щогли не додаються; без щогли — як до п67.2', () => {
    expect(MAST_SENSOR_RANGE).toBe(3);
    const geo = quietGeo();
    const ic = createIntercept();
    addFighter(ic, geo, 'west');
    expect(hangarSensors(ic, geo)).toEqual([
      { x: 8, y: 4 },
      { x: 2, y: 4 },
    ]);
    ic.fighters[1].system = 'mast';
    ic.fighters[1].status = 'ремонт';
    expect(hangarSensors(ic, geo)).toEqual([
      { x: 8, y: 4 },
      { x: 2, y: 4, range: 3 },
    ]);
    addFighter(ic, geo, 'west');
    ic.fighters[2].system = 'mast';
    expect(hangarSensors(ic, geo)).toEqual([
      { x: 8, y: 4 },
      { x: 2, y: 4, range: 3 },
    ]);
    ic.fighters[1].system = 'afterburner'; // перша з двох у ангарі без щогли — радіус від другої
    expect(hangarSensors(ic, geo)[1]).toEqual({ x: 2, y: 4, range: 3 });
  });

  it('зонд на відстані 3 від ангара зі щоглою виявляється тієї ж фази тіку; без щогли — ні', () => {
    const geo = quietGeo();
    const ic = createIntercept();
    addFighter(ic, geo, 'west');
    const free = quietGeo();
    const far = probe(geo, 15, 4); // (2, 4) → (15, 4) із замиканням: 3
    const farFree = probe(free, 15, 4);
    const tooFar = probe(geo, 2, 0); // 4
    geoTick(free, 4, hangarSensors(ic, free));
    ic.fighters[1].system = 'mast';
    geoTick(geo, 4, hangarSensors(ic, geo));
    expect(farFree.detected).toBe(false);
    expect(far.detected).toBe(true);
    expect(tooFar.detected).toBe(false);
    expect(geo.log.filter((e) => e.type === 'probe_detected')).toEqual([
      { type: 'probe_detected', probeId: far.id, pos: { x: 15, y: 4 }, minute: geo.minute },
    ]);
  });

  it('новий огляд ангара (#1109) не рахує клітинок, які вже бачить щогла іншої машини', () => {
    const geo = quietGeo();
    const east = { region: 'east' as const };
    const eastMast = { region: 'east' as const, system: 'mast' as const };
    expect(SENSOR_RANGE).toBe(2);
    // щогла східного ангара (13, 4) дотягується до x = 0 — частини зони сенсора західного ангара (2, 4)
    const plain = hangarSensorGain([east], geo, 4, 'west');
    const withMast = hangarSensorGain([eastMast], geo, 4, 'west');
    expect(plain).toBe(hangarSensorGain([], geo, 4, 'west'));
    expect(withMast).toBeLessThan(plain);
  });
});

describe('п67.2: «Форсаж» (EARS: погоня)', () => {
  // Зонд летить на місці (ціль — його клітинка не досягається за тік: рух раз на 2 тіки), машина — у вузлі (8, 4).
  function chase(system?: 'afterburner' | 'mast'): { steps: number; engaged: boolean } {
    const geo = quietGeo();
    const ic = createIntercept();
    if (system) ic.fighters[0].system = system;
    probe(geo, 8, 8, { status: 'летить', detected: true, target: { x: 8, y: 8 } });
    startIntercept(ic, geo, geo.probes[0].id);
    interceptTick(ic, geo);
    const moves = ic.log.filter((e) => e.type === 'intercept_move').length;
    return { steps: moves, engaged: ic.fighters[0].status === 'бій' };
  }

  it('з форсажем — до 3 клітинок за тік і бій тієї ж миті; без нього (і зі щоглою) — 2', () => {
    expect(AFTERBURNER_STEPS_PER_TICK).toBe(3);
    expect(chase()).toEqual({ steps: 2, engaged: false });
    expect(chase('mast')).toEqual({ steps: 2, engaged: false });
    expect(chase('afterburner')).toEqual({ steps: 3, engaged: false });
    // відстань 3: форсаж доходить третім кроком — бій з цього ж тіку
    const geo = quietGeo();
    const ic = createIntercept();
    ic.fighters[0].system = 'afterburner';
    probe(geo, 8, 7, { status: 'летить', detected: true, target: { x: 8, y: 7 } });
    startIntercept(ic, geo, geo.probes[0].id);
    interceptTick(ic, geo);
    expect(ic.fighters[0].status).toBe('бій');
    expect(ic.fighters[0].pos).toEqual({ x: 8, y: 7 });
  });
});

describe('п67.2: сейв', () => {
  it('слот «система» і склад переживають save → load → save байт-у-байт', () => {
    const p = createParty(11);
    p.workshop.store['sensor-mast'] = 1;
    p.workshop.store.afterburner = 2;
    installSystem(p.workshop, p.intercept, 'sensor-mast');
    const json = serializeParty(p, 'T');
    const q = deserializeParty(json);
    expect(q.intercept.fighters[0].system).toBe('mast');
    expect(q.workshop.store).toMatchObject({ 'sensor-mast': 0, afterburner: 2 });
    expect(serializeParty(q, 'T')).toBe(json);
  });

  it('сейв без нових полів (v1.2.0) — машини без модуля слота, на складі 0', () => {
    const d = JSON.parse(serializeParty(createParty(11), 'T'));
    delete d.state.workshop.store['sensor-mast'];
    delete d.state.workshop.store.afterburner;
    const q = deserializeParty(JSON.stringify(d));
    expect(q.intercept.fighters[0].system).toBeUndefined();
    expect(q.workshop.store).toMatchObject({ 'sensor-mast': 0, afterburner: 0 });
  });

  it('сейв v8 зі слотом «система» — машина без модуля (слота до v9 не було)', () => {
    const d = JSON.parse(serializeParty(createParty(11), 'T'));
    d.version = SAVE_VERSION_V8;
    for (const f of d.state.intercept.fighters) delete f.pilot;
    d.state.intercept.fighters[0].system = 'mast';
    expect(deserializeParty(JSON.stringify(d)).intercept.fighters[0].system).toBeUndefined();
  });

  it('невідомий модуль слота — відмова «перехоплення»', () => {
    const ok = JSON.parse(serializeParty(createParty(11), 'T'));
    for (const bad of ['gun', true, null, 1]) {
      const d = structuredClone(ok);
      d.state.intercept.fighters[0].system = bad;
      expect(() => deserializeParty(JSON.stringify(d))).toThrow('Пошкоджені дані збереження: перехоплення');
    }
  });
});
