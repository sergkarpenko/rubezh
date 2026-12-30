// scripts/probe-second.ts — probe другої мети (п27.4, ADR-0223): партія бот-гравцем CAMPAIGN_POLICY з інцидентами
// після перемоги над Брамою йде в другу мету (опція second) — печаті районів і «Серце Розриву». Варіанти правил на
// п27.4 міряла копія з правкою чисел (темп загрози, склад «Серця» — ADR-0223, «Альтернативи»). Поза CI, як
// probe-variants.ts; детерміновано (сіди 1..N); частки другої мети на п27.8 (ADR-0220 п. 18) — цим скриптом.
//   node scripts/run-ts.mjs scripts/probe-second.ts -- --seeds 40 --presets легкий,норма,складний
// п30.6 (ADR-0251): `--story rule|first|second|third` — правило бота на картках з вибором (розвилки, доктрина,
// покровитель, угоди), `--from N` — перший сід (два процеси на різних діапазонах); стовпчик «перша мета, %» — частка
// перемог над Брамою серед усіх партій; рядок під таблицею — лічильник рішень бота.
// Т.824 (ADR-0375 п. 7): `--bot G|J` — бот із «Громом» (типово) чи з «Гейзером» у штурмовика (scripts/probe-bots.ts).
// Вивід — markdown-таблиця: партій з першою перемогою, загроза й райони, що вийшли, на вході; частки «Серце» /
// поразка / банкрутство / горизонт серед них; медіана діб другої мети; печаті, бої «Серця».
import type { DifficultyPreset } from '../src/core/campaign';
import { simulateParty } from '../src/core/party-bot';
import type { StoryBotRule } from '../src/core/story';
import { REGION_IDS } from '../src/core/regions';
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
const maxDays = Number(arg('days', '240'));
const pct = (n: number, d: number): string => (d === 0 ? '—' : ((100 * n) / d).toFixed(1));
function median(xs: number[]): string {
  if (xs.length === 0) return '—';
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return String(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

console.log(
  '| пресет | партій | Брама | загроза на вході (мед.) | вийшло районів на вході (сер.) | «Серце», % | поразка, % | банкрутство, % | горизонт, % | діб другої мети (мед., «Серце») | печатей (сер.) | програних печатей (сер.) | боїв «Серця» (сер.) | вийшло районів наприкінці (сер.) | перша мета, % |'
);
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
const notes: string[] = [];
let counts = new Map<string, number>();
// п30.6 (ADR-0251): лічильник рішень бота — доктрина, покровитель, союзники, угоди (прийнято / карток)
function tally(p: Readonly<Party>): void {
  const add = (k: string): void => void counts.set(k, (counts.get(k) ?? 0) + 1);
  for (const e of p.geo.log) {
    if (e.type !== 'story_choice') continue;
    if (e.doctrine !== undefined) add('доктрина ' + e.doctrine);
    if (e.ally !== undefined) add('союзник ' + e.ally);
    if (e.card.startsWith('deal-')) add(e.option === 0 ? 'угода прийнята' : 'угода відхилена');
  }
  for (const id of REGION_IDS) if (p.campaign.regions[id].patron) add('покровитель ' + id);
}
for (const preset of presets) {
  counts = new Map();
  let first = 0;
  let heart = 0;
  let defeat = 0;
  let bust = 0;
  let horizon = 0;
  const entryThreat: number[] = [];
  let outAtEntry = 0;
  let outAtEnd = 0;
  const days: number[] = [];
  let seals = 0;
  let sealsLost = 0;
  let hearts = 0;
  for (let seed = from; seed < from + seeds; seed++) {
    let last: Readonly<Party> | null = null;
    const r = simulateParty(seed, preset, { policy, incidents: true, second: true, maxDays, onTick: (p) => (last = p) });
    if (last !== null) tally(last as Readonly<Party>);
    if (r.firstVictoryDay === undefined || last === null) continue;
    const p = last as Readonly<Party>;
    first += 1;
    const entry = p.geo.log.find((e) => e.type === 'second_goal');
    if (entry?.type === 'second_goal') entryThreat.push(entry.threat);
    const entryIdx = p.geo.log.findIndex((e) => e.type === 'second_goal');
    const outBefore = new Set(p.geo.log.slice(0, entryIdx).flatMap((e) => (e.type === 'region_out' ? [e.region] : [])));
    outAtEntry += outBefore.size;
    outAtEnd += REGION_IDS.filter((id) => p.campaign.regions[id].out).length;
    seals += p.campaign.second?.sealed.length ?? 0;
    for (const e of p.geo.log) {
      if (e.type === 'seal_lost') sealsLost += 1;
      if (e.type === 'heart_lost' || e.type === 'campaign_victory2') hearts += 1;
    }
    if (r.outcome === 'перемога') {
      heart += 1;
      days.push(r.endDay - r.firstVictoryDay);
    } else if (r.outcome === 'поразка') defeat += 1;
    else if (r.outcome === 'банкрутство') bust += 1;
    else horizon += 1;
  }
  const avg = (n: number): string => (first === 0 ? '—' : (n / first).toFixed(2));
  console.log(
    `| ${preset} | ${seeds} | ${first} | ${median(entryThreat)} | ${avg(outAtEntry)} | ${pct(heart, first)} | ${pct(defeat, first)} | ${pct(bust, first)} | ${pct(horizon, first)} | ${median(days)} | ${avg(seals)} | ${avg(sealsLost)} | ${avg(hearts)} | ${avg(outAtEnd)} | ${pct(first, seeds)} |`
  );
  notes.push(`${preset} (--story ${story}, сіди ${from}–${from + seeds - 1}): ` + [...counts].map(([k, n]) => `${k} ${n}`).join(', '));
}
for (const n of notes) console.log('\n- ' + n);
