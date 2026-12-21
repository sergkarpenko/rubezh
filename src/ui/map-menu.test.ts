// @vitest-environment jsdom
// п42.4 (Т.420; ADR-0281, рішення власника Д-Б): тап по зонду, інциденту чи ангару на геосцені — меню біля об'єкта з
// тими самими кнопками, що в рядку «Операцій»; кнопка меню натискає кнопку рядка (ті самі перевірки й дії).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INCIDENT_WINDOW_MINUTES, type Incident } from '../core/incidents';
import { advanceTime, detectedProbes } from '../core/geo';
import { addFighter, hangarPos } from '../core/intercept';
import { createParty, type Party } from '../core/save';
import { GCELL } from './grid';
import { HIT_RADIUS, closeMapMenu, initMapMenu, mapMenuOpen, objectAtPoint, openMapMenu, renderMapMenu } from './map-menu';
import { renderOperations, type OperationsDeps } from './operations-panel';
import { openRegionCard, regionCardOpen, closeRegionCard } from './region-card';

const RECT = { left: 0, top: 0, width: 768, height: 432 }; // 1 px CSS = 1 px канви
const CANVAS = { width: 768, height: 432 };
const center = (x: number, y: number): [number, number] => [(x + 0.5) * GCELL, (y + 0.5) * GCELL];

function incident(over: Partial<Incident> = {}): Incident {
  return {
    id: 'incident1',
    type: 'порятунок',
    region: 'west',
    pos: { x: 2, y: 3 },
    spawnedAt: 1440,
    expiresAt: 1440 + INCIDENT_WINDOW_MINUTES,
    ...over,
  };
}

function deps(over: Partial<{ inBattle: boolean }> = {}) {
  return {
    inBattle: () => over.inBattle ?? false,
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
  } satisfies OperationsDeps;
}

function withIncident(): Party {
  const party = createParty(42);
  party.geo.minute = 1440;
  party.campaign.incidents.list = [incident()];
  return party;
}

// зонд у повітрі (сід 42 — перший виявлений)
function withAirProbe(): Party {
  const party = createParty(42);
  for (let i = 0; i < 3000 && !detectedProbes(party.geo).some((u) => u.status === 'летить'); i++) advanceTime(party.geo, 1);
  return party;
}

const menu = (): HTMLElement => document.getElementById('map-menu')!;
const menuButtons = (): string[] => [...menu().querySelectorAll('button')].map((b) => b.textContent ?? '');

let initDone = false;
let overlay = false; // відкрите вікно поверх гри (Т.73)
const openHangar = vi.fn(); // п59.4: кнопка «Ангар» меню ангара
beforeEach(() => {
  overlay = false;
  closeMapMenu();
  closeRegionCard();
  document.body.innerHTML =
    '<div id="geo-stage"><canvas id="geo" width="768" height="432"></canvas><div id="region-card" class="hidden"></div>' +
    '<div id="map-menu" class="hidden"></div></div><div id="ops"></div><button id="outside"></button>';
  if (!initDone) {
    initMapMenu({ overlayOpen: () => overlay, openHangar });
    initDone = true;
  }
});

describe('п42.4: зона влучання', () => {
  it("клітинка об'єкта або до 22 px CSS від центру; далі — нічого", () => {
    const party = withIncident();
    const [cx, cy] = center(2, 3);
    expect(objectAtPoint(party, cx, cy, RECT, CANVAS)).toMatchObject({ kind: 'incident', key: 'incident1' });
    expect(objectAtPoint(party, cx + 23, cy, RECT, CANVAS)).toMatchObject({ kind: 'incident' }); // ще в клітинці (48 px)
    expect(objectAtPoint(party, cx + 30, cy, RECT, CANVAS)).toBeNull();
    // телефон: мапа 334 px — клітинка ≈ 21 px CSS; 22 px від центру — влучання в сусідній клітинці
    const phone = { left: 0, top: 0, width: 334, height: 188 };
    const k = 334 / 768;
    expect(objectAtPoint(party, (cx + 40) * k, cy * k, phone, CANVAS)).toMatchObject({ kind: 'incident' });
    expect(objectAtPoint(party, cx * k + HIT_RADIUS + 2, cy * k, phone, CANVAS)).toBeNull();
  });

  it('ангар — клітинка ангара району перехоплювача («Шпилі» — вузол)', () => {
    const party = createParty(42);
    const h = hangarPos('north', party.geo);
    expect(objectAtPoint(party, ...center(h.x, h.y), RECT, CANVAS)).toMatchObject({ kind: 'hangar', key: 'north' });
  });
});

