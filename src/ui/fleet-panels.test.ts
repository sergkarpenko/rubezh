// @vitest-environment jsdom
// п19.4 (ADR-0159 п. 15; аудит PR #522): панелі середньої колонки з кількома перехоплювачами —
// картки «Перехоплювачі» (погоня, ремонт і модуль за id,
// «Призначити»), «Перехопити» в «Сенсорній сітці» найближчим, контекст-стрічка, регіони (п42.3: картка району — region-card.test.ts)
// і шар мапи, рядок купівлі в «Кузні», порада «Наступний крок». Один перехоплювач — як до п19.4.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { advanceTime, detectedProbes, type Probe } from '../core/geo';
import { FIGHTER_MAX_HP, addFighter, fighterInBattle, interceptRound, startIntercept } from '../core/intercept';
import { airFieldView } from './air-field';
import { REGION_IDS, REGION_NAMES, REGION_OF, type RegionId } from '../core/regions';
import { createParty, type Party } from '../core/save';
import { INCIDENT_COLORS, SENSOR_FRAME, initPixelSprites } from '../render';
import { activeFighter, createPanels, fighterBtnId, gunModuleReady, nearestReady, type PanelsDeps } from './panels';
import { drawRegionsLayer, OUT_WORD, regionRect, trustColor, trustCss } from './regions-panel';
import { NEXT_STEP, nextStep } from './next-step';
import { probeNo } from './text';
import { callsignText } from './core-names';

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
    <span id="money-chip"><span id="money">—</span><span id="money-rate"></span></span><span id="ready">—</span>
    <button id="btn-tick"></button><button id="btn-day"></button><button id="btn-event"></button>
    <button id="btn-hire"></button>
    <section id="geo-panel"><canvas id="geo" width="768" height="432"></canvas></section>
    <div id="ictx" class="hidden"><b id="ictx-target"></b><b id="ictx-status"></b><b id="ictx-fighter"></b></div>
    <div id="ops"></div><div id="fighter"></div><div id="workshop"></div>
    <div id="roster"></div>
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
    // #1047 (рішення власника «А · Порожній слот»): слот — назва й лічильник, «＋» і силует — без тексту
    expect(btn('btn-hangar-forge').querySelector('b')!.textContent).toBe('Новий перехоплювач');
    expect(btn('btn-hangar-forge').querySelector('small')!.textContent).toBe('у «Кузні» · в ангарі 1 з 3');
    expect(btn('btn-hangar-forge').getAttribute('aria-label')).toBe('Новий перехоплювач, у «Кузні» · в ангарі 1 з 3');
    expect(btn('btn-hangar-forge').querySelector('.fc-slot')!.getAttribute('aria-hidden')).toBe('true');
    f.panels.renderOperations();
    expect(document.querySelector('[id^="btn-chase-"]')).toBeNull();
    expect(document.querySelectorAll('#ops button.intercept')).toHaveLength(1);
    expect(btn('btn-assign-1').getAttribute('aria-expanded')).toBe('false');
    expect(btn('btn-assign-1').querySelector('svg.btn-icon')).not.toBeNull(); // #1057: значок замість «⇄»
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

  it('#1047: ангар повний (3 з 3, разом із замовленими) — порожнього слота немає', () => {
    const { party } = flyingParty();
    addFighter(party.intercept, party.geo, 'east');
    const f = makeFixture(party);
    f.panels.renderFighter();
    expect(btn('btn-hangar-forge').querySelector('small')!.textContent).toBe('у «Кузні» · в ангарі 2 з 3');
    addFighter(party.intercept, party.geo, 'south');
    f.panels.renderFighter();
    expect(document.getElementById('btn-hangar-forge')).toBeNull();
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

  it('бій другого: поле перехоплення показує його (п62.2), у картках дистанцій немає; раунд іде', () => {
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
    // п62.2 (ADR-0322 п. 4): дистанції — на полі перехоплення, не в картках; стрічка — лише для погоні
    expect(document.querySelectorAll('button.intercept-range')).toHaveLength(0);
    expect(activeFighter(party)?.id).toBe(2);
    expect(document.getElementById('ictx')!.classList.contains('hidden')).toBe(true);
    const field = airFieldView(party, 2)!;
    expect(field.fighterMax).toBe(FIGHTER_MAX_HP);
    expect(field.round).toBe(0);
    interceptRound(party.intercept, party.geo, 'відступ');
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

  // ADR-0362 EARS 8, 15
  it('три слоти модулів за будь-якого складу: порожній — підказкою, не кнопкою; є на складі — кнопка з контуром; число — на заголовку', () => {
    const party = createParty(42);
    addFighter(party.intercept, party.geo, 'south');
    document.getElementById('fighter')!.insertAdjacentHTML('beforebegin', '<h2>Ангар</h2>');
    const f = makeFixture(party);
    const slots = (i: number): string[] =>
      [...document.querySelectorAll('#fighter .fighter-card')[i]!.querySelectorAll('.fc-mods > .fc-mod')].map((x) => x.id || x.className);
    const head = (): string => document.querySelector('h2')!.textContent;
    f.panels.renderFighter();
    const empty = 'fc-mod fc-empty';
    expect([slots(0), slots(1), head()]).toEqual([[empty, empty, empty], [empty, empty, empty], 'Ангар']);
    const first = document.querySelector<HTMLElement>('.fc-empty')!;
    expect([first.tagName, first.getAttribute('aria-label')]).toEqual([
      'SPAN',
      'Вільний слот: «Гарматний модуль перехоплювача» — у «Кузні»',
    ]);
    expect(first.title).toBe('Вільний слот: «Гарматний модуль перехоплювача» — у «Кузні»');
    expect([...document.querySelectorAll<HTMLElement>('#fighter-card-1 .fc-empty')].slice(1).map((x) => x.title)).toEqual([
      'Вільний слот: «Бронеплити» — у «Кузні»',
      'Вільний слот: «Сенсорна щогла» — у «Кузні»',
    ]);

    party.workshop.store['armor-plates'] = 1;
    party.intercept.fighters[1]!.system = 'mast';
    party.intercept.fighters[1]!.pilot.downed = 99;
    f.panels.renderFighter();
    f.panels.renderFighter(); // повторний показ числа не подвоює
    expect(slots(0)).toEqual([empty, 'btn-plates-install', empty]);
    expect(slots(1)).toEqual([empty, 'btn-plates-install-2', 'btn-mast-remove-2']);
    expect([...document.querySelectorAll('.gear-avail')].map((x) => x.id)).toEqual(['btn-plates-install', 'btn-plates-install-2']);
    expect(head()).toBe('Ангар3'); // два слоти й пілот
    expect(document.getElementById('hangar-pending')!.getAttribute('aria-label')).toBe('Чекають дії: 3');
    // «Форсаж» на складі до зайнятої «системи» — кнопка без контуру: слот не вільний
    party.workshop.store.afterburner = 1;
    f.panels.renderFighter();
    expect(slots(1)).toHaveLength(4);
    expect(btn('btn-afterburner-install-2').classList.contains('gear-avail')).toBe(false);
    btn('btn-plates-install').click();
    f.panels.renderFighter();
    expect(head()).toBe('Ангар2'); // «система» першого й пілот другого
  });

  it('ADR-0364 п. 10: плитка на кожну машину; тап обирає без перемальовування; вибір тримається до іншої партії', () => {
    const party = createParty(42);
    const f = makeFixture(party);
    const tiles = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#fighter-picks > button')];
    const shown = (): string[] => [...document.querySelectorAll('.fighter-card:not(.fc-off)')].map((c) => c.id);
    const pressed = (): (string | null)[] => tiles().map((b) => b.getAttribute('aria-pressed'));
    f.panels.renderFighter();
    expect([tiles(), shown()]).toEqual([[], ['fighter-card-1']]); // одна машина — без плиток
    addFighter(party.intercept, party.geo, 'south');
    addFighter(party.intercept, party.geo, 'east');
    party.intercept.fighters[0]!.gunModule = true;
    party.intercept.fighters[1]!.hp = 2;
    party.workshop.store['gun-module'] = 1;
    f.panels.renderFighter();
    f.panels.renderFighter(); // повторний показ плиток не подвоює
    expect(document.getElementById('fighter')!.previousElementSibling!.id).toBe('fighter-picks');
    expect(tiles().map((b) => b.getAttribute('aria-label'))).toEqual([
      '№1 · Шпилі · HP 4/4',
      '№2 · Нетрі · HP 2/4 · Чекають дії: 1',
      '№3 · Промзона · HP 4/4 · Чекають дії: 1',
    ]);
    expect(tiles().map((b) => b.querySelector('.fp-dot') !== null)).toEqual([false, true, true]);
    expect(tiles()[1]!.querySelector('.fc-pic')!.className).toBe('fc-pic hurt');
    expect([shown(), pressed()]).toEqual([['fighter-card-1'], ['true', 'false', 'false']]);
    const tile = tiles()[2]!;
    tile.focus();
    tile.click();
    expect([shown(), pressed(), document.activeElement]).toEqual([['fighter-card-3'], ['false', 'false', 'true'], tile]);
    f.panels.renderFighter();
    expect([shown(), pressed()]).toEqual([['fighter-card-3'], ['false', 'false', 'true']]);
    f.panels.pickFighterOf(btn('btn-repair-2')); // перехід до кнопки машини — її картка
    expect(shown()).toEqual(['fighter-card-2']);
    f.panels.pickFighterOf(document.getElementById('fighter')!); // до панелі — вибір той самий
    expect(shown()).toEqual(['fighter-card-2']);
    const other = createParty(43);
    addFighter(other.intercept, other.geo, 'south');
    f.deps.getParty = () => other;
    f.panels.renderFighter();
    expect(shown()).toEqual(['fighter-card-1']);
  });

  it('п67.4 (ADR-0329): картинка машини в картці — зі щоглою чи форсажем з fighter-systems, без модуля — fighter-cards', () => {
    const party = createParty(42);
    addFighter(party.intercept, party.geo, 'south');
    addFighter(party.intercept, party.geo, 'east');
    party.intercept.fighters[0]!.system = 'mast';
    party.intercept.fighters[1]!.system = 'afterburner';
    party.intercept.fighters[1]!.hp = 2;
    const f = makeFixture(party);
    f.panels.renderFighter();
    const pic = (n: number): HTMLElement => document.querySelector<HTMLElement>('#fighter-card-' + n + ' .fc-pic')!;
    expect(pic(1).className).toBe('fc-pic sys-mast');
    expect(pic(1).style.backgroundImage).toContain('fighter-systems');
    expect(pic(2).className).toBe('fc-pic hurt sys-afterburner'); // пошкоджений кадр рядка форсажу
    expect(pic(2).style.backgroundImage).toContain('fighter-systems');
    expect(pic(3).className).toBe('fc-pic');
    expect(pic(3).style.backgroundImage).toContain('fighter-cards');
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
    expect(opts).toEqual(['Порт (район вийшов) сенсор +15', 'Шпилі резерв', 'Нетрі резерв']); // #1057: дія — у підписі над кнопками; #1109: другим рядком — що дасть ангар
    expect(document.querySelector('#fighter-card-2 .assign-row')!.getAttribute('aria-labelledby')).toBe('assign-hint-2');
    expect(document.querySelector('#fighter-card-2 .assign-hint')!.textContent).toBe('Перебазувати №2 в ангар (безкоштовно, одразу):');
    btn('btn-assign-2-south').click();
    expect(party.intercept.fighters[1]!.region).toBe('south');
    f.panels.renderFighter();
    expect(document.querySelector('#fighter-card-2 .assign-row')).toBeNull();
    expect(document.querySelector('#fighter-card-2 .fc-title')!.textContent).toBe('№2 · Нетрі резерв'); // #1109: друга в радарі вузла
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

describe('п19.4: регіони і шар мапи', () => {
  // п42.3 (ADR-0281, Р-А): панель «Райони» прибрано — її дані в картці району тапом (src/ui/region-card.test.ts)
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
    const v = ['rgb(var(--accent))', 'rgb(var(--action))', 'rgb(var(--bad-71))'];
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
    // п67.3: порядок рамок — за id машин (hangarSensors ядра)
    expect(frames().slice(0, 2)).toEqual(['strokeRect(288,240,240,192)', 'strokeRect(0,96,240,240)']);
    party.intercept.fighters[2].system = 'mast'; // п67.3 (ADR-0329, друга картка п. 4): зі щоглою — рамка 7 × 7
    // замикання по X: стовпчик −1 — це 15, рамка продовжується з правого краю (канва 16 × 48)
    expect(frames().slice(0, 3)).toEqual(['strokeRect(288,240,240,192)', 'strokeRect(-48,48,336,336)', 'strokeRect(720,48,336,336)']);
    // і з правого краю: східний ангар (13, 4) зі щоглою — стовпчик 16 це 0
    party.intercept.fighters[2].region = 'east';
    expect(frames().slice(1, 3)).toEqual(['strokeRect(480,48,336,336)', 'strokeRect(-288,48,336,336)']);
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

// п69.3 (Т.662, ADR-0332 перелік п. 1–2, 10; картка п69.3): «✦✦ Ланкою», позначки ланки в «Операціях» і «Ангарі»
describe('п69.3: ланка в «Операціях» і «Ангарі»', () => {
  it('дві боєготові в одному ангарі — «✦✦ Ланкою» з підказкою позивними; у різних ангарах — кнопки немає', () => {
    const { party, probe } = flyingParty();
    addFighter(party.intercept, party.geo, 'east');
    makeFixture(party).panels.renderOperations();
    expect(document.getElementById('btn-wing-' + probe.id)).toBeNull();
    addFighter(party.intercept, party.geo, 'north');
    setupDom();
    makeFixture(party).panels.renderOperations();
    const b = btn('btn-wing-' + probe.id);
    expect(b.textContent).toBe('✦✦ Ланкою');
    const call = (i: number) => '«' + callsignText(party.intercept.fighters[i].pilot.callsign) + '»';
    expect(b.title).toBe('Підняти ланку з ангара «Шпилі»: ' + call(0) + ' — ведучий, ' + call(2) + ' — ведений');
    expect(b.getAttribute('aria-label')).toBeNull(); // ім'я — видимий текст
    expect(b.previousElementSibling?.id).toBe('btn-intercept-' + probe.id); // одразу після «✦ Перехопити»
  });

  it('пара в дальньому ангарі — ведучий з неї, хоч ближча машина сама в ангарі', () => {
    const { party, probe } = flyingParty();
    for (const r of ['east', 'east'] as const) addFighter(party.intercept, party.geo, r);
    probe.pos = { x: 8, y: 4 }; // на вузлі: машина 1 найближча, але без пари
    makeFixture(party).panels.renderOperations();
    btn('btn-wing-' + probe.id).click();
    expect(party.intercept.fighters.filter((f) => f.status === 'погоня').map((f) => f.region)).toEqual(['east', 'east']);
  });

  it('натиск — ланка летить; рядок зонда «погоня: ланка 1 + 3», «Ангар» — «ведучий · …» / «ведений · …»', () => {
    const { party, probe } = flyingParty();
    addFighter(party.intercept, party.geo, 'east');
    addFighter(party.intercept, party.geo, 'north');
    const f = makeFixture(party);
    f.panels.renderOperations();
    btn('btn-wing-' + probe.id).click();
    const [lead, , wing] = party.intercept.fighters;
    expect([lead.status, lead.wing, wing.wingOf]).toEqual(['погоня', 3, 1]);
    setupDom();
    const g = makeFixture(party);
    g.panels.renderOperations();
    expect(document.querySelector('#op-probe-' + probe.id + ' .meta')!.textContent).toContain('погоня: ланка 1 + 3');
    g.panels.renderFighter();
    const states = [...document.querySelectorAll('#fighter .fc-state')].map((n) => n.textContent);
    expect(states[0]).toBe('ведучий · погоня: ' + probeNo(probe.id));
    expect(states[2]).toBe('ведений · погоня: ' + probeNo(probe.id));
    expect(activeFighter(party)!.id).toBe(1); // стрічка погоні — за ведучим
  });

  it('ведучого вже немає в ангарі — відмова «chase.noWing» текстом картки в журнал', () => {
    const { party, probe } = flyingParty();
    addFighter(party.intercept, party.geo, 'north');
    const f = makeFixture(party);
    f.panels.renderOperations();
    const b = btn('btn-wing-' + probe.id);
    party.intercept.fighters[1].hp = 1; // ведений пошкодився, поки кнопка на екрані
    b.click();
    expect(f.deps.journal).toHaveBeenCalledWith('✗ Ланкою не летіти: в ангарі немає другої боєготової машини', 'lose');
    expect(party.intercept.fighters[0].status).toBe('на базі');
  });
});
