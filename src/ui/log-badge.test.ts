// @vitest-environment jsdom
// Т.268 (ADR-0219; рішення власника «Т.268 — iPad, значок на дотику», «Під мапою + лічильник»): журнал значком із
// лічильником нових записів на дотику без смуги вкладок (iPad в альбомі). Розмітка — з реального index.html; CSS jsdom
// не розкладає, тож правила звіряються текстом. п28.2 (ADR-0228 п. 8): значок — за будь-якого вказівника, поза смугою
// вкладок і поза боєм; смуга вкладок — змінна тесту. п28.3 (ADR-0230): і на смузі вкладок — значок у шапці.
// п39.3 (ADR-0276 п. 3): значка немає — журнал відкривається пунктом «Журнал» у «Меню» (число нових на пункті, крапка
// на «Меню»); розмітку меню будує src/ui/screens.ts — тут її вставляє тест.
import { beforeEach, describe, expect, it } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { badgeText, createLogBadge, type LogBadgeDeps } from './log-badge';
import { createScreens } from './screens';

const BODY = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
const CSS = htmlRaw.match(/<style>([\s\S]*?)<\/style>/)![1];
const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

// журнал-заглушка: unread і markRead, вкладки — змінні тесту
function setup(over: Partial<LogBadgeDeps> = {}, tabbed = false) {
  const st = { unread: 0, tabbed, coarse: true };
  const deps: LogBadgeDeps = {
    unread: () => st.unread,
    markRead: () => {
      st.unread = 0;
    },
    tabbed: () => st.tabbed,
    coarse: () => st.coarse,
    ...over,
  };
  const badge = createLogBadge(deps);
  return { st, badge };
}

// вікно «Меню» — з реальної розмітки screens.ts
function buildMenu(): void {
  createScreens({
    version: 'test',
    hasSaves: () => false,
    continueDisabledReason: () => '',
    onNewGame: () => {},
    onContinue: () => false,
    onScenario: () => false,
    onHelp: () => {},
    onSettings: () => {},
    onSave: () => {},
    hasUnsavedChanges: () => false,
    onExitToStart: () => {},
  });
}

beforeEach(() => {
  document.body.innerHTML = BODY;
  document.body.className = '';
  buildMenu();
});

