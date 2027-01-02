// п20.4 (ADR-0165 п. 7, EARS 7; ADR-0168): вікно «Спорядження перед вильотом» — між «Запустити місію»
// (і «Атакувати Браму Розриву») та боєм. Картка на бійця загону: зброя — «Гарт» і наявна на складі
// «Кузні», предмети — плитки-перемикачі (п45.2, item-toggle.ts); «Висадити загін» запускає бій, «Скасувати» і Esc
// закривають вікно без бою (рішення власника п20.4 «А. Як запропоновано»). Штурм бази вікна не має.
// ADR-0354: картки — каруселлю: видно одну, стрілки гортають загін. ADR-0356: на картці — фігура бійця із зонами: око,
// броня, здобич, зброя, модуль; під нею — пояс витратників і рядок назви; зона відкриває плитки вибору поверх картки.
// п85.3 (ADR-0373): загін гортає і змах пальцем убік — `swipe` каже розпізнавачу (src/ui/swipe.ts), що їде й яку стрілку тиснути.
// Без графіки (іконки зброї — п20.5). Дані ядра → HTML; DOM чіпає лише контролер нижче.
import { robotIconHtml } from './robot-icon';
import type { Unit } from '../core/combat';
import { chosenSquad, careerOf, hospitalTicks, readySoldiers } from '../core/squad';
import { squadSize } from '../core/research';
import {
  LOOT_IDS,
  equipItem,
  equipWeapon,
  isLootItem,
  stockOf,
  swapArmor,
  swapWeaponMod,
  unequipItem,
  type ItemSlot,
  type LootItemId,
  type SoldierEquipment,
  type SoldierItemId,
  type ItemId,
  equipmentOf,
  itemUnlocked,
} from '../core/workshop';
import { ALL_FORGE_WEAPONS, WEAPON_MOD_IDS, moduleFits, type WeaponId, type WeaponModId } from '../core/weapons';
import { equipShare, type EquipStep } from '../core/equip-plan';
import type { Party } from '../core/save';
import { missionBonus } from '../core/economy';
import { regionOf, type RegionId } from '../core/regions';
import { armorEffect, bareMaxAp, itemEffect, lightArmorEffect, weaponEffect, weaponModEffect } from './effects';
import { guardDoubleTap } from './double-tap';
import {
  GEAR_SQUAD_ID,
  betterText,
  betterWeapon,
  gearButtonHtml,
  gearFighterId,
  gearStripHtml,
  slotsToFill,
  squadPlan,
  tapGear,
} from './equip-hints';
import { EQUIP_ITEMS, activeFighter } from './panels';
import { incidentTitle } from './incidents-panel';
import { regionName, ticksText } from './text';
import { t } from './i18n';
import { errorText } from './rule-text';
import { callsignText, itemText, soldierNameText, weaponCopyText } from './core-names';
import { weaponIconHtml } from './weapon-icon';
import { itemIconHtml } from './item-icon';
import { itemTileHtml, itemTileLabel } from './item-toggle';
import { portraitHtml } from './portrait';
import { faceButtonHtml } from './roles';
import type { SwipeDir, SwipeStage, SwipeSurface } from './swipe';
import figureUrl from '../../assets/operative-figure.webp';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// п52.3 (Т.497, ADR-0293): сцени місій — у mission-scene.ts (їх бере й мініатюра «Операцій»); тут — реекспорт
export { INCIDENT_SCENE, MISSION_SCENE_IDS, missionSceneUrl, type MissionSceneId } from './mission-scene';
import { INCIDENT_SCENE, missionSceneUrl, type MissionSceneId } from './mission-scene';
import { dangerHtml, missionDanger } from './danger';
import { MISSION_MOTION, sceneHtml } from './scene-motion';

// Що відкрило вікно: місія зонда, інциденту, печать, фінали трьох мет і вилазка.
export type BriefTarget =
  | { kind: 'probe'; probeId: string }
  | { kind: 'incident'; incidentId: string }
  | { kind: 'seal'; region: RegionId }
  | { kind: 'gate' | 'heart' | 'sortie' | 'finale' }
  | { kind: 'rite' | 'ritual' } // п36.7 (ADR-0270): «Обряд» і «Зірвати ритуал»; смуга зі сценою — п36.8
  | { kind: 'storm' | 'last-stand' }; // п40.3 (ADR-0277): «Штурм району» й «Остання оборона» облоги

// Смуга брифінгу: сцена, назва місії й район (якщо є).
export interface MissionBrief {
  scene: MissionSceneId;
  title: string;
  region?: RegionId;
  bonus?: number; // п42.7 (Т.423; рішення власника «У «Спорядженні»»): премія за перемогу — лише місія зонда
  kit?: true; // ADR-0371 п. 41: місія видає апарати на бій — рядок про це
}

export function missionBrief(party: Party, target: BriefTarget): MissionBrief | null {
  switch (target.kind) {
    case 'probe': {
      const p = party.geo.probes.find((u) => u.id === target.probeId);
      if (p === undefined) return null;
      // п42.7 (Т.423): премія — та сама, що зарахує перемога (missionBonus за типом зонда й пресетом, battle.ts)
      const bonus = missionBonus(p.kind, party.campaign.preset);
      return p.kind === 'збирач'
        ? { scene: 'probe-harvester', title: t('brief.harvester'), region: regionOf(p.pos), bonus }
        : { scene: 'probe-scout', title: t('brief.scout'), region: regionOf(p.pos), bonus };
    }
    case 'incident': {
      const inc = party.campaign.incidents.list.find((i) => i.id === target.incidentId);
      if (inc === undefined) return null;
      return {
        scene: INCIDENT_SCENE[inc.type],
        title: incidentTitle(inc.type),
        region: inc.region,
        ...(inc.type === 'заслін' ? { kit: true as const } : {}),
      };
    }
    case 'seal':
      return { scene: 'seal', title: t('brief.seal'), region: target.region };
    case 'gate':
      return { scene: 'gate', title: t('ops.gate.title') };
    case 'heart':
      return { scene: 'heart', title: t('ops.heart.title') };
    case 'sortie':
      return { scene: 'sortie', title: t('brief.sortie', { n: (party.campaign.third?.sorties ?? 0) + 1 }) };
    case 'finale':
      return { scene: 'finale', title: t('ops.finale.title') };
    // п36.8 (Т.374, ADR-0270 п. 8): «Обряд» — у районі активного обряду; фінал — у районі зрадника (ADR-0270 п. 6)
    case 'rite': {
      const rite = party.campaign.betrayal?.rite;
      return { scene: 'rite', title: t('brief.rite'), ...(rite === undefined ? {} : { region: rite.region }) };
    }
    case 'ritual': {
      const b = party.campaign.betrayal;
      return { scene: 'ritual', title: t('brief.ritual'), ...(b === undefined ? {} : { region: b.traitor }) };
    }
    // п40.3 (ADR-0277 п. 3, 6); сцени — п40.4 (Т.403): барикада на вулиці району і зала ядра вузла
    case 'storm': {
      const storm = party.campaign.siege?.storm;
      return { scene: 'storm', title: t('brief.storm'), ...(storm === undefined ? {} : { region: storm.region }) };
    }
    case 'last-stand':
      return { scene: 'last-stand', title: t('brief.lastStand') };
  }
}

