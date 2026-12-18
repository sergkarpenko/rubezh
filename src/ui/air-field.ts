// src/ui/air-field.ts — поле перехоплення (п62.2, Т.607, ADR-0322): повітряний бій — вікно поверх геосцени. Відкривається
// само, коли машина в бою; закривається після кінця бою «На мапу» чи Esc. Шар відображення: стан — з `InterceptState` і
// `intercept.log`, хід — `interceptRound` ядра; без `Math.random()`, `state.rng` і годинника. п62.3 (Т.608): машина ліворуч і
// зонд праворуч — кадри аркушів Gemini, тло — нічне небо й місто кодом (`air-sky.ts`), HP смугами, бюст і модулі. Ефекти — п62.4.

import {
  FIGHTER_MAX_HP,
  PROBE_INTERCEPT_HP,
  RANGE_PROFILES,
  fighterInBattle,
  fighterMaxHp,
  interceptRound,
  pilotOdds,
  pilotRank,
  type InterceptChoice,
  type InterceptEvent,
  type InterceptRange,
} from '../core/intercept';
import type { GeoEvent, ProbeKind } from '../core/geo';
import type { Party } from '../core/save';
import { el } from './dom';
import { t } from './i18n';
import { rangeName } from './fighter-texts';
import { probeKindText, callsignText } from './core-names';
import { pilotBustHtml, pilotStarsText, platesIconHtml } from './pilot';
import { itemIconHtml } from './item-icon';
import { hpColor } from './panels';
import { airSkySvg } from './air-sky';
import { GEO_ICON_ORDER, type Anim } from '../core/render-core';
import { canvasPalette } from '../render-theme';
import fighterCardsUrl from '../../assets/fighter-cards.png';
import geoIconsUrl from '../../assets/geo-icons.png';
import { probeNo } from './text';
import { errorText } from './rule-text';

const AIR_RANGES: readonly InterceptRange[] = ['далека', 'середня', 'впритул'];
const CHOICES: readonly InterceptChoice[] = [...AIR_RANGES, 'відступ'];
const KEY_CHOICE: Record<string, InterceptChoice> = { '1': 'далека', '2': 'середня', '3': 'впритул', '0': 'відступ' };

export type AirResult = 'shot' | 'retreat' | 'damaged' | 'lost';
const RESULT_KEY = { retreat: 'air.res.retreat', damaged: 'air.res.damaged', lost: 'air.res.lost' } as const;

// Що показує поле: відстань — вибір останнього раунду бою (до першого — «далека»), шанси — за званням, result null — бій іде.
export interface AirFieldView {
  fighterId: number;
  callsign: string;
  rank: number;
  gun: boolean; // встановлені модулі — значками, як у «Ангарі»
  plates: boolean;
  fighterHp: number;
  fighterMax: number;
  probeId: string;
  probeKind: ProbeKind | null; // зонд зник з радара — тип невідомий
  probeHp: number;
  probeMax: number | null;
  round: number;
  range: InterceptRange;
  odds: Record<InterceptRange, number>; // 0..1
  result: AirResult | null;
}

// Події бою машини `id` від її останнього `intercept_engage`; з однією машиною події без тегу `fighter` (п19.3).
function battleEvents(p: Party, id: number): InterceptEvent[] | null {
  const log = p.intercept.log;
  const mine = (e: InterceptEvent): boolean => e.fighter === undefined || e.fighter === id;
  for (let i = log.length - 1; i >= 0; i--) {
    if (log[i].type === 'intercept_engage' && mine(log[i])) return log.slice(i).filter(mine);
  }
  return null;
}

function resultOf(events: readonly InterceptEvent[]): AirResult | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === 'probe_shot_down') return 'shot';
    if (e.type === 'intercept_break_off') return 'retreat';
    if (e.type === 'intercept_aborted') return e.reason === 'probe_lost' ? 'lost' : 'damaged';
  }
  return null;
}

