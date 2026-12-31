// src/core/enemies.test.ts
// Тести модуля (ADR-0299): злито з enemies, enemies-p29-3, enemies-p29.

import { aiStep, SWARM_RING, swarmSpot } from './ai';
import { bestShootMode } from './ai-utils';
import { gateMix } from './assault';
import { CHAMPION_ORDER } from './broods';
import {
  ALIEN_CUTTER,
  RIFLE,
  createGame,
  makeUnit,
  mulberry32,
  preciseShot,
  resolveAttack,
  setOverwatch,
  moveUnit,
  endTurn,
  throwGrenade,
  weaponHasMode,
  CAST_AP_COST,
  CAST_RANGE,
  MEND_AMOUNT,
  WARD_AMOUNT,
  castMend,
  castWard,
  hiddenFrom,
  mendedThisTurn,
  seenEnemies,
  shootBarrel,
  wardActive,
  BOMB_AP_COST,
  GRENADE_DAMAGE,
  detonate,
  distance,
  grenadeZone,
  isImpassable,
  type GameMap,
  type GameState,
  type RNG,
  type Unit,
  type Vec2,
} from './combat';
import {
  ENEMY_KINDS,
  ENEMY_MIX_SALT,
  ENEMY_ORDER,
  EYE_BEAM,
  GOLEM_CANNON,
  HOUND_CLAWS,
  ENEMY_NAMES,
  SWARM_SIZE,
  enemyKind,
  enemyMix,
  enemyName,
  enemyNameStart,
  kindsForThreat,
  makeEnemies,
  makeEnemy,
  CASTER_FOCUS,
  SHADOW_RIFLE,
  SOLO_KINDS,
  limitPool,
  BASE_KINDS,
  BOSS_KINDS,
  TROPHY_KINDS,
  isTrophyKind,
  BOMBER_CHARGE,
  SWARM_LIMIT,
  SWARM_STING,
  swarmCells,
  type EnemyKind,
} from './enemies';
import { createGeoGame, type GeoState } from './geo';
import { findPath, reachableCells, sideVisibleCells } from './map';
import { ALIEN_SPAWN, createMission, makeCivilian, makeGenerator, missionSeed, textSeed } from './mission';
import { describe, expect, it } from 'vitest';

