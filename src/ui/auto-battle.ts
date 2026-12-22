// П13.3 (ADR-0067): покроковий драйвер авто-бою — переробка демо-драйвера
// пR.2 (П6.16); режим ботів-проти-ботів вилучено з UI. Загін гравця веде
// чинна ядерна політика party-bot: DemoSteps (ai-bot.ts) — розгортка
// autoBattle, тієї самої політики, що у симуляціях П8.5/П11.8; власного RNG
// у драйвері нема (ADR-0003) — усі кидки лишаються в ін'єктованому RNG стану.
// Дії виконуються по одній (одна дія → анімації подій → коротка пауза),
// ворог відповідає чинним ШІ ядра (ai.ts) — ті самі публічні функції бою,
// що й ручні дії: події логу тих самих типів, порядок викликів rng
// детермінований (критерій 2 П13.3). «Стоп» завершує поточну дію і
// зупиняє авто-бій — далі гравець діє вручну з досягнутого стану; «Авто»
// вмикається знову з будь-якого моменту (критерій 1 П13.3).
// Під час паузи черга анімацій порожня → 0 перерисовок (idle, ADR-0029).
// Стан і лог бою від анімації не залежать — критерій «байт-у-байт».

import { DemoSteps } from '../core/ai-bot';
import { type Anim, animsFromEvents } from '../core/render-core';
import { takeHpBefore, takeVeiledBefore } from './hp-track';
import { missionOutcome, type Mission } from '../core/mission';
import { objectiveOf } from '../core/objective';
import type { HoldMode } from '../core/ai-bot';
import { hiddenIds, type GameState } from '../core/combat';
import { t } from './i18n';

// Залежності драйвера від шару застосунку (main.ts): читання стану і зворотні
// виклики відображення. Драйвер не знає про DOM — лише про місію й анімації.
export interface AutoBattleDeps {
  getMission(): Mission | null;
  battleFinished(): boolean; // результат бою зафіксовано — авто-бій не запускається
  renderBattle(): void;
  renderAll(): void;
  binfo(text: string): void;
  finishBattle(outcome: 'перемога' | 'поразка', alienTurn?: boolean): void; // Т.432: alienTurn — вирішила дія демонів
  pushAnims(anims: readonly Anim[]): void; // ставимо анімації дії в чергу AnimEngine
  onStart?: () => void; // Т.46: авто-бій справді стартує (гейти пройдено) — зняти зведений режим вводу
  hasRaf: boolean; // без rAF (тестове середовище) анімації не ставляться (П6.8)
  visibleCells?: () => ReadonlySet<string>; // П14.4: туман для чисел пошкоджень (без нього — без фільтра)
  maxHalfTurns?: number; // ліміт півходів (прецедент демо 240; тести звужують)
  onAlienTurn?: (from: number | null) => void; // Т.116: хід демонів почався (null) або скінчився — події логу від from
  onStop?: () => void; // Т.116: авто-бій зупинено (будь-якою причиною)
}

const AUTO_PAUSE_MS = 160;

export class AutoBattleDriver {
  private steps: DemoSteps | null = null; // не null — триває авто-бій
  private timer: ReturnType<typeof setTimeout> | null = null;
  private waitIdle = false; // черга анімацій дії відтворюється — пауза після onIdle
  private alienFrom: number | null = null; // Т.116: індекс логу на початку ходу демонів (до endTurn загону)

  // п26.3 (ADR-0215; рішення власника «Лише на бій (Рекомендовано)»): стан плитки «Позиція» — на бій, не в сейві
  // й не в налаштуваннях; новий бій — типовий стан (штурм бази — увімкнено, решта — вимкнено).
  private position: { state: GameState; on: boolean } | null = null;

  constructor(private readonly deps: AutoBattleDeps) {}

  get busy(): boolean {
    return this.steps !== null;
  }

  // Чи увімкнена «Позиція» в поточному бою: свій вибір цього бою, інакше — увімкнено лише в штурмі (`homeZone`).
  positionOn(st: GameState | undefined = this.deps.getMission()?.state): boolean {
    if (!st) return false;
    if (this.position?.state === st) return this.position.on;
    return st.homeZone !== undefined;
  }

  // Режим «Авто» за плиткою: увімкнено — дозор з укриттям ('cover', як бот партії), вимкнено — без дозору.
  private holdMode(st?: GameState): HoldMode {
    return this.positionOn(st) ? 'cover' : false;
  }

  // п26.3: перемикач «Позиції» (плитка, клавіша P) — і посеред авто-бою: діє з наступної дії драйвера.
  togglePosition(): void {
    const st = this.deps.getMission()?.state;
    if (!st || this.deps.battleFinished()) return;
    this.position = { state: st, on: !this.positionOn(st) };
    if (this.steps !== null) this.steps.hold = this.holdMode(st);
  }

  // П13.3 (ADR-0067): анімації дії відтворені (onIdle AnimEngine) — коротка
  // пауза і наступна дія.
  onAnimIdle(): void {
    if (this.waitIdle) {
      this.waitIdle = false;
      this.pause();
    }
  }

