// src/readme.test.ts (раніше readme-p29; ADR-0299)
// Т.313 (кандидат 281 (г)): `README.md` будується не з констант — його числа Фази 29 (пороги нових істот, «Оберіг» і
// лікування заклинача, інциденти «Оборона», «Ескорт» і «Гніздо», «Вартовий Серця» з вузлами щита) звіряються тут
// з ядром: рядок, складений з констант, має стояти в тексті README дослівно. Зміна числа в ядрі без README (чи
// навпаки) — червоний тест. Звірка решти README — пункт реліз-кроку (ADR-0135).
import { describe, expect, it } from 'vitest';
import readmeRaw from '../README.md?raw';
import readmeEn from '../README.en.md?raw';
import readmeDe from '../README.de.md?raw';
import { BASE_UK } from './ui/i18n/uk/base';
import { BATTLE_DE } from './ui/i18n/de/battle';
import { BATTLE_EN } from './ui/i18n/en/battle';
import { BATTLE_UK } from './ui/i18n/uk/battle';
import { NODE_HP, NODE_WANT, HEART_ENEMIES, HEART_ESCORT } from './core/assault';
import { DRY_TURNS, STALL_TURNS, STUCK_TURNS } from './core/ai-bot';
import { BETRAYAL_FINALE_LOST, BETRAYAL_FINALE_LOST_BY_PRESET, BETRAYAL_FINALE_TURNS, BETRAYAL_FINALE_TURNS_EASY } from './core/betrayal';
import {
  LAST_STAND_LOST,
  LAST_STAND_RETRY_MINUTES,
  LAST_STAND_TURNS,
  LAST_STAND_WAVES,
  SIEGE_ASSAULT_DAYS,
  SIEGE_DAYS,
  SIEGE_ENEMY_DAYS,
  SIEGE_ENEMY_DAYS_HARD,
  SIEGE_STORM_THREAT,
  SIEGE_STORM_TRUST,
} from './core/siege';
import { STORY_CARDS } from './core/story';
import { THREAT_PER_DAY } from './core/campaign';
import { ADVISOR_TEXTS } from './ui/advisor';
import { STOP_BANNER_LINES } from './ui/stop-banner';
import { FOLLOW_MARGIN_CELLS } from './ui/field-zoom';
import * as schemes from './ui/help-schemes';
import { REGION_BREATH_TRUST } from './ui/ambient';
import { MISSION_BONUS } from './core/economy';
import { APPEAR_MS } from './core/render-core';
import { FIRE_HOLD_MS, TURN_STRIP_TITLE } from './ui/battle-feedback';
import { COURIER_ESCAPED } from './ui/battle';
import { MISSION_SCENE_IDS } from './ui/loadout';
import { SCENARIO_BUSY_TEXT } from './ui/screens';
import { CALLSIGNS } from './core/career';
import { SOLDIER_NAMES } from './core/squad';
import { ITEM_ICON_IDS, hasItemIcon } from './ui/item-icon';
import { PROJECT_ICON_IDS } from './ui/project-icon';
import { LOOT_IDS, WORKSHOP_CATALOG } from './core/workshop';
import { SETTINGS_NOTE } from './ui/settings';
import { TILE_KEY } from './ui/toolbar';
import { FINALE_ESCORT, FINALE_ESCORT_BY_PRESET } from './core/third-goal';
import {
  CAST_RANGE,
  MEND_AMOUNT,
  SHARD_CARRY_AP,
  SHARD_PICK_AP,
  SKYLARK_AP,
  SKYLARK_RANGE,
  SKYLARK_TURNS,
  SKYLARK_VISION,
  WARD_AMOUNT,
  WEB_AP,
  WEB_CAST_AP,
  WEB_RANGE,
  WEB_TURNS,
} from './core/combat';
import { BLINK_AP, BLINK_RANGE, ENEMY_KINDS, ENEMY_ORDER, GOLEM_LIMIT, SOLO_KINDS, SWARM_LIMIT, SWARM_SIZE } from './core/enemies';
import type { EnemyKind } from './core/enemies';
import {
  CORDON_THREAT,
  COURIER_THREAT,
  INCIDENT_CHANCE,
  INCIDENT_TYPES,
  INCIDENT_WINDOW_MINUTES,
  NEST_GAP_DAYS,
  NEST_THREAT,
  PAIR_CHANCE,
  RELAY_THREAT,
  SHARD_THREAT,
} from './core/incidents';
import {
  CIVILIAN_HP,
  COURIER_ARMOR,
  COURIER_HP,
  COURIER_TURNS,
  DEFENSE_TURNS,
  DEFENSE_WAVE,
  DEFENSE_WAVES_AFTER,
  GENERATOR_ARMOR,
  CORDON_GENERATOR_HP,
  CORDON_WAVES,
  CORDON_WAVES_AFTER,
  GENERATOR_HP,
  NEST_CAP,
  NEST_EVERY,
  RELAY_NEED,
  RELAY_WAVE,
  RELAY_WAVE_AFTER,
  escortZone,
} from './core/mission';

