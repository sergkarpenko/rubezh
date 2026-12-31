// @vitest-environment jsdom
// src/ui/toolbar.test.ts
// Тести модуля (ADR-0299): злито з toolbar, gear-p29-10, ritual-p36-7.

// Шапка колишнього toolbar:
// П13.2 (ADR-0066): юніт-тести вертикального тулбара (src/ui/toolbar.ts).
// Критерій П13.2 (1): перелік дій — усі чинні дії бою у плитках (id, підписи,
// векторні іконки — Т.123, ADR-0114), клік → onAction з id дії. Причини блокування
// та «renderBattle не чіпає іконки» (idle → 0 перерисовок) — у src/ui/battle.test.ts
// (там готова фікстура бою); іконки ставляться один раз при створенні.
// П13.3 (ADR-0067): остання плитка — перемикач авто-бою «Авто»/«Стоп».

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EVAC_AP_COST,
  GRENADE_AP_COST,
  GRENADE_DAMAGE,
  GRENADE_RANGE,
  HEAL_AP_COST,
  HEAL_AMOUNT,
  JAM_AP_COST,
  OVERWATCH_AP_COST,
  PLANT_AP_COST,
  RIFLE,
  SKYLARK_AP,
  SKYLARK_RANGE,
  MOLE_AP,
  MOLE_RANGE,
  SMOKE_AP_COST,
  distance,
  endTurn,
  hasTerrainLine,
  hiddenFrom,
  isImpassable,
  isBlocked,
  isLow,
  jetCells,
  sideSees,
  type Trap,
  type Unit,
  type GameState,
} from '../core/combat';
import { TACTICS_ACTIONS, TOOLBAR_ACTIONS, createToolbar, type ToolbarActionId } from './toolbar';
import { advanceTime, missionTargets, geoDay } from '../core/geo';
import { WEAPONS, weaponWith } from '../core/weapons';
import { BLINK_AP, BLINK_RANGE, makeEnemy } from '../core/enemies';
import { blinkBlock, blinkCells, moleCells, placeTactics, riftSightZone, skylarkBlock, skylarkCells, skylarkZone } from './loot-battle';
import { enemyMenuHtml, enemyMenuView } from './enemy-menu';
import { makeBoomAnim, makeTracerAnim, type Anim } from '../core/render-core';
import { createParty, type Party } from '../core/save';
import { OWN_WEB_COLOR, initPixelSprites } from '../render';
import { CLOAK_COLOR, WEB_COLOR } from '../render-units';
import type { LootItemId } from '../core/workshop';
import { createBattleUI, heavyTileView, jetDir, tacticReason, validCellTargets, type BattleDeps, type BattleUIState } from './battle';
import { createInput } from './input';
import { campaignTick } from '../core/campaign';
import { completeGate } from '../core/assault';
import { completeHeart, completeSeal, enterSecondGoal } from '../core/second-goal';
import { SORTIES, completeFinale, completeSortie, enterThirdGoal } from '../core/third-goal';
import { enterBetrayal } from '../core/betrayal';
import { REGION_IDS } from '../core/regions';
import { BCELL } from './grid';
import { TARGET_FRAME_COLOR } from '../render-aim';
import { objectiveOf } from '../core/objective';

describe('toolbar: toolbar', () => {
  // No-op контекст малювання — той самий патерн, що й у battle.test.ts (jsdom
  // без пакета canvas); журнал операцій ловить малювання іконок.
  const canvasOps: string[] = [];
  const noopCtx = new Proxy(
    {},
    {
      get: (_t, p) => {
        if (p === 'canvas') return undefined;
        return (...args: unknown[]) => {
          canvasOps.push(String(p) + '(' + args.map((a) => String(a)).join(',') + ')');
          return undefined;
        };
      },
      set: (_t, p, v) => {
        canvasOps.push('set:' + String(p) + '=' + String(v));
        return true;
      },
    }
  ) as unknown as CanvasRenderingContext2D;

  beforeEach(() => {
    // Плитки генерує createToolbar — як і в застосунку (контейнер #btoolbar).
    document.body.innerHTML = '<div id="btoolbar"></div>';
    canvasOps.length = 0;
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
    proto.getContext = () => noopCtx;
  });

  describe('Т.33: ціна в AP і клавіша в кутках плитки', () => {
    it('ціна — з констант ядра, клавіша — як у обробнику клавіш; «Кінець» без ціни, «Авто» без обох', () => {
      createToolbar(document.getElementById('btoolbar')!, { onAction: () => {} });
      const corner = (id: string, cls: string): string | null => document.querySelector('#' + id + ' .' + cls)?.textContent ?? null;
      const got = TOOLBAR_ACTIONS.map((a) => [a.btnId, corner(a.btnId, 'tb-ap'), corner(a.btnId, 'tb-key')]);
      expect(got).toEqual([
        ['btn-snap', RIFLE.modes.snap.apCost + ' AP', '1'],
        ['btn-aimed', RIFLE.modes.aimed.apCost + ' AP', '2'],
        ['btn-auto', RIFLE.modes.auto.apCost + ' AP', '3'],
        ['btn-ow', OVERWATCH_AP_COST + ' AP', 'O'],
        ['btn-medkit', HEAL_AP_COST + ' AP', 'M'],
        ['btn-grenade', GRENADE_AP_COST + ' AP', 'G'],
        ['btn-stim', '0 AP', 'S'], // п22.7 (ADR-0189): «Стимулятор» — 0 AP
        ['btn-heavy', '', 'H'], // п29.10 (ADR-0244): ціну ставить renderBattle за зброєю вибраного
        ['btn-tactics', null, null], // картка — без ціни й клавіші (клавіші — у її кнопок)
        ['btn-role', '', 'R'], // п16.4: ціну ставить renderBattle за роллю вибраного
        ['btn-plant', PLANT_AP_COST + ' AP', 'C'], // п33.5 (Т.347): «Заряд» «Диверсії»
        ['btn-evac', EVAC_AP_COST + ' AP', 'V'],
        ['btn-end', null, 'E'],
        ['btn-auto-battle', null, null],
        ['btn-position', null, 'P'], // п26.3 (ADR-0215): рішення власника «P»
      ]);
      // п29.10: кнопки картки «Тактика» — ціна й клавіша з констант
      const card = TACTICS_ACTIONS.map((a) => [a.btnId, corner(a.btnId, 'tb-ap'), corner(a.btnId, 'tb-key')]);
      expect(card).toEqual([
        ['btn-smoke', SMOKE_AP_COST + ' AP', 'D'],
        ['btn-jammer', JAM_AP_COST + ' AP', 'J'],
        ['btn-web', GRENADE_AP_COST + ' AP', 'T'], // п75.4 (ADR-0352 п. 11, 22)
        ['btn-blink', BLINK_AP + ' AP', 'B'],
        ['btn-skylark', SKYLARK_AP + ' AP', 'F'], // ADR-0366 п. 17
        ['btn-mole', MOLE_AP + ' AP', 'X'], // ADR-0368 п. 40
      ]);
    });
  });

  describe('тулбар: перелік дій (П13.2, ADR-0066)', () => {
    it('плитки — усі чинні дії бою (id, підписи, іконки); клік → onAction; «Авто»/«Стоп» — перемикач авто-бою (П13.3)', () => {
      const onAction = vi.fn();
      createToolbar(document.getElementById('btoolbar')!, { onAction });
      const buttons = [...document.querySelectorAll<HTMLButtonElement>('#btoolbar button')];
      // той самий порядок; п29.10 — далі кнопки картки «Тактика» (#btactics, прихована)
      expect(buttons.map((b) => b.id)).toEqual([...TOOLBAR_ACTIONS, ...TACTICS_ACTIONS].map((a) => a.btnId));
      expect(document.querySelector('#btactics')?.hasAttribute('hidden')).toBe(true);
      expect([...document.querySelectorAll('#btactics button')].map((b) => b.id)).toEqual([
        'btn-smoke',
        'btn-jammer',
        'btn-web',
        'btn-blink',
        'btn-skylark',
        'btn-mole',
      ]);
      expect(TOOLBAR_ACTIONS.map((a) => a.id)).toEqual([
        'snap',
        'aimed',
        'auto',
        'ow',
        'medkit',
        'grenade',
        'stim',
        'heavy',
        'tactics',
        'role',
        'plant',
        'evac',
        'end',
        'auto-battle',
        'position',
      ]);
      expect(TOOLBAR_ACTIONS.map((a) => a.label)).toEqual([
        'Швидкий',
        'Прицільний',
        'Черга',
        'Дозор',
        'Лікування',
        'Граната',
        'Стимул',
        'Снаряд',
        'Тактика',
        'Роль',
        'Заряд',
        'Евакуація',
        'Кінець',
        'Авто',
        'Позиція',
      ]);
      for (const b of buttons) {
        const icon = b.querySelector('svg.tb-icon'); // Т.123 (ADR-0114): векторна іконка замість канви
        expect(icon?.getAttribute('aria-hidden')).toBe('true'); // підпис читає диктор, іконка — прикраса
        expect(icon?.childElementCount).toBeGreaterThan(0);
        expect(b.firstElementChild).toBe(icon); // іконка над підписом
        expect(b.querySelector('canvas')).toBeNull();
        expect((b.querySelector('.tb-cap') as HTMLElement).textContent).toBe(b.getAttribute('aria-label')); // підпис = aria-label
        expect(b.dataset.action).toBe(b.id.replace('btn-', '')); // семантичний ід дії
      }
      for (const b of document.querySelectorAll<HTMLButtonElement>('#btoolbar button')) b.click();
      expect(onAction.mock.calls.map((c) => c[0] as ToolbarActionId)).toEqual([...TOOLBAR_ACTIONS, ...TACTICS_ACTIONS].map((a) => a.id));
    });

    it('Т.123: іконка кожної дії своя, канва при створенні тулбара не малюється', () => {
      createToolbar(document.getElementById('btoolbar')!, { onAction: vi.fn() });
      const drawn = [...document.querySelectorAll('#btoolbar svg.tb-icon')].map((i) => i.innerHTML);
      expect(new Set(drawn).size).toBe(TOOLBAR_ACTIONS.length + TACTICS_ACTIONS.length); // п29.10: і кнопки «Тактики»
      expect(canvasOps).toEqual([]);
    });
  });

  // П12.5 (ADR-0065): числові підписи механіки на плитках — числа ТІЛЬКИ з
  // констант каталогу combat.ts (одне місце правди, не дублі руками).
  describe('тулбар: числові підказки механіки з констант (П12.5, ADR-0065)', () => {
    const hint = (id: ToolbarActionId): string => TOOLBAR_ACTIONS.find((a) => a.id === id)!.hint;

    it('режими пострілу: AP, множник, кулі — з RIFLE.modes', () => {
      for (const mode of ['snap', 'aimed', 'auto'] as const) {
        const m = RIFLE.modes[mode];
        expect(hint(mode)).toContain(m.apCost + ' AP');
        expect(hint(mode)).toContain('×' + String(m.accuracyMod).replace('.', ',')); // п20.5: кома
        expect(hint(mode)).toContain(m.shots + (m.shots === 1 ? ' куля' : ' кулі'));
      }
    });

    it('дозор і лікування: AP з констант, +N HP лікування', () => {
      expect(hint('ow')).toContain(OVERWATCH_AP_COST + ' AP');
      expect(hint('medkit')).toContain(HEAL_AP_COST + ' AP');
      expect(hint('medkit')).toContain('+' + HEAL_AMOUNT + ' HP');
    });

    it('граната: AP, пошкодження 3–5, дальність, уражає і своїх — з констант', () => {
      const g = hint('grenade');
      expect(g).toContain(GRENADE_AP_COST + ' AP');
      expect(g).toContain('пошкодження ' + GRENADE_DAMAGE[0] + '–' + GRENADE_DAMAGE[1]);
      expect(g).toContain('≤' + GRENADE_RANGE);
      expect(g).toContain('уражає і своїх');
    });

    it('Т.71/Т.91: евакуація — AP з константи, синя клітинка висадки, без премії лише без бійців на полі, клавіша V', () => {
      expect(hint('evac')).toBe(
        EVAC_AP_COST +
          ' AP · оперативник на синій клітинці висадки покидає бій; якщо евакуювати всіх, хто лишився на полі, премії за місію немає · клавіша V'
      );
    });
  });
});

