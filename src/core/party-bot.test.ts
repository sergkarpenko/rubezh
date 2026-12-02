// src/core/party-bot.test.ts
// П8.5: тести бот-гравця наскрізного циклу партії — оркестратор грає повні
// партії (тіки → перехоплення → місії → найм/лікування/ремонт).
// Детермінізм (ADR-0003): сід + пресет + політика = байт-у-байт той самий
// результат. Критерій П8.5.3: рантайм-виклики бота передають пресет партії —
// твердження на розбіжність траєкторій «легкий»/«норма» і на HP найнятих.
// Тяжкі симуляції (120+ сідів) — НЕ тут (позбавляємо CI): у юніт-тестах лише
// короткий детермінований смоук і поодинокі повні партії (~0.3 с); масовий
// прогін — scripts/sim-p8.5.ts, результати — docs/reports/ (критерій П8.5.1).

import { describe, expect, it } from 'vitest';
import { createParty } from './save';
import { fireSoldier, readySoldiers } from './squad';
import { hirePrice } from './economy';
import { createRegions } from './regions';
import type { ProjectId } from './research';
import { spend } from './economy';
import { advanceTime, missionTargets } from './geo';
import { BALANCED_POLICY, PASSIVE_POLICY } from './intercept-bot';
import {
  CAMPAIGN_POLICY,
  CAMPAIGN_SCIENTISTS,
  DEFAULT_PARTY_POLICY,
  SCIENCE_POLICY,
  TICKS_PER_DAY,
  partyBotHireStep,
  partyBotInterceptStep,
  partyBotMissionStep,
  partyBotScienceStep,
  partyBotGateStep,
  partyBotAssaultStep,
  PARTY_HORIZON_DAYS,
  simulateParty,
  type PartyBotPolicy,
} from './party-bot';

describe('П8.5: оркестратор — детермінізм (ADR-0003)', () => {
  it('повна партія: сід + пресет + політика = байт-у-байт той самий результат', () => {
    const a = simulateParty(42, 'норма');
    const b = simulateParty(42, 'норма');
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  }, 90_000); // issue #377: явний тайм-аут замість дефолтних 5000 мс (під покриттям повільніше); п29.2 (ADR-0236): сід 42 DEFAULT —
  // банкрутство на 53-й добі замість 30-ї (114 місій замість 53), дві партії під покриттям у CI перевищили 30 с (PR #611)

  it('короткий горизонт теж відтворюваний (10 діб, усі три пресети)', () => {
    for (const preset of ['легкий', 'норма', 'складний'] as const) {
      const a = simulateParty(7, preset, { maxDays: 10 });
      const b = simulateParty(7, preset, { maxDays: 10 });
      expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    }
  }, 30_000); // issue #377: явний тайм-аут замість дефолтних 5000 мс (під покриттям повільніше)
});

// П10.3: третій пресет «складний» — каркас у ядрі; числа затверджено П10.4
// тунінгом (×0.9/×0.9 за симуляціями 120 сідів, патерн П8.5/П8.6).
describe('П10.3: пресет «складний» у симуляціях', () => {
  it('три пресети на одному сіді дають різні траєкторії; тиск «складного» вищий за «норму»', () => {
    // п20.3 (ADR-0167): сід 7 → 8 — на сіді 7 гроші першої доби 674 / 745 / 662 («легкий» / «норма» / «складний»):
    // «легкий» бідніший за «норму» (його бій першої доби інший); скан сідів 1–40 — порядок грошей тримають 32 з 40.
    const легкий = simulateParty(8, 'легкий', { maxDays: 10 });
    const норма = simulateParty(8, 'норма', { maxDays: 10 });
    const складний = simulateParty(8, 'складний', { maxDays: 10 });
    // економіка ×0.9 (старт + дотація): «складний» бідніший з першої доби
    expect(складний.moneyByDay[0]).toBeLessThan(норма.moneyByDay[0]);
    expect(норма.moneyByDay[0]).toBeLessThan(легкий.moneyByDay[0]);
    // уся траєкторія (криві, місії, перехоплення) розходиться за трьома пресетами
    expect(JSON.stringify(складний)).not.toBe(JSON.stringify(норма));
    expect(JSON.stringify(норма)).not.toBe(JSON.stringify(легкий));
  }, 30_000); // п26.6: три партії по 10 діб під покриттям у CI — понад 5 с (PR #586)
});

describe('П8.5: критерій 3 — пресет у рантайм-викликах бота', () => {
  it('«легкий» і «норма» на одному сіді дають різні траєкторії', () => {
    // п20.3 (ADR-0167): сід 7 → 8 (як у тесті П10.3 вище).
    const легкий = simulateParty(8, 'легкий', { maxDays: 10 });
    const норма = simulateParty(8, 'норма', { maxDays: 10 });
    // Стартові кошти ×1.2 + дотація ×1.2 — «легкий» багатший з першої доби
    expect(легкий.moneyByDay[0]).toBeGreaterThan(норма.moneyByDay[0]);
    // Уся траєкторія (криві, місії, перехоплення) розходиться — пресет
    // досягає рантайму, а не лишився в createParty
    expect(JSON.stringify(легкий)).not.toBe(JSON.stringify(норма));
  });

  it('partyBotHireStep передає пресет у hireSoldier: HP новобранця ×1.2 на «легкому»', () => {
    const p = createParty(42, 'легкий');
    for (let i = 0; i < 4; i++) fireSoldier(p.roster, p.roster.soldiers[0].id); // лишаємо 2 боєготових
    expect(partyBotHireStep(p, DEFAULT_PARTY_POLICY)).toBe(1);
    expect(p.roster.soldiers[p.roster.soldiers.length - 1].maxHp).toBe(12); // 10 × 1.2

    const n = createParty(42, 'норма');
    for (let i = 0; i < 4; i++) fireSoldier(n.roster, n.roster.soldiers[0].id);
    expect(partyBotHireStep(n, DEFAULT_PARTY_POLICY)).toBe(1);
    expect(n.roster.soldiers[n.roster.soldiers.length - 1].maxHp).toBe(10); // 10 × 1.0
  });
});

