// scripts/probe-third.ts — probe третьої мети (п30.10, ADR-0255): партія бот-гравцем CAMPAIGN_POLICY з інцидентами
// проходить першу й другу мету і після перемоги над «Серцем» іде в третю (опції second і third) — три вилазки
// «по той бік» і фінал «джерело Голосу». Поза CI, як probe-second.ts; детерміновано (сіди from..from+N-1).
//   node scripts/run-ts.mjs scripts/probe-third.ts -- --seeds 60 --presets легкий,норма,складний [--from 1] [--story rule] [--bot G|J]
// Вивід — markdown-таблиця: партій з перемогою над «Серцем»; серед них частки третьої перемоги / поразки /
// банкрутства / горизонту, загроза на вході (медіана), медіана діб третьої мети, бої вилазок і фіналу на партію,
// ходи понад ліміт, втрати бійців у третій меті.
import type { DifficultyPreset } from '../src/core/campaign';
import { simulateParty } from '../src/core/party-bot';
import type { StoryBotRule } from '../src/core/story';
import type { Party } from '../src/core/save';
import { probePolicy } from './probe-bots';

function arg(name: string, def: string): string {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}
const seeds = Number(arg('seeds', '30'));
const from = Number(arg('from', '1'));
const story = arg('story', 'rule') as StoryBotRule;
if (!['rule', 'first', 'second', 'third'].includes(story)) throw new Error(`--story ${story}: rule | first | second | third`);
const policy = { ...probePolicy(), story };
const presets = arg('presets', 'легкий,норма,складний').split(',') as DifficultyPreset[];
const maxDays = Number(arg('days', '300'));
const pct = (n: number, d: number): string => (d === 0 ? '—' : ((100 * n) / d).toFixed(1));
const avg = (n: number, d: number): string => (d === 0 ? '—' : (n / d).toFixed(2));
function median(xs: number[]): string {
  if (xs.length === 0) return '—';
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return String(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

console.log(
  '| пресет | партій | «Серце» | загроза на вході (мед.) | третя перемога, % | поразка, % | банкрутство, % | горизонт, % | діб третьої мети (мед.) | вилазок на партію | фіналів на партію | ходів понад ліміт на партію |'
);
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const preset of presets) {
  let second = 0;
  let win = 0;
  let defeat = 0;
  let bust = 0;
  let horizon = 0;
  const entryThreat: number[] = [];
  const days: number[] = [];
  let sorties = 0;
  let finales = 0;
  let over = 0;
  for (let seed = from; seed < from + seeds; seed++) {
    let last: Readonly<Party> | null = null;
    const r = simulateParty(seed, preset, {
      policy,
      incidents: true,
      second: true,
      third: true,
      maxDays,
      onTick: (p) => (last = p),
    });
    if (r.secondVictoryDay === undefined || last === null) continue;
    const p = last as Readonly<Party>;
    second += 1;
    const entry = p.geo.log.find((e) => e.type === 'third_goal');
    if (entry?.type === 'third_goal') entryThreat.push(entry.threat);
    if (r.outcome === 'перемога') {
      win += 1;
      days.push(r.endDay - r.secondVictoryDay);
    } else if (r.outcome === 'поразка') defeat += 1;
    else if (r.outcome === 'банкрутство') bust += 1;
    else horizon += 1;
    sorties += r.sortiesFought;
    finales += r.finaleAttempts;
    over += r.sortiesOver;
  }
  console.log(
    `| ${preset} | ${seeds} | ${second} | ${median(entryThreat)} | ${pct(win, second)} | ${pct(defeat, second)} | ${pct(bust, second)} | ${pct(horizon, second)} | ${median(days)} | ${avg(sorties, second)} | ${avg(finales, second)} | ${avg(over, second)} |`
  );
}
