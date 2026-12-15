// @vitest-environment jsdom
// src/ui/ritual-p36-7.test.ts — п36.7 (ADR-0270; аудит PR #724): бій «Обряду» й фіналу «Зірвати ритуал» на сторінці —
// смуга контексту, плитка «Коло» з причиною, рядок «Коло зруйновано», рамок зони немає, наслідки бою й банер.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANT_AP_COST, type GameState } from '../core/combat';
import { campaignTick } from '../core/campaign';
import { completeGate } from '../core/assault';
import { completeHeart, completeSeal, enterSecondGoal } from '../core/second-goal';
import { SORTIES, completeFinale, completeSortie, enterThirdGoal } from '../core/third-goal';
import { enterBetrayal } from '../core/betrayal';
import { geoDay } from '../core/geo';
import { REGION_IDS } from '../core/regions';
import { createParty, type Party } from '../core/save';
import { initPixelSprites } from '../render';
import { createBattleUI, type BattleDeps, type BattleUIState } from './battle';
import { createInput } from './input';
import { createToolbar } from './toolbar';
import { BCELL } from './grid';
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
