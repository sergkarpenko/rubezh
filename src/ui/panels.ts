// пR.2 (ADR-0037): панелі стану і топбара — винесено з main.ts без зміни
// поведінки. Тут — рендери колонки стану (сканери НЛО, винищувач, фінанси,
// ростер), чипи топбара (годинник, баланс, боєготові, кампанія), контекст-
// стрічка повітряного бою (П7.5) і екран перемоги кампанії (П8.3). Стан
// застосунку (party/mission/gameOver) модуль знає лише через Deps-інтерфейс;
// логіка ядра — виклики src/core, DOM — через хелпер el (src/ui/dom.ts).

import { itemAt } from '../core/lookup';
import { dayLevel } from './daylight';
import { hireCutPct, sensorRadar } from '../core/base';
import { gateKeyDone, gateOpen } from '../core/assault';
import { heartOpen } from '../core/second-goal';
import { TICK_MINUTES, WORLD_W, chebyshevWrap, detectedProbes, sensorRange, geoDay, missionTargets, type Probe } from '../core/geo';
import {
  fighterMaxHp,
  ARMOR_PLATES_HP,
  FIGHTER_REPAIR_COST,
  GUN_MODULE_DAMAGE,
  MAX_FIGHTERS,
  assignFighter,
  startIntercept,
  hangarPos,
  hangarSensors,
  fighterInBattle,
  repairRisksBankruptcy,
  startRepair,
  choosePilotSkill,
  MENTOR_RANK,
  pilotLevel,
  pilotSkillOptions,
  type Fighter,
} from '../core/intercept';
import { REGION_IDS, totalTrust, type RegionId } from '../core/regions';
import { drawRegionsLayer, regionRect, trustColor } from './regions-panel';
import { renderRegionCard } from './region-card';
import { drawIncidentsLayer, incidentBlockReason } from './incidents-panel';
import { armorShieldHtml } from './squad-strip';
import type { IncidentReward } from '../core/incidents';
import { canIntercept, fighterReady, renderOperations, secondTargets } from './operations-panel';
import fighterCardsUrl from '../../assets/fighter-cards.png'; // п39.5: перехоплювач «Ангара» — готовий і пошкоджений (Gemini)
import fighterSystemsUrl from '../../assets/fighter-systems.png'; // п67.4: машина зі щоглою чи форсажем (Gemini, у стилі fighter-cards)
// п28.2: умови перехоплення й цілей — у модулі панелі «Операції»; тут — для чинних імпортів
export { fighterReady, nearestReady } from './operations-panel';
import { dailyAllowance, hirePrice, missionBonus } from '../core/economy';
import { radarRange } from '../core/research';
import { allowancePct, ngTier } from '../core/campaign';
import type { Unit, Vec2 } from '../core/combat';
// П11.6 (ADR-0058): екіпірування в картці солдата ростеру — броня/оптика
// (постійні), гель/граната (витратні); дії — лише на геосцені.
import {
  equipItem,
  unequipItem,
  installArmorPlates,
  installGunModule,
  removeArmorPlates,
  removeGunModule,
  installSystem,
  removeSystem,
  isSystemItem,
  type FighterItemId,
  type SoldierItemId,
  type SystemItemId,
  interceptorCount,
  type SoldierEquipment,
  equipmentOf,
} from '../core/workshop';
import { readySoldiers, careerOf, hospitalTicks } from '../core/squad';
import type { Party } from '../core/save';
import { equipShare, type EquipStep } from '../core/equip-plan';
import { gunModuleEffect, itemEffect } from './effects';
import { fighterBaseHp, moduleIconHtml, pilotHtml, pilotRankText, skillEffectText, skillIconHtml, skillText } from './pilot';
import { createIcon } from './icons';
import {
  drawAnimFrame,
  drawFighterSprite,
  drawGatePortal,
  drawGeoBaseSprite,
  drawGeoTerrain,
  drawHangarSprite,
  drawProbeSprite,
  drawSensorFrame,
  canvasPalette,
} from '../render';
import { geoFlyer, lastFlightHeading, pendingFlyHeadings, pendingFlyStarts, type Anim } from '../core/render-core';
import { el, setWhy } from './dom';
import { squadDecisionLine } from './decisions';
import { portraitCell, portraitHtml } from './portrait';
import { weaponIconHtml, weaponIdOf } from './weapon-icon';
import { attr } from './item-icon';
import { itemTileInner, itemTileLabel } from './item-toggle';
import { guardDoubleTap } from './double-tap';
import {
  GEAR_ALL_ID,
  betterText,
  betterWeapon,
  fillsEmpty,
  gearButtonHtml,
  gearStripHtml,
  gearStripText,
  rosterPlan,
  tapGear,
  type WeaponCopy,
} from './equip-hints';
import { rankOf } from '../core/career';
import { callsignText, clockText, itemText, rankText, soldierNameText } from './core-names';
import { ROLE_INFO, careerPathHtml, chevronHtml, faceButtonHtml, roleLabel, whoText } from './roles';
import { GCELL } from './grid';
import { geoEventText, type LogCat } from './journal';
import { renderEndScreens, renderGoalPanel, renderThreatChip } from './campaign-panel';
import { hoursText, probeNo, regionName, ticksText } from './text';
import {
  MODULE_SLOTS,
  fighterPending,
  hangarGain,
  hangarPending,
  isReserve,
  mastUseless,
  moduleSlotFree,
  pendingRank,
} from './hangar-hint';
import { t } from './i18n';
import { errorText } from './rule-text';
import { fighterBtnId, fighterStatus, fighterWhere } from './fighter-texts';
import { REGION_BREATH_TRUST, type AmbientGeoLights, type AmbientGeoScene, type AmbientRegionEdge } from './ambient';

// п20.5: ширина іконки зброї в ростері, CSS px (42 × 14)
export const ROSTER_WEAPON_W = 42;
// п44.4 (Т.438, ADR-0284): картинка предмета на кнопці спорядження ростера, CSS px (аркуш item-icons.png)
const ROSTER_ITEM_PX = 32; // п45.2 (Т.443): плитка М1 — сім в один ряд колонки 284 px
// п59.3, п67.3 (ADR-0329): значки модулів картки «Ангара» — порядок, основа id кнопки, вид слота «система»
const MODULE_BTN: Readonly<Record<FighterItemId, string>> = {
  'gun-module': 'btn-gun',
  'armor-plates': 'btn-plates',
  'sensor-mast': 'btn-mast',
  afterburner: 'btn-afterburner',
};
const SYSTEM_KIND: Readonly<Record<SystemItemId, 'mast' | 'afterburner'>> = { 'sensor-mast': 'mast', afterburner: 'afterburner' };
// причини лише в підказці значка, без рядка під рядом: поруч уже «пошкоджений» і «Ремонт» чи сам встановлений модуль
const HINT_ONLY = ['rule.plates.damaged', 'rule.system.busyMast', 'rule.system.busyAfterburner'] as const;
// п21.4 (ADR-0178): сторона аватара (бюст у кільці) в рядку ростера, CSS px — рішення власника «Б. Більші» (40 / 32 / 32)
export const ROSTER_AVATAR = 40;

// П7: колір HP (чиста функція): повне — зелений, понад половину — жовтий, інакше — червоний.
export function hpColor(hp: number, maxHp: number): string {
  return hp >= maxHp ? 'rgb(var(--ok-74))' : hp > maxHp / 2 ? 'rgb(var(--gold-78a))' : 'rgb(var(--bad-79))';
}

// П11.6 (ADR-0058): предмети спорядження у картці оперативника — предмет каталогу «Кузні»
// і ключ екіпірування (п44.4: коротку мітку замінила картинка). Порядок фіксований (детермінізм).
// П12.6 (ADR-0064): ключі каталогу англійські; назви — з каталогу (WORKSHOP_CATALOG).
export const EQUIP_ITEMS: [SoldierItemId, keyof SoldierEquipment][] = [
  // п29.10 (ADR-0244): два види броні (одна на бійця, equipItem ядра) і «Глушник» «Кузні»
  ['armor', 'armor'],
  ['light-armor', 'light'],
  ['optics', 'optics'],
  ['medkit', 'medkit'],
  ['grenade', 'grenade'],
  ['breach-charge', 'charge'], // п18.5 (ADR-0157): «Пробивний заряд» (до п18.5 панель його не видавала)
  ['jammer', 'jammer'],
  ['skylark', 'skylark'], // ADR-0366 п. 14
  ['mole', 'mole'], // ADR-0368 п. 38
];

// п18.5 (ADR-0157): клітинка Брами Розриву на геосцені — праворуч від вузла (горизонталь замкнена).
export function gateCell(party: Pick<Party, 'geo'>): Vec2 {
  const b = party.geo.base;
  return { x: (b.x + 1) % WORLD_W, y: b.y };
}

// Залежності від шару застосунку (main.ts): читання стану і дії панелей.
// Панелі не знають, як стан зберігається у застосунку.
// Т.16 (рішення власника 2026-11-11): повітряний бій заморожує час геосцени, як
// тактична місія — тік партії нічого не робить, кнопки часу неактивні; вихід —
// раундом (збиття, пошкодження) або відступом.
// п29.10 (ADR-0244): боєць у броні — легкій чи важкій (друга не видається, equipItem ядра)
function wearsArmor(party: Party, id: string): boolean {
  const eq = equipmentOf(party.workshop, id);
  return eq?.armor === true || eq?.light === true;
}

