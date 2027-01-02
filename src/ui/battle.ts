// пR.2 (ADR-0037): бойовище і флоу тактичного бою — винесено з main.ts без
// зміни поведінки (П6.3/П6.8/П6.13/П6.14/П6.16). Тут — рендер бойовища
// (контекст-стрічка бою, туман, прев'ю шляху, обведення цілей, анімаційний
// шар, шанс попадання), запуск/закриття/завершення місії, перевірка результату
// і валідні цілі (чиста функція). Стан бою (місія, вибір солдата, зведений
// режим, прев'ю шляху, тап-тап) — явний об'єкт BattleUIState, який передає
// застосунок (замість глобальних let — мітигація плану рефакторингу);
// обробники вводу (модуль input) працюють із тим самим об'єктом.

import { settleRobot, takeRobot } from '../core/robot';
import { robotIconHtml } from './robot-icon';
import { healPct, rangeXp } from '../core/base';
import {
  DARK_VISION,
  LAIR_POS,
  REINFORCE_WARN_AFTER,
  RELAY_WAVE,
  RELAY_WAVE_AFTER,
  completeMission,
  createIncidentMission,
  createMission,
  createRiteMission,
  createRitualMission,
  createSealMission,
  createStormMission,
  DEFENSE_TURNS,
  missionOutcome,
  squadZone,
  type Mission,
  type MissionOutcome,
  type MissionOp,
} from '../core/mission';
import {
  completeIncident,
  rewardPremium,
  rewardTrophyMult,
  startIncident,
  type IncidentReward,
  type IncidentType,
} from '../core/incidents';
import { TRUST_INCIDENT_LOST, type RegionId } from '../core/regions';
import { INCIDENT_SLUG } from './incidents-panel';
import { OP_SLUG, OP_VIEW, battleKindLabel, battleKindScene } from './battle-op';
import { missionSceneUrl, type MissionSceneId } from './mission-scene';
import { t } from './i18n';
import { errorText, ruleUiText } from './rule-text';
import { COMBAT_UK } from './i18n/uk/combat';
import { callsignText, probeKindText, rankText, soldierNameText, unitNameText, weaponNameText } from './core-names';
import { pathLabelScale, unitFigure, type LabelArea } from '../core/render-core';
import { squadSize } from '../core/research';
import { awardTrophies } from '../core/research';
import {
  THREAT_BATTLE_LOST,
  THREAT_HEART_LOST,
  THREAT_PER_EXTRA_TURN,
  trophyMult,
  bonusEnemies,
  ngThreatShown,
  type CampaignState,
} from '../core/campaign';
import {
  completeAssault,
  completeGate,
  createAssault,
  createGateMission,
  createHeartMission,
  createLastStand,
  type CampaignBattleOptions,
} from '../core/assault';
import {
  LAST_STAND_LOST,
  LAST_STAND_TURNS,
  SIEGE_STORM_THREAT,
  SIEGE_STORM_TRUST,
  completeLastStand,
  completeStorm,
  siegeEnemies,
} from '../core/siege';
import { completeHeart, completeSeal } from '../core/second-goal';
import { objectiveOf, type ObjectiveOf } from '../core/objective';
import { SORTIE_OVER_CAP, SORTIE_TURN_LIMIT, completeFinale, completeSortie, sortieTurns } from '../core/third-goal';
import { createFinaleMission, createSortieMission } from '../core/beyond';
import {
  betrayalFinaleTurns,
  RITE_THREAT,
  RITUAL_CIRCLES,
  betrayalFinaleLost,
  completeBetrayalFinale,
  completeRite,
} from '../core/betrayal';
import { BLINK_AP, isBoss } from '../core/enemies'; // п30.8 (аудит PR #629): рамка боса
import { applyMissionResult, chosenSquad, deployRoles, careerOf, missionSquad } from '../core/squad';
import { rankOf, type SoldierCareer } from '../core/career';
// Т.28 (ADR-0091): броня й око загиблих — на склад, витратники зникають.
// П11.4 (ADR-0058): витратники загону — копія в бій і розрахунок після бою.
import { deployConsumables, removeLostEquipment, settleConsumables } from '../core/workshop';
import { deployDoctrine } from '../core/doctrine';
import { creditIncidentBonus, creditMissionBonus, incidentBonus, missionBonus } from '../core/economy';
import {
  BALCONY_ACCURACY,
  BALCONY_VISION,
  EVAC_AP_COST,
  blastIn,
  plantBlock,
  SHARD_CARRY_AP,
  WEB_AP,
  SHARD_PICK_AP,
  shardBlock,
  shardCell,
  GRENADE_AP_COST,
  HEAL_AP_COST,
  OVERWATCH_AP_COST,
  calculateHitChance,
  shotBonus,
  shotCover,
  distance,
  grenadeZone,
  webCells,
  jetCells,
  shellsLeft,
  JAM_AP_COST,
  SKYLARK_AP,
  MOLE_AP,
  knownTrapAt,
  riftSightAt,
  RIFT_TRAP_SIGHT,
  SMOKE_AP_COST,
  hasLineOfSight,
  hiddenFrom,
  hiddenIds,
  sightless,
  weaponHasMode,
  stimRule,
  roleWardTargetRule,
  wardenShielded,
  RIFLE,
  pendingRiftSpots,
  doubtfulRifts,
  PLANT_AP_COST,
  type GameState,
  type ShotMode,
  type Unit,
  type Vec2,
} from '../core/combat';
import { blinkCells, moleCells, placeTactics, riftSightZone, skylarkCells, skylarkZone } from './loot-battle';
import { TILE_KEY, fireModeHint, plantHint } from './toolbar';
import { reachableCells, sideVisibleCells } from '../core/map';
import { geoDay } from '../core/geo';
import type { Party } from '../core/save';
import {
  drawAnimFrame,
  drawShotFloorLight,
  drawChanceLabel,
  drawSabotageCharge,
  drawRitualCircle,
  drawBlastLabel,
  districtDay,
  drawNightTerrain,
  drawPathPreview,
  drawReachZone,
  drawRiftSight,
  drawSkylark,
  drawSkylarkZone,
  drawTraps,
  drawRiftMarker,
  drawEscortZone,
  drawCourierRift,
  drawShardOnCell,
  drawRelayZone,
  OWN_WEB_COLOR,
  drawOwnWeb,
  drawWeb,
  drawLair,
  drawTargetFrame,
  drawUnitSprite,
  drawSmokeCloud,
  unitRing,
  canvasPalette,
  strokeOnDay,
} from '../render';
import {
  animT,
  throwFlight,
  throwSway,
  shownSmoke,
  waitingBarrels,
  animsFromEvents,
  moveAnimPos,
  movePathT,
  flinchOffset,
  pendingAlienMoveStarts,
  pendingMoveStarts,
  pendingDeathStarts,
  pendingAppear,
  pendingHp,
  pendingWard,
  pendingCloak,
  endedSkylarks,
  endingSkylarks,
  shownSights,
  shownSkylarks,
  shownTraps,
  shownRifts,
  shownWebs,
  veiledSeen,
  recoilPx,
  shakeOffset,
  shakeCoverScale,
  moveFacing,
  nearestFoe,
  tracerShare,
  BROOD_COLORS,
  type Anim,
  type TerrainCell,
} from '../core/render-core';
import { noteVeiledStart, takeHpBefore, takeVeiledBefore } from './hp-track';
import { el } from './dom';
import { BCELL, fitBattleCanvas } from './grid';
import { createDenseBattle } from './dense-battle';
import { fitFullBattle, openField } from './full-battle';
import { broodLines, lossLineText, type BattleSummary, type LogCat } from './journal';
import { ICONS } from './icons';
import { PROMO_FACE, ROLE_INFO, roleTileView } from './roles';
import { isFeminineName, lowerNoun, probeNo, regionIn, regionName, ticksText } from './text';
import { squadCards, squadOrder, squadStripHtml } from './squad-strip';
import { enemyMenuHtml, enemyMenuPlace, enemyMenuView } from './enemy-menu';
import {
  FOLLOW_MARGIN_CELLS,
  FULL_VIEW,
  cellRectCss,
  followPoint,
  isZoomed,
  visibleWorld,
  type FieldView,
  type ViewLimits,
} from './field-zoom';
import { previewCover, takesCover } from './cover-ui';
import {
  alienTurnSummary,
  resultBannerHtml,
  resultCardHtml,
  RESULT_BUST,
  RESULT_W,
  turnStripHtml,
  type AlienTurnSummary,
  TURN_PLATE_MIN_MS,
  FIRE_HOLD_MS,
  RESULT_HOLD_MS,
  TURN_STRIP_BUST,
} from './battle-feedback';
import { portraitHtml, watchBigPortrait } from './portrait';
import type { Fallen } from './profile';
import { bestFighter, bestHtml } from './result-best';
import { districtFeature, missionSky, type AmbientBattleScene, type AmbientUnitView } from './ambient';
import { aimStep, tossSide, type AimStep, type Toss } from '../unit-aim';
import { battleDayLevel } from './daylight';

// П15.2 (ADR-0075): третій результат бою «евакуйовано» — той самий виклик
// finish; повний UI евакуації (тулбар/клавіша V/підсвітка/звук) — П15.4.
export type BattleOutcome = 'перемога' | 'поразка' | 'евакуйовано';

// Стан бою UI — єдиний об'єкт замість модульних let у main.ts; його ж
// використовують обробники вводу (тап-тап, зведений режим, прев'ю шляху).
export interface BattleUIState {
  mission: Mission | null;
  battleResult: BattleOutcome | null;
  selectedId: string | null; // вибраний солдат
  fireMode: ShotMode | null; // «зведений» режим пострілу
  // П11.6 (ADR-0058): зведений режим витратника — гель/граната; п16.4 (ADR-0147): дії ролей —
  // 'precise' («Точний постріл», разом із fireMode 'aimed'), 'aid' («Польова допомога», ціль як у гелю);
  // п73.3 (ADR-0340 п. 18): 'ward' («Оберіг» рунника, ціль — себе чи свого в радіусі)
  // п29.10 (ADR-0244): 'shell' — епіцентр снаряда «Грому», 'jet' — напрямок струменя «Гейзера», 'smoke' — епіцентр шашки
  // п75.4 (ADR-0352): 'web' — епіцентр «Тенет», 'blink' — клітинка «Стрибка»
  // ADR-0366: 'skylark' — клітинка, над якою зависне «Жайвір»; ADR-0368: 'mole' — клітинка міни «Кріт»
  itemMode: 'medkit' | 'grenade' | 'precise' | 'aid' | 'ward' | 'shell' | 'jet' | 'smoke' | 'web' | 'blink' | 'skylark' | 'mole' | null;
  tacticsOpen?: boolean; // п29.10: картка «Тактика» біля тулбара відкрита
  hoverPath: Vec2[] | null; // прев'ю шляху під курсором
  hoverAp: number;
  tapCell: Vec2 | null; // ADR-0027 (П6.4): клітинка першого тапу — повторний тап у неї робить хід
  aimCell: Vec2 | null; // П6.14: клітинка цілі під наведенням/першим тапом у зведеному режимі
  menuId: string | null; // Т.131: демон, на якому відкрите меню (src/ui/enemy-menu.ts)
  view: FieldView; // п24.3 (ADR-0202): масштаб і зсув поля бою (лише відображення; новий бій — «усе поле»)
  // п41.5 (ADR-0279, UX 2; 235 (д)): свій боєць, за чиїм ходом іде камера збільшеного поля (до кінця анімації ходу);
  // жест виду, «Усе поле» чи новий бій — скидають
  follow?: string | null;
  heldTurn?: number; // ADR-0346: хід, у якому гравець сам посунув поле, — вид за дією вже не їде
  limits?: ViewLimits; // ADR-0346: бій на весь екран — межі виду між панелями (src/ui/full-battle.ts); немає — звичайний вигляд
}

// п29.10 (ADR-0244; рішення власника «Плитка зброї + «Тактика»»): напрямок струменя «Гейзера» від бійця до клітинки
// тапу — знак різниці по кожній осі (один із восьми); та сама клітинка — null.
export function jetDir(from: Vec2, cell: Vec2): Vec2 | null {
  const d = { x: Math.sign(cell.x - from.x), y: Math.sign(cell.y - from.y) };
  return d.x === 0 && d.y === 0 ? null : d;
}

// Вигляд плитки важкої зброї за зброєю вибраного: «Грім» — «Снаряд N» (снарядів лишилось), «Гейзер» — «Струмінь»;
// причина неактивності — коротко (під плиткою), повністю — у підказці.
export interface HeavyTileView {
  label: string;
  icon: 'shell' | 'jet';
  ap: number | null;
  reason: string | null;
  hint: string;
}
export function heavyTileView(sel: Unit | undefined): HeavyTileView {
  const l = sel?.weapon.launcher;
  const j = sel?.weapon.jet;
  if (sel !== undefined && l !== undefined) {
    const left = shellsLeft(sel);
    const hint = t('hv.shellHint', { ap: l.apCost, weapon: weaponNameText(sel.weapon.name), range: l.range, left });
    const reason = left <= 0 ? t('hv.empty') : sel.ap < l.apCost ? t('role.reason.ap') : null;
    return { label: t('hv.shell', { n: left }), icon: 'shell', ap: l.apCost, reason, hint };
  }
  if (sel !== undefined && j !== undefined) {
    const hint = t('hv.jetHint', {
      ap: j.apCost,
      weapon: weaponNameText(sel.weapon.name),
      range: j.range,
      min: j.damage[0],
      max: j.damage[1],
    });
    return { label: t('hv.jet'), icon: 'jet', ap: j.apCost, reason: sel.ap < j.apCost ? t('role.reason.ap') : null, hint };
  }
  return {
    label: t('tb.heavy'),
    icon: 'shell',
    ap: null,
    reason: sel === undefined ? null : t('em.block.mode'),
    hint: t('hv.hint'),
  };
}

// Причина, з якої витратник «Тактики» зараз не взяти (null — можна): немає, витрачено, мало AP.
// п75.4: і вироби зі здобичі — «Тенета», «Стрибок» (раз на бій)
const LOOT_AP = { web: GRENADE_AP_COST, blink: BLINK_AP } as const;
const BELT_AP = { smoke: SMOKE_AP_COST, jammer: JAM_AP_COST, skylark: SKYLARK_AP, mole: MOLE_AP } as const;
const BELT_NONE = { smoke: 'tac.noSmoke', jammer: 'tac.noJammer', skylark: 'tac.noLoot', mole: 'tac.noLoot' } as const;
export type TacticItem = 'smoke' | 'jammer' | 'web' | 'blink' | 'skylark' | 'mole';
const TACTIC_ITEMS: readonly TacticItem[] = ['smoke', 'jammer', 'web', 'blink', 'skylark', 'mole'];
// Кнопки, яких у картці немає, доки виробу не взяв у бій ніхто, — щоб картка не росла даремно
const TACTIC_IF_TAKEN: readonly TacticItem[] = ['web', 'blink', 'skylark', 'mole'];
export function tacticReason(st: GameState, sel: Unit | undefined, item: TacticItem): string | null {
  if (sel === undefined) return null;
  if (item === 'web' || item === 'blink') {
    const it = st.items?.[sel.id];
    if (it?.loot !== item) return t('tac.noLoot');
    return it.lootUsed === true ? t('tac.spent') : sel.ap < LOOT_AP[item] ? t('role.reason.ap') : null;
  }
  const has = st.items?.[sel.id]?.[item];
  if (has === undefined) return t(BELT_NONE[item]);
  if (has === false) return t('tac.spent');
  return sel.ap < BELT_AP[item] ? t('role.reason.ap') : null;
}

// Анімаційний рушій бою (AnimEngine у main.ts) — тонкий адаптер: черга,
// скасування, активний кадр і його час (П6.8).
export interface BattleAnimAdapter {
  active(): Anim | null;
  now: number;
  push(anims: Anim[]): void;
  cancel(): void;
  queued(): readonly Anim[]; // П14.4: знімок черги — хід ШІ відтворюється поверх фінального стану
}

// П14.8 (ADR-0073): ambient-шар бою — малювальник «живих» ефектів поверх
// кадру (пульс стін, підсвічування поранених). Гейти — в ambient-модулі
// (тумблер, typeof-rAF): вимкнено/jsdom — 0 Canvas-викликів.
export interface BattleAmbient {
  paintBattle(ctx: CanvasRenderingContext2D, scene: AmbientBattleScene): void;
  // Т.132 (ADR-0121): «дихання» бійця в спокої, 0..1 за клітинкою; вимкнено — 0
  breath?(at: Vec2): number;
}

// Залежності від шару застосунку (main.ts).
export interface BattleDeps {
  getParty(): Party;
  journal(text: string, cls?: string, cat?: LogCat, face?: string): void;
  journalBattleLine?(text: string, cls?: string): void; // п52.2: рядок початку бою — у плитку бою журналу
  journalBattleEnd?(s: BattleSummary): void; // п52.2 (ADR-0293): підсумок бою — плитка журналу
  drainBattle(): void; // нові події бою → журнал (seen-трекінг у src/ui/journal.ts)
  resultBark?(state: GameState, outcome: MissionOutcome): string | null; // п61.3: репліка картки результату
  resetBattleLog(): void; // новий бій: seenBattleLog = 0
  renderAll(): void;
  anim: BattleAnimAdapter;
  hasRaf(): boolean; // rAF нема у тестовому середовищі — анімації не ставляться в чергу
  stopAuto(): void; // П13.3 (ADR-0067): закриття бою зупиняє авто-бій
  autoBusy(): boolean; // П13.3: стан драйвера авто-бою — підпис плитки «Авто»/«Стоп»
  positionOn?(): boolean; // п26.3 (ADR-0215): плитка «Позиція» увімкнена в цьому бою — підсвітка
  cancelGeoAnim(): void; // П6.9: геосцену сховано — пульс радара скидаємо
  ambient: BattleAmbient; // П14.8: ефекти поверх кадру (без впливу на клік-математику)
  afterRender?(): void; // п24.5 (ADR-0204): після кадру бою — правила карток навчання (src/ui/tutorial.ts)
  afterFinish?(): void; // п27.3 (аудит PR #591): результат бою застосовано — тригери сюжетних карток бою без тіку часу
  onReturn?(fallen: readonly Fallen[], tap: MouseEvent): void; // ADR-0358 п. 15: «Повернутись на геосцену», до закриття бою
  clock?(): number; // Т.432: час кадру (performance.now — та сама шкала, що мітки rAF); без нього — мітка останнього кадру черги
}

export interface BattleUI {
  playerTurnActive(): boolean;
  animating(): boolean; // Т.121: грає анімація бою (черга непорожня) — порожня клітинка поля мовчить
  selectedUnit(): Unit | undefined;
  visibleCells(): Set<string>;
  sightsFrom(prevLen: number): ReadonlySet<string>[]; // ADR-0379: огляд пачки подій — для animsFromEvents; [0] — на її початку
  cellSeen(p: Vec2, at: number): boolean; // клітинку видно загону на подію at журналу бою
  unitSeen(id: string, at?: number): boolean;
  displayedAlienAt(cell: Vec2): Unit | undefined; // П14.4: демон у клітинці за відображуваною позицією
  renderBattle(): void;
  previewShield(): boolean; // п24.5: на останньому кадрі в прев'ю ходу був щиток укриття
  binfo(text: string, idle?: boolean): void;
  launch(probeId: string, robot?: boolean): void;
  launchAssault(): void; // п18.4 (ADR-0156): штурм бази — бій одразу (рішення власника «А. Мінімум»)
  launchGate(): void; // п18.4: фінал «Брама Розриву» — кнопкою панелі зондів
  launchIncident(incidentId: string, reward?: IncidentReward, robot?: boolean): void; // п23.6 (ADR-0197): місія інциденту — кнопкою панелі «Інциденти»
  launchSeal(region: RegionId): void; // п27.4 (ADR-0223): печать району другої мети
  launchHeart(): void; // п27.4: фінал другої мети «Серце Розриву»
  launchSortie(): void; // п30.7 (ADR-0252): вилазка третьої мети «по той бік»
  launchFinale(): void; // п30.8 (ADR-0253): фінал третьої мети «джерело Голосу»
  launchRite(): void; // п36.7 (ADR-0270 п. 3): «Обряд» «Зради в місті»
  launchRitual(): void; // п36.7 (ADR-0270 п. 6): фінал «Зірвати ритуал»
  launchStorm(): void; // п40.3 (ADR-0277 п. 3): «Штурм району» облоги
  launchLastStand(): void; // п40.3 (ADR-0277 п. 6): «Остання оборона» облоги
  close(): void;
  finish(outcome: BattleOutcome, alienTurn?: boolean): void;
  checkOutcome(alienTurn?: boolean): boolean; // Т.432: alienTurn — результат вирішив хід демонів (смуга «ХІД ДЕМОНІВ» до вікна)
  resultPending(): boolean; // Т.432: вікно результату зібране, але ще чекає кінця анімацій
  enqueueAnims(prevLen: number): void; // П6.8: нові події логу бою → анімації
  alienTurnDone(prevLen: number, info: string): void; // Т.33: плашка ходу демонів, потім підсумок і підказка info
  dismissTurnPlate(force?: boolean): void; // Т.33: перша дія гравця прибирає підсумок
  skipAlienTurn(): boolean; // Т.117: ручний бій — обірвати анімації ходу демонів, одразу підсумок; true — плашку пропущено
  autoAlienTurn(from: number | null): void; // Т.116: авто-бій — null: хід демонів почався (плашка), число: скінчився (підсумок подій від from)
  autoStopped(): void; // Т.116: авто-бій зупинено — плашка «діють» зникає, підсумок лишається
}

