// @vitest-environment jsdom
// П12.5 (Фаза 12, ADR-0065/0058): тести хелпера числових ефектів
// (src/ui/effects.ts). Критерій кроку (1): кожен протокол/предмет показує
// ефект числами до дії. Числа в твердженнях — з ТИХ САМИХ констант каталогів
// (import, не дублі руками) — одне місце правди (ADR-0065).
import { describe, expect, it } from 'vitest';
import {
  GRENADE_AP_COST,
  GRENADE_DAMAGE,
  GRENADE_RANGE,
  HEAL_AP_COST,
  HEAL_AMOUNT,
  HIT_CHANCE_CAP,
  makeUnit,
  type Unit,
  STIM_AP_BONUS,
} from '../core/combat';
import { BASE_LAB_SLOTS, MAX_LAB_SLOTS, PROJECTS } from '../core/research';
import { ITEM_IDS, HEAVY_ARMOR_AP_PENALTY, OPTICS_ACCURACY_BONUS } from '../core/workshop';
import { GUN_MODULE_DAMAGE } from '../core/intercept';
import {
  armorEffect,
  bareMaxAp,
  armorProjectEffect,
  lightArmorEffect,
  grenadeEffect,
  gunModuleEffect,
  itemEffect,
  labSlotsEffect,
  medkitEffect,
  opticsEffect,
  pct,
  plainProjectEffect,
  squadProjectEffect,
  projectEffect,
} from './effects';

// Солдат з довільними статами — для «зараз → стане».
function soldier(maxHp: number, firingAccuracy: number): Unit {
  return makeUnit({ id: 's1', side: 'player', pos: { x: 0, y: 0 }, maxHp, hp: maxHp, firingAccuracy });
}

describe('effects: формати чисел з констант', () => {
  it('pct: частка → відсотки (5%, 95%)', () => {
    expect(pct(OPTICS_ACCURACY_BONUS)).toBe('5%');
    expect(pct(HIT_CHANCE_CAP)).toBe('95%');
  });

  it('п29.9: важка броня — броня і −AP, з поточними AP — «(AP 10 → 8)»; легка — +HP і +AP', () => {
    expect(armorEffect()).toBe('+1 броні (−1 від кожного влучання); −2 AP');
    expect(armorEffect(10)).toBe('+1 броні (−1 від кожного влучання); −2 AP (AP 10 → ' + (10 - HEAVY_ARMOR_AP_PENALTY) + ')');
    expect(lightArmorEffect()).toBe('+1 макс. HP, +2 AP');
    expect(lightArmorEffect(10)).toBe('+1 макс. HP, +2 AP (AP 10 → 12)');
    // п29.10 (ADR-0244): протокол — обидва види
    expect(armorProjectEffect()).toBe('Відкриває «Важку броню» (−1 від кожного влучання, −2 AP) і «Легку броню» (+1 макс. HP, +2 AP)');
    // 283 (а): «AP X → Y» — від AP без броні: у легкій максимум уже +2, у важкій — −2
    expect(bareMaxAp({ maxAp: 12 }, { armor: false, light: true })).toBe(10);
    expect(bareMaxAp({ maxAp: 8 }, { armor: true })).toBe(10);
    expect(bareMaxAp({ maxAp: 10 })).toBe(10);
  });

  it('п29.9: шашка, глушник і протокол глушника — числа з combat.ts', () => {
    expect(itemEffect('smoke')).toBe('Хмара хрестом на 3 ходи закриває огляд обом сторонам; одна на бій');
    expect(itemEffect('jammer')).toBe('Голем і трутні в радіусі 3 пропускають хід; один на бій');
    expect(itemEffect('skylark')).toBe(
      '3 AP, до 10 клітинок: зависає над клітинкою й 2 ходи відкриває туман у радіусі 4 (стіни й дим закривають); один на бій'
    );
    // ADR-0368 п. 47
    expect(itemEffect('mole')).toBe(
      '4 AP, до 6 клітинок: міна на клітинці; вибух хрестом, пошкодження 3–5, під ворогом, що став на неї; уражає і своїх; один на бій'
    );
    expect(itemEffect('light-armor', soldier(10, 0.6))).toBe(lightArmorEffect(10));
    // п29.10 (283 (а)): з екіпіруванням — від AP без броні: у легкій (maxAp 12) важка — «AP 10 → 8»
    const light = { ...soldier(10, 0.6), maxAp: 12 };
    expect(itemEffect('armor', light, { armor: false, optics: false, medkit: false, grenade: false, light: true })).toBe(armorEffect(10));
    expect(projectEffect('jammer')).toBe('Відкриває «Глушник» у «Кузні»');
    expect(plainProjectEffect('jammer')).toBe('Відкриває «Глушник» у «Кузні»');
  });

  it('оптика: +5% точності з капом; з поточною — «(60% → 65%)», на капі — 95%', () => {
    expect(opticsEffect()).toBe('+5% точності (кап ' + pct(HIT_CHANCE_CAP) + ')');
    expect(opticsEffect(0.6)).toBe('+5% точності (60% → 65%) (кап 95%)');
    expect(opticsEffect(0.93)).toBe('+5% точності (93% → 95%) (кап 95%)'); // клемується капом
  });

  it('гель: +N HP (M AP), по одній на місію — числа з combat.ts', () => {
    expect(medkitEffect()).toBe('лікує +' + HEAL_AMOUNT + ' HP (' + HEAL_AP_COST + ' AP), по одній на місію');
  });

  it('граната: пошкодження 3–5, дальність, зона хреста, уражає і своїх, AP — числа з combat.ts', () => {
    expect(grenadeEffect()).toContain('пошкодження ' + GRENADE_DAMAGE[0] + '–' + GRENADE_DAMAGE[1]);
    expect(grenadeEffect()).toContain('дальність ' + GRENADE_RANGE);
    expect(grenadeEffect()).toContain('зона хреста');
    expect(grenadeEffect()).toContain('уражає і своїх');
    expect(grenadeEffect()).toContain(GRENADE_AP_COST + ' AP');
    expect(grenadeEffect()).toContain('по одній на місію');
  });

  it('розширення лабораторії: слоти з констант research.ts (2 → 3)', () => {
    expect(labSlotsEffect()).toBe('+1 слот лабораторії техномагії (' + BASE_LAB_SLOTS + ' → ' + MAX_LAB_SLOTS + ')');
  });

  it('гарматний модуль: +N пошкодження за раунд — з intercept.ts', () => {
    expect(gunModuleEffect()).toBe('+' + GUN_MODULE_DAMAGE + ' пошкодження за раунд повітряного бою');
  });
});

