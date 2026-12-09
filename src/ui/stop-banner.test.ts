// @vitest-environment jsdom
// src/ui/stop-banner.test.ts
// Т.414 (ADR-0280): плашка зупинки часу — рядки, показ і приховування.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bannerLines, createStopBanner, STOP_BANNER_LINES } from './stop-banner';

beforeEach(() => {
  document.body.innerHTML =
    '<header id="topbar"><button id="btn-event"></button></header><div id="stop-banner" class="hidden"><b id="stop-banner-head"></b><ul id="stop-banner-lines"></ul>' +
    '<button id="stop-banner-log"></button><button id="stop-banner-close"></button></div>';
});

describe('Т.414: плашка зупинки часу', () => {
  it('до трьох рядків — як є; більше — перші три і «ще N — у журналі»', () => {
    expect(STOP_BANNER_LINES).toBe(3);
    expect(bannerLines(['а', 'б'])).toEqual(['а', 'б']);
    expect(bannerLines(['а', 'б', 'в'])).toEqual(['а', 'б', 'в']);
    expect(bannerLines(['а', 'б', 'в', 'г', 'ґ'])).toEqual(['а', 'б', 'в', 'ще 2 — у журналі']);
  });

  it('show: заголовок «Зупинка · час» і рядки; порожньо — плашки немає; «✕» ховає; «Журнал (L)» ховає і відкриває журнал', () => {
    const openJournal = vi.fn();
    const b = createStopBanner({ openJournal });
    const box = document.getElementById('stop-banner')!;
    b.show('Д2 10:00', []);
    expect(b.visible()).toBe(false);
    b.show('Д2 10:00', ['Виявлено зонд Розриву №3', 'Протокол завершено']);
    expect(b.visible()).toBe(true);
    expect(document.getElementById('stop-banner-head')!.textContent).toBe('Зупинка · Д2 10:00');
    expect([...box.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['Виявлено зонд Розриву №3', 'Протокол завершено']);
    expect(box.style.top).toBe('6px'); // під шапкою (jsdom: шапка нульової висоти)
    (document.getElementById('stop-banner-close') as HTMLButtonElement).click();
    expect(b.visible()).toBe(false);
    expect(document.activeElement?.id).toBe('btn-event'); // аудит PR #790: фокус — на «До події»
    b.show('Д2 10:00', ['x']);
    (document.getElementById('stop-banner-log') as HTMLButtonElement).click();
    expect(b.visible()).toBe(false);
    expect(openJournal).toHaveBeenCalledTimes(1);
    b.show('Д2 10:00', ['x']);
    b.hide();
    expect(b.visible()).toBe(false);
  });
});
