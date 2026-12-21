// src/ui/air-field.ts — поле перехоплення (п62.2, Т.607, ADR-0322): повітряний бій — вікно поверх геосцени. Відкривається
// само, коли машина в бою; закривається після кінця бою «На мапу» чи Esc. Шар відображення: стан — з `InterceptState` і
// `intercept.log`, хід — `interceptRound` ядра; без `Math.random()`, `state.rng` і годинника. п62.3 (Т.608): машина ліворуч і
// зонд праворуч — кадри аркушів Gemini, тло — нічне небо й місто кодом (`air-sky.ts`), HP смугами, бюст і модулі. п62.4
// (Т.609): ефекти раунду (`air-fx.ts`) — поки йдуть, кнопки вимкнені; дим на машині з HP ≤ половини; раунд — читалці.
// п62.5 (Т.610): звук раунду й репліка пілота хмаркою (`air-voice.ts`) — лише для щойно зіграного раунду.

import type { SystemItemId } from '../core/workshop';
import {
  FIGHTER_MAX_HP,
  PROBE_INTERCEPT_HP,
  RANGE_PROFILES,
  fighterInBattle,
  fighterMaxHp,
  interceptRound,
  pilotOdds,
  pilotLevel,
  pilotSkills,
  type InterceptChoice,
  type InterceptEvent,
  type InterceptRange,
  type Fighter,
} from '../core/intercept';
import type { GeoEvent, ProbeKind } from '../core/geo';
import type { Party } from '../core/save';
import { el } from './dom';
import { t } from './i18n';
import { rangeName } from './fighter-texts';
import { probeKindText, callsignText } from './core-names';
import { fighterBaseHp, pilotBustHtml, pilotStarsText, platesIconHtml, skillIconHtml } from './pilot';
import { itemIconHtml } from './item-icon';
import { hpColor } from './panels';
import { airSkySvg } from './air-sky';
import { GEO_ICON_ORDER, type Anim } from '../core/render-core';
import { canvasPalette } from '../render-theme';
import fighterCardsUrl from '../../assets/fighter-cards.png';
import fighterSystemsUrl from '../../assets/fighter-systems.png'; // #1121: машина зі щоглою чи форсажем — кадр як у картці «Ангара»
import geoIconsUrl from '../../assets/geo-icons.png';
import { probeNo } from './text';
import { errorText } from './rule-text';
import { clearFx, endClasses, playRound, roundSay, type RoundEvent } from './air-fx';
import { airBarkKey, airCues } from './air-voice';
import type { SoundName } from './audio';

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
  system: SystemItemId | null; // п67.3: модуль слота «система» — значком поруч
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
  battle: number; // індекс `intercept_engage` бою в `intercept.log` (−1 — без нього): новий бій — ефекти з нуля
  last: RoundEvent | null; // останній раунд бою — ефекти й рядок для читалки
  // п69.3 (Т.662, ADR-0332): ланка — `fighterId` стріляв в останньому раунді (до першого — ведучий); `role` — його
  // позначка; `wing` — ведений поруч, поки обидва в бою (після виходу ведучого ведений б'ється сам, без пари)
  leadId: number;
  role: 'lead' | 'wingman' | null;
  wing: AirWingView | null;
}

export interface AirWingView {
  id: number;
  callsign: string;
  rank: number;
  system: SystemItemId | null;
  hp: number;
  max: number;
}

const systemOf = (f: Fighter): SystemItemId | null =>
  f.system === 'mast' ? 'sensor-mast' : f.system === 'afterburner' ? 'afterburner' : null;

