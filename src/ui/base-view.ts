// src/ui/base-view.ts
// п25.3 (ADR-0207 п. 15–17, ADR-0209): картина бази «Підземний вузол» — мальоване тло розрізу (assets/base-bg.webp)
// і приміщення окремими картинками на місцях сітки 3 × 4 (атлас assets/base-rooms.webp; обидва — конвертер
// scripts/assets/convert_base_t257.py). Тап по місцю відкриває коротку картку: вільне «+» — шість видів з ціною й
// ефектом, приміщення — рівень, ефект, «Покращити» / «Знести», будівництво — скільки лишилось; док гравідирижабля
// веде до панелі «Перехоплювачі» (рішення власника Т.257 «Як є, док веде до панелі»).
// Де картина: десктоп і iPad в альбомі — перемикач «Місто · База» у куті сцени панелі мапи (#geo-stage); дотик до 1100 px —
// вкладка смуги «Вузол» (панель #base-panel), на вікні до 699 px завширшки чи до 500 px заввишки — поверхи на висоту з гортанням вбік
// (рішення власника Т.257 «В. Гортання вбік»; CSS у src/styles/base-view.css). Вибір «Місто / База» — localStorage поза сейвом.
// Ядро не змінюється: будівництво і знос — startBuild / demolishRoom з src/core/base.ts (причини — buildRefusal, мовою гравця — blockerText).
// п25.4 (ADR-0210): «Лабораторія», «Кузня» і «Алхімічна» — широкі картки зі своїм вмістом (research-panel.ts,
// workshop-panel.ts) замість панелей «Дослідження» і «Кузня» у «Вузлі»; на десктопі — поверх усієї картини.

import {
  BASE_PLACES,
  BUILD_KINDS,
  BOILER_NEAR_FORGE_CUT,
  BOILER_TICKS_CUT,
  ALCHEMY_NEAR_LAB_PCT,
  BARRACKS_HIRE_CUT_PCT,
  HIRE_CUT_CAP_PCT,
  INFIRMARY_CUT_PCT,
  INFIRMARY_NEAR_BARRACKS_PCT,
  GENERATOR_INCOME,
  HEAL_PCT_MIN,
  GENERATOR_NEAR_BOILER,
  POST_TURRET_HP,
  RANGE_XP,
  SENSOR_BONUS_CAP,
  buildRefusal,
  buildPrice,
  demolishRoom,
  placeFloor,
  roomMaxLevel,
  startBuild,
  type BasePlan,
  type RoomKind,
} from '../core/base';
import type { Party } from '../core/save';
import { LAB_EXTENSION_PROJECT } from '../core/research';
import type { ItemId } from '../core/workshop';
import type { LogCat } from './journal';
import { labCardClick, labCardHtml, newLabCardState, type LabCardState } from './research-panel';
import { alchemyCardHtml, forgeCardClick, forgeCardHtml, forgeGroupOf, newForgeCardState, type ForgeCardState } from './workshop-panel';
import { hoursText } from './text';
import { t } from './i18n';
import { errorText } from './rule-text';
import { tabsBottom } from './geo-tabs';
import { iconSvgHtml, type IconName } from './icons';
import bgUrl from '../../assets/base-bg.webp';
import roomsUrl from '../../assets/base-rooms.webp';
import headsUrl from '../../assets/base-heads.webp';

// Геометрія тла — зі звіту конвертера (scripts/assets/base-t257-report.json; тест звіряє): px тла 1376 × 768.
// п55.7б (Т.545): причина, чому будувати не можна (`buildRefusal` ядра), — мовою гравця
function blockerText(...args: Parameters<typeof buildRefusal>): string | undefined {
  const why = buildRefusal(...args);
  return why === undefined ? undefined : errorText(why);
}

export const BASE_BG_W = 1376;
export const BASE_BG_H = 768;
// Місця: x, y, w, h — рахунок поверхами зліва (від шахти), як BasePlan.places.
export const BASE_PLACE_RECTS: readonly (readonly [number, number, number, number])[] = [
  [239, 369, 215, 99],
  [474, 369, 214, 99],
  [708, 369, 214, 99],
  [942, 369, 214, 99],
  [239, 486, 215, 100],
  [474, 486, 214, 100],
  [708, 486, 214, 100],
  [942, 486, 214, 100],
  [239, 604, 215, 98],
  [474, 604, 214, 98],
  [708, 604, 214, 98],
  [942, 604, 214, 98],
];
export const BASE_DOCK_RECT = [940, 70, 340, 280] as const; // гравідирижабль біля шпиля
// Клітинка атласа 3 × 3 за видом; 8 — риштування (місце в будівництві).
export const ROOM_CELLS: Record<RoomKind | 'scaffold', number> = {
  lab: 0,
  forge: 1,
  boiler: 2,
  alchemy: 3,
  infirmary: 4,
  barracks: 5,
  sensor: 6,
  post: 7,
  range: 9, // п66.4 (Т.641): четвертий ряд атласа — мініатюри Gemini
  generator: 10,
  scaffold: 8,
};
const ROOM_ROWS = 4; // атлас base-rooms.webp — 3 × 4 клітинки (Т.641)

