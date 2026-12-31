// П13.2 (ADR-0066): вертикальний тулбар бойових дій збоку — замість нижньої
// смуги кнопок (#bcontrols вилучено з index.html). Модуль шару відображення
// (ADR-0037): будує плитки у #btoolbar з векторними іконками (Т.123, ADR-0114;
// до того — піксель-матриці 12 × 12) і диспетчеризує кліки у дії бою (main.ts).
// Стан плиток (disabled, причини, .armed) оновлює renderBattle (src/ui/battle.ts)
// за стабільними id (контракт DOM-тестів, урок П11.6). Стиль — style-references
// («П13.2»): темно-сірі плитки, неонові акценти #00E5FF/#FF2E88, білі силуети.

import {
  EVAC_AP_COST,
  JAM_AP_COST,
  JAM_RADIUS,
  MOLE_AP,
  MOLE_RANGE,
  DEMON_ANSWERS_IN_PLAY,
  SKYLARK_AP,
  SKYLARK_TURNS,
  SKYLARK_VISION,
  SMOKE_AP_COST,
  SMOKE_RANGE,
  SMOKE_TURNS,
  GRENADE_AP_COST,
  GRENADE_DAMAGE,
  GRENADE_RANGE,
  HEAL_AP_COST,
  HEAL_AMOUNT,
  OVERWATCH_AP_COST,
  PLANT_AP_COST,
  RIFLE,
  STIM_AP_BONUS,
  type Weapon,
} from '../core/combat';
import { PATROL_QUIET_TURNS } from '../core/ai-bot';
import { BLINK_AP } from '../core/enemies';
import { itemEffect } from './effects';
import { createIcon, type IconName } from './icons';
import { t, type Key } from './i18n';

// Ідентифікатори дій тулбара — чинні дії бою (src/ui/battle.ts + input/
// auto-battle); «Авто»/«Стоп» — перемикач авто-бою (П13.3, ADR-0067).
// Т.71 (ADR-0075): «Евакуація» — між гранатою і кінцем ходу.
// п16.4 (ADR-0147, рішення власника «А»): «Роль» — одна плитка дії ролі між гранатою і евакуацією;
// підпис, іконку і ціну за роллю вибраного бійця ставить renderBattle (src/ui/roles.ts).
// п22.7 (ADR-0189, рішення власника «А. Плитка «Стимул»»): «Стимул» — між гранатою і роллю; видно лише в бою,
// де в когось із загону є стимулятор (як «Евакуація» без зони) — бій без них має чинні плитки.
// п26.3 (ADR-0215; ADR-0213 п. 13, рішення власника «Плитка поруч з «Авто»»): «Позиція» — перемикач дозору з укриттям
// для «Авто» одразу під ним; стан і підсвітку ставить renderBattle.
// п29.10 (ADR-0244; рішення власника «Плитка зброї + «Тактика»»): «Снаряд» / «Струмінь» — плитка важкої зброї
// вибраного бійця (підпис, іконка й ціна — за його зброєю, як «Роль»), «Тактика» — картка з «Шашкою» і «Глушником»;
// обидві — між «Стимулом» і «Роллю», видно лише в бою, де така зброя чи витратник є в когось із загону.
export type ToolbarActionId =
  | 'snap'
  | 'aimed'
  | 'auto'
  | 'ow'
  | 'medkit'
  | 'grenade'
  | 'stim'
  | 'heavy'
  | 'tactics'
  | 'smoke'
  | 'jammer'
  | 'web'
  | 'blink'
  | 'skylark'
  | 'mole'
  | 'role'
  | 'plant'
  | 'evac'
  | 'end'
  | 'auto-battle'
  | 'position';

export interface ToolbarAction {
  id: ToolbarActionId;
  btnId: string; // стабільний id плитки — той самий, що був у нижній смузі (контракт тестів)
  label: string; // короткий підпис на плитці
  hint: string; // базовий тултіп (AP/клавіша) — причину блокування дописує battle.ts (П6.14)
  icon: IconName; // векторна іконка (Т.123, ADR-0114) — src/ui/icons.ts
}

// П12.5 (ADR-0065): підказки режимів пострілу — числа ТІЛЬКИ з констант
// RIFLE (combat.ts, одне місце правди): AP, множник точності, кількість куль.
// п20.4 (аудит PR #531): числа — зброї вибраного бійця (battle.ts); без вибору — «Гарт».
export function fireModeHint(mode: 'snap' | 'aimed' | 'auto', key: string, w: Weapon = RIFLE): string {
  const m = w.modes[mode];
  // п20.5 (кандидат 205 д; рішення власника «Так, кома»): множник з комою, як у «Дослідженні» й меню
  return t('tb.fireMode', { ap: m.apCost, mult: String(m.accuracyMod).replace('.', t('newGame.decimal')), n: m.shots, key });
}

