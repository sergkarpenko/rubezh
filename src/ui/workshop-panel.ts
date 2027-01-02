// src/ui/workshop-panel.ts — картки «Кузні» і «Алхімічної» на картині бази (п25.4, ADR-0210; ADR-0207 п. 16).
// Історія: П11.6 (ADR-0058) — панель «Кузня» у колонці «Вузол»: замовлення з оплатою одразу, черга з одним активним
// замовленням, склад; п19.4 (ADR-0162) — купівля перехоплювача; п22.7 (ADR-0189) — «Казан алхіміка» під замовленнями.
// п25.4: довгий перелік прибрано — картка «Кузні»: ліворуч черга, склад і перехоплювач, праворуч вкладки
// «Спорядження · Зброя» з плитками і обраний виріб (ефект, час, «Замовити»); картка «Алхімічної»: черги варіння
// (кожна друга «Алхімічна» — ще одна, brewLines), склад витратників і три рецепти з «Зварити».
// Логіка — виклики src/core/workshop (ADR-0002); HTML — рядком, дії — делегуванням за id кнопки (base-view.ts).

import { ROBOT_IN_PLAY } from '../core/robot';
import { itemAt } from '../core/lookup';
import { alchemyLevel, brewLines, brewTicks as planBrewTicks, forgeTicks } from '../core/base';
import { ALL_FORGE_WEAPONS, WEAPON_MOD_IDS, isForgeWeapon, type ForgeWeaponId, type WeaponModId } from '../core/weapons';
import {
  INTERCEPTOR_COST,
  INTERCEPTOR_TICKS,
  ITEM_IDS,
  LOOT_IDS,
  WORKSHOP_CATALOG,
  interceptorCount,
  isFighterItem,
  isLootItem,
  itemUnlocked,
  orderInterceptor,
  orderItem,
  type ItemId,
} from '../core/workshop';
import { MAX_FIGHTERS } from '../core/intercept';
import { REGION_IDS, type RegionId } from '../core/regions';
import { forgePrice, sciencePrice } from '../core/campaign';
import { bestLevel, type TrophyCost } from '../core/research';
import { ALL_BREW_IDS, BREW_LEVEL, FAST_BREW_LEVEL, brewItem, brewPortions, type BrewItemId } from '../core/workshop';
import { TROPHY_KINDS } from '../core/enemies';
import type { WorkshopOrder } from '../core/workshop';
import type { Party } from '../core/save';
import { itemEffect } from './effects';
import { lowerNoun, regionName, ticksText } from './text';
import { hangarGain } from './hangar-hint';
import { lackingSoldiers, needBustsHtml, needPillHtml, needText } from './forge-need';
import { t } from './i18n';
import { enemyText, itemText, orderText, trophyLackText } from './core-names';
import { weaponIconHtml } from './weapon-icon';
import { hasItemIcon, itemIconHtml } from './item-icon';
import { trophyFacesHtml } from './loot-icon';
import { platesIconHtml } from './pilot';
import fighterCardsUrl from '../../assets/fighter-cards.png';

