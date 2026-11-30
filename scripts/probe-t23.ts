// scripts/probe-t23.ts — probe політик науки бот-гравця (Т.23): чи окуповується
// наука за розумнішої політики, ніж чинна SCIENCE_POLICY. Константи й правила
// гри ті самі; ядро не змінюється. Повторює цикл simulateParty
// (src/core/party-bot.ts) тими самими кроками бота, але політику на кожен тік
// будує за станом партії. `--verify` звіряє варіанти `none`, `sci2` і `campaign` із
// simulateParty (результат, тіки, місії, спроби фіналу, гроші за добами).
// Поза CI, як sim-p11.8.ts і trace-party.ts:
//   node scripts/run-ts.mjs scripts/probe-t23.ts -- --variants sci3,sci1,rh --presets норма --seeds 480 --out dist/t23.csv
//   … --variants campaign --days 60 --verify — політика кампанії; горизонт — діб (типово 30; Брама — ≈ 38–39-та доба)
// Варіант — частини через «+»:
//   none    — без науки (DEFAULT_PARTY_POLICY);
//   campaign — основа CAMPAIGN_POLICY (п18.6–п19.6: ключові протоколи, заряд, дозор, фінал, другий
//             перехоплювач) замість SCIENCE_POLICY; решта частин міняє її так само (Т.210);
//   sciN    — штат техномантів не більше N (чинна політика після Т.28 — sci2: лише протокол
//             броні, потім звільнити; до Т.28 — sci3 з усіма протоколами без звільнення);
//   afterN  — наука починається після N-ї завершеної доби, до того — політика без науки;
//   resN    — резерв грошей для витрат на науку N кредитів (чинний — 50, спільний із наймом);
//   rh, rh2 — резерв для науки = ціна найму оперативника (×2) за пресетом;
//   p:a.b.c — протоколи лише ці й у цьому порядку (цех — ті самі предмети в тому ж порядку);
//   fire    — щойно всі протоколи політики завершено, усіх техномантів звільнено (після Т.28 —
//             типово ввімкнено); nofire — не звільняти;
//   done:a.b — ці протоколи завершено від першого тіку без техномантів і витрат (стан партії
//             задає скрипт); предмети бот замовляє в цеху за гроші;
//   gift    — верхня межа користі: склад повний (99 кожного предмета) від першого тіку,
//             без техномантів, протоколів і витрат; бот лише екіпірує (стан партії задає
//             скрипт); gift+afterN — склад наповнюється після N-ї доби;
//   g:<предмет> — те саме для одного предмета (medkit, grenade, optics, armor, gun-module).
// Т.25 — probe констант (ядро не змінюється; зарплату міряють у копії репозиторію з sed):
//   c:<предмет>=N — ціна предмета в цеху N кредитів (на час варіанта міняє запис каталогу в пам'яті);
//   keep    — броня й око загиблого повертаються на склад (після Т.28 це правило ядра,
//             ADR-0091: частина нічого не міняє);
//   eqN     — бот замовляє й екіпірує предмети лише для перших N боєготових (eq3 — загін місії);
//             eq99 повторює чинну політику іншим кодом — звірка цього варіанта.
// Т.27 — вхід у науку (ціну найму техноманта міряють у копії репозиторію з sed):
//   pc:<протокол>=N — ціна протоколу N кредитів; pp:<протокол>=N — очки протоколу N
//             (обидві — запис каталогу в пам'яті на час варіанта).
// Лічильники Т.27 у CSV: blockedTicks — тіки, коли ціль і повний загін є, а місію не пускає
// запобіжник останнього загону (ADR-0089); noSquadTicks — ціль є, боєготових менше загону;
// missionsFirstHalf — місії за перші 15 діб.
// Детермінізм (ADR-0003): сіди 1..N. Зведення — docs/reports/t23-science-policies.md.

