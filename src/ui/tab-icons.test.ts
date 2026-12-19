// П14.6 (ADR-0072), Т.123 (ADR-0114), п52.4 (Т.498, ADR-0293): тести іконок вкладок — значки атласу Gemini,
// контракти DOM. Перевіряється: decorateTabButtons ставить span.tab-ic першою
// дитиною кожної кнопки #log-tabs, текст кнопок (контракт
// textContent уроку П11.6) не змінюється, виклик idempotent, невідомі ключі
// пропускаються.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { decorateIcons, decorateTabButtons } from './tab-icons';
import { JOURNAL_ICON_IDS } from './journal-icon';
import { setIconText } from './icons';

const STRIP = `
<div id="log-tabs">
  <button class="active" data-filter="all" id="log-tab-all">Усе</button>
  <button data-filter="geo" id="log-tab-geo">Геосцена</button>
  <button data-filter="econ" id="log-tab-econ">Економіка</button>
  <button data-filter="battle" id="log-tab-battle">Бій</button>
  <button data-filter="base" id="log-tab-base">Вузол</button>
  <button data-filter="unknown" id="log-tab-x">Інше</button>
</div>`;

describe('П14.6, Т.123 tab-icons: векторні іконки вкладок', () => {
  beforeEach(() => {
    document.body.innerHTML = STRIP;
  });

  it('порядок клітинок атласу journal-icons.png — як у конвертері (зліва направо)', () => {
    expect(JOURNAL_ICON_IDS).toEqual(['all', 'geo', 'econ', 'battle', 'base']); // п28.2: без вкладок колонки
  });

  it('decorate: span.tab-ic (клітинка атласу) першою дитиною кожної відомої кнопки, textContent не змінюється', () => {
    const before = Array.from(document.querySelectorAll('#log-tabs button')).map((b) => b.textContent);
    decorateTabButtons();
    decorateIcons(); // main.ts кличе обидва: data-icon на значку додав би svg поверх клітинки атласу
    const known = Array.from(document.querySelectorAll<HTMLButtonElement>('#log-tabs button')).filter(
      (b) => b.dataset.filter !== 'unknown'
    );
    expect(known.length).toBe(5);
    const cells = new Set<string>();
    for (const b of known) {
      const cv = b.querySelector<HTMLElement>('span.tab-ic');
      expect(cv).not.toBeNull();
      expect(b.firstChild).toBe(cv);
      expect(cv?.dataset.cell).toBe(b.dataset.filter);
      expect(cv?.style.backgroundImage).toContain('journal-icons');
      expect(cv?.style.width).toBe('24px'); // п65.2 (ADR-0325): було 18 px
      expect(cv?.style.backgroundSize).toBe('120px 24px'); // атлас 5 клітинок
      const idx = JOURNAL_ICON_IDS.indexOf(b.dataset.filter as (typeof JOURNAL_ICON_IDS)[number]);
      expect(cv?.style.backgroundPosition).toBe(`${-idx * 24}px 0px`); // клітинка — за порядком атласу
      expect(cv?.getAttribute('aria-hidden')).toBe('true');
      expect(cv?.querySelector('svg')).toBeNull();
      cells.add(cv?.style.backgroundPosition ?? '');
    }
    expect(cells.size).toBe(5); // кожній вкладці — своя клітинка
    const after = Array.from(document.querySelectorAll('#log-tabs button')).map((b) => b.textContent);
    expect(after).toEqual(before); // DOM-контракти П11.6: текст недоторканий
  });

  it('невідома вкладка лишається без іконки; повторний виклик не дублює', () => {
    decorateTabButtons();
    decorateTabButtons();
    const unknown = document.getElementById('log-tab-x') as HTMLButtonElement;
    expect(unknown.querySelector('.tab-ic')).toBeNull();
    const geo = document.getElementById('log-tab-geo') as HTMLButtonElement;
    expect(geo.querySelectorAll('.tab-ic').length).toBe(1);
  });
});

describe('Т.128 (ADR-0117): іконки заголовків панелей і кнопок', () => {
  beforeEach(() => {
    document.body.innerHTML =
      '<h2 data-icon="probe">Сенсорна сітка</h2><h2 data-icon="немає">Інше</h2><h2>Без іконки</h2>' +
      '<div id="m"><button id="b" data-icon="save">Збереження</button></div>';
  });

  it('decorateIcons: svg.h-icon першою дитиною заголовка, кнопці — svg.btn-icon; текст той самий; невідома назва і заголовок без атрибута — без іконки; повтор не дублює', () => {
    decorateIcons();
    decorateIcons();
    const [h1, h2, h3] = [...document.querySelectorAll('h2')];
    expect(h1!.firstElementChild?.getAttribute('class')).toBe('h-icon');
    expect(h1!.querySelectorAll('svg').length).toBe(1);
    expect(h1!.textContent).toBe('Сенсорна сітка');
    expect(h2!.querySelector('svg')).toBeNull();
    expect(h3!.querySelector('svg')).toBeNull();
    const b = document.getElementById('b')!;
    expect(b.firstElementChild?.getAttribute('class')).toBe('btn-icon');
    expect(b.querySelectorAll('svg').length).toBe(1);
    expect(b.textContent).toBe('Збереження');
  });

  it('decorateIcons(root): лише всередині кореня', () => {
    decorateIcons(document.getElementById('m')!);
    expect(document.querySelector('h2 svg')).toBeNull();
    expect(document.querySelector('#b svg.btn-icon')).not.toBeNull();
  });

  it('setIconText: іконка створюється один раз, далі міняється лише текст (той самий вузол svg); чужий вміст кнопки замінюється', () => {
    const b = document.createElement('button');
    b.textContent = 'Найм';
    setIconText(b, 'roster', 'Вербувати оперативника (100)');
    const svg = b.firstElementChild;
    expect(svg?.getAttribute('class')).toBe('btn-icon');
    expect(b.textContent).toBe('Вербувати оперативника (100)');
    setIconText(b, 'roster', 'Вербувати оперативника (120)');
    expect(b.firstElementChild).toBe(svg); // svg не перемальовано
    expect(b.childNodes.length).toBe(2);
    expect(b.textContent).toBe('Вербувати оперативника (120)');
  });
});
