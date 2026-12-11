// src/core/ai-t450.test.ts — Т.450 (п46.2, ADR-0286): живі мутанти ai.ts (прогін п46.1 — 71,7 %).
// Характеризаційний еталон: бої «того боку» з усім бестіарієм (рій, око, заклинач, підривник, гончак, голем, Аватар…)
// за сідом, загін діє простим правилом цього файла (а не ботом гравця: зміна ai-bot.ts еталон не ламає), вороги — aiStep.
// Журнал бою відтворний (ADR-0003); відбиток журналу кожного бою — еталон main до Т.450. Навмисна зміна поведінки
// ворогів оновлює еталон тим самим PR з поясненням; невмисна — ловиться тут.
import { describe, expect, it } from 'vitest';
import { completeGate } from './assault';
import { campaignTick } from './campaign';
import { distance, endTurn, isImpassable, resolveAttack, seenEnemies, setOverwatch, unitAt, type GameState, type Vec2 } from './combat';
import { makeEnemy, type EnemyKind } from './enemies';
import { SWARM_RING, SWARM_SECTORS, aiStep, swarmSpot } from './ai';
import { completeHeart, completeSeal, enterSecondGoal } from './second-goal';
import { completeSortie, enterThirdGoal } from './third-goal';
import { createFinaleMission, createSortieMission } from './beyond';
import { makeSoldier, missionOutcome } from './mission';
import { REGION_IDS } from './regions';
import { createParty, type Party } from './save';

function heartWon(): Party {
  const p = createParty(42);
  p.research.completed.push('gate-key');
  p.geo.minute = 600;
  p.campaign.threat = 30;
  completeGate(p, 'перемога');
  enterSecondGoal(p);
  for (const id of REGION_IDS) completeSeal(p, id, 'перемога');
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ }, p.campaign);
  p.geo.minute = 6000;
  completeHeart(p, 'перемога');
  enterThirdGoal(p);
  return p;
}

function squad(n: number) {
  return ['Іван', 'Олена', 'Тарас', 'Марко', 'Ліна'].slice(0, n).map((name, i) => makeSoldier('s' + (i + 1), name));
}

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

// Хід загону: кожен живий боєць б'є найближчого видимого ворога «прицільним»/«швидким», доки стріляється; решта AP — дозор.
// Бійці не рухаються — вороги підходять самі, тож задіяні підхід, укриття, відступ поранених і обхід.
function playerTurn(st: GameState, shoot: boolean): void {
  for (const u of st.units) {
    if (!u.alive || u.side !== 'player') continue;
    if (shoot) {
      for (const mode of ['aimed', 'snap'] as const) {
        const seen = seenEnemies(st, 'player')
          .filter((e) => e.alive)
          .sort((a, b) => distance(u.pos, a.pos) - distance(u.pos, b.pos) || a.id.localeCompare(b.id));
        for (const t of seen) {
          try {
            resolveAttack(st, u.id, t.id, mode);
            break;
          } catch {
            /* не досягає — наступна ціль */
          }
        }
      }
    }
    try {
      setOverwatch(st, u.id);
    } catch {
      /* без AP чи зброї дозору */
    }
  }
}

function play(st: GameState, patrol: Vec2[], turns: number, shoot: boolean): string {
  for (let t = 0; t < turns && missionOutcome(st) === 'триває'; t++) {
    playerTurn(st, shoot);
    endTurn(st);
    let guard = 0;
    while (guard++ < 200 && aiStep(st, patrol));
    expect(guard).toBeLessThan(200);
    if (missionOutcome(st) !== 'триває') break;
    endTurn(st);
  }
  return fnv(JSON.stringify(st.log)) + ':' + st.log.length;
}

const TURNS = 8;

