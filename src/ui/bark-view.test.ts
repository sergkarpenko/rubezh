// @vitest-environment jsdom
// п61.3 (Т.595, ADR-0318 п. 1, 4–7; критерії 1, 2, 2а, 2е, 3, 4): межі дій у журналі бою, місце хмарки в межах поля,
// показ хмарки й рядків реплік, тумблер «Репліки» і репліка картки результату.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RIFT_TRAP_ID, type GameEvent, type GameState, type Unit } from '../core/combat';
import { actionSpans, logTurn } from './barks';
import { BARKS_KEY, BARK_MS, barkPlace, createBarkView, type BarkStore, type BarkViewDeps } from './bark-view';
import { setLang } from './i18n';

afterEach(() => setLang('uk'));

const shot = (shooterId: string, targetId: string, hit: boolean, damage = 0): GameEvent => ({
  type: 'shot',
  shooterId,
  targetId,
  mode: 'snap',
  hit,
  damage,
});
const move = (unitId: string): GameEvent => ({ type: 'move', unitId, from: { x: 0, y: 0 }, to: { x: 1, y: 0 } });
const turn = (n: number, side: 'player' | 'alien'): GameEvent => ({ type: 'turn', turn: n, side });

describe('п61.3: дії в журналі бою', () => {
  it('смерть і постріл одного стрільця — одна дія; інший діяч чи новий хід — нова', () => {
    const log: GameEvent[] = [
      move('s1'),
      { type: 'death', unitId: 'a1', killerId: 's1' },
      shot('s1', 'a1', true, 9),
      turn(1, 'alien'),
      { type: 'reinforce', unitId: 'a3', pos: { x: 1, y: 1 } },
      move('a2'),
      shot('a2', 's1', true, 3),
      { type: 'boss_stage', unitId: 'a2' },
      move('a4'),
    ];
    expect(actionSpans(log, 0, log.length)).toEqual([
      [0, 3],
      [3, 8],
      [8, 9],
    ]);
    expect(actionSpans(log, 5, 7)).toEqual([[5, 7]]);
    expect(actionSpans(log, 3, 3)).toEqual([]);
  });

  it('аудит PR #1033: реакція з дозору, вибух підривника й «Диверсії» — у дії того, хто їх спричинив', () => {
    const side = (id: string): 'player' | 'alien' => (id.startsWith('s') ? 'player' : 'alien');
    const overwatch: GameEvent[] = [move('s1'), shot('a1', 's1', true, 2), shot('a2', 's1', true, 2), move('s1')];
    expect(actionSpans(overwatch, 0, 4, side)).toEqual([[0, 4]]);
    const alienTurn: GameEvent[] = [turn(1, 'alien'), move('a1'), shot('s1', 'a1', false), move('a2')];
    expect(actionSpans(alienTurn, 0, 4, side)).toEqual([
      [0, 3],
      [3, 4],
    ]);
    expect(actionSpans(alienTurn, 1, 4, side)).toEqual([
      [1, 3],
      [3, 4],
    ]);
    const bomber: GameEvent[] = [
      { type: 'death', unitId: 'a1', killerId: 's1' },
      shot('s1', 'a1', true, 9),
      { type: 'death', unitId: 's2', killerId: 'a1' },
      { type: 'grenade', unitId: 'a1', center: { x: 0, y: 0 }, hits: [{ unitId: 's2', damage: 9 }], bomb: true },
    ];
    expect(actionSpans(bomber, 0, 4, side)).toEqual([[0, 4]]);
    const sabotage: GameEvent[] = [
      move('s1'),
      { type: 'blast', killed: ['a1', 'a2'] },
      { type: 'death', unitId: 'a1', killerId: 'a1' },
      { type: 'death', unitId: 'a2', killerId: 'a2' },
    ];
    expect(actionSpans(sabotage, 0, 4, side)).toEqual([[0, 4]]);
    // ADR-0368 (п83.3): «Пастка Розриву» — джерела-юніта немає, вибух і загиблі — у дії того, хто став на неї
    const rift: GameEvent[] = [
      move('s1'),
      { type: 'death', unitId: 's2', killerId: RIFT_TRAP_ID },
      { type: 'grenade', unitId: RIFT_TRAP_ID, center: { x: 1, y: 0 }, hits: [{ unitId: 's2', damage: 4 }], trap: true },
      { type: 'grenade', unitId: RIFT_TRAP_ID, center: { x: 1, y: 1 }, hits: [], barrel: true }, // бочка від її вибуху
      { type: 'trap_cleared', pos: { x: 1, y: 1 } },
      { type: 'trap_seen', unitId: 's1', pos: { x: 2, y: 1 } },
      move('s1'),
    ];
    expect(actionSpans(rift, 0, 7, side)).toEqual([[0, 7]]);
    // сторона юніта, якого в бою немає, невідома — межі дії це не міняє
    expect(actionSpans(rift, 0, 7, (id) => (id === RIFT_TRAP_ID ? undefined : side(id)))).toEqual([[0, 7]]);
  });

  it('номер ходу — останній `turn` перед місцем; до першого — 1', () => {
    const log = [move('s1'), turn(1, 'alien'), move('a1'), turn(2, 'player')];
    expect(logTurn(log, 1)).toBe(1);
    expect(logTurn(log, 3)).toBe(1);
    expect(logTurn(log, 4)).toBe(2);
  });
});

