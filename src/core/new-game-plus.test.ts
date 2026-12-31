// src/core/new-game-plus.test.ts — п33.2 (ADR-0265 п. 1–3): «Нова гра+» — коли відкривається, що переходить, щаблі,
// надбавка ворогів у кожному бою, множник загрози, сейв v8 і детермінізм.
import { describe, expect, it } from 'vitest';
import { NG_PLUS_MAX, NG_PLUS_THREAT_PCT, campaignTick, ngEnemies, ngThreatDelta, ngTier, type CampaignState } from './campaign';
import {
  ASSAULT_ENEMIES,
  GATE_ENEMIES,
  GATE_ZONE_CENTER,
  completeGate,
  createAssault,
  createGateMission,
  createHeartMission,
  heartEscort,
} from './assault';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { FINALE_ESCORT, SORTIES, SORTIE_ENEMIES, completeFinale, completeSortie, enterThirdGoal } from './third-goal';
import { BEYOND_SPAWN, createFinaleMission, createSortieMission } from './beyond';
import { INCIDENT_ALIENS, createIncidentMission, createMission, createSealMission, makeSoldier, reachable, type Mission } from './mission';
import { createGeoGame } from './geo';
import { SWARM_SIZE } from './enemies';
import { REGION_IDS } from './regions';
import { INCIDENT_TYPES, type IncidentsState } from './incidents';
import { STARTING_ROSTER_SIZE, recruitSoldier } from './squad';
import { storyTick } from './story';
import {
  canStartNewGamePlus,
  createNewGamePlus,
  NG_PLUS_VETERANS,
  NG_SEEN_CARDS,
  ngProtocols,
  ngVeterans,
  nextNgTier,
} from './new-game-plus';
import { createParty, deserializeParty, serializeParty, type Party } from './save';
import { equipItem } from './workshop';
import { DOCTRINE_IDS } from './doctrine';
import type { Unit, Vec2 } from './combat';

function tick(p: Party): void {
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
}

// Партія в третій меті після всіх вилазок (Брама, печаті, «Серце», вилазки — через ядро; як third-goal-finale.test.ts).
function sortiesWon(ngPlus?: number): Party {
  const p = createParty(42);
  if (ngPlus !== undefined) p.campaign.ngPlus = ngPlus;
  p.research.completed.push('gate-key');
  p.geo.minute = 600;
  p.campaign.threat = 30;
  completeGate(p, 'перемога');
  enterSecondGoal(p);
  for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
  tick(p);
  p.geo.minute = 6000;
  return p;
}

function heartWin(p: Party): void {
  completeHeart(p, 'перемога');
}

// Третя перемога: «Серце», три вилазки і фінал «джерело Голосу» — через ядро.
function thirdVictory(ngPlus?: number): Party {
  const p = sortiesWon(ngPlus);
  heartWin(p);
  enterThirdGoal(p);
  for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
  p.geo.minute = 9000;
  completeFinale(p, 'перемога', 5);
  return p;
}

const squad = (n = 3): Unit[] => ['Іван', 'Олена', 'Тарас', 'Марко', 'Ліна'].slice(0, n).map((name, i) => makeSoldier('s' + (i + 1), name));
const aliens = (m: Mission): Unit[] =>
  m.state.units.filter((u) => u.side === 'alien' && !u.anchor && u.kind !== 'warden' && u.kind !== 'avatar' && u.kind !== 'queen');
// Місць складу: зграя — SWARM_SIZE трутнів на одному місці (makeEnemies, п29.2).
const slots = (m: Mission): number => {
  const a = aliens(m);
  const swarm = a.filter((u) => u.kind === 'swarm').length;
  return a.length - swarm + swarm / SWARM_SIZE;
};
const key = (c: Vec2): string => c.x + ',' + c.y;

