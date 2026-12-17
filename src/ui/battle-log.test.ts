// @vitest-environment jsdom
// п58.3 (Т.570, ADR-0307 п. 3, 8, 9, EARS 7, 8): журнал у бою — висувна панель з ручкою. Розмітка — з реального
// index.html; jsdom не розкладає CSS, тож геометрію (тулбар і загін не перекрито) перевіряє e2e/battle-log.scenario.ts,
// тут — межі висоти, збережений стан, перенесення #journal у поле й назад, кнопки, ручка з клавіатури і фільтр «Бій».
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { BATTLE_LOG_KEY, COLUMN_QUERY, createBattleLog, fracOf, panelHeight, panelRange, parseState } from './battle-log';
import type { LogFilter } from './journal';

const BODY = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

function setup(opts: { column?: boolean; stored?: string | null } = {}) {
  const st = { filter: 'all' as LogFilter, column: opts.column ?? false, stored: opts.stored ?? null, opened: 0 };
  const log = createBattleLog({
    filter: () => st.filter,
    setFilter: (f) => {
      st.filter = f;
    },
    column: () => st.column,
    store: {
      read: () => st.stored,
      write: (v) => {
        st.stored = v;
      },
    },
    onOpen: () => st.opened++,
  });
  return { st, log };
}

describe('п58.3: межі висоти панелі', () => {
  it('найменша — третина вікна, не менше 140 px і не більше половини поля; найбільша — усе поле', () => {
    expect(panelRange(667, 331)).toEqual({ min: 165.5, max: 331 }); // 375 × 667: половина поля
    expect(panelRange(834, 714).min).toBe(278); // iPad в альбомі: третина вікна
    expect(panelRange(320, 276).min).toBe(138); // 568 × 320: 140 px більше за половину поля
    expect(panelRange(300, 600).min).toBe(140); // низьке вікно, велике поле — 140 px
    expect(panelHeight(0, 834, 714)).toBe(278);
    expect(panelHeight(1, 834, 714)).toBe(714);
    expect(panelHeight(5, 834, 714)).toBe(714); // поза межами — до краю
    expect(fracOf(496, 834, 714)).toBeCloseTo(0.5, 5);
    expect(fracOf(10, 834, 714)).toBe(0);
    expect(fracOf(9999, 834, 714)).toBe(1);
  });

  it('збережений стан: немає чи зіпсований — відкрита на найменшій висоті', () => {
    expect(parseState(null)).toEqual({ open: true, frac: 0 });
    expect(parseState('{bad')).toEqual({ open: true, frac: 0 });
    expect(parseState('7')).toEqual({ open: true, frac: 0 });
    expect(parseState('{"open":false,"frac":0.4}')).toEqual({ open: false, frac: 0.4 });
    expect(parseState('{"open":"так","frac":3}')).toEqual({ open: true, frac: 1 });
  });
});

