// Т.33 (огляд Т.30, знахідки 12 і 11): підсумок ходу демонів Розриву і картка результату бою — чисті функції
// шару відображення (ADR-0037). Туман (ADR-0006): у підсумку лише те, що гравець бачить сам.

import type { RobotFate } from '../core/robot';
import { hiddenFrom, type GameEvent, type Unit } from '../core/combat';
import { isFeminineName, isNeuterName } from './text';
import { t } from './i18n';
import { COMBAT_UK } from './i18n/uk/combat';
import { unitNameText } from './core-names';

export const TURN_PLATE_MIN_MS = 1000; // плашка ходу демонів: поки грають анімації, і не менше цього часу
// Т.432 (фідбек власника 10.12.2026): кадр «вогонь» стрільця тримається після кінця трасера, а не скидається
// в стійку тим самим кадром; черги анімацій не подовжує — іде поверх наступних кадрів (смерть, число, «промах»)
export const FIRE_HOLD_MS = 400;
// Т.432: вікно результату бою — коли черга анімацій останньої дії відіграла, і ще через цю паузу
export const RESULT_HOLD_MS = 450;
// п55.4б (Т.538): написи смуги ходу демонів — словник `combat` (`plate.*`); сталі — українські рядки для тестів і e2e.
// Т.117 (рішення власника): у ручному бою клік по полю, пробіл або Esc пропускають анімації ходу демонів (`plate.skip`)
export const TURN_PLATE_DONE = COMBAT_UK['plate.done'];

// п43.2 (Т.427, ADR-0282): підсумок ходу демонів структурою — числа й id бійців для смуги над полем;
// рядки (`lines`) — той самий текст, що й до п43.2: прихований підпис смуги і `aria`.
export interface AlienTurnSummary {
  shots: number; // постріли демонів по загону
  hits: number;
  blasts: number; // вибухи підривників
  larkShot: boolean; // ADR-0379 п. 11: Око стріляло по «Жайвору» — рядка «не атакували» немає
  unveiled: readonly string[]; // імена привидів, що вистрілили з невидимості
  wounded: readonly { id: string; hp: number; line: string; objective: boolean }[]; // живі, у порядку влучань
  dead: readonly { id: string; line: string; objective: boolean }[]; // objective — генератор «Оборони», не боєць
  watch: readonly { id: string; hit: boolean; line: string }[]; // реакційний вогонь дозору
  seen: number; // демонів у полі зору
  lines: readonly string[];
}

