// src/ui/research-panel.ts — картка «Лабораторії» на картині бази (п25.4, ADR-0210; ADR-0207 п. 16).
// Історія: П11.6 (ADR-0058) — панель «Дослідження» у колонці «Вузол»; T.39 / Т.100 — смуга кроків, плашки стану,
// згорнуті картки; п18.5 (ADR-0157) — ключові протоколи з трофеями; п22.7 (ADR-0189) — найм за спеціалізацією.
// п25.4: довгий перелік прибрано (рішення власника Т.254 «менше тексту, без довгих переліків і скролів у «Вузлі»»):
// ліворуч — штат бюстами (тап — спеціалізація, рівень і «Звільнити»), найм трьома кнопками, протоколи в роботі;
// праворуч — вкладки груп протоколів, плитки з назвою і станом, під ними — обраний протокол (ефект, час, «Дослідити»).
// Жодна частина картки не прокручується (гейт e2e на вікнах дотику й 1366 × 768). Логіка — виклики src/core/research
// (ADR-0002); HTML — рядком (перемальовка лише за зміни рядка, base-view.ts), дії — делегуванням за id кнопки.

import {
  HIRE_SCIENTIST_PRICE,
  KEY_PROJECTS,
  WEAPON_PROJECTS,
  HEAVY_PROJECTS,
  SQUAD_PROJECTS,
  PROJECTS,
  PROJECT_CATALOG,
  scientistSalary,
  hireScientist,
  scientistPoints,
  scientistLevel,
  fireScientist,
  LEVEL_THRESHOLDS,
  MAX_SCIENTIST_LEVEL,
  SCIENTIST_SPECS,
  type Scientist,
  type ScientistSpec,
  startProject,
  LAB_EXTENSION_PROJECT,
  type ProjectDef,
  type ProjectId,
} from '../core/research';
import { ALL_BREW_IDS, BREW_LEVEL, FAST_BREW_LEVEL } from '../core/workshop';
import { MECHANIC_TICKS_CUT, alchemyLevel } from '../core/base';
import { salaryPct, sciencePrice } from '../core/campaign';
import type { Party } from '../core/save';
import { plainProjectEffect } from './effects';
import { iconSvgHtml, type IconName } from './icons';
import { trophyListText } from './workshop-panel';
import { daysText } from './text';
import { t } from './i18n';
import { itemText, projectText, scientistNameText, specText, trophyLackText } from './core-names';
import { portraitHtml } from './portrait';
import { projectPicHtml } from './project-icon';

// п21.4 (ADR-0178): сторона бюста техноманта, CSS px — рішення власника «Б. Більші»
export const STAFF_AVATAR = 32;

// п18.5 (ADR-0157): ціна ключового протоколу в трофеях — «демон 6, гончак 3» (порядок типів ядра).
function trophyCostText(def: ProjectDef): string {
  return trophyListText(def.trophies); // п22.7: спільний текст з «Алхімічною» (і трофей «чемпіон»)
}

// п22.7 (ADR-0189): тексти спеціалізацій — числа з констант ядра (урок П9.1).
const pct = (k: number): string => t('base.pct', { n: Math.round(k * 100) });

// п55.3б (Т.536): мовою інтерфейсу на момент показу — функцією, не сталою модуля
function specHint(spec: ScientistSpec): string {
  return spec === 'mechanic' ? t('lab.hint.mechanic', { cut: pct(MECHANIC_TICKS_CUT) }) : t(`lab.hint.${spec}`);
}

// Ефект техноманта його рівня: «+2 очки за добу», «варить «Стимулятор», «Щит»», «Кузня» −20 % часу».
// п22.7 (аудит PR #553): алхімік без «Алхімічної» — з приміткою (brewItem тоді відмовляє).
export function specEffectText(s: Scientist, cauldron = 1): string {
  const level = scientistLevel(s);
  if (s.spec === 'researcher') return t('lab.pointsPerDay', { n: level });
  if (s.spec === 'mechanic') return t('lab.mechanicFx', { cut: pct(MECHANIC_TICKS_CUT * level) });
  const known = ALL_BREW_IDS.filter((id) => BREW_LEVEL[id] <= level);
  // п29.10 (ADR-0244): з «Димовою шашкою» рецептів чотири — усі разом коротко (рядок штату в наповненій картці не росте)
  const recipes =
    known.length === ALL_BREW_IDS.length ? t('lab.allRecipes') : known.map((id) => t('lab.recipe', { name: itemText(id) })).join(', ');
  return t('lab.brews', { recipes }) + (level >= FAST_BREW_LEVEL ? t('lab.brewsFast') : '') + (cauldron < 1 ? t('lab.needAlchemy') : '');
}

