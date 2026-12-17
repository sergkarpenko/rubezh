// src/ui/stop-banner.ts
// Т.414 (ADR-0280; рішення власника «Як радиш» 09.12.2026): плашка зупинки часу. Коли «До події» чи «+1 доба» стали на
// події, під шапкою — «Зупинка · Д1 09:30» і рядки тих самих подій з журналу (до трьох, далі «ще N — у журналі»),
// кнопка «Журнал (L)» і «✕». Плашка живе до наступного руху часу, до бою, до «✕» чи до відкриття журналу
// будь-яким шляхом: «Журнал (L)», клавіша L чи значок журналу в шапці (Т.575; до нього — пункт «Меню») (Т.422, #792: ховає main через LogBadgeDeps.onOpen).
// Шар відображення (ADR-0037): лише читає рядки, які вже написав журнал; ядро не зачіпається.

import { el } from './dom';
import { t } from './i18n';

// Найбільше рядків подій на плашці; решта — «ще N — у журналі».
export const STOP_BANNER_LINES = 3;

// Рядки плашки: перші STOP_BANNER_LINES подій і, коли їх більше, рядок «ще N — у журналі».
export function bannerLines(lines: readonly string[]): string[] {
  if (lines.length <= STOP_BANNER_LINES) return [...lines];
  return [...lines.slice(0, STOP_BANNER_LINES), t('stop.more', { n: lines.length - STOP_BANNER_LINES })];
}

export interface StopBannerDeps {
  openJournal(): void; // «Журнал (L)»: журнал вікном поверх гри (src/ui/log-badge.ts)
}

export interface StopBanner {
  show(clock: string, lines: readonly string[]): void; // порожні lines — плашки немає
  hide(): void;
  place(): void; // після renderAll і зміни вікна: під шапкою і під карткою навчання вгорі (аудит PR #790)
  visible(): boolean;
}

export function createStopBanner(deps: StopBannerDeps): StopBanner {
  const box = el('stop-banner');
  const head = el('stop-banner-head');
  const list = el('stop-banner-lines');
  const hide = (): void => box.classList.add('hidden');
  el<HTMLButtonElement>('stop-banner-close').onclick = () => {
    hide();
    // фокус був на схованій «✕» — на «До події», з якої прогін почався (як «✕» журналу повертає на «Меню»)
    el<HTMLButtonElement>('btn-event').focus({ preventScroll: true });
  };
  el<HTMLButtonElement>('stop-banner-log').onclick = () => {
    hide();
    deps.openJournal();
  };

  function show(clock: string, lines: readonly string[]): void {
    if (lines.length === 0) {
      hide();
      return;
    }
    head.textContent = t('stop.head', { clock });
    list.replaceChildren(
      ...bannerLines(lines).map((line) => {
        const li = document.createElement('li');
        li.textContent = line;
        return li;
      })
    );
    box.classList.remove('hidden');
    place();
  }

  // під шапкою (на телефоні шапка липка і вища — порада, кнопки часу; висота змінюється з поворотом і порадою) і під
  // карткою навчання, коли вона вгорі (клас `top`): інакше «Зонд» першої зупинки накривав плашку (аудит PR #790)
  function place(): void {
    if (box.classList.contains('hidden')) return;
    let top = el('topbar').getBoundingClientRect().bottom;
    const tut = document.getElementById('tut-card');
    if (tut !== null && tut.classList.contains('top') && !tut.classList.contains('hidden')) {
      top = Math.max(top, tut.getBoundingClientRect().bottom);
    }
    box.style.top = Math.round(top + 6) + 'px';
  }
  if (typeof window !== 'undefined') window.addEventListener('resize', place);
  // картка навчання з'являється, ховається чи переходить униз — плашка за нею
  const tut = document.getElementById('tut-card');
  if (tut !== null && typeof MutationObserver !== 'undefined') {
    new MutationObserver(place).observe(tut, { attributes: true, attributeFilter: ['class', 'style'] });
  }

  return { show, hide, place, visible: () => !box.classList.contains('hidden') };
}
