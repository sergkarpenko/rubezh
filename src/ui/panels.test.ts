// @vitest-environment jsdom
// пR.2: юніт-тести панелей стану і топбара (src/ui/panels.ts, ADR-0037).
// hpColor перенесено з main.test.ts без ослаблення тверджень; тут же —
// гілки рендерів (геосцена, сканери, винищувач, фінанси, ростер, кампанія).
// DOM-флоу застосунку лишається у main.ui.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CALLSIGNS } from '../core/career';
import { advanceTime, detectedProbes, geoClock, missionTargets, type GeoEvent } from '../core/geo';
import { FIGHTER_MAX_HP, startIntercept } from '../core/intercept';
import { campaignTick, type DifficultyPreset } from '../core/campaign';
import { completeGate } from '../core/assault';
import { completeSeal, enterSecondGoal } from '../core/second-goal';
import { createParty, type Party } from '../core/save';
import { HEAVY_ARMOR_AP_PENALTY, OPTICS_ACCURACY_BONUS, equipWeapon } from '../core/workshop';
import { GRENADE_DAMAGE, GRENADE_RANGE, HEAL_AMOUNT, HIT_CHANCE_CAP } from '../core/combat';
import { initGeoMap, initPixelSprites } from '../render';
import { fighterLook, makeGeoFxAnim, makeGeoTrailAnim } from '../core/render-core';
import { ROSTER_AVATAR, ROSTER_WEAPON_W, createPanels, gateCell, gunModuleReady, hpColor, inAirCombat, type PanelsDeps } from './panels';
import { portraitCell, portraitKey } from './portrait';
import { regionRect } from './regions-panel';
import { DAY_FROM, TWILIGHT } from './daylight';
import { SNIPER_RIFLE } from '../core/weapons';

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
  // Мінімальна розмітка index.html: топбар, геосцена, ictx, колонка стану, перемога.
  document.body.innerHTML = `
    <span id="clock">—</span>
    <span id="threat">—</span>
    <div id="campaign-goal"></div>
    <span id="campaign-progress">—</span><span id="ng-plus" class="hidden"></span>
    <span id="money-chip"><span id="money">—</span> <span id="money-rate"></span></span>
    <span id="ready">—</span>
    <button id="btn-tick">+1 тік</button>
    <button id="btn-day">+1 доба</button>
    <button id="btn-event">До події</button>
    <button id="btn-hire">＋ Вербувати</button>
    <section id="geo-panel"><canvas id="geo" width="768" height="432"></canvas></section>
    <div id="ictx" class="hidden">
      <span><b id="ictx-target">—</b></span>
      <span><b id="ictx-status">—</b></span>
      <span><b id="ictx-fighter">—</b></span>
    </div>
    <div id="ops"></div>
    <div id="fighter"></div>
    <div id="roster"></div>
    <section id="campaign-victory" class="hidden"><div id="campaign-victory-scene"></div><p id="campaign-victory-text"></p><span id="campaign-score">—</span><div id="campaign-score-lines"></div><p id="campaign-first-score" class="hidden"></p><button id="btn-ng-plus" class="hidden" disabled></button><button id="btn-hold-city" class="hidden" disabled></button><button id="btn-betrayal" class="hidden" disabled></button><button id="btn-siege" class="hidden" disabled></button><div id="campaign-siege-bar" class="hidden"></div><button id="btn-continue"></button></section>
    <section id="campaign-defeat" class="hidden"><div id="campaign-defeat-scene"></div><p id="campaign-defeat-text"></p><span id="campaign-defeat-score">—</span><div id="campaign-defeat-lines"></div><p id="campaign-defeat-held" class="hidden"></p></section>`;
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
  proto.getContext = () => noopCtx;
}

interface Fixture {
  party: Party;
  deps: PanelsDeps;
  panels: ReturnType<typeof createPanels>;
}

function makeFixture(over: Partial<PanelsDeps> = {}): Fixture {
  const party = createParty(42);
  const deps: PanelsDeps = {
    getParty: () => party,
    inBattle: () => false,
    isGameOver: () => false,
    journal: vi.fn(),
    renderAll: vi.fn(),
    openProfile: vi.fn(),
    launchMission: vi.fn(),
    launchGate: vi.fn(),
    launchSeal: vi.fn(),
    launchHeart: vi.fn(),
    launchSortie: vi.fn(),
    launchFinale: vi.fn(),
    launchIncident: vi.fn(),
    launchRite: vi.fn(),
    launchRitual: vi.fn(),
    launchStorm: vi.fn(),
    launchLastStand: vi.fn(),
    drainGeo: vi.fn(),
    drainEcon: vi.fn(),
    activeGeoAnim: () => null,
    geoAnimNow: () => 0,
    victoryDismissed: () => false,
    ambient: { paintGeo: vi.fn() }, // П14.8: ambient no-op (гейти в модулі)
    ...over,
  };
  return { party, deps, panels: createPanels(deps) };
}

// Детерміновано (сід 42): тікати до першого виявленого НЛО у заданому стані.
function tickUntil(party: Party, pred: () => boolean, limit = 3000): boolean {
  for (let i = 0; i < limit && !pred(); i++) advanceTime(party.geo, 1);
  return pred();
}

beforeEach(() => {
  setupDom();
  initPixelSprites((w, h) => ({
    width: w,
    height: h,
    getContext: () => noopCtx,
  }));
});

describe('hpColor: колір HP (перенесено з main.test.ts)', () => {
  it('повне HP — зелений, понад половину — жовтий', () => {
    expect(hpColor(10, 10)).toBe('rgb(var(--ok-74))');
    expect(hpColor(9, 10)).toBe('rgb(var(--gold-78a))');
  });

  it('рівно половина і нижче — червоний (строга межа > maxHp/2)', () => {
    expect(hpColor(5, 10)).toBe('rgb(var(--bad-79))');
    expect(hpColor(1, 10)).toBe('rgb(var(--bad-79))');
  });
});

describe('renderGeo: годинник, кнопки часу, анімаційний шар', () => {
  it('годинник оновлено, кнопки часу активні; drainGeo викликано', () => {
    const f = makeFixture();
    f.panels.renderGeo();
    expect(f.deps.drainGeo).toHaveBeenCalled();
    expect(document.getElementById('clock')!.textContent).toBe(geoClock(f.party.geo));
    expect((document.getElementById('btn-tick') as HTMLButtonElement).disabled).toBe(false);
    expect((document.getElementById('btn-day') as HTMLButtonElement).disabled).toBe(false);
  });

  it('у бою і при банкрутстві кнопки часу вимкнені; активна анімація геосцени читається', () => {
    const f = makeFixture({ inBattle: () => true, isGameOver: () => true, activeGeoAnim: vi.fn(() => null) });
    f.panels.renderGeo();
    expect((document.getElementById('btn-tick') as HTMLButtonElement).disabled).toBe(true);
    expect((document.getElementById('btn-day') as HTMLButtonElement).disabled).toBe(true);
    expect((document.getElementById('btn-event') as HTMLButtonElement).disabled).toBe(true); // Т.43
    expect(f.deps.activeGeoAnim).toHaveBeenCalled();
  });
});

describe('п42.5 (Т.421, ADR-0281): вогні міста й межі районів, що «дихають»', () => {
  it('вогні — між картиною і межами з силою дня; «дихає» лише район з довірою < 70, що не вийшов', () => {
    const paintGeoLights = vi.fn();
    const paintRegionBreath = vi.fn();
    const f = makeFixture({ ambient: { paintGeo: vi.fn(), paintGeoLights, paintRegionBreath } });
    f.party.campaign.regions.west.trust = 69;
    f.party.campaign.regions.east.trust = 70;
    f.party.campaign.regions.south.trust = 20;
    f.party.campaign.regions.south.out = true;
    f.panels.renderGeo();
    expect(paintGeoLights).toHaveBeenCalledTimes(1);
    const scene = paintGeoLights.mock.calls[0]![1] as { cw: number; ch: number; day: number };
    expect(scene.day).toBe(0); // старт партії — ніч
    expect(scene.cw).toBeGreaterThan(0);
    const edges = paintRegionBreath.mock.calls[0]![2] as { x0: number; color: string }[];
    expect(edges.length).toBe(1);
    expect(edges[0]).toMatchObject(regionRect('west'));
    // порядок: вогні — до межі (під пунктиром і значками)
    expect(paintGeoLights.mock.invocationCallOrder[0]!).toBeLessThan(paintRegionBreath.mock.invocationCallOrder[0]!);
  });

  it('удень: сила дня передається вогням (вони гаснуть), і плівки поверх мапи немає (Т.702, ADR-0344)', () => {
    const log: string[] = [];
    const rec = new Proxy(
      {},
      {
        get: (_t, p) => (p === 'canvas' ? undefined : () => ''),
        set: (_t, p, v) => {
          log.push(String(p) + '=' + String(v));
          return true;
        },
      }
    ) as unknown as CanvasRenderingContext2D;
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
    proto.getContext = () => rec;
    try {
      const paintGeoLights = vi.fn(() => log.push('lights'));
      const f = makeFixture({ ambient: { paintGeo: vi.fn(), paintGeoLights } });
      f.party.geo.minute = DAY_FROM + TWILIGHT / 2; // світанок: сила дня 0,5
      f.panels.renderGeo();
      expect((paintGeoLights.mock.calls[0] as unknown[])[1]).toMatchObject({ day: 0.5 });
      expect(log).toContain('lights');
      expect(log.filter((l) => l.startsWith('globalCompositeOperation='))).toEqual([]);
    } finally {
      proto.getContext = () => noopCtx;
    }
  });

  it('#1050: перехоплювач у погоні між тіками — носом за останнім рухом; на старті кадру в черзі — за його першим відрізком', () => {
    const rot: unknown[] = [];
    const rec = new Proxy(
      {},
      {
        get: (_t, p) => (p === 'canvas' ? undefined : p === 'rotate' ? (a: number) => rot.push(a) : () => ''),
        set: () => true,
      }
    ) as unknown as CanvasRenderingContext2D;
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D };
    proto.getContext = () => rec;
    try {
      const f = makeFixture();
      const fighter = f.party.intercept.fighters[0];
      fighter.status = 'погоня';
      fighter.pos = { x: 6, y: 5 };
      f.party.geo.log.push({ type: 'intercept_move', from: { x: 5, y: 5 }, to: { x: 6, y: 5 } } as unknown as GeoEvent);
      f.panels.renderGeo();
      expect(rot).toHaveLength(1);
      expect(rot[0]).toBeCloseTo(Math.PI / 2); // праворуч
      rot.length = 0;
      const fly = makeGeoTrailAnim(
        [
          { x: 6, y: 5 },
          { x: 6, y: 6 },
          { x: 7, y: 6 },
        ],
        { fighter: fighter.id, from: { x: 6, y: 5 } }
      );
      const g = makeFixture({ queuedGeoAnims: () => [makeGeoFxAnim('downed', { x: 0, y: 0 }), fly] });
      Object.assign(g.party.intercept.fighters[0], { status: 'погоня', pos: { x: 7, y: 6 } });
      g.party.geo.log.push({ type: 'intercept_move', from: { x: 6, y: 6 }, to: { x: 7, y: 6 } } as unknown as GeoEvent);
      g.panels.renderGeo();
      expect(rot).toHaveLength(1);
      expect(rot[0]).toBeCloseTo(Math.PI); // униз — перший відрізок кадру, не останній рух журналу
    } finally {
      proto.getContext = () => noopCtx;
    }
  });

  it('довіра всіх районів ≥ 70 — порожній перелік; моки без нових методів не падають', () => {
    const paintRegionBreath = vi.fn();
    const f = makeFixture({ ambient: { paintGeo: vi.fn(), paintRegionBreath } });
    for (const id of ['west', 'north', 'east', 'south'] as const) f.party.campaign.regions[id].trust = 80;
    f.panels.renderGeo();
    expect(paintRegionBreath.mock.calls[0]![2]).toEqual([]);
    expect(() => makeFixture().panels.renderGeo()).not.toThrow();
  });
});

describe('Т.16: повітряний бій заморожує час геосцени', () => {
  it('перехоплювач у бою — кнопки часу вимкнені; у погоні й на базі — активні', () => {
    const f = makeFixture();
    const fighter = f.party.intercept.fighters[0];
    const buttons = (): boolean[] => ['btn-tick', 'btn-day'].map((id) => (document.getElementById(id) as HTMLButtonElement).disabled);
    fighter.status = 'бій';
    expect(inAirCombat(f.party)).toBe(true);
    f.panels.renderGeo();
    expect(buttons()).toEqual([true, true]);
    for (const status of ['погоня', 'ремонт', 'на базі'] as const) {
      fighter.status = status;
      expect(inAirCombat(f.party)).toBe(false);
      f.panels.renderGeo();
      expect(buttons(), status).toEqual([false, false]);
    }
  });
});