// «до рівня 3 — ще 2 протоколи» (протоколи, завершені в штаті) або «найвищий рівень».
export function nextLevelText(s: Scientist): string {
  const level = scientistLevel(s);
  if (level >= MAX_SCIENTIST_LEVEL) return t('lab.maxLevel');
  const k = LEVEL_THRESHOLDS[level] - s.done;
  return t('lab.nextLevel', { level: level + 1, n: k });
}

// Групи протоколів — вкладки картки (рішення власника п25.4: перелік без прокрутки — групами).
// п55.3б (Т.536): назва вкладки — словник `base` (`lab.group.<key>`).
export const PROJECT_GROUPS: readonly { key: 'all' | 'key' | 'weapons' | 'squad' | 'arsenal'; defs: readonly ProjectDef[] }[] = [
  { key: 'all', defs: PROJECTS },
  { key: 'key', defs: KEY_PROJECTS },
  { key: 'weapons', defs: WEAPON_PROJECTS },
  { key: 'squad', defs: SQUAD_PROJECTS },
  // п29.10 (ADR-0244): «Грім», «Гейзер», модулі й «Глушник» — п'ята вкладка в кінці (номери кнопок чинних — без змін)
  { key: 'arsenal', defs: HEAVY_PROJECTS },
];
// Наскрізний номер протоколу — id кнопки «Дослідити» (btn-start-<i>), як у колишній панелі.
const ALL: readonly ProjectDef[] = PROJECT_GROUPS.flatMap((g) => g.defs);

// Стан картки поза сейвом: вкладка, обраний протокол, розгорнутий техномант.
export interface LabCardState {
  group: number;
  pick: ProjectId | null;
  staff: string | null;
}
export const newLabCardState = (): LabCardState => ({ group: 0, pick: null, staff: null });

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// Причина, чому протокол не стартувати зараз (рядок під кнопкою); null — можна. Джерело правди — startProject.
export function startBlockReason(party: Party, def: ProjectDef): string | null {
  const r = party.research;
  if (r.completed.includes(def.id)) return t('lab.done');
  if (r.active.some((p) => p.id === def.id)) return t('lab.inWork');
  if (def.prerequisite !== undefined && !r.completed.includes(def.prerequisite))
    return t('lab.first', { name: projectText(def.prerequisite) });
  if (r.active.length >= r.slots) return t('lab.noSlot', { n: r.active.length, max: r.slots });
  const lack = trophyLackText(r.trophies, def.trophies); // п18.5: ключові протоколи — трофеї на вході
  if (lack !== undefined) return lack;
  const price = sciencePrice(def.cost, party.campaign.preset);
  if (party.econ.money < price) return t('base.poor');
  return null;
}

// Стан протоколу для плитки: перша підходяща умова згори вниз (T.39).
export function projectState(party: Party, def: ProjectDef): { text: string; cls: string } {
  const r = party.research;
  if (r.completed.includes(def.id)) return { text: t('lab.doneMark'), cls: 'ok' };
  const a = r.active.find((p) => p.id === def.id);
  if (a !== undefined) return { text: t('lab.running', { pct: runPct(a.invested, def.points) }), cls: 'run' };
  if (def.prerequisite !== undefined && !r.completed.includes(def.prerequisite))
    return { text: t('lab.after', { name: projectText(def.prerequisite) }), cls: 'lock' };
  if (trophyLackText(r.trophies, def.trophies) !== undefined) return { text: t('lab.lackTrophies'), cls: 'lock' };
  return { text: t('lab.cr', { n: sciencePrice(def.cost, party.campaign.preset) }), cls: '' };
}
const runPct = (invested: number, points: number): string => t('base.pct', { n: Math.floor((invested / points) * 100) });

// п44.3 (ADR-0284, плитка Б): рядок стану під картинкою — ціна, «✓», відсоток у роботі, замок; повний стан — у aria-label.
function projectTileText(party: Party, def: ProjectDef, s: { text: string; cls: string }): string {
  if (s.cls === 'ok') return '✓';
  if (s.cls === 'lock') return '🔒';
  const a = party.research.active.find((p) => p.id === def.id);
  if (s.cls === 'run' && a !== undefined) return runPct(a.invested, def.points);
  return s.text;
}

