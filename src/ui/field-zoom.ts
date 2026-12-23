// п24.3 (ADR-0202, ADR-0200 п. 12): масштаб поля бою пальцем — лише шар відображення.
// Вид поля — масштаб s і зсув (ox, oy) у px буфера канви: точка світу w (px буфера при масштабі 1)
// показується в точці буфера b = w · s − o. Ядро бою, сід і результат дій від виду не залежать.
// Тут — чисті функції (перерахунок «дотик → клітинка», межі, щипок, подвійний тап) і слухач жестів.
import type { Vec2 } from '../core/combat';

export interface FieldView {
  s: number; // 1 — «усе поле»
  ox: number; // зсув у px буфера, 0 ≤ ox ≤ w · (s − 1)
  oy: number;
}

export const FULL_VIEW: FieldView = { s: 1, ox: 0, oy: 0 };
export const ZOOM_MAX = 2.5; // кандидат ADR-0200 п. 12: клітинка 17 → ≈ 43 CSS px на 390 px завширшки
export const TAP_SLOP = 8; // CSS px: зсув пальця, після якого дотик — уже не тап
export const DOUBLE_TAP_MS = 300; // два тапи до 300 мс і до TAP_SLOP один від одного — подвійний тап
// п32.3 (ADR-0263, правило 12): колесо миші й трекпад — множник масштабу exp(−deltaY · крок)
export const WHEEL_STEP = 0.002; // прокрутка колесом чи двома пальцями трекпада: 100 px — ×≈ 1,22
const WHEEL_PINCH_STEP = 0.01; // щипок трекпада (wheel з ctrlKey — Chrome, Firefox, Edge): дрібні deltaY

interface Size {
  width: number;
  height: number;
}
interface Rect extends Size {
  left: number;
  top: number;
}

// ADR-0346: межі виду, коли буфер канви — не мапа, а все вікно: масштаб «усього поля» і найбільший, масштаб подвійного
// тапу, розмір мапи (px світу) і смуги панелей з країв (px буфера) — край мапи відсувається з-під них.
export interface ViewLimits {
  min: number;
  max: number;
  start: number;
  map: Size;
  pad: { left: number; top: number; right: number; bottom: number };
  corner: number; // px буфера: палець тягне збільшене поле вниз ще на стільки — кут мапи виходить з-під «Усього поля»
  sink: number; // px буфера: на стільки нижче стоїть «усе поле», коли інакше кнопка накрила б кут мапи (0 — не накриває)
}
const NO_PAD = { left: 0, top: 0, right: 0, bottom: 0 };
const mapLimits = (w: number, h: number): ViewLimits => ({
  min: 1,
  max: ZOOM_MAX,
  start: ZOOM_MAX,
  map: { width: w, height: h },
  pad: NO_PAD,
  corner: 0,
  sink: 0,
});

export function isZoomed(v: FieldView, lim?: ViewLimits): boolean {
  return v.s > (lim?.min ?? 1);
}

// «усе поле»: у звичайному вигляді — мапа в розмір канви, на весь екран — уся мапа між панелями
export function wholeView(w: number, h: number, lim?: ViewLimits): FieldView {
  return lim === undefined ? FULL_VIEW : clampView({ s: lim.min, ox: 0, oy: 0 }, w, h, lim);
}

// межі: масштаб min…max, зсув — щоб поле не відставало від краю канви (на весь екран — від краю панелей); мапа, вужча
// за вільне місце, — посередині нього; slack — на скільки px верхній край може бути нижче панелей (лише за пальцем)
export function clampView(v: FieldView, w: number, h: number, lim: ViewLimits = mapLimits(w, h), slack = 0): FieldView {
  const s = Math.min(lim.max, Math.max(lim.min, Number.isFinite(v.s) ? v.s : lim.min));
  const clamp = (o: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Number.isFinite(o) ? o : 0));
  const range = (lo: number, hi: number): [number, number] => (lo > hi ? [(lo + hi) / 2, (lo + hi) / 2] : [lo, hi]);
  const { map, pad } = lim;
  const padTop = pad.top + (s > lim.min ? 0 : lim.sink);
  const [left, right] = range(0 - pad.left, map.width * s - w + pad.right);
  const [top, bottom] = range(0 - padTop, map.height * s - h + pad.bottom);
  return { s, ox: clamp(v.ox, left, right), oy: clamp(v.oy, Math.min(top, 0 - padTop - slack), bottom) };
}

