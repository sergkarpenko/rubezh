// @vitest-environment jsdom
// п44.2 (ADR-0284): картинки предметів «Кузні» й рецептів казана — атлас item-icons.png, клітинка на кожен виріб.
import { describe, expect, it } from 'vitest';
import { ALL_BREW_IDS, LOOT_IDS, isLootItem, itemName } from '../core/workshop';
import { isForgeWeapon } from '../core/weapons';
import { FACE_ORDER } from '../core/render-core';
import { ITEM_ICON_IDS, hasItemIcon, itemIconHtml } from './item-icon';
import { WORKSHOP_UI_ITEMS } from './workshop-panel';

const el = (html: string): HTMLElement => {
  const d = document.createElement('div');
  d.innerHTML = html;
  return d.firstElementChild as HTMLElement;
};

describe('п44.2: картинки предметів', () => {
  it('кожен виріб «Кузні», крім зброї і «Бронеплит», і кожен рецепт казана має свою клітинку — 17, без повторів', () => {
    // п59.3: «Бронеплити» — значок кодом (`platesIconHtml`, pilot.ts), клітинки в аркуші немає; п67.4 (Т.652): модулі слота
    // «система» — клітинки 15–16 (Gemini)
    const need = [...WORKSHOP_UI_ITEMS.filter((id) => !isForgeWeapon(id) && id !== 'armor-plates' && !isLootItem(id)), ...ALL_BREW_IDS];
    expect([...ITEM_ICON_IDS].sort()).toEqual([...need].sort());
    expect(ITEM_ICON_IDS).toHaveLength(17);
    expect(new Set(ITEM_ICON_IDS).size).toBe(17);
    expect(ITEM_ICON_IDS.slice(15)).toEqual(['sensor-mast', 'afterburner']); // порядок конвертера convert_p67_t652.py
    for (const id of need) expect(hasItemIcon(id)).toBe(true);
    expect(hasItemIcon('thunder')).toBe(false);
  });

  // п75.4 (ADR-0352 п. 20): до п75.5 — значок кодом: флакон свого кольору з обличчям ворога, без клітинки аркуша
  it('виріб зі здобичі — флакон з обличчям свого ворога; розмір, назва й aria — ті самі, що в мальованого', () => {
    const kinds = LOOT_IDS.map((id) => {
      expect(hasItemIcon(id)).toBe(true);
      const e = el(itemIconHtml(id, 52));
      expect([e.style.width, e.style.height, e.title, e.getAttribute('aria-label')]).toEqual(['52px', '52px', itemName(id), itemName(id)]);
      expect(e.style.backgroundImage).toBe('');
      const face = e.querySelector<HTMLElement>('.loot-flask > i')!;
      expect(parseFloat(face.style.backgroundPosition.split(' ')[1])).toBeCloseTo(
        (100 * FACE_ORDER.indexOf(face.dataset.kind as 'swarm')) / (FACE_ORDER.length - 1),
        2
      );
      return face.dataset.kind;
    });
    expect(kinds).toEqual(['swarm', 'bomber', 'weaver', 'shadow', 'caster', 'blinker']);
    expect(new Set(LOOT_IDS.map((id) => el(itemIconHtml(id, 20)).querySelector<HTMLElement>('.loot-flask')!.style.color)).size).toBe(6);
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
