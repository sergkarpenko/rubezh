// П13.3 (ADR-0067): юніт-тести драйвера авто-бою (src/ui/auto-battle.ts) —
// міграція demo.test.ts (пR.2, П6.16) з переробкою на РЕАЛЬНЕ ядро: замість
// стабів DemoSteps/animsFromEvents/missionOutcome — справжні модулі на
// мінімальних GameState (createGame/makeUnit, фіксований сід mulberry32,
// ADR-0003). Еквівалентність DemoSteps ↔ autoBattle байт-у-байт (крім «Якоря» й «Гнізда» з «Позицією», #1073) покрита в
// bot.test.ts (П6.16); DOM-флоу кнопки «Авто»/«Стоп» — у main.ui.test.ts.
// Тут — паузи, onIdle-зв'язування, перемикач, зупинка, гейти запуску і
// критерій 2 П13.3: події логу тих самих типів, що при ручних діях;
// детермінованість (стоп/старт не міняє траєкторію, порядок викликів rng);
// політика без власного RNG (Math.random не викликається).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  endTurn,
  createGame,
  makeUnit,
  mulberry32,
  moveUnit,
  resolveAttack,
  setOverwatch,
  throwGrenade,
  useMedkit,
  type GameState,
  type Unit,
} from '../core/combat';
import { makeEnemy } from '../core/enemies';
import { missionOutcome, type Mission } from '../core/mission';
import { pendingHp, pendingMoveStarts, type Anim } from '../core/render-core';
import { AutoBattleDriver, type AutoBattleDeps } from './auto-battle';

// Мінімальна «місія»: драйвер лише читає state (log/units) і передає його
// у DemoSteps; missionOutcome/animsFromEvents працюють зі справжнім станом.
function fakeMission(state: GameState): Mission {
  return { state } as unknown as Mission;
}

function makeDeps(mission: Mission | null, over: Partial<AutoBattleDeps> = {}): AutoBattleDeps {
  return {
    getMission: vi.fn(() => mission),
    battleFinished: vi.fn(() => false),
    renderBattle: vi.fn(),
    renderAll: vi.fn(),
    binfo: vi.fn(),
    finishBattle: vi.fn(),
    pushAnims: vi.fn(),
    sightsFrom: vi.fn(() => []),
    hasRaf: false,
    ...over,
  };
}

// Порожня мапа 20×20: оперативник у протилежному кутку від демона Розриву —
// той за межами зору (VISION_RANGE 12), політика рухає загін до зони НЛО.
const emptyMap = { width: 20, height: 20, blocked: new Set<string>() };

function ongoingMission(rng = mulberry32(42)): Mission {
  return fakeMission(
    createGame({
      map: emptyMap,
      rng,
      units: [makeUnit({ id: 'p1', side: 'player', pos: { x: 2, y: 17 } }), makeUnit({ id: 'a1', side: 'alien', pos: { x: 2, y: 2 } })],
    })
  );
}

// Бій «один на один» в зоні видимості: швидке завершення (hp 1 у демона —
// перше влучання вирішує), обидві сторони встигають діяти.
function duelMission(rng = mulberry32(42)): Mission {
  return fakeMission(
    createGame({
      map: emptyMap,
      rng,
      units: [
        makeUnit({ id: 'p1', side: 'player', pos: { x: 5, y: 5 }, firingAccuracy: 0.95 }),
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 6, y: 6 }, hp: 1, maxHp: 10 }),
      ],
    })
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// Прогнати авто-бій до зупинки драйвера (результат або ліміт): пауза 160 мс,
// ліміт ітерацій — страховка від зависання.
async function driveToEnd(d: AutoBattleDriver): Promise<void> {
  for (let i = 0; i < 3000 && d.busy; i++) {
    await vi.advanceTimersByTimeAsync(160);
  }
}

