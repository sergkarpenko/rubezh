// п28.2 (ADR-0228 п. 7; рішення власника Т.281 кнопками: «А. Рядок», «Тип + «Перехопити» з номерами»,
// «А. Рядок + «До події»»): панель «Операції» під мапою — усі старти геосцени в одному місці. До п28.2 місія зонда,
// Брама, печаті й «Серце» стартували з «Сенсорної сітки» (права колонка, вкладка «Вузол»), інцидент — з панелі
// «Інциденти», погоня обраним — з карток «Перехоплювачів» (середня колонка).
// Рядок — значок · назва · деталі · кнопки праворуч; порядок — фінали (Брама, печаті, «Серце»), інциденти (менше
// вікно першим), зонди на землі (менше вікно першим), збиті, у повітрі. Зонд у повітрі — «✦ Перехопити» (найближчий
// боєготовий) і, коли перехоплювачів два й більше, «✦ N» на кожен боєготовий (погоня обраним, `btn-chase-*`);
// зонд, якого вже переслідують, — рядком без кнопки. Порожньо — рядок (Т.414: без «До події» — вона лише в шапці).
// Шар відображення (ADR-0037): умови й дії — ті самі виклики ядра, що й до п28.2; id кнопок старту — ті самі.

import { hireCutPct } from '../core/base';
import { gateEnemyCount, gateOpen, heartEnemyCount } from '../core/assault';
import { bonusEnemies } from '../core/campaign';
import { heartOpen, sealOpen } from '../core/second-goal';
import { SORTIES, SORTIE_ENEMIES, SORTIE_TURN_LIMIT, finaleEscort, finaleOpen, sortieOpen } from '../core/third-goal';
import { PROBE_KINDS, TICK_MINUTES, chebyshevWrap, detectedProbes, geoDay, missionTargets, type Probe } from '../core/geo';
import { FIGHTER_MAX_HP, hangarPos, startIntercept, type Fighter } from '../core/intercept';
import { REGION_IDS, REGION_NAMES, regionOf, type RegionId } from '../core/regions';
import { hirePrice, incidentBonus, missionBonus } from '../core/economy';
import { squadSize } from '../core/research';
import { missionRisksBankruptcy, readySoldiers } from '../core/squad';
import { REWARD_TROPHY_MULT, type Incident, type IncidentReward, type IncidentType } from '../core/incidents';
import { TRUST_INCIDENT_REWARD, TRUST_INCIDENT_WON } from '../core/regions';
import { DEFENSE_TURNS, INCIDENT_ALIENS, extraEnemies, sabotageCharges } from '../core/mission';
import { LAST_STAND_TURNS, LAST_STAND_WAVES, lastStandOpen, siegeActive, siegeEnemies } from '../core/siege';
import type { Party } from '../core/save';
import { el, setWhy } from './dom';
import { INCIDENT_TITLE, incidentBlockReason, incidentBtnId, incidentHoursLeft, incidentShare } from './incidents-panel';
import { INCIDENT_SCENE, missionSceneUrl, type MissionSceneId } from './mission-scene';
import { hoursText, plural, probeNo } from './text';
import { RITUAL_CIRCLES, betrayalFinaleOpen, betrayalFinaleTurns } from '../core/betrayal';

export interface OperationsDeps {
  inBattle(): boolean;
  isGameOver(): boolean;
  journal(text: string, cls?: string): void;
  renderAll(): void;
  launchMission(probeId: string): void;
  launchGate(): void;
  launchSeal(region: RegionId): void;
  launchHeart(): void;
  launchSortie(): void; // п30.7 (ADR-0252)
  launchFinale(): void; // п30.8 (ADR-0253): фінал «джерело Голосу»
  launchIncident(incidentId: string, reward?: IncidentReward): void; // п30.4: нагорода — кнопкою
  launchRite(): void; // п36.7 (ADR-0270 п. 3): «Обряд» «Зради в місті»
  launchRitual(): void; // п36.7 (ADR-0270 п. 6): фінал «Зірвати ритуал»
  launchStorm(): void; // п40.3 (ADR-0277 п. 3): «Штурм району» облоги
  launchLastStand(): void; // п40.3 (ADR-0277 п. 6): «Остання оборона»
}