// src/core/enemies.test.ts
// п17.2 (ADR-0149 п. 2–3, 8–12): типи ворогів, броня, режими зброї, склад місії за добою;
// п18.3 (ADR-0153 п. 14): склад — за загрозою кампанії (kindsForThreat, пороги 8 / 17 / 27).
describe('enemies: enemies', () => {
  const openMap = (w = 12, h = 12): GameMap => ({ width: w, height: h, blocked: new Set() });

  // RNG з чергою значень: кидок влучності, потім кидок шкоди
  function seq(...xs: number[]): RNG {
    let i = 0;
    return () => xs[i++ % xs.length];
  }

  function duel(shooter: Unit, target: Unit, rng: RNG, side: 'player' | 'alien' = 'player'): GameState {
    return createGame({ map: openMap(), units: [shooter, target], rng, startingSide: side });
  }

  describe('п17.2: довідник типів (ADR-0149 п. 2)', () => {
    it('числа типів — таблиця ADR-0149 п. 2', () => {
      expect(ENEMY_KINDS.demon).toMatchObject({
        name: 'Демон',
        hp: 10,
        ap: 10,
        accuracy: [0.5, 0.45, 0.4],
        weapon: ALIEN_CUTTER,
        armor: 0,
        fromThreat: 0,
      });
      expect(ENEMY_KINDS.hound).toMatchObject({ name: 'Гончак', hp: 7, ap: 14, accuracy: [0.85], armor: 0, fromThreat: 8 });
      expect(ENEMY_KINDS.golem).toMatchObject({ name: 'Голем', hp: 16, ap: 8, accuracy: [0.4], armor: 2, fromThreat: 17 });
      expect(ENEMY_KINDS.eye).toMatchObject({ name: 'Око', hp: 8, ap: 10, accuracy: [0.65], armor: 0, fromThreat: 27 });
      expect(HOUND_CLAWS).toMatchObject({ name: 'Кігті', damage: [3, 6], range: 1, only: ['snap'] });
      expect(HOUND_CLAWS.modes.snap).toEqual({ apCost: 3, accuracyMod: 1, shots: 1 });
      expect(GOLEM_CANNON).toMatchObject({ name: 'Гармата', damage: [3, 6], range: 8 });
      expect(GOLEM_CANNON.only).toBeUndefined();
      expect(EYE_BEAM).toMatchObject({ name: 'Промінь', damage: [3, 7], range: 16, only: ['aimed'] });
    });

    it('зброя з only — профілі недоступних режимів дорівнюють дозволеному', () => {
      expect(HOUND_CLAWS.modes.auto).toEqual(HOUND_CLAWS.modes.snap);
      expect(HOUND_CLAWS.modes.aimed).toEqual(HOUND_CLAWS.modes.snap);
      expect(EYE_BEAM.modes.snap).toEqual(ALIEN_CUTTER.modes.aimed);
      expect(EYE_BEAM.modes.auto).toEqual(ALIEN_CUTTER.modes.aimed);
      expect(weaponHasMode(RIFLE, 'auto')).toBe(true);
      expect(weaponHasMode(HOUND_CLAWS, 'snap')).toBe(true);
      expect(weaponHasMode(HOUND_CLAWS, 'aimed')).toBe(false);
      expect(weaponHasMode(EYE_BEAM, 'aimed')).toBe(true);
      expect(weaponHasMode(EYE_BEAM, 'snap')).toBe(false);
    });

    it('демон — без полів kind і armor; нові типи — з ними і своїми HP/AP', () => {
      const d = makeEnemy('demon', 'a1', 0, { x: 1, y: 1 });
      expect('kind' in d).toBe(false);
      expect('armor' in d).toBe(false);
      expect(d).toEqual(
        makeUnit({
          id: 'a1',
          side: 'alien',
          name: enemyName('demon', 0, 0),
          pos: { x: 1, y: 1 },
          firingAccuracy: 0.5,
          weapon: ALIEN_CUTTER,
        })
      );
      expect(enemyKind(d)).toBe('demon');
      const h = makeEnemy('hound', 'a2', 0, { x: 2, y: 1 });
      expect(h).toMatchObject({
        name: enemyName('hound', 0, 0),
        kind: 'hound',
        hp: 7,
        maxHp: 7,
        ap: 14,
        maxAp: 14,
        firingAccuracy: 0.85,
        weapon: HOUND_CLAWS,
      });
      expect('armor' in h).toBe(false);
      const g = makeEnemy('golem', 'a3', 0, { x: 3, y: 1 });
      expect(g).toMatchObject({ name: enemyName('golem', 0, 0), kind: 'golem', hp: 16, ap: 8, armor: 2, firingAccuracy: 0.4 });
      const e = makeEnemy('eye', 'a4', 1, { x: 4, y: 1 });
      expect(e).toMatchObject({ name: enemyName('eye', 1, 0), kind: 'eye', hp: 8, ap: 10, firingAccuracy: 0.65 });
      expect(enemyKind(e)).toBe('eye');
    });

    it('makeEnemies: id за порядком, ім’я і точність — за порядком серед свого типу', () => {
      const us = makeEnemies(['demon', 'hound', 'demon', 'hound'], [...ALIEN_SPAWN, { x: 15, y: 2 }]);
      expect(us.map((u) => u.id)).toEqual(['a1', 'a2', 'a3', 'a4']);
      expect(us.map((u) => u.name)).toEqual([
        enemyName('demon', 0, 0),
        enemyName('hound', 0, 0),
        enemyName('demon', 1, 0),
        enemyName('hound', 1, 0),
      ]);
      expect(us.map((u) => u.firingAccuracy)).toEqual([0.5, 0.85, 0.45, 0.85]);
      expect(us[3].pos).toEqual({ x: 15, y: 2 });
    });
  });

  describe('п18.3: склад місії за загрозою (ADR-0153 п. 14, ADR-0149 п. 8, 12; EARS 5)', () => {
    it('доступні типи: загроза < 8 — демон, з 8 — гончак, з 17 — голем, з 27 — око (п29.2: з 12 — рій, з 22 — підривник; п29.3: з 30 — привид, з 34 — заклинач)', () => {
      expect(ENEMY_ORDER.map((k) => ENEMY_KINDS[k].fromThreat)).toEqual([0, 8, 17, 27, 12, 22, 30, 34, 36, 24]); // п63.2: Мерехтун — 36; п70.2: Ткач — 24
      expect(kindsForThreat(0)).toEqual(['demon']);
      expect(kindsForThreat(7)).toEqual(['demon']);
      expect(kindsForThreat(8)).toEqual(['demon', 'hound']);
      expect(kindsForThreat(11)).toEqual(['demon', 'hound']);
      expect(kindsForThreat(12)).toEqual(['demon', 'hound', 'swarm']);
      expect(kindsForThreat(16)).toEqual(['demon', 'hound', 'swarm']);
      expect(kindsForThreat(17)).toEqual(['demon', 'hound', 'golem', 'swarm']);
      expect(kindsForThreat(21)).toEqual(['demon', 'hound', 'golem', 'swarm']);
      expect(kindsForThreat(22)).toEqual(['demon', 'hound', 'golem', 'swarm', 'bomber']);
      expect(kindsForThreat(23)).toEqual(['demon', 'hound', 'golem', 'swarm', 'bomber']);
      // п70.3 (Т.668, ADR-0333): з 24 — Ткач, у кінці переліку
      expect(kindsForThreat(24)).toEqual(['demon', 'hound', 'golem', 'swarm', 'bomber', 'weaver']);
      expect(kindsForThreat(26)).toEqual(['demon', 'hound', 'golem', 'swarm', 'bomber', 'weaver']);
      expect(kindsForThreat(27)).toEqual(['demon', 'hound', 'golem', 'eye', 'swarm', 'bomber', 'weaver']);
      expect(kindsForThreat(29)).toEqual(['demon', 'hound', 'golem', 'eye', 'swarm', 'bomber', 'weaver']);
      expect(kindsForThreat(30)).toEqual(['demon', 'hound', 'golem', 'eye', 'swarm', 'bomber', 'shadow', 'weaver']);
      expect(kindsForThreat(33)).toEqual(['demon', 'hound', 'golem', 'eye', 'swarm', 'bomber', 'shadow', 'weaver']);
      const pre = ENEMY_ORDER.filter((k) => k !== 'blinker' && k !== 'weaver'); // п63.2: Мерехтун — лише з прапорцем (BLINKER_IN_PLAY)
      expect(kindsForThreat(34)).toEqual([...pre, 'weaver']);
      expect(kindsForThreat(100, false)).toEqual([...pre, 'weaver']);
      expect(kindsForThreat(100, false, false)).toEqual(pre);
      expect(kindsForThreat(35, true)).toEqual([...pre, 'weaver']);
      expect(kindsForThreat(36, true, false)).toEqual([...pre, 'blinker']);
      expect(kindsForThreat(36)).toEqual([...ENEMY_ORDER]);
    });

    it('лише демони — без витягання чисел; n ≤ 0 — порожньо', () => {
      for (let t = 0; t < 8; t++) expect(enemyMix(kindsForThreat(t), 3, 123)).toEqual(['demon', 'demon', 'demon']);
      expect(enemyMix(ENEMY_ORDER, 0, 1)).toEqual([]);
      expect(enemyMix(ENEMY_ORDER, 1, 1)).toEqual(['demon']);
    });

    it('перший — демон; решта — з доступних; голем ≤ 1; детерміновано від сіду', () => {
      const seen = new Set<string>();
      for (let seed = 0; seed < 400; seed++) {
        for (const threat of [8, 17, 27, 60]) {
          const avail = kindsForThreat(threat);
          const mix = enemyMix(avail, 3, seed);
          expect(mix).toEqual(enemyMix(avail, 3, seed));
          expect(mix[0]).toBe('demon');
          expect(mix.every((k) => avail.includes(k))).toBe(true);
          expect(mix.filter((k) => k === 'golem').length).toBeLessThanOrEqual(1);
          seen.add(threat + ':' + mix.slice(1).join(','));
        }
      }
      // усі доступні типи справді трапляються (і повторний вибір голема перевибирається)
      for (const k of ['demon', 'hound']) expect(seen.has('8:' + k + ',' + k)).toBe(true);
      expect(seen.has('17:golem,hound') || seen.has('17:hound,golem')).toBe(true);
      expect(seen.has('17:golem,golem')).toBe(false);
      expect([...seen].some((s) => s.startsWith('27:') && s.includes('eye'))).toBe(true);
    });

    it('склад — окремий генератор mulberry32(seed ^ ENEMY_MIX_SALT)', () => {
      const r = mulberry32((77 ^ ENEMY_MIX_SALT) >>> 0);
      const avail = kindsForThreat(8);
      expect(enemyMix(avail, 3, 77)).toEqual(['demon', avail[Math.floor(r() * 2)], avail[Math.floor(r() * 2)]]);
    });
  });

  // Геопартія з приземленим НЛО на заданій добі (спавн вимкнено)
  function geoOnDay(day: number, kind: 'розвідник' | 'збирач' = 'збирач'): GeoState {
    const g = createGeoGame({ seed: 9, spawnChance: 0 });
    g.minute = (day - 1) * 1440 + 600;
    g.probes.push({ id: 'u1', kind, pos: { ...g.base }, target: { ...g.base }, detected: true, status: 'приземлився', landedTicksLeft: 8 });
    return g;
  }

  describe('п18.3: createMission за загрозою (EARS 5)', () => {
    it('загроза < 8 (і без поля threat): лише демони, як до фази 17 (поля, імена, точність) — доба не важить', () => {
      for (const [g, threat] of [
        [geoOnDay(5), undefined],
        [geoOnDay(25), undefined],
        [geoOnDay(25), 7],
      ] as const) {
        const m = createMission(g, 'u1', threat === undefined ? undefined : { threat });
        const aliens = m.state.units.filter((u) => u.side === 'alien');
        // п21.5: ім'я — з пулу за сідом місії (ADR-0179); тип — перше слово, як і раніше
        expect(aliens.map((u) => u.name)).toEqual([0, 1, 2].map((i) => enemyName('demon', i, missionSeed(g, 'u1'))));
        expect(aliens.map((u) => u.firingAccuracy)).toEqual([0.5, 0.45, 0.4]);
        expect(aliens.every((u) => !('kind' in u) && !('armor' in u) && u.weapon === ALIEN_CUTTER)).toBe(true);
        expect(m.briefing.aliens).toBe(3);
      }
    });

    it('загроза 8+: склад — enemyMix(kindsForThreat(загроза), n, сід місії), бойовий RNG — як без складу', () => {
      for (const threat of [8, 17, 27, 60]) {
        const g = geoOnDay(3);
        const m = createMission(g, 'u1', { threat });
        const kinds = m.state.units.filter((u) => u.side === 'alien').map((u) => enemyKind(u));
        // п29.2 (ADR-0236 п. 2): місце зграї — SWARM_SIZE трутнів підряд
        const slots = enemyMix(kindsForThreat(threat), 3, missionSeed(g, 'u1'));
        expect(kinds).toEqual(slots.flatMap((k) => (k === 'swarm' ? Array<EnemyKind>(SWARM_SIZE).fill(k) : [k])));
        // бойовий RNG не зсунуто: перше число — як у mulberry32(сід місії)
        expect(m.state.rng()).toBe(mulberry32(missionSeed(g, 'u1'))());
      }
    });

    it('на загрозі 8+ трапляються нові типи; ім’я — «<назва> <ім’я з пулу>» (п21.5)', () => {
      const names = new Set<string>();
      for (let d = 1; d <= 25; d++) {
        for (const u of createMission(geoOnDay(d), 'u1', { threat: 34 }).state.units) if (u.side === 'alien') names.add(u.name);
      }
      const kinds = new Set([...names].map((n) => n.split(' ')[0]));
      // п29.2: трутень, підривник; п29.3: привид, заклинач; п70.3: Ткач
      expect([...kinds].sort()).toEqual(['Голем', 'Гончак', 'Демон', 'Заклинач', 'Око', 'Привид', 'Підривник', 'Ткач', 'Трутень']);
      for (const n of names) {
        const [type, name, round] = n.split(' ');
        const kind = ENEMY_ORDER.find((k) => ENEMY_KINDS[k].name === type)!;
        expect(ENEMY_NAMES[kind]).toContain(name);
        expect(round).toBeUndefined(); // у місії ≤ 3 ворогів — пул не вичерпується
      }
    });
  });

  describe('п21.5: імена ворогів з пулу (ADR-0179)', () => {
    it('пул — по 8 різних імен на тип, рішення власника «А. Як запропоновано»; жодне не на «-а»/«-я»', () => {
      expect(ENEMY_NAMES).toEqual({
        demon: ['Вирг', 'Хрозз', 'Карх', 'Грумх', 'Тракз', 'Мохр', 'Згарр', 'Кхаш'],
        hound: ['Скрегіт', 'Рик', 'Хрип', 'Шкряб', 'Гарк', 'Клац', 'Вереск', 'Хрусь'],
        golem: ['Клепач', 'Поршень', 'Болт', 'Шатун', 'Клапан', 'Котел', 'Гвинт', 'Брязк'],
        eye: ['Зір', 'Відблиск', 'Спалах', 'Мерех', 'Блиск', 'Жар', 'Сяйв', 'Полиск'],
        swarm: ['Дзиж', 'Зум', 'Бзик', 'Жуж', 'Гуд', 'Дзінь', 'Шурх', 'Віз'], // п29.2: рішення власника «Трутень і Підривник»
        bomber: ['Ґніт', 'Запал', 'Гуркіт', 'Тріск', 'Шквар', 'Димок', 'Жарок', 'Гуп'],
        shadow: ['Шелест', 'Тьмак', 'Шепіт', 'Тихун', 'Сутінь', 'Мряк', 'Подих', 'Відгомін'], // п29.3: «Привид і «Оберіг»»
        caster: ['Аркан', 'Шепотун', 'Гекс', 'Гліф', 'Ворожбит', 'Знак', 'Обряд', 'Заговір'],
        queen: ['гнізда'], // п29.5 (ADR-0239): бос — одне ім'я, «Матка гнізда», «Вартовий Серця»
        warden: ['Серця'],
        avatar: ['Голосу'], // п30.8 (ADR-0253): «Аватар Голосу»
        cultist: ['Попіл', 'Дим', 'Чад', 'Згар', 'Тлін', 'Морок', 'Пил', 'Смог'], // п36.7 (ADR-0270 п. 7)
        blinker: ['Стриб', 'Миг', 'Морг', 'Шуг', 'Скок', 'Зблиск', 'Прочерк', 'Перескок'], // п63.3 (Т.616): картка власника
        weaver: ['Джгут', 'Човник', 'Моток', 'Клубок', 'Кокон', 'Стібок', 'Петляр', 'Сукач'], // п70.3 (Т.668): картка власника
      });
      const all = ENEMY_ORDER.flatMap((k) => ENEMY_NAMES[k]);
      expect(new Set(all).size).toBe(all.length);
      expect(all.filter((n) => /[ая]$/.test(n))).toEqual([]);
    });

    it('enemyName: «<Тип> <ім’я>», за сідом — зсув пулу, за індексом — по колу без повторів, далі — номер кола', () => {
      for (const kind of ENEMY_ORDER) {
        for (const seed of [0, 1, 7, 123456, -5, 0xffffffff]) {
          const start = enemyNameStart(kind, seed);
          expect(start).toBeGreaterThanOrEqual(0);
          expect(start).toBeLessThan(8);
          const first = [...Array(8).keys()].map((i) => enemyName(kind, i, seed));
          expect(new Set(first).size).toBe(8);
          expect(first[0]).toBe(ENEMY_KINDS[kind].name + ' ' + ENEMY_NAMES[kind][start]);
          expect(enemyName(kind, 8, seed)).toBe(first[0] + ' 2');
          expect(enemyName(kind, 17, seed)).toBe(first[1] + ' 3');
        }
      }
      // той самий сід — те саме ім'я; сіди місій розводять імена (не завжди перше з пулу)
      expect(enemyName('demon', 0, 42)).toBe(enemyName('demon', 0, 42));
      const starts = new Set([...Array(64).keys()].map((s) => enemyNameStart('demon', s)));
      expect(starts.size).toBe(8);
      // типи зсуваються незалежно: на одному сіді не всі з одного місця пулу
      expect(new Set(ENEMY_ORDER.map((k) => enemyNameStart(k, 3))).size).toBeGreaterThan(1);
    });

    it('у бою без повторів: місії на різних загрозах і шість демонів поспіль — імена різні; бойовий RNG місії не зсунуто (штурм і Брама — assault.test.ts)', () => {
      for (let d = 1; d <= 30; d++) {
        for (const threat of [0, 30, 90]) {
          const g = geoOnDay(d);
          const m = createMission(g, 'u1', { threat });
          const names = m.state.units.filter((u) => u.side === 'alien').map((u) => u.name);
          expect(new Set(names).size).toBe(names.length);
          expect(m.state.rng()).toBe(mulberry32(missionSeed(g, 'u1'))());
        }
      }
      const six = makeEnemies(['demon', 'demon', 'demon', 'demon', 'demon', 'demon'], [...ALIEN_SPAWN, ...ALIEN_SPAWN], 99);
      expect(new Set(six.map((u) => u.name)).size).toBe(6);
    });
  });

  describe('п17.2: броня голема (ADR-0149 п. 5, 11; EARS 4)', () => {
    const soldier = (): Unit => makeUnit({ id: 's1', side: 'player', pos: { x: 1, y: 1 }, firingAccuracy: 0.9, weapon: RIFLE });

    it('влучання — на 2 менше; подія і число — після броні', () => {
      const g = makeEnemy('golem', 'a1', 0, { x: 4, y: 1 });
      // кидок 0 — влучання; кидок шкоди 0,99 → 6 (RIFLE 3–6)
      const st = duel(soldier(), g, seq(0, 0.99));
      const r = resolveAttack(st, 's1', 'a1', 'snap');
      expect(r.shots).toEqual([{ hit: true, damage: 4 }]);
      expect(g.hp).toBe(12);
      expect(st.log.at(-1)).toEqual({ type: 'shot', shooterId: 's1', targetId: 'a1', mode: 'snap', hit: true, damage: 4 });
    });

    it('шкода після броні — не менше 1', () => {
      const g = makeEnemy('golem', 'a1', 0, { x: 4, y: 1 });
      const weak = makeUnit({ id: 's1', side: 'player', pos: { x: 1, y: 1 }, firingAccuracy: 0.9, weapon: { ...RIFLE, damage: [1, 2] } });
      const st = duel(weak, g, seq(0, 0));
      expect(resolveAttack(st, 's1', 'a1', 'snap').shots[0]).toEqual({ hit: true, damage: 1 });
      expect(g.hp).toBe(15);
    });

    it('«Точний постріл»: множник — до броні (6 × 1,5 = 9 → 7)', () => {
      const g = makeEnemy('golem', 'a1', 0, { x: 4, y: 1 });
      const s = soldier();
      const st = createGame({ map: openMap(), units: [s, g], rng: seq(0, 0.99), roles: { s1: { role: 'sniper', used: false } } });
      expect(preciseShot(st, 's1', 'a1').shots[0]).toEqual({ hit: true, damage: 7 });
      expect(g.hp).toBe(9);
    });

    it('дозор оперативника по голему — теж мінус броня', () => {
      const s = soldier();
      const g = makeEnemy('golem', 'a1', 0, { x: 4, y: 1 });
      const st = duel(s, g, seq(0, 0.99));
      setOverwatch(st, 's1');
      endTurn(st);
      moveUnit(st, 'a1', [{ x: 4, y: 2 }]);
      const shot = st.log.find((e) => e.type === 'shot');
      expect(shot).toMatchObject({ shooterId: 's1', hit: true, damage: 4 });
    });

    it('граната б’є голема повною шкодою', () => {
      const s = soldier();
      const g = makeEnemy('golem', 'a1', 0, { x: 4, y: 1 });
      const st = createGame({ map: openMap(), units: [s, g], rng: seq(0.99), items: { s1: { medkit: false, grenade: true } } });
      expect(throwGrenade(st, 's1', { x: 4, y: 1 }).damage).toBe(5);
      expect(g.hp).toBe(11);
    });
  });

  describe('п17.2: режими зброї і ближній бій (ADR-0149 п. 10; EARS 3, 5)', () => {
    const target = (x: number, y: number): Unit => makeUnit({ id: 's1', side: 'player', pos: { x, y } });

    it('гончак б’є впритул (і по діагоналі), 3 AP, шанс 85 %', () => {
      const h = makeEnemy('hound', 'a1', 0, { x: 5, y: 5 });
      const st = duel(h, target(6, 6), seq(0.84, 0), 'alien');
      const r = resolveAttack(st, 'a1', 's1', 'snap');
      expect(r.shots).toEqual([{ hit: true, damage: 3 }]);
      expect(h.ap).toBe(11);
      const miss = duel(makeEnemy('hound', 'a1', 0, { x: 5, y: 5 }), target(5, 6), seq(0.85), 'alien');
      expect(resolveAttack(miss, 'a1', 's1', 'snap').shots[0].hit).toBe(false);
    });

    it('гончак не б’є далі сусідньої клітинки — причина українською', () => {
      const st = duel(makeEnemy('hound', 'a1', 0, { x: 5, y: 5 }), target(7, 5), seq(0), 'alien');
      expect(() => resolveAttack(st, 'a1', 's1', 'snap')).toThrow('Ціль не впритул: «Кігті» б’ють лише сусідню клітинку');
    });

    it('режим, якого немає у зброї, — відмова з причиною', () => {
      const hs = duel(makeEnemy('hound', 'a1', 0, { x: 5, y: 5 }), target(5, 6), seq(0), 'alien');
      expect(() => resolveAttack(hs, 'a1', 's1', 'auto')).toThrow('Зброя «Кігті» не має режиму «Черга»');
      expect(() => resolveAttack(hs, 'a1', 's1', 'aimed')).toThrow('Зброя «Кігті» не має режиму «Прицільний»');
      const es = duel(makeEnemy('eye', 'a1', 0, { x: 0, y: 0 }), target(10, 10), seq(0, 0), 'alien');
      expect(() => resolveAttack(es, 'a1', 's1', 'snap')).toThrow('Зброя «Промінь» не має режиму «Швидкий»');
      const r = resolveAttack(es, 'a1', 's1', 'aimed');
      expect(r.shots).toEqual([{ hit: true, damage: 3 }]);
    });

    it('око: дальність 16, шанс 0,65 × 1,15', () => {
      const e = makeEnemy('eye', 'a1', 0, { x: 0, y: 0 });
      const st = createGame({ map: openMap(20, 20), units: [e, target(16, 3)], rng: seq(0.747, 0), startingSide: 'alien' });
      expect(resolveAttack(st, 'a1', 's1', 'aimed').shots[0].hit).toBe(true);
      const far = createGame({
        map: openMap(20, 20),
        units: [makeEnemy('eye', 'a1', 0, { x: 0, y: 0 }), target(17, 3)],
        startingSide: 'alien',
      });
      expect(() => resolveAttack(far, 'a1', 's1', 'aimed')).toThrow('Ціль поза дальністю зброї');
    });

    it('дозор ока — прицільний профіль зі штрафом, подія з режимом aimed', () => {
      const e = makeEnemy('eye', 'a1', 0, { x: 0, y: 0 });
      const s = target(10, 0);
      const st = createGame({ map: openMap(), units: [e, s], rng: seq(0, 0), startingSide: 'alien' });
      setOverwatch(st, 'a1');
      endTurn(st);
      moveUnit(st, 's1', [{ x: 10, y: 1 }]);
      expect(st.log.find((x) => x.type === 'shot')).toMatchObject({ shooterId: 'a1', mode: 'aimed', hit: true, damage: 3 });
    });

    it('bestShootMode: лише режими зброї — гончак snap, око aimed, демон — як раніше', () => {
      const h = makeEnemy('hound', 'a1', 0, { x: 5, y: 5 });
      const s = target(5, 6);
      const st = duel(h, s, seq(0), 'alien');
      expect(bestShootMode(st, h, s)).toBe('snap');
      h.pos = { x: 5, y: 3 };
      expect(bestShootMode(st, h, s)).toBeNull();
      const e = makeEnemy('eye', 'a1', 0, { x: 0, y: 0 });
      const t2 = target(9, 9);
      const st2 = duel(e, t2, seq(0), 'alien');
      expect(bestShootMode(st2, e, t2)).toBe('aimed');
      e.ap = 4;
      expect(bestShootMode(st2, e, t2)).toBeNull();
      const d = makeEnemy('demon', 'a1', 0, { x: 0, y: 0 });
      const st3 = duel(d, t2, seq(0), 'alien');
      expect(bestShootMode(st3, d, t2)).toBe('auto');
    });
  });
});

