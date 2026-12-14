// src/core/ai-bot-t451.test.ts — Т.451 (п46.3, ADR-0286): живі мутанти ai-bot.ts (прогін п46.1 — 74,8 %).
// Характеризаційний еталон бота загону: відбиток журналу авто-бою (autoBattle) за сідом на всіх джерелах бою — місії
// зондів за загрозою, сім інцидентів (п51.2: «Кур'єр»), печать, штурм району, ритуал, штурм бази, Брама, «Серце» з Вартовим,
// вилазка й фінал з Аватаром — голим загоном і повним (п'ять зброй, ролі зі спеціалізаціями, усі витратники),
// за різних політик: евакуація, дозор («Позиція» і з укриттям), розвідка, тактика бота партії (BotTactics).
// Журнал бою відтворний (ADR-0003); відбиток — еталон main `ceb182c`. Навмисна зміна поведінки бота чи ворогів оновлює
// еталон тим самим PR з поясненням; невмисна — ловиться тут. Плюс: покроковий драйвер «Авто» (DemoSteps) дає той самий
// журнал, що й autoBattle з розвідкою.
import { describe, expect, it } from 'vitest';
import { autoBattle, DemoSteps, type BotTactics, type EvacPolicy, type HoldMode } from './ai-bot';
import { RIFLE, type Unit, type UnitItems, type UnitRole } from './combat';
import { LAUNCHER, SHOTGUN, SNIPER_RIFLE, STEAM_GUN } from './weapons';
import { createGeoGame, type GeoState } from './geo';
import {
  createIncidentMission,
  createMission,
  createRitualMission,
  createSealMission,
  createStormMission,
  makeSoldier,
  type CreateMissionOptions,
  type Mission,
} from './mission';
import { INCIDENT_TYPES } from './incidents';
import { REGION_IDS } from './regions';
import { campaignTick } from './campaign';
import { completeGate, createAssault, createGateMission, createHeartMission } from './assault';
import { completeSeal, completeHeart, enterSecondGoal } from './second-goal';
import { completeSortie, enterThirdGoal } from './third-goal';
import { createFinaleMission, createSortieMission } from './beyond';
import { createParty, type Party } from './save';

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