describe('П8.5: оркестратор — повна партія (фіксовані сіди фіксують баланс)', () => {
  // п26.2 (ADR-0214, новий ШІ ворога): DEFAULT на сіді 42 банкрутує на 31-й добі (82 загиблих за 41 місію) —
  // сід 1 (скан 1–60 «норма»: на 30-й добі «триває» і поразка за загрозою — сіди 1, 6, 11, 12, 14, …).
  // п26.4 (ADR-0216: висадка за сідом, засідки, підкріплення з загрози 20): DEFAULT (без дозору й розвідки) на «нормі»
  // банкрутує на 148 сідах зі 150 (на `main` — 32 з 60); «легкий», скан 1–60: поразка за загрозою — сіди 1, 3, 11, 12, 13, …;
  // поява підкріплення на клітинці краю (аудит PR #584) — сід 1 банкрутує на 62-й, сід 11 — поразка на 63-й
  it('п18.3: межа 30-ї доби — без перемоги; горизонт 30 діб — «триває»', () => {
    expect(PARTY_HORIZON_DAYS).toBe(120);
    const r = simulateParty(11, 'легкий', { maxDays: 30 });
    expect(r.outcome).toBe('триває');
    expect(r.endDay).toBe(30);
    expect(r.ticks).toBe(30 * TICKS_PER_DAY);
  }, 30_000);

  it('п18.3 (ADR-0153 п. 13, 15): партія без перемоги закінчується поразкою за загрозою — сід 1 «легкий»', () => {
    const r = simulateParty(1, 'легкий');
    expect(r.outcome).toBe('поразка');
    expect(r.endDay).toBe(78); // доба настання (загроза 100); сід 42: п18.3 — 56-та, п18.4 — 44-та, п19.6 — 36-та, п23.2 — 49-та, п23.3 — 60-та, п25.5 — 49-та, п25.6 — 60-та; п26.2 — сід 1, 85-та; п26.4 — сід 11 «легкий», 63-тя; п26.6 — сід 1 «легкий», 69-та; п29.2 (рій і підривник) — 78-ма
    expect(r.ticks).toBe(3730); // п29.2: 77 діб і 34 тіки 78-ї; п26.6 — 3264 (68 діб і 0 тіків 69-ї, загроза 100 на межі доби); п26.4 — 3010, п26.2 — 4032
    expect(r.moneyByDay).toHaveLength(77);
    expect(r.readyByDay).toHaveLength(77);
    // П8.6/П14.8: числа лінії тунінгу (probe-перед-тестами, урок П8.5); WORLD_H 9
    // (фідбек П14.8) і симетрична лінія вогню (Т.18, ADR-0087) зсунули
    // траєкторії: залишок 2610, ваги рахунку (ветерани 50, гроші 0.25) → тотал 4203.
    // п16.2 (ADR-0147): прирости звань (+1 HP, +0,03 точності) зменшили втрати
    // (30 → 22) і найм (29 → 21): залишок 3410, тотал 4403; баланс — probe п16.5.
    // п16.3 (ADR-0147 п. 3, 12): дії ролей бота — втрати 22 → 20, найм 21 → 18,
    // залишок 3710, ветеранів 4, тотал 4428.
    // п17.2 (ADR-0149): нові типи ворогів з 6-ї доби (ШІ демона до п17.3) — місій 24 → 31,
    // поразок 2 → 9, втрати 20 → 46, найм 18 → 44, залишок 1110, тотал 3778; баланс — probe п17.6.
    // п17.3 (ADR-0149 п. 13): ШІ за типом — місій 31 → 28, поразок 9 → 7, втрати 46 → 37,
    // поранених 23 → 25, найм 44 → 36, залишок 1740, тотал 3835.
    // п17.4 (ADR-0151): живі юніти закривають огляд і вогонь — місій 28 → 23, поразок 7 → 1,
    // втрати 37 → 15, поранених 25 → 22, найм 36 → 13, залишок 4210, ветеранів 4, тотал 4553.
    // п18.3 (ADR-0153 п. 13–15): склад ворогів за загрозою і партія до поразки (56 діб замість 30) —
    // місій 23 → 58, поразок 1 → 10, втрати 15 → 57, поранених 22 → 48, найм 13 → 54, залишок 5385,
    // ветеранів 3, тотал 8696; бот без політики кампанії (п18.6 — CAMPAIGN_POLICY, ADR-0158).
    // п18.4 (ADR-0156): три штурми бази (один програно: +10 загрози, −30 % кредитів) — поразка на 44-й добі:
    // місій 58 → 40, поразок 10 → 6, втрати 57 → 41, поранених 48 → 38, найм 54 → 40, залишок 3210, тотал 6153.
    // п19.2 (ADR-0159 п. 11–12): відльоти без бою знижують довіру регіонів — дотація менша, залишок 2819, тотал 6055;
    // траєкторія місій і боїв — та сама.
    // п19.6 (ADR-0164): повітряний бій бота — до кінця, поки час стоїть; до п19.6 перехоплювач застрягав у «бою»
    // з 3-ї доби (бот вигравав місію на зонді, з яким той бився) — збито 0 → 16, місій 40 → 26, поразок 6 → 4,
    // втрати 41 → 34, поранених 38 → 24, найм 40 → 31, програно штурмів 1 → 2 — поразка на 36-й добі, тотал 5560.
    // п20.2 (ADR-0165, ADR-0166): укриття і низькі перешкоди в боях місій (бот укриття ще не шукає, п20.3) —
    // поранених 24 → 28, залишок 2179, тотал 5595; місії, втрати й штурми ті самі.
    // п20.3 (ADR-0167): ШІ ворогів і бот загону шукають укриття — місій 26 → 27, поразок 4 → 5, втрати 34 → 38,
    // поранених 28 → 24, найм 31 → 36, ветеранів 3 → 4, залишок 1895, тотал 5574; поразка — та сама 36-та доба.
    // п22.2 (ADR-0183): гілки «Сержанта» й «Ветерана» в бота — місій 27 → 26, поразок 5 → 4, втрати 38 → 36,
    // найм 36 → 35, ветеранів 4 → 5, залишок 1944, тотал 5636; поразка — та сама 36-та доба.
    // п22.6 (ADR-0188): виводки й чемпіони — втрати 36 → 37, поранених 24 → 20, ветеранів 5 → 4, залишок 2046, тотал 5612;
    // місії, штурми й доба поразки ті самі.
    // п23.2 (ADR-0193): сенсор ангара і бонуси довіри (радар 5, найм 80, «Кузня» дешевша й швидша) — більше виявлених
    // зондів: погонь 19 → 38, збито 16 → 26, місій 26 → 62, перемог 22 → 47, поразок 4 → 15, втрати 37 → 81, поранених
    // 20 → 51, найм 35 → 78, програно штурмів 2 → 3, залишок 2592, тотал 10448; поразка — на 49-й добі замість 36-ї.
    // п23.3 (ADR-0194): мапи місій за районом — погонь 38 → 48, збито 26 → 34, місій 62 → 108, перемог 47 → 59, поразок
    // 15 → 49, втрати 81 → 197, поранених 51 → 62, найм 78 → 192, програно штурмів 3 → 2, ветеранів 3 → 1, залишок 121,
    // тотал 12330; поразка — на 60-й добі замість 49-ї.
    // п25.5 (ADR-0211): мапа штурму за планом бази (бот ще не будує постів — п25.6) — програно штурмів 2 → 3:
    // поразка на 49-й добі замість 60-ї; погонь 48 → 38, збито 34 → 26, місій 108 → 63, перемог 59 → 47, поразок
    // 49 → 16, втрати 197 → 89, поранених 62 → 50, найм 192 → 86, ветеранів 1 → 3, залишок 2335, тотал 10384.
    // п25.6 (ADR-0212): «Авто» у штурмі тримає позицію в дозорі — програно штурмів 3 → 2: поразка на 60-й добі замість
    // 49-ї; погонь 38 → 48, збито 26 → 34, місій 63 → 108, перемог 47 → 59, поразок 16 → 49, втрати 89 → 195, поранених
    // 50 → 59, найм 86 → 190, ветеранів 3 → 1, залишок 115, тотал 12329.
    // п26.2 (ADR-0214): новий ШІ ворога (не лізе під дозор, фланг, відступ пораненим) — сід 42 DEFAULT банкрутує на 31-й
    // добі; сід 1: поразка на 85-й, погонь 91, збито 64, місій 188, перемог 107, поразок 81, втрати 332, поранених 112,
    // найм 329, ветеранів 3, залишок 256, тотал 22664, програно штурмів 1.
    // п26.4 (ADR-0216): ситуації бою — DEFAULT на «нормі» банкрутує (сід 1 — 13-та доба); сід 11 «легкий»: поразка на 63-й,
    // погонь 48, збито 34, місій 101, перемог 46, поразок 55, втрати 186, поранених 58, найм 181, ветеранів 1, залишок 15,
    // тотал 10354, програно штурмів 0.
    // п26.6 (ADR-0218): фланг ворога лише з укриття на «легкому» й «нормі» — сід 11 «легкий» банкрутує (скан 1–40
    // «легкого»: поразка за загрозою — 13 сідів, 1, 4, 5, 10, 12, 18, 21, …); сід 1: поразка на 69-й, погонь 56, збито 38,
    // місій 127, перемог 63, поразок 64, втрати 206, поранених 86, найм 204, ветеранів 4, залишок 1138, тотал 13735,
    // програно штурмів 1.
    // п29.2 (ADR-0236): рій і підривник — поразка на 78-й, погонь 62, збито 44, місій 116, перемог 73, поразок 43, втрати 144,
    // поранених 104, найм 151, ветеранів 13, залишок 10097, тотал 18524, програно штурмів 0.
    expect(r.score).toEqual({ probesShotDown: 44, missionsWon: 73, veteransAlive: 13, moneyLeft: 10097, total: 18524 });
    expect([r.launches, r.shotDown]).toEqual([62, 44]);
    expect(r.missionsLaunched).toBe(116);
    expect(r.missionsWon).toBe(73);
    expect(r.missionsLost).toBe(43);
    expect(r.soldiersLost).toBe(144);
    expect(r.soldiersWounded).toBe(104);
    expect(r.hiredTotal).toBe(151);
    expect(r.hireSpent).toBe(151 * hirePrice('легкий', createRegions())); // п23.2: ціна з бонусом «Нетрі»
    expect(r.assaults).toBe(3);
    expect(r.assaultsLost).toBe(0); // п29.2 (ADR-0236): 1 → 0
    expect(r.gateAttempts).toBe(0); // DEFAULT «Ключа брами» не досліджує (CAMPAIGN_POLICY — п18.6)
  }, 30_000); // п26.2: сід 1 — партія на 80 діб, під покриттям у CI довше 5 с

  // Т.22 (ADR-0089): чинний бот не банкрутує — останній загін без грошей на найм
  // у бій не йде, ремонт без боєготових чекає (сід 16, банкрутний до Т.22, тепер
  // виграє). Банкрутство лишається досяжним для політики, що не наймає і
  // витрачає на науку: загін гине, а гроші на найм ідуть техномантам (probe).
  // п26.4 (ADR-0216): DEFAULT на «нормі» банкрутує на 148 сідах зі 150 (і на сіді 16): засідки й підкріплення
  // б'ють загін без дозору; розвідка й дозор бота партії — п26.6. Запобіжник Т.22 — на «легкому»: сід 3 — поразка
  // за загрозою на 66-й (скан 1–60 «легкого»: поразка — 17 сідів, 1, 3, 11, 12, 13, 21, 23, …; решта — банкрутства).
  it('чинний бот на «легкому» сіді 4 не банкрутує (п18.3: до поразки за загрозою; п26.4 — на «нормі» банкрутує)', () => {
    const r = simulateParty(4, 'легкий');
    expect(r.outcome).toBe('поразка');
    expect(r.endDay).toBe(81); // п29.2 (ADR-0236, рій і підривник) — 81-ша; п26.6 (ADR-0218) — сід 4, 62-га; п26.4 — сід 3, 66-та // п25.5 (ADR-0211): мапа штурму за планом бази — 63-тя → 81-ша; п25.6 (ADR-0212) — 63-тя; п26.2 (ADR-0214) — 86-та
    // п16.2 (ADR-0147): прирости звань — 42 → 41 місія, 50 → 45 загиблих;
    // п16.3: дії ролей — 41 → 39 місій, 35 → 32 виграних, 45 → 39 загиблих;
    // п17.2 (ADR-0149): нові типи ворогів — 39 → 40 місій, 39 → 52 загиблих.
    // п17.3 (ШІ за типом): 40 → 50 місій, перемог 32 → 37, загиблих 52 → 66.
    // п17.4 (туман із блокуванням): 50 → 48 місій, перемог 37 → 40, загиблих 66 → 46.
    // п18.3 (склад за загрозою, партія до 64-ї доби): 48 → 88 місій, перемог 40 → 75, загиблих 46 → 82.
    // п18.4 (штурми бази, два програно — поразка на 55-й добі): 88 → 81 місія, перемог 75 → 69, загиблих 82 → 83.
    // п19.6 (бій перехоплювача до кінця — збиті зонди дають місії на місці падіння): 81 → 92 місії, загиблих 83 → 117.
    // п20.2 (укриття і низькі перешкоди, ADR-0166): поразка на 61-й, 92 → 81 місія, перемог 69 → 74, загиблих 117 → 54,
    // програно штурмів 2 → 1.
    // п20.3 (ШІ ворогів і бот загону з укриттям, ADR-0167): поразка на 55-й, 81 → 79 місій, перемог 74 → 69, загиблих 54 → 69,
    // програно штурмів 1 → 2.
    // п22.2 (гілки «Сержанта» й «Ветерана» в бота, ADR-0183): 79 → 70 місій, перемог 69, загиблих 69 → 35.
    // п22.6 (виводки й чемпіони, ADR-0188): 70 → 97 місій, перемог 69, загиблих 35 → 125.
    // п23.2 (сенсор ангара і бонуси довіри, ADR-0193): поразка на 81-й, 97 → 149 місій, перемог 69 → 105, загиблих 125 → 192,
    // програно штурмів 2 → 1.
    // п23.3 (мапи місій за районом, ADR-0194): поразка на 63-й, 149 → 98 місій, перемог 105 → 84, загиблих 192 → 96,
    // програно штурмів 1 → 3.
    // п25.5 (мапа штурму за планом бази, ADR-0211): поразка на 81-й, 98 → 132 місії, перемог 84 → 105, загиблих 96 → 149,
    // програно штурмів 3 → 1.
    // п25.6 («Авто» у штурмі тримає позицію в дозорі, ADR-0212): поразка на 63-й, 132 → 98 місій, перемог 105 → 84,
    // загиблих 149 → 96, програно штурмів 1 → 3.
    // п26.2 (новий ШІ ворога, ADR-0214): поразка на 86-й, 98 → 162 місії, перемог 84 → 112, загиблих 96 → 226,
    // програно штурмів 3 → 0.
    // п26.4 (ситуації бою, ADR-0216): сід 3 «легкий» — поразка на 66-й, 111 місій, перемог 58, загиблих 153, програно штурмів 1.
    // п26.6 (фланг лише з укриття на «легкому» й «нормі», ADR-0218): сід 3 банкрутує; сід 4 «легкий» — поразка на 62-й,
    // 121 місія, перемог 52, загиблих 186, програно штурмів 1.
    // п29.2 (рій і підривник, ADR-0236): поразка на 81-й, 121 → 144 місії, перемог 52 → 72, загиблих 186 → 199, програно штурмів 0.
    expect(r.missionsLaunched).toBe(144);
    expect(r.missionsWon).toBe(72);
    expect(r.soldiersLost).toBe(199);
    expect(r.assaults).toBe(3);
    expect(r.assaultsLost).toBe(0);
    // Т.278 (259 (б)): партія на 62 доби — ≈ 9 с без покриття, ≈ 16 с під покриттям у сесії; у CI `test` під покриттям
    // поруч з іншими файлами на двох ядрах перевищувала 30 с (PR #591) — перезапуск джоби був зеленим
  }, 90_000);

  // п17.4 (туман із блокуванням): сід 26 тепер виграє; банкрутний сід — 44 (скан сідів 1–120).
  // п20.2 (укриття і низькі перешкоди, ADR-0166): SCIENCE_POLICY без найму не банкрутує на жодному сіді 1–400
  // («норма» і «складний», 40 діб) — загін виживає довше, дотація накопичується; політика з повним штатом
  // вчених без найму — банкрутує (скан 1–120: сіди 2, 8, 9, 11, …), сід 2.
  // п23.2 (ADR-0193): сенсор і бонуси — банкрутні сіди скану 1–60: 1, 2, 3, 8, 15, 17; першим — сід 1
  // п23.3 (ADR-0194): мапи районів — банкрутні сіди скану 1–20: 2, 3, 8, 9, 15, 16, 20; першим — сід 2
  it('банкрутство (ADR-0021): наука без найму, сід 2 «норма» — боєготових немає і грошей немає', () => {
    const r = simulateParty(2, 'норма', {
      policy: {
        ...SCIENCE_POLICY,
        name: 'sci-heavy-no-hire',
        hireUpTo: 0,
        scientistsUpTo: 8,
        projects: ['medkit', 'optics', 'armor', 'gun-module', 'grenade', 'lab-extension'],
        fireScientistsWhenDone: false,
      },
    });
    expect(r.outcome).toBe('банкрутство');
    expect(r.endDay).toBe(2); // п20.3 (ШІ з укриттям, ADR-0167): 12 → 9 (сід 2); п23.2 — сід 1, 13-та; п23.3 — сід 2, 12-та; п26.4 (ADR-0216) — 6-та; п26.6 (ADR-0218) — 2-га
    expect(r.ticks).toBe(49); // п26.4: 528 → 256; п26.6: 256 → 49
    expect(r.soldiersLost).toBe(5); // п26.6: 6 → 5
    expect(r.moneyByDay.length).toBeLessThan(30); // обірвана крива — доба 12 незавершена
  });

  it('смоук: 4 доби × 2 сіди × 2 пресети — без винятків, криви заповнені', () => {
    for (const seed of [1, 42]) {
      for (const preset of ['легкий', 'норма'] as const) {
        const r = simulateParty(seed, preset, { maxDays: 4 });
        expect(r.outcome).toBe('триває');
        expect(r.ticks).toBe(4 * TICKS_PER_DAY);
        expect(r.moneyByDay).toHaveLength(4);
        expect(r.readyByDay).toHaveLength(4);
        expect(r.missionsWon + r.missionsLost + r.missionsEvacuated).toBe(r.missionsLaunched);
        // П11.8: ціна найму за пресетом (hirePrice): «легкий» 120, «норма» 100; п23.2: за 4 доби довіра «Нетрі» ≥ 75 —
        // ціна з бонусом (96 / 80)
        expect(r.hireSpent).toBe(r.hiredTotal * hirePrice(preset, createRegions()));
      }
    }
  });
});

