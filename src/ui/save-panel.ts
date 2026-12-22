// пR.2 (ADR-0037): панель збереження (П5.3, ADR-0026) — винесено з main.ts без
// зміни поведінки. Ядро бачить лише абстракцію SlotStore (save.ts); тут —
// браузерний адаптер (localStorage, ключі rubezh.save.1..3), стан доступності
// сховища і DOM панелі слотів. Збереження вимкнене у тактичному бою
// (патерн П6.3, ADR-0026) і в повітряному бою перехоплення (П7.5).

import {
  SAVE_SLOTS,
  deserializeParty,
  eraseSlot,
  loadFromSlot,
  progressSnapshot,
  saveToSlot,
  serializeParty,
  slotMeta,
  type Party,
  type SlotStore,
} from '../core/save';
import { el } from './dom';
import { createIcon, type IconName } from './icons';
import { lang, t } from './i18n';
import { RuleError } from '../core/rules';
import { errorText } from './rule-text';
import { clockText } from './core-names';

// Залежності від шару застосунку (main.ts): читання стану і дії при збереженні/
// завантаженні. Панель не знає, як саме стан зберігається в застосунку.
export interface SavePanelDeps {
  getParty(): Party;
  adoptLoaded(p: Party): void; // прийняти завантажену партію у стан застосунку (adoptParty)
  inBattle(): boolean; // тактичний бій триває
  interceptBusy(): boolean; // перехоплення: погоня/бій
  isGameOver(): boolean; // банкрутство (ADR-0021)
  journal(text: string, cls?: string): void;
  renderAll(): void;
  // П12.2 (ADR-0065): успішне збереження — шар застосунку фіксує точку
  // «без незбережених змін» (підтвердження виходу, ADR-0026).
  onSaved?(slot: number): void;
  // Т.128 (ADR-0117, рішення власника): успішне «Завантажити» закриває вікно «Збереження».
  onLoaded?(): void;
  // Т.361 (рішення власника «Після кожної зміни»): партія на екрані і поза боєм — слот «Авто» можна писати
  canAutosave?(): boolean;
}

// Т.361: слот автозбереження — окремий ключ поза трьома ручними; «Продовжити» бере найсвіжіший з чотирьох
const AUTO_SLOT = 'auto';
export type SlotId = number | typeof AUTO_SLOT;
const AUTO_KEY = 'rubezh.save.' + AUTO_SLOT;

// Т.128 (ADR-0117, рішення власника — дослівно): рядок причини у вікні під час бою чи перехоплення
export interface SavePanel {
  render(): void;
  refresh(): void; // #1172: для renderAll — сховане вікно перебудовується, лише коли змінились самі слоти чи доступність кнопок
  save(slot: number): void;
  load(slot: SlotId): void;
  del(slot: SlotId): void;
  detectStorage(): void;
  isStorageOk(): boolean;
  slotsEmpty(): boolean; // П9.1: усі слоти (і «Авто», Т.361) порожні — перший візит (EARS Фази 9)
  latestSlot(): SlotId | null; // П12.2 (ADR-0065): останній активний слот для «Продовжити» (з Т.361 — і «Авто»)
  // Т.361: записати слот «Авто», якщо партія змінилась від попереднього запису (лише поза боєм — canAutosave)
  autosave(): void;
  // п56.7 (ADR-0303 п. 9, 20): слот — файлом; імпорт — рядок файла (перевірка deserializeParty, непорожній слот — після підтвердження)
  exportSlot(slot: SlotId): void;
  importText(slot: number, text: string): void;
}

// ADR-0026: сховище — localStorage, ключі rubezh.save.1..3. Ядро бачить лише
// абстракцію SlotStore (save.ts); тут — конкретний браузерний адаптер.
const store: SlotStore = {
  read: (slot) => {
    try {
      return localStorage.getItem('rubezh.save.' + slot);
    } catch {
      return null;
    }
  },
  write: (slot, data) => localStorage.setItem('rubezh.save.' + slot, data),
  remove: (slot) => localStorage.removeItem('rubezh.save.' + slot),
};