// палець: від «усього поля» запас угорі росте разом із масштабом (+10 % — увесь), щоб щипок назад не смикав мапу
function fingerSlack(s: number, lim?: ViewLimits): number {
  if (lim === undefined) return 0;
  return lim.sink > 0 && s > lim.min ? lim.corner : lim.corner * Math.min(1, Math.max(0, (s / lim.min - 1) * 10));
}

// вид сам нижче не сходить, але й запас, який лишив палець, не відбирає
export function keptSlack(v: FieldView, lim?: ViewLimits): number {
  return lim === undefined ? 0 : Math.min(lim.corner, Math.max(0, 0 - lim.pad.top - v.oy));
}

// точка вікна (CSS px) → точка буфера канви (без виду)
function bufferPoint(cx: number, cy: number, rect: Rect, canvas: Size): { x: number; y: number } {
  return {
    x: ((cx - rect.left) / rect.width) * canvas.width,
    y: ((cy - rect.top) / rect.height) * canvas.height,
  };
}

// точка вікна (CSS px) → клітинка поля з урахуванням виду (cell — px буфера на клітинку при масштабі 1)
export function cellAt(cx: number, cy: number, rect: Rect, canvas: Size, v: FieldView, cell: number): Vec2 {
  const b = bufferPoint(cx, cy, rect, canvas);
  return { x: Math.floor((b.x + v.ox) / v.s / cell), y: Math.floor((b.y + v.oy) / v.s / cell) };
}

// новий масштаб s навколо точки буфера (bx, by): точка світу під нею лишається на місці
export function zoomAt(v: FieldView, s: number, bx: number, by: number, w: number, h: number, lim?: ViewLimits): FieldView {
  const wx = (bx + v.ox) / v.s;
  const wy = (by + v.oy) / v.s;
  return clampView({ s, ox: wx * s - bx, oy: wy * s - by }, w, h, lim);
}

// перетягування одним пальцем: зсув у px буфера (палець праворуч — поле праворуч)
export function panView(v: FieldView, dx: number, dy: number, w: number, h: number, lim?: ViewLimits): FieldView {
  return clampView({ s: v.s, ox: v.ox - dx, oy: v.oy - dy }, w, h, lim, fingerSlack(v.s, lim));
}

// щипок: вид на початку жесту v0, середина пальців тоді mid0 і зараз mid (px буфера), ratio — відстань зараз / тоді;
// точка світу під початковою серединою йде за пальцями — щипок і зсув двома пальцями разом
export function pinchView(
  v0: FieldView,
  mid0: { x: number; y: number },
  mid: { x: number; y: number },
  ratio: number,
  w: number,
  h: number,
  lim?: ViewLimits
): FieldView {
  const s = Math.min(lim?.max ?? ZOOM_MAX, Math.max(lim?.min ?? 1, v0.s * ratio));
  const wx = (mid0.x + v0.ox) / v0.s;
  const wy = (mid0.y + v0.oy) / v0.s;
  return clampView({ s, ox: wx * s - mid.x, oy: wy * s - mid.y }, w, h, lim, fingerSlack(s, lim));
}

// колесо: відношення масштабу для щипка (pinchView) за прокруткою; deltaMode 1 — рядки, 2 — сторінки
// (оцінка: рядок ≈ 16 px, сторінка ≈ 800 px — точне значення браузер не дає)
export function wheelRatio(deltaY: number, deltaMode: number, ctrl: boolean): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 800 : deltaY;
  if (!Number.isFinite(px)) return 1;
  return Math.exp(-px * (ctrl ? WHEEL_PINCH_STEP : WHEEL_STEP));
}