// Положення клітинки атласа base-rooms у background-position (атлас — 3 стовпчики × ROOM_ROWS рядів)
export function roomCellPos(cell: number): string {
  return (cell % 3) * 50 + '% ' + +((Math.floor(cell / 3) * 100) / (ROOM_ROWS - 1)).toFixed(3) + '%';
}

// п66.4 (Т.641): шапки-картини приміщень — стовпчик assets/base-heads.webp (4 : 1), порядок = HEAD_KINDS
export const HEAD_KINDS: readonly RoomKind[] = [
  'lab',
  'forge',
  'boiler',
  'alchemy',
  'infirmary',
  'barracks',
  'sensor',
  'post',
  'range',
  'generator',
];

const GEO_VIEW_KEY = 'rubezh.settings.geo-view';
export type GeoView = 'city' | 'base';

const ROMAN = ['', 'I', 'II', 'III'];
const pct = (k: number): string => t('base.pct', { n: Math.round(k * 100) });
/** Назва приміщення мовою інтерфейсу (ядро — `ROOMS[kind].name`, українською). */
const roomName = (kind: RoomKind): string => t(`room.${kind}`);

// Назва з рівнем: «Котельня II»; приміщення з одним рівнем («Кузня») — без числа.
export function roomTitle(kind: RoomKind, level: number): string {
  return roomName(kind) + (roomMaxLevel(kind) > 1 ? ' ' + ROMAN[level] : '');
}

// Ефект одного приміщення виду kind на рівні level (числа — з констант ядра; тексти карток — питання п25.4).
export function roomEffectText(kind: RoomKind, level: number): string {
  const l = Math.max(1, level);
  switch (kind) {
    case 'lab':
      return l >= 2 ? t('room.fx.lab2') : t('room.fx.lab');
    case 'forge':
      return t('room.fx.forge');
    case 'boiler':
      return t('room.fx.boiler', { cut: pct(BOILER_TICKS_CUT * l), near: pct(BOILER_NEAR_FORGE_CUT) });
    case 'alchemy':
      return t('room.fx.alchemy', {
        head: l >= 3 ? t('room.fx.alchemy3') : l === 2 ? t('room.fx.alchemy2') : t('room.fx.alchemy1'),
        n: 100 - ALCHEMY_NEAR_LAB_PCT,
      });
    case 'infirmary':
      // на межі (III: −75 % = 25 % тиків) сусідство вже нічого не дає — без його частини
      return INFIRMARY_CUT_PCT * l >= 100 - HEAL_PCT_MIN
        ? t('room.fx.infirmaryCap', { n: INFIRMARY_CUT_PCT * l })
        : t('room.fx.infirmary', { n: INFIRMARY_CUT_PCT * l, near: 100 - INFIRMARY_NEAR_BARRACKS_PCT });
    case 'barracks':
      return t('room.fx.barracks', { n: BARRACKS_HIRE_CUT_PCT * l, cap: HIRE_CUT_CAP_PCT });
    case 'sensor':
      return t('room.fx.sensor', { cap: SENSOR_BONUS_CAP });
    case 'post':
      return t('room.fx.post', { hp: POST_TURRET_HP[l - 1] });
    case 'range':
      return t('room.fx.range', { n: RANGE_XP[Math.min(l, RANGE_XP.length) - 1] });
    case 'generator':
      return t('room.fx.generator', { n: GENERATOR_INCOME[Math.min(l, GENERATOR_INCOME.length) - 1], near: GENERATOR_NEAR_BOILER });
  }
}

// Ефект у плитці вибору на вільному місці — коротко, щоб картка поверх картини (iPad в альбомі: картина 514 × 287 px)
// вміщалась без прокрутки (ADR-0207 п. 16); повний текст — у картці збудованого приміщення.
function tileEffect(kind: RoomKind): string {
  switch (kind) {
    case 'boiler':
      return t('room.tile.boiler', { cut: pct(BOILER_TICKS_CUT) });
    case 'infirmary':
      return t('room.tile.infirmary', { n: INFIRMARY_CUT_PCT });
    case 'barracks':
      return t('room.tile.barracks', { n: BARRACKS_HIRE_CUT_PCT });
    case 'range':
      return t('room.tile.range', { n: RANGE_XP[0] });
    case 'generator':
      return t('room.tile.generator', { n: GENERATOR_INCOME[0] });
    case 'lab':
    case 'forge':
    case 'alchemy':
    case 'sensor':
    case 'post':
      return t(`room.tile.${kind}`);
  }
}

