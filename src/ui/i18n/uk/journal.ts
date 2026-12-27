// п55.4г (Т.540, ADR-0301 п. 8): словник `uk` журналу бою — плитка бою (роздільник ходу, «промах ×N», «▸ N пострілів
// покроково», підсумок і бюсти), підказки по ходу, рядки подій бою (`battleEventText`), рядки виводку й чемпіона на
// старті бою (`broodLines`) і рядок втрати бійця. Рядки — дослівно літерали, які вони замінили (ADR-0301 п. 13);
// дієслова за родом імені — ключі `.m` / `.f` / `.n`.

import type { Entry } from '../../i18n';

export const JOURNAL_UK = {
  // плитка бою
  'jl.turn.player': 'Хід {n} · загін',
  'jl.turn.alien': 'Хід {n} · демони',
  'jl.shots': { one: '{n} постріл', few: '{n} постріли', many: '{n} пострілів', other: '{n} пострілів' },
  'jl.events': { one: '{n} подія', few: '{n} події', many: '{n} подій', other: '{n} подій' },
  'jl.stepwise': '▸ {what} покроково',
  'jl.ticks': '✚ {n} т',
  'jl.unhurt.m': 'цілий',
  'jl.unhurt.f': 'ціла',
  'jl.stat.turns': 'ходи',
  'jl.stat.demons': 'демони ✝',
  'jl.stat.hits': 'влучань',
  'jl.stat.bonus': 'премія',
  // підказки по ходу (раз за партію)
  'jl.hint.repair': 'Підказка: перехоплювач відремонтований і знову боєготовий — можна перехоплювати.',
  'jl.hint.intercept': 'Підказка: виявлений зонд Розриву у повітрі можна перехопити — кнопка «Перехопити» в панелі «Операції» під мапою.',
  'jl.hint.mission': 'Підказка: зонд Розриву на землі — можна висадити загін, кнопка «Запустити місію» в панелі «Операції» під мапою.',
  // рядки подій бою
  'jl.claws': 'кігті',
  'jl.shield': 'щит',
  'jl.ward': 'оберіг',
  'jl.miss': 'промах',
  'jl.hit': 'влучання',
  'jl.foe': 'ворог',
  'jl.shot': '{a} → {b} ({how}): {res}',
  'jl.destroyed': '✝ {name} знищено',
  'jl.died.m': '✝ {name} загинув',
  'jl.died.f': '✝ {name} загинула',
  'jl.died.n': '✝ {name} загинуло',
  'jl.heal': '✚ {a} лікує {b}: +{n} HP',
  'jl.zoneEmpty': 'у зоні нікого',
  'jl.lineEmpty': 'на лінії нікого',
  'jl.barrelBlast': '✹ Вибух бочки в ({x}, {y}): {hits}',
  'jl.bombAt': '{name} вибухає в ({x}, {y})',
  'jl.bombFog': 'Вибух у тумані',
  'jl.shell': '✦ {name} б’є снарядом у ({x}, {y}): {hits}',
  'jl.grenade': '✦ {name} кидає гранату в ({x}, {y}): {hits}',
  'jl.jet': '♨ {name} пускає струмінь пари: {hits}',
  'jl.barrelShot': '{name} → бочка ({mode}): {res}',
  'jl.reinforceWarn': '⚑ Розрив на краю мапи: підкріплення наступного ходу',
  'jl.reinforceFog': '✦ З розриву вийшов ворог (у тумані)',
  'jl.reinforce.m': '✦ З розриву вийшов {name}',
  'jl.reinforce.f': '✦ З розриву вийшла {name}',
  'jl.reinforce.n': '✦ З розриву вийшло {name}',
  'jl.blink': '⇝ {name} стрибнув крізь стіни', // п63.3 (Т.616)
  'jl.shardPick': '◇ {name} підбирає уламок — до зони висадки!', // аудит PR #1067: без роду (як «закладає заряд»)
  // п75.3 (ADR-0352 п. 16): вироби зі здобичі
  'jl.loot': '✦ {name}: «{item}» +{n} шкоди',
  'jl.blinkOwn': '⇝ {name}: «Стрибок»',
  'jl.cloakOff': '◌ {name}: «Плащ тіні» знято — вороги бачать бійця',
  // п70.3 (Т.668, ADR-0333 п. 6): тенета Ткача й зв'язок «Ретранслятора»
  'jl.web': '⌗ {name} кидає тенета',
  'jl.webCaught': '⌗ {name} у тенетах: −{ap} AP',
  'jl.webEnd': '⌗ Тенета зникли',
  'jl.relayLink': "⇄ Зв'язок {n} / {need}",
  'jl.relayLost': "⇄ Зв'язок зірвано — рахунок з нуля",
  'jl.dash': '» {name}: «Ривок» +{n} AP',
  'jl.precise': '◎ {name}: «Точний постріл»',
  'jl.stim': '» {name}: «Стимулятор» +{n} AP',
  'jl.shieldItem': '◈ {name}: «Щит» поглинув влучання',
  'jl.unveil': '◌ {name} стріляє з невидимості',
  'jl.wardSet': '◈ {a} ставить «Оберіг» на {b} ({n})',
  'jl.wardLeft': '◈ «Оберіг» {name} поглинув {n}, лишилось {left}',
  'jl.wardBroken': '◈ «Оберіг» {name} поглинув {n} — розбито',
  'jl.charge': '⚡ {a}: «Пробивний заряд» — броню пробито ({b})',
  'jl.aid': '✚ {a}: «Польова допомога» → {b} +{n} HP',
  'jl.evac': '⇧ Евакуйовано: {name}',
  'jl.anchorCall': '✦ {name} покликав демона',
  'jl.nestCall': '✦ {name} кличе зграю: трутнів {n}',
  'jl.voiceFog': 'Голос із туману',
  'jl.voice': '◉ {name}: «Хвиля Голосу» — {hits}',
  'jl.bossStage': '✹ {name} лютує!',
  'jl.bossShield': '◈ {name}: щит поглинув {n} — тримають вузли',
  // п61.3 (Т.595, ADR-0318 п. 1): репліка бою — хмарка над мовцем і рядок журналу й картки результату
  'jl.barkSay': '{name}: {text}',
  'jl.bark': '{name}: «{text}»',
  'jl.smoke': '☁ {name} кидає димову шашку в ({x}, {y})',
  'jl.smokeEnd': '☁ Хмара розвіялась',
  'jl.skylark': '⌖ {name} запускає «Жайвора» над ({x}, {y})', // ADR-0366 п. 23
  'jl.skylarkEnd': '⌖ «Жайвір» згас',
  'jl.jamNone': 'видимих цілей немає',
  'jl.jam': '⌁ {name} вмикає глушник: {who}',
  'jl.jammed': '⌁ {name} заглушено — пропускає хід',
  'jl.blast': '✹ Вибух! Загинули поза зоною висадки: {names}',
  'jl.blastNone': '✹ Вибух — поза зоною висадки нікого',
  // старт бою: виводок і чемпіон
  'jl.brood.one': '☠ Виводок {b}',
  'jl.brood.many': '☠ Виводки: {list}',
  'jl.brood.name': '«{name}»',
  'jl.champion': '♛ Чемпіон: {name} — HP {hp}, «{brood}» {effect}',
  // втрата бійця (ADR-0147 п. 14): без роду, звання з малої
  'jl.loss': '✝ Втрата: {rank} «{callsign}» — {missions}, {kills}',
  'jl.loss.missions': { one: '{n} місія', few: '{n} місії', many: '{n} місій', other: '{n} місій' },
  'jl.loss.kills': { one: '{n} вбивство', few: '{n} вбивства', many: '{n} вбивств', other: '{n} вбивств' },
} as const satisfies Readonly<Record<string, Entry>>;
