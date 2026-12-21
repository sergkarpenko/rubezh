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
const WING_AT = '0.15s'; // п69.3: постріл веденого — після ведучого, влучання — 0,45 с
const WING_HIT_AT = '0.45s';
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
  if (e.wingHit !== undefined && !(e.wingHit && e.wingDamage === 0))
    // ведений влучив, коли зонд уже добив ведучий, — без частини веденого (як без числа на полі)
    return t('air.say.wing', {
      n: e.round,
      range: rangeName(e.choice),
      me: shot(e.fighterHit, e.fighterDamage),
      wing: shot(e.wingHit, e.wingDamage ?? 0),
      it: shot(e.probeHit, e.probeDamage),
    });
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

// п69.3 (ADR-0332): трасер веденого — від його кадру до зонда. Кадр — у блоці ведучого, тож зсув від початку блоку
// не залежить від дистанції; відступ блоку — `--air-l` (CSS, з переходом), як у трасера ведучого.
// «−N» / «промах» — нижче за число ведучого, щоб не накладались
function wingShot(stage: HTMLElement, it: Element, yes: boolean, d: number): void {
  const ship = stage.querySelector('#air-wing-ship');
  const me = stage.querySelector('.air-me');
  if (ship === null || me === null) return;
  const s = stage.getBoundingClientRect();
  const m = me.getBoundingClientRect();
  const r = ship.getBoundingClientRect();
  const bolt = fxNode('i', 'air-bolt wing', WING_AT);
  bolt.style.left = 'calc(var(--air-l) + ' + Math.round(r.right - m.left) + 'px)';
  bolt.style.top = Math.round(r.top + r.height / 2 - s.top) + 'px';
  stage.querySelector('#air-fx')?.append(bolt);
  if (yes && d === 0) return; // зонд уже добив ведучий — влучання без числа
  it.append(fxNode('b', 'air-pop wing' + (yes ? ' hit' : ''), WING_HIT_AT, yes ? '\u2212' + d : t('cv.miss')));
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
    if (e.wingHit !== undefined) wingShot(stage, it, e.wingHit, e.wingDamage ?? 0);
  }
  if (end === 'shot' && it !== null) it.append(fxNode('i', 'air-boom', quick ? '0s' : RETURN_AT));
  if (e === null && end === null) return 0;
  return quick ? FX_RETREAT_MS : FX_MS;
}