export function briefHtml(b: MissionBrief | null, danger = ''): string {
  if (b === null) return '';
  const url = missionSceneUrl(b.scene);
  return (
    '<div class="lo-brief' +
    (url === null ? '' : ' has-scene') +
    '" data-scene="' +
    b.scene +
    '">' +
    (url === null ? '' : '<div class="lo-scene">' + sceneHtml(url, MISSION_MOTION[b.scene]) + '</div>') +
    '<div class="lo-cap"><b>' +
    esc(b.title) +
    '</b>' +
    (b.region === undefined ? '' : '<span>' + esc(t('brief.region', { region: regionName(b.region) })) + '</span>') +
    // п42.7 (Т.423; рішення власника «У «Спорядженні»» 10.12.2026): після п42.2 премії видно лише в підказці
    // чипа «Баланс» — на дотику її немає; рядок перед вильотом
    // п52.3 (Т.497, ADR-0293 п. 4): премія — значком «¤ +N» (слова — для зчитувача і в підказці)
    (b.bonus === undefined
      ? ''
      : '<span id="lo-bonus" title="' +
        t('brief.bonus', { n: b.bonus }) +
        '"><span aria-hidden="true">¤</span><span class="sr-only"> ' +
        t('brief.bonusSr') +
        '</span> +' +
        b.bonus +
        '</span>') +
    (b.kit === undefined ? '' : '<span class="lo-kit">' + esc(t('brief.cordonKit')) + '</span>') +
    danger +
    '</div></div>'
  );
}

// Зброя на вибір бійцеві: «Гарт» завжди, зброя з «Кузні» — що вже при ньому або є на складі.
// п29.10 (ADR-0244): уся зброя «Кузні» («Грім» і «Гейзер» теж) — і та, що на складі лише з модулем
export function weaponChoices(party: Party, soldier: Unit): WeaponId[] {
  const held = equipmentOf(party.workshop, soldier.id)?.weapon;
  return ['rifle', ...ALL_FORGE_WEAPONS.filter((id) => id === held || party.workshop.store[id] > 0 || storedMod(party, id) !== undefined)];
}

// Т.319 (#648; рішення власника «А»): копія зброї на вибір — зброя з модулем чи без (mod).
export interface WeaponPick {
  id: WeaponId;
  mod?: WeaponModId;
}

// Т.319 (#648; рішення власника «А»): окрема кнопка на кожну копію — «Гарт», потім для кожної зброї з weaponChoices
// копія без модуля і з кожним модулем (порядок WEAPON_MOD_IDS), що є на складі чи вже в бійця.
export function weaponPicks(party: Party, soldier: Unit): WeaponPick[] {
  const eq = equipmentOf(party.workshop, soldier.id);
  return weaponChoices(party, soldier).flatMap((id): WeaponPick[] => {
    if (id === 'rifle') return [{ id }];
    return [undefined, ...WEAPON_MOD_IDS]
      .filter((m) => (eq?.weapon === id && eq.mod === m) || stockOf(party.workshop, id, m) > 0)
      .map((m) => (m === undefined ? { id } : { id, mod: m }));
  });
}

// Перший модуль, з яким зброя id лежить на складі (`modded`), — коли без модуля її немає.
function storedMod(party: Party, id: Exclude<WeaponId, 'rifle'>): WeaponModId | undefined {
  return WEAPON_MOD_IDS.find((m) => stockOf(party.workshop, id, m) > 0);
}

// ADR-0374 п. 10: ▲ у кутку зони зброї й плитки кращої копії; слова — у підписі й підказці кнопки
const BETTER_MARK = '<span class="lo-better" aria-hidden="true">▲</span>';

// Т.319 (#648): id кнопки копії — зброя, а з модулем — ще й модуль
function weaponPickId(soldier: Unit, p: WeaponPick): string {
  return 'btn-lo-w-' + soldier.id + '-' + p.id + (p.mod !== undefined ? '-' + p.mod : '');
}

// п29.10 (рішення власника «Рядки в картці бійця»): модулі на вибір для зброї бійця — що пасують і є на складі (чи вже
// стоять); без зброї «Кузні» — порожньо.
function modChoices(party: Party, soldier: Unit): WeaponModId[] {
  const eq = equipmentOf(party.workshop, soldier.id);
  const w = eq?.weapon;
  if (w === undefined) return [];
  return WEAPON_MOD_IDS.filter((m) => moduleFits(w, m) && (eq?.mod === m || party.workshop.store[m] > 0));
}

// Броня бійця: без, легка чи важка (одна на бійця, equipItem ядра).
export type ArmorPick = 'none' | 'light' | 'heavy';
function armorOf(eq: SoldierEquipment | undefined): ArmorPick {
  return eq?.armor === true ? 'heavy' : eq?.light === true ? 'light' : 'none';
}

function button(id: string, text: string, title: string, extra = '', icon = '', after = ''): string {
  return '<button type="button" id="' + id + '" title="' + esc(title) + '"' + extra + '>' + icon + esc(text) + after + '</button>';
}

// п45.2 (Т.443, ADR-0285 М1): картинка на плитці предмета «видати/зняти» — плитка 44 px з рамкою
export const LOADOUT_TILE_PX = 36;

// п22.7 (ADR-0189, рішення власника «А. Плитка «Стимул»»): витратники казана — лише у вікні перед вильотом
// (картка ростера їх не показує — висота картки без змін). Еліксир уже містить стимулятор і щит.
export const BREW_EQUIP: [SoldierItemId, ItemSlot][] = [
  ['stim', 'stim'],
  ['shield', 'shield'],
  ['elixir', 'elixir'],
  ['smoke', 'smoke'],
];
// Пояс фігури (ADR-0356): броня й око — зони
const BELT_ITEMS = [...EQUIP_ITEMS.filter(([, slot]) => slot !== 'armor' && slot !== 'light' && slot !== 'optics'), ...BREW_EQUIP];

// Видати зараз не можна: еліксир разом зі стимулятором чи щитом (equipItem ядра — той самий throw).
function clashes(eq: SoldierEquipment | undefined, slot: keyof SoldierEquipment): boolean {
  return (
    (slot === 'elixir' && (eq?.stim === true || eq?.shield === true)) || ((slot === 'stim' || slot === 'shield') && eq?.elixir === true)
  );
}

const lootPickId = (s: Unit, id: LootItemId): string => 'btn-lo-l-' + s.id + '-' + id;
const modBtnId = (s: Unit, m: WeaponModId): string => 'btn-lo-m-' + s.id + '-' + m;
const armorBtnId = (s: Unit, a: ArmorPick): string => 'btn-lo-a-' + s.id + '-' + a;

// Вироби на вибір бійцеві: той, що при ньому, і наявні на складі.
function lootChoices(party: Party, soldier: Unit): LootItemId[] {
  const held = equipmentOf(party.workshop, soldier.id)?.loot;
  return LOOT_IDS.filter((id) => id === held || party.workshop.store[id] > 0);
}