describe('П8.5: політика бот-гравця — детерміновані рішення за станом', () => {
  it('пасивне перехоплення: запусків немає', () => {
    const policy = { ...DEFAULT_PARTY_POLICY, name: 'passive-test', intercept: PASSIVE_POLICY };
    const r = simulateParty(42, 'норма', { policy, maxDays: 5 });
    expect(r.launches).toBe(0);
    expect(r.engagements).toBe(0);
    expect(r.shotDown).toBe(0);
  });

  it('місії вимкнені: жодної місії', () => {
    const policy = { ...DEFAULT_PARTY_POLICY, name: 'no-missions', missions: false };
    const r = simulateParty(42, 'норма', { policy, maxDays: 5 });
    expect(r.missionsLaunched).toBe(0);
  });

  it('політика «не наймати» (hireUpTo 0) не наймає', () => {
    const policy = { ...DEFAULT_PARTY_POLICY, name: 'no-hire', hireUpTo: 0 };
    const r = simulateParty(42, 'норма', { policy, maxDays: 5 });
    expect(r.hiredTotal).toBe(0);
    expect(r.hireSpent).toBe(0);
  });
});

// Т.22 (ADR-0089, рішення власника за звітом Т.20): два дефекти політики, з
// яких складались усі банкрутства бота.
describe('Т.22: запобіжник останнього загону і ремонт без боєготових', () => {
  // Партія з ціллю місії: тіки геосцени до першого приземленого зонда.
  function partyWithTarget(): ReturnType<typeof createParty> {
    const p = createParty(42, 'норма');
    for (let t = 0; t < 30 * TICKS_PER_DAY && missionTargets(p.geo).length === 0; t++) advanceTime(p.geo, 1);
    expect(missionTargets(p.geo).length).toBeGreaterThan(0);
    while (readySoldiers(p.roster).length > 3) fireSoldier(p.roster, p.roster.soldiers[0].id);
    return p;
  }

  it('останній боєготовий загін без грошей на найм у бій не йде', () => {
    const p = partyWithTarget();
    spend(p.econ, p.econ.money - 79); // 79 < ціни найму 80 (100 × 0,8 — бонус «Нетрі», п23.2)
    const before = JSON.stringify(p);
    expect(partyBotMissionStep(p, DEFAULT_PARTY_POLICY).launched).toBe(false);
    expect(JSON.stringify(p)).toBe(before); // крок нічого не змінив
  });

  it('із грошима рівно на найм той самий загін іде в бій', () => {
    const p = partyWithTarget();
    spend(p.econ, p.econ.money - 100);
    expect(partyBotMissionStep(p, DEFAULT_PARTY_POLICY).launched).toBe(true);
  });

  it('п18.2 (ADR-0153 п. 9): трофеї — лише за перемогу, по одному за кожного ворога місії', () => {
    const p = partyWithTarget();
    const info = partyBotMissionStep(p, DEFAULT_PARTY_POLICY);
    expect(info.outcome).toBe('перемога'); // сід 42, перша ціль
    const total = Object.values(p.research.trophies).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(2); // звичайна місія — 2 або 3 вороги, усі загинули
    expect(p.research.log.filter((e) => e.type === 'trophies')).toHaveLength(1);
  });

  it('п18.2 (аудит PR #513): ключовий протокол у політиці без трофеїв — пропуск, а не помилка', () => {
    const p = createParty(42, 'норма');
    p.econ.money = 10_000; // кредитів на старт будь-якого протоколу з резервом
    expect(() => partyBotScienceStep(p, { ...SCIENCE_POLICY, projects: ['rift-anatomy', 'armor'] })).not.toThrow();
    expect(p.research.active.map((a) => a.id)).toEqual(['armor']);
  });

  it('без грошей, але з четвертим боєготовим місія запускається', () => {
    const p = createParty(42, 'норма');
    for (let t = 0; t < 30 * TICKS_PER_DAY && missionTargets(p.geo).length === 0; t++) advanceTime(p.geo, 1);
    while (readySoldiers(p.roster).length > 4) fireSoldier(p.roster, p.roster.soldiers[0].id);
    spend(p.econ, p.econ.money);
    expect(partyBotMissionStep(p, DEFAULT_PARTY_POLICY).launched).toBe(true);
  });

  it('пошкоджений перехоплювач без боєготових не ремонтується; з одним боєготовим — ремонтується', () => {
    const p = createParty(42, 'норма');
    p.intercept.fighters[0].hp = 1;
    const money = p.econ.money;
    const all = p.roster.soldiers.map((s) => s.id);
    for (const id of all) p.roster.hospital[id] = 10; // боєготових немає
    partyBotInterceptStep(p, BALANCED_POLICY);
    expect(p.econ.money).toBe(money);
    expect(p.intercept.fighters[0].status).toBe('на базі');
    expect(p.intercept.fighters[0].repairTicksLeft).toBeUndefined();

    delete p.roster.hospital[all[0]];
    partyBotInterceptStep(p, BALANCED_POLICY);
    expect(p.econ.money).toBe(money - 50);
    expect(p.intercept.fighters[0].repairTicksLeft).toBeGreaterThan(0);
  });
});

