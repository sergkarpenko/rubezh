// @vitest-environment jsdom
// п29.10 (ADR-0244; рішення власника «Плитка зброї + «Тактика»»): дії бою другої половини Фази 29 на сторінці —
// плитка важкої зброї («Снаряд N» / «Струмінь»), картка «Тактика» («Шашка», «Глушник»), клавіші H / D / J,
// тап-тап епіцентру снаряда й шашки, напрямок струменя, хмара й значок заглушеного на канві, щаблі тулбара.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { advanceTime, missionTargets } from '../core/geo';
import { JAM_AP_COST, SMOKE_AP_COST, distance, hasTerrainLine, isBlocked, isLow, jetCells, sideSees, type Unit } from '../core/combat';
import { WEAPONS } from '../core/weapons';
import { makeEnemy } from '../core/enemies';
import type { Anim } from '../core/render-core';
import { createParty, type Party } from '../core/save';
import { initPixelSprites } from '../render';
import { createBattleUI, heavyTileView, jetDir, tacticReason, type BattleDeps, type BattleUIState } from './battle';
import { createInput } from './input';
import { createToolbar } from './toolbar';

const ops: string[] = [];
const ctx = new Proxy(
  {},
  {
    get: (_t, p) => {
      if (p === 'canvas') return undefined;
      return (...args: unknown[]) => {
        ops.push(String(p) + '(' + args.map((a) => String(a)).join(',') + ')');
      };
    },
    set: (_t, p, v) => {
      ops.push(String(p) + '=' + String(v));
      return true;
    },
  }
) as unknown as CanvasRenderingContext2D;

function setupDom(): void {
  document.body.innerHTML = `
    <div id="bctx"><b id="bctx-kind">—</b><b id="bctx-time">—</b><b id="bctx-turn">—</b></div>
    <div id="bsquad"></div><div id="benemy" class="hidden"></div><div id="bresult"></div>
    <canvas id="battle" width="960" height="960"></canvas>
    <div id="binfo">—</div><div id="bturn" class="hidden"></div>
    <div id="btoolbar"></div>`;
  createToolbar(document.getElementById('btoolbar')!, { onAction: () => {} });
  const proto = HTMLCanvasElement.prototype as unknown as {
    getContext: () => CanvasRenderingContext2D;
    getBoundingClientRect: (this: HTMLCanvasElement) => DOMRect;
  };
  proto.getContext = () => ctx;
  proto.getBoundingClientRect = function (this: HTMLCanvasElement): DOMRect {
    return {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: this.width,
      height: this.height,
      right: this.width,
      bottom: this.height,
      toJSON: () => '',
    } as DOMRect;
  };
}

interface Fixture {
  party: Party;
  ui: BattleUIState;
  battle: ReturnType<typeof createBattleUI>;
  input: ReturnType<typeof createInput>;
  pushed: Anim[];
  binfo(): string;
}

function makeFixture(): Fixture {
  const party = createParty(42);
  const ui: BattleUIState = {
    mission: null,
    battleResult: null,
    selectedId: null,
    fireMode: null,
    hoverPath: null,
    hoverAp: 0,
    tapCell: null,
    aimCell: null,
    menuId: null,
    view: { s: 1, ox: 0, oy: 0 },
    itemMode: null,
  };
  const pushed: Anim[] = [];
  const deps: BattleDeps = {
    getParty: () => party,
    journal: vi.fn(),
    drainBattle: vi.fn(),
    resetBattleLog: vi.fn(),
    renderAll: vi.fn(),
    anim: { active: () => null, now: 0, push: (a: Anim[]) => void pushed.push(...a), cancel: vi.fn(), queued: () => [] },
    hasRaf: () => true, // черга анімацій пишеться (push) — кадри нових дій видно в тестах
    stopAuto: vi.fn(),
    autoBusy: () => false,
    cancelGeoAnim: vi.fn(),
    ambient: { paintBattle: vi.fn() },
  };
  const battle = createBattleUI(ui, deps);
  const input = createInput(ui, battle, {
    renderAll: () => battle.renderBattle(),
    autoBusy: () => false,
    confirmLastEvac: vi.fn(),
    overlayOpen: () => false,
  });
  for (let i = 0; i < 3000 && missionTargets(party.geo).length === 0; i++) advanceTime(party.geo, 1);
  battle.launch(missionTargets(party.geo)[0]!.id);
  return { party, ui, battle, input, pushed, binfo: () => document.getElementById('binfo')!.textContent ?? '' };
}