// ADR-0356: зони, що відкривають плитки вибору; око — теж зона, але видається одним тапом, як витратники
const PICK_ZONES = ['armor', 'loot', 'weapon', 'mod'] as const;
export type PickZone = (typeof PICK_ZONES)[number];
export const zoneId = (zone: PickZone, unit: string): string => 'btn-lo-' + zone + '-' + unit;
const itemBtnId = (unit: string, item: SoldierItemId): string => 'btn-lo-i-' + unit + '-' + item;
const ZONE_PX = 36;
const ZONE_WEAPON_W = 68;
const FIGURE_W = 289; // assets/operative-figure.webp (scripts/assets/convert_figure_t733.py)
const FIGURE_H = 589;
// Куди на фігурі веде лінія зони, частки її ширини й висоти: шолом, груди, плече, рука, зброя в руці
const ZONE_ANCHOR: Readonly<Record<'eye' | PickZone, readonly [number, number]>> = {
  eye: [0.5, 0.13],
  armor: [0.4, 0.33],
  loot: [0.74, 0.23],
  weapon: [0.8, 0.62],
  mod: [0.82, 0.8],
};

// Що торкнулись останнім на картці — його назва в рядку; немає — назва зброї в руках (на дотику підказок немає)
export type Touched = SoldierItemId | WeaponModId | LootItemId;

// Зона фігури: held — річ при бійцеві, none — порожня, та є що видати (stock штук), empty — нема чого видати: тап веде в
// «Кузню» (ADR-0364 п. 15), а в погоні й повітряному бою, коли картину бази сховано, зона вимкнена
interface Zone {
  kind: 'eye' | PickZone;
  id: string;
  state: 'held' | 'none' | 'empty';
  label: string;
  title: string;
  icon: string;
  stock: number;
  open?: boolean; // плитки вибору цієї зони відкрито; в ока їх немає
  avail: boolean; // ADR-0362: «Спорядити» цього вікна покладе сюди річ
  better?: string; // ADR-0374: «Спорядити» цього вікна замінить річ на кращу — підказка «є краще»
  off: boolean;
}

function zoneHtml(z: Zone): string {
  const hint = z.better === undefined ? '' : '. ' + z.better;
  return button(
    z.id,
    '',
    z.title + hint,
    ' class="lo-zone ' +
      z.state +
      (z.avail ? ' gear-avail' : '') +
      '" data-zone="' +
      z.kind +
      '" aria-label="' +
      esc(z.label + hint) +
      '"' +
      (z.state === 'empty' && !z.off
        ? '' // кнопка переходу: не перемикач і плиток не відкриває
        : z.open === undefined
          ? ' aria-pressed="' + (z.state === 'held') + '"'
          : ' aria-expanded="' + z.open + '"') +
      (z.off ? ' disabled' : ''),
    z.icon,
    z.state === 'none' ? '<span class="itm-n" aria-hidden="true">×' + z.stock + '</span>' : hint === '' ? '' : BETTER_MARK
  );
}

const ARMOR_ITEM = { light: 'light-armor', heavy: 'armor' } as const satisfies Record<Exclude<ArmorPick, 'none'>, SoldierItemId>;
const armorText = (a: Exclude<ArmorPick, 'none'>, bare: number): string =>
  itemText(ARMOR_ITEM[a]) + ': ' + (a === 'light' ? lightArmorEffect(bare) : armorEffect(bare));

const stockSum = (party: Party, ids: readonly (SoldierItemId | WeaponModId | LootItemId)[]): number =>
  ids.reduce((sum, id) => sum + party.workshop.store[id], 0);

// Зони бійця (рішення 2 і 3): бліда картинка порожньої — око, легка броня, «Плащ тіні», приціл
function zonesOf(party: Party, s: Unit, open: PickZone | undefined, plan: readonly EquipStep[]): Zone[] {
  const fill = slotsToFill(party, s.id, plan);
  const better = betterWeapon(party, s.id, plan);
  const eq = equipmentOf(party.workshop, s.id);
  const air = activeFighter(party) !== null;
  const icon = (id: SoldierItemId | WeaponModId | LootItemId): string => itemIconHtml(id, ZONE_PX, 'itm-icon', true);
  const zone = (kind: PickZone, held: { label: string; title: string } | undefined, stock: number, pic: string): Zone => {
    const state = held !== undefined ? 'held' : stock > 0 ? 'none' : 'empty';
    const label = held?.label ?? (kind === 'weapon' ? '' : t(`loadout.${kind}.${state === 'none' ? 'none' : 'empty'}`, { n: stock }));
    return {
      kind,
      id: zoneId(kind, s.id),
      state,
      label,
      title: held?.title ?? label,
      icon: pic,
      stock,
      open: open === kind,
      // модуль на зброю-заміну до нинішньої не пасує: зона порожня й веде до «Кузні», тож пунктиру «видасть сюди» не має
      avail: fill.has(kind) && state !== 'empty',
      ...(kind === 'weapon' && better !== undefined ? { better: betterText(better) } : {}),
      off: state === 'empty' && air,
    };
  };
  const eye = eq?.optics === true;
  const eyes = party.workshop.store.optics;
  const eyeState = eye ? 'held' : eyes > 0 ? 'none' : 'empty';
  const armor = armorOf(eq);
  const loot = eq?.loot;
  const w: WeaponPick = { id: eq?.weapon ?? 'rifle', mod: eq?.mod };
  const mods = modChoices(party, s);
  return [
    {
      kind: 'eye',
      id: itemBtnId(s.id, 'optics'),
      state: eyeState,
      label: eyeState === 'empty' ? t('loadout.eye.empty') : itemTileLabel({ item: 'optics', on: eye, stock: eyes }),
      title: eyeState === 'empty' ? t('loadout.eye.empty') : itemText('optics') + stockText(eye, eyes),
      icon: icon('optics'),
      stock: eyes,
      avail: fill.has('eye'),
      off: eyeState === 'empty' && air,
    },
    zone(
      'armor',
      armor === 'none'
        ? undefined
        : { label: t('loadout.armor.held', { item: itemText(ARMOR_ITEM[armor]) }), title: armorText(armor, bareMaxAp(s, eq)) },
      stockSum(party, ['light-armor', 'armor']),
      icon(armor === 'heavy' ? 'armor' : 'light-armor')
    ),
    zone(
      'loot',
      loot === undefined
        ? undefined
        : { label: t('loadout.loot.held', { item: itemText(loot) }), title: itemText(loot) + ': ' + itemEffect(loot) },
      stockSum(party, LOOT_IDS),
      icon(loot ?? 'cloak')
    ),
    // «Гарт» при бійцеві завжди, тож ця зона не буває порожньою
    zone(
      'weapon',
      { label: t('loadout.weapon.held', { item: weaponCopyText(w) }), title: weaponCopyText(w) + ': ' + weaponEffect(w.id) },
      0,
      weaponIconHtml(w.id, ZONE_WEAPON_W, 'wpn-icon', true)
    ),
    ...(eq?.weapon === undefined
      ? []
      : [
          zone(
            'mod',
            eq.mod === undefined
              ? undefined
              : { label: t('loadout.mod.held', { item: itemText(eq.mod) }), title: itemText(eq.mod) + ': ' + weaponModEffect(eq.mod) },
            stockSum(party, mods),
            icon(eq.mod ?? 'scope')
          ),
        ]),
  ];
}