// Підсумок за подіями ходу демонів (події від endTurn до кінця aliensTurn).
export function alienTurnSummary(events: readonly GameEvent[], units: readonly Unit[], visible: ReadonlySet<string>): AlienTurnSummary {
  const byId = new Map(units.map((u) => [u.id, u]));
  let shots = 0;
  let hits = 0;
  const damage = new Map<string, number>(); // втрати HP оперативників, у порядку влучань
  const deadUnits: Unit[] = [];
  const unveiled: string[] = []; // п29.3: привиди, що вистрілили з невидимості
  const larkShot = events.some((e) => e.type === 'barrel_shot' && e.lark === true);
  let blasts = 0; // п29.2 (ADR-0236 п. 8; аудит PR #611): вибухи підривників — шкода загону без пострілу
  const watch: { id: string; hit: boolean; line: string }[] = [];
  for (const e of events) {
    if (e.type === 'death') {
      const u = byId.get(e.unitId);
      if (u?.side === 'player') deadUnits.push(u);
    }
    if (e.type === 'unveil' && !e.own) {
      // п29.3 (ADR-0237 п. 4, рішення власника): постріл із невидимості — свій рядок підсумку
      const u = byId.get(e.unitId);
      if (u !== undefined) unveiled.push(u.name);
      continue;
    }
    // ADR-0368: своя міна, на яку став ворог, б'є й своїх — у втрати, але не в лік підривників
    if (e.type === 'grenade' && (e.bomb === true || e.mine === true)) {
      if (e.bomb === true) blasts++;
      for (const h of e.hits)
        if (byId.get(h.unitId)?.side === 'player' && h.damage > 0) damage.set(h.unitId, (damage.get(h.unitId) ?? 0) + h.damage);
      continue;
    }
    if (e.type !== 'shot') continue;
    const shooter = byId.get(e.shooterId);
    const target = byId.get(e.targetId);
    if (!shooter || !target) continue;
    if (shooter.side === 'alien') {
      shots++;
      if (e.hit) {
        hits++;
        damage.set(target.id, (damage.get(target.id) ?? 0) + e.damage);
      }
    } else {
      // реакційний вогонь дозору (ADR-0005): один постріл оперативника в хід демонів
      const killed = events.some((d) => d.type === 'death' && d.unitId === target.id && d.killerId === shooter.id);
      watch.push({
        id: shooter.id,
        hit: e.hit,
        line: t('fb.watch', {
          name: unitNameText(shooter.name),
          result: e.hit ? (killed ? t('fb.hitKill') : t('fb.hit')) : t('fb.miss'),
        }),
      });
    }
  }
  const wounded: { id: string; hp: number; line: string; objective: boolean }[] = [];
  for (const [id, hp] of damage) {
    const u = byId.get(id) as Unit;
    if (u.alive) wounded.push({ id, hp, line: unitNameText(u.name) + ': −' + hp + ' HP', objective: u.objective === true });
  }
  // п29.4 (аудит PR #613): генератор «Оборони» — «знищено»
  const deadKey = (u: Unit) =>
    u.robot
      ? 'fb.deadRobot'
      : u.objective === true
        ? 'fb.deadObj'
        : isFeminineName(u.name) && !isNeuterName(u.name)
          ? 'fb.deadF'
          : 'fb.deadM';
  const dead = deadUnits.map((u) => ({
    id: u.id,
    objective: u.objective === true,
    line: t(deadKey(u), { name: unitNameText(u.name) }),
  }));
  // п29.3 (ADR-0237 п. 4): невидимий привид у рахунок не йде
  const seen = units.filter(
    (u) => u.side === 'alien' && u.alive && visible.has(u.pos.x + ',' + u.pos.y) && !hiddenFrom({ units }, u, 'player')
  ).length;
  const lines: string[] = [];
  if (shots > 0 || (blasts === 0 && !larkShot)) lines.push(shots === 0 ? t('fb.noAttack') : t('fb.shots', { n: shots, hits }));
  if (blasts > 0) lines.push(t('fb.blasts', { n: blasts }));
  for (const n of unveiled) lines.push(t('fb.unveil', { name: unitNameText(n) }));
  lines.push(...wounded.map((w) => w.line), ...dead.map((d) => d.line), ...watch.map((w) => w.line));
  lines.push(t('fb.seen', { n: seen }));
  return { shots, hits, blasts, larkShot, unveiled, wounded, dead, watch, seen, lines };
}

// Рядки підсумку (Т.33) — підпис смуги для читача екрана і тестів.
export function summarizeAlienTurn(events: readonly GameEvent[], units: readonly Unit[], visible: ReadonlySet<string>): string[] {
  return [...alienTurnSummary(events, units, visible).lines];
}

export const TURN_STRIP_TITLE = COMBAT_UK['plate.strip']; // п43.2 (ADR-0282, рішення власника): напис смуги (`plate.strip`)
export const TURN_STRIP_BUST = 26; // px: бюст у смузі

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// Значок смуги: гліф і число — з CSS (`data-g`, `data-v`), щоб видимі знаки не дублювали рядки в textContent;
// рядок — підказкою (`title`).
function chip(kind: string, glyph: string, value: string, title: string): string {
  return '<span class="ts-chip ts-' + kind + '" data-g="' + glyph + '" data-v="' + esc(value) + '" title="' + esc(title) + '"></span>';
}