// п18.5 (ADR-0157): «Пробивний заряд» (після «Анатомії Розриву») — поруч із чинними предметами
// (ITEM_IDS ядра лишається п'ятьма предметами: на нього спираються бот і скрипти вимірів).
// п20.4 (ADR-0168): і зброя «Кузні» — замовлення і склад тут, видача — у вікні спорядження
// п29.10 (ADR-0244; ADR-0242, ADR-0243): «Легка броня» і «Глушник», «Грім» і «Гейзер», три модулі до зброї — у UI «Кузні»
// (ITEM_IDS, FORGE_WEAPONS і BREW_IDS ядра — базові переліки; бот партії з п29.11 бере й нове — `CAMPAIGN_POLICY`)
export const WORKSHOP_UI_ITEMS: readonly ItemId[] = [
  ...ITEM_IDS,
  'light-armor',
  'armor-plates', // п59.3 (ADR-0314 п. 4): модуль перехоплювача після «Композитної броні» — вкладка «Модулі»
  'sensor-mast', // п67.3 (ADR-0329): слот «система» перехоплювача, відкрито зі старту — вкладка «Перехоплювач»
  'afterburner',
  'breach-charge',
  'jammer',
  'skylark', // ADR-0366 п. 14: без протоколу
  'mole', // ADR-0368 п. 38: так само
  ...(ROBOT_IN_PLAY ? (['robot'] as const) : []), // ADR-0381 п. 15, 37: десята плитка «Спорядження»
  ...LOOT_IDS, // п75.4 (ADR-0352 п. 8): вироби зі здобичі — вкладка «Здобич»
  ...ALL_FORGE_WEAPONS,
  ...WEAPON_MOD_IDS,
];
// п29.10: рецепти казана в UI — з «Димовою шашкою» (ALL_BREW_IDS ядра)
const BREW_UI_IDS: readonly BrewItemId[] = ALL_BREW_IDS;

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// п18.5, п22.7 (ADR-0189): ціна в трофеях — «демон 6, гончак 3», трофей «чемпіон» — останнім.
export function trophyListText(cost: TrophyCost | undefined): string {
  const parts = TROPHY_KINDS.filter((k) => (cost?.[k] ?? 0) > 0).map((k) => lowerNoun(enemyText(k)) + ' ' + cost?.[k]);
  if ((cost?.champion ?? 0) > 0) parts.push(t('trophy.champion') + ' ' + cost?.champion);
  return parts.join(', ');
}

// п75.4 (ADR-0352 п. 13): ціна виробу в трофеях — обличчями ворогів з числом; слова — читачеві екрана
function trophyCostHtml(cost: TrophyCost | undefined): string {
  return cost === undefined ? '' : ' · ' + trophyFacesHtml(cost, t('goal.trophies', { list: trophyListText(cost) }), '×');
}

// п22.7 (ADR-0189): причина, з якої рецепт зараз не зварити (порядок перевірок — як у brewItem ядра), або null.
export function brewBlockReason(party: Party, id: BrewItemId): string | null {
  const def = WORKSHOP_CATALOG[id];
  if (alchemyLevel(party.base) < 1) return t('forge.noAlchemy');
  const level = bestLevel(party.research, 'alchemist');
  if (level === 0) return t('forge.noAlchemist');
  if (level < BREW_LEVEL[id]) return t('forge.brewLevel', { name: itemText(id), n: BREW_LEVEL[id] });
  const lack = trophyLackText(party.research.trophies, def.trophies);
  if (lack !== undefined) return lack;
  const price = sciencePrice(def.cost, party.campaign.preset);
  if (party.econ.money < price) return t('base.noMoney', { n: price });
  return null;
}

// Тики варіння з найкращим алхіміком штату (рівень 3 — удвічі менше, вгору) і сусідством «Алхімічної» з
// «Лабораторією» (п25.2) — та сама формула, що в brewItem ядра.
export function brewTicksFor(party: Party, id: BrewItemId): number {
  const ticks = WORKSHOP_CATALOG[id].ticks;
  return planBrewTicks(bestLevel(party.research, 'alchemist') >= FAST_BREW_LEVEL ? Math.ceil(ticks / 2) : ticks, party.base);
}

const portion = (o: WorkshopOrder): string => ((o.count ?? 1) > 1 ? ' ×' + o.count : '');

// T.39: стан кнопки замовлення «Кузні» (btn-order-<id>): умова активності і причина; джерело правди — orderItem.
export interface OrderButtonState {
  disabled: boolean;
  title: string;
  why: string | null; // Т.43: причина неактивності (той самий текст, що title) або null
}

function orderButtonState(party: Party, id: ItemId, busy: boolean): OrderButtonState {
  const def = WORKSHOP_CATALOG[id];
  const price = forgePrice(def.cost, party.campaign.preset, party.campaign.regions); // п23.2: бонус «Порт»
  const notResearched = !itemUnlocked(party.research, id);
  const lack = trophyLackText(party.research.trophies, def.trophies); // п18.5: заряд — трофей гончака
  const title = notResearched
    ? t('forge.notResearchedTitle')
    : lack !== undefined
      ? lack
      : party.econ.money < price
        ? t('base.noMoney', { n: price })
        : t('forge.orderTitle', { n: price, ticks: ticksText(forgeTicks(def.ticks, party.research, party.base, party.campaign.regions)) });
  const blocked = notResearched || lack !== undefined || party.econ.money < price;
  return { disabled: busy || blocked, title, why: blocked ? title : null };
}