// П11.8 (Фаза 11, ADR-0058): політика науки у бот-гравці — найм вчених,
// порядок проєктів, замовлення цеху, екіпірування. Критерій П11.8.2: партії
// без науки байт-у-байт незмінні (патерн ізоляції П11.2/П11.4) — наука

describe('П11.8: політика науки — ізоляція (критерій 2)', () => {
  it('без науки — той самий результат, що й DEFAULT (усі поля науки вимкнені)', () => {
    const zeroed = { ...DEFAULT_PARTY_POLICY, name: 'zero-science' };
    const a = simulateParty(42, 'норма');
    const b = simulateParty(42, 'норма', { policy: zeroed });
    // розбіжність лише в імені політики — траєкторія байт-у-байт та сама
    expect(JSON.stringify(b)).toBe(JSON.stringify({ ...a, policy: 'zero-science' }));
  }, 90_000); // issue #377: явний тайм-аут; п29.2 (ADR-0236): сід 42 — 53 доби замість 30, у CI під покриттям понад 30 с (PR #611)

  it('метрики науки нульові без науки; крива штату — нулі (партія не помічає науки)', () => {
    const r = simulateParty(42, 'норма');
    expect(r.scientistsHired).toBe(0);
    expect(r.scientistsFired).toBe(0);
    expect(r.salaryShortfallDays).toBe(0);
    expect(r.salarySpent).toBe(0);
    expect(r.projectSpent).toBe(0);
    expect(r.workshopSpent).toBe(0);
    expect(r.projectsCompleted).toBe(0);
    expect(r.completedProjects).toEqual([]);
    expect(r.workshopProduced).toBe(0);
    expect(r.equippedItems).toBe(0);
    expect(r.scientistsByDay.every((n) => n === 0)).toBe(true);
    // золоті числа сіда 42 пинить тест вище (score 4053 при WORLD_H 9) — траєкторія
    // геосцени/бою не змінена додаванням науки в оркестратор
  }, 30_000); // п26.4 (ADR-0216): партія DEFAULT сіду 42 довша — під покриттям у CI ≈ 6,5 с
});

