// src/ui/next-step.ts
// Т.43 (огляд Т.30, знахідка 1; рішення власника 15.11.2026): рядок «Наступний
// крок» у заголовку геосцени — одна порада за станом партії, перша, умова якої
// виконана (згори вниз). Чиста функція: лише читає стан (ADR-0002 — ядро про
// підказки не знає). Тексти затверджені власником дослівно.
// Т.79 (кандидат 45; рішення власника 19.11.2026): клік по рядку показує, де діяти, —
// відкриває вкладку колонки, прокручує до кнопки, підсвічує її і дає їй фокус; дію
// гравець натискає сам. Порада після витраченого гелю чи гранати — окремий текст
// («поповніть запас»), нижче за «видайте» і «ремонт».
// Т.80 (залишок кандидата 45; рішення власника 20.11.2026): рядок — у заголовку
// «Геосцени»; порада «модуль на складі — встановіть» одразу після «видайте».
// Т.97 (залишки аудитів Т.79–Т.80, кандидат 45): ціль «запустіть місію» — кнопка
// зонда з найменшим вікном (id btn-mission-<зонд>), а не перша активна; на вікнах
// до 940 px префікс «Наступний крок:» заміняє стрілка «→» (варіант В власника 21.11.2026).

import { gateOpen } from '../core/assault';
import { hireCutPct } from '../core/base';
import { forgePrice, sciencePrice } from '../core/campaign';
import { TICK_MINUTES, detectedProbes, missionTargets } from '../core/geo';
import { fighterMaxHp, FIGHTER_REPAIR_COST } from '../core/intercept';
import { HIRE_SCIENTIST_PRICE, PROJECTS } from '../core/research';
import type { Party } from '../core/save';
import { isBankrupt, readySoldiers } from '../core/squad';
import { ITEM_IDS, SoldierItemIdOf, WORKSHOP_CATALOG, isSystemItem, itemUnlocked, type ItemId, equipmentOf } from '../core/workshop';
import { GEAR_ALL_ID, readyToIssue } from './equip-hints';
import { fighterBtnId, fighterReady, gunModuleFighter, inAirCombat } from './panels';
import { incidentBtnId, incidentHoursLeft } from './incidents-panel';
import { secondTargets } from './operations-panel';
import { startBlockReason } from './research-panel';
import { hoursText, regionName } from './text';
import { t as tr } from './i18n';

// п55.5б (Т.543): тексти — словником `guide` (`ns.*`); рядок — префікс і решта, мовою інтерфейсу на мить звертання
const step = (key: Parameters<typeof tr>[0], params?: Parameters<typeof tr>[1]): string => tr('ns.prefix') + tr(key, params);
export const NEXT_STEP = {
  landed: (hours: number): string => step('ns.landed', { hours: hoursText(hours) }),
  get shotDown() {
    return step('ns.shotDown');
  },
  get inAir() {
    return step('ns.inAir');
  },
  get noReady() {
    return step('ns.noReady');
  },
  get order() {
    return step('ns.order');
  },
  get issue() {
    return step('ns.issue');
  },
  get repair() {
    return step('ns.repair');
  },
  get time() {
    return step('ns.time');
  },
  get refill() {
    return step('ns.refill'); // Т.79
  },
  get install() {
    return step('ns.install'); // Т.80
  },
  // п23.8 (ADR-0199; рішення власника, Т.244): інцидент району — одразу після місій зондів
  incident: (region: string, hours: number): string => step('ns.incident', { region, hours: hoursText(hours) }),
  // п27.3 (ADR-0222; 245 (в), рішення власника «Так, ці тексти»): техномант і протокол — у картці «Лабораторії»
  get hireTech() {
    return step('ns.hireTech');
  },
  get protocol() {
    return step('ns.protocol');
  },
  // п34.2 (Т.351, ADR-0267 Т2; 260 (б)): фінальні місії — Брама, печаті й «Серце» другої мети (кнопки — в «Операціях»)
  get gate() {
    return step('ns.gate');
  },
  seal: (region: string): string => step('ns.seal', { region }),
  get heart() {
    return step('ns.heart');
  },
};

