// @vitest-environment jsdom
// src/ui/robot-p91-3.test.ts
// п91.3 (Т.849; ADR-0381 п. 16–17, 20–25, 28, 31, 35; EARS 2, 3, 5, 6, 8, 11, 17, 21): «Борсук» в інтерфейсі — вікно перед
// вильотом, «Кузня», бій, смуга загону, журнал, підсумки, «Як грати», тексти трьома мовами. Фігура — render.kinds.test.ts.
// Перемикач ROBOT_IN_PLAY тут підмінено: до кроку бота й балансу гра тримає його вимкненим (robot.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { makeUnit, type GameState, type Unit, type Vec2 } from '../core/combat';
import { advanceTime, missionTargets } from '../core/geo';
import { objectiveOf } from '../core/objective';
import { ROBOT_ID, makeRobot } from '../core/robot';
import { createParty, type Party } from '../core/save';
import { initPixelSprites } from '../render';
import { createBattleUI, evacConfirmText, validHealTargets, type BattleDeps, type BattleUIState } from './battle';
import { alienTurnSummary, resultCardHtml, type ResultCard } from './battle-feedback';
import { unitNameText } from './core-names';
import { itemEffect } from './effects';
import { setLang, type Lang } from './i18n';
import { createInput, type InputDeps } from './input';
import { battleEventText } from './journal';
import { createLoadout, loadoutHtml, pickId, type BriefTarget, type LoadoutDeps } from './loadout';
import { portraitHtml } from './portrait';
import { squadCards, squadOrder, squadStripHtml } from './squad-strip';
import { createToolbar } from './toolbar';
import { WORKSHOP_UI_ITEMS } from './workshop-panel';

const sw = vi.hoisted(() => ({ on: false }));
vi.mock('../core/robot', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../core/robot')>()),
  get ROBOT_IN_PLAY() {
    return sw.on;
  },
}));

afterEach(() => {
  sw.on = false;
  setLang('uk');
});

const LANG: readonly Lang[] = ['uk', 'en', 'de'];
const inLangs = <T>(f: () => T): T[] =>
  LANG.map((l) => {
    setLang(l);
    return f();
  });
const dom = (html: string): HTMLElement => {
  const box = document.createElement('div');
  box.innerHTML = html;
  return box;
};

const noopCtx = new Proxy(
  {},
  { get: (_t, p) => (p === 'canvas' ? undefined : (...args: unknown[]) => args.join(',')), set: () => true }
) as unknown as CanvasRenderingContext2D;

function makeFixture() {
  document.body.innerHTML = `<div id="bctx"><b id="bctx-kind"></b><b id="bctx-turn"></b><span id="bctx-relay" class="hidden"></span></div>
    <div id="bsquad"></div><div id="benemy" class="hidden"></div><div id="bresult"></div>
    <canvas id="battle" width="960" height="960"></canvas><div id="binfo"></div><div id="bturn" class="hidden"></div><div id="btoolbar"></div>`;
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown; getBoundingClientRect: unknown };
  proto.getContext = () => noopCtx;
  proto.getBoundingClientRect = () => ({ left: 0, top: 0, width: 960, height: 960 });
  initPixelSprites((width, height) => ({ width, height, getContext: () => noopCtx }));
  createToolbar(document.getElementById('btoolbar')!, { onAction: () => {} });
  const party: Party = createParty(42);
  const ui: BattleUIState = {
    mission: null,
    battleResult: null,
    selectedId: null,
    fireMode: null,
    itemMode: null,
    hoverPath: null,
    hoverAp: 0,
    tapCell: null,
    aimCell: null,
    menuId: null,
    view: { s: 1, ox: 0, oy: 0 },
  };
  const journal = vi.fn();
  const deps: BattleDeps = {
    getParty: () => party,
    journal,
    drainBattle: vi.fn(),
    resetBattleLog: vi.fn(),
    renderAll: vi.fn(),
    anim: { active: () => null, now: 0, push: vi.fn(), cancel: vi.fn(), queued: () => [] },
    hasRaf: () => false,
    stopAuto: vi.fn(),
    autoBusy: () => false,
    cancelGeoAnim: vi.fn(),
    ambient: { paintBattle: vi.fn() },
  };
  const battle = createBattleUI(ui, deps);
  const confirmLastEvac = vi.fn<InputDeps['confirmLastEvac']>();
  const input = createInput(ui, battle, { renderAll: vi.fn(), autoBusy: () => false, confirmLastEvac, overlayOpen: () => false });
  return { party, ui, battle, input, journal, confirmLastEvac };
}
type Fixture = ReturnType<typeof makeFixture>;

