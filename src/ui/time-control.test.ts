// @vitest-environment jsdom
// src/ui/time-control.test.ts
// Т.43: зупинки кнопок часу. Стан готується правкою партії (createParty(42) +
// події в журналах), а не пошуком «щасливого» сіду: модуль лише порівнює стан
// до і після тіку, тож тік тут — функція, що дописує потрібну подію.

import { describe, expect, it } from 'vitest';
import type { Probe } from '../core/geo';
import { createParty, type Party } from '../core/save';
import { geoHotkey, isSpaceForEvent, runTime, shouldStop, stopEvents, takeSnapshot, type RunMode, type StopEvent } from './time-control';

function probe(id: string, detected: boolean): Probe {
  return {
    id,
    kind: 'розвідник',
    pos: { x: 1, y: 1 },
    target: { x: 1, y: 1 },
    status: 'приземлився',
    detected,
    landedTicksLeft: 8,
  } as Probe;
}

// Дії «одного тіку», кожна дає рівно одну подію зупинки (або жодної).
const TICKS: Record<StopEvent | 'landed_hidden' | 'nothing' | 'died_in_hospital', (p: Party) => void> = {
  probe_detected: (p) => {
    p.geo.probes.push(probe('u1', true));
    p.geo.log.push({ type: 'probe_detected', probeId: 'u1', pos: { x: 1, y: 1 }, minute: 0 });
  },
  probe_landed: (p) => {
    p.geo.probes.push(probe('u2', true));
    p.geo.log.push({ type: 'probe_landed', probeId: 'u2', pos: { x: 1, y: 1 }, minute: 0 });
  },
  landed_hidden: (p) => {
    p.geo.probes.push(probe('u3', false));
    p.geo.log.push({ type: 'probe_landed', probeId: 'u3', pos: { x: 1, y: 1 }, minute: 0 });
  },
  project_completed: (p) => void p.research.log.push({ type: 'project_completed', id: 'armor' }),
  produced: (p) => void p.workshop.log.push({ type: 'produced', id: 'armor' }),
  recovered: (p) => {
    delete p.roster.hospital[p.roster.soldiers[0].id];
  },
  repair_done: (p) => void p.geo.log.push({ type: 'fighter_repair_done', minute: 0 }),
  // п18.5 (ADR-0157): штурм вузла (бій почнеться) і програний штурм без боєготових — одна подія «assault»
  assault: (p) => void p.geo.log.push({ type: 'base_assault', threshold: 60, minute: 0 }),
  // п23.6 (ADR-0197): новий інцидент району — зупинка обох кнопок
  incident: (p) =>
    void p.geo.log.push({
      type: 'incident_spawned',
      incidentId: 'incident1',
      incident: 'якір',
      region: 'west',
      pos: { x: 1, y: 1 },
      minute: 0,
    }),
  // п25.3 (рішення власника Т.257): готове приміщення бази — зупинка «До події»
  built: (p) => void p.research.log.push({ type: 'built', kind: 'boiler', level: 1, place: 6 }),
  nothing: (p) => void p.geo.log.push({ type: 'day', day: 2, minute: 0 }),
  // поранений зник із лікарні, бо його прибрали з ростеру, — це не одужання
  died_in_hospital: (p) => {
    const id = p.roster.soldiers[0].id;
    delete p.roster.hospital[id];
    p.roster.soldiers = p.roster.soldiers.filter((s) => s.id !== id);
  },
};

function eventsAfter(kind: keyof typeof TICKS): StopEvent[] {
  const p = createParty(42);
  p.roster.hospital[p.roster.soldiers[0].id] = 5;
  const before = takeSnapshot(p);
  TICKS[kind](p);
  return stopEvents(p, before);
}

// Прогін: подія `kind` стається на тіку `at` (рахунок з 1); решта тіків порожні.
function run(mode: RunMode, kind: keyof typeof TICKS, at: number, halted: () => boolean = () => false): number {
  const p = createParty(42);
  p.roster.hospital[p.roster.soldiers[0].id] = 5;
  let n = 0;
  return runTime(
    mode,
    p,
    () => {
      n++;
      if (n === at) TICKS[kind](p);
    },
    halted
  );
}

const SIX: StopEvent[] = ['probe_detected', 'probe_landed', 'project_completed', 'produced', 'recovered', 'repair_done'];