function expectDistinctPassable(m: Mission): void {
  const cells = m.state.units.map((u) => key(u.pos));
  expect(new Set(cells).size).toBe(cells.length);
  for (const u of m.state.units) expect(m.state.map.blocked.has(key(u.pos))).toBe(false);
}

describe('п33.2: коли відкривається «Нова гра+» (ADR-0265 п. 1)', () => {
  it('лише після третьої перемоги: не після Брами, не після «Серця», не в звичайній партії', () => {
    expect(canStartNewGamePlus(createParty(42).campaign)).toBe(false);
    const p = sortiesWon();
    expect(canStartNewGamePlus(p.campaign)).toBe(false);
    heartWin(p);
    expect(p.campaign.status).toBe('перемога'); // «Серце» — перемога, але не третя
    expect(canStartNewGamePlus(p.campaign)).toBe(false);
    const won = thirdVictory();
    expect(canStartNewGamePlus(won.campaign)).toBe(true);
  });

  it('не після третьої перемоги — throw', () => {
    expect(() => createNewGamePlus(createParty(42))).toThrow('«Нова гра+» відкривається після третьої перемоги');
  });
});

describe('п33.2: нова партія НГ+ (ADR-0265 п. 2–3)', () => {
  it('сід — наступний, пресет — той самий, щабель +1 до НГ+3; гроші, база, союзники, доктрина — з нуля', () => {
    const p = thirdVictory();
    p.econ.money = 9999;
    p.campaign.allies = ['curator'];
    p.campaign.doctrine = DOCTRINE_IDS[0];
    p.research.trophies.weaver = 3; // п75.2 (ADR-0352 п. 4): нові трофеї теж із нуля
    const n = createNewGamePlus(p);
    expect(n.seed).toBe(p.seed + 1);
    expect(n.campaign.preset).toBe(p.campaign.preset);
    expect(ngTier(n.campaign)).toBe(1);
    expect(n.campaign.status).toBe('триває');
    expect(n.campaign.threat).toBe(0);
    expect(n.campaign.allies).toBeUndefined();
    expect(n.campaign.doctrine).toBeUndefined();
    expect(n.campaign.second).toBeUndefined();
    expect(n.campaign.third).toBeUndefined();
    const fresh = createParty(p.seed + 1, p.campaign.preset);
    expect(n.econ).toEqual(fresh.econ);
    expect(n.base).toEqual(fresh.base);
    expect(n.workshop).toEqual(fresh.workshop);
    expect(n.research.scientists).toEqual([]);
    expect(n.research.trophies).toEqual(fresh.research.trophies);
    expect(n.geo.log).toEqual(fresh.geo.log);
  });

  it('щаблі: 0 → 1 → 2 → 3 → 3', () => {
    expect([0, 1, 2, 3].map((t) => nextNgTier({ ngPlus: t === 0 ? undefined : t }))).toEqual([1, 2, 3, NG_PLUS_MAX]);
    const n = createNewGamePlus(thirdVictory(NG_PLUS_MAX));
    expect(n.campaign.ngPlus).toBe(NG_PLUS_MAX);
  });

  it('три ветерани з найвищим званням (далі — досвід, далі — місце в ростері); решта — новобранці; найми далі — без повторів', () => {
    const p = thirdVictory();
    expect(p.roster.soldiers.length).toBe(6);
    const ids = p.roster.soldiers.map((s) => s.id);
    // звання: 100 і 250 — «Боєць», 400 — вище; рівні 400 — за місцем у ростері, далі 250 (більший досвід того ж звання)
    const xp = [100, 0, 400, 400, 0, 250];
    ids.forEach((id, i) => (p.roster.careers[id].xp = xp[i]));
    const want = ngVeterans(p);
    expect(want.map((u) => u.id)).toEqual([ids[2], ids[3], ids[5]]);
    p.roster.hired = 10; // четверо загинули раніше
    const n = createNewGamePlus(p);
    expect(n.roster.soldiers).toHaveLength(STARTING_ROSTER_SIZE);
    expect(n.roster.soldiers.map((s) => s.id)).toEqual([ids[2], ids[3], ids[5], 's11', 's12', 's13']);
    expect(n.roster.hired).toBe(13);
    expect(Object.keys(n.roster.careers)).toEqual(n.roster.soldiers.map((s) => s.id));
    expect(n.roster.hospital).toEqual({});
    want.forEach((v, i) => {
      const u = n.roster.soldiers[i];
      expect(u.name).toBe(v.name);
      expect(n.roster.careers[u.id]).toEqual(p.roster.careers[v.id]);
      expect(n.roster.careers[u.id]).not.toBe(p.roster.careers[v.id]);
      expect(u.hp).toBe(u.maxHp);
    });
    for (const u of n.roster.soldiers.slice(NG_PLUS_VETERANS)) expect(n.roster.careers[u.id].xp).toBe(0);
    // найми в НГ+ — нові імена й позивні, без повторів з ветеранами й новобранцями
    for (let i = 0; i < 20; i++) recruitSoldier(n.roster, n.campaign.preset);
    const names = n.roster.soldiers.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
    const signs = Object.values(n.roster.careers).map((c) => c.callsign);
    expect(new Set(signs).size).toBe(signs.length);
  });

  it('сюжетні картки бійців — уже показані; «перша втрата» не бере загиблих попередньої партії', () => {
    const p = thirdVictory();
    p.roster.hired = 10;
    p.roster.careers[p.roster.soldiers[0].id].xp = 400;
    const n = createNewGamePlus(p);
    for (const id of NG_SEEN_CARDS) expect(n.story.seen).toContain(id);
    storyTick(n, n.story);
    expect(n.story.queue.map((e) => e.card)).toEqual(['start']);
  });

  it('живих менше трьох — переходять усі, решта — новобранці', () => {
    const p = thirdVictory();
    p.roster.soldiers = p.roster.soldiers.slice(0, 2);
    const n = createNewGamePlus(p);
    expect(n.roster.soldiers.slice(0, 2).map((s) => s.name)).toEqual(p.roster.soldiers.map((s) => s.name));
    expect(n.roster.soldiers).toHaveLength(STARTING_ROSTER_SIZE);
  });

  it('ветерани — без спорядження: броня й око зняті разом з приростами, зброя — «Гарт»; поранений — здоровий', () => {
    const p = thirdVictory();
    const v = ngVeterans(p)[0];
    const base = { ...v, weapon: { ...v.weapon } };
    p.research.completed.push('armor', 'optics', 'shotgun');
    p.workshop.store.armor = 1;
    p.workshop.store.optics = 1;
    p.workshop.store.shotgun = 1;
    p.workshop.store.stim = 1;
    equipItem(p.workshop, v, 'armor');
    equipItem(p.workshop, v, 'optics');
    equipItem(p.workshop, v, 'shotgun');
    equipItem(p.workshop, v, 'stim');
    p.workshop.store.rune = 1; // п75.3: виріб зі здобичі, як усе спорядження, у «Нову гру+» не переходить (ADR-0265)
    equipItem(p.workshop, v, 'rune');
    expect(v.firingAccuracy).not.toBe(base.firingAccuracy);
    v.hp = 1;
    const n = createNewGamePlus(p);
    const u = n.roster.soldiers[0];
    expect(u.name).toBe(v.name);
    expect(u.armor).toBe(base.armor);
    expect(u.maxAp).toBe(base.maxAp);
    expect(u.firingAccuracy).toBe(base.firingAccuracy);
    expect(u.weapon.name).toBe(base.weapon.name);
    expect(u.hp).toBe(u.maxHp);
    expect(n.workshop.equipped).toEqual({});
    // попередня партія не змінилась
    expect(p.workshop.equipped[v.id]).toMatchObject({ armor: true, loot: 'rune' });
    expect(v.hp).toBe(1);
  });

  it('протоколи: вивчені переходять, ключові («Анатомія Розриву», «Пеленг брами», «Ключ брами») — ні; «Розширення» дає слот', () => {
    const p = thirdVictory();
    p.research.completed.push('rift-anatomy', 'gate-bearing', 'medkit', 'lab-extension', 'tac-net-1');
    const n = createNewGamePlus(p);
    expect(n.research.completed).toEqual(['medkit', 'lab-extension', 'tac-net-1']);
    expect(ngProtocols(p)).toEqual(n.research.completed);
    expect(n.research.slots).toBe(createParty(1).research.slots + 1);
  });

  it('детермінізм і сейв: та сама партія — той самий рядок; save → load → save; попередня партія не змінюється', () => {
    const p = thirdVictory(1);
    const before = serializeParty(p, 'T');
    const a = serializeParty(createNewGamePlus(p), 'T');
    expect(serializeParty(createNewGamePlus(p), 'T')).toBe(a);
    expect(serializeParty(p, 'T')).toBe(before);
    expect(JSON.parse(a).version).toBe(9); // п59.2: сейв v9
    expect(JSON.parse(a).state.campaign.ngPlus).toBe(2);
    expect(serializeParty(deserializeParty(a), 'T')).toBe(a);
  });
});

