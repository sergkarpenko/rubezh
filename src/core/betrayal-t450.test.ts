// src/core/betrayal-t450.test.ts — Т.450 (п46.2, ADR-0286): живі мутанти betrayal.ts (прогін п46.1 — 72,3 %).
// Перевірка сейва «Зради» (validBetrayal, validRite) — по одній зіпсованій ознаці на справжньому стані; межі доступності
// дій; копія сейва; сід зрадника й «Обряду» — еталон (ADR-0003).
import { describe, expect, it } from 'vitest';
import { THREAT_PER_DAY, campaignTick } from './campaign';
import { completeGate } from './assault';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { SORTIES, completeFinale, completeSortie, enterThirdGoal } from './third-goal';
import {
  BETRAYAL_CLUES,
  BETRAYAL_FINALE_TURNS,
  BETRAYAL_FINALE_TURNS_EASY,
  accuse,
  betrayalFinaleOpen,
  betrayalFinaleTurns,
  betrayalSeed,
  betrayalTick,
  canEnterBetrayal,
  completeBetrayalFinale,
  completeRite,
  copyBetrayal,
  enterBetrayal,
  rollRite,
  validBetrayal,
  validRite,
} from './betrayal';
import { geoDay, type GeoEvent } from './geo';
import { INCIDENT_WINDOW_MINUTES } from './incidents';
import { REGION_IDS, REGION_OF, type RegionId } from './regions';
import { createParty, type Party } from './save';

const DAY = 1440;
const tick = (p: Party): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);

function thirdVictory(seed = 42): Party {
  const p = createParty(seed);
  p.research.completed.push('gate-key');
  p.geo.minute = 600;
  p.campaign.threat = 30;
  completeGate(p, 'перемога');
  enterSecondGoal(p);
  for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
  tick(p);
  p.geo.minute = 6000;
  completeHeart(p, 'перемога');
  enterThirdGoal(p);
  for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
  p.geo.minute = 9000;
  completeFinale(p, 'перемога', 5);
  return p;
}

function inBetrayal(seed = 42): Party {
  const p = thirdVictory(seed);
  enterBetrayal(p);
  p.campaign.threat = 10;
  return p;
}

function nextDay(p: Party): void {
  p.geo.minute = geoDay(p.geo) * DAY;
  tick(p);
}

