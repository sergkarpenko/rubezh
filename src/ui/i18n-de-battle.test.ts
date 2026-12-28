// @vitest-environment jsdom
// п56.4 (Т.553, ADR-0303 п. 2, 13): німецькі словники бою (`battle`, `combat`, `rules`, `input`, `journal`) — ті самі
// ключі й параметри, що `uk`; без англійських підстановок поза переліком однакових слів; рід — пари однакові; бій
// німецькою (тулбар, меню ворога, смуга загону, банери й картка результату, журнал, відмови) — без кирилиці.
import { afterEach, describe, expect, it } from 'vitest';
import { setLang, t, type Entry } from './i18n';
import { BATTLE_UK } from './i18n/uk/battle';
import { BATTLE_EN } from './i18n/en/battle';
import { BATTLE_DE } from './i18n/de/battle';
import { COMBAT_UK } from './i18n/uk/combat';
import { COMBAT_EN } from './i18n/en/combat';
import { COMBAT_DE } from './i18n/de/combat';
import { RULES_UK } from './i18n/uk/rules';
import { RULES_EN } from './i18n/en/rules';
import { RULES_DE } from './i18n/de/rules';
import { INPUT_UK } from './i18n/uk/input';
import { INPUT_EN } from './i18n/en/input';
import { INPUT_DE } from './i18n/de/input';
import { JOURNAL_UK } from './i18n/uk/journal';
import { JOURNAL_EN } from './i18n/en/journal';
import { JOURNAL_DE } from './i18n/de/journal';
import { createGame, makeUnit, type GameEvent, type GameState, type Unit } from '../core/combat';
import { ENEMY_KINDS, makeEnemy, type EnemyKind } from '../core/enemies';
import { WEAPONS, type WeaponId } from '../core/weapons';
import { PROJECT_CATALOG, type ProjectId } from '../core/research';
import { WORKSHOP_CATALOG, type ItemId } from '../core/workshop';
import { lossRecord, newCareer } from '../core/career';
import type { Mission, MissionOp } from '../core/mission';
import type { IncidentType } from '../core/incidents';
import { RULE_TEXT, type RuleCode, type RuleParams } from '../core/rules';
import { itemEffect, plainProjectEffect, projectEffect, weaponEffect } from './effects';
import { careerPathHtml, roleDialogHtml, roleTileView, xpLine } from './roles';
import { TACTICS_ACTIONS, TOOLBAR_ACTIONS, fireModeHint } from './toolbar';
import { enemyMenuHtml, enemyMenuView } from './enemy-menu';
import { squadCardLabel, type SquadCardView } from './squad-strip';
import { coverMenuLine } from './cover-ui';
import { briefingLines, campaignBanner, evacConfirmText, heavyTileView, incidentBanner } from './battle';
import { alienTurnSummary, bannerParts, resultCardHtml, turnStripHtml } from './battle-feedback';
import { OP_VIEW } from './battle-op';
import { INCIDENT_SLUG } from './incidents-panel';
import { battleEventText, broodLines, lossLineText } from './journal';
import { ruleUiText } from './rule-text';

const CYR = /[Ѐ-ӿ]/;
type D = Readonly<Record<string, Entry>>;

afterEach(() => {
  setLang('uk');
});

const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();

const AREAS: readonly (readonly [string, D, D, D])[] = [
  ['battle', BATTLE_UK, BATTLE_EN, BATTLE_DE],
  ['combat', COMBAT_UK, COMBAT_EN, COMBAT_DE],
  ['rules', RULES_UK, RULES_EN, RULES_DE],
  ['input', INPUT_UK, INPUT_EN, INPUT_DE],
  ['journal', JOURNAL_UK, JOURNAL_EN, JOURNAL_DE],
];

/** Рядки, однакові англійською й німецькою (формати, символи, «Auto», «Champion», «Generator», «Gel»; ADR-0303 EARS 2). */
const SAME_AS_EN = new Set([
  'fx.apChange',
  'fx.opticsNow',
  'tb.autoBattle',
  'em.champion',
  'unit.name',
  'unit.generator',
  'in.sel',
  'jl.shot',
  'jl.barkSay', // п61.3: «Ім'я: репліка» — без слів
  'jl.brood.one',
  'in.heal.gel',
  'rule.trophy.lack',
]);

const OPS = Object.keys(OP_VIEW) as MissionOp[];
const INCIDENTS = Object.keys(INCIDENT_SLUG) as IncidentType[];
const OUTCOMES = ['перемога', 'поразка', 'евакуйовано'] as const;
const fighter = (w: WeaponId, ap: number): Unit =>
  makeUnit({ id: 's1', name: 'Олена', side: 'player', pos: { x: 1, y: 1 }, weapon: { ...WEAPONS[w] }, ap });
const game = (): GameState => createGame({ map: { width: 9, height: 9, blocked: new Set<string>() }, units: [fighter('rifle', 10)] });

