// @vitest-environment jsdom
// пR.2: юніт-тести бойовища і флоу бою (src/ui/battle.ts, ADR-0037).
// validFireTargets перенесено з main.test.ts без ослаблення тверджень;
// тут же — гілки флоу (запуск/закриття/завершення, перевірка результату) на
// детермінованій партії (сід 42). DOM-флоу застосунку — у main.ui.test.ts.
import { SORTIES, SORTIE_TURN_LIMIT, completeFinale, completeSortie, enterThirdGoal } from '../core/third-goal';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { advanceTime, geoDay, missionTargets } from '../core/geo';
import { createGame, endTurn, makeUnit, moveUnit, type GameEvent, type GameState, type Trap, type Unit, type Vec2 } from '../core/combat';
import { enemyKind, enemyMix, kindsForThreat, makeEnemy } from '../core/enemies';
import { missionSeed } from '../core/mission';
import { createParty, type Party } from '../core/save';
import { awaitingBranch, newCareer, rankOf, SERGEANT_RANK } from '../core/career';
import { campaignTick } from '../core/campaign';
import { completeAssault, completeGate } from '../core/assault';
import { enterBetrayal } from '../core/betrayal';
import { completeStorm, enterSiege, siegeDay } from '../core/siege';
import { REGION_IDS } from '../core/regions';
import { completeHeart, completeSeal, enterSecondGoal } from '../core/second-goal';
import {
  COVER_SHIELD_COLOR,
  LAIR_COLOR,
  initBeyondTiles,
  initDistrictFloors,
  initDistrictTiles,
  initMetroMap,
  initMetroTiles,
  initSkylark,
  initPixelSprites,
  initUnitAtlas,
  muzzlePoint,
} from '../render';
import { SKY_NAMES, missionSky } from './ambient';
import {
  ALIEN_RING,
  RING_DY,
  RING_RX,
  animsFromEvents,
  calmAnim,
  fighterLook,
  makeAppearAnim,
  makeDeathAnim,
  makeJetAnim,
  makeMoveAnim,
  makeShellAnim,
  makeSightAnim,
  makeSkylarkAnim,
  makeSmokeAnim,
  makeBoomAnim,
  makeThrowAnim,
  type Anim,
  THROW_MS,
  makeTracerAnim,
  makeVoiceAnim,
  makeWardAnim,
  makeRiftKnownAnim,
  makeWebAnim,
  type TracerAnim,
  shakeCoverScale,
  shakeOffset,
} from '../core/render-core';
import { RELAY_COLOR, WEB_COLOR } from '../render-units';
import { AIM_FRAME, initUnitAim } from '../unit-aim';
import { BCELL } from './grid';
import { openField, toggleWhole } from './full-battle';
import { missionSceneUrl } from './mission-scene';
import {
  battleDemons,
  campaignBanner,
  evacConfirmText,
  createBattleUI,
  incidentBanner,
  validFireTargets,
  validHealTargets,
  type BattleDeps,
  type BattleUIState,
  briefingLines,
  intentOf,
  validBarrelTargets,
  validCellTargets,
} from './battle';
import { createToolbar } from './toolbar';
import { bigPortraitUrl } from './portrait';
import { FIRE_HOLD_MS, RESULT_HOLD_MS } from './battle-feedback';
import { MACHINE_GUN, SHOTGUN, SNIPER_RIFLE, WEAPONS, weaponWith } from '../core/weapons';
import { objectiveOf } from '../core/objective';

// Піксельний рушій (ADR-0031): тестовий мок фабрики offscreen-канвасів —
// той самий патерн, що й у main.ui.test.ts (jsdom без пакета canvas).
const noopCtx = new Proxy(
  {},
  {
    get: (_t, p) => {
      if (p === 'canvas') return undefined;
      return (...args: unknown[]) => String(args.map((a) => String(a)).join(','));
    },
    set: () => true,
  }
) as unknown as CanvasRenderingContext2D;

function setupDom(): void {
  // Мінімальна розмітка index.html: фокусна зона бою і панель керування.
  document.body.innerHTML = `
    <section id="battle-panel">
      <div id="bctx">
        <span><b id="bctx-kind">—</b></span>
        <span><b id="bctx-turn">—</b></span>
        <span id="bctx-relay" class="hidden"></span>
      </div>
      <div id="bsquad"></div>
      <div id="benemy" class="hidden"></div>
      <div id="bresult"></div>
      <canvas id="battle" width="960" height="960"></canvas>
      <div id="binfo">—</div>
      <div id="bturn" class="hidden"></div>
      <!-- П13.2 (ADR-0066): плитки дій генерує createToolbar (як в застосунку) -->
      <div id="btoolbar"></div>
    </section>`;
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
  proto.getContext = () => noopCtx;
}

interface Fixture {
  party: Party;
  ui: BattleUIState;
  deps: BattleDeps;
  battle: ReturnType<typeof createBattleUI>;
}

function makeFixture(over: Partial<BattleDeps> = {}): Fixture {
  const party = createParty(42);
  const ui: BattleUIState = {
    mission: null,
    battleResult: null,
    selectedId: null,
    fireMode: null,
    itemMode: null, // П11.6
    hoverPath: null,
    hoverAp: 0,
    tapCell: null,
    aimCell: null,
    menuId: null,
    view: { s: 1, ox: 0, oy: 0 }, // п24.3 // Т.131
  };
  const deps: BattleDeps = {
    getParty: () => party,
    journal: vi.fn(),
    drainBattle: vi.fn(),
    resetBattleLog: vi.fn(),
    renderAll: vi.fn(),
    anim: {
      active: () => null,
      now: 0,
      push: vi.fn(),
      cancel: vi.fn(),
      queued: () => [], // П14.4: черга порожня — невідтворених ходів демонів нема
    },
    hasRaf: () => false, // node-середовище: анімації не ставляться в чергу
    stopAuto: vi.fn(),
    autoBusy: () => false, // П13.3: авто-бій не триває
    cancelGeoAnim: vi.fn(),
    ambient: { paintBattle: vi.fn() }, // П14.8: ambient no-op (гейти в модулі)
    ...over,
  };
  return { party, ui, deps, battle: createBattleUI(ui, deps) };
}

// Детерміновано (сід 42): тікати до першої цілі місії (приземлений НЛО).
function firstTarget(f: Fixture): string {
  for (let i = 0; i < 3000 && missionTargets(f.party.geo).length === 0; i++) advanceTime(f.party.geo, 1);
  const t = missionTargets(f.party.geo)[0];
  expect(t).toBeDefined();
  return t.id;
}

beforeEach(() => {
  setupDom();
  initPixelSprites((w, h) => ({
    width: w,
    height: h,
    getContext: () => noopCtx,
  }));
  // П13.2 (ADR-0066): плитки дій — з тулбара (як в застосунку; у бойових
  // тестах кліки не потрібні — лише стани/тултіпи).
  createToolbar(document.getElementById('btoolbar')!, { onAction: () => {} });
});

describe('validFireTargets: валідні цілі зведеного режиму пострілу (П6.14)', () => {
  // Чиста мапа 20×20 з однією стіною на лінії (5,5)→(9,5); стрілець «p» у (5,5).
  const shooter = makeUnit({ id: 'p', side: 'player', pos: { x: 5, y: 5 } });
  const mk = (id: string, x: number, y: number, alive = true): Unit => makeUnit({ id, side: 'alien', pos: { x, y }, alive });
  const state = (units: Unit[]): GameState =>
    createGame({
      map: { width: 20, height: 20, blocked: new Set(['7,5']) },
      units: [shooter, ...units],
    });
  const vis = (keys: string[]): ReadonlySet<string> => new Set(keys);

  it('видимий прибулець у дальності з лінією вогню — валідна ціль', () => {
    const diag = mk('a1', 6, 6); // дистанція 1, Брезенхем (5,5)→(6,6) стіни (7,5) не перетинає
    const st = state([diag]);
    expect(validFireTargets(st, shooter, vis(['6,6']))).toEqual([diag]);
  });

  it('туман: невидима ціль не підсвічується (ADR-0006)', () => {
    const a = mk('a1', 6, 6);
    expect(validFireTargets(state([a]), shooter, vis([]))).toEqual([]);
  });

  it('поза дальністю зброї (12) — не валідна', () => {
    const far = mk('a1', 18, 5); // дистанція 13 > 12
    expect(validFireTargets(state([far]), shooter, vis(['18,5']))).toEqual([]);
  });

  it('немає лінії вогню (стіна на прямій) — не валідна', () => {
    const behind = mk('a1', 9, 5); // стіна (7,5) на прямій (5,5)→(9,5)
    expect(validFireTargets(state([behind]), shooter, vis(['9,5']))).toEqual([]);
  });

  it('мертвий прибулець і свій юніт — не цілі', () => {
    const dead = mk('a1', 6, 6, false);
    const st = state([dead]);
    expect(validFireTargets(st, shooter, vis(['6,6']))).toEqual([]);
    expect(validFireTargets(st, shooter, vis(['5,5']))).toEqual([]); // стрілець — не ціль
  });
});

