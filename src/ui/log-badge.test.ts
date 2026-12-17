// @vitest-environment jsdom
// Т.268 (ADR-0219; рішення власника «Т.268 — iPad, значок на дотику», «Під мапою + лічильник»): журнал значком із
// лічильником нових записів на дотику без смуги вкладок (iPad в альбомі). Розмітка — з реального index.html; CSS jsdom
// не розкладає, тож правила звіряються текстом. п28.2 (ADR-0228 п. 8): значок — за будь-якого вказівника, поза смугою
// вкладок і поза боєм; смуга вкладок — змінна тесту. п28.3 (ADR-0230): і на смузі вкладок — значок у шапці.
// п39.3 (ADR-0276 п. 3): значка немає — журнал відкривається пунктом «Журнал» у «Меню» (число нових на пункті, крапка
// на «Меню»); розмітку меню будує src/ui/screens.ts — тут її вставляє тест. Т.575 (ADR-0309): журнал — знову значком у
// шапці перед «Меню» з числом нових, вікно — і в бою.
import { beforeEach, describe, expect, it } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { CSS } from '../styles/styles';
import { badgeText, createLogBadge, type LogBadgeDeps } from './log-badge';
import { createScreens } from './screens';

const BODY = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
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

describe('Т.575: журнал — значком у шапці (ADR-0309; п39.3 — у «Меню», до п39.3 — значок Т.268, п28.2, п28.3)', () => {
  it('badgeText: число до 99, далі «99+»', () => {
    expect(badgeText(0)).toBe('0');
    expect(badgeText(99)).toBe('99');
    expect(badgeText(100)).toBe('99+');
  });

  it('Т.575 (ADR-0309 п. 1): кнопка-значок журналу в шапці перед «Меню»; пункту «Журнал» у «Меню» немає', () => {
    setup();
    expect(document.getElementById('btn-menu-log')).toBeNull();
    expect($('btn-log').nextElementSibling!.id).toBe('btn-menu');
    expect($('btn-log').dataset.glyph).toBe('journal'); // Т.577 (ADR-0311): значок кодом (decorateGlyphs), до нього — «Усе» аркуша журналу
    expect($('btn-log').getAttribute('aria-controls')).toBe('journal');
  });

  it('число нових — у куті значка, назва для зчитувача — з числом; немає нових — числа немає; крапки на «Меню» немає', () => {
    const { st, badge } = setup();
    expect($('btn-log-count').classList.contains('hidden')).toBe(true);
    expect($('btn-log').title).toBe('Журнал');
    expect($('btn-log').getAttribute('aria-label')).toBe('Журнал');
    st.unread = 3;
    badge.sync();
    expect($('btn-log-count').textContent).toBe('3');
    expect($('btn-log-count').classList.contains('hidden')).toBe(false);
    expect($('btn-log').title).toBe('Журнал: нових записів — 3');
    expect($('btn-log').getAttribute('aria-label')).toBe('Журнал: нових записів — 3');
    expect($('btn-menu').classList.contains('menu-news')).toBe(false);
    expect($('btn-menu').getAttribute('aria-label')).toBe('Меню'); // Т.577: значок, назва без «нових»
    st.unread = 120;
    badge.sync();
    expect($('btn-log-count').textContent).toBe('99+');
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

  it('значок відкриває вікно: нові прочитані, число гасне, фокус на «✕»; «✕» — фокус назад на значок', () => {
    const { st, badge } = setup();
    st.unread = 2;
    badge.sync();
    $('btn-log').focus();
    $('btn-log').click();
    expect($('journal').classList.contains('expanded')).toBe(true);
    expect($('btn-log').getAttribute('aria-expanded')).toBe('true');
    expect(st.unread).toBe(0);
    expect($('btn-log-count').classList.contains('hidden')).toBe(true);
    const x = $('btn-log-expand');
    expect(document.activeElement).toBe(x);
    expect(x.textContent).toBe('✕');
    expect(x.getAttribute('aria-label')).toBe('Закрити журнал');
    expect(x.getAttribute('aria-expanded')).toBe('true');
    expect(x.title).toBe('Закрити журнал');
    x.click();
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect(document.activeElement).toBe($('btn-log'));
    expect($('btn-log').getAttribute('aria-expanded')).toBe('false');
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
    expect($('btn-log-count').textContent).toBe('1');
  });

  it('смуга вкладок: перемикач у сцені (без log-head); вікно — «✕»', () => {
    const { badge } = setup({}, true);
    expect(document.body.classList.contains('log-badged')).toBe(true);
    expect(document.body.classList.contains('log-head')).toBe(false);
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
    badge.setOpen(true);
    expect($('btn-log-expand').textContent).toBe('✕');
  });

  it('Т.575 (ADR-0309 п. 2): у бою — те саме вікно; поза колонкою закрите вікно записів не читає, колонка — читає', () => {
    const col = { on: false };
    const { st, badge } = setup({ column: () => col.on });
    $('layout').classList.remove('hidden'); // бій: панель бою (і «Журнал» стрічки) видно
    $('battle-panel').classList.remove('hidden');
    badge.sync(true);
    expect(document.body.classList.contains('log-badged')).toBe(false);
    st.unread = 5;
    badge.sync(true);
    expect(st.unread).toBe(5); // вікно закрите, колонки немає — записи нові
    expect($('btn-log-count').textContent).toBe('5');
    $('btn-blog').focus();
    badge.toggle(); // «Журнал» стрічки бою чи L
    expect($('journal').classList.contains('expanded')).toBe(true);
    expect(document.body.classList.contains('log-modal')).toBe(true);
    expect($('journal').getAttribute('role')).toBe('dialog');
    expect($('btn-blog').getAttribute('aria-expanded')).toBe('true');
    expect(st.unread).toBe(0);
    expect($('btn-log-expand').textContent).toBe('✕');
    $('btn-log-expand').click();
    expect(document.activeElement).toBe($('btn-blog')); // фокус — на кнопку, що відкривала
    expect($('btn-blog').getAttribute('aria-expanded')).toBe('false');
    col.on = true; // ≥ 1280 px і 8:5 — колонка праворуч: записи перед очима
    st.unread = 2;
    badge.sync(true);
    expect(st.unread).toBe(0);
  });

  it('аудит PR #999: кнопка, що відкривала, схована разом із предком (плашка зупинки) — фокус на значок журналу', () => {
    const { badge } = setup();
    const banner = $('stop-banner');
    banner.classList.remove('hidden');
    const open = document.createElement('button');
    banner.appendChild(open);
    open.focus();
    badge.setOpen(true);
    banner.classList.add('hidden'); // плашка ховається з відкриттям журналу
    $('btn-log-expand').click();
    expect(document.activeElement).toBe($('btn-log'));
  });

  it('аудит PR #999: початок бою закриває вікно — фокус зі «✕» на значок журналу, не на <body>', () => {
    const { badge } = setup();
    badge.setOpen(true);
    expect(document.activeElement).toBe($('btn-log-expand'));
    badge.sync(true);
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect(document.activeElement).toBe($('btn-log'));
  });

  it('бій і кінець бою закривають вікно журналу; Т.414: поворот (смуга) — ні', () => {
    const { st, badge } = setup();
    badge.setOpen(true);
    expect(document.body.classList.contains('log-modal')).toBe(true); // Т.414 (ADR-0280): вікно поверх гри
    st.tabbed = true; // поворот iPad у портрет — смуга вкладок (onChange смуги викликає sync)
    badge.sync();
    expect($('journal').classList.contains('expanded')).toBe(true);
    expect(document.body.classList.contains('log-modal')).toBe(true);
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
    badge.sync(true); // бій
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect(document.body.classList.contains('log-modal')).toBe(false);
    badge.setOpen(true); // вікно в бою
    expect(document.body.classList.contains('log-modal')).toBe(true);
    badge.sync(false); // кінець бою — геосцена не успадковує вікна
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect(document.body.classList.contains('log-modal')).toBe(false);
  });

  it('CSS: число в куті значка; журнал без класу схований, розгорнутий — вікном поверх гри, і в бою', () => {
    expect(CSS).not.toMatch(/#log-badge/);
    expect(CSS).not.toMatch(/menu-news/);
    expect(CSS).not.toMatch(/blog-grip|blog-panel/);
    expect(CSS).toMatch(/#btn-log-count \{[^}]*position: absolute;[^}]*background: rgb\(var\(--action\)\);/);
    expect(CSS).toMatch(/body\.log-badged #journal:not\(\.expanded\) \{\s*display: none;/);
    expect(CSS).toMatch(/body\.log-modal #journal\.expanded \{\s*display: grid;\s*column-gap: 12px;/); // Т.414: решта — у вікні
    expect(CSS).toMatch(/body\.log-modal #layout\.in-battle > #journal\.expanded \{\s*display: grid;/); // Т.575: вікно в бою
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
    badge.setOpen(true); // значок журналу чи «Журнал (L)» плашки
    expect(opened).toBe(2);
  });
});