describe('п39.3: журнал у «Меню» (ADR-0276 п. 3; до п39.3 — значок Т.268, п28.2, п28.3)', () => {
  it('badgeText: число до 99, далі «99+»', () => {
    expect(badgeText(0)).toBe('0');
    expect(badgeText(99)).toBe('99');
    expect(badgeText(100)).toBe('99+');
  });

  it('значка немає ні в заголовку «Геосцени», ні в шапці; пункт «Журнал» — під «Як грати»', () => {
    setup();
    expect(document.getElementById('log-badge')).toBeNull();
    expect(document.getElementById('log-badge-count')).toBeNull();
    expect($('btn-menu-log').previousElementSibling!.id).toBe('btn-menu-help');
    expect($('btn-menu-log').nextElementSibling!.id).toBe('btn-menu-exit');
    expect($('btn-menu-log').firstChild!.textContent).toBe('Журнал');
  });

  it('число нових — на пункті «Журнал», крапка — на «Меню»; немає нових — ні числа, ні крапки', () => {
    const { st, badge } = setup();
    expect($('btn-menu-log-count').classList.contains('hidden')).toBe(true);
    expect($('btn-menu').classList.contains('menu-news')).toBe(false);
    expect($('btn-menu-log').title).toBe('Журнал');
    st.unread = 3;
    badge.sync();
    expect($('btn-menu-log-count').textContent).toBe('3');
    expect($('btn-menu-log-count').classList.contains('hidden')).toBe(false);
    expect($('btn-menu').classList.contains('menu-news')).toBe(true);
    expect($('btn-menu-log').title).toBe('Журнал: нових записів — 3');
    expect($('btn-menu-log').getAttribute('aria-label')).toBe('Журнал: нових записів — 3');
    expect($('btn-menu').textContent).toBe('Меню'); // крапка — псевдоелемент CSS, підпис не змінюється
    // п40.3 (ADR-0277 п. 9, хвіст 393 (а)): крапку чує й зчитувач
    expect($('btn-menu').getAttribute('aria-label')).toBe('Меню: є нові записи журналу');
    st.unread = 0;
    badge.sync();
    expect($('btn-menu').hasAttribute('aria-label')).toBe(false);
    st.unread = 120;
    badge.sync();
    expect($('btn-menu-log-count').textContent).toBe('99+');
  });

  it('дотик поза смугою вкладок: класи log-badged і log-head, «Місто · База» у заголовку після назви, «Наступний крок» останнім', () => {
    const { badge } = setup();
    expect(document.body.classList.contains('log-badged')).toBe(true);
    expect(document.body.classList.contains('log-head')).toBe(true);
    expect(badge.on()).toBe(true);
    const view = $('geo-view');
    expect(view.parentElement!.id).toBe('geo-head');
    expect(view.previousElementSibling!.tagName).toBe('H2');
    expect($('geo-head').lastElementChild!.id).toBe('next-step');
    expect(CSS).toMatch(/body\.log-head #geo-head h2 \{\s*margin-right: auto;/); // перемикач — праворуч
  });

  it('з мишею — «Наступний крок» після «Геосцена», «Місто · База» у куті сцени; поворот повертає на місця', () => {
    setup({ coarse: () => false });
    expect(document.body.classList.contains('log-head')).toBe(false);
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
    expect($('next-step').previousElementSibling!.tagName).toBe('H2');
    document.body.innerHTML = BODY; // поворот: дотик → миша на тій самій розмітці
    buildMenu();
    const t = setup();
    expect($('geo-view').parentElement!.id).toBe('geo-head');
    t.st.coarse = false;
    t.badge.sync();
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
    expect($('next-step').previousElementSibling!.tagName).toBe('H2');
    expect(CSS).toMatch(/body\.log-head #next-step \{\s*order: 3;/);
  });

  it('setOpen(true) (пункт «Журнал») розгортає журнал: нові прочитані, число й крапка гаснуть, фокус на «✕»; «✕» — фокус на «Меню»', () => {
    const { st, badge } = setup();
    st.unread = 2;
    badge.sync();
    badge.setOpen(true);
    expect($('journal').classList.contains('expanded')).toBe(true);
    expect(st.unread).toBe(0);
    expect($('btn-menu-log-count').classList.contains('hidden')).toBe(true);
    expect($('btn-menu').classList.contains('menu-news')).toBe(false);
    const x = $('btn-log-expand');
    expect(document.activeElement).toBe(x);
    expect(x.textContent).toBe('✕');
    expect(x.getAttribute('aria-label')).toBe('Закрити журнал');
    expect(x.getAttribute('aria-expanded')).toBe('true');
    expect(x.title).toBe('Закрити журнал');
    x.click();
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect(document.activeElement).toBe($('btn-menu'));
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
    expect($('btn-menu-log-count').textContent).toBe('1');
    expect($('btn-menu').classList.contains('menu-news')).toBe(true);
  });

  it('смуга вкладок: перемикач у сцені, журнал на весь екран (без log-head); у бою журнал-смуга — прочитано, «Згорнути»', () => {
    const { st, badge } = setup({}, true);
    expect(document.body.classList.contains('log-badged')).toBe(true);
    expect(document.body.classList.contains('log-head')).toBe(false);
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
    badge.setOpen(true);
    expect($('btn-log-expand').textContent).toBe('✕');
    badge.setOpen(false);
    st.tabbed = false;
    badge.sync(true);
    st.unread = 5;
    badge.sync(true);
    expect(st.unread).toBe(0);
    expect($('btn-menu').classList.contains('menu-news')).toBe(false);
    badge.toggle();
    expect($('btn-log-expand').textContent).toBe('Згорнути');
  });

  it('бій і кінець бою згортають розгорнутий журнал; Т.414: поворот (смуга) — ні, вікно журналу те саме', () => {
    const { st, badge } = setup();
    badge.setOpen(true);
    expect(document.body.classList.contains('log-modal')).toBe(true); // Т.414 (ADR-0280): вікно поверх гри
    st.tabbed = true; // поворот iPad у портрет — смуга вкладок (onChange смуги викликає sync)
    badge.sync();
    expect($('journal').classList.contains('expanded')).toBe(true);
    expect(document.body.classList.contains('log-modal')).toBe(true);
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
    badge.setOpen(false);
    expect(document.body.classList.contains('log-modal')).toBe(false);
    badge.setOpen(true);
    badge.sync(true); // бій — журнал-смуга
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect(document.body.classList.contains('log-badged')).toBe(false);
    expect(document.body.classList.contains('log-modal')).toBe(false); // у бою вікна журналу немає
    badge.setOpen(true); // «Журнал» з «Меню» в бою — розгорнута смуга
    expect($('journal').classList.contains('expanded')).toBe(true);
    expect(document.body.classList.contains('log-modal')).toBe(false);
    badge.sync(false); // кінець бою — геосцена не успадковує розгорнутий журнал
    expect($('journal').classList.contains('expanded')).toBe(false);
  });

  it('CSS: число на пункті, крапка на «Меню»; журнал без класу схований, розгорнутий — Т.414: вікном поверх гри', () => {
    expect(CSS).not.toMatch(/#log-badge/);
    expect(CSS).toMatch(/#btn-menu-log-count \{[^}]*background: rgb\(var\(--action\)\);/);
    expect(CSS).toMatch(/#btn-menu\.menu-news::after \{[^}]*border-radius: 50%;[^}]*background: rgb\(var\(--action\)\);/);
    expect(CSS).toMatch(/body\.log-badged #journal:not\(\.expanded\) \{\s*display: none;/);
    expect(CSS).toMatch(/body\.log-badged #journal\.expanded \{\s*display: grid;\s*column-gap: 12px;/); // Т.414: решта — у вікні
    expect(CSS).toMatch(/#ops-panel \{\s*grid-area: journal;/);
    expect(CSS).toMatch(/#layout\.in-battle #ops-panel \{\s*display: none;/);
    expect($('ops-panel').nextElementSibling!.id).toBe('journal');
    expect(CSS).not.toMatch(/:not\(\.log-badged\)/);
    expect(CSS).not.toMatch(/aspect-ratio: 1050 \/ 500/);
    expect(CSS).toMatch(/body\.geo-tabbed #geo-tabs \{\s*display: grid;\s*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
    // Т.414 (ADR-0280): панелі вкладки під вікном журналу не ховаються; вікно — fixed над шапкою, тло — #log-backdrop
    expect(CSS).not.toMatch(/:has\(#journal\.expanded\)/);
    expect(CSS).toMatch(/html body\.log-modal #journal\.expanded \{\s*position: fixed;\s*z-index: 81;/);
    expect(CSS).toMatch(/body\.log-modal #log-backdrop \{\s*display: block;\s*position: fixed;\s*inset: 0;\s*z-index: 80;/);
    expect(CSS).toMatch(/body\.geo-tabbed #layout #journal\.expanded \{\s*display: grid !important;/);
    expect(CSS).not.toMatch(/data-geo-tab='log'/);
    expect(CSS).toMatch(/body\.log-badged:not\(\.geo-tabbed\) #base-view \.bv-place \{\s*box-sizing: content-box;\s*padding: 1\.3cqh 0;/);
  });
});

describe('Т.422 (#792): відкриття журналу кличе onOpen (main ховає плашку зупинки)', () => {
  it('toggle і setOpen(true) — onOpen раз на відкриття; закриття — ні', () => {
    let opened = 0;
    const { badge } = setup({ onOpen: () => (opened += 1) });
    badge.sync(false);
    badge.toggle(); // клавіша L
    expect(badge.open()).toBe(true);
    expect(opened).toBe(1);
    badge.toggle(); // L вдруге — закрити
    expect(badge.open()).toBe(false);
    expect(opened).toBe(1);
    badge.setOpen(true); // пункт «Журнал» у «Меню» чи «Журнал (L)» плашки
    expect(opened).toBe(2);
  });
});
