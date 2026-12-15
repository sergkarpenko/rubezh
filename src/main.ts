// src/main.ts
// Превью «Рубіж» — точка входу шару відображення (ADR-0010: ванільний TS +
// Canvas 2D; ADR-0001: браузер; ADR-0007: мінімалістична графіка).
// пR.2 (ADR-0037): тут лише init, partyTick, renderAll і зв'язування модулів
// src/ui/* (auto-battle, save-panel, journal, panels, battle, input) з чистим ядром
// src/core (ADR-0002) та анімаційним рушієм render.ts (ADR-0029). Історія
// ітерацій — docs/workflow.md. DOM-ініціалізація — лише у браузері
// (typeof document): node-середовище (vitest) імпортує модуль без побічних ефектів.

import { baseTick, hireCutPct, sensorRadar } from './core/base';
import { tabStop } from './ui/tab-stop';
import { advanceTime, geoClock, geoDay } from './core/geo';
import { SCENARIOS, scenarioParty, type ScenarioId } from './core/scenarios';
import { chooseBranch, chooseRole, hireSoldier, hospitalTick, isBankrupt, readySoldiers, careerOf } from './core/squad';
import { completeAssault } from './core/assault';
import { awaitingBranch, awaitingRole, type CareerBranch, type SoldierRole } from './core/career';
import { branchDialogHtml, roleDialogHtml } from './ui/roles';
import { economyTick } from './core/economy';
import { totalTrust } from './core/regions';
// П11.2 (ADR-0058): тік науки — після дотації того ж дня; без вчених — no-op.
import { radarRange, researchTick } from './core/research';
// П11.3 (ADR-0058): тік цеху — разом із тіком геосцени; без замовлень — no-op.
import { workshopTick } from './core/workshop';
import { fighterInBattle, hangarSensors, interceptTick, repairTick, type InterceptEvent } from './core/intercept';
// П13.3 (ADR-0067): драйвер авто-бою — модуль src/ui/auto-battle.ts
// (переробка демо-драйвера пR.2: «Авто»/«Стоп», політика ядра party-bot).
import { AutoBattleDriver } from './ui/auto-battle';
import { el } from './ui/dom';
import { createSavePanel } from './ui/save-panel';
// П9.1 (Фаза 9): екран «Як грати» — модуль src/ui/help.ts (перший візит + кнопка «?»).
import { createHelp } from './ui/help';
import { createJournal, type LogFilter } from './ui/journal';
import { portraitHtml } from './ui/portrait';
import { enemyFaceStyle } from './ui/enemy-menu';
import { createLogBadge, type LogBadge } from './ui/log-badge';
// П11.7 (ADR-0059): звуковий шар — WebAudio синтезом кодом, модуль src/ui/audio.ts.
import { createBattleVoice, createSound, unitLookup } from './ui/audio';
import { createMusic, musicScene, musicVariant } from './ui/music';
import { battleBed, createDistrictSound } from './ui/district-sound';
// П14.8 (ADR-0073): ambient-шар — модуль src/ui/ambient.ts.
import { createAmbient } from './ui/ambient';
// пR.2 (ADR-0037): панелі стану і топбара — модуль src/ui/panels.ts; масштаб сітки — src/ui/grid.ts.
import { canEnterSecondGoal, enterSecondGoal } from './core/second-goal';
import { canEnterThirdGoal, canHoldCity, enterHoldCity, enterThirdGoal } from './core/third-goal';
import { canEnterBetrayal, enterBetrayal } from './core/betrayal';
import { canEnterSiege, enterSiege } from './core/siege';
import { canStartNewGamePlus, createNewGamePlus } from './core/new-game-plus';
import { victoryScore } from './ui/campaign-panel';
import { createPanels, gateCell, inAirCombat, readyToIssue } from './ui/panels';
import { BCELL, GCELL } from './ui/grid';
// Т.43: зупинки кнопок часу («До події», «+1 доба») — модуль src/ui/time-control.ts.
import { geoHotkey, isLogHotkey, isSpaceForEvent, runTime, type RunMode, type StopFacts } from './ui/time-control';
import { createStopBanner, type StopBanner } from './ui/stop-banner';
// Т.43: рядок «Наступний крок» (Т.80 — у заголовку «Геосцени») — модуль src/ui/next-step.ts.
import { nextStep, renderNextStep, showStepTarget, type StepTarget } from './ui/next-step';
import { initGoalStrip } from './ui/goal-strip';
// пR.2 (ADR-0037): бойовище і флоу бою — модуль src/ui/battle.ts.
import { createBattleUI, evacConfirmText, type BattleUIState } from './ui/battle';
import { createLoadout, type BriefTarget } from './ui/loadout';
// П13.2 (ADR-0066): вертикальний тулбар бойових дій збоку — модуль src/ui/toolbar.ts.
import { createToolbar } from './ui/toolbar';
import { cellFromPoint, createInput } from './ui/input';
import { closeRegionCard, initRegionCard, openRegionCard, regionAtPoint } from './ui/region-card';
import { closeMapMenu, initMapMenu, objectAtPoint, openMapMenu, renderMapMenu } from './ui/map-menu';
import { FULL_VIEW, attachFieldZoom, cellAt } from './ui/field-zoom';
// П6.7 (ADR-0029): векторні спрайти — чисті функції малювання шару відображення.
// П6.8 (ADR-0029): анімаційний рушій — черга + rAF лише під час активних анімацій.
// пR.3 (ADR-0038): рушій і фабрики анімацій — чиста логіка src/core/render-core.ts;
// фабрика offscreen-канвасів — реєструється в шарі відображення (src/render.ts).
import {
  initPixelSprites,
  initGeoIcons,
  initGeoMap,
  initGeoTower,
  initGeoLights,
  initDistrictFloors,
  initDistrictTiles,
  initBeyondTiles,
  initBaseTiles,
  initLowCover,
  initMissionObjects,
  initIncidentIcons,
  initMetroMap,
  initMetroTiles,
  initUnitAtlas,
  setCanvasTheme,
} from './render';
import {
  AnimEngine,
  ANIM_MAX_FRAME_STEP_MS,
  calmAnim,
  geoTrailPoints,
  makeGeoScanAnim,
  makeGeoTrailAnim,
  makeTracerAnim,
  quietFx,
  type Anim,
} from './core/render-core';
// П5.3 (ADR-0026): партія і слоти збереження — із чистого ядра save.ts.
// П12.2 (ADR-0065): serializeParty — ще й контрольна точка «незбережених
// змін» для підтвердження виходу (той самий детермінований стан, без дублів).
import { createParty, progressSnapshot, type Party } from './core/save';
import { hiddenFrom, seenEnemies } from './core/combat';
import { advisorFacts } from './ui/advisor';
import { createTutorial, tutorialComplete, type TutorialFacts } from './ui/tutorial';
import { allowancePct, campaignTick, ngTier, salaryPct, type DifficultyPreset } from './core/campaign';
import { chooseStory, dismissStory, storyTick } from './core/story';
import { createStoryCard } from './ui/story-card';
// П12.2 (ADR-0065): каркас екранів і навігації — модуль src/ui/screens.ts;
// тут — лише зв'язування з партією, панеллю збереження і «Як грати».
import { createScreens, type Screens } from './ui/screens';
import { createSettings } from './ui/settings';
import { createGeoTabs, type GeoTabs } from './ui/geo-tabs';
import { createBaseView, type BaseView } from './ui/base-view';
import { initPanelFrame, setPanelFrameTheme } from './ui/panel-frame';
import { createTheme } from './ui/theme';
import { decorateIcons, decorateTabButtons } from './ui/tab-icons';
import { keepBattleInView } from './ui/battle-view';

// пR.2 (ADR-0037): масштаб сітки (GCELL/BCELL) — спільний модуль src/ui/grid.ts.

// П6.12 (ADR-0031): піксель-арт спрайти — фабрика offscreen-канвасів для
// render.ts. Реєструється ДО першого рендера (нижче newParty(42) малює
// геосцену — TDZ/порядок оголошень, урок у docs/workflow.md).
initPixelSprites((w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
});

// П14.2 (ADR-0072): атлас спрайтів юнітів бою — ліниве завантаження (Image +
// onload → прапорець завантаженості в render.ts). До завантаження і при
// недоступності ассета (headless/офлайн) юніти малюються матрицями ADR-0031 —
// обов'язковий фолбек, тести від ассета не залежать; без rAF-анімацій
// (idle → 0 перерисовок, ADR-0029): наступний природний рендер підхопить атлас.
initUnitAtlas((url, onLoad) => {
  const probe = new Image();
  probe.onload = () => {
    onLoad(probe);
  };
  probe.src = url;
});

// Позафазна лінія «візуальні порівняння» (кандидат «Мегаполіс», крок 2,
// ADR-0072): терен бою — цілісна картина підлоги + згенеровані стіна і
// декори — той самий патерн лінивого завантаження (два джерела: фон
// metro-bg.webp і атлас metro-tiles.png); фолбек при !loaded — чинні
// два тони terrainShade (тести від ассета не залежать, сейви не
// зачіпаються — ADR-0026).
initMetroMap((url, onLoad) => {
  const probe = new Image();
  probe.onload = () => {
    onLoad(probe);
  };
  probe.src = url;
});
initMetroTiles((url, onLoad) => {
  const probe = new Image();
  probe.onload = () => {
    onLoad(probe);
  };
  probe.src = url;
});
// п29.6 (ADR-0240): фігури місій (генератор, вузол щита, лігво, техномант) — той самий патерн; без них — кодом.
initMissionObjects((url, onLoad) => {
  const probe = new Image();
  probe.onload = () => {
    onLoad(probe);
  };
  probe.src = url;
});
// п20.5 (ADR-0169): тайли низьких перешкод — той самий патерн; без них — ящик кодом (п20.2).
initLowCover((url, onLoad) => {
  const probe = new Image();
  probe.onload = () => {
    onLoad(probe);
  };
  probe.src = url;
});
// п23.7 (ADR-0198): тайли й підлоги районів — той самий патерн; без них — як до п23.7.
const loadImage = (url: string, onLoad: (img: CanvasImageSource) => void): void => {
  const probe = new Image();
  probe.onload = () => {
    onLoad(probe);
  };
  probe.src = url;
};
initDistrictTiles(loadImage);
initDistrictFloors(loadImage);
initBeyondTiles(loadImage); // п30.9 (ADR-0254): тайли й підлога «того боку»
initIncidentIcons(loadImage); // п31.5 (Т.330): значки інцидентів на мапі з аркуша Gemini; без них — кодом
initBaseTiles(loadImage); // п27.7 (ADR-0226): тайли й підлога штурму бази

// Позафазна лінія «візуальні порівняння» (з п19.5 — картина «Живі береги», ADR-0163; з п21.2 —
// картина мегаполіса, ADR-0176): фон геосцени — цілісна картина geo-map.webp та спрайт бази-радара (фолбек значка вузла) —
// той самий патерн лінивого завантаження; фолбек — розклад GEO_LAYOUT
// двома тонами (тести від ассета не залежать, сейви не зачіпаються — ADR-0026).
initGeoMap((url, onLoad) => {
  const probe = new Image();
  probe.onload = () => {
    onLoad(probe);
  };
  probe.src = url;
});
// п42.5 (Т.421, ADR-0281): кадри вогнів нічного міста — той самий патерн лінивого завантаження
initGeoLights((url, onLoad) => {
  const probe = new Image();
  probe.onload = () => {
    onLoad(probe);
  };
  probe.src = url;
});
initGeoTower((url, onLoad) => {
  const probe = new Image();
  probe.onload = () => {
    onLoad(probe);
  };
  probe.src = url;
});
// п19.5 (ADR-0163): аркуш значків геосцени — той самий патерн; без нього — значки кодом.
initGeoIcons((url, onLoad) => {
  const probe = new Image();
  probe.onload = () => {
    onLoad(probe);
  };
  probe.src = url;
});

// П14.6 (ADR-0072): рамка панелей 9-slice (assets/panel-frame.webp) — ліниве
// завантаження, той самий патерн; фолбек при !loaded — чинна кодова рамка
// (CSS у index.html застосовує border-image лише під класом .panel-frame;
// тести від ассета не залежать, сейви не зачіпаються — ADR-0026).
// п28.4 (ADR-0231): тема кольору — до рамки панелей, щоб вантажилась одразу рамка обраної теми
// п31.2 (ADR-0261 п. 2): і палітра канви теми — поле бою й мапа малюються в кольорах обраної теми
const theme = createTheme({
  onApply: (id) => {
    setPanelFrameTheme(id);
    setCanvasTheme(id);
  },
});
initPanelFrame((url, onLoad) => {
  const probe = new Image();
  probe.onload = () => {
    onLoad();
  };
  probe.src = url;
});

