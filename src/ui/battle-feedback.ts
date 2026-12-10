// Т.33 (огляд Т.30, знахідки 12 і 11): підсумок ходу демонів Розриву і картка результату бою — чисті функції
// шару відображення (ADR-0037). Туман (ADR-0006): у підсумку лише те, що гравець бачить сам.

import { hiddenFrom, type GameEvent, type Unit } from '../core/combat';
import { byGender } from './text';

export const TURN_PLATE_MIN_MS = 1000; // плашка ходу демонів: поки грають анімації, і не менше цього часу
export const TURN_PLATE_ACTING = ['ХІД ДЕМОНІВ РОЗРИВУ…', 'Демони діють. Зачекайте.'] as const;
export const TURN_PLATE_DONE = 'ХІД ДЕМОНІВ РОЗРИВУ — ПІДСУМОК';
// Т.117 (рішення власника): у ручному бою клік по полю, пробіл або Esc пропускають анімації ходу демонів
export const TURN_PLATE_SKIP = 'Клік / пробіл / Esc — пропустити';

// п43.2 (Т.427, ADR-0282): підсумок ходу демонів структурою — числа й id бійців для смуги над полем;
// рядки (`lines`) — той самий текст, що й до п43.2: прихований підпис смуги і `aria`.
export interface AlienTurnSummary {
  shots: number; // постріли демонів по загону
  hits: number;
  blasts: number; // вибухи підривників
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
  let blasts = 0; // п29.2 (ADR-0236 п. 8; аудит PR #611): вибухи підривників — шкода загону без пострілу
  const watch: { id: string; hit: boolean; line: string }[] = [];
  for (const e of events) {
    if (e.type === 'death') {
      const u = byId.get(e.unitId);
      if (u?.side === 'player') deadUnits.push(u);
    }
    if (e.type === 'unveil') {
      // п29.3 (ADR-0237 п. 4, рішення власника): постріл із невидимості — свій рядок підсумку
      const u = byId.get(e.unitId);
      if (u !== undefined) unveiled.push(u.name);
      continue;
    }
    if (e.type === 'grenade' && e.bomb === true) {
      blasts++;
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
        line: 'Дозор: ' + shooter.name + ' — ' + (e.hit ? 'влучання' + (killed ? ', демона знищено' : '') : 'промах'),
      });
    }
  }
  const wounded: { id: string; hp: number; line: string; objective: boolean }[] = [];
  for (const [id, hp] of damage) {
    const u = byId.get(id) as Unit;
    if (u.alive) wounded.push({ id, hp, line: u.name + ': −' + hp + ' HP', objective: u.objective === true });
  }
  // п29.4 (аудит PR #613): генератор «Оборони» — «знищено»
  const dead = deadUnits.map((u) => ({
    id: u.id,
    objective: u.objective === true,
    line: '✝ ' + u.name + ' ' + (u.objective === true ? 'знищено' : byGender(u.name, 'загинув', 'загинула')),
  }));
  // п29.3 (ADR-0237 п. 4): невидимий привид у рахунок не йде
  const seen = units.filter(
    (u) => u.side === 'alien' && u.alive && visible.has(u.pos.x + ',' + u.pos.y) && !hiddenFrom({ units }, u, 'player')
  ).length;
  const lines: string[] = [];
  if (shots > 0 || blasts === 0) lines.push(shots === 0 ? 'Демони не атакували.' : 'Пострілів по загону: ' + shots + ', влучань: ' + hits);
  if (blasts > 0) lines.push('Вибухів підривників: ' + blasts);
  for (const n of unveiled) lines.push('◌ ' + n + ' вистрілив із невидимості');
  lines.push(...wounded.map((w) => w.line), ...dead.map((d) => d.line), ...watch.map((w) => w.line));
  lines.push('Демонів у полі зору: ' + seen);
  return { shots, hits, blasts, unveiled, wounded, dead, watch, seen, lines };
}

// Рядки підсумку (Т.33) — підпис смуги для читача екрана і тестів.
export function summarizeAlienTurn(events: readonly GameEvent[], units: readonly Unit[], visible: ReadonlySet<string>): string[] {
  return [...alienTurnSummary(events, units, visible).lines];
}

export const TURN_STRIP_TITLE = 'ХІД ДЕМОНІВ'; // п43.2 (ADR-0282, рішення власника): напис смуги
export const TURN_STRIP_BUST = 26; // px: бюст у смузі

const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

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
  if (s.shots > 0 || s.blasts === 0) parts.push(chip('shots', '⌖', s.shots === 0 ? '0' : s.hits + '/' + s.shots, s.lines[0]));
  if (s.blasts > 0) parts.push(chip('blasts', '✹', String(s.blasts), 'Вибухів підривників: ' + s.blasts));
  if (s.unveiled.length > 0)
    parts.push(chip('unveil', '◌', String(s.unveiled.length), s.unveiled.map((n) => '◌ ' + n + ' вистрілив із невидимості').join('\n')));
  // аудит PR #806: генератор «Оборони» — значок без бюста (шолом бійця йому не пасує)
  for (const w of s.wounded)
    parts.push(w.objective ? chip('obj', '', '−' + w.hp, w.line) : bust('hurt', w.id, '−' + w.hp, w.line, portrait));
  for (const d of s.dead) parts.push(d.objective ? chip('obj', '', '✝', d.line) : bust('dead', d.id, '✝', d.line, portrait));
  for (const w of s.watch) parts.push(bust(w.hit ? 'whit' : 'wmiss', w.id, w.hit ? '✓' : '✗', w.line, portrait));
  parts.push(chip('seen', '◉', String(s.seen), 'Демонів у полі зору: ' + s.seen));
  return parts.join('');
}

export interface ResultCard {
  turns: number;
  killed: number;
  aliens: number;
  bonus: number | null; // null — премії немає (поразка, евакуація)
  wounded: readonly string[]; // «Ім'я — лікарня: 8 тіків»
  lost: readonly string[]; // п16.4: «Втрата: рекрут «Крук» — 1 місія, 0 вбивств» (рядок втрати без «✝ »)
}

export function resultCardHtml(c: ResultCard): string {
  const row = (k: string, v: string): string => '<div class="rrow"><span>' + k + '</span><b>' + v + '</b></div>';
  return (
    '<div class="rcard">' +
    row('Ходів', String(c.turns)) +
    row('Демонів знищено', c.killed + ' з ' + c.aliens) +
    row('Премія', c.bonus === null ? 'немає' : '+' + c.bonus + ' кр.') +
    c.wounded.map((t) => '<div class="rwound">✚ ' + t + '</div>').join('') +
    c.lost.map((t) => '<div class="lose">✝ ' + t + '</div>').join('') +
    '</div>'
  );
}