// «Тактична мережа I» і «II» — одна картинка (ADR-0284); ступінь — знаком у куті плитки.
const TIER_MARK: Partial<Record<ProjectId, string>> = { 'tac-net-1': 'I', 'tac-net-2': 'II' };

// Чи можна почати протокол зараз — лічильник у вкладці групи.
const startable = (party: Party, def: ProjectDef): boolean => startBlockReason(party, def) === null;

// Обраний протокол групи: збережений, інакше перший, який можна почати, інакше перший незавершений.
function pickOf(party: Party, st: LabCardState): ProjectDef {
  const defs = PROJECT_GROUPS[st.group].defs;
  return (
    defs.find((d) => d.id === st.pick) ??
    defs.find((d) => startable(party, d)) ??
    defs.find((d) => !party.research.completed.includes(d.id)) ??
    defs[0]
  );
}

// п47.5 (Т.461, ADR-0287 п. 5): значок з числом у рядку штату й найму (слово — aria-label рядка)
const chipHtml = (icon: IconName, text: string): string => '<span class="rc-chip">' + iconSvgHtml(icon, 'rc-chip-icon') + text + '</span>';

function staffHtml(party: Party, st: LabCardState, busy: boolean): string {
  const r = party.research;
  const preset = party.campaign.preset;
  const hirePrice = sciencePrice(HIRE_SCIENTIST_PRICE, preset);
  const salary = scientistSalary(preset, salaryPct(party.campaign)); // п30.2: союзниця-техномантка
  // п38.4 (ADR-0275 п. 4): секції бічної колонки — обгортки .rc-sec, щоб альбом телефона розклав їх рядками (index.html)
  // п47.5 (Т.461, ADR-0287 п. 5): штат і утримання — значки з числами; рядок дослівно — aria-label і title
  const staffLbl = t('lab.staff', { n: r.scientists.length, salary });
  let html =
    '<div class="rc-sec rc-sec-staff"><div class="rc-lbl rc-chips" role="img" aria-label="' +
    staffLbl +
    '" title="' +
    staffLbl +
    '">' +
    chipHtml('tech', String(r.scientists.length)) +
    chipHtml('finance', t('lab.salaryChip', { n: salary })) +
    '</div><div class="rc-staff">';
  for (const s of r.scientists) {
    html +=
      '<button type="button" class="rc-bust' +
      (st.staff === s.id ? ' sel' : '') +
      '" id="rc-sci-' +
      esc(s.id) +
      '" aria-label="' +
      esc(scientistNameText(s.name) + ', ' + specText(s.spec) + ' ' + scientistLevel(s)) +
      '" aria-expanded="' +
      (st.staff === s.id) +
      '">' +
      portraitHtml(s.id, STAFF_AVATAR) +
      '<span class="rc-lvl">' +
      specText(s.spec)[0] +
      scientistLevel(s) +
      '</span></button>';
  }
  if (r.scientists.length === 0)
    html +=
      '<span class="meta rc-chips" role="img" aria-label="' +
      t('lab.noStaff') +
      '" title="' +
      t('lab.noStaff') +
      '">' +
      chipHtml('pause', t('lab.paused')) +
      '</span>';
  html += '</div>';
  const sel = r.scientists.find((s) => s.id === st.staff);
  if (sel !== undefined) {
    // п22.7: «Зінаїда · Дослідник 1 · +1 очко за добу», нижче — шлях до рівня і «Звільнити»
    html +=
      '<div class="rc-row" id="sci-spec-' +
      esc(sel.id) +
      '"><b>' +
      esc(scientistNameText(sel.name)) +
      '</b> · ' +
      specText(sel.spec) +
      ' ' +
      scientistLevel(sel) +
      ' · ' +
      esc(specEffectText(sel, alchemyLevel(party.base))) +
      '<br><span class="meta">' +
      nextLevelText(sel) +
      '</span> <button type="button" class="rc-mini" id="btn-fire-' +
      esc(sel.id) +
      '"' +
      (busy ? ' disabled' : '') +
      ' title="' +
      t('lab.fireTitle') +
      '">' +
      t('lab.fire') +
      '</button></div>';
  }
  // п22.7: найм — кнопка на спеціалізацію; «Дослідник» лишає id btn-hire-scientist
  const poor = party.econ.money < hirePrice;
  const hireLbl = t('lab.hire', { n: hirePrice });
  html +=
    '</div><div class="rc-sec rc-hire-box"><div class="rc-lbl rc-chips" role="img" aria-label="' +
    hireLbl +
    '" title="' +
    hireLbl +
    '">' +
    chipHtml('finance', String(hirePrice)) +
    '</div><div class="rc-hire">';
  for (const spec of SCIENTIST_SPECS) {
    html +=
      '<button type="button" id="' +
      (spec === 'researcher' ? 'btn-hire-scientist' : 'btn-hire-' + spec) +
      '"' +
      (busy || poor ? ' disabled' : '') +
      ' title="' +
      esc(specText(spec) + ': ' + specHint(spec)) +
      '">' +
      iconSvgHtml('tech', 'btn-icon') + // п27.7 (ADR-0226, 245 (г)): іконка ADR-0117, підпис — дрібніший (index.html)
      specText(spec) +
      '</button>';
  }
  html += '</div>';
  if (poor && !busy) html += '<div class="btn-why">' + t('base.poor') + '</div>';
  return html + '</div>';
}

