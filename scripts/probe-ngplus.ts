// scripts/probe-ngplus.ts — probe режимів після кампанії (п33.6, ADR-0265 п. 8): партія бот-гравцем CAMPAIGN_POLICY
// з інцидентами проходить три мети; після третьої перемоги — «Нова гра+» (createNewGamePlus, щаблі до --tier) і,
// з --hold, «Тримати місто» (enterHoldCity) з тієї самої перемоги. Поза CI, як probe-third.ts; детерміновано.
//   node scripts/run-ts.mjs scripts/probe-ngplus.ts -- --seeds 120 --presets норма [--from 1] [--tier 1] [--hold] [--hold-days 200]
//     [--dump <тека>] [--load <тека>] [--bot G|J]
// --dump пише партії третьої перемоги (serializeParty, <пресет>-<сід>.json, бота J — <пресет>-<сід>-J.json), --load бере їх замість кампанії — щоб
// порівнювати числа щабля на тих самих ветеранах без повторного прогону кампанії (рядок «кампанія» — з файлів).
// Вивід — markdown-таблиця: партій з третьою перемогою; для кожного щабля — партій, перемога / поразка / банкрутство /
// горизонт, медіана діб до перемоги; з --hold — медіана й мінімум діб «Тримати місто» і частка горизонту.
import type { DifficultyPreset } from '../src/core/campaign';
import { heldDays } from '../src/core/campaign';
import { geoDay } from '../src/core/geo';
import { createNewGamePlus } from '../src/core/new-game-plus';
import { simulateParty } from '../src/core/party-bot';
import { deserializeParty, serializeParty, type Party } from '../src/core/save';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { enterHoldCity } from '../src/core/third-goal';
import { probePolicy } from './probe-bots';

function arg(name: string, def: string): string {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}
const seeds = Number(arg('seeds', '30'));
const from = Number(arg('from', '1'));
const tierMax = Number(arg('tier', '1'));
const hold = process.argv.includes('--hold');
const holdDays = Number(arg('hold-days', '200'));
const presets = arg('presets', 'норма').split(',') as DifficultyPreset[];
const maxDays = Number(arg('days', '300'));
const dump = arg('dump', '');
const load = arg('load', '');
if (dump) mkdirSync(dump, { recursive: true });
const policy = { ...probePolicy(), story: 'rule' as const };
const bot = arg('bot', 'G') === 'G' ? '' : '-' + arg('bot', 'G'); // партії двох ботів у спільній теці — різні файли
const pct = (n: number, d: number): string => (d === 0 ? '—' : ((100 * n) / d).toFixed(1));
function median(xs: number[]): string {
  if (xs.length === 0) return '—';
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return String(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}
const won3 = (p: Party): boolean => p.campaign.status === 'перемога' && p.campaign.third?.victoryDay !== undefined;

// Партія до кінця трьох мет; повертає партію (симуляція змінює start або нову).
let lastOutcome = '';
function play(seed: number, preset: DifficultyPreset, start?: Party, days = maxDays): Party {
  let last: Party | null = start ?? null;
  lastOutcome = simulateParty(seed, preset, {
    policy,
    incidents: true,
    second: true,
    third: true,
    maxDays: days,
    start,
    onTick: (p) => (last = p as Party),
  }).outcome;
  if (last === null) throw new Error('немає тіку');
  return last;
}

console.log('| пресет | щабель | партій | перемога, % | поразка, % | банкрутство, % | горизонт, % | діб до перемоги (мед.) |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
const holdRows: string[] = [];
for (const preset of presets) {
  const rows = Array.from({ length: tierMax + 1 }, () => ({ n: 0, win: 0, defeat: 0, bust: 0, horizon: 0, days: [] as number[] }));
  const held: number[] = [];
  let holdHorizon = 0;
  for (let seed = from; seed < from + seeds; seed++) {
    const file = (dir: string): string => `${dir}/${preset}-${seed}${bot}.json`;
    let p: Party;
    if (load) {
      if (!existsSync(file(load))) continue; // без третьої перемоги файлу немає
      p = deserializeParty(readFileSync(file(load), 'utf8'));
      lastOutcome = 'перемога';
    } else p = play(seed, preset);
    if (dump && won3(p)) writeFileSync(file(dump), serializeParty(p));
    for (let tier = 0; tier <= tierMax; tier++) {
      const r = rows[tier];
      r.n += 1;
      const st = p.campaign.status;
      if (won3(p)) {
        r.win += 1;
        r.days.push(geoDay(p.geo));
      } else if (st === 'поразка') r.defeat += 1;
      else if (lastOutcome === 'банкрутство') r.bust += 1;
      else r.horizon += 1;
      if (!won3(p)) break;
      const next = tier < tierMax ? createNewGamePlus(p) : null;
      if (tier === 0 && hold) {
        enterHoldCity(p);
        const h = play(p.seed, preset, p, holdDays);
        held.push(heldDays(h.campaign, geoDay(h.geo)));
        if (h.campaign.status === 'триває') holdHorizon += 1;
      }
      if (next === null) break;
      p = play(next.seed, preset, next);
    }
  }
  rows.forEach((r, tier) =>
    console.log(
      `| ${preset} | ${tier === 0 ? 'кампанія' : 'НГ+' + tier} | ${r.n} | ${pct(r.win, r.n)} | ${pct(r.defeat, r.n)} | ${pct(r.bust, r.n)} | ${pct(r.horizon, r.n)} | ${median(r.days)} |`
    )
  );
  if (hold)
    holdRows.push(
      `| ${preset} | ${held.length} | ${median(held)} | ${held.length ? Math.min(...held) : '—'} | ${held.length ? Math.max(...held) : '—'} | ${pct(holdHorizon, held.length)} |`
    );
}
if (hold) {
  console.log('\n| пресет | «Тримати місто» | протримались діб (мед.) | мін. | макс. | горизонт ' + holdDays + ' діб, % |');
  console.log('| --- | --- | --- | --- | --- | --- |');
  for (const r of holdRows) console.log(r);
}
