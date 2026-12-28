// e2e/card-scroll.ts — #1325: на iPad в альбомі картка приміщення (`#bv-card`) — `position: static` і сама не гортається:
// зайва висота гортає колонку `#focus` чи сторінку, тож `scrollHeight − clientHeight` картки там завжди 0. Найбільша
// прокрутка картки, її гортаних предків і сторінки; картка на весь екран (`fixed`) і вікно телефона (вужче за 700 px —
// сторінка під карткою гортається за таблицями ADR-0364 п. 19, їх тримає phase81) — лише своя.
import type { Page } from '@playwright/test';

export const cardScroll = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const card = document.getElementById('bv-card')!;
    const extra = (e: Element): number => (/auto|scroll/.test(getComputedStyle(e).overflowY) ? e.scrollHeight - e.clientHeight : 0);
    let over = card.scrollHeight - card.clientHeight;
    if (getComputedStyle(card).position === 'fixed' || window.innerWidth < 700) return over;
    for (let e = card.parentElement; e !== null && e !== document.body; e = e.parentElement) over = Math.max(over, extra(e));
    return Math.max(over, document.documentElement.scrollHeight - document.documentElement.clientHeight);
  });
