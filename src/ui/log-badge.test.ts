// @vitest-environment jsdom
// Т.268 (ADR-0219; рішення власника «Т.268 — iPad, значок на дотику», «Під мапою + лічильник»): журнал значком із
// лічильником нових записів на дотику без смуги вкладок (iPad в альбомі). Розмітка — з реального index.html; CSS jsdom
// не розкладає, тож правила звіряються текстом. Медіазапит — керований об'єкт.
import { beforeEach, describe, expect, it } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { badgeText, createLogBadge, LOG_BADGE_QUERY, type LogBadgeDeps, type LogBadgeMedia } from './log-badge';
import type { GeoTabId } from './geo-tabs';

const BODY = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
const CSS = htmlRaw.match(/<style>([\s\S]*?)<\/style>/)![1];
const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

function fakeMedia(matches: boolean): LogBadgeMedia & { set(v: boolean): void } {
  const fns: (() => void)[] = [];
  const m = {
    matches,
    addEventListener: (_t: 'change', cb: () => void) => fns.push(cb),
    set(v: boolean) {
      m.matches = v;
      for (const f of fns) f();
    },
  };
  return m;
}

// журнал-заглушка: unread і markRead, вкладки — змінні тесту
function setup(over: Partial<LogBadgeDeps> = {}, matches = true) {
  const st = { unread: 0, tabbed: false, tab: 'map' as GeoTabId, tabCount: -1 };
  const media = fakeMedia(matches);
  const deps: LogBadgeDeps = {
    unread: () => st.unread,
    markRead: () => {
      st.unread = 0;
    },
    tabbed: () => st.tabbed,
    activeTab: () => st.tab,
    setTabCount: (n) => {
      st.tabCount = n;
    },
    media,
    ...over,
  };
  const badge = createLogBadge(deps);
  return { st, media, badge };
}

beforeEach(() => {
  document.body.innerHTML = BODY;
  document.body.className = '';
});

