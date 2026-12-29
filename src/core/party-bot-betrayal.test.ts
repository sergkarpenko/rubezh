// п36.9 (Т.375; ADR-0270 «Бот», ADR-0272): бот партії в «Зраді» — «Обряд», картка сліду («Чекати слідів»), фінал
// «Зірвати ритуал» (partyBotRiteStep / partyBotRitualStep, опція `betrayal`). Поза мутаційним прогоном (ADR-0271).
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameState } from './combat';
import { CAMPAIGN_POLICY, partyBotRiteStep, partyBotRitualStep, simulateParty } from './party-bot';
import {
  BETRAYAL_FINALE_TURNS,
  BETRAYAL_FINALE_TURNS_EASY,
  betrayalFinaleTurns,
  canEnterBetrayal,
  enterBetrayal,
  rollRite,
  type BetrayalState,
} from './betrayal';
import { INCIDENT_WINDOW_MINUTES } from './incidents';
import { botStoryStep, storyTick } from './story';
import { createParty, deserializeParty, serializeParty, type Party } from './save';
import { objectiveOf } from './objective';

// стан бою кожного autoBattle — щоб звірити ліміт ходів фіналу (sabotage.ritual) і дозор
const battles = vi.hoisted(() => [] as { state: unknown; hold: unknown }[]);
vi.mock('./ai-bot', async (orig) => {
  const m = await orig<typeof import('./ai-bot')>();
  return {
    ...m,
    autoBattle: (...args: Parameters<typeof m.autoBattle>) => {
      battles.push({ state: args[0], hold: args[3] });
      return m.autoBattle(...args);
    },
  };
});
beforeEach(() => {
  battles.length = 0;
});

// Партія після третьої перемоги (сід 15, «легкий»; до п59.2 — сід 2; на п37.2 — сід 9: після розвідки бота партії в ростері сіду 2 було троє —
// на «Обряд» загону бракувало; п37.3 (модулі, «Гейзер», шашка бота) — на сіді 9 поразка, сід 2 знову годиться; п59.2 (пілоти й бронеплити бота, ADR-0314) — у сіду 2 лишилось троє бійців, у сіду 4 — четверо від «Боєць»,
// сід 3: семеро, п'ятеро від «Боєць»); копія — через сейв.
// п70.3 (Т.668, Ткач і «Ретранслятор», ADR-0333): у сіду 7 шестеро, на фінали загону бракує; скан 1–16 «легкого» — фінали
// починаються в сідів 4 (одинадцятеро), 13, 14, 15 — сід 4
// #1384 («Грім» штурмовикові в бота, ADR-0374 п. 6): у сіду 4 шестеро, на фінали загону бракує; скан 1–44 «легкого» — фінали починаються в 33 сідів із 44;
// сід 15 — дванадцятеро
let won = '';
beforeAll(() => {
  const p = createParty(15, 'легкий');
  const r = simulateParty(15, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true, start: p });
  expect(r.outcome).toBe('перемога');
  won = serializeParty(p);
}, 120_000);

function healed(p: Party): Party {
  for (const u of p.roster.soldiers) u.hp = u.maxHp;
  p.roster.hospital = {};
  return p;
}
function inBetrayal(): Party {
  const p = healed(deserializeParty(won));
  expect(canEnterBetrayal(p.campaign)).toBe(true);
  enterBetrayal(p);
  return p;
}
const betrayal = (p: Party): BetrayalState => p.campaign.betrayal as BetrayalState;