// Вкладки картки «Кузні»: спорядження (предмети протоколів і заряд) і зброя.
// п29.10 (ADR-0244): третя вкладка — «Модулі» (приціл, магазин, ствол).
// Т.636 (редизайн «Кузні», варіант А власника): четверта вкладка того самого ряду — «Перехоплювач»: новий перехоплювач
// плиткою і його модулі («Гарматний модуль», «Бронеплити»); вкладки — з картинками, один ряд замість двох (п65.3)
const isMod = (id: ItemId): boolean => (WEAPON_MOD_IDS as readonly string[]).includes(id);
// п75.4 (ADR-0352 п. 8): п'ята — «Здобич» (вироби з трофеїв нових ворогів)
export const FORGE_GROUPS: readonly { key: 'gear' | 'weapons' | 'mods' | 'fighter' | 'loot'; ids: readonly ItemId[] }[] = [
  { key: 'gear', ids: WORKSHOP_UI_ITEMS.filter((id) => !isForgeWeapon(id) && !isMod(id) && !isFighterItem(id) && !isLootItem(id)) },
  { key: 'weapons', ids: ALL_FORGE_WEAPONS },
  { key: 'mods', ids: WEAPON_MOD_IDS },
  { key: 'fighter', ids: WORKSHOP_UI_ITEMS.filter(isFighterItem) },
  { key: 'loot', ids: LOOT_IDS },
];
const FIGHTER_GROUP = 3;
// обране на картці: виріб чи новий перехоплювач (плитка `rc-itm-interceptor` вкладки «Перехоплювач»)
type ForgePick = ItemId | 'interceptor';

// Стан картки «Кузні» поза сейвом: вкладка і обраний виріб; п45.3 (ADR-0285, #826) — і обраний рецепт «Алхімічної».
export interface ForgeCardState {
  group: number;
  pick: ForgePick | null;
  brew: BrewItemId | null;
  hangar: RegionId | null; // #1057: ангар нового перехоплювача — обирають, потім «Замовити»
}
export const newForgeCardState = (): ForgeCardState => ({ group: 0, pick: null, brew: null, hangar: null });

// #1057: обраний ангар — збережений, інакше перший район, що не вийшов, інакше перший.
function pickHangar(party: Party, st: ForgeCardState): RegionId {
  return st.hangar ?? REGION_IDS.find((r) => !party.campaign.regions[r].out) ?? REGION_IDS[0];
}

const btnId = (id: ItemId): string => 'btn-order-' + id.replace(/ /g, '-'); // id без пробілів (HTML)

// п44.2 (ADR-0284): картинка виробу — мальований предмет (item-icons) чи іконка зброї (3 : 1, та сама ширина).
function itemPicHtml(id: ItemId, size: number, decorative: boolean): string {
  if (isForgeWeapon(id)) return weaponIconHtml(id, size, 'wpn-icon', decorative);
  if (id === 'armor-plates') return platesIconHtml(size, decorative); // п59.3: значок кодом
  return hasItemIcon(id) ? itemIconHtml(id, size, 'itm-icon', decorative) : '';
}

// п44.2 (ADR-0284, плитка Б): рядок стану під картинкою — ціна і «×N» на складі, замок — не досліджено.
// Аудит PR #822: та сама гілка «замок / ціна / склад», що itemState, «є N» → «×N».
function itemTileText(party: Party, id: ItemId): string {
  return itemState(party, id, 'forge.stockShort').text;
}

// Стан виробу для плитки: «не досліджено», «на складі 2», ціна.
// stock — повний рядок (« · є N», замок «не досліджено») чи стислий для плитки «Кузні» (« · ×N», замок «🔒 N кр.»).
export function itemState(
  party: Party,
  id: ItemId,
  stock: 'forge.stock' | 'forge.stockShort' = 'forge.stock'
): { text: string; cls: string } {
  const locked = !itemUnlocked(party.research, id);
  const price = forgePrice(WORKSHOP_CATALOG[id].cost, party.campaign.preset, party.campaign.regions);
  // Т.636: на плитці під замком — і ціна (знати наперед, скільки коштуватиме)
  if (locked) return { text: stock === 'forge.stock' ? t('forge.notResearched') : '🔒 ' + t('lab.cr', { n: price }), cls: 'lock' };
  const n = party.workshop.store[id];
  return { text: t('lab.cr', { n: price }) + (n > 0 ? t(stock, { n }) : ''), cls: n > 0 ? 'ok' : '' };
}

