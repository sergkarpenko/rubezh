// п55.4в (Т.539, ADR-0301 п. 9): відмова дії гравця в бою — код і параметри (`RuleError`), текст підставляє інтерфейс
// мовою гравця (`src/ui/rule-text.ts`, словник `rules`). Українські шаблони тут — текст `Error.message` для тестів ядра
// й журналу розробника (ADR-0301 п. 13: чинні тести з українськими очікуваннями не правляться) і джерело словника `uk`
// інтерфейсу: він будується з цих шаблонів, тож українською гравець бачить той самий рядок. Ядро мови не обирає.
// Помилки-інваріанти (невідомий юніт, не той хід, предмета немає — гра їх не допускає) лишаються звичайними `Error`.

import type { BattleRole, ShotMode } from './combat';
import type { RoomKind } from './base';
import type { RegionId } from './regions';
import type { ProjectId, TrophyCost, TrophyStore } from './research';
import type { ItemId } from './workshop';

// Назви режимів і ролей у шаблонах — параметрами за ідентифікатором
export const RULE_MODE_UK: Readonly<Record<ShotMode, string>> = { snap: '«Швидкий»', aimed: '«Прицільний»', auto: '«Черга»' };
export const RULE_ACTION_UK: Readonly<Record<BattleRole, string>> = {
  assault: '«Ривок»',
  sniper: '«Точний постріл»',
  medic: '«Польова допомога»',
  runesmith: '«Оберіг»',
};
// «дія ролі штурмовика» — родовий відмінок назви ролі
export const RULE_ROLE_OF_UK: Readonly<Record<BattleRole, string>> = {
  assault: 'штурмовика',
  sniper: 'снайпера',
  medic: 'медика',
  runesmith: 'рунника',
};