const click = (f: Fixture, c: { x: number; y: number }): void =>
  f.input.battleCanvasClick({ clientX: c.x * 48 + 24, clientY: c.y * 48 + 24 } as MouseEvent);
const btn = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;
const key = (f: Fixture, code: string): void => f.input.onKeyDown({ code, key: code } as KeyboardEvent);

// Порожня клітинка з лінією рельєфу в межах range від бійця (і видима стороні, якщо see)
function freeCell(f: Fixture, u: Unit, range: number, see = false): { x: number; y: number } {
  const st = f.ui.mission!.state;
  for (let r = 2; r <= range; r++)
    for (let dx = -r; dx <= r; dx++)
      for (let dy = -r; dy <= r; dy++) {
        const c = { x: u.pos.x + dx, y: u.pos.y + dy };
        if (c.x < 0 || c.y < 0 || c.x >= st.map.width || c.y >= st.map.height) continue;
        if (distance(u.pos, c) !== r || st.units.some((x) => x.alive && x.pos.x === c.x && x.pos.y === c.y)) continue;
        if (isBlocked(st.map, c) || isLow(st.map, c) || !hasTerrainLine(st, u.pos, c)) continue;
        if (see && !sideSees(st, 'player', c)) continue;
        return c;
      }
  throw new Error('немає вільної клітинки');
}

beforeEach(() => {
  setupDom();
  ops.length = 0;
  initPixelSprites((w, h) => ({ width: w, height: h, getContext: () => ctx }));
});

describe('п29.10: вигляд плитки важкої зброї й причини «Тактики» (чисті функції)', () => {
  it('heavyTileView: «Грім» — «Снаряд N» і ціна, скінчились / мало AP; «Гейзер» — «Струмінь»; інша зброя — «немає в зброї»', () => {
    const f = makeFixture();
    const u = f.ui.mission!.state.units.find((x) => x.side === 'player')!;
    expect(heavyTileView(undefined)).toMatchObject({ label: 'Снаряд', icon: 'shell', ap: null, reason: null });
    expect(heavyTileView(u).reason).toBe('немає в зброї');
    u.weapon = { ...WEAPONS.launcher };
    const l = WEAPONS.launcher.launcher!;
    expect(heavyTileView(u)).toMatchObject({ label: 'Снаряд ' + l.ammo, icon: 'shell', ap: l.apCost, reason: null });
    expect(heavyTileView(u).hint).toContain('лишилось ' + l.ammo);
    u.shells = l.ammo;
    expect(heavyTileView(u)).toMatchObject({ label: 'Снаряд 0', reason: 'скінчились' });
    u.shells = 0;
    u.ap = l.apCost - 1;
    expect(heavyTileView(u).reason).toBe('мало AP');
    u.weapon = { ...WEAPONS.jet };
    u.ap = 10;
    expect(heavyTileView(u)).toMatchObject({ label: 'Струмінь', icon: 'jet', ap: WEAPONS.jet.jet!.apCost, reason: null });
    expect(heavyTileView(u).hint).toContain(WEAPONS.jet.damage.join('–'));
    u.ap = 0;
    expect(heavyTileView(u).reason).toBe('мало AP');
  });

  it('tacticReason: без предмета, витрачено, мало AP; jetDir — знак різниці, та сама клітинка — null', () => {
    const f = makeFixture();
    const st = f.ui.mission!.state;
    const u = st.units.find((x) => x.side === 'player')!;
    expect(tacticReason(st, undefined, 'smoke')).toBeNull();
    expect(tacticReason(st, u, 'smoke')).toBe('без шашки');
    expect(tacticReason(st, u, 'jammer')).toBe('без глушника');
    st.items = { [u.id]: { medkit: false, grenade: false, smoke: true, jammer: false } };
    expect(tacticReason(st, u, 'smoke')).toBeNull();
    expect(tacticReason(st, u, 'jammer')).toBe('витрачено');
    u.ap = SMOKE_AP_COST - 1;
    expect(tacticReason(st, u, 'smoke')).toBe('мало AP');
    expect(jetDir({ x: 3, y: 3 }, { x: 7, y: 1 })).toEqual({ x: 1, y: -1 });
    expect(jetDir({ x: 3, y: 3 }, { x: 3, y: 3 })).toBeNull();
  });
});

