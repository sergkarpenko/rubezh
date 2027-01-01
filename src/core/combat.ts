// src/core/combat.ts
// Бойове ядро «Рубіж» — ітерації 0–2.
// ADR-0002: Чисте ядро логіки без DOM/Canvas
// ADR-0003: Детермінізм через ін'єктований RNG (mulberry32)
// ADR-0004: Формула влучності без залежності від відстані (точність × модифікатор режиму)
// ADR-0005: Заступа (overwatch) — один постріл зі штрафом точності ×0.7
// П11.4 (ADR-0058): бойові дії з витратниками — «Лікування» (гель)
// і «Кидок гранати» (осколкова). ШІ прибульців предметів не має (MVP);
// бій без предметів — байт-у-байт незмінний (критерій П11.4).
// п16.3 (ADR-0147 п. 3, 11): дії ролей раз за бій — «Ривок» штурмовика,
// «Точний постріл» снайпера, «Польова допомога» медика; бій без ролей —
// байт-у-байт незмінний.
// П15.2 (ADR-0075): евакуація з місії — дія evacuate: активний солдат у
// клітинці зони висадки (evacZone) знімається з поля у список evacuated.
// Евакуйований вилучений з units → не ціль ШІ/пострілів/гранат/дозору
// (формальні тести — П15.3); бій без евакуації — байт-у-байт незмінний.
//
// п17.2 (ADR-0149 п. 9–11): типи ворогів — необов'язкові `Unit.kind` і
// `Unit.armor`, режими зброї `Weapon.only`; броня — у fireOnce (постріл, дозор,
// «Точний постріл»), граната її не враховує. Без цих полів — байт-у-байт як раніше.
//
// Чиста логіка: жодних залежностей від DOM/Canvas.
// Уся недетермінованість ізольована в ін'єктованому RNG (детерміновані тести і реплеї).
// Дизайн шансів за мотивами X-COM: влучність = вроджена точність солдата × модифікатор типу пострілу.
// Ітерація 2: дозор (overwatch) з реакційним вогнем під час ходу ворога.

import type { EnemyKind } from './enemies';
import type { BroodId } from './broods';
import type { WeaponModId } from './weapons';
import type { LootItemId } from './workshop';
import { objectiveOf, objectiveWaves, type BattleObjective, type ObjectiveOf } from './objective';
import { RuleError, ruleRef, ruleText, type RuleRef } from './rules';

export type RNG = () => number; // [0, 1)

export interface Vec2 {
  x: number;
  y: number;
}
export type Side = 'player' | 'alien';
export type ShotMode = 'auto' | 'snap' | 'aimed';

export interface ShotProfile {
  apCost: number;
  accuracyMod: number;
  shots: number;
}
export interface Weapon {
  name: string;
  damage: [number, number];
  range: number;
  modes: Record<ShotMode, ShotProfile>;
  // п17.2 (ADR-0149 п. 10): доступні режими; без поля — усі три. Профілі недоступних
  // режимів дорівнюють дозволеному (дозор бере `modes.snap`).
  only?: ShotMode[];
  // п29.8 (ADR-0242): «Грім» — постріл по площі (хрест гранати) на дальність `range`, `ammo` снарядів на бій; «Гейзер» —
  // струмінь пари на `jet.range` клітинок по лінії, шкода `jet.damage` (`range` і `damage` зброї — її постріл). Модуль зброї (`mod`): приціл — `accBonus` до точності.
  launcher?: { range: number; ammo: number; apCost: number };
  jet?: { apCost: number; range: number; damage: [number, number] };
  accBonus?: number;
  mod?: WeaponModId;
}

export interface Unit {
  id: string;
  side: Side;
  name: string;
  pos: Vec2;
  hp: number;
  maxHp: number;
  ap: number; // очки дій (аналог Time Units)
  maxAp: number;
  firingAccuracy: number; // вроджена точність, 0..1
  weapon: Weapon;
  alive: boolean;
  kills: number;
  overwatch: boolean; // дозор: реакційний вогонь під час ходу ворога
  kind?: EnemyKind; // п17.2 (ADR-0149 п. 9): тип ворога; відсутній — демон (і оперативник)
  armor?: number; // п17.2 (ADR-0149 п. 5, 11): мінус від кожного влучання пострілу
  // п18.4 (ADR-0153 п. 16, ADR-0156): турель бази — нерухомий юніт сторони загону
  // (стріляє і стає в дозор, рухатись не може; поза ростером і досвідом).
  turret?: boolean;
  // ADR-0381 п. 14: «Борсук» — машина загону, що їздить: завжди разом із `turret` (поза ростером, досвідом і «Тактикою»,
  // не боєць — `isFighter`); рух ядро дозволяє лише їй (robot.ts).
  robot?: true;
  // п22.6 (ADR-0188): виводок Розриву і чемпіон (src/core/broods.ts); бій читає лише числа:
  // dmgBonus — + до шкоди кожного влучання юніта, evade — множник шансу влучити по ньому.
  brood?: BroodId;
  champion?: boolean;
  dmgBonus?: number;
  evade?: number;
  // п23.5 (ADR-0196): цивільний «Порятунку» — юніт сторони загону без зброї (не стріляє, не стає в
  // дозор; поза ростером і досвідом); якір Розриву — нерухомий юніт ворогів без пострілу й огляду.
  civilian?: boolean;
  anchor?: boolean;
  // п29.4 (ADR-0238): генератор «Оборони» — нерухомий юніт сторони загону без зброї й огляду (не стріляє,
  // не стає в дозор, не лікується, не евакуюється; поза ростером і досвідом). Вороги б'ють по ньому, як по бійцю.
  objective?: boolean;
  // п26.2 (ADR-0214): пам'ять ШІ ворога в межах бою (поза сейвом — бій у сейв не пишеться):
  // aiWait — останній свій хід (`turn`), коли ворог не мав шляху поза дозором, і скільки таких ходів
  // поспіль; retreat — відступ пораненим: 'on' — відступив і ховається, 'done' — більше не відступає.
  aiWait?: { turn: number; count: number };
  retreat?: 'on' | 'done';
  // п26.4 (ADR-0216; ADR-0213 п. 15): засідник — до контакту (поки сторона ворогів не бачить бійця)
  // тримає дозор на місці, а не йде патрулем; контакт знімає позначку назавжди.
  ambush?: boolean;
  // п29.2 (ADR-0236 п. 3): підривник уже вибухнув (після смерті — один вибух; поза сейвом, як решта бою)
  blasted?: boolean;
  // п29.3 (ADR-0237 п. 4): привид уже стріляв у цьому бою — видимий до кінця бою (`hiddenFrom`)
  revealed?: boolean;
  // п75.3 (ADR-0352 п. 20): «Плащ тіні» на бійцеві — невидимий ворогам за правилом привида (`hiddenFrom`), доки не
  // атакував (`revealed`); обидва поля — лише на бій (ставить createGame, знімає applyMissionResult)
  cloak?: true;
  // п29.3 (ADR-0237 п. 5): «Оберіг» заклинача на юніті — скільки шкоди ще поглине і хто його поставив;
  // п73.2 (ADR-0340 п. 3): і рунника — на своєму бійцеві, до кінця бою (знімає applyMissionResult)
  ward?: number;
  wardBy?: string;
  // п29.5 (ADR-0239): вузол щита «Серця» — нерухомий юніт ворогів без зброї й огляду (як якір: `anchor`); поки живий
  // хоч один, Вартовий на другій стадії шкоди не бере; для перемоги вузли знищувати не треба (missionOutcome).
  node?: boolean;
  // п29.5 (ADR-0239): бос перейшов у другу стадію (HP ≤ половини; подія `boss_stage` — один раз за бій)
  raged?: boolean;
  // п29.8 (ADR-0242): снарядів «Грому» випущено в цьому бою (поза сейвом, як решта бою); без поля — жодного
  shells?: number;
  // п29.9 (ADR-0243): заглушений «Глушником» — свій наступний хід пропускає (на його початку AP = 0, позначка знімається)
  jammed?: boolean;
  // п51.2 (ADR-0291): гончак-кур'єр «Кур'єра Розриву» — не атакує й не стає в дозор, щохід ворогів біжить до розлому
  // (`GameState.objective` «courier», courierStep у ai.ts)
  courier?: boolean;
  sightOpened?: true; // ADR-0379 п. 13: заклинач уже відкривав Погляд Розриву в цьому бою
}

// П11.4 (ADR-0058): витратники юніта в цьому бою. «По одній на місцію»:
// дія доступна, поки прапорець true; використання списує його в стані бою.
// Стан ростеру/складу це ядро не знає — копію на місію готує шар екіпірування
// (deployConsumables/settleConsumables у workshop.ts).
export interface UnitItems {
  medkit: boolean; // «Регенеративний гель»: доступна дія «Лікування»
  grenade: boolean; // «Осколкова граната»: доступна дія «Кидок»
  charge?: boolean; // п18.2 (ADR-0154): «Пробивний заряд» — перша атака по броньованій цілі без броні
  stim?: boolean; // п22.5 (ADR-0187): «Стимулятор» — дія за 0 AP, +STIM_AP_BONUS цього ходу
  shield?: boolean; // п22.5 (ADR-0187): «Щит» — сам поглинає перше влучання будь-якої шкоди
  elixir?: boolean; // п22.7 (ADR-0189): позначка «Еліксиру чемпіона» — stim і shield узято з нього
  smoke?: boolean; // п29.9 (ADR-0243): «Димова шашка» — дія «Кидок шашки» (throwSmoke)
  jammer?: boolean; // п29.9 (ADR-0243): «Глушник» — дія «Глушник» (useJammer)
  skylark?: boolean; // ADR-0366: «Жайвір» — дія «Запуск» (launchSkylark)
  mole?: boolean; // ADR-0368: «Кріт» — дія «Пуск» (launchMole)
  loot?: LootItemId; // п75.3 (ADR-0352): виріб зі здобичі — постійний, бій його не витрачає
  lootUsed?: true; // п75.3: одноразову за бій дію виробу («Отрута», «Суміш», «Тенета», «Стрибок») уже вжито
  gift?: true; // п30.3 (ADR-0248): «Регенеративний гель» дала доктрина на цей бій — після бою на складі й при бійці його немає
  issued?: true; // ADR-0371 п. 21, 36: «Кріт» і «Жайвір» — від місії на цей бій; свої бійця після бою — як до нього
}

// п16.3 (ADR-0147 п. 3, 11): роль оперативника і прапорець «дію використано»
// в стані бою — як витратники ADR-0058: кар'єри ростеру ядро бою не знає,
// копію на місію готує squad.ts (`deployRoles`).
export type BattleRole = 'assault' | 'sniper' | 'medic' | 'runesmith'; // п73.2 (ADR-0340): рунник
// п22.2 (ADR-0182 п. 1, 7; ADR-0183): спеціалізація «Сержанта» — підсилення дії ролі
// (каталог і назви — `CAREER_TREE` у career.ts; «Панцир» — броня в записі юніта ростеру).
export type RoleSpec = 'breakthrough' | 'plating' | 'hunter' | 'sentinel' | 'surgeon' | 'rescuer' | 'bastion' | 'keeper';

// п30.3 (ADR-0248): доктрина загону в бою — готові числа (deployDoctrine у doctrine.ts знає ролі, зброю і щабель;
// ядро бою — лише числа): +AP за хід і + до точності на бійця, штраф дозору загону і + до «Польової допомоги».
// Без поля — бій як до п30.3.
export interface BattleDoctrine {
  ap?: Record<string, number>;
  acc?: Record<string, number>;
  overwatch?: number; // множник точності реакційного пострілу загону замість OVERWATCH_ACC_PENALTY
  aid?: number; // + HP до «Польової допомоги» медика
}
export interface UnitRole {
  role: BattleRole;
  used: boolean; // дію ролі використано в цьому бою
  spec?: RoleSpec; // п22.2: без поля — дія ролі як до п22.2
  extraUses?: number; // п22.2: «Рятівник», п73.2: «Хранитель» — ще стільки використань до `used`
}

export type GameEvent =
  | { type: 'move'; unitId: string; from: Vec2; to: Vec2 }
  | { type: 'shot'; shooterId: string; targetId: string; mode: ShotMode; hit: boolean; damage: number }
  | { type: 'death'; unitId: string; killerId: string }
  | { type: 'turn'; turn: number; side: Side }
  | { type: 'overwatch'; unitId: string; armed: boolean }
  // П11.4 (ADR-0058): події нових бойових дій з витратниками
  | { type: 'heal'; unitId: string; targetId: string; healed: number }
  // п26.4 (ADR-0216): barrel — вибух бочки «Промзони» (unitId — хто його спричинив: стрілець чи кидач гранати)
  | {
      type: 'grenade';
      unitId: string;
      center: Vec2;
      hits: { unitId: string; damage: number }[];
      barrel?: true;
      bomb?: true;
      shell?: true; // п29.8 (ADR-0242): снаряд «Грому»
      mine?: true; // ADR-0368 п. 21: міна «Кріт» (unitId — хто пустив; його може вже не бути в `units`)
      trap?: true; // ADR-0368 п. 27: «Пастка Розриву» (unitId — RIFT_TRAP_ID, такого юніта немає)
    }
  // п29.8 (ADR-0242): струмінь «Гейзера» — клітинки від бійця (без його клітинки) і шкода всім на них
  | { type: 'jet'; unitId: string; cells: Vec2[]; hits: { unitId: string; damage: number }[] }
  // п29.2 (ADR-0236 п. 3): bomb — вибух підривника (unitId — сам підривник; подія після його смерті)
  // П15.2 (ADR-0075): солдат евакуйований з зони висадки (одна подія на солдата)
  | { type: 'evac_unit'; unitId: string }
  // п16.3 (ADR-0147 п. 11): дії ролей. «Точний постріл» — мітка перед звичайною
  // подією shot (режим aimed, шкода вже з множником), тож анімація і звук пострілу
  // ті самі, що в прицільного; при вбивстві — precise_shot, death, shot (як у fireOnce).
  | { type: 'dash'; unitId: string; bonus: number } // bonus — додані AP (не підсумок)
  | { type: 'precise_shot'; shooterId: string; targetId: string }
  | { type: 'field_aid'; unitId: string; targetId: string; healed: number }
  | { type: 'loot'; unitId: string; id: 'venom' | 'fuse'; bonus: number } // п75.3: виріб додав шкоди (перед подією шкоди)
  | { type: 'charge'; shooterId: string; targetId: string } // п18.5 (ADR-0157): «Пробивний заряд» витрачено
  // п22.5 (ADR-0187): витратники алхіміка; «Щит» — мітка перед подією шкоди (shot / grenade з 0)
  | { type: 'stim'; unitId: string; bonus: number }
  | { type: 'shield'; unitId: string }
  // п23.5 (ADR-0196): якір Розриву покликав підкріплення — новий юніт поруч (у кінці ходу ворогів)
  | { type: 'anchor_call'; anchorId: string; unitId: string; pos: Vec2 }
  // п26.4 (ADR-0216): постріл по бочці (вибух — подія grenade з barrel); ⚑ підкріплення і поява з розриву
  // ADR-0368 п. 33: trap — постріл по поміченій «Пастці Розриву» (влучання — далі подія trap_cleared, а не вибух)
  // ADR-0379 п. 11, 13: lark — постріл Ока по «Жайвору», sight — постріл бійця по Погляду Розриву (влучання — далі кінець)
  | { type: 'barrel_shot'; shooterId: string; pos: Vec2; mode: ShotMode; hit: boolean; trap?: true; lark?: true; sight?: true }
  | { type: 'reinforce_warn'; cells: Vec2[]; twin?: true } // ADR-0371 п. 19: twin — дві клітинки ⚑ рядками мапи, одна хибна
  // ADR-0371 п. 19: загін побачив одну з двох клітинок ⚑ — справжня pos, хибної fake більше немає
  | { type: 'rift_known'; pos: Vec2; fake: Vec2 }
  | { type: 'reinforce'; unitId: string; pos: Vec2; seen?: boolean } // Т.319 (#642): seen — загін бачить клітинку появи
  // п29.3 (ADR-0237 п. 4–5): привид вистрілив із невидимості (перед подією пострілу); заклинач поставив
  // «Оберіг» / підлікував свого; «Оберіг» поглинув шкоду (перед подією шкоди, left — скільки лишилось)
  | { type: 'unveil'; unitId: string; own?: true } // п75.3 (ADR-0352): own — дія чи тенета бійця з виробом зі здобичі
  | { type: 'ward'; unitId: string; targetId: string; amount: number }
  | { type: 'ward_hit'; unitId: string; absorbed: number; left: number }
  | { type: 'mend'; unitId: string; targetId: string; healed: number }
  // п29.5 (ADR-0239): матка покликала зграю (у кінці ходу ворогів); бос перейшов у другу стадію (після події шкоди);
  // щит Вартового поглинув шкоду влучання (перед подією шкоди)
  | { type: 'nest_call'; unitId: string; spawned: string[] }
  | { type: 'charge_planted'; unitId: string; pos: Vec2; left: number; ritual?: true } // п33.4: left — незакладених після цього; п36.7: коло
  | { type: 'blast'; killed: string[] } // п33.4: вибух «Диверсії»; загиблі — далі подіями death
  | { type: 'boss_stage'; unitId: string }
  // п30.8 (ADR-0253): «Хвиля Голосу» Аватара — шкода кожному бійцю, якого він бачить (смерті — слідом)
  | { type: 'voice_wave'; unitId: string; hits: { unitId: string; damage: number }[] }
  | { type: 'boss_shield'; unitId: string; absorbed: number }
  // п29.9 (ADR-0243): «Димова шашка» — хмара на клітинках `cells`; «Глушник» — заглушені `targets` (порядок юнітів);
  // заглушений пропустив хід (на початку ходу своєї сторони, після події `turn`); хмара розвіялась (на початку ходу загону)
  | { type: 'smoke'; unitId: string; center: Vec2; cells: Vec2[] }
  | { type: 'jam'; unitId: string; targets: string[] }
  | { type: 'jammed'; unitId: string }
  | { type: 'smoke_end'; cells: Vec2[] }
  // ADR-0366 п. 10, 12: «Жайвора» запущено над `pos`; відлік скінчився — апарат зник (на початку ходу своєї сторони)
  | { type: 'skylark'; unitId: string; pos: Vec2 }
  // ADR-0379 п. 11: shot — «Жайвора» збило Око
  | { type: 'skylark_end'; pos: Vec2; shot?: true }
  // ADR-0379 п. 13: заклинач відкрив Погляд Розриву над `pos`; знак зник — за відліком чи (shot) від пострілу бійця
  | { type: 'rift_sight'; unitId: string; pos: Vec2 }
  | { type: 'rift_sight_end'; pos: Vec2; shot?: true }
  // ADR-0368 п. 17, 19: «Крота» пущено на клітинку; чужий вибух знищив його без вибуху (свій вибух — подія grenade з mine)
  | { type: 'mole'; unitId: string; pos: Vec2 }
  | { type: 'mole_lost'; pos: Vec2 }
  // ADR-0368 п. 31, 33: «Пастку Розриву» помітив боєць unitId (без поля — «Жайвір»); помічену знято без вибуху —
  // пострілом чи чужим вибухом (про непомічену журнал мовчить). Спрацювала — подія grenade з trap.
  | { type: 'trap_seen'; pos: Vec2; unitId?: string }
  | { type: 'trap_cleared'; pos: Vec2 }
  // п63.2 (ADR-0323 п. 2, 9): стрибок Мерехтуна — перенесення, не рух клітинками: дозор не стріляє (from — клітинка до)
  | { type: 'blink'; unitId: string; from: Vec2; to: Vec2; own?: true }
  | { type: 'shard_pick'; unitId: string; pos: Vec2 } // п63.2 (ADR-0323 п. 5, 14): боєць підібрав уламок
  // п70.2 (ADR-0333 п. 2, 9–10): тенета Ткача — кидок, юніт почав хід у них (−WEB_AP), зникли
  | { type: 'web'; unitId: string; center: Vec2; cells: Vec2[]; own?: true }
  | { type: 'web_caught'; unitId: string; own?: true }
  | { type: 'web_end'; cells: Vec2[]; own?: true }
  // п70.2 (ADR-0333 п. 5, 14): рахунок «Ретранслятора» — виріс до held або зірвано (був більший за 0)
  | { type: 'relay_link'; held: number; need: number }
  | { type: 'relay_lost' };