describe('battle: флоу місії (запуск/закриття/завершення)', () => {
  it('binfo — текст підказки у #binfo', () => {
    const f = makeFixture();
    f.battle.binfo('тест');
    expect(document.getElementById('binfo')!.textContent).toBe('тест');
  });

  it('checkOutcome без місії — true (бій скінчився); playerTurnActive — false', () => {
    const f = makeFixture();
    expect(f.battle.checkOutcome()).toBe(true);
    expect(f.battle.playerTurnActive()).toBe(false);
    expect(f.battle.selectedUnit()).toBeUndefined();
    expect(f.battle.visibleCells().size).toBe(0);
  });

  it('п22.4 (ADR-0186): з «Тактичною мережею I / II» в бій іде 4 / 5 бійців — смуга загону і зона висадки під розмір', () => {
    for (const [done, n] of [
      [['tac-net-1'], 4],
      [['tac-net-1', 'tac-net-2'], 5],
    ] as const) {
      const f = makeFixture();
      f.party.research.completed.push(...done);
      f.battle.launch(firstTarget(f));
      f.battle.renderBattle();
      const st = f.ui.mission!.state;
      expect(st.units.filter((u) => u.side === 'player')).toHaveLength(n);
      expect(st.evacZone).toHaveLength(n);
      expect(document.querySelectorAll('#bsquad .sq-card')).toHaveLength(n);
    }
  });

  it('запуск місії: стан скинуто, журнал і підказка, renderAll; повторний launch — no-op', () => {
    const f = makeFixture();
    const probeId = firstTarget(f);
    f.ui.selectedId = 'x'; // брудний стан попереднього бою — має скидатись
    f.battle.launch(probeId);
    expect(f.ui.mission).not.toBeNull();
    expect(f.ui.selectedId).toBeNull();
    expect(f.deps.resetBattleLog).toHaveBeenCalled();
    expect(f.deps.journal).toHaveBeenCalledWith(
      '▶ Місія: загін висаджено біля зонду Розриву №' + probeId.replace('probe', ''),
      '',
      'battle'
    );
    expect(document.getElementById('binfo')!.textContent).toContain('Ваш хід');
    expect(f.deps.renderAll).toHaveBeenCalled();
    const first = f.ui.mission;
    f.battle.launch(probeId); // бій уже триває — ігнор
    expect(f.ui.mission).toBe(first);
  });

  it('запуск з неіснуючим НЛО — помилка ядра в журнал, місії нема', () => {
    const f = makeFixture();
    f.battle.launch('нло-нема');
    expect(f.ui.mission).toBeNull();
    expect(f.deps.journal).toHaveBeenCalledWith(expect.stringContaining('✗'), 'lose');
  });

  it('Т.130: смуга загону не перемальовується без змін (клік між натисканням і відпусканням не губиться)', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    f.battle.renderBattle();
    const first = document.querySelector('#bsquad .sq-card');
    f.battle.renderBattle();
    expect(document.querySelector('#bsquad .sq-card')).toBe(first);
    const s = f.ui.mission!.state.units.find((u) => u.side === 'player')!;
    f.ui.selectedId = s.id;
    f.battle.renderBattle();
    const sel = document.querySelector<HTMLElement>('#bsquad .sq-card.sel')!;
    expect(sel.dataset.unit).toBe(s.id);
    expect(sel).not.toBe(first);
    // аудит PR #443: фокус клавіатури на картці після перемальовки — на ту саму картку
    sel.focus();
    f.ui.selectedId = null;
    f.battle.renderBattle();
    const again = document.querySelector<HTMLElement>('#bsquad .sq-card[data-unit="' + s.id + '"]')!;
    expect(again).not.toBe(sel);
    expect(document.activeElement).toBe(again);
  });

  it('renderBattle: контекст-стрічка бою і кнопки керування (хід гравця)', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    f.battle.renderBattle();
    expect(document.getElementById('bctx-kind')!.textContent).toBe(f.ui.mission!.briefing.kind);
    expect(document.getElementById('bctx-turn')!.textContent).toContain('хід 1');
    // ADR-0335 п. 7 (#1158): мініатюра перед назвою — одна, наступний кадр її не перестворює; у штурму бази її немає
    const thumbs = (): Element[] => [...document.querySelectorAll('#bctx .bctx-scene')];
    const [thumb] = thumbs();
    expect(thumb.getAttribute('src')).toBe(missionSceneUrl('probe-scout'));
    expect(thumb.nextElementSibling!.id).toBe('bctx-kind');
    f.battle.renderBattle();
    expect(thumbs()).toEqual([thumb]);
    f.ui.mission!.briefing.incident = 'оборона';
    f.battle.renderBattle();
    expect(thumbs().map((i) => i.getAttribute('src'))).toEqual([missionSceneUrl('inc-defense')]);
    f.ui.mission!.briefing.op = 'штурм';
    f.battle.renderBattle();
    expect(thumbs()).toEqual([]);
    // Т.130: смуга загону — картка на кожного бійця, без вибору — жодна не вибрана
    expect(document.querySelectorAll('#bsquad .sq-card')).toHaveLength(f.ui.mission!.state.units.filter((u) => u.side === 'player').length);
    expect(document.querySelectorAll('#bsquad .sq-card.sel')).toHaveLength(0);
    expect((document.getElementById('btn-end') as HTMLButtonElement).disabled).toBe(false);
    expect((document.getElementById('btn-auto-battle') as HTMLButtonElement).disabled).toBe(false);
    expect(f.deps.drainBattle).toHaveBeenCalled();
  });

  it('П13.3 (ADR-0067): плитка авто-бою — «Стоп» і підсвітка під час драйвера, «Авто» після зупинки', () => {
    const busy = vi.fn(() => true);
    const f = makeFixture({ autoBusy: busy });
    f.battle.launch(firstTarget(f));
    f.battle.renderBattle();
    const ab = document.getElementById('btn-auto-battle') as HTMLButtonElement;
    expect(ab.disabled).toBe(false); // «Стоп» доступний будь-коли без результату
    expect((ab.querySelector('.tb-cap') as HTMLElement).textContent).toBe('Стоп');
    expect(ab.classList.contains('armed')).toBe(true);
    busy.mockReturnValue(false); // «Стоп» натиснуто — драйвер зупинився
    f.battle.renderBattle();
    expect((ab.querySelector('.tb-cap') as HTMLElement).textContent).toBe('Авто');
    expect(ab.classList.contains('armed')).toBe(false);
  });

  it('закриття бою: стан скинуто, авто-бій і анімації зупинено, bresult очищено', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    f.battle.close();
    expect(f.ui.mission).toBeNull();
    expect(f.ui.battleResult).toBeNull();
    expect(f.deps.stopAuto).toHaveBeenCalled();
    expect(f.deps.anim.cancel).toHaveBeenCalled();
    expect(f.deps.resetBattleLog).toHaveBeenCalled();
    expect(document.getElementById('bresult')!.innerHTML).toBe('');
  });

  it('перемога: банер, журнал втрат/поранених, премія, кнопка повернення закриває', () => {
    const f = makeFixture();
    const probeId = firstTarget(f);
    f.battle.launch(probeId);
    const st = f.ui.mission!.state;
    for (const u of st.units) if (u.side === 'alien') u.alive = false; // зачищено
    const moneyBefore = f.party.econ.money;
    f.battle.finish('перемога');
    expect(f.ui.battleResult).toBe('перемога');
    expect(document.getElementById('bresult')!.innerHTML).toContain('ЗАЧИЩЕНО');
    expect(f.party.econ.money).toBeGreaterThan(moneyBefore); // премія (ADR-0021)
    expect(f.deps.renderAll).toHaveBeenCalled();
    (document.getElementById('btn-close') as HTMLButtonElement).click();
    expect(f.ui.mission).toBeNull(); // кнопка повернення закрила бій
  });

  it('п18.2 (ADR-0153 п. 9): перемога — трофеї за типом убитих; поразка — без трофеїв', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const aliens = f.ui.mission!.state.units.filter((u) => u.side === 'alien');
    for (const u of aliens) u.alive = false;
    f.battle.finish('перемога');
    const t = f.party.research.trophies;
    expect(t.demon + t.hound + t.golem + t.eye).toBe(aliens.length);
    const g = makeFixture();
    g.battle.launch(firstTarget(g));
    for (const u of g.ui.mission!.state.units) if (u.side === 'alien') u.alive = false;
    g.battle.finish('поразка');
    expect(Object.values(g.party.research.trophies)).toEqual([0, 0, 0, 0]);
  });

  it('п18.3 (ADR-0153 п. 14): склад ворогів місії — за загрозою кампанії партії', () => {
    for (const threat of [0, 30]) {
      const f = makeFixture();
      f.party.campaign.threat = threat;
      const id = firstTarget(f);
      const seed = missionSeed(f.party.geo, id);
      f.battle.launch(id);
      const kinds = f.ui.mission!.state.units.filter((u) => u.side === 'alien').map((u) => enemyKind(u));
      expect(kinds).toEqual(enemyMix(kindsForThreat(threat), kinds.length, seed));
    }
  });

  // п18.4 (ADR-0156; рішення власника «А. Мінімум»): штурм бази і фінал — той самий шлях запуску, свої наслідки
  it('п18.4: штурм — бій бази без зонда, рядок журналу, стрічка «штурм бази»; перемога — штурм знято, без премії', () => {
    const f = makeFixture();
    f.party.campaign.threat = 60;
    f.party.campaign.threatCursor = f.party.geo.log.length;
    campaignTick({ geo: f.party.geo, roster: f.party.roster, econ: f.party.econ }, f.party.campaign);
    f.battle.launchAssault();
    expect(f.ui.mission!.briefing.op).toBe('штурм');
    expect(vi.mocked(f.deps.journal).mock.calls.map((c) => c[0])).toContain('▶ Штурм бази: загін займає оборону вузла «Рубіж»');
    f.battle.renderBattle();
    expect(document.getElementById('bctx-kind')!.textContent).toBe('штурм бази');
    const money = f.party.econ.money;
    for (const u of f.ui.mission!.state.units) if (u.side === 'alien') u.alive = false;
    f.battle.finish('перемога');
    expect(f.party.campaign.assaultPending).toBe(false);
    expect(f.party.econ.money).toBe(money); // премії за штурм немає
    expect(f.party.geo.log.at(-1)!.type).toBe('assault_won');
    expect(document.getElementById('bresult')!.textContent).toContain('ШТУРМ ВІДБИТО ✓');
    expect(document.getElementById('bresult')!.textContent).toMatch(/Премія\s*немає/); // картка — премії немає (аудит PR #515)
  });

  it('п18.4: програний штурм — −30 % кредитів і банер; фінал: поразка — gate_lost, перемога — «перемога» партії', () => {
    const f = makeFixture();
    f.party.campaign.threat = 60;
    f.party.campaign.threatCursor = f.party.geo.log.length;
    campaignTick({ geo: f.party.geo, roster: f.party.roster, econ: f.party.econ }, f.party.campaign);
    f.battle.launchAssault();
    const money = f.party.econ.money;
    for (const u of f.ui.mission!.state.units) if (u.side === 'player') u.alive = false;
    f.battle.finish('поразка');
    expect(f.party.econ.money).toBe(money - Math.floor(money * 0.3));
    expect(document.getElementById('bresult')!.textContent).toContain('ШТУРМ НЕ ВІДБИТО ✗');
    f.battle.close();
    f.party.research.completed.push('gate-key');
    f.battle.launchGate();
    expect(f.ui.mission!.briefing.op).toBe('брама');
    f.battle.renderBattle();
    expect(document.getElementById('bctx-kind')!.textContent).toBe('Брама Розриву');
    f.battle.finish('евакуйовано');
    expect(f.party.geo.log.at(-1)!.type).toBe('gate_lost');
    expect(document.getElementById('bresult')!.textContent).toContain('БРАМА РОЗРИВУ ВСТОЯЛА ✗');
    f.battle.close();
    f.party.campaign.gateReadyAt = 0;
    f.battle.launchGate();
    for (const u of f.ui.mission!.state.units) if (u.side === 'alien') u.alive = false;
    f.battle.finish('перемога');
    expect(f.party.campaign.status).toBe('перемога');
    expect(document.getElementById('bresult')!.textContent).toContain('БРАМУ РОЗРИВУ ЗАКРИТО ✓ — ПЕРЕМОГА');
  });

  it('п82.4 (ADR-0366 п. 20): «Жайвір» у «Брамі» (24 × 24) — над своєю клітинкою й праворуч від двадцятого стовпця', () => {
    const f = makeFixture();
    f.party.research.completed.push('gate-key');
    f.battle.launchGate();
    const st = f.ui.mission!.state;
    expect(st.map.width).toBe(24);
    st.skylarks = [{ pos: { x: 22, y: 5 }, side: 'player', by: st.units[0]!.id, left: 2 }];
    const img = { width: 96, height: 96 } as unknown as CanvasImageSource;
    initSkylark((_url, onLoad) => onLoad(img));
    const drawn = vi.fn();
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
    const prev = proto.getContext;
    proto.getContext = () => new Proxy(noopCtx, { get: (t, p, r) => (p === 'drawImage' ? drawn : Reflect.get(t, p, r)) });
    try {
      f.battle.renderBattle();
      expect(drawn.mock.calls.filter((a) => a[0] === img)).toEqual([[img, 22 * BCELL - 6, 5 * BCELL - 15, 60, 60]]);
    } finally {
      proto.getContext = prev;
      initSkylark(() => undefined);
    }
  });

  it('п27.4: друга мета — печать району і «Серце Розриву»: банери, наслідки ядра', () => {
    const f = makeFixture();
    f.party.research.completed.push('gate-key');
    completeGate(f.party, 'перемога');
    enterSecondGoal(f.party);
    f.battle.launchSeal('north');
    expect(f.ui.mission!.briefing).toMatchObject({ op: 'печать', region: 'north' });
    f.battle.renderBattle();
    expect(document.getElementById('bctx-kind')!.textContent).toBe('печать Розриву');
    f.battle.finish('поразка');
    expect(f.party.geo.log.at(-1)).toMatchObject({ type: 'seal_lost', region: 'north' });
    expect(document.getElementById('bresult')!.textContent).toContain('ПЕЧАТЬ НЕ ЗАКРИТО ✗ — повтор через добу');
    f.battle.close();
    for (const id of ['west', 'east', 'south'] as const) {
      f.battle.launchSeal(id);
      f.battle.finish('перемога');
      expect(document.getElementById('bresult')!.textContent).toContain('РОЗРИВ У РАЙОНІ ЗАКРИТО ✓');
      f.battle.close();
    }
    f.party.campaign.second!.sealReadyAt = {};
    f.battle.launchSeal('north');
    f.battle.finish('перемога');
    f.battle.close();
    campaignTick({ geo: f.party.geo, roster: f.party.roster, econ: f.party.econ }, f.party.campaign);
    f.battle.launchHeart();
    expect(f.ui.mission!.briefing.op).toBe('серце');
    f.battle.renderBattle();
    expect(document.getElementById('bctx-kind')!.textContent).toBe('Серце Розриву');
    f.battle.finish('перемога');
    expect(f.party.campaign.status).toBe('перемога');
    expect(f.party.campaign.second!.score).not.toBeNull();
    expect(document.getElementById('bresult')!.textContent).toContain('СЕРЦЕ РОЗРИВУ ЗНИЩЕНО ✓ — ДРУГА ПЕРЕМОГА');
    expect(campaignBanner('серце', 'поразка')).toBe('СЕРЦЕ РОЗРИВУ ВСТОЯЛО ✗ — повтор через добу');
    // п30.7 (ADR-0252): «Грати далі» → третя мета; вилазка без евакуації, ходи — у подію
    f.battle.close();
    enterThirdGoal(f.party);
    f.battle.launchSortie();
    expect(f.ui.mission!.briefing.op).toBe('вилазка');
    f.battle.renderBattle();
    expect(document.getElementById('bctx-kind')!.textContent).toBe('вилазка по той бік');
    f.ui.mission!.state.turn = SORTIE_TURN_LIMIT + 2;
    f.battle.finish('перемога');
    expect(f.party.geo.log.at(-1)).toMatchObject({ type: 'sortie_won', n: 1, over: 2 });
    expect(document.getElementById('bresult')!.textContent).toContain('ВИЛАЗКУ ВИГРАНО ✓');
    f.battle.close();
    f.battle.launchSortie();
    f.battle.finish('поразка');
    expect(f.party.geo.log.at(-1)).toMatchObject({ type: 'sortie_lost', n: 2 });
    expect(document.getElementById('bresult')!.textContent).toContain('ЗАГІН ЗАГИНУВ ПО ТОЙ БІК ✗');
    // п30.8 (ADR-0253): після вилазок — фінал «джерело Голосу»; поразка — повтор, перемога — третя
    f.battle.close();
    f.party.geo.minute += 1440;
    for (let i = 0; i < 2; i++) {
      f.battle.launchSortie();
      f.battle.finish('перемога');
      f.battle.close();
    }
    f.battle.launchFinale();
    expect(f.ui.mission!.briefing.op).toBe('джерело');
    f.battle.renderBattle();
    expect(document.getElementById('bctx-kind')!.textContent).toBe('джерело Голосу');
    f.battle.finish('поразка');
    expect(f.party.geo.log.at(-1)).toMatchObject({ type: 'finale_lost' });
    expect(document.getElementById('bresult')!.textContent).toContain('ДЖЕРЕЛО ГОЛОСУ ВСТОЯЛО ✗ — повтор через добу, загроза +20');
    f.battle.close();
    f.party.geo.minute += 1440;
    f.battle.launchFinale();
    f.battle.finish('перемога');
    expect(f.party.campaign.status).toBe('перемога');
    expect(f.party.campaign.third!.score).toBeDefined();
    expect(document.getElementById('bresult')!.textContent).toContain('АВАТАР ГОЛОСУ ЗНИЩЕНО ✓ — ТРЕТЯ ПЕРЕМОГА');
  });

  it('п18.4: брама закрита — відмова рядком журналу, бій не почато', () => {
    const f = makeFixture();
    f.battle.launchGate();
    expect(f.ui.mission).toBeNull();
    expect(f.deps.journal).toHaveBeenCalledWith('✗ Брама Розриву зараз недоступна', 'lose');
  });

  it('Т.7: журнал втрат і поранених — рід за іменем, «тіків» узгоджено з числом', () => {
    // загін місії — перші боєготові ростеру: Іван, Олена, …; лікарня — 2 тіки на HP
    const run = (dead: string, wounded: string, lostHp: number): string[] => {
      const f = makeFixture();
      f.battle.launch(firstTarget(f));
      const st = f.ui.mission!.state;
      for (const u of st.units) if (u.side === 'alien') u.alive = false;
      const byName = (n: string) => st.units.find((u) => u.name === n)!;
      byName(dead).alive = false;
      byName(wounded).hp = byName(wounded).maxHp - lostHp;
      f.battle.finish('перемога');
      return vi.mocked(f.deps.journal).mock.calls.map((c) => c[0]);
    };
    const a = run('Олена', 'Іван', 4);
    expect(a).toContain('✝ Втрата: рекрут «Шрам» — 1 місія, 0 вбивств'); // п16.4 (EARS 7): рядок втрати без роду
    expect(a).toContain('✚ Іван поранений — лікарня: 8 тіків');
    const b = run('Іван', 'Олена', 1);
    expect(b).toContain('✝ Втрата: рекрут «Крук» — 1 місія, 0 вбивств');
    expect(b).toContain('✚ Олена поранена — лікарня: 2 тіки');
  });

  it('п32.2 (ADR-0263, правило 3): бій скінчився на ході ворогів — «Ходів» показує хід кінця бою, а не наступний', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const st = f.ui.mission!.state;
    const turn = st.turn;
    st.activeSide = 'player';
    endTurn(st); // хід ворогів
    for (const u of st.units) if (u.side === 'player') u.alive = false;
    endTurn(st); // хід ворогів завершено, хоч загону вже немає — GameState.turn уже наступний
    expect(st.turn).toBe(turn + 1);
    f.battle.finish('поразка');
    expect(document.querySelector('#bresult .rcard')!.textContent).toContain('Ходів' + turn);
  });

  it('Т.33: картка результату — хід, демони, премія, поранені й загиблі поіменно', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const st = f.ui.mission!.state;
    const aliens = st.units.filter((u) => u.side === 'alien');
    for (const u of aliens) u.alive = false;
    const byName = (n: string) => st.units.find((u) => u.name === n)!;
    byName('Олена').alive = false;
    byName('Іван').hp = byName('Іван').maxHp - 4;
    f.battle.finish('перемога');
    const text = document.querySelector('#bresult .rcard')!.textContent;
    expect(text).toContain('Ходів' + st.turn);
    expect(text).toContain('Демонів знищено' + aliens.length + ' з ' + aliens.length);
    expect(text).toMatch(/Премія\+\d+ кр\./);
    expect(text).toContain('✚ Іван — лікарня: 8 тіків');
    expect(text).toContain('✝ Втрата: рекрут «Шрам» — 1 місія, 0 вбивств'); // п16.4 (EARS 7)
    const g = makeFixture();
    g.battle.launch(firstTarget(g));
    g.battle.finish('поразка');
    const lostCard = document.querySelector('#bresult .rcard')!.textContent;
    expect(lostCard).toContain('Преміянемає');
    expect(lostCard).toContain('Демонів знищено0 з ' + g.ui.mission!.state.units.filter((u) => u.side === 'alien').length);
  });

  it('п43.3 (ADR-0282, варіант А): вікно результату — бюсти загону з позивними, «✚ N т» і ✝; заголовок до « — »', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const st = f.ui.mission!.state;
    for (const u of st.units) if (u.side === 'alien') u.alive = false;
    const byName = (n: string) => st.units.find((u) => u.name === n)!;
    byName('Олена').alive = false;
    byName('Іван').hp = byName('Іван').maxHp - 4;
    const squad = st.units.filter((u) => u.side === 'player' && !u.turret && !u.civilian && !u.objective);
    f.battle.finish('перемога');
    const busts = [...document.querySelectorAll<HTMLElement>('#bresult .rb-bust')];
    expect(busts.map((b) => b.className.replace('rb-bust ', ''))).toEqual(
      squad.map((u) => (u.name === 'Олена' ? 'rb-dead' : u.name === 'Іван' ? 'rb-hurt' : 'rb-ok'))
    );
    const ivan = busts[squad.findIndex((u) => u.name === 'Іван')];
    expect(ivan.dataset.c).toBe('✚ 8 т');
    expect(ivan.title).toBe('✚ Іван — лікарня: 8 тіків');
    const olena = busts[squad.findIndex((u) => u.name === 'Олена')];
    expect(olena.dataset.c).toBe('Шрам'); // позивний загиблої — з кар'єри до наслідків бою
    expect(olena.title).toBe('✝ Втрата: рекрут «Шрам» — 1 місія, 0 вбивств');
    expect(document.querySelector('#bresult .rbusts')!.getAttribute('aria-hidden')).toBe('true');
    expect(document.querySelector('#bresult .rb-head')!.textContent).toBe('ЗАЧИЩЕНО ✓');
    expect(document.querySelector('#bresult .banner')!.textContent).toMatch(/^ЗАЧИЩЕНО ✓ — загін повернувся на базу \(/);
    expect(document.getElementById('btn-close')!.textContent).toBe('← Повернутись на геосцену');
  });

  // ADR-0358 п. 14 (EARS 6, 7): вбивства — лише цього бою; найкращого в ряду малих бюстів немає (за id: підпис пораненого — тіки)
  describe('ADR-0358: найкращий у бою і загиблі', () => {
    type Mark = { kills?: number; dead?: boolean; hurt?: boolean };
    const fight = (marks: Mark[], over: Partial<BattleDeps> = {}): { ids: string[]; f: Fixture } => {
      const f = makeFixture(over);
      for (const s of f.party.roster.soldiers) s.kills = f.party.roster.careers[s.id]!.killsCounted = 5; // до бою — в усіх порівну
      f.party.roster.soldiers[0]!.kills = f.party.roster.careers['s1']!.killsCounted = 40; // а в першого — найбільше
      f.battle.launch(firstTarget(f));
      const st = f.ui.mission!.state;
      for (const u of st.units) if (u.side === 'alien') u.alive = false;
      const squad = st.units.filter((u) => u.side === 'player');
      marks.forEach((m, i) => {
        squad[i]!.kills += m.kills ?? 0;
        if (m.dead) squad[i]!.alive = false;
        if (m.hurt) squad[i]!.hp = squad[i]!.maxHp - 4;
      });
      f.battle.finish('перемога');
      return { ids: squad.map((u) => u.id), f };
    };
    const best = (): HTMLElement | null => document.querySelector<HTMLElement>('#bresult .rbest');
    const bestSrc = (): string | null => best()!.querySelector('.bp > img')!.getAttribute('src');
    const busts = (): (string | undefined)[] => [...document.querySelectorAll<HTMLElement>('#bresult .rb-bust')].map((b) => b.dataset.c);
    const callsigns = (f: Fixture, ids: string[]): string[] => ids.map((id) => newCareer(Number(id.slice(1)) - 1).callsign);

    it('найбільше вбивств у цьому бою; у ряду — решта загону в порядку висадки', () => {
      const { ids, f } = fight([{ kills: 1 }, { kills: 2 }, {}]);
      expect(ids).toHaveLength(3);
      expect(bestSrc()).toBe(bigPortraitUrl(ids[1]!));
      expect(best()!.querySelector('.rbest-kills')!.textContent).toBe('⚔ 2');
      expect(best()!.title).toBe(best()!.querySelector('.rbest-name')!.textContent);
      expect(busts()).toEqual(callsigns(f, [ids[0]!, ids[2]!]));
      expect(best()!.nextElementSibling!.className).toBe('rbusts');
    });

    it('рівність — перший у порядку висадки', () => {
      const { ids } = fight([{}, { kills: 2 }, { kills: 2 }]);
      expect(bestSrc()).toBe(bigPortraitUrl(ids[1]!));
    });

    it('рівність, а перший евакуювався: порядок висадки той самий', () => {
      const f = makeFixture();
      f.battle.launch(firstTarget(f));
      const st = f.ui.mission!.state;
      const squad = st.units.filter((u) => u.side === 'player');
      f.battle.renderBattle();
      for (const u of squad.slice(0, 2)) u.kills += 1;
      st.units.splice(st.units.indexOf(squad[0]!), 1); // як evacuate() ядра
      st.evacuated = [squad[0]!];
      f.battle.finish('перемога');
      expect(bestSrc()).toBe(bigPortraitUrl(squad[0]!.id));
      expect(busts()).toEqual(
        callsigns(
          f,
          squad.slice(1).map((u) => u.id)
        )
      );
    });

    it('EARS 13: портрет не завантажився — малий бюст 96 px на його місці', () => {
      fight([{ kills: 1 }]);
      best()!.querySelector('.bp > img')!.dispatchEvent(new Event('error'));
      expect(best()!.querySelector<HTMLElement>('.bp > .pt')!.style.width).toBe('96px');
    });

    it('поранений: «✚ N т», у ряду його немає', () => {
      const { ids, f } = fight([{ kills: 1, hurt: true }]);
      expect(bestSrc()).toBe(bigPortraitUrl(ids[0]!));
      expect(best()!.className).toBe('rbest rbest-hurt');
      expect(best()!.querySelector('.rbest-kills')!.textContent).toBe('⚔ 1 ✚ 8 т');
      expect(busts()).toEqual(callsigns(f, ids.slice(1)));
    });

    it('загиблий найкращий: сірий, зі званням; «Повернутись» віддає всіх загиблих у порядку висадки, і його', () => {
      const onReturn = vi.fn<NonNullable<BattleDeps['onReturn']>>();
      const { ids, f } = fight([{ dead: true }, { kills: 3, dead: true }], { onReturn });
      expect(bestSrc()).toBe(bigPortraitUrl(ids[1]!));
      expect(best()!.className).toBe('rbest rbest-dead');
      expect(best()!.querySelector('.rbest-rank')!.textContent).toContain('Рекрут');
      expect(busts()).toEqual(callsigns(f, [ids[0]!, ids[2]!]));
      onReturn.mockImplementation(() => expect(f.ui.mission).not.toBeNull()); // до закриття бою
      document.getElementById('btn-close')!.click();
      expect(f.ui.mission).toBeNull();
      expect(onReturn).toHaveBeenCalledTimes(1);
      const [a, b] = callsigns(f, ids);
      expect(onReturn.mock.calls[0]![0].map((x) => [x.id, x.line])).toEqual([
        [ids[0], `Втрата: рекрут «${a}» — 1 місія, 40 вбивств`],
        [ids[1], `Втрата: рекрут «${b}» — 1 місія, 8 вбивств`],
      ]);
    });

    it('ніхто нікого не вбив — блоку немає, усі в ряду', () => {
      const { ids, f } = fight([]);
      expect(best()).toBeNull();
      expect(busts()).toEqual(callsigns(f, ids));
    });
  });

  it('п43.3 (аудит PR #809): вікно результату — посередині канви, завширшки до 360 px, у межах поля бою', () => {
    const size = (id: string, v: Record<string, number>): void => {
      for (const [k, n] of Object.entries(v)) Object.defineProperty(document.getElementById(id)!, k, { configurable: true, value: n });
    };
    const place = (stage: number): string[] => {
      const f = makeFixture();
      f.battle.launch(firstTarget(f));
      const panel = document.getElementById('battle-panel')!;
      Object.defineProperty(panel, 'clientWidth', { configurable: true, value: stage });
      size('battle', { offsetLeft: 20, offsetTop: 30, clientWidth: Math.min(600, stage - 20) });
      f.battle.finish('поразка');
      const s = document.getElementById('bresult')!.style;
      return [s.left, s.top, s.width];
    };
    expect(place(700)).toEqual(['140px', '38px', '360px']); // центр канви 320 − 180
    expect(place(300)).toEqual(['8px', '38px', '284px']); // вузьке поле — ширина поля мінус поля по 8 px
  });

  it('Т.33: плашка ходу демонів — поки грають анімації і не менше секунди; далі підсумок до першої дії', () => {
    vi.useFakeTimers();
    try {
      let queue: unknown[] = [{}];
      const f = makeFixture({ hasRaf: () => true });
      f.deps.anim.queued = () => queue as never;
      f.battle.launch(firstTarget(f));
      const plate = document.getElementById('bturn')!;
      f.battle.alienTurnDone(f.ui.mission!.state.log.length, 'Ваш хід.');
      f.battle.renderBattle();
      expect(document.getElementById('binfo')!.textContent).toBe('');
      expect(document.getElementById('bctx-turn')!.textContent).toBe('хід демонів Розриву');
      expect(plate.classList.contains('hidden')).toBe(false);
      expect(plate.classList.contains('done')).toBe(false);
      expect(plate.textContent).toBe('ХІД ДЕМОНІВ РОЗРИВУ…Демони діють. Зачекайте.Клік / пробіл / Esc — пропустити');
      expect(f.battle.playerTurnActive()).toBe(false); // хід гравця не починається
      expect((document.getElementById('btn-end') as HTMLButtonElement).disabled).toBe(true);
      f.battle.dismissTurnPlate(); // дія гравця плашку ходу не прибирає
      vi.advanceTimersByTime(1000); // секунда минула, анімації ще в черзі
      expect(f.battle.playerTurnActive()).toBe(false);
      queue = [];
      vi.advanceTimersByTime(100);
      f.battle.renderBattle();
      expect(f.battle.playerTurnActive()).toBe(true);
      expect(plate.classList.contains('done')).toBe(true);
      expect(document.getElementById('binfo')!.textContent).toBe('Ваш хід.');
      expect(document.getElementById('bctx-turn')!.textContent).toMatch(/^хід \d+ · загін$/);
      expect(plate.textContent).toBe('ХІД ДЕМОНІВ РОЗРИВУ — ПІДСУМОКДемони не атакували.Демонів у полі зору: 0');
      // п43.2 (ADR-0282): смуга над полем — напис і значки (aria-hidden), рядки — прихованим підписом
      expect(plate.querySelector<HTMLElement>('.ts-title')!.dataset.t).toBe('ХІД ДЕМОНІВ');
      expect([...plate.querySelectorAll<HTMLElement>('.ts-chip')].map((c) => String(c.dataset.g) + String(c.dataset.v))).toEqual([
        '⌖0',
        '◉0',
      ]);
      expect(plate.querySelector('.ts-row')!.getAttribute('aria-hidden')).toBe('true');
      expect(plate.querySelector<HTMLElement>('.ts-title')!.title).toBe('ХІД ДЕМОНІВ РОЗРИВУ — ПІДСУМОК');
      const row = plate.querySelector('.ts-row');
      f.battle.renderBattle(); // той самий підсумок — DOM не перебудовується (підказка під курсором не губиться)
      expect(plate.querySelector('.ts-row')).toBe(row);
      f.battle.dismissTurnPlate();
      expect(plate.classList.contains('hidden')).toBe(true);
      f.battle.alienTurnDone(f.ui.mission!.state.log.length, '');
      f.battle.dismissTurnPlate(true);
      expect(f.battle.playerTurnActive()).toBe(true);
      f.battle.alienTurnDone(f.ui.mission!.state.log.length, '');
      f.battle.close();
      vi.advanceTimersByTime(5000);
      f.battle.alienTurnDone(0, ''); // без місії — нічого
    } finally {
      vi.useRealTimers(); // Т.150: і на падінні — фейк-таймери не протікають у наступні тести під shuffle
    }
  });

  // Канва 640 × 640 (32 px на клітинку) і смуга, ширина якої, як у браузері, не більша за її max-width
  const stripAt = (start: number) => {
    let content = start;
    const f = makeFixture({ hasRaf: () => true });
    f.battle.launch(firstTarget(f));
    const cv = document.getElementById('battle') as HTMLCanvasElement;
    const size = (el: HTMLElement, w: number, h: number): void => {
      for (const [k, v] of [
        ['clientWidth', w],
        ['clientHeight', h],
        ['offsetWidth', w],
        ['offsetHeight', h],
      ] as const)
        Object.defineProperty(el, k, { configurable: true, value: v });
    };
    size(cv, 640, 640); // 32 px на клітинку
    const box = document.getElementById('bturn')!;
    size(box, content, 28);
    Object.defineProperty(box, 'offsetWidth', {
      configurable: true,
      get: () => Math.min(content, parseFloat(box.style.maxWidth) || content),
    });
    const st = f.ui.mission!.state;
    const strip = (...cells: Vec2[]): string[] => {
      st.reinforce = { count: cells.length, warnAfter: 1, turns: 1, done: false, cells } as unknown as GameState['reinforce'];
      f.battle.autoAlienTurn(null);
      f.battle.renderBattle();
      return [box.style.left, box.style.top, box.style.maxWidth];
    };
    return { f, strip, widen: (w: number) => void (content = w) };
  };

  it('ADR-0372 п. 2: смуга закрила б ⚑ — стає на клітинку нижче й правіше; ⚑ збоку, внизу чи зник — у кутку', () => {
    const { strip } = stripAt(180); // у кутку: 8…188 × 8…36 — клітинки 0…5 двох верхніх рядів
    const corner = strip();
    expect(corner.slice(0, 2)).toEqual(['8px', '8px']);
    const inner = strip({ x: 3, y: 0 });
    expect(inner.slice(0, 2)).toEqual(['36px', '36px']);
    expect(36 + parseFloat(inner[2])).toBe(604); // до правого стовпця (608…640) не доходить: край мапи видно весь
    expect(strip({ x: 0, y: 1 })).toEqual(inner);
    expect(strip({ x: 19, y: 0 }, { x: 5, y: 0 })).toEqual(inner);
    for (const at of [
      { x: 6, y: 0 },
      { x: 0, y: 2 },
      { x: 3, y: 19 },
    ])
      expect(strip(at), JSON.stringify(at)).toEqual(corner);
  });

  it('ADR-0372 п. 2: смуга завширшки з поле не стрибає між двома місцями, а ⚑ у правому стовпці видно', () => {
    const { f, strip } = stripAt(2000);
    const box = document.getElementById('bturn')!;
    const inner = strip({ x: 19, y: 1 });
    expect(inner.slice(0, 2)).toEqual(['36px', '36px']);
    for (let i = 0; i < 3; i++) {
      f.battle.renderBattle();
      expect([box.style.left, box.style.top, box.style.maxWidth]).toEqual(inner);
    }
    expect(strip({ x: 19, y: 0 })).toEqual(inner); // інший ⚑ — розмір міряно знову в кутку, а не після зсуву
    expect(strip().slice(0, 2)).toEqual(['8px', '8px']);
  });

  it('ADR-0372 п. 5: збільшене поле, край мапи за вікном — смуга, що закрила б ⚑, поля не покидає', () => {
    const { f, strip } = stripAt(180);
    const at = (ox: number, oy: number): string[] => {
      f.ui.view = { s: 2, ox, oy };
      return strip({ x: 5, y: 0 }).slice(0, 2);
    };
    expect(at(0, 0)).toEqual(['8px', '8px']);
    expect(at(200, 0)).toEqual(['8px', '68px']); // стовпець 0 за лівим краєм вікна
    const edge = (ox: number, oy: number, cell: Vec2): string[] => {
      f.ui.view = { s: 2, ox, oy };
      return strip(cell).slice(0, 2);
    };
    expect(edge(0, 200, { x: 1, y: 3 })).toEqual(['68px', '8px']); // ряд 0 за верхнім краєм вікна
    expect(edge(200, 0, { x: 0, y: 0 })).toEqual(['8px', '8px']); // ⚑ сам за лівим краєм — смуга його не закриває
    expect(edge(0, 200, { x: 1, y: 0 })).toEqual(['8px', '8px']); // ⚑ за верхнім краєм
  });

  it('ADR-0372 п. 5: той самий ⚑, а підсумок ширший чи поле інше — місце смуги рахується знову', () => {
    const { f, strip, widen } = stripAt(60);
    const box = document.getElementById('bturn')!;
    const place = (): string[] => [box.style.left, box.style.top];
    expect(strip({ x: 3, y: 0 }).slice(0, 2)).toEqual(['8px', '8px']); // «ДІЮТЬ» — вузька: 8…68
    widen(180);
    f.battle.alienTurnDone(f.ui.mission!.state.log.length, '');
    f.battle.renderBattle();
    expect(place()).toEqual(['36px', '36px']);
    // На весь екран панелі й виріз телефона звужують поле, а вид на місці: ⚑ опиняється за краєм вільного місця
    onTestFinished(() => document.body.classList.remove('battle-full'));
    document.body.classList.add('battle-full');
    f.battle.renderBattle();
    f.ui.view = { s: 2 / 3, ox: 0, oy: 0 }; // ті самі 32 px на клітинку
    f.battle.renderBattle();
    expect(place()).toEqual(['36px', '36px']);
    Object.defineProperty(document.getElementById('bsquad')!, 'offsetHeight', { configurable: true, value: 60 });
    f.battle.renderBattle();
    expect(place()).toEqual(['8px', '74px']);
    Object.defineProperty(document.getElementById('bsquad')!, 'offsetHeight', { configurable: true, value: 0 });
    widen(2000);
    expect(strip({ x: 17, y: 0 }).slice(0, 2)).toEqual(['36px', '36px']);
    document.getElementById('battle-panel')!.style.paddingRight = '100px';
    f.battle.renderBattle();
    expect(place()).toEqual(['8px', '14px']);
  });

  it('Т.117: пропуск плашки «діють» — черга анімацій скидається, одразу підсумок; без плашки і в авто-бої пропуску немає', () => {
    vi.useFakeTimers();
    try {
      const f = makeFixture({ hasRaf: () => true });
      f.deps.anim.queued = () => [{}] as never; // анімації ходу ще грають
      const cancel = vi.fn();
      f.deps.anim.cancel = cancel;
      f.battle.launch(firstTarget(f));
      cancel.mockClear();
      const plate = document.getElementById('bturn')!;
      expect(f.battle.skipAlienTurn()).toBe(false); // плашки немає
      f.battle.alienTurnDone(f.ui.mission!.state.log.length, 'Ваш хід.');
      f.battle.renderBattle();
      expect(plate.querySelector('.bturn-skip')!.textContent).toBe('Клік / пробіл / Esc — пропустити');
      expect(f.battle.skipAlienTurn()).toBe(true);
      f.battle.renderBattle(); // у фікстурі renderAll — заглушка
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0); // таймер плашки знято
      expect(f.battle.playerTurnActive()).toBe(true);
      expect(plate.classList.contains('done')).toBe(true);
      expect(document.getElementById('binfo')!.textContent).toBe('Ваш хід.');
      expect(f.battle.skipAlienTurn()).toBe(false); // підсумок пропуском не прибирається
      expect(plate.classList.contains('done')).toBe(true);
      f.battle.autoAlienTurn(null); // авто-бій: плашка без пропуску
      f.battle.renderBattle();
      expect(plate.textContent).toBe('ХІД ДЕМОНІВ РОЗРИВУ…Демони діють. Зачекайте.');
      expect(f.battle.skipAlienTurn()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Т.48: закриття бою посеред ходу демонів знімає таймер плашки', () => {
    vi.useFakeTimers();
    try {
      const f = makeFixture({ hasRaf: () => true });
      f.deps.anim.queued = () => [{}] as never; // анімації ходу ще грають
      f.battle.launch(firstTarget(f));
      f.battle.alienTurnDone(f.ui.mission!.state.log.length, 'Ваш хід.');
      expect(vi.getTimerCount()).toBe(1); // плашка чекає анімацій
      f.battle.close();
      expect(vi.getTimerCount()).toBe(0);
      expect(document.getElementById('bturn')!.classList.contains('hidden')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Т.33: причина під неактивною плиткою — замість підпису; повертається з причиною', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const sel = f.ui.mission!.state.units.find((u) => u.side === 'player')!;
    f.ui.selectedId = sel.id;
    sel.ap = 0;
    f.battle.renderBattle();
    const cap = (id: string): HTMLElement => document.querySelector<HTMLElement>('#' + id + ' .tb-cap')!;
    for (const id of ['btn-snap', 'btn-aimed', 'btn-auto', 'btn-ow']) {
      expect(cap(id).textContent, id).toBe('мало AP');
      expect(cap(id).classList.contains('tb-why')).toBe(true);
    }
    expect(cap('btn-medkit').textContent).toBe('без гелю');
    expect(cap('btn-grenade').textContent).toBe('без гранат');
    f.ui.mission!.state.items = { [sel.id]: { medkit: true, grenade: true } };
    f.battle.renderBattle();
    expect(cap('btn-medkit').textContent).toBe('мало AP');
    sel.ap = sel.maxAp;
    f.battle.renderBattle();
    expect(cap('btn-snap').textContent).toBe('Швидкий');
    expect(cap('btn-snap').classList.contains('tb-why')).toBe(false);
    expect(cap('btn-grenade').textContent).toBe('Граната');
  });

  it('п20.4 (EARS 6, ADR-0168): режими, яких зброя не має, — вимкнені плитки «немає в зброї»; «Точний» без прицільного', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const st = f.ui.mission!.state;
    const sel = st.units.find((u) => u.side === 'player')!;
    f.ui.selectedId = sel.id;
    st.roles = { [sel.id]: { role: 'sniper', used: false } };
    const cap = (id: string): HTMLElement => document.querySelector<HTMLElement>('#' + id + ' .tb-cap')!;
    const tile = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;
    sel.weapon = SHOTGUN;
    f.battle.renderBattle();
    expect(['btn-snap', 'btn-aimed', 'btn-auto'].map((id) => [cap(id).textContent, tile(id).disabled])).toEqual([
      ['Швидкий', false],
      ['немає в зброї', true],
      ['немає в зброї', true],
    ]);
    expect(tile('btn-aimed').title).toContain('— у зброї «Дробовик «Шквал»» цього режиму немає');
    expect([cap('btn-role').textContent, tile('btn-role').disabled]).toEqual(['без прицільного', true]);
    expect(tile('btn-role').title).toContain('не має прицільного режиму');
    sel.ap = 0; // причина «немає в зброї» старша за «мало AP»
    f.battle.renderBattle();
    expect([cap('btn-snap').textContent, cap('btn-aimed').textContent]).toEqual(['мало AP', 'немає в зброї']);
    sel.ap = sel.maxAp;
    sel.weapon = SNIPER_RIFLE;
    f.battle.renderBattle();
    expect(['btn-snap', 'btn-aimed', 'btn-auto'].map((id) => cap(id).textContent)).toEqual([
      'немає в зброї',
      'Прицільний',
      'немає в зброї',
    ]);
    expect([cap('btn-role').textContent, tile('btn-role').disabled]).toEqual(['Точний', false]);
    // аудит PR #531: ціна в кутку і тултіп — за зброєю вибраного
    const ap = (id: string): string => document.querySelector('#' + id + ' .tb-ap')!.textContent!;
    expect([ap('btn-aimed'), tile('btn-aimed').title]).toEqual(['6 AP', '6 AP · ×1,3 · 1 куля · клавіша 2']);
    sel.weapon = MACHINE_GUN;
    f.battle.renderBattle();
    expect([ap('btn-auto'), tile('btn-auto').title]).toEqual(['5 AP', '5 AP · ×0,6 · 4 кулі · клавіша 3']);
    f.ui.selectedId = null; // без вибору — числа «Гарта»
    f.battle.renderBattle();
    expect([ap('btn-aimed'), ap('btn-auto'), tile('btn-auto').title]).toEqual(['5 AP', '4 AP', '4 AP · ×0,5 · 3 кулі · клавіша 3']);
  });

  it('п16.4: плитка «Роль» — підпис, іконка й ціна за роллю вибраного, причина з ядра (EARS 6)', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const st = f.ui.mission!.state;
    const [a, b] = st.units.filter((u) => u.side === 'player');
    const tile = document.getElementById('btn-role') as HTMLButtonElement;
    const cap = (): string => tile.querySelector('.tb-cap')!.textContent!;
    const ap = (): string => tile.querySelector('.tb-ap')!.textContent!;
    const icon = (): string => tile.querySelector('svg')!.dataset.icon!;
    f.ui.selectedId = a.id;
    f.battle.renderBattle();
    expect([cap(), ap(), tile.disabled]).toEqual(['без ролі', '', true]);
    st.roles = { [a.id]: { role: 'sniper', used: false }, [b.id]: { role: 'medic', used: true } };
    f.battle.renderBattle();
    expect([cap(), ap(), icon(), tile.disabled, tile.getAttribute('aria-label')]).toEqual(['Точний', '6 AP', 'precise', false, 'Точний']);
    a.ap = 5;
    f.battle.renderBattle();
    expect([cap(), tile.disabled]).toEqual(['мало AP', true]);
    expect(tile.title).toContain('Недостатньо очок дій: «Точний постріл» — 6 AP');
    f.ui.selectedId = b.id;
    f.battle.renderBattle();
    expect([cap(), ap(), icon()]).toEqual(['вже було', '2 AP', 'aid']);
    // аудит PR #501: хід демонів — плитка неактивна і з доступною дією
    f.ui.selectedId = a.id;
    a.ap = 10;
    f.battle.renderBattle();
    expect(tile.disabled).toBe(false);
    st.activeSide = 'alien';
    f.battle.renderBattle();
    expect(tile.disabled).toBe(true);
  });

  it('п16.4: ролі ростеру — у бій місії (deployRoles); загиблий — рядок втрати, підвищені — рядок «▲ Підвищення»', () => {
    const f = makeFixture();
    const party = f.deps.getParty();
    const [first, second] = party.roster.soldiers;
    party.roster.careers[first.id] = { ...party.roster.careers[first.id], xp: 2, role: 'assault' };
    party.roster.careers[second.id] = { ...party.roster.careers[second.id], xp: 1 };
    f.battle.launch(firstTarget(f));
    const st = f.ui.mission!.state;
    expect(st.roles).toEqual({ [first.id]: { role: 'assault', used: false } });
    for (const u of st.units) if (u.side === 'alien') u.alive = false;
    st.units.find((u) => u.id === first.id)!.alive = false;
    f.battle.finish('перемога');
    const lines = vi.mocked(f.deps.journal).mock.calls.map((c) => c[0]);
    expect(lines).toContain('✝ Втрата: боєць «Крук» — 1 місія, 0 вбивств');
    expect(lines).toContain('▲ Підвищення: «Шрам» — боєць');
    // картка смуги загону лишає загиблому позивний, з яким він ішов у бій
    f.battle.renderBattle();
    expect(document.querySelector('#bsquad [data-unit="' + first.id + '"] .sq-name')!.textContent).toBe('»Крук');
  });

  it('п22.3 (ADR-0185): підвищений до «Сержанта» після бою — без гілки (вибір — у вікні main.ts, не правило бота)', () => {
    const f = makeFixture();
    const party = f.deps.getParty();
    const [first] = party.roster.soldiers;
    party.roster.careers[first.id] = { ...party.roster.careers[first.id], xp: 4, role: 'assault' };
    f.battle.launch(firstTarget(f));
    const st = f.ui.mission!.state;
    for (const u of st.units) if (u.side === 'alien') u.alive = false;
    f.battle.finish('перемога');
    const c = party.roster.careers[first.id];
    expect(rankOf(c.xp)).toBe(SERGEANT_RANK);
    expect(c.branches).toBeUndefined();
    expect(awaitingBranch(c)).toBe('sergeant');
  });

  it('поразка: банер «загін втрачено», НЛО лишається активним', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    f.battle.finish('поразка');
    expect(f.ui.battleResult).toBe('поразка');
    expect(document.getElementById('bresult')!.innerHTML).toContain('ЗАГІН ВТРАЧЕНО');
  });

  it('П15.2 (ADR-0075): «евакуйовано» — банер, без премії, НЛО лишається активним', () => {
    const f = makeFixture();
    const probeId = firstTarget(f);
    f.battle.launch(probeId);
    const moneyBefore = f.party.econ.money;
    f.battle.finish('евакуйовано');
    expect(f.ui.battleResult).toBe('евакуйовано');
    expect(document.getElementById('bresult')!.innerHTML).toContain('ЕВАКУЙОВАНО');
    expect(f.party.econ.money).toBe(moneyBefore); // премія не нараховується (creditMissionBonus не викликається)
    expect(f.party.geo.probes.some((u) => u.id === probeId)).toBe(true); // НЛО лишається приземленим
    expect(f.party.geo.log.some((e) => e.type === 'mission_evacuated' && e.probeId === probeId)).toBe(true);
  });

  it('checkOutcome: усі прибульці мертві → перемога і фініш (одним викликом)', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const st = f.ui.mission!.state;
    for (const u of st.units) if (u.side === 'alien') u.alive = false;
    expect(f.battle.checkOutcome()).toBe(true);
    expect(f.ui.battleResult).toBe('перемога');
  });
});