describe('AutoBattleDriver: гейти запуску', () => {
  it('без місії start — no-op', () => {
    const deps = makeDeps(null);
    const d = new AutoBattleDriver(deps);
    d.start();
    expect(d.busy).toBe(false);
    expect(deps.binfo).not.toHaveBeenCalled();
    expect(deps.renderBattle).not.toHaveBeenCalled();
  });

  it('бойовий результат зафіксовано — start не запускається', () => {
    const deps = makeDeps(ongoingMission(), { battleFinished: () => true });
    const d = new AutoBattleDriver(deps);
    d.start();
    expect(d.busy).toBe(false);
    expect(deps.binfo).not.toHaveBeenCalled();
  });

  it('повторний start під час авто-бою — no-op', () => {
    const mission = ongoingMission();
    const d = new AutoBattleDriver(makeDeps(mission));
    d.start();
    const afterFirst = mission.state.log.length; // перша дія виконана
    expect(afterFirst).toBeGreaterThan(0);
    d.start(); // авто-бій уже триває
    expect(mission.state.log.length).toBe(afterFirst);
  });
});

describe('Т.46: onStart — авто-бій знімає зведений режим до першого кроку', () => {
  it('успішний старт викликає onStart один раз — до стартового повідомлення і першого renderBattle', () => {
    const onStart = vi.fn();
    const deps = makeDeps(ongoingMission(), { onStart });
    const d = new AutoBattleDriver(deps);
    d.start();
    expect(onStart).toHaveBeenCalledTimes(1);
    const at = onStart.mock.invocationCallOrder[0]!;
    expect(at).toBeLessThan(vi.mocked(deps.binfo).mock.invocationCallOrder[0]!);
    expect(at).toBeLessThan(vi.mocked(deps.renderBattle).mock.invocationCallOrder[0]!);
    vi.advanceTimersByTime(160 * 3); // наступні кроки onStart не повторюють
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('«Стоп» onStart не викликає; «Авто» знову — викликає ще раз', () => {
    const onStart = vi.fn();
    const d = new AutoBattleDriver(makeDeps(ongoingMission(), { onStart }));
    d.toggle();
    d.toggle(); // стоп
    expect(onStart).toHaveBeenCalledTimes(1);
    d.toggle();
    expect(onStart).toHaveBeenCalledTimes(2);
  });

  it('гейти запуску: без місії, з результатом бою і під час авто-бою onStart не викликається', () => {
    const onStart = vi.fn();
    new AutoBattleDriver(makeDeps(null, { onStart })).start();
    new AutoBattleDriver(makeDeps(ongoingMission(), { onStart, battleFinished: () => true })).start();
    expect(onStart).not.toHaveBeenCalled();
    const d = new AutoBattleDriver(makeDeps(ongoingMission(), { onStart }));
    d.start();
    d.start(); // уже триває
    expect(onStart).toHaveBeenCalledTimes(1);
  });
});

describe('AutoBattleDriver: перемикач «Авто»/«Стоп» (критерій 1, механіка)', () => {
  it('toggle: запуск → дія виконана; повторний toggle — стоп, таймер не крокує', () => {
    const mission = ongoingMission();
    const d = new AutoBattleDriver(makeDeps(mission));
    d.toggle();
    expect(d.busy).toBe(true);
    const len = mission.state.log.length;
    expect(len).toBeGreaterThan(0); // перша дія — одразу (крок у start)
    d.toggle(); // «Стоп»
    expect(d.busy).toBe(false);
    vi.advanceTimersByTime(10_000);
    expect(mission.state.log.length).toBe(len); // далі — лише вручну
  });

  it('«Авто» знову з будь-якого моменту — продовжує з досягнутого стану', () => {
    const mission = ongoingMission();
    const d = new AutoBattleDriver(makeDeps(mission));
    d.start();
    vi.advanceTimersByTime(160 * 3); // кілька дій
    const midLen = mission.state.log.length;
    expect(midLen).toBeGreaterThan(1);
    d.stop();
    d.start(); // знову «Авто»
    expect(d.busy).toBe(true);
    vi.advanceTimersByTime(160 * 3);
    expect(mission.state.log.length).toBeGreaterThan(midLen); // бій продовжився
  });
});

describe('AutoBattleDriver: покроковий цикл', () => {
  it('дії крокують паузами таймера; перемога веде у finishBattle', async () => {
    const mission = duelMission();
    const deps = makeDeps(mission);
    const d = new AutoBattleDriver(deps);
    d.start();
    expect(mission.state.log.length).toBeGreaterThan(0); // перша дія — не миттєвий прогін
    expect(deps.renderBattle).toHaveBeenCalled(); // стрічка/тулбар актуальні після кожної дії
    await driveToEnd(d);
    expect(deps.finishBattle).toHaveBeenCalledWith('перемога', false); // hp 1 у демона — перше влучання вирішує
    expect(d.busy).toBe(false); // авто-бій зупинено
  });

  it('поразка — finishBattle тим самим шляхом, що й ручний бій', async () => {
    // поранений загін проти живучого демона поруч: загін не пробиває HP,
    // демон вбиває оперативника за свій півхід
    const mission = fakeMission(
      createGame({
        map: emptyMap,
        rng: mulberry32(42),
        units: [
          makeUnit({ id: 'p1', side: 'player', pos: { x: 5, y: 5 }, hp: 1, maxHp: 1 }),
          makeUnit({ id: 'a1', side: 'alien', pos: { x: 6, y: 6 }, hp: 100, firingAccuracy: 0.95 }),
        ],
      })
    );
    const deps = makeDeps(mission);
    const d = new AutoBattleDriver(deps);
    d.start();
    await driveToEnd(d);
    expect(deps.finishBattle).toHaveBeenCalledWith('поразка', true); // Т.432: вирішила дія демона — смуга до вікна
  });

  it('фідбек власника (П13.3): останній демон вбитий посеред півходу — зупинка одразу, без добігання AP', async () => {
    // два оперативники з повним AP: після смерті демона лишається чим бігти
    // до зони НЛО (демон невидимий → політика рухає загін) — але авто-бій,
    // як і ручний бій (checkOutcome після дії), фіксує перемогу одразу;
    // жодних ходів після перемоги в лог потрапити не може.
    const mission = fakeMission(
      createGame({
        map: emptyMap,
        rng: mulberry32(42),
        units: [
          makeUnit({ id: 'p1', side: 'player', pos: { x: 5, y: 5 }, firingAccuracy: 0.95 }),
          makeUnit({ id: 'p2', side: 'player', pos: { x: 6, y: 5 }, firingAccuracy: 0.95 }),
          makeUnit({ id: 'a1', side: 'alien', pos: { x: 6, y: 6 }, hp: 1, maxHp: 10 }),
        ],
      })
    );
    const deps = makeDeps(mission);
    const d = new AutoBattleDriver(deps);
    d.start();
    await driveToEnd(d);
    expect(deps.finishBattle).toHaveBeenCalledWith('перемога', false);
    expect(d.busy).toBe(false);
    expect(mission.state.log.some((e) => e.type === 'death')).toBe(true); // демон вбитий
    expect(mission.state.log.filter((e) => e.type === 'move')).toEqual([]); // AP не добігаються
  });

  it('анімації дії — pushAnims і пауза після onIdle', async () => {
    // перша дія — хода (демон за межами зору): move-анімація ставиться в чергу;
    // до onIdle пауза не тікає — далі після відтворення черги.
    const mission = ongoingMission();
    const deps = makeDeps(mission, { hasRaf: true });
    const d = new AutoBattleDriver(deps);
    d.start();
    expect(deps.pushAnims).toHaveBeenCalledTimes(1);
    const len = mission.state.log.length;
    expect(deps.sightsFrom).toHaveBeenLastCalledWith(0); // огляд — від початку своєї пачки
    vi.advanceTimersByTime(10_000); // черга ще відтворюється — пауза не почалась
    expect(mission.state.log.length).toBe(len);
    d.onAnimIdle(); // AnimEngine відтворив чергу — пауза і наступна дія
    await vi.advanceTimersByTimeAsync(160);
    expect(mission.state.log.length).toBeGreaterThan(len);
    expect(deps.sightsFrom).toHaveBeenLastCalledWith(len);
  });

  // Т.716 (вада від власника 24.12.2026): кадр перемальовки після дії показував її кінець (гончак уже біля бійця, HP після
  // удару), а перший кадр анімації повертав усе назад — «пригає», «смуга життя відкочується»
  const strong = (u: Unit): Unit => Object.assign(u, { hp: 60, maxHp: 60 });
  it.each([
    // гончак доживе до ударів; слабкий демон гине посеред півходу — остання дія бою, HP загиблого — зі знімка до неї
    ["гончак ходить і б'є", () => strong(makeEnemy('hound', 'a1', 0, { x: 13, y: 5 })), { moves: 1, hits: 2, deaths: 0 }],
    [
      'остання дія бою',
      () => makeUnit({ id: 'a1', side: 'alien', pos: { x: 5, y: 19 }, hp: 1, maxHp: 10 }),
      { moves: 0, hits: 0, deaths: 1 },
    ],
  ] as const)('Т.716: перемальовка після дії — вже з її анімаціями в черзі, фігури й HP — до дії (%s)', async (_name, foe, least) => {
    const p1 = strong(makeUnit({ id: 'p1', side: 'player', pos: { x: 5, y: 5 }, firingAccuracy: 0.95 }));
    const st = createGame({ map: emptyMap, rng: mulberry32(3), units: [p1, foe()] });
    const queue: Anim[] = [];
    const shown = (): string[] =>
      st.units.map((u) => {
        const at = pendingMoveStarts(queue).get(u.id) ?? u.pos;
        return `${u.id} ${at.x},${at.y} HP ${pendingHp(queue).get(u.id) ?? u.hp}`;
      });
    let settled = shown(); // що було на полі, коли відіграла попередня дія
    const seen = { moves: 0, hits: 0, deaths: 0 };
    const deps = makeDeps(fakeMission(st), {
      hasRaf: true,
      maxHalfTurns: 12,
      pushAnims: (a) => queue.push(...a),
      renderBattle: () => {
        expect(shown()).toEqual(settled);
        seen.moves += queue.filter((a) => a.kind === 'move' && a.unitId === 'a1').length;
        seen.hits += queue.filter((a) => a.kind === 'tracer' && a.melee === true && a.hit).length;
        seen.deaths += queue.filter((a) => a.kind === 'death').length;
      },
    });
    const d = new AutoBattleDriver(deps);
    d.start();
    for (let i = 0; i < 400 && d.busy; i++) {
      queue.length = 0; // черга відіграла
      settled = shown();
      d.onAnimIdle();
      await vi.advanceTimersByTimeAsync(160);
    }
    for (const k of ['moves', 'hits', 'deaths'] as const) expect(seen[k], k).toBeGreaterThanOrEqual(least[k]);
  });

  it('onIdle без активної дії — no-op (не крокує поза таймером)', () => {
    const mission = ongoingMission();
    const d = new AutoBattleDriver(makeDeps(mission));
    d.onAnimIdle();
    expect(mission.state.log.length).toBe(0);
  });

  it('бій не завершився за ліміт — binfo + renderAll, без finishBattle', () => {
    const deps = makeDeps(ongoingMission(), { maxHalfTurns: 0 });
    const d = new AutoBattleDriver(deps);
    d.start();
    expect(deps.binfo).toHaveBeenCalledWith('Авто-бій: бій не завершився за ліміт півходів.');
    expect(deps.renderAll).toHaveBeenCalledTimes(1);
    expect(deps.finishBattle).not.toHaveBeenCalled();
    expect(d.busy).toBe(false);
  });

  it('hasRaf=false (тести) — анімації не збираються, крокує лише таймером', () => {
    const mission = ongoingMission();
    const deps = makeDeps(mission, { hasRaf: false });
    const d = new AutoBattleDriver(deps);
    d.start();
    expect(deps.pushAnims).not.toHaveBeenCalled();
    vi.advanceTimersByTime(160);
    expect(mission.state.log.length).toBeGreaterThan(1); // друга дія — лише паузою таймера
  });

  it('next без місії — no-op (місія закрилась під час паузи)', () => {
    const mission = ongoingMission();
    // перші два виклики — start і перший next; далі (після паузи) місії вже нема
    const getMission = vi.fn().mockReturnValueOnce(mission).mockReturnValueOnce(mission).mockReturnValue(null);
    const deps = makeDeps(null, { getMission: () => getMission() });
    const d = new AutoBattleDriver(deps);
    d.start();
    const afterFirst = mission.state.log.length; // перша дія відбулась (хода — багато подій)
    expect(afterFirst).toBeGreaterThan(0);
    vi.advanceTimersByTime(160); // пауза → next: місії вже нема — no-op
    expect(mission.state.log.length).toBe(afterFirst);
  });
});

describe('критерій 2 П13.3: події логу і детермінованість (реальне ядро)', () => {
  // Базові стани-близнюки: один бій двома способами (безперервно і з
  // «Стоп»/«Авто» посеред) + ручні дії для переліку типів подій.
  function contactMission(rng = mulberry32(7)): Mission {
    return fakeMission(
      createGame({
        map: emptyMap,
        rng,
        items: { p1: { medkit: true, grenade: true } },
        units: [
          makeUnit({ id: 'p1', side: 'player', pos: { x: 5, y: 5 }, firingAccuracy: 0.95 }),
          makeUnit({ id: 'a1', side: 'alien', pos: { x: 6, y: 6 }, hp: 1, maxHp: 10 }),
        ],
      })
    );
  }

  it('події авто-бою — тих самих типів, що ручні дії бою', async () => {
    // Ручний бій: усі чинні дії гравця — постріл, кидок гранати, хід, дозор,
    // лікування, кінець ходу (перелік main.ts/input.ts); смерть — від пострілу.
    const manual = createGame({
      map: emptyMap,
      rng: mulberry32(7),
      items: { p1: { medkit: true, grenade: true } },
      units: [
        makeUnit({ id: 'p1', side: 'player', pos: { x: 5, y: 5 }, hp: 5, maxAp: 200, firingAccuracy: 0.95 }),
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 6, y: 6 }, hp: 100 }),
        makeUnit({ id: 'a2', side: 'alien', pos: { x: 7, y: 5 }, hp: 1 }), // п17.4: поза лінією p1→a1 — юніти закривають вогонь,
      ],
    });
    resolveAttack(manual, 'p1', 'a1', 'snap'); // постріл по живому
    const a2 = manual.units.find((u) => u.id === 'a2')!;
    for (let i = 0; i < 30 && a2.alive; i++) {
      resolveAttack(manual, 'p1', 'a2', 'snap'); // смерті від пострілів (детерміновано)
    }
    throwGrenade(manual, 'p1', { x: 6, y: 6 }); // кидок гранати
    moveUnit(manual, 'p1', [{ x: 4, y: 5 }]); // хід (шлях — масив клітинок)
    setOverwatch(manual, 'p1'); // дозор
    useMedkit(manual, 'p1', 'p1'); // лікування
    endTurn(manual); // кінець ходу
    const manualTypes = new Set(manual.log.map((e) => e.type));
    expect(manualTypes).toEqual(new Set(['shot', 'death', 'grenade', 'move', 'overwatch', 'heal', 'turn']));

    const mission = contactMission();
    const d = new AutoBattleDriver(makeDeps(mission));
    const randomSpy = vi.spyOn(Math, 'random'); // політика без власного RNG (ADR-0003)
    d.start();
    await driveToEnd(d);
    expect(randomSpy).not.toHaveBeenCalled();
    const autoTypes = new Set(mission.state.log.map((e) => e.type));
    for (const t of autoTypes) {
      expect(manualTypes.has(t), 'нештатний тип події авто-бою: ' + t).toBe(true);
    }
    expect(missionOutcome(mission.state)).toBe('перемога'); // hp 1 у демона — бій вирішується
  });

  it('детермінованість: безперервний прогін = прогін з «Стоп»/«Авто» посеред', async () => {
    // Один бій двома способами: (A) безперервний авто-бій; (B) кілька дій,
    // «Стоп», знову «Авто» — до кінця. Стан і лог байт-у-байт однакові:
    // зупинка/продовження не міняє порядок дій і викликів rng (критерій 2).
    const a = contactMission();
    const continuous = new AutoBattleDriver(makeDeps(a));
    continuous.start();
    await driveToEnd(continuous);

    const b = contactMission();
    const interrupted = new AutoBattleDriver(makeDeps(b));
    interrupted.start();
    await vi.advanceTimersByTimeAsync(160 * 2); // кілька дій автам
    interrupted.toggle(); // «Стоп» — завершити поточну дію і зупинитись
    expect(interrupted.busy).toBe(false);
    interrupted.toggle(); // знову «Авто» — з досягнутого стану
    await driveToEnd(interrupted);
    expect(JSON.stringify(b.state.log)).toBe(JSON.stringify(a.state.log));
    expect(JSON.stringify(b.state.units)).toBe(JSON.stringify(a.state.units));
  });

  it('повторний прогін з тим самим сідом — байт-у-байт той самий лог', async () => {
    const first = contactMission();
    const d1 = new AutoBattleDriver(makeDeps(first));
    d1.start();
    await driveToEnd(d1);
    const second = contactMission();
    const d2 = new AutoBattleDriver(makeDeps(second));
    d2.start();
    await driveToEnd(d2);
    expect(JSON.stringify(second.state.log)).toBe(JSON.stringify(first.state.log));
  });
});