import { baseTick, sensorRadar } from '../src/core/base';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { advanceTime, geoDay, missionTargets } from '../src/core/geo';
import { economyTick, hirePrice } from '../src/core/economy';
import { hospitalTick, isBankrupt, missionRisksBankruptcy, readySoldiers } from '../src/core/squad';
import { interceptTick, repairTick } from '../src/core/intercept';
import { totalTrust } from '../src/core/regions';
import { sciencePrice, campaignScore, campaignTick, type DifficultyPreset } from '../src/core/campaign';
import { createParty } from '../src/core/save';
import { PROJECT_CATALOG, fireScientist, radarRange, researchTick, type ProjectId } from '../src/core/research';
import {
  ITEM_IDS,
  SoldierItemIdOf,
  WORKSHOP_CATALOG,
  equipItem,
  installGunModule,
  itemUnlocked,
  orderItem,
  workshopTick,
  type ItemId,
} from '../src/core/workshop';
import {
  DEFAULT_PARTY_POLICY,
  MISSION_SQUAD_SIZE,
  botSquadSize,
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
  type BotItemId,
  type PartyBotPolicy,
  partyBotAssaultStep,
} from '../src/core/party-bot';
function arg(flag: string, def: string): string {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
// п18.3 (ADR-0155): VICTORY_DAY прибрано — горизонт виміру типово 30 діб, як у звітах фаз 8–17 (Т.210: `--days`).
const HORIZON_DAYS = Math.max(1, Number(arg('--days', '30')) || 30);
const variants = arg('--variants', 'none,sci3').split(',');
const presets = arg('--presets', 'норма').split(',') as DifficultyPreset[];
const seedCount = Math.max(1, Number(arg('--seeds', '120')) || 120);
const out = arg('--out', '');
const verify = process.argv.includes('--verify');

interface Variant {
  science: boolean;
  base: PartyBotPolicy; // Т.210: SCIENCE_POLICY або CAMPAIGN_POLICY (частина `campaign`)
  gift: ItemId[]; // предмети, які скрипт кладе на склад без витрат
  scientists: number;
  projects: ProjectId[] | null; // null — порядок SCIENCE_POLICY
  fire: boolean;
  done: ProjectId[]; // протоколи, завершені від початку без витрат
  afterDay: number; // наука — після стількох завершених діб
  reserve: (preset: DifficultyPreset) => number | null; // null — резерв політики (спільний із наймом)
  costs: Partial<Record<ItemId, number>>; // Т.25: ціни предметів на час варіанта
  keep: boolean; // Т.25: броня й око загиблого повертаються на склад
  equipFirst: number; // Т.25: замовляти й екіпірувати для перших N боєготових; 0 — крок бота
  projectCosts: Partial<Record<ProjectId, number>>; // Т.27: ціни протоколів на час варіанта
  projectPoints: Partial<Record<ProjectId, number>>; // Т.27: очки протоколів на час варіанта
}

function parseVariant(name: string): Variant {
  const base = name.split('+').includes('campaign') ? CAMPAIGN_POLICY : SCIENCE_POLICY;
  const v: Variant = {
    science: true,
    base,
    gift: [],
    projects: null,
    fire: base.fireScientistsWhenDone,
    done: [],
    scientists: base.scientistsUpTo,
    afterDay: 0,
    reserve: () => null,
    costs: {},
    keep: false,
    equipFirst: 0,
    projectCosts: {},
    projectPoints: {},
  };
  for (const part of name.split('+')) {
    const num = Number(part.replace(/^[a-z]+/, ''));
    if (part === 'none') v.science = false;
    else if (part === 'campaign')
      continue; // основа політики — вище
    else if (part === 'gift')
      v.gift = [...ITEM_IDS]; // п18.2: п'ять чинних предметів, як до кроку
    else if (part.startsWith('p:')) v.projects = part.slice(2).split('.') as ProjectId[];
    else if (part === 'fire') v.fire = true;
    else if (part === 'nofire') v.fire = false;
    else if (part.startsWith('done:')) v.done = part.slice(5).split('.') as ProjectId[];
    else if (part.startsWith('g:')) v.gift = [part.slice(2) as ItemId];
    else if (part.startsWith('c:')) v.costs[part.slice(2).split('=')[0] as ItemId] = Number(part.split('=')[1]);
    else if (part.startsWith('pc:')) v.projectCosts[part.slice(3).split('=')[0] as ProjectId] = Number(part.split('=')[1]);
    else if (part.startsWith('pp:')) v.projectPoints[part.slice(3).split('=')[0] as ProjectId] = Number(part.split('=')[1]);
    else if (part === 'keep') v.keep = true;
    else if (part.startsWith('eq')) v.equipFirst = num;
    else if (part.startsWith('sci')) v.scientists = num;
    else if (part.startsWith('after')) v.afterDay = num;
    else if (part === 'rh') v.reserve = (p) => hirePrice(p);
    else if (part === 'rh2') v.reserve = (p) => 2 * hirePrice(p);
    else if (part.startsWith('res')) v.reserve = () => num;
    else throw new Error(`Невідома частина варіанта: ${part}`);
  }
  return v;
}

interface Rec {
  variant: string;
  preset: DifficultyPreset;
  seed: number;
  won: boolean;
  ticks: number;
  missions: number;
  missionsWon: number;
  lost: number; // загиблих оперативників
  hired: number;
  moneyByDay: number[];
  readyByDay: number[];
  roster: number; // живі разом із лікарнею наприкінці партії
  score: number;
  projects: number; // завершених протоколів
  scientistDays: number; // сума штату техномантів за добами
  spentScience: number; // найм техномантів + протоколи + цех
  spentSalary: number;
  gateAttempts: number; // Т.210: спроби фіналу «Брама Розриву»
  blockedTicks: number; // Т.27: ціль і загін є, запобіжник останнього загону не пускає
  noSquadTicks: number; // Т.27: ціль є, боєготових менше загону
  missionsFirstHalf: number; // Т.27: місії за перші 15 діб
}

// Т.25: пункти 3–5 partyBotScienceStep (цех, екіпірування, гарматний модуль) для
// перших `first` боєготових замість усіх. Решта умов — як у кроці бота.
const SOLDIER_ITEMS = ['armor', 'optics', 'medkit', 'grenade'] as const;
function scienceTail(party: ReturnType<typeof createParty>, policy: PartyBotPolicy, first: number): void {
  const preset = party.campaign.preset;
  const w = party.workshop;
  const squad = readySoldiers(party.roster).slice(0, first);
  if (policy.workshopOrders.length > 0 && w.queue.length === 0) {
    for (const id of policy.workshopOrders) {
      if (!itemUnlocked(party.research, id)) continue;
      const lacking =
        id === 'gun-module'
          ? party.intercept.fighters[0].gunModule
            ? 0
            : 1
          : squad.filter((s) => !w.equipped[s.id]?.[SoldierItemIdOf(id)]).length;
      if (lacking - w.store[id] - w.queue.filter((o) => o.id === id).length <= 0) continue;
      const price = sciencePrice(WORKSHOP_CATALOG[id].cost, preset);
      if (party.econ.money - price < policy.hireReserve) continue;
      orderItem(party.econ, w, party.research, id, preset);
      break;
    }
  }
  if (!policy.equip) return;
  for (const soldier of squad) {
    for (const id of SOLDIER_ITEMS) {
      if (w.equipped[soldier.id]?.[id] || w.store[id] <= 0) continue;
      equipItem(w, soldier, id);
    }
  }
  if (party.intercept.fighters[0].status === 'на базі' && !party.intercept.fighters[0].gunModule && w.store['gun-module'] > 0) {
    installGunModule(w, party.intercept);
  }
}

function run(name: string, v: Variant, preset: DifficultyPreset, seed: number): Rec {
  const party = createParty(seed, preset);
  const sci: PartyBotPolicy = v.gift.length
    ? { ...v.base, scientistsUpTo: 0, projects: [], workshopOrders: [], fireScientistsWhenDone: false }
    : { ...v.base, scientistsUpTo: v.scientists, fireScientistsWhenDone: false };
  if (v.done.length) {
    party.research.completed = [...v.done];
    sci.scientistsUpTo = 0;
    sci.projects = [];
    sci.workshopOrders = v.done.filter((id) => id in WORKSHOP_CATALOG) as BotItemId[]; // п18.2: ключові протоколи предмета не мають
  }
  if (v.projects) {
    sci.projects = v.projects;
    sci.workshopOrders = v.projects.filter((id) => id in WORKSHOP_CATALOG) as BotItemId[];
  }
  const reserve = v.reserve(preset);
  const sciStep: PartyBotPolicy = reserve === null ? sci : { ...sci, hireReserve: reserve };
  const sciDone: PartyBotPolicy = { ...sciStep, scientistsUpTo: 0 };
  const rec: Rec = {
    variant: name,
    preset,
    seed,
    won: false,
    ticks: 0,
    missions: 0,
    missionsWon: 0,
    lost: 0,
    hired: 0,
    moneyByDay: [],
    readyByDay: [],
    roster: 0,
    score: 0,
    projects: 0,
    scientistDays: 0,
    spentScience: 0,
    spentSalary: 0,
    gateAttempts: 0,
    blockedTicks: 0,
    noSquadTicks: 0,
    missionsFirstHalf: 0,
  };
  let lastDay = geoDay(party.geo);
  for (let t = 0; t < HORIZON_DAYS * TICKS_PER_DAY; t++) {
    // Наука ввімкнена: варіант із наукою і минуло afterDay завершених діб.
    const on = v.science && rec.moneyByDay.length >= v.afterDay;
    const policy = on ? sci : DEFAULT_PARTY_POLICY;
    if (on && t % TICKS_PER_DAY === 0) for (const id of v.gift) party.workshop.store[id] = 99;
    partyBotInterceptStep(party, policy.intercept);
    interceptTick(party.intercept, party.geo);
    partyBotAirBattle(party, policy.intercept); // п19.6: як simulateParty
    repairTick(party.intercept, party.geo);
    advanceTime(party.geo, 1, sensorRadar(radarRange(party.research), party.base)); // п25.2: «Сенсорна» — як simulateParty
    economyTick(party.econ, party.geo, preset, totalTrust(party.campaign.regions)); // п19.2: дотація з довір
    const m0 = party.econ.money;
    researchTick(party.research, party.econ, party.geo, preset);
    rec.spentSalary += m0 - party.econ.money;
    workshopTick(party.workshop, party.intercept, party.geo, party.base);
    baseTick(party.base, party.research, party.roster, preset); // п25.2 (ADR-0208): будівництво — як simulateParty
    hospitalTick(party.roster);
    campaignTick({ geo: party.geo, roster: party.roster, econ: party.econ }, party.campaign); // п18.3: загроза до місії — як кінець partyTick (main.ts)
    partyBotAssaultStep(party, policy); // п18.4 (ADR-0156): штурм бази — як simulateParty
    rec.hired += partyBotHireStep(party, policy);
    const m1 = party.econ.money;
    const done = v.fire && sci.projects.every((id) => party.research.completed.includes(id));
    if (on && done) for (const sc of [...party.research.scientists]) fireScientist(party.research, sc.id);
    const step = on ? (done ? sciDone : sciStep) : DEFAULT_PARTY_POLICY;
    if (on && v.equipFirst > 0) {
      partyBotScienceStep(party, { ...step, workshopOrders: [], equip: false });
      scienceTail(party, step, v.equipFirst);
    } else partyBotScienceStep(party, step);
    rec.spentScience += m1 - party.econ.money;
    if (partyBotGateStep(party, policy).fought) rec.gateAttempts += 1; // Т.210: фінал перед місією — як simulateParty
    const logFrom = party.workshop.log.length;
    if (missionTargets(party.geo).length > 0) {
      // п22.8 (кандидат 220 б): загін — за «Тактичною мережею» (botSquadSize), як у partyBotMissionStep
      const size = botSquadSize(party, policy);
      if (readySoldiers(party.roster).length < size) rec.noSquadTicks += 1;
      else if (missionRisksBankruptcy(party.econ, party.roster, size, preset)) rec.blockedTicks += 1;
    }
    const m = partyBotMissionStep(party, policy);
    if (v.keep) {
      for (const e of party.workshop.log.slice(logFrom)) {
        if (e.type !== 'equipment_lost') continue;
        for (const k of e.items) if (k === 'armor' || k === 'optics') party.workshop.store[k] += 1;
      }
    }
    if (m.launched) {
      rec.missions += 1;
      if (rec.moneyByDay.length < 15) rec.missionsFirstHalf += 1;
      if (m.outcome === 'перемога') rec.missionsWon += 1;
      rec.lost += m.lost;
    }
    rec.ticks = t + 1;
    const day = geoDay(party.geo);
    if (day !== lastDay) {
      rec.moneyByDay.push(party.econ.money);
      rec.readyByDay.push(readySoldiers(party.roster).length);
      rec.scientistDays += party.research.scientists.length;
      lastDay = day;
    }
    if (isBankrupt(party.econ, party.roster, preset)) break;
    campaignTick({ geo: party.geo, roster: party.roster, econ: party.econ }, party.campaign);
    if (party.campaign.status !== 'триває') {
      rec.won = party.campaign.status === 'перемога';
      break;
    }
  }
  const score = campaignScore(party.geo, party.roster, party.econ);
  rec.roster = score.veteransAlive;
  rec.score = score.total;
  rec.projects = party.research.completed.length;
  return rec;
}

// Порожній набір (жодна партія не дожила до горизонту — так буває з політикою кампанії) — «—», а не NaN (Т.210).
const median = (a: number[]): number | string => {
  const s = [...a].sort((x, y) => x - y);
  const mid = s.length >> 1;
  return s.length ? (s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2) : '—';
};
const quantile = (a: number[], p: number): number | string => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : '—';
};
const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
const f1 = (x: number): string => x.toFixed(1);

