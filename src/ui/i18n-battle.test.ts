// @vitest-environment jsdom
// п55.4а (Т.529, ADR-0301): словник `battle` — ті самі ключі й параметри в обох мовах; ефекти предметів, зброї й
// протоколів, ролі й вікна підвищення, тулбар, меню на ворогові й смуга загону англійською — без кирилиці; імена
// юнітів бою з рядка ядра — мовою інтерфейсу (українською — як є).
import { afterEach, describe, expect, it } from 'vitest';
import { setLang, type Entry } from './i18n';
import { BATTLE_UK } from './i18n/uk/battle';
import { BATTLE_EN } from './i18n/en/battle';
import { createGame, makeUnit, type GameState } from '../core/combat';
import { ENEMY_KINDS, ENEMY_NAMES, enemyName, makeEnemy, type EnemyKind } from '../core/enemies';
import { CHAMPION_NAMES, ENEMY_BROODS, broodEffect, type BroodId } from '../core/broods';
import { BRANCH_EFFECTS, newCareer, type CareerBranch } from '../core/career';
import { WEAPONS, type WeaponId } from '../core/weapons';
import { PROJECT_CATALOG, type ProjectId } from '../core/research';
import { WORKSHOP_CATALOG, type ItemId } from '../core/workshop';
import { itemEffect, plainProjectEffect, projectEffect, weaponEffect } from './effects';
import { branchDialogHtml, careerPathHtml, roleDialogHtml, roleTileView, xpLine } from './roles';
import { TACTICS_ACTIONS, TOOLBAR_ACTIONS, fireModeHint } from './toolbar';
import { enemyMenuHtml, enemyMenuView } from './enemy-menu';
import { squadCardLabel, squadStripHtml, type SquadCardView } from './squad-strip';
import { coverMenuLine } from './cover-ui';
import { branchFxText, broodEffectText, unitNameText, weaponNameText } from './core-names';

const CYR = /[Ѐ-ӿ]/;

afterEach(() => {
  setLang('uk');
});

const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const KINDS = Object.keys(ENEMY_KINDS) as EnemyKind[];

function game(): GameState {
  const map = { width: 20, height: 20, blocked: new Set<string>() };
  const s = makeUnit({ id: 's1', name: 'Олена', side: 'player', pos: { x: 2, y: 2 }, firingAccuracy: 0.65 });
  return createGame({ map, units: [s], items: { s1: { medkit: false, grenade: true } } });
}

