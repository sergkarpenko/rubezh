// src/ui/air-fx.ts — ефекти раунду на полі перехоплення (п62.4, Т.609, ADR-0322 п. 5): трасери обох сторін, спалах і
// «−N» чи «промах» над ціллю, вибух зонда при збитті; кінець бою — класи сцени (падіння зонда, розворот і відхід машини,
// відхід зонда за край), рух — у CSS (`air-field.css`), «менше руху» — одразу кінцевий кадр з числами. Шар
// відображення: раунд уже пораховано в ядрі, ефекти результату не міняють; без `Math.random()`, `state.rng` і годинника.

import type { InterceptEvent } from '../core/intercept';
import { t } from './i18n';
import { rangeName } from './fighter-texts';

export type RoundEvent = Extract<InterceptEvent, { type: 'intercept_round' }>;
export type AirEnd = 'shot' | 'retreat' | 'damaged' | 'lost';

// Вогонь машини 0–0,3 с (влучання — 0,3 с), зонда 0,3–0,6 с (влучання — 0,6 с), кінець бою 0,6–1,1 с; відступ —
// одразу відхід, 0,6 с. Поки йде ефект, кнопки дій вимкнені.
const FX_MS = 1100;
const FX_RETREAT_MS = 600;
const SHOT_AT = '0.3s';
const RETURN_AT = '0.6s';

// Кінцевий кадр бою — класи `#air-stage`: CSS малює їх одразу кінцем, анімацію — лише коли клас щойно додано.
export function endClasses(end: AirEnd | null): string[] {
  if (end === 'shot') return ['end-down'];
  if (end === 'retreat' || end === 'damaged') return ['end-leave', 'end-gone'];
  return end === 'lost' ? ['end-leave', 'end-gone'] : []; // аудит PR #1052: не збиття — і зонд за край
}

// Що прочитати екранній читалці про раунд (ADR-0322 п. 5, перенесено з п62.2): номер, дистанція, влучання обох сторін.
export function roundSay(e: RoundEvent): string {
  if (e.choice === 'відступ') return t('air.say.retreat', { n: e.round });
  const shot = (hit: boolean, d: number): string => (hit ? t('air.say.hit', { d }) : t('cv.miss'));
  return t('air.say', {
    n: e.round,
    range: rangeName(e.choice),
    me: shot(e.fighterHit, e.fighterDamage),
    it: shot(e.probeHit, e.probeDamage),
  });
}

function fxNode(tag: string, cls: string, at: string, text = ''): HTMLElement {
  const n = document.createElement(tag);
  n.className = 'air-fxn ' + cls;
  n.style.setProperty('--d', at);
  n.setAttribute('aria-hidden', 'true'); // читалці — `roundSay` в `#air-say`
  n.textContent = text;
  return n;
}

// Прибрати ефекти попереднього раунду (новий раунд, новий бій чи відкриття поля після сейва).
export function clearFx(stage: HTMLElement): void {
  for (const n of stage.querySelectorAll('.air-fxn')) n.remove();
}

// Ефекти раунду `e` у сцені: трасери в шарі `#air-fx`, спалах і «−N» / «промах» над ціллю (лишаються до наступного
// раунду — кінцевий кадр з числами), вибух над зондом при збитті. Повертає тривалість, мс.
export function playRound(stage: HTMLElement, e: RoundEvent | null, end: AirEnd | null): number {
  clearFx(stage);
  const quick = e === null || e.choice === 'відступ';
  stage.style.setProperty('--air-end', quick ? '0s' : RETURN_AT);
  const me = stage.querySelector('.air-me');
  const it = stage.querySelector('.air-it');
  if (e !== null && e.choice !== 'відступ' && me !== null && it !== null) {
    stage.querySelector('#air-fx')?.append(fxNode('i', 'air-bolt me', '0s'), fxNode('i', 'air-bolt it', SHOT_AT));
    const hit = (unit: Element, yes: boolean, d: number, at: string): void => {
      if (yes) unit.append(fxNode('i', 'air-flash', at));
      unit.append(fxNode('b', 'air-pop' + (yes ? ' hit' : ''), at, yes ? '\u2212' + d : t('cv.miss')));
    };
    hit(it, e.fighterHit, e.fighterDamage, SHOT_AT);
    hit(me, e.probeHit, e.probeDamage, RETURN_AT);
  }
  if (end === 'shot' && it !== null) it.append(fxNode('i', 'air-boom', quick ? '0s' : RETURN_AT));
  if (e === null && end === null) return 0;
  return quick ? FX_RETREAT_MS : FX_MS;
}