// Т.80 (кандидат 45): гарматний модуль можна встановити просто зараз — є на складі,
// ще не встановлено, перехоплювач у вузлі «Рубіж» (ті самі умови, що в ядрі
// installGunModule і в активній кнопці «Встановити модуль»). Спільна умова
// сигналу вкладки «Мапа» смуги на дотику (nodeActions; до п28.2 — «Вузол») і поради «Наступний крок».
// п19.4: перехоплювачів кілька — перший без модуля на базі (його кнопку «Встановити» показує порада).
export function gunModuleFighter(party: Party): Fighter | null {
  if (party.workshop.store['gun-module'] <= 0) return null;
  return party.intercept.fighters.find((f) => !f.gunModule && f.status === 'на базі') ?? null;
}
export function gunModuleReady(party: Party): boolean {
  return gunModuleFighter(party) !== null;
}

export { fighterBtnId } from './fighter-texts'; // п59.3: спільний помічник і для значків модулів (pilot.ts)

// п19.4: перехоплювач для контекст-стрічки — той, що в бою, інакше перший у погоні.
export function activeFighter(party: Party): Fighter | null {
  return fighterInBattle(party.intercept) ?? chaseLead(party);
}

// п69.3: перша машина в погоні; у ланці — ведучий (ведений летить з ним).
function chaseLead(party: Party): Fighter | null {
  return party.intercept.fighters.find((f) => f.status === 'погоня' && f.wingOf === undefined) ?? null;
}

export function inAirCombat(party: Party): boolean {
  return fighterInBattle(party.intercept) !== null; // п19.3: бій одночасно — один, будь-якого перехоплювача
}

export interface PanelsDeps {
  getParty(): Party;
  inBattle(): boolean; // тактичний бій триває (час геосцени заморожено, ADR-0026)
  isGameOver(): boolean; // банкрутство (ADR-0021)
  airFieldOpen?(): boolean; // п62.2: поле перехоплення відкрите (і з результатом бою) — час стоїть
  journal(text: string, cls?: string, cat?: LogCat): void;
  renderAll(): void;
  openProfile(id: string, opener: string): void; // ADR-0358: профіль бійця; opener — id кнопки, куди вернути фокус
  launchMission(probeId: string): void;
  launchGate(): void; // п18.4 (ADR-0156): фінал «Брама Розриву»
  launchSeal(region: RegionId): void; // п27.4 (ADR-0223): печать району другої мети
  launchHeart(): void; // п27.4: фінал другої мети «Серце Розриву»
  launchSortie(): void; // п30.7 (ADR-0252): вилазка третьої мети
  launchFinale(): void; // п30.8 (ADR-0253): фінал «джерело Голосу»
  launchRite(): void; // п36.7 (ADR-0270 п. 3): «Обряд» «Зради в місті»
  launchRitual(): void; // п36.7 (ADR-0270 п. 6): фінал «Зірвати ритуал»
  launchStorm(): void; // п40.3 (ADR-0277 п. 3): «Штурм району» облоги
  launchLastStand(): void; // п40.3 (ADR-0277 п. 6): «Остання оборона»
  launchIncident(incidentId: string, reward?: IncidentReward): void; // п23.6 (ADR-0197); п30.4: нагорода
  drainGeo(): void; // нові geo-події → журнал (seen-трекінг у src/ui/journal.ts)
  drainEcon(): void; // нові події економіки → журнал
  activeGeoAnim(): Anim | null; // активна анімація геосцени (пульс радара, П6.9)
  geoAnimNow(): number; // час активної анімації геосцени
  queuedGeoAnims?(): readonly Anim[]; // п59.4: черга геосцени — машина, чий політ ще чекає, стоїть на старті
  victoryDismissed(): boolean; // П8.3a: гравець закрив екран перемоги і продовжує гру (endless)
  partyOnScreen?(): boolean; // п18.5 (аудит PR #516): партія на екрані — інакше екран поразки не показується (без поля — так)
  ambient: GeoAmbient; // П14.8: ефекти поверх кадру геосцени (ADR-0073)
  openForge?(): void; // п39.2 (ADR-0276 п. 2): посилання «Ангара» — картка «Кузні» на картині бази
}

// П14.8 (ADR-0073): ambient-шар геосцени — малювальник «живих» ефектів
// (розгортка радара у стані спокою, мерехтіння вогнів міст). Гейти — в
// ambient-модулі (тумблер, typeof-rAF): вимкнено/jsdom — 0 Canvas-викликів.
export interface GeoAmbient {
  paintGeo(ctx: CanvasRenderingContext2D, scene: AmbientGeoScene): void;
  // п42.5 (Т.421, ADR-0281): вогні нічного міста й межі районів, що «дихають» (необов'язкові — моки тестів)
  paintGeoLights?(ctx: CanvasRenderingContext2D, scene: AmbientGeoLights): void;
  paintRegionBreath?(ctx: CanvasRenderingContext2D, cell: number, edges: readonly AmbientRegionEdge[]): void;
  paintNodeGlow?(ctx: CanvasRenderingContext2D, cell: number, at: Vec2): void; // п59.4 (ADR-0314 п. 7): сяйво вузла
}

export interface Panels {
  renderGeo(): void;
  renderOperations(): void; // п28.2: панель «Операції» під мапою — усі старти (src/ui/operations-panel.ts)
  renderFighter(): void;
  /** ADR-0364 п. 11: перехід до вузла картки машини спершу обирає цю машину; вузол поза картками вибору не міняє. */
  pickFighterOf(node: Element): void;
  renderFinances(): void;
  renderRoster(): void;
  renderInterceptCtx(): void;
  renderRegions(): void; // п19.4; п42.3 (ADR-0281): панелі «Райони» немає — відкрита картка району тапом
  renderCampaign(): void; // П8.3: чипи кампанії + екран перемоги; п18.5 — загроза, мета, поразка
  nodeActions(): number; // Т.7: дії, що чекають гравця в «Операціях» (сигнал вкладки «Мапа» смуги на дотику)
}

