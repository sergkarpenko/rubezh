// п85.2 (Т.811; ADR-0373): змах пальцем убік — розпізнавач (`createSwipe`, без DOM) і шар подій (`attachSwipe`). Що саме
// їде й куди веде змах, каже поверхня (`SwipeSurface`): вкладки геосцени — src/ui/geo-tabs.ts. Лише дотик: миша, тачпад і
// клавіатура — як на `main`. Рух униз і щипок лишаються браузерові (`touch-action`, src/styles/touch.css); на сторінці,
// збільшеній щипком, змахів немає — її стан тримає клас `page-zoomed` на `body`, який ставиться до дотику.

export const SWIPE_DIST = 90; // px: змах спрацьовує з такої відстані…
const PART = 0.28; // …або з цієї частки ширини картки чи екрана — що менше
export const SWIPE_FLICK = 24; // px: швидкий поштовх спрацьовує вже звідси
const SPEED = 0.45; // px/мс за останні SPEED_MS — швидкий поштовх
export const SWIPE_SLOP = 10; // px: ближче — це ще тап
const RATIO = 1.2; // |dx| > |dy| · 1,2 — рух не крутіший за ≈ 40° до горизонталі
export const SWIPE_EDGE = 24; // px від лівого й правого краю екрана: там «назад» і «вперед» браузера
export const SWIPE_HOLD_MS = 500; // палець, що простояв довше, змаху не починає
const SPEED_MS = 100;
const RUBBER = 0.25; // за крайньою вкладкою панель тягнеться на чверть руху пальця
const COMMIT_MS = 200; // довести сусідню панель на місце
const BACK_MS = 160; // повернути чинну
const CLICK_MS = 350; // справжній `click` після змаху приходить у цих межах

export interface SwipePoint {
  id: number;
  x: number;
  y: number;
  t: number; // мс
}

// none — жест ще не впізнано або він не змах; drag — упізнано, веде далі; commit / back — відпущено за порогом чи ні
// (скасований після впізнання — теж back)
export interface SwipeStep {
  kind: 'none' | 'drag' | 'commit' | 'back';
  dx: number;
}

export interface Swipe {
  // дотик; first — інших пальців на екрані немає; ok — з цього місця змах дозволено; width — ширина екрана, size —
  // картки, від якої рахується поріг
  down(p: SwipePoint, o: { first: boolean; ok: boolean; width: number; size: number }): SwipeStep;
  move(p: SwipePoint): SwipeStep;
  up(p: SwipePoint): SwipeStep;
  cancel(id?: number): SwipeStep; // без id — хай там який палець
}

const NONE: SwipeStep = { kind: 'none', dx: 0 };

export function createSwipe(): Swipe {
  let g: { start: SwipePoint; size: number; locked: boolean; dx: number; trail: SwipePoint[] } | null = null;

  function drop(): SwipeStep {
    const old = g;
    g = null;
    return old?.locked === true ? { kind: 'back', dx: old.dx } : NONE;
  }

  function move(p: SwipePoint): SwipeStep {
    if (g === null || p.id !== g.start.id) return NONE;
    const dx = p.x - g.start.x;
    const dy = p.y - g.start.y;
    if (!g.locked) {
      if (Math.hypot(dx, dy) < SWIPE_SLOP) return NONE;
      if (p.t - g.start.t > SWIPE_HOLD_MS || Math.abs(dx) <= Math.abs(dy) * RATIO) return drop();
      g.locked = true;
    }
    g.dx = dx;
    g.trail.push(p);
    while (g.trail.length > 2 && p.t - g.trail[0].t > SPEED_MS) g.trail.shift();
    return { kind: 'drag', dx };
  }

  return {
    down(p, o) {
      const old = drop(); // другий палець: щипок лишається щипком
      const atEdge = p.x < SWIPE_EDGE || p.x > o.width - SWIPE_EDGE;
      if (o.first && o.ok && !atEdge) g = { start: p, size: o.size, locked: false, dx: 0, trail: [p] };
      return old;
    },
    move,
    up(p) {
      if (p.id !== g?.start.id) return NONE;
      // браузер об'єднує рухи, і останній міг не прийти; а для пальця, що спинився, цей рух — без зсуву: вже не поштовх
      if (move(p).kind === 'none') {
        g = null;
        return NONE;
      }
      const { size, dx, trail } = g;
      const a = trail[0];
      const speed = p.t > a.t ? (p.x - a.x) / (p.t - a.t) : 0;
      g = null;
      const far = Math.abs(dx) >= Math.min(SWIPE_DIST, size * PART);
      const flick = Math.abs(dx) >= SWIPE_FLICK && Math.abs(speed) >= SPEED && speed > 0 === dx > 0;
      return { kind: far || flick ? 'commit' : 'back', dx };
    },
    cancel: (id) => (id === undefined || id === g?.start.id ? drop() : NONE),
  };
}

export type SwipeDir = 1 | -1; // 1 — змах ліворуч, до наступної; −1 — праворуч, до попередньої

// Те, що їде за пальцем: `put` зсуває чинне на d px (і сусіднє поруч), `end` повертає розмітку, якою вона була
export interface SwipeStage {
  width: number; // на стільки px зсувається чинне, коли сусіднє стало на його місце
  put(d: number): void;
  end(): void;
}

export interface SwipeSurface {
  size: number; // ширина, від якої рахується поріг
  scroller?: HTMLElement | null; // картина, що сама гортається вбік: змах спершу гортає її, від її краю — перемикає
  go(dir: SwipeDir): (() => void) | null; // перемкнути; null — далі нічого немає
  stage(dir: SwipeDir): SwipeStage; // викликається після впізнання, поки на `html` стоїть клас swipe-run
}

