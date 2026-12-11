// @vitest-environment jsdom
// п44.3 (ADR-0284): картинка кожного проєкту «Лабораторії» — предмета, зброї чи своя (атлас project-icons.png).
import { describe, expect, it } from 'vitest';
import { PROJECT_CATALOG, type ProjectId } from '../core/research';
import { isForgeWeapon } from '../core/weapons';
import { hasItemIcon } from './item-icon';
import { PROJECT_ICON_IDS, projectIconCell, projectPicHtml } from './project-icon';
import { PROJECT_GROUPS } from './research-panel';

const el = (html: string): HTMLElement => {
  const d = document.createElement('div');
  d.innerHTML = html;
  return d.firstElementChild as HTMLElement;
};

describe('п44.3: картинки проєктів «Лабораторії»', () => {
  it('кожен проєкт має картинку: предмета, зброї чи свою; своїх — шість, «Тактична мережа» I і II — одна', () => {
    const ids = PROJECT_GROUPS.flatMap((g) => g.defs.map((d) => d.id));
    expect(ids.sort()).toEqual((Object.keys(PROJECT_CATALOG) as ProjectId[]).sort());
    for (const id of ids) expect(projectPicHtml(id, 52), id).not.toBe('');
    const own = ids.filter((id) => !isForgeWeapon(id) && !hasItemIcon(id));
    expect(own.sort()).toEqual(['gate-bearing', 'gate-key', 'lab-extension', 'rift-anatomy', 'tac-net-1', 'tac-net-2', 'weapon-mods']);
    expect(new Set(own.map(projectIconCell))).toEqual(new Set(PROJECT_ICON_IDS));
    expect(projectIconCell('tac-net-2')).toBe('tac-net');
    expect(projectIconCell('armor')).toBeNull();
  });

  it('предмет — клітинка item-icons («Композитна броня» — важка броня), зброя — іконка 3 : 1, своя — клітинка аркуша', () => {
    expect(el(projectPicHtml('armor', 52)).dataset.item).toBe('armor');
    expect(el(projectPicHtml('jammer', 52)).dataset.item).toBe('jammer');
    const w = el(projectPicHtml('jet', 52));
    expect(w.dataset.weapon).toBe('jet');
    expect(w.getAttribute('aria-hidden')).toBe('true');
    const k = el(projectPicHtml('gate-key', 52));
    expect(k.dataset.project).toBe('gate-key');
    expect(k.getAttribute('aria-hidden')).toBe('true');
    expect(k.style.width).toBe('52px');
    expect(k.style.backgroundSize).toBe(52 * 6 + 'px 52px');
    expect(k.style.backgroundPosition).toBe(-PROJECT_ICON_IDS.indexOf('gate-key') * 52 + 'px 0px');
  });
});
