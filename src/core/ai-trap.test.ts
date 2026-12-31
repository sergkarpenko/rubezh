// п83.5 (ADR-0368 п. 31, 32, 39, EARS 13, 24): бот загону й «Авто» зважають на помічені «Пастки Розриву» — обхід, постріл
// по пастці, що перекрила єдиний шлях, «Жайвір» над дорогою до мети. «Кріт» — ai-mole.test.ts.
import { describe, expect, it } from 'vitest';
import {
  OVERWATCH_AP_COST,
  RIFT_TRAP_ID,
  SKYLARK_VISION,
  createGame,
  distance,
  endTurn,
  hiddenFrom,
  makeUnit,
  moveUnit,
  mulberry32,
  type GameEvent,
  type GameMap,
  type GameState,
  type Trap,
  type Unit,
  type UnitItems,
  type Vec2,
} from './combat';
import { PATROL_QUIET_TURNS, autoBattle, botTurn, larkSpot, type BotTactics, type EvacPolicy, type HoldMode } from './ai-bot';
import { bestPathToNeighbors, reachable } from './ai-utils';
import { makeEnemy } from './enemies';
import { findPath } from './map';
import { NO_WEAPON } from './mission';
import { WEAPONS } from './weapons';

const at = (x: number, y: number): Vec2 => ({ x, y });
const op = (id: string, pos: Vec2, more: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, hp: 20, maxHp: 20, ...more });
const foe = (id: string, pos: Vec2, more: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'alien', pos, hp: 20, maxHp: 20, ...more });
const trap = (pos: Vec2, seen = true): Trap => ({ kind: 'rift', pos, side: 'alien', by: RIFT_TRAP_ID, ...(seen ? { seen: true } : {}) });
// Стіна x = 8 з єдиним проходом у (8, 5): бійці ліворуч, мета праворуч.
const WALL = [...Array(20).keys()].flatMap((y) => (y === 5 ? [] : ['8,' + y]));
const GAP = at(8, 5);
function battle(units: Unit[], traps: Trap[] = [trap(GAP)], extra: Partial<Parameters<typeof createGame>[0]> = {}): GameState {
  const map: GameMap = { width: 20, height: 20, blocked: new Set(WALL) };
  const s = createGame({ map, units, rng: mulberry32(7), startingSide: 'player', enemyZone: [at(17, 5)], ...extra });
  s.traps = traps;
  if (units.some((u) => u.civilian)) s.evacZone = [at(17, 5)]; // цивільні йдуть до точки евакуації за проходом
  return s;
}
const unit = (s: GameState, id: string): Unit => s.units.find((u) => u.id === id)!;
type Shot = Extract<GameEvent, { type: 'barrel_shot' }>;
const shots = (s: GameState): Shot[] => s.log.filter((e): e is Shot => e.type === 'barrel_shot' && e.trap === true);
const sprung = (s: GameState): number => s.log.filter((e) => e.type === 'grenade' && e.trap).length;
const wield = (id: keyof typeof WEAPONS): Partial<Unit> => ({ weapon: { ...WEAPONS[id] } });
const UNARMED: Partial<Unit> = { civilian: true, weapon: NO_WEAPON }; // «зброя без пострілу» — лише в цивільного
// Ходи загону без ходів ворога (їх на полі не видно): до події чи до межі.
function turns(s: GameState, n: number, args: [EvacPolicy?, HoldMode?, boolean?, BotTactics?] = []): void {
  for (let i = 0; i < n; i++) {
    botTurn(s, ...args);
    endTurn(s);
  }
}
const far = (): Unit => foe('z', at(18, 18));