// П11.7 (ADR-0059): звуковий шар — суто відображення: не чіпає стан і
// траєкторії; події бою/геосцени подає drain-контур журналу, точкові
// виклики — кліки UI. Створюється ДО журналу: хуки звуку йдуть у його deps.
const sound = createSound();
// п27.5 (ADR-0220 п. 14, ADR-0224): музика «темний синтвейв» на тому самому контексті — тема за сценою (стартовий
// екран, геосцена, бій), старт — після першого жесту, пауза — прихована вкладка, вимкнений «Звук» чи «Музика».
// Сцену читає лише замиканням (на межі такту), стан гри не чіпає (ADR-0003)
const music = createMusic({
  context: () => sound.context(),
  scene: () => musicScene(!el('start-screen').classList.contains('hidden'), party !== null, ui.mission !== null),
  // п28.5 (ADR-0232): тема сцени — геосцена за годиною гри (удень «Ранок над затокою»), бій — за сідом місії
  variant: (s) => musicVariant(s, party ? party.geo.minute : null, ui.mission),
  audible: () => sound.enabled() && typeof document !== 'undefined' && document.visibilityState === 'visible',
  every: (cb, ms) => setInterval(cb, ms),
  cancel: (h) => clearInterval(h as ReturnType<typeof setInterval>),
});
// п27.6 (ADR-0220 п. 16, ADR-0225): тихий фон району в бою на мапі району (штурм бази й Брама — без фону); тумблер —
// рішення власника п27.6; звіряється з кожною перемальовкою (`renderAll`) і жестом
const districtSound = createDistrictSound({
  context: () => sound.context(),
  bed: () => battleBed(!el('start-screen').classList.contains('hidden'), ui.mission),
  audible: () => sound.enabled() && typeof document !== 'undefined' && document.visibilityState === 'visible',
});

// П14.8 (ADR-0073): ambient-шар — обмежені «живі» ефекти відображення
// (пульс стін бою, розгортка радара, мерехтіння вогнів міст, підсвічування
// поранених) з гейтами: тумблер «Анімація» (rubezh.settings.ambient поза
// сейвом, патерн звуку ADR-0059), видимість документа, typeof-rAF (jsdom —
// 0 кадрів, прецедент П6.16), тротлер ≤ 10 fps. Репейнт — активна сцена
// (бій або геосцена); ambient-цикл на стартовому екрані не малює (його анімація — лише CSS, ADR-0116). Створюється
// ДО модулів бою/панелей (deps-об'єкти беруть його за значенням — TDZ),
// сам читає стан лише через ліниві замикання.
// Т.143 (ADR-0124): системне «менше руху» — гейт ambient-циклу, як вимкнений тумблер
const reducedMotionQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const ambient = createAmbient({
  hasRaf: () => hasRaf,
  reducedMotion: () => reducedMotionQuery?.matches ?? false,
  schedule: (cb) => requestAnimationFrame(cb),
  cancel: (h) => cancelAnimationFrame(h as number),
  now: () => performance.now(),
  visible: () => (typeof document === 'undefined' ? false : document.visibilityState === 'visible'),
  active: () => partyOnScreen,
  // вада «стрибок демона»: поки грає черга анімацій сцени, кадр малює її рушій — ambient не дублює перемальовку
  repaint: () => {
    if (ui.mission !== null ? anim.busy : geoAnim.busy) return;
    repaintScene();
  },
});
// Т.144 (ADR-0125, рішення власника «А. Спокійно»): за «менше руху» подієві анімації бою і геосцени
// стають спокійними копіями (без руху, тривалість ≈ ½); медіазапит читається на кожній постановці в чергу
// п43.4 (ADR-0282): вимкнений тумблер «Анімація» — нові ефекти (поява, підсвічування силуета) без руху (`quietFx`)
function motion(anims: readonly Anim[]): Anim[] {
  if (reducedMotionQuery?.matches === true) return anims.map(calmAnim);
  return ambient.enabled() ? [...anims] : anims.map(quietFx);
}
// Перемальовка активної сцени — кадр ambient-циклу і зміна «менше руху» (Т.143, ADR-0124)
function repaintScene(): void {
  if (party === null) return; // партії немає — 0 перерисовок (стартовий екран П12.2)
  if (!el('start-screen').classList.contains('hidden')) return; // П14.7: ambient-цикл стартовий екран не малює (анімація стартового — CSS, ADR-0116)
  if (ui.mission !== null) battle.renderBattle();
  else panels.renderGeo();
}

// Порядок оголошень важливий (TDZ — див. docs/workflow.md): усі змінні стану,
// які newParty() чи обробники пишуть, оголошуються ДО першого виклику newParty().
// пR.2 (ADR-0037): журнал подій (категорії і фільтри-вкладки — ADR-0027,
// EventText-перетворювачі, seen-трекінг подій) — модуль src/ui/journal.ts;
// тут — лише зв'язування зі станом застосунку (party/mission) і анімаціями
// перехоплення (П7.5). Створюється ДО newParty(42): adoptParty звідти
// використовує journal.adopt (урок TDZ — див. docs/workflow.md).
let faceNo = 0; // п52.2: префікси clipPath бюстів журналу — унікальні
const journalUI = createJournal({
  geoLog: () => activeParty().geo.log,
  econLog: () => activeParty().econ.log,
  battleLog: () => (ui.mission ? ui.mission.state.log : null),
  researchLog: () => activeParty().research.log, // П11.6: події науки → журнал («База»)
  workshopLog: () => activeParty().workshop.log, // П11.6: події цеху → журнал («База»)
  unitName,
  isMelee: (id) => ui.mission?.state.units.find((x) => x.id === id)?.kind === 'hound', // п17.5: «(кігті)»
  cellSeen: (p) => battle.visibleCells().has(p.x + ',' + p.y), // п26.5: поява з розриву в тумані — без імені
  // п29.3 (аудит PR #612): юніт у тумані чи невидимий привид — без імені в рядках чар і гранати
  unitSeen: (id) => {
    const st = ui.mission?.state;
    const u = st?.units.find((x) => x.id === id);
    if (st === undefined || u === undefined) return true;
    return u.side === 'player' || (battle.visibleCells().has(u.pos.x + ',' + u.pos.y) && !hiddenFrom(st, u, 'player'));
  },
  onGeoEvent: (e) => {
    if (hasRaf) geoAnim.push(...motion(interceptAnims(e as InterceptEvent)));
  },
  // П11.7 (ADR-0059): звуки подій бою і геосцени — через drain-контур журналу.
  // п27.6 (ADR-0225): звук пострілу — за стрільцем (тип ворога, турель, зброя)
  // #816: звук події — у мить старту її кадру (createBattleVoice): журнал озвучує лише події без кадру
  onBattleSound: (e) => voice.drained(e),
  onResearchSound: (e) => sound.researchEvent(e),
  onGeoSound: (e) => voice.geo(e), // #816: перемога чи поразка — після кадрів останньої дії
  party: () => activeParty(), // П9.2: прапорці підказок журналу — у Party (сейв-сумісні)
  // Т.72: оперативник — юніт гравця (side === 'player') у бою місії, де є хоча б одна клітинка висадки (evacZone)
  isEvacOperative: (id) => {
    const m = ui.mission;
    if (m === null || m.state.evacZone === undefined || m.state.evacZone.length === 0) return false;
    return m.state.units.some((u) => u.id === id && u.side === 'player' && u.objective !== true); // п29.4: не генератор
  },
  onAdd: () => logBadge?.sync(), // Т.268 (ADR-0219), п39.3: число нових на пункті «Журнал» і крапка «Меню» — одразу
  minute: () => party?.geo.minute ?? null, // п52.2 (аудит): стартовий екран без партії — запис без групи
  // п52.2 (ADR-0293): бюсти рядка пострілу — оперативник ростеру (portraitHtml), ворог — обличчя атласу; решта — рядок текстом
  unitFace: (id) => {
    const u = ui.mission?.state.units.find((x) => x.id === id);
    if (u === undefined || u.objective === true || id === 'anchor' || id === 'gen') return null;
    if (u.side === 'player') return careerOf(activeParty().roster, id) === undefined ? null : portraitHtml(id, 24, 'jf' + faceNo++ + '-');
    return '<span class="j-ef" style="' + enemyFaceStyle(u.kind ?? 'demon', u.name) + '"></span>';
  },
});
const journal = journalUI.add; // виклики journal(text, cls, cat) у шарі застосунку без змін

// Т.43: вікна поверх гри — поки хоч одне відкрите, пробіл час не рухає.
// Т.128 (ADR-0117): «Збереження» — вікно save-dialog з пункту «Меню» (було вкладкою «Система»)
const OVERLAY_IDS = [
  'help-screen',
  'game-menu',
  'settings-dialog',
  'save-dialog',
  'new-game-dialog',
  'scenario-dialog', // Т.218: «Сценарії для перевірки»
  'exit-confirm',
  'campaign-victory',
  'campaign-defeat', // п18.5 (ADR-0157): екран поразки
  'evac-confirm',
  'role-dialog', // п16.4 (ADR-0147): вікно вибору ролі — Esc і клік поза ним його не закривають
  'loadout-dialog', // п20.4 (ADR-0168): «Спорядження перед вильотом»
  'story-card', // п27.3 (ADR-0222): сюжетна картка — Esc і клік поза нею не закривають (вибір чи «Далі»)
];
// Т.73: одна перевірка «відкрите вікно» (той самий OVERLAY_IDS, що й в обробнику пробілу нижче)
function overlayOpen(): boolean {
  return OVERLAY_IDS.some((id) => !el(id).classList.contains('hidden'));
}
// Т.414 (ADR-0280): рядки плашки зупинки — ті самі, що журнал написав про події тіку зупинки; одужання (рядка журналу
// немає) — «У строю: ім'я «позивний»»
function stopLines(p: Party, stop: StopFacts): string[] {
  const out: string[] = [];
  for (const e of stop.sources) {
    const t = journalUI.lineOf(e);
    if (t !== undefined) out.push(t);
  }
  for (const id of stop.recovered) {
    const s = p.roster.soldiers.find((u) => u.id === id);
    const c = careerOf(p.roster, id);
    if (s !== undefined) out.push('У строю: ' + s.name + (c ? ' «' + c.callsign + '»' : ''));
  }
  return out;
}
// Т.414 (ADR-0280): журнал поза боєм — вікно поверх гри (клас ставить src/ui/log-badge.ts)
function logModalOpen(): boolean {
  return document.body.classList.contains('log-modal');
}
// Т.73: безпечна кнопка кожного вікна для Esc — у порядку, в якому Esc перебирає вікна (таблиця плану);
// екрана перемоги кампанії (campaign-victory) тут немає — Esc його не закриває
const OVERLAY_ESC_CLOSE: Record<string, string> = {
  'loadout-dialog': 'btn-deploy-cancel', // п20.4: Esc — «Скасувати», бій не починається
  'evac-confirm': 'btn-evac-no',
  'exit-confirm': 'btn-exit-no',
  'settings-dialog': 'settings-close',
  'save-dialog': 'btn-save-close',
  'help-screen': 'btn-help-close',
  'game-menu': 'btn-menu-close',
  'new-game-dialog': 'btn-new-game-cancel',
  'scenario-dialog': 'btn-scenario-cancel', // Т.218
};
// Т.75: елементи, на які Tab ставить фокус (пастка фокусу у вікні)
// Т.218: і `summary` («Додатково» в «Новій партії»)
const FOCUSABLE = 'button, input, select, textarea, a[href], summary, [tabindex]:not([tabindex="-1"])';
let gameOver = false; // банкрутство (ADR-0021): боєготових немає і грошей на найм немає; п18.3 — і поразка за загрозою
let fromScenario = false; // Т.361 (аудит PR #709): партія з «Сценаріїв» — слот «Авто» не пишеться
let partyOnScreen = false; // Т.58: партію показано (не стартовий екран) — лише тоді ambient-цикл стартує
let victoryDismissed = false; // П8.3a: endless — гравець закрив екран перемоги і продовжує гру
// П12.2 (ADR-0065): партія створюється лише вибором гравця на стартовому
// екрані — до того її немає (стартовий екран живе без стану партії).
let party: Party | null = null;
// Доступ до партії з closures шару відображення: усі виклики відбуваються
// лише в активній грі (стартовий екран панелі не рендерить); явний захист
// від розсинхрону — помилка українською, без тихих undefined.
function activeParty(): Party {
  if (party === null) throw new Error('Партію не створено — дії доступні лише в активній грі');
  return party;
}
// П12.2 (ADR-0026): контрольна серіалізація на момент останнього створення/
// збереження/завантаження; розбіжність = незбережені зміни (вихід — з
// підтвердженням, сейв лише вручну). Детермінований стан (ADR-0003).
let checkpoint: string | null = null;
function hasUnsavedChanges(): boolean {
  if (party === null || checkpoint === null) return false;
  // п24.5 (ADR-0204; кандидат 224 (б)): без ключів навчання — показ картки партію не «бруднить»
  return progressSnapshot(party) !== checkpoint;
}
// П12.2 (ADR-0065): каркас екранів — створюється лише у браузері (контент
// будує DOM); твердження про null страхують шари-зв'язки до ініціалізації.
let screens: Screens | null = null;
// Т.73: кнопка топбара («Меню»/«?»), що відкрила вікно; після закриття вікна фокус повертається на неї
let topbarOpener: HTMLButtonElement | null = null;
function focusTopbarOpener(): void {
  if (topbarOpener === null || overlayOpen() || screens?.current() !== 'гра') return;
  topbarOpener.focus();
}
// Смуга вкладок і значок журналу — посилання для renderAll; null до ініціалізації DOM (node-середовище тестів модулів).
// п28.2: вкладок статус-колонки «Загін · Вузол» немає (ADR-0229).
let geoTabs: GeoTabs | null = null; // п24.4 (ADR-0203): смуга вкладок геосцени на дотику
let stopBanner: StopBanner | null = null; // Т.414 (ADR-0280): плашка зупинки часу під шапкою
let logBadge: LogBadge | null = null; // Т.268 (ADR-0219), п28.2 (ADR-0229), п39.3: журнал поза боєм — з «Меню»
let baseView: BaseView | null = null; // п25.3 (ADR-0209): картина бази «Місто · База» і вкладка «Вузол»
let stepTarget: StepTarget | null = null; // Т.79: ціль рядка «Наступний крок» з останнього renderAll
// пR.2 (ADR-0037): стан бою — явний об'єкт замість модульних let (мітигація
// плану рефакторингу); ним спільно користуються модуль бою (src/ui/battle.ts)
// і обробники вводу (нижче). Порядок оголошень — TDZ, див. docs/workflow.md.
const ui: BattleUIState = {
  mission: null,
  battleResult: null,
  selectedId: null, // вибраний солдат
  fireMode: null, // «зведений» режим пострілу
  itemMode: null, // П11.6: «зведений» витратник — аптечка/граната
  hoverPath: null, // прев'ю шляху під курсором
  hoverAp: 0,
  tapCell: null, // ADR-0027 (П6.4): клітинка першого тапу — повторний тап у неї робить хід
  aimCell: null, // П6.14: клітинка цілі під наведенням/першим тапом у зведеному режимі
  menuId: null, // Т.131
  view: FULL_VIEW, // п24.3 (ADR-0202): «усе поле»
};

