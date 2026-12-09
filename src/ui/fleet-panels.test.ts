// @vitest-environment jsdom
// п19.4 (ADR-0159 п. 15; аудит PR #522): панелі середньої колонки з кількома перехоплювачами —
// картки «Перехоплювачі» (погоня, дистанції бою у того, хто в бою, ремонт і модуль за id,
// «Призначити»), «Перехопити» в «Сенсорній сітці» найближчим, контекст-стрічка, «Регіони»
// і шар мапи, рядок купівлі в «Кузні», порада «Наступний крок». Один перехоплювач — як до п19.4.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { advanceTime, detectedProbes, type Probe } from '../core/geo';
import { FIGHTER_MAX_HP, addFighter, fighterInBattle, startIntercept } from '../core/intercept';
import { REGION_IDS, REGION_NAMES, REGION_OF, type RegionId } from '../core/regions';
import { createParty, type Party } from '../core/save';
import { INCIDENT_COLORS, SENSOR_FRAME, initPixelSprites } from '../render';
import { activeFighter, createPanels, fighterBtnId, gunModuleReady, nearestReady, type PanelsDeps } from './panels';
import {
  BONUS_TEXT,
  PATRON_BONUS_TEXT,
  drawRegionsLayer,
  fightersIn,
  OUT_WORD,
  regionRect,
  regionShare,
  renderRegions,
  trustColor,
  trustCss,
} from './regions-panel';
import { NEXT_STEP, nextStep } from './next-step';
import { probeNo } from './text';

