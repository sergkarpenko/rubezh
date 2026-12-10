// @vitest-environment jsdom
// п42.3 (Т.419; ADR-0281, Р-А): картка району тапом по мапі — дані колишньої панелі «Райони» тими самими словами;
// перелік текстів картки — «Довіра N з 100», «Дотація N/добу», «Ангар ✈ N», «★ Бонус: …» (ADR-0281, «Перелік»).
import { beforeEach, describe, expect, it } from 'vitest';
import { addFighter } from '../core/intercept';
import { REGION_IDS, REGION_OF } from '../core/regions';
import { createParty } from '../core/save';
import { closeRegionCard, initRegionCard, openRegionCard, regionAtPoint, regionCardOpen, renderRegionCard } from './region-card';
import { regionShare } from './regions-panel';

function setupDom(): void {
  document.body.innerHTML =
    '<div id="geo-stage"><canvas id="geo" width="768" height="432"></canvas>' +
    '<div id="region-card" class="hidden"></div><div id="region-keys"></div></div><button id="outside"></button>';
}

const card = (): HTMLElement => document.getElementById('region-card')!;
const text = (sel: string): string | undefined => card().querySelector(sel)?.textContent ?? undefined;

describe('п42.3: картка району', () => {
  beforeEach(() => {
    closeRegionCard();
    setupDom();
  });

  it('довіра, смуга, дотація, ангар і бонус — числа з ядра', () => {
    const party = createParty(42);
    addFighter(party.intercept, party.geo, 'east');
    addFighter(party.intercept, party.geo, 'east');
    party.campaign.regions.north.trust = 55;
    openRegionCard(party, 'west', { x: 100, y: 100 });
    expect(card().classList.contains('hidden')).toBe(false);
    expect(text('.rc-name')).toBe('Порт');
    expect(text('.rg-bonus')).toBe('★');
    expect(text('.rc-trust')).toBe('Довіра100 з 100');
    expect(text('.rc-share')).toBe('Дотація' + regionShare(party, 'west') + '/добу');
    expect(text('.rc-hangar')).toBe('Ангар—');
    expect(text('.rc-bonus')).toBe('★ Бонус: вироби «Кузні» −20 %');
    openRegionCard(party, 'east', { x: 100, y: 100 });
    expect(text('.rc-hangar')).toBe('Ангар✈ 2');
    openRegionCard(party, 'north', { x: 100, y: 100 });
    expect(text('.rc-trust')).toBe('Довіра55 з 100');
    expect(regionShare(party, 'north')).toBe(10); // 75 × 55 / 400 = 10,3
    expect(card().querySelector<HTMLElement>('.rg-bar i')!.style.width).toBe('55%');
    expect(text('.rg-bonus')).toBeUndefined();
    expect(text('.rc-bonus')).toBeUndefined(); // поріг — у підказці (аудит PR #797: без нових рядків)
    expect(card().title).toBe('Шпилі: довіра 55 з 100 · частка дотації 10/добу · бонус з довіри 75');
    expect(text('.rc-hangar')).toBe('Ангар✈ 1'); // перший перехоплювач — у «Шпилях»
  });

  it('вийшов — назва в роді району, без довіри й дотації; покровитель — ★★ і подвоєний бонус; союз і союзники', () => {
    const party = createParty(42);
    party.campaign.regions.south.trust = 0;
    party.campaign.regions.south.out = true;
    openRegionCard(party, 'south', { x: 0, y: 0 });
    expect(text('.rc-name')).toBe('Нетрі вийшли');
    expect(card().title).toBe('Нетрі: район вийшов — дотації немає');
    expect(text('.rc-trust')).toBeUndefined();
    expect(text('.rc-bonus')).toBeUndefined();
    expect(card().hasAttribute('data-out')).toBe(true);
    party.campaign.regions.east.patron = true;
    party.campaign.regions.north.ally = true;
    party.campaign.allies = ['curator'];
    openRegionCard(party, 'east', { x: 0, y: 0 });
    expect(card().hasAttribute('data-out')).toBe(false);
    expect(text('.rg-bonus')).toBe('★★');
    expect(text('.rc-bonus')).toBe('★★ Бонус: черга «Кузні» −50 % часу (покровитель)');
    expect(card().title).toMatch(/ · покровитель: втрати довіри інших районів ×1,5$/);
    expect(text('.rc-allies')).toBe('Союзники: Ярема · голова Шпилів');
    openRegionCard(party, 'north', { x: 0, y: 0 });
    const icon = card().querySelector('.rc-head .rg-ally')!;
    expect(icon.getAttribute('aria-label')).toBe('союз');
    expect(card().querySelectorAll('.rg-ally')).toHaveLength(1);
  });

  it('той самий район удруге — закрити; renderRegionCard оновлює відкриту картку; без партії — сховано', () => {
    const party = createParty(42);
    openRegionCard(party, 'west', { x: 0, y: 0 });
    expect(regionCardOpen()).toBe('west');
    party.campaign.regions.west.trust = 60;
    renderRegionCard(party);
    expect(text('.rc-trust')).toBe('Довіра60 з 100');
    openRegionCard(party, 'west', { x: 0, y: 0 });
    expect(regionCardOpen()).toBeNull();
    expect(card().classList.contains('hidden')).toBe(true);
    openRegionCard(party, 'west', { x: 0, y: 0 });
    renderRegionCard(null);
    expect(card().classList.contains('hidden')).toBe(true);
  });

  it('regionAtPoint — район клітинки під точкою; поза канвою — null', () => {
    const rect = { left: 10, top: 20, width: 384, height: 216 }; // канва вдвічі менша — клітинка 24 px
    for (let y = 0; y < 9; y++)
      for (let x = 0; x < 16; x++)
        expect(regionAtPoint(10 + x * 24 + 12, 20 + y * 24 + 12, rect, { width: 768, height: 432 })).toBe(REGION_OF[y]![x]);
    expect(regionAtPoint(5, 30, rect, { width: 768, height: 432 })).toBeNull();
    expect(regionAtPoint(20, 400, rect, { width: 768, height: 432 })).toBeNull();
  });

  it('клавіатура: кнопка на район відкриває картку; Escape і тап поза карткою закривають', () => {
    const party = createParty(42);
    let onMap = true;
    let overlay = false;
    initRegionCard({ getParty: () => party, onMap: () => onMap, overlayOpen: () => overlay });
    const keys = [...document.querySelectorAll<HTMLButtonElement>('#region-keys button')];
    expect(keys.map((b) => b.textContent)).toEqual(['Порт', 'Шпилі', 'Промзона', 'Нетрі']);
    expect(keys.map((b) => b.dataset.region)).toEqual([...REGION_IDS]);
    keys[1]!.focus();
    keys[1]!.click();
    expect(regionCardOpen()).toBe('north');
    expect(keys.map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'true', 'false', 'false']);
    overlay = true; // Escape відкритого вікна — його, не картки
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(regionCardOpen()).toBe('north');
    overlay = false;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(regionCardOpen()).toBeNull();
    expect(document.activeElement).toBe(keys[1]);
    keys[2]!.click();
    expect(regionCardOpen()).toBe('east');
    card().dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(regionCardOpen()).toBe('east');
    document.getElementById('outside')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(regionCardOpen()).toBeNull();
    onMap = false; // бій — кнопки не відкривають
    keys[0]!.click();
    expect(regionCardOpen()).toBeNull();
  });
});
