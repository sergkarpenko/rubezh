// src/core/second-goal.test.ts — п27.4 (ADR-0223; ADR-0220 п. 13, EARS 5–6): друга мета після Брами.
import { describe, expect, it } from 'vitest';
import { THREAT_BATTLE_LOST, THREAT_HEART_LOST, THREAT_MAX, THREAT_PER_DAY, campaignTick, threatDelta } from './campaign';
import {
  GATE_SPAWN,
  GATE_ZONE_CENTER,
  HEART_ESCORT,
  WARDEN_CELL,
  completeGate,
  createHeartMission,
  gateOpen,
  heartEscort,
  heartOverflowCells,
  HEART_ENEMIES,
  GATE_EXTRA_CELLS,
} from './assault';
import {
  SEAL_RETRY_MINUTES,
  SEAL_RETURN_TRUST,
  canEnterSecondGoal,
  completeHeart,
  completeSeal,
  copySecond,
  enterSecondGoal,
  heartOpen,
  sealOpen,
  sealsDone,
  validSecond,
} from './second-goal';
import { isImpassable, type Unit } from './combat';
import { SQUAD_SPAWN, createSealMission, makeSoldier, reachable, textSeed } from './mission';
import { REGION_IDS } from './regions';
import { createParty, deserializeParty, serializeParty, type Party } from './save';
import { storyTick } from './story';
import { CAMPAIGN_POLICY, partyBotHeartStep, partyBotSealStep, simulateParty } from './party-bot';
import { objectiveOf } from './objective';

function tick(p: Party): void {
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
}

// Партія одразу після перемоги над Брамою на хвилині minute.
function won(minute = 600): Party {
  const p = createParty(42);
  p.research.completed.push('gate-key');
  p.geo.minute = minute;
  p.campaign.threat = 30;
  completeGate(p, 'перемога');
  return p;
}

function squad3() {
  return [makeSoldier('s1', 'Іван'), makeSoldier('s2', 'Олена'), makeSoldier('s3', 'Тарас')];
}

describe('п27.4: вхід у другу мету (EARS 5)', () => {
  it('до «Грати далі» кампанія стоїть, як на main: загроза не росте', () => {
    const p = won();
    expect(canEnterSecondGoal(p.campaign)).toBe(true);
    p.geo.log.push({ type: 'day', day: 2, minute: 1440 });
    tick(p);
    expect(p.campaign.threat).toBe(30);
  });

  it('після входу — «триває», рахунок першої перемоги той самий, загроза знову росте, Брами немає', () => {
    const p = won();
    const score = p.campaign.score;
    const day = p.campaign.victoryDay;
    p.geo.log.push({ type: 'day', day: 2, minute: 1440 }); // прожито з замороженою кампанією — не рахується
    enterSecondGoal(p);
    expect(p.campaign.status).toBe('триває');
    expect(p.campaign.second).toEqual({ sealed: [], victoryDay: null, score: null });
    expect(p.campaign.score).toBe(score);
    expect(p.campaign.victoryDay).toBe(day);
    expect(p.geo.log.at(-1)).toEqual({ type: 'second_goal', threat: 30, minute: 600 });
    expect(p.campaign.threatCursor).toBe(p.geo.log.length);
    expect(p.campaign.trustCursor).toBe(p.geo.log.length);
    expect(gateOpen(p)).toBe(false);
    expect(canEnterSecondGoal(p.campaign)).toBe(false);
    expect(() => enterSecondGoal(p)).toThrow('Друга мета');
    p.geo.log.push({ type: 'day', day: 3, minute: 2880 });
    tick(p);
    expect(p.campaign.threat).toBe(30 + THREAT_PER_DAY);
  });

  it('без перемоги в другу мету не ввійти; інциденти — з поточної доби, без старих вікон', () => {
    expect(() => enterSecondGoal(createParty(1))).toThrow('Друга мета');
    const p = won();
    p.campaign.incidents.list.push({ id: 'incident9', type: 'якір', region: 'west', pos: { x: 1, y: 1 }, spawnedAt: 0, expiresAt: 10 });
    p.campaign.incidents.day = 1;
    p.geo.minute = 3 * 1440;
    enterSecondGoal(p);
    expect(p.campaign.incidents.list).toEqual([]);
    expect(p.campaign.incidents.day).toBe(4);
  });

  it('поразка в другій меті — рахунок першої перемоги лишається', () => {
    const p = won();
    const score = p.campaign.score;
    enterSecondGoal(p);
    p.campaign.threat = THREAT_MAX - 1;
    p.geo.log.push({ type: 'day', day: 2, minute: 1440 });
    tick(p);
    expect(p.campaign.status).toBe('поразка');
    expect(p.campaign.score).toBe(score);
    expect(p.campaign.defeatDay).not.toBeNull();
  });
});