function probe(f: Fixture): string {
  for (let i = 0; i < 3000 && missionTargets(f.party.geo).length === 0; i++) advanceTime(f.party.geo, 1);
  return missionTargets(f.party.geo)[0]!.id;
}
// бій із роботом: вибрано «Борсука»
function fight(): Fixture & { st: GameState; robot: Unit; pals: Unit[] } {
  const f = makeFixture();
  f.party.workshop.store.robot = 1;
  f.battle.launch(probe(f), true);
  const st = f.ui.mission!.state;
  const robot = st.units.find((u) => u.robot)!;
  f.ui.selectedId = robot.id;
  f.battle.renderBattle();
  return { ...f, st, robot, pals: st.units.filter((u) => u.side === 'player' && !u.robot) };
}
const info = (): string => document.getElementById('binfo')!.textContent!;
const at = (c: Vec2): MouseEvent => ({ clientX: c.x * 48 + 24, clientY: c.y * 48 + 24 }) as MouseEvent;
const key = (f: Fixture, k: string): void => f.input.onKeyDown(new KeyboardEvent('keydown', { code: 'Key' + k, key: k.toLowerCase() }));
const freeBeside = (st: GameState, p: Vec2): Vec2 =>
  [
    { x: p.x + 1, y: p.y },
    { x: p.x - 1, y: p.y },
    { x: p.x, y: p.y + 1 },
    { x: p.x, y: p.y - 1 },
  ].find(
    (c) =>
      c.x >= 0 && c.y >= 0 && !st.map.blocked.has(c.x + ',' + c.y) && !st.units.some((u) => u.alive && u.pos.x === c.x && u.pos.y === c.y)
  )!;