/** Порожній слот «Авто» — текст уже мовою інтерфейсу (не перевірка формату сейва, п57.3). */
class AutoEmptyError extends Error {}

// Т.361: слот «Авто» — той самий формат сейву, лише ключ інший; помилки сховища — тихо (як порожній слот)
function readAuto(): string | null {
  try {
    return localStorage.getItem(AUTO_KEY);
  } catch {
    return null;
  }
}

// п48.5 (Т.469, #857): savedAt — ISO з «Z» (toISOString, UTC); на екрані — «РРРР-ММ-ДД гг:хв» за часом пристрою.
// Зсув — getTimezoneOffset самої мітки (літній/зимовий час тієї дати). Мітка без поясу (Date читає її як місцеву)
// лишається як є (крім пропущеної години переходу на літній час; гра таких міток не пише — завжди toISOString);
// нерозібрана — перші 16 знаків, як до п48.5.
export function localStamp(savedAt: string): string {
  const d = new Date(savedAt);
  const ms = d.getTime();
  if (Number.isNaN(ms)) return savedAt.slice(0, 16).replace('T', ' ');
  return new Date(ms - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16).replace('T', ' ');
}

// Т.361: рядок метаданих слоту (той самий для ручних і «Авто»). п47.5 (Т.461, ADR-0287 п. 6): на екрані — значки
// доби, сіду, балансу й загону і дата «ДД.ММ гг:хв»; рядок Т.361 дослівно — aria-label і title мітки.
function metaParts(json: string): { text: string; chips: readonly (readonly [IconName | null, string])[] } {
  const m = slotMeta(json);
  const mnt = m.minute % 1440;
  const clock =
    t('save.day', { day: m.day }) + ' ' + String(Math.floor(mnt / 60)).padStart(2, '0') + ':' + String(mnt % 60).padStart(2, '0');
  const stamp = localStamp(m.savedAt);
  const text = t('save.meta', { clock, seed: m.seed, money: m.money, soldiers: m.aliveSoldiers, stamp });
  const date = stamp.length === 16 ? stamp.slice(8, 10) + '.' + stamp.slice(5, 7) + ' ' + stamp.slice(11) : stamp;
  return {
    text,
    chips: [
      ['end', clock],
      ['seed', String(m.seed)],
      ['finance', String(m.money)],
      ['squad', String(m.aliveSoldiers)],
      [null, date],
    ],
  };
}

// п47.5: вміст мітки слоту — префікс і значки з числами; підпис «Авто» — «Авто · <рядок>», як Т.361.
function fillMeta(meta: HTMLElement, json: string, prefix: string): void {
  const p = metaParts(json); // пошкоджений сейв — виняток тут, до зміни мітки
  const label = (prefix === '' ? '' : prefix + ' · ') + p.text;
  meta.textContent = prefix;
  meta.setAttribute('role', 'img');
  meta.setAttribute('aria-label', label);
  meta.title = label;
  meta.classList.add('slot-chips');
  for (const [icon, text] of p.chips) {
    const chip = document.createElement('span');
    chip.className = 'slot-chip';
    if (icon !== null) chip.appendChild(createIcon(icon, 'slot-chip-icon'));
    chip.append(text);
    meta.appendChild(chip);
  }
}

// п55.2 (Т.527): назва слоту в журналі — номер або «Авто» мовою інтерфейсу
const slotName = (slot: SlotId): string | number => (slot === AUTO_SLOT ? t('save.auto') : slot);

// п56.7 (ADR-0303 п. 9): ім'я файла — rubezh-<слот>-<доба як у чипі шапки>.json (rubezh-2-Д14.json, rubezh-2-D14.json)
export function exportName(slot: SlotId, json: string): string {
  return 'rubezh-' + String(slotName(slot)) + '-' + t('save.day', { day: slotMeta(json).day }) + '.json';
}