// п27.4 (ADR-0223): цілі другої мети на зараз — «Серце», коли відкрите, інакше печаті доступних районів.
export function secondTargets(party: Party): (RegionId | 'серце')[] {
  if (heartOpen(party)) return ['серце'];
  return REGION_IDS.filter((id) => sealOpen(party, id));
}

// п19.4: боєготовий перехоплювач — на базі з повним HP.
export function fighterReady(f: Fighter): boolean {
  return f.status === 'на базі' && f.hp === FIGHTER_MAX_HP;
}

// п19.4: найближчий до зонда боєготовий перехоплювач (відстань від ангара за Чебишевим з замиканням по X;
// рівні — менший id); немає — null.
export function nearestReady(party: Party, u: Probe): Fighter | null {
  let best: Fighter | null = null;
  let bestD = Infinity;
  for (const f of party.intercept.fighters) {
    if (!fighterReady(f)) continue;
    const d = chebyshevWrap(hangarPos(f.region, party.geo), u.pos);
    if (d < bestD) {
      best = f;
      bestD = d;
    }
  }
  return best;
}

// п19.4: перехоплювач, що веде погоню чи бій за зондом (на один зонд — один, ADR-0161).
export function chaserOf(party: Party, probeId: string): Fighter | null {
  return party.intercept.fighters.find((f) => (f.status === 'погоня' || f.status === 'бій') && f.targetId === probeId) ?? null;
}

// П7.4 (ADR-0032): «Перехопити» — лише для зонда в повітрі, якого ще ніхто не переслідує, коли хоч один
// перехоплювач на базі. Спільна умова кнопки і сигналу вкладки «Мапа» (nodeActions, Т.7).
export function canIntercept(party: Party, u: Probe): boolean {
  return u.status === 'летить' && chaserOf(party, u.id) === null && party.intercept.fighters.some((f) => f.status === 'на базі');
}

// Порядок рядків зондів: на землі (менше вікно першим), збиті, у повітрі; рівні — у порядку виявлення.
const PROBE_RANK: Record<Probe['status'], number> = { приземлився: 0, збитий: 1, летить: 2 };
export function probeOrder(probes: readonly Probe[]): Probe[] {
  return [...probes].sort((a, b) => PROBE_RANK[a.status] - PROBE_RANK[b.status] || landedLeft(a) - landedLeft(b));
}
const landedLeft = (u: Probe): number => (u.status === 'приземлився' ? u.landedTicksLeft : 0);

// Інциденти: менше вікно першим (перший з рівних).
export function incidentOrder(list: readonly Incident[]): Incident[] {
  return [...list].sort((a, b) => a.expiresAt - b.expiresAt);
}

// п29.4 (ADR-0238; рішення власника «Генератор і техномант»): клас рядка інциденту і мета нових місій у рядку.
// п29.5 (ADR-0239; рішення власника «Матка і Вартовий»): «Гніздо» — клас nest і мета «вбийте матку в лігві».
const INCIDENT_CLASS: Record<IncidentType, string> = {
  порятунок: 'rescue',
  якір: 'anchor',
  оборона: 'defense',
  ескорт: 'escort',
  гніздо: 'nest',
  диверсія: 'sabotage', // п33.4
  "кур'єр": 'courier', // п51.3 (ADR-0291; рішення власника карткою п51.3): фіолетовий
};
const INCIDENT_GOAL: Record<IncidentType, string> = {
  порятунок: '',
  якір: '',
  оборона: 'втримайте генератор ' + DEFENSE_TURNS + ' ходів',
  ескорт: 'доведіть техноманта до точки евакуації',
  гніздо: 'вбийте матку в лігві',
  диверсія: 'закладіть ' + sabotageCharges().length + ' заряди й евакуюйтесь', // п33.5 (Т.347; рішення власника)
  "кур'єр": "наздоженіть і вбийте кур'єра", // п51.3 (ADR-0291; рішення власника карткою п51.3)
};

