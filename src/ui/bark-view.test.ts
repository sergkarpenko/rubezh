// @vitest-environment jsdom
// п61.3 (Т.595, ADR-0318 п. 1, 4–7; критерії 1, 2, 2а, 2е, 3, 4): межі дій у журналі бою, місце хмарки в межах поля,
// показ хмарки й рядків реплік, тумблер «Репліки» і репліка картки результату.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameEvent, GameState, Unit } from '../core/combat';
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

  it('новий бій (інший журнал) — черга й хмарка скидаються', () => {
    state.log.push(shot('a1', 's1', true, 3));
    const v = createBarkView(deps());
    v.lines(state.log, 0, 1);
    expect(box().classList.contains('hidden')).toBe(false);
    v.lines([], 0, 0);
    expect(box().classList.contains('hidden')).toBe(true);
  });
});
