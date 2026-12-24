// п20.4 (ADR-0165 п. 7, EARS 7; ADR-0168): вікно «Спорядження перед вильотом» — між «Запустити місію»
// (і «Атакувати Браму Розриву») та боєм. Картка на бійця загону: зброя — «Гарт» і наявна на складі
// «Кузні», предмети — плитки-перемикачі (п45.2, item-toggle.ts); «Висадити загін» запускає бій, «Скасувати» і Esc
// закривають вікно без бою (рішення власника п20.4 «А. Як запропоновано»). Штурм бази вікна не має.
// ADR-0354: картки — каруселлю: видно одну, стрілки гортають загін; зброя — значками, назва — рядком під ними.
// Без графіки (іконки зброї — п20.5). Дані ядра → HTML; DOM чіпає лише контролер нижче.
import type { Unit } from '../core/combat';
import { chosenSquad, careerOf, hospitalTicks, readySoldiers } from '../core/squad';
import { squadSize } from '../core/research';
import {
  LOOT_IDS,
  equipItem,
  equipWeapon,
  stockOf,
  swapArmor,
  swapWeaponMod,
  unequipItem,
  type ItemSlot,
  type LootItemId,
  type SoldierEquipment,
  type SoldierItemId,
  equipmentOf,
} from '../core/workshop';
import { ALL_FORGE_WEAPONS, WEAPON_MOD_IDS, moduleFits, type WeaponId, type WeaponModId } from '../core/weapons';
import type { Party } from '../core/save';
import { missionBonus } from '../core/economy';
import { regionOf, type RegionId } from '../core/regions';
import { armorEffect, bareMaxAp, itemEffect, lightArmorEffect, weaponEffect, weaponModEffect } from './effects';
import { EQUIP_ITEMS } from './panels';
import { incidentTitle } from './incidents-panel';
import { regionName, ticksText } from './text';
import { t } from './i18n';
import { errorText } from './rule-text';
import { callsignText, itemText, soldierNameText, weaponText } from './core-names';
import { weaponIconHtml } from './weapon-icon';
import { itemIconHtml } from './item-icon';
import { itemTileHtml } from './item-toggle';
import { LOOT_EMPTY_HTML } from './loot-icon';
import { portraitHtml } from './portrait';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// п52.3 (Т.497, ADR-0293): сцени місій — у mission-scene.ts (їх бере й мініатюра «Операцій»); тут — реекспорт
export { INCIDENT_SCENE, MISSION_SCENE_IDS, missionSceneUrl, type MissionSceneId } from './mission-scene';
import { INCIDENT_SCENE, missionSceneUrl, type MissionSceneId } from './mission-scene';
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
      return { scene: INCIDENT_SCENE[inc.type], title: incidentTitle(inc.type), region: inc.region };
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

