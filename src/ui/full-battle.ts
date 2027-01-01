// Т.703 (ADR-0346): бій на весь екран — поле на все вікно, загін угорі, дії внизу. Тут — чи ввімкнено (вибір гравця,
// окремо для низького альбому: там бій відкривається так одразу, #1184; у малому портреті телефона — теж одразу,
// ADR-0365 п. 12), буфер канви під вікно й межі виду поля між
// панелями. Вигляд — `src/styles/battle-full.css` (клас `battle-full` на body), вид і жести — `field-zoom.ts`.
// Лише шар відображення: ядро, сід і сейв від режиму не залежать.

import type { GameState, Vec2 } from '../core/combat';
import { el } from './dom';
import { centerView, clampView, isZoomed, keptSlack, wholeView, type FieldView, type ViewLimits } from './field-zoom';
import { BCELL } from './grid';
import { t } from './i18n';

// телефон боком і низькі вікна — той самий медіазапит, що блок альбому в battle-phone.css (міняти разом)
export const LOW_QUERY = '(max-height: 480px) and (orientation: landscape)';
// ADR-0365 п. 12: малий портрет телефона — плитки дій у звичайному вигляді за краєм вікна
export const SMALL_QUERY = '(pointer: coarse) and (orientation: portrait) and (max-width: 479px) and (max-height: 830px)';
export const PORTRAIT_QUERY = '(orientation: portrait)';
const KEY = 'rubezh.settings.fullBattle'; // '1' / '0' поза сейвом; у низькому альбомі — свій ключ із «Low»
const GAP = 6; // px між панелями і краєм мапи
const DENSITY_MAX = 2; // px буфера на CSS px: малюнки — 48–96 px на клітинку, більша щільність лише повільніша
const CORNER = 56; // px: кнопка «Усе поле» 44 із проміжками — на стільки нижче сходить верхній край збільшеної мапи
const START_MAX = 1.5; // найбільший масштаб — не менший за 1,5 масштабу початку (телефон боком: 48 → 72 px)

export interface FullBattle {
  on(): boolean;
  sync(inBattle: boolean): void; // клас на body, напис і місце кнопки
}