// ADR-0364 п. 15: що показує «Кузня» з порожньої зони — око саме, в інших перша річ зони, виробництво якої відкрито;
// undefined — такої немає
export function forgeItemFor(party: Party, s: Unit, zone: 'eye' | PickZone): ItemId | undefined {
  if (zone === 'eye') return 'optics';
  const w = equipmentOf(party.workshop, s.id)?.weapon;
  const ids: Record<PickZone, readonly ItemId[]> = {
    armor: ['light-armor', 'armor'],
    loot: LOOT_IDS,
    weapon: [], // «Гарт» при бійцеві завжди — ця зона порожньою не буває
    mod: w === undefined ? [] : WEAPON_MOD_IDS.filter((m) => moduleFits(w, m)),
  };
  return ids[zone].find((id) => itemUnlocked(party.research, id));
}

const stockText = (on: boolean, n: number): string => (on ? t('loadout.unequip') : t('loadout.issue', { n }));
const lootNote = (id: LootItemId): string => itemText(id) + ' · ' + itemEffect(id);

// Плитки вибору однієї зони (рішення 4) — поверх картки, поза її прокруткою. Рядок під плитками тримає місце найдовшого
// з можливих написів: плитки не зсуваються з-під пальця, коли він міняється.
function sheetHtml(party: Party, s: Unit, zone: PickZone, touched: Touched | undefined, plan: readonly EquipStep[]): string {
  const eq = equipmentOf(party.workshop, s.id);
  const store = party.workshop.store;
  const tile = (id: string, item: WeaponModId | LootItemId | 'armor' | 'light-armor', on: boolean, effect: string): string =>
    itemTileHtml(
      id,
      { item, on, stock: store[item], px: LOADOUT_TILE_PX },
      effect + (on ? t('loadout.unequip') : t('loadout.inStore', { n: store[item] }))
    );
  let tiles: string[];
  let notes: string[]; // усі можливі написи рядка
  let note: string | undefined;
  if (zone === 'weapon') {
    const picks = weaponPicks(party, s);
    const best = betterWeapon(party, s.id, plan);
    tiles = picks.map((p) => {
      // Т.319 (#648; рішення власника «А»): кнопка на копію — «Шквал», «Шквал · Приціл»
      const held = p.id === (eq?.weapon ?? 'rifle') && p.mod === eq?.mod;
      const stock = p.id === 'rifle' || held ? '' : t('loadout.inStore', { n: stockOf(party.workshop, p.id, p.mod) });
      const better = best !== undefined && best.id === p.id && best.mod === p.mod; // саме та копія, яку дасть «Спорядити»
      const hint = better ? '. ' + betterText(best) : '';
      return button(
        weaponPickId(s, p),
        '',
        weaponCopyText(p) + ': ' + weaponEffect(p.id) + (p.mod !== undefined ? '; ' + weaponModEffect(p.mod) : '') + stock + hint,
        ' class="lo-weapon' +
          (better ? ' better' : '') +
          '" aria-pressed="' +
          held +
          '" aria-label="' +
          esc(weaponCopyText(p) + hint) +
          '"',
        weaponIconHtml(p.id, LOADOUT_WEAPON_W, 'wpn-icon', true), // п20.5 (ADR-0169)
        // копії тієї самої зброї різнить лише модуль — його картинка в куті плитки
        (p.mod === undefined ? '' : itemIconHtml(p.mod, WEAPON_MOD_PX, 'itm-icon lo-wmod', true)) + (better ? BETTER_MARK : '')
      );
    });
    notes = picks.map(weaponCopyText);
    note = weaponCopyText({ id: eq?.weapon ?? 'rifle', mod: eq?.mod });
  } else if (zone === 'armor') {
    const armor = armorOf(eq);
    const bare = bareMaxAp(s, eq);
    const picks = (['light', 'heavy'] as const).filter((a) => a === armor || store[ARMOR_ITEM[a]] > 0);
    tiles = [
      button(
        armorBtnId(s, 'none'),
        t('loadout.noArmor'),
        t('loadout.noArmorTitle', { ap: bare }),
        ' aria-pressed="' + (armor === 'none') + '"'
      ),
      ...picks.map((a) => tile(armorBtnId(s, a), ARMOR_ITEM[a], a === armor, armorText(a, bare))),
    ];
    notes = picks.map((a) => itemText(ARMOR_ITEM[a]));
    if (touched === 'armor' || touched === 'light-armor') note = itemText(touched);
    else if (armor !== 'none') note = itemText(ARMOR_ITEM[armor]);
  } else if (zone === 'mod') {
    const picks = modChoices(party, s);
    tiles = picks.map((m) => tile(modBtnId(s, m), m, eq?.mod === m, itemText(m) + ': ' + weaponModEffect(m)));
    notes = picks.map(itemText);
    const m = picks.find((x) => x === touched) ?? eq?.mod;
    if (m !== undefined) note = itemText(m);
  } else {
    const picks = lootChoices(party, s);
    tiles = picks.map((id) => tile(lootPickId(s, id), id, id === eq?.loot, itemText(id) + ': ' + itemEffect(id)));
    notes = picks.map(lootNote);
    const id = touched !== undefined && isLootItem(touched) ? touched : eq?.loot;
    if (id !== undefined) note = lootNote(id);
  }
  return (
    '<div class="lo-sheet" data-zone="' +
    zone +
    '" role="group" aria-labelledby="' +
    zoneId(zone, s.id) +
    '"><div class="lo-row lo-tiles">' +
    tiles.join('') +
    '</div><div class="lo-note lo-notes" aria-hidden="true">' +
    notes.map((n) => '<span' + (n === note ? ' class="on"' : '') + '>' + esc(n) + '</span>').join('') +
    '</div></div>'
  );
}

// Ширина іконки зброї на плитці вибору, CSS px (висота — третина): без назви поруч — якнайбільша, що влазить у плитку на 320 px
export const LOADOUT_WEAPON_W = 56;
const WEAPON_MOD_PX = 20;
// п52.3 (Т.497, ADR-0293 п. 4): бюст на плитці бійця і число гнізд предметів (порожні — рамкою, як на макеті)
const LOADOUT_BUST = 36;
export const LOADOUT_SLOTS = 2;

// п58.2 (ADR-0307 п. 1; макет t568/pick.jpg): рядок вибору загону — бюст і позивний кожного оперативника ростеру;
// обраний — aria-pressed, поранений — сірий з часом лікарні й вимкнений; повний загін — решта вимкнена.
const PICK_BUST = 24;
const PICK_WEAPON_W = 40;

// ADR-0354: скільки речей зі складу при бійцеві — зброя «Кузні», модуль, броня, предмети й виріб зі здобичі. Позначка на
// бюсті каже, кого вже споряджено, не гортаючи карток.
function issuedCount(party: Party, id: string): number {
  return Object.values(equipmentOf(party.workshop, id) ?? {}).filter((v) => v !== undefined && v !== false).length;
}
const faceId = (id: string): string => 'btn-lo-face-' + id;
export const pickId = (id: string): string => 'btn-lo-pick-' + id;

