// @vitest-environment jsdom
// п33.5 (Т.347; рішення власника «Як радиш, схвалюю»): «Диверсія» на сторінці — плитка «Заряд» (лише в «Диверсії»,
// причина під плиткою, клавіша C), заряди й «Вибух через N» на канві, рядки журналу, банер, вікно «Евакуювати
// останнього?», мета в рядку «Операції», значок, «Як грати».
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { advanceTime, missionTargets } from '../core/geo';
import { PLANT_AP_COST, type GameEvent, type GameState } from '../core/combat';
import { INCIDENT_WINDOW_MINUTES, SABOTAGE_IN_PLAY, SABOTAGE_THREAT, type Incident } from '../core/incidents';
import { SABOTAGE_FUSE } from '../core/mission';
import { createParty, type Party } from '../core/save';
import { INCIDENT_COLORS, SABOTAGE_COLOR, initPixelSprites } from '../render';
import { createBattleUI, evacConfirmText, incidentBanner, type BattleDeps, type BattleUIState } from './battle';
import { createInput } from './input';
import { battleEventText } from './journal';
import { TILE_KEY, TOOLBAR_ACTIONS, createToolbar } from './toolbar';
import { objectiveOf } from '../core/objective';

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
    <div id="bctx"><b id="bctx-kind">—</b><b id="bctx-time">—</b><b id="bctx-turn">—</b></div>
    <div id="bsquad"></div><div id="benemy" class="hidden"></div><div id="bresult"></div>
    <canvas id="battle" width="960" height="960"></canvas>
    <div id="binfo">—</div><div id="bturn" class="hidden"></div>
    <div id="btoolbar"></div>`;
  createToolbar(document.getElementById('btoolbar')!, { onAction: () => {} });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
  proto.getContext = () => ctx;
}

interface Fixture {
  party: Party;
  ui: BattleUIState;
  battle: ReturnType<typeof createBattleUI>;
  input: ReturnType<typeof createInput>;
  binfo(): string;
}

// sabotage — місія інциденту «Диверсія»; інакше — місія зонда
function makeFixture(sabotage: boolean): Fixture {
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
  if (sabotage) {
    const m = party.geo.minute;
    const inc: Incident = {
      id: 'incident1',
      type: 'диверсія',
      region: 'west',
      pos: { x: 1, y: 1 },
      spawnedAt: m,
      expiresAt: m + INCIDENT_WINDOW_MINUTES,
    };
    party.campaign.incidents.list = [inc];
    party.campaign.incidents.nextId = 2;
    battle.launchIncident(inc.id);
  } else {
    for (let i = 0; i < 3000 && missionTargets(party.geo).length === 0; i++) advanceTime(party.geo, 1);
    battle.launch(missionTargets(party.geo)[0]!.id);
  }
  return { party, ui, battle, input, binfo: () => document.getElementById('binfo')!.textContent ?? '' };
}

const btn = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;
const key = (f: Fixture, code: string): void => f.input.onKeyDown({ code, key: code } as KeyboardEvent);
const fighters = (st: GameState) => st.units.filter((u) => u.side === 'player' && u.alive);

beforeEach(() => {
  setupDom();
  ops.length = 0;
  initPixelSprites((w, h) => ({ width: w, height: h, getContext: () => ctx }));
});

describe('п33.5: «Диверсія» в кампанії і тексти', () => {
  it('прапорець увімкнено; колір значка й зарядів — помаранчевий #FF6B35', () => {
    expect(SABOTAGE_IN_PLAY).toBe(true);
    expect(SABOTAGE_THREAT).toBe(20);
    expect(SABOTAGE_COLOR).toBe('#FF6B35');
    expect(INCIDENT_COLORS.диверсія).toBe(SABOTAGE_COLOR);
  });

  it('журнал: заряд, останній заряд, вибух із загиблими й без', () => {
    const name = (id: string): string => ({ s1: 'Гарт', s2: 'Олена' })[id] ?? id;
    const ev = (e: Partial<GameEvent> & { type: GameEvent['type'] }): GameEvent => e as GameEvent;
    expect(battleEventText(ev({ type: 'charge_planted', unitId: 's1', pos: { x: 2, y: 2 }, left: 2 }), name)).toEqual({
      text: '✹ Гарт закладає заряд — лишилось 2',
      cls: '',
    });
    expect(battleEventText(ev({ type: 'charge_planted', unitId: 's1', pos: { x: 2, y: 2 }, left: 0 }), name)?.text).toBe(
      '✹ Гарт закладає останній заряд — вибух через ' + SABOTAGE_FUSE + ' ходів, усі до зони висадки!'
    );
    expect(battleEventText(ev({ type: 'blast', killed: ['s1', 's2'] }), name)).toEqual({
      text: '✹ Вибух! Загинули поза зоною висадки: Гарт, Олена',
      cls: 'lose',
    });
    expect(battleEventText(ev({ type: 'blast', killed: [] }), name)?.text).toBe('✹ Вибух — поза зоною висадки нікого');
  });

  it('банер перемоги, поразка й пропуск — як в інших інцидентах', () => {
    expect(incidentBanner('диверсія', 'перемога')).toBe('ДИВЕРСІЮ ВИКОНАНО ✓');
    expect(incidentBanner('диверсія', 'евакуйовано')).toBe(incidentBanner('якір', 'евакуйовано'));
    expect(incidentBanner('диверсія', 'поразка')).toBe(incidentBanner('якір', 'поразка'));
  });

  it('плитка «Заряд»: ціна, клавіша C', () => {
    const a = TOOLBAR_ACTIONS.find((x) => x.id === 'plant')!;
    expect(a).toMatchObject({ btnId: 'btn-plant', label: 'Заряд', icon: 'charge' });
    expect(a.hint).toBe(PLANT_AP_COST + ' AP · закласти заряд: боєць на клітинці заряду · клавіша C');
    expect(TILE_KEY.plant).toBe('C');
  });
});

describe('п33.5: «Диверсія» на сторінці бою', () => {
  it('місія зонда — плитки «Заряд» не видно, зарядів на канві немає', () => {
    const f = makeFixture(false);
    f.battle.renderBattle();
    expect(btn('btn-plant').hidden).toBe(true);
    expect(ops.some((o) => o.startsWith('fillText(Вибух через'))).toBe(false);
    const before = f.binfo();
    key(f, 'KeyC'); // поза «Диверсією» клавіша C нічого не робить
    expect(f.binfo()).toBe(before);
  });

  it('плитка видна; не на заряді / мало AP — причина; клавіша C закладає; останній заряд — «Вибух через 5» і число на зарядах', () => {
    const f = makeFixture(true);
    const st = f.ui.mission!.state;
    const s = objectiveOf(st, 'sabotage')!;
    const u = fighters(st)[0]!;
    f.ui.selectedId = u.id;
    f.battle.renderBattle();
    expect(btn('btn-plant').hidden).toBe(false);
    expect(btn('btn-plant').disabled).toBe(true);
    expect(btn('btn-plant').querySelector('.tb-cap')!.textContent).toBe('не на заряді');
    key(f, 'KeyC');
    expect(f.binfo()).toBe('Заряд — не на заряді');
    for (const [i, c] of s.charges.entries()) {
      u.pos = { ...c };
      u.ap = PLANT_AP_COST - 1;
      f.battle.renderBattle();
      expect(btn('btn-plant').querySelector('.tb-cap')!.textContent).toBe('мало AP');
      key(f, 'KeyC');
      expect(f.binfo()).toBe('Заряд — мало AP');
      expect(s.planted[i]).toBe(false);
      u.ap = PLANT_AP_COST;
      f.battle.renderBattle();
      expect(btn('btn-plant').disabled).toBe(false);
      key(f, 'KeyC');
      expect(s.planted[i]).toBe(true);
      expect(f.binfo()).toBe(
        i < 2
          ? u.name + ' закладає заряд — лишилось ' + (2 - i)
          : u.name + ' закладає останній заряд — вибух через ' + SABOTAGE_FUSE + ' ходів, усі до зони висадки!'
      );
    }
    ops.length = 0;
    f.battle.renderBattle();
    expect(btn('btn-plant').hidden).toBe(true); // після третього заряду закладати нічого
    expect(ops.filter((o) => o.startsWith('fillText(Вибух через ' + SABOTAGE_FUSE + ',')).length).toBe(1);
    expect(ops.filter((o) => o.startsWith('fillText(' + SABOTAGE_FUSE + ',')).length).toBe(3); // число на трьох зарядах
  });

  it('вікно «Евакуювати останнього?»: до третього заряду — пропуск, після — диверсію виконано', () => {
    const f = makeFixture(true);
    const st = f.ui.mission!.state;
    expect(evacConfirmText(st, 'диверсія', 'Гарт')).toBe(
      'Гарт — останній оперативник на полі. Місію буде завершено: інцидент пропущено, довіра району −15.'
    );
    objectiveOf(st, 'sabotage')!.armedAt = 0;
    expect(evacConfirmText(st, 'диверсія', 'Гарт')).toBe(
      'Гарт — останній оперативник на полі. Місію буде завершено: заряди закладено — диверсію виконано.'
    );
  });
});
