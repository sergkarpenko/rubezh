// @vitest-environment jsdom
// п24.3 (ADR-0202): масштаб поля пальцем — чисті функції виду і слухач жестів.
import { describe, expect, it, vi } from 'vitest';
import {
  DOUBLE_TAP_MS,
  FULL_VIEW,
  TAP_SLOP,
  ZOOM_MAX,
  attachFieldZoom,
  cellAt,
  cellRectCss,
  clampView,
  isDoubleTap,
  panView,
  pinchView,
  revealCell,
  toggleZoom,
  zoomAt,
  type FieldView,
} from './field-zoom';

const W = 960;
const CELL = 48;
const rect = { left: 10, top: 20, width: 480, height: 480 }; // CSS px: канва 960 показана вдвічі меншою
const canvas = { width: W, height: W };

describe('п24.3: межі виду', () => {
  it('масштаб 1…2,5, зсув — у межах поля', () => {
    expect(clampView({ s: 0.5, ox: -5, oy: 9 }, W, W)).toEqual(FULL_VIEW);
    expect(clampView({ s: 9, ox: 1e9, oy: -1 }, W, W)).toEqual({ s: ZOOM_MAX, ox: W * (ZOOM_MAX - 1), oy: 0 });
    expect(clampView({ s: NaN, ox: NaN, oy: NaN }, W, W)).toEqual(FULL_VIEW);
    expect(ZOOM_MAX).toBe(2.5);
  });
});

describe('п24.3: точка дотику → клітинка', () => {
  it('без масштабу — як cellFromPoint на main', () => {
    expect(cellAt(10 + (3 * 48 + 24) / 2, 20 + (2 * 48 + 24) / 2, rect, canvas, FULL_VIEW, CELL)).toEqual({ x: 3, y: 2 });
  });
  it('з масштабом і зсувом — клітинка світу під пальцем', () => {
    const v: FieldView = { s: 2, ox: 480, oy: 96 };
    // точка буфера (240, 240) → світ ((240 + 480) / 2, (240 + 96) / 2) = (360, 168) → клітинка (7, 3)
    expect(cellAt(10 + 120, 20 + 120, rect, canvas, v, CELL)).toEqual({ x: 7, y: 3 });
    // лівий верхній кут канви — клітинка (5, 1)
    expect(cellAt(10, 20, rect, canvas, v, CELL)).toEqual({ x: 5, y: 1 });
  });
  it('прямокутник клітинки в CSS px — обернений до cellAt', () => {
    const v: FieldView = { s: 2.5, ox: 300, oy: 120 };
    const k = rect.width / W;
    const r = cellRectCss(v, { x: 6, y: 4 }, CELL, k);
    expect(r.width).toBeCloseTo(60); // 48 × 2,5 × ½
    expect(cellAt(rect.left + r.left + r.width / 2, rect.top + r.top + r.height / 2, rect, canvas, v, CELL)).toEqual({ x: 6, y: 4 });
  });
});

describe('п24.3: масштаб навколо точки, щипок, перетягування', () => {
  it('zoomAt тримає точку світу під пальцем', () => {
    const v = zoomAt(FULL_VIEW, 2, 300, 200, W, W);
    expect(v).toEqual({ s: 2, ox: 300, oy: 200 });
    expect(zoomAt(v, 1, 300, 200, W, W)).toEqual(FULL_VIEW);
  });
  it('щипок: масштаб за відстанню, точка світу йде за серединою пальців', () => {
    const v = pinchView(FULL_VIEW, { x: 400, y: 400 }, { x: 400, y: 400 }, 2, W, W);
    expect(v).toEqual({ s: 2, ox: 400, oy: 400 });
    const moved = pinchView(FULL_VIEW, { x: 400, y: 400 }, { x: 350, y: 420 }, 2, W, W);
    expect(moved).toEqual({ s: 2, ox: 450, oy: 380 });
    expect(pinchView(FULL_VIEW, { x: 0, y: 0 }, { x: 0, y: 0 }, 10, W, W).s).toBe(ZOOM_MAX);
    expect(pinchView({ s: 2, ox: 100, oy: 100 }, { x: 0, y: 0 }, { x: 0, y: 0 }, 0.1, W, W)).toEqual(FULL_VIEW);
  });
  it('перетягування: палець праворуч — поле праворуч; на краю — стоп', () => {
    const v: FieldView = { s: 2, ox: 400, oy: 400 };
    expect(panView(v, 100, -50, W, W)).toEqual({ s: 2, ox: 300, oy: 450 });
    expect(panView(v, 5000, -5000, W, W)).toEqual({ s: 2, ox: 0, oy: W });
    expect(panView(FULL_VIEW, 50, 50, W, W)).toEqual(FULL_VIEW);
  });
  it('подвійний тап: усе поле ↔ ×2,5 навколо точки тапу', () => {
    const z = toggleZoom(FULL_VIEW, 480, 480, W, W);
    expect(z).toEqual({ s: 2.5, ox: 720, oy: 720 });
    expect(toggleZoom(z, 10, 10, W, W)).toEqual(FULL_VIEW);
  });
});