// п70.2 (ADR-0333 п. 2, 10): тенета — клітинки, хто кинув і скільки ще ходів іншої сторони вони простоять.
export interface Web {
  cells: Vec2[];
  left: number;
  by: string; // id Ткача чи бійця
  side?: 'player'; // п75.3 (ADR-0352 п. 18): тенета бійця — ловлять ворогів; без поля — тенета Ткача
}

// п29.9 (ADR-0243): хмара «Димової шашки» — клітинки й скільки ще початків ходу сторони кидача вона простоїть.
export interface SmokeCloud {
  cells: Vec2[];
  left: number;
  side: Side; // хто кинув: хмара рахує початки ходу цієї сторони (аудит PR #618)
}

// ADR-0366 п. 9, 12: «Жайвір» — не юніт, а поле стану бою: клітинки не займає, ліній і шляху не закриває, HP не має.
// ADR-0379 п. 13: такий самий запис сторони демонів — знак Погляд Розриву заклинача.
export interface Skylark {
  pos: Vec2;
  side: Side; // хто запустив: відлік меншає на початку ходу цієї сторони
  by: string; // id бійця; його смерть чи евакуація апарата не знімає
  left: number;
}

// ADR-0368 п. 16, 26, 48: міна загону чи «Пастка Розриву» на клітинці — не юніт, а поле стану бою: клітинки не займає,
// ліній і шляху не закриває, HP не має. Вибухає під юнітом іншої сторони (`springTrap`; ADR-0379 — крім літунів над «Кротом»).
export interface Trap {
  kind: 'mole' | 'rift'; // «Кріт» чи «Пастка Розриву»
  pos: Vec2;
  side: Side; // чия: свої на ній не зводять її
  by: string; // id бійця, що пустив (його смерть чи евакуація міни не знімає); у «Пастки Розриву» — RIFT_TRAP_ID
  seen?: true; // інша сторона її помітила (`spotTraps`), до кінця бою; «Крота» демони не бачать ніколи (п. 16)
}

// п29.5 (ADR-0239, рішення власника «Матка в лігві»): матка гнізда кличе зграю — на кожному `every`-му завершеному
// ході ворогів, на другій стадії — щоходу; живих трутнів на полі не більше `cap` (кличе до `size`, скільки влізе).
// Клітинки (`pick`) і юніти (`make`) готує mission.ts — без кидків бойового RNG.
// п30.8 (ADR-0253, рішення власника «Хвиля Голосу», «Дія щоходу»): Аватар Голосу в кінці кожного `every`-го завершеного
// ходу ворогів (на другій стадії — щоходу) б'є «Хвилею Голосу» — `damage` кожному живому бійцю іншої сторони, якого
// бачить (огляд і лінія огляду); укриття не рятує, броня — теж; «Щит» поглинає, як гранату. RNG не викликається.
export interface VoiceRule {
  id: string; // id Аватара
  every: number;
  damage: number;
  turns: number; // завершених ходів ворогів
  // п32.2 (ADR-0263, рішення власника, правило 2 «Б»): Аватар заглушений «Глушником» у цьому ході ворогів —
  // у його кінці «Хвилі Голосу» немає (лічильник іде); ставить endTurn на початку ходу, знімає voiceWave
  jammed?: boolean;
}

// п33.4 (ADR-0265 п. 5): «Диверсія» — точки зарядів (`charges`) і які закладено (`planted`, той самий порядок).
// Після останнього заряду `blastTurn` = хід загону + `fuse`: на початку ходу загону `blastTurn` вибух — бійці
// поза зоною висадки (`evacZone`) гинуть (`blown`). Без поля — бій як до п33.4.
export interface SabotageRule {
  charges: Vec2[];
  planted: boolean[];
  fuse: number;
  blastTurn?: number;
  armedAt?: number; // скільки було евакуйованих у мить останнього заряду (перемога — евакуація після нього)
  blown?: true;
  // п36.7 (ADR-0270 п. 6): фінал «Зірвати ритуал» — та сама дія бійця на клітинці, але точки — ритуальні кола: без
  // відліку й вибуху, перемога — щойно зруйновано всі (missionOutcome); число — ліміт ходів загону.
  ritual?: number;
}

export interface NestRule {
  id: string; // id матки
  every: number;
  size: number;
  cap: number;
  turns: number; // завершених ходів ворогів
  called: number; // покликано трутнів
  pick: (state: GameState, count: number) => Vec2[];
  make: (k: number, pos: Vec2) => Unit;
}

// п23.5 (ADR-0196): правило якоря в бою — кожні `every` ходів ворогів, поки якір живий, поруч
// з'являється юніт від `make` (не більше `max` за бій); клітинка — `rng` серед вільних сусідніх.
// Генератор і фабрику готує mission.ts (окремий потік від сіду місії — бойовий RNG не зсувається).
export interface AnchorRule {
  id: string; // id юніта-якоря
  every: number;
  max: number;
  turns: number; // завершених ходів ворогів
  called: number; // покликано юнітів
  rng: RNG;
  make: (k: number, pos: Vec2) => Unit; // k — номер покликаного від 0
}

// п26.4 (ADR-0216; ADR-0213 п. 14): підкріплення місії зонда — одна хвиля. Після `warnAfter`-го
// завершеного ходу ворогів `pick` обирає клітинки розриву (⚑ і подія reinforce_warn), на початку
// наступного ходу ворогів там з'являються `count` юнітів від `make` (клітинка зайнята — найближча вільна клітинка краю).
// Генератор і фабрику готує mission.ts (окремий потік від сіду місії — бойовий RNG не зсувається).
export interface ReinforceRule {
  count: number;
  warnAfter: number;
  turns: number; // завершених ходів ворогів
  cells?: Vec2[]; // клітинки розриву (обрано разом з ⚑)
  done: boolean;
  // ADR-0371 п. 19–20 («Заслін»): twin — попередження двома ⚑; fake — хибна клітинка (ставить `pick`), поки загін не знає,
  // який ⚑ справжній. Без полів хвиля — як до п84.2.
  twin?: true;
  fake?: Vec2;
  pick: (state: GameState, count: number) => Vec2[]; // порожньо — хвилі в цій місії немає
  make: (k: number, pos: Vec2) => Unit;
}

export interface GameMap {
  width: number;
  height: number;
  blocked: ReadonlySet<string>;
  // п20.2 (ADR-0165 п. 3, 11): низькі перешкоди (ящики, уламки) — не проходяться, але огляд,
  // вогонь і гранату не закривають; дають пів-укриття. Без поля — мапа як до п20.2.
  low?: ReadonlySet<string>;
  // п23.3 (ADR-0194): вода Порту — не проходиться, огляд, вогонь і гранату не закриває, укриття
  // не дає. Без поля — мапа як до п23.3.
  water?: ReadonlySet<string>;
  // п26.4 (ADR-0216; ADR-0213 п. 16–18): особливості мапи району. barrels — бочки «Промзони» (ці клітинки є
  // й у `low`: пів-укриття, не проходяться; вибух прибирає бочку з обох наборів); balconies — балкони
  // «Шпилів» (+точність і +огляд тому, хто на них); vision — огляд на цій мапі («Нетрі», замість
  // VISION_RANGE); lit — клітинки, які підсвічують ліхтарі (видно з відстані до VISION_RANGE). Без полів — як до п26.4.
  // п26.5 (ADR-0217): lamps — клітинки самих ліхтарів (центри `lit`; лише для малювання, правила їх не читають).
  barrels?: ReadonlySet<string>;
  balconies?: ReadonlySet<string>;
  vision?: number;
  lit?: ReadonlySet<string>;
  lamps?: ReadonlySet<string>;
} // "x,y"
export interface GameState {
  map: GameMap;
  units: Unit[];
  turn: number;
  activeSide: Side;
  rng: RNG;
  log: GameEvent[];
  items?: Record<string, UnitItems>; // П11.4: витратники юнітів у цьому бою (id → предмети)
  // П15.2 (ADR-0075): зона висадки — клітинки, з яких можлива евакуація
  // (у місії — SQUAD_SPAWN, mission.ts); без зони (демо-бої) евакуація недоступна.
  evacZone?: Vec2[];
  // П15.2 (ADR-0075): евакуйовані солдати — зняті з поля, поза units.
  // Стан бою (сейв у бою недоступний, ADR-0026): формат сейву не змінюється.
  evacuated?: Unit[];
  // ADR-0381 п. 24: робот, що вийшов через зону висадки. Окремо від `evacuated`: той перелік читають підсумки бою
  // (`squadGone`, мети «Диверсії» й «Порятунку») і розрахунок ростеру, а робот бою не рятує. Без поля — не виходив.
  robotOut?: Unit;
  roles?: Record<string, UnitRole>; // п16.3: ролі оперативників у цьому бою (id → роль)
  doctrine?: BattleDoctrine; // п30.3 (ADR-0248): доктрина загону в цьому бою
  // п18.4 (ADR-0156): зона ворогів, до якої йде бот загону, поки ворога не видно
  // (фінал «Брама Розриву» — свій кут мапи); без поля — ALIEN_SPAWN, як досі.
  enemyZone?: Vec2[];
  // п25.5 (ADR-0211): зона загону без евакуації — штурм на мапі бази: її рамки малює поле; з нею патруль
  // демонів іде до найближчого живого захисника (alienPatrol в ai-bot.ts), нікого — до неї; без поля — SQUAD_SPAWN, як досі.
  homeZone?: Vec2[];
  // п20.2 (ADR-0165 п. 10): укриття цілі множить шанс пострілу й дозору (бої місій);
  // без поля — шанс і журнал як до п20.2.
  cover?: boolean;
  // п53.9 (Т.511): мета бою — одне розмічене об'єднання (objective.ts); без поля — зачистка.
  objective?: BattleObjective;
  reinforce?: ReinforceRule; // п26.4 (ADR-0216): підкріплення місії зонда (зачистка)
  // п26.6 (ADR-0218; ADR-0213 п. 21): фланг ворога (ai.ts flankStep) — лише на клітинку з власним укриттям
  // від бійців (пресети «легкий» і «норма», flankCoverFor у mission.ts); без поля — фланг як на п26.2.
  flankCover?: boolean;
  // п26.4 (ADR-0216; ADR-0213 п. 15): зона висадки місії зонда (кут за сідом) — патруль ворогів іде до неї;
  // без поля — SQUAD_SPAWN, як досі (інциденти, штурм, Брама).
  landing?: Vec2[];
  // п29.9 (ADR-0243): хмари «Димової шашки» (огляд — `hasLineOfSight`); без поля — огляд як до п29.9
  smoke?: SmokeCloud[];
  webs?: Web[]; // п70.2 (ADR-0333): тенета на полі (п75.3: і бійців); без поля — бій як до п70.2
  skylarks?: Skylark[]; // ADR-0366: «Жайвори» над полем (ADR-0379: і знаки демонів); без поля — огляд лише юнітів
  traps?: Trap[]; // ADR-0368: міни й «Пастки Розриву» на полі; без поля — бій як до п83.2
  answers?: true; // ADR-0379: відповіді демонів на апарати загону (п. 11–13); без поля — бій як до п90.2
}

export const MOVE_AP_PER_CELL = 1;
export const HIT_CHANCE_FLOOR = 0.02;
export const HIT_CHANCE_CAP = 0.95;
export const OVERWATCH_AP_COST = 3; // вартість дозору
export const OVERWATCH_ACC_PENALTY = 0.7; // штраф точності реакційного пострілу
// Радіус огляду юніта (Чебишев). п17.3: тут, а не в map.ts, — його бере дозор
// (`triggerOverwatch`); map.ts реекспортує ту саму константу.
export const VISION_RANGE = 12;
// п26.4 (ADR-0216; ADR-0213 п. 18, кандидати): балкон «Шпилів» — +огляд і +точність (додається до точності стрільця).
export const BALCONY_VISION = 2;
export const BALCONY_ACCURACY = 0.1;

// П11.4 (ADR-0058): параметри нових бойових дій. Усі числа — КАНДИДАТИ,
// тунінг probe-симуляціями П11.8 (патерн П10.4).
export const HEAL_AP_COST = 4; // «Лікування»: 4 AP
export const HEAL_AMOUNT = 3; // +3 HP, не вище maxHp
export const GRENADE_AP_COST = 4; // «Кидок гранати»: 4 AP
export const GRENADE_RANGE = 6; // дальність кидка (Чебишев) — менша за радіус огляду 12 (map.ts)
export const GRENADE_DAMAGE: [number, number] = [3, 5]; // пошкодження всієї зони вибуху (один кидок RNG)
// п29.2 (ADR-0236 п. 3, рішення власника «Швидкий, як гончак»): вибух підривника — хрест гранати, шкода гранати
export const BOMB_AP_COST = 1;
// п29.3 (ADR-0237 п. 2, рішення власника «Як в ADR»): «Оберіг» поглинає WARD_AMOUNT шкоди, один активний на
// заклинача; лікування — +MEND_AMOUNT HP раз на хід; обидві дії — у радіусі CAST_RANGE (Чебишев) за CAST_AP_COST.
export const WARD_AMOUNT = 4;
export const MEND_AMOUNT = 3;
export const CAST_RANGE = 6;
export const CAST_AP_COST = 4;
// п29.9 (ADR-0243; рішення власника «Як граната, 3 ходи», «Голем і рій, радіус 3»; числа — probe п29.11 без змін, ADR-0245):
// шашка кидається як граната (AP, дальність, лінія рельєфу, хрест), хмара стоїть SMOKE_TURNS ходів кожної сторони;
// глушник — дія бійця за JAM_AP_COST: голем і трутні рою в радіусі JAM_RADIUS (Чебишев) пропускають наступний хід.
export const SMOKE_AP_COST = 4;
export const SMOKE_RANGE = 6;
export const SMOKE_TURNS = 3;
export const JAM_AP_COST = 4;
export const JAM_RADIUS = 3;
export const JAM_KINDS: readonly EnemyKind[] = ['golem', 'swarm'];
// ADR-0366 п. 10, 12, 13 (вибір власника «Радіус 4 · 2 ходи», решта — перелік картки): запуск за SKYLARK_AP на клітинку
// не далі SKYLARK_RANGE (Чебишев); апарат бачить на SKYLARK_VISION і світить SKYLARK_TURNS ходи своєї сторони.
export const SKYLARK_AP = 3;
export const SKYLARK_RANGE = 10;
export const SKYLARK_VISION = 4;
export const SKYLARK_TURNS = 2;
// ADR-0368 п. 17 (вибір власника «4 AP · до 6 · одна»; числа — кандидати п83.5): пуск «Крота» за MOLE_AP на клітинку не
// далі MOLE_RANGE (Чебишев); вибух — гранати (GRENADE_DAMAGE, хрест).
export const MOLE_AP = 4;
export const MOLE_RANGE = 6;
// ADR-0368 п. 26–31 (вибір власника «За 2 клітинки, стоячи»; число — кандидат п83.5): за скільки клітинок (Чебишев) юніт
// загону помічає «Пастку Розриву». RIFT_TRAP_ID — джерело її вибуху в подіях: юніта з таким id немає, убивство — нікому.
export const RIFT_TRAP_SIGHT = 2;
export const RIFT_TRAP_ID = 'rift-trap';
// ADR-0379 п. 14 (в): відповіді демонів — Око збиває «Жайвора», трутні й Око не зводять «Крота», Погляд Розриву заклинача
// (ціна, дальність, огляд і відлік — «Жайвора»). Увімкнено з п90.4; один бій без них — `CreateGameOptions.answers: false`.
export const DEMON_ANSWERS_IN_PLAY: boolean = true;

// п16.3 (ADR-0147 п. 3): дії ролей; числа — кандидати, probe п16.5.
export const STIM_AP_BONUS = 3; // п22.5: «Стимулятор» — +3 AP цього ходу, сам — 0 AP (кандидат, probe п22.8)
export const DASH_AP_BONUS = 4; // «Ривок»: +4 AP цього ходу, сам — 0 AP, AP може перевищити максимум
export const PRECISE_AP_COST = 6; // «Точний постріл»: 6 AP
export const PRECISE_DAMAGE_MULT = 1.5; // шкода ×1,5 з округленням униз
export const FIELD_AID_AP_COST = 2; // «Польова допомога»: 2 AP
export const FIELD_AID_AMOUNT = HEAL_AMOUNT; // +3 HP за правилом гелю, без гелю
// п22.2 (ADR-0183, рішення власника «А. Підсилення дії ролі»): спеціалізації «Сержанта» в бою.
const BREAKTHROUGH_DASH_BONUS = 6; // «Прорив»: «Ривок» +6 AP замість +4
const HUNTER_DAMAGE_MULT = 2; // «Мисливець»: «Точний постріл» — шкода ×2 замість ×1,5
const SURGEON_AID_AMOUNT = 5; // «Хірург»: «Польова допомога» +5 HP замість +3
export const RESCUER_EXTRA_USES = 1; // «Рятівник»: «Польова допомога» двічі за бій
// п73.2 (ADR-0340 п. 2, 5; рішення власника «Б «Оберіг» · фаза»): «Оберіг» рунника — радіус і число чар Заклинача
// (CAST_RANGE, WARD_AMOUNT), ціна — як у «Польової допомоги».
export const ROLE_WARD_AP_COST = 2;
const BASTION_WARD_AMOUNT = 6; // «Бастіон»: «Оберіг» поглинає 6 замість 4
export const KEEPER_EXTRA_USES = 1; // «Хранитель»: «Оберіг» двічі за бій

export const EVAC_AP_COST = 2; // П15.2 (ADR-0075): «Евакуація» — 2 AP (кандидат, probe П15.5)
// п63.2 (ADR-0323 п. 5, 14): «Підібрати уламок» — 2 AP; носій має −2 AP на кожен свій хід після підбору (кандидати п63.5)
export const SHARD_PICK_AP = 2;
export const SHARD_CARRY_AP = 2;
// п70.2 (ADR-0333 п. 2, 9–10): «Тенета» Ткача — кидок WEB_CAST_AP, центр не далі WEB_RANGE; квадрат 3 × 3 на WEB_TURNS
// ходів загону; хто починає хід у них, має −WEB_AP.
export const WEB_CAST_AP = 4;
export const WEB_RANGE = 8;
export const WEB_TURNS = 2;
export const WEB_AP = 4;
// п75.3 (ADR-0352 п. 5, 19): вироби зі здобичі — «Отрута рою»: + до шкоди першого влучного пострілу за бій; «Вибухова
// суміш»: + до шкоди першого вибуху (граната чи снаряд «Грому»). Решта чисел — чинні: WARD_AMOUNT, WEB_TURNS, WEB_AP.
export const VENOM_DAMAGE = 3;
export const FUSE_DAMAGE = 2;
export const PLANT_AP_COST = 2; // п33.4 (ADR-0265 п. 5): «Закласти заряд» — дія бійця, ціна як в евакуації (кандидат п33.6)

