// @vitest-environment jsdom
// п85.2 (Т.811, ADR-0373): розпізнавач змаху — пороги, кут, край екрана, другий палець, утримання, скасування — без DOM
// і з підставленим часом; шар подій — поверхня, рух, картина з власним гортанням, «менше руху», збільшена сторінка,
// вилучена ціль, погашений `click`.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attachSwipe,
  createSwipe,
  SWIPE_DIST,
  SWIPE_EDGE,
  SWIPE_FLICK,
  SWIPE_HOLD_MS,
  SWIPE_SLOP,
  type SwipeDir,
  type SwipePoint,
  type SwipeSurface,
} from './swipe';

const at = (x: number, y: number, t: number, id = 1): SwipePoint => ({ id, x, y, t });
const OK = { first: true, ok: true, width: 400, size: 400 };

// палець іде від (200, 300) на (dx, dy) за ms рівними кроками; повертає крок відпускання
function stroke(dx: number, dy: number, ms: number, o: Partial<typeof OK> = {}, x0 = 200) {
  const s = createSwipe();
  s.down(at(x0, 300, 0), { ...OK, ...o });
  const steps = Array.from({ length: 8 }, (_, i) => s.move(at(x0 + (dx * (i + 1)) / 8, 300 + (dy * (i + 1)) / 8, (ms * (i + 1)) / 8)));
  return { steps, end: s.up(at(x0 + dx, 300 + dy, ms)) };
}