describe('п55.4а: словник battle', () => {
  it('ті самі ключі; en — непорожні рядки без кирилиці з тими самими {параметрами}; без «"», «<», «>», «&»', () => {
    expect(Object.keys(BATTLE_EN).sort()).toEqual(Object.keys(BATTLE_UK).sort());
    for (const [k, v] of Object.entries(BATTLE_EN) as [string, Entry][]) {
      const u = (BATTLE_UK as Readonly<Record<string, Entry>>)[k]!;
      expect(typeof v, k).toBe(typeof u);
      for (const s of forms(v)) {
        expect(s, k).not.toBe('');
        expect(s, k).not.toMatch(CYR);
        expect(params(s), k).toEqual(params(forms(u)[0]!));
      }
      for (const s of [...forms(v), ...forms(u)]) expect(s, k).not.toMatch(/["<>&]/);
    }
  });

  it('імена юнітів бою: українською — рядок ядра; англійською — за пулом і глосарієм, номер кола зберігається', () => {
    const names = [
      ...KINDS.flatMap((k) => [0, 1, 9].map((i) => enemyName(k, i, 7))),
      ...CHAMPION_NAMES.map((n) => ENEMY_KINDS.hound.name + ' ' + n),
      'Турель 2',
      'Цивільний 1',
      'Вузол щита 3',
      'Якір Розриву',
      'Генератор',
      'Техномант',
      'Іван 2',
    ];
    for (const n of names) expect(unitNameText(n)).toBe(n);
    expect(unitNameText('Хтось')).toBe('Хтось');
    setLang('en');
    for (const n of names) expect(unitNameText(n), n).not.toMatch(CYR);
    expect(unitNameText(ENEMY_KINDS.demon.name + ' ' + ENEMY_NAMES.demon[0] + ' 2')).toBe('Demon Vyrh 2');
    expect(unitNameText(enemyName('queen', 0, 1))).toBe('Brood Queen');
    expect(unitNameText('Турель 2')).toBe('Turret 2');
    expect(unitNameText('Хтось')).toBe('Хтось'); // не з ядра — як є
  });

  it('назви зброї, виводки й ефекти розвилок: українською — рядки ядра', () => {
    for (const k of KINDS) expect(weaponNameText(ENEMY_KINDS[k].weapon.name)).toBe(ENEMY_KINDS[k].weapon.name);
    for (const id of Object.keys(WEAPONS) as WeaponId[]) expect(weaponNameText(WEAPONS[id].name)).toBe(WEAPONS[id].name);
    for (const b of Object.keys(BRANCH_EFFECTS) as CareerBranch[]) expect(branchFxText(b)).toBe(BRANCH_EFFECTS[b]);
    for (const b of Object.keys(ENEMY_BROODS) as BroodId[])
      for (const champion of [false, true]) {
        const u = { brood: b, champion, kind: 'hound' as const };
        expect(broodEffectText(u)).toBe(broodEffect(u));
      }
    setLang('en');
    for (const k of KINDS) expect(weaponNameText(ENEMY_KINDS[k].weapon.name), k).not.toMatch(CYR);
  });
});

describe('п55.4а: бій англійською без кирилиці', () => {
  it('ефекти предметів, зброї й протоколів; плитки тулбара; укриття', () => {
    setLang('en');
    const s = makeUnit({ id: 's1', side: 'player', pos: { x: 0, y: 0 }, maxHp: 10, hp: 10, firingAccuracy: 0.6 });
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
    ];
    for (const x of texts) expect(x).not.toMatch(CYR);
    expect(fireModeHint('snap', '1')).toBe('3 AP · ×0.8 · 1 round · key 1');
  });

  it('ролі: рядок досвіду, шлях кар’єри, вікна ролі й підвищення, плитка ролі', () => {
    setLang('en');
    for (const xp of [0, 2, 5, 9]) {
      const c = { ...newCareer(0), xp, role: xp >= 2 ? ('sniper' as const) : null };
      for (const h of [
        xpLine(c),
        careerPathHtml(c),
        roleDialogHtml(c, 's1'),
        branchDialogHtml(c, 'sergeant', 's1'),
        branchDialogHtml(c, 'veteran', 's1'),
      ])
        expect(h).not.toMatch(CYR);
    }
    expect(xpLine({ ...newCareer(0), xp: 5 })).toBe('experience 5 · to Veteran: 4');
    const st = game();
    st.roles = { s1: { role: 'medic', used: false, spec: 'rescuer' } };
    expect(JSON.stringify([roleTileView(st, null), roleTileView(st, 's1')])).not.toMatch(CYR);
  });

  it('меню на ворогові для кожного типу й смуга загону', () => {
    setLang('en');
    for (const kind of KINDS) {
      const st = game();
      const e = makeEnemy(kind, 'a1', 0, { x: 6, y: 2 }, 3);
      st.units.push(e);
      e.brood = 'shadow';
      e.champion = true;
      e.overwatch = true;
      const html = enemyMenuHtml(enemyMenuView(st, e, st.units[0])).replace(/data-[a-z]+="[^"]*"/g, '');
      expect(html, kind).not.toMatch(CYR);
    }
    const cards: SquadCardView[] = [
      { id: 's1', name: 'Олена', hp: 5, maxHp: 10, ap: 3, maxAp: 10, status: 'ready', selected: true, callsign: 'Крук', stim: false },
      { id: 's2', name: 'Іван', hp: 0, maxHp: 10, ap: 0, maxAp: 10, status: 'down', selected: false },
      { id: 'c1', name: 'Цивільний 1', hp: 4, maxHp: 4, ap: 4, maxAp: 4, status: 'evac', selected: false, civilian: true },
    ];
    expect(squadStripHtml(cards)).not.toMatch(CYR);
    expect(cards.map(squadCardLabel)).toEqual([
      'Olena ‘Raven’: HP 5/10 · AP 3/10 · stimulant used',
      'Ivan: killed',
      'Civilian 1: evacuated',
    ]);
  });
});