describe('обхід поміченої пастки', () => {
  it('зона руху бота й клітинки біля цілі: помічену минає, непомічену й у чужій зоні руху — ні', () => {
    const s = battle([op('s1', at(5, 5)), foe('a1', at(11, 5))]);
    const cells = (start: Vec2): string[] => reachable(s, start, 8).map((r) => r.pos.x + ',' + r.pos.y);
    expect(cells(at(5, 5)).some((c) => Number(c.split(',')[0]) >= 8)).toBe(false); // ні на неї, ні за неї
    expect(cells(at(11, 5))).toContain('6,5'); // демонові — вільно
    expect(bestPathToNeighbors(s, unit(s, 's1'), [at(9, 5)], 10)).toBeNull(); // сусід цілі — сама пастка
    expect(bestPathToNeighbors(s, unit(s, 's1'), [at(8, 5)], 10)).toEqual([at(6, 5), at(7, 5)]);
    delete s.traps![0].seen;
    expect(cells(at(5, 5))).toContain('9,5');
    expect(bestPathToNeighbors(s, unit(s, 's1'), [at(9, 5)], 10)).toHaveLength(3);
  });

  it('є інший прохід — іде ним, пострілів по пастці немає, і вона ціла', () => {
    const s = battle([op('s1', at(5, 5)), far()]);
    s.map = { ...s.map, blocked: new Set(WALL.filter((c) => c !== '8,9')) };
    turns(s, 3);
    expect(unit(s, 's1').pos.x).toBeGreaterThan(8);
    expect([shots(s).length, sprung(s), s.traps!.length]).toEqual([0, 0, 1]);
  });

  it('непоміченої загін не знає: іде навпростець, помічає за 2 клітинки, а хід, що не спинився біля неї, її зводить', () => {
    const s = battle([op('s1', at(5, 5)), far()], [trap(GAP, false)]);
    botTurn(s);
    expect([sprung(s), shots(s).length, s.traps]).toEqual([1, 0, undefined]);
    expect(unit(s, 's1').pos.x).toBeGreaterThan(8); // AP лишились — іде далі
  });
});