function activeHtml(party: Party): string {
  const r = party.research;
  const flow = r.scientists.reduce((sum, s) => sum + scientistPoints(s), 0);
  let html =
    '<div class="rc-sec rc-sec-run"><div class="rc-lbl">' + t('lab.running.head', { n: r.active.length, max: r.slots, flow }) + '</div>';
  for (const a of r.active) {
    const points = PROJECT_CATALOG[a.id].points;
    // D = ⌈(P − X) · A / K⌉ діб, A — протоколів у роботі (поділ потоку)
    const left =
      flow === 0 ? t('lab.stopped') : t('lab.left', { days: daysText(Math.ceil(((points - a.invested) * r.active.length) / flow)) });
    // назва і «X з P · ще ≈ D» — одним рядком, смуга — під ним (аудит PR #577: чотири протоколи в роботі на 1024 × 768)
    html +=
      '<div class="rc-run"><div class="rc-run-t"><span>' +
      esc(projectText(a.id)) +
      '</span><span class="meta">' +
      t('lab.progress', { n: a.invested, max: points }) +
      ' · ' +
      left +
      '</span></div><div class="sci-bar"><i style="width:' +
      Math.min(100, (a.invested / points) * 100) +
      '%"></i></div></div>';
  }
  return html + '</div>';
}

function detailHtml(party: Party, def: ProjectDef, busy: boolean): string {
  const r = party.research;
  const i = ALL.indexOf(def);
  const st = projectState(party, def);
  const flow = r.scientists.reduce((sum, s) => sum + scientistPoints(s), 0);
  // #1133: альбом телефона ховає позначку, яку повторює причина «спершу …» чи «Бракує трофеїв: …»; «немає вільного
  // слота» нестачі трофеїв не повторює — позначка лишається (клас own)
  const own = r.active.length >= r.slots && trophyLackText(r.trophies, def.trophies) !== undefined ? ' own' : '';
  let html =
    '<div class="rc-detail"><div><b>' +
    esc(projectText(def.id)) +
    '</b> <span class="sci-badge ' +
    st.cls +
    (def.prerequisite === undefined || r.completed.includes(def.prerequisite) ? own : '') +
    '">' +
    esc(st.text) +
    '</span></div><div class="sci-eff">' +
    esc(plainProjectEffect(def.id, party.roster.soldiers[0])) +
    // аудит PR #577: про четвертий слот («Лабораторія» II) інакше гравець не дізнається
    (def.id === LAB_EXTENSION_PROJECT ? t('lab.extNote') : '') +
    '</div>';
  if (r.completed.includes(def.id) || r.active.some((p) => p.id === def.id)) return html + '</div>';
  const price = sciencePrice(def.cost, party.campaign.preset);
  // T.39 / Т.100: «Час ≈ D діб» з наявним потоком; без штату — «Час ≈ P діб, з двома — ⌈P/2⌉»
  const time =
    flow >= 1
      ? t('lab.time', { days: daysText(Math.ceil(def.points / flow)) })
      : t('lab.timeTwo', { days: daysText(def.points), n: Math.ceil(def.points / 2) });
  html += '<div class="meta">' + time + (def.trophies !== undefined ? t('lab.trophyCost', { list: trophyCostText(def) }) : '') + '</div>';
  const why = startBlockReason(party, def);
  html +=
    '<button type="button" class="research" id="btn-start-' +
    i +
    '"' +
    (busy || why !== null ? ' disabled' : '') +
    '>' +
    t('lab.start', { n: price }) +
    '</button>';
  if (why !== null && !busy) html += '<div class="btn-why">' + esc(why) + '</div>';
  return html + '</div>';
}