// п56.7 (ADR-0303 п. 20): меню «Поділитися», якщо браузер ділиться файлами (iOS / iPadOS, Safari macOS) — виклик синхронно
// в обробнику натискання; інакше — завантаження <a download> (Chromium, Android, Firefox). Відмову меню (AbortError) — мовчки.
type ShareNav = Partial<Pick<Navigator, 'canShare' | 'share'>>;
function deliverFile(file: File): void {
  const nav: ShareNav = navigator;
  if (nav.share !== undefined && nav.canShare?.({ files: [file] }) === true) {
    nav.share({ files: [file] }).catch((e: unknown) => {
      // AbortError — відмова меню; InvalidStateError — меню вже відкрите (подвійний тап): завантаження не потрібне
      if (!(e instanceof DOMException && (e.name === 'AbortError' || e.name === 'InvalidStateError'))) download(file);
    });
    return;
  }
  download(file);
}

function download(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// п71.2 (Т.675, ADR-0335 п. 2): кнопка слота — значок; словом підписано лише головну (`main`), слово решти — aria-label і
// title. Недоступна кнопка не показується (`hidden`; `disabled` лишається — фокус і клік на неї не йдуть).
function slotButton(id: string, icon: IconName, word: string, main: boolean, on: boolean, onclick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.id = id;
  b.appendChild(createIcon(icon, 'btn-glyph'));
  b.setAttribute('aria-label', word);
  b.title = word;
  b.className = main ? 'slot-main' : 'glyph';
  if (main) {
    const label = document.createElement('span');
    label.textContent = word;
    b.appendChild(label);
  }
  b.disabled = !on;
  b.hidden = !on;
  b.onclick = onclick;
  return b;
}

export function createSavePanel(deps: SavePanelDeps): SavePanel {
  // п55.2: заголовок і «Закрити» вікна — у скелеті index.html (п55.7); мовою інтерфейсу — звідси, якщо вікно є
  const dialog = document.getElementById('save-dialog');
  const head = dialog?.querySelector('h2');
  if (head) head.textContent = t('menu.save');
  const close = dialog?.querySelector('#btn-save-close');
  if (close) close.textContent = t('common.close');
  // Недоступний localStorage (приватний режим тощо) — повідомлення в UI (ADR-0026).
  let storageOk = true;
  // п56.7: імпорт у непорожній слот чекає підтвердження — тоді вікно показує питання замість слотів
  let pending: { slot: number; text: string } | null = null;
  // п56.7: рядок підсумку імпорту у вікні (журнал під вікном не видно) — до наступної перемальовки після дії
  let note: { text: string; cls: string } | null = null;
  let importSlot = 0;
  // аудит PR #976: одне поле вибору файла на сторінці, і коли панель створено вдруге (тести)
  const old = document.getElementById('save-import-file');
  const picker = old instanceof HTMLInputElement ? old : document.createElement('input');
  picker.type = 'file';
  picker.accept = '.json,application/json';
  picker.id = 'save-import-file';
  picker.hidden = true;
  picker.onchange = () => {
    const file = picker.files?.[0];
    const slot = importSlot;
    picker.value = '';
    if (file === undefined) return;
    file.text().then(
      (text) => importText(slot, text),
      () => importText(slot, '')
    );
  };
  (dialog ?? document.body).appendChild(picker);

  function detectStorage(): void {
    try {
      localStorage.setItem('rubezh.probe', '1');
      localStorage.removeItem('rubezh.probe');
      storageOk = true;
    } catch {
      storageOk = false;
    }
  }

  // #1172: сховане вікно на кожен тік розбирало сейв «Авто» двічі й перебудовувало рядки — ≈ чверть часу renderAll.
  // Мітку «Авто» (доба, баланс) сховане вікно не оновлює: відкриття («Меню») викликає повний render.
  let shown = '';
  const viewKey = (): string => {
    const slots = Array.from({ length: SAVE_SLOTS }, (_, i) => store.read(i + 1));
    return JSON.stringify([lang(), storageOk, deps.inBattle() || deps.interceptBusy(), deps.isGameOver(), readAuto() === null, slots]);
  };

  function refresh(): void {
    if (dialog?.classList.contains('hidden') === true && viewKey() === shown) return;
    renderSavePanel();
  }

  function renderSavePanel(): void {
    shown = viewKey();
    const box = el('save-panel');
    // Т.128: у вікні фокус не губиться — після перемальовки та сама кнопка (якщо активна), інакше «Закрити»
    const had = box.contains(document.activeElement) ? document.activeElement!.id : null;
    box.innerHTML = '';
    if (!storageOk) {
      box.innerHTML = '<div class="meta">' + t('save.noStorage') + '</div>';
      return;
    }
    // П7.5 (ADR-0026): збереження вимкнене і в повітряному бою — погоня/бій не переривається
    const busy = deps.inBattle() || deps.interceptBusy();
    // аудит PR #976: вікно закрито з питанням — питання знято, наступне відкриття показує слоти
    if (dialog?.classList.contains('hidden') === true) pending = null;
    if (pending !== null && !busy) {
      renderAsk(box, pending, had);
      return;
    }
    pending = null;
    if (note !== null) {
      const n = document.createElement('div');
      n.id = 'save-note';
      n.className = 'meta ' + note.cls;
      n.textContent = note.text;
      box.appendChild(n);
      note = null;
    }
    if (busy) {
      // Т.128: вікно з «Меню» відкривається і в бою — лишаються тільки «Експорт» зайнятих слотів (п71.2; до того решта — вимкнені), причина видна й на тачі (без title)
      const why = document.createElement('div');
      why.id = 'save-busy';
      why.className = 'meta';
      why.textContent = t('save.busy');
      box.appendChild(why);
    }
    for (let slot = 1; slot <= SAVE_SLOTS; slot++) {
      const row = document.createElement('div');
      row.className = 'save-row';
      const meta = document.createElement('span');
      meta.id = 'slot-' + slot;
      meta.className = 'meta';
      const json = store.read(slot);
      const empty = json === null;
      if (json === null) meta.textContent = '—';
      else {
        try {
          fillMeta(meta, json, '');
        } catch {
          meta.textContent = t('save.broken');
        }
      }
      const bLoad = slotButton('btn-load-' + slot, 'load', t('save.load'), !empty, !busy && !empty, () => loadSlot(slot));
      const bSave = slotButton('btn-save-' + slot, 'save', t('save.save'), empty, !busy && !deps.isGameOver(), () => saveSlot(slot));
      const bDel = slotButton('btn-del-' + slot, 'demolish', t('save.delete'), false, !busy && !empty, () => deleteSlot(slot));
      if (!empty) row.classList.add('slot-full');
      row.append(meta, bLoad, bSave, fileButtons(slot, json, busy), bDel);
      box.appendChild(row);
    }
    box.appendChild(autoRow(busy));
    if (had !== null) {
      const b = document.getElementById(had) as HTMLButtonElement | null;
      (b !== null && !b.disabled ? b : document.getElementById('btn-save-close'))?.focus();
    }
  }

  // Т.361: рядок слоту «Авто» — без «Зберегти» (пише гра сама після кожної зміни на мапі)
  function autoRow(busy: boolean): HTMLElement {
    const row = document.createElement('div');
    row.className = 'save-row';
    const meta = document.createElement('span');
    meta.id = 'slot-' + AUTO_SLOT;
    meta.className = 'meta';
    const json = readAuto();
    if (json === null) meta.textContent = t('save.auto') + ' · —';
    else {
      try {
        fillMeta(meta, json, t('save.auto'));
      } catch {
        meta.textContent = t('save.auto') + ' · ' + t('save.broken');
      }
    }
    const ready = !busy && json !== null;
    const bLoad = slotButton('btn-load-' + AUTO_SLOT, 'load', t('save.load'), true, ready, () => loadSlot(AUTO_SLOT));
    const bDel = slotButton('btn-del-' + AUTO_SLOT, 'demolish', t('save.delete'), false, ready, () => deleteSlot(AUTO_SLOT));
    row.append(meta, bLoad, fileButtons(AUTO_SLOT, json, busy), bDel);
    return row;
  }

  // п56.7 (ADR-0303 п. 9): «Експорт» та «Імпорт» — одна група: не вміщається в рядок слота — переходить другим рядком разом;
  // у «Авто» — лише «Експорт» (слот пише гра). Пошкоджений слот не експортується (доби для імені файла немає).
  function fileButtons(slot: SlotId, json: string | null, busy: boolean): HTMLElement {
    const group = document.createElement('span');
    group.className = 'save-file';
    const canExport = json !== null && readable(json);
    group.appendChild(slotButton('btn-export-' + slot, 'exportFile', t('save.export'), false, canExport, () => exportSlot(slot)));
    if (slot !== AUTO_SLOT) {
      const pick = (): void => {
        importSlot = slot;
        picker.click();
      };
      group.appendChild(slotButton('btn-import-' + slot, 'importFile', t('save.import'), false, !busy, pick));
    }
    return group;
  }

  function readable(json: string): boolean {
    try {
      slotMeta(json);
      return true;
    } catch {
      return false;
    }
  }

  // п56.7: питання «Замінити слот N партією з файла?» — «Імпорт» пише слот, «Скасувати» лишає як було
  function renderAsk(box: HTMLElement, ask: { slot: number; text: string }, had: string | null): void {
    const q = document.createElement('p');
    q.id = 'save-import-ask';
    q.textContent = t('save.importAsk', { slot: ask.slot });
    const actions = document.createElement('div');
    actions.className = 'dialog-actions';
    const yes = document.createElement('button');
    yes.id = 'btn-import-yes';
    yes.textContent = t('save.import');
    yes.onclick = () => {
      pending = null;
      writeImport(ask.slot, ask.text);
    };
    const no = document.createElement('button');
    no.id = 'btn-import-no';
    no.textContent = t('common.cancel');
    no.onclick = () => {
      pending = null;
      renderSavePanel();
      document.getElementById('btn-import-' + ask.slot)?.focus();
    };
    actions.append(yes, no);
    box.append(q, actions);
    // аудит PR #976: перемальовка з відкритим питанням лишає фокус на тій самій кнопці; перший показ — «Скасувати»
    (had === 'btn-import-yes' ? yes : no).focus();
  }

  function exportSlot(slot: SlotId): void {
    const json = slot === AUTO_SLOT ? readAuto() : store.read(slot);
    if (json === null || !readable(json)) return;
    deliverFile(new File([json], exportName(slot, json), { type: 'application/json' }));
  }

  // ADR-0303 п. 20: файл перевіряє чинне читання сейва (deserializeParty з міграціями); у слот — рядок файла як є
  function importText(slot: number, text: string): void {
    if (deps.inBattle() || deps.interceptBusy()) return;
    try {
      deserializeParty(text);
    } catch {
      const msg = t('save.notSave');
      deps.journal(msg, 'lose');
      note = { text: msg, cls: 'lose' };
      renderSavePanel();
      return;
    }
    if (store.read(slot) !== null) {
      pending = { slot, text };
      renderSavePanel();
      return;
    }
    writeImport(slot, text);
  }

  function writeImport(slot: number, text: string): void {
    try {
      store.write(slot, text);
      const msg = t('save.saved', { slot });
      deps.journal(msg);
      note = { text: msg, cls: '' };
    } catch (e) {
      const msg = t('save.saveFailed', { error: errorText(e) });
      deps.journal(msg, 'lose');
      note = { text: msg, cls: 'lose' };
    }
    renderSavePanel();
  }

  // Т.361: знімок партії (без ключів навчання, як «незбережені зміни») на момент останнього запису «Авто»
  let autoSnapshot: string | null = null;

  function autosave(): void {
    if (!storageOk || deps.canAutosave?.() !== true) return;
    if (deps.inBattle() || deps.interceptBusy() || deps.isGameOver()) return;
    // аудит PR #709: і серіалізація всередині try — помилка не перериває renderAll
    try {
      const party = deps.getParty();
      const snap = progressSnapshot(party);
      if (snap === autoSnapshot) return;
      localStorage.setItem(AUTO_KEY, serializeParty(party, new Date().toISOString()));
      autoSnapshot = snap;
    } catch {
      // переповнене сховище тощо — тихо: ручні слоти лишаються, наступна зміна спробує знову
    }
  }

  // ADR-0026: збереження лише на геосцені (місія не переривається).
  function saveSlot(slot: number): void {
    // П7.5 (ADR-0026): під час погоні/бою збереження вимкнене (патерн П6.3 — бій не переривається)
    if (deps.inBattle() || deps.isGameOver() || deps.interceptBusy()) return;
    try {
      saveToSlot(store, slot, deps.getParty(), new Date().toISOString());
      deps.journal(t('save.saved', { slot }));
      deps.onSaved?.(slot); // П12.2: точка «незбережених змін немає» (ADR-0026)
    } catch (e) {
      deps.journal(t('save.saveFailed', { error: errorText(e) }), 'lose');
    }
    renderSavePanel();
  }

  // п57.3 (#960, рішення п57.1): відмова з кодом (`RuleError`: порожній слот) і порожній «Авто» — мовою інтерфейсу;
  // будь-яка інша помилка завантаження (на ділі — перевірка формату сейва `deserializeParty`, текст ядра українською)
  // українською лишається з деталлю, англійською й німецькою — загальний «сейв пошкоджено».
  function loadErrorText(e: unknown): string {
    if (e instanceof RuleError || e instanceof AutoEmptyError || lang() === 'uk') return errorText(e);
    return t('save.damaged');
  }

  function loadSlot(slot: SlotId): void {
    if (deps.inBattle()) return;
    try {
      if (slot === AUTO_SLOT) {
        const json = readAuto();
        if (json === null) throw new AutoEmptyError(t('save.autoEmpty'));
        deps.adoptLoaded(deserializeParty(json));
      } else deps.adoptLoaded(loadFromSlot(store, slot));
      const party = deps.getParty();
      deps.journal(t('save.loaded', { slot: slotName(slot), clock: clockText(party.geo), money: party.econ.money }));
    } catch (e) {
      deps.journal(t('save.loadFailed', { error: loadErrorText(e) }), 'lose');
      deps.renderAll();
      return; // невдача — вікно лишається, рядок помилки — у журналі
    }
    deps.renderAll();
    deps.onLoaded?.();
  }

  function deleteSlot(slot: SlotId): void {
    if (deps.inBattle()) return;
    try {
      if (slot === AUTO_SLOT) {
        localStorage.removeItem(AUTO_KEY);
        // аудит PR #709: видалений слот з'являється знову лише після наступної зміни партії
        autoSnapshot = deps.canAutosave?.() === true ? progressSnapshot(deps.getParty()) : null;
      } else eraseSlot(store, slot);
      deps.journal(t('save.deleted', { slot: slotName(slot) }));
    } catch (e) {
      deps.journal('✗ ' + errorText(e), 'lose');
    }
    renderSavePanel();
  }

  // П9.1 (EARS Фази 9): перший візит — немає сейвів у жодному слоті.
  function slotsEmpty(): boolean {
    if (readAuto() !== null) return false; // Т.361
    for (let slot = 1; slot <= SAVE_SLOTS; slot++) {
      if (store.read(slot) !== null) return false;
    }
    return true;
  }

  // П12.2 (ADR-0065): «Продовжити» — останній активний слот (найпізніший
  // savedAt; за рівності — старший номер слота). Пошкоджені слоти пропускаємо
  // (метадані не читаються); без сейвів — null.
  function latestSlot(): SlotId | null {
    let best: SlotId | null = null;
    let bestAt = '';
    // Т.361: «Авто» — першим, тож за рівних міток перемагає ручний слот
    const slots: SlotId[] = [AUTO_SLOT];
    for (let slot = 1; slot <= SAVE_SLOTS; slot++) slots.push(slot);
    for (const slot of slots) {
      const json = slot === AUTO_SLOT ? readAuto() : store.read(slot);
      if (json === null) continue;
      try {
        const at = slotMeta(json).savedAt;
        if (best === null || at >= bestAt) {
          best = slot;
          bestAt = at;
        }
      } catch {
        continue; // пошкоджений слот — не кандидат на продовження
      }
    }
    return best;
  }

  return {
    render: renderSavePanel,
    refresh,
    save: saveSlot,
    load: loadSlot,
    del: deleteSlot,
    detectStorage,
    isStorageOk: () => storageOk,
    slotsEmpty,
    latestSlot,
    autosave,
    exportSlot,
    importText,
  };
}