// П11.6 (Фаза 11, ADR-0058): валідні цілі гелю і стан кнопок витратників.
describe('validHealTargets: цілі гелю (П11.6, ADR-0058)', () => {
  const healer = makeUnit({ id: 'med', side: 'player', pos: { x: 5, y: 5 } });
  const mk = (id: string, x: number, y: number, hp = 10, alive = true): Unit => makeUnit({ id, side: 'player', pos: { x, y }, hp, alive });
  const state = (units: Unit[]): GameState => createGame({ map: { width: 20, height: 20, blocked: new Set() }, units: [healer, ...units] });

  it('поранений сусід поруч — валідна ціль; здоровий/далеко/мертвий/прибулець — ні', () => {
    const mate = mk('w1', 6, 5, 7); // поранений сусід
    const st = state([mate, mk('w2', 6, 6, 10), mk('w3', 10, 10, 3), mk('w4', 5, 6, 0, false)]);
    expect(validHealTargets(st, healer)).toEqual([mate]);
    healer.hp = 4; // лікар поранений — собі теж ціль (відстань 0)
    expect(validHealTargets(st, healer).map((t) => t.id)).toEqual(['med', 'w1']);
    healer.hp = 10;
    const alien = makeUnit({ id: 'a1', side: 'alien', pos: { x: 5, y: 6 }, hp: 5 });
    expect(validHealTargets(state([alien]), healer)).toEqual([]);
  });
});

describe('renderBattle: кнопки витратників (П11.6, ADR-0058)', () => {
  it('без вибору — вимкнені з причиною; з предметом — активні, armed у зведеному режимі', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    f.battle.renderBattle();
    const med = document.getElementById('btn-medkit') as HTMLButtonElement;
    const gren = document.getElementById('btn-grenade') as HTMLButtonElement;
    expect(med.disabled).toBe(true);
    expect(gren.disabled).toBe(true);
    expect(med.title).toContain('гелю немає');
    expect(gren.title).toContain('гранати немає');
    const s = f.ui.mission!.state.units.find((u) => u.side === 'player')!;
    f.ui.selectedId = s.id;
    f.ui.mission!.state.items = { [s.id]: { medkit: true, grenade: true } };
    f.battle.renderBattle();
    expect(med.disabled).toBe(false);
    expect(gren.disabled).toBe(false);
    f.ui.itemMode = 'medkit';
    f.battle.renderBattle();
    expect(med.classList.contains('armed')).toBe(true);
    expect(gren.classList.contains('armed')).toBe(false);
  });
});

// П13.2 (ADR-0066): тулбар бойових дій — критерії кроку: причини блокування
// дій на плитках (П6.14) та іконки без повторного малювання (idle → 0 перерисовок).
describe('тулбар: причини блокування дій (П13.2, критерій 1)', () => {
  it('без AP — постріл з причиною; хід прибульців — приглушено; зведення — .armed (без вибору — див. тест витратників вище)', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const s = f.ui.mission!.state.units.find((u) => u.side === 'player')!;
    f.ui.selectedId = s.id;
    s.ap = 0;
    f.battle.renderBattle();
    const snap = document.getElementById('btn-snap') as HTMLButtonElement;
    expect(snap.disabled).toBe(true); // AP не вистачає
    expect(snap.title).toContain('не вистачає AP (потрібно ' + s.weapon.modes.snap.apCost + ')');
    s.ap = s.maxAp;
    f.ui.fireMode = 'snap';
    f.battle.renderBattle();
    expect(snap.classList.contains('armed')).toBe(true); // зведений режим — плитка .armed
    f.ui.mission!.state.activeSide = 'alien';
    f.battle.renderBattle();
    expect((document.getElementById('btn-end') as HTMLButtonElement).disabled).toBe(true); // хід прибульців
    expect(snap.disabled).toBe(true);
  });

  it('renderBattle не чіпає іконки плиток (idle → 0 перерисовок, ADR-0029; Т.123 — іконки svg)', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const icons = (): Element[] => [...document.querySelectorAll('#btoolbar svg.tb-icon')];
    const before = icons();
    const drawn = before.map((i) => i.outerHTML);
    // п16.4: + плитка «Роль»; п22.7: + «Стимул»; п26.3: + «Позиція»; п29.10: + «Снаряд», «Тактика» і дві в картці «Тактика»; п33.5: + «Заряд»; п75.4: + «Тенета» і «Стрибок»; п82.3: + «Жайвір»; п83.4: + «Кріт»
    expect(before.length).toBe(21);
    f.battle.renderBattle(); // стан плиток — DOM, іконки не чіпаються
    f.battle.renderBattle();
    const after = icons();
    expect(after.length).toBe(21);
    after.forEach((icon, i) => expect(icon).toBe(before[i])); // ті самі вузли, не перестворені
    expect(after.map((i) => i.outerHTML)).toEqual(drawn);
  });
});