// п17.2: назви режимів у повідомленнях ядра (як підписи плиток UI)

export const RIFLE: Weapon = {
  name: 'АР-14 «Гарт»',
  damage: [3, 6],
  range: 12,
  modes: {
    auto: { apCost: 4, accuracyMod: 0.5, shots: 3 },
    snap: { apCost: 3, accuracyMod: 0.8, shots: 1 },
    aimed: { apCost: 5, accuracyMod: 1.15, shots: 1 },
  },
};

// Зброя прибульців (ітерація 3.6, баланс підібрано масовими симуляціями:
// dmg 2-5 проти 3-6 у гравця + нижча стартова точність прибульців .50/.45/.40 → ~70% перемог гравця,
// в середньому 1.5 уцілілого з 3 — втрати залишаються відчутними).
export const ALIEN_CUTTER: Weapon = {
  name: 'Фазовий різак',
  damage: [2, 5],
  range: 12,
  modes: {
    auto: { apCost: 4, accuracyMod: 0.5, shots: 3 },
    snap: { apCost: 3, accuracyMod: 0.8, shots: 1 },
    aimed: { apCost: 5, accuracyMod: 1.15, shots: 1 },
  },
};

// --- Утиліти ---

// ADR-0003: Детермінізм через ін'єктований RNG (mulberry32)
// ADR-0026: rng.state відкритий лише для збереження/відновлення партії;
// виклик rng не змінюється — це той самий mulberry32, з видимою позицією потоку.
export interface StatefulRng extends RNG {
  state: number; // внутрішній 32-бітний стан генератора
}

export function mulberry32(seed: number): StatefulRng {
  const rng = () => {
    rng.state = (rng.state + 0x6d2b79f5) | 0;
    let t = Math.imul(rng.state ^ (rng.state >>> 15), 1 | rng.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.state = seed >>> 0;
  return rng;
}

function key(pos: Vec2): string {
  return pos.x + ',' + pos.y;
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

// п17.3: клітинки лінії від a до b включно з кінцями (Брезенгем у напрямку a→b) — трасер від краю туману.
export function lineCells(a: Vec2, b: Vec2): Vec2[] {
  return bresenham(a, b);
}

// Т.600: рівно max(dx, dy) + 1 клітинок — довжина відома наперед, тож мутант кроку дає
// хибні клітинки, а не нескінченний цикл, що роздуває масив до стелі пам'яті.
function bresenham(a: Vec2, b: Vec2): Vec2[] {
  let x0 = a.x,
    y0 = a.y;
  const x1 = b.x,
    y1 = b.y;
  const dx = Math.abs(x1 - x0),
    dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1,
    sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  return Array.from({ length: Math.max(dx, dy) + 1 }, () => {
    const pt = { x: x0, y: y0 };
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
    return pt;
  });
}

export function isInside(map: GameMap, pos: Vec2): boolean {
  return pos.x >= 0 && pos.y >= 0 && pos.x < map.width && pos.y < map.height;
}
export function isBlocked(map: GameMap, pos: Vec2): boolean {
  return map.blocked.has(key(pos));
}
// п20.2: низька перешкода (ADR-0165 п. 11).
export function isLow(map: GameMap, pos: Vec2): boolean {
  return map.low?.has(key(pos)) ?? false;
}
// п23.3: вода (ADR-0194).
export function isWater(map: GameMap, pos: Vec2): boolean {
  return map.water?.has(key(pos)) ?? false;
}
// п20.2: клітинка не проходиться — стіна чи низька перешкода (рух, шлях, зона руху);
// п23.3 — і вода; огляд, вогонь і граната — лише стіни (`isBlocked`).
export function isImpassable(map: GameMap, pos: Vec2): boolean {
  return isBlocked(map, pos) || isLow(map, pos) || isWater(map, pos);
}
export function unitAt(state: GameState, pos: Vec2): Unit | undefined {
  return state.units.find((u) => u.alive && u.pos.x === pos.x && u.pos.y === pos.y);
}
// Боєць загону: не машина (турель бази, робот), не цивільний, не генератор. Лише бійці виконують мети бою й тримають бій.
export const isFighter = (u: Unit): boolean => u.side === 'player' && !u.turret && !u.civilian && !u.objective;

export function getUnit(state: GameState, id: string): Unit {
  const u = state.units.find((u) => u.id === id);
  if (!u) throw new Error('Невідомий юніт: ' + id);
  return u;
}
export function requireActive(state: GameState, u: Unit): void {
  if (!u.alive) throw new Error('Юніт ' + u.id + ' мертвий');
  if (u.side !== state.activeSide) throw new Error('Зараз хід не сторони ' + u.side);
}

function lineClear(map: GameMap, from: Vec2, to: Vec2, blockers?: ReadonlySet<string>): boolean {
  const line = bresenham(from, to);
  for (let i = 1; i < line.length - 1; i++) {
    if (isBlocked(map, line[i])) return false;
    if (blockers?.has(key(line[i]))) return false;
  }
  return true;
}

// Лінія лише рельєфом (кінці не рахуються), симетрична (ADR-0087). п17.4: лінія кидка
// гранати — кидок іде над головами, юніти її не закривають (ADR-0149 п. 14).
export function hasTerrainLine(state: GameState, from: Vec2, to: Vec2): boolean {
  return lineClear(state.map, from, to) || lineClear(state.map, to, from);
}

// п26.4 (ADR-0216; ADR-0213 п. 17–18): огляд юніта — `map.vision` («Нетрі») або VISION_RANGE, на балконі
// «Шпилів» — +BALCONY_VISION. Клітинка в межах огляду: не далі за нього або підсвічена ліхтарем
// (`map.lit`) не далі VISION_RANGE. Лінію огляду перевіряє викликач. Без особливостей мапи — d ≤ VISION_RANGE.
export function viewRange(state: GameState, u: Unit): number {
  const base = state.map.vision ?? VISION_RANGE;
  return state.map.balconies?.has(key(u.pos)) ? base + BALCONY_VISION : base;
}
export function inViewRange(state: GameState, from: Vec2, range: number, c: Vec2): boolean {
  const d = distance(from, c);
  return d <= range || (d <= VISION_RANGE && state.map.lit?.has(key(c)) === true);
}
export function inView(state: GameState, u: Unit, c: Vec2): boolean {
  return inViewRange(state, u.pos, viewRange(state, u), c);
}
// п26.4: бонус точності стрільця на балконі (0 — поза балконом; вираз шансу тоді як до п26.4).
// п29.8 (ADR-0242): і «Приціл» на зброї (`Weapon.accBonus`); без модуля й балкона — 0, як до п29.8.
export function shotBonus(state: GameState, u: Unit): number {
  const doctrine = state.doctrine?.acc?.[u.id] ?? 0; // п30.3 (ADR-0248): доктрина загону
  return (state.map.balconies?.has(key(u.pos)) ? BALCONY_ACCURACY : 0) + (u.weapon.accBonus ?? 0) + doctrine;
}

// п30.3 (ADR-0248): AP на початку свого ходу — максимум і бонус доктрини бійця (без доктрини — maxAp, як досі).
export function turnAp(state: Pick<GameState, 'doctrine'>, u: Unit): number {
  return u.maxAp + (state.doctrine?.ap?.[u.id] ?? 0);
}

// п17.4 (ADR-0151, рішення власника «Б. За стороною»): хто з живих юнітів закриває огляд
// і вогонь для сторони side. Свої — завжди (сторона їх знає). Чужі — лише ті, кого бачить
// хоч один свій юніт за першим проходом: глядач v бачить клітинку c, якщо лінія v→c чи c→v
// чиста від рельєфу, від своїх юнітів і від чужих у клітинках, які v уже бачить. Проміжна
// клітинка лінії Брезенгема ближча до v (Чебишов), ніж c, тож означення фундоване відстанню
// і не залежить від невидимих юнітів — туман не видає їх (ADR-0081).
interface SightCache {
  sig: string;
  blocked: ReadonlySet<string>;
  smoke?: ReadonlySet<string>; // п29.9: клітинки хмар (аудит PR #618: не будувати на кожну лінію)
  side: Partial<Record<Side, { blockers: Set<string>; seen: Unit[]; lined?: Set<string> }>>;
}
const sightCache = new WeakMap<GameState, SightCache>();

// Юніт без огляду: закриває лінії, але сам не бачить — «Якір» і вузол щита «Серця» (`anchor`, ADR-0196, ADR-0239),
// генератор «Оборони» (`objective`, ADR-0238). Одне правило для `sightOf`, `sideSees` і `sideVisibleCells` (#1266).
export const sightless = (u: Unit): boolean => u.anchor === true || u.objective === true;

// Хто дивиться за сторону: клітинка й радіус. ADR-0366 п. 13, 24: «Жайвір» — такий самий глядач, як юніт, лише зі своїм
// радіусом (балкон йому не додає), тож `sightOf`, `sideSees` і `sideVisibleCells` беруть глядачів звідси. Викривати
// невидимого (`exposedAt`) може лише юніт.
export interface Viewer {
  pos: Vec2;
  side: Side;
  range: number;
}
export function viewersOf(state: GameState, side: Side): Viewer[] {
  const units = state.units.filter((u) => u.alive && u.side === side && !sightless(u));
  return [
    ...units.map((u) => ({ pos: u.pos, side, range: viewRange(state, u) })),
    ...(state.skylarks ?? []).filter((s) => s.side === side).map((s) => ({ pos: s.pos, side, range: SKYLARK_VISION })),
  ];
}

function sightOf(state: GameState, side: Side): { blockers: Set<string>; seen: Unit[]; lined?: Set<string> } {
  // ключ кешу — живі юніти з позиціями і стіни (у тестах стан міняють напряму)
  let sig = state.map.width + 'x' + state.map.height + '#' + state.map.blocked.size + ':';
  for (const u of state.units) if (u.alive) sig += u.id + '@' + u.pos.x + ',' + u.pos.y + (u.revealed ? '!' : '') + ';';
  for (const c of state.smoke ?? []) sig += '~' + c.cells.map(key).join('|'); // п29.9: хмари змінюють огляд
  for (const s of state.skylarks ?? []) sig += '^' + s.side + key(s.pos); // і «Жайвори»
  let c = sightCache.get(state);
  if (!c || c.sig !== sig || c.blocked !== state.map.blocked) {
    c = { sig, blocked: state.map.blocked, smoke: smokeCells(state), side: {} };
    sightCache.set(state, c);
  }
  const hit = c.side[side];
  if (hit) return hit;
  // п29.3 (ADR-0237 п. 4): невидимий привид для сторони не існує — ні серед видимих, ні закривачем огляду
  const at = new Map<string, Unit>();
  for (const u of state.units) if (u.alive && !hiddenFrom(state, u, side)) at.set(key(u.pos), u);
  const own = state.units.filter((u) => u.alive && u.side === side);
  const foes = state.units.filter((u) => u.alive && u.side !== side && !hiddenFrom(state, u, side));
  const viewers = viewersOf(state, side);
  const memo = new Map<Viewer, Map<string, boolean>>(viewers.map((v) => [v, new Map()]));
  const smoke = c.smoke;
  const seen = foes.filter((e) => viewers.some((v) => firstPassSees(state, v, e.pos, at, memo.get(v) as Map<string, boolean>, smoke)));
  const blockers = new Set<string>([...own, ...seen].map((u) => key(u.pos)));
  // п29.9: закривачі лінії з хмарами — один раз на стан огляду
  const res = { blockers, seen, ...(smoke ? { lined: new Set([...blockers, ...smoke]) } : {}) };
  c.side[side] = res;
  return res;
}

function firstPassSees(
  state: GameState,
  v: Viewer,
  c: Vec2,
  at: Map<string, Unit>,
  memo: Map<string, boolean>,
  smoke: ReadonlySet<string> | undefined // п29.9: хмара — стіна для огляду, у хмарі видно лише впритул
): boolean {
  if (!inViewRange(state, v.pos, v.range, c)) return false; // п26.4: огляд мапи й балкона, ліхтарі
  if (smokeSeparates(smoke, v.pos, c)) return false;
  const ck = key(c);
  const m = memo.get(ck);
  if (m !== undefined) return m;
  const clear = (a: Vec2, b: Vec2): boolean => {
    const line = bresenham(a, b);
    for (let i = 1; i < line.length - 1; i++) {
      if (isBlocked(state.map, line[i]) || smoke?.has(key(line[i]))) return false;
      const u = at.get(key(line[i]));
      if (u === undefined) continue; // сам глядач — кінець лінії, проміжною клітинкою не буває
      if (u.side === v.side || firstPassSees(state, v, line[i], at, memo, smoke)) return false;
    }
    return true;
  };
  const r = ck === key(v.pos) || clear(v.pos, c) || clear(c, v.pos);
  memo.set(ck, r);
  return r;
}

// Чи викриває хтось зі сторони side невидимого в клітинці at: живий юніт з оглядом упритул (Чебишев 1). Юніт без огляду
// («Якір», вузол щита, генератор) нічого не помічає (ADR-0359). Одне правило для ядра й шару відображення.
export function exposedAt(units: readonly Unit[], at: Vec2, side: Side): boolean {
  return units.some((o) => o.alive && o.side === side && !sightless(o) && distance(o.pos, at) <= 1);
}

// п29.3 (ADR-0237 п. 4; ADR-0235 п. 12, EARS 4): привид невидимий для сторони side, доки не стріляв у цьому бою
// (`revealed`) і ніхто з side його не викриває (`exposedAt`). п75.3 (ADR-0352 п. 20): так само боєць у
// «Плащі тіні» — для ворогів. Решта юнітів — не приховані.
const veils = (u: Unit): boolean => u.kind === 'shadow' || u.cloak === true;
export function hiddenFrom(state: { readonly units: readonly Unit[] }, u: Unit, side: Side): boolean {
  if (!u.alive || !veils(u) || u.side === side || u.revealed) return false;
  return !exposedAt(state.units, u.pos, side);
}

// Закривачі огляду для сторони: свої живі юніти і чужі, яких сторона бачить (п17.4).
export function sightBlockers(state: GameState, side: Side): ReadonlySet<string> {
  return sightOf(state, side).blockers;
}

// Чужі живі юніти, яких бачить сторона side (п17.4): вони ж — видимі вороги туману.
export function seenEnemies(state: GameState, side: Side): Unit[] {
  return [...sightOf(state, side).seen];
}

// Лінія огляду й вогню для сторони side: проміжні клітинки (без кінців) — без рельєфу і без
// закривачів сторони (sightBlockers). Растеризація залежить від напрямку, тож лінія чиста,
// якщо чиста хоч в один бік — за тих самих закривачів правило симетричне (ADR-0087).
// ignore — клітинка, яку не рахувати закривачем (юніт, що оцінює позицію, куди піде, ШІ).
// п29.9 (ADR-0243): хмара «Димової шашки» — закривач для обох сторін (лінія крізь неї закрита), а хто в ній — бачить
// і видимий лише впритул (Чебишев 1); лінія кидка (`hasTerrainLine`) хмари не бачить.
export function hasLineOfSight(state: GameState, from: Vec2, to: Vec2, side: Side, ignore?: Vec2): boolean {
  return sightLines(state, side, ignore)(from, to);
}

// Те саме для багатьох ліній одного стану: закривачі сторони рахуються раз, а не на кожну клітинку. Стан змінився — узяти знову.
export function sightLines(state: GameState, side: Side, ignore?: Vec2): (from: Vec2, to: Vec2) => boolean {
  const sight = sightOf(state, side);
  const smoke = sightCache.get(state)?.smoke;
  let blockers: ReadonlySet<string> = sight.lined ?? sight.blockers;
  // ignore — лише юніт: клітинку хмари закривачем лишаємо
  if (ignore !== undefined && sight.blockers.has(key(ignore)) && !smoke?.has(key(ignore))) {
    const b = new Set(blockers);
    b.delete(key(ignore));
    blockers = b;
  }
  return (from, to) =>
    !smokeSeparates(smoke, from, to) && (lineClear(state.map, from, to, blockers) || lineClear(state.map, to, from, blockers));
}

// п17.2 (ADR-0149 п. 10): чи має зброя режим (без `only` — усі три).
export function weaponHasMode(w: Weapon, mode: ShotMode): boolean {
  return w.only === undefined || w.only.includes(mode);
}

// п20.2 (ADR-0165 п. 1–2, 9–10; ADR-0166): укриття цілі з боку стрільця.
export type CoverLevel = 'none' | 'half' | 'full';
// Множник шансу за укриттям цілі: фланг (без укриття) ×1,2, пів ×0,75, повне ×0,5.
export const COVER_MULT: Readonly<Record<CoverLevel, number>> = { none: 1.2, half: 0.75, full: 0.5 };
const COVER_RANK: Readonly<Record<CoverLevel, number>> = { none: 0, half: 1, full: 2 };

// Укриття цілі target від стрільця в клітинці shooter. Сусід N = target + a, a = (dx, dy) —
// «з боку стрільця», коли кут між a і b = shooter − target не більший за 45° (цілочисельно:
// dot > 0 і 2·dot² ≥ |a|²·|b|², межа включно); стіна в такому сусіді — повне, низька
// перешкода — пів, з кількох — найсильніше; немає — фланг. Стрілець у сусідній клітинці
// цілі (впритул, і по діагоналі) — завжди фланг (рішення власника п20.2 «Б»). Юніти укриття
// не дають (ADR-0151).
export function coverOf(map: GameMap, target: Vec2, shooter: Vec2): CoverLevel {
  const bx = shooter.x - target.x,
    by = shooter.y - target.y;
  if (Math.max(Math.abs(bx), Math.abs(by)) <= 1) return 'none';
  const bb = bx * bx + by * by;
  let best: CoverLevel = 'none';
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const dot = dx * bx + dy * by;
      if (dot <= 0 || 2 * dot * dot < (dx * dx + dy * dy) * bb) continue;
      const n = { x: target.x + dx, y: target.y + dy };
      const c: CoverLevel = isBlocked(map, n) ? 'full' : isLow(map, n) ? 'half' : 'none';
      if (COVER_RANK[c] > COVER_RANK[best]) best = c;
    }
  }
  return best;
}

// Укриття, що діє на постріл shooter → target у цьому бою: undefined — бій без опції
// `cover` чи зброя ближнього бою (дальність 1, «Кігті»): шанс як до п20.2.
export function shotCover(state: GameState, shooter: Unit, target: Unit): CoverLevel | undefined {
  if (!state.cover || shooter.weapon.range <= 1) return undefined;
  return coverOf(state.map, target.pos, shooter.pos);
}

// Шанс у межах HIT_CHANCE_FLOOR…HIT_CHANCE_CAP.
function clampChance(p: number): number {
  return Math.min(HIT_CHANCE_CAP, Math.max(HIT_CHANCE_FLOOR, p));
}

// Точність солдата × режим пострілу (ADR-0004); п20.2: × множник укриття цілі, якщо його
// передано (`shotCover`); без укриття — як до п20.2.
// п22.6 (ADR-0188): evade — множник цілі «Тіні» (`Unit.evade`); без нього — вираз як до п22.6.
// п26.4 (ADR-0216): bonus — бонус балкона (`shotBonus`) до точності стрільця; 0 — вираз як до п26.4.
export function calculateHitChance(attacker: Unit, mode: ShotMode, cover?: CoverLevel, evade?: number, bonus = 0): number {
  const mod = attacker.weapon.modes[mode].accuracyMod;
  const acc = attacker.firingAccuracy + bonus;
  const base = cover === undefined ? acc * mod : acc * mod * COVER_MULT[cover];
  return clampChance(evade === undefined ? base : base * evade);
}

// --- Фабрики ---

export function makeUnit(init: Partial<Unit> & { id: string; side: Side; pos: Vec2 }): Unit {
  return {
    name: init.id,
    hp: 10,
    maxHp: 10,
    ap: 10,
    maxAp: 10,
    firingAccuracy: 0.6,
    weapon: RIFLE,
    alive: true,
    kills: 0,
    overwatch: false,
    ...init,
  };
}

export interface CreateGameOptions {
  map: GameMap;
  units: Unit[];
  rng?: RNG;
  startingSide?: Side;
  items?: Record<string, UnitItems>; // П11.4: витратники юнітів у цьому бою
  evacZone?: Vec2[]; // П15.2 (ADR-0075): зона висадки для евакуації (mission.ts)
  roles?: Record<string, UnitRole>; // п16.3: ролі оперативників (deployRoles у squad.ts)
  doctrine?: BattleDoctrine; // п30.3 (ADR-0248): доктрина загону (deployDoctrine у doctrine.ts)
  enemyZone?: Vec2[]; // п18.4: зона ворогів для бота загону (брама)
  homeZone?: Vec2[]; // п25.5: зона загону штурму на мапі бази (патруль ворогів, рамки поля)
  cover?: boolean; // п20.2 (ADR-0165 п. 10): укриття в шансі — бої місій
  flankCover?: boolean; // п26.6 (ADR-0218): фланг ворога лише з власного укриття
  answers?: boolean; // ADR-0379: відповіді демонів; типово — DEMON_ANSWERS_IN_PLAY
}

export function createGame(opts: CreateGameOptions): GameState {
  const state: GameState = {
    map: opts.map,
    units: opts.units,
    turn: 1,
    activeSide: opts.startingSide ?? 'player',
    rng: opts.rng ?? mulberry32(42),
    log: [],
    items: opts.items,
    evacZone: opts.evacZone?.map((c) => ({ ...c })), // П15.2: копія — зона не мутується боєм
    evacuated: [], // П15.2 (ADR-0075): евакуйовані цього бою
  };
  // п16.3: копія — бій змінює used, переданий об'єкт лишається як був; без ролей — стан як до п16.3
  if (opts.roles) state.roles = Object.fromEntries(Object.entries(opts.roles).map(([id, r]) => [id, { ...r }]));
  if (opts.enemyZone) state.enemyZone = opts.enemyZone.map((c) => ({ ...c })); // п18.4: без поля — стан як досі
  if (opts.homeZone) state.homeZone = opts.homeZone.map((c) => ({ ...c })); // п25.5: без поля — стан як досі
  if (opts.cover) state.cover = true; // п20.2: без опції — стан як досі
  if (opts.flankCover) state.flankCover = true; // п26.6: без опції — стан як досі
  if (opts.doctrine) state.doctrine = opts.doctrine; // п30.3: без опції — стан як досі
  if (opts.answers ?? DEMON_ANSWERS_IN_PLAY) state.answers = true; // ADR-0379: вимкнено — стан як досі
  for (const u of state.units) if (u.side === state.activeSide) u.ap = turnAp(state, u);
  for (const u of state.units) lootStart(u, state.items?.[u.id]?.loot);
  return state;
}

// п75.3 (ADR-0352 п. 20–21): початок бою — «Плащ тіні» ховає бійця, «Руна оберегу» ставить на нього «Оберіг».
function lootStart(u: Unit, loot: LootItemId | undefined): void {
  if (loot === 'cloak') u.cloak = true;
  if (loot === 'rune') u.ward = WARD_AMOUNT;
}

// п75.3 (ADR-0352 п. 19): перша нагода виробу id додати шкоди за бій — bonus і подія; далі й без виробу — 0. Без RNG.
function lootBonus(state: GameState, u: Unit, id: 'venom' | 'fuse', bonus: number): number {
  const items = state.items?.[u.id];
  if (items?.loot !== id || items.lootUsed) return 0;
  items.lootUsed = true;
  state.log.push({ type: 'loot', unitId: u.id, id, bonus });
  return bonus;
}

// --- Дії ---

export function endTurn(state: GameState): void {
  const next: Side = state.activeSide === 'player' ? 'alien' : 'player';
  if (next === 'player') state.turn += 1;
  const obj = state.objective;
  if (next === 'player' && obj?.kind === 'anchor') anchorCall(state, obj); // п23.5: кінець ходу ворогів
  if (state.reinforce) reinforceStep(state, state.reinforce, next); // п26.4: ⚑ у кінці ходу ворогів, поява — на початку
  for (const w of objectiveWaves(state)) reinforceStep(state, w, next); // п29.4: хвилі «Оборони» — той самий крок
  if (next === 'player' && obj?.kind === 'nest') nestCall(state, obj); // п29.5: кінець ходу ворогів
  if (next === 'player' && obj?.kind === 'voice') voiceWave(state, obj); // п30.8: кінець ходу ворогів
  if (next === 'player' && obj?.kind === 'sabotage') sabotageBlast(state, obj); // п33.4: вибух — на початку ходу загону
  if (next === 'player' && obj?.kind === 'relay') relayCount(state, obj); // п70.2: кінець ходу ворогів
  if (state.webs) webExpire(state, state.webs, next); // п70.2: кінець ходу загону; п75.3: і ворогів — тенета бійців
  state.activeSide = next;
  if (state.smoke) smokeTick(state, next); // п29.9: хмари рахують початки ходу сторони кидача
  if (state.skylarks) skylarkTick(state, state.skylarks, next);
  // на початку свого ходу дозор скидається (AP зарезервовані минулого разу)
  for (const u of state.units)
    if (u.side === next && u.alive) {
      u.ap = turnAp(state, u);
      u.overwatch = false;
    }
  const shard = objectiveOf(state, 'shard'); // п63.2 (ADR-0323 п. 14): вантаж — −SHARD_CARRY_AP на кожен свій хід носія
  const carrier = shard?.carrier === undefined ? undefined : state.units.find((u) => u.id === shard.carrier);
  if (carrier?.alive && carrier.side === next) carrier.ap = Math.max(0, carrier.ap - SHARD_CARRY_AP);
  state.log.push({ type: 'turn', turn: state.turn, side: next });
  if (state.webs) webCatch(state, state.webs, next); // п70.2: початок ходу загону; п75.3: і ворогів
  // п29.9 (ADR-0243): заглушений «Глушником» пропускає цей хід — AP 0
  for (const u of state.units)
    if (u.side === next && u.jammed) {
      delete u.jammed;
      if (!u.alive) continue;
      u.ap = 0;
      const voice = objectiveOf(state, 'voice');
      if (voice?.id === u.id) voice.jammed = true; // п32.2 (ADR-0263, правило 2)
      state.log.push({ type: 'jammed', unitId: u.id });
    }
  spotTraps(state, next, state.units, state.skylarks); // ADR-0368 п. 31: на початку ходу загону
  noteRifts(state); // ADR-0371 п. 19: і ⚑, щойно показаний, і огляд після хмар та «Жайворів», що згасли
}

// п70.2 (ADR-0333 п. 10): початок ходу загону — кожен його живий юніт у тенетах (і цивільний; крім генератора — він не
// діє) має −WEB_AP, не менше 0, раз на хід, хоч би тенета перекрились; тенетам лишилось на хід менше.
// п75.3 (ADR-0352 п. 5, 18): тенета бійця — так само на початку ходу ворогів, крім босів, якоря й вузлів щита.
const webThreatens = (w: Web, side: Side): boolean => (w.side === 'player' ? 'alien' : 'player') === side;
export const webHolds = (u: Unit): boolean =>
  !u.objective && !u.anchor && !u.node && u.kind !== 'queen' && u.kind !== 'warden' && u.kind !== 'avatar';
function webCatch(state: GameState, all: Web[], side: Side): void {
  const webs = all.filter((w) => webThreatens(w, side));
  for (const u of state.units) {
    if (u.side !== side || !u.alive || !webHolds(u) || !webs.some((w) => inCells(u.pos, w.cells))) continue;
    u.ap = Math.max(0, u.ap - WEB_AP);
    state.log.push({ type: 'web_caught', unitId: u.id, ...(side === 'alien' ? { own: true as const } : {}) });
  }
  for (const w of webs) w.left -= 1;
}

// п70.2 (ADR-0333 п. 9–10): кінець ходу загону — тенета, що простояли WEB_TURNS його ходів, зникають (і коли Ткача
// вбито — стоять свій строк); далі Ткач може кинути нові. п75.3: тенета бійця — у кінці ходу ворогів (next — чий далі).
function webExpire(state: GameState, webs: Web[], next: Side): void {
  const over = (w: Web): boolean => w.left <= 0 && !webThreatens(w, next);
  for (const w of webs)
    if (over(w)) {
      const own = w.side === 'player' ? { own: true as const } : {}; // п75.4: зникає сітка бійця — кадр її вигляду
      state.log.push({ type: 'web_end', cells: w.cells.map((c) => ({ ...c })), ...own });
    }
  const rest = webs.filter((w) => !over(w));
  if (rest.length > 0) state.webs = rest;
  else delete state.webs;
}

// п70.2 (ADR-0333 п. 5, 14): рахунок «Ретранслятора» наприкінці ходу ворогів — у зоні живий боєць загону й жодного живого
// ворога (і невидимого) → +1, інакше — з нуля.
function relayCount(state: GameState, r: ObjectiveOf<'relay'>): void {
  const inside = state.units.filter((u) => u.alive && inCells(u.pos, r.zone));
  if (inside.some(isFighter) && !inside.some((u) => u.side === 'alien')) {
    r.held += 1;
    state.log.push({ type: 'relay_link', held: r.held, need: r.need });
    return;
  }
  if (r.held > 0) state.log.push({ type: 'relay_lost' });
  r.held = 0;
}

// п33.4 (ADR-0265 п. 5): вибух «Диверсії» — раз, коли хід загону дійшов до `blastTurn`: живі юніти загону поза зоною
// висадки гинуть (порядок units; без RNG). Вороги вибуху не зазнають (правило про них не каже).
function sabotageBlast(state: GameState, s: SabotageRule): void {
  if (s.blown || s.blastTurn === undefined || state.turn < s.blastTurn) return;
  s.blown = true;
  const zone = state.evacZone ?? [];
  const dead = state.units.filter((u) => u.side === 'player' && u.alive && !zone.some((c) => c.x === u.pos.x && c.y === u.pos.y));
  state.log.push({ type: 'blast', killed: dead.map((u) => u.id) });
  for (const u of dead) {
    u.hp = 0;
    u.alive = false;
    u.overwatch = false;
    state.log.push({ type: 'death', unitId: u.id, killerId: u.id });
  }
}

// Ходів загону до вибуху (для лічильника «Вибух через N»): undefined — відлік не почався або вибух уже був.
export function blastIn(state: Pick<GameState, 'objective' | 'turn'>): number | undefined {
  const s = objectiveOf(state, 'sabotage');
  if (!s || s.blown || s.blastTurn === undefined) return undefined;
  return Math.max(0, s.blastTurn - state.turn);
}

// п29.9 (ADR-0243): хмара, кинута в хід загону N, стоїть ходи ворогів N, N+1, N+2 і зникає на початку ходу загону N+3
// (кинута стороною ворогів — так само від її ходів: «3 ходи кожної сторони»).
function smokeTick(state: GameState, next: Side): void {
  const clouds = state.smoke ?? [];
  for (const c of clouds) if (c.side === next) c.left -= 1;
  for (const c of clouds) if (c.left <= 0) state.log.push({ type: 'smoke_end', cells: c.cells.map((p) => ({ ...p })) });
  const rest = clouds.filter((c) => c.left > 0);
  if (rest.length > 0) state.smoke = rest;
  else delete state.smoke;
}

// ADR-0366 п. 12: запущений у хід N світить ходи N і N + 1 своєї сторони та обидва ходи ворогів після них і зникає на
// початку ходу N + 2.
function skylarkTick(state: GameState, all: readonly Skylark[], next: Side): void {
  for (const s of all) if (s.side === next) s.left -= 1;
  dropSkylarks(
    state,
    all.filter((s) => s.left <= 0)
  );
}

// Апарати чи знаки gone зникають разом з оглядом: за відліком або (shot) від пострілу — подія кожного за його стороною.
function dropSkylarks(state: GameState, gone: readonly Skylark[], shot = false): void {
  for (const s of gone)
    state.log.push({
      type: s.side === 'alien' ? 'rift_sight_end' : 'skylark_end',
      pos: { ...s.pos },
      ...(shot ? { shot: true as const } : {}),
    });
  const rest = (state.skylarks ?? []).filter((s) => !gone.includes(s));
  if (rest.length > 0) state.skylarks = rest;
  else delete state.skylarks;
}

// п29.9 (ADR-0243): клітинки під хмарами (undefined — хмар немає, огляд як до п29.9).
export function smokeCells(state: Pick<GameState, 'smoke'>): ReadonlySet<string> | undefined {
  if (!state.smoke || state.smoke.length === 0) return undefined;
  return new Set(state.smoke.flatMap((c) => c.cells.map(key)));
}

// п29.9 (ADR-0243, рішення власника «Як граната, 3 ходи»): хто стоїть у хмарі — бачить і видимий лише впритул.
function smokeSeparates(smoke: ReadonlySet<string> | undefined, a: Vec2, b: Vec2): boolean {
  return smoke !== undefined && distance(a, b) > 1 && (smoke.has(key(a)) || smoke.has(key(b)));
}

// п23.5 (ADR-0196): якір кличе підкріплення — на кожному `every`-му завершеному ході ворогів, поки
// живий і покликано менше `max`; клітинка — випадкова (генератор правила) серед восьми сусідніх у межах
// мапи, прохідних і вільних; вільних немає — цього разу без підкріплення (лічильник не росте).
const NEIGHBORS8: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];
function anchorCall(state: GameState, rule: AnchorRule): void {
  rule.turns += 1;
  const a = state.units.find((u) => u.id === rule.id);
  if (!a?.alive || rule.called >= rule.max || rule.turns % rule.every !== 0) return;
  const free = NEIGHBORS8.map(([dx, dy]) => ({ x: a.pos.x + dx, y: a.pos.y + dy })).filter(
    (c) => isInside(state.map, c) && !isImpassable(state.map, c) && !unitAt(state, c)
  );
  if (free.length === 0) return;
  const pos = free[Math.floor(rule.rng() * free.length)];
  const u = rule.make(rule.called, pos);
  rule.called += 1;
  state.units.push(u);
  state.log.push({ type: 'anchor_call', anchorId: a.id, unitId: u.id, pos: { ...pos } });
  springTrap(state, u);
}

