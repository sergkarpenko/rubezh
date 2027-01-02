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
import { makeDeathAnim, makeTracerAnim, type Anim } from '../core/render-core';
import { createBattleUI, evacConfirmText, validHealTargets, type BattleDeps, type BattleUIState } from './battle';
import { alienTurnSummary, resultCardHtml, type ResultCard } from './battle-feedback';
import { unitNameText } from './core-names';
import { itemEffect } from './effects';
import { setLang, type Lang } from './i18n';
import { enemyMenuHtml, enemyMenuView } from './enemy-menu';
import { createFullBattle, fullLimits, toggleWhole } from './full-battle';
import { createInput, type InputDeps } from './input';
import { battleEventText, createJournal } from './journal';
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
// погоджені тексти (p91-1/texts.md, картка К8) — дослівно
const RESULT = [
  ['«Борсук» уцілів — на складі', '«Борсука» втрачено'],
  ['Badger intact — in storage', 'Badger lost'],
  ['Dachs intakt — im Lager', 'Dachs verloren'],
];
const JOURNAL = [
  ['⛭ «Борсука» знищено в (3, 4)', '⛭ «Борсук» вийшов із поля — вернеться на склад'],
  ['⛭ The Badger is destroyed at (3, 4)', '⛭ The Badger leaves the field — back to storage'],
  ['⛭ Der Dachs ist bei (3, 4) zerstört', '⛭ Der Dachs verlässt das Feld — zurück ins Lager'],
];
const SEAT = [
  [
    '«Борсук» їде в бій. Тап — лишити на складі.',
    '«Борсук» лишається на складі. Тап — узяти в бій.',
    '«Борсук» у цей бій не їде: лише місії зонда й інциденти.',
  ],
  [
    'The Badger rides out. Tap to leave it in storage.',
    'The Badger stays in storage. Tap to take it along.',
    'The Badger sits this one out: probe missions and incidents only.',
  ],
  [
    'Der Dachs fährt mit. Tippen — im Lager lassen.',
    'Der Dachs bleibt im Lager. Tippen — mitnehmen.',
    'Der Dachs bleibt hier im Lager: nur Sondeneinsätze und Zwischenfälle.',
  ],
];
const dom = (html: string): HTMLElement => {
  const box = document.createElement('div');
  box.innerHTML = html;
  return box;
};

// канва, що пам'ятає виклики: колеса «Борсука» — кола радіуса 5,5, дуло — початок лінії трасера
let drawn: unknown[][] = [];
const noopCtx = new Proxy(
  {},
  {
    get: (_t, p) =>
      p === 'canvas'
        ? undefined
        : (...args: unknown[]) => {
            drawn.push([p, ...args]);
            return args.join(',');
          },
    set: () => true,
  }
) as unknown as CanvasRenderingContext2D;
const wheels = (): number => drawn.filter((c) => c[0] === 'arc' && c[3] === 5.5).length;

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
  const anims: Anim[] = [];
  const deps: BattleDeps = {
    getParty: () => party,
    journal,
    drainBattle: vi.fn(),
    resetBattleLog: vi.fn(),
    renderAll: vi.fn(),
    anim: { active: () => anims[0] ?? null, now: 1, push: vi.fn(), cancel: vi.fn(), queued: () => anims },
    hasRaf: () => false,
    stopAuto: vi.fn(),
    autoBusy: () => false,
    cancelGeoAnim: vi.fn(),
    ambient: { paintBattle: vi.fn() },
  };
  const battle = createBattleUI(ui, deps);
  const confirmLastEvac = vi.fn<InputDeps['confirmLastEvac']>();
  const input = createInput(ui, battle, { renderAll: vi.fn(), autoBusy: () => false, confirmLastEvac, overlayOpen: () => false });
  return { party, ui, battle, input, journal, confirmLastEvac, anims };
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

  it('підказки плитки й підпис — трьома мовами дослівно', () => {
    const squad = party.roster.soldiers.slice(0, 1);
    const part = (robot: 'on' | 'off' | 'no', id: string): HTMLElement =>
      dom(loadoutHtml(party, squad, null, { robot })).querySelector<HTMLElement>('#' + id)!;
    expect(inLangs(() => (['on', 'off', 'no'] as const).map((x) => part(x, pickId('robot')).title))).toEqual(SEAT);
    expect(inLangs(() => /3 \+ [«»A-Za-zА-яіїє]+/.exec(part('on', 'lo-pick-cap').textContent)?.[0])).toEqual([
      '3 + «Борсук»',
      '3 + Badger',
      '3 + Dachs',
    ]);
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
    expect(inLangs(() => [card('stock'), card('lost')])).toEqual(RESULT);
  });
});