// Т.79: куди веде клік по рядку — кнопка: id або селектор (перша активна з кількох, інакше перша).
// п28.2 (ADR-0228 п. 9): вкладок колонки «Загін · Вузол» немає — поля `tab` теж (кнопки видно без перемикання).
export interface StepTarget {
  id?: string;
  selector?: string;
  // п25.4 (ADR-0210): кнопка — у картці приміщення на картині бази; спершу відкрити картку (main.ts, base-view.ts)
  room?: { kind: 'forge'; item: ItemId } | { kind: 'lab'; item?: undefined };
}

export interface NextStep {
  text: string;
  target: StepTarget;
}

// Т.79: витратники — гель і граната зникають, коли їх використано (П11.4).
const CONSUMABLES: readonly ItemId[] = ['medkit', 'grenade'];

// Предмет уже колись виготовлено: подія «produced» у журналі «Кузні» (журнал у сейві).
function everProduced(party: Party, id: ItemId): boolean {
  return party.workshop.log.some((e) => e.type === 'produced' && e.id === id);
}

// Предмет завершеного протоколу, якого зараз ніде немає (ні на складі, ні в черзі
// «Кузні», ні в оперативників, ні на перехоплювачі), а кредитів на нього вистачає.
function canOrderNew(party: Party, id: (typeof ITEM_IDS)[number]): boolean {
  const w = party.workshop;
  if (!itemUnlocked(party.research, id)) return false;
  if (w.store[id] > 0 || w.queue.some((o) => o.id === id)) return false;
  if (id === 'gun-module') {
    // п19.4: модуль «є», коли він уже на кожному перехоплювачі (новому перехоплювачу — новий модуль)
    if (party.intercept.fighters.every((f) => f.gunModule === true)) return false;
  } else if (id === 'armor-plates') {
    if (party.intercept.fighters.every((f) => f.armorPlates === true)) return false; // п59.2: як гарматний модуль
  } else if (isSystemItem(id)) {
    if (party.intercept.fighters.every((f) => f.system !== undefined)) return false; // п67.2: слот «система» зайнятий скрізь; запрацює, коли модулі з'являться в ITEM_IDS (п67.3 додав їх лише в UI «Кузні»)
  } else if (party.roster.soldiers.some((s) => equipmentOf(w, s.id)?.[SoldierItemIdOf(id)] === true)) return false;
  return party.econ.money >= forgePrice(WORKSHOP_CATALOG[id].cost, party.campaign.preset, party.campaign.regions);
}

export interface NextStepContext {
  inBattle: boolean; // тактичний бій (ui.mission)
  gameOver: boolean; // банкрутство
}

// null — рядок прихований: бій, повітряний бій, партію програно, кампанію завершено.
// Банкрутство перевіряється і тут: main.ts виставляє gameOver лише на тіку, а стан
// «боєготових немає і на вербування бракує» настає одразу після витрати — порада
// «вербуйте або чекайте» вела б до програшу (аудит PR #339).
export function nextStepText(party: Party, ctx: NextStepContext): string | null {
  return nextStep(party, ctx)?.text ?? null;
}

const order = (id: ItemId): StepTarget => ({ id: 'btn-order-' + id, room: { kind: 'forge', item: id } });
// Т.97: кнопка «Запустити місію» конкретного зонда (id ставить renderOperations (src/ui/operations-panel.ts, п28.2))
const mission = (probeId: string): StepTarget => ({ id: 'btn-mission-' + probeId });

// Т.97 (варіант В власника 21.11.2026): префікс — окремим span, щоб CSS на вікнах
// до 940 px ховав його і ставив стрілку «→» перед рештою; textContent рядка — повний
// текст поради, aria-label — теж (читач екрана чує «Наступний крок: …» на будь-якому вікні).
export const nextStepPrefix = (): string => tr('ns.prefix');

export function renderNextStep(btn: HTMLElement, text: string | null): void {
  btn.replaceChildren();
  btn.classList.toggle('hidden', text === null);
  if (text === null) {
    btn.removeAttribute('aria-label');
    return;
  }
  btn.setAttribute('aria-label', text);
  const pre = nextStepPrefix();
  const hasPrefix = text.startsWith(pre);
  const rest = document.createElement('span');
  rest.className = 'ns-rest';
  rest.textContent = hasPrefix ? text.slice(pre.length) : text;
  if (!hasPrefix) {
    btn.append(rest);
    return;
  }
  const prefix = document.createElement('span');
  prefix.className = 'ns-prefix';
  prefix.textContent = pre;
  btn.append(prefix, rest);
}