// Бюст бійця з позначкою (−N, ✝, ✓, ✗); без бюста (генератор «Оборони», турель) — шолом кодом.
function bust(kind: string, id: string, mark: string, title: string, portrait: (id: string) => string): string {
  return '<span class="ts-bust ts-' + kind + '" data-m="' + esc(mark) + '" title="' + esc(title) + '">' + portrait(id) + '</span>';
}

// Видима частина смуги підсумку (aria-hidden): значки з числами й бюсти; рядки — окремо, прихованим підписом.
export function turnStripHtml(s: AlienTurnSummary, portrait: (id: string) => string): string {
  const parts: string[] = [];
  if (s.shots > 0 || (s.blasts === 0 && !s.larkShot))
    parts.push(chip('shots', '⌖', s.shots === 0 ? '0' : s.hits + '/' + s.shots, s.lines[0]));
  if (s.blasts > 0) parts.push(chip('blasts', '✹', String(s.blasts), t('fb.blasts', { n: s.blasts })));
  if (s.unveiled.length > 0)
    parts.push(chip('unveil', '◌', String(s.unveiled.length), s.unveiled.map((n) => t('fb.unveil', { name: unitNameText(n) })).join('\n')));
  // аудит PR #806: генератор «Оборони» — значок без бюста (шолом бійця йому не пасує)
  for (const w of s.wounded)
    parts.push(w.objective ? chip('obj', '', '−' + w.hp, w.line) : bust('hurt', w.id, '−' + w.hp, w.line, portrait));
  for (const d of s.dead) parts.push(d.objective ? chip('obj', '', '✝', d.line) : bust('dead', d.id, '✝', d.line, portrait));
  for (const w of s.watch) parts.push(bust(w.hit ? 'whit' : 'wmiss', w.id, w.hit ? '✓' : '✗', w.line, portrait));
  parts.push(chip('seen', '◉', String(s.seen), t('fb.seen', { n: s.seen })));
  return parts.join('');
}

// п43.3 (Т.428, ADR-0282, варіант А): бюст бійця у вікні результату — позивний, поранений (тіки лікарні), загиблий.
export interface ResultBust {
  id: string;
  callsign: string; // підпис під бюстом (позивний; без кар'єри — ім'я)
  ticks: number | null; // поранений — тіки лікарні («✚ N т»); null — цілий
  dead: boolean;
  title: string; // підказка — рядок, що до п43.3 був видимий (поранення, втрата) або «Ім'я «Позивний»»
}

export interface ResultCard {
  turns: number;
  killed: number;
  aliens: number;
  bonus: number | null; // null — премії немає (поразка, евакуація)
  wounded: readonly string[]; // «Ім'я — лікарня: 8 тіків»
  lost: readonly string[]; // п16.4: «Втрата: рекрут «Крук» — 1 місія, 0 вбивств» (рядок втрати без «✝ »)
  squad?: readonly ResultBust[]; // п43.3: бюсти загону в порядку висадки
  robot?: { fate: RobotFate; icon: string }; // ADR-0381 п. 31: «Борсук» був у бою; значок — рядком HTML, як бюсти (e2e бере цей модуль без картинок)
  bark?: string | null; // п61.3 (ADR-0318 п. 7): репліка живого бійця «Ім'я: «…»»; вимкнено чи загинули всі — немає
}

export const RESULT_BUST = 36; // px: бюст у вікні результату (п43.3)
export const RESULT_W = 360; // px: найбільша ширина вікна результату над полем (п43.3)

// п43.3: плитка — гліф і число з CSS (`data-g`, `data-v`); підпис і значення Т.33 лишаються в DOM
// прихованими (textContent, читач екрана), рядок — підказкою.
function tile(kind: string, glyph: string, shown: string, k: string, v: string): string {
  const attrs = `data-g="${glyph}" data-v="${esc(shown)}" title="${esc(k + ': ' + v)}"`;
  return `<div class="rrow rt-${kind}" ${attrs}><span>${k}</span><b>${v}</b></div>`;
}

