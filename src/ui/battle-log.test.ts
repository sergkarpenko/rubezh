// @vitest-environment jsdom
// п58.3 (Т.570, ADR-0307 EARS 8): фільтр «Бій» на час бою. Т.575 (ADR-0309 п. 2; Supersedes ADR-0307 п. 3, 8, 9):
// висувної панелі немає — журнал у бою відкривається тим самим вікном, що поза боєм (src/ui/log-badge.ts), кнопкою
// «Журнал» стрічки бою (#btn-blog). Розмітка — з реального index.html; вікно в бою на вікнах різного розміру перевіряє
// e2e/battle-log.scenario.ts, тут — фільтр, клас кнопки (body.blog-btn) і сама кнопка.
import { beforeEach, describe, expect, it } from 'vitest';
import htmlRaw from '../../index.html?raw';
import { createBattleLog } from './battle-log';
import type { LogFilter } from './journal';

const BODY = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
const $ = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

function setup(opts: { column?: boolean } = {}) {
  const st = { filter: 'all' as LogFilter, column: opts.column ?? false, toggled: 0 };
  const log = createBattleLog({
    filter: () => st.filter,
    setFilter: (f) => {
      st.filter = f;
    },
    column: () => st.column,
    toggle: () => st.toggled++,
  });
  return { st, log };
}

describe('Т.575: журнал у бою — вікно; фільтр «Бій» (п58.3)', () => {
  beforeEach(() => {
    document.body.innerHTML = BODY;
    document.body.className = '';
  });

  it('висувної панелі немає: ні ручки, ні «✕» панелі в розмітці; журнал лишається на своєму місці', () => {
    const { log } = setup();
    const parent = $('journal').parentElement;
    log.sync(true);
    expect(document.getElementById('blog-grip')).toBeNull();
    expect(document.getElementById('blog-close')).toBeNull();
    expect($('journal').parentElement).toBe(parent);
  });

  it('бій вмикає «Бій», кінець бою повертає фільтр до бою; перемкнутий у бою фільтр не заважає поверненню', () => {
    const { st, log } = setup();
    st.filter = 'econ';
    log.sync(false);
    expect(st.filter).toBe('econ');
    log.sync(true);
    expect(st.filter).toBe('battle');
    st.filter = 'geo'; // гравець перемкнув у бою
    log.sync(true);
    expect(st.filter).toBe('geo');
    log.sync(false);
    expect(st.filter).toBe('econ');
  });

  it('кнопка «Журнал» стрічки бою — лише в бою поза колонкою (body.blog-btn); тап — вікно журналу (toggle)', () => {
    const { st, log } = setup();
    log.sync(true);
    expect(document.body.classList.contains('blog-btn')).toBe(true);
    $('btn-blog').click();
    expect(st.toggled).toBe(1);
    log.sync(false);
    expect(document.body.classList.contains('blog-btn')).toBe(false);
  });

  it('колонка ≥ 1280 px і 8:5: кнопки немає, фільтр «Бій» — є', () => {
    const { st, log } = setup({ column: true });
    log.sync(true);
    expect(log.column()).toBe(true);
    expect(document.body.classList.contains('blog-btn')).toBe(false);
    expect(st.filter).toBe('battle');
    log.sync(false);
    expect(st.filter).toBe('all');
  });

  it('Т.577 (ADR-0311): кнопка — значок журналу, назва в aria-label і title', () => {
    const { log } = setup();
    log.sync(true);
    expect($('btn-blog').dataset.glyph).toBe('journal');
    expect($('btn-blog').getAttribute('aria-label')).toBe('Журнал');
    expect($('btn-blog').title).toBe('Журнал');
    expect($('btn-blog').textContent!.trim()).toBe('');
  });

  it('Т.703 (ADR-0346): на весь екран колонки немає — «Журнал» кнопкою й на широкому вікні', () => {
    const was = window.matchMedia;
    window.matchMedia = (() => ({ matches: true, addEventListener: () => {} })) as unknown as typeof window.matchMedia;
    const log = createBattleLog({ filter: () => 'all', setFilter: () => {}, toggle: () => {} });
    log.sync(true);
    expect(log.column()).toBe(true);
    document.body.classList.add('battle-full');
    log.sync(true);
    expect(log.column()).toBe(false);
    expect(document.body.classList.contains('blog-btn')).toBe(true);
    window.matchMedia = was;
  });
});
