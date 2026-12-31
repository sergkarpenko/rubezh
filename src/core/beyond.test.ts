// src/core/beyond.test.ts — Т.450 (п46.2, ADR-0286): живі мутанти beyond.ts (прогін п46.1 — 48,9 %).
// Мапа «того боку» й бої вилазки та фіналу мають бути відтворними за сідом (ADR-0003): еталони нижче — відбитки
// мапи й складу бою на main до Т.450. Навмисна зміна генератора чи складу оновлює еталон разом з описом причини.
import { describe, expect, it } from 'vitest';
import { completeGate } from './assault';
import { campaignTick } from './campaign';
import { type GameMap } from './combat';
import { zoneCells } from './district-map';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { completeSortie, enterThirdGoal, finaleOpen } from './third-goal';
import {
  BEYOND_ENEMY_CENTER,
  BEYOND_SIZE,
  BEYOND_SPAWN,
  BEYOND_SQUAD_CENTER,
  beyondMap,
  createFinaleMission,
  createSortieMission,
} from './beyond';
import { makeSoldier } from './mission';
import { REGION_IDS } from './regions';
import { createParty, type Party } from './save';
import { objectiveOf } from './objective';

function heartWon(minute = 6000): Party {
  const p = createParty(42);
  p.research.completed.push('gate-key');
  p.geo.minute = 600;
  p.campaign.threat = 30;
  completeGate(p, 'перемога');
  enterSecondGoal(p);
  for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
  p.geo.minute = minute;
  completeHeart(p, 'перемога');
  return p;
}

function squad(n = 3) {
  return ['Іван', 'Олена', 'Тарас', 'Марко', 'Ліна'].slice(0, n).map((name, i) => makeSoldier('s' + (i + 1), name));
}

// FNV-1a 32 біти — короткий відбиток рядка.
function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

// Мапа рядками: '~' — розлом (вода), '#' — кристал, ':' — низька перешкода, '.' — вільно.
function rows(m: GameMap): string[] {
  const out: string[] = [];
  for (let y = 0; y < m.height; y++) {
    let r = '';
    for (let x = 0; x < m.width; x++) {
      const c = x + ',' + y;
      r += m.water?.has(c) ? '~' : m.blocked.has(c) ? '#' : m.low?.has(c) ? ':' : '.';
    }
    out.push(r);
  }
  return out;
}

const sorted = (s: ReadonlySet<string> | undefined): string => [...(s ?? [])].sort().join(' ');
const mapPrint = (m: GameMap): string => [m.width, m.height, sorted(m.water), sorted(m.blocked), sorted(m.low)].join('|');

describe('Т.450: мапа «того боку» за сідом', () => {
  it('еталон мапи сіду 5 — рядками', () => {
    expect(rows(beyondMap(5))).toEqual(BEYOND_5);
  });

  it('еталон відбитків мап сідів 0–199 (зокрема сіди з повторними спробами)', () => {
    let all = '';
    for (let seed = 0; seed < 200; seed++) all += fnv(mapPrint(beyondMap(seed)));
    expect(fnv(all)).toBe(MAPS_200);
  });

  it('усі клітинки шарів — у межах 20 × 20, поза чистими зонами; шари не перетинаються', () => {
    const clear = zoneCells([BEYOND_SQUAD_CENTER, BEYOND_ENEMY_CENTER]);
    for (let seed = 0; seed < 200; seed++) {
      const m = beyondMap(seed * 7919 + 3);
      expect(m.width).toBe(BEYOND_SIZE);
      expect(m.height).toBe(BEYOND_SIZE);
      for (const layer of [m.water, m.blocked, m.low]) {
        for (const c of layer ?? []) {
          const [x, y] = c.split(',').map(Number);
          expect(x >= 0 && y >= 0 && x < BEYOND_SIZE && y < BEYOND_SIZE, c).toBe(true);
          expect(clear.has(c), c).toBe(false);
        }
      }
      for (const c of m.blocked) expect(m.water?.has(c), c).toBe(false);
      for (const c of m.low ?? []) expect(m.water?.has(c) || m.blocked.has(c), c).toBe(false);
    }
  });

  it('зона ворогів — центр (17, 17)', () => {
    expect(BEYOND_ENEMY_CENTER).toEqual({ x: 17, y: 17 });
    expect(BEYOND_SPAWN[0]).toEqual(BEYOND_ENEMY_CENTER);
  });
});