// Тіло картки «Лабораторії»: actions — «Покращити» з base-view (рівень II, ADR-0208).
export function labCardHtml(party: Party, st: LabCardState, busy: boolean, actions: string): string {
  const group = PROJECT_GROUPS[st.group];
  const pick = pickOf(party, st);
  let tabs = '<div class="rc-tabs" role="tablist">';
  PROJECT_GROUPS.forEach((g, gi) => {
    const n = g.defs.filter((d) => startable(party, d)).length;
    tabs +=
      '<button type="button" role="tab" id="rc-grp-' +
      gi +
      '" aria-selected="' +
      (gi === st.group) +
      '" class="' +
      (gi === st.group ? 'active' : '') +
      '">' +
      t(`lab.group.${g.key}`) +
      (n > 0 ? ' <span class="rc-n">' + n + '</span>' : '') +
      '</button>';
  });
  // п44.3 (ADR-0284, плитка Б): картинка й рядок стану без назви — назва в обраному, підказці й aria-label
  tabs += '</div><div class="rc-tiles pics">';
  for (const def of group.defs) {
    const s = projectState(party, def);
    const tier = TIER_MARK[def.id];
    tabs +=
      '<button type="button" class="rc-tile pic' +
      (def === pick ? ' sel' : '') +
      (s.cls === '' ? '' : ' ' + s.cls) +
      '" id="rc-prj-' +
      def.id +
      '" aria-pressed="' +
      (def === pick) +
      '" title="' +
      esc(projectText(def.id)) +
      '" aria-label="' +
      esc(projectText(def.id) + ', ' + s.text) +
      '">' +
      projectPicHtml(def.id, 52) +
      (tier === undefined ? '' : '<span class="rc-tier" aria-hidden="true">' + tier + '</span>') +
      '<span class="rc-s">' +
      esc(projectTileText(party, def, s)) +
      '</span></button>';
  }
  tabs += '</div>';
  return (
    '<div class="rc rc-lab"><div class="rc-side">' +
    staffHtml(party, st, busy) +
    activeHtml(party) +
    actions +
    '</div><div class="rc-main">' +
    tabs +
    detailHtml(party, pick, busy) +
    '</div></div>'
  );
}

// Дія кнопки картки: true — стан картки чи гри змінено (перемалювати). Помилка ядра — у журнал.
export function labCardClick(party: Party, id: string, st: LabCardState, fail: (e: unknown) => void): boolean {
  const run = (f: () => void): true => {
    try {
      f();
    } catch (e) {
      fail(e);
    }
    return true;
  };
  if (id.startsWith('rc-grp-')) {
    st.group = Number(id.slice(7));
    st.pick = null;
    return true;
  }
  if (id.startsWith('rc-prj-')) {
    st.pick = id.slice(7) as ProjectId;
    return true;
  }
  if (id.startsWith('rc-sci-')) {
    st.staff = st.staff === id.slice(7) ? null : id.slice(7);
    return true;
  }
  if (id.startsWith('btn-fire-')) {
    st.staff = null;
    return run(() => fireScientist(party.research, id.slice(9)));
  }
  if (id === 'btn-hire-scientist' || SCIENTIST_SPECS.some((s) => id === 'btn-hire-' + s)) {
    const spec: ScientistSpec = id === 'btn-hire-scientist' ? 'researcher' : (id.slice(9) as ScientistSpec);
    return run(() => hireScientist(party.econ, party.research, party.campaign.preset, spec));
  }
  if (id.startsWith('btn-start-')) {
    const def = ALL[Number(id.slice(10))];
    st.pick = def.id; // аудит PR #577: обраний лишається — другий клік не запускає наступний протокол
    return run(() => startProject(party.econ, party.research, def.id, party.campaign.preset));
  }
  return false;
}