export function createFullBattle(deps: { onChange(): void; say(text: string): void }): FullBattle {
  const query = (q: string): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia(q) : null);
  // порядок важить: слухачі спрацьовують за порядком створення — поворот спершу оновлює small, тоді малює низький альбом
  const portrait = query(PORTRAIT_QUERY);
  const media = query(LOW_QUERY);
  const smallNow = (): boolean => query(SMALL_QUERY)?.matches ?? false;
  // малий портрет — на початку бою й після повороту: панелі браузера посеред бою міняють висоту вікна, а не вигляд
  let small = false;
  let started = false;
  const btn = el<HTMLButtonElement>('btn-bfull');
  const home = btn.parentElement!;
  const low = (): boolean => media?.matches ?? false;
  const key = (): string => KEY + (low() ? 'Low' : '');
  const session: Record<string, boolean> = {}; // сховища немає (приватний режим) — вибір до перезавантаження
  const on = (): boolean => {
    try {
      const v = localStorage.getItem(key());
      if (v !== null) return v === '1';
    } catch {
      // сховище недоступне
    }
    return session[key()] ?? (low() || small);
  };
  btn.onclick = () => {
    const next = !on();
    session[key()] = next;
    try {
      localStorage.setItem(key(), next ? '1' : '0');
    } catch {
      // сховище недоступне
    }
    deps.onChange();
  };
  // телефон: плитки без підписів — причину вимкненої (ADR-0066 п. 4) каже тап по ній: вона дотику не ловить, ловить смуга
  const bar = el('btoolbar');
  bar.addEventListener('click', (ev) => {
    if (ev.target !== bar) return;
    const tile = [...bar.querySelectorAll('button')].find((b) => {
      const r = b.getBoundingClientRect();
      return ev.clientX >= r.left && ev.clientX < r.right && ev.clientY >= r.top && ev.clientY < r.bottom;
    });
    // ADR-0381 п. 20: плитку бійця в «Борсука» сховано, крізь її місце видно поле — тап і йде в поле
    if (tile !== undefined && getComputedStyle(tile).visibility === 'hidden') {
      el('battle').dispatchEvent(new MouseEvent('click', { clientX: ev.clientX, clientY: ev.clientY }));
      return;
    }
    const why = tile?.querySelector('.tb-why')?.textContent;
    if (tile?.disabled && why && !el<HTMLButtonElement>('btn-end').disabled) deps.say(`${tile.getAttribute('aria-label')}: ${why}`);
  });
  /* eslint-disable @typescript-eslint/no-unnecessary-condition -- старий Safari (iOS < 14) не має addEventListener у MediaQueryList */
  portrait?.addEventListener?.('change', () => {
    if (small === smallNow()) return;
    small = !small;
    deps.onChange();
  });
  media?.addEventListener?.('change', () => deps.onChange());
  /* eslint-enable @typescript-eslint/no-unnecessary-condition */
  return {
    on,
    sync: (inBattle) => {
      if (inBattle && !started) small = smallNow();
      started = inBattle;
      const full = inBattle && on();
      document.body.classList.toggle('battle-full', full);
      const name = t(full ? 'shell.fullOff' : 'shell.fullOn');
      btn.title = name;
      btn.setAttribute('aria-label', name);
      // звичайний вигляд низького альбому: стрічка бою — колонка до 105 px (#1158), місце є лише між плитками дій
      const place = inBattle && !full && low() ? bar : home;
      if (btn.parentElement === place) return;
      const focused = document.activeElement === btn;
      place.append(btn);
      if (focused) btn.focus({ preventScroll: true });
    },
  };
}

// межі виду для вікна w × h CSS px: «усе поле» — уся мапа між панелями, початок — мапа на все вікно
export function fullLimits(w: number, h: number, density: number, map: ViewLimits['map'], pad: ViewLimits['pad']): ViewLimits {
  const p = { left: pad.left * density, top: pad.top * density, right: pad.right * density, bottom: pad.bottom * density };
  const [fw, fh] = [w * density - p.left - p.right, h * density - p.top - p.bottom]; // вільне місце
  const corner = CORNER * density;
  const fit = Math.min(fw / map.width, fh / map.height);
  // «Усе поле» на майже квадратному вільному місці (iPad 768 × 1024): кнопка накрила б кут мапи — мапа стає під нею
  const sink = fw - map.width * fit < 2 * corner && fh - map.height * fit < 2 * corner ? corner : 0;
  const min = Math.max(0.05, Math.min(fit, (fh - sink) / map.height));
  const start = Math.max(min, (w * density) / map.width, (h * density) / map.height);
  return { min, start, max: Math.max(min * 2.5, start * START_MAX), map, pad: p, corner, sink };
}

// смуги панелей від країв поля, CSS px: угорі — стрічка бою й загін, унизу — дії, з боків — виріз телефона
function panelPads(cv: HTMLCanvasElement): ViewLimits['pad'] {
  const top = [...document.querySelectorAll<HTMLElement>('#bctx > *, #bsquad')].map((e) => e.offsetTop + e.offsetHeight);
  const bar = el('btoolbar');
  const css = getComputedStyle(el('battle-panel'));
  return {
    left: parseFloat(css.paddingLeft) || 0,
    right: parseFloat(css.paddingRight) || 0,
    top: Math.max(0, ...top) + GAP,
    bottom: bar.offsetHeight > 0 ? cv.clientHeight - bar.offsetTop + GAP : 0,
  };
}

export interface FullField {
  view: FieldView;
  limits?: ViewLimits; // бій на весь екран; немає — звичайний вигляд
  mission: { state: GameState } | null;
  selectedId: string | null;
}