// пR.2 (ADR-0037): бойовище і флоу бою (П6.3–П6.16) — модуль src/ui/battle.ts;
// тут — зв'язування зі станом застосунку (party/ui), журналом (drain/reset)
// і анімаційними рушіями (через адаптер: closures нижче оголошені пізніше,
// викликаються лише у рантаймі).
const battle = createBattleUI(ui, {
  getParty: () => activeParty(),
  journal,
  journalBattleLine: (text, cls) => journalUI.battleLine(text, cls), // п52.2 (ADR-0293)
  journalBattleEnd: (s) => journalUI.endBattle(s), // п52.2 (ADR-0293)
  drainBattle: () => journalUI.drainBattle(),
  resetBattleLog: () => journalUI.resetBattle(),
  renderAll,
  anim: {
    active: () => anim.active(),
    get now() {
      return anim.now;
    },
    push: (a) => anim.push(...motion(a)),
    cancel: () => {
      anim.cancel();
      voice.idle(); // #816: пропуск — звук результату не губиться
    },
    queued: () => anim.queued(), // П14.4: хід ШІ відтворюється поверх фінального стану
  },
  hasRaf: () => hasRaf,
  stopAuto: () => autoBattle.stop(),
  autoBusy: () => autoBattle.busy, // П13.3: підпис плитки «Авто»/«Стоп»
  positionOn: () => autoBattle.positionOn(), // п26.3 (ADR-0215): підсвітка плитки «Позиція»
  cancelGeoAnim: () => geoAnim.cancel(),
  ambient, // П14.8: ефекти поверх кадру (гейти — в ambient-модулі)
  afterRender: () => tutorialObserve(), // п24.5 (ADR-0204): картки навчання бою — після кадру
  // п27.3 (аудит PR #591): перша перемога, втрата, звання, перемога над Брамою — у черзі одразу після бою, без тіку часу
  afterFinish: () => {
    if (party !== null) storyTick(party, party.story);
  },
  clock: () => performance.now(), // Т.432: тримання пози пострілу й пауза перед вікном результату — шкала міток rAF
});

// пR.2 (ADR-0037): ввід тактичного бою (клік/hover/клавіші, зведення режимів,
// дозор, кінець ходу) — модуль src/ui/input.ts; тут — лише зв'язування зі
// станом бою (ui), діями бою (battle) і драйвером авто-бою (П13.3).
// п26.3 (ADR-0215): плитка «Позиція» і клавіша P — режим «Авто» на цей бій; кадр оновлює підсвітку.
function togglePosition(): void {
  autoBattle.togglePosition();
  battle.renderBattle();
}

const input = createInput(ui, battle, {
  renderAll,
  autoBusy: () => autoBattle.busy,
  togglePosition, // п26.3 (ADR-0215): клавіша P — як плитка «Позиція»
  confirmLastEvac,
  overlayOpen, // Т.73: замість evacConfirmOpen (Т.71) — клавіші бою не діють під будь-яким вікном
});

// п24.5 (ADR-0204; ADR-0200 п. 15): навчання — картки за першими подіями партії (src/ui/tutorial.ts).
// Прапорці показу — у Party.hints (сейв v6), тумблер — localStorage; факти правил збирає tutorialObserve.
const tutorial = createTutorial({
  hints: () => party?.hints ?? null,
  overlayOpen,
  // #646: «Зонд» підсвічує «Операції» — журнал, розгорнутий значком на їхньому місці, згортається (як «Наступний крок»)
  reveal: (k) => {
    if (k === 'tut-geo' && !overlayOpen() && logBadge?.open() === true && logBadge.on()) logBadge.setOpen(false);
  },
});
// п27.3 (ADR-0222): сюжетна картка — голова черги ядра на геосцені після інших вікон; картка навчання ховається під нею
// (як під будь-яким вікном) і повертається після «Далі» — інакше час стояв би під карткою навчання (ADR-0222 п. 6)
const story = createStoryCard({
  getParty: () => (partyOnScreen ? party : null),
  onShow: () => sound.play('story'), // п27.6 (ADR-0225)
  // аудит PR #591: і під час повітряного бою (на геосцені — вікно погоні) картка чекає
  blocked: () => ui.mission !== null || overlayOpen() || (party !== null && inAirCombat(party)),
  dismiss: () => {
    if (party === null) return;
    // аудит PR #591: «Далі» без інших змін партію не «бруднить» (як показ картки навчання, 224 (б))
    const clean = !hasUnsavedChanges();
    dismissStory(party.story);
    if (clean) checkpoint = progressSnapshot(party);
    renderAll();
    focusTopbarOpener();
  },
  choose: (option) => {
    if (party === null) return;
    chooseStory(party, party.story, option);
    // ризик ADR-0221: загроза й довіра вибору — тим самим ходом (campaignTick ідемпотентний у межах хвилини)
    afterCampaign(party);
    renderAll();
    focusTopbarOpener();
  },
});
// п27.3: картка, що чекала під іншим вікном (збереження, налаштування, «Як грати»), — одразу, як вікно закрилось
// (закриття вікна не завжди кличе renderAll; sync без змін нічого не робить)
if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
  const watch = new MutationObserver(() => story.sync());
  for (const id of OVERLAY_IDS) {
    const node = document.getElementById(id);
    if (id !== 'story-card' && node !== null) watch.observe(node, { attributes: true, attributeFilter: ['class'] });
  }
}
const coarseQuery: MediaQueryList | null =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
let tutBattle: { state: object; seen: number } | null = null; // курсор подій бою для карток
let tutGeoSeen = 0; // курсор подій геосцени (погоня перехоплювача)
function tutorialSeen(p: Party): void {
  tutBattle = null;
  tutGeoSeen = p.geo.log.length;
}
function tutorialObserve(): void {
  const p = party;
  if (p === null || !partyOnScreen) return;
  const m = ui.mission;
  const st = m?.state;
  let events: TutorialFacts['battleEvents'] = [];
  if (st !== undefined) {
    if (tutBattle?.state !== st) tutBattle = { state: st, seen: 0 }; // новий бій — події з початку
    events = st.log.slice(tutBattle.seen);
    tutBattle.seen = st.log.length;
  }
  const geoNew = p.geo.log.slice(tutGeoSeen);
  tutGeoSeen = p.geo.log.length;
  // аудит PR #569: навчання вимкнено чи все показано — курсори зсунуто, решту фактів кадр за кадром не рахуємо
  if (!tutorial.enabled() || (tutorial.current() === null && tutorialComplete(p.hints, true))) {
    tutorial.observe(null);
    return;
  }
  const sel = st === undefined ? undefined : battle.selectedUnit();
  // «Кузня» у вікні — лише на геосцені: у бою кадр за кадром розкладку не читаємо; п25.4 — картка «Кузні» на картині
  const forge = m !== null || typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('#bv-card[data-room="forge"]');
  const fr = forge?.getBoundingClientRect();
  tutorial.observe({
    touch: coarseQuery?.matches === true,
    inBattle: m !== null && ui.battleResult === null,
    playerTurn: battle.playerTurnActive(),
    autoBusy: autoBattle.busy,
    selected: sel === undefined || sel.side !== 'player' ? null : { ap: sel.ap, overwatch: sel.overwatch },
    enemySeen: st !== undefined && seenEnemies(st, 'player').length > 0,
    coverPreview: battle.previewShield(),
    zoomed: ui.view.s > 1,
    playerIds: new Set(st?.units.filter((u) => u.side === 'player' && u.turret !== true && u.objective !== true).map((u) => u.id) ?? []),
    evacZone: (st?.evacZone?.length ?? 0) > 0,
    battleEvents: events,
    probeDetected: p.geo.probes.some((x) => x.detected),
    interceptStarted: geoNew.some((e) => e.type === 'intercept_start'),
    forgeShown: m === null && fr !== undefined && fr.height > 0 && fr.top < window.innerHeight && fr.bottom > 0,
    forgeOrdered: p.workshop.queue.length > 0,
    // п41.3 (ADR-0279): поради Яреми — лише на геосцені (у бою й на екрані результату факти не рахуємо)
    ...(m === null ? { advisor: advisorFacts(p) } : {}),
  });
}

// Т.71 (ADR-0075, рішення власника 18.11.2026): вікно підтвердження евакуації останнього оперативника на
// полі — після неї бій закінчиться без премії. Розмітка — як у «Незбережені зміни» (screens.ts).
function confirmLastEvac(name: string, yes: () => void): void {
  const mission = ui.mission;
  const box = el('evac-confirm');
  box.innerHTML =
    '<div class="panel screen-dialog"><h2>Евакуювати останнього?</h2><p id="evac-confirm-text"></p>' +
    '<div class="dialog-actions"><button id="btn-evac-yes">Евакуювати</button><button id="btn-evac-no">Скасувати</button></div></div>';
  // п23.6 (ADR-0197, аудит PR #561): у місії інциденту — наслідок для інциденту, а не для зонда
  el('evac-confirm-text').textContent =
    mission === null ? name : evacConfirmText(mission.state, mission.briefing.incident, name, mission.briefing.op, party?.campaign);
  box.classList.remove('hidden');
  el('btn-evac-no').focus(); // Т.71 (аудит): фокус у вікні, а не на плитці під ним
  const close = (go: boolean): void => {
    box.classList.add('hidden');
    box.innerHTML = '';
    if (go) yes();
  };
  el('btn-evac-yes').onclick = () => close(true);
  el('btn-evac-no').onclick = () => close(false);
}

// П6.8 (ADR-0029): анімаційний рушій — черга анімацій, rAF-цикл живе лише
// поки черга непорожня (idle → 0 перерисовок; батарея iPad). Кожен кадр —
// renderBattle з clearRect на весь buffer (урок П6.6). rAF може бути
// відсутній у тестовому середовищі — тоді анімації не ставляться в чергу
// (стан і лог бою від анімації не залежать — критерій «байт-у-байт»).
const hasRaf = typeof requestAnimationFrame === 'function';