describe('п27.4: печаті районів (EARS 6)', () => {
  it('у кожному з чотирьох районів — печать; бій «Якоря» на мапі району', () => {
    const p = won();
    expect(REGION_IDS.some((id) => sealOpen(p, id))).toBe(false);
    enterSecondGoal(p);
    expect(REGION_IDS.every((id) => sealOpen(p, id))).toBe(true);
    const m = createSealMission(p.geo, 'east', { squad: squad3(), threat: 30 });
    expect(m.briefing).toMatchObject({ op: 'печать', incident: 'якір', region: 'east', probeId: 'печать' });
    expect(objectiveOf(m.state, 'anchor')?.id).toBe('anchor');
    expect(m.state.units.some((u) => u.anchor === true)).toBe(true);
    const again = createSealMission(p.geo, 'east', { squad: squad3(), threat: 30 });
    expect(again.state.units.map((u) => u.pos)).toEqual(m.state.units.map((u) => u.pos)); // сід — 'печать:' + район + хвилина
    expect(textSeed('печать:east:600')).not.toBe(textSeed('печать:west:600'));
  });

  it('перемога — rift_sealed, печать закрита; поразка — seal_lost (+10) і повтор через добу', () => {
    const p = won();
    enterSecondGoal(p);
    completeSeal(p, 'west', 'перемога');
    expect(p.campaign.second?.sealed).toEqual(['west']);
    expect(p.geo.log.at(-1)).toEqual({ type: 'rift_sealed', region: 'west', minute: 600 });
    expect(sealOpen(p, 'west')).toBe(false);
    expect(() => completeSeal(p, 'west', 'перемога')).toThrow('Печать');
    completeSeal(p, 'north', 'евакуйовано');
    expect(p.geo.log.at(-1)).toEqual({ type: 'seal_lost', region: 'north', minute: 600 });
    expect(p.campaign.second?.sealReadyAt).toEqual({ north: 600 + SEAL_RETRY_MINUTES });
    expect(sealOpen(p, 'north')).toBe(false);
    tick(p);
    expect(p.campaign.threat).toBe(30 + THREAT_BATTLE_LOST); // закрита печать загрози не змінює («Як до Брами»)
    p.geo.minute = 600 + SEAL_RETRY_MINUTES;
    expect(sealOpen(p, 'north')).toBe(true);
    // Т.294: закрита після поразки печать знімає свій повтор — сейв завантажується (до виправлення — «друга мета»)
    completeSeal(p, 'east', 'поразка');
    completeSeal(p, 'north', 'перемога');
    expect(p.campaign.second?.sealReadyAt).toEqual({ east: 600 + 2 * SEAL_RETRY_MINUTES });
    p.geo.minute = 600 + 2 * SEAL_RETRY_MINUTES;
    completeSeal(p, 'east', 'перемога');
    expect(p.campaign.second && 'sealReadyAt' in p.campaign.second).toBe(false);
    expect(deserializeParty(serializeParty(p)).campaign.second).toEqual(p.campaign.second);
  });

  it('район, що вийшов, — печать доступна і повертає район з довірою 25 («Печать повертає район»)', () => {
    const p = won();
    enterSecondGoal(p);
    p.campaign.regions.south = { trust: 0, out: true };
    expect(sealOpen(p, 'south')).toBe(true);
    completeSeal(p, 'south', 'перемога');
    expect(p.campaign.regions.south).toEqual({ trust: SEAL_RETURN_TRUST, out: false });
    expect(p.geo.log.at(-1)).toMatchObject({ type: 'region_trust', region: 'south', trust: SEAL_RETURN_TRUST, reason: 'rift_sealed' });
  });
});