// Перелік дій — за чинними діями бою (src/ui/battle.ts): режими пострілу,
// дозор, витратники (П11.6, ADR-0058), кінець ходу, авто-бій (П13.3, ADR-0067
// — підпис «Авто» міняється на «Стоп» у renderBattle за станом драйвера).
// П12.5 (ADR-0065): усі числа механіки — з констант каталогів (combat.ts),
// текст не дублює числа руками.
// п33.5: підказка плитки «Заряд»; п36.7 — у фіналі «Зірвати ритуал» плитку перейменовує renderBattle («Коло»)
export const plantHint = (): string => t('tb.plant', { ap: PLANT_AP_COST });

// п55.4а (Т.529): підпис і підказка — гетерами, мовою інтерфейсу на мить звертання (не імпорту)
function act(id: ToolbarActionId, label: Key, hint: () => string, icon: IconName): ToolbarAction {
  return {
    id,
    btnId: 'btn-' + id,
    get label() {
      return t(label);
    },
    get hint() {
      return hint();
    },
    icon,
  };
}

export const TOOLBAR_ACTIONS: readonly ToolbarAction[] = [
  act('snap', 'tb.snap', () => fireModeHint('snap', '1'), 'snap'),
  act('aimed', 'tb.aimed', () => fireModeHint('aimed', '2'), 'aimed'),
  act('auto', 'tb.auto', () => fireModeHint('auto', '3'), 'auto'),
  act('ow', 'tb.ow', () => t('tb.owHint', { ap: OVERWATCH_AP_COST }), 'ow'),
  act('medkit', 'tb.medkit', () => t('tb.medkitHint', { ap: HEAL_AP_COST, hp: HEAL_AMOUNT }), 'medkit'),
  act(
    'grenade',
    'tb.grenade',
    () => t('tb.grenadeHint', { ap: GRENADE_AP_COST, min: GRENADE_DAMAGE[0], max: GRENADE_DAMAGE[1], range: GRENADE_RANGE }),
    'grenade'
  ),
  act('stim', 'tb.stim', () => t('tb.stimHint', { n: STIM_AP_BONUS }), 'stim'),
  act('heavy', 'tb.heavy', () => t('tb.heavyHint'), 'shell'),
  act('tactics', 'tb.tactics', () => t('tb.tacticsHint'), 'tactics'),
  act('role', 'role.tile', () => t('role.hint'), 'dash'),
  // п33.5 (Т.347; рішення власника): «Заряд» — лише в «Диверсії» (видимість ставить renderBattle)
  act('plant', 'tb.plantLabel', plantHint, 'charge'),
  // Т.91 (рішення власника 21.11.2026, кандидат 100): премії немає лише коли евакуйовано всіх, хто лишився на полі —
  // часткова евакуація з перемогою решти премію дає (missionOutcome, ADR-0075)
  act('evac', 'tb.evac', () => t('tb.evacHint', { ap: EVAC_AP_COST }), 'evac'),
  act('end', 'tb.end', () => t('tb.endHint'), 'end'),
  act('auto-battle', 'tb.autoBattle', () => t('tb.autoBattleHint'), 'auto-battle'),
  act('position', 'tb.position', () => t('tb.positionHint', { n: PATROL_QUIET_TURNS }), 'position'),
];

// п29.10 (ADR-0244): кнопки картки «Тактика» — та сама диспетчеризація onAction
export const TACTICS_ACTIONS: readonly ToolbarAction[] = [
  act('smoke', 'tb.smoke', () => t('tb.smokeHint', { ap: SMOKE_AP_COST, range: SMOKE_RANGE, n: SMOKE_TURNS }), 'smoke'),
  act('jammer', 'tb.jammer', () => t('tb.jammerHint', { ap: JAM_AP_COST, r: JAM_RADIUS }), 'jammer'),
  // п75.4 (ADR-0352 п. 11, 22): вироби зі здобичі
  act('web', 'item.web', () => itemEffect('web') + t('tb.key', { key: 'T' }), 'web'),
  act('blink', 'item.blink', () => itemEffect('blink') + t('tb.key', { key: 'B' }), 'blink'),
  // ADR-0366 п. 17; ADR-0379 п. 14 (в), 17: кінець речень про відповіді демонів — разом з їх увімкненням (п90.4)
  act(
    'skylark',
    'item.skylark',
    () =>
      t(DEMON_ANSWERS_IN_PLAY ? 'tb.skylarkHintShot' : 'tb.skylarkHint', { ap: SKYLARK_AP, t: SKYLARK_TURNS, r: SKYLARK_VISION }) +
      t('tb.key', { key: 'F' }),
    'skylark'
  ),
  // ADR-0368 п. 40
  act(
    'mole',
    'item.mole',
    () =>
      t(DEMON_ANSWERS_IN_PLAY ? 'tb.moleHintFly' : 'tb.moleHint', {
        ap: MOLE_AP,
        range: MOLE_RANGE,
        min: GRENADE_DAMAGE[0],
        max: GRENADE_DAMAGE[1],
      }) + t('tb.key', { key: 'X' }),
    'mole'
  ),
];