// п29.5 (ADR-0239): виклик зграї маткою (кінець ходу ворогів). Матка мертва — нічого; клітинок менше — менше трутнів.
function nestCall(state: GameState, rule: NestRule): void {
  rule.turns += 1;
  const q = state.units.find((u) => u.id === rule.id);
  if (!q?.alive) return;
  if (!q.raged && rule.turns % rule.every !== 0) return;
  const live = state.units.filter((u) => u.alive && u.side === q.side && u.kind === 'swarm').length;
  const count = Math.min(rule.size, rule.cap - live);
  if (count <= 0) return;
  const spawned: string[] = [];
  for (const pos of rule.pick(state, count)) {
    const u = rule.make(rule.called, pos);
    rule.called += 1;
    state.units.push(u);
    // подія — одна на зграю, з першим трутнем: перелік доповнюють наступні, а вибух міни стоїть у журналі після неї
    if (spawned.push(u.id) === 1) state.log.push({ type: 'nest_call', unitId: q.id, spawned });
    springTrap(state, u); // ADR-0368 п. 20: у мить своєї появи, наступного ще немає
  }
}

// п30.8 (ADR-0253): «Хвиля Голосу» (кінець ходу ворогів). Аватар мертвий чи нікого не бачить — нічого (лічильник іде).
// п32.2 (ADR-0263, правило 2): заглушений «Глушником» Аватар пропускає хід разом із «Хвилею» (лічильник теж іде).
// Подія — перед смертями (рендер: кадр хвилі, потім згасання загиблих).
function voiceWave(state: GameState, rule: VoiceRule): void {
  rule.turns += 1;
  if (rule.jammed) {
    delete rule.jammed;
    return;
  }
  const a = state.units.find((u) => u.id === rule.id);
  if (!a?.alive) return;
  if (!a.raged && rule.turns % rule.every !== 0) return;
  const targets = state.units.filter(
    (t) =>
      t.alive &&
      t.side !== a.side &&
      !hiddenFrom(state, t, a.side) &&
      inView(state, a, t.pos) &&
      hasLineOfSight(state, a.pos, t.pos, a.side)
  );
  if (targets.length === 0) return;
  const hits = targets.map((t) => ({ unitId: t.id, damage: useShield(state, t) ? 0 : rule.damage }));
  state.log.push({ type: 'voice_wave', unitId: a.id, hits });
  for (const h of hits) {
    const t = getUnit(state, h.unitId);
    t.hp -= h.damage;
    if (t.hp > 0) continue;
    t.hp = 0;
    t.alive = false;
    a.kills += 1;
    state.log.push({ type: 'death', unitId: t.id, killerId: a.id });
  }
}

// п26.4 (ADR-0216): хвиля підкріплення. Кінець `warnAfter`-го ходу ворогів — клітинки розриву (⚑);
// початок наступного ходу ворогів — поява (AP нові юніти отримують разом зі своєю стороною в endTurn).
function reinforceStep(state: GameState, rule: ReinforceRule, next: Side): void {
  if (next === 'player') {
    rule.turns += 1;
    // Т.319 (#642): клітинок розриву не знайшлось — ⚑ пробує знову в кінці кожного наступного ходу ворогів
    // (брифінг обіцяє розрив «після» warnAfter-го ходу); генератор pick без клітинок кидків не робить
    if (rule.turns < rule.warnAfter || rule.cells !== undefined) return;
    const cells = rule.pick(state, rule.count).map((c) => ({ ...c }));
    if (cells.length === 0) return;
    rule.cells = cells;
    const { fake } = rule;
    if (fake === undefined) state.log.push({ type: 'reinforce_warn', cells: cells.map((c) => ({ ...c })) });
    else state.log.push({ type: 'reinforce_warn', cells: riftPair(cells[0], fake), twin: true });
    return;
  }
  if (rule.done || rule.cells === undefined) return;
  rule.done = true;
  delete rule.fake; // ADR-0371 п. 19: ніхто не глянув — хибний ⚑ зникає з появою хвилі
  reinforceSpots(state, rule.cells).forEach((pos, k) => {
    if (pos === null) return;
    const u = rule.make(k, pos);
    state.units.push(u);
    // Т.319 (#642): чи бачить загін появу — у мить появи, а не в мить читання журналу
    state.log.push({ type: 'reinforce', unitId: u.id, pos: { ...pos }, seen: sideSees(state, 'player', pos) });
    springTrap(state, u); // ADR-0368 п. 20: у мить своєї появи, наступного ще немає
  });
}