describe('п27.4: «Серце Розриву»', () => {
  function sealedAll(): Party {
    const p = won();
    enterSecondGoal(p);
    for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
    return p;
  }

  it('відкривається тіком кампанії після всіх печатей — heart_open один раз', () => {
    const p = sealedAll();
    expect(sealsDone(p.campaign)).toBe(true);
    expect(heartOpen(p)).toBe(false);
    tick(p);
    expect(heartOpen(p)).toBe(true);
    expect(p.geo.log.filter((e) => e.type === 'heart_open')).toHaveLength(1);
    tick(p);
    expect(p.geo.log.filter((e) => e.type === 'heart_open')).toHaveLength(1);
  });

  it('бій — за правилами Брами, HEART_ENEMIES (12 з п87.2) ворогів: вісім у зоні 3 × 3, решта поза нею (heartOverflowCells); з пʼятим бійцем — на одного більше', () => {
    const p = sealedAll();
    tick(p);
    p.campaign.threat = 11; // п29.2: нижче порога рою — склад без зграї (зграя в «Серці» — enemies.test.ts)
    const m = createHeartMission(p, { squad: squad3() });
    expect(m.briefing).toMatchObject({ op: 'серце', probeId: 'серце', aliens: HEART_ENEMIES + 1 }); // п29.5: + Вартовий
    expect(m.state.enemyZone).toEqual(GATE_SPAWN);
    const cells = new Set([...GATE_SPAWN, ...GATE_EXTRA_CELLS].map((c) => c.x + ',' + c.y));
    expect(cells.size).toBe(8);
    // п29.5 (ADR-0239): склад — без Вартового й вузлів (вони — у bosses.test.ts)
    const crew = (st: typeof m.state) => st.units.filter((x) => x.side === 'alien' && x.kind !== 'warden' && !x.node);
    // п73.5 (ADR-0343), п87.2 (ADR-0375): девʼятий — дванадцятий уже з трьома бійцями поза зоною, на перших клітинках кільця 5 × 5
    const near = heartOverflowCells(m.state.map, HEART_ENEMIES - 8, [
      ...GATE_SPAWN,
      ...GATE_EXTRA_CELLS,
      WARDEN_CELL,
      ...squad3().map((u) => u.pos),
    ]);
    const small = crew(m.state).map((u) => u.pos.x + ',' + u.pos.y);
    expect(small.filter((c) => cells.has(c))).toHaveLength(8);
    expect(small).toEqual(expect.arrayContaining(near.map((c) => c.x + ',' + c.y)));
    const five = [...squad3(), makeSoldier('s4', 'Ліна'), makeSoldier('s5', 'Ігор')];
    const big = createHeartMission(p, { squad: five });
    const aliens = crew(big.state);
    expect(aliens).toHaveLength(HEART_ENEMIES + 1);
    const taken = new Set(aliens.map((u) => u.pos.x + ',' + u.pos.y));
    expect(taken.size).toBe(HEART_ENEMIES + 1);
    expect([...taken].filter((c) => cells.has(c))).toHaveLength(8); // зона — уся
    const over = heartOverflowCells(big.state.map, HEART_ENEMIES + 1 - 8, [
      ...GATE_SPAWN,
      ...GATE_EXTRA_CELLS,
      WARDEN_CELL,
      ...five.map((u) => u.pos),
    ]);
    for (const c of over) {
      expect(taken.has(c.x + ',' + c.y)).toBe(true); // девʼятий — тринадцятий — перші клітинки кільця 5 × 5
      expect(Math.max(Math.abs(c.x - GATE_ZONE_CENTER.x), Math.abs(c.y - GATE_ZONE_CENTER.y))).toBe(2);
    }
  });

  // п87.2 (ADR-0375 EARS 6): супровід — не в сейві, а з таблиці рівня на старті бою
  it('партія, збережена перед «Серцем», бере чинне число супроводу за рівнем; у сейві його немає', () => {
    for (const preset of ['легкий', 'норма', 'складний'] as const) {
      const p = sealedAll();
      p.campaign.preset = preset;
      tick(p);
      p.campaign.threat = 11; // склад без зграї
      const json = serializeParty(p);
      expect(json).not.toMatch(/escort|enemies/i);
      const m = createHeartMission(deserializeParty(json), { squad: squad3() });
      expect(m.state.units.filter((u) => u.side === 'alien' && u.kind !== 'warden' && !u.node)).toHaveLength(HEART_ESCORT[preset]);
    }
  });

  it('п32.5 (ADR-0264), п87.2 (ADR-0375): супровід «Серця» за пресетом — 6 / 12 / 13 (+1 з пʼятим бійцем); клітинки понад зону — досяжні, детерміновані', () => {
    expect(HEART_ESCORT).toEqual({ легкий: 6, норма: 12, складний: 13 });
    expect(heartEscort()).toBe(HEART_ENEMIES); // без пресета — «норма»
    const five = (): Unit[] => [...squad3(), makeSoldier('s4', 'Ліна'), makeSoldier('s5', 'Ігор')];
    for (const preset of ['легкий', 'норма', 'складний'] as const) {
      const p = sealedAll();
      tick(p);
      p.campaign.preset = preset;
      p.campaign.threat = 11;
      const a = createHeartMission(p, { squad: five() });
      const crew = a.state.units.filter((x) => x.side === 'alien' && x.kind !== 'warden' && !x.node);
      expect(crew).toHaveLength(HEART_ESCORT[preset] + 1);
      for (const u of crew) expect(reachable(a.state.map, SQUAD_SPAWN[0], [u.pos])).toBe(true);
      const b = createHeartMission(p, { squad: five() }); // той самий сід — ті самі клітинки й типи
      expect(b.state.units.map((u) => [u.id, u.kind, u.pos.x, u.pos.y])).toEqual(
        a.state.units.map((u) => [u.id, u.kind, u.pos.x, u.pos.y])
      );
    }
  });

  it('heartOverflowCells: нуль і менше — порожньо; кільця від другого, без зайнятих і непрохідних', () => {
    const p = sealedAll();
    tick(p);
    const map = createHeartMission(p, { squad: squad3() }).state.map;
    expect(heartOverflowCells(map, 0, [])).toEqual([]);
    expect(heartOverflowCells(map, -1, [])).toEqual([]);
    const got = heartOverflowCells(map, 20, []);
    expect(got).toHaveLength(20);
    expect(new Set(got.map((c) => c.x + ',' + c.y)).size).toBe(20);
    for (const c of got) {
      expect(Math.max(Math.abs(c.x - GATE_ZONE_CENTER.x), Math.abs(c.y - GATE_ZONE_CENTER.y))).toBeGreaterThanOrEqual(2);
      expect(isImpassable(map, c)).toBe(false);
    }
    const skip = heartOverflowCells(map, 1, [got[0]]);
    expect(skip[0]).toEqual(got[1]);
  });

  it('перемога — знову «перемога», другий рядок рахунку; перший рахунок не змінюється', () => {
    const p = sealedAll();
    const first = p.campaign.score;
    tick(p);
    p.geo.minute += 1440;
    completeHeart(p, 'перемога');
    expect(p.campaign.status).toBe('перемога');
    expect(p.campaign.score).toBe(first);
    expect(p.campaign.second?.score).not.toBeNull();
    expect(p.campaign.second?.victoryDay).toBe(2);
    expect(p.geo.log.at(-1)).toMatchObject({ type: 'campaign_victory2', day: 2 });
    expect(canEnterSecondGoal(p.campaign)).toBe(false); // «Грати далі» після «Серця» — без нової мети
    expect(() => completeHeart(p, 'перемога')).toThrow('Серце');
  });

  it.each(['поразка', 'евакуйовано'] as const)('%s — heart_lost (+20, п30.6) і повтор через добу', (outcome) => {
    const p = sealedAll();
    tick(p);
    completeHeart(p, outcome);
    expect(p.geo.log.at(-1)).toEqual({ type: 'heart_lost', minute: 600 });
    expect(threatDelta(p.geo.log, p.geo.log.length - 1)).toBe(THREAT_HEART_LOST); // п30.6 (ADR-0251): печать — як і раніше +10
    expect([THREAT_HEART_LOST, threatDelta([{ type: 'seal_lost', region: 'north', minute: 0 }], 0)]).toEqual([20, THREAT_BATTLE_LOST]);
    expect(heartOpen(p)).toBe(false);
    p.geo.minute = 600 + SEAL_RETRY_MINUTES;
    expect(heartOpen(p)).toBe(true);
  });
});

