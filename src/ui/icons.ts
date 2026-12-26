// Т.123 (ADR-0114): векторні іконки інтерфейсу — SVG кодом замість піксель-матриць
// 12 × 12 (toolbar.ts П13.2, tab-icons.ts П14.6). Одна сітка 24 × 24, основна лінія 2,
// заокруглені кінці; палітра тулбара П13.2 (білий силует, ціан «Рубіжу»,
// пурпур Розриву), бурштин ADR-0064 і зелений лікування — як у смузі HP. Чіткі на будь-якій щільності екрана,
// без канви і без ассета; розмір і місце на кнопці задає CSS (src/styles/).
// Шар відображення: ядра не чіпає, малюється один раз при створенні кнопки.

// Т.705 (ADR-0348): білий, пурпур і зелений — змінні сенсу: у світлій темі силует темний
const W = 'rgb(var(--ink-100))';
// п28.4 (ADR-0231): ціан і бурштин — змінні палітри теми (src/styles/theme.css), іконки перефарбовуються з темою
const C = 'rgb(var(--accent))';
const P = 'rgb(var(--rift-66))';
const A = 'rgb(var(--am-82))';
const G = 'rgb(var(--ok-83))';
// Т.577: колір тексту кнопки — значки, що стоять замість підпису
const F = 'currentColor';

// Основна товщина лінії — на корені svg; тонша (1.5) і товща (2.5) — лише там, де задано явно.
const LINE = 2;