function pickItem(party: Party, st: ForgeCardState): ForgePick {
  const ids = FORGE_GROUPS[st.group].ids;
  if (st.group === FIGHTER_GROUP) return st.pick !== null && ids.includes(st.pick as ItemId) ? st.pick : 'interceptor';
  return (
    ids.find((id) => id === st.pick) ??
    ids.find((id) => !orderButtonState(party, id, false).disabled) ??
    ids.find((id) => itemUnlocked(party.research, id)) ??
    ids[0]
  );
}

// п44.2 (ADR-0284): значок складу — картинка і число; повна назва з числом — у title і aria-label.
function storeChip(name: string, pic: string, n: number): string {
  const label = esc(name + ' ' + n);
  return '<span class="rc-chip" role="img" title="' + label + '" aria-label="' + label + '">' + pic + '<b>' + n + '</b></span>';
}

// картинка складу: предмет 20 px, зброя (3 : 1) — 30 px завширшки, щоб не стала рискою
// (п45.3, ADR-0285: склад дрібніше — з повним складом картка «Кузні» прокручувалась на 568 × 320 і 320 × 568)
const storePic = (id: ItemId): string => itemPicHtml(id, isForgeWeapon(id) ? 30 : 20, true);

// п45.3 (ADR-0285): де видати склад — підказкою рядка «Склад» (був рядок під значками)
const storeHint = (): string => t('forge.storeHint');

// Т.636: смуга готовності першого замовлення — частка зроблених тіків від повного строку за нинішніх бонусів
function queueBarHtml(party: Party, a: WorkshopOrder): string {
  const full = forgeTicks(
    a.id === 'interceptor' ? INTERCEPTOR_TICKS : WORKSHOP_CATALOG[a.id].ticks,
    party.research,
    party.base,
    party.campaign.regions
  );
  const done = Math.max(0, Math.min(1, 1 - a.ticksLeft / Math.max(1, full)));
  return '<div class="rc-qbar" aria-hidden="true"><i style="width:' + Math.round(done * 100) + '%"></i></div>';
}

function queueHtml(party: Party): string {
  const w = party.workshop;
  const a = w.queue.at(0);
  // п38.4 (ADR-0275 п. 4): обгортка .rc-sec — альбом телефона ставить чергу й склад поруч із вкладками (index.html)
  let html =
    '<div class="rc-sec rc-sec-queue"><div class="rc-lbl">' +
    t('forge.queue') +
    '</div><div class="rc-row" id="forge-queue">' +
    (a ? '<b>' + esc(orderText(a)) + '</b> — ' + ticksText(a.ticksLeft) : t('forge.queueEmpty')) +
    (w.queue.length > 1
      ? t('forge.next') +
        w.queue
          .slice(1)
          .map((o) => esc(orderText(o)))
          .join(', ')
      : '') +
    '</div>' +
    (a ? queueBarHtml(party, a) : '');
  // склад: лише те, що є (аудит PR #516: заряд — коли досліджено чи є на складі)
  // п29.10: і зброя з модулем (`modded`) — «Грім + Приціл 1»
  // п44.2 (ADR-0284): склад — значками з числом; назва — у підказці й aria-label значка
  const have = WORKSHOP_UI_ITEMS.filter((id) => w.store[id] > 0).map((id) => storeChip(itemText(id), storePic(id), w.store[id]));
  for (const [wid, per] of Object.entries(w.modded ?? {}) as [ForgeWeaponId, Partial<Record<WeaponModId, number>>][])
    for (const [mod, n] of Object.entries(per) as [WeaponModId, number][])
      have.push(storeChip(itemText(wid) + ' + ' + itemText(mod), storePic(wid) + storePic(mod), n));
  html +=
    '<div class="rc-lbl">' +
    t('forge.store') +
    '</div><div class="rc-row" id="forge-store"' +
    (have.length > 0 ? ' title="' + esc(storeHint()) + '"' : '') +
    '>' +
    (have.length === 0 ? t('forge.storeEmpty') : '<span class="rc-store sm">' + have.join('') + '</span>') +
    '</div></div>';
  return html;
}