describe('п61.3: місце хмарки (критерій 2е)', () => {
  const field = { left: 10, top: 20, width: 300, height: 300 };
  it('над клітинкою по центру', () => {
    expect(barkPlace({ left: 150, top: 150, width: 20, height: 20 }, field, 100, 30)).toEqual({ left: 110, top: 116, below: false });
  });
  it('біля краю — притиснута до поля; згори не вміщується — під клітинкою', () => {
    const p = barkPlace({ left: 10, top: 20, width: 20, height: 20 }, field, 100, 30);
    expect(p).toEqual({ left: 10, top: 44, below: true });
    const q = barkPlace({ left: 295, top: 300, width: 15, height: 20 }, field, 100, 30);
    expect(q.left + 100).toBeLessThanOrEqual(field.left + field.width);
    expect(q.top).toBeGreaterThanOrEqual(field.top);
    expect(q.top + 30).toBeLessThanOrEqual(field.top + field.height);
  });
  it('п81.3: кнопка «Усе поле» в куті — хмарка ліворуч від неї; на іншій висоті й далі від неї — без змін', () => {
    const fit = { left: 260, top: 26, width: 44, height: 44 };
    const cell = { left: 280, top: 90, width: 20, height: 20 };
    expect(barkPlace(cell, field, 100, 30, fit)).toEqual({ left: 156, top: 56, below: false });
    expect(barkPlace(cell, field, 100, 30).left).toBeGreaterThan(156);
    expect(barkPlace({ ...cell, top: 200 }, field, 100, 30, fit)).toEqual(barkPlace({ ...cell, top: 200 }, field, 100, 30));
    expect(barkPlace({ ...cell, left: 60 }, field, 100, 30, fit)).toEqual(barkPlace({ ...cell, left: 60 }, field, 100, 30));
    expect(barkPlace(cell, field, 290, 30, fit).left).toBe(field.left); // не вміщується поруч — усе одно в межах поля
  });
});

