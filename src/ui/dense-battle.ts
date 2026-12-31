// ADR-0377 п. 9: «щільні панелі» — звичайний вигляд бою на iPad у портреті, коли він вищий за вікно: без заголовка,
// турелі кружками в ряду бійців, поле на решту вікна. Тут — лише коли; вигляд — `src/styles/battle-touch.css` (клас
// `battle-dense` на body). Лише шар відображення.

import { el } from './dom';

export const DENSE_QUERY = '(pointer: coarse) and (orientation: portrait) and (min-width: 600px) and (max-width: 899px)';
const TILE = 44; // px: найнижча плитка дій (ціль дотику) і проміжок стовпчика — ті самі, що в battle-touch.css
const GAP = 4;

// Перевірка — на початку бою і щоразу, коли міняється вікно, набір плиток чи ряд загону, а не кожного кадру: вона міряє
// сторінку. Увімкнений вигляд до кінця бою сам не вимикається — інакше поле стрибало б від зміни висоти вікна чи плиток;
// поворот починає наново (в альбомі щільного вигляду немає)
export function createDenseBattle(): (battle: object) => void {
  let of: object | null = null;
  let dense = false;
  let seen = '';
  return (battle) => {
    const fits = typeof window.matchMedia === 'function' && window.matchMedia(DENSE_QUERY).matches;
    const css = document.body.classList;
    if (battle !== of || !fits) {
      of = battle;
      dense = false;
      seen = '';
      css.remove('battle-dense');
    }
    if (!fits || css.contains('battle-full')) return css.remove('battle-dense');
    css.toggle('battle-dense', dense);
    const bar = el('btoolbar');
    const tiles = bar.querySelectorAll(':scope > button:not([hidden])').length;
    const key = [window.innerWidth, window.innerHeight, tiles, el('bsquad').childElementCount].join(' ');
    if (key === seen) return;
    seen = key;
    const page = document.documentElement;
    dense ||= page.scrollHeight > page.clientHeight;
    css.toggle('battle-dense', dense);
    const rows = getComputedStyle(bar).display === 'grid' ? Math.ceil(tiles / 2) : tiles;
    bar.parentElement!.style.setProperty('--tb-min', rows * (TILE + GAP) - GAP + 'px');
  };
}