describe('п42.4: меню інциденту', () => {
  it('ті самі кнопки, що в рядку «Операцій»; кнопка меню запускає ту саму дію й закриває меню', () => {
    const party = withIncident();
    const d = deps();
    renderOperations(party, d);
    expect(openMapMenu(party, { kind: 'incident', key: 'incident1', pos: { x: 2, y: 3 } }, { x: 100, y: 100 })).toBe(true);
    expect(menu().classList.contains('hidden')).toBe(false);
    expect(menu().textContent).toContain('Порятунок цивільних · «Порт»');
    expect(menuButtons()).toEqual(['▶ Премія 140', '▶ Довіра +20', '▶ Трофеї ×2']);
    expect(menu().querySelector('[id^="incident-"]')).toBeNull(); // без повтору id рядка
    menu().querySelector<HTMLButtonElement>('#mm-btn-incident-incident1-trust')!.click();
    expect(d.launchIncident).toHaveBeenCalledWith('incident1', 'довіра');
    expect(mapMenuOpen()).toBeNull();
    expect(menu().classList.contains('hidden')).toBe(true);
  });

  it('у бою кнопки вимкнено, як у рядку; натискання нічого не запускає', () => {
    const party = withIncident();
    const d = deps({ inBattle: true });
    renderOperations(party, d);
    openMapMenu(party, { kind: 'incident', key: 'incident1', pos: { x: 2, y: 3 } }, { x: 0, y: 0 });
    const b = menu().querySelector<HTMLButtonElement>('#mm-btn-incident-incident1')!;
    expect(b.disabled).toBe(true);
    b.click();
    expect(d.launchIncident).not.toHaveBeenCalled();
  });

  it("той самий об'єкт удруге — закрити; відкриття закриває картку району; рядок зник — меню закрите", () => {
    const party = withIncident();
    renderOperations(party, deps());
    openRegionCard(party, 'west', { x: 0, y: 0 });
    const o = { kind: 'incident' as const, key: 'incident1', pos: { x: 2, y: 3 } };
    openMapMenu(party, o, { x: 0, y: 0 });
    expect(regionCardOpen()).toBeNull();
    openMapMenu(party, o, { x: 0, y: 0 });
    expect(mapMenuOpen()).toBeNull();
    openMapMenu(party, o, { x: 0, y: 0 });
    party.campaign.incidents.list = [];
    renderOperations(party, deps());
    renderMapMenu(party);
    expect(mapMenuOpen()).toBeNull();
  });

  it('тап поза меню й мапою, Escape — закрити', () => {
    const party = withIncident();
    renderOperations(party, deps());
    const o = { kind: 'incident' as const, key: 'incident1', pos: { x: 2, y: 3 } };
    openMapMenu(party, o, { x: 0, y: 0 });
    document.getElementById('geo')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(mapMenuOpen()).not.toBeNull();
    document.getElementById('outside')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(mapMenuOpen()).toBeNull();
    openMapMenu(party, o, { x: 0, y: 0 });
    overlay = true; // Escape відкритого вікна — його, меню лишається
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(mapMenuOpen()).not.toBeNull();
    overlay = false;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(mapMenuOpen()).toBeNull();
  });

  it('«Місто · База» і кнопки районів — закрити', () => {
    const party = withIncident();
    renderOperations(party, deps());
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div id="geo-view"><button id="gv">База</button></div><div id="region-keys"><button id="rk">Порт</button></div>'
    );
    const o = { kind: 'incident' as const, key: 'incident1', pos: { x: 2, y: 3 } };
    for (const id of ['gv', 'rk']) {
      openMapMenu(party, o, { x: 0, y: 0 });
      document.getElementById(id)!.click();
      expect(mapMenuOpen(), id).toBeNull();
    }
  });

  it('та сама розмітка після перемальовки — вузли меню ті самі (aria-live не перечитує, фокус лишається)', () => {
    const party = withIncident();
    renderOperations(party, deps());
    openMapMenu(party, { kind: 'incident', key: 'incident1', pos: { x: 2, y: 3 } }, { x: 0, y: 0 });
    const b = menu().querySelector('button');
    renderOperations(party, deps());
    renderMapMenu(party);
    expect(menu().querySelector('button')).toBe(b);
    renderOperations(party, deps({ inBattle: true })); // стан кнопок змінився — меню нове
    renderMapMenu(party);
    expect(menu().querySelector<HTMLButtonElement>('button')!.disabled).toBe(true);
  });
});

