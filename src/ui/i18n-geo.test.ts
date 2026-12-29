// @vitest-environment jsdom
// п55.3а (Т.528, ADR-0301): словники `names` і `geo` — ті самі ключі й параметри в обох мовах; геосцена англійською
// («Операції», смуга «Мети», чип загрози, картка району, вкладки) — без кирилиці поза назвами з ядра (протоколи — п55.3б).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLang, t, type Entry } from './i18n';
import { NAMES_UK } from './i18n/uk/names';
import { NAMES_EN } from './i18n/en/names';
import { GEO_UK } from './i18n/uk/geo';
import { GEO_EN } from './i18n/en/geo';
import { INCIDENT_WINDOW_MINUTES, type Incident, type IncidentType } from '../core/incidents';
import { advanceTime, detectedProbes } from '../core/geo';
import { addFighter } from '../core/intercept';
import { createParty } from '../core/save';
import { enterSecondGoal } from '../core/second-goal';
import { completeGate } from '../core/assault';
import { renderOperations, type OperationsDeps } from './operations-panel';
import {
  assaultsText,
  defeatText,
  endScore,
  goalChain,
  goalNextText,
  renderThreatChip,
  scoreLinesText,
  threatTitle,
  trophiesText,
  victoryText,
} from './campaign-panel';
import { openRegionCard } from './region-card';
import { createGeoTabs } from './geo-tabs';
import { ticksText, daysText, hoursText } from './text';

const CYR = /[Ѐ-ӿ]/;

afterEach(() => {
  setLang('uk');
});

const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => (s.match(/\{\w+\}/g) ?? []).sort();

