// п42.3 (Т.419; ADR-0281, рішення власника Р-А): район — тапом по геосцені. Тап по району відкриває картку району
// (довіра, дотація, ангар, бонус; союз, «вийшов», покровитель і союзники — тими самими словами, що були в панелі
// «Райони»); панель «Райони» прибрано. На ПК і iPad картка стоїть біля точки тапу, на телефоні (до 599 px завширшки
// або до 500 px заввишки) — знизу над смугою вкладок (CSS `#region-card`, index.html). Шлях без миші й дотику
// (критерій 6 плану): кнопки районів `#region-keys` у порядку Tab — візуально сховані, з фокусом стають на підпис
// району на мапі; `Escape` закриває картку й повертає фокус. Лише відображення: ядро не змінюється.

import {
  REGION_GRID_H,
  REGION_GRID_W,
  REGION_IDS,
  REGION_NAMES,
  REGION_OF,
  TRUST_BONUS_MIN,
  TRUST_MAX,
  bonusActive,
  PATRON_LOSS_PCT,
  type RegionId,
} from '../core/regions';
import type { Party } from '../core/save';
import { cityAlliesLine } from './decisions';
import { cellFromPoint } from './input';
import { ALLY_ICON, BONUS_TEXT, OUT_WORD, PATRON_BONUS_TEXT, fightersIn, regionRect, regionShare, trustCss } from './regions-panel';

// Відкрита картка: район і точка прив'язки (px CSS від лівого верхнього кута #geo-stage)
let openId: RegionId | null = null;
let anchor = { x: 0, y: 0 };
let returnFocus: HTMLElement | null = null;

/** Район під точкою вікна на канві мапи (клітинка — та сама, що для порталу Брами); поза канвою — null. */
export function regionAtPoint(
  cx: number,
  cy: number,
  rect: { left: number; top: number; width: number; height: number },
  canvas: { width: number; height: number }
): RegionId | null {
  const c = cellFromPoint(cx, cy, rect, canvas);
  return REGION_OF[c.y]?.[c.x] ?? null;
}

/** Розмітка картки району: числа — з ядра на момент показу (ADR-0281, «Перелік»). */
export function regionCardHtml(party: Party, id: RegionId): string {
  const r = party.campaign.regions[id];
  const bonus = bonusActive(party.campaign.regions, id);
  const stars = r.patron ? '★★' : '★';
  const hangar = fightersIn(party, id);
  const row = (k: string, cls: string, v: string): string => '<div class="rc-row ' + cls + '"><span>' + k + '</span><b>' + v + '</b></div>';
  let html =
    '<div class="rc-head"><b class="rc-name" id="region-card-name">' +
    REGION_NAMES[id] +
    (r.out ? ' ' + OUT_WORD[id] : '') +
    '</b>' +
    (bonus ? ' <span class="rg-bonus">' + stars + '</span>' : '') +
    (r.ally === true ? ' ' + ALLY_ICON : '') +
    '</div>';
  if (r.out) {
    html += '<div class="meta rc-out">район вийшов — дотації немає</div>';
  } else {
    html +=
      row('Довіра', 'rc-trust', r.trust + ' з ' + TRUST_MAX) +
      '<span class="rg-bar"><i style="width:' +
      r.trust +
      '%;background:' +
      trustCss(r.trust) +
      '"></i></span>' +
      row('Дотація', 'rc-share', regionShare(party, id) + '/добу');
  }
  html += row('Ангар', 'rc-hangar', hangar > 0 ? '✈ ' + hangar : '—');
  if (bonus) html += '<div class="meta rc-bonus">' + stars + ' Бонус: ' + (r.patron ? PATRON_BONUS_TEXT : BONUS_TEXT)[id] + '</div>';
  else if (!r.out) html += '<div class="meta rc-bonus">бонус з довіри ' + TRUST_BONUS_MIN + '</div>';
  if (r.patron)
    html +=
      '<div class="meta rc-patron">покровитель: втрати довіри інших районів ×' + String(PATRON_LOSS_PCT / 100).replace('.', ',') + '</div>';
  const allies = cityAlliesLine(party.campaign, party.campaign.regions);
  if (allies !== null) html += '<div class="meta decision rc-allies" title="' + allies.title + '">' + allies.text + '</div>';
  return html;
}

export function regionCardOpen(): RegionId | null {
  return openId;
}

/** Відкрити картку району біля точки (px CSS від #geo-stage); той самий район удруге — закрити. */
export function openRegionCard(party: Party, id: RegionId, at: { x: number; y: number }): void {
  if (openId === id) {
    closeRegionCard();
    return;
  }
  openId = id;
  anchor = at;
  renderRegionCard(party);
}

export function closeRegionCard(): void {
  openId = null;
  const card = document.getElementById('region-card');
  card?.classList.add('hidden');
  const f = returnFocus;
  returnFocus = null;
  if (f !== null && card?.contains(document.activeElement) !== false) f.focus();
}

