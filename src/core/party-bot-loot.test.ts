// src/core/party-bot-loot.test.ts
// п75.6 (Т.725; ADR-0352 п. 5–10, EARS 5, 13): бот партії замовляє в «Кузні» вироби зі здобичі й видає їх загонові.
import { describe, expect, it } from 'vitest';
import type { Unit } from './combat';
import {
  CAMPAIGN_POLICY,
  DEFAULT_PARTY_POLICY,
  partyBotLootStep,
  partyBotScienceStep,
  simulateParty,
  type PartyBotPolicy,
} from './party-bot';
import { PROJECT_CATALOG } from './research';
import { createParty, type Party } from './save';
import { readySoldiers } from './squad';
import { WORKSHOP_CATALOG, equipmentOf, isLootItem, type LootItemId } from './workshop';
import { forgePrice } from './campaign';

const LOOT: PartyBotPolicy = { ...DEFAULT_PARTY_POLICY, name: 'loot', loot: ['cloak', 'fuse', 'venom'] };
const price = (p: Party, id: LootItemId): number => forgePrice(WORKSHOP_CATALOG[id].cost, 'норма', p.campaign.regions);
const cost = (id: LootItemId) => WORKSHOP_CATALOG[id].trophies;

function rich(): Party {
  const p = createParty(42, 'норма');
  p.econ.money = 5000;
  return p;
}
const squad = (p: Party): Unit[] => readySoldiers(p.roster).slice(0, 3);
const worn = (p: Party): (LootItemId | undefined)[] =>
  readySoldiers(p.roster)
    .slice(0, 4) // загін і перший поза ним
    .map((s) => equipmentOf(p.workshop, s.id)?.loot);
const queue = (p: Party): string[] => p.workshop.queue.map((o) => o.id);
const launcher = (p: Party, s: Unit): void => {
  p.workshop.equipped[s.id] = { armor: false, optics: false, medkit: false, grenade: false, weapon: 'launcher' };
};

describe('п75.6: замовлення виробів зі здобичі (partyBotLootStep)', () => {
  it('без поля — нічого; за пріоритетом, на що вистачає трофеїв; лише з порожньою чергою, одне за раз', () => {
    const p = rich();
    Object.assign(p.research.trophies, cost('cloak'), cost('venom'));
    partyBotLootStep(p, DEFAULT_PARTY_POLICY);
    expect(queue(p)).toEqual([]);
    partyBotLootStep(p, LOOT);
    expect(queue(p)).toEqual(['cloak']);
    expect(p.research.trophies.shadow).toBe(0);
    partyBotLootStep(p, LOOT); // черга зайнята
    expect(queue(p)).toEqual(['cloak']);
    p.workshop.queue = [];
    partyBotLootStep(p, LOOT); // на другий плащ трофеїв немає — «Отрута рою»
    expect(queue(p)).toEqual(['venom']);
    p.workshop.queue = [];
    partyBotLootStep(p, LOOT);
    expect(queue(p)).toEqual([]);
  });

  it('гроші — з резервом hireReserve; увесь загін з виробами — замовлень немає', () => {
    const p = rich();
    Object.assign(p.research.trophies, cost('venom'));
    p.econ.money = price(p, 'venom') + LOOT.hireReserve - 1;
    partyBotLootStep(p, LOOT);
    expect(queue(p)).toEqual([]);
    p.econ.money += 1;
    partyBotLootStep(p, LOOT);
    expect(queue(p)).toEqual(['venom']);
    expect(p.econ.money).toBe(LOOT.hireReserve);
    const q = rich();
    Object.assign(q.research.trophies, cost('venom'));
    q.workshop.store.venom = 3;
    partyBotLootStep(q, LOOT);
    expect(worn(q)).toEqual(['venom', 'venom', 'venom', undefined]); // четвертий — поза загоном
    expect(queue(q)).toEqual([]);
  });

  it('трофеї незапущених ключових протоколів — у резерві (reserveTrophies)', () => {
    const key = PROJECT_CATALOG['gate-key'];
    const was = key.trophies;
    try {
      key.trophies = { swarm: 1 }; // нині жоден протокол нових трофеїв не просить
      const p = rich();
      const pol: PartyBotPolicy = { ...LOOT, reserveTrophies: true, projects: ['gate-key'] };
      p.research.trophies.swarm = cost('venom')!.swarm!;
      partyBotLootStep(p, pol);
      expect(queue(p)).toEqual([]);
      p.research.trophies.swarm += 1;
      partyBotLootStep(p, pol);
      expect(queue(p)).toEqual(['venom']);
      expect(p.research.trophies.swarm).toBe(1);
    } finally {
      key.trophies = was;
    }
  });

  it('виріб — раніше за перехоплювач: на обидва замовлення грошей досить, черга одна', () => {
    const p = rich();
    Object.assign(p.research.trophies, cost('venom'));
    partyBotScienceStep(p, { ...LOOT, interceptorsUpTo: 2 });
    expect(queue(p)).toEqual(['venom']);
    const q = rich(); // без трофеїв — перехоплювач
    partyBotScienceStep(q, { ...LOOT, interceptorsUpTo: 2 });
    expect(queue(q)).toEqual(['interceptor']);
  });

  it('«Вибухова суміш» — лише коли в загоні є кому: граната чи «Грім»', () => {
    const p = rich();
    Object.assign(p.research.trophies, cost('fuse'));
    partyBotLootStep(p, LOOT);
    expect(queue(p)).toEqual([]);
    launcher(p, squad(p)[1]);
    partyBotLootStep(p, LOOT);
    expect(queue(p)).toEqual(['fuse']);
    p.workshop.queue = [];
    p.workshop.store.fuse = 1;
    partyBotLootStep(p, LOOT);
    expect(worn(p)).toEqual([undefined, 'fuse', undefined, undefined]);
  });
});

