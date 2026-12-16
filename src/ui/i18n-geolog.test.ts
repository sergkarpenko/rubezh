// п55.4е (Т.542, ADR-0301): словник журналу поза боєм (геосцена, фінанси, наука, «Кузня») — ті самі ключі й параметри
// в обох мовах; рядки подій кожного типу англійською — без кирилиці (події — по одній кожного типу з юніт-тестів).
import { afterEach, describe, expect, it } from 'vitest';
import { setLang, type Entry } from './i18n';
import { GEOLOG_UK } from './i18n/uk/geolog';
import { GEOLOG_EN } from './i18n/en/geolog';
import type { GeoEvent } from '../core/geo';
import type { EconomyEvent } from '../core/economy';
import type { ResearchEvent } from '../core/research';
import type { WorkshopEvent } from '../core/workshop';
import { ALLY_DISTRICT_GEN } from './story-texts';
import { economyEventText, geoEventText, researchEventText, workshopEventText } from './journal';

const CYR = /[Ѐ-ӿ]/;
const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const UK: Readonly<Record<string, Entry>> = GEOLOG_UK;
const EN: Readonly<Record<string, Entry>> = GEOLOG_EN;

type Kind = 'geo' | 'eco' | 'res' | 'ws';
const EVENTS: readonly [Kind, unknown][] = [
  ['eco', { type: 'allowance', day: 1, amount: 69 }],
  ['eco', { type: 'incident_bonus', amount: 140 }],
  ['eco', { type: 'mission_bonus', kind: 'розвідник', amount: 110 }],
  ['eco', { type: 'shot_down_bonus', kind: 'розвідник', amount: 125 }],
  ['eco', { type: 'spend', amount: 80 }],
  ['eco', { type: 'story_bonus', amount: 100 }],
  ['geo', { type: 'assault_lost', money: 90, minute: 900 }],
  ['geo', { type: 'assault_won', minute: 13860 }],
  ['geo', { type: 'base_assault', threshold: 60, minute: 13860 }],
  ['geo', { type: 'betrayal_accused', region: 'east', right: true, minute: 0 }],
  ['geo', { type: 'betrayal_clue', region: 'west', minute: 0 }],
  ['geo', { type: 'betrayal_finale_lost', minute: 0 }],
  ['geo', { type: 'betrayal_ritual', minute: 0 }],
  ['geo', { type: 'betrayal_start', threat: 30, minute: 9000 }],
  ['geo', { type: 'betrayal_victory', day: 52, score: 1, minute: 0 }],
  ['geo', { type: 'campaign_victory', day: 40, score: 777, minute: 0 }],
  ['geo', { type: 'campaign_victory2', day: 50, score: 900, minute: 0 }],
  ['geo', { type: 'campaign_victory3', day: 60, score: 1200, minute: 0 }],
  ['geo', { type: 'day', day: 2, minute: 1440 }],
  ['geo', { type: 'fighter_assigned', from: 'east', to: 'south', minute: 0, fighter: 2 }],
  ['geo', { type: 'fighter_repair_done', minute: 2070 }],
  ['geo', { type: 'fighter_repair_start', minute: 1590 }],
  ['geo', { type: 'fighter_returned', pos: { x: 8, y: 4 }, minute: 660 }],
  ['geo', { type: 'finale_lost', over: 1, minute: 0 }],
  ['geo', { type: 'gate_lost', minute: 0 }],
  ['geo', { type: 'heart_lost', minute: 0 }],
  ['geo', { type: 'heart_open', minute: 0 }],
  ['geo', { type: 'incident_lost', incidentId: 'incident1', region: 'north', minute: 1440 }],
  ['geo', { type: 'incident_missed', incidentId: 'incident1', region: 'west', minute: 2160 }],
  [
    'geo',
    {
      type: 'incident_spawned',
      incidentId: 'incident1',
      incident: 'оборона',
      region: 'west',
      pos: { x: 4, y: 8 },
      minute: 1440,
      pair: 'incident2',
    },
  ],
  ['geo', { type: 'incident_won', incidentId: 'incident1', region: 'west', minute: 1440, reward: 'премія' }],
  ['geo', { type: 'intercept_aborted', probeId: 'probe1', reason: 'probe_landed', pos: { x: 9, y: 1 }, minute: 660 }],
  ['geo', { type: 'intercept_break_off', probeId: 'probe7', minute: 0, fighter: 2 }],
  ['geo', { type: 'intercept_engage', probeId: 'probe3', pos: { x: 9, y: 5 }, minute: 1590 }],
  ['geo', { type: 'intercept_start', probeId: 'probe1', pos: { x: 12, y: 0 }, minute: 570 }],
  ['geo', { type: 'last_stand_lost', minute: 0 }],
  ['geo', { type: 'last_stand_open', minute: 0 }],
  ['geo', { type: 'mission_evacuated', probeId: 'probe1', minute: 660 }],
  ['geo', { type: 'mission_lost', probeId: 'probe1', minute: 390 }],
  ['geo', { type: 'mission_won', probeId: 'probe1', minute: 660 }],
  ['geo', { type: 'probe_detected', probeId: 'probe1', pos: { x: 12, y: 0 }, minute: 570 }],
  ['geo', { type: 'probe_landed', probeId: 'probe1', pos: { x: 9, y: 0 }, minute: 660 }],
  ['geo', { type: 'probe_left', probeId: 'probe2', minute: 1200 }],
  ['geo', { type: 'probe_shot_down', probeId: 'probe3', pos: { x: 9, y: 5 }, minute: 1590 }],
  ['geo', { type: 'region_out', region: 'east', minute: 4200 }],
  ['geo', { type: 'region_trust', region: 'west', delta: -30, trust: 70, reason: 'probe_left', minute: 1200 }],
  ['geo', { type: 'rift_sealed', region: 'east', minute: 0 }],
  ['geo', { type: 'rite_missed', region: 'west', minute: 0 }],
  ['geo', { type: 'rite_spawned', region: 'west', pos: { x: 1, y: 1 }, minute: 0 }],
  ['geo', { type: 'seal_lost', region: 'west', minute: 0 }],
  ['geo', { type: 'second_goal', threat: 0, minute: 0 }],
  ['geo', { type: 'siege_assault', n: 2, merged: false, minute: 0 }],
  ['geo', { type: 'siege_start', threat: 30, minute: 9000 }],
  ['geo', { type: 'siege_victory', day: 61, score: 1, minute: 0 }],
  ['geo', { type: 'sortie_lost', n: 3, over: 2, minute: 0 }],
  ['geo', { type: 'sortie_won', n: 1, over: 0, minute: 0 }],
  ['geo', { type: 'storm_missed', region: 'east', minute: 0 }],
  ['geo', { type: 'storm_spawned', region: 'west', pos: { x: 1, y: 1 }, minute: 0 }],
  ['geo', { type: 'storm_won', region: 'west', minute: 0 }],
  ['geo', { type: 'third_goal', threat: 0, minute: 0 }],
  ['res', { type: 'build', kind: 'infirmary', level: 2, place: 5 }],
  ['res', { type: 'built', kind: 'sensor', level: 1, place: 2 }],
  ['res', { type: 'demolish', kind: 'post', place: 9 }],
  ['res', { type: 'fire', name: 'Ярослав' }],
  ['res', { type: 'hire', name: 'Зінаїда' }],
  ['res', { type: 'module', id: 'boiler', level: 2 }],
  ['res', { type: 'points', day: 1, amount: 2 }],
  ['res', { type: 'project_completed', id: 'medkit' }],
  ['res', { type: 'project_started', id: 'medkit' }],
  ['res', { type: 'salary', day: 1, amount: 20 }],
  ['res', { type: 'salary_shortfall', day: 4, fired: ['Оксана', 'Левко'] }],
  ['res', { type: 'trophies', gained: { demon: 2 } }],
  ['ws', { type: 'brew', id: 'shield', ticks: 16, count: 2 }],
  ['ws', { type: 'brewed', id: 'stim', count: 1 }],
  ['ws', { type: 'equip', soldierId: 's1', id: 'grenade' }],
  ['ws', { type: 'equipment_lost', soldierId: 's2', items: ['medkit', 'grenade'] }],
  ['ws', { type: 'equipment_returned', soldierId: 's2', items: ['armor', 'optics'] }],
  ['ws', { type: 'gun_module_installed' }],
  ['ws', { type: 'gun_module_removed' }],
  ['ws', { type: 'interceptor_order', region: 'east', ticks: 48 }],
  ['ws', { type: 'interceptor_produced', fighter: 2, region: 'east' }],
  ['ws', { type: 'mod_fit', soldierId: 's1', weapon: 'mg', id: 'mag' }],
  ['ws', { type: 'mod_remove', soldierId: 's1', weapon: 'launcher', id: 'scope' }],
  ['ws', { type: 'order', id: 'medkit', ticks: 9 }],
  ['ws', { type: 'produced', id: 'medkit' }],
  ['ws', { type: 'unequip', soldierId: 's1', id: 'medkit' }],
];