// подвійний тап: «усе поле ↔ ×ZOOM_MAX навколо точки тапу»; на весь екран — ↔ масштаб початку (мапа на все вікно)
export function toggleZoom(v: FieldView, bx: number, by: number, w: number, h: number, lim?: ViewLimits): FieldView {
  return isZoomed(v, lim) ? wholeView(w, h, lim) : zoomAt(v, lim?.start ?? ZOOM_MAX, bx, by, w, h, lim);
}

// вид, у якому точка світу (wx, wy) — посередині вільного місця між панелями (вхід у бій на весь екран, поворот)
export function centerView(s: number, wx: number, wy: number, w: number, h: number, lim: ViewLimits): FieldView {
  const { pad } = lim;
  return clampView({ s, ox: wx * s - (pad.left + w - pad.right) / 2, oy: wy * s - (pad.top + h - pad.bottom) / 2 }, w, h, lim);
}

// зсув, за якого відрізок [lo, hi] світу (px буфера) — у вільному місці канви між смугами панелей; зсув мінімальний
function fitSpan(o: number, lo: number, hi: number, size: number, before: number, after: number): number {
  if (lo < o + before) return lo - before;
  if (hi > o + size - after) return hi - size + after;
  return o;
}

// клітинка (у px буфера при масштабі 1: cell на клітинку) — у полі зору з запасом у пів клітинки;
// зсув мінімальний: клітинка вже видна — вид без змін
export function revealCell(v: FieldView, at: Vec2, cell: number, w: number, h: number, lim?: ViewLimits): FieldView {
  if (!isZoomed(v, lim)) return v;
  const pad = lim?.pad ?? NO_PAD;
  // краї клітинки з запасом пів клітинки в буфері світу
  const fit = (o: number, a: number, size: number, before: number, after: number): number =>
    fitSpan(o, (a - 0.5) * cell * v.s, (a + 1.5) * cell * v.s, size, before, after);
  return clampView(
    { s: v.s, ox: fit(v.ox, at.x, w, pad.left, pad.right), oy: fit(v.oy, at.y, h, pad.top, pad.bottom) },
    w,
    h,
    lim,
    keptSlack(v, lim)
  );
}

// п41.5 (ADR-0279, UX 2; 235 (д)): камера за своїм бійцем — точка світу (wx, wy; px буфера при масштабі 1,
// напр. центр бійця в кадрі анімації ходу) тримається в полі зору не ближче margin px світу до краю;
// зсув мінімальний, без збільшення вид не змінюється
export const FOLLOW_MARGIN_CELLS = 2; // запас у клітинках світу від краю виду: видно, куди йти далі
export function followPoint(v: FieldView, wx: number, wy: number, margin: number, w: number, h: number, lim?: ViewLimits): FieldView {
  if (!isZoomed(v, lim) || !Number.isFinite(wx) || !Number.isFinite(wy)) return v;
  const pad = lim?.pad ?? NO_PAD;
  const fit = (o: number, a: number, size: number, before: number, after: number): number => {
    const m = Math.min(margin * v.s, (size - before - after) / 2); // запас не більший за пів виду: точка завжди в полі зору
    return fitSpan(o, a * v.s - m, a * v.s + m, size, before, after);
  };
  return clampView(
    { s: v.s, ox: fit(v.ox, wx, w, pad.left, pad.right), oy: fit(v.oy, wy, h, pad.top, pad.bottom) },
    w,
    h,
    lim,
    keptSlack(v, lim)
  );
}

// п41.5 (ADR-0279, UX 3; 235 (а)): видима частина світу (px буфера при масштабі 1) — межі для плашок «N AP» і шансу
// (на весь екран — без смуг панелей)
export function visibleWorld(v: FieldView, w: number, h: number, lim?: ViewLimits): Rect {
  const p = lim?.pad ?? NO_PAD;
  return {
    left: (v.ox + p.left) / v.s,
    top: (v.oy + p.top) / v.s,
    width: (w - p.left - p.right) / v.s,
    height: (h - p.top - p.bottom) / v.s,
  };
}