// п66.3 (ADR-0327 п. 3): число рівня l на драбині I · II · III картки приміщення — коротко, повний текст — рядком
// ефекту під нею (roomEffectText); числа — з констант ядра
export function ladderValue(kind: RoomKind, level: number): string {
  const l = Math.max(1, level);
  const cut = (n: number): string => '−' + t('base.pct', { n });
  switch (kind) {
    case 'boiler':
      return '−' + pct(BOILER_TICKS_CUT * l);
    case 'alchemy':
      return t('room.step.doses', { n: l });
    case 'infirmary':
      return cut(Math.min(INFIRMARY_CUT_PCT * l, 100 - HEAL_PCT_MIN));
    case 'barracks':
      return cut(Math.min(BARRACKS_HIRE_CUT_PCT * l, HIRE_CUT_CAP_PCT));
    case 'sensor':
      return '+' + l;
    case 'post':
      return t('room.step.hp', { n: POST_TURRET_HP[l - 1] });
    case 'range':
      return t('room.step.xp', { n: RANGE_XP[Math.min(l, RANGE_XP.length) - 1] });
    case 'generator':
      return t('room.step.cr', { n: GENERATOR_INCOME[Math.min(l, GENERATOR_INCOME.length) - 1] });
    case 'lab':
    case 'forge':
      return ROMAN[l];
  }
}

// Драбина рівнів: поточний — підсвічено (cur), наступний — пунктиром (next), пройдені — done; один рівень — без драбини
function ladderHtml(kind: RoomKind, level: number): string {
  const max = roomMaxLevel(kind);
  if (max < 2) return '';
  let html = '<ol class="bv-ladder" aria-label="' + esc(t('base.levels')) + '">';
  for (let l = 1; l <= max; l++) {
    const cls = l < level ? 'done' : l === level ? 'cur' : l === level + 1 ? 'next' : '';
    html +=
      '<li' +
      (cls !== '' ? ' class="' + cls + '"' : '') +
      (l === level ? ' aria-current="step"' : '') +
      ' title="' +
      esc(roomEffectText(kind, l)) +
      '"><span class="bv-lv">' +
      ROMAN[l] +
      '</span><b>' +
      esc(ladderValue(kind, l)) +
      '</b></li>';
  }
  return html + '</ol>';
}

// Картинка приміщення в шапці картки (п66.3): з п66.4 (Т.641) — шапка-картина Gemini з base-heads.webp, риштування
// (будівництво нового) — клітинка атласа base-rooms; смуга посередині картини з темним градієнтом під заголовком; декоративна
function headPicHtml(pic: RoomKind | 'scaffold'): string {
  const i = pic === 'scaffold' ? -1 : HEAD_KINDS.indexOf(pic);
  return (
    '<span class="bv-head-pic" aria-hidden="true">' +
    (i >= 0
      ? '<i class="head" style="background-position:0 ' + +((i * 100) / (HEAD_KINDS.length - 1)).toFixed(3) + '%"></i>'
      : '<i style="' + spriteStyle(ROOM_CELLS.scaffold) + '"></i>') +
    '</span>'
  );
}

// Скільки лишилось будувати: «18 год» (тік — 30 хв).
export function buildLeftText(ticksLeft: number): string {
  return hoursText(ticksLeft / 2);
}

export interface BaseViewDeps {
  getParty(): Party | null; // null — партії немає (стартовий екран): картина не малюється
  busy(): boolean; // бій чи кінець гри — кнопки картки вимкнені
  journal(text: string, cls?: string, cat?: LogCat): void;
  renderAll(): void;
  showFighters(): void; // док: до панелі «Перехоплювачі» (рішення власника Т.257); з п39.2 — «Ангар» (ADR-0276 п. 2)
  store?: { read(): string | null; write(v: string): void };
}

export interface BaseView {
  render(): void;
  mode(): GeoView;
  setMode(m: GeoView): void;
  place(tabbed: boolean): void; // картина — на панелі мапи (десктоп) чи у вкладці «Вузол» (дотик до 1100 px)
  select(place: number | 'dock' | null): void;
  // п25.4: відкрити картку приміщення kind (перше таке місце), для «Кузні» — вкладку й обраний виріб item;
  // false — такого приміщення немає. Вигляд «База» на десктопі вмикає викликач (main.ts).
  // п65.3 (ADR-0325), Т.636: item 'interceptor' — «Кузня» на вкладці «Перехоплювач», обрано новий перехоплювач
  openRoom(kind: 'lab' | 'forge' | 'alchemy', item?: ItemId | 'interceptor'): boolean;
  reset(): void; // нова чи завантажена партія: картку закрито, гортання — знову від шахти
}

const browserStore = {
  read: () => localStorage.getItem(GEO_VIEW_KEY),
  write: (v: string) => localStorage.setItem(GEO_VIEW_KEY, v),
};

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function rectStyle([x, y, w, h]: readonly number[]): string {
  const p = (v: number, of: number): string => +((v / of) * 100).toFixed(3) + '%';
  return 'left:' + p(x, BASE_BG_W) + ';top:' + p(y, BASE_BG_H) + ';width:' + p(w, BASE_BG_W) + ';height:' + p(h, BASE_BG_H);
}