describe('п24.3: боєць у полі зору', () => {
  it('без масштабу і видима клітинка — вид без змін', () => {
    expect(revealCell(FULL_VIEW, { x: 19, y: 19 }, CELL, W, W)).toBe(FULL_VIEW);
    const v: FieldView = { s: 2, ox: 400, oy: 400 };
    expect(revealCell(v, { x: 6, y: 6 }, CELL, W, W)).toEqual(v); // клітинка 576…672 у [400, 1360]
  });
  it('клітинка поза видом — мінімальний зсув із запасом пів клітинки', () => {
    const v: FieldView = { s: 2, ox: 400, oy: 400 };
    // ліворуч: клітинка 0 → ox = 0 − 48 → межа 0
    expect(revealCell(v, { x: 0, y: 6 }, CELL, W, W)).toEqual({ s: 2, ox: 0, oy: 400 });
    // праворуч і внизу: клітинка 15 → правий край 1536 + 48 − 960 = 624
    expect(revealCell(v, { x: 15, y: 15 }, CELL, W, W)).toEqual({ s: 2, ox: 624, oy: 624 });
  });
});

describe('п24.3: подвійний тап', () => {
  it('до 300 мс і до 8 px — подвійний; далі — ні', () => {
    const a = { t: 1000, x: 50, y: 50 };
    expect(isDoubleTap(null, a)).toBe(false);
    expect(isDoubleTap(a, { t: 1000 + DOUBLE_TAP_MS, x: 50 + TAP_SLOP, y: 50 })).toBe(true);
    expect(isDoubleTap(a, { t: 1001 + DOUBLE_TAP_MS, x: 50, y: 50 })).toBe(false);
    expect(isDoubleTap(a, { t: 1100, x: 50, y: 50 + TAP_SLOP + 1 })).toBe(false);
  });
});

// слухач жестів у jsdom: події дотику — Event з полями touches / changedTouches
function touchEv(type: string, touches: [number, number][], changed: [number, number][] = touches): Event {
  const ev = new Event(type, { cancelable: true });
  const list = (a: [number, number][]): unknown => a.map(([x, y], i) => ({ identifier: i, clientX: x, clientY: y }));
  Object.defineProperty(ev, 'touches', { value: list(touches) });
  Object.defineProperty(ev, 'changedTouches', { value: list(changed) });
  return ev;
}

function setup(tapTap = false): {
  cv: HTMLCanvasElement;
  views: FieldView[];
  clock: { t: number };
  view(): FieldView;
} {
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = W;
  cv.getBoundingClientRect = () => ({ ...rect, right: 490, bottom: 500, x: 10, y: 20, toJSON: () => ({}) });
  let cur: FieldView = FULL_VIEW;
  const views: FieldView[] = [];
  const clock = { t: 0 };
  attachFieldZoom(cv, {
    active: () => true,
    view: () => cur,
    setView: (v) => {
      cur = v;
      views.push(v);
    },
    tapTapAt: () => tapTap,
    now: () => clock.t,
  });
  return { cv, views, clock, view: () => cur };
}