export const RULE_TEXT = {
  'watch.civilian': 'Цивільний не стає в дозор',
  'watch.anchor': 'Якір не стає в дозор',
  'watch.generator': 'Генератор не стає в дозор',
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
  'heal.robot': 'Гель «Борсука» не лагодить', // ADR-0381 п. 28
  'robot.goal': '«Борсук» мети бою не виконує', // ADR-0381 п. 23: заряд, уламок
  'robot.noEffect': 'На «Борсука» це не діє', // ADR-0381 п. 28: «Польова допомога», «Оберіг»
  'heal.range': 'Ціль поза межами лікування (відстань ≤1)',
  'target.unhurt': 'Ціль не поранена',
  'throw.ap': 'Недостатньо очок дій для кидка',
  'throw.outside': 'Епіцентр за межами мапи',
  'throw.range': 'Епіцентр поза дальністю кидка',
  'throw.los': 'Немає лінії кидка',
  'smoke.noRoom': 'Хмарі немає місця: усі клітинки — стіни',
  'jam.ap': 'Недостатньо очок дій для глушника',
  // п75.3 (ADR-0352 п. 16): вироби зі здобичі — «Тенета» і «Стрибок»
  'web.used': '«Тенета» вже кинуто в цьому бою',
  'blink.used': '«Стрибок» уже використано в цьому бою',
  'blink.ap': 'Недостатньо очок дій для «Стрибка»',
  'blink.outside': 'Клітинка за межами мапи',
  'blink.range': 'Клітинка поза дальністю «Стрибка» ({n} клітинок)',
  'blink.unseen': 'Загін не бачить цієї клітинки',
  'blink.blocked': 'На цю клітинку не стати',
  'blink.occupied': 'Клітинка зайнята',
  // ADR-0366 п. 10, 23: «Жайвір»
  'skylark.none': '{name}: «Жайвора» немає (видайте у вікні спорядження перед вильотом).',
  'skylark.used': '{name}: «Жайвора» вже запущено.',
  'skylark.ap': 'Недостатньо очок дій для «Жайвора»',
  'skylark.outside': 'Клітинка за межами мапи',
  'skylark.range': 'Задалеко: «Жайвір» летить до {n} клітинок.',
  'skylark.wall': 'Над стіною «Жайвір» не зависає.',
  // ADR-0368 п. 17, 47: «Кріт»
  'mole.none': '{name}: «Крота» немає (видайте у вікні спорядження перед вильотом).',
  'mole.used': '{name}: «Крота» вже пущено.',
  'mole.ap': 'Недостатньо очок дій для «Крота»',
  'mole.outside': 'Клітинка за межами мапи',
  'mole.range': 'Задалеко: «Кріт» їде до {n} клітинок.',
  'mole.los': 'До клітинки немає прямої лінії',
  'mole.cell': 'Сюди «Кріт» не стане: клітинка зайнята чи непрохідна.',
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
  'trap.none': 'Тут немає пастки', // ADR-0368 п. 47
  'trap.range': 'Пастка поза дальністю зброї',
  'sight.none': 'Тут немає знака', // ADR-0379 п. 17: речення пострілу по пастці зі словом «знак»
  'sight.range': 'Знак поза дальністю зброї',
  'evac.side': 'Евакуюватись можуть лише оперативники гравця',
  'evac.generator': 'Генератор не евакуюється',
  'evac.escort': 'Техномант виходить лише в точці евакуації',
  'evac.zone': 'Евакуація доступна лише з клітинки зони висадки',
  'evac.ap': 'Недостатньо очок дій для евакуації',
  'plant.none': 'Зарядів у цьому бою немає',
  'plant.who': 'Заряд закладає лише боєць загону',
  'plant.cell': 'Заряд закладають лише на його клітинці',
  'plant.ap': 'Недостатньо очок дій, щоб закласти заряд',
  'shard.none': 'Уламка тут не підібрати', // п63.2–п63.3 (ADR-0323; картка власника п63.3)
  'shard.cell': 'Уламок підбирають лише на його клітинці',
  'shard.ap': 'Недостатньо очок дій, щоб підібрати уламок',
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
  // п73.2 (ADR-0340, «Тексти»): «Оберіг» рунника
  'ward.own': '«Оберіг» можливий лише своїм',
  'ward.generator': 'Генератор «Оберегом» не прикрити',
  'ward.range': 'Ціль поза радіусом «Оберегу» ({n} клітинок)',
  'ward.has': 'На цілі вже є «Оберіг»',
  'stim.absent': 'Юніта немає в бою',
  'stim.turn': 'Зараз не хід цього юніта',
  'stim.none': 'Стимулятора немає у юніта',
  // п55.7б (Т.545): відмови поза боєм — гроші, трофеї, «Кузня», «Алхімічна», «Лабораторія», база, перехоплювачі, сейв
  'money.lack': 'Недостатньо кредитів: {n} < {m}',
  'trophy.lack': '{lack}',
  'forge.brewed': '«{item}» варить «Алхімічна», а не «Кузня»',
  'forge.locked': 'Предмет ще не досліджено: {item}',
  'forge.fighters': 'Перехоплювачів уже {n} разом із замовленими: більше не буває',
  'brew.noRoom': 'Немає приміщення «Алхімічна»',
  'brew.noAlchemist': 'Немає алхіміка в штаті',
  'brew.level': '«{item}» варить алхімік рівня {n}',
  'equip.gunModule': 'Гарматний модуль перехоплювача — озброєння перехоплювача, на оперативникові не носиться',
  'equip.fighterSystem': '{item} — модуль перехоплювача, на оперативникові не носиться', // п67.2
  'equip.armorPlates': 'Бронеплити — модуль перехоплювача, на оперативникові не носяться',
  'equip.noStock': 'Предмета немає на складі: {item}',
  'equip.worn': 'Предмет уже при оперативникові: {item}',
  'equip.champion': '«Еліксир чемпіона» вже містить «Стимулятор» і «Щит» — разом їх не видати',
  'equip.armor': 'Оперативник уже в броні: {item}',
  'equip.loot': 'Оперативник уже має виріб зі здобичі: {item}', // п75.3 (ADR-0352 п. 7)
  'unequip.weapon': 'Зброї немає в оперативника: {item}',
  'unequip.mod': 'Модуля немає на зброї оперативника: {item}',
  'unequip.none': 'Предмета немає на оперативникові: {item}',
  'arms.worn': 'Ця зброя вже в оперативника: {weapon}',
  'arms.noStock': 'Зброї немає на складі: {weapon}',
  'arms.noStockMod': 'Зброї немає на складі: {weapon} з модулем «{item}»',
  'arms.noStockBare': 'Зброї немає на складі: {weapon} без модуля',
  'mod.forgeOnly': 'Модуль ставиться лише на зброю з «Кузні»',
  'mod.has': 'На зброї вже модуль: {item}',
  'mod.fits': 'Модуль «{item}» не ставиться на «{weapon}»',
  'mod.noStock': 'Модуля немає на складі: {item}',
  'mod.noPair': 'На складі немає «{weapon}» з модулем «{item}»',
  'mod.none': 'На зброї оперативника немає модуля',
  'gun.installAway': 'Модуль встановлюється лише {where}: перехоплювач у польоті',
  'gun.installed': 'Гарматний модуль перехоплювача уже встановлено',
  'gun.removeAway': 'Модуль знімається лише {where}: перехоплювач у польоті',
  'gun.none': 'Гарматний модуль перехоплювача не встановлено',
  'plates.installAway': 'Бронеплити встановлюються лише {where}: перехоплювач у польоті',
  'plates.installed': 'Бронеплити вже встановлено',
  'plates.removeAway': 'Бронеплити знімаються лише {where}: перехоплювач у польоті',
  'plates.none': 'Бронеплити не встановлено',
  'plates.damaged': 'Бронеплити ставляться й знімаються лише на цілій машині — спершу ремонт',
  // п67.2 (ADR-0329, друга картка п. 3): слот «система» — відмови за зразком гармати й плит
  'system.installed': '{item} уже на машині',
  'system.busyMast': 'Зніміть «Сенсорну щоглу», щоб поставити «Форсаж»',
  'system.busyAfterburner': 'Зніміть «Форсаж», щоб поставити «Сенсорну щоглу»',
  'system.none': 'Модуль слота «система» не встановлено',
  'system.installAway': '«{item}» ставиться лише {where}: перехоплювач у польоті',
  'system.removeAway': '«{item}» знімається лише {where}: перехоплювач у польоті',
  'system.repair': '«{item}» не міняється під час ремонту',
  'squad.empty': 'Ростер порожній — немає кого відправити на місію',
  'squad.wounded': 'Немає боєготових оперативників — усі поранені в лікарні',
  'chase.away': 'Перехоплювач не {where}: перехоплення неможливе',
  'chase.damaged': 'Перехоплювач пошкоджений: спочатку ремонт',
  'chase.target': 'Перехоплення можливе лише на виявлений зонд Розриву у повітрі',
  'chase.taken': 'Цей зонд уже переслідує інший перехоплювач',
  'chase.noWing': 'Ланкою не летіти: в ангарі немає другої боєготової машини', // п69.3 (Т.662): текст картки п69.3
  'chase.idle': 'Активний бій відсутній: раунд неможливий',
  'assign.away': 'Перепризначити можна лише перехоплювач на базі',
  'assign.same': 'Перехоплювач уже в цьому ангарі',
  'repair.away': 'Ремонт можливий лише {where}',
  'repair.none': 'Перехоплювач не потребує ремонту',
  // п68.2 (ADR-0331 кандидатне 3): відмови вибору навички пілота
  'skill.rank': 'Пілот ще не досяг цього звання',
  'skill.chosen': 'Навичку цього звання вже обрано',
  'skill.order': 'Спершу оберіть навичку попереднього звання',
  'skill.pair': 'Ця навичка не для цього звання',
  'skill.battle': 'Навичку не обирають у повітряному бою',
  'project.done': 'Протокол уже завершено: {project}',
  'project.running': 'Протокол уже триває: {project}',
  'project.prereq': 'Передумову не завершено: {project}',
  'project.slots': 'Немає вільного слота лабораторії техномагії ({n})',
  'build.room': 'Невідоме приміщення: {id}',
  'build.place': 'Немає такого місця на плані: {id}',
  'build.busy': 'Уже йде будівництво «{room}» — одне за раз',
  'build.free': '«{room}» не будують на вільному місці',
  'build.taken': 'Місце зайняте: «{room}»',
  'build.max': '«{room}» уже на найвищому рівні',
  'build.lab2': '«Лабораторія» II — четвертий слот: спершу протокол «Розширення лабораторії»',
  'demolish.empty': 'На цьому місці немає приміщення',
  'demolish.core': '«{room}» не зносять',
  'demolish.busy': 'Тут іде будівництво — дочекайтесь готовності',
  'save.empty': 'Слот {n} порожній',
} as const;