describe('п75.6: видача виробів загонові', () => {
  it('перший за пріоритетом зі складу — один на бійця; той, що є, не міняється', () => {
    const p = rich();
    p.workshop.store.cloak = 1;
    p.workshop.store.venom = 2;
    partyBotScienceStep(p, LOOT); // крок науки з самим лише `loot` не пропускається
    expect(worn(p)).toEqual(['cloak', 'venom', 'venom', undefined]);
    p.workshop.store.cloak = 1;
    partyBotLootStep(p, LOOT);
    expect(worn(p)).toEqual(['cloak', 'venom', 'venom', undefined]);
    expect(p.workshop.store.cloak).toBe(1);
  });

  it('видає і з зайнятою чергою «Кузні» — черга спиняє лише замовлення', () => {
    const p = rich();
    Object.assign(p.research.trophies, cost('cloak'));
    partyBotLootStep(p, LOOT);
    expect(queue(p)).toEqual(['cloak']);
    p.workshop.store.venom = 1;
    partyBotLootStep(p, LOOT);
    expect(worn(p)).toEqual(['venom', undefined, undefined, undefined]);
    expect(queue(p)).toEqual(['cloak']);
  });

  it('боєць змінив «Грім» на іншу зброю — «Суміш» іде на склад, а йому — інший виріб', () => {
    const p = rich();
    const [a] = squad(p);
    launcher(p, a);
    p.workshop.store.fuse = 1;
    partyBotLootStep(p, LOOT);
    expect(worn(p)[0]).toBe('fuse');
    p.workshop.equipped[a.id].weapon = 'jet';
    p.workshop.store.venom = 1;
    partyBotLootStep(p, LOOT);
    expect(worn(p)[0]).toBe('venom');
    expect(p.workshop.store.fuse).toBe(1);
    p.workshop.equipped[a.id].grenade = true; // граната — теж вибух
    p.workshop.equipped[a.id].loot = 'fuse';
    partyBotLootStep(p, LOOT);
    expect(worn(p)[0]).toBe('fuse');
  });
});

it('п75.6: партія кампанії — виріб замовлено, викувано й видано; «Стрибка» бот не бере («Авто» ним не користується)', () => {
  expect(CAMPAIGN_POLICY.loot).toEqual(['cloak', 'rune', 'web', 'fuse', 'venom']); // порядок — частина виміру Т.725: рідкісна здобич першою
  const made = (id: string): string[] => [`order ${id}`, `produced ${id}`, `equip ${id}`];
  let last: Readonly<Party> | null = null;
  simulateParty(7, 'норма', { policy: CAMPAIGN_POLICY, incidents: true, onTick: (p) => (last = p) });
  const log = (last as unknown as Party).workshop.log.flatMap((e) => ('id' in e && isLootItem(e.id) ? [e.type + ' ' + e.id] : []));
  // п82.5 («Жайвір» у бота, ADR-0366): інша траєкторія — суміш раніше за отруту, і її двічі видано наново (до п82.5 — отрута, тоді суміш)
  // п83.5 («Кріт» у бота й пастки, ADR-0368): суміш видано наново раз
  // п84.4 (місія «Заслін» у грі, ADR-0372): суміш не видають наново, отруту після втрати викувано вдруге
  // #1384 («Грім» штурмовикові в бота, ADR-0374 п. 6): отрута, тоді суміш, без повторів
  expect(log).toEqual([...made('venom'), ...made('fuse')]);
}, 30_000);