// п19.4 (ADR-0159 п. 4, 13; ADR-0161): перехоплювач — в ангар будь-якого району (і того, що вийшов); разом
// із замовленими — до MAX_FIGHTERS. #1057 (варіант Б власника): спершу обрати ангар, потім «Замовити — N кр.», як інші
// вироби: тап по назві району більше не списує кредити. Т.636: це опис обраної плитки «Новий перехоплювач».
const fighterPic = (cls: string): string =>
  '<i class="rc-fighter ' + cls + '" aria-hidden="true" style="background-image:url(' + fighterCardsUrl + ')"></i>';

function interceptorDetailHtml(party: Party, st: ForgeCardState, busy: boolean): string {
  const price = forgePrice(INTERCEPTOR_COST, party.campaign.preset, party.campaign.regions);
  const count = interceptorCount(party.workshop, party.intercept);
  const ticks = forgeTicks(INTERCEPTOR_TICKS, party.research, party.base, party.campaign.regions);
  const why =
    count >= MAX_FIGHTERS ? t('forge.fightersMax', { n: MAX_FIGHTERS }) : party.econ.money < price ? t('base.noMoney', { n: price }) : null;
  const pick = pickHangar(party, st);
  let html =
    '<div class="rc-detail" id="interceptor-order"><div class="rc-big">' +
    fighterPic('big') +
    '</div><div class="rc-dtx"><div><b>' +
    t('forge.fighterName') +
    '</b></div><div class="sci-eff">' +
    t('forge.fighterMeta', { ticks: ticksText(ticks), n: count, max: MAX_FIGHTERS }) +
    '</div><div class="meta" id="forge-hangar-lbl">' +
    t('forge.hangar') +
    '</div><div class="rc-hire" role="group" aria-labelledby="forge-hangar-lbl">';
  for (const r of REGION_IDS) {
    const gain = hangarGain(party, r); // #1109: що дасть ангар — «сенсор +N» чи «резерв»
    html +=
      '<button type="button" id="btn-fighter-hangar-' +
      r +
      '" class="rc-pick' +
      (r === pick ? ' sel' : '') +
      '" aria-pressed="' +
      (r === pick) +
      '"' +
      (busy ? ' disabled' : '') +
      ' title="' +
      t('forge.hangarTitle', { region: regionName(r) }) +
      (gain ? ' · ' + gain.title : '') +
      '">' +
      regionName(r) +
      (party.campaign.regions[r].out ? ' ✗' : '') +
      (gain ? ' <small class="hg-gain">' + gain.text + '</small>' : '') +
      '</button>';
  }
  html +=
    '</div><button type="button" class="research" id="btn-order-interceptor"' +
    (busy || why !== null ? ' disabled' : '') +
    '>' +
    t('forge.order', { n: price }) +
    '</button>';
  if (why !== null && !busy) html += '<div class="btn-why">' + esc(why) + '</div>';
  return html + '</div></div>';
}

// Т.636: рядок складу обраного виробу — скільки є і де видати (загону — перед вильотом, перехоплювачу — в «Ангарі»)
function stockLine(party: Party, id: ItemId): string {
  const n = party.workshop.store[id];
  if (n <= 0) return '';
  return (
    '<div class="rc-stock">' +
    t(id === 'robot' ? 'forge.inStoreRobot' : isFighterItem(id) ? 'forge.inStoreFighter' : 'forge.inStoreSquad', { n }) +
    '</div>'
  );
}

