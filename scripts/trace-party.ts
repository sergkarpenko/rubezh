// scripts/trace-party.ts — трасування партій бот-гравця (Т.20): чому партія
// закінчується банкрутством. Повторює цикл simulateParty (src/core/party-bot.ts)
// тими самими кроками бота і пише, з якими грошима і яким загоном запущено
// кожну місію та в якому стані настало банкрутство. Ядро не змінюється;
// `--verify` звіряє кожну партію із simulateParty (результат, тіки, число місій і спроб фіналу).
// Поза CI, як sim-p11.8.ts:
//   node scripts/run-ts.mjs scripts/trace-party.ts -- --policy science --seeds 480
//   … --policy campaign --days 60  — політика кампанії (п18.6, CAMPAIGN_POLICY); горизонт — діб (типово 30)
//   … --variant guard+repairfix    — варіанти політики бота (константи гри ті самі)
//   … --no-bankrupt                — грати далі після банкрутства (контрфакт)
//   … --out dist/trace.json        — записи партій у файл
// Варіанти: nomissions — місії не запускаються; guard — останній боєготовий
// загін іде в бій лише з грошима на найм; repairfix — без боєготових ремонт
// перехоплювача не оплачується. З Т.22 (ADR-0089) guard і repairfix — поведінка
// самого бота: ці два варіанти дають той самий результат, що й base.
// Probe констант гри — у копії репозиторію (патерн П10.4). Детермінізм
// (ADR-0003): сіди 1..N. Зведення для звіту — docs/reports/t20-bankruptcies.md.