// Т.319 (#642): де з'являться юніти хвилі з клітинок розриву cells — по черзі, кожен на найближчу вільну
// клітинку краю з урахуванням попередніх (null — місця немає). Те саме для ⚑ на полі (рендер) і для появи.
// taken — клітинки, вже зайняті попередніми хвилями того самого ходу (поповнюється); seenBy — рахувати зайнятими
// лише юніти цієї сторони і ворогів, яких вона бачить (⚑ не видає ворога в тумані, аудит PR #663).
export function reinforceSpots(state: GameState, cells: readonly Vec2[], taken: Set<string> = new Set(), seenBy?: Side): (Vec2 | null)[] {
  return cells.map((c) => {
    const pos = nearestFreeEdge(state, c, taken, seenBy);
    if (pos !== null) taken.add(pos.x + ',' + pos.y);
    return pos;
  });
}

// Т.319 (аудит PR #663): ⚑ усіх хвиль, що чекають появи, — у порядку появи (endTurn: підкріплення, далі хвилі «Оборони»)
// зі спільними зайнятими клітинками; seenBy — як у reinforceSpots. ADR-0371 п. 33–34: загонові, який не знає справжньої
// клітинки, — обидві, по одному ⚑ (розміру хвилі не видно).
export function pendingRiftSpots(state: GameState, seenBy?: Side): Vec2[] {
  const taken = new Set<string>();
  return [...(state.reinforce ? [state.reinforce] : []), ...objectiveWaves(state)]
    .filter((w) => w.cells !== undefined && !w.done)
    .flatMap((w) => {
      const cells = w.cells as Vec2[];
      return seenBy === 'player' && w.fake !== undefined ? riftPair(cells[0], w.fake) : reinforceSpots(state, cells, taken, seenBy);
    })
    .filter((p): p is Vec2 => p !== null);
}

// ADR-0371 п. 27, 33: клітинки ⚑ зі знаком «?» — пари, яких загін ще не розрізнив; яка справжня, перелік не каже.
export function doubtfulRifts(state: GameState): Vec2[] {
  return objectiveWaves(state).flatMap((w) =>
    w.done || w.cells === undefined || w.fake === undefined ? [] : riftPair(w.cells[0], w.fake)
  );
}

// Дві клітинки ⚑ рядками мапи: порядок не каже, яка з них справжня.
function riftPair(rift: Vec2, fake: Vec2): Vec2[] {
  return [{ ...rift }, { ...fake }].sort((a, b) => a.y - b.y || a.x - b.x);
}

// ADR-0371 п. 19: щойно загін (боєць чи «Жайвір») бачить будь-яку з двох клітинок ⚑, хибна зникає, а справжня лишається
// відомою до появи хвилі. Кличе кожне місце, де огляд загону може відкритись: крок і «Стрибок», запуск «Жайвора», постріл
// і вибух (загиблий більше не закриває лінії), «Димова шашка», евакуація, кінець ходу. Без RNG; в інших боях хибних клітинок немає.
export function noteRifts(state: GameState): void {
  for (const w of objectiveWaves(state)) {
    const { cells, fake } = w;
    if (cells === undefined || fake === undefined) continue;
    if (!sideSees(state, 'player', cells[0]) && !sideSees(state, 'player', fake)) continue;
    delete w.fake;
    state.log.push({ type: 'rift_known', pos: { ...cells[0] }, fake: { ...fake } });
  }
}

// ADR-0213 п. 14 (аудит PR #584): найближча до c прохідна вільна клітинка краю мапи (Манхеттен; рівність —
// менший y, далі x); c вільна — вона сама; немає — null.
function nearestFreeEdge(state: GameState, c: Vec2, taken: ReadonlySet<string>, seenBy?: Side): Vec2 | null {
  const { width: w, height: h } = state.map;
  let best: Vec2 | null = null;
  let bestD = Infinity;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (x !== 0 && y !== 0 && x !== w - 1 && y !== h - 1) continue;
      const p = { x, y };
      if (isImpassable(state.map, p) || taken.has(x + ',' + y)) continue;
      const u = unitAt(state, p);
      if (u && (seenBy === undefined || u.side === seenBy || sideSees(state, seenBy, p))) continue;
      const d = Math.abs(x - c.x) + Math.abs(y - c.y);
      if (d < bestD) {
        best = p;
        bestD = d;
      }
    }
  return best;
}

// Заступа: резервація AP за один хід до початку ходу ворога.
export function setOverwatch(state: GameState, unitId: string): void {
  const u = getUnit(state, unitId);
  requireActive(state, u);
  if (u.civilian || u.anchor) throw new RuleError(u.civilian ? 'watch.civilian' : 'watch.anchor'); // п23.5
  if (u.objective) throw new RuleError('watch.generator'); // п29.4 (ADR-0238)
  if (u.kind === 'bomber') throw new Error('Підривник не стає в дозор'); // п29.2 (ADR-0236 п. 3)
  if (u.kind === 'caster') throw new Error('Заклинач не стає в дозор'); // п29.3 (ADR-0237 п. 2)
  if (u.overwatch) return;
  if (u.ap < OVERWATCH_AP_COST) throw new RuleError('watch.ap');
  u.ap -= OVERWATCH_AP_COST;
  u.overwatch = true;
  state.log.push({ type: 'overwatch', unitId: u.id, armed: true });
}

// Перевірки одного кроку шляху: суміжність, межі мапи, перешкода, зайнятість, AP.
function assertStep(state: GameState, u: Unit, step: Vec2): void {
  if (Math.abs(step.x - u.pos.x) + Math.abs(step.y - u.pos.y) !== 1) {
    throw new RuleError('move.adjacent');
  }
  if (!isInside(state.map, step)) throw new RuleError('move.outside');
  if (isImpassable(state.map, step)) throw new RuleError('move.blocked');
  if (unitAt(state, step)) throw new RuleError('move.occupied');
  if (u.ap < MOVE_AP_PER_CELL) throw new RuleError('move.ap');
}

// Рух по готовому шляху (A* — у map.ts, ітерація 2). Кроки строго по 4 напрямках.
// Кожен крок може спровокувати реакційний вогонь дозору ворога; смерть перериває рух.
// stopAtUnit (ADR-0081): шлях планувався без знання про юнітів у тумані — крок у
// зайняту клітинку не помилка, а кінець руху перед нею; пройдені кроки й AP
// лишаються. Повертає юніта, що перекрив шлях (інакше undefined).
// ADR-0368 п. 28, 31: «Пастка Розриву» під юнітом загону перериває рух (AP лишаються); пастки поруч він помічає лише там,
// де став.
export function moveUnit(state: GameState, unitId: string, path: Vec2[], stopAtUnit = false): Unit | undefined {
  const u = getUnit(state, unitId);
  const from = u.pos;
  const blocker = walk(state, u, path, stopAtUnit);
  if (u.pos !== from) spotTraps(state, u.side, [u]);
  return blocker;
}

function walk(state: GameState, u: Unit, path: Vec2[], stopAtUnit: boolean): Unit | undefined {
  requireActive(state, u);
  if (u.turret && !u.robot) throw new RuleError('move.turret');
  if (u.anchor) throw new RuleError('move.anchor'); // п23.5 (ADR-0196)
  if (u.objective) throw new RuleError('move.generator'); // п29.4 (ADR-0238)
  if (u.kind === 'queen') throw new Error('Матка нерухома'); // п29.5 (ADR-0239)
  for (const step of path) {
    const blocker = stopAtUnit ? unitAt(state, step) : undefined;
    if (blocker !== undefined) return blocker;
    assertStep(state, u, step);
    const from = { ...u.pos };
    u.ap -= MOVE_AP_PER_CELL;
    u.pos = { ...step };
    state.log.push({ type: 'move', unitId: u.id, from, to: { ...step } });
    noteRifts(state);
    const stopped = springTrap(state, u) === 'rift'; // ADR-0368 п. 20, 28: вибух — до реакційного вогню
    if (u.alive) triggerOverwatch(state, u);
    if (!u.alive || stopped) break; // міна, пастка чи реакційний вогонь перервали рух
  }
  return undefined;
}

// Один постріл (спільний для атаки й реакційного вогню дозору, Фаза 2/П5):
// кидок влучності, пошкодження, смерть цілі; події — у state.log.
// ADR-0003: порядок викликів RNG фіксований — кидок влучності, потім лише
// при влучанні кидок пошкодження.
// п16.3: mult — множник шкоди «Точного пострілу» (округлення вниз); RNG той самий.
// п17.2 (ADR-0149 п. 11): броня цілі — після множника, не менше 1; подія несе шкоду після броні.
function fireOnce(
  state: GameState,
  shooter: Unit,
  target: Unit,
  mode: ShotMode,
  chance: number,
  mult = 1,
  pierce = false
): { hit: boolean; damage: number } {
  unveil(state, shooter); // п29.3 (ADR-0237 п. 4)
  const hit = state.rng() < chance;
  let damage = 0;
  if (hit) {
    const dmin = shooter.weapon.damage[0],
      dmax = shooter.weapon.damage[1];
    damage = Math.floor((dmin + Math.floor(state.rng() * (dmax - dmin + 1))) * mult) + (shooter.dmgBonus ?? 0); // п22.6: «Попіл»
    damage += lootBonus(state, shooter, 'venom', VENOM_DAMAGE); // п75.3: після множника «Точного пострілу», до броні
    if (!pierce && target.armor !== undefined && target.armor > 0) damage = Math.max(1, damage - target.armor);
    if (useShield(state, target)) damage = 0; // п22.5: кидки RNG ті самі — щит лише обнуляє шкоду
    damage = bossShieldAbsorb(state, target, damage); // п29.5: щит Вартового — до «Оберегу» (аудит PR #614: заряди не марнуються)
    damage = wardAbsorb(state, target, damage); // п29.3: «Оберіг» — після броні й «Щита»
    target.hp -= damage;
    if (target.hp <= 0) {
      target.hp = 0;
      target.alive = false;
      shooter.kills += 1;
      state.log.push({ type: 'death', unitId: target.id, killerId: shooter.id });
    }
  }
  state.log.push({ type: 'shot', shooterId: shooter.id, targetId: target.id, mode, hit, damage });
  bossStages(state); // п29.5: друга стадія — після події шкоди
  bomberBlasts(state); // п29.2: загиблий підривник вибухає після події пострілу
  noteRifts(state);
  return { hit, damage };
}

// Один реакційний постріл дозору: режим snap без витрати AP (AP зарезервовані),
// зі штрафом точності OVERWATCH_ACC_PENALTY. п17.2: зброя з `only` — профіль
// `modes.snap` дорівнює дозволеному, подія пише режим `only[0]`.
function fireReaction(state: GameState, shooter: Unit, target: Unit): void {
  const profile = shooter.weapon.modes.snap;
  // п20.2: укриття цілі — множником після штрафу дозору; без укриття — вираз як до п20.2
  const cover = shotCover(state, shooter, target);
  // п22.2: «Вартовий» стріляє з дозору без штрафу точності; решта — як досі
  // п30.3 (ADR-0248): «Дозор» другого щабля — штраф дозору загону м'якший
  const squadPenalty =
    shooter.side === 'player' && !shooter.turret ? (state.doctrine?.overwatch ?? OVERWATCH_ACC_PENALTY) : OVERWATCH_ACC_PENALTY;
  const penalty = state.roles?.[shooter.id]?.spec === 'sentinel' ? 1 : squadPenalty;
  const base = (shooter.firingAccuracy + shotBonus(state, shooter)) * profile.accuracyMod * penalty; // п26.4: балкон
  const covered = cover === undefined ? base : base * COVER_MULT[cover];
  const chance = clampChance(target.evade === undefined ? covered : covered * target.evade); // п22.6: «Тінь»
  fireOnce(state, shooter, target, shooter.weapon.only?.[0] ?? 'snap', chance);
}

// п17.3 (рішення власника «А. Лише по видимих»): чи бачить клітинку pos хоч один
// глядач сторони (`viewersOf`) — те саме правило, що `computeVisibleCells` / `visibleEnemies` (map.ts).
// п17.4: плюс клітинки ворогів, яких сторона бачить (seenEnemies), — як sideVisibleCells.
export function sideSees(state: GameState, side: Side, pos: Vec2): boolean {
  if (seenEnemies(state, side).some((e) => e.pos.x === pos.x && e.pos.y === pos.y)) return true;
  // п26.4: огляд мапи; #1266: ті самі глядачі, що в `sightOf`
  return viewersOf(state, side).some((v) => inViewRange(state, v.pos, v.range, pos) && hasLineOfSight(state, v.pos, pos, side));
}

// Реакційний вогонь по юніту, що рухається: один постріл з кожного дозору.
// п17.3: далі за огляд (VISION_RANGE) — лише по цілі, яку бачить сторона дозорця
// (око б'є на 16); у межах огляду лінія вогню вже означає, що дозорець бачить ціль сам.
function triggerOverwatch(state: GameState, mover: Unit): void {
  for (const w of state.units) {
    if (!w.alive || !w.overwatch || w.side === mover.side) continue;
    if (w.kind === 'caster' || w.kind === 'bomber') continue; // п29.3 (аудит PR #612): не стріляють і з дозору
    const d = distance(w.pos, mover.pos);
    if (d > w.weapon.range) continue;
    if (hiddenFrom(state, mover, w.side)) continue; // п29.3 (ADR-0237 п. 4): по невидимому привиду дозор не стріляє
    if (!hasLineOfSight(state, w.pos, mover.pos, w.side)) continue;
    if (!inView(state, w, mover.pos) && !sideSees(state, w.side, mover.pos)) continue; // п26.4: огляд мапи й балкона
    w.overwatch = false; // дозор «розряджається» одним пострілом
    fireReaction(state, w, mover);
    if (!mover.alive) return;
  }
}

export interface AttackResult {
  shots: { hit: boolean; damage: number }[];
  targetDown: boolean;
}

// Перевірки перед пострілом: активна сторона, жива ціль, вогонь лише по ворогах,
// дальність, лінія вогню, вартість AP (ADR-0004: відстань не впливає на влучність).
function assertCanFire(state: GameState, s: Unit, t: Unit, mode: ShotMode): void {
  requireActive(state, s);
  if (s.civilian) throw new RuleError('fire.civilian'); // п23.5 (ADR-0196): без зброї
  if (s.anchor) throw new RuleError('fire.anchor');
  if (s.objective) throw new RuleError('fire.generator'); // п29.4 (ADR-0238)
  if (s.kind === 'bomber') throw new Error('Підривник не стріляє — він вибухає'); // п29.2 (ADR-0236 п. 3)
  if (s.kind === 'caster') throw new Error('Заклинач не стріляє — він чаклує'); // п29.3 (ADR-0237 п. 2)
  if (!t.alive) throw new RuleError('target.dead');
  if (s.side === t.side) throw new RuleError('fire.friendly');
  // п17.2 (ADR-0149 п. 10, EARS 5): режим, якого немає у зброї; ціль ближнього бою — лише впритул
  if (!weaponHasMode(s.weapon, mode)) throw new RuleError('fire.noMode', { weapon: s.weapon.name, mode });
  if (distance(s.pos, t.pos) > s.weapon.range) {
    throw s.weapon.range === 1 ? new RuleError('fire.melee', { weapon: s.weapon.name }) : new RuleError('fire.range');
  }
  if (!hasLineOfSight(state, s.pos, t.pos, s.side)) throw new RuleError('fire.los');
  if (s.ap < s.weapon.modes[mode].apCost) throw new RuleError('fire.ap', { mode }); // п17.2 (аудит PR #507): назва режиму українською
}

export function resolveAttack(state: GameState, shooterId: string, targetId: string, mode: ShotMode): AttackResult {
  const s = getUnit(state, shooterId);
  const t = getUnit(state, targetId);
  assertCanFire(state, s, t, mode);
  const profile = s.weapon.modes[mode];
  s.ap -= profile.apCost;
  const chance = calculateHitChance(s, mode, shotCover(state, s, t), t.evade, shotBonus(state, s));
  const pierce = useCharge(state, s, t);
  const result: AttackResult = { shots: [], targetDown: false };
  for (let i = 0; i < profile.shots; i++) {
    const shot = fireOnce(state, s, t, mode, chance, 1, pierce);
    result.shots.push(shot);
    if (!t.alive) {
      result.targetDown = true;
      break;
    } // мертва ціль не отримує зайвих куль серії
  }
  // п29.5: промінь — і по інших бійцях на лінії; п30.8 (ADR-0253): у Аватара Голосу — так само
  if (s.kind === 'warden' || s.kind === 'avatar') beamThrough(state, s, t, mode);
  return result;
}

// --- п29.5 (ADR-0239; ADR-0235 п. 18, EARS 10): боси ---

// Клітинки променя від стрільця через ціль до дальності зброї (Брезенгем до точки за ціллю), без клітинки стрільця;
// закінчується перед стіною (клітинка, що закриває лінію огляду) чи краєм мапи.
// п29.9 (ADR-0243; аудит PR #618): і перед клітинкою хмари далі впритул — крізь хмару не стріляють.
export function beamCells(state: GameState, from: Vec2, to: Vec2, range: number): Vec2[] {
  const smoke = smokeCells(state);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.max(Math.abs(dx), Math.abs(dy));
  if (len === 0) return [];
  const k = Math.ceil(range / len);
  const far = { x: from.x + dx * k, y: from.y + dy * k };
  const out: Vec2[] = [];
  for (const c of bresenham(from, far).slice(1)) {
    if (distance(from, c) > range || !isInside(state.map, c) || isBlocked(state.map, c)) break;
    if (smoke?.has(key(c)) && distance(from, c) > 1) break;
    out.push(c);
  }
  return out;
}

// Промінь Вартового: кожен інший живий юніт чужої сторони на лінії (порядок — від Вартового) дістає свій постріл
// тим самим режимом і своїм шансом (укриття, ухилення); кидки RNG — лише в бою з Вартовим.
function beamThrough(state: GameState, s: Unit, t: Unit, mode: ShotMode): void {
  for (const c of beamCells(state, s.pos, t.pos, s.weapon.range)) {
    const u = unitAt(state, c);
    if (!u || u === t || u.side === s.side) continue;
    const chance = calculateHitChance(s, mode, shotCover(state, s, u), u.evade, shotBonus(state, s));
    fireOnce(state, s, u, mode, chance);
  }
}

// Стадія боса за HP: друга — HP ≤ половини (ADR-0235 п. 18). Перехід фіксує `bossStages` позначкою `raged` — стадія
// не скидається, навіть коли заклинач підлікує боса вище половини (аудит PR #614: матка і Вартовий — одне правило).
export function bossStage(u: Pick<Unit, 'hp' | 'maxHp' | 'raged'>): 1 | 2 {
  return u.raged === true || u.hp * 2 <= u.maxHp ? 2 : 1;
}

// Щит Вартового: на другій стадії, поки живий хоч один вузол щита, шкода влучання — 0 (подія — перед подією шкоди).
export function wardenShielded(state: GameState, u: Unit): boolean {
  return u.kind === 'warden' && u.alive && u.raged === true && state.units.some((n) => n.node && n.alive);
}
function bossShieldAbsorb(state: GameState, t: Unit, damage: number): number {
  if (damage <= 0 || !wardenShielded(state, t)) return damage;
  state.log.push({ type: 'boss_shield', unitId: t.id, absorbed: damage });
  return 0;
}

// Бос, чиє HP упало до половини чи нижче, переходить у другу стадію — один раз за бій (порядок юнітів).
function bossStages(state: GameState): void {
  for (const u of state.units) {
    if (!u.alive || u.raged || (u.kind !== 'queen' && u.kind !== 'warden' && u.kind !== 'avatar') || bossStage(u) !== 2) continue;
    u.raged = true;
    state.log.push({ type: 'boss_stage', unitId: u.id });
  }
}

// --- П11.4 (ADR-0058): дії з витратниками ---