// Т.116 (рішення власника, варіант Б): драйвер повідомляє про хід демонів — null на початку
// (плашка «діють»), індекс логу на кінці (підсумок подій ходу); «Стоп» — onStop.
describe('Т.116: onAlienTurn — плашка і підсумок ходу демонів в авто-бої', () => {
  it('початок ходу демонів — null одразу після endTurn загону; кінець — індекс логу до endTurn загону', async () => {
    const mission = ongoingMission();
    const calls: { from: number | null; side: string; len: number }[] = [];
    const deps = makeDeps(mission, {
      onAlienTurn: (from) => calls.push({ from, side: mission.state.activeSide, len: mission.state.log.length }),
      maxHalfTurns: 4,
    });
    const d = new AutoBattleDriver(deps);
    d.start();
    await driveToEnd(d);
    expect(calls.length).toBeGreaterThanOrEqual(3); // хоча б один повний хід демонів і початок наступного
    // почергово: початок (null, хід уже в демонів) → кінець (індекс, хід знову в загону)
    calls.forEach((c, k) => {
      expect(c.from === null, 'виклик ' + k).toBe(k % 2 === 0);
      expect(c.side, 'виклик ' + k).toBe(k % 2 === 0 ? 'alien' : 'player');
    });
    // кінець ходу посилається на лог до endTurn загону: перша подія підсумку — передача ходу демонам
    for (const c of calls.filter((x) => x.from !== null)) {
      const e = mission.state.log[c.from as number];
      expect(e.type).toBe('turn');
    }
    // кінець ходу — від початку саме цього ходу: подій попереднього ходу загону підсумок не захоплює
    expect(calls[1].from).toBe(calls[0].len - 1);
  });

  it('старт посеред ходу демонів (після «Стоп») — плашка одразу, підсумок від точки старту', async () => {
    const mission = ongoingMission();
    endTurn(mission.state); // хід уже в демонів
    const calls: (number | null)[] = [];
    const startLen = mission.state.log.length;
    const d = new AutoBattleDriver(makeDeps(mission, { onAlienTurn: (from) => calls.push(from), maxHalfTurns: 1 }));
    d.start();
    expect(calls[0]).toBeNull();
    await driveToEnd(d);
    expect(calls[1]).toBe(startLen);
  });

  it('«Стоп», перемога і ліміт півходів викликають onStop; onAlienTurn без залежності не потрібен', async () => {
    const onStop = vi.fn();
    const d = new AutoBattleDriver(makeDeps(ongoingMission(), { onStop }));
    d.start();
    d.toggle();
    expect(onStop).toHaveBeenCalledTimes(1);
    const duel = new AutoBattleDriver(makeDeps(duelMission(), { onStop }));
    duel.start();
    await driveToEnd(duel);
    expect(onStop).toHaveBeenCalledTimes(2);
    const limited = new AutoBattleDriver(makeDeps(ongoingMission(), { onStop, maxHalfTurns: 1 }));
    limited.start();
    await driveToEnd(limited);
    expect(limited.busy).toBe(false);
    expect(onStop).toHaveBeenCalledTimes(3);
  });

  it('«Стоп» і «Авто» посеред ходу демонів — підсумок від початку ходу, а не від точки повторного старту', async () => {
    const mission = ongoingMission();
    const calls: (number | null)[] = [];
    const d = new AutoBattleDriver(makeDeps(mission, { onAlienTurn: (from) => calls.push(from) }));
    d.start();
    for (let i = 0; i < 600 && calls.length === 0; i++) await vi.advanceTimersByTimeAsync(160);
    expect(calls).toEqual([null]); // хід демонів почався
    const begin = mission.state.log.length - 1; // подія turn — передача ходу демонам
    d.stop();
    d.start();
    for (let i = 0; i < 600 && calls.length < 3; i++) await vi.advanceTimersByTimeAsync(160);
    expect(calls.slice(0, 3)).toEqual([null, null, begin]);
    d.stop();
  });
});