describe('Т.43: події зупинки (stopEvents)', () => {
  it.each(SIX)('подія %s розпізнається після тіку', (kind) => {
    expect(eventsAfter(kind)).toEqual([kind]);
  });

  it('п18.5: програний штурм без бою (assault_lost) — та сама подія «assault»', () => {
    const p = createParty(42);
    const before = takeSnapshot(p);
    p.geo.log.push({ type: 'assault_lost', money: 90, minute: 0 });
    expect(stopEvents(p, before)).toEqual(['assault']);
  });

  it('п23.6: новий інцидент (incident_spawned) — подія «incident» обох кнопок; пропущений — ні', () => {
    expect(eventsAfter('incident')).toEqual(['incident']);
    expect(shouldStop('event', ['incident'])).toBe(true);
    expect(shouldStop('day', ['incident'])).toBe(true);
    expect(run('day', 'incident', 9)).toBe(9);
    const p = createParty(42);
    const before = takeSnapshot(p);
    p.geo.log.push({ type: 'incident_missed', incidentId: 'incident1', region: 'west', minute: 0 });
    expect(stopEvents(p, before)).toEqual([]);
  });

  it('#778: «Обряд» і «Штурм району» облоги — подія «incident» обох кнопок; пропущений штурм — ні', () => {
    for (const type of ['rite_spawned', 'storm_spawned'] as const) {
      const p = createParty(42);
      const before = takeSnapshot(p);
      p.geo.log.push({ type, region: 'west', pos: { x: 1, y: 1 }, minute: 0 });
      expect(stopEvents(p, before)).toEqual(['incident']);
    }
    const p = createParty(42);
    const before = takeSnapshot(p);
    p.geo.log.push({ type: 'storm_missed', region: 'west', minute: 0 });
    expect(stopEvents(p, before)).toEqual([]);
  });

  it('приземлення невиявленого зонда — не подія (туман)', () => {
    expect(eventsAfter('landed_hidden')).toEqual([]);
  });

  it('тік без подій і зникнення пораненого з ростеру — не події', () => {
    expect(eventsAfter('nothing')).toEqual([]);
    expect(eventsAfter('died_in_hospital')).toEqual([]);
  });

  it('п19.6: готовий перехоплювач — зупинка «Кузні» (produced), замовлення — ні', () => {
    const p = createParty(42);
    const before = takeSnapshot(p);
    p.workshop.log.push({ type: 'interceptor_order', region: 'east', ticks: 48 });
    expect(stopEvents(p, before)).toEqual([]);
    p.workshop.log.push({ type: 'interceptor_produced', fighter: 2, region: 'east' });
    expect(stopEvents(p, before)).toEqual(['produced']);
    expect(shouldStop('event', ['produced'])).toBe(true);
    expect(shouldStop('day', ['produced'])).toBe(false);
  });

  it('п25.3: готове приміщення (built) — зупинка «До події», «+1 доба» — ні; початок будівництва і знос — ні', () => {
    expect(eventsAfter('built')).toEqual(['built']);
    expect(shouldStop('event', ['built'])).toBe(true);
    expect(shouldStop('day', ['built'])).toBe(false);
    expect(run('event', 'built', 7)).toBe(7);
    expect(run('day', 'built', 7)).toBe(48);
    const p = createParty(42);
    const before = takeSnapshot(p);
    p.research.log.push({ type: 'build', kind: 'post', level: 1, place: 5 }, { type: 'demolish', kind: 'post', place: 5 });
    expect(stopEvents(p, before)).toEqual([]);
  });

  it('події до відбитка не рахуються', () => {
    const p = createParty(42);
    TICKS.probe_detected(p);
    TICKS.produced(p);
    expect(stopEvents(p, takeSnapshot(p))).toEqual([]);
  });
});

describe('Т.43: правило режиму (shouldStop)', () => {
  it('«До події» зупиняється на кожній із шести подій Т.43 і на штурмі, «+1 доба» — на двох подіях зондів і штурмі (п18.5)', () => {
    for (const kind of SIX) {
      expect(shouldStop('event', [kind])).toBe(true);
      expect(shouldStop('day', [kind])).toBe(kind === 'probe_detected' || kind === 'probe_landed');
    }
    // п18.5 (рішення власника «А. Два вікна + зупинка»): штурм вузла зупиняє обидві кнопки
    expect(shouldStop('event', ['assault'])).toBe(true);
    expect(shouldStop('day', ['assault'])).toBe(true);
    expect(shouldStop('event', [])).toBe(false);
    expect(shouldStop('day', [])).toBe(false);
  });
});