describe('п61.3: показ реплік', () => {
  const unit = (id: string, side: Unit['side'], over: Partial<Unit> = {}): Unit =>
    ({ id, side, alive: true, name: id === 's1' ? 'Гарт' : id, pos: { x: 1, y: 1 }, hp: 5, maxHp: 10, ...over }) as Unit;
  let state: GameState;
  let timers: (() => void)[];
  let saved: string | null;
  const store: BarkStore = { read: () => saved, write: (v) => (saved = v) };
  const deps = (over: Partial<BarkViewDeps> = {}): BarkViewDeps => ({
    state: () => state,
    seed: () => 7,
    seen: () => true,
    place: () => ({ cell: { left: 100, top: 100, width: 20, height: 20 }, field: { left: 0, top: 0, width: 300, height: 300 } }),
    calm: () => false,
    store,
    timer: (cb) => void timers.push(cb),
    ...over,
  });
  const box = (): HTMLElement => document.getElementById('bbark')!;

  beforeEach(() => {
    document.body.innerHTML = '<div id="bbark" class="hidden"></div>';
    timers = [];
    saved = null;
    state = { units: [unit('s1', 'player'), unit('s2', 'player'), unit('a1', 'alien')], log: [], evacuated: [] } as unknown as GameState;
  });

  it('поранений боєць — рядок після своєї дії і хмарка ≈ 1,5 с (критерій 1)', () => {
    state.log.push(move('a1'), shot('a1', 's1', true, 3));
    const v = createBarkView(deps());
    expect([...v.lines(state.log, 0, 2)]).toEqual([[1, expect.stringMatching(/^Гарт: «.+»$/)]]);
    expect(box().classList.contains('hidden')).toBe(false);
    expect(box().textContent).toMatch(/^Гарт: [^«]/);
    expect(box().classList.contains('bark-in')).toBe(true);
    expect(timers).toHaveLength(1);
    expect(BARK_MS).toBe(1500);
    timers[0]();
    expect(box().classList.contains('hidden')).toBe(true);
  });

  it('боєць з кар’єрою — позивним, як на смузі загону; без нього — ім’ям юніта', () => {
    state.log.push(shot('a1', 's1', true, 3));
    const line = createBarkView(deps({ callsign: (id) => (id === 's1' ? 'Крук' : null) }))
      .lines(state.log, 0, 1)
      .get(0);
    expect(line).toMatch(/^Крук: «/);
    expect(box().textContent).toMatch(/^Крук: /);
  });

  it('ті самі сід і дії — ті самі рядки (критерій 2)', () => {
    state.log.push(move('a1'), shot('a1', 's1', true, 3), turn(2, 'player'), move('s2'), shot('s2', 'a1', true, 2));
    const a = [...createBarkView(deps()).lines(state.log, 0, 5)];
    const b = [...createBarkView(deps()).lines(state.log, 0, 5)];
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
  });

  it('«Репліки» вимкнено — ні хмарки, ні рядка; тумблер пишеться в сховище (критерій 3)', () => {
    const v = createBarkView(deps());
    expect(v.enabled()).toBe(true);
    expect(v.toggle()).toBe(false);
    expect(saved).toBe('0');
    state.log.push(shot('a1', 's1', true, 3));
    expect(v.lines(state.log, 0, 1).size).toBe(0);
    expect(box().classList.contains('hidden')).toBe(true);
    expect(createBarkView(deps()).enabled()).toBe(false);
    expect(BARKS_KEY).toBe('rubezh.settings.barks');
  });

  it('вимкнено, а потім увімкнено — бос, що вже з’явився, не з’являється вдруге (поява рахується завжди)', () => {
    state.units.push(unit('q', 'alien', { kind: 'queen', name: 'Матка' }));
    const v = createBarkView(deps());
    v.toggle();
    state.log.push(move('s1'));
    v.lines(state.log, 0, 1);
    v.toggle();
    state.log.push(move('s1'));
    expect(v.lines(state.log, 1, 2).size).toBe(0);
  });

  it('бос у полі зору — поява; поза полем зору — мовчить (критерій 2в)', () => {
    state.units.push(unit('q', 'alien', { kind: 'queen', name: 'Матка' }));
    let seen = false;
    const v = createBarkView(deps({ seen: (id) => id !== 'q' || seen }));
    state.log.push(move('s1'));
    expect(v.lines(state.log, 0, 1).size).toBe(0);
    seen = true;
    state.log.push(move('s1'));
    expect([...v.lines(state.log, 1, 2).values()]).toEqual(['Матка: «Діти мої, жеріть.»']);
  });

  it('«менше руху» — хмарка без анімації появи (критерій 4); мовець поза видом — лише рядок', () => {
    state.log.push(shot('a1', 's1', true, 3));
    createBarkView(deps({ calm: () => true })).lines(state.log, 0, 1);
    expect(box().classList.contains('hidden')).toBe(false);
    expect(box().classList.contains('bark-in')).toBe(false);
    document.body.innerHTML = '<div id="bbark" class="hidden"></div>';
    const out = createBarkView(deps({ place: () => null })).lines(state.log, 0, 1);
    expect(out.size).toBe(1);
    expect(box().classList.contains('hidden')).toBe(true);
  });

  it('кінець бою — репліка результату в рядку дії й та сама на картці (критерій 2д)', () => {
    state.units[2] = unit('a1', 'alien', { alive: false });
    state.log.push({ type: 'death', unitId: 'a1', killerId: 's1' }, shot('s1', 'a1', true, 9));
    const v = createBarkView(deps());
    const line = v.lines(state.log, 0, 2).get(1);
    expect(line).toMatch(/^Гарт: «/);
    expect(v.result(state, 'перемога')).toBe(line);
    v.toggle();
    expect(v.result(state, 'перемога')).toBeNull();
  });

  it('аудит PR #1033: поки грають кадри дії — хмарка чекає; бій закінчено — хмарок немає', () => {
    let busy = true;
    let over = false;
    state.log.push(shot('a1', 's1', true, 3));
    const v = createBarkView(deps({ busy: () => busy, over: () => over }));
    expect(v.lines(state.log, 0, 1).size).toBe(1);
    expect(box().classList.contains('hidden')).toBe(true);
    busy = false;
    timers.shift()!();
    expect(box().classList.contains('hidden')).toBe(false);
    over = true;
    timers.shift()!();
    expect(box().classList.contains('hidden')).toBe(true);
    expect(timers).toHaveLength(0);
  });

  it('аудит PR #1033: бос у тумані мовчить — ні хмарки, ні рядка (ADR-0006)', () => {
    state.units.push(unit('q', 'alien', { kind: 'queen', name: 'Матка', alive: false }));
    state.log.push({ type: 'death', unitId: 'q', killerId: 's1' }, { type: 'grenade', unitId: 's1', center: { x: 0, y: 0 }, hits: [] });
    expect(createBarkView(deps({ seen: (id) => id !== 'q' })).lines(state.log, 0, 2).size).toBe(0);
    expect([...createBarkView(deps()).lines(state.log, 0, 2).values()]).toEqual(['Матка: «…рій… замовк…»']);
  });

  it('мова en — рядок і хмарка англійською (критерій 9)', () => {
    setLang('en');
    state.log.push(shot('a1', 's1', true, 3));
    const line = createBarkView(deps()).lines(state.log, 0, 1).get(0);
    expect(line).toMatch(/^Гарт: “.+”$/);
    expect(line).not.toMatch(/[«»]/);
    expect(box().textContent).not.toMatch(/[Ѐ-ӿ]{3,}[.!]$/);
  });

  it('новий бій (інший журнал) — черга й хмарка скидаються', () => {
    state.log.push(shot('a1', 's1', true, 3));
    const v = createBarkView(deps());
    v.lines(state.log, 0, 1);
    expect(box().classList.contains('hidden')).toBe(false);
    v.lines([], 0, 0);
    expect(box().classList.contains('hidden')).toBe(true);
  });
});