// п26.3 (ADR-0215; рішення власника «Лише на бій (Рекомендовано)»): плитка «Позиція» — режим «Авто» на бій.
describe('п26.3: «Позиція» — режим «Авто» на бій', () => {
  const homeMission = (): Mission =>
    fakeMission(
      createGame({
        map: emptyMap,
        units: [makeUnit({ id: 'p1', side: 'player', pos: { x: 2, y: 17 } }), makeUnit({ id: 'a1', side: 'alien', pos: { x: 2, y: 2 } })],
        homeZone: [{ x: 2, y: 17 }],
      })
    );

  it('типовий стан: місія — вимкнено, штурм бази (homeZone) — увімкнено; без місії — вимкнено', () => {
    expect(new AutoBattleDriver(makeDeps(ongoingMission())).positionOn()).toBe(false);
    expect(new AutoBattleDriver(makeDeps(homeMission())).positionOn()).toBe(true);
    expect(new AutoBattleDriver(makeDeps(null)).positionOn()).toBe(false);
  });

  it('увімкнено в місії — «Авто» стає в дозор на місці замість ходу до зони ворогів', () => {
    const on = ongoingMission();
    const d = new AutoBattleDriver(makeDeps(on));
    d.togglePosition();
    expect(d.positionOn()).toBe(true);
    d.start();
    expect(on.state.log.some((e) => e.type === 'move')).toBe(false);
    expect(on.state.log.some((e) => e.type === 'overwatch')).toBe(true);
    const off = ongoingMission();
    new AutoBattleDriver(makeDeps(off)).start();
    expect(off.state.log.some((e) => e.type === 'move')).toBe(true);
  });

  it('перемикач посеред авто-бою діє з наступної дії; новий бій — знову типовий стан', () => {
    let m: Mission = homeMission();
    const d = new AutoBattleDriver(makeDeps(null, { getMission: () => m }));
    d.start(); // штурм: «Позиція» зі старту — дозор
    expect(m.state.log.some((e) => e.type === 'overwatch')).toBe(true);
    d.togglePosition(); // вимкнено посеред бою — режим драйвера, що вже крокує, теж
    expect(d.positionOn()).toBe(false);
    expect((d as unknown as { steps: { hold: unknown } }).steps.hold).toBe(false);
    d.togglePosition();
    expect((d as unknown as { steps: { hold: unknown } }).steps.hold).toBe('cover');
    d.stop();
    m = homeMission(); // наступний бій — вибір попереднього не переноситься
    expect(d.positionOn()).toBe(true);
  });

  it('бій із результатом — перемикач no-op', () => {
    const m = ongoingMission();
    const d = new AutoBattleDriver(makeDeps(m, { battleFinished: () => true }));
    d.togglePosition();
    expect(d.positionOn()).toBe(false);
  });
});