describe('помічена пастка в єдиному проході', () => {
  it('дорога до зони ворогів: постріл по пастці, поки не зніме, тоді — прохід; вибуху немає', () => {
    const s = battle([op('s1', at(5, 5)), far()]);
    botTurn(s);
    expect(shots(s).length).toBeGreaterThan(0);
    expect(shots(s).every((e) => e.pos.x === GAP.x && e.pos.y === GAP.y)).toBe(true);
    endTurn(s);
    turns(s, 5);
    expect([s.traps, sprung(s)]).toEqual([undefined, 0]);
    expect(unit(s, 's1').pos.x).toBeGreaterThan(8);
  });

  it('пострілу звідси немає — підходить вільною частиною шляху лише туди, звідки він є; бракує AP — дозор до свого ходу', () => {
    const s = battle([op('s1', at(5, 1), wield('mg')), far()]);
    s.map = { ...s.map, blocked: new Set([...WALL, '6,3', '7,3', '6,4', '7,4']) }; // прохід видно лише з рядка 5
    s.units[0].ap = 8; // чотири кроки до (5, 5), «Граду» на постріл треба 5 AP
    botTurn(s);
    const u = unit(s, 's1');
    expect([u.pos, u.overwatch, shots(s)]).toEqual([at(5, 5), true, []]);
    endTurn(s);
    botTurn(s);
    expect(shots(s).length).toBeGreaterThan(0);
  });

  it('«Гейзер» стріляє по пастці сам, як боєць із «Гартом» (ADR-0376 п. 9)', () => {
    const fire = (id: 'jet' | 'rifle'): GameState => {
      const s = battle([op('s1', at(6, 5), { ...wield(id), firingAccuracy: 0.9 }), far()]);
      botTurn(s);
      return s;
    };
    expect([shots(fire('jet')).length > 0, sprung(fire('jet'))]).toEqual([true, 0]);
    expect(fire('jet').log).toEqual(fire('rifle').log);
  });

  it('цивільний: є кому вистрілити — чекає; у загоні лишився сам — іде на пастку, інакше бій стояв би', () => {
    const s = battle([op('s1', at(6, 5), UNARMED), op('s2', at(3, 15), wield('sniper')), far()]);
    s.units[1].ap = 0;
    botTurn(s);
    expect([unit(s, 's1').pos, sprung(s)]).toEqual([at(6, 5), 0]);
    endTurn(s);
    unit(s, 's2').alive = false;
    botTurn(s);
    expect(sprung(s)).toBe(1);
    expect(unit(s, 's1').pos.x).toBeGreaterThan(8); // AP лишились — іде далі
  });

  it('цивільний сам закрив вузький прохід: свій дістає пастку повз нього — стріляє той; не дістає — цивільний іде на неї', () => {
    const fight = (gunAt: Vec2, guestFirst: boolean, more: string[] = []): GameState => {
      const guest = op('s1', at(7, 5), UNARMED);
      const gun = op('s2', gunAt, { firingAccuracy: 0.9 });
      const node = foe('a', at(17, 14), { hp: 4, maxHp: 4, anchor: true });
      const s = battle([...(guestFirst ? [guest, gun] : [gun, guest]), node]);
      s.map = { ...s.map, blocked: new Set([...WALL, ...more]) };
      const rule = { kind: 'anchor', id: 'a', every: 99, max: 0, turns: 0, called: 0, rng: mulberry32(1) };
      s.objective = rule as unknown as GameState['objective'];
      expect(autoBattle(s, 120, undefined, false, true).outcome).toBe('перемога');
      return s;
    };
    const lane = [4, 5, 6, 7].flatMap((x) => [x + ',4', x + ',6']); // коридор в одну клітинку — рядок 5
    for (const guestFirst of [true, false]) {
      const past = fight(at(5, 7), guestFirst);
      expect([shots(past).length > 0, sprung(past)], String(guestFirst)).toEqual([true, 0]);
      expect([shots(fight(at(3, 5), guestFirst, lane)).length, sprung(fight(at(3, 5), guestFirst, lane))]).toEqual([0, 1]);
    }
  });

  it('цивільний просто на прямій між стрільцем і пасткою — жде: стрілець обійде його й вистрілить', () => {
    for (const [id, x] of [
      ['rifle', 3],
      ['shotgun', 5],
    ] as const) {
      const s = battle([op('s1', at(6, 5), UNARMED), op('s2', at(x, 5), { ...wield(id), firingAccuracy: 0.9 }), far()]);
      botTurn(s);
      expect([shots(s).length > 0, sprung(s)], id).toEqual([true, 0]);
    }
    // турель нерухома й до пастки не підійде — чекати нема на кого
    const alone = battle([op('s1', at(6, 5), UNARMED), op('s2', at(2, 9), { turret: true }), far()]);
    botTurn(alone);
    expect(sprung(alone)).toBe(1);
  });

  it('стрілець не дістає й не бачить за своїм — підходить до нього впритул; мертвий на дорозі не спиняє', () => {
    const lane = ['4,4', '5,4', '6,4', '7,4', '4,6', '5,6', '6,6', '7,6'];
    const s = battle([op('s1', at(3, 5)), op('s2', at(7, 5)), far()]);
    s.map = { ...s.map, blocked: new Set([...WALL, ...lane]) };
    unit(s, 's2').ap = 0;
    botTurn(s);
    expect(unit(s, 's1').pos).toEqual(at(6, 5));
    expect([shots(s).length, sprung(s)]).toEqual([0, 0]);
    const past = battle([op('s1', at(0, 5), wield('shotgun')), op('s2', at(2, 5), { alive: false, hp: 0 }), far()]);
    botTurn(past);
    expect(shots(past).length).toBeGreaterThan(0);
  });

  it('стрілець за непрохідною, але прозорою смугою до пастки не дійде й звідти не дістає — цивільний іде на неї сам', () => {
    const s = battle([op('s1', at(6, 2), UNARMED), op('s2', at(0, 5)), far()]);
    s.map = { ...s.map, low: new Set([...Array(20).keys()].map((y) => '1,' + y)) };
    unit(s, 's2').ap = 0;
    turns(s, 2);
    expect(sprung(s)).toBe(1);
  });

  it('усі клітинки біля останнього контакту — під помітними пастками: патруль стріляє по них, бій не стоїть', () => {
    const s = battle(
      [
        op('s1', at(4, 5), { firingAccuracy: 0.95 }),
        op('s2', at(4, 6), UNARMED),
        foe('a1', at(10, 5), { hp: 1, maxHp: 1 }),
        foe('z', at(17, 14), { hp: 4, maxHp: 4, anchor: true }),
      ],
      [trap(at(9, 5)), trap(at(11, 5))]
    );
    s.map = {
      ...s.map,
      blocked: new Set([8, 9, 10, 11, 12].flatMap((x) => [...Array(20).keys()].flatMap((y) => (y === 5 ? [] : [x + ',' + y])))),
    };
    s.objective = {
      kind: 'anchor',
      id: 'z',
      every: 99,
      max: 0,
      turns: 0,
      called: 0,
      rng: mulberry32(1),
    } as unknown as GameState['objective'];
    expect(autoBattle(s, 60, undefined, 'cover', true, { anchorPush: true }).outcome).toBe('перемога');
    expect(shots(s).length).toBeGreaterThan(0);
  });

  it('дорога довша за AP — іде, скільки стане, і стрілець, і цивільний', () => {
    for (const [id, who] of Object.entries({ стрілець: wield('shotgun'), цивільний: UNARMED })) {
      const s = battle([op('s1', at(0, 19), who), foe('z', at(19, 0))]);
      unit(s, 's1').ap = 5;
      botTurn(s);
      expect(distance(unit(s, 's1').pos, at(0, 19)), id).toBe(5);
    }
  });

  it('двоє цивільних один за одним: задній жде, поки передній не зійде на пастку', () => {
    const s = battle([op('s1', at(6, 5), UNARMED), op('s2', at(7, 5), UNARMED), far()]);
    s.map = { ...s.map, blocked: new Set([...WALL, '5,5', '6,4', '6,6', '7,4', '7,6']) };
    botTurn(s);
    expect(s.log.find((e) => e.type === 'move')).toMatchObject({ unitId: 's2', to: GAP });
    expect(sprung(s)).toBe(1);
  });

  it('свій закрив ближчий прохід, а є ще один, теж із пасткою, — береться за той', () => {
    const s = battle([op('s1', at(5, 5)), op('s2', at(7, 5)), far()], [trap(GAP), trap(at(8, 9))]);
    unit(s, 's2').ap = 0;
    s.map = { ...s.map, blocked: new Set(WALL.filter((c) => c !== '8,9')) };
    botTurn(s);
    expect(shots(s)[0].pos).toEqual(at(8, 9));
  });

  it('далі за дальність зброї лінії мало — підходить', () => {
    const s = battle([op('s1', at(0, 5), wield('shotgun')), far()]);
    botTurn(s);
    const first = s.log.findIndex((e) => e.type === 'barrel_shot');
    const before = s.log.slice(0, first).filter((e) => e.type === 'move');
    expect(before[before.length - 1]).toMatchObject({ to: at(2, 5) }); // «Шквал» — 6 клітинок
  });

  it('туман: невидимий ворог у проході за пасткою й на обхідній дорозі рішення не міняє', () => {
    const fires = (ghost: Vec2, open?: string): boolean => {
      const s = battle([op('s1', at(5, 5)), makeEnemy('shadow', 'a1', 0, ghost)]);
      s.map = { ...s.map, blocked: new Set(WALL.filter((c) => c !== open)) };
      expect(hiddenFrom(s, unit(s, 'a1'), 'player')).toBe(true);
      botTurn(s);
      return shots(s).length > 0;
    };
    expect(fires(at(9, 5))).toBe(true); // шлях за пасткою для бота вільний
    expect(fires(at(8, 12), '8,12')).toBe(false); // як і обхідна дорога
    // цивільний теж не знає, що стрільцеві дорогу (коридор і просто поле) закрив невидимий ворог, — жде
    const lane = [0, 1, 2, 3].flatMap((x) => [x + ',4', x + ',6']);
    for (const [ghost, walls] of [
      [at(2, 5), lane],
      [at(4, 5), []],
    ] as const) {
      const s = battle([
        op('s1', at(6, 2), UNARMED),
        op('s2', at(0, 5), { weapon: { ...WEAPONS.rifle, range: 3 } }),
        makeEnemy('shadow', 'a1', 0, ghost),
      ]);
      s.map = { ...s.map, blocked: new Set([...WALL, ...walls]) };
      unit(s, 's2').ap = 0;
      expect(hiddenFrom(s, unit(s, 'a1'), 'player')).toBe(true);
      botTurn(s);
      expect(sprung(s)).toBe(0);
    }
    // і про непомічену пастку на тій самій дорозі: стріляє по поміченій
    const two = battle([op('s1', at(3, 5)), far()], [trap(at(6, 5), false), trap(GAP)]);
    botTurn(two);
    expect(shots(two)[0].pos).toEqual(GAP);
  });

  it('видимий ворог на пастці — у прохід не ходить і по пастці не стріляє; без помилки', () => {
    const s = battle([op('s1', at(3, 14), wield('jet')), op('s2', at(4, 5), wield('shotgun')), foe('a1', GAP, { hp: 200, maxHp: 200 })]);
    expect(() => botTurn(s)).not.toThrow();
    expect([shots(s).length, sprung(s)]).toEqual([0, 0]);
  });

  it('видима ціль за проходом поза дальністю: «Шквал» знімає пастку, «Гейзер» стріляє в ціль', () => {
    const s = battle([
      op('s2', at(4, 5), wield('jet')),
      op('s1', at(5, 6), wield('shotgun')),
      foe('a1', at(14, 5), { hp: 200, maxHp: 200 }),
    ]);
    botTurn(s);
    expect(shots(s)[0]).toMatchObject({ shooterId: 's1', pos: GAP });
    expect(s.log.some((e) => e.type === 'shot' && e.shooterId === 's2' && e.targetId === 'a1')).toBe(true);
    expect(sprung(s)).toBe(0);
  });

  it('до цілі боєць іде раз на хід: хто вже ходив, по пастці на її дорозі не стріляє', () => {
    const s = battle([op('s1', at(4, 5), wield('shotgun')), foe('a1', at(14, 5), { hp: 200, maxHp: 200 })]);
    moveUnit(s, 's1', [at(5, 5)]);
    botTurn(s);
    expect(shots(s)).toEqual([]);
  });

  it('відступ пораненого, заряди «Диверсії» й вузли щита Вартового — теж', () => {
    const run = (change: (s: GameState) => void, args: [EvacPolicy?, HoldMode?, boolean?, BotTactics?] = []): GameState => {
      const s = battle([op('s1', at(5, 5)), far()], undefined, { enemyZone: [at(2, 15)] }); // без мети — ліворуч, не в прохід
      change(s);
      botTurn(s, ...args);
      return s;
    };
    expect(shots(run(() => undefined))).toEqual([]);
    const back = run(
      (s) => {
        s.evacZone = [at(12, 5)];
        s.units[0].hp = 3;
      },
      [{ woundedAtOrBelow: 0.5 }]
    );
    expect(shots(back).length).toBeGreaterThan(0);
    const charges = run((s) => {
      s.objective = {
        kind: 'sabotage',
        charges: [at(3, 5), at(12, 5)],
        planted: [true, false],
        fuse: 0,
      } as unknown as GameState['objective'];
    });
    expect(shots(charges).length).toBeGreaterThan(0);
    const nodes = run((s) => {
      s.units.push(makeEnemy('warden', 'w', 0, at(5, 12), 1), foe('n1', at(12, 9), { node: true, anchor: true } as Partial<Unit>));
      Object.assign(unit(s, 'w'), { raged: true });
      s.units[0].weapon = { ...WEAPONS.shotgun };
    });
    expect(shots(nodes).length).toBeGreaterThan(0);
  });

  it('патруль «Позиції» після тихих ходів — теж; до того — дозор на місці', () => {
    const s = battle([op('s1', at(5, 5)), far()]);
    turns(s, PATROL_QUIET_TURNS, [undefined, 'cover', true]);
    expect([shots(s).length, unit(s, 's1').pos]).toEqual([0, at(5, 5)]);
    turns(s, 3, [undefined, 'cover', true]);
    expect(shots(s).length).toBeGreaterThan(0);
  });

  it('клітинка біля мети — сама пастка: решта сусідів за нею, тож стріляє, а не чекає', () => {
    const s = battle([op('s1', at(5, 5)), far()], undefined, { enemyZone: [at(9, 5)] });
    botTurn(s);
    expect(shots(s).length).toBeGreaterThan(0);
  });

  it('шлях в обхід є, лише AP на хід бракує, — не стріляє', () => {
    const s = battle([op('s1', at(5, 5)), far()]);
    s.map = { ...s.map, blocked: new Set(WALL.filter((c) => c !== '8,9')) };
    turns(s, PATROL_QUIET_TURNS, [undefined, 'cover', true]);
    s.units[0].ap = OVERWATCH_AP_COST; // на крок патруля AP не лишається, на постріл — рівно
    botTurn(s, undefined, 'cover', true);
    expect([shots(s).length, unit(s, 's1').overwatch]).toEqual([0, true]);
  });

  it('шлях закрито не пасткою (стіна без проходу) — по поміченій збоку не стріляє', () => {
    const s = battle([op('s1', at(5, 5)), far()], [trap(at(7, 5))]);
    s.map = { ...s.map, blocked: new Set([...WALL, '8,5']) };
    turns(s, 2);
    expect(shots(s)).toEqual([]);
  });
});