// П13.3 (ADR-0067): покроковий драйвер авто-бою — стан і таймери в
// src/ui/auto-battle.ts; тут лише зв'язування з місією, анімаціями та
// відображення. «Авто» вмикається з будь-якого моменту бою, «Стоп»
// завершує поточну дію і повертає керування гравцю.
const autoBattle = new AutoBattleDriver({
  getMission: () => ui.mission,
  battleFinished: () => ui.battleResult !== null,
  renderBattle: () => battle.renderBattle(),
  renderAll,
  binfo: battle.binfo,
  finishBattle: battle.finish,
  pushAnims: (anims) => anim.push(...motion(anims)),
  onStart: () => input.disarm(), // Т.46: зведений постріл чи витратник авто-бій знімає
  hasRaf,
  visibleCells: battle.visibleCells, // П14.4: туман для чисел пошкоджень авто-бою
  onAlienTurn: (from) => battle.autoAlienTurn(from), // Т.116: плашка і підсумок ходу демонів в авто-бої
  onStop: () => battle.autoStopped(),
});

// пR.2 (ADR-0037): панель збереження (П5.3, ADR-0026) — модуль src/ui/save-panel.ts;
// тут лише зв'язування зі станом застосунку (party/mission/gameOver) і журналом.
const savePanel = createSavePanel({
  getParty: () => activeParty(),
  // #767: картка, умова якої виконана в завантаженому стані, — у черзі одразу, а не наступним тіком (до adoptParty:
  // контрольна точка незбережених змін — уже з нею)
  adoptLoaded: (p) => {
    storyTick(p, p.story);
    party = adoptParty(p);
  },
  // П12.2 (ADR-0026): вдалий сейв — нова контрольна точка незбережених змін
  onSaved: () => {
    checkpoint = party === null ? null : progressSnapshot(party);
  },
  inBattle: () => ui.mission !== null,
  // Т.361 (рішення власника «Після кожної зміни»): «Авто» — лише для партії на екрані (не стартовий екран)
  // аудит PR #709: партії «Сценаріїв» — ні (ADR-0172 п. 4: збереження гравця не змінюються)
  canAutosave: () => party !== null && partyOnScreen && !fromScenario,
  // п19.4: будь-який перехоплювач у погоні чи бою (аудит PR #522)
  interceptBusy: () => activeParty().intercept.fighters.some((f) => f.status === 'погоня' || f.status === 'бій'),
  isGameOver: () => gameOver,
  journal,
  renderAll,
  // Т.128 (рішення власника): успішне «Завантажити» закриває вікно — видно завантажену гру
  onLoaded: () => {
    el('save-dialog').classList.add('hidden');
    focusTopbarOpener();
  },
});

// пR.2 (ADR-0037): панелі стану і топбара (геосцена, сканери НЛО, винищувач,
// фінанси, ростер, чипи кампанії, екран перемоги) — модуль src/ui/panels.ts;
// тут — лише зв'язування зі станом застосунку (party/mission/gameOver),
// журналом (drain*), анімацією геосцени (пульс радара) і запуском місії.
// п20.4 (ADR-0165 п. 7, EARS 7; ADR-0168): «Запустити місію» і «Атакувати Браму Розриву» відкривають
// вікно спорядження; бій — кнопкою «Висадити загін». Штурм бази (launchAssault) — бій одразу, як у v0.11.0.
let loadoutOpener: string | null = null; // id кнопки, що відкрила вікно (фокус після «Скасувати»)
const loadout = createLoadout({
  box: el('loadout-dialog'),
  getParty: () => activeParty(),
  journal: (text, cls) => journal(text, cls),
  renderAll: () => renderAll(),
  closed: () => {
    if (loadoutOpener !== null) document.getElementById(loadoutOpener)?.focus();
  },
});
function openLoadout(go: () => void, target: BriefTarget): void {
  if (ui.mission !== null) return;
  loadoutOpener = document.activeElement?.id || null;
  loadout.open(go, target); // п35.3 (Т.360): смуга брифінгу — сцена типу місії
}

const panels = createPanels({
  getParty: () => activeParty(),
  inBattle: () => ui.mission !== null,
  isGameOver: () => gameOver,
  journal,
  renderAll,
  launchMission: (probeId) => openLoadout(() => battle.launch(probeId), { kind: 'probe', probeId }), // п20.4: спершу вікно спорядження
  launchGate: () => openLoadout(battle.launchGate, { kind: 'gate' }), // п18.4: фінал «Брама Розриву»; п20.4 — через вікно спорядження
  launchIncident: (id, reward) => openLoadout(() => battle.launchIncident(id, reward), { kind: 'incident', incidentId: id }), // п23.6 (ADR-0197): місія інциденту — теж через вікно
  launchSeal: (region) => openLoadout(() => battle.launchSeal(region), { kind: 'seal', region }), // п27.4 (ADR-0223): друга мета — теж через вікно
  launchHeart: () => openLoadout(battle.launchHeart, { kind: 'heart' }),
  launchSortie: () => openLoadout(battle.launchSortie, { kind: 'sortie' }), // п30.7 (ADR-0252)
  launchFinale: () => openLoadout(battle.launchFinale, { kind: 'finale' }), // п30.8 (ADR-0253)
  launchRite: () => openLoadout(battle.launchRite, { kind: 'rite' }), // п36.7 (ADR-0270 п. 3)
  launchRitual: () => openLoadout(battle.launchRitual, { kind: 'ritual' }), // п36.7 (ADR-0270 п. 6)
  launchStorm: () => openLoadout(battle.launchStorm, { kind: 'storm' }), // п40.3 (ADR-0277 п. 3)
  launchLastStand: () => openLoadout(battle.launchLastStand, { kind: 'last-stand' }), // п40.3 (ADR-0277 п. 6)
  drainGeo: () => journalUI.drainGeo(),
  drainEcon: () => journalUI.drainEcon(),
  activeGeoAnim: () => geoAnim.active(),
  geoAnimNow: () => geoAnim.now,
  // Т.58: на стартовому екрані екран перемоги не показуємо — і коли невдале «Продовжити» перемальовує панелі
  // Т.432 (аудит PR #814): екран перемоги кампанії — після вікна результату фінального бою, не поверх його анімацій
  victoryDismissed: () => victoryDismissed || !partyOnScreen || battle.resultPending(),
  partyOnScreen: () => partyOnScreen, // п18.5 (аудит PR #516): екран поразки — лише над грою, не над стартовим
  ambient, // П14.8: ефекти поверх кадру геосцени (ADR-0073)
  // п39.2 (ADR-0276 п. 2): посилання «Ангара» — картка «Кузні» на картині бази («База» на десктопі, вкладка «Вузол» на
  // дотику) і підсвітка кнопок замовлення перехоплювача
  openForge: () => {
    if (!(geoTabs?.on() ?? false)) baseView?.setMode('base');
    baseView?.openRoom('forge');
    showStepTarget({ selector: '[id^="btn-order-interceptor-"]' }, (t) => geoTabs?.reveal(t));
  },
});

// #816: звуки бою — у мить старту свого кадру (постріл — з трасером, смерть — із згасанням, вибух — з вибухом)
const voice = createBattleVoice({
  voices: (e) => anim.voices(e),
  busy: () => anim.busy,
  defer: (cb) => queueMicrotask(cb),
  battle: (e) => sound.battleEvent(e, unitLookup(ui.mission?.state.units)),
  geo: (e) => sound.geoEvent(e),
});
const anim = new AnimEngine({
  maxFrameStep: ANIM_MAX_FRAME_STEP_MS, // важкий кадр не проскакує хід демона (стрибок без анімації)
  schedule: (cb) => requestAnimationFrame(cb),
  cancel: (h) => cancelAnimationFrame(h as number),
  draw: () => battle.renderBattle(),
  onStart: (a) => voice.started(a),
  onIdle: () => {
    voice.idle(); // #816: відкладений звук результату місії
    autoBattle.onAnimIdle(); // П13.3: анімації дії відтворені — пауза і наступна дія авто-бою
  },
});
// П6.9 (ADR-0029): пульс радара геосцени — той самий рушій (черга + rAF лише
// під час активних анімацій, idle → 0 перерисовок), окремий інстанс зі своєю
// перемальовкою renderGeo. Суто візуальний: geo.rng не чіпається, траєкторія
// геосцени незмінна; туман — невиявлені НЛО у кадр не потрапляють (ADR-0006).
const geoAnim = new AnimEngine({
  maxFrameStep: ANIM_MAX_FRAME_STEP_MS,
  schedule: (cb) => requestAnimationFrame(cb),
  cancel: (h) => cancelAnimationFrame(h as number),
  draw: () => panels.renderGeo(),
});

// Прийняти партію у UI-шар: seen-трекінг журналу — у модулі journal (історію
// не відтворюємо — лише нові події після точки входу, трекінг НЛО з логу —
// ADR-0006), банкрутство перераховуємо тут (ADR-0021). Спільно для нової
// і завантаженої партії. П12.2 (ADR-0026): точка прийняття — контрольна
// серіалізація (незбережених змін на цей момент немає).
function adoptParty(p: Party): Party {
  fromScenario = false; // Т.361: нова чи завантажена партія — слот «Авто» знову пишеться (сценарій ставить true після)
  journalUI.adopt(p);
  stopBanner?.hide(); // Т.414: плашка — про зупинку цієї партії
  // п18.3: поразка за загрозою (сейв) — гру закінчено, як банкрутство
  gameOver = isBankrupt(p.econ, p.roster, p.campaign.preset, p.campaign.regions, hireCutPct(p.base)) || p.campaign.status === 'поразка';
  victoryDismissed = false; // П8.3a: нова/завантажена партія — екран перемоги показується знову
  checkpoint = progressSnapshot(p);
  tutorial.reset(); // п24.5: нова чи завантажена партія — черга карток порожня
  baseView?.reset(); // п25.3 (аудит PR #576): картка й підтвердження «Знести» попередньої партії — геть
  tutorialSeen(p);
  partyOnScreen = true; // Т.58: до ambient.start — гейт active
  ambient.start(); // П14.8: партія активна — ambient-цикл (гейти всередині; стартовий екран репейнт пропускає)
  return p;
}

function newParty(seed: number, preset: DifficultyPreset = 'норма'): Party {
  return adoptParty(createParty(seed, preset));
}

function unitName(id: string): string {
  // Т.75: евакуйований уже поза units (evacuate спершу знімає його з поля) — ім'я шукаємо й у evacuated
  const st = ui.mission?.state;
  const u = st?.units.find((x) => x.id === id) ?? st?.evacuated?.find((x) => x.id === id);
  return u ? u.name : id;
}

// Geo-події → журнал: перетворювач і seen-трекінг — у src/ui/journal.ts (пR.2).

// П7.5 (ADR-0032): подія перехоплення → анімації геосцени. Трасер винищувача — холодний
// блакит (колір гравця), трасер НЛО — розпечений оранж (колір прибульців); куля летить
// між поточними позиціями винищувача і НЛО у клітинках геосцени (GCELL задає drawAnimFrame).
// Промахи не анімуємо (лише влучання — спалах удару), відступ/ремонт — без анімацій.
// П14.5: intercept_move → хвіст траєкторії винищувача (лінія останніх позицій
// з подій intercept_move у логу — лог лише читається, geo.rng не витягується);
// дублікат хвоста в черзі (кроки одного тіку дають однакові точки) — coalesce.
function interceptAnims(e: InterceptEvent): Anim[] {
  if (party === null) return []; // П12.2: події геосцени — лише в активній грі
  if (e.type === 'intercept_move') {
    const points = geoTrailPoints(party.geo.log);
    const queued = geoAnim.queued();
    const last = queued.at(-1);
    const same =
      last !== undefined &&
      last.kind === 'gtrail' &&
      last.points.length === points.length &&
      last.points.every((p, i) => p.x === points[i]?.x && p.y === points[i]?.y);
    if (same) return [];
    return [makeGeoTrailAnim(points)];
  }
  if (e.type !== 'intercept_round' || e.choice === 'відступ') return [];
  const p = party;
  const probe = p.geo.probes.find((u) => u.id === p.intercept.activeProbeId);
  if (!probe) return [];
  const fpos = (fighterInBattle(p.intercept) ?? p.intercept.fighters[0]).pos; // п19.3: той, хто в бою
  const anims: Anim[] = [];
  if (e.fighterHit) anims.push(makeTracerAnim('player', { ...fpos }, { ...probe.pos }, true));
  if (e.probeHit) anims.push(makeTracerAnim('alien', { ...probe.pos }, { ...fpos }, true));
  return anims;
}

// Події економіки → журнал: перетворювач і seen-трекінг — у src/ui/journal.ts (пR.2).