// Події бою машини `id` від її останнього `intercept_engage`; з однією машиною події без тегу `fighter` (п19.3).
// п69.3: бій ланки — зближення ведучого з полем `wing`; події обох машин ланки.
function battleEvents(p: Party, id: number): { at: number; events: InterceptEvent[]; wing?: number } | null {
  const log = p.intercept.log;
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e.type !== 'intercept_engage' || (e.fighter !== undefined && e.fighter !== id && e.wing !== id)) continue;
    const ids = [e.fighter, e.wing];
    return { at: i, events: log.slice(i).filter((x) => x.fighter === undefined || ids.includes(x.fighter)), wing: e.wing };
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
  const found = battleEvents(p, id) ?? (f.status === 'бій' ? { at: -1, events: [] } : null);
  if (found === null) return null;
  const events = found.events;
  const engage = events[0] as Extract<InterceptEvent, { type: 'intercept_engage' }> | undefined;
  const probeId = engage?.probeId ?? p.intercept.activeProbeId ?? f.targetId ?? '?';
  let round = events.length > 0 ? 0 : p.intercept.round;
  let range: InterceptRange = 'далека';
  let last: RoundEvent | null = null;
  for (const e of events) {
    if (e.type !== 'intercept_round') continue;
    [round, last] = [e.round, e];
    if (e.choice !== 'відступ') range = e.choice;
  }
  // п69.3: хто на полі головний — той, хто стріляв в останньому раунді (до першого — ведучий); пара — поки раунди веде ведучий
  const leadId = engage?.fighter ?? id;
  const byId = (x: number | undefined): Fighter | undefined => p.intercept.fighters.find((g) => g.id === x);
  const main = byId(last?.fighter ?? leadId) ?? f;
  const partner = found.wing !== undefined && main.id === leadId ? byId(found.wing) : undefined;
  const probe = p.geo.probes.find((u) => u.id === probeId);
  const rank = pilotLevel(main.pilot); // п68.2 (ADR-0331): звання — з досвіду, шанси — з навичок, як у ядрі
  // шанси кнопок — машини, що стрілятиме наступним раундом (після виходу ведучого — веденого)
  const next = fighterInBattle(p.intercept);
  const skills = pilotSkills((next !== null && (next.id === leadId || next.id === found.wing) ? next : main).pilot);
  const odds = { далека: 0, середня: 0, впритул: 0 };
  for (const r of AIR_RANGES) odds[r] = pilotOdds(RANGE_PROFILES[r], skills).fighterHitChance;
  return {
    fighterId: main.id,
    callsign: main.pilot.callsign,
    rank,
    gun: main.gunModule === true,
    plates: main.armorPlates === true,
    system: systemOf(main),
    fighterHp: main.hp,
    fighterMax: fighterMaxHp(main),
    probeId,
    probeKind: probe?.kind ?? null,
    probeHp: p.intercept.probeHp[probeId] ?? 0,
    probeMax: probe ? PROBE_INTERCEPT_HP[probe.kind] : null,
    round,
    range,
    odds,
    result: f.status === 'бій' ? null : resultOf(events),
    battle: found.at,
    last,
    leadId,
    role: found.wing === undefined ? null : main.id === leadId ? 'lead' : 'wingman',
    wing:
      partner === undefined
        ? null
        : {
            id: partner.id,
            callsign: partner.pilot.callsign,
            rank: pilotLevel(partner.pilot),
            system: systemOf(partner),
            hp: partner.hp,
            max: fighterMaxHp(partner),
          },
  };
}

export interface AirFieldDeps {
  getParty(): Party | null; // партія на екрані гри; null — стартовий екран
  hiddenUnder(): boolean; // бій загону — поле чекає під ним
  blocked(): boolean; // інше вікно поверх поля — кнопки й клавіші не діють
  journal(text: string, cls: string): void;
  renderAll(): void; // після «На мапу» — і відкладені кадри мапи (`release`)
  reducedMotion?(): boolean; // «менше руху» (ADR-0125): без ефектів, кнопки — одразу
  // п62.5 (ADR-0322 п. 6–7): звук поля (вимкнений «Звук» — нічого не грає сам `Sound.play`) і тумблер «Репліки»
  sound?(name: SoundName): void;
  barks?(): boolean;
}