describe('«Жайвір» над дорогою з пастками (ADR-0368 п. 31)', () => {
  const lark: UnitItems = { medkit: false, grenade: false, skylark: true };
  const scene = (objective: unknown): GameState => {
    const s = battle([op('s1', at(2, 5)), op('s2', at(2, 6)), far()], [], { items: { s1: { ...lark } } });
    s.map = { ...s.map, blocked: new Set(), vision: 6 };
    s.objective = objective as GameState['objective'];
    return s;
  };

  it('«Якір», гніздо — дорога до зони ворогів; «Диверсія» — до найближчого заряду, що лишився', () => {
    const anchor = larkSpot(scene({ kind: 'anchor' }))!;
    expect(larkSpot(scene({ kind: 'nest' }))).toEqual(anchor);
    const road = [at(2, 5), ...findPath(scene(undefined), at(2, 5), at(17, 5))!];
    const fresh = road.filter((c) => distance(c, anchor.pos) <= SKYLARK_VISION && distance(c, at(2, 5)) > 6);
    expect(fresh.length, JSON.stringify(anchor.pos)).toBeGreaterThanOrEqual(7);
    const charges = [at(2, 16), at(2, 19), at(17, 5)];
    const go = (planted: boolean[]): Vec2 => larkSpot(scene({ kind: 'sabotage', charges, planted, fuse: 0 }))!.pos;
    expect(go([false, false, false])).toEqual(at(2, 12)); // огляд 4 — до самого заряду
    expect(go([true, true, false])).toEqual(anchor.pos);
  });

  it('уся дорога на виду — не запускає', () => {
    const s = scene({ kind: 'anchor' });
    s.enemyZone = [at(8, 5)];
    expect(larkSpot(s)).toBeNull();
  });
});

describe('бій до кінця', () => {
  it('єдиний прохід під пасткою: авто-бій доходить до результату, а не до ліміту півходів', () => {
    for (const weapon of ['rifle', 'sniper', 'jet'] as const) {
      const s = battle([op('s1', at(3, 5), { ...wield(weapon), firingAccuracy: 0.9 }), foe('a1', at(17, 5), { hp: 4, maxHp: 4 })]);
      expect(autoBattle(s, 120, undefined, false, true).outcome, weapon).not.toBe('триває');
    }
  });
});