function spriteStyle(cell: number): string {
  return 'background-position:' + roomCellPos(cell);
}

// Підпис місця (і aria-label): «Котельня I», «Будується: Лазарет I · 18 год», «Вільне місце».
export function placeLabel(plan: BasePlan, place: number): string {
  const b = plan.build;
  if (b !== null && b.place === place) return t('base.building', { name: roomTitle(b.kind, b.level) }) + ' · ' + buildLeftText(b.ticksLeft);
  const r = plan.places[place];
  return r === null ? t('base.free') : roomTitle(r.kind, r.level);
}

function placesHtml(plan: BasePlan, selected: number | 'dock' | null): string {
  let html = '';
  for (let p = 0; p < BASE_PLACES; p++) {
    const b = plan.build !== null && plan.build.place === p ? plan.build : null;
    const r = plan.places[p];
    const label = placeLabel(plan, p);
    const sel = selected === p ? ' sel' : '';
    const sprite = b !== null ? ROOM_CELLS.scaffold : r !== null ? ROOM_CELLS[r.kind] : -1;
    html +=
      '<button type="button" class="bv-place' +
      (sprite < 0 ? ' empty' : '') +
      sel +
      '" id="bv-place-' +
      p +
      '" data-place="' +
      p +
      // п41.6 (Т.412): вид приміщення — підсвітка поради Яреми про «Лабораторію» (src/ui/tutorial.ts)
      (r !== null ? '" data-kind="' + r.kind : '') + // і під час покращення (аудит PR #788)
      '" aria-label="' +
      esc(t('base.placeLabel', { n: p + 1, label })) +
      '" style="' +
      rectStyle(BASE_PLACE_RECTS[p]) +
      '">' +
      (sprite >= 0
        ? '<span class="bv-room" style="' + spriteStyle(sprite) + '"></span>'
        : '<span class="bv-plus" aria-hidden="true">+</span>') +
      (sprite >= 0
        ? '<span class="bv-name">' + esc(b !== null ? roomTitle(b.kind, b.level) + ' · ' + buildLeftText(b.ticksLeft) : label) + '</span>'
        : '') +
      '</button>';
  }
  html +=
    '<button type="button" class="bv-dock' +
    (selected === 'dock' ? ' sel' : '') +
    '" id="bv-dock" aria-label="' +
    t('base.dockLabel') +
    '" style="' +
    rectStyle(BASE_DOCK_RECT) +
    '"><span class="bv-name">' +
    t('base.dock') +
    '</span></button>';
  return html;
}

interface CardButton {
  id: string;
  text: string;
  why: string | null;
  cls?: string;
  sub?: string;
  pic?: number; // п66.3: мініатюра приміщення (клітинка атласа) — у плитці вільного місця
  icon?: IconName; // Т.644: значок перед підписом (чи замість нього, якщо text порожній)
  label?: string; // Т.644: повна назва кнопки — aria-label і підказка (title), коли на екрані значок чи скорочення
  title?: string; // підказка, коли причини немає (title причини має перевагу: два title — невалідний HTML)
}

// whyRow — рядок причини під кнопкою (у плитках вільного місця — один спільний рядок над ними)
function buttonHtml(b: CardButton, busy: boolean, whyRow = true): string {
  const off = busy || b.why !== null;
  // аудит PR #1104: кнопка лише зі значком — назва обов'язкова (інакше читалка її не назве)
  if (b.text === '' && (b.icon === undefined || b.label === undefined))
    throw new Error('buttonHtml: icon-only button without label: ' + b.id);
  // aria-label замінює вміст кнопки — підрядок ефекту (sub) читалка чує в ньому ж
  const aria = b.label === undefined ? undefined : b.sub === undefined ? b.label : b.label + ', ' + b.sub;
  return (
    '<button type="button" id="' +
    b.id +
    '" class="' +
    (b.cls ?? '') +
    '"' +
    (off ? ' disabled' : '') +
    (aria !== undefined ? ' aria-label="' + esc(aria) + '"' : '') +
    ((b.why ?? b.title ?? b.label) !== undefined ? ' title="' + esc((b.why ?? b.title ?? b.label)!) + '"' : '') +
    '>' +
    (b.pic !== undefined ? '<span class="bv-tile-pic" aria-hidden="true" style="' + spriteStyle(b.pic) + '"></span>' : '') +
    (b.text === '' && b.icon !== undefined
      ? iconSvgHtml(b.icon, 'bv-btn-i')
      : '<span class="bv-btn-t">' + (b.icon !== undefined ? iconSvgHtml(b.icon, 'bv-btn-i') : '') + esc(b.text) + '</span>') +
    (b.sub !== undefined ? '<span class="bv-btn-s">' + esc(b.sub) + '</span>' : '') +
    '</button>' +
    (whyRow && b.why !== null && !busy ? '<div class="btn-why">' + esc(b.why) + '</div>' : '')
  );
}