describe('renderOperations: сканери НЛО', () => {
  it('нічого не виявлено — підказка рухати час', () => {
    const f = makeFixture();
    f.panels.renderOperations();
    expect(document.getElementById('ops')!.textContent).toContain('Операцій немає');
  });

  it('виявлений НЛО у повітрі — кнопка перехоплення; клік стартує погоню (ядро) і renderAll', () => {
    const f = makeFixture();
    expect(tickUntil(f.party, () => detectedProbes(f.party.geo).some((u) => u.status === 'летить'))).toBe(true);
    f.panels.renderOperations();
    const ib = document.querySelector('button.intercept') as HTMLButtonElement;
    expect(ib).not.toBeNull();
    ib.click();
    expect(f.party.intercept.fighters[0].status).toBe('погоня');
    expect(f.deps.renderAll).toHaveBeenCalled();
  });

  it('пошкоджений винищувач — перехоплення недоступне (підказка про ремонт)', () => {
    const f = makeFixture();
    expect(tickUntil(f.party, () => detectedProbes(f.party.geo).some((u) => u.status === 'летить'))).toBe(true);
    f.party.intercept.fighters[0].hp = 2;
    f.panels.renderOperations();
    const ib = document.querySelector('button.intercept') as HTMLButtonElement;
    expect(ib.disabled).toBe(true);
    expect(ib.title).toContain('пошкоджений');
  });

  it('приземлений НЛО — кнопка місії; без боєготових — вимкнена з причиною', () => {
    const f = makeFixture();
    expect(tickUntil(f.party, () => missionTargets(f.party.geo).length > 0)).toBe(true);
    f.panels.renderOperations();
    const btn = document.querySelector('button.mission') as HTMLButtonElement;
    expect(btn).not.toBeNull();
    expect(btn.disabled).toBe(false);
    for (const s of f.party.roster.soldiers) f.party.roster.hospital[s.id] = 3; // усі в лікарні — нікого в бій
    f.panels.renderOperations();
    const btn2 = document.querySelector('button.mission') as HTMLButtonElement;
    expect(btn2.disabled).toBe(true);
    expect(btn2.title).toContain('Усі оперативники поранені');
    btn2.onclick = null;
  });

  it('Т.24: останній загін без грошей на вербування — рядок-попередження, кнопка активна', () => {
    const f = makeFixture();
    expect(tickUntil(f.party, () => missionTargets(f.party.geo).length > 0)).toBe(true);
    f.panels.renderOperations();
    expect(document.querySelector('.mission-warn')).toBeNull(); // старт: 300 кредитів — запас є
    f.party.econ.money = 79; // «норма»: вербування 100, з бонусом «Нетрі» (п23.2) — 80
    f.panels.renderOperations();
    expect(f.party.roster.soldiers.length).toBeGreaterThan(3);
    expect(document.querySelector('.mission-warn')).toBeNull(); // боєготових більше за загін (3) — резерв є
    for (const s of f.party.roster.soldiers.slice(3)) f.party.roster.hospital[s.id] = 3; // боєготових троє — увесь загін іде в бій
    f.panels.renderOperations();
    const warn = document.querySelector('.op .mission-warn');
    expect(warn!.textContent).toBe('⚠ Останній загін, а на вербування бракує (79 з 80): загине — банкрутство.');
    const btn = document.querySelector('button.mission') as HTMLButtonElement;
    expect(btn.disabled).toBe(false); // запуск лишається в один клік
    btn.click();
    expect(f.deps.launchMission).toHaveBeenCalledTimes(1);
    f.party.econ.money = 80; // на вербування вистачає — без попередження
    f.panels.renderOperations();
    expect(document.querySelector('.mission-warn')).toBeNull();
    f.party.econ.money = 0;
    for (const s of f.party.roster.soldiers) f.party.roster.hospital[s.id] = 3; // кнопка вимкнена — рядка нема
    f.panels.renderOperations();
    expect(document.querySelector('.mission-warn')).toBeNull();
  });

  it('кнопка місії веде до launchMission (застосунок)', () => {
    const f = makeFixture();
    expect(tickUntil(f.party, () => missionTargets(f.party.geo).length > 0)).toBe(true);
    f.panels.renderOperations();
    (document.querySelector('button.mission') as HTMLButtonElement).click();
    expect(f.deps.launchMission).toHaveBeenCalledWith(f.party.geo.probes.find((u) => u.id !== undefined)!.id);
  });
});

// п28.3 (кандидат 268 (в)): сигнал вкладки «Мапа» на дотику рахує й місії інцидентів — за тією ж умовою, що вмикає
// їхню кнопку в «Операціях» (є боєготові)
describe('п28.3: nodeActions — місії інцидентів', () => {
  it('інцидент +1 за кожен; без боєготових — не рахується', () => {
    const f = makeFixture();
    const before = f.panels.nodeActions();
    f.party.campaign.incidents.list = [
      { id: 'incident1', type: 'порятунок', region: 'south', pos: { x: 8, y: 7 }, spawnedAt: 0, expiresAt: 720 },
      { id: 'incident2', type: 'якір', region: 'east', pos: { x: 12, y: 3 }, spawnedAt: 0, expiresAt: 720 },
    ];
    expect(f.panels.nodeActions()).toBe(before + 2);
    for (const s of f.party.roster.soldiers) f.party.roster.hospital[s.id] = 5;
    expect(f.panels.nodeActions()).toBe(0);
  });
});

// п27.4 (ADR-0223): друга мета — рядки печатей і «Серця» в панелі зондів
describe('п27.4: renderOperations — печаті районів і «Серце Розриву»', () => {
  it('після «Грати далі» — чотири печаті над зондами, без Брами; закрита й на паузі — зникають; потім «Серце»', () => {
    const f = makeFixture();
    f.party.research.completed.push('gate-key');
    completeGate(f.party, 'перемога');
    f.panels.renderOperations();
    expect(document.querySelector('[id^="btn-seal-"]')).toBeNull();
    const before = f.panels.nodeActions();
    enterSecondGoal(f.party);
    f.panels.renderOperations();
    expect(document.getElementById('btn-gate')).toBeNull();
    const ids = Array.from(document.querySelectorAll('#ops button')).map((b) => b.id);
    expect(ids).toEqual(['btn-seal-west', 'btn-seal-north', 'btn-seal-east', 'btn-seal-south']);
    const b = document.getElementById('btn-seal-east') as HTMLButtonElement;
    expect(b.textContent).toBe('▶ Закрити печать: Промзона');
    b.click();
    expect(f.deps.launchSeal).toHaveBeenCalledWith('east');
    expect(f.panels.nodeActions()).toBe(before + 4);
    completeSeal(f.party, 'west', 'перемога');
    completeSeal(f.party, 'north', 'поразка');
    f.panels.renderOperations();
    expect(Array.from(document.querySelectorAll('#ops button')).map((x) => x.id)).toEqual(['btn-seal-east', 'btn-seal-south']);
    completeSeal(f.party, 'east', 'перемога');
    completeSeal(f.party, 'south', 'перемога');
    f.party.geo.minute += 1440;
    completeSeal(f.party, 'north', 'перемога');
    campaignTick({ geo: f.party.geo, roster: f.party.roster, econ: f.party.econ }, f.party.campaign);
    f.panels.renderOperations();
    const h = document.getElementById('btn-heart') as HTMLButtonElement;
    expect(h.textContent).toBe('▶ Атакувати Серце Розриву');
    expect(document.getElementById('ops')!.firstElementChild!.textContent).toContain('Серце Розриву');
    h.click();
    expect(f.deps.launchHeart).toHaveBeenCalledTimes(1);
    for (const s of f.party.roster.soldiers) f.party.roster.hospital[s.id] = 5;
    f.panels.renderOperations();
    expect((document.getElementById('btn-heart') as HTMLButtonElement).disabled).toBe(true);
  });
});

// п18.4 (ADR-0156; рішення власника «А. Мінімум»): рядок фіналу «Брама Розриву» в панелі зондів
describe('п18.4: renderOperations — рядок «Брама Розриву»', () => {
  it('до «Ключа брами» рядка немає; після — кнопка над зондами, клік — launchGate; nodeActions +1', () => {
    const f = makeFixture();
    f.panels.renderOperations();
    expect(document.getElementById('btn-gate')).toBeNull();
    const before = f.panels.nodeActions();
    f.party.research.completed.push('gate-key');
    f.panels.renderOperations();
    const box = document.getElementById('ops')!;
    expect(box.textContent).not.toContain('Операцій немає'); // рядок брами замість підказки
    expect(box.firstElementChild!.textContent).toContain('Брама Розриву');
    const b = document.getElementById('btn-gate') as HTMLButtonElement;
    expect(b.textContent).toBe('▶ Атакувати Браму Розриву');
    expect(b.disabled).toBe(false);
    b.click();
    expect(f.deps.launchGate).toHaveBeenCalledTimes(1);
    expect(f.panels.nodeActions()).toBe(before + 1);
    // і з виявленими зондами — брама першим рядком
    expect(tickUntil(f.party, () => detectedProbes(f.party.geo).length > 0)).toBe(true);
    f.panels.renderOperations();
    expect(box.firstElementChild!.querySelector('#btn-gate')).not.toBeNull();
    expect(box.children.length).toBe(1 + detectedProbes(f.party.geo).length);
  });

  it('без боєготових — вимкнена з причиною (і без дії на вкладці); пауза після поразки — рядка немає', () => {
    const f = makeFixture();
    f.party.research.completed.push('gate-key');
    for (const s of f.party.roster.soldiers) f.party.roster.hospital[s.id] = 3;
    f.panels.renderOperations();
    const b = document.getElementById('btn-gate') as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.title).toContain('Немає боєготових');
    expect(f.panels.nodeActions()).toBe(0);
    f.party.campaign.gateReadyAt = f.party.geo.minute + 1440;
    f.panels.renderOperations();
    expect(document.getElementById('btn-gate')).toBeNull();
    expect(document.getElementById('ops')!.textContent).toContain('Операцій немає');
  });

  it('у бою і після кінця гри — вимкнена', () => {
    for (const over of [{ inBattle: () => true }, { isGameOver: () => true }]) {
      const f = makeFixture(over);
      f.party.research.completed.push('gate-key');
      f.panels.renderOperations();
      expect((document.getElementById('btn-gate') as HTMLButtonElement).disabled).toBe(true);
    }
  });
});

describe('Т.7: nodeActions — дії, що чекають на вкладці «Вузол» (сигнал вкладки)', () => {
  it('нічого не виявлено — 0; зонд у повітрі і перехоплювач на базі — 1; погоня — 0', () => {
    const f = makeFixture();
    expect(f.panels.nodeActions()).toBe(0);
    expect(tickUntil(f.party, () => detectedProbes(f.party.geo).some((u) => u.status === 'летить'))).toBe(true);
    const flying = detectedProbes(f.party.geo).filter((u) => u.status === 'летить');
    expect(f.panels.nodeActions()).toBe(flying.length + missionTargets(f.party.geo).length);
    expect(f.panels.nodeActions()).toBeGreaterThan(0);
    startIntercept(f.party.intercept, f.party.geo, flying[0]!.id);
    expect(f.panels.nodeActions()).toBe(missionTargets(f.party.geo).length); // перехоплювач у погоні — кнопки «Перехопити» нема
  });

  // п19.4: дистанції повітряного бою — у середній колонці «Перехоплювачі» (без вкладки), сигнал «Вузла» їх не рахує
  it('приземлений зонд — місія рахується; повітряний бій — не рахується (середня колонка, п19.4)', () => {
    const f = makeFixture();
    expect(tickUntil(f.party, () => missionTargets(f.party.geo).length > 0)).toBe(true);
    const base = f.panels.nodeActions();
    expect(base).toBeGreaterThanOrEqual(missionTargets(f.party.geo).length);
    f.party.intercept.fighters[0].status = 'бій';
    const flying = detectedProbes(f.party.geo).filter((u) => u.status === 'летить').length;
    expect(f.panels.nodeActions()).toBe(base - flying);
  });

  it('у тактичному бою і після банкрутства — 0 (колонка неактивна)', () => {
    for (const over of [{ inBattle: () => true }, { isGameOver: () => true }]) {
      const f = makeFixture(over);
      expect(tickUntil(f.party, () => missionTargets(f.party.geo).length > 0)).toBe(true);
      expect(f.panels.nodeActions()).toBe(0);
    }
  });
});