describe('П11.8: політика науки — повний флоу (фіксовані сіди фіксують баланс)', () => {
  // WORLD_H 9 (фідбек П14.8) зсунув траєкторії: на сіді 42 наука тепер
  // банкрутує — переможний сід флоу науки перемірено probe-сканом (урок П8.5):
  // сід 49 дає той самий візерунок (вчені, проєкти, цех, екіпірування).
  // Т.28 (ADR-0091): політика — два техноманти, лише протокол броні, потім штат
  // звільнено; броня загиблих повертається на склад — числа перемірено.
  // п26.4 (ADR-0216, ситуації бою): сід 49 банкрутує на 44-й; скан 1–60 «норма» SCIENCE_POLICY — поразка за загрозою на сідах
  // 6, 17, 24, 33, 36, 37, 38 (решта — банкрутства); сід 6 (87-ма доба) — той самий візерунок (два техноманти, протокол броні, штат звільнено)
  // п26.6 (ADR-0218, фланг лише з укриття на «нормі»): скан 1–40 — поразка за загрозою на сідах 24, 36, 38; сід 24 (85-та) —
  // той самий візерунок
  it('SCIENCE_POLICY: сід 24 «норма» — вчені, проєкти, цех, екіпірування; байт-у-байт', () => {
    const a = simulateParty(24, 'норма', { policy: SCIENCE_POLICY });
    const b = simulateParty(24, 'норма', { policy: SCIENCE_POLICY });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(a.outcome).toBe('поразка'); // п18.3: до поразки за загрозою — 72-га доба; п20.3 (ШІ з укриттям) — 58-ма; п22.2 (гілки) — 63-тя; п22.6 (виводки) — 58-ма
    expect(a.endDay).toBe(99); // п29.2 (рій і підривник, ADR-0236) — 99-та; п23.2 (сенсор і бонуси довіри) — 76-та; п23.3 (мапи районів) — 93-тя; п25.5 (мапа штурму за планом) — 86-та; п26.2 (ШІ ворога) — 86-та; п26.4 — сід 6, 87-ма; п26.6 — сід 24, 85-та
    expect(a.scientistsHired).toBe(2);
    expect(a.completedProjects).toEqual(['armor']);
    expect(a.workshopProduced).toBe(9); // п29.2: 9; п17.4: 7 → 8; п18.3: 7; п20.3: 10; п22.2: 9; п22.6: 10; п23.2: 9; п23.3: 8; п25.6: 9; п26.2: 10; п26.4 (сід 6): 12; п26.6 (сід 24): 10
    // броня загиблих повертається на склад і йде наступним; п16.2 (ADR-0147): менше загиблих — 41 → 32; п16.3 (ролі) — 28;
    // п17.2 (ADR-0149): нові типи ворогів — більше загиблих, броня йде наступним частіше — 50; п17.3 (ШІ за типом) — 57;
    // п17.4 (туман із блокуванням, ADR-0151) — менше загиблих — 26; п18.3 (72 доби, склад за загрозою) — 70;
    // п18.4 (штурми бази, усі три відбито) — 68; п19.6 (бій перехоплювача до кінця) — 63; п20.2 (укриття) — 44;
    // п20.3 (ШІ ворогів і бот загону з укриттям, ADR-0167) — 64; п22.2 (гілки «Сержанта» й «Ветерана», ADR-0183) — 35;
    // п22.6 (виводки й чемпіони, ADR-0188) — 78; п23.2 (сенсор і бонуси довіри, ADR-0193) — 93; п23.3 (мапи районів) — 119;
    // п25.5 (мапа штурму за планом бази, ADR-0211) — 110; п25.6 («Авто» у штурмі тримає позицію, ADR-0212) — 153;
    // п26.2 (новий ШІ ворога, ADR-0214) — 235; п26.4 (сід 6, ADR-0216) — 278; п26.6 (сід 24, ADR-0218) — 275;
    // п29.2 (рій і підривник, ADR-0236) — 196
    expect(a.equippedItems).toBe(196);
    expect(a.salarySpent).toBe(140); // 2 × 10 × 7 діб (14 очок, 2 очки на добу)
    expect(a.projectSpent).toBe(96);
    expect(a.workshopSpent).toBe(432); // п29.2: 9; п18.3: 7 предметів; п20.3: 10; п22.2: 9; п22.6: 10; п23.2: 9 за ціною «Порту» ×0,8; п23.3: 8; п25.6: 9; п26.2: 10; п26.4 (сід 6): 12; п26.6 (сід 24): 10
    expect(a.scientistsFired).toBe(0); // лічильник — лише авто-звільнення за невиплату
    expect(Math.max(...a.scientistsByDay)).toBe(2);
    expect(a.scientistsByDay[a.scientistsByDay.length - 1]).toBe(0); // штат звільнено після протоколу
    expect(a.missionsLaunched).toBe(193); // п29.2: 193; п16.2: 45 → 44; п16.3: 43; п17.2: 49; п17.3: 50; п17.4: 41; п18.3: 98; п18.4: 95; п19.6: 94; п20.2: 91; п20.3: 79; п22.2: 79; п22.6: 82; п23.2: 111; п23.3: 142; п25.5: 134; п25.6: 144; п26.2: 163; п26.4 (сід 6): 220; п26.6 (сід 24): 206
    expect(a.missionsWon).toBe(132); // п29.2: 132; п20.3: 68; п22.2: 75; п22.6: 68; п23.2: 100; п23.3: 117; п25.5: 110; п25.6: 110; п26.2: 110; п26.4 (сід 6): 103; п26.6 (сід 24): 109
    expect([a.assaults, a.assaultsLost]).toEqual([3, 0]); // п29.2: 0; п20.3: програно 2; п22.2: 1; п22.6: 2; п23.3: 0; п25.5: 1; п26.4 (сід 6): 0; п26.6 (сід 24): 1
  }, 120_000); // дві повні партії з наукою: під інструментуванням покриття в CI не вкладається в 5 с; п26.4 (сід 6, 186 місій) — ≈ 68 с

  it('спіраль зарплата→звільнення (урок П11.2): бідна партія звільняє вчених з кінця штату', () => {
    // Т.28 (ADR-0091): зарплата 10 — спіраль настає лише за восьми техномантів, усіх
    // протоколів і без звільнення після завершення; сід 54 (probe; до Т.28 — сід 42, штат 5).
    // п17.4 (туман із блокуванням): на сіді 54 штат наприкінці знову 8 — сід 66 (скан 50–80).
    // п18.3: сід 66 програє за загрозою на 16-й добі з одним днем невиплати — сід 54 (скан 40–140:
    // два і більше звільнень — сіди 54 і 94), поразка на 15-й добі.
    // п18.4 (ADR-0156): програний штурм бази (−30 % кредитів) доводить бідну партію сіду 54 до
    // банкрутства на 11-й добі — два дні невиплати, два звільнення (скан 40–140: два і більше — лише 54).
    // п19.2 (ADR-0159 п. 12): дотація з довір регіонів менша — два і більше звільнень на 49 сідах зі 101; на 54 штат уже
    // не доходить до 8 — сід 56 (скан 40–140): два дні невиплати, чотири звільнення, штат 8, на кінці 7.
    // п19.6 (бій перехоплювача до кінця): той самий сід 56 — два дні невиплати, п'ять звільнень, на кінці 5.
    // п20.2 (укриття і низькі перешкоди, ADR-0166): сід 56 не банкрутує — сід 52 (скан 40–140: банкрутують 31 сід,
    // штат 8 і два і більше звільнень — 42, 50, 52, 55, 63, 72): програний штурм, три дні невиплати, чотири звільнення, на кінці 4.
    // п20.3 (ШІ ворогів і бот загону з укриттям, ADR-0167): сід 52 не банкрутує — сід 82 (скан 40–140: банкрутують 42 сіди,
    // з них штат 8 і два і більше звільнень — 22): програний штурм, два дні невиплати, чотири звільнення, на кінці 4.
    // п22.2 (гілки «Сержанта» й «Ветерана» в бота, ADR-0183): сід 82 не банкрутує — сід 72 (скан 40–140: штат 8 і два і
    // більше звільнень — 21 сід): програний штурм, два дні невиплати, чотири звільнення, на кінці 5.
    const heavy: PartyBotPolicy = {
      ...SCIENCE_POLICY,
      name: 'sci-heavy',
      scientistsUpTo: 8,
      projects: ['medkit', 'optics', 'armor', 'gun-module', 'grenade', 'lab-extension'],
      fireScientistsWhenDone: false,
    };
    // п23.2 (ADR-0193): сід 72 тепер закінчується поразкою за загрозою; скан 60–140 — сід 75 з тим самим візерунком
    // п23.3 (ADR-0194): сід 75 — чотири дні невиплати, п'ять звільнень; скан 60–140 — сід 93 з візерунком 2 / 4 / 4
    // п26.2 (ADR-0214, новий ШІ ворога): на сіді 93 штат не доходить до 8; скан 60–140 — сід 63 з тим самим візерунком
    // п26.4 (ADR-0216, ситуації бою): на сіді 63 штат не доходить до 8; скан 60–140 — сід 74 з тим самим візерунком
    // п26.6 (ADR-0218, фланг лише з укриття на «нормі»): сід 74 — інший візерунок; скан 60–140 — першим сід 110 (2 / 4 / 4)
    // п29.2 (рій і підривник, ADR-0236): сід 110 — один день невиплати й одне звільнення; скан 60–107 — програний штурм,
    // два і більше дні невиплати, штат 8 — першим сід 61 (2 / 3, на кінці 5)
    const r = simulateParty(61, 'норма', { policy: heavy });
    expect(r.outcome).toBe('банкрутство');
    expect(r.assaultsLost).toBe(1);
    expect(r.salaryShortfallDays).toBe(2);
    expect(r.scientistsFired).toBe(3);
    // штат 8, звільнених наймають знову — метрики бачать спіраль (і звільнення, і повний штат)
    expect(Math.max(...r.scientistsByDay)).toBe(8);
    expect(r.scientistsByDay[r.scientistsByDay.length - 1]).toBe(5);
  });
});