// Лінія кольором; заливка кольором (op — прозорість заливки, обвід тим самим кольором).
const line = (d: string, color: string, width = LINE): string => `<path d="${d}" stroke="${color}" stroke-width="${width}"/>`;
const shape = (d: string, color: string, op = 1): string => `<path d="${d}" fill="${color}" fill-opacity="${op}" stroke="${color}"/>`;
const ring = (cx: number, cy: number, r: number, color: string, op = 0): string =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" fill-opacity="${op}" stroke="${color}"/>`;
const dot = (cx: number, cy: number, r: number, color: string): string => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>`;

export const ICONS = {
  // — плитки дій бою —
  snap: shape('M10 8h6.5l5 4-5 4H10z', W) + line('M2.5 9H7M1.5 12H7M2.5 15H7', C),
  aimed: ring(12, 12, 7, W) + line('M12 2v5M12 17v5M2 12h5M17 12h5', C) + dot(12, 12, 2, P),
  auto:
    shape('M9.5 4h4.5l3 2.5-3 2.5H9.5zM6.5 9.5H11l3 2.5-3 2.5H6.5zM9.5 15h4.5l3 2.5-3 2.5H9.5z', W) +
    line('M2 6.5h4M1.5 12h2.5M2 17.5h4', C) +
    line('M20 6.5h2M17.5 12h3.5M20 17.5h2', P),
  ow: line('M2 12c3-5 6.5-7 10-7s7 2 10 7c-3 5-6.5 7-10 7s-7-2-10-7z', W) + ring(12, 12, 3.5, C, 0.25) + dot(12, 12, 1.4, P),
  medkit:
    shape('M5.5 8h13A2.5 2.5 0 0 1 21 10.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-7A2.5 2.5 0 0 1 5.5 8z', W, 0.12) +
    line('M9 8V6.5A1.5 1.5 0 0 1 10.5 5h3A1.5 1.5 0 0 1 15 6.5V8', W) +
    line('M12 11v6M9 14h6', G, 2.5),
  grenade: ring(11, 15, 6, W, 0.14) + line('M9 9V6h4v3', W) + line('M13 6.5h3.5l2.5 4', C) + ring(6.5, 5, 2, A),
  evac: shape('M12 2l6 7h-3.5v6h-5V9H6z', C, 0.3) + line('M4 16v4.5h16V16', W),
  // п33.5 (Т.347): «Заряд» «Диверсії» — брикет вибухівки з таймером і ґнотом
  charge:
    shape('M3 10h18v9H3z', W, 0.12) +
    line('M9 10v9M15 10v9', W, 1.5) +
    ring(12, 14.5, 3, A, 0.9) +
    line('M12 14.5v-1.8', W, 1.5) +
    line('M17 10V7.5c0-2 2-2 2-4', C) +
    dot(19.5, 3, 1.4, A),
  // п63.3 (Т.616, ADR-0323): «Підібрати уламок» — кристал Розриву над долонею
  shard: shape('M12 2l4.5 6-4.5 9-4.5-9z', C, 0.3) + line('M7.5 8h9M12 2v15', C, 1.5) + line('M3 17.5c3 0 4 2.5 9 2.5s6-2.5 9-2.5', W),
  // п22.7 (ADR-0189): «Стимулятор» — ампула з блискавкою
  stim: shape('M9 3h6v3l-1 1v12.5a2 2 0 0 1-4 0V7L9 6z', W, 0.12) + shape('M12.8 9l-2.3 4h2l-1.3 4 3-5h-2l1.3-3z', A, 0.9),
  // п29.10 (ADR-0244; рішення власника «Плитка зброї + «Тактика»»): снаряд «Грому» (дуга до вибуху), струмінь
  // «Гейзера» (клуби з сопла), «Тактика» (шашка і хвиля), «Димова шашка», «Глушник» (антена з хвилями)
  shell: line('M3 19C6 8 14 5 19 9', W, 1.5) + ring(19, 10, 3, A, 0.6) + line('M16 15l2 2.5M21 14l1.5 2M19 17v3', C, 1.5),
  jet: shape('M2 10h7l2-2v8l-2-2H2z', W, 0.2) + ring(15, 12, 3, C, 0.25) + ring(19.5, 8.5, 2.3, C, 0.15) + ring(20, 15.5, 2.5, C, 0.15),
  tactics:
    shape('M5 11h7v9H5z', W, 0.15) +
    line('M7 11V8h3v3', W) +
    ring(15, 7, 3, C, 0.2) +
    line('M18 13a6 6 0 0 1 0 7M20.5 11a9 9 0 0 1 0 11', A, 1.5),
  smoke:
    shape('M8 13h6v8H8z', W, 0.15) +
    line('M10 13v-2h2v2', W) +
    ring(9, 6, 3, C, 0.2) +
    ring(14.5, 5, 3.5, C, 0.2) +
    ring(18, 9, 2.5, C, 0.2),
  // п75.4 (ADR-0352 п. 11, 22): «Тенета» бійця — пряма сітка, «Стрибок» — з точки в точку
  web: line('M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16', W, 1.5) + ring(12, 12, 2.2, C, 0.3),
  blink: ring(6, 17, 3, W, 0.15) + ring(18, 7, 3, C, 0.3) + line('M9 14l1.5-1.5M12 11l1.5-1.5M15 8l.5-.5', C, 2),
  jammer:
    line('M12 22V11M9 22h6', W) +
    dot(12, 9.5, 2, C) +
    line('M8 6a5.5 5.5 0 0 0 0 7M16 6a5.5 5.5 0 0 1 0 7M5 3.5a9.5 9.5 0 0 0 0 12M19 3.5a9.5 9.5 0 0 1 0 12', C, 1.5) +
    line('M3 21L21 3', P, 1.5),
  // п16.4 (ADR-0147): дії ролей — «Ривок», «Точний постріл», «Польова допомога»
  dash: line('M4 6l6 6-6 6M11 6l6 6-6 6', W) + line('M18 6l3 6-3 6', C),
  precise: ring(12, 12, 8, W) + ring(12, 12, 3.5, C, 0.25) + line('M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4', P),
  aid: ring(12, 12, 9, W, 0.12) + line('M12 7.5v9M7.5 12h9', G, 2.5),
  // п73.2 (ADR-0340 п. 12): «Оберіг» рунника — ромб у ромбі, як значок ◈
  ward: shape('M12 2l9 10-9 10-9-10z', W, 0.12) + shape('M12 7.5l4 4.5-4 4.5-4-4.5z', C, 0.4),
  end:
    line('M6 3h12M6 21h12M7.5 3c0 5 3.5 6.5 4.5 9-1 2.5-4.5 4-4.5 9M16.5 3c0 5-3.5 6.5-4.5 9 1 2.5 4.5 4 4.5 9', W) +
    shape('M9.5 6.5h5L12 10zM8.7 20l3.3-3.5 3.3 3.5z', C),
  'auto-battle': shape('M3 5l7.5 7L3 19z', C, 0.35) + shape('M11 5l7.5 7-7.5 7z', C, 0.8) + line('M21.5 5v14', W),
  // п26.3 (ADR-0215): плитка «Позиція» — щит укриття з оком дозору
  position:
    shape('M12 2.5l7.5 3v6c0 4.8-3.2 8.3-7.5 10-4.3-1.7-7.5-5.2-7.5-10v-6z', W, 0.12) +
    line('M7 12c1.4-2.4 3-3.5 5-3.5s3.6 1.1 5 3.5c-1.4 2.4-3 3.5-5 3.5s-3.6-1.1-5-3.5z', C) +
    dot(12, 12, 1.6, C),
  // — вкладки колонки стану і журналу —
  squad: ring(12, 7, 3, W) + line('M6.5 19c0-4 2.5-6 5.5-6s5.5 2 5.5 6', W) + dot(4.5, 9.5, 2, C) + dot(19.5, 9.5, 2, C),
  base: line('M12 11v9M8 20h8', W) + dot(12, 8, 2.2, C) + line('M7 4a6.5 6.5 0 0 0 0 8M17 4a6.5 6.5 0 0 1 0 8', C),
  geo: ring(12, 12, 8, W) + line('M4 12h16M12 4c-3.5 3-3.5 13 0 16M12 4c3.5 3 3.5 13 0 16', C, 1.5),
  battle: shape('M13 2L5 13h5.5L9 22l8-11.5h-5.5z', C, 0.3),
  // — Т.128: заголовки панелей, кнопки вербування, пункт меню «Збереження» (контури дизайн-сесії Т.125) —
  probe:
    shape('M3 13c0-2 4-3.5 9-3.5s9 1.5 9 3.5-4 3.5-9 3.5-9-1.5-9-3.5z', P, 0.2) +
    line('M7.5 10c0-3 2-5 4.5-5s4.5 2 4.5 5', P) +
    line('M8 19l-1 2M12 19.5v2M16 19l1 2', W),
  fighter: shape('M12 2l2.5 8 6.5 5v2l-6.5-2-1 5 2 1.5v1L12 21l-3.5 1.5v-1l2-1.5-1-5L3 17v-2l6.5-5z', C, 0.2),
  // #1057 (прохання власника — красивіша іконка замість «⇄»): перебазування — два ангари й дуга перельоту зі стрілкою
  rebase:
    shape('M2 21v-4a3 3 0 0 1 6 0v4zM16 21v-4a3 3 0 0 1 6 0v4z', W, 0.15) +
    line('M1 21h22', W, 1.5) +
    line('M5 11.5C6.5 4.5 17.5 4.5 19 11.5', C) +
    line('M16 10l3 1.5 1.5-3', C),
  finance: ring(12, 12, 8.5, A, 0.15) + line('M12 7.5v9M14.5 9.5h-3.5a1.5 1.5 0 0 0 0 3h2a1.5 1.5 0 0 1 0 3H9.5', A),
  research: line('M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3', W) + shape('M7.5 15.5h9l1.5 3.5H6z', C, 0.6),
  forge:
    shape('M4 9h13c0 2.5-2 4-4.5 4v3h3v3h-10v-3h3v-3C6 13 4 11.5 4 9z', W, 0.12) +
    `<path d="M19.5 3l.9 1.8 1.8.9-1.8.9-.9 1.8-.9-1.8-1.8-.9 1.8-.9z" fill="${A}" stroke="${A}" stroke-width="1.5"/>`,
  roster: ring(12, 7.5, 3.5, W) + line('M5 20c0-4 3-6.5 7-6.5s7 2.5 7 6.5', W) + line('M8.5 7h7', C, 2.5),
  tech: ring(11, 8.5, 3.5, W) + line('M4 20c0-4 3-6 7-6s7 2 7 6', W) + line('M19 3v4M17 5h4', C) + dot(19, 11, 1, C),
  save: line('M5 4h11l3 3v13H5z', W) + line('M8 4v5h7V4M8 20v-6h8v6', C),
  // п47.4 (Т.460): «скасувати» (Esc) у рядку «Клавіші» «Як грати»
  cancel: ring(12, 12, 9, W) + line('M8.5 8.5l7 7M15.5 8.5l-7 7', P),
  // п47.5 (Т.461): «протоколи стоять» у «Лабораторії» (пауза) і сід партії в рядку слоту «Збереження» (зерно)
  pause: ring(12, 12, 9, W) + line('M9.5 8.5v7M14.5 8.5v7', A, 2.5),
  seed: shape('M12 3c4.5 3 6 6.5 6 10a6 6 0 0 1-12 0c0-3.5 1.5-7 6-10z', C, 0.2) + line('M12 9v10', W, 1.5),
  // Т.577 (ADR-0311): кнопки шапки й бою значками — основна лінія кольором тексту кнопки (F: на бурштиновій «До події»
  // темна, на решті світла), деталь — ціаном теми; назва кнопки — у aria-label і title
  clock: ring(11, 13, 8, F) + line('M11 8.5V13l3 2M19 3v5M16.5 5.5h5', C),
  toEvent: shape('M3 6l7 6-7 6zM11 6l7 6-7 6z', F) + line('M21 5v14', F),
  dayStep:
    line('M5.5 5h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3.5 9.5h17M8 3v4M16 3v4', F) +
    line('M12 11.5v6M9 14.5h6', C, 2.5),
  journal: line('M5 3.5h10l4 4v13H5z', F) + line('M8.5 10h7M8.5 13.5h7M8.5 17H13', C),
  menu: line('M4 6.5h16M4 12h16M4 17.5h16', F),
  help: ring(12, 12, 9, F) + line('M9.3 9.4a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2 1-1.2 1.8v.6', C) + dot(12, 17.3, 1.2, C),
  // п64.3 (Т.626): кнопки вікна «Меню» — значок у кожної, як у «Збереження» (прохання власника 19.12)
  gear:
    ring(12, 12, 3, C) +
    line('M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1', W) +
    ring(12, 12, 6.5, W),
  exit: line('M10 4H5v16h5', W) + line('M10 12h10M16 8l4 4-4 4', C),
  fitAll: line('M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', F) + line('M9 9h6v6H9z', C, 1.5),
  // Т.703 (ADR-0346): кнопка стрічки бою — розгорнути поле на все вікно і повернути звичайний вигляд
  fullOn: line('M9 3H3v6M15 3h6v6M9 21H3v-6M15 21h6v-6', F),
  fullOff: line('M3 9h6V3M21 9h-6V3M3 15h6v6M21 15h-6v6', F),
  // Т.644 (рішення власника «Б»): кнопки картки приміщення — «Покращити» (стрілка над підлогою) і «Знести» (кошик),
  // кольором тексту кнопки (на бурштиновій «Покращити» темна, на червоній «Знести» — червона чи біла)
  upgrade: line('M12 19V5M6 11l6-6 6 6', F) + line('M5 21h14', F, 1.5),
  demolish: line('M4 6.5h16M9 6.5V4.5h6v2M6 6.5l1 13.5h10l1-13.5', F) + line('M10 10.5v6M14 10.5v6', F, 1.5),
  // п71.2 (Т.675, ADR-0335 п. 1, 2): кнопки слота «Збереження» — завантажити (тека зі стрілкою), експорт, імпорт —
  // і хрестик «Меню»
  load: line('M3 19V5h6l2 2.5h10V19z', W) + line('M12 16.5v-5.5M9.5 13l2.5-2.5 2.5 2.5', C),
  exportFile: line('M5 14.5V20h14v-5.5', W) + line('M12 15.5V4M8 8l4-4 4 4', C),
  importFile: line('M5 14.5V20h14v-5.5', W) + line('M12 4v11.5M8 11.5l4 4 4-4', C),
  // #1174: «Грати знов» на екранах кінця — стрілка по колу
  again: line('M19.5 12a7.5 7.5 0 1 1-2.2-5.3', W) + line('M18 2.5v4.7h-4.7', C),
  close: line('M6.5 6.5l11 11M17.5 6.5l-11 11', F),
  // ADR-0362: «Спорядити» — зі складу вгору, «Повернути» — назад
  gearEquip: `<path d="M12 3l7 8h-4.5v6h-5v-6H5z" fill="${F}"/>` + line('M6 20.5h12', F, 2.5),
  gearUndo: line('M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', F, 2.5),
} as const;

export type IconName = keyof typeof ICONS;

const SVG_NS = 'http://www.w3.org/2000/svg';

// Елемент іконки: клас задає розмір і місце (CSS), aria-hidden — підпис кнопки
// читає екранний диктор, іконка — прикраса.
// Атрибути svg іконки — спільні для createIcon і iconSvgHtml (аудит PR #596: перелік не розходиться).
const ICON_ATTRS: readonly (readonly [string, string])[] = [
  ['viewBox', '0 0 24 24'],
  ['fill', 'none'],
  ['stroke-width', String(LINE)],
  ['stroke-linecap', 'round'],
  ['stroke-linejoin', 'round'],
  ['aria-hidden', 'true'],
];

export function createIcon(name: IconName, cls: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', cls);
  for (const [k, v] of ICON_ATTRS) svg.setAttribute(k, v);
  svg.innerHTML = ICONS[name];
  return svg;
}

// п27.7 (ADR-0226, 245 (г)): та сама іконка рядком HTML — для кнопок, які рендер складає рядком (картка «Лабораторії»).
export function iconSvgHtml(name: IconName, cls: string): string {
  return '<svg class="' + cls + '"' + ICON_ATTRS.map(([k, v]) => ' ' + k + '="' + v + '"').join('') + '>' + ICONS[name] + '</svg>';
}

// Т.128: кнопка з іконкою перед підписом — svg і текстовий вузол створюються один раз, далі міняється
// лише текст (рендер панелі не перемальовує іконку); textContent кнопки — сам підпис (svg тексту не має).
export function setIconText(btn: HTMLElement, name: IconName, text: string): void {
  let label = btn.lastChild;
  if (btn.firstElementChild?.getAttribute('class') !== 'btn-icon' || label?.nodeType !== Node.TEXT_NODE) {
    btn.textContent = '';
    label = document.createTextNode('');
    btn.append(createIcon(name, 'btn-icon'), label);
  }
  if (label.textContent !== text) label.textContent = text;
}