const NO_READY = 'Немає боєготових оперативників — чекайте одужання або вербуйте';

function row(kind: string, icon: string, title: string, meta: string): HTMLElement {
  const div = document.createElement('div');
  div.className = 'op ' + kind;
  div.innerHTML =
    '<span class="op-ico" aria-hidden="true">' +
    icon +
    '</span><span class="op-text"><b>' +
    title +
    '</b>' +
    (meta === '' ? '' : ' <span class="meta">· ' + meta + '</span>') +
    '</span>';
  return div;
}

// п52.3 (Т.497, ADR-0293 п. 3; рішення власника «Макети + Gemini · фаза»): мініатюра сцени місії — та сама сцена, що в
// смузі брифінгу (assets/missions); з нею значок рядка ховає CSS (лишається в тексті рядка й у меню мапи)
function withThumb(div: HTMLElement, scene: MissionSceneId): HTMLElement {
  const url = missionSceneUrl(scene);
  if (url === null) return div;
  div.classList.add('has-thumb');
  div.dataset.scene = scene;
  div.insertAdjacentHTML('afterbegin', '<img class="op-thumb" src="' + url + '" alt="" width="96" height="54" decoding="async">');
  return div;
}

// п52.3 (ADR-0293 п. 3): смужка часу вікна — частка, що лишилась, від початкової довжини вікна
function withBar(div: HTMLElement, share: number): HTMLElement {
  const pct = Math.round(Math.max(0, Math.min(1, share)) * 100);
  div
    .querySelector('.op-text')!
    .insertAdjacentHTML('beforeend', '<span class="op-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></span>');
  return div;
}

// п52.3 (ADR-0293 п. 3; макет t495/ops-1366): рядок зонда-цілі — назва місії, значки району, премії й вікна (слова
// «район», «премія», «вікно» — для зчитувача, приховані); збитий — «без строку» і без смужки
function probeRow(party: Party, u: Probe): HTMLElement {
  const chip = (cls: string, icon: string, sr: string, text: string): string =>
    '<span class="op-chip ' +
    cls +
    '"><span aria-hidden="true">' +
    icon +
    '</span><span class="sr-only"> ' +
    sr +
    '</span> ' +
    text +
    '</span>';
  const landed = u.status === 'приземлився';
  const div = document.createElement('div');
  div.className = 'op op-ground';
  div.innerHTML =
    '<span class="op-ico" aria-hidden="true">▼</span><span class="op-text"><b>Зонд-' +
    u.kind +
    ' ' +
    probeNo(u.id) +
    (landed ? '' : ' · збитий') +
    '</b><span class="op-chips">' +
    chip('region', '⌖', 'район', REGION_NAMES[regionOf(u.pos)]) +
    chip('bonus', '¤', 'премія', '+' + missionBonus(u.kind, party.campaign.preset)) +
    (landed ? chip('win', '⧗', 'вікно', hoursText((u.landedTicksLeft * TICK_MINUTES) / 60)) : chip('win', '⧗', 'місія', 'без строку')) +
    '</span></span>';
  withThumb(div, u.kind === 'збирач' ? 'probe-harvester' : 'probe-scout');
  return landed ? withBar(div, u.landedTicksLeft / PROBE_KINDS[u.kind].landingTicks) : div;
}

// Т.24: останній загін, а на вербування бракує — попередження під рядком (місія зонда й інцидент).
function riskWarn(party: Party): HTMLElement | null {
  const preset = party.campaign.preset;
  if (!missionRisksBankruptcy(party.econ, party.roster, squadSize(party.research), preset, party.campaign.regions, hireCutPct(party.base)))
    return null;
  const warn = document.createElement('div');
  warn.className = 'mission-warn';
  warn.textContent =
    '⚠ Останній загін, а на вербування бракує (' +
    party.econ.money +
    ' з ' +
    hirePrice(preset, party.campaign.regions, hireCutPct(party.base)) +
    '): загине — банкрутство.';
  return warn;
}