describe('effects: диспетчери каталогів', () => {
  it('projectEffect: ефект для КОЖНОГО протоколу каталогу (критерій 1)', () => {
    for (const def of PROJECTS) {
      expect(projectEffect(def.id, soldier(10, 0.6))).not.toBe('');
    }
    expect(projectEffect('armor', soldier(10, 0.6))).toBe(armorProjectEffect());
    expect(projectEffect('optics', soldier(10, 0.6))).toBe(opticsEffect(0.6));
    expect(projectEffect('medkit')).toBe(medkitEffect());
    expect(projectEffect('grenade')).toBe(grenadeEffect());
    expect(projectEffect('lab-extension')).toBe(labSlotsEffect());
    expect(projectEffect('gun-module')).toBe(gunModuleEffect());
  });

  it('itemEffect: ефект для КОЖНОГО предмета цеху (критерій 1)', () => {
    for (const id of ITEM_IDS) {
      expect(itemEffect(id, soldier(10, 0.6))).not.toBe('');
    }
    expect(itemEffect('armor')).toBe(armorEffect(undefined));
    expect(itemEffect('armor', soldier(10, 0.6))).toBe(armorEffect(10));
  });
});

describe('п22.4: ефект «Тактичної мережі» (рішення власника «Як у кандидатах»)', () => {
  it('I — «Загін — 4 бійці замість 3», II — «Загін — 5 бійців замість 4»; однаково в обох текстах картки', () => {
    expect(squadProjectEffect('tac-net-1')).toBe('Загін — 4 бійці замість 3');
    expect(squadProjectEffect('tac-net-2')).toBe('Загін — 5 бійців замість 4');
    expect(plainProjectEffect('tac-net-2')).toBe('Загін — 5 бійців замість 4');
    expect(projectEffect('tac-net-1')).toBe('Загін — 4 бійці замість 3');
  });
});