// Скільки хмарка репліки на полі (як у бою, ADR-0318 п. 1).
const AIR_BARK_MS = 1500;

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
  let openIds: number[] = []; // п69.3: машини бою на полі — ведучий і ведений (події обох — кадри поля)
  let openParty: Party | null = null;
  let parked: Anim[] = [];
  // ефекти (п62.4): бій на екрані (машина:бій), показаний раунд і результат, ефект іде — кнопки вимкнені до таймера
  let fxKey = '';
  let fxShown = '';
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastChoice: InterceptChoice | null = null;
  const stage = el('air-stage');
  // п62.5: звуки раунду — у мить свого ефекту; хмарка — до AIR_BARK_MS чи до наступного раунду
  let cueTimers: ReturnType<typeof setTimeout>[] = [];
  let barkTimer: ReturnType<typeof setTimeout> | null = null;

  const visible = (): boolean => !box.classList.contains('hidden');

  function close(): void {
    const p = deps.getParty();
    if (p === null || openId === null || busy || fighterInBattle(p.intercept) !== null) return;
    openId = null;
    box.classList.add('hidden');
    deps.renderAll();
    document.getElementById('btn-event')?.focus(); // фокус — на геосцену, не в сховане вікно
  }

  function choose(c: InterceptChoice): void {
    const p = deps.getParty();
    if (p === null || busy || deps.blocked() || fighterInBattle(p.intercept) === null) return;
    lastChoice = c;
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

  // кадр машини: аркуш і клітинка за модулем слота й пошкодженням (як у «Ангарі»); п69.3 — і для веденого
  function paintShip(ship: HTMLElement, system: SystemItemId | null, hp: number, max: number): void {
    ship.style.backgroundImage = 'url("' + (system !== null ? fighterSystemsUrl : fighterCardsUrl) + '")';
    ship.classList.toggle('sys-mast', system === 'sensor-mast');
    ship.classList.toggle('sys-afterburner', system === 'afterburner');
    ship.classList.toggle('hurt', hp < max);
    ship.classList.toggle('smoke', hp * 2 <= max); // ADR-0322 п. 5: дим з HP ≤ половини
  }

  // п69.3 (ADR-0332, макет t660/): ведений — менший кадр і стисла картка (бюст 22 px, позначка, позивний, звання, HP)
  function paintWing(p: Party, w: AirWingView | null): void {
    const box = el('air-wing');
    box.classList.toggle('hidden', w === null);
    el('air-stage').classList.toggle('air-pair', w !== null);
    // хмарка репліки — біля веденого (під карткою ведучого в ланці місця немає), без ланки — під карткою машини
    const bark = el('air-bark');
    if (w !== null && bark.parentElement !== box) box.appendChild(bark);
    if (w === null && bark.parentElement === box) el('air-ship').after(bark);
    if (w === null) return;
    paintShip(el('air-wing-ship'), w.system, w.hp, w.max);
    const f = p.intercept.fighters.find((x) => x.id === w.id);
    el('air-wing-bust').innerHTML = f === undefined ? '' : pilotBustHtml(f, 22, 'air-wp-');
    el('air-wing-pilot').textContent =
      t('fighter.wingman') + ' ' + t('shell.quoted', { s: callsignText(w.callsign) }) + ' ' + pilotStarsText(w.rank);
    hpBar(el('air-wing-hp'), w.hp, w.max, f === undefined ? FIGHTER_MAX_HP : fighterBaseHp(f), 'HP ' + w.hp + '/' + w.max);
  }

  function paintUnits(p: Party, v: AirFieldView): void {
    paintShip(el('air-ship'), v.system, v.fighterHp, v.fighterMax);
    paintWing(p, v.wing);
    const f = p.intercept.fighters.find((x) => x.id === v.fighterId);
    el('air-bust').innerHTML = f === undefined ? '' : pilotBustHtml(f, 28, 'air-cp-');
    hpBar(
      el('air-fighter-hp'),
      v.fighterHp,
      v.fighterMax,
      f === undefined ? FIGHTER_MAX_HP : fighterBaseHp(f),
      'HP ' + v.fighterHp + '/' + v.fighterMax
    );
    el('air-mods').innerHTML =
      (v.gun ? itemIconHtml('gun-module', 20) : '') +
      (v.plates ? platesIconHtml(20, false) : '') +
      (v.system !== null ? itemIconHtml(v.system, 20) : '') + // з назвою для читалок
      (f?.pilot.skills ?? []).map((s) => skillIconHtml(s, 20, false)).join(''); // п68.3 (ADR-0331): обрані навички пілота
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
    stage.dataset.range = v.range;
    const ends = endClasses(v.result);
    for (const c of ['end-down', 'end-leave', 'end-gone']) stage.classList.toggle(c, ends.includes(c));
    const role = v.role === null ? '' : t(v.role === 'lead' ? 'fighter.lead' : 'fighter.wingman') + ' '; // п69.3
    el('air-pilot').textContent = role + t('shell.quoted', { s: callsignText(v.callsign) }) + ' ' + pilotStarsText(v.rank);
    el('air-probe').textContent = kind + probeNo(v.probeId);
    // вікно поверх поля кнопок не вимикає (воно закривається й без renderAll) — choose і onKey перевіряють blocked самі
    const over = v.result !== null;
    for (const b of buttons) {
      const c = b.dataset.choice as InterceptChoice;
      const name = rangeName(c);
      const label = name.charAt(0).toUpperCase() + name.slice(1);
      b.textContent = c === 'відступ' ? label : t('air.btn', { range: label, p: Math.round(v.odds[c] * 100) });
    }
    // кінець бою — після ефекту раунду: рядок результату й «На мапу» (і Esc) з'являються, коли зонд упав чи відійшов;
    // аудит PR #1052: поки ефект іде, дії — aria-disabled, не disabled: фокус лишається на кнопці всередині вікна
    const done = over && !busy;
    for (const b of buttons) {
      b.disabled = done;
      b.setAttribute('aria-disabled', String(over || busy));
    }
    acts.classList.toggle('hidden', done);
    const res = el('air-result');
    const text = !done ? '' : v.result === 'shot' ? t('air.res.shot', { no: probeNo(v.probeId) }) : t(RESULT_KEY[v.result!]);
    if (res.textContent !== text) res.textContent = text;
    el('air-done').classList.toggle('hidden', !done);
    el('btn-air-close').textContent = t('air.toMap');
    el<HTMLButtonElement>('btn-air-close').disabled = !done;
  }

  function stopFx(): void {
    if (timer !== null) clearTimeout(timer);
    [timer, busy] = [null, false];
  }

  // Тиша: звуки раунду, що ще не прозвучали, і хмарка — геть: новий раунд, новий бій, інша партія, поле закрито чи
  // показано знову (з-під бою загону; поки воно сховане під боєм, таймери йдуть, звук граємо).
  function hush(): void {
    for (const c of cueTimers) clearTimeout(c);
    cueTimers = [];
    if (barkTimer !== null) clearTimeout(barkTimer);
    barkTimer = null;
    const b = el('air-bark');
    b.classList.add('hidden');
    b.classList.remove('bark-in');
  }

  // Звук і репліка щойно зіграного раунду (ADR-0322 п. 6–7): по звуку на подію; рівно одна репліка, якщо «Репліки» ввімкнено.
  function voice(p: Party, v: AirFieldView, e: RoundEvent): void {
    hush();
    const play = deps.sound;
    const calm = deps.reducedMotion?.() === true;
    if (play !== undefined)
      // «менше руху» — кінцевий кадр одразу, тож і звуки одразу, кожен раз: два `hit` в одну мить злилися б в один
      for (const c of calm
        ? airCues(e, v.result).filter((c, i, all) => all.findIndex((x) => x.sound === c.sound) === i)
        : airCues(e, v.result)) {
        if (c.at === 0 || calm) play(c.sound);
        else cueTimers.push(setTimeout(() => play(c.sound), c.at));
      }
    if (deps.barks?.() !== true) return;
    const b = el('air-bark');
    // п69.3: у ланці хмарка — біля веденого, тож і репліка — його (варіант за його id)
    b.textContent = t(airBarkKey(p.seed, v.wing?.id ?? v.fighterId, e, v.result));
    b.classList.remove('hidden');
    if (!calm) {
      void b.offsetWidth; // та сама анімація появи для наступної хмарки — з початку
      b.classList.add('bark-in');
    }
    barkTimer = setTimeout(() => {
      barkTimer = null;
      b.classList.add('hidden');
      b.classList.remove('bark-in');
    }, AIR_BARK_MS);
  }

  // Ефект нового раунду чи кінця бою; новий бій (чи поле щойно відкрито) — без ефекту, з кінцевого кадру.
  function fx(p: Party, v: AirFieldView, opened: boolean): void {
    const key = v.leadId + ':' + v.battle; // п69.3: ланка — один бій, хоч би хто стріляв
    const shown = v.round + ':' + (v.result ?? '');
    if (key !== fxKey) {
      stopFx();
      hush();
      [fxKey, fxShown, lastChoice] = [key, shown, null];
      clearFx(stage);
      el('air-say').textContent = '';
      return;
    }
    if (opened) {
      // аудит PR #1052: поле знову показано (з-під бою загону, після «Меню») — кінцевий кадр з числами, без повтору руху
      stopFx();
      hush(); // п62.5: і без повтору звуку й репліки
      fxShown = shown;
      stage.classList.add('air-still');
      return;
    }
    if (shown === fxShown) return;
    const fresh = v.last !== null && fxShown.split(':')[0] !== String(v.round) ? v.last : null;
    fxShown = shown;
    if (fresh !== null) {
      el('air-say').textContent = roundSay(fresh);
      voice(p, v, fresh);
    }
    stopFx();
    stage.classList.remove('air-still');
    const ms = playRound(stage, fresh, v.result);
    if (ms === 0 || deps.reducedMotion?.() === true) return;
    busy = true;
    timer = setTimeout(() => {
      [timer, busy] = [null, false];
      render();
    }, ms);
  }

  // фокус — на дію, яку щойно обрано (кнопка була вимкнена ефектом), а після кінця бою — на «На мапу»
  function focusAction(): void {
    const free = buttons.filter((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !acts.classList.contains('hidden'));
    const pick = free.find((b) => b.dataset.choice === lastChoice) ?? (free.length > 0 ? free[0] : el('btn-air-close'));
    pick.focus();
  }

  function render(): void {
    const p = deps.getParty();
    if (p !== openParty) {
      [openId, parked] = [null, []]; // нова партія чи сейв — поле й кадри попередньої не тримаємо
      stopFx();
      hush();
    }
    openParty = p;
    const fighting = p === null ? null : fighterInBattle(p.intercept);
    if (fighting !== null) openId = fighting.id;
    const v = p === null || openId === null ? null : airFieldView(p, openId);
    openIds = v === null ? [] : [v.leadId, v.fighterId, ...(v.wing === null ? [] : [v.wing.id])];
    if (p === null || v === null) {
      openId = null;
      stopFx();
      hush();
      box.classList.add('hidden');
      return;
    }
    const wasHidden = !visible();
    box.classList.toggle('hidden', deps.hiddenUnder());
    fx(p, v, wasHidden);
    paint(p, v);
    const a = document.activeElement;
    // кнопку з фокусом вимкнув ефект — браузер скидає фокус на body
    const lost =
      a === null || a === document.body || (box.contains(a) && ((a as HTMLButtonElement).disabled || acts.classList.contains('hidden')));
    const stale = v.result !== null && box.contains(a) && a !== el('btn-air-close');
    if (wasHidden && visible()) focusAction();
    else if (!busy && visible() && !deps.blocked() && (lost || stale)) focusAction();
  }

  function onKey(ev: KeyboardEvent): void {
    if (!visible() || deps.blocked() || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const c = KEY_CHOICE[ev.key] as InterceptChoice | undefined;
    if (c === undefined) return;
    ev.preventDefault();
    const b = buttons[CHOICES.indexOf(c)];
    if (!b.disabled && !busy) b.click();
  }

  function hold(e: GeoEvent): 'drop' | 'defer' | null {
    if (openId === null) return null;
    const f = (e as { fighter?: number }).fighter;
    if (f !== undefined && !openIds.includes(f)) return null;
    if (e.type === 'intercept_round' || e.type === 'probe_shot_down') return 'drop';
    if (e.type === 'fighter_returned') return 'defer';
    return null;
  }

  const release = (): Anim[] => (openId === null ? parked.splice(0) : []);
  return { render, isOpen: () => openId !== null, hold, onKey, park: (a) => parked.push(...a), release };
}
