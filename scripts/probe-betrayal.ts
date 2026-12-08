// scripts/probe-betrayal.ts — probe «Зради в місті» (п36.9, ADR-0270 п. 10): партія бот-гравцем CAMPAIGN_POLICY з
// інцидентами проходить першу, другу й третю мету і після перемоги над Аватаром іде в «Зраду в місті» (опції second,
// third і betrayal): «Обряди», сліди, звинувачення (правило бота — «Чекати слідів»), фінал «Зірвати ритуал».
// Поза CI, як probe-third.ts; детерміновано (сіди from..from+N-1).
//   node scripts/run-ts.mjs scripts/probe-betrayal.ts -- --seeds 60 --presets легкий,норма,складний [--from 1]
// Вивід — markdown-таблиця: партій з третьою перемогою; серед них частки четвертої перемоги / поразки / банкрутства /
// горизонту, загроза на вході (медіана), медіана діб «Зради», «Обрядів» (бої / виграні / пропущені) і фіналів на партію.
import type { DifficultyPreset } from '../src/core/campaign';
import { CAMPAIGN_POLICY, simulateParty } from '../src/core/party-bot';
import type { Party } from '../src/core/save';

function arg(name: string, def: string): string {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}
const seeds = Number(arg('seeds', '30'));
const from = Number(arg('from', '1'));
const presets = arg('presets', 'легкий,норма,складний').split(',') as DifficultyPreset[];
const maxDays = Number(arg('days', '400'));
const pct = (n: number, d: number): string => (d === 0 ? '—' : ((100 * n) / d).toFixed(1));
const avg = (n: number, d: number): string => (d === 0 ? '—' : (n / d).toFixed(2));
function median(xs: number[]): string {
  if (xs.length === 0) return '—';
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return String(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

console.log(
  '| пресет | партій | Аватар | загроза на вході (мед.) | «Зраду викрито», % | поразка, % | банкрутство, % | горизонт, % | діб «Зради» (мед.) | «Обрядів» боїв / виграно / пропущено на партію | фіналів на партію | загроза в кінці (мед.) |'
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
  const days: number[] = [];
  let rites = 0;
  let ritesWon = 0;
  let ritesMissed = 0;
  let finales = 0;
  for (let seed = from; seed < from + seeds; seed++) {
    let last: Readonly<Party> | null = null;
    const r = simulateParty(seed, preset, {
      policy: CAMPAIGN_POLICY,
      incidents: true,
      second: true,
      third: true,
      betrayal: true,
      maxDays,
      onTick: (p) => (last = p),
    });
    if (r.thirdVictoryDay === undefined || last === null) continue;
    const p = last as Readonly<Party>;
    third += 1;
    const entry = p.geo.log.find((e) => e.type === 'betrayal_start');
    if (entry?.type === 'betrayal_start') entryThreat.push(entry.threat);
    endThreat.push(p.campaign.threat);
    if (r.outcome === 'перемога') {
      win += 1;
      days.push(r.endDay - r.thirdVictoryDay);
    } else if (r.outcome === 'поразка') defeat += 1;
    else if (r.outcome === 'банкрутство') bust += 1;
    else horizon += 1;
    rites += r.ritesFought;
    ritesWon += r.ritesWon;
    ritesMissed += r.ritesMissed;
    finales += r.ritualAttempts;
  }
  console.log(
    `| ${preset} | ${seeds} | ${third} | ${median(entryThreat)} | ${pct(win, third)} | ${pct(defeat, third)} | ${pct(bust, third)} | ${pct(horizon, third)} | ${median(days)} | ${avg(rites, third)} / ${avg(ritesWon, third)} / ${avg(ritesMissed, third)} | ${avg(finales, third)} | ${median(endThreat)} |`
  );
}