describe('T.39: plainProjectEffect — текст картки протоколу в панелі «Дослідження»', () => {
  it('броня/око: два види броні (п29.9) / «… % замість … %» від солдата; числа з констант', () => {
    expect(plainProjectEffect('armor', soldier(10, 0.6))).toBe('Важка броня: −1 від кожного влучання і −2 AP; легка: +1 макс. HP і +2 AP');
    expect(plainProjectEffect('optics', soldier(10, 0.6))).toBe(
      'Точність оперативника з оком — ' + Math.round(Math.min(HIT_CHANCE_CAP, 0.6 + OPTICS_ACCURACY_BONUS) * 100) + ' % замість 60 %'
    );
  });

  it('стеля точності ока: оперативник із 93 % -> 95 % (кап HIT_CHANCE_CAP)', () => {
    expect(plainProjectEffect('optics', soldier(10, 0.93))).toBe(
      'Точність оперативника з оком — ' + Math.round(HIT_CHANCE_CAP * 100) + ' % замість ' + Math.round(0.93 * 100) + ' %'
    );
  });

  it('без солдата — без порівняння («замість» немає)', () => {
    expect(plainProjectEffect('optics')).not.toContain('замість');
  });

  it('гель/граната/лаб/модуль — тексти за планом, числа з констант', () => {
    expect(plainProjectEffect('medkit')).toBe('Лікує ' + HEAL_AMOUNT + ' HP за ' + HEAL_AP_COST + ' AP; одна штука на місію');
    expect(plainProjectEffect('grenade')).toBe(
      'Пошкодження ' + GRENADE_DAMAGE[0] + '–' + GRENADE_DAMAGE[1] + ' у зоні хреста, дальність ' + GRENADE_RANGE + '; зачіпає і своїх'
    );
    expect(plainProjectEffect('lab-extension')).toBe('Три протоколи в роботі одночасно замість двох'); // NUM_NOM[MAX_LAB_SLOTS]/NUM_GEN[BASE_LAB_SLOTS]
    expect(plainProjectEffect('gun-module')).toBe('Перехоплювач завдає на ' + GUN_MODULE_DAMAGE + ' пошкодження більше за раунд');
  });
});

describe('п18.2 (ADR-0154, рішення власника «А. Повні»): ефекти ключових протоколів і заряду', () => {
  it('тексти дослівно; обидві функції ефекту протоколу — однаково', () => {
    const want = {
      'rift-anatomy': 'Відкриває «Пробивний заряд» у «Кузні»',
      'gate-bearing': 'Радар вузла — 6 клітинок замість 4 (з бонусом «Шпилів» — 7 замість 5, покровитель — 8 замість 6)',
      'gate-key': 'Відкриває «Браму Розриву» і дві турелі бази',
    } as const;
    for (const [id, text] of Object.entries(want) as [keyof typeof want, string][]) {
      expect(projectEffect(id)).toBe(text);
      expect(plainProjectEffect(id)).toBe(text);
    }
    expect(itemEffect('breach-charge')).toBe('Атака по броньованій цілі — без броні (один раз)');
  });
});

describe('п22.5 (ADR-0187): ефекти витратників казана', () => {
  it('«Стимулятор» і «Щит» — тексти з констант ядра', () => {
    expect(itemEffect('stim')).toBe('Дія без AP: +' + STIM_AP_BONUS + ' AP цього ходу; один на бій');
    expect(itemEffect('shield')).toBe('Сам поглинає перше влучання будь-якої шкоди; один на бій');
  });
});

// п29.8 (ADR-0242): «Грім», «Гейзер», протокол і модулі — тексти з констант ядра (показ — п29.10)
describe('п29.8: ефекти нової зброї й модулів', () => {
  it('«Грім» — снаряд по площі й постріл «Гарта»; «Гейзер» — струмінь і той самий постріл; протокол і модулі', async () => {
    const { weaponEffect, weaponModsEffect } = await import('./effects');
    const { WEAPONS, SCOPE_ACCURACY, BARREL_RANGE, BARREL_JET_RANGE } = await import('../core/weapons');
    const l = WEAPONS.launcher.launcher!;
    expect(weaponEffect('launcher')).toBe(
      'Снаряд по площі (хрест): шкода ' +
        GRENADE_DAMAGE[0] +
        '–' +
        GRENADE_DAMAGE[1] +
        ' усім, і своїм; дальність ' +
        l.range +
        ', ' +
        l.apCost +
        ' AP, ' +
        l.ammo +
        ' на бій; постріл — як «Гарт»'
    );
    expect(projectEffect('jet')).toBe(
      'Струмінь 3 кл. по лінії: шкода 4–7 усім, і своїм; броня — мінус; ' + WEAPONS.jet.jet!.apCost + ' AP; постріл — як «Гарт»'
    );
    expect(projectEffect('weapon-mods')).toBe(weaponModsEffect());
    expect(itemEffect('scope')).toBe('+' + String(SCOPE_ACCURACY).replace('.', ',') + ' точності пострілу');
    expect(itemEffect('mag')).toBe('+1 куля черги «Граду» чи +1 снаряд «Грому»');
    expect(itemEffect('long-barrel')).toBe('+' + BARREL_RANGE + ' дальності; «Гейзеру» — лише струмінь +' + BARREL_JET_RANGE + ' клітинка');
  });
});
