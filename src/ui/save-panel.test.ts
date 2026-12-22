// @vitest-environment jsdom
// пR.2: юніт-тести панелі збереження (src/ui/save-panel.ts, П5.3/ADR-0026).
// DOM-флоу панелі (зберегти → тіки → завантажити, вимкненість у бою) покрито
// main.ui.test.ts; тут — гілки помилок сховища (приватний режим, зламаний
// write/remove) і хелпер el (кидає на відсутньому елементі). Патерн Storage —
// як у main.ui.test.ts: jsdom у цьому середовищі не створює Storage.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createParty, serializeParty } from '../core/save';
import { createSavePanel, exportName, localStamp, type SavePanelDeps } from './save-panel';
import { el } from './dom';
import { setLang } from './i18n';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
}

const memoryStorage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage, configurable: true });
Object.defineProperty(window, 'localStorage', { value: memoryStorage, configurable: true });

function makeDeps(over: Partial<SavePanelDeps> = {}): SavePanelDeps {
  return {
    getParty: () => createParty(42),
    adoptLoaded: vi.fn(),
    inBattle: () => false,
    interceptBusy: () => false,
    isGameOver: () => false,
    journal: vi.fn(),
    renderAll: vi.fn(),
    ...over,
  };
}

function setupDom(): void {
  document.body.innerHTML = '<div id="save-panel"></div>';
}

beforeEach(() => {
  memoryStorage.clear();
  setupDom();
});

afterEach(() => {
  vi.restoreAllMocks(); // шпигуни setItem/removeItem не протікають у сусідні тести
});

