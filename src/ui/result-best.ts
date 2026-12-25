// ADR-0358 п. 4, 14: «Найкращий у бою» — блок з портретом у вікні результату. Лише показ: ядро про нього не знає.
import type { SoldierCareer } from '../core/career';
import { fighterLook } from '../core/render-core';
import { callsignText, soldierNameText } from './core-names';
import { t } from './i18n';
import { attr } from './item-icon';
import { bigPortraitHtml } from './portrait';
import { PROMO_FACE, rankLineHtml } from './roles';

export interface BattleFighter {
  id: string;
  name: string;
  career: SoldierCareer | undefined;
  kills: number; // за цей бій
  ticks: number | null; // поранений — тіки лікарні
  dead: boolean;
  title: string; // підказка — та сама, що на малому бюсті
}

// Найбільше вбивств у бою, і загиблий; рівність — перший у порядку висадки (порядок squad); без убивств — null
export function bestFighter(squad: readonly BattleFighter[]): BattleFighter | null {
  let best: BattleFighter | null = null;
  for (const f of squad) if (f.kills > (best?.kills ?? 0)) best = f;
  return best;
}

export function bestHtml(f: BattleFighter): string {
  const star = attr(t('card.best'));
  const kind = f.dead ? ' rbest-dead' : f.ticks !== null ? ' rbest-hurt' : '';
  return (
    `<div class="rbest${kind}" title="${attr(f.title)}" style="--fc:${fighterLook(f.id).color}">${bigPortraitHtml(f.id, PROMO_FACE)}<div class="rbest-text">` +
    `<div class="rbest-name"><b>${attr(soldierNameText(f.name))}</b>` +
    (f.career ? ` <span class="rbest-call">${attr(t('shell.quoted', { s: callsignText(f.career.callsign) }))}</span>` : '') +
    '</div>' +
    (f.career ? rankLineHtml(f.career, 'rbest') : '') +
    `<div class="rbest-kills">⚔ ${f.kills}` +
    (f.ticks !== null && !f.dead ? ` <span class="rbest-heal">${t('card.ticks', { n: f.ticks })}</span>` : '') +
    `</div></div><span class="rbest-star" role="img" aria-label="${star}" title="${star}">★</span></div>`
  );
}