// прямокутник клітинки в CSS px відносно лівого верхнього кута канви (k — CSS px на px буфера)
export function cellRectCss(v: FieldView, at: Vec2, cell: number, k: number): Rect {
  return {
    left: (at.x * cell * v.s - v.ox) * k,
    top: (at.y * cell * v.s - v.oy) * k,
    width: cell * v.s * k,
    height: cell * v.s * k,
  };
}

export interface TapMark {
  t: number; // мс
  x: number; // CSS px
  y: number;
}

export function isDoubleTap(prev: TapMark | null, cur: TapMark): boolean {
  if (prev === null) return false;
  return cur.t - prev.t <= DOUBLE_TAP_MS && Math.hypot(cur.x - prev.x, cur.y - prev.y) <= TAP_SLOP;
}

// Safari (iPadOS і macOS): щипок трекпада — подія gesturestart / gesturechange зі scale від початку жесту
interface GestureLike extends Event {
  scale?: number;
  clientX?: number;
  clientY?: number;
}

// Слухач жестів на канві поля. Тап без руху — браузер сам дає click (вибір, тап-тап — як на `main`);
// перетягування, щипок і подвійний тап, що масштабує, клік скасовують (`preventDefault` на `touchend`).
export interface FieldZoomDeps {
  active(): boolean; // бій на екрані (і в авто-бій, і після результату: жест міняє лише вид)
  view(): FieldView;
  limits?(): ViewLimits | undefined; // ADR-0346: бій на весь екран — свої межі; немає — мапа в розмір канви
  setView(v: FieldView): void; // і перемальовка
  // подвійний тап у цю точку вікна — дія тап-тапу (другий тап у клітинку з прев'ю ходу, цілі, гранати)?
  tapTapAt(cx: number, cy: number): boolean;
  now(): number;
}

interface Pt {
  id: number;
  x: number;
  y: number;
}

