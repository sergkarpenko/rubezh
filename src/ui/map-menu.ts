// п42.4 (Т.420; ADR-0281, рішення власника Д-Б): дії тапом по об'єктах геосцени. Тап по зонду, інциденту («Обряд» і
// «Штурм району» — теж) чи ангару відкриває біля нього меню з тими самими кнопками, що в рядку «Операцій»; рядок
// «Операцій» лишається (шлях без мапи, критерій 6 плану). Меню — копія рядка панелі «Операції» (src/ui/operations-panel.ts):
// той самий текст, ті самі кнопки з тим самим станом і підказкою «чому»; кнопка меню натискає кнопку рядка — перевірки й
// дії ті самі, ядро не змінюється. Ангар — кнопки перехоплення його перехоплювачами («✦ Перехопити», «✦ N» чи «✦✦ Ланкою»
// рядків зондів у повітрі); дій немає — тап іде до картки району (п42.3). Зона влучання — клітинка об'єкта або 22 px CSS від
// її центру (дотик 44 px, ADR-0200); кілька — найближчий. Місце — як у картки району: біля точки тапу на ПК і iPad,
// знизу на телефоні (placeFloat, src/ui/region-card.ts). Тап по тому самому об'єкту, поза меню й мапою, Escape — закрити.

import { detectedProbes } from '../core/geo';
import { hangarPos } from '../core/intercept';
import type { RegionId } from '../core/regions';
import type { Party } from '../core/save';
import type { Vec2 } from '../core/combat';
import { GCELL } from './grid';
import { t } from './i18n';
import { SHEET, closeRegionCard, placeFloat } from './region-card';

export type MapObjectKind = 'incident' | 'rite' | 'storm' | 'probe' | 'hangar';

export interface MapObject {
  kind: MapObjectKind;
  /** id інциденту чи зонда; ангар — район */
  key: string;
  pos: Vec2;
}

/**
 * Об'єкти геосцени, що мають рядок «Операцій», у порядку переваги на рівній відстані — верхній шар малювання першим
 * (аудит PR #798): зонди поверх інцидентів (panels.ts — шар інцидентів під зондами), ангар — найнижче.
 */
function mapObjects(party: Party): MapObject[] {
  const out: MapObject[] = [];
  for (const u of detectedProbes(party.geo)) out.push({ kind: 'probe', key: u.id, pos: u.pos });
  for (const inc of party.campaign.incidents.list) out.push({ kind: 'incident', key: inc.id, pos: inc.pos });
  const rite = party.campaign.betrayal?.rite;
  if (rite !== undefined) out.push({ kind: 'rite', key: 'rite', pos: rite.pos });
  const storm = party.campaign.siege?.storm;
  if (storm !== undefined) out.push({ kind: 'storm', key: 'storm', pos: storm.pos });
  const seen = new Set<RegionId>();
  for (const f of party.intercept.fighters) {
    if (seen.has(f.region)) continue;
    seen.add(f.region);
    out.push({ kind: 'hangar', key: f.region, pos: hangarPos(f.region, party.geo) });
  }
  return out;
}

/** Зона влучання навколо центру клітинки об'єкта, px CSS (дотик 44 px — ADR-0200). */
export const HIT_RADIUS = 22;

/** Найближчий об'єкт під точкою вікна: у клітинці об'єкта або до HIT_RADIUS px CSS від її центру; немає — null. */
export function objectAtPoint(
  party: Party,
  cx: number,
  cy: number,
  rect: { left: number; top: number; width: number; height: number },
  canvas: { width: number; height: number }
): MapObject | null {
  const sx = rect.width / canvas.width;
  const sy = rect.height / canvas.height;
  const px = (cx - rect.left) / sx;
  const py = (cy - rect.top) / sy;
  let best: MapObject | null = null;
  let bestD = Infinity;
  for (const o of mapObjects(party)) {
    const inCell = Math.floor(px / GCELL) === o.pos.x && Math.floor(py / GCELL) === o.pos.y;
    const d = Math.hypot((px - (o.pos.x + 0.5) * GCELL) * sx, (py - (o.pos.y + 0.5) * GCELL) * sy);
    if (!inCell && d > HIT_RADIUS) continue;
    if (d < bestD) {
      best = o;
      bestD = d;
    }
  }
  return best;
}

