// src/core/ai-bot.test.ts
// пR.3 (ADR-0038): тести демо-бота гравця й авто-бою, перенесені з
// src/bot.test.ts без зміни тверджень (логіка попередньо перевірена в пісочниці).
// Покроковий драйвер: лог DemoSteps байт-у-байт ідентичний миттєвому autoBattle.

import { describe, expect, it } from 'vitest';
import {
  blastChainZone,
  createGame,
  endTurn,
  evacuate,
  type GameEvent,
  type GameMap,
  type GameState,
  GRENADE_AP_COST,
  GRENADE_RANGE,
  HEAL_AP_COST,
  hiddenFrom,
  makeUnit,
  mulberry32,
  OVERWATCH_AP_COST,
  RIFLE,
  type RNG,
  type Unit,
  type UnitItems,
  type UnitRole,
  type Vec2,
  type Weapon,
} from './combat';
import { advanceTime, createGeoGame, type GeoState } from './geo';
import {
  alienPatrol,
  aliensTurn,
  autoBattle,
  type BotTactics,
  botTurn,
  DemoSteps,
  type EvacPolicy,
  type HoldMode,
  jetDirection,
  PATROL_QUIET_TURNS,
  CONVOY_QUIET_TURNS,
  ESCORT_JAM_TURNS,
  RESCUE_STANDOFF,
  scoutEnemyTurn,
  STALL_TURNS,
} from './ai-bot';
import {
  createIncidentMission,
  createMission,
  type CreateMissionOptions,
  createRitualMission,
  createSealMission,
  createStormMission,
  makeCivilian,
  makeSoldier,
  type Mission,
  missionOutcome,
  SQUAD_SPAWN,
} from './mission';
import { createRoster, missionSquad, readySoldiers } from './squad';
import { REGION_IDS, type RegionId } from './regions';
import { botArmor, botWeapon, CAMPAIGN_POLICY, DEFAULT_PARTY_POLICY, type PartyBotPolicy, partyBotScienceStep } from './party-bot';
import { LAUNCHER, SHOTGUN, SNIPER_RIFLE, STEAM_GUN, WEAPONS, weaponWith } from './weapons';
import { INCIDENT_TYPES } from './incidents';
import { campaignTick } from './campaign';
import { completeGate, createAssault, createGateMission, createHeartMission } from './assault';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { completeSortie, enterThirdGoal } from './third-goal';
import { createFinaleMission, createSortieMission } from './beyond';
import { createParty, type Party } from './save';
import { makeEnemy } from './enemies';
import { sideVisibleCells, visibleEnemies } from './map';
import { bestPathToNeighbors, reachable } from './ai-utils';
import { equipWeapon } from './workshop';
// Спільні допоміжні функції тестів бота (раніше дублювались у кожному describe, #933).
const minRoll: RNG = () => 0;
const openMap = (w = 20, h = 20, blocked: string[] = []): GameMap => ({ width: w, height: h, blocked: new Set(blocked) });
const at = (x: number, y: number): Vec2 => ({ x, y });
const op = (id: string, pos: Vec2, extra: Partial<Unit> = {}): Unit => makeUnit({ id, side: 'player', pos, ...extra });
const battle = (units: Unit[], map: GameMap = openMap()): GameState => createGame({ map, units, rng: minRoll, startingSide: 'player' });

// Геопартія з вручну «посадженим» НЛО (спавн вимкнено) — для точкових сценаріїв.
function mkGeo(probeId: string, kind: 'розвідник' | 'збирач' = 'розвідник', ticks = 0): GeoState {
  const g = createGeoGame({ seed: 9, spawnChance: 0 });
  if (ticks > 0) advanceTime(g, ticks);
  g.probes.push({
    id: probeId,
    kind,
    pos: { ...g.base },
    target: { ...g.base },
    detected: true,
    status: 'приземлився',
    landedTicksLeft: 16,
  });
  return g;
}

function mkMission(probeId: string, kind?: 'розвідник' | 'збирач', ticks = 0): Mission {
  return createMission(mkGeo(probeId, kind, ticks), probeId, { squad: missionSquad(createRoster()) });
}

describe('bot: хід гравця', () => {
  it('без видимих цілей солдати висуваються до зони НЛО і передають хід', () => {
    const m = mkMission('u1');
    const before = JSON.stringify(m.state.units.filter((u) => u.side === 'player').map((u) => u.pos));
    const actions = botTurn(m.state);
    const after = JSON.stringify(m.state.units.filter((u) => u.side === 'player').map((u) => u.pos));
    expect(actions).toBeGreaterThan(0);
    expect(m.state.activeSide).toBe('alien');
    expect(after).not.toBe(before);
  });

  it('не в хід гравця → помилка', () => {
    const m = mkMission('u2');
    botTurn(m.state);
    expect(() => botTurn(m.state)).toThrow();
  });
});

describe('bot: хід прибульців', () => {
  it('aliensTurn діє і повертає хід гравцю; не в свій хід → помилка', () => {
    const m = mkMission('u3');
    botTurn(m.state);
    aliensTurn(m.state);
    expect(m.state.activeSide).toBe('player');
    expect(() => aliensTurn(m.state)).toThrow();
  });
});

describe('bot: авто-бій', () => {
  it('авто-бій завершується перемогою або поразкою, без зависань', () => {
    for (const [id, kind, ticks] of [
      ['uA', 'розвідник', 0],
      ['uB', 'збирач', 7],
      ['uC', 'розвідник', 14],
      ['uD', 'збирач', 21],
      ['uE', 'розвідник', 28],
    ] as const) {
      // п26.4 (ADR-0216): з висадкою за сідом бот без розвідки може розминутись із ворогом (uC — тупик 204 (а),
      // розвідка бота партії — п26.6), тож авто-бій — з розвідкою, як «Авто» (ADR-0215)
      const r = autoBattle(mkMission(id, kind as 'розвідник' | 'збирач', ticks).state, 240, undefined, false, true);
      expect(['перемога', 'поразка']).toContain(r.outcome);
      expect(r.halfTurns).toBeGreaterThan(0);
      expect(r.halfTurns).toBeLessThan(240);
    }
  });

  it('авто-бій детермінований: та сама місія → той самий лог', () => {
    const a = mkMission('uX', 'збирач', 21);
    const b = mkMission('uX', 'збирач', 21);
    autoBattle(a.state);
    autoBattle(b.state);
    expect(JSON.stringify(a.state.log)).toBe(JSON.stringify(b.state.log));
  });
});

describe('П6.16: покроковий драйвер демо (DemoSteps)', () => {
  it('лог байт-у-байт ідентичний миттєвому autoBattle; результат і півходи збігаються', () => {
    for (const [id, kind, ticks] of [
      ['uS', 'розвідник', 0],
      ['uT', 'збирач', 7],
      ['uU', 'розвідник', 21],
    ] as const) {
      const instant = mkMission(id, kind, ticks);
      const stepped = mkMission(id, kind, ticks);
      const res = autoBattle(instant.state, 240, undefined, false, true); // п26.3: драйвер «Авто» — з розвідкою
      const drv = new DemoSteps(240);
      let acted = 0;
      let guard = 0;
      for (;;) {
        const r = drv.step(stepped.state);
        if (r.acted) acted++;
        if (r.over) break;
        if (guard++ > 100000) throw new Error('покрокове демо не завершується');
      }
      expect(JSON.stringify(stepped.state.log)).toBe(JSON.stringify(instant.state.log));
      expect(missionOutcome(stepped.state)).toBe(res.outcome);
      expect(drv.halfTurnsDone).toBe(res.halfTurns);
      expect(acted).toBeGreaterThan(0);
    }
  });

  it('over — термінальний: після завершення step більше нічого не робить', () => {
    const m = mkMission('uV', 'розвідник', 0);
    const drv = new DemoSteps(240);
    let guard = 0;
    for (;;) {
      const r = drv.step(m.state);
      if (r.over) break;
      if (guard++ > 100000) throw new Error('покрокове демо не завершується');
    }
    const len = m.state.log.length;
    expect(drv.step(m.state)).toEqual({ acted: false, over: true });
    expect(m.state.log.length).toBe(len); // стан не рухається
  });
});

// пR.3 (гейт codecov/patch): глухі кути soldierStep — солдат у «замкненій кишені»:
// 4 сусідні клітинки заблоковані → рух неможливий, але діагональний LOS з (2,2)
// до (5,5) вільний ((3,3), (4,4) не заблоковані). Обидва без-дієві виходи:
// без видимих цілей нема шляху до зони НЛО; із видимою ціллю — AP замало на
// постріл (мін. snap = 3 AP при ap = 2) і шляху до цілі нема.
describe('bot: глухий кут — солдат без ходу', () => {
  function pocket(): GameState {
    return createGame({
      map: { width: 20, height: 20, blocked: new Set(['1,2', '2,1', '2,3', '3,2']) },
      rng: mulberry32(42),
      startingSide: 'player',
      units: [makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 }, ap: 2, maxAp: 2 })],
    });
  }

  it('без видимих цілей і без шляху до зони НЛО — 0 дій, хід передано', () => {
    const g = pocket();
    expect(botTurn(g)).toBe(0);
    expect(g.activeSide).toBe('alien');
    expect(g.log.filter((e) => e.type === 'move')).toHaveLength(0);
  });

  it('ціль видима, AP замало на постріл, шляху нема — 0 дій, без пострілів', () => {
    const g = pocket();
    g.units.push(makeUnit({ id: 'a1', side: 'alien', pos: { x: 5, y: 5 } }));
    expect(botTurn(g)).toBe(0);
    expect(g.log.filter((e) => e.type === 'shot' || e.type === 'move')).toHaveLength(0);
    expect(g.activeSide).toBe('alien');
  });
});

// --- П11.4 (ADR-0058/0038): синхронізація бота з витратниками ---

// Гра з солдатом (2,2), сусідом (3,2) і парою прибульців поруч (8,2)/(8,3).
function itemsBotGame(items?: Record<string, UnitItems>): GameState {
  return createGame({
    map: { width: 20, height: 20, blocked: new Set() },
    rng: mulberry32(42),
    items,
    units: [
      makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } }),
      makeUnit({ id: 's2', side: 'player', pos: { x: 3, y: 2 } }),
      makeUnit({ id: 'a1', side: 'alien', pos: { x: 8, y: 2 } }),
      makeUnit({ id: 'a2', side: 'alien', pos: { x: 8, y: 3 } }),
    ],
  });
}

describe('bot: лікування при пораненні (П11.4)', () => {
  it('поранений солдат з гелем лікує собі до стрільби; витратник списано', () => {
    const g = itemsBotGame({ s1: { medkit: true, grenade: false } });
    g.units[0].hp = 5;
    const actions = botTurn(g);
    expect(g.log[0]).toEqual({ type: 'heal', unitId: 's1', targetId: 's1', healed: 3 });
    expect(g.units[0].hp).toBe(8);
    expect(g.items?.s1.medkit).toBe(false);
    expect(actions).toBeGreaterThan(0);
  });

  it('здоровий солдат гель не витрачає', () => {
    const g = itemsBotGame({ s1: { medkit: true, grenade: false } });
    botTurn(g);
    expect(g.items?.s1.medkit).toBe(true);
    expect(g.log.some((e) => e.type === 'heal')).toBe(false);
  });
});

describe('bot: граната при скупченні ворогів (П11.4)', () => {
  it('двоє ворогів поруч і без союзників у зоні — кидок по епіцентру', () => {
    const g = itemsBotGame({ s1: { medkit: false, grenade: true } });
    // сунемо кидача ближче: (7,2) — обидва вороги в дальності ≤6 і видимі
    g.units[0].pos = { x: 7, y: 5 };
    const actions = botTurn(g);
    const ev = g.log.find((e) => e.type === 'grenade');
    expect(ev).toBeDefined();
    expect(g.items?.s1.grenade).toBe(false);
    expect(actions).toBeGreaterThan(0);
    // обидва вороги в зоні вибуху — обидва уражені
    const gren = g.log.find((e) => e.type === 'grenade');
    if (gren?.type === 'grenade') expect(gren.hits.map((h) => h.unitId).sort()).toEqual(['a1', 'a2']);
  });

  it('союзник у зоні — бот не кидає (не платить дружнім вогнем)', () => {
    const g = itemsBotGame({ s2: { medkit: false, grenade: true } });
    g.units[1].pos = { x: 7, y: 5 };
    g.units[0].pos = { x: 8, y: 2 }; // с1 в епіцентрі біля обох ворогів
    g.units[2].pos = { x: 8, y: 2 };
    botTurn(g);
    expect(g.log.some((e) => e.type === 'grenade')).toBe(false);
    expect(g.items?.s2.grenade).toBe(true);
  });

  it('одиничний ворог — граната не витрачається, далі звичайна логіка', () => {
    const g = itemsBotGame({ s1: { medkit: false, grenade: true } });
    g.units[3].pos = { x: 17, y: 17 }; // a2 далеко — скупчення немає
    g.units[2].pos = { x: 6, y: 2 }; // a1 поруч із s1
    botTurn(g);
    expect(g.items?.s1.grenade).toBe(true);
    expect(g.log.some((e) => e.type === 'shot')).toBe(true);
  });
});

describe('bot: ізоляція без предметів (критерій 1 П11.4)', () => {
  it('наявність невикористаних предметів не міняє хід бота: лог байт-у-байт', () => {
    const play = (items?: Record<string, UnitItems>) => {
      const g = itemsBotGame(items);
      g.units[2].pos = { x: 6, y: 2 }; // a1 біля s1: стрільба відразу
      botTurn(g); // botTurn сам завершує хід (endTurn усередині)
      g.units.forEach((u) => (u.ap = u.maxAp));
      return JSON.stringify(g.log) + '|' + g.units.map((u) => u.hp + ':' + u.ap).join(',');
    };
    // гель у здорового і граната без скупчення — жодна не спрацює
    expect(play()).toBe(play({ s1: { medkit: true, grenade: true }, s2: { medkit: true, grenade: false } }));
  });
});

// --- П15.3 (ADR-0075): бот і евакуйований (EARS 5) ---
// Евакуйований поза units: бот діє лише по state.units (botTurn/soldierStep),
// граната уражає лише юнітів у units (throwGrenade) — евакуйований
// не лікується, не витрачає витратники і не уражений вибухом.

describe('П15.3: бот не діє щодо евакуйованого (ADR-0075, EARS 5)', () => {
  it('евакуйований не лікується і не витрачає витратники — жодної дії бота щодо нього', () => {
    const m = mkMission('uV1');
    const u = m.state.units.find((x) => x.side === 'player')!;
    u.hp = 4; // поранений до евакуації
    m.state.items = { [u.id]: { medkit: true, grenade: true } };
    evacuate(m.state, u.id); // знімається з поля у списку evacuated
    botTurn(m.state);
    // жодна подія ходу бота не стосується евакуйованого (окрім його evac_unit)
    const touching = m.state.log.filter((e) => JSON.stringify(e).includes(u.id));
    expect(touching.map((e) => e.type)).toEqual(['evac_unit']);
    expect(m.state.items![u.id]).toEqual({ medkit: true, grenade: true }); // витратники не списані
  });

  it('евакуйований у клітинці зони вибуху гранати бота — не уражений, вибух лише по ворогах', () => {
    const g = createGame({
      map: { width: 20, height: 20, blocked: new Set() },
      rng: mulberry32(7),
      startingSide: 'player',
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 4, y: 4 } }), // кидач з гранатою
        makeUnit({ id: 's2', side: 'player', pos: { x: 5, y: 4 } }), // майбутній евакуйований — у хресті вибуху
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 6, y: 4 }, hp: 100, maxHp: 100 }),
        makeUnit({ id: 'a2', side: 'alien', pos: { x: 6, y: 5 }, hp: 100, maxHp: 100 }),
      ],
      items: { s1: { medkit: false, grenade: true } },
      evacZone: [{ x: 5, y: 4 }],
    });
    evacuate(g, 's2'); // його колишня клітинка залишиться у зоні вибуху — він поза полем
    botTurn(g);
    const grenade = g.log.find((e) => e.type === 'grenade') as Extract<GameEvent, { type: 'grenade' }>;
    expect(grenade).toBeDefined(); // кидок по скупченню ворогів відбувся
    expect(grenade.hits.map((h) => h.unitId).sort()).toEqual(['a1', 'a2']); // уражені лише вороги
    expect(g.evacuated![0].hp).toBe(10); // EARS 5: евакуйований у зоні вибуху не уражений
    expect(g.evacuated![0].alive).toBe(true);
  });
});

