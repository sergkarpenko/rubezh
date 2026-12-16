// п55.4в (Т.539, ADR-0301 п. 9): відмова дії гравця в бою — код і параметри (`RuleError`), текст підставляє інтерфейс
// мовою гравця (`src/ui/rule-text.ts`, словник `rules`). Українські шаблони тут — текст `Error.message` для тестів ядра
// й журналу розробника (ADR-0301 п. 13: чинні тести з українськими очікуваннями не правляться) і джерело словника `uk`
// інтерфейсу: він будується з цих шаблонів, тож українською гравець бачить той самий рядок. Ядро мови не обирає.
// Помилки-інваріанти (невідомий юніт, не той хід, предмета немає — гра їх не допускає) лишаються звичайними `Error`.

import type { BattleRole, ShotMode } from './combat';

// Назви режимів і ролей у шаблонах — параметрами за ідентифікатором
export const RULE_MODE_UK: Readonly<Record<ShotMode, string>> = { snap: '«Швидкий»', aimed: '«Прицільний»', auto: '«Черга»' };
export const RULE_ACTION_UK: Readonly<Record<BattleRole, string>> = {
  assault: '«Ривок»',
  sniper: '«Точний постріл»',
  medic: '«Польова допомога»',
};
// «дія ролі штурмовика» — родовий відмінок назви ролі
export const RULE_ROLE_OF_UK: Readonly<Record<BattleRole, string>> = { assault: 'штурмовика', sniper: 'снайпера', medic: 'медика' };

export const RULE_TEXT = {
  'watch.civilian': 'Цивільний не стає в дозор',
  'watch.anchor': 'Якір не стає в дозор',
  'watch.generator': 'Генератор не стає в дозор',
  'watch.weapon': '«{weapon}» не стріляє з дозору',
  'watch.ap': 'Недостатньо очок дій для дозору',
  'move.adjacent': 'Крок не суміжний (дозволені 4 напрямки)',
  'move.outside': 'Крок за межі мапи',
  'move.blocked': 'Крок у перешкоду',
  'move.occupied': 'Клітинка зайнята',
  'move.ap': 'Недостатньо очок дій',
  'move.turret': 'Турель нерухома',
  'move.anchor': 'Якір нерухомий',
  'move.generator': 'Генератор нерухомий',
  'fire.civilian': 'Цивільний не стріляє',
  'fire.anchor': 'Якір не стріляє',
  'fire.generator': 'Генератор не стріляє',
  'target.dead': 'Ціль уже мертва',
  'fire.friendly': 'Вогонь по своїх заборонений',
  'fire.noMode': 'Зброя «{weapon}» не має режиму {mode}',
  'fire.melee': 'Ціль не впритул: «{weapon}» б’ють лише сусідню клітинку',
  'fire.range': 'Ціль поза дальністю зброї',
  'fire.los': 'Немає лінії вогню',
  'fire.ap': 'Недостатньо очок дій для пострілу {mode}',
  'heal.ap': 'Недостатньо очок дій для лікування',
  'heal.own': 'Лікування можливе лише по своїх',
  'heal.generator': 'Генератор не лікується',
  'heal.range': 'Ціль поза межами лікування (відстань ≤1)',
  'target.unhurt': 'Ціль не поранена',
  'throw.ap': 'Недостатньо очок дій для кидка',
  'throw.outside': 'Епіцентр за межами мапи',
  'throw.range': 'Епіцентр поза дальністю кидка',
  'throw.los': 'Немає лінії кидка',
  'smoke.noRoom': 'Хмарі немає місця: усі клітинки — стіни',
  'jam.ap': 'Недостатньо очок дій для глушника',
  'shell.none': 'Зброя «{weapon}» не стріляє снарядами',
  'shell.empty': 'Снаряди «{weapon}» скінчились',
  'shell.ap': 'Недостатньо очок дій для пострілу снарядом',
  'shell.range': 'Епіцентр поза дальністю снаряда',
  'shell.los': 'Немає лінії пострілу',
  'shell.unseen': 'Епіцентра не видно',
  'jet.none': 'Зброя «{weapon}» не має струменя',
  'jet.ap': 'Недостатньо очок дій для струменя',
  'jet.noRoom': 'Струменю нікуди йти',
  'barrel.none': 'Тут немає бочки',
  'barrel.range': 'Бочка поза дальністю зброї',
  'evac.side': 'Евакуюватись можуть лише оперативники гравця',
  'evac.generator': 'Генератор не евакуюється',
  'evac.escort': 'Техномант виходить лише в точці евакуації',
  'evac.zone': 'Евакуація доступна лише з клітинки зони висадки',
  'evac.ap': 'Недостатньо очок дій для евакуації',
  'plant.none': 'Зарядів у цьому бою немає',
  'plant.who': 'Заряд закладає лише боєць загону',
  'plant.cell': 'Заряд закладають лише на його клітинці',
  'plant.ap': 'Недостатньо очок дій, щоб закласти заряд',
  'role.none': 'Немає ролі: дія {action} недоступна',
  'role.other': '{action} — дія ролі {roleOf}',
  'role.used': '{action} вже використано в цьому бою',
  'role.absent': 'Оперативника немає на полі бою',
  'role.dead': 'Оперативник загинув',
  'role.alienTurn': 'Зараз хід демонів Розриву',
  'role.noAimed': '{action}: зброя «{weapon}» не має прицільного режиму',
  'role.ap': 'Недостатньо очок дій: {action} — {n} AP',
  'aid.own': 'Допомога можлива лише своїм',
  'aid.range': 'Ціль поза межами допомоги (відстань ≤1)',
  'stim.absent': 'Юніта немає в бою',
  'stim.turn': 'Зараз не хід цього юніта',
  'stim.none': 'Стимулятора немає у юніта',
} as const;

export type RuleCode = keyof typeof RULE_TEXT;
/** Параметри відмови: назва зброї — рядок стану бою, режим і роль — ідентифікатором, число — як є. */
export interface RuleParams {
  readonly weapon?: string;
  readonly mode?: ShotMode;
  readonly action?: BattleRole;
  readonly roleOf?: BattleRole;
  readonly n?: number;
}
/** Відмова без винятку (причина неактивної плитки): код і параметри. */
export interface RuleRef {
  readonly code: RuleCode;
  readonly params: RuleParams;
}

export const ruleRef = (code: RuleCode, params: RuleParams = {}): RuleRef => ({ code, params });

/** Український текст відмови — той самий рядок, що ядро писало до п55.4в. */
export function ruleText(r: RuleRef): string {
  const p = r.params;
  return RULE_TEXT[r.code].replace(/\{(\w+)\}/g, (whole, key: string) => {
    if (key === 'mode' && p.mode !== undefined) return RULE_MODE_UK[p.mode];
    if (key === 'action' && p.action !== undefined) return RULE_ACTION_UK[p.action];
    if (key === 'roleOf' && p.roleOf !== undefined) return RULE_ROLE_OF_UK[p.roleOf];
    if (key === 'weapon' && p.weapon !== undefined) return p.weapon;
    if (key === 'n' && p.n !== undefined) return String(p.n);
    return whole;
  });
}

/** Відмова дії гравця: `code` і `params` — для тексту мовою інтерфейсу; `message` — український текст. */
export class RuleError extends Error {
  readonly code: RuleCode;
  readonly params: RuleParams;
  constructor(code: RuleCode, params: RuleParams = {}) {
    super(ruleText({ code, params }));
    this.name = 'RuleError';
    this.code = code;
    this.params = params;
  }
}