describe('п27.4: сейв v8 з другою метою', () => {
  it('save → load → save — байт у байт; без другої мети поля немає', () => {
    const plain = createParty(3);
    expect(JSON.parse(serializeParty(plain)).state.campaign.second).toBeUndefined();
    const p = won();
    enterSecondGoal(p);
    completeSeal(p, 'west', 'перемога');
    completeSeal(p, 'east', 'поразка');
    const json = serializeParty(p);
    const q = deserializeParty(json);
    expect(q.campaign.second).toEqual(p.campaign.second);
    expect(serializeParty(q)).toBe(json);
  });

  it('пошкоджена друга мета — відмова', () => {
    const p = won();
    enterSecondGoal(p);
    const bad = (patch: (c: Record<string, unknown>) => void): string => {
      const d = JSON.parse(serializeParty(p));
      patch(d.state.campaign);
      return JSON.stringify(d);
    };
    expect(() => deserializeParty(bad((c) => (c.second = { sealed: ['west', 'west'], victoryDay: null, score: null })))).toThrow(
      'друга мета'
    );
    expect(() => deserializeParty(bad((c) => (c.second = { sealed: ['moon'], victoryDay: null, score: null })))).toThrow('друга мета');
    expect(() =>
      deserializeParty(bad((c) => (c.second = { sealed: [], sealReadyAt: { west: -1 }, victoryDay: null, score: null })))
    ).toThrow('друга мета');
    expect(() => deserializeParty(bad((c) => (c.second = { sealed: [], heartReadyAt: 1.5, victoryDay: null, score: null })))).toThrow(
      'друга мета'
    );
    // «перемога» в другій меті — лише з рахунком «Серця», і навпаки
    expect(() => deserializeParty(bad((c) => (c.status = 'перемога')))).toThrow('друга мета');
    expect(() => deserializeParty(bad((c) => (c.second = { sealed: [], victoryDay: 3, score: null })))).toThrow('друга мета');
    expect(() => deserializeParty(bad((c) => (c.second = null)))).toThrow('друга мета');
    // Т.294 (аудит PR #616): сейв v8 до виправлення completeSeal — повтор закритої печаті; вантажиться без нього
    const stale = deserializeParty(
      bad((c) => (c.second = { sealed: ['west'], sealReadyAt: { west: 9, north: 7 }, victoryDay: null, score: null }))
    );
    expect(stale.campaign.second).toEqual({ sealed: ['west'], sealReadyAt: { north: 7 }, victoryDay: null, score: null });
  });

  it('validSecond і copySecond: зайві ключі не переживають копії', () => {
    const s = { sealed: ['west' as const], sealReadyAt: { north: 5 }, victoryDay: null, score: null, extra: 1 };
    expect(validSecond(s, 'триває')).toBe(true);
    expect(validSecond(s, 'перемога')).toBe(false);
    expect(copySecond(s)).toEqual({ sealed: ['west'], sealReadyAt: { north: 5 }, victoryDay: null, score: null });
    // аудит PR #592: неузгоджений стан — відмова
    const all = ['west', 'north', 'east', 'south'];
    const score = { probesShotDown: 0, missionsWon: 1, veteransAlive: 2, moneyLeft: 3, total: 4 };
    expect(validSecond({ sealed: [], heartReadyAt: 0, victoryDay: null, score: null }, 'триває')).toBe(false); // «Серце» без печаток
    // Т.294: повтор закритої печаті (сейв до виправлення completeSeal) — не відмова; копія його відкидає
    const stale = { sealed: ['west' as const], sealReadyAt: { west: 9 }, victoryDay: null, score: null };
    expect(validSecond(stale, 'триває')).toBe(true);
    expect(copySecond(stale)).toEqual({ sealed: ['west'], victoryDay: null, score: null });
    expect(copySecond({ ...stale, sealReadyAt: { west: 9, north: 7 } })).toEqual({ ...stale, sealReadyAt: { north: 7 } });
    expect(validSecond({ sealed: all, victoryDay: 3, score }, 'перемога')).toBe(false); // перемога без відкритого «Серця»
    expect(validSecond({ sealed: all, heartReadyAt: 0, victoryDay: 3, score: {} }, 'перемога')).toBe(false);
    expect(validSecond({ sealed: all, heartReadyAt: 0, victoryDay: 3, score: { ...score, total: NaN } }, 'перемога')).toBe(false);
    expect(validSecond({ sealed: all, heartReadyAt: 0, victoryDay: 3, score }, 'перемога')).toBe(true);
  });
});