// Приміщення з широкою карткою (п25.4): свій вміст замість рядка ефекту.
const WIDE_ROOMS: readonly RoomKind[] = ['lab', 'forge', 'alchemy'];

// Стан широких карток поза сейвом (вкладка, обраний протокол чи виріб, розгорнутий техномант).
export interface RoomCardsState {
  lab: LabCardState;
  forge: ForgeCardState;
}
const newRoomCardsState = (): RoomCardsState => ({ lab: newLabCardState(), forge: newForgeCardState() });

// Картка місця (HTML): заголовок, рядок ефекту чи стану, кнопки. confirm — «Знести» чекає підтвердження.
function cardHtml(party: Party, place: number, busy: boolean, confirm: boolean, rc: RoomCardsState = newRoomCardsState()): string {
  const plan = party.base;
  const money = party.econ.money;
  const preset = party.campaign.preset;
  const floor = placeFloor(place) + 1;
  // extra — кнопка в рядку заголовка (широка картка п25.4: «Покращити»)
  // pic — вид приміщення для шапки-картинки (п66.3, п66.4); null — без картинки (вільне місце)
  const head = (title: string, extra = '', pic: RoomKind | 'scaffold' | null = null): string =>
    '<div class="bv-card-head' +
    (pic !== null ? ' pic">' + headPicHtml(pic) : '">') +
    '<b>' +
    esc(title) +
    '</b><span class="meta">' +
    t('base.where', { n: place + 1, floor }) +
    '</span>' +
    extra +
    '<button type="button" class="bv-close" id="bv-close" aria-label="' +
    t('base.closeCard') +
    '">✕</button></div>';
  const b = plan.build;
  // аудит PR #577: покращення «Лабораторії» чи «Алхімічної» — доба, а рівень I працює (ADR-0208); широка картка
  // лишається з рядком будівництва над вмістом
  const upRoom = b !== null && b.place === place ? plan.places[place] : null;
  if (b !== null && upRoom !== null && WIDE_ROOMS.includes(upRoom.kind)) {
    const h =
      head(roomTitle(upRoom.kind, upRoom.level), '', upRoom.kind) +
      '<div class="meta" id="bv-upgrading">' +
      t('base.upgrading', { name: esc(roomTitle(b.kind, b.level)), left: buildLeftText(b.ticksLeft) }) +
      '</div>';
    if (upRoom.kind === 'lab') return h + labCardHtml(party, rc.lab, busy, '');
    if (upRoom.kind === 'forge') return h + forgeCardHtml(party, rc.forge, busy, '');
    return h + alchemyCardHtml(party, rc.forge, busy, '', roomEffectText(upRoom.kind, upRoom.level));
  }
  if (b !== null && b.place === place) {
    return (
      // покращення — картинка самого приміщення, нове — риштування
      head(t('base.building', { name: roomTitle(b.kind, b.level) }), '', upRoom !== null ? b.kind : 'scaffold') +
      ladderHtml(b.kind, b.level - 1) +
      '<div class="meta">' +
      t('base.readyIn', { left: buildLeftText(b.ticksLeft) }) +
      esc(roomEffectText(b.kind, b.level)) +
      '</div>'
    );
  }
  const room = plan.places[place];
  if (room === null) {
    const prices = BUILD_KINDS.map((kind) => buildPrice(plan, party.research, place, kind, preset));
    const poor = prices.some((price) => price !== undefined && money < price); // п53.3: не присвоєнням у колбеку — tsc його не бачить
    const tiles = BUILD_KINDS.map((kind, i) => {
      const price = prices[i];
      const why =
        blockerText(plan, party.research, place, kind) ?? (price !== undefined && money < price ? t('base.noMoney', { n: price }) : null);
      return buttonHtml(
        {
          id: 'bv-build-' + kind,
          text: roomName(kind) + (price !== undefined ? t('base.price', { n: price }) : ''),
          sub: tileEffect(kind),
          why,
          cls: 'bv-tile',
          pic: ROOM_CELLS[kind],
        },
        busy,
        false
      );
    }).join('');
    // причина — один рядок над плитками (на дотику title не видно, ui.md «Т.100»)
    const why =
      plan.build !== null ? blockerText(plan, party.research, place, BUILD_KINDS[0])! : poor ? t('base.noMoneySome', { n: money }) : null;
    return (
      head(t('base.free')) +
      '<div class="meta">' +
      t('base.buildNote') +
      '</div>' +
      (why !== null && !busy ? '<div class="btn-why">' + esc(why) + '</div>' : '') +
      '<div class="bv-tiles">' +
      tiles +
      '</div>'
    );
  }
  const max = roomMaxLevel(room.kind);
  const wide = WIDE_ROOMS.includes(room.kind);
  let up = '';
  let upWhy = '';
  // «Лабораторія» II без протоколу «Розширення лабораторії» — кнопки немає (ефект протоколу — у його плитці, п25.4)
  if (room.level < max && !(room.kind === 'lab' && !party.research.completed.includes(LAB_EXTENSION_PROJECT))) {
    const price = buildPrice(plan, party.research, place, room.kind, preset);
    const blocker = blockerText(plan, party.research, place, room.kind);
    const poor = blocker === undefined && price !== undefined && money < price;
    const why = blocker ?? (poor ? t('base.poor') : null);
    const level = ROMAN[room.level + 1];
    // Т.644 (рішення власника «Б»): на екрані значок, рівень і ціна («⇧ II · 200 кр.»), повна назва — aria-label і підказка
    const b: CardButton = {
      id: 'bv-upgrade',
      text: price !== undefined ? t('base.upgradeShort', { level, n: price }) : level,
      label: t('base.upgrade', { level }) + (price !== undefined ? t('base.price', { n: price }) : ''),
      icon: 'upgrade',
      why,
      cls: 'research',
    };
    // широка картка — кнопка в рядку заголовка, ефект рівня — у підказці, причина — рядком під заголовком
    if (wide) {
      up = buttonHtml({ ...b, title: roomEffectText(room.kind, room.level + 1) }, busy, false);
      // п46.4: клас poor — причина в кредитах (альбомна розкладка «Лабораторії» ставить її праворуч від вкладок)
      if (why !== null && !busy) upWhy = '<div class="btn-why' + (poor ? ' poor' : '') + '">' + esc(why) + '</div>';
    } else up = buttonHtml({ ...b, sub: roomEffectText(room.kind, room.level + 1) }, busy);
  }
  let actions = '';
  // «Лабораторію» і «Кузню» не зносять (ADR-0208)
  if (room.kind !== 'lab' && room.kind !== 'forge') {
    actions = confirm
      ? buttonHtml({ id: 'bv-demolish-yes', text: t('base.demolishYes'), icon: 'demolish', why: null, cls: 'danger' }, busy) +
        buttonHtml({ id: 'bv-demolish-no', text: '', label: t('common.cancel'), icon: 'cancel', why: null, cls: 'bv-icon-btn' }, false)
      : // Т.644 (рішення власника «Б»): «Знести» — червоний кошик без слова праворуч, назва — aria-label і підказка
        buttonHtml(
          { id: 'bv-demolish', text: '', label: t('base.demolish'), icon: 'demolish', why: null, cls: 'danger bv-icon-btn' },
          busy
        );
  }
  if (!wide) {
    const a = up + actions;
    return (
      head(roomTitle(room.kind, room.level), '', room.kind) +
      ladderHtml(room.kind, room.level) +
      '<div class="meta">' +
      esc(roomEffectText(room.kind, room.level)) +
      '</div>' +
      (a === '' ? '' : '<div class="bv-actions">' + a + '</div>')
    );
  }
  const h = head(roomTitle(room.kind, room.level), up, room.kind) + upWhy;
  const act = actions === '' ? '' : '<div class="bv-actions">' + actions + '</div>';
  if (room.kind === 'lab') return h + labCardHtml(party, rc.lab, busy, act);
  if (room.kind === 'forge') return h + forgeCardHtml(party, rc.forge, busy, act);
  return h + alchemyCardHtml(party, rc.forge, busy, act, roomEffectText(room.kind, room.level));
}