// Пробіли й переноси — одним пробілом: Prettier може перенести рядок README, числа від цього не міняються.
const readme = readmeRaw.replace(/\s+/g, ' ');
const dec = (n: number): string => String(n).replace('.', ','); // «0,5» — десятковий знак README
// Числа, які README пише словом.
const WORDS: Readonly<Record<number, string>> = { 2: 'двох', 3: 'трьох', 8: 'вісім', 9: "дев'ять", 10: 'десять' };
// Орудний відмінок — склад «Серця» (п32.5, ADR-0264: «із вісьмома ворогами (на «легкому» — шістьма; …)»).
// п88.2 (Т.829, ADR-0376): «із тринадцятьма ворогами (на «легкому» — шістьма, на «складному» — чотирнадцятьма; …)».
const WITH: Readonly<Record<number, string>> = {
  6: 'шістьма',
  7: 'сімома',
  8: 'вісьмома',
  9: "дев'ятьма",
  10: 'десятьма',
  11: 'одинадцятьма',
  12: 'дванадцятьма',
  13: 'тринадцятьма',
  14: 'чотирнадцятьма',
};
const withWord = (n: number): string => {
  const w = WITH[n];
  if (w === undefined) throw new Error(`Немає слова для ${n}: додайте його в WITH разом зі зміною README`);
  return w;
};
const word = (n: number): string => {
  const w = WORDS[n];
  if (w === undefined) throw new Error(`Немає слова для ${n}: додайте його в WORDS разом зі зміною README`);
  return w;
};

