// @vitest-environment jsdom
// Т.268 (ADR-0219; рішення власника «Т.268 — iPad, значок на дотику», «Під мапою + лічильник»): журнал значком із
// лічильником нових записів на дотику без смуги вкладок (iPad в альбомі). Розмітка — з реального index.html; CSS jsdom
// не розкладає, тож правила звіряються текстом. п28.2 (ADR-0228 п. 8): значок — за будь-якого вказівника, поза смугою
// вкладок і поза боєм; смуга вкладок — змінна тесту. п28.3 (ADR-0230): і на смузі вкладок — значок у шапці.
import { beforeEach, describe, expect, it } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { badgeText, createLogBadge, type LogBadgeDeps } from './log-badge';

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

beforeEach(() => {
  document.body.innerHTML = BODY;
  document.body.className = '';
});

describe('Т.268, п28.2: значок журналу (ADR-0219, ADR-0228 п. 8)', () => {
  it('badgeText: число до 99, далі «99+»', () => {
    expect(badgeText(0)).toBe('0');
    expect(badgeText(99)).toBe('99');
    expect(badgeText(100)).toBe('99+');
  });

  it('дотик поза смугою вкладок: класи log-badged і log-head, «Місто · База» у заголовку після значка, лічильник нових записів', () => {
    const { st, badge } = setup();
    expect(document.body.classList.contains('log-badged')).toBe(true);
    expect(document.body.classList.contains('log-head')).toBe(true);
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
  });

  it('п28.2: з мишею — значок у кінці ряду, «Наступний крок» після «Геосцена», «Місто · База» у куті сцени (як до п28.2)', () => {
    const { st, badge } = setup({ coarse: () => false });
    expect(document.body.classList.contains('log-badged')).toBe(true);
    expect(document.body.classList.contains('log-head')).toBe(false);
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
    expect($('next-step').previousElementSibling!.tagName).toBe('H2');
    expect($('next-step').nextElementSibling!.id).toBe('log-badge');
    // поворот: дотик → миша — перемикач і рядок повертаються на свої місця
    st.coarse = true;
    const t = setup();
    expect($('geo-view').parentElement!.id).toBe('geo-head');
    expect($('geo-head').lastElementChild!.id).toBe('next-step');
    t.st.coarse = false;
    t.badge.sync();
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
    expect($('next-step').nextElementSibling!.id).toBe('log-badge');
    void badge;
    // CSS: з мишею значок — іконка з лічильником, без підпису й нижчий за 44 px
    expect(CSS).toMatch(/body\.log-badged:not\(\.log-head\) #log-badge \.lb-text \{\s*display: none;/);
    expect(CSS).toMatch(/body\.log-head #next-step \{\s*order: 3;/);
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

  it('смуга вкладок (дотик до 1100 px): перемикач у сцені; у бою журнал-смуга — прочитано, «Згорнути» як на main', () => {
    const { st, badge } = setup({}, true);
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
    expect($('geo-stage').firstElementChild!.id).toBe('geo-view');
    st.tabbed = false;
    badge.sync(true);
    st.unread = 5;
    badge.sync(true);
    expect(st.unread).toBe(0);
    badge.toggle();
    expect($('btn-log-expand').textContent).toBe('Згорнути');
  });

  it('у бою значка немає; зміна компоновки згортає журнал, розгорнутий значком, і повертає перемикач у сцену', () => {
    const { st, badge } = setup();
    badge.sync(true);
    expect(document.body.classList.contains('log-badged')).toBe(false);
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
    badge.sync(false);
    badge.setOpen(true);
    st.tabbed = true; // поворот iPad у портрет — смуга вкладок (onChange смуги викликає sync)
    badge.sync();
    expect($('journal').classList.contains('expanded')).toBe(false);
    expect($('geo-view').parentElement!.id).toBe('geo-stage');
  });

  it('п28.3: смуга вкладок — значок у шапці після «Наступного кроку», лічильник, тап — журнал (прочитано), «✕»', () => {
    $('next-step-slot').prepend($('next-step')); // як geo-tabs.ts на смузі (placeNextStep)
    $('next-step').classList.remove('hidden'); // порада є (без неї — значок у ряду кнопок шапки, нижче)
    const { st, badge } = setup({}, true);
    expect(document.body.classList.contains('log-badged')).toBe(true);
    expect(document.body.classList.contains('log-head')).toBe(false); // заголовок Т.268 — лише поза смугою
    expect(badge.on()).toBe(true);
    expect($('log-badge').parentElement!.id).toBe('next-step-slot');
    expect($('log-badge').previousElementSibling!.id).toBe('next-step');
    expect($('geo-view').parentElement!.id).toBe('geo-stage'); // «Місто · База» на смузі — вкладка «Вузол»
    st.unread = 2;
    badge.sync();
    expect($('log-badge-count').textContent).toBe('2');
    $('log-badge').click();
    expect($('journal').classList.contains('expanded')).toBe(true);
    expect(st.unread).toBe(0);
    expect($('btn-log-expand').textContent).toBe('✕');
    $('btn-log-expand').click();
    expect($('journal').classList.contains('expanded')).toBe(false);
    // аудит PR #604: поради немає (повітряний бій, кінець кампанії) — значок у ряду кнопок шапки, не окремим рядком
    $('next-step').classList.add('hidden');
    badge.sync();
    expect($('log-badge').parentElement!.classList.contains('actions')).toBe(true);
    $('next-step').classList.remove('hidden');
    badge.sync();
    expect($('log-badge').parentElement!.id).toBe('next-step-slot');
    // поворот у альбом (смуги немає) — значок назад у заголовок «Геосцени»
    st.tabbed = false;
    badge.sync();
    expect($('log-badge').parentElement!.id).toBe('geo-head');
    expect(document.body.classList.contains('log-head')).toBe(true);
  });

  it('розмітка й CSS: значок у #geo-head, схований без класу; журнал без класу схований, розгорнутий — на місці «Операцій»', () => {
    expect($('log-badge').parentElement!.id).toBe('geo-head');
    expect(CSS).toMatch(/#log-badge \{\s*display: none;/);
    expect(CSS).toMatch(/body\.log-badged #journal:not\(\.expanded\) \{\s*display: none;/);
    // п28.2 (рішення власника Т.281 «А. На місці «Операцій»»): та сама зона сітки, що й панель «Операції», поверх неї
    expect(CSS).toMatch(
      /body\.log-badged #journal\.expanded \{\s*grid-area: journal;\s*align-self: stretch;\s*height: auto;\s*z-index: 3;/
    );
    expect(CSS).toMatch(/#ops-panel \{\s*grid-area: journal;/);
    expect(CSS).toMatch(/#layout\.in-battle #ops-panel \{\s*display: none;/);
    expect($('ops-panel').nextElementSibling!.id).toBe('journal');
    // картина бази на дотику без вкладок — ціла на значку; п28.3 (кандидат 268 (д)): кадр 1050 × 500 «без значка» —
    // недосяжний (значок — поза боєм завжди), правила прибрано
    expect(CSS).not.toMatch(/:not\(\.log-badged\)/);
    expect(CSS).not.toMatch(/aspect-ratio: 1050 \/ 500/);
    // п28.3: смуга — три вкладки; розгорнутий журнал на смузі — замість панелей вкладки, значок — у шапці
    expect(CSS).toMatch(/body\.geo-tabbed #geo-tabs \{\s*display: grid;\s*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
    expect(CSS).toMatch(/body\.geo-tabbed:has\(#journal\.expanded\) #layout \[data-gt\]:not\(#journal\) \{\s*display: none !important;/);
    expect(CSS).toMatch(/body\.geo-tabbed #layout #journal\.expanded \{\s*display: grid !important;/);
    expect(CSS).not.toMatch(/data-geo-tab='log'/);
    // п28.3 (аудит PR #604): поля цілі місця на висоту поверху — лише поза смугою вкладок, як до п28.3
    expect(CSS).toMatch(/body\.log-badged:not\(\.geo-tabbed\) #base-view \.bv-place \{\s*box-sizing: content-box;\s*padding: 1\.3cqh 0;/);
  });
});