function itemDetailHtml(party: Party, id: ItemId, busy: boolean): string {
  const def = WORKSHOP_CATALOG[id];
  const s = itemState(party, id);
  const st = orderButtonState(party, id, busy);
  const price = forgePrice(def.cost, party.campaign.preset, party.campaign.regions);
  const ticks = forgeTicks(def.ticks, party.research, party.base, party.campaign.regions);
  return (
    '<div class="rc-detail"><div class="rc-big">' +
    itemPicHtml(id, isForgeWeapon(id) ? 84 : 64, true) +
    '</div><div class="rc-dtx"><div class="rc-name"><b>' +
    esc(itemText(id)) +
    '</b> <span class="sci-badge ' +
    s.cls +
    '">' +
    esc(s.text) +
    '</span>' +
    needBustsHtml(lackingSoldiers(party, id)) +
    '</div><div class="sci-eff">' +
    esc(itemEffect(id, party.roster.soldiers[0], party.workshop.equipped[party.roster.soldiers[0]?.id ?? ''])) + // 283 (а)
    '</div><div class="meta">' +
    t('forge.readyIn', { ticks: ticksText(ticks) }) +
    trophyCostHtml(def.trophies) +
    '</div>' +
    stockLine(party, id) +
    '<button type="button" class="research" id="' +
    btnId(id) +
    '"' +
    (st.disabled ? ' disabled' : '') +
    '>' +
    t('forge.order', { n: price }) +
    '</button>' +
    // «не досліджено» вже в плашці — причину рядком не повторюємо
    (st.why !== null && !busy && itemUnlocked(party.research, id) ? '<div class="btn-why">' + esc(st.why) + '</div>' : '') +
    '</div></div>'
  );
}

// Т.636: значок вкладки — картинка її виробів (гель, перша зброя, приціл, перехоплювач)
function groupIcon(key: (typeof FORGE_GROUPS)[number]['key']): string {
  if (key === 'fighter') return fighterPic('tab');
  if (key === 'loot') return itemPicHtml(LOOT_IDS[0], 26, true);
  return itemPicHtml(key === 'gear' ? 'medkit' : key === 'weapons' ? ALL_FORGE_WEAPONS[0] : 'scope', key === 'weapons' ? 36 : 26, true);
}

function tileHtml(party: Party, id: ItemId, sel: boolean): string {
  const s = itemState(party, id);
  const need = lackingSoldiers(party, id).length;
  return (
    '<button type="button" class="rc-tile pic' +
    (sel ? ' sel' : '') +
    (s.cls === '' ? '' : ' ' + s.cls) +
    '" id="rc-itm-' +
    id +
    '" aria-pressed="' +
    sel +
    '" title="' +
    esc(itemText(id)) +
    '" aria-label="' +
    // закрита плитка: і ціна, яку видно на ній
    esc(
      itemText(id) +
        ', ' +
        s.text +
        (s.cls === 'lock' ? ', ' + itemTileText(party, id).replace('🔒 ', '') : '') +
        (need > 0 ? ', ' + needText(need) : '')
    ) +
    '">' +
    itemPicHtml(id, isForgeWeapon(id) ? 64 : 52, true) + // зброя 3 : 1 — ширша, щоб не була рискою
    '<span class="rc-s">' +
    esc(itemTileText(party, id)) +
    '</span>' +
    needPillHtml(need) +
    '</button>'
  );
}

// Т.636: плитка нового перехоплювача — картинка з «Ангара», ціна і «є N з 3»
function interceptorTileHtml(party: Party, sel: boolean): string {
  const price = t('lab.cr', { n: forgePrice(INTERCEPTOR_COST, party.campaign.preset, party.campaign.regions) });
  const have = t('forge.fighterHave', { n: interceptorCount(party.workshop, party.intercept), max: MAX_FIGHTERS });
  return (
    '<button type="button" class="rc-tile pic wide' +
    (sel ? ' sel' : '') +
    '" id="rc-itm-interceptor" aria-pressed="' +
    sel +
    '" title="' +
    t('forge.fighterName') +
    '" aria-label="' +
    esc(t('forge.fighterName') + ', ' + price + ', ' + have) +
    '">' +
    fighterPic('tile') +
    '<span class="rc-s">' +
    esc(price + ' · ' + have) +
    '</span></button>'
  );
}

