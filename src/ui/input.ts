// пR.2 (ADR-0037): ввід тактичного бою — винесено з main.ts без зміни
// поведінки (П6.4/П6.14/П6.16). Тут — клік/hover/leave бойовища (вибір
// солдата, тап-патерн руху і пострілу, туман і лінія вогню), зведення режимів
// пострілу, дозор, кінець ходу (синхронний хід прибульців), гарячі клавіші
// 1/2/3/O/E/Esc і чиста клік-математика (cellFromPoint, samePath, sameCell).
// Стан бою — спільний об'єкт BattleUIState (модуль battle), дії бою —
// інтерфейс BattleUI; драйвер авто-бою і повне перемалювання — через Deps.

import {
  EVAC_AP_COST,
  GRENADE_AP_COST,
  GRENADE_RANGE,
  aidAmount,
  FIELD_AID_AP_COST,
  HEAL_AMOUNT,
  HEAL_AP_COST,
  OVERWATCH_AP_COST,
  calculateHitChance,
  shotBonus,
  shotCover,
  distance,
  endTurn,
  evacuate,
  fieldAid,
  castRoleWard,
  roleWardTargetRule,
  wardAmount,
  CAST_RANGE,
  ROLE_WARD_AP_COST,
  plantBlock,
  plantCharge,
  pickShard,
  shardBlock,
  hasLineOfSight,
  hasTerrainLine,
  isFighter,
  moveUnit,
  preciseShot,
  resolveAttack,
  shootBarrel,
  roleActionRule,
  setOverwatch,
  throwGrenade,
  throwSmoke,
  launchShell,
  steamJet,
  jetCells,
  shellsLeft,
  useJammer,
  SMOKE_AP_COST,
  SMOKE_RANGE,
  SMOKE_TURNS,
  JAM_AP_COST,
  JAM_RADIUS,
  SKYLARK_AP,
  SKYLARK_RANGE,
  SKYLARK_VISION,
  launchSkylark,
  MOLE_AP,
  MOLE_RANGE,
  launchMole,
  knownTrapAt,
  doubtfulRifts,
  shootTrap,
  riftSightAt,
  shootRiftSight,
  GRENADE_DAMAGE,
  WEB_AP,
  WEB_TURNS,
  useDash,
  useStim,
  stimRule,
  useMedkit,
  weaponHasMode,
  hiddenFrom,
  type GameState,
  type ShotMode,
  type Unit,
  type Vec2,
} from '../core/combat';
import { BLINK_AP, BLINK_RANGE } from '../core/enemies';
import { throwWeb, useBlink } from '../core/loot';
import { findPath, pathApCost } from '../core/map';
import { aliensTurn } from '../core/ai-bot';
import { el } from './dom';
import { BCELL } from './grid';
import { cellAt, revealCell } from './field-zoom';
import { t } from './i18n';
import { broodEffectText, broodText, itemText, unitNameText, weaponNameText } from './core-names';
import { sniperDesc } from './roles';
import { errorText, ruleUiText } from './rule-text';
import { blinkBlock, lootNote, moleBlock, skylarkBlock } from './loot-battle';
import { byGender } from './text';
import { aimsOwn, evacBlockReason, jetDir, roleArmed, type BattleUI, type BattleUIState } from './battle';
import { SABOTAGE_FUSE } from '../core/mission'; // п33.5 (Т.347)
import { objectiveOf } from '../core/objective';

// п55.4д (Т.541): режим пострілу малими літерами в рядку підказки; рід імені для дієслова (`in.*.m` / `in.*.f`)
const modeText = (mode: ShotMode): string => t(`in.mode.${mode}`);
const g = (name: string): 'm' | 'f' => (byGender(name, 'm', 'f') === 'f' ? 'f' : 'm');

// П7: чиста частина cellFromEvent — координати вікна (CSS) → клітинка бойовища
// (buffer-розмір канви / BCELL); rect — getBoundingClientRect канви.
export function cellFromPoint(
  cx: number,
  cy: number,
  rect: { left: number; top: number; width: number; height: number },
  canvas: { width: number; height: number }
): Vec2 {
  return {
    x: Math.floor((((cx - rect.left) / rect.width) * canvas.width) / BCELL),
    y: Math.floor((((cy - rect.top) / rect.height) * canvas.height) / BCELL),
  };
}

// П7: той самий шлях під курсором? (без перемальовки на кожен піксель)
export function samePath(a: Vec2[] | null, b: Vec2[] | null): boolean {
  if (a === null || b === null) return false;
  return a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);
}

// Клітинки, по яких стріляють самих: бочка, пастка, Погляд Розриву (ADR-0379)
type CellTarget = 'barrel' | 'trap' | 'sight';
const SHOOT_CELL = { barrel: shootBarrel, trap: shootTrap, sight: shootRiftSight } as const;
// Апарати загону, які запускають на клітинку: «Жайвір» (ADR-0366) і «Кріт» (ADR-0368)
type Device = 'skylark' | 'mole';
const DEVICE = {
  skylark: { ap: SKYLARK_AP, range: SKYLARK_RANGE, launch: launchSkylark, block: skylarkBlock },
  mole: { ap: MOLE_AP, range: MOLE_RANGE, launch: launchMole, block: moleBlock },
} as const;

// П6.14: та сама клітинка? (порівняння nullable-клітинок без перерисовок)
export function sameCell(a: Vec2 | null, b: Vec2 | null): boolean {
  if (a === null || b === null) return a === b;
  return a.x === b.x && a.y === b.y;
}

// Залежності від шару застосунку (main.ts).
export interface InputDeps {
  renderAll(): void;
  autoBusy(): boolean; // П13.3 (ADR-0067): триває авто-бій — керування заблоковано
  togglePosition?(): void; // п26.3 (ADR-0215): клавіша P — плитка «Позиція» (і під час авто-бою)
  // Т.71: вікно підтвердження евакуації останнього оперативника; yes — після «Евакуювати»
  confirmLastEvac(name: string, yes: () => void): void;
  overlayOpen(): boolean; // Т.73: будь-яке вікно поверх гри — клавіші бою не діють (було evacConfirmOpen у Т.71)
}

export interface InputUI {
  battleCanvasClick(ev: MouseEvent): void;
  squadCardClick(id: string): void; // Т.130: картка смуги загону
  enemyMenuAction(act: string): void; // Т.131: кнопка меню на ворогові (snap / aimed / auto / grenade)
  battleCanvasHover(ev: MouseEvent): void;
  battleCanvasLeave(): void;
  armFire(mode: ShotMode): void;
  armOverwatch(): void;
  armMedkit(): void; // П11.6 (ADR-0058): зведення гелю (клавіша M)
  useStimSelected(): void; // п22.7 (ADR-0189): «Стимулятор» вибраного (плитка «Стимул», клавіша S)
  armGrenade(): void; // П11.6 (ADR-0058): зведення гранати (клавіша G)
  armHeavy(): void; // п29.10 (ADR-0244): снаряд «Грому» чи струмінь «Гейзера» вибраного (плитка зброї, клавіша H)
  toggleTactics(): void; // п29.10: картка «Тактика» (плитка)
  armSmoke(): void; // п29.10: «Димова шашка» (кнопка картки, клавіша D)
  armLoot(id: 'web' | 'blink'): void; // п75.4 (ADR-0352): «Тенета» (T) чи «Стрибок» (B) вибраного
  useJammerSelected(): void; // п29.10: «Глушник» вибраного (кнопка картки, клавіша J)
  armDevice(item: Device): void; // «Жайвір» (ADR-0366, клавіша F) чи «Кріт» (ADR-0368, клавіша X) вибраного
  useRole(): void; // п16.4 (ADR-0147): дія ролі вибраного (плитка «Роль», клавіша R)
  evacuateSelected(): void; // Т.71 (ADR-0075): евакуація вибраного (клавіша V)
  plantSelected(): void; // п33.5 (Т.347): «Заряд» вибраного в «Диверсії» (плитка «Заряд», клавіша C)
  disarm(): void; // Т.46: старт авто-бою знімає зведений постріл і витратник
  endPlayerTurn(): void;
  onKeyDown(ev: KeyboardEvent): void;
  // п24.3 (ADR-0202): другий тап у цю клітинку дасть дію тап-тапу (хід, постріл, кидок, лікування)?
  tapTapPending(cell: Vec2): boolean;
}

// клавіші плиток бійця: гель, граната, стимулятор, важка зброя, «Тактика», роль
const FIGHTER_KEYS: ReadonlySet<string> = new Set([...'MGSHDTBFXJR'].map((k) => 'Key' + k));