// п18.4 (ADR-0156): банер результату штурму чи брами.
// п33.6 (Т.348): c — кампанія: щабель «Нової гри+» (загроза в тексті — з множником, ngThreatShown) і пресет — число
// програного фіналу «Зради» (Т.677)
export function campaignBanner(op: MissionOp, outcome: BattleOutcome, c: Partial<Pick<CampaignState, 'ngPlus' | 'preset'>> = {}): string {
  const slug = OP_SLUG[op];
  if (outcome === 'перемога') return t(`res.${slug}.win`);
  const loss = op === 'ритуал' ? betrayalFinaleLost(c.preset) : LOSS_THREAT[op];
  // п40.3: банер «Штурму району» називає і втрату довіри району
  return t(`res.${slug}.lose`, { n: loss === undefined ? 0 : ngThreatShown(c, loss), trust: -SIEGE_STORM_TRUST });
}

// Загроза поразки бою кампанії, що її називає банер (без числа — банер без загрози):
// п30.7 (ADR-0252) вилазка; п30.8 (ADR-0253) фінал третьої мети, як «Серце» (+20); п36.7 (ADR-0270) «Обряд» і
// «Зірвати ритуал»; п40.3 (ADR-0277 п. 3, 6) «Штурм району» й «Остання оборона»
const LOSS_THREAT: Partial<Record<MissionOp, number>> = {
  вилазка: THREAT_BATTLE_LOST,
  джерело: THREAT_HEART_LOST,
  обряд: RITE_THREAT,
  'штурм району': SIEGE_STORM_THREAT,
  'остання оборона': LAST_STAND_LOST,
};

// п23.6 (ADR-0197; рішення власника «Так, ці тексти»): банер результату місії інциденту.
// п29.4 (ADR-0238; рішення власника «Генератор і техномант»): перемога «Оборони» й «Ескорту» — свої рядки, поразка — спільна.
// п55.4б (Т.538): рядки — словник `combat` (`res.inc.<slug>`); стала — українські рядки для тестів.
export const INCIDENT_WIN: Record<IncidentType, string> = Object.fromEntries(
  Object.entries(INCIDENT_SLUG).map(([k, slug]) => [k, COMBAT_UK[`res.inc.${slug}`]])
) as Record<IncidentType, string>;
export function incidentBanner(type: IncidentType, outcome: BattleOutcome): string {
  if (outcome === 'перемога') return t(`res.inc.${INCIDENT_SLUG[type]}`);
  if (outcome === 'евакуйовано') return t('res.inc.evac');
  return t('res.inc.lose', { n: -TRUST_INCIDENT_LOST });
}

// п23.6 (аудит PR #561): текст вікна «Евакуювати останнього?» — за місією. Зонд і штурм — як з Т.71;
// інцидент — наслідок для інциденту: «Порятунок» з евакуйованими цивільними (не менше порога) — розв'язано,
// інакше — пропущено (−15 довіри, ADR-0195 рішення 2).
// п27.4 (ADR-0223, аудит PR #592): фінали й печать — наслідок бою кампанії (op — раніше за incident: печать — бій «Якоря»).
export function evacConfirmText(
  state: GameState,
  incident: IncidentType | undefined,
  name: string,
  op?: MissionOp,
  ng: Pick<CampaignState, 'ngPlus'> = {} // п33.6 (Т.348): щабель «Нової гри+» — загроза з множником
): string {
  const head = t('evac.head', { name: unitNameText(name) });
  const threat = (n: number): number => ngThreatShown(ng, n);
  if (op === 'обряд') return head + t('evac.rite', { n: threat(RITE_THREAT) }); // п36.7
  if (op === 'штурм району') return head + t('evac.storm', { n: threat(SIEGE_STORM_THREAT), trust: -SIEGE_STORM_TRUST }); // п40.3 (ADR-0277 п. 3)
  if (op === 'печать') return head + t('evac.seal', { n: threat(10) });
  // п30.6 (ADR-0251, аудит PR #627): «Серце» — THREAT_HEART_LOST (+20)
  if (op === 'серце') return head + t('evac.heart', { n: threat(THREAT_HEART_LOST) });
  if (op === 'брама') return head + t('evac.gate', { n: threat(10) });
  // ADR-0381 п. 25: робот, що лишився сам, — утрачений (з перемогою нижче — ні)
  const left = state.units.some((u) => u.robot && u.alive) ? t('evac.robot') : '';
  if (incident === undefined) return head + t('evac.probe') + left;
  // п33.5 (Т.347; рішення власника): «Диверсія» — після третього заряду евакуація останнього = перемога
  if (objectiveOf(state, 'sabotage')?.armedAt !== undefined) return head + t('evac.sabotage');
  const saved = (state.evacuated ?? []).filter((u) => u.civilian === true).length;
  const rescue = objectiveOf(state, 'rescue');
  if (rescue !== undefined && saved >= rescue.need) return head + t('evac.rescued');
  return head + t('evac.skipped', { n: -TRUST_INCIDENT_LOST }) + left;
}

// п52.2 (ADR-0293): бюст у журналі (плитка бою, рядок підвищення), px
const JOURNAL_BUST = 30;

// п23.6 (аудит PR #560): «демонів» у картці результату — без якоря Розриву (покликані — демони, рахуються)
export function battleDemons(state: GameState): Unit[] {
  return state.units.filter((u) => u.side === 'alien' && u.anchor !== true);
}

// П6.14: валідні цілі стрільця — живі видимі прибульці (туман, ADR-0006) у
// дальності зброї з лінією вогню — ті самі перевірки, що й assertCanFire у
// ядрі (ADR-0004: влучність від відстані не залежить, дальність — ліміт
// зброї). Чиста функція: стан лише читається (ADR-0002), без RNG (ADR-0003).
// п26.5 (ADR-0217; ADR-0216 п. 8): брифінг на старті бою — рядки журналу про підкріплення й особливості мапи
// (без підкріплення й особливостей — рядків немає, журнал як до п26.5; засідку брифінг не видає).
// п29.6 (ADR-0240; рішення власника «Так, рядком»): першим рядком — погода місії (лише вигляд і звук, п28.6); без району
// (штурм, Брама, «Серце») погоди немає — і рядка немає.
export function briefingLines(mission: Mission): string[] {
  const out: string[] = [];
  const sky = missionSky(mission.briefing);
  if (sky !== undefined) out.push((sky === 'clear' ? '☀' : '☁') + t('brief.sky', { sky: t(`sky.${sky}`) })); // ясно — сонце (аудит PR #615)
  const n = mission.briefing.reinforce;
  if (n !== undefined && n > 0) out.push(t('brief.reinforce', { n, after: REINFORCE_WARN_AFTER }));
  const map = mission.state.map;
  if ((map.barrels?.size ?? 0) > 0) out.push(t('brief.barrels'));
  if (mission.state.traps?.some((x) => x.kind === 'rift') === true) out.push(t('brief.traps', { n: RIFT_TRAP_SIGHT })); // ADR-0368 п. 35
  if (map.vision !== undefined) out.push(t('brief.dark', { n: DARK_VISION }));
  if ((map.balconies?.size ?? 0) > 0) out.push(t('brief.balcony', { v: BALCONY_VISION, a: Math.round(BALCONY_ACCURACY * 100) }));
  // п29.3 (ADR-0237 п. 4, рішення власника «Видна до кінця + брифінг»): привид у складі — попередження
  if (mission.state.units.some((u) => u.alive && u.side === 'alien' && u.kind === 'shadow'))
    // Т.319 (#647; рішення власника «А»): як у «Як грати»
    out.push(t('brief.shadow'));
  // п51.3 (ADR-0291; текст брифінгу з переліку, рішення власника «Кур'єр Розриву · фаза»)
  if (objectiveOf(mission.state, 'courier') !== undefined) out.push(t('brief.courier'));
  // п63.3 (Т.616, ADR-0323; картка власника п63.3): «Уламок Розриву» і Мерехтун у складі
  if (objectiveOf(mission.state, 'shard') !== undefined) out.push(t('brief.shard', { ap: SHARD_PICK_AP, carry: SHARD_CARRY_AP }));
  if (mission.state.units.some((u) => u.alive && u.side === 'alien' && u.kind === 'blinker')) out.push(t('brief.blinker'));
  // п70.3 (Т.668, ADR-0333 п. 6): «Ретранслятор» (його хвиля — той самий рядок підкріплення) і Ткач у складі
  if (objectiveOf(mission.state, 'relay') !== undefined)
    out.push(t('brief.relay'), t('brief.reinforce', { n: RELAY_WAVE, after: RELAY_WAVE_AFTER }));
  if (mission.state.units.some((u) => u.alive && u.side === 'alien' && u.kind === 'weaver')) out.push(t('brief.weaver', { ap: WEB_AP }));
  if (cordonOf(mission.state) !== undefined) out.push(t('brief.cordon'), t('brief.cordonKit')); // ADR-0371 п. 44
  return out;
}

// ADR-0371 п. 47: «Заслін» — «Оборона», чиї хвилі попереджають двома ⚑
function cordonOf(state: GameState): ObjectiveOf<'defense'> | undefined {
  const o = objectiveOf(state, 'defense');
  return o?.waves.some((w) => w.twin) === true ? o : undefined;
}

// п29.4 (аудит PR #613), п40.3: ходів бою для звіту — «Оборона» й «Остання оборона», виграні за часом, без незіграного ходу
function heldTurns(state: GameState): number {
  const o = state.objective;
  return o?.kind === 'defense' || o?.kind === 'hold' ? Math.min(sortieTurns(state), o.turns) : sortieTurns(state);
}

// п63.3 (Т.616, ADR-0323 п. 14): живий носій уламка «Уламка Розриву»; немає — уламок лежить на клітинці
export function shardCarrier(st: GameState): Unit | undefined {
  const s = objectiveOf(st, 'shard');
  return s?.carrier === undefined ? undefined : st.units.find((u) => u.id === s.carrier && u.alive);
}

// п51.3 (ADR-0291): «Кур'єр Розриву» — брифінг (з переліку ADR-0291) і рядок журналу бою, коли кур'єр утік у розлом
// (рішення власника карткою п51.3). Кур'єр живий на клітинці розлому — утік; інакше рядка немає.
// п55.4б (Т.538): сталі — українські рядки для тестів; на екрані — словник `combat` (`brief.courier`, `courier.escaped`)
export const COURIER_BRIEF = COMBAT_UK['brief.courier'];

export const COURIER_ESCAPED = COMBAT_UK['courier.escaped'];
export function courierEscapeLine(state: GameState): string | null {
  const c = objectiveOf(state, 'courier');
  if (c === undefined) return null;
  const k = state.units.find((u) => u.id === c.id);
  if (k === undefined || !k.alive) return null;
  return c.zone.some((z) => z.x === k.pos.x && z.y === k.pos.y) ? t('courier.escaped') : null;
}

// п26.5 (ADR-0217; ADR-0213 п. 19): наміри ворога для значків на полі — відступ (стрілка) і дозор (око); той, що
// відступає, зазвичай ховається в дозор — тоді обидва (аудит PR #585). У бійця загону значок дозору — як досі (OW_BOLT).
export function intentOf(u: Unit): { intent?: ('watch' | 'retreat')[] } {
  if (u.side !== 'alien' || u.anchor === true) return {};
  const out: ('watch' | 'retreat')[] = [];
  if (u.retreat === 'on') out.push('retreat');
  if (u.overwatch) out.push('watch');
  return out.length > 0 ? { intent: out } : {};
}

export function validFireTargets(state: GameState, shooter: Unit, vis: ReadonlySet<string>): Unit[] {
  const out: Unit[] = [];
  for (const tgt of state.units) {
    if (tgt.side !== 'alien' || !tgt.alive) continue;
    if (!vis.has(tgt.pos.x + ',' + tgt.pos.y)) continue; // туман: невидима ціль не підсвічується
    if (hiddenFrom(state, tgt, 'player')) continue; // п29.3 (ADR-0237 п. 4): невидимий привид — так само
    if (distance(shooter.pos, tgt.pos) > shooter.weapon.range) continue;
    if (!hasLineOfSight(state, shooter.pos, tgt.pos, shooter.side)) continue;
    out.push(tgt);
  }
  return out;
}

// П11.6 (ADR-0058): валідні цілі гелю — живі поранені союзники на
// відстані ≤1 (Чебишев), включно із самим лікарем. Ті самі перевірки, що й
// useMedkit у ядрі. Чиста функція: стан лише читається, без RNG.
// п26.5 (ADR-0217): видимі бочки в дальності й на лінії вогню стрільця — обведення в зведеному режимі пострілу
export function validBarrelTargets(state: GameState, shooter: Unit, vis: ReadonlySet<string>): Vec2[] {
  const out: Vec2[] = [];
  for (const k of state.map.barrels ?? []) {
    if (!vis.has(k)) continue;
    const [x, y] = k.split(',').map(Number);
    const c = { x, y };
    if (distance(shooter.pos, c) <= shooter.weapon.range && hasLineOfSight(state, shooter.pos, c, shooter.side)) out.push(c);
  }
  return out;
}

// ADR-0368 п. 33, 41: клітинки, по яких стріляють самих, — видимі бочки й помічені «Пастки Розриву»; видимий ворог на пастці має
// перевагу: постріл — по ньому. ADR-0379 п. 13: і Погляди Розриву, які постріл знімає
export function validCellTargets(state: GameState, shooter: Unit, vis: ReadonlySet<string>): Vec2[] {
  const traps = (state.traps ?? []).filter(
    ({ kind, pos }) =>
      kind === 'rift' &&
      knownTrapAt(state, shooter.side, pos) !== undefined &&
      distance(shooter.pos, pos) <= shooter.weapon.range &&
      hasLineOfSight(state, shooter.pos, pos, shooter.side) &&
      !validFireTargets(state, shooter, vis).some((u) => atCell(u.pos, pos))
  );
  const sights = (state.skylarks ?? []).filter(
    ({ pos }) =>
      riftSightAt(state, pos) && distance(shooter.pos, pos) <= shooter.weapon.range && hasLineOfSight(state, shooter.pos, pos, shooter.side)
  );
  return [...validBarrelTargets(state, shooter, vis), ...[...traps, ...sights].map((x) => x.pos)];
}

// п73.3 (ADR-0340 п. 18): режими, де тап по своєму — ціль, а не вибір бійця (ADR-0366 п. 10: «Жайвір» зависає й над ним); режими дії ролі — світять плитку «Роль»
export const aimsOwn = (mode: BattleUIState['itemMode']): boolean =>
  mode === 'medkit' || mode === 'aid' || mode === 'ward' || mode === 'skylark';
export const roleArmed = (mode: BattleUIState['itemMode']): boolean => mode === 'precise' || mode === 'aid' || mode === 'ward';

export function validHealTargets(state: GameState, healer: Unit): Unit[] {
  const out: Unit[] = [];
  for (const ally of state.units) {
    if (ally.side !== 'player' || !ally.alive || ally.objective === true || ally.robot) continue; // п29.4 (аудит PR #613): генератор не лікується; ADR-0381 п. 28: і робот
    if (distance(healer.pos, ally.pos) > 1) continue;
    if (ally.hp >= ally.maxHp) continue;
    out.push(ally);
  }
  return out;
}

// Т.71 (ADR-0075): чому оперативник не може евакуюватись — ті самі перевірки, що й evacuate
// у ядрі (клітинка висадки, потім AP); null — може. Чиста функція: стан лише читається, без RNG.
// п29.4 (аудит PR #613): техномант «Ескорту» дією не евакуюється (ядро відхиляє) — своя причина.
export function evacBlockReason(state: GameState, u: Unit): 'cell' | 'ap' | 'escort' | 'none' | null {
  if (objectiveOf(state, 'escort')?.id === u.id) return 'escort';
  if (state.evacZone === undefined && state.homeZone === undefined) return 'none'; // п30.7 (аудит PR #628): вилазка «по той бік»
  if (!state.evacZone?.some((c) => c.x === u.pos.x && c.y === u.pos.y)) return 'cell';
  return u.ap < EVAC_AP_COST ? 'ap' : null;
}

// п53.11 (Т.513): стан черги анімацій на кадр бою — спільний для шарів drawBattle
interface FrameAnims {
  activeAnim: Anim | null;
  movingId: string | null; // юніт, якого малює анімаційний шар (статичний прохід пропускає)
  firingId: string | null; // стрілець активного трасера, снаряда «Грому» чи струменя «Гейзера» — поза «вогонь»
  heldFire: (id: string) => boolean;
  tossOf: (id: string) => Toss | undefined; // Т.715 (ADR-0351): кадр кидка — замах чи «кинув»
  swayOf: (id: string) => { lean?: number; shift?: { dx: number; dy: number } }; // ADR-0363: рух фігури в кидку
  recoil: number;
  pendingMove: Map<string, Vec2>;
  veiledStart: Set<string>;
  shownWard: Map<string, number>;
  cloaked: (u: Unit) => boolean; // п75.4: «Плащ тіні» за чергою анімацій
  pendingDeath: Map<string, Vec2>;
  shownHp: Map<string, number>;
  appearing: Set<string>;
  shotCell: (id: string) => Vec2 | undefined; // #1227: звідки юніт саме стріляє (чи тримає постріл)
  flashOf: (u: Unit) => { flash?: number; shift?: { dx: number; dy: number } };
}

// п53.11 (Т.513): що шар поля передає наступним шарам кадру
type World = { width: number; height: number }; // мапа в px світу (на весь екран буфер канви — вікно, а не мапа)
interface FieldFrame {
  cells: TerrainCell[];
  px: number; // px буфера на CSS px у координатах світу
  day: number; // Т.702 (ADR-0344): сила дня поля — картини терену й підкладка ліній підказок
  area: LabelArea;
  blast: number | undefined;
}

// Т.714, Т.715: чим боєць цілиться стоячи, крім пострілу
const RAISED_ITEMS: ReadonlySet<string> = new Set(['shell', 'jet', 'grenade', 'smoke', 'web']);
// ADR-0363: з цього — те, що кидають рукою: доки зведено, граната в піднятій руці
const TOSSED_ITEMS: ReadonlySet<string> = new Set(['grenade', 'smoke', 'web']);
// ADR-0363: розмах фігури в кидку — зсув до цілі, px, і нахил боком, рад
const THROW_SWAY_PX = 5;
const THROW_LEAN = 0.2;
const atCell = (a: Vec2, b: Vec2): boolean => a.x === b.x && a.y === b.y;
// Т.749: трасер, що летить у цього юніта. Край туману — його ж клітинка: звідки стріляли, не видно, напрямку немає
const shotAtUnit = (a: Anim | null, u: Unit): Extract<Anim, { kind: 'tracer' }> | null =>
  a !== null && a.kind === 'tracer' && a.targetId === u.id && !atCell(a.from, a.to) ? a : null;

// Постріл, що саме летить, — звідки й куди: за ним стрілець стоїть у позі «вогонь»; #1297: і снаряд «Грому» чи струмінь
// «Гейзера»
function fireLine(a: Anim | null): { from: Vec2; to: Vec2 } | null {
  if (a?.kind !== 'tracer' && a?.kind !== 'shell' && a?.kind !== 'jet') return null;
  const to = a.kind === 'jet' ? a.cells.at(-1) : a.to;
  return to === undefined ? null : { from: a.from, to };
}

// #1297 (ADR-0369): чий снаряд «Грому» чи струмінь «Гейзера» летить. Кадр не називає стрільця, лише його клітинку: це боєць загону,
// якого на ній видно (далі в тій самій пачці він міг і піти, і загинути від вибуху бочки)
function launcherId(st: GameState, a: Anim | null, moves: ReadonlyMap<string, Vec2>, deaths: ReadonlyMap<string, Vec2>): string | null {
  const line = a?.kind === 'tracer' ? null : fireLine(a);
  if (line === null) return null;
  const shooter = st.units.find((u) => {
    const at = u.alive || deaths.has(u.id) ? (moves.get(u.id) ?? deaths.get(u.id) ?? u.pos) : undefined;
    return u.side === 'player' && at !== undefined && atCell(at, line.from);
  });
  return shooter?.id ?? null;
}

// Т.132 (ADR-0121): віддача стрільця — перші кадри польоту кулі; Т.144 (ADR-0125): «менше руху» — без віддачі; п17.5: удар
// кігтями — теж; #1297: снаряд і струмінь — як куля
function shotRecoil(a: Anim | null, now: number): number {
  if (fireLine(a) === null || a === null || a.calm === true || (a.kind === 'tracer' && a.melee === true)) return 0;
  return recoilPx(animT(a, now), a.kind === 'tracer' ? tracerShare(a) : 1);
}