export function createBaseView(deps: BaseViewDeps): BaseView {
  const store = deps.store ?? browserStore;
  const view = document.getElementById('base-view')!;
  view.style.setProperty('--bv-bg', 'url("' + bgUrl + '")');
  view.style.setProperty('--bv-rooms', 'url("' + roomsUrl + '")');
  view.style.setProperty('--bv-heads', 'url("' + headsUrl + '")');
  view.innerHTML = '<div class="bv-scroll"><div class="bv-pic"></div></div><div class="bv-card hidden" id="bv-card" role="group"></div>';
  const scroll = view.querySelector<HTMLElement>('.bv-scroll')!;
  const pic = view.querySelector<HTMLElement>('.bv-pic')!;
  const card = view.querySelector<HTMLElement>('#bv-card')!;
  let current: GeoView = 'city';
  try {
    current = store.read() === 'base' ? 'base' : 'city';
  } catch {
    /* тихо: недоступне сховище — «Місто» */
  }
  let selected: number | 'dock' | null = null;
  let confirm = false;
  const rc = newRoomCardsState();
  let tabbed = false;
  let lastPic = '';
  let lastCard = '';
  let scrolled = false;

  // Делегування на незмінних контейнерах: картка й місця перебудовуються лише за зміни рядка (урок Т.130).
  pic.addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (btn === null) return;
    if (btn.id === 'bv-dock') {
      select(null);
      deps.showFighters();
      return;
    }
    const p = Number(btn.dataset.place);
    select(selected === p ? null : p);
  });
  card.addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>('button');
    const party = deps.getParty();
    if (btn === null || btn.disabled || typeof selected !== 'number' || party === null) return;
    const placeIdx = selected;
    const act = (f: () => void): void => {
      try {
        f();
      } catch (e) {
        deps.journal('✗ ' + errorText(e), 'lose', 'base');
      }
      deps.renderAll();
    };
    if (btn.id === 'bv-close') {
      select(null);
      // #811 (аудит PR #812): «✕» зникає з картою — фокус клавіатури на закрите місце, а не на body (на десктопі з
      // мишею широка картка ховає «Місто · База», тож шлях назад до перемикача — через картину)
      document.getElementById('bv-place-' + placeIdx)?.focus({ preventScroll: true });
    } else if (btn.id.startsWith('bv-build-'))
      act(() => startBuild(party.econ, party.research, party.base, placeIdx, btn.id.slice(9) as RoomKind, party.campaign.preset));
    else if (btn.id === 'bv-upgrade')
      act(() => startBuild(party.econ, party.research, party.base, placeIdx, party.base.places[placeIdx]!.kind, party.campaign.preset));
    else if (btn.id === 'bv-demolish') {
      confirm = true;
      render();
    } else if (btn.id === 'bv-demolish-no') {
      confirm = false;
      render();
    } else if (btn.id === 'bv-demolish-yes') {
      confirm = false;
      act(() => demolishRoom(party.base, party.research, placeIdx));
    } else {
      // п25.4: кнопки широких карток — research-panel.ts / workshop-panel.ts
      const kind = party.base.places[placeIdx]?.kind;
      const fail = (e: unknown): void => deps.journal('✗ ' + errorText(e), 'lose', 'base');
      const done =
        kind === 'lab'
          ? labCardClick(party, btn.id, rc.lab, fail)
          : kind === 'forge' || kind === 'alchemy'
            ? forgeCardClick(party, btn.id, rc.forge, fail)
            : false;
      if (done) deps.renderAll();
    }
  });

  // гортання вбік є лише у вузькому кадрі (overflow-x: auto, index.html); кадр iPad в альбомі ширший за вид, але
  // без гортання (overflow: hidden) — його не зсуваємо
  const pans = (): boolean => scroll.scrollWidth > scroll.clientWidth && getComputedStyle(scroll).overflowX === 'auto';

  // Картка під картиною (дотик, вузьке вікно): низ картки — над смугою вкладок, але верх картини не заходить під липку
  // шапку (аудит PR #576: scrollIntoView 'nearest' ховав плитки під смугу, а на 844 × 390 — місце під шапку)
  // п25.4: широка картка на місці картини — її верх під шапкою
  function revealCard(wide = false): void {
    if (typeof window === 'undefined' || typeof window.scrollBy !== 'function') return;
    // Т.268 (248 (а)): альбом телефона — картка на весь екран (position: fixed), сторінку під нею не гортаємо
    if (getComputedStyle(card).position === 'fixed') return;
    const bar = document.getElementById('topbar');
    const top = bar !== null && getComputedStyle(bar).position === 'sticky' ? bar.getBoundingClientRect().bottom : 0;
    if (wide) {
      const dy = card.getBoundingClientRect().top - top - 8;
      if (dy !== 0) window.scrollBy({ top: dy, behavior: 'instant' });
      return;
    }
    // п34.4: стовпчик смуги праворуч (альбом телефона) низу не займає — межа картки тоді низ вікна
    const navTop = window.innerHeight - tabsBottom(document.getElementById('geo-tabs'));
    const cr = card.getBoundingClientRect();
    const over = cr.bottom + 8 - navTop;
    const room = scroll.getBoundingClientRect().top - top - 8;
    // Т.268 (248 (а), 390 × 844: низ вільного місця на 5 px під смугою): картка, що вміщується між шапкою і смугою, —
    // уся над смугою, навіть коли верх картини заходить під шапку; вища — як раніше, верх картини не ховаємо
    const fits = cr.height + 16 <= navTop - top;
    const dy = fits ? over : Math.min(over, room);
    if (dy > 0) window.scrollBy({ top: dy, behavior: 'instant' });
  }

  // Перемальовка рядком губила фокус клавіатури щотіку (кандидат 244 (а): підпис місця в будівництві, черга
  // «Кузні»): кнопку з тим самим id після заміни фокусуємо знову, без прокрутки.
  function keepFocus(box: HTMLElement, replace: () => void): void {
    const a = document.activeElement;
    const id = a instanceof HTMLElement && box.contains(a) ? a.id : '';
    replace();
    if (id !== '') document.getElementById(id)?.focus({ preventScroll: true });
  }

  function select(p: number | 'dock' | null): void {
    selected = p;
    confirm = false;
    // п25.4: повна перемальовка — навчання бачить відкриту картку «Кузні» (tutorial, факт forgeShown у main.ts)
    deps.renderAll();
    if (typeof p !== 'number') return;
    // гортання вбік: обране місце — у видимій частині картини; картка під картиною — у полі зору
    const r = BASE_PLACE_RECTS[p];
    const k = pic.offsetWidth / BASE_BG_W;
    if (pans() && k > 0) {
      const x0 = r[0] * k;
      const x1 = (r[0] + r[2]) * k;
      if (x0 < scroll.scrollLeft) scroll.scrollLeft = Math.floor(x0 - 8);
      else if (x1 > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = Math.ceil(x1 + 8 - scroll.clientWidth);
    }
    const pos = getComputedStyle(card).position;
    if (pos === 'static') revealCard(view.classList.contains('wide-open'));
    // Т.268 (аудит PR #587): картка на весь екран (альбом телефона) — фокус на її «✕», а не під нею
    else if (pos === 'fixed') document.getElementById('bv-close')?.focus({ preventScroll: true });
  }

  function render(): void {
    const party = deps.getParty();
    if (party === null) return;
    // повітряний бій іде на мапі (#ictx) — картину бази на панелі мапи тоді не показуємо
    const air = document.getElementById('ictx')?.classList.contains('hidden') === false;
    const onMap = !tabbed && current === 'base' && !air;
    view.classList.toggle('hidden', !tabbed && !onMap);
    document.getElementById('geo')?.classList.toggle('bv-off', onMap);
    document.getElementById('geo-stage')?.classList.toggle('bv-on', onMap);
    for (const m of ['city', 'base'] as const) {
      const b = document.getElementById('geo-view-' + m);
      b?.classList.toggle('active', current === m);
      b?.setAttribute('aria-pressed', String(current === m));
    }
    const ph = placesHtml(party.base, selected);
    if (ph !== lastPic) {
      keepFocus(pic, () => (pic.innerHTML = ph));
      lastPic = ph;
    }
    const ch = typeof selected === 'number' ? cardHtml(party, selected, deps.busy(), confirm, rc) : '';
    if (ch !== lastCard) {
      keepFocus(card, () => (card.innerHTML = ch));
      lastCard = ch;
    }
    card.classList.toggle('hidden', ch === '');
    const kind = typeof selected === 'number' ? party.base.places[selected]?.kind : undefined;
    const wide = kind !== undefined && WIDE_ROOMS.includes(kind);
    card.classList.toggle('wide', wide);
    // п66.3: вільне місце — вісім плиток з мініатюрами; поверх картини (миша) картка — на всю ширину сцени (base-view.css)
    card.classList.toggle(
      'free',
      typeof selected === 'number' && party.base.places[selected] === null && party.base.build?.place !== selected
    );
    view.classList.toggle('wide-open', wide); // картка на місці картини там, де вона під картиною (index.html)
    if (wide) card.dataset.room = kind;
    else delete card.dataset.room;
    // картка поверх картини (десктоп) — з боку, протилежного місцю
    card.classList.toggle('left', typeof selected === 'number' && selected % 4 >= 2);
    // гортання вбік (вузьке вікно): на відкритті — від шахти, без скелі ліворуч
    if (!scrolled && selected === null && pans()) {
      scroll.scrollLeft = Math.round((scroll.scrollWidth * 140) / BASE_BG_W);
      scrolled = true;
    }
  }

  function setMode(m: GeoView): void {
    current = m;
    try {
      store.write(m);
    } catch {
      /* тихо */
    }
    if (m === 'city') selected = null;
    render();
  }

  function place(tab: boolean): void {
    tabbed = tab;
    const home = tab ? document.getElementById('base-slot') : document.getElementById('geo-stage');
    if (home !== null && view.parentElement !== home) {
      home.appendChild(view);
      scrolled = false;
    }
    render();
  }

  for (const m of ['city', 'base'] as const) {
    const b = document.getElementById('geo-view-' + m);
    if (b) b.onclick = () => setMode(m);
  }

  function openRoom(kind: 'lab' | 'forge' | 'alchemy', item?: ItemId | 'interceptor'): boolean {
    const party = deps.getParty();
    const p = party === null ? -1 : party.base.places.findIndex((r) => r?.kind === kind);
    if (p < 0) return false;
    // Т.636: вкладка виробу (модулі й новий перехоплювач — «Перехоплювач») і обраний виріб
    const group = kind === 'forge' && item !== undefined ? forgeGroupOf(item) : -1;
    if (group >= 0) {
      rc.forge.group = group;
      rc.forge.pick = item ?? null;
    }
    // п27.3 (аудит PR #591): «Наступний крок» про лабораторію — вкладка «Протоколи» і перший протокол, який можна почати
    if (kind === 'lab') {
      rc.lab.group = 0;
      rc.lab.pick = null;
    }
    if (selected !== p) select(p);
    else render();
    return true;
  }

  function reset(): void {
    selected = null;
    confirm = false;
    scrolled = false;
    Object.assign(rc, newRoomCardsState());
    render();
  }

  return { render, mode: () => current, setMode, place, select, openRoom, reset };
}
