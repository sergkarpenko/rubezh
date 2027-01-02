// п30.10 (ADR-0255; ADR-0246 п. 15, EARS 12): бот партії в третій меті — вилазки «по той бік» і фінал «джерело Голосу»
// (кроки partyBotSortieStep / partyBotFinaleStep, опція simulateParty `third`).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CAMPAIGN_POLICY, partyBotFinaleStep, partyBotSortieStep, simulateParty, type PartyBotPolicy } from './party-bot';
import { scenarioParty } from './scenarios';
import { SORTIES, SORTIE_RETRY_MINUTES, sortieOpen } from './third-goal';
import { createParty, type Party } from './save';

// Т.310 (296 (г)): режим дозору бою бота — четвертий аргумент autoBattle; обгортка кличе справжній бій і пише лише
// режим дозору (не GameState — аудит PR #632, 7); журнал режимів — у vi.hoisted, бо vi.mock піднімається вгору файла.
const holds = vi.hoisted(() => [] as unknown[]);
vi.mock('./ai-bot', async (orig) => {
  const m = await orig<typeof import('./ai-bot')>();
  return {
    ...m,
    autoBattle: (...args: Parameters<typeof m.autoBattle>) => {
      holds.push(args[3]);
      return m.autoBattle(...args);
    },
  };
});
const lastHold = (): unknown => holds.at(-1);
beforeEach(() => {
  holds.length = 0;
});

// Загін після бою віхи — у лікарні; бій фіналу бот бере лише з повним загоном (умови Брами).
function healed(p: Party): Party {
  for (const u of p.roster.soldiers) u.hp = u.maxHp;
  p.roster.hospital = {};
  return p;
}

describe('п30.10: бот партії в третій меті', () => {
  it('кроки вилазки й фіналу — no-op поза третьою метою', () => {
    const p = createParty(1, 'норма');
    expect(partyBotSortieStep(p, CAMPAIGN_POLICY).fought).toBe(false);
    expect(partyBotFinaleStep(p, CAMPAIGN_POLICY).fought).toBe(false);
    const s = healed(scenarioParty('source')); // усі вилазки виграно — вилазки більше немає
    expect(partyBotSortieStep(s, CAMPAIGN_POLICY).fought).toBe(false);
  }, 30_000);

  it('фінал зі сценарію «Перед джерелом»: бій з «Позицією», перемога — третя перемога партії', () => {
    const p = healed(scenarioParty('source'));
    const b = partyBotFinaleStep(p, CAMPAIGN_POLICY);
    expect(b).toMatchObject({ fought: true, outcome: 'перемога', over: 0 });
    expect(p.campaign.status).toBe('перемога');
    expect(p.campaign.third?.score).toBeDefined();
    expect(p.geo.log.at(-1)?.type).toBe('campaign_victory3');
  }, 30_000);

  it('simulateParty з third: після «Серця» — вилазки і фінал до третьої перемоги, детерміновано', () => {
    let last: Readonly<Party> | null = null;
    // п32.4 (Т.338): шлях бота з туманом — сід 1 на «легкому» тепер програє кампанію; сід 2 — перемога
    // п37.4 (промінь, підривник, дозор в інцидентах, ADR-0273): сід 2 бере «Серце» в добу Брами (42-га) — сід 1 (44-та, 55-та)
    // п75.6 (вироби зі здобичі, ADR-0352): сід 1 бере «Серце» в добу Брами (41-ша); скан 1–12 — сід 5 (41-ша, 44-та)
    // п82.5 («Жайвір» у бота, ADR-0366): сід 5 бере «Серце» в добу Брами (37-ма); скан 1–24 — сід 6 (40-ва, 41-ша, кінець — 43-тя)
    // п83.5 (бот і помічені пастки, ADR-0368): сід 6 бере «Серце» в добу Брами (40-ва); скан 1–16 — сід 12 (47-ма, 49-та, кінець — 54-та)
    // п84.4 (місія «Заслін» у грі, ADR-0372): сід 12 бере «Серце» в добу Брами (42-га); скан 1–30 — сід 5 (41-ша, 44-та, кінець — 49-та)
    // #1384 («Грім» штурмовикові в бота, ADR-0374 п. 6): сід 5 бере «Серце» в добу Брами (41-ша); скан 1–44 — сід 1 (41-ша, 43-тя, кінець — 47-ма)
    const run = () =>
      simulateParty(1, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true, third: true, onTick: (p) => (last = p) });
    const a = run();
    expect(a.outcome).toBe('перемога');
    expect(a.secondVictoryDay).toBeGreaterThan(a.firstVictoryDay as number);
    expect(a.endDay).toBeGreaterThanOrEqual(a.secondVictoryDay as number);
    const log = (last as unknown as Party).geo.log;
    expect(log.filter((e) => e.type === 'sortie_won')).toHaveLength(SORTIES);
    expect(log.filter((e) => e.type === 'campaign_victory3')).toHaveLength(1);
    expect(a.sortiesFought).toBe(log.filter((e) => e.type === 'sortie_won' || e.type === 'sortie_lost').length);
    expect(a.finaleAttempts).toBe(1 + log.filter((e) => e.type === 'finale_lost').length);
    const over = log.reduce(
      (n, e) => n + (e.type === 'sortie_won' || e.type === 'sortie_lost' || e.type === 'finale_lost' ? e.over : 0),
      0
    );
    expect(a.sortiesOver).toBe(over);
    expect(run()).toEqual(a);
    // без third — партія кінчається перемогою над «Серцем», як до п30.10
    const plain = simulateParty(1, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, second: true });
    expect(plain.secondVictoryDay).toBeUndefined();
    expect(plain.sortiesFought).toBe(0);
    expect(plain.endDay).toBe(a.secondVictoryDay);
    // third без second — партія кінчається на Брамі, як без обох опцій (аудит PR #631)
    const only = simulateParty(1, 'легкий', { policy: CAMPAIGN_POLICY, incidents: true, third: true });
    expect(only.firstVictoryDay).toBeUndefined();
    expect(only.secondVictoryDay).toBeUndefined();
    expect(only.endDay).toBe(a.firstVictoryDay);
  }, 60_000);
});