const all: Rec[] = [];
const ITEMS: ItemId[] = [...ITEM_IDS];
// Ціни каталогу до першого варіанта: кожен варіант стартує від них, а не від цін попереднього.
const baseCosts = Object.fromEntries(ITEMS.map((id) => [id, WORKSHOP_CATALOG[id].cost]));
const PROJECT_IDS = Object.keys(PROJECT_CATALOG) as ProjectId[];
const baseProjects = Object.fromEntries(
  PROJECT_IDS.map((id) => [id, { cost: PROJECT_CATALOG[id].cost, points: PROJECT_CATALOG[id].points }])
);
console.log(
  `| Варіант / пресет | Перемог, % | Виграно місій на партію | Частка виграних місій, % | Місій на добу | Діб без повного загону, % | Завершили ${HORIZON_DAYS}-ту добу | Гроші на ${HORIZON_DAYS}-ту добу | Ростер на ${HORIZON_DAYS}-ту добу | Загиблих на партію | Протоколів | Техномантів у середньому | Витрати: наука / зарплата | Рахунок, медіана | Спроб фіналу на партію |`
);
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const name of variants) {
  const v = parseVariant(name);
  for (const id of ITEMS) WORKSHOP_CATALOG[id].cost = v.costs[id] ?? baseCosts[id];
  for (const id of PROJECT_IDS) {
    PROJECT_CATALOG[id].cost = v.projectCosts[id] ?? baseProjects[id].cost;
    PROJECT_CATALOG[id].points = v.projectPoints[id] ?? baseProjects[id].points;
  }
  for (const preset of presets) {
    const rs: Rec[] = [];
    let mismatch = 0;
    for (let seed = 1; seed <= seedCount; seed++) {
      const r = run(name, v, preset, seed);
      rs.push(r);
      if (!verify) continue;
      const REF: Record<string, PartyBotPolicy> = { none: DEFAULT_PARTY_POLICY, sci2: SCIENCE_POLICY, campaign: CAMPAIGN_POLICY };
      if (!(name in REF)) throw new Error('--verify — лише для варіантів none, sci2 і campaign');
      const ref = simulateParty(seed, preset, { policy: REF[name], maxDays: HORIZON_DAYS });
      const same =
        (ref.outcome === 'перемога') === r.won &&
        ref.ticks === r.ticks &&
        ref.missionsLaunched === r.missions &&
        ref.missionsWon === r.missionsWon &&
        ref.gateAttempts === r.gateAttempts &&
        ref.hiredTotal === r.hired &&
        ref.score.total === r.score &&
        ref.projectsCompleted === r.projects &&
        ref.salarySpent === r.spentSalary &&
        ref.moneyByDay.join() === r.moneyByDay.join() &&
        ref.readyByDay.join() === r.readyByDay.join();
      if (!same) {
        mismatch += 1;
        console.log(`розбіжність із simulateParty: ${name} / ${preset} / сід ${seed}`);
      }
    }
    all.push(...rs);
    const at30 = rs.filter((r) => r.moneyByDay.length >= HORIZON_DAYS);
    const days = rs.reduce((a, r) => a + r.readyByDay.length, 0);
    const noFull = rs.reduce((a, r) => a + r.readyByDay.filter((n) => n < MISSION_SQUAD_SIZE).length, 0);
    const missions = rs.reduce((a, r) => a + r.missions, 0);
    const wonM = rs.reduce((a, r) => a + r.missionsWon, 0);
    const money = at30.map((r) => r.moneyByDay[HORIZON_DAYS - 1]);
    console.log(
      `| ${name} / ${preset} | ${f1((100 * rs.filter((r) => r.won).length) / rs.length)} | ${f1(wonM / rs.length)} | ${f1((100 * wonM) / missions)} | ${(missions / days).toFixed(2)} | ${f1((100 * noFull) / days)} | ${at30.length} | ${median(money)} (${quantile(money, 0.25)}–${quantile(money, 0.75)}) | ${median(at30.map((r) => r.roster))} | ${f1(mean(rs.map((r) => r.lost)))} | ${f1(mean(rs.map((r) => r.projects)))} | ${f1(rs.reduce((a, r) => a + r.scientistDays, 0) / days)} | ${Math.round(mean(rs.map((r) => r.spentScience)))} / ${Math.round(mean(rs.map((r) => r.spentSalary)))} | ${median(rs.map((r) => r.score))} | ${f1(mean(rs.map((r) => r.gateAttempts)))} |${verify ? ` звірка: розбіжностей ${mismatch}` : ''}`
    );
  }
}

if (out) {
  mkdirSync(dirname(out), { recursive: true });
  // колонка грошей — на добу горизонту (`money30` за типового `--days 30`, як у CSV Т.23–Т.29; аудит Vibe PR #526)
  const header = `variant,preset,seed,won,days,missions,missionsWon,lost,hired,daysNoFullSquad,money${HORIZON_DAYS},roster,score,projects,scientistDays,spentScience,spentSalary,blockedTicks,noSquadTicks,missionsFirstHalf,gateAttempts`;
  const lines = all.map((r) =>
    [
      r.variant,
      r.preset,
      r.seed,
      r.won ? 1 : 0,
      r.readyByDay.length,
      r.missions,
      r.missionsWon,
      r.lost,
      r.hired,
      r.readyByDay.filter((n) => n < MISSION_SQUAD_SIZE).length,
      r.moneyByDay[HORIZON_DAYS - 1] ?? '',
      r.roster,
      r.score,
      r.projects,
      r.scientistDays,
      r.spentScience,
      r.spentSalary,
      r.blockedTicks,
      r.noSquadTicks,
      r.missionsFirstHalf,
      r.gateAttempts,
    ].join(',')
  );
  writeFileSync(out, [header, ...lines].join('\n'), 'utf8');
}