function geo(kind: 'розвідник' | 'збирач'): GeoState {
  const g = createGeoGame({ seed: 9, spawnChance: 0 });
  g.probes.push({ id: 'u1', kind, pos: { ...g.base }, target: { ...g.base }, detected: true, status: 'приземлився', landedTicksLeft: 16 });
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
// штурмовик поранений (аптечка, «Польова допомога», відступ за політикою).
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

const ALL_TACTICS: BotTactics = { smokeAllies: true, jetLine: true, beamDodge: true, bomberFirst: true, courierHunt: true };
// Голий загін — без політики (бій «Авто» гравця без розвідки); повний — три політики бота партії. Таблиця спільна для
// всіх джерел: на «Обороні» й «Ескорті» частина політик дає той самий журнал (дозор і тактика там нічого не міняють) —
// дублі відбитків там очікувані, а варіанти потрібні іншим джерелам.
const RUNS: [boolean, EvacPolicy | undefined, HoldMode, boolean, BotTactics][] = [
  [false, undefined, false, false, {}],
  [true, { woundedAtOrBelow: 0.5 }, true, false, {}],
  [true, undefined, 'cover', true, ALL_TACTICS],
  [true, { lastStanding: 2, outnumbered: true }, false, true, { smokeAllies: true, jetLine: true, courierHunt: true }],
];
const MAX_HALF_TURNS = 80;

function fight(make: Make, [full, evac, hold, scout, tactics]: (typeof RUNS)[number]): string {
  const m = make(loadout(full));
  const r = autoBattle(m.state, MAX_HALF_TURNS, evac, hold, scout, tactics);
  return `${r.outcome} ${r.halfTurns} ${fnv(JSON.stringify(m.state.log))}`;
}

describe('Т.451: бот загону — еталон журналу авто-боїв', () => {
  it.each(SOURCES.map(([name, make]) => [name, make] as const))('%s', (name, make) => {
    expect(RUNS.map((run) => fight(make, run))).toEqual(GOLDEN[name]);
  });
});

// Ветерани — за двох політик: розвідка з дозором з укриттям і всією тактикою; розвідка без дозору й тактики.
const VETERAN_SOURCES = ['порятунок@0', 'порятунок@1', 'порятунок@2', 'порятунок@3', 'ескорт', 'диверсія', 'Брама', 'Серце', 'фінал'];

describe('Т.451: бот загону — еталон довгих боїв ветеранів', () => {
  it.each(VETERAN_SOURCES)('%s', (name) => {
    const make = SOURCES.find(([n]) => n === name)![1];
    const out = (
      [
        ['cover', ALL_TACTICS],
        [false, {}],
      ] as const
    ).map(([hold, tactics]) => {
      const m = make(veterans());
      const r = autoBattle(m.state, MAX_HALF_TURNS, undefined, hold, true, tactics);
      return `${r.outcome} ${r.halfTurns} ${fnv(JSON.stringify(m.state.log))}`;
    });
    expect(out).toEqual(VETERAN_GOLDEN[name]);
  });
});

describe('Т.451: покроковий драйвер «Авто»', () => {
  it.each(['зонд-збирач-60', 'порятунок', 'Серце'])('%s — DemoSteps дає той самий журнал, що autoBattle з розвідкою', (name) => {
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
  });
});

const VETERAN_GOLDEN: Record<string, string[]> = {
  'порятунок@0': ['перемога 7 ab3ae29f', 'перемога 7 2361a531'],
  'порятунок@1': ['перемога 6 5ae5a43a', 'перемога 7 89c38c96'],
  'порятунок@2': ['перемога 7 12b153fa', 'перемога 9 40bff21e'],
  'порятунок@3': ['перемога 7 3fca2b73', 'перемога 7 523deb15'],
  ескорт: ['перемога 5 14252750', 'перемога 5 ca2b4b46'],
  диверсія: ['перемога 29 c0e24130', 'перемога 19 39bc14c9'],
  Брама: ['перемога 19 30c8062b', 'перемога 11 a80da78c'],
  Серце: ['перемога 33 7c5bd901', 'перемога 23 70f674f8'],
  фінал: ['перемога 27 4fed6ce8', 'поразка 14 9dd029e1'],
};

const GOLDEN: Record<string, string[]> = {
  'порятунок@0': ['перемога 7 4838c05f', 'перемога 7 d3e761f3', 'перемога 7 c07b3c7b', 'перемога 7 2b8c4c07'],
  'порятунок@1': ['перемога 7 e183e9e1', 'перемога 5 cb3354cf', 'поразка 4 3278edc2', 'евакуйовано 5 a249af53'],
  'порятунок@2': ['перемога 7 30c2e315', 'перемога 7 1d7834f5', 'перемога 7 4178507d', 'перемога 7 2816c683'],
  'порятунок@3': ['перемога 7 6230724f', 'перемога 7 2a11adbe', 'перемога 7 ecdc45e0', 'перемога 7 914afbc6'],
  'зонд-розвідник': ['перемога 9 76c4fc22', 'перемога 7 e5011e68', 'перемога 5 222d8e19', 'евакуйовано 9 b6940722'],
  'зонд-збирач-60': ['поразка 4 afba3202', 'перемога 13 f1452dd2', 'перемога 18 fba76798', 'евакуйовано 13 278c0664'],
  'зонд-90-норма': ['перемога 3 d52402a1', 'перемога 15 cd93261e', 'перемога 21 067a0a14', 'евакуйовано 13 3476e866'],
  порятунок: ['перемога 7 a5d31e71', 'перемога 5 ed10ee15', 'перемога 7 2f4b1c0c', 'перемога 6 c993df52'],
  якір: ['поразка 8 3d483960', 'евакуйовано 24 68993d77', 'поразка 22 ce235e27', 'евакуйовано 5 8ac6524a'],
  оборона: ['перемога 16 4f08ec0d', 'перемога 16 1d3fb449', 'перемога 16 1d3fb449', 'перемога 16 1d3fb449'],
  ескорт: ['перемога 5 6796d090', 'поразка 2 8ec8445c', 'перемога 5 2d5f2cfb', 'перемога 5 2d5f2cfb'],
  гніздо: ['поразка 16 65add2d7', 'евакуйовано 19 00c23b5d', 'триває 80 80b11bfa', 'перемога 15 65199be5'],
  диверсія: ['перемога 23 fde39d83', 'перемога 31 7b7f6438', 'перемога 31 3e2a8cd2', 'евакуйовано 4 2814edf6'],
  // п51.2 (Т.487): новий інцидент; п51.5 (Т.490): `courierHunt` — без дозору (четверта політика, як бот партії) кур'єра
  // вбито; з дозором («Позиція») загін тримає позицію й кур'єр утікає — бот партії в «Кур'єрі» дозор не тримає
  "кур'єр": ['поразка 12 d8fa5e57', 'евакуйовано 10 7ec962e3', 'поразка 12 ec526b4b', 'перемога 3 45fc015a'],
  печать: ['перемога 17 04d5ca31', 'триває 80 612db4e6', 'перемога 45 7c2bec2e', 'перемога 15 8b334b59'],
  'штурм району': ['поразка 12 49ef9a2b', 'поразка 10 3f46d81b', 'перемога 15 e5a9815d', 'поразка 12 73909488'],
  ритуал: ['поразка 12 06ed7680', 'поразка 12 4be32a81', 'поразка 12 72733aae', 'перемога 11 10aa6eef'],
  'штурм бази': ['перемога 17 33aeaeba', 'перемога 29 bdad6bdd', 'перемога 29 8f455eeb', 'перемога 19 9d5905cd'],
  Брама: ['поразка 8 ded0bad9', 'евакуйовано 10 7e815e4f', 'перемога 29 2bafb5d8', 'поразка 11 d91bc728'],
  Серце: ['поразка 8 48c0ca9a', 'евакуйовано 19 bfb0df4a', 'поразка 20 7997c308', 'евакуйовано 5 92dc520d'],
  вилазка: ['поразка 8 cf2ec94d', 'перемога 25 58023121', 'перемога 28 ed5c244f', 'перемога 17 b45c6661'],
  фінал: ['поразка 6 abb4ae20', 'поразка 8 c596e44e', 'поразка 14 a6eb6b60', 'поразка 6 c3c6f6e1'],
};
