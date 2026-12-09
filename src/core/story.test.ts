// п27.2 (ADR-0220 п. 2–3, 9–10, EARS 1–3; ADR-0221): ядро сюжетних карток — каталог, тригери, черга, вибір
// з наслідком, правило бота, міграція сейва v7.
import { describe, expect, it } from 'vitest';
import { campaignTick, THREAT_MAX } from './campaign';
import { createParty, deserializeParty, SAVE_VERSION, SAVE_VERSION_V7, serializeParty, type Party } from './save';
import { RANK_THRESHOLDS, VETERAN_RANK } from './career';
import { TRUST_BONUS_MIN } from './regions';
import {
  botStoryOption,
  botStoryStep,
  canChoose,
  chooseStory,
  createStory,
  currentStory,
  dismissStory,
  migratedStory,
  STORY_CARDS,
  STORY_MONEY,
  STORY_THREAT,
  STORY_TRUST,
  storyCard,
  storyChoices,
  storyTick,
  type StoryState,
} from './story';

const ids = (s: StoryState): string[] => s.queue.map((e) => e.card);
const camp = (p: Party): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
// Партія з порожньою чергою (картку старту вже показано)
function fresh(seed = 7): Party {
  const p = createParty(seed);
  dismissStory(p.story);
  return p;
}

const BETRAYAL_DISTRICT = ['accuse-wrong', 'betrayal-exposed', 'betrayal-finale-lost'];

describe('п27.2: каталог (ADR-0220 п. 10)', () => {
  it('id без повторів; 8 віх, 3 другої мети (п27.4), 5 порогів, 20 карток районів, 3 загону; мовець району — з районом', () => {
    const all = STORY_CARDS.map((c) => c.id);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(8 + 3 + 5 + 20 + 3 + 3 + 5 + 8 + 6 + 5); // п40.3: 5 карток «Облоги міста»; п36.7: 6 карток «Зради в місті» // п30.2: три розвилки із союзниками; п30.3: доктрина ×2, покровитель, 2 угоди; п30.9: 8 третьої мети
    // п30.2: розвилка голів районів — мовець з пари районів у черзі, а не з картки; п30.3 — так само угода
    for (const c of STORY_CARDS)
      expect(c.speaker === 'district').toBe(
        c.region !== undefined || c.districtAlly === true || c.deal === true || BETRAYAL_DISTRICT.includes(c.id) // п36.7: мовець — зі стану «Зради»
      );
    expect(() => storyCard('nope')).toThrow('Невідома сюжетна картка: nope');
  });

  it('id не починаються з «probe» (сейв пише значення `probe…` як `ufo…`, Т.218)', () => {
    for (const c of STORY_CARDS) expect(/^probe[_0-9]/.test(c.id)).toBe(false);
  });

  it('вибір — на чотирьох картках (інциденти районів — одна група); у кожній парі хоч один варіант без витрати', () => {
    const withChoice = STORY_CARDS.filter((c) => c.choice !== undefined);
    expect(withChoice.map((c) => c.id)).toEqual([
      'first-win',
      'doctrine', // п30.3: три варіанти
      'ally-science',
      'gate-bearing',
      'threat-40',
      'ally-pact',
      'incident-west',
      'incident-north',
      'incident-east',
      'incident-south',
    ]);
    expect(new Set(withChoice.filter((c) => c.choiceGroup).map((c) => c.choiceGroup))).toEqual(new Set(['incident']));
    for (const c of withChoice) expect(c.choice!.some((fx) => (fx.money ?? 0) >= 0)).toBe(true);
  });
});

