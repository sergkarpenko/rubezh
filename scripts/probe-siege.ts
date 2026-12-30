// scripts/probe-siege.ts — probe «Облоги міста» (п40.5, ADR-0277 п. 10): партія бот-гравцем CAMPAIGN_POLICY з інцидентами
// до третьої перемоги, далі «Облога міста» (опції second, third, siege). Поза CI, як probe-betrayal.ts; детерміновано.
//   node scripts/run-ts.mjs scripts/probe-siege.ts -- --seeds 100 --presets легкий,норма,складний [--from 1] [--bot G|J] [--after]
// --after — «Облога» після виграної «Зради» (Т.824, рядок ADR-0375; частки — серед партій, що «Зраду» виграли).
// Вивід — markdown-таблиця (частки — серед партій з третьою перемогою; з --after — див. вище), звіт — docs/reports/p40.5-balance.md.
import type { DifficultyPreset } from '../src/core/campaign';
import { simulateParty } from '../src/core/party-bot';
import type { Party } from '../src/core/save';
import { probePolicy } from './probe-bots';

function arg(name: string, def: string): string {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}
const seeds = Number(arg('seeds', '30'));
const from = Number(arg('from', '1'));
const presets = arg('presets', 'легкий,норма,складний').split(',') as DifficultyPreset[];
const maxDays = Number(arg('days', '400'));
const policy = probePolicy();
const betrayal = process.argv.includes('--after');
const pct = (n: number, d: number): string => (d === 0 ? '—' : ((100 * n) / d).toFixed(1));
const avg = (n: number, d: number): string => (d === 0 ? '—' : (n / d).toFixed(2));
function median(xs: number[]): string {
  if (xs.length === 0) return '—';
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return String(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

console.log(
  `| пресет | партій | ${betrayal ? '«Зраду» виграно' : 'Аватар'} | загроза на вході (мед.) | «Місто втримано», % | поразка, % | банкрутство, % | горизонт, % | «Штурмів району» боїв / виграно / пропущено на партію | штурмів бази / програно на партію | «Останніх оборон» на партію | загроза в кінці (мед.) |`
);
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const preset of presets) {
  let third = 0;
  let win = 0;
  let defeat = 0;
  let bust = 0;
  let horizon = 0;
  const entryThreat: number[] = [];
  const endThreat: number[] = [];
  let storms = 0;
  let stormsWon = 0;
  let stormsMissed = 0;
  let assaults = 0;
  let assaultsLost = 0;
  let stands = 0;
  for (let seed = from; seed < from + seeds; seed++) {
    let last: Readonly<Party> | null = null;
    const r = simulateParty(seed, preset, {
      policy,
      incidents: true,
      second: true,
      third: true,
      betrayal,
      siege: true,
      maxDays,
      onTick: (p) => (last = p),
    });
    if (r.siegeDay === undefined || last === null) continue;
    const p = last as Readonly<Party>;
    third += 1;
    const at = p.geo.log.findIndex((e) => e.type === 'siege_start');
    const entry = p.geo.log[at];
    if (entry?.type === 'siege_start') entryThreat.push(entry.threat);
    for (const e of p.geo.log.slice(at)) {
      if (e.type === 'assault_won') assaults += 1;
      if (e.type === 'assault_lost') {
        assaults += 1;
        assaultsLost += 1;
      }
    }
    endThreat.push(p.campaign.threat);
    if (r.outcome === 'перемога') win += 1;
    else if (r.outcome === 'поразка') defeat += 1;
    else if (r.outcome === 'банкрутство') bust += 1;
    else horizon += 1;
    storms += r.stormsFought;
    stormsWon += r.stormsWon;
    stormsMissed += r.stormsMissed;
    stands += r.lastStandAttempts;
  }
  console.log(
    `| ${preset} | ${seeds} | ${third} | ${median(entryThreat)} | ${pct(win, third)} | ${pct(defeat, third)} | ${pct(bust, third)} | ${pct(horizon, third)} | ${avg(storms, third)} / ${avg(stormsWon, third)} / ${avg(stormsMissed, third)} | ${avg(assaults, third)} / ${avg(assaultsLost, third)} | ${avg(stands, third)} | ${median(endThreat)} |`
  );
}