/** Перемалювати відкриту картку (після кожної зміни партії — renderAll) або сховати її. */
export function renderRegionCard(party: Party | null): void {
  const card = document.getElementById('region-card');
  if (card === null) return;
  if (party === null || openId === null) {
    card.classList.add('hidden');
    return;
  }
  // мапу сховано (вкладка смуги, картина бази на місці мапи) — картки немає
  const cv = document.getElementById('geo');
  if (cv !== null && typeof cv.checkVisibility === 'function' && !cv.checkVisibility()) {
    closeRegionCard();
    return;
  }
  card.innerHTML = regionCardHtml(party, openId);
  card.dataset.region = openId;
  card.toggleAttribute('data-out', party.campaign.regions[openId].out === true);
  card.classList.remove('hidden');
  place(card);
}

// Біля точки тапу: праворуч і трохи вище, в межах сцени; не влазить праворуч — ліворуч від точки. На телефоні CSS
// ставить картку знизу (position: fixed) і --rc-x / --rc-y не читає.
// Телефон (як @media у index.html): картка — дитина body, бо панель мапи з backdrop-filter стає контейнером для
// position: fixed і «знизу вікна» було б «знизу панелі»; ПК і iPad — у #geo-stage, біля точки тапу
const SHEET = '(max-width: 599px), (max-height: 500px)';

function place(card: HTMLElement): void {
  const sheet = typeof matchMedia === 'function' && matchMedia(SHEET).matches;
  const home = document.getElementById('geo-stage');
  const parent = sheet || home === null ? document.body : home;
  if (card.parentElement !== parent) parent.appendChild(card);
  if (sheet) {
    // телефон: над смугою вкладок — знизу (портрет) чи праворуч (альбом, стовпчик)
    const tabs = document.getElementById('geo-tabs')?.getBoundingClientRect();
    const vis = tabs !== undefined && tabs.width > 0 && tabs.height > 0;
    const bottom = vis && tabs.top > innerHeight / 2 ? innerHeight - tabs.top : null;
    const right = vis && bottom === null && tabs.left > innerWidth / 2 ? innerWidth - tabs.left : null;
    if (bottom === null) card.style.removeProperty('--rc-bottom');
    else card.style.setProperty('--rc-bottom', Math.round(bottom) + 'px');
    if (right === null) card.style.removeProperty('--rc-right');
    else card.style.setProperty('--rc-right', Math.round(right) + 'px');
    return;
  }
  const stage = card.parentElement;
  if (stage === null) return;
  const sw = stage.clientWidth;
  const sh = stage.clientHeight;
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  let x = anchor.x + 14;
  if (x + w > sw - 4) x = anchor.x - 14 - w;
  x = Math.max(4, Math.min(x, sw - w - 4));
  const y = Math.max(4, Math.min(anchor.y - 24, sh - h - 4));
  card.style.setProperty('--rc-x', Math.round(x) + 'px');
  card.style.setProperty('--rc-y', Math.round(y) + 'px');
}

export interface RegionCardDeps {
  getParty(): Party | null;
  /** Геосцена поза боєм (тап по мапі діє). */
  onMap(): boolean;
}

/** Слухачі: кнопки районів для клавіатури, Escape, тап поза карткою й мапою — закрити. Тап по мапі — main.ts. */
export function initRegionCard(deps: RegionCardDeps): void {
  const keys = document.getElementById('region-keys');
  const cv = document.getElementById('geo') as HTMLCanvasElement | null;
  if (keys !== null && cv !== null) {
    keys.innerHTML = '';
    for (const id of REGION_IDS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'region-key';
      b.dataset.region = id;
      b.textContent = REGION_NAMES[id];
      b.setAttribute('aria-controls', 'region-card');
      // фокус — рамкою на підписі району на мапі (лівий верхній кут району, drawRegionsLayer)
      b.onfocus = () => {
        const c = cv.getBoundingClientRect();
        const s = (b.offsetParent ?? cv).getBoundingClientRect();
        const rr = regionRect(id);
        b.style.left = Math.round(c.left - s.left + (rr.x0 * c.width) / REGION_GRID_W) + 'px';
        b.style.top = Math.round(c.top - s.top + (rr.y0 * c.height) / REGION_GRID_H) + 'px';
      };
      b.onclick = () => {
        const party = deps.getParty();
        if (party === null || !deps.onMap()) return;
        returnFocus = b;
        openRegionCard(party, id, { x: b.offsetLeft + 8, y: b.offsetTop + b.offsetHeight + 24 });
      };
      keys.appendChild(b);
    }
  }
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && openId !== null) closeRegionCard();
  });
  // тап поза карткою й канвою мапи — закрити (тап по канві розбирає main.ts: інший район — інша картка)
  document.addEventListener('pointerdown', (ev) => {
    if (openId === null) return;
    const t = ev.target as Element | null;
    if (t?.closest?.('#region-card, #geo, #region-keys') != null) return;
    returnFocus = null;
    closeRegionCard();
  });
}