describe('П11.8: partyBotScienceStep — детерміновані рішення за станом', () => {
  const NO_SCIENCE_BASE = { ...SCIENCE_POLICY, scientistsUpTo: 3, projects: [], workshopOrders: [], equip: false };

  it('наймає вчених до scientistsUpTo, лишаючи резерв hireReserve', () => {
    const p = createParty(42, 'норма'); // старт 300, резерв 50: 2 найми (300−200), третій лишив би 0 < 50
    partyBotScienceStep(p, NO_SCIENCE_BASE);
    expect(p.research.scientists).toHaveLength(2);
    expect(p.econ.money).toBe(100);
  });

  it('Т.28: усі протоколи політики завершено — штат звільнено, нових не наймає; без прапорця штат лишається', () => {
    const p = createParty(42, 'норма');
    const policy = { ...NO_SCIENCE_BASE, scientistsUpTo: 2, projects: ['armor', 'optics'] as ProjectId[] };
    partyBotScienceStep(p, policy); // два найми (300 − 200), протокол броні не по кишені з резервом
    expect(p.research.scientists).toHaveLength(2);
    p.research.completed.push('armor');
    p.econ.money = 100; // «око» (72) з резервом 50 не стартує
    partyBotScienceStep(p, policy);
    expect(p.research.scientists).toHaveLength(2); // завершено не все — штат працює
    p.research.completed.push('optics');
    p.econ.money = 1000;
    partyBotScienceStep(p, { ...policy, fireScientistsWhenDone: false });
    expect(p.research.scientists).toHaveLength(2);
    partyBotScienceStep(p, policy);
    expect(p.research.scientists).toHaveLength(0);
    expect(p.research.log.filter((e) => e.type === 'fire')).toHaveLength(2);
    expect(p.econ.money).toBe(1000); // після звільнення не наймає
    partyBotScienceStep(p, policy);
    expect(p.research.scientists).toHaveLength(0);
    expect(p.econ.money).toBe(1000);
  });

  it('Т.28: політика без протоколів штат не звільняє (порожній список — не «все завершено»)', () => {
    const p = createParty(42, 'норма');
    partyBotScienceStep(p, { ...NO_SCIENCE_BASE, fireScientistsWhenDone: true });
    partyBotScienceStep(p, { ...NO_SCIENCE_BASE, fireScientistsWhenDone: true });
    expect(p.research.scientists).toHaveLength(2);
  });

  it('SCIENCE_POLICY (Т.28, ADR-0091): два техноманти, лише протокол броні, цех — броня, звільнення після', () => {
    expect(SCIENCE_POLICY).toMatchObject({
      scientistsUpTo: 2,
      projects: ['armor'],
      workshopOrders: ['armor'],
      equip: true,
      fireScientistsWhenDone: true,
    });
    expect(DEFAULT_PARTY_POLICY.fireScientistsWhenDone).toBe(false);
  });

  it('стартує перший доступний проєкт за пріоритетом — один за крок', () => {
    const p = createParty(42, 'норма');
    partyBotScienceStep(p, { ...NO_SCIENCE_BASE, scientistsUpTo: 0, projects: ['grenade', 'medkit'] });
    // «осколкова граната»: передумова «аптечка» не завершена — гейт;
    // «аптечка» стартує першою доступною (80 кредитів, Т.19), слот один зайнятий
    expect(p.research.active.map((x) => x.id)).toEqual(['medkit']);
    expect(p.econ.money).toBe(220);
  });

  it('проєкт не стартує без слота (слоти лабораторії — гейт ADR-0058)', () => {
    const p = createParty(42, 'норма');
    p.research.slots = 2;
    p.research.active.push({ id: 'optics', invested: 0 }, { id: 'armor', invested: 0 });
    partyBotScienceStep(p, { ...NO_SCIENCE_BASE, scientistsUpTo: 0, projects: ['medkit'] });
    expect(p.research.active).toHaveLength(2); // слоти зайняті — нижчі пріоритети не стартуються
    expect(p.econ.money).toBe(300);
  });

  it('цех: замовлення лише завершеного проєкту, за дефіцитом, одне в черзі', () => {
    const p = createParty(42, 'норма');
    partyBotScienceStep(p, { ...NO_SCIENCE_BASE, scientistsUpTo: 0, workshopOrders: ['medkit'] });
    expect(p.workshop.queue).toHaveLength(0); // проєкт не досліджено — гейт
    p.research.completed.push('medkit');
    partyBotScienceStep(p, { ...NO_SCIENCE_BASE, scientistsUpTo: 0, workshopOrders: ['medkit'] });
    expect(p.workshop.queue.map((o) => o.id)).toEqual(['medkit']); // дефіцит 6 готових солдатів
    expect(p.econ.money).toBe(268); // 40 × 0,8 = 32 за замовлення (норма ×1.0, бонус «Порт» — п23.2)
    partyBotScienceStep(p, { ...NO_SCIENCE_BASE, scientistsUpTo: 0, workshopOrders: ['medkit'] });
    expect(p.workshop.queue).toHaveLength(1); // одне активне замовлення — дублі не копляться
  });

  it('цех: без дефіциту замовлення немає (склад покриває потребу)', () => {
    const p = createParty(42, 'норма');
    p.research.completed.push('medkit');
    p.workshop.store['medkit'] = 6; // усім боєготовим вистачає
    partyBotScienceStep(p, { ...NO_SCIENCE_BASE, scientistsUpTo: 0, workshopOrders: ['medkit'] });
    expect(p.workshop.queue).toHaveLength(0);
    expect(p.econ.money).toBe(300);
  });

  it('екіпірування: броня зі складу → +2 maxHp боєготовому; гарматний модуль → на винищувач', () => {
    const p = createParty(42, 'норма');
    p.workshop.store['armor'] = 1;
    p.workshop.store['gun-module'] = 1;
    partyBotScienceStep(p, { ...NO_SCIENCE_BASE, scientistsUpTo: 0, equip: true });
    const first = readySoldiers(p.roster)[0];
    expect(p.workshop.equipped[first.id]?.armor).toBe(true);
    expect(first.maxHp).toBe(12); // 10 + 2 (ADR-0058)
    expect(p.intercept.fighters[0].gunModule).toBe(true);
    expect(p.workshop.store['gun-module']).toBe(0);
    // повторний крок: предмет уже при солдатові/винищувачі — без змін і винятків
    partyBotScienceStep(p, { ...NO_SCIENCE_BASE, scientistsUpTo: 0, equip: true });
    expect(first.maxHp).toBe(12);
    expect(p.intercept.fighters[0].gunModule).toBe(true);
  });

  it('гарматний модуль не ставиться поза базою (винищувач у польоті)', () => {
    const p = createParty(42, 'норма');
    p.workshop.store['gun-module'] = 1;
    p.intercept.fighters[0].status = 'ремонт';
    partyBotScienceStep(p, { ...NO_SCIENCE_BASE, scientistsUpTo: 0, equip: true });
    expect(p.intercept.fighters[0].gunModule).toBeFalsy(); // гейт «лише на базі» (ADR-0058; поле опційне)
    expect(p.workshop.store['gun-module']).toBe(1);
  });
});