describe('п85.2: розпізнавач — поріг, кут, край, утримання', () => {
  it('числа ADR-0373 п. 9–12', () => {
    expect([SWIPE_DIST, SWIPE_FLICK, SWIPE_SLOP, SWIPE_EDGE, SWIPE_HOLD_MS]).toEqual([90, 24, 10, 24, 500]);
  });
  it('90 px — перемикає в обидва боки, 89 повільно — ні', () => {
    expect(stroke(-90, 0, 480).end).toEqual({ kind: 'commit', dx: -90 });
    expect(stroke(90, 0, 480).end).toEqual({ kind: 'commit', dx: 90 });
    expect(stroke(-89, 0, 480).end).toEqual({ kind: 'back', dx: -89 });
  });
  it('вузька картка: 28 % ширини, коли це менше за 90 px', () => {
    expect(stroke(-85, 0, 480, { size: 300 }).end.kind).toBe('commit');
    expect(stroke(-83, 0, 480, { size: 300 }).end.kind).toBe('back');
  });
  it('швидкий поштовх — від 24 px і 0,45 px/мс', () => {
    expect(stroke(-24, 0, 50).end.kind).toBe('commit'); // 0,48 px/мс
    expect(stroke(-23, 0, 40).end.kind).toBe('back');
    expect(stroke(-40, 0, 95).end.kind).toBe('back'); // 0,42 px/мс
  });
  it('поштовх назад не перемикає: швидкість має збігатися з боком змаху', () => {
    const s = createSwipe();
    s.down(at(300, 300, 0), OK);
    s.move(at(220, 300, 200));
    s.move(at(240, 300, 220));
    expect(s.up(at(260, 300, 240))).toEqual({ kind: 'back', dx: -40 });
  });
  it('палець спинився перед відпусканням — уже не поштовх', () => {
    const s = createSwipe();
    s.down(at(200, 300, 0), OK);
    s.move(at(160, 300, 40));
    expect(s.up(at(160, 300, 300))).toEqual({ kind: 'back', dx: -40 });
  });
  it('до 10 px — тап: жодного кроку', () => {
    const r = stroke(-9, 0, 60);
    expect(r.steps.every((x) => x.kind === 'none')).toBe(true);
    expect(r.end.kind).toBe('none');
    expect(stroke(-10, 0, 400).end.kind).toBe('back');
  });
  it('кут: 35° — змах, 40° і крутіше — ні', () => {
    const ang = (deg: number): string =>
      stroke(-130 * Math.cos((deg * Math.PI) / 180), 130 * Math.sin((deg * Math.PI) / 180), 300).end.kind;
    expect([0, 20, 35, 39].map(ang)).toEqual(['commit', 'commit', 'commit', 'commit']);
    expect([40, 45, 60, 90].map(ang)).toEqual(['none', 'none', 'none', 'none']);
  });
  it('рух, що почався вниз, змахом уже не стає; упізнаний змах вертикаль не спиняє', () => {
    const s = createSwipe();
    s.down(at(200, 300, 0), OK);
    expect(s.move(at(200, 312, 20)).kind).toBe('none');
    expect(s.move(at(60, 312, 60)).kind).toBe('none');
    expect(s.up(at(60, 312, 80)).kind).toBe('none');
    s.down(at(200, 300, 100), OK);
    s.move(at(180, 300, 120));
    expect(s.move(at(100, 420, 160))).toEqual({ kind: 'drag', dx: -100 });
  });
  it('смуги 24 px біля країв змаху не беруть', () => {
    expect(stroke(120, 0, 200, {}, 23).end.kind).toBe('none');
    expect(stroke(120, 0, 200, {}, 24).end.kind).toBe('commit');
    expect(stroke(-120, 0, 200, {}, 377).end.kind).toBe('none');
    expect(stroke(-120, 0, 200, {}, 376).end.kind).toBe('commit');
  });
  it('палець простояв понад 0,5 с — змаху немає; рівно 0,5 с — є', () => {
    const held = (t: number): string => {
      const s = createSwipe();
      s.down(at(200, 300, 0), OK);
      s.move(at(203, 300, t - 50));
      s.move(at(180, 300, t));
      return s.up(at(80, 300, t + 100)).kind;
    };
    expect(held(500)).toBe('commit');
    expect(held(501)).toBe('none');
  });
  it('другий палець скасовує змах, і жоден із двох його вже не починає', () => {
    const s = createSwipe();
    s.down(at(200, 300, 0), OK);
    s.move(at(150, 300, 50));
    expect(s.down(at(250, 400, 60, 2), { ...OK, first: false })).toEqual({ kind: 'back', dx: -50 });
    expect(s.move(at(80, 300, 80)).kind).toBe('none');
    expect(s.move(at(100, 400, 90, 2)).kind).toBe('none');
    expect(s.up(at(80, 300, 100)).kind).toBe('none');
  });
  it('недозволене місце — жодного кроку; рухи чужого пальця не рахуються', () => {
    expect(stroke(-120, 0, 200, { ok: false }).end.kind).toBe('none');
    const s = createSwipe();
    s.down(at(200, 300, 0), OK);
    expect(s.move(at(50, 300, 50, 7)).kind).toBe('none');
    expect(s.up(at(50, 300, 60, 7)).kind).toBe('none');
    expect(s.up(at(80, 300, 200)).kind).toBe('commit'); // останній рух міг не прийти — відстань із самого відпускання
  });
  it('скасування: впізнаний — назад, невпізнаний — нічого, чужий палець — нічого', () => {
    const s = createSwipe();
    s.down(at(200, 300, 0), OK);
    expect(s.cancel(1).kind).toBe('none');
    s.down(at(200, 300, 0), OK);
    s.move(at(100, 300, 50));
    expect(s.cancel(2).kind).toBe('none');
    expect(s.cancel(1)).toEqual({ kind: 'back', dx: -100 });
    expect(s.up(at(50, 300, 80)).kind).toBe('none');
  });
});

