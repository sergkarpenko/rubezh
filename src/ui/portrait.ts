// п21.4 (Т.222, ADR-0178; EARS 4 Фази 21): мальований бюст оперативника чи техноманта. Клітинка — за id назавжди
// (як `fighterLook`, ADR-0118): стать — за парністю порядкового номера, бо пули імен чергуються (SOLDIER_NAMES —
// чоловік, жінка, …; SCIENTIST_NAMES — жінка, чоловік, …), обличчя — наступне в пулі своєї статі по колу.
// Аркуші (клітинки 96 × 96):
// - assets/portraits.png, 768 × 192: ряд 0 — оперативники, ряд 1 — техноманти; стовпці 0–3 — чоловіки, 4–7 — жінки;
// - assets/portraits-ops.webp, 1152 × 192 (п77.3, Т.739, ADR-0357): обличчя оперативників 4–15; ряд 0 — чоловіки, ряд 1 — жінки.
// Бюст лягає поверх шолома кодом: якщо картинка не завантажилась — видно шолом (запасний вигляд).
import { ROBOT_ID } from '../core/robot';
import { robotIconHtml } from './robot-icon';
import { fighterLook } from '../core/render-core';
import { helmetSvg } from './avatar';
import portraitsUrl from '../../assets/portraits.png';
import opsPortraitsUrl from '../../assets/portraits-ops.webp';

// ADR-0358 п. 19: великі портрети — по файлу на обличчя, op-<m|f><01–16>.webp
const BIG_URLS = import.meta.glob<string>('../../assets/portraits/*.webp', { eager: true, query: '?url', import: 'default' });

const PORTRAIT_CELL = 96;
const PORTRAIT_ROWS = 2; // в обох аркушах
export const PORTRAITS_PER_GENDER = 4; // на статі в кожному ряду assets/portraits.png — і зсув жіночих стовпців
export const OPERATIVE_FACES = 16; // облич оперативника на стать: 4 чинні й 12 з assets/portraits-ops.webp
const SHEETS = {
  base: { url: portraitsUrl, cols: 2 * PORTRAITS_PER_GENDER },
  ops: { url: opsPortraitsUrl, cols: OPERATIVE_FACES - PORTRAITS_PER_GENDER },
};
export const PORTRAIT_INSET = 2; // кільце кольору шолома (stroke 2) лишається видимим довкола бюста
// Кільце техноманта — фіолет техномагії (`docs/design/setting.md`, «Палітра»): у штату немає кольору бійця
export const TECHNOMANCER_RING = '#8A2BE2';

export interface PortraitCell {
  sheet: keyof typeof SHEETS;
  col: number;
  row: number;
}

// Оперативник `s<N>` (ростер, `rosterSoldier`) — перший у пулі — чоловік; обличчя 0–3 — ряд 0 чинного аркуша, решта — новий;
// техномант `в<N>` (`hireScientist`) — ряд 1 чинного аркуша, перший у пулі — жінка. Інше (турелі `t<N>`) — без бюста.
export function portraitCell(id: string): PortraitCell | null {
  const m = /^(s|в)(\d+)$/.exec(id);
  if (m === null || Number(m[2]) < 1) return null;
  const index = Number(m[2]) - 1;
  const operative = m[1] === 's';
  const female = operative ? index % 2 === 1 : index % 2 === 0;
  const face = Math.floor(index / 2) % (operative ? OPERATIVE_FACES : PORTRAITS_PER_GENDER);
  if (face >= PORTRAITS_PER_GENDER) return { sheet: 'ops', col: face - PORTRAITS_PER_GENDER, row: female ? 1 : 0 };
  return { sheet: 'base', col: (female ? PORTRAITS_PER_GENDER : 0) + face, row: operative ? 0 : 1 };
}

// Значення `data-portrait`: «стовпець,ряд» чинного аркуша, з «ops:» попереду — нового.
export function portraitKey(cell: PortraitCell): string {
  return (cell.sheet === 'ops' ? 'ops:' : '') + cell.col + ',' + cell.row;
}

// Аватар size × size CSS px: шолом кодом (кільце кольору бійця) і поверх нього — бюст у колі.
export function portraitHtml(id: string, size = 24, clipPrefix?: string): string {
  if (id === ROBOT_ID) return robotIconHtml(size, fighterLook(id).color); // ADR-0381 п. 35: у машини обличчя немає
  const helmet = helmetSvg(id, size, clipPrefix, id.startsWith('в') ? TECHNOMANCER_RING : undefined);
  const cell = portraitCell(id);
  if (cell === null) return helmet;
  const inner = size - 2 * PORTRAIT_INSET;
  const k = inner / PORTRAIT_CELL;
  const sheet = SHEETS[cell.sheet];
  return (
    '<span class="pt" data-portrait="' +
    portraitKey(cell) +
    '" style="width:' +
    size +
    'px;height:' +
    size +
    'px">' +
    helmet +
    '<i style="inset:' +
    PORTRAIT_INSET +
    'px;background-image:url(' +
    sheet.url +
    ');background-size:' +
    +(PORTRAIT_CELL * sheet.cols * k).toFixed(2) +
    'px ' +
    +(PORTRAIT_CELL * PORTRAIT_ROWS * k).toFixed(2) +
    'px;background-position:' +
    -+(cell.col * inner).toFixed(2) +
    'px ' +
    -+(cell.row * inner).toFixed(2) +
    'px"></i></span>'
  );
}

// Великий портрет оперативника: номер файла — обличчя за порядком найму у своїй статі, тож виводиться з клітинки малого
// бюста — обличчя завжди те саме. Техномант, турель — null.
export function bigPortraitUrl(id: string): string | null {
  const cell = portraitCell(id);
  if (cell === null || (cell.sheet === 'base' && cell.row !== 0)) return null;
  const female = cell.sheet === 'ops' ? cell.row === 1 : cell.col >= PORTRAITS_PER_GENDER;
  const face = cell.sheet === 'ops' ? PORTRAITS_PER_GENDER + cell.col : cell.col % PORTRAITS_PER_GENDER;
  return BIG_URLS['../../assets/portraits/op-' + (female ? 'f' : 'm') + String(face + 1).padStart(2, '0') + '.webp'] ?? null;
}

const BIG_FALLBACK = 160; // бюст на місці великого портрета: уміщається в найменшу рамку профілю; меншій рамці — свій розмір

// Прозорий бюст на картині міста зі світінням кольору бійця; розмір — від рамки (`.bp`, profile.css). Ім'я — поруч.
export function bigPortraitHtml(id: string, fallback = BIG_FALLBACK): string {
  const url = bigPortraitUrl(id);
  return (
    '<span class="bp" aria-hidden="true" style="--fc:' +
    fighterLook(id).color +
    '">' +
    (url === null ? portraitHtml(id, fallback, 'bp-') : '<img src="' + url + '" alt="" draggable="false">') +
    '</span>'
  );
}

// ADR-0358 п. 23: файл не завантажився — на його місці малий бюст, а без аркуша — шолом кодом під ним
export function watchBigPortrait(root: ParentNode, id: string, fallback = BIG_FALLBACK): void {
  const img = root.querySelector<HTMLImageElement>('.bp > img');
  img?.addEventListener('error', () => {
    const tpl = document.createElement('template');
    tpl.innerHTML = portraitHtml(id, fallback, 'bp-');
    img.replaceWith(tpl.content);
  });
}
