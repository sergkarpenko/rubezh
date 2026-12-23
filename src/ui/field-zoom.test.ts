// @vitest-environment jsdom
// п24.3 (ADR-0202): масштаб поля пальцем — чисті функції виду і слухач жестів.
import { describe, expect, it, vi } from 'vitest';
import {
  DOUBLE_TAP_MS,
  FULL_VIEW,
  TAP_SLOP,
  ZOOM_MAX,
  FOLLOW_MARGIN_CELLS,
  attachFieldZoom,
  followPoint,
  visibleWorld,
  cellAt,
  cellRectCss,
  clampView,
  isDoubleTap,
  panView,
  pinchView,
  revealCell,
  toggleZoom,
  centerView,
  isZoomed,
  wholeView,
  zoomAt,
  wheelRatio,
  WHEEL_STEP,
  type FieldView,
  type ViewLimits,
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

function setup(
  tapTap = false,
  active = true
): {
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
    active: () => active,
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

// п32.3 (ADR-0263, правило 12): колесо миші й трекпад — та сама функція масштабу, що й щипок
function wheelEv(deltaY: number, ctrlKey = false, x = 250, y = 260, deltaMode = 0): WheelEvent {
  return new WheelEvent('wheel', { deltaY, deltaMode, ctrlKey, clientX: x, clientY: y, cancelable: true });
}
function gestureEv(type: string, scale: number, x = 250, y = 260): Event {
  const ev = new Event(type, { cancelable: true });
  Object.assign(ev, { scale, clientX: x, clientY: y });
  return ev;
}

describe('п32.3: масштаб колесом і трекпадом', () => {
  it('wheelRatio: від себе — більше, на себе — менше; рядки й сторінки — у px; нескінченність — ×1', () => {
    expect(wheelRatio(-100, 0, false)).toBeCloseTo(Math.exp(100 * WHEEL_STEP));
    expect(wheelRatio(100, 0, false)).toBeLessThan(1);
    expect(wheelRatio(-3, 1, false)).toBeCloseTo(wheelRatio(-48, 0, false));
    expect(wheelRatio(-1, 2, false)).toBeCloseTo(wheelRatio(-800, 0, false));
    expect(wheelRatio(-10, 0, true)).toBeGreaterThan(wheelRatio(-10, 0, false)); // щипок трекпада — дрібні delta
    expect(wheelRatio(Number.NaN, 0, false)).toBe(1);
  });
  it('колесо — те саме, що щипок навколо курсора; без збільшення прокрутка на себе гортає сторінку', () => {
    const { cv, view } = setup();
    const down = wheelEv(120);
    cv.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false); // ×1 і менше не буває: сторінка гортається
    expect(view()).toEqual(FULL_VIEW);
    const up = wheelEv(-300);
    cv.dispatchEvent(up);
    expect(up.defaultPrevented).toBe(true);
    const b = { x: (250 - rect.left) * 2, y: (260 - rect.top) * 2 };
    expect(view()).toEqual(pinchView(FULL_VIEW, b, b, wheelRatio(-300, 0, false), W, W));
    // зі збільшенням колесо на себе зменшує й не гортає сторінку; до кінця — «усе поле»
    const back = wheelEv(5000);
    cv.dispatchEvent(back);
    expect(back.defaultPrevented).toBe(true);
    expect(view()).toEqual(FULL_VIEW);
    // багато обертів від себе — не понад ZOOM_MAX
    for (let i = 0; i < 20; i++) cv.dispatchEvent(wheelEv(-300));
    expect(view().s).toBe(ZOOM_MAX);
  });
  it('щипок трекпада (wheel з ctrlKey) — масштаб, і браузер не масштабує сторінку навіть на ×1', () => {
    const { cv, view } = setup();
    const out = wheelEv(10, true);
    cv.dispatchEvent(out);
    expect(out.defaultPrevented).toBe(true);
    expect(view()).toEqual(FULL_VIEW);
    cv.dispatchEvent(wheelEv(-20, true));
    expect(view().s).toBeCloseTo(Math.exp(0.2));
  });
  it('щипок трекпада в Safari (gesture*) — масштаб від початку жесту; ctrl-колесо під час жесту не множить удруге', () => {
    const { cv, view } = setup();
    const s0 = gestureEv('gesturestart', 1);
    cv.dispatchEvent(s0);
    expect(s0.defaultPrevented).toBe(true);
    cv.dispatchEvent(gestureEv('gesturechange', 1.5));
    cv.dispatchEvent(gestureEv('gesturechange', 2));
    expect(view().s).toBeCloseTo(2);
    const w = wheelEv(-50, true);
    cv.dispatchEvent(w);
    expect(w.defaultPrevented).toBe(true);
    expect(view().s).toBeCloseTo(2);
    cv.dispatchEvent(gestureEv('gestureend', 2));
    cv.dispatchEvent(gestureEv('gesturechange', 1)); // після кінця жесту — без змін
    expect(view().s).toBeCloseTo(2);
  });
  it('щипок пальцями на екрані веде touch*: gesture* і колесо під час дотику вид не міняють', () => {
    const { cv, view } = setup();
    cv.dispatchEvent(
      touchEv('touchstart', [
        [200, 200],
        [240, 200],
      ])
    );
    cv.dispatchEvent(gestureEv('gesturestart', 1));
    cv.dispatchEvent(gestureEv('gesturechange', 2.5));
    cv.dispatchEvent(wheelEv(-300));
    expect(view()).toEqual(FULL_VIEW);
  });
  it('gesturestart раніше за touchstart двох пальців — вид веде лише щипок пальцями', () => {
    const { cv, view } = setup();
    cv.dispatchEvent(gestureEv('gesturestart', 1));
    cv.dispatchEvent(
      touchEv('touchstart', [
        [200, 200],
        [240, 200],
      ])
    );
    cv.dispatchEvent(gestureEv('gesturechange', 2.5));
    expect(view()).toEqual(FULL_VIEW);
    cv.dispatchEvent(
      touchEv('touchmove', [
        [180, 200],
        [260, 200],
      ])
    );
    expect(view().s).toBeCloseTo(2);
  });
  it('бій закрито посеред жесту трекпада — gesturechange вид не міняє, ctrl-колесо знову працює', () => {
    let on = true;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = W;
    cv.getBoundingClientRect = () => ({ ...rect, right: 490, bottom: 500, x: 10, y: 20, toJSON: () => ({}) });
    let cur: FieldView = FULL_VIEW;
    attachFieldZoom(cv, {
      active: () => on,
      view: () => cur,
      setView: (v) => {
        cur = v;
      },
      tapTapAt: () => false,
      now: () => 0,
    });
    cv.dispatchEvent(gestureEv('gesturestart', 1));
    on = false;
    cv.dispatchEvent(gestureEv('gesturechange', 2));
    expect(cur).toEqual(FULL_VIEW);
    on = true;
    cv.dispatchEvent(wheelEv(-20, true));
    expect(cur.s).toBeCloseTo(Math.exp(0.2));
  });
  it('без бою на екрані колесо й gesture* нічого не роблять і сторінку не тримають', () => {
    const { cv, views } = setup(false, false);
    const w = wheelEv(-300);
    cv.dispatchEvent(w);
    const g = gestureEv('gesturestart', 1);
    cv.dispatchEvent(g);
    cv.dispatchEvent(gestureEv('gesturechange', 2));
    expect(w.defaultPrevented).toBe(false);
    expect(g.defaultPrevented).toBe(false);
    expect(views).toEqual([]);
  });
});

// п41.5 (ADR-0279, UX 1–3; 235 (а), (б), (д))
describe('п41.5: камера за бійцем і видима частина світу', () => {
  const z: FieldView = { s: 2, ox: 0, oy: 0 }; // видно світ 0…480 × 0…480
  it('followPoint: без збільшення — вид без змін; у межах запасу — без змін', () => {
    expect(followPoint(FULL_VIEW, 900, 900, 96, W, W)).toBe(FULL_VIEW);
    expect(followPoint(z, 240, 240, 96, W, W)).toEqual(z);
    expect(FOLLOW_MARGIN_CELLS).toBe(2);
  });
  it('followPoint: точка ближче за запас до краю — мінімальний зсув, не далі меж поля', () => {
    // точка 450 світу: 450·2 + 96·2 = 1092 > 960 — зсув 132
    expect(followPoint(z, 450, 100, 96, W, W)).toEqual({ s: 2, ox: 132, oy: 0 });
    // ліворуч і вгору від виду
    expect(followPoint({ s: 2, ox: 600, oy: 600 }, 300, 310, 96, W, W)).toEqual({ s: 2, ox: 408, oy: 428 });
    // біля краю поля — зсув притиснуто clampView
    expect(followPoint(z, 955, 5, 96, W, W)).toEqual({ s: 2, ox: 960, oy: 0 });
    // запас понад пів виду — точка в центрі виду
    expect(followPoint(z, 400, 0, 1000, W, W).ox).toBe(320);
    expect(followPoint(z, Number.NaN, 0, 96, W, W)).toBe(z);
  });
  it('visibleWorld: зсув і розмір виду в px світу', () => {
    expect(visibleWorld(FULL_VIEW, W, W)).toEqual({ left: 0, top: 0, width: W, height: W });
    expect(visibleWorld({ s: 2.5, ox: 300, oy: 150 }, W, W)).toEqual({ left: 120, top: 60, width: 384, height: 384 });
  });
});

function ptrEv(type: string, x: number, y: number, o: { type?: string; buttons?: number; button?: number } = {}): MouseEvent {
  const e = new MouseEvent(type, { clientX: x, clientY: y, buttons: o.buttons ?? 1, button: o.button ?? 0, cancelable: true });
  Object.defineProperty(e, 'pointerType', { value: o.type ?? 'mouse' });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  return e;
}

describe('п41.5: перетягування мишею у збільшеному полі', () => {
  const zoomIn = (cv: HTMLCanvasElement): void => {
    for (let i = 0; i < 20; i++) cv.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, clientX: 250, clientY: 260, cancelable: true }));
  };
  it('лівою кнопкою — зсув виду (як палець), клік після перетягування скасовано', () => {
    const { cv, view } = setup();
    zoomIn(cv);
    const v0 = view();
    const clicks: number[] = [];
    cv.addEventListener('click', () => clicks.push(1));
    cv.dispatchEvent(ptrEv('pointerdown', 250, 260));
    cv.dispatchEvent(ptrEv('pointermove', 230, 250));
    // CSS px → px буфера ×2: палець ліворуч на 20 — поле ліворуч, зсув +40
    expect(view()).toEqual(panView(v0, -40, -20, W, W));
    cv.dispatchEvent(ptrEv('pointerup', 230, 250, { buttons: 0 }));
    const c = new MouseEvent('click', { cancelable: true });
    cv.dispatchEvent(c);
    expect(clicks).toEqual([]);
    expect(c.defaultPrevented).toBe(true);
    // наступний клік без перетягування — доходить
    cv.dispatchEvent(ptrEv('pointerdown', 230, 250));
    cv.dispatchEvent(ptrEv('pointerup', 230, 250, { buttons: 0 }));
    cv.dispatchEvent(new MouseEvent('click'));
    expect(clicks).toEqual([1]);
  });
  it('рух до TAP_SLOP — клік, без зсуву; без збільшення і дотиком — нічого', () => {
    const { cv, view, views } = setup();
    cv.dispatchEvent(ptrEv('pointerdown', 250, 260));
    cv.dispatchEvent(ptrEv('pointermove', 200, 200));
    expect(views).toEqual([]); // ×1: перетягування мишею немає
    zoomIn(cv);
    const v0 = view();
    cv.dispatchEvent(ptrEv('pointerdown', 250, 260));
    cv.dispatchEvent(ptrEv('pointermove', 250 + TAP_SLOP - 1, 260));
    expect(view()).toBe(v0);
    cv.dispatchEvent(ptrEv('pointerup', 250 + TAP_SLOP - 1, 260, { buttons: 0 }));
    cv.dispatchEvent(ptrEv('pointerdown', 250, 260, { type: 'touch' }));
    cv.dispatchEvent(ptrEv('pointermove', 150, 160, { type: 'touch' }));
    expect(view()).toBe(v0); // дотик веде touch*
    // права кнопка — без перетягування
    cv.dispatchEvent(ptrEv('pointerdown', 250, 260, { button: 2, buttons: 2 }));
    cv.dispatchEvent(ptrEv('pointermove', 150, 160, { buttons: 2 }));
    expect(view()).toBe(v0);
    // кнопку відпущено поза канвою (buttons: 0) — перетягування скінчено, вид без змін
    cv.dispatchEvent(ptrEv('pointerdown', 250, 260));
    cv.dispatchEvent(ptrEv('pointermove', 250, 260 + TAP_SLOP + 5));
    const v1 = view();
    expect(v1).not.toBe(v0);
    cv.dispatchEvent(ptrEv('pointermove', 100, 100, { buttons: 0 }));
    cv.dispatchEvent(ptrEv('pointermove', 50, 50));
    expect(view()).toBe(v1);
    // pointercancel після перетягування — наступний клік не поглинається
    cv.dispatchEvent(ptrEv('pointerdown', 250, 260));
    cv.dispatchEvent(ptrEv('pointermove', 250, 260 + TAP_SLOP + 5));
    cv.dispatchEvent(ptrEv('pointercancel', 250, 260 + TAP_SLOP + 5, { buttons: 0 }));
    const clicks: number[] = [];
    cv.addEventListener('click', () => clicks.push(1));
    cv.dispatchEvent(new MouseEvent('click'));
    expect(clicks).toEqual([1]);
  });
});