describe('Фікс П14.8 (фідбек валідації): смерть у черзі ще не відтворена', () => {
  // «старий баг» блимання: ядро застосовує смерть миттєво (alive=false), а
  // кадр згасання відтворюється лише після трасера — загиблий має лишатися
  // на полі до свого кадру (поза «зник → з'явився → зник»).
  const recCtx = (ops: string[]): CanvasRenderingContext2D =>
    new Proxy(
      {},
      {
        get:
          (_t, p) =>
          (...args: unknown[]) => {
            ops.push(String(p) + '(' + args.map(String).join(',') + ')');
            return undefined;
          },
        set: (_t, p) => {
          ops.push('set:' + String(p));
          return true;
        },
      }
    ) as unknown as CanvasRenderingContext2D;

  const withRecCtx = (render: () => void): string[] => {
    const ops: string[] = [];
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
    const prev = proto.getContext;
    proto.getContext = () => recCtx(ops);
    try {
      render();
    } finally {
      proto.getContext = prev;
    }
    return ops;
  };

  it('загиблий з невідтвореною смертю в черзі малюється статично; без смерті в черзі — ні', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    // керований бій: сусіди, смерть застосована, черга — активний трасер + смерть
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 2, y: 2 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 3, y: 2 }, hp: 10, maxHp: 10 }),
      ],
    });
    const victim = g.units[1]!;
    victim.alive = false; // стан ядра фінальний
    f.ui.mission!.state = g;
    const tracer = makeTracerAnim('player', { x: 2, y: 2 }, { x: 3, y: 2 }, true, 's1');
    const death = makeDeathAnim(victim);
    f.deps.anim.active = () => tracer;
    f.deps.anim.queued = () => [tracer, death];
    const ops = withRecCtx(() => f.battle.renderBattle());
    // силует загиблого на полі: його плашка HP малює число 0 (живий солдат стріляє — у позі
    // «вогонь» плашки числа немає, Т.132)
    expect(ops.some((o) => o.startsWith('fillText(0,'))).toBe(true);
    expect(ops.some((o) => o.startsWith('fillText(10,'))).toBe(false);
    // смерті в черзі нема (кадр відтворено/скасовано) — загиблий зникає одразу
    f.deps.anim.queued = () => [tracer];
    const ops2 = withRecCtx(() => f.battle.renderBattle());
    expect(ops2.some((o) => o.startsWith('fillText(0,'))).toBe(false);
  });

  // Т.702 (ADR-0344 п. 6): кожна тонка лінія підказки вдень — на темній підкладці; уночі й без денних картин — без неї
  it('Т.702: удень підкладку мають зона ходу, шлях, рамки висадки, цілей, вибуху й струменя; уночі й без картин — ні', () => {
    const CASING = 'rgba(8,14,26,0.6)';
    const img = { width: 1024, height: 1024 } as unknown as CanvasImageSource;
    const loadAll = (_url: string, onLoad: (i: CanvasImageSource) => void): void => onLoad(img);
    const inits = [initMetroMap, initMetroTiles, initDistrictTiles, initDistrictFloors];
    inits.forEach((init) => init(loadAll));
    let shades = 0; // заливок денної тіні в останньому кадрі
    // лінії підкладки в кадрі
    const cased = (render: () => void): string[] => {
      let state: Record<string, unknown> = {};
      const stack: Record<string, unknown>[] = [];
      const lines: string[] = [];
      shades = 0;
      const call = (name: string, a: unknown[]): void => {
        if (name === 'save') stack.push({ ...state });
        if (name === 'fill' && String(state.fillStyle).startsWith('rgba(22,26,48,')) shades++;
        if (name === 'restore') state = stack.pop() ?? {};
        if (name.startsWith('stroke')) lines.push(String(state.strokeStyle) + '|' + name + a.join());
      };
      const ctx = new Proxy(
        {},
        {
          get: (_t, p) => state[String(p)] ?? ((...a: unknown[]) => call(String(p), a)),
          set: (_t, p, v) => ((state[String(p)] = v), true),
        }
      );
      const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
      const prev = proto.getContext;
      proto.getContext = () => ctx;
      try {
        render();
      } finally {
        proto.getContext = prev;
      }
      return lines.filter((l) => l.startsWith(CASING)).map((l) => l.split('|')[1]!);
    };
    try {
      const f = makeFixture();
      f.battle.launch(firstTarget(f));
      const m = f.ui.mission!;
      const minute = (hour: number): void => void Object.assign(m.briefing, { minute: hour * 60, region: 'north' });
      const at = (id: string, x: number, side: 'player' | 'alien', hp = 10): Unit =>
        makeUnit({ id, side, pos: { x, y: 2 }, hp, maxHp: 10 });
      m.state = createGame({
        map: { width: 20, height: 20, blocked: new Set<string>(), barrels: new Set(['2,4']) },
        units: [at('s1', 2, 'player'), at('s2', 1, 'player', 4), at('a1', 5, 'alien')],
      });
      f.ui.selectedId = 's1';
      const shown = (over: Partial<BattleUIState>): string[] => {
        Object.assign(f.ui, { hoverPath: null, fireMode: null, itemMode: null, tapCell: null }, over);
        return cased(() => f.battle.renderBattle());
      };
      minute(12);
      const landing = shown({ fireMode: 'snap' }).filter((l) => l.endsWith(',43,43')).length;
      expect(landing, 'рамки висадки').toBeGreaterThan(0);
      expect(shown({}).filter((l) => l === 'stroke'), 'зона ходу').toHaveLength(1); // prettier-ignore
      expect(shown({ hoverPath: [{ x: 2, y: 3 }], hoverAp: 1 }).filter((l) => l === 'stroke'), 'і шлях').toHaveLength(2); // prettier-ignore
      expect(shown({ fireMode: 'snap' }), 'ціль пострілу').toContain('strokeRect242,98,44,44');
      expect(shown({ itemMode: 'medkit' }), 'ціль гелю').toContain('strokeRect50,98,44,44');
      expect(shown({ fireMode: 'snap' }), 'бочка').toContain('strokeRect98,194,44,44');
      expect(shades, 'тіні').toBe(1);
      m.state.roles = { s1: { role: 'runesmith', used: false } };
      expect(shown({ itemMode: 'ward' }), 'ціль «Оберегу»').toContain('strokeRect50,98,44,44');
      const tapCell = { x: 10, y: 2 };
      expect(shown({ itemMode: 'grenade', tapCell }).filter((l) => l.endsWith(',43,43')).length, 'вибух').toBeGreaterThan(landing); // prettier-ignore
      // ADR-0376 п. 7: підсвічено клітинки струменя — 3, зі «Стволом» 4, — а не далекість пострілу
      m.state.units[0].weapon = WEAPONS.jet;
      expect(shown({ itemMode: 'jet', tapCell }).filter((l) => l.endsWith(',43,43')).length, 'струмінь').toBe(landing + 3); // prettier-ignore
      m.state.units[0].weapon = weaponWith('jet', 'long-barrel');
      expect(shown({ itemMode: 'jet', tapCell }).filter((l) => l.endsWith(',43,43')).length, 'струмінь зі «Стволом»').toBe(landing + 4); // prettier-ignore
      minute(23);
      expect(shown({ fireMode: 'snap' })).toEqual([]);
      minute(12);
      initDistrictTiles((url, onLoad) => (url.includes('-day') ? undefined : onLoad(img)));
      expect(shown({ fireMode: 'snap' }), 'без денного атласа — кадр нічний').toEqual([]);
      expect(shades, 'без денного атласа — і без тіней').toBe(0);
    } finally {
      inits.forEach((init) => init(() => undefined));
    }
  });

  it('п73.3: «Оберіг» — рамки цілей і плитка «Роль» у режимі; бульбашка бійця і в русі, число — за чергою анімацій', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const at = (id: string, x: number, side: 'player' | 'alien' = 'player'): Unit => makeUnit({ id, side, pos: { x, y: 2 } });
    const warded = { ...at('s3', 4), ward: 4 };
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [at('s1', 2), at('s2', 8), warded, at('s4', 9), at('a1', 5, 'alien')],
      roles: { s1: { role: 'runesmith', used: false } },
    });
    f.ui.mission!.state = g;
    f.ui.selectedId = 's1';
    const frames = (): number[] =>
      withRecCtx(() => f.battle.renderBattle())
        .map((o) => /^strokeRect\((\d+),98,44,44\)$/.exec(o))
        .filter((m) => m !== null)
        .map((m) => (Number(m[1]) - 2) / 48);
    expect(frames()).toEqual([]);
    f.ui.itemMode = 'ward';
    expect(frames(), 'себе й свого за 6 клітинок; не з «Оберегом», не за 7, не демона').toEqual([2, 8]);
    expect(document.getElementById('btn-role')!.classList.contains('armed')).toBe(true);
    f.ui.itemMode = null;
    // хід бійця з «Оберегом»: бульбашка — на кадрі руху
    const u = g.units[2]!;
    const path = [
      { x: 3, y: 2 },
      { x: 4, y: 2 },
    ];
    const move = makeMoveAnim(u, path, false);
    f.deps.anim.active = () => move;
    f.deps.anim.queued = () => [move];
    const labels = (): string[] => withRecCtx(() => f.battle.renderBattle()).filter((o) => o.startsWith('fillText(◈'));
    expect(labels()).toHaveLength(1);
    expect(labels()[0]).toMatch(/^fillText\(◈4,/);
    // реакційний вогонь посеред ходу розбив «Оберіг»: до кадру влучання — старе число
    delete u.ward;
    const hit = makeTracerAnim('alien', { x: 5, y: 2 }, { x: 4, y: 2 }, true, 'a1');
    hit.wardFx = [{ unitId: 's3', before: 3, after: 0 }];
    f.deps.anim.queued = () => [move, hit];
    expect(labels()[0]).toMatch(/^fillText\(◈3,/);
    f.deps.anim.queued = () => [move];
    expect(labels()).toEqual([]);
    // «менше руху» — та сама бульбашка на спокійному кадрі ходу
    u.ward = 4;
    f.deps.anim.active = () => ({ ...move, calm: true });
    expect(labels()).toHaveLength(1);
    // аудит PR #1197: смертельне влучання летить — «Оберіг» ще стоїть; смерть у черзі без влучання — вже ні
    delete u.ward;
    u.alive = false;
    const death = makeDeathAnim(u);
    f.deps.anim.active = () => hit;
    f.deps.anim.queued = () => [hit, death];
    expect(labels()[0]).toMatch(/^fillText\(◈3,/);
    f.deps.anim.active = () => death;
    f.deps.anim.queued = () => [death];
    expect(labels()).toEqual([]);
    // #1196: ворог — так само: у русі й до кадру смертельного влучання
    const foe = g.units[4]!;
    foe.ward = 4;
    const step = makeMoveAnim(foe, [{ x: 6, y: 2 }, foe.pos], false);
    f.deps.anim.active = () => step;
    f.deps.anim.queued = () => [step];
    expect(labels()[0]).toMatch(/^fillText\(◈4,/);
    delete foe.ward;
    foe.alive = false;
    const kill = makeTracerAnim('player', { x: 2, y: 2 }, foe.pos, true, 's1');
    kill.wardFx = [{ unitId: 'a1', before: 2, after: 0 }];
    f.deps.anim.active = () => kill;
    f.deps.anim.queued = () => [kill, makeDeathAnim(foe)];
    expect(labels()[0]).toMatch(/^fillText\(◈2,/);
  });

  it('#638: боєць, що загинув від реакційного вогню посеред ходу, у кадрі руху — один силует (анімаційний шар)', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 4, y: 2 }, hp: 7, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 8, y: 2 }, hp: 10, maxHp: 10 }),
      ],
    });
    const mover = g.units[0]!;
    const move = makeMoveAnim(
      mover,
      [
        { x: 2, y: 2 },
        { x: 3, y: 2 },
        { x: 4, y: 2 },
      ],
      true
    ); // HP 7 — до пострілу
    mover.hp = 0;
    mover.alive = false; // стан ядра фінальний: загинув у клітинці 4,2
    f.ui.mission!.state = g;
    f.deps.anim.active = () => move;
    f.deps.anim.queued = () => [move, makeTracerAnim('alien', { x: 8, y: 2 }, { x: 4, y: 2 }, true, 'a1'), makeDeathAnim(mover)];
    const ops = withRecCtx(() => f.battle.renderBattle());
    expect(ops.some((o) => o.startsWith('fillText(7,'))).toBe(true); // силует у русі — анімаційний шар
    expect(ops.some((o) => o.startsWith('fillText(0,'))).toBe(false); // і не ще один у клітинці смерті
    // кадр руху відіграно (далі трасер) — загиблий стоїть у клітинці смерті до свого кадру
    const tracer = makeTracerAnim('alien', { x: 8, y: 2 }, { x: 4, y: 2 }, true, 'a1');
    f.deps.anim.active = () => tracer;
    f.deps.anim.queued = () => [tracer, makeDeathAnim(mover)];
    const ops2 = withRecCtx(() => f.battle.renderBattle());
    expect(ops2.some((o) => o.startsWith('fillText(0,'))).toBe(true);
  });

  it('#638 (аудит PR #662): демон, що загинув у кінці свого ходу, до відтворення ходу — на початку шляху, не в клітинці смерті', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 2, y: 2 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 6, y: 2 }, hp: 0, maxHp: 10 }),
        makeUnit({ id: 'a2', side: 'alien', name: 'Мара', pos: { x: 9, y: 9 }, hp: 10, maxHp: 10 }),
      ],
    });
    const demon = g.units[1]!;
    demon.alive = false; // загинув від дозору в клітинці 6,2
    f.ui.mission!.state = g;
    const other = makeMoveAnim(
      g.units[2]!,
      [
        { x: 9, y: 9 },
        { x: 9, y: 8 },
      ],
      false
    );
    const move = makeMoveAnim(
      demon,
      [
        { x: 3, y: 4 },
        { x: 4, y: 3 },
        { x: 6, y: 2 },
      ],
      false
    );
    f.deps.anim.active = () => other;
    f.deps.anim.queued = () => [other, move, makeTracerAnim('player', { x: 2, y: 2 }, { x: 6, y: 2 }, true, 's1'), makeDeathAnim(demon)];
    // клітинка силуету загиблого — за числом HP 0 на його плашці
    const cellsOf0 = (ops: string[]): string[] =>
      ops
        .filter((o) => o.startsWith('fillText(0,'))
        .map((o) => o.slice('fillText(0,'.length, -1).split(',').map(Number))
        .map(([x, y]) => Math.floor(x! / BCELL) + ',' + Math.floor(y! / BCELL));
    expect(cellsOf0(withRecCtx(() => f.battle.renderBattle()))).toEqual(['3,4']);
    // хід відіграно — до кадру згасання в клітинці смерті
    const tracer = makeTracerAnim('player', { x: 2, y: 2 }, { x: 6, y: 2 }, true, 's1');
    f.deps.anim.active = () => tracer;
    f.deps.anim.queued = () => [tracer, makeDeathAnim(demon)];
    expect(cellsOf0(withRecCtx(() => f.battle.renderBattle()))).toEqual(['6,2']);
  });

  it('вада «боєць смикається»: хід бійця, поділений пострілом з дозору, — під час трасера боєць у клітинці влучання, не в кінцевій', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 7, y: 2 }, hp: 7, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 9, y: 2 }, hp: 10, maxHp: 10 }),
      ],
    });
    f.ui.mission!.state = g;
    const soldier = g.units[0]!;
    const tracer = makeTracerAnim('alien', { x: 9, y: 2 }, { x: 4, y: 2 }, true, 'a1'); // дозор влучив на (4,2)
    const rest = makeMoveAnim(
      soldier,
      [
        { x: 4, y: 2 },
        { x: 5, y: 2 },
        { x: 6, y: 2 },
        { x: 7, y: 2 },
      ],
      false
    );
    f.deps.anim.active = () => tracer;
    f.deps.anim.queued = () => [tracer, rest];
    // клітинка силуету бійця — за числом HP 7 на його плашці
    const cellsOf7 = (ops: string[]): string[] =>
      ops
        .filter((o) => o.startsWith('fillText(7,'))
        .map((o) => o.slice('fillText(7,'.length, -1).split(',').map(Number))
        .map(([x, y]) => Math.floor(x! / BCELL) + ',' + Math.floor(y! / BCELL));
    expect(cellsOf7(withRecCtx(() => f.battle.renderBattle()))).toEqual(['4,2']);
    // решту шляху відіграно — боєць у кінцевій клітинці
    f.deps.anim.active = () => null;
    f.deps.anim.queued = () => [];
    expect(cellsOf7(withRecCtx(() => f.battle.renderBattle()))).toEqual(['7,2']);
  });

  it('Т.716: гончак, що посеред ходу йде клітинками в тумані, не повертається на початок шляху; загиблий у цьому ході — теж', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const g = createGame({
      // стіна між бійцем і серединою шляху: початок і кінець шляху видно, середину — ні
      map: { width: 20, height: 20, blocked: new Set(['5,7', '6,7', '7,7']) },
      units: [makeUnit({ id: 's1', side: 'player', pos: { x: 6, y: 9 }, hp: 9, maxHp: 10 }), makeEnemy('hound', 'a1', 0, { x: 12, y: 5 })],
    });
    f.ui.mission!.state = g;
    const hound = g.units[1]!;
    const vis = f.battle.visibleCells();
    const path = Array.from({ length: 13 }, (_, x) => ({ x, y: 5 }));
    const seen = path.map((c) => vis.has(c.x + ',' + c.y));
    expect([seen[0], seen[6], seen[12]]).toEqual([true, false, true]);
    const move = makeMoveAnim(hound, path, false);
    move.start = 0;
    f.deps.anim.active = () => move;
    const kill = makeTracerAnim('player', { x: 6, y: 9 }, { x: 12, y: 5 }, true, 's1');
    kill.hpFx = [{ unitId: 'a1', before: 7, after: 0 }]; // загиблий до свого кадру — теж з HP 7
    f.deps.anim.queued = () => [move, kill, makeDeathAnim(hound)];
    // клітинки силуету — за числом HP на його плашці: гончак — 7, боєць — 9
    const cellsOf = (ops: string[], hp: number): string[] =>
      ops
        .filter((o) => o.startsWith(`fillText(${hp},`))
        .map((o) => o.slice(`fillText(${hp},`.length, -1).split(',').map(Number))
        .map(([x, y]) => Math.floor(x! / BCELL) + ',' + Math.floor(y! / BCELL));
    const cellsAt = (t: number): string[] => {
      f.deps.anim.now = t * move.dur;
      const ops = withRecCtx(() => f.battle.renderBattle());
      expect(cellsOf(ops, 9), 'боєць на місці, t = ' + t).toEqual(['6,9']);
      return cellsOf(ops, 7);
    };
    for (const alive of [true, false]) {
      hound.alive = alive;
      expect(cellsAt(0), 'початок, живий: ' + alive).toEqual(['0,5']);
      expect(cellsAt(0.5), 'туман, живий: ' + alive).toEqual([]);
      expect(cellsAt(1), 'кінець, живий: ' + alive).toEqual(['12,5']);
    }
  });

  it('Т.218: HP за чергою — влучання ще летить: живий демон з HP 4 і загиблий показують HP до свого кадру', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 2, y: 2 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 6, y: 2 }, hp: 4, maxHp: 10 }),
        makeUnit({ id: 'a2', side: 'alien', name: 'Мара', pos: { x: 3, y: 3 }, hp: 0, maxHp: 10 }),
      ],
    });
    g.units[2]!.alive = false;
    f.ui.mission!.state = g;
    const hit = makeTracerAnim('player', { x: 2, y: 2 }, { x: 6, y: 2 }, true, 's1');
    hit.hpFx = [{ unitId: 'a1', before: 7, after: 4 }];
    const kill = makeTracerAnim('player', { x: 2, y: 2 }, { x: 3, y: 3 }, true, 's1');
    kill.hpFx = [{ unitId: 'a2', before: 3, after: 0 }];
    f.deps.anim.queued = () => [makeMoveAnim(g.units[0]!, [{ x: 2, y: 2 }], false), hit, kill, makeDeathAnim(g.units[2]!)];
    const ops = withRecCtx(() => f.battle.renderBattle());
    expect(ops.some((o) => o.startsWith('fillText(7,'))).toBe(true);
    expect(ops.some((o) => o.startsWith('fillText(3,'))).toBe(true);
    expect(ops.some((o) => o.startsWith('fillText(4,') || o.startsWith('fillText(0,'))).toBe(false);
    f.deps.anim.queued = () => [];
    const ops2 = withRecCtx(() => f.battle.renderBattle());
    expect(ops2.some((o) => o.startsWith('fillText(4,'))).toBe(true); // черга відіграла — HP ядра
  });

  it('Т.218 (аудит PR #534): знімок HP передається з бою — надлишкова шкода смертельного влучання не завищує «до»', () => {
    const pushed: unknown[][] = [];
    const f = makeFixture({ hasRaf: () => true });
    f.deps.anim.push = (a: unknown[]) => pushed.push(a);
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 2, y: 2 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 6, y: 2 }, hp: 10, maxHp: 10 }),
      ],
    });
    f.ui.mission!.state = g;
    const a1 = g.units[1]!;
    f.battle.enqueueAnims(g.log.length); // знімок до першої пачки: 10
    a1.hp = 6;
    g.log.push({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 4 });
    f.battle.enqueueAnims(g.log.length - 1);
    a1.hp = 0;
    a1.alive = false;
    g.log.push(
      { type: 'death', unitId: 'a1', killerId: 's1' },
      { type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 8 }
    );
    f.battle.enqueueAnims(g.log.length - 2);
    const fx = (batch: unknown[]) => (batch.find((a) => (a as { kind: string }).kind === 'tracer') as { hpFx?: unknown[] }).hpFx;
    expect(fx(pushed[pushed.length - 2])).toEqual([{ unitId: 'a1', before: 10, after: 6 }]);
    expect(fx(pushed[pushed.length - 1])).toEqual([{ unitId: 'a1', before: 6, after: 0 }]); // без знімка — 8
  });

  // Фідбек власника 2026-10-22: трасер бою стартує з ДУЛА стрільця (якір
  // MUZZLE_ANCHOR у render.ts), фліп — фактичний facing кадру: демон у нативі
  // (вліво) — дуло лівого краю кадру (Т.132: якір у просторі 96); постріл по солдату праворуч від
  // демона — дзеркальний якір. renderBattle передає підказку в drawAnimFrame.
  it('трасер демона: старт з дула (натив вліво), постріл вправо — дзеркальний якір', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 3, y: 5 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 5, y: 5 }, hp: 10, maxHp: 10 }),
      ],
    });
    f.ui.mission!.state = g;
    // натив: демон (5,5) стріляє вліво по солдату (3,5) — facing −1, без дзеркала
    const left = makeTracerAnim('alien', { x: 5, y: 5 }, { x: 3, y: 5 }, false, 'a1');
    left.start = 0;
    f.deps.anim.active = () => left;
    f.deps.anim.queued = () => [left];
    const ops = withRecCtx(() => f.battle.renderBattle());
    // п17.5: дуло кадру 68 px — (264 − 34) + round(4 · 68 / 96) = 233, (264 − 47) + round(49 · 68 / 96) = 252 (центр був би 264,264)
    expect(ops).toContain('moveTo(233,252)');
    // дзеркало: той самий демон стріляє вправо (5,5)→(7,5) — facing +1, дзеркало
    const right = makeTracerAnim('alien', { x: 5, y: 5 }, { x: 7, y: 5 }, false, 'a1');
    right.start = 0;
    f.deps.anim.active = () => right;
    f.deps.anim.queued = () => [right];
    const ops2 = withRecCtx(() => f.battle.renderBattle());
    // віддзеркалене дуло: (264 − 34) + round((96 − 4) · 68 / 96) = 295
    expect(ops2).toContain('moveTo(295,252)');
  });

  // п43.5 (Т.430, ADR-0282; 272 (б)): кадр тряски влучання трохи збільшено від центру канви — край не оголюється
  it('п43.5: кадр тряски — зсув і масштаб shakeCoverScale від центру; без тряски — без масштабу', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 2, y: 2 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 6, y: 2 }, hp: 10, maxHp: 10 }),
      ],
    });
    f.ui.mission!.state = g;
    const hit = makeTracerAnim('player', { x: 2, y: 2 }, { x: 6, y: 2 }, true, 's1');
    hit.start = 0;
    f.deps.anim.active = () => hit;
    f.deps.anim.queued = () => [hit];
    let now = 0;
    for (let t = 0; t < hit.dur && shakeOffset(hit, t).dx === 0 && shakeOffset(hit, t).dy === 0; t++) now = t + 1;
    f.deps.anim.now = now;
    const sh = shakeOffset(hit, now);
    expect(sh).not.toEqual({ dx: 0, dy: 0 });
    const ops = withRecCtx(() => f.battle.renderBattle());
    const k = shakeCoverScale(sh, 960, 960);
    expect(k).toBeGreaterThan(1);
    expect(ops).toContain('scale(' + k + ',' + k + ')');
    f.deps.anim.now = 0; // до влучання — без тряски
    const calm = withRecCtx(() => f.battle.renderBattle());
    expect(calm.some((o) => o.startsWith('scale(') && o !== 'scale(1,1)')).toBe(false);
  });

  // п43.5 (Т.430, ADR-0282; фідбек власника 10.12.2026): по завершенні ходу боєць повертається до найближчого
  // видимого ворога (і в «Авто», без клітинки прицілювання). Напрям видно з дула наступного крутого пострілу:
  // кадр «угору» напряму не змінює (facing попередній), дуло оперативника «угору» — праворуч від центру (76 з 96).
  it('п43.5: після ходу ліворуч боєць дивиться на ворога праворуч — крутий постріл з дула неповерненого кадру', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 5, y: 5 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 7, y: 5 }, hp: 10, maxHp: 10 }),
      ],
    });
    f.ui.mission!.state = g;
    f.ui.selectedId = null; // «Авто»: вибраного бійця й прицілювання немає
    const move = makeMoveAnim(
      g.units[0]!,
      [
        { x: 6, y: 5 },
        { x: 5, y: 5 },
      ],
      false
    );
    move.start = 0;
    f.deps.anim.active = () => move;
    f.deps.anim.queued = () => [move];
    withRecCtx(() => f.battle.renderBattle()); // у ході — ліворуч
    f.deps.anim.active = () => null;
    f.deps.anim.queued = () => [];
    withRecCtx(() => f.battle.renderBattle()); // хід скінчено — до демона праворуч
    const up = makeTracerAnim('player', { x: 5, y: 5 }, { x: 5, y: 1 }, false, 's1');
    up.start = 0;
    f.deps.anim.active = () => up;
    f.deps.anim.queued = () => [up];
    const ops = withRecCtx(() => f.battle.renderBattle());
    // дуло кадру «угору» (76, 26 з 96) клітинки (5,5): (264 − 34) + 54 = 284, (264 − 47) + 18 = 235 (+ віддача вниз);
    // дзеркало (без п43.5 — хід ліворуч) дало б 230 + 14 = 244
    const muzzle = (x: number): boolean => ops.some((o) => /^moveTo\(\d+,\d+\)$/.test(o) && o.startsWith('moveTo(' + x + ',23'));
    expect(muzzle(284)).toBe(true);
    expect(muzzle(244)).toBe(false);
  });

  // аудит PR #813: привид, чий хід у черзі прихований (видно лише впритул), не намальований — і боєць до нього не
  // повертається (поворот не видає, з якого боку привид, ADR-0006)
  it('п43.5: після ходу боєць не повертається до непоказаного привида (прихований хід у черзі)', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 5, y: 5 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 8, y: 5 }, hp: 10, maxHp: 10 }),
      ],
    });
    f.ui.mission!.state = g;
    f.ui.selectedId = null;
    const move = makeMoveAnim(
      g.units[0]!,
      [
        { x: 6, y: 5 },
        { x: 5, y: 5 },
      ],
      false
    );
    move.start = 0;
    f.deps.anim.active = () => move;
    f.deps.anim.queued = () => [move];
    withRecCtx(() => f.battle.renderBattle()); // у ході — ліворуч
    const ghost = makeMoveAnim(
      g.units[1]!,
      [
        { x: 7, y: 5 },
        { x: 8, y: 5 },
      ],
      false
    );
    ghost.veiled = true; // перший хід привида в черзі — прихований, на початку шляху (7,5) не стоїть
    f.deps.anim.active = () => null;
    f.deps.anim.queued = () => [ghost];
    withRecCtx(() => f.battle.renderBattle()); // хід скінчено — видимого демона немає, поворот чекає
    const up = makeTracerAnim('player', { x: 5, y: 5 }, { x: 5, y: 1 }, false, 's1');
    up.start = 0;
    f.deps.anim.active = () => up;
    f.deps.anim.queued = () => [up];
    const ops = withRecCtx(() => f.battle.renderBattle());
    const muzzle = (x: number): boolean => ops.some((o) => /^moveTo\(\d+,\d+\)$/.test(o) && o.startsWith('moveTo(' + x + ',23'));
    expect(muzzle(244)).toBe(true); // досі ліворуч (дзеркало), як після ходу
  });

  // Т.704 (ADR-0347): зброя дивиться туди ж, куди й боєць, — стоячи теж. Стовпець пози — крок кута + 4, стоячи ще + 9.
  describe('Т.704: боєць стоячи цілить у ворога', () => {
    const sheet = { toString: () => 'AIM' } as unknown as CanvasImageSource;
    const atlas = { width: 672, height: 1632, toString: () => 'ATLAS' } as unknown as CanvasImageSource;
    beforeEach(() => {
      initUnitAtlas((_u, onLoad) => onLoad(atlas));
      initUnitAim((url, onLoad) => {
        if (!url.includes('units-poses')) onLoad(sheet); // спина й обличчя (Т.709) — тест нижче
      });
    });
    afterEach(() => {
      initUnitAtlas(() => undefined);
      initUnitAim(() => undefined);
    });
    const at = (x: number, y: number): { x: number; y: number } => ({ x, y });
    // стовпці довернутих поз ряду: 0 — оперативник, 1 — демон; порожньо — бічні кадри атласа
    const cols = (f: Fixture, row = 0): number[] =>
      withRecCtx(() => f.battle.renderBattle())
        .filter((o) => o.startsWith('drawImage(AIM,'))
        .map((o) => o.slice('drawImage(AIM,'.length).split(',').map(Number))
        .filter((a) => a[1] === row * AIM_FRAME)
        .map((a) => a[0]! / AIM_FRAME);
    const idle = (step: number): number => step + 13;
    const field = (units: Unit[]): { f: Fixture; g: GameState } => {
      const f = makeFixture();
      f.battle.launch(firstTarget(f));
      const g = createGame({ map: { width: 20, height: 20, blocked: new Set<string>() }, units });
      f.ui.mission!.state = g;
      f.ui.selectedId = null;
      return { f, g };
    };
    const soldier = (x: number, y: number): Unit => makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: at(x, y), hp: 10, maxHp: 10 });
    const demon = (id: string, x: number, y: number): Unit =>
      makeUnit({ id, side: 'alien', name: 'Морок', pos: at(x, y), hp: 10, maxHp: 10 });

    it('обидва дивляться один на одного з першого кадру: боєць угору по діагоналі, демон униз', () => {
      const { f } = field([soldier(5, 8), demon('a1', 8, 5)]);
      expect(cols(f)).toEqual([idle(2)]);
      expect(cols(f, 1)).toEqual([idle(-2)]);
    });
    it('стежить за ворогом, у якого стріляв, а не за найближчим; той зник — за найближчим', () => {
      const { f, g } = field([soldier(5, 8), demon('a1', 5, 4), demon('a2', 8, 8)]);
      expect(cols(f)).toEqual([]); // найближчий — збоку, a2
      const shot = makeTracerAnim('player', at(5, 8), at(5, 4), false, 's1');
      shot.start = 0;
      f.deps.anim.active = () => shot;
      f.deps.anim.queued = () => [shot];
      expect(cols(f)).toEqual([8]); // постріл рівно вгору
      f.deps.anim.active = () => null;
      f.deps.anim.queued = () => [];
      (f.deps.anim as { now: number }).now = 10_000;
      expect(cols(f)).toEqual([idle(4)]);
      const a1 = g.units.find((u) => u.id === 'a1')!;
      a1.pos = at(18, 18); // зник з очей — забуто: повернувся, а дивиться боєць на ближчого
      expect(cols(f)).toEqual([]);
      a1.pos = at(5, 4);
      expect(cols(f)).toEqual([]);
    });
    it('Т.709 (ADR-0349): ворог рівно над бійцем — боєць спиною, ворог обличчям; бік — той, яким стояли', () => {
      const poses = { toString: () => 'POSES' } as unknown as CanvasImageSource;
      initUnitAim((url, onLoad) => onLoad(url.includes('units-poses') ? poses : sheet));
      const { f, g } = field([soldier(5, 8), demon('a1', 5, 4)]);
      const drawn = (): string[] =>
        withRecCtx(() => f.battle.renderBattle())
          .filter((o) => /^(drawImage\((AIM|POSES),|scale\(-1,1\))/.test(o))
          .map((o) => o.split(',').slice(0, 3).join(','));
      const back = `drawImage(POSES,0,0`;
      const front = `drawImage(POSES,${2 * AIM_FRAME},${AIM_FRAME}`;
      expect(drawn().sort()).toEqual([back, front].sort());
      const a1 = g.units.find((u) => u.id === 'a1')!;
      a1.pos = at(2, 4); // ліворуч угорі: обидва повертаються — довернуті бічні кадри
      expect(drawn().filter((o) => o.startsWith('drawImage(POSES'))).toEqual([]);
      a1.pos = at(5, 4);
      expect(drawn().sort()).toEqual([back, front, 'scale(-1,1)', 'scale(-1,1)'].sort());
    });
    it('вибраний боєць цілить у клітинку прицілювання; у свою ж клітинку — далі стежить за ворогом', () => {
      const { f } = field([soldier(5, 8), demon('a1', 8, 5)]);
      f.ui.selectedId = 's1';
      f.ui.fireMode = 'snap';
      f.ui.aimCell = at(5, 12);
      expect(cols(f)).toEqual([idle(-4)]);
      f.ui.aimCell = at(5, 8);
      expect(cols(f)).toEqual([idle(2)]);
    });
    it('перший тап ходу зброї не піднімає — бічний кадр, лише поворот у той бік', () => {
      const { f } = field([soldier(5, 8), demon('a1', 8, 5)]);
      const mirrored = (): number => withRecCtx(() => f.battle.renderBattle()).filter((o) => o === 'scale(-1,1)').length;
      expect(mirrored()).toBe(0);
      f.ui.selectedId = 's1';
      f.ui.tapCell = at(2, 4);
      expect(cols(f)).toEqual([]);
      expect(mirrored()).toBe(1);
    });
    it('постріл не по ворогові (бочка) стирає пам’ять про попередню ціль', () => {
      const { f } = field([soldier(5, 8), demon('a1', 5, 4), demon('a2', 8, 8)]);
      const fire = (x: number, y: number, now: number): void => {
        const shot = makeTracerAnim('player', at(5, 8), at(x, y), false, 's1');
        shot.start = now;
        (f.deps.anim as { now: number }).now = now;
        f.deps.anim.active = () => shot;
        cols(f);
        f.deps.anim.active = () => null;
        (f.deps.anim as { now: number }).now = now + 10_000;
      };
      fire(5, 4, 0);
      expect(cols(f)).toEqual([idle(4)]);
      fire(3, 6, 20_000);
      expect(cols(f)).toEqual([]);
    });
    it('найближчого не запам’ятовує: ближчий ворог перебирає погляд', () => {
      const { f, g } = field([soldier(5, 8), demon('a1', 5, 4), demon('a2', 14, 8)]);
      expect(cols(f)).toEqual([idle(4)]);
      g.units.find((u) => u.id === 'a2')!.pos = at(7, 6);
      expect(cols(f)).toEqual([idle(2)]);
    });
    it('сам ходив — забуває, у кого стріляв; у ході — кадр ходи, без пози', () => {
      const { f, g } = field([soldier(5, 8), demon('a1', 5, 4), demon('a2', 7, 6)]);
      const shot = makeTracerAnim('player', at(5, 8), at(5, 4), false, 's1');
      shot.start = 0;
      f.deps.anim.active = () => shot;
      expect(cols(f)).toEqual([8]);
      const move = makeMoveAnim(g.units[0]!, [at(4, 8), at(5, 8)], false);
      move.start = 10_000;
      (f.deps.anim as { now: number }).now = 10_000;
      f.deps.anim.active = () => move;
      f.deps.anim.queued = () => [move];
      expect(cols(f)).toEqual([]);
      f.deps.anim.active = () => null;
      f.deps.anim.queued = () => [];
      expect(cols(f)).toEqual([idle(2)]);
    });
    it('тримання пострілу (Т.432) — кут пострілу, хоч ціль уже загинула', () => {
      let now = 0;
      const f = makeFixture({ hasRaf: () => true, clock: () => now });
      vi.useFakeTimers();
      try {
        f.battle.launch(firstTarget(f));
        const g = createGame({
          map: { width: 20, height: 20, blocked: new Set<string>() },
          units: [soldier(5, 8), demon('a1', 5, 4), demon('a2', 2, 8)],
        });
        f.ui.mission!.state = g;
        f.ui.selectedId = null;
        const shot = makeTracerAnim('player', at(5, 8), at(5, 4), true, 's1');
        shot.start = 0;
        f.deps.anim.active = () => shot;
        f.deps.anim.queued = () => [shot];
        expect(cols(f)).toEqual([8]);
        f.deps.anim.active = () => null;
        f.deps.anim.queued = () => [];
        g.units.find((u) => u.id === 'a1')!.alive = false;
        // дзеркало: демон ліворуч дивиться праворуч; боєць повертається до нього лише після тримання
        const mirrored = (): number => withRecCtx(() => f.battle.renderBattle()).filter((o) => o === 'scale(-1,1)').length;
        now = shot.dur + 1;
        expect(cols(f)).toEqual([8]);
        expect(mirrored()).toBe(1);
        now = shot.dur + FIRE_HOLD_MS + 1;
        expect(cols(f)).toEqual([]);
        expect(mirrored()).toBe(2);
      } finally {
        f.battle.close();
        vi.useRealTimers();
      }
    });
    // Т.749 (ADR-0361): у кого стріляють, той повертається до стрільця й далі стежить за ним
    describe('Т.749: поворот на постріл', () => {
      type Shot = { from: Vec2; to: Vec2; by: string; at: string; fog?: true };
      const play = (f: Fixture, s: Shot): void => {
        const a = makeTracerAnim(s.by.startsWith('s') ? 'player' : 'alien', s.from, s.to, false, s.by);
        a.targetId = s.at;
        if (s.fog) a.fog = true;
        a.start = 0;
        (f.deps.anim as { now: number }).now = 0;
        f.deps.anim.active = () => a;
        f.deps.anim.queued = () => [a];
      };
      const rest = (f: Fixture): void => {
        f.deps.anim.active = () => null;
        f.deps.anim.queued = () => [];
        (f.deps.anim as { now: number }).now = 10_000;
      };
      const flips = (f: Fixture): number => withRecCtx(() => f.battle.renderBattle()).filter((o) => o === 'scale(-1,1)').length;

      it('боєць: стріляє дальший — дивиться на нього в пострілі й потім; той загинув — на найближчого', () => {
        const { f, g } = field([soldier(5, 8), demon('a1', 7, 8), demon('a2', 2, 5)]);
        expect(cols(f)).toEqual([]);
        expect(flips(f)).toBe(1); // лише a2 дивиться праворуч
        play(f, { from: at(2, 5), to: at(5, 8), by: 'a2', at: 's1' });
        expect(cols(f)).toEqual([idle(2)]);
        expect(flips(f)).toBe(2);
        rest(f);
        expect(cols(f)).toEqual([idle(2)]);
        expect(flips(f)).toBe(2);
        g.units.find((u) => u.id === 'a2')!.alive = false;
        expect(cols(f)).toEqual([]);
        expect(flips(f)).toBe(0);
      });
      it('демон — так само; постріл в іншого його не повертає', () => {
        const { f } = field([soldier(5, 8), makeUnit({ ...soldier(11, 5), id: 's2' }), demon('a1', 8, 8)]);
        expect(cols(f, 1)).toEqual([]);
        play(f, { from: at(11, 5), to: at(8, 8), by: 's2', at: 'a2' });
        expect(cols(f, 1)).toEqual([]);
        play(f, { from: at(11, 5), to: at(8, 8), by: 's2', at: 'a1' });
        expect(cols(f, 1)).toEqual([idle(2)]);
        rest(f);
        expect(cols(f, 1)).toEqual([idle(2)]);
      });
      it('стрілець у тумані — дивиться на край туману, звідки видно промінь, до кінця ходу загону', () => {
        const { f, g } = field([soldier(5, 15), demon('a1', 7, 15), demon('a9', 5, 0)]);
        expect(f.battle.visibleCells().has('5,0')).toBe(false);
        play(f, { from: at(5, 3), to: at(5, 15), by: 'a9', at: 's1', fog: true });
        expect(cols(f)).toEqual([idle(4)]);
        rest(f);
        expect(cols(f)).toEqual([idle(4)]);
        g.turn += 1;
        expect(cols(f)).toEqual([]);
      });
      it('«Авто»: туман у ході ворогів пам’ятається й у наступному ході загону', () => {
        const { f, g } = field([soldier(5, 15), demon('a1', 7, 15)]);
        g.activeSide = 'alien';
        play(f, { from: at(5, 3), to: at(5, 15), by: 'a9', at: 's1', fog: true });
        cols(f);
        rest(f);
        expect(cols(f)).toEqual([idle(4)]); // той самий хід ворогів
        g.activeSide = 'player';
        g.turn += 1;
        expect(cols(f)).toEqual([idle(4)]);
        g.activeSide = 'alien'; // хід загону скінчився — номер ходу ще той самий
        expect(cols(f)).toEqual([]);
        g.activeSide = 'player';
        g.turn += 1;
        expect(cols(f)).toEqual([]);
      });
      it('після пострілу з туману — постріл видимого ворога: лишається останній стрілець', () => {
        const { f } = field([soldier(5, 15), demon('a1', 7, 15), demon('a2', 8, 12)]);
        play(f, { from: at(5, 3), to: at(5, 15), by: 'a9', at: 's1', fog: true });
        expect(cols(f)).toEqual([idle(4)]);
        play(f, { from: at(8, 12), to: at(5, 15), by: 'a2', at: 's1' });
        expect(cols(f)).toEqual([idle(2)]);
        rest(f);
        expect(cols(f)).toEqual([idle(2)]);
      });
      it('після видимого ворога — постріл з туману: видимого забуто, далі — найближчий', () => {
        const { f, g } = field([soldier(5, 15), demon('a1', 7, 15), demon('a2', 8, 12)]);
        play(f, { from: at(8, 12), to: at(5, 15), by: 'a2', at: 's1' });
        expect(cols(f)).toEqual([idle(2)]);
        play(f, { from: at(5, 3), to: at(5, 15), by: 'a9', at: 's1', fog: true });
        expect(cols(f)).toEqual([idle(4)]);
        rest(f);
        g.activeSide = 'alien'; // хід загону скінчився
        expect(cols(f)).toEqual([]);
      });
      it('смертельний постріл не повертає: до падіння стоїть, як стояв (події ядра)', () => {
        const { f, g } = field([soldier(5, 8), demon('a1', 7, 8), demon('a2', 5, 4)]);
        g.units.push(makeUnit({ ...soldier(5, 10), id: 's2' })); // бачить поле після смерті s1
        const s2 = cols(f);
        const s1 = g.units[0]!;
        s1.alive = false;
        s1.hp = 0;
        const evs: GameEvent[] = [
          { type: 'death', unitId: 's1', killerId: 'a2' },
          { type: 'shot', shooterId: 'a2', targetId: 's1', hit: true, damage: 10, mode: 'snap' },
        ];
        const anims = animsFromEvents(evs, g.units);
        anims[0]!.start = 0;
        expect(anims[0]).toMatchObject({ kind: 'tracer', shooterId: 'a2' });
        f.deps.anim.active = () => anims[0]!;
        f.deps.anim.queued = () => anims;
        expect(cols(f)).toEqual(s2);
      });
      it('новий бій — без пам’яті про туман попереднього', () => {
        const { f, g } = field([soldier(5, 15), demon('a1', 7, 15)]);
        play(f, { from: at(5, 3), to: at(5, 15), by: 'a9', at: 's1', fog: true });
        expect(cols(f)).toEqual([idle(4)]);
        rest(f);
        f.battle.close();
        f.battle.launch(firstTarget(f));
        f.ui.mission!.state = g;
        f.ui.selectedId = null;
        expect(cols(f)).toEqual([]);
      });
      it('туман упритул (видно лише клітинку цілі) — погляд не міняється', () => {
        const { f } = field([soldier(5, 15), demon('a1', 5, 10)]);
        play(f, { from: at(5, 15), to: at(5, 15), by: 'a9', at: 's1', fog: true });
        expect(cols(f)).toEqual([idle(4)]);
      });
      it('стрілець, що пішов чи загинув у тій самій пачці: у пострілі — туди, звідки промінь, далі — на найближчого', () => {
        const { f, g } = field([soldier(5, 8), demon('a1', 7, 8), demon('a2', 5, 4)]);
        g.units.find((u) => u.id === 'a2')!.alive = false;
        play(f, { from: at(5, 4), to: at(5, 8), by: 'a2', at: 's1' });
        expect(cols(f)).toEqual([idle(4)]);
        rest(f);
        expect(cols(f)).toEqual([]);
      });
      it('сам вистрілив в іншого чи пішов — стежить уже не за стрільцем', () => {
        const { f, g } = field([soldier(5, 15), demon('a1', 7, 15)]);
        const fog: Shot = { from: at(5, 3), to: at(5, 15), by: 'a9', at: 's1', fog: true };
        play(f, fog);
        cols(f);
        play(f, { from: at(5, 15), to: at(7, 15), by: 's1', at: 'a1' });
        cols(f);
        rest(f);
        expect(cols(f)).toEqual([]);
        play(f, fog);
        cols(f);
        const move = makeMoveAnim(g.units[0]!, [at(4, 15), at(5, 15)], false);
        move.start = 0;
        f.deps.anim.active = () => move;
        f.deps.anim.queued = () => [move];
        f.deps.anim.now = 0;
        cols(f);
        rest(f);
        expect(cols(f)).toEqual([]);
      });
      it('вибраний боєць зі зведеним пострілом цілить, куди цілив; потім дивиться на стрільця', () => {
        const { f } = field([soldier(5, 8), demon('a1', 7, 8), demon('a2', 5, 4)]);
        f.ui.selectedId = 's1';
        f.ui.fireMode = 'snap';
        f.ui.aimCell = at(5, 12);
        play(f, { from: at(5, 4), to: at(5, 8), by: 'a2', at: 's1' });
        expect(cols(f)).toEqual([idle(-4)]);
        f.ui.aimCell = null;
        rest(f);
        expect(cols(f)).toEqual([idle(4)]);
      });
      it('загине пізніше в тій самій пачці — на пережитий постріл теж повертається', () => {
        const { f, g } = field([soldier(5, 8), demon('a1', 7, 8), demon('a2', 5, 4)]);
        cols(f);
        const s1 = g.units[0]!;
        play(f, { from: at(5, 4), to: at(5, 8), by: 'a2', at: 's1' });
        const tracer = f.deps.anim.active()!;
        const death = makeDeathAnim(s1);
        s1.alive = false;
        g.units.push(makeUnit({ ...soldier(5, 10), id: 's2' })); // хтось бачить поле
        f.deps.anim.queued = () => [tracer, death];
        // s2 дивиться на найближчого a1 (крок 2 вгору праворуч), загиблий — рівно вгору
        expect(cols(f).sort()).toEqual([idle(2), idle(4)].sort());
      });
      it('постріл у відповідь скидає тримання свого пострілу', () => {
        let now = 0;
        const f = makeFixture({ clock: () => now });
        f.battle.launch(firstTarget(f));
        f.ui.mission!.state = createGame({
          map: { width: 20, height: 20, blocked: new Set<string>() },
          units: [soldier(5, 8), demon('a1', 5, 12), demon('a2', 5, 4)],
        });
        f.ui.selectedId = null;
        play(f, { from: at(5, 8), to: at(5, 12), by: 's1', at: 'a1' });
        expect(cols(f)).toEqual([0]);
        now = 200; // ще тримає постріл униз
        play(f, { from: at(5, 4), to: at(5, 8), by: 'a2', at: 's1' });
        expect(cols(f)).toEqual([idle(4)]);
      });
      it('цивільний, доки не ходив, стоїть, як стояв', () => {
        const { f } = field([soldier(5, 8), makeUnit({ ...soldier(5, 12), id: 'c1', civilian: true }), demon('a1', 2, 8)]);
        expect(flips(f)).toBe(2); // боєць і демон — один до одного
        play(f, { from: at(2, 8), to: at(5, 12), by: 'a1', at: 'c1' });
        expect(flips(f)).toBe(2);
      });
    });
    // Т.716 (аудит PR #1221): ворог посеред ходу зник у тумані — боєць не відвертається до іншого й не повертається назад
    it('Т.716: гончак проходить туман посеред ходу — боєць дивиться туди ж увесь цей час', () => {
      const { f, g } = field([soldier(6, 9), makeEnemy('hound', 'a1', 0, at(12, 5)), demon('a2', 14, 9)]);
      g.map = { ...g.map, blocked: new Set(['5,7', '6,7', '7,7']) }; // стіна: середини шляху не видно
      const move = makeMoveAnim(
        g.units[1]!,
        Array.from({ length: 13 }, (_, x) => at(x, 5)),
        false
      );
      move.start = 0;
      f.deps.anim.active = () => move;
      f.deps.anim.queued = () => [move];
      const looks = [0, 0.25, 0.5, 0.75].map((t) => {
        f.deps.anim.now = t * move.dur;
        return cols(f);
      });
      expect(f.battle.visibleCells().has('6,5')).toBe(false);
      expect(looks[0]).toHaveLength(1);
      expect(looks).toEqual(looks.map(() => looks[0]));
    });
    // Т.714 (ADR-0350): навприсядки в укритті — аркуш LOW, стовпці: бік, спина, обличчя
    describe('Т.714: боєць в укритті', () => {
      const low = { toString: () => 'LOW' } as unknown as CanvasImageSource;
      beforeEach(() => initUnitAim((url, onLoad) => onLoad(url.includes('operative-poses') ? low : sheet)));
      // кадри бійця на полі: «LOW:стовпець», «AIM:стовпець» чи «ATLAS:стовпець» (ряд 0)
      const pose = (f: Fixture): string[] =>
        withRecCtx(() => f.battle.renderBattle())
          .map((o) => /^drawImage\((LOW|AIM|ATLAS),(\d+),(\d+),(\d+),/.exec(o))
          .filter((m) => m !== null && m[3] === '0')
          .map((m) => `${m![1]}:${Number(m![2]) / Number(m![4])}`);
      const crate = { width: 20, height: 20, blocked: new Set<string>(), low: new Set(['6,8']) };
      const scene = (...foes: Unit[]): { f: Fixture; g: GameState } => {
        const s = field([soldier(5, 8), ...foes]);
        s.g.map = crate;
        s.g.cover = true;
        return s;
      };

      it('прикритий від усіх видимих — навприсядки; обійшли збоку — встає', () => {
        const { f, g } = scene(demon('a1', 10, 8));
        expect(pose(f)).toEqual(['LOW:0']);
        g.units.push(demon('a2', 5, 13));
        expect(pose(f)).toEqual(['ATLAS:0']);
        g.units.pop();
        g.cover = false;
        expect(pose(f)).toEqual(['ATLAS:0']);
      });
      it('зі зведеним пострілом і в пострілі — стоїть; після тримання пострілу знову присідає', () => {
        const { f } = scene(demon('a1', 10, 8));
        f.ui.selectedId = 's1';
        expect(pose(f)).toEqual(['LOW:0']);
        f.ui.fireMode = 'snap';
        expect(pose(f)).toEqual(['ATLAS:0']);
        f.ui.fireMode = null;
        const shot = makeTracerAnim('player', at(5, 8), at(10, 8), false, 's1');
        shot.start = 0;
        f.deps.anim.active = () => shot;
        f.deps.anim.queued = () => [shot];
        expect(pose(f)).toEqual(['ATLAS:3']);
        f.deps.anim.active = () => null;
        f.deps.anim.queued = () => [];
        (f.deps.anim as { now: number }).now = 10_000;
        expect(pose(f)).toEqual(['LOW:0']);
      });
      it('хід ворога в черзі: доки той стоїть на старому місці, боєць сидить', () => {
        const { f, g } = scene(demon('a1', 5, 13));
        const move = makeMoveAnim(g.units[1]!, [at(10, 8), at(10, 13), at(5, 13)], false);
        f.deps.anim.queued = () => [move];
        expect(pose(f)).toEqual(['LOW:0']);
        f.deps.anim.queued = () => [];
        expect(pose(f)).toEqual(['AIM:2']); // ворог рівно внизу — стоїть обличчям (тут цей аркуш — той самий мок)
      });
      it('туман: нерозкритий привид збоку пози не міняє; розкрито — боєць встає', () => {
        const { f, g } = scene(demon('a1', 10, 8));
        const ghost = makeEnemy('shadow', 'a2', 0, at(5, 12));
        g.units.push(ghost);
        expect(pose(f)).toEqual(['LOW:0']);
        ghost.revealed = true;
        expect(pose(f)).not.toContain('LOW:0');
      });
      it('цілиться лише вибраний: товариш в укритті сидить далі', () => {
        const { f, g } = scene(demon('a1', 10, 8), { ...soldier(5, 10), id: 's2' });
        g.map = { ...crate, low: new Set(['6,8', '6,10', '6,9']) };
        expect(pose(f)).toEqual(['LOW:0', 'LOW:0']);
        f.ui.selectedId = 's1';
        f.ui.fireMode = 'snap';
        expect(pose(f)).toEqual(['ATLAS:0', 'LOW:0']);
      });
      it('«Грім» і «Гейзер»: зведено — стоїть, снаряд летить — поза «вогонь» (#1297); інший витратник позу не міняє', () => {
        const { f } = scene(demon('a1', 10, 8));
        f.ui.selectedId = 's1';
        for (const mode of ['shell', 'jet'] as const) {
          f.ui.itemMode = mode;
          expect(pose(f), mode).toEqual(['ATLAS:0']);
        }
        f.ui.itemMode = 'medkit';
        expect(pose(f)).toEqual(['LOW:0']);
        f.ui.itemMode = null;
        for (const [from, want] of [
          [at(5, 8), 'ATLAS:3'],
          [at(5, 3), 'LOW:0'],
        ] as const)
          for (const a of [makeShellAnim(from, at(10, 8)), makeJetAnim(from, [at(6, 8)])]) {
            f.deps.anim.active = () => a;
            f.deps.anim.queued = () => [a];
            expect(pose(f), a.kind).toEqual([want]);
          }
      });
      it('власний хід у черзі: сидить там, звідки ще не пішов', () => {
        const { f, g } = scene(demon('a1', 10, 8));
        const me = g.units[0]!;
        const move = makeMoveAnim(me, [at(5, 8), at(5, 3)], false);
        me.pos = at(5, 3);
        f.deps.anim.queued = () => [makeTracerAnim('alien', at(10, 8), at(19, 19), false, 'a1'), move];
        expect(pose(f)).toEqual(['LOW:0']);
      });
      it('вибіг з укриття й загинув посеред ходу — у клітинці смерті стоїть', () => {
        const { f, g } = scene(demon('a1', 10, 8), { ...soldier(19, 8), id: 's2' });
        expect(pose(f)).toEqual(['LOW:0', 'ATLAS:0']);
        const me = g.units[0]!;
        Object.assign(me, { alive: false, hp: 0, pos: at(5, 3) });
        f.deps.anim.queued = () => [makeTracerAnim('alien', at(10, 8), at(5, 3), true, 'a1'), makeDeathAnim(me)];
        expect(pose(f)).toEqual(['ATLAS:0', 'ATLAS:0']);
      });
      it('загиблий, чия смерть ще в черзі, сидить, як сидів', () => {
        const { f, g } = scene(demon('a1', 10, 8), { ...soldier(19, 8), id: 's2' }); // другий — на відкритому, бій триває
        expect(pose(f)).toEqual(['LOW:0', 'ATLAS:0']);
        const me = g.units[0]!;
        me.alive = false;
        me.hp = 0;
        f.deps.anim.queued = () => [makeTracerAnim('alien', at(10, 8), at(5, 8), true, 'a1'), makeDeathAnim(me)];
        expect(pose(f)).toEqual(['LOW:0', 'ATLAS:0']);
      });
    });
    // #1297: снаряд «Грому» й струмінь «Гейзера» — кадр «постріл», як у звичайного пострілу: довернуті пози — стовпці крок + 4
    describe('#1297: боєць стріляє з «Грому» й «Гейзера»', () => {
      const play = (f: Fixture, t: number, ...queue: [Anim, ...Anim[]]): void => {
        const a = queue[0];
        a.start = 0;
        (f.deps.anim as { now: number }).now = t * a.dur;
        f.deps.anim.active = () => a;
        f.deps.anim.queued = () => queue;
      };
      const quiet = (f: Fixture, now: number): void => {
        (f.deps.anim as { now: number }).now = now;
        f.deps.anim.active = () => null;
        f.deps.anim.queued = () => [];
      };
      const fire = (step: number): number => step + 4;
      // промінь — на `n` клітинок у напрямку d
      const beam = (d: { x: number; y: number }, n = 3): Anim =>
        makeJetAnim(
          at(5, 8),
          Array.from({ length: n }, (_, i) => at(5 + d.x * (i + 1), 8 + d.y * (i + 1)))
        );
      // зсув кадру бійця, px: перше drawImage його аркуша
      const shiftOf = (f: Fixture): number[] =>
        /^drawImage\((?:ATLAS|AIM),(.*)\)$/
          .exec(withRecCtx(() => f.battle.renderBattle()).find((o) => /^drawImage\((ATLAS|AIM),\d+,0,/.test(o))!)![1]!
          .split(',')
          .map(Number)
          .slice(4, 6);

      it('кут — до цілі, а не до ворога, за яким стежить; далі знову стежить', () => {
        const { f } = field([soldier(5, 8), demon('a1', 8, 11)]);
        expect(cols(f)).toEqual([idle(-2)]);
        for (const [a, step] of [
          [makeShellAnim(at(5, 8), at(9, 4)), 2],
          [makeShellAnim(at(5, 8), at(6, 2)), 4],
          [makeShellAnim(at(5, 8), at(9, 10)), -1],
          [beam(at(1, -1)), 2],
          [beam(at(0, 1), 1), -4],
        ] as const) {
          for (const t of [0, 0.5, 0.99]) {
            play(f, t, a);
            expect(cols(f), `${a.kind} ${step}, ${t}`).toEqual([fire(step)]);
          }
          quiet(f, a.dur);
          expect(cols(f), `${a.kind} ${step}: після`).toEqual([idle(-2)]);
        }
      });
      it('ліворуч — дзеркально; товариш поруч стоїть, як стояв', () => {
        const { f } = field([soldier(5, 8), demon('a1', 10, 8), { ...soldier(5, 12), id: 's2' }]);
        const mirrored = (): number => withRecCtx(() => f.battle.renderBattle()).filter((o) => o === 'scale(-1,1)').length;
        const before = mirrored();
        play(f, 0.5, beam(at(-1, 0)));
        expect(mirrored()).toBe(before + 1);
        play(f, 0.5, makeShellAnim(at(5, 8), at(1, 4)));
        expect(cols(f).filter((c) => c < 9)).toEqual([fire(2)]); // постріл — один
      });
      it('віддача — перша половина польоту: 3 px, далі 1; «менше руху» — без неї', () => {
        const { f } = field([soldier(5, 8), demon('a1', 10, 8)]);
        for (const make of [() => makeShellAnim(at(5, 8), at(10, 8)), () => beam(at(1, 0))]) {
          const x = (t: number, a = make()): number => {
            play(f, t, a);
            return shiftOf(f)[0]!;
          };
          const rest = x(0.9);
          expect([0.1, 0.4, 0.6].map((t) => x(t) - rest)).toEqual([-3, -1, 0]);
          expect(x(0.1, calmAnim(make()))).toBe(rest);
        }
      });
      it('щойно стріляв — снаряд не дає досидіти той постріл; зведене й тап кадру не міняють', () => {
        const { f } = field([soldier(5, 8), demon('a1', 5, 3), demon('a2', 8, 5)]);
        play(f, 0.9, makeTracerAnim('player', at(5, 8), at(5, 3), false, 's1'));
        expect(cols(f)).toEqual([fire(4)]);
        const shell = makeShellAnim(at(5, 8), at(8, 5));
        f.ui.selectedId = 's1';
        f.ui.tapCell = at(5, 9);
        play(f, 0.5, shell);
        expect(cols(f)).toEqual([fire(2)]);
        f.ui.tapCell = f.ui.selectedId = null;
        quiet(f, shell.dur);
        expect(cols(f)).toEqual([idle(4)]); // не «постріл»: стоїть і стежить за тим, у кого стріляв
      });
      it('стрілець далі в пачці пішов чи загинув — поза «вогонь» на клітинці пострілу; чужий на ній не стріляє', () => {
        const { f, g } = field([soldier(5, 8), demon('a1', 10, 8), { ...soldier(19, 12), id: 's2' }]);
        const fired = (row = 0): number[] => cols(f, row).filter((c) => c < 9); // без товариша, що стоїть збоку
        const me = g.units[0]!;
        const shell = makeShellAnim(at(5, 8), at(9, 4));
        me.pos = at(5, 9);
        play(f, 0.5, shell, makeMoveAnim(me, [at(5, 8), at(5, 9)], false));
        expect(fired()).toEqual([fire(2)]);
        Object.assign(me, { alive: false, hp: 0, pos: at(5, 8) });
        play(f, 0.5, shell, makeDeathAnim(me));
        expect(fired()).toEqual([fire(2)]);
        play(f, 0.5, shell); // загинув давно — на полі його немає
        expect(fired()).toEqual([]);
        g.units[1]!.pos = at(5, 8);
        g.units[2]!.pos = at(9, 12); // тепер демона видно
        expect(cols(f, 1)).toHaveLength(1);
        expect(fired(1)).toEqual([]);
      });
      it('стоїть там, де давно загинув товариш, — стріляє живий; без ворогів лишається повернутим у бік пострілу', () => {
        const { f } = field([{ ...soldier(5, 8), id: 's0', alive: false, hp: 0 }, soldier(5, 8), demon('a1', 10, 8)]);
        play(f, 0.5, makeShellAnim(at(5, 8), at(9, 4)));
        expect(cols(f)).toEqual([fire(2)]);
        const alone = field([soldier(5, 8), demon('a1', 19, 19)]).f; // ворог у тумані
        const jet = beam(at(-1, 0));
        const mirrored = (): boolean => withRecCtx(() => alone.battle.renderBattle()).includes('scale(-1,1)');
        expect(mirrored()).toBe(false);
        play(alone, 0.5, jet);
        expect(mirrored()).toBe(true);
        quiet(alone, jet.dur);
        expect(mirrored()).toBe(true);
      });
      it('снаряд і струмінь на полі починаються з дула бійця, а не з центру клітинки', () => {
        const { f } = field([soldier(5, 8), demon('a1', 10, 8)]);
        const mid = at(5 * 48 + 24, 8 * 48 + 24);
        for (const [a, flip, step] of [
          [makeShellAnim(at(5, 8), at(9, 4)), false, 2],
          [beam(at(-1, 0)), true, 0],
        ] as const) {
          play(f, 0.1, a);
          const m = muzzlePoint('player', flip, mid.x, mid.y, 3, undefined, step);
          const ops = withRecCtx(() => f.battle.renderBattle());
          expect(ops, a.kind).toContain(`moveTo(${m.x},${m.y})`);
          expect(ops, a.kind).not.toContain(`moveTo(${mid.x},${mid.y})`);
        }
      });
      it('струмінь без клітинок — напрямку немає: стоїть, як стояв', () => {
        const { f } = field([soldier(5, 8), demon('a1', 8, 5)]);
        play(f, 0.5, makeJetAnim(at(5, 8), []));
        expect(cols(f)).toEqual([idle(2)]);
      });
    });
    // Т.715 (ADR-0351): кидок гранати чи шашки — той самий аркуш, ряди 1 («замах») і 2 («кинув»)
    describe('Т.715: боєць кидає гранату', () => {
      const own = { toString: () => 'OWN' } as unknown as CanvasImageSource;
      beforeEach(() => initUnitAim((url, onLoad) => onLoad(url.includes('operative-poses') ? own : sheet)));
      const draw = (f: Fixture): string[] => withRecCtx(() => f.battle.renderBattle());
      // кадри аркуша оперативника на полі: «ряд:стовпець»
      const kadr = (f: Fixture): string[] =>
        draw(f)
          .map((o) => /^drawImage\(OWN,(\d+),(\d+),/.exec(o))
          .filter((m) => m !== null)
          .map((m) => `${Number(m![2]) / AIM_FRAME}:${Number(m![1]) / AIM_FRAME}`);
      const toss = (f: Fixture, to: { x: number; y: number }, now: number, ...rest: Anim[]): void => {
        const a = makeThrowAnim('s1', at(5, 8), to);
        a.start = 0;
        (f.deps.anim as { now: number }).now = now;
        f.deps.anim.active = () => a;
        f.deps.anim.queued = () => [a, ...rest];
      };
      const quiet = (f: Fixture, now: number): void => {
        (f.deps.anim as { now: number }).now = now;
        f.deps.anim.active = () => null;
        f.deps.anim.queued = () => [];
      };

      it('замах, далі «кинув» — і ще мить після політу; кут — за клітинкою кидка, а не за ворогом', () => {
        const { f } = field([soldier(5, 8), demon('a1', 10, 8)]);
        for (const [to, col] of [
          [at(9, 8), 0],
          [at(8, 5), 0], // діагональ — боком
          [at(6, 5), 1],
          [at(5, 3), 1],
          [at(7, 12), 2],
        ] as const) {
          toss(f, to, 340);
          expect(kadr(f), `замах у ${to.x},${to.y}`).toEqual([`1:${col}`]);
          toss(f, to, 360);
          expect(kadr(f), `політ у ${to.x},${to.y}`).toEqual([`2:${col}`]);
          quiet(f, THROW_MS + 390);
          expect(kadr(f), `тримає ${to.x},${to.y}`).toEqual([`2:${col}`]);
          quiet(f, THROW_MS + 410);
          expect(kadr(f), `після ${to.x},${to.y}`).toEqual([]);
        }
      });
      it('кидає ліворуч — дзеркально, хоч ворог праворуч; товариш поруч стоїть, як стояв', () => {
        const { f } = field([soldier(5, 8), demon('a1', 10, 8), { ...soldier(5, 12), id: 's2' }]);
        const mirrored = (): number => draw(f).filter((o) => o === 'scale(-1,1)').length;
        const before = mirrored();
        toss(f, at(2, 8), 100);
        expect(mirrored()).toBe(before + 1);
        expect(kadr(f)).toEqual(['1:0']);
      });
      it('вибраний і зведений знову, доки граната летить, — кадр кидка не губиться', () => {
        const { f } = field([soldier(5, 8), demon('a1', 10, 8)]);
        f.ui.selectedId = 's1';
        f.ui.tapCell = at(5, 9);
        toss(f, at(6, 5), 400);
        expect(kadr(f)).toEqual(['2:1']); // кут — кидка, а не клітинки тапу
      });
      it('бочка, яку вже підірвано в стані, стоїть на полі, доки її вибух чекає в черзі', () => {
        const { f, g } = field([soldier(5, 8), demon('a1', 10, 8)]);
        const shot = (barrels: string[], ...rest: Anim[]): string[] => {
          g.map = { width: 20, height: 20, blocked: new Set<string>(), low: new Set(barrels), barrels: new Set(barrels) };
          toss(f, at(8, 8), 100, ...rest);
          return draw(f);
        };
        const before = shot(['9,8']);
        expect(shot([], makeBoomAnim(at(8, 8)), makeBoomAnim(at(9, 8), true))).toEqual(before);
        expect(shot([], makeBoomAnim(at(8, 8)))).not.toEqual(before);
      });
      it('товариш за бочкою сидить, доки вона стоїть, і встає з її вибухом', () => {
        const { f, g } = field([soldier(5, 8), { ...soldier(12, 8), id: 's2' }, demon('a1', 17, 8)]);
        g.cover = true; // бочку 13,8 у стані вже підірвано
        const boom = makeBoomAnim(at(13, 8), true);
        toss(f, at(9, 8), 100, makeBoomAnim(at(9, 8)), boom);
        expect(kadr(f)).toEqual(['1:0', '0:0']);
        boom.start = THROW_MS + 430;
        quiet(f, THROW_MS + 440);
        f.deps.anim.active = () => boom;
        f.deps.anim.queued = () => [boom];
        expect(kadr(f)).toEqual([]);
      });
      it('кинув собі під ноги й загинув — кидок видно; далі чекає смерті, як стояв', () => {
        const { f, g } = field([soldier(5, 8), demon('a1', 10, 8), { ...soldier(19, 8), id: 's2' }]);
        const me = g.units[0]!;
        Object.assign(me, { alive: false, hp: 0 });
        toss(f, at(5, 7), 100, makeDeathAnim(me));
        expect(kadr(f)).toEqual(['1:1']);
        toss(f, at(5, 7), 400, makeDeathAnim(me));
        expect(kadr(f)).toEqual(['2:1']);
      });
      it('в укритті сидить; щоб прицілитись гранатою чи шашкою, встає', () => {
        const { f, g } = field([soldier(5, 8), demon('a1', 10, 8)]);
        g.map = { width: 20, height: 20, blocked: new Set<string>(), low: new Set(['6,8']) };
        g.cover = true;
        f.ui.selectedId = 's1';
        expect(kadr(f)).toEqual(['0:0']);
        for (const mode of ['grenade', 'smoke', 'web'] as const) {
          f.ui.itemMode = mode;
          expect(kadr(f), mode).toEqual(['1:0']); // ADR-0363: граната вже в піднятій руці
        }
        f.ui.itemMode = 'medkit';
        expect(kadr(f)).toEqual(['0:0']);
        f.ui.itemMode = null;
        toss(f, at(9, 8), 100);
        expect(kadr(f)).toEqual(['1:0']); // кидає — теж не сидить
      });
      it('ADR-0363: зведено гранату — вибраний тримає її в руці й дивиться на клітинку; знято — стоїть, як стояв', () => {
        const { f } = field([soldier(5, 8), demon('a1', 10, 8), { ...soldier(5, 12), id: 's2' }]);
        f.ui.selectedId = 's1';
        const before = draw(f);
        f.ui.itemMode = 'grenade';
        expect(kadr(f)).toEqual(['1:0']); // лише вибраний
        for (const [cell, col] of [
          [at(9, 8), 0],
          [at(8, 5), 0],
          [at(6, 4), 1],
          [at(5, 12), 2],
        ] as const) {
          f.ui.tapCell = cell;
          expect(kadr(f), `клітинка ${cell.x},${cell.y}`).toEqual([`1:${col}`]);
        }
        for (const mode of ['medkit', 'shell', 'jet', 'blink'] as const) {
          f.ui.itemMode = mode;
          expect(kadr(f), mode).toEqual([]);
        }
        f.ui.itemMode = f.ui.tapCell = null;
        expect(draw(f)).toEqual(before);
      });
      it('ADR-0363: щойно вистрілив і звів гранату — спершу догоряє постріл, далі граната в руці', () => {
        const { f } = field([soldier(5, 8), demon('a1', 10, 8)]);
        const shot = makeTracerAnim('player', at(5, 8), at(10, 8), true, 's1');
        shot.start = 0;
        (f.deps.anim as { now: number }).now = 10;
        f.deps.anim.active = () => shot;
        f.deps.anim.queued = () => [shot];
        f.ui.selectedId = 's1';
        draw(f);
        f.ui.itemMode = 'grenade';
        quiet(f, shot.dur + FIRE_HOLD_MS - 1);
        expect(kadr(f)).toEqual([]);
        quiet(f, shot.dur + FIRE_HOLD_MS + 1);
        expect(kadr(f)).toEqual(['1:0']);
      });
      it('ADR-0363: фігура в кидку відхиляється від цілі, далі подається за гранатою; нахил — лише боком', () => {
        const { f, g } = field([soldier(5, 8), demon('a1', 10, 8)]);
        // рух у кадрі: зсув «translate» до 5 px і кути «rotate», яких немає на початку замаху
        const nums = (o: string): number[] => (o.match(/-?\d+(\.\d+)?(e-\d+)?/g) ?? []).map(Number);
        const sway = (
          to: { x: number; y: number },
          now: number,
          mark: { calm?: true; still?: true } = {}
        ): { shift: number[][]; turn: number[] } => {
          const ops = (ms: number): string[] => {
            toss(f, to, ms, makeDeathAnim(g.units[0]!));
            Object.assign(f.deps.anim.active()!, mark);
            return draw(f);
          };
          const rest = ops(0);
          const moved = ops(now).filter((o) => !rest.includes(o));
          return {
            shift: moved
              .filter((o) => o.startsWith('translate('))
              .map(nums)
              .filter(([x, y]) => Math.abs(x!) <= 5 && Math.abs(y!) <= 5),
            turn: moved.filter((o) => o.startsWith('rotate(')).flatMap(nums),
          };
        };
        const check = (to: { x: number; y: number }, now: number, [x, y]: readonly [number, number], turn: number | null): void => {
          const s = sway(to, now);
          const tag = `${to.x},${to.y} на ${now} мс`;
          expect(s.shift, tag).toHaveLength(1);
          expect(s.shift[0]![0], tag).toBeCloseTo(x, 1);
          expect(s.shift[0]![1], tag).toBeCloseTo(y, 1);
          expect(s.turn, tag).toHaveLength(turn === null ? 0 : 1);
          if (turn !== null) expect(s.turn[0], tag).toBeCloseTo(turn, 2);
        };
        const all = (): void => {
          check(at(9, 8), 349, [-5, 0], -0.2); // назад від погляду
          check(at(9, 8), 440, [5, 0], 0.2); // уперед
          check(at(2, 8), 349, [5, 0], -0.2); // ліворуч: кут той самий — перевертає дзеркало
          check(at(2, 8), 440, [-5, 0], 0.2);
          check(at(5, 3), 440, [0, -5], null); // угору — лише зсув
          for (const now of [349, 440]) {
            const none = { shift: [], turn: [] };
            expect(sway(at(5, 8), now), 'собі під ноги').toEqual(none);
            expect(sway(at(9, 8), now, { calm: true }), '«менше руху»').toEqual(none);
            expect(sway(at(9, 8), now, { still: true }), '«Анімація» вимкнена').toEqual(none);
          }
        };
        all();
        Object.assign(g.units[0]!, { alive: false, hp: 0 }); // загинув від своєї гранати — кидок той самий
        all();
      });
      it('хмари шашки немає, доки граната летить', () => {
        const { f, g } = field([soldier(5, 8), demon('a1', 10, 8)]);
        const cells = [at(9, 8)];
        const puffs = (): number => draw(f).filter((o) => o.startsWith('arc(')).length;
        const clear = puffs();
        g.smoke = [{ cells, left: 3, side: 'player' }];
        const cloud = puffs();
        expect(cloud).toBeGreaterThan(clear);
        toss(f, at(9, 8), 100, makeSmokeAnim(cells));
        expect(puffs()).toBe(clear);
      });
    });
    it('цивільний, доки не ходив, до ворога не повертається', () => {
      const { f, g } = field([soldier(5, 8), demon('a1', 8, 5)]);
      const mirrored = (): number => withRecCtx(() => f.battle.renderBattle()).filter((o) => o === 'scale(-1,1)').length;
      const before = mirrored();
      g.units.push({ ...soldier(16, 5), id: 'c1', civilian: true });
      expect(mirrored()).toBe(before);
    });
    it('ворогів не видно — бічний кадр: невидимий демон кута не видає', () => {
      const { f } = field([soldier(2, 2), demon('a1', 18, 18)]);
      expect(cols(f, 1)).toEqual([]); // демона не намальовано
      expect(cols(f)).toEqual([]);
    });
  });

  // п17.3 (ADR-0150, аудит PR #508): трасер з туману (`fog`) починається в першій видимій клітинці —
  // демон, що там стоїть, не стрілець: без пози «вогонь» і дула, лінія — від центру клітинки
  // п17.5 (ADR-0152; аудит PR #510): тип ворога доходить до атласа зі сторінки бою — статичний
  // прохід і очікувана смерть (ряд), удар гончака без віддачі, підказка дула за типом стрільця.
  describe('п17.5: тип ворога на полі бою (атлас завантажено)', () => {
    const atlas = { width: 480, height: 480, toString: () => 'ATLAS' } as unknown as CanvasImageSource;
    beforeEach(() => initUnitAtlas((_u, onLoad) => onLoad(atlas)));
    const restore = (): void => initUnitAtlas(() => undefined); // далі — знову фолбек-матриці
    const atlasOps = (ops: string[]): string[] => ops.filter((o) => o.startsWith('drawImage(ATLAS,'));
    const sy = (o: string): number => Number(o.split(',')[2]);

    it('статичний голем — ряд 3; око з невідтвореною смертю — кадр смерті ряду 4', () => {
      const f = makeFixture();
      f.battle.launch(firstTarget(f));
      const golem = makeEnemy('golem', 'a1', 0, { x: 6, y: 2 });
      const eye = makeEnemy('eye', 'a2', 0, { x: 6, y: 4 });
      eye.alive = false;
      f.ui.mission!.state = createGame({
        map: { width: 20, height: 20, blocked: new Set<string>() },
        units: [makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 2, y: 2 }, hp: 10, maxHp: 10 }), golem, eye],
      });
      const tracer = makeTracerAnim('player', { x: 2, y: 2 }, { x: 6, y: 2 }, false, 's1');
      f.deps.anim.active = () => tracer;
      f.deps.anim.queued = () => [tracer, makeDeathAnim(eye)];
      const ops = atlasOps(withRecCtx(() => f.battle.renderBattle()));
      restore();
      expect(ops.map(sy).sort()).toEqual([0, 288, 384]); // боєць, голем, око
    });

    it('удар гончака — поза «вогонь» без віддачі; трасер голема — від якоря дула голема', () => {
      const f = makeFixture();
      f.battle.launch(firstTarget(f));
      const hound = makeEnemy('hound', 'a1', 0, { x: 3, y: 2 });
      const golem = makeEnemy('golem', 'a2', 0, { x: 5, y: 5 });
      f.ui.mission!.state = createGame({
        map: { width: 20, height: 20, blocked: new Set<string>() },
        units: [makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 2, y: 2 }, hp: 10, maxHp: 10 }), hound, golem],
      });
      const claw = makeTracerAnim('alien', { x: 3, y: 2 }, { x: 2, y: 2 }, true, 'a1');
      claw.enemyKind = 'hound';
      claw.melee = true;
      claw.start = 0;
      f.deps.anim.now = 10; // перша чверть польоту — у пострілу віддача 3 px
      f.deps.anim.active = () => claw;
      f.deps.anim.queued = () => [claw];
      const ops = atlasOps(withRecCtx(() => f.battle.renderBattle()));
      // гончак (3,2) у кадрі «вогонь» (колонка 3, ряд 2): x = 3·48 + 24 − 34 = 134, без зсуву віддачі
      expect(ops.find((o) => sy(o) === 192)).toMatch(/^drawImage\(ATLAS,288,192,96,96,134,/);
      const shot = makeTracerAnim('alien', { x: 5, y: 5 }, { x: 3, y: 5 }, false, 'a2');
      shot.enemyKind = 'golem';
      shot.start = 0;
      f.deps.anim.now = 0;
      f.deps.anim.active = () => shot;
      f.deps.anim.queued = () => [shot];
      const ops2 = withRecCtx(() => f.battle.renderBattle());
      restore();
      // якір голема (10, 52; п21.5 — латунний голем): (264 − 34) + round(10 · 68 / 96) = 237, (264 − 47) + round(52 · 68 / 96) = 254
      expect(ops2).toContain('moveTo(237,254)');
    });

    // п21.6 (ADR-0180; аудит PR #543: передачу aim зі сторінки бою ніщо не перевіряло) — стрілець на
    // крутому куті малюється кадром «угору» (стовпець 5); Т.226 (ADR-0184): голем — кадром «униз» (стовпець 6)
    it('п21.6: оперативник стріляє круто вгору — кадр стовпця 5; голем круто вниз — кадр стовпця 6 (Т.226)', () => {
      const f = makeFixture();
      f.battle.launch(firstTarget(f));
      const golem = makeEnemy('golem', 'a1', 0, { x: 2, y: 2 });
      f.ui.mission!.state = createGame({
        map: { width: 20, height: 20, blocked: new Set<string>() },
        units: [makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 2, y: 6 }, hp: 10, maxHp: 10 }), golem],
      });
      const sx = (o: string): number => Number(o.split(',')[1]);
      const up = makeTracerAnim('player', { x: 2, y: 6 }, { x: 2, y: 2 }, false, 's1');
      up.start = 0;
      f.deps.anim.active = () => up;
      f.deps.anim.queued = () => [up];
      const ops = atlasOps(withRecCtx(() => f.battle.renderBattle()));
      expect(sx(ops.find((o) => sy(o) === 0)!)).toBe(5 * 96);
      const down = makeTracerAnim('alien', { x: 2, y: 2 }, { x: 2, y: 6 }, false, 'a1');
      down.enemyKind = 'golem';
      (f.deps.anim as { now: number }).now = 10_000; // Т.432: постріл угору давно відіграв — тримання пози минуло
      down.start = 10_000;
      f.deps.anim.active = () => down;
      f.deps.anim.queued = () => [down];
      const ops2 = atlasOps(withRecCtx(() => f.battle.renderBattle()));
      restore();
      expect(sx(ops2.find((o) => sy(o) === 288)!)).toBe(6 * 96);
      expect(sx(ops2.find((o) => sy(o) === 0)!)).toBe(0); // оперативник — «стій»
    });
  });

  // #1220: стан — уже після ходу демонів: стрілець пішов, а на його клітинку став інший
  it('#1220: стріляв і пішов — поза «вогонь» і дуло в клітинці пострілу, а не в того, хто став там потім', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 3, y: 5 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 5, y: 5 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a2', side: 'alien', name: 'Тлін', pos: { x: 6, y: 4 }, hp: 10, maxHp: 10 }),
      ],
    });
    f.ui.mission!.state = g;
    const step = (unitId: string, from: Vec2, to: Vec2): GameEvent => ({ type: 'move', unitId, from, to });
    const queue = animsFromEvents(
      [
        { type: 'shot', shooterId: 'a2', targetId: 's1', mode: 'snap', hit: false, damage: 0 },
        step('a2', { x: 5, y: 5 }, { x: 6, y: 4 }),
        step('a1', { x: 5, y: 7 }, { x: 5, y: 6 }),
        step('a1', { x: 5, y: 6 }, { x: 5, y: 5 }),
      ],
      g.units
    );
    const shot = queue[0]!;
    expect(shot).toMatchObject({ kind: 'tracer', shooterId: 'a2' });
    shot.start = 0;
    f.deps.anim.active = () => shot;
    f.deps.anim.queued = () => queue;
    const breath = vi.fn(() => 0.5);
    f.deps.ambient.breath = breath;
    const ops = withRecCtx(() => f.battle.renderBattle());
    expect(ops).toContain('moveTo(233,252)'); // дуло демона в (5,5), натив ліворуч
    // дихають усі, крім стрільця: a1 ще чекає на своєму початку шляху
    const asked = breath.mock.calls.map((c) => (c as unknown as [Vec2])[0]);
    expect(asked).toContainEqual({ x: 5, y: 7 });
    expect(asked).not.toContainEqual({ x: 5, y: 5 });
  });

  // #1226: стан — уже після всієї пачки, де стрілець потім загинув; до свого кадру смерті він стріляє, як живий
  describe('#1226: стріляв і загинув у тій самій пачці', () => {
    const atlas = { width: 480, height: 480, toString: () => 'ATLAS' } as unknown as CanvasImageSource;
    beforeEach(() => initUnitAtlas((_u, onLoad) => onLoad(atlas)));
    afterEach(() => initUnitAtlas(() => undefined));
    // [колонка кадру, x, y] намальованих фігур ряду row
    const drawn = (ops: string[], row: number): number[][] =>
      ops
        .filter((o) => o.startsWith('drawImage(ATLAS,'))
        .map((o) =>
          o
            .slice(o.indexOf(',') + 1)
            .split(',')
            .map(Number)
        ) // prettier-ignore
        .filter((n) => n[1] === row * 96)
        .map((n) => [n[0]! / 96, n[4]!, n[5]!]);
    const field = (
      units: Unit[],
      events: GameEvent[],
      skip?: Anim['kind'],
      vis?: ReadonlySet<string>
    ): { f: Fixture; queue: Anim[]; at: (i: number, t?: number, start?: number) => string[] } => {
      const f = makeFixture();
      f.battle.launch(firstTarget(f));
      const g = createGame({ map: { width: 20, height: 20, blocked: new Set<string>() }, units });
      f.ui.mission!.state = g;
      f.ui.selectedId = null;
      const queue = animsFromEvents(events, g.units, vis).filter((a) => a.kind !== skip);
      const at = (i: number, t = 0, start = 0): string[] => {
        const a = queue[i]!;
        a.start = start;
        (f.deps.anim as { now: number }).now = start + t;
        f.deps.anim.active = () => a;
        f.deps.anim.queued = () => queue.slice(i);
        return withRecCtx(() => f.battle.renderBattle());
      };
      return { f, queue, at };
    };
    const hero = (over: Partial<Unit> = {}): Unit =>
      makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 3, y: 5 }, hp: 10, maxHp: 10, ...over });

    it('демон вистрілив, пішов і загинув від дозору: у кадрі пострілу — поза «вогонь» і дуло в клітинці пострілу, у ході — ні', () => {
      const golem = makeEnemy('golem', 'a1', 0, { x: 6, y: 4 });
      Object.assign(golem, { alive: false, hp: 0 });
      const { queue, at } = field(
        [hero(), golem],
        [
          { type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: false, damage: 0 },
          { type: 'move', unitId: 'a1', from: { x: 5, y: 5 }, to: { x: 6, y: 4 } },
          { type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 9 },
          { type: 'death', unitId: 'a1', killerId: 's1' },
        ]
      );
      expect(queue.map((a) => a.kind)).toEqual(['tracer', 'dnum', 'move', 'tracer', 'dnum', 'death']);
      const ops = at(0);
      expect(drawn(ops, 3), 'одна фігура, кадр «вогонь» (стовпець 3), у (5,5)').toEqual([[3, 5 * 48 + 24 - 34, expect.any(Number)]]);
      expect(ops, 'промінь — від дула голема').toContain('moveTo(237,254)');
      expect(ops, 'не з центру клітинки').not.toContain('moveTo(264,264)');
      expect(drawn(at(1), 3)[0]![0], '«промах» над ціллю — стрілець ще тримає постріл').toBe(3);
      at(2);
      expect(drawn(at(3), 3)[0]![0], 'після ходу постріл уже не тримає').not.toBe(3);
    });

    it('боєць відстрілявся й загинув від пострілу у відповідь — теж «вогонь», з віддачею', () => {
      const s1 = hero({ alive: false, hp: 0 });
      const { at } = field(
        [s1, makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 6, y: 5 }, hp: 10, maxHp: 10 })],
        [
          { type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: false, damage: 0 },
          { type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: true, damage: 10 },
          { type: 'death', unitId: 's1', killerId: 'a1' },
        ]
      );
      const still = drawn(at(0), 0)[0]!;
      expect(still[0]).toBe(3);
      expect(drawn(at(0, 30), 0)[0]![1], 'віддача зсуває фігуру назад').toBeLessThan(still[1]!);
      expect(drawn(at(2), 0)[0]![0], 'у нього влучають — свій постріл більше не тримає').not.toBe(3);
    });

    // #1227 (вибір власника 26.12.2026): ціль стрільця бачила, та після всього ходу його клітинка — у тумані
    describe('#1227: клітинка стрільця після ходу — в тумані', () => {
      const far = (): Unit => hero({ id: 's2', pos: { x: 19, y: 19 } });
      const golem = (over: Partial<Unit> = {}): Unit => Object.assign(makeEnemy('golem', 'a1', 0, { x: 5, y: 5 }), over);
      const inShot = [[3, 5 * 48 + 24 - 34, expect.any(Number)]];
      const shot: GameEvent = { type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: true, damage: 10 };
      const death: GameEvent = { type: 'death', unitId: 's1', killerId: 'a1' };

      it('видно на час пострілу й тримання (0,4 с), далі — ні; трасер з туману (`fog`) фігури не дає', () => {
        const { f, queue, at } = field([hero({ alive: false, hp: 0 }), far(), golem()], [shot, death]);
        const ops = at(0);
        expect(f.battle.visibleCells().has('5,5')).toBe(false);
        expect(drawn(ops, 3), 'фігура в клітинці пострілу').toEqual(inShot);
        const { dur } = queue[0]!;
        expect(drawn(at(1, 0, dur + FIRE_HOLD_MS - 1), 3), 'трасер відіграв — ще тримається').toEqual(inShot);
        expect(drawn(at(1, 0, dur + FIRE_HOLD_MS), 3), 'постріл відіграв — знову туман').toEqual([]);
        (queue[0] as TracerAnim).fog = true;
        expect(drawn(at(0, 0, 90_000), 3), 'трасер з туману стрільця не видає (ADR-0006)').toEqual([]);
      });

      it('пішов у туман — тримання скінчилось: на місці пострілу фігура не лишається й не вертається', () => {
        const { queue, at } = field(
          [hero({ alive: false, hp: 0 }), far(), golem({ pos: { x: 4, y: 4 } })],
          [shot, { type: 'move', unitId: 'a1', from: { x: 5, y: 5 }, to: { x: 4, y: 4 } }, death]
        );
        const move = queue.findIndex((a) => a.kind === 'move');
        expect(drawn(at(0), 3)).toEqual(inShot);
        expect(drawn(at(move, 0, 200), 3), 'хід у тумані').toEqual([]);
        expect(drawn(at(move + 1, 0, 260), 3), 'після ходу, 0,4 с ще не минуло').toEqual([]);
      });

      it('стрілець загинув у тумані: видно в кадрі свого пострілу, далі до смерті — ні', () => {
        const { queue, at } = field(
          [hero({ alive: false, hp: 0 }), far(), golem({ alive: false, hp: 0 })],
          [shot, death, { type: 'death', unitId: 'a1', killerId: 's2' }]
        );
        expect(drawn(at(0), 3)).toEqual(inShot);
        expect(queue.at(-1)!.kind).toBe('death');
        expect(drawn(at(queue.length - 2, 0, 60_000), 3), 'силует до кадру смерті тумана не розкриває').toEqual([]);
      });

      it('постріл по генератору, який нічого не бачить, стрільця з туману не показує', () => {
        const gen = hero({ id: 's1', objective: true });
        const { at } = field([gen, far(), golem()], [{ ...shot, damage: 1 } as GameEvent]);
        expect(drawn(at(0), 3)).toEqual([]);
      });

      it('стрибнув після пострілу: у кадрі пострілу дивиться на ціль; знаків наміру в тумані немає', () => {
        const run = (over: Partial<Unit> = {}, after: GameEvent[] = []): string[] =>
          field([hero({ alive: false, hp: 0 }), far(), golem(over)], [shot, ...after, death], 'appear').at(0); // стрибок у туман у грі кадру не має
        const stay = run();
        const to = { x: 1, y: 5 };
        const jumped = run({ pos: to }, [{ type: 'blink', unitId: 'a1', from: { x: 5, y: 5 }, to }]);
        const lines = (ops: string[]): string[] => ops.filter((o) => o.startsWith('moveTo'));
        expect(lines(jumped), 'промінь — від того самого дула').toEqual(lines(stay));
        expect(drawn(jumped, 3)).toEqual(inShot);
        expect(run({ overwatch: true }), 'дозор стрільця в тумані — не знак над ним').toEqual(stay);
      });

      it('#1287: вистрілив і стрибнув з туману у видиму клітинку — до появи стоїть там, звідки стріляв, і лише там', () => {
        const to = { x: 19, y: 15 };
        const { queue, at } = field(
          [hero({ alive: false, hp: 0 }), far(), golem({ pos: to, overwatch: true })],
          [shot, death, { type: 'blink', unitId: 'a1', from: { x: 5, y: 5 }, to }],
          undefined,
          new Set(['19,15', '3,5'])
        );
        expect(queue.map((a) => a.kind)).toEqual(['tracer', 'dnum', 'death', 'appear']);
        expect(drawn(at(0), 3)).toEqual(inShot);
        expect(drawn(at(3, 1, 200), 3), 'кадр появи — без сліду на старому місці').toEqual([]);
        const calm = field(
          [hero({ alive: false, hp: 0 }), far(), golem({ pos: to })],
          [shot, death, { type: 'blink', unitId: 'a1', from: { x: 5, y: 5 }, to }],
          undefined,
          new Set(['19,15', '3,5'])
        );
        expect(at(0), 'дозор стрільця в тумані — не знак над ним').toEqual(calm.at(0));
      });

      it('#1287: стрибнув із туману на міну й загинув — у кадрі свого пострілу все одно стоїть там, звідки стріляв', () => {
        const to = { x: 19, y: 15 };
        const { queue, at } = field(
          [hero({ alive: false, hp: 0 }), far(), golem({ pos: to, alive: false, hp: 0 })],
          [
            shot,
            death,
            { type: 'blink', unitId: 'a1', from: { x: 5, y: 5 }, to },
            { type: 'death', unitId: 'a1', killerId: 's2' },
            { type: 'grenade', unitId: 's2', center: to, hits: [{ unitId: 'a1', damage: 10 }], mine: true },
          ],
          undefined,
          new Set(['19,15', '3,5'])
        );
        const appear = queue.findIndex((a) => a.kind === 'appear');
        expect(appear).toBeGreaterThan(0);
        expect(drawn(at(0), 3)).toEqual(inShot);
        expect(drawn(at(appear, 1, 200), 3), 'кадр появи').toEqual([]);
        expect(drawn(at(appear - 1, 0, 60_000), 3), 'відстріляв, ще не з’явився').toEqual([]);
      });
    });
  });

  it('трасер з туману: юніт у клітинці from — не стрілець, старт від центру', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    f.ui.mission!.state = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 3, y: 5 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 5, y: 5 }, hp: 10, maxHp: 10 }),
      ],
    });
    const fog = makeTracerAnim('alien', { x: 5, y: 5 }, { x: 3, y: 5 }, false, 'a1');
    fog.fog = true;
    fog.start = 0;
    f.deps.anim.active = () => fog;
    f.deps.anim.queued = () => [fog];
    const ops = withRecCtx(() => f.battle.renderBattle());
    expect(ops).toContain('moveTo(264,264)');
    expect(ops).not.toContain('moveTo(233,252)');
  });

  // Т.132 (ADR-0121): дихання питає ambient-шар для кожного намальованого бійця, крім стрільця
  it('breath — для видимих живих юнітів за клітинкою; стрілець активного трасера — без дихання', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    f.ui.mission!.state = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 3, y: 5 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 's2', side: 'player', name: 'Ліра', pos: { x: 3, y: 7 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 5, y: 5 }, hp: 10, maxHp: 10 }),
      ],
    });
    const breath = vi.fn(() => 0.5);
    f.deps.ambient.breath = breath;
    withRecCtx(() => f.battle.renderBattle());
    const asked = breath.mock.calls.map((c) => (c as unknown as [{ x: number; y: number }])[0]);
    expect(asked).toContainEqual({ x: 3, y: 5 });
    expect(asked).toContainEqual({ x: 3, y: 7 });
    breath.mockClear();
    const shot = makeTracerAnim('player', { x: 3, y: 5 }, { x: 5, y: 5 }, true, 's1');
    shot.start = 0;
    f.deps.anim.active = () => shot;
    f.deps.anim.queued = () => [shot];
    withRecCtx(() => f.battle.renderBattle());
    const asked2 = breath.mock.calls.map((c) => (c as unknown as [{ x: number; y: number }])[0]);
    expect(asked2).not.toContainEqual({ x: 3, y: 5 }); // стрілець у позі «вогонь» не дихає
    expect(asked2).toContainEqual({ x: 3, y: 7 });
  });

  it('Т.432: кадр «вогонь» тримається FIRE_HOLD_MS після трасера; потім — стійка (таймером, коли черга порожня); хід знімає тримання', () => {
    vi.useFakeTimers();
    try {
      let now = 0;
      const f = makeFixture({ hasRaf: () => true, clock: () => now });
      f.battle.launch(firstTarget(f));
      const g = createGame({
        map: { width: 20, height: 20, blocked: new Set<string>() },
        units: [
          makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 2, y: 2 }, hp: 10, maxHp: 10 }),
          makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 6, y: 2 }, hp: 4, maxHp: 10 }),
        ],
      });
      f.ui.mission!.state = g;
      // у позі «вогонь» число HP стрільця не малюється (render.ts, аудит PR #445) — за ним і видно позу
      const firing = (): boolean => !withRecCtx(() => f.battle.renderBattle()).some((o) => o.startsWith('fillText(10,'));
      const tracer = makeTracerAnim('player', { x: 2, y: 2 }, { x: 6, y: 2 }, false, 's1');
      tracer.start = 0;
      f.deps.anim.active = () => tracer;
      f.deps.anim.queued = () => [tracer];
      expect(firing()).toBe(true);
      f.deps.anim.active = () => null;
      f.deps.anim.queued = () => [];
      now = tracer.dur + 1; // трасер відіграв — раніше тут уже була стійка
      expect(firing()).toBe(true);
      expect(vi.getTimerCount()).toBe(1); // черга порожня — кадр стійки таймером
      now = tracer.dur + FIRE_HOLD_MS + 1;
      vi.advanceTimersByTime(FIRE_HOLD_MS + 20);
      expect(firing()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
      // новий постріл і одразу хід того самого бійця — тримання знімається
      const again = makeTracerAnim('player', { x: 2, y: 2 }, { x: 6, y: 2 }, true, 's1');
      again.start = now;
      f.deps.anim.active = () => again;
      expect(firing()).toBe(true);
      const move = makeMoveAnim(
        g.units[0]!,
        [
          { x: 2, y: 2 },
          { x: 2, y: 3 },
        ],
        false
      );
      move.start = now + again.dur;
      f.deps.anim.active = () => move;
      now += again.dur + 10;
      f.battle.renderBattle();
      f.deps.anim.active = () => null;
      expect(firing()).toBe(false);
      f.battle.close();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Т.432: вікно результату — коли черга анімацій відіграла, і ще RESULT_HOLD_MS; хід демонів — під смугою з пропуском', () => {
    vi.useFakeTimers();
    try {
      let queue: unknown[] = [{}];
      const f = makeFixture({ hasRaf: () => true });
      f.deps.anim.queued = () => queue as never;
      f.battle.launch(firstTarget(f));
      const box = document.getElementById('bresult')!;
      for (const u of f.ui.mission!.state.units) if (u.side === 'alien') u.alive = false;
      expect(f.battle.checkOutcome()).toBe(true);
      expect(box.textContent).toMatch(/^ЗАЧИЩЕНО ✓/); // наслідки застосовано, вікно зібране
      expect(box.classList.contains('r-wait')).toBe(true); // але ще не показане
      expect(document.getElementById('bturn')!.classList.contains('hidden')).toBe(true); // дія гравця — без смуги
      expect(f.battle.skipAlienTurn()).toBe(false); // аудит PR #814: останню дію гравця випадковий клік не обриває
      expect(f.battle.resultPending()).toBe(true);
      expect(document.getElementById('binfo')!.textContent).not.toBe('Бій завершено.');
      vi.advanceTimersByTime(3000);
      expect(box.classList.contains('r-wait')).toBe(true);
      queue = [];
      vi.advanceTimersByTime(100 + RESULT_HOLD_MS - 50);
      expect(box.classList.contains('r-wait')).toBe(true);
      vi.advanceTimersByTime(60);
      expect(box.classList.contains('r-wait')).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
      expect(f.battle.resultPending()).toBe(false);
      expect(document.getElementById('binfo')!.textContent).toBe('Бій завершено.');

      // поразка ходом демонів: смуга «ХІД ДЕМОНІВ» з пропуском, пропуск — черга скидається, вікно одразу
      queue = [{}];
      const cancel = vi.fn();
      f.deps.anim.cancel = cancel;
      f.battle.close();
      f.battle.launch(firstTarget(f));
      cancel.mockClear();
      for (const u of f.ui.mission!.state.units) if (u.side === 'player') u.alive = false;
      expect(f.battle.checkOutcome(true)).toBe(true);
      f.battle.renderBattle();
      const strip = document.getElementById('bturn')!;
      expect(strip.classList.contains('hidden')).toBe(false);
      expect(strip.querySelector('.bturn-skip')!.textContent).toBe('Клік / пробіл / Esc — пропустити');
      expect(box.classList.contains('r-wait')).toBe(true);
      expect(f.battle.skipAlienTurn()).toBe(true);
      f.battle.renderBattle();
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(box.classList.contains('r-wait')).toBe(false);
      expect(strip.classList.contains('hidden')).toBe(true);
      expect(f.battle.skipAlienTurn()).toBe(false);
      // закриття посеред очікування — таймерів не лишається
      f.battle.close();
      f.battle.launch(firstTarget(f));
      for (const u of f.ui.mission!.state.units) if (u.side === 'alien') u.alive = false;
      f.battle.checkOutcome();
      f.battle.close();
      expect(vi.getTimerCount()).toBe(0);
      expect(box.classList.contains('r-wait')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Т.44: зона ходу вибраного оперативника на канві бою', () => {
  // журнал операцій з кольором заливки й обведення: клітинка зони — fillRect(x·48+1, y·48+1, 46, 46)
  const render = (f: Fixture): string[] => {
    const ops: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get:
          (_t, p) =>
          (...args: unknown[]) => {
            ops.push(String(p) + '(' + args.map(String).join(',') + ')');
            return undefined;
          },
        set: (_t, p, v) => {
          ops.push('set:' + String(p) + '=' + String(v));
          return true;
        },
      }
    ) as unknown as CanvasRenderingContext2D;
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
    const prev = proto.getContext;
    proto.getContext = () => ctx;
    try {
      f.battle.renderBattle();
    } finally {
      proto.getContext = prev;
    }
    return ops;
  };
  // клітинки зони в порядку малювання: заливки кольором зони
  const zone = (ops: string[]): string[] => {
    const out: string[] = [];
    let fill = '';
    for (const o of ops) {
      if (o.startsWith('set:fillStyle=')) fill = o.slice(14);
      const m = /^fillRect\((\d+),(\d+),46,46\)$/.exec(o);
      if (m && fill === 'rgba(127,226,160,0.09)') out.push((Number(m[1]) - 1) / 48 + ',' + (Number(m[2]) - 1) / 48);
    }
    return out;
  };
  const outlined = (ops: string[]): boolean => ops.includes('set:strokeStyle=rgba(127,226,160,0.75)');

  // керований бій: відкрита мапа зі стіною (6,5); оперативник (5,5) з 2 AP, демон далеко
  function setup(ap = 2, alien = { x: 15, y: 15 }, over: Partial<BattleDeps> = {}): { f: Fixture; g: GameState } {
    const f = makeFixture(over);
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set(['6,5']) },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 5, y: 5 }, ap, maxAp: ap }), // createGame видає стороні, що ходить, maxAp
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: alien }),
      ],
    });
    f.ui.mission!.state = g;
    f.ui.selectedId = 's1';
    return { f, g };
  }

  it('після вибору оперативника — зона за його AP і контур; стіна в зону не входить', () => {
    const { f } = setup();
    const ops = render(f);
    // ромб на 2 AP — 12 клітинок, мінус стіна (6,5) і клітинка (7,5) за нею
    expect(zone(ops).sort()).toEqual(['3,5', '4,4', '4,5', '4,6', '5,3', '5,4', '5,6', '5,7', '6,4', '6,6']);
    expect(outlined(ops)).toBe(true);
  });

  it('зони немає: без вибору, у зведеному режимі пострілу, у режимі витратника, під час ходу демонів, після бою, при 0 AP', () => {
    const none = (prep: (f: Fixture, g: GameState) => void, ap = 2): void => {
      const { f, g } = setup(ap);
      prep(f, g);
      const ops = render(f);
      expect(zone(ops)).toEqual([]);
      expect(outlined(ops)).toBe(false);
    };
    none((f) => (f.ui.selectedId = null));
    none((f) => (f.ui.fireMode = 'snap'));
    none((f) => (f.ui.itemMode = 'grenade'));
    none((f) => (f.ui.itemMode = 'medkit'));
    none((_f, g) => (g.activeSide = 'alien'));
    none((f) => (f.ui.battleResult = 'перемога'));
    none(() => {}, 0);
  });

  // п20.5 (ADR-0169; EARS 4, рішення власника «А. Найслабше»): щиток на клітинці цілі ходу — той самий previewCover
  it('п20.5: прев\u2019ю ходу на клітинку з укриттям від видимого демона — щиток замість кола; без cover, у фланг — коло', () => {
    const run = (cover: boolean, wall: string, goal = { x: 5, y: 4 }): string[] => {
      const f = makeFixture();
      f.battle.launch(firstTarget(f));
      f.ui.mission!.state = createGame({
        map: { width: 20, height: 20, blocked: new Set([wall]) },
        units: [
          makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 5, y: 5 }, ap: 2, maxAp: 2 }),
          makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 10, y: 4 } }),
        ],
        cover,
      });
      f.ui.selectedId = 's1';
      f.ui.hoverPath = [goal];
      f.ui.hoverAp = 1;
      return render(f);
    };
    const shield = (ops: string[]): boolean => ops.includes('set:fillStyle=' + COVER_SHIELD_COLOR);
    const goalDot = (ops: string[]): boolean => ops.some((o) => o.startsWith('arc(264,216,7,'));
    // стіна (6,3) — на діагоналі клітинки (5,4) з боку демона (10,4), кут рівно 45° — повне укриття
    expect(shield(run(true, '6,3'))).toBe(true);
    expect(goalDot(run(true, '6,3'))).toBe(false);
    expect(shield(run(false, '6,3'))).toBe(false); // бій без опції cover
    expect(goalDot(run(false, '6,3'))).toBe(true);
    expect(shield(run(true, '6,7'))).toBe(false); // стіна не з боку демона — фланг
    // щиток рахується для клітинки цілі, а не для клітинки бійця: (5,5) біля стіни (6,5) — у повному, (5,3) — фланг
    expect(shield(run(true, '6,5', { x: 5, y: 3 }))).toBe(false);
  });

  it('шар зони — після синіх квадратів висадки, до лінії шляху і під юнітами', () => {
    const { f } = setup();
    f.ui.hoverPath = [{ x: 5, y: 4 }];
    f.ui.hoverAp = 1;
    const ops = render(f);
    const fills = ops.map((o, i) => (/^fillRect\(\d+,\d+,46,46\)$/.test(o) ? i : -1)).filter((i) => i >= 0);
    expect(fills).toHaveLength(10);
    const squares = ops.indexOf('set:strokeStyle=rgba(110,168,255,0.5)');
    const outline = ops.indexOf('set:strokeStyle=rgba(127,226,160,0.75)');
    const path = ops.indexOf('set:strokeStyle=rgba(127,226,160,0.95)'); // лінія прев'ю шляху до клітинки (5,4)
    expect(ops.slice(path, path + 8)).toContain('lineTo(264,216)');
    const label = ops.findIndex((o) => o.startsWith('fillText(1 AP,')); // плашка ціни шляху
    const unitHp = ops.findIndex((o) => o.startsWith('fillText(10,')); // плашка HP юніта
    expect(squares).toBeGreaterThan(-1);
    expect(fills[0]).toBeGreaterThan(squares);
    expect(outline).toBeGreaterThan(fills[9]!);
    expect(path).toBeGreaterThan(outline);
    expect(label).toBeGreaterThan(path);
    expect(unitHp).toBeGreaterThan(label);
  });

  it('прев\u2019ю шляху — лінія від оперативника і ціна «N AP» біля цілі; крапок радіусом 3 немає', () => {
    const { f } = setup();
    f.ui.hoverPath = [
      { x: 5, y: 4 },
      { x: 5, y: 3 },
    ];
    f.ui.hoverAp = 2;
    const ops = render(f);
    const at = ops.indexOf('set:strokeStyle=rgba(127,226,160,0.95)');
    expect(at).toBeGreaterThan(-1);
    // від клітинки оперативника (5,5) через (5,4) до (5,3), коло в цілі, ціна над нею
    const line = ops.slice(at).filter((o) => /^(moveTo|lineTo|arc)\(/.test(o));
    expect(line.slice(0, 4)).toEqual([
      'moveTo(264,264)',
      'lineTo(264,216)',
      'lineTo(264,168)',
      'arc(264,168,7,0,' + String(Math.PI * 2) + ')',
    ]);
    expect(ops).toContain('fillText(2 AP,313,169)'); // Т.119: праворуч від цілі (5,3)
    expect(ops.some((o) => /^arc\(\d+,\d+,3,/.test(o))).toBe(false);
    expect(ops).not.toContain('set:strokeStyle=rgba(255,156,156,0.95)');
  });

  it('Т.129 (ADR-0118): кільце кожного бійця — колір за id, а не за місцем у загоні; ворог — пурпур', () => {
    const { f } = setup();
    f.ui.mission!.state = createGame({
      map: { width: 20, height: 20, blocked: new Set() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'А', pos: { x: 5, y: 5 } }),
        makeUnit({ id: 's7', side: 'player', name: 'Б', pos: { x: 7, y: 5 } }),
        makeUnit({ id: 's4', side: 'player', name: 'В', pos: { x: 5, y: 7 } }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 8, y: 7 } }),
      ],
    });
    const ops = render(f);
    const ringColor = (x: number, y: number): string | undefined => {
      const at = ops.findIndex((o) => o.startsWith('ellipse(' + (x * 48 + 24) + ',' + (y * 48 + 24 + RING_DY) + ',' + RING_RX + ','));
      if (at < 0) return undefined;
      const set = ops
        .slice(0, at)
        .reverse()
        .find((o) => o.startsWith('set:strokeStyle='));
      return set?.slice('set:strokeStyle='.length);
    };
    expect(ringColor(5, 5)).toBe(fighterLook('s1').color);
    expect(ringColor(7, 5)).toBe(fighterLook('s7').color);
    expect(ringColor(5, 7)).toBe(fighterLook('s4').color);
    expect(ringColor(8, 7)).toBe(ALIEN_RING);
  });

  it('шлях дорожчий за AP оперативника — лінія і ціна червоні; рівно стільки, скільки є, — зелені', () => {
    const { f } = setup();
    f.ui.hoverPath = [
      { x: 5, y: 4 },
      { x: 5, y: 3 },
      { x: 5, y: 2 },
    ];
    f.ui.hoverAp = 5; // проти 2 AP; число на плашці — ціна шляху, а не число клітинок (їх три)
    const red = render(f);
    expect(red).toContain('set:strokeStyle=rgba(255,156,156,0.95)');
    expect(red).not.toContain('set:strokeStyle=rgba(127,226,160,0.95)');
    expect(red.some((o) => o.startsWith('fillText(5 AP,'))).toBe(true);
    f.ui.hoverAp = 2;
    const green = render(f);
    expect(green).toContain('set:strokeStyle=rgba(127,226,160,0.95)');
    expect(green).not.toContain('set:strokeStyle=rgba(255,156,156,0.95)');
  });

  it('«вистачає» рахується від поточного AP, а не від максимального: після витрати AP той самий шлях червоний', () => {
    const { f, g } = setup(3);
    f.ui.hoverPath = [
      { x: 5, y: 4 },
      { x: 5, y: 3 },
    ];
    f.ui.hoverAp = 2;
    expect(render(f)).toContain('set:strokeStyle=rgba(127,226,160,0.95)'); // 2 з 3 AP
    g.units.find((u) => u.id === 's1')!.ap = 1; // maxAp лишився 3
    const ops = render(f);
    expect(ops).toContain('set:strokeStyle=rgba(255,156,156,0.95)');
    expect(ops).not.toContain('set:strokeStyle=rgba(127,226,160,0.95)');
  });

  it('прев\u2019ю шляху немає: без шляху, з порожнім шляхом, без вибору, під час ходу демонів', () => {
    const none = (prep: (f: Fixture, g: GameState) => void): void => {
      const { f, g } = setup();
      f.ui.hoverPath = [{ x: 5, y: 4 }];
      f.ui.hoverAp = 1;
      prep(f, g);
      const ops = render(f);
      expect(ops.some((o) => o.includes(' AP,'))).toBe(false);
      expect(ops).not.toContain('set:strokeStyle=rgba(127,226,160,0.95)');
    };
    none((f) => (f.ui.hoverPath = null));
    none((f) => (f.ui.hoverPath = []));
    none((f) => (f.ui.selectedId = null));
    none((_f, g) => (g.activeSide = 'alien'));
  });

  it('Т.45: прев\u2019ю шляху немає у зведеному режимі пострілу, гранати і гелю; без режиму — є', () => {
    const draw = (prep: (f: Fixture) => void, over: Partial<BattleDeps> = {}): string[] => {
      const { f } = setup(2, { x: 15, y: 15 }, over);
      f.ui.hoverPath = [{ x: 5, y: 4 }];
      f.ui.hoverAp = 1;
      prep(f);
      return render(f);
    };
    const drawn = (ops: string[]): boolean => ops.some((o) => o.includes(' AP,')) || ops.includes('set:strokeStyle=rgba(127,226,160,0.95)');
    expect(drawn(draw(() => undefined))).toBe(true); // контроль: та сама фікстура без режиму малює
    for (const mode of ['snap', 'aimed', 'auto'] as const) expect(drawn(draw((f) => (f.ui.fireMode = mode)))).toBe(false);
    expect(drawn(draw((f) => (f.ui.itemMode = 'grenade')))).toBe(false);
    expect(drawn(draw((f) => (f.ui.itemMode = 'medkit')))).toBe(false);
    // Т.119 (рішення власника, замість Т.45 «в авто-бої прев'ю лишається»): в авто-бої прев'ю немає
    expect(drawn(draw(() => undefined, { autoBusy: () => true }))).toBe(false);
  });

  it('поки грає плашка ходу демонів (хід уже гравця, анімації ще йдуть), зони немає; після неї — є', () => {
    vi.useFakeTimers();
    try {
      const { f, g } = setup(2, { x: 15, y: 15 }, { hasRaf: () => true });
      f.battle.alienTurnDone(g.log.length, '');
      expect(g.activeSide).toBe('player');
      expect(f.battle.playerTurnActive()).toBe(false);
      expect(zone(render(f))).toEqual([]);
      f.battle.dismissTurnPlate(true);
      expect(f.battle.playerTurnActive()).toBe(true);
      expect(zone(render(f))).toHaveLength(10);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Т.119: в авто-бої і поки грає анімація (рух, постріл) — ні зони, ні прев\u2019ю шляху; після анімації — є', () => {
    const draw = (over: Partial<BattleDeps>): string[] => {
      const { f } = setup(2, { x: 15, y: 15 }, over);
      f.ui.hoverPath = [{ x: 5, y: 4 }];
      f.ui.hoverAp = 1;
      return render(f);
    };
    const shown = (ops: string[]): { zone: number; path: boolean } => ({
      zone: zone(ops).length,
      path: ops.some((o) => o.includes(' AP,')) || ops.includes('set:strokeStyle=rgba(127,226,160,0.95)'),
    });
    expect(shown(draw({}))).toEqual({ zone: 10, path: true }); // контроль
    expect(shown(draw({ autoBusy: () => true }))).toEqual({ zone: 0, path: false });
    const move = makeMoveAnim(makeUnit({ id: 's1', side: 'player', pos: { x: 5, y: 5 } }), [{ x: 5, y: 4 }], true);
    move.start = 0;
    const tracer = makeTracerAnim('player', { x: 5, y: 5 }, { x: 15, y: 15 }, false, 's1');
    tracer.start = 0;
    for (const a of [move, tracer]) {
      const base = makeFixture().deps.anim;
      expect(shown(draw({ anim: { ...base, active: () => a, queued: () => [a] } }))).toEqual({ zone: 0, path: false });
    }
  });

  it('Т.119: px канви — buffer / CSS-ширина: на зменшеній канві плашка і межа туману товщі', () => {
    const { f } = setup();
    f.ui.hoverPath = [{ x: 5, y: 4 }];
    f.ui.hoverAp = 1;
    const cv = document.getElementById('battle') as HTMLCanvasElement;
    const before = render(f);
    expect(before.some((o) => o === 'set:font=bold 15px monospace')).toBe(true); // jsdom: clientWidth 0 → px 1
    Object.defineProperty(cv, 'clientWidth', { configurable: true, value: cv.width / 2.5 });
    try {
      const ops = render(f);
      expect(ops.some((o) => o === 'set:font=bold 30px monospace')).toBe(true); // 12 CSS px
      // межа туману: 1,4 CSS px × 2,5 = 3,5 px buffer'а (аудит PR #434: px у drawNightTerrain тест не тримав)
      const border = (o: string[]): string | undefined => o[o.indexOf('set:strokeStyle=rgba(125,215,255,0.6)') + 1];
      expect(border(before)).toBe('set:lineWidth=2');
      expect(border(ops)).toBe('set:lineWidth=3.5');
    } finally {
      delete (cv as unknown as { clientWidth?: number }).clientWidth;
    }
  });

  it('після руху зона перерахована від нової клітинки з новим AP', () => {
    const { f, g } = setup();
    moveUnit(g, 's1', [{ x: 5, y: 4 }]);
    expect(zone(render(f)).sort()).toEqual(['4,4', '5,3', '5,5', '6,4']); // 1 AP від (5,4)
  });

  it('видимий демон обрізає зону, демон у тумані — ні (ADR-0081)', () => {
    expect(zone(render(setup(1, { x: 5, y: 4 }).f)).sort()).toEqual(['4,5', '5,6']);
    // демон (7,5) за стіною (6,5) — у тумані; з 4 AP його клітинка в зоні (обхід 5,4 → 6,4 → 7,4 → 7,5)
    const { f, g } = setup(4, { x: 7, y: 5 });
    expect(zone(render(f))).toContain('7,5');
    (g.map.blocked as Set<string>).delete('6,5'); // стіни немає — демона видно, клітинка зайнята
    expect(zone(render(f))).not.toContain('7,5');
  });
});