// Т.310 (296 (г); аудит PR #631, знахідка 9): гілка програної вилазки й режим дозору вилазки та фіналу.
describe('Т.310: програна вилазка і дозор бота в третій меті', () => {
  // «Перед джерелом» на крок назад: вилазку 3 ще не виграно (загін «Перед джерелом» проходить умови Брами; у «Після
  // «Серця»» звань для gateMinRanked замало — бот вилазку не бере)
  const thirdParty = (): Party => {
    const p = healed(scenarioParty('source'));
    p.campaign.third!.sorties = SORTIES - 1;
    return p;
  };

  it('програна вилазка: поразка, втрати загону, sortie_lost з over бою, повтор через добу', () => {
    const p = thirdParty();
    for (const u of p.roster.soldiers) {
      u.firingAccuracy = 0; // не влучає — бій програно
      u.hp = 1;
      u.maxHp = 1;
    }
    const minute = p.geo.minute;
    const b = partyBotSortieStep(p, CAMPAIGN_POLICY);
    expect(b).toMatchObject({ fought: true, outcome: 'поразка' });
    expect(b.lost).toBeGreaterThan(0);
    expect(b.over).toBe(0); // загін гине до ліміту ходів; ненульове over — у тесті simulateParty нижче
    expect(p.geo.log.at(-1)).toEqual({ type: 'sortie_lost', n: SORTIES, over: b.over, minute });
    expect(p.campaign.third).toMatchObject({ sorties: SORTIES - 1, sortieReadyAt: minute + SORTIE_RETRY_MINUTES });
    expect(sortieOpen(p)).toBe(false);
    expect(partyBotSortieStep(p, CAMPAIGN_POLICY).fought).toBe(false); // до повтору — без бою
  }, 30_000);

  it('simulateParty: програна вилазка — у sortiesFought і sortiesOver, наступна — не раніше ніж через добу', () => {
    // сід 36 «легкий» (п51.5, Т.490 — бот полює на кур'єра, скан сідів 1–40: ще 32; п51.3: сід 5; Т.488 — «Кур'єр Розриву» в кампанії, скан сідів 1–14: лише 5; п37.4 — сід 6, скан п37.4 — промінь, підривник, дозор в інцидентах, сіди 1–12: ще 2, 8, 9; п37.3 — сід 3; скан п37.3 — модулі, «Гейзер», шашка бота, з правкою аудиту; п37.2 — сід 8, сіди 1–9; п33.5 — сід 15; п32.5 — сід 7,
    // п32.4 — сід 8, до п32.4 — сід 2, скан Т.310): одна програна вилазка з чотирьох, перемога над Аватаром
    // п59.2 (пілоти й бронеплити бота, ADR-0314): сід 36 — без програної вилазки; скан 1–40 — першим сід 2
    // п63.3 (Мерехтун і «Уламок Розриву», ADR-0323): сід 2 — без програної вилазки; скан 2–3 — сід 3
    // п66.5 («Тир» I у плані бази бота, ADR-0327): сід 3 — без програної вилазки; скан 1–12 — сід 12
    // п67.5 (третя машина, щогла й форсаж бота, ADR-0329): сід 12 — без програної вилазки; скан 1–20 — сіди 2, 6, 14 — сід 2
    // п70.3 (Ткач і «Ретранслятор», ADR-0333): сід 2 — без програної вилазки; скан 1–16 — лише сід 9
    // п73.5 (бот бере «Рунника», ADR-0340): сід 9 — без програної вилазки; скан 1–24 — сіди 12 і 16 (решта — з двома чи з програним
    // фіналом) — сід 12: 8 ходів понад ліміт
    // п75.6 (вироби зі здобичі, ADR-0352): сід 12 — без програної вилазки; скан 1–24 — сіди 1, 6, 9, 19, 24 — сід 6: 7 ходів понад ліміт
    // п82.5 («Жайвір» у бота, ADR-0366): сід 6 — без програної вилазки; скан 1–24 — сіди 4 і 8 — сід 4: 3 ходи понад ліміт
    // п83.5 («Кріт» у бота й пастки в місіях, ADR-0368): сід 4 — без програної вилазки; скан 1–28 — сіди 5, 12, 19, 25 (сід 3 — з
    // двома) — сід 5: 4 ходи понад ліміт
    // п84.4 (місія «Заслін» у грі, ADR-0372): сід 5 — без програної вилазки; скан 1–30 — сіди 3, 8, 21 — сід 3: 1 хід понад ліміт
    // #1384 («Грім» штурмовикові в бота, ADR-0374 п. 6): сід 3 — без програної вилазки; скан 1–44 — сіди 12 (без ходів понад ліміт), 21, 24 —
    // сід 21: 4 ходи понад ліміт
    // п90.4 (відповіді демонів, ADR-0379): сід 21 — без програної вилазки; скан 1–30 — лише сід 26: 2 ходи понад ліміт
    // п91.4 («Борсук» у бота, ADR-0381): скан 1–32 — жодної програної вилазки; партія бота без робота — та сама, що на п90.4
    let last: Readonly<Party> | null = null;
    const r = simulateParty(26, 'легкий', {
      policy: { ...CAMPAIGN_POLICY, robot: undefined },
      incidents: true,
      second: true,
      third: true,
      onTick: (p) => (last = p),
    });
    expect(r.outcome).toBe('перемога');
    const log = (last as unknown as Party).geo.log;
    const sorties = log.filter((e) => e.type === 'sortie_won' || e.type === 'sortie_lost');
    const lost = sorties.filter((e) => e.type === 'sortie_lost');
    expect(lost).toHaveLength(1);
    expect(r.sortiesFought).toBe(sorties.length);
    expect(r.sortiesFought).toBe(SORTIES + 1);
    expect(r.sortiesOver).toBe(log.reduce((n, e) => n + ('over' in e && typeof e.over === 'number' ? e.over : 0), 0));
    const i = sorties.indexOf(lost[0]!);
    expect(sorties[i + 1]).toMatchObject({ type: 'sortie_won', n: (lost[0] as { n: number }).n });
    expect(sorties[i + 1]!.minute).toBeGreaterThanOrEqual(lost[0]!.minute + SORTIE_RETRY_MINUTES);
  }, 60_000);

  it('дозор вилазки й фіналу — з політики (hold), а не з ознаки фіналу', () => {
    const run = (policy: PartyBotPolicy): [unknown, unknown] => {
      const s = thirdParty();
      expect(partyBotSortieStep(s, policy).fought).toBe(true);
      const sortie = lastHold();
      const f = healed(scenarioParty('source'));
      expect(partyBotFinaleStep(f, policy).fought).toBe(true);
      return [sortie, lastHold()];
    };
    // CAMPAIGN_POLICY: hold 'all' + holdCover — «Позиція» з укриттям в обох боях
    expect(run(CAMPAIGN_POLICY)).toEqual(['cover', 'cover']);
    // 'gate' — лише фінал (як Брама й «Серце»); без hold — без дозору в обох
    expect(run({ ...CAMPAIGN_POLICY, hold: 'gate' })).toEqual([false, 'cover']);
    expect(run({ ...CAMPAIGN_POLICY, hold: undefined })).toEqual([false, false]);
  }, 60_000);
});