// Буфер канви й межі виду під вікно. Новий бій чи вхід у режим — початок посередині загону (вибраного бійця); поворот
// вікна — та сама точка посередині; змінились лише панелі — вид на місці. false — режиму немає (чи канву сховано).
export function fitFullBattle(cv: HTMLCanvasElement, ui: FullField): boolean {
  const st = ui.mission?.state;
  if (st === undefined || cv.clientWidth === 0 || !document.body.classList.contains('battle-full')) return false;
  const density = Math.min(DENSITY_MAX, Math.max(1, window.devicePixelRatio || 1));
  const [w, h] = [Math.round(cv.clientWidth * density), Math.round(cv.clientHeight * density)];
  const pad = panelPads(cv);
  const map = { width: st.map.width * BCELL, height: st.map.height * BCELL };
  const next = fullLimits(cv.clientWidth, cv.clientHeight, density, map, pad);
  const old = ui.limits;
  const same = cv.width === w && cv.height === h;
  if (same && old !== undefined && JSON.stringify(old) === JSON.stringify(next)) return true;
  document.body.style.setProperty('--bf-top', pad.top + 'px');
  document.body.style.setProperty('--bf-bottom', pad.bottom + 'px');
  if (old === undefined) {
    const at = startPoint(st, ui.selectedId);
    ui.view = centerView(next.start, at.x, at.y, w, h, next);
  } else if (!isZoomed(ui.view, old)) ui.view = wholeView(w, h, next);
  else if (same) ui.view = clampView(ui.view, w, h, next, keptSlack(ui.view, old));
  else {
    const v = ui.view;
    const x = (v.ox + (old.pad.left + cv.width - old.pad.right) / 2) / v.s;
    const y = (v.oy + (old.pad.top + cv.height - old.pad.bottom) / 2) / v.s;
    ui.view = centerView((v.s / old.start) * next.start, x, y, w, h, next);
  }
  if (!same) {
    cv.width = w;
    cv.height = h;
  }
  ui.limits = next;
  return true;
}

// кнопка «Усе поле»: уся мапа; на весь екран вдруге — назад до масштабу початку навколо загону
export function toggleWhole(cv: HTMLCanvasElement, ui: FullField): void {
  const { limits, mission } = ui;
  if (limits !== undefined && mission !== null && !isZoomed(ui.view, limits)) {
    const at = startPoint(mission.state, ui.selectedId);
    ui.view = centerView(limits.start, at.x, at.y, cv.width, cv.height, limits);
  } else ui.view = wholeView(cv.width, cv.height, limits);
}

function startPoint(st: GameState, selectedId: string | null): Vec2 {
  const own = st.units.filter((u) => u.side === 'player' && u.alive && (u.turret !== true || u.robot));
  const at = own.filter((u) => u.id === selectedId);
  const of = at.length > 0 ? at : own;
  const mid = (k: 'x' | 'y'): number => (of.reduce((sum, u) => sum + u.pos[k] + 0.5, 0) / Math.max(1, of.length)) * BCELL;
  return { x: mid('x'), y: mid('y') };
}

// Вільне місце поля в CSS px контейнера бою: уся канва, на весь екран — між панелями (меню на ворогові, репліки, смуга
// ходу демонів, результат, «Усе поле»)
export function openField(cv: HTMLCanvasElement, limits?: ViewLimits): { left: number; top: number; width: number; height: number } {
  const box = { left: cv.offsetLeft, top: cv.offsetTop, width: cv.clientWidth, height: cv.clientHeight };
  if (limits === undefined) return box;
  const { pad } = limits;
  const k = cv.clientWidth / cv.width;
  return {
    left: box.left + pad.left * k,
    top: box.top + pad.top * k,
    width: box.width - (pad.left + pad.right) * k,
    height: box.height - (pad.top + pad.bottom) * k,
  };
}