// п23.6 (ADR-0197; кандидати 227 в, 228 а): місія інциденту в шарі застосунку — запуск з активного інциденту,
// підпис бою за типом, завершення за briefing.incident (completeIncident; премія за інцидент лише за перемогу;
// зонд не чіпається), банер (рішення власника «Так, ці тексти»), «демонів» у картці — без якоря.
// п26.6 (ADR-0218; аудит PR #586): застосунок передає пресет партії — фланг ворога за пресетом у бою зонда й інциденту
describe('п26.6: фланг ворога за пресетом партії — запуск місії й інциденту', () => {
  it('«норма» — flankCover у стані бою, «складний» — без поля', () => {
    for (const [preset, want] of [
      ['норма', true],
      ['складний', undefined],
    ] as const) {
      const f = makeFixture();
      f.party.campaign.preset = preset;
      f.battle.launch(firstTarget(f));
      expect(f.ui.mission!.state.flankCover).toBe(want);
      const g = makeFixture();
      g.party.campaign.preset = preset;
      g.party.campaign.incidents.list = [
        { id: 'incident1', type: 'якір', region: 'south', pos: { x: 8, y: 7 }, spawnedAt: 0, expiresAt: 720 },
      ];
      g.party.campaign.incidents.nextId = 2;
      g.battle.launchIncident('incident1');
      expect(g.ui.mission!.state.flankCover).toBe(want);
    }
  });
});