describe('Т.450: поведінка ворогів — еталон журналу боїв «того боку»', () => {
  it('вилазки за різних хвилин, загрози й складу загону', () => {
    const out: string[] = [];
    for (let i = 0; i < 12; i++) {
      const p = heartWon();
      p.geo.minute = 6000 + i * 97;
      p.campaign.threat = (i * 37) % 100;
      const sq = squad(3 + (i % 3));
      const m = createSortieMission(p, { squad: sq });
      out.push(
        play(
          m.state,
          sq.map((u) => ({ ...u.pos })),
          TURNS,
          i % 4 !== 3
        )
      );
    }
    expect(out).toEqual(SORTIES);
  });

  it('фінал «джерело Голосу» — Аватар і супровід', () => {
    const out: string[] = [];
    for (let i = 0; i < 4; i++) {
      const p = heartWon();
      for (let k = 0; k < 3; k++) completeSortie(p, 'перемога', 3);
      p.geo.minute += 200 + i * 61;
      p.campaign.threat = 20 + i * 20;
      const sq = squad(4 + (i % 2));
      const m = createFinaleMission(p, { squad: sq });
      out.push(
        play(
          m.state,
          sq.map((u) => ({ ...u.pos })),
          TURNS,
          true
        )
      );
    }
    expect(out).toEqual(FINALES);
  });
});

describe('Т.450: сектори трутнів (swarmSpot)', () => {
  // Поворот напрямку на n кроків по 45° від +x до +y (кут — незалежно від порядку DIRS8 у ai.ts).
  const turn = (d: Vec2, n: number): Vec2 => {
    const a = Math.atan2(d.y, d.x) + (n * Math.PI) / 4;
    return { x: Math.round(Math.cos(a)) + 0, y: Math.round(Math.sin(a)) + 0 };
  };
  it('трутень k — на кільці SWARM_RING у напрямку від цілі до ведучого, повернутому на SWARM_SECTORS[k] × 45°', () => {
    const target = { x: 10, y: 10 };
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        const lead = { x: target.x + dx * 4, y: target.y + dy * 2 };
        const dir = { x: dx, y: dy };
        for (let k = 0; k < 6; k++) {
          const steps = k < SWARM_SECTORS.length ? SWARM_SECTORS[k] : k * 3;
          const d = turn(dir, steps);
          expect(swarmSpot(target, lead, k), `${dx},${dy} k=${k}`).toEqual({
            x: target.x + d.x * SWARM_RING,
            y: target.y + d.y * SWARM_RING,
          });
        }
      }
    // ведучий на цілі — напрямок +x
    expect(swarmSpot(target, target, 0)).toEqual({ x: target.x + SWARM_RING, y: target.y });
  });
});

// Вільні клітинки (без стін, води й юнітів) у порядку обходу мапи на відстані [lo, hi] від c.
function freeNear(st: GameState, c: Vec2, lo: number, hi: number): Vec2[] {
  const out: Vec2[] = [];
  for (let y = 0; y < st.map.height; y++)
    for (let x = 0; x < st.map.width; x++) {
      const p = { x, y };
      const d = distance(p, c);
      if (d >= lo && d <= hi && !isImpassable(st.map, p) && !unitAt(st, p) && !st.map.barrels?.has(x + ',' + y)) out.push(p);
    }
  return out;
}

interface Variant {
  only?: readonly EnemyKind[]; // лишити ворогів лише цих типів
  close?: boolean; // загін — упритул до зони ворогів (відхід ока, відступ, рій навколо цілі)
  ambush?: boolean; // усі вороги — у засідці (п26.4)
  barrels?: boolean; // бочки «Промзони» між загоном і ворогами
  cover?: false; // бій без укриттів (п20.3)
  queen?: boolean; // королева — до складу
  wounded?: boolean; // бійці з HP 40 % (гончак іде під дозор до пораненого, п26.2)
  barrelCross?: boolean; // двоє бійців обабіч бочки (хрест вибуху накриває обох, п26.4)
}

// Перша трійка вільних клітинок (x − 1, y), (x, y), (x + 1, y) від (12, 12) і далі по мапі.
function triple(st: GameState): Vec2 | null {
  for (const c of freeNear(st, { x: 12, y: 12 }, 0, 10)) {
    const l = { x: c.x - 1, y: c.y };
    const r = { x: c.x + 1, y: c.y };
    if ([l, r].every((q) => freeNear(st, q, 0, 0).length === 1)) return c;
  }
  return null;
}