// п27.3 (245 (в)): штату немає, а протоколи лишились і на найм вистачає — «найміть»; штат є, протоколів у роботі
// немає, а якийсь можна почати зараз (startBlockReason — та сама перевірка, що вимикає кнопку) — «почніть».
function labStep(party: Party): NextStep | null {
  const r = party.research;
  const room = { kind: 'lab' as const };
  if (r.scientists.length === 0) {
    const left = PROJECTS.some((d) => !r.completed.includes(d.id));
    if (!left || party.econ.money < sciencePrice(HIRE_SCIENTIST_PRICE, party.campaign.preset)) return null;
    return { text: NEXT_STEP.hireTech, target: { selector: '#bv-card .rc-hire button', room } };
  }
  if (r.active.length > 0 || !PROJECTS.some((d) => startBlockReason(party, d) === null)) return null;
  return { text: NEXT_STEP.protocol, target: { selector: '#bv-card [id^="btn-start-"]', room } };
}

export function nextStep(party: Party, ctx: NextStepContext): NextStep | null {
  if (ctx.inBattle || ctx.gameOver || inAirCombat(party) || party.campaign.status !== 'триває') return null;
  if (isBankrupt(party.econ, party.roster, party.campaign.preset, party.campaign.regions, hireCutPct(party.base))) return null;
  const ready = readySoldiers(party.roster).length;
  const fighters = party.intercept.fighters;
  const targets = missionTargets(party.geo);
  if (ready > 0) {
    const landed = targets.filter((u) => u.status === 'приземлився');
    if (landed.length > 0) {
      // Т.97: та сама кнопка, чиє вікно в тексті, — зонд з найменшим вікном (перший з рівних)
      const soonest = landed.reduce((a, u) => (u.landedTicksLeft < a.landedTicksLeft ? u : a));
      return { text: NEXT_STEP.landed((soonest.landedTicksLeft * TICK_MINUTES) / 60), target: mission(soonest.id) };
    }
    const shot = targets.find((u) => u.status === 'збитий');
    if (shot !== undefined) return { text: NEXT_STEP.shotDown, target: mission(shot.id) };
    // п23.8 (ADR-0199): інцидент з найменшим вікном (перший з рівних); кнопка — у панелі «Операції» (п28.2)
    const incidents = party.campaign.incidents.list;
    if (incidents.length > 0) {
      const inc = incidents.reduce((a, i) => (i.expiresAt < a.expiresAt ? i : a));
      return {
        text: NEXT_STEP.incident(regionName(inc.region), incidentHoursLeft(inc, party.geo.minute)),
        target: { id: incidentBtnId(inc) },
      };
    }
  }
  // п19.4: зонд у повітрі, якого ще ніхто не переслідує, і хоч один боєготовий перехоплювач
  const chased = new Set(fighters.filter((f) => f.status === 'погоня' || f.status === 'бій').map((f) => f.targetId));
  const flying = detectedProbes(party.geo).some((u) => u.status === 'летить' && !chased.has(u.id));
  if (flying && fighters.some(fighterReady)) return { text: NEXT_STEP.inAir, target: { selector: '#ops button.intercept' } };
  if (ready === 0) return { text: NEXT_STEP.noReady, target: { id: 'btn-hire' } };
  const toOrder = ITEM_IDS.filter((id) => canOrderNew(party, id));
  const fresh = toOrder.find((id) => !CONSUMABLES.includes(id) || !everProduced(party, id));
  if (fresh !== undefined) return { text: NEXT_STEP.order, target: order(fresh) };
  if (readyToIssue(party) > 0) return { text: NEXT_STEP.issue, target: { id: GEAR_ALL_ID } };
  // Т.80: модуль на складі — одразу після «видайте» (рішення власника 20.11.2026)
  // п19.4: кнопки перехоплювачів — у середній колонці (без вкладки): ціль — картка першого, кому треба
  const gun = gunModuleFighter(party);
  if (gun !== null) return { text: NEXT_STEP.install, target: { id: fighterBtnId('btn-gun-install', gun) } };
  // ремонт радимо, лише коли кнопка «Ремонт» активна (кредитів вистачає) — аудит PR #339
  const damaged = fighters.find((f) => f.status === 'на базі' && f.hp < fighterMaxHp(f));
  if (damaged !== undefined && party.econ.money >= FIGHTER_REPAIR_COST)
    return { text: NEXT_STEP.repair, target: { id: fighterBtnId('btn-repair', damaged) } };
  // Т.79: витратник, що вже був і закінчився, — нижче за «видайте» і «ремонт»
  if (toOrder.length > 0) return { text: NEXT_STEP.refill, target: order(toOrder[0]) };
  // п34.2 (Т.351, ADR-0267 Т2): фінальна місія без вікна часу — після спорядження й ремонту, перед «Лабораторією»
  if (gateOpen(party)) return { text: NEXT_STEP.gate, target: { id: 'btn-gate' } };
  const second = secondTargets(party).at(0);
  if (second === 'серце') return { text: NEXT_STEP.heart, target: { id: 'btn-heart' } };
  if (second !== undefined) return { text: NEXT_STEP.seal(regionName(second)), target: { id: 'btn-seal-' + second } };
  // п27.3 (ADR-0222; 245 (в)): лабораторія простоює — нижче за все, крім «рухайте час»; кнопка — у картці «Лабораторії»
  const lab = labStep(party);
  if (lab !== null) return lab;
  return { text: NEXT_STEP.time, target: { id: 'btn-event' } };
}