describe('п23.6: місія інциденту — запуск і завершення', () => {
  const withIncident = (type: 'порятунок' | 'якір' | 'ретранслятор' | 'заслін' | 'оборона'): Fixture => {
    const f = makeFixture();
    f.party.campaign.incidents.list = [{ id: 'incident1', type, region: 'south', pos: { x: 8, y: 7 }, spawnedAt: 0, expiresAt: 720 }];
    f.party.campaign.incidents.nextId = 2;
    return f;
  };
  const text = (): string => document.getElementById('bresult')!.textContent ?? '';

  it('банери і «демони» без якоря', () => {
    expect(incidentBanner('порятунок', 'перемога')).toBe('ЦИВІЛЬНИХ ВРЯТОВАНО ✓');
    expect(incidentBanner('якір', 'перемога')).toBe('ЯКІР ЗНИЩЕНО ✓');
    expect(incidentBanner('якір', 'поразка')).toBe('ІНЦИДЕНТ ПРОВАЛЕНО ✗ — довіра району −15');
    expect(incidentBanner('порятунок', 'евакуйовано')).toBe('ЗАГІН ЕВАКУЙОВАНО — інцидент пропущено');
    // п29.4 (ADR-0238; рішення власника «Генератор і техномант»)
    expect(incidentBanner('оборона', 'перемога')).toBe('ГЕНЕРАТОР ВТРИМАНО ✓');
    expect(incidentBanner('ескорт', 'перемога')).toBe('ТЕХНОМАНТА ВИВЕДЕНО ✓');
    expect(incidentBanner('оборона', 'поразка')).toBe('ІНЦИДЕНТ ПРОВАЛЕНО ✗ — довіра району −15');
    const f = withIncident('якір');
    f.battle.launchIncident('incident1');
    const st = f.ui.mission!.state;
    expect(st.units.some((u) => u.anchor === true)).toBe(true);
    expect(battleDemons(st).some((u) => u.anchor === true)).toBe(false);
    expect(battleDemons(st).length).toBe(f.ui.mission!.briefing.aliens);
  });

  it('п30.4 (ADR-0249, #1235): нагорода «Трофеї ×2» подвоює трофеї бою інциденту, інша нагорода — ні', () => {
    const won = (reward: 'премія' | 'трофеї'): number => {
      const f = withIncident('якір');
      f.battle.launchIncident('incident1', reward);
      for (const u of f.ui.mission!.state.units) if (u.side === 'alien') u.alive = false;
      f.battle.finish('перемога');
      return Object.values(f.party.research.trophies).reduce((sum, n) => sum + (n ?? 0), 0);
    };
    const plain = won('премія');
    expect(plain).toBeGreaterThan(0);
    expect(won('трофеї')).toBe(2 * plain);
  });

  it("п70.3 (Т.668): «Ретранслятор» — плашка «Зв'язок N / 3» у стрічці бою; в іншому бою її немає", () => {
    const f = withIncident('ретранслятор');
    f.battle.launchIncident('incident1');
    f.battle.renderBattle();
    const chip = document.getElementById('bctx-relay')!;
    expect(chip.classList.contains('hidden')).toBe(false);
    expect(chip.textContent).toBe("⇄ Зв'язок 0 / 3");
    objectiveOf(f.ui.mission!.state, 'relay')!.held = 2;
    f.battle.renderBattle();
    expect(chip.textContent).toBe("⇄ Зв'язок 2 / 3");
    const g = withIncident('якір');
    g.battle.launchIncident('incident1');
    g.battle.renderBattle();
    expect(document.getElementById('bctx-relay')!.classList.contains('hidden')).toBe(true);
  });

  // п84.3 (Т.803; ADR-0371 п. 27, 33–34, 37; EARS 6, 7, 9, 19)
  describe('п84.3: «Заслін» у бою', () => {
    // ⚑, які намалювало поле: рамка розриву — «x,y», з «?» — коли він за нею є
    const flags = (f: Fixture): string[] => {
      const out: string[] = [];
      let dash = '';
      const ctx = new Proxy(
        {},
        {
          get:
            (_t, p) =>
            (...a: unknown[]) => {
              const at = (x: number, y: number): string => Math.floor(x / BCELL) + ',' + Math.floor(y / BCELL);
              if (p === 'setLineDash') dash = (a[0] as number[]).join();
              if (p === 'strokeRect' && dash === '4,3') out.push(at(a[0] as number, a[1] as number));
              if (p === 'fillText' && a[0] === '?') out.push('? ' + at(a[1] as number, a[2] as number));
            },
          set: () => true,
        }
      ) as unknown as CanvasRenderingContext2D;
      const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
      const prev = proto.getContext;
      proto.getContext = () => ctx;
      try {
        f.battle.renderBattle();
      } finally {
        proto.getContext = prev;
      }
      return out.sort();
    };
    const k = (c: { x: number; y: number }): string => c.x + ',' + c.y;
    function cordon(): { f: Fixture; st: GameState } {
      const f = withIncident('заслін');
      f.battle.launchIncident('incident1');
      return { f, st: f.ui.mission!.state };
    }

    it('пара — по ⚑ зі знаком «?» на клітинку; розрізнена — справжні ⚑ без «?», а доки кадр у черзі, поле старе', () => {
      const { f, st } = cordon();
      expect(flags(f)).toEqual([]);
      endTurn(st);
      endTurn(st);
      const w = objectiveOf(st, 'defense')!.waves[0]!;
      const pair = [k(w.cells![0]!), k(w.fake!)].sort();
      const doubtful = [...pair, ...pair.map((c) => '? ' + c)].sort();
      expect(flags(f)).toEqual(doubtful);
      const fake = { ...w.fake! };
      delete w.fake; // загін глянув
      const anim = makeRiftKnownAnim(fake);
      f.deps.anim.queued = () => [anim];
      expect(flags(f)).toEqual(doubtful);
      anim.start = 0; // кадр пішов: хибний гасить він сам
      const real = flags(f);
      expect(real).toHaveLength(w.count);
      expect(real).toContain(k(w.cells![0]!));
      expect(real.join()).not.toContain('?');
      expect(real).not.toContain(k(fake));
    });

    it('лічильник «хвиля / 3 · хід / 8»; доки грає хід демонів — старий; в «Обороні» його немає', () => {
      const { f, st } = cordon();
      const chip = document.getElementById('bctx-relay')!;
      const at = (): string => {
        f.battle.renderBattle();
        return chip.textContent!;
      };
      expect(at()).toBe('⚑ 1 / 3 · хід 1 / 8');
      expect(chip.classList.contains('hidden')).toBe(false);
      st.turn = 3;
      objectiveOf(st, 'defense')!.waves[0]!.done = true;
      expect(at()).toBe('⚑ 2 / 3 · хід 3 / 8');
      objectiveOf(st, 'defense')!.waves.forEach((w) => (w.done = true));
      st.turn = 9;
      expect(at()).toBe('⚑ 3 / 3 · хід 8 / 8'); // межі, а не «4 / 3»
      const g = withIncident('оборона');
      g.battle.launchIncident('incident1');
      g.battle.renderBattle();
      expect(chip.classList.contains('hidden')).toBe(true);
    });

    it('лічильник чекає, доки відіграє хід демонів', () => {
      vi.useFakeTimers();
      try {
        const { f, st } = cordon();
        const chip = document.getElementById('bctx-relay')!;
        f.battle.renderBattle();
        f.deps.hasRaf = () => true;
        f.deps.anim.queued = () => [makeWebAnim('end', [])];
        const prev = st.log.length;
        endTurn(st);
        endTurn(st);
        f.battle.alienTurnDone(prev, '');
        f.battle.renderBattle();
        expect(chip.textContent).toBe('⚑ 1 / 3 · хід 1 / 8');
        f.deps.anim.queued = () => [];
        expect(f.battle.skipAlienTurn()).toBe(true);
        f.battle.renderBattle();
        expect(chip.textContent).toBe('⚑ 1 / 3 · хід 2 / 8');
        f.battle.close();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('п70.3 (аудит PR #1147): канва бою малює зону й тенета; тенета з кидком у черзі — ні; спалах зони — у черзі', () => {
    const f = withIncident('ретранслятор');
    f.battle.launchIncident('incident1');
    const st = f.ui.mission!.state;
    const fills = (): string[] => {
      const out: string[] = [];
      let fill = '';
      const ctx = new Proxy(
        {},
        {
          get:
            (_t, p) =>
            (...a: unknown[]) =>
              void (p === 'fillRect' && out.push(fill + ' ' + a.join(','))),
          set: (_t, p, v) => ((fill = p === 'fillStyle' ? String(v) : fill), true),
        }
      ) as unknown as CanvasRenderingContext2D;
      const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
      const prev = proto.getContext;
      proto.getContext = () => ctx;
      try {
        f.battle.renderBattle();
      } finally {
        proto.getContext = prev;
      }
      return out;
    };
    const rect = (color: string, c: { x: number; y: number }): string => `${color} ${c.x * BCELL},${c.y * BCELL},${BCELL},${BCELL}`;
    const zone = objectiveOf(st, 'relay')!.zone;
    expect(fills()).toEqual(expect.arrayContaining(zone.map((c) => rect(RELAY_COLOR, c))));
    const cells = [{ x: 3, y: 3 }];
    expect(fills()).not.toContain(rect(WEB_COLOR, cells[0]!));
    st.webs = [{ by: 'w1', cells, left: 2 }];
    expect(fills()).toContain(rect(WEB_COLOR, cells[0]!));
    f.deps.anim.queued = () => [makeWebAnim('cast', cells, { by: 'w1' })];
    expect(fills()).not.toContain(rect(WEB_COLOR, cells[0]!));
    // спалах зони: подія рахунку після дії гравця йде в чергу анімацій із клітинками зони
    f.deps.hasRaf = () => true;
    const from = st.log.length;
    st.log.push({ type: 'relay_link', held: 1, need: 3 });
    f.battle.enqueueAnims(from);
    expect(vi.mocked(f.deps.anim.push).mock.calls.at(-1)![0]).toEqual([expect.objectContaining({ kind: 'relay', cells: zone })]);
  });

  it("п70.3 (аудит PR #1147): поки йде хід демонів, плашка тримає старий рахунок зв'язку", () => {
    vi.useFakeTimers();
    try {
      const f = withIncident('ретранслятор');
      f.deps.hasRaf = () => true;
      f.deps.anim.queued = () => [makeWebAnim('end', [])]; // черга ходу демонів ще грає
      f.battle.launchIncident('incident1');
      const relay = objectiveOf(f.ui.mission!.state, 'relay')!;
      const chip = document.getElementById('bctx-relay')!;
      relay.held = 2;
      f.battle.renderBattle();
      relay.held = 3;
      expect(f.battle.checkOutcome(true)).toBe(true);
      f.battle.renderBattle();
      expect(chip.textContent).toBe("⇄ Зв'язок 2 / 3");
      expect(f.battle.skipAlienTurn()).toBe(true);
      f.battle.renderBattle();
      expect(chip.textContent).toBe("⇄ Зв'язок 3 / 3");
      f.battle.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('«Якір»: перемога — інцидент зник, incident_won, премія 140, банер; підпис бою і рядок запуску', () => {
    const f = withIncident('якір');
    f.battle.launchIncident('incident1');
    expect(f.ui.mission!.briefing.incident).toBe('якір');
    expect(vi.mocked(f.deps.journal).mock.calls.map((c) => c[0])).toContain(
      '▶ Місія: загін висаджено на інцидент у районі «Нетрі» — якір Розриву'
    );
    f.battle.renderBattle();
    expect(document.getElementById('bctx-kind')!.textContent).toBe('якір Розриву');
    const probes = JSON.stringify(f.party.geo.probes);
    const money = f.party.econ.money;
    f.ui.mission!.state.units.find((u) => u.anchor === true)!.alive = false;
    f.battle.finish('перемога');
    expect(f.party.campaign.incidents.list).toEqual([]);
    expect(f.party.geo.log.at(-1)).toMatchObject({ type: 'incident_won', incidentId: 'incident1', region: 'south' });
    expect(f.party.econ.money).toBe(money + 140);
    expect(f.party.econ.log.at(-1)).toEqual({ type: 'incident_bonus', amount: 140 });
    expect(JSON.stringify(f.party.geo.probes)).toBe(probes);
    expect(text()).toContain('ЯКІР ЗНИЩЕНО ✓');
    expect(text()).toMatch(/Демонів знищено\s*0 з 3/);
    expect(text()).toMatch(/Премія\s*\+140 кр\./);
  });

  it('«Порятунок»: поразка — incident_lost, без премії, живі бійці — уцілілі; евакуація — incident_missed', () => {
    const f = withIncident('порятунок');
    f.battle.launchIncident('incident1');
    expect(f.ui.mission!.state.units.filter((u) => u.civilian === true).length).toBe(2);
    const money = f.party.econ.money;
    const squad = f.party.roster.soldiers.length;
    for (const u of f.ui.mission!.state.units) if (u.civilian === true) u.alive = false;
    f.battle.finish('поразка');
    expect(f.party.geo.log.at(-1)).toMatchObject({ type: 'incident_lost', incidentId: 'incident1' });
    expect(f.party.econ.money).toBe(money);
    expect(f.party.roster.soldiers.length).toBe(squad);
    expect(text()).toContain('ІНЦИДЕНТ ПРОВАЛЕНО ✗ — довіра району −15');
    expect(text()).toMatch(/Премія\s*немає/);
    const g = withIncident('порятунок');
    g.battle.launchIncident('incident1');
    g.battle.finish('евакуйовано');
    expect(g.party.geo.log.at(-1)).toMatchObject({ type: 'incident_missed', evacuated: true });
    expect(text()).toContain('ЗАГІН ЕВАКУЙОВАНО — інцидент пропущено');
  });

  it('невідомий інцидент — бою немає', () => {
    const f = withIncident('якір');
    f.battle.launchIncident('incident9');
    expect(f.ui.mission).toBeNull();
  });
});

describe('п23.6 (аудит PR #561): вікно «Евакуювати останнього?» і плитка «Дозор» цивільного', () => {
  it('текст вікна — за місією: зонд як з Т.71; «Якір» і «Порятунок» без врятованих — пропущено; з врятованим — розв’язано', () => {
    const f = makeFixture();
    f.party.campaign.incidents.list = [
      { id: 'incident1', type: 'порятунок', region: 'south', pos: { x: 8, y: 7 }, spawnedAt: 0, expiresAt: 720 },
    ];
    f.battle.launchIncident('incident1');
    const st = f.ui.mission!.state;
    expect(evacConfirmText(st, undefined, 'Гарт')).toBe(
      'Гарт — останній оперативник на полі. Місію буде завершено без премії, зонд Розриву лишиться активним.'
    );
    expect(evacConfirmText(st, 'порятунок', 'Гарт')).toBe(
      'Гарт — останній оперативник на полі. Місію буде завершено: інцидент пропущено, довіра району −15.'
    );
    expect(evacConfirmText(st, 'якір', 'Олена')).toBe(
      'Олена — останній оперативник на полі. Місію буде завершено: інцидент пропущено, довіра району −15.'
    );
    st.evacuated = [st.units.find((u) => u.civilian === true)!];
    expect(evacConfirmText(st, 'порятунок', 'Гарт')).toContain('цивільних врятовано — інцидент розв’язано.');
    // п27.4 (аудит PR #592): печать (бій «Якоря») і фінали — наслідок бою кампанії, а не інциденту чи зонда
    expect(evacConfirmText(st, 'якір', 'Гарт', 'печать')).toBe(
      'Гарт — останній оперативник на полі. Місію буде завершено: печать не закрито — загроза +10, повтор через добу.'
    );
    expect(evacConfirmText(st, undefined, 'Гарт', 'серце')).toContain('Серце Розриву встоїть — загроза +20, повтор через добу.'); // п30.6
    expect(evacConfirmText(st, undefined, 'Гарт', 'брама')).toContain('Брама Розриву встоїть — загроза +10, повтор через добу.');
  });

  it('«Дозор» для цивільного вимкнена з причиною «цивільний»; для бійця — як раніше', () => {
    const f = makeFixture();
    f.party.campaign.incidents.list = [
      { id: 'incident1', type: 'порятунок', region: 'south', pos: { x: 8, y: 7 }, spawnedAt: 0, expiresAt: 720 },
    ];
    f.battle.launchIncident('incident1');
    f.ui.selectedId = 'c1';
    f.battle.renderBattle();
    const ow = document.getElementById('btn-ow') as HTMLButtonElement;
    expect(ow.disabled).toBe(true);
    expect(ow.title).toContain('— цивільний без зброї');
    f.ui.selectedId = f.ui.mission!.state.units.find((u) => u.side === 'player' && u.civilian !== true)!.id;
    f.battle.renderBattle();
    expect(ow.disabled).toBe(false);
  });
});

// п24.3 (ADR-0202; аудит PR #567): новий бій і закриття бою — «усе поле»
describe('п24.3: вид поля скидається на новому бою і при закритті', () => {
  it('збільшене поле — close() і новий бій дають масштаб 1 без зсуву', () => {
    const f = makeFixture();
    f.party.campaign.threat = 60;
    f.party.campaign.threatCursor = f.party.geo.log.length;
    campaignTick({ geo: f.party.geo, roster: f.party.roster, econ: f.party.econ }, f.party.campaign);
    f.battle.launchAssault();
    f.ui.view = { s: 2, ox: 300, oy: 200 };
    f.battle.close();
    expect(f.ui.view).toEqual({ s: 1, ox: 0, oy: 0 });
    f.ui.view = { s: 2.5, ox: 100, oy: 100 };
    f.battle.launchAssault();
    expect(f.ui.view).toEqual({ s: 1, ox: 0, oy: 0 });
    f.battle.renderBattle();
    expect(document.getElementById('battle')!.classList.contains('zoomed')).toBe(false);
  });
});

// Т.703 (ADR-0346): бій на весь екран на сторінці бою — буфер під вікно, вид їде до дії (рішення власника «Їде до дії»)
describe('Т.703: бій на весь екран', () => {
  function full(over: Partial<BattleDeps> = {}): { f: Fixture; g: GameState; cv: HTMLCanvasElement } {
    const f = makeFixture(over);
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set<string>() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 2, y: 2 }, hp: 10, maxHp: 10 }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 17, y: 17 }, hp: 10, maxHp: 10 }),
      ],
    });
    f.ui.mission!.state = g;
    f.ui.selectedId = null;
    const cv = document.getElementById('battle') as HTMLCanvasElement;
    Object.defineProperty(cv, 'clientWidth', { get: () => 600, configurable: true });
    Object.defineProperty(cv, 'clientHeight', { get: () => 300, configurable: true });
    document.body.classList.add('battle-full');
    f.battle.renderBattle();
    return { f, g, cv };
  }
  afterEach(() => {
    document.body.className = '';
  });

  it('буфер канви — вікно, а не мапа; вихід — знову мапа й масштаб 1', () => {
    const { f, cv } = full();
    expect([cv.width, cv.height]).toEqual([600, 300]);
    expect(f.ui.limits).toBeDefined();
    document.body.classList.remove('battle-full');
    f.battle.renderBattle();
    expect([cv.width, cv.height]).toEqual([960, 960]);
    expect(f.ui.limits).toBeUndefined();
    expect(f.ui.view).toEqual({ s: 1, ox: 0, oy: 0 });
  });

  it('«Авто»: постріл поза вікном — вид зсувається до цілі; хід гравця — ні', () => {
    const { f } = full();
    const at = f.ui.view;
    const shot = makeTracerAnim('player', { x: 2, y: 2 }, { x: 17, y: 17 }, true, 's1');
    f.deps.anim.active = () => shot;
    f.battle.renderBattle();
    expect(f.ui.view).toEqual(at);
    f.deps.autoBusy = () => true;
    f.battle.renderBattle();
    expect(f.ui.view.oy).toBeGreaterThan(at.oy);
    const { s, ox, oy } = f.ui.view;
    const { left, top, width, height } = openField(document.getElementById('battle') as HTMLCanvasElement, f.ui.limits);
    const [x, y] = [17.5 * BCELL * s - ox - left, 17.5 * BCELL * s - oy - top]; // ціль — у вільному місці між панелями
    expect(Math.min(x, y, width - x, height - y)).toBeGreaterThan(0);
  });

  it('Т.715: «Авто», кидок гранати — вид спершу їде до кидача, а не до цілі', () => {
    const { f } = full({ autoBusy: () => true });
    const at = f.ui.view;
    f.deps.anim.active = () => makeThrowAnim('s1', { x: 2, y: 2 }, { x: 2, y: 17 });
    f.battle.renderBattle();
    expect(f.ui.view).toEqual(at); // кидач уже в полі зору
    f.deps.anim.active = () => makeThrowAnim('s1', { x: 2, y: 17 }, { x: 2, y: 2 });
    f.battle.renderBattle();
    expect(f.ui.view.oy).toBeGreaterThan(at.oy);
  });

  it('#1209: снаряд, струмінь, хвиля боса й поява демона теж ведуть вид; хвиля боса з туману — лише до вражених', () => {
    const moved = (a: Anim): number => {
      const { f } = full({ autoBusy: () => true });
      const from = f.ui.view.oy;
      f.deps.anim.active = () => a;
      f.battle.renderBattle();
      return f.ui.view.oy - from;
    };
    const [near, deep] = [
      { x: 2, y: 2 },
      { x: 2, y: 17 },
    ];
    const demon = makeUnit({ id: 'a9', side: 'alien', name: 'Тлін', pos: deep, hp: 10, maxHp: 10 });
    expect(moved(makeShellAnim(near, deep))).toBeGreaterThan(0);
    expect(moved(makeJetAnim(near, [near, deep]))).toBeGreaterThan(0);
    expect(moved(makeAppearAnim(demon, deep, 10))).toBeGreaterThan(0);
    expect(moved(makeVoiceAnim(deep, [near]))).toBeGreaterThan(0);
    expect(moved(makeSkylarkAnim(deep, { by: 's1', from: near }))).toBeGreaterThan(0); // ADR-0366 п. 18
    expect(moved(makeSightAnim(deep, { by: 'a1' }))).toBeGreaterThan(0); // ADR-0379 п. 20
    expect(moved(makeSightAnim(deep)), 'кінець знака поля не рухає').toBe(0);
    expect(moved(makeSkylarkAnim(deep)), 'кінець «Жайвора» поля не рухає').toBe(0);
    expect(moved({ ...makeVoiceAnim(deep, [near]), fog: true }), 'бос у тумані — вид його не видає').toBe(0);
    expect(moved(makeWardAnim('alien', deep, 'a9', 4)), 'решта кадрів поля не рухає').toBe(0);
  });

  it('посунув гравець — до кінця ходу вид стоїть, з наступного — знову їде; «Усе поле» — стоїть', () => {
    const { f, g, cv } = full({ autoBusy: () => true });
    const at = f.ui.view;
    f.deps.anim.active = () => makeTracerAnim('player', { x: 2, y: 2 }, { x: 17, y: 17 }, true, 's1');
    f.ui.heldTurn = g.turn;
    f.battle.renderBattle();
    expect(f.ui.view).toEqual(at);
    toggleWhole(cv, f.ui);
    const whole = f.ui.view;
    g.turn += 1;
    f.battle.renderBattle();
    expect(f.ui.view).toEqual(whole);
    toggleWhole(cv, f.ui);
    f.battle.renderBattle();
    expect(f.ui.view).not.toEqual(at);
  });

  it('хід демона в тумані вид не рухає (ADR-0006), видимий — рухає', () => {
    const { f, g } = full({ autoBusy: () => true });
    const at = f.ui.view;
    const demon = g.units[1]!;
    const move = makeMoveAnim(demon, [demon.pos, { x: 16, y: 17 }], false);
    f.deps.anim.active = () => move;
    f.battle.renderBattle();
    expect(f.battle.visibleCells().has('17,17')).toBe(false);
    expect(f.ui.view).toEqual(at);
    g.units.push(makeUnit({ id: 's2', side: 'player', name: 'Тиша', pos: { x: 14, y: 17 }, hp: 10, maxHp: 10 }));
    f.battle.renderBattle();
    expect(f.battle.visibleCells().has('17,17')).toBe(true);
    expect(f.ui.view.oy).toBeGreaterThan(at.oy);
  });
});