describe('п55.3а: словники names і geo', () => {
  for (const [name, uk, en] of [
    ['names', NAMES_UK, NAMES_EN],
    ['geo', GEO_UK, GEO_EN],
  ] as const) {
    it(name + ': ті самі ключі; en — непорожні рядки без кирилиці з тими самими {параметрами}; без «"», «<», «>», «&»', () => {
      expect(Object.keys(en).sort()).toEqual(Object.keys(uk).sort());
      for (const [k, v] of Object.entries(en) as [string, Entry][]) {
        const u = (uk as Readonly<Record<string, Entry>>)[k]!;
        expect(typeof v, k).toBe(typeof u);
        for (const s of forms(v)) {
          expect(s, k).not.toBe('');
          expect(s, k).not.toMatch(CYR);
          expect(params(s), k).toEqual(params(forms(u)[0]!));
        }
        for (const s of [...forms(v), ...forms(u)]) expect(s, k).not.toMatch(/["<>&]/);
      }
    });
  }

  it('одиниці часу: українська — ті самі форми, що до п55.3а; англійська — one / other', () => {
    expect([1, 2, 5, 11, 12, 14, 21, 22, 111].map(ticksText)).toEqual([
      '1 тік',
      '2 тіки',
      '5 тіків',
      '11 тіків',
      '12 тіків',
      '14 тіків',
      '21 тік',
      '22 тіки',
      '111 тіків',
    ]);
    expect([1, 2, 5, 12].map((n) => t('unit.turns', { n }))).toEqual(['1 хід', '2 ходи', '5 ходів', '12 ходів']);
    expect([1, 2, 5].map((n) => t('end.held', { n }))).toEqual(['Протримались 1 добу', 'Протримались 2 доби', 'Протримались 5 діб']);
    expect([1, 3, 12].map(daysText)).toEqual(['1 доба', '3 доби', '12 діб']);
    expect(hoursText(4.5)).toBe('4,5 год');
    setLang('en');
    expect([1, 2].map(ticksText)).toEqual(['1 tick', '2 ticks']);
    expect([1, 3].map(daysText)).toEqual(['1 day', '3 days']);
    expect(hoursText(4.5)).toBe('4.5 h');
  });
});

describe('п55.3а: геосцена англійською (?lang=en)', () => {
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

  it('«Операції»: інциденти всіх типів, зонд у повітрі з двома перехоплювачами, порожній стан — англійською', () => {
    setLang('en');
    document.body.innerHTML = '<div id="ops"></div>';
    renderOperations(createParty(42), deps());
    expect(document.getElementById('ops')!.textContent).toBe('No operations — the sensor grid watches the sky. Advance time.');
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
    expect(html).toContain('Rift Courier · Port');
    expect(html).toContain('✦ Intercept');
    expect(html).not.toMatch(CYR);
    // зонд на землі й збитий; Брама відкрита — рядок фіналу
    const landed = detectedProbes(party.geo).find((u) => u.status === 'летить')!;
    landed.status = 'приземлився';
    landed.landedTicksLeft = 4;
    party.research.completed.push('gate-key');
    renderOperations(party, deps());
    const html2 = document.getElementById('ops')!.innerHTML;
    expect(html2).toContain('Probe-scout');
    expect(html2).toContain('▶ Attack the Rift Gate');
    expect(html2).not.toMatch(CYR);
    // друга мета: печаті й «Серце»
    completeGate(party, 'перемога');
    enterSecondGoal(party);
    renderOperations(party, deps());
    expect(document.getElementById('ops')!.innerHTML).toContain('Rift Seal · Port');
    expect(document.getElementById('ops')!.innerHTML).not.toMatch(CYR);
  });

  it('рядки кінця партії й рахунку — англійською', () => {
    setLang('en');
    const party = createParty(42);
    party.research.completed.push('gate-key');
    completeGate(party, 'перемога');
    expect(victoryText(party)).toMatch(/^The Rift Gate was closed on day \d+\. “Play On” — second goal/);
    expect(scoreLinesText(endScore(party))).toMatch(/^probes \d+ × \d+ · missions \d+ × \d+ · alive \d+ × \d+ · credits 0\.\d+ × \d+$/);
    enterSecondGoal(party);
    expect(goalNextText(party)).toMatch(/^Second goal: close the Rift in the districts — seals 0 of 4\./);
    expect(goalNextText(party)).not.toMatch(CYR);
  });

  it('смуга «Мети», чип загрози, трофеї, ланцюжок і штурми — англійською', () => {
    setLang('en');
    const party = createParty(42);
    document.body.innerHTML = '<div id="threat"></div>';
    renderThreatChip(party);
    expect(document.getElementById('threat')!.textContent).toMatch(/^Threat \d+$/);
    expect(threatTitle(10)).toMatch(/^Rift threat 10 of 100: at [\d, ]+ — node assault, at 100 — defeat$/);
    expect(trophiesText(party)).toBe('demon 0 · hound 0 · golem 0 · eye 0 · champion 0');
    expect(goalChain(party).map((s) => s.text)).toEqual(['◉ Anatomy', '○ Bearing', '○ Key', '○ Gate']);
    expect(assaultsText(party)).toMatch(/^Node assaults: 0 of \d \(next at threat \d+\)$/);
    expect(defeatText(party)).toBe('Bankrupt — no fit operatives and no credits to recruit.');
    party.research.completed.push('gate-key');
    completeGate(party, 'перемога');
    enterSecondGoal(party);
    expect(
      goalChain(party)
        .map((s) => s.text)
        .slice(-5)
    ).toEqual(['○ Port', '○ Spires', '○ Industrial Zone', '○ Slums', '○ Heart']);
  });

  it('картка району й вкладки геосцени — англійською', () => {
    setLang('en');
    document.body.innerHTML = '<div id="geo-stage"><div id="region-card" class="hidden"></div></div><nav id="geo-tabs"></nav>';
    openRegionCard(createParty(42), 'east', { x: 10, y: 10 });
    const card = document.getElementById('region-card')!;
    expect(card.textContent).toContain('Industrial Zone');
    expect(card.innerHTML).not.toMatch(CYR);
    createGeoTabs({ media: null });
    expect([...document.querySelectorAll('#geo-tabs button')].map((b) => b.textContent)).toEqual(['Map', 'Squad', 'Node']);
  });
});