// Зона вибуху гранати: епіцентр + чотири сусіди за напрямками (хрест).
// Експортовано для бота (ai-bot.ts будує зону без дублювання, ADR-0038).
export function grenadeZone(center: Vec2): Vec2[] {
  return [
    { x: center.x, y: center.y },
    { x: center.x + 1, y: center.y },
    { x: center.x - 1, y: center.y },
    { x: center.x, y: center.y + 1 },
    { x: center.x, y: center.y - 1 },
  ];
}

function inCells(pos: Vec2, cells: Vec2[]): boolean {
  return cells.some((c) => c.x === pos.x && c.y === pos.y);
}

// п18.2 (рішення власника «А. Сам на броні», ADR-0154): заряд стрільця витрачається
// першою атакою (постріл будь-яким режимом чи «Точний постріл») по цілі з бронею —
// уся атака, і черга, без броні; по цілі без броні заряд лишається. Дозор заряду не бере.
// RNG не викликається — порядок кидків той самий.
function useCharge(state: GameState, s: Unit, t: Unit): boolean {
  const items = state.items?.[s.id];
  if (!items?.charge || !(t.armor !== undefined && t.armor > 0)) return false;
  items.charge = false;
  state.log.push({ type: 'charge', shooterId: s.id, targetId: t.id }); // п18.5: подія для журналу бою (без RNG)
  return true;
}

// п22.5 (ADR-0187): «Щит» поглинає перше влучання юніта (постріл, дозор, турель, «Кігті», граната);
// подія — перед подією шкоди. RNG не викликається — порядок кидків той самий.
function useShield(state: GameState, t: Unit): boolean {
  const items = state.items?.[t.id];
  if (!items?.shield) return false;
  items.shield = false;
  state.log.push({ type: 'shield', unitId: t.id });
  return true;
}

// --- п29.3 (ADR-0237 п. 5; ADR-0235 п. 13, EARS 5): заклинач ---

// «Оберіг» поглинає шкоду влучання (після броні й «Щита»), доки не вичерпається; подія — перед подією шкоди.
// Без «Оберегу» чи без шкоди — шкода та сама, журнал без змін.
function wardAbsorb(state: GameState, t: Unit, damage: number): number {
  if (damage <= 0 || t.ward === undefined || t.ward <= 0) return damage;
  const absorbed = Math.min(t.ward, damage);
  t.ward -= absorbed;
  state.log.push({ type: 'ward_hit', unitId: t.id, absorbed, left: t.ward });
  if (t.ward === 0) {
    delete t.ward;
    delete t.wardBy;
  }
  return damage - absorbed;
}

// Перший постріл привида (по юніту, з дозору чи по бочці) розкриває його до кінця бою; подія — перед пострілом.
// Подія — лише коли привид у мить пострілу справді невидимий для іншої сторони (аудит PR #612: поруч із бійцем його
// видно — «з невидимості» було б хибно).
// п75.3 (ADR-0352 п. 20, рішення власника «Будь-яка атака»): «Плащ тіні» знімають і граната, снаряд «Грому» та струмінь;
// подія — завжди, і коли ворог упритул: плаща немає до кінця бою, гравець мусить про це знати (аудит PR #1236).
function unveil(state: GameState, s: Unit): void {
  if (!veils(s) || s.revealed) return;
  const hidden = hiddenFrom(state, s, s.side === 'alien' ? 'player' : 'alien');
  s.revealed = true;
  if (hidden || s.cloak) state.log.push({ type: 'unveil', unitId: s.id, ...(s.cloak ? { own: true as const } : {}) });
}

// п29.3: id юнітів, невидимих для сторони side (для шару відображення: анімації, журнал, прев'ю).
export function hiddenIds(state: { readonly units: readonly Unit[] }, side: Side): Set<string> {
  return new Set(state.units.filter((u) => hiddenFrom(state, u, side)).map((u) => u.id));
}

// Чи стоїть «Оберіг» цього заклинача на комусь (один активний на заклинача, до розбиття).
export function wardActive(state: GameState, casterId: string): boolean {
  return state.units.some((u) => u.alive && u.wardBy === casterId && (u.ward ?? 0) > 0);
}

// Чи лікував заклинач у цьому півході (з журналу від останньої події `turn`).
export function mendedThisTurn(state: GameState, casterId: string): boolean {
  for (let i = state.log.length - 1; i >= 0; i--) {
    const e = state.log[i];
    if (e.type === 'turn') return false;
    if (e.type === 'mend' && e.unitId === casterId) return true;
  }
  return false;
}

// Причина, з якої заклинач не може чаклувати над target (спільні перевірки «Оберегу» й лікування).
function castCheck(state: GameState, c: Unit, t: Unit): void {
  requireActive(state, c);
  if (c.kind !== 'caster') throw new Error('Чаклує лише заклинач');
  if (c.ap < CAST_AP_COST) throw new Error('Недостатньо очок дій для чар');
  if (!t.alive) throw new Error('Ціль уже мертва');
  if (t.side !== c.side || t === c || t.anchor) throw new Error('Чари — лише на іншого свого');
  if (distance(c.pos, t.pos) > CAST_RANGE) throw new Error('Ціль поза радіусом чар');
}

// «Оберіг» на іншого свого в радіусі: поглине WARD_AMOUNT шкоди; поки він стоїть, нового заклинач не ставить.
export function castWard(state: GameState, casterId: string, targetId: string): void {
  const c = getUnit(state, casterId);
  const t = getUnit(state, targetId);
  castCheck(state, c, t);
  if (wardActive(state, c.id)) throw new Error('«Оберіг» цього заклинача вже стоїть');
  if ((t.ward ?? 0) > 0) throw new Error('На цілі вже є «Оберіг»');
  c.ap -= CAST_AP_COST;
  t.ward = WARD_AMOUNT;
  t.wardBy = c.id;
  state.log.push({ type: 'ward', unitId: c.id, targetId: t.id, amount: WARD_AMOUNT });
}

// п70.2 (ADR-0333 п. 9): чи може Ткач кинути тенета з центром center — мапа, WEB_RANGE, лінія вогню. Клітинки — квадрат
// 3 × 3 без стін і клітинок поза мапою (як хмара шашки); центр може бути стіною, як у гранати, — малювати за `cells`.
export function canWeb(state: GameState, u: Unit, center: Vec2): boolean {
  return isInside(state.map, center) && distance(u.pos, center) <= WEB_RANGE && hasLineOfSight(state, u.pos, center, u.side);
}

export function webCells(map: GameMap, center: Vec2): Vec2[] {
  return [{ ...center }, ...NEIGHBORS8.map(([dx, dy]) => ({ x: center.x + dx, y: center.y + dy }))].filter(
    (c) => isInside(map, c) && !isBlocked(map, c)
  );
}

// «Тенета»: WEB_CAST_AP; нові — лише коли попередніх цього Ткача немає. Не постріл: RNG не витягається, дозор не стріляє.
export function castWeb(state: GameState, casterId: string, center: Vec2): void {
  const u = getUnit(state, casterId);
  requireActive(state, u);
  const free = !(state.webs ?? []).some((w) => w.by === u.id);
  if (u.kind !== 'weaver' || u.ap < WEB_CAST_AP || !free || !canWeb(state, u, center)) throw new Error('Тенета кинути не можна');
  const cells = webCells(state.map, center);
  u.ap -= WEB_CAST_AP;
  state.webs = [...(state.webs ?? []), { cells, left: WEB_TURNS, by: u.id }];
  state.log.push({ type: 'web', unitId: u.id, center: { ...center }, cells: cells.map((c) => ({ ...c })) });
}

// Лікування іншого свого в радіусі: +MEND_AMOUNT HP, не вище maxHp; раз на хід.
export function castMend(state: GameState, casterId: string, targetId: string): { healed: number } {
  const c = getUnit(state, casterId);
  const t = getUnit(state, targetId);
  castCheck(state, c, t);
  if (mendedThisTurn(state, c.id)) throw new Error('Заклинач уже лікував у цьому ході');
  if (t.hp >= t.maxHp) throw new Error('Ціль не поранена');
  const healed = Math.min(MEND_AMOUNT, t.maxHp - t.hp);
  t.hp += healed;
  c.ap -= CAST_AP_COST;
  state.log.push({ type: 'mend', unitId: c.id, targetId: t.id, healed });
  return { healed };
}

// п22.5 (ADR-0187): причина, з якої «Стимулятор» недоступний, або undefined (для UI і бота).
export function stimRule(state: GameState, unitId: string): RuleRef | undefined {
  const u = state.units.find((x) => x.id === unitId);
  if (!u || !u.alive) return ruleRef('stim.absent');
  if (u.side !== state.activeSide) return ruleRef('stim.turn');
  if (!state.items?.[u.id]?.stim) return ruleRef('stim.none');
  return undefined;
}
// п55.4в (Т.539): український текст відмови `stimRule` (бот і тести)
export function stimBlock(state: GameState, unitId: string): string | undefined {
  const r = stimRule(state, unitId);
  return r === undefined ? undefined : ruleText(r);
}

// п22.5 (ADR-0187, рішення власника «А. Дія + пасивний щит»): «Стимулятор» — дія за 0 AP,
// +STIM_AP_BONUS цього ходу (AP може перевищити максимум, як «Ривок»; наступний хід — maxAp).
// Реакційного вогню не провокує, RNG не витягає. Витратник один на бій.
export function useStim(state: GameState, unitId: string): void {
  const u = getUnit(state, unitId);
  requireActive(state, u);
  const items = unitItems(state, u.id);
  if (!items?.stim) throw new Error('Стимулятора немає у юніта: ' + u.id);
  u.ap += STIM_AP_BONUS;
  items.stim = false;
  state.log.push({ type: 'stim', unitId: u.id, bonus: STIM_AP_BONUS });
}

// Витратники юніта в цьому бою (відсутній запис = предметів немає).
export function unitItems(state: GameState, unitId: string): UnitItems | undefined {
  return state.items?.[unitId];
}

export interface HealResult {
  healed: number; // фактично відновлені HP (з капом maxHp)
}

// «Лікування» (гель, ADR-0058): 4 AP, +3 HP не вище maxHp, ціль — соба або
// союзник на відстані ≤1 (Чебишев). Витратник один на місію — списується при
// використанні. Ціль без поранення — помилка (без марнотратства гелю;
// кандидат П11.8). Порядок перевірок фіксований (детермінізм, ADR-0003).
export function useMedkit(state: GameState, healerId: string, targetId: string): HealResult {
  const u = getUnit(state, healerId);
  requireActive(state, u);
  const items = unitItems(state, u.id);
  if (!items?.medkit) throw new Error('Гелю немає у юніта: ' + u.id);
  if (u.ap < HEAL_AP_COST) throw new RuleError('heal.ap');
  const t = getUnit(state, targetId);
  if (!t.alive) throw new RuleError('target.dead');
  if (t.side !== u.side) throw new RuleError('heal.own');
  if (t.objective) throw new RuleError('heal.generator'); // п29.4 (ADR-0238)
  if (t.robot) throw new RuleError('heal.robot'); // ADR-0381 п. 28
  if (distance(u.pos, t.pos) > 1) throw new RuleError('heal.range');
  if (t.hp >= t.maxHp) throw new RuleError('target.unhurt');
  const healed = Math.min(HEAL_AMOUNT, t.maxHp - t.hp);
  t.hp += healed;
  u.ap -= HEAL_AP_COST;
  items.medkit = false; // витратник списується (по одній на місію, ADR-0058)
  state.log.push({ type: 'heal', unitId: u.id, targetId: t.id, healed });
  return { healed };
}

export interface GrenadeResult {
  damage: number; // пошкодження зони (однакове для всіх уражених)
  affected: string[]; // id уражених у порядку масиву юнітів (детермінізм)
}

// «Кидок гранати» (ADR-0058): 4 AP, дальність ≤6 (Чебишев), LOS до епіцентру
// за рельєфом (ADR-0006). Дальність 6 менша за радіус огляду 12 (map.ts), тож
// епіцентр із чистою лінією — видима кидачу клітинка (вимога ADR-0058).
// Пошкодження 3–5 (RNG бою): ОДИН кидок RNG на вибух — однакове пошкодження
// всієї зони (епіцентр + хрест), незалежно від кількості уражених (число —
// кандидат П11.8). Friendly fire: уражаються всі юніти в зоні, включно зі
// своїми (свідома тактична ціна, ADR-0058); за смерть союзника kills не
// ростуть. Порядок уражених — порядок масиву юнітів (детермінізм, ADR-0003).
export function throwGrenade(state: GameState, throwerId: string, center: Vec2): GrenadeResult {
  const u = getUnit(state, throwerId);
  requireActive(state, u);
  const items = unitItems(state, u.id);
  if (!items?.grenade) throw new Error('Гранати немає у юніта: ' + u.id);
  if (u.ap < GRENADE_AP_COST) throw new RuleError('throw.ap');
  if (!isInside(state.map, center)) throw new RuleError('throw.outside');
  if (distance(u.pos, center) > GRENADE_RANGE) throw new RuleError('throw.range');
  if (!hasTerrainLine(state, u.pos, center)) throw new RuleError('throw.los');
  unveil(state, u); // п75.3
  const { damage, affected } = blast(state, u, center, undefined, lootBonus(state, u, 'fuse', FUSE_DAMAGE));
  u.ap -= GRENADE_AP_COST;
  items.grenade = false; // витратник списується (по одній на місію, ADR-0058)
  explodeChain(state, u, grenadeZone(center)); // п26.4: бочки в зоні вибухають після гранати
  return { damage, affected: affected.map((t) => t.id) };
}

// п29.9 (ADR-0243, рішення власника «Як граната, 3 ходи»): «Кидок шашки» — AP, дальність і лінія кидка гранати
// (лише рельєф), хмара — хрест гранати без стін і клітинок поза мапою на SMOKE_TURNS ходів кожної сторони. Шкоди немає,
// RNG не витягає, дозору не провокує. Витратник один на бій. Повертає клітинки хмари.
export function throwSmoke(state: GameState, throwerId: string, center: Vec2): Vec2[] {
  const u = getUnit(state, throwerId);
  requireActive(state, u);
  const items = unitItems(state, u.id);
  if (!items?.smoke) throw new Error('Шашки немає у юніта: ' + u.id);
  if (u.ap < SMOKE_AP_COST) throw new RuleError('throw.ap');
  if (!isInside(state.map, center)) throw new RuleError('throw.outside');
  if (distance(u.pos, center) > SMOKE_RANGE) throw new RuleError('throw.range');
  if (!hasTerrainLine(state, u.pos, center)) throw new RuleError('throw.los');
  const cells = grenadeZone(center).filter((c) => isInside(state.map, c) && !isBlocked(state.map, c));
  if (cells.length === 0) throw new RuleError('smoke.noRoom'); // аудит PR #618
  u.ap -= SMOKE_AP_COST;
  items.smoke = false;
  state.smoke = [...(state.smoke ?? []), { cells, left: SMOKE_TURNS, side: u.side }];
  state.log.push({ type: 'smoke', unitId: u.id, center: { ...center }, cells: cells.map((c) => ({ ...c })) });
  noteRifts(state); // хмара ховає ворога, а невидимий не закриває лінії
  return cells;
}

// п29.9 (ADR-0243, рішення власника «Голем і рій, радіус 3»): «Глушник» — дія за JAM_AP_COST: живі голем і трутні рою
// іншої сторони в радіусі JAM_RADIUS (Чебишев; стіни не заважають) пропускають свій наступний хід і втрачають дозор.
// Боси й решта — ні; свої турелі — ні (вони не голем і не рій). Без цілей теж спрацьовує (туман не видає ворогів).
// RNG не витягає, дозору не провокує. Витратник один на бій. Повертає id заглушених.
export function useJammer(state: GameState, unitId: string): string[] {
  const u = getUnit(state, unitId);
  requireActive(state, u);
  const items = unitItems(state, u.id);
  if (!items?.jammer) throw new Error('Глушника немає у юніта: ' + u.id);
  if (u.ap < JAM_AP_COST) throw new RuleError('jam.ap');
  const targets = state.units.filter(
    (t) => t.alive && t.side !== u.side && t.kind !== undefined && JAM_KINDS.includes(t.kind) && distance(u.pos, t.pos) <= JAM_RADIUS
  );
  for (const t of targets) {
    t.jammed = true;
    t.overwatch = false;
  }
  u.ap -= JAM_AP_COST;
  items.jammer = false;
  state.log.push({ type: 'jam', unitId: u.id, targets: targets.map((t) => t.id) });
  return targets.map((t) => t.id);
}

// ADR-0366 п. 10–11: запуск «Жайвора» — клітинка поля не далі SKYLARK_RANGE, не стіна; над водою, над юнітом і в тумані —
// можна, лінії до клітинки не треба. Не атака: дозору не провокує, «Плаща тіні» не знімає. RNG не витягає. Витратник один
// на бій. Порушення — throw, стан не змінюється.
export function launchSkylark(state: GameState, unitId: string, pos: Vec2): void {
  const u = getUnit(state, unitId);
  requireActive(state, u);
  const items = unitItems(state, u.id);
  if (!items?.skylark) throw new RuleError(items?.skylark === false ? 'skylark.used' : 'skylark.none', { name: u.name });
  if (u.ap < SKYLARK_AP) throw new RuleError('skylark.ap');
  if (!isInside(state.map, pos)) throw new RuleError('skylark.outside');
  if (distance(u.pos, pos) > SKYLARK_RANGE) throw new RuleError('skylark.range', { n: SKYLARK_RANGE });
  if (isBlocked(state.map, pos)) throw new RuleError('skylark.wall');
  u.ap -= SKYLARK_AP;
  items.skylark = false;
  state.skylarks = [...(state.skylarks ?? []), { pos: { ...pos }, side: u.side, by: u.id, left: SKYLARK_TURNS }];
  state.log.push({ type: 'skylark', unitId: u.id, pos: { ...pos } });
  spotTraps(state, u.side, [], state.skylarks.slice(-1)); // ADR-0368 п. 31: у мить запуску — лише цей апарат
  noteRifts(state);
}

// ADR-0379 п. 13: заклинач відкриває Погляд Розриву над клітинкою поля (не стіною) — запис того самого поля, що й «Жайвір»,
// тож огляд, відлік, ціна й дальність — ті самі. Раз за бій. RNG не витягає, дозору не провокує.
export function openRiftSight(state: GameState, casterId: string, pos: Vec2): void {
  const c = getUnit(state, casterId);
  requireActive(state, c);
  const able = c.kind === 'caster' && !c.sightOpened && c.ap >= SKYLARK_AP;
  const over = isInside(state.map, pos) && !isBlocked(state.map, pos) && distance(c.pos, pos) <= SKYLARK_RANGE;
  if (!able || !over) throw new Error('Погляду Розриву тут не відкрити'); // інваріант: умови перевіряє ШІ (sightStep)
  c.ap -= SKYLARK_AP;
  c.sightOpened = true;
  state.skylarks = [...(state.skylarks ?? []), { pos: { ...pos }, side: c.side, by: c.id, left: SKYLARK_TURNS }];
  state.log.push({ type: 'rift_sight', unitId: c.id, pos: { ...pos } });
}

// --- ADR-0368 (Фаза 83): міна «Кріт» і «Пастка Розриву» ---