// id рядка «Операцій» об'єкта (operations-panel.ts)
function rowId(o: MapObject): string | null {
  if (o.kind === 'incident') return 'incident-' + o.key;
  if (o.kind === 'rite') return 'op-rite';
  if (o.kind === 'storm') return 'op-storm';
  if (o.kind === 'probe') return 'op-probe-' + o.key;
  return null;
}

// Ангар: id кнопок перехоплення його перехоплювачами в рядках зондів у повітрі — «✦ N» (два й більше перехоплювачі) чи
// «✦ Перехопити» (один — він і є найближчий); «✦✦ Ланкою» — коли ланка цього ангара (#1141, ADR-0332)
function hangarButtons(party: Party, region: string, row: Element): string[] {
  const own = party.intercept.fighters.filter((f) => f.region === region);
  const ids: string[] = [];
  for (const b of row.querySelectorAll<HTMLButtonElement>('button[id]')) {
    if (b.id.startsWith('btn-chase-') && own.some((f) => b.id.startsWith('btn-chase-' + f.id + '-'))) ids.push(b.id);
    else if (b.id.startsWith('btn-wing-') && b.dataset.region === region) ids.push(b.id);
    else if (b.id.startsWith('btn-intercept-') && party.intercept.fighters.length === 1 && own.length === 1) ids.push(b.id);
  }
  return ids;
}

/** Копія рядка «Операцій» для меню: без id рядка, кнопки — з id «mm-…» і натискають кнопку рядка; keep — лише ці кнопки. */
function cloneRow(row: HTMLElement, keep: string[] | null, onAct: () => void): HTMLElement {
  const copy = row.cloneNode(true) as HTMLElement;
  copy.removeAttribute('id');
  for (const b of copy.querySelectorAll<HTMLButtonElement>('button')) {
    const orig = b.id;
    if (keep !== null && !keep.includes(orig)) {
      if (b.nextElementSibling?.classList.contains('btn-why')) b.nextElementSibling.remove();
      b.remove();
      continue;
    }
    b.id = orig === '' ? '' : 'mm-' + orig;
    b.onclick = () => {
      const target = document.getElementById(orig) as HTMLButtonElement | null;
      onAct();
      if (target !== null && !target.disabled) target.click();
    };
  }
  return copy;
}

/** Рядки меню об'єкта з поточної панелі «Операції»; дій і рядка немає — порожньо. */
function menuRows(party: Party, o: MapObject, onAct: () => void): HTMLElement[] {
  const id = rowId(o);
  if (id !== null) {
    const row = document.getElementById(id);
    return row === null ? [] : [cloneRow(row, null, onAct)];
  }
  const out: HTMLElement[] = [];
  for (const row of document.querySelectorAll<HTMLElement>('#ops .op.op-air')) {
    const keep = hangarButtons(party, o.key, row);
    if (keep.length > 0) out.push(cloneRow(row, keep, onAct));
  }
  // п59.4 (ADR-0314 п. 16): є дії перехоплення — під ними кнопка «Ангар» (картки машин цього ангара)
  if (out.length > 0 && goHangar !== null) {
    const go = goHangar;
    const b = document.createElement('button');
    b.id = 'mm-hangar';
    b.className = 'mm-hangar';
    b.textContent = t('shell.hangar');
    b.onclick = () => {
      closeMapMenu();
      go(o.key as RegionId);
    };
    out.push(b);
  }
  return out;
}

let open: MapObject | null = null;
let goHangar: ((region: RegionId) => void) | null = null; // п59.4: «Ангар» з меню ангара (initMapMenu)
let anchor = { x: 0, y: 0 };

