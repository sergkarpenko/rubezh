// src/ui/stop-banner.ts
// Т.414 (ADR-0280; рішення власника «Як радиш» 09.12.2026): плашка зупинки часу. Коли «До події» чи «+1 доба» стали на
// події, під шапкою — «Зупинка · Д1 09:30» і рядки тих самих подій з журналу (до трьох, далі «ще N — у журналі»),
// кнопка «Журнал (L)» і «✕». Плашка живе до наступного руху часу, до бою, до «✕» чи до відкриття журналу.
// Шар відображення (ADR-0037): лише читає рядки, які вже написав журнал; ядро не зачіпається.

import { el } from './dom';

// Найбільше рядків подій на плашці; решта — «ще N — у журналі».
export const STOP_BANNER_LINES = 3;

// Рядки плашки: перші STOP_BANNER_LINES подій і, коли їх більше, рядок «ще N — у журналі».
export function bannerLines(lines: readonly string[]): string[] {
  if (lines.length <= STOP_BANNER_LINES) return [...lines];
  return [...lines.slice(0, STOP_BANNER_LINES), 'ще ' + (lines.length - STOP_BANNER_LINES) + ' — у журналі'];
}

export interface StopBannerDeps {
  openJournal(): void; // «Журнал (L)»: журнал вікном поверх гри (src/ui/log-badge.ts)
}

export interface StopBanner {
  show(clock: string, lines: readonly string[]): void; // порожні lines — плашки немає
  hide(): void;
  visible(): boolean;
}

export function createStopBanner(deps: StopBannerDeps): StopBanner {
  const box = el('stop-banner');
  const head = el('stop-banner-head');
  const list = el('stop-banner-lines');
  const hide = (): void => box.classList.add('hidden');
  el<HTMLButtonElement>('stop-banner-close').onclick = hide;
  el<HTMLButtonElement>('stop-banner-log').onclick = () => {
    hide();
    deps.openJournal();
  };

  function show(clock: string, lines: readonly string[]): void {
    if (lines.length === 0) {
      hide();
      return;
    }
    head.textContent = 'Зупинка · ' + clock;
    list.replaceChildren(
      ...bannerLines(lines).map((t) => {
        const li = document.createElement('li');
        li.textContent = t;
        return li;
      })
    );
    // під шапкою: на телефоні шапка липка і вища (порада, кнопки часу), на десктопі — один рядок
    box.style.top = Math.round(el('topbar').getBoundingClientRect().bottom + 6) + 'px';
    box.classList.remove('hidden');
  }

  return { show, hide, visible: () => !box.classList.contains('hidden') };
}