// Тіло картки «Кузні». Т.636 (редизайн, варіант А власника): угорі — один ряд вкладок з картинками
// «Спорядження · Зброя · Модулі | Перехоплювач»; ліворуч — черга зі смугою готовності й склад, праворуч — плитки з ціною
// (і під замком), унизу — обраний виріб великою картинкою з однією «Замовити».
export function forgeCardHtml(party: Party, st: ForgeCardState, busy: boolean, actions: string): string {
  const pick = pickItem(party, st);
  let tabs = '<div class="rc-tabs rc-ftabs" role="tablist">';
  FORGE_GROUPS.forEach((g, gi) => {
    const label = t(`forge.group.${g.key}`);
    if (gi === FIGHTER_GROUP) tabs += '<span class="rc-tab-sep" aria-hidden="true"></span>';
    tabs +=
      '<button type="button" role="tab" id="rc-fgrp-' +
      gi +
      '" aria-selected="' +
      (gi === st.group) +
      '" title="' +
      label +
      '" class="' +
      (gi === st.group ? 'active' : '') +
      '"><span class="rc-tab-ic" aria-hidden="true">' +
      groupIcon(g.key) +
      '</span><span class="rc-tab-l">' +
      label +
      '</span></button>';
  });
  tabs += '</div>';
  let tiles = '<div class="rc-tiles pics">';
  if (st.group === FIGHTER_GROUP) tiles += interceptorTileHtml(party, pick === 'interceptor');
  for (const id of FORGE_GROUPS[st.group].ids) tiles += tileHtml(party, id, id === pick);
  tiles += '</div>';
  const detail = pick === 'interceptor' ? interceptorDetailHtml(party, st, busy) : itemDetailHtml(party, pick, busy);
  return (
    '<div class="rc rc-forge">' +
    tabs +
    '<div class="rc-side">' +
    queueHtml(party) +
    actions +
    '</div><div class="rc-main">' +
    tiles +
    '</div>' +
    detail +
    '</div>'
  );
}

// Обраний рецепт: збережений, інакше перший, який можна зварити, інакше перший.
function pickBrew(party: Party, st: ForgeCardState): BrewItemId {
  return BREW_UI_IDS.find((id) => id === st.brew) ?? BREW_UI_IDS.find((id) => brewBlockReason(party, id) === null) ?? BREW_UI_IDS[0];
}

// Обраний рецепт «Алхімічної»: назва, тики, трофеї, рівень алхіміка, ефект, «Зварити» і причина.
function brewDetailHtml(party: Party, id: BrewItemId, busy: boolean): string {
  const def = WORKSHOP_CATALOG[id];
  const why = brewBlockReason(party, id);
  return (
    '<div class="rc-detail" id="brew-detail"><div><b>' +
    esc(itemText(id)) +
    '</b></div><div class="sci-eff">' +
    esc(itemEffect(id)) +
    '</div><div class="meta">' +
    ticksText(brewTicksFor(party, id)) +
    trophyCostHtml(def.trophies) +
    t('forge.alchemistLevel', { n: BREW_LEVEL[id] }) +
    '</div><button type="button" class="research" id="btn-brew-' +
    id +
    '"' +
    (busy || why !== null ? ' disabled' : '') +
    '>' +
    t('forge.brew', { n: sciencePrice(def.cost, party.campaign.preset) }) +
    '</button>' +
    (why !== null && !busy ? '<div class="btn-why">' + esc(why) + '</div>' : '') +
    '</div>'
  );
}

