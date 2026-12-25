// @vitest-environment jsdom
// ADR-0358 п. 15: другий тап подвійного не потрапляє у вікно, що щойно відкрилось.
import { beforeEach, describe, expect, it } from 'vitest';
import { guardDoubleTap } from './double-tap';

let hits: number;
const click = (x: number, y: number, at: number, detail = 1): MouseEvent => {
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y, detail });
  Object.defineProperty(ev, 'timeStamp', { value: at });
  return ev;
};
const tap = (...a: Parameters<typeof click>): number => {
  document.getElementById('b')!.dispatchEvent(click(...a));
  return hits;
};

beforeEach(() => {
  document.body.innerHTML = '<button id="b"></button>';
  hits = 0;
  document.getElementById('b')!.onclick = () => hits++;
  tap(999, 999, 1e9); // знімає сторожа попереднього тесту
  hits = 0;
});

describe('guardDoubleTap', () => {
  it('те саме місце протягом 400 мс — не проходить, скільки б разів не тапали; пізніше — проходить', () => {
    guardDoubleTap(click(100, 100, 1000));
    expect(tap(104, 98, 1150)).toBe(0);
    expect(tap(100, 100, 1390)).toBe(0);
    expect(tap(100, 100, 1401)).toBe(1);
  });

  it('інше місце — проходить одразу, і сторож знято', () => {
    guardDoubleTap(click(100, 100, 1000));
    expect(tap(100, 130, 1100)).toBe(1);
    expect(tap(100, 100, 1200)).toBe(2);
  });

  it('клавіатура (detail 0) — ні перший, ні другий клік не рахується подвійним', () => {
    guardDoubleTap(click(0, 0, 1000, 0));
    expect(tap(0, 0, 1010)).toBe(1);
    guardDoubleTap(click(0, 0, 2000));
    expect(tap(0, 0, 2010, 0)).toBe(2);
  });
});