describe('«Борсук» у кадрі бою (п. 35)', () => {
  const frame = (f: Fixture): void => {
    drawn = [];
    f.battle.renderBattle();
  };

  it('на полі — своєю фігурою, і до кадру загибелі — теж; без робота коліс немає', () => {
    const f = fight();
    frame(f);
    expect(wheels()).toBe(3);
    f.robot.alive = false;
    f.robot.hp = 0;
    frame(f);
    expect(wheels()).toBe(0);
    f.anims.push(makeTracerAnim('alien', { x: 0, y: 0 }, f.robot.pos, true), makeDeathAnim(f.robot));
    frame(f);
    expect(wheels()).toBe(3);
  });

  it('вибрано — видно зону ходу; звичайна турель її не має', () => {
    const f = fight();
    frame(f);
    const withZone = drawn.length;
    f.robot.ap = 0;
    frame(f);
    expect(drawn.length).toBeLessThan(withZone);
  });

  it('постріл — з дула робота, а не турелі', () => {
    const f = fight();
    const shot = makeTracerAnim('player', f.robot.pos, { x: f.robot.pos.x - 6, y: f.robot.pos.y }, true);
    shot.shooterId = f.robot.id;
    f.anims.push(shot);
    const from = (): boolean => {
      frame(f);
      return drawn.some((c) => c[0] === 'moveTo' && c[2] === f.robot.pos.y * 48 + 24 - 12);
    };
    expect(from()).toBe(true);
    delete f.robot.robot;
    expect(from()).toBe(false);
  });

  it('бій на весь екран відкривається на вибраному роботі; нерухома турель місця поля не задає', () => {
    const f = fight();
    f.robot.pos = { x: 18, y: 10 };
    for (const u of f.pals) u.pos = { x: 1, y: 10 };
    const centre = (): number => {
      const limits = fullLimits(480, 960, 1, { width: 960, height: 960 }, { left: 0, top: 0, right: 0, bottom: 0 });
      const ui = { mission: f.ui.mission, selectedId: f.robot.id, limits, view: { s: limits.min, ox: 0, oy: 0 } };
      toggleWhole(Object.assign(document.createElement('canvas'), { width: 480, height: 960 }), ui);
      return ui.view.ox;
    };
    const onRobot = centre();
    delete f.robot.robot;
    expect(centre()).not.toBe(onRobot);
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

  it('телефон на весь екран: тап крізь місце схованої плитки йде в поле, а не каже «без гранат»', () => {
    makeFixture();
    document.body.insertAdjacentHTML('beforeend', '<button id="btn-bfull"></button><button id="btn-end"></button>');
    const bar = document.getElementById('btoolbar')!;
    bar.innerHTML = '<button disabled aria-label="Граната"><span class="tb-why">без гранат</span></button>';
    const tile = bar.firstElementChild as HTMLElement;
    tile.getBoundingClientRect = () => new DOMRect(0, 0, 50, 46);
    const [say, field] = [vi.fn(), vi.fn()];
    createFullBattle({ onChange: () => {}, say });
    document.getElementById('battle')!.addEventListener('click', (ev) => field(ev.clientX, ev.clientY));
    const tap = (): boolean => bar.dispatchEvent(new MouseEvent('click', { clientX: 20, clientY: 30 }));
    tap();
    expect([say.mock.calls.length, field.mock.calls.length]).toEqual([1, 0]);
    tile.style.visibility = 'hidden';
    tap();
    expect(say).toHaveBeenCalledTimes(1);
    expect(field).toHaveBeenCalledExactlyOnceWith(20, 30);
  });

  it('меню на ворогові — без гранати; підказка вибраного — слова з картки', () => {
    const f = fight();
    const foe = f.st.units.find((u) => u.side === 'alien')!;
    const menu = (u: Unit): string => enemyMenuHtml(enemyMenuView(f.st, foe, u));
    expect(menu(f.pals[0])).toContain('Граната');
    expect(menu(f.robot)).not.toContain('Граната');
    expect(menu(f.robot)).toContain('Швидкий');
    const hint = (): string => {
      f.input.squadCardClick(f.robot.id);
      return info();
    };
    expect(inLangs(hint)).toEqual([
      'Борсук: HP 12/12 · AP 10/10. Клікніть клітинку — рух, або кнопку пострілу.',
      'Badger: HP 12/12 · AP 10/10. Click a cell to move, or a shot button.',
      'Dachs: HP 12/12 · AP 10/10. Feld klicken — Bewegung, oder Schusstaste.',
    ]);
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
    const g = makeFixture();
    g.party.campaign.incidents.list = [{ id: 'i1', type: 'порятунок', region: 'south', pos: { x: 8, y: 7 }, spawnedAt: 0, expiresAt: 720 }];
    g.battle.launchIncident('i1');
    const saved = g.ui.mission!.state;
    saved.units.push(makeRobot({ x: 1, y: 1 }));
    expect(evacConfirmText(saved, 'порятунок', 'Гарт')).toContain(tail);
    saved.evacuated = saved.units.filter((u) => u.civilian); // цивільних виведено — теж перемога
    expect(evacConfirmText(saved, 'порятунок', 'Гарт')).not.toContain('Борсук');
    const end = (robot: boolean): string => evacConfirmText(st(robot), undefined, 'Гарт');
    expect(inLangs(() => end(true).slice(end(false).length))).toEqual([
      tail,
      ' The Badger will stay on the field and be lost.',
      ' Der Dachs bleibt auf dem Feld und geht verloren.',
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
    expect([card(st).classList.contains('sq-robot'), card(st).classList.contains('sq-turret')]).toEqual([true, false]); // турельна — без AP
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
    expect(inLangs(() => [line(down)!.text, line(out)!.text])).toEqual(JOURNAL);
    setLang('uk');
    expect(line({ type: 'evac_unit', unitId: 's1' })!.text).toContain('s1');
    expect(line({ type: 'death', unitId: 's1' })!.text).not.toContain('Борсук');
  });

  it('журнал бою бере клітинку з поля', () => {
    document.body.innerHTML = '<div id="journal"><ul id="log"></ul></div>';
    createJournal({
      geoLog: () => [],
      econLog: () => [],
      battleLog: () => [{ type: 'death', unitId: 'robot', killerId: 'a1' }],
      researchLog: () => [],
      workshopLog: () => [],
      unitName: (id) => id,
      onGeoEvent: vi.fn(),
      party: () => createParty(42),
      robotAt: () => ({ x: 7, y: 9 }),
    }).drainBattle();
    expect(document.getElementById('log')!.textContent).toContain('«Борсука» знищено в (7, 9)');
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