export interface SwipeDeps {
  surface(target: Element): SwipeSurface | null; // поверхня під пальцем; null — змаху тут немає
  calm(): boolean; // системне «менше руху»: нічого не їде
}

// Рух кадрами; finish — одразу до кінця: новий дотик не чекає
interface Run {
  finish(): void;
}
function run(ms: number, put: (k: number) => void, done: () => void): Run {
  const t0 = performance.now();
  let over = false;
  const finish = (): void => {
    if (over) return;
    over = true;
    done();
  };
  const frame = (): void => {
    if (over) return;
    const k = Math.min(1, (performance.now() - t0) / ms);
    put(1 - (1 - k) ** 3);
    if (k >= 1) finish();
    else requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return { finish };
}

export function attachSwipe(deps: SwipeDeps): void {
  const swipe = createSwipe();
  const root = document.documentElement;
  let surface: SwipeSurface | null = null;
  let side: { dir: SwipeDir; go: (() => void) | null; stage: SwipeStage | null } | null = null;
  let pan: { el: HTMLElement; left: number } | null = null;
  let moving: Run | null = null;
  let locked = false;
  let eatUntil = 0;
  let own = false; // `click()`, яким змах натискає кнопку сам

  const zoomed = (): boolean => (window.visualViewport?.scale ?? 1) > 1.01;
  const syncZoom = (): void => void document.body.classList.toggle('page-zoomed', zoomed());
  syncZoom();
  window.visualViewport?.addEventListener('resize', syncZoom);

  function lock(dx: number): void {
    locked = true;
    const el = surface!.scroller ?? null;
    const room = el === null ? 0 : dx < 0 ? el.scrollWidth - el.clientWidth - el.scrollLeft : el.scrollLeft;
    pan = el !== null && room > 1 ? { el, left: el.scrollLeft } : null;
  }

  function drag(dx: number): void {
    if (pan !== null) {
      pan.el.scrollLeft = pan.left - dx;
      return;
    }
    const dir: SwipeDir = dx === 0 ? (side?.dir ?? 1) : dx < 0 ? 1 : -1;
    if (side?.dir !== dir) {
      side?.stage?.end();
      side = { dir, go: surface!.go(dir), stage: null };
      if (!deps.calm()) {
        root.classList.add('swipe-run');
        side.stage = surface!.stage(dir);
      }
    }
    side.stage?.put(side.go === null ? dx * RUBBER : dx);
  }

  function release(dx: number, commit: boolean): void {
    const s = side;
    locked = false;
    side = null;
    pan = null;
    if (s === null) return;
    const { dir, stage } = s;
    const go = commit ? s.go : null;
    const done = (): void => {
      moving = null;
      stage?.end();
      root.classList.remove('swipe-run');
      own = true;
      try {
        go?.();
      } finally {
        own = false;
      }
    };
    if (stage === null) return done();
    const from = s.go === null ? dx * RUBBER : dx;
    const to = go === null ? 0 : -dir * stage.width;
    moving = run(go === null ? BACK_MS : COMMIT_MS, (k) => stage.put(from + (to - from) * k), done);
  }

  function apply(step: SwipeStep): void {
    if (step.kind === 'none') return;
    if (!locked) lock(step.dx);
    drag(step.dx);
    if (step.kind === 'commit' || step.kind === 'back') release(step.dx, step.kind === 'commit');
  }

  const point = (ev: PointerEvent): SwipePoint => ({ id: ev.pointerId, x: ev.clientX, y: ev.clientY, t: ev.timeStamp });
  const on = (type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', f: (ev: PointerEvent) => void): void =>
    window.addEventListener(type, (ev) => ev.pointerType === 'touch' && f(ev), true); // window: ціль під пальцем можуть перемалювати

  on('pointerdown', (ev) => {
    if (ev.isPrimary) apply(swipe.cancel()); // відпускання попереднього пальця могло не прийти
    eatUntil = 0;
    moving?.finish();
    // finish() міг перемалювати вікно — тоді ціль уже поза документом, і поверхню шукаємо за координатами
    const at = ev.target instanceof Element && ev.target.isConnected ? ev.target : document.elementFromPoint(ev.clientX, ev.clientY);
    const next = zoomed() || at === null || !ev.isPrimary ? null : deps.surface(at);
    apply(swipe.down(point(ev), { first: ev.isPrimary, ok: next !== null, width: window.innerWidth, size: next?.size ?? 0 }));
    surface = next;
  });
  on('pointermove', (ev) => apply(swipe.move(point(ev))));
  on('pointerup', (ev) => {
    const step = swipe.up(point(ev));
    if (step.kind !== 'none') eatUntil = performance.now() + CLICK_MS;
    apply(step);
  });
  on('pointercancel', (ev) => apply(swipe.cancel(ev.pointerId)));
  // поворот пристрою посеред жесту: місця панелей уже інші
  let width = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    apply(swipe.cancel());
    moving?.finish();
  });
  // ADR-0373 п. 22: Safari попри `touch-action` може забрати впізнаний жест собі (WebKit 232545, 203335)
  document.addEventListener('touchmove', (ev) => locked && ev.cancelable && ev.preventDefault(), { passive: false });
  // кнопки, на якій почався змах, він не натискає
  window.addEventListener(
    'click',
    (ev) => {
      if (own || performance.now() >= eatUntil) return;
      eatUntil = 0;
      ev.preventDefault();
      ev.stopPropagation();
    },
    true
  );
}