// п. 17–18: пуск «Крота» — прохідна клітинка поля не далі MOLE_RANGE з лінією кидка гранати, без видимого стороні юніта,
// своєї міни й поміченої чужої. Ворога, якого сторона не бачить, туман не видає (ADR-0081): пуск відбувається, і міна
// вибухає під ним одразу (ADR-0379: крім трутня й Ока). Не атака: дозору не провокує, «Плаща тіні» не знімає, сам RNG не витягає. Витратник один на бій.
// Порушення — throw, стан не змінюється.
export function launchMole(state: GameState, unitId: string, pos: Vec2): void {
  const u = getUnit(state, unitId);
  requireActive(state, u);
  const items = unitItems(state, u.id);
  if (!items?.mole) throw new RuleError(items?.mole === false ? 'mole.used' : 'mole.none', { name: u.name });
  if (u.ap < MOLE_AP) throw new RuleError('mole.ap');
  if (!isInside(state.map, pos)) throw new RuleError('mole.outside');
  if (distance(u.pos, pos) > MOLE_RANGE) throw new RuleError('mole.range', { n: MOLE_RANGE });
  if (!hasTerrainLine(state, u.pos, pos)) throw new RuleError('mole.los');
  const on = unitAt(state, pos);
  const known = on !== undefined && (on.side === u.side || seenEnemies(state, u.side).includes(on));
  const mined = state.traps?.some((t) => inCells(t.pos, [pos]) && (t.side === u.side || t.seen));
  if (known || mined || isImpassable(state.map, pos)) throw new RuleError('mole.cell');
  u.ap -= MOLE_AP;
  items.mole = false;
  state.traps = [...(state.traps ?? []), { kind: 'mole', pos: { ...pos }, side: u.side, by: u.id }];
  state.log.push({ type: 'mole', unitId: u.id, pos: { ...pos } });
  if (on) springTrap(state, on);
}

// ADR-0379 п. 12: трутень і Око «Крота» не зводять — міна лежить далі й чекає іншого ворога.
const fliesOver = (u: Unit): boolean => u.kind === 'swarm' || u.kind === 'eye';

// п. 20–22, 27–28, 48 (б): юніт опинився на клітинці — кроком, появою чи стрибком: міна чи пастка іншої сторони під ним
// зникає й вибухає, як граната, з ланцюгом бочок і підривників. Кличе кожне місце, де змінюється клітинка юніта. Убивство —
// тому, хто пустив, і загиблому; хто евакуювався — у `units` його немає, тож нікому (п. 24), як і вбивство «Пасткою
// Розриву» (п. 27). Повертає вид того, що спрацювало: пастка перериває рух, міна — ні.
export function springTrap(state: GameState, u: Unit): Trap['kind'] | undefined {
  const trap = u.alive ? state.traps?.find((t) => t.side !== u.side && inCells(u.pos, [t.pos])) : undefined;
  if (trap === undefined) return undefined;
  if (state.answers && trap.kind === 'mole' && fliesOver(u)) return undefined;
  dropTraps(state, [trap]);
  const by: BlastSource = state.units.find((x) => x.id === trap.by) ?? { id: trap.by, side: trap.side };
  blast(state, by, trap.pos, trap.kind === 'rift' ? 'trap' : 'mine');
  explodeChain(state, by, grenadeZone(trap.pos));
  return trap.kind;
}

// п. 31: чужі «Пастки Розриву», які помічає сторона side: юніти units з оглядом — за RIFT_TRAP_SIGHT клітинки, «Жайвори»
// larks — за SKYLARK_VISION (без ліхтарів «Нетрів»), з лінією огляду сторони. Подія — одна на пастку, з іменем першого, хто
// помітив (юніт — раніше за апарат). Кличе початок ходу, кінець руху юніта, «Стрибок» і запуск «Жайвора». Без RNG.
export function spotTraps(state: GameState, side: Side, units: readonly Unit[], larks: readonly Skylark[] = []): void {
  for (const t of state.traps ?? []) {
    if (t.kind !== 'rift' || t.side === side || t.seen) continue;
    const near = (from: Vec2, r: number): boolean => distance(from, t.pos) <= r && hasLineOfSight(state, from, t.pos, side);
    const who = units.find((u) => u.alive && u.side === side && !sightless(u) && near(u.pos, RIFT_TRAP_SIGHT));
    if (who === undefined && !larks.some((l) => l.side === side && near(l.pos, SKYLARK_VISION))) continue;
    t.seen = true;
    state.log.push({ type: 'trap_seen', pos: { ...t.pos }, ...(who ? { unitId: who.id } : {}) });
  }
}

// п. 31–32: чи знає сторона side про чужу пастку на клітинці — лише помічену; демони про «Крота» не знають ніколи.
export function knownTrapAt(state: GameState, side: Side, pos: Vec2): Trap | undefined {
  return state.traps?.find((t) => t.seen && t.side !== side && inCells(t.pos, [pos]));
}

// п. 19, 33: міну чи пастку знято без її вибуху — чужим вибухом або пострілом; про непомічену пастку журнал мовчить.
function loseTraps(state: GameState, gone: readonly Trap[]): void {
  for (const t of gone)
    if (t.kind === 'mole') state.log.push({ type: 'mole_lost', pos: { ...t.pos } });
    else if (t.seen) state.log.push({ type: 'trap_cleared', pos: { ...t.pos } });
  if (gone.length > 0) dropTraps(state, gone);
}

function dropTraps(state: GameState, gone: readonly Trap[]): void {
  const rest = (state.traps ?? []).filter((t) => !gone.includes(t));
  if (rest.length > 0) state.traps = rest;
  else delete state.traps;
}

// --- п29.8 (ADR-0242; ADR-0235 п. 19, EARS 11): «Грім» і «Гейзер» ---

// Снарядів «Грому» лишилось у юніта в цьому бою (0 — зброя без снарядів).
export function shellsLeft(u: Unit): number {
  return u.weapon.launcher ? Math.max(0, u.weapon.launcher.ammo - (u.shells ?? 0)) : 0;
}

// Постріл «Грому» по площі: AP зброї, епіцентр у дальності снаряда (Чебишов), лінія — лише рельєф (як кидок гранати),
// епіцентр бачить сторона стрільця (дальність снаряда може бути більша за огляд). Зона й шкода — гранати: хрест,
// один кидок RNG на вибух, б'є й своїх; бочки в зоні — ланцюгом. Порушення — throw, стан не змінюється.
export function launchShell(state: GameState, unitId: string, center: Vec2): GrenadeResult {
  const u = getUnit(state, unitId);
  requireActive(state, u);
  const l = u.weapon.launcher;
  if (!l) throw new RuleError('shell.none', { weapon: u.weapon.name });
  if (shellsLeft(u) <= 0) throw new RuleError('shell.empty', { weapon: u.weapon.name });
  if (u.ap < l.apCost) throw new RuleError('shell.ap');
  if (!isInside(state.map, center)) throw new RuleError('throw.outside');
  if (distance(u.pos, center) > l.range) throw new RuleError('shell.range');
  if (!hasTerrainLine(state, u.pos, center)) throw new RuleError('shell.los');
  if (!sideSees(state, u.side, center)) throw new RuleError('shell.unseen');
  u.ap -= l.apCost;
  u.shells = (u.shells ?? 0) + 1;
  unveil(state, u); // п75.3
  const { damage, affected } = blast(state, u, center, 'shell', lootBonus(state, u, 'fuse', FUSE_DAMAGE));
  explodeChain(state, u, grenadeZone(center));
  return { damage, affected: affected.map((t) => t.id) };
}

// Клітинки струменя «Гейзера» від клітинки from у напрямку dir (один із восьми): до `range` клітинок, без клітинки
// бійця; стіна чи край мапи зупиняє, по діагоналі — і стик двох стін (низькі перешкоди й юніти — ні). Неправильний
// напрямок — порожньо.
export function jetCells(state: GameState, from: Vec2, dir: Vec2, range: number): Vec2[] {
  if (Math.abs(dir.x) > 1 || Math.abs(dir.y) > 1 || (dir.x === 0 && dir.y === 0)) return [];
  const out: Vec2[] = [];
  for (let i = 1; i <= range; i++) {
    const p = { x: from.x + dir.x * (i - 1), y: from.y + dir.y * (i - 1) };
    const c = { x: p.x + dir.x, y: p.y + dir.y };
    if (!isInside(state.map, c) || isBlocked(state.map, c)) break;
    // аудит PR #617: по діагоналі між двома стінами (стик кутів) струмінь не проходить — «стіна зупиняє»
    if (dir.x !== 0 && dir.y !== 0 && isBlocked(state.map, { x: c.x, y: p.y }) && isBlocked(state.map, { x: p.x, y: c.y })) break;
    out.push(c);
  }
  return out;
}

// Струмінь «Гейзера»: AP, довжина й шкода — струменя, а не пострілу (`weapon.jet`); один кидок RNG на всіх, хто на клітинках струменя (і своїм); броня
// цілі — мінус, як від пострілу (не менше 1); далі «Щит», щит Вартового, «Оберіг» — як у вибуху. Убивства — лише
// по іншій стороні. Бочок не підпалює. Подія jet — після смертей. Порушення — throw, стан не змінюється.
export function steamJet(state: GameState, unitId: string, dir: Vec2): { damage: number; affected: string[] } {
  const u = getUnit(state, unitId);
  requireActive(state, u);
  const j = u.weapon.jet;
  if (!j) throw new RuleError('jet.none', { weapon: u.weapon.name });
  if (u.ap < j.apCost) throw new RuleError('jet.ap');
  if (Math.abs(dir.x) > 1 || Math.abs(dir.y) > 1 || (dir.x === 0 && dir.y === 0)) throw new Error('Напрямок струменя — один із восьми');
  const cells = jetCells(state, u.pos, dir, j.range);
  if (cells.length === 0) throw new RuleError('jet.noRoom');
  u.ap -= j.apCost;
  unveil(state, u); // п75.3
  const affected = state.units.filter((t) => t.alive && inCells(t.pos, cells));
  const [dmin, dmax] = j.damage;
  const damage = dmin + Math.floor(state.rng() * (dmax - dmin + 1));
  const shielded = new Set(affected.filter((t) => useShield(state, t)).map((t) => t.id));
  const takes = new Map(
    affected.map((t) => {
      const raw = shielded.has(t.id) ? 0 : t.armor !== undefined && t.armor > 0 ? Math.max(1, damage - t.armor) : damage;
      return [t.id, wardAbsorb(state, t, bossShieldAbsorb(state, t, raw))];
    })
  );
  const hits: { unitId: string; damage: number }[] = [];
  for (const t of affected) {
    const taken = takes.get(t.id) as number;
    t.hp -= taken;
    if (t.hp <= 0) {
      t.hp = 0;
      t.alive = false;
      if (t.side !== u.side) u.kills += 1;
      state.log.push({ type: 'death', unitId: t.id, killerId: u.id });
    }
    hits.push({ unitId: t.id, damage: taken });
  }
  state.log.push({ type: 'jet', unitId: u.id, cells: cells.map((c) => ({ ...c })), hits });
  bossStages(state);
  bomberBlasts(state);
  noteRifts(state);
  return { damage, affected: affected.map((t) => t.id) };
}

// Вибух у хресті навколо center (граната чи бочка): один кидок RNG на вибух — споживання rng не
// залежить від зони (детермінізм); подія grenade (barrel — вибух бочки) — після смертей, як досі.
// tag — чий вибух: бочка, підривник чи снаряд «Грому» (п29.8); без нього — граната. bonus — «Вибухова суміш» (п75.3).
type BlastTag = 'barrel' | 'bomb' | 'shell' | 'mine' | 'trap';
// ADR-0368 п. 48 (б): джерело вибуху — юніт або лише id і сторона: пастка чи міна бійця, якого вже немає в `units`. Без
// `kills` убивство не зараховується нікому; id — у подіях `grenade` і `death` (рендер збирає за ним серію вибуху).
type BlastSource = Pick<Unit, 'id' | 'side'> & Partial<Pick<Unit, 'kills' | 'dmgBonus'>>;
function blast(state: GameState, u: BlastSource, center: Vec2, tag?: BlastTag, bonus = 0): { damage: number; affected: Unit[] } {
  const zone = grenadeZone(center);
  const affected = state.units.filter((t) => t.alive && inCells(t.pos, zone));
  const dmin = GRENADE_DAMAGE[0];
  const dmax = GRENADE_DAMAGE[1];
  // п29.2 (ADR-0236 п. 8; аудит PR #611): вибух підривника — і з «Попелом» виводку (dmgBonus), як кожне влучання юніта
  const damage = dmin + Math.floor(state.rng() * (dmax - dmin + 1)) + (tag === 'bomb' ? (u.dmgBonus ?? 0) : 0) + bonus;
  const hits: { unitId: string; damage: number }[] = [];
  // п22.5: «Щит» поглинає й гранату (свою теж); події щитів — до смертей (серія смертей рендера не рветься, аудит PR #551)
  const shielded = new Set(affected.filter((t) => useShield(state, t)).map((t) => t.id));
  // п29.3: «Оберіг» — так само до смертей, після «Щита»
  // п29.5: щит Вартового — до «Оберегу»; щит тримають вузли, живі до цього вибуху (аудит PR #614: шкода — одночасна)
  const takes = new Map(affected.map((t) => [t.id, wardAbsorb(state, t, bossShieldAbsorb(state, t, shielded.has(t.id) ? 0 : damage))]));
  for (const t of affected) {
    const taken = takes.get(t.id) as number;
    t.hp -= taken;
    if (t.hp <= 0) {
      t.hp = 0;
      t.alive = false;
      if (t.side !== u.side && u.kills !== undefined) u.kills += 1; // friendly fire у kills не зараховується
      state.log.push({ type: 'death', unitId: t.id, killerId: u.id });
    }
    hits.push({ unitId: t.id, damage: taken });
  }
  state.log.push(
    tag === undefined
      ? { type: 'grenade', unitId: u.id, center: { ...center }, hits }
      : { type: 'grenade', unitId: u.id, center: { ...center }, hits, [tag]: true as const }
  );
  loseTraps(
    state,
    (state.traps ?? []).filter((t) => inCells(t.pos, zone))
  );
  bossStages(state); // п29.5: друга стадія — після події шкоди
  bomberBlasts(state); // п29.2: підривник, убитий вибухом, вибухає слідом (ланцюг)
  noteRifts(state);
  return { damage, affected };
}

// --- п29.2 (ADR-0236 п. 3; ADR-0235 п. 11, EARS 3): підривник ---

// Підривник вибухає сам: стоїть поруч по стороні клітинки (Манхеттен 1) з юнітом іншої сторони — так ціль
// у хресті вибуху; BOMB_AP_COST. Підривник гине (подія death, убивця — він сам), далі — вибух (`bomberBlasts`).
export function detonate(state: GameState, unitId: string): void {
  const u = getUnit(state, unitId);
  requireActive(state, u);
  if (u.kind !== 'bomber') throw new Error('Вибухає лише підривник');
  if (u.ap < BOMB_AP_COST) throw new Error('Недостатньо очок дій для вибуху');
  u.ap -= BOMB_AP_COST;
  u.hp = 0;
  u.alive = false;
  state.log.push({ type: 'death', unitId: u.id, killerId: u.id });
  bomberBlasts(state);
}

// Кожен загиблий підривник, що ще не вибухнув, вибухає (порядок юнітів): хрест із п'яти клітинок навколо
// клітинки, де загинув, шкода гранати (один кидок бойового RNG) — усім у зоні, і своїм; убивства зараховує
// підривнику лише по іншій стороні, як граната; бочки в зоні — ланцюгом (ADR-0216). Без загиблих підривників —
// нічого (RNG і журнал — як до п29.2).
function bomberBlasts(state: GameState): void {
  for (const b of state.units) {
    if (b.alive || b.kind !== 'bomber' || b.blasted) continue;
    b.blasted = true;
    blast(state, b, b.pos, 'bomb');
    explodeChain(state, b, grenadeZone(b.pos));
  }
}

// --- п26.4 (ADR-0216; ADR-0213 п. 16): бочки «Промзони» ---

function isBarrel(map: GameMap, c: Vec2): boolean {
  return map.barrels?.has(key(c)) === true;
}

// Вибух бочок у клітинках cells і ланцюг: бочка в хресті вибуху вибухає слідом (черга — порядок клітинок
// хреста); кожен вибух — свій кидок шкоди. Бочка зникає з мапи (клітинка стає вільною). by — хто спричинив.
function explodeChain(state: GameState, by: BlastSource, cells: Vec2[]): void {
  const queue = cells.filter((c) => isBarrel(state.map, c));
  while (queue.length > 0) {
    const c = queue.shift() as Vec2;
    if (!isBarrel(state.map, c)) continue;
    const drop = (set: ReadonlySet<string> | undefined): Set<string> => new Set([...(set ?? [])].filter((x) => x !== key(c)));
    state.map = { ...state.map, barrels: drop(state.map.barrels), low: drop(state.map.low) };
    blast(state, by, c, 'barrel');
    for (const n of grenadeZone(c)) if (isBarrel(state.map, n)) queue.push(n);
  }
}

// п26.6 (кандидат 252 (д)): клітинки, яких дістане вибух бочки pos разом із ланцюгом — об'єднання хрестів
// усіх бочок ланцюга (порядок — як у explodeChain, без повторів). Мапа не змінюється.
export function barrelChainZone(map: GameMap, pos: Vec2): Vec2[] {
  if (!isBarrel(map, pos)) return [];
  const seen = new Set<string>([key(pos)]);
  const queue: Vec2[] = [pos];
  const cells = new Map<string, Vec2>();
  while (queue.length > 0) {
    const c = queue.shift() as Vec2;
    for (const n of grenadeZone(c)) {
      cells.set(key(n), n);
      if (isBarrel(map, n) && !seen.has(key(n))) {
        seen.add(key(n));
        queue.push(n);
      }
    }
  }
  return [...cells.values()];
}

// Т.319 (#643): клітинки, яких дістане вибух гранати чи снаряда з епіцентром center разом із ланцюгом бочок —
// хрест епіцентра й зони ланцюга кожної бочки в ньому (як explodeChain після blast). Мапа не змінюється.
export function blastChainZone(map: GameMap, center: Vec2): Vec2[] {
  const cells = new Map<string, Vec2>();
  for (const c of grenadeZone(center)) {
    cells.set(key(c), c);
    for (const n of barrelChainZone(map, c)) cells.set(key(n), n);
  }
  return [...cells.values()];
}

// Постріл по бочці (ADR-0213 п. 16): як постріл по юніту — режим, дальність, лінія вогню сторони, AP;
// шанс — без укриття й ухилу (з бонусом балкона); серія — до першого влучання. Влучання — вибух.
export function shootBarrel(state: GameState, shooterId: string, pos: Vec2, mode: ShotMode): { hit: boolean } {
  const { s, hit } = shootCell(state, shooterId, pos, mode, 'barrel');
  if (hit) explodeChain(state, s, [pos]);
  return { hit };
}

// ADR-0368 п. 33, EARS 14: постріл по поміченій «Пастці Розриву» — за правилом пострілу по бочці, але влучання знімає її
// без вибуху. Видимий ворог на клітинці — стріляють по ньому (`resolveAttack`); невидимого пастка не видає.
export function shootTrap(state: GameState, shooterId: string, pos: Vec2, mode: ShotMode): { hit: boolean } {
  const { s, hit } = shootCell(state, shooterId, pos, mode, 'trap');
  const trap = knownTrapAt(state, s.side, pos);
  if (hit && trap) loseTraps(state, [trap]);
  return { hit };
}