// Вузол цілі: перша ввімкнена кнопка, інакше перша; undefined — такої немає
export function stepTargetNode(target: StepTarget): HTMLElement | undefined {
  const found =
    target.id !== undefined
      ? [document.getElementById(target.id)].filter((e): e is HTMLElement => e !== null)
      : Array.from(document.querySelectorAll<HTMLElement>(target.selector ?? ''));
  return found.find((e) => !(e as HTMLButtonElement).disabled) ?? found.at(0);
}

// Т.79: клік по рядку — прокрутка до кнопки, підсвітка (CSS-анімація
// .step-target, без таймерів; знімається на animationend чи blur) і фокус. Повертає кнопку або null, якщо її немає.
// п24.4 (ADR-0203): `reveal` — відкрити вкладку смуги геосцени на дотику, де лежить кнопка (до прокрутки).
// ADR-0364 п. 11: на вкладках панель «Ангар» чи картка машини буває вищою за місце між шапкою й смугою вкладок (його лишають
// scroll-margin у touch.css) — тоді видно її верх, а не середину; без цих полів — завжди центр
function tallerThanView(t: HTMLElement): boolean {
  const cs = getComputedStyle(t);
  const margins = (parseFloat(cs.scrollMarginTop) || 0) + (parseFloat(cs.scrollMarginBottom) || 0);
  return margins > 0 && t.getBoundingClientRect().height + margins > window.innerHeight;
}

export function showStepTarget(target: StepTarget, reveal: (t: HTMLElement) => void = () => {}): HTMLElement | null {
  const t = stepTargetNode(target);
  if (t === undefined) return null;
  reveal(t);
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: jsdom тестів не має scrollIntoView
  t.scrollIntoView?.({ block: tallerThanView(t) ? 'start' : 'center' }); // центр — рамка спалаху не обрізається краєм вікна (аудит PR #393)
  t.classList.remove('step-target');
  void t.offsetWidth; // перезапуск анімації на повторний клік
  t.classList.add('step-target');
  // клас знімається після спалахів або з втратою фокусу: статичні кнопки (#btn-event, #btn-hire)
  // панелі не перемальовують, і рамка prefers-reduced-motion лишалась би назавжди (аудит PR #393)
  const clear = (): void => t.classList.remove('step-target');
  t.addEventListener('animationend', clear, { once: true });
  t.addEventListener('blur', clear, { once: true });
  t.focus({ preventScroll: true });
  return t;
}