describe('п36.9: бот партії в «Зраді в місті»', () => {
  it('ходи фіналу за пресетом (ADR-0272; п37.5, Т.382): «легкий» — 10, «норма» і «складний» — 4 (Т.493)', () => {
    expect([BETRAYAL_FINALE_TURNS, BETRAYAL_FINALE_TURNS_EASY]).toEqual([4, 10]);
    expect(betrayalFinaleTurns('легкий')).toBe(10);
    expect(betrayalFinaleTurns('норма')).toBe(4);
    expect(betrayalFinaleTurns('складний')).toBe(4);
  });

  it('кроки «Обряду» й фіналу — no-op поза «Зрадою», без «Обряду» й до викриття', () => {
    const fresh = createParty(1, 'норма');
    expect(partyBotRiteStep(fresh, CAMPAIGN_POLICY).fought).toBe(false);
    expect(partyBotRitualStep(fresh, CAMPAIGN_POLICY).fought).toBe(false);
    const p = inBetrayal();
    expect(betrayal(p).rite).toBeUndefined();
    expect(partyBotRiteStep(p, CAMPAIGN_POLICY).fought).toBe(false);
    expect(partyBotRitualStep(p, CAMPAIGN_POLICY).fought).toBe(false);
    expect(partyBotRiteStep(p, { ...CAMPAIGN_POLICY, missions: false }).fought).toBe(false);
    expect(battles).toEqual([]);
  }, 30_000);

  it('«Обряд»: бій культу в районі обряду з дозором політики; наслідки — completeRite (слід чи +5)', () => {
    const p = inBetrayal();
    const b = betrayal(p);
    const roll = rollRite(p.seed, b.day + 1, p.campaign.regions)!;
    b.rite = { ...roll, spawnedAt: p.geo.minute, expiresAt: p.geo.minute + INCIDENT_WINDOW_MINUTES };
    const r = partyBotRiteStep(p, CAMPAIGN_POLICY);
    expect(r.fought).toBe(true);
    expect(battles).toHaveLength(1);
    expect(battles[0].hold).toBe('cover'); // CAMPAIGN_POLICY: hold 'all' + holdCover — як місія зонда
    expect(b.rite).toBeUndefined();
    const last = p.geo.log.filter((e) => e.type === 'rite_won' || e.type === 'rite_lost');
    expect(last).toHaveLength(1);
    expect(last[0].type).toBe(r.outcome === 'перемога' ? 'rite_won' : 'rite_lost');
    if (r.outcome === 'перемога') expect(b.clues).toBe(1);
  }, 30_000);

  it('картка сліду: бот обирає «Чекати слідів», доки підозрюваних більше одного (ADR-0270 п. 10)', () => {
    const p = inBetrayal();
    const b = betrayal(p);
    b.rite = { ...rollRite(p.seed, b.day + 1, p.campaign.regions)!, spawnedAt: p.geo.minute, expiresAt: p.geo.minute + 720 };
    p.geo.log.push({ type: 'rite_won', region: b.rite.region, minute: p.geo.minute });
    // слід вручну (як completeRite): знято першого невинного, картка звинувачення чекає
    const cleared = b.suspects.find((id) => id !== b.traitor)!;
    b.suspects = b.suspects.filter((id) => id !== cleared);
    b.clues = 1;
    b.accuse = true;
    delete b.rite;
    p.geo.log.push({ type: 'betrayal_clue', region: cleared, minute: p.geo.minute });
    storyTick(p, p.story);
    expect(p.story.queue.some((x) => x.card === 'betrayal-clue')).toBe(true);
    botStoryStep(p, p.story, 'rule');
    expect(b.accuse).toBeUndefined();
    expect(b.suspects).toHaveLength(3);
    expect(p.geo.log.some((e) => e.type === 'betrayal_accused')).toBe(false);
  }, 30_000);

  it('фінал «Зірвати ритуал»: у районі зрадника, без дозору; ліміт ходів — за пресетом партії', () => {
    for (const preset of ['норма', 'складний'] as const) {
      battles.length = 0;
      const p = inBetrayal();
      p.campaign.preset = preset;
      const b = betrayal(p);
      b.suspects = [b.traitor];
      b.finaleReadyAt = p.geo.minute;
      const r = partyBotRitualStep(p, CAMPAIGN_POLICY);
      expect(r.fought, preset).toBe(true);
      expect(battles).toHaveLength(1);
      expect(battles[0].hold).toBe(false);
      const st = battles[0].state as GameState;
      expect(objectiveOf(st, 'sabotage')?.ritual, preset).toBe(betrayalFinaleTurns(preset));
      expect(objectiveOf(st, 'sabotage')?.charges).toHaveLength(3);
      if (r.outcome === 'перемога') expect(p.campaign.status).toBe('перемога');
      else expect(b.finaleReadyAt).toBeGreaterThan(p.geo.minute);
    }
  }, 60_000);

  it('simulateParty з betrayal: після Аватара — «Обряди», сліди й фінал до «Зраду викрито», детерміновано', () => {
    // сід 3 (п51.3, Т.488: «Кур'єр Розриву» в кампанії — на сіді 2 «Зраду» викрито на добу третьої перемоги; скан сідів 1–14)
    const log: string[] = [];
    const opts = { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true, betrayal: true };
    const run = () => simulateParty(3, 'легкий', { ...opts, onTick: (p) => log.push(...p.geo.log.slice(log.length).map((e) => e.type)) });
    const a = run();
    expect(log).toContain('betrayal_clue');
    expect(log).not.toContain('betrayal_accused'); // бот не звинувачує (ADR-0270 п. 10)
    expect(a.outcome).toBe('перемога');
    expect(a.thirdVictoryDay).toBeGreaterThan(a.secondVictoryDay as number);
    expect(a.ritesFought).toBeGreaterThanOrEqual(1);
    expect(a.ritesWon).toBeLessThanOrEqual(a.ritesFought);
    expect(a.ritualAttempts).toBeGreaterThanOrEqual(1);
    expect(a.endDay).toBeGreaterThanOrEqual(a.thirdVictoryDay as number);
    expect(JSON.stringify(run())).toBe(JSON.stringify(a));
    // без опції betrayal — кінець партії на третій перемозі, як до п36.9
    const c = simulateParty(3, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true });
    expect(c.thirdVictoryDay).toBeUndefined();
    expect([c.ritesFought, c.ritualAttempts]).toEqual([0, 0]);
  }, 120_000);
});