// (колишній файл тесту)
// п29.3 (ADR-0237; ADR-0235 п. 12–13, EARS 4–5): «привид» — невидимий для сторони гравця, доки не вистрілить чи
// боєць не стане впритул; «заклинач» — «Оберіг» і лікування своїх, не стріляє; пороги 30 і 34, по одному на бій.
describe('enemies: enemies-p29-3', () => {
  const alwaysHit: RNG = () => 0;
  const alwaysMiss: RNG = () => 0.99;
  const openMap = (w = 20, h = 20, blocked: string[] = []): GameMap => ({ width: w, height: h, blocked: new Set(blocked) });
  const op = (id: string, pos: Vec2, hp = 10): Unit => makeUnit({ id, side: 'player', pos, hp, maxHp: hp });
  const at = (x: number, y: number): Vec2 => ({ x, y });

  function battle(units: Unit[], rng: RNG = alwaysMiss, side: 'player' | 'alien' = 'alien', map = openMap()): GameState {
    return createGame({ map, units, rng, startingSide: side });
  }
  function alienTurn(st: GameState): number {
    let n = 0;
    while (n < 200 && aiStep(st)) n++;
    return n;
  }
  function geoOnDay(day: number): GeoState {
    const g = createGeoGame({ seed: 9, spawnChance: 0 });
    g.minute = (day - 1) * 1440 + 600;
    g.probes.push({
      id: 'u1',
      kind: 'збирач',
      pos: { ...g.base },
      target: { ...g.base },
      detected: true,
      status: 'приземлився',
      landedTicksLeft: 8,
    });
    return g;
  }

  describe('п29.3: пороги й склад', () => {
    it('привид — з загрози 30, заклинач — з 34; нові типи — в кінці порядку; чемпіоном не стають', () => {
      expect(ENEMY_KINDS.shadow).toMatchObject({ name: 'Привид', hp: 7, ap: 12, accuracy: [0.6], fromThreat: 30 });
      expect(ENEMY_KINDS.caster).toMatchObject({ name: 'Заклинач', hp: 8, ap: 10, fromThreat: 34 });
      expect(kindsForThreat(29)).not.toContain('shadow');
      expect(kindsForThreat(30, true, false).slice(-1)).toEqual(['shadow']); // п70.3: Ткач — після них
      expect(kindsForThreat(33)).not.toContain('caster');
      expect(kindsForThreat(34, true, false).slice(-2)).toEqual(['shadow', 'caster']);
      expect(CHAMPION_ORDER).not.toContain('shadow');
      expect(CHAMPION_ORDER).not.toContain('caster');
    });

    // еталон — FNV-1a складу (юніти, наступне число RNG, брифінг) і Брами, виміряний на `main` `dc296d6` до п29.3
    // п70.3 (Т.668, ADR-0333 п. 13): загрози 27 і 29 — з Ткачем, їхні відбитки (третій і четвертий кожної доби) нові; 12 і 22 — ті самі
    it('нижче 24 — склад місії, а без Ткача й до 30 — Брами байт у байт як на `main` `dc296d6`', () => {
      const MAIN = [
        1719504888, 1677438227, 1592087523, 1592087523, 3906283053, 2855813546, 2161487901, 2161487901, 2357258019, 2568967884, 2568967884,
        2568967884, 1182850482, 2814247640, 1171610776, 1171610776, 2362913635, 550676095, 550676095, 550676095,
      ];
      const got: number[] = [];
      for (const day of [1, 3, 7, 12, 20])
        for (const threat of [12, 22, 27, 29]) {
          const m = createMission(geoOnDay(day), 'u1', { threat });
          const s = JSON.stringify(m.state.units.filter((u) => u.side === 'alien')) + ':' + m.state.rng() + ':' + m.briefing.aliens;
          got.push(textSeed(s));
        }
      expect(got).toEqual(MAIN);
      const gates = Array.from({ length: 40 }, (_, seed) => gateMix(kindsForThreat(29, true, false), seed, 8).join(','));
      expect(textSeed(gates.join(';'))).toBe(1898603205);
    });

    it('по одному привиду й заклиначу на бій (SOLO_KINDS); без них у складі — той самий масив пулу', () => {
      expect(SOLO_KINDS).toEqual(['shadow', 'caster', 'blinker', 'weaver']); // п63.2 (ADR-0323 п. 11): і Мерехтун; п70.2 (ADR-0333 п. 11): і Ткач
      const avail = kindsForThreat(40);
      expect(limitPool(avail, ['demon', 'hound'], 1)).toBe(avail);
      expect(limitPool(avail, ['demon', 'shadow'], 1)).not.toContain('shadow');
      expect(limitPool(avail, ['demon', 'shadow'], 1)).toContain('caster');
      expect(limitPool(avail, ['demon', 'caster', 'shadow'], 1)).toEqual(avail.filter((k) => k !== 'shadow' && k !== 'caster'));
      for (let seed = 0; seed < 200; seed++) {
        for (const kinds of [enemyMix(avail, 8, seed), gateMix(avail, seed, 9)]) {
          expect(kinds.filter((k) => k === 'shadow').length).toBeLessThanOrEqual(1);
          expect(kinds.filter((k) => k === 'caster').length).toBeLessThanOrEqual(1);
        }
      }
    });
  });

  describe('п29.3: «привид» (EARS 4; рішення власника «Пізня снайперка», «Видна до кінця + брифінг»)', () => {
    it('зброя: 3–6 на 10 клітинок, лише швидкий і прицільний', () => {
      expect(SHADOW_RIFLE).toMatchObject({ damage: [3, 6], range: 10, only: ['snap', 'aimed'] });
      expect(makeEnemy('shadow', 'a1', 0, at(0, 0)).weapon).toBe(SHADOW_RIFLE);
    });

    it('невидимий для гравця, доки не стріляв і ніхто не впритул; ворогам свій видимий; впритул — видно', () => {
      const s = makeEnemy('shadow', 'a1', 0, at(10, 5));
      const d = makeEnemy('demon', 'a2', 0, at(13, 7));
      const p = op('p1', at(10, 10));
      const st = battle([p, s, d], alwaysMiss, 'player');
      expect(hiddenFrom(st, s, 'player')).toBe(true);
      expect(hiddenFrom(st, s, 'alien')).toBe(false);
      expect(hiddenFrom(st, d, 'player')).toBe(false);
      expect(seenEnemies(st, 'player').map((u) => u.id)).toEqual(['a2']);
      expect(sideVisibleCells(st, 'player').has('10,5')).toBe(true); // клітинка видима — юніт ні
      p.pos = at(11, 6); // по діагоналі впритул
      expect(hiddenFrom(st, s, 'player')).toBe(false);
      expect(seenEnemies(st, 'player').map((u) => u.id)).toEqual(['a1', 'a2']);
      p.pos = at(12, 6);
      expect(hiddenFrom(st, s, 'player')).toBe(true);
      s.alive = false;
      expect(hiddenFrom(st, s, 'player')).toBe(false); // загиблий — не прихований
    });

    it('генератор упритул привида не викриває, цивільний і турель — викривають (ADR-0359)', () => {
      const s = makeEnemy('shadow', 'a1', 0, at(8, 10));
      const p = op('p1', at(3, 10));
      const gen = makeGenerator(at(9, 11));
      const st = battle([p, s, gen], alwaysMiss, 'player');
      expect(hiddenFrom(st, s, 'player')).toBe(true);
      expect(seenEnemies(st, 'player')).toEqual([]);
      const civ = Object.assign(makeCivilian(0), { pos: at(9, 9) });
      const withCiv = battle([p, s, gen, civ], alwaysMiss, 'player');
      expect(hiddenFrom(withCiv, s, 'player')).toBe(false);
      expect(seenEnemies(withCiv, 'player')).toEqual([s]);
      civ.alive = false;
      expect(hiddenFrom(withCiv, s, 'player')).toBe(true);
      const turret = Object.assign(op('t1', at(7, 11)), { turret: true });
      expect(hiddenFrom(battle([p, s, gen, turret], alwaysMiss, 'player'), s, 'player')).toBe(false);
    });

    it('постріл привида поруч із генератором — з невидимості: подія unveil, далі видно до кінця бою', () => {
      const s = makeEnemy('shadow', 'a1', 0, at(8, 10));
      const st = battle([op('p1', at(3, 10), 30), s, makeGenerator(at(9, 11))], alwaysMiss);
      resolveAttack(st, 'a1', 'p1', 'snap');
      expect(st.log.map((e) => e.type)).toEqual(['unveil', 'shot']);
      expect(seenEnemies(st, 'player')).toEqual([s]);
    });

    it('невидимий привид не закриває гравцеві огляд: ворог за ним видно', () => {
      const p = op('p1', at(2, 5));
      const s = makeEnemy('shadow', 'a1', 0, at(4, 5));
      const d = makeEnemy('demon', 'a2', 0, at(6, 5));
      const st = battle([p, s, d], alwaysMiss, 'player');
      expect(seenEnemies(st, 'player').map((u) => u.id)).toEqual(['a2']);
      s.revealed = true; // розкритий — закриває, як будь-який видимий юніт
      expect(seenEnemies(st, 'player').map((u) => u.id)).toEqual(['a1']);
    });

    it('перший постріл розкриває до кінця бою: подія unveil перед пострілом — один раз', () => {
      const p = op('p1', at(10, 10), 30);
      const s = makeEnemy('shadow', 'a1', 0, at(10, 4));
      const st = battle([p, s], alwaysMiss);
      resolveAttack(st, 'a1', 'p1', 'snap');
      expect(s.revealed).toBe(true);
      expect(st.log.map((e) => e.type)).toEqual(['unveil', 'shot']);
      expect(hiddenFrom(st, s, 'player')).toBe(false);
      resolveAttack(st, 'a1', 'p1', 'snap');
      expect(st.log.filter((e) => e.type === 'unveil')).toHaveLength(1);
    });

    it('постріл по бочці теж розкриває; інші типи подій unveil не дають', () => {
      const map: GameMap = { ...openMap(), barrels: new Set(['10,7']) };
      const s = makeEnemy('shadow', 'a1', 0, at(10, 4));
      const d = makeEnemy('demon', 'a2', 0, at(5, 4));
      const st = battle([op('p1', at(10, 15)), s, d], alwaysMiss, 'alien', map);
      resolveAttack(st, 'a2', 'p1', 'snap');
      expect(st.log.some((e) => e.type === 'unveil')).toBe(false);
      shootBarrel(st, 'a1', at(10, 7), 'snap');
      expect(st.log.filter((e) => e.type === 'unveil')).toEqual([{ type: 'unveil', unitId: 'a1' }]);
    });

    it('дозор гравця по невидимому привиду не стріляє; по розкритому — стріляє', () => {
      for (const revealed of [false, true]) {
        const p = op('p1', at(10, 10));
        const s = makeEnemy('shadow', 'a1', 0, at(10, 4));
        s.revealed = revealed;
        const st = battle([p, s], alwaysMiss, 'player');
        setOverwatch(st, 'p1');
        endTurn(st);
        moveUnit(st, 'a1', [at(11, 4)]);
        expect(st.log.some((e) => e.type === 'shot' && e.shooterId === 'p1')).toBe(revealed);
      }
    });

    it('граната б’є і невидимого привида (зона, а не ціль)', () => {
      const p = op('p1', at(10, 10));
      const s = makeEnemy('shadow', 'a1', 0, at(10, 6));
      const st = battle([p, s], alwaysHit, 'player');
      st.items = { p1: { medkit: false, grenade: true } };
      throwGrenade(st, 'p1', at(10, 6));
      expect(s.hp).toBeLessThan(7);
    });

    it('шлях гравця (туман, ADR-0081) планується крізь невидимого привида, рух зупиняється перед ним', () => {
      const p = op('p1', at(2, 5));
      const s = makeEnemy('shadow', 'a1', 0, at(4, 5));
      const st = battle([p, s], alwaysMiss, 'player', openMap(10, 10));
      const seen = sideVisibleCells(st, 'player');
      const path = findPath(st, p.pos, at(6, 5), 2000, seen) as Vec2[];
      expect(path.map((c) => c.x + ',' + c.y)).toContain('4,5');
      expect(reachableCells(st, p.pos, 6, seen).has('4,5')).toBe(true);
      s.revealed = true;
      expect(reachableCells(st, p.pos, 6, sideVisibleCells(st, 'player')).has('4,5')).toBe(false);
      s.revealed = false;
      moveUnit(st, 'p1', path, true);
      expect(p.pos).toEqual(at(3, 5));
    });

    it('ШІ: ходить, як демон — бачить бійця в дальності — стріляє і розкривається', () => {
      const p = op('p1', at(10, 12), 30);
      const s = makeEnemy('shadow', 'a1', 0, at(10, 4));
      const st = battle([p, s], alwaysMiss);
      alienTurn(st);
      expect(st.log.some((e) => e.type === 'shot' && e.shooterId === 'a1')).toBe(true);
      expect(s.revealed).toBe(true);
    });
  });

  describe('п29.3: «заклинач» (EARS 5; рішення власника «Як в ADR», «Привид і «Оберіг»»)', () => {
    it('числа: «Оберіг» 4, лікування +3, радіус 6, 4 AP; не стріляє і не стає в дозор', () => {
      expect([WARD_AMOUNT, MEND_AMOUNT, CAST_RANGE, CAST_AP_COST]).toEqual([4, 3, 6, 4]);
      expect(CASTER_FOCUS.range).toBe(CAST_RANGE);
      const c = makeEnemy('caster', 'a1', 0, at(5, 5));
      const st = battle([op('p1', at(5, 8)), c]);
      expect(() => resolveAttack(st, 'a1', 'p1', 'snap')).toThrow('Заклинач не стріляє');
      expect(() => setOverwatch(st, 'a1')).toThrow('Заклинач не стає в дозор');
      expect(() => shootBarrel({ ...st, map: { ...st.map, barrels: new Set(['5,6']) } }, 'a1', at(5, 6), 'snap')).toThrow(
        'Заклинач не стріляє'
      );
    });

    it('«Оберіг» поглинає шкоду пострілу після броні, подія ward_hit — перед шкодою; вичерпався — знято', () => {
      const c = makeEnemy('caster', 'a1', 0, at(5, 5));
      const g = makeEnemy('golem', 'a2', 0, at(5, 7));
      const p = op('p1', at(5, 12));
      const st = battle([p, c, g], alwaysHit);
      castWard(st, 'a1', 'a2');
      expect([g.ward, g.wardBy, c.ap]).toEqual([4, 'a1', 10 - CAST_AP_COST]);
      expect(wardActive(st, 'a1')).toBe(true);
      endTurn(st);
      resolveAttack(st, 'p1', 'a2', 'snap'); // «Гарт» 3 (rng 0) − броня 2 = 1 → «Оберіг» 4 → 3
      const hit = st.log.slice(-2);
      expect(hit[0]).toEqual({ type: 'ward_hit', unitId: 'a2', absorbed: 1, left: 3 });
      expect(hit[1]).toMatchObject({ type: 'shot', damage: 0 });
      expect(g.hp).toBe(16);
      g.ward = 1;
      resolveAttack(st, 'p1', 'a2', 'snap');
      expect(g.ward).toBeUndefined();
      expect(g.wardBy).toBeUndefined();
      expect(wardActive(st, 'a1')).toBe(false);
    });

    it('«Оберіг» — і на вибух гранати (після «Щита»), до смертей', () => {
      const c = makeEnemy('caster', 'a1', 0, at(5, 2));
      const d = makeEnemy('demon', 'a2', 0, at(5, 6));
      const p = op('p1', at(5, 10));
      const st = battle([p, c, d], alwaysHit);
      castWard(st, 'a1', 'a2');
      endTurn(st);
      st.items = { p1: { medkit: false, grenade: true } };
      throwGrenade(st, 'p1', at(5, 6)); // шкода 3 — уся в «Оберіг»
      const g = st.log.find((e) => e.type === 'grenade');
      expect(g).toMatchObject({ hits: [{ unitId: 'a2', damage: 0 }] });
      expect(st.log.some((e) => e.type === 'ward_hit' && e.unitId === 'a2' && e.absorbed === 3)).toBe(true);
      expect(d.hp).toBe(10);
    });

    it('один активний «Оберіг» на заклинача; на цілі з «Оберегом» — ні; перевірки чар', () => {
      const c = makeEnemy('caster', 'a1', 0, at(5, 5));
      const d1 = makeEnemy('demon', 'a2', 0, at(5, 7));
      const d2 = makeEnemy('demon', 'a3', 0, at(5, 12));
      const st = battle([op('p1', at(15, 15)), c, d1, d2]);
      expect(() => castWard(st, 'a1', 'a3')).toThrow('поза радіусом');
      expect(() => castWard(st, 'a1', 'a1')).toThrow('іншого свого');
      expect(() => castWard(st, 'a1', 'p1')).toThrow('іншого свого');
      expect(() => castWard(st, 'a2', 'a1')).toThrow('Чаклує лише заклинач');
      castWard(st, 'a1', 'a2');
      d2.pos = at(5, 9);
      expect(() => castWard(st, 'a1', 'a3')).toThrow('вже стоїть');
      c.ap = 1;
      expect(() => castMend(st, 'a1', 'a2')).toThrow('Недостатньо');
    });

    it('лікування: +3 до maxHp, раз на хід; не поранений — ні', () => {
      const c = makeEnemy('caster', 'a1', 0, at(5, 5));
      const d = makeEnemy('demon', 'a2', 0, at(5, 7));
      const st = battle([op('p1', at(15, 15)), c, d]);
      expect(() => castMend(st, 'a1', 'a2')).toThrow('не поранена');
      d.hp = 9;
      expect(castMend(st, 'a1', 'a2')).toEqual({ healed: 1 });
      expect(mendedThisTurn(st, 'a1')).toBe(true);
      d.hp = 2;
      expect(() => castMend(st, 'a1', 'a2')).toThrow('уже лікував');
      endTurn(st);
      endTurn(st);
      expect(mendedThisTurn(st, 'a1')).toBe(false);
      expect(castMend(st, 'a1', 'a2')).toEqual({ healed: MEND_AMOUNT });
      expect(st.log.slice(-1)).toEqual([{ type: 'mend', unitId: 'a1', targetId: 'a2', healed: 3 }]);
    });

    it('ШІ: лікує найбільш пораненого свого, «Оберіг» — найближчому до бійців, не стріляє', () => {
      const c = makeEnemy('caster', 'a1', 0, at(10, 2));
      const d1 = makeEnemy('demon', 'a2', 0, at(8, 4));
      const d2 = makeEnemy('demon', 'a3', 0, at(12, 6));
      d1.hp = 4;
      d2.hp = 9;
      const p = op('p1', at(12, 14), 30);
      const st = battle([p, c, d1, d2]);
      alienTurn(st);
      const mine = st.log.filter(
        (e) => (e.type === 'mend' || e.type === 'ward' || e.type === 'shot') && 'unitId' in e && e.unitId === 'a1'
      );
      expect(mine[0]).toEqual({ type: 'mend', unitId: 'a1', targetId: 'a2', healed: 3 });
      expect(mine[1]).toEqual({ type: 'ward', unitId: 'a1', targetId: 'a3', amount: WARD_AMOUNT });
      expect(st.log.some((e) => e.type === 'shot' && e.shooterId === 'a1')).toBe(false);
      expect(c.overwatch).toBe(false);
    });

    it('ШІ: свої є, бійців не видно — стоїть (без дозору)', () => {
      const c = makeEnemy('caster', 'a1', 0, at(2, 2));
      const d = makeEnemy('demon', 'a2', 0, at(3, 2));
      const st = battle([op('p1', at(18, 18)), c, d], alwaysMiss, 'alien', openMap(20, 20, ['10,9', '10,10', '10,11', '9,10', '11,10']));
      st.units[0].pos = at(19, 19);
      const before = { ...c.pos };
      // огляд 12 не дістає (19,19) з (2,2)
      alienTurn(st);
      expect(c.pos).toEqual(before);
      expect(c.overwatch).toBe(false);
    });

    it('ШІ: лишився сам — раз відходить поза огляд бійців, потім іде до них (бій не стоїть)', () => {
      const c = makeEnemy('caster', 'a1', 0, at(10, 8));
      const p = op('p1', at(10, 12));
      const map = openMap(20, 20, ['9,5', '10,5', '11,5', '8,5', '12,5']);
      const st = battle([p, c], alwaysMiss, 'alien', map);
      alienTurn(st);
      expect(c.retreat).toBe('on');
      const hidden = { ...c.pos };
      expect(hidden).not.toEqual(at(10, 8));
      for (let t = 0; t < 6 && c.retreat !== 'done'; t++) {
        endTurn(st);
        endTurn(st);
        alienTurn(st);
      }
      expect(c.retreat).toBe('done');
      expect(Math.max(Math.abs(c.pos.x - p.pos.x), Math.abs(c.pos.y - p.pos.y))).toBeLessThan(
        Math.max(Math.abs(hidden.x - p.pos.x), Math.abs(hidden.y - p.pos.y))
      );
    });

    it('засідка: заклинач стоїть без дозору; склад місії з загрози 34 — заклинач трапляється', () => {
      const c = makeEnemy('caster', 'a1', 0, at(10, 10));
      c.ambush = true;
      const st = battle([op('p1', at(1, 1)), c, makeEnemy('demon', 'a2', 0, at(18, 18))], alwaysMiss, 'alien', openMap(20, 20));
      st.units[0].pos = at(0, 0);
      st.units[0].alive = true;
      const n = alienTurn(st);
      expect(c.overwatch).toBe(false);
      expect(n).toBeLessThan(200);
      let found = false;
      for (let d = 1; d <= 25 && !found; d++)
        found = createMission(geoOnDay(d), 'u1', { threat: 34 }).state.units.some((u) => enemyKind(u) === 'caster');
      expect(found).toBe(true);
    });
  });

  // аудит PR #612: заклинач-засідник без дозору; дозором не стріляє; unveil — лише з невидимості; укриття — без заклинача
  describe('п29.3: виправлення аудиту PR #612', () => {
    it('засідка зі складу місії: заклинач-засідник — ambush без дозору', () => {
      let found = 0;
      for (let seed = 1; seed <= 6 && found === 0; seed++)
        for (let day = 1; day <= 20; day++) {
          const g = createGeoGame({ seed, spawnChance: 0 });
          g.minute = (day - 1) * 1440 + 600;
          g.probes.push({
            id: 'u1',
            kind: 'збирач',
            pos: { ...g.base },
            target: { ...g.base },
            detected: true,
            status: 'приземлився',
            landedTicksLeft: 8,
          });
          for (const u of createMission(g, 'u1', { threat: 40 }).state.units)
            if (u.kind === 'caster' && u.ambush === true) {
              found++;
              expect(u.overwatch).toBe(false);
            }
        }
      expect(found).toBeGreaterThan(0);
    });

    it('заклинач і підривник з дозором (поставленим напряму) не стріляють по тому, хто рухається', () => {
      for (const kind of ['caster', 'bomber'] as const) {
        const w = makeEnemy(kind, 'a1', 0, at(5, 2));
        w.overwatch = true;
        w.dmgBonus = 1;
        const st = battle([op('p1', at(5, 8)), w], alwaysHit, 'player');
        moveUnit(st, 'p1', [at(5, 7)]);
        expect(st.log.some((e) => e.type === 'shot')).toBe(false);
      }
    });

    it('unveil — лише коли привид у мить пострілу невидимий: впритул до бійця — без події, але розкритий', () => {
      const s = makeEnemy('shadow', 'a1', 0, at(5, 5));
      const st = battle([op('p1', at(5, 6), 30), s]);
      resolveAttack(st, 'a1', 'p1', 'snap');
      expect(st.log.some((e) => e.type === 'unveil')).toBe(false);
      expect(s.revealed).toBe(true);
    });

    it('coverRank: від заклинача укриття не рахується (не стріляє)', async () => {
      const { coverRank, COVER_SCORE } = await import('./ai-utils');
      const p = op('p1', at(5, 5));
      const c = makeEnemy('caster', 'a1', 0, at(5, 2));
      const st = battle([p, c]);
      expect(coverRank(st, p, p.pos, [c])).toBe(COVER_SCORE.out);
    });
  });
});