describe('Т.268: значок журналу на дотику (ADR-0219)', () => {
  it('медіазапит — дотик, ширше за смугу вкладок (1100 px), висота розкладки без прокрутки (520 px)', () => {
    expect(LOG_BADGE_QUERY).toBe('(pointer: coarse) and (min-width: 1101px) and (min-height: 520px)');
  });

  it('badgeText: число до 99, далі «99+»', () => {
    expect(badgeText(0)).toBe('0');
    expect(badgeText(99)).toBe('99');
    expect(badgeText(100)).toBe('99+');
  });

  it('на дотику: клас log-badged, «Місто · База» у заголовку перед значком, лічильник нових записів', () => {
    const { st, badge } = setup();
    expect(document.body.classList.contains('log-badged')).toBe(true);
    expect(badge.on()).toBe(true);
    const view = $('geo-view');
    expect(view.parentElement!.id).toBe('geo-head');
    expect(view.previousElementSibling!.id).toBe('log-badge'); // після значка — притиснутий праворуч
    expect($('geo-head').lastElementChild!.id).toBe('next-step'); // «Наступний крок» останнім, як на екрані
    expect($('log-badge').querySelector('svg')).not.toBeNull(); // іконка вкладки «Журнал»
    expect($('log-badge-count').classList.contains('hidden')).toBe(true); // нових немає
    st.unread = 3;
    badge.sync();
    expect($('log-badge-count').textContent).toBe('3');
    expect($('log-badge-count').classList.contains('hidden')).toBe(false);
    expect($('log-badge').title).toBe('Журнал: нових записів — 3');
    expect(st.tabCount).toBe(3);
  });

  it('тап по значку розгортає журнал, лічильник гасне, «✕» з підписом; ще тап — згортає', () => {
    const { st } = setup();
    st.unread = 2;
    $('log-badge').click();
    expect($('journal').classList.contains('expanded')).toBe(true);
    expect(st.unread).toBe(0);
    expect($('log-badge-count').classList.contains('hidden')).toBe(true);
    const x = $('btn-log-expand');
    expect(x.textContent).toBe('✕');
    expect(x.getAttribute('aria-label')).toBe('Закрити журнал');
    expect(x.getAttribute('aria-expanded')).toBe('true');
    expect($('log-badge').getAttribute('aria-expanded')).toBe('true');
    expect(x.title).toBe('Закрити журнал');
    x.focus();
    x.click(); // «✕» — фокус повертається на значок
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect(document.activeElement).toBe($('log-badge'));
    expect(x.title).toBe('Розгорнути журнал: усі записи і фільтри');
    expect(x.textContent).toBe('Розгорнути');
    expect(x.hasAttribute('aria-label')).toBe(false);
  });

  it('з розгорнутим журналом нові записи прочитані; згорнутий — лічить', () => {
    const { st, badge } = setup();
    badge.setOpen(true);
    st.unread = 4;
    badge.sync();
    expect(st.unread).toBe(0);
    badge.setOpen(false);
    st.unread = 1;
    badge.sync();
    expect($('log-badge-count').textContent).toBe('1');
  });

  it('з мишею (медіазапит не діє): класу немає, перемикач у сцені, журнал-смуга — прочитано, «Згорнути» як на main', () => {
    const { st, badge } = setup({}, false);
    expect(document.body.classList.contains('log-badged')).toBe(false);
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
    expect($('geo-stage').firstElementChild!.id).toBe('geo-view');
    st.unread = 5;
    badge.sync();
    expect(st.unread).toBe(0);
    badge.toggle();
    expect($('btn-log-expand').textContent).toBe('Згорнути');
  });

  it('у бою значка немає; зміна компоновки згортає журнал, розгорнутий значком, і повертає перемикач у сцену', () => {
    const { badge, media } = setup();
    badge.sync(true);
    expect(document.body.classList.contains('log-badged')).toBe(false);
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
    badge.sync(false);
    badge.setOpen(true);
    media.set(false); // поворот iPad у портрет — смуга вкладок
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
  });

  it('смуга вкладок: лічильник на кнопці «Журнал» поза вкладкою, на вкладці — прочитано', () => {
    const { st, badge } = setup({}, false);
    st.tabbed = true;
    st.tab = 'map';
    st.unread = 2;
    badge.sync();
    expect(st.tabCount).toBe(2);
    st.tab = 'log';
    badge.sync();
    expect(st.unread).toBe(0);
    expect(st.tabCount).toBe(0);
  });

  it('розмітка й CSS: значок у #geo-head, схований без класу; журнал без класу схований, розгорнутий — під мапою', () => {
    expect($('log-badge').parentElement!.id).toBe('geo-head');
    expect(CSS).toMatch(/#log-badge \{\s*display: none;/);
    expect(CSS).toMatch(/body\.log-badged #journal:not\(\.expanded\) \{\s*display: none;/);
    expect(CSS).toMatch(/body\.log-badged #journal\.expanded \{\s*grid-row: 2;/);
    expect(CSS).toMatch(/body\.log-badged:has\(#journal:not\(\.expanded\)\) #focus \{\s*grid-row: 1 \/ -1;/);
    // картина бази на дотику без вкладок — ціла на значку; кадр 1050 × 500 — лише без значка (вікно нижче 520 px)
    expect(CSS).toMatch(/body:not\(\.geo-tabbed\):not\(\.log-badged\) #base-view \.bv-scroll \{\s*aspect-ratio: 1050 \/ 500;/);
    expect(CSS).not.toMatch(/body:not\(\.geo-tabbed\) #base-view \.bv-scroll \{\s*aspect-ratio: 1050/);
    expect(CSS).toMatch(/body\.log-badged #base-view \.bv-place \{\s*box-sizing: content-box;\s*padding: 1\.3cqh 0;/);
  });

  it('без медіазапиту (null) — значка немає', () => {
    const { badge } = setup({ media: null });
    expect(badge.on()).toBe(false);
    expect(document.body.classList.contains('log-badged')).toBe(false);
  });
});