describe('п33.2: загроза на щаблі ×1,1ⁿ (ADR-0265 п. 3; числа — п33.6)', () => {
  it('щабель 0 — приріст як є, частки не з’являється', () => {
    const c: Pick<CampaignState, 'ngPlus' | 'threatCarry'> = {};
    expect([2, 6, -1, 0, 10].map((d) => ngThreatDelta(c, d))).toEqual([2, 6, -1, 0, 10]);
    expect(c.threatCarry).toBeUndefined();
  });

  it('щабель 1: +2 за добу — 2, 2, 2, 2, 3 (рівно ×1,1 за 5 діб); від’ємне — як є', () => {
    expect(NG_PLUS_THREAT_PCT).toBe(110);
    const c: Pick<CampaignState, 'ngPlus' | 'threatCarry'> = { ngPlus: 1 };
    expect([2, 2, 2, 2, 2].map((d) => ngThreatDelta(c, d))).toEqual([2, 2, 2, 2, 3]);
    expect(c.threatCarry).toBeUndefined();
    expect(ngThreatDelta(c, -1)).toBe(-1);
    expect(ngThreatDelta(c, 10)).toBe(11);
    expect(c.threatCarry).toBeUndefined();
    expect(ngThreatDelta(c, 5)).toBe(5);
    expect(c.threatCarry).toBe(50);
  });

  it('щабель n: сума приростів — sum × 1,1ⁿ з точністю до частки', () => {
    for (let n = 1; n <= NG_PLUS_MAX; n++) {
      const c: Pick<CampaignState, 'ngPlus' | 'threatCarry'> = { ngPlus: n };
      let sum = 0;
      for (let i = 0; i < 40; i++) sum += ngThreatDelta(c, 2 + (i % 5));
      const exact = (2 * 40 + 80) * (NG_PLUS_THREAT_PCT / 100) ** n; // 2..6 по 8 разів = 160
      expect(Math.abs(sum - exact)).toBeLessThan(1);
    }
  });

  it('campaignTick: НГ+1 — 6 діб по +2 дають 13 загрози замість 12; сейв зберігає частку', () => {
    const p = createParty(42);
    p.campaign.ngPlus = 1;
    const ref = createParty(42);
    for (let i = 0; i < 6; i++) {
      p.geo.log.push({ type: 'day', day: i + 2, minute: (i + 1) * 1440 } as never);
      ref.geo.log.push({ type: 'day', day: i + 2, minute: (i + 1) * 1440 } as never);
    }
    tick(p);
    tick(ref);
    expect(ref.campaign.threat).toBe(12);
    expect(p.campaign.threat).toBe(13); // 2 + 2 + 2 + 2 + 3 + 2, частка 0,2
    expect(p.campaign.threatCarry).toBe(20);
    const s = serializeParty(p, 'T');
    expect(deserializeParty(s).campaign.threatCarry).toBe(20);
    expect(serializeParty(deserializeParty(s), 'T')).toBe(s);
  });

  it('сейв: щабель поза 1..3, частка без щабля чи поза межами — відмова', () => {
    const p = createParty(42);
    p.campaign.ngPlus = 1;
    const good = JSON.parse(serializeParty(p, 'T'));
    for (const bad of [{ ngPlus: 0 }, { ngPlus: 4 }, { ngPlus: 1.5 }, { ngPlus: 1, threatCarry: 100 }, { ngPlus: 1, threatCarry: 0 }]) {
      const d = structuredClone(good);
      Object.assign(d.state.campaign, bad);
      expect(() => deserializeParty(JSON.stringify(d))).toThrow('Пошкоджені дані збереження: «Нова гра+»');
    }
    const d = structuredClone(good);
    delete d.state.campaign.ngPlus;
    d.state.campaign.threatCarry = 5;
    expect(() => deserializeParty(JSON.stringify(d))).toThrow('Пошкоджені дані збереження: «Нова гра+»');
  });
});