import { baseTick, sensorRadar } from '../src/core/base';
import { writeFileSync } from 'node:fs';
import { advanceTime, geoDay } from '../src/core/geo';
import { economyTick, hirePrice } from '../src/core/economy';
import { hospitalTick, isBankrupt, readySoldiers } from '../src/core/squad';
import { FIGHTER_MAX_HP, interceptTick, repairTick } from '../src/core/intercept';
import { totalTrust } from '../src/core/regions';
import { allowancePct, campaignTick, salaryPct, type DifficultyPreset } from '../src/core/campaign';
import { createParty } from '../src/core/save';
import { radarRange, researchTick } from '../src/core/research';
import { workshopTick } from '../src/core/workshop';
import {
  DEFAULT_PARTY_POLICY,
  SCIENCE_POLICY,
  CAMPAIGN_POLICY,
  TICKS_PER_DAY,
  partyBotGateStep,
  partyBotHireStep,
  partyBotAirBattle,
  partyBotInterceptStep,
  partyBotMissionStep,
  partyBotScienceStep,
  simulateParty,
  partyBotAssaultStep,
} from '../src/core/party-bot';
function arg(flag: string, def: string): string {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
// п18.3 (ADR-0155): VICTORY_DAY прибрано — горизонт виміру типово 30 діб, як у звітах фаз 8–17;
// партія кампанії до Брами — ≈ 38–39 діб (p19.6-balance.md), тож для неї — `--days 60` і більше (Т.210).
const HORIZON_DAYS = Math.max(1, Number(arg('--days', '30')) || 30);
const policyName = arg('--policy', 'science');
const preset = arg('--preset', 'норма') as DifficultyPreset;
const seedCount = Math.max(1, Number(arg('--seeds', '120')) || 120);
const variant = arg('--variant', 'base');
const out = arg('--out', '');
const verify = process.argv.includes('--verify');
const noBankrupt = process.argv.includes('--no-bankrupt');
const flags = new Set(variant.split('+'));
const POLICIES = { default: DEFAULT_PARTY_POLICY, science: SCIENCE_POLICY, campaign: CAMPAIGN_POLICY } as const;
if (!(policyName in POLICIES)) throw new Error(`Невідома політика: ${policyName} (default, science, campaign)`);
const policy = POLICIES[policyName as keyof typeof POLICIES];

interface MissionRec {
  tick: number;
  moneyBefore: number;
  readyBefore: number;
  won: boolean;
  lost: number;
  readyAfter: number;
  moneyAfter: number;
}
interface Bust {
  tick: number;
  day: number;
  money: number;
  alive: number;
  afterRepair: boolean; // боєготових не було, гроші на найм були — їх забрав ремонт
  afterAssault: boolean; // п18.4: у тік банкрутства був штурм бази (програний забирає 30 % кредитів)
  afterGate: boolean; // Т.210 (аудит PR #526): у тік банкрутства був бій фіналу «Брама Розриву»
  spent48: { hire: number; science: number; salary: number; repair: number; assault: number }; // витрати за останню добу
  recoverTicks?: number; // --no-bankrupt: через скільки тіків умова банкрутства зникла
  wonAfter: number; // --no-bankrupt: виграно місій після банкрутства
}
interface Rec {
  seed: number;
  won: boolean;
  missions: MissionRec[]; // до банкрутства включно
  moneyByDay: number[];
  aliveByDay: number[];
  endMoney: number;
  bust?: Bust;
  endTick?: number; // п18.3: тік кінця партії (поразка за загрозою)
  gateAttempts: number; // Т.210: спроби фіналу «Брама Розриву» (partyBotGateStep, як simulateParty)
}

function run(seed: number): Rec {
  const party = createParty(seed, preset);
  const rec: Rec = { seed, won: false, missions: [], moneyByDay: [], aliveByDay: [], endMoney: 0, gateAttempts: 0 };
  const spent: Bust['spent48'][] = [];
  const hire = hirePrice(preset);
  let lastDay = geoDay(party.geo);
  let prevReady = readySoldiers(party.roster).length;
  for (let t = 0; t < HORIZON_DAYS * TICKS_PER_DAY; t++) {
    const f = party.intercept.fighters[0];
    const wouldRepair = f.status === 'на базі' && f.hp < FIGHTER_MAX_HP && !f.repairTicksLeft;
    const m0 = party.econ.money;
    if (!(flags.has('repairfix') && wouldRepair && prevReady === 0)) partyBotInterceptStep(party, policy.intercept);
    const m1 = party.econ.money;
    interceptTick(party.intercept, party.geo);
    partyBotAirBattle(party, policy.intercept); // п19.6: як simulateParty
    repairTick(party.intercept, party.geo);
    advanceTime(party.geo, 1, sensorRadar(radarRange(party.research), party.base)); // п25.2: «Радарна» — як simulateParty
    economyTick(party.econ, party.geo, preset, totalTrust(party.campaign.regions), allowancePct(party.campaign)); // п19.2, п30.2
    const m2 = party.econ.money;
    researchTick(party.research, party.econ, party.geo, preset, salaryPct(party.campaign));
    const m3 = party.econ.money;
    workshopTick(party.workshop, party.intercept, party.geo, party.base);
    baseTick(party.base, party.research, party.roster, preset); // п25.2 (ADR-0208): будівництво — як simulateParty
    hospitalTick(party.roster);
    campaignTick({ geo: party.geo, roster: party.roster, econ: party.econ }, party.campaign); // п18.3: загроза до місії — як кінець partyTick (main.ts)
    const assault = partyBotAssaultStep(party, policy); // п18.4 (ADR-0156): штурм бази — як simulateParty
    const mA = party.econ.money; // аудит PR #515: утрата 30 % кредитів — окремо від найму
    partyBotHireStep(party, policy);
    const m4 = party.econ.money;
    partyBotScienceStep(party, policy); // разом із купівлею перехоплювача (partyBotFleetStep, п19.6)
    const m5 = party.econ.money;
    const gate = partyBotGateStep(party, policy); // Т.210: фінал перед місією — як simulateParty
    if (gate.fought) rec.gateAttempts += 1;
    spent.push({ repair: Math.max(0, m0 - m1), salary: m2 - m3, assault: m3 - mA, hire: mA - m4, science: m4 - m5 });
    const readyBefore = readySoldiers(party.roster).length;
    const skip = flags.has('nomissions') || (flags.has('guard') && readyBefore === 3 && m5 < hire);
    const ms = skip ? { launched: false, outcome: null, lost: 0 } : partyBotMissionStep(party, policy);
    const ready = readySoldiers(party.roster).length;
    if (ms.launched) {
      const m: MissionRec = {
        tick: t,
        moneyBefore: m5,
        readyBefore,
        won: ms.outcome === 'перемога',
        lost: ms.lost,
        readyAfter: ready,
        moneyAfter: party.econ.money,
      };
      if (!rec.bust) rec.missions.push(m);
      else if (m.won) rec.bust.wonAfter += 1;
    }
    const day = geoDay(party.geo);
    if (day !== lastDay && !rec.bust) {
      rec.moneyByDay.push(party.econ.money);
      rec.aliveByDay.push(party.roster.soldiers.length);
    }
    lastDay = day;
    const bankrupt = isBankrupt(party.econ, party.roster, preset);
    if (bankrupt && !rec.bust) {
      const spent48 = { hire: 0, science: 0, salary: 0, repair: 0, assault: 0 };
      for (const s of spent.slice(-TICKS_PER_DAY)) for (const k of Object.keys(s) as (keyof typeof s)[]) spent48[k] += s[k];
      rec.bust = {
        tick: t,
        day,
        money: party.econ.money,
        alive: party.roster.soldiers.length,
        afterRepair: !ms.launched && !assault.fought && !gate.fought,
        afterAssault: assault.fought,
        afterGate: gate.fought,
        spent48,
        wonAfter: 0,
      };
      if (!noBankrupt) break;
    } else if (!bankrupt && rec.bust && rec.bust.recoverTicks === undefined) {
      rec.bust.recoverTicks = t - rec.bust.tick;
    }
    prevReady = ready;
    campaignTick({ geo: party.geo, roster: party.roster, econ: party.econ }, party.campaign);
    if (party.campaign.status !== 'триває') {
      rec.won = !rec.bust && party.campaign.status === 'перемога';
      rec.endTick = t + 1;
      break;
    }
  }
  rec.endMoney = party.econ.money;
  return rec;
}

const recs: Rec[] = [];
let mismatch = 0;
for (let seed = 1; seed <= seedCount; seed++) {
  const r = run(seed);
  recs.push(r);
  if (!verify) continue;
  const ref = simulateParty(seed, preset, { policy, maxDays: HORIZON_DAYS });
  const ticks = r.bust ? r.bust.tick + 1 : (r.endTick ?? HORIZON_DAYS * TICKS_PER_DAY);
  if (
    (ref.outcome === 'перемога') !== r.won ||
    ref.ticks !== ticks ||
    ref.missionsLaunched !== r.missions.length ||
    ref.gateAttempts !== r.gateAttempts
  ) {
    mismatch += 1;
    console.log(`розбіжність із simulateParty: сід ${seed}`);
  }
}

// Порожній набір (немає перемог, банкрутств) — «—», а не NaN (кандидат 182 (б), Т.210).
const median = (a: number[]): number | string => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : '—');
const pct = (n: number, d: number): string => (d ? ((100 * n) / d).toFixed(1) : '—');
const busts = recs.flatMap((r) => (r.bust ? [r.bust] : []));
const missions = recs.flatMap((r) => r.missions);
const lastSquad = missions.filter((m) => m.readyBefore === 3);
const fatal = missions.filter((m) => !m.won && m.readyAfter === 0 && m.moneyAfter < hirePrice(preset));
const days = recs.reduce(
  (a, r) => a + (r.bust ? r.bust.tick / TICKS_PER_DAY : r.endTick !== undefined ? r.endTick / TICKS_PER_DAY : HORIZON_DAYS),
  0
);
const defeats = recs.filter((r) => r.endTick !== undefined && !r.won).length; // п18.3: поразки за загрозою
const wins = recs.filter((r) => r.won);