export type RuleCode = keyof typeof RULE_TEXT;
/** Параметри відмови: назва зброї — рядок стану бою, режим і роль — ідентифікатором, число — як є. */
export interface RuleParams {
  readonly name?: string; // ім'я бійця — рядок стану бою, як назва зброї
  readonly weapon?: string;
  readonly mode?: ShotMode;
  readonly action?: BattleRole;
  readonly roleOf?: BattleRole;
  readonly n?: number;
  // п55.7б (Т.545): поза боєм — ідентифікатори (назву мовою гравця підставляє інтерфейс) і друге число
  readonly m?: number;
  readonly item?: ItemId;
  readonly project?: ProjectId;
  readonly room?: RoomKind;
  readonly region?: RegionId; // де перехоплювач (`{where}`)
  readonly trophies?: TrophyStore; // `{lack}`: що є …
  readonly cost?: TrophyCost; // … і скільки треба
  readonly id?: string; // сирий ідентифікатор поза переліком (помилка виклику) — як є
}
/** Українські назви для шаблону поза боєм: їх дає модуль, що відмовляє (каталоги ядра rules.ts не імпортує — без циклів). */
export type RuleNames = {
  readonly item?: string;
  readonly project?: string;
  readonly room?: string;
  readonly where?: string;
  readonly lack?: string;
};
/** Відмова без винятку (причина неактивної плитки): код і параметри. */
export interface RuleRef {
  readonly code: RuleCode;
  readonly params: RuleParams;
}