// ADR-0346 п. 5: клітинка дії, до якої їде поле на весь екран; хід веде свій кадр, решта кадрів поля не рухає
function actionCell(a: Anim): Vec2 | undefined {
  if (a.kind === 'tracer' || a.kind === 'shell') return a.to; // #1209: снаряд — одразу туди, де буде вибух
  if (a.kind === 'throw') return a.from; // Т.715: спершу кидач, далі — вибух
  if (a.kind === 'boom' || a.kind === 'appear' || (a.kind === 'skylark' && a.launch !== undefined)) return a.at;
  if (a.kind === 'trap' || (a.kind === 'sight' && a.by !== undefined)) return a.at; // ADR-0379: новий знак, а не його кінець
  if (a.kind === 'jet') return a.cells.at(-1);
  if (a.kind === 'voice') return a.fog === true ? a.targets[0] : a.at; // бос у тумані — лише вражені: де він, вид не каже (ADR-0006)
  return undefined;
}

// Знаки над юнітом; #1227: стрілець, якого в тумані видно лише на час пострілу, намірів не видає
const marksOf = (u: Unit, seen: boolean): { overwatch: boolean; intent?: ('watch' | 'retreat')[] } =>
  seen || u.side === 'player' ? { overwatch: u.overwatch, ...intentOf(u) } : { overwatch: false };

// Клітинка, у якій видно юніта, що за чергою стоїть в own: ворога — лише поза туманом; #1227: стрільця, чия клітинка
// після всього ходу вже в тумані, на час пострілу видно там, звідки стріляв. null — не малювати
function seenCell(u: Unit, own: Vec2, vis: ReadonlySet<string>, fa: FrameAnims): Vec2 | null {
  // п43.4: поява ще в черзі — фігуру малює кадр появи; #1287: вистрілив і стрибнув з туману — до того кадру він, де стріляв
  if (fa.appearing.has(u.id)) return fa.activeAnim?.kind === 'appear' ? null : (fa.shotCell(u.id) ?? null);
  if (u.side !== 'alien' || vis.has(own.x + ',' + own.y)) return own;
  return fa.shotCell(u.id) ?? null;
}