// --- Т.142 (кандидат 2): живі мутанти ai-bot.ts поза кодом Т.76 ---
// Межі умов soldierStep і grenadeTarget, запобіжники циклів aliensTurn і
// DemoSteps, ліміт півходів autoBattle/DemoSteps і точна форма результатів
// DemoSteps. Еквівалентні мутанти (повторна перевірка перед soldierStep,
// масиви, що перезаписуються до читання) — у записі Т.142 docs/workflow.md.

// Чи діяв юніт id у події (постріл, рух, кидок тощо).
const actedBy = (e: GameEvent, id: string) =>
  ('shooterId' in e && e.shooterId === id) || ('unitId' in e && e.unitId === id) || ('throwerId' in e && e.throwerId === id);
// Дії-черги юніта id: у запобіжниках циклів ціль за 3 клітинки, і кожна дія —
// автоматична черга з трьох подій shot (тому дій = пострілів / 3).
const burstsBy = (g: GameState, id: string) => g.log.filter((e) => e.type === 'shot' && e.shooterId === id && e.mode === 'auto').length / 3;

function open(units: Unit[], opts: { side?: 'player' | 'alien'; items?: Record<string, UnitItems>; blocked?: string[] } = {}) {
  return createGame({
    map: { width: 20, height: 20, blocked: new Set(opts.blocked ?? []) },
    rng: mulberry32(42),
    startingSide: opts.side ?? 'player',
    items: opts.items,
    units,
  });
}

describe('Т.142: межі витратників у soldierStep', () => {
  it(`гель: рівно ${HEAL_AP_COST} AP — лікує; на 1 AP менше — ні, без помилки`, () => {
    const g = itemsBotGame({ s1: { medkit: true, grenade: false } });
    g.units[0].hp = 5;
    g.units[0].ap = HEAL_AP_COST;
    botTurn(g);
    expect(g.log[0]).toEqual({ type: 'heal', unitId: 's1', targetId: 's1', healed: 3 });

    const h = itemsBotGame({ s1: { medkit: true, grenade: false } });
    h.units[0].hp = 5;
    h.units[0].ap = HEAL_AP_COST - 1;
    expect(() => botTurn(h)).not.toThrow();
    expect(h.log.some((e) => e.type === 'heal')).toBe(false);
    expect(h.items?.s1.medkit).toBe(true);
  });

  it('після лікування солдат діє далі в тому ж ході', () => {
    const g = itemsBotGame({ s1: { medkit: true, grenade: false } });
    g.units[0].hp = 5;
    botTurn(g);
    expect(g.log[0].type).toBe('heal');
    expect(g.log.slice(1).some((e) => actedBy(e, 's1'))).toBe(true);
  });

  it(`граната: рівно ${GRENADE_AP_COST} AP — кидок; на 1 AP менше — ні, без помилки`, () => {
    const g = itemsBotGame({ s1: { medkit: false, grenade: true } });
    g.units[0].pos = { x: 7, y: 5 };
    g.units[0].ap = GRENADE_AP_COST;
    botTurn(g);
    expect(g.log[0].type).toBe('grenade');

    const h = itemsBotGame({ s1: { medkit: false, grenade: true } });
    h.units[0].pos = { x: 7, y: 5 };
    h.units[0].ap = GRENADE_AP_COST - 1;
    expect(() => botTurn(h)).not.toThrow();
    expect(h.log.some((e) => e.type === 'grenade')).toBe(false);
    expect(h.items?.s1.grenade).toBe(true);
  });

  it('після кидка гранати солдат діє далі в тому ж ході', () => {
    const g = itemsBotGame({ s1: { medkit: false, grenade: true } });
    g.units[0].pos = { x: 7, y: 5 };
    botTurn(g);
    expect(g.log[0].type).toBe('grenade');
    expect(g.log.slice(1).some((e) => actedBy(e, 's1'))).toBe(true);
  });
});

describe('Т.142: вибір епіцентру гранати (grenadeTarget)', () => {
  const pair = (x: number, y: number) => [
    makeUnit({ id: 'a1', side: 'alien', pos: { x, y }, hp: 100, maxHp: 100 }),
    makeUnit({ id: 'a2', side: 'alien', pos: { x, y: y + 1 }, hp: 100, maxHp: 100 }),
  ];

  it(`ворог рівно на дальності ${GRENADE_RANGE} — кидок; на ${GRENADE_RANGE + 1} — ні`, () => {
    const g = open([makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 }, ap: GRENADE_AP_COST }), ...pair(2 + GRENADE_RANGE, 2)], {
      items: { s1: { medkit: false, grenade: true } },
    });
    botTurn(g);
    expect(g.log[0].type).toBe('grenade');

    const far = 2 + GRENADE_RANGE + 1;
    const h = open([makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 }, ap: GRENADE_AP_COST }), ...pair(far, 2)], {
      items: { s1: { medkit: false, grenade: true } },
    });
    expect(() => botTurn(h)).not.toThrow();
    expect(h.log.some((e) => e.type === 'grenade')).toBe(false);
  });

  it('скупчення видно лише іншому солдатові, кидач без лінії — кидка немає', () => {
    // s1 у кільці стін: жодної лінії, жодного руху; s2 бачить пару ворогів.
    const ring = ['3,4', '4,4', '5,4', '3,5', '5,5', '3,6', '4,6', '5,6'];
    const g = open(
      [
        makeUnit({ id: 's1', side: 'player', pos: { x: 4, y: 5 }, ap: GRENADE_AP_COST }),
        makeUnit({ id: 's2', side: 'player', pos: { x: 8, y: 9 }, ap: 0 }),
        ...pair(8, 5),
      ],
      { items: { s1: { medkit: false, grenade: true } }, blocked: ring }
    );
    expect(() => botTurn(g)).not.toThrow();
    expect(g.log.some((e) => e.type === 'grenade')).toBe(false);
    expect(g.items?.s1.grenade).toBe(true);
  });

  it('союзник у зоні кожного кандидата — кидка немає; той самий союзник мертвий — кидок є', () => {
    const play = (alliesAlive: boolean) => {
      const g = open(
        [
          makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 }, ap: GRENADE_AP_COST }),
          makeUnit({ id: 's2', side: 'player', pos: { x: 7, y: 2 }, alive: alliesAlive, ap: 0 }), // у хресті a1
          makeUnit({ id: 's3', side: 'player', pos: { x: 7, y: 3 }, alive: alliesAlive, ap: 0 }), // у хресті a2
          ...pair(6, 2),
        ],
        { items: { s1: { medkit: false, grenade: true } } }
      );
      botTurn(g);
      return g.log.filter((e) => e.type === 'grenade').length;
    };
    expect(play(true)).toBe(0);
    expect(play(false)).toBe(1);
  });
});

describe('Т.142: ходи, ліміти і запобіжники циклів', () => {
  it('aliensTurn у хід гравця — помилка з повідомленням', () => {
    const m = mkMission('u142a');
    expect(() => aliensTurn(m.state)).toThrow('aliensTurn: зараз не хід демонів Розриву');
  });

  it('botTurn у хід прибульців — помилка з повідомленням', () => {
    const m = mkMission('u142a');
    botTurn(m.state);
    expect(() => botTurn(m.state)).toThrow('botTurn: зараз не хід гравця');
  });

  it('DemoSteps після over не діє і на іншому стані (контракт «після over — без дій»)', () => {
    const drv = new DemoSteps(240);
    const done = mkMission('u142d', 'збирач', 7);
    let guard = 0;
    while (!drv.step(done.state).over) if (guard++ > 100000) throw new Error('не завершується');
    const fresh = mkMission('u1');
    const before = JSON.stringify(fresh.state);
    expect(drv.step(fresh.state)).toEqual({ acted: false, over: true });
    expect(drv.step(fresh.state)).toEqual({ acted: false, over: true });
    expect(JSON.stringify(fresh.state)).toBe(before);
  });

  // Прибулець із штучним запасом AP і ціль, якої не вбити: кожен aiStep — постріл.
  function alienGuard(): GameState {
    const g = open(
      [
        makeUnit({ id: 's1', side: 'player', pos: { x: 9, y: 6 }, hp: 1_000_000, maxHp: 1_000_000 }),
        makeUnit({ id: 'a1', side: 'alien', pos: { x: 6, y: 6 } }),
      ],
      { side: 'alien' }
    );
    g.units[1].ap = 1000;
    return g;
  }

  it('aliensTurn: рівно 60 дій, кожна — справжня дія ядра; хід переходить гравцю', () => {
    const g = alienGuard();
    expect(aliensTurn(g)).toBe(60);
    expect(burstsBy(g, 'a1')).toBe(60);
    expect(g.activeSide).toBe('player');
  });

  it('autoBattle зупиняється рівно на ліміті півходів', () => {
    // u142b без ліміту — перемога на 3-му півході; ліміт 2 зупиняє бій раніше
    const r = autoBattle(mkMission('u142b').state, 2);
    expect(r).toEqual({ outcome: 'триває', halfTurns: 2 });
  });

  it('DemoSteps зупиняється рівно на ліміті півходів', () => {
    const m = mkMission('u142c');
    const drv = new DemoSteps(2); // п17.4: на u142c бій закінчується на 3-му півході
    let guard = 0;
    while (!drv.step(m.state).over) if (guard++ > 10000) throw new Error('не завершується');
    expect(drv.halfTurnsDone).toBe(2);
    expect(missionOutcome(m.state)).toBe('триває');
  });

  it('DemoSteps: точна форма кожного результату; дії і півходи — як у botTurn/aliensTurn', () => {
    const instant = mkMission('u142d', 'збирач', 7);
    const stepped = mkMission('u142d', 'збирач', 7);
    let actions = 0;
    let halfTurns = 0;
    while (missionOutcome(instant.state) === 'триває' && halfTurns < 240) {
      // п26.4: DemoSteps — з розвідкою (scout, ADR-0215), тож і botTurn — з нею (з висадкою за сідом бої розходяться)
      actions += instant.state.activeSide === 'player' ? botTurn(instant.state, undefined, false, true) : aliensTurn(instant.state);
      halfTurns++;
    }
    const drv = new DemoSteps(240);
    const seen: Record<string, number> = {};
    let guard = 0;
    for (;;) {
      const r = drv.step(stepped.state);
      const k = JSON.stringify(r);
      seen[k] = (seen[k] ?? 0) + 1;
      if (r.over) break;
      if (guard++ > 100000) throw new Error('не завершується');
    }
    expect(seen).toEqual({
      [JSON.stringify({ acted: true, over: false })]: actions,
      [JSON.stringify({ acted: false, over: false })]: halfTurns,
      [JSON.stringify({ acted: false, over: true })]: 1,
    });
  });

  it('DemoSteps: солдат — не більше 60 дій за півхід, далі хід переходить', () => {
    const g = open([
      makeUnit({ id: 's1', side: 'player', pos: { x: 6, y: 6 } }),
      makeUnit({ id: 'a1', side: 'alien', pos: { x: 9, y: 6 }, hp: 1_000_000, maxHp: 1_000_000 }),
    ]);
    g.units[0].ap = 1000;
    const drv = new DemoSteps(240);
    const acted = Array.from({ length: 61 }, () => drv.step(g).acted);
    expect(acted.filter(Boolean).length).toBe(60);
    expect(acted[60]).toBe(false);
    expect(g.activeSide).toBe('alien');
    expect(burstsBy(g, 's1')).toBe(60);
  });

  it('DemoSteps: прибулець — не більше 60 дій за півхід, далі хід переходить', () => {
    const g = alienGuard();
    const drv = new DemoSteps(240);
    const acted = Array.from({ length: 61 }, () => drv.step(g).acted);
    expect(acted.filter(Boolean).length).toBe(60);
    expect(acted[60]).toBe(false);
    expect(g.activeSide).toBe('player');
    expect(burstsBy(g, 'a1')).toBe(60);
  });
});

// п18.6 (ADR-0158): дозор бота партії — тримати позицію в дозорі замість наступу (hold).
describe('п18.6: дозор бота (hold)', () => {
  function holdGame(alienPos: { x: number; y: number }, blocked: string[] = []): GameState {
    return createGame({
      map: { width: 20, height: 20, blocked: new Set(blocked) },
      rng: mulberry32(42),
      units: [
        makeUnit({ id: 's1', side: 'player', pos: { x: 2, y: 2 } }),
        makeUnit({ id: 's2', side: 'player', pos: { x: 2, y: 6 } }),
        makeUnit({ id: 'a1', side: 'alien', pos: alienPos }),
      ],
    });
  }
  const players = (g: GameState) => g.units.filter((u) => u.side === 'player');

  it('ворога не видно: кожен стає в дозор і лишається на місці; без hold — іде назустріч', () => {
    const g = holdGame({ x: 19, y: 19 });
    const acts = botTurn(g, undefined, true);
    expect(acts).toBe(2);
    expect(players(g).map((u) => [u.id, u.pos.x, u.pos.y, u.overwatch, u.maxAp - u.ap])).toEqual([
      ['s1', 2, 2, true, OVERWATCH_AP_COST],
      ['s2', 2, 6, true, OVERWATCH_AP_COST],
    ]);
    expect(g.activeSide).toBe('alien');
    const h = holdGame({ x: 19, y: 19 });
    botTurn(h);
    expect(h.log.some((e) => e.type === 'move')).toBe(true);
    expect(h.log.some((e) => e.type === 'overwatch')).toBe(false);
  });

  it(`AP менше за ${OVERWATCH_AP_COST} — без дії і без помилки; рівно ${OVERWATCH_AP_COST} — дозор`, () => {
    const g = holdGame({ x: 19, y: 19 });
    players(g)[0].ap = OVERWATCH_AP_COST - 1;
    players(g)[1].ap = OVERWATCH_AP_COST;
    expect(botTurn(g, undefined, true)).toBe(1);
    expect(players(g).map((u) => u.overwatch)).toEqual([false, true]);
    expect(g.log.some((e) => e.type === 'move')).toBe(false);
  });

  it('ціль на лінії вогню — стріляє, як без hold', () => {
    const g = holdGame({ x: 8, y: 2 });
    const h = holdGame({ x: 8, y: 2 });
    botTurn(g, undefined, true);
    botTurn(h);
    expect(g.log[0]).toMatchObject({ type: 'shot', shooterId: 's1', targetId: 'a1' });
    expect(g.log[0]).toEqual(h.log[0]);
  });

  it('ворога бачить сторона, а в бійця лінії немає — дозор замість руху до цілі', () => {
    // стіна закриває a1 від s1; s2 бачить a1 і стріляє, s1 без hold пішов би до цілі
    const wall = ['5,1', '5,2', '5,3'];
    const g = holdGame({ x: 8, y: 2 }, wall);
    const h = holdGame({ x: 8, y: 2 }, wall);
    botTurn(g, undefined, true);
    botTurn(h);
    expect(h.log.some((e) => e.type === 'move' && e.unitId === 's1')).toBe(true);
    expect(g.log.some((e) => e.type === 'move' && e.unitId === 's1')).toBe(false);
    expect(players(g)[0].overwatch).toBe(true);
  });

  // #1367: голем без дороги до загону стоїть у дозорі, загін бачить його без пострілу й чекає; `turns` повних своїх ходів
  // поспіль — без вогню
  describe('#1367: взаємний дозор — бій завмер, і загін іде до ворога', () => {
    const still = (turns: number, weapon = WEAPONS.shotgun, water: string[] = []): GameState => {
      const map = { ...openMap(), water: new Set(water) };
      const g = battle([op('s1', at(2, 2), { weapon }), makeEnemy('golem', 'a1', 0, at(2, 11))], map);
      for (let i = 0; i <= turns; i++) g.log.push({ type: 'turn', turn: i + 2, side: 'player' });
      return g;
    };
    const turn = (g: GameState): Unit => {
      botTurn(g, undefined, 'cover', true);
      return g.units[0];
    };

    it('ходом менше за STALL_TURNS — дозор на місці, далі — до ворога; бій без «Позиції» — до ворога одразу', () => {
      const early = turn(still(STALL_TURNS - 1));
      expect(early.pos).toEqual(at(2, 2));
      expect(early.overwatch).toBe(true);
      expect(turn(still(STALL_TURNS)).pos.y).toBeGreaterThan(2);
    });

    it('вогонь будь-якої сторони повертає дозор', () => {
      const g = still(STALL_TURNS);
      g.log.push({ type: 'shot', shooterId: 'a1', targetId: 's1' } as unknown as GameEvent);
      expect(turn(g).pos).toEqual(at(2, 2));
    });

    it('ворога видно, а дороги до нього немає і вода навколо ширша за дальність — дозор, а не кінець дій', () => {
      const lake = Array.from({ length: 20 * 17 }, (_, i) => (i % 20) + ',' + (3 + Math.floor(i / 20))).filter((k) => k !== '2,11');
      const g = still(STALL_TURNS, WEAPONS.shotgun, lake);
      expect(visibleEnemies(g, 'player')).toHaveLength(1);
      const boxed = turn(g);
      expect(boxed.pos).toEqual(at(2, 2));
      expect(boxed.overwatch).toBe(true);
    });

    // ADR-0382 п. 3 (#1426): дороги до ворога немає, а постріл його дістане — до найближчої такої клітинки
    it('навколо ворога вода, та дальності досить — іде туди, звідки його дістає; ходом менше за STALL_TURNS — ні', () => {
      const moat = ['1,11', '3,11', '2,10', '2,12'];
      const g = still(STALL_TURNS, WEAPONS.shotgun, moat);
      expect(turn(g).pos).toEqual(at(2, 11 - WEAPONS.shotgun.range));
      expect(g.log.some((e) => e.type === 'shot' && e.shooterId === 's1')).toBe(true);
      expect(turn(still(STALL_TURNS - 1, WEAPONS.shotgun, moat)).pos).toEqual(at(2, 2));
      const early = still(STALL_TURNS - 1, WEAPONS.shotgun, moat); // і без «Позиції»
      botTurn(early, undefined, false, true);
      expect(early.units[0].pos).toEqual(at(2, 2));
    });
  });

  it('без hold авто-бій байт-у-байт як до п18.6; з hold бій закінчується — ворог іде до зони висадки', () => {
    const a = mkMission('h1');
    const b = mkMission('h1');
    expect(autoBattle(a.state)).toEqual(autoBattle(b.state, 240, undefined, false));
    expect(JSON.stringify(a.state.log)).toBe(JSON.stringify(b.state.log));
    const c = mkMission('h1');
    const r = autoBattle(c.state, 240, undefined, true);
    expect(r.outcome).not.toBe('триває');
    expect(c.state.log.some((e) => e.type === 'overwatch')).toBe(true);
  });
});

