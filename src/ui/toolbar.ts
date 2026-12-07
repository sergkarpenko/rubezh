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
import { createIcon, type IconName } from './icons';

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
  return (
    m.apCost +
    ' AP · ×' +
    String(m.accuracyMod).replace('.', ',') +
    ' · ' +
    m.shots +
    (m.shots === 1 ? ' куля' : ' кулі') +
    ' · клавіша ' +
    key
  );
}

// Перелік дій — за чинними діями бою (src/ui/battle.ts): режими пострілу,
// дозор, витратники (П11.6, ADR-0058), кінець ходу, авто-бій (П13.3, ADR-0067
// — підпис «Авто» міняється на «Стоп» у renderBattle за станом драйвера).
// П12.5 (ADR-0065): усі числа механіки — з констант каталогів (combat.ts),
// текст не дублює числа руками.
// п33.5: підказка плитки «Заряд»; п36.7 — у фіналі «Зірвати ритуал» плитку перейменовує renderBattle («Коло»)
export const PLANT_HINT = PLANT_AP_COST + ' AP · закласти заряд: боєць на клітинці заряду · клавіша C';

export const TOOLBAR_ACTIONS: readonly ToolbarAction[] = [
  { id: 'snap', btnId: 'btn-snap', label: 'Швидкий', hint: fireModeHint('snap', '1'), icon: 'snap' },
  { id: 'aimed', btnId: 'btn-aimed', label: 'Прицільний', hint: fireModeHint('aimed', '2'), icon: 'aimed' },
  { id: 'auto', btnId: 'btn-auto', label: 'Черга', hint: fireModeHint('auto', '3'), icon: 'auto' },
  {
    id: 'ow',
    btnId: 'btn-ow',
    label: 'Дозор',
    hint: OVERWATCH_AP_COST + ' AP · реакційний вогонь у хід демонів Розриву · клавіша O',
    icon: 'ow',
  },
  {
    id: 'medkit',
    btnId: 'btn-medkit',
    label: 'Лікування',
    hint: HEAL_AP_COST + ' AP · +' + HEAL_AMOUNT + ' HP пораненому союзнику поруч (≤1) · клавіша M',
    icon: 'medkit',
  },
  {
    id: 'grenade',
    btnId: 'btn-grenade',
    label: 'Граната',
    hint:
      GRENADE_AP_COST +
      ' AP · пошкодження ' +
      GRENADE_DAMAGE[0] +
      '–' +
      GRENADE_DAMAGE[1] +
      ', зона епіцентр + хрест (≤' +
      GRENADE_RANGE +
      '), уражає і своїх · клавіша G',
    icon: 'grenade',
  },
  {
    id: 'stim',
    btnId: 'btn-stim',
    label: 'Стимул',
    hint: '0 AP · «Стимулятор»: +' + STIM_AP_BONUS + ' AP цього ходу, один на бій · клавіша S',
    icon: 'stim',
  },
  {
    id: 'heavy',
    btnId: 'btn-heavy',
    label: 'Снаряд',
    hint: 'Важка зброя вибраного: снаряд «Грому» по площі чи струмінь пари «Гейзера» · клавіша H',
    icon: 'shell',
  },
  { id: 'tactics', btnId: 'btn-tactics', label: 'Тактика', hint: 'Тактичне спорядження: «Димова шашка» і «Глушник»', icon: 'tactics' },
  { id: 'role', btnId: 'btn-role', label: 'Роль', hint: 'Дія ролі — раз за бій («Рятівник» — двічі) · клавіша R', icon: 'dash' },
  // п33.5 (Т.347; рішення власника): «Заряд» — лише в «Диверсії» (видимість ставить renderBattle)
  {
    id: 'plant',
    btnId: 'btn-plant',
    label: 'Заряд',
    hint: PLANT_HINT,
    icon: 'charge',
  },
  {
    id: 'evac',
    btnId: 'btn-evac',
    label: 'Евакуація',
    // Т.91 (рішення власника 21.11.2026, кандидат 100): премії немає лише коли евакуйовано всіх, хто лишився на полі —
    // часткова евакуація з перемогою решти премію дає (missionOutcome, ADR-0075)
    hint:
      EVAC_AP_COST +
      ' AP · оперативник на синій клітинці висадки покидає бій; якщо евакуювати всіх, хто лишився на полі, премії за місію немає · клавіша V',
    icon: 'evac',
  },
  { id: 'end', btnId: 'btn-end', label: 'Кінець', hint: 'клавіша E', icon: 'end' },
  {
    id: 'auto-battle',
    btnId: 'btn-auto-battle',
    label: 'Авто',
    hint: 'Авто-бій: політика ядра веде загін; «Стоп» — продовжити вручну',
    icon: 'auto-battle',
  },
  {
    id: 'position',
    btnId: 'btn-position',
    label: 'Позиція',
    hint:
      '«Авто» тримає позицію: без ворога — дозор на місці (у місії після ' +
      PATROL_QUIET_TURNS +
      ' тихих ходів — патруль), з ворогом — укриття з AP на дозор; у «Порятунку» — супровід без дозору; у штурмі увімкнено зі старту · клавіша P',
    icon: 'position',
  },
];

// п29.10 (ADR-0244): кнопки картки «Тактика» — та сама диспетчеризація onAction
export const TACTICS_ACTIONS: readonly ToolbarAction[] = [
  {
    id: 'smoke',
    btnId: 'btn-smoke',
    label: 'Шашка',
    hint:
      SMOKE_AP_COST +
      ' AP · «Димова шашка»: хмара хрестом (≤' +
      SMOKE_RANGE +
      ', лінія кидка) на ' +
      SMOKE_TURNS +
      ' ходи — крізь неї не видно нікому, хто в ній — видний лише впритул · клавіша D',
    icon: 'smoke',
  },
  {
    id: 'jammer',
    btnId: 'btn-jammer',
    label: 'Глушник',
    hint:
      JAM_AP_COST +
      ' AP · «Глушник»: голем і трутні рою в радіусі ' +
      JAM_RADIUS +
      ' пропускають наступний хід і втрачають дозор · клавіша J',
    icon: 'jammer',
  },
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
  card.setAttribute('aria-label', 'Тактика');
  for (const a of TACTICS_ACTIONS) card.appendChild(tile(a, deps));
  root.appendChild(card);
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