describe('п24.3: слухач жестів', () => {
  it('щипок двома пальцями збільшує, кінець жесту — без кліку', () => {
    const { cv, view } = setup();
    cv.dispatchEvent(
      touchEv('touchstart', [
        [200, 200],
        [240, 200],
      ])
    );
    cv.dispatchEvent(
      touchEv('touchmove', [
        [180, 200],
        [260, 200],
      ])
    );
    expect(view().s).toBeCloseTo(2);
    const end = touchEv('touchend', [], [[180, 200]]);
    cv.dispatchEvent(end);
    expect(end.defaultPrevented).toBe(true);
  });
  it('тап без руху — без зміни виду і з кліком; подвійний тап — ×2,5 без кліку другого тапу', () => {
    const { cv, views, clock, view } = setup();
    cv.dispatchEvent(touchEv('touchstart', [[250, 260]]));
    const e1 = touchEv('touchend', [], [[250, 260]]);
    cv.dispatchEvent(e1);
    expect(e1.defaultPrevented).toBe(false);
    expect(views).toEqual([]);
    clock.t = 200;
    cv.dispatchEvent(touchEv('touchstart', [[252, 262]]));
    const e2 = touchEv('touchend', [], [[252, 262]]);
    cv.dispatchEvent(e2);
    expect(e2.defaultPrevented).toBe(true);
    expect(view().s).toBe(ZOOM_MAX);
    // третій тап одразу — не подвійний (пару скинуто)
    clock.t = 300;
    cv.dispatchEvent(touchEv('touchstart', [[252, 262]]));
    const e3 = touchEv('touchend', [], [[252, 262]]);
    cv.dispatchEvent(e3);
    expect(e3.defaultPrevented).toBe(false);
  });
  it('подвійний тап у клітинку тап-тапу (прев’ю ходу) — хід: клік не скасовано, вид той самий', () => {
    const { cv, views, clock } = setup(true);
    cv.dispatchEvent(touchEv('touchstart', [[250, 260]]));
    cv.dispatchEvent(touchEv('touchend', [], [[250, 260]]));
    clock.t = 100;
    cv.dispatchEvent(touchEv('touchstart', [[250, 260]]));
    const e2 = touchEv('touchend', [], [[250, 260]]);
    cv.dispatchEvent(e2);
    expect(e2.defaultPrevented).toBe(false);
    expect(views).toEqual([]);
    // третій швидкий тап після дії тап-тапу — не пара з другим (масштаб не вмикається)
    clock.t = 200;
    cv.dispatchEvent(touchEv('touchstart', [[250, 260]]));
    const e3 = touchEv('touchend', [], [[250, 260]]);
    cv.dispatchEvent(e3);
    expect(e3.defaultPrevented).toBe(false);
    expect(views).toEqual([]);
  });
  it('повільні тапи (понад 300 мс) — не масштаб', () => {
    const { cv, views, clock } = setup();
    cv.dispatchEvent(touchEv('touchstart', [[250, 260]]));
    cv.dispatchEvent(touchEv('touchend', [], [[250, 260]]));
    clock.t = DOUBLE_TAP_MS + 1;
    cv.dispatchEvent(touchEv('touchstart', [[250, 260]]));
    cv.dispatchEvent(touchEv('touchend', [], [[250, 260]]));
    expect(views).toEqual([]);
  });
  it('перетягування одним пальцем: зі збільшенням — зсув без кліку; без збільшення — сторінка гортається', () => {
    const { cv, view } = setup();
    // без збільшення: рух далі за поріг — вид не міняється, подія не скасована (гортає браузер)
    cv.dispatchEvent(touchEv('touchstart', [[250, 260]]));
    const m0 = touchEv('touchmove', [[250, 300]]);
    cv.dispatchEvent(m0);
    expect(m0.defaultPrevented).toBe(false);
    cv.dispatchEvent(touchEv('touchend', [], [[250, 300]]));
    expect(view()).toEqual(FULL_VIEW);
    // зі збільшенням
    cv.dispatchEvent(
      touchEv('touchstart', [
        [200, 200],
        [240, 200],
      ])
    );
    cv.dispatchEvent(
      touchEv('touchmove', [
        [180, 200],
        [260, 200],
      ])
    );
    cv.dispatchEvent(touchEv('touchend', [], [[180, 200]]));
    const before = view();
    cv.dispatchEvent(touchEv('touchstart', [[250, 260]]));
    cv.dispatchEvent(touchEv('touchmove', [[250 + TAP_SLOP, 260]])); // рівно поріг — ще тап
    expect(view()).toEqual(before);
    const m = touchEv('touchmove', [[270, 260]]);
    cv.dispatchEvent(m);
    expect(m.defaultPrevented).toBe(true);
    // поріг перейдено на 270: зсув — від останньої точки (258), 12 CSS px = 24 px буфера
    expect(view().ox).toBeCloseTo(before.ox - (20 - TAP_SLOP) * 2);
    const end = touchEv('touchend', [], [[270, 260]]);
    cv.dispatchEvent(end);
    expect(end.defaultPrevented).toBe(true);
  });
  it('щипок, що став одним пальцем, — не тап і не хід', () => {
    const { cv, clock } = setup();
    cv.dispatchEvent(
      touchEv('touchstart', [
        [200, 200],
        [240, 200],
      ])
    );
    cv.dispatchEvent(touchEv('touchend', [[200, 200]], [[240, 200]]));
    clock.t = 50;
    cv.dispatchEvent(touchEv('touchmove', [[260, 200]])); // палець, що лишився, не зсуває вид
    const end = touchEv('touchend', [], [[260, 200]]);
    cv.dispatchEvent(end);
    expect(end.defaultPrevented).toBe(true); // без кліку
  });
  it('поза боєм жести не діють', () => {
    const cv = document.createElement('canvas');
    const setView = vi.fn();
    attachFieldZoom(cv, { active: () => false, view: () => FULL_VIEW, setView, tapTapAt: () => false, now: () => 0 });
    cv.dispatchEvent(
      touchEv('touchstart', [
        [200, 200],
        [240, 200],
      ])
    );
    cv.dispatchEvent(
      touchEv('touchmove', [
        [100, 200],
        [340, 200],
      ])
    );
    expect(setView).not.toHaveBeenCalled();
  });
});
