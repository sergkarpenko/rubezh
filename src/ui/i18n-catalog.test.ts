// @vitest-environment jsdom
// п55.3в (Т.537, ADR-0301 п. 9–10): назви з ядра за ідентифікатором (словник `catalog`) і рядки сейва з пулів ядра
// (імена, позивні, біографії — `people`). Українською — рівно рядки ядра; англійською — без кирилиці; рядок поза
// пулом — як є (сейв не змінюється).
import { afterEach, describe, expect, it } from 'vitest';
import { setLang, pooled, type Entry } from './i18n';
import { CATALOG_UK } from './i18n/uk/catalog';
import { CATALOG_EN } from './i18n/en/catalog';
import { PEOPLE_UK } from './i18n/uk/people';
import { PEOPLE_EN } from './i18n/en/people';
import { ITEM_IDS, WORKSHOP_CATALOG, itemName, orderName, type ItemId } from '../core/workshop';
import {
  PROJECT_CATALOG,
  SPEC_NAMES,
  missingTrophies,
  projectName,
  emptyTrophies,
  type ProjectId,
  type ScientistSpec,
} from '../core/research';
import { ENEMY_KINDS, type EnemyKind } from '../core/enemies';
import { BRANCH_NAMES, RANK_NAMES, type CareerBranch } from '../core/career';
import { WEAPONS, type WeaponId } from '../core/weapons';
import {
  bioText,
  branchText,
  callsignText,
  enemyText,
  itemText,
  orderText,
  projectText,
  rankText,
  scientistNameText,
  soldierNameText,
  specText,
  trophyLackText,
  weaponText,
} from './core-names';

const CYR = /[Ѐ-ӿ]/;

afterEach(() => {
  setLang('uk');
});

const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => (s.match(/\{\w+\}/g) ?? []).sort();

describe('п55.3в: словник catalog', () => {
  it('ті самі ключі; en — непорожні рядки без кирилиці з тими самими {параметрами}; без «"», «<», «>», «&»', () => {
    expect(Object.keys(CATALOG_EN).sort()).toEqual(Object.keys(CATALOG_UK).sort());
    for (const [k, v] of Object.entries(CATALOG_EN) as [string, Entry][]) {
      const u = (CATALOG_UK as Readonly<Record<string, Entry>>)[k]!;
      for (const s of forms(v)) {
        expect(s, k).not.toBe('');
        expect(s, k).not.toMatch(CYR);
        expect(params(s), k).toEqual(params(forms(u)[0]!));
      }
      for (const s of forms(v)) expect(s, k).not.toMatch(/["<>&]/);
    }
  });

  it('українською — рівно назви ядра (itemName, projectName, orderName, ENEMY_KINDS, WEAPONS, RANK_NAMES)', () => {
    for (const id of Object.keys(WORKSHOP_CATALOG) as ItemId[]) expect(itemText(id), id).toBe(itemName(id));
    for (const id of Object.keys(PROJECT_CATALOG) as ProjectId[]) expect(projectText(id), id).toBe(projectName(id));
    for (const k of Object.keys(ENEMY_KINDS) as EnemyKind[]) expect(enemyText(k), k).toBe(ENEMY_KINDS[k].name);
    for (const w of Object.keys(WEAPONS) as WeaponId[]) expect(weaponText(w), w).toBe(WEAPONS[w].name);
    RANK_NAMES.forEach((r, i) => expect(rankText(i)).toBe(r));
    for (const s of Object.keys(SPEC_NAMES) as ScientistSpec[]) expect(specText(s)).toBe(SPEC_NAMES[s]);
    for (const b of Object.keys(BRANCH_NAMES) as CareerBranch[]) expect(branchText(b)).toBe(BRANCH_NAMES[b]);
    for (const o of [{ id: 'interceptor' as const }, ...ITEM_IDS.map((id) => ({ id }))]) expect(orderText(o)).toBe(orderName(o));
  });

  it('ідентифікатор поза каталогом (сейв, п53.3) — як є, як itemName / projectName ядра; обома мовами', () => {
    for (const lang of ['uk', 'en'] as const) {
      setLang(lang);
      expect(itemText('ghost' as ItemId)).toBe(itemName('ghost' as ItemId));
      expect(projectText('ghost' as ProjectId)).toBe(projectName('ghost' as ProjectId));
      expect(orderText({ id: 'ghost' as ItemId })).toBe('ghost');
    }
  });

  it('«Бракує трофеїв» українською — як missingTrophies ядра; англійською — словами словника', () => {
    const tr = { ...emptyTrophies(), demon: 2, champion: 0 };
    for (const cost of [undefined, { demon: 6, hound: 3 }, { golem: 2, eye: 1, champion: 1 }, { demon: 1 }, { demon: 3 }])
      expect(trophyLackText(tr, cost)).toBe(missingTrophies(tr, cost));
    setLang('en');
    expect(trophyLackText(tr, { demon: 6, champion: 1 })).toBe('Not enough trophies: demon 2 of 6, champion 0 of 1');
  });
});

describe('п55.3в: пули імен, позивних і біографій (рядки сейва)', () => {
  it('пули en — тієї самої довжини, без кирилиці й повторів; позивні не збігаються з іменами', () => {
    for (const pool of Object.keys(PEOPLE_UK) as (keyof typeof PEOPLE_UK)[]) {
      expect(PEOPLE_EN[pool], pool).toHaveLength(PEOPLE_UK[pool].length);
      for (const s of PEOPLE_EN[pool]) {
        expect(s, pool).not.toMatch(CYR);
        expect(s, pool).not.toMatch(/["<>&]/);
      }
      expect(new Set(PEOPLE_EN[pool]).size, pool).toBe(PEOPLE_EN[pool].length);
    }
    const names = new Set([...PEOPLE_EN.soldier, ...PEOPLE_EN.scientist]);
    expect(PEOPLE_EN.callsign.filter((c) => names.has(c))).toEqual([]);
  });

  it('українською рядок той самий; англійською — за індексом пулу, номер кола зберігається; поза пулом — як є', () => {
    expect(soldierNameText('Іван 2')).toBe('Іван 2');
    expect(callsignText('Крук')).toBe('Крук');
    setLang('en');
    expect(soldierNameText('Іван')).toBe('Ivan');
    expect(soldierNameText('Ада 3')).toBe('Ada 3');
    expect(scientistNameText('Зінаїда 2')).toBe('Zinaida 2');
    expect(callsignText('Крук 2')).toBe('Raven 2');
    expect(soldierNameText('Невідомий')).toBe('Невідомий');
    expect(soldierNameText('Невідомий 2')).toBe('Невідомий 2');
    expect(scientistNameText('Зінаїда')).toBe('Zinaida');
    expect(callsignText('Крук')).toBe('Raven');
    expect(callsignText('Ґрафіт')).toBe('Graphite');
    expect(bioText(PEOPLE_UK.bio[0]!)).toBe(PEOPLE_EN.bio[0]);
    expect(bioText('інша біографія')).toBe('інша біографія');
    expect(pooled('callsign', 'немає')).toBeNull();
  });
});