describe('Т.43: прогін часу (runTime)', () => {
  it.each(SIX)('«До події» зупиняється після тіку з подією %s', (kind) => {
    expect(run('event', kind, 7)).toBe(7);
  });

  it('«+1 доба» зупиняється на виявленні й приземленні, решту подій проходить', () => {
    expect(run('day', 'probe_detected', 7)).toBe(7);
    expect(run('day', 'probe_landed', 7)).toBe(7);
    for (const kind of ['project_completed', 'produced', 'recovered', 'repair_done'] as const) {
      expect(run('day', kind, 7)).toBe(48);
    }
  });

  it('п18.5: «До події» і «+1 доба» зупиняються на штурмі вузла', () => {
    expect(run('event', 'assault', 9)).toBe(9);
    expect(run('day', 'assault', 9)).toBe(9);
  });

  it('без подій — рівно 48 тіків (1 доба) в обох режимах', () => {
    expect(run('event', 'nothing', 3)).toBe(48);
    expect(run('day', 'nothing', 3)).toBe(48);
    expect(run('event', 'landed_hidden', 3)).toBe(48);
  });

  it('подія на 48-му тіку — зупинка на ньому, на 49-й прогін не йде', () => {
    expect(run('event', 'produced', 48)).toBe(48);
    expect(run('event', 'produced', 49)).toBe(48);
  });

  it('технічна зупинка: час не йде (бій, повітряний бій, банкрутство) — тіків немає або цикл обривається', () => {
    expect(run('event', 'nothing', 1, () => true)).toBe(0);
    let calls = 0;
    expect(run('day', 'nothing', 1, () => ++calls > 5)).toBe(5);
  });

  it('кампанію завершено цим тіком — зупинка одразу', () => {
    const p = createParty(42);
    let n = 0;
    const done = runTime(
      'day',
      p,
      () => {
        if (++n === 4) p.campaign.status = 'перемога';
      },
      () => false
    );
    expect(done).toBe(4);
  });
});

describe('Т.43: пробіл (isSpaceForEvent)', () => {
  const ev = (init: KeyboardEventInit, target?: HTMLElement): KeyboardEvent => {
    const e = new KeyboardEvent('keydown', { bubbles: true, ...init });
    (target ?? document.body).dispatchEvent(e);
    return e;
  };

  it('пробіл поза полями — так; інша клавіша, повтор і модифікатори — ні', () => {
    expect(isSpaceForEvent(ev({ key: ' ', code: 'Space' }))).toBe(true);
    expect(isSpaceForEvent(ev({ key: 'e', code: 'KeyE' }))).toBe(false);
    expect(isSpaceForEvent(ev({ key: ' ', code: 'Space', repeat: true }))).toBe(false);
    expect(isSpaceForEvent(ev({ key: ' ', code: 'Space', ctrlKey: true }))).toBe(false);
  });

  it.each([
    ['input', false],
    ['textarea', false],
    ['select', false],
    ['button', true], // рішення власника 15.11.2026: пробіл — «До події» і з фокусом на кнопці після кліку мишею
  ] as const)('пробіл із фокусом на <%s> — %s', (tag, expected) => {
    const t = document.createElement(tag);
    document.body.appendChild(t);
    expect(isSpaceForEvent(ev({ key: ' ', code: 'Space' }, t))).toBe(expected);
    t.remove();
  });

  it('Т.98: кнопку, вибрану з клавіатури, пробіл натискає сам — не «До події»', () => {
    const b = document.createElement('button');
    document.body.appendChild(b);
    expect(isSpaceForEvent(ev({ key: ' ', code: 'Space' }, b), true)).toBe(false);
    expect(isSpaceForEvent(ev({ key: ' ', code: 'Space' }, b), false)).toBe(true); // після кліку мишею
    expect(isSpaceForEvent(ev({ key: ' ', code: 'Space' }), true)).toBe(true); // фокусу на кнопці немає
    b.remove();
  });
});

describe('Т.98: гарячі клавіші геосцени (geoHotkey)', () => {
  const ev = (init: KeyboardEventInit, target?: HTMLElement): KeyboardEvent => {
    const e = new KeyboardEvent('keydown', { bubbles: true, ...init });
    (target ?? document.body).dispatchEvent(e);
    return e;
  };

  it.each([
    ['KeyD', 'd', 'day'],
    ['KeyT', 't', 'tick'],
    ['KeyN', 'n', 'next'],
    ['KeyD', 'в', 'day'], // українська розкладка — та сама фізична клавіша
    ['KeyE', 'e', null],
    ['Space', ' ', null],
  ] as const)('%s («%s») — %s', (code, key, expected) => {
    expect(geoHotkey(ev({ code, key }))).toBe(expected);
  });

  it('утримання і модифікатори клавішу не дають', () => {
    expect(geoHotkey(ev({ code: 'KeyD', repeat: true }))).toBeNull();
    for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey'] as const)
      expect(geoHotkey(ev({ code: 'KeyD', [mod]: true }))).toBeNull();
  });

  it.each(['input', 'textarea', 'select'] as const)('з <%s> клавіша — звичайний символ', (tag) => {
    const t = document.createElement(tag);
    document.body.appendChild(t);
    expect(geoHotkey(ev({ code: 'KeyD', key: 'd' }, t))).toBeNull();
    t.remove();
  });
});