describe('п27.2: тригери і черга (EARS 1)', () => {
  it('нова партія — картка старту в черзі; тік без подій нічого не додає', () => {
    const p = createParty(7);
    expect(p.story).toEqual(createStory());
    expect(ids(p.story)).toEqual(['start']);
    storyTick(p, p.story);
    expect(ids(p.story)).toEqual(['start']);
    expect(p.story.cursor).toBe(p.geo.log.length);
  });

  it('події журналу: перший зонд, перша перемога (з вибором), інцидент району — лише перший з вибором', () => {
    const p = fresh();
    const m = p.geo.minute;
    p.geo.log.push({ type: 'probe_detected', probeId: 'probe1', pos: { x: 1, y: 1 }, minute: m });
    p.geo.log.push({ type: 'probe_detected', probeId: 'probe2', pos: { x: 1, y: 1 }, minute: m });
    p.geo.log.push({
      type: 'incident_spawned',
      incidentId: 'incident1',
      incident: 'якір',
      region: 'east',
      pos: { x: 13, y: 1 },
      minute: m,
    });
    p.geo.log.push({ type: 'incident_won', incidentId: 'incident1', region: 'east', minute: m });
    storyTick(p, p.story);
    // порядок — каталогу, а не журналу
    expect(p.story.queue).toEqual([{ card: 'first-probe' }, { card: 'first-win', choice: true }, { card: 'incident-east', choice: true }]);
    p.geo.log.push({
      type: 'incident_spawned',
      incidentId: 'incident2',
      incident: 'порятунок',
      region: 'west',
      pos: { x: 1, y: 1 },
      minute: m,
    });
    p.geo.log.push({ type: 'mission_won', probeId: 'probe1', minute: m });
    storyTick(p, p.story);
    expect(p.story.queue.slice(3)).toEqual([{ card: 'incident-west' }]); // друга картка групи — без вибору; перемога — раз
  });

  it('довіра: бонус втрачено (перетин 75 униз), повернуто (угору), район вийшов', () => {
    const p = fresh();
    const m = p.geo.minute;
    const trust = (delta: number, t: number): void => {
      p.geo.log.push({ type: 'region_trust', region: 'south', delta, trust: t, reason: 'probe_left', minute: m });
    };
    trust(-15, 85); // вище порога — нічого
    storyTick(p, p.story);
    expect(ids(p.story)).toEqual([]);
    trust(-15, TRUST_BONUS_MIN - 5);
    storyTick(p, p.story);
    expect(ids(p.story)).toEqual(['bonus-lost-south']);
    trust(10, TRUST_BONUS_MIN + 5);
    trust(-30, 50); // повторний перетин униз — картка вже була
    storyTick(p, p.story);
    expect(ids(p.story)).toEqual(['bonus-lost-south', 'bonus-back-south']);
    p.geo.log.push({ type: 'region_out', region: 'south', minute: m });
    storyTick(p, p.story);
    expect(ids(p.story)).toEqual(['bonus-lost-south', 'bonus-back-south', 'out-south']);
  });

  it('стан: ключові протоколи, Брама (ключ — до погрози Розриву), пороги загрози за порядком, перемога', () => {
    const p = fresh();
    p.research.completed.push('rift-anatomy');
    p.campaign.threat = 45;
    storyTick(p, p.story);
    expect(p.story.queue).toEqual([
      { card: 'rift-anatomy' },
      { card: 'ally-science', choice: true }, // п30.2: розвилка — після «Анатомії Розриву»
      { card: 'threat-20' },
      { card: 'threat-40', choice: true },
      { card: 'ally-pact', choice: true }, // п30.2: розвилка — на загрозі 30
    ]);
    p.research.completed.push('gate-bearing', 'gate-key');
    p.campaign.threat = 10; // загроза впала — пороги не повторюються
    storyTick(p, p.story);
    expect(ids(p.story).slice(5)).toEqual(['gate-bearing', 'gate-key', 'gate-open']);
    p.campaign.status = 'перемога';
    storyTick(p, p.story);
    expect(ids(p.story).slice(8)).toEqual(['victory']);
  });

  it('Брама на паузі після поразки (gateReadyAt) — погроза Розриву чекає', () => {
    const p = fresh();
    p.research.completed.push('gate-key');
    p.campaign.gateReadyAt = p.geo.minute + 30;
    storyTick(p, p.story);
    expect(ids(p.story)).toEqual(['gate-key']);
    p.geo.minute += 30;
    storyTick(p, p.story);
    expect(ids(p.story)).toEqual(['gate-key', 'gate-open']);
  });

  it('загін: перше звання і ветеран — з бійцем; загибель — найменший відсутній номер', () => {
    const p = fresh();
    const [a, b] = p.roster.soldiers;
    p.roster.careers[b.id].xp = RANK_THRESHOLDS[1];
    storyTick(p, p.story);
    expect(p.story.queue).toEqual([{ card: 'first-rank', soldier: b.id }]);
    p.roster.careers[a.id].xp = RANK_THRESHOLDS[VETERAN_RANK];
    p.roster.soldiers = p.roster.soldiers.filter((s) => s.id !== b.id);
    storyTick(p, p.story);
    expect(p.story.queue.slice(1)).toEqual([
      { card: 'first-death', soldier: b.id },
      { card: 'first-veteran', soldier: a.id },
    ]);
    const q = fresh();
    q.roster.soldiers.pop(); // загинув останній найнятий
    storyTick(q, q.story);
    expect(q.story.queue).toEqual([{ card: 'first-death', soldier: 's' + q.roster.hired }]);
  });
});