// Чиста функція: стан поля для машини `id` з партії й журналу перехоплень; null — у машини не було бою.
export function airFieldView(p: Party, id: number): AirFieldView | null {
  const f = p.intercept.fighters.find((x) => x.id === id);
  if (f === undefined) return null;
  // машина в бою без `intercept_engage` у журналі (стан зібрано в обхід погоні) — зонд і раунд зі стану ядра:
  // поле відкривається завжди, коли час стоїть через бій
  const events = battleEvents(p, id) ?? (f.status === 'бій' ? [] : null);
  if (events === null) return null;
  const engage = events[0] as Extract<InterceptEvent, { type: 'intercept_engage' }> | undefined;
  const probeId = engage?.probeId ?? p.intercept.activeProbeId ?? f.targetId ?? '?';
  let round = events.length > 0 ? 0 : p.intercept.round;
  let range: InterceptRange = 'далека';
  for (const e of events) {
    if (e.type !== 'intercept_round') continue;
    round = e.round;
    if (e.choice !== 'відступ') range = e.choice;
  }
  const probe = p.geo.probes.find((u) => u.id === probeId);
  const rank = pilotRank(f.pilot.downed);
  const odds = { далека: 0, середня: 0, впритул: 0 };
  for (const r of AIR_RANGES) odds[r] = pilotOdds(RANGE_PROFILES[r], rank).fighterHitChance;
  return {
    fighterId: id,
    callsign: f.pilot.callsign,
    rank,
    gun: f.gunModule === true,
    plates: f.armorPlates === true,
    fighterHp: f.hp,
    fighterMax: fighterMaxHp(f),
    probeId,
    probeKind: probe?.kind ?? null,
    probeHp: p.intercept.probeHp[probeId] ?? 0,
    probeMax: probe ? PROBE_INTERCEPT_HP[probe.kind] : null,
    round,
    range,
    odds,
    result: f.status === 'бій' ? null : resultOf(events),
  };
}

export interface AirFieldDeps {
  getParty(): Party | null; // партія на екрані гри; null — стартовий екран
  hiddenUnder(): boolean; // бій загону — поле чекає під ним
  blocked(): boolean; // інше вікно поверх поля — кнопки й клавіші не діють
  journal(text: string, cls: string): void;
  renderAll(): void; // після «На мапу» — і відкладені кадри мапи (`release`)
}

export interface AirField {
  render(): void;
  isOpen(): boolean; // поле показане чи чекає під боєм загону
  // кадри мапи цього бою (ADR-0322 п. 8): трасери й збиття — лише на полі ('drop'), політ до ангара — після
  // «На мапу» ('defer'); null — подія не цього поля
  hold(e: GeoEvent): 'drop' | 'defer' | null;
  onKey(ev: KeyboardEvent): void;
  park(anims: Anim[]): void; // відкласти кадри мапи ('defer') до «На мапу»
  release(): Anim[]; // поле закрито — відкладені кадри (раз); інша партія — кадри старої не грають
}