export function briefHtml(b: MissionBrief | null): string {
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

const weaponPickText = (p: WeaponPick): string => weaponText(p.id) + (p.mod !== undefined ? ' · ' + itemText(p.mod) : '');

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

// п44.4 (Т.438, ADR-0284: «картинку замість слова»): предмет, модуль і броня на кнопці — мальована картинка
// аркуша item-icons.png (назва — в aria-label картинки, ефект — у підказці кнопки), а не коротке слово.
const LOADOUT_ITEM_PX = 28;
// п45.2 (Т.443, ADR-0285 М1): картинка на плитці предмета «видати/зняти» — плитка 44 px з рамкою
export const LOADOUT_TILE_PX = 36;
const pic = (id: SoldierItemId | WeaponModId): string => itemIconHtml(id, LOADOUT_ITEM_PX, 'itm-icon', 'label');

// п22.7 (ADR-0189, рішення власника «А. Плитка «Стимул»»): витратники казана — лише у вікні перед вильотом
// (картка ростера їх не показує — висота картки без змін). Еліксир уже містить стимулятор і щит.
const BREW_EQUIP: [SoldierItemId, ItemSlot][] = [
  ['stim', 'stim'],
  ['shield', 'shield'],
  ['elixir', 'elixir'],
];
// п29.10: броня — свій рядок перемикачем; «Димова шашка» казана — поруч зі стимулятором
const LOADOUT_ITEMS = [
  ...EQUIP_ITEMS.filter(([, slot]) => slot !== 'armor' && slot !== 'light'),
  ...BREW_EQUIP,
  ['smoke', 'smoke'] as [SoldierItemId, ItemSlot],
];

// Видати зараз не можна: еліксир разом зі стимулятором чи щитом (equipItem ядра — той самий throw).
function clashes(eq: SoldierEquipment | undefined, slot: keyof SoldierEquipment): boolean {
  return (
    (slot === 'elixir' && (eq?.stim === true || eq?.shield === true)) || ((slot === 'stim' || slot === 'shield') && eq?.elixir === true)
  );
}

// п75.4 (ADR-0352 п. 7, 9, 23): виріб зі здобичі — одна плитка «Здобич» на бійця серед його предметів: порожня — флакон із
// зіркою і «×N» усіх виробів складу, видана — картинка виробу з «✓». Тап відкриває список виробів замість карток.
const lootBtnId = (s: Unit): string => 'btn-lo-loot-' + s.id;
const lootPickId = (s: Unit, id: LootItemId): string => 'btn-lo-l-' + s.id + '-' + id;
const LOOT_PICK_PX = 44;

// Вироби на вибір бійцеві: той, що при ньому, і наявні на складі.
function lootChoices(party: Party, soldier: Unit): LootItemId[] {
  const held = equipmentOf(party.workshop, soldier.id)?.loot;
  return LOOT_IDS.filter((id) => id === held || party.workshop.store[id] > 0);
}

function lootTileHtml(party: Party, s: Unit): string {
  if (lootChoices(party, s).length === 0) return '';
  const held = equipmentOf(party.workshop, s.id)?.loot;
  const n = LOOT_IDS.reduce((sum, id) => sum + party.workshop.store[id], 0);
  const label = held === undefined ? t('loadout.loot.none', { n }) : t('loadout.loot.held', { item: itemText(held) });
  return button(
    lootBtnId(s),
    '',
    label,
    ' class="itm-tile" aria-pressed="' + (held !== undefined) + '" aria-label="' + esc(label) + '"',
    held !== undefined
      ? itemIconHtml(held, LOADOUT_TILE_PX, 'itm-icon', true)
      : '<span class="itm-icon" style="width:' + LOADOUT_TILE_PX + 'px;height:' + LOADOUT_TILE_PX + 'px">' + LOOT_EMPTY_HTML + '</span>',
    held !== undefined ? '<span class="itm-mark" aria-hidden="true">✓</span>' : '<span class="itm-n" aria-hidden="true">×' + n + '</span>'
  );
}

// Список виробів бійця (замість карток загону): картинка, назва, ефект, «×N» чи «✓»; тап — видати чи зняти й назад до карток.
function lootPickHtml(party: Party, s: Unit): string {
  const held = equipmentOf(party.workshop, s.id)?.loot;
  const career = careerOf(party.roster, s.id);
  return (
    '<div class="lo-loot" role="group" aria-labelledby="lo-loot-cap"><div id="lo-loot-cap" class="lo-pick-cap">' +
    esc(t('loadout.loot.cap', { name: career ? callsignText(career.callsign) : soldierNameText(s.name) })) +
    '</div>' +
    lootChoices(party, s)
      .map((id) =>
        button(
          lootPickId(s, id),
          '',
          itemText(id) + (id === held ? t('loadout.unequip') : t('loadout.issue', { n: party.workshop.store[id] })),
          ' class="lo-loot-row" aria-pressed="' + (id === held) + '"',
          itemIconHtml(id, LOOT_PICK_PX, 'itm-icon', true),
          '<span><b>' +
            esc(itemText(id)) +
            ' <i>' +
            (id === held ? '✓' : '×' + party.workshop.store[id]) +
            '</i></b><small>' +
            esc(itemEffect(id)) +
            '</small></span>'
        )
      )
      .join('') +
    '</div>'
  );
}

// Ширина іконки зброї на плитці вікна, CSS px (висота — третина): без назви поруч — якнайбільша, що влазить у плитку на 320 px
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
export const pickId = (id: string): string => 'btn-lo-pick-' + id;

function pickRowHtml(party: Party, squad: readonly Unit[], shownId: string | undefined): string {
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
        (issued > 0 ? '<span class="itm-n lo-issued" aria-hidden="true">✓' + issued + '</span>' : '')
    );
  });
  return (
    '<div class="lo-pickrow" role="group" aria-labelledby="lo-pick-cap"><div id="lo-pick-cap" class="lo-pick-cap">' +
    t('loadout.pick', { n: squad.length, max }) +
    '</div>' +
    busts.join('') +
    '</div>'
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

// Вміст вікна для загону squad (ті самі бійці, що підуть у бій, — chosenSquad чи вибір гравця у вікні).
// lootFor — боєць, якому обирають виріб зі здобичі: замість карток — список виробів, внизу лише «Назад» (до карток)
// shownId — чия картка перед гравцем (решта — невидимі в тій самій клітинці: вікно не міняє висоти, коли гортаєш);
// note — назва натиснутого предмета, броні чи модуля на цій картці: на дотику підказок немає
export function loadoutHtml(
  party: Party,
  squad: readonly Unit[],
  brief: MissionBrief | null = null,
  lootFor?: Unit,
  shownId: string | undefined = squad[0]?.id,
  note = ''
): string {
  const cards = squad.map((s) => {
    const eq = equipmentOf(party.workshop, s.id);
    const heldW: WeaponId = eq?.weapon ?? 'rifle';
    const career = careerOf(party.roster, s.id);
    const weapons = weaponPicks(party, s)
      .map((p) => {
        // Т.319 (#648; рішення власника «А»): кнопка на копію — «Шквал», «Шквал · Приціл»
        const w = p.id;
        const held = w === heldW && p.mod === eq?.mod;
        const store = w === 'rifle' || held ? '' : t('loadout.inStore', { n: stockOf(party.workshop, w, p.mod) });
        return button(
          weaponPickId(s, p),
          '',
          weaponPickText(p) + ': ' + weaponEffect(w) + (p.mod !== undefined ? '; ' + weaponModEffect(p.mod) : '') + store,
          ' class="lo-weapon" aria-pressed="' + held + '" aria-label="' + esc(weaponPickText(p)) + '"',
          weaponIconHtml(w, LOADOUT_WEAPON_W, 'wpn-icon', true), // п20.5 (ADR-0169); назва — рядком під значками (ADR-0354)
          // копії тієї самої зброї різнить лише модуль — його картинка в куті плитки
          p.mod === undefined ? '' : itemIconHtml(p.mod, WEAPON_MOD_PX, 'itm-icon lo-wmod', true)
        );
      })
      .join('');
    // п29.10 (ADR-0244; рішення власника «Рядки в картці бійця»): модуль зброї «Кузні» і броня — свої рядки
    const mods = modChoices(party, s)
      .map((m) =>
        button(
          'btn-lo-m-' + s.id + '-' + m,
          '',
          itemText(m) +
            ': ' +
            weaponModEffect(m) +
            (eq?.mod === m ? t('loadout.unequip') : t('loadout.inStore', { n: party.workshop.store[m] })),
          ' class="lo-weapon lo-pic" aria-pressed="' + (eq?.mod === m) + '"',
          pic(m)
        )
      )
      .join('');
    const armor = armorOf(eq);
    const bare = bareMaxAp(s, eq);
    const armors = (['none', 'light', 'heavy'] as const)
      .filter((a) => a === 'none' || a === armor || party.workshop.store[a === 'light' ? 'light-armor' : 'armor'] > 0)
      .map((a) =>
        button(
          'btn-lo-a-' + s.id + '-' + a,
          a === 'none' ? t('loadout.noArmor') : '',
          a === 'none'
            ? t('loadout.noArmorTitle', { ap: bare })
            : itemText(a === 'light' ? 'light-armor' : 'armor') +
                ': ' +
                (a === 'light' ? lightArmorEffect(bare) : armorEffect(bare)) +
                (a === armor ? '' : t('loadout.inStore', { n: party.workshop.store[a === 'light' ? 'light-armor' : 'armor'] })),
          ' class="lo-weapon' + (a === 'none' ? '' : ' lo-pic') + '" aria-pressed="' + (a === armor) + '"',
          a === 'none' ? '' : pic(a === 'light' ? 'light-armor' : 'armor')
        )
      );
    // п45.2 (Т.443, ADR-0285 М1): предмет — плитка-перемикач (картинка, «✓» видано / «×N» на складі); предмет, якого
    // немає ні при бійцеві, ні на складі, чи еліксир разом зі стимулятором — без плитки, як до п45.2
    const items = LOADOUT_ITEMS.flatMap(([item, slot]) => {
      const on = eq?.[slot] === true;
      const stock = party.workshop.store[item];
      if (!on && (stock <= 0 || clashes(eq, slot))) return [];
      return [
        itemTileHtml(
          'btn-lo-i-' + s.id + '-' + item,
          { item, on, stock, px: LOADOUT_TILE_PX },
          itemText(item) + (on ? t('loadout.unequip') : t('loadout.issue', { n: stock }))
        ),
      ];
    });
    const lootTile = lootTileHtml(party, s);
    if (lootTile !== '') items.push(lootTile);
    return (
      // п52.3 (Т.497, ADR-0293 п. 4; макет t495/briefing): плитка бійця — бюст, ім'я з позивним, смужка HP, зброя
      // плитками; підписи рядків («Зброя:», «HP», «на складі нічого») — для зчитувача, приховані; гнізда предметів
      // без предмета — порожні рамки (до LOADOUT_SLOTS)
      '<div class="lo-card' +
      (s.id === shownId ? ' on' : '') +
      '" data-unit="' +
      s.id +
      '"><div class="lo-head">' +
      portraitHtml(s.id, LOADOUT_BUST, 'lo' + s.id + '-') +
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
      '</span></div><div class="lo-row lo-wpn"><span class="sr-only">' +
      t('loadout.sr.weapon') +
      '</span> ' +
      weapons +
      '</div><div class="lo-note lo-wname" aria-hidden="true">' +
      esc(weaponPickText({ id: heldW, mod: eq?.mod })) +
      '</div>' +
      (mods === '' ? '' : '<div class="lo-row"><span class="sr-only">' + t('loadout.sr.mod') + '</span> ' + mods + '</div>') +
      (armors.length > 1
        ? '<div class="lo-row"><span class="sr-only">' + t('loadout.sr.armor') + '</span> ' + armors.join('') + '</div>'
        : '') +
      '<div class="lo-row lo-items"><span class="sr-only">' +
      t('loadout.sr.items') +
      (items.length > 0 ? '' : t('loadout.sr.empty')) +
      '</span> ' +
      items.join('') +
      '<span class="lo-slot" aria-hidden="true"></span>'.repeat(Math.max(0, LOADOUT_SLOTS - items.length)) +
      '</div><div class="lo-note" aria-hidden="true">' +
      (s.id === shownId ? esc(note) : '') +
      '</div></div>'
    );
  });
  return (
    '<div class="panel screen-dialog"><h2 id="loadout-title" tabindex="-1">' +
    t('loadout.title') +
    '</h2>' +
    briefHtml(brief) + // п35.3 (Т.360): смуга брифінгу — сцена місії, назва й район
    (lootFor !== undefined ? '' : pickRowHtml(party, squad, shownId)) + // п58.2 (ADR-0307 п. 1): хто летить
    // п24.2 (ADR-0201; 220 (г)): картки прокручуються, «Висадити загін» і «Скасувати» закріплені внизу вікна
    (lootFor !== undefined
      ? '<div class="lo-cards">' + lootPickHtml(party, lootFor) + '</div>'
      : '<div class="lo-carousel">' +
        arrowHtml('btn-lo-prev', '‹', t('loadout.prev'), 'ArrowLeft', squad.length) +
        '<div class="lo-cards">' +
        cards.join('') +
        '</div>' +
        arrowHtml('btn-lo-next', '›', t('loadout.next'), 'ArrowRight', squad.length) +
        '</div>') +
    '<div class="lo-actions">' +
    (lootFor !== undefined
      ? button('btn-deploy-cancel', t('loadout.loot.back'), t('loadout.loot.backTitle'))
      : button('btn-deploy', t('loadout.deploy'), t('loadout.deployTitle'), squad.length === 0 ? ' disabled' : '') +
        button('btn-deploy-cancel', t('common.cancel'), t('loadout.cancelTitle'))) +
    '</div></div>'
  );
}

export interface LoadoutDeps {
  box: HTMLElement; // #loadout-dialog
  getParty(): Party;
  journal(text: string, cls: string): void;
  renderAll(): void; // панелі (склад, ростер) після видачі
  closed(): void; // вікно закрито без бою — фокус назад
}

export interface Loadout {
  open(go: () => void, target?: BriefTarget): void; // відкрити перед боєм; «Висадити загін» — go(); target — смуга брифінгу
  close(): void;
}

export function createLoadout(deps: LoadoutDeps): Loadout {
  let go: (() => void) | null = null;
  let target: BriefTarget | null = null;
  // п58.2 (ADR-0307 п. 1–2): обрані у вікні id; у ростер (roster.pick) — лише при висадці, якщо гравець міняв склад
  let picked: string[] = [];
  let changed = false;
  let lootFor: string | null = null; // п75.4: кому обирають виріб зі здобичі
  let shown: string | undefined; // ADR-0354: чия картка перед гравцем
  let note = ''; // назва останньої натиснутої речі на цій картці

  function show(id: string | undefined): void {
    shown = id;
    note = '';
  }

  // Перемалювати вікно й повернути фокус на ту саму кнопку; з картки, яку відгорнули (from), — на таку саму кнопку нової.
  // Кнопки більше немає — на стрілку: фокус поза вікном лишив би гравця без клавіш
  function refresh(from?: string): void {
    const was = document.activeElement?.id ?? '';
    render();
    const id = from === undefined || shown === undefined || was.startsWith(pickId('')) ? was : was.replace(from, shown);
    if (id !== '') (document.getElementById(id) ?? document.getElementById('btn-lo-next'))?.focus();
  }

  // Гортати загін по колу
  function turn(step: 1 | -1): void {
    const ids = squadNow().map((s) => s.id);
    if (go === null || lootFor !== null || ids.length < 2) return;
    const from = shown;
    show(ids[(ids.indexOf(shown ?? '') + step + ids.length) % ids.length]);
    refresh(from);
  }
  deps.box.tabIndex = -1; // клік по порожньому місцю чи тлу лишає фокус у вікні — ← → працюють далі
  deps.box.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowLeft') turn(-1);
    if (ev.key === 'ArrowRight') turn(1);
  });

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
  function actOn(name: string, f: () => void): void {
    note = name;
    act(f);
  }

  // п72.2 (ADR-0339 EARS 1): смуга брифінгу та сама — її вузол лишається на місці, міняється решта вікна: знятий зі сторінки
  // й повернутий вузол починав би появу й наїзд картини заново
  function paint(html: string): void {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const old = deps.box.querySelector('.lo-brief');
    const next = tpl.content.querySelector('.lo-brief');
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

  // п75.4: вибір виробу — старий на склад, новий бійцеві (тап по виданому — лише зняти) і назад до карток, фокус — на плитку
  function renderLootPick(party: Party, s: Unit): void {
    const back = (): void => {
      lootFor = null;
      render();
      document.getElementById(lootBtnId(s))?.focus();
    };
    for (const id of lootChoices(party, s)) {
      (document.getElementById(lootPickId(s, id)) as HTMLButtonElement).onclick = () => {
        const held = equipmentOf(party.workshop, s.id)?.loot;
        note = itemText(id);
        act(() => {
          if (held !== undefined) unequipItem(party.workshop, s, held);
          if (held !== id) equipItem(party.workshop, s, id);
        });
        back();
      };
    }
    (document.getElementById('btn-deploy-cancel') as HTMLButtonElement).onclick = back;
  }

  function openLoot(s: Unit): void {
    lootFor = s.id;
    render();
    const first = lootChoices(deps.getParty(), s)[0];
    document.getElementById(lootPickId(s, equipmentOf(deps.getParty().workshop, s.id)?.loot ?? first))?.focus();
  }

  function render(): void {
    if (go === null) return;
    const party = deps.getParty();
    const squad = squadNow();
    const looter = squad.find((s) => s.id === lootFor);
    paint(loadoutHtml(party, squad, target === null ? null : missionBrief(party, target), looter, shown, note));
    if (looter !== undefined) {
      renderLootPick(party, looter);
      return;
    }
    for (const s of squad) {
      for (const p of weaponPicks(party, s)) {
        const b = document.getElementById(weaponPickId(s, p)) as HTMLButtonElement;
        b.onclick = () => {
          // Т.319 (#648): саме ця копія — без модуля чи з ним; та, що вже в бійця, — нічого
          const eq = equipmentOf(party.workshop, s.id);
          if ((eq?.weapon ?? 'rifle') !== p.id || eq?.mod !== p.mod) actOn('', () => equipWeapon(party.workshop, s, p.id, p.mod));
        };
      }
      // п29.10: модуль — тап по стоїть знімає, по іншому — міняє (старий — на склад); Т.319 (#648): одним кроком ядра
      for (const m of modChoices(party, s)) {
        const b = document.getElementById('btn-lo-m-' + s.id + '-' + m) as HTMLButtonElement;
        b.onclick = () => actOn(itemText(m), () => swapWeaponMod(party.workshop, s, m));
      }
      // броня: чинна на склад, обрана зі складу — одним кроком ядра (Т.319, #648)
      for (const a of ['none', 'light', 'heavy'] as const) {
        const b = document.getElementById('btn-lo-a-' + s.id + '-' + a) as HTMLButtonElement | null;
        if (b === null) continue;
        const armor = a === 'none' ? 'none' : a === 'light' ? 'light-armor' : 'armor';
        b.onclick = () => actOn(armor === 'none' ? '' : itemText(armor), () => swapArmor(party.workshop, s, armor));
      }
      const loot = document.getElementById(lootBtnId(s));
      if (loot !== null) loot.onclick = () => openLoot(s);
      for (const [item, slot] of LOADOUT_ITEMS) {
        const b = document.getElementById('btn-lo-i-' + s.id + '-' + item) as HTMLButtonElement | null;
        if (b === null) continue;
        b.onclick = () =>
          actOn(itemText(item), () =>
            (equipmentOf(party.workshop, s.id)?.[slot] === true ? unequipItem : equipItem)(party.workshop, s, item)
          );
      }
    }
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
      close();
      run?.();
    };
    (document.getElementById('btn-deploy-cancel') as HTMLButtonElement).onclick = () => {
      close();
      deps.closed();
    };
  }

  function open(next: () => void, brief?: BriefTarget): void {
    go = next;
    target = brief ?? null;
    changed = false;
    lootFor = null;
    try {
      picked = chosenSquad(deps.getParty().roster, squadSize(deps.getParty().research)).map((s) => s.id); // п58.2: пам'ять загону
    } catch (e) {
      deps.journal('✗ ' + errorText(e), 'lose');
      go = null;
      target = null;
      return;
    }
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

  return { open, close };
}