// П4.5 (ADR-0021): один тік часу партії — геосцена + дотація + лікарня +
// перевірка банкрутства. Викликати лише поза бою (час геосцени заморожено).
// П12.2 (ADR-0065): виклик можливий лише в активній грі (стартовий екран
// партії не має) — захист на вході.
// Т.16: у повітряному бою час геосцени теж заморожено — тік нічого не робить
// (і «+1 доба», що почалась до зустрічі, решту тіків не рахує).
function partyTick(): void {
  if (party === null || inAirCombat(party)) return;
  const p = party;
  if (startPendingAssault(p)) return; // п18.4: штурм, що чекає бою (сейв), — бій замість тіку
  // п18.2: радар 6 після «Пеленгу брами»; п23.2 (ADR-0193): бонус «Шпилі» і сенсори ангарів
  // п25.2 (ADR-0208): «Радарна» — радар вузла (sensorRadar)
  advanceTime(p.geo, 1, sensorRadar(radarRange(p.research, p.campaign.regions), p.base), hangarSensors(p.intercept, p.geo));
  economyTick(p.econ, p.geo, p.campaign.preset, totalTrust(p.campaign.regions), allowancePct(p.campaign)); // п19.2: дотація з довір регіонів; п30.2: куратор
  // П11.2 (ADR-0058): зарплата і наукові точки — тим самим контуром доби,
  // одразу після дотації; без вчених — no-op (партії без науки не змінюються).
  researchTick(p.research, p.econ, p.geo, p.campaign.preset, salaryPct(p.campaign)); // п30.2: техномантка
  // П11.3 (ADR-0058): виробництво — тіками геосцени (1 виклик = 1 тік);
  // без замовлень — no-op (партії без цеху не змінюються).
  workshopTick(p.workshop, p.intercept, p.geo, p.base); // п25.2: черги варіння «Алхімічних»
  // п25.2 (ADR-0208): будівництво приміщень — тим самим тіком (дзеркало e2e і цикл бота — так само)
  baseTick(p.base, p.research, p.roster, p.campaign.preset);
  hospitalTick(p.roster);
  // П7.4 (ADR-0032): погоня й ремонт живуть тіками геосцени разом з партією
  interceptTick(p.intercept, p.geo);
  repairTick(p.intercept, p.geo);
  // П6.9 (ADR-0029): скан-радар на тік часу — серія тіків (доба) дає один
  // цикл розгортки (coalesce за busy), idle → 0 перерисовок. Лише візуальний
  // ефект (П14.5: сектор + кільця замість кільця П6.9; туман не розкривається).
  if (hasRaf && !geoAnim.busy) {
    const b = p.geo.base;
    // п18.5 (ADR-0157): радіус скан-радара — radarRange (6 після «Пеленгу брами»)
    geoAnim.push(
      ...motion([
        makeGeoScanAnim(
          b.x * GCELL + GCELL / 2,
          b.y * GCELL + GCELL / 2,
          (sensorRadar(radarRange(p.research, p.campaign.regions), p.base) + 0.5) * GCELL
        ),
      ])
    );
  }
  if (!gameOver && isBankrupt(p.econ, p.roster, p.campaign.preset, p.campaign.regions, hireCutPct(p.base))) {
    gameOver = true;
    journal('✗ Банкрутство: немає боєготових оперативників і кредитів на вербування — партію програно.', 'lose', 'econ');
  }

  // п18.3 (ADR-0153 п. 13): загроза кампанії; 100 — поразка, гру зупинено, як банкрутство
  // (рішення власника «А. Мінімум»: шкала й екран поразки — п18.5).
  // п23.6 (ADR-0195 п. 7, ADR-0197): сід партії вмикає появу інцидентів районів
  afterCampaign(p);
}

// Кінець тіку партії: загроза й довіра (журнал геосцени), сюжетні картки, поразка, штурм. п27.3 (ADR-0222): той самий
// шлях — одразу після вибору на сюжетній картці (наслідок загрози й довіри — тим самим ходом, а не наступним тіком).
function afterCampaign(p: Party): void {
  campaignTick({ geo: p.geo, roster: p.roster, econ: p.econ, seed: p.seed }, p.campaign);
  storyTick(p, p.story); // п27.2 (ADR-0221): сюжетні картки — у черзі; показ і вибір — п27.3 (src/ui/story-card.ts)
  if (!gameOver && p.campaign.status === 'поразка') {
    gameOver = true;
    journal('✗ Загроза Розриву досягла 100 — партію програно.', 'lose');
  }
  startPendingAssault(p); // п18.4 (ADR-0156): поріг 60 / 75 / 90 — штурм бази одразу
}

// п18.4 (рішення власника «А. Мінімум»): штурм бази починається сам — бій відкривається,
// час стоїть (runTime зупиняється на ui.mission); без боєготових — програно без бою.
// Рядки журналу — з подій геоцени (base_assault, assault_lost; geoEventText). true — бій почато.
function startPendingAssault(p: Party): boolean {
  // аудит PR #515: у повітряному бою (interceptTick цього ж тіку) наземний бій не відкриваємо —
  // штурм чекає кінця повітряного і починається на початку наступного partyTick
  if (gameOver || !p.campaign.assaultPending || ui.mission !== null || inAirCombat(p)) return false;
  if (readySoldiers(p.roster).length === 0) {
    completeAssault(p, 'поразка');
    return false;
  }
  battle.launchAssault();
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: launchAssault() відкриває бій (ui.mission), звуження tsc після виклику не скидає
  return ui.mission !== null;
}

// --- пR.2 (ADR-0037): панелі стану і топбара — модуль src/ui/panels.ts ---

// --- П5.3: панель збереження (ADR-0026) — модуль src/ui/save-panel.ts (пR.2) ---

// --- тактичний бій (5.3) ---

// ADR-0027: фокусна зона — геосцена або бій (не «два екрани»); чипи кампанії
// і панелі — модуль panels, рендер бойовища — модуль battle (пR.2).
// П12.2 (ADR-0065): без активної партії не рендеримо — стартовий екран
// показує каркас екранів (screens.ts), панелі лишаються у початковому стані.
let shownBattle = false; // п24.2: фокусна зона попереднього renderAll — бій чи геосцена
function renderAll(): void {
  districtSound.sync(); // п27.6: бій почався чи скінчився — фон району за ним
  if (party === null) return;
  el('geo-panel').classList.toggle('hidden', ui.mission !== null);
  el('battle-panel').classList.toggle('hidden', ui.mission === null);
  // ADR-0027 (П6.3): у бою колонка стану приглушена й неактивна —
  // джерело стану тоді топбар і контекст-стрічка бою
  el('status').classList.toggle('dimmed', ui.mission !== null);
  // Т.32: розкладка бою (index.html) — колонку вузла сховано, поле вписане у вікно
  el('layout').classList.toggle('in-battle', ui.mission !== null);
  // п24.4 (ADR-0203): смуга вкладок геосцени — на дотику до 1100 px і не в бою (переносить і «Наступний крок»)
  geoTabs?.sync(ui.mission !== null);
  // Т.43: одна порада за станом партії; у бою і після кінця гри рядок прихований
  const step = nextStep(party, { inBattle: ui.mission !== null, gameOver });
  stepTarget = step?.target ?? null; // Т.79: куди веде клік по рядку
  renderNextStep(el('next-step'), step?.text ?? null); // Т.97: префікс окремим span
  panels.renderCampaign();
  panels.renderGeo();
  panels.renderOperations(); // п28.2 (ADR-0228 п. 7): панель «Операції» під мапою — усі старти
  panels.renderFighter();
  // п25.4 (ADR-0210): події науки й «Кузні» → журнал (колись — у рендері панелей «Дослідження» і «Кузня»)
  journalUI.drainResearch();
  journalUI.drainWorkshop();
  // п25.3 (аудит PR #576): картина бази — після «Перехоплювачів» (#ictx повітряного бою вже показано чи сховано);
  // місце картини (панель мапи чи «Вузол») — у sync смуги вкладок вище (onChange); п25.4 — і картки лабораторії,
  // «Кузні» й «Алхімічної»
  baseView?.render();
  if (ui.mission !== null) {
    closeRegionCard(); // бій — картка району не повертається після нього
    closeMapMenu(); // п42.4: і меню дій тапом
  }
  panels.renderRegions(); // п42.3 (ADR-0281, Р-А): картка району тапом по мапі (панель «Райони» прибрано)
  renderMapMenu(party); // п42.4 (ADR-0281, Д-Б): меню дій тапом — з рядків «Операцій», що вже перемальовано вище
  panels.renderFinances();
  panels.renderRoster();
  savePanel.autosave(); // Т.361: слот «Авто» — після кожної зміни партії на мапі (у бою і перехопленні — ні)
  savePanel.render();
  // п24.4 (рішення власника «А. Сенсорна сітка на «Мапі»»): у смузі вкладок кнопки місії й перехоплення — на «Мапі»
  // (п28.2 — панель «Операції»); T.39: на «Загоні» — скільки предметів зі складу можна видати зараз (0 — у бою й після
  // банкрутства, як кнопки видачі в renderRoster). п28.2 (ADR-0228 п. 9): вкладок колонки «Загін · Вузол» немає
  geoTabs?.setAttention('map', panels.nodeActions());
  geoTabs?.setAttention('squad', ui.mission !== null || gameOver ? 0 : readyToIssue(party));
  logBadge?.sync(ui.mission !== null); // Т.268, п39.3: число нових і крапка «Меню» — після записів цього renderAll
  if (ui.mission !== null || gameOver) stopBanner?.hide(); // Т.414: у бою й після кінця гри плашки зупинки немає
  if (ui.mission) battle.renderBattle();
  else {
    promptRole();
    story.sync(); // п27.3: сюжетна картка — після вікна ролі; до навчання, щоб картка навчання сховалась під нею
    tutorialObserve(); // п24.5: картки геосцени (у бою — після кадру, afterRender)
    stopBanner?.place(); // Т.414 (аудит PR #790): шапка й картка навчання могли змінити висоту
  }
  // п24.2 (ADR-0201; 185 (в)): після перемикання геосцена ↔ бій — поле бою чи «Наступний крок» у полі зору;
  // наприкінці renderAll — шапка бою і смуга загону вже на місці, поле там, де його побачить гравець
  if (shownBattle !== (ui.mission !== null)) {
    shownBattle = ui.mission !== null;
    keepBattleInView(window, shownBattle);
  }
}

// п16.4 (ADR-0147 п. 5, 13; EARS 4, 10): вікно «Підвищення: «<позивний>» — Боєць. Оберіть роль» для
// першого в ростері, хто досяг «Боєць» без ролі (після місії і після завантаження сейву v1). Esc і клік
// поза вікном не закривають (вибір обов'язковий); кілька підвищень — вікна по черзі (наступне — після вибору).
// п22.3 (ADR-0185): те саме вікно — і для розвилок «Сержанта» й «Ветерана» (`awaitingBranch`) замість
// правила бота; у бійця нижча розвилка перша (роль → спеціалізація → навичка), далі — наступний у ростері;
// сейв v4 із «Сержантами» без гілок — вікна після завантаження (рішення власника «Гравець у вікні»).
function promptRole(): void {
  const box = el('role-dialog');
  if (party === null || ui.mission !== null || !partyOnScreen || !box.classList.contains('hidden')) return;
  const p = party;
  const pending = (id: string): boolean => {
    const c = careerOf(p.roster, id);
    return c !== undefined && (awaitingRole(c) || awaitingBranch(c) !== null);
  };
  const s = p.roster.soldiers.find((x) => pending(x.id));
  if (s === undefined) return;
  const career = p.roster.careers[s.id];
  const tier = awaitingRole(career) ? null : awaitingBranch(career);
  box.innerHTML = tier === null ? roleDialogHtml(career) : branchDialogHtml(career, tier);
  box.dataset.unit = s.id;
  box.classList.remove('hidden');
  for (const b of box.querySelectorAll<HTMLButtonElement>('.role-pick')) {
    b.onclick = () => {
      if (b.dataset.branch !== undefined) chooseBranch(p.roster, s.id, b.dataset.branch as CareerBranch);
      else chooseRole(p.roster, s.id, b.dataset.role as SoldierRole);
      box.classList.add('hidden');
      box.innerHTML = '';
      renderAll(); // наступне підвищення (якщо є) відкривається тут
      if (box.classList.contains('hidden')) focusTopbarOpener();
    };
  }
  // аудит PR #501: фокус — на заголовок, а не на кнопку: утриманий Enter чи подвійний тап після вибору
  // не обирає роль наступному в черзі (роль — назавжди); Tab веде до кнопок
  box.querySelector<HTMLElement>('#role-dialog-title')?.focus();
}