describe('п27.2: показ і вибір (EARS 2)', () => {
  it('«Далі»: порожня черга і картка з вибором — throw; картка без вибору — знімається', () => {
    const p = createParty(7);
    expect(currentStory(p.story)).toEqual({ card: 'start' });
    expect(storyChoices(p.story)).toBeNull();
    dismissStory(p.story);
    expect(currentStory(p.story)).toBeNull();
    expect(() => dismissStory(p.story)).toThrow('Сюжетних карток у черзі немає');
    p.story.queue.push({ card: 'first-win', choice: true });
    expect(() => dismissStory(p.story)).toThrow('Картка з вибором — потрібен вибір');
  });

  it('кредити: +100 — подія економіки story_bonus; −100 — витрата; бракує — throw без змін', () => {
    const p = fresh();
    p.story.queue.push({ card: 'first-win', choice: true });
    const money = p.econ.money;
    expect(chooseStory(p, p.story, 0)).toEqual({ money: STORY_MONEY });
    expect(p.econ.money).toBe(money + STORY_MONEY);
    expect(p.econ.log.at(-1)).toEqual({ type: 'story_bonus', amount: STORY_MONEY });
    expect(p.geo.log.at(-1)).toEqual({ type: 'story_choice', card: 'first-win', option: 0, money: STORY_MONEY, minute: p.geo.minute });
    expect(p.story.queue).toEqual([]);
    expect(() => chooseStory(p, p.story, 0)).toThrow('Поточна картка без вибору');

    p.story.queue.push({ card: 'threat-40', choice: true });
    p.econ.money = STORY_MONEY - 1;
    const before = JSON.stringify(p);
    expect(canChoose(p, storyChoices(p.story)![0])).toBe(false);
    expect(() => chooseStory(p, p.story, 0)).toThrow('Недостатньо кредитів для цього вибору');
    expect(JSON.stringify(p)).toBe(before);
    p.econ.money = STORY_MONEY;
    chooseStory(p, p.story, 0);
    expect(p.econ.money).toBe(0);
    expect(p.econ.log.at(-1)).toEqual({ type: 'spend', amount: STORY_MONEY });
  });

  it('загроза — наступним campaignTick через threatDelta; поразка на 100 — тим самим шляхом', () => {
    const p = fresh();
    camp(p);
    p.story.queue.push({ card: 'threat-40', choice: true });
    chooseStory(p, p.story, 1);
    expect(p.campaign.threat).toBe(0);
    camp(p);
    expect(p.campaign.threat).toBe(STORY_THREAT);
    p.campaign.threat = THREAT_MAX - 1;
    p.story.queue.push({ card: 'gate-bearing', choice: true });
    chooseStory(p, p.story, 1);
    camp(p);
    expect(p.campaign.status).toBe('поразка');
    expect(p.geo.log.at(-1)?.type).toBe('campaign_defeat');
  });

  it('довіра — району картки, через trustDelta (подія region_trust з причиною story_choice)', () => {
    const p = fresh();
    p.campaign.regions.north.trust = 50;
    p.story.queue.push({ card: 'incident-north', choice: true });
    chooseStory(p, p.story, 0);
    camp(p);
    expect(p.campaign.regions.north.trust).toBe(50 + STORY_TRUST);
    expect(p.geo.log.find((e) => e.type === 'region_trust')).toMatchObject({ region: 'north', delta: STORY_TRUST, reason: 'story_choice' });
    p.story.queue.push({ card: 'incident-west', choice: true });
    chooseStory(p, p.story, 1);
    camp(p);
    expect(p.campaign.regions.west.trust).toBe(100 - STORY_TRUST);
  });

  it('варіант без кредитів (−3 загрози) — журнал економіки не змінюється', () => {
    const p = fresh();
    p.story.queue.push({ card: 'first-win', choice: true });
    const econ = JSON.stringify(p.econ);
    expect(chooseStory(p, p.story, 1)).toEqual({ threat: -STORY_THREAT });
    expect(JSON.stringify(p.econ)).toBe(econ);
    expect(p.geo.log.at(-1)).toEqual({ type: 'story_choice', card: 'first-win', option: 1, threat: -STORY_THREAT, minute: p.geo.minute });
  });

  it('невідомий варіант — throw', () => {
    const p = fresh();
    p.story.queue.push({ card: 'first-win', choice: true });
    expect(() => chooseStory(p, p.story, 2 as 0)).toThrow('Невідомий варіант вибору: 2');
  });
});