function resultBust(b: ResultBust, portrait: (id: string) => string): string {
  const kind = b.dead ? 'rb-dead' : b.ticks !== null ? 'rb-hurt' : 'rb-ok';
  const cap = b.ticks !== null && !b.dead ? t('card.ticks', { n: b.ticks }) : b.callsign;
  const attrs = `title="${esc(b.title)}" data-c="${esc(cap)}"`; // ✝ загиблого — з CSS (.rb-dead .rb-pt::after)
  return `<span class="rb-bust ${kind}" ${attrs}><span class="rb-pt">${portrait(b.id)}</span></span>`;
}

// Т.33 — картка рядками; п43.3 — три плитки (⧗ ходів, ✝ демонів N/M, ¤ премія) і бюсти загону.
// Рядки поранених і втрат — прихованим текстом (.r-sr) і підказками на бюстах.
// ADR-0358 п. 14: best — блок найкращого в бою (`bestHtml`), перед бюстами решти загону.
export function resultCardHtml(c: ResultCard, portrait: (id: string) => string = () => '', best = ''): string {
  const bonus = c.bonus === null ? t('card.noBonus') : t('card.bonus', { n: c.bonus });
  const squad = c.squad ?? [];
  return (
    '<div class="rcard">' +
    '<div class="rtiles">' +
    tile('turns', '⧗', String(c.turns), t('card.turns'), String(c.turns)) +
    tile('kills', '✝', c.killed + '/' + c.aliens, t('card.kills'), t('card.killsOf', { k: c.killed, n: c.aliens })) +
    tile('bonus', '¤', c.bonus === null ? '—' : '+' + c.bonus, t('card.bonusLabel'), bonus) +
    '</div>' +
    '<div class="rsquad">' +
    best +
    (squad.length > 0 ? '<div class="rbusts" aria-hidden="true">' + squad.map((b) => resultBust(b, portrait)).join('') + '</div>' : '') +
    '</div>' +
    (c.robot === undefined
      ? ''
      : `<div class="rrobot${c.robot.fate === 'lost' ? ' lose' : ''}">${c.robot.icon}<span>${t(`res.robot.${c.robot.fate}`)}</span></div>`) +
    (c.bark != null && c.bark !== '' ? '<div class="rbark">' + esc(c.bark) + '</div>' : '') +
    c.wounded.map((w) => '<div class="rwound r-sr">✚ ' + w + '</div>').join('') +
    c.lost.map((l) => '<div class="lose r-sr">✝ ' + l + '</div>').join('') +
    '</div>'
  );
}

// п43.3 (ADR-0282, кандидатне рішення «Заголовок вікна результату»): над вікном — частина банера до « — »
// («ЗАЧИЩЕНО ✓»); решта — підказкою, а наслідки (загроза, довіра, повтор, втрата кредитів) — видимим рядком
// під плитками тими самими словами. textContent банера не змінюється.
// п55.4б (Т.538): слова наслідків — словник `combat` (`res.consequence`), мовою банера
export function bannerParts(banner: string): { head: string; rest: string; shown: boolean } {
  const i = banner.indexOf(' — ');
  if (i < 0) return { head: banner, rest: '', shown: false };
  const rest = banner.slice(i + 3);
  return { head: banner.slice(0, i), rest, shown: new RegExp(t('res.consequence')).test(rest) };
}

export function resultBannerHtml(win: boolean, banner: string): string {
  const p = bannerParts(banner);
  const rest =
    p.rest === '' ? '' : `<span class="rb-rest ${p.shown ? 'rb-line' : 'r-sr'}"><span class="r-sr"> — </span>${esc(p.rest)}</span>`;
  return `<div class="banner ${win ? 'win' : 'lose'}" title="${esc(banner)}"><span class="rb-head">${esc(p.head)}</span>${rest}</div>`;
}
