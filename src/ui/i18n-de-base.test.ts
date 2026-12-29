// @vitest-environment jsdom
// п56.3 (Т.552, ADR-0303 п. 2, 13): німецькі словники бази й геосцени (`names`, `catalog`, `people`, `geo`, `geolog`,
// `base`) — ті самі ключі й параметри, що `uk`; без англійських підстановок поза переліком однакових слів; пули імен —
// тієї самої довжини й без збігів; геосцена й панелі бази німецькою — без кирилиці.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pooled, setLang, t, type Entry } from './i18n';
import { NAMES_UK } from './i18n/uk/names';
import { NAMES_EN } from './i18n/en/names';
import { NAMES_DE } from './i18n/de/names';
import { CATALOG_UK } from './i18n/uk/catalog';
import { CATALOG_EN } from './i18n/en/catalog';
import { CATALOG_DE } from './i18n/de/catalog';
import { GEO_UK } from './i18n/uk/geo';
import { GEO_EN } from './i18n/en/geo';
import { GEO_DE } from './i18n/de/geo';
import { GEOLOG_UK } from './i18n/uk/geolog';
import { GEOLOG_EN } from './i18n/en/geolog';
import { GEOLOG_DE } from './i18n/de/geolog';
import { BASE_UK } from './i18n/uk/base';
import { BASE_EN } from './i18n/en/base';
import { BASE_DE } from './i18n/de/base';
import { PEOPLE_UK } from './i18n/uk/people';
import { PEOPLE_DE } from './i18n/de/people';
import { INCIDENT_WINDOW_MINUTES, type Incident, type IncidentType } from '../core/incidents';
import { advanceTime, detectedProbes } from '../core/geo';
import { addFighter } from '../core/intercept';
import { createParty } from '../core/save';
import { missionSquad } from '../core/squad';
import { completeGate } from '../core/assault';
import { enterSecondGoal } from '../core/second-goal';
import { renderOperations, type OperationsDeps } from './operations-panel';
import { assaultsText, goalChain, goalNextText, threatTitle, trophiesText, victoryText } from './campaign-panel';
import { openRegionCard } from './region-card';
import { createGeoTabs } from './geo-tabs';
import { labCardHtml, newLabCardState } from './research-panel';
import { alchemyCardHtml, forgeCardHtml, newForgeCardState } from './workshop-panel';
import { loadoutHtml, missionBrief } from './loadout';
import { fighterWhere } from './fighter-texts';
import { ticksText } from './text';

const CYR = /[Ѐ-ӿ]/;
type D = Readonly<Record<string, Entry>>;

afterEach(() => {
  setLang('uk');
});

const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const textOf = (html: string): string => {
  const d = document.createElement('div');
  d.innerHTML = html;
  return d.textContent;
};

const AREAS: readonly (readonly [string, D, D, D])[] = [
  ['names', NAMES_UK, NAMES_EN, NAMES_DE],
  ['catalog', CATALOG_UK, CATALOG_EN, CATALOG_DE],
  ['geo', GEO_UK, GEO_EN, GEO_DE],
  ['geolog', GEOLOG_UK, GEOLOG_EN, GEOLOG_DE],
  ['base', BASE_UK, BASE_EN, BASE_DE],
];

/** Рядки, однакові англійською й німецькою за змістом (ADR-0303 EARS 2 — перелік однакових слів). */
const SAME_AS_EN = new Set([
  'room.step.doses', // п66.3: «×2» на драбині рівнів — знак, не слово
  'room.step.hp', // п66.3: «16 HP» — як 'HP' гри
  'forge.hangar', // #1057: «Hangar:» — однаково
  'pilot.rank.1', // п59.3 (ADR-0314 п. 8): «Pilot» — і англійською, і німецькою
  'headShort.west',
  'headShort.north',
  'headShort.east',
  'headShort.south',
  'enemy.golem',
  'enemy.avatar',
  'spec.alchemist',
  'rank.3',
  'incident.sabotage',
  'region.hangar',
  'forge.stockShort',
  'ops.incident.title',
  'branchFx.hardened',
  'branch.bastion', // п73.2 (ADR-0340, «Тексти»): «Bastion» — однаково
  'region.bonusLine',
  'lab.group.arsenal',
]);

