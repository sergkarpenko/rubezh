// П14.6 (ADR-0072): рамка панелей 9-slice — ліниве завантаження ассета
// assets/panel-frame.webp і перемикання шару відображення на border-image.
// Механізм — виключно CSS border-image (без JS-нарізки): slice-лінії —
// виміряні по фактичному ассету (числа — в index.html). Тепер (п39.4): тонка рамка Gemini 1298×710, slice 112
// з усіх боків. Раніше: 761×709 (П14.6), потім 1298×684 зі slice 265 / 345. repeat: stretch, БЕЗ fill
// (центральна зона відкидається — фон панелей лишається кодовим, рішення
// власника: рамка — не фон панелі). Успіх завантаження → клас .panel-frame
// на body + CSS-змінна --panel-frame-url; CSS (src/styles/) застосовує рамку
// ЛИШЕ під цим класом. Фолбек (ADR-0072, прецедент лого П13.4): при
// !loaded (headless/офлайн/без файла) панелі лишаються з чинною кодовою
// рамкою — тести від ассета не залежать, прогін без файлу зелений.
// Завантажувач інжектиться (патерн initUnitAtlas): модуль не знає
// DOM-глобалів поза document.body (клас/змінна), жодних rAF-анімацій
// (idle → 0 перерисовок, ADR-0029).

import panelFrameUrl from '../../assets/panel-frame.webp';
// п28.4 (ADR-0231): та сама рамка, перефарбована під теми «Світанок» і «Латунь і пара»
// (scripts/assets/theme_palette_t283.py frame — зсув відтінку OKLCH, як у змінних палітри src/styles/theme.css)
import panelFrameDawnUrl from '../../assets/panel-frame-dawn.webp';
import panelFrameBrassUrl from '../../assets/panel-frame-brass.webp';
// Т.705 (ADR-0348): «Полудень», «Лагуна», «Оранжерея» — тим самим генератором
import panelFrameNoonUrl from '../../assets/panel-frame-noon.webp';
import panelFrameLagoonUrl from '../../assets/panel-frame-lagoon.webp';
import panelFrameGardenUrl from '../../assets/panel-frame-garden.webp';
import type { ThemeId } from './theme';

/** Ассет рамки за темою (п28.4). */
export const PANEL_FRAME_URLS: Record<ThemeId, string> = {
  neon: panelFrameUrl,
  dawn: panelFrameDawnUrl,
  brass: panelFrameBrassUrl,
  noon: panelFrameNoonUrl,
  lagoon: panelFrameLagoonUrl,
  garden: panelFrameGardenUrl,
};

// Клас-прапорець готовності (друге джерело правди — CSS-селектори в src/styles/).
export const PANEL_FRAME_CLASS = 'panel-frame';

// CSS-змінна з URL ассета (ставиться на body разом з класом).
export const PANEL_FRAME_URL_VAR = '--panel-frame-url';

// Інжектований завантажувач: браузер — Image + onload; тести — мок
// (синхронний або «ніколи», патерн LoadUnitAtlas).
export type LoadPanelFrame = (url: string, onLoad: () => void) => void;

let panelFrameReady = false;
let frameTheme: ThemeId = 'neon';
let frameLoad: LoadPanelFrame | null = null;

// Рамка обраної теми (п28.4): нова картинка вантажиться тим самим завантажувачем; доки не готова —
// лишається попередня (на старті — кодова рамка); пізніша відповідь старої теми рамку не перебиває.
function loadFrame(): void {
  const theme = frameTheme;
  const url = PANEL_FRAME_URLS[theme];
  frameLoad?.(url, () => {
    if (theme !== frameTheme) return;
    panelFrameReady = true;
    // Змінну ставимо ДО класу: селектори під .panel-frame одразу бачать URL.
    document.body.style.setProperty(PANEL_FRAME_URL_VAR, 'url("' + url + '")');
    document.body.classList.add(PANEL_FRAME_CLASS);
  });
}

/** п28.4: рамка панелей під тему (виклик — із src/ui/theme.ts через onApply). */
export function setPanelFrameTheme(theme: ThemeId): void {
  if (theme === frameTheme) return;
  frameTheme = theme;
  loadFrame();
}

// Реєстрація завантажувача (і скидання стану — як initUnitAtlas: кожен тест
// ставить свій мок перед перевіркою фолбеку).
export function initPanelFrame(load: LoadPanelFrame): void {
  panelFrameReady = false;
  document.body.classList.remove(PANEL_FRAME_CLASS);
  frameLoad = load;
  loadFrame();
}

// Прапорець готовності (фолбек рамки — !isPanelFrameReady).
export function isPanelFrameReady(): boolean {
  return panelFrameReady;
}