function variant(i: number, v: Variant): string {
  const p = heartWon();
  p.geo.minute = 6000 + i * 131;
  p.campaign.threat = (i * 29) % 100;
  const sq = squad(3 + (i % 3));
  const st = createSortieMission(p, { squad: sq }).state;
  if (v.only) {
    st.units = st.units.filter((u) => u.side === 'player' || v.only!.includes((u.kind ?? 'demon') as EnemyKind));
    // типу немає в складі за цим сідом — по одному на вільних клітинках зони ворогів
    for (const [k, kind] of v.only.entries())
      if (!st.units.some((u) => (u.kind ?? 'demon') === kind))
        st.units.push(makeEnemy(kind, 't450-' + kind, k, freeNear(st, { x: 17, y: 17 }, 0, 2)[0], 11 + i));
  }
  if (v.close) {
    const near = freeNear(st, { x: 17, y: 17 }, 3, 4);
    for (const [k, u] of st.units.filter((x) => x.side === 'player').entries()) if (near[k * 3]) u.pos = near[k * 3];
  }
  if (v.ambush) for (const u of st.units) if (u.side === 'alien') u.ambush = true;
  if (v.barrels) {
    const cells = freeNear(st, { x: 9, y: 9 }, 0, 6).filter((_, k) => k % 5 === 0);
    st.map = { ...st.map, barrels: new Set(cells.map((c) => c.x + ',' + c.y)) };
  }
  if (v.cover === false) delete st.cover;
  if (v.wounded) for (const u of st.units) if (u.side === 'player') u.hp = Math.floor(u.maxHp * 0.4);
  if (v.barrelCross) {
    const players = st.units.filter((u) => u.side === 'player');
    const c = triple(st)!;
    players[0].pos = { x: c.x - 1, y: c.y };
    players[1].pos = { x: c.x + 1, y: c.y };
    st.map = { ...st.map, barrels: new Set([c.x + ',' + c.y]) };
  }
  if (v.queen) {
    const spot = freeNear(st, { x: 17, y: 17 }, 0, 2)[0];
    st.units.push(makeEnemy('queen', 'queen-t450', 0, spot, 7));
  }
  const patrol = st.units.filter((u) => u.side === 'player').map((u) => ({ ...u.pos }));
  return play(st, patrol, TURNS, i % 2 === 0);
}

describe('Т.450: поведінка окремих типів — еталон журналу', () => {
  // Модифікатор діє не на кожному з чотирьох сідів (око впритул гине першим пострілом, бійці з повним HP — поза
  // порогом гончака), тож відбитки варіантів частково збігаються; повний збіг усіх чотирьох — дубль, такий прибрано.
  const kinds: [string, Variant][] = [
    ['око', { only: ['eye'] }],
    ['око впритул', { only: ['eye'], close: true }],
    ['око без укриттів', { only: ['eye'], close: true, cover: false }],
    ['заклинач', { only: ['caster'] }],
    ['заклинач з големом', { only: ['caster', 'golem'], close: true }],
    ['рій', { only: ['swarm'] }],
    ['рій впритул', { only: ['swarm'], close: true }],
    ['підривник', { only: ['bomber', 'demon'] }],
    ['гончак і демон впритул', { only: ['hound', 'demon'], close: true }],
    ['привид', { only: ['shadow', 'golem'] }],
    ['засідка', { ambush: true }],
    ['засідка впритул', { ambush: true, close: true }],
    ['бочки', { barrels: true }],
    ['без укриттів', { cover: false, close: true }],
    ['королева', { queen: true, only: ['demon'] }],
    ['гончак', { only: ['hound'] }],
    ['гончак до поранених', { only: ['hound'], wounded: true }],
    ['заклинач впритул', { only: ['caster'], close: true }],
    ['заклинач до поранених', { only: ['caster', 'demon'], wounded: true }],
    ['бочка між бійцями', { barrelCross: true }],
    ['бочка між бійцями: демон, голем, око, рій', { barrelCross: true, only: ['demon', 'golem', 'eye', 'swarm'] }],
    ['бочка між бійцями: гончак, підривник, заклинач', { barrelCross: true, only: ['hound', 'bomber', 'caster'] }],
  ];
  it.each(kinds)('%s', (name, v) => {
    const out = [0, 1, 2, 3].map((i) => variant(i, v));
    expect(out).toEqual(VARIANTS[name]);
  });
});