export function mapMenuOpen(): MapObject | null {
  return open;
}

export function closeMapMenu(): void {
  open = null;
  const m = document.getElementById('map-menu');
  if (m === null) return;
  m.classList.add('hidden');
  m.replaceChildren();
  delete m.dataset.html;
}

/**
 * Тап по об'єкту: відкрити меню біля точки (px CSS від #geo-stage); той самий об'єкт — закрити. Повертає false, коли в
 * об'єкта немає рядка «Операцій» (ангар без дій) — тоді тап по вузлу відкриває картину бази, по іншому ангару — «Ангар»
 * (п59.4, ADR-0314 п. 16; до п59.4 — картка району).
 */
export function openMapMenu(party: Party, o: MapObject, at: { x: number; y: number }): boolean {
  if (open !== null && open.kind === o.kind && open.key === o.key) {
    closeMapMenu();
    return true;
  }
  if (menuRows(party, o, () => undefined).length === 0) return false;
  closeRegionCard();
  open = o;
  anchor = at;
  renderMapMenu(party);
  return true;
}

/** Перемалювати відкрите меню з панелі «Операції» (після renderAll — renderOperations уже був); рядка немає — закрити. */
export function renderMapMenu(party: Party | null): void {
  const m = document.getElementById('map-menu');
  if (m === null || open === null) return;
  const cv = document.getElementById('geo');
  const hidden = cv !== null && typeof cv.checkVisibility === 'function' && !cv.checkVisibility();
  const rows = party === null || hidden ? [] : menuRows(party, open, closeMapMenu);
  if (rows.length === 0) {
    closeMapMenu();
    return;
  }
  const name = rows[0].querySelector('.op-text b');
  if (name !== null) name.id = 'map-menu-name';
  // аудит PR #798: та сама розмітка — не міняти вузли (aria-live не перечитує меню на кожен тік, фокус кнопки лишається);
  // обробники кнопок шукають кнопку рядка за id під час натискання — старі вузли так само чинні
  const html = rows.map((r) => r.outerHTML).join('');
  if (m.dataset.html !== html || m.childElementCount === 0) {
    m.replaceChildren(...rows);
    m.dataset.html = html;
  }
  m.classList.remove('hidden');
  placeFloat(m, anchor);
  // альбом телефона: меню знизу збоку — на протилежному від точки тапу боці, щоб не закривати сам об'єкт
  const stage = document.getElementById('geo-stage')?.getBoundingClientRect();
  m.classList.toggle('mm-right', stage !== undefined && stage.left + anchor.x < innerWidth / 2);
}

export interface MapMenuDeps {
  /** Відкрите вікно поверх гри (Т.73): його Escape — його. */
  overlayOpen?(): boolean;
  /** п59.4 (ADR-0314 п. 16): кнопка «Ангар» у меню ангара — картки машин цього ангара. */
  openHangar?(region: RegionId): void;
}

/** Слухачі: Escape, тап поза меню й мапою, «Місто · База», кнопки районів, поворот і телефон ↔ ПК — закрити. */
export function initMapMenu(deps: MapMenuDeps): void {
  goHangar = deps.openHangar ?? null;
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && open !== null && deps.overlayOpen?.() !== true) closeMapMenu();
  });
  document.addEventListener('pointerdown', (ev) => {
    if (open === null) return;
    if (ev.target instanceof Element && ev.target.closest('#map-menu, #geo') !== null) return;
    closeMapMenu();
  });
  document.addEventListener('click', (ev) => {
    if (open !== null && ev.target instanceof Element && ev.target.closest('#geo-view, #region-keys') !== null) closeMapMenu();
  });
  const close = (): void => {
    if (open !== null) closeMapMenu();
  };
  if (typeof matchMedia === 'function') {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: старий Safari (iOS < 14) не має addEventListener у MediaQueryList
    matchMedia(SHEET).addEventListener?.('change', close);
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: те саме
    matchMedia('(orientation: portrait)').addEventListener?.('change', close);
  }
}
