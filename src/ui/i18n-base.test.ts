// @vitest-environment jsdom
// п55.3б (Т.536, ADR-0301): словник `base` — ті самі ключі й параметри в обох мовах; панелі бази англійською
// (картки «Лабораторії», «Кузні», «Алхімічної», «Спорядження перед вильотом», стан перехоплювача) — словами словника
// `en`; назви й ефекти з ядра (предмети, протоколи, імена) — п55.3в, тут не перевіряються.
import { afterEach, describe, expect, it } from 'vitest';
import { setLang, t, type Entry } from './i18n';
import { BASE_UK } from './i18n/uk/base';
import { BASE_EN } from './i18n/en/base';
import { createParty } from '../core/save';
import { missionSquad } from '../core/squad';
import { labCardHtml, newLabCardState, nextLevelText, specEffectText } from './research-panel';
import { alchemyCardHtml, forgeCardHtml, itemState, newForgeCardState } from './workshop-panel';
import { loadoutHtml, missionBrief } from './loadout';
import { fighterStatus, fighterWhere, rangeName } from './fighter-texts';
import { itemTileLabel } from './item-toggle';

const CYR = /[Ѐ-ӿ]/;

afterEach(() => {
  setLang('uk');
});

const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => (s.match(/\{\w+\}/g) ?? []).sort();
const textOf = (html: string): string => {
  const d = document.createElement('div');
  d.innerHTML = html;
  return d.textContent;
};

describe('п55.3б: словник base', () => {
  it('ті самі ключі; en — непорожні рядки без кирилиці з тими самими {параметрами}; без «"», «<», «>», «&»', () => {
    expect(Object.keys(BASE_EN).sort()).toEqual(Object.keys(BASE_UK).sort());
    for (const [k, v] of Object.entries(BASE_EN) as [string, Entry][]) {
      const u = (BASE_UK as Readonly<Record<string, Entry>>)[k]!;
      expect(typeof v, k).toBe(typeof u);
      for (const s of forms(v)) {
        if (k !== 'base.price') expect(s, k).not.toBe('');
        expect(s, k).not.toMatch(CYR);
        expect(params(s), k).toEqual(params(forms(u)[0]!));
      }
      for (const s of [...forms(v), ...forms(u)]) expect(s, k).not.toMatch(/["<>&]/);
    }
  });

  it('множина: «+N очко / очки / очок за добу» і «+N point(s) per day»', () => {
    expect([1, 2, 5, 21].map((n) => t('lab.pointsPerDay', { n }))).toEqual([
      '+1 очко за добу',
      '+2 очки за добу',
      '+5 очок за добу',
      '+21 очко за добу',
    ]);
    setLang('en');
    expect([1, 2].map((n) => t('lab.pointsPerDay', { n }))).toEqual(['+1 point per day', '+2 points per day']);
    expect(specEffectText({ id: 'в1', name: 'X', spec: 'researcher', done: 0 })).toBe('+1 point per day');
    expect(nextLevelText({ id: 'в1', name: 'X', spec: 'researcher', done: 0 })).toMatch(/^to level 2: \d+ more protocols?$/);
  });
});

describe('п55.3б: панелі бази англійською', () => {
  it('картки «Лабораторії», «Кузні» й «Алхімічної» — підписи словника en, без українських', () => {
    const party = createParty(42);
    party.econ.money = 5000;
    setLang('en');
    const lab = textOf(labCardHtml(party, newLabCardState(), false, ''));
    for (const w of ['Protocols', 'Key', 'Weapons', 'Squad', 'Arsenal', 'In progress 0 of ', 'Research: ']) expect(lab).toContain(w);
    for (const w of ['Протоколи', 'Ключові', 'Штат', 'Дослідити', 'Вербувати']) expect(lab).not.toContain(w);
    const forge = textOf(forgeCardHtml(party, newForgeCardState(), false, ''));
    for (const w of ['Queue', 'empty: the Forge is idle', 'Storage', 'Interceptor', 'Gear', 'Mods', 'Ready in ', 'Order: '])
      expect(forge).toContain(w);
    for (const w of ['Черга', 'Склад', 'Перехоплювач', 'Спорядження', 'Замовити']) expect(forge).not.toContain(w);
    // п65.3 (ADR-0325), Т.636: вкладка «Interceptor» — плитка й опис нового перехоплювача, ангари
    const fighter = textOf(forgeCardHtml(party, { ...newForgeCardState(), group: 3 }, false, ''));
    for (const w of ['New interceptor', ' · have 1 of 3', 'Hangar:', 'Order: ']) expect(fighter).toContain(w);
    for (const w of ['Перехоплювач', 'Ангар', 'Замовити']) expect(fighter).not.toContain(w);
    const alchemy = textOf(alchemyCardHtml(party, newForgeCardState(), false, '', ''));
    for (const w of ['Brewing · lines', 'In storage', 'Recipes', 'Brew: ']) expect(alchemy).toContain(w);
    for (const w of ['Варіння', 'На складі', 'Рецепти', 'Зварити']) expect(alchemy).not.toContain(w);
    expect(itemState(party, 'medkit')).toEqual({ text: 'not researched', cls: 'lock' });
  });

  it('«Спорядження перед вильотом»: заголовок, кнопки, смуга брифінгу; стан і дальність перехоплювача', () => {
    const party = createParty(42);
    setLang('en');
    const html = textOf(loadoutHtml(party, missionSquad(party.roster), missionBrief(party, { kind: 'seal', region: 'west' })));
    for (const w of ['Loadout before the sortie', 'Deploy squad', 'Cancel', 'Seal', 'Port district', 'Weapon:']) expect(html).toContain(w);
    for (const w of ['Спорядження', 'Висадити', 'Скасувати', 'Печать', 'район']) expect(html).not.toContain(w);
    expect(missionBrief(party, { kind: 'sortie' })?.title).toBe('Sortie 1 Beyond');
    expect(missionBrief(party, { kind: 'last-stand' })?.title).toBe('Last Stand');
    expect(fighterStatus('ремонт')).toBe('repair');
    expect(rangeName('впритул')).not.toMatch(CYR);
    expect(fighterWhere('east')).toBe('in the Industrial Zone hangar');
    expect(itemTileLabel({ item: 'medkit', on: false, stock: 2 })).toMatch(/: issue, in storage 2$/);
  });
});