// Т.33: клавіша і ціна в AP — у кутках плитки (висота плитки без змін); ціни — з констант ядра.
export const TILE_KEY: Partial<Record<ToolbarActionId, string>> = {
  snap: '1',
  aimed: '2',
  auto: '3',
  ow: 'O',
  medkit: 'M',
  grenade: 'G',
  stim: 'S',
  heavy: 'H', // п29.10
  smoke: 'D',
  jammer: 'J',
  web: 'T', // п75.4 (ADR-0352 п. 11)
  blink: 'B', // ADR-0352 п. 22
  skylark: 'F', // ADR-0366 п. 17
  mole: 'X', // ADR-0368 п. 40
  role: 'R',
  plant: 'C', // п33.5
  evac: 'V',
  end: 'E',
  position: 'P', // п26.3: рішення власника «P (Рекомендовано)»
};
const ITEM_AP: Partial<Record<ToolbarActionId, number>> = {
  ow: OVERWATCH_AP_COST,
  medkit: HEAL_AP_COST,
  grenade: GRENADE_AP_COST,
  stim: 0,
  smoke: SMOKE_AP_COST,
  jammer: JAM_AP_COST,
  web: GRENADE_AP_COST,
  blink: BLINK_AP,
  skylark: SKYLARK_AP,
  mole: MOLE_AP,
  plant: PLANT_AP_COST,
  evac: EVAC_AP_COST,
};

export interface ToolbarDeps {
  onAction(id: ToolbarActionId): void;
}

// Створити тулбар у контейнері: плитки будуються один раз (розмітка статична,
// стан оновлює battle.ts за id). Клік плитки → onAction з id дії.
export function createToolbar(root: HTMLElement, deps: ToolbarDeps): void {
  for (const a of TOOLBAR_ACTIONS) root.appendChild(tile(a, deps));
  // п29.10 (ADR-0244): картка «Тактика» — поруч із плиткою; видимість і стан кнопок ставить renderBattle
  const card = document.createElement('div');
  card.id = 'btactics';
  card.className = 'tb-card';
  card.hidden = true;
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', t('tb.tactics'));
  for (const a of TACTICS_ACTIONS) card.appendChild(tile(a, deps));
  root.appendChild(card);
}

/** п55.7 (Т.532): мову перемкнено — назви й підказки плиток наново (стан і обробники лишаються; підказку блокування
 *  в бою ставить наступний renderBattle). */
export function relangToolbar(root: HTMLElement): void {
  for (const a of [...TOOLBAR_ACTIONS, ...TACTICS_ACTIONS]) {
    const b = root.querySelector<HTMLButtonElement>('#' + a.btnId);
    if (b === null) continue;
    delete b.dataset.hint; // базова підказка, яку renderBattle запам'ятовує до доповнення причиною, — наново з нової
    b.title = a.hint;
    b.setAttribute('aria-label', a.label);
    const cap = b.querySelector('.tb-cap');
    if (cap !== null) cap.textContent = a.label;
  }
  root.querySelector('#btactics')?.setAttribute('aria-label', t('tb.tactics'));
}

function tile(a: ToolbarAction, deps: ToolbarDeps): HTMLButtonElement {
  const b = document.createElement('button');
  b.id = a.btnId;
  b.type = 'button';
  b.dataset.action = a.id;
  b.title = a.hint;
  b.setAttribute('aria-label', a.label);
  const icon = createIcon(a.icon, 'tb-icon');
  icon.dataset.icon = a.icon; // п16.4: плитка «Роль» міняє іконку за роллю — renderBattle звіряє з цим
  const cap = document.createElement('span');
  cap.className = 'tb-cap';
  cap.textContent = a.label;
  b.append(icon, cap);
  const ap = a.id === 'snap' || a.id === 'aimed' || a.id === 'auto' ? RIFLE.modes[a.id].apCost : ITEM_AP[a.id];
  // п16.4: ціну плитки ролі ставить renderBattle за роллю вибраного — тут порожній куток; п29.10 — і плитки зброї
  const apText = a.id === 'role' || a.id === 'heavy' ? '' : ap === undefined ? undefined : ap + ' AP';
  for (const [cls, text] of [['tb-ap', apText] as const, ['tb-key', TILE_KEY[a.id]] as const]) {
    if (text === undefined) continue;
    const c = document.createElement('span');
    c.className = cls;
    c.textContent = text;
    b.append(c);
  }
  b.onclick = () => deps.onAction(a.id);
  return b;
}
