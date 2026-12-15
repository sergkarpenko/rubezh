// scripts/probe-incident-battles.ts — голі бої місій інциденту (п23.5, ADR-0196).
// Авто-бій гравця (`autoBattle`, без дозору й евакуації бійців) проти ШІ ворогів на місіях
// інциденту «Порятунок» і «Якір Розриву» за районами; контроль — та сама місія як зачистка
// (без цивільних і якоря, перемога — усі вороги знищені). Загін — стандартні солдати (`makeSoldier`).
// Запуск: node scripts/run-ts.mjs scripts/probe-incident-battles.ts -- [--seeds 200] [--squad 3] [--threat 0] [--need N]
// (--need — поріг «Порятунку» замість RESCUE_NEED; числа ADR-0196 п. 11 — прогони з --seeds 100).

import { autoBattle } from '../src/core/ai-bot';
import { createGeoGame } from '../src/core/geo';
import { REGION_IDS, type RegionId } from '../src/core/regions';
import { createIncidentMission, makeSoldier, type Mission } from '../src/core/mission';
import type { IncidentType, IncidentsState } from '../src/core/incidents';
import { objectiveOf } from '../src/core/objective';

const args = process.argv.slice(process.argv.indexOf('--') + 1);
function arg(name: string, def: number): number {
  const i = args.indexOf(name);
  return i !== -1 && args[i + 1] !== undefined ? Number(args[i + 1]) : def;
}
const SEEDS = arg('--seeds', 200);
const SQUAD = arg('--squad', 3);
const THREAT = arg('--threat', 0);
const NEED = arg('--need', 0); // 0 — RESCUE_NEED

type Kind = IncidentType | 'зачистка';
const KINDS: Kind[] = ['зачистка', 'порятунок', 'якір'];

function mission(seed: number, region: RegionId, kind: Kind): Mission {
  const geo = createGeoGame({ seed });
  geo.minute = seed * 30; // різні сіди бойовища
  const type: IncidentType = kind === 'порятунок' ? 'порятунок' : 'якір';
  const incidents: IncidentsState = {
    list: [{ id: 'incident' + seed, type, region, pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
    nextId: seed + 1,
    day: 1,
  };
  const squad = Array.from({ length: SQUAD }, (_, i) => makeSoldier('s' + (i + 1), 'Боєць ' + (i + 1)));
  // без пресету — фланг ворога «складного» (п26.2); пресет «легкий» / «норма» — фланг лише з укриття (ADR-0218)
  const m = createIncidentMission(geo, incidents, 'incident' + seed, { squad, threat: THREAT });
  const rescue = objectiveOf(m.state, 'rescue');
  if (NEED > 0 && rescue) rescue.need = NEED;
  if (kind === 'зачистка') {
    m.state.units = m.state.units.filter((u) => !u.anchor);
    delete m.state.objective;
    delete m.state.enemyZone;
  }
  return m;
}

interface Row {
  n: number;
  won: number;
  lost: number;
  evac: number;
  timeout: number;
  dead: number;
  saved: number;
  civDead: number;
  calls: number;
  halfTurns: number[];
}

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  return s.length === 0 ? 0 : s[Math.floor(s.length / 2)];
}
const pct = (x: number, n: number): string => ((100 * x) / n).toFixed(1);

console.log(`# Голі бої місій інциденту: сідів ${SEEDS}, загін ${SQUAD}, загроза ${THREAT}`);
console.log(
  'район\tмісія\tперемог %\tпоразок %\tевак %\tбез кінця %\tмедіана півходів\tзагиблих бійців\tврятовано цив.\tзагиблих цив.\tпокликано'
);
const total: Record<Kind, Row> = Object.fromEntries(
  KINDS.map((k) => [k, { n: 0, won: 0, lost: 0, evac: 0, timeout: 0, dead: 0, saved: 0, civDead: 0, calls: 0, halfTurns: [] }])
) as unknown as Record<Kind, Row>;
for (const region of REGION_IDS) {
  for (const kind of KINDS) {
    const r: Row = { n: 0, won: 0, lost: 0, evac: 0, timeout: 0, dead: 0, saved: 0, civDead: 0, calls: 0, halfTurns: [] };
    for (let seed = 1; seed <= SEEDS; seed++) {
      const m = mission(seed, region, kind);
      const res = autoBattle(m.state);
      r.n++;
      if (res.outcome === 'перемога') r.won++;
      else if (res.outcome === 'поразка') r.lost++;
      else if (res.outcome === 'евакуйовано') r.evac++;
      else r.timeout++;
      r.halfTurns.push(res.halfTurns);
      r.dead += m.state.units.filter((u) => u.side === 'player' && !u.civilian && !u.alive).length;
      r.saved += (m.state.evacuated ?? []).filter((u) => u.civilian).length;
      r.civDead += m.state.units.filter((u) => u.civilian && !u.alive).length;
      r.calls += objectiveOf(m.state, 'anchor')?.called ?? 0;
    }
    const t = total[kind];
    for (const k of ['n', 'won', 'lost', 'evac', 'timeout', 'dead', 'saved', 'civDead', 'calls'] as const) t[k] += r[k];
    t.halfTurns.push(...r.halfTurns);
    print(region, kind, r);
  }
}
for (const kind of KINDS) print('усі', kind, total[kind]);

function print(region: string, kind: Kind, r: Row): void {
  console.log(
    [
      region,
      kind,
      pct(r.won, r.n),
      pct(r.lost, r.n),
      pct(r.evac, r.n),
      pct(r.timeout, r.n),
      median(r.halfTurns),
      (r.dead / r.n).toFixed(2),
      (r.saved / r.n).toFixed(2),
      (r.civDead / r.n).toFixed(2),
      (r.calls / r.n).toFixed(2),
    ].join('\t')
  );
}