// (колишній файл тесту)
// п29.2 (ADR-0236; ADR-0235 п. 9–11, EARS 1–3): «рій» трутнів і «підривник» — пороги загрози, склад місій,
// зграя поруч зі своїм місцем, вибух підривника (сам, після смерті, ланцюгом), ШІ обох, трофеї.
describe('enemies: enemies-p29', () => {
  const alwaysHit: RNG = () => 0;
  const alwaysMiss: RNG = () => 0.99;
  const openMap = (w = 20, h = 20, blocked: string[] = []): GameMap => ({ width: w, height: h, blocked: new Set(blocked) });
  const op = (id: string, pos: Vec2, hp = 10): Unit => makeUnit({ id, side: 'player', pos, hp, maxHp: hp });
  const at = (x: number, y: number): Vec2 => ({ x, y });

  function battle(units: Unit[], rng: RNG = alwaysMiss, side: 'player' | 'alien' = 'alien', map = openMap()): GameState {
    return createGame({ map, units, rng, startingSide: side });
  }
  function alienTurn(st: GameState): number {
    let n = 0;
    while (n < 200 && aiStep(st)) n++;
    return n;
  }
  // Геосцена з приземленим зондом u1 (як geoOnDay у enemies.test.ts).
  function geoOnDay(day: number): GeoState {
    const g = createGeoGame({ seed: 9, spawnChance: 0 });
    g.minute = (day - 1) * 1440 + 600;
    g.probes.push({
      id: 'u1',
      kind: 'збирач',
      pos: { ...g.base },
      target: { ...g.base },
      detected: true,
      status: 'приземлився',
      landedTicksLeft: 8,
    });
    return g;
  }

  const isBase = (k: EnemyKind): boolean => (BASE_KINDS as readonly EnemyKind[]).includes(k);

  describe('п29.2: пороги й склад (EARS 1)', () => {
    it('рій — з загрози 12, підривник — з 22; нижче 12 — лише чотири типи Фази 17', () => {
      expect(ENEMY_KINDS.swarm.fromThreat).toBe(12);
      expect(ENEMY_KINDS.bomber.fromThreat).toBe(22);
      for (let t = 0; t < 12; t++) expect(kindsForThreat(t).every((k) => isBase(k))).toBe(true);
      expect(kindsForThreat(12)).toContain('swarm');
      expect(kindsForThreat(21)).not.toContain('bomber');
      expect(kindsForThreat(22)).toContain('bomber');
    });

    it('нижче порога рою склад місії — лише старі типи, ворогів стільки, скільки місць (як до п29.2)', () => {
      for (const [day, threat] of [
        [1, 0],
        [3, 8],
        [7, 11],
        [12, 11],
      ]) {
        const g = geoOnDay(day);
        const id = 'u1';
        const m = createMission(g, id, { threat });
        const aliens = m.state.units.filter((u) => u.side === 'alien');
        expect(aliens.every((u) => isBase(enemyKind(u)))).toBe(true);
        expect(aliens.map((u) => u.id)).toEqual(aliens.map((_, i) => 'a' + (i + 1)));
        expect(m.briefing.aliens).toBe(aliens.length);
        expect(aliens.map((u) => enemyKind(u))).toEqual(enemyMix(kindsForThreat(threat), aliens.length, missionSeed(g, id)));
      }
    });

    // аудит PR #611: еталон — FNV-1a складу (юніти, наступне число RNG, брифінг), виміряний на `main` `b799319` до п29.2
    it('нижче 12 — склад місії й Брами байт у байт як на `main` `b799319` (еталон FNV-1a)', () => {
      const MAIN = [2607616808, 2894622317, 2889229855, 3632360328, 75839527, 679490440, 1580468240, 238338535, 757140938, 2362913635];
      const got: number[] = [];
      for (const day of [1, 3, 7, 12, 20])
        for (const threat of [0, 5, 8, 11]) {
          const m = createMission(geoOnDay(day), 'u1', { threat });
          const s = JSON.stringify(m.state.units.filter((u) => u.side === 'alien')) + ':' + m.state.rng() + ':' + m.briefing.aliens;
          got.push(textSeed(s));
        }
      expect(got).toEqual(MAIN.flatMap((h) => [h, h])); // загроза 0 і 5 (8 і 11) — той самий набір типів
      const gates = Array.from({ length: 40 }, (_, seed) => gateMix(kindsForThreat(11), seed, 8).join(','));
      expect(textSeed(gates.join(';'))).toBe(2349195680);
    });

    it('зграя — одна на бій (SWARM_LIMIT) у місії, Брамі й «Серці»; пул без зграї, коли вона вже є', () => {
      expect(SWARM_LIMIT).toBe(1);
      expect(limitPool(kindsForThreat(30), ['demon', 'swarm'], 1)).not.toContain('swarm');
      const avail = kindsForThreat(30);
      expect(limitPool(avail, ['demon'], 1)).toBe(avail); // той самий масив — витягання як до п29.2
      let swarms = 0;
      for (let seed = 0; seed < 300; seed++) {
        const mix = enemyMix(kindsForThreat(40), 6, seed);
        expect(mix.filter((k) => k === 'swarm').length).toBeLessThanOrEqual(SWARM_LIMIT);
        expect(gateMix(kindsForThreat(40), seed, 8).filter((k) => k === 'swarm').length).toBeLessThanOrEqual(SWARM_LIMIT);
        if (mix.includes('swarm')) swarms++;
      }
      expect(swarms).toBeGreaterThan(0);
    });

    it('Брама: по одному — чотири типи Фази 17, нові — лише серед решти', () => {
      for (let seed = 0; seed < 50; seed++) {
        const kinds = gateMix(kindsForThreat(40), seed);
        expect(kinds.slice(0, 4)).toEqual(BASE_KINDS);
      }
    });

    it('п75.2 (ADR-0352 п. 1, 3): трофейні типи — рівно десять типів складу місій тим самим порядком; боси й культист — ні', () => {
      expect(TROPHY_KINDS).toEqual(ENEMY_ORDER);
      expect((Object.keys(ENEMY_KINDS) as EnemyKind[]).filter((k) => !isTrophyKind(k)).sort()).toEqual([...BOSS_KINDS, 'cultist'].sort());
    });
  });

  describe('п29.2: «рій» трутнів (EARS 2; рішення власника «Легкий рій»)', () => {
    it('числа: HP 3, AP 12, жало 1–3 на 5 клітинок лише швидким пострілом за 2 AP, точність 0,55; ім’я «Трутень …»', () => {
      const d = makeEnemy('swarm', 'a1', 0, at(3, 3), 7);
      expect([d.hp, d.maxHp, d.ap, d.maxAp, d.firingAccuracy, d.kind]).toEqual([3, 3, 12, 12, 0.55, 'swarm']);
      expect(d.weapon).toBe(SWARM_STING);
      expect(SWARM_STING).toMatchObject({ damage: [1, 3], range: 5, only: ['snap'] });
      expect(SWARM_STING.modes.snap.apCost).toBe(2);
      expect(d.name).toBe(enemyName('swarm', 0, 7));
      expect(d.name.startsWith('Трутень ')).toBe(true);
    });

    it('місце зграї — три трутні: перший на місці, решта — на вільних клітинках поруч; id підряд', () => {
      const map = openMap(10, 10, ['4,3']);
      const us = makeEnemies(['demon', 'swarm', 'hound'], [at(1, 1), at(4, 4), at(8, 8)], 0, { map, from: at(0, 0), avoid: [at(5, 5)] });
      expect(us.map((u) => u.id)).toEqual(['a1', 'a2', 'a3', 'a4', 'a5']);
      expect(us.map((u) => enemyKind(u))).toEqual(['demon', 'swarm', 'swarm', 'swarm', 'hound']);
      expect(SWARM_SIZE).toBe(3);
      const drones = us.filter((u) => u.kind === 'swarm');
      expect(drones[0].pos).toEqual(at(4, 4));
      for (const d of drones.slice(1)) {
        expect(distance(d.pos, at(4, 4))).toBe(1);
        expect(isImpassable(map, d.pos)).toBe(false);
        expect(d.pos).not.toEqual(at(5, 5)); // avoid
      }
      expect(new Set(drones.map((d) => d.name)).size).toBe(3);
      // без поля — лише перший трутень місця
      expect(makeEnemies(['swarm'], [at(4, 4)]).length).toBe(1);
    });

    it('swarmCells: кільце 1, потім 2; поза мапою, стіни й зайняті — пропуск; вільних менше — менше клітинок', () => {
      const map = openMap(3, 3, ['1,0', '0,1', '2,1', '1,2', '0,0', '2,0', '0,2']);
      expect(swarmCells(map, at(1, 1), [], 2)).toEqual([at(2, 2)]);
      expect(swarmCells(openMap(5, 5), at(0, 0), [at(1, 0)], 2)).toEqual([at(0, 1), at(1, 1)]);
      const far = swarmCells(openMap(5, 5, ['1,0', '0,1', '1,1']), at(0, 0), [], 2);
      expect(far.every((c) => distance(c, at(0, 0)) === 2)).toBe(true);
    });

    // ADR-0377 п. 7 (#1397): трутень на клітинці без шляху від загону лишав бій без кінця.
    describe('зграя складу бою — лише на клітинках, досяжних від загону', () => {
      const line = (x: number, ys: number[]): string[] => ys.map((y) => x + ',' + y);
      const drones = (map: GameMap, place: Vec2, avoid: Vec2[] = []): Vec2[] =>
        makeEnemies(['swarm'], [place], 0, { map, from: at(0, 0), avoid }).map((u) => u.pos);

      it('кишеня поруч із місцем — пропуск: трутень стає на досяжну клітинку того самого чи дальшого кільця', () => {
        // кишеня (3, 3): перша за порядком клітинка кільця 1 навколо (4, 4), закрита з чотирьох боків
        const pocket = openMap(9, 9, ['3,2', '2,3', '4,3', '3,4']);
        expect(swarmCells(pocket, at(4, 4), [], 2)).toEqual([at(3, 3), at(5, 3)]); // «Гніздо» досяжності не питає
        expect(drones(pocket, at(4, 4))).toEqual([at(4, 4), at(5, 3), at(5, 4)]);
      });

      it('два кільця зайнято — кільця далі, доки не набереться три', () => {
        const ring = (r: number): Vec2[] =>
          Array.from({ length: 11 * 11 }, (_, i) => at(i % 11, Math.floor(i / 11))).filter((c) => distance(c, at(5, 5)) === r);
        const map = openMap(11, 11);
        for (const r of [3, 4, 5]) {
          const busy = Array.from({ length: r - 1 }, (_, i) => ring(i + 1)).flat();
          const got = drones(map, at(5, 5), busy);
          expect(got[0]).toEqual(at(5, 5));
          expect(got.slice(1).map((c) => distance(c, at(5, 5)))).toEqual([r, r]);
        }
      });

      it('саме місце недосяжне — усі три навколо нього, на досяжних клітинках', () => {
        const map = openMap(9, 9, ['3,4', '5,4', '4,3', '4,5']);
        const got = drones(map, at(4, 4));
        expect(got).toEqual([at(3, 3), at(5, 3), at(3, 5)]);
      });

      it('досяжного місця менше ніж на трьох (стіна через усю мапу) — трутнів менше, а не за стіною', () => {
        const map = openMap(9, 3, line(2, [0, 1, 2]));
        expect(drones(map, at(1, 1), [at(0, 0), at(0, 1), at(0, 2), at(1, 0)])).toEqual([at(1, 1), at(1, 2)]);
      });
    });

    it('сектори: три трутні йдуть до цілі з різних боків і стріляють раз за хід кожен', () => {
      const t = op('s1', at(10, 10), 30);
      const drones = [at(2, 10), at(2, 9), at(2, 11)].map((p, i) => makeEnemy('swarm', 'a' + (i + 1), i, p));
      const st = battle([t, ...drones], alwaysMiss);
      alienTurn(st);
      const shots = st.log.filter((e) => e.type === 'shot');
      expect(shots.map((e) => (e.type === 'shot' ? e.shooterId : '')).sort()).toEqual(['a1', 'a2', 'a3']);
      for (const d of drones) expect(distance(d.pos, t.pos)).toBeLessThanOrEqual(SWARM_STING.range);
      // різні боки: напрямки від цілі до трутнів — не однакові
      const dirs = new Set(drones.map((d) => Math.sign(d.pos.x - 10) + ',' + Math.sign(d.pos.y - 10)));
      expect(dirs.size).toBe(3);
    });

    it('swarmSpot: сектор k від напрямку «ціль → перший трутень» на відстані SWARM_RING', () => {
      expect(swarmSpot(at(10, 10), at(2, 10), 0)).toEqual(at(10 - SWARM_RING, 10));
      expect(swarmSpot(at(10, 10), at(2, 10), 1)).toEqual(at(10 + SWARM_RING, 10 - SWARM_RING));
      expect(swarmSpot(at(10, 10), at(2, 10), 2)).toEqual(at(10 + SWARM_RING, 10 + SWARM_RING));
      // k ≥ 3 — k · 3 восьмих: k = 3 — 9 % 8 = 1 → (1, 1); перший трутень на цілі — напрям (1, 0)
      expect(swarmSpot(at(10, 10), at(10, 10), 3)).toEqual(at(10 + SWARM_RING, 10 + SWARM_RING));
    });

    it('аудит PR #611: по бочці трутень теж стріляє лише раз за хід', () => {
      const map: GameMap = { ...openMap(), barrels: new Set(['10,6']), low: new Set(['10,6']) };
      const d = makeEnemy('swarm', 'a1', 0, at(10, 2));
      const st = createGame({ map, units: [d, op('s1', at(10, 7), 30), op('s2', at(11, 6), 30)], rng: alwaysMiss, startingSide: 'alien' });
      alienTurn(st);
      const fired = st.log.filter((e) => (e.type === 'barrel_shot' || e.type === 'shot') && e.shooterId === 'a1');
      expect(fired).toHaveLength(1);
      expect(fired[0].type).toBe('barrel_shot');
    });

    it('нікого не видно — трутень стає в дозор (як демон); бачить, але не дістає — іде ближче', () => {
      const d = makeEnemy('swarm', 'a1', 0, at(1, 1));
      const st = battle([d, op('s1', at(18, 18))]);
      alienTurn(st);
      expect(d.overwatch).toBe(true);
      const d2 = makeEnemy('swarm', 'a1', 0, at(1, 10));
      const st2 = battle([d2, op('s1', at(12, 10))]);
      alienTurn(st2);
      expect(distance(d2.pos, at(12, 10))).toBeLessThan(11);
    });
  });

  describe('п29.2: «підривник» (EARS 3; рішення власника «Швидкий, як гончак»)', () => {
    it('числа: HP 6, AP 14, заряд — шкода гранати впритул; не стріляє й не стає в дозор', () => {
      const b = makeEnemy('bomber', 'a1', 0, at(3, 3));
      expect([b.hp, b.ap, b.kind, b.weapon]).toEqual([6, 14, 'bomber', BOMBER_CHARGE]);
      expect(BOMBER_CHARGE.damage).toEqual(GRENADE_DAMAGE);
      expect(b.name.startsWith('Підривник ')).toBe(true);
      const st = battle([b, op('s1', at(3, 4))]);
      expect(() => resolveAttack(st, 'a1', 's1', 'snap')).toThrow('Підривник не стріляє');
      expect(() => setOverwatch(st, 'a1')).toThrow('Підривник не стає в дозор');
    });

    it('detonate: гине сам, хрест із п’яти клітинок б’є всіх, і своїх; один кидок RNG; убивства — лише по іншій стороні', () => {
      const b = makeEnemy('bomber', 'a1', 0, at(5, 5));
      const s1 = op('s1', at(5, 4), 3);
      const s2 = op('s2', at(6, 6), 10); // по діагоналі — поза хрестом
      const ally = makeEnemy('demon', 'a2', 0, at(4, 5));
      let calls = 0;
      const st = battle([b, s1, s2, ally], () => {
        calls++;
        return 0.99; // шкода 5
      });
      detonate(st, 'a1');
      expect(calls).toBe(1);
      expect(b.alive).toBe(false);
      expect([s1.alive, s1.hp, s2.hp, ally.hp]).toEqual([false, 0, 10, 5]);
      expect(b.ap).toBe(ENEMY_KINDS.bomber.ap - BOMB_AP_COST);
      expect(b.kills).toBe(1);
      const ev = st.log.find((e) => e.type === 'grenade');
      expect(ev).toMatchObject({ unitId: 'a1', center: at(5, 5), bomb: true });
      expect(st.log.map((e) => e.type)).toEqual(['death', 'death', 'grenade']);
      expect(grenadeZone(at(5, 5))).toHaveLength(5);
    });

    it('аудит PR #611: «Попіл» виводку (dmgBonus) — і до шкоди вибуху, як у меню на ворогові', () => {
      const b = makeEnemy('bomber', 'a1', 0, at(5, 5));
      b.dmgBonus = 1;
      const s = op('s1', at(5, 6), 20);
      const st = battle([b, s], () => 0); // мінімальна шкода 3
      detonate(st, 'a1');
      expect(s.hp).toBe(20 - GRENADE_DAMAGE[0] - 1);
    });

    it('detonate: лише підривник, лише в його хід, з AP', () => {
      const b = makeEnemy('bomber', 'a1', 0, at(5, 5));
      const d = makeEnemy('demon', 'a2', 0, at(1, 1));
      const st = battle([b, d, op('s1', at(5, 6))]);
      expect(() => detonate(st, 'a2')).toThrow('Вибухає лише підривник');
      b.ap = 0;
      expect(() => detonate(st, 'a1')).toThrow('Недостатньо очок дій');
      const st2 = battle([makeEnemy('bomber', 'a1', 0, at(5, 5)), op('s1', at(5, 6))], alwaysMiss, 'player');
      expect(() => detonate(st2, 'a1')).toThrow();
    });

    it('убитий пострілом здалеку — вибухає серед своїх (подія після пострілу)', () => {
      const b = makeEnemy('bomber', 'a1', 0, at(10, 5));
      b.hp = 1;
      const ally = makeEnemy('demon', 'a2', 0, at(10, 6));
      const s = op('s1', at(2, 5));
      const st = battle([s, b, ally], alwaysHit, 'player');
      resolveAttack(st, 's1', 'a1', 'snap');
      expect(b.alive).toBe(false);
      expect(ally.hp).toBe(10 - GRENADE_DAMAGE[0]);
      const types = st.log.map((e) => e.type);
      expect(types.indexOf('grenade')).toBeGreaterThan(types.indexOf('shot'));
      expect(s.kills).toBe(1); // підривник — убивство стрільця; його вибух — не стрільцеві
    });

    it('ланцюг: граната вбиває підривника — він вибухає й підриває сусіднього підривника і бочку', () => {
      const b1 = makeEnemy('bomber', 'a1', 0, at(10, 5));
      const b2 = makeEnemy('bomber', 'a2', 1, at(11, 5));
      b1.hp = 1;
      b2.hp = 1;
      const map: GameMap = { ...openMap(), barrels: new Set(['10,6']), low: new Set(['10,6']) };
      const s = op('s1', at(6, 5));
      const st = createGame({ map, units: [s, b1, b2], rng: alwaysMiss, items: { s1: { medkit: false, grenade: true } } });
      throwGrenade(st, 's1', at(9, 5));
      expect([b1.alive, b2.alive, b1.blasted, b2.blasted]).toEqual([false, false, true, true]);
      const bombs = st.log.filter((e) => e.type === 'grenade' && e.bomb === true);
      expect(bombs).toHaveLength(2);
      expect(st.log.some((e) => e.type === 'grenade' && e.barrel === true)).toBe(true);
      expect(st.map.barrels?.has('10,6')).toBe(false);
    });

    it('ШІ: біжить до найближчого бійця на клітинку поруч по стороні й вибухає тим самим ходом', () => {
      const b = makeEnemy('bomber', 'a1', 0, at(2, 5));
      const s = op('s1', at(12, 5), 20);
      const st = battle([b, s, op('s2', at(19, 19))], alwaysMiss);
      alienTurn(st);
      expect(b.alive).toBe(false);
      expect(Math.abs(b.pos.x - 12) + Math.abs(b.pos.y - 5)).toBe(1);
      expect(s.hp).toBeLessThan(20);
      expect(st.log.some((e) => e.type === 'overwatch')).toBe(false);
    });

    it('ШІ: далеко — бігом і лишає AP на вибух; нікого не видно — патруль без дозору', () => {
      const b = makeEnemy('bomber', 'a1', 0, at(0, 0));
      b.maxAp = 5; // бійця видно (10 клітинок), але за хід не дійти
      const st = battle([b, op('s1', at(0, 10))]);
      alienTurn(st);
      expect(b.alive).toBe(true);
      expect(b.ap).toBe(BOMB_AP_COST);
      expect(b.pos).toEqual(at(0, 4));
      const lone = makeEnemy('bomber', 'a1', 0, at(0, 0));
      const st2 = battle([lone, op('s1', at(19, 19))]);
      expect(alienTurn(st2)).toBe(0);
      expect(lone.overwatch).toBe(false);
      endTurn(st2);
    });

    it('засідка: підривник дозору не тримає', () => {
      const b = makeEnemy('bomber', 'a1', 0, at(0, 0));
      b.ambush = true;
      const st = battle([b, op('s1', at(19, 19))]);
      alienTurn(st);
      expect(b.overwatch).toBe(false);
    });
  });
});
