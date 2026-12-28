// src/core/party-bot-skylark.test.ts
// п82.5 (ADR-0366 п. 16, EARS 17), п83.5 (ADR-0368 п. 39): бот партії кує «Жайвора» й «Крота» в «Кузні», а план
// спорядження видає їх загонові.
import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_POLICY,
  DEFAULT_PARTY_POLICY,
  partyBotMoleStep,
  partyBotScienceStep,
  partyBotSkylarkStep,
  simulateParty,
  type PartyBotPolicy,
} from './party-bot';
import { forgePrice } from './campaign';
import { hirePrice } from './economy';
import { createParty, type Party } from './save';
import { readySoldiers } from './squad';
import { WORKSHOP_CATALOG, equipItem, equipmentOf } from './workshop';

const queue = (p: Party): string[] => p.workshop.queue.map((o) => o.id);
function party(money = 5000): Party {
  const p = createParty(42, 'норма');
  p.econ.money = money;
  return p;
}
describe.each([
  { id: 'skylark', field: 'skylarks', step: partyBotSkylarkStep },
  { id: 'mole', field: 'moles', step: partyBotMoleStep },
] as const)('замовлення апарата: $id', ({ id, field, step }) => {
  const POLICY: PartyBotPolicy = { ...DEFAULT_PARTY_POLICY, name: 'drones', [field]: 2 };
  const wear = (p: Party, i: number): void => {
    p.workshop.store[id] += 1;
    equipItem(p.workshop, readySoldiers(p.roster)[i], id);
  };

  it('без поля — нічого; з полем — одне за раз, лише з порожньою чергою', () => {
    const p = party();
    step(p, DEFAULT_PARTY_POLICY);
    expect(queue(p)).toEqual([]);
    step(p, POLICY);
    step(p, POLICY);
    expect(queue(p)).toEqual([id]);
  });

  it('рахує виданих загонові й складські разом: до числа політики, але не більше за загін', () => {
    const p = party();
    wear(p, 0);
    step(p, POLICY);
    expect(queue(p)).toEqual([id]);
    p.workshop.queue = [];
    p.workshop.store[id] = 1;
    step(p, POLICY);
    expect(queue(p)).toEqual([]);
    // у бійця поза загоном (четвертий за чергою) — не рахується
    const q = party();
    wear(q, 0);
    wear(q, 3);
    step(q, POLICY);
    expect(queue(q)).toEqual([id]);
    // загін із трьох: третього апарата досить і політиці на дев'ять
    const r = party();
    r.workshop.store[id] = 3;
    step(r, { ...POLICY, [field]: 9 });
    expect(queue(r)).toEqual([]);
    r.workshop.store[id] = 2;
    step(r, { ...POLICY, [field]: 9 });
    expect(queue(r)).toEqual([id]);
  });

  it('гроші — з резервом найму повного загону', () => {
    const { regions } = party().campaign;
    const reserve = hirePrice('норма', regions) * POLICY.hireUpTo + POLICY.hireReserve;
    const cost = forgePrice(WORKSHOP_CATALOG[id].cost, 'норма', regions);
    const poor = party(reserve + cost - 1);
    step(poor, POLICY);
    expect(queue(poor)).toEqual([]);
    const enough = party(reserve + cost);
    step(enough, POLICY);
    expect(queue(enough)).toEqual([id]);
    expect(enough.econ.money).toBe(reserve);
  });

  it('крок «Кузні»: останнім — після перехоплювача; без інших покупок політики теж працює', () => {
    const p = party();
    partyBotScienceStep(p, { ...POLICY, interceptorsUpTo: 2 });
    expect(queue(p)).toEqual(['interceptor']);
    const q = party();
    partyBotScienceStep(q, POLICY);
    expect(queue(q)).toEqual([id]);
  });

  it('політика кампанії: видає зі складу («Жайвора» — першим бійцям, «Крота» — одного на загін); на складі досить — не замовляє', () => {
    expect(CAMPAIGN_POLICY[field]).toBe(1);
    expect(DEFAULT_PARTY_POLICY[field]).toBeUndefined();
    const p = party();
    p.workshop.store[id] = 2;
    partyBotScienceStep(p, { ...POLICY, equip: true });
    const have = readySoldiers(p.roster).map((s) => equipmentOf(p.workshop, s.id)?.[id] === true);
    expect(have.slice(0, 4)).toEqual([true, id === 'skylark', false, false]);
    expect(queue(p)).toEqual([]);
  });
});

it('кампанія: спершу «Жайвір», тоді «Кріт» — по одному на загін', () => {
  const p = party();
  partyBotScienceStep(p, { ...DEFAULT_PARTY_POLICY, skylarks: 1, moles: 1 });
  expect(queue(p)).toEqual(['skylark']);
  p.workshop.queue = [];
  p.workshop.store.skylark = 1;
  partyBotScienceStep(p, { ...DEFAULT_PARTY_POLICY, skylarks: 1, moles: 1 });
  expect(queue(p)).toEqual(['mole']);
  p.workshop.queue = [];
  p.workshop.store.mole = 1;
  partyBotScienceStep(p, { ...DEFAULT_PARTY_POLICY, skylarks: 1, moles: 1 });
  expect(queue(p)).toEqual([]);
});

it('партія кампанії: «Крота» замовлено, викувано, видано й витрачено — наступний теж виданий', () => {
  const events: string[] = [];
  simulateParty(7, 'норма', {
    policy: CAMPAIGN_POLICY,
    maxDays: 12,
    onTick: (p) => {
      events.splice(0, events.length, ...p.workshop.log.flatMap((e) => ('id' in e && e.id === 'mole' ? [e.type] : [])));
    },
  });
  expect(events.slice(0, 3)).toEqual(['order', 'produced', 'equip']);
  expect(events.filter((t) => t === 'equip').length).toBeGreaterThan(1);
});
