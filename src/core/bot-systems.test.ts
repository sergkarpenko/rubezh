// src/core/bot-systems.test.ts
// п67.5 (Т.650, ADR-0329 п. 6): модулі слота «система» в боті кампанії — щогла машині ангара, де радіус 3 дає нові
// клітинки (одна на ангар), форсаж решті; замовлення за дефіцитом, установлення зі складу лише в ангарі.
import { describe, expect, it } from 'vitest';
import { botSystem, installBotSystems, mastGain, systemDeficit } from './bot-systems';
import { CAMPAIGN_INTERCEPTORS, CAMPAIGN_POLICY, partyBotScienceStep } from './party-bot';
import { createParty, type Party } from './save';

// нова партія з машинами в ангарах regions (id 1, 2, …), без грошей на інші купівлі бота
function party(regions: readonly ('north' | 'east' | 'west' | 'south')[]): Party {
  const p = createParty(7, 'норма');
  const f0 = p.intercept.fighters[0];
  p.intercept.fighters = regions.map((region, i) => ({ ...f0, id: i + 1, region }));
  return p;
}

describe('п67.5: щогла й форсаж у боті кампанії', () => {
  it('бот кампанії купує три машини і замовляє щоглу з форсажем після гармати й плит', () => {
    expect(CAMPAIGN_INTERCEPTORS).toBe(3);
    const orders = CAMPAIGN_POLICY.workshopOrders;
    expect(orders.slice(-3)).toEqual(['armor-plates', 'sensor-mast', 'afterburner']);
  });

  it('щогла — бічному ангару поза радаром; «Шпилі» (вузол у радарі) — форсаж', () => {
    const p = party(['north', 'east', 'west']);
    expect(mastGain(p, { region: 'north' })).toBe(0);
    expect(mastGain(p, { region: 'east' })).toBeGreaterThan(0);
    expect([1, 2, 3].map((id) => botSystem(p, id))).toEqual(['afterburner', 'mast', 'mast']);
  });

  it('одна щогла на ангар: друга машина того самого ангара — форсаж; поставлений модуль не міняється', () => {
    const p = party(['east', 'east']);
    expect([1, 2].map((id) => botSystem(p, id))).toEqual(['mast', 'afterburner']);
    p.intercept.fighters[0].system = 'afterburner';
    expect(botSystem(p, 1)).toBe('afterburner');
    expect(botSystem(p, 2)).toBe('mast'); // щоглу ще ніхто не поставив, №1 уже з форсажем
  });

  it('дефіцит — машини без модуля мінус склад і черга; установлення — лише в ангарі', () => {
    const p = party(['north', 'east']);
    expect(systemDeficit(p, 'sensor-mast')).toBe(1);
    expect(systemDeficit(p, 'afterburner')).toBe(1);
    p.workshop.store['sensor-mast'] = 1;
    p.workshop.store.afterburner = 1;
    expect(systemDeficit(p, 'sensor-mast')).toBe(0);
    p.intercept.fighters[0].status = 'погоня';
    installBotSystems(p);
    expect(p.intercept.fighters.map((f) => f.system)).toEqual([undefined, 'mast']);
    expect(p.workshop.store['sensor-mast']).toBe(0);
    p.intercept.fighters[0].status = 'на базі';
    partyBotScienceStep(p, CAMPAIGN_POLICY); // крок цеху бота ставить і форсаж зі складу
    expect(p.intercept.fighters.map((f) => f.system)).toEqual(['afterburner', 'mast']);
    expect(systemDeficit(p, 'afterburner')).toBe(0);
  });
});