// ADR-0381 п. 16–17: «Борсук» поруч із бійцями — їде в цей бій, лишається на складі чи в цей бій не їде зовсім
type RobotSeat = 'on' | 'off' | 'no';
const ROBOT_PICK = pickId('robot');
const robotTile = (seat: RobotSeat): string =>
  button(
    ROBOT_PICK,
    itemText('robot'),
    t(`loadout.robot.${seat}`),
    ' class="lo-pick lo-robot" aria-pressed="' + (seat === 'on') + '"' + (seat === 'no' ? ' disabled' : ''),
    robotIconHtml(PICK_BUST),
    seat === 'on' ? '<span class="itm-n lo-issued" aria-hidden="true">✓</span>' : ''
  );

function pickRowHtml(
  party: Party,
  squad: readonly Unit[],
  shownId: string | undefined,
  plan: readonly EquipStep[],
  robot?: RobotSeat
): string {
  const max = squadSize(party.research);
  const on = new Set(squad.map((s) => s.id));
  const busts = party.roster.soldiers.map((s) => {
    const heal = hospitalTicks(party.roster, s.id);
    const career = careerOf(party.roster, s.id);
    const label = career ? callsignText(career.callsign) : soldierNameText(s.name);
    const hurt = heal === undefined ? '' : t('roster.hospital', { ticks: ticksText(heal) });
    const chosen = on.has(s.id);
    const off = heal !== undefined || (!chosen && on.size >= max);
    const issued = chosen ? issuedCount(party, s.id) : 0;
    return button(
      pickId(s.id),
      label,
      soldierNameText(s.name) +
        (career ? ' ' + t('shell.quoted', { s: callsignText(career.callsign) }) : '') +
        (hurt ? ' · ' + hurt : '') +
        (issued > 0 ? ' · ' + t('loadout.issued', { n: issued }) : '') +
        (heal === undefined && off ? ' · ' + t('loadout.pickFull') : ''), // аудит PR #993: чому вимкнено
      ' class="lo-pick' +
        (heal !== undefined ? ' hurt' : '') +
        '" aria-pressed="' +
        chosen +
        '"' +
        (s.id === shownId ? ' aria-current="true"' : '') +
        (off ? ' disabled' : ''),
      portraitHtml(s.id, PICK_BUST, 'lp' + s.id + '-'),
      (heal === undefined ? '' : '<small>✚ ' + esc(ticksText(heal)) + '</small>') +
        // зброя обраного бійця — під іменем: хто з чим летить, видно, не гортаючи карток
        (chosen ? weaponIconHtml(equipmentOf(party.workshop, s.id)?.weapon ?? 'rifle', PICK_WEAPON_W, 'wpn-icon', true) : '') +
        (issued > 0 ? '<span class="itm-n lo-issued" aria-hidden="true">✓' + issued + '</span>' : '') +
        (chosen ? gearStripHtml(party, s.id, plan) : '')
    );
  });
  if (robot !== undefined)
    busts.splice(Math.max(-1, ...party.roster.soldiers.map((s, i) => (on.has(s.id) ? i : -1))) + 1, 0, robotTile(robot));
  return (
    '<div class="lo-pickbox" role="group" aria-labelledby="lo-pick-cap"><div id="lo-pick-cap" class="lo-pick-cap">' +
    t('loadout.pick', { n: squad.length, max: max + (robot === 'on' ? t('loadout.robot.cap') : '') }) +
    '</div><div class="lo-pickrow">' +
    busts.join('') +
    '</div></div>'
  );
}

// Знак клавіші — лише в підказці: читачеві екрана клавішу каже aria-keyshortcuts
const arrowHtml = (id: string, sign: string, label: string, key: 'ArrowLeft' | 'ArrowRight', squad: number): string =>
  button(
    id,
    sign,
    label + (key === 'ArrowLeft' ? ' · ←' : ' · →'),
    ' class="lo-arrow" aria-label="' + esc(label) + '" aria-keyshortcuts="' + key + '"' + (squad < 2 ? ' disabled' : '')
  );

// Картка бійця: бюст, ім'я і HP; фігура із зонами обабіч; пояс витратників; рядок назви
function cardHtml(
  party: Party,
  s: Unit,
  on: boolean,
  touched: Touched | undefined,
  open: PickZone | undefined,
  plan: readonly EquipStep[]
): string {
  const share = equipShare(plan, s.id);
  const eq = equipmentOf(party.workshop, s.id);
  const career = careerOf(party.roster, s.id);
  const zones = zonesOf(party, s, open, plan);
  const side = (kinds: readonly Zone['kind'][]): string =>
    '<div class="lo-side">' +
    zones
      .filter((z) => kinds.includes(z.kind))
      .map(zoneHtml)
      .join('') +
    '</div>';
  // п45.2 (Т.443, ADR-0285 М1): предмет — плитка-перемикач (картинка, «✓» видано / «×N» на складі); предмет, якого
  // немає ні при бійцеві, ні на складі, чи еліксир разом зі стимулятором — без плитки, як до п45.2
  const belt = BELT_ITEMS.flatMap(([item, slot]) => {
    const has = eq?.[slot] === true;
    const stock = party.workshop.store[item];
    if (!has && (stock <= 0 || clashes(eq, slot))) return [];
    return [
      itemTileHtml(
        itemBtnId(s.id, item),
        { item, on: has, stock, px: LOADOUT_TILE_PX, avail: share.some((x) => x.id === item) },
        itemText(item) + stockText(has, stock)
      ),
    ];
  });
  return (
    '<div class="lo-card' +
    (on ? ' on' : '') +
    '" data-unit="' +
    s.id +
    // п52.3 (Т.497, ADR-0293 п. 4): бюст, ім'я з позивним, смужка HP; «HP» і «Предмети:» — для читача екрана
    '"><div class="lo-head">' +
    faceButtonHtml(faceId(s.id), 'lo-face', s.name, career, portraitHtml(s.id, LOADOUT_BUST, 'lo' + s.id + '-')) +
    '<span class="lo-name"><b>' +
    esc(soldierNameText(s.name)) +
    '</b>' +
    (career ? ' <span class="meta">' + esc(t('shell.quoted', { s: callsignText(career.callsign) })) + '</span>' : '') +
    '</span><span class="lo-hp' +
    (s.hp * 2 < s.maxHp ? ' low' : '') +
    '" title="HP ' +
    s.hp +
    '/' +
    s.maxHp +
    '"><i style="width:' +
    Math.round((100 * s.hp) / s.maxHp) +
    '%"></i></span><span class="sr-only">HP ' +
    s.hp +
    '/' +
    s.maxHp +
    '</span>' +
    gearButtonHtml(party, gearFighterId(s.id), share) +
    '</div><div class="lo-stage">' +
    side(['eye', 'armor']) +
    '<img class="lo-figure" src="' +
    figureUrl +
    '" width="' +
    FIGURE_W +
    '" height="' +
    FIGURE_H +
    '" alt="">' +
    side(['loot', 'weapon', 'mod']) +
    '<svg class="lo-lines" aria-hidden="true"></svg></div><div class="lo-row lo-items"><span class="sr-only">' +
    t('loadout.sr.items') +
    (belt.length > 0 ? '' : t('loadout.sr.empty')) +
    '</span> ' +
    belt.join('') +
    '<span class="lo-slot" aria-hidden="true"></span>'.repeat(Math.max(0, LOADOUT_SLOTS - belt.length)) +
    '</div><div class="lo-note" aria-hidden="true">' +
    esc(on && touched !== undefined ? itemText(touched) : weaponCopyText({ id: eq?.weapon ?? 'rifle', mod: eq?.mod })) +
    '</div></div>'
  );
}