describe('п27.2: правило бота (ADR-0220 п. 9)', () => {
  const gift = storyCard('first-win').choice!;
  const trade = storyCard('threat-40').choice!;
  const trust = storyCard('incident-west').choice!;
  const rich = { econ: { money: 1000, lastAllowanceDay: 0, log: [] } };
  const poor = { econ: { money: 0, lastAllowanceDay: 0, log: [] } };

  it('rule: варіант без втрати довіри й без загрози; обидва придатні — перший; не по кишені — другий', () => {
    expect(botStoryOption(rich, gift)).toBe(0);
    expect(botStoryOption(rich, trade)).toBe(0);
    expect(botStoryOption(rich, trust)).toBe(0);
    expect(botStoryOption(poor, trade)).toBe(1);
    expect(botStoryOption(rich, [{ threat: 3 }, { money: 100 }])).toBe(1); // перший додає загрози
    expect(botStoryOption(rich, [{ trust: -10 }, { threat: 3 }])).toBe(0); // жоден не придатний — перший
  });

  it('first / second — завжди свій, якщо по кишені', () => {
    expect(botStoryOption(rich, trade, 'first')).toBe(0);
    expect(botStoryOption(rich, trade, 'second')).toBe(1);
    expect(botStoryOption(poor, trade, 'first')).toBe(1);
    expect(botStoryOption(poor, [{ money: 100 }, { money: -100 }], 'second')).toBe(0);
  });

  it('botStoryStep показує всю чергу і обирає на картках з вибором', () => {
    const p = createParty(7);
    p.story.queue.push({ card: 'first-probe' }, { card: 'first-win', choice: true }, { card: 'threat-40', choice: true });
    const money = p.econ.money;
    botStoryStep(p, p.story);
    expect(p.story.queue).toEqual([]);
    expect(p.econ.money).toBe(money); // +100 і −100
    expect(p.geo.log.filter((e) => e.type === 'story_choice').map((e) => e.type === 'story_choice' && [e.card, e.option])).toEqual([
      ['first-win', 0],
      ['threat-40', 0],
    ]);
  });
});