describe('Т.313: числа Фази 29 у README.md — числа ядра', () => {
  it('пороги загрози нових істот і перелік типів', () => {
    // Як README називає тип у переліку порогів (демон — з початку, без порогу).
    const label: Readonly<Record<Exclude<EnemyKind, 'demon' | 'queen' | 'warden' | 'avatar' | 'cultist'>, string>> = {
      hound: 'гончак',
      golem: 'паровий латунний голем',
      eye: 'око',
      swarm: 'зграя з ' + word(SWARM_SIZE) + ' трутнів (HP ' + ENEMY_KINDS.swarm.hp,
      bomber: 'підривник',
      shadow: 'привид',
      caster: 'заклинач',
      blinker: 'Мерехтун',
      weaver: 'Ткач', // п70.7 (Т.672)
    };
    const order = ENEMY_ORDER; // п63.7 (Т.620): Мерехтун у README разом з релізом; Ткач — п70.7 (Т.672)
    expect(order[0]).toBe('demon');
    expect(ENEMY_KINDS.demon.fromThreat).toBe(0);
    for (const k of order.slice(1)) {
      expect(readme, k).toContain(' ' + ENEMY_KINDS[k].fromThreat + ' — ' + label[k as keyof typeof label]);
    }
    expect(readme).toContain('Вороги — ' + word(order.length) + ' типів');
    // Аудит PR #635 (С1): голем стоїть у тому самому переліку — броня і ліміт на місію теж з ядра
    const g = ENEMY_KINDS.golem.armor;
    expect(GOLEM_LIMIT).toBe(1); // «не більше одного» — словом
    expect(readme).toContain(
      'голем (гармата на руці; броня ' +
        g +
        ' — кожне влучання пострілу на ' +
        g +
        " слабше, граната б'є повністю; не більше одного на місію)"
    );
    expect(SWARM_LIMIT).toBe(1);
    expect(readme).toContain('на одне місце складу, одна в складі бою');
    expect(SOLO_KINDS).toEqual(['shadow', 'caster', 'blinker', 'weaver']);
    expect(readme).toContain('привид, заклинач, Мерехтун і Ткач — по одному на бій');
  });

  it('Фаза 63: Мерехтун і «Уламок Розриву» — числа з ядра', () => {
    const b = ENEMY_KINDS.blinker;
    expect(readme).toContain('з ' + b.fromThreat + ' — Мерехтун (HP ' + b.hp + ', AP ' + b.ap + ', броня ' + b.armor + ';');
    expect(readme).toContain('розряд на ' + b.weapon.range + ' клітинки');
    expect(readme).toContain('шкода ' + b.weapon.damage[0] + '–' + b.weapon.damage[1]);
    expect(readme).toContain('раз на хід за ' + BLINK_AP + ' AP стрибає до ' + BLINK_RANGE + ' клітинок крізь стіни');
    expect(readme).toContain('а з загрози ' + SHARD_THREAT + ' — ще й «Уламок Розриву»');
    expect(readme).toContain('клавіша **C**, ' + SHARD_PICK_AP + ' AP');
    expect(readme).toContain('з наступного свого ходу −' + SHARD_CARRY_AP + ' AP на хід');
  });

  it('Фаза 70: Ткач і «Ретранслятор» — числа з ядра', () => {
    const w = ENEMY_KINDS.weaver;
    expect(readme).toContain('з ' + w.fromThreat + ' — Ткач (HP ' + w.hp + ', AP ' + w.ap + ', броня ' + w.armor + ';');
    expect(readme).toContain('постріл ' + w.weapon.damage.join('–') + ' до ' + w.weapon.range + ' клітинок');
    expect(readme).toContain(
      'за ' + WEB_CAST_AP + ' AP кидає тенета 3 × 3 до ' + WEB_RANGE + ' клітинок від себе на ' + WEB_TURNS + ' ходи загону'
    );
    expect(readme).toContain('хто починає хід у них, має −' + WEB_AP + ' AP; нові');
    expect(readme).toContain('(Ткач — із загрози ' + w.fromThreat + ', Мерехтун — із ' + ENEMY_KINDS.blinker.fromThreat + ')');
    expect(readme).toContain('а з загрози ' + RELAY_THREAT + ' — ще й «Ретранслятор»');
    expect(readme).toContain(RELAY_NEED + ' ходи поспіль — перемога');
    expect(readme).toContain("«⇄ Зв'язок N / " + RELAY_NEED + '»');
    expect(RELAY_WAVE).toBe(1); // «ще один ворог» — словом
    expect(readme).toContain('після ' + RELAY_WAVE_AFTER + '-го ходу ворогів — ⚑ на краю мапи');
  });

  it('заклинач: «Оберіг» і лікування в радіусі', () => {
    expect(readme).toContain(
      'заклинач (не стріляє: «Оберіг» ' +
        WARD_AMOUNT +
        ' — щит, що поглинає шкоду, — чи лікування +' +
        MEND_AMOUNT +
        ' ворогу в радіусі ' +
        CAST_RANGE +
        '; раз за бій'
    );
  });

  it('п90.4 (ADR-0379): Погляд Розриву — ціна, дальність, ходи й радіус «Жайвора» (трьома мовами)', () => {
    expect(readme).toContain(
      `за ${SKYLARK_AP} AP відкриває Погляд Розриву — знак не далі ${SKYLARK_RANGE} клітинок, у бік, куди йдуть демони (зона висадки, генератор «Оборони», зона «Ретранслятора», захисники бази): ${SKYLARK_TURNS} ходи показує демонам загін у радіусі ${SKYLARK_VISION}`
    );
    expect(readmeEn).toContain(
      `**Rift Sight**: for ${SKYLARK_TURNS} turns the sign shows the demons your squad within radius ${SKYLARK_VISION}`
    );
    expect(readmeDe).toContain(
      `**Risssicht**: ${SKYLARK_TURNS} Züge lang zeigt das Zeichen den Dämonen den Trupp im Radius ${SKYLARK_VISION}`
    );
  });

  it('поява інцидентів і «Гнізда»: імовірність, частки, поріг, проміжок і вікно', () => {
    const types = INCIDENT_TYPES.indexOf('гніздо') + 1; // п33.4: «Диверсія» — шостою; README про неї — п33.6
    expect(types).toBe(5);
    expect(readme).toContain('з імовірністю ' + dec(INCIDENT_CHANCE) + " з'являється інцидент");
    expect(readme).toContain('«Оборона» чи «Ескорт» (по 1/' + (types - 1) + ')');
    expect(readme).toContain('з загрози ' + NEST_THREAT + ', не частіше раз на ' + NEST_GAP_DAYS + ' доби, — ще й «Гніздо»');
    // Фаза 84: від CORDON_THREAT (нижче за NEST_THREAT) п'ятий тип — «Заслін», тож «Гніздо» — шостий
    expect(CORDON_THREAT).toBeLessThan(NEST_THREAT);
    expect(readme).toContain('з загрози ' + CORDON_THREAT + " — ще й «Заслін» (тоді кожен із п'яти — 1/" + types + ')');
    expect(readme).toContain('(із шістьох — 1/' + (types + 1) + ')');
    expect(readme).toContain('вікно — ' + INCIDENT_WINDOW_MINUTES / 60 + ' год');
    // Аудит PR #635 (Н1): пара інцидентів (п30.1) — у тому самому рядку README
    expect(readme).toContain('1 з ' + 1 / PAIR_CHANCE + ' появ — пара');
  });

  it('«Оборона»: генератор, хвилі й умова перемоги', () => {
    expect(DEFENSE_WAVES_AFTER).toHaveLength(2);
    const [w1, w2] = DEFENSE_WAVES_AFTER;
    expect(readme).toContain(
      '«Оборона»: генератор (HP ' +
        GENERATOR_HP +
        ', броня ' +
        GENERATOR_ARMOR +
        ', нерухомий) у зоні висадки, хвилі по ' +
        DEFENSE_WAVE +
        ' ворогів з краю мапи після ' +
        w1 +
        '-го і ' +
        w2 +
        '-го ходу ворогів; перемога — генератор цілий після ' +
        DEFENSE_TURNS +
        '-го ходу ворогів'
    );
  });

  it('«Заслін»: поріг, генератор і хвилі', () => {
    const [w1, w2, w3] = CORDON_WAVES;
    const [a1, a2, a3] = CORDON_WAVES_AFTER;
    expect(readme).toContain(
      '«Заслін» (із загрози ' +
        CORDON_THREAT +
        '): генератор посеред мапи (HP ' +
        CORDON_GENERATOR_HP +
        ', броня ' +
        GENERATOR_ARMOR +
        ', нерухомий)'
    );
    expect(readme).toContain(`три хвилі з країв мапи — ${w1}, ${w2} і ${w3} вороги після ${a1}-го, ${a2}-го й ${a3}-го ходу ворогів`);
  });

  it('«Ескорт»: техномант і точка евакуації', () => {
    const zone = escortZone();
    const side = Math.sqrt(zone.length);
    expect(Number.isInteger(side)).toBe(true);
    expect(readme).toContain(
      '«Ескорт»: беззбройний техномант (HP ' + CIVILIAN_HP + ') з кута висадки має дійти живим до точки евакуації ' + side + ' × ' + side
    );
  });

  it('«Гніздо»: матка, зграї і ліміт трутнів', () => {
    const q = ENEMY_KINDS.queen;
    expect(readme).toContain(
      '«Гніздо»: «Матка гнізда» (бос, HP ' +
        q.hp +
        ', броня ' +
        q.armor +
        ', нерухома) у лігві в дальньому куті з охороною; кожен ' +
        NEST_EVERY +
        '-й хід ворогів кличе зграю з ' +
        SWARM_SIZE +
        ' трутнів, на другій стадії (HP ≤ ½) — щоходу, живих трутнів до ' +
        NEST_CAP
    );
  });

  it('«Серце Розриву»: склад, «Вартовий Серця» і вузли щита', () => {
    const w = ENEMY_KINDS.warden;
    expect(readme).toContain(
      'із ' +
        withWord(HEART_ENEMIES) +
        ' ворогами (на «легкому» — ' +
        withWord(HEART_ESCORT.легкий) +
        ', на «складному» — ' +
        withWord(HEART_ESCORT.складний) +
        '; плюс один, коли бійців п'
    );
    expect(readme).toContain(
      'босом «Вартовий Серця» (HP ' +
        w.hp +
        ', броня ' +
        w.armor +
        '; раз за хід — промінь ' +
        w.weapon.damage.join('–') +
        ' по всіх бійцях на лінії до ' +
        w.weapon.range +
        ' клітинок'
    );
    expect(readme).toContain('поки живий хоч один із ' + word(NODE_WANT.length) + ' вузлів щита, HP ' + NODE_HP + ')');
  });

  // п37.5 (Т.382; аудит PR #734): супровід Аватара й ходи фіналу «Зради» за пресетом — літерали README = ядро
  it('«Джерело Голосу» й «Зірвати ритуал»: числа за пресетом', () => {
    expect(readme).toContain(
      ' і ' +
        FINALE_ESCORT +
        ' ворогів (на «легкому» — ' +
        FINALE_ESCORT_BY_PRESET.легкий +
        ', на «складному» — ' +
        FINALE_ESCORT_BY_PRESET.складний +
        '; плюс один, коли бійців п' // п70.5 (ADR-0334)
    );
    expect(BETRAYAL_FINALE_TURNS).toBe(4); // «4 ходи» — відмінок у README
    expect(readme).toContain('за ' + BETRAYAL_FINALE_TURNS + ' ходи (на «легкому» — ' + BETRAYAL_FINALE_TURNS_EASY + ')');
    expect(readme).toContain('+' + BETRAYAL_FINALE_LOST + ' загрози (на «складному» — +' + BETRAYAL_FINALE_LOST_BY_PRESET.складний + ')'); // Т.677
  });

  // п40.6 (Т.405, ADR-0277): «Облога міста» в README — числа ядра
  it('«Облога міста»: доби, штурми районів і бази, «Остання оборона»', () => {
    expect(readme).toContain('місто треба втримати ' + SIEGE_DAYS + ' діб');
    expect(readme).toContain('«Штурм району» (місія «Оборона», вікно ' + INCIDENT_WINDOW_MINUTES / 60 + ' годин;');
    expect(readme).toContain(
      'кожні ' +
        SIEGE_ENEMY_DAYS +
        ' доби облоги (на «складному» — ' + // Т.493 (ADR-0292)
        SIEGE_ENEMY_DAYS_HARD +
        ') у штурмах +1 ворог; програний, пропущений чи покинутий евакуацією — +' +
        SIEGE_STORM_THREAT +
        ' загрози і −' +
        -SIEGE_STORM_TRUST +
        ' довіри району'
    );
    expect(SIEGE_ASSAULT_DAYS).toEqual([4, 8]); // «На 4-ту і 8-му добу облоги» — з відмінками
    expect(readme).toContain('На 4-ту і 8-му добу облоги — штурм бази');
    expect(LAST_STAND_WAVES).toBe(2); // «дві хвилі» — словом
    expect(LAST_STAND_RETRY_MINUTES).toBe(24 * 60); // «повтор через добу»
    expect(readme).toContain(
      'На ' +
        SIEGE_DAYS +
        '-ту добу в «Операціях» відкривається «Остання оборона» на мапі бази: склад штурму бази з турелями й дві хвилі по ' +
        DEFENSE_WAVE +
        ' ворогів, тримати ' +
        LAST_STAND_TURNS +
        ' ходів ворогів, без евакуації'
    );
    expect(readme).toContain('програна — +' + LAST_STAND_LOST + ' загрози і повтор через добу');
    expect(readme).toContain(STORY_CARDS.length + ' сюжетних карток (');
    expect(readme).toContain('«Облога: доба N з ' + SIEGE_DAYS + '» і шкала з ' + SIEGE_DAYS + ' клітинок');
  });

  // п41.8 (Т.415, ADR-0279, ADR-0280): поради Яреми, схема «Перша доба», плашка зупинки — числа коду
  it('Фаза 41: поради Яреми, «Перша доба», плашка зупинки', () => {
    expect(Object.keys(ADVISOR_TEXTS)).toHaveLength(7); // «ще сім карток навчання» — словом
    expect(readme).toContain('Поради Куратора Яреми для новачка — ще сім карток навчання');
    expect(readme).toContain('кінець доби: загроза +' + THREAT_PER_DAY + ');');
    expect(STOP_BANNER_LINES).toBe(3); // «до трьох» — словом
    expect(readme).toContain('(до трьох, далі «ще N — у журналі»;');
    expect(readme).toContain('тримаючи не ближче ' + FOLLOW_MARGIN_CELLS + ' клітинок до краю виду');
    // «дев'ять схем» — словом: кількість функцій схем «Як грати» (`…Scheme`) у help-schemes.ts (п59.3 — схема пілота)
    expect(Object.keys(schemes).filter((k) => k.endsWith('Scheme'))).toHaveLength(9);
    expect(readme).toContain("(дев'ять схем замість абзаців");
    expect(readme).toContain('**L** журнал (відкрити й закрити)');
  });

  // п42.8 (Т.424, ADR-0281): жива геосцена — числа коду
  it('Фаза 42: картка району, межа, що «дихає», премія в «Спорядженні»', () => {
    expect(readme).not.toContain('права — «Фінанси», «Райони»');
    expect(readme).not.toContain('«Загін» — «Фінанси»');
    expect(readme).toContain('«Загін» — ростер;');
    expect(readme).not.toContain('★ у панелі');
    expect(readme).not.toContain('Панель «Райони» показує');
    expect(readme).toContain('межа району з довірою нижче за ' + REGION_BREATH_TRUST + ' «дихає»');
    expect(readme).toContain('межа району з довірою нижче за ' + REGION_BREATH_TRUST + ', що «дихає»');
    expect(readme).toContain(
      'премії за місію ' +
        MISSION_BONUS['розвідник'] +
        ' (розвідник) / ' +
        MISSION_BONUS['збирач'] +
        ' (збирач; перед вильотом — значком «¤ +N»'
    );
  });

  // п43.7 (Т.433, ADR-0282): живий бій — числа й напис з коду
  it('Фаза 43: смуга «ХІД ДЕМОНІВ», вікно результату, поява демона, пули імен', () => {
    expect(readme).not.toContain('плашку ходу демонів');
    expect(readme).not.toContain('картка результату пишуть');
    expect(readme).toContain('пропустити смугу «' + TURN_STRIP_TITLE + '»');
    expect(readme).toContain('підсумовує смуга «' + TURN_STRIP_TITLE + '» над полем');
    expect(readme).toContain("з'являється з розриву за " + dec(APPEAR_MS / 1000) + ' с');
    expect(readme).toContain('кадр пострілу тримається ' + dec(FIRE_HOLD_MS / 1000) + ' с');
    expect(SOLDIER_NAMES).toHaveLength(CALLSIGNS.length);
    expect(readme).toContain('Імена й позивні — з пулів по ' + CALLSIGNS.length + ' без повторів');
  });
  // п78.7 (Т.753, ADR-0358): великі портрети — нові написи вікон з коду
  it('Фаза 78: картка новобранця — кнопка «Взяти в загін» з коду', () => {
    expect(readme).toContain('за «Взяти в загін · ¤ціна»');
    expect(BASE_UK['hire.take']).toBe('Взяти в загін · ¤{n}');
  });
  // п44.6 (Т.440, ADR-0284): картинки предметів — число картинок з коду
  it('Фаза 44: картинки предметів у «Кузні», «Лабораторії», спорядженні й ростері', () => {
    // «Жайвір» і «Кріт» мають окремі файли поза аркушами (`OWN_FILE`) — їх рахує каталог «Кузні» (#1357); «Борсука» малює код (ADR-0381 п. 35)
    const own = Object.keys(WORKSHOP_CATALOG).filter(
      (id) =>
        id !== 'robot' &&
        hasItemIcon(id) &&
        !(LOOT_IDS as readonly string[]).includes(id) &&
        !(ITEM_ICON_IDS as readonly string[]).includes(id)
    );
    expect(own).toEqual(['skylark', 'mole']);
    expect(readme).toContain(
      'мальованими картинками (' + (ITEM_ICON_IDS.length + LOOT_IDS.length + PROJECT_ICON_IDS.length + own.length) + ' сво'
    );
    expect(readme).toContain('плитка «Кузні», «Алхімічної» й «Лабораторії» — картинка й ціна чи стан');
    expect(readme).toContain('кнопки модуля й броні у вікні спорядження — з картинкою предмета замість слова');
  });
  // п45.6 (Т.447, ADR-0285): плитка-перемикач «видати/зняти» і рецепти «Алхімічної» плитками
  it('Фаза 45: плитки-перемикачі спорядження й рецепти плитками', () => {
    expect(readme).toContain('предмети — плитки-перемикачі з картинкою (тап видає чи знімає; видано — рамка і «✓», на складі — «×N»');
    expect(readme).toContain('Рецепти — плитками, «Зварити» — під описом обраного рецепта');
  });
  // п46.7 (Т.455, ADR-0286): напис натиснутого пункту «Сценаріїв», поки бот збирає партію
  it('Фаза 46: «Бот веде партію…» у «Сценаріях» — текст з коду', () => {
    expect(readme).toContain('натиснутий пункт пише «' + SCENARIO_BUSY_TEXT + '»');
  });
  // п47.7 (Т.463, ADR-0287): рядки тексту, замінені значками у Фазі 47
  it('Фаза 47: «Клавіші», складність, підсумок, ростер, «Лабораторія» і «Збереження» значками', () => {
    expect(readme).toContain('у «Легкого» й «Складного» множники пресета — значками з числами');
    expect(readme).toContain('смужку досвіду до наступного звання з числом «досвід/поріг»');
    expect(readme).toContain('штат, утримання за добу й ціна найму — значками з числами');
    expect(readme).toContain('чотирма плитками (значок, число, множник');
    expect(readme).toContain('слот — значки доби, сіду, балансу й загону і дата');
    expect(readme).toContain('рядок «Клавіші»: клавіша і значок кнопки');
  });
  // п48.7 (Т.471, ADR-0288): бюсти, «Налаштування», мініатюри «Сценаріїв» і дата слоту
  it('Фаза 48: бюсти ворогів, «Налаштування», мініатюри «Сценаріїв» і дата слоту за часом пристрою', () => {
    expect(readme).toContain('«Вороги й спорядження» — бюст кожного ворога й боса поруч із назвою');
    expect(readme).toContain('один рядок «' + SETTINGS_NOTE + '»');
    expect(readme).toContain('кнопка кожної — зі смужкою кольорів своєї теми');
    expect(readme).toContain('над назвою — мініатюра сцени віхи, опис стислий, повний — у підказці');
    expect(readme).toContain('і дата за часом пристрою');
  });
  // п49.6 (Т.478, ADR-0289): картинки «Як грати» і стислі описи «Сценаріїв» Фази 49
  it('Фаза 49: картинки «Розвитку», «Міста», «Ворогів і спорядження», «Сюжету» і описи «Сценаріїв»', () => {
    expect(readme).toContain('база (ряд мініатюр восьми приміщень), варіння (значки «Стимулятора», «Щита» й «Еліксиру чемпіона»)');
    expect(readme).toContain('інциденти (сцени «Порятунку цивільних» і «Якоря Розриву» поруч із рядками)');
    expect(readme).toContain('довіра й бонуси районів (плитки чотирьох районів)');
    expect(readme).toContain("нові місії («Диверсія», «Кур'єр Розриву», «Ретранслятор» і «Заслін» теж) зі сценами"); // п51.7: + «Кур'єр Розриву»; п70.7: + «Ретранслятор»; п84.7: + «Заслін»
    expect(readme).toContain('шашка, глушник і «Жайвір» — кожен зі значком');
    expect(readme).toContain('«Сюжет» — обличчя восьми мовців у заголовку');
    expect(readme).toContain('опис стислий, повний — у підказці; стислий не обривається на півфразі');
  });
  // п50.6 (Т.484, ADR-0290): звук Фази 50
  it('Фаза 50: гучний пуск «Грому» і одна тема на всю ніч', () => {
    expect(readme).toContain('снаряд «Грому» — гучний пуск зі свистом і гуркотом');
    expect(readme).toContain('по черзі, одна тема на всю ніч (опівночі не міняється)');
  });
  // ADR-0366 п. 23, 26: «Жайвір» — картка «Тактика», клавіша й числа ядра трьома мовами
  it('Фаза 82: «Жайвір» — клавіша F, ціна, дальність, радіус і ходи; uk / en / de', () => {
    expect(TILE_KEY.skylark).toBe('F');
    expect(readme).toContain('«Шашка», «Глушник», «Тенета», «Стрибок» і «Жайвір» (клавіша **F**) — у картці плитки «Тактика»');
    expect(readme).toContain(
      `«Жайвір» (витратник: ${SKYLARK_AP} AP, до ${SKYLARK_RANGE} клітинок, і в туман — зависає над клітинкою й ${SKYLARK_TURNS} ходи відкриває туман у радіусі ${SKYLARK_VISION}`
    );
    expect(readmeEn).toContain(`**Skylark** (key **F**): for ${SKYLARK_AP} AP it hovers over a cell up to ${SKYLARK_RANGE} cells away`);
    expect(readmeEn).toContain(`within radius ${SKYLARK_VISION} for ${SKYLARK_TURNS} turns`);
    expect(readmeDe).toContain(
      `**Lerche** aus der Schmiede (Taste **F**): Für ${SKYLARK_AP} AP schwebt sie über einem Feld bis zu ${SKYLARK_RANGE} Felder`
    );
    expect(readmeDe).toContain(`${SKYLARK_TURNS} Züge lang den Nebel im Radius ${SKYLARK_VISION}`);
  });
  // ADR-0373 п. 19: речення про змах трьома мовами; пороги тиші бота (#1367, #1369) — з ядра
  it('Фаза 85: свайпи — uk / en / de; тиша, після якої «Авто» лишає дозор', () => {
    expect(readme).toContain(
      'змах пальцем убік гортає вкладки, а у вікні «Спорядження перед вильотом» — бійців (там — і на ширшому екрані з дотиком)'
    );
    expect(readmeEn).toContain(
      'swipe sideways to switch tabs and, in the “Loadout before the sortie” window, fighters (there, on wider touch screens too)'
    );
    expect(readmeDe).toContain(
      'seitlich wischen wechselt die Reiter und im Fenster „Ausrüstung vor dem Einsatz“ die Kämpfer (dort auch auf breiteren Touchscreens)'
    );
    expect(readme).toContain(`Коли ${STALL_TURNS} своїх ходів поспіль ніхто не стріляв`);
    expect(readme).toContain(`а після ${2 * STALL_TURNS} тихих ходів`);
  });
  // ADR-0377 п. 5–6 і 11, EARS 10–11: пошук і зближення «Авто» — поріг з ядра; підказка «Позиції» — uk / en / de
  it('Фаза 89: «Авто» в бою, що завмер, — README і підказка «Позиції»', () => {
    expect(readme).toContain(`Коли понад ${STUCK_TURNS} своїх ходів поспіль немає контакту`);
    expect(readme).toContain('іде на пошук: боєць — до найближчої клітинки, якої загін у цьому бою ще не бачив');
    expect(readme).toContain(`Коли понад ${STUCK_TURNS} своїх ходів загін стріляє, а жоден ворог не гине й не слабшає`);
    // ADR-0382 п. 2–3; ADR-0381 п. 34
    expect(readme).toContain(`коли понад ${DRY_TURNS} свої ходи з вогнем ніхто з ворогів не загинув, хоч би хтось і слабшав`);
    expect(readme).toContain('ходу немає — туди, звідки його дістане постріл; немає й такої клітинки — дозор');
    expect(readme).toContain(`Поки на полі «Борсук», понад ${STUCK_TURNS} своїх ходів видимого ворога без вогню й утрат`);
    expect(readme).toContain(
      'стріляє спершу в найближчого видимого заклинача, якого дістає чи до якого може підійти, підходить до цілі з укриттям, лишаючи AP на постріл'
    );
    expect(BATTLE_UK['tb.positionHint']).toContain('укриття з AP на дозор; бій завмер — хід до ворога чи пошук; у «Порятунку»');
    expect(BATTLE_EN['tb.positionHint']).toContain(
      'cover with AP for overwatch; battle stalled — advance on the enemy or search; in Rescue'
    );
    expect(BATTLE_DE['tb.positionHint']).toContain(
      'Deckung mit AP für Lauerstellung; Kampf steht still — Vorstoß zum Feind oder Suche; bei der Rettung'
    );
  });
  // п51.7 (Т.492, ADR-0291): «Кур'єр Розриву» — числа з ядра
  it("Фаза 51: «Кур'єр Розриву» — поріг загрози, HP, броня, ходи, сцени", () => {
    expect(readme).toContain('а з загрози ' + COURIER_THREAT + " — ще й «Кур'єр Розриву»");
    expect(readme).toContain('(HP ' + COURIER_HP + ', броня ' + COURIER_ARMOR + ', не стріляє)');
    expect(readme).toContain('за ≈ ' + COURIER_TURNS + ' ходів');
    expect(readme).toContain(COURIER_ESCAPED);
    expect(readme).toContain('типу місії (' + MISSION_SCENE_IDS.length + ' сцена)');
  });
  // ADR-0374 (Т.820): «Спорядити» міняє видане на краще — uk / en / de
  it('Фаза 86: краще на складі — uk / en / de', () => {
    expect(readme).toContain('тим самим тапом міняє видане на краще: штурмовикові «Грім» замість «Шквалу» чи «Гейзера»');
    expect(readmeEn).toContain('swaps gear marked ▲ for better');
    expect(readmeDe).toContain('tauscht mit ▲ Markiertes gegen Besseres');
  });
});
