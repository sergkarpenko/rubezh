// п42.3 (Т.419; ADR-0281, рішення власника Р-А): район — тапом по геосцені. Тап по району відкриває картку району
// — рядки з переліку ADR-0281 («Довіра N з 100», «Дотація N/добу», «Ангар ✈ N» — без перехоплювачів «—», як на
// макеті Р-А, «★ Бонус: …»), значок союзу, «вийшов», ★★ і союзники — словами панелі «Райони»; решта колишньої підказки
// рядка панелі («бонус з довіри 75», «район вийшов — дотації немає», покровитель) — підказкою картки (title), не
// окремими рядками (аудит PR #797: новий рядок — лише карткою власникові); панель «Райони» прибрано. На ПК і iPad картка стоїть біля точки тапу, на телефоні (до 599 px завширшки
// або до 500 px заввишки) — знизу над смугою вкладок (CSS `#region-card`, src/styles/map-card.css). Шлях без миші й дотику
// (критерій 6 плану): кнопки районів `#region-keys` у порядку Tab — візуально сховані, з фокусом стають на підпис
// району на мапі; Enter — картка (оголошує aria-live), `Escape` закриває її. Лише відображення: ядро не змінюється.

import {
  REGION_GRID_H,
  REGION_GRID_W,
  REGION_IDS,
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
import { allyIcon, bonusText, outWord, fightersIn, regionRect, regionShare, trustCss } from './regions-panel';
import { t } from './i18n';
import { regionName } from './text';

// Відкрита картка: район і точка прив'язки (px CSS від лівого верхнього кута #geo-stage)
let openId: RegionId | null = null;
let anchor = { x: 0, y: 0 };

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

/** Підказка картки — текст колишньої підказки рядка панелі «Райони» (п23.2, п30.3, п30.5), без змін. */
function regionTitle(party: Party, id: RegionId): string {
  const r = party.campaign.regions[id];
  if (r.out) return t('region.title.out', { name: regionName(id) });
  const bonus = bonusActive(party.campaign.regions, id);
  return (
    t('region.title', { name: regionName(id), trust: r.trust, share: regionShare(party, id) }) +
    (bonus ? t('region.title.bonus', { text: bonusText(id, r.patron === true) }) : t('region.title.bonusAt', { n: TRUST_BONUS_MIN })) +
    (r.ally ? t('region.title.ally') : '') +
    (r.patron ? t('region.title.patron', { k: String(PATRON_LOSS_PCT / 100).replace('.', t('newGame.decimal')) }) : '')
  );
}

/** Розмітка картки району: числа — з ядра на момент показу (ADR-0281, «Перелік»). */
function regionCardHtml(party: Party, id: RegionId): string {
  const r = party.campaign.regions[id];
  const bonus = bonusActive(party.campaign.regions, id);
  const stars = r.patron ? '★★' : '★';
  const hangar = fightersIn(party, id);
  const row = (k: string, cls: string, v: string): string => '<div class="rc-row ' + cls + '"><span>' + k + '</span><b>' + v + '</b></div>';
  let html =
    '<div class="rc-head"><b class="rc-name" id="region-card-name">' +
    regionName(id) +
    (r.out ? ' ' + outWord(id) : '') +
    '</b>' +
    (bonus ? ' <span class="rg-bonus">' + stars + '</span>' : '') +
    (r.ally === true ? ' ' + allyIcon() : '') +
    '</div>';
  if (!r.out) {
    html +=
      row(t('region.trust'), 'rc-trust', t('region.trustOf', { n: r.trust, max: TRUST_MAX })) +
      '<span class="rg-bar"><i style="width:' +
      r.trust +
      '%;background:' +
      trustCss(r.trust) +
      '"></i></span>' +
      row(t('region.allowance'), 'rc-share', t('region.perDay', { n: regionShare(party, id) }));
  }
  html += row(t('region.hangar'), 'rc-hangar', hangar > 0 ? '✈ ' + hangar : '—');
  if (bonus) html += '<div class="meta rc-bonus">' + t('region.bonusLine', { stars, text: bonusText(id, r.patron === true) }) + '</div>';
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
  syncKeys();
}

// aria-expanded кнопок районів — чия картка відкрита
function syncKeys(): void {
  for (const b of document.querySelectorAll<HTMLElement>('#region-keys .region-key'))
    b.setAttribute('aria-expanded', String(b.dataset.region === openId));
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
  card.title = regionTitle(party, openId);
  card.dataset.region = openId;
  card.toggleAttribute('data-out', party.campaign.regions[openId].out === true);
  card.classList.remove('hidden');
  syncKeys();
  placeFloat(card, anchor);
}

// Біля точки тапу: праворуч і трохи вище, в межах сцени; не влазить праворуч — ліворуч від точки. На телефоні CSS
// ставить картку знизу (position: fixed) і --rc-x / --rc-y не читає.
// Телефон (як @media у src/styles/): картка — дитина body, бо панель мапи з backdrop-filter стає контейнером для
// position: fixed і «знизу вікна» було б «знизу панелі»; ПК і iPad — у #geo-stage, біля точки тапу
export const SHEET = '(max-width: 599px), (max-height: 500px)';

// п42.4 (Т.420): те саме місце й для меню дій тапом (src/ui/map-menu.ts) — anchor — точка тапу, px CSS від #geo-stage
export function placeFloat(card: HTMLElement, at: { x: number; y: number }): void {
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
  let x = at.x + 14;
  if (x + w > sw - 4) x = at.x - 14 - w;
  x = Math.max(4, Math.min(x, sw - w - 4));
  const y = Math.max(4, Math.min(at.y - 24, sh - h - 4));
  card.style.setProperty('--rc-x', Math.round(x) + 'px');
  card.style.setProperty('--rc-y', Math.round(y) + 'px');
}

export interface RegionCardDeps {
  getParty(): Party | null;
  /** Геосцена поза боєм (тап по мапі діє). */
  onMap(): boolean;
  /** Відкрите вікно поверх гри (Т.73): його Escape — його, картку району не закриває. */
  overlayOpen?(): boolean;
}

/** п55.7 (Т.532): мову перемкнено — назви кнопок районів наново. */
export function relangRegionKeys(): void {
  for (const b of document.querySelectorAll<HTMLElement>('#region-keys .region-key'))
    b.textContent = regionName(b.dataset.region as RegionId);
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
      b.textContent = regionName(id);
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
        openRegionCard(party, id, { x: b.offsetLeft + 8, y: b.offsetTop + b.offsetHeight + 24 });
      };
      keys.appendChild(b);
    }
  }
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && openId !== null && deps.overlayOpen?.() !== true) closeRegionCard();
  });
  // аудит PR #797: «Місто · База» з клавіатури і перехід телефон ↔ ПК чи поворот — закрити картку
  document.addEventListener('click', (ev) => {
    if (openId !== null && ev.target instanceof Element && ev.target.closest('#geo-view') !== null) closeRegionCard();
  });
  // не resize: на iOS його дає й прокрутка (панель адреси) — лише перехід телефон ↔ ПК і поворот
  const close = (): void => {
    if (openId !== null) closeRegionCard();
  };
  if (typeof matchMedia === 'function') {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: старий Safari (iOS < 14) не має addEventListener у MediaQueryList
    matchMedia(SHEET).addEventListener?.('change', close);
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: те саме
    matchMedia('(orientation: portrait)').addEventListener?.('change', close);
  }
  // тап поза карткою й канвою мапи — закрити (тап по канві розбирає main.ts: інший район — інша картка)
  document.addEventListener('pointerdown', (ev) => {
    if (openId === null) return;
    if (ev.target instanceof Element && ev.target.closest('#region-card, #geo, #region-keys') !== null) return;
    closeRegionCard();
  });
}