// п26.5 (ADR-0217): намір ворога для значка, бочки-цілі в зведеному режимі, брифінг на старті бою
describe('п26.5: intentOf, validBarrelTargets, briefingLines', () => {
  it('intentOf: відступ і дозор — обидва значки; боєць загону і якір — без значка', () => {
    const a = makeUnit({ id: 'a', side: 'alien', pos: { x: 0, y: 0 } });
    expect(intentOf(a)).toEqual({});
    a.overwatch = true;
    expect(intentOf(a)).toEqual({ intent: ['watch'] });
    a.retreat = 'on';
    expect(intentOf(a)).toEqual({ intent: ['retreat', 'watch'] }); // аудит PR #585: дозор не ховається
    a.overwatch = false;
    expect(intentOf(a)).toEqual({ intent: ['retreat'] });
    a.retreat = 'done';
    a.overwatch = true;
    expect(intentOf(a)).toEqual({ intent: ['watch'] });
    expect(intentOf({ ...a, anchor: true })).toEqual({});
    expect(intentOf(makeUnit({ id: 's', side: 'player', pos: { x: 0, y: 0 }, overwatch: true }))).toEqual({});
  });

  it('validBarrelTargets: видимі, у дальності, на лінії вогню', () => {
    const s = makeUnit({ id: 's', side: 'player', pos: { x: 0, y: 0 } });
    const st = createGame({ units: [s], map: { width: 30, height: 3, blocked: new Set(['5,1']) } });
    st.map = { ...st.map, barrels: new Set(['3,0', '6,1', '29,0', '2,2']) };
    const vis = new Set(['3,0', '6,1', '29,0']);
    // 2,2 — у тумані; 29,0 — поза дальністю; 6,1 — за стіною (5,1)
    expect(validBarrelTargets(st, s, vis)).toEqual([{ x: 3, y: 0 }]);
    st.map = { ...st.map, barrels: undefined };
    expect(validBarrelTargets(st, s, vis)).toEqual([]);
  });

  // ADR-0368 п. 33, 41
  it('validCellTargets: бочки й помічені пастки в дальності, на лінії; міна загону, непомічена пастка й пастка під видимим ворогом — ні', () => {
    const s = makeUnit({ id: 's', side: 'player', pos: { x: 0, y: 0 } });
    const foe = makeUnit({ id: 'a', side: 'alien', pos: { x: 4, y: 2 } });
    const st = createGame({ units: [s, foe], map: { width: 30, height: 3, blocked: new Set(['5,1']) } });
    st.map = { ...st.map, barrels: new Set(['3,0']) };
    const rift = (x: number, y: number, seen?: true): Trap => ({ kind: 'rift', side: 'alien', by: 'rift-trap', pos: { x, y }, seen });
    st.traps = [rift(4, 0, true), rift(4, 1), rift(6, 1, true), rift(29, 0, true), rift(4, 2, true)];
    st.traps.push({ kind: 'mole', side: 'player', by: 's', pos: { x: 1, y: 0 } });
    const cells = (vis: string[]): string[] => validCellTargets(st, s, new Set(vis)).map((c) => c.x + ',' + c.y);
    expect(cells(['3,0', '4,2'])).toEqual(['3,0', '4,0']);
    expect(cells(['3,0'])).toEqual(['3,0', '4,0', '4,2']); // ворога на пастці гравець не бачить — вона й далі ціль
  });

  it('briefingLines: підкріплення й особливості мапи; без них — порожньо', () => {
    const st = createGame({
      units: [makeUnit({ id: 's', side: 'player', pos: { x: 0, y: 0 } })],
      map: { width: 5, height: 5, blocked: new Set() },
    });
    const m = { briefing: { probeId: 'p', kind: 'розвідник', aliens: 1, minute: 0 }, state: st } as unknown as Parameters<
      typeof briefingLines
    >[0];
    expect(briefingLines(m)).toEqual([]);
    m.briefing.reinforce = 2;
    st.map = { ...st.map, barrels: new Set(['1,1']), vision: 8, balconies: new Set(['2,2']) };
    expect(briefingLines(m)).toEqual([
      '⚑ Підкріплення: 2 — розрив на краю мапи відкриється після 3-го ходу демонів',
      '✹ Бочки: постріл чи граната — вибух, як граната, сусідні бочки — ланцюгом',
      '☾ Темрява: огляд 8 клітинок, ліхтарі світять довкола себе',
      '▲ Балкони: на балконі +2 огляду і +10 % влучності',
    ]);
    const mole: Trap = { kind: 'mole', side: 'player', by: 's', pos: { x: 3, y: 3 } };
    st.map = { ...st.map, barrels: undefined, vision: undefined, balconies: undefined };
    st.traps = [mole];
    expect(briefingLines(m)).toHaveLength(1); // своя міна — не попередження
    st.traps = [mole, { ...mole, kind: 'rift', side: 'alien' }];
    expect(briefingLines(m)[1]).toBe(
      '◬ Пастки Розриву — на підходах до мети: вибух, як граната, під бійцем, що став на клітинку; видно за 2 клітинки й «Жайворові»'
    );
  });
});