export function createAirField(deps: AirFieldDeps): AirField {
  const box = el('air-field');
  let openId: number | null = null;
  let openParty: Party | null = null;
  let parked: Anim[] = [];

  const visible = (): boolean => !box.classList.contains('hidden');

  function close(): void {
    const p = deps.getParty();
    if (p === null || openId === null || fighterInBattle(p.intercept) !== null) return;
    openId = null;
    box.classList.add('hidden');
    deps.renderAll();
    document.getElementById('btn-event')?.focus(); // фокус — на геосцену, не в сховане вікно
  }

  function choose(c: InterceptChoice): void {
    const p = deps.getParty();
    if (p === null || deps.blocked() || fighterInBattle(p.intercept) === null) return;
    try {
      interceptRound(p.intercept, p.geo, c, p.econ, p.campaign.preset, p.roster, p.campaign.regions);
    } catch (e) {
      deps.journal('✗ ' + errorText(e), 'lose');
    }
    deps.renderAll();
  }

  el<HTMLButtonElement>('btn-air-close').onclick = close;
  const acts = el('air-actions');
  const buttons = CHOICES.map((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'intercept-range';
    b.dataset.choice = c;
    b.onclick = () => choose(c);
    acts.appendChild(b);
    return b;
  });

  // смуга HP по поділці на одиницю, як у «Ангарі»: поділки понад `base` (бронеплити) — своїм кольором
  function hpBar(box: HTMLElement, hp: number, max: number, base: number, label: string): void {
    const bar = document.createElement('span');
    bar.className = 'air-hp';
    bar.style.color = hpColor(hp, max);
    for (let i = 0; i < max; i++) {
      const s = document.createElement('s');
      s.className = (i < hp ? 'on' : '') + (i >= base ? ' pl' : '');
      bar.appendChild(s);
    }
    const num = document.createElement('span');
    num.textContent = label;
    box.replaceChildren(bar, num);
  }

  let skyKey = '';
  function paintSky(seed: number, round: number): void {
    const pal = canvasPalette();
    const key = seed + ':' + round + ':' + pal.bg; // тло тем різне — і ключ різний
    if (key === skyKey) return;
    skyKey = key;
    el('air-sky').innerHTML = airSkySvg(seed, round, pal); // розмітка — лише з чисел і кольорів палітри
  }

  function paintUnits(p: Party, v: AirFieldView): void {
    const ship = el('air-ship');
    ship.style.backgroundImage = 'url("' + fighterCardsUrl + '")';
    ship.classList.toggle('hurt', v.fighterHp < v.fighterMax);
    const f = p.intercept.fighters.find((x) => x.id === v.fighterId);
    el('air-bust').innerHTML = f === undefined ? '' : pilotBustHtml(f, 28, 'air-cp-');
    hpBar(el('air-fighter-hp'), v.fighterHp, v.fighterMax, FIGHTER_MAX_HP, 'HP ' + v.fighterHp + '/' + v.fighterMax);
    el('air-mods').innerHTML = (v.gun ? itemIconHtml('gun-module', 20) : '') + (v.plates ? platesIconHtml(20, false) : ''); // з назвою для читалок
    const probe = el('air-probe-pic');
    probe.classList.toggle('hidden', v.probeKind === null);
    probe.style.backgroundImage = 'url("' + geoIconsUrl + '")';
    const cell = GEO_ICON_ORDER.indexOf(v.probeKind === 'збирач' ? 'harvester' : 'scout');
    probe.dataset.cell = String(cell);
    probe.style.backgroundPosition = (cell / (GEO_ICON_ORDER.length - 1)) * 100 + '% 0';
    const max = v.probeMax ?? v.probeHp;
    hpBar(el('air-probe-hp'), v.probeHp, max, max, 'HP ' + v.probeHp + (v.probeMax === null ? '' : '/' + v.probeMax));
  }

  function paint(p: Party, v: AirFieldView): void {
    paintSky(p.seed, v.round);
    paintUnits(p, v);
    const kind = v.probeKind === null ? '' : probeKindText(v.probeKind) + ' ';
    el('air-title').textContent = t('air.title', { probe: kind + probeNo(v.probeId) });
    el('air-round').textContent = t('air.round', { n: v.round });
    for (const s of el('air-scale').querySelectorAll<HTMLElement>('[data-range]')) {
      s.classList.toggle('on', s.dataset.range === v.range);
      s.textContent = rangeName(s.dataset.range as InterceptRange);
    }
    el('air-stage').dataset.range = v.range;
    el('air-pilot').textContent = t('shell.quoted', { s: callsignText(v.callsign) }) + ' ' + pilotStarsText(v.rank);
    el('air-probe').textContent = kind + probeNo(v.probeId);
    // вікно поверх поля кнопок не вимикає (воно закривається й без renderAll) — choose і onKey перевіряють blocked самі
    const over = v.result !== null;
    for (const b of buttons) {
      const c = b.dataset.choice as InterceptChoice;
      const name = rangeName(c);
      const label = name.charAt(0).toUpperCase() + name.slice(1);
      b.textContent = c === 'відступ' ? label : t('air.btn', { range: label, p: Math.round(v.odds[c] * 100) });
      b.disabled = over;
    }
    acts.classList.toggle('hidden', over);
    const res = el('air-result');
    const text = v.result === null ? '' : v.result === 'shot' ? t('air.res.shot', { no: probeNo(v.probeId) }) : t(RESULT_KEY[v.result]);
    if (res.textContent !== text) res.textContent = text;
    el('air-done').classList.toggle('hidden', !over);
    el('btn-air-close').textContent = t('air.toMap');
    el<HTMLButtonElement>('btn-air-close').disabled = !over;
  }

  function render(): void {
    const p = deps.getParty();
    if (p !== openParty) [openId, parked] = [null, []]; // нова партія чи сейв — поле й кадри попередньої не тримаємо
    openParty = p;
    const fighting = p === null ? null : fighterInBattle(p.intercept);
    if (fighting !== null) openId = fighting.id;
    const v = p === null || openId === null ? null : airFieldView(p, openId);
    if (p === null || v === null) {
      openId = null;
      box.classList.add('hidden');
      return;
    }
    const wasHidden = !visible();
    box.classList.toggle('hidden', deps.hiddenUnder());
    paint(p, v);
    if (wasHidden && visible()) (buttons.find((b) => !b.disabled) ?? el('btn-air-close')).focus();
    else if (v.result !== null && visible() && box.contains(document.activeElement) && document.activeElement !== el('btn-air-close'))
      el('btn-air-close').focus();
  }

  function onKey(ev: KeyboardEvent): void {
    if (!visible() || deps.blocked() || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const c = KEY_CHOICE[ev.key] as InterceptChoice | undefined;
    if (c === undefined) return;
    ev.preventDefault();
    const b = buttons[CHOICES.indexOf(c)];
    if (!b.disabled) b.click();
  }

  function hold(e: GeoEvent): 'drop' | 'defer' | null {
    if (openId === null) return null;
    const f = (e as { fighter?: number }).fighter;
    if (f !== undefined && f !== openId) return null;
    if (e.type === 'intercept_round' || e.type === 'probe_shot_down') return 'drop';
    if (e.type === 'fighter_returned') return 'defer';
    return null;
  }

  const release = (): Anim[] => (openId === null ? parked.splice(0) : []);
  return { render, isOpen: () => openId !== null, hold, onKey, park: (a) => parked.push(...a), release };
}