// П12.2 (ADR-0065): старт нової партії — єдиний шлях створення партії:
// діалог стартового екрана (сід + складність, ADR-0033) або «Грати знов» на
// екрані перемоги (дефолти 42/«норма», чинний контракт П8.3a). Каркас
// екранів перемикається до рендеру, журнал — як у чинному рестарті.
function startNewParty(seed: number, preset: DifficultyPreset = 'норма'): void {
  // аудит PR #603: «Грати знов» з екрана перемоги поверх банера бою (Брама, «Серце») — renderAll у battle.close ще зі
  // старою партією відкривав вікно ролі її підвищеного бійця над новою партією; як у exitToStart — партію знято з екрана
  // до battle.close (adoptParty ставить знову)
  partyOnScreen = false;
  battle.close();
  geoAnim.cancel(); // П6.9: нова партія — пульс старої бази не відтворюємо
  party = newParty(seed, preset);
  screens?.showGame();
  renderAll();
  journal('Нова партія (сід ' + seed + ', складність «' + party.campaign.preset + '»). Рухайте час — сенсорна сітка шукає зонди Розриву.');
}

// Т.218 (рішення власника «7 віх, кнопка на старті»): сценарій для перевірки — партію з фіксованого
// сіду до віхи доводить бот кампанії (src/core/scenarios.ts); збереження не змінюються, контрольна точка —
// стан сценарію (виходу без змін «Незбережені зміни» не питає). Віхи немає — false, лишаємось на старті.
function startScenario(id: ScenarioId): boolean {
  let p: Party;
  try {
    p = scenarioParty(id);
  } catch {
    return false;
  }
  partyOnScreen = false; // аудит PR #603: як у startNewParty — вікно ролі старої партії не відкривається
  battle.close();
  geoAnim.cancel();
  party = adoptParty(p);
  fromScenario = true; // Т.361: до renderAll — слот «Авто» гравця сценарій не затирає
  tutorial.skip(); // п24.5 (ADR-0204): у партіях «Сценаріїв» навчання не показується
  renderAll();
  // п22.8 (ADR-0190): перший показ підказки (hints) на рендері міняє партію — контрольна точка сценарію
  // після рендера, інакше вихід без змін питав би «Незбережені зміни» (віха «Перед Брамою» з погонею)
  checkpoint = progressSnapshot(party);
  const sc = SCENARIOS.find((s) => s.id === id);
  journal(
    `Сценарій «${sc?.title ?? id}» (сід ${sc?.seed ?? '?'}, складність «${p.campaign.preset}», доба ${geoDay(p.geo)}): партію до віхи довів бот.`
  );
  return true;
}

// П12.2 (ADR-0065): «Продовжити» — останній активний слот через API панелі
// збереження (ADR-0026); завантаження приймає партію (adoptLoaded →
// adoptParty) і повертає успіх для переходу на ігровий екран.
function continueGame(): boolean {
  const slot = savePanel.latestSlot();
  if (slot === null) return false;
  // Т.47: з бою теж можна вийти на стартовий екран — старий бій закриваємо, як у
  // startNewParty: інакше завантаження мовчки не відбувається (панель у бою не вантажить)
  battle.close();
  geoAnim.cancel(); // Т.48: як у startNewParty — анімації покинутої партії поверх завантаженої не відтворюємо
  const before = party;
  savePanel.load(slot); // adoptParty + renderAll + журнал «Завантажено: слот N»
  // Т.48: невдале завантаження (слот не розібрано) партії не міняє — лишаємось на
  // стартовому екрані, а не показуємо геосцену покинутої партії
  return party !== null && party !== before;
}

// Т.48 (рішення власника 16.11.2026 «Зупиняти все»): вихід на стартовий екран зупиняє
// авто-бій, закриває бій і скидає анімації геосцени; назад у партію — лише «Продовжити»
// із сейву. На геосцені бою немає — close не кличемо (вихід без перерисовок, критерій П12.2);
// вихід із бою геосцену перемальовує (close → renderAll). Ambient-цикл стає на паузу до
// наступної партії (adoptParty → ambient.start).
function exitToStart(): void {
  // Т.58: повернення вкладки з фону і тумблер налаштувань ambient на стартовому екрані не будять;
  // п16.4 (аудит PR #501): до battle.close — його renderAll не відкриває вікно ролі над стартовим екраном
  partyOnScreen = false;
  if (ui.mission !== null) battle.close();
  geoAnim.cancel();
  ambient.pause();
  tutorial.reset(); // п24.5: картку над стартовим екраном не лишаємо
  el('campaign-victory').classList.add('hidden'); // Т.58: вихід з екрана перемоги — екран не лишається поверх стартового
  el('campaign-defeat').classList.add('hidden'); // п18.5: так само екран поразки
  screens?.showStart();
}

