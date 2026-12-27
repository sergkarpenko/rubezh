// src/core/party-bot-skylark.test.ts
// п82.5 (ADR-0366 п. 16, EARS 17): бот партії кує «Жайвора» в «Кузні», а план спорядження видає його загонові.
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_POLICY, DEFAULT_PARTY_POLICY, partyBotScienceStep, partyBotSkylarkStep, type PartyBotPolicy } from './party-bot';
import { forgePrice } from './campaign';
import { hirePrice } from './economy';
import { createParty, type Party } from './save';
import { readySoldiers } from './squad';
import { WORKSHOP_CATALOG, equipItem, equipmentOf } from './workshop';

const LARKS: PartyBotPolicy = { ...DEFAULT_PARTY_POLICY, name: 'larks', skylarks: 2 };
const queue = (p: Party): string[] => p.workshop.queue.map((o) => o.id);
function party(money = 5000): Party {
  const p = createParty(42, 'норма');
  p.econ.money = money;
  return p;
}
const wear = (p: Party, i: number): void => {
  p.workshop.store.skylark += 1;
  equipItem(p.workshop, readySoldiers(p.roster)[i], 'skylark');
};

describe('п82.5: замовлення «Жайвора» (partyBotSkylarkStep)', () => {
  it('без поля — нічого; з полем — одне за раз, лише з порожньою чергою', () => {
    const p = party();
    partyBotSkylarkStep(p, DEFAULT_PARTY_POLICY);
    expect(queue(p)).toEqual([]);
    partyBotSkylarkStep(p, LARKS);
    partyBotSkylarkStep(p, LARKS);
    expect(queue(p)).toEqual(['skylark']);
  });

  it('рахує виданих загонові й складські разом: до числа політики, але не більше за загін', () => {
    const p = party();
    wear(p, 0);
    partyBotSkylarkStep(p, LARKS);
    expect(queue(p)).toEqual(['skylark']);
    p.workshop.queue = [];
    p.workshop.store.skylark = 1;
    partyBotSkylarkStep(p, LARKS);
    expect(queue(p)).toEqual([]);
    // у бійця поза загоном (четвертий за чергою) — не рахується
    const q = party();
    wear(q, 0);
    wear(q, 3);
    partyBotSkylarkStep(q, LARKS);
    expect(queue(q)).toEqual(['skylark']);
    // загін із трьох: третього «Жайвора» досить і політиці на дев'ять
    const r = party();
    r.workshop.store.skylark = 3;
    partyBotSkylarkStep(r, { ...LARKS, skylarks: 9 });
    expect(queue(r)).toEqual([]);
    r.workshop.store.skylark = 2;
    partyBotSkylarkStep(r, { ...LARKS, skylarks: 9 });
    expect(queue(r)).toEqual(['skylark']);
  });

  it('гроші — з резервом найму повного загону', () => {
    const { regions } = party().campaign;
    const reserve = hirePrice('норма', regions) * LARKS.hireUpTo + LARKS.hireReserve;
    const cost = forgePrice(WORKSHOP_CATALOG.skylark.cost, 'норма', regions);
    const poor = party(reserve + cost - 1);
    partyBotSkylarkStep(poor, LARKS);
    expect(queue(poor)).toEqual([]);
    const enough = party(reserve + cost);
    partyBotSkylarkStep(enough, LARKS);
    expect(queue(enough)).toEqual(['skylark']);
    expect(enough.econ.money).toBe(reserve);
  });

  it('крок «Кузні»: останнім — після перехоплювача; без інших покупок політики теж працює', () => {
    const p = party();
    partyBotScienceStep(p, { ...LARKS, interceptorsUpTo: 2 });
    expect(queue(p)).toEqual(['interceptor']);
    const q = party();
    partyBotScienceStep(q, LARKS);
    expect(queue(q)).toEqual(['skylark']);
  });

  it('політика кампанії: видає зі складу першим бійцям загону й замовляє наступного', () => {
    expect(CAMPAIGN_POLICY.skylarks).toBe(1);
    expect(DEFAULT_PARTY_POLICY.skylarks).toBeUndefined();
    const p = party();
    p.workshop.store.skylark = 2;
    partyBotScienceStep(p, { ...LARKS, equip: true });
    const have = readySoldiers(p.roster).map((s) => equipmentOf(p.workshop, s.id)?.skylark === true);
    expect(have.slice(0, 4)).toEqual([true, true, false, false]);
    expect(queue(p)).toEqual([]);
  });
});