// Т.703 (ADR-0346): на весь екран буфер — вікно 1600 × 1000, мапа 960 × 960, панелі 100 px угорі й 120 px внизу
describe('Т.703: межі виду на весь екран', () => {
  const [VW, VH] = [1600, 1000];
  const lim: ViewLimits = {
    min: 780 / 960,
    start: 1600 / 960,
    max: 2.5,
    map: { width: 960, height: 960 },
    pad: { left: 0, top: 100, right: 0, bottom: 120 },
    corner: 50,
    sink: 0,
  };
  it('край мапи відсувається з-під панелей, далі — стоп', () => {
    const s = lim.start; // мапа — 1600 px
    expect(clampView({ s, ox: -500, oy: -500 }, VW, VH, lim)).toEqual({ s, ox: 0, oy: -100 });
    // палець — ще на 50: кут з-під «Усього поля»; вид сам не сходить нижче, а запас від пальця не відбирає
    const pulled = panView({ s, ox: 0, oy: 0 }, 0, 900, VW, VH, lim);
    expect(pulled).toEqual({ s, ox: 0, oy: -150 });
    expect(followPoint(pulled, 480, 100, 48, VW, VH, lim).oy).toBe(-150);
    expect(followPoint({ s, ox: 0, oy: 0 }, 480, 0, 96, VW, VH, lim).oy).toBe(-100);
    expect(centerView(s, 480, 0, VW, VH, lim).oy).toBe(-100);
    // «усе поле» палець не зсуває; трохи більше за нього — запас ще малий
    expect(panView(wholeView(VW, VH, lim), 0, 900, VW, VH, lim)).toEqual(wholeView(VW, VH, lim));
    expect(panView({ s: lim.min * 1.02, ox: 0, oy: 0 }, 0, 900, VW, VH, lim).oy).toBeCloseTo(-110);
    // кнопка накрила б кут — «усе поле» стоїть нижче за неї
    expect(wholeView(VW, VH, { ...lim, min: 730 / 960, sink: 50 }).oy).toBeCloseTo(-150);
    const small = { ...lim, map: { width: 960, height: 300 } }; // мапа нижча за вільне місце — посередині чи нижче кнопки
    expect(panView({ s: 1, ox: 0, oy: 900 }, 0, 0, VW, VH, small).oy).toBeCloseTo((-100 + 300 - 1000 + 120) / 2);
    expect(panView({ s: 2.5, ox: 0, oy: -900 }, 0, 0, VW, VH, small).oy).toBeCloseTo(-150);
    const low = clampView({ s, ox: 500, oy: 5000 }, VW, VH, lim);
    expect(low.ox).toBeCloseTo(0);
    expect(low.oy).toBeCloseTo(1600 - 1000 + 120); // низ мапи — над діями
  });
  it('«Усе поле» — уся мапа між панелями й посередині вікна; масштаб — у межах', () => {
    const v = wholeView(VW, VH, lim);
    expect(isZoomed(v, lim)).toBe(false);
    expect(v.oy).toBeCloseTo(-100); // верх мапи — під загоном
    expect(960 * v.s - v.oy).toBeCloseTo(1000 - 120); // низ — над діями
    expect(-v.ox).toBeCloseTo((1600 - 780) / 2);
    expect(clampView({ s: 9, ox: 0, oy: 0 }, VW, VH, lim).s).toBe(2.5);
    expect(clampView({ s: 0.1, ox: 0, oy: 0 }, VW, VH, lim).s).toBe(lim.min);
  });
  it('подвійний тап: «усе поле» ↔ масштаб початку', () => {
    const near = toggleZoom(wholeView(VW, VH, lim), 800, 500, VW, VH, lim);
    expect(near.s).toBe(lim.start);
    expect(toggleZoom(near, 800, 500, VW, VH, lim)).toEqual(wholeView(VW, VH, lim));
  });
  it('centerView: точка — посередині між панелями', () => {
    const v = centerView(2, 480, 480, VW, VH, lim);
    expect(480 * v.s - v.ox).toBeCloseTo(800);
    expect(480 * v.s - v.oy).toBeCloseTo((100 + 1000 - 120) / 2);
  });
  it('боєць і дія під панеллю — вид зсувається рівно з-під неї; видимий світ — без смуг панелей', () => {
    const v = centerView(2, 480, 480, VW, VH, lim); // oy = 470: клітинка y = 5 — 480…576 світу·2, на екрані 10…106
    expect(revealCell(v, { x: 10, y: 5 }, 48, VW, VH, lim).oy).toBeCloseTo((5 - 0.5) * 96 - 100);
    expect(followPoint(v, 480, 264, 96, VW, VH, lim).oy).toBeCloseTo((264 - 96) * 2 - 100);
    const seen = visibleWorld(v, VW, VH, lim);
    expect(seen.top).toBeCloseTo((v.oy + 100) / 2);
    expect(seen.height).toBeCloseTo((1000 - 220) / 2);
  });
  it('палець тягне поле без збільшення; у звичайному вигляді — ні', () => {
    for (const limits of [lim, undefined]) {
      const cv = document.createElement('canvas');
      cv.width = VW;
      cv.height = VH;
      cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 500 }) as DOMRect;
      let view = limits === undefined ? FULL_VIEW : centerView(lim.start, 480, 480, VW, VH, lim);
      const from = view;
      attachFieldZoom(cv, {
        active: () => true,
        view: () => view,
        limits: () => limits,
        setView: (v) => {
          view = v;
        },
        tapTapAt: () => false,
        now: () => 0,
      });
      cv.dispatchEvent(touchEv('touchstart', [[400, 250]]));
      cv.dispatchEvent(touchEv('touchmove', [[400, 220]]));
      cv.dispatchEvent(touchEv('touchmove', [[400, 200]]));
      cv.dispatchEvent(touchEv('touchend', [], [[400, 200]]));
      if (limits === undefined) expect(view).toBe(from);
      else expect(view.oy).toBeGreaterThan(from.oy);
    }
  });
});