const ops: string[] = [];
const recCtx = new Proxy(
  {},
  {
    get: (_t, p) => {
      if (p === 'canvas') return undefined;
      return (...args: unknown[]) => {
        ops.push(String(p) + '(' + args.map((a) => String(a)).join(',') + ')');
        return undefined;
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
    <span id="clock">—</span><span id="threat">—</span><div id="campaign-goal"></div><span id="campaign-progress">—</span><span id="ng-plus" class="hidden"></span>
    <span id="money">—</span><span id="ready">—</span>
    <button id="btn-tick"></button><button id="btn-day"></button><button id="btn-event"></button>
    <span id="econ-rates"></span><button id="btn-hire"></button>
    <section id="geo-panel"><canvas id="geo" width="768" height="432"></canvas></section>
    <div id="ictx" class="hidden"><b id="ictx-target"></b><b id="ictx-status"></b><b id="ictx-round"></b><b id="ictx-fighter"></b><b id="ictx-probe"></b></div>
    <div id="ops"></div><div id="fighter"></div><div id="regions"></div><div id="workshop"></div>
    <span id="money-card">—</span><div id="roster"></div>
    <section id="campaign-victory" class="hidden"><p id="campaign-victory-text"></p><span id="campaign-score"></span><div id="campaign-score-lines"></div><p id="campaign-first-score" class="hidden"></p><button id="btn-ng-plus" class="hidden" disabled></button><button id="btn-hold-city" class="hidden" disabled></button><button id="btn-continue"></button></section>
    <section id="campaign-defeat" class="hidden"><p id="campaign-defeat-text"></p><span id="campaign-defeat-score"></span><div id="campaign-defeat-lines"></div><p id="campaign-defeat-held" class="hidden"></p></section>`;
  (HTMLCanvasElement.prototype as unknown as { getContext: () => CanvasRenderingContext2D }).getContext = () => recCtx;
}

function makeFixture(party: Party, over: Partial<PanelsDeps> = {}) {
  const deps: PanelsDeps = {
    getParty: () => party,
    inBattle: () => false,
    isGameOver: () => false,
    journal: vi.fn(),
    renderAll: vi.fn(),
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
    ambient: { paintGeo: vi.fn() },
    ...over,
  };
  return { deps, panels: createPanels(deps) };
}

// сід 42: тіки до першого виявленого зонда в повітрі
function flyingParty(): { party: Party; probe: Probe } {
  const party = createParty(42);
  for (let i = 0; i < 3000 && !detectedProbes(party.geo).some((u) => u.status === 'летить'); i++) advanceTime(party.geo, 1);
  const probe = detectedProbes(party.geo).find((u) => u.status === 'летить')!;
  expect(probe).toBeDefined();
  return { party, probe };
}

const btn = (id: string): HTMLButtonElement => {
  const b = document.getElementById(id);
  if (!(b instanceof HTMLButtonElement)) throw new Error('немає кнопки ' + id);
  return b;
};

beforeEach(() => {
  ops.length = 0;
  setupDom();
  initPixelSprites((w, h) => ({ width: w, height: h, getContext: () => recCtx }));
});

describe('п19.4: «Перехоплювачі» — картки', () => {
  it('один перехоплювач: картка «№1 · Шпилі» (п39.2, рішення «Як на макеті»), id кнопок без суфікса', () => {
    const { party } = flyingParty();
    const f = makeFixture(party);
    f.panels.renderFighter();
    const cards = document.querySelectorAll('#fighter .fighter-card');
    expect(cards).toHaveLength(1);
    expect(cards[0]!.querySelector('.fc-title')!.textContent).toBe('№1 · Шпилі');
    expect(cards[0]!.querySelector('.fc-state')!.textContent).toBe('боєготовий');
    expect(cards[0]!.querySelector('.fc-hp')!.getAttribute('aria-label')).toBe('HP ' + FIGHTER_MAX_HP + '/' + FIGHTER_MAX_HP);
    expect(cards[0]!.querySelectorAll('.fc-hp s.on')).toHaveLength(FIGHTER_MAX_HP);
    // п28.2 (рішення власника Т.281): погоня обраним «✦ N» — лише в «Операціях» і лише з двома й більше перехоплювачами;
    // п39.2 (ADR-0276 п. 2): у картці «Ангара» — «✦ Перехопити» до найближчого зонда
    expect(document.querySelector('#fighter [id^="btn-chase-"]')).toBeNull();
    expect(btn('btn-hangar-chase-1').textContent).toBe('✦ Перехопити');
    expect(btn('btn-hangar-forge').textContent).toBe('+ новий перехоплювач — у «Кузні» (є 1 з 3)');
    f.panels.renderOperations();
    expect(document.querySelector('[id^="btn-chase-"]')).toBeNull();
    expect(document.querySelectorAll('#ops button.intercept')).toHaveLength(1);
    expect(btn('btn-assign-1').getAttribute('aria-expanded')).toBe('false');
    expect(fighterBtnId('btn-repair', { id: 1 })).toBe('btn-repair');
    expect(fighterBtnId('btn-repair', { id: 3 })).toBe('btn-repair-3');
  });

  it('п39.2: «✦ Перехопити» в картці «Ангара» — startIntercept цього перехоплювача; посилання — openForge', () => {
    const { party, probe } = flyingParty();
    addFighter(party.intercept, party.geo, 'east');
    const openForge = vi.fn();
    const f = makeFixture(party, { openForge });
    f.panels.renderFighter();
    btn('btn-hangar-forge').click();
    expect(openForge).toHaveBeenCalledTimes(1);
    expect(btn('btn-hangar-chase-2').title).toContain('ангара «Промзона»');
    btn('btn-hangar-chase-2').click();
    expect(party.intercept.fighters[1]!.status).toBe('погоня');
    expect(party.intercept.fighters[1]!.targetId).toBe(probe.id);
    expect(party.intercept.fighters[0]!.status).toBe('на базі');
    f.panels.renderFighter();
    // на зонд — один перехоплювач: інший кнопки не має
    expect(document.getElementById('btn-hangar-chase-1')).toBeNull();
    expect(document.querySelector('#fighter-card-2 .fc-state')!.textContent).toBe('погоня: ' + probeNo(probe.id));
    // у погоні картина бази схована — посилання вимкнене
    expect(btn('btn-hangar-forge').disabled).toBe(true);
    expect(btn('btn-hangar-forge').title).toBe('Під час перехоплення картина бази схована');
  });

  it('два: номер і ангар у заголовку; «✦ 2» в «Операціях» — startIntercept з його id, рядок зонда — без кнопок', () => {
    const { party, probe } = flyingParty();
    addFighter(party.intercept, party.geo, 'east');
    const f = makeFixture(party);
    f.panels.renderFighter();
    const titles = [...document.querySelectorAll('#fighter .fc-title')].map((e) => e.textContent);
    expect(titles).toEqual(['№1 · Шпилі', '№2 · Промзона']);
    f.panels.renderOperations();
    expect([...document.querySelectorAll('#ops button.intercept')].map((b) => b.textContent)).toEqual(['✦ Перехопити', '✦ 1', '✦ 2']);
    expect(btn('btn-chase-2-' + probe.id).title).toContain('ангара «Промзона»');
    btn('btn-chase-2-' + probe.id).click();
    expect(party.intercept.fighters[1]!.status).toBe('погоня');
    expect(party.intercept.fighters[1]!.targetId).toBe(probe.id);
    expect(party.intercept.fighters[0]!.status).toBe('на базі');
    expect(f.deps.renderAll).toHaveBeenCalled();
    f.panels.renderFighter();
    f.panels.renderOperations();
    expect(document.querySelector('#ops button')).toBeNull(); // на зонд — один: рядок без кнопок
    expect(document.getElementById('op-probe-' + probe.id)!.textContent).toContain('погоня: перехоплювач 2');
    expect($text()).toContain('погоня: №' + probe.id.replace('probe', ''));
  });

  it('бій другого: дистанції — у його картці, контекст-стрічка показує його номер; раунд іде', () => {
    const { party, probe } = flyingParty();
    addFighter(party.intercept, party.geo, 'east');
    startIntercept(party.intercept, party.geo, probe.id, 2);
    // зближення погонею залежить від траєкторії (сід 42: зонд сідає раніше) — стан бою ставимо так, як його ставить chaseTick
    const two = party.intercept.fighters[1]!;
    two.status = 'бій';
    two.pos = { ...probe.pos };
    party.intercept.activeProbeId = probe.id;
    party.intercept.round = 0;
    const fighter = fighterInBattle(party.intercept);
    expect(fighter?.id).toBe(2);
    const f = makeFixture(party);
    f.panels.renderFighter();
    expect(document.querySelectorAll('#fighter-card-1 button.intercept-range')).toHaveLength(0);
    const ranges = document.querySelectorAll<HTMLButtonElement>('#fighter-card-2 button.intercept-range');
    expect([...ranges].map((b) => b.dataset.choice)).toEqual(['далека', 'середня', 'впритул', 'відступ']);
    expect(activeFighter(party)?.id).toBe(2);
    expect(document.getElementById('ictx')!.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('ictx-fighter')!.textContent).toBe('2 · HP ' + FIGHTER_MAX_HP + '/' + FIGHTER_MAX_HP);
    expect(document.getElementById('ictx-status')!.textContent).toBe('бій');
    const before = party.intercept.log.length;
    ranges[3]!.click(); // відступ
    expect(party.intercept.log.length).toBeGreaterThan(before);
    expect(fighterInBattle(party.intercept)).toBeNull(); // бій другого не зависає
  });

  it('ремонт і модуль — на картці свого перехоплювача, з суфіксом id', () => {
    const party = createParty(42);
    addFighter(party.intercept, party.geo, 'south');
    party.intercept.fighters[1]!.hp = 2;
    party.intercept.fighters[0]!.gunModule = true;
    party.workshop.store['gun-module'] = 1;
    const f = makeFixture(party);
    f.panels.renderFighter();
    expect(document.getElementById('btn-repair')).toBeNull();
    const money = party.econ.money;
    btn('btn-repair-2').click();
    expect(party.intercept.fighters[1]!.status).toBe('ремонт');
    expect(party.econ.money).toBeLessThan(money);
    expect(document.getElementById('btn-gun-remove')).not.toBeNull(); // у першого — «Зняти»
    expect(gunModuleReady(party)).toBe(false); // другий у ремонті — не на базі
    party.intercept.fighters[1]!.status = 'на базі';
    expect(gunModuleReady(party)).toBe(true);
    f.panels.renderFighter();
    btn('btn-gun-install-2').click();
    expect(party.intercept.fighters[1]!.gunModule).toBe(true);
    expect(party.workshop.store['gun-module']).toBe(0);
  });

  it('«Призначити»: клік розгортає три інші регіони, клік по регіону — перебазування і згортання', () => {
    const party = createParty(42);
    addFighter(party.intercept, party.geo, 'east');
    party.campaign.regions.west.out = true;
    party.campaign.regions.west.trust = 0;
    const f = makeFixture(party);
    f.panels.renderFighter();
    btn('btn-assign-2').click();
    f.panels.renderFighter();
    expect(btn('btn-assign-2').getAttribute('aria-expanded')).toBe('true');
    const opts = [...document.querySelectorAll('#fighter-card-2 .assign-row button')].map((b) => b.textContent);
    expect(opts).toEqual(['→ Порт (район вийшов)', '→ Шпилі', '→ Нетрі']);
    btn('btn-assign-2-south').click();
    expect(party.intercept.fighters[1]!.region).toBe('south');
    f.panels.renderFighter();
    expect(document.querySelector('#fighter-card-2 .assign-row')).toBeNull();
    expect(document.querySelector('#fighter-card-2 .fc-title')!.textContent).toBe('№2 · Нетрі');
  });

  it('у погоні «Призначити» немає; у тактичному бою кнопки вимкнені', () => {
    const { party, probe } = flyingParty();
    addFighter(party.intercept, party.geo, 'east');
    startIntercept(party.intercept, party.geo, probe.id, 1);
    makeFixture(party).panels.renderFighter();
    expect(document.getElementById('btn-assign-1')).toBeNull();
    expect(btn('btn-assign-2').disabled).toBe(false);
    setupDom();
    makeFixture(party, { inBattle: () => true }).panels.renderFighter();
    expect(btn('btn-assign-2').disabled).toBe(true);
  });
});

describe('аудит PR #523: стан панелі і прокрутка до бою', () => {
  it('розгорнутий «Призначити» скидається з новою партією і після вильоту', () => {
    const { party, probe } = flyingParty();
    const f = makeFixture(party);
    f.panels.renderFighter();
    btn('btn-assign-1').click();
    f.panels.renderFighter();
    expect(document.querySelector('#fighter-card-1 .assign-row')).not.toBeNull();
    startIntercept(party.intercept, party.geo, probe.id);
    f.panels.renderFighter();
    party.intercept.fighters[0]!.status = 'на базі'; // повернувся — ряд не розгортається сам
    f.panels.renderFighter();
    expect(document.querySelector('#fighter-card-1 .assign-row')).toBeNull();
    btn('btn-assign-1').click();
    let current = party;
    const g = makeFixture(party, { getParty: () => current });
    g.panels.renderFighter();
    btn('btn-assign-1').click();
    g.panels.renderFighter();
    expect(document.querySelector('#fighter-card-1 .assign-row')).not.toBeNull();
    current = createParty(7); // нова партія — той самий id перехоплювача
    g.panels.renderFighter();
    expect(document.querySelector('#fighter-card-1 .assign-row')).toBeNull();
  });

  it("початок повітряного бою — картка того, хто б'ється, прокручується у видиму частину (раз на бій)", () => {
    const { party, probe } = flyingParty();
    addFighter(party.intercept, party.geo, 'east');
    const spy = vi.fn();
    (HTMLElement.prototype as unknown as { scrollIntoView: unknown }).scrollIntoView = spy;
    const f = makeFixture(party);
    f.panels.renderFighter();
    expect(spy).not.toHaveBeenCalled();
    startIntercept(party.intercept, party.geo, probe.id, 2);
    party.intercept.fighters[1]!.status = 'бій';
    party.intercept.activeProbeId = probe.id;
    f.panels.renderFighter();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.contexts[0]).toBe(document.getElementById('fighter-card-2'));
    f.panels.renderFighter(); // наступні раунди — без прокрутки
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('аудит PR #524: зонд, що сів на клітинку ангара, малюється поверх ангара', () => {
    const { party, probe } = flyingParty();
    addFighter(party.intercept, party.geo, 'south');
    probe.pos = { x: 8, y: 7 }; // клітинка ангара «Нетрі»
    probe.status = 'приземлився';
    const f = makeFixture(party);
    f.panels.renderGeo();
    ops.length = 0;
    f.panels.renderGeo();
    const hangar = ops.indexOf('arc(408,368,15,' + Math.PI + ',0)');
    const probeOp = ops.findIndex(
      (o) => o.startsWith('drawImage(') && o.includes(',' + (8 * 48 + 24 - 12) + ',' + (7 * 48 + 24 - 12) + ',')
    );
    expect(hangar).toBeGreaterThanOrEqual(0);
    expect(probeOp).toBeGreaterThan(hangar);
  });

  it('маркер мапи — і в погоні другого (крило в клітинці погоні; ангар «Нетрі» лишається)', () => {
    const { party, probe } = flyingParty();
    const f = makeFixture(party);
    const wings = (): string[] => {
      f.panels.renderGeo();
      ops.length = 0;
      f.panels.renderGeo();
      return ops.filter((o) => o.startsWith('drawImage('));
    };
    const hangars = (): string[] => ops.filter((o) => o.startsWith('arc(')); // ангар кодом — склепіння (без аркуша значків)
    const base = wings().length;
    addFighter(party.intercept, party.geo, 'south');
    expect(wings().length).toBe(base); // п19.5: на базі — «в ангарі», крила немає
    expect(hangars()).toEqual(['arc(408,368,15,' + Math.PI + ',0)']); // ангар «Нетрі» (8, 7)
    startIntercept(party.intercept, party.geo, probe.id, 2);
    party.intercept.fighters[1]!.pos = { x: 3, y: 3 };
    const chase = wings();
    expect(chase.length).toBe(base + 1);
    expect(chase.some((o) => o.includes(',' + (3 * 48 + 24 - 12) + ','))).toBe(true); // центр клітинки (3, 3), спрайт 24 px
    expect(hangars()).toHaveLength(1); // ангар на місці й під час погоні
  });
});

describe('п19.4: «Перехопити» в «Операціях» (п28.2; до п28.2 — «Сенсорна сітка») — найближчий боєготовий', () => {
  // аудит PR #523: зонд ставимо явно ближче до ангара «Порт» (2, 4), ніж до вузла (8, 4) — інакше нічия
  it('ангар, ближчий до зонда, піднімається; за рівної відстані — менший id', () => {
    const { party, probe } = flyingParty();
    addFighter(party.intercept, party.geo, 'west');
    probe.pos = { x: 1, y: 4 };
    const pick = nearestReady(party, probe)!;
    expect(pick.id).toBe(2);
    probe.pos = { x: 5, y: 4 }; // 3 від обох ангарів
    expect(nearestReady(party, probe)!.id).toBe(1);
    probe.pos = { x: 1, y: 4 };
    const f = makeFixture(party);
    f.panels.renderOperations();
    const ib = document.querySelector<HTMLButtonElement>('#ops button.intercept')!;
    expect(ib.disabled).toBe(false);
    expect(ib.title).toBe('Підняти перехоплювач ' + pick.id + ' з ангара «' + nameOf(pick.region) + '» на перехоплення');
    ib.click();
    expect(party.intercept.fighters.find((x) => x.id === pick.id)!.status).toBe('погоня');
  });

  it('усі пошкоджені — кнопка вимкнена з причиною; один у погоні на інший зонд — інший бере', () => {
    const { party, probe } = flyingParty();
    addFighter(party.intercept, party.geo, 'east');
    for (const x of party.intercept.fighters) x.hp = 1;
    expect(nearestReady(party, probe)).toBeNull();
    makeFixture(party).panels.renderOperations();
    const ib = document.querySelector<HTMLButtonElement>('#ops button.intercept')!;
    expect(ib.disabled).toBe(true);
    expect(ib.title).toBe('Перехоплювач пошкоджений — спочатку ремонт');
    party.intercept.fighters[1]!.hp = FIGHTER_MAX_HP;
    party.intercept.fighters[0]!.status = 'погоня';
    party.intercept.fighters[0]!.targetId = 'інший';
    setupDom();
    makeFixture(party).panels.renderOperations();
    expect(document.querySelector<HTMLButtonElement>('#ops button.intercept')!.disabled).toBe(false); // аудит PR #522: не лише [0]
  });
});

describe('п19.4: «Регіони» і шар мапи', () => {
  // п30.5 (ADR-0250; рішення власника «Як в ADR»): союзники рядком під дотацією; покровитель — у підказці району
  it('п30.5: «Союзники: …» під дотацією; покровитель і союз — у підказці рядка району', () => {
    const party = createParty(42);
    setupDom();
    renderRegions(party);
    expect(document.getElementById('regions-allies')).toBeNull();
    party.campaign.allies = ['curator'];
    party.campaign.regions.north.ally = true;
    party.campaign.regions.west.patron = true;
    renderRegions(party);
    expect(document.getElementById('regions-allies')!.textContent).toBe('Союзники: Ярема · голова Шпилів');
    expect(document.getElementById('regions-total')!.nextElementSibling!.id).toBe('regions-allies');
    expect(document.getElementById('region-north')!.title).toMatch(/ · союз$/);
    expect(document.getElementById('region-west')!.title).toMatch(/ · покровитель: втрати довіри інших районів ×1,5$/);
    expect(document.querySelector('#region-west .rg-bonus')!.textContent).toBe('★★');
  });

  // п31.3 (ADR-0261 п. 3, набір 1; EARS 3): значок союзу — два кільця біля назви району з головою-союзником
  it('п31.3: значок союзу біля назви лише в району-союзника; підказка «союз»; рядок «Союзники» лишається', () => {
    const party = createParty(42);
    setupDom();
    renderRegions(party);
    expect(document.querySelectorAll('#regions .rg-ally')).toHaveLength(0);
    party.campaign.regions.north.ally = true;
    renderRegions(party);
    const icons = [...document.querySelectorAll('#regions .rg-ally')];
    expect(icons).toHaveLength(1);
    const icon = document.querySelector('#region-north .rg-name .rg-ally')!;
    expect(icon.getAttribute('aria-label')).toBe('союз');
    expect(icon.querySelector('title')!.textContent).toBe('союз');
    expect(icon.querySelectorAll('circle')).toHaveLength(2);
    expect(icon.getAttribute('width')).toBe('16');
    expect(document.getElementById('regions-allies')!.textContent).toContain('голова Шпилів');
    // порядок: назва, ★ бонусу (союзник має бонус за будь-якої довіри), значок союзу
    const kids = [...document.querySelector('#region-north .rg-name')!.children].map((e) => e.getAttribute('class'));
    expect(kids.slice(0, 2)).toEqual(['rg-bonus', 'rg-ally']);
    // район вийшов — значок лишається (союзник є, EARS 3), CSS приглушує його разом із назвою
    party.campaign.regions.north.out = true;
    renderRegions(party);
    expect(document.getElementById('region-north')!.classList.contains('out')).toBe(true);
    expect(document.querySelectorAll('#region-north .rg-ally')).toHaveLength(1);
  });

  it('рядок на регіон: смуга, довіра, частка дотації, ангар; вийшов — «✗» і «вийшов»; сума — дотація ядра', () => {
    const party = createParty(42);
    addFighter(party.intercept, party.geo, 'east');
    addFighter(party.intercept, party.geo, 'east');
    party.campaign.regions.north.trust = 55;
    party.campaign.regions.south.trust = 0;
    party.campaign.regions.south.out = true;
    renderRegions(party);
    const rows = [...document.querySelectorAll('#regions .region')];
    expect(rows.map((r) => r.id)).toEqual(REGION_IDS.map((id) => 'region-' + id));
    expect(document.querySelector('#region-north .rg-trust')!.textContent).toBe('55');
    expect(document.querySelector('#region-north .rg-share')!.textContent).toBe(regionShare(party, 'north') + '/добу');
    expect(regionShare(party, 'north')).toBe(10); // 75 × 55 / 400 = 10,3
    expect(document.querySelector<HTMLElement>('#region-north .rg-bar i')!.style.width).toBe('55%');
    expect(document.querySelector('#region-east .rg-hangar')!.textContent).toBe('✈2');
    expect(document.querySelector('#region-north .rg-hangar')!.textContent).toBe('✈');
    expect(document.querySelector('#region-west .rg-hangar')).toBeNull();
    expect(fightersIn(party, 'east')).toBe(2);
    expect(document.getElementById('region-south')!.classList.contains('out')).toBe(true);
    expect(document.querySelector('#region-south .rg-trust')!.textContent).toBe('✗');
    expect(document.querySelector('#region-south .rg-share')!.textContent).toBe('вийшли'); // «Нетрі» — множина (п21.7)
    expect(regionShare(party, 'south')).toBe(0);
    expect(document.getElementById('regions-total')!.textContent).toBe('Дотація разом: 48/добу'); // 75 × 255 / 400 = 47,8
  });

  // п23.2 (ADR-0193, рішення власника «Значок ★ і підказка»): ★ біля назви, поки бонус діє; підказка рядка — слова бонусу
  // або поріг; район, що вийшов, — без ★ і без бонусу в підказці.
  it('п23.2: бонус довіри — ★ і підказка; нижче порога 75 — «бонус з довіри 75»; вийшов — без ★', () => {
    const party = createParty(42);
    party.campaign.regions.east.trust = 75;
    party.campaign.regions.north.trust = 74;
    party.campaign.regions.south.trust = 0;
    party.campaign.regions.south.out = true;
    setupDom();
    renderRegions(party);
    const star = (id: string): Element | null => document.querySelector('#region-' + id + ' .rg-bonus');
    expect(star('west')!.textContent).toBe('★');
    expect(star('west')!.getAttribute('title')).toBe('Бонус: вироби «Кузні» −20 %');
    expect(star('east')!.getAttribute('title')).toBe('Бонус: черга «Кузні» −25 % часу');
    expect(star('north')).toBeNull();
    expect(star('south')).toBeNull();
    const title = (id: string): string => document.getElementById('region-' + id)!.title;
    expect(title('west')).toBe(
      'Порт: довіра 100 з 100 · частка дотації ' + regionShare(party, 'west') + '/добу · бонус: вироби «Кузні» −20 %'
    );
    expect(title('north')).toBe('Шпилі: довіра 74 з 100 · частка дотації ' + regionShare(party, 'north') + '/добу · бонус з довіри 75');
    expect(title('south')).toBe('Нетрі: район вийшов — дотації немає');
    expect(BONUS_TEXT).toEqual({
      west: 'вироби «Кузні» −20 %',
      north: 'радар вузла +1',
      east: 'черга «Кузні» −25 % часу',
      south: 'вербування −20 %',
    });
  });

  it('п30.3 (ADR-0248): район-покровитель — ★★ і подвоєний бонус у підказці', () => {
    const party = createParty(42);
    party.campaign.regions.east.patron = true;
    setupDom();
    renderRegions(party);
    const star = document.querySelector('#region-east .rg-bonus')!;
    expect(star.textContent).toBe('★★');
    expect(star.getAttribute('title')).toBe('Бонус: черга «Кузні» −50 % часу (покровитель)');
    expect(document.querySelector('#region-west .rg-bonus')!.textContent).toBe('★');
    expect(Object.values(PATRON_BONUS_TEXT)).toHaveLength(4);
  });

  it('п21.7: статус району, що вийшов, — у роді й числі назви', () => {
    expect(REGION_IDS.map((id) => REGION_NAMES[id] + ' ' + OUT_WORD[id])).toEqual([
      'Порт вийшов',
      'Шпилі вийшли',
      'Промзона вийшла',
      'Нетрі вийшли',
    ]);
  });

  it('колір довіри — межі 70 і 40', () => {
    expect([100, 70, 69, 40, 39, 0].map((t) => trustColor(t))).toEqual(['#00e5ff', '#00e5ff', '#ffb454', '#ffb454', '#ff6b6b', '#ff6b6b']);
    // п28.4 (ADR-0231): смуга в панелі — змінні теми, ті самі межі (мапа — trustColor)
    const v = ['rgb(var(--accent))', 'rgb(var(--action))', '#ff6b6b'];
    expect([100, 70, 69, 40, 39, 0].map(trustCss)).toEqual([v[0], v[0], v[1], v[1], v[2], v[2]]);
  });

  it('regionRect — прямокутник, у якому кожна клітинка свого регіону', () => {
    let cells = 0;
    for (const id of REGION_IDS) {
      const r = regionRect(id);
      for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) expect(REGION_OF[y]![x]).toBe(id);
      cells += (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
    }
    expect(cells).toBe(16 * 9);
  });

  it('шар мапи: пунктир меж, підписи з довірою, затемнення регіону, що вийшов', () => {
    const party = createParty(42);
    party.campaign.regions.east.trust = 0;
    party.campaign.regions.east.out = true;
    party.campaign.regions.west.trust = 30;
    drawRegionsLayer(recCtx, party, 48);
    expect(ops).toContain('setLineDash(6,5)');
    expect(ops.filter((o) => o.startsWith('fillText('))).toEqual([
      'fillText(Порт 30,6,6)',
      'fillText(Шпилі 100,246,6)',
      'fillText(Промзона ✗,582,6)',
      'fillText(Нетрі 100,246,246)',
    ]);
    expect(ops).toContain('fillRect(576,0,192,432)'); // «Промзона» вийшов — затемнено
    // межа Захід | Північ — вертикаль x = 5 × 48 на кожному рядку
    for (let y = 0; y < 9; y++) expect(ops).toContain('moveTo(240,' + y * 48 + ')');
  });

  it('renderGeo (п19.5): перехоплювач в ангарі не «Шпилі» — значок ангара на його клітинці, крила немає; у вузлі — ні того, ні того', () => {
    const party = createParty(42);
    const f = makeFixture(party);
    const draws = (): { images: number; hangars: string[] } => {
      f.panels.renderGeo(); // перший кадр гріє кеш спрайтів — рахуємо другий
      ops.length = 0;
      f.panels.renderGeo();
      return { images: ops.filter((o) => o.startsWith('drawImage(')).length, hangars: ops.filter((o) => o.startsWith('arc(')) };
    };
    const one = draws();
    expect(one.hangars).toEqual([]);
    addFighter(party.intercept, party.geo, 'east');
    expect(draws()).toEqual({ images: one.images, hangars: ['arc(648,224,15,' + Math.PI + ',0)'] }); // ангар «Промзона» (13, 4)
    party.intercept.fighters[1]!.status = 'ремонт';
    party.intercept.fighters[1]!.repairTicksLeft = 4;
    expect(draws()).toEqual({ images: one.images, hangars: ['arc(648,224,15,' + Math.PI + ',0)'] }); // у ремонті — теж «в ангарі», без крила
    party.intercept.fighters[1]!.status = 'на базі';
    delete party.intercept.fighters[1]!.repairTicksLeft;
    addFighter(party.intercept, party.geo, 'east');
    expect(draws().hangars).toHaveLength(1); // два в одному ангарі — один значок
    party.intercept.fighters[1]!.region = 'north';
    party.intercept.fighters[2]!.region = 'north';
    expect(draws()).toEqual(one); // в ангарі вузла — у спрайті вузла
  });

  it('renderGeo (п23.6, ADR-0197): рамка сенсора — навколо ангара з перехоплювачем, крім «Шпилів» (вузол)', () => {
    const party = createParty(42);
    const f = makeFixture(party);
    const frames = (): string[] => {
      ops.length = 0;
      f.panels.renderGeo();
      const i = ops.indexOf('strokeStyle=' + SENSOR_FRAME);
      return ops.filter((o, k) => o.startsWith('strokeRect(') && k > i && i >= 0);
    };
    expect(frames()).toEqual([]); // перехоплювач у вузлі — сенсора немає
    addFighter(party.intercept, party.geo, 'south'); // Нетрі (8, 7): рамка 5 × 5, по вертикалі — до краю канви
    expect(frames()[0]).toBe('strokeRect(288,240,240,192)');
    addFighter(party.intercept, party.geo, 'west'); // Порт (2, 4)
    expect(frames().slice(0, 2)).toEqual(['strokeRect(0,96,240,240)', 'strokeRect(288,240,240,192)']);
  });

  it('renderGeo (п23.6): значок інциденту — у клітинці інциденту, під зондами', () => {
    const party = createParty(42);
    const f = makeFixture(party);
    party.campaign.incidents.list = [{ id: 'incident1', type: 'якір', region: 'east', pos: { x: 12, y: 2 }, spawnedAt: 0, expiresAt: 720 }];
    ops.length = 0;
    f.panels.renderGeo();
    expect(ops).toContain('strokeStyle=' + INCIDENT_COLORS.якір);
    expect(ops).toContain('moveTo(600,' + (120 - 48 * 0.3) + ')');
  });
});

describe('п19.4: «Наступний крок» з кількома перехоплювачами', () => {
  const GEO = { inBattle: false, gameOver: false };
  it('перший у погоні, другий боєготовий, інший зонд у повітрі — «перехопіть»', () => {
    const { party, probe } = flyingParty();
    addFighter(party.intercept, party.geo, 'east');
    party.intercept.fighters[0]!.status = 'погоня';
    party.intercept.fighters[0]!.targetId = 'інший';
    expect(nextStep(party, GEO)?.text).toBe(NEXT_STEP.inAir);
    party.intercept.fighters[1]!.status = 'погоня';
    party.intercept.fighters[1]!.targetId = probe.id; // зонд уже переслідують
    expect(nextStep(party, GEO)?.text).not.toBe(NEXT_STEP.inAir);
  });

  it('ремонт і модуль другого — ціль з його суфіксом, без вкладки', () => {
    const party = createParty(42);
    addFighter(party.intercept, party.geo, 'east');
    party.intercept.fighters[1]!.hp = 1;
    expect(nextStep(party, GEO)?.target).toEqual({ id: 'btn-repair-2' });
    party.intercept.fighters[0]!.gunModule = true;
    party.workshop.store['gun-module'] = 1;
    expect(nextStep(party, GEO)?.target).toEqual({ id: 'btn-gun-install-2' });
  });
});

function $text(): string {
  return document.getElementById('fighter')!.textContent ?? '';
}
function nameOf(r: RegionId): string {
  return { west: 'Порт', north: 'Шпилі', east: 'Промзона', south: 'Нетрі' }[r];
}