export function createBattleUI(ui: BattleUIState, deps: BattleDeps): BattleUI {
  // П14.3 (фідбек П14.2): напрямок погляду юнітів — суто відображення,
  // детерміновано (без RNG, ADR-0003): напрямок останнього руху/цілі
  // запам'ятовується на юніт; дефолти — нативні напрямки кадрів атласа
  // (оперативник — вправо, демон Розриву — вліво; спавни: загін зліва,
  // Розрив справа). Ядро і розкладка кадрів не зачіпаються — фліп
  // (scale(-1,1)) робить drawAtlasUnit у render.ts.
  const facing = new Map<string, 1 | -1>();
  // Т.704 (ADR-0347): у кого юніт стріляв останнім (id ворога) — за ним він стежить стоячи; і кут до цілі — зброя дивиться туди ж, куди й фігура
  const watched = new Map<string, string>();
  const aims = new Map<string, AimStep>();
  // Т.749 (ADR-0361): звідки прилетів останній постріл стрільця, якого не видно, — край туману, де починається трасер
  const shotFrom = new Map<string, { at: Vec2; until: number }>();
  const crouching = new Map<string, Vec2>(); // Т.714 (ADR-0350): хто з бійців сидить в укритті на цей кадр і в якій клітинці
  // Т.432: стрілець, чий трасер відіграв, — кадр «вогонь» і кут пострілу до `until` (час clock), FIRE_HOLD_MS
  // Т.715: так само тримає кадр «кинув» (toss) той, хто кинув гранату, шашку чи «Тенета»
  // at — клітинка пострілу: ворога, якого після всього ходу вже не видно, показуємо на ній (#1227)
  const fireHold = new Map<string, { aim: AimStep; until: number; toss?: true; at?: Vec2 }>();
  let fireHoldTimer: ReturnType<typeof setTimeout> | null = null;
  // Т.432: вікно результату вже зібране, але черга анімацій останньої дії ще грає — показ після неї (RESULT_HOLD_MS)
  let resultPending = false;
  let resultTimer: ReturnType<typeof setTimeout> | null = null;
  const clock = (): number => deps.clock?.() ?? deps.anim.now;
  const animBusy = (): boolean => deps.anim.active() !== null || deps.anim.queued().length > 0;

  function clearHolds(): void {
    fireHold.clear();
    if (fireHoldTimer !== null) clearTimeout(fireHoldTimer);
    fireHoldTimer = null;
    if (resultTimer !== null) clearTimeout(resultTimer);
    resultTimer = null;
    resultPending = false;
    document.getElementById('bresult')?.classList.remove('r-wait');
  }

  // Т.432: черга спорожніла, а поза «вогонь» ще тримається — rAF уже не крутиться, тож кадр стійки — таймером
  function scheduleHoldEnd(): void {
    // без deps.clock (тести) час після черги не росте — таймер крутився б безкінечно (аудит PR #814)
    if (deps.clock === undefined || fireHoldTimer !== null || fireHold.size === 0 || deps.anim.active() !== null) return;
    const now = clock();
    let next = Infinity;
    for (const [id, h] of fireHold) {
      if (h.until <= now) fireHold.delete(id);
      else next = Math.min(next, h.until);
    }
    if (next === Infinity) return;
    fireHoldTimer = setTimeout(
      () => {
        fireHoldTimer = null;
        renderBattle();
      },
      next - now + 16
    );
  }

  // Т.432: показ відкладеного вікна результату (і пропуск — клік, пробіл, Esc: черга скидається, стан уже фінальний)
  function revealResult(): void {
    if (resultTimer !== null) clearTimeout(resultTimer);
    resultTimer = null;
    if (!resultPending) return;
    resultPending = false;
    if (plate?.acting === true) dropPlate();
    binfo(t('binfo.done')); // аудит PR #814: рядок не випереджає вікно
    document.getElementById('bresult')?.classList.remove('r-wait');
    resultPlace = '';
    deps.renderAll();
  }

  function waitResult(): void {
    if (!resultPending) return;
    if (animBusy()) {
      resultTimer = setTimeout(waitResult, 100);
      return;
    }
    resultTimer = setTimeout(revealResult, RESULT_HOLD_MS);
  }

  // idle — рядок спокою («Ваш хід…», HP й AP вибраного): на телефоні в бою на весь екран його не видно (ADR-0346)
  function binfo(text: string, idle = false): void {
    el('binfo').textContent = text;
    el('binfo').classList.toggle('bi-idle', idle);
  }

  // Т.33: плашка ходу демонів. acting — анімації ще грають, хід гравця не починається; далі — підсумок до першої дії.
  // skip — пропуск плашки «діють» (Т.117), лише в ручному бою
  type TurnPlate = { acting: boolean; skip: (() => void) | null; summary: AlienTurnSummary | null };
  let plate: TurnPlate | null = null;
  let plateTimer: ReturnType<typeof setTimeout> | null = null;

  function dropPlate(): void {
    if (plateTimer !== null) clearTimeout(plateTimer);
    plateTimer = null;
    plate = null;
  }

  function dismissTurnPlate(force = false): void {
    if (plate === null || (plate.acting && !force)) return;
    dropPlate();
    renderBattle();
  }

  // Хід демонів уже застосовано (події логу від prevLen): без rAF підсумок одразу; з rAF — плашка, поки черга анімацій не спорожніє.
  function alienTurnDone(prevLen: number, info: string): void {
    const mission = ui.mission;
    if (!mission) return;
    dropPlate();
    const p: TurnPlate = {
      acting: deps.hasRaf(),
      skip: null,
      summary: alienTurnSummary(mission.state.log.slice(prevLen), mission.state.units, visibleCells([])), // уже без згаслих
    };
    plate = p;
    const finishPlate = (): void => {
      if (plateTimer !== null) clearTimeout(plateTimer);
      plateTimer = null;
      p.acting = false;
      p.skip = null;
      binfo(info);
      deps.renderAll();
    };
    const settle = (): void => {
      if (deps.anim.active() !== null || deps.anim.queued().length > 0) {
        plateTimer = setTimeout(settle, 100);
        return;
      }
      finishPlate();
    };
    binfo(p.acting ? '' : info);
    if (!p.acting) return;
    plateTimer = setTimeout(settle, TURN_PLATE_MIN_MS);
    // Т.117: пропуск — черга анімацій скидається, стан ядра вже застосовано, підсумок той самий
    p.skip = () => {
      deps.anim.cancel();
      finishPlate();
    };
  }

  function skipAlienTurn(): boolean {
    // аудит PR #814: пропуск — лише під смугою «ХІД ДЕМОНІВ» з підписом; останню дію гравця випадковий клік не обриває
    if (resultPending && plate?.acting === true) {
      deps.anim.cancel();
      revealResult();
      return true;
    }
    if (plate?.skip == null) return false;
    plate.skip();
    return true;
  }

  // Т.116 (рішення власника, варіант Б): в авто-бої — та сама плашка, поки ходять демони, і той самий підсумок,
  // коли хід повернувся загону; підсумок тримається до наступного ходу демонів, після «Стоп» — до першої дії.
  // Темп авто-бою не змінюється: плашка не чекає анімацій і TURN_PLATE_MIN_MS.
  function autoAlienTurn(from: number | null): void {
    const mission = ui.mission;
    if (!mission) return;
    dropPlate();
    plate =
      from === null
        ? { acting: true, skip: null, summary: null }
        : { acting: false, skip: null, summary: alienTurnSummary(mission.state.log.slice(from), mission.state.units, visibleCells([])) };
  }

  function autoStopped(): void {
    if (plate?.acting === true) dropPlate();
  }

  // п43.2 (Т.427, ADR-0282, варіант А): смуга «ХІД ДЕМОНІВ» над полем — значки з числами й бюсти загону.
  // Видимі знаки — aria-hidden; рядки Т.33 лишаються прихованим підписом (читач екрана, textContent) і підказками.
  let turnStripKey = '';
  function renderTurnPlate(): void {
    const box = el('bturn');
    box.classList.toggle('hidden', plate === null);
    box.classList.toggle('done', plate !== null && !plate.acting);
    // DOM — лише за зміни (як смуга загону): перемальовка кадру не губить підказку під курсором
    const key = plate === null ? '' : [plate.acting, plate.skip !== null, ...(plate.summary?.lines ?? [])].join('\n');
    if (key === turnStripKey && (plate === null || box.childElementCount > 0)) return;
    turnStripKey = key;
    if (plate === null) {
      box.replaceChildren();
      return;
    }
    const line = (tag: 'b' | 'div', text: string, cls: string): HTMLElement => {
      const d = document.createElement(tag);
      d.textContent = text;
      d.className = cls;
      return d;
    };
    const title = document.createElement('span');
    title.className = 'ts-title';
    title.setAttribute('aria-hidden', 'true');
    title.dataset.t = t('plate.strip');
    // аудит PR #806: рядки плашки й заголовок підсумку, що були видні до п43.2, — підказкою на написі
    title.title = plate.acting || plate.summary === null ? t('plate.acting1') + '\n' + t('plate.acting2') : t('plate.done');
    const kids: HTMLElement[] = [title];
    if (plate.acting || plate.summary === null) {
      kids.push(line('b', t('plate.acting1'), 'bturn-sr'), line('div', t('plate.acting2'), 'bturn-sr'));
      if (plate.skip != null) kids.push(line('div', t('plate.skip'), 'bturn-skip')); // в авто-бої пропуску немає
    } else {
      let n = 0;
      const row = document.createElement('span');
      row.className = 'ts-row';
      row.setAttribute('aria-hidden', 'true');
      row.innerHTML = turnStripHtml(plate.summary, (id) => portraitHtml(id, TURN_STRIP_BUST, 'ts' + n++ + '-'));
      kids.push(row, line('b', t('plate.done'), 'bturn-sr'), ...plate.summary.lines.map((s) => line('div', s, 'bturn-sr')));
    }
    box.replaceChildren(...kids);
  }

  // Смуга — у лівому верхньому куті поля (ADR-0282: «угорі канви»; висоти сторінки не додає); праворуч — місце
  // кнопки «Усе поле». Стиль пишеться лише за зміни місця (аудит PR #806): перемальовка кадру не перераховує розмітку.
  // п43.3 (Т.428, ADR-0282, варіант А): вікно результату — над полем (#bresult у #battle-stage), посередині канви
  // завширшки до RESULT_W; висоти сторінки не додає. Стиль пишеться лише за зміни місця, як у смуги.
  let resultPlace = '';
  function placeResult(): void {
    const box = document.getElementById('bresult');
    const cv = document.getElementById('battle') as HTMLCanvasElement | null;
    if (box === null || cv === null || box.parentElement !== cv.parentElement || box.childElementCount === 0) return;
    const field = openField(cv, ui.limits);
    const stageW = ui.limits === undefined ? cv.parentElement!.clientWidth : cv.clientWidth;
    const w = Math.max(0, Math.min(RESULT_W, stageW - 16));
    const left = Math.round(Math.max(8, Math.min(field.left + field.width / 2 - w / 2, stageW - w - 8)));
    const place = left + ' ' + (field.top + 8) + ' ' + w;
    if (place === resultPlace) return;
    resultPlace = place;
    box.style.left = left + 'px';
    box.style.top = field.top + 8 + 'px';
    box.style.width = w + 'px';
  }

  let turnStripPlace = '';
  let turnStripAsk = '';
  let turnStripMoved = false;
  function placeTurnStrip(box: HTMLElement): void {
    const cv = document.getElementById('battle') as HTMLCanvasElement | null;
    if (cv === null) return;
    const field = openField(cv, ui.limits);
    const fit = document.getElementById('bfit');
    const reserve = fit !== null && !fit.hidden ? fit.offsetWidth + 12 : 0;
    const right = field.left + field.width - 8 - reserve;
    const room = (x: number, to: number) => Math.max(120, to - x) + 'px';
    const corner = { x: field.left + 8, y: field.top + 8 };
    const cell = (pos: Vec2) => {
      const c = cellRectCss(ui.view, pos, BCELL, cv.clientWidth / cv.width);
      return { x: cv.offsetLeft + c.left, y: cv.offsetTop + c.top, w: c.width, h: c.height };
    };
    // ADR-0372 п. 2 (#1365): у кутку смуга закрила б ⚑ — стає на клітинку нижче й правіше й не доходить до правого стовпця:
    // край мапи видно весь. Розмір — той, що в кутку, і лише коли щось змінилось: після зсуву смуга вужча, і місце
    // за поточним розміром стрибало б щокадру (аудит PR #1368).
    const rifts = riftsShown.map(({ pos }) => cell(pos));
    const ask = [turnStripKey, corner.x, corner.y, right, ...rifts.map((c) => c.x + ' ' + c.y + ' ' + c.w)].join('\n');
    if (ask !== turnStripAsk) {
      turnStripAsk = ask;
      turnStripPlace = '';
      box.style.maxWidth = room(corner.x, right);
      const [w, h] = [box.offsetWidth, box.offsetHeight];
      turnStripMoved = rifts.some((c) => c.x < corner.x + w && c.x + c.w > corner.x && c.y < corner.y + h && c.y + c.h > corner.y);
    }
    const inner = cell({ x: 1, y: 1 });
    const at = turnStripMoved ? { x: Math.max(corner.x, inner.x + 4), y: Math.max(corner.y, inner.y + 4) } : corner;
    const left = at.x + 'px';
    const top = at.y + 'px';
    const max = room(at.x, turnStripMoved ? Math.min(right, cell({ x: (ui.mission?.state.map.width ?? 1) - 1, y: 0 }).x - 4) : right);
    const place = left + ' ' + top + ' ' + max;
    if (place === turnStripPlace && box.style.left === left) return;
    turnStripPlace = place;
    box.style.left = left;
    box.style.top = top;
    box.style.maxWidth = max;
  }

  // Т.33: причина під неактивною плиткою — замість підпису (підпис — aria-label)
  function tileReason(b: HTMLButtonElement, reason: string | null): void {
    const cap = b.querySelector<HTMLElement>('.tb-cap');
    if (cap === null) return;
    cap.textContent = reason ?? b.getAttribute('aria-label');
    cap.classList.toggle('tb-why', reason !== null);
  }

  function playerTurnActive(): boolean {
    return ui.mission !== null && ui.battleResult === null && ui.mission.state.activeSide === 'player' && plate?.acting !== true;
  }

  function animating(): boolean {
    return deps.anim.active() !== null;
  }

  function selectedUnit(): Unit | undefined {
    if (!ui.mission || !ui.selectedId) return undefined;
    return ui.mission.state.units.find((u) => u.id === ui.selectedId && u.alive);
  }

  // ADR-0366 EARS 6: «Жайвір», що згас після ходу ворогів, світив увесь цей хід (ended) — поле й журнал його зону показують
  function visibleCells(ended: readonly Vec2[] = endingSkylarks(deps.anim.queued())): Set<string> {
    // п17.4: туман сторони гравця — ядро (`sideVisibleCells`, закривачі сторони)
    if (!ui.mission) return new Set<string>();
    const lit = ended.map((pos) => ({ pos, side: 'player' as const, by: '', left: 1 }));
    const st = ui.mission.state;
    return sideVisibleCells(lit.length === 0 ? st : { ...st, skylarks: [...(st.skylarks ?? []), ...lit] }, 'player');
  }

  // П14.4 (фідбек прев'ю): демон, який ВІДОБРАЖАЄТЬСЯ у клітинці. Під час
  // відтворення черги ходу ШІ демон стоїть на початку свого шляху
  // (pendingAlienMoveStarts — фінальна позиція не споїлиться), тож клік по
  // видимій клітині має шукати саме відображувану позицію. Суто відображення:
  // бойові гілки вводу (постріл/лікування) працюють із фактичним u.pos —
  // валідність дій і туман не зачіпаються (ADR-0006).
  function displayedAlienAt(cell: Vec2): Unit | undefined {
    const mission = ui.mission;
    if (!mission) return undefined;
    const pending = pendingAlienMoveStarts(deps.anim.queued());
    for (const u of mission.state.units) {
      if (!u.alive || u.side !== 'alien' || hiddenFrom(mission.state, u, 'player')) continue; // п29.3: невидимий привид
      const at = pending.get(u.id) ?? u.pos;
      if (at.x === cell.x && at.y === cell.y) return u;
    }
    return undefined;
  }

  // П6.8: нові події логу бою → анімації (суто відображення: дії ядра вже
  // застосовані миттєво, лог лише читається і не змінюється).
  // П14.4: видимість (туман, ADR-0006) передається у перетворювач — числа
  // пошкоджень породжуються лише для видимих цілей.
  // ADR-0366 EARS 6, ADR-0379 п. 11: огляд до кінця кожного «Жайвора» пачки й після останнього — збитий Оком далі не світить
  function sightsFrom(prevLen: number): ReadonlySet<string>[] {
    const ended = endedSkylarks(ui.mission?.state.log.slice(prevLen) ?? []);
    return [...ended, null].map((_, k) => visibleCells(ended.slice(k)));
  }

  // Огляд загону на подію at журналу бою — разом із «Жайворами», що згасли не раніше за неї (ADR-0366 EARS 6, ADR-0379 п. 11)
  const cellSeen = (p: Vec2, at: number): boolean => sightsFrom(at)[0].has(p.x + ',' + p.y);
  // п29.3 (аудит PR #612): юніт у тумані чи невидимий привид — гравець його не бачить; без at — зараз
  function unitSeen(id: string, at?: number): boolean {
    const st = ui.mission?.state;
    const u = st?.units.find((x) => x.id === id);
    if (st === undefined || u === undefined || u.side === 'player') return true;
    return (at === undefined ? visibleCells().has(u.pos.x + ',' + u.pos.y) : cellSeen(u.pos, at)) && !hiddenFrom(st, u, 'player');
  }

  function enqueueBattleAnims(prevLen: number): void {
    const mission = ui.mission;
    if (!mission) return;
    const hpBefore = takeHpBefore(mission.state); // Т.218: і без rAF — знімок не застаріває
    const veiled = takeVeiledBefore(mission.state); // п31.6
    if (!deps.hasRaf()) return;
    deps.anim.push(
      animsFromEvents(
        mission.state.log.slice(prevLen),
        mission.state.units,
        sightsFrom(prevLen),
        hpBefore,
        mission.state.map.vision,
        hiddenIds(mission.state, 'player'), // п29.3 (аудит PR #612): невидимий привид — без чисел і спалахів
        veiled, // п31.6 (284 (а)): нерозкриті привиди до пачки
        objectiveOf(mission.state, 'shard')?.carrier, // п63.3 (Т.616): кристал над носієм і в русі (кадр малює ще живого)
        objectiveOf(mission.state, 'relay')?.zone // п70.3 (Т.668): спалах зони «Ретранслятора»
      )
    );
  }

  // Т.130 (кандидат 127): смуга загону — картки замість плашки «Юніт». Порядок — висадки
  // (запам'ятовується на місію); HTML міняється лише за зміни стану: перемальовка кадру
  // (ambient, анімації) не замінює кнопку між натисканням і відпусканням — клік не губиться.
  const squadOrders = new WeakMap<Mission, string[]>();
  // п16.4: кар'єри загону — знімок на запуску місії (launch): загиблий після finish зникає з ростеру,
  // а його картка лишається з позивним і шевроном, з якими він ішов у бій
  const squadCareers = new WeakMap<Mission, Record<string, SoldierCareer>>();
  let squadHtml = '';
  function deployOrder(mission: Mission): string[] {
    const order = squadOrders.get(mission) ?? squadOrder(mission.state);
    squadOrders.set(mission, order);
    return order;
  }
  function renderSquadStrip(mission: Mission): void {
    const order = deployOrder(mission);
    // #639: HP карток — за чергою анімацій, як смуга HP на полі (Т.218): число міняється у мить влучання, а не раніше трасера
    const hp = pendingHp(deps.anim.queued());
    const html = squadStripHtml(squadCards(mission.state, order, ui.selectedId, squadCareers.get(mission), hp));
    const box = el('bsquad');
    if (html === squadHtml && box.childElementCount > 0) return;
    squadHtml = html;
    // аудит PR #443: фокус на картці (клавіатура) після заміни кнопки — на ту саму картку
    const focused = box.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.unit : undefined;
    box.innerHTML = html;
    if (focused !== undefined) box.querySelector<HTMLElement>('[data-unit="' + focused + '"]')?.focus();
  }

  // Т.131 (кандидат 128): меню на ворогові — картка поверх поля біля демона. Лише в хід загону,
  // без анімацій і авто-бою, на живому видимому демоні (туман, ADR-0081); інакше сховане.
  // HTML — лише за зміни (як смуга загону): перемальовка кадру не губить клік по кнопці.
  let menuHtml = '';
  function renderEnemyMenu(mission: Mission): void {
    const box = el('benemy');
    const foe = ui.menuId === null ? undefined : mission.state.units.find((u) => u.id === ui.menuId && u.alive);
    const seen = foe !== undefined && visibleCells().has(foe.pos.x + ',' + foe.pos.y);
    // аудит PR #444: демон загинув чи пішов у туман — меню закрито (не лише сховано), інакше
    // наступний тап мовчки «закривав» невидиму картку
    if (ui.menuId !== null && (foe === undefined || (!seen && !animating()))) ui.menuId = null;
    if (foe === undefined || !seen || !playerTurnActive() || animating() || deps.autoBusy()) {
      box.classList.add('hidden');
      return;
    }
    const html = enemyMenuHtml(enemyMenuView(mission.state, foe, selectedUnit()));
    if (html !== menuHtml || box.childElementCount === 0) {
      menuHtml = html;
      box.innerHTML = html;
    }
    box.classList.remove('hidden');
    box.dataset.unit = foe.id;
    box.setAttribute('aria-label', unitNameText(foe.name));
    // місце: клітинка демона в CSS px контейнера #battle-stage (канва масштабується)
    const cv = el<HTMLCanvasElement>('battle');
    const k = cv.width > 0 ? cv.clientWidth / cv.width : 0;
    const field = openField(cv, ui.limits);
    // п24.3 (ADR-0202): клітинка демона — у координатах виду поля; демон поза видимою частиною збільшеного поля —
    // меню закрито, а не лише сховано (аудит PR #567, як аудит PR #444: інакше наступний тап мовчки закривав
    // невидиму картку)
    const r = cellRectCss(ui.view, foe.pos, BCELL, k);
    const cell = { left: cv.offsetLeft + r.left, top: cv.offsetTop + r.top, width: r.width, height: r.height };
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (cx < 0 || cy < 0 || cx > cv.clientWidth || cy > cv.clientHeight) {
      ui.menuId = null;
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('compact', 'bare');
    let at = enemyMenuPlace(cell, field, box.offsetWidth, box.offsetHeight);
    // мале поле, демон у центрі: повна картка ніде не вміщується — компактна (без рядків
    // характеристик; вони в #binfo) стає під чи над демоном (аудит PR #444); #1153: з рядком особливого правила
    // ворога, а не вміщується й так — без нього (правило — у #binfo, нижче)
    for (const cls of ['compact', 'bare']) {
      if (!at.covers && (ui.limits === undefined || box.offsetHeight <= field.height)) break; // ADR-0346: і не на панелях
      box.classList.add(cls);
      at = enemyMenuPlace(cell, field, box.offsetWidth, box.offsetHeight);
    }
    // #1153 (аудит PR #1157): кнопки пострілів і рядок правила разом не вміщуються — правило першим у #binfo, перед
    // характеристиками цього ворога (`enemyInfo`, src/ui/input.ts); інший текст підказки не чіпаємо
    const rule = box.classList.contains('bare') ? box.querySelector('.em-rule')?.textContent : undefined;
    const info = el('binfo').textContent;
    if (rule && info.startsWith(unitNameText(foe.name) + ':')) binfo(rule + '. ' + info);
    box.style.left = at.left + 'px';
    box.style.top = at.top + 'px';
    box.dataset.side = at.side;
  }

  // п41.5 (ADR-0279, UX 2; 235 (д)): камера за своїм бійцем, що ходить за край збільшеного виду — кадр анімації ходу
  // тримається не ближче FOLLOW_MARGIN_CELLS клітинок до краю; без анімації («менше руху») — кінцева клітинка.
  // Лише вид поля: ядро, сід і результат не залежать (ADR-0202). Авто-бій камеру не веде.
  function followMover(st: GameState): void {
    const id = ui.follow;
    if (id === undefined || id === null) return;
    const cv = document.getElementById('battle') as HTMLCanvasElement | null;
    const u = st.units.find((x) => x.id === id);
    if (cv === null || u === undefined || !isZoomed(ui.view, ui.limits) || deps.autoBusy()) {
      ui.follow = null;
      return;
    }
    const margin = FOLLOW_MARGIN_CELLS * BCELL;
    const a = deps.anim.active();
    if (a !== null && a.kind === 'move' && a.unitId === id) {
      const p = moveAnimPos(a, movePathT(a, animT(a, deps.anim.now)), BCELL);
      ui.view = followPoint(ui.view, p.cx, p.cy, margin, cv.width, cv.height, ui.limits);
      return;
    }
    // хід бійця ще в черзі (до нього — інші анімації) — чекаємо свого кадру
    if (deps.anim.queued().some((q) => q.kind === 'move' && q.unitId === id)) return;
    ui.view = followPoint(ui.view, (u.pos.x + 0.5) * BCELL, (u.pos.y + 0.5) * BCELL, margin, cv.width, cv.height, ui.limits);
    ui.follow = null;
  }

  // ADR-0346 п. 5 (рішення власника «Їде до дії»): на весь екран у хід демонів і в «Авто» вид мінімально зсувається, щоб
  // постріл, вибух чи хід, який видно загону, був у вікні. Хто в тумані — вид не рухає (ADR-0006); посунув гравець —
  // стоїть до кінця ходу; «Усе поле» — стоїть
  function followAction(st: GameState, a: Anim | null, movingId: string | null): void {
    if (ui.limits === undefined || a === null || ui.heldTurn === st.turn) return;
    if (!deps.autoBusy() && plate?.acting !== true) return;
    const c = actionCell(a);
    const at =
      a.kind === 'move' && a.unitId === movingId
        ? moveAnimPos(a, movePathT(a, animT(a, deps.anim.now)), BCELL)
        : c === undefined
          ? null
          : { cx: (c.x + 0.5) * BCELL, cy: (c.y + 0.5) * BCELL };
    const cv = el<HTMLCanvasElement>('battle');
    if (at !== null) ui.view = followPoint(ui.view, at.cx, at.cy, FOLLOW_MARGIN_CELLS * BCELL, cv.width, cv.height, ui.limits);
  }

  // п24.3 (ADR-0202): кнопка «Усе поле» — у правому верхньому куті поля, лише коли поле збільшено
  function renderFitButton(): void {
    const cv = el<HTMLCanvasElement>('battle');
    cv.classList.toggle('zoomed', ui.limits !== undefined || isZoomed(ui.view)); // touch-action: none — зі збільшенням і на весь екран
    cv.dataset.view = [ui.view.s, ui.view.ox, ui.view.oy].map((n) => Math.round(n * 100) / 100).join(','); // вид для e2e
    const b = document.getElementById('bfit');
    if (b === null) return;
    const whole = !isZoomed(ui.view, ui.limits);
    b.hidden = whole && ui.limits === undefined; // ADR-0346: на весь екран кнопка й повертає масштаб
    if (ui.limits === undefined) b.removeAttribute('aria-pressed');
    else b.setAttribute('aria-pressed', String(whole));
    if (b.hidden) return;
    const field = openField(cv, ui.limits);
    b.style.left = field.left + field.width - b.offsetWidth - 6 + 'px';
    b.style.top = field.top + 6 + 'px';
  }

  // п24.5 (ADR-0204): щиток укриття в прев'ю ходу на останньому кадрі — подія картки «Укриття»
  let shield = false;
  function renderBattle(): void {
    shield = false;
    drawBattle();
    if (ui.mission !== null && deps.hasRaf()) scheduleHoldEnd(); // Т.432
    deps.afterRender?.();
  }

  // п53.11 (Т.513): кадр бою — шари по черзі; кожен шар — своя функція нижче
  function drawBattle(): void {
    const mission = ui.mission;
    if (!mission) return;
    deps.drainBattle();
    const cv = el<HTMLCanvasElement>('battle');
    renderBattleChrome(mission);
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    // П6.6: повне очищення кадру — клітинки заливаються з проміжком у 1px,
    // і без clearRect ці проміжки накопичують залишки (маркери дозору тощо).
    // Патерн renderGeo: кадр еквівалентний малюванню з нуля.
    ctx.clearRect(0, 0, cv.width, cv.height);
    const st = mission.state;
    noteVeiledStart(st); // п31.6 (аудит PR #677): знімок нерозкритих привидів до першої пачки

    const vis = visibleCells();
    const fa = frameAnims(st, vis);
    followAction(st, fa.activeAnim, fa.movingId);

    // П6.13: нічна палітра. Легка тряска канвасу при влучанні — зсув усього кадру
    // на фазі спалаху трасера (через AnimEngine — лише в кадрах анімації); фон
    // канви збігається з CSS-тлом, оголений край непомітний. Туман: зсув
    // однаковий для всіх клітинок — сенс туману незмінний (ADR-0006).
    const shake = shakeOffset(fa.activeAnim, deps.anim.now);
    ctx.save();
    ctx.translate(shake.dx, shake.dy);
    // п43.5 (Т.430, 272 (б)): кадр тряски трохи збільшено від центру — оголений край канви лишається під сценою
    const cover = shakeCoverScale(shake, cv.width, cv.height);
    if (cover !== 1) {
      ctx.translate(cv.width / 2, cv.height / 2);
      ctx.scale(cover, cover);
      ctx.translate(-cv.width / 2, -cv.height / 2);
    }
    // п24.3 (ADR-0202): вид поля — масштаб і зсув усього кадру (терен, туман, юніти, прев'ю, анімації, ambient)
    const view = ui.view;
    ctx.translate(-view.ox, -view.oy);
    ctx.scale(view.s, view.s);
    const world = { width: mission.state.map.width * BCELL, height: mission.state.map.height * BCELL };
    if (ui.limits !== undefined) {
      // ADR-0346: буфер — усе вікно, мапа може бути меншою: погода й тіні — не за її краєм
      ctx.beginPath();
      ctx.rect(0, 0, world.width, world.height);
      ctx.clip();
    }
    const field = drawField(ctx, cv, mission, vis);
    const sel = selectedUnit();
    const targets = drawOrders(ctx, world, st, sel, vis, field, fa.activeAnim);
    // п58.4 (ADR-0307 п. 5): світло пострілу на підлозі — під юнітами, лише стрілець на полі
    if (fa.firingId !== null && fa.activeAnim !== null) drawShotFloorLight(ctx, fa.activeAnim, deps.anim.now, BCELL);
    const ambUnits = drawUnits(ctx, st, vis, fa);
    // п29.10 (ADR-0244): хмари «Димової шашки» — поверх юнітів (хто в хмарі — за серпанком); хмару бачать обидві сторони
    for (const cloud of shownSmoke(st.smoke ?? [], deps.anim.queued())) drawSmokeCloud(ctx, cloud.cells, BCELL);
    const larks = skylarksNow(st);
    const paired = (p: Vec2): boolean => larks.some((l) => atCell(l.pos, p));
    for (const s of sightsNow(st)) drawRiftSight(ctx, s.pos, BCELL, s.left, paired(s.pos)); // ADR-0379 п. 20
    for (const s of larks) drawSkylark(ctx, s.pos, BCELL, s.left, world.width); // ADR-0366: над усіма

    drawAnimLayer(ctx, world, st, fa);

    // П14.8 (ADR-0073): ambient-ефекти поверх кадру (пульс ціанових кантів
    // стін, підсвічування HP-бейджів поранених) — суто відображення: клік-
    // математика, відображувані позиції і лог не зачіпаються; у кадрі тряски
    // малюється у тому ж зсуві, що й сцена (без розсинхрону шарів).
    // п28.6 (ADR-0233): погода — за сідом місії, риса — за районом (штурм бази, Брама й «Серце» без району — без погоди)
    const sky = missionSky(mission.briefing);
    const feature = districtFeature(mission.briefing.region);
    deps.ambient.paintBattle(ctx, {
      cell: BCELL,
      cw: world.width,
      ch: world.height,
      cells: field.cells,
      units: ambUnits,
      ...(sky !== undefined ? { sky } : {}),
      ...(feature !== undefined ? { feature } : {}),
      day: field.day,
    });

    drawChance(ctx, world, st, sel, vis, targets, field.area);
    // п33.5 (Т.347; рішення власника): «Вибух через N» над зоною висадки — поверх юнітів
    if (field.blast !== undefined) drawBlastLabel(ctx, st.evacZone ?? [], BCELL, field.blast, pathLabelScale(field.px));
    ctx.restore(); // П6.13: кінець зсуву тряски — кадр повертається у межі buffer'а
  }

  // п70.3 (Т.668, ADR-0333 п. 6, 14): рахунок зв'язку «Ретранслятора» на екрані (плашка й густина зони): поки плашка ходу
  // демонів на екрані, він ще старий — ядро вже порахувало кінець їхнього ходу
  let relayShown = 0;
  function relayHeld(held: number): number {
    if (plate?.acting !== true) relayShown = held;
    return relayShown;
  }
  // ADR-0366 п. 12: так само ходи «Жайворів» — доки грає хід демонів, число ще старе
  let larksLeft: ReadonlyMap<string, number> = new Map();
  let larksShown: ReturnType<typeof shownSkylarks> = [];
  function skylarksNow(st: GameState): typeof larksShown {
    const own = (st.skylarks ?? []).filter((s) => s.side === 'player');
    if (plate?.acting !== true) larksLeft = new Map(own.map((s) => [s.by, s.left]));
    return (larksShown = shownSkylarks(own, deps.anim.queued(), larksLeft, larksShown));
  }
  // ADR-0379 п. 13, 20: знаки демонів — той самий запис стану зі стороною демонів; видно завжди, і в тумані
  let sightsShown: ReturnType<typeof shownSights> = [];
  function sightsNow(st: GameState): typeof sightsShown {
    const signs = (st.skylarks ?? []).filter((s) => s.side === 'alien');
    return (sightsShown = shownSights(signs, deps.anim.queued(), sightsShown));
  }
  // ADR-0368 п. 23, 41: міни загону й помічені пастки — видно й у тумані
  let trapsShown: ReturnType<typeof shownTraps> = [];
  function drawFieldTraps(ctx: CanvasRenderingContext2D, st: GameState): void {
    trapsShown = shownTraps(st.traps ?? [], deps.anim.queued(), trapsShown);
    drawTraps(ctx, trapsShown, BCELL);
  }
  // п26.5: ⚑ розриву — клітинки підкріплення наступного ходу (видно й у тумані: про розрив сказано);
  // п29.4 (ADR-0238): ⚑ хвиль «Оборони» — так само. Т.319 (#642): ⚑ — там, де юніти справді з'являться
  // (зайнята клітинка розриву — найближча вільна клітинка краю, `reinforceSpots` ядра)
  // зі спільними зайнятими клітинками хвиль; ворог у тумані ⚑ не зсуває — не видає себе (аудит PR #663).
  // ADR-0371 п. 33–34: пара «Засліну» — по ⚑ зі знаком «?», доки загін не розрізнив
  let riftsShown: ReturnType<typeof shownRifts> = [];
  function drawRifts(ctx: CanvasRenderingContext2D, st: GameState): void {
    const doubt = doubtfulRifts(st);
    const now = pendingRiftSpots(st, 'player').map((pos) => ({ pos, doubt: doubt.some((d) => atCell(d, pos)) }));
    riftsShown = shownRifts(now, deps.anim.queued(), riftsShown);
    for (const r of riftsShown) drawRiftMarker(ctx, r.pos.x, r.pos.y, BCELL, r.doubt);
  }
  // Лічильник мети: зв'язок «Ретранслятора» чи (ADR-0371 п. 37) хвиля й хід «Засліну» — доки грає хід демонів, ще старі
  let cordonShown = '';
  function renderGoalChip(st: GameState): void {
    const chip = el('bctx-relay');
    const relay = objectiveOf(st, 'relay');
    const cordon = cordonOf(st);
    chip.classList.toggle('hidden', relay === undefined && cordon === undefined);
    if (relay !== undefined) chip.textContent = '⇄ ' + t('ctx.relay', { n: relayHeld(relay.held), need: relay.need });
    if (cordon === undefined) return;
    if (plate?.acting !== true) {
      const { waves, turns } = cordon;
      const n = Math.min(waves.filter((w) => w.done).length + 1, waves.length); // хвиля, що чекає чи йде
      cordonShown = t('ctx.cordon', { n, all: waves.length, t: Math.min(st.turn, turns), turns });
    }
    chip.textContent = cordonShown;
  }

  // ADR-0335 п. 7 (#1158): мініатюра місії перед назвою; кадр бою картинку не перестворює
  function renderMissionThumb(scene: MissionSceneId | null): void {
    const kind = el('bctx-kind');
    const url = scene === null ? null : missionSceneUrl(scene);
    const old = kind.parentElement!.querySelector<HTMLImageElement>('.bctx-scene');
    if (url === null) {
      old?.remove();
      return;
    }
    if (old?.getAttribute('src') === url) return;
    const img = old ?? document.createElement('img');
    img.className = 'bctx-scene';
    img.alt = '';
    img.src = url;
    if (old === null) kind.before(img);
  }

  // ADR-0027 (П6.3): DOM навколо поля — плашка ходу, контекст-стрічка, смуга загону, меню на ворогові
  function renderBattleChrome(mission: Mission): void {
    renderTurnPlate();
    // ADR-0027 (П6.3), ADR-0335 п. 7: контекст-стрічка бою — мініатюра й назва місії, чий хід (активний юніт HP/AP —
    // з Т.130 у картках смуги загону). Часу геосцени тут немає: у бою він стоїть (ADR-0026).
    el('bctx-kind').textContent = battleKindLabel(mission.briefing); // п53.10 (Т.512): таблиця OP_VIEW
    renderMissionThumb(battleKindScene(mission.briefing));
    // Т.33: поки плашка ходу демонів на екрані — хід ще їхній (стан ядра вже передав хід загону)
    el('bctx-turn').textContent =
      plate?.acting === true
        ? t('ctx.alienTurn')
        : t('ctx.turn', { n: mission.state.turn, side: mission.state.activeSide === 'player' ? t('ctx.squad') : t('ctx.demons') });
    renderGoalChip(mission.state);
    renderSquadStrip(mission);
    renderTiles(mission.state, selectedUnit());
    fitField(mission);
    renderEnemyMenu(mission);
    followMover(mission.state);
    renderFitButton();
    if (ui.battleResult !== null) placeResult(); // п43.3: вікно результату — за розміром канви
  }

  // Буфер канви й межі виду: мапа «Брами» 24×24 — уся в канві; ADR-0346: на весь екран — буфер під вікно, межі — за
  // висотою панелей, тож після загону й плиток, але до меню, «Усього поля» й смуг над полем
  const fitDense = createDenseBattle();
  function fitField(mission: Mission): void {
    const cv = el<HTMLCanvasElement>('battle');
    const was = ui.limits !== undefined;
    fitDense(mission); // розмір поля в CSS px — до буфера й меню
    if (fitFullBattle(cv, ui)) {
      if (!was) ui.menuId = null;
      return;
    }
    ui.limits = undefined;
    if (!fitBattleCanvas(cv, mission.state.map) && !was) return;
    ui.view = FULL_VIEW;
    ui.follow = null;
    ui.menuId = null;
  }

  // п53.11 (Т.513): стан черги анімацій на цей кадр — що малює анімаційний шар, а що статичний прохід
  function frameAnims(st: GameState, vis: ReadonlySet<string>): FrameAnims {
    // П6.8: активна анімація руху — юніт малює анімаційний шар у проміжній
    // позиції, статичний прохід його пропускає. Туман: рух прибульця показуємо
    // лише у видимих клітинках — невидимий рух не розкриває позицію (ADR-0006).
    const activeAnim = deps.anim.active();
    let movingId: string | null = null;
    if (activeAnim !== null && activeAnim.kind === 'move') {
      fireHold.delete(activeAnim.unitId); // Т.432: пішов — тримання пострілу скінчилось (#1227: і в тумані — фігура не вертається)
      const p = moveAnimPos(activeAnim, movePathT(activeAnim, animT(activeAnim, deps.anim.now)), BCELL);
      const cellK = Math.floor(p.cx / BCELL) + ',' + Math.floor(p.cy / BCELL);
      const mover = st.units.find((x) => x.id === activeAnim.unitId);
      // п29.3: хід невидимого привида не малюється; п31.6 (284 (а)): привид, що розкрився пізніше в пачці, — лише впритул
      const veiledCell = { x: Math.floor(p.cx / BCELL), y: Math.floor(p.cy / BCELL) };
      const unseen =
        (mover !== undefined && hiddenFrom(st, mover, 'player')) || (activeAnim.veiled === true && !veiledSeen(veiledCell, st.units));
      if (activeAnim.side === 'player' || (vis.has(cellK) && !unseen)) movingId = activeAnim.unitId;
    }

    // П14.2 (ADR-0072): поза «вогонь» — стрілець активного трасера (кадр з
    // атласа за станом юніта, без RNG; атлас не готовий — матриці, та сама
    // логіка вибору). Туман: невидимий стрілець у статичному проході й так
    // пропускається — поза на нього нічого не розкриває (ADR-0006).
    let firingId: string | null = null;
    // Фікс фідбеку валідації П14.8 («старий баг» блимання): смерть застосована
    // миттєво, кадр згасання ще в черзі — загиблий лишається на полі до свого
    // кадру (поза «зник → з'явився → зник»); туман — як для живих (ADR-0006).
    const pendingDeath = pendingDeathStarts(deps.anim.queued());
    // п17.3: трасер з туману (`fog`) стрільця на полі не має — і пози «вогонь» теж
    if (activeAnim !== null && activeAnim.kind === 'tracer' && activeAnim.fog !== true) {
      // #1220: за id, а не за клітинкою; #1226: і той, хто загине далі в цій самій пачці, — до свого кадру смерті він на полі
      const shooter = st.units.find((u) => u.id === activeAnim.shooterId && (u.alive || pendingDeath.has(u.id)));
      if (shooter !== undefined) firingId = shooter.id;
    }
    const pendingMove = pendingMoveStarts(deps.anim.queued());
    firingId ??= launcherId(st, activeAnim, pendingMove, pendingDeath);
    // Т.432 (фідбек власника 10.12.2026): після трасера кадр «вогонь» ще FIRE_HOLD_MS — стрілець «досиджує» постріл,
    // поки грають смерть цілі, число чи «промах»; хід цього юніта чи його новий постріл тримання знімають
    const frameNow = clock();
    if (firingId !== null && activeAnim !== null && activeAnim.kind === 'tracer') {
      // #1227: генератор нічого не бачить — стрільця з туману постріл по ньому не показує (ADR-0359)
      const { targetId } = activeAnim;
      const { from } = activeAnim;
      const blind = !vis.has(from.x + ',' + from.y) && st.units.some((u) => u.id === targetId && sightless(u));
      fireHold.set(firingId, {
        aim: aimStep(from, activeAnim.to),
        ...(blind ? {} : { at: from }),
        until: (activeAnim.start ?? frameNow) + activeAnim.dur + FIRE_HOLD_MS,
      });
    }
    // Т.715 (ADR-0351): кидок — кадр замаху, далі «кинув» з тим самим триманням; дивиться туди, куди летить граната
    const thrown = activeAnim !== null && activeAnim.kind === 'throw' ? activeAnim : null;
    if (thrown !== null) {
      const { unitId, from, to } = thrown;
      if (to.x !== from.x) facing.set(unitId, to.x > from.x ? 1 : -1);
      fireHold.set(unitId, { aim: aimStep(from, to), until: (thrown.start ?? frameNow) + thrown.dur + FIRE_HOLD_MS, toss: true });
    }
    const heldFire = (id: string): boolean => {
      if (id === thrown?.unitId) return true;
      if (id === firingId) return false;
      if (id === ui.selectedId && (ui.aimCell ?? ui.tapCell) !== null) return false; // аудит PR #814: прицілювання — його кадр
      const h = fireHold.get(id);
      return h !== undefined && frameNow < h.until;
    };
    // #1227: ціль його бачила, тож і гравцеві на час пострілу видно фігуру, а не промінь нізвідки; трасер з туману сюди не йде
    const shotCell = (id: string): Vec2 | undefined => (id === firingId || heldFire(id) ? fireHold.get(id)?.at : undefined);
    const tossOf = (id: string): Toss | undefined => {
      if (thrown !== null && id === thrown.unitId) return throwFlight(animT(thrown, deps.anim.now)) === undefined ? 'windup' : 'release';
      return heldFire(id) && fireHold.get(id)?.toss === true ? 'release' : undefined;
    };
    // ADR-0363: рух фігури в кидку — відхилилась від цілі на замаху, подалась за гранатою на викиді; нахил — лише боком
    const swayOf = (id: string): { lean?: number; shift?: { dx: number; dy: number } } => {
      const k = thrown?.unitId === id ? throwSway(thrown, animT(thrown, deps.anim.now)) : 0;
      if (thrown === null || k === 0 || atCell(thrown.from, thrown.to)) return {}; // кинув собі під ноги — на місці
      const { from, to } = thrown;
      const len = Math.hypot(to.x - from.x, to.y - from.y);
      return {
        shift: { dx: (THROW_SWAY_PX * k * (to.x - from.x)) / len, dy: (THROW_SWAY_PX * k * (to.y - from.y)) / len },
        ...(tossSide(aimStep(from, to)) === 'side' ? { lean: THROW_LEAN * k } : {}),
      };
    };
    const recoil = shotRecoil(activeAnim, deps.anim.now);

    // П14.4 (фідбек прев'ю): ходи демонів у черзі ще не відтворені —
    // статичний прохід не малює їх у фінальних клітинках до початку їхньої
    // анімації (синхронний хід ШІ вже застосований — інакше демон
    // «з'являється» одразу у цілі і хід не анімується). До відтворення
    // свого ходу демон стоїть на початку шляху; туманна ділянка не
    // показується (туман не розкривається, ADR-0006).
    // вада «боєць смикається»: і бійці загону — їхній хід, поділений реакційним вогнем, теж чекає в черзі (pendingMove)
    // п31.6 (284 (а)): привид, чий перший хід у черзі ще невидимий, на початку шляху не стоїть (видно лише впритул)
    const veiledStart = new Set(
      deps.anim
        .queued()
        .filter((a) => a.kind === 'move' && a.veiled === true && pendingMove.get(a.unitId) === a.path[0])
        .map((a) => (a.kind === 'move' ? a.unitId : ''))
    );
    const shownWard = pendingWard(deps.anim.queued()); // п31.6 (284 (а)): «Оберіг» за чергою анімацій
    // п75.4 (ADR-0352 п. 20): «Плащ тіні» — доки його не знято, а кадр пострілу чи кидка ще в черзі — до нього (аудит PR #1237).
    // Ворог упритул бійця бачить, але гравцеві того не показуємо: ворог може бути невидимим
    const uncloaking = pendingCloak(deps.anim.queued());
    const cloaked = (u: Unit): boolean => u.cloak === true && (u.revealed !== true || uncloaking.has(u.id));
    // Т.218: HP, яке черга ще не відіграла (влучання летить) — смуга й число до свого кадру
    const shownHp = pendingHp(deps.anim.queued());
    // п43.4 (ADR-0282): покликаний ворог до кадру своєї появи (і під час нього) — не в статичному проході
    const appearing = pendingAppear(deps.anim.queued());
    // п43.4: підсвічування силуета цілі у фазі влучання — спадає з кільцем; «менше руху» і тумблер «Анімація» — без нього
    const hitFlash =
      activeAnim !== null && activeAnim.kind === 'tracer' && activeAnim.hit && activeAnim.calm !== true && activeAnim.still !== true
        ? (() => {
            const k = animT(activeAnim, deps.anim.now);
            const share = tracerShare(activeAnim);
            return k > share && k < 1 ? 1 - (k - share) / (1 - share) : 0;
          })()
        : 0;
    // п58.4 (ADR-0307 п. 4): відсмик цілі від стрільця у фазі влучання (лише фігура; «менше руху» і тумблер — без нього)
    const flinch = activeAnim !== null && activeAnim.kind === 'tracer' ? flinchOffset(activeAnim, animT(activeAnim, deps.anim.now)) : null;
    const flashOf = (u: Unit): { flash?: number; shift?: { dx: number; dy: number } } => {
      if (activeAnim?.kind !== 'tracer' || activeAnim.targetId !== u.id) return {};
      return {
        ...(hitFlash > 0 ? { flash: hitFlash } : {}),
        ...(flinch !== null && (flinch.dx !== 0 || flinch.dy !== 0) ? { shift: flinch } : {}),
      };
    };
    return {
      activeAnim,
      movingId,
      firingId,
      heldFire,
      tossOf,
      swayOf,
      recoil,
      pendingMove,
      veiledStart,
      shownWard,
      cloaked,
      pendingDeath,
      shownHp,
      appearing,
      shotCell,
      flashOf,
    };
  }

  // Т.715: мапа, як її видно зараз: підірвана в стані бочка стоїть — і прикриває, — доки її вибух чекає в черзі
  function shownMap(map: GameState['map']): GameState['map'] {
    const waiting = waitingBarrels(deps.anim.queued());
    if (waiting.size === 0) return map;
    return { ...map, low: new Set([...(map.low ?? []), ...waiting]), barrels: new Set([...(map.barrels ?? []), ...waiting]) };
  }

  // п53.11 (Т.513): терен, мітки мети бою й рамки висадки — під юнітами
  function drawField(ctx: CanvasRenderingContext2D, cv: HTMLCanvasElement, mission: Mission, vis: ReadonlySet<string>): FieldFrame {
    const st = mission.state;
    const view = ui.view;
    const opView = mission.briefing.op === undefined ? undefined : OP_VIEW[mission.briefing.op]; // п53.10 (Т.512): сцена поля
    const { low, barrels } = shownMap(st.map);
    // П14.8: клітинки кадру — спільні для терену і ambient-сцени (стіни wall-pulse)
    const cells: TerrainCell[] = Array.from({ length: st.map.height }, (_, y) =>
      Array.from({ length: st.map.width }, (_, x): TerrainCell => {
        const k2 = x + ',' + y;
        const cell: TerrainCell = { x, y, blocked: st.map.blocked.has(k2), visible: vis.has(k2) };
        if (low?.has(k2) === true) cell.low = true; // п20.2: без поля — клітинка як досі
        if (st.map.water?.has(k2) === true) cell.water = true; // п23.3: вода Порту
        // п26.5 (ADR-0217): особливості мапи району — бочка, балкон, ліхтар
        if (barrels?.has(k2) === true) cell.feature = 'barrel';
        else if (st.map.balconies?.has(k2) === true) cell.feature = 'balcony';
        else if (st.map.lamps?.has(k2) === true) cell.feature = 'lamp';
        return cell;
      })
    ).flat();
    // Т.119: px буфера на CSS px — у координатах світу за масштабом виду (товщина штриха тримає CSS px)
    const px = cv.clientWidth > 0 ? cv.width / cv.clientWidth / view.s : 1;
    // п41.5 (ADR-0279, UX 3; 235 (а)): видима частина світу — межі плашок «N AP» і шансу
    const vw = visibleWorld(view, cv.width, cv.height, ui.limits);
    const [mapW, mapH] = [st.map.width * BCELL, st.map.height * BCELL];
    const [x0, y0] = [Math.max(0, vw.left), Math.max(0, vw.top)]; // на весь екран видно й за край мапи
    const area = { x: x0, y: y0, w: Math.min(mapW, vw.left + vw.width) - x0, h: Math.min(mapH, vw.top + vw.height) - y0 };
    // п28.6 (ADR-0233): день — за годиною старту місії, до кінця бою; Т.702 — коли є денні картини району
    const day = districtDay(mission.briefing.region, battleDayLevel(mission.briefing));
    // п23.7: тайли району; п26.5 (ADR-0217): «Нетрі» (огляд мапи менший) — темніший туман
    drawNightTerrain(
      ctx,
      mapW,
      mapH,
      cells,
      BCELL,
      px,
      mission.briefing.region ?? (opView?.beyond === true ? 'beyond' : undefined), // п30.9
      st.map.vision !== undefined,
      opView?.baseMap === true, // п40.3: «Остання оборона» — мапа бази
      day
    );
    drawRifts(ctx, st);
    if (plate !== null) placeTurnStrip(el('bturn')); // п43.2: після кнопки «Усе поле»; ADR-0372: і після ⚑ цього кадру
    // точка евакуації «Ескорту» — рамкою
    const obj = st.objective;
    if (obj?.kind === 'escort') drawEscortZone(ctx, obj.zone, BCELL);
    if (obj?.kind === 'courier') drawCourierRift(ctx, obj.zone, BCELL); // п51.3 (ADR-0291): розлом «Кур'єра Розриву»
    // п63.3 (Т.616, ADR-0323 п. 14): уламок на клітинці, поки його не несе живий боєць (носій упав — на його клітинці)
    const shardAt = shardCell(st);
    if (obj?.kind === 'shard' && shardCarrier(st) === undefined && shardAt !== undefined) drawShardOnCell(ctx, shardAt, BCELL);
    // п70.3 (Т.668, ADR-0333 п. 7, 9, 14): зона «Ретранслятора» і тенета — під юнітами, видно й у тумані; тенета, чий кидок
    // ще в черзі анімацій, з'являться з його кадром, а ті, що скінчились, стоять до свого кадру зникнення
    if (obj?.kind === 'relay') drawRelayZone(ctx, obj.zone, BCELL, relayHeld(obj.held) / obj.need);
    for (const web of shownWebs(st.webs ?? [], deps.anim.queued())) drawWeb(ctx, web, BCELL);
    for (const web of shownWebs(st.webs ?? [], deps.anim.queued(), true)) drawOwnWeb(ctx, web, BCELL); // п75.4: сітки бійців
    // ADR-0366 п. 18: що бачить «Жайвір» — пунктиром
    for (const s of skylarksNow(st)) drawSkylarkZone(ctx, skylarkZone(st, s.pos), BCELL, day);
    // ADR-0379 п. 13, 20: що бачать демони через знак — пурпуровим; туману зона не знімає
    for (const s of sightsNow(st)) drawSkylarkZone(ctx, riftSightZone(st, s.pos), BCELL, day, 'alien');
    if (obj?.kind === 'nest') drawLair(ctx, LAIR_POS, BCELL); // п29.6 (ADR-0240): лігво матки «Гнізда» — під маткою
    // п33.5 (Т.347; рішення власника): заряди «Диверсії» — під юнітами, видно й у тумані; після останнього — число ходів
    const blast = blastIn(st);
    // п36.7 (ADR-0270 п. 6, 8): фінал «Зірвати ритуал» — ті самі точки, але ритуальні кола
    if (obj?.kind === 'sabotage' && obj.ritual !== undefined)
      obj.charges.forEach((c, i) => drawRitualCircle(ctx, c, BCELL, obj.planted[i] === true));
    else if (obj?.kind === 'sabotage')
      obj.charges.forEach((c, i) => drawSabotageCharge(ctx, c, BCELL, obj.planted[i] === true, blast, pathLabelScale(px)));

    drawFieldTraps(ctx, st);
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = canvasPalette().zone; // п31.2 (ADR-0261 п. 2): рамки висадки й евакуації — колір теми
    // п22.4 (ADR-0186): рамки — зона висадки цього бою (загін 4–5 — більше клітинок); штурм без евакуації —
    // за числом бійців (турелі не рахуються); п25.5 — штурм на мапі бази: зона загону з плану (homeZone)
    // п30.7 (аудит PR #628): вилазка «по той бік» — без зони висадки, рамок немає
    const zone =
      opView?.noZone === true // п30.8; п36.7: без евакуації
        ? []
        : (st.evacZone ?? st.homeZone ?? squadZone(st.units.filter((u) => u.side === 'player' && u.turret !== true).length));
    for (const p of zone) strokeOnDay(ctx, day, () => ctx.strokeRect(p.x * BCELL + 2, p.y * BCELL + 2, BCELL - 5, BCELL - 5));
    ctx.setLineDash([]);
    return { cells, px, day, area, blast };
  }

  // п53.11 (Т.513): підказки наказу вибраному — зона ходу, прев'ю шляху, цілі пострілу й витратників
  function drawOrders(
    ctx: CanvasRenderingContext2D,
    world: World,
    st: GameState,
    sel: Unit | undefined,
    vis: ReadonlySet<string>,
    { px, day, area }: FieldFrame,
    activeAnim: Anim | null
  ): Unit[] {
    // Т.44: зона ходу вибраного оперативника — у хід гравця, поки не зведено ні постріл,
    // ні витратник; рахується і в тумані (рельєф відомий, юніт у тумані зони не обрізає — ADR-0081)
    // Т.119: зона ходу і прев'ю шляху — лише коли гравець справді може ходити: не в авто-бої
    // і не під час анімації (рух, постріл)
    const calm = !deps.autoBusy() && activeAnim === null;
    if (calm && sel && (!sel.turret || sel.robot) && playerTurnActive() && ui.fireMode === null && ui.itemMode === null) {
      drawReachZone(ctx, reachableCells(st, sel.pos, sel.ap, vis), sel.pos, BCELL, day);
    }

    // Т.44: прев'ю шляху під курсором — лінія від оперативника і ціна «<число> AP» біля цілі:
    // зелені — вистачає AP, червоні — ні. Т.45: у зведеному режимі пострілу, гранати чи гелю
    // прев'ю не малюється (шлях міг лишитись від наведення до зведення) — як і зона ходу
    if (calm && ui.hoverPath && sel && playerTurnActive() && ui.fireMode === null && ui.itemMode === null) {
      const cover = previewCover(st, sel, ui.hoverPath[ui.hoverPath.length - 1] ?? sel.pos, vis);
      shield = cover !== null;
      drawPathPreview(ctx, {
        from: sel.pos,
        path: ui.hoverPath,
        ap: ui.hoverAp,
        affordable: ui.hoverAp <= sel.ap,
        cell: BCELL,
        cw: world.width,
        px,
        day,
        area, // п41.5 (235 (а)): плашка «N AP» у межах збільшеного виду
        // п20.5 (EARS 4; рішення власника «А. Найслабше»): щиток укриття на клітинці цілі ходу
        cover,
      });
    }

    // П6.14: у зведеному режимі пострілу — обведення всіх валідних цілей
    // (видимі прибульці, дистанція і лінія вогню). Туман: невидимі цілі
    // не підсвічуються (ADR-0006) — підказка лише про те, що гравець бачив.
    let targets: Unit[] = [];
    if (ui.fireMode !== null && sel && playerTurnActive()) targets = validFireTargets(st, sel, vis);
    for (const tg of targets) drawTargetFrame(ctx, { gx: tg.pos.x, gy: tg.pos.y, cell: BCELL, day });
    if (ui.fireMode !== null && ui.itemMode !== 'precise' && sel && playerTurnActive())
      for (const c of validCellTargets(st, sel, vis)) drawTargetFrame(ctx, { gx: c.x, gy: c.y, cell: BCELL, day }); // п26.5: бочки

    drawItemZones(ctx, st, sel, day);
    return targets;
  }

  // ADR-0366 п. 18: «Жайвір» — куди долетить, зона огляду під вказівником чи обраною клітинкою, обрана — рамкою; ADR-0368
  // п. 41: «Кріт» — так само, а замість огляду — хрест вибуху (його малює drawItemZones разом з рештою вибухів)
  function drawDeviceZones(ctx: CanvasRenderingContext2D, st: GameState, sel: Unit | undefined, day: number): void {
    const item = ui.itemMode;
    if ((item !== 'skylark' && item !== 'mole') || !sel || !playerTurnActive() || deps.anim.active() !== null) return;
    drawReachZone(ctx, item === 'mole' ? moleCells(st, sel) : skylarkCells(st, sel), sel.pos, BCELL, day);
    const focus = ui.aimCell ?? ui.tapCell;
    if (focus && item === 'skylark') drawSkylarkZone(ctx, skylarkZone(st, focus), BCELL, day);
    if (ui.tapCell) drawTargetFrame(ctx, { gx: ui.tapCell.x, gy: ui.tapCell.y, cell: BCELL, day });
  }

  // П11.6 (ADR-0058): зони й цілі зведеного витратника вибраного
  function drawItemZones(ctx: CanvasRenderingContext2D, st: GameState, sel: Unit | undefined, day: number): void {
    // П11.6 (ADR-0058): обведення валідних цілей гелю (поранені союзники
    // поруч) і прев'ю зони вибуху гранати (епіцентр + хрест) після першого тапу.
    if ((ui.itemMode === 'medkit' || ui.itemMode === 'aid') && sel && playerTurnActive()) {
      for (const tg of validHealTargets(st, sel)) drawTargetFrame(ctx, { gx: tg.pos.x, gy: tg.pos.y, cell: BCELL, day });
    }
    // п73.3: цілі «Оберегу» — кожен, на кого його можна поставити (правило ядра)
    if (ui.itemMode === 'ward' && sel && playerTurnActive()) {
      for (const tg of st.units)
        if (roleWardTargetRule(sel, tg) === null) drawTargetFrame(ctx, { gx: tg.pos.x, gy: tg.pos.y, cell: BCELL, day });
    }
    // п29.10 (ADR-0244): та сама зона — для снаряда «Грому»; хмара шашки — сизим пунктиром; струмінь — ціаном
    // п75.4: «Тенета» — квадрат 3 × 3 кольору своєї сітки; «Стрибок» — усі клітинки, куди можна, і обрана рамкою
    if (ui.itemMode === 'blink' && sel && playerTurnActive() && deps.anim.active() === null) {
      drawReachZone(ctx, blinkCells(st, sel, visibleCells()), sel.pos, BCELL, day);
      if (ui.tapCell) drawTargetFrame(ctx, { gx: ui.tapCell.x, gy: ui.tapCell.y, cell: BCELL, day });
    }
    drawDeviceZones(ctx, st, sel, day);
    const mole = ui.itemMode === 'mole';
    const blast = mole ? (ui.aimCell ?? ui.tapCell) : ui.tapCell; // хрест «Крота» — і під вказівником
    if ((ui.itemMode === 'grenade' || ui.itemMode === 'shell' || ui.itemMode === 'smoke' || ui.itemMode === 'web' || mole) && blast) {
      const web = ui.itemMode === 'web';
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = web ? OWN_WEB_COLOR : ui.itemMode === 'smoke' ? 'rgba(190,200,214,0.9)' : 'rgba(255,159,64,0.8)';
      for (const c of web ? webCells(st.map, blast) : grenadeZone(blast)) {
        strokeOnDay(ctx, day, () => ctx.strokeRect(c.x * BCELL + 2, c.y * BCELL + 2, BCELL - 5, BCELL - 5));
      }
      ctx.setLineDash([]);
    }
    if (ui.itemMode === 'jet' && ui.tapCell && sel && playerTurnActive()) {
      const dir = jetDir(sel.pos, ui.tapCell);
      const reach = sel.weapon.jet?.range ?? 0;
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(125,249,255,0.85)';
      for (const c of dir === null ? [] : jetCells(st, sel.pos, dir, reach))
        strokeOnDay(ctx, day, () => ctx.strokeRect(c.x * BCELL + 2, c.y * BCELL + 2, BCELL - 5, BCELL - 5));
      ctx.setLineDash([]);
    }
  }

  // ADR-0363: вибраний боєць тримає зведене те, що кидають рукою
  function armedToss(u: Unit): boolean {
    return u.id === ui.selectedId && ui.itemMode !== null && TOSSED_ITEMS.has(ui.itemMode);
  }

  // Кадр кидка живого бійця; ADR-0363: зведено гранату, шашку чи «Тенета» — граната вже в руці, а тримання свого пострілу
  // догоряє першим
  function shownToss(u: Unit, fa: FrameAnims): Toss | undefined {
    return fa.tossOf(u.id) ?? (armedToss(u) && !fa.heldFire(u.id) ? 'windup' : undefined);
  }

  // Т.714 (ADR-0350): чи сидить боєць навприсядки в цьому кадрі. Стоїть вибраний зі зведеним пострілом — також «Громом» і
  // «Гейзером» — чи кидком гранати, шашки або «Тенет» (Т.715, ADR-0351, ADR-0363); решту часу в укритті сидить (у пострілі поза «вогонь» важить більше). foes — вороги там, де їх видно
  function crouchUnit(st: GameState, u: Unit, at: Vec2, foes: () => Unit[]): void {
    const aiming = u.id === ui.selectedId && (ui.fireMode !== null || (ui.itemMode !== null && RAISED_ITEMS.has(ui.itemMode)));
    if (u.side === 'player' && st.cover && !aiming && takesCover(st, u, at, foes())) crouching.set(u.id, { ...at });
    else crouching.delete(u.id);
  }

  function drawUnits(ctx: CanvasRenderingContext2D, st: GameState, vis: ReadonlySet<string>, fa: FrameAnims): AmbientUnitView[] {
    const { activeAnim, movingId, firingId, heldFire, recoil, pendingMove, veiledStart, shownWard, shownHp, appearing, flashOf } = fa;
    // П6.7 (ADR-0029): векторні спрайти юнітів замість геометричних кружків —
    // силует, зброя, HP, рамка вибору, маркер дозору і кільце кольору бійця (Т.129) малює render.ts
    // (маркер дозору — строго в межах клітинки, П6.6).
    // П14.8: намальовані юніти — сцена ambient-шару (туман врахований:
    // невидимі прибульці сюди не потрапляють — ADR-0006).
    const ambUnits: AmbientUnitView[] = [];
    const map = shownMap(st.map);
    const coverSt = map === st.map ? st : { ...st, map }; // копія лише тоді: огляд кешовано за станом
    // п43.5 (Т.430): вороги, за якими стежить боєць (Т.704 — і стоячи), — у клітинках, де їх видно на полі: гравцеві —
    // лише видимі демони (туман і невидимість привида, ADR-0006), демонові — бійці загону
    const shownAt = (f: Unit): Vec2 => pendingMove.get(f.id) ?? f.pos;
    // демон намальований на полі — ті самі умови, що пропускають його в статичному проході нижче (аудит PR #813:
    // поворот бійця не видає привида, якого гравець не бачить)
    const alienShown = (f: Unit): boolean => {
      const at = shownAt(f);
      if (!vis.has(at.x + ',' + at.y) || hiddenFrom(st, f, 'player')) return false;
      if (pendingMove.has(f.id) && veiledStart.has(f.id) && !veiledSeen(at, st.units)) return false;
      return !(activeAnim?.kind === 'move' && activeAnim.veiled === true && activeAnim.unitId === f.id);
    };
    const foesOf = (u: Unit): Unit[] =>
      st.units.filter((f) => f.alive && f.side !== u.side && !appearing.has(f.id)).filter((f) => u.side === 'alien' || alienShown(f));
    const carrierId = shardCarrier(st)?.id; // п63.3 (Т.616)
    for (const u of st.units) {
      if (!u.alive) {
        // Т.749: загине пізніше в тій самій пачці, а цей постріл пережив — теж повертається
        // #1226: і той, хто сам стріляє, а загине далі
        if (shotAtUnit(activeAnim, u) !== null || u.id === firingId) faceUnit(st, u, fa, foesOf, shownAt);
        drawFallen(ctx, u, vis, fa);
        continue;
      }
      faceUnit(st, u, fa, foesOf, shownAt);
      crouchUnit(coverSt, u, shownAt(u), () => foesOf(u).map((f) => ({ ...f, pos: shownAt(f) })));
      if (u.id === movingId) {
        continue; // П6.8: його малює анімаційний шар у проміжній позиції
      }
      // П14.4 (фідбек прев'ю): хід демона ще не відтворено (чергу/туманна
      // ділянка активного ходу) — стоїть на початку свого шляху, не у цілі;
      // початок у тумані — не малюється зовсім (до ходу з туману).
      const pend = pendingMove.get(u.id);
      const own = pend ?? u.pos;
      const at = seenCell(u, own, vis, fa);
      if (at === null || (u.side === 'alien' && hiddenFrom(st, u, 'player'))) continue; // п29.3: невидимий привид
      if (pend !== undefined && veiledStart.has(u.id) && !veiledSeen(pend, st.units)) continue; // п31.6 (284 (а))
      // у ході — лише шаром анімації (п31.6 — привид); Т.716: ворог, що саме йде клітинками в тумані, на полі не стоїть —
      // інакше гончак на кілька кадрів повертався на початок шляху й вистрибував далі
      if (activeAnim?.kind === 'move' && activeAnim.unitId === u.id) continue;
      const native: 1 | -1 = u.side === 'player' ? 1 : -1;
      const hp = shownHp.get(u.id) ?? u.hp; // Т.218: HP за чергою анімацій
      const toss = shownToss(u, fa);
      ambUnits.push({ at: { x: at.x, y: at.y }, hp, maxHp: u.maxHp }); // П14.8: сцена ambient
      drawUnitSprite(ctx, {
        side: u.side,
        cx: at.x * BCELL + BCELL / 2,
        cy: at.y * BCELL + BCELL / 2,
        r: 8,
        hp,
        maxHp: u.maxHp, // П14.4: смуга HP + число
        selected: u.id === ui.selectedId,
        ...marksOf(u, vis.has(at.x + ',' + at.y)), // п26.5 (ADR-0217): дозор, око / стрілка над видимим ворогом
        ward: shownWard.has(u.id) ? shownWard.get(u.id) : u.ward, // п29.3: «Оберіг»; п31.6: за чергою анімацій
        cloak: fa.cloaked(u), // п75.4
        ...(isBoss(u) ? { boss: true } : {}), // п29.5 (ADR-0239): рамка боса; п30.8 (аудит PR #629): і Аватара
        ...(wardenShielded(st, u) ? { shielded: true } : {}), // п29.5: щит Вартового
        ...(u.jammed === true ? { jammed: true } : {}), // п29.10 (ADR-0244): заглушений «Глушником» — значок перешкод
        ...(u.courier === true ? { rune: true } : {}), // п51.3 (ADR-0291): руна над кур'єром
        ...(carrierId === u.id ? { shard: true } : {}), // п63.3 (Т.616): кристал над носієм
        pose: u.id === firingId || (heldFire(u.id) && toss === undefined) ? 'fire' : undefined, // П14.2 (ADR-0072); Т.432: і тримання після трасера
        aim: heldFire(u.id) ? fireHold.get(u.id)?.aim : aims.get(u.id), // п21.6, Т.704: кут до цілі — у пострілі й стоячи
        toss, // Т.715 (ADR-0351): кидає гранату, шашку чи «Тенета»; ADR-0363: і тримає їх зведеними
        crouch: crouching.has(u.id), // Т.714: у пострілі — чинний кадр стоячи (поза «вогонь» важить більше)
        recoil: u.id === firingId ? recoil : 0, // Т.132: віддача пострілу
        breath: u.id === firingId || heldFire(u.id) ? 0 : (deps.ambient.breath?.(at) ?? 0), // Т.132: дихання у спокої
        ring: unitRing(u.side, u.id, u.kind), // Т.129: кільце кольору бійця; п17.2: ворог — колір типу
        ...(u.brood !== undefined ? { aura: BROOD_COLORS[u.brood] } : {}), // п22.6 (ADR-0188): аура виводку
        ...(u.champion ? { crown: true } : {}), // п22.6: вінець чемпіона
        kind: u.kind, // п17.5 (ADR-0152): ряд атласа за типом ворога
        turret: u.turret === true, // п18.5 (ADR-0157): турель бази — силует кодом
        robot: u.robot, // ADR-0381 п. 35
        figure: unitFigure(u), // п23.6 (ADR-0197): цивільний «Порятунку» і якір Розриву — силуети кодом
        flip: (facing.get(u.id) ?? native) !== native, // П14.3: дзеркало за напрямком
        ...fa.swayOf(u.id), // ADR-0363
        ...flashOf(u), // п43.4 (ADR-0282): спалах на силуеті при влучанні
      });
    }
    return ambUnits;
  }

  function drawFallen(ctx: CanvasRenderingContext2D, u: Unit, vis: ReadonlySet<string>, fa: FrameAnims): void {
    const { movingId, firingId, pendingMove, pendingDeath, shownHp, shownWard, flashOf } = fa;
    // Фікс фідбеку валідації П14.8: смерть у черзі ще не відтворена —
    // силует стоїть до свого кадру згасання (анімаційний шар далі
    // відтворить смерть); позиція — з кадру смерті (стан вже фінальний).
    // #638: загиблий посеред свого ходу (реакційний вогонь) — під час кадру руху його малює анімаційний шар,
    // а не ще й клітинка смерті (подвійний силует); хід демона ще в черзі — стоїть на початку шляху, як живий
    if (u.id === movingId) return;
    if (fa.activeAnim?.kind === 'move' && fa.activeAnim.unitId === u.id) return; // Т.716: іде в тумані — не на початку шляху
    const death = pendingDeath.get(u.id);
    if (death === undefined) return;
    const at = seenCell(u, pendingMove.get(u.id) ?? death, vis, fa);
    if (at === null) return; // туман не розкривається
    const toss = fa.tossOf(u.id);
    const held = fa.heldFire(u.id);
    drawUnitSprite(ctx, {
      side: u.side,
      cx: at.x * BCELL + BCELL / 2,
      cy: at.y * BCELL + BCELL / 2,
      r: 8,
      hp: shownHp.get(u.id) ?? 0, // Т.218: до кадру влучання — HP до нього
      maxHp: u.maxHp, // П14.4: смуга за HP; Т.218 — до кадру влучання HP до нього, далі порожня
      cloak: fa.cloaked(u), // п75.4: загиблий у «Плащі тіні» — до кадру смерті ще в ньому
      ward: shownWard.get(u.id), // п73.3: «Оберіг» — до кадру смертельного влучання; #1196: і ворога
      selected: false,
      overwatch: false,
      kind: u.kind, // п17.5: ряд атласа за типом
      turret: u.turret === true, // п18.5: турель — силует кодом
      robot: u.robot,
      figure: unitFigure(u), // п23.6: цивільний і якір — силуети кодом
      pose: u.id === firingId || (held && toss === undefined) ? 'fire' : undefined, // #1226: свій постріл — як живий
      recoil: u.id === firingId ? fa.recoil : 0,
      aim: held ? fireHold.get(u.id)?.aim : aims.get(u.id), // Т.704: до кадру смерті стоїть, як стояв
      toss, // Т.715: кинув собі під ноги — кидок видно й у того, хто від нього загинув
      crouch: atCell(crouching.get(u.id) ?? { x: -1, y: -1 }, at), // Т.714: загинув там, де сидів, — сидить; вибіг і загинув — стоїть
      flip: (facing.get(u.id) ?? (u.side === 'player' ? 1 : -1)) !== (u.side === 'player' ? 1 : -1),
      ...fa.swayOf(u.id), // ADR-0363
      ...flashOf(u), // п43.4: смертельне влучання — спалах на силуеті до кадру згасання
    });
  }

  // П14.3: напрямок погляду юніта на цей кадр (оновлює facing, watched і aims) — детерміновано:
  // у ході — за відрізком шляху, яким іде зараз (moveFacing, п43.5); постріл — за ціллю трасера; вибраний солдат —
  // за клітинкою прицілювання чи першого тапу (aimCell/tapCell; зброя — лише зі зведеним пострілом). Т.704 (ADR-0347,
  // вибір власника «Б · точний доворот»): решту часу стежить за ворогом, у якого стріляв, а загинув він чи зник
  // з очей або сам боєць ходив — за найближчим видимим. Т.749 (ADR-0361): стріляють у нього — повертається до стрільця
  // й далі стежить за ним так само; стрілець у тумані — до краю туману, звідки видно трасер, до кінця ходу загону.
  function faceUnit(st: GameState, u: Unit, fa: FrameAnims, foesOf: (u: Unit) => Unit[], shownAt: (u: Unit) => Vec2): void {
    const { activeAnim, firingId } = fa;
    const shot = shotAtUnit(activeAnim, u);
    if (shot !== null) fireHold.delete(u.id); // Т.749: повертається до стрільця, а не досиджує свій постріл
    if (fa.heldFire(u.id)) return; // Т.432: тримає постріл — дивиться, куди стріляв
    if (activeAnim !== null && activeAnim.kind === 'move' && activeAnim.unitId === u.id) {
      const way = moveFacing(activeAnim.path, movePathT(activeAnim, animT(activeAnim, deps.anim.now))); // п58.4: прогрес з розгоном
      if (way !== 0) facing.set(u.id, way);
      watched.delete(u.id);
      shotFrom.delete(u.id);
      aims.delete(u.id);
      return;
    }
    // свій постріл — з клітинки трасера: стрибок у туман після нього кадру не має, і shownAt дала б уже кінцеву (#1227)
    const own = u.id === firingId ? fireLine(activeAnim) : null;
    const from = own?.from ?? shownAt(u);
    if (shot !== null) {
      watched.delete(u.id);
      shotFrom.delete(u.id);
      // «Авто» грає хід ворогів по дії, ручний бій — цілком, уже в ході загону: межа та сама — кінець ходу загону
      if (shot.fog === true) shotFrom.set(u.id, { at: shot.from, until: st.turn + (st.activeSide === 'alien' ? 1 : 0) });
      else if (shot.shooterId !== undefined) watched.set(u.id, shot.shooterId);
    }
    const picked = u.id === ui.selectedId ? (ui.aimCell ?? ui.tapCell) : null;
    let to: Vec2 | undefined;
    if (own !== null && activeAnim?.kind !== 'tracer') {
      to = own.to; // #1297: снаряд і струмінь — у клітинку, а не у ворога: за ким стежив, за тим стежить і далі
      fireHold.delete(u.id); // щойно стріляв чи кидав — далі не повертається досиджувати те
    } else if (own !== null) {
      to = own.to;
      shotFrom.delete(u.id);
      const hit = foesOf(u).find((f) => atCell(shownAt(f), own.to));
      if (hit !== undefined) watched.set(u.id, hit.id);
      else watched.delete(u.id);
    } else if (picked !== null && !atCell(picked, from)) to = picked;
    else if (unitFigure(u) === undefined || facing.has(u.id)) {
      // цивільні й фігури місій, доки не ходили, стоять, як стояли
      const foes = foesOf(u);
      const shotAt = foes.find((f) => f.id === watched.get(u.id));
      if (shotAt === undefined) watched.delete(u.id); // загинув чи зник — пам'ять скінчилась
      const edge = shotFrom.get(u.id);
      // доки трасер летить — туди, звідки він видний: стрілець міг і загинути чи піти далі в тій самій пачці
      if (shot !== null) to = shot.from;
      else if (edge !== undefined && (st.turn < edge.until || (st.turn === edge.until && st.activeSide === 'player'))) to = edge.at;
      else if (foes.length > 0) to = shownAt(shotAt ?? foes[nearestFoe(from, foes.map(shownAt))]);
    }
    if (to !== undefined && to.x !== from.x) facing.set(u.id, to.x > from.x ? 1 : -1);
    // клітинка ходу чи гелю — не ціль зброї: боєць лише повертається до неї, як до Т.704; для кидка (ADR-0363) — кут замаху
    if (to === undefined || (to === picked && ui.fireMode === null && !armedToss(u))) aims.delete(u.id);
    else aims.set(u.id, aimStep(from, to));
  }

  function drawAnimLayer(ctx: CanvasRenderingContext2D, world: World, st: GameState, fa: FrameAnims): void {
    const { activeAnim, movingId, firingId } = fa;
    // П6.8 (ADR-0029): анімаційний шар поверх статичного стану. Рух прибульця
    // поза туманом не малюємо (movingId null — П14.4: до входу у зону видимості
    // демон прихований, а не стоїть у фінальній клітинці).
    // П14.4: розміри buffer'а — клімп частинок вибуху і чисел у межі канви.
    // Фідбек власника 2026-10-22: трасер бою стартує з ДУЛА стрільця (якір
    // кадру fire — MUZZLE_ANCHOR у render.ts), не з центру клітинки. Фліп —
    // фактичний напрямок погляду стрільця ЦЬОГО кадру (facing уже оновано
    // статичним проходом за активним трасером; вертикальний постріл — facing
    // попередній, як і намальована поза fire). Лише трасер бою: перехоплення
    // на геосцені малюється без підказки, від центру, як раніше.
    // #1297: снаряд «Грому» і струмінь «Гейзера» — теж з дула (стріляє лише загін)
    const side = activeAnim?.kind === 'tracer' ? activeAnim.side : 'player';
    const native = side === 'player' ? 1 : -1;
    const shooter = firingId === null ? undefined : st.units.find((u) => u.id === firingId);
    const muzzleHint =
      firingId !== null
        ? {
            side,
            kind: activeAnim?.kind === 'tracer' ? activeAnim.enemyKind : undefined, // п17.5: якір дула свого типу
            turret: shooter?.turret === true, // п18.5: дуло турелі — кінчик ствола
            robot: shooter?.robot,
            flip: (facing.get(firingId) ?? native) !== native,
          }
        : undefined;
    if (activeAnim !== null && (activeAnim.kind !== 'move' || movingId !== null)) {
      // п73.3 (ADR-0340 п. 12): бульбашка «Оберегу» і в русі — і ворога (#1196); число — за чергою анімацій, як у статиці
      let a = activeAnim;
      if (a.kind === 'move') {
        const ward = fa.shownWard.get(a.unitId) ?? st.units.find((u) => u.id === movingId)?.ward;
        if (ward !== undefined) a = { ...a, ward };
        const mover = st.units.find((u) => u.id === movingId);
        if (mover !== undefined && fa.cloaked(mover)) a = { ...a, cloak: true }; // п75.4
      }
      drawAnimFrame(ctx, a, deps.anim.now, BCELL, 8, world.width, world.height, muzzleHint);
    }
  }

  function drawChance(
    ctx: CanvasRenderingContext2D,
    world: World,
    st: GameState,
    sel: Unit | undefined,
    vis: ReadonlySet<string>,
    targets: Unit[],
    area: LabelArea
  ): void {
    // П6.14: шанс попадання біля клітинки цілі — при наведенні (aimCell) або
    // першому тапі (tapCell у зведеному режимі — тап-тап, дзеркало руху П6.4).
    if (ui.fireMode !== null && sel && playerTurnActive()) {
      // п26.5 (аудит PR #585): бочка в дальності на лінії — теж ціль для мітки шансу (без укриття)
      const barrels = ui.itemMode === 'precise' ? [] : validCellTargets(st, sel, vis);
      const focus = [ui.aimCell, ui.tapCell].find(
        (c) => c !== null && (targets.some((tg) => tg.pos.x === c.x && tg.pos.y === c.y) || barrels.some((b) => b.x === c.x && b.y === c.y))
      );
      if (focus) {
        // п20.2 (ADR-0166): шанс з укриттям цілі — той самий, що кидає ядро (`shotCover`)
        const tgt = targets.find((tg) => tg.pos.x === focus.x && tg.pos.y === focus.y);
        const cover = tgt === undefined ? undefined : shotCover(st, sel, tgt);
        drawChanceLabel(ctx, {
          gx: focus.x,
          gy: focus.y,
          cell: BCELL,
          cw: world.width,
          area, // п41.5 (235 (а)): плашка шансу в межах збільшеного виду
          text: '~' + t('shell.pct', { n: Math.round(calculateHitChance(sel, ui.fireMode, cover, tgt?.evade, shotBonus(st, sel)) * 100) }), // п22.6: «Тінь»
        });
      }
    }
  }

  // стан кнопок керування (п53.11, Т.513: плитки тулбара — групами)
  function renderTiles(st: GameState, sel: Unit | undefined): void {
    const busy = !playerTurnActive();
    renderShotTiles(sel, busy);
    renderItemTiles(st, sel, busy);
    renderRoleEvacTiles(st, sel, busy);
    renderGearTiles(st, sel, busy); // останнім: лічить видимі плитки (tb-many / tb-14 / tb-15) — і «Евакуацію»
  }

  function renderShotTiles(sel: Unit | undefined, busy: boolean): void {
    el<HTMLButtonElement>('btn-end').disabled = busy;
    // П13.3 (ADR-0067): плитка «Авто»/«Стоп» — перемикач авто-бою. Доступна
    // весь бій без результату (в т.ч. в хід демонів Розриву — «Стоп» має
    // працювати будь-коли); підпис і підсвітка — за станом драйвера.
    const ab = el<HTMLButtonElement>('btn-auto-battle');
    const abBusy = deps.autoBusy();
    ab.disabled = ui.battleResult !== null;
    const abCap = ab.querySelector<HTMLElement>('.tb-cap');
    if (abCap !== null) abCap.textContent = abBusy ? t('tb.stop') : t('tb.autoBattle');
    ab.classList.toggle('armed', abBusy);
    // п26.3 (ADR-0215): «Позиція» — перемикач режиму «Авто» на бій; доступна весь бій без результату, як «Авто»
    const pos = document.getElementById('btn-position') as HTMLButtonElement | null;
    if (pos !== null) {
      const on = deps.positionOn?.() === true;
      pos.disabled = ui.battleResult !== null;
      pos.classList.toggle('armed', on);
      pos.setAttribute('aria-pressed', String(on));
    }
    // П6.14: кнопки режимів без достатку AP — приглушені (disabled) з причиною
    // «не вистачає AP» у підказці; підказка з index.html зберігається (dataset).
    for (const m of ['snap', 'aimed', 'auto'] as ShotMode[]) {
      const b = el<HTMLButtonElement>('btn-' + m);
      const cost = sel ? sel.weapon.modes[m].apCost : 0;
      // п20.4 (EARS 6, ADR-0168): режим, якого зброя не має, — вимкнена плитка з причиною (рішення власника «немає в зброї»)
      const noMode = sel !== undefined && !weaponHasMode(sel.weapon, m);
      const noAp = sel !== undefined && !noMode && sel.ap < cost;
      b.disabled = busy || noMode || noAp;
      // п20.4 (аудит PR #531): ціна в кутку і тултіп — за зброєю вибраного (без вибору — «Гарт»)
      const hint = fireModeHint(m, TILE_KEY[m]!, sel?.weapon);
      const apCorner = b.querySelector<HTMLElement>('.tb-ap');
      if (apCorner !== null) apCorner.textContent = (sel ? cost : RIFLE.modes[m].apCost) + ' AP';
      b.title = noMode
        ? hint + t('tile.noMode', { weapon: weaponNameText(sel.weapon.name) })
        : noAp
          ? hint + t('tile.noAp', { n: cost })
          : hint;
      tileReason(b, noMode ? t('em.block.mode') : noAp ? t('role.reason.ap') : null);
      b.classList.toggle('armed', ui.fireMode === m && ui.itemMode !== 'precise'); // п16.4: «Точний» світить плитку ролі
    }
    const ow = el<HTMLButtonElement>('btn-ow');
    const owCiv = sel?.civilian === true; // п23.6 (аудит PR #561): цивільний не стає в дозор (ядро відхиляє)
    const owNoAp = sel !== undefined && sel.ap < OVERWATCH_AP_COST;
    ow.disabled = busy || owNoAp || owCiv;
    const owHint = ow.dataset.hint || ow.title;
    ow.dataset.hint = owHint;
    ow.title = owCiv ? owHint + t('tile.civilian') : owNoAp ? owHint + t('tile.noAp', { n: OVERWATCH_AP_COST }) : owHint;
    tileReason(ow, owCiv ? t('tile.civ') : owNoAp ? t('role.reason.ap') : null);
  }

  function renderItemTiles(st: GameState, sel: Unit | undefined, busy: boolean): void {
    // П11.6 (ADR-0058): кнопки витратників — гель і граната. Приглушені без
    // предмета у вибраного солдата або без AP (підказка причини, патерн П6.14).
    const itemButtons: [HTMLButtonElement, 'medkit' | 'grenade', number][] = [
      [el<HTMLButtonElement>('btn-medkit'), 'medkit', HEAL_AP_COST],
      [el<HTMLButtonElement>('btn-grenade'), 'grenade', GRENADE_AP_COST],
    ];
    for (const [b, mode, cost] of itemButtons) {
      const hasItem = sel !== undefined && (st.items?.[sel.id]?.[mode] ?? false);
      const noAp = sel !== undefined && sel.ap < cost;
      b.disabled = busy || !hasItem || noAp;
      const hint = b.dataset.hint || b.title;
      b.dataset.hint = hint;
      b.title = !hasItem ? hint + t(`tile.noItem.${mode}`) : noAp ? hint + t('tile.noAp', { n: cost }) : hint;
      const noItem = sel !== undefined && !hasItem;
      tileReason(b, noItem ? (mode === 'medkit' ? t('tile.noGel') : t('em.block.none')) : noAp ? t('role.reason.ap') : null);
      b.classList.toggle('armed', ui.itemMode === mode);
    }

    // п22.7 (ADR-0189, рішення власника «А. Плитка «Стимул»»): плитка видна, коли стимулятор узяв у бій хоч хтось;
    // недоступна — причина з stimRule ядра (у підказці, мовою інтерфейсу), коротко під плиткою
    const sb = el<HTMLButtonElement>('btn-stim');
    sb.hidden = !Object.values(st.items ?? {}).some((it) => it.stim !== undefined);
    const stimRef = sel === undefined ? undefined : stimRule(st, sel.id);
    const stimWhy = stimRef === undefined ? null : ruleUiText(stimRef);
    sb.disabled = busy || sel === undefined || stimWhy !== null;
    const sbHint = sb.dataset.hint || sb.title;
    sb.dataset.hint = sbHint;
    sb.title = stimWhy === null ? sbHint : sbHint + ' — ' + lowerNoun(stimWhy);
    tileReason(sb, stimWhy === null ? null : st.items?.[sel?.id ?? '']?.stim === false ? t('tac.spent') : t('tile.none'));
  }

  // п63.3 (Т.616, ADR-0323 п. 14; картка власника п63.3): у «Уламку Розриву» плитка «Заряд» — «Підібрати уламок»
  // (та сама клавіша C і місце; «Диверсії» й «Уламка» разом не буває). Живий носій є — плитки немає.
  function renderPickTile(pb: HTMLButtonElement, st: GameState, sel: Unit | undefined, busy: boolean): void {
    pb.hidden = shardCarrier(st) !== undefined;
    pb.setAttribute('aria-label', t('tile.pick'));
    pb.title = t('tile.pickHint', { ap: SHARD_PICK_AP });
    plantIcon(pb, 'shard');
    const ap = pb.querySelector('.tb-ap');
    if (ap !== null) ap.textContent = SHARD_PICK_AP + ' AP'; // аудит PR #1067: ціна з ядра, не з «Заряду»
    const why = sel === undefined ? null : shardBlock(st, sel);
    pb.disabled = busy || sel === undefined || why !== null;
    tileReason(pb, why === 'cell' || why === 'none' ? t('tile.notShard') : why === 'ap' ? t('role.reason.ap') : null);
    const cap = pb.querySelector('.tb-cap');
    if (why === null && cap !== null) cap.textContent = t('tile.pickCap'); // повна назва — aria-label, на плитці — коротко
  }

  // плитка одна на дві місії — значок за місією (панель плиток живе між боями)
  function plantIcon(pb: HTMLButtonElement, name: 'shard' | 'charge'): void {
    const icon = pb.querySelector('svg');
    if (icon === null || icon.dataset.icon === name) return;
    icon.innerHTML = ICONS[name];
    icon.dataset.icon = name;
  }

  function renderPlantTile(pb: HTMLButtonElement, st: GameState, sel: Unit | undefined, busy: boolean): void {
    // після третього заряду закладати нічого — плитку ховаємо (аудит PR: «не на заряді» тоді вводило б в оману)
    const sab = objectiveOf(st, 'sabotage');
    pb.hidden = sab === undefined || sab.armedAt !== undefined;
    // п36.7 (ADR-0270 п. 6; рішення власника на картці п36.7): у фіналі «Зірвати ритуал» плитка — «Коло»
    const ritual = sab?.ritual !== undefined;
    plantIcon(pb, 'charge');
    const ap = pb.querySelector('.tb-ap');
    if (ap !== null) ap.textContent = PLANT_AP_COST + ' AP';
    pb.setAttribute('aria-label', ritual ? t('tile.circle') : t('tb.plantLabel'));
    pb.title = ritual ? t('tile.circleHint', { ap: PLANT_AP_COST }) : plantHint();
    const pWhy = sel === undefined ? null : plantBlock(st, sel);
    pb.disabled = busy || sel === undefined || pWhy !== null;
    tileReason(
      pb,
      pWhy === 'cell' || pWhy === 'none' ? (ritual ? t('tile.notCircle') : t('tile.notCharge')) : pWhy === 'ap' ? t('role.reason.ap') : null
    );
  }

  function renderGearTiles(st: GameState, sel: Unit | undefined, busy: boolean): void {
    // п29.10 (ADR-0244; рішення власника «Плитка зброї + «Тактика»»): плитка важкої зброї — видна, коли «Грім» чи
    // «Гейзер» у когось із загону; підпис, іконка, ціна й причина — за зброєю вибраного (як «Роль»)
    const hb = document.getElementById('btn-heavy') as HTMLButtonElement | null;
    const tb = document.getElementById('btn-tactics') as HTMLButtonElement | null;
    // п33.5 (Т.347; рішення власника): плитка «Заряд» — лише в «Диверсії»; причина — з plantBlock ядра. Видимість —
    // до підрахунку плиток (щаблі tb-many / tb-14 / tb-15 нижче)
    const pb = document.getElementById('btn-plant') as HTMLButtonElement | null;
    if (pb !== null) {
      if (objectiveOf(st, 'shard') !== undefined) renderPickTile(pb, st, sel, busy);
      else renderPlantTile(pb, st, sel, busy);
    }
    if (hb !== null && tb !== null) {
      hb.hidden = !st.units.some(
        (u) => u.side === 'player' && u.alive && (u.weapon.launcher !== undefined || u.weapon.jet !== undefined) // аудит PR #619: живі
      );
      const hv = heavyTileView(sel);
      hb.disabled = busy || sel === undefined || hv.reason !== null;
      hb.title = hv.hint;
      hb.setAttribute('aria-label', hv.label);
      const hIcon = hb.querySelector('svg');
      if (hIcon !== null && hIcon.dataset.icon !== hv.icon) {
        hIcon.innerHTML = ICONS[hv.icon];
        hIcon.dataset.icon = hv.icon;
      }
      const hAp = hb.querySelector<HTMLElement>('.tb-ap');
      if (hAp !== null) hAp.textContent = hv.ap === null ? '' : hv.ap + ' AP';
      tileReason(hb, hv.reason);
      hb.classList.toggle('armed', ui.itemMode === 'shell' || ui.itemMode === 'jet');
      // «Тактика»: видна, коли хоч щось із її виробів узяв у бій хоч хтось
      const taken = (item: TacticItem): boolean =>
        Object.values(st.items ?? {}).some((it) => (item === 'web' || item === 'blink' ? it.loot === item : it[item] !== undefined));
      for (const item of TACTIC_IF_TAKEN) document.getElementById('btn-' + item)?.toggleAttribute('hidden', !taken(item));
      tb.hidden = !TACTIC_ITEMS.some(taken);
      if (tb.hidden || sel?.robot) ui.tacticsOpen = false;
      tb.disabled = busy || sel === undefined;
      tb.setAttribute('aria-expanded', String(ui.tacticsOpen === true));
      tb.classList.toggle(
        'armed',
        ui.tacticsOpen === true || (ui.itemMode !== null && (TACTIC_ITEMS as readonly string[]).includes(ui.itemMode))
      );
      // п29.10: 13–14 видимих плиток — щаблі щільності тулбара (index.html, клас tb-many); п31.4 (ADR-0261 п. 4): 14 — клас
      // tb-14 для щабля двох стовпчиків на планшеті стоячи (один стовпчик 14 плиток виходить за вікно 834 × 1194). Класи —
      // до розміщення картки «Тактика»: картку ставлять за розкладкою вже нового щабля (аудит PR п31.4)
      const toolbar = tb.parentElement;
      if (toolbar !== null) {
        toolbar.classList.toggle('tb-robot', sel?.robot === true); // ADR-0381 п. 20: плиток бійця в робота немає, місця їх — порожні
        const tiles = toolbar.querySelectorAll(':scope > button:not([hidden])').length;
        toolbar.classList.toggle('tb-many', tiles >= 13);
        toolbar.classList.toggle('tb-14', tiles >= 14);
        toolbar.classList.toggle('tb-15', tiles >= 15); // п33.5: з плиткою «Заряд» «Диверсії»
      }
      renderTacticButtons(st, sel, busy); // до розміщення картки: ширина кнопок — за новими причинами (аудит PR #1237)
      const card = document.getElementById('btactics');
      if (card !== null) {
        card.hidden = tb.hidden || ui.tacticsOpen !== true;
        const bar = tb.parentElement;
        if (!card.hidden && bar !== null) placeTactics(card, tb, bar);
      }
    }
  }

  // «Тактика»: стан кнопок картки
  function renderTacticButtons(st: GameState, sel: Unit | undefined, busy: boolean): void {
    for (const item of TACTIC_ITEMS) {
      const b = document.getElementById('btn-' + item) as HTMLButtonElement | null;
      if (b === null) continue;
      const why = tacticReason(st, sel, item);
      b.disabled = busy || sel === undefined || why !== null;
      const hint = b.dataset.hint || b.title;
      b.dataset.hint = hint;
      const none = item === 'mole' && why === t('tac.noLoot') ? t('tile.noItem.mole') : ' — ' + why; // ADR-0368 п. 47
      b.title = why === null ? hint : hint + none;
      tileReason(b, why);
      b.classList.toggle('armed', ui.itemMode === item);
    }
  }

  function renderRoleEvacTiles(st: GameState, sel: Unit | undefined, busy: boolean): void {
    // п16.4 (ADR-0147, рішення власника «А»): одна плитка дії ролі — підпис, іконка й ціна за роллю
    // вибраного; причина — з roleActionRule ядра (EARS 6), коротко під плиткою, повністю в підказці.
    const rb = el<HTMLButtonElement>('btn-role');
    const rv = roleTileView(st, sel?.id ?? null);
    rb.disabled = busy || rv.reason !== null || sel === undefined;
    rb.title = rv.hint;
    rb.setAttribute('aria-label', rv.label);
    rb.dataset.role = rv.role ?? '';
    const rIcon = rb.querySelector('svg');
    const iconName = rv.role === null ? 'dash' : ROLE_INFO[rv.role].icon;
    if (rIcon !== null && rIcon.dataset.icon !== iconName) {
      rIcon.innerHTML = ICONS[iconName];
      rIcon.dataset.icon = iconName;
    }
    const rAp = rb.querySelector<HTMLElement>('.tb-ap');
    if (rAp !== null) rAp.textContent = rv.role === null ? '' : ROLE_INFO[rv.role].ap + ' AP';
    tileReason(rb, rv.reason);
    rb.classList.toggle('armed', roleArmed(ui.itemMode));

    // Т.71 (ADR-0075, рішення власника 18.11.2026): плитка «Евакуація» — завжди в бою місії;
    // оперативник не на синій клітинці висадки чи без AP — неактивна з причиною (патерн П6.14).
    const ev = el<HTMLButtonElement>('btn-evac');
    ev.hidden = !st.evacZone?.length;
    const evWhy = sel === undefined ? null : evacBlockReason(st, sel);
    ev.disabled = busy || evWhy !== null;
    const evHint = ev.dataset.hint || ev.title;
    ev.dataset.hint = evHint;
    ev.title =
      evWhy === 'escort'
        ? evHint + t('tile.evacEscort')
        : evWhy === 'cell'
          ? evHint + t('tile.evacCell')
          : evWhy === 'ap'
            ? evHint + t('tile.noAp', { n: EVAC_AP_COST })
            : evHint;
    tileReason(
      ev,
      evWhy === 'escort' ? t('tile.onlyPoint') : evWhy === 'cell' ? t('tile.outZone') : evWhy === 'ap' ? t('role.reason.ap') : null
    );
  }

  function close(): void {
    document.getElementById('evac-confirm')?.classList.add('hidden'); // Т.71 (аудит): вікно евакуації — разом із боєм
    deps.stopAuto(); // П13.3: авто-бій міг тривати — таймер і стан драйвера скидаємо
    deps.anim.cancel(); // П6.8: бій закрито — чергу анімацій скидаємо
    dropPlate(); // Т.33
    ui.mission = null;
    ui.battleResult = null;
    ui.selectedId = null;
    ui.fireMode = null;
    ui.itemMode = null; // П11.6
    ui.tacticsOpen = false; // п29.10: картка «Тактика»
    ui.hoverPath = null;
    ui.tapCell = null;
    ui.aimCell = null; // П6.14
    ui.menuId = null; // Т.131
    ui.view = FULL_VIEW; // п24.3
    ui.limits = undefined; // ADR-0346
    ui.follow = null; // п41.5
    el('benemy').classList.add('hidden');
    deps.resetBattleLog();
    el('bresult').innerHTML = '';
    fitDense(null); // ADR-0377 п. 9
    facing.clear(); // П14.3: бій закрито — напрямки погляду не переносяться
    watched.clear();
    shotFrom.clear();
    aims.clear();
    crouching.clear();
    clearHolds(); // Т.432
    deps.renderAll();
  }

  // ADR-0381 п. 16: робот — лише на місії зонда й інциденти
  function launch(probeId: string, robot = false): void {
    start(
      (party, opts) =>
        createMission(party.geo, probeId, {
          ...opts,
          robot,
          threat: party.campaign.threat,
          preset: party.campaign.preset,
          ngEnemies: bonusEnemies(party),
        }), // п18.3: склад за загрозою; п26.6: фланг за пресетом
      t('start.probe', { no: probeNo(probeId) }), // Т.218: «№N» (аудит PR #536)
      true,
      robot
    );
  }

  // п18.4 (ADR-0156): штурм бази і фінал — той самий шлях запуску, інша фабрика бою.
  function launchAssault(): void {
    start(createAssault, t('start.assault'), false); // п58.2: без «Спорядження» — типовий загін, як до вибору
  }
  function launchGate(): void {
    start(createGateMission, t('start.gate'));
  }
  // п27.4 (ADR-0223): друга мета — печать району (бій «Якоря») і фінал «Серце Розриву»
  function launchSeal(region: RegionId): void {
    start(
      (party, opts) =>
        createSealMission(party.geo, region, {
          ...opts,
          threat: party.campaign.threat,
          preset: party.campaign.preset,
          ngEnemies: bonusEnemies(party),
        }),
      t('start.seal', { region: regionName(region) })
    );
  }
  function launchHeart(): void {
    start(createHeartMission, t('start.heart'));
  }
  // п30.7 (ADR-0252): вилазка третьої мети — без евакуації, ліміт ходів
  function launchSortie(): void {
    const n = (deps.getParty().campaign.third?.sorties ?? 0) + 1;
    start(
      createSortieMission,
      t('start.sortie', {
        n,
        limit: SORTIE_TURN_LIMIT,
        per: ngThreatShown(deps.getParty().campaign, THREAT_PER_EXTRA_TURN),
        cap: ngThreatShown(deps.getParty().campaign, SORTIE_OVER_CAP * THREAT_PER_EXTRA_TURN),
      })
    );
  }
  // п30.8 (ADR-0253): фінал третьої мети — Аватар Голосу, без евакуації, той самий ліміт ходів
  function launchFinale(): void {
    start(
      createFinaleMission,
      t('start.source', {
        limit: SORTIE_TURN_LIMIT,
        per: ngThreatShown(deps.getParty().campaign, THREAT_PER_EXTRA_TURN),
        cap: ngThreatShown(deps.getParty().campaign, SORTIE_OVER_CAP * THREAT_PER_EXTRA_TURN),
      })
    );
  }
  // п36.7 (ADR-0270 п. 3, 6): «Обряд» — бій у районі обряду; фінал «Зірвати ритуал» — у районі зрадника, без евакуації
  function launchRite(): void {
    const rite = deps.getParty().campaign.betrayal?.rite;
    if (rite === undefined) return;
    start(
      (party, opts) =>
        // аудит PR #724: загроза — для чемпіона виводку, як в інциденті (на склад культу не впливає)
        createRiteMission(party.geo, rite.region, {
          ...opts,
          threat: party.campaign.threat,
          preset: party.campaign.preset,
          ngEnemies: bonusEnemies(party),
        }),
      t('start.rite', { region: regionName(rite.region) })
    );
  }
  function launchRitual(): void {
    const b = deps.getParty().campaign.betrayal;
    if (b === undefined) return;
    start(
      (party, opts) =>
        createRitualMission(party.geo, b.traitor, betrayalFinaleTurns(party.campaign.preset), {
          ...opts,
          threat: party.campaign.threat,
          preset: party.campaign.preset,
          ngEnemies: bonusEnemies(party),
        }),
      t('start.ritual', { n: betrayalFinaleTurns(deps.getParty().campaign.preset), c: RITUAL_CIRCLES }) // Т.493: «4 ходи»
    );
  }
  // п40.3 (ADR-0277 п. 3, 6): «Штурм району» — «Оборона» в районі штурму (надбавки НГ+ і облоги); «Остання оборона» —
  // мапа бази, турелі й дві хвилі, без евакуації
  function launchStorm(): void {
    const storm = deps.getParty().campaign.siege?.storm;
    if (storm === undefined) return;
    start(
      (party, opts) =>
        createStormMission(party.geo, storm.region, {
          ...opts,
          threat: party.campaign.threat,
          preset: party.campaign.preset,
          ngEnemies: bonusEnemies(party) + siegeEnemies(party.campaign, geoDay(party.geo)),
        }),
      t('start.storm', { region: regionName(storm.region), n: DEFENSE_TURNS })
    );
  }
  function launchLastStand(): void {
    start(createLastStand, t('start.stand', { n: LAST_STAND_TURNS }));
  }
  // п23.6 (ADR-0197): місія інциденту — з активного інциденту; склад ворогів — за загрозою, як у зонда
  // п30.4 (ADR-0249): reward — нагорода, обрана кнопкою старту; пара — другий інцидент пропущено, коли місію створено
  function launchIncident(incidentId: string, reward: IncidentReward = 'премія', robot = false): void {
    const inc = deps.getParty().campaign.incidents.list.find((i) => i.id === incidentId);
    if (inc === undefined) {
      deps.journal(t('start.noIncident', { id: incidentId }), 'lose'); // аудит PR #561
      return;
    }
    start(
      (party, opts) => {
        const m = createIncidentMission(party.geo, party.campaign.incidents, incidentId, {
          ...opts,
          robot,
          threat: party.campaign.threat,
          preset: party.campaign.preset,
          ngEnemies: bonusEnemies(party), // п33.2: щабель НГ+; п33.3: «Тримати місто»
        });
        m.briefing.reward = reward;
        startIncident(party.campaign.incidents, party.geo.log, incidentId, party.geo.minute);
        return m;
      },
      t('start.incident', { region: regionName(inc.region), word: t(`incidentWord.${INCIDENT_SLUG[inc.type]}`) }),
      true,
      robot
    );
  }

  function start(make: (party: Party, opts: CampaignBattleOptions) => Mission, line: string, picked = true, robot = false): void {
    if (ui.mission) return;
    deps.anim.cancel(); // П6.8: новий бій — без залишків черги попереднього
    deps.cancelGeoAnim(); // П6.9: геосцену сховано — пульс радара скидаємо
    const party = deps.getParty();
    try {
      // п22.4: 3–5 за протоколами; п58.2 (ADR-0307 п. 2, 6): загін, обраний гравцем у «Спорядженні», —
      // і пам'ять вибору перезаписується фактичним загоном (вибулі в ній — замінені). Штурм бази вікна не має —
      // загін типовий (missionSquad), пам'ять вибору не чіпає
      const size = squadSize(party.research);
      const squad = picked ? chosenSquad(party.roster, size) : missionSquad(party.roster, size);
      if (picked && party.roster.pick !== undefined) party.roster.pick = squad.map((s) => s.id);
      // П11.4 (ADR-0058): гель/граната при солдатах — у стан бою.
      // п16.4 (ADR-0147): ролі загону — копія з ростеру (без ролей — бій байт-у-байт як до п16.3)
      const roles = deployRoles(party.roster, squad);
      const items = deployConsumables(party.workshop, squad);
      const doctrine = deployDoctrine(party.campaign, squad, roles, items); // п30.3 (ADR-0248): доктрина загону
      ui.mission = make(party, { squad, items, ...(roles !== null ? { roles } : {}), ...(doctrine ? { doctrine } : {}) });
      if (robot) takeRobot(party.workshop); // після створення місії: її відмова складу не чіпає
    } catch (e) {
      deps.journal('✗ ' + errorText(e), 'lose');
      return;
    }
    const all = party.roster.careers;
    squadCareers.set(ui.mission, Object.fromEntries(Object.keys(all).map((id) => [id, { ...all[id] }])));
    facing.clear(); // П14.3: новий бій — напрямки погляду з нуля (дефолти кадрів)
    watched.clear();
    shotFrom.clear();
    aims.clear();
    crouching.clear();
    clearHolds(); // Т.432
    dropPlate(); // Т.33
    ui.battleResult = null;
    ui.selectedId = null;
    ui.fireMode = null;
    ui.itemMode = null; // П11.6
    ui.tacticsOpen = false; // п29.10: картка «Тактика»
    ui.hoverPath = null;
    ui.tapCell = null;
    ui.aimCell = null; // П6.14
    ui.view = FULL_VIEW; // п24.3 (ADR-0202): новий бій — «усе поле»
    ui.limits = undefined; // ADR-0346: на весь екран — початок посередині загону
    ui.heldTurn = undefined;
    ui.follow = null; // п41.5
    deps.resetBattleLog();
    // п52.2 (ADR-0293): рядки висадки — у плитці бою журналу
    const bl = deps.journalBattleLine ?? ((text: string, cls?: string) => deps.journal(text, cls, 'battle'));
    bl(line, '');
    for (const b of broodLines(ui.mission.state.units)) bl(b, ''); // п22.6 (ADR-0188)
    for (const b of briefingLines(ui.mission)) bl(b, ''); // п26.5 (ADR-0217)
    binfo(t('binfo.yourTurn'), true);
    deps.renderAll();
  }

  // Перевірка завершення після кожної дії; true — бій скінчився.
  function checkOutcome(alienTurn = false): boolean {
    const mission = ui.mission;
    if (!mission) return true;
    const outcome = missionOutcome(mission.state);
    if (outcome !== 'триває') {
      finish(outcome, alienTurn);
      return true;
    }
    return false;
  }

  // eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
  function finish(outcome: BattleOutcome, alienTurn = false): void {
    const mission = ui.mission;
    if (!mission) return;
    ui.battleResult = outcome;
    // Т.432 (фідбек власника 10.12.2026): черга анімацій останньої дії ще грає — вікно результату після неї; хід
    // демонів, що вирішив бій, до того — під смугою «ХІД ДЕМОНІВ» (пропуск — клік, пробіл, Esc, як у Т.117)
    const defer = deps.hasRaf() && animBusy();
    if (defer && (alienTurn || plate?.acting === true)) {
      if (plateTimer !== null) clearTimeout(plateTimer);
      plateTimer = null;
      plate = { acting: true, skip: null, summary: null };
    } else dropPlate(); // Т.33: бій скінчився — замість плашки ходу картка результату
    const party = deps.getParty();
    // п43.3: кар'єри — до наслідків бою (кар'єра загиблого зникає з ростеру разом із ним); ADR-0358 п. 14: і вбивства до бою
    const careers = new Map(Object.entries(party.roster.careers));
    const killsBefore = new Map([...careers].map(([id, c]) => [id, c.killsCounted]));
    const aftermath = applyMissionResult(party.roster, mission.state, healPct(party.base), rangeXp(party.base));
    // п22.3 (ADR-0185): гілки «Сержанта» і «Ветерана» обирає гравець у вікні після бою (promptRole у main.ts)
    // Т.28 (ADR-0091): броня й око загиблих повертаються на склад, витратники зникають.
    removeLostEquipment(party.workshop, aftermath.lost);
    // П11.4 (ADR-0058): витратники уцілілих — використані зникають, невикористані лишаються.
    settleConsumables(party.workshop, aftermath.survivors, mission.state.items);
    const robotFate = settleRobot(party.workshop, mission.state, outcome); // ADR-0381 п. 25, 31
    // п18.4 (ADR-0156): штурм і брама — свої наслідки (зонда немає; штурм без евакуації)
    const op = mission.briefing.op;
    const incident = mission.briefing.incident; // п23.6 (ADR-0197): місія інциденту — свої наслідки
    if (op === 'штурм') completeAssault(party, outcome === 'перемога' ? 'перемога' : 'поразка');
    else if (op === 'брама') completeGate(party, outcome);
    else if (op === 'печать')
      completeSeal(party, mission.briefing.region as RegionId, outcome); // п27.4 (ADR-0223)
    else if (op === 'серце') completeHeart(party, outcome);
    else if (op === 'вилазка')
      completeSortie(party, outcome, sortieTurns(mission.state)); // п30.7: ходи — для ліміту
    else if (op === 'джерело')
      completeFinale(party, outcome, sortieTurns(mission.state)); // п30.8
    else if (op === 'обряд')
      completeRite(party, outcome); // п36.7 (ADR-0270 п. 3)
    else if (op === 'ритуал')
      completeBetrayalFinale(party, outcome); // п36.7 (ADR-0270 п. 6)
    else if (op === 'штурм району')
      completeStorm(party, outcome); // п40.3 (ADR-0277 п. 3)
    else if (op === 'остання оборона')
      completeLastStand(party, outcome); // п40.3 (ADR-0277 п. 6)
    else if (incident !== undefined)
      completeIncident(
        party.campaign.incidents,
        party.geo.log,
        mission.briefing.probeId,
        outcome,
        party.geo.minute,
        mission.briefing.reward
      );
    else completeMission(party.geo, mission.briefing.probeId, outcome);
    // п30.4 (ADR-0249): нагорода «трофеї» — трофеї бою інциденту ×2
    const trophyX = incident !== undefined ? rewardTrophyMult(mission.briefing.reward) : 1;
    awardTrophies(party.research, mission.state, outcome, trophyMult(party.campaign) * trophyX); // п18.2 (ADR-0153 п. 9): трофеї лише за перемогу; показ — п18.5
    // п52.2 (ADR-0293): поранені — бюстами плитки бою журналу (рядок — прихованим текстом плитки)
    const woundedLines = aftermath.wounded.map((s) =>
      t(isFeminineName(s.name) ? 'res.woundedF' : 'res.woundedM', {
        name: soldierNameText(s.name),
        time: ticksText(party.roster.hospital[s.id]),
      })
    );
    // Т.33: картка результату під банером — хід, демони, премія, поранені й загиблі поіменно
    const aliens = battleDemons(mission.state);
    const won = outcome === 'перемога' && op === undefined && (incident === undefined || rewardPremium(mission.briefing.reward));
    // ADR-0358 п. 14–15: хто був у загоні, у порядку висадки (турель, цивільний, генератор — поза ростером)
    const fighters = deployOrder(mission).flatMap((id) => {
      const li = aftermath.lost.findIndex((u) => u.id === id);
      const s = li >= 0 ? aftermath.lost[li] : aftermath.survivors.find((u) => u.id === id);
      if (s === undefined) return [];
      const ticks = li < 0 && aftermath.wounded.includes(s) ? (party.roster.hospital[id] ?? null) : null;
      const career = careers.get(id);
      const callsign = callsignText(career?.callsign ?? s.name);
      const title =
        li >= 0
          ? lossLineText(aftermath.losses[li])
          : ticks !== null
            ? '✚ ' + t('res.hospital', { name: soldierNameText(s.name), time: ticksText(ticks) })
            : t('res.bustTitle', { name: soldierNameText(s.name), callsign });
      return [{ id, name: s.name, career, callsign, kills: s.kills - (killsBefore.get(id) ?? 0), ticks, dead: li >= 0, title }];
    });
    const best = bestFighter(fighters);
    let bustNo = 0;
    const card = resultCardHtml(
      {
        // п29.4 (аудит PR #613): «Оборона», виграна за часом, — 9-й хід загону не зіграно;
        // п32.2 (ADR-0263, рішення власника, правило 3 «Б»): хід, у якому бій скінчився (sortieTurns), а не наступний
        // п40.3: «Остання оборона», виграна за часом, — так само
        turns: heldTurns(mission.state),
        killed: aliens.filter((u) => !u.alive).length,
        aliens: aliens.length,
        bonus: !won
          ? null
          : incident !== undefined
            ? incidentBonus(party.campaign.preset)
            : missionBonus(mission.briefing.kind, party.campaign.preset),
        wounded: aftermath.wounded.map((s) =>
          t('res.hospital', { name: soldierNameText(s.name), time: ticksText(party.roster.hospital[s.id]) })
        ),
        lost: aftermath.losses.map((l) => lossLineText(l).replace(/^✝ /, '')), // п16.4: «✝ » додає сама картка
        // п43.3 (ADR-0282): бюсти загону в порядку висадки (як смуга загону); підказка — рядок картки Т.33
        squad: fighters.filter((f) => f !== best),
        robot: robotFate && { fate: robotFate, icon: robotIconHtml(22) },
        bark: deps.resultBark?.(mission.state, outcome) ?? null, // п61.3 (ADR-0318 п. 7)
      },
      (id) => portraitHtml(id, RESULT_BUST, 'rb' + bustNo++ + '-'),
      best === null ? '' : bestHtml(best)
    );
    // п52.2 (ADR-0293): плитка бою в журналі — назва й результат, ходи, демони ✝, влучання, премія, бюсти
    deps.drainBattle(); // останні події бою — у плитку до її закриття
    const region = mission.briefing.region;
    const what =
      op !== undefined
        ? t(`opWord.${OP_SLUG[op]}`)
        : incident !== undefined
          ? t(`incidentWord.${INCIDENT_SLUG[incident]}`)
          : probeKindText(mission.briefing.kind);
    const promoted = new Set(aftermath.promoted.map((s) => s.id));
    let jBust = 0;
    if (deps.journalBattleEnd === undefined)
      for (const l of woundedLines) deps.journal(l, '', 'battle'); // без плитки — рядками, як до п52.2
    else
      deps.journalBattleEnd({
        title:
          what.charAt(0).toUpperCase() +
          what.slice(1) +
          (region !== undefined && op !== 'штурм' && op !== 'брама' ? t('res.tileIn', { region: regionIn(region) }) : '') +
          ' — ' +
          (outcome === 'перемога' ? t('res.cleared') : outcome === 'евакуйовано' ? t('res.evacuated') : t('res.lost')),
        cls: outcome === 'перемога' ? 'win' : outcome === 'евакуйовано' ? '' : 'lose',
        turns: heldTurns(mission.state),
        killed: aliens.filter((u) => !u.alive).length,
        aliens: aliens.length,
        bonus: !won
          ? null
          : incident !== undefined
            ? incidentBonus(party.campaign.preset)
            : missionBonus(mission.briefing.kind, party.campaign.preset),
        squad: deployOrder(mission).flatMap((id) => {
          const dead = aftermath.lost.find((u) => u.id === id);
          const s = dead ?? aftermath.survivors.find((u) => u.id === id);
          if (s === undefined) return [];
          const ticks = dead === undefined && aftermath.wounded.includes(s) ? (party.roster.hospital[id] ?? null) : null;
          return [
            {
              name: s.name,
              face: portraitHtml(id, JOURNAL_BUST, 'jb' + jBust++ + '-'),
              ticks,
              dead: dead !== undefined,
              promoted: promoted.has(id),
            },
          ];
        }),
        lines: woundedLines,
        absorbResult: op === undefined && incident === undefined,
      });
    // п16.4 (ADR-0147 п. 7, 14; EARS 7): рядок втрати зі статистикою — у журнал і в картку результату.
    // Журнал історії після завантаження не відтворює (adoptParty у main.ts) — подія ядра для нього не потрібна.
    // п52.2: рядки втрат і підвищень — окремими записами над плиткою бою
    const escaped = courierEscapeLine(mission.state); // п51.3 (ADR-0291): кур'єр утік — причина поразки рядком
    if (escaped !== null) deps.journal(escaped, 'lose', 'battle');
    for (const l of aftermath.losses) deps.journal(lossLineText(l), 'lose', 'battle');
    if (robotFate === 'lost') deps.journal(t('res.robot.lost'), 'lose', 'battle');
    // п16.4 (рішення власника «А»): рядок підвищення для кожного нового звання
    for (const s of aftermath.promoted) {
      const c = careerOf(party.roster, s.id);
      if (c)
        deps.journal(
          t('res.promoted', { callsign: callsignText(c.callsign), rank: lowerNoun(rankText(rankOf(c.xp))) }),
          'win',
          'battle',
          portraitHtml(s.id, JOURNAL_BUST, 'jp' + s.id + '-') // п52.2 (ADR-0293): бюст підвищеного
        );
    }
    let banner: string;
    if (op !== undefined) {
      // п18.4 (рішення власника «А. Мінімум»): підсумок штурму чи брами — у журналі геоцени
      // (рядки geoEventText); перемога в брамі відкриває чинний екран перемоги.
      banner = campaignBanner(op, outcome, party.campaign);
    } else if (incident !== undefined) {
      // п23.6 (ADR-0197): перемога — премія за інцидент (ADR-0195 п. 9); довіру району змінює campaignTick
      if (outcome === 'перемога' && rewardPremium(mission.briefing.reward)) creditIncidentBonus(party.econ, party.campaign.preset);
      banner = incidentBanner(incident, outcome);
    } else if (outcome === 'перемога') {
      // П4.5 (ADR-0021): премія за перемогу за тип НЛО; надходження — у журнал
      creditMissionBonus(party.econ, mission.briefing.kind, party.campaign.preset);
      const woundedNote = aftermath.wounded.length > 0 ? t('res.probe.wounded', { n: aftermath.wounded.length }) : '';
      banner = t('res.probe.win', { n: aftermath.survivors.length, wounded: woundedNote });
    } else if (outcome === 'евакуйовано') {
      // П15.2 (ADR-0075): без премії (гілка перемоги вище), НЛО лишається активним
      banner = t('res.probe.evac');
    } else banner = t('res.probe.lose');
    // п43.3 (Т.428, ADR-0282, варіант А): вікно результату над полем — заголовок, плитки, бюсти, кнопка
    el('bresult').innerHTML =
      resultBannerHtml(outcome === 'перемога', banner) + card + '<button id="btn-close">' + t('res.back') + '</button>';
    if (best !== null) watchBigPortrait(el('bresult'), best.id, PROMO_FACE);
    resultPlace = '';
    placeResult();
    const fallen = fighters.filter((f) => f.dead).map((f): Fallen => ({ ...f, line: f.title.replace(/^✝ /, '') }));
    (document.getElementById('btn-close') as HTMLButtonElement).onclick = (ev) => {
      deps.onReturn?.(fallen, ev);
      close();
    };
    if (defer) {
      resultPending = true;
      el('bresult').classList.add('r-wait');
      if (plate !== null) plate.skip = skipAlienTurn; // підпис «Клік / пробіл / Esc — пропустити» на смузі
      waitResult();
    }
    if (!defer) binfo(t('binfo.done')); // відкладене вікно — рядок разом із ним (revealResult)
    deps.afterFinish?.();
    deps.renderAll();
  }

  return {
    playerTurnActive,
    animating,
    selectedUnit,
    visibleCells,
    displayedAlienAt, // П14.4: клік по демону за відображуваною позицією
    renderBattle,
    previewShield: () => shield,
    binfo,
    launch,
    launchAssault,
    launchGate,
    launchIncident,
    launchSeal,
    launchHeart,
    launchSortie,
    launchFinale,
    launchRite,
    launchRitual,
    launchStorm,
    launchLastStand,
    close,
    finish,
    checkOutcome,
    resultPending: () => resultPending,
    sightsFrom,
    cellSeen,
    unitSeen,
    enqueueAnims: enqueueBattleAnims,
    alienTurnDone,
    dismissTurnPlate,
    skipAlienTurn,
    autoAlienTurn,
    autoStopped,
  };
}