describe('SavePanel: сховище недоступне (приватний режим)', () => {
  it('detectStorage бачить помилку — панель показує повідомлення, кнопок нема', () => {
    // setItem кидає — як приватний режим Safari
    vi.spyOn(memoryStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    const deps = makeDeps();
    const panel = createSavePanel(deps);
    panel.detectStorage();
    expect(panel.isStorageOk()).toBe(false);
    panel.render();
    expect(el('save-panel').textContent).toContain('Сховище недоступне');
    expect(el('save-panel').querySelector('button')).toBeNull();
  });

  it('detectStorage на робочому сховищі — isStorageOk=true', () => {
    const panel = createSavePanel(makeDeps());
    panel.detectStorage();
    expect(panel.isStorageOk()).toBe(true);
  });
});

describe('SavePanel: слоти', () => {
  it('render малює порожні слоти з вимкненим завантаженням/видаленням', () => {
    const panel = createSavePanel(makeDeps());
    panel.render();
    const saveBtn = el('btn-save-1') as HTMLButtonElement;
    const loadBtn = el('btn-load-1') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
    expect(loadBtn.disabled).toBe(true); // слот порожній
  });

  it('render вимикає збереження у бою і при перехопленні (патерн П6.3/П7.5)', () => {
    let inBattle = true;
    const panel = createSavePanel(makeDeps({ inBattle: () => inBattle, interceptBusy: () => true }));
    panel.render();
    expect((el('btn-save-1') as HTMLButtonElement).disabled).toBe(true);
    inBattle = false;
  });

  it('save+load: круговий цикл через справжні saveToSlot/loadFromSlot', () => {
    const adoptLoaded = vi.fn();
    const party = createParty(7);
    const deps = makeDeps({ getParty: () => party, adoptLoaded });
    const panel = createSavePanel(deps);
    panel.save(1);
    expect(localStorage.getItem('rubezh.save.1')).not.toBeNull();
    expect(deps.journal).toHaveBeenCalledWith('Збережено: слот 1.');
    // п47.5 (Т.461, ADR-0287 п. 6): ручний слот — без префікса, п'ять значків з числами (дата — без значка)
    panel.render();
    const slot = el('slot-1');
    expect(slot.getAttribute('role')).toBe('img');
    expect(slot.title).toBe(slot.getAttribute('aria-label'));
    expect(slot.getAttribute('aria-label')).toMatch(/^Д1 00:00 · сід 7 · \d+ · \d+ опер\. · /);
    expect(slot.firstChild).toBe(slot.querySelector('.slot-chip')); // без провідного тексту
    expect(slot.querySelectorAll('.slot-chip')).toHaveLength(5);
    expect(slot.querySelectorAll('.slot-chip svg')).toHaveLength(4);
    expect(slot.querySelectorAll('.slot-chip')[1].textContent).toBe('7');
    panel.load(1);
    expect(adoptLoaded).toHaveBeenCalledTimes(1);
    expect(deps.renderAll).toHaveBeenCalledTimes(1);
  });

  it('save при помилці write — журнал про невдачу, без кидка', () => {
    vi.spyOn(memoryStorage, 'setItem').mockImplementation(() => {
      throw new Error('disk full');
    });
    const deps = makeDeps();
    const panel = createSavePanel(deps);
    expect(() => panel.save(2)).not.toThrow();
    expect(deps.journal).toHaveBeenCalledWith('✗ Збереження не вдалось: disk full', 'lose');
  });

  it('delete при помилці remove — журнал про невдачу, без кидка', () => {
    memoryStorage.setItem('rubezh.save.3', '{}');
    vi.spyOn(memoryStorage, 'removeItem').mockImplementation(() => {
      throw new Error('locked');
    });
    const deps = makeDeps();
    const panel = createSavePanel(deps);
    expect(() => panel.del(3)).not.toThrow();
    expect(deps.journal).toHaveBeenCalledWith('✗ locked', 'lose');
  });

  it('пошкоджений JSON у слоті — мітка «пошкоджений слот», load не ламає панель', () => {
    memoryStorage.setItem('rubezh.save.1', 'не-json{');
    const deps = makeDeps();
    const panel = createSavePanel(deps);
    panel.render();
    expect(el('slot-1').textContent).toContain('пошкоджений слот');
  });

  it('getItem кидає — адаптер читає слот як порожній (гілка catch адаптера read)', () => {
    vi.spyOn(memoryStorage, 'getItem').mockImplementation(() => {
      throw new Error('read denied');
    });
    const panel = createSavePanel(makeDeps());
    panel.render();
    expect(el('slot-1').textContent).toBe('—'); // порожній, кнопки load/del вимкнені
    expect((el('btn-load-1') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('el (src/ui/dom.ts)', () => {
  it('кидає українську помилку на відсутньому елементі', () => {
    expect(() => el('нема-такого')).toThrow('Немає елемента #нема-такого');
  });
});

// П9.1 (EARS Фази 9): перший візит — усі 3 слоти порожні (сигнал для екрана «Як грати»).
describe('slotsEmpty (П9.1: перший візит)', () => {
  it('чисті слоти — true; після збереження — false; після видалення — знову true', () => {
    const panel = createSavePanel(makeDeps());
    panel.detectStorage();
    expect(panel.slotsEmpty()).toBe(true);
    panel.save(1);
    expect(panel.slotsEmpty()).toBe(false); // сейв у слоті 1 — не перший візит
    panel.del(1);
    expect(panel.slotsEmpty()).toBe(true);
  });
});

// П12.2 (ADR-0065): «Продовжити» — останній активний слот; onSaved — сигнал
// вдалого збереження (шар застосунку фіксує точку без незбережених змін).
describe('latestSlot / onSaved (П12.2, ADR-0065/0026)', () => {
  it('без сейвів — null; з сейвами — найпізніший savedAt; рівні мітки — старший слот', () => {
    const setSavedAt = (slot: number, at: string): void => {
      const data = JSON.parse(localStorage.getItem('rubezh.save.' + slot)!) as { savedAt: string };
      localStorage.setItem('rubezh.save.' + slot, JSON.stringify({ ...data, savedAt: at }));
    };
    const panel = createSavePanel(makeDeps());
    expect(panel.latestSlot()).toBeNull();
    panel.save(2);
    setSavedAt(2, '2026-01-01T00:00:00'); // фіксовані мітки — тест не залежить від реального годинника (time-bomb)
    expect(panel.latestSlot()).toBe(2);
    panel.save(1);
    setSavedAt(1, '2026-01-02T00:00:00'); // слот 1 пізніший
    expect(panel.latestSlot()).toBe(1);
    setSavedAt(1, '2025-12-31T00:00:00'); // слот 2 пізніший
    expect(panel.latestSlot()).toBe(2);
    setSavedAt(1, '2026-01-01T00:00:00'); // рівні мітки — переважає старший номер слота
    expect(panel.latestSlot()).toBe(2);
  });

  it('пошкоджений слот пропускається — latestSlot бачить лише читабельні сейви', () => {
    const panel = createSavePanel(makeDeps());
    panel.save(1);
    memoryStorage.setItem('rubezh.save.3', 'не-json{');
    expect(panel.latestSlot()).toBe(1);
  });

  it('onSaved спрацьовує лише після вдалого збереження (підтвердження виходу)', () => {
    const onSaved = vi.fn();
    const panel = createSavePanel(makeDeps({ onSaved }));
    panel.save(1);
    expect(onSaved).toHaveBeenCalledWith(1);
    vi.spyOn(memoryStorage, 'setItem').mockImplementation(() => {
      throw new Error('disk full');
    });
    panel.save(2);
    expect(onSaved).toHaveBeenCalledTimes(1); // невдалий сейв — без сигналу
  });
});

describe('слот «Авто» (Т.361, рішення власника «Після кожної зміни»)', () => {
  const AUTO = 'rubezh.save.auto';
  const setAutoAt = (at: string): void => {
    const data = JSON.parse(localStorage.getItem(AUTO)!) as { savedAt: string };
    localStorage.setItem(AUTO, JSON.stringify({ ...data, savedAt: at }));
  };

  it.each([
    ['стартовий екран чи сценарій', { canAutosave: () => false }],
    ['тактичний бій', { inBattle: () => true }],
    ['погоня чи бій перехоплювача', { interceptBusy: () => true }],
    ['кінець гри', { isGameOver: () => true }],
  ] as const)('не пише: %s (решта умов дозволяє запис)', (_, over) => {
    const panel = createSavePanel(makeDeps({ canAutosave: () => true, ...over }));
    panel.autosave();
    expect(localStorage.getItem(AUTO)).toBeNull();
    createSavePanel(makeDeps({ canAutosave: () => true })).autosave(); // ті самі умови без винятку — пише
    expect(localStorage.getItem(AUTO)).not.toBeNull();
  });

  it('серіалізація кидає — тихо, без кидка', () => {
    const party = createParty(7);
    (party.geo as unknown as { rng: unknown }).rng = () => 0; // rng без стану — serializeParty кидає (ADR-0026)
    const panel = createSavePanel(makeDeps({ getParty: () => party, canAutosave: () => true }));
    expect(() => panel.autosave()).not.toThrow();
    expect(localStorage.getItem(AUTO)).toBeNull();
  });

  it("після «Видалити» слот з'являється знову лише після зміни партії", () => {
    const party = createParty(7);
    const panel = createSavePanel(makeDeps({ getParty: () => party, canAutosave: () => true }));
    panel.autosave();
    panel.del('auto');
    panel.autosave(); // партія та сама
    expect(localStorage.getItem(AUTO)).toBeNull();
    party.econ.money += 5;
    panel.autosave();
    expect(localStorage.getItem(AUTO)).not.toBeNull();
  });

  it('без змін партії слот не переписується; зміна — новий запис', () => {
    const party = createParty(7);
    const panel = createSavePanel(makeDeps({ getParty: () => party, canAutosave: () => true }));
    panel.autosave();
    setAutoAt('2026-01-01T00:00:00');
    panel.autosave(); // та сама партія — мітка не змінилась
    expect((JSON.parse(localStorage.getItem(AUTO)!) as { savedAt: string }).savedAt).toBe('2026-01-01T00:00:00');
    party.econ.money += 5;
    panel.autosave();
    expect((JSON.parse(localStorage.getItem(AUTO)!) as { savedAt: string }).savedAt).not.toBe('2026-01-01T00:00:00');
  });

  it('помилка сховища — тихо, без кидка і без журналу; недоступне сховище — не пише', () => {
    const deps = makeDeps({ canAutosave: () => true });
    const panel = createSavePanel(deps);
    const spy = vi.spyOn(memoryStorage, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => panel.autosave()).not.toThrow();
    expect(deps.journal).not.toHaveBeenCalled();
    panel.detectStorage(); // приватний режим
    spy.mockRestore();
    panel.autosave();
    expect(localStorage.getItem(AUTO)).toBeNull();
  });

  it('рядок «Авто» у панелі: порожній — кнопки вимкнені; є запис — завантаження й видалення', () => {
    const adoptLoaded = vi.fn();
    const deps = makeDeps({ adoptLoaded, canAutosave: () => true });
    const panel = createSavePanel(deps);
    panel.render();
    expect(el('slot-auto').textContent).toBe('Авто · —');
    expect((el('btn-load-auto') as HTMLButtonElement).disabled).toBe(true);
    expect((el('btn-del-auto') as HTMLButtonElement).disabled).toBe(true);
    expect(document.getElementById('btn-save-auto')).toBeNull();
    panel.autosave();
    panel.render();
    // п47.5 (Т.461, ADR-0287 п. 6): на екрані — «Авто» і значки з числами; рядок Т.361 — aria-label і title
    expect(el('slot-auto').getAttribute('aria-label')).toMatch(
      /^Авто · Д\d+ \d\d:\d\d · сід \d+ · \d+ · \d+ опер\. · \d{4}-\d\d-\d\d \d\d:\d\d$/
    );
    expect(el('slot-auto').title).toBe(el('slot-auto').getAttribute('aria-label'));
    expect([...el('slot-auto').querySelectorAll('.slot-chip')].map((c) => c.textContent)).toEqual([
      expect.stringMatching(/^Д\d+ \d\d:\d\d$/),
      expect.stringMatching(/^\d+$/),
      expect.stringMatching(/^\d+$/),
      expect.stringMatching(/^\d+$/),
      expect.stringMatching(/^\d\d\.\d\d \d\d:\d\d$/),
    ]);
    expect(el('slot-auto').querySelectorAll('.slot-chip svg')).toHaveLength(4);
    (el('btn-load-auto') as HTMLButtonElement).click();
    expect(adoptLoaded).toHaveBeenCalledTimes(1);
    expect(deps.journal).toHaveBeenCalledWith(expect.stringMatching(/^Завантажено: слот Авто — /));
    (el('btn-del-auto') as HTMLButtonElement).click();
    expect(localStorage.getItem(AUTO)).toBeNull();
    expect(deps.journal).toHaveBeenCalledWith('Слот Авто видалено.');
  });

  it('у бою рядок «Авто» вимкнений; порожній чи пошкоджений слот не вантажиться', () => {
    const deps = makeDeps({ inBattle: () => true });
    const panel = createSavePanel(deps);
    memoryStorage.setItem(AUTO, 'не-json{');
    panel.render();
    expect(el('slot-auto').textContent).toBe('Авто · пошкоджений слот');
    expect((el('btn-load-auto') as HTMLButtonElement).disabled).toBe(true);
    const freeDeps = makeDeps();
    const free = createSavePanel(freeDeps);
    free.load('auto');
    memoryStorage.removeItem(AUTO);
    free.load('auto');
    expect(freeDeps.adoptLoaded).not.toHaveBeenCalled();
    expect(freeDeps.journal).toHaveBeenLastCalledWith('✗ Завантаження не вдалось: Слот Авто порожній', 'lose');
  });

  it('«Продовжити»: найсвіжіший з чотирьох; рівні мітки — ручний слот; «Авто» робить візит не першим', () => {
    const panel = createSavePanel(makeDeps({ canAutosave: () => true }));
    expect(panel.slotsEmpty()).toBe(true);
    panel.autosave();
    expect(panel.slotsEmpty()).toBe(false);
    expect(panel.latestSlot()).toBe('auto');
    setAutoAt('2026-01-02T00:00:00');
    panel.save(1);
    const one = JSON.parse(localStorage.getItem('rubezh.save.1')!) as { savedAt: string };
    localStorage.setItem('rubezh.save.1', JSON.stringify({ ...one, savedAt: '2026-01-01T00:00:00' }));
    expect(panel.latestSlot()).toBe('auto');
    setAutoAt('2026-01-01T00:00:00');
    expect(panel.latestSlot()).toBe(1);
  });
});

// п48.5 (Т.469, #857): дата слоту — за часом пристрою. Пояс підміняємо шпигуном getTimezoneOffset, тож тест
// не залежить від поясу раннера (localStamp зсуває мітку саме на getTimezoneOffset).
describe('SavePanel: дата слоту за місцевим часом', () => {
  const tz = (offset: number) => vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(offset);

  it('localStamp: UTC-мітка старого сейву — у місцевий час, зокрема через межу доби', () => {
    tz(-120); // UTC+2
    expect(localStamp('2026-12-12T16:51:30.123Z')).toBe('2026-12-12 18:51');
    tz(0);
    expect(localStamp('2026-12-12T16:51:30.123Z')).toBe('2026-12-12 16:51');
    tz(300); // UTC−5
    expect(localStamp('2026-01-01T02:05:00.000Z')).toBe('2025-12-31 21:05');
    tz(-330); // UTC+5:30
    expect(localStamp('2026-12-12T23:45:00.000Z')).toBe('2026-12-13 05:15');
  });

  it('localStamp: нерозібрана мітка — перші 16 знаків, як до п48.5; порожня — порожньо', () => {
    expect(localStamp('битий-рядок-мітки-xyz')).toBe('битий-рядок-мітк');
    expect(localStamp('')).toBe('');
  });

  it('localStamp: мітка без поясу — як записана (Date читає її як місцеву)', () => {
    expect(localStamp('2026-01-01T00:00:00')).toBe('2026-01-01 00:00');
  });

  it('значок дати й aria-label слоту — місцевий час, формат «ДД.ММ гг:хв» з п47.5', () => {
    const json = JSON.parse(
      (() => {
        createSavePanel(makeDeps({ getParty: () => createParty(7) })).save(1);
        return localStorage.getItem('rubezh.save.1')!;
      })()
    ) as { savedAt: string };
    localStorage.setItem('rubezh.save.1', JSON.stringify({ ...json, savedAt: '2026-12-12T16:51:00.000Z' }));
    tz(-120);
    createSavePanel(makeDeps()).render();
    const slot = el('slot-1');
    expect(slot.querySelectorAll('.slot-chip')[4].textContent).toBe('12.12 18:51');
    expect(slot.getAttribute('aria-label')).toMatch(/ · 2026-12-12 18:51$/);
  });
});

// п56.7 (ADR-0303 п. 9, 20): слот файлом — експорт (ім'я, «Поділитися» чи завантаження) та імпорт (перевірка, підтвердження)
describe('SavePanel: сейв файлом', () => {
  const party = (): string => serializeParty(createParty(7), '2026-12-16T10:00:00.000Z');

  it("ім'я файла — rubezh-<слот>-Д<доба>.json; «Авто» — назвою слота", () => {
    expect(exportName(2, party())).toBe('rubezh-2-Д1.json');
    expect(exportName('auto', party())).toBe('rubezh-Авто-Д1.json');
  });

  it('кнопки: порожній слот — «Експорт» вимкнено, «Імпорт» є; «Авто» — лише «Експорт»; у бою «Імпорт» вимкнено', () => {
    memoryStorage.setItem('rubezh.save.1', party());
    memoryStorage.setItem('rubezh.save.auto', party());
    let battle = false;
    const panel = createSavePanel(makeDeps({ inBattle: () => battle }));
    panel.render();
    const btn = (id: string): HTMLButtonElement => el(id) as HTMLButtonElement;
    expect(btn('btn-export-1').disabled).toBe(false);
    expect(btn('btn-export-2').disabled).toBe(true);
    expect(btn('btn-import-2').disabled).toBe(false);
    expect(btn('btn-export-auto').disabled).toBe(false);
    expect(document.getElementById('btn-import-auto')).toBeNull();
    expect(btn('btn-export-1').parentElement!.className).toBe('save-file');
    battle = true;
    panel.render();
    expect(btn('btn-import-1').disabled).toBe(true);
    expect(btn('btn-export-1').disabled).toBe(false);
  });

  it('пошкоджений слот не експортується', () => {
    memoryStorage.setItem('rubezh.save.3', '{"bad":1}');
    const panel = createSavePanel(makeDeps());
    panel.render();
    expect((el('btn-export-3') as HTMLButtonElement).disabled).toBe(true);
  });

  it('експорт без «Поділитися» — завантаження <a download> з рядком слота', async () => {
    const json = party();
    memoryStorage.setItem('rubezh.save.2', json);
    const blobs: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', { value: (b: Blob) => (blobs.push(b), 'blob:x'), configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: () => undefined, configurable: true });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    createSavePanel(makeDeps()).exportSlot(2);
    expect(names).toEqual(['rubezh-2-Д1.json']);
    expect(await blobs[0]!.text()).toBe(json);
  });

  it('експорт з «Поділитися» — navigator.share з файлом; відмова меню (AbortError) — без завантаження', async () => {
    memoryStorage.setItem('rubezh.save.1', party());
    const shared: File[] = [];
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', {
      value: (d: { files: File[] }) => (shared.push(...d.files), Promise.reject(new DOMException('no', 'AbortError'))),
      configurable: true,
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    try {
      createSavePanel(makeDeps()).exportSlot(1);
      expect(shared).toHaveLength(1); // синхронно в обробнику натискання (ADR-0303 п. 20)
      await Promise.resolve();
      await Promise.resolve();
      expect(shared.map((f) => f.name)).toEqual(['rubezh-1-Д1.json']);
      expect(click).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(navigator, 'canShare');
      Reflect.deleteProperty(navigator, 'share');
    }
  });

  it('імпорт у порожній слот — рядок файла як є і «Збережено: слот N.»', () => {
    const json = party();
    const deps = makeDeps();
    const panel = createSavePanel(deps);
    panel.render();
    panel.importText(2, json);
    expect(memoryStorage.getItem('rubezh.save.2')).toBe(json);
    expect(deps.journal).toHaveBeenCalledWith('Збережено: слот 2.');
    expect(el('save-note').textContent).toBe('Збережено: слот 2.');
  });

  it('не сейв — помилка, слот без змін', () => {
    memoryStorage.setItem('rubezh.save.1', party());
    const before = memoryStorage.getItem('rubezh.save.1');
    const deps = makeDeps();
    const panel = createSavePanel(deps);
    panel.render();
    for (const text of ['', 'hello', '{"a":1}', '[]']) panel.importText(1, text);
    expect(memoryStorage.getItem('rubezh.save.1')).toBe(before);
    expect(deps.journal).toHaveBeenCalledWith('✗ Це не файл збереження «Рубежа».', 'lose');
    expect(el('save-note').textContent).toBe('✗ Це не файл збереження «Рубежа».');
  });

  it('непорожній слот — питання; «Скасувати» лишає слот, «Імпорт» — замінює', () => {
    const old = serializeParty(createParty(1), '2026-12-01T10:00:00.000Z');
    const json = party();
    memoryStorage.setItem('rubezh.save.3', old);
    const panel = createSavePanel(makeDeps());
    panel.render();
    panel.importText(3, json);
    expect(el('save-import-ask').textContent).toBe('Замінити слот 3 партією з файла?');
    expect(document.getElementById('btn-save-1')).toBeNull();
    el('btn-import-no').click();
    expect(memoryStorage.getItem('rubezh.save.3')).toBe(old);
    expect(document.getElementById('save-import-ask')).toBeNull();
    panel.importText(3, json);
    el('btn-import-yes').click();
    expect(memoryStorage.getItem('rubezh.save.3')).toBe(json);
    expect(el('save-note').textContent).toBe('Збережено: слот 3.');
  });
});

it('SavePanel: вікно закрито з питанням імпорту — наступне відкриття показує слоти (аудит PR #976)', () => {
  document.body.innerHTML = '<section id="save-dialog"><div id="save-panel"></div></section>';
  memoryStorage.setItem('rubezh.save.1', serializeParty(createParty(1), ''));
  const panel = createSavePanel(makeDeps());
  panel.importText(1, serializeParty(createParty(2), ''));
  expect(document.getElementById('save-import-ask')).not.toBeNull();
  el('save-dialog').classList.add('hidden');
  panel.render();
  expect(document.getElementById('save-import-ask')).toBeNull();
  expect(document.getElementById('btn-save-1')).not.toBeNull();
});

describe('невдале завантаження мовою інтерфейсу (п57.3, #960)', () => {
  afterEach(() => setLang('uk'));

  function loadLines(lang: 'uk' | 'en' | 'de'): string[] {
    setLang(lang);
    memoryStorage.clear();
    const deps = makeDeps();
    const panel = createSavePanel(deps);
    memoryStorage.setItem('rubezh.save.1', 'не-json{');
    panel.load(1);
    panel.load(2);
    panel.load('auto');
    expect(deps.adoptLoaded).not.toHaveBeenCalled();
    return vi.mocked(deps.journal).mock.calls.map((c) => c[0]);
  }

  it('uk — деталь перевірки формату; en і de — загальний текст; порожні слоти — мовою інтерфейсу', () => {
    const [ukBroken, ukEmpty, ukAuto] = loadLines('uk');
    expect(ukBroken).toMatch(/^✗ Завантаження не вдалось: .+/);
    expect(ukBroken).not.toBe('✗ Завантаження не вдалось: сейв пошкоджено');
    expect([ukEmpty, ukAuto]).toEqual(['✗ Завантаження не вдалось: Слот 2 порожній', '✗ Завантаження не вдалось: Слот Авто порожній']);
    expect(loadLines('en')).toEqual([
      '✗ Load failed: the save is damaged',
      '✗ Load failed: Slot 2 is empty',
      '✗ Load failed: The Auto slot is empty',
    ]);
    expect(loadLines('de')).toEqual([
      '✗ Laden fehlgeschlagen: Spielstand beschädigt',
      '✗ Laden fehlgeschlagen: Slot 2 ist leer',
      '✗ Laden fehlgeschlagen: Der Auto-Slot ist leer',
    ]);
  });
});

// п71.2 (Т.675, ADR-0335 п. 2)
describe('SavePanel: словом — головна кнопка слота, решта — значки, недоступних не видно', () => {
  const shown = (slot: string): string[] =>
    [...document.getElementById('slot-' + slot)!.parentElement!.querySelectorAll('button')].filter((b) => !b.hidden).map((b) => b.id);
  const btn = (id: string): HTMLButtonElement => document.getElementById(id) as HTMLButtonElement;

  it('порожній слот — «Зберегти» й імпорт; зайнятий — «Завантажити» і чотири значки, «зберегти» й «видалити» не поруч', () => {
    const panel = createSavePanel(makeDeps());
    panel.render();
    expect(shown('1')).toEqual(['btn-save-1', 'btn-import-1']);
    expect(shown('auto')).toEqual([]);
    expect(btn('btn-save-1').textContent).toBe('Зберегти');
    panel.save(1);
    expect(shown('1')).toEqual(['btn-load-1', 'btn-save-1', 'btn-export-1', 'btn-import-1', 'btn-del-1']);
    expect(shown('1').map((id) => btn(id).textContent)).toEqual(['Завантажити', '', '', '', '']);
    const words = ['Завантажити', 'Зберегти', 'Експорт', 'Імпорт', 'Видалити'];
    expect(shown('1').map((id) => btn(id).getAttribute('aria-label'))).toEqual(words);
    expect(shown('1').map((id) => btn(id).title)).toEqual(words);
    expect(shown('1').every((id) => btn(id).querySelector('svg') !== null)).toBe(true);
  });

  it('у бою лишається лише експорт зайнятого слота; після кінця партії зберегти не можна', () => {
    memoryStorage.setItem('rubezh.save.1', serializeParty(createParty(42), '2026-12-22T00:00:00.000Z'));
    createSavePanel(makeDeps({ inBattle: () => true })).render();
    expect(shown('1')).toEqual(['btn-export-1']);
    expect(shown('2')).toEqual([]);
    createSavePanel(makeDeps({ isGameOver: () => true })).render();
    expect(shown('1')).toEqual(['btn-load-1', 'btn-export-1', 'btn-import-1', 'btn-del-1']);
    expect(shown('2')).toEqual(['btn-import-2']);
  });
});

describe('#1172: refresh — сховане вікно не перебудовується без потреби', () => {
  it('сховане: та сама картина — ті самі вузли; запис слота, бій чи кінець гри — перебудова; відкрите — щоразу', () => {
    document.body.innerHTML = '<div id="save-dialog" class="hidden"><div id="save-panel"></div></div>';
    let battle = false;
    let over = false;
    const panel = createSavePanel(makeDeps({ inBattle: () => battle, isGameOver: () => over }));
    const node = (): Element => document.getElementById('btn-save-1')!;
    // чи перебудував refresh рядки слотів
    const rebuilt = (): boolean => {
      const before = document.getElementById('btn-save-1');
      panel.refresh();
      return node() !== before;
    };
    expect(rebuilt(), 'перший показ').toBe(true);
    expect(rebuilt(), 'без змін').toBe(false);
    const auto = (day: number): void => {
      const p = createParty(42);
      p.geo.minute = (day - 1) * 1440;
      memoryStorage.setItem('rubezh.save.auto', serializeParty(p, '2026-12-22T10:00:00.000Z'));
    };
    auto(2);
    expect(rebuilt(), "«Авто» з'явився").toBe(true);
    auto(3);
    expect(rebuilt(), '«Авто» переписано').toBe(false);
    memoryStorage.setItem('rubezh.save.2', serializeParty(createParty(42), '2026-12-22T10:00:00.000Z'));
    expect(rebuilt(), 'слот 2 записано').toBe(true);
    battle = true;
    expect(rebuilt(), 'бій').toBe(true);
    battle = false;
    expect(rebuilt(), 'після бою').toBe(true);
    over = true;
    expect(rebuilt(), 'кінець гри').toBe(true);
    // відкриття («Меню») — повний render: мітка «Авто» свіжа
    panel.render();
    expect(el('slot-auto').getAttribute('aria-label')).toContain('Д3');
    document.getElementById('save-dialog')!.classList.remove('hidden');
    expect(rebuilt(), 'відкрите вікно').toBe(true);
  });
});