// Тіло картки «Алхімічної»: черги варіння (243 (б): кожна черга — окремим рядком), склад витратників, рецепти.
// п45.3 (ADR-0285, #826): рецепти — плитками (картинка й ціна, як у «Кузні»), опис і «Зварити» — лише обраного.
export function alchemyCardHtml(party: Party, st: ForgeCardState, busy: boolean, actions: string, effect: string): string {
  const w = party.workshop;
  const lines = brewLines(party.base);
  const portions = brewPortions(party.base); // п66.2: «Алхімічна» III — три порції
  let side = '<div class="meta">' + esc(effect) + '</div><div class="rc-lbl">' + t('forge.brewLines', { n: lines }) + '</div>';
  for (let i = 0; i < lines; i++) {
    const o = itemAt(w.brew, i); // п53.3: ліній варіння може бути більше, ніж замовлень
    side +=
      '<div class="rc-row" id="brew-line-' +
      i +
      '">' +
      (lines > 1 ? i + 1 + '. ' : '') +
      (o ? '<b>' + esc(orderText(o)) + portion(o) + '</b> — ' + ticksText(o.ticksLeft) : '—') +
      '</div>';
  }
  if (w.brew.length > lines) side += '<div class="meta">' + t('forge.waiting', { n: w.brew.length - lines }) + '</div>';
  side +=
    '<div class="rc-lbl">' +
    t('forge.inStore') +
    '</div><div class="rc-row" id="brew-store">' +
    '<span class="rc-store">' +
    BREW_UI_IDS.map((id) => storeChip(itemText(id), itemIconHtml(id, 24, 'itm-icon', true), w.store[id])).join('') +
    '</span>' +
    '</div>' +
    actions;
  const pick = pickBrew(party, st);
  let main =
    '<div class="rc-lbl">' +
    t('forge.recipes') +
    (portions >= 3 ? t('forge.triple') : portions === 2 ? t('forge.double') : '') +
    '</div><div class="rc-tiles pics">';
  for (const id of BREW_UI_IDS) {
    const price = t('lab.cr', { n: sciencePrice(WORKSHOP_CATALOG[id].cost, party.campaign.preset) });
    const why = busy ? null : brewBlockReason(party, id); // аудит PR #832: причина — і для читача екрана (урок Т.443)
    main +=
      '<button type="button" class="rc-tile pic' +
      (id === pick ? ' sel' : '') +
      '" id="rc-brw-' +
      id +
      '" aria-pressed="' +
      (id === pick) +
      '" title="' +
      esc(itemText(id)) +
      '" aria-label="' +
      esc(itemText(id) + ', ' + price + (why === null ? '' : ' — ' + why)) +
      '">' +
      itemIconHtml(id, 52, 'itm-icon', true) +
      '<span class="rc-s">' +
      price +
      '</span></button>';
  }
  main += '</div>' + brewDetailHtml(party, pick, busy);
  return '<div class="rc rc-alchemy"><div class="rc-side">' + side + '</div><div class="rc-main">' + main + '</div></div>';
}

// Дія кнопки картки «Кузні» чи «Алхімічної»: true — перемалювати. Помилка ядра — у журнал (fail).
export function forgeCardClick(party: Party, id: string, st: ForgeCardState, fail: (e: unknown) => void): boolean {
  const run = (f: () => void): true => {
    try {
      f();
    } catch (e) {
      fail(e);
    }
    return true;
  };
  const preset = party.campaign.preset;
  if (id.startsWith('rc-fgrp-')) {
    // повторний тап активної вкладки не скидає обраного (аудит PR #1093)
    const g = Number(id.slice(8));
    if (g !== st.group) st.pick = null;
    st.group = g;
    return true;
  }
  if (id.startsWith('rc-brw-')) {
    st.brew = id.slice(7) as BrewItemId;
    return true;
  }
  if (id.startsWith('rc-itm-')) {
    st.pick = id.slice(7) as ForgePick;
    return true;
  }
  if (id.startsWith('btn-fighter-hangar-')) {
    st.hangar = id.slice(19) as RegionId;
    return true;
  }
  if (id === 'btn-order-interceptor') {
    const r = pickHangar(party, st);
    return run(() =>
      orderInterceptor(party.econ, party.workshop, party.intercept, r, preset, party.research, party.base, party.campaign.regions)
    );
  }
  if (id.startsWith('btn-brew-')) {
    const b = id.slice(9) as BrewItemId;
    st.brew = b;
    return run(() => brewItem(party.econ, party.workshop, party.research, party.base, b, preset));
  }
  if (id.startsWith('btn-order-')) {
    const item = WORKSHOP_UI_ITEMS.find((x) => btnId(x) === id);
    if (item === undefined) return false;
    st.pick = item; // аудит PR #577: без кредитів обраний не перескакує на інший виріб
    return run(() => orderItem(party.econ, party.workshop, party.research, item, preset, party.base, party.campaign.regions));
  }
  return false;
}

// Де лежить кнопка замовлення виробу: вкладка картки «Кузні» («Наступний крок», next-step.ts); −1 — не виріб «Кузні».
// Т.636: модулі перехоплювача — вкладка «Перехоплювач» (3); 'interceptor' — вона ж, плитка нового перехоплювача.
export function forgeGroupOf(id: ForgePick): number {
  if (id === 'interceptor') return FIGHTER_GROUP;
  return FORGE_GROUPS.findIndex((g) => g.ids.includes(id));
}