// Стан з «Обрядом» (триває) і стан викриття (фінал відкритий) — справжні, з ядра.
function withRite(): Party {
  const p = inBetrayal();
  nextDay(p);
  expect(p.campaign.betrayal?.rite).toBeDefined();
  return p;
}
function exposed(): Party {
  const p = withRite();
  completeRite(p, 'перемога');
  accuse(p, p.campaign.betrayal!.traitor);
  expect(betrayalFinaleOpen(p)).toBe(true);
  return p;
}
function won(): Party {
  const p = exposed();
  completeBetrayalFinale(p, 'перемога');
  return p;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
type Raw = Record<string, unknown>;
const ctx = (p: Party): Raw => clone({ status: p.campaign.status, third: p.campaign.third, defeatDay: p.campaign.defeatDay });

// validBetrayal з однією правкою стану (b) і/або обставин партії (c).
function check(p: Party, fb: (b: Raw) => void = () => {}, fc: (c: Raw) => void = () => {}): boolean {
  const b = clone(p.campaign.betrayal) as unknown as Raw;
  const c = ctx(p);
  fb(b);
  fc(c);
  return validBetrayal(b, c as Parameters<typeof validBetrayal>[1]);
}

describe('Т.450: сід зрадника й «Обряду», доступність', () => {
  it('betrayalSeed — еталон; traitor і rite різні', () => {
    expect([betrayalSeed(42, 7, 'traitor'), betrayalSeed(42, 7, 'rite'), betrayalSeed(9, 1, 'traitor')]).toEqual(SEEDS);
  });

  it('rollRite — район і клітинка того району; еталон для сіду 42', () => {
    const p = inBetrayal();
    const r = rollRite(42, 8, p.campaign.regions)!;
    expect(REGION_OF[r.pos.y][r.pos.x]).toBe(r.region);
    const all = new Set<string>();
    for (let d = 1; d <= 60; d++) {
      const x = rollRite(42, d, p.campaign.regions)!;
      expect(REGION_OF[x.pos.y][x.pos.x]).toBe(x.region);
      all.add(x.region);
    }
    expect(all.size).toBe(REGION_IDS.length); // за 60 діб трапляються всі райони
    const rolls = [1, 2, 3, 4, 5].map((d) => rollRite(42, d, p.campaign.regions));
    expect(rolls).toEqual(ROLLS);
    // райони, що вийшли, не беруть
    for (const id of REGION_IDS.slice(1)) p.campaign.regions[id].out = true;
    for (let d = 1; d <= 10; d++) expect(rollRite(42, d, p.campaign.regions)!.region).toBe(REGION_IDS[0]);
  });

  it('canEnterBetrayal: без третьої мети, без перемоги в ній, після «Тримати місто» — ні', () => {
    const p = thirdVictory();
    expect(canEnterBetrayal(p.campaign)).toBe(true);
    expect(canEnterBetrayal({ ...p.campaign, third: undefined })).toBe(false);
    expect(canEnterBetrayal({ ...p.campaign, third: { sorties: SORTIES } })).toBe(false);
    expect(canEnterBetrayal({ ...p.campaign, third: { ...p.campaign.third!, holdDay: 9 } })).toBe(false);
    expect(canEnterBetrayal({ ...p.campaign, status: 'триває' })).toBe(false);
    enterBetrayal(p);
    expect(() => enterBetrayal(p)).toThrow(/«Зрада в місті» — лише раз після третьої перемоги/);
  });

  it('вхід дораховує хвіст до третьої перемоги, події після неї — ні', () => {
    const p = thirdVictory();
    const t = p.campaign.threat;
    const log = p.geo.log;
    const v = log.findIndex((e) => e.type === 'campaign_victory3');
    log.splice(v, 0, { type: 'day', day: 6, minute: 8999 } as GeoEvent);
    p.campaign.threatCursor = v;
    log.push({ type: 'day', day: 7, minute: 9100 } as GeoEvent);
    enterBetrayal(p);
    expect(p.campaign.threat).toBe(t + THREAT_PER_DAY);
  });

  it('betrayalFinaleTurns: «легкий» — 10, інші — 5', () => {
    expect(betrayalFinaleTurns('легкий')).toBe(BETRAYAL_FINALE_TURNS_EASY);
    expect(betrayalFinaleTurns('норма')).toBe(BETRAYAL_FINALE_TURNS);
    expect(betrayalFinaleTurns('складний')).toBe(BETRAYAL_FINALE_TURNS);
    expect(BETRAYAL_FINALE_TURNS_EASY).not.toBe(BETRAYAL_FINALE_TURNS);
  });
});

describe('Т.450: зрадник і слід — еталон і вибір знятого', () => {
  it('зрадник партій сідів 42, 9 і 7 — еталон', () => {
    const traitors = [42, 9, 7].map((seed) => inBetrayal(seed).campaign.betrayal!.traitor);
    expect(traitors).toEqual(TRAITORS);
  });

  it('виграний «Обряд» у районі невинного підозрюваного знімає саме його, а не першого невинного', () => {
    const p = withRite();
    const b = p.campaign.betrayal!;
    const innocents = REGION_IDS.filter((id) => id !== b.traitor);
    const last = innocents[innocents.length - 1];
    b.rite!.region = last;
    completeRite(p, 'перемога');
    expect(b.suspects).toEqual(REGION_IDS.filter((id) => id !== last));
    expect(p.geo.log.at(-1)).toMatchObject({ type: 'betrayal_clue', region: last });
  });
});

describe('Т.450: тік, «Обряд» і фінал — межі', () => {
  it('вікно «Обряду»: до expiresAt живий, рівно на ньому — пропущений; подія з копією клітинки', () => {
    const p = withRite();
    const b = p.campaign.betrayal!;
    const rite = b.rite!;
    expect(rite.expiresAt).toBe(rite.spawnedAt + INCIDENT_WINDOW_MINUTES);
    const ev = [...p.geo.log].reverse().find((e) => e.type === 'rite_spawned') as { region: RegionId; pos: { x: number; y: number } };
    expect(ev.region).toBe(rite.region);
    expect(ev.pos).toEqual(rite.pos);
    expect(ev.pos).not.toBe(rite.pos);
    const log: GeoEvent[] = [];
    betrayalTick(b, log, p.campaign.regions, p.seed, rite.expiresAt - 1, b.riteDay);
    expect(b.rite).toBe(rite);
    expect(log).toEqual([]);
    betrayalTick(b, log, p.campaign.regions, p.seed, rite.expiresAt, b.riteDay);
    expect(b.rite).toBeUndefined();
    expect(log).toEqual([{ type: 'rite_missed', region: rite.region, minute: rite.expiresAt }]);
  });

  it('на тій самій добі новий «Обряд» не з’являється; після викриття ритуалів немає', () => {
    const p = withRite();
    const b = p.campaign.betrayal!;
    delete b.rite;
    const log: GeoEvent[] = [];
    betrayalTick(b, log, p.campaign.regions, p.seed, p.geo.minute, b.riteDay);
    expect(log).toEqual([]);
    const q = exposed();
    const e = q.campaign.betrayal!;
    const before = e.ritualDay;
    betrayalTick(e, log, q.campaign.regions, q.seed, q.geo.minute + 10 * DAY, e.day + 10);
    expect(log).toEqual([]);
    expect(e.ritualDay).toBe(before);
    expect(e.rite).toBeUndefined();
  });

  it('після перемоги (є рахунок) тік лише знімає минуле вікно', () => {
    const p = won();
    const b = p.campaign.betrayal!;
    b.suspects = [...REGION_IDS]; // навіть якщо не викрито — рахунок зупиняє ритуали
    const log: GeoEvent[] = [];
    betrayalTick(b, log, p.campaign.regions, p.seed, p.geo.minute + 10 * DAY, b.day + 10);
    expect(log).toEqual([]);
  });

  it('дії поза «Зрадою» — помилка «зараз не триває»: інший статус, немає стану, є рахунок', () => {
    const p = withRite();
    p.campaign.status = 'поразка';
    expect(() => completeRite(p, 'перемога')).toThrow(/«Зрада в місті» зараз не триває/);
    const q = thirdVictory();
    q.campaign.status = 'триває';
    expect(() => completeRite(q, 'перемога')).toThrow(/зараз не триває/);
    const r = won();
    r.campaign.status = 'триває';
    expect(() => accuse(r, null)).toThrow(/зараз не триває/);
    const s = inBetrayal();
    expect(() => completeRite(s, 'перемога')).toThrow(/«Обряду» зараз немає/);
    expect(() => accuse(s, null)).toThrow(/Звинувачення — лише після сліду/);
  });

  it('програний «Обряд» — лише подія rite_lost (без сліду, без зміни підозрюваних)', () => {
    const p = withRite();
    const b = p.campaign.betrayal!;
    const region = b.rite!.region;
    completeRite(p, 'евакуйовано');
    expect(p.geo.log.at(-1)).toEqual({ type: 'rite_lost', region, minute: p.geo.minute });
    expect(b.clues).toBe(0);
    expect(b.suspects).toEqual([...REGION_IDS]);
    expect(b.accuse).toBeUndefined();
  });

  it('виграний «Обряд» — події rite_won і betrayal_clue; після викриття — без сліду', () => {
    const p = withRite();
    const b = p.campaign.betrayal!;
    const region = b.rite!.region;
    completeRite(p, 'перемога');
    const tail = p.geo.log.slice(-2);
    expect(tail[0]).toEqual({ type: 'rite_won', region, minute: p.geo.minute });
    expect(tail[1]).toMatchObject({ type: 'betrayal_clue', minute: p.geo.minute });
    expect(b.clues).toBe(1);
    expect(b.accuse).toBe(true);
    // «Обряд» уже викритого — rite_won, але сліду немає
    const q = exposed();
    const e = q.campaign.betrayal!;
    e.rite = { region: e.traitor, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: INCIDENT_WINDOW_MINUTES };
    const clues = e.clues;
    const len = q.geo.log.length;
    completeRite(q, 'перемога');
    expect(q.geo.log.length).toBe(len + 1);
    expect(e.clues).toBe(clues);
  });

  it('слід BETRAYAL_CLUES-й — викрито, навіть коли підозрюваних більше одного', () => {
    const p = withRite();
    const b = p.campaign.betrayal!;
    b.clues = BETRAYAL_CLUES - 1;
    completeRite(p, 'перемога');
    expect(b.suspects).toEqual([b.traitor]);
    expect(b.finaleReadyAt).toBe(p.geo.minute);
    expect(b.accuse).toBeUndefined();
    // один слід менше — ще картка звинувачення
    const q = withRite();
    const c = q.campaign.betrayal!;
    c.clues = BETRAYAL_CLUES - 2;
    completeRite(q, 'перемога');
    expect(c.suspects.length).toBeGreaterThan(1);
    expect(c.accuse).toBe(true);
    expect(c.finaleReadyAt).toBeUndefined();
  });

  it('звинувачення: не підозрюваний — помилка з назвою району', () => {
    const p = withRite();
    completeRite(p, 'перемога');
    const b = p.campaign.betrayal!;
    const gone = REGION_IDS.find((id) => !b.suspects.includes(id))!;
    expect(() => accuse(p, gone)).toThrow('Не підозрюваний: ' + gone);
  });

  it('betrayalFinaleOpen: кожна умова окремо', () => {
    const p = exposed();
    const b = p.campaign.betrayal!;
    expect(betrayalFinaleOpen(p)).toBe(true);
    p.campaign.status = 'поразка';
    expect(betrayalFinaleOpen(p)).toBe(false);
    p.campaign.status = 'триває';
    const at = b.finaleReadyAt!;
    b.finaleReadyAt = p.geo.minute + 1;
    expect(betrayalFinaleOpen(p)).toBe(false);
    b.finaleReadyAt = p.geo.minute;
    expect(betrayalFinaleOpen(p)).toBe(true);
    delete b.finaleReadyAt;
    expect(betrayalFinaleOpen(p)).toBe(false);
    b.finaleReadyAt = at;
    b.score = won().campaign.betrayal!.score;
    expect(betrayalFinaleOpen(p)).toBe(false);
    delete b.score;
    expect(betrayalFinaleOpen({ ...p, campaign: { ...p.campaign, betrayal: undefined } })).toBe(false);
    expect(() => completeBetrayalFinale({ ...p, campaign: { ...p.campaign, status: 'поразка' } } as Party, 'перемога')).toThrow(
      /Фінал «Зірвати ритуал» зараз недоступний/
    );
  });
});

describe('Т.450: копія сейва «Зради»', () => {
  it('copyBetrayal — нові масиви й об’єкти, лише поля, що є', () => {
    const p = withRite();
    const b = p.campaign.betrayal!;
    const c = copyBetrayal(b);
    expect(c).toEqual(b);
    expect(c.suspects).not.toBe(b.suspects);
    expect(c.rite).not.toBe(b.rite);
    expect(c.rite!.pos).not.toBe(b.rite!.pos);
    expect('accuse' in c).toBe(false);
    expect('finaleReadyAt' in c).toBe(false);
    expect('victoryDay' in c).toBe(false);
    expect('score' in c).toBe(false);
    const w = won().campaign.betrayal!;
    const cw = copyBetrayal(w);
    expect(cw).toEqual(w);
    expect(cw.score).not.toBe(w.score);
    expect('rite' in cw).toBe(false);
    const q = withRite();
    completeRite(q, 'перемога');
    const ca = copyBetrayal(q.campaign.betrayal!);
    expect(ca.accuse).toBe(true);
    expect('rite' in ca).toBe(false);
  });
});

describe('Т.450: validRite', () => {
  const good = (): Raw => clone(withRite().campaign.betrayal!.rite) as unknown as Raw;
  const bad = (f: (r: Raw) => void): boolean => {
    const r = good();
    f(r);
    return validRite(r);
  };
  it('справжній — так; кожна зіпсована ознака — ні', () => {
    expect(validRite(good())).toBe(true);
    for (const v of [null, undefined, 5, 'rite', true]) expect(validRite(v)).toBe(false);
    expect(bad((r) => (r.region = 'moon'))).toBe(false);
    expect(bad((r) => (r.pos = null))).toBe(false);
    expect(bad((r) => (r.pos = 'x'))).toBe(false);
    expect(bad((r) => ((r.pos as Raw).x = 1.5))).toBe(false);
    expect(bad((r) => ((r.pos as Raw).y = -1))).toBe(false);
    expect(bad((r) => ((r.pos as Raw).y = 999))).toBe(false); // поза геосценою
    expect(bad((r) => (r.region = REGION_IDS.find((id) => id !== r.region)))).toBe(false); // клітинка іншого району
    expect(bad((r) => (r.spawnedAt = -1))).toBe(false);
    expect(bad((r) => (r.spawnedAt = 0.5))).toBe(false);
    expect(bad((r) => (r.expiresAt = (r.expiresAt as number) - 1))).toBe(false);
  });
});

describe('Т.450: validBetrayal — по одній ознаці', () => {
  it('справжні стани — так: з «Обрядом», картка звинувачення, викрито, перемога', () => {
    expect(check(inBetrayal())).toBe(true);
    expect(check(withRite())).toBe(true);
    const a = withRite();
    completeRite(a, 'перемога');
    expect(check(a)).toBe(true);
    expect(check(exposed())).toBe(true);
    expect(check(won())).toBe(true);
  });

  it('форма стану й третя мета', () => {
    const p = withRite();
    for (const v of [null, 5, 'b', [], undefined]) expect(validBetrayal(v, ctx(p) as never)).toBe(false);
    expect(check(p, undefined, (c) => delete c.third)).toBe(false);
    expect(check(p, undefined, (c) => (c.third = null))).toBe(false);
    expect(check(p, undefined, (c) => (c.third = 5))).toBe(false);
    expect(check(p, undefined, (c) => ((c.third as Raw).victoryDay = 0))).toBe(false);
    expect(check(p, undefined, (c) => delete (c.third as Raw).victoryDay)).toBe(false);
  });

  it('зрадник і підозрювані', () => {
    const p = withRite();
    const t = p.campaign.betrayal!.traitor;
    const other = REGION_IDS.find((id) => id !== t)!;
    expect(check(p, (b) => (b.suspects = 'all'))).toBe(false);
    expect(check(p, (b) => (b.suspects = []))).toBe(false);
    expect(check(p, (b) => (b.traitor = 'moon'))).toBe(false);
    expect(check(p, (b) => (b.suspects = REGION_IDS.filter((id) => id !== t)))).toBe(false);
    expect(check(p, (b) => (b.suspects = [...REGION_IDS].reverse()))).toBe(false); // не в порядку REGION_IDS
    expect(check(p, (b) => (b.suspects = [...REGION_IDS, other]))).toBe(false); // повтор
    expect(check(p, (b) => (b.suspects = [...REGION_IDS, 'moon']))).toBe(false);
    expect(check(p, (b) => (b.suspects = [t, t]))).toBe(false); // повтор при двох
    const swapped = [...REGION_IDS];
    [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
    expect(check(p, (b) => (b.suspects = swapped))).toBe(false); // переставлено лише двоє
  });

  it('сліди й доби', () => {
    const p = withRite();
    const b0 = p.campaign.betrayal!;
    expect(check(p, (b) => (b.clues = -1))).toBe(false);
    expect(check(p, (b) => (b.clues = 0.5))).toBe(false);
    expect(check(p, (b) => (b.clues = BETRAYAL_CLUES + 1))).toBe(false);
    expect(check(p, (b) => (b.day = (p.campaign.third!.victoryDay as number) - 1))).toBe(false);
    expect(check(p, (b) => (b.day = 'x'))).toBe(false);
    expect(check(p, (b) => (b.ritualDay = b0.day - 2))).toBe(false);
    expect(check(p, (b) => (b.ritualDay = b0.day + 1))).toBe(false);
    expect(check(p, (b) => (b.ritualDay = b0.day + 2))).toBe(true);
    expect(check(p, (b) => (b.riteDay = b0.day - 1))).toBe(false);
    expect(check(p, (b) => ((b.rite as Raw).expiresAt = 0))).toBe(false);
  });

  it('три сліди й викрито — так (межа BETRAYAL_CLUES)', () => {
    const p = withRite();
    p.campaign.betrayal!.clues = BETRAYAL_CLUES - 1;
    completeRite(p, 'перемога');
    expect(p.campaign.betrayal!.clues).toBe(BETRAYAL_CLUES);
    expect(check(p)).toBe(true);
  });

  it('викриття, звинувачення, перемога, фінал', () => {
    const p = withRite();
    const t = p.campaign.betrayal!.traitor;
    // викрито з «Обрядом» — ні; три сліди при двох підозрюваних — ні (відкидає сума слідів і підозрюваних > 4); слід без знятого — ні
    expect(check(p, (b) => ((b.suspects = [t]), (b.finaleReadyAt = 1)))).toBe(false);
    expect(
      check(p, (b) => ((b.clues = 1), (b.suspects = REGION_IDS.filter((id) => id === t || id !== REGION_IDS.find((x) => x !== t)))))
    ).toBe(true);
    expect(check(p, (b) => (b.clues = 1))).toBe(false);
    expect(
      check(
        p,
        (b) => ((b.clues = BETRAYAL_CLUES), (b.suspects = REGION_IDS.filter((id) => id === t || id === REGION_IDS.find((x) => x !== t))))
      )
    ).toBe(false);
    expect(check(p, (b) => (b.accuse = 'так'))).toBe(false);
    const e = exposed();
    expect(check(e, (b) => (b.accuse = true))).toBe(false);
    expect(check(e, (b) => delete b.finaleReadyAt)).toBe(false); // викрито без фіналу і без перемоги
    expect(check(e, (b) => (b.finaleReadyAt = 1.5))).toBe(false);
    expect(check(e, (b) => (b.finaleReadyAt = 0))).toBe(true);
    expect(check(p, (b) => (b.finaleReadyAt = 0))).toBe(false); // фінал без викриття
    const w = won();
    const bw = w.campaign.betrayal!;
    expect(check(w, (b) => (b.finaleReadyAt = 0))).toBe(false); // фінал після перемоги
    expect(check(w, (b) => delete b.score)).toBe(false);
    expect(check(w, (b) => delete b.victoryDay)).toBe(false);
    expect(check(w, (b) => (b.victoryDay = bw.day - 1))).toBe(false);
    expect(check(w, (b) => (b.score = { total: 1 }))).toBe(false);
    expect(check(w, (b) => (b.suspects = [...REGION_IDS]))).toBe(false); // перемога без викриття
    expect(check(w, (b) => (b.rite = clone(p.campaign.betrayal!.rite)))).toBe(false);
  });

  it('статус партії, поразка, «Тримати місто», облога', () => {
    const p = withRite();
    const day = p.campaign.betrayal!.day;
    expect(check(p, undefined, (c) => (c.status = 'перемога'))).toBe(false);
    expect(check(p, undefined, (c) => (c.defeatDay = day - 1))).toBe(false);
    expect(check(p, undefined, (c) => (c.defeatDay = day))).toBe(true);
    expect(check(p, undefined, (c) => (c.defeatDay = String(day - 1)))).toBe(true); // не число — звіряє інше
    expect(check(p, undefined, (c) => (c.siege = {}))).toBe(true);
    expect(check(p, undefined, (c) => ((c.siege = {}), (c.status = 'перемога')))).toBe(true);
    const w = won();
    const vd = w.campaign.betrayal!.victoryDay!;
    expect(check(w, undefined, (c) => (c.status = 'триває'))).toBe(false);
    expect(check(w, undefined, (c) => (((c.third as Raw).holdDay = vd), (c.status = 'триває')))).toBe(true);
    expect(check(w, undefined, (c) => ((c.third as Raw).holdDay = vd - 1))).toBe(false);
    expect(check(p, undefined, (c) => ((c.third as Raw).holdDay = day + 5))).toBe(false); // «Тримати місто» без перемоги
  });
});

// Еталони — main до Т.450 (b087d11).
const TRAITORS: RegionId[] = ['west', 'south', 'east'];
const SEEDS: number[] = [2529720452, 3399673139, 306842591];
const ROLLS: unknown[] = [
  { region: 'south', pos: { x: 5, y: 7 } },
  { region: 'north', pos: { x: 6, y: 4 } },
  { region: 'east', pos: { x: 15, y: 5 } },
  { region: 'south', pos: { x: 11, y: 6 } },
  { region: 'south', pos: { x: 9, y: 6 } },
];