// п29.10 (ADR-0244; рішення власника «Плитка зброї + «Тактика»»): дії бою другої половини Фази 29 на сторінці —
// плитка важкої зброї («Снаряд N» / «Струмінь»), картка «Тактика» («Шашка», «Глушник»), клавіші H / D / J,
// тап-тап епіцентру снаряда й шашки, напрямок струменя, хмара й значок заглушеного на канві, щаблі тулбара.
describe('toolbar: gear-p29-10', () => {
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
    <div id="bctx"><b id="bctx-kind">—</b><b id="bctx-turn">—</b><b id="bctx-relay" class="hidden"></b></div>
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
    queue: Anim[];
    paint: ReturnType<typeof vi.fn>; // намальований кадр поля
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
    const queue: Anim[] = [];
    const paint = vi.fn();
    const deps: BattleDeps = {
      getParty: () => party,
      journal: vi.fn(),
      drainBattle: vi.fn(),
      resetBattleLog: vi.fn(),
      renderAll: vi.fn(),
      anim: { active: () => null, now: 0, push: (a: Anim[]) => void pushed.push(...a), cancel: vi.fn(), queued: () => queue },
      hasRaf: () => true, // черга анімацій пишеться (push) — кадри нових дій видно в тестах
      stopAuto: vi.fn(),
      autoBusy: () => false,
      cancelGeoAnim: vi.fn(),
      ambient: { paintBattle: paint },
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
    return { party, ui, battle, input, pushed, queue, paint, binfo: () => document.getElementById('binfo')!.textContent ?? '' };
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
      // ADR-0376 п. 7: довжина й шкода — струменя (зі «Стволом» — 4 клітинки), а не пострілу
      expect(heavyTileView(u).hint).toContain('пари на 3 клітинки в один із восьми напрямків: шкода 4–7 ');
      u.weapon = weaponWith('jet', 'long-barrel');
      expect(heavyTileView(u).hint).toContain('пари на 4 клітинки в один із восьми напрямків: шкода 4–7 ');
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

  describe('п75.4 (ADR-0352): вироби зі здобичі в бою', () => {
    // вибраний боєць з виробом loot, решта загону — без нічого
    function withLoot(loot: LootItemId, grenade = false): { f: Fixture; st: GameState; u: Unit } {
      const f = makeFixture();
      const st = f.ui.mission!.state;
      const u = st.units.find((x) => x.side === 'player')!;
      st.items = { [u.id]: { medkit: false, grenade, loot } };
      f.ui.selectedId = u.id;
      f.battle.renderBattle();
      return { f, st, u };
    }
    const vis = (f: Fixture): ReadonlySet<string> => f.battle.visibleCells();

    it('картка «Тактика» — і без шашки та глушника; кнопка лише взятого виробу; причини — немає, витрачено, мало AP', () => {
      const { f, st, u } = withLoot('web');
      expect(btn('btn-tactics').hidden).toBe(false);
      expect([btn('btn-web').hidden, btn('btn-blink').hidden]).toEqual([false, true]);
      expect(btn('btn-web').disabled).toBe(false);
      expect(tacticReason(st, u, 'blink')).toBe('немає');
      u.ap = GRENADE_AP_COST - 1;
      expect(tacticReason(st, u, 'web')).toBe('мало AP');
      key(f, 'KeyT');
      expect([f.ui.itemMode, f.binfo()]).toEqual([null, 'Не вистачає AP: кидок коштує 4, є 3.']);
      u.ap = 10;
      st.items![u.id].lootUsed = true;
      expect(tacticReason(st, u, 'web')).toBe('витрачено');
      key(f, 'KeyT');
      expect(f.binfo()).toBe('✗ «Тенета» вже кинуто в цьому бою');
      key(f, 'KeyB');
      expect(f.binfo()).toContain('виробу «Стрибок» немає');
      st.items![u.id] = { medkit: false, grenade: false, loot: 'venom' }; // пасивний виріб картки не відкриває
      f.battle.renderBattle();
      expect(btn('btn-tactics').hidden).toBe(true);
    });

    it('T — «Тенета»: Ctrl+T не зводить; перший тап — сітка 3 × 3, повторний — кидок; кадр своєї сітки', () => {
      const { f, st, u } = withLoot('web');
      f.input.onKeyDown({ code: 'KeyT', key: 't', ctrlKey: true } as KeyboardEvent);
      expect(f.ui.itemMode).toBeNull();
      key(f, 'KeyT');
      expect(f.ui.itemMode).toBe('web');
      expect(btn('btn-tactics').classList.contains('armed')).toBe(true);
      const c = freeCell(f, u, GRENADE_RANGE);
      click(f, c);
      expect(f.binfo()).toContain('Сітка 3 × 3 на 2 ходи');
      ops.length = 0;
      f.battle.renderBattle();
      const zone = ops.filter((o) => /^strokeRect\(\d+,\d+,43,43\)$/.test(o));
      expect(ops).toContain('strokeStyle=' + OWN_WEB_COLOR);
      expect(zone.length).toBeGreaterThan(5); // хрест гранати — щонайбільше п'ять
      click(f, c);
      expect([f.ui.itemMode, st.items![u.id].lootUsed, st.webs?.[0].side, u.ap]).toEqual([null, true, 'player', 10 - GRENADE_AP_COST]);
      expect(f.binfo()).toContain('«Тенета» кинуто');
      expect(f.pushed.find((a) => a.kind === 'web')).toMatchObject({ phase: 'cast', own: true });
      ops.length = 0;
      f.battle.renderBattle(); // черга порожня — сітка стоїть своїм виглядом
      expect(ops).toContain('strokeStyle=' + OWN_WEB_COLOR);
      expect(ops).not.toContain('strokeStyle=' + WEB_COLOR);
    });

    it('B — «Стрибок»: відмова лишає режим; тап-тап переносить, крізь туман і стіни-клітинки — ні', () => {
      const { f, st, u } = withLoot('blink');
      key(f, 'KeyB');
      expect(f.ui.itemMode).toBe('blink');
      const cells = blinkCells(st, u, vis(f));
      expect(cells.size).toBeGreaterThan(0);
      const at = (k: string): { x: number; y: number } => ({ x: Number(k.split(',')[0]), y: Number(k.split(',')[1]) });
      for (const k of cells) {
        expect(vis(f).has(k)).toBe(true);
        expect(distance(u.pos, at(k))).toBeLessThanOrEqual(BLINK_RANGE);
        expect(isImpassable(st.map, at(k))).toBe(false);
      }
      const far = { x: u.pos.x, y: u.pos.y + BLINK_RANGE + 1 < st.map.height ? u.pos.y + BLINK_RANGE + 1 : u.pos.y - BLINK_RANGE - 1 };
      click(f, far);
      expect(f.binfo()).toBe('✗ Клітинка поза дальністю «Стрибка» (5 клітинок)');
      expect(f.ui.itemMode).toBe('blink');
      const to = at([...cells][0]);
      click(f, to);
      expect(f.binfo()).toContain('Повторний тап');
      expect(u.pos).not.toEqual(to);
      ops.length = 0;
      f.battle.renderBattle();
      expect(ops.some((o) => o.startsWith('fillRect('))).toBe(true);
      click(f, to);
      expect([u.pos, u.ap, st.items![u.id].lootUsed, f.ui.itemMode]).toEqual([to, 10 - BLINK_AP, true, null]);
      expect(f.binfo()).toContain('«Стрибок»');
    });

    it('невидимий привид: підсвітка «Стрибка» його клітинки не вирізає, спроба — «зайнята»; видимий ворог — вирізає', () => {
      const { f, st, u } = withLoot('blink');
      const k = [...blinkCells(st, u, vis(f))].find((c) => {
        const [x, y] = c.split(',').map(Number);
        return st.units.filter((p) => p.side === 'player').every((p) => distance(p.pos, { x, y }) > 1);
      })!;
      const [x, y] = k.split(',').map(Number);
      const ghost = makeEnemy('shadow', 'g1', 0, { x, y });
      st.units.push(ghost);
      expect(hiddenFrom(st, ghost, 'player')).toBe(true);
      expect(blinkCells(st, u, vis(f)).has(k)).toBe(true);
      key(f, 'KeyB');
      click(f, { x, y });
      expect(f.binfo()).toContain('Повторний тап'); // перший тап його не видає
      click(f, { x, y });
      expect(f.binfo()).toBe('✗ Клітинка зайнята');
      expect(st.items![u.id].lootUsed).toBeUndefined();
      ghost.revealed = true;
      expect(blinkCells(st, u, vis(f)).has(k)).toBe(false);
      key(f, 'KeyB');
      click(f, { x, y });
      expect([f.binfo(), f.ui.tapCell]).toEqual(['✗ Клітинка зайнята', null]);
    });

    it('ворог у тумані: його клітинки в підсвітці немає, відмова — «не бачить», а не «зайнята»; видимий — «зайнята»', () => {
      const { f, st, u } = withLoot('blink');
      const k = [...blinkCells(st, u, vis(f))][0];
      const [x, y] = k.split(',').map(Number);
      st.units.push(makeEnemy('demon', 'a99', 0, { x, y }));
      const fog = new Set([...vis(f)].filter((c) => c !== k));
      expect(blinkCells(st, u, fog).has(k)).toBe(false);
      expect(blinkBlock(st, u, { x, y }, fog)).toBe('Загін не бачить цієї клітинки');
      expect(blinkBlock(st, u, { x, y }, vis(f))).toBe('Клітинка зайнята');
    });

    it('дозор знімає зведений виріб: підсвітки «Стрибка» немає', () => {
      const { f } = withLoot('blink');
      key(f, 'KeyB');
      key(f, 'KeyO');
      expect([f.ui.itemMode, f.ui.tapCell]).toEqual([null, null]);
    });

    it('«Плащ тіні» за чергою: знятий пострілом, чий кадр ще в черзі, — ще видно', () => {
      const { f, u } = withLoot('cloak');
      Object.assign(u, { cloak: true, revealed: true });
      const shot = { ...makeTracerAnim('player', u.pos, { x: 9, y: 9 }, false, u.id), uncloak: u.id };
      f.queue.push(shot);
      ops.length = 0;
      f.battle.renderBattle();
      expect(ops).toContain('strokeStyle=' + CLOAK_COLOR);
    });

    it('прев’ю бонусу в підтвердженні: «Отрута рою» — пострілу, «Вибухова суміш» — снаряда', () => {
      const { f, st, u } = withLoot('venom');
      const foe = makeEnemy('demon', 'a98', 0, freeCell(f, u, 3, true));
      st.units.push(foe);
      f.battle.renderBattle();
      key(f, 'Digit1');
      click(f, foe.pos);
      expect(f.binfo()).toMatch(/повторний тап у цю саму ціль.*«Отрута рою»: \+3 шкоди\.$/);
      f.input.disarm();
      st.units.pop();
      st.items![u.id] = { medkit: false, grenade: false, loot: 'fuse' };
      u.weapon = { ...WEAPONS.launcher };
      key(f, 'KeyH');
      click(f, freeCell(f, u, 6, true));
      expect(f.binfo()).toMatch(/Зона вибуху снаряда.*«Вибухова суміш»: \+2 шкоди\.$/);
    });

    it('прев’ю бонусу: «Вибухова суміш» — у підтвердженні гранати, «Отрута рою» — в меню на ворогові; вжито — без нього', () => {
      const { f, st, u } = withLoot('fuse', true);
      key(f, 'KeyG');
      click(f, freeCell(f, u, GRENADE_RANGE));
      expect(f.binfo()).toMatch(/кидок \(4 AP\)\. «Вибухова суміш»: \+2 шкоди\.$/);
      const foe = st.units.find((x) => x.side === 'alien')!;
      const line = (): string | undefined => {
        const d = document.createElement('div');
        d.innerHTML = enemyMenuHtml(enemyMenuView(st, foe, u));
        return d.querySelector('.em-loot')?.textContent ?? undefined;
      };
      expect(line()).toBeUndefined();
      st.items![u.id] = { medkit: false, grenade: false, loot: 'venom' };
      expect(line()).toBe('✦ «Отрута рою»: +3 шкоди');
      st.items![u.id].lootUsed = true;
      expect(line()).toBeUndefined();
    });

    it('«Плащ тіні»: боєць напівпрозорий із пунктиром, доки плащ не знято', () => {
      const { f, u } = withLoot('cloak');
      const drawn = (): boolean => ops.includes('strokeStyle=' + CLOAK_COLOR);
      u.cloak = true;
      ops.length = 0;
      f.battle.renderBattle();
      expect(drawn()).toBe(true);
      u.revealed = true;
      ops.length = 0;
      f.battle.renderBattle();
      expect(drawn()).toBe(false);
    });

    it('#1231: картка «Тактика» не виходить за правий край — стовпчик: ліворуч від тулбара, ряд: зсув уліво', () => {
      const box = (o: Partial<Record<'offsetWidth' | 'offsetHeight' | 'offsetLeft' | 'offsetTop', number>>, right = 0): HTMLElement => {
        const e = document.createElement('div');
        for (const [k, v] of Object.entries(o)) Object.defineProperty(e, k, { value: v });
        e.getBoundingClientRect = () => ({ right }) as DOMRect;
        return e;
      };
      const vw = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(834);
      const tile = box({ offsetTop: 200, offsetHeight: 60, offsetLeft: 100 });
      const place = (right: number, bar: HTMLElement): string[] => {
        const card = box({ offsetWidth: 288, offsetHeight: 72 }, right);
        placeTactics(card, tile, bar);
        return [card.style.left, card.style.top];
      };
      const column = box({ offsetWidth: 130, offsetHeight: 600 });
      const row = box({ offsetWidth: 600, offsetHeight: 200 });
      expect(place(800, column)).toEqual(['', '200px']);
      expect(place(946, column)).toEqual(['-294px', '200px']);
      expect(place(800, row)).toEqual(['100px', '266px']);
      expect(place(858, row)).toEqual(['70px', '266px']);
      document.body.classList.add('battle-full'); // дії внизу вікна — картка над плиткою
      expect(place(800, row)).toEqual(['100px', '122px']);
      document.body.classList.remove('battle-full');
      // #1330: панель бою обрізає все за своїм краєм — межа картки не край вікна, а край панелі; ширша — переноситься
      vw.mockReturnValue(1366);
      const panel = document.createElement('div');
      panel.className = 'panel';
      panel.getBoundingClientRect = () => ({ left: 9, right: 1019 }) as DOMRect;
      panel.append(column, row);
      expect(place(1013, column)).toEqual(['', '200px']);
      expect(place(1014, column)).toEqual(['-294px', '200px']);
      expect(place(1033, row)).toEqual(['80px', '266px']);
      const card = box({ offsetWidth: 288 });
      placeTactics(card, tile, row);
      expect(card.style.maxWidth).toBe(1019 - 9 - 12 + 'px');
      vw.mockRestore();
    });
  });

  // ADR-0366 п. 17, 18; EARS 4, 11, 12
  describe('п82.3: «Жайвір» у бою', () => {
    // «Жайвір» — лише у вибраного; поле без стін і низьких укриттів, загін у ряд ліворуч, ворогів немає
    function withLark(): { f: Fixture; st: GameState; u: Unit } {
      const f = makeFixture();
      const st = f.ui.mission!.state;
      st.map = { ...st.map, blocked: new Set(), low: new Set(), water: undefined, vision: undefined, balconies: undefined };
      st.units = st.units.filter((x) => x.side === 'player');
      st.units.forEach((x, i) => (x.pos = { x: 0, y: 8 + i }));
      const u = st.units[0]!;
      st.items = { [u.id]: { medkit: false, grenade: false, skylark: true } };
      f.ui.selectedId = u.id;
      f.battle.renderBattle();
      return { f, st, u };
    }
    const DASH = 'setLineDash(7,5)'; // пунктир зони огляду «Жайвора»
    const drawnZones = (f: Fixture): number => {
      ops.length = 0;
      f.battle.renderBattle();
      return ops.filter((o) => o === DASH).length;
    };

    it('кнопка — лише коли його взяв хоч хтось; причини — немає, витрачено, мало AP; F каже те саме словами', () => {
      const { f, st, u } = withLark();
      const other = st.units[1]!;
      expect([btn('btn-tactics').hidden, btn('btn-skylark').hidden, btn('btn-skylark').disabled]).toEqual([false, false, false]);
      expect(tacticReason(st, u, 'skylark')).toBeNull();
      expect(tacticReason(st, other, 'skylark')).toBe('немає');
      f.ui.selectedId = other.id;
      key(f, 'KeyF');
      expect(f.binfo()).toContain('«Жайвора» немає (видайте у вікні спорядження перед вильотом).');
      f.ui.selectedId = u.id;
      u.ap = SKYLARK_AP - 1;
      expect(tacticReason(st, u, 'skylark')).toBe('мало AP');
      key(f, 'KeyF');
      expect(f.binfo()).toBe('✗ Недостатньо очок дій для «Жайвора»');
      u.ap = 10;
      st.items![u.id]!.skylark = false;
      expect(tacticReason(st, u, 'skylark')).toBe('витрачено');
      key(f, 'KeyF');
      expect(f.binfo()).toContain('«Жайвора» вже запущено.');
      expect(f.ui.itemMode).toBeNull();
      delete st.items![u.id]!.skylark;
      f.battle.renderBattle();
      expect([btn('btn-tactics').hidden, btn('btn-skylark').hidden]).toEqual([true, true]);
    });

    it.each(['ctrlKey', 'altKey', 'metaKey'])('%s + F — пошук браузера, «Жайвора» не зводить', (mod) => {
      const { f } = withLark();
      f.input.onKeyDown({ code: 'KeyF', key: 'f', [mod]: true } as unknown as KeyboardEvent);
      expect(f.ui.itemMode).toBeNull();
    });

    it('досяжні клітинки — до 10, без стін, туман не заважає; відмови — словами ядра, режим лишається', () => {
      const { f, st, u } = withLark();
      st.map = { ...st.map, blocked: new Set(['5,8']) };
      const cells = skylarkCells(st, u);
      expect(cells.has(SKYLARK_RANGE + ',8')).toBe(true);
      expect([cells.has(SKYLARK_RANGE + 1 + ',8'), cells.has('5,8')]).toEqual([false, false]);
      expect(skylarkBlock(st, u, { x: -1, y: 8 })).toBe('Клітинка за межами мапи');
      key(f, 'KeyF');
      expect(f.ui.itemMode).toBe('skylark');
      expect(btn('btn-tactics').classList.contains('armed')).toBe(true);
      click(f, { x: 12, y: 8 });
      expect(f.binfo()).toBe('✗ Задалеко: «Жайвір» летить до 10 клітинок.');
      click(f, { x: 5, y: 8 });
      expect(f.binfo()).toBe('✗ Над стіною «Жайвір» не зависає.');
      expect([f.ui.itemMode, f.ui.tapCell, st.skylarks ?? []]).toEqual(['skylark', null, []]);
    });

    it('зона огляду — під вказівником, потім під обраною клітинкою; другий тап запускає: предмет, AP, кадр, рядок', () => {
      const { f, st, u } = withLark();
      key(f, 'KeyF');
      expect(drawnZones(f)).toBe(0);
      const hover = (x: number, y: number): void => f.input.battleCanvasHover({ clientX: x * 48 + 24, clientY: y * 48 + 24 } as MouseEvent);
      hover(8, 8);
      expect([f.ui.aimCell, drawnZones(f)]).toEqual([{ x: 8, y: 8 }, 1]);
      hover(13, 8); // задалеко — зони немає
      expect([f.ui.aimCell, drawnZones(f)]).toEqual([null, 0]);
      click(f, { x: 7, y: 9 });
      expect(f.binfo()).toBe('Повторний тап у цю клітинку — запуск (3 AP).');
      expect([st.skylarks ?? [], drawnZones(f)]).toEqual([[], 1]);
      click(f, { x: 7, y: 9 });
      expect(st.skylarks).toEqual([{ pos: { x: 7, y: 9 }, side: 'player', by: u.id, left: 2 }]);
      expect([f.ui.itemMode, f.ui.tapCell, f.ui.aimCell, st.items![u.id]!.skylark]).toEqual([null, null, null, false]);
      expect(f.binfo()).toMatch(/запусти(в|ла) «Жайвора»\. AP \d+\/\d+\.$/);
      expect(f.pushed.at(-1)).toMatchObject({ kind: 'skylark', at: { x: 7, y: 9 }, launch: { by: u.id, from: u.pos } });
      // стоїть над полем: зона пунктиром і лічильник; доки кадр запуску в черзі — ні
      expect(drawnZones(f)).toBe(1);
      expect(ops.some((o) => o.startsWith('fillText(2,'))).toBe(true);
      f.queue.push(f.pushed.at(-1)!);
      expect(drawnZones(f)).toBe(0);
    });

    it('аудит PR #1333: досяжні клітинки підсвічено, доки зведено; над своїм бійцем теж зависає; O знімає й наведення', () => {
      const { f, st, u } = withLark();
      const lit = (): boolean => {
        ops.length = 0;
        f.battle.renderBattle();
        return ops.includes('fillRect(481,385,46,46)'); // клітинка 10,8 — край дальності
      };
      u.ap = SKYLARK_AP; // пішки туди не дійти — зона ходу її не світить
      expect(lit()).toBe(false);
      key(f, 'KeyF');
      expect(lit()).toBe(true);
      const ally = st.units[1]!;
      click(f, ally.pos);
      expect([f.ui.selectedId, f.ui.itemMode, f.ui.tapCell]).toEqual([u.id, 'skylark', ally.pos]);
      f.ui.aimCell = { x: 8, y: 8 };
      key(f, 'KeyO');
      expect([f.ui.itemMode, f.ui.tapCell, f.ui.aimCell, u.overwatch]).toEqual([null, null, null, true]);
      u.ap = 10;
      key(f, 'KeyF');
      click(f, ally.pos);
      click(f, ally.pos);
      expect(st.skylarks).toMatchObject([{ pos: ally.pos, by: u.id }]);
    });

    it('аудит PR #1333: доки грає хід демонів, число старе, а зона останнього ходу не в тумані; з кадром кінця — гасне', () => {
      const { f, st, u } = withLark();
      const at = { x: 12, y: 8 };
      const foe = makeEnemy('demon', 'a97', 0, { x: 15, y: 8 });
      st.units.push(foe);
      st.skylarks = [{ pos: at, side: 'player', by: u.id, left: 2 }];
      // хід загону скінчився, демон перейшов у зоні, почався новий хід загону
      const turn = (from: { x: number; y: number }): number => {
        f.battle.renderBattle();
        const prev = st.log.length;
        endTurn(st);
        st.log.push({ type: 'move', unitId: foe.id, from, to: foe.pos });
        st.log.push({ type: 'shot', shooterId: u.id, targetId: foe.id, mode: 'snap', hit: false, damage: 0 });
        endTurn(st);
        f.pushed.length = 0;
        f.battle.enqueueAnims(prev);
        f.queue.splice(0, f.queue.length, ...f.pushed);
        f.battle.alienTurnDone(prev, '');
        return drawnZones(f);
      };
      const count = (n: number): boolean => ops.some((o) => o.startsWith(`fillText(${n},`));
      expect([turn({ x: 16, y: 8 }), st.skylarks[0]!.left, count(2), count(1)]).toEqual([1, 1, true, false]);
      const skip = (): string => {
        f.queue.length = 0;
        f.input.onKeyDown({ code: 'Escape', key: 'Escape', preventDefault: vi.fn() } as unknown as KeyboardEvent);
        f.battle.renderBattle();
        return document.getElementById('bturn')!.textContent!;
      };
      expect(skip()).toContain('Демонів у полі зору: 1'); // пропуск — число вже нове
      expect([drawnZones(f), count(2), count(1)]).toEqual([1, false, true]);
      st.skylarks!.push({ pos: { x: 17, y: 17 }, side: 'player', by: 's8', left: 2 }); // другий апарат світить далі
      expect([turn({ x: 16, y: 8 }), st.skylarks!.length, count(1), count(2)]).toEqual([2, 1, true, true]);
      expect(f.pushed.map((a) => a.kind)).toContain('move'); // демон іде зоною згаслого — хід видно
      expect(f.pushed.find((x) => x.kind === 'dnum')).toMatchObject({ miss: true }); // і промах по ньому
      // на полі видно демона, якого показує згаслий; за ним — тінь, як і доти. Стан уже без апарата
      const frame = (): { cells: { x: number; y: number; visible: boolean }[] } => f.paint.mock.lastCall![1];
      const lit = (x: number, y = 8): boolean => frame().cells.find((c) => c.x === x && c.y === y)!.visible;
      expect([lit(15), lit(16), lit(18, 18), sideSees(st, 'player', foe.pos)]).toEqual([true, false, true, false]);
      expect(vis(f).has('15,8')).toBe(true); // за цими клітинками рядки пише журнал
      f.queue.splice(0, f.queue.length, { ...f.queue.at(-1)!, start: 0 }); // кадр кінця пішов — зони вже немає
      expect([f.queue[0]!.kind, drawnZones(f), lit(15)]).toEqual(['skylark', 1, false]);
      expect(skip()).toContain('Демонів у полі зору: 0'); // підсумок — за полем, яке гравець бачить тепер
    });

    it('зона — ті самі клітинки, що відкриває апарат: квадрат радіуса 4 без закритого стіною', () => {
      const { st } = withLark();
      expect(skylarkZone(st, { x: 8, y: 8 }).size).toBe(81);
      st.map = { ...st.map, blocked: new Set(['8,7']) };
      const zone = skylarkZone(st, { x: 8, y: 8 });
      expect([zone.has('8,7'), zone.has('8,5'), zone.has('8,11')]).toEqual([true, false, true]);
    });

    it('EARS 4: ворог далі власного огляду, видний лише через «Жайвора», — ціль «Голки»; без нього постріл не виходить', () => {
      const { f, st, u } = withLark();
      const foe = makeEnemy('demon', 'a97', 0, { x: 15, y: 8 });
      st.units.push(foe);
      u.weapon = { ...WEAPONS.sniper };
      const shoot = (): number => {
        const shots = st.log.filter((e) => e.type === 'shot').length;
        key(f, 'Digit2');
        click(f, foe.pos);
        click(f, foe.pos);
        f.input.disarm();
        return st.log.filter((e) => e.type === 'shot').length - shots;
      };
      expect(sideSees(st, 'player', foe.pos)).toBe(false);
      expect(shoot()).toBe(0);
      st.skylarks = [{ pos: { x: 11, y: 8 }, side: 'player', by: u.id, left: 2 }];
      f.battle.renderBattle();
      expect(vis(f).has('15,8')).toBe(true);
      u.ap = 12;
      expect(shoot()).toBe(1);
    });
    const vis = (f: Fixture): ReadonlySet<string> => f.battle.visibleCells();
  });

  // ADR-0368 п. 17, 33, 40, 41; EARS 1, 14, 17, 19
  describe('п83.4: «Кріт» і «Пастка Розриву» в бою', () => {
    // «Кріт» — у вибраного; поле без стін, загін у стовпчик ліворуч, єдиний ворог — у далекому кутку
    function withMole(): { f: Fixture; st: GameState; u: Unit } {
      const f = makeFixture();
      const st = f.ui.mission!.state;
      st.map = { ...st.map, blocked: new Set(), low: new Set(), water: undefined, vision: undefined, balconies: undefined };
      st.units = st.units.filter((x) => x.side === 'player');
      st.units.forEach((x, i) => (x.pos = { x: 0, y: 8 + i }));
      const u = st.units[0]!;
      st.units.push(makeEnemy('demon', 'a96', 0, { x: 19, y: 19 }));
      st.items = { [u.id]: { medkit: false, grenade: false, mole: true } };
      f.ui.selectedId = u.id;
      f.battle.renderBattle();
      return { f, st, u };
    }
    const rift = (x: number, y: number, seen = true): Trap => ({
      kind: 'rift',
      side: 'alien',
      by: 'rift-trap',
      pos: { x, y },
      ...(seen && { seen: true as const }),
    });
    const hover = (f: Fixture, x: number, y: number): void =>
      f.input.battleCanvasHover({ clientX: x * 48 + 24, clientY: y * 48 + 24 } as MouseEvent);
    const drawn = (f: Fixture): string[] => {
      ops.length = 0;
      f.battle.renderBattle();
      return ops;
    };
    const CROSS = 'strokeStyle=rgba(255,159,64,0.8)'; // пунктир вибуху — як у гранати
    // клітинки, на яких поле малює фігуру «Крота» чи знак пастки
    const figures = (f: Fixture, kind: Trap['kind']): string[] => {
      const all = drawn(f);
      const mark = kind === 'mole' ? 'fillRect(-11.5,-9.2,23,18.5)' : 'arc(0,0,15,0,';
      return all.flatMap((o, i) => {
        if (!o.startsWith(mark)) return [];
        const [x, y] = all
          .slice(0, i)
          .filter((q) => q.startsWith('translate('))
          .at(-1)!
          .match(/[\d.]+/g)!
          .map(Number);
        return [(x! - 24) / 48 + ',' + (y! - 24) / 48];
      });
    };

    it('кнопка — лише коли його взяв хоч хтось; причини — немає, витрачено, мало AP; X каже те саме словами', () => {
      const { f, st, u } = withMole();
      const other = st.units[1]!;
      expect([btn('btn-tactics').hidden, btn('btn-mole').hidden, btn('btn-mole').disabled]).toEqual([false, false, false]);
      f.ui.selectedId = other.id;
      f.battle.renderBattle();
      expect(tacticReason(st, other, 'mole')).toBe('немає');
      expect(btn('btn-mole').title).toMatch(/ — «Крота» немає при оперативникові$/);
      key(f, 'KeyX');
      expect(f.binfo()).toContain(': «Крота» немає (видайте у вікні спорядження перед вильотом).');
      f.ui.selectedId = u.id;
      u.ap = MOLE_AP - 1;
      expect(tacticReason(st, u, 'mole')).toBe('мало AP');
      key(f, 'KeyX');
      expect(f.binfo()).toBe('✗ Недостатньо очок дій для «Крота»');
      u.ap = 10;
      st.items![u.id]!.mole = false;
      expect(tacticReason(st, u, 'mole')).toBe('витрачено');
      key(f, 'KeyX');
      expect(f.binfo()).toContain('«Крота» вже пущено.');
      expect(f.ui.itemMode).toBeNull();
      delete st.items![u.id]!.mole;
      f.battle.renderBattle();
      expect([btn('btn-tactics').hidden, btn('btn-mole').hidden]).toEqual([true, true]);
    });

    it('Ctrl + X — вирізання, «Крота» не зводить; X зводить; відмови клітинок — словами ядра, режим лишається', () => {
      const { f, st, u } = withMole();
      f.input.onKeyDown({ code: 'KeyX', key: 'x', ctrlKey: true } as unknown as KeyboardEvent);
      expect(f.ui.itemMode).toBeNull();
      st.map = { ...st.map, blocked: new Set(['4,8']) };
      st.traps = [rift(3, 10), rift(3, 11, false), { kind: 'mole', side: 'player', by: u.id, pos: { x: 1, y: 11 } }];
      const foe = makeEnemy('demon', 'a97', 0, { x: 2, y: 9 });
      st.units.push(foe);
      const cells = moleCells(st, u);
      expect([cells.has(MOLE_RANGE + ',9'), cells.has(MOLE_RANGE + 1 + ',9'), cells.has('4,8'), cells.has('5,8')]).toEqual([
        true,
        false,
        false,
        false,
      ]);
      expect([cells.has('0,9'), cells.has('2,9'), cells.has('3,10'), cells.has('1,11')]).toEqual([false, false, false, false]); // свій, видимий ворог, помічена пастка, своя міна
      expect(cells.has('3,11')).toBe(true); // непомічену гравець не знає — і поле її не видає
      key(f, 'KeyX');
      expect(f.ui.itemMode).toBe('mole');
      expect(f.binfo()).toBe('«Кріт»: тапніть клітинку (≤6) — повторний тап у неї — пуск (4 AP).');
      expect(btn('btn-tactics').classList.contains('armed')).toBe(true);
      for (const c of [{ x: 7, y: 9 }, { x: 5, y: 8 }, foe.pos]) {
        click(f, c);
        expect(f.binfo()).toMatch(/^✗ /);
      }
      expect([f.ui.itemMode, f.ui.tapCell, st.log.some((e) => e.type === 'mole')]).toEqual(['mole', null, false]);
    });

    it('хрест вибуху — під вказівником і під обраною клітинкою; другий тап пускає: предмет, AP, кадр, рядок, фігура на полі й у тумані', () => {
      const { f, st, u } = withMole();
      const far = 'fillRect(' + (MOLE_RANGE * 48 + 1) + ',433,46,46)'; // край дальності; пішки туди не дійти
      u.ap = MOLE_AP;
      expect(drawn(f)).not.toContain(far);
      key(f, 'KeyX');
      expect(drawn(f)).toContain(far);
      expect(ops).not.toContain(CROSS);
      hover(f, 5, 9);
      expect(f.ui.aimCell).toEqual({ x: 5, y: 9 });
      expect(drawn(f)).toContain(CROSS);
      hover(f, 9, 9); // задалеко
      expect(drawn(f)).not.toContain(CROSS);
      click(f, { x: 5, y: 9 });
      expect(f.binfo()).toBe('Повторний тап у цю клітинку — пуск (4 AP).');
      expect(drawn(f)).toContain(CROSS);
      expect(st.traps ?? []).toEqual([]);
      const ap = u.ap;
      click(f, { x: 5, y: 9 });
      expect(st.traps).toEqual([{ kind: 'mole', pos: { x: 5, y: 9 }, side: 'player', by: u.id }]);
      expect([f.ui.itemMode, f.ui.tapCell, f.ui.aimCell, st.items![u.id]!.mole, u.ap]).toEqual([null, null, null, false, ap - MOLE_AP]);
      expect(f.binfo()).toMatch(/ пусти(в|ла) «Крота»\. AP \d+\/\d+\.$/);
      expect(f.pushed.at(-1)).toMatchObject({ kind: 'trap', trap: 'mole', at: { x: 5, y: 9 }, from: u.pos });
      expect(figures(f, 'mole')).toEqual(['5,9']);
      f.queue.push(f.pushed.at(-1)!); // кадр пуску ще грає — на полі її немає
      expect(figures(f, 'mole')).toEqual([]);
      f.queue.length = 0;
      st.units.forEach((x) => (x.side === 'player' ? (x.pos = { ...x.pos, x: 19 }) : x));
      f.battle.renderBattle();
      expect(sideSees(st, 'player', { x: 5, y: 9 })).toBe(false);
      expect(figures(f, 'mole')).toEqual(['5,9']);
    });

    it('останній ворог стояв там у тумані — міна вибухає одразу, і бій скінчено', () => {
      const { f, st } = withMole();
      st.map = { ...st.map, vision: 3 };
      st.units = st.units.filter((x) => x.side === 'player');
      const foe = makeEnemy('demon', 'a97', 0, { x: 5, y: 9 });
      foe.hp = 1;
      st.units.push(foe);
      f.battle.renderBattle();
      expect(sideSees(st, 'player', foe.pos)).toBe(false);
      key(f, 'KeyX');
      click(f, foe.pos);
      click(f, foe.pos);
      expect(foe.alive).toBe(false);
      expect(f.ui.battleResult).not.toBeNull();
    });

    it('ворог у тумані на поміченій пастці себе не видає: наведення з ним і без нього — те саме, в обох режимах', () => {
      const { f, st } = withMole();
      st.map = { ...st.map, vision: 4 };
      st.traps = [rift(8, 8)];
      const look = (): unknown[] => {
        f.battle.renderBattle();
        hover(f, 9, 9);
        hover(f, 8, 8);
        const hint = f.binfo();
        f.input.armFire('snap');
        hover(f, 8, 8);
        const aim = f.ui.aimCell;
        f.input.disarm();
        return [hint, aim];
      };
      const clear = look();
      expect(clear).toEqual([expect.stringContaining('Пастка Розриву: крок на неї'), { x: 8, y: 8 }]);
      const foe = makeEnemy('demon', 'a97', 0, { x: 8, y: 8 });
      st.units.push(foe);
      expect(sideSees(st, 'player', foe.pos)).toBe(false);
      expect(look()).toEqual(clear);
      st.map = { ...st.map, vision: undefined }; // видно — наведення вже про ворога
      expect(look()).toEqual([expect.not.stringContaining('Пастка'), foe.pos]);
    });

    it('аудит PR #1347: «Стрибок» останнього бійця на непомічену пастку — бій скінчено одразу', () => {
      const { f, st, u } = withMole();
      st.units = st.units.filter((x) => x === u || x.side === 'alien');
      st.items = { [u.id]: { medkit: false, grenade: false, loot: 'blink' } };
      st.traps = [rift(3, 8, false)];
      u.hp = 1;
      f.battle.renderBattle();
      key(f, 'KeyB');
      click(f, { x: 3, y: 8 });
      expect(f.ui.battleResult).toBeNull();
      click(f, { x: 3, y: 8 });
      expect(u.alive).toBe(false);
      expect(f.ui.battleResult).not.toBeNull();
    });

    it('помічена пастка: знак на полі, підказка наведенням і тапом; непоміченої не видно ні знаком, ні словом', () => {
      const { f, st } = withMole();
      st.traps = [rift(3, 9), rift(3, 11, false)];
      expect(figures(f, 'rift')).toEqual(['3,9']);
      const hint = 'Пастка Розриву: крок на неї — вибух хрестом 3–5; постріл знімає';
      hover(f, 3, 9);
      expect(f.binfo()).toBe(hint);
      hover(f, 3, 11);
      expect(f.binfo()).not.toContain('Пастка');
      click(f, { x: 3, y: 11 });
      expect(f.binfo()).not.toContain('Пастка');
      click(f, { x: 3, y: 9 });
      expect(f.binfo()).toBe(hint);
      expect(f.ui.tapCell).toEqual({ x: 3, y: 9 }); // шлях на неї — другим тапом, як на будь-яку клітинку
    });

    it('п84.3 (#1352): «Кріт» на поміченій пастці — знак ×1,12, поверх нього міна ×0,55; окремо — обидва звичайні', () => {
      const { f, st, u } = withMole();
      const mine = (x: number, y: number): Trap => ({ kind: 'mole', side: 'player', by: u.id, pos: { x, y } });
      const scales = (): string[] => drawn(f).filter((o) => /^scale\((1\.12|0\.55),/.test(o));
      st.traps = [mine(4, 9), rift(3, 9)];
      expect(scales()).toEqual([]);
      expect([figures(f, 'mole'), figures(f, 'rift')]).toEqual([['4,9'], ['3,9']]);
      st.traps = [mine(3, 9), rift(3, 9)]; // порядок у стані не важить: міна — поверх знака
      expect(scales()).toEqual(['scale(1.12,1.12)', 'scale(0.55,0.55)']);
      st.traps = [mine(3, 9), rift(3, 10)]; // сусідні клітинки — не пара
      expect(scales()).toEqual([]);
      st.traps = [mine(3, 9), rift(3, 9, false)]; // непомічена пастка себе не видає
      expect(scales()).toEqual([]);
    });

    it('п84.3: ⚑ зі знаком «?» — підказка наведенням і тапом; розрізнений — без неї', () => {
      const { f, st } = withMole();
      const [real, fake] = [
        { x: 3, y: 9 },
        { x: 3, y: 11 },
      ];
      const w = { warnAfter: 1, count: 1, pick: () => [], make: () => makeEnemy('demon', 'w1', 0, real), twin: true };
      const wave = { ...w, turns: 1, done: false, cells: [real], fake };
      st.objective = { kind: 'defense', id: 'g', turns: 8, waves: [wave] } as unknown as GameState['objective'];
      const hint = 'Розрив? Один із двох хибний — гляньте бійцем чи «Жайвором».';
      for (const c of [real, fake]) {
        hover(f, c.x, c.y);
        expect(f.binfo()).toBe(hint);
        hover(f, 9, 9);
        expect(f.binfo()).not.toBe(hint);
        click(f, c);
        expect([f.binfo(), f.ui.tapCell]).toEqual([hint, c]);
      }
      st.map = { ...st.map, blocked: new Set(['2,8', '2,9', '2,10', '3,8', '3,10', '4,8', '4,9', '4,10']) }; // дороги до ⚑ немає
      hover(f, 9, 9);
      click(f, real);
      expect(f.binfo()).toBe(hint);
      delete (wave as { fake?: unknown }).fake;
      click(f, real);
      expect(f.binfo()).toBe('Туди не дістатись.');
      hover(f, 9, 9);
      hover(f, real.x, real.y);
      expect(f.binfo()).not.toBe(hint);
    });

    it('EARS 14: постріл по пастці — тап-тап: шанс, постріл, «знято»; далеко й за стіною — причина, AP цілі', () => {
      const { f, st, u } = withMole();
      st.traps = [rift(4, 8)];
      st.rng = () => 0; // влучання
      const frames = (): number => drawn(f).filter((o) => o === 'strokeStyle=' + TARGET_FRAME_COLOR).length;
      expect(frames()).toBe(0);
      f.input.armFire('snap');
      expect(frames()).toBeGreaterThan(0); // помічена пастка — обведена ціль
      f.ui.itemMode = 'precise'; // «Точний постріл» — лише по ворогові
      hover(f, 4, 8);
      click(f, { x: 4, y: 8 });
      expect([f.ui.aimCell, f.binfo().includes('пастку — постріл')]).toEqual([null, false]);
      f.input.disarm();
      f.input.armFire('snap');
      const range = u.weapon.range;
      const ap = u.ap;
      u.weapon = { ...u.weapon, range: 3 };
      click(f, { x: 4, y: 8 });
      expect(f.binfo()).toBe('Пастка поза дальністю зброї (3 клітинок).');
      u.weapon = { ...u.weapon, range };
      st.map = { ...st.map, blocked: new Set(['2,8']) };
      click(f, { x: 4, y: 8 });
      expect(f.binfo()).toBe('Немає лінії вогню до пастки.');
      st.map = { ...st.map, blocked: new Set() };
      expect([u.ap, f.ui.tapCell]).toEqual([ap, null]);
      hover(f, 4, 8);
      expect(f.ui.aimCell).toEqual({ x: 4, y: 8 });
      click(f, { x: 4, y: 8 });
      expect(f.binfo()).toMatch(/^~\d+% · повторний тап у пастку — постріл \(швидкий\)\.$/);
      expect(drawn(f).some((o) => /^fillText\(~\d+/.test(o))).toBe(true); // мітка шансу над пасткою
      click(f, { x: 4, y: 8 });
      expect(st.traps ?? []).toEqual([]);
      expect(f.binfo()).toMatch(/ → Пастка Розриву \(швидкий\): знято\. AP \d+\/\d+\.$/);
      expect(f.pushed.map((a) => a.kind)).toEqual(['tracer', 'trap']);
      expect(f.pushed.at(-1)).toMatchObject({ trap: 'rift', gone: true });
    });

    it('видимий ворог на пастці має перевагу: тап у режимі пострілу — по ньому, пастка лишається', () => {
      const { f, st } = withMole();
      const foe = makeEnemy('demon', 'a97', 0, { x: 4, y: 8 });
      st.units.push(foe);
      st.traps = [rift(4, 8)];
      f.battle.renderBattle();
      f.input.armFire('snap');
      click(f, foe.pos);
      click(f, foe.pos);
      expect(st.log.map((e) => e.type)).toContain('shot');
      expect(st.log.map((e) => e.type)).not.toContain('barrel_shot');
      expect(st.traps).toHaveLength(1);
    });

    it('чужий вибух і спрацювання, що чекають у черзі, речі з поля не прибирають; їхній кадр — прибирає', () => {
      const { f, st, u } = withMole();
      st.traps = [{ kind: 'mole', side: 'player', by: u.id, pos: { x: 5, y: 9 } }];
      expect(figures(f, 'mole')).toEqual(['5,9']);
      const boom = makeBoomAnim({ x: 5, y: 9 }, undefined, 'mole');
      delete st.traps;
      f.queue.push(makeTracerAnim('player', { x: 0, y: 8 }, { x: 5, y: 9 }, true), boom);
      expect(figures(f, 'mole')).toEqual(['5,9']);
      f.queue.shift();
      expect(figures(f, 'mole')).toEqual([]);
    });
  });

  // ADR-0379 п. 11, 13, 17, 20; EARS 3, 9
  describe('п90.3: Погляд Розриву й збитий «Жайвір» у бою', () => {
    // поле без стін, загін у стовпчик ліворуч, єдиний ворог — заклинач у далекому кутку; знак — на досяжній пострілом клітинці
    const at = { x: 6, y: 9 };
    function withSight(): { f: Fixture; st: GameState; u: Unit; foe: Unit } {
      const f = makeFixture();
      const st = f.ui.mission!.state;
      st.map = {
        ...st.map,
        blocked: new Set(),
        low: new Set(),
        barrels: undefined,
        water: undefined,
        vision: undefined,
        balconies: undefined,
      };
      st.units = st.units.filter((x) => x.side === 'player');
      st.units.forEach((x, i) => (x.pos = { x: 0, y: 8 + i }));
      const foe = makeEnemy('caster', 'a96', 0, { x: 19, y: 19 });
      st.units.push(foe);
      st.skylarks = [{ pos: { ...at }, side: 'alien', by: foe.id, left: 2 }];
      const u = st.units[0]!;
      u.ap = 10;
      f.ui.selectedId = u.id;
      f.battle.renderBattle();
      return { f, st, u, foe };
    }
    const hover = (f: Fixture, c: { x: number; y: number }): void =>
      f.input.battleCanvasHover({ clientX: c.x * 48 + 24, clientY: c.y * 48 + 24 } as MouseEvent);
    const drawn = (f: Fixture): string[] => {
      ops.length = 0;
      f.battle.renderBattle();
      return ops;
    };
    const [OWN, FOE] = ['setLineDash(7,5)', 'setLineDash(5,4)']; // пунктир зони апарата загону й знака демонів
    const count = (list: string[], o: string): number => list.filter((x) => x === o).length;
    const number = (list: string[]): string[] => list.filter((o) => /^fillText\([12],/.test(o)).map((o) => o[9]!);
    const HINT = 'Погляд Розриву: демони бачать у радіусі 4; постріл знімає';

    it('знак демонів — своїм виглядом, із числом і пунктиром зони, і в тумані; туману зона не знімає', () => {
      const { f, st } = withSight();
      expect([count(drawn(f), FOE), count(ops, OWN), number(ops)]).toEqual([1, 0, ['2']]);
      const seen = f.battle.visibleCells().size;
      st.map = { ...st.map, vision: 3 };
      st.skylarks![0]!.pos = { x: 15, y: 4 };
      expect(sideSees(st, 'player', { x: 15, y: 4 })).toBe(false);
      expect([count(drawn(f), FOE), number(ops)]).toEqual([1, ['2']]);
      expect(f.battle.visibleCells().has('15,4')).toBe(false);
      expect(f.battle.visibleCells().size).toBeLessThan(seen);
      st.skylarks!.push({ pos: { x: 4, y: 4 }, side: 'player', by: st.units[1]!.id, left: 1 });
      expect([count(drawn(f), FOE), count(ops, OWN), number(ops).sort()]).toEqual([1, 1, ['1', '2']]);
      // «Жайвір» над тією самою клітинкою — число знака ліворуч від його числа, а не під ним
      const x = (n: number): number => Number(ops.find((o) => o.startsWith(`fillText(${n},`))!.split(',')[1]);
      expect(x(2)).toBeGreaterThan(x(1));
      st.skylarks![0]!.pos = { x: 4, y: 4 };
      drawn(f);
      expect(x(1) - x(2)).toBe(30);
    });

    it('зона знака — огляд демонів; демона в тумані її тінь не видає, видимий тінь кидає', () => {
      const { st } = withSight();
      st.map = { ...st.map, vision: 3 };
      const sign = { x: 6, y: 9 };
      expect(riftSightZone(st, sign).size).toBe(81);
      const demon = makeEnemy('demon', 'a97', 0, { x: 7, y: 9 });
      st.units.push(demon);
      expect([sideSees(st, 'player', demon.pos), riftSightZone(st, sign).size]).toEqual([false, 81]);
      const clear = { ...st, map: { ...st.map, vision: undefined } }; // новий об'єкт: кеш огляду не знає про vision
      expect([sideSees(clear, 'player', demon.pos), riftSightZone(clear, sign).has('9,9')]).toEqual([true, false]);
      // боєць, якого демони не бачать, їхнього огляду не закриває: клітинки за ним — у зоні
      const own = {
        ...st,
        skylarks: undefined,
        units: [
          { ...st.units[0]!, pos: { x: 7, y: 9 } },
          { ...st.units[1]!, pos: { x: 19, y: 1 } },
        ],
      };
      expect(riftSightZone(own, sign).has('9,9')).toBe(true);
    });

    it('підказка — наведенням і тапом; над бійцем загону й під видимим ворогом — ні', () => {
      const { f, st, foe } = withSight();
      hover(f, at);
      expect(f.binfo()).toBe(HINT);
      hover(f, { x: 9, y: 12 });
      expect(f.binfo()).not.toBe(HINT);
      click(f, at);
      expect([f.binfo(), f.ui.tapCell]).toEqual([HINT, at]);
      const own = st.units[2]!;
      st.skylarks![0]!.pos = { ...own.pos };
      hover(f, { x: 9, y: 12 });
      hover(f, own.pos);
      expect(f.binfo()).not.toBe(HINT);
      click(f, own.pos);
      expect(f.ui.selectedId).toBe(own.id);
      st.skylarks![0]!.pos = { ...at };
      foe.pos = { ...at };
      f.battle.renderBattle();
      hover(f, { x: 9, y: 12 });
      hover(f, at);
      expect(f.binfo()).not.toBe(HINT);
    });

    it('у режимі пострілу знак — ціль: рамка, шанс, підтвердження, другий тап стріляє; влучив — знака немає, кадр і рядок', () => {
      const { f, st, u } = withSight();
      const frame = 'strokeStyle=' + TARGET_FRAME_COLOR;
      expect(count(drawn(f), frame)).toBe(0);
      key(f, 'Digit2');
      expect(count(drawn(f), frame)).toBeGreaterThan(0);
      hover(f, at);
      expect(f.ui.aimCell).toEqual(at);
      expect(drawn(f).some((o) => /^fillText\(~\d+/.test(o))).toBe(true);
      click(f, at);
      expect(f.binfo()).toMatch(/^~\d+% · повторний тап у знак — постріл \(прицільний\)\.$/);
      expect(st.log.some((e) => e.type === 'barrel_shot')).toBe(false);
      st.rng = () => 0.999;
      click(f, at);
      expect(f.binfo()).toMatch(/ → Погляд Розриву \(прицільний\): промах\. AP \d+\/\d+\.$/);
      expect([st.skylarks!.length, f.pushed.some((a) => a.kind === 'sight')]).toEqual([1, false]);
      u.ap = 10;
      st.rng = () => 0;
      key(f, 'Digit2');
      click(f, at);
      click(f, at);
      expect(f.binfo()).toMatch(/ → Погляд Розриву \(прицільний\): знято\. AP \d+\/\d+\.$/);
      expect(st.skylarks).toBeUndefined();
      expect(f.pushed.at(-1)).toMatchObject({ kind: 'sight', at, shot: true });
      expect([f.ui.fireMode, f.ui.tapCell, f.ui.aimCell]).toEqual([null, null, null]);
      expect(count(drawn(f), FOE)).toBe(0);
      f.queue.push(f.pushed.at(-1)!); // кадр кінця ще чекає — знак стоїть
      expect(count(drawn(f), FOE)).toBe(1);
    });

    it('далеко й без лінії — причина, постріл не йде; «Точний постріл» знака не бере', () => {
      const { f, st, u } = withSight();
      key(f, 'Digit1');
      st.skylarks![0]!.pos = { x: u.weapon.range + 1, y: 8 };
      hover(f, st.skylarks![0]!.pos);
      expect(f.ui.aimCell).toBeNull();
      click(f, st.skylarks![0]!.pos);
      expect(f.binfo()).toBe(`Знак поза дальністю зброї (${u.weapon.range} клітинок).`);
      st.map = { ...st.map, blocked: new Set(['3,8']) };
      st.skylarks![0]!.pos = { x: 6, y: 8 };
      click(f, { x: 6, y: 8 });
      expect([f.binfo(), f.ui.tapCell]).toEqual(['Немає лінії вогню до знака.', null]);
      expect(validCellTargets(st, u, f.battle.visibleCells())).toEqual([]);
      st.map = { ...st.map, blocked: new Set() };
      expect(validCellTargets(st, u, f.battle.visibleCells())).toEqual([{ x: 6, y: 8 }]);
      st.skylarks![0]!.pos = { x: u.weapon.range + 1, y: 8 };
      expect(validCellTargets(st, u, f.battle.visibleCells())).toEqual([]);
      st.skylarks![0]!.pos = { x: 6, y: 8 };
      f.ui.itemMode = 'precise';
      hover(f, { x: 6, y: 8 });
      expect(f.ui.aimCell).toBeNull();
    });

    it('помічена пастка під знаком — ціль перша; далі знак', () => {
      const { f, st, u } = withSight();
      st.traps = [{ kind: 'rift', side: 'alien', by: 'rift-trap', pos: { ...at }, seen: true }];
      hover(f, at);
      expect(f.binfo()).toContain('Пастка Розриву: крок на неї');
      st.rng = () => 0;
      const shoot = (): string => {
        u.ap = 10;
        key(f, 'Digit2');
        click(f, at);
        click(f, at);
        return f.binfo();
      };
      expect(shoot()).toContain('→ Пастка Розриву');
      expect(st.skylarks).toHaveLength(1);
      expect(shoot()).toContain('→ Погляд Розриву');
    });

    it('хід демонів: Око збиває «Жайвора» — промінь, падіння; до кадру падіння апарат стоїть зі своїм числом, далі зона гасне', () => {
      const { f, st, foe } = withSight();
      st.units = st.units.filter((x) => x !== foe);
      const eye = makeEnemy('eye', 'a95', 0, { x: 17, y: 8 });
      const later = makeEnemy('demon', 'a94', 0, { x: 13, y: 12 });
      st.units.push(eye, later);
      st.map = { ...st.map, vision: 5 };
      const over = { x: 12, y: 8 };
      st.skylarks = [{ pos: over, side: 'player', by: st.units[0]!.id, left: 2 }];
      st.answers = true;
      st.rng = () => 0;
      f.battle.renderBattle();
      const prev = st.log.length;
      endTurn(st);
      st.log.push({ type: 'barrel_shot', shooterId: eye.id, pos: over, mode: 'aimed', hit: true, lark: true });
      st.log.push({ type: 'skylark_end', pos: over, shot: true });
      delete st.skylarks;
      const sets = f.battle.sightsFrom(prev);
      expect(sets.map((s) => s.has('13,12'))).toEqual([true, false]); // до падіння видно, після — туман
      // журнал: рядок до падіння бачить ворога, після — ні; без місця події — зараз
      const [down, end] = [st.log.length - 1, st.log.length];
      expect([prev, down, end].map((i) => f.battle.cellSeen({ x: 13, y: 12 }, i))).toEqual([true, true, false]);
      expect([prev, down, end, undefined].map((i) => f.battle.unitSeen(later.id, i))).toEqual([true, true, false, false]);
      expect([f.battle.unitSeen(st.units[0]!.id, end), f.battle.unitSeen('немає')]).toEqual([true, true]);
      f.pushed.length = 0;
      f.battle.enqueueAnims(prev);
      expect(f.pushed.map((a) => a.kind)).toEqual(['tracer', 'skylark']);
      expect(f.pushed[1]).toMatchObject({ at: over, shot: {} });
      f.queue.splice(0, f.queue.length, ...f.pushed);
      f.battle.alienTurnDone(prev, '');
      expect([count(drawn(f), OWN), number(ops)]).toEqual([1, ['2']]);
      expect(f.battle.visibleCells().has('13,12')).toBe(true);
      f.queue.splice(0, f.queue.length, { ...f.pushed[1]!, start: 0 });
      expect([count(drawn(f), OWN), f.battle.visibleCells().has('13,12')]).toEqual([0, false]);
    });

    it('новий знак — кадр появи, доки він чекає, на полі знака немає; число — з ядра', () => {
      const { f, st, foe } = withSight();
      const prev = st.log.length;
      st.log.push({ type: 'rift_sight', unitId: foe.id, pos: at });
      f.battle.enqueueAnims(prev);
      expect(f.pushed.at(-1)).toMatchObject({ kind: 'sight', by: foe.id, at });
      f.queue.push(f.pushed.at(-1)!);
      expect(count(drawn(f), FOE)).toBe(0);
      f.queue.length = 0;
      expect(count(drawn(f), FOE)).toBe(1);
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
          jetCells(st, u.pos, d, u.weapon.jet!.range).length > 0 &&
          !st.units.some((x) => x.alive && x.pos.x === u.pos.x + d.x && x.pos.y === u.pos.y + d.y)
      );
      expect(dirs.length).toBeGreaterThan(1);
      const at = (d: { x: number; y: number }) => ({ x: u.pos.x + d.x, y: u.pos.y + d.y });
      // ADR-0376 п. 7: клітинок у підтвердженні — за струменем (зі «Стволом» — 4), а не за далекістю пострілу
      dirs.sort((a, b) => jetCells(st, u.pos, b, 9).length - jetCells(st, u.pos, a, 9).length);
      expect(jetCells(st, u.pos, dirs[0], 9).length).toBeGreaterThan(4);
      for (const [weapon, cells] of [
        [weaponWith('jet', 'long-barrel'), 'Струмінь — 4 клітинки'],
        [WEAPONS.jet, 'Струмінь — 3 клітинки'],
      ] as const) {
        u.weapon = { ...weapon };
        f.ui.tapCell = null;
        click(f, at(dirs[0]));
        expect(f.binfo()).toContain(cells);
      }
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
});

// src/ui/ritual-p36-7.test.ts — п36.7 (ADR-0270; аудит PR #724): бій «Обряду» й фіналу «Зірвати ритуал» на сторінці —
// смуга контексту, плитка «Коло» з причиною, рядок «Коло зруйновано», рамок зони немає, наслідки бою й банер.
describe('toolbar: ritual-p36-7', () => {
  const ops: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, p) => {
        if (p === 'canvas') return { width: 960, height: 960 };
        if (p === 'measureText') return () => ({ width: 100 });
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
    <div id="bctx"><b id="bctx-kind">—</b><b id="bctx-turn">—</b><b id="bctx-relay" class="hidden"></b></div>
    <div id="bsquad"></div><div id="benemy" class="hidden"></div><div id="bresult"></div>
    <canvas id="battle" width="960" height="960"></canvas>
    <div id="binfo">—</div><div id="bturn" class="hidden"></div>
    <div id="btoolbar"></div>`;
    createToolbar(document.getElementById('btoolbar')!, { onAction: () => {} });
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
    proto.getContext = () => ctx;
  }

  function inBetrayal(): Party {
    const p = createParty(42);
    const tick = (): void => campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
    p.research.completed.push('gate-key');
    p.geo.minute = 600;
    p.campaign.threat = 30;
    completeGate(p, 'перемога');
    enterSecondGoal(p);
    for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
    tick();
    p.geo.minute = 6000;
    completeHeart(p, 'перемога');
    enterThirdGoal(p);
    for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
    p.geo.minute = 9000;
    completeFinale(p, 'перемога', 5);
    enterBetrayal(p);
    p.campaign.threat = 10;
    while (p.campaign.betrayal!.rite === undefined) {
      p.geo.minute = geoDay(p.geo) * 1440;
      tick();
    }
    return p;
  }

  function fixture(party: Party) {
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
    const deps: BattleDeps = {
      getParty: () => party,
      journal: vi.fn(),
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
    const input = createInput(ui, battle, {
      renderAll: () => battle.renderBattle(),
      autoBusy: () => false,
      confirmLastEvac: vi.fn(),
      overlayOpen: () => false,
    });
    return { ui, battle, input, deps, binfo: () => document.getElementById('binfo')!.textContent ?? '' };
  }

  const btn = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;
  const fighters = (st: GameState) => st.units.filter((u) => u.side === 'player' && u.alive);

  beforeEach(() => {
    setupDom();
    ops.length = 0;
    initPixelSprites((w, h) => ({ width: w, height: h, getContext: () => ctx }));
  });

  describe('п36.7: бій «Обряду»', () => {
    it('смуга — «Обряд»; перемога — слід і банер', () => {
      const p = inBetrayal();
      const f = fixture(p);
      f.battle.launchRite();
      f.battle.renderBattle();
      expect(document.getElementById('bctx-kind')!.textContent).toBe('Обряд');
      // в «Обряді» евакуація є — рамки зони висадки на канві (той самий детектор, що у фіналі)
      expect(
        ops.filter((o) => o.startsWith('strokeRect(') && o.endsWith(',' + (BCELL - 5) + ',' + (BCELL - 5) + ')')).length
      ).toBeGreaterThan(0);
      expect(btn('btn-plant').hidden).toBe(true);
      for (const u of f.ui.mission!.state.units) if (u.side === 'alien') u.alive = false;
      f.battle.checkOutcome();
      expect(document.getElementById('bresult')!.textContent).toContain('ОБРЯД ЗІРВАНО ✓ — ЗНАЙДЕНО СЛІД');
      expect(p.campaign.betrayal!.clues).toBe(1);
      expect(p.campaign.betrayal!.rite).toBeUndefined();
    });
  });

  describe('п36.7: фінал «Зірвати ритуал»', () => {
    // п36.9 (ADR-0272; рішення власника «Складному 5 · схвалюю»): ліміт ходів і рядок брифінгу — за пресетом
    // п37.5 (Т.382; рішення власника «Пакет · схвалюю»): «норма» — теж 5, 10 — лише «легкий»
    // Т.493 (ADR-0292; «Пакет · схвалюю»): «норма» й «складний» — 4 ходи
    it('на «складному» й «нормі» — 4 ходи (ліміт ядра й рядок висадки), на «легкому» — 10', () => {
      for (const [preset, turns, text] of [
        ['складний', 4, '4 ходи'],
        ['норма', 4, '4 ходи'],
        ['легкий', 10, '10 ходів'],
      ] as const) {
        const p = inBetrayal();
        p.campaign.preset = preset;
        const b = p.campaign.betrayal!;
        b.suspects = [b.traitor];
        b.clues = 3;
        delete b.rite;
        b.finaleReadyAt = p.geo.minute;
        const f = fixture(p);
        f.battle.launchRitual();
        expect(objectiveOf(f.ui.mission!.state, 'sabotage')!.ritual, preset).toBe(turns);
        expect(f.deps.journal).toHaveBeenCalledWith('▶ Зірвати ритуал: евакуації немає; ' + text + ', щоб зруйнувати 3 кола', '', 'battle');
      }
    });

    it('плитка «Коло», причина «не на колі», рядок «Коло зруйновано», рамок немає; усі кола — перемога', () => {
      const p = inBetrayal();
      const b = p.campaign.betrayal!;
      b.suspects = [b.traitor];
      b.clues = 3;
      delete b.rite;
      b.finaleReadyAt = p.geo.minute;
      const f = fixture(p);
      f.battle.launchRitual();
      const st = f.ui.mission!.state;
      const u = fighters(st)[0]!;
      f.ui.selectedId = u.id;
      ops.length = 0;
      f.battle.renderBattle();
      expect(document.getElementById('bctx-kind')!.textContent).toBe('Зірвати ритуал');
      // без зони висадки й евакуації: рамок клітинки (BCELL − 5) немає
      expect(ops.filter((o) => o.startsWith('strokeRect(') && o.endsWith(',' + (BCELL - 5) + ',' + (BCELL - 5) + ')'))).toEqual([]);
      expect(btn('btn-plant').hidden).toBe(false);
      expect(btn('btn-plant').getAttribute('aria-label')).toBe('Коло');
      expect(btn('btn-plant').querySelector('.tb-cap')!.textContent).toBe('не на колі');
      f.input.onKeyDown({ code: 'KeyC', key: 'KeyC' } as KeyboardEvent);
      expect(f.binfo()).toBe('Коло — не на колі');
      for (const [i, c] of objectiveOf(st, 'sabotage')!.charges.entries()) {
        u.pos = { ...c };
        u.ap = PLANT_AP_COST;
        f.battle.renderBattle();
        f.input.onKeyDown({ code: 'KeyC', key: 'KeyC' } as KeyboardEvent);
        if (i < 2) expect(f.binfo()).toBe('Коло зруйновано — лишилось ' + (2 - i));
      }
      expect(document.getElementById('bresult')!.textContent).toContain('РИТУАЛ ЗІРВАНО ✓ — ЗРАДУ ВИКРИТО');
      expect(p.campaign.status).toBe('перемога');
      expect(b.score).toBeDefined();
    });
  });
});