// Стан картки перед гравцем: чия вона (решта — невидимі в тій самій клітинці: вікно не міняє висоти, коли гортаєш), що
// торкнулись останнім і чиї плитки вибору відкрито
export interface LoadoutView {
  shown?: string;
  touched?: Touched;
  open?: PickZone;
  robot?: RobotSeat;
}

// ADR-0362 п. 7: ромби небезпеки цієї місії для цього загону; сцени немає в таблиці — порожньо
function dangerOf(party: Party, squad: readonly Unit[], brief: MissionBrief | null): string {
  const level = brief === null ? undefined : missionDanger(party, brief.scene, squad);
  return level === undefined ? '' : dangerHtml(level);
}

// Вміст вікна для загону squad (ті самі бійці, що підуть у бій, — chosenSquad чи вибір гравця у вікні).
export function loadoutHtml(
  party: Party,
  squad: readonly Unit[],
  brief: MissionBrief | null = null,
  { shown = squad[0]?.id, touched, open, robot }: LoadoutView = {}
): string {
  const at = squad.find((s) => s.id === shown);
  const plan = squadPlan(party, squad); // ADR-0362: один план на смужки, зони й обидві кнопки вікна
  return (
    '<div class="panel screen-dialog"><h2 id="loadout-title" tabindex="-1">' +
    t('loadout.title') +
    '</h2>' +
    briefHtml(brief, dangerOf(party, squad, brief)) + // п35.3 (Т.360): смуга брифінгу — сцена місії, назва й район
    pickRowHtml(party, squad, shown, plan, robot) + // п58.2 (ADR-0307 п. 1): хто летить
    // п24.2 (ADR-0201; 220 (г)): картка прокручується, «Висадити загін» і «Скасувати» закріплені внизу вікна
    '<div class="lo-carousel">' +
    arrowHtml('btn-lo-prev', '‹', t('loadout.prev'), 'ArrowLeft', squad.length) +
    '<div class="lo-cards">' +
    squad.map((s) => cardHtml(party, s, s === at, touched, s === at ? open : undefined, plan)).join('') +
    '</div>' +
    (at !== undefined && open !== undefined ? sheetHtml(party, at, open, touched, plan) : '') +
    arrowHtml('btn-lo-next', '›', t('loadout.next'), 'ArrowRight', squad.length) +
    '</div><div class="lo-actions">' +
    button('btn-deploy', t('loadout.deploy'), t('loadout.deployTitle'), squad.length === 0 ? ' disabled' : '') +
    button('btn-deploy-cancel', t('common.cancel'), t('loadout.cancelTitle')) +
    gearButtonHtml(party, GEAR_SQUAD_ID, plan) +
    '</div></div>'
  );
}

// Лінії від зон до частин фігури: розміри картки — за CSS вікна, тож координати — з готової розкладки
function drawLines(card: Element | null): void {
  const stage = card?.querySelector('.lo-stage');
  const svg = stage?.querySelector('.lo-lines');
  if (!stage || !svg) return;
  const at = stage.getBoundingClientRect();
  const fig = stage.querySelector('.lo-figure')!.getBoundingClientRect();
  svg.innerHTML = [...stage.querySelectorAll<HTMLElement>('.lo-zone')]
    .map((b) => {
      const r = b.getBoundingClientRect();
      const [ax, ay] = ZONE_ANCHOR[b.dataset.zone as Zone['kind']];
      const x = fig.left + ax * fig.width - at.left;
      const y = fig.top + ay * fig.height - at.top;
      const from = (r.left < fig.left ? r.right : r.left) - at.left;
      return `<line x1="${from}" y1="${r.top + r.height / 2 - at.top}" x2="${x}" y2="${y}"/><circle cx="${x}" cy="${y}" r="2.5"/>`;
    })
    .join('');
}

// ADR-0373 (вибір власника «А. Сусідня поруч», п. 24): за пальцем їде картка бійця всередині `.lo-cards`, поруч — картка
// сусіда (вона вже лежить у тій самій клітинці сітки, лише невидима), з карткою — відкриті плитки вибору
const CARD_GAP = 6; // px між картками, поки вони їдуть
function cardStage(cards: HTMLElement, sheet: HTMLElement | null, dir: SwipeDir): SwipeStage {
  const all = [...cards.querySelectorAll<HTMLElement>('.lo-card')];
  const at = all.findIndex((c) => c.classList.contains('on'));
  const cur = all[at];
  const next = all[(at + dir + all.length) % all.length];
  const box = cards.getBoundingClientRect();
  const tiles = sheet?.getBoundingClientRect();
  const width = box.width + CARD_GAP;
  drawLines(next);
  next.style.visibility = 'visible';
  return {
    width,
    put(d) {
      cur.style.transform = `translateX(${d}px)`;
      next.style.transform = `translateX(${d + dir * width}px)`;
      if (sheet === null || tiles === undefined) return;
      // плитки лежать поза `.lo-cards`: обрізаємо по її краях, щоб не налазили на стрілки
      const right = Math.max(0, tiles.right + d - box.right);
      const left = Math.max(0, box.left - tiles.left - d);
      sheet.style.transform = `translateX(${d}px)`;
      sheet.style.clipPath = `inset(-24px ${right}px 0px ${left}px)`;
    },
    end() {
      for (const e of [cur, next, sheet]) e?.removeAttribute('style');
    },
  };
}

export interface LoadoutDeps {
  box: HTMLElement; // #loadout-dialog
  getParty(): Party;
  journal(text: string, cls: string): void;
  renderAll(): void; // панелі (склад, ростер) після видачі
  openProfile(id: string, opener: string): void; // ADR-0358: бюст у шапці картки — профіль бійця
  closed(): void; // вікно закрито без бою — фокус назад
  openForge(item?: ItemId): void; // ADR-0364 п. 15: порожня зона — «Кузня» на цій речі; вікно вже закрито без бою
}

export interface Loadout {
  open(go: (robot: boolean) => void, target?: BriefTarget): void; // відкрити перед боєм; «Висадити загін» — go(); target — смуга брифінгу
  close(): void;
  swipe(target: Element): SwipeSurface | null; // п85.3: поверхня змаху під пальцем; null — змаху тут немає
}