export function createInput(ui: BattleUIState, battle: BattleUI, deps: InputDeps): InputUI {
  function cellFromEvent(ev: MouseEvent): Vec2 {
    const cv = el<HTMLCanvasElement>('battle');
    return cellAt(ev.clientX, ev.clientY, cv.getBoundingClientRect(), cv, ui.view, BCELL); // п24.3: з видом поля
  }

  // П14.4: характеристики демона одним рядком (#binfo) — і під меню на ворогові (Т.131).
  // п17.2 (ADR-0149 п. 15): як у меню — «впритул», «лише прицільний», броня.
  function enemyInfo(a: Unit): string {
    const w = a.weapon;
    const bonus = a.dmgBonus ?? 0; // п22.6 (ADR-0188): «Попіл» — шкода з бонусом, як рядок «Шкода» меню
    const only = w.only?.length === 1 && w.range > 1 ? t('in.enemy.only', { mode: modeText(w.only[0]) }) : '';
    const armor = a.armor !== undefined && a.armor > 0 ? t('in.enemy.armor', { n: a.armor }) : '';
    // Т.319 (#641; рішення власника «А»): виводок — у кінці рядка, з особливістю (демон без неї — лише назва)
    const effect = broodEffectText(a);
    const brood =
      a.brood === undefined
        ? ''
        : effect === undefined
          ? t('in.enemy.brood', { brood: broodText(a.brood) })
          : t('in.enemy.broodFx', { brood: broodText(a.brood), effect });
    return t('in.enemy.info', {
      name: unitNameText(a.name),
      hp: a.hp,
      maxHp: a.maxHp,
      weapon: weaponNameText(w.name),
      min: w.damage[0] + bonus,
      max: w.damage[1] + bonus,
      range: w.range === 1 ? t('in.enemy.melee') : t('in.enemy.range', { n: w.range }),
      only,
      armor,
      brood,
    });
  }

  // Т.131: закрити меню на ворогові (Esc, клік повз, зведення режиму, кінець ходу)
  function closeMenu(): void {
    // аудит PR #619: будь-яка дія тулбара, клавіша чи вибір бійця закриває й картку «Тактика» (вона лежить поверх поля)
    if (ui.tacticsOpen === true) {
      ui.tacticsOpen = false;
      if (ui.menuId === null) battle.renderBattle();
    }
    if (ui.menuId === null) return;
    ui.menuId = null;
    battle.renderBattle();
  }

  // Т.131: кнопка меню на ворогові. Постріл — одразу (ті самі перевірки й рядок, що тап-тап зведеного
  // режиму); «Граната» — зводить гранату з епіцентром на демоні: зона на полі, повторний тап по ньому — кидок.
  function enemyMenuAction(act: string): void {
    if (!battle.playerTurnActive() || !ui.mission || deps.autoBusy() || battle.animating()) return;
    const foe = ui.mission.state.units.find((x) => x.id === ui.menuId && x.alive);
    const sel = battle.selectedUnit();
    ui.menuId = null;
    if (!foe || !sel) {
      deps.renderAll();
      return;
    }
    if (act === 'grenade') {
      armItem('grenade');
      if (ui.itemMode === 'grenade') clickCell({ x: foe.pos.x, y: foe.pos.y });
      return;
    }
    if (act === 'snap' || act === 'aimed' || act === 'auto') fireAt(sel, foe, act);
  }

  function battleCanvasClick(ev: MouseEvent): void {
    clickCell(cellFromEvent(ev));
  }

  // Т.130 (кандидат 127): клік по картці смуги загону — те саме, що тап по бійцю
  // на полі (вибір; у зведеному гелі — ціль лікування); загиблий чи евакуйований — нічого.
  function squadCardClick(id: string): void {
    const u = ui.mission?.state.units.find((x) => x.id === id && x.side === 'player' && x.alive);
    if (u) clickCell({ x: u.pos.x, y: u.pos.y });
  }

  // вибір свого солдата (тап на полі, картка смуги загону, клавіша Q — Т.130)
  function selectOwn(u: Unit): void {
    ui.selectedId = u.id;
    ui.fireMode = null;
    ui.itemMode = null; // П11.6: новий солдат — зведення витратника скидаємо
    ui.hoverPath = null;
    ui.tapCell = null;
    ui.aimCell = null; // П6.14
    ui.menuId = null; // Т.131: вибір іншого бійця (тап, картка, Q) закриває меню на ворогові
    // п24.3 (ADR-0202): у збільшеному полі вибраний боєць — у полі зору з запасом у пів клітинки (картка, Q, тап)
    const cv = document.getElementById('battle') as HTMLCanvasElement | null;
    if (cv !== null) ui.view = revealCell(ui.view, u.pos, BCELL, cv.width, cv.height, ui.limits);
    battle.binfo(
      t('in.sel', {
        name: unitNameText(u.name),
        hp: u.hp,
        maxHp: u.maxHp,
        ap: u.ap,
        maxAp: u.maxAp,
        // п23.6 (аудит PR #561): цивільний без зброї — до синьої клітинки висадки і евакуація
        // п29.4 (ADR-0238): техномант «Ескорту» — до салатової рамки точки евакуації, без «Евакуації»
        tail:
          objectiveOf(ui.mission?.state ?? {}, 'escort')?.id === u.id
            ? t('in.sel.escort')
            : u.civilian === true
              ? t('in.sel.civilian')
              : t(u.robot ? 'in.sel.robot' : 'in.sel.hint'),
      }),
      true
    );
    deps.renderAll();
  }

  // Т.130 (рішення власника): Q — наступний живий боєць на полі по колу (порядок висадки);
  // лише вибір — і в зведеному гелі (там тап по союзнику — ціль лікування)
  function nextFighter(): void {
    if (!battle.playerTurnActive() || !ui.mission || deps.autoBusy()) return;
    const own = ui.mission.state.units.filter((x) => x.side === 'player' && x.alive && x.objective !== true); // п29.4: не генератор
    if (own.length === 0) return;
    const at = own.findIndex((x) => x.id === ui.selectedId);
    selectOwn(own[(at + 1) % own.length]);
  }

  // п24.3 (ADR-0202, рішення власника «А. Як у плані ADR-0200»): подвійний тап у клітинку першого тапу —
  // дія лише тоді, коли другий тап справді щось зробить; прев'ю ходу, дорожчого за AP (поза зоною ходу), —
  // ні: там подвійний тап масштабує (аудит PR #567)
  function tapTapPending(cell: Vec2): boolean {
    if (!sameCell(ui.tapCell, cell)) return false;
    const sel = battle.selectedUnit();
    if (ui.fireMode === null && ui.itemMode === null && sel !== undefined && ui.hoverPath !== null && ui.hoverAp > sel.ap) return false;
    return true;
  }

  function clickCell(cell: Vec2): void {
    if (!battle.playerTurnActive() || !ui.mission) return;
    if (deps.autoBusy()) return; // П13.3: триває авто-бій — бойовище не клікається
    const st = ui.mission.state;
    // п29.3 (ADR-0237 п. 4): невидимий привид для вводу не існує — клітинка порожня (ADR-0081)
    const u = st.units.find((x) => x.alive && x.pos.x === cell.x && x.pos.y === cell.y && !hiddenFrom(st, x, 'player'));

    // П11.6: у зведеному режимі гелю клік по СОЮЗНИКУ — ціль лікування
    // (тап-тап), а не вибір солдата; вибір у цьому режимі — лише через Esc.
    // п16.4: «Польова допомога» медика зведена — так само (ціль за правилом гелю); п73.3 — і «Оберіг» рунника
    // п29.4 (ADR-0238): генератор «Оборони» не вибирається — лише його стан
    if (u && u.objective === true && !aimsOwn(ui.itemMode)) {
      const turns = objectiveOf(st, 'defense')?.turns ?? 0;
      battle.binfo(t('in.generator', { name: unitNameText(u.name), hp: u.hp, maxHp: u.maxHp, turns, turn: st.turn }));
      deps.renderAll();
      return;
    }
    if (u && u.side === 'player' && !aimsOwn(ui.itemMode)) {
      selectOwn(u);
      return;
    }

    if (clickEnemyMenu(cell, u)) return;

    // Т.131: відкрите меню закриває клік повз (порожня клітинка, демон у тумані) — без іншої дії
    if (ui.menuId !== null) {
      closeMenu();
      return;
    }

    const sel = battle.selectedUnit();
    if (!sel) {
      battle.binfo(t('in.selectFirst'));
      return;
    }

    if (ui.itemMode === 'medkit' || ui.itemMode === 'aid') {
      clickHeal(st, sel, cell);
      return;
    }
    if (ui.itemMode === 'ward') {
      clickWard(st, sel, cell, u);
      return;
    }
    if (ui.itemMode === 'grenade') {
      clickGrenade(st, sel, cell, u);
      return;
    }
    if (ui.itemMode === 'blink' || ui.itemMode === 'skylark' || ui.itemMode === 'mole') {
      clickCellItem(st, sel, cell, ui.itemMode);
      return;
    }
    if (ui.itemMode === 'shell' || ui.itemMode === 'smoke' || ui.itemMode === 'web') {
      clickShellOrSmoke(st, sel, cell, u);
      return;
    }
    if (ui.itemMode === 'jet') {
      clickJet(st, sel, cell);
      return;
    }
    const ck = cell.x + ',' + cell.y;
    if (st.map.barrels?.has(ck) === true && battle.visibleCells().has(ck)) {
      clickBarrel(st, sel, cell);
      return;
    }
    if (u && u.side === 'alien' && battle.visibleCells().has(ck)) {
      clickAlien(st, sel, cell, u);
      return;
    }
    // ADR-0368 п. 41: видимий ворог на пастці — вище; без режиму пострілу тап — підказка й шлях на неї (clickMove)
    const mark = ui.fireMode === null ? null : cellMark(st, sel, cell);
    if (ui.fireMode !== null && mark !== null) {
      clickCellTarget(st, sel, cell, ui.fireMode, mark);
      return;
    }
    clickMove(st, sel, cell);
  }

  // Т.131 (кандидат 128): тап по ВИДИМОМУ демону без зведених режимів — меню на ворогові
  // (картка біля нього, src/ui/enemy-menu.ts) замість характеристик у #binfo (П14.4); повторний
  // тап по тому самому демону меню закриває. Туман не розкривається — невидима клітинка меню не
  // дає (ADR-0081). Поки грає анімація, картку не видно (renderEnemyMenu) — вона з'являється після
  // неї; характеристики — і в #binfo. Демон відображається на початку шляху ходу ШІ — клік шукає
  // за відображуваною позицією (displayedAlienAt).
  // п53.11 (Т.513): true — тап оброблено (меню відкрито чи закрито)
  function clickEnemyMenu(cell: Vec2, u: Unit | undefined): boolean {
    if (ui.fireMode !== null || ui.itemMode !== null || !battle.visibleCells().has(cell.x + ',' + cell.y)) return false;
    const a = u !== undefined && u.side === 'alien' ? u : battle.displayedAlienAt(cell);
    if (a !== undefined) {
      // аудит PR #444: демон, показаний на початку шляху ходу ШІ, фактично може стояти в тумані — меню лише на видимому
      const seen = battle.visibleCells().has(a.pos.x + ',' + a.pos.y);
      ui.menuId = ui.menuId === a.id || !seen ? null : a.id;
      if (ui.menuId !== null || !seen) {
        ui.hoverPath = null;
        ui.tapCell = null;
        battle.binfo(enemyInfo(a));
      }
      deps.renderAll();
      return true;
    }
    return false;
  }

  // П11.6 (ADR-0058): зведені витратники — тап-тап (дзеркало пострілу П6.14):
  // перший тап — підказка/прев'ю зони, повторний тап у ту саму ціль — дія.
  // п16.4 (ADR-0147 п. 11): «Польова допомога» — той самий тап-тап і ціль, що в гелю, без гелю
  function clickHeal(st: GameState, sel: Unit, cell: Vec2): void {
    const aid = ui.itemMode === 'aid';
    const what = aid ? t('in.heal.aid') : t('in.heal.gel');
    const tg = st.units.find((x) => x.alive && x.side === 'player' && x.pos.x === cell.x && x.pos.y === cell.y);
    if (!tg) {
      battle.binfo(t('in.heal.pick', { what }));
      return;
    }
    if (tg.objective === true) {
      battle.binfo(t('in.heal.generator')); // п29.4 (аудит PR #613)
      return;
    }
    if (tg.robot) {
      battle.binfo('✗ ' + ruleUiText({ code: aid ? 'robot.noEffect' : 'heal.robot', params: {} })); // ADR-0381 п. 28
      return;
    }
    if (distance(sel.pos, tg.pos) > 1) {
      battle.binfo(t('in.heal.far'));
      return;
    }
    if (tg.hp >= tg.maxHp) {
      battle.binfo(aid ? t('in.heal.unhurtAid') : t('in.heal.unhurtGel'));
      return;
    }
    if (ui.tapCell === null || ui.tapCell.x !== cell.x || ui.tapCell.y !== cell.y) {
      ui.tapCell = cell;
      const who = { name: unitNameText(tg.name), hp: tg.hp, maxHp: tg.maxHp };
      battle.binfo(
        aid
          ? t('in.heal.confirmAid', { ...who, n: aidAmount(st.roles?.[sel.id]?.spec, st.doctrine?.aid), ap: FIELD_AID_AP_COST })
          : t('in.heal.confirmGel', { ...who, n: HEAL_AMOUNT, ap: HEAL_AP_COST })
      );
      battle.renderBattle();
      return;
    }
    ui.itemMode = null;
    ui.tapCell = null;
    try {
      const prevLen = st.log.length;
      const res = aid ? fieldAid(st, sel.id, tg.id) : useMedkit(st, sel.id, tg.id);
      battle.enqueueAnims(prevLen);
      if (!battle.checkOutcome()) {
        const done = { name: unitNameText(sel.name), target: unitNameText(tg.name), n: res.healed, ap: sel.ap, maxAp: sel.maxAp };
        battle.binfo(aid ? t('in.heal.doneAid', done) : t('in.heal.doneGel', done));
        deps.renderAll();
      }
    } catch (e) {
      battle.binfo('✗ ' + errorText(e));
      deps.renderAll();
    }
    return;
  }

  // п73.3 (ADR-0340 п. 2–6, 18): «Оберіг» рунника — тап-тап по собі чи своєму; відмова цілі — кодом ядра, режим лишається.
  // Демон у тумані для вводу не існує — клітинка порожня (ADR-0081)
  function clickWard(st: GameState, sel: Unit, cell: Vec2, u: Unit | undefined): void {
    const tg = u !== undefined && (u.side === 'player' || battle.visibleCells().has(cell.x + ',' + cell.y)) ? u : undefined;
    if (tg === undefined) {
      battle.binfo(t('in.ward.pick', { r: CAST_RANGE }));
      return;
    }
    const block = roleWardTargetRule(sel, tg);
    if (block !== null) {
      battle.binfo('✗ ' + ruleUiText(block));
      return;
    }
    const n = wardAmount(st.roles?.[sel.id]?.spec);
    if (!sameCell(ui.tapCell, cell)) {
      ui.tapCell = cell;
      battle.binfo(t('in.ward.confirm', { name: unitNameText(tg.name), hp: tg.hp, maxHp: tg.maxHp, n, ap: ROLE_WARD_AP_COST }));
      battle.renderBattle();
      return;
    }
    ui.itemMode = null;
    ui.tapCell = null;
    try {
      const prevLen = st.log.length;
      castRoleWard(st, sel.id, tg.id);
      battle.enqueueAnims(prevLen);
      battle.binfo(t('in.ward.done', { name: unitNameText(sel.name), target: unitNameText(tg.name), n, ap: sel.ap, maxAp: sel.maxAp }));
    } catch (e) {
      battle.binfo('✗ ' + errorText(e));
    }
    deps.renderAll();
  }

  // П11.6 (ADR-0058): граната — епіцентр у будь-якій клітинці (юніт не потрібен),
  // дальність ≤6 і лінія кидка; зона — епіцентр + хрест (прев'ю після першого тапу).
  function clickGrenade(st: GameState, sel: Unit, cell: Vec2, u: Unit | undefined): void {
    // Т.121 (аудит): порожня клітинка під час анімації мовчить і для гранати — дальність і лінію
    // кидка рахувало б від клітинки, де оперативник зупиниться; клітинка з видимим юнітом — як і раніше
    // (свій оперативник сюди не доходить — тап по ньому вище вибирає його)
    const visibleUnit = u !== undefined && battle.visibleCells().has(cell.x + ',' + cell.y);
    if (battle.animating() && !visibleUnit) return;
    if (distance(sel.pos, cell) > GRENADE_RANGE) {
      battle.binfo(t('in.throw.far', { n: GRENADE_RANGE }));
      return;
    }
    if (!hasTerrainLine(st, sel.pos, cell)) {
      battle.binfo(t('in.throw.line'));
      return;
    }
    if (!sameCell(ui.tapCell, cell)) {
      // П6.14: той самий тап-тап
      ui.tapCell = cell;
      battle.binfo(t('in.gren.confirm', { ap: GRENADE_AP_COST }) + lootNote(st, sel, 'fuse'));
      battle.renderBattle();
      return;
    }
    ui.itemMode = null;
    ui.tapCell = null;
    try {
      const prevLen = st.log.length;
      const res = throwGrenade(st, sel.id, cell);
      battle.enqueueAnims(prevLen);
      if (!battle.checkOutcome()) {
        battle.binfo(t(`in.gren.done.${g(sel.name)}`, { name: unitNameText(sel.name), n: res.damage, ap: sel.ap, maxAp: sel.maxAp }));
        deps.renderAll();
      }
    } catch (e) {
      battle.binfo('✗ ' + errorText(e));
      deps.renderAll();
    }
    return;
  }

  // п29.10 (ADR-0244): снаряд «Грому» і «Димова шашка» — тап-тап у клітинку епіцентру, як граната (перевірки —
  // ті самі, що в launchShell / throwSmoke ядра); струмінь «Гейзера» — тап задає напрямок, повторний тап у той самий
  // напрямок — постріл
  function clickShellOrSmoke(st: GameState, sel: Unit, cell: Vec2, u: Unit | undefined): void {
    const visibleUnit = u !== undefined && battle.visibleCells().has(cell.x + ',' + cell.y);
    if (battle.animating() && !visibleUnit) return;
    const shell = ui.itemMode === 'shell';
    const web = ui.itemMode === 'web'; // п75.4 (ADR-0352 п. 18): ті самі перевірки, що в throwWeb ядра
    const range = shell ? (sel.weapon.launcher?.range ?? 0) : web ? GRENADE_RANGE : SMOKE_RANGE;
    if (distance(sel.pos, cell) > range) {
      battle.binfo(t(shell ? 'in.shell.far' : 'in.throw.far', { n: range }));
      return;
    }
    if (!hasTerrainLine(st, sel.pos, cell)) {
      battle.binfo(t(shell ? 'in.shell.line' : 'in.throw.line'));
      return;
    }
    if (shell && !battle.visibleCells().has(cell.x + ',' + cell.y)) {
      battle.binfo(t('in.shell.unseen'));
      return;
    }
    if (!sameCell(ui.tapCell, cell)) {
      ui.tapCell = cell;
      battle.binfo(
        shell
          ? t('in.shell.confirm', { ap: sel.weapon.launcher?.apCost ?? 0 }) + lootNote(st, sel, 'fuse')
          : web
            ? t('in.web.confirm', { n: WEB_TURNS, w: WEB_AP, ap: GRENADE_AP_COST })
            : t('in.smoke.confirm', { n: SMOKE_TURNS, ap: SMOKE_AP_COST })
      );
      battle.renderBattle();
      return;
    }
    ui.itemMode = null;
    ui.tapCell = null;
    try {
      const prevLen = st.log.length;
      if (shell) {
        const res = launchShell(st, sel.id, cell);
        battle.enqueueAnims(prevLen);
        if (!battle.checkOutcome())
          battle.binfo(
            t('in.shell.done', {
              name: unitNameText(sel.name),
              weapon: weaponNameText(sel.weapon.name),
              n: res.damage,
              left: shellsLeft(sel),
              ap: sel.ap,
              maxAp: sel.maxAp,
            })
          );
      } else {
        (web ? throwWeb : throwSmoke)(st, sel.id, cell);
        battle.enqueueAnims(prevLen);
        battle.binfo(
          t(web ? 'in.web.done' : `in.smoke.done.${g(sel.name)}`, { name: unitNameText(sel.name), ap: sel.ap, maxAp: sel.maxAp })
        );
      }
      deps.renderAll();
    } catch (e) {
      battle.binfo('✗ ' + errorText(e));
      deps.renderAll();
    }
    return;
  }

  // п75.4 (ADR-0352 п. 22): «Стрибок» — тап-тап у клітинку; відмова за видимим гравцеві, режим лишається. ADR-0366 п. 18:
  // так само «Жайвір» і (ADR-0368 п. 41) «Кріт»
  function clickCellItem(st: GameState, sel: Unit, cell: Vec2, item: 'blink' | Device): void {
    if (battle.animating()) return;
    const block = item === 'blink' ? blinkBlock(st, sel, cell, battle.visibleCells()) : DEVICE[item].block(st, sel, cell);
    if (block !== null) {
      battle.binfo('✗ ' + block);
      return;
    }
    if (!sameCell(ui.tapCell, cell)) {
      ui.tapCell = cell;
      battle.binfo(t(`in.${item}.confirm`, { ap: item === 'blink' ? BLINK_AP : DEVICE[item].ap }));
      battle.renderBattle();
      return;
    }
    ui.itemMode = null;
    ui.tapCell = null;
    ui.aimCell = null;
    try {
      const prevLen = st.log.length;
      (item === 'blink' ? useBlink : DEVICE[item].launch)(st, sel.id, cell);
      battle.enqueueAnims(prevLen);
      // «Кріт» під останнім ворогом у тумані й «Стрибок» на непомічену пастку вибухають одразу
      if (item !== 'skylark' && battle.checkOutcome()) return;
      battle.binfo(
        t(item === 'blink' ? 'in.blink.done' : `in.${item}.done.${g(sel.name)}`, {
          name: unitNameText(sel.name),
          ap: sel.ap,
          maxAp: sel.maxAp,
        })
      );
    } catch (e) {
      battle.binfo('✗ ' + errorText(e));
    }
    deps.renderAll();
  }

  function clickJet(st: GameState, sel: Unit, cell: Vec2): void {
    if (battle.animating()) return;
    const jet = sel.weapon.jet;
    const dir = jetDir(sel.pos, cell);
    const cells = dir === null || jet === undefined ? [] : jetCells(st, sel.pos, dir, jet.range);
    if (cells.length === 0) {
      battle.binfo(t('in.jet.pick'));
      return;
    }
    const prev = ui.tapCell === null ? null : jetDir(sel.pos, ui.tapCell);
    if (prev === null || dir === null || prev.x !== dir.x || prev.y !== dir.y) {
      ui.tapCell = cell;
      battle.binfo(t('in.jet.confirm', { n: cells.length, ap: sel.weapon.jet?.apCost ?? 0 }));
      battle.renderBattle();
      return;
    }
    ui.itemMode = null;
    ui.tapCell = null;
    try {
      const prevLen = st.log.length;
      const res = steamJet(st, sel.id, dir);
      battle.enqueueAnims(prevLen);
      if (!battle.checkOutcome())
        battle.binfo(
          t('in.jet.done', { name: unitNameText(sel.name), n: res.damage, hit: res.affected.length, ap: sel.ap, maxAp: sel.maxAp })
        );
      deps.renderAll();
    } catch (e) {
      battle.binfo('✗ ' + errorText(e));
      deps.renderAll();
    }
    return;
  }

  // п26.5 (ADR-0217; ADR-0216 п. 10): видима бочка «Промзони» — ціль пострілу: у зведеному режимі тап-тап,
  // як по ворогу (перші перевірки — ті самі, що в shootBarrel ядра); без режиму — підказка, як стріляти.
  function clickBarrel(st: GameState, sel: Unit, cell: Vec2): void {
    if (battle.animating()) return; // Т.121: дальність і лінія — від клітинки, де боєць ще не зупинився
    if (!ui.fireMode || ui.itemMode === 'precise') {
      battle.binfo(t('in.barrel.pick'));
      return;
    }
    clickCellTarget(st, sel, cell, ui.fireMode, 'barrel');
  }

  // Помічена «Пастка Розриву» чи (ADR-0379 п. 13: остання ціль на клітинці) Погляд Розриву, який зніме постріл; «Точний
  // постріл» — лише по ворогу
  function cellMark(st: GameState, sel: Unit, cell: Vec2): 'trap' | 'sight' | null {
    if (ui.itemMode === 'precise') return null;
    if (knownTrapAt(st, sel.side, cell) !== undefined) return 'trap';
    return riftSightAt(st, cell) ? 'sight' : null;
  }

  // Бочка, помічена «Пастка Розриву» (ADR-0368 п. 33) чи Погляд Розриву (ADR-0379 п. 13) у режимі пострілу: дальність, лінія, далі — підтвердження й постріл
  function clickCellTarget(st: GameState, sel: Unit, cell: Vec2, mode: ShotMode, at: CellTarget): void {
    if (battle.animating()) return;
    if (distance(sel.pos, cell) > sel.weapon.range) {
      battle.binfo(t(`in.${at}.far`, { n: sel.weapon.range }));
      return;
    }
    if (!hasLineOfSight(st, sel.pos, cell, sel.side)) {
      battle.binfo(t(`in.${at}.line`));
      return;
    }
    if (ui.tapCell === null || ui.tapCell.x !== cell.x || ui.tapCell.y !== cell.y) {
      ui.tapCell = cell;
      ui.aimCell = cell;
      ui.hoverPath = null;
      battle.binfo(
        t(`in.${at}.confirm`, {
          p: Math.round(calculateHitChance(sel, mode, undefined, undefined, shotBonus(st, sel)) * 100),
          mode: modeText(mode),
        })
      );
      battle.renderBattle();
      return;
    }
    fireAtCell(sel, cell, mode, at);
  }

  // ADR-0081: демон у тумані для вводу не існує — невидима клітинка поводиться
  // як порожня (гілка руху нижче), інакше підказка видає його позицію.
  function clickAlien(st: GameState, sel: Unit, cell: Vec2, u: Unit): void {
    // без режиму видимого демона вище обробляє меню на ворогові (Т.131; vibe-audit PR #444) — тут лише звуження типу
    if (!ui.fireMode) return;
    // П6.14: причини невалідної цілі — ті самі перевірки, що й assertCanFire ядра
    if (distance(sel.pos, u.pos) > sel.weapon.range) {
      battle.binfo(t('in.target.far', { n: sel.weapon.range }));
      return;
    }
    if (!hasLineOfSight(st, sel.pos, u.pos, sel.side)) {
      battle.binfo(t('in.target.line'));
      return;
    }
    // П6.14: тап-тап і для пострілу (дзеркало руху П6.4): перший тап — шанс
    // попадання біля клітинки, повторний тап у ту саму ціль — постріл.
    if (ui.tapCell === null || ui.tapCell.x !== cell.x || ui.tapCell.y !== cell.y) {
      ui.tapCell = cell;
      ui.aimCell = cell;
      ui.hoverPath = null;
      battle.binfo(
        t('in.target.confirm', {
          p: Math.round(calculateHitChance(sel, ui.fireMode, shotCover(st, sel, u), u.evade, shotBonus(st, sel)) * 100), // п20.2: з укриттям цілі; п22.6: «Тінь»
          mode: ui.itemMode === 'precise' ? t('in.precise') : modeText(ui.fireMode), // аудит PR #501
        }) + lootNote(st, sel, 'venom')
      );
      battle.renderBattle();
      return;
    }
    const mode = ui.fireMode;
    fireAt(sel, u, mode);
    return;
  }

  // ADR-0368 п. 41: підказка поміченої «Пастки Розриву»; ADR-0371 п. 44: ⚑ зі знаком «?»; ADR-0379 п. 17: Погляд Розриву; '' — нічого з цього
  function cellHint(st: GameState, sel: Unit, cell: Vec2): string {
    if (doubtfulRifts(st).some((c) => sameCell(c, cell))) return t('in.riftDoubt');
    if (riftSightAt(st, cell)) return t('in.sight.hint', { r: SKYLARK_VISION });
    if (knownTrapAt(st, sel.side, cell) === undefined) return '';
    return t('in.trap.hint', { min: GRENADE_DAMAGE[0], max: GRENADE_DAMAGE[1] });
  }

  function clickMove(st: GameState, sel: Unit, cell: Vec2): void {
    // порожня клітинка — тач-патерн (ADR-0027, П6.4): перший тап/клік — прев'ю
    // шляху (зелена лінія з ціною, AP вистачає; червона — ні), повторний тап/клік у ту
    // саму клітинку — хід. Один патерн для тачу і мишки.
    // Т.121 (рішення власника 22.11.2026, варіант А): поки грає анімація (рух, постріл,
    // граната), порожня клітинка мовчить — ні підказки «Шлях: N AP», ні ходу наосліп:
    // лінії й зони ще не видно, а ціна рахувалась би від клітинки, де оперативник зупиниться
    if (battle.animating()) return;
    ui.fireMode = null;
    if (ui.itemMode === 'precise') ui.itemMode = null; // п16.4: «Точний постріл» знято разом із режимом пострілу
    ui.aimCell = null; // П6.14: зведений режим знято — підказки прицілювання теж
    if (sel.turret && !sel.robot) {
      battle.binfo(t('in.turret')); // п18.4 (ADR-0156)
      return;
    }
    try {
      // ADR-0081: шлях планується за видимим — юніт у тумані його не перекриває
      const path = findPath(st, sel.pos, cell, undefined, battle.visibleCells());
      if (path === null) {
        ui.tapCell = null;
        battle.binfo(cellHint(st, sel, cell) || t('in.move.unreachable'));
        deps.renderAll();
        return;
      }
      const ap = pathApCost(path);
      ui.hoverPath = path;
      ui.hoverAp = ap;
      if (!sameCell(ui.tapCell, cell)) {
        // П6.14: той самий тап-тап
        // перший тап — лише прев'ю (Esc скасовує)
        ui.tapCell = cell;
        battle.binfo(
          cellHint(st, sel, cell) || (ap > sel.ap ? t('in.move.noApPreview', { n: ap, ap: sel.ap }) : t('in.move.preview', { n: ap }))
        );
        battle.renderBattle();
        return;
      }
      // повторний тап у ту саму клітинку — хід
      ui.tapCell = null;
      if (ap > sel.ap) {
        battle.binfo(t('in.move.noAp', { n: ap, ap: sel.ap }));
        battle.renderBattle();
        return;
      }
      const prevLen = st.log.length;
      // ADR-0081: на шляху виявився юніт із туману — рух закінчується перед ним
      const blocker = moveUnit(st, sel.id, path, true);
      battle.enqueueAnims(prevLen); // П6.8: хід по шляху (кроки логу об'єднуються)
      ui.follow = sel.id; // п41.5 (ADR-0279; 235 (д)): збільшене поле — камера за бійцем до кінця ходу
      ui.hoverPath = null;
      if (!battle.checkOutcome()) {
        const at = { name: unitNameText(sel.name), ap: sel.ap, maxAp: sel.maxAp };
        battle.binfo(blocker ? t('in.move.blocked', { ...at, blocker: unitNameText(blocker.name) }) : t('in.move.done', at));
        deps.renderAll();
      }
    } catch (e) {
      battle.binfo('✗ ' + errorText(e));
      deps.renderAll();
    }
  }

  // постріл (тап-тап зведеного режиму і кнопка меню на ворогові, Т.131)
  function fireAt(sel: Unit, u: Unit, mode: ShotMode): void {
    const st = ui.mission!.state;
    // п16.4: зведений «Точний постріл» — прицільний режим із міткою itemMode 'precise' (ADR-0147 п. 11)
    const precise = ui.itemMode === 'precise';
    ui.itemMode = null;
    ui.fireMode = null;
    ui.tapCell = null;
    ui.aimCell = null;
    try {
      const prevLen = st.log.length;
      if (precise) preciseShot(st, sel.id, u.id);
      else resolveAttack(st, sel.id, u.id, mode);
      battle.enqueueAnims(prevLen); // П6.8: трасер/спалах/смерть — з подій логу
      if (!battle.checkOutcome()) {
        battle.binfo(
          t(`in.fired.${g(sel.name)}`, {
            name: unitNameText(sel.name),
            mode: precise ? t('in.precise') : modeText(mode),
            ap: sel.ap,
            maxAp: sel.maxAp,
          })
        );
        deps.renderAll();
      }
    } catch (e) {
      battle.binfo('✗ ' + errorText(e));
      deps.renderAll();
    }
  }

  // п26.5 (ADR-0217): постріл по бочці чи пастці — як fireAt: зведений режим знято, анімації з подій логу
  function fireAtCell(sel: Unit, cell: Vec2, mode: ShotMode, at: CellTarget): void {
    const st = ui.mission!.state;
    ui.fireMode = null;
    ui.tapCell = null;
    ui.aimCell = null;
    try {
      const prevLen = st.log.length;
      const res = SHOOT_CELL[at](st, sel.id, cell, mode);
      battle.enqueueAnims(prevLen);
      if (!battle.checkOutcome()) {
        battle.binfo(
          t(`in.${at}.done`, {
            name: unitNameText(sel.name),
            mode: modeText(mode),
            res: t(
              res.hit ? (at === 'barrel' ? 'in.barrel.boom' : 'in.trap.cleared') : at === 'barrel' ? 'in.barrel.miss' : 'in.trap.miss'
            ),
            ap: sel.ap,
            maxAp: sel.maxAp,
          })
        );
        deps.renderAll();
      }
    } catch (e) {
      battle.binfo('✗ ' + errorText(e));
      deps.renderAll();
    }
  }

  const foeAt = (st: GameState, cell: Vec2): Unit | undefined =>
    st.units.find((x) => x.alive && x.side === 'alien' && x.pos.x === cell.x && x.pos.y === cell.y && !hiddenFrom(st, x, 'player'));

  // Видимий ворог на пастці має перевагу; ворог у тумані себе не видає — підказка та сама (ADR-0081)
  function hoverHint(st: GameState, sel: Unit, cell: Vec2): string {
    const onFoe = battle.visibleCells().has(cell.x + ',' + cell.y) && battle.displayedAlienAt(cell) !== undefined;
    return onFoe ? '' : cellHint(st, sel, cell);
  }

  function battleCanvasHover(ev: MouseEvent): void {
    if (!battle.playerTurnActive() || !ui.mission) return;
    // аудит PR #444: відкрите меню на ворогові — наведення нічого не міняє (клік повз лише закриває картку)
    if (ui.menuId !== null) return;
    const sel = battle.selectedUnit();
    if (!sel) return;
    const cell = cellFromEvent(ev);
    // П6.14: у зведеному режимі наведення на валідну ціль показує шанс біля
    // клітинки (плашка на канві); прев'ю шляху над ціллю не показуємо.
    if (ui.fireMode !== null) {
      const st0 = ui.mission.state;
      const seen = battle.visibleCells().has(cell.x + ',' + cell.y);
      const foe = seen ? foeAt(st0, cell) : undefined; // у тумані — не ціль, і пастки під собою не ховає (аудит PR #1347)
      // п26.5 (аудит PR #585): бочка «Промзони» — теж ціль наведення (мітка шансу)
      const barrel = foe === undefined && ui.itemMode !== 'precise' && ui.mission.state.map.barrels?.has(cell.x + ',' + cell.y) === true;
      const mark = foe === undefined && cellMark(st0, sel, cell) !== null; // ADR-0368, ADR-0379
      const valid =
        (mark || ((foe !== undefined || barrel) && seen)) &&
        distance(sel.pos, cell) <= sel.weapon.range &&
        hasLineOfSight(ui.mission.state, sel.pos, cell, sel.side);
      const next: Vec2 | null = valid ? cell : null;
      if (!sameCell(next, ui.aimCell)) {
        ui.aimCell = next;
        if (next !== null) ui.hoverPath = null;
        battle.renderBattle();
      }
    }
    // ADR-0366 п. 18: зона огляду «Жайвора» йде за вказівником; ADR-0368 п. 41: і хрест вибуху «Крота»
    if (ui.itemMode === 'skylark' || ui.itemMode === 'mole') {
      const next = DEVICE[ui.itemMode].block(ui.mission.state, sel, cell) === null ? cell : null;
      if (!sameCell(next, ui.aimCell)) {
        ui.aimCell = next;
        battle.renderBattle();
      }
    }
    // Т.45: поки зведено постріл, гранату чи гель, клік по клітинці — не хід: прев'ю шляху
    // не показуємо (як і зону ходу), підказку режиму в #binfo не переписуємо
    if (ui.fireMode !== null || ui.itemMode !== null) {
      if (ui.hoverPath !== null) {
        ui.hoverPath = null;
        battle.renderBattle();
      }
      return;
    }
    // Т.121: під час анімації наведення нічого не міняє — ні шляху, ні #binfo (як і тап); шлях,
    // наведений до анімації, з'являється знову з її кінцем (аудит: обнулення лишало tapCell без лінії)
    if (battle.animating()) return;
    if (cell.x === sel.pos.x && cell.y === sel.pos.y) {
      if (ui.hoverPath !== null) {
        ui.hoverPath = null;
        battle.renderBattle();
      }
      return;
    }
    const path = sel.turret && !sel.robot ? null : findPath(ui.mission.state, sel.pos, cell, undefined, battle.visibleCells()); // ADR-0081; п18.4: турель — без прев'ю
    const hint = deps.autoBusy() ? '' : hoverHint(ui.mission.state, sel, cell);
    if (hint !== '') battle.binfo(hint);
    if (samePath(path, ui.hoverPath)) return; // без перемальовки на кожен піксель
    ui.hoverPath = path;
    ui.hoverAp = path ? pathApCost(path) : 0;
    // Т.45: в авто-бої прев'ю малюється, але рядок #binfo лишається за авто-боєм
    if (path && !deps.autoBusy() && hint === '') {
      if (ui.hoverAp > sel.ap) battle.binfo(t('in.hover.noAp', { n: ui.hoverAp, ap: sel.ap }));
      else battle.binfo(t('in.hover.path', { n: ui.hoverAp }));
    }
    battle.renderBattle();
  }

  function battleCanvasLeave(): void {
    // П6.14: aimCell — лише наведення; тап-тап тримає підказку у tapCell
    if (ui.hoverPath !== null || ui.aimCell !== null) {
      ui.hoverPath = null;
      ui.aimCell = null;
      battle.renderBattle();
    }
  }

  // Т.46 (рішення власника 16.11.2026): старт авто-бою знімає зведений постріл
  // і витратник — плитка не лишається зведеною ні під час авто-бою, ні після
  // «Стоп». Перший тап тап-тапу і плашка шансу скидаються завжди, і без режиму:
  // інакше після «Стоп» один тап у стару клітинку виконав би хід без прев'ю
  // (знайшов аудит). Вибір оперативника і шлях під курсором не чіпаємо; #binfo
  // пише сам драйвер, поле малюють його перший крок і обробник плитки.
  function disarm(): void {
    ui.menuId = null; // Т.131: старт авто-бою закриває меню на ворогові
    ui.fireMode = null;
    ui.itemMode = null;
    ui.tapCell = null;
    ui.aimCell = null;
    ui.tacticsOpen = false; // п29.10: і картку «Тактика»
  }

  function armFire(mode: ShotMode): void {
    if (!battle.playerTurnActive() || !ui.mission) return;
    if (deps.autoBusy()) return; // П13.3: триває авто-бій — керування заблоковано
    closeMenu(); // Т.131: дія тулбара чи клавіша закриває меню на ворогові
    const sel = battle.selectedUnit();
    if (!sel) {
      battle.binfo(t('in.clickFirst'));
      return;
    }
    // П6.14: без достатку AP режим не зводиться — кнопка приглушена, гаряча
    // клавіша дає ту саму відмову з причиною (фідбек не розходиться з кнопками).
    // п20.4 (EARS 6): режим, якого зброя не має, не зводиться — та сама відмова, що на плитці
    if (!weaponHasMode(sel.weapon, mode)) {
      battle.binfo(t('in.arm.noMode', { weapon: weaponNameText(sel.weapon.name), mode: modeText(mode) }));
      return;
    }
    const cost = sel.weapon.modes[mode].apCost;
    if (sel.ap < cost) {
      battle.binfo(t('in.arm.noAp', { mode: modeText(mode), cost, ap: sel.ap }));
      return;
    }
    ui.fireMode = mode;
    // п16.4: звичайний режим замість «Точного пострілу»; п73.3 (аудит PR #1197) — і замість «Оберегу», допомоги, гелю чи
    // гранати: інакше світяться дві плитки, а тап по демону йде в стару дію, не в постріл
    ui.itemMode = null;
    ui.tapCell = null; // П6.14: нове зведення — ціль обираємо заново (тап-тап з нуля)
    ui.aimCell = null;
    // п20.5 (кандидат 202 а; рішення власника «А. Прибрати шанс»): шанс без цілі — без укриття, тож у рядку його немає
    battle.binfo(t('in.arm.ready', { mode: modeText(mode), cost }));
    battle.renderBattle();
  }

  // п16.4 (ADR-0147 п. 3, 11; рішення власника «А»): плитка «Роль» і клавіша R — дія ролі вибраного.
  // «Ривок» — одразу; «Точний постріл», «Польова допомога» й «Оберіг» (п73.3) зводяться, далі тап-тап по цілі.
  // Недоступна дія — причина з roleActionRule ядра (EARS 6), без винятку.
  function useRole(): void {
    if (!battle.playerTurnActive() || !ui.mission) return;
    if (deps.autoBusy()) return; // П13.3: триває авто-бій — керування заблоковано
    if (battle.animating()) return; // аудит PR #501: як плитка — під час анімації дія ролі не діє
    closeMenu(); // Т.131
    const st = ui.mission.state;
    const sel = battle.selectedUnit();
    if (!sel) {
      battle.binfo(t('in.clickFirst'));
      return;
    }
    const role = st.roles?.[sel.id]?.role;
    if (role === undefined) {
      battle.binfo(t('in.role.none', { name: unitNameText(sel.name) }));
      return;
    }
    const block = roleActionRule(st, sel.id, role);
    if (block !== null) {
      battle.binfo('✗ ' + ruleUiText(block));
      return;
    }
    if (role === 'assault') {
      ui.fireMode = null;
      ui.itemMode = null;
      ui.tapCell = null;
      ui.aimCell = null;
      const prevLen = st.log.length;
      useDash(st, sel.id);
      battle.enqueueAnims(prevLen);
      battle.binfo(t('in.role.dash', { name: unitNameText(sel.name), ap: sel.ap, maxAp: sel.maxAp }));
      deps.renderAll();
      return;
    }
    ui.tapCell = null;
    ui.aimCell = null;
    if (role === 'sniper') {
      ui.fireMode = 'aimed';
      ui.itemMode = 'precise';
      // п20.5: як рядок зведення режиму (рішення власника «А. Прибрати шанс») — шанс лише біля цілі, з укриттям
      battle.binfo(t('in.role.precise', { desc: sniperDesc(st.roles?.[sel.id]?.spec) }));
    } else if (role === 'runesmith') {
      ui.fireMode = null;
      ui.itemMode = 'ward'; // п73.3 (ADR-0340 п. 18)
      battle.binfo(t('in.role.ward', { r: CAST_RANGE, n: wardAmount(st.roles?.[sel.id]?.spec), ap: ROLE_WARD_AP_COST }));
    } else {
      ui.fireMode = null;
      ui.itemMode = 'aid';
      battle.binfo(t('in.role.aid', { n: aidAmount(st.roles?.[sel.id]?.spec, st.doctrine?.aid), ap: FIELD_AID_AP_COST }));
    }
    battle.renderBattle();
  }

  // п22.7 (ADR-0189, рішення власника «А. Плитка «Стимул»»): плитка «Стимул» і клавіша S — «Стимулятор» вибраного
  // одразу (0 AP); недоступний — причина з stimRule ядра.
  function useStimSelected(): void {
    if (!battle.playerTurnActive() || !ui.mission) return;
    if (deps.autoBusy()) return; // П13.3: триває авто-бій — керування заблоковано
    if (battle.animating()) return; // як плитка ролі — під час анімації дія не діє
    closeMenu();
    const st = ui.mission.state;
    const sel = battle.selectedUnit();
    if (!sel) {
      battle.binfo(t('in.clickFirst'));
      return;
    }
    const block = stimRule(st, sel.id);
    if (block !== undefined) {
      battle.binfo('✗ ' + ruleUiText(block));
      return;
    }
    ui.fireMode = null;
    ui.itemMode = null;
    ui.tapCell = null;
    ui.aimCell = null;
    const prevLen = st.log.length;
    useStim(st, sel.id);
    battle.enqueueAnims(prevLen);
    battle.binfo(t('in.stim.done', { name: unitNameText(sel.name), ap: sel.ap, maxAp: sel.maxAp }));
    deps.renderAll();
  }

  // п33.5 (Т.347; рішення власника): «Заряд» — боєць на клітинці незакладеного заряду «Диверсії», PLANT_AP_COST.
  // Рядок у #binfo — той самий, що в журналі (рядки charge_planted), без значка; відмова — назва плитки й погоджена
  // причина під нею (аудит PR: без нових речень). Поза «Диверсією» клавіша C нічого не робить.
  // ADR-0381 п. 23: заряд і уламок — клавішею C; плитки в робота немає
  function robotRefused(sel: Unit): boolean {
    if (sel.robot) battle.binfo('✗ ' + ruleUiText({ code: 'robot.goal', params: {} }));
    return sel.robot === true;
  }

  function plantSelected(): void {
    if (ui.mission && objectiveOf(ui.mission.state, 'shard') !== undefined) return pickSelected();
    if (!battle.playerTurnActive() || !ui.mission || objectiveOf(ui.mission.state, 'sabotage') === undefined) return;
    if (deps.autoBusy()) return; // П13.3: триває авто-бій — керування заблоковано
    if (battle.animating()) return;
    closeMenu();
    const st = ui.mission.state;
    const sel = battle.selectedUnit();
    if (!sel) {
      battle.binfo(t('in.clickFirst'));
      return;
    }
    if (robotRefused(sel)) return;
    const why = plantBlock(st, sel);
    if (why !== null) {
      const ritual = objectiveOf(st, 'sabotage')?.ritual !== undefined; // п36.7: фінал «Зірвати ритуал»
      if (why !== 'none')
        battle.binfo(
          t(ritual ? 'in.plant.circle' : 'in.plant.charge', {
            why: why === 'ap' ? t('in.plant.ap') : ritual ? t('tile.notCircle') : t('tile.notCharge'),
          })
        );
      return;
    }
    disarm();
    const prevLen = st.log.length;
    plantCharge(st, sel.id);
    battle.enqueueAnims(prevLen);
    const sab = objectiveOf(st, 'sabotage');
    const left = sab?.planted.filter((p) => !p).length ?? 0;
    battle.binfo(
      sab?.ritual !== undefined
        ? t('in.plant.circleDone', { n: left }) // п36.7 (рішення власника на картці п36.7)
        : left > 0
          ? t('in.plant.done', { name: unitNameText(sel.name), n: left })
          : t('in.plant.last', { name: unitNameText(sel.name), n: SABOTAGE_FUSE })
    );
    battle.checkOutcome();
    deps.renderAll();
  }

  // п63.3 (Т.616, ADR-0323 п. 14; картка власника п63.3): «Підібрати уламок» — та сама плитка й клавіша C, що «Заряд».
  // Рядок у #binfo — той самий, що в журналі (shard_pick), без значка; відмова — назва плитки й причина під нею.
  function pickSelected(): void {
    if (!battle.playerTurnActive() || !ui.mission || deps.autoBusy() || battle.animating()) return;
    closeMenu();
    const st = ui.mission.state;
    const sel = battle.selectedUnit();
    if (!sel) {
      battle.binfo(t('in.clickFirst'));
      return;
    }
    if (robotRefused(sel)) return;
    const why = shardBlock(st, sel);
    if (why !== null) {
      if (why !== 'none') battle.binfo(t('tile.pick') + ' — ' + (why === 'ap' ? t('in.plant.ap') : t('tile.notShard')));
      return;
    }
    disarm();
    const prevLen = st.log.length;
    pickShard(st, sel.id);
    battle.enqueueAnims(prevLen);
    battle.binfo(t('jl.shardPick', { name: unitNameText(sel.name) }).replace(/^◇ /, ''));
    battle.checkOutcome();
    deps.renderAll();
  }

  function armOverwatch(): void {
    if (!battle.playerTurnActive() || !ui.mission) return;
    if (deps.autoBusy()) return; // П13.3: триває авто-бій — керування заблоковано
    closeMenu(); // Т.131: дія тулбара чи клавіша закриває меню на ворогові
    const sel = battle.selectedUnit();
    if (!sel) {
      battle.binfo(t('in.clickFirst'));
      return;
    }
    // П6.14: та сама перевірка AP, що й у кнопки (підказка причини в binfo)
    if (sel.ap < OVERWATCH_AP_COST) {
      battle.binfo(t('in.ow.noAp', { cost: OVERWATCH_AP_COST, ap: sel.ap }));
      return;
    }
    try {
      const prevLen = ui.mission.state.log.length;
      setOverwatch(ui.mission.state, sel.id);
      ui.itemMode = null; // аудит PR #1237: зведений виріб (граната, «Стрибок») — AP на нього вже може бракувати
      ui.tapCell = null;
      ui.aimCell = null; // аудит PR #1333: клітинка наведення «Жайвора» чи «Крота» — теж
      battle.enqueueAnims(prevLen); // П6.8: спалах дозору
      battle.binfo(t('in.ow.done', { name: unitNameText(sel.name), ap: sel.ap, maxAp: sel.maxAp }));
    } catch (e) {
      battle.binfo('✗ ' + errorText(e));
    }
    battle.renderBattle();
  }

  function endPlayerTurn(): void {
    if (!battle.playerTurnActive() || !ui.mission) return;
    if (deps.autoBusy()) return; // П13.3: триває авто-бій — хід веде політика ядра
    ui.hoverPath = null;
    ui.menuId = null; // Т.131
    ui.fireMode = null;
    ui.itemMode = null; // П11.6
    ui.tacticsOpen = false; // п29.10
    ui.tapCell = null;
    ui.aimCell = null; // П6.14
    try {
      const prevLen = ui.mission.state.log.length;
      endTurn(ui.mission.state); // передати хід прибульцям (aliensTurn очікує їхній хід)
      const actions = aliensTurn(ui.mission.state); // синхронно, одним кліком (5.1.4)
      battle.enqueueAnims(prevLen); // П6.8: відтворення ходу прибульців поверх фінального стану
      if (!battle.checkOutcome(true)) {
        // Т.33: плашка ходу демонів, потім підсумок і ця підказка
        battle.alienTurnDone(prevLen, t('in.alienDone', { n: actions, turn: ui.mission.state.turn }));
        deps.renderAll();
      }
    } catch (e) {
      battle.binfo(t('in.aiError', { msg: (e as Error).message }));
      deps.renderAll();
    }
  }

  // ADR-0027 (П6.4): Esc — скасовує спершу зведений режим пострілу,
  // за його відсутності — вибір солдата (разом із прев'ю шляху).
  // П11.6: зведений витратник скасовується тим самим правилом (перший Esc).
  function cancelSelection(): void {
    if (!ui.mission) return;
    // Т.131: Esc спершу закриває меню на ворогові (вибір бійця лишається)
    if (ui.menuId !== null) {
      closeMenu();
      return;
    }
    if (ui.tacticsOpen === true && ui.itemMode === null) {
      ui.tacticsOpen = false; // п29.10: Esc закриває картку «Тактика»
      battle.renderBattle();
      return;
    }
    if (ui.fireMode !== null || ui.itemMode !== null) {
      const wasFire = ui.fireMode !== null;
      const wasRole = roleArmed(ui.itemMode); // п16.4
      ui.fireMode = null;
      ui.itemMode = null;
      ui.tapCell = null;
      ui.aimCell = null; // П6.14
      battle.binfo(wasRole ? t('in.cancel.role') : wasFire ? t('in.cancel.fire') : t('in.cancel.item'));
      battle.renderBattle();
      return;
    }
    if (ui.selectedId !== null || ui.hoverPath !== null) {
      ui.selectedId = null;
      ui.hoverPath = null;
      ui.tapCell = null;
      ui.aimCell = null; // П6.14
      battle.binfo(t('in.cancel.sel'));
      battle.renderBattle();
    }
  }

  // П11.6 (ADR-0058): зведення витратника — клавіша M (гель) / G (граната)
  // або кнопка. Перевірки — ті самі, що й у кнопок (фідбек не розходиться,
  // патерн П6.14): без солдата/предмета/AP — відмова з причиною.
  function armItem(mode: 'medkit' | 'grenade'): void {
    if (!battle.playerTurnActive() || !ui.mission) return;
    if (deps.autoBusy()) return; // П13.3: триває авто-бій — керування заблоковано
    closeMenu(); // Т.131: дія тулбара чи клавіша закриває меню на ворогові
    const sel = battle.selectedUnit();
    if (!sel) {
      battle.binfo(t('in.clickFirst'));
      return;
    }
    const has = ui.mission.state.items?.[sel.id]?.[mode] ?? false;
    if (!has) {
      battle.binfo(t(mode === 'medkit' ? 'in.item.noGel' : 'in.item.noGrenade', { name: unitNameText(sel.name) }));
      return;
    }
    const cost = mode === 'medkit' ? HEAL_AP_COST : GRENADE_AP_COST;
    if (sel.ap < cost) {
      battle.binfo(t(mode === 'medkit' ? 'in.item.noApHeal' : 'in.item.noApThrow', { cost, ap: sel.ap }));
      return;
    }
    ui.fireMode = null;
    ui.itemMode = mode;
    ui.tapCell = null;
    ui.aimCell = null;
    battle.binfo(
      mode === 'medkit'
        ? t('in.item.gel', { n: HEAL_AMOUNT, ap: HEAL_AP_COST })
        : t('in.item.grenade', { n: GRENADE_RANGE, ap: GRENADE_AP_COST })
    );
    battle.renderBattle();
  }

  function armMedkit(): void {
    armItem('medkit');
  }

  function armGrenade(): void {
    armItem('grenade');
  }

  // п29.10 (ADR-0244): спільні перевірки зведення — хід гравця, не авто-бій, є вибраний; закриває меню і картку
  function armable(): Unit | null {
    if (!battle.playerTurnActive() || !ui.mission) return null;
    if (deps.autoBusy()) return null;
    closeMenu();
    const sel = battle.selectedUnit();
    if (!sel) {
      battle.binfo(t('in.clickFirst'));
      return null;
    }
    return sel;
  }

  function armMode(mode: 'shell' | 'jet' | 'smoke' | 'web' | 'blink' | Device, text: string): void {
    ui.fireMode = null;
    ui.itemMode = mode;
    ui.tapCell = null;
    ui.aimCell = null;
    ui.tacticsOpen = false;
    battle.binfo(text);
    battle.renderBattle();
  }

  // п29.10 (ADR-0244; рішення власника «Плитка зброї + «Тактика»»): важка зброя вибраного — снаряд чи струмінь
  function armHeavy(): void {
    const sel = armable();
    if (sel === null) return;
    const l = sel.weapon.launcher;
    const j = sel.weapon.jet;
    if (l !== undefined) {
      const weapon = weaponNameText(sel.weapon.name);
      if (shellsLeft(sel) <= 0) return battle.binfo(t('in.hv.empty', { name: unitNameText(sel.name), weapon }));
      if (sel.ap < l.apCost) return battle.binfo(t('in.hv.noApShell', { cost: l.apCost, ap: sel.ap }));
      return armMode('shell', t('in.hv.shell', { weapon, n: l.range, ap: l.apCost }));
    }
    if (j !== undefined) {
      if (sel.ap < j.apCost) return battle.binfo(t('in.hv.noApJet', { cost: j.apCost, ap: sel.ap }));
      return armMode('jet', t('in.hv.jet', { weapon: weaponNameText(sel.weapon.name), ap: j.apCost }));
    }
    battle.binfo(t('in.hv.none', { name: unitNameText(sel.name) }));
  }

  function toggleTactics(): void {
    if (!battle.playerTurnActive() || !ui.mission || deps.autoBusy()) return;
    closeMenu();
    ui.tacticsOpen = ui.tacticsOpen !== true; // з роботом картку закриває renderGearTiles
    battle.renderBattle();
  }

  function armSmoke(): void {
    const sel = armable();
    if (sel === null) return;
    const has = ui.mission?.state.items?.[sel.id]?.smoke;
    if (has !== true) return battle.binfo(t(has === false ? 'in.smoke.spent' : 'in.smoke.none', { name: unitNameText(sel.name) }));
    if (sel.ap < SMOKE_AP_COST) return battle.binfo(t('in.item.noApThrow', { cost: SMOKE_AP_COST, ap: sel.ap }));
    armMode('smoke', t('in.smoke.arm', { n: SMOKE_RANGE, ap: SMOKE_AP_COST }));
  }

  // п75.4 (ADR-0352 п. 11, 22): виріб зі здобичі — «Тенета» чи «Стрибок»
  function armLoot(id: 'web' | 'blink'): void {
    const sel = armable();
    if (sel === null) return;
    const it = ui.mission?.state.items?.[sel.id];
    const item = itemText(id);
    if (it?.loot !== id) return battle.binfo(t('in.loot.none', { name: unitNameText(sel.name), item }));
    if (it.lootUsed === true) return battle.binfo('✗ ' + ruleUiText({ code: `${id}.used`, params: {} }));
    const cost = id === 'web' ? GRENADE_AP_COST : BLINK_AP;
    if (sel.ap < cost) return battle.binfo(t(id === 'web' ? 'in.item.noApThrow' : 'in.blink.noAp', { cost, ap: sel.ap }));
    armMode(id, id === 'web' ? t('in.web.arm', { n: GRENADE_RANGE, ap: cost }) : t('in.blink.arm', { n: BLINK_RANGE, ap: cost }));
  }

  // ADR-0366 п. 10, 18; ADR-0368 п. 17, 41: «Жайвір» і «Кріт» — відмови словами ядра
  function armDevice(item: Device): void {
    const sel = armable();
    if (sel === null) return;
    const has = ui.mission?.state.items?.[sel.id]?.[item];
    if (has !== true)
      return battle.binfo('✗ ' + ruleUiText({ code: has === false ? `${item}.used` : `${item}.none`, params: { name: sel.name } }));
    const { ap, range } = DEVICE[item];
    if (sel.ap < ap) return battle.binfo('✗ ' + ruleUiText({ code: `${item}.ap`, params: {} }));
    armMode(item, t(`in.${item}.arm`, { range, ap }));
  }

  function useJammerSelected(): void {
    const sel = armable();
    if (sel === null || !ui.mission) return;
    const st = ui.mission.state;
    const has = st.items?.[sel.id]?.jammer;
    if (has !== true) return battle.binfo(t(has === false ? 'in.jam.spent' : 'in.jam.none', { name: unitNameText(sel.name) }));
    if (sel.ap < JAM_AP_COST) return battle.binfo(t('in.jam.noAp', { cost: JAM_AP_COST, ap: sel.ap }));
    ui.fireMode = null;
    ui.itemMode = null;
    ui.tapCell = null;
    ui.tacticsOpen = false;
    try {
      const prevLen = st.log.length;
      // аудит PR #619: туман не видає ворогів — лічимо лише видимих заглушених (як рядок журналу п29.9)
      const vis = battle.visibleCells();
      const hit = useJammer(st, sel.id).filter((id) => {
        const foe = st.units.find((x) => x.id === id);
        return foe !== undefined && vis.has(foe.pos.x + ',' + foe.pos.y) && !hiddenFrom(st, foe, 'player');
      });
      battle.enqueueAnims(prevLen);
      const jam = { name: unitNameText(sel.name), r: JAM_RADIUS, ap: sel.ap, maxAp: sel.maxAp };
      battle.binfo(hit.length === 0 ? t('in.jam.miss', jam) : t('in.jam.hit', { ...jam, n: hit.length }));
    } catch (e) {
      battle.binfo('✗ ' + errorText(e));
    }
    deps.renderAll();
  }

  // Т.71 (ADR-0075, рішення власника 18.11.2026): «Евакуація» — плитка тулбара і клавіша V.
  // Останнього оперативника на полі — лише після вікна підтвердження: бій закінчиться без премії.
  function evacuateSelected(): void {
    if (!battle.playerTurnActive() || !ui.mission) return;
    if (deps.autoBusy()) return; // П13.3: триває авто-бій — керування заблоковано
    closeMenu(); // Т.131: дія тулбара чи клавіша закриває меню на ворогові
    const sel = battle.selectedUnit();
    if (!sel) {
      battle.binfo(t('in.clickFirst'));
      return;
    }
    const why = evacBlockReason(ui.mission.state, sel);
    if (why !== null) {
      evacRefused(why, sel.ap);
      return;
    }
    // п23.6 (аудит PR #561): останній — серед бійців; цивільні «Порятунку» бій без бійців не тримають
    // п29.4 (аудит PR #613): генератор «Оборони» — не боєць
    // ADR-0381 п. 22: робот бою без бійців теж не тримає
    const onField = ui.mission.state.units.filter((u) => isFighter(u) && u.alive).length;
    if (isFighter(sel) && onField === 1) deps.confirmLastEvac(sel.name, () => evacuateNow(sel.id));
    else evacuateNow(sel.id);
  }

  function evacRefused(why: 'cell' | 'ap' | 'escort' | 'none', ap: number): void {
    battle.binfo(
      why === 'none'
        ? t('in.evac.none') // п30.7 (ADR-0252, аудит PR #628)
        : why === 'escort'
          ? t('in.evac.escort') // п29.4 (аудит PR #613)
          : why === 'cell'
            ? t('in.evac.cell')
            : t('in.evac.noAp', { cost: EVAC_AP_COST, ap })
    );
  }

  function evacuateNow(id: string): void {
    if (!battle.playerTurnActive() || !ui.mission || deps.autoBusy()) return;
    const state = ui.mission.state;
    // Т.71 (аудит): між вікном і «Евакуювати» стан міг змінитись — перевірки ще раз
    const u = state.units.find((x) => x.id === id && x.alive);
    const why = u === undefined ? null : evacBlockReason(state, u);
    if (u === undefined || why !== null) {
      if (u !== undefined && why !== null) evacRefused(why, u.ap);
      deps.renderAll();
      return;
    }
    try {
      const prevLen = state.log.length;
      const { unit } = evacuate(state, id);
      ui.selectedId = null;
      ui.hoverPath = null;
      disarm();
      battle.enqueueAnims(prevLen);
      if (!battle.checkOutcome()) {
        const left = state.units.filter((u) => u.side === 'player' && u.alive && u.objective !== true && !u.robot).length; // п29.4: без генератора
        battle.binfo(unit.robot ? t('jl.robotOut').replace(/^⛭ /, '') : t('in.evac.done', { name: unitNameText(unit.name), n: left }));
      }
    } catch (e) {
      battle.binfo('✗ ' + errorText(e));
    }
    deps.renderAll();
  }

  // ADR-0027 (П6.4): гарячі клавіші керування боєм — 1/2/3 (режими пострілу),
  // O (дозор), E (кінець ходу), Esc (скасувати). Ключ — за ev.code
  // (фізична клавіша, незалежно від розкладки), цифри — ще й за ev.key.
  // П11.6 (ADR-0058): M (гель), G (граната) — рішення власника серії П11.6.
  // Поля вводу (сід) клавіші не перехоплюють — подія з них ігнорується.
  function isTypingTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
  }

  // eslint-disable-next-line complexity -- Т.503 (п53.2): наявна функція, виняток ADR-0294
  function onKeyDown(ev: KeyboardEvent): void {
    if (isTypingTarget(ev.target)) return;
    if (deps.overlayOpen()) return; // Т.73: під відкритим вікном клавіші бою не діють
    // Т.117: пробіл або Esc під час плашки «діють» — пропуск анімацій ходу демонів, інших дій ця клавіша не робить.
    // Аудит: автоповтор утриманої клавіші не прибирає підсумок; фокус знято — відпускання пробілу не натисне кнопку («Авто»)
    if (ev.key === ' ' || ev.key === 'Escape') {
      if (ev.repeat) {
        ev.preventDefault();
        return;
      }
      if (battle.skipAlienTurn()) {
        ev.preventDefault();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        return;
      }
    }
    // п26.3 (ADR-0215; рішення власника «P»): P — перемикач «Позиції», як плитка: підсумок ходу демонів не прибирає
    // (аудит PR #583); утримана P і Ctrl/Alt/Meta+P (друк) плитку не перемикають (урок Т.117)
    if (ev.code === 'KeyP') {
      if (!ev.repeat && !ev.ctrlKey && !ev.altKey && !ev.metaKey && ui.mission) deps.togglePosition?.();
      return;
    }
    // Т.33: клавіша дії прибирає підсумок ходу демонів; Т.116: під час авто-бою — ні (підсумок до наступного ходу демонів)
    if (!deps.autoBusy()) battle.dismissTurnPlate();
    if (FIGHTER_KEYS.has(ev.code) && battle.selectedUnit()?.robot) return; // ADR-0381 п. 20: плиток цих у робота немає
    if (ev.code === 'Digit1' || ev.key === '1') armFire('snap');
    else if (ev.code === 'Digit2' || ev.key === '2') armFire('aimed');
    else if (ev.code === 'Digit3' || ev.key === '3') armFire('auto');
    else if (ev.code === 'KeyO') armOverwatch();
    else if (ev.code === 'KeyM') armMedkit();
    else if (ev.code === 'KeyG') armGrenade();
    else if (ev.code === 'KeyH' || ev.code === 'KeyD') {
      // п29.10 (ADR-0244; аудит PR #619): Ctrl/Alt/Meta+H / D (історія, закладка) дії не зводять (урок Т.117)
      if (!ev.ctrlKey && !ev.altKey && !ev.metaKey) (ev.code === 'KeyH' ? armHeavy : armSmoke)();
    } else if (ev.code === 'KeyT' || ev.code === 'KeyB') {
      // п75.4: Ctrl/Alt/Meta+T / B (нова вкладка, закладки) дії не зводять
      if (!ev.ctrlKey && !ev.altKey && !ev.metaKey) armLoot(ev.code === 'KeyT' ? 'web' : 'blink');
    } else if (ev.code === 'KeyF' || ev.code === 'KeyX') {
      // Ctrl/Meta+F — пошук на сторінці, Ctrl/Meta+X — вирізати
      if (!ev.ctrlKey && !ev.altKey && !ev.metaKey) armDevice(ev.code === 'KeyF' ? 'skylark' : 'mole');
    } else if (ev.code === 'KeyJ') {
      // п29.10: утримана J і Ctrl/Alt/Meta+J «Глушник» не вмикають (урок Т.117)
      if (!ev.repeat && !ev.ctrlKey && !ev.altKey && !ev.metaKey) useJammerSelected();
    } else if (ev.code === 'KeyR') {
      // п16.4 (аудит PR #501): утримана R і Ctrl/Alt/Meta+R (перезавантаження) дії ролі не роблять (урок Т.117)
      if (!ev.repeat && !ev.ctrlKey && !ev.altKey && !ev.metaKey) useRole();
    } else if (ev.code === 'KeyS') {
      // п22.7: утримана S і Ctrl/Alt/Meta+S «Стимулятор» не вживають (урок Т.117)
      if (!ev.repeat && !ev.ctrlKey && !ev.altKey && !ev.metaKey) useStimSelected();
    } else if (ev.code === 'KeyV')
      evacuateSelected(); // Т.71 (ADR-0075)
    else if (ev.code === 'KeyC') {
      // п33.5 (Т.347): утримана C і Ctrl/Alt/Meta+C (копіювання) заряд не закладають (урок Т.117)
      if (!ev.repeat && !ev.ctrlKey && !ev.altKey && !ev.metaKey) plantSelected();
    } else if (ev.code === 'KeyQ') {
      // Т.130 (аудит PR #443): утримана Q і Ctrl/Alt/Meta+Q бійця не перемикають (урок Т.117)
      if (!ev.repeat && !ev.ctrlKey && !ev.altKey && !ev.metaKey) nextFighter();
    } else if (ev.code === 'KeyE') endPlayerTurn();
    else if (ev.key === 'Escape') cancelSelection();
  }

  return {
    battleCanvasClick,
    squadCardClick,
    enemyMenuAction,
    battleCanvasHover,
    battleCanvasLeave,
    armFire,
    armOverwatch,
    armMedkit,
    armGrenade,
    armHeavy,
    toggleTactics,
    armSmoke,
    armLoot,
    useJammerSelected,
    armDevice,
    useRole,
    useStimSelected,
    evacuateSelected,
    plantSelected,
    disarm,
    endPlayerTurn,
    onKeyDown,
    tapTapPending,
  };
}