// п19.4: кнопка модуля — у середній колонці «Перехоплювачі», сигнал вкладки «Вузол» її не рахує
describe('Т.80: гарматний модуль на складі — gunModuleReady (з п19.4 — поза сигналом «Вузла»)', () => {
  it('модуль на складі, не встановлено, перехоплювач на базі — готовий; nodeActions — 0', () => {
    const f = makeFixture();
    expect(f.panels.nodeActions()).toBe(0);
    f.party.workshop.store['gun-module'] = 1;
    expect(gunModuleReady(f.party)).toBe(true);
    expect(f.panels.nodeActions()).toBe(0);
    f.party.intercept.fighters[0].status = 'ремонт';
    expect(gunModuleReady(f.party)).toBe(false); // не «на базі» — кнопка неактивна
    expect(f.panels.nodeActions()).toBe(0);
    f.party.intercept.fighters[0].status = 'на базі';
    f.party.intercept.fighters[0].gunModule = true; // уже встановлено (другий на складі не ставиться)
    expect(gunModuleReady(f.party)).toBe(false);
    expect(f.panels.nodeActions()).toBe(0);
    f.party.intercept.fighters[0].gunModule = false;
    f.party.workshop.store['gun-module'] = 0;
    expect(gunModuleReady(f.party)).toBe(false);
  });

  it('у тактичному бою і після банкрутства — 0, хоч модуль і чекає', () => {
    for (const over of [{ inBattle: () => true }, { isGameOver: () => true }]) {
      const f = makeFixture(over);
      f.party.workshop.store['gun-module'] = 1;
      expect(f.panels.nodeActions()).toBe(0);
    }
  });
});

describe('renderFinances: чип балансу і кнопка найму', () => {
  it('п42.2 (ADR-0281, Ф-А): баланс і «+N/д» у чипі шапки, премії — у підказці чипа; найм доступний', () => {
    const f = makeFixture();
    f.party.econ.money = 300;
    f.panels.renderFinances();
    expect(document.getElementById('money')!.textContent).toBe('300');
    expect(document.getElementById('money-rate')!.textContent).toBe('+75/д');
    expect(document.getElementById('money-chip')!.title).toBe('Дотація 75/добу · премії за місію 110/170');
    expect((document.getElementById('btn-hire') as HTMLButtonElement).disabled).toBe(false);
  });

  it('Т.7: ставки і ціна вербування — з ядра за пресетом партії, не з розмітки', () => {
    const f = makeFixture();
    f.panels.renderFinances();
    expect(document.getElementById('money-chip')!.title).toBe('Дотація 75/добу · премії за місію 110/170');
    expect(document.getElementById('btn-hire')!.textContent).toBe('＋ Вербувати · 80'); // п23.2: бонус «Нетрі» ×0,8
    expect(document.querySelector('#btn-hire > span[aria-hidden="true"]')!.textContent).toBe('＋ '); // аудит PR #796
    f.party.campaign.preset = 'легкий';
    f.panels.renderFinances();
    expect(document.getElementById('money-rate')!.textContent).toBe('+90/д');
    expect(document.getElementById('money-chip')!.title).toBe('Дотація 90/добу · премії за місію 132/204');
    expect(document.getElementById('btn-hire')!.textContent).toBe('＋ Вербувати · 96');
    f.party.campaign.regions.south.trust = 74; // нижче порога бонусу — ціна пресета
    f.panels.renderFinances();
    expect(document.getElementById('btn-hire')!.textContent).toBe('＋ Вербувати · 120');
  });

  // п20.3: гейт аудиту PR #521 (ставка — з поточної Σ довір) раніше тримав флоу економіки `main.ui.test.ts`
  // на сіді 42; на сіді 7 у добу 1 довіра повна — неповну довіру ставимо тут напряму.
  it('п19.2: ставка дотації — з поточної Σ довір регіонів (370 з 400 — 69/добу)', () => {
    const f = makeFixture();
    f.party.campaign.regions.east.trust = 70;
    f.panels.renderFinances();
    expect(document.getElementById('money-rate')!.textContent).toBe('+69/д');
  });

  it('мало грошей — найм вимкнений з причиною; банкрутство — БАНКРУТ', () => {
    const f = makeFixture({ isGameOver: () => true });
    f.party.econ.money = 50;
    f.panels.renderFinances();
    expect((document.getElementById('btn-hire') as HTMLButtonElement).disabled).toBe(true);
    expect(document.getElementById('money')!.textContent).toBe('БАНКРУТ');
    expect(document.getElementById('money-rate')!.textContent).toBe(''); // банкрут — без «+N/д»
  });
});