describe('п29.10: плитки «Снаряд» / «Тактика» і картка на сторінці бою', () => {
  it('без важкої зброї й тактичних витратників плиток не видно; з ними — видно, підпис і ціна за вибраним', () => {
    const f = makeFixture();
    f.battle.renderBattle();
    expect(btn('btn-heavy').hidden).toBe(true);
    expect(btn('btn-tactics').hidden).toBe(true);
    expect(document.getElementById('btoolbar')!.classList.contains('tb-many')).toBe(false);
    const st = f.ui.mission!.state;
    const [a, b] = st.units.filter((x) => x.side === 'player');
    a.weapon = { ...WEAPONS.launcher };
    b.weapon = { ...WEAPONS.jet };
    st.items = { [a.id]: { medkit: false, grenade: false, smoke: true }, [b.id]: { medkit: false, grenade: false, jammer: true } };
    f.ui.selectedId = a.id;
    f.battle.renderBattle();
    expect(btn('btn-heavy').hidden).toBe(false);
    expect(btn('btn-heavy').getAttribute('aria-label')).toBe('Снаряд 3');
    expect(btn('btn-heavy').querySelector('.tb-ap')!.textContent).toBe(WEAPONS.launcher.launcher!.apCost + ' AP');
    expect(btn('btn-tactics').hidden).toBe(false);
    expect(document.getElementById('btoolbar')!.classList.contains('tb-many')).toBe(true); // 13 видимих
    expect(document.getElementById('btoolbar')!.classList.contains('tb-14')).toBe(false); // п31.4: щабель планшета — лише 14
    st.items[a.id].stim = true; // + «Стимул» — 14 видимих
    f.battle.renderBattle();
    expect(document.getElementById('btoolbar')!.classList.contains('tb-14')).toBe(true);
    delete st.items[a.id].stim;
    f.battle.renderBattle();
    expect(document.getElementById('btoolbar')!.classList.contains('tb-14')).toBe(false);
    f.ui.selectedId = b.id;
    f.battle.renderBattle();
    expect(btn('btn-heavy').getAttribute('aria-label')).toBe('Струмінь');
    expect(btn('btn-heavy').querySelector('svg')!.dataset.icon).toBe('jet');
    // картка «Тактика»: відкрита — видно; шашки в цього бійця немає — причина під кнопкою
    expect(document.getElementById('btactics')!.hidden).toBe(true);
    f.input.toggleTactics();
    expect(document.getElementById('btactics')!.hidden).toBe(false);
    expect(btn('btn-tactics').getAttribute('aria-expanded')).toBe('true');
    expect(btn('btn-smoke').disabled).toBe(true);
    expect(btn('btn-smoke').querySelector('.tb-cap')!.textContent).toBe('без шашки');
    expect(btn('btn-jammer').disabled).toBe(false);
    key(f, 'Escape'); // Esc спершу закриває картку
    expect(document.getElementById('btactics')!.hidden).toBe(true);
    expect(f.ui.selectedId).toBe(b.id);
    // аудит PR #619: інша дія тулбара чи клавіша теж закриває картку
    f.input.toggleTactics();
    expect(document.getElementById('btactics')!.hidden).toBe(false);
    f.input.armFire('snap');
    expect(document.getElementById('btactics')!.hidden).toBe(true);
    // загиблий носій важкої зброї плитку не тримає
    a.alive = false;
    b.alive = false;
    f.battle.renderBattle();
    expect(btn('btn-heavy').hidden).toBe(true);
  });
});