// пR.2 (ADR-0037): у node-середовищі (vitest) DOM відсутній — ініціалізацію
// керування пропускаємо; юніт-тести модулів — у src/ui/*.test.ts.
if (typeof document !== 'undefined') {
  el('btn-tick').onclick = () => {
    if (!ui.mission && !story.pending()) {
      stopBanner?.hide(); // Т.414: час рушив — плашка попередньої зупинки зникає
      partyTick();
      renderAll();
    }
  };
  // Т.43 (рішення власника 15.11.2026): «+1 доба» зупиняється на виявленні й
  // приземленні зонда, «До події» — на всіх шести подіях (src/ui/time-control.ts).
  const runClock = (mode: RunMode): void => {
    if (ui.mission || party === null) return;
    const p = party;
    stopBanner?.hide(); // Т.414: час рушив — плашка попередньої зупинки зникає
    let stop = null as StopFacts | null; // задає onStop у прогоні
    // п27.3 (рішення власника «Стоїть»): поки в черзі сюжетна картка, час геосцени стоїть
    runTime(
      mode,
      p,
      partyTick,
      () => ui.mission !== null || gameOver || inAirCombat(p) || story.pending(),
      (f) => (stop = f)
    );
    renderAll(); // журнал пише рядки подій прогону — плашка бере ті самі
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: прогін міг відкрити бій (ui.mission) — звуження tsc після виклику не скидає
    if (stop !== null && ui.mission === null && !gameOver) stopBanner?.show(geoClock(p.geo), stopLines(p, stop));
  };
  el('btn-day').onclick = () => runClock('day');
  el('btn-event').onclick = () => runClock('event');
  // Пробіл на геосцені = «До події»: кнопка активна, поверх гри немає вікна чи стартового екрана.
  // Т.98: D / T / N — «+1 доба», «+1 тік», «Наступний крок» з тими самими умовами, поза боєм.
  // Фокус «з клавіатури» — після Tab чи N до наступного натискання мишею чи пальцем.
  let keyboardFocus = false;
  document.addEventListener('pointerdown', () => (keyboardFocus = false), true);
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Tab') keyboardFocus = true;
    // Т.414 (ADR-0280): L — журнал поза боєм (вікно поверх гри); вдруге — закрити. Під іншим вікном не діє.
    if (isLogHotkey(ev)) {
      if (party === null || screens?.current() !== 'гра' || ui.mission || overlayOpen() || logBadge?.on() !== true) return;
      ev.preventDefault();
      logBadge.toggle();
      return;
    }
    const hotkey = geoHotkey(ev);
    if (hotkey === null && !isSpaceForEvent(ev, keyboardFocus)) return;
    if (party === null || screens?.current() !== 'гра') return;
    if (overlayOpen()) return; // Т.43; Т.73: та сама перевірка overlayOpen()
    if (logModalOpen()) return; // Т.414: під вікном журналу час не рушить
    if (hotkey !== null) {
      if (ui.mission) return;
      const target = el<HTMLButtonElement>(hotkey === 'day' ? 'btn-day' : hotkey === 'tick' ? 'btn-tick' : 'next-step');
      if (target.disabled || target.classList.contains('hidden')) return;
      ev.preventDefault();
      const before = document.activeElement;
      target.click();
      // фокус перейшов на кнопку дії з клавіатури; ціль не знайдено — прапорець не чіпати
      if (hotkey === 'next' && document.activeElement !== before) keyboardFocus = true;
      return;
    }
    const b = el<HTMLButtonElement>('btn-event');
    if (b.disabled) return;
    ev.preventDefault();
    // фокус на кнопці (після кліку мишею): зняти, щоб відпускання пробілу її не натисло
    if (ev.target instanceof HTMLButtonElement) ev.target.blur();
    b.click();
  });
  // П8.3: кнопка "Грати знов" для перезапуску кампанії
  // П12.2 (ADR-0065): інпути сіду/пресету мігрували з топбара в діалог
  // нової партії; «Грати знов» — рестарт з дефолтами 42/«норма» (контракт П8.3a)
  el('btn-play-again').onclick = () => startNewParty(42);
  // П8.3a (рішення власника 2026-10-15): endless — «Грати далі» ховає екран
  // перемоги і продовжує партію; зафіксований рахунок не змінюється (campaignTick
  // після «перемога» — no-op), ядро без змін понад П8.2
  // п27.4 (ADR-0223; ADR-0220 п. 13): після Брами «Грати далі» веде в другу мету — загроза, довіра й дотація
  // знову живуть; екран перемоги покажеться знову після «Серця Розриву», далі — як П8.3a.
  // п30.7 (ADR-0252; ADR-0246 EARS 7): після «Серця» «Грати далі» веде в третю мету «По той бік».
  // п33.3 (ADR-0265 п. 1): після третьої перемоги «Грати далі» немає — «Нова гра+» чи «Тримати місто».
  el('btn-continue').onclick = () => {
    if (party === null) return; // екран перемоги живе лише в активній грі
    const second = canEnterSecondGoal(party.campaign);
    const third = !second && canEnterThirdGoal(party.campaign);
    const score = victoryScore(party).total; // до входу в другу мету — зафіксований рахунок (аудит PR #592)
    if (second) enterSecondGoal(party);
    else if (third) enterThirdGoal(party);
    victoryDismissed = !second && !third; // ранні сейви «перемога» без мети; після третьої перемоги кнопку сховано (п33.3)
    journal('Перемогу зафіксовано (рахунок ' + score + '). Партію продовжено.', 'win');
    renderAll();
  };
  // п33.3 (ADR-0265 п. 1, 4): «Тримати місто» після третьої перемоги — місто живе далі, вороги сильнішають з добами
  el('btn-hold-city').onclick = () => {
    if (party === null || !canHoldCity(party.campaign)) return;
    const score = victoryScore(party).total; // рахунок третьої перемоги — до входу (як «Грати далі»)
    enterHoldCity(party);
    victoryDismissed = false;
    journal('Перемогу зафіксовано (рахунок ' + score + '). Партію продовжено.', 'win');
    renderAll();
  };
  // п36.7 (ADR-0270 п. 1): «Зрада в місті» після третьої перемоги — та сама партія, культ і розслідування
  el('btn-betrayal').onclick = () => {
    if (party === null || !canEnterBetrayal(party.campaign)) return;
    const score = victoryScore(party).total; // рахунок третьої перемоги — до входу (як «Тримати місто»)
    enterBetrayal(party);
    victoryDismissed = false;
    journal('Перемогу зафіксовано (рахунок ' + score + '). Партію продовжено.', 'win');
    afterCampaign(party); // подія входу — у журнал, картка входу — у чергу
    renderAll();
  };
  // п40.3 (ADR-0277 п. 1): «Облога міста» після третьої перемоги (і після «Зради») — та сама партія, 10 діб облоги
  el('btn-siege').onclick = () => {
    if (party === null || !canEnterSiege(party.campaign)) return;
    const score = victoryScore(party).total; // рахунок останньої перемоги — до входу (як «Зрада в місті»)
    enterSiege(party);
    victoryDismissed = false;
    journal('Перемогу зафіксовано (рахунок ' + score + '). Партію продовжено.', 'win');
    afterCampaign(party); // подія входу — у журнал, картка входу — у чергу
    renderAll();
  };
  // п33.2 (ADR-0265 п. 1–3): «Нова гра+» після третьої перемоги — нова партія з ветеранами й протоколами, щабель +1
  el('btn-ng-plus').onclick = () => {
    if (party === null || !canStartNewGamePlus(party.campaign)) return;
    const next = createNewGamePlus(party);
    partyOnScreen = false; // як у startNewParty (аудит PR #603)
    battle.close();
    geoAnim.cancel();
    party = adoptParty(next);
    screens?.showGame();
    renderAll();
    // аудит п33.2: рядок журналу — наявний текст нової партії (startNewParty) і погоджене «НГ+1» (ADR-0265 п. 7)
    journal('Нова партія (сід ' + next.seed + ', складність «' + next.campaign.preset + '»). НГ+' + ngTier(next.campaign) + '.');
  };
  // Т.58 (рішення власника 17.11.2026 «Третя кнопка»): вихід з екрана перемоги — той самий шлях, що «На стартовий екран» у меню
  el('btn-victory-exit').onclick = () => screens?.requestExit();
  // п18.5 (ADR-0157; рішення власника «А. Два вікна + зупинка»): екран поразки — ті самі дві дії
  el('btn-defeat-again').onclick = () => startNewParty(42);
  el('btn-defeat-exit').onclick = () => screens?.requestExit();
  // п18.5 (рішення власника «А. Кодом»): тап по порталу Брами на геосцені = «▶ Атакувати Браму Розриву»; п42.3 — інший тап
  // по мапі відкриває картку району (src/ui/region-card.ts)
  el('geo').addEventListener('click', (ev) => {
    if (party === null || ui.mission !== null) return;
    // п27.4 (ADR-0223): той самий портал у другій меті — «▶ Атакувати Серце Розриву»
    const btn = (document.getElementById('btn-gate') ?? document.getElementById('btn-heart')) as HTMLButtonElement | null;
    const cv = el<HTMLCanvasElement>('geo');
    const r = cv.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const c = cellFromPoint(ev.clientX, ev.clientY, r, cv); // GCELL = BCELL (src/ui/grid.ts)
    const g = gateCell(party);
    if (btn !== null && !btn.disabled && c.x === g.x && c.y === g.y) {
      closeRegionCard();
      closeMapMenu();
      btn.click();
      return;
    }
    const s = el('geo-stage').getBoundingClientRect();
    const at = { x: ev.clientX - s.left, y: ev.clientY - s.top };
    // п42.4 (ADR-0281, Д-Б): тап по зонду, інциденту чи ангару — меню з кнопками його рядка «Операцій» біля об'єкта
    // (на телефоні — знизу); ангар без дій — далі, картка району
    const o = objectAtPoint(party, ev.clientX, ev.clientY, r, cv);
    if (o !== null && openMapMenu(party, o, at)) return;
    closeMapMenu();
    // п42.3 (ADR-0281, Р-А): тап по району — картка району біля точки (на телефоні — знизу); той самий район — закрити
    const id = regionAtPoint(ev.clientX, ev.clientY, r, cv);
    if (id === null) return;
    openRegionCard(party, id, at);
  });
  // Escape відкритого вікна (Т.73) — його: картку району й меню дій він не закриває
  const escOwned = (): boolean => logModalOpen() || Object.keys(OVERLAY_ESC_CLOSE).some((id) => !el(id).classList.contains('hidden'));
  initRegionCard({ getParty: () => party, onMap: () => party !== null && ui.mission === null, overlayOpen: escOwned });
  initMapMenu({ overlayOpen: escOwned });
  // П4.5 (ADR-0021): найм солдата — списання грошей, новобранець у кінець ростеру
  el('btn-hire').onclick = () => {
    try {
      const p = activeParty();
      const s = hireSoldier(p.econ, p.roster, p.campaign.preset, p.campaign.regions, hireCutPct(p.base));
      journal('+ Вербування: ' + s.name + ' у ростері', '', 'econ');
      renderAll();
    } catch (e) {
      journal('✗ ' + (e as Error).message, 'lose', 'econ');
    }
  };
  // п24.4 (ADR-0203): смуга вкладок геосцени на дотику — кнопки й медіазапит (src/ui/geo-tabs.ts)
  geoTabs = createGeoTabs({
    onChange: () => {
      baseView?.place(geoTabs?.on() ?? false);
      logBadge?.sync(); // п28.3: смуга вкладок — розгорнутий журнал на весь екран, поза нею — на місці «Операцій»
    },
    onTab: () => {
      if (logBadge?.open() === true && logBadge.on()) logBadge.setOpen(false); // п28.3: вкладка закриває журнал
    },
  });
  // Т.268 (ADR-0219), п28.3 (ADR-0230): компоновка журналу поза боєм, «Місто · База» у заголовку на дотику; п39.3
  // (ADR-0276 п. 3): журнал відкривається пунктом «Журнал» у «Меню», число нових — на пункті, крапка — на «Меню»
  logBadge = createLogBadge({
    unread: () => journalUI.unread(),
    markRead: () => journalUI.markRead(),
    tabbed: () => geoTabs?.on() ?? false,
    onOpen: () => stopBanner?.hide(), // Т.422 (#792): і клавіша L, і пункт «Журнал» у «Меню» ховають плашку зупинки
  });
  stopBanner = createStopBanner({ openJournal: () => logBadge?.setOpen(true) });
  // п25.3 (ADR-0209): картина бази; док — до «Перехоплювачів» (рішення власника Т.257), «Лабораторія» / «Кузня» —
  // до своїх панелей колонки «Вузол» (до п25.4); тут лише зв'язування зі станом і журналом
  baseView = createBaseView({
    getParty: () => party, // поза партією (стартовий екран, поворот iPad) картина не малюється
    busy: () => ui.mission !== null || gameOver,
    journal,
    renderAll,
    showFighters: () => {
      // аудит PR #576: на дотику вибір «Місто · База» десктопа не чіпаємо (вкладку «Мапа» відкриває reveal);
      // підсвічується панель «Перехоплювачі» (з п39.2 — «Ангар», ADR-0276 п. 2), а не її перша кнопка
      if (!(geoTabs?.on() ?? false)) baseView?.setMode('city');
      showStepTarget({ selector: 'section.panel:has(> #fighter)' }, (t) => geoTabs?.reveal(t));
    },
  });
  // Т.79: клік по рядку «Наступний крок» показує кнопку дії (вкладка, прокрутка, підсвітка, фокус);
  // п24.4: у смузі вкладок — ще й вкладка смуги, де лежить кнопка
  el('next-step').onclick = () => {
    // п25.4 (ADR-0210): замовлення «Кузні» — у картці на картині бази: «База» на десктопі, картка з виробом
    // аудит PR #577: під час повітряного бою (#ictx) картина бази схована — вигляд не чіпаємо
    const air = !el('ictx').classList.contains('hidden');
    if (stepTarget?.room !== undefined && !air) {
      if (!(geoTabs?.on() ?? false)) baseView?.setMode('base');
      baseView?.openRoom(stepTarget.room.kind, stepTarget.room.item);
    }
    // аудит PR #602: журнал, відкритий значком, лежить на місці «Операцій» — кнопку дії під ним не видно; закрити
    if (stepTarget !== null && logBadge?.open() === true && logBadge.on()) logBadge.setOpen(false);
    if (stepTarget !== null) showStepTarget(stepTarget, (t) => geoTabs?.reveal(t));
  };
  // П14.6 (ADR-0072): іконки фільтрів журналу (до п28.2 — і вкладок «Загін»/«Вузол» статус-колонки) — векторні, з src/ui/icons.ts (Т.123, ADR-0114), узгоджені
  // з тулбаром; svg перед текстом, контракти кнопок не змінюються.
  decorateTabButtons();
  decorateIcons(); // Т.128 (ADR-0117): заголовки панелей і вікна «Збереження» (data-icon)
  initGoalStrip(el('goal-panel'), el('campaign-goal')); // п39.2 (ADR-0276 п. 1): «Мета кампанії» смугою над мапою, тап — усі рядки
  // П13.2 (ADR-0066): бойові дії — з вертикального тулбара збоку (плитки і
  // іконки будує src/ui/toolbar.ts; стани/причини блокування — renderBattle).
  createToolbar(el('btoolbar'), {
    onAction: (id) => {
      if (overlayOpen()) return; // Т.73: під відкритим вікном плитки тулбара не діють (було evac-confirm у Т.71)
      // Т.33: дія гравця прибирає підсумок ходу демонів; «Авто» — і плашку; Т.116: «Стоп» підсумок лишає (до першої дії)
      // п26.3 (ADR-0215): «Позиція» — лише перемикач режиму: плашку й підсумок ходу демонів не чіпає (аудит PR #583)
      if (id === 'position') return togglePosition();
      if (id !== 'auto-battle') battle.dismissTurnPlate();
      else if (!autoBattle.busy) battle.dismissTurnPlate(true);
      if (id === 'snap' || id === 'aimed' || id === 'auto') input.armFire(id);
      else if (id === 'ow') input.armOverwatch();
      else if (id === 'medkit') input.armMedkit();
      else if (id === 'grenade') input.armGrenade();
      else if (id === 'heavy')
        input.armHeavy(); // п29.10 (ADR-0244)
      else if (id === 'tactics') input.toggleTactics();
      else if (id === 'smoke') input.armSmoke();
      else if (id === 'jammer') input.useJammerSelected();
      else if (id === 'stim')
        input.useStimSelected(); // п22.7 (ADR-0189)
      else if (id === 'role')
        input.useRole(); // п16.4 (ADR-0147)
      else if (id === 'evac')
        input.evacuateSelected(); // Т.71 (ADR-0075)
      else if (id === 'plant')
        input.plantSelected(); // п33.5 (Т.347)
      else if (id === 'end') input.endPlayerTurn();
      // П13.3 (ADR-0067): «Авто»/«Стоп» — після зупинки драйвера плитка
      // оновлює підпис («Стоп» → «Авто») одразу; старт оновлює сам (крок).
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- п53.3: перелік кнопок вичерпано, але явна перевірка не пустить сюди мовчки нову кнопку
      else if (id === 'auto-battle') {
        autoBattle.toggle();
        battle.renderBattle();
      }
    },
  });
  // ADR-0027: фільтри-вкладки єдиного журналу
  for (const b of document.querySelectorAll<HTMLButtonElement>('#log-tabs button')) {
    b.onclick = () => journalUI.setFilter(b.dataset.filter as LogFilter);
  }
  // Т.31: журнал-смуга розгортається поверх карти і згортається тією ж кнопкою; Т.268 (ADR-0219): обробник, підпис
  // («Згорнути» чи «✕») і лічильник (п39.3 — на пункті «Журнал» у «Меню») — у src/ui/log-badge.ts (createLogBadge вище)
  const bc = el<HTMLCanvasElement>('battle');
  // Т.33: до обробника кліку; Т.116: під час авто-бою клік підсумок не прибирає
  bc.addEventListener('click', (ev) => {
    if (autoBattle.busy) return;
    // Т.117: клік під час плашки «діють» лише пропускає анімації ходу демонів — до обробника поля не доходить
    if (battle.skipAlienTurn()) ev.stopImmediatePropagation();
    else battle.dismissTurnPlate();
  });
  bc.addEventListener('click', input.battleCanvasClick);
  // Т.130: смуга загону — клік по картці бійця (делегування: картки перемальовує renderBattle)
  el('bsquad').addEventListener('click', (ev) => {
    const card = (ev.target as Element).closest<HTMLElement>('.sq-card');
    if (card?.dataset.unit === undefined) return;
    // як клік по полю (аудит PR #443): під час плашки «діють» — лише пропуск, інакше підсумок ходу демонів прибирається
    if (autoBattle.busy) return;
    if (battle.skipAlienTurn()) return;
    battle.dismissTurnPlate();
    input.squadCardClick(card.dataset.unit);
  });
  // Т.131: меню на ворогові — кнопка дії (делегування: HTML картки міняє renderBattle)
  el('benemy').addEventListener('click', (ev) => {
    const b = (ev.target as Element).closest<HTMLButtonElement>('button[data-act]');
    if (b === null || b.disabled || b.dataset.act === undefined || autoBattle.busy) return;
    // Т.152 (рішення власника «А. Картка стрільця»): дія з клавіатури (Enter / пробіл — клік без кліків миші,
    // detail 0; прапорець keyboardFocus тут не годиться — він про джерело фокуса, а не кліку) — фокус на
    // картку стрільця в смузі загону: меню закривається, і без цього фокус падав на body (наступний Tab —
    // з верху сторінки). Клік мишею фокус не рухає; бій скінчився (останній демон) — фокус лишає картка результату.
    const shooter = ev.detail === 0 ? battle.selectedUnit()?.id : undefined;
    input.enemyMenuAction(b.dataset.act);
    if (shooter !== undefined && ui.battleResult === null)
      el('bsquad')
        .querySelector<HTMLElement>('.sq-card[data-unit="' + shooter + '"]')
        ?.focus();
  });
  // Т.131: зміна вікна (поворот планшета) — меню на ворогові стає біля демона на новому полі.
  // Т.137: канва бою — теж одразу: товщина штриха й межі туману, лінія шляху і плашка ціни тримають
  // CSS px за масштабом показу канви (Т.119), а з вимкненою «Анімацією» ambient кадру не дає — без
  // слухача старий масштаб лишався до першої дії гравця (з увімкненою — до кадру ambient, ≤ 100 мс)
  window.addEventListener('resize', () => {
    if (ui.mission !== null) battle.renderBattle();
    tutorial.place(); // п24.5: картка — повз підсвічений елемент
  });
  window.addEventListener('scroll', () => tutorial.place(), { passive: true });
  // аудит PR #569: «Кузня» у вікні — і після перемикання вкладок колонки чи смуги та прокрутки колонки (renderAll їх
  // не викликає); прокрутку будь-якого елемента ловить фаза перехоплення на document
  document.addEventListener(
    'scroll',
    () => {
      if (ui.mission === null) tutorialObserve();
      tutorial.place();
    },
    { capture: true, passive: true }
  );
  document.addEventListener('click', (e) => {
    if (ui.mission === null && e.target instanceof Element && e.target.closest('#geo-tabs') !== null) tutorialObserve();
    // п41.6 (Т.412): вкладка «Вузол» чи «Місто · База» відкрили картину бази — картка поради стає повз підсвічене приміщення
    if (ui.mission === null && e.target instanceof Element && e.target.closest('#geo-tabs, #geo-view') !== null) tutorial.place();
  });
  // аудит PR #569: вікно відкрилось чи закрилось без renderAll («Меню», «Налаштування») — картку сховати чи повернути
  const overlayWatch = new MutationObserver(() => tutorialObserve());
  for (const id of OVERLAY_IDS) overlayWatch.observe(el(id), { attributes: true, attributeFilter: ['class'] });
  // Т.117 (аудит): підпис «Клік / пробіл / Esc — пропустити» стоїть на самій плашці — клік по ній теж пропускає
  el('bturn').addEventListener('click', () => {
    if (!autoBattle.busy) battle.skipAlienTurn();
  });
  // п24.3 (ADR-0202): масштаб поля пальцем — щипок, подвійний тап, перетягування (лише вид поля)
  attachFieldZoom(bc, {
    active: () => ui.mission !== null,
    view: () => ui.view,
    setView: (v) => {
      ui.view = v;
      ui.follow = null; // п41.5: жест гравця — камера вже не веде бійця
      battle.renderBattle();
    },
    // подвійний тап у клітинку з прев'ю ходу (у межах AP), ціллю чи зоною гранати першого тапу — дія тап-тапу, а не масштаб
    tapTapAt: (cx, cy) => input.tapTapPending(cellAt(cx, cy, bc.getBoundingClientRect(), bc, ui.view, BCELL)),
    now: () => performance.now(),
  });
  el('bfit').addEventListener('click', () => {
    ui.view = FULL_VIEW;
    ui.follow = null;
    battle.renderBattle();
  });
  bc.addEventListener('mousemove', input.battleCanvasHover);
  bc.addEventListener('mouseleave', input.battleCanvasLeave);
  // ADR-0027 (П6.4): гарячі клавіші — на document (бій у фокусі канви не потрібен)
  document.addEventListener('keydown', input.onKeyDown);
  // Т.73: Esc закриває відкрите вікно натисканням його безпечної кнопки. Слухач — ПІСЛЯ input.onKeyDown:
  // тоді onKeyDown бачить вікно ще відкритим і цей самий Esc не скасовує вибір чи зведений режим під вікном
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    for (const id of Object.keys(OVERLAY_ESC_CLOSE)) {
      if (!el(id).classList.contains('hidden')) {
        el<HTMLButtonElement>(OVERLAY_ESC_CLOSE[id]).click();
        return;
      }
    }
    if (logModalOpen()) logBadge?.setOpen(false); // Т.414: Esc закриває вікно журналу, як «✕»
  });
  // Т.75: пастка фокусу — Tab і Shift+Tab ходять по колу всередині відкритого вікна (вікно — за порядком Esc)
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Tab') return;
    // п16.4: вікно вибору ролі — поверх інших, першим
    // п27.3 (аудит PR #591): сюжетна картка — модальна, як вікно ролі
    const box =
      ['role-dialog', 'story-card', ...Object.keys(OVERLAY_ESC_CLOSE), 'campaign-victory', 'campaign-defeat']
        .map((id) => el(id))
        .find((o) => !o.classList.contains('hidden')) ?? (logModalOpen() ? el('journal') : undefined); // Т.414
    if (box === undefined) return;
    const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (e) => !(e as HTMLButtonElement).disabled && !e.hidden && e.closest('.hidden') === null && tabStop(e)
    );
    const i = items.indexOf(document.activeElement as HTMLElement);
    const edge = ev.shiftKey ? i <= 0 : i === -1 || i === items.length - 1;
    if (!edge) return; // всередині вікна — звичайний Tab браузера
    ev.preventDefault();
    if (items.length > 0) items[ev.shiftKey ? items.length - 1 : 0].focus();
  });
  // П11.7 (ADR-0059): клік UI — делегований слухач (усі кнопки застосунку);
  // перший звук іде з жесту користувача — AudioContext розблоковується (autoplay).
  document.addEventListener('click', (ev) => {
    if ((ev.target as HTMLElement | null)?.closest('button')) sound.play('click');
    music.gesture(); // п27.5: перший жест гравця — музика може грати (політика автозапуску)
    districtSound.gesture(); // п27.6
  });
  document.addEventListener('keydown', () => {
    music.gesture();
    districtSound.gesture();
  });
  // П14.8 (ADR-0073): гейт видимості — у фоні 0 перерисовок: планування
  // знімаємо самі (не сподіваємось на тротлинг rAF браузера); повернення
  // видимості поновлює цикл, якщо тумблер увімкнено.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) ambient.pause();
    else ambient.resume();
    music.sync(); // п27.5: прихована вкладка — музика згасає, повернення — тема з першого такту
    districtSound.sync(); // п27.6: і фон району
    if (document.hidden) savePanel.autosave(); // Т.361: згорнута вкладка — слот «Авто» (iOS може вивантажити сторінку)
  });
  window.addEventListener('pagehide', () => savePanel.autosave()); // Т.361: закриття вкладки
  // П12.3 (ADR-0065/0059): тумблер звуку мігрував з топбара у вікно
  // «Налаштування» (settings.ts) — єдине джерело стану залишається
  // аудіо-модуль; підпис «Звук: увімк/вимк» тепер у вікні.
  savePanel.detectStorage();
  // П9.1 (EARS Фази 9): перший візит (усі слоти порожні або сховище недоступне)
  // — показ «Як грати»; кнопка «?» у топбарі відкриває його будь-коли.
  const help = createHelp({
    storageOk: () => savePanel.isStorageOk(),
    slotsEmpty: () => savePanel.slotsEmpty(),
  });
  // Т.53 (рішення власника 16.11.2026 «Зупиняти»): вікно поверх бою зупиняє авто-бій, як «Стоп»
  const stopAutoForWindow = (): void => {
    if (!autoBattle.busy) return;
    autoBattle.stop();
    battle.renderBattle();
  };
  el('btn-help').onclick = () => {
    topbarOpener = el<HTMLButtonElement>('btn-help'); // Т.73: запам'ятати кнопку топбара, що відкрила вікно
    stopAutoForWindow();
    help.open();
  };
  help.maybeShowOnFirstVisit();
  // П12.3 (ADR-0065): вікно «Налаштування» — тумблер звуку мігрував з топбара;
  // стан — аудіо-модуль (ADR-0059), персист поза сейвом (ADR-0026).
  // П14.8 (ADR-0073): секція «Анімація» — тумблер ambient (ambient-модуль —
  // єдине джерело стану; перемикання зупиняє/поновлює цикл без перезапуску).
  // Т.126 (ADR-0116): анімація стартового екрана (CSS) — той самий тумблер «Анімація»:
  // вимкнено — клас anim-off на #start-screen; синхронізація на старті і після перемикання.
  const syncStartAnim = (): void => {
    document.getElementById('start-screen')?.classList.toggle('anim-off', !ambient.enabled());
  };
  syncStartAnim();
  const settings = createSettings({
    // п27.5: «Звук» вимкнено — тиша і музики; увімкнено — музика поновлюється, якщо ввімкнено «Музика»
    sound: {
      enabled: () => sound.enabled(),
      toggle: () => {
        const on = sound.toggle();
        music.sync();
        districtSound.sync(); // п27.6
        return on;
      },
    },
    music, // п27.5 (ADR-0224): тумблер «Музика»
    ambient: {
      enabled: () => ambient.enabled(),
      toggle: () => {
        const on = ambient.toggle();
        syncStartAnim();
        repaintScene(); // п42.5 (ADR-0281): вимкнено — одразу картина без вогнів і «дихання» межі, а не завмерлий кадр
        return on;
      },
    },
    reducedMotion: () => reducedMotionQuery?.matches === true, // Т.145: рядок-пояснення під тумблером
    tutorial, // п24.5 (ADR-0204): тумблер «Навчання»
    // п28.4 (ADR-0231): секція «Тема»; п31.2 — після вибору канву перемальовано в кольорах теми
    theme: {
      current: () => theme.current(),
      set: (id) => {
        theme.set(id);
        repaintScene();
      },
    },
  });
  // Т.143 (ADR-0124): «менше руху» змінилось без перезавантаження — цикл зупинено (увімкнулось) чи поновлено
  // (знято, тумблер увімкнено) і сцену перемальовано: без ефектів ambient або з ними; слухач — після createSettings (Т.145)
  reducedMotionQuery?.addEventListener('change', () => {
    ambient.motionChanged();
    repaintScene();
    settings.render(); // Т.145: рядок-пояснення під тумблером «Анімація» — одразу, і при відкритому вікні
  });
  // П12.2 (ADR-0065): каркас екранів — зв'язування з панеллю збереження
  // («Продовжити» — останній активний слот, ADR-0026), «Як грати» (help.ts
  // без змін) і стартом нової партії (сід + складність з діалогу).
  screens = createScreens({
    version: __APP_VERSION__, // ADR-0054: версія — константа зборки (урок П9.1)
    hasSaves: () => savePanel.isStorageOk() && savePanel.latestSlot() !== null,
    continueDisabledReason: () => {
      if (!savePanel.isStorageOk()) return 'Сховище недоступне — збереження вимкнено';
      return savePanel.latestSlot() === null ? 'Немає збережених партій' : '';
    },
    onNewGame: startNewParty,
    onContinue: continueGame,
    onScenario: startScenario,
    onHelp: help.open,
    onSettings: settings.open, // П12.3: зі стартового екрана і з меню гри
    // Т.128 (ADR-0117): вікно «Збереження» з меню — слоти на момент відкриття, фокус на «Закрити» (правила Т.73)
    onSave: () => {
      savePanel.render();
      el('save-dialog').classList.remove('hidden');
      // п38.4 (ADR-0275 п. 4): «Закрити» внизу — фокус без прокрутки (568 × 320 відкривало вікно прокрученим на 74 px)
      el<HTMLButtonElement>('btn-save-close').focus({ preventScroll: true });
    },
    hasUnsavedChanges,
    onExitToStart: exitToStart,
  });
  el('btn-menu').onclick = () => {
    topbarOpener = el<HTMLButtonElement>('btn-menu'); // Т.73: запам'ятати кнопку топбара, що відкрила вікно
    stopAutoForWindow();
    screens?.openMenu();
  };
  // п39.3 (ADR-0276 п. 3): пункт «Журнал» — вікно меню закривається, журнал розгортається (поза боєм — з фільтрами на
  // місці «Операцій», на смузі вкладок — на весь екран; у бою — журнал-смуга поверх карти); фокус — на «✕» / «Згорнути»
  el('btn-menu-log').onclick = () => {
    screens?.closeMenu();
    // у бою журнал без «Розгорнути» (стовпчик поруч із полем на широкому вікні, смуга під полем на телефоні) — лише
    // показати його; фокус — на «Меню», звідки відкривали, а не на схований пункт (аудит PR #749)
    if (logBadge?.on() === true || getComputedStyle(el('btn-log-expand')).display !== 'none') logBadge?.setOpen(true);
    else {
      el('journal').scrollIntoView({ block: 'nearest' });
      el<HTMLButtonElement>('btn-menu').focus({ preventScroll: true });
    }
  };
  // Т.73: після закриття вікна кнопками «Закрити»/«Скасувати» (Esc натискає ті самі кнопки через .click()) —
  // фокус на кнопку топбара, що відкрила вікно. addEventListener — після створення модулів: їхні onclick
  // спершу закривають вікно, і лише потім цей слухач повертає фокус (коли відкритих вікон немає і показано екран гри)
  el('btn-save-close').onclick = () => el('save-dialog').classList.add('hidden'); // Т.128
  decorateIcons(el('game-menu')); // Т.128: іконка пункту «Збереження»
  for (const closeId of ['btn-menu-close', 'btn-exit-no', 'settings-close', 'btn-help-close', 'btn-save-close']) {
    el(closeId).addEventListener('click', focusTopbarOpener);
  }
  // ADR-0065: сторінка → стартовий екран; партія не створюється до вибору
  // гравця (журнал старту партії — у startNewParty). Перший візит (П9.1)
  // показує «Як грати» поверх стартового екрана.
  screens.showStart();
  if (!savePanel.isStorageOk()) journal('✗ Сховище недоступне — збереження вимкнено (приватний режим?).', 'lose');
}