describe('п27.4: сюжетні картки другої мети', () => {
  it('вхід, печать району, «Серце» відкрите, друга перемога — у чергу', () => {
    const p = won();
    storyTick(p, p.story);
    p.story.queue = [];
    enterSecondGoal(p);
    completeSeal(p, 'north', 'перемога');
    storyTick(p, p.story);
    expect(p.story.queue.map((e) => e.card)).toEqual(['second-goal', 'seal-north']);
    for (const id of ['west', 'east', 'south'] as const) completeSeal(p, id, 'перемога');
    tick(p);
    completeHeart(p, 'перемога');
    storyTick(p, p.story);
    expect(p.story.queue.map((e) => e.card)).toEqual([
      'second-goal',
      'seal-north',
      'heart-open',
      'victory-2',
      'seal-west',
      'seal-east',
      'seal-south',
    ]);
  });
});

describe('п27.4: бот партії', () => {
  it('кроки печаті й «Серця» — no-op до другої мети', () => {
    const p = won();
    expect(partyBotSealStep(p, CAMPAIGN_POLICY).fought).toBe(false);
    expect(partyBotHeartStep(p, CAMPAIGN_POLICY).fought).toBe(false);
  });

  it('simulateParty з second: після Брами — друга мета до кінця, детерміновано', () => {
    const run = () => simulateParty(1, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true });
    const a = run();
    expect(a.firstVictoryDay).toBeGreaterThan(0);
    expect(a.endDay).toBeGreaterThanOrEqual(a.firstVictoryDay as number);
    expect(['перемога', 'поразка']).toContain(a.outcome);
    expect(run()).toEqual(a);
    const plain = simulateParty(1, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true });
    expect(plain.firstVictoryDay).toBeUndefined();
    expect(plain.outcome).toBe('перемога');
    expect(plain.endDay).toBe(a.firstVictoryDay);
  }, 60_000);
});