export const ruleRef = (code: RuleCode, params: RuleParams = {}): RuleRef => ({ code, params });

/** Український текст відмови — той самий рядок, що ядро писало до п55.4в (поза боєм — до п55.7б). */
export function ruleText(r: RuleRef, names: RuleNames = {}): string {
  const p = r.params;
  const named: Readonly<Record<string, string | undefined>> = names;
  return RULE_TEXT[r.code].replace(/\{(\w+)\}/g, (whole, key: string) => {
    const name = named[key];
    if (name !== undefined) return name;
    if (key === 'mode' && p.mode !== undefined) return RULE_MODE_UK[p.mode];
    if (key === 'action' && p.action !== undefined) return RULE_ACTION_UK[p.action];
    if (key === 'roleOf' && p.roleOf !== undefined) return RULE_ROLE_OF_UK[p.roleOf];
    if (key === 'name' && p.name !== undefined) return p.name;
    if (key === 'weapon' && p.weapon !== undefined) return p.weapon;
    if (key === 'n' && p.n !== undefined) return String(p.n);
    if (key === 'm' && p.m !== undefined) return String(p.m);
    if (key === 'id' && p.id !== undefined) return p.id;
    return whole;
  });
}

/** Відмова дії гравця: `code` і `params` — для тексту мовою інтерфейсу; `message` — український текст. */
export class RuleError extends Error {
  readonly code: RuleCode;
  readonly params: RuleParams;
  constructor(code: RuleCode, params: RuleParams = {}, names: RuleNames = {}) {
    super(ruleText({ code, params }, names));
    this.name = 'RuleError';
    this.code = code;
    this.params = params;
  }
}