export function createLoadout(deps: LoadoutDeps): Loadout {
  let go: ((robot: boolean) => void) | null = null;
  let robotOn = true; // ADR-0381 п. 16: «Борсук» зі складу типово їде
  let target: BriefTarget | null = null;
  // п58.2 (ADR-0307 п. 1–2): обрані у вікні id; у ростер (roster.pick) — лише при висадці, якщо гравець міняв склад
  let picked: string[] = [];
  let changed = false;
  let shown: string | undefined; // ADR-0354: чия картка перед гравцем
  let touched: Touched | undefined; // остання натиснута річ на цій картці
  let sheet: PickZone | undefined; // ADR-0356: чиї плитки вибору відкрито

  let seen: string | undefined; // чию картку намальовано останньою

  const shownCard = (): Element | null => deps.box.querySelector('.lo-card.on');

  function show(id: string | undefined): void {
    shown = id;
    touched = undefined;
    sheet = undefined;
  }

  // Перемалювати вікно й повернути фокус на ту саму кнопку; з картки, яку відгорнули (from), — на таку саму кнопку нової; з
  // закритих плиток вибору — на їхню зону. Кнопки немає чи вона вимкнена — на стрілку: фокус поза вікном лишив би без клавіш
  function refresh(from?: string): void {
    const was = document.activeElement;
    const inSheet = was?.closest<HTMLElement>('.lo-sheet')?.dataset.zone;
    render();
    if (was === null || was.id === '') return;
    const zone = PICK_ZONES.find((z) => z === inSheet);
    const same = from === undefined || shown === undefined || was.id.startsWith(pickId('')) ? was.id : was.id.replace(from, shown);
    const id = zone !== undefined && sheet === undefined && shown !== undefined ? zoneId(zone, shown) : same;
    const b = document.getElementById(id);
    (b === null || (b instanceof HTMLButtonElement && b.disabled) ? document.getElementById('btn-lo-next') : b)?.focus();
  }

  function closeSheet(): void {
    sheet = undefined;
    refresh();
  }

  // Гортати загін по колу
  function turn(step: 1 | -1): void {
    const ids = squadNow().map((s) => s.id);
    if (go === null || ids.length < 2) return;
    const from = shown;
    show(ids[(ids.indexOf(shown ?? '') + step + ids.length) % ids.length]);
    refresh(from);
  }
  deps.box.tabIndex = -1; // клік по порожньому місцю чи тлу лишає фокус у вікні — ← → працюють далі
  deps.box.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowLeft') turn(-1);
    if (ev.key === 'ArrowRight') turn(1);
    if (ev.key === 'Escape' && sheet !== undefined) {
      ev.stopPropagation(); // Esc вікна (main.ts, на document) — «Скасувати»; перший лише закриває плитки
      closeSheet();
    }
  });
  // Тап поза плитками вибору закриває їх, а натиснута кнопка робить своє; зони перемикають плитки самі
  deps.box.addEventListener(
    'click',
    (ev) => {
      if (sheet === undefined || !(ev.target instanceof Element) || ev.target.closest('.lo-sheet, .lo-zone[aria-expanded]') !== null)
        return;
      // бюст бійця перед гравцем прибирає його із загону (ADR-0354) — тап, що лише закриває плитки, цього не робить
      if (ev.target.closest('.lo-pick[aria-current]') !== null) ev.stopPropagation();
      closeSheet();
    },
    true
  );
  window.addEventListener('resize', () => drawLines(shownCard()));

  // п58.2: загін — обрані у вікні, у порядку ростеру (висадка й ролі — як у бою)
  const squadNow = (): Unit[] => readySoldiers(deps.getParty().roster).filter((s) => picked.includes(s.id));

  function act(f: () => void): void {
    try {
      f();
    } catch (e) {
      deps.journal('✗ ' + errorText(e), 'lose');
    }
    deps.renderAll();
    refresh();
  }

  // Дія на картці: назва натиснутої речі — рядком під плитками
  function actOn(what: Touched | undefined, f: () => void): void {
    touched = what;
    act(f);
    revealNote();
  }

  // п72.2 (ADR-0339 EARS 1): смуга брифінгу та сама — її вузол лишається на місці, міняється решта вікна: знятий зі сторінки
  // й повернутий вузол починав би появу й наїзд картини заново
  // Прокрутка картки, рядка бюстів і плиток вибору теж лишається: перемальовані вузли починали б з початку
  function paint(html: string): void {
    const scrolled = ['.lo-cards', '.lo-pickrow', '.lo-sheet'].map((sel) => {
      const e = deps.box.querySelector(sel);
      return { sel, left: e?.scrollLeft ?? 0, top: e?.scrollTop ?? 0 };
    });
    replace(html);
    for (const { sel, left, top } of scrolled) {
      const e = deps.box.querySelector(sel);
      if (e === null) continue;
      e.scrollLeft = left;
      e.scrollTop = top;
    }
  }

  // Плитки, вищі за видиму частину картки: назва й ефект натиснутої речі — останнім рядком, тож докрутити до них
  function revealNote(): void {
    const tiles = deps.box.querySelector('.lo-sheet');
    const note = tiles?.querySelector('.lo-notes > .on');
    if (!tiles || !note) return;
    const at = tiles.getBoundingClientRect();
    const r = note.getBoundingClientRect();
    tiles.scrollTop += Math.max(0, Math.min(Math.ceil(r.bottom - at.bottom) + 3, r.top - at.top - 2));
  }

  // Низьке вікно: бюсти одним рядом, що гортається вбік, — бюст бійця перед гравцем має бути видно
  function revealBust(): void {
    const row = deps.box.querySelector('.lo-pickrow');
    const bust = row?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!row || !bust) return;
    const left = bust.offsetLeft;
    row.scrollLeft = Math.max(left + bust.offsetWidth - row.clientWidth, Math.min(row.scrollLeft, left));
  }

  function replace(html: string): void {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const old = deps.box.querySelector('.lo-brief');
    const next = tpl.content.querySelector('.lo-brief');
    // небезпека міняється з бронею й складом загону — самими ромбами, не всією смугою
    const danger = next?.querySelector('.lo-danger');
    if (danger) old?.querySelector('.lo-danger')?.replaceWith(danger.cloneNode(true));
    if (old === null || next === null || old.outerHTML !== next.outerHTML) {
      deps.box.replaceChildren(tpl.content);
      return;
    }
    for (const n of [...old.parentNode!.childNodes]) if (n !== old) n.remove();
    const nodes = [...next.parentNode!.childNodes];
    const at = nodes.indexOf(next);
    old.before(...nodes.slice(0, at));
    old.after(...nodes.slice(at + 1));
  }

  // Тап по зоні відкриває її плитки (фокус — на виданій речі чи першій плитці), повторний — закриває
  function toggleZone(zone: PickZone): void {
    if (sheet === zone) {
      closeSheet();
      return;
    }
    sheet = zone;
    touched = undefined;
    render();
    const tiles = deps.box.querySelector('.lo-sheet');
    (tiles?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? tiles?.querySelector('button'))?.focus();
  }

  const onTap = (id: string, f: (ev: MouseEvent) => void): void => {
    const b = document.getElementById(id);
    if (b !== null) b.onclick = f;
  };

  // «Спорядити» / «Повернути» загону чи бійця. Подвійний тап: на тому самому місці вже «Повернути» — другий клік зняв би видане
  function wireGear(party: Party, id: string, plan: () => EquipStep[]): void {
    onTap(id, (ev) => {
      guardDoubleTap(ev);
      touched = undefined;
      act(() => tapGear(party, id, plan));
    });
  }

  function toForge(ev: MouseEvent, item: ItemId | undefined): void {
    guardDoubleTap(ev); // під пальцем уже «Замовити»: другий клік витратив би гроші
    close();
    deps.openForge(item);
  }

  // Кнопки картки перед гравцем: зони, плитки вибору й пояс
  function wireCard(party: Party, s: Unit): void {
    const eq = equipmentOf(party.workshop, s.id);
    wireGear(party, gearFighterId(s.id), () => equipShare(squadPlan(party, squadNow()), s.id));
    onTap(faceId(s.id), () => deps.openProfile(s.id, faceId(s.id)));
    for (const zone of PICK_ZONES) onTap(zoneId(zone, s.id), () => toggleZone(zone));
    for (const p of weaponPicks(party, s))
      onTap(weaponPickId(s, p), () => {
        // Т.319 (#648): саме ця копія — без модуля чи з ним; та, що вже в бійця, — нічого
        if ((eq?.weapon ?? 'rifle') !== p.id || eq?.mod !== p.mod) actOn(undefined, () => equipWeapon(party.workshop, s, p.id, p.mod));
      });
    // п29.10: модуль — тап по стоїть знімає, по іншому — міняє (старий — на склад); Т.319 (#648): одним кроком ядра
    for (const m of modChoices(party, s)) onTap(modBtnId(s, m), () => actOn(m, () => swapWeaponMod(party.workshop, s, m)));
    // броня: чинна на склад, обрана зі складу — одним кроком ядра (Т.319, #648); тап по виданій — зняти (ADR-0356)
    onTap(armorBtnId(s, 'none'), () => actOn(undefined, () => swapArmor(party.workshop, s, 'none')));
    for (const a of ['light', 'heavy'] as const) {
      const item = ARMOR_ITEM[a];
      onTap(armorBtnId(s, a), () => actOn(item, () => swapArmor(party.workshop, s, armorOf(eq) === a ? 'none' : item)));
    }
    // п75.4: виріб — старий на склад, новий бійцеві; тап по виданому — лише зняти
    for (const id of lootChoices(party, s))
      onTap(lootPickId(s, id), () =>
        actOn(id, () => {
          const held = eq?.loot;
          if (held !== undefined) unequipItem(party.workshop, s, held);
          if (held !== id) equipItem(party.workshop, s, id);
        })
      );
    for (const [item, slot] of [['optics', 'optics'] as const, ...BELT_ITEMS])
      onTap(itemBtnId(s.id, item), () => actOn(item, () => (eq?.[slot] === true ? unequipItem : equipItem)(party.workshop, s, item)));
    // після решти: порожня зона не відкриває плиток і нічого не видає
    for (const z of zonesOf(party, s, undefined, []))
      if (z.state === 'empty') onTap(z.id, (ev) => toForge(ev, forgeItemFor(party, s, z.kind)));
  }

  function seat(): RobotSeat | undefined {
    if (deps.getParty().workshop.store.robot <= 0) return undefined;
    return target?.kind !== 'probe' && target?.kind !== 'incident' ? 'no' : robotOn ? 'on' : 'off';
  }

  function render(): void {
    if (go === null) return;
    const party = deps.getParty();
    const squad = squadNow();
    paint(loadoutHtml(party, squad, target === null ? null : missionBrief(party, target), { shown, touched, open: sheet, robot: seat() }));
    onTap(ROBOT_PICK, () => {
      robotOn = !robotOn;
      refresh();
    });
    drawLines(shownCard());
    if (shown !== seen) revealBust();
    seen = shown;
    const at = squad.find((s) => s.id === shown);
    if (at !== undefined) wireCard(party, at);
    wireGear(party, GEAR_SQUAD_ID, () => squadPlan(party, squadNow()));
    const max = squadSize(party.research);
    for (const s of party.roster.soldiers) {
      const b = document.getElementById(pickId(s.id)) as HTMLButtonElement;
      b.onclick = () => {
        // ADR-0307 EARS 2, ADR-0354: торкання обраного показує його картку, торкання показаного — прибирає (далі —
        // сусід праворуч); іншого — додає й показує, поки загін менший за ліміт
        if (picked.includes(s.id) && shown !== s.id) show(s.id);
        else if (picked.includes(s.id)) {
          const at = squad.findIndex((u) => u.id === s.id);
          const rest = squad.filter((u) => u.id !== s.id);
          picked = picked.filter((id) => id !== s.id);
          changed = true;
          show(rest.at(Math.min(at, rest.length - 1))?.id);
        } else if (picked.length < max) {
          picked = [...picked, s.id];
          changed = true;
          show(s.id);
        } else return;
        refresh();
      };
    }
    (document.getElementById('btn-lo-prev') as HTMLButtonElement).onclick = () => turn(-1);
    (document.getElementById('btn-lo-next') as HTMLButtonElement).onclick = () => turn(1);
    (document.getElementById('btn-deploy') as HTMLButtonElement).onclick = () => {
      if (squad.length === 0) return; // EARS 3: без жодного обраного не висаджуємо
      if (changed) party.roster.pick = squad.map((s) => s.id); // п58.2: бій бере chosenSquad — саме цих
      const run = go;
      const robot = seat() === 'on';
      close();
      run?.(robot);
    };
    (document.getElementById('btn-deploy-cancel') as HTMLButtonElement).onclick = () => {
      close();
      deps.closed();
    };
  }

  function open(next: (robot: boolean) => void, brief?: BriefTarget): void {
    go = next;
    robotOn = true;
    target = brief ?? null;
    changed = false;
    try {
      picked = chosenSquad(deps.getParty().roster, squadSize(deps.getParty().research)).map((s) => s.id); // п58.2: пам'ять загону
    } catch (e) {
      deps.journal('✗ ' + errorText(e), 'lose');
      go = null;
      target = null;
      return;
    }
    seen = undefined;
    show(squadNow()[0]?.id);
    deps.box.classList.remove('hidden');
    render();
    deps.box.querySelector<HTMLElement>('#loadout-title')?.focus();
  }

  function close(): void {
    go = null;
    target = null;
    deps.box.classList.add('hidden');
    deps.box.innerHTML = '';
  }

  // ADR-0373 п. 3, 17, 23: змах бере все вікно, крім ряду бюстів (він гортається сам), і тисне стрілку; з одним бійцем
  // стрілки вимкнено — змаху немає. Вікно під іншим вікном сюди не доходить: ціль дотику — те, що зверху
  function swipe(target: Element): SwipeSurface | null {
    const cards = deps.box.querySelector<HTMLElement>('.lo-cards');
    if (cards === null || !deps.box.contains(target) || target.closest('.lo-pickrow') !== null || squadNow().length < 2) return null;
    return {
      size: cards.getBoundingClientRect().width,
      go: (dir) => () => {
        const arrow = document.getElementById(dir === 1 ? 'btn-lo-next' : 'btn-lo-prev');
        arrow?.focus({ preventScroll: true }); // як справжній тап: інакше фокус лишився б на старій кнопці, і вікно гортало б до неї
        arrow?.click();
      },
      stage: (dir) => cardStage(cards, deps.box.querySelector('.lo-sheet'), dir),
    };
  }

  return { open, close, swipe };
}