describe('п25.5 (ADR-0211): патруль демонів — alienPatrol', () => {
  const units = (): Unit[] => [
    makeUnit({ id: 's1', side: 'player', pos: { x: 18, y: 15 } }),
    makeUnit({ id: 't1', side: 'player', pos: { x: 17, y: 2 }, turret: true }),
    makeUnit({ id: 'a1', side: 'alien', pos: { x: 1, y: 0 } }),
  ];
  it('місія (без homeZone) — зона висадки, як досі', () => {
    expect(alienPatrol(createGame({ map: openMap(), units: units() }))).toBe(SQUAD_SPAWN);
  });
  it('штурм на мапі бази — живі захисники (бійці й турелі); нікого — зона загону', () => {
    const home = [{ x: 19, y: 15 }];
    const st = createGame({ map: openMap(), units: units(), homeZone: home });
    expect(st.homeZone).toEqual(home);
    expect(st.homeZone).not.toBe(home); // копія — бій зону не мутує
    expect(alienPatrol(st)).toEqual([
      { x: 18, y: 15 },
      { x: 17, y: 2 },
    ]);
    st.units[0].alive = false;
    expect(alienPatrol(st)).toEqual([{ x: 17, y: 2 }]);
    st.units[1].alive = false;
    expect(alienPatrol(st)).toEqual(home);
  });
});

describe('п25.6 (ADR-0212): «Авто» у штурмі бази — тримати позицію в дозорі', () => {
  // ворог далеко за оглядом (12): бійця не видно — без homeZone боєць іде до зони ворогів, у штурмі — дозор на місці
  const units = (): Unit[] => [
    makeUnit({ id: 's1', side: 'player', pos: { x: 19, y: 19 } }),
    makeUnit({ id: 'a1', side: 'alien', pos: { x: 0, y: 0 } }),
  ];
  it('без видимого ворога: місія — хід до зони ворогів; штурм (homeZone) — дозор, без ходу', () => {
    const m = createGame({ map: openMap(), units: units(), enemyZone: [{ x: 0, y: 0 }] });
    botTurn(m);
    expect(m.log.some((e) => e.type === 'move' && e.unitId === 's1')).toBe(true);
    const a = createGame({ map: openMap(), units: units(), enemyZone: [{ x: 0, y: 0 }], homeZone: [{ x: 19, y: 19 }] });
    botTurn(a);
    expect(a.log.some((e) => e.type === 'move')).toBe(false);
    expect(a.units[0].overwatch).toBe(true);
    expect(a.units[0].pos).toEqual({ x: 19, y: 19 });
  });
  it('ворога видно — стріляє, як без homeZone (дозор лише без видимого ворога)', () => {
    const near = (): Unit[] => [
      makeUnit({ id: 's1', side: 'player', pos: { x: 10, y: 10 } }),
      makeUnit({ id: 'a1', side: 'alien', pos: { x: 13, y: 10 } }),
    ];
    const m = createGame({ map: openMap(), units: near(), rng: () => 0 });
    const a = createGame({ map: openMap(), units: near(), rng: () => 0, homeZone: [{ x: 10, y: 10 }] });
    botTurn(m);
    botTurn(a);
    // до загибелі ворога — ті самі постріли; далі ворога не видно: у місії — хід до зони ворогів, у штурмі — ні
    const upToDeath = (log: GameState['log']): GameState['log'] => log.slice(0, log.findIndex((e) => e.type === 'death') + 1);
    expect(upToDeath(a.log)).toEqual(upToDeath(m.log));
    expect(a.log.some((e) => e.type === 'shot')).toBe(true);
    expect(m.log.some((e) => e.type === 'move')).toBe(true);
    expect(a.log.some((e) => e.type === 'move')).toBe(false);
  });
});