describe('renderInterceptCtx: контекст-стрічка повітряного бою (П7.5)', () => {
  it('на базі — стрічка прихована', () => {
    const f = makeFixture();
    f.panels.renderInterceptCtx();
    expect(document.getElementById('ictx')!.classList.contains('hidden')).toBe(true);
  });

  it('погоня — ціль і статус, без «Раунд» і «Зонд» (п62.4); бій — на полі перехоплення, стрічку сховано (п62.2)', () => {
    const f = makeFixture();
    expect(tickUntil(f.party, () => detectedProbes(f.party.geo).some((u) => u.status === 'летить'))).toBe(true);
    const probe = detectedProbes(f.party.geo).find((u) => u.status === 'летить')!;
    startIntercept(f.party.intercept, f.party.geo, probe.id);
    f.panels.renderInterceptCtx();
    expect(document.getElementById('ictx')!.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('ictx-target')!.textContent).toBe('№' + probe.id.replace('probe', ''));
    // штучний стан «бій» (гілка раунду і HP) — відображення, ядро не викликаємо
    f.party.intercept.fighters[0].status = 'бій';
    f.party.intercept.activeProbeId = probe.id;
    f.party.intercept.round = 3;
    f.party.intercept.probeHp[probe.id] = 5;
    f.panels.renderInterceptCtx();
    expect(document.getElementById('ictx')!.classList.contains('hidden')).toBe(true);
  });

  it('п62.2: поле перехоплення з результатом бою відкрите — стрічки погоні не видно, час стоїть', () => {
    const f = makeFixture({ airFieldOpen: () => true });
    expect(tickUntil(f.party, () => detectedProbes(f.party.geo).some((u) => u.status === 'летить'))).toBe(true);
    startIntercept(f.party.intercept, f.party.geo, detectedProbes(f.party.geo).find((u) => u.status === 'летить')!.id);
    f.panels.renderInterceptCtx();
    expect(document.getElementById('ictx')!.classList.contains('hidden')).toBe(true);
    f.panels.renderGeo();
    expect((document.getElementById('btn-tick') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('renderFighter: панель винищувача (П7.4)', () => {
  // п59.3 (Т.582, ADR-0314 п. 1, 4, 8, 17): пілот у картці «Ангара» і «Бронеплити» — та сама кнопка, що в модуля
  it('п59.3: пілот — позивний, зірки, «збито N / M» і смуга; на «Легенді» — «збито N»', () => {
    const f = makeFixture();
    const p = f.party.intercept.fighters[0].pilot;
    p.downed = 5;
    f.panels.renderFighter();
    const box = document.getElementById('fc-pilot-1')!;
    expect(box.querySelector('.fc-call')!.textContent).toBe('«' + p.callsign + '» ★☆☆');
    expect(box.querySelector('.fc-rank')!.textContent).toBe('Пілот · збито 5 / 8');
    expect((box.querySelector('.fc-xp > i') as HTMLElement).style.width).toBe('40%');
    p.downed = 17;
    f.panels.renderFighter();
    expect(document.querySelector('#fc-pilot-1 .fc-rank')!.textContent).toBe('Легенда · збито 17');
    expect(document.querySelector('#fc-pilot-1 .fc-stars')!.getAttribute('aria-label')).toBe('Легенда');
  });

  it('п59.3: бюст пілота — клітинка атласа за позивним поверх шолома; позивний поза пулом — лише шолом', () => {
    const f = makeFixture();
    const p = f.party.intercept.fighters[0].pilot;
    p.callsign = CALLSIGNS[CALLSIGNS.length - 2]; // п'ятий пілот — клітинка 4
    f.panels.renderFighter();
    const bust = document.querySelector('#fc-pilot-1 .fc-bust')!;
    expect(bust.getAttribute('data-face')).toBe('4');
    expect(bust.querySelector('svg')).not.toBeNull();
    const img = bust.querySelector('i') as HTMLElement;
    expect(img.style.backgroundImage).toContain('pilot-portraits');
    expect(img.style.backgroundPosition).toBe('-112px 0px');
    p.callsign = CALLSIGNS[0];
    f.panels.renderFighter();
    expect(document.querySelector('#fc-pilot-1 .fc-bust i')).toBeNull();
    expect(document.querySelector('#fc-pilot-1 .fc-bust')!.hasAttribute('data-face')).toBe(false);
  });

  it('п59.3: бронеплити на складі — «Плити» ставить їх (+2 HP, шість поділок), «Зняти плити» — назад, HP не більше 4', () => {
    const f = makeFixture();
    f.party.workshop.store['armor-plates'] = 1;
    f.panels.renderFighter();
    const b = document.getElementById('btn-plates-install') as HTMLButtonElement;
    expect(b.classList.contains('on')).toBe(false); // п59.3: значок-кнопка, підпис — у aria-label
    expect(b.getAttribute('aria-label')).toBe('Встановити бронеплити (+2 HP)');
    b.click();
    const ft = f.party.intercept.fighters[0];
    expect(ft.armorPlates).toBe(true);
    expect(ft.hp).toBe(FIGHTER_MAX_HP + 2);
    f.panels.renderFighter();
    expect(document.querySelectorAll('#fighter-card-1 .fc-hp s.on')).toHaveLength(FIGHTER_MAX_HP + 2);
    expect(document.querySelectorAll('#fighter-card-1 .fc-hp s.pl')).toHaveLength(2);
    expect(document.getElementById('btn-plates-remove')!.getAttribute('aria-label')).toBe('Зняти плити');
    (document.getElementById('btn-plates-remove') as HTMLButtonElement).click();
    expect(ft.armorPlates).toBeUndefined();
    expect(ft.hp).toBe(FIGHTER_MAX_HP);
    expect(f.party.workshop.store['armor-plates']).toBe(1);
  });

  it('п59.3 (ADR-0315): пошкоджена машина — «Плити» неактивна з причиною «спершу ремонт»', () => {
    const f = makeFixture();
    f.party.workshop.store['armor-plates'] = 1;
    f.party.intercept.fighters[0].hp = 2;
    f.panels.renderFighter();
    const b = document.getElementById('btn-plates-install') as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.title).toContain('спершу ремонт');
    // з плитами — «Зняти плити» так само неактивна
    f.party.workshop.store['armor-plates'] = 0;
    Object.assign(f.party.intercept.fighters[0], { armorPlates: true, hp: 3 });
    f.panels.renderFighter();
    const r = document.getElementById('btn-plates-remove') as HTMLButtonElement;
    expect(r.disabled).toBe(true);
    expect(r.title).toContain('спершу ремонт');
    expect(document.querySelector('#fighter-card-1 .btn-why')).toBeNull(); // причина — підказкою, без рядка
  });

  it('п67.3 (ADR-0329): слот «система» — «Форсаж» ставиться й на пошкодженій машині, щогла поруч — вимкнена «зніміть …»', () => {
    const f = makeFixture();
    f.party.workshop.store['sensor-mast'] = 1;
    f.party.workshop.store.afterburner = 1;
    const ft = f.party.intercept.fighters[0];
    ft.hp = 2; // друга картка п. 5: модуль слота міняється й на пошкодженій машині, HP не змінюється
    f.panels.renderFighter();
    // машина у «Шпилях» (вузол), слот вільний, щогла на складі: щогла тут нічого не додає — рядок під значками
    expect(document.querySelector('#fighter-card-1 .btn-why')!.textContent).toBe('Тут щогла нічого не додає: ангар у зоні радара');
    const ab = document.getElementById('btn-afterburner-install') as HTMLButtonElement;
    expect(ab.disabled).toBe(false);
    expect(ab.getAttribute('aria-label')).toBe('Поставити модуль «Форсаж»');
    expect(ab.title).toContain('погоня: 3 клітинки за тік замість 2');
    ab.click();
    expect(ft.system).toBe('afterburner');
    expect(ft.hp).toBe(2);
    f.panels.renderFighter();
    const mast = document.getElementById('btn-mast-install') as HTMLButtonElement;
    expect(mast.disabled).toBe(true);
    expect(mast.title).toBe('Зніміть «Форсаж», щоб поставити «Сенсорну щоглу»');
    expect(document.getElementById('btn-afterburner-remove')!.getAttribute('aria-label')).toBe('Зняти модуль «Форсаж»');
    expect(document.querySelector('#fighter-card-1 .btn-why')).toBeNull(); // слот зайнятий — рядка про щоглу немає
    (document.getElementById('btn-afterburner-remove') as HTMLButtonElement).click();
    expect(ft.system).toBeUndefined();
    expect(f.party.workshop.store.afterburner).toBe(1);
  });

  it('п67.3: щогла в західному ангарі додає огляд — без рядка «нічого не додає»', () => {
    const f = makeFixture();
    f.party.workshop.store['sensor-mast'] = 1;
    f.party.intercept.fighters[0].region = 'west';
    f.panels.renderFighter();
    expect(document.getElementById('btn-mast-install')).not.toBeNull();
    expect(document.querySelector('#fighter-card-1 .btn-why')).toBeNull();
  });

  // Т.78 (кандидат 21): гарматний модуль вручну — встановити / зняти, безкоштовно й одразу, лише «на базі»
  it('Т.78: модуля немає ні на складі, ні на перехоплювачі — ні кнопки, ні рядка', () => {
    const f = makeFixture();
    f.panels.renderFighter();
    expect(document.getElementById('btn-gun-install')).toBeNull();
    expect(document.getElementById('btn-gun-remove')).toBeNull();
    expect(document.getElementById('gun-module-state')).toBeNull();
  });

  it('Т.78: модуль на складі — «Встановити модуль (+2 пошк.)»; клік ставить його безкоштовно, склад −1, renderAll', () => {
    const f = makeFixture();
    f.party.workshop.store['gun-module'] = 1;
    const money = f.party.econ.money;
    f.panels.renderFighter();
    const b = document.getElementById('btn-gun-install') as HTMLButtonElement;
    // п39.2 (рішення власника «Як на макеті»): підпис — «Модуль», повний — у aria-label і підказці
    expect(b.classList.contains('on')).toBe(false); // п59.3: значок-кнопка, підпис — у aria-label
    expect(b.getAttribute('aria-label')).toBe('Встановити модуль (+2 пошк.)');
    expect(b.disabled).toBe(false);
    b.click();
    expect(f.party.intercept.fighters[0].gunModule).toBe(true);
    expect(f.party.workshop.store['gun-module']).toBe(0);
    expect(f.party.econ.money).toBe(money);
    expect(f.party.workshop.log.at(-1)?.type).toBe('gun_module_installed');
    expect(f.deps.journal).not.toHaveBeenCalled();
    expect(f.deps.renderAll).toHaveBeenCalled();
    f.panels.renderFighter();
    expect(document.getElementById('btn-gun-remove')!.classList.contains('on')).toBe(true); // п59.3: встановлений — підсвічений значок
    expect(document.getElementById('btn-gun-install')).toBeNull();
  });

  it('Т.78: модуль встановлено — «Зняти модуль» повертає його на склад', () => {
    const f = makeFixture();
    f.party.intercept.fighters[0].gunModule = true;
    f.panels.renderFighter();
    const b = document.getElementById('btn-gun-remove') as HTMLButtonElement;
    expect(b.getAttribute('aria-label')).toBe('Зняти модуль');
    expect(b.disabled).toBe(false);
    b.click();
    expect(f.party.intercept.fighters[0].gunModule).toBe(false);
    expect(f.party.workshop.store['gun-module']).toBe(1);
    expect(f.party.workshop.log.at(-1)?.type).toBe('gun_module_removed');
  });

  it('Т.78: перехоплювач не на базі (погоня, бій, ремонт) — кнопка неактивна з причиною рядком; модуль лишається', () => {
    for (const status of ['погоня', 'бій', 'ремонт'] as const) {
      const f = makeFixture();
      f.party.intercept.fighters[0].gunModule = true;
      f.party.intercept.fighters[0].status = status;
      f.party.intercept.fighters[0].repairTicksLeft = 3;
      f.panels.renderFighter();
      const b = document.getElementById('btn-gun-remove') as HTMLButtonElement;
      expect(b.disabled).toBe(true);
      expect(b.parentElement!.nextElementSibling?.textContent).toBe('Лише у вузлі «Рубіж»: перехоплювач зараз — ' + status);
      expect(document.getElementById('btn-gun-remove')).not.toBeNull(); // п59.3: значок модуля лишається
    }
  });

  it('Т.78: і бій, і банкрутство — причина «Партію програно»; на базі — title з ефектом і кількістю на складі', () => {
    const f = makeFixture({ inBattle: () => true, isGameOver: () => true });
    f.party.workshop.store['gun-module'] = 2;
    f.panels.renderFighter();
    expect((document.getElementById('btn-gun-install') as HTMLButtonElement).parentElement!.nextElementSibling?.textContent).toBe(
      'Партію програно'
    );
    const g = makeFixture();
    g.party.workshop.store['gun-module'] = 2;
    g.panels.renderFighter();
    expect((document.getElementById('btn-gun-install') as HTMLButtonElement).title).toBe(
      'Встановити модуль (+2 пошк.): +2 пошкодження за раунд повітряного бою · зі складу: 2'
    );
  });

  it('Т.78: у бою і після банкрутства — кнопка неактивна з причиною', () => {
    for (const [over, why] of [
      [{ inBattle: () => true }, 'Під час бою недоступно'],
      [{ isGameOver: () => true }, 'Партію програно'],
    ] as const) {
      const f = makeFixture(over);
      f.party.workshop.store['gun-module'] = 1;
      f.panels.renderFighter();
      const b = document.getElementById('btn-gun-install') as HTMLButtonElement;
      expect(b.disabled).toBe(true);
      expect(b.parentElement!.nextElementSibling?.textContent).toBe(why);
    }
  });

  it('боєготовий на базі — статус і повний HP', () => {
    const f = makeFixture();
    f.panels.renderFighter();
    expect(document.querySelector('#fighter .fc-state')!.textContent).toBe('боєготовий');
    expect(document.querySelector('#fighter .fc-hp')!.getAttribute('aria-label')).toBe('HP 4/4'); // п39.2: смуга HP
    expect(document.getElementById('btn-repair')).toBeNull();
  });

  it('пошкоджений на базі — кнопка ремонту; клік стартує ремонт (ядро) і renderAll', () => {
    const f = makeFixture();
    f.party.intercept.fighters[0].hp = 3;
    f.panels.renderFighter();
    const b = document.getElementById('btn-repair') as HTMLButtonElement;
    expect(b).not.toBeNull();
    expect(b.disabled).toBe(false);
    b.click();
    expect(f.party.intercept.fighters[0].status).toBe('ремонт');
    expect(f.deps.renderAll).toHaveBeenCalled();
  });

  it('Т.26: боєготових немає, після ремонту бракує на вербування — рядок-попередження, кнопка активна', () => {
    const f = makeFixture();
    f.party.intercept.fighters[0].hp = 0;
    f.party.econ.money = 129; // «норма»: ремонт 50 + вербування 100, з бонусом «Нетрі» (п23.2) — 80
    f.panels.renderFighter();
    expect(document.getElementById('repair-warn')).toBeNull(); // боєготові є — авторемонт не відкладається
    for (const s of f.party.roster.soldiers) f.party.roster.hospital[s.id] = 3;
    f.panels.renderFighter();
    const warn = document.querySelector('#fighter .mission-warn');
    expect(warn!.textContent).toBe('⚠ Ремонт не почався сам: боєготових немає, а після ремонту не лишиться на вербування (129 з 130).');
    const b = document.getElementById('btn-repair') as HTMLButtonElement;
    expect(b.disabled).toBe(false); // ручна оплата лишається в один клік
    f.party.econ.money = 130; // на ремонт і вербування вистачає — без попередження
    f.panels.renderFighter();
    expect(document.getElementById('repair-warn')).toBeNull();
    f.party.econ.money = 49; // кнопка вимкнена (на ремонт бракує) — рядка нема
    f.panels.renderFighter();
    expect(document.getElementById('repair-warn')).toBeNull();
    f.party.econ.money = 149;
    f.panels.renderFighter();
    (document.getElementById('btn-repair') as HTMLButtonElement).click();
    expect(f.party.intercept.fighters[0].status).toBe('ремонт');
    f.panels.renderFighter();
    expect(document.getElementById('repair-warn')).toBeNull();
  });

  it('ремонт — статус з тіками, кнопки дій нема', () => {
    const f = makeFixture();
    f.party.intercept.fighters[0].status = 'ремонт';
    f.party.intercept.fighters[0].repairTicksLeft = 2;
    f.panels.renderFighter();
    expect(document.querySelector('#fighter .fc-state')!.textContent).toBe('ремонт: 1 год'); // п39.2: 2 тіки × 30 хв
    expect(document.querySelectorAll('#fighter .fighter-card button').length).toBe(0); // п39.2: поза карткою — посилання в «Кузню»
  });

  it('п62.2: стан «бій» — дистанцій у картці немає (вони на полі перехоплення)', () => {
    const f = makeFixture({ inBattle: () => true });
    expect(tickUntil(f.party, () => detectedProbes(f.party.geo).length > 0)).toBe(true);
    const probe = detectedProbes(f.party.geo)[0]!;
    f.party.intercept.fighters[0].status = 'бій';
    f.party.intercept.activeProbeId = probe.id;
    f.party.intercept.probeHp[probe.id] = 7;
    f.party.intercept.round = 1;
    f.panels.renderFighter();
    expect(document.querySelectorAll('.intercept-range')).toHaveLength(0);
  });
});

describe('renderRoster: ростер і чип боєготових (ADR-0027)', () => {
  it('солдати з HP-кольором і лікарнею; чип у топбарі', () => {
    const f = makeFixture();
    f.party.roster.soldiers[0]!.hp = 4;
    f.party.roster.hospital[f.party.roster.soldiers[0]!.id] = 3;
    f.panels.renderRoster();
    expect(document.getElementById('ready')!.textContent).toBe('5/6');
    const box = document.getElementById('roster')!;
    expect(box.textContent).toContain('6 оперативників (5 боєготових)');
    expect(box.innerHTML).toContain('лікарня: 3 тіки');
    expect(box.innerHTML).toContain('rgb(var(--bad-79))'); // hpColor(4, 10) — поранений
  });

  // п34.2 (Т.351, ADR-0267 Т6; 217 (б)): броня оперативника — щит із числом у рядку HP (як у смузі бою)
  it('п34.2: броня > 0 — щит із числом і підписом «броня N»; без броні — щита немає', () => {
    const f = makeFixture();
    f.party.roster.soldiers[0]!.armor = 1;
    f.panels.renderRoster();
    const shields = [...document.querySelectorAll('#roster .s-stats .sq-armor')];
    expect(shields).toHaveLength(1);
    expect(shields[0]!.textContent).toBe('1');
    expect(shields[0]!.getAttribute('aria-label')).toBe('броня 1');
    expect(document.querySelector('#roster .s-stats')!.textContent).toMatch(/HP \d+\/\d+ 1/); // число броні — не впритул до HP
  });

  // п30.5 (ADR-0250; рішення власника «Як в ADR»): доктрина й клятва загону — рядок під лічильником
  it('п30.5: рядок доктрини й клятви з підказкою; без них — рядка немає', () => {
    const f = makeFixture();
    f.panels.renderRoster();
    expect(document.getElementById('roster-decisions')).toBeNull();
    f.party.campaign.doctrine = 'watch';
    f.party.campaign.allies = ['squad'];
    f.panels.renderRoster();
    const line = document.getElementById('roster-decisions')!;
    expect(line.textContent).toBe('Доктрина: «Дозор» I · Клятва загону');
    expect(line.title).toBe('Доктрина «Дозор»: снайпери й «Голка» +10 % точності\nКлятва загону: трофеї ×2 за ворога');
  });

  it('Т.129 (ADR-0118): у кожному рядку — аватар «шолом» кольору бійця, кліп із власним id', () => {
    const f = makeFixture();
    f.panels.renderRoster();
    const svgs = [...document.querySelectorAll('#roster .soldier > .s-face > .pt > svg.avatar')];
    expect(svgs.length).toBe(f.party.roster.soldiers.length);
    expect(svgs.map((s) => s.getAttribute('data-color'))).toEqual(f.party.roster.soldiers.map((s) => fighterLook(s.id).color));
    const clips = [...document.querySelectorAll('#roster clipPath')].map((c) => c.id);
    expect(new Set(clips).size).toBe(clips.length);
    // ADR-0364: у сітці — ті самі шоломи з іншими id; кожен шолом — зі своїм кліпом
    const helmets = [...document.querySelectorAll('#roster svg.avatar')];
    expect(helmets).toHaveLength(2 * svgs.length);
    expect(helmets.map((s) => s.querySelector('g')!.getAttribute('clip-path'))).toEqual(clips.map((id) => 'url(#' + id + ')'));
  });

  it('п21.4 (ADR-0178): у кожному рядку — мальований бюст поверх шолома, клітинка атласа — за id', () => {
    const f = makeFixture();
    f.panels.renderRoster();
    const pts = [...document.querySelectorAll<HTMLElement>('#roster .soldier > .s-face > .pt')];
    expect(pts.map((p) => p.dataset.portrait)).toEqual(f.party.roster.soldiers.map((s) => portraitKey(portraitCell(s.id)!)));
    expect(pts[0]!.style.width).toBe(ROSTER_AVATAR + 'px');
    expect(pts.map((p) => p.querySelector('svg.avatar')!.getAttribute('data-color'))).toEqual(
      f.party.roster.soldiers.map((s) => fighterLook(s.id).color)
    );
    expect(pts.every((p) => p.closest('.soldier')!.classList.contains('with-pt'))).toBe(true);
    expect(pts[0]!.querySelector('i')!.style.backgroundImage).toContain('portraits');
  });

  it("бюст — кнопка профілю: ім'я й позивний в aria-label, тап просить профіль цього бійця; біографії в рядку немає (ADR-0358 EARS 1, 3)", () => {
    const f = makeFixture();
    f.panels.renderRoster();
    const s = f.party.roster.soldiers[1]!;
    const career = f.party.roster.careers[s.id]!;
    const face = document.getElementById('btn-profile-' + s.id) as HTMLButtonElement;
    expect(face.getAttribute('aria-label')).toBe(s.name + ' «' + career.callsign + '»');
    expect(face.getAttribute('aria-haspopup')).toBe('dialog');
    const before = document.getElementById('roster')!.innerHTML;
    face.click();
    expect(f.deps.openProfile).toHaveBeenCalledExactlyOnceWith(s.id, face.id);
    expect(document.getElementById('roster')!.innerHTML).toBe(before);
    expect(before).not.toContain(career.bio);
  });

  it('п20.5 (ADR-0169; рішення власника «Б. + ростер «Загін»»): у третьому рядку — іконка зброї бійця', () => {
    const f = makeFixture();
    f.party.roster.soldiers[0]!.weapon = SNIPER_RIFLE;
    f.panels.renderRoster();
    const icons = [...document.querySelectorAll<HTMLElement>('#roster .soldier .s-wpn')];
    expect(icons.map((i) => i.dataset.weapon)).toEqual(f.party.roster.soldiers.map((_, i) => (i === 0 ? 'sniper' : 'rifle')));
    expect(icons[0]!.title).toBe('Гвинтівка «Голка»');
    expect(icons[0]!.style.width).toBe(ROSTER_WEAPON_W + 'px');
    // зброя поза каталогом (не мала б траплятись) — «Гарт»
    f.party.roster.soldiers[1]!.weapon = { ...SNIPER_RIFLE, name: 'Інша' };
    f.panels.renderRoster();
    expect(document.querySelectorAll<HTMLElement>('#roster .soldier .s-wpn')[1]!.dataset.weapon).toBe('rifle');
  });

  it('порожній ростер — «Загін втрачено» і підказка щодо найму', () => {
    const f = makeFixture();
    f.party.roster.soldiers.length = 0;
    f.party.econ.money = 300;
    f.panels.renderRoster();
    expect(document.getElementById('roster')!.textContent).toContain('Загін втрачено');
    expect(document.getElementById('roster')!.textContent).toContain('Вербування доступне');
    f.party.econ.money = 10;
    f.panels.renderRoster();
    expect(document.getElementById('roster')!.textContent).toContain('Кредитів на вербування немає');
  });
});

describe('renderCampaign: чипи кампанії і екран перемоги (П8.3)', () => {
  it('чипи статусу і доби; у бою прогрес приховано', () => {
    const f = makeFixture({ inBattle: () => true });
    f.panels.renderCampaign();
    expect(document.getElementById('threat-num')!.textContent).toBe('0'); // п18.5: чип загрози замість «кампанія: …»
    expect(document.getElementById('campaign-progress')!.textContent).toBe('Д1'); // п18.3: без «/30»
    expect(document.getElementById('campaign-progress')!.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('campaign-victory')!.classList.contains('hidden')).toBe(true);
  });

  it('перемога — екран з підсумковим рахунком', () => {
    const f = makeFixture();
    f.party.campaign.status = 'перемога';
    f.party.campaign.score = { probesShotDown: 0, missionsWon: 0, veteransAlive: 0, moneyLeft: 0, total: 1234 };
    f.panels.renderCampaign();
    expect(document.getElementById('campaign-victory')!.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('campaign-score')!.textContent).toBe('1\u00a0234'); // п18.5: пробіл розрядів
  });

  // П8.3a: endless (рішення власника 2026-10-15) — «Грати далі» ховає екран
  it('перемога + «Грати далі» (endless) — екран приховано, рахунок лишився', () => {
    const f = makeFixture({ victoryDismissed: () => true });
    f.party.campaign.status = 'перемога';
    f.party.campaign.score = { probesShotDown: 0, missionsWon: 0, veteransAlive: 0, moneyLeft: 0, total: 1234 };
    f.panels.renderCampaign();
    expect(document.getElementById('campaign-goal')!.textContent).toContain('Браму Розриву зачинено'); // п18.5
    expect(document.getElementById('campaign-victory')!.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('campaign-score')!.textContent).toBe('1\u00a0234'); // п18.5: пробіл розрядів
  });
});

// П11.6 (Фаза 11, ADR-0058/0013): екіпірування в картці солдата ростеру.
describe('renderRoster: екіпірування (П11.6, ADR-0058)', () => {
  it('кнопки чотирьох предметів у кожного солдата; без предмета на складі — вимкнені', () => {
    const f = makeFixture();
    f.panels.renderRoster();
    const s = f.party.roster.soldiers[0]!;
    const armor = document.getElementById('btn-equip-' + s.id + '-armor') as HTMLButtonElement;
    const optics = document.getElementById('btn-equip-' + s.id + '-optics') as HTMLButtonElement;
    const medkit = document.getElementById('btn-equip-' + s.id + '-medkit') as HTMLButtonElement;
    const grenade = document.getElementById('btn-equip-' + s.id + '-grenade') as HTMLButtonElement;
    expect(armor && optics && medkit && grenade).toBeTruthy();
    expect(armor.disabled).toBe(true); // склад порожній
    expect(armor.title).toContain('немає на складі');
  });

  // П12.5 (ADR-0065): підказка спорядження несе числовий ефект ДО дії —
  // «зараз → стане» цього солдата; числа з констант (не дублі руками).
  it('критерій 1 (П12.5): підказки спорядження показують числовий ефект до дії', () => {
    const f = makeFixture();
    const s = f.party.roster.soldiers[0]!;
    f.party.workshop.store['armor'] = 1;
    f.party.workshop.store['optics'] = 1;
    f.party.workshop.store['medkit'] = 1;
    f.party.workshop.store['grenade'] = 1;
    f.panels.renderRoster();
    const armor = document.getElementById('btn-equip-' + s.id + '-armor') as HTMLButtonElement;
    expect(armor.title).toContain('−' + HEAVY_ARMOR_AP_PENALTY + ' AP (AP ' + s.maxAp + ' → ' + (s.maxAp - HEAVY_ARMOR_AP_PENALTY) + ')'); // п29.9
    const optics = document.getElementById('btn-equip-' + s.id + '-optics') as HTMLButtonElement;
    expect(optics.title).toContain('+' + OPTICS_ACCURACY_BONUS * 100 + '% точності');
    expect(optics.title).toContain('(' + Math.round(s.firingAccuracy * 100) + '% → ');
    expect(optics.title).toContain('кап ' + HIT_CHANCE_CAP * 100 + '%');
    const medkit = document.getElementById('btn-equip-' + s.id + '-medkit') as HTMLButtonElement;
    expect(medkit.title).toContain('+' + HEAL_AMOUNT + ' HP');
    expect(medkit.title).toContain('по одній на місію');
    const grenade = document.getElementById('btn-equip-' + s.id + '-grenade') as HTMLButtonElement;
    expect(grenade.title).toContain(GRENADE_DAMAGE[0] + '–' + GRENADE_DAMAGE[1]);
    expect(grenade.title).toContain('дальність ' + GRENADE_RANGE);
    expect(grenade.title).toContain('уражає і своїх');
  });

  it('спорядження важкої броні зі складу (п29.9) — броня 1 і −2 AP, HP без змін, предмет ✓, склад порожнішає', () => {
    const f = makeFixture();
    const s = f.party.roster.soldiers[0]!;
    f.party.workshop.store['armor'] = 1;
    f.panels.renderRoster();
    const beforeHp = s.hp;
    const beforeMax = s.maxHp;
    (document.getElementById('btn-equip-' + s.id + '-armor') as HTMLButtonElement).click();
    expect(f.party.workshop.equipped[s.id]!.armor).toBe(true);
    expect(f.party.workshop.store['armor']).toBe(0);
    expect(s.maxHp).toBe(beforeMax);
    expect(s.hp).toBe(beforeHp);
    expect([s.armor, s.maxAp]).toEqual([1, 8]);
    f.panels.renderRoster();
    const armorBtn = document.getElementById('btn-equip-' + s.id + '-armor') as HTMLButtonElement;
    expect(armorBtn.textContent).toBe('✓'); // п45.2 (ADR-0285 М1): плитка — картинка і «✓»
    expect(armorBtn.getAttribute('aria-pressed')).toBe('true');
    expect(armorBtn.getAttribute('aria-label')).toBe('Важка броня — при бійцеві, зняти на склад');
    expect(armorBtn.disabled).toBe(false); // тепер це кнопка «зняти»
  });

  it('зняття броні — назад на склад, hp клемується новим maxHp', () => {
    const f = makeFixture();
    const s = f.party.roster.soldiers[0]!;
    f.party.workshop.store['armor'] = 1;
    f.panels.renderRoster();
    (document.getElementById('btn-equip-' + s.id + '-armor') as HTMLButtonElement).click();
    s.hp = s.maxHp; // повне здоров'я у броні
    f.panels.renderRoster();
    (document.getElementById('btn-equip-' + s.id + '-armor') as HTMLButtonElement).click();
    expect(f.party.workshop.store['armor']).toBe(1);
    expect(s.maxHp).toBe(10);
    expect(s.hp).toBe(10); // hp min(hp, maxHp) — «оздоровлення» нема
    expect(f.party.workshop.equipped[s.id]).toBeUndefined(); // порожній запис вилучено
  });

  it('оптика — +0.05 точності; витратники — по одному на солдата', () => {
    const f = makeFixture();
    const s = f.party.roster.soldiers[0]!;
    f.party.workshop.store['optics'] = 1;
    f.party.workshop.store['medkit'] = 1;
    f.party.workshop.equipped[s.id] = { armor: false, optics: false, medkit: true, grenade: false };
    const accBefore = s.firingAccuracy;
    f.panels.renderRoster();
    (document.getElementById('btn-equip-' + s.id + '-optics') as HTMLButtonElement).click();
    expect(s.firingAccuracy).toBeCloseTo(accBefore + 0.05, 10);
    f.panels.renderRoster();
    const medkitBtn = document.getElementById('btn-equip-' + s.id + '-medkit') as HTMLButtonElement;
    expect(medkitBtn.textContent).toBe('✓'); // уже при оперативникові (п45.2: «×N» складу на виданому не показано)
    expect(medkitBtn.querySelector('.itm-icon')!.getAttribute('data-item')).toBe('medkit');
    expect(medkitBtn.disabled).toBe(false); // зняти можна
    (document.getElementById('btn-equip-' + s.id + '-medkit') as HTMLButtonElement).click();
    expect(f.party.workshop.store['medkit']).toBe(2); // 1 + повернуто
  });

  it('критерій 1: у бою кнопки екіпірування вимкнені (лише геосцена)', () => {
    const f = makeFixture({ inBattle: () => true });
    const s = f.party.roster.soldiers[0]!;
    f.party.workshop.store['medkit'] = 2;
    f.panels.renderRoster();
    expect((document.getElementById('btn-equip-' + s.id + '-medkit') as HTMLButtonElement).disabled).toBe(true);
  });

  it('помилка ядра (зняття неспорядженого — стан змінився поза панеллю) — у журнал', () => {
    const f = makeFixture();
    const s = f.party.roster.soldiers[0]!;
    f.party.workshop.store['medkit'] = 1;
    f.panels.renderRoster();
    (document.getElementById('btn-equip-' + s.id + '-medkit') as HTMLButtonElement).click();
    // предмет зняли напряму через ядро — панель ще не перемальована
    f.party.workshop.equipped[s.id]!.medkit = false;
    (document.getElementById('btn-equip-' + s.id + '-medkit') as HTMLButtonElement).click(); // «зняти» ще раз
    expect(f.deps.journal).toHaveBeenCalledWith(expect.stringContaining('Предмета немає'), 'lose', 'base');
    expect(f.party.workshop.store['medkit']).toBe(0); // помилка ядра — склад не змінився
  });
});

// ADR-0364 (п. 6–8; EARS 2, 3, 17): сітка бюстів і картка одного обраного
describe('renderRoster: сітка бюстів і картка обраного', () => {
  const pick = (id: string): HTMLButtonElement => document.getElementById('btn-pick-' + id) as HTMLButtonElement;
  const pressed = (): string[] => [...document.querySelectorAll('#roster-grid > [aria-pressed="true"]')].map((b) => b.id);
  // видимі рядки й плитки: рівно одного бійця
  const shown = (): string[] =>
    [...document.querySelectorAll<HTMLElement>('#roster-card > *')].filter((e) => !e.hidden).map((e) => e.querySelector('button')!.id);
  const cardOf = (id: string): string[] => ['btn-profile-' + id, 'btn-equip-' + id + '-armor'];
  const ids = (p: Party): string[] => p.roster.soldiers.map((s) => s.id);

  it('бюст на кожного в порядку ростера; тап обирає — картка, позначка, фокус; профіль не відкривається', () => {
    const f = makeFixture();
    f.panels.renderRoster();
    const all = ids(f.party);
    expect([...document.querySelectorAll('#roster-grid > button')].map((b) => b.id)).toEqual(all.map((id) => 'btn-pick-' + id));
    expect([pressed(), shown()]).toEqual([['btn-pick-' + all[0]], cardOf(all[0]!)]); // видавати нічого — перший у списку
    for (const id of all) {
      pick(id).click();
      expect([pressed(), shown()]).toEqual([['btn-pick-' + id], cardOf(id)]);
      expect(document.activeElement).toBe(pick(id));
    }
    expect(f.deps.openProfile).not.toHaveBeenCalled();
    expect(document.querySelectorAll('#roster .soldier')).toHaveLength(all.length); // рядки решти — в DOM, сховані
  });

  it('на вході — перший боєготовий, якому «Спорядити» має що видати; вибір тримається після видачі й оновлень', () => {
    const f = makeFixture();
    const [a, b, c] = ids(f.party);
    f.party.roster.hospital[a!] = 50;
    f.party.workshop.equipped[b!] = { armor: false, optics: false, medkit: true, grenade: false };
    f.party.workshop.store.medkit = 1; // a — у лікарні, b уже має: видасть c
    f.panels.renderRoster();
    expect(pressed()).toEqual(['btn-pick-' + c]);
    (document.getElementById('btn-equip-' + c + '-medkit') as HTMLButtonElement).click();
    f.panels.renderRoster(); // складу вже немає — картка не стрибає
    expect(shown()).toEqual(cardOf(c!));
    pick(a!).click();
    f.party.workshop.store.grenade = 1;
    f.party.roster.soldiers[1]!.hp--;
    f.panels.renderRoster();
    expect(shown()).toEqual(cardOf(a!)); // вибір гравця сильніший за правило входу
  });

  it('лише заміна на краще картки не відкриває: перший — той, кому є що видати в порожній слот (ADR-0374 п. 11)', () => {
    const f = makeFixture();
    const [a, b, c] = f.party.roster.soldiers;
    f.party.research.completed.push('launcher', 'shotgun');
    for (const s of f.party.roster.soldiers) Object.assign(f.party.roster.careers[s.id]!, { role: 'sniper', xp: 2 });
    f.party.roster.careers[b!.id]!.role = 'assault';
    f.party.workshop.store.shotgun = 1;
    equipWeapon(f.party.workshop, b!, 'shotgun');
    f.party.workshop.store.launcher = 1;
    f.panels.renderRoster();
    expect(shown()).toEqual(cardOf(a!.id)); // видавати в порожнє нічого — перший у списку
    const marks = [...document.querySelectorAll<HTMLElement>('#roster .s-better')];
    expect(marks.map((m) => [m.previousElementSibling!.className, m.getAttribute('role'), m.title, m.getAttribute('aria-label')])).toEqual([
      ['wpn-icon s-wpn', 'img', ...Array(2).fill('На складі є краще: Гранатомет «Грім»')],
    ]);
    expect(marks[0]!.closest('.soldier')!.querySelector('button')!.id).toBe('btn-profile-' + b!.id);
    expect(pick(b!.id).getAttribute('aria-label')).toMatch(/видано 1 з 6, можна видати ще: 0, є краще: 1$/);
    f.party.workshop.store.medkit = 1;
    for (const s of [a, b]) f.party.workshop.equipped[s!.id] = { ...f.party.workshop.equipped[s!.id]!, medkit: true };
    const g = makeFixture({ getParty: () => f.party });
    g.panels.renderRoster();
    expect(shown()).toEqual(cardOf(c!.id));
  });

  it('річ, яку лише звільнить заміна в іншого, картки не відкриває (ADR-0374 п. 10–11)', () => {
    const f = makeFixture();
    const [a, b, c, d] = f.party.roster.soldiers;
    f.party.research.completed.push('launcher', 'shotgun');
    for (const s of f.party.roster.soldiers) Object.assign(f.party.roster.careers[s.id]!, { role: 'sniper', xp: 2 });
    for (const s of [b, c]) f.party.roster.careers[s!.id]!.role = 'assault';
    f.party.workshop.store.shotgun = 1;
    equipWeapon(f.party.workshop, b!, 'shotgun');
    Object.assign(f.party.workshop.store, { launcher: 1, medkit: 1 }); // «Грім» — b, його «Шквал» — c; гель — d
    for (const s of [a, b, c]) f.party.workshop.equipped[s!.id] = { ...f.party.workshop.equipped[s!.id]!, medkit: true };
    f.panels.renderRoster();
    expect(document.getElementById('btn-gear-all')!.textContent).toBe('3');
    expect(shown()).toEqual(cardOf(d!.id));
  });

  it('бій і кінець партії — позначок «краще» немає (ADR-0374 EARS 13)', () => {
    for (const [over, n] of [
      [{ inBattle: () => true }, 0],
      [{ isGameOver: () => true }, 0],
      [{}, 1],
    ] as const) {
      const f = makeFixture(over);
      const [a] = f.party.roster.soldiers;
      f.party.workshop.store.mg = 1;
      equipWeapon(f.party.workshop, a!, 'mg');
      f.party.workshop.modded = { mg: { mag: 1 } };
      f.panels.renderRoster();
      expect(document.querySelectorAll('#roster .s-better')).toHaveLength(n);
      expect(document.querySelectorAll('#roster-grid .better')).toHaveLength(n);
      expect(document.getElementById('btn-gear-all')!.textContent).toBe(n === 0 ? '' : '1');
    }
  });

  it('обраний вибув, нова партія чи сейв з тими самими id — знову правило входу', () => {
    const f = makeFixture();
    const all = ids(f.party);
    f.panels.renderRoster();
    pick(all[3]!).click();
    f.party.roster.soldiers.splice(3, 1);
    f.panels.renderRoster();
    expect(pressed()).toEqual(['btn-pick-' + all[0]]);
    pick(all[2]!).click();
    const next = createParty(7);
    next.workshop.store.medkit = 1;
    next.roster.hospital[all[0]!] = 9;
    f.deps.getParty = () => next;
    f.panels.renderRoster();
    expect(pressed()).toEqual(['btn-pick-' + all[1]]);
  });

  it('бюст: обличчя, HP, смужка слотів, позивний, роль, лікарня; усе це — і в підписі', () => {
    const f = makeFixture();
    const [a, b] = f.party.roster.soldiers;
    Object.assign(f.party.roster.careers[a!.id]!, { xp: 2, role: 'medic' });
    f.party.workshop.store.medkit = 1;
    b!.hp = 1;
    f.party.roster.hospital[b!.id] = 50;
    f.panels.renderRoster();
    const [ta, tb] = [pick(a!.id), pick(b!.id)];
    const [ca, cb] = [a, b].map((s) => f.party.roster.careers[s!.id]!.callsign);
    expect(ta.textContent).toBe(ca + '✚');
    expect([ta.title, tb.title]).toEqual([ca, cb]); // обрізаний у сітці позивний — підказкою
    expect(tb.textContent).toBe(cb + '⧗'); // «Рекрут» — без ролі
    expect([ta, tb].map((t) => t.querySelector<HTMLElement>('.pt')!.dataset.portrait)).toEqual(
      [a, b].map((s) => portraitKey(portraitCell(s!.id)!))
    );
    expect([ta, tb].map((t) => t.querySelector<HTMLElement>('.r-hp > i')!.style.width)).toEqual(['100%', Math.round(100 / b!.maxHp) + '%']);
    expect([ta, tb].map((t) => t.classList.contains('hurt'))).toEqual([false, true]);
    const strip = (id: string): string => document.querySelector('.soldier:has(#btn-profile-' + id + ') > .gear-strip')!.outerHTML;
    for (const s of [a, b]) expect(pick(s!.id).querySelector('.gear-strip')!.outerHTML).toBe(strip(s!.id));
    expect(ta.getAttribute('aria-label')).toBe(
      `${a!.name} «${ca}» · Медик · HP ${a!.hp}/${a!.maxHp} · Спорядження: видано 0 з 6, можна видати ще: 1, є краще: 0`
    );
    expect(tb.getAttribute('aria-label')).toBe(
      `${b!.name} «${cb}» · HP 1/${b!.maxHp} · лікарня: 50 тіків · Спорядження: видано 0 з 6, можна видати ще: 0, є краще: 0`
    );
  });

  it('бій і кінець партії — сітка вимкнена, картка обраного лишається', () => {
    for (const over of [{ inBattle: () => true }, { isGameOver: () => true }, {}]) {
      const f = makeFixture(over);
      f.panels.renderRoster();
      const off = [...document.querySelectorAll<HTMLButtonElement>('#roster-grid > button')].map((b) => b.disabled);
      expect(new Set(off)).toEqual(new Set([Object.keys(over).length > 0]));
      expect(shown()).toEqual(cardOf(ids(f.party)[0]!));
    }
  });
});

// ADR-0362 (EARS 3–5, 13): смужка під бюстом, бурштинові плитки й «Спорядити» всіх боєготових
describe('renderRoster: «Спорядити» і смужка', () => {
  const all = (): HTMLButtonElement => document.getElementById('btn-gear-all') as HTMLButtonElement;

  it('план: число на кнопці, смужка поруч із бюстом, бурштинові — саме плитки плану', () => {
    const f = makeFixture();
    Object.assign(f.party.workshop.store, { 'light-armor': 1, armor: 1, medkit: 1, grenade: 1 });
    const [a, b] = f.party.roster.soldiers;
    f.party.roster.hospital[a!.id] = 50; // поранений: кнопка йому не дає
    f.panels.renderRoster();
    expect(all().textContent).toBe('3');
    expect(document.getElementById('roster')!.firstElementChild).toBe(all());
    expect([...document.querySelectorAll('#roster .gear-avail')].map((e) => e.id)).toEqual(
      ['light', 'medkit', 'grenade'].map((slot) => 'btn-equip-' + b!.id + '-' + slot)
    );
    const strips = [...document.querySelectorAll('#roster .soldier > .s-face + .gear-strip')];
    expect(strips).toHaveLength(f.party.roster.soldiers.length);
    expect(strips.map((s) => s.querySelectorAll('.up').length).slice(0, 3)).toEqual([0, 2, 0]);
  });

  it('тап видає й лишає фокус; «Повернути» — назад; ручна видача знову дає «Спорядити»', () => {
    const f = makeFixture();
    vi.mocked(f.deps.renderAll).mockImplementation(() => f.panels.renderRoster());
    const [a] = f.party.roster.soldiers;
    Object.assign(f.party.workshop.store, { medkit: 1 });
    f.panels.renderRoster();
    all().click();
    expect(f.party.workshop.equipped[a!.id]?.medkit).toBe(true);
    expect([all().title, document.activeElement]).toEqual(['Повернути, як було: 1', all()]);
    all().click();
    expect([f.party.workshop.equipped, all().textContent]).toEqual([{}, '1']);
    all().click();
    (document.getElementById('btn-equip-' + a!.id + '-medkit') as HTMLButtonElement).click();
    expect(all().title).toBe('Видати боєготовим зі складу й замінити на краще: 1');
  });

  it('подвійний тап: другий клік того самого місця видане не знімає', () => {
    const f = makeFixture();
    vi.mocked(f.deps.renderAll).mockImplementation(() => f.panels.renderRoster());
    f.party.workshop.store.medkit = 1;
    f.panels.renderRoster();
    for (let i = 0; i < 2; i++)
      all().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: 5, clientY: 5 }));
    expect([f.party.workshop.store.medkit, all().title]).toEqual([0, 'Повернути, як було: 1']);
    document.dispatchEvent(new MouseEvent('click', { detail: 1, clientX: 90, clientY: 90 })); // зняти вартового
  });

  it('на складі зілля, якого рядки не показують, — число на кнопці нове', () => {
    const f = makeFixture();
    f.party.workshop.store.medkit = 9;
    f.panels.renderRoster();
    const n = Number(all().textContent);
    f.party.workshop.store.stim = 1; // пояс першого й так бурштиновий: з усього ростера змінилось лише число
    f.panels.renderRoster();
    expect(Number(all().textContent)).toBe(n + 1);
  });

  it('порожній склад, бій, кінець партії — вимкнена', () => {
    const empty = makeFixture();
    empty.panels.renderRoster();
    expect([all().disabled, all().title]).toEqual([true, 'Спорядити: на складі нічого для порожніх слотів і нічого кращого']);
    for (const over of [{ inBattle: () => true }, { isGameOver: () => true }]) {
      const f = makeFixture(over);
      f.party.workshop.store.medkit = 1;
      f.panels.renderRoster();
      expect([all().disabled, all().textContent]).toEqual([true, '1']);
    }
  });
});

// Т.43 (знахідка 14): причина неактивної кнопки — рядком під нею, текст = title.
describe('Т.43: причини під неактивними кнопками і остання подія перехоплювача', () => {
  const why = (b: Element | null): string | null => {
    const n = b?.nextElementSibling;
    return n?.classList.contains('btn-why') ? n.textContent : null;
  };
  // пресет «легкий»: вербування 120 (множник не 1 — урок Т.29)
  function easy(over: Partial<PanelsDeps> = {}): Fixture {
    const party = createParty(42, 'легкий');
    party.campaign.regions.south.trust = 74; // п23.2: причини — про ціну пресета, без бонусу «Нетрі»
    const f = makeFixture({ getParty: () => party, ...over });
    return { ...f, party };
  }
  const woundAll = (p: Party): void => p.roster.soldiers.forEach((s) => (p.roster.hospital[s.id] = 10));

  it('«＋ Вербувати»: рядок = title без кредитів; з кредитами рядка немає; повторний рендер не дублює', () => {
    const f = easy();
    const b = document.getElementById('btn-hire') as HTMLButtonElement;
    f.party.econ.money = 119;
    f.panels.renderFinances();
    f.panels.renderFinances();
    expect(why(b)).toBe('Недостатньо кредитів (ціна вербування 120)');
    expect(why(b)).toBe(b.title);
    expect(document.querySelectorAll('.btn-why').length).toBe(1);
    f.party.econ.money = 120;
    f.panels.renderFinances();
    expect(b.disabled).toBe(false);
    expect(why(b)).toBeNull();
  });

  it('«Запустити місію»: поранені — рядок = title; боєготові — рядка немає; у бою з боєготовими — неактивна без рядка', () => {
    const f = easy();
    expect(tickUntil(f.party, () => missionTargets(f.party.geo).length > 0)).toBe(true);
    const mission = (): HTMLButtonElement => document.querySelector('#ops button.mission') as HTMLButtonElement;
    f.panels.renderOperations();
    expect(mission().disabled).toBe(false);
    expect(why(mission())).toBeNull();
    woundAll(f.party);
    f.panels.renderOperations();
    expect(mission().disabled).toBe(true);
    expect(why(mission())).toBe('Усі оперативники поранені — чекайте одужання або вербуйте');
    expect(why(mission())).toBe(mission().title);
    const battle = easy({ inBattle: () => true });
    tickUntil(battle.party, () => missionTargets(battle.party.geo).length > 0);
    battle.panels.renderOperations();
    expect(mission().disabled).toBe(true);
    expect(why(mission())).toBeNull();
  });

  it('«Перехопити»: пошкоджений перехоплювач — рядок = title; справний — рядка немає', () => {
    const f = easy();
    expect(tickUntil(f.party, () => detectedProbes(f.party.geo).some((u) => u.status === 'летить'))).toBe(true);
    const ib = (): HTMLButtonElement => document.querySelector('#ops button.intercept') as HTMLButtonElement;
    f.panels.renderOperations();
    expect(ib().title).toBe('Підняти перехоплювач на перехоплення');
    expect(why(ib())).toBeNull();
    f.party.intercept.fighters[0].hp = 1;
    f.panels.renderOperations();
    expect(ib().disabled).toBe(true);
    expect(why(ib())).toBe('Перехоплювач пошкоджений — спочатку ремонт');
    expect(why(ib())).toBe(ib().title);
  });

  it('«Ремонт»: без кредитів — рядок = title; з кредитами — рядка немає', () => {
    const f = easy();
    const rb = (): HTMLButtonElement => document.getElementById('btn-repair') as HTMLButtonElement;
    f.party.intercept.fighters[0].hp = 1;
    f.party.econ.money = 49;
    f.panels.renderFighter();
    expect(why(rb())).toBe('Недостатньо кредитів (ціна ремонту 50)');
    expect(why(rb())).toBe(rb().title);
    f.party.econ.money = 50; // рівно ціна — кнопка активна, рядка немає
    f.panels.renderFighter();
    expect(rb().disabled).toBe(false);
    expect(why(rb())).toBeNull();
  });

  it('банкрутство: під «Запустити місію» — «Партію програно — банкрутство»; у бою під справною «Перехопити» рядка немає', () => {
    const over = easy({ isGameOver: () => true });
    expect(tickUntil(over.party, () => missionTargets(over.party.geo).length > 0)).toBe(true);
    over.panels.renderOperations();
    const mission = document.querySelector('#ops button.mission') as HTMLButtonElement;
    expect(mission.disabled).toBe(true);
    expect(why(mission)).toBe('Партію програно — банкрутство');
    const battle = easy({ inBattle: () => true });
    expect(tickUntil(battle.party, () => detectedProbes(battle.party.geo).some((u) => u.status === 'летить'))).toBe(true);
    battle.panels.renderOperations();
    const ib = document.querySelector('#ops button.intercept') as HTMLButtonElement;
    expect(ib.disabled).toBe(true);
    expect(why(ib)).toBeNull();
  });

  it('#fighter-last: текст журналу після перерваного перехоплення; зникає після нового старту і після розриву контакту', () => {
    const f = easy();
    const last = (): string | null => document.getElementById('fighter-last')?.textContent ?? null;
    // Т.51: зонди подій мають бути в geo.probes, інакше рядок не показується (перевірка за id зонда)
    expect(tickUntil(f.party, () => f.party.geo.probes.length > 0)).toBe(true);
    f.party.geo.probes.push({ ...f.party.geo.probes[0], id: 'probe2' }, { ...f.party.geo.probes[0], id: 'probe4' });
    f.panels.renderFighter();
    expect(last()).toBeNull();
    const pos = { x: 1, y: 1 };
    f.party.geo.log.push({ type: 'intercept_start', probeId: 'probe2', pos, minute: 0 });
    f.party.geo.log.push({ type: 'intercept_aborted', probeId: 'probe2', reason: 'probe_lost', pos, minute: 30 });
    f.party.geo.log.push({ type: 'fighter_returned', pos, minute: 60 });
    f.panels.renderFighter();
    expect(last()).toBe('✦ Зонд Розриву №2 зник з трекінгу — перехоплення перервано');
    f.party.geo.log.push({ type: 'intercept_start', probeId: 'probe3', pos, minute: 90 });
    f.panels.renderFighter();
    expect(last()).toBeNull();
    f.party.geo.log.push({ type: 'intercept_aborted', probeId: 'probe3', reason: 'fighter_damaged', pos, minute: 120 });
    f.party.intercept.fighters[0].hp = 1;
    f.panels.renderFighter();
    expect(last()).toBe('✦ Перехоплювач пошкоджений — вимушене переривання бою');
    f.party.intercept.fighters[0].hp = FIGHTER_MAX_HP; // пошкодження вже відремонтовано — рядок застарів
    f.panels.renderFighter();
    expect(last()).toBeNull();
    f.party.intercept.fighters[0].hp = 1;
    f.party.geo.log.push({ type: 'intercept_break_off', probeId: 'probe3', minute: 150 });
    f.panels.renderFighter();
    expect(last()).toBeNull();
    // Т.49: зонд приземлився під час погоні — власний текст журналу, без «зник з трекінгу»
    f.party.geo.log.push({ type: 'intercept_start', probeId: 'probe4', pos, minute: 180 });
    f.panels.renderFighter();
    expect(last()).toBeNull();
    f.party.geo.log.push({ type: 'intercept_aborted', probeId: 'probe4', reason: 'probe_landed', pos, minute: 210 });
    f.panels.renderFighter();
    expect(last()).toBe('✦ Зонд Розриву №4 приземлився — перехоплення перервано');
  });
});

// Т.51: рядок #fighter-last не показується, якщо зонд події вже не в geo.probes (виліт probe_left / місія).
describe('Т.51: #fighter-last при відсутньому зонді події в geo.probes', () => {
  const pos = { x: 1, y: 1 };
  const last = (): string | null => document.getElementById('fighter-last')?.textContent ?? null;
  // об'єкт зонда — копія створеної ядром, зі зміненим id
  const addProbe = (f: Fixture, id: string): void => {
    expect(tickUntil(f.party, () => f.party.geo.probes.length > 0)).toBe(true);
    f.party.geo.probes = [{ ...f.party.geo.probes[0], id }]; // копія створеного ядром зонда зі зміненим id
  };
  const dropProbe = (f: Fixture, id: string): void => {
    f.party.geo.probes = f.party.geo.probes.filter((u) => u.id !== id);
  };

  it('Т.51.1: probe_landed, зонд є в geo.probes — рядок показується', () => {
    const f = makeFixture();
    addProbe(f, 'probe5');
    f.party.geo.log.push({ type: 'intercept_aborted', probeId: 'probe5', reason: 'probe_landed', pos, minute: 10 });
    f.panels.renderFighter();
    expect(last()).toBe('✦ Зонд Розриву №5 приземлився — перехоплення перервано');
  });

  it('Т.51.2: probe_landed, зонд прибрано з geo.probes — після renderFighter рядка немає', () => {
    const f = makeFixture();
    addProbe(f, 'probe5');
    f.party.geo.log.push({ type: 'intercept_aborted', probeId: 'probe5', reason: 'probe_landed', pos, minute: 10 });
    dropProbe(f, 'probe5');
    f.panels.renderFighter();
    expect(last()).toBeNull();
  });

  it('Т.51.3: probe_lost — зонд є: рядок; зонда немає: рядка немає', () => {
    const f = makeFixture();
    addProbe(f, 'probe6');
    f.party.geo.log.push({ type: 'intercept_aborted', probeId: 'probe6', reason: 'probe_lost', pos, minute: 20 });
    f.panels.renderFighter();
    expect(last()).toBe('✦ Зонд Розриву №6 зник з трекінгу — перехоплення перервано');
    dropProbe(f, 'probe6');
    f.panels.renderFighter();
    expect(last()).toBeNull();
  });

  it('Т.51.4: fighter_damaged при HP < FIGHTER_MAX_HP і відсутньому зонді — рядок є', () => {
    const f = makeFixture();
    f.party.intercept.fighters[0].hp = 1;
    f.party.geo.log.push({ type: 'intercept_aborted', probeId: 'probe7', reason: 'fighter_damaged', pos, minute: 30 });
    f.panels.renderFighter();
    expect(last()).toBe('✦ Перехоплювач пошкоджений — вимушене переривання бою');
  });

  it('Т.51.5: у geo.probes є лише інший зонд (інший id) — рядка немає (перевірка за id, а не за наявністю будь-якого зонда)', () => {
    const f = makeFixture();
    addProbe(f, 'probe9');
    f.party.geo.log.push({ type: 'intercept_aborted', probeId: 'probe5', reason: 'probe_landed', pos, minute: 40 });
    f.panels.renderFighter();
    expect(last()).toBeNull();
  });
});

// issue #385 (кандидат 16): три структурні рядки-попередження в panels.ts мають показувати
// hirePrice(preset) пресету партії, а не hirePrice() «норми» (100). Очікування — таблицею
// «пресет × гроші → текст або null» з літералами (ціни найму: «легкий» 120, «складний» 90).
// Гроші 80/95/110: 80 < 90 — текст попередження на «складному»; 95 і 110 лежать між 90 і 120 —
// розрізняють доступність вербування в ростері; жодна із сум не збігається з «нормою» (100),
// тому заміна hirePrice(preset) → hirePrice() у кожному з трьох рядків дає червоним обидва пресети.
describe('issue #385: hirePrice(preset) у попередженнях — пресети «легкий»/«складний»', () => {
  const withPreset = (preset: DifficultyPreset): Fixture => {
    const party = createParty(42, preset);
    party.campaign.regions.south.trust = 74; // п23.2: таблиця — про пресет, без бонусу «Нетрі»
    const f = makeFixture({ getParty: () => party });
    return { ...f, party };
  };

  // Т.24, .mission-warn: ready = 3 = SQUAD_SPAWN.length, попередження iff money < hirePrice(preset)
  const missionWarn: { preset: DifficultyPreset; money: number; expected: string | null }[] = [
    { preset: 'легкий', money: 80, expected: '⚠ Останній загін, а на вербування бракує (80 з 120): загине — банкрутство.' },
    { preset: 'легкий', money: 95, expected: '⚠ Останній загін, а на вербування бракує (95 з 120): загине — банкрутство.' },
    { preset: 'легкий', money: 110, expected: '⚠ Останній загін, а на вербування бракує (110 з 120): загине — банкрутство.' },
    { preset: 'складний', money: 80, expected: '⚠ Останній загін, а на вербування бракує (80 з 90): загине — банкрутство.' },
    { preset: 'складний', money: 95, expected: null },
    { preset: 'складний', money: 110, expected: null },
  ];
  it.each(missionWarn)('Т.24: .mission-warn — пресет "$preset", грошей $money', ({ preset, money, expected }) => {
    const f = withPreset(preset);
    expect(tickUntil(f.party, () => missionTargets(f.party.geo).length > 0)).toBe(true);
    for (const s of f.party.roster.soldiers.slice(3)) f.party.roster.hospital[s.id] = 3; // ready = 3 = SQUAD_SPAWN.length
    f.party.econ.money = money;
    f.panels.renderOperations();
    const warn = document.querySelector('.op .mission-warn');
    expect(warn?.textContent ?? null).toBe(expected);
  });

  // Т.26, #repair-warn: ready = 0, попередження iff money - 50 < hirePrice(preset)
  const repairWarn: { preset: DifficultyPreset; money: number; expected: string | null }[] = [
    {
      preset: 'легкий',
      money: 80,
      expected: '⚠ Ремонт не почався сам: боєготових немає, а після ремонту не лишиться на вербування (80 з 170).',
    },
    {
      preset: 'легкий',
      money: 95,
      expected: '⚠ Ремонт не почався сам: боєготових немає, а після ремонту не лишиться на вербування (95 з 170).',
    },
    {
      preset: 'легкий',
      money: 110,
      expected: '⚠ Ремонт не почався сам: боєготових немає, а після ремонту не лишиться на вербування (110 з 170).',
    },
    {
      preset: 'складний',
      money: 80,
      expected: '⚠ Ремонт не почався сам: боєготових немає, а після ремонту не лишиться на вербування (80 з 140).',
    },
    {
      preset: 'складний',
      money: 95,
      expected: '⚠ Ремонт не почався сам: боєготових немає, а після ремонту не лишиться на вербування (95 з 140).',
    },
    {
      preset: 'складний',
      money: 110,
      expected: '⚠ Ремонт не почався сам: боєготових немає, а після ремонту не лишиться на вербування (110 з 140).',
    },
  ];
  it.each(repairWarn)('Т.26: #repair-warn — пресет "$preset", грошей $money', ({ preset, money, expected }) => {
    const f = withPreset(preset);
    f.party.intercept.fighters[0].hp = 0;
    for (const s of f.party.roster.soldiers) f.party.roster.hospital[s.id] = 3; // ready = 0
    f.party.econ.money = money;
    f.panels.renderFighter();
    const warn = document.getElementById('repair-warn');
    expect(warn?.textContent ?? null).toBe(expected);
  });

  // порожній ростер: доступність вербування iff money >= hirePrice(party.campaign.preset)
  const roster: { preset: DifficultyPreset; money: number; expected: string }[] = [
    { preset: 'легкий', money: 80, expected: 'Кредитів на вербування немає.' },
    { preset: 'легкий', money: 95, expected: 'Кредитів на вербування немає.' },
    { preset: 'легкий', money: 110, expected: 'Кредитів на вербування немає.' },
    { preset: 'складний', money: 80, expected: 'Кредитів на вербування немає.' },
    { preset: 'складний', money: 95, expected: 'Вербування доступне — кнопка «＋ Вербувати».' },
    { preset: 'складний', money: 110, expected: 'Вербування доступне — кнопка «＋ Вербувати».' },
  ];
  it.each(roster)('порожній ростер — пресет "$preset", грошей $money', ({ preset, money, expected }) => {
    const f = withPreset(preset);
    f.party.roster.soldiers.length = 0;
    f.party.econ.money = money;
    f.panels.renderRoster();
    expect(document.getElementById('roster')!.textContent).toContain(expected);
  });
});

// п18.5 (ADR-0157; рішення власника «А. Кодом»): рамка радара 6, портал Брами, «Пробивний заряд» у ростері.
describe('п18.5: радар 6, Брама на геосцені, заряд у ростері', () => {
  function recordGeo(): string[] {
    const ops: string[] = [];
    const rec = new Proxy(
      {},
      {
        get: (_t, p) => (p === 'canvas' ? undefined : (...a: unknown[]) => void ops.push(String(p) + '(' + a.join(',') + ')')),
        set: () => true,
      }
    ) as unknown as CanvasRenderingContext2D;
    (document.getElementById('geo') as HTMLCanvasElement).getContext = (() => rec) as never;
    return ops;
  }

  it('Т.702 (ADR-0344): мапа міста — нічна картина вночі, денна вдень; плівки поверх мапи немає', () => {
    const maps: { url: string }[] = [];
    initGeoMap((url, onLoad) => {
      const img = { width: 1120, height: 630, url, toString: () => url };
      maps.push(img);
      onLoad(img as unknown as CanvasImageSource);
    });
    try {
      const f = makeFixture();
      const frame = (minute: number): string[] => {
        f.party.geo.minute = minute;
        const ops = recordGeo();
        f.panels.renderGeo();
        return ops;
      };
      const pictures = (ops: string[]): string[] =>
        ops.filter((o) => o.startsWith('drawImage(')).flatMap((o) => maps.filter((m) => o.includes(m.url)).map((m) => m.url));
      const night = frame(2 * 60);
      const noon = frame(12 * 60);
      expect(pictures(night)).toEqual([expect.stringMatching(/geo-map\.webp/)]);
      expect(pictures(noon)).toEqual([expect.stringMatching(/geo-map-day\.webp/)]);
      // решта кадру та сама: лише тло на всю канву, без заливок дня
      expect(noon.map((o) => o.replace('-day', ''))).toEqual(night);
      expect(noon.filter((o) => o === 'fillRect(0,0,768,432)')).toHaveLength(1);
      // денна картина ще не завантажилась — нічна (попередня денна не лишається)
      initGeoMap((url, onLoad) => {
        if (!url.includes('-day')) onLoad(maps[0] as unknown as CanvasImageSource);
      });
      expect(frame(12 * 60)).toEqual(night);
    } finally {
      initGeoMap(() => {});
    }
  });

  it('рамка сенсорної сітки: 4 — як до п18.5; після «Пеленгу брами» — 6, по вертикалі в межах канви', () => {
    const f = makeFixture();
    let ops = recordGeo();
    f.panels.renderGeo();
    expect(ops).toContain('strokeRect(144,0,528,432)'); // п23.2: старт — довіра 100, бонус «Шпилі»: 4 → 5
    f.party.campaign.regions.north.trust = 74; // без бонусу «Шпилі» — радар як до п23.2
    ops = recordGeo();
    f.panels.renderGeo();
    expect(ops).toContain('strokeRect(192,0,432,432)');
    f.party.research.completed.push('gate-bearing');
    ops = recordGeo();
    f.panels.renderGeo();
    expect(ops).toContain('strokeRect(96,0,624,432)');
    expect(vi.mocked(f.deps.ambient.paintGeo).mock.calls.at(-1)![1]).toMatchObject({ range: 6 });
    f.party.campaign.regions.north.trust = 75; // бонус «Шпилі»: 6 → 7
    ops = recordGeo();
    f.panels.renderGeo();
    expect(ops).toContain('strokeRect(48,0,720,432)');
    expect(vi.mocked(f.deps.ambient.paintGeo).mock.calls.at(-1)![1]).toMatchObject({ range: 7 });
  });

  it('Брама: після «Ключа брами» — портал у клітинці праворуч від вузла і пульс ambient; до нього — нічого', () => {
    const f = makeFixture();
    expect(gateCell(f.party)).toEqual({ x: 9, y: 4 });
    let ops = recordGeo();
    f.panels.renderGeo();
    expect(ops.some((o) => o.startsWith('ellipse(456,216'))).toBe(false);
    expect(vi.mocked(f.deps.ambient.paintGeo).mock.calls.at(-1)![1].gate).toBeUndefined();
    f.party.research.completed.push('rift-anatomy', 'gate-bearing', 'gate-key');
    ops = recordGeo();
    f.panels.renderGeo();
    expect(ops.some((o) => o.startsWith('ellipse(456,216'))).toBe(true);
    expect(vi.mocked(f.deps.ambient.paintGeo).mock.calls.at(-1)![1].gate).toEqual({ x: 9, y: 4 });
    // пауза після поразки фіналу: портал приглушений, пульсу немає
    f.party.campaign.gateReadyAt = f.party.geo.minute + 60;
    ops = recordGeo();
    f.panels.renderGeo();
    expect(ops.some((o) => o.startsWith('ellipse(456,216'))).toBe(true);
    expect(vi.mocked(f.deps.ambient.paintGeo).mock.calls.at(-1)![1].gate).toBeUndefined();
  });

  it('екран поразки: gameOver — так; у бою чи без партії на екрані — ні (аудит PR #516)', () => {
    let battle = false;
    let onScreen = true;
    const f = makeFixture({ isGameOver: () => true, inBattle: () => battle, partyOnScreen: () => onScreen });
    f.panels.renderCampaign();
    expect(document.getElementById('campaign-defeat')!.classList.contains('hidden')).toBe(false);
    battle = true;
    f.panels.renderCampaign();
    expect(document.getElementById('campaign-defeat')!.classList.contains('hidden')).toBe(true);
    battle = false;
    onScreen = false;
    f.panels.renderCampaign();
    expect(document.getElementById('campaign-defeat')!.classList.contains('hidden')).toBe(true);
  });

  it('п45.2 (аудит PR #831): плитка ростера без запасу — без «×0», вимкнена, причина в aria-label', () => {
    const f = makeFixture();
    const s = f.party.roster.soldiers[0]!;
    f.party.workshop.store.grenade = 0;
    f.party.workshop.store.armor = 1;
    f.party.workshop.equipped[s.id] = { armor: false, optics: false, medkit: false, grenade: false, light: true };
    f.panels.renderRoster();
    const g = document.getElementById('btn-equip-' + s.id + '-grenade') as HTMLButtonElement;
    expect([g.textContent, g.disabled, g.getAttribute('aria-pressed')]).toEqual(['', true, 'false']);
    expect(g.getAttribute('aria-label')).toBe('Імпульсна граната — немає на складі, замовте в «Кузні»');
    const a = document.getElementById('btn-equip-' + s.id + '-armor') as HTMLButtonElement;
    expect([a.textContent, a.disabled]).toEqual(['×1', true]);
    expect(a.getAttribute('aria-label')).toBe('Важка броня — оперативник уже в броні, спершу зніміть її');
  });

  it('ростер: кнопка «заряд» — видати зі складу і зняти назад', () => {
    const f = makeFixture();
    const s = f.party.roster.soldiers[0]!;
    f.party.workshop.store['breach-charge'] = 1;
    f.panels.renderRoster();
    const b = document.getElementById('btn-equip-' + s.id + '-charge') as HTMLButtonElement;
    expect(b.textContent).toBe('×1'); // п45.2 (ADR-0285 М1): картинка і «×N» на складі
    expect(b.className).toBe('itm-tile gear-avail'); // ADR-0362: «Спорядити» видасть його цьому бійцеві
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(b.getAttribute('aria-label')).toBe('Пробивний заряд — видати, на складі 1');
    expect(b.querySelector('.itm-icon')!.getAttribute('aria-hidden')).toBe('true');
    expect(b.title).toBe('Спорядити «Пробивний заряд» зі складу — Атака по броньованій цілі — без броні (один раз)');
    b.click();
    expect(f.party.workshop.equipped[s.id]?.charge).toBe(true);
    expect(f.party.workshop.store['breach-charge']).toBe(0);
    f.panels.renderRoster();
    const on = document.getElementById('btn-equip-' + s.id + '-charge') as HTMLButtonElement;
    expect(on.textContent).toBe('✓');
    expect(on.getAttribute('aria-pressed')).toBe('true');
    on.click();
    expect(f.party.workshop.equipped[s.id]?.charge).toBeUndefined();
    expect(f.party.workshop.store['breach-charge']).toBe(1);
  });
});
