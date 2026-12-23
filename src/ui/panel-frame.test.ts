// П14.6 (ADR-0072): тести рамки панелей 9-slice — фолбек і перемикання.
// Контракти: (1) завантажувач «ніколи» → класу нема, панелі з кодовою рамкою
// (прогін без ассета зелений); (2) синхронний завантажувач → клас і
// CSS-змінна на body; (3) повторна ініціалізація скидає стан (патерн
// initUnitAtlas). DOM — мінімальний скелет: модуль чіпає лише body.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  PANEL_FRAME_CLASS,
  PANEL_FRAME_URLS,
  PANEL_FRAME_URL_VAR,
  initPanelFrame,
  isPanelFrameReady,
  setPanelFrameTheme,
  type LoadPanelFrame,
} from './panel-frame';

const never: LoadPanelFrame = () => undefined; // headless/офлайн/без файла

describe('П14.6 panel-frame: 9-slice рамка панелей', () => {
  beforeEach(() => {
    document.body.className = '';
    document.body.removeAttribute('style');
  });

  it('фолбек: без завантаження класу нема — панелі лишаються з кодовою рамкою', () => {
    initPanelFrame(never);
    expect(isPanelFrameReady()).toBe(false);
    expect(document.body.classList.contains(PANEL_FRAME_CLASS)).toBe(false);
    expect(document.body.style.getPropertyValue(PANEL_FRAME_URL_VAR)).toBe('');
  });

  it('успіх: синхронний завантажувач ставить клас і CSS-змінну на body', () => {
    const sync: LoadPanelFrame = (_url, onLoad) => {
      onLoad();
    };
    initPanelFrame(sync);
    expect(isPanelFrameReady()).toBe(true);
    expect(document.body.classList.contains(PANEL_FRAME_CLASS)).toBe(true);
    expect(document.body.style.getPropertyValue(PANEL_FRAME_URL_VAR)).toContain('panel-frame.webp');
  });

  it('повторна ініціалізація скидає стан (незалежні тести/сесії)', () => {
    const sync: LoadPanelFrame = (_url, onLoad) => {
      onLoad();
    };
    initPanelFrame(sync);
    initPanelFrame(never);
    expect(isPanelFrameReady()).toBe(false);
    expect(document.body.classList.contains(PANEL_FRAME_CLASS)).toBe(false);
  });

  // п28.4 (ADR-0231): рамка під тему — перефарбовані ассети; до завантаження лишається попередня
  it('тема: рамка своєї теми; пізня відповідь попередньої теми рамку не перебиває', () => {
    expect(new Set(Object.values(PANEL_FRAME_URLS)).size).toBe(6);
    expect(PANEL_FRAME_URLS.dawn).toContain('panel-frame-dawn');
    for (const id of ['brass', 'noon', 'lagoon', 'garden'] as const) expect(PANEL_FRAME_URLS[id]).toContain('panel-frame-' + id);
    const pending: [string, () => void][] = [];
    const later: LoadPanelFrame = (url, onLoad) => void pending.push([url, onLoad]);
    initPanelFrame(later); // чинна тема — запит рамки «Неон + латунь»
    setPanelFrameTheme('brass');
    expect(pending.map((p) => p[0])).toEqual([PANEL_FRAME_URLS.neon, PANEL_FRAME_URLS.brass]);
    pending[1]![1]();
    expect(document.body.style.getPropertyValue(PANEL_FRAME_URL_VAR)).toContain('panel-frame-brass');
    pending[0]![1](); // запізніла рамка чинної теми — ігнорується
    expect(document.body.style.getPropertyValue(PANEL_FRAME_URL_VAR)).toContain('panel-frame-brass');
    setPanelFrameTheme('brass'); // та сама тема — без нового запиту
    expect(pending).toHaveLength(2);
    setPanelFrameTheme('neon');
    pending[2]![1]();
    expect(document.body.style.getPropertyValue(PANEL_FRAME_URL_VAR)).toContain('panel-frame.webp');
  });

  it('тема до ініціалізації — запит одразу рамки цієї теми', () => {
    const urls: string[] = [];
    setPanelFrameTheme('dawn');
    initPanelFrame((url) => void urls.push(url));
    expect(urls).toEqual([PANEL_FRAME_URLS.dawn]);
    setPanelFrameTheme('neon');
  });
});
