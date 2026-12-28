// @vitest-environment jsdom
// п55.4б (Т.538, ADR-0301): словник `combat` — ті самі ключі й параметри в обох мовах; плитки важкої зброї й
// «Тактики», банери результату, вікно «Евакуювати останнього?», брифінг, смуга ходу демонів, картка результату й
// контекст-стрічка англійською — без кирилиці; слова наслідків у банері знаходить словник мови.
import { afterEach, describe, expect, it } from 'vitest';
import { setLang, type Entry } from './i18n';
import { COMBAT_UK } from './i18n/uk/combat';
import { COMBAT_EN } from './i18n/en/combat';
import { createGame, makeUnit, type GameEvent, type GameState, type Unit } from '../core/combat';
import { WEAPONS, type WeaponId } from '../core/weapons';
import type { Mission, MissionOp } from '../core/mission';
import type { IncidentType } from '../core/incidents';
import { briefingLines, campaignBanner, evacConfirmText, heavyTileView, incidentBanner, tacticReason } from './battle';
import { alienTurnSummary, bannerParts, resultCardHtml, turnStripHtml } from './battle-feedback';
import { OP_VIEW, battleKindLabel } from './battle-op';
import { INCIDENT_SLUG } from './incidents-panel';

const CYR = /[Ѐ-ӿ]/;

afterEach(() => {
  setLang('uk');
});

const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const OPS = Object.keys(OP_VIEW) as MissionOp[];
const INCIDENTS = Object.keys(INCIDENT_SLUG) as IncidentType[];
const OUTCOMES = ['перемога', 'поразка', 'евакуйовано'] as const;

const fighter = (w: WeaponId, ap: number): Unit =>
  makeUnit({ id: 's1', name: 'Олена', side: 'player', pos: { x: 1, y: 1 }, weapon: { ...WEAPONS[w] }, ap });

function game(): GameState {
  return createGame({ map: { width: 9, height: 9, blocked: new Set<string>() }, units: [fighter('rifle', 10)] });
}

describe('п55.4б: словник combat', () => {
  it('ті самі ключі; en — непорожні рядки без кирилиці з тими самими {параметрами}; без «"», «<», «>», «&»', () => {
    expect(Object.keys(COMBAT_EN).sort()).toEqual(Object.keys(COMBAT_UK).sort());
    for (const [k, v] of Object.entries(COMBAT_EN) as [string, Entry][]) {
      const u = (COMBAT_UK as Readonly<Record<string, Entry>>)[k]!;
      expect(typeof v, k).toBe(typeof u);
      for (const s of forms(v)) {
        expect(s, k).not.toBe('');
        expect(s, k).not.toMatch(CYR);
        expect(params(s), k).toEqual(params(forms(u)[0]!));
      }
      for (const s of [...forms(v), ...forms(u)]) expect(s, k).not.toMatch(/["<>&]/);
    }
  });

  it('банери результату англійською — без кирилиці; наслідки (загроза, довіра, повтор, кредити) видно рядком, як українською', () => {
    const banners = (): string[] => [
      ...OPS.flatMap((op) => OUTCOMES.map((o) => campaignBanner(op, o, { ngPlus: 1 }))),
      ...INCIDENTS.flatMap((ty) => OUTCOMES.map((o) => incidentBanner(ty, o))),
    ];
    const uk = banners().map((b) => bannerParts(b).shown);
    setLang('en');
    const en = banners();
    for (const b of en) expect(b).not.toMatch(CYR);
    expect(en.map((b) => bannerParts(b).shown)).toEqual(uk);
  });

  it('плитки важкої зброї й «Тактики», «Евакуювати останнього?», тип бою — англійською без кирилиці', () => {
    setLang('en');
    const st = game();
    const views = [undefined, fighter('rifle', 10), fighter('launcher', 10), fighter('launcher', 1), fighter('jet', 10), fighter('jet', 1)];
    for (const v of views.map(heavyTileView)) for (const s of [v.label, v.hint, v.reason ?? '']) expect(s).not.toMatch(CYR);
    expect(heavyTileView(fighter('launcher', 10)).hint).toContain('Thunder');
    for (const r of [
      tacticReason(st, st.units[0], 'smoke'),
      tacticReason(st, st.units[0], 'jammer'),
      tacticReason(st, st.units[0], 'mole'),
    ])
      expect(r).not.toMatch(CYR);
    for (const op of [...OPS, undefined]) expect(evacConfirmText(st, undefined, 'Олена', op)).not.toMatch(CYR);
    expect(evacConfirmText(st, 'порятунок', 'Олена')).toMatch(/^Olena is the last operative/);
    for (const op of OPS) expect(battleKindLabel({ op, kind: 'збирач' })).not.toMatch(CYR);
    for (const incident of INCIDENTS) expect(battleKindLabel({ incident, kind: 'збирач' })).not.toMatch(CYR);
    expect(battleKindLabel({ kind: 'розвідник' })).toBe('scout');
  });

  it('брифінг, смуга ходу демонів і картка результату — англійською без кирилиці; імена — мовою інтерфейсу', () => {
    setLang('en');
    const shadow = makeUnit({ id: 'a2', name: 'Привид Шелест', side: 'alien', pos: { x: 1, y: 1 }, kind: 'shadow' });
    const mission = {
      briefing: { region: 'west', reinforce: 2, sky: 'rain' },
      state: {
        units: [shadow],
        traps: [{ kind: 'rift', pos: { x: 3, y: 3 }, side: 'alien', by: 'rift-trap' }],
        map: { barrels: new Set(['1,1']), vision: 4, balconies: new Set(['1,1']) },
        objective: { kind: 'courier', zone: [], id: 'x' },
      },
    } as unknown as Mission;
    const lines = briefingLines(mission);
    expect(lines).toHaveLength(8);
    for (const l of lines) expect(l).not.toMatch(CYR);
    const u = (id: string, name: string, side: 'player' | 'alien', extra = {}): Unit =>
      makeUnit({ id, name, side, pos: { x: 1, y: 1 }, ...extra });
    const units = [
      u('s1', 'Олена', 'player'),
      u('s2', 'Іван', 'player', { alive: false }),
      u('g', 'Генератор', 'player', { objective: true, alive: false }),
      u('s3', 'Тарас', 'player'),
      u('a1', 'Демон Вирг', 'alien'),
      { ...shadow },
    ];
    const ev = [
      { type: 'shot', shooterId: 'a1', targetId: 's1', hit: true, damage: 3 },
      { type: 'death', unitId: 's2' },
      { type: 'death', unitId: 'g' },
      { type: 'unveil', unitId: 'a2' },
      { type: 'grenade', bomb: true, hits: [{ unitId: 's3', damage: 2 }] },
      { type: 'shot', shooterId: 's3', targetId: 'a1', hit: true, damage: 3 },
      { type: 'death', unitId: 'a1', killerId: 's3' },
    ] as unknown as GameEvent[];
    const sum = alienTurnSummary(ev, units, new Set(['1,1']));
    for (const l of sum.lines) expect(l).not.toMatch(CYR);
    expect(sum.lines).toContain('✝ Ivan was killed');
    expect(sum.lines).toContain('Overwatch: Taras — hit, demon destroyed');
    expect(turnStripHtml(sum, () => '')).not.toMatch(CYR);
    const card = resultCardHtml({ turns: 4, killed: 2, aliens: 3, bonus: 120, wounded: [], lost: [], squad: [] });
    expect(card).not.toMatch(CYR);
    expect(card).toContain('+120 cr.');
  });
});
