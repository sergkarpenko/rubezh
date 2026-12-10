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
beforeEach(() => {
  closeMapMenu();
  closeRegionCard();
  document.body.innerHTML =
    '<div id="geo-stage"><canvas id="geo" width="768" height="432"></canvas><div id="region-card" class="hidden"></div>' +
    '<div id="map-menu" class="hidden"></div></div><div id="ops"></div><button id="outside"></button>';
  if (!initDone) {
    initMapMenu({});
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
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(mapMenuOpen()).toBeNull();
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
    expect(menuButtons()).toEqual(['✦ Перехопити']);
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
    expect(menuButtons()).toEqual(['✦ 2']);
  });

  it('ангар без дій — меню немає (тап іде до картки району)', () => {
    const party = createParty(42);
    renderOperations(party, deps());
    expect(openMapMenu(party, { kind: 'hangar', key: 'north', pos: hangarPos('north', party.geo) }, { x: 0, y: 0 })).toBe(false);
    expect(mapMenuOpen()).toBeNull();
  });
});