describe('п42.4: «Обряд» і «Штурм району»', () => {
  it('тап по клітинці обряду чи штурму — меню з кнопкою їхнього рядка «Операцій»', () => {
    const party = createParty(42);
    party.campaign.betrayal = { rite: { pos: { x: 6, y: 2 } } } as never;
    party.campaign.siege = { storm: { pos: { x: 13, y: 6 } } } as never;
    document.getElementById('ops')!.innerHTML =
      '<div class="op" id="op-rite"><span class="op-text"><b>Обряд · «Шпилі»</b></span><button class="mission" id="btn-rite">▶ Запустити місію</button></div>' +
      '<div class="op" id="op-storm"><span class="op-text"><b>Штурм району · «Промзона»</b></span><button class="mission" id="btn-storm">▶ Запустити місію</button></div>';
    const rite = vi.fn();
    document.getElementById('btn-rite')!.onclick = rite;
    const o = objectAtPoint(party, ...center(6, 2), RECT, CANVAS)!;
    expect(o).toMatchObject({ kind: 'rite' });
    openMapMenu(party, o, { x: 0, y: 0 });
    expect(menu().textContent).toContain('Обряд · «Шпилі»');
    menu().querySelector<HTMLButtonElement>('#mm-btn-rite')!.click();
    expect(rite).toHaveBeenCalledOnce();
    const s = objectAtPoint(party, ...center(13, 6), RECT, CANVAS)!;
    expect(s).toMatchObject({ kind: 'storm' });
    openMapMenu(party, s, { x: 0, y: 0 });
    expect(menu().querySelector('#mm-btn-storm')).not.toBeNull();
  });

  it('зонд на клітинці інциденту — зонд (його видно згори; аудит PR #798)', () => {
    const party = withIncident();
    const u = detectedProbes(withAirProbe().geo)[0];
    party.geo.probes = [{ ...u, pos: { x: 2, y: 3 } }];
    expect(objectAtPoint(party, ...center(2, 3), RECT, CANVAS)).toMatchObject({ kind: 'probe' });
  });
});