// ADR-0379 п. 13: чи знімає постріл бійця Погляд Розриву на клітинці — знак там останній за порядком цілі: видимий ворог,
// бочка, помічена пастка, знак. Над юнітом загону (і самим стрільцем) — ні, доки він із клітинки не зійде.
export function riftSightAt(state: GameState, pos: Vec2): boolean {
  if (!state.skylarks?.some((l) => l.side === 'alien' && inCells(l.pos, [pos]))) return false;
  if (isBarrel(state.map, pos) || knownTrapAt(state, 'player', pos)) return false;
  const on = unitAt(state, pos);
  return on === undefined || (on.side === 'alien' && !seenEnemies(state, 'player').includes(on));
}

// ADR-0379 п. 13, EARS 9: постріл бійця по Погляду Розриву — за правилом пострілу по пастці. Влучання прибирає знак разом з
// оглядом: два знаки двох заклиначів над однією клітинкою — обидва.
export function shootRiftSight(state: GameState, shooterId: string, pos: Vec2, mode: ShotMode): { hit: boolean } {
  const { hit } = shootCell(state, shooterId, pos, mode, 'sight');
  if (hit)
    dropSkylarks(
      state,
      (state.skylarks ?? []).filter((l) => l.side === 'alien' && inCells(l.pos, [pos])),
      true
    );
  return { hit };
}

// ADR-0379 п. 11, EARS 3: постріл Ока по «Жайвору» lark — за правилом пострілу по бочці; влучання прибирає апарат з оглядом.
export function shootSkylark(state: GameState, shooterId: string, lark: Skylark, mode: ShotMode): { hit: boolean } {
  const { hit } = shootCell(state, shooterId, lark.pos, mode, 'lark');
  if (hit) {
    dropSkylarks(state, [lark], true);
    noteRifts(state); // ворог, якого показував лише апарат, більше не закриває ліній
  }
  return { hit };
}

// Що є ціллю пострілу по клітинці: бочка, помічена пастка, Погляд Розриву (ADR-0379) чи «Жайвір» іншої сторони.
type CellTarget = 'barrel' | 'trap' | 'sight' | 'lark';
function isTarget(state: GameState, side: Side, pos: Vec2, at: CellTarget): boolean {
  if (at === 'barrel') return isBarrel(state.map, pos);
  if (at === 'trap') return knownTrapAt(state, side, pos) !== undefined;
  if (at === 'sight') return side === 'player' && riftSightAt(state, pos);
  return state.skylarks?.some((l) => l.side !== side && inCells(l.pos, [pos])) === true;
}

// Спільне тіло пострілу по клітинці: відмови, AP, кидки влучання й події.
function shootCell(state: GameState, shooterId: string, pos: Vec2, mode: ShotMode, at: CellTarget): { s: Unit; hit: boolean } {
  const s = getUnit(state, shooterId);
  requireActive(state, s);
  if (s.civilian || s.anchor) throw new RuleError(s.civilian ? 'fire.civilian' : 'fire.anchor');
  if (s.objective) throw new RuleError('fire.generator'); // п29.4 (ADR-0238)
  if (s.kind === 'caster') throw new Error('Заклинач не стріляє — він чаклує'); // п29.3 (ADR-0237 п. 2)
  const rule = at === 'lark' ? 'sight' : at; // по «Жайвору» стріляє лише ШІ — своїх речень відмови не треба
  if (!isTarget(state, s.side, pos, at)) throw new RuleError(`${rule}.none`);
  if (at === 'trap' && seenEnemies(state, s.side).some((e) => inCells(e.pos, [pos]))) throw new Error('На пастці видимий ворог');
  if (!weaponHasMode(s.weapon, mode)) throw new RuleError('fire.noMode', { weapon: s.weapon.name, mode });
  if (distance(s.pos, pos) > s.weapon.range) throw new RuleError(`${rule}.range`);
  if (!hasLineOfSight(state, s.pos, pos, s.side)) throw new RuleError('fire.los');
  const profile = s.weapon.modes[mode];
  if (s.ap < profile.apCost) throw new RuleError('fire.ap', { mode });
  s.ap -= profile.apCost;
  unveil(state, s); // п29.3: постріл по бочці теж розкриває привида
  const chance = calculateHitChance(s, mode, undefined, undefined, shotBonus(state, s));
  let hit = false;
  for (let i = 0; i < profile.shots && !hit; i++) {
    hit = state.rng() < chance;
    state.log.push({
      type: 'barrel_shot',
      shooterId: s.id,
      pos: { ...pos },
      mode,
      hit,
      ...(at === 'barrel' ? {} : { [at]: true as const }),
    });
  }
  return { s, hit };
}

// --- П15.2 (ADR-0075): евакуація з місії ---

export interface EvacuateResult {
  unit: Unit; // евакуйований солдат (той самий об'єкт — стан ростеру збережено)
}

// «Евакуація» (ADR-0075): активний солдат у клітинці зони висадки (evacZone),
// 2 AP, будь-який момент ходу гравця. Успіх: солдат знімається з поля
// (вилучається з units) і потрапляє у список evacuated стану бою; подія
// evac_unit у лог (одна на солдата). Евакуйований поза боєм: не ціль ШІ,
// пострілів, гранат, дозору й реакційного вогню — його немає в units;
// сама дія — не рух, реакційного вогню не провокує (triggerOverwatch не викликається).
// Відхилення (EARS 2): поза зоною висадки або <2 AP → throw з причиною.
// Порядок перевірок фіксований (детермінізм, ADR-0003): бік → зона → AP.
// RNG не витягається (ADR-0003/0075): geo.rng і бойовий потік не змінюються.
export function evacuate(state: GameState, unitId: string): EvacuateResult {
  const u = getUnit(state, unitId);
  requireActive(state, u);
  if (u.side !== 'player') throw new RuleError('evac.side');
  if (u.objective) throw new RuleError('evac.generator'); // п29.4 (ADR-0238)
  if (objectiveOf(state, 'escort')?.id === u.id) throw new RuleError('evac.escort'); // п29.4 (ADR-0238)
  const zone = state.evacZone;
  if (!zone?.some((c) => c.x === u.pos.x && c.y === u.pos.y)) {
    throw new RuleError('evac.zone');
  }
  if (u.ap < EVAC_AP_COST) throw new RuleError('evac.ap');
  u.ap -= EVAC_AP_COST;
  u.overwatch = false; // з поля знятий — дозор не актуальний
  state.units = state.units.filter((x) => x.id !== unitId);
  if (u.robot) state.robotOut = u;
  else (state.evacuated ??= []).push(u);
  state.log.push({ type: 'evac_unit', unitId: u.id });
  noteRifts(state);
  return { unit: u };
}

// п33.4 (ADR-0265 п. 5): «Закласти заряд». Чому недоступно (null — доступно): 'none' — не «Диверсія», не боєць
// загону чи не його хід; 'cell' — не на клітинці незакладеного заряду; 'ap' — бракує PLANT_AP_COST.
export type PlantBlock = 'none' | 'cell' | 'ap';
export function plantBlock(state: GameState, u: Unit): PlantBlock | null {
  const s = objectiveOf(state, 'sabotage');
  if (!s || !isFighter(u) || !u.alive || state.activeSide !== 'player') return 'none';
  if (!state.units.includes(u)) return 'none';
  if (plantIndex(s, u.pos) < 0) return 'cell';
  if (u.ap < PLANT_AP_COST) return 'ap';
  return null;
}

// Індекс незакладеного заряду на клітинці (−1 — немає).
function plantIndex(s: SabotageRule, pos: Vec2): number {
  return s.charges.findIndex((c, i) => !s.planted[i] && c.x === pos.x && c.y === pos.y);
}

// Закласти заряд: боєць загону на клітинці незакладеного заряду, PLANT_AP_COST. Не рух — дозор ворогів не стріляє;
// RNG не витягається. Останній заряд запускає відлік: `blastTurn` = поточний хід загону + `fuse`.
export function plantCharge(state: GameState, unitId: string): void {
  const u = getUnit(state, unitId);
  requireActive(state, u);
  const s = objectiveOf(state, 'sabotage');
  if (!s) throw new RuleError('plant.none');
  if (!isFighter(u)) throw new RuleError(u.robot ? 'robot.goal' : 'plant.who'); // ADR-0381 п. 23
  const i = plantIndex(s, u.pos);
  if (i < 0) throw new RuleError('plant.cell');
  if (u.ap < PLANT_AP_COST) throw new RuleError('plant.ap');
  u.ap -= PLANT_AP_COST;
  s.planted[i] = true;
  const left = s.planted.filter((p) => !p).length;
  state.log.push({
    type: 'charge_planted',
    unitId: u.id,
    pos: { ...u.pos },
    left,
    ...(s.ritual !== undefined ? { ritual: true as const } : {}),
  });
  if (left === 0 && s.ritual === undefined) {
    s.blastTurn = state.turn + s.fuse;
    s.armedAt = (state.evacuated ?? []).length;
  }
}

// п63.2 (ADR-0323 п. 5, 14–15): «Уламок Розриву». Де уламок: у носія (живого — з ним, полеглого — на його клітинці),
// без носія — на клітинці `pos`. Евакуйований носій поза units — уламок з ним (бій тоді вже виграно, missionOutcome).
export function shardCell(state: GameState): Vec2 | undefined {
  const s = objectiveOf(state, 'shard');
  if (!s) return undefined;
  if (s.carrier === undefined) return s.pos;
  return state.units.find((u) => u.id === s.carrier)?.pos ?? s.pos;
}

// «Підібрати уламок». Чому недоступно (null — доступно): 'none' — не «Уламок», не боєць загону чи не його хід,
// уламок уже несе живий боєць; 'cell' — не на клітинці уламка; 'ap' — бракує SHARD_PICK_AP.
export type ShardBlock = 'none' | 'cell' | 'ap';
export function shardBlock(state: GameState, u: Unit): ShardBlock | null {
  const s = objectiveOf(state, 'shard');
  if (!s || !isFighter(u) || !u.alive || state.activeSide !== 'player') return 'none';
  if (!state.units.includes(u)) return 'none';
  if (s.carrier !== undefined && state.units.some((c) => c.id === s.carrier && c.alive)) return 'none';
  const at = shardCell(state);
  if (at === undefined || at.x !== u.pos.x || at.y !== u.pos.y) return 'cell';
  if (u.ap < SHARD_PICK_AP) return 'ap';
  return null;
}

// Підібрати уламок: боєць загону на клітинці уламка, SHARD_PICK_AP. Не рух — дозор ворогів не стріляє; RNG не
// витягається. Кинути чи передати уламок не можна — лише впасти (носій загинув — уламок лишається на його клітинці).
export function pickShard(state: GameState, unitId: string): void {
  const u = getUnit(state, unitId);
  requireActive(state, u);
  const s = objectiveOf(state, 'shard');
  if (s && u.robot) throw new RuleError('robot.goal'); // ADR-0381 п. 23
  const block = shardBlock(state, u);
  if (!s || block === 'none') throw new RuleError('shard.none');
  if (block === 'cell') throw new RuleError('shard.cell');
  if (block === 'ap') throw new RuleError('shard.ap');
  u.ap -= SHARD_PICK_AP;
  s.pos = { ...u.pos };
  s.carrier = u.id;
  state.enemyZone = s.zone.map((c) => ({ ...c })); // аудит PR #1066: бот загону без ворога в полі зору — до зони, за носієм
  state.log.push({ type: 'shard_pick', unitId: u.id, pos: { ...u.pos } });
}

// --- п16.3 (ADR-0147 п. 3, 11): дії ролей раз за бій ---

const ROLE_AP_COST: Record<BattleRole, number> = {
  assault: 0,
  sniper: PRECISE_AP_COST,
  medic: FIELD_AID_AP_COST,
  runesmith: ROLE_WARD_AP_COST,
};

// Чому дія ролі юніта недоступна без огляду цілі (null — доступна): немає ролі,
// роль інша, вже використано, юніта немає на полі, загинув, не його хід, бракує AP.
// Для плитки UI (п16.4) і бота; ціль перевіряє сама дія — команда без цілі
// відмовляє рівно з цим текстом. Не кидає — читає стан.
// п55.4в (Т.539): відмова — кодом (`roleActionRule`, текст мовою інтерфейсу), `roleActionBlock` — її український текст.
export function roleActionRule(state: GameState, unitId: string, role: BattleRole): RuleRef | null {
  const slot = state.roles?.[unitId];
  if (!slot) return ruleRef('role.none', { action: role });
  if (slot.role !== role) return ruleRef('role.other', { action: role, roleOf: role });
  if (slot.used) return ruleRef('role.used', { action: role });
  const u = state.units.find((x) => x.id === unitId);
  if (!u) return ruleRef('role.absent'); // евакуйований (ADR-0075)
  if (!u.alive) return ruleRef('role.dead');
  if (u.side !== state.activeSide) return ruleRef('role.alienTurn');
  // п20.4 (рішення власника «А. Вимкнена з причиною», ADR-0168): «Точний постріл» — прицільний режим зброї
  if (role === 'sniper' && !weaponHasMode(u.weapon, 'aimed')) return ruleRef('role.noAimed', { action: role, weapon: u.weapon.name });
  if (u.ap < ROLE_AP_COST[role]) return ruleRef('role.ap', { action: role, n: ROLE_AP_COST[role] });
  return null;
}
export function roleActionBlock(state: GameState, unitId: string, role: BattleRole): string | null {
  const r = roleActionRule(state, unitId, role);
  return r === null ? null : ruleText(r);
}

// Спільні перевірки дії ролі — roleActionBlock (роль, прапорець, поле, хід, AP)
// до пошуку юніта: відмова — з тим самим текстом, що на плитці. Порядок
// фіксований (детермінізм, ADR-0003); стан не змінюється до кінця перевірок.
function requireRole(state: GameState, unitId: string, role: BattleRole): { u: Unit; slot: UnitRole } {
  const reason = roleActionRule(state, unitId, role);
  if (reason !== null) throw new RuleError(reason.code, reason.params);
  return { u: getUnit(state, unitId), slot: state.roles![unitId] };
}

// п22.2: числа дії ролі за спеціалізацією — для ядра і підказок UI (без спеціалізації — як до п22.2).
export function dashBonus(spec?: RoleSpec): number {
  return spec === 'breakthrough' ? BREAKTHROUGH_DASH_BONUS : DASH_AP_BONUS;
}
export function preciseMult(spec?: RoleSpec): number {
  return spec === 'hunter' ? HUNTER_DAMAGE_MULT : PRECISE_DAMAGE_MULT;
}
// п30.3 (ADR-0248): bonus — доктрина «Техномагія» (BattleDoctrine.aid); 0 — як досі.
export function aidAmount(spec?: RoleSpec, bonus = 0): number {
  return (spec === 'surgeon' ? SURGEON_AID_AMOUNT : FIELD_AID_AMOUNT) + bonus;
}
export function wardAmount(spec?: RoleSpec): number {
  return spec === 'bastion' ? BASTION_WARD_AMOUNT : WARD_AMOUNT;
}

// Використання дії ролі: «Рятівник» і «Хранитель» спершу витрачають додаткові використання (п22.2).
function spendRole(slot: UnitRole): void {
  if (slot.extraUses !== undefined && slot.extraUses > 0) slot.extraUses -= 1;
  else slot.used = true;
}

export interface DashResult {
  ap: number; // AP юніта після ривка
}

// «Ривок» штурмовика (ADR-0147 п. 3): +4 AP цього ходу, сам коштує 0 AP;
// AP може перевищити максимум — наступний хід відновлює maxAp (endTurn).
export function useDash(state: GameState, unitId: string): DashResult {
  const { u, slot } = requireRole(state, unitId, 'assault');
  const bonus = dashBonus(slot.spec);
  u.ap += bonus;
  spendRole(slot);
  state.log.push({ type: 'dash', unitId: u.id, bonus });
  return { ap: u.ap };
}

// «Точний постріл» снайпера (ADR-0147 п. 3, 11): 6 AP, один постріл з
// модифікатором прицільного режиму (точність, дальність і лінія вогню — як у
// aimed), шкода ×1,5 з округленням униз. Подія precise_shot — перед shot
// (при вбивстві — precise_shot, death, shot).
export function preciseShot(state: GameState, shooterId: string, targetId: string): AttackResult {
  const { u: s, slot } = requireRole(state, shooterId, 'sniper');
  const t = getUnit(state, targetId);
  assertCanFire(state, s, t, 'aimed');
  s.ap -= PRECISE_AP_COST;
  spendRole(slot);
  const mult = preciseMult(slot.spec);
  state.log.push({ type: 'precise_shot', shooterId: s.id, targetId: t.id });
  const pierce = useCharge(state, s, t);
  const shot = fireOnce(
    state,
    s,
    t,
    'aimed',
    calculateHitChance(s, 'aimed', shotCover(state, s, t), t.evade, shotBonus(state, s)),
    mult,
    pierce
  );
  return { shots: [shot], targetDown: !t.alive };
}

// «Польова допомога» медика (ADR-0147 п. 3, 11): 2 AP, +3 HP не вище maxHp
// без гелю; ціль і сусідство — за правилом гелю (useMedkit): сам медик або
// свій на відстані ≤1 (Чебишев), лише поранений.
export function fieldAid(state: GameState, medicId: string, targetId: string): HealResult {
  const { u, slot } = requireRole(state, medicId, 'medic');
  const t = getUnit(state, targetId);
  if (!t.alive) throw new RuleError('target.dead');
  if (t.side !== u.side) throw new RuleError('aid.own');
  if (t.objective) throw new RuleError('heal.generator'); // п29.4 (ADR-0238)
  if (t.robot) throw new RuleError('robot.noEffect'); // ADR-0381 п. 28
  if (distance(u.pos, t.pos) > 1) throw new RuleError('aid.range');
  if (t.hp >= t.maxHp) throw new RuleError('target.unhurt');
  const healed = Math.min(aidAmount(slot.spec, state.doctrine?.aid), t.maxHp - t.hp);
  t.hp += healed;
  u.ap -= FIELD_AID_AP_COST;
  spendRole(slot);
  state.log.push({ type: 'field_aid', unitId: u.id, targetId: t.id, healed });
  return { healed };
}

// «Оберіг» рунника (п73.2, ADR-0340 п. 2–6): 2 AP, на себе чи живого свого не далі CAST_RANGE (Чебишев), лінія огляду не
// потрібна; поглинання — чинне `wardAbsorb`. Не чари Заклинача: «один активний» не діє, `wardBy` — id рунника. Без RNG.
// п73.3: правило цілі — окремо: ті самі відмови дають рамки цілей на полі й підказка тапу; null — ціль годиться.
export function roleWardTargetRule(u: Unit, t: Unit): RuleRef | null {
  if (!t.alive) return ruleRef('target.dead');
  if (t.side !== u.side) return ruleRef('ward.own');
  if (t.objective) return ruleRef('ward.generator');
  if (t.robot) return ruleRef('robot.noEffect'); // ADR-0381 п. 28
  if (distance(u.pos, t.pos) > CAST_RANGE) return ruleRef('ward.range', { n: CAST_RANGE });
  if ((t.ward ?? 0) > 0) return ruleRef('ward.has');
  return null;
}

export function castRoleWard(state: GameState, runesmithId: string, targetId: string): void {
  const { u, slot } = requireRole(state, runesmithId, 'runesmith');
  const t = getUnit(state, targetId);
  const block = roleWardTargetRule(u, t);
  if (block !== null) throw new RuleError(block.code, block.params);
  const amount = wardAmount(slot.spec);
  t.ward = amount;
  t.wardBy = u.id;
  u.ap -= ROLE_WARD_AP_COST;
  spendRole(slot);
  state.log.push({ type: 'ward', unitId: u.id, targetId: t.id, amount });
}