describe('п27.2: міграція і сейв (EARS 3)', () => {
  it('аудит PR #590: міграція — поріг за найвищою загрозою з журналу і штурмів; Брама на паузі — пройдена', () => {
    const p = fresh();
    for (let d = 1; d <= 22; d++) p.geo.log.push({ type: 'day', day: d + 1, minute: d * 1440 }); // +2 за добу — 44
    for (let i = 0; i < 6; i++) p.geo.log.push({ type: 'mission_won', probeId: 'probe' + i, minute: 22 * 1440 });
    p.campaign.threat = 38; // загроза впала нижче 40 — поріг пройдено
    expect(migratedStory(p).seen).toContain('threat-40');
    const q = fresh();
    q.campaign.threat = 10;
    q.campaign.assaults = 2; // штурми на 60 і 75 уже були
    expect(migratedStory(q).seen.filter((id) => id.startsWith('threat-'))).toEqual(['threat-20', 'threat-40', 'threat-60', 'threat-75']);
    q.research.completed.push('gate-key');
    q.campaign.gateReadyAt = q.geo.minute + 1440; // пауза після програної Брами
    expect(migratedStory(q).seen).toContain('gate-open');
    storyTick(q, q.story); // у грі — Брама на паузі ще не доступна
    expect(ids(q.story)).toEqual(['gate-key']); // поріг у грі — за поточною загрозою
  });

  it('geo.rng не викликається: тік, вибір і бот не зсувають траєкторію (ADR-0003)', () => {
    const p = createParty(7);
    const rng = p.geo.rng as unknown as { state: number };
    const before = rng.state;
    p.campaign.threat = 45;
    p.research.completed.push('rift-anatomy');
    storyTick(p, p.story);
    botStoryStep(p, p.story);
    expect(rng.state).toBe(before);
  });

  it('migratedStory: пройдені віхи — показані без черги; курсор — кінець журналу; далі — лише нові', () => {
    const p = fresh();
    p.geo.log.push({ type: 'probe_detected', probeId: 'probe1', pos: { x: 1, y: 1 }, minute: 0 });
    p.research.completed.push('rift-anatomy');
    p.campaign.threat = 25;
    const s = migratedStory(p);
    expect(s.queue).toEqual([]);
    expect(s.seen).toEqual(['start', 'first-probe', 'rift-anatomy', 'threat-20']); // п30.2: розвилка — не «з'їдена» міграцією
    expect(s.cursor).toBe(p.geo.log.length);
    p.campaign.threat = 41;
    storyTick(p, s);
    expect(s.queue).toEqual([
      { card: 'ally-science', choice: true },
      { card: 'threat-40', choice: true },
      { card: 'ally-pact', choice: true },
    ]);
  });

  it('сейв v8 — черга й показані байт у байт', () => {
    const p = createParty(7);
    p.story.queue.push({ card: 'first-rank', soldier: 's2' }, { card: 'first-win', choice: true });
    p.story.seen.push('first-rank', 'first-win');
    const q = deserializeParty(serializeParty(p, 'T'));
    expect(q.story).toEqual(p.story);
    expect(serializeParty(q, 'T')).toBe(serializeParty(p, 'T'));
  });

  it('сейв v7 (без поля, чи з будь-яким вмістом поля) — міграція: черга порожня, пройдені віхи показані', () => {
    const p = createParty(7);
    p.campaign.threat = 30;
    p.geo.log.push({ type: 'probe_detected', probeId: 'probe1', pos: { x: 1, y: 1 }, minute: 0 });
    const d = JSON.parse(serializeParty(p, 'T'));
    delete d.state.story;
    const q = deserializeParty(JSON.stringify({ ...d, version: SAVE_VERSION_V7 }));
    expect(q.story).toEqual({ seen: ['start', 'first-probe', 'threat-20'], queue: [], cursor: p.geo.log.length }); // п30.2: «ally-pact» — наступним тіком
    expect(JSON.parse(serializeParty(q, 'T')).version).toBe(SAVE_VERSION);
    const junk = JSON.stringify({ ...d, version: SAVE_VERSION_V7, state: { ...d.state, story: 'сміття' } });
    expect(deserializeParty(junk).story).toEqual(q.story);
  });

  it.each<[string, (s: Record<string, unknown>) => unknown]>([
    ['немає поля', () => undefined],
    ['масив', () => []],
    ['зайвий ключ', (s) => ({ ...s, extra: 1 })],
    ['без старту', (s) => ({ ...s, seen: ['first-probe'], queue: [] })],
    ['невідомий id', (s) => ({ ...s, seen: ['start', 'nope'] })],
    ['id не рядок', (s) => ({ ...s, seen: ['start', 5] })],
    ['повтор показаного', (s) => ({ ...s, seen: ['start', 'start'] })],
    ['черга не з показаних', (s) => ({ ...s, queue: [{ card: 'first-probe' }] })],
    ['повтор у черзі', (s) => ({ ...s, queue: [{ card: 'start' }, { card: 'start' }] })],
    ['вибір на картці без вибору', (s) => ({ ...s, queue: [{ card: 'start', choice: true }] })],
    ['вибір не true', (s) => ({ ...s, seen: ['start', 'first-win'], queue: [{ card: 'first-win', choice: false }] })],
    ['боєць не рядок', (s) => ({ ...s, queue: [{ card: 'start', soldier: 1 }] })],
    ['зайвий ключ запису', (s) => ({ ...s, queue: [{ card: 'start', x: 1 }] })],
    ['запис не об’єкт', (s) => ({ ...s, queue: ['start'] })],
    [
      'вибір групи на двох картках',
      (s) => ({
        ...s,
        seen: ['start', 'incident-west', 'incident-east'],
        queue: [
          { card: 'incident-west', choice: true },
          { card: 'incident-east', choice: true },
        ],
      }),
    ],
    ['курсор дробовий', (s) => ({ ...s, cursor: 0.5 })],
    ['курсор від’ємний', (s) => ({ ...s, cursor: -1 })],
    ['курсор понад журнал', (s) => ({ ...s, cursor: 1e6 })],
  ])('v8: %s — «Пошкоджені дані збереження: сюжетні картки»', (_name, f) => {
    const d = JSON.parse(serializeParty(createParty(7), 'T'));
    d.state.story = f(d.state.story);
    expect(() => deserializeParty(JSON.stringify(d))).toThrow('Пошкоджені дані збереження: сюжетні картки');
  });

  it('v8: картка з вибором у черзі — законна', () => {
    const d = JSON.parse(serializeParty(createParty(7), 'T'));
    d.state.story = { seen: ['start', 'first-win'], queue: [{ card: 'first-win', choice: true }], cursor: 0 };
    expect(deserializeParty(JSON.stringify(d)).story.queue).toEqual([{ card: 'first-win', choice: true }]);
  });
});