describe('п56.4: німецькі словники battle, combat, rules, input, journal', () => {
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

  it('рід: німецькою дієслово не змінюється — пари m / f / n однакові', () => {
    const pairs: [string, string][] = [];
    for (const [, , , de] of AREAS)
      for (const k of Object.keys(de)) {
        const m = /^(.*)(\.m|M)(Cap)?$/.exec(k);
        if (m)
          for (const f of ['.f', 'F', '.n']) if (m[2]!.startsWith('.') === f.startsWith('.')) pairs.push([k, m[1]! + f + (m[3] ?? '')]);
      }
    const all = Object.assign({}, ...AREAS.map((a) => a[3])) as D;
    const checked = pairs.filter(([, f]) => f in all);
    expect(checked.length).toBeGreaterThan(10);
    for (const [m, f] of checked) expect(all[f], f).toEqual(all[m]);
  });
});

describe('п56.4: бій німецькою — без кирилиці', () => {
  it('банери результату: наслідки (Bedrohung, Vertrauen, Versuch, Credits) видно рядком, як українською', () => {
    const banners = (): string[] => [
      ...OPS.flatMap((op) => OUTCOMES.map((o) => campaignBanner(op, o, { ngPlus: 1 }))),
      ...INCIDENTS.flatMap((ty) => OUTCOMES.map((o) => incidentBanner(ty, o))),
    ];
    const uk = banners().map((b) => bannerParts(b).shown);
    setLang('de');
    const de = banners();
    for (const b of de) expect(b).not.toMatch(CYR);
    expect(de.map((b) => bannerParts(b).shown)).toEqual(uk);
  });

  it('тулбар, ефекти предметів і зброї, укриття, ролі, важка зброя, «Den Letzten evakuieren?»', () => {
    setLang('de');
    const s = makeUnit({ id: 's1', side: 'player', pos: { x: 0, y: 0 }, maxHp: 10, hp: 10, firingAccuracy: 0.6 });
    const st = game();
    st.roles = { s1: { role: 'medic', used: false, spec: 'rescuer' } };
    const texts = [
      ...(Object.keys(PROJECT_CATALOG) as ProjectId[]).flatMap((id) => [
        projectEffect(id),
        projectEffect(id, s),
        plainProjectEffect(id, s),
      ]),
      ...(Object.keys(WORKSHOP_CATALOG) as ItemId[]).map((id) => itemEffect(id, s)),
      ...(Object.keys(WEAPONS) as WeaponId[]).flatMap((id) => [weaponEffect(id), fireModeHint('auto', '3', WEAPONS[id])]),
      ...[...TOOLBAR_ACTIONS, ...TACTICS_ACTIONS].flatMap((a) => [a.label, a.hint]),
      ...(['full', 'half', 'none'] as const).map((c) => coverMenuLine(c) ?? ''),
      ...[0, 2, 5, 9].flatMap((xp) => {
        const c = { ...newCareer(0), xp, role: xp >= 2 ? ('sniper' as const) : null };
        return [xpLine(c), careerPathHtml(c), roleDialogHtml(c, 's1')];
      }),
      JSON.stringify([roleTileView(st, null), roleTileView(st, 's1')]),
      ...[undefined, fighter('launcher', 10), fighter('jet', 1)].map(heavyTileView).flatMap((v) => [v.label, v.hint, v.reason ?? '']),
      ...[...OPS, undefined].map((op) => evacConfirmText(st, undefined, 'Олена', op)),
    ];
    for (const x of texts) expect(x).not.toMatch(CYR);
    expect(fireModeHint('snap', '1')).toBe('3 AP · ×0,8 · 1 Schuss · Taste 1');
    expect(TOOLBAR_ACTIONS.map((a) => a.label)).toContain('Lauerstellung');
    expect(xpLine({ ...newCareer(0), xp: 5 })).toBe('Erfahrung 5 · bis Veteran: 4');
    expect(evacConfirmText(st, 'порятунок', 'Олена')).toMatch(/^Olena ist der letzte Agent/);
  });

  it('меню на ворогові для кожного типу й смуга загону', () => {
    setLang('de');
    for (const kind of Object.keys(ENEMY_KINDS) as EnemyKind[]) {
      const st = game();
      const e = makeEnemy(kind, 'a1', 0, { x: 6, y: 2 }, 3);
      st.units.push(e);
      e.brood = 'shadow';
      e.champion = true;
      e.overwatch = true;
      const html = enemyMenuHtml(enemyMenuView(st, e, st.units[0]));
      expect(html.replace(/data-[a-z]+="[^"]*"/g, ''), kind).not.toMatch(CYR);
      expect(html, kind).toMatch(/~\d+\u00A0%/); // п56.5: шанс пострілу — «~62 %» з нерозривним пробілом
    }
    const cards: SquadCardView[] = [
      { id: 's1', name: 'Олена', hp: 5, maxHp: 10, ap: 3, maxAp: 10, status: 'ready', selected: true, callsign: 'Крук', stim: false },
      { id: 's2', name: 'Іван', hp: 0, maxHp: 10, ap: 0, maxAp: 10, status: 'down', selected: false },
      { id: 'c1', name: 'Цивільний 1', hp: 4, maxHp: 4, ap: 4, maxAp: 4, status: 'evac', selected: false, civilian: true },
    ];
    expect(cards.map(squadCardLabel)).toEqual([
      'Olena „Rabe“: HP 5/10 · AP 3/10 · Stimulans verbraucht',
      'Iwan: gefallen',
      'Zivilist 1: evakuiert',
    ]);
  });

  it('брифінг, смуга ходу демонів, картка результату й журнал бою', () => {
    setLang('de');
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
    for (const l of briefingLines(mission)) expect(l).not.toMatch(CYR);
    const u = (id: string, name: string, side: 'player' | 'alien', extra = {}): Unit =>
      makeUnit({ id, name, side, pos: { x: 1, y: 1 }, ...extra });
    const units = [
      u('s1', 'Олена', 'player'),
      u('s2', 'Іван', 'player', { alive: false }),
      u('s3', 'Тарас', 'player'),
      u('a1', 'Демон Вирг', 'alien'),
      { ...shadow },
    ];
    const ev = [
      { type: 'death', unitId: 's2' },
      { type: 'unveil', unitId: 'a2' },
      { type: 'shot', shooterId: 's3', targetId: 'a1', hit: true, damage: 3 },
      { type: 'death', unitId: 'a1', killerId: 's3' },
    ] as unknown as GameEvent[];
    const sum = alienTurnSummary(ev, units, new Set(['1,1']));
    for (const l of sum.lines) expect(l).not.toMatch(CYR);
    expect(sum.lines).toContain('✝ Iwan ist gefallen');
    expect(sum.lines).toContain('Lauerstellung: Taras — Treffer, Dämon vernichtet');
    expect(turnStripHtml(sum, () => '')).not.toMatch(CYR);
    const card = resultCardHtml({ turns: 4, killed: 2, aliens: 3, bonus: 120, wounded: [], lost: [], squad: [] });
    expect(card).not.toMatch(CYR);
    expect(card).toContain('+120 Cr.');
    const events = [
      { type: 'shot', shooterId: 'a', targetId: 'b', hit: false, damage: 0, mode: 'aimed' },
      { type: 'death', unitId: 'b' },
      { type: 'grenade', unitId: 'a', center: { x: 1, y: 2 }, hits: [] },
      { type: 'smoke_end' },
    ] as unknown as GameEvent[];
    expect(events.map((e) => battleEventText(e, (id) => (id === 'a' ? 'Olena' : 'Hetzhund'))?.text)).toEqual([
      'Olena → Hetzhund (Gezielt): daneben',
      '✝ Hetzhund ist gefallen',
      '✦ Olena wirft eine Granate auf (1, 2): niemand in der Fläche',
      '☁ Die Wolke hat sich verzogen',
    ]);
    const line = lossLineText(
      lossRecord(makeUnit({ id: 's', side: 'player', pos: { x: 0, y: 0 }, kills: 1 }), { ...newCareer(0), missions: 1 })
    );
    expect(line).toMatch(/^✝ Verloren: Rekrut „[^„“]+“ — 2 Einsätze, 1 Abschuss$/);
    const brood = broodLines([makeUnit({ id: 'x', side: 'alien', pos: { x: 0, y: 0 }, brood: 'ash', champion: true, maxHp: 12 })]);
    for (const l of brood) expect(l).not.toMatch(CYR);
    expect(t('res.consequence')).toBe('Bedrohung|Vertrauen|Versuch|Credits');
  });

  it('відмови дій бою — без кирилиці й без незаміщених {параметрів}', () => {
    setLang('de');
    const p: RuleParams = { weapon: WEAPONS.jet.name, mode: 'aimed', action: 'assault', roleOf: 'sniper', n: 2 };
    for (const code of Object.keys(RULE_TEXT) as RuleCode[]) {
      if (!/^(watch|move|fire|target|heal|throw|smoke|jam|shell|jet|barrel|evac|plant|role|aid|stim)\./.test(code)) continue;
      const s = ruleUiText({ code, params: p });
      expect(s, code).not.toMatch(CYR);
      expect(s, code).not.toMatch(/\{\w+\}/);
    }
    expect(ruleUiText({ code: 'role.other', params: { action: 'assault', roleOf: 'assault' } })).toBe(
      '„Sprint“ ist die Aktion der Rolle Stürmer'
    );
    expect(ruleUiText({ code: 'watch.weapon', params: { weapon: WEAPONS.jet.name } })).toBe(
      'Dampfwerfer „Geysir“ kann nicht aus der Lauerstellung feuern'
    );
  });
});