// Розвідка бота «Авто» у ході ворогів (251 (в)), бот партії з розвідкою (252 (а), поле політики `scout`).
describe('Розвідка бота «Авто» і порятунок без тупиків', () => {
  const zone = [
    { x: 2, y: 2 },
    { x: 3, y: 2 },
    { x: 2, y: 3 },
  ];
  const inZone = (u: Unit) => zone.some((z) => z.x === u.pos.x && z.y === u.pos.y);
  // бій «Порятунку» без видимого ворога: ворог за оглядом у дальньому куті
  function rescue(units: Unit[], blocked: string[] = []): GameState {
    const st = createGame({
      map: { width: 40, height: 40, blocked: new Set(blocked) },
      units: [...units, makeUnit({ id: 'a1', side: 'alien', pos: { x: 39, y: 39 } })],
      evacZone: zone,
    });
    st.objective = { kind: 'rescue', need: 1 };
    return st;
  }
  const civ = (id: string, x: number, y: number) => makeUnit({ id, side: 'player', pos: { x, y }, civilian: true });
  const soldier = (id: string, x: number, y: number) => makeUnit({ id, side: 'player', pos: { x, y } });

  describe('п37.2 (251 (б)): «Порятунок» — бійці не займають точку евакуації і шлях цивільного до неї', () => {
    it('троє бійців на всіх клітинках точки — сходять з неї, цивільний евакуюється (на main — тупик)', () => {
      const st = rescue([soldier('s1', 2, 2), soldier('s2', 3, 2), soldier('s3', 2, 3), civ('c1', 4, 5)]);
      botTurn(st, undefined, false, true);
      expect(st.units.filter((u) => u.side === 'player' && !u.civilian && inZone(u))).toHaveLength(0);
      endTurn(st);
      botTurn(st, undefined, false, true);
      expect((st.evacuated ?? []).map((u) => u.id)).toContain('c1');
    });

    it('боєць у єдиному проході стіни — переходить з нього, і цивільний іде до точки', () => {
      // стіна y = 5 на всю ширину з проходом у (6, 5); боєць стоїть у проході, цивільний — за стіною
      const wall = Array.from({ length: 40 }, (_, x) => x + ',5').filter((k) => k !== '6,5');
      const st = rescue([soldier('s1', 6, 5), civ('c1', 6, 8)], wall);
      botTurn(st, undefined, 'cover', true);
      const s1 = st.units.find((u) => u.id === 's1')!;
      expect(s1.pos).not.toEqual({ x: 6, y: 5 });
      expect(st.units.find((u) => u.id === 'c1')!.pos.y).toBeLessThan(8); // пройшов прохід
    });

    it('біля цивільного — попереду до точки, але не ближче за RESCUE_STANDOFF і не на шляху цивільного; далі дозор', () => {
      const st = rescue([soldier('s1', 10, 10), civ('c1', 11, 11)]);
      botTurn(st, undefined, false, true);
      const s1 = st.units.find((u) => u.id === 's1')!;
      const toZone = Math.min(...zone.map((z) => Math.max(Math.abs(z.x - s1.pos.x), Math.abs(z.y - s1.pos.y))));
      expect(toZone).toBeLessThan(7); // з (10, 10) — ближче до точки
      expect(toZone).toBeGreaterThanOrEqual(RESCUE_STANDOFF);
      expect(s1.overwatch).toBe(true);
      const c1 = st.units.find((u) => u.id === 'c1')!;
      expect(c1.pos.x + c1.pos.y).toBeLessThan(22); // цивільний пішов своїм шляхом
    });

    it('аудит PR #731: двоє бійців разом замикають прохід шириною 2 (кожен окремо — ні) — обидва сходять', () => {
      // стіна y = 5 з проходом (6, 5)–(7, 5); бійці — в обох клітинках проходу, цивільний — за стіною
      const wall = Array.from({ length: 40 }, (_, x) => x + ',5').filter((k) => k !== '6,5' && k !== '7,5');
      const st = rescue([soldier('s1', 6, 5), soldier('s2', 7, 5), civ('c1', 6, 8)], wall);
      botTurn(st, undefined, 'cover', true);
      expect(st.units.find((u) => u.id === 'c1')!.pos.y).toBeLessThan(8); // пройшов прохід
    });

    it('аудит PR #731: боєць ближче за RESCUE_STANDOFF до точки, поза шляхом цивільного і біля нього — дозор на місці', () => {
      const st = rescue([soldier('s1', 4, 4), civ('c1', 2, 7)]);
      botTurn(st, undefined, false, true);
      const s1 = st.units.find((u) => u.id === 's1')!;
      expect(s1.pos).toEqual({ x: 4, y: 4 });
      expect(s1.overwatch).toBe(true);
    });

    // #1369: цивільний — у кінці тупика завширшки 1 (x = 6, y 5–12); боєць у ньому сходить з дороги, а звідти до цивільного
    // далі за ESCORT_RANGE — він вертався й щоходу спинявся в тупику
    describe('#1369: єдиний прохід до цивільного, бій завмер', () => {
      // `turns` повних своїх ходів поспіль вогню немає; тупик — від y = 5 до цивільного на y = end
      const jam = (turns: number, s1: Vec2 = at(6, 9), c1: Vec2 = at(6, 12), end = 12) => {
        const wall = Array.from({ length: 40 * (end - 4) }, (_, i) => (i % 40) + ',' + (5 + Math.floor(i / 40)));
        const unarmed = { ...makeCivilian(0), pos: c1 }; // id — 'c1'
        const st = rescue([soldier('s1', s1.x, s1.y), unarmed], [...wall.filter((k) => !k.startsWith('6,')), `6,${end + 1}`]);
        for (let i = 0; i <= turns; i++) st.log.push({ type: 'turn', turn: i + 2, side: 'player' });
        return st;
      };
      const turn = (st: GameState) => {
        const [s1, c1] = st.units;
        botTurn(st, undefined, false, true);
        return { s1, c1 };
      };

      it('боєць сходить з дороги й стоїть у дозорі, цивільний виходить; ходом менше за STALL_TURNS — ні', () => {
        const early = turn(jam(STALL_TURNS - 1));
        expect(early.s1.pos.x).toBe(6);
        expect(early.c1.pos).toEqual(at(6, 12));

        const free = turn(jam(STALL_TURNS));
        expect(free.s1.pos.y).toBeLessThan(5);
        expect(free.s1.overwatch).toBe(true);
        expect(free.c1.pos.y).toBeLessThan(12);
      });

      it('боєць поза шляхом у тупик не йде; цивільний щойно ходив чи вже на точці — затору немає', () => {
        const aside = turn(jam(STALL_TURNS, at(20, 2)));
        expect(aside.s1.pos).toEqual(at(20, 2));
        expect(aside.s1.overwatch).toBe(true);

        const walked = jam(STALL_TURNS, at(20, 2));
        walked.log.push({ type: 'move', unitId: 'c1', from: at(6, 11), to: at(6, 12) });
        expect(turn(walked).s1.pos).not.toEqual(at(20, 2));
        // удвічі довша тиша — затор, хоч цивільний і ходить; ходом менше — ще ні
        const pacing = (turns: number) => {
          const st = jam(turns, at(20, 2));
          st.log.push({ type: 'move', unitId: 'c1', from: at(6, 11), to: at(6, 12) });
          return turn(st).s1.pos;
        };
        expect(pacing(2 * STALL_TURNS - 1)).not.toEqual(at(20, 2));
        expect(pacing(2 * STALL_TURNS)).toEqual(at(20, 2));
        expect(turn(jam(STALL_TURNS, at(20, 2), at(2, 2))).s1.pos).not.toEqual(at(20, 2));
      });

      it('довгий тупик, за хід не вийти: боєць іде до виходу, і бій закінчується', () => {
        const st = jam(STALL_TURNS, at(6, 26), at(6, 28), 28);
        const { s1 } = turn(st);
        expect(s1.pos).toEqual(at(6, 26 - s1.maxAp));
        st.units = st.units.filter((u) => u.side === 'player');
        expect(autoBattle(st, 60, undefined, false, true).outcome).toBe('перемога');
      });

      // аудит PR #1377: дороги немає й без бійців — дозор лишав би пастку в проході до ліміту півходів
      it.each([
        [3, 7],
        [9, 7],
        [8, 10],
      ])('прохід закрила помічена пастка — боєць на y = %i знімає її на y = %i, а не стоїть у дозорі', (y, trap) => {
        const st = jam(STALL_TURNS, at(6, y));
        st.traps = [{ kind: 'rift', pos: at(6, trap), side: 'alien', by: 'rift', seen: true }];
        turn(st);
        expect(st.log.some((e) => e.type === 'barrel_shot' && e.trap)).toBe(true);
      });
    });

    // голий бій, що на main стояв до межі 240 півходів і з «Позицією», і без неї (бійці замикали прохід до точки)
    it('сід 412, «Схід»: результат до межі і з «Позицією», і без неї; DemoSteps = autoBattle', () => {
      const naked = () => {
        const geo = createGeoGame({ seed: 412 });
        geo.minute = 412 * 30;
        const region: RegionId = 'east';
        const incidents = {
          list: [{ id: 'i412', type: 'порятунок' as const, region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
          nextId: 413,
          day: 1,
        };
        const squad = [1, 2, 3].map((i) => makeSoldier('s' + i, 'Боєць ' + i));
        return createIncidentMission(geo, incidents, 'i412', { squad, threat: 0 }).state;
      };
      for (const hold of [false, 'cover'] as const) expect(autoBattle(naked(), 240, undefined, hold, true).halfTurns).toBeLessThan(240);
      const a = naked();
      const b = naked();
      autoBattle(a, 240, undefined, 'cover', true);
      const drv = new DemoSteps(240, 'cover');
      for (let r = drv.step(b); !r.over; r = drv.step(b));
      expect(JSON.stringify(b.log)).toBe(JSON.stringify(a.log));
    });
  });

  describe('#1151: затор в «Ескорті» — бійці звільняють прохід, техномант іде сам', () => {
    // тупик завширшки 1 (x = 6, y 0–3) з точкою (6, 0) у кінці, техномант — перед ним; уже `turns` повних своїх ходів поспіль
    // ніхто не стріляв і техномант не рухався
    const wall = Array.from({ length: 40 * 4 }, (_, i) => (i % 40) + ',' + Math.floor(i / 40)).filter((k) => !k.startsWith('6,'));
    const jam = (turns: number, units: Unit[] = [soldier('s1', 6, 1)]) => {
      const st = rescue([...units, civ('tech', 6, 5)], wall);
      st.objective = { kind: 'escort', id: 'tech', zone: [{ x: 6, y: 0 }] };
      st.enemyZone = [{ x: 6, y: 0 }]; // як у місії «Ескорту»: без ворога боєць іде до точки
      for (let i = 0; i <= turns; i++) st.log.push({ type: 'turn', turn: i + 2, side: 'player' });
      return st;
    };
    const tech = (st: GameState) => st.units.find((u) => u.id === 'tech')!;

    it('боєць біля точки замкнув тупик — сходить зі шляху, і техномант іде; без ESCORT_JAM_TURNS тихих ходів — стоїть', () => {
      const st = jam(ESCORT_JAM_TURNS);
      botTurn(st, undefined, 'cover', true);
      expect(st.units.find((u) => u.id === 's1')!.pos.x).not.toBe(6);
      expect(tech(st).pos.y).toBeLessThan(5);

      const early = jam(ESCORT_JAM_TURNS - 1);
      botTurn(early, undefined, 'cover', true);
      expect(early.units.find((u) => u.id === 's1')!.pos).toEqual({ x: 6, y: 1 });
      expect(tech(early).pos).toEqual({ x: 6, y: 5 });
    });

    it('у заторі техномант іде без бійця поруч, боєць поза його шляхом — у дозорі; постріл затор знімає', () => {
      const far = () => jam(ESCORT_JAM_TURNS, [soldier('s1', 20, 20)]);
      const st = far();
      botTurn(st, undefined, 'cover', true);
      expect(st.units.find((u) => u.id === 's1')!.pos).toEqual({ x: 20, y: 20 });
      expect(st.units.find((u) => u.id === 's1')!.overwatch).toBe(true);
      expect(tech(st).pos).not.toEqual({ x: 6, y: 5 });

      const shot = far();
      shot.log.push({ type: 'shot', shooterId: 's1', targetId: 'a1' } as unknown as GameState['log'][number]);
      botTurn(shot, undefined, 'cover', true);
      expect(shot.units.find((u) => u.id === 's1')!.pos).not.toEqual({ x: 20, y: 20 }); // звичайна логіка: до техноманта
    });

    // аудит PR #1157: до точки далі, ніж ходить техномант за хід (AP 10)
    it('у заторі техномант іде сам і тоді, коли до точки далеко; видно ворога чи щойно ходив — ні', () => {
      const far = (foe: Vec2 = { x: 39, y: 39 }) => {
        const st = jam(ESCORT_JAM_TURNS, [soldier('s1', 20, 20)]);
        tech(st).pos = { x: 6, y: 18 };
        st.units.find((u) => u.id === 'a1')!.pos = foe;
        return st;
      };
      const st = far();
      botTurn(st, undefined, 'cover', true);
      expect(tech(st).pos.y).toBeLessThan(18);

      const seen = far({ x: 22, y: 20 });
      seen.units.find((u) => u.id === 's1')!.ap = 0;
      botTurn(seen, undefined, 'cover', true);
      expect(tech(seen).pos).toEqual({ x: 6, y: 18 });

      const walked = far();
      walked.units.find((u) => u.id === 's1')!.ap = 0;
      walked.log.push({ type: 'move', unitId: 'tech', from: { x: 6, y: 19 }, to: { x: 6, y: 18 } });
      botTurn(walked, undefined, 'cover', true);
      expect(tech(walked).pos).toEqual({ x: 6, y: 18 });
    });

    it('#1360: техномант ходить туди й назад, а вогню немає CONVOY_QUIET_TURNS ходів — теж затор; ходом менше — ні', () => {
      const pacing = (turns: number) => {
        const st = jam(turns);
        st.log = st.log.flatMap((e) => [e, { type: 'move', unitId: 'tech', from: { x: 6, y: 6 }, to: { x: 6, y: 5 } }]);
        return st;
      };
      const st = pacing(CONVOY_QUIET_TURNS);
      botTurn(st, undefined, 'cover', true);
      expect(st.units.find((u) => u.id === 's1')!.pos.x).not.toBe(6);
      expect(tech(st).pos.y).toBeLessThan(5);

      const early = pacing(CONVOY_QUIET_TURNS - 1);
      botTurn(early, undefined, 'cover', true);
      expect(early.units.find((u) => u.id === 's1')!.pos).toEqual({ x: 6, y: 1 });
    });

    it('#1360: техномант на точці — стоїть, хоч інша її клітинка вільна, а AP лишились', () => {
      const st = rescue([soldier('s1', 8, 2), civ('tech', 2, 2)]);
      st.objective = { kind: 'escort', id: 'tech', zone };
      botTurn(st, undefined, 'cover', true);
      expect(tech(st).pos).toEqual({ x: 2, y: 2 });
      expect(missionOutcome(st)).toBe('перемога');
    });

    it('#1360: «Уламок» — боєць замкнув тупик носієві: у заторі сходить зі шляху, і носій доходить', () => {
      const shard = (turns: number, units = [soldier('s1', 6, 1), soldier('s2', 6, 5)]) => {
        const st = jam(turns, units);
        st.units = st.units.filter((u) => u.id !== 'tech');
        st.objective = { kind: 'shard', pos: { x: 20, y: 20 }, zone: [{ x: 6, y: 0 }], carrier: 's2' };
        return st;
      };
      const st = shard(ESCORT_JAM_TURNS);
      botTurn(st, undefined, 'cover', true);
      expect(st.units.find((u) => u.id === 's1')!.pos.x).not.toBe(6);
      endTurn(st);
      st.activeSide = 'player';
      botTurn(st, undefined, 'cover', true);
      expect(missionOutcome(st)).toBe('перемога');

      const early = shard(ESCORT_JAM_TURNS - 1);
      botTurn(early, undefined, 'cover', true);
      expect(early.units.find((u) => u.id === 's1')!.pos).toEqual({ x: 6, y: 1 });

      // носій сам себе не чекає: єдиний прохід закрила пастка — він стріляє по ній, а не стає в дозор
      const alone = shard(ESCORT_JAM_TURNS, [soldier('s2', 6, 5)]);
      alone.traps = [{ kind: 'rift', pos: { x: 6, y: 3 }, side: 'alien', by: 'rift', seen: true }];
      botTurn(alone, undefined, false, true);
      expect(alone.traps).toBeUndefined();
    });

    // голий бій, що до #1151 стояв до межі 240 півходів — і в бота партії, і в «Авто» гравця з «Позицією»
    it('сід 17, «Захід»: результат до межі — бот партії й «Авто» з «Позицією»', () => {
      const naked = () => {
        const geo = createGeoGame({ seed: 17 });
        geo.minute = 17 * 30;
        const region: RegionId = 'west';
        const incidents = {
          list: [{ id: 'incident17', type: 'ескорт' as const, region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
          nextId: 18,
          day: 1,
        };
        const squad = [1, 2, 3, 4, 5].map((i) => makeSoldier('s' + i, 'Боєць ' + i));
        return createIncidentMission(geo, incidents, 'incident17', { squad, threat: 5, preset: 'норма' }).state;
      };
      const p = CAMPAIGN_POLICY;
      expect(autoBattle(naked(), 240, p.evac, 'cover', true, p.tactics).halfTurns).toBeLessThan(240);
      const st = naked();
      const drv = new DemoSteps(240, 'cover');
      for (let r = drv.step(st); !r.over; r = drv.step(st));
      expect(missionOutcome(st)).not.toBe('триває');
    });
  });

  describe('п37.2 (251 (в)): постріл у хід ворогів — контакт розвідки «Авто»', () => {
    const openField = { width: 20, height: 20, blocked: new Set<string>() };
    const game = () =>
      createGame({
        map: openField,
        units: [makeUnit({ id: 's1', side: 'player', pos: { x: 19, y: 19 } }), makeUnit({ id: 'a1', side: 'alien', pos: { x: 0, y: 0 } })],
        enemyZone: [{ x: 0, y: 0 }],
        evacZone: [{ x: 19, y: 19 }],
      });
    const quiet = (st: GameState) => {
      for (let i = 0; i < PATROL_QUIET_TURNS; i++) {
        botTurn(st, undefined, 'cover', true);
        endTurn(st);
      }
    };
    const moved = (st: GameState, from: number) => st.log.slice(from).some((e) => e.type === 'move' && e.unitId === 's1');

    it('без пострілу — після тихих ходів патруль; постріл ворога в його хід скидає тихі ходи — дозор на місці', () => {
      const calm = game();
      quiet(calm);
      const c0 = calm.log.length;
      botTurn(calm, undefined, 'cover', true);
      expect(moved(calm, c0)).toBe(true);

      const st = game();
      quiet(st);
      const from = st.log.length;
      st.log.push({ type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: false, damage: 0 });
      scoutEnemyTurn(st, from);
      const s0 = st.log.length;
      botTurn(st, undefined, 'cover', true);
      expect(moved(st, s0)).toBe(false);
    });

    const patrolFrom = (place: (st: GameState) => void) => {
      const st = game();
      place(st);
      const from = st.log.length;
      st.log.push({ type: 'shot', shooterId: 'a1', targetId: 's1', mode: 'snap', hit: false, damage: 0 });
      scoutEnemyTurn(st, from);
      quiet(st); // перший кінець ходу лише гасить контакт: тихих ходів після нього — PATROL_QUIET_TURNS - 1
      quiet(st);
      return st.units[0].pos;
    };

    it('`lastSeen` — клітинка, де ворог упав після обміну вогнем: патруль іде першою ланкою до неї', () => {
      const s1 = patrolFrom((st) => {
        st.units[1].pos = { x: 19, y: 5 };
        st.units[1].alive = false; // убитий дозором у свій хід
      });
      expect(19 - s1.y).toBeGreaterThan(2 * (19 - s1.x)); // до (19, 5) — угору, а не по діагоналі до зони ворогів (0, 0)
    });

    // клітинка й сусіди обгороджені стіною: дороги до неї немає й на порожньому полі
    it('#1360: ланка, куди не веде жодна дорога, — патруль іде далі маршрутом, а не стоїть до ліміту', () => {
      const ring = [16, 17, 18, 19].flatMap((x) => [x + ',3', x + ',7']).concat(['16,4', '16,5', '16,6']);
      const s1 = patrolFrom((st) => {
        st.map = { ...openField, blocked: new Set(ring) };
        st.units[1].pos = { x: 18, y: 5 };
        st.units[1].alive = false;
      });
      expect(19 - s1.x).toBeGreaterThan(2); // друга ланка — зона ворогів (0, 0)

      const st = game(); // і без «Позиції»: розвідка, а не патруль
      st.map = { ...openField, blocked: new Set(ring) };
      st.enemyZone = [{ x: 18, y: 5 }];
      st.evacZone = [{ x: 0, y: 0 }]; // друга ланка
      st.units[1].alive = false;
      botTurn(st, undefined, false, true);
      expect(19 - st.units[0].pos.x).toBeGreaterThan(2);
    });

    it('аудит PR #731: ворог стріляв і пішов поза огляд — його клітинки бот не знає (до зони ворогів, не до (19, 5))', () => {
      const s1 = patrolFrom((st) => {
        st.units[1].pos = { x: 19, y: 5 };
      });
      expect(19 - s1.x).toBeGreaterThan(2); // по діагоналі до (0, 0)
    });
  });

  describe('п37.2 (252 (а)): бот партії з розвідкою — полем політики', () => {
    it('CAMPAIGN_POLICY — з розвідкою; DEFAULT_PARTY_POLICY — без неї (як до п37.2)', () => {
      expect(CAMPAIGN_POLICY.scout).toBe(true);
      expect(DEFAULT_PARTY_POLICY.scout).toBeUndefined();
    });
  });
});

// Живі мутанти ai-bot.ts. Характеризаційний еталон бота загону: відбиток журналу авто-бою (autoBattle) за сідом на всіх джерелах бою — місії
// зондів за загрозою, сім інцидентів (п51.2: «Кур'єр»), печать, штурм району, ритуал, штурм бази, Брама, «Серце» з Вартовим,
// вилазка й фінал з Аватаром — голим загоном і повним (п'ять зброй, ролі зі спеціалізаціями, усі витратники),
// за різних політик: евакуація, дозор («Позиція» і з укриттям), розвідка, тактика бота партії (BotTactics).
// Журнал бою відтворний (ADR-0003); відбиток — еталон main `ceb182c`. Навмисна зміна поведінки бота чи ворогів оновлює
// еталон тим самим PR з поясненням; невмисна — ловиться тут. Плюс: покроковий драйвер «Авто» (DemoSteps) дає той самий
// журнал, що й autoBattle з розвідкою.
describe('Еталон боїв бота: відбитки журналу', () => {
  function fnv(s: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(16).padStart(8, '0');
  }

  function geo(kind: 'розвідник' | 'збирач'): GeoState {
    const g = createGeoGame({ seed: 9, spawnChance: 0 });
    g.probes.push({
      id: 'u1',
      kind,
      pos: { ...g.base },
      target: { ...g.base },
      detected: true,
      status: 'приземлився',
      landedTicksLeft: 16,
    });
    return g;
  }

  function gateParty(): Party {
    const p = createParty(42);
    p.research.completed.push('gate-key');
    p.geo.minute = 600;
    p.campaign.threat = 30;
    return p;
  }
  function heartParty(): Party {
    const p = gateParty();
    completeGate(p, 'перемога');
    enterSecondGoal(p);
    for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
    campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
    p.geo.minute = 6000;
    return p;
  }
  function beyondParty(sorties: number): Party {
    const p = heartParty();
    completeHeart(p, 'перемога');
    enterThirdGoal(p);
    for (let i = 0; i < sorties; i++) completeSortie(p, 'перемога', 3);
    p.geo.minute += 300;
    return p;
  }

  const NAMES = ['Іван', 'Олена', 'Тарас', 'Марко', 'Ліна'];
  type Opts = CreateMissionOptions & { squad: Unit[] };
  // Голий загін — чотири стрільці; повний — п'ять зброй (і «Грім», і «Гейзер»), ролі зі спеціалізаціями, усі витратники,
  // штурмовик поранений (гель, «Польова допомога», відступ за політикою).
  function loadout(full: boolean): Opts {
    const squad = NAMES.slice(0, full ? 5 : 4).map((nm, i) => makeSoldier('s' + (i + 1), nm));
    if (!full) return { squad };
    [RIFLE, SNIPER_RIFLE, SHOTGUN, LAUNCHER, STEAM_GUN].forEach((w, i) => (squad[i].weapon = w));
    squad[0].hp = 5;
    const items: Record<string, UnitItems> = {
      s1: { medkit: true, grenade: true, stim: true },
      s2: { medkit: false, grenade: false, jammer: true, shield: true },
      s3: { medkit: true, grenade: false, smoke: true, charge: true },
      s4: { medkit: false, grenade: true, smoke: true },
      s5: { medkit: true, grenade: true, jammer: true },
    };
    const roles: Record<string, UnitRole> = {
      s1: { role: 'assault', used: false, spec: 'breakthrough' },
      s2: { role: 'sniper', used: false, spec: 'hunter' },
      s3: { role: 'medic', used: false, spec: 'rescuer', extraUses: 1 },
    };
    return { squad, items, roles };
  }

  // Ветерани: повний загін із запасом HP і точності — бої доходять до другої стадії Вартового, вузлів щита, Аватара й
  // супроводу цивільних без видимого ворога (короткі бої голого загону туди не доходять).
  function veterans(): Opts {
    const o = loadout(true);
    for (const u of o.squad) Object.assign(u, { hp: 30, maxHp: 30, firingAccuracy: 0.9 });
    return o;
  }

  type Make = (o: Opts) => Mission;
  const SOURCES: [string, Make][] = [
    ['зонд-розвідник', (o) => createMission(geo('розвідник'), 'u1', o)],
    ['зонд-збирач-60', (o) => createMission(geo('збирач'), 'u1', { ...o, threat: 60 })],
    ['зонд-90-норма', (o) => createMission(geo('розвідник'), 'u1', { ...o, threat: 90, preset: 'норма' })],
    ...INCIDENT_TYPES.map((type, i): [string, Make] => [
      type,
      (o) => {
        const id = 'incident' + (i + 1);
        const list = [{ id, type, region: REGION_IDS[i % 4], pos: { x: 1, y: 1 }, spawnedAt: 0, expiresAt: 720 }];
        return createIncidentMission(geo('збирач'), { list, nextId: i + 2, day: 0 }, id, { ...o, threat: 30 + i * 10 });
      },
    ]),
    ...[0, 1, 2, 3].map((k): [string, Make] => [
      'порятунок@' + k,
      (o) => {
        const g = geo('збирач');
        g.minute = 37 * (k + 1); // сід мапи інциденту — від id і хвилини
        const list = [
          { id: 'incident9', type: 'порятунок' as const, region: REGION_IDS[k], pos: { x: 1, y: 1 }, spawnedAt: 0, expiresAt: 720 },
        ];
        return createIncidentMission(g, { list, nextId: 10, day: 0 }, 'incident9', { ...o, threat: 20 });
      },
    ]),
    ['печать', (o) => createSealMission(geo('збирач'), 'east', { ...o, threat: 50 })],
    ['штурм району', (o) => createStormMission(geo('збирач'), 'south', { ...o, threat: 70 })],
    ['ритуал', (o) => createRitualMission(geo('збирач'), 'west', 6, { ...o, threat: 40 })],
    [
      'штурм бази',
      (o) => {
        const p = createParty(7);
        p.campaign.assaultPending = true;
        return createAssault(p, o);
      },
    ],
    ['Брама', (o) => createGateMission(gateParty(), o)],
    ['Серце', (o) => createHeartMission(heartParty(), o)],
    ['вилазка', (o) => createSortieMission(beyondParty(1), o)],
    ['фінал', (o) => createFinaleMission(beyondParty(3), o)],
  ];

  const ALL_TACTICS: BotTactics = { smokeAllies: true, beamDodge: true, bomberFirst: true, courierHunt: true };
  // Голий загін — без політики (бій «Авто» гравця без розвідки); повний — три політики бота партії. Таблиця спільна для
  // всіх джерел: на «Обороні» й «Ескорті» частина політик дає той самий журнал (дозор і тактика там нічого не міняють) —
  // дублі відбитків там очікувані, а варіанти потрібні іншим джерелам.
  const RUNS: [boolean, EvacPolicy | undefined, HoldMode, boolean, BotTactics][] = [
    [false, undefined, false, false, {}],
    [true, { woundedAtOrBelow: 0.5 }, true, false, {}],
    [true, undefined, 'cover', true, ALL_TACTICS],
    [true, { lastStanding: 2, outnumbered: true }, false, true, { smokeAllies: true, courierHunt: true }],
  ];
  const MAX_HALF_TURNS = 80;

  // п83.5 (ADR-0368): місії наступу розкладають пастки. GOLDEN і VETERAN_GOLDEN — ті самі бої без них (рядки до п83.5 не
  // змінились: решту поведінки бота міна й пастки не чіпають), TRAP_GOLDEN — з ними.
  const TRAPPED = ['якір', 'гніздо', 'диверсія', 'печать', 'ритуал', 'Брама', 'Серце', 'вилазка', 'фінал'];
  function noTraps(m: Mission): Mission {
    delete m.state.traps;
    return m;
  }

  function fight(make: Make, [full, evac, hold, scout, tactics]: (typeof RUNS)[number], traps = false): string {
    const m = traps ? make(loadout(full)) : noTraps(make(loadout(full)));
    const r = autoBattle(m.state, MAX_HALF_TURNS, evac, hold, scout, tactics);
    return `${r.outcome} ${r.halfTurns} ${fnv(JSON.stringify(m.state.log))}`;
  }

  describe('Т.451: бот загону — еталон журналу авто-боїв', () => {
    it.each(SOURCES.map(([name, make]) => [name, make] as const))('%s', (name, make) => {
      expect(make(loadout(false)).state.traps !== undefined).toBe(TRAPPED.includes(name));
      expect(RUNS.map((run) => fight(make, run))).toEqual(GOLDEN[name]);
    });
  });

  describe('п83.5: бот загону — еталон журналу авто-боїв з «Пастками Розриву»', () => {
    it.each(TRAPPED)('%s', (name) => {
      const make = SOURCES.find(([n]) => n === name)![1];
      expect(RUNS.map((run) => fight(make, run, true))).toEqual(TRAP_GOLDEN[name]);
    });
  });

  // п63.5 (Т.618, `tactics.anchorPush`): «Якір» з дозором — видно якір без пострілу, і загін стояв у дозорі до ліміту
  // півходів; з прапором (бот партії, CAMPAIGN_POLICY) — іде до якоря одразу. #1367: без прапора — коли бій завмер.
  it('Т.618: «Якір» з дозором і anchorPush — без тупика до ліміту півходів', () => {
    // загроза 36 — одна з тих, де загін стояв у дозорі до ліміту (скан загроз 0–100: 12–16 і 36–39)
    const make = (o: Opts): Mission => {
      const list = [{ id: 'incident2', type: 'якір' as const, region: REGION_IDS[1], pos: { x: 1, y: 1 }, spawnedAt: 0, expiresAt: 720 }];
      return createIncidentMission(geo('збирач'), { list, nextId: 3, day: 0 }, 'incident2', { ...o, threat: 36 });
    };
    const [full, evac, hold, scout] = RUNS[2];
    const late = autoBattle(make(loadout(full)).state, MAX_HALF_TURNS, evac, hold, scout, ALL_TACTICS);
    expect(late.outcome).not.toBe('триває');
    expect(late.halfTurns).toBeGreaterThan(2 * STALL_TURNS);
    const m = make(loadout(full));
    const r = autoBattle(m.state, MAX_HALF_TURNS, evac, hold, scout, { ...ALL_TACTICS, anchorPush: true });
    expect(r.outcome).not.toBe('триває');
    expect(r.halfTurns).toBeLessThan(late.halfTurns);
    expect(m.state.units.find((u) => u.anchor)?.alive).toBe(false);
  });

  // #1073 (ADR-0324 п. 4): «Авто» гравця з «Позицією» (DemoSteps, 'cover') — у «Якорі» й «Гнізді» як бот партії: до якоря
  // хід, у «Гнізді» без дозору; раніше загін стояв у дозорі до ліміту півходів.
  it.each(['якір', 'гніздо'])('#1073: «Авто» з «Позицією» — %s без тупика до ліміту півходів', (name) => {
    const make = SOURCES.find(([n]) => n === name)![1];
    for (const full of [false, true]) {
      const m = make(full ? veterans() : loadout(false));
      const d = new DemoSteps(MAX_HALF_TURNS, 'cover');
      while (!d.step(m.state).over);
      expect(missionOutcome(m.state), `${name} full=${full}`).not.toBe('триває');
    }
  });

  // #1073: «Якір» і печать — DemoSteps з «Позицією» дає той самий журнал, що autoBattle з розвідкою й `anchorPush`; «Серце»
  // (вузли щита теж `anchor`) — як autoBattle без тактики (аудит PR #1082: поза рішенням ADR-0324).
  // #1421: довгі бої «Серця» тут і в двох наборах «Т.451» нижче — зі своїм тайм-аутом: під покриттям у CI близькі до 5 с
  it.each([
    ['якір', { anchorPush: true }],
    ['печать', { anchorPush: true }],
    ['Серце', {}],
  ] as const)('#1073: DemoSteps з «Позицією» — %s як autoBattle з тактикою %j', { timeout: 30_000 }, (name, tactics) => {
    const make = SOURCES.find(([n]) => n === name)![1];
    for (const full of [false, true]) {
      const a = make(full ? veterans() : loadout(false));
      const ra = autoBattle(a.state, MAX_HALF_TURNS, undefined, 'cover', true, tactics);
      const b = make(full ? veterans() : loadout(false));
      const d = new DemoSteps(MAX_HALF_TURNS, 'cover');
      while (!d.step(b.state).over);
      expect(b.state.log, `${name} full=${full}`).toEqual(a.state.log);
      expect(d.halfTurnsDone).toBe(ra.halfTurns);
    }
  });

  // Ветерани — за двох політик: розвідка з дозором з укриттям і всією тактикою; розвідка без дозору й тактики.
  const VETERAN_SOURCES = ['порятунок@0', 'порятунок@1', 'порятунок@2', 'порятунок@3', 'ескорт', 'диверсія', 'Брама', 'Серце', 'фінал'];

  describe('Т.451: бот загону — еталон довгих боїв ветеранів', () => {
    it.each(VETERAN_SOURCES)('%s', { timeout: 30_000 }, (name) => {
      const make = SOURCES.find(([n]) => n === name)![1];
      const out = (
        [
          ['cover', ALL_TACTICS],
          [false, {}],
        ] as const
      ).map(([hold, tactics]) => {
        const m = noTraps(make(veterans()));
        // п87.2: з 12 супровідниками перша політика бере «Серце» на 97-му півході — межа 80 обрізала б перемогу
        const limit = name === 'Серце' ? 120 : MAX_HALF_TURNS;
        const r = autoBattle(m.state, limit, undefined, hold, true, tactics);
        return `${r.outcome} ${r.halfTurns} ${fnv(JSON.stringify(m.state.log))}`;
      });
      expect(out).toEqual(VETERAN_GOLDEN[name]);
    });
  });

  describe('Т.451: покроковий драйвер «Авто»', () => {
    it.each(['зонд-збирач-60', 'порятунок', 'Серце'])(
      '%s — DemoSteps дає той самий журнал, що autoBattle з розвідкою',
      { timeout: 30_000 },
      (name) => {
        const make = SOURCES.find(([n]) => n === name)![1];
        for (const hold of [false, 'cover'] as const) {
          const a = make(loadout(true));
          const ra = autoBattle(a.state, 40, undefined, hold, true);
          const b = make(loadout(true));
          const demo = new DemoSteps(40, hold);
          let steps = 0;
          while (!demo.step(b.state).over) steps++;
          expect(steps).toBeGreaterThan(0);
          expect(demo.halfTurnsDone).toBe(ra.halfTurns);
          expect(fnv(JSON.stringify(b.state.log))).toBe(fnv(JSON.stringify(a.state.log)));
          expect(demo.step(b.state)).toEqual({ acted: false, over: true });
        }
      }
    );
  });

  const VETERAN_GOLDEN: Record<string, string[]> = {
    'порятунок@0': ['перемога 7 081de41f', 'перемога 7 5f5c49e0'],
    'порятунок@1': ['перемога 7 680e74e9', 'перемога 7 89c38c96'],
    'порятунок@2': ['перемога 9 797ad020', 'перемога 7 3d13f4f4'],
    'порятунок@3': ['перемога 7 468081c7', 'перемога 7 d3c40c7c'],
    ескорт: ['перемога 5 928a1a69', 'перемога 5 1b2b5175'],
    диверсія: ['перемога 31 2c98cebf', 'перемога 17 05e66e6f'],
    Брама: ['перемога 17 1a5f4a73', 'перемога 11 1dab3a3a'],
    Серце: ['перемога 69 edf635f0', 'поразка 17 4a0bd3d5'],
    фінал: ['перемога 33 f5959012', 'поразка 13 e021be80'],
  };

  // п63.3 (Т.616, ADR-0323 п. 21): Мерехтун у пулі із загрози 36 — відбитки джерел із загрозою ≥ 36 оновлено явно
  // п70.3 (Т.668, ADR-0333 п. 13): Ткач у пулі із загрози 24 — відбитки джерел із загрозою ≥ 24 (і VETERAN_GOLDEN) оновлено явно
  // п73.5 (Т.696, ADR-0343): «Серце» — 10 супровідників, фінал — 7 — «Серце» і «фінал» тут і у VETERAN_GOLDEN оновлено явно
  // п87.2 (Т.824, ADR-0375): «Серце» — 12 супровідників, фінал — 9 — «Серце» і «фінал» тут, у VETERAN_GOLDEN і TRAP_GOLDEN — так само
  // п88.2 (Т.829, ADR-0376): «Гейзер» повного загону стріляє й стає в дозор, «Серце» — 13 супровідників, фінал — 10: усі три таблиці
  // оновлено; голий загін (перший рядок) змінився лише в «Серці» й фіналі
  // п90.4 (Т.842, ADR-0379): відповіді демонів увімкнено, бот стріляє по Погляду Розриву — «Уламок», «штурм району», «ритуал» (тут) і
  // «ритуал» у TRAP_GOLDEN; решта рядків — байт у байт ті самі
  const GOLDEN: Record<string, string[]> = {
    'порятунок@0': ['перемога 7 4838c05f', 'перемога 7 418c300e', 'перемога 7 703308bd', 'перемога 7 2b8c4c07'],
    'порятунок@1': ['перемога 7 e183e9e1', 'перемога 5 80a1f11c', 'перемога 6 d8ad60f1', 'евакуйовано 5 3b622023'],
    'порятунок@2': ['перемога 7 30c2e315', 'перемога 7 b5c6678b', 'поразка 6 0602db5f', 'перемога 9 7f71fdc3'],
    'порятунок@3': ['перемога 7 6230724f', 'перемога 7 64397678', 'перемога 7 9a320f78', 'перемога 7 9dd8de28'],
    'зонд-розвідник': ['перемога 9 76c4fc22', 'перемога 5 72ec872f', 'перемога 5 8d33bdb3', 'перемога 5 01788d02'],
    'зонд-збирач-60': ['поразка 4 afba3202', 'перемога 17 4388a7e1', 'перемога 19 11eacaf8', 'евакуйовано 11 1576624a'],
    'зонд-90-норма': ['перемога 3 d52402a1', 'перемога 17 4d32da27', 'перемога 11 c790d84a', 'евакуйовано 13 14c8fe9d'],
    порятунок: ['перемога 7 a5d31e71', 'перемога 9 ccca006a', 'перемога 7 ff94b8fe', 'перемога 7 8cdfb8e0'],
    якір: ['поразка 6 a4e29611', 'евакуйовано 12 9f62fedd', 'перемога 31 5e4b9260', 'евакуйовано 6 afef86e4'],
    оборона: ['перемога 16 4f08ec0d', 'перемога 16 c53dfd1d', 'перемога 16 c53dfd1d', 'перемога 16 c53dfd1d'],
    ескорт: ['перемога 5 7ff8ebcf', 'поразка 2 112159ec', 'перемога 5 8ef2b7e9', 'перемога 5 8ef2b7e9'],
    гніздо: ['поразка 18 d61cc9a2', 'евакуйовано 57 d8f7df23', 'триває 80 c0e5433b', 'перемога 15 c538061e'],
    диверсія: ['перемога 23 7329572c', 'перемога 25 1b2df3bd', 'перемога 31 44f9985b', 'евакуйовано 4 d8e0a087'],
    // п51.2 (Т.487): новий інцидент; п51.5 (Т.490): `courierHunt` — без дозору (четверта політика, як бот партії) кур'єра
    // вбито; з дозором («Позиція») загін тримає позицію й кур'єр утікає — бот партії в «Кур'єрі» дозор не тримає
    "кур'єр": ['перемога 11 559e8502', 'поразка 12 1168c94a', 'поразка 12 04e29b7f', 'перемога 3 41319097'],
    // п63.2 (Т.615, ADR-0323): «Уламок Розриву» (загроза 100 — з Мерехтуном); політику бота уточнює п63.5
    уламок: ['перемога 9 069910ac', 'перемога 9 f02b20df', 'перемога 9 f02b20df', 'перемога 9 a6820302'],
    // п70.2 (Т.667, ADR-0333): «Ретранслятор» (загроза 110, з п70.3 — і Ткач); політику бота уточнює п70.5
    ретранслятор: ['поразка 6 0801d701', 'перемога 16 37091561', 'перемога 24 218da23d', 'перемога 16 8742ecb0'],
    // п84.2 (Т.802, ADR-0371): «Заслін» — хвилі з двома ⚑, апарати від місії; п84.4 (Т.804, ADR-0372): політика бота, хвилі 3 + 2 + 3
    заслін: ['перемога 16 18eeae96', 'перемога 16 71c36694', 'поразка 12 342110b0', 'перемога 13 10647b13'],
    печать: ['поразка 10 63964370', 'триває 80 ce52c8c9', 'перемога 43 f294626f', 'перемога 19 7a24effe'],
    'штурм району': ['поразка 12 4f2c1a10', 'поразка 10 02412c53', 'поразка 8 25d749a8', 'перемога 16 76bb14f1'],
    ритуал: ['поразка 12 06ed7680', 'поразка 12 31e5dd3c', 'поразка 12 ab867250', 'поразка 12 59ced638'],
    'штурм бази': ['перемога 17 33aeaeba', 'перемога 28 57dbd4af', 'перемога 28 57dbd4af', 'перемога 19 11141863'],
    Брама: ['поразка 8 22791a4b', 'евакуйовано 11 a6cc2d5c', 'перемога 31 d23a1773', 'евакуйовано 6 c3a7e5ea'],
    Серце: ['поразка 8 1e35cf70', 'евакуйовано 11 5498eab1', 'поразка 14 45b6007e', 'евакуйовано 5 05d61de0'],
    вилазка: ['поразка 6 ed7de853', 'перемога 17 a4f901fe', 'перемога 17 a4f901fe', 'поразка 16 be800b75'],
    фінал: ['поразка 6 e88819df', 'поразка 12 44f5015c', 'поразка 12 d1a49f3e', 'поразка 8 1abe85a8'],
  };

  // «печать», третя політика — дозор без `anchorPush` (Т.618): до #1367 — «триває 80»; з ним, як у бота партії, — перемога на 45-му
  const TRAP_GOLDEN: Record<string, string[]> = {
    якір: ['поразка 6 a4e29611', 'евакуйовано 12 9f62fedd', 'перемога 31 b5b969f6', 'евакуйовано 6 afef86e4'],
    гніздо: ['поразка 12 f314e7bd', 'евакуйовано 57 d8f7df23', 'триває 80 c0e5433b', 'евакуйовано 10 978fea75'],
    диверсія: ['перемога 21 9cd13375', 'евакуйовано 12 0d20175e', 'перемога 29 50dce4c7', 'евакуйовано 5 4d328095'],
    печать: ['поразка 10 63964370', 'триває 80 ce52c8c9', 'перемога 49 229856b2', 'перемога 19 32329315'],
    ритуал: ['поразка 12 5b9d8f2b', 'поразка 12 3247af05', 'поразка 12 239b9437', 'поразка 12 f2195c72'],
    Брама: ['поразка 8 253af509', 'евакуйовано 11 a6cc2d5c', 'перемога 31 d23a1773', 'евакуйовано 6 e5a5f7dd'],
    Серце: ['поразка 8 92fe87c0', 'евакуйовано 11 5498eab1', 'поразка 14 45b6007e', 'евакуйовано 5 580f7c65'],
    вилазка: ['поразка 6 80910de4', 'перемога 17 a4f901fe', 'перемога 17 a4f901fe', 'поразка 15 c5ef9788'],
    фінал: ['поразка 6 ec96a236', 'поразка 12 44f5015c', 'поразка 12 d1a49f3e', 'поразка 11 7124ad17'],
  };
});

// Т.319 (#643; аудит PR #586 А9, PR #620): граната і снаряд «Грому» бота загону зважають на ланцюг бочок —
// свій у хресті бочки, яку зачепить вибух, забороняє цей епіцентр (як постріл по бочці, barrelStep).
describe('Бот і ланцюг бочок', () => {
  // бочка — і в `low` (пів-укриття, не проходиться), як на мапі «Промзони»
  const barrelMap = (cells: string[]): GameMap => ({
    width: 20,
    height: 20,
    blocked: new Set(),
    barrels: new Set(cells),
    low: new Set(cells),
  });
  const center = (st: GameState, id: string): Vec2 | null => {
    const ev = st.log.find((e) => e.type === 'grenade' && e.unitId === id);
    return ev && ev.type === 'grenade' ? ev.center : null;
  };
  const k = (p: Vec2): string => p.x + ',' + p.y;

  describe('Т.319 (#643): граната і снаряд бота з ланцюгом бочок', () => {
    it('blastChainZone — хрест епіцентра і хрести всіх бочок ланцюга', () => {
      const zone = new Set(blastChainZone(barrelMap(['8,4', '8,3']), at(8, 5)).map(k));
      for (const c of ['8,5', '8,4', '7,5', '9,5', '8,6', '7,4', '9,4', '8,3', '7,3', '9,3', '8,2']) expect(zone.has(c)).toBe(true);
      expect(zone.size).toBe(11);
      expect(blastChainZone(barrelMap([]), at(8, 5))).toHaveLength(5);
    });

    it('граната: свій у хресті бочки, яку зачепить вибух, — інший епіцентр', () => {
      const s = op('s', at(2, 5));
      const st = battle(
        [s, op('mate', at(5, 4)), makeEnemy('demon', 'a', 0, at(6, 5)), makeEnemy('demon', 'b', 1, at(7, 5))],
        barrelMap(['6,4'])
      );
      st.items = { s: { medkit: false, grenade: true }, mate: { medkit: false, grenade: false } };
      botTurn(st);
      expect(center(st, 's')).toEqual(at(7, 5)); // (6, 5) зачепив би бочку (6, 4), а її хрест — свого (5, 4)
    });

    it('снаряд «Грому»: свій у хресті бочки — снаряд туди, де ланцюг своїх не дістане', () => {
      const g = op('g', at(2, 5), { weapon: LAUNCHER });
      const st = battle(
        [
          g,
          op('mate', at(7, 4)),
          makeEnemy('demon', 'a', 0, at(8, 5)),
          makeEnemy('demon', 'b', 1, at(9, 5)),
          makeEnemy('demon', 'c', 2, at(8, 9)),
        ],
        barrelMap(['8,4'])
      );
      st.items = { g: { medkit: false, grenade: false }, mate: { medkit: false, grenade: false } };
      botTurn(st);
      expect(center(st, 'g')).toEqual(at(9, 5)); // (8, 5) зачепив би бочку (8, 4) зі своїм (7, 4); у хресті (9, 5) — та сама пара
    });
  });
});

// п29.11 (ADR-0245; ADR-0235 п. 23, EARS 16): бот загону («Авто» і бот партії) з новим спорядженням — глушник, шашка,
// снаряд «Грому», струмінь «Гейзера» (немає ворога на лінії — як боєць із «Гартом», ADR-0376 п. 9); політика бота партії — зброя за
// роллю (`weaponRoles`), легка чи важка броня (`lightArmor`), глушник на загін.
describe('Бот зі спорядженням: глушник, шашка, снаряд «Грому», «Гейзер»', () => {
  const types = (st: GameState, unitId: string): string[] => st.log.filter((e) => 'unitId' in e && e.unitId === unitId).map((e) => e.type);

  describe('п29.11: бот загону з тактичним спорядженням', () => {
    it('глушник — коли видно голема чи рій у радіусі 3; без них — не витрачає', () => {
      const s = op('s', at(5, 5));
      const st = battle([s, makeEnemy('golem', 'g', 0, at(7, 5))]);
      st.items = { s: { medkit: false, grenade: false, jammer: true } };
      botTurn(st);
      const jam = st.log.find((e) => e.type === 'jam');
      expect(jam && jam.type === 'jam' ? jam.targets : null).toEqual(['g']);
      expect(types(st, 's')[0]).toBe('jam'); // першою дією, до пострілів

      const d = op('d', at(5, 5));
      const st2 = battle([d, makeEnemy('demon', 'x', 0, at(7, 5))]);
      st2.items = { d: { medkit: false, grenade: false, jammer: true } };
      botTurn(st2);
      expect(types(st2, 'd')).not.toContain('jam');
      expect(st2.items.d.jammer).toBe(true);
    });

    it('шашка — поранений (HP ≤ половини) при ворогові не впритул кидає хмару на себе; здоровий — ні', () => {
      const w = op('w', at(5, 5), { hp: 4 });
      const st = battle([w, makeEnemy('demon', 'x', 0, at(10, 5))]);
      st.items = { w: { medkit: false, grenade: false, smoke: true } };
      botTurn(st);
      const ev = st.log.find((e) => e.type === 'smoke');
      expect(ev && ev.type === 'smoke' ? ev.center : null).toEqual(at(5, 5));

      const h = op('h', at(5, 5));
      const st2 = battle([h, makeEnemy('demon', 'x', 0, at(10, 5))]);
      st2.items = { h: { medkit: false, grenade: false, smoke: true } };
      botTurn(st2);
      expect(types(st2, 'h')).not.toContain('smoke');
    });

    it('поранений у своїй хмарі без видимого ворога лишається на місці (не йде шукати ворога)', () => {
      const w = op('w', at(5, 5), { hp: 4 });
      const st = battle([w, makeEnemy('demon', 'x', 0, at(15, 15))]);
      st.items = { w: { medkit: false, grenade: false, smoke: false } };
      st.smoke = [{ cells: [at(5, 5), at(4, 5), at(6, 5), at(5, 4), at(5, 6)], left: 3, side: 'player' }];
      botTurn(st);
      expect(types(st, 'w')).not.toContain('move');
      expect(w.overwatch).toBe(true);
    });

    it('аудит PR: поранений у своїй хмарі не виходить з неї, і коли ворога бачить напарник', () => {
      const w = op('w', at(5, 5), { hp: 4 });
      const st = battle([w, op('mate', at(5, 12)), makeEnemy('demon', 'x', 0, at(13, 9))]);
      st.items = { w: { medkit: false, grenade: false, smoke: true } };
      botTurn(st);
      expect(types(st, 'w')).toContain('smoke');
      expect(types(st, 'w')).not.toContain('move');
      expect(w.pos).toEqual(at(5, 5));
    });

    it('«Грім»: снаряд у хрест, де найбільше ворогів і жодного свого; свій у зоні — інша клітинка', () => {
      const g = op('g', at(2, 5), { weapon: LAUNCHER });
      const st = battle([
        g,
        makeEnemy('demon', 'a', 0, at(8, 5)),
        makeEnemy('demon', 'b', 1, at(9, 5)),
        makeEnemy('demon', 'c', 2, at(8, 9)),
      ]);
      botTurn(st);
      const ev = st.log.find((e) => e.type === 'grenade' && e.unitId === 'g');
      expect(ev && ev.type === 'grenade' ? [ev.center, ev.shell] : null).toEqual([at(8, 5), true]);

      // свій поруч з першою парою — снаряд лише туди, де своїх немає
      const g2 = op('g2', at(2, 5), { weapon: LAUNCHER });
      const st2 = battle([
        g2,
        op('mate', at(7, 5)),
        makeEnemy('demon', 'a', 0, at(8, 5)),
        makeEnemy('demon', 'b', 1, at(9, 5)),
        makeEnemy('demon', 'c', 2, at(8, 9)),
      ]);
      botTurn(st2);
      const ev2 = st2.log.find((e) => e.type === 'grenade' && e.unitId === 'g2');
      expect(ev2 && ev2.type === 'grenade' ? ev2.center : null).toEqual(at(8, 9));
    });

    it('«Гейзер»: струмінь у напрямку з ворогом і без своїх', () => {
      const j = op('j', at(5, 5), { weapon: STEAM_GUN });
      const st = battle([j, op('mate', at(6, 5)), makeEnemy('demon', 'a', 0, at(7, 5)), makeEnemy('demon', 'b', 1, at(5, 7))]);
      expect(
        jetDirection(
          st,
          j,
          st.units.filter((u) => u.side === 'alien')
        )
      ).toEqual(at(0, 1));
      botTurn(st);
      const ev = st.log.find((e) => e.type === 'jet');
      expect(ev && ev.type === 'jet' ? ev.cells[0] : null).toEqual(at(5, 6));
    });

    // ADR-0376 п. 9: окремої гілки «Гейзера» немає — без ворога на лінії струменя журнал той самий, що в бійця з «Гартом»
    it('«Гейзер» без ворога на лінії — той самий хід, що з «Гартом»: постріл, «Ривок», «Стимулятор», дозор, підхід', () => {
      const turn = (weapon: Weapon, foe: Vec2, ap: number, hold: HoldMode, extra: { dash?: boolean; stim?: boolean }): GameState => {
        const j = op('j', at(2, 2), { weapon });
        const st = battle([j, makeEnemy('demon', 'a', 0, foe)]);
        j.ap = ap; // createGame дає повні AP
        if (extra.dash) st.roles = { j: { role: 'assault', used: false } };
        st.items = { j: { medkit: false, grenade: false, ...(extra.stim ? { stim: true } : {}) } };
        botTurn(st, undefined, hold);
        return st;
      };
      const near = at(6, 4);
      const far = at(15, 9);
      const cases: [string, Vec2, number, HoldMode, { dash?: boolean; stim?: boolean }, string][] = [
        ['ворог у дальності — постріл', near, 10, false, {}, 'shot'],
        ['на найкращий режим бракує AP — «Ривок»', near, 2, false, { dash: true }, 'dash'],
        ['те саме — «Стимулятор»', near, 2, false, { stim: true }, 'stim'],
        ['ворог за межею дальності, бот тримає позицію — дозор', far, 10, true, {}, 'overwatch'],
        ['ворог за межею дальності без дозору — підхід', far, 10, false, {}, 'move'],
      ];
      for (const [name, foe, ap, hold, extra, kind] of cases) {
        const jet = turn(STEAM_GUN, foe, ap, hold, extra);
        expect(types(jet, 'j').concat(jet.log.some((e) => e.type === 'shot' && e.shooterId === 'j') ? ['shot'] : []), name).toContain(kind);
        expect(jet.log, name).toEqual(turn(RIFLE, foe, ap, hold, extra).log);
      }
    });

    it('«Гейзер»: ворог на лінії — струмінь, доки стає AP, далі постріл; свій на лінії — лише постріл', () => {
      const acts = (units: Unit[], ap: number): string[] => {
        const st = battle([op('j', at(5, 5), { weapon: STEAM_GUN }), ...units, makeEnemy('golem', 'a', 0, at(8, 5))]);
        st.units[0].ap = ap;
        botTurn(st);
        return st.log.flatMap((e) =>
          (e.type === 'jet' && e.unitId === 'j') || (e.type === 'shot' && e.shooterId === 'j') ? [e.type] : []
        );
      };
      expect(acts([], 4)).toEqual(['jet']); // рівно ціна струменя
      expect(acts([], 3)).toEqual(['shot']);
      expect(acts([], 7)).toEqual(['jet', 'shot']);
      expect(acts([], 8)).toEqual(['jet', 'jet']);
      expect(acts([op('mate', at(6, 5))], 4)).not.toContain('jet');
    });

    it('«Гейзер»: ворог далі за струмінь, але в дальності пострілу — стріляє; «Ствол» дістає струменем на клітинку далі', () => {
      const foes = (st: GameState) => st.units.filter((u) => u.side === 'alien');
      for (const [weapon, x, dir] of [
        [STEAM_GUN, 8, at(1, 0)],
        [STEAM_GUN, 9, null],
        [weaponWith('jet', 'long-barrel'), 9, at(1, 0)],
        [weaponWith('jet', 'long-barrel'), 10, null],
        [RIFLE, 6, null], // без струменя напрямку немає
      ] as const) {
        const st = battle([op('j', at(5, 5), { weapon }), makeEnemy('golem', 'a', 0, at(x, 5))]);
        expect(jetDirection(st, st.units[0], foes(st)), `${weapon.name}, ворог за ${x - 5}`).toEqual(dir);
        botTurn(st);
        expect(st.log.some((e) => e.type === (dir ? 'jet' : 'shot'))).toBe(true);
        expect(st.log.some((e) => e.type === 'jet')).toBe(dir !== null);
      }
    });

    it('«Гейзер» з ворогом на лінії, але без AP — «Ривок» штурмовика дає струмінь', () => {
      const j = op('j', at(5, 5), { weapon: STEAM_GUN });
      const st = battle([j, makeEnemy('demon', 'a', 0, at(7, 5))]);
      j.ap = 2;
      st.roles = { j: { role: 'assault', used: false } };
      botTurn(st);
      expect(types(st, 'j').slice(0, 2)).toEqual(['dash', 'jet']);
    });
  });

  describe('п29.11: політика бота партії — зброя за роллю, броня, глушник', () => {
    const ready = (seed = 7) => {
      const party = createParty(seed, 'норма');
      party.econ.money = 5000;
      return party;
    };

    it('weaponRoles замінює типову зброю ролі лише з завершеним протоколом', () => {
      const party = ready();
      const s = readySoldiers(party.roster)[0];
      party.roster.careers[s.id] = { ...(party.roster.careers[s.id] ?? { xp: 0, missions: 0 }), role: 'medic' } as never;
      party.research.completed.push('mg');
      expect(botWeapon(party, s, { medic: 'launcher' })).toBe('mg');
      party.research.completed.push('launcher');
      expect(botWeapon(party, s, { medic: 'launcher' })).toBe('launcher');
      expect(botWeapon(party, s)).toBe('mg');
    });

    it('lightArmor: легка за роллю, бот надіває її зі складу і міняє важку на легку', () => {
      const policy: PartyBotPolicy = {
        ...CAMPAIGN_POLICY,
        lightArmor: ['none'],
        workshopOrders: [],
        weapons: false,
        brew: undefined,
        base: undefined,
      };
      const heavy: PartyBotPolicy = { ...CAMPAIGN_POLICY, lightArmor: undefined };
      const party = ready();
      const [a] = readySoldiers(party.roster);
      expect(botArmor(party, policy, a)).toBe('light-armor');
      expect(botArmor(party, heavy, a)).toBe('armor');
      party.workshop.store.armor = 1;
      party.workshop.store['light-armor'] = 0;
      partyBotScienceStep(party, { ...heavy, workshopOrders: [], scientistsUpTo: 0, projects: [] });
      expect(party.workshop.equipped[a.id]?.armor).toBe(true);
      party.workshop.store['light-armor'] = 1;
      const ap = a.maxAp;
      partyBotScienceStep(party, { ...policy, scientistsUpTo: 0, projects: [] });
      expect(party.workshop.equipped[a.id]?.light).toBe(true);
      expect(party.workshop.equipped[a.id]?.armor).toBeFalsy();
      expect(party.workshop.store.armor).toBeGreaterThanOrEqual(1);
      expect(a.maxAp).toBeGreaterThan(ap);
      // політика без легкої — назад у важку (вона є на складі), легка — на склад
      partyBotScienceStep(party, { ...heavy, workshopOrders: [], scientistsUpTo: 0, projects: [] });
      expect(party.workshop.equipped[a.id]?.armor).toBe(true);
      expect(party.workshop.equipped[a.id]?.light).toBeFalsy();
      expect(party.workshop.store['light-armor']).toBe(1);
    });

    it('глушник: один на загін — замовлення за дефіцитом і видача першому бійцю загону', () => {
      const policy: PartyBotPolicy = {
        ...CAMPAIGN_POLICY,
        workshopOrders: ['jammer'],
        interceptorsUpTo: 0,
        scientistsUpTo: 0,
        projects: [],
        weapons: false,
        brew: undefined,
        base: undefined,
        skylarks: undefined, // п82.5, п83.5, п91.4: інакше в чергу стає «Жайвір», «Кріт» чи «Борсук»
        moles: undefined,
        robot: undefined,
      };
      const party = ready();
      party.research.completed.push('jammer');
      partyBotScienceStep(party, policy);
      expect(party.workshop.queue.map((o) => o.id)).toEqual(['jammer']);
      party.workshop.queue = [];
      party.workshop.store.jammer = 2;
      partyBotScienceStep(party, policy);
      const squad = readySoldiers(party.roster);
      expect(squad.filter((s) => party.workshop.equipped[s.id]?.jammer).map((s) => s.id)).toEqual([squad[0].id]);
      expect(party.workshop.store.jammer).toBe(1);
      partyBotScienceStep(party, policy); // у загоні вже є — ні замовлення, ні другої видачі
      expect(party.workshop.queue).toEqual([]);
      expect(party.workshop.store.jammer).toBe(1);
    });
  });
});

// п32.4 (Т.338, ADR-0263): бот загону за правилом 7 — Вартового шукає лише за видимим (279 (г)), і шлях бота — з
// туманом, як у гравця (277 (д), ADR-0081): невидимий юніт шляху не закриває, рух зупиняється перед ним.
describe('Бот: рух і дозор', () => {
  const alwaysMiss: RNG = () => 0.99;
  const opHp = (id: string, pos: Vec2, hp = 40): Unit => makeUnit({ id, side: 'player', pos, hp, maxHp: hp, firingAccuracy: 0.7 });
  const moves = (s: GameState, id: string): Extract<GameEvent, { type: 'move' }>[] =>
    s.log.filter((e): e is Extract<GameEvent, { type: 'move' }> => e.type === 'move' && e.unitId === id);
  const dist = (a: Vec2, b: Vec2): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  // Вартовий на другій стадії (вузлів немає) у кутку висадки; загін — далі за огляд.
  function rage(): Unit {
    const w = makeEnemy('warden', 'warden', 0, at(2, 2));
    w.hp = 20;
    w.raged = true;
    return w;
  }

  describe('п32.4: правило 7 — бот шукає Вартового лише за видимим', () => {
    it('Вартового в тумані загін не бачив — не йде до нього, а шукає: з «Позицією» — не дозор, а до зони ворогів', () => {
      const w = rage();
      const s1 = opHp('s1', at(15, 15));
      const s = createGame({ map: openMap(), units: [s1, opHp('s2', at(16, 16)), w], rng: alwaysMiss, enemyZone: [at(18, 18)] });
      const before = dist(s1.pos, w.pos);
      botTurn(s, undefined, true);
      expect(moves(s, 's1').length).toBeGreaterThan(0);
      // перший хід — до зони ворогів (18, 18), а не до Вартового (2, 2); далі — наступна ланка маршруту
      expect(dist(moves(s, 's1')[0].to, w.pos)).toBeGreaterThan(before);
    });

    it('загін бачив Вартового — іде до клітинки, де бачив, і коли той уже поза оглядом', () => {
      const w = rage();
      const s1 = opHp('s1', at(2, 9));
      const s2 = opHp('s2', at(16, 16));
      const s = createGame({ map: openMap(), units: [s1, s2, w], rng: alwaysMiss });
      botTurn(s, undefined, true); // s1 бачить Вартового — бот запам'ятовує клітинку
      endTurn(s); // хід ворогів — без дій
      s1.pos = at(15, 15); // Вартового більше ніхто не бачить
      const before = dist(s2.pos, w.pos);
      const moved = moves(s, 's2').length;
      botTurn(s, undefined, true);
      expect(moves(s, 's2').length).toBeGreaterThan(moved);
      expect(dist(s2.pos, w.pos)).toBeLessThan(before);
    });

    it('клітинку, де бачили Вартового, видно, а його там немає — бот забуває її', () => {
      const w = rage();
      const s1 = opHp('s1', at(2, 9));
      const s2 = opHp('s2', at(16, 16));
      const s = createGame({ map: openMap(), units: [s1, s2, w], rng: alwaysMiss });
      botTurn(s, undefined, true);
      endTurn(s);
      w.pos = at(19, 0); // пішов за огляд загону
      s2.pos = at(10, 10);
      s1.pos = at(3, 3); // клітинку (2, 2) видно, Вартового на ній немає
      const before = dist(s2.pos, at(2, 2));
      botTurn(s, undefined, true);
      expect(dist(s2.pos, at(2, 2))).toBeGreaterThanOrEqual(before); // не до забутої клітинки, а маршрутом пошуку
    });
  });

  describe('п32.4: 277 (д) — шлях бота з туманом', () => {
    // Коридор y = 1 на мапі 20 × 3: обходу немає.
    const corridor = (): GameMap => {
      const blocked: string[] = [];
      for (let x = 0; x < 20; x++) blocked.push(x + ',0', x + ',2');
      return openMap(20, 3, blocked);
    };

    it('невидимий привид у коридорі: шлях з туманом іде крізь нього, без туману — шляху немає', () => {
      const p = opHp('s1', at(0, 1));
      const ghost = makeEnemy('shadow', 'g1', 0, at(8, 1));
      const s = createGame({ map: corridor(), units: [p, ghost], rng: alwaysMiss });
      expect(hiddenFrom(s, ghost, 'player')).toBe(true);
      const seen = sideVisibleCells(s, 'player');
      expect(bestPathToNeighbors(s, p, [at(15, 1)], 20)).toBeNull();
      expect(bestPathToNeighbors(s, p, [at(15, 1)], 20, seen)?.some((c) => c.x === 8)).toBe(true);
      expect(reachable(s, p.pos, 10).some((r) => r.pos.x === 9)).toBe(false);
      expect(reachable(s, p.pos, 10, undefined, seen).some((r) => r.pos.x === 9)).toBe(true);
    });

    it('бот іде коридором і зупиняється перед невидимим привидом — той розкритий, помилки ходу немає', () => {
      const p = opHp('s1', at(4, 1));
      const ghost = makeEnemy('shadow', 'g1', 0, at(8, 1));
      const s = createGame({ map: corridor(), units: [p, ghost], rng: alwaysMiss, enemyZone: [at(15, 1)] });
      expect(() => botTurn(s)).not.toThrow();
      expect(moves(s, 's1').length).toBeGreaterThan(0);
      expect(p.pos.x).toBeLessThan(8);
      expect(hiddenFrom(s, ghost, 'player')).toBe(false);
    });
  });
});

// п37.3 (ADR-0273; 285 (в)–(е)): бот партії бере модулі зброї (`weaponMods`) і кидає шашку не лише собі під ноги (`tactics.smokeAllies`); важку броню перед боями з босами
// (285 (д)) переміряно й не взято (docs/reports/p37.3-bot.md). «Авто» гравця (`DemoSteps`) тактики не передає — бій гравця як до п37.3.
describe('Бот: модулі зброї, броня, шашка', () => {
  const types = (st: GameState, unitId: string): string[] => st.log.filter((e) => 'unitId' in e && e.unitId === unitId).map((e) => e.type);
  const ALL: BotTactics = { smokeAllies: true };

  describe('п37.3 (285 (е)): шашка бота партії — на поранених своїх', () => {
    const mk = () => {
      const h = op('h', at(5, 5));
      const w = op('w', at(5, 8), { hp: 4 });
      const st = battle([h, w, makeEnemy('demon', 'x', 0, at(11, 8))]);
      st.items = { h: { medkit: false, grenade: false, smoke: true } };
      return st;
    };

    it('здоровий кидає хмару на пораненого напарника під обстрілом; без тактики — ні (як до п37.3)', () => {
      const st = mk();
      botTurn(st, undefined, false, false, ALL);
      const ev = st.log.find((e) => e.type === 'smoke');
      expect(ev && ev.type === 'smoke' ? [ev.unitId, ev.center] : null).toEqual(['h', at(5, 8)]);

      const st2 = mk();
      botTurn(st2);
      expect(st2.log.some((e) => e.type === 'smoke')).toBe(false);
    });

    it('рівність поранених у хмарі — та, що вкриває й кидача; поранений кидач без інших — собі під ноги', () => {
      const w1 = op('w1', at(5, 5), { hp: 4 });
      const w2 = op('w2', at(5, 7), { hp: 4 });
      const st = battle([w1, w2, makeEnemy('demon', 'x', 0, at(12, 6))]);
      st.items = { w1: { medkit: false, grenade: false, smoke: true } };
      botTurn(st, undefined, false, false, ALL);
      const ev = st.log.find((e) => e.type === 'smoke');
      expect(ev && ev.type === 'smoke' ? ev.center : null).toEqual(at(5, 6)); // хрест (5,6) вкриває обох

      // аудит PR п37.3: по одному пораненому в будь-якому хресті — той, що вкриває й кидача (перший — w2)
      const a2 = op('w2', at(5, 8), { hp: 4 });
      const st3 = battle([a2, op('w1', at(5, 5), { hp: 4 }), makeEnemy('demon', 'x', 0, at(12, 6))]);
      a2.ap = 0;
      st3.items = { w1: { medkit: false, grenade: false, smoke: true } };
      botTurn(st3, undefined, false, false, ALL);
      const ev3 = st3.log.find((e) => e.type === 'smoke');
      expect(ev3 && ev3.type === 'smoke' ? ev3.center : null).toEqual(at(5, 5));

      const s = op('s', at(5, 5), { hp: 4 });
      const st2 = battle([s, makeEnemy('demon', 'x', 0, at(10, 5))]);
      st2.items = { s: { medkit: false, grenade: false, smoke: true } };
      botTurn(st2, undefined, false, false, ALL);
      const ev2 = st2.log.find((e) => e.type === 'smoke');
      expect(ev2 && ev2.type === 'smoke' ? ev2.center : null).toEqual(at(5, 5));
    });

    it('аудит PR п37.3: рівність — менше ворогів у хмарі; у хмарі, без ворога не впритул чи поза дальністю — не кидає', () => {
      const throwAt = (units: Unit[]): Vec2 | null => {
        const st = battle([op('h', at(5, 5)), ...units]);
        st.items = { h: { medkit: false, grenade: false, smoke: true } };
        botTurn(st, undefined, false, false, ALL);
        const ev = st.log.find((e) => e.type === 'smoke');
        return ev && ev.type === 'smoke' ? ev.center : null;
      };
      const far = () => makeEnemy('demon', 'f', 1, at(5, 15));
      // ворог упритул до пораненого — у хресті його клітинки; (4,8) вкриває пораненого без ворога
      expect(throwAt([op('w', at(5, 8), { hp: 4 }), makeEnemy('demon', 'e', 0, at(6, 8)), far()])).toEqual(at(4, 8));
      expect(throwAt([op('w', at(5, 8), { hp: 4 }), makeEnemy('demon', 'e', 0, at(5, 9))])).toBeNull(); // лише впритул
      expect(throwAt([op('w', at(5, 13), { hp: 4 }), far()])).toBeNull(); // поза дальністю кидка (6)
      const inCloud = [op('w', at(5, 8), { hp: 4 }), far()];
      const st = battle([op('h', at(5, 5)), ...inCloud]);
      st.items = { h: { medkit: false, grenade: false, smoke: true } };
      st.smoke = [{ cells: [at(5, 8)], left: 3, side: 'player' }];
      botTurn(st, undefined, false, false, ALL);
      expect(st.log.some((e) => e.type === 'smoke')).toBe(false); // уже в хмарі
    });

    it('поранений у хмарі своєї сторони (кинув напарник) з неї не виходить — лише з тактикою', () => {
      const mk2 = () => {
        const w = op('w', at(5, 5), { hp: 4 });
        const st = battle([w, makeEnemy('demon', 'x', 0, at(17, 17))]);
        st.smoke = [{ cells: [at(5, 5), at(4, 5), at(6, 5), at(5, 4), at(5, 6)], left: 3, side: 'player' }];
        return { w, st };
      };
      const a = mk2();
      botTurn(a.st, undefined, false, false, ALL);
      expect(types(a.st, 'w')).not.toContain('move');
      expect(a.w.pos).toEqual(at(5, 5));
      const b = mk2();
      botTurn(b.st);
      expect(types(b.st, 'w')).toContain('move');
      const c = mk2(); // хмара ворогів — виходить
      c.st.smoke![0].side = 'alien';
      botTurn(c.st, undefined, false, false, ALL);
      expect(types(c.st, 'w')).toContain('move');
    });
  });

  it('«Авто» гравця (DemoSteps) з «Гейзером» — той самий журнал, що в бота з розвідкою: струмінь і постріл', () => {
    const mk = (): GameState => battle([op('j', at(5, 5), { weapon: STEAM_GUN }), makeEnemy('golem', 'a', 0, at(7, 5))]);
    const a = mk();
    const demo = new DemoSteps(1);
    while (!demo.step(a).over);
    const b = mk();
    botTurn(b, undefined, false, true); // «Авто» = з розвідкою, без тактики
    const own = (s: GameState) => s.log.filter((e) => ('unitId' in e && e.unitId === 'j') || (e.type === 'shot' && e.shooterId === 'j'));
    expect(own(a).map((e) => e.type)).toContain('jet');
    expect(own(a)).toEqual(own(b));
  });

  // Лише наука-цех: без найму вчених, протоколів, предметів, перехоплювачів і бази.
  const ISO: PartyBotPolicy = { ...DEFAULT_PARTY_POLICY, name: 'iso', weapons: true };

  function armed(): Party {
    const p = createParty(42, 'норма');
    p.econ.money = 5000;
    p.roster.soldiers = p.roster.soldiers.slice(0, 3);
    p.research.completed.push('sniper', 'mg', 'weapon-mods');
    p.roster.soldiers.forEach((s, i) => (p.roster.careers[s.id].role = i === 0 ? 'sniper' : null));
    return p;
  }

  describe('п37.3 (285 (в)): модулі зброї в боті партії', () => {
    const MODS: PartyBotPolicy = { ...ISO, weaponMods: { sniper: 'scope', mg: 'mag' } };

    it('зброя без модуля — замовлення модуля за дефіцитом після зброї; без `weaponMods` — ні', () => {
      const p = armed();
      p.workshop.store.sniper = 1;
      p.workshop.store.mg = 2;
      partyBotScienceStep(p, MODS); // видача зброї
      partyBotScienceStep(p, MODS);
      expect(p.workshop.queue.map((o) => o.id)).toEqual(['scope']);
      const q = armed();
      q.workshop.store.sniper = 1;
      q.workshop.store.mg = 2;
      partyBotScienceStep(q, ISO);
      partyBotScienceStep(q, ISO);
      expect(q.workshop.queue).toEqual([]);
    });

    it('модуль на складі — на зброю бійця: приціл снайперу, магазин «Граду»', () => {
      const p = armed();
      p.workshop.store.sniper = 1;
      p.workshop.store.mg = 2;
      p.workshop.store.scope = 1;
      p.workshop.store.mag = 2;
      partyBotScienceStep(p, MODS);
      const eq = p.roster.soldiers.map((s) => p.workshop.equipped[s.id]?.mod);
      expect(eq).toEqual(['scope', 'mag', 'mag']);
      expect(p.roster.soldiers[0].weapon).toEqual(weaponWith('sniper', 'scope'));
      expect(p.roster.soldiers[1].weapon.modes.auto.shots).toBe(WEAPONS.mg.modes.auto.shots + 1);
      expect([p.workshop.store.scope, p.workshop.store.mag]).toEqual([0, 0]);
    });

    it('аудит PR п37.3: модуль уже є, на складі, черга зайнята, грошей замало чи модуль не пасує — не замовляє', () => {
      const run = (prep: (p: Party) => void, policy = MODS): string[] => {
        const p = armed();
        p.roster.soldiers = p.roster.soldiers.slice(0, 1);
        p.workshop.store.sniper = 1;
        partyBotScienceStep(p, policy); // видача
        prep(p);
        partyBotScienceStep(p, policy);
        return p.workshop.queue.map((o) => o.id);
      };
      expect(run(() => {})).toEqual(['scope']);
      expect(run((p) => (p.workshop.equipped[p.roster.soldiers[0].id]!.mod = 'scope'))).toEqual([]);
      expect(run((p) => (p.workshop.store.scope = 1))).toEqual([]);
      expect(run((p) => p.workshop.queue.push({ ...p.workshop.queue[0], id: 'mg' } as never)).filter((id) => id === 'scope')).toEqual([]);
      expect(run((p) => (p.econ.money = 10))).toEqual([]);
      expect(run(() => {}, { ...ISO, weaponMods: { sniper: 'mag' } })).toEqual([]);
      // без `weapons` у політиці (зброю видав гравець) — модуль однаково замовляється (ранній вихід кроку науки)
      const q = armed();
      q.workshop.store.sniper = 1;
      equipWeapon(q.workshop, q.roster.soldiers[0], 'sniper');
      partyBotScienceStep(q, { ...DEFAULT_PARTY_POLICY, name: 'm', weaponMods: { sniper: 'scope' } });
      expect(q.workshop.queue.map((o) => o.id)).toEqual(['scope']);
    });

    it('протокол «Збройові модулі» не завершено — ні замовлення, ні модуля', () => {
      const p = armed();
      p.research.completed = p.research.completed.filter((id) => id !== 'weapon-mods');
      p.workshop.store.sniper = 1;
      p.workshop.store.mg = 2;
      partyBotScienceStep(p, MODS);
      partyBotScienceStep(p, MODS);
      expect(p.workshop.queue).toEqual([]);
    });

    it('зброя з модулем на складі видається першою і покриває дефіцит зброї', () => {
      const p = armed();
      p.workshop.modded = { sniper: { scope: 1 } };
      p.workshop.store.mg = 2;
      partyBotScienceStep(p, MODS);
      expect(p.workshop.equipped[p.roster.soldiers[0].id]).toMatchObject({ weapon: 'sniper', mod: 'scope' });
      expect(p.workshop.queue.map((o) => o.id)).not.toContain('sniper');
    });
  });

  describe('п37.3: політика кампанії', () => {
    it('CAMPAIGN_POLICY — модулі, «Грім» штурмовику (#1384), тактика шашки й струменя; протоколи — наприкінці переліку', () => {
      expect(CAMPAIGN_POLICY.weaponMods).toEqual({ sniper: 'scope', mg: 'mag', launcher: 'mag' });
      expect(CAMPAIGN_POLICY.weaponRoles?.assault).toBe('launcher');
      expect(CAMPAIGN_POLICY.tactics).toEqual({
        ...ALL,
        beamDodge: true,
        bomberFirst: true,
        courierHunt: true,
        ritualRush: true,
        anchorPush: true,
      }); // п37.4: промінь і підривник; п51.5: кур'єр; Т.493: кола ритуалу; Т.618: якір
      expect(CAMPAIGN_POLICY.projects.slice(-2)).toEqual(['weapon-mods', 'jet']);
    });
  });
});

// п37.4 (ADR-0273; 281 (а), 231 (а), 380 (д)): бот у фіналах та інцидентах — промінь боса (`tactics.beamDodge`),
// підривник першою ціллю (`tactics.bomberFirst`), «Ескорт» з «Позицією» (і «Авто» гравця: дозор лише бійцеві попереду
// техноманта), поранений виходить з хмари шашки в «Порятунку» й «Ескорті», дозор бота в «Якорі» й «Ескорті» (`incidentHold`).
describe('Бот: промінь боса й підривник', () => {
  const battleCover = (units: Unit[], cover = false): GameState =>
    createGame({ map: openMap(), units, rng: minRoll, startingSide: 'player', ...(cover ? { cover: true } : {}) });
  const moved = (st: GameState, id: string): boolean => st.log.some((e) => e.type === 'move' && e.unitId === id);
  const BEAM: BotTactics = { beamDodge: true };
  const BOMB: BotTactics = { bomberFirst: true };

  describe('п37.4 (281 (а)): промінь боса — дозор бота не на одній лінії з напарником', () => {
    // боєць зі зброєю на 1 клітинку (пострілу немає) стоїть між Вартовим і напарником — на лінії променя
    const mk = () => {
      const u = op('u', at(6, 10), { weapon: { ...RIFLE, range: 1 } });
      const m = op('m', at(9, 10), { ap: 0 });
      const st = battleCover([u, m, makeEnemy('warden', 'w', 0, at(2, 10))], true);
      return { st, u };
    };

    it('з прапором сходить з лінії, лишивши AP на дозор; без прапора — укриття на тій самій лінії (як до п37.4)', () => {
      const a = mk();
      botTurn(a.st, undefined, 'cover', false, BEAM);
      expect(moved(a.st, 'u')).toBe(true);
      expect(a.u.pos.y).not.toBe(10);
      expect(a.u.overwatch).toBe(true);

      const b = mk();
      botTurn(b.st, undefined, 'cover');
      expect(b.u.pos.y).toBe(10); // промінь у напарника (9, 10) зачепив би й його
    });

    it('боса з променем серед ворогів немає — вибір як без прапора', () => {
      const end = (t: BotTactics) => {
        const u = op('u', at(6, 10), { weapon: { ...RIFLE, range: 1 } });
        const st = battleCover([u, op('m', at(9, 10), { ap: 0 }), makeEnemy('golem', 'g', 0, at(2, 10))], true);
        botTurn(st, undefined, 'cover', false, t);
        return u.pos;
      };
      expect(end(BEAM)).toEqual(end({}));
    });

    it('аудит PR п37.4 (С1): хід з укриттям без «Позиції» — і безпечної клітинки немає — той самий шлях, що без прапора', () => {
      // коридор y = 10 між стінами: кожна досяжна клітинка — на лінії променя Вартового в напарника (14, 10)
      const end = (t: BotTactics) => {
        const blocked = new Set<string>();
        for (let x = 0; x < 20; x++) for (const y of [9, 11]) blocked.add(x + ',' + y);
        const u = op('u', at(8, 10), { weapon: { ...RIFLE, range: 1 } });
        const units = [u, op('m', at(14, 10), { ap: 0 }), makeEnemy('warden', 'w', 0, at(2, 10))];
        const st = createGame({ map: { width: 20, height: 20, blocked }, units, rng: minRoll, startingSide: 'player', cover: true });
        botTurn(st, undefined, false, false, t);
        return st.log.filter((e) => e.type === 'move' && e.unitId === 'u').map((e) => (e.type === 'move' ? e.to : null));
      };
      const plain = end({});
      expect(plain.length).toBeGreaterThan(0);
      expect(end(BEAM)).toEqual(plain);
    });

    it('аудит PR п37.4 (С1): хід з укриттям без «Позиції» — з прапором не на лінії напарника', () => {
      const u = op('u', at(6, 10), { weapon: { ...RIFLE, range: 1 } });
      const st = battleCover([u, op('m', at(12, 10), { ap: 0 }), makeEnemy('warden', 'w', 0, at(2, 10))], true);
      botTurn(st, undefined, false, false, BEAM);
      expect(moved(st, 'u')).toBe(true);
      expect(u.pos.y).not.toBe(10);
    });
  });

  describe('п37.4 (281 (а)): підривник — перша ціль бота партії', () => {
    const mk = () => battleCover([op('s', at(5, 5)), makeEnemy('demon', 'd', 0, at(8, 5)), makeEnemy('bomber', 'b', 1, at(5, 12))]);
    const firstTarget = (st: GameState): string | undefined => {
      const e = st.log.find((x) => x.type === 'shot');
      return e && e.type === 'shot' ? e.targetId : undefined;
    };

    it('з прапором стріляє в дальшого підривника, без прапора — в найближчого (як до п37.4)', () => {
      const a = mk();
      botTurn(a, undefined, false, false, BOMB);
      expect(firstTarget(a)).toBe('b');
      const b = mk();
      botTurn(b);
      expect(firstTarget(b)).toBe('d');
    });
  });

  describe('п37.4 (281 (а), ADR-0273): «Ескорт» з «Позицією» — дозор лише бійцеві попереду техноманта', () => {
    const zone = [at(16, 16), at(17, 16), at(16, 17), at(17, 17)];
    const mk = (fighter: Vec2) => {
      const s = op('s', fighter);
      const t = op('tech', at(3, 3), { civilian: true, ap: 0 });
      const st = battleCover([s, t, makeEnemy('golem', 'g', 0, at(3, 15))]);
      st.objective = { kind: 'escort', id: 'tech', zone };
      return { st, s };
    };

    it('боєць позаду техноманта йде, а не стоїть у дозорі; попереду (не далі ESCORT_RANGE) — дозор', () => {
      const behind = mk(at(2, 2));
      behind.s.weapon = { ...RIFLE, range: 1 };
      botTurn(behind.st, undefined, 'cover', true);
      expect(moved(behind.st, 's')).toBe(true);

      const ahead = mk(at(5, 5));
      ahead.s.weapon = { ...RIFLE, range: 1 };
      botTurn(ahead.st, undefined, 'cover', true);
      expect(moved(ahead.st, 's')).toBe(false);
      expect(ahead.s.overwatch).toBe(true);
    });

    it('«Авто» гравця (DemoSteps) з «Позицією» — те саме, що бот загону', () => {
      const a = mk(at(2, 2));
      a.s.weapon = { ...RIFLE, range: 1 };
      const demo = new DemoSteps(240, 'cover');
      for (let i = 0; i < 10 && a.st.activeSide === 'player'; i++) demo.step(a.st);
      expect(moved(a.st, 's')).toBe(true);
    });

    it('без «Ескорту» з «Позицією» — дозор на місці (як до п37.4)', () => {
      const s = op('s', at(2, 2), { weapon: { ...RIFLE, range: 1 } });
      const st = battleCover([s, makeEnemy('golem', 'g', 0, at(3, 12))]);
      botTurn(st, undefined, 'cover', true);
      expect(moved(st, 's')).toBe(false);
    });
  });

  describe('п37.4 (380 (д)): поранений у хмарі своєї сторони таки виходить', () => {
    const cloud = (c: Vec2) => ({ cells: [c], left: 3, side: 'player' as const });

    it('«Ескорт»: техномант далі ESCORT_RANGE — поранений іде до нього; на ESCORT_RANGE і ближче — лишається в хмарі', () => {
      const run = (tech: Vec2): Vec2 => {
        const w = op('w', at(5, 5), { hp: 4 });
        const st = battleCover([w, op('tech', tech, { civilian: true, ap: 0 })]);
        st.objective = { kind: 'escort', id: 'tech', zone: [at(17, 17)] };
        st.smoke = [cloud(at(5, 5))];
        botTurn(st, undefined, false, false, { smokeAllies: true });
        return w.pos;
      };
      const far = run(at(11, 5));
      expect(Math.max(Math.abs(far.x - 11), Math.abs(far.y - 5))).toBeLessThan(6); // ближче до техноманта
      expect(run(at(9, 5))).toEqual(at(5, 5)); // рівно ESCORT_RANGE — у хмарі (аудит, С2)
    });

    it('«Порятунок»: з клітинки точки евакуації сходить, поки на полі цивільні', () => {
      const w = op('w', at(2, 2), { hp: 4 });
      const st = battleCover([w, op('c', at(10, 10), { civilian: true, ap: 0 })]);
      st.objective = { kind: 'rescue', need: 1 };
      st.evacZone = [at(2, 2), at(3, 2)];
      st.smoke = [cloud(at(2, 2))];
      botTurn(st, undefined, false, false, { smokeAllies: true });
      expect(moved(st, 'w')).toBe(true);
    });
  });

  describe('п37.4 (231 (а)): політика бота партії', () => {
    it('прапори тактики й дозор в «Якорі» та «Ескорті»', () => {
      expect(CAMPAIGN_POLICY.tactics).toMatchObject({ beamDodge: true, bomberFirst: true });
      expect(CAMPAIGN_POLICY.incidentHold).toEqual(['якір', 'ескорт']);
    });
  });
});