// Еталони — main до Т.450 (b087d11).
const SORTIES: string[] = [
  'e1b2f4ec:165',
  '4388f096:219',
  '0a40c750:248',
  'a01b6eda:176',
  '501b57cf:125',
  'ff2b026d:230',
  '0d3b4556:135',
  'fedc7f35:167',
  'fbb7ae23:319',
  'fc433921:127',
  'acfd60a9:111',
  '21b335ce:135',
];
const VARIANTS: Record<string, string[]> = {
  око: ['5a2c86ae:23', '89cb4efa:57', 'a4ba321e:82', '2115bca9:12'],
  'око впритул': ['beb5ec3b:6', '271f3b9a:39', 'c67c0dde:11', '28b7774b:28'],
  'око без укриттів': ['beb5ec3b:6', '58a3facf:43', 'c67c0dde:11', '3dddc66d:8'],
  заклинач: ['95b96d68:31', 'e2b97d46:71', '6022a05b:28', 'a7f9eed5:10'],
  'заклинач з големом': ['6f25fa50:23', 'e5b01c1e:93', '3e97fbf5:75', 'b713d18d:39'],
  рій: ['41307cbe:24', '88cc50af:16', '6d96b21e:11', '2fca769f:7'],
  'рій впритул': ['f60e6ded:6', '4a85f0cb:9', 'fbb1a8b9:8', '37f801c3:38'],
  підривник: ['ad67749c:38', '4f483d04:108', '710b8385:89', 'e84a7c63:82'],
  'гончак і демон впритул': ['7f6de745:26', '71f7d3e3:94', '637c0f76:29', '36821cb5:29'],
  привид: ['07447e92:107', '67fa6fd9:105', '95fadb65:99', 'a16ba5be:63'],
  засідка: ['bef2f9e5:64', 'dd48a5f5:72', 'c792eec5:96', '8533a265:72'],
  'засідка впритул': ['bfc8d841:72', '0aad4535:86', 'd9c0ae2e:123', 'ee4e923d:65'],
  бочки: ['9a6688c8:153', '058205d4:218', '033aaf02:175', 'c69599ff:100'],
  'без укриттів': ['3c0c661e:43', '4c94bd38:94', 'a7632f15:129', 'e2c08dca:38'],
  королева: ['31449a4f:61', 'e2f79a02:119', '9292bc66:104', '43daa267:71'],
  гончак: ['2155656d:69', '56670e3f:131', 'fdaf22ae:32', '7b236ec3:40'],
  'гончак до поранених': ['2155656d:69', '665ab3d4:102', 'fdaf22ae:32', '36c29229:30'],
  'заклинач впритул': ['784c7f9e:6', 'cde3a573:22', 'f4b5393e:9', '5fb1be83:18'],
  'заклинач до поранених': ['9ef2480f:46', 'b4b3d6cd:84', '90077455:103', 'bfb54604:81'],
  'бочка між бійцями': ['3db27e99:164', '3186e42a:166', 'feec9d9c:204', '85786e5e:111'],
  'бочка між бійцями: демон, голем, око, рій': ['2553e33f:94', 'aacba143:127', '756f6ee8:192', 'b6354c9c:91'],
  'бочка між бійцями: гончак, підривник, заклинач': ['657b34a0:127', 'd3e42eae:174', '31c46323:75', '11a3068e:108'],
};
const FINALES: string[] = ['95c22623:267', '3a640c4f:250', '14d748a4:238', '32b5e49f:282'];
