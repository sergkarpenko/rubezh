// @vitest-environment jsdom
// п44.2 (ADR-0284): картинки предметів «Кузні» й рецептів казана — атлас item-icons.png, клітинка на кожен виріб.
import { describe, expect, it } from 'vitest';
import { ALL_BREW_IDS, LOOT_IDS, isLootItem, itemName } from '../core/workshop';
import { isForgeWeapon } from '../core/weapons';
import { ITEM_ICON_IDS, hasItemIcon, itemIconHtml } from './item-icon';
import { WORKSHOP_UI_ITEMS } from './workshop-panel';

const el = (html: string): HTMLElement => {
  const d = document.createElement('div');
  d.innerHTML = html;
  return d.firstElementChild as HTMLElement;
};

describe('п44.2: картинки предметів', () => {
  it('кожен виріб «Кузні», крім зброї, «Бронеплит», «Жайвора» (свій файл) і «Крота» (кодом), і кожен рецепт казана має свою клітинку — 17, без повторів', () => {
    // п59.3: «Бронеплити» — значок кодом (`platesIconHtml`, pilot.ts), клітинки в аркуші немає; п67.4 (Т.652): модулі слота
    // «система» — клітинки 15–16 (Gemini); «Жайвір» — свій файл (ADR-0366 п. 21)
    const apart = ['armor-plates', 'skylark', 'mole'];
    const need = [...WORKSHOP_UI_ITEMS.filter((id) => !isForgeWeapon(id) && !apart.includes(id) && !isLootItem(id)), ...ALL_BREW_IDS];
    expect([...ITEM_ICON_IDS].sort()).toEqual([...need].sort());
    expect(ITEM_ICON_IDS).toHaveLength(17);
    expect(new Set(ITEM_ICON_IDS).size).toBe(17);
    expect(ITEM_ICON_IDS.slice(15)).toEqual(['sensor-mast', 'afterburner']); // порядок конвертера convert_p67_t652.py
    for (const id of need) expect(hasItemIcon(id)).toBe(true);
    expect(hasItemIcon('thunder')).toBe(false);
  });

  // п75.5 (Т.724, ADR-0355): вироби зі здобичі — свій аркуш loot-icons.webp, клітинка на кожен у порядку LOOT_IDS
  it('виріб зі здобичі — клітинка аркуша здобичі; розмір, назва й aria — ті самі, що в решти предметів', () => {
    expect([...LOOT_IDS]).toEqual(['venom', 'fuse', 'web', 'cloak', 'rune', 'blink']); // порядок конвертера convert_p75_t724.py
    LOOT_IDS.forEach((id, k) => {
      expect(hasItemIcon(id)).toBe(true);
      const e = el(itemIconHtml(id, 52));
      expect([e.style.width, e.style.height, e.title, e.getAttribute('aria-label')]).toEqual(['52px', '52px', itemName(id), itemName(id)]);
      expect(e.style.backgroundImage).toContain('loot-icons');
      expect(e.style.backgroundSize).toBe(52 * 6 + 'px 52px');
      expect(e.style.backgroundPosition).toBe((k === 0 ? 0 : -52 * k) + 'px 0px');
      expect(e.dataset.loot).toBe('');
    });
    const old = el(itemIconHtml('jammer', 52));
    expect(old.style.backgroundImage).toContain('item-icons');
    expect(old.dataset.loot).toBeUndefined();
  });

  // ADR-0366 п. 21
  it('«Жайвір» — свій файл на всю плашку; розмір, назва й aria — ті самі, що в решти предметів', () => {
    const e = el(itemIconHtml('skylark', 52));
    expect([e.style.width, e.style.height, e.title, e.getAttribute('aria-label')]).toEqual(['52px', '52px', 'Жайвір', 'Жайвір']);
    expect(e.style.backgroundImage).toContain('skylark-icon');
    expect([e.style.backgroundSize, e.style.backgroundPosition]).toEqual(['52px 52px', '0px 0px']);
    expect(e.childElementCount).toBe(0);
    expect(hasItemIcon('skylark')).toBe(true);
  });

  // ADR-0368 п. 47: до малюнка (п83.6) — значок дії кодом
  it('«Кріт» — значок кодом: розмір, назва й aria — ті самі, що в решти предметів', () => {
    const e = el(itemIconHtml('mole', 52));
    expect([e.style.width, e.style.height, e.title, e.getAttribute('aria-label')]).toEqual(['52px', '52px', 'Кріт', 'Кріт']);
    expect(e.style.backgroundImage).toBe('');
    expect(e.querySelectorAll('svg')).toHaveLength(1);
    expect(hasItemIcon('mole')).toBe(true);
  });

  it('спрайт: розмір, зсув клітинки, назва в підказці й aria-label; декоративна — aria-hidden без назви', () => {
    const e = el(itemIconHtml('jammer', 52));
    expect(e.style.width).toBe('52px');
    expect(e.style.height).toBe('52px');
    expect(e.style.backgroundSize).toBe(52 * 17 + 'px 52px');
    expect(e.style.backgroundPosition).toBe(-ITEM_ICON_IDS.indexOf('jammer') * 52 + 'px 0px');
    expect(e.getAttribute('role')).toBe('img');
    expect(e.getAttribute('aria-label')).toBe(itemName('jammer'));
    expect(e.title).toBe(itemName('jammer'));
    const d = el(itemIconHtml('elixir', 24, 'itm-icon', true));
    expect(d.getAttribute('aria-hidden')).toBe('true');
    expect(d.getAttribute('aria-label')).toBeNull();
    expect(d.title).toBe('');
    expect(d.dataset.item).toBe('elixir');
    // п44.4 (Т.438): 'label' — картинка замість слова на кнопці зі своєю підказкою: назва в aria-label, без title
    const l = el(itemIconHtml('medkit', 28, 'itm-icon', 'label'));
    expect([l.getAttribute('role'), l.getAttribute('aria-label'), l.getAttribute('title')]).toEqual(['img', itemName('medkit'), null]);
  });
});