describe('п85.2: шар подій', () => {
  let log: string[] = [];
  let surface: SwipeSurface | null = null;
  let calm = false;
  let clicks: string[] = [];
  let now = 0;
  let frames: FrameRequestCallback[] = [];
  const viewport = Object.assign(new EventTarget(), { scale: 1 });

  const fire = (type: string, x: number, o: { y?: number; id?: number; target?: Element; mouse?: boolean } = {}): void => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: o.y ?? 300 });
    const id = o.id ?? 1;
    const init = { pointerId: id, pointerType: o.mouse === true ? 'mouse' : 'touch', isPrimary: id === 1, timeStamp: now };
    for (const [k, value] of Object.entries(init)) Object.defineProperty(e, k, { value });
    (o.target ?? document.getElementById('btn')!).dispatchEvent(e);
  };
  const tick = (ms: number): void => {
    now += ms;
    const run = frames;
    frames = [];
    for (const f of run) f(now);
  };
  const settle = (): void => {
    for (let i = 0; i < 30; i++) tick(16);
  };
  const swipeBy = (dx: number, target?: Element): void => {
    const o = target === undefined ? {} : { target };
    fire('pointerdown', 200, o);
    for (let i = 1; i <= 4; i++) {
      now += 20;
      fire('pointermove', 200 + (dx * i) / 4, o);
    }
    now += 5;
    fire('pointerup', 200 + dx, o);
  };
  const plain = (last = false): SwipeSurface => ({
    size: 400,
    go: (dir: SwipeDir) => (last ? null : () => log.push('go ' + dir)),
    stage: (dir: SwipeDir) => {
      log.push('stage ' + dir + (document.documentElement.classList.contains('swipe-run') ? '' : ' без класу'));
      return { width: 400, put: (d) => log.push('put ' + Math.round(d)), end: () => log.push('end') };
    },
  });
  const running = (): boolean => document.documentElement.classList.contains('swipe-run');

  beforeAll(() => {
    vi.stubGlobal('visualViewport', viewport);
    vi.stubGlobal('innerWidth', 400);
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    attachSwipe({ surface: () => surface, calm: () => calm });
    window.addEventListener('click', (ev) => clicks.push((ev.target as Element).id)); // спливання: погашений сюди не доходить
  });
  beforeEach(() => {
    document.body.innerHTML = '<button id="btn"></button>';
    log = [];
    clicks = [];
    frames = [];
    now += 1000;
    calm = false;
    surface = plain();
  });
  afterEach(() => {
    settle();
    expect(running(), 'клас руху знято').toBe(false);
  });

  it('змах ліворуч: сусідня їде за пальцем, після відпускання — на місце, і лише тоді перемикання', () => {
    swipeBy(-120);
    expect(log).toEqual(['stage 1', 'put -30', 'put -60', 'put -90', 'put -120', 'put -120']);
    expect(running()).toBe(true);
    log = [];
    settle();
    expect(log.at(-3)).toBe('put -400');
    expect(log.slice(-2)).toEqual(['end', 'go 1']);
  });
  it('праворуч — попередня; за крайньою — чверть руху й назад без перемикання', () => {
    swipeBy(120);
    settle();
    expect(log.at(-1)).toBe('go -1');
    log = [];
    surface = plain(true);
    swipeBy(-120);
    expect(log).toContain('put -30');
    expect(log).not.toContain('put -120');
    settle();
    expect(log.slice(-2)).toEqual(['put 0', 'end']);
  });
  it('палець перейшов на інший бік — попередню сусідню прибрано, показано другу', () => {
    fire('pointerdown', 200);
    now += 20;
    fire('pointermove', 160);
    now += 20;
    fire('pointermove', 250);
    expect(log).toEqual(['stage 1', 'put -40', 'end', 'stage -1', 'put 50']);
    now += 400;
    fire('pointerup', 250);
  });
  it('новий дотик завершує рух одразу: два змахи поспіль перемикають двічі', () => {
    swipeBy(-120);
    now += 10;
    swipeBy(-120);
    settle();
    expect(log.filter((x) => x === 'go 1')).toHaveLength(2);
    expect(log.indexOf('go 1')).toBeLessThan(log.lastIndexOf('stage 1'));
  });
  it('«менше руху»: нічого не їде, перемикання — одразу після відпускання', () => {
    calm = true;
    swipeBy(-120);
    expect(log).toEqual(['go 1']);
    expect(frames).toHaveLength(0);
  });
  it('картина з власним гортанням: спершу гортається вона, від краю — перемикання', () => {
    const pic = document.createElement('div');
    Object.defineProperties(pic, { scrollWidth: { value: 455 }, clientWidth: { value: 400 } });
    surface = { ...plain(), scroller: pic };
    swipeBy(-120);
    settle();
    expect(pic.scrollLeft).toBe(120); // jsdom межі прокрутки не тримає
    expect(log).toEqual([]);
    pic.scrollLeft = 55;
    swipeBy(-120);
    settle();
    expect(log.at(-1)).toBe('go 1');
    expect(pic.scrollLeft).toBe(55);
    log = [];
    swipeBy(120);
    settle();
    expect(log).toEqual([]);
    expect(pic.scrollLeft).toBe(-65);
  });
  it('`click` після змаху гаситься, `click()` самого змаху й тап — ні', () => {
    const b = document.getElementById('btn')!;
    calm = true;
    surface = { ...plain(), go: () => () => b.click() };
    swipeBy(-120);
    expect(clicks).toEqual(['btn']); // кнопку сусідньої вкладки натиснуто
    const real = (): boolean => b.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    b.click(); // код чи Enter одразу після змаху — не його `click`
    expect(clicks).toEqual(['btn', 'btn']);
    real(); // від того самого пальця
    expect(clicks).toEqual(['btn', 'btn']);
    fire('pointerdown', 200);
    fire('pointerup', 203);
    real();
    expect(clicks).toEqual(['btn', 'btn', 'btn']);
  });
  it('миша, поверхні немає, збільшена сторінка — змаху немає', () => {
    fire('pointerdown', 200, { mouse: true });
    now += 20;
    fire('pointermove', 80, { mouse: true });
    fire('pointerup', 80, { mouse: true });
    surface = null;
    swipeBy(-120);
    surface = plain();
    viewport.scale = 2;
    viewport.dispatchEvent(new Event('resize'));
    expect(document.body.classList.contains('page-zoomed')).toBe(true);
    swipeBy(-120);
    expect(log).toEqual([]);
    viewport.scale = 1;
    viewport.dispatchEvent(new Event('resize'));
    expect(document.body.classList.contains('page-zoomed')).toBe(false);
  });
  it('другий палець і `pointercancel` повертають панель', () => {
    fire('pointerdown', 200);
    now += 20;
    fire('pointermove', 100);
    fire('pointerdown', 300, { id: 2 });
    settle();
    expect(log.slice(-2)).toEqual(['put 0', 'end']);
    fire('pointermove', 20);
    fire('pointerup', 20);
    fire('pointerup', 300, { id: 2 });
    settle();
    fire('pointerdown', 200);
    now += 20;
    fire('pointermove', 60);
    fire('pointercancel', 60);
    settle();
    expect(log.slice(-2)).toEqual(['put 0', 'end']);
    expect(log.some((x) => x.startsWith('go'))).toBe(false);
  });
  it('відпускання не прийшло — наступний дотик починає новий змах', () => {
    fire('pointerdown', 200);
    now += 20;
    fire('pointermove', 100);
    swipeBy(-120);
    settle();
    expect(log.filter((x) => x === 'end')).toHaveLength(2);
    expect(log.at(-1)).toBe('go 1');
  });
  it('поворот пристрою посеред жесту й під час руху — без перемикання наступної й без залишків', () => {
    fire('pointerdown', 200);
    now += 20;
    fire('pointermove', 80);
    vi.stubGlobal('innerWidth', 800);
    window.dispatchEvent(new Event('resize'));
    expect(log.at(-1)).toBe('end');
    expect(running()).toBe(false);
    fire('pointerup', 80);
    vi.stubGlobal('innerWidth', 400);
    window.dispatchEvent(new Event('resize'));
    expect(log.some((x) => x.startsWith('go'))).toBe(false);
  });
  it('ціль під пальцем вилучено, коли рух завершився, — поверхню шукаємо за координатами', () => {
    const other = document.createElement('p');
    document.body.appendChild(other);
    document.elementFromPoint = () => other;
    surface = { ...plain(), go: () => () => document.getElementById('btn')?.remove() };
    swipeBy(-120);
    const btn = document.getElementById('btn')!;
    fire('pointerdown', 200, { target: btn }); // finish() вилучає кнопку до пошуку поверхні
    expect(btn.isConnected).toBe(false);
    now += 20;
    fire('pointermove', 80, { target: other });
    expect(log.filter((x) => x === 'stage 1')).toHaveLength(2);
    fire('pointerup', 80, { target: other });
  });
  it('впізнаний змах спиняє гортання браузера (`touchmove`), тап — ні', () => {
    const touch = (): boolean => document.body.dispatchEvent(new Event('touchmove', { bubbles: true, cancelable: true }));
    fire('pointerdown', 200);
    expect(touch()).toBe(true);
    now += 20;
    fire('pointermove', 100);
    expect(touch()).toBe(false);
    fire('pointerup', 100);
    expect(touch()).toBe(true);
  });
});