// п18.6 (ADR-0158): політика кампанії — ланцюжок до Брами, заряд з резервом трофеїв, дозор, фінал зі званнями.
describe('п18.6: політика кампанії (CAMPAIGN_POLICY)', () => {
  const BASE = { ...CAMPAIGN_POLICY, scientistsUpTo: 0, projects: [] as ProjectId[], equip: false };

  // п20.6 (ADR-0170): п'ять техномантів, протоколи зброї після ключових, зброя за роллю, дозор з укриттям
  // п22.8 (ADR-0190): «Тактична мережа» після ключових, штат — чотири дослідники й алхімік, казан II, витратники казана
  // п25.6 (ADR-0212): казан II — «Алхімічна» II у плані бази разом із постом, «Лазаретом» і «Казармою»
  it('склад політики: п’ять техномантів, броня, три ключові протоколи, «Тактична мережа» і зброя за порядком, заряд, казан, дозор з укриттям у кожному бою, фінал зі званнями', () => {
    expect(CAMPAIGN_SCIENTISTS).toBe(5);
    expect(CAMPAIGN_POLICY).toMatchObject({
      name: 'campaign',
      scientistsUpTo: 5,
      projects: ['armor', 'rift-anatomy', 'gate-bearing', 'gate-key', 'tac-net-1', 'tac-net-2', 'shotgun', 'mg', 'optics', 'sniper'],
      scientistSpecs: ['researcher', 'researcher', 'researcher', 'researcher', 'alchemist'],
      base: [
        { kind: 'post', level: 1 },
        { kind: 'alchemy', level: 2 },
        { kind: 'infirmary', level: 1 },
        { kind: 'barracks', level: 1 },
      ],
      brew: ['elixir', 'stim', 'shield'],
      holdCover: true,
      weapons: true,
      workshopOrders: ['armor', 'breach-charge'],
      equip: true,
      fireScientistsWhenDone: true,
      reserveTrophies: true,
      hold: 'all',
      gateMinRanked: 3,
    });
    expect(CAMPAIGN_POLICY.modules).toBeUndefined(); // п25.6 (ADR-0212): модулі — план бази `base`
  });

  // п19.6 (ADR-0164): бій перехоплювача — до кінця, поки час стоїть (вада застряглого бою виправлена), і другий
  // перехоплювач — траєкторії інші: до п19.6 сід 7 вигравав на 37-й (ланцюжок 13 / 24 / 36), сід 6 програвав на 45-й.
  // п20.2 (укриття і низькі перешкоди, ADR-0166): сід 6 виграє на 43-й у п'ятому фіналі (було 41-ша, третій),
  // сід 7 — на 37-й; поразка — сід 5 (скан 1–30: поразок 5 — сіди 3, 4, 5, 18, 19).
  // п20.3 (ШІ ворогів з укриттям, ADR-0167; бот кампанії в дозорі, з місця не йде): сід 6 виграє на 38-й у другому фіналі, сід 5 — на 42-й; п'ятий фінал —
  // сід 7 (перемога на 42-й), поразка — сід 17 (скан 1–30: поразок 3 — сіди 1, 17, 18).
  // п20.6 (бот зі зброєю за роллю, п'ять техномантів, дозор з укриттям, «Град» ×0,6; ADR-0170): сід 7 виграє на 42-й
  // у другому фіналі, ланцюжок 19 / 33 / 41-ша, зброю досліджено у вільному слоті до «Пеленгу брами»; поразка —
  // сід 17 на 44-й (скан 1–30: поразок 6 — сіди 2, 17, 18, 19, 22, 25).
  // п22.2 (гілки «Сержанта» й «Ветерана» в бота, ADR-0183): сід 7 виграє на 41-й у першому фіналі, загиблих 11 → 6,
  // ланцюжок той самий; поразка сіду 17 — та сама 44-та доба; сіди переміряє п22.8 (ADR-0182 «Наслідки»).
  // п22.8 (бот з «Тактичною мережею», казаном і стимулятором, надбавка «+1 лише за п'ятого», ADR-0190): сід 7 —
  // перемога на 30-й (була 31-ша), обидві «Тактичні мережі» — у вільному слоті до «Пеленгу», загиблих 4 → 9 (загін 5).
  // п25.6 (бот будує базу — «Оборонний пост», «Алхімічна» II, «Лазарет», «Казарма», ADR-0212): кредити на будівництво
  // зсунули «Пеленг брами» 27-ма → 29-та; перший фінал програно — перемога на 36-й у другому, загиблих 9 → 24.
  // п26.4 (висадка за сідом, засідки, підкріплення, особливості мап; ADR-0216): ланцюжок той самий, перемога на 31-й
  // у першому фіналі, загиблих 33 → 9.
  // п27.2 (вибір бота в сюжетних картках, ADR-0221): ланцюжок 14 / 29 / 32-га, перемога на 33-й у першому фіналі, загиблих 9 → 16.
  // п29.2 (рій і підривник, ADR-0236): «Ключ брами» на 37-й, перемога на 37-й у першому фіналі, загиблих 16 → 14.
  it('повна партія, сід 7 «норма»: ланцюжок 14 / 29 / 37-ма доба, зброя й «Тактична мережа» до «Пеленгу», перемога на 37-й у першому фіналі; байт-у-байт', () => {
    const days: Record<string, number> = {};
    const r = simulateParty(7, 'норма', {
      policy: CAMPAIGN_POLICY,
      onTick: (p) => {
        for (const id of p.research.completed) days[id] ??= Math.floor(p.geo.minute / 1440) + 1;
      },
    });
    expect([r.outcome, r.endDay, r.gateAttempts, r.assaults, r.soldiersLost]).toEqual(['перемога', 37, 1, 0, 14]); // п29.2 — 37-ма, 1 спроба, 14; п27.2 — 33-тя, 1 спроба, 16; п26.4 — 31-ша, 1 спроба, 9; п26.2 (ШІ ворога) — загиблих 24 → 33; п25.6 — 36-та, 2 спроби, 24; п22.5 (ADR-0187): 41-ша → 31-ша; п22.8 — 30-та; п23.2 — загиблих 9 → 3; п23.3 (мапи районів) — 3 → 9
    expect(r.completedProjects).toEqual([
      'optics',
      'shotgun',
      'armor',
      'rift-anatomy',
      'tac-net-1',
      'mg',
      'tac-net-2',
      'sniper',
      'gate-bearing',
      'gate-key',
    ]);
    expect([days['rift-anatomy'], days['tac-net-1'], days['tac-net-2'], days['gate-bearing'], days['gate-key']]).toEqual([
      14, 18, 24, 29, 37,
    ]);
    expect(simulateParty(7, 'норма', { policy: CAMPAIGN_POLICY })).toEqual(r);
  }, 30_000);

  // п22.6 (ADR-0188): сід 17 тепер виграє — поразка: сід 9 (скан 1–40: поразок 12 — сіди 1, 3, 4, 9, 12, 18, 25, 29, 30, 32, 34, 37)
  // п22.8 (ADR-0190): на «нормі» сіди 1–60 усі виграють — поразка: «складний», сід 20 (скан 1–60: поразок 4 — сіди 18, 20, 32, 43)
  // п23.2 (ADR-0193): сенсор і бонуси довіри — сід 20 виграє на 31-й; поразка на «складному» — одна з 120 (сід 86, probe)
  // п23.3 (ADR-0194): мапи районів — сід 86 виграє на 31-й; поразка на «складному» — одна з 120 (сід 97)
  // п25.5 (ADR-0211): мапа штурму за планом бази — сід 97 виграє на 54-й; скан «складного» 1–120: банкрутства 8, 34, 37
  // (на main — 8, 9, 34, 37), поразки — сіди 9 (20-та доба, без «Ключа брами») і 45; сід 45 до п25.5 вигравав на 77-й
  // п25.6 (ADR-0212): бот будує базу, «Авто» у штурмі тримає позицію — сід 45 виграє на 67-й; скан «складного» 1–120:
  // банкрутства 8, 34, 37, поразки — сіди 9 (20-та доба, без фіналу), 30 (40-ва, 5 фіналів) і 112 (43-тя, 6 фіналів)
  // п26.2 (ADR-0214, новий ШІ ворога): сід 30 виграє на 39-й; скан «складного» 1–120 без інцидентів: банкрутства 1, 8, 15,
  // 37, 44, 72, 73, 89, 107, 118, 120, поразки 62 і 70 — без фіналу; поразка з фіналами — скан 121–400: сіди 121, 129,
  // 172, 178, 205, 235; сід 172 — 36-та доба, 4 спроби
  // п26.4 (ADR-0216, ситуації бою): сід 172 виграє на 52-й; поразка з фіналами — скан 121–191: сіди 174 і 191; поява підкріплення
  // на клітинці краю (аудит PR #584) — сід 174 виграє на 36-й, сід 191 — 52-га, 6 спроб
  // п27.2 (вибір бота в сюжетних картках, ADR-0221): сід 191 виграє на 37-й; скан «складного» 1–260 без інцидентів: поразки
  // 62 (без фіналу), 96 (39-та, 1 спроба), 111 (43-тя, 4), 129 (59-та, 6), 255 (46-та, 3) — сід 111
  // п29.2 (рій і підривник, ADR-0236): сід 111 виграє на 31-й; скан «складного» 1–166: поразки з фіналами — 48 (42-га, 2 спроби)
  // і 101 (52-га, 5); після аудиту PR #611 (трутень по бочці — раз за хід, «Попіл» у вибуху) сід 48 виграє — сід 101
  it('повна партія, сід 101 «складний»: фінали програно, поразка за загрозою на 52-й добі', () => {
    const r = simulateParty(101, 'складний', { policy: CAMPAIGN_POLICY });
    expect([r.outcome, r.endDay, r.gateAttempts, r.assaults]).toEqual(['поразка', 52, 5, 3]); // п27.2 — сід 111, 43-тя, 4 спроби; п26.4 — сід 191, 52-га, 6 спроб; п25.5: сід 45, 78-ма, 5 спроб; п22.6: сід 9 «норма» — 38-ма, 4 спроби; п22.8 — сід 20, 32-га, 2; п23.3 — сід 97, 65-та, 5
  }, 30_000);

  it('onTick: виклик на кожен тік, результат той самий, що без спостерігача', () => {
    let calls = 0;
    const r = simulateParty(42, 'норма', { maxDays: 3, onTick: () => (calls += 1) });
    expect(calls).toBe(r.ticks);
    expect(r).toEqual(simulateParty(42, 'норма', { maxDays: 3 }));
  });

  it('заряд: трофеї гончаків для незапущених ключових протоколів не витрачає; надлишок — замовляє', () => {
    const p = createParty(42, 'норма');
    p.research.completed.push('rift-anatomy'); // «Пеленг» і «Ключ» не запущено — резерв гончаків 2 («Ключ брами»)
    const pol: PartyBotPolicy = { ...BASE, projects: ['rift-anatomy', 'gate-bearing', 'gate-key'], workshopOrders: ['breach-charge'] };
    p.research.trophies.hound = 2;
    partyBotScienceStep(p, pol);
    expect(p.workshop.queue).toHaveLength(0);
    p.research.trophies.hound = 3;
    partyBotScienceStep(p, pol);
    expect(p.workshop.queue.map((o) => o.id)).toEqual(['breach-charge']);
    expect(p.research.trophies.hound).toBe(2);
  });

  it('заряд: без reserveTrophies — один трофей гончака, і замовлення є; без трофея — немає і без помилки', () => {
    const p = createParty(42, 'норма');
    p.research.completed.push('rift-anatomy');
    const pol: PartyBotPolicy = { ...BASE, projects: ['gate-key'], workshopOrders: ['breach-charge'], reserveTrophies: false };
    expect(() => partyBotScienceStep(p, pol)).not.toThrow();
    expect(p.workshop.queue).toHaveLength(0);
    p.research.trophies.hound = 1;
    partyBotScienceStep(p, pol);
    expect(p.workshop.queue.map((o) => o.id)).toEqual(['breach-charge']);
  });

  it('запущений ключовий протокол резерву не тримає — його трофеї вже списано', () => {
    const p = createParty(42, 'норма');
    p.research.completed.push('rift-anatomy');
    p.research.active.push({ id: 'gate-key', invested: 0 });
    p.research.trophies.hound = 1;
    partyBotScienceStep(p, { ...BASE, projects: ['gate-key'], workshopOrders: ['breach-charge'] });
    expect(p.workshop.queue.map((o) => o.id)).toEqual(['breach-charge']);
  });

  it('екіпірування: заряд зі складу — боєготовому, повторно не дається', () => {
    const p = createParty(42, 'норма');
    p.workshop.store['breach-charge'] = 1;
    partyBotScienceStep(p, { ...BASE, equip: true });
    const first = readySoldiers(p.roster)[0];
    expect(p.workshop.equipped[first.id]?.charge).toBe(true);
    expect(p.workshop.store['breach-charge']).toBe(0);
  });

  it('фінал: брама відкрита, але у загоні двоє від «Боєць» — чекає; троє — бій', () => {
    const p = createParty(42, 'норма');
    p.research.completed.push('gate-key');
    const squad = readySoldiers(p.roster).slice(0, 3);
    p.roster.careers[squad[0].id].xp = 2;
    p.roster.careers[squad[1].id].xp = 2;
    p.roster.careers[squad[2].id].xp = 1; // «Рекрут»
    expect(partyBotGateStep(p, CAMPAIGN_POLICY).fought).toBe(false);
    p.roster.careers[squad[2].id].xp = 2;
    expect(partyBotGateStep(p, CAMPAIGN_POLICY).fought).toBe(true);
  });

  it("дозор 'gate' звичайних місій не змінює (байт-у-байт як без дозору); 'all' — змінює", () => {
    const base = simulateParty(42, 'норма', { maxDays: 10 });
    expect(simulateParty(42, 'норма', { maxDays: 10, policy: { ...DEFAULT_PARTY_POLICY, hold: 'gate' } })).toEqual({ ...base });
    // п26.6 (ADR-0218): на сіді 42 поранених однаково (фланг лише з укриття) — порівняння цілого результату
    expect(simulateParty(42, 'норма', { maxDays: 10, policy: { ...DEFAULT_PARTY_POLICY, hold: 'all' } })).not.toEqual({ ...base });
  });

  it("дозор 'gate' — у бою фіналу: той самий загін б'ється інакше, ніж без дозору", () => {
    // сід бою брами — від хвилини: 10 боїв з різною хвилиною свіжим загоном — із дозором 2 перемоги, без — 0
    // (п20.2, укриття і низькі перешкоди: 4 і 1; п20.3, ШІ ворогів з укриттям: 2 і 0; п22.6, виводки Брами, ADR-0188: 1 і 0)
    // п26.2 (ШІ ворога не лізе під дозор, фланг, ADR-0214): з 10 і з 20 боїв — 0 і 0; 40 боїв — 1 і 0
    const wins = (hold: PartyBotPolicy['hold']) => {
      let n = 0;
      for (let k = 0; k < 40; k++) {
        const p = createParty(42, 'норма');
        p.research.completed.push('gate-key');
        p.geo.minute += k * 7;
        if (partyBotGateStep(p, { ...CAMPAIGN_POLICY, gateMinRanked: undefined, hold }).outcome === 'перемога') n += 1;
      }
      return n;
    };
    expect([wins('gate'), wins(undefined)]).toEqual([1, 0]);
  }, 30_000);

  it("дозор 'gate' у штурмі бази не діє (байт-у-байт як без дозору); 'all' — діє (аудит PR #517)", () => {
    const run = (hold: PartyBotPolicy['hold'], k: number) => {
      const p = createParty(42, 'норма');
      p.campaign.assaultPending = true;
      p.geo.minute += k * 7;
      const info = partyBotAssaultStep(p, { ...DEFAULT_PARTY_POLICY, hold });
      return JSON.stringify([info, p.roster, p.econ.money]);
    };
    const ks = Array.from({ length: 10 }, (_, k) => k);
    expect(ks.map((k) => run('gate', k))).toEqual(ks.map((k) => run(undefined, k)));
    expect(ks.map((k) => run('all', k))).not.toEqual(ks.map((k) => run(undefined, k)));
  });

  it('фінал без gateMinRanked — одразу, як до п18.6, навіть із рекрутами', () => {
    const p = createParty(42, 'норма');
    p.research.completed.push('gate-key');
    expect(partyBotGateStep(p, { ...CAMPAIGN_POLICY, gateMinRanked: undefined }).fought).toBe(true);
  });
});