export function attachFieldZoom(cv: HTMLCanvasElement, deps: FieldZoomDeps): void {
  let mode: 'idle' | 'tap' | 'pan' | 'pinch' | 'gone' | 'void' = 'idle'; // gone — залишок щипка одним пальцем
  let start: Pt | null = null; // перший палець жесту
  let last: { x: number; y: number } | null = null;
  let lastTap: TapMark | null = null;
  let pinch0: { v: FieldView; d: number; mid: { x: number; y: number } } | null = null;
  let gesture0: { v: FieldView; mid: { x: number; y: number } } | null = null; // щипок трекпада Safari (gesture*)

  const lim = (): ViewLimits | undefined => deps.limits?.();
  // тягнути поле: збільшене; на весь екран — завжди (сторінка під ним не гортається)
  const pannable = (): boolean => lim() !== undefined || isZoomed(deps.view());
  const pts = (list: TouchList): Pt[] => Array.from(list, (t) => ({ id: t.identifier, x: t.clientX, y: t.clientY }));
  const buf = (x: number, y: number): { x: number; y: number } => bufferPoint(x, y, cv.getBoundingClientRect(), cv);
  const pinchStart = (a: Pt, b: Pt): void => {
    const m = buf((a.x + b.x) / 2, (a.y + b.y) / 2);
    pinch0 = { v: deps.view(), d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mid: m };
    mode = 'pinch';
    lastTap = null;
  };

  cv.addEventListener(
    'touchstart',
    (ev) => {
      if (!deps.active()) {
        mode = 'void';
        return;
      }
      gesture0 = null; // дотик веде щипок сам (touch*): gesture* Safari, що прийшов раніше, не множить масштаб удруге
      const p = pts(ev.touches);
      if (p.length >= 2) {
        pinchStart(p[0], p[1]);
        ev.preventDefault();
      } else if (mode === 'idle' || mode === 'void') {
        start = p[0];
        last = { x: p[0].x, y: p[0].y };
        mode = 'tap';
      }
    },
    { passive: false }
  );

  cv.addEventListener(
    'touchmove',
    (ev) => {
      if (mode === 'void' || mode === 'idle' || mode === 'gone') return;
      const p = pts(ev.touches);
      if (mode === 'pinch' && pinch0 !== null && p.length >= 2) {
        ev.preventDefault();
        const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        const mid = buf((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2);
        deps.setView(pinchView(pinch0.v, pinch0.mid, mid, d / pinch0.d, cv.width, cv.height, lim()));
        return;
      }
      if (start === null || last === null || p.length === 0) return;
      const f = p.find((q) => q.id === start!.id) ?? p[0];
      if (mode === 'tap' && Math.hypot(f.x - start.x, f.y - start.y) > TAP_SLOP) {
        // без збільшення палець на полі гортає сторінку, як на `main` (touch-action: pan-x pan-y)
        mode = pannable() ? 'pan' : 'void';
        lastTap = null;
      }
      if (mode === 'pan') {
        ev.preventDefault();
        const r = cv.getBoundingClientRect();
        const k = r.width > 0 ? cv.width / r.width : 1;
        deps.setView(panView(deps.view(), (f.x - last.x) * k, (f.y - last.y) * k, cv.width, cv.height, lim()));
      }
      last = { x: f.x, y: f.y };
    },
    { passive: false }
  );

  const end = (ev: TouchEvent): void => {
    if (ev.touches.length > 0) {
      // щипок став одним пальцем — далі не тап (палець, що лишився, не ходить і не гортає)
      if (mode === 'pinch') mode = 'gone';
      return;
    }
    const was = mode;
    mode = 'idle';
    pinch0 = null;
    if (was === 'pan' || was === 'pinch' || was === 'gone') {
      ev.preventDefault(); // жест — не тап: без кліку
      return;
    }
    if (was !== 'tap' || start === null || ev.type === 'touchcancel') return;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: список дотиків буває порожнім (тип TouchList цього не каже)
    const t = ev.changedTouches[0] ?? { clientX: start.x, clientY: start.y };
    const cur: TapMark = { t: deps.now(), x: t.clientX, y: t.clientY };
    if (isDoubleTap(lastTap, cur)) {
      lastTap = null; // пару тапів витрачено: третій швидкий тап — знову перший
      if (deps.tapTapAt(cur.x, cur.y)) return; // другий тап у клітинку тап-тапу — дія (клік), а не масштаб
      ev.preventDefault(); // другий тап масштабує — без кліку
      const b = buf(cur.x, cur.y);
      deps.setView(toggleZoom(deps.view(), b.x, b.y, cv.width, cv.height, lim()));
      return;
    }
    lastTap = cur;
  };
  cv.addEventListener('touchend', end, { passive: false });
  cv.addEventListener('touchcancel', end, { passive: false });

  // п32.3 (ADR-0263, правило 12): колесо миші й трекпад — та сама функція, що й щипок (pinchView),
  // навколо курсора. Без ctrlKey і без збільшення прокрутка, що не міняє вид (на себе на ×1), гортає сторінку;
  // з ctrlKey (щипок трекпада) браузер сторінку не масштабує.
  // п41.5 (ADR-0279, UX 1; 235 (б)): мишею і трекпадом (pointerType 'mouse') у збільшеному полі — перетягування
  // лівою кнопкою зсуває вид, як палець; рух до TAP_SLOP — звичайний клік, після перетягування клік скасовано
  let drag: { id: number; x: number; y: number; moved: boolean } | null = null;
  let swallowClick = false;
  cv.addEventListener('pointerdown', (ev) => {
    swallowClick = false; // клік завжди після свого pointerdown: прапор від перетягування без кліку не живе далі
    if (ev.pointerType !== 'mouse' || ev.button !== 0 || !deps.active() || !pannable()) return;
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: false };
  });
  cv.addEventListener('pointermove', (ev) => {
    if (drag === null || ev.pointerId !== drag.id) return;
    if ((ev.buttons & 1) === 0 || !deps.active()) {
      drag = null; // кнопку відпущено поза канвою чи бій закрито
      cv.style.cursor = '';
      return;
    }
    if (!drag.moved && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) <= TAP_SLOP) return;
    if (!drag.moved) {
      drag.moved = true;
      cv.style.cursor = 'grabbing';
      try {
        cv.setPointerCapture(ev.pointerId);
      } catch {
        // без захоплення — перетягування до краю канви
      }
    }
    const r = cv.getBoundingClientRect();
    const k = r.width > 0 ? cv.width / r.width : 1;
    deps.setView(panView(deps.view(), (ev.clientX - drag.x) * k, (ev.clientY - drag.y) * k, cv.width, cv.height, lim()));
    drag.x = ev.clientX;
    drag.y = ev.clientY;
  });
  const dragEnd = (ev: PointerEvent): void => {
    if (drag === null || ev.pointerId !== drag.id) return;
    swallowClick = drag.moved && ev.type === 'pointerup';
    drag = null;
    cv.style.cursor = '';
  };
  cv.addEventListener('pointerup', dragEnd);
  cv.addEventListener('pointercancel', dragEnd);
  // фаза захоплення: клік після перетягування не доходить до вибору, ходу й пострілу
  cv.addEventListener(
    'click',
    (ev) => {
      if (!swallowClick) return;
      swallowClick = false;
      ev.stopImmediatePropagation();
      ev.preventDefault();
    },
    true
  );

  cv.addEventListener(
    'wheel',
    (ev) => {
      if (!deps.active() || mode !== 'idle') return;
      if (ev.ctrlKey && gesture0 !== null) {
        ev.preventDefault(); // Safari вже веде щипок подіями gesture*: колесо не множить масштаб удруге
        return;
      }
      const v = deps.view();
      const b = buf(ev.clientX, ev.clientY);
      const next = pinchView(v, b, b, wheelRatio(ev.deltaY, ev.deltaMode, ev.ctrlKey), cv.width, cv.height, lim());
      const same = next.s === v.s && next.ox === v.ox && next.oy === v.oy;
      if (ev.ctrlKey || pannable() || !same) ev.preventDefault();
      if (!same) deps.setView(next);
    },
    { passive: false }
  );
  const gestureMid = (ev: GestureLike): { x: number; y: number } => {
    const r = cv.getBoundingClientRect();
    const x = Number.isFinite(ev.clientX) ? (ev.clientX as number) : r.left + r.width / 2;
    const y = Number.isFinite(ev.clientY) ? (ev.clientY as number) : r.top + r.height / 2;
    return buf(x, y);
  };
  cv.addEventListener('gesturestart', (e) => {
    const ev = e as GestureLike;
    // щипок пальцями на екрані вже веде touch* (mode ≠ idle) — gesture* лише для трекпада
    if (!deps.active() || mode !== 'idle') return;
    ev.preventDefault();
    gesture0 = { v: deps.view(), mid: gestureMid(ev) };
  });
  cv.addEventListener('gesturechange', (e) => {
    const ev = e as GestureLike;
    if (gesture0 === null) return;
    if (!deps.active() || mode !== 'idle') {
      gesture0 = null; // бій закрито посеред жесту або щипок пальцями (touch*)
      return;
    }
    ev.preventDefault();
    const scale = ev.scale ?? 1;
    if (!Number.isFinite(scale) || scale <= 0) return;
    deps.setView(pinchView(gesture0.v, gesture0.mid, gesture0.mid, scale, cv.width, cv.height, lim()));
  });
  cv.addEventListener('gestureend', (e) => {
    const ev = e as GestureLike;
    if (gesture0 === null) return;
    ev.preventDefault();
    gesture0 = null;
  });
}