describe('вікно перед вильотом (ADR-0381 п. 16–17)', () => {
  const PROBE: BriefTarget = { kind: 'probe', probeId: 'x' };
  let party: Party;
  let deps: LoadoutDeps;
  const tile = (): HTMLButtonElement => document.getElementById(pickId('robot')) as HTMLButtonElement;
  const cap = (): string => document.getElementById('lo-pick-cap')!.textContent!;
  beforeEach(() => {
    document.body.innerHTML = '<section class="hidden" id="loadout-dialog"></section>';
    party = createParty(42);
    party.workshop.store.robot = 1;
    deps = {
      box: document.getElementById('loadout-dialog')!,
      getParty: () => party,
      journal: vi.fn(),
      renderAll: vi.fn(),
      openProfile: vi.fn(),
      closed: vi.fn(),
      openForge: vi.fn(),
    };
  });

  it('на складі порожньо — плитки немає, вікно таке саме, як без робота, і висадка — без нього', () => {
    party.workshop.store.robot = 0;
    const go = vi.fn();
    createLoadout(deps).open(go, PROBE);
    expect(tile()).toBeNull();
    expect(cap()).not.toContain('Борсук');
    document.getElementById('btn-deploy')!.click();
    expect(go).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('зонд та інцидент: типово їде; тап лишає на складі й бере знову; нове вікно — знову типово; склад чіпає лише бій', () => {
    const go = vi.fn();
    const lo = createLoadout(deps);
    lo.open(go, PROBE);
    const plain = cap().replace(' + «Борсук»', '');
    expect([tile().getAttribute('aria-pressed'), tile().disabled, tile().textContent]).toEqual(['true', false, 'Борсук✓']);
    expect(tile().title).toBe('«Борсук» їде в бій. Тап — лишити на складі.');
    expect(cap()).toContain('3 / 3 + «Борсук»');
    tile().click();
    expect([tile().getAttribute('aria-pressed'), tile().textContent, cap()]).toEqual(['false', 'Борсук', plain]);
    expect(tile().title).toBe('«Борсук» лишається на складі. Тап — узяти в бій.');
    document.getElementById('btn-deploy')!.click();
    expect(go).toHaveBeenLastCalledWith(false);
    party.campaign.incidents.list = [{ id: 'i1', type: 'якір', region: 'south', pos: { x: 8, y: 7 }, spawnedAt: 0, expiresAt: 720 }];
    lo.open(go, { kind: 'incident', incidentId: 'i1' });
    expect(tile().getAttribute('aria-pressed')).toBe('true');
    tile().click();
    tile().click();
    document.getElementById('btn-deploy')!.click();
    expect(go).toHaveBeenLastCalledWith(true);
    expect(party.workshop.store.robot).toBe(1);
  });

  it('інша місія — плитка сіра з поясненням, висадка без робота', () => {
    const go = vi.fn();
    const lo = createLoadout(deps);
    for (const target of [{ kind: 'gate' }, { kind: 'heart' }, { kind: 'seal', region: 'south' }] as const) {
      lo.open(go, target);
      expect([tile().disabled, tile().getAttribute('aria-pressed'), tile().title]).toEqual([
        true,
        'false',
        '«Борсук» у цей бій не їде: лише місії зонда й інциденти.',
      ]);
      expect(cap()).not.toContain('Борсук');
      document.getElementById('btn-deploy')!.click();
      expect(go).toHaveBeenLastCalledWith(false);
    }
  });

  it('стоїть одразу за обраними бійцями, перед запасними', () => {
    const ids = (html: string): string[] => [...dom(html).querySelectorAll('.lo-pick')].map((b) => b.id);
    const squad = party.roster.soldiers.slice(0, 2);
    expect(ids(loadoutHtml(party, squad, null, { robot: 'on' })).indexOf(pickId('robot'))).toBe(2);
    expect(ids(loadoutHtml(party, [], null, { robot: 'on' }))[0]).toBe(pickId('robot'));
    expect(ids(loadoutHtml(party, squad))).not.toContain(pickId('robot'));
  });
});

describe('запуск і кінець бою (п. 16, 25, 31)', () => {
  it('зонд: робот — у бою й не на складі; без нього — бій і склад як були', () => {
    const f = fight();
    expect([f.st.units.filter((u) => u.robot).length, f.party.workshop.store.robot]).toEqual([1, 0]);
    const g = makeFixture();
    g.party.workshop.store.robot = 1;
    g.battle.launch(probe(g));
    expect([g.ui.mission!.state.units.some((u) => u.robot), g.party.workshop.store.robot]).toEqual([false, 1]);
  });

  it('інцидент: робот їде; місії не сталося — склад цілий', () => {
    const f = makeFixture();
    f.party.workshop.store.robot = 1;
    f.battle.launch('немає', true);
    f.battle.launchIncident('немає', 'премія', true);
    expect([f.ui.mission, f.party.workshop.store.robot]).toEqual([null, 1]);
    f.party.campaign.incidents.list = [{ id: 'i1', type: 'якір', region: 'south', pos: { x: 8, y: 7 }, spawnedAt: 0, expiresAt: 720 }];
    f.battle.launchIncident('i1', 'премія', true);
    expect([f.ui.mission!.state.units.some((u) => u.robot), f.party.workshop.store.robot]).toEqual([true, 0]);
  });

  it('уцілів — рядок підсумку і склад; знищений — рядок підсумку й журналу; робота не було — жодного', () => {
    const end = (robot: boolean, alive: boolean): [string | undefined, boolean, number, boolean] => {
      const f = makeFixture();
      f.party.workshop.store.robot = 1;
      f.battle.launch(probe(f), robot);
      const units = f.ui.mission!.state.units;
      for (const u of units) if (u.side === 'alien' || (u.robot && !alive)) u.alive = false;
      f.battle.finish('перемога');
      const row = document.querySelector('#bresult .rrobot');
      const inLog = f.journal.mock.calls.some(([text, cls, cat]) => text === '«Борсука» втрачено' && cls === 'lose' && cat === 'battle');
      return [row?.textContent ?? undefined, row?.classList.contains('lose') === true, f.party.workshop.store.robot, inLog];
    };
    expect(end(true, true)).toEqual(['«Борсук» уцілів — на складі', false, 1, false]);
    expect(end(true, false)).toEqual(['«Борсука» втрачено', true, 0, true]);
    expect(end(false, true)).toEqual([undefined, false, 1, false]);
  });

  it('рядок підсумку — трьома мовами', () => {
    const card = (fate: 'stock' | 'lost') =>
      dom(
        resultCardHtml({
          banner: 'x',
          win: true,
          turns: 1,
          fighters: [],
          wounded: [],
          lost: [],
          robot: { fate, icon: '' },
        } as unknown as ResultCard)
      ).querySelector('.rrobot')!.textContent;
    expect(inLangs(() => card('lost'))).toEqual([
      '«Борсука» втрачено',
      expect.stringContaining('Badger'),
      expect.stringContaining('Dachs'),
    ]);
  });
});

describe('керування роботом (п. 20–25, 28)', () => {
  it('їде: наведення показує шлях і ціну, клік веде; звичайна турель — ні', () => {
    const f = fight();
    const to = freeBeside(f.st, f.robot.pos);
    f.input.battleCanvasHover(at(to));
    expect(f.ui.hoverPath).toEqual([to]);
    expect(info()).toContain('AP');
    const ap = f.robot.ap;
    f.input.battleCanvasClick(at(to));
    if (f.robot.pos.x !== to.x || f.robot.pos.y !== to.y) f.input.battleCanvasClick(at(to)); // дотик — другим тапом
    expect(f.robot.pos).toEqual(to);
    expect(f.robot.ap).toBeLessThan(ap);
    delete f.robot.robot;
    f.input.battleCanvasHover(at(freeBeside(f.st, to)));
    expect(f.ui.hoverPath).toBeNull();
  });

  it('плитки бійця сховано класом панелі, «Тактика» згортається; з бійцем — усе назад', () => {
    const f = fight();
    const bar = document.getElementById('btoolbar')!;
    expect(bar.classList.contains('tb-robot')).toBe(true);
    f.ui.tacticsOpen = true;
    f.battle.renderBattle();
    expect(f.ui.tacticsOpen).toBe(false);
    f.ui.selectedId = f.pals[0].id;
    f.battle.renderBattle();
    expect(bar.classList.contains('tb-robot')).toBe(false);
  });

  it('клавіші плиток бійця з роботом мовчать, дозор — працює', () => {
    const f = fight();
    const before = info();
    for (const k of 'MGSHDTBFXJR') key(f, k);
    expect([info(), f.ui.itemMode, f.ui.fireMode, f.ui.tacticsOpen === true]).toEqual([before, null, null, false]);
    const ap = f.robot.ap;
    key(f, 'O');
    expect(f.robot.ap).toBeLessThan(ap);
  });

  it('гель і «Польова допомога» по роботові — відмова своїм рядком, режим лишається; ціллю його не підсвічено', () => {
    const f = fight();
    const medic = f.pals[0];
    f.robot.pos = freeBeside(f.st, medic.pos);
    f.robot.hp = 5;
    expect(validHealTargets(f.st, medic)).toEqual([]);
    f.ui.selectedId = medic.id;
    f.ui.itemMode = 'medkit';
    f.input.battleCanvasClick(at(f.robot.pos));
    expect([info(), f.robot.hp]).toEqual(['✗ Гель «Борсука» не лагодить', 5]);
    f.ui.itemMode = 'aid';
    f.input.battleCanvasClick(at(f.robot.pos));
    expect([info(), f.robot.hp]).toEqual(['✗ На «Борсука» це не діє', 5]);
  });

  it('клавіша C: заряд «Диверсії» й уламок — не для робота', () => {
    for (const type of ['диверсія', 'уламок'] as const) {
      const f = makeFixture();
      f.party.workshop.store.robot = 1;
      f.party.campaign.incidents.list = [{ id: 'i1', type, region: 'south', pos: { x: 8, y: 7 }, spawnedAt: 0, expiresAt: 720 }];
      f.battle.launchIncident('i1', 'премія', true);
      expect(objectiveOf(f.ui.mission!.state, type === 'уламок' ? 'shard' : 'sabotage')).toBeDefined();
      f.ui.selectedId = ROBOT_ID;
      key(f, 'C');
      expect(info()).toBe('✗ «Борсук» мети бою не виконує');
    }
  });

  it('вихід: робот — без вікна й зі своїм рядком; останній боєць — з вікном, хоч робот на полі', () => {
    const f = fight();
    for (const u of f.pals.slice(1)) u.alive = false;
    const zone = f.st.evacZone!;
    f.robot.pos = { ...zone.find((c) => !f.st.units.some((u) => u.alive && u.pos.x === c.x && u.pos.y === c.y))! };
    f.pals[0].pos = { ...zone.find((c) => c.x !== f.robot.pos.x || c.y !== f.robot.pos.y)! };
    f.ui.selectedId = f.pals[0].id;
    f.input.evacuateSelected();
    expect(f.confirmLastEvac).toHaveBeenCalledTimes(1);
    f.ui.selectedId = f.robot.id;
    f.input.evacuateSelected();
    expect(f.confirmLastEvac).toHaveBeenCalledTimes(1);
    expect(f.st.robotOut?.id).toBe(ROBOT_ID);
    expect(info()).toBe('«Борсук» вийшов із поля — вернеться на склад');
  });

  it('боєць вийшов — робота в «лишилось» не рахують', () => {
    const f = fight();
    const [a] = f.pals;
    a.pos = { ...f.st.evacZone!.find((c) => !f.st.units.some((u) => u !== a && u.alive && u.pos.x === c.x && u.pos.y === c.y))! };
    f.ui.selectedId = a.id;
    f.input.evacuateSelected();
    expect(info()).toContain(String(f.pals.length - 1));
    expect(info()).not.toContain(String(f.pals.length));
  });

  it('вікно останнього бійця попереджає про робота лише там, де його справді буде втрачено', () => {
    const tail = ' «Борсук» лишиться на полі — його буде втрачено.';
    const st = (robot: boolean, more: object = {}): GameState =>
      ({ units: robot ? [makeRobot({ x: 1, y: 1 })] : [], evacuated: [], ...more }) as unknown as GameState;
    for (const incident of [undefined, 'якір'] as const) {
      const base = evacConfirmText(st(false), incident, 'Гарт');
      expect(evacConfirmText(st(true), incident, 'Гарт')).toBe(base + tail);
      const dead = st(true);
      dead.units[0].alive = false;
      expect(evacConfirmText(dead, incident, 'Гарт')).toBe(base);
    }
    const f = makeFixture();
    f.party.campaign.incidents.list = [{ id: 'i1', type: 'диверсія', region: 'south', pos: { x: 8, y: 7 }, spawnedAt: 0, expiresAt: 720 }];
    f.battle.launchIncident('i1');
    const won = f.ui.mission!.state;
    won.units.push(makeRobot({ x: 1, y: 1 }));
    expect(evacConfirmText(won, 'диверсія', 'Гарт')).toContain(tail);
    objectiveOf(won, 'sabotage')!.armedAt = 1; // заряди закладено: вихід останнього — перемога, робот вертається
    expect(evacConfirmText(won, 'диверсія', 'Гарт')).not.toContain('Борсук');
    expect(inLangs(() => evacConfirmText(st(true), undefined, 'Гарт')).map((s) => s.split('. ').at(-1))).toEqual([
      expect.stringContaining('«Борсук» лишиться'),
      expect.stringContaining('The Badger will stay'),
      expect.stringContaining('Der Dachs bleibt'),
    ]);
  });
});

describe('смуга загону, імена, журнал (п. 24, 35)', () => {
  const field = (): { st: GameState; robot: Unit } => {
    const robot = makeRobot({ x: 3, y: 4 });
    const pal = makeUnit({ id: 'p0', side: 'player', name: 'Гарт', pos: { x: 1, y: 1 } });
    return { robot, st: { units: [pal, robot], evacuated: [] } as unknown as GameState };
  };
  const card = (st: GameState): HTMLElement =>
    dom(squadStripHtml(squadCards(st, squadOrder(st), null))).querySelector('[data-unit="robot"]')!;

  it('картка — зі значком і класом, на своєму місці; знищений — «Знищено», а не «Загинув»; вийшов — картка лишається', () => {
    const { st, robot } = field();
    expect(card(st).classList.contains('sq-robot')).toBe(true);
    expect(card(st).querySelector('.robot-ico')).not.toBeNull();
    expect(card(st).getAttribute('aria-label')).toContain('Борсук');
    robot.alive = false;
    expect(inLangs(() => card(st).querySelector('.sq-st-txt')!.textContent!.trim())).toEqual(['Знищено', 'Destroyed', 'Zerstört']);
    setLang('uk');
    expect(card(st).getAttribute('aria-label')).toMatch(/Борсук.*: знищено$/);
    robot.alive = true;
    st.units.pop();
    st.robotOut = robot;
    expect(squadOrder(st)).toEqual(['p0', 'robot']);
    expect(card(st).classList.contains('evac')).toBe(true);
  });

  it('назва в бою — мовою гри', () => {
    expect(inLangs(() => unitNameText('Борсук'))).toEqual(['Борсук', 'Badger', 'Dachs']);
  });

  it('журнал: знищення — з клітинкою, вихід — на склад; бійців рядки ті самі', () => {
    const line = (e: object) => battleEventText(e as never, (id) => id, undefined, undefined, undefined, { x: 3, y: 4 });
    const down = { type: 'death', unitId: 'robot' };
    const out = { type: 'evac_unit', unitId: 'robot' };
    expect(line(down)).toEqual({ text: '⛭ «Борсука» знищено в (3, 4)', cls: 'lose' });
    expect(line(out)).toEqual({ text: '⛭ «Борсук» вийшов із поля — вернеться на склад', cls: '' });
    for (const e of [down, out])
      expect(inLangs(() => line(e)!.text)).toEqual([
        expect.stringContaining('Борсук'),
        expect.stringContaining('Badger'),
        expect.stringContaining('Dachs'),
      ]);
    setLang('uk');
    expect(line({ type: 'evac_unit', unitId: 's1' })!.text).toContain('s1');
    expect(line({ type: 'death', unitId: 's1' })!.text).not.toContain('Борсук');
  });

  it('підсумок ходу демонів: «Борсука» знищено', () => {
    const { st, robot } = field();
    robot.alive = false;
    robot.hp = 0;
    const events = [
      { type: 'shot', shooterId: 'a1', targetId: 'robot', mode: 'snap', hit: true, damage: 12 },
      { type: 'death', unitId: 'robot' },
    ] as never;
    const dead = (): string => alienTurnSummary(events, st.units, new Set()).dead[0].line;
    expect(inLangs(dead)).toEqual(['✝ «Борсука» знищено', '✝ The Badger was destroyed', '✝ Der Dachs wurde zerstört']);
  });
});

describe('«Кузня», «Як грати», значок (п. 35, 37; EARS 2)', () => {
  const load = async (on: boolean) => {
    vi.resetModules();
    sw.on = on;
    const panel = await import('./workshop-panel');
    const { createHelp } = await import('./help');
    document.body.innerHTML = htmlRaw.replace(/^[\s\S]*<body[^>]*>|<\/body>[\s\S]*$/g, '');
    createHelp({} as never);
    return { panel, growth: document.getElementById('help-growth')!.textContent! };
  };

  it('вимкнено — ні плитки, ні пункту довідки; увімкнено — десята плитка «Спорядження» й один пункт', async () => {
    expect(WORKSHOP_UI_ITEMS).not.toContain('robot');
    const off = await load(false);
    expect(off.panel.WORKSHOP_UI_ITEMS).not.toContain('robot');
    expect(off.growth).not.toContain('Борсук');
    const on = await load(true);
    expect(on.panel.WORKSHOP_UI_ITEMS.filter((id) => id !== 'robot')).toEqual(off.panel.WORKSHOP_UI_ITEMS);
    const gear = on.panel.FORGE_GROUPS[0].ids;
    expect([gear.indexOf('robot'), gear.length]).toEqual([9, 10]);
    expect(on.growth.split('«Борсук»')).toHaveLength(2);
    const party = createParty(42);
    party.workshop.store.robot = 2;
    const html = on.panel.forgeCardHtml(party, { ...on.panel.newForgeCardState(), pick: 'robot' }, false, '');
    expect(dom(html).querySelector('.rc-stock')!.textContent).toBe('На складі: 2 · на місії зонда й інциденти');
    expect(dom(html).querySelector('[data-item="robot"] .robot-ico')).not.toBeNull();
  });

  it('ефект — трьома мовами; портрет — значок у кільці, не обличчя', () => {
    const fx = inLangs(() => itemEffect('robot'));
    expect(fx[0]).toBe('їде на місії зонда й інциденти, один на бій');
    expect(new Set(fx).size).toBe(3);
    const face = dom(portraitHtml(ROBOT_ID, 32));
    expect(face.querySelector('.robot-ico')).not.toBeNull();
    expect(face.querySelector('.pt')).toBeNull();
    expect(dom(portraitHtml('s1', 32)).querySelector('.robot-ico')).toBeNull();
  });
});