// п30.4: суфікс id кнопки нагороди (латиницею, як id інциденту)
const REWARD_KEY: Record<IncidentReward, string> = { премія: 'premium', довіра: 'trust', трофеї: 'trophy' };

// п30.5 (ADR-0250; рішення власника «Пунктир між значками»): підпис пари в рядку інциденту — район другого.
function pairText(party: Party, inc: Incident): string {
  if (inc.pair === undefined) return '';
  const other = party.campaign.incidents.list.find((i) => i.id === inc.pair);
  return other === undefined ? '' : ' · пара з «' + REGION_NAMES[other.region] + '»: старт закриє її';
}

function startButton(id: string, text: string, why: string | null, busy: boolean, onclick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = 'mission';
  btn.id = id;
  btn.textContent = text;
  btn.disabled = busy || why !== null;
  if (why !== null) btn.title = why;
  btn.onclick = onclick;
  return btn;
}

// eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
export function renderOperations(party: Party, deps: OperationsDeps): void {
  const box = el('ops');
  box.innerHTML = '';
  const busy = deps.inBattle() || deps.isGameOver();
  const ready = readySoldiers(party.roster).length;
  const append = (div: HTMLElement, btn: HTMLButtonElement | null, warn = false): void => {
    if (btn !== null) {
      div.appendChild(btn);
      setWhy(btn, btn.disabled && btn.title !== '' ? btn.title : null); // Т.43
      const w = warn && !btn.disabled ? riskWarn(party) : null;
      if (w !== null) div.appendChild(w);
    }
    box.appendChild(div);
  };

  // фінали: Брама (п18.4), печаті й «Серце» другої мети (п27.4)
  if (gateOpen(party)) {
    const btn = startButton('btn-gate', '▶ Атакувати Браму Розриву', ready === 0 ? NO_READY : null, busy, () => deps.launchGate());
    // п38.4 (ADR-0275 п. 5): число — як у бою (з надбавкою за п'ятого бійця і «Новою грою+»), а не стала 6
    const enemies = gateEnemyCount(party, Math.min(ready, squadSize(party.research)));
    append(withThumb(row('op-final', '◎', 'Брама Розриву', 'фінальна місія · ' + enemies + ' ворогів'), 'gate'), btn);
  }
  for (const t of secondTargets(party)) {
    const heart = t === 'серце';
    const why = ready === 0 ? NO_READY : null;
    const btn = heart
      ? startButton('btn-heart', '▶ Атакувати Серце Розриву', why, busy, () => deps.launchHeart())
      : startButton('btn-seal-' + t, '▶ Закрити печать: ' + REGION_NAMES[t], why, busy, () => deps.launchSeal(t));
    const div = heart
      ? row(
          'op-final',
          '◎',
          'Серце Розриву',
          'фінал другої мети · ' + heartEnemyCount(party, Math.min(ready, squadSize(party.research))) + ' ворогів'
        ) // п32.5: за пресетом; п38.4 (ADR-0275 п. 5): і з надбавкою за п'ятого бійця, як у бою
      : row('op-final', '◎', 'Печать Розриву · ' + REGION_NAMES[t], 'друга мета · знищіть якір');
    append(withThumb(div, heart ? 'heart' : 'seal'), btn);
  }

  // п30.7 (ADR-0252; мінімальний UI): наступна вилазка третьої мети «по той бік»
  if (sortieOpen(party)) {
    const n = (party.campaign.third?.sorties ?? 0) + 1;
    const btn = startButton('btn-sortie', '▶ Вилазка ' + n + ' з ' + SORTIES, ready === 0 ? NO_READY : null, busy, () =>
      deps.launchSortie()
    );
    // аудит PR #628: з надбавкою за п'ятого бійця (зграя трутнів — на одне місце складу)
    const enemies = SORTIE_ENEMIES[n - 1] + extraEnemies(Math.min(ready, squadSize(party.research))) + bonusEnemies(party); // п33.2
    const meta = 'третя мета · ' + enemies + ' ворогів · без евакуації · ліміт ' + SORTIE_TURN_LIMIT + ' ходів';
    append(withThumb(row('op-final', '◎', 'По той бік · вилазка ' + n, meta), 'sortie'), btn);
  }
  // п30.8 (ADR-0253): фінал третьої мети — Аватар Голосу і супровід (з надбавкою за п'ятого бійця)
  if (finaleOpen(party)) {
    const btn = startButton('btn-finale', '▶ Фінал: джерело Голосу', ready === 0 ? NO_READY : null, busy, () => deps.launchFinale());
    const enemies = finaleEscort(party.campaign.preset) + extraEnemies(Math.min(ready, squadSize(party.research))) + bonusEnemies(party); // п33.2
    const meta = 'фінал третьої мети · Аватар Голосу і ' + enemies + ' ворогів · без евакуації · ліміт ' + SORTIE_TURN_LIMIT + ' ходів';
    append(withThumb(row('op-final', '◎', 'Джерело Голосу', meta), 'finale'), btn);
  }

  // п36.7 (ADR-0270 п. 3, 6; рішення власника «Тексти як є · схвалюю»): фінал «Зірвати ритуал» і «Обряд»
  const b = party.campaign.betrayal;
  if (b !== undefined && betrayalFinaleOpen(party)) {
    const btn = startButton('btn-ritual', '▶ Зірвати ритуал', ready === 0 ? NO_READY : null, busy, () => deps.launchRitual());
    const meta =
      RITUAL_CIRCLES + ' кола за ' + plural(betrayalFinaleTurns(party.campaign.preset), 'хід', 'ходи', 'ходів') + ' · без евакуації'; // Т.493: «4 ходи»
    append(withThumb(row('op-final ritual', '◎', 'Зірвати ритуал · «' + REGION_NAMES[b.traitor] + '»', meta), 'ritual'), btn);
  }
  if (b?.rite !== undefined && party.campaign.status === 'триває') {
    const div = row(
      'op-incident rite',
      '⚠',
      'Обряд · «' + REGION_NAMES[b.rite.region] + '»',
      'вікно ' + hoursText(incidentHoursLeft(b.rite, party.geo.minute)) + ' · культисти · перемога — слід'
    );
    withBar(withThumb(div, 'rite'), incidentShare(b.rite, party.geo.minute));
    div.id = 'op-rite';
    const btn = startButton('btn-rite', '▶ Запустити місію', incidentBlockReason(party, deps.isGameOver()), deps.inBattle(), () =>
      deps.launchRite()
    );
    append(div, btn, true);
  }

  // п40.3 (ADR-0277 п. 3, 6; рішення власника на картці п40.3): «Остання оборона» і «Штурм району» облоги
  const sg = party.campaign.siege;
  if (lastStandOpen(party)) {
    const why = ready === 0 ? NO_READY : party.campaign.assaultPending ? 'Спершу — штурм бази' : null;
    const btn = startButton('btn-last-stand', '▶ Остання оборона', why, busy, () => deps.launchLastStand());
    const meta = 'штурм і ' + LAST_STAND_WAVES + ' хвилі · тримайте ' + LAST_STAND_TURNS + ' ходів · без евакуації';
    append(withThumb(row('op-final last-stand', '◎', 'Остання оборона · вузол «Рубіж»', meta), 'last-stand'), btn);
  }
  if (sg?.storm !== undefined && siegeActive(party.campaign)) {
    const enemies =
      INCIDENT_ALIENS +
      extraEnemies(Math.min(ready, squadSize(party.research))) +
      bonusEnemies(party) +
      siegeEnemies(party.campaign, geoDay(party.geo));
    const div = row(
      'op-incident defense storm',
      '⚠',
      'Штурм району · «' + REGION_NAMES[sg.storm.region] + '»',
      'вікно ' +
        hoursText(incidentHoursLeft(sg.storm, party.geo.minute)) +
        ' · втримайте генератор ' +
        DEFENSE_TURNS +
        ' ходів · ' +
        enemies +
        ' ворогів'
    );
    withBar(withThumb(div, 'storm'), incidentShare(sg.storm, party.geo.minute));
    div.id = 'op-storm';
    const btn = startButton('btn-storm', '▶ Запустити місію', incidentBlockReason(party, deps.isGameOver()), deps.inBattle(), () =>
      deps.launchStorm()
    );
    append(div, btn, true);
  }

  // інциденти районів (п23.6): ті самі умови запуску, що й у місії зонда
  for (const inc of incidentOrder(party.campaign.incidents.list)) {
    const div = row(
      'op-incident ' + INCIDENT_CLASS[inc.type],
      '⚠',
      INCIDENT_TITLE[inc.type] + ' · «' + REGION_NAMES[inc.region] + '»',
      'вікно ' +
        hoursText(incidentHoursLeft(inc, party.geo.minute)) +
        (INCIDENT_GOAL[inc.type] !== '' ? ' · ' + INCIDENT_GOAL[inc.type] : '') +
        pairText(party, inc) // п30.5 (ADR-0250): пара — з назвою району другого
    );
    withBar(withThumb(div, INCIDENT_SCENE[inc.type]), incidentShare(inc, party.geo.minute));
    div.id = 'incident-' + inc.id;
    const why = incidentBlockReason(party, deps.isGameOver());
    // п30.4 (ADR-0249; рішення власника «Перед боєм»): нагорода — кнопкою старту; перша — премія, як досі.
    // п30.5 (ADR-0250, рішення власника «Мої остаточні»): «▶ Премія 140», «▶ Довіра +20», «▶ Трофеї ×2»; премія —
    // у кнопці, а не в рядку інциденту.
    const prize = '▶ Премія ' + incidentBonus(party.campaign.preset);
    const main = startButton(incidentBtnId(inc), prize, why, deps.inBattle(), () => deps.launchIncident(inc.id));
    append(div, main, true);
    const extra = (reward: IncidentReward, text: string): HTMLButtonElement =>
      startButton(incidentBtnId(inc) + '-' + REWARD_KEY[reward], text, why, deps.inBattle(), () => deps.launchIncident(inc.id, reward));
    // аудит PR #625: районові, що вийшов, довіра не росте — кнопки «довіра» немає; «без премії» — у підказці кнопки
    const trophy = extra('трофеї', '▶ Трофеї ×' + REWARD_TROPHY_MULT);
    if (!trophy.disabled) trophy.title = 'Перемога: трофеї ×' + REWARD_TROPHY_MULT + ' за ворогів місії, без премії';
    if (party.campaign.regions[inc.region].out) main.after(trophy);
    else {
      const trust = extra('довіра', '▶ Довіра +' + TRUST_INCIDENT_REWARD);
      if (!trust.disabled)
        trust.title = 'Перемога: довіра району +' + TRUST_INCIDENT_REWARD + ' замість +' + TRUST_INCIDENT_WON + ', без премії';
      main.after(trust, trophy);
    }
  }

  // зонди: на землі й збиті — місія; у повітрі — перехоплення
  const targets = new Set(missionTargets(party.geo).map((u) => u.id));
  const many = party.intercept.fighters.length > 1;
  for (const u of probeOrder(detectedProbes(party.geo))) {
    if (targets.has(u.id)) {
      const div = probeRow(party, u);
      div.id = 'op-probe-' + u.id;
      const why = deps.isGameOver()
        ? 'Партію програно — банкрутство'
        : ready === 0
          ? party.roster.soldiers.length === 0
            ? 'Ростер порожній — вербування оперативника за кредити'
            : 'Усі оперативники поранені — чекайте одужання або вербуйте'
          : null;
      // Т.97: ціль рядка «Наступний крок» — кнопка цього зонда
      append(
        div,
        startButton('btn-mission-' + u.id, '▶ Запустити місію', why, deps.inBattle(), () => deps.launchMission(u.id)),
        true
      );
      continue;
    }
    const chaser = chaserOf(party, u.id);
    const meta =
      chaser !== null
        ? (chaser.status === 'бій' ? 'бій' : 'погоня') + (many ? ': перехоплювач ' + chaser.id : '')
        : party.intercept.fighters.some((f) => f.status === 'на базі')
          ? ''
          : party.intercept.fighters.some((f) => f.status === 'ремонт')
            ? 'перехоплювач у ремонті' // аудит PR #602: «не на базі» — неправда для того, хто в ремонті на базі
            : 'перехоплювачі в польоті';
    const div = row('op-air', '✈', u.kind + ' ' + probeNo(u.id) + ' · у повітрі', meta);
    div.id = 'op-probe-' + u.id;
    box.appendChild(div);
    if (!canIntercept(party, u)) continue;
    // П7.4: «Перехопити» — найближчий боєготовий; пошкоджений не стартує (спочатку ремонт)
    const pick = nearestReady(party, u);
    const ib = document.createElement('button');
    ib.className = 'intercept';
    ib.id = 'btn-intercept-' + u.id; // п42.4 (Т.420): меню дій тапом по ангару натискає цю кнопку (src/ui/map-menu.ts)
    ib.textContent = '✦ Перехопити';
    ib.disabled = busy || pick === null;
    ib.title =
      pick === null
        ? 'Перехоплювач пошкоджений — спочатку ремонт'
        : many
          ? 'Підняти перехоплювач ' + pick.id + ' з ангара «' + REGION_NAMES[pick.region] + '» на перехоплення'
          : 'Підняти перехоплювач на перехоплення';
    ib.onclick = () => intercept(pick);
    div.appendChild(ib);
    // п19.4 (ADR-0161): погоня обраним — «✦ N» на кожен боєготовий, коли перехоплювачів два й більше
    if (many)
      for (const f of party.intercept.fighters) {
        if (!fighterReady(f)) continue;
        const b = document.createElement('button');
        b.className = 'intercept chase';
        b.id = 'btn-chase-' + f.id + '-' + u.id;
        b.textContent = '✦ ' + f.id;
        b.disabled = busy;
        b.title =
          'Підняти перехоплювач ' +
          f.id +
          ' з ангара «' +
          REGION_NAMES[f.region] +
          '» — до зонда ' +
          chebyshevWrap(hangarPos(f.region, party.geo), u.pos) +
          ' кл.';
        b.setAttribute('aria-label', b.title);
        b.onclick = () => intercept(f);
        div.appendChild(b);
      }
    setWhy(ib, pick === null ? ib.title : null); // Т.43

    function intercept(f: Fighter | null): void {
      if (deps.inBattle() || f === null) return;
      try {
        startIntercept(party.intercept, party.geo, u.id, many ? f.id : undefined);
      } catch (e) {
        deps.journal('✗ ' + (e as Error).message, 'lose');
      }
      deps.renderAll();
    }
  }

  // рішення власника «А. Рядок + «До події»» (Т.281): стартувати нічого — рядок. Т.414 (ADR-0280; рішення власника
  // «Як радиш» 09.12.2026): кнопку «До події» в рядку прибрано — вона одна, у шапці, на тому самому місці завжди
  if (box.childElementCount === 0) {
    const div = document.createElement('div');
    div.className = 'op-empty';
    div.innerHTML = '<span class="meta">Операцій немає — сенсорна сітка стежить за небом. Рухайте час.</span>';
    box.appendChild(div);
  }
}