describe('п56.3: німецькі словники names, catalog, geo, geolog, base', () => {
  it('ті самі ключі й {параметри}, що uk; рядки непорожні, без кирилиці й без «"», «<», «>», «&»; множина — one / other', () => {
    for (const [area, uk, , de] of AREAS) {
      expect(Object.keys(de).sort(), area).toEqual(Object.keys(uk).sort());
      for (const [k, v] of Object.entries(de)) {
        const u = uk[k]!;
        expect(typeof v, k).toBe(typeof u);
        if (typeof v !== 'string') expect(Object.keys(v).sort(), k).toEqual(['one', 'other']);
        for (const s of forms(v)) {
          expect(s, k).not.toBe('');
          expect(s, k).not.toMatch(CYR);
          expect(s, k).not.toMatch(/["<>&]/);
          expect(params(s), k).toEqual(params(forms(u)[0]!));
        }
      }
    }
  });

  it('без англійських підстановок: рядок відрізняється від en, крім переліку однакових', () => {
    const same: string[] = [];
    for (const [, , en, de] of AREAS)
      for (const [k, v] of Object.entries(de)) if (JSON.stringify(v) === JSON.stringify(en[k])) same.push(k);
    expect(same.filter((k) => !SAME_AS_EN.has(k))).toEqual([]);
    expect([...SAME_AS_EN].filter((k) => !same.includes(k))).toEqual([]); // перелік — без зайвих
  });

  it('пули імен — довжина й порядок пулів ядра, без кирилиці й повторів; позивні не збігаються з іменами', () => {
    for (const pool of Object.keys(PEOPLE_UK) as (keyof typeof PEOPLE_UK)[]) {
      expect(PEOPLE_DE[pool], pool).toHaveLength(PEOPLE_UK[pool].length);
      for (const s of PEOPLE_DE[pool]) {
        expect(s, pool).not.toBe('');
        expect(s, pool).not.toMatch(CYR);
      }
      expect(new Set(PEOPLE_DE[pool]).size, pool).toBe(PEOPLE_DE[pool].length);
    }
    const names = new Set([...PEOPLE_DE.soldier, ...PEOPLE_DE.scientist]);
    expect(PEOPLE_DE.callsign.filter((c) => names.has(c))).toEqual([]);
  });

  it('імена ворогів (ADR-0283): не збігаються між типами й з назвами типів ворогів', () => {
    const pools = (Object.keys(PEOPLE_DE) as (keyof typeof PEOPLE_DE)[]).filter((p) => p.startsWith('enemy.') || p === 'champion');
    const all = pools.flatMap((p) => PEOPLE_DE[p]);
    expect(new Set(all).size).toBe(all.length);
    const kinds = new Set(Object.entries(CATALOG_DE).flatMap(([k, v]) => (k.startsWith('enemy.') ? [v as string] : [])));
    expect(all.filter((n) => kinds.has(n))).toEqual([]);
  });

  it('німецькою — за індексом пулу, номер кола зберігається; одиниці часу й множина', () => {
    setLang('de');
    expect(pooled('soldier', 'Іван')).toBe('Iwan');
    expect(pooled('callsign', 'Крук')).toBe('Rabe');
    expect(pooled('scientist', 'Зінаїда')).toBe('Sinajida');
    expect([1, 2].map(ticksText)).toEqual(['1 Takt', '2 Takte']);
    expect([1, 3].map((n) => t('unit.days', { n }))).toEqual(['1 Tag', '3 Tage']);
    expect([1, 2].map((n) => t('lab.pointsPerDay', { n }))).toEqual(['+1 Punkt pro Tag', '+2 Punkte pro Tag']);
    expect(fighterWhere('east')).toBe('im Hangar „Industriegebiet“');
    // складені рядки: підстановка — уже з одиницею («4 Züge»), шаблон її не повторює
    expect(t('ops.ritual.meta', { circles: 3, turns: t('unit.turns', { n: 4 }) })).toBe('3 Kreise, Limit 4 Züge · keine Evakuierung');
    expect(t('goal.gateRetry', { ticks: ticksText(3) })).toBe('Tor des Risses — nächster Versuch: noch 3 Takte.');
    for (const pool of Object.keys(PEOPLE_UK) as (keyof typeof PEOPLE_UK)[]) {
      const last = PEOPLE_UK[pool].length - 1;
      if (pool === 'soldier' || pool === 'scientist' || pool === 'callsign' || pool === 'bio')
        expect(pooled(pool, PEOPLE_UK[pool][last]!), pool).toBe(PEOPLE_DE[pool][last]);
    }
    expect(pooled('soldier', 'Ада')).toBe('Ada');
    expect(pooled('callsign', 'Ґрафіт')).toBe('Graphit');
  });
});

describe('п56.3: геосцена й база німецькою — без кирилиці', () => {
  const deps = (): OperationsDeps => ({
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
  });

  it('«Операції»: інциденти всіх типів, зонд у повітрі й на землі, Брама й печаті', () => {
    setLang('de');
    document.body.innerHTML = '<div id="ops"></div>';
    renderOperations(createParty(42), deps());
    expect(document.getElementById('ops')!.textContent).toBe(
      'Keine Operationen — das Sensornetz beobachtet den Himmel. Lass die Zeit laufen.'
    );
    const party = createParty(42);
    for (let i = 0; i < 3000 && !detectedProbes(party.geo).some((u) => u.status === 'летить'); i++) advanceTime(party.geo, 1);
    addFighter(party.intercept, party.geo, 'east');
    const types: IncidentType[] = [
      'порятунок',
      'якір',
      'оборона',
      'ескорт',
      'гніздо',
      'диверсія',
      "кур'єр",
      'уламок',
      'ретранслятор',
      'заслін',
    ];
    party.campaign.incidents.list = types.map((type, i): Incident => ({
      id: 'incident' + i,
      type,
      region: i % 2 === 0 ? 'west' : 'south',
      pos: { x: i, y: 1 },
      spawnedAt: party.geo.minute,
      expiresAt: party.geo.minute + INCIDENT_WINDOW_MINUTES,
    }));
    renderOperations(party, deps());
    const html = document.getElementById('ops')!.innerHTML;
    expect(html).toContain('Kurier des Risses · Hafen');
    expect(html).not.toMatch(CYR);
    const landed = detectedProbes(party.geo).find((u) => u.status === 'летить')!;
    landed.status = 'приземлився';
    landed.landedTicksLeft = 4;
    party.research.completed.push('gate-key');
    renderOperations(party, deps());
    const html2 = document.getElementById('ops')!.innerHTML;
    expect(html2).toContain('Späher-Sonde');
    expect(html2).toContain('▶ Das Tor des Risses angreifen');
    expect(html2).not.toMatch(CYR);
    completeGate(party, 'перемога');
    expect(victoryText(party)).not.toMatch(CYR);
    enterSecondGoal(party);
    renderOperations(party, deps());
    expect(document.getElementById('ops')!.innerHTML).toContain('Siegel des Risses · Hafen');
    expect(document.getElementById('ops')!.innerHTML).not.toMatch(CYR);
    expect(goalNextText(party)).toMatch(/^Zweites Ziel: Schließe den Riss in den Bezirken — Siegel 0 von 4\./);
  });

  it('смуга «Мети», картка району, вкладки геосцени', () => {
    setLang('de');
    const party = createParty(42);
    expect(threatTitle(10)).not.toMatch(CYR);
    expect(trophiesText(party)).toBe('Dämon 0 · Hetzhund 0 · Golem 0 · Auge 0 · Champion 0');
    expect(goalChain(party).map((s) => s.text)).toEqual(['◉ Anatomie', '○ Peilung', '○ Schlüssel', '○ Tor']);
    expect(assaultsText(party)).toMatch(/^Stürme auf den Knoten: 0 von \d \(nächster bei Bedrohung \d+\)$/);
    document.body.innerHTML = '<div id="geo-stage"><div id="region-card" class="hidden"></div></div><nav id="geo-tabs"></nav>';
    openRegionCard(party, 'east', { x: 10, y: 10 });
    const card = document.getElementById('region-card')!;
    expect(card.textContent).toContain('Industriegebiet');
    expect(card.innerHTML).not.toMatch(CYR);
    createGeoTabs({ media: null });
    expect([...document.querySelectorAll('#geo-tabs button')].map((b) => b.textContent)).toEqual(['Karte', 'Trupp', 'Knoten']);
  });

  it('картки «Labor», «Schmiede», «Alchemieraum» і «Ausrüstung vor dem Einsatz»', () => {
    const party = createParty(42);
    party.econ.money = 5000;
    setLang('de');
    const lab = textOf(labCardHtml(party, newLabCardState(), false, ''));
    for (const w of ['Protokolle', 'Schlüssel', 'Waffen', 'Arsenal', 'Erforschen: ']) expect(lab).toContain(w);
    const forge = textOf(forgeCardHtml(party, newForgeCardState(), false, ''));
    for (const w of ['Warteschlange', 'Lager', 'Ausrüstung', 'Abfangjäger', 'Bestellen: ']) expect(forge).toContain(w);
    // п65.3 (ADR-0325): вкладка «Перехоплювач» — замовлення й ангари німецькою
    const fighter = textOf(forgeCardHtml(party, { ...newForgeCardState(), group: 3 }, false, ''));
    for (const w of ['Neuer Abfangjäger', ' · vorhanden 1 von 3', 'Hangar:', 'Bestellen: ']) expect(fighter).toContain(w);
    const alchemy = textOf(alchemyCardHtml(party, newForgeCardState(), false, '', ''));
    for (const w of ['Braulinien: ', 'Rezepte']) expect(alchemy).toContain(w);
    const loadout = loadoutHtml(party, missionSquad(party.roster), missionBrief(party, { kind: 'seal', region: 'west' }));
    for (const w of ['Ausrüstung vor dem Einsatz', 'Trupp einsetzen', 'Bezirk „Hafen“', 'Waffe: ', 'Beute: nichts im Lager'])
      expect(loadout).toContain(w);
    for (const s of [lab, forge, alchemy, loadout]) expect(s).not.toMatch(CYR);
  });
});