const text = ([k, e]: readonly [Kind, unknown]): string | undefined => {
  if (k === 'geo') {
    const log = EVENTS.filter(([kk]) => kk === 'geo').map(([, ev]) => ev) as GeoEvent[];
    return geoEventText(e as GeoEvent, new Set(['probe1', 'probe2', 'probe3']), log)?.text;
  }
  if (k === 'eco') return economyEventText(e as EconomyEvent).text;
  if (k === 'res') return researchEventText(e as ResearchEvent, true)?.text;
  return workshopEventText(e as WorkshopEvent)?.text;
};

afterEach(() => {
  setLang('uk');
});

describe('словник geolog', () => {
  it('ті самі ключі; en — непорожні рядки без кирилиці з тими самими {параметрами}; без «"», «<», «>», «&»', () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(UK).sort());
    for (const [k, v] of Object.entries(EN)) {
      const u = UK[k]!;
      expect(typeof v, k).toBe(typeof u);
      for (const s of forms(v)) {
        expect(s, k).not.toBe('');
        expect(s, k).not.toMatch(CYR);
        expect(params(s), k).toEqual(params(forms(u)[0]!));
      }
      for (const s of [...forms(v), ...forms(u)]) expect(s, k).not.toMatch(/["<>&]/);
    }
  });

  it('англійською й німецькою рядок кожного типу події — без кирилиці; українською — є', () => {
    for (const ev of EVENTS) expect(text(ev), JSON.stringify(ev)).toMatch(CYR);
    for (const l of ['en', 'de'] as const) {
      // п56.3 (Т.552): і німецькою
      setLang(l);
      for (const ev of EVENTS) {
        const s = text(ev);
        expect(s, l + ' ' + JSON.stringify(ev)).toBeTruthy();
        expect(s, l + ' ' + JSON.stringify(ev)).not.toMatch(CYR);
      }
    }
  });

  it('родовий районів `gj.gen.*` — той самий, що `ALLY_DISTRICT_GEN` сюжетних карток', () => {
    for (const [r, gen] of Object.entries(ALLY_DISTRICT_GEN)) expect(UK[`gj.gen.${r}`], r).toBe(gen);
  });

  it('англійською — точні рядки кількох подій', () => {
    setLang('en');
    expect(text(['geo', { type: 'day', day: 3 }])).toBe('— Day 3 —');
    expect(text(['eco', { type: 'allowance', day: 2, amount: 75 }])).toBe('Daily subsidy, day 2: +75');
    expect(text(['geo', { type: 'assault_lost', money: 1 }])).toBe(
      'Base assault not repelled ✗ — lost 1 credit and half the storage, threat +10'
    );
    expect(text(['geo', { type: 'region_trust', region: 'east', delta: -2, trust: 3, reason: 'story_choice' }])).toBe(
      '▼ Trust ‘Industrial Zone’ −2 → 3: decision on a story card'
    );
    expect(text(['geo', { type: 'betrayal_clue', region: 'west' }])).toBe('✓ A clue lifts suspicion from Boatswain Hnat');
    expect(text(['geo', { type: 'storm_won', region: 'west', minute: 0 }])).toBe('✓ Assault in the Port repelled');
    expect(text(['ws', { type: 'mod_fit', weapon: 'mg', id: 'mag' }])).toMatch(/^⚑ Forge: “[^“”]+” fitted to “[^“”]+” \(in storage\)$/);
    expect(text(['geo', { type: 'betrayal_accused', region: 'west', right: false }])).toMatch(
      /^✗ False accusation: .+ — trust in the Port −\d+, threat \+\d+$/
    );
  });
});
