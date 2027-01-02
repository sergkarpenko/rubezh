// ADR-0381 п. 35: значок «Борсука» кодом — до малюнка Gemini (п. 36). Та сама фігура, що на полі (drawRobotSprite у
// render-units.ts): кадр турелі з аркуша фігур місій на 0,8 розміру, корпус і три колеса.
import { MISSION_OBJECT_COL } from '../render-units';
import missionObjectsUrl from '../../assets/mission-objects.png';

const COLS = Object.keys(MISSION_OBJECT_COL).length;
const CELL = 96;

// ring — кільце кольору юніта, як у бюста бійця (смуга загону, підсумок ходу); декоративний: назва — поруч
export function robotIconHtml(size: number, ring?: string): string {
  const wheel = (x: number): string =>
    `<circle cx="${x}" cy="47.5" r="5.5" fill="#1c2026" stroke="#c9ced6"/><circle cx="${x}" cy="47.5" r="1.8" fill="rgb(var(--accent))"/>`;
  return (
    `<svg class="robot-ico" width="${size}" height="${size}" viewBox="0 0 60 60" aria-hidden="true">` +
    (ring === undefined ? '' : `<circle cx="30" cy="30" r="28" fill="#14141e" stroke="${ring}" stroke-width="4"/>`) +
    (ring === undefined ? '' : '<g transform="translate(6 5) scale(0.8)">') +
    `<svg x="2.8" y="-12.4" width="54.4" height="54.4" viewBox="${MISSION_OBJECT_COL.turret * CELL} 0 ${CELL} ${CELL}">` +
    `<image href="${missionObjectsUrl}" width="${COLS * CELL}" height="${CELL}"/></svg>` +
    '<path d="M10 47H50V38H15Z" fill="#4a515c" stroke="#c9ced6" stroke-width="1.5"/>' +
    [16, 30, 44].map(wheel).join('') +
    (ring === undefined ? '' : '</g>') +
    '</svg>'
  );
}