  // П13.3: «Стоп» — завершити поточну дію (кроки атомарні: до виклику стопу
  // поточна дія вже у стані) і зупинити авто-бій. Таймер і прапорці скидаємо
  // (чергу анімацій скидає anim.cancel() викликаючого — closeBattle/
  // launchMission, як і раніше).
  stop(): void {
    this.steps = null;
    this.waitIdle = false;
    this.deps.onStop?.(); // Т.116: alienFrom лишається — «Авто» посеред того самого ходу демонів рахує підсумок від його початку
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  // П13.3: плитка «Авто»/«Стоп» — єдиний перемикач: триває — зупинити,
  // інакше — запустити (події логу і стан від перемикача не залежать).
  toggle(): void {
    if (this.steps !== null) this.stop();
    else this.start();
  }

  // П13.3: старт авто-бою з будь-якого моменту — DemoSteps продовжує з
  // досягнутого стану (живі солдати з AP, півхід фіксується на старті —
  // той самий порядок дій, що й autoBattle). Гейти: без місії, з результатом
  // або під час активного авто-бою — no-op.
  start(): void {
    const mission = this.deps.getMission();
    if (!mission || this.deps.battleFinished() || this.steps !== null) return;
    this.steps = new DemoSteps(this.deps.maxHalfTurns ?? 240, this.holdMode(mission.state));
    this.deps.onStart?.(); // Т.46: до першого кроку — його renderBattle малює плитки вже без режиму
    this.deps.binfo(t('auto.start'));
    // Т.116: старт посеред ходу демонів (після «Стоп») — плашка одразу; підсумок — від початку ходу,
    // якщо його почав цей драйвер, інакше (хід демонів почався вручну) — від точки старту
    if (mission.state.activeSide === 'alien') {
      this.alienFrom ??= mission.state.log.length;
      this.deps.onAlienTurn?.(null);
    } else this.alienFrom = null;
    this.next();
  }

  // П13.3: наступна дія авто-бою — DemoSteps виконує одну дію (солдат
  // загону або реакцію ШІ демонів Розриву), анімації її подій ставляться в
  // чергу; коли відтворяться (onIdle) або анімацій нема (endTurn) — коротка
  // пауза і далі. renderBattle після кожної дії тримає стрічку/тулбар/
  // журнал бою в актуальному стані.
  private next(): void {
    const mission = this.deps.getMission();
    if (!mission || !this.steps) return;
    const prevLen = mission.state.log.length;
    const sideBefore = mission.state.activeSide;
    const r = this.steps.step(mission.state);
    // Т.116: зміна сторони — плашка ходу демонів або підсумок (до renderBattle — він їх малює)
    if (sideBefore === 'player' && mission.state.activeSide === 'alien') {
      this.alienFrom = prevLen;
      this.deps.onAlienTurn?.(null);
    } else if (sideBefore === 'alien' && mission.state.activeSide === 'player') {
      this.deps.onAlienTurn?.(this.alienFrom ?? prevLen);
      this.alienFrom = null;
    }
    this.deps.renderBattle();
    // Фідбек власника (П13.3): результат вирішено ПОСЕРЕД півходу — останній
    // демон Розриву вбитий (чи загін загинув у хід демонів) — авто-бій
    // зупиняється одразу, як у ручному бою (checkOutcome після кожної дії):
    // солдати не добігають залишок AP до кінця ходу. Дзеркало ручного флоу —
    // анімації фінальної дії відтворюються, банер поверх фінального стану.
    const mid = missionOutcome(mission.state);
    if (mid === 'перемога' || mid === 'поразка') {
      this.stop();
      const hpBefore = takeHpBefore(mission.state); // Т.218: HP до пачки
      const veiled = takeVeiledBefore(mission.state); // п31.6
      if (this.deps.hasRaf)
        this.deps.pushAnims(
          animsFromEvents(
            mission.state.log.slice(prevLen),
            mission.state.units,
            this.deps.visibleCells?.(),
            hpBefore,
            mission.state.map.vision,
            hiddenIds(mission.state, 'player'), // п29.3: невидимий привид
            veiled, // п31.6 (284 (а)): нерозкриті привиди до пачки
            objectiveOf(mission.state, 'shard')?.carrier, // п63.3 (Т.616): кристал над носієм і в русі
            objectiveOf(mission.state, 'relay')?.zone // п70.3 (Т.668)
          )
        );
      this.deps.finishBattle(mid, sideBefore === 'alien'); // Т.432: хід демонів — смуга «ХІД ДЕМОНІВ» до вікна результату
      return;
    }
    if (r.over) {
      const outcome = missionOutcome(mission.state);
      this.stop();
      // фінальний банер — без змін (П6.16): finishBattle той самий, що в
      // звичайному бою; результат фіксується так само, як після ручного бою.
      if (outcome === 'перемога' || outcome === 'поразка') this.deps.finishBattle(outcome);
      else {
        this.deps.binfo(t('auto.limit'));
        this.deps.renderAll();
      }
      return;
    }
    // Патерн enqueueBattleAnims, але тут власний гейт hasRaf: без rAF (тести)
    // анімації не ставляться — авто-бій крокує лише паузами таймера.
    const hpBefore = takeHpBefore(mission.state); // Т.218: HP до пачки (і без rAF — знімок не застаріває)
    const veiled = takeVeiledBefore(mission.state); // п31.6
    const anims = this.deps.hasRaf
      ? animsFromEvents(
          mission.state.log.slice(prevLen),
          mission.state.units,
          this.deps.visibleCells?.(),
          hpBefore,
          mission.state.map.vision,
          hiddenIds(mission.state, 'player'), // п29.3: невидимий привид
          veiled, // п31.6 (284 (а)): нерозкриті привиди до пачки
          objectiveOf(mission.state, 'shard')?.carrier, // п63.3 (Т.616)
          objectiveOf(mission.state, 'relay')?.zone // п70.3 (Т.668)
        )
      : [];
    if (anims.length > 0) {
      this.waitIdle = true; // пауза — після відтворення черги (onIdle)
      this.deps.pushAnims(anims);
    } else {
      this.pause(); // turn-події не анімуються — пауза одразу
    }
  }

  private pause(): void {
    this.timer = setTimeout(() => this.next(), AUTO_PAUSE_MS);
  }
}