describe('п33.2: +1 ворог на щабель у кожному бою (ADR-0265 п. 3; п33.6 — з НГ+2)', () => {
  it('ngEnemies — НГ+1 без ворога, далі +1 на щабель', () => {
    expect([undefined, 1, 2, 3].map((t) => ngEnemies({ ngPlus: t }))).toEqual([0, 0, 1, 2]);
  });

  it('місія зонда, печать, інциденти: склад + щабель; щабель 0 — байт-у-байт; на НГ+3 з п’ятьма бійцями — усі на окремих прохідних клітинках', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const geo = createGeoGame({ seed: 9, spawnChance: 0 });
      geo.probes.push({
        id: 'u1',
        kind: 'збирач',
        pos: { ...geo.base },
        target: { ...geo.base },
        detected: true,
        status: 'приземлився',
        landedTicksLeft: 8,
      });
      geo.minute = seed * 30;
      const base = createMission(geo, 'u1', { squad: squad(5), threat: 0 });
      const zero = createMission(geo, 'u1', { squad: squad(5), threat: 0, ngEnemies: 0 });
      expect(JSON.stringify(zero.state.units)).toBe(JSON.stringify(base.state.units));
      const ng = createMission(geo, 'u1', { squad: squad(5), threat: 0, ngEnemies: 3 });
      expect(slots(ng)).toBe(slots(base) + 3);
      expectDistinctPassable(ng);
      const seal = createSealMission(geo, 'west', { squad: squad(5), threat: 0, ngEnemies: 3 });
      expect(slots(seal)).toBe(INCIDENT_ALIENS + 1 + 3);
      expectDistinctPassable(seal);
      for (const type of INCIDENT_TYPES) {
        const incidents: IncidentsState = {
          list: [{ id: 'i' + seed, type, region: REGION_IDS[seed % 4], pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
          nextId: seed + 1,
          day: 1,
        };
        const m = createIncidentMission(geo, incidents, 'i' + seed, { squad: squad(5), threat: 0, ngEnemies: 3 });
        const plain = createIncidentMission(geo, incidents, 'i' + seed, { squad: squad(5), threat: 0 });
        expect(m.briefing.aliens).toBe(plain.briefing.aliens + 3);
        expectDistinctPassable(m);
      }
    }
  });

  it('штурм, Брама, «Серце», вилазки й фінал: склад + щабель з кампанії; НГ+3 (+2 ворогів, п33.6) з п’ятьма бійцями — без збою', () => {
    const a = createParty(42);
    a.campaign.ngPlus = 3;
    a.campaign.threat = 60;
    a.campaign.threatCursor = a.geo.log.length;
    tick(a);
    const am = createAssault(a, { squad: squad(5) });
    expect(slots(am)).toBe(ASSAULT_ENEMIES + 1 + 2);
    expectDistinctPassable(am);

    const g = createParty(42);
    g.campaign.ngPlus = 3;
    g.research.completed.push('gate-key');
    const gm = createGateMission(g, { squad: squad(5) });
    expect(slots(gm)).toBe(GATE_ENEMIES + 1 + 2);
    expectDistinctPassable(gm);

    const h = sortiesWon(3);
    const hm = createHeartMission(h, { squad: squad(5) });
    expect(slots(hm)).toBe(heartEscort(h.campaign.preset) + 1 + 2);
    expectDistinctPassable(hm);

    heartWin(h);
    enterThirdGoal(h);
    for (let i = 0; i < SORTIES; i++) {
      const sm = createSortieMission(h, { squad: squad(5) });
      expect(slots(sm)).toBe(SORTIE_ENEMIES[i] + 1 + 2);
      expectDistinctPassable(sm);
      completeSortie(h, 'перемога', 5);
    }
    h.geo.minute = 9000;
    const fm = createFinaleMission(h, { squad: squad(5) });
    expect(slots(fm)).toBe(FINALE_ESCORT + 1 + 2);
    expectDistinctPassable(fm);
  });

  // ADR-0375 EARS 9, ADR-0376 п. 11: найбільші бої гри — 17 ворогів і Вартовий у «Серці», 14 і Аватар у джерелі; сід бою — з хвилини.
  // Перші хвилини кожного переліку — з кишенею біля кільця: без перевірки досяжності в `overflowCells` ворог став би в неї.
  // Трутні зграї — лише вільні прохідні клітинки: досяжності `swarmCells` не обіцяє.
  it('«Серце» й Аватар на «складному» НГ+3 з пʼятьма бійцями: усі — на вільних клітинках, понад зону — кільцями, крім трутнів — досяжні', () => {
    const cheb = (a: Vec2, b: Vec2): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    const minutes = Array.from({ length: 40 }, (_, i) => 6000 + i * 37);
    const h = sortiesWon(3);
    h.campaign.preset = 'складний';
    const f = thirdVictory(3);
    f.campaign.preset = 'складний';
    f.campaign.status = 'триває';
    f.campaign.third = { sorties: SORTIES }; // три вилазки виграно, фінал знову відкритий
    for (const [p, create, center, slotCount, pockets] of [
      [h, createHeartMission, GATE_ZONE_CENTER, 14 + 1 + 2, [6603, 7479, 9318]],
      [f, createFinaleMission, BEYOND_SPAWN[0], 11 + 1 + 2, [8139, 10077, 10404]],
    ] as const)
      for (const minute of [...pockets, ...minutes]) {
        p.geo.minute = minute;
        const m = create(p, { squad: squad(5) });
        // біля повного кільця зграї може бракувати клітинки — тоді трутнів менше трьох, а місце складу те саме (`swarmCells`, #1397)
        expect(Math.ceil(slots(m)), `хвилина ${minute}`).toBe(slotCount);
        expectDistinctPassable(m);
        for (const u of aliens(m)) {
          if (u.kind === 'swarm') continue; // зграя сідає навколо свого місця окремо
          expect(reachable(m.state.map, m.state.units[0]!.pos, [u.pos]), `хвилина ${minute}, ${u.id}`).toBe(true);
          expect(cheb(u.pos, center)).toBeLessThanOrEqual(3); // зона 3 × 3, далі — кільця 5 × 5 і 7 × 7
        }
      }
  }, 30_000); // 86 боїв зі звіркою досяжності: сам файл — ≈ 1 с, поруч з іншими прогонами — понад 5 с
});