export function createPanels(deps: PanelsDeps): Panels {
  function renderGeo(): void {
    const party = deps.getParty();
    deps.drainGeo();
    const cv = el<HTMLCanvasElement>('geo');
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);

    // П12.7 (ADR-0064): терен геосцени — двотоновий синьо-чорний з неоновою
    // сіткою (ціан «Рубіжу»); кадр малюється з нуля (урок П6.6).
    // Т.702 (ADR-0344): удень — денна картина міста, світанок і смеркання — суміш з нічною, за хвилиною гри
    const day = dayLevel(party.geo.minute);
    drawGeoTerrain(ctx, cv.width, cv.height, GCELL, day);
    // п42.5 (Т.421, ADR-0281): вогні нічного міста — кадри Gemini, що проступають (ambient; удень гаснуть)
    deps.ambient.paintGeoLights?.(ctx, { cw: cv.width, ch: cv.height, day });
    // п19.4 (ADR-0159 п. 15): межі регіонів пунктиром і підписи з довірою — під радаром і спрайтами
    drawRegionsLayer(ctx, party, GCELL);
    // п42.5: межа району з довірою нижче за 70 «дихає» (район, що вийшов, — ні)
    deps.ambient.paintRegionBreath?.(
      ctx,
      GCELL,
      REGION_IDS.filter((id) => {
        const st = party.campaign.regions[id];
        return !st.out && st.trust < REGION_BREATH_TRUST;
      }).map((id) => ({ ...regionRect(id), color: trustColor(party.campaign.regions[id].trust, canvasPalette()) }))
    );

    const b = party.geo.base;
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = canvasPalette().radarFrame; // П12.7: межа сенсорної сітки — приглушений неоновий ціан; п31.2 — колір теми
    // п18.5 (ADR-0157): рамка — радіус radarRange (6 після «Пеленгу брами»); по вертикалі — у межах канви
    // (світ 9 рядків: радар 4 уже займає всю висоту, ширшає лише горизонталь)
    const rr = sensorRadar(radarRange(party.research, party.campaign.regions), party.base); // п23.2: «Шпилі»; п25.2: «Радарна»
    const fy0 = Math.max(0, (b.y - rr) * GCELL);
    const fy1 = Math.min(cv.height, (b.y + rr + 1) * GCELL);
    ctx.strokeRect((b.x - rr) * GCELL, fy0, (2 * rr + 1) * GCELL, fy1 - fy0);
    ctx.setLineDash([]);
    // п23.6 (ADR-0197; рішення власника «Кандидати ADR-0192»): сенсор ангара з перехоплювачем — рамка, як радар;
    // «Шпилі» — вузол (нового покриття не дає, рамки немає)
    // п67.3 (ADR-0329, друга картка п. 4): рамка — за справжнім радіусом (3 зі «Сенсорною щоглою»), як у ядрі (hangarSensors)
    for (const c of hangarSensors(party.intercept, party.geo)) {
      if (c.x === b.x && c.y === b.y) continue; // «Шпилі» — вузол
      drawSensorFrame(ctx, c, sensorRange(c), GCELL, cv.height, cv.width);
    }

    // П6.7 (ADR-0029): статичні спрайти геосцени — база і позначки НЛО (туман:
    // detectedProbes повертає лише виявлені — невиявлені в малювання не потрапляють).
    // п19.5: значок вузла з аркуша (фолбек — вежа-радар, далі піксельний спрайт ВУЗОЛ)
    drawGeoBaseSprite(ctx, { cx: b.x * GCELL + GCELL / 2, cy: b.y * GCELL + GCELL / 2, size: GCELL });
    // п18.5 (ADR-0157; рішення власника «А. Кодом»): Брама Розриву — портал у клітинці праворуч від вузла
    // п27.4 (ADR-0223): у другій меті портал — лише коли відкрите «Серце Розриву» (тап — атака «Серця»)
    const portal = gateOpen(party) || heartOpen(party);
    if (gateKeyDone(party) && party.campaign.status === 'триває' && (party.campaign.second === undefined || portal)) {
      const g = gateCell(party);
      drawGatePortal(ctx, { cx: g.x * GCELL + GCELL / 2, cy: g.y * GCELL + GCELL / 2, size: GCELL, open: portal });
    }

    // П7.5 (ADR-0032): маркер винищувача на геосцені — лише поза базою (на базі він у
    // спрайті бази; погоня/бій — дельта-крило поруч із позначкою НЛО).
    // п19.5 (ADR-0163): ангар регіону з перехоплювачем (крім north — «Шпилі», там ангар у вузлі) — значок
    // на клітинці ангара; перехоплювач на базі чи в ремонті — «в ангарі» (як у вузлі), крило — лише в погоні й бою
    // (позиція бою — pos; ангар — з hangarPos, а не pos: до першого вильоту pos може бути (0, 0), кандидат 196 г);
    // ангари — до зондів: зонд, що сів на клітинку ангара (ціль посадки — будь-яка клітинка), видно поверх (аудит PR #524).
    const hangars = new Set<string>(party.intercept.fighters.map((f) => f.region).filter((r) => r !== 'north'));
    for (const r of REGION_IDS) {
      if (!hangars.has(r)) continue;
      const h = hangarPos(r, party.geo);
      drawHangarSprite(ctx, { cx: h.x * GCELL + GCELL / 2, cy: h.y * GCELL + GCELL / 2 });
    }
    drawIncidentsLayer(ctx, party, GCELL); // п23.6: інциденти видно без радара (ADR-0195) — під зондами
    for (const u of detectedProbes(party.geo)) {
      drawProbeSprite(ctx, {
        cx: u.pos.x * GCELL + GCELL / 2,
        cy: u.pos.y * GCELL + GCELL / 2,
        landed: u.status === 'приземлився',
        kind: u.kind,
      });
    }
    // п59.4 (ADR-0314 п. 6): машину в польоті (кадр черги) малює анімаційний шар — тут її не малюємо
    const ga = deps.activeGeoAnim();
    const flyer = ga === null ? null : geoFlyer(ga, deps.geoAnimNow(), GCELL);
    const queued = deps.queuedGeoAnims?.() ?? [];
    const waiting = pendingFlyStarts(queued);
    const waitingAngle = pendingFlyHeadings(queued); // #1050: на старті кадру в черзі — носом за його першим відрізком
    for (const fgt of party.intercept.fighters) {
      if (flyer?.fighter === fgt.id) continue;
      const at = waiting.get(fgt.id);
      const flying = fgt.status === 'погоня' || fgt.status === 'бій';
      // #1015: кадр польоту в черзі (і дорога додому після бою) — машина на його старті; застарілі кадри знімає повернення
      // #1050: у погоні між тіками — носом за останнім рухом у журналі
      const angle =
        at !== undefined
          ? waitingAngle.get(fgt.id)
          : flying
            ? lastFlightHeading(party.geo.log, fgt.id, party.intercept.fighters.length === 1)
            : undefined;
      const cell = at ?? (flying ? fgt.pos : null);
      if (cell !== null) drawFighterSprite(ctx, { cx: cell.x * GCELL + GCELL / 2, cy: cell.y * GCELL + GCELL / 2, angle });
    }

    // П6.9 (ADR-0029): анімаційний шар геосцени — пульс радара поверх статичного
    // кадру (кадр малюється з нуля — clearRect вище; урок П6.6). П14.5: cw/ch —
    // розміри buffer'а (скан-зона замикається по X — зсунуті копії; клімп хвоста).
    // П14.8 (ADR-0073): ambient-ефекти поверх кадру (розгортка радара у стані
    // спокою, мерехтіння вогнів міст) — до подієвого шару; суто відображення.
    // Фікс фідбеку валідації: подієвий скан-радар П14.5 грає — ambient-розгортку
    // приглушаємо (scanActive): один сектор на кадр, без «другого радара» на тік/добу.
    deps.ambient.paintGeo(ctx, {
      cell: GCELL,
      cw: cv.width,
      ch: cv.height,
      base: { x: b.x, y: b.y },
      scanActive: ga !== null && ga.kind === 'gscan',
      range: rr, // п18.5: розгортка радара 6
      ...(portal ? { gate: gateCell(party) } : {}), // п18.5: пульс відкритої брами; п27.4 — і «Серця»
    });
    if (!portal) deps.ambient.paintNodeGlow?.(ctx, GCELL, b); // п59.4 (ADR-0314 п. 7): сяйво вузла — замість пульсу Брами
    if (ga !== null) drawAnimFrame(ctx, ga, deps.geoAnimNow(), GCELL, 0, cv.width, cv.height);
    if (flyer !== null) drawFighterSprite(ctx, { cx: flyer.cx, cy: flyer.cy, angle: flyer.angle }); // п59.4: політ і виліт загону — над хвостом; #1050 — носом за рухом

    el('clock').textContent = clockText(party.geo);
    const busy = deps.inBattle() || inAirCombat(party) || deps.airFieldOpen?.() === true; // п62.2: і поле з результатом
    el<HTMLButtonElement>('btn-tick').disabled = busy || deps.isGameOver();
    el<HTMLButtonElement>('btn-day').disabled = busy || deps.isGameOver();
    el<HTMLButtonElement>('btn-event').disabled = busy || deps.isGameOver(); // Т.43
  }

  // Т.7: дії гравця, що чекають у панелі «Операції» (п28.2; до п28.2 — вкладка «Вузол»), — ті самі умови, що показують
  // кнопки «Перехопити» / «Запустити місію» (renderOperations) і дистанції повітряного бою
  // (renderFighter). У тактичному бою і після банкрутства дій нема. п28.3 (кандидат 268 (в)): і місії інцидентів —
  // за тією ж умовою, що вмикає їхню кнопку (incidentBlockReason).
  function nodeActions(): number {
    if (deps.inBattle() || deps.isGameOver()) return 0;
    const party = deps.getParty();
    const targets = new Set(missionTargets(party.geo).map((u) => u.id));
    // п19.4: дистанції бою і модуль — у середній колонці «Перехоплювачі» (видна без вкладки) — не рахуються
    let n = 0;
    if (gateOpen(party) && readySoldiers(party.roster).length > 0) n++; // п18.4: брама чекає атаки
    if (readySoldiers(party.roster).length > 0) n += secondTargets(party).length; // п27.4: печаті й «Серце»
    for (const u of detectedProbes(party.geo)) {
      if (canIntercept(party, u)) n++;
      if (targets.has(u.id)) n++;
    }
    if (incidentBlockReason(party, false) === null) n += party.campaign.incidents.list.length;
    return n;
  }

  // П4.5 (ADR-0021): баланс і найм; п42.2 (ADR-0281, Ф-А): панель «Фінанси» прибрано — дотація разом «+N/д» і премії
  // за місію (підказка) — у чипі «Баланс» шапки, кнопка «＋ Вербувати · ціна» з «чому» — у заголовку «Ростера».
  function renderFinances(): void {
    const party = deps.getParty();
    deps.drainEcon();
    const over = deps.isGameOver();
    el('money').textContent = over ? t('fin.bankrupt') : String(party.econ.money);
    const hire = el<HTMLButtonElement>('btn-hire');
    // П11.8: ціна найму за пресетом (ADR-0058 — «легкий» 120, «норма» 100, «складний» 90).
    const preset = party.campaign.preset;
    const hireCost = hirePrice(preset, party.campaign.regions, hireCutPct(party.base)); // п23.2: бонус «Нетрі»
    // Т.7: ставки і ціна — з ядра за пресетом (урок П9.1: числа в розмітці дрейфують)
    const allowance = dailyAllowance(preset, totalTrust(party.campaign.regions), allowancePct(party.campaign)); // п19.2; п30.2
    el('money-rate').textContent = over ? '' : t('fin.rate', { n: allowance });
    el('money-chip').title = t('fin.title', {
      n: allowance,
      scout: missionBonus('розвідник', preset),
      harvester: missionBonus('збирач', preset),
    });
    // аудит PR #796: «＋» — знак без назви для скрінрідера; видимий текст той самий
    const plus = document.createElement('span');
    plus.setAttribute('aria-hidden', 'true');
    plus.textContent = '＋ ';
    hire.replaceChildren(plus, t('hire.btn', { n: hireCost }));
    hire.disabled = over || party.econ.money < hireCost;
    hire.title = hire.disabled ? t('hire.noMoney', { n: hireCost }) : t('hire.title', { n: hireCost });
    setWhy(hire, party.econ.money < hireCost ? hire.title : null); // Т.43
  }

  // П7.5 (ADR-0032/0027): контекст-стрічка погоні у фокусній зоні — видима лише під час погоні
  // (п62.2: бій — на полі перехоплення) (на базі/ремонті джерело правди — панель «Винищувач» у колонці стану).
  function renderInterceptCtx(): void {
    const party = deps.getParty();
    // п62.2 (ADR-0322 п. 4): повітряний бій — на полі перехоплення, стрічка — лише для погоні (п62.4: чипи «Раунд» і
    // «Зонд», у погоні завжди «—», прибрано — рішення власника «Прибери»)
    const air = inAirCombat(party) || deps.airFieldOpen?.() === true;
    const f = air ? null : chaseLead(party);
    el('ictx').classList.toggle('hidden', f === null);
    if (f === null) return;
    el('ictx-target').textContent = f.targetId == null ? '—' : probeNo(f.targetId); // Т.218: «№N»
    el('ictx-status').textContent = fighterStatus(f.status);
    el('ictx-fighter').textContent = (party.intercept.fighters.length > 1 ? f.id + ' · ' : '') + 'HP ' + f.hp + '/' + fighterMaxHp(f);
  }

  // п19.4 (ADR-0159 п. 15): перехоплювачі, що показують кнопки регіонів «Призначити» (розгорнуто кліком).
  const assignOpen = new Set<number>();
  let assignParty: Party | null = null; // аудит PR #523: нова партія чи сейв — розгорнуті ряди скидаються
  let shownFighter: number | null = null; // ADR-0364 п. 10: машина, чию картку показано під плитками; null — перша

  // П7.4 (ADR-0032): панель винищувача — статус/HP; кнопки дій залежно від стану: «Ремонт (50)»
  // (пошкоджений на базі); п62.2: дистанції бою — на полі перехоплення (src/ui/air-field.ts).
  // п19.4 (ADR-0159 п. 15; рішення власника Т.207): панель «Перехоплювачі» середньої колонки —
  // картка на кожен перехоплювач: ангар, стан, ремонт (п28.2: погоня обраним — у «Операціях»),
  // модуль і «Призначити» (лише на базі). Рядок останнього переривання — над картками, як і досі.
  function renderFighter(): void {
    const party = deps.getParty();
    if (assignParty !== party) {
      assignParty = party;
      assignOpen.clear();
      shownFighter = null;
    }
    // аудит PR #523: «Призначити» — лише на базі; після вильоту розгорнутий ряд не повертається сам
    for (const f of party.intercept.fighters) if (f.status !== 'на базі') assignOpen.delete(f.id);
    const box = el('fighter');
    box.innerHTML = '';
    document.getElementById('fighter-picks')?.remove();
    renderHangarCount(box, hangarPending(party));
    renderInterceptCtx(); // П7.5: контекст-стрічка повітряного бою у фокусній зоні
    // Т.43 (знахідка 15): перерване перехоплення лишається рядком на панелі до
    // наступного старту — той самий текст, що в журналі; стан береться з журналу геосцени.
    const log = party.geo.log;
    let i = log.length - 1;
    while (i >= 0 && !['intercept_start', 'intercept_aborted', 'intercept_break_off'].includes(log[i].type)) i--;
    const last = itemAt(log, i); // п53.3: i = −1, коли перехоплень у журналі не було
    // Не показуємо пошкодження, яке вже відремонтовано (аудит PR #340). Т.51: для причин probe_landed/probe_lost
    // рядок показуємо лише поки зонд із події ще в geo.probes. п19.4: «відремонтовано» — у перехоплювача з події.
    const owner =
      last !== undefined && 'fighter' in last && last.fighter !== undefined
        ? party.intercept.fighters.find((f) => f.id === last.fighter)
        : party.intercept.fighters[0];
    const stale =
      last?.type === 'intercept_aborted' && last.reason === 'fighter_damaged' && (owner === undefined || owner.hp === fighterMaxHp(owner));
    const probeGone =
      last?.type === 'intercept_aborted' &&
      (last.reason === 'probe_landed' || last.reason === 'probe_lost') &&
      !party.geo.probes.some((u) => u.id === last.probeId);
    if (last?.type === 'intercept_aborted' && !stale && !probeGone) {
      const note = document.createElement('div');
      note.id = 'fighter-last';
      note.className = 'meta';
      note.textContent = geoEventText(last, new Set())?.text ?? '';
      box.appendChild(note);
    }
    for (const f of party.intercept.fighters) box.appendChild(fighterCard(party, f));
    // п39.2 (ADR-0276 п. 2): замовлення нового перехоплювача — у «Кузні»; з «Ангару» туди веде посилання (лічильник — разом
    // із замовленими, як у «Кузні»). #1047 (рішення власника «А · Порожній слот»): порожній слот — пунктирна картка
    // з тьмяним перехоплювачем і «＋»; ангар повний — слота немає
    const n = interceptorCount(party.workshop, party.intercept);
    if (n < MAX_FIGHTERS) box.appendChild(forgeSlot(party, n));
    if (party.intercept.fighters.length > 1) box.before(fighterTiles(party));
    showFighter(shownFighter);
  }

  // ADR-0364 п. 10: плитка на кожну машину — малюнок, «№N · район», поділки HP, крапка «чекає дія». Чи картки стають в один
  // ряд, а плитки не потрібні, вирішують стилі за шириною панелі (src/styles/touch.css); у колонках плиток не видно
  function fighterTiles(party: Party): HTMLElement {
    const box = document.createElement('div');
    box.id = 'fighter-picks';
    box.dataset.n = String(party.intercept.fighters.length);
    for (const f of party.intercept.fighters) {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'btn-fighter-pick-' + f.id;
      b.className = 'f-pick';
      const name = document.createElement('span');
      name.className = 'fp-name';
      name.textContent = b.title = fighterTitle(f);
      const pending = fighterPending(f, party.workshop);
      const label = [name.textContent, `HP ${f.hp}/${fighterMaxHp(f)}`, ...(pending > 0 ? [t('hangar.pending', { n: pending })] : [])];
      b.setAttribute('aria-label', label.join(' · '));
      b.append(fighterPic(f), name, fighterHp(f));
      if (pending > 0) b.insertAdjacentHTML('beforeend', '<i class="fp-dot"></i>');
      b.onclick = () => showFighter(f.id);
      box.appendChild(b);
    }
    return box;
  }

  // Без перемальовування: перехід до машини тримає вузол її картки чи кнопки, а плитка — фокус
  function showFighter(id: number | null): void {
    const { fighters } = deps.getParty().intercept;
    shownFighter = id;
    const shown = fighters.find((f) => f.id === id) ?? fighters.at(0);
    for (const f of fighters) {
      document.getElementById('fighter-card-' + f.id)?.classList.toggle('fc-off', f !== shown);
      document.getElementById('btn-fighter-pick-' + f.id)?.setAttribute('aria-pressed', String(f === shown));
    }
  }

  // ADR-0362 п. 10: число на заголовку «Ангара» — скільки дій чекає; нуль — числа немає
  function renderHangarCount(box: HTMLElement, n: number): void {
    const title = box.previousElementSibling;
    document.getElementById('hangar-pending')?.remove();
    if (n === 0 || title === null) return;
    const label = t('hangar.pending', { n });
    title.insertAdjacentHTML('beforeend', `<b id="hangar-pending" role="img" aria-label="${label}" title="${label}">${n}</b>`);
  }

  // #1047: порожній слот «Ангара» — кнопка в «Кузню»; підпис для скрінрідера — обидва рядки
  function forgeSlot(party: Party, n: number): HTMLButtonElement {
    const forge = document.createElement('button');
    forge.type = 'button';
    forge.id = 'btn-hangar-forge';
    forge.className = 'fc-forge';
    const pic = document.createElement('span');
    pic.className = 'fc-slot'; // тьмяний перехоплювач — вкладеним <i>, «＋» — ::after слота, щоб фільтр його не гасив
    pic.setAttribute('aria-hidden', 'true');
    const ghost = document.createElement('i');
    ghost.style.backgroundImage = 'url("' + fighterCardsUrl + '")';
    pic.appendChild(ghost);
    const head = document.createElement('b');
    head.textContent = t('hangar.forgeTitle');
    const sub = document.createElement('small');
    sub.textContent = t('hangar.forgeSub', { n, max: MAX_FIGHTERS });
    const text = document.createElement('span');
    text.append(head, sub);
    forge.append(pic, text);
    forge.setAttribute('aria-label', head.textContent + ', ' + sub.textContent);
    // під час погоні й повітряного бою картина бази схована (контекст-стрічка #ictx, аудит PR #577) — слот вимкнений
    const air = activeFighter(party) !== null;
    forge.disabled = deps.inBattle() || air;
    if (air) forge.title = t('hangar.airHidden');
    forge.onclick = () => deps.openForge?.();
    return forge;
  }

  const fighterTitle = (f: Fighter): string => t('shell.no', { n: f.id }) + ' · ' + regionName(f.region);

  // Малюнок машини й смуга HP — у картці та на плитці
  function fighterPic(f: Fighter): HTMLElement {
    const pic = document.createElement('i');
    // п67.4 (ADR-0329): машина з модулем слота «система» — свій рядок аркуша fighter-systems.png (щогла, форсаж)
    pic.className = 'fc-pic' + (f.hp < fighterMaxHp(f) ? ' hurt' : '') + (f.system !== undefined ? ' sys-' + f.system : '');
    pic.setAttribute('aria-hidden', 'true');
    pic.style.backgroundImage = 'url("' + (f.system !== undefined ? fighterSystemsUrl : fighterCardsUrl) + '")';
    return pic;
  }
  function fighterHp(f: Fighter): HTMLElement {
    const hp = document.createElement('div');
    hp.className = 'fc-hp';
    hp.setAttribute('role', 'img');
    hp.setAttribute('aria-label', 'HP ' + f.hp + '/' + fighterMaxHp(f));
    hp.title = 'HP ' + f.hp + '/' + fighterMaxHp(f);
    hp.style.color = hpColor(f.hp, fighterMaxHp(f));
    for (let i = 0; i < fighterMaxHp(f); i++) {
      const s = document.createElement('s');
      // п59.3: поділки бронеплит (понад базове HP) — своїм кольором, як на макеті t580/
      // аудит п68.2: база — з «Живучістю» пілота, без плит (5 поділок звичайні, 6–7 — плити)
      s.className = (i < f.hp ? 'on' : '') + (i >= fighterBaseHp(f) ? ' pl' : '');
      hp.appendChild(s);
    }
    return hp;
  }

  // п39.2 (ADR-0276 п. 2; рішення власника «Як на макеті · схвалюю»): картка «Ангара» — картинка перехоплювача
  // (п39.5: кадр Gemini з fighter-cards.png — готовий, а з HP нижче повного — пошкоджений), заголовок «№N · район», смуга HP по поділці на одиницю,
  // стан одним рядком і всі дії: «✦ Перехопити» (до найближчого зонда, якого можна перехопити), ремонт,
  // модуль, перебазування (значок «rebase», #1057; повний опис — у підказці). id кнопок ремонту, модуля й призначення — ті самі, що до п39.2.
  function fighterCard(party: Party, f: Fighter): HTMLElement {
    const card = document.createElement('div');
    card.className = 'fighter-card';
    card.id = 'fighter-card-' + f.id;
    const hurt = f.hp < fighterMaxHp(f);
    card.appendChild(fighterPic(f));
    const body = document.createElement('div');
    body.className = 'fc-body';
    const title = document.createElement('div');
    title.className = 'fc-title';
    title.textContent = fighterTitle(f);
    if (isReserve(party, f)) {
      // #1109: ангар машини не додає огляду — позначка «резерв» з поясненням у підказці
      const tag = document.createElement('span');
      tag.className = 'fc-reserve';
      tag.textContent = t('hangar.reserve');
      tag.title = t('hangar.reserveTitle');
      title.append(' ', tag);
    }
    body.appendChild(title);
    // п59.3 (ADR-0314 п. 1, 8): пілот — бюст, позивний, зірки, «збито N / M» і смуга до наступного звання
    // п68.3 (ADR-0331 п. 3): Курсант чи Пілот з Асом чи Легендою в тому самому ангарі — позначка «★★ поруч: досвід ×2»
    body.insertAdjacentHTML('beforeend', pilotHtml(f, mentoredHere(party, f)));
    body.appendChild(fighterHp(f));
    // п59.3 (ADR-0314 п. 4; макет t580/hangar-375): модулі — квадратними значками під смугою HP (замість «· модуль ✓» у рядку
    // стану й кнопок «Модуль» / «Зняти модуль» словами): встановлений — підсвічений, тап знімає; на складі — тьмяний з «+»
    const state = document.createElement('div');
    state.className = 'meta fc-state';
    state.textContent =
      f.status === 'ремонт'
        ? t('fighter.repairing', { hours: hoursText(((f.repairTicksLeft ?? 0) * TICK_MINUTES) / 60) }) // рішення власника: «ремонт: 2 год»
        : f.status === 'на базі'
          ? hurt
            ? t('fighter.damaged')
            : t('fighter.ready')
          : wingRole(f) + // п69.3 (картка п69.3): «ведучий · …» / «ведений · …»
            (f.status === 'погоня' ? t('fighter.chasing', { no: f.targetId ? probeNo(f.targetId) : '?' }) : fighterStatus(f.status));
    card.appendChild(body);
    renderModules(party, f, card, state); // рядок стану — праворуч від значків (без зайвого рядка в колонці 280 px)
    const acts = document.createElement('div');
    acts.className = 'fc-actions';
    renderChase(party, f, acts);
    if (f.status === 'на базі' && hurt) renderRepair(party, f, acts);
    if (f.status === 'на базі') renderAssign(party, f, acts);
    if (acts.childElementCount > 0) card.appendChild(acts);
    renderSkillPick(party, f, card);
    return card;
  }

  // п69.3 (ADR-0332): роль машини в ланці — префікс рядка стану
  function wingRole(f: Fighter): string {
    if (f.wing !== undefined) return t('fighter.lead') + ' · ';
    return f.wingOf !== undefined ? t('fighter.wingman') + ' · ' : '';
  }

  // п68.3 (ADR-0331 п. 3, кандидатне 4): наставник — інша машина того самого ангара з пілотом ★★+; молодший — нижчий за ★★
  function mentoredHere(party: Party, f: Fighter): boolean {
    return (
      pilotLevel(f.pilot) < MENTOR_RANK &&
      party.intercept.fighters.some((g) => g !== f && g.region === f.region && pilotLevel(g.pilot) >= MENTOR_RANK)
    );
  }

  // п68.3 (ADR-0331 п. 1, 4; макет t654/): звання без обраної навички — блок «Нове звання «Ас» — оберіть навичку:» з двома
  // кнопками (значок, назва, дія; 44 px на дотику). По порядку звань: спершу ★, потім ★★, ★★★ — і заднім числом у старому
  // сейві. Вибір незворотний; у повітряному бою цієї машини, у наземному бою й після кінця партії кнопки вимкнені.
  function renderSkillPick(party: Party, f: Fighter, card: HTMLElement): void {
    const rank = pendingRank(f);
    if (rank === null) return;
    const box = document.createElement('div');
    box.className = 'fc-pick';
    box.id = 'skill-pick-' + f.id;
    box.setAttribute('role', 'group');
    const head = document.createElement('div');
    head.className = 'fc-pick-head';
    head.id = 'skill-pick-head-' + f.id;
    head.textContent = t('skill.pick', { rank: pilotRankText(rank) });
    box.setAttribute('aria-labelledby', head.id);
    box.appendChild(head);
    const row = document.createElement('div');
    row.className = 'fc-pick-row';
    const why = deps.isGameOver()
      ? t('ops.lost')
      : deps.inBattle()
        ? t('base.inBattle')
        : f.status === 'бій' // п69.3: і ведений ланки в бою (як ядро, choosePilotSkill)
          ? t('rule.skill.battle')
          : null;
    for (const skill of pilotSkillOptions(f.pilot, rank)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'btn-skill-' + f.id + '-' + skill;
      b.className = 'fc-skill-btn';
      const name = document.createElement('b');
      name.textContent = skillText(skill);
      const eff = document.createElement('small');
      eff.textContent = skillEffectText(skill);
      const text = document.createElement('span');
      text.append(name, eff);
      b.innerHTML = skillIconHtml(skill, 20, true);
      b.appendChild(text);
      b.disabled = why !== null;
      b.setAttribute('aria-label', skillText(skill) + ': ' + skillEffectText(skill)); // аудит: назва й дія — з роздільником
      b.title = why ?? b.getAttribute('aria-label')!;
      b.onclick = () => {
        try {
          choosePilotSkill(party.intercept, f.id, rank, skill);
        } catch (e) {
          deps.journal('✗ ' + errorText(e), 'lose', 'base');
        }
        deps.renderAll();
        // аудит: фокус — на наступний блок вибору (★ → ★★) чи на картку, а не на body
        (
          document.querySelector<HTMLElement>('#skill-pick-' + f.id + ' button') ?? document.getElementById('fighter-card-' + f.id)
        )?.focus();
      };
      row.appendChild(b);
    }
    box.appendChild(row);
    if (why !== null) {
      // аудит: причину вимкнення видно рядком (як у модулів), не лише підказкою
      const w = document.createElement('div');
      w.className = 'btn-why';
      w.textContent = why;
      box.appendChild(w);
    }
    card.appendChild(box);
  }

  // п39.2 (ADR-0276 п. 2): «✦ Перехопити» в картці — боєготовий перехоплювач піднімається до найближчого до його ангара
  // зонда в повітрі, якого ще ніхто не переслідує (умова — та сама canIntercept, що в «Операціях»; рівні — перший у
  // порядку виявлення). Рядок зонда з «Перехопити» в «Операціях» лишається.
  function renderChase(party: Party, f: Fighter, box: HTMLElement): void {
    if (!fighterReady(f)) return;
    let target: Probe | null = null;
    let best = Infinity;
    for (const u of detectedProbes(party.geo)) {
      if (!canIntercept(party, u)) continue;
      const d = chebyshevWrap(hangarPos(f.region, party.geo), u.pos);
      if (d < best) {
        best = d;
        target = u;
      }
    }
    if (target === null) return;
    const u = target;
    const many = party.intercept.fighters.length > 1;
    const b = document.createElement('button');
    b.className = 'intercept';
    b.id = 'btn-hangar-chase-' + f.id;
    b.textContent = t('ops.intercept');
    b.disabled = deps.inBattle() || deps.isGameOver(); // як «✦ N» в «Операціях»: ядро пускає погоню й під час чужого бою
    b.title = t('hangar.chase', { id: f.id, region: regionName(f.region), no: probeNo(u.id), d: best });
    b.onclick = () => {
      if (deps.inBattle()) return;
      try {
        startIntercept(party.intercept, party.geo, u.id, many ? f.id : undefined);
      } catch (e) {
        deps.journal('✗ ' + errorText(e), 'lose');
      }
      deps.renderAll();
    };
    box.appendChild(b);
  }

  function renderRepair(party: Party, f: Fighter, box: HTMLElement): void {
    const many = party.intercept.fighters.length > 1;
    const b = document.createElement('button');
    b.id = fighterBtnId('btn-repair', f);
    b.textContent = t('repair.btn', { n: FIGHTER_REPAIR_COST });
    b.disabled = deps.isGameOver() || party.econ.money < FIGHTER_REPAIR_COST;
    b.title = b.disabled ? t('repair.noMoney', { n: FIGHTER_REPAIR_COST }) : t('repair.title', { n: FIGHTER_REPAIR_COST });
    b.onclick = () => {
      try {
        startRepair(party.intercept, party.geo, party.econ, many ? f.id : undefined);
      } catch (e) {
        deps.journal('✗ ' + errorText(e), 'lose', 'econ');
      }
      deps.renderAll();
    };
    box.appendChild(b);
    setWhy(b, party.econ.money < FIGHTER_REPAIR_COST ? b.title : null); // Т.43
    // Т.26 (ADR-0090): авторемонт не почався, бо оплата доведе до банкрутства —
    // рядок-попередження; ручна оплата лишається в один клік (як Т.24 для місії).
    const preset = party.campaign.preset;
    if (!b.disabled && repairRisksBankruptcy(party.econ, party.roster, preset, party.campaign.regions)) {
      const warn = document.createElement('div');
      warn.className = 'mission-warn';
      warn.id = fighterBtnId('repair-warn', f);
      warn.textContent = t('repair.warn', {
        money: party.econ.money,
        // аудит PR #575: поріг — той самий, що в repairRisksBankruptcy (ціна найму без знижки «Казарми», ADR-0208 «Наслідки»)
        price: FIGHTER_REPAIR_COST + hirePrice(preset, party.campaign.regions),
      });
      box.appendChild(warn);
    }
  }

  // Т.78 (кандидат 21, рішення власника 19.11.2026): гарматний модуль вручну —
  // встановити зі складу і зняти назад, безкоштовно й одразу; лише на базі
  // (статус «на базі», правило ядра installGunModule/removeGunModule). п19.4: на кожен перехоплювач.
  // п59.3 (ADR-0314 п. 4, 17): ряд значків модулів — гарматний і «Бронеплити», кожен — кнопка-перемикач; причину
  // неактивності (не в ангарі, бій, кінець партії) — один раз рядком під рядом; «лише на цілій машині» (ADR-0315) — підказкою.
  // п67.3 (ADR-0329): і модулі слота «система» — «Сенсорна щогла» і «Форсаж»; зайнятий слот — причиною в підказці значка
  // (як «лише на цілій машині»), щогла в ангарі всередині радара — рядком «нічого не додає» (друга картка п. 2).
  // ADR-0362 п. 10: три слоти видно завжди — ряд на всю ширину картки, під машиною: поруч із нею три значки й стан не вміщались
  function renderModules(party: Party, f: Fighter, card: HTMLElement, state: HTMLElement): void {
    const row = document.createElement('div');
    row.className = 'fc-mods';
    const whys: string[] = [];
    for (const ids of MODULE_SLOTS) {
      const shown = row.childElementCount;
      for (const id of ids) {
        const why = renderModule(party, f, row, id);
        // «лише на цілій машині» — підказкою значка: поруч уже «пошкоджений» і «Ремонт» (рядок не вміщався в колонку 1366 × 768)
        if (why !== null && !HINT_ONLY.some((k) => t(k) === why) && !whys.includes(why)) whys.push(why);
      }
      if (row.childElementCount === shown) row.insertAdjacentHTML('beforeend', emptySlotHtml(ids[0]));
    }
    row.appendChild(state);
    card.appendChild(row);
    // аудит PR #1118: лише коли щогла стоїть чи її можна поставити (слот вільний), не поруч із «Зніміть «Форсаж»…»
    const mastHere = f.system === 'mast' || (f.system === undefined && party.workshop.store['sensor-mast'] > 0);
    if (mastHere && mastUseless(party, f.region)) whys.push(t('mast.useless'));
    for (const why of whys) {
      const w = document.createElement('div');
      w.className = 'btn-why';
      w.textContent = why;
      card.appendChild(w);
    }
  }

  // ADR-0362 п. 10: порожній слот, модуля до якого немає й на складі, — не кнопка: що сюди стає і де це взяти
  function emptySlotHtml(id: FighterItemId): string {
    const label = attr(t('hangar.slot', { name: itemText(id) }));
    return `<span class="fc-mod fc-empty" role="img" aria-label="${label}" title="${label}">${moduleIconHtml(id)}<b aria-hidden="true">+</b></span>`;
  }

  // Т.78 / п39.2: модуль ставиться зі складу й знімається назад безкоштовно й одразу, лише в ангарі; п59.3 — значком.
  function renderModule(party: Party, f: Fighter, row: HTMLElement, id: FighterItemId): string | null {
    const many = party.intercept.fighters.length > 1;
    const sys = isSystemItem(id) ? SYSTEM_KIND[id] : null;
    const on = id === 'gun-module' ? f.gunModule === true : id === 'armor-plates' ? f.armorPlates === true : f.system === sys;
    const onStore = party.workshop.store[id];
    if (!on && onStore <= 0) return null;
    const why = deps.isGameOver()
      ? t('ops.lost')
      : deps.inBattle()
        ? t('base.inBattle')
        : f.status !== 'на базі'
          ? t('module.onlyAt', { where: fighterWhere(f.region), status: fighterStatus(f.status) })
          : id === 'armor-plates' && f.hp < fighterMaxHp(f)
            ? t('rule.plates.damaged') // п59.3 (ADR-0315): плити — лише на цілій машині
            : sys !== null && !on && f.system !== undefined
              ? t(f.system === 'mast' ? 'rule.system.busyMast' : 'rule.system.busyAfterburner') // п67.2: один слот
              : null;
    const b = document.createElement('button');
    b.type = 'button';
    b.id = fighterBtnId(MODULE_BTN[id] + (on ? '-remove' : '-install'), f);
    b.className = 'fc-mod' + (on ? ' on' : moduleSlotFree(f, id) ? ' gear-avail' : '');
    b.innerHTML = moduleIconHtml(id) + (on ? '' : '<b aria-hidden="true">+</b>');
    const item = itemText(id);
    const label =
      id === 'gun-module'
        ? on
          ? t('module.remove')
          : t('module.installLabel', { n: GUN_MODULE_DAMAGE })
        : id === 'armor-plates'
          ? on
            ? t('plates.remove')
            : t('plates.installLabel', { n: ARMOR_PLATES_HP })
          : t(on ? 'system.remove' : 'system.installLabel', { item });
    b.setAttribute('aria-label', label);
    b.setAttribute('aria-pressed', String(on));
    b.disabled = why !== null;
    const back =
      id === 'gun-module'
        ? t('module.back')
        : id === 'armor-plates'
          ? t('plates.back', { n: fighterBaseHp(f) })
          : t('system.back', { item });
    const install =
      id === 'gun-module'
        ? t('module.install', { n: GUN_MODULE_DAMAGE, effect: gunModuleEffect(), stock: onStore })
        : id === 'armor-plates'
          ? t('plates.install', { n: ARMOR_PLATES_HP, effect: itemEffect('armor-plates'), stock: onStore })
          : t('system.install', { item, effect: itemEffect(id), stock: onStore });
    b.title = why ?? (on ? back : install);
    b.onclick = () => {
      const fid = many ? f.id : undefined;
      try {
        if (id === 'gun-module') (on ? removeGunModule : installGunModule)(party.workshop, party.intercept, fid);
        else if (id === 'armor-plates') (on ? removeArmorPlates : installArmorPlates)(party.workshop, party.intercept, fid);
        else if (on) removeSystem(party.workshop, party.intercept, fid);
        else installSystem(party.workshop, party.intercept, id, fid);
      } catch (e) {
        deps.journal('✗ ' + errorText(e), 'lose', 'base');
      }
      deps.renderAll();
    };
    row.appendChild(b);
    return why;
  }

  // п19.4 (ADR-0161; рішення власника п19.3 «А. Кілька в одному»): «Призначити» — розгортає кнопки
  // інших регіонів (будь-який, і той, що вийшов); клік — миттєве перебазування (assignFighter).
  // #1057: над кнопками — підпис «Перебазувати №N в ангар (безкоштовно, одразу):», на кнопках — лише район.
  function renderAssign(party: Party, f: Fighter, box: HTMLElement): void {
    const many = party.intercept.fighters.length > 1;
    const open = assignOpen.has(f.id);
    const b = document.createElement('button');
    b.id = 'btn-assign-' + f.id;
    b.className = 'assign';
    // п39.2 (рішення власника «Як на макеті»): повний опис — у підказці. #1057: «⇄ Перебазувати» поруч із «✦ Перехопити»
    // переносить ряд дій (картка вища на ≈ 46 px, третя картка на 1366 × 768 — поза видом), тож слово — у підписі ряду
    // районів; на кнопці — значок «rebase» (прохання власника: красивіший за символ «⇄»).
    b.append(createIcon('rebase', 'btn-icon'));
    b.setAttribute('aria-expanded', String(open));
    b.disabled = deps.inBattle() || deps.isGameOver();
    b.title = t('assign.title', { id: many ? ' ' + f.id : '' });
    b.setAttribute('aria-label', b.title);
    b.onclick = () => {
      if (open) assignOpen.delete(f.id);
      else assignOpen.add(f.id);
      deps.renderAll();
    };
    box.appendChild(b);
    if (!open || b.disabled) return;
    const hint = document.createElement('div');
    hint.className = 'assign-hint meta';
    hint.id = 'assign-hint-' + f.id; // аудит PR #1063: підпис називає групу кнопок районів для читача екрана
    hint.textContent = t('assign.hint', { id: f.id });
    box.appendChild(hint);
    const row = document.createElement('div');
    row.className = 'assign-row';
    row.setAttribute('role', 'group');
    row.setAttribute('aria-labelledby', hint.id);
    for (const r of REGION_IDS) {
      if (r === f.region) continue;
      const rb = document.createElement('button');
      rb.id = 'btn-assign-' + f.id + '-' + r;
      rb.textContent = regionName(r) + (party.campaign.regions[r].out ? t('assign.out') : '');
      // #1109: що дасть ангар машині після перебазування — «сенсор +N» чи «резерв» (без її теперішнього сенсора)
      const gain = hangarGain(party, r, f.id);
      if (gain) {
        const small = document.createElement('small');
        small.className = 'hg-gain';
        small.textContent = gain.text;
        rb.append(' ', small); // аудит PR #1113: пробіл — щоб читач екрана не злив назву з підписом
        rb.title = gain.title;
      }
      rb.onclick = () => {
        try {
          assignFighter(party.intercept, party.geo, f.id, r);
        } catch (e) {
          deps.journal('✗ ' + errorText(e), 'lose', 'base');
        }
        assignOpen.delete(f.id);
        deps.renderAll();
      };
      row.appendChild(rb);
    }
    box.appendChild(row);
  }

  // Т.466 (#856): ростер — найбільша панель (≈ 36 КБ розмітки на 6 бійців), а renderAll кличуть після кожного тіку й
  // доби. Спершу рахуємо, що панель покаже, і перебудовуємо DOM лише коли щось змінилось. У ключі — і самі об'єкти
  // партії, складу й бійців (номером): обробники кліків тримають їх у замиканнях, тож нова партія чи сейв з тим самим
  // виглядом теж перебудовує панель.
  const objIds = new WeakMap<object, number>();
  let objNext = 0;
  const objId = (o: object): number => {
    let n = objIds.get(o);
    if (n === undefined) {
      n = ++objNext;
      objIds.set(o, n);
    }
    return n;
  };
  let rosterKey: string | null = null;
  // ADR-0364 п. 8: чия картка під сіткою. Вибір — для цієї партії й цього бійця; інакше — перший боєготовий, якому
  // «Спорядити» має що видати в порожній слот (ADR-0374 п. 11), далі перший у ростері. Вибраний входом лишається й після видачі: картка не стрибає
  let picked: { party: Party; id: string } | null = null;
  function pickedId(party: Party, plan: readonly EquipStep[]): string {
    const { soldiers } = party.roster;
    const kept = picked?.party === party ? soldiers.find((s) => s.id === picked?.id) : undefined;
    const s = kept ?? readySoldiers(party.roster).find((x) => fillsEmpty(party, equipShare(plan, x.id))) ?? soldiers[0];
    picked = { party, id: s.id };
    return s.id;
  }

  // ADR-0374 п. 10: ▲ праворуч від картинки зброї — на складі є краща
  function betterHtml(copy: WeaponCopy | undefined): string {
    if (copy === undefined) return '';
    const hint = attr(betterText(copy));
    return `<span class="s-better" role="img" aria-label="${hint}" title="${hint}">▲</span>`;
  }

  // ADR-0364 п. 8: бюст сітки — кнопка вибору; усе, що на ньому намальовано, читачеві екрана каже підпис кнопки
  function pickTileHtml(party: Party, s: Unit, on: boolean, busy: boolean, plan: readonly EquipStep[]): string {
    const career = careerOf(party.roster, s.id);
    const role = career?.role ?? null;
    const heal = hospitalTicks(party.roster, s.id);
    const label = [
      whoText(s.name, career),
      role !== null ? ROLE_INFO[role].name : career ? roleLabel(career) : '',
      `HP ${s.hp}/${s.maxHp}`,
      heal === undefined ? '' : t('roster.hospital', { ticks: ticksText(heal) }),
      gearStripText(party, s.id, plan),
    ].filter((x) => x !== '');
    const call = attr(career ? callsignText(career.callsign) : soldierNameText(s.name));
    return (
      `<button type="button" id="btn-pick-${s.id}" class="r-pick${heal === undefined ? '' : ' hurt'}" aria-pressed="${on}" ` +
      `aria-label="${attr(label.join(' · '))}" title="${call}"${busy ? ' disabled' : ''}>` + // title — довгий позивний обрізано
      portraitHtml(s.id, ROSTER_AVATAR, 'rp' + s.id + '-') +
      `<span class="r-hp"><i style="width:${Math.round((100 * s.hp) / s.maxHp)}%;background:${hpColor(s.hp, s.maxHp)}"></i></span>` +
      gearStripHtml(party, s.id, plan) +
      `<span class="r-call">${call}</span>` +
      (role === null ? '' : `<span class="r-role">${ROLE_INFO[role].glyph}</span>`) +
      (heal === undefined ? '' : '<span class="r-heal">⧗</span>') +
      '</button>'
    );
  }
  interface EquipTileView {
    itemId: (typeof EQUIP_ITEMS)[number][0];
    on: boolean;
    avail: boolean;
    id: string;
    inner: string;
    label: string;
    disabled: boolean;
    title: string;
  }

  function renderRoster(): void {
    const party = deps.getParty();
    const box = el('roster');
    const soldiers = party.roster.soldiers;
    // П11.6: екіпірування — лише на геосцені; у бою/банкрутстві кнопки вимкнені
    const busy = deps.inBattle() || deps.isGameOver();
    // ADR-0027: чип боєготових у топбарі — завжди видний стан партії
    const readyN = readySoldiers(party.roster).length;
    el('ready').textContent = readyN + '/' + soldiers.length;
    if (soldiers.length === 0) {
      rosterKey = null;
      box.innerHTML =
        '<div style="color:rgb(var(--bad-79))">' +
        t('roster.lost') +
        '</div>' +
        (party.econ.money >= hirePrice(party.campaign.preset, party.campaign.regions, hireCutPct(party.base))
          ? '<div class="meta">' + t('roster.canHire') + '</div>' // п42.2: підпис кнопки — ADR-0281
          : '<div class="meta">' + t('roster.noMoney') + '</div>');
      return;
    }
    const headText = t('roster.head', { n: soldiers.length, ready: readyN });
    // п30.5 (ADR-0250; рішення власника «Як в ADR»): доктрина зі щаблем і клятва загону
    const dec = squadDecisionLine(party.campaign);
    const plan = rosterPlan(party, busy);
    const gear = gearButtonHtml(party, GEAR_ALL_ID, plan, busy); // ADR-0362: «Спорядити» всіх боєготових
    const shown = pickedId(party, plan);
    const grid = soldiers.map((s) => pickTileHtml(party, s, s.id === shown, busy, plan)).join('');
    const rows = soldiers.map((s) => {
      const heal = hospitalTicks(party.roster, s.id);
      // п21.4 (ADR-0178): клас рядка з бюстом — відступ під бюст 40 px без `:has()` (аудит PR #541)
      const className = portraitCell(s.id) !== null ? 'soldier with-pt' : 'soldier';
      // п16.4 (ADR-0147 п. 6, EARS 8; рішення власника «А. Три рядки»): ім'я «позивний», шеврон, звання,
      // роль, HP, вбивства; під ними — досвід до наступного звання
      const career = careerOf(party.roster, s.id);
      const rank = career ? rankOf(career.xp) : 0;
      const role = career ? roleLabel(career) : '';
      const face = portraitHtml(s.id, ROSTER_AVATAR); // п21.4 (ADR-0178): мальований бюст у кільці кольору бійця; шолом — запасний
      const html =
        faceButtonHtml('btn-profile-' + s.id, 's-face', s.name, career, face) + // ADR-0358: тап — профіль бійця
        gearStripHtml(party, s.id, plan) +
        '<span class="s-name">' +
        soldierNameText(s.name) +
        (career ? ' <span class="s-call">' + t('shell.quoted', { s: callsignText(career.callsign) }) + '</span>' : '') +
        '</span>' +
        (career ? chevronHtml(rank) + '<span class="s-rank">' + rankText(rank) + '</span>' : '') +
        (role !== '' ? '<span class="s-role' + (career?.role === null ? ' s-norole' : '') + '">' + role + '</span>' : '') +
        (career ? '<div class="s-stats">' : '') +
        '<span style="color:' +
        hpColor(s.hp, s.maxHp) +
        '">HP ' +
        s.hp +
        '/' +
        s.maxHp +
        '</span>' +
        // п34.2 (Т.351, ADR-0267 Т6; 217 (б)): броня («Панцир», важка броня) — той самий щит із числом, що в смузі бою;
        // пробіл перед щитом — textContent «HP 10/10 1», а не «HP 10/101» (rosterRows у e2e/mirror.ts, аудит PR #699)
        (s.armor !== undefined && s.armor > 0
          ? ' ' +
            armorShieldHtml(s.armor).replace('aria-hidden="true"', 'role="img" aria-label="' + t('roster.armor', { n: s.armor }) + '"')
          : '') +
        (heal !== undefined ? '<span class="meta">' + t('roster.hospital', { ticks: ticksText(heal) }) + '</span>' : '') +
        // п20.5 (ADR-0169; рішення власника «Б. + ростер «Загін»»): мальована іконка зброї бійця
        weaponIconHtml(weaponIdOf(s.weapon) ?? 'rifle', ROSTER_WEAPON_W, 'wpn-icon s-wpn') +
        betterHtml(betterWeapon(party, s.id, plan)) +
        '<span class="kills">⚔ ' +
        s.kills +
        '</span>' +
        // п22.3 (ADR-0185; рішення власника «А. Сходинки»): під рядком HP — смуга шляху, рядок досвіду в ній
        (career ? '</div>' + careerPathHtml(career) : '');
      // П11.6 (ADR-0058): екіпірування в картці оперативника — кнопки
      // «спорядити» зі складу / «зняти» назад на склад; лише на геосцені
      // (прецедент збереження). Предмет на оперативникові — мітка ✓.
      // П12.5 (ADR-0065): підказка спорядження несе числовий ефект ДО дії —
      // «зараз → стане» цього оперативника, числа з констант (effects.ts).
      // П12.6: назви предметів — з каталогу (ідентифікатор — не відображення).
      const eq = equipmentOf(party.workshop, s.id);
      const share = equipShare(plan, s.id);
      const tiles = EQUIP_ITEMS.map(([itemId, slot]): EquipTileView => {
        const on = eq?.[slot] === true;
        // п45.2 (Т.443, ADR-0285 М1): плитка-перемикач, як у вікні перед вильотом (item-toggle.ts) — картинка,
        // видано — рамка і «✓», на складі — «×N»; назва, стан і дія — в aria-label, ефект — у підказці кнопки
        const tile = { item: itemId, on, stock: party.workshop.store[itemId], px: ROSTER_ITEM_PX };
        // аудит PR #619: у бійця вже інша броня — кнопка другої вимкнена з причиною (ядро однаково відмовить)
        const otherArmor = !on && (slot === 'armor' || slot === 'light') && wearsArmor(party, s.id);
        return {
          itemId,
          on,
          avail: share.some((x) => x.id === itemId),
          id: 'btn-equip-' + s.id + '-' + slot,
          inner: itemTileInner(tile),
          // аудит PR #831: вимкнена плитка — причина і в aria-label (він перекриває назву для читача екрана)
          label: otherArmor
            ? t('equip.otherArmorLabel', { name: itemText(itemId) })
            : !on && tile.stock <= 0
              ? t('equip.noStockLabel', { name: itemText(itemId) })
              : itemTileLabel(tile),
          disabled: busy || otherArmor || (!on && party.workshop.store[itemId] <= 0),
          title: on
            ? t('equip.remove', { name: itemText(itemId) })
            : otherArmor
              ? t('equip.otherArmor')
              : party.workshop.store[itemId] > 0
                ? t('equip.put', { name: itemText(itemId), effect: itemEffect(itemId, s, eq) })
                : t('equip.noStock', { name: itemText(itemId) }),
        };
      });
      return { s, className, html, tiles };
    });
    const key = JSON.stringify([
      objId(party),
      objId(party.workshop),
      headText,
      dec,
      gear,
      grid,
      rows.map((r) => [objId(r.s), r.className, r.html, r.tiles]),
    ]);
    if (key === rosterKey && box.firstChild !== null) return;
    rosterKey = key;
    box.innerHTML = gear;
    el(GEAR_ALL_ID).onclick = (ev) => {
      guardDoubleTap(ev); // на тому самому місці вже «Повернути»: другий клік подвійного тапу зняв би видане
      tapGear(party, GEAR_ALL_ID, () => rosterPlan(party));
      deps.renderAll();
      el(GEAR_ALL_ID).focus({ preventScroll: true });
    };
    const head = document.createElement('div');
    head.className = 'meta';
    head.style.marginBottom = '4px';
    head.textContent = headText;
    box.appendChild(head);
    if (dec !== null) {
      const line = document.createElement('div');
      line.className = 'meta decision';
      line.id = 'roster-decisions';
      line.textContent = dec.text;
      line.title = dec.title;
      box.appendChild(line);
    }
    // ADR-0364 п. 6–7: сітка бюстів і картка обраного; рядки решти лишаються в DOM, сховані
    const picks = document.createElement('div');
    picks.id = 'roster-grid';
    picks.innerHTML = grid;
    box.appendChild(picks);
    const card = document.createElement('div');
    card.id = 'roster-card';
    box.appendChild(card);
    for (const { s, className, html, tiles } of rows) {
      el('btn-pick-' + s.id).onclick = () => {
        picked = { party, id: s.id };
        renderRoster();
        el('btn-pick-' + s.id).focus({ preventScroll: true });
      };
      const row = document.createElement('div');
      row.className = className;
      row.hidden = s.id !== shown;
      row.innerHTML = html;
      row.querySelector<HTMLButtonElement>('.s-face')!.onclick = () => deps.openProfile(s.id, 'btn-profile-' + s.id);
      card.appendChild(row);
      const eqRow = document.createElement('div');
      eqRow.className = 'meta eq-row';
      eqRow.hidden = row.hidden;
      eqRow.style.marginBottom = '4px';
      for (const tile of tiles) {
        const b = document.createElement('button');
        b.id = tile.id;
        b.className = tile.avail ? 'itm-tile gear-avail' : 'itm-tile';
        b.setAttribute('aria-pressed', String(tile.on));
        b.innerHTML = tile.inner;
        b.setAttribute('aria-label', tile.label);
        b.disabled = tile.disabled;
        b.title = tile.title;
        b.onclick = () => {
          try {
            if (tile.on) unequipItem(party.workshop, s, tile.itemId);
            else equipItem(party.workshop, s, tile.itemId);
          } catch (e) {
            deps.journal('✗ ' + errorText(e), 'lose', 'base');
          }
          deps.renderAll();
        };
        eqRow.appendChild(b);
      }
      card.appendChild(eqRow);
    }
  }

  // П8.3: чипи кампанії у топбарі + екран перемоги (п18.3 — доба без «/30»).
  // п18.5 (ADR-0157): чип загрози замість «кампанія: …», панель «Мета кампанії», екран поразки.
  function renderCampaign(): void {
    const party = deps.getParty();
    renderThreatChip(party);
    el('campaign-progress').textContent = t('save.day', { day: geoDay(party.geo) }); // п18.3: без «/30» — таймера 30 діб немає (рішення власника «А. Мінімум»)
    el('campaign-progress').classList.toggle('hidden', deps.inBattle());
    // п33.2 (ADR-0265 п. 7): чип щабля «Нової гри+» — лише в НГ+ і поза боєм, як чип доби
    const tier = ngTier(party.campaign);
    el('ng-plus').textContent = t('chip.ng', { n: tier });
    el('ng-plus').classList.toggle('hidden', tier === 0 || deps.inBattle());
    renderGoalPanel(party);
    // П8.3a: endless (рішення власника 2026-10-15) — «Грати далі» ховає екран,
    // але статус «перемога» і зафіксований рахунок лишаються (EARS Фази 8)
    const isVictory = party.campaign.status === 'перемога';
    renderEndScreens(
      party,
      isVictory && !deps.victoryDismissed(),
      !isVictory && deps.isGameOver() && !deps.inBattle() && (deps.partyOnScreen?.() ?? true)
    );
  }

  return {
    renderGeo,
    renderOperations: () => renderOperations(deps.getParty(), deps),
    renderFighter,
    pickFighterOf: (node) => {
      const id = node.closest('.fighter-card')?.id;
      if (id !== undefined) showFighter(Number(id.slice('fighter-card-'.length)));
    },
    renderFinances,
    renderRoster,
    renderInterceptCtx,
    renderRegions: () => renderRegionCard(deps.getParty()),
    renderCampaign,
    nodeActions,
  };
}