describe('п42.4: зонд і ангар', () => {
  it('зонд у повітрі — «✦ Перехопити»; ангар перехоплювача — та сама кнопка', () => {
    const party = withAirProbe();
    const u = detectedProbes(party.geo).find((p) => p.status === 'летить')!;
    const d = deps();
    renderOperations(party, d);
    openMapMenu(party, { kind: 'probe', key: u.id, pos: u.pos }, { x: 0, y: 0 });
    expect(menuButtons()).toEqual(['✦ Перехопити']);
    closeMapMenu();
    const h = hangarPos('north', party.geo);
    expect(openMapMenu(party, { kind: 'hangar', key: 'north', pos: h }, { x: 0, y: 0 })).toBe(true);
    expect(menuButtons()).toEqual(['✦ Перехопити', 'Ангар']); // п59.4 (ADR-0314 п. 16): і «Ангар»
    menu()
      .querySelector<HTMLButtonElement>('#mm-btn-intercept-' + u.id)!
      .click();
    expect(party.intercept.fighters[0].status).toBe('погоня');
    expect(d.renderAll).toHaveBeenCalled();
  });

  it('два перехоплювачі — в меню ангара лише «✦ N» його перехоплювачів', () => {
    const party = withAirProbe();
    addFighter(party.intercept, party.geo, 'east');
    renderOperations(party, deps());
    openMapMenu(party, { kind: 'hangar', key: 'east', pos: hangarPos('east', party.geo) }, { x: 0, y: 0 });
    expect(menuButtons()).toEqual(['✦ 2', 'Ангар']);
  });

  it('#1141: дві боєготові в ангарі — «✦✦ Ланкою» в меню цього ангара, не іншого; кнопка піднімає ланку', () => {
    const party = withAirProbe();
    addFighter(party.intercept, party.geo, 'east');
    addFighter(party.intercept, party.geo, 'east');
    renderOperations(party, deps());
    openMapMenu(party, { kind: 'hangar', key: 'north', pos: hangarPos('north', party.geo) }, { x: 0, y: 0 });
    expect(menuButtons()).toEqual(['✦ 1', 'Ангар']);
    closeMapMenu();
    openMapMenu(party, { kind: 'hangar', key: 'east', pos: hangarPos('east', party.geo) }, { x: 0, y: 0 });
    expect(menuButtons()).toEqual(['✦✦ Ланкою', '✦ 2', '✦ 3', 'Ангар']);
    menu().querySelector<HTMLButtonElement>('[id^="mm-btn-wing-"]')!.click();
    expect(party.intercept.fighters.map((f) => f.status)).toEqual(['на базі', 'погоня', 'погоня']);
    expect(mapMenuOpen()).toBeNull();
  });

  it('#1141: друга машина ангара пошкоджена — «✦✦ Ланкою» немає', () => {
    const party = withAirProbe();
    addFighter(party.intercept, party.geo, 'north').hp = 1;
    renderOperations(party, deps());
    openMapMenu(party, { kind: 'hangar', key: 'north', pos: hangarPos('north', party.geo) }, { x: 0, y: 0 });
    expect(menuButtons()).toEqual(['✦ 1', 'Ангар']);
  });

  it('п59.4 (ADR-0314 п. 16): «Ангар» у меню ангара закриває меню й відкриває «Ангар» його району; у меню зонда — немає', () => {
    const party = withAirProbe();
    addFighter(party.intercept, party.geo, 'east');
    renderOperations(party, deps());
    const u = detectedProbes(party.geo).find((p) => p.status === 'летить')!;
    openMapMenu(party, { kind: 'probe', key: u.id, pos: u.pos }, { x: 0, y: 0 });
    expect(menu().querySelector('#mm-hangar')).toBeNull();
    closeMapMenu();
    openHangar.mockClear();
    openMapMenu(party, { kind: 'hangar', key: 'east', pos: hangarPos('east', party.geo) }, { x: 0, y: 0 });
    menu().querySelector<HTMLButtonElement>('#mm-hangar')!.click();
    expect(openHangar).toHaveBeenCalledWith('east');
    expect(mapMenuOpen()).toBeNull();
  });

  it('ангар без дій — меню немає (тап іде до картини бази чи «Ангара», п59.4)', () => {
    const party = createParty(42);
    renderOperations(party, deps());
    expect(openMapMenu(party, { kind: 'hangar', key: 'north', pos: hangarPos('north', party.geo) }, { x: 0, y: 0 })).toBe(false);
    expect(mapMenuOpen()).toBeNull();
  });
});