describe('п58.3: панель у бою', () => {
  beforeEach(() => {
    document.body.innerHTML = BODY;
    document.body.className = '';
  });

  it('поза боєм журнал на своєму місці; бій переносить його в поле і вмикає «Бій», кінець бою — назад і фільтр до бою', () => {
    const { st, log } = setup();
    const home = $('journal').parentElement;
    st.filter = 'econ';
    log.sync(false);
    expect(log.panel()).toBe(false);
    expect(st.filter).toBe('econ');
    log.sync(true);
    expect(log.panel()).toBe(true);
    expect(log.open()).toBe(true); // перший бій — відкрита
    expect($('battle-stage').contains($('journal'))).toBe(true);
    expect(document.body.classList.contains('blog-panel')).toBe(true);
    expect($('journal').classList.contains('blog-open')).toBe(true);
    expect(st.filter).toBe('battle');
    log.sync(true); // повторний renderAll у бою фільтра не чіпає
    st.filter = 'geo'; // гравець перемкнув у бою
    log.sync(true);
    expect(st.filter).toBe('geo');
    log.sync(false);
    expect(st.filter).toBe('econ');
    expect($('journal').parentElement).toBe(home);
    expect($('journal').nextElementSibling).toBe($('side'));
    expect(document.body.classList.contains('blog-panel')).toBe(false);
    expect($('journal').style.height).toBe('');
  });

  it('колонка ≥ 1280 px і 8:5: журнал не переноситься, фільтр «Бій» — теж', () => {
    const { st, log } = setup({ column: true });
    log.sync(true);
    expect(log.panel()).toBe(false);
    expect(log.open()).toBe(false);
    expect($('battle-stage').contains($('journal'))).toBe(false);
    expect(st.filter).toBe('battle');
    log.sync(false);
    expect(st.filter).toBe('all');
  });

  it('«✕» ховає і зберігає стан, «Журнал» відкриває; L / «Меню» — через toggle і setOpen', () => {
    const { st, log } = setup();
    log.sync(true);
    $('blog-close').focus();
    $('blog-close').click();
    expect(log.open()).toBe(false);
    expect($('journal').classList.contains('blog-open')).toBe(false);
    expect($('btn-blog').getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe($('btn-blog'));
    expect(JSON.parse(st.stored!)).toEqual({ open: false, frac: 0 });
    $('btn-blog').click();
    expect(log.open()).toBe(true);
    expect(st.opened).toBe(1);
    log.toggle();
    expect(log.open()).toBe(false);
  });

  it('збережений стан між запусками: схована панель лишається схованою в наступному бою', () => {
    const { log } = setup({ stored: '{"open":false,"frac":0.7}' });
    log.sync(true);
    expect(log.open()).toBe(false);
    expect($('btn-blog').getAttribute('aria-expanded')).toBe('false');
  });

  it('ручка — роздільник з клавіатурою: стрілки на десяту, Home / End — до меж, значення в aria-valuenow', () => {
    const { st, log } = setup();
    log.sync(true);
    const grip = $('blog-grip');
    expect(grip.getAttribute('role')).toBe('separator');
    const key = (k: string) => grip.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key('ArrowUp');
    key('ArrowUp');
    expect(JSON.parse(st.stored!).frac).toBeCloseTo(0.2, 5);
    expect(grip.getAttribute('aria-valuenow')).toBe('20');
    key('End');
    expect(grip.getAttribute('aria-valuenow')).toBe('100');
    key('ArrowUp');
    expect(JSON.parse(st.stored!).frac).toBe(1);
    key('Home');
    expect(JSON.parse(st.stored!).frac).toBe(0);
    expect(grip.getAttribute('aria-label')).toBe('Висота журналу: тягніть або стрілки');
  });

  it('ключ налаштувань — rubezh.settings.*; умова колонки — та сама, що в responsive.css (аудит PR #994)', () => {
    expect(BATTLE_LOG_KEY.startsWith('rubezh.settings.')).toBe(true);
    const responsiveCss = readFileSync('src/styles/responsive.css', 'utf8');
    expect(responsiveCss).toContain('@media ' + COLUMN_QUERY + ' {');
  });

  it('панель — область з назвою; поза панеллю роль знято; «✕» з фокусом у панелі — фокус на «Журнал»', () => {
    const { log } = setup();
    log.sync(true);
    expect($('journal').getAttribute('role')).toBe('region');
    expect($('journal').getAttribute('aria-labelledby')).toBe('journal-title');
    $('blog-grip').focus();
    log.toggle();
    expect(document.activeElement).toBe($('btn-blog'));
    log.sync(false);
    expect($('journal').hasAttribute('role')).toBe(false);
  });

  it('підпис кнопки не перебудовується щоразу', () => {
    const { log } = setup();
    log.sync(true);
    const span = $('btn-blog').querySelector('.blog-txt');
    log.sync(true);
    expect($('btn-blog').querySelector('.blog-txt')).toBe(span);
  });
});