describe('Т.450: бої вилазки й фіналу — еталон складу', () => {
  // п53.9 (Т.511): усе правило Голосу без поля `kind` (порядок ключів той самий) — еталон той самий, що до мети бою одним типом
  const voiceOf = (m: ReturnType<typeof createSortieMission>) => {
    const v = objectiveOf(m.state, 'voice');
    if (!v) return null;
    const rule: Partial<typeof v> = { ...v };
    delete rule.kind;
    return rule;
  };
  const battle = (m: ReturnType<typeof createSortieMission>): string =>
    fnv(
      JSON.stringify({
        map: mapPrint(m.state.map),
        units: m.state.units,
        zone: m.state.enemyZone,
        cover: m.state.cover,
        flank: m.state.flankCover ?? false,
        voice: voiceOf(m),
        briefing: m.briefing,
      })
    );

  it('вилазки 1–3 — еталон; недоступна — помилка з назвою', () => {
    const p = heartWon();
    expect(() => createSortieMission(p, { squad: squad() })).toThrow(/Вилазка «по той бік» зараз недоступна/);
    enterThirdGoal(p);
    const prints: string[] = [];
    for (let k = 0; k < 3; k++) {
      const m = createSortieMission(p, { squad: squad(k === 1 ? 5 : 3) });
      expect(m.state.cover).toBe(true);
      expect(m.state.enemyZone).toEqual(BEYOND_SPAWN.slice(0, 3));
      expect(m.briefing).toMatchObject({ probeId: 'вилазка', kind: 'збирач', op: 'вилазка', minute: p.geo.minute });
      prints.push(battle(m));
      completeSortie(p, 'перемога', 3);
      p.geo.minute += 90;
    }
    expect(prints).toEqual(SORTIES_3);
  });

  it('фінал «джерело Голосу» — еталон; Аватар у центрі, решта поза ним; закрито — помилка з назвою', () => {
    const p = heartWon();
    enterThirdGoal(p);
    expect(() => createFinaleMission(p, { squad: squad() })).toThrow(/Фінал «джерело Голосу» зараз недоступний/);
    for (let k = 0; k < 3; k++) completeSortie(p, 'перемога', 3);
    p.geo.minute += 120;
    expect(finaleOpen(p)).toBe(true);
    const m = createFinaleMission(p, { squad: squad(5) });
    expect(m.state.cover).toBe(true);
    expect(m.state.enemyZone).toEqual(BEYOND_SPAWN.slice(0, 3));
    expect(m.briefing).toMatchObject({ probeId: 'джерело', kind: 'збирач', op: 'джерело', minute: p.geo.minute });
    const at = (u: { pos: { x: number; y: number } }) => u.pos.x + ',' + u.pos.y;
    const centre = m.state.units.filter((u) => at(u) === '17,17');
    expect(centre.map((u) => u.kind)).toEqual(['avatar']);
    expect(battle(m)).toBe(FINALE);
  });
});

describe('Т.450: чемпіон «того боку»', () => {
  it('за високої загрози у вилазці й фіналі трапляється чемпіон (виводок «змішаний», champion: true)', () => {
    const p = heartWon();
    enterThirdGoal(p);
    p.campaign.threat = 90;
    let sortie = 0;
    for (let m = 0; m < 30; m++) {
      p.geo.minute = 6000 + m * 30;
      if (createSortieMission(p, { squad: squad() }).state.units.some((u) => u.champion)) sortie++;
    }
    expect(sortie).toBeGreaterThan(0);
    for (let k = 0; k < 3; k++) completeSortie(p, 'перемога', 3);
    p.geo.minute += 120;
    p.campaign.threat = 90;
    let finale = 0;
    for (let m = 0; m < 30; m++) {
      p.geo.minute += 30;
      const units = createFinaleMission(p, { squad: squad() }).state.units;
      if (units.some((u) => u.champion)) finale++;
      expect(units.find((u) => u.kind === 'avatar')?.champion).toBeFalsy();
    }
    expect(finale).toBeGreaterThan(0);
  });
});

// Еталони — main до Т.450 (b087d11).
const BEYOND_5: string[] = [
  '...........~........',
  '......:...~....##..:',
  '...........~...#.:..',
  ':...........~~......',
  ':............~..##..',
  '...:...~:.~~.~~.....',
  '....:..~~~.~~.......',
  '~.~~....~~..~~..~.~~',
  '~~.~~..#.......~.~~~',
  '...:~.:....:..~~....',
  '.............:.~~...',
  '........:.....~~....',
  '................##:.',
  '.....:.#............',
  '..............~~....',
  '........:.....~.....',
  '.............~~.....',
  '........:...~.......',
  '........#....~.#....',
  '.....#.......~......',
];
const MAPS_200 = '963eadef';
// п70.3 (Т.668, ADR-0333): друга й третя вилазки й фінал — загроза з 24, у пулі Ткач
const SORTIES_3: string[] = ['071daedb', 'c9ea370f', '561856c1'];
// п88.2 (Т.829, ADR-0376): біля Аватара 10 супровідників (п87.2 — 9, п73.5 — 7) — фінал оновлено
const FINALE = 'd5c0c247';