// п26.5 (аудит PR #585, знахідка 4): підключення EARS 8 до поля бою — значок наміру, ⚑ розриву, темрява, брифінг
describe('п26.5: значки, ⚑, темрява й брифінг на сторінці бою', () => {
  const render = (f: Fixture): string[] => {
    const ops: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get:
          (_t, p) =>
          (...args: unknown[]) => {
            ops.push(String(p) + '(' + args.map(String).join(',') + ')');
            return undefined;
          },
        set: (_t, p, v) => {
          ops.push('set:' + String(p) + '=' + String(v));
          return true;
        },
      }
    ) as unknown as CanvasRenderingContext2D;
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
    const prev = proto.getContext;
    proto.getContext = () => ctx;
    try {
      f.battle.renderBattle();
    } finally {
      proto.getContext = prev;
    }
    return ops;
  };
  function setup(): { f: Fixture; g: GameState } {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set() },
      units: [
        makeUnit({ id: 's1', side: 'player', name: 'Гарт', pos: { x: 5, y: 5 } }),
        makeUnit({ id: 'a1', side: 'alien', name: 'Морок', pos: { x: 9, y: 5 } }),
      ],
    });
    f.ui.mission!.state = g;
    return { f, g };
  }

  it('ворог у дозорі — значок у кружку (INTENT_BG); без дозору — немає', () => {
    const { f, g } = setup();
    expect(render(f)).not.toContain('set:fillStyle=rgba(8,12,20,0.85)');
    g.units[1]!.overwatch = true;
    expect(render(f)).toContain('set:fillStyle=rgba(8,12,20,0.85)');
  });

  it('⚑ — від попередження до появи (reinforce.cells, поки не done)', () => {
    const { f, g } = setup();
    const rift = (ops: string[]): boolean => ops.includes('strokeRect(915,435,42,42)');
    const rule = { count: 1, warnAfter: 3, turns: 0, done: false, pick: () => [], make: () => g.units[1]! };
    g.reinforce = rule;
    expect(rift(render(f))).toBe(false); // ще не попереджено
    g.reinforce = { ...rule, turns: 3, cells: [{ x: 19, y: 9 }] };
    expect(rift(render(f))).toBe(true);
    g.reinforce = { ...rule, turns: 4, cells: [{ x: 19, y: 9 }], done: true };
    expect(rift(render(f))).toBe(false);
  });

  it('мапа з оглядом vision («Нетрі») — темніший туман; без нього — немає', () => {
    const { f, g } = setup();
    expect(render(f)).not.toContain('set:fillStyle=rgba(2,3,8,0.45)');
    g.map = { ...g.map, vision: 8 };
    expect(render(f)).toContain('set:fillStyle=rgba(2,3,8,0.45)');
  });

  it('старт бою з загрози 30 — рядок брифінгу ⚑ у журналі', () => {
    const f = makeFixture();
    f.party.campaign.threat = 30;
    f.battle.launch(firstTarget(f));
    const lines = briefingLines(f.ui.mission!);
    expect(lines.find((l) => l.startsWith('⚑'))).toMatch(/^⚑ Підкріплення: 1 — /);
    for (const l of lines) expect(f.deps.journal).toHaveBeenCalledWith(l, '', 'battle');
  });

  // п29.6 (ADR-0240 EARS 4; аудит PR #615): погода — першим рядком брифінгу і в журналі; без району — рядка немає
  it('п29.6: місія з районом — першим рядком погода тієї самої missionSky; штурм — без погоди', () => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const m = f.ui.mission!;
    const sky = missionSky(m.briefing);
    expect(sky).toBeDefined();
    const lines = briefingLines(m);
    expect(lines[0]).toBe((sky === 'clear' ? '☀' : '☁') + ' Погода: ' + SKY_NAMES[sky!]);
    expect(f.deps.journal).toHaveBeenCalledWith(lines[0], '', 'battle');
    expect(briefingLines({ ...m, briefing: { ...m.briefing, region: undefined } }).some((l) => l.includes('Погода'))).toBe(false);
  });

  // п29.6 (ADR-0240 EARS 3; аудит PR #615): лігво — під маткою в «Гнізді» (еліпс кольору лігва до кадру матки); без «Гнізда» — немає
  it('п29.6: «Гніздо» — лігво на полі до матки; звичайна місія — без лігва', () => {
    const f = makeFixture();
    f.party.campaign.threat = 20;
    f.party.campaign.incidents.list = [
      { id: 'incident1', type: 'гніздо', region: 'south', pos: { x: 8, y: 7 }, spawnedAt: 0, expiresAt: 720 },
    ];
    f.party.campaign.incidents.nextId = 2;
    f.battle.launchIncident('incident1');
    expect(objectiveOf(f.ui.mission!.state, 'nest')).toBeDefined();
    const ops = render(f);
    expect(ops).toContain('set:strokeStyle=' + LAIR_COLOR);
    const g = makeFixture();
    g.battle.launch(firstTarget(g));
    expect(render(g)).not.toContain('set:strokeStyle=' + LAIR_COLOR);
  });
});

// п29.3 (ADR-0237 п. 4): невидимий привид — не ціль зведеного режиму; брифінг попереджає про привида в складі
describe('п29.3: привид у вводі й брифінгу', () => {
  it('validFireTargets: невидимого привида на видимій клітинці немає серед цілей; розкритий — є', () => {
    const s = makeUnit({ id: 's', side: 'player', pos: { x: 2, y: 2 } });
    const sh = makeEnemy('shadow', 'a1', 0, { x: 6, y: 2 });
    const st = createGame({ units: [s, sh], map: { width: 10, height: 10, blocked: new Set() } });
    expect(validFireTargets(st, s, new Set(['6,2']))).toEqual([]);
    sh.revealed = true;
    expect(validFireTargets(st, s, new Set(['6,2']))).toEqual([sh]);
  });

  it('briefingLines: привид у складі — рядок «Можливий привид»; без нього — немає', () => {
    const st = createGame({
      units: [makeUnit({ id: 's', side: 'player', pos: { x: 0, y: 0 } }), makeEnemy('demon', 'a1', 0, { x: 4, y: 4 })],
      map: { width: 5, height: 5, blocked: new Set() },
    });
    const m = { briefing: { probeId: 'p', kind: 'розвідник', aliens: 1, minute: 0 }, state: st } as unknown as Parameters<
      typeof briefingLines
    >[0];
    expect(briefingLines(m)).toEqual([]);
    st.units.push(makeEnemy('shadow', 'a2', 0, { x: 3, y: 4 }));
    expect(briefingLines(m)).toEqual([
      '◌ Можливий привид — невидимий, доки не вистрілить (далі видно до кінця бою); боєць упритул бачить його, поки стоїть поруч',
    ]);
  });
});

// Т.310 (295 (г), 296 (д)): п30.9 (ADR-0254) — вирази вигляду терену на сторінці бою: вилазка й фінал третьої мети
// малюються тайлами й підлогою «того боку» ('beyond'), звичайна місія — ні (район або чинний вигляд).
describe('Т.310: вигляд «того боку» в бою вилазки й фіналу (п30.9)', () => {
  const tiles = { width: 240, height: 48, toString: () => 'BTILES' } as unknown as CanvasImageSource;
  const floor = { width: 1024, height: 1024, toString: () => 'BFLOOR' } as unknown as CanvasImageSource;
  const beyondOps = (render: () => void): string[] => {
    const ops: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get:
          (_t, p) =>
          (...args: unknown[]) => {
            ops.push(String(p) + '(' + args.map(String).join(',') + ')');
            return undefined;
          },
        set: () => true,
      }
    ) as unknown as CanvasRenderingContext2D;
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
    const prev = proto.getContext;
    proto.getContext = () => ctx;
    try {
      render();
    } finally {
      proto.getContext = prev;
    }
    return ops.filter((o) => o.startsWith('drawImage(BTILES,') || o.startsWith('drawImage(BFLOOR,'));
  };
  // партія після перемоги над «Серцем» — «Грати далі» (enterThirdGoal), як у застосунку
  const afterHeart = (f: Fixture): void => {
    const score = { probesShotDown: 0, missionsWon: 0, veteransAlive: 6, moneyLeft: 300, total: 375 };
    f.party.campaign.status = 'перемога';
    f.party.campaign.score = score;
    f.party.campaign.second = { sealed: ['west', 'north', 'east', 'south'], heartReadyAt: 0, victoryDay: 1, score };
    enterThirdGoal(f.party);
  };

  it('вилазка й фінал — підлога й тайли «того боку»; звичайна місія — без них; без ассетів — чинний вигляд', () => {
    // підлога й тайли малюються лише з чинним метро-ассетом (як у застосунку після завантаження)
    initMetroMap((_url, onLoad) => onLoad({ width: 1024, height: 1024 } as unknown as CanvasImageSource));
    initMetroTiles((_url, onLoad) => onLoad({ width: 192, height: 48 } as unknown as CanvasImageSource));
    initBeyondTiles((url, onLoad) => onLoad(url.includes('floor') ? floor : tiles));
    try {
      const f = makeFixture();
      f.battle.launch(firstTarget(f));
      expect(beyondOps(() => f.battle.renderBattle())).toEqual([]); // місія зонда — район, не «той бік»
      f.battle.close();
      afterHeart(f);
      f.battle.launchSortie();
      expect(f.ui.mission!.briefing.op).toBe('вилазка');
      const sortie = beyondOps(() => f.battle.renderBattle());
      expect(sortie.some((o) => o.startsWith('drawImage(BFLOOR,'))).toBe(true);
      expect(sortie.some((o) => o.startsWith('drawImage(BTILES,'))).toBe(true);
      f.battle.finish('перемога');
      f.battle.close();
      f.party.campaign.third!.sorties = 3;
      f.battle.launchFinale();
      expect(f.ui.mission!.briefing.op).toBe('джерело');
      const finale = beyondOps(() => f.battle.renderBattle());
      expect(finale.some((o) => o.startsWith('drawImage(BFLOOR,'))).toBe(true);
      expect(finale.some((o) => o.startsWith('drawImage(BTILES,'))).toBe(true);
      initBeyondTiles(() => undefined); // ассети не завантажено — фінал як до п30.9
      expect(beyondOps(() => f.battle.renderBattle())).toEqual([]);
    } finally {
      initBeyondTiles(() => undefined);
      initMetroMap(() => undefined);
      initMetroTiles(() => undefined);
    }
  });
});

// п40.3 (ADR-0277 п. 3, 6; аудит PR #772): бої облоги через шлях UI — запуск, банер, наслідки ядра, без премії
describe('п40.3: «Штурм району», «Остання оборона» і «Зірвати ритуал» — запуск і кінець бою', () => {
  function thirdWon(f: Fixture): Party {
    const p = f.party;
    p.research.completed.push('gate-key');
    p.geo.minute = 600;
    p.campaign.threat = 30;
    completeGate(p, 'перемога');
    enterSecondGoal(p);
    for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
    p.geo.minute = 6000;
    completeHeart(p, 'перемога');
    enterThirdGoal(p);
    for (let i = 0; i < SORTIES; i++) completeSortie(p, 'перемога', 5);
    p.geo.minute = 9000;
    completeFinale(p, 'перемога', 5);
    return p;
  }
  function sieged(f: Fixture): void {
    const p = thirdWon(f);
    enterSiege(p);
    p.campaign.threat = 10;
  }
  function toDay(p: Party, n: number, keepStorm = false): void {
    while (siegeDay(p.campaign.siege!, geoDay(p.geo)) < n) {
      if (p.campaign.siege?.storm) completeStorm(p, 'перемога');
      p.geo.minute = geoDay(p.geo) * 1440;
      campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
      if (p.campaign.assaultPending) completeAssault(p, 'перемога');
    }
    if (!keepStorm && p.campaign.siege?.storm) completeStorm(p, 'перемога');
  }

  it('«Штурм району»: перемога — storm_won без премії; евакуація — storm_lost і банер з наслідком', () => {
    const f = makeFixture();
    sieged(f);
    toDay(f.party, 3, true);
    f.battle.launchStorm();
    expect(f.ui.mission!.briefing.op).toBe('штурм району');
    f.battle.renderBattle();
    expect(document.getElementById('bctx-kind')!.textContent).toBe('Штурм району');
    const money = f.party.econ.money;
    f.battle.finish('перемога');
    expect(f.party.geo.log.at(-1)!.type).toBe('storm_won');
    expect(f.party.econ.money).toBe(money);
    expect(document.getElementById('bresult')!.textContent).toContain('ШТУРМ ВІДБИТО ✓');
    f.battle.close();
    toDay(f.party, 5, true);
    f.battle.launchStorm();
    f.battle.finish('евакуйовано');
    expect(f.party.geo.log.at(-1)!.type).toBe('storm_lost');
    expect(document.getElementById('bresult')!.textContent).toContain('РАЙОН НЕ ВТРИМАНО ✗ — загроза +10, довіра −15');
  });

  // Т.677 (ADR-0335 п. 9; аудит PR #1170): банер після бою бере складність партії — число те саме, що в журналі й загрозі
  it.each([
    ['норма', 20],
    ['складний', 15],
  ] as const)('«Зірвати ритуал» на «%s»: поразка — банер і загроза +%i', (preset, th) => {
    const f = makeFixture();
    const p = thirdWon(f);
    p.campaign.preset = preset;
    enterBetrayal(p);
    p.campaign.threat = 10;
    const b = p.campaign.betrayal!;
    b.suspects = [b.traitor];
    b.finaleReadyAt = p.geo.minute;
    f.battle.launchRitual();
    expect(f.ui.mission!.briefing.op).toBe('ритуал');
    f.battle.finish('поразка');
    expect(p.geo.log.at(-1)!.type).toBe('betrayal_finale_lost');
    expect(document.getElementById('bresult')!.textContent).toContain('РИТУАЛ НЕ ЗІРВАНО ✗ — повтор через добу, загроза +' + th);
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
    expect(p.campaign.threat).toBe(10 + th);
  });

  it('«Остання оборона»: поразка — повтор; перемога — «Місто втримано», статус «перемога»', () => {
    const f = makeFixture();
    sieged(f);
    toDay(f.party, 10);
    f.battle.launchLastStand();
    expect(f.ui.mission!.briefing.op).toBe('остання оборона');
    f.battle.finish('поразка');
    expect(f.party.geo.log.at(-1)!.type).toBe('last_stand_lost');
    expect(document.getElementById('bresult')!.textContent).toContain('ОБОРОНУ ПРОРВАНО ✗');
    f.battle.close();
    f.party.geo.minute = f.party.campaign.siege!.finaleReadyAt!;
    f.battle.launchLastStand();
    f.battle.finish('перемога');
    expect(f.party.geo.log.at(-1)!.type).toBe('siege_victory');
    expect(f.party.campaign.status).toBe('перемога');
    expect(document.getElementById('bresult')!.textContent).toContain('МІСТО ВТРИМАНО ✓');
  });
});

// #1153 (аудит PR #1157): кнопки пострілів і рядок правила разом не вміщуються — рядок схований (.bare), правило — у #binfo
describe('#1153: картка ворога на малому полі — правило не зникає', () => {
  it.each([
    [100, 'compact', false], // з рядком правила вміщується
    [170, 'compact bare', true],
  ] as const)('стисла картка %i px заввишки: класи «%s»', (withRule, classes, moved) => {
    const f = makeFixture();
    f.battle.launch(firstTarget(f));
    const st = f.ui.mission!.state;
    const own = st.units.find((u) => u.side === 'player')!;
    own.pos = { x: 9, y: 12 };
    const foe = makeEnemy('weaver', 'w1', 0, { x: 9, y: 10 });
    st.units = [own, foe];
    f.ui.selectedId = own.id;
    f.ui.menuId = foe.id;
    // геометрія 320 × 568: поле 276 px, картка 224 px
    const box = document.getElementById('benemy')!;
    const has = (c: string): boolean => box.classList.contains(c);
    Object.defineProperty(box, 'offsetWidth', { get: () => 224 });
    Object.defineProperty(box, 'offsetHeight', { get: () => (has('bare') ? 110 : has('compact') ? withRule : 260) });
    const cv = document.getElementById('battle') as HTMLCanvasElement;
    Object.defineProperty(cv, 'clientWidth', { get: () => 276 });
    Object.defineProperty(cv, 'clientHeight', { get: () => 276 });
    const info = document.getElementById('binfo')!;
    f.battle.binfo(foe.name + ': HP 8/8');
    f.battle.renderBattle();
    f.battle.renderBattle(); // другий кадр правила не дублює
    expect(box.className).toBe(classes);
    expect(info.textContent).toMatch(moved ? /^Тенета 3 × 3 [^.]*AP\. \S+ \S+: HP 8\/8$/ : /^\S+ \S+: HP 8\/8$/);
    f.battle.binfo('Оберіть ціль'); // інша підказка — без правила
    f.battle.renderBattle();
    expect(info.textContent).toBe('Оберіть ціль');
  });
});