describe('п29.10: дії снаряда, струменя, шашки й глушника', () => {
  it('H — снаряд «Грому»: перший тап — прев’ю зони, повторний — постріл, лічильник снарядів, кадр дуги перед вибухом', () => {
    const f = makeFixture();
    const st = f.ui.mission!.state;
    const u = st.units.find((x) => x.side === 'player')!;
    u.weapon = { ...WEAPONS.launcher };
    f.ui.selectedId = u.id;
    f.input.onKeyDown({ code: 'KeyH', key: 'h', ctrlKey: true } as KeyboardEvent); // Ctrl+H — історія браузера, не снаряд
    expect(f.ui.itemMode).toBeNull();
    key(f, 'KeyH');
    expect(f.ui.itemMode).toBe('shell');
    expect(f.binfo()).toContain('снаряд: тапніть видиму клітинку');
    const c = freeCell(f, u, 6, true);
    click(f, c);
    expect(f.binfo()).toContain('Зона вибуху снаряда');
    ops.length = 0;
    f.battle.renderBattle();
    expect(ops).toContain('strokeStyle=rgba(255,159,64,0.8)'); // прев’ю зони — пунктир гранати
    click(f, c);
    expect(u.shells).toBe(1);
    expect(f.ui.itemMode).toBeNull();
    expect(f.binfo()).toContain('Снарядів лишилось 2');
    const kinds = f.pushed.map((a) => a.kind);
    expect(kinds.indexOf('shell')).toBeGreaterThanOrEqual(0);
    expect(kinds.indexOf('shell')).toBeLessThan(kinds.indexOf('boom'));
  });

  it('снаряд: поза дальністю, без лінії й невидимий епіцентр — відмова; без снарядів і AP — не зводиться', () => {
    const f = makeFixture();
    const st = f.ui.mission!.state;
    const u = st.units.find((x) => x.side === 'player')!;
    u.weapon = { ...WEAPONS.launcher };
    f.ui.selectedId = u.id;
    f.input.armHeavy();
    const far = { x: Math.min(st.map.width - 1, u.pos.x + 11), y: u.pos.y };
    if (distance(u.pos, far) > WEAPONS.launcher.launcher!.range) {
      click(f, far);
      expect(f.binfo()).toContain('поза дальністю снаряда');
    }
    // невидима клітинка в дальності з лінією рельєфу (якщо є) — відмова
    const hidden = (() => {
      for (let x = 0; x < st.map.width; x++)
        for (let y = 0; y < st.map.height; y++) {
          const c = { x, y };
          if (distance(u.pos, c) <= 10 && hasTerrainLine(st, u.pos, c) && !sideSees(st, 'player', c)) return c;
        }
      return null;
    })();
    if (hidden !== null) {
      click(f, hidden);
      expect(f.binfo()).toContain('Епіцентра не видно');
    }
    expect(u.shells ?? 0).toBe(0);
    f.input.disarm();
    u.shells = WEAPONS.launcher.launcher!.ammo;
    f.input.armHeavy();
    expect(f.ui.itemMode).toBeNull();
    expect(f.binfo()).toContain('скінчились');
    u.shells = 0;
    u.ap = 1;
    f.input.armHeavy();
    expect(f.binfo()).toContain('Не вистачає AP: снаряд');
    u.weapon = { ...WEAPONS.rifle };
    u.ap = 10;
    f.input.armHeavy();
    expect(f.binfo()).toContain('важкої зброї немає');
  });

  it('H — струмінь «Гейзера»: тап задає напрямок і прев’ю, тап в інший бік — новий напрямок, у той самий — постріл', () => {
    const f = makeFixture();
    const st = f.ui.mission!.state;
    const u = st.units.find((x) => x.side === 'player')!;
    u.weapon = { ...WEAPONS.jet };
    f.ui.selectedId = u.id;
    key(f, 'KeyH');
    expect(f.ui.itemMode).toBe('jet');
    const dirs = [
      { x: 1, y: 0 },
      { x: -1, y: 0 },
      { x: 0, y: 1 },
      { x: 0, y: -1 },
      { x: 1, y: 1 },
      { x: -1, y: -1 },
      { x: 1, y: -1 },
      { x: -1, y: 1 },
    ].filter(
      (d) =>
        jetCells(st, u.pos, d, u.weapon.range).length > 0 &&
        !st.units.some((x) => x.alive && x.pos.x === u.pos.x + d.x && x.pos.y === u.pos.y + d.y)
    );
    expect(dirs.length).toBeGreaterThan(1);
    const at = (d: { x: number; y: number }) => ({ x: u.pos.x + d.x, y: u.pos.y + d.y });
    click(f, at(dirs[0]));
    expect(f.binfo()).toContain('Струмінь — ');
    ops.length = 0;
    f.battle.renderBattle();
    expect(ops).toContain('strokeStyle=rgba(125,249,255,0.85)');
    click(f, at(dirs[1])); // інший бік — новий напрямок, пострілу немає
    expect(st.log.some((e) => e.type === 'jet')).toBe(false);
    click(f, at(dirs[1]));
    expect(st.log.some((e) => e.type === 'jet')).toBe(true);
    expect(f.binfo()).toContain('струмінь пари');
    expect(f.pushed.some((a) => a.kind === 'jet')).toBe(true);
    u.ap = 0;
    f.input.armHeavy();
    expect(f.binfo()).toContain('Не вистачає AP: струмінь');
  });

  it('D — шашка: тап-тап епіцентру — хмара в стані й на канві, кадр появи; без шашки і повторно — причина', () => {
    const f = makeFixture();
    const st = f.ui.mission!.state;
    const u = st.units.find((x) => x.side === 'player')!;
    f.ui.selectedId = u.id;
    key(f, 'KeyD');
    expect(f.binfo()).toContain('шашки немає');
    st.items = { [u.id]: { medkit: false, grenade: false, smoke: true } };
    f.input.armSmoke();
    expect(f.ui.itemMode).toBe('smoke');
    const c = freeCell(f, u, 4);
    click(f, c);
    expect(f.binfo()).toContain('Хмара — епіцентр + хрест');
    click(f, c);
    expect(st.smoke?.length).toBe(1);
    expect(f.binfo()).toContain('димову шашку');
    expect(f.pushed.some((a) => a.kind === 'smoke')).toBe(true);
    ops.length = 0;
    f.battle.renderBattle();
    expect(ops).toContain('fillStyle=#c3ccd8'); // хмара шашки — сизим поверх поля (без проводки — немає)
    f.input.armSmoke();
    expect(f.binfo()).toContain('шашку вже кинуто');
  });

  it('J — глушник: голем поруч заглушено, значок над ним; без глушника і повторно — причина; утримана J — нічого', () => {
    const f = makeFixture();
    const st = f.ui.mission!.state;
    const u = st.units.find((x) => x.side === 'player')!;
    f.ui.selectedId = u.id;
    f.input.useJammerSelected();
    expect(f.binfo()).toContain('глушника немає');
    st.items = { [u.id]: { medkit: false, grenade: false, jammer: true } };
    // видимий голем — впритул; другий — у тумані (у #binfo не лічиться, аудит PR #619)
    const near = [
      { x: 1, y: 0 },
      { x: -1, y: 0 },
      { x: 0, y: 1 },
      { x: 0, y: -1 },
      { x: 1, y: 1 },
      { x: -1, y: -1 },
      { x: 1, y: -1 },
      { x: -1, y: 1 },
    ]
      .map((d) => ({ x: u.pos.x + d.x, y: u.pos.y + d.y }))
      .find(
        (c) =>
          c.x >= 0 &&
          c.y >= 0 &&
          c.x < st.map.width &&
          c.y < st.map.height &&
          !isBlocked(st.map, c) &&
          !st.units.some((x) => x.alive && x.pos.x === c.x && x.pos.y === c.y)
      )!;
    const g = makeEnemy('golem', 'g9', 0, near);
    st.units.push(g);
    const hid = makeEnemy('golem', 'g8', 0, { x: u.pos.x, y: u.pos.y });
    hid.pos = (() => {
      for (let dx = -3; dx <= 3; dx++)
        for (let dy = -3; dy <= 3; dy++) {
          const c = { x: u.pos.x + dx, y: u.pos.y + dy };
          if (c.x < 0 || c.y < 0 || c.x >= st.map.width || c.y >= st.map.height || isBlocked(st.map, c)) continue;
          if (st.units.some((x) => x.alive && x.pos.x === c.x && x.pos.y === c.y)) continue;
          if (!sideSees(st, 'player', c)) return c;
        }
      return null;
    })() ?? { x: -100, y: -100 };
    if (hid.pos.x >= 0) st.units.push(hid);
    f.input.onKeyDown({ code: 'KeyJ', key: 'j', repeat: true } as KeyboardEvent);
    expect(st.items[u.id]!.jammer).toBe(true);
    key(f, 'KeyJ');
    expect(st.items[u.id]!.jammer).toBe(false);
    expect(g.jammed).toBe(true);
    if (hid.pos.x >= 0) expect(hid.jammed).toBe(true); // ядро глушить і невидимого
    expect(u.ap).toBe(u.maxAp - JAM_AP_COST);
    expect(f.binfo()).toContain('заглушено 1:'); // лише видимий
    expect(f.pushed.some((a) => a.kind === 'jam')).toBe(true);
    ops.length = 0;
    f.battle.renderBattle();
    expect(ops).toContain('strokeStyle=#7df9ff'); // значок перешкод над видимим (без проводки jammed — немає)
    f.input.useJammerSelected();
    expect(f.binfo()).toContain('глушник уже спрацював');
  });
});