console.log(
  `# ${policyName} / ${preset} / ${variant}${noBankrupt ? ' / гра після банкрутства' : ''}, сідів ${recs.length}, діб ${HORIZON_DAYS}, поразок за загрозою ${defeats}`
);
if (verify) console.log(`звірка із simulateParty: розбіжностей ${mismatch}`);
console.log(
  `виграних партій: ${wins.length} (${pct(wins.length, recs.length)} %); банкрутств: ${busts.length}; спроб фіналу на партію: ${(recs.reduce((a, r) => a + r.gateAttempts, 0) / recs.length).toFixed(1)}`
);
console.log(`місій на партію: ${(missions.length / recs.length).toFixed(1)}; на прожиту добу: ${(missions.length / days).toFixed(2)}`);
console.log(
  `програно місій: ${pct(missions.filter((m) => !m.won).length, missions.length)} %; із них загинув увесь загін: ${pct(missions.filter((m) => !m.won && m.lost === 3).length, missions.filter((m) => !m.won).length)} %`
);
console.log(
  `місій останнім боєготовим загоном: ${pct(lastSquad.length, missions.length)} %; із них із грошима менше ціни найму: ${pct(lastSquad.filter((m) => m.moneyBefore < hirePrice(preset)).length, lastSquad.length)} %`
);
console.log(
  `фатальних місій на 100 запущених: ${pct(fatal.length, missions.length)}; медіана грошей перед місією: ${median(missions.map((m) => m.moneyBefore))}`
);
console.log(
  `виграно місій на партію: ${(missions.filter((m) => m.won).length / recs.length).toFixed(1)}; гроші переможців наприкінці партії, медіана: ${median(wins.map((r) => r.endMoney))}`
);
if (busts.length) {
  const s = (k: keyof Bust['spent48']): string => (busts.reduce((a, b) => a + b.spent48[k], 0) / busts.length).toFixed(0);
  console.log(
    `банкрутства: після програної місії ${busts.filter((b) => !b.afterRepair && !b.afterAssault && !b.afterGate).length}, після оплати ремонту ${busts.filter((b) => b.afterRepair).length}, після штурму бази ${busts.filter((b) => b.afterAssault).length}, після фіналу ${busts.filter((b) => b.afterGate).length}`
  );
  console.log(
    `  гроші в мить банкрутства: ${Math.min(...busts.map((b) => b.money))}–${Math.max(...busts.map((b) => b.money))}, медіана ${median(busts.map((b) => b.money))}; живих у ростері 0: ${busts.filter((b) => b.alive === 0).length}`
  );
  console.log(
    `  доба: медіана ${median(busts.map((b) => b.day))}; витрати за останню добу, середнє: найм ${s('hire')}, наука і цех ${s('science')}, зарплата ${s('salary')}, ремонт ${s('repair')}`
  );
  if (noBankrupt) {
    const rec48 = busts.filter((b) => b.recoverTicks !== undefined && b.recoverTicks <= TICKS_PER_DAY).length;
    console.log(
      `  гра далі: умова банкрутства зникла за добу — ${rec48}; виграно ще хоч одну місію — ${busts.filter((b) => b.wonAfter > 0).length}; гроші наприкінці партії, медіана ${median(recs.filter((r) => r.bust).map((r) => r.endMoney))}`
    );
  }
}
console.log('медіани наприкінці доби серед партій, що дожили: доба — гроші / живих у ростері');
console.log(
  // доби — до останньої завершеної за горизонтом (Т.210, аудит PR #526: з `--days 60` обривались на 29-й)
  [
    ...new Set([
      1,
      3,
      5,
      10,
      15,
      20,
      25,
      ...Array.from({ length: Math.floor(HORIZON_DAYS / 10) }, (_, i) => 10 * (i + 3)),
      HORIZON_DAYS - 1,
    ]),
  ]
    .filter((d) => d >= 1 && d < HORIZON_DAYS)
    .sort((a, b) => a - b)
    .map(
      (d) =>
        `${d} — ${median(recs.filter((r) => r.moneyByDay.length >= d).map((r) => r.moneyByDay[d - 1]))} / ${median(recs.filter((r) => r.aliveByDay.length >= d).map((r) => r.aliveByDay[d - 1]))}`
    )
    .join('; ')
);
if (out) writeFileSync(out, JSON.stringify(recs));
