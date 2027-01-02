// e2e/acceptance.scenario.ts
// Сценарій приймання (ADR-0080): стандартний smoke-сценарій валідації
// (ADR-0030, крок 7 циклу) як автоматичний прохід у браузері. Кроки ті самі,
// що їх робив власник очима: вибрати юніта → рух (тап-тап) → дозор → кінець
// ходу (хід демонів) → постріл у видиму ціль → до результату бою; геосцена:
// +1 тік, +1 доба, сейв → лоад; консоль без помилок. Порядок бойових кроків
// підлаштований під гру: ціль стає видимою, коли демони підійдуть, тож постріл
// іде після першого кінця ходу.
//
// Сценарій не знає мапи наперед: куди клікати і що має показати сторінка,
// каже дзеркало ядра (e2e/mirror.ts) — друга партія з тим самим сідом у Node.
// Суфікс *.scenario.ts — поза глобом vitest і поза testMatch домен-смоку
// прев'ю (ADR-0063): `npm test` і `npm run test:smoke` цей файл не тягнуть.

import { expect, test, type Page } from '@playwright/test';
import { ENEMY_KINDS, ENEMY_NAMES, ENEMY_ORDER } from '../src/core/enemies';
import { FACE_ORDER, LOOK_AS } from '../src/core/render-core';
import { TICK_MINUTES } from '../src/core/geo';
import { MISSION_MAP_H, MISSION_MAP_W, squadZone } from '../src/core/mission';
import { BASE_SQUAD_ZONE } from '../src/core/base-map';
import { type Unit, type Vec2 } from '../src/core/combat';
import {
  FIGHTER_COLORS,
  HP_BAR_Y,
  PATH_LABEL_CHAR_W,
  RING_DY,
  RING_RX,
  fighterLook,
  fogHatchStep,
  pathLabelBox,
  pathLabelScale,
  zoneOutlineSegments,
} from '../src/core/render-core';
import { type CareerBranch } from '../src/core/career';
import { scenarioParty } from '../src/core/scenarios';
import { canEnterSecondGoal, enterSecondGoal, heartOpen, sealOpen } from '../src/core/second-goal';
import { REGION_GRID_H, REGION_GRID_W, REGION_IDS, regionOf } from '../src/core/regions';
import { INCIDENT_WINDOW_MINUTES } from '../src/core/incidents';
import { deserializeParty } from '../src/core/save';
import { expectFogReads } from './fog';
import { cardScroll } from './card-scroll';
import { leaveBattle } from './leave-battle';
import { closeZone, pickInZone } from './loadout';
import { CoreMirror, enemyLine, unitLine } from './mirror';
import { FOLLOW_MARGIN_CELLS, followPoint } from '../src/ui/field-zoom';

const SEED = 42;
const PRESET = 'норма';
const TICKS_PER_DAY = 1440 / TICK_MINUTES;
const MAX_TICKS_TO_MISSION = 2 * TICKS_PER_DAY; // зонд має приземлитись за дві доби
const MAX_TURNS_TO_TARGET = 6; // демони мають вийти на лінію вогню за кілька ходів
const AUTO_BATTLE_TIMEOUT_MS = 120_000; // авто-бій іде з анімаціями і паузами

// Помилки сторінки і консолі за весь прохід. 404 на /favicon.ico — запит
// браузера до кореня хоста, якого гра не обслуговує, а не дефект гри.
// п27.3 (ADR-0222): сюжетні картки — вікно поверх геосцени, поки картка в черзі, час стоїть; сценарії рухають час
// без карток (ключ «off» — як тумблер навчання), дзеркало ядра карток не веде. Картки перевіряє тест «п27.3» нижче.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('rubezh.settings.story', 'off'));
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text());
  });
  return errors;
}

// Тап по центру клітинки бойовища: CSS-розмір канви → клітинка (обернена
// математика до cellFromPoint у src/ui/input.ts).
async function tap(page: Page, cell: Vec2): Promise<void> {
  const canvas = page.locator('#battle');
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('Канва бою не відображається');
  await canvas.click({
    position: { x: ((cell.x + 0.5) * box.width) / MISSION_MAP_W, y: ((cell.y + 0.5) * box.height) / MISSION_MAP_H },
  });
}

// Т.137: прев'ю шляху на пікселях канви — колір лінії і плашка ціни «<число> AP» там, де її ставить
// pathLabelBox (Т.119: збоку від цілі, розмір × pathLabelScale за масштабом показу канви). Перевірки:
// центр цілі (коло) — колір шляху; лівий і правий край рамки плашки на її середній висоті — колір
// шляху (піксель x рамки strokeRect при будь-якій товщині покрито повністю), так само верхній і нижній рядок
// рамки; два протилежні кути всередині плашки — темне тло; під плашкою немає юнітів. Від шрифту не залежить (текст по центру, кут і краї — поза ним). Масштаб — з clientWidth.
type PathColor = 'ok' | 'short';
async function expectPathPreview(
  page: Page,
  from: Vec2,
  path: Vec2[],
  cost: number,
  color: PathColor,
  label: string,
  units: Vec2[]
): Promise<void> {
  const goal = path[path.length - 1]!;
  const prev = path.length > 1 ? path[path.length - 2]! : from;
  const text = cost + ' AP';
  const probe = async (): Promise<string> => {
    const px = await page.evaluate(() => {
      const cv = document.getElementById('battle') as HTMLCanvasElement;
      return cv.clientWidth > 0 ? cv.width / cv.clientWidth : 1;
    });
    const k = pathLabelScale(px);
    const box = pathLabelBox(goal, 48, text.length * PATH_LABEL_CHAR_W * k, 960, k, prev.x > goal.x);
    const lw = Math.max(1, Math.round(k));
    const mid = box.y + Math.floor(box.h / 2);
    // юніти малюються поверх прев'ю — під плашкою їх бути не має (інакше гейт хибно червоний; аудит PR #450)
    const under = units.filter(
      (u) =>
        u.x >= Math.floor(box.x / 48) &&
        u.x <= Math.floor((box.x + box.w - 1) / 48) &&
        u.y >= Math.floor(box.y / 48) &&
        u.y <= Math.floor((box.y + box.h - 1) / 48)
    );
    if (under.length > 0) return 'під плашкою юніт: ' + JSON.stringify(under);
    // чотири сторони рамки — стовпці і рядки strokeRect покрито повністю за будь-якої товщини: місце і розмір
    // плашки по обох осях (аудит PR #450: лише лівий і правий край не бачили зсуву по вертикалі)
    const pts = {
      goal: { x: goal.x * 48 + 24, y: goal.y * 48 + 24 },
      left: { x: box.x, y: mid },
      right: { x: box.x + box.w - 1, y: mid },
      top: { x: box.x + lw + 2, y: box.y },
      bottom: { x: box.x + lw + 2, y: box.y + box.h - 1 },
      inner: { x: box.x + lw + 1, y: box.y + lw + 1 },
      inner2: { x: box.x + box.w - lw - 2, y: box.y + box.h - lw - 2 },
    };
    const rgb = await page.evaluate((ps) => {
      const cx = (document.getElementById('battle') as HTMLCanvasElement).getContext('2d')!;
      return Object.fromEntries(Object.entries(ps).map(([n, p]) => [n, [...cx.getImageData(p.x, p.y, 1, 1).data.slice(0, 3)]]));
    }, pts);
    const isColor = (c: number[]): boolean =>
      color === 'ok' ? c[1]! - c[0]! > 40 && c[1]! - c[2]! > 25 : c[0]! - c[1]! > 40 && c[0]! - c[2]! > 40;
    const ok =
      ['goal', 'left', 'right', 'top', 'bottom'].every((n) => isColor(rgb[n]!)) &&
      Math.max(...rgb.inner!) < 70 &&
      Math.max(...rgb.inner2!) < 70;
    return ok ? 'ok' : JSON.stringify({ k, box, rgb });
  };
  await expect.poll(probe, { message: label }).toBe('ok');
}

// Т.124 (ADR-0115): вигляд набору інтерфейсу — властивості обчисленого стилю, а не пікселі
// (від шрифту не залежить): головна дія бурштинова з темним текстом, звичайна кнопка — об'ємна,
// панель — скло з розмиттям, активна вкладка і плашка — з рискою (тінь усередині, не рамка),
// рядок «Наступний крок» — без вигляду кнопки, вимкнена головна дія — без світіння. Курсор — убік:
// стан наведення інший (аудит PR #439). Розміри перевіряє скрипт вимірів кроку, не гейт.
async function expectLook(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
  const look = await page.evaluate(() => {
    const cs = (sel: string): CSSStyleDeclaration => getComputedStyle(document.querySelector(sel)!);
    const ev = document.querySelector<HTMLButtonElement>('#btn-event')!;
    const was = ev.disabled;
    ev.style.transition = 'none'; // без переходу тіні: інакше обчислений стиль — ще стара тінь
    ev.disabled = true;
    const off = getComputedStyle(ev).boxShadow;
    ev.disabled = was;
    ev.style.transition = '';
    const panel = [...document.querySelectorAll<HTMLElement>('section.panel')].find((e) => e.offsetParent !== null)!;
    return {
      event: [cs('#btn-event').backgroundImage.includes('linear-gradient'), cs('#btn-event').color],
      mission: [cs('#ops button.mission').backgroundImage.includes('linear-gradient'), cs('#ops button.mission').color],
      plain: [cs('#btn-menu').backgroundImage.includes('linear-gradient'), cs('#btn-menu').boxShadow],
      glass: getComputedStyle(panel).backdropFilter,
      tab: cs('#log-tabs button.active').boxShadow.includes('inset'), // п28.2: вкладок колонки немає — фільтр журналу
      chip: cs('#topbar .chip').boxShadow.includes('rgb(0, 229, 255) 3px 0px 0px 0px inset'),
      off,
      next: [cs('#next-step').boxShadow, cs('#next-step').backgroundImage],
      // п28.2 (рішення власника Т.281 «А. Рядок»; до п28.2 — Т.126, кнопка окремим рядком): рядок «Операцій» — flex,
      // кнопка праворуч без відступу згори
      opRow: [cs('#ops .op').display, cs('#ops button.mission').marginTop],
    };
  });
  expect(look).toEqual({
    event: [true, 'rgb(26, 18, 4)'],
    mission: [true, 'rgb(26, 18, 4)'],
    plain: [true, 'rgba(255, 255, 255, 0.1) 0px 1px 0px 0px inset, rgba(0, 0, 0, 0.45) 0px 2px 4px 0px'],
    glass: 'blur(8px)',
    tab: true,
    chip: true,
    off: 'none',
    next: ['none', 'none'],
    opRow: ['flex', '0px'],
  });
}

// Т.128 (ADR-0117): вікно «Збереження» — пункт «Меню» (раніше вкладка «Система»)
async function openSave(page: Page): Promise<void> {
  await page.locator('#btn-menu').click();
  await expectIcons(page, '#game-menu .menu-tiles button > svg.btn-icon', 36, 4, 'x'); // п64.3, п71.2: значок у кожної плитки
  await page.locator('#btn-menu-save').click();
  await expect(page.locator('#save-dialog')).toBeVisible();
}

// Т.575 (ADR-0309 п. 1; до Т.575 — пункт «Журнал» у «Меню», п39.3): журнал — значок у шапці перед «Меню»; журнал
// розгорнуто вікном («✕»), фокус — на кнопці закриття журналу. touch — тапи (контекст із дотиком)
async function openJournal(page: Page, touch = false): Promise<void> {
  await expect(page.locator('#btn-log + #btn-menu'), 'значок журналу — перед «Меню»').toBeVisible();
  await (touch ? page.locator('#btn-log').tap() : page.locator('#btn-log').click());
  await expect(page.locator('#journal')).toHaveClass(/expanded/);
  await expect(page.locator('#btn-log-expand')).toBeFocused();
}

// Т.414 (ADR-0280): розгорнутий журнал поза боєм — модальне вікно поверх гри: у межах вікна браузера, над шапкою
// (центр шапки накрито тлом чи вікном), «✕» зверху; стрічка — не менше `minLog` px
async function expectJournalWindow(page: Page, label: string, minLog = 120): Promise<void> {
  await expect(page.locator('body'), `${label}: журнал — вікно поверх гри`).toHaveClass(/log-modal/);
  const m = await page.evaluate(() => {
    const r = document.getElementById('journal')!.getBoundingClientRect();
    const x = document.getElementById('btn-log-expand')!.getBoundingClientRect();
    const head = document.getElementById('topbar')!.getBoundingClientRect();
    return {
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      vw: document.documentElement.clientWidth,
      vh: window.innerHeight,
      log: document.getElementById('log')!.clientHeight,
      close: document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2)?.id,
      head: document.elementFromPoint(head.left + head.width / 2, head.top + head.height / 2)?.closest('#topbar') === null,
    };
  });
  expect(m.top, `${label}: вікно журналу у вікні`).toBeGreaterThanOrEqual(0);
  expect(m.left).toBeGreaterThanOrEqual(0);
  expect(m.right).toBeLessThanOrEqual(m.vw);
  expect(m.bottom).toBeLessThanOrEqual(m.vh);
  expect(m.log, `${label}: стрічка журналу`).toBeGreaterThanOrEqual(minLog);
  expect(m.close, `${label}: «✕» журналу зверху`).toBe('btn-log-expand');
  expect(m.head, `${label}: шапка — під вікном журналу`).toBe(true);
}

// Т.123 (ADR-0114): векторні іконки — svg заданого розміру в межах своєї кнопки і по її центру (іконка
// над підписом, як канва на main: у рядку з підписом кнопка вкладки ширшає на 16 px); малюнок у сітці
// 24 × 24 з запасом на половину лінії (getBBox — справжні межі з дугами й відносними відрізками).
// Розмір і місце задає CSS (без правила svg має 300 × 150 і розпирає кнопку) — від шрифту не залежить.
// Т.128 (ADR-0117): іконка в рядку перед текстом (заголовок панелі, кнопка) — по центру своєї рамки
// по вертикалі (axis 'y'), а не по горизонталі.
async function expectIcons(page: Page, selector: string, size: number, count: number, axis: 'x' | 'y' = 'x'): Promise<void> {
  const icons = await page.evaluate(
    ([sel, ax]) =>
      [...document.querySelectorAll<SVGSVGElement>(sel)].map((i) => {
        const r = i.getBoundingClientRect();
        const b = i.parentElement!.getBoundingClientRect();
        const box = i.getBBox();
        return {
          w: r.width,
          h: r.height,
          inside: r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom,
          offCentre:
            ax === 'x'
              ? Math.abs((r.left + r.right) / 2 - (b.left + b.right) / 2)
              : Math.abs((r.top + r.bottom) / 2 - (b.top + b.bottom) / 2),
          drawn: [box.x, box.y, box.x + box.width, box.y + box.height],
        };
      }),
    [selector, axis] as const
  );
  expect(icons.length, selector).toBe(count);
  for (const i of icons) {
    expect([i.w, i.h, i.inside], selector).toEqual([size, size, true]);
    expect(i.offCentre, selector).toBeLessThanOrEqual(axis === 'x' ? 1 : 2); // Т.128: у рядку центр залежить від шрифту (CI — 1,2 px)
    const [x0, y0, x1, y1] = i.drawn as [number, number, number, number];
    expect(
      x0 >= 1 && y0 >= 1 && x1 <= 23 && y1 <= 23 && Math.max(x1 - x0, y1 - y0) >= 12 && Math.min(x1 - x0, y1 - y0) >= 6,
      selector + ': межі малюнка ' + i.drawn.join(' ')
    ).toBe(true);
  }
}

// п58.3 (ADR-0307 п. 3; Т.575 — без висувної панелі): компоновку бою після setViewportSize ставлять обробники media — два кадри
async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

// Т.120 (кандидат 115): бій на телефоні. Вертикально — плитки під полем, поле з плитками вміщується
// у вікно; горизонтально — поле у висоту вікна, плитки поруч; шапка в бою не липне.
async function expectPhoneBattle(page: Page, label: string, minField: number, portrait: boolean): Promise<void> {
  await nextFrames(page); // п58.3: розклад бою — після зміни вікна
  const m = await page.evaluate(() => {
    const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
    const field = box('battle');
    const tb = box('btoolbar');
    const tiles = [...document.querySelectorAll<HTMLElement>('#btoolbar > button')].filter((b) => !b.hidden);
    return {
      win: window.innerHeight,
      winW: document.documentElement.clientWidth,
      panelRight: box('battle-panel').right,
      page: document.documentElement.scrollWidth,
      // #1089: у портреті шапки в бою немає (display: none), в альбомі — не липне
      topbar: ((cs) => (cs.display === 'none' ? 'none' : cs.position))(getComputedStyle(document.getElementById('topbar')!)),
      field: field.width,
      fieldH: field.height,
      below: tb.top - field.bottom,
      beside: tb.left - field.right,
      inside: Math.min(tb.left - field.left, field.right - tb.right),
      both: tb.bottom - field.top,
      tbH: tb.height,
      tbRight: tb.right,
      minTile: Math.min(...tiles.map((b) => b.getBoundingClientRect().width)),
      capOver: Math.max(
        ...tiles.map((b) => {
          const c = b.querySelector<HTMLElement>('.tb-cap');
          return c ? c.getBoundingClientRect().width - b.clientWidth : 0;
        })
      ),
    };
  });
  expect(m.topbar, label + ': шапка в бою — у портреті немає (#1089), в альбомі не липне').toBe(portrait ? 'none' : 'static');
  expect(m.panelRight, label + ': панель бою за правим краєм').toBeLessThanOrEqual(m.winW);
  // Т.122: прокрутку 10 px на 320 px у CI давала панель «Дослідження» (шрифт CI ширший) — гейт знову на всю сторінку
  // панель має бути видимою (вкладка «Вузол»), інакше гейт порожній (аудит PR #437); межу @container (269 px)
  // з усіх чотирьох розмірів перетинає лише 320 × 568 (панель 198 px), решта — рядок кроків
  expect(m.page, label + ': сторінка ширша за вікно').toBeLessThanOrEqual(m.winW);
  expect(m.field, label + ': поле менше за межу').toBeGreaterThanOrEqual(minField);
  expect(Math.abs(m.field - m.fieldH), label + ': поле не квадратне').toBeLessThanOrEqual(1);
  expect(m.tbRight, label + ': плитки за правим краєм').toBeLessThanOrEqual(m.winW);
  expect(m.minTile, label + ': плитка вужча за 60 px').toBeGreaterThanOrEqual(60);
  expect(m.capOver, label + ': підпис плитки ширший за плитку').toBeLessThanOrEqual(0);
  if (portrait) {
    expect(m.below, label + ': плитки не під полем').toBeGreaterThanOrEqual(0);
    expect(m.inside, label + ': плитки ширші за поле').toBeGreaterThanOrEqual(-1);
    expect(m.both, label + ': поле з плитками вище за вікно').toBeLessThanOrEqual(m.win);
  } else {
    expect(m.beside, label + ': плитки не поруч із полем').toBeGreaterThanOrEqual(0);
    expect(m.fieldH, label + ': поле вище за вікно').toBeLessThanOrEqual(m.win);
    expect(m.tbH, label + ': плитки вищі за вікно').toBeLessThanOrEqual(m.win);
  }
  // Т.130: ряд над полем; п24.2 (ADR-0201, «Б. Поле на всю висоту»): альбом до 480 px заввишки — стовпчик праворуч
  // (п34.4, Т.353, ADR-0267 П3: від 560 px завширшки, а не лише від 700 px і 2 : 1)
  await expectSquadStrip(page, label, !portrait && m.win <= 480 && m.winW >= 560);
  await expectBattleColumn(page, label);
}

// п24.2 (аудит PR #566): на вікні до 900 px у бою сітка #layout — одна колонка, фокусна зона на всю ширину,
// картки загону всередині панелі бою, підказка #binfo не нульової ширини (сітка з неявним треком стискала їх до 0)
async function expectBattleColumn(page: Page, label: string): Promise<void> {
  const m = await page.evaluate(() => {
    const panel = document.getElementById('battle-panel')!.getBoundingClientRect();
    return {
      cols: getComputedStyle(document.getElementById('layout')!).gridTemplateColumns.trim().split(/\s+/).length,
      wide: document.documentElement.clientWidth < 900,
      info: document.getElementById('binfo')!.getBoundingClientRect().width,
      out: [...document.querySelectorAll('#bsquad .sq-card')].filter((c) => {
        const r = c.getBoundingClientRect();
        return r.left < panel.left - 0.5 || r.right > panel.right + 0.5;
      }).length,
    };
  });
  if (m.wide) expect(m.cols, label + ': сітка бою не в одну колонку').toBe(1);
  expect(m.info, label + ': підказка бою вужча за 100 px').toBeGreaterThanOrEqual(100);
  expect(m.out, label + ': картки загону поза панеллю бою').toBe(0);
}

// Т.32: бій у межах вікна — поле, плитки дій, підказка і журнал видно без
// прокрутки; minField — найменша сторона поля для цього розміру вікна.
async function expectBattleFits(page: Page, label: string, minField: number): Promise<void> {
  await nextFrames(page); // п58.3: розклад бою — після зміни вікна
  const m = await page.evaluate(() => {
    const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
    const focus = document.getElementById('focus')!;
    return {
      win: window.innerHeight,
      winW: document.documentElement.clientWidth,
      page: document.documentElement.scrollHeight,
      field: box('battle').width,
      fieldH: box('battle').height,
      bottoms: [box('battle').bottom, box('btoolbar').bottom, box('binfo').bottom, box('journal').bottom],
      rights: [box('btoolbar').right, box('binfo').right, box('journal').right],
      overlap: box('btoolbar').left - box('battle').right,
      side: box('binfo').left - box('btoolbar').right,
      // Т.575 (ADR-0309 п. 2): поза колонкою журнал у бою схований (вікно — кнопкою «Журнал»): тоді рядків не міряємо
      log: document.getElementById('journal')!.checkVisibility() ? box('log').height : null,
      // аудит PR #999: журнал схований — вхід до нього з дотику в бою видно у вікні; ADR-0313 — одна кнопка: «Журнал»
      // у стрічці (телефон) або значок у шапці
      blog: ['btn-blog', 'btn-log'].filter((id) => {
        const b = box(id);
        return document.getElementById(id)!.checkVisibility() && b.top >= 0 && b.bottom <= innerHeight;
      }).length,
      scroll: focus.scrollHeight - focus.clientHeight,
    };
  });
  expect(m.page, label + ': сторінка вища за вікно').toBeLessThanOrEqual(m.win);
  expect(Math.max(...m.bottoms), label + ': поле, плитки, підказка або журнал нижче вікна').toBeLessThanOrEqual(m.win);
  expect(Math.max(...m.rights), label + ': плитки, підказка або журнал за правим краєм').toBeLessThanOrEqual(m.winW);
  expect(m.scroll, label + ': фокусна зона прокручується').toBeLessThanOrEqual(0);
  expect(m.field, label + ': поле менше за межу').toBeGreaterThanOrEqual(minField);
  expect(Math.abs(m.field - m.fieldH), label + ': поле не квадратне').toBeLessThanOrEqual(1);
  expect(m.overlap, label + ': плитки дій накладаються на поле').toBeGreaterThanOrEqual(0);
  expect(m.side, label + ': плитки дій накладаються на підказку').toBeGreaterThanOrEqual(0);
  if (m.log === null) expect(m.blog, label + ': журнал схований — одна кнопка журналу у вікні').toBe(1);
  else expect(m.log, label + ': у журналі менше двох рядків').toBeGreaterThanOrEqual(40);
  await expectSquadStrip(page, label, true); // Т.130
}

// Т.131 (ADR-0120): меню на ворогові — видно, у межах поля, не на клітинці демона, кнопки ≥ 40 px
// заввишки, шанс швидкого пострілу — як у дзеркалі (обчислені рамки, від шрифту не залежить)
async function expectEnemyMenu(
  page: Page,
  mirror: CoreMirror,
  shot: NonNullable<ReturnType<CoreMirror['shotOption']>>,
  pick?: (target: Unit) => boolean
): Promise<void> {
  const menu = page.locator('#benemy');
  await expect(menu).toBeVisible();
  await expect(menu.locator('.em-name')).toHaveText(shot.target.name);
  await expect(menu.locator('.em-hpn')).toHaveText('HP ' + shot.target.hp + '/' + shot.target.maxHp);
  // п21.5 (ADR-0179): «<Тип> <ім'я з пулу>» і мальований бюст 40 px — атлас бюстів (п29.6, ADR-0240: 384 × 960) завантажено,
  // клітинка — ряд типу, стовпець — обличчя за місцем імені в пулі (дзеркало ядра)
  const [kindName, own] = shot.target.name.split(' ');
  const kind = ENEMY_ORDER.find((k) => ENEMY_KINDS[k].name === kindName)!;
  expect(ENEMY_NAMES[kind], "ім'я ворога — з пулу свого типу").toContain(own);
  const face = menu.locator('.em-face');
  await expect(face).toHaveAttribute('data-face', String(ENEMY_NAMES[kind].indexOf(own) % 4));
  const bust = await face.evaluate(async (el) => {
    const url = /url\("?([^")]+)"?\)/.exec(getComputedStyle(el).backgroundImage)![1]!;
    const img = new Image();
    img.src = url;
    await img.decode();
    const b = el.getBoundingClientRect();
    return {
      url,
      w: img.naturalWidth,
      h: img.naturalHeight,
      size: [b.width, b.height],
      pos: getComputedStyle(el).backgroundPosition.split(',')[0],
    };
  });
  expect(bust.url).toContain('enemy-portraits');
  // п29.6 (ADR-0240): атлас бюстів 384 × 960 (п30.9 — 384 × 1056) — ряди за FACE_ORDER (нові типи й боси — свої); ряд — вигляд типу (LOOK_AS)
  expect(bust).toMatchObject({ w: 384, h: 1344, size: [40, 40] }); // п30.9 (ADR-0254): ряд 10 — Аватар Голосу; п36.8: 11 — культист; п63.4 (Т.617): 12 — Мерехтун; п70.4 (Т.669): 13 — Ткач
  expect(bust.pos).toBe(-(ENEMY_NAMES[kind].indexOf(own) % 4) * 40 + 'px ' + -FACE_ORDER.indexOf(LOOK_AS[kind]) * 40 + 'px');
  await expect(menu.locator('[data-act="snap"] .em-meta')).toHaveText(
    shot.shooter.weapon.modes.snap.apCost + ' AP · ~' + mirror.shotOption('snap', pick)!.chancePct + '%'
  );
  const check = async (label: string): Promise<void> => {
    const m = await page.evaluate(
      ([cell, w]) => {
        const f = document.getElementById('battle')!.getBoundingClientRect();
        const b = document.getElementById('benemy')!.getBoundingClientRect();
        const k = f.width / w;
        const c = {
          left: f.left + cell.x * k,
          top: f.top + cell.y * k,
          right: f.left + (cell.x + 1) * k,
          bottom: f.top + (cell.y + 1) * k,
        };
        const all = [...document.querySelectorAll('#benemy button')];
        const btns = all.map((x) => x.getBoundingClientRect().height);
        // текст ширший за кнопку (вузька кнопка, шрифт CI ширший — Т.122)
        const wide = Math.max(...all.map((x) => x.scrollWidth - x.clientWidth));
        const over = Math.min(b.right, c.right) - Math.max(b.left, c.left) > 0 && Math.min(b.bottom, c.bottom) - Math.max(b.top, c.top) > 0;
        return { out: Math.max(f.left - b.left, f.top - b.top, b.right - f.right, b.bottom - f.bottom), over, btns, wide };
      },
      [shot.target.pos, MISSION_MAP_W] as const
    );
    expect(m.out, label + ': меню на ворогові за межами поля').toBeLessThanOrEqual(1);
    expect(m.over, label + ': меню на ворогові накриває клітинку демона').toBe(false);
    expect(m.btns, label + ': кнопки меню — три постріли і граната').toHaveLength(4);
    expect(Math.min(...m.btns), label + ': кнопка меню нижча за 40 px').toBeGreaterThanOrEqual(40);
    expect(m.wide, label + ': текст кнопки меню ширший за кнопку').toBeLessThanOrEqual(0);
  };
  await check('1440 × 900');
  // низьке вікно сітки і телефон: поле менше — картка біля демона, а не на ньому (виміри Т.131)
  const vp = page.viewportSize()!;
  for (const [w, h] of [
    [1100, 540],
    [390, 844],
  ]) {
    // картка лишається відкритою: слухач resize переставляє її на новому полі (аудит PR #444)
    await page.setViewportSize({ width: w, height: h });
    await page.locator('#battle').scrollIntoViewIfNeeded();
    await expect(menu).toBeVisible();
    await check(w + ' × ' + h);
  }
  await page.keyboard.press('Escape');
  await page.setViewportSize(vp);
  await tap(page, shot.target.pos);
  await expect(menu).toBeVisible();
}

// Стан загону на сторінці = стан у дзеркалі: вибираємо кожного живого
// оперативника і звіряємо його рядок HP/AP. Після ходу демонів це ловить
// розбіжність у їхніх пострілах і реакційному вогні дозору.
// Т.33: «Кінець» → плашка ходу демонів (хід гравця ще не починається) → підсумок ходу в правій частині панелі.
// Т.117: skip — пропуск плашки тапом по оперативнику (тап до поля не доходить: вибір не змінюється) або пробілом.
async function endTurnOnPage(page: Page, mirror: CoreMirror, skip: 'tap' | 'space' | null = null): Promise<number> {
  await page.locator('#btn-end').click();
  const actions = mirror.endPlayerTurn();
  if (mirror.outcome() !== 'триває') return actions;
  const plate = page.locator('#bturn');
  await expect(plate).toHaveText('ХІД ДЕМОНІВ РОЗРИВУ…Демони діють. Зачекайте.Клік / пробіл / Esc — пропустити');
  await expect(page.locator('#btn-end')).toBeDisabled();
  await expect(page.locator('#bctx-turn')).toHaveText('хід демонів Розриву');
  await expect(page.locator('#binfo')).toHaveText('');
  const selCard = page.locator('#bsquad .sq-card.sel');
  const unitBefore = await page.evaluate(() => document.querySelector('#bsquad .sq-card.sel')?.getAttribute('aria-label') ?? null);
  if (skip === 'tap') await tap(page, mirror.squad()[0].pos);
  if (skip === 'space') await page.keyboard.press('Space');
  // без пропуску плашка тримається ≥ 1 с; пропуск дає підсумок одразу
  await expect(plate).toHaveClass('done', skip === null ? {} : { timeout: 500 });
  if (unitBefore === null) await expect(selCard).toHaveCount(0);
  else await expect(selCard).toHaveAttribute('aria-label', unitBefore);
  await expect(plate).toHaveText(mirror.turnSummary);
  return actions;
}

// Т.130: вибір бійця — тапом на полі, карткою смуги загону і клавішею Q (наступний по колу);
// вибрана картка несе рядок юніта (колишня плашка «Юніт»)
async function expectSquad(page: Page, mirror: CoreMirror): Promise<void> {
  const squad = mirror.squad();
  const sel = page.locator('#bsquad .sq-card.sel');
  // аудит PR #443: картка — іншого бійця, ніж щойно вибраний тапом (інакше поломка кліку не видна)
  for (const [i, soldier] of squad.entries()) {
    await tap(page, soldier.pos);
    await expect(sel).toHaveAttribute('aria-label', unitLine(soldier));
    const other = squad[(i + 1) % squad.length];
    await page.locator(`#bsquad .sq-card[data-unit="${other.id}"]`).click();
    await expect(sel).toHaveAttribute('aria-label', unitLine(other));
  }
  // Q — з першого на наступного і з останнього по колу на першого
  await tap(page, squad[0].pos);
  await page.keyboard.press('KeyQ');
  await expect(sel).toHaveAttribute('aria-label', unitLine(squad[1 % squad.length]));
  await tap(page, squad[squad.length - 1].pos);
  await page.keyboard.press('KeyQ');
  await expect(sel).toHaveAttribute('aria-label', unitLine(squad[0]));
  await expect(sel).toHaveCount(1);
}

// Т.130: смуга загону — стовпчик праворуч від поля (сітка бою) або ряд над полем (телефон, вужче за 900 px);
// картки у вікні, ім'я не обрізане
async function expectSquadStrip(page: Page, label: string, column: boolean): Promise<void> {
  const m = await page.evaluate(() => {
    const field = document.getElementById('battle')!.getBoundingClientRect();
    const cards = [...document.querySelectorAll<HTMLElement>('#bsquad .sq-card')].map((c) => {
      const r = c.getBoundingClientRect();
      const n = c.querySelector<HTMLElement>('.sq-name')!;
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, cut: n.scrollWidth - n.clientWidth };
    });
    return { field: { left: field.left, right: field.right, top: field.top }, cards, winW: document.documentElement.clientWidth };
  });
  expect(m.cards.length, label + ': смуги загону немає').toBeGreaterThan(0);
  for (const c of m.cards) {
    expect(c.right, label + ': картка за правим краєм').toBeLessThanOrEqual(m.winW);
    expect(c.cut, label + ': ім’я на картці обрізане').toBeLessThanOrEqual(0);
    if (column) expect(c.left, label + ': картка не праворуч від поля').toBeGreaterThan(m.field.right);
    else expect(c.bottom, label + ': картка не над полем').toBeLessThanOrEqual(m.field.top);
  }
  const tops = new Set(m.cards.map((c) => Math.round(c.top)));
  // стовпчик — кожна картка своїм рядком; ряд — один рядок (загін до трьох)
  expect(tops.size, label + ': розкладка карток').toBe(column ? m.cards.length : 1);
}

test('сценарій приймання ADR-0030: партія → місія → бій до результату → геосцена → сейв/лоад', async ({ page }) => {
  const errors = watchErrors(page);
  const mirror = new CoreMirror(SEED, PRESET);
  const clock = page.locator('#clock');
  const unit = page.locator('#bsquad .sq-card.sel'); // Т.130: вибрана картка смуги загону
  const info = page.locator('#binfo');
  // Т.703 (ADR-0346): низький альбом типово — на весь екран; гейти сітки бою тут — для звичайного вигляду
  await page.addInitScript(() => localStorage.setItem('rubezh.settings.fullBattleLow', '0'));

  await test.step('старт: стартовий екран → нова партія', async () => {
    await page.goto('./');
    await expect(page).toHaveTitle(/Рубіж/);
    const helpClose = page.locator('#btn-help-close'); // перший візит — «Як грати» поверх стартового екрана
    if (await helpClose.isVisible()) await helpClose.click();
    await page.locator('#btn-start-new').click();
    await page.locator('#new-game-more summary').click(); // Т.218: сід — у «Додатково» (клік, як гравець)
    await page.locator('#new-game-seed').fill(String(SEED));
    await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check(); // Т.218: картки складності
    await page.locator('#btn-new-game-start').click();
    await expect(page.locator('#geo')).toBeVisible();
    await expect(page.locator('#log')).toContainText('Нова партія (сід ' + SEED + ', складність «' + PRESET + '»)');
    await expect(clock).toHaveText(mirror.clock());
  });

  await test.step('геосцена: тіки до приземлення зонда', async () => {
    for (let i = 0; i < MAX_TICKS_TO_MISSION && mirror.targets().length === 0; i++) {
      await page.locator('#btn-tick').click();
      mirror.tick();
    }
    expect(mirror.targets().length, 'на сіді ' + SEED + ' зонд не приземлився за дві доби').toBeGreaterThan(0);
    await expect(clock).toHaveText(mirror.clock());
    await expect(page.locator('#ops [id^="op-probe-"]')).toHaveCount(mirror.detected().length);
    await expect(page.locator('#ops button.mission')).toHaveCount(mirror.targets().length);
    // п28.2 (ADR-0228 п. 7, п. 9): кнопка місії — у панелі «Операції» під мапою, права колонка — без вкладок
    await expect(page.locator('#ops button.mission').first()).toBeVisible();
    await expect(page.locator('#status-tabs, [data-tab]')).toHaveCount(0);
    // Т.128 (ADR-0117): іконки заголовків панелей колонки і кнопки вербування — у рядку перед текстом
    await expectIcons(page, '#status section.panel:not(.hidden) h2 svg.h-icon', 22, 1, 'y'); // «Ростер» (п42.2: «Фінанси» прибрано; п42.3: «Райони» — картка на мапі)
    await expectIcons(page, '#ops-panel h2 svg.h-icon', 22, 1, 'y');
    // п19.4: середня колонка — три панелі (п28.2: інциденти — рядки «Операцій»); п39.2 (ADR-0276 п. 1) — лише «Ангар»,
    // «Мета кампанії» — смугою над мапою, «Райони» — картка тапом по мапі (п42.3)
    await expectIcons(page, '#mid section.panel:not(.hidden) h2 svg.h-icon', 22, 1, 'y');
    await expectIcons(page, '#goal-panel h2 svg.h-icon', 22, 1, 'y');
    // заголовок «Операції» з іконкою — в один рядок
    expect(await page.locator('#ops-panel h2').evaluate((h) => h.getBoundingClientRect().height)).toBeLessThan(24);
    await expectLook(page); // Т.124: вигляд набору інтерфейсу
    // Т.129 (ADR-0118): аватар «шолом» у кожному рядку ростера — колір бійця за id
    const avatars = page.locator('#roster .soldier svg.avatar');
    await expect(avatars).toHaveCount(FIGHTER_COLORS.length);
    expect(await avatars.evaluateAll((a) => a.map((s) => s.getAttribute('data-color')))).toEqual([...FIGHTER_COLORS]);
    // п21.4 (ADR-0178; рішення власника «Б. Більші»): мальований бюст 40 px поверх шолома — атлас завантажено,
    // бюст ліворуч від трьох рядків (рядок без смуги шляху п22.3 не вищий за 102 px, як на main 9c5fa10), кільце шолома видно довкола
    const pts = page.locator('#roster .soldier > .s-face > .pt');
    await expect(pts).toHaveCount(FIGHTER_COLORS.length);
    // ADR-0364 п. 6: шолом кольору бійця й бюст — і в сітці, видимі в кожного
    const picks = page.locator('#roster-grid .r-pick > .pt').filter({ visible: true });
    await expect(picks).toHaveCount(FIGHTER_COLORS.length);
    expect(await picks.locator('svg.avatar').evaluateAll((a) => a.map((s) => s.getAttribute('data-color')))).toEqual([...FIGHTER_COLORS]);
    const card = pts.filter({ visible: true });
    await expect(card, 'картка — одного обраного').toHaveCount(1);
    const look = await card.evaluate(async (pt) => {
      const i = pt.querySelector('i')!;
      const url = /url\("?([^")]+)"?\)/.exec(getComputedStyle(i).backgroundImage)![1]!;
      const img = new Image();
      img.src = url;
      await img.decode();
      const row = pt.closest('.soldier')!.getBoundingClientRect();
      const b = pt.getBoundingClientRect();
      const ib = i.getBoundingClientRect();
      // п22.3 (ADR-0185): смуга шляху — окремий блок під рядком HP; межа 102 px — для рядка без неї
      const path = pt.closest('.soldier')!.querySelector('.s-path')!.getBoundingClientRect().height;
      return {
        w: img.naturalWidth,
        h: img.naturalHeight,
        size: b.width,
        inner: ib.width,
        left: b.left - row.left,
        rowH: row.height - path,
      };
    });
    expect(look).toMatchObject({ w: 768, h: 192, size: 40, inner: 36, left: 0 });
    expect(look.rowH).toBeLessThanOrEqual(102);
  });

  // п19.4 (ADR-0159 п. 5, 15; EARS 8): на 1366 × 768 мапа — ≈ половина ширини ліворуч, під нею — «Операції» (п28.2),
  // середня колонка (п39.2 — «Ангар»; п42.3 — без «Районів») між мапою і вкладками; на 1024 × 768 —
  // одна права колонка (середні панелі над колонкою стану); на телефоні — мапа зверху, «Операції», середня колонка
  await test.step('п19.4: компоновка «Мапа + дві колонки»', async () => {
    const vp = page.viewportSize()!;
    const geom = () =>
      page.evaluate(() => {
        const r = (id: string) => document.getElementById(id)!.getBoundingClientRect();
        return {
          map: r('geo'),
          ops: r('ops-panel'),
          mid: r('mid'),
          status: r('status'),
          regions: document.getElementById('regions-panel') === null,
        };
      });
    await page.setViewportSize({ width: 1366, height: 768 });
    const g = await geom();
    expect(g.regions, 'панелі «Райони» немає (п42.3: картка тапом по мапі)').toBe(true);
    expect(g.map.width / 1366, 'частка ширини мапи на 1366 × 768').toBeGreaterThan(0.45);
    expect(g.map.width / 1366, 'частка ширини мапи на 1366 × 768').toBeLessThan(0.6);
    expect(g.ops.top, '«Операції» — під мапою (п28.2)').toBeGreaterThanOrEqual(g.map.bottom);
    expect(g.mid.left, 'середня колонка — праворуч від мапи').toBeGreaterThanOrEqual(g.map.right);
    expect(g.status.left, 'вкладки — праворуч від середньої колонки').toBeGreaterThanOrEqual(g.mid.right);
    expect(Math.abs(g.mid.top - g.status.top), 'середня колонка і вкладки — від одного верху').toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1024, height: 768 });
    const ipad = await geom();
    expect(ipad.mid.left, '1024: середня колонка — над вкладками, у правій колонці').toBe(ipad.status.left);
    expect(ipad.status.top, '1024: вкладки — під середньою колонкою').toBeGreaterThanOrEqual(ipad.mid.bottom);
    expect(ipad.map.width, '1024: мапа — як до п19.4 (≈ 640 px)').toBeGreaterThan(600);
    await page.setViewportSize({ width: 390, height: 844 });
    const phone = await geom();
    // п28.2 (ADR-0228 п. 7): «Операції» — одразу під мапою, середня колонка — під ними
    expect(phone.ops.top, '390: «Операції» — під мапою').toBeGreaterThanOrEqual(phone.map.bottom);
    expect(phone.mid.top, '390: середня колонка — під «Операціями»').toBeGreaterThanOrEqual(phone.ops.bottom);
    await page.setViewportSize(vp);
  });

  // п19.5 (ADR-0163; EARS 9): картина світу і аркуш значків — ассети збірки: сторінка їх запитала,
  // і вони декодуються в розмірах конвертера (1120 × 630 і 576 × 96, шість клітинок 96 × 96)
  await test.step('п19.5: картина світу і аркуш значків геосцени', async () => {
    const sizes = await page.evaluate(async () => {
      const urls = performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((n) => /geo-(map|icons)/.test(n));
      const out: Record<string, [number, number]> = {};
      for (const u of urls) {
        const img = new Image();
        img.src = u;
        await img.decode();
        out[/geo-map/.test(u) ? 'map' : 'icons'] = [img.naturalWidth, img.naturalHeight];
      }
      return out;
    });
    expect(sizes, 'ассети геосцени п19.5').toEqual({ map: [1120, 630], icons: [576, 96] });
  });

  // Т.31: геосцена і колонки — в одному екрані без прокрутки сторінки. п28.2 (ADR-0228 п. 7–9; рішення власника Т.281
  // «А. На місці «Операцій»»): під мапою — «Операції» впритул, журнал — значок у заголовку, відкритий — на місці «Операцій»
  // в межах вікна; права колонка й «Операції» не порожні більш як наполовину висоти (мірило — кандидат ADR-0228 п. 9).
  await test.step('п28.2: «Операції» під мапою, журнал значком, екран без прокрутки', async () => {
    const fits = () =>
      page.evaluate(() => {
        const r = (id: string): DOMRect => document.getElementById(id)!.getBoundingClientRect();
        const used = (id: string): number => {
          const panel = r(id);
          const kids = [...document.getElementById(id)!.children].map((c) => c.getBoundingClientRect().bottom);
          return (Math.max(...kids) - panel.top) / panel.height;
        };
        return {
          page: document.documentElement.scrollHeight,
          win: window.innerHeight,
          map: document.getElementById('geo')!.getBoundingClientRect().height,
          gap: r('ops-panel').top - r('geo-panel').bottom,
          opsBottom: r('ops-panel').bottom,
          journal: r('journal'),
          ops: r('ops-panel'),
          status: used('status'),
          log: r('log').height,
        };
      });
    await expect(page.locator('body')).toHaveClass(/log-badged/);
    await expect(page.locator('#journal'), 'смуги журналу під мапою немає').toBeHidden();
    const m = await fits();
    expect(m.page, 'сторінка вища за вікно').toBeLessThanOrEqual(m.win);
    expect(m.opsBottom, '«Операції» нижче вікна').toBeLessThanOrEqual(m.win);
    // п19.4 (ADR-0159 п. 5): мапа — ≈ половина ширини, тож нижча за половину вікна (на 1440 × 900 — ≈ 0,48)
    expect(m.map, 'карта нижча за 0,45 вікна').toBeGreaterThanOrEqual(m.win * 0.45);
    expect(m.gap, 'порожнеча між картою і «Операціями»').toBeLessThanOrEqual(16);
    expect(m.status, 'права колонка порожня більш як наполовину').toBeGreaterThanOrEqual(0.5);
    await openJournal(page); // Т.575 (ADR-0309 п. 1): журнал — значок у шапці
    await expect(page.locator('#log-tab-econ')).toBeVisible();
    // Т.123: іконки фільтрів журналу; п52.4 (Т.498, ADR-0293): значки атласу Gemini (п65.2 — 24 px) усередині кнопки, по центру
    const tabIcons = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('#log-tabs button .tab-ic')].map((i) => {
        const r = i.getBoundingClientRect();
        const b = i.parentElement!.getBoundingClientRect();
        return {
          w: r.width,
          h: r.height,
          inside: r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom,
          offCentre: Math.abs(r.left + r.width / 2 - (b.left + b.width / 2)),
          img: getComputedStyle(i).backgroundImage,
        };
      })
    );
    expect(tabIcons.length, 'значки вкладок журналу').toBe(5);
    for (const t of tabIcons) {
      expect([t.w, t.h]).toEqual([24, 24]); // п65.2 (ADR-0325): було 18 px
      expect(t.inside, 'значок у межах кнопки').toBe(true);
      expect(t.offCentre).toBeLessThanOrEqual(1);
      expect(t.img).toContain('journal-icons');
    }
    await expect(page.locator('#btn-log-expand')).toHaveText('✕');
    const open = await fits();
    expect(open.page).toBeLessThanOrEqual(open.win);
    // Т.414 (ADR-0280): вікном поверх гри (до Т.414 — на місці «Операцій»)
    await expectJournalWindow(page, '1440 × 900', 200);
    await page.locator('#btn-log-expand').click();
    await expect(page.locator('#journal')).toBeHidden();
    await expect(page.locator('#btn-log'), 'Т.575: фокус — на значок журналу, звідки відкривали').toBeFocused();
  });

  // п25.4 (ADR-0210; рішення власника «А. Вкладки груп і плитки»): «Дослідження» і «Кузня» — картки «Лабораторії» й «Кузні»
  // на картині бази: на десктопі — поверх усієї картини, без прокрутки (ADR-0207 п. 16, EARS 6); колонка «Вузол» —
  // лише «Сенсорна сітка». Гейт вікон дотику — expectRoomCards у кінці сценарію.
  await test.step('п25.4: картки «Лабораторії» і «Кузні» на картині бази (1440 × 900, 1366 × 768, 1024 × 768)', async () => {
    await expect(page.locator('#research, #workshop')).toHaveCount(0);
    await page.locator('#geo-view-base').click();
    for (const [w, h] of [
      [1440, 900],
      [1366, 768],
      [1024, 768],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await expectRoomCards(page, w + ' × ' + h);
    }
    // плитка → обраний протокол: ефект, «Час ≈», «Дослідити»; причина — рядком (на дотику title не видно)
    await page.locator('#bv-place-0').click();
    // #811 (зауваження власника 10.12.2026, варіант А): широка картка накриває «Місто · База» — перемикач схований,
    // «✕» 28 × 28 у правому верхньому куті картки
    await expect(page.locator('#geo-view')).toBeHidden();
    const corner = await page.evaluate(() => {
      const c = document.getElementById('bv-close')!.getBoundingClientRect();
      const k = document.getElementById('bv-card')!.getBoundingClientRect();
      return { w: c.width, h: c.height, right: k.right - c.right, top: c.top - k.top };
    });
    expect(corner.w, '«✕» 28 px').toBeGreaterThanOrEqual(28);
    expect(corner.h, '«✕» 28 px').toBeGreaterThanOrEqual(28);
    expect(corner.right, '«✕» біля правого краю картки').toBeLessThanOrEqual(12);
    expect(corner.top, '«✕» біля верху картки').toBeLessThanOrEqual(12);
    await page.locator('#rc-prj-grenade').click();
    await expect(page.locator('#bv-card .rc-detail')).toContainText('зачіпає і своїх');
    await expect(page.locator('#bv-card .rc-detail .btn-why')).toHaveText('спершу «Регенеративний гель»');
    await page.locator('#rc-prj-armor').click();
    await expect(page.locator('#btn-start-0')).toHaveText('Дослідити — 96 кр.');
    await expect(page.locator('#bv-card .rc-detail')).toContainText('Час ≈ 14 діб, з двома — 7');
    await page.locator('#bv-close').click();
    await expect(page.locator('#geo-view'), '#811: картку закрито — перемикач знову видно').toBeVisible();
    await page.locator('#geo-view-city').click();
    await page.setViewportSize({ width: 1440, height: 900 });
    // «Як грати» на 1366 × 768: блок «Наука і спорядження» вміщується без прокрутки
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.locator('#btn-menu').click();
    await page.locator('#btn-menu-help').click();
    await expect(page.locator('#help-screen')).toBeVisible();
    await expect(page.locator('#help-screen')).toContainText('Наука і спорядження');
    const help = await page.evaluate(() => {
      const r = document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect();
      return { h: Math.round(r.height), w: Math.round(r.width), win: window.innerHeight, page: document.documentElement.scrollHeight };
    });
    expect(help.h, 'екран «Як грати» вищий за вікно на 1366×768').toBeLessThanOrEqual(help.win - 32);
    expect(help.page, 'сторінка з довідкою довша за вікно на 1366×768').toBeLessThanOrEqual(help.win);
    // п24.7 (ADR-0206, 238 (а)): бокс притиснутий догори — смуга вкладок на тій самій висоті на кожній вкладці
    const tabsAt: number[] = [];
    for (const id of ['basics', 'battle', 'growth', 'city', 'story', 'decisions', 'foes']) {
      await page.locator(`#btn-help-tab-${id}`).click();
      tabsAt.push((await helpTabsTop(page)).top);
    }
    expect(new Set(tabsAt).size, `смуга вкладок «Як грати» стрибає: ${tabsAt.join(' / ')} px`).toBe(1);
    await page.locator('#btn-help-tab-basics').click();
    // п24.6 (ADR-0205, ADR-0200 п. 16): вкладка «Бій» — у гейті висоти на 1366 × 768
    await page.locator('#btn-help-tab-battle').click();
    await expect(page.locator('#help-battle')).toContainText('Загін вибув');
    const helpBattle = await page.evaluate(() => ({
      h: Math.round(document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect().height),
      win: window.innerHeight,
    }));
    expect(helpBattle.h, 'вкладка «Бій» вища за вікно на 1366×768').toBeLessThanOrEqual(helpBattle.win - 32);
    // п27.8 (ADR-0227, аудит PR #597): вкладка «Сюжет» — і на 1366 × 768
    await page.locator('#btn-help-tab-story').click();
    await expect(page.locator('#help-story')).toContainText('Серце Розриву');
    const helpStoryWide = await page.evaluate(() => ({
      h: Math.round(document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect().height),
      win: window.innerHeight,
    }));
    expect(helpStoryWide.h, 'вкладка «Сюжет» вища за вікно на 1366×768').toBeLessThanOrEqual(helpStoryWide.win - 32);
    // п30.5 (ADR-0250; рішення власника «Сьома вкладка «Рішення»»): сьома вкладка — у гейті висоти
    await page.locator('#btn-help-tab-decisions').click();
    await expect(page.locator('#help-decisions')).toContainText('Покровитель');
    const helpDecisions = await page.evaluate(() => ({
      h: Math.round(document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect().height),
      win: window.innerHeight,
    }));
    expect(helpDecisions.h, 'вкладка «Рішення» вища за вікно на 1366×768').toBeLessThanOrEqual(helpDecisions.win - 32);
    // п29.6 (ADR-0240 EARS 5; аудит PR #615): шоста вкладка «Вороги й місії» (з п29.10 — «Вороги й спорядження») — і в гейті висоти
    await page.locator('#btn-help-tab-foes').click();
    await expect(page.locator('#help-foes')).toContainText('Вартовий Серця');
    const helpFoes = await page.evaluate(() => ({
      h: Math.round(document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect().height),
      win: window.innerHeight,
    }));
    expect(helpFoes.h, 'вкладка «Вороги й місії» вища за вікно на 1366×768').toBeLessThanOrEqual(helpFoes.win - 32);
    await page.locator('#btn-help-close').click();
    // та сама перевірка довідки на 1024 × 768
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.locator('#btn-menu').click();
    await page.locator('#btn-menu-help').click();
    await expect(page.locator('#help-screen')).toBeVisible();
    await expect(page.locator('#help-screen')).toContainText('Наука і спорядження');
    const helpSmall = await page.evaluate(() => {
      const r = document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect();
      return { h: Math.round(r.height), win: window.innerHeight, page: document.documentElement.scrollHeight };
    });
    expect(helpSmall.h, 'екран «Як грати» вищий за вікно на 1024×768').toBeLessThanOrEqual(helpSmall.win - 32);
    expect(helpSmall.page, 'сторінка з довідкою довша за вікно на 1024×768').toBeLessThanOrEqual(helpSmall.win);
    // п24.6 (ADR-0205): вкладка «Бій» на 1024 × 768
    await page.locator('#btn-help-tab-battle').click();
    await expect(page.locator('#help-battle')).toContainText('Загін вибув');
    const helpBattleSmall = await page.evaluate(() => ({
      h: Math.round(document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect().height),
      win: window.innerHeight,
    }));
    expect(helpBattleSmall.h, 'вкладка «Бій» вища за вікно на 1024×768').toBeLessThanOrEqual(helpBattleSmall.win - 32);
    // п22.7 (ADR-0189, рішення власника «А. Вкладки»): вкладка «Розвиток» теж вміщується без прокрутки
    await page.locator('#btn-help-tab-growth').click();
    await expect(page.locator('#help-growth')).toContainText('Чемпіони');
    const helpGrowth = await page.evaluate(() => ({
      h: Math.round(document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect().height),
      win: window.innerHeight,
    }));
    expect(helpGrowth.h, 'вкладка «Розвиток» вища за вікно на 1024×768').toBeLessThanOrEqual(helpGrowth.win - 32);
    // п23.6 (ADR-0197): вкладка «Місто» — теж без прокрутки
    await page.locator('#btn-help-tab-city').click();
    await expect(page.locator('#help-city')).toContainText('Якір Розриву');
    const helpCity = await page.evaluate(() => ({
      h: Math.round(document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect().height),
      win: window.innerHeight,
    }));
    expect(helpCity.h, 'вкладка «Місто» вища за вікно на 1024×768').toBeLessThanOrEqual(helpCity.win - 32);
    // п27.8 (ADR-0227): вкладка «Сюжет» — сюжетні картки, друга мета, звук і погода — теж без прокрутки
    await page.locator('#btn-help-tab-story').click();
    await expect(page.locator('#help-story')).toContainText('Серце Розриву');
    const helpStory = await page.evaluate(() => ({
      h: Math.round(document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect().height),
      win: window.innerHeight,
    }));
    expect(helpStory.h, 'вкладка «Сюжет» вища за вікно на 1024×768').toBeLessThanOrEqual(helpStory.win - 32);
    // #654 (280 (є)): вкладка «Вороги й спорядження» теж вміщується на 1024 × 768 (раніше — лише на 1366 × 768)
    await page.locator('#btn-help-tab-foes').click();
    await expect(page.locator('#help-foes')).toContainText('Вартовий Серця');
    const helpFoesSmall = await page.evaluate(() => ({
      h: Math.round(document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect().height),
      win: window.innerHeight,
    }));
    expect(helpFoesSmall.h, 'вкладка «Вороги й спорядження» вища за вікно на 1024×768').toBeLessThanOrEqual(helpFoesSmall.win - 32);
    await page.locator('#btn-help-close').click();
    // Т.43: з третьою кнопкою часу шапка на 1024 × 768 лишається в один рядок
    // (кнопки часу на одній висоті з чипами), сторінка — у вікні
    const bar = await page.evaluate(() => {
      const top = (sel: string): number => Math.round(document.querySelector(sel)!.getBoundingClientRect().top);
      return {
        chips: top('#topbar .chips'),
        event: top('#btn-event'),
        page: document.documentElement.scrollHeight,
        win: window.innerHeight,
      };
    });
    expect(Math.abs(bar.event - bar.chips), 'кнопки часу з’їхали в другий рядок шапки на 1024×768').toBeLessThanOrEqual(8);
    // рядок «Наступний крок» на 1024 × 768: видимий, у заголовку «Геосцени» (Т.80), не обрізаний;
    // шапка — один ряд: низ шапки не нижчий за низ кнопок часу більш ніж на рамку з полем
    const stepSmall = await page.evaluate(() => {
      const s = document.getElementById('next-step')!;
      const r = s.getBoundingClientRect();
      const h2 = document.querySelector('#geo-head h2')!.getBoundingClientRect();
      const bar = document.getElementById('topbar')!.getBoundingClientRect();
      const acts = document.querySelector('#topbar .actions')!.getBoundingClientRect();
      return {
        h: r.height,
        row: r.top < h2.bottom && r.bottom > h2.top && r.left >= h2.right,
        fits: s.scrollWidth <= s.clientWidth,
        barTail: bar.bottom - acts.bottom,
        headTail: document.getElementById('geo-head')!.getBoundingClientRect().bottom - h2.bottom,
      };
    });
    expect(stepSmall.h, 'рядок «Наступний крок» не видно на 1024×768').toBeGreaterThan(0);
    expect(stepSmall.row, 'рядок «Наступний крок» — праворуч від «Геосцена», в одному ряду').toBe(true);
    expect(stepSmall.fits, 'текст рядка «Наступний крок» обрізано на 1024×768').toBe(true);
    expect(stepSmall.barTail, 'шапка на 1024×768 має другий ряд під кнопками').toBeLessThanOrEqual(16);
    // виграш висоти не має зникнути в заголовку «Геосцени»: під h2 — лише його поле 8 px
    expect(stepSmall.headTail, 'заголовок «Геосцени» вищий за назву на 1024×768').toBeLessThanOrEqual(9);
    expect(bar.page, 'сторінка довша за вікно на 1024×768').toBeLessThanOrEqual(bar.win);
    // Т.97 (варіант В власника 21.11.2026): до 940 px префікс «Наступний крок:» заміняє стрілка;
    // на 920 × 800 найдовша порада (решта підставлена в span тимчасово) — в одному ряду з «Геосцена»
    await page.setViewportSize({ width: 920, height: 800 });
    const LONGEST = 'гарматний модуль на складі — встановіть на перехоплювач';
    const narrow = await page.evaluate((longest) => {
      const s = document.getElementById('next-step')!;
      const rest = s.querySelector<HTMLElement>('.ns-rest')!;
      const was = rest.textContent;
      const full = s.textContent ?? '';
      rest.textContent = longest;
      const r = s.getBoundingClientRect();
      const h2 = document.querySelector('#geo-head h2')!.getBoundingClientRect();
      const out = {
        prefix: getComputedStyle(s.querySelector('.ns-prefix')!).display,
        arrow: getComputedStyle(rest, '::before').content,
        label: s.getAttribute('aria-label') === full && full.startsWith('Наступний крок: '),
        row: r.top < h2.bottom && r.bottom > h2.top && r.left >= h2.right,
        fits: s.scrollWidth <= s.clientWidth,
        headTail: document.getElementById('geo-head')!.getBoundingClientRect().bottom - h2.bottom,
      };
      rest.textContent = was;
      return out;
    }, LONGEST);
    expect(narrow.prefix, 'префікс «Наступний крок:» видно на 920 px').toBe('none');
    expect(narrow.arrow, 'стрілки перед порадою немає на 920 px').toBe('"→ "');
    expect(narrow.label, 'aria-label — не повний текст поради з префіксом').toBe(true);
    expect(narrow.row, 'найдовша порада на 920 px — не в одному ряду з «Геосцена»').toBe(true);
    expect(narrow.fits, 'найдовшу пораду обрізано на 920 px').toBe(true);
    // п28.2 (ADR-0229 п. 4): з найдовшою порадою на 920 px значок журналу (24 px) переходив другим рядом праворуч;
    // п39.3 (ADR-0276 п. 3): значка немає — заголовок в один ряд (поле 9 px під назвою, як на 1024 × 768)
    expect(narrow.headTail, 'заголовок «Геосцени» вищий за назву на 920 px').toBeLessThanOrEqual(9 + 4);
    // межа @media: 940 px — префікс сховано, 941 px — видно (аудит Vibe PR #412)
    const prefixAt = async (width: number): Promise<string> => {
      await page.setViewportSize({ width, height: 800 });
      return page.evaluate(() => getComputedStyle(document.querySelector('#next-step .ns-prefix')!).display);
    };
    expect(await prefixAt(940), 'префікс «Наступний крок:» видно на 940 px').toBe('none');
    expect(await prefixAt(941), 'префікс «Наступний крок:» сховано на 941 px').not.toBe('none');
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await test.step('Т.47: «Продовжити» після виходу з бою — сейв завантажено, старого бою немає', async () => {
    const saved = mirror.clock();
    await openSave(page); // Т.128: «Збереження» — вікно з «Меню»
    await page.locator('#btn-save-1').click();
    await expect(page.locator('#log')).toContainText('Збережено: слот 1.');
    await page.locator('#btn-save-close').click();
    // тік і бій — лише на сторінці: дзеркало лишається на точці сейву, а годинник покинутої партії йде далі
    await page.locator('#btn-tick').click();
    await expect(clock).not.toHaveText(saved);
    await page.locator('#ops button.mission').first().click();
    await page.locator('#btn-deploy').click(); // п20.4 (ADR-0168): вікно спорядження — «Висадити загін»
    await expect(page.locator('#battle-panel')).toBeVisible();
    // Т.48: авто-бій запущено до виходу і справді йде — у журналі з'явились його рядки
    const logBeforeAuto = await page.locator('#log').innerHTML();
    await page.locator('#btn-auto-battle').click();
    await expect.poll(() => page.locator('#log').innerHTML(), { timeout: 15_000 }).not.toBe(logBeforeAuto);
    // Т.116 (варіант Б): і в авто-бої хід демонів — плашка, далі підсумок (бій без дзеркала — лише вигляд і заголовок)
    const plate = page.locator('#bturn');
    await expect(plate).toHaveText('ХІД ДЕМОНІВ РОЗРИВУ…Демони діють. Зачекайте.', { timeout: AUTO_BATTLE_TIMEOUT_MS });
    await expect(page.locator('#bctx-turn')).toHaveText('хід демонів Розриву');
    await expect(plate).toHaveClass('done', { timeout: AUTO_BATTLE_TIMEOUT_MS });
    await expect(plate).toContainText(/^ХІД ДЕМОНІВ РОЗРИВУ — ПІДСУМОК.*Демонів у полі зору: \d+$/);
    await expect(page.locator('#btn-auto-battle')).toContainText('Стоп'); // підсумок авто-бій не зупиняє
    await page.locator('#btn-menu').click();
    await page.locator('#btn-menu-exit').click();
    await page.locator('#btn-exit-yes').click();
    await expect(page.locator('#start-screen')).toBeVisible();
    // Т.48: вихід зупиняє все — бій закрито вже на стартовому екрані, авто-бій далі не йде
    await expect(page.locator('#battle-panel')).toHaveClass(/hidden/);
    await expect(page.locator('#layout')).not.toHaveClass(/in-battle/);
    // три секунди на стартовому екрані (рядки авто-бою йдуть щонайрідше раз на ≈ 2 с): журнал
    // не змінюється і жоден цикл анімації (бій, геосцена, ambient) не планує кадрів
    const logAtExit = await page.locator('#log').innerHTML();
    const frames = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let n = 0;
          const orig = window.requestAnimationFrame;
          window.requestAnimationFrame = (cb) => {
            n++;
            return orig.call(window, cb);
          };
          setTimeout(() => {
            window.requestAnimationFrame = orig;
            resolve(n);
          }, 3000);
        })
    );
    expect(frames, 'після виходу на стартовий екран хтось планує кадри анімації').toBe(0);
    expect(await page.locator('#log').innerHTML(), 'журнал змінився після виходу на стартовий екран').toBe(logAtExit);
    // Т.361: після ручного сейву гра записала свіжіший слот «Авто»; крок перевіряє «Продовжити» зі слоту 1 — «Авто» прибрано
    expect(await page.evaluate(() => localStorage.getItem('rubezh.save.auto')), 'слот «Авто» не записано').not.toBeNull();
    await page.evaluate(() => localStorage.removeItem('rubezh.save.auto'));
    await page.locator('#btn-start-continue').click();
    await expect(page.locator('#start-screen')).toBeHidden();
    await expect(page.locator('#battle-panel')).toBeHidden();
    await expect(page.locator('#geo-panel')).toBeVisible();
    await expect(page.locator('#next-step')).toBeVisible();
    await expect(clock).toHaveText(saved);
    await expect(page.locator('#log')).toContainText('Завантажено: слот 1 — ' + saved);
  });

  await test.step('Т.58: стартовий екран після виходу з геосцени — кадрів ніхто не планує', async () => {
    const saved = mirror.clock();
    // тік — лише на сторінці (стан повертає «Продовжити»): запускає скан-радар геосцени на 1,2 с
    await page.locator('#btn-tick').click();
    await expect(clock).not.toHaveText(saved);
    await page.locator('#btn-menu').click();
    await page.locator('#btn-menu-exit').click();
    await page.locator('#btn-exit-yes').click();
    await expect(page.locator('#start-screen')).toBeVisible();
    await page.evaluate(() => {
      const w = window as unknown as { t58Frames: number };
      const orig = window.requestAnimationFrame;
      w.t58Frames = 0;
      window.requestAnimationFrame = (cb) => {
        w.t58Frames++;
        return orig.call(window, cb);
      };
    });
    // повернення вкладки з фону і тумблер «Анімація» (вимк → увімк) ambient на стартовому екрані не будять
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('#btn-start-settings').click();
    await page.locator('#settings-ambient').click();
    await expect(page.locator('#settings-ambient')).toHaveAttribute('aria-checked', 'false');
    await page.locator('#settings-ambient').click();
    await expect(page.locator('#settings-ambient')).toHaveAttribute('aria-checked', 'true');
    await page.locator('#settings-close').click();
    await page.waitForTimeout(1500);
    const frames = await page.evaluate(() => (window as unknown as { t58Frames: number }).t58Frames);
    expect(frames, 'на стартовому екрані хтось планує кадри анімації').toBe(0);
    // Т.361: тік записав свіжіший слот «Авто»; дзеркало — на точці слоту 1, тож «Продовжити» має взяти слот 1
    await page.evaluate(() => localStorage.removeItem('rubezh.save.auto'));
    await page.locator('#btn-start-continue').click();
    await expect(page.locator('#start-screen')).toBeHidden();
    await expect(clock).toHaveText(saved);
    // у грі ambient знову працює: цикл планує кадри
    await expect.poll(() => page.evaluate(() => (window as unknown as { t58Frames: number }).t58Frames)).toBeGreaterThan(0);
  });

  await test.step('запуск місії', async () => {
    const mission = mirror.launch(mirror.targets()[0].id);
    await page.locator('#ops button.mission').first().click();
    // п20.4 (ADR-0165 п. 7, EARS 7; ADR-0168): спершу вікно спорядження — картка на бійця загону, «Гарт» у кожного;
    // Esc закриває вікно без бою, «Висадити загін» починає бій
    const box = page.locator('#loadout-dialog');
    await expect(page.locator('#loadout-title')).toHaveText('Спорядження перед вильотом');
    await expect(box.locator('.lo-card')).toHaveCount(mission.state.units.filter((u) => u.side === 'player').length);
    // ADR-0354, ADR-0356: видно одну картку; фігура із зонами, зброя — у своїй зоні, назва — рядком під поясом
    await expect(box.locator('.lo-zone[data-zone="weapon"] [data-weapon="rifle"]')).toHaveCount(3);
    await expect(box.locator('.lo-card').filter({ visible: true })).toHaveCount(1);
    await expect(box.locator('.lo-card.on .lo-figure')).toBeVisible();
    await expect(box.locator('.lo-card.on > .lo-note')).toHaveText('АР-14 «Гарт»');
    // перший Esc закриває лише плитки вибору зони
    await box.locator('.lo-card.on .lo-zone[data-zone="weapon"]').click();
    await expect(box.locator('.lo-sheet button')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(box.locator('.lo-sheet')).toHaveCount(0);
    await expect(box).toBeVisible();
    // п34.3 (Т.352, ADR-0267 П6): вікно спорядження — непрозора панель «Нової партії» (решта вікон — у тесті тем п28.4)
    const panel = await box.locator('.screen-dialog').evaluate((d) => {
      const cs = getComputedStyle(d);
      return [cs.backgroundColor, cs.clipPath.startsWith('polygon')];
    });
    expect(panel).toEqual([expect.stringMatching(/^rgba?\(\d+, \d+, \d+(, 0\.9\d*)?\)$/), true]);
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(page.locator('#battle-panel')).toBeHidden();
    await page.locator('#ops button.mission').first().click();
    await page.locator('#btn-deploy').click();
    await expect(box).toBeHidden();
    await expect(page.locator('#battle-panel')).toBeVisible();
    await expect(page.locator('#bctx-kind')).toHaveText(mission.briefing.kind);
    await expect(page.locator('#next-step')).toBeHidden(); // Т.43: у бою рядка «Наступний крок» немає
    await expect(page.locator('#bctx-turn')).toHaveText('хід 1 · загін');
    await expect(unit).toHaveCount(0);
    // Т.32: розкладка бою на трьох розмірах вікна (журнал збоку / смугою)
    // Т.33: ціна в AP і клавіша — у кутках плиток дій
    // Т.71: плитка «Евакуація» — 2 AP, клавіша V
    // п16.4 (ADR-0147): плитка «Роль» — клавіша R, ціна за роллю вибраного (у новобранців ролі немає — порожньо)
    // п26.3 (ADR-0215): плитка «Позиція» — клавіша P, без ціни; у місії — вимкнена зі старту
    await expect(page.locator('#btoolbar > button:not([hidden]) .tb-key')).toHaveText(['1', '2', '3', 'O', 'M', 'G', 'R', 'V', 'E', 'P']);
    await expect(page.locator('#btn-position')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#btoolbar > button:not([hidden]) .tb-ap')).toHaveText([
      '3 AP',
      '5 AP',
      '4 AP',
      '3 AP',
      '4 AP',
      '4 AP',
      '',
      '2 AP',
    ]); // snap, aimed, auto, дозор, гель, граната, роль, евакуація
    await expectIcons(page, '#btoolbar > button:not([hidden]) svg.tb-icon', 36, 11); // Т.123: іконки плиток дій; п22.7 — «Стимул» без стимуляторів сховано; п26.3 — + «Позиція»
    // Т.44: туман знебарвлено, видимі клітинки відрізняються від нього: удень світліші, уночі кольорові (e2e/fog.ts)
    await expectFogReads(page, mirror, mission.briefing);
    const st = mirror.state;
    // Т.129 (ADR-0118): кільце кольору бійця під ногами — пікселі на лівому і правому краї еліпса
    // мають колір бійця за id (відстань у RGB < 90); пікселі канви від шрифту не залежать
    const rings = st.units
      .filter((u) => u.side === 'player' && u.alive)
      .map((u) => ({ x: u.pos.x * 48 + 24, y: u.pos.y * 48 + 24 + RING_DY, rx: RING_RX, hex: fighterLook(u.id).color }));
    expect(rings.length).toBeGreaterThan(0);
    const ringDist = (): Promise<number[]> =>
      page.evaluate((rs) => {
        const cx = (document.getElementById('battle') as HTMLCanvasElement).getContext('2d')!;
        return rs.flatMap((r) =>
          [-r.rx, r.rx].map((dx) => {
            const d = cx.getImageData(r.x + dx, r.y, 1, 1).data;
            const c = [1, 3, 5].map((i) => parseInt(r.hex.slice(i, i + 2), 16));
            return Math.round(Math.hypot(d[0]! - c[0]!, d[1]! - c[1]!, d[2]! - c[2]!));
          })
        );
      }, rings);
    await expect
      .poll(async () => Math.max(...(await ringDist())), { message: 'Т.129: кільця кольору бійців ' + JSON.stringify(rings) })
      .toBeLessThan(90);
    // Т.132 (ADR-0121): смуга HP — під ногами (у живого бійця на старті HP повне — зелений #7fe2a0
    // на середині смуги), а у верхньому краї клітинки, де смуга була до Т.132, зеленого немає
    const bars = rings.map((r) => ({ x: r.x, y: r.y - RING_DY + HP_BAR_Y + 1 }));
    const greenAt = (pts: { x: number; y: number }[]): Promise<number[]> =>
      page.evaluate((ps) => {
        const cx = (document.getElementById('battle') as HTMLCanvasElement).getContext('2d')!;
        return ps.map((p) => {
          const d = cx.getImageData(p.x, p.y, 1, 1).data;
          return Math.round(Math.hypot(d[0]! - 0x7f, d[1]! - 0xe2, d[2]! - 0xa0));
        });
      }, pts);
    await expect
      .poll(async () => Math.max(...(await greenAt(bars))), { message: 'Т.132: смуга HP під ногами ' + JSON.stringify(bars) })
      .toBeLessThan(40);
    const oldBars = rings.map((r) => ({ x: r.x - 12, y: r.y - RING_DY - 22 }));
    expect(Math.min(...(await greenAt(oldBars))), 'Т.132: у верхньому краї клітинки смуги HP немає').toBeGreaterThan(40);
    await expectBattleFits(page, '1440 × 900', 740);
    await page.setViewportSize({ width: 1366, height: 768 });
    await expectBattleFits(page, '1366 × 768', 640);
    await page.setViewportSize({ width: 1024, height: 768 });
    await expectBattleFits(page, '1024 × 768', 540);
    const toolbarWidth = () => page.evaluate(() => Math.round(document.getElementById('btoolbar')!.getBoundingClientRect().width));
    expect(await toolbarWidth(), 'Т.118: на 1024 × 768 плитки — один стовпчик').toBe(64);
    // Т.118 (кандидат 19): низькі вікна — плитки у два стовпчики, поле вписується у висоту без прокрутки
    for (const [width, height, minField] of [
      [1024, 600, 380],
      [1366, 600, 480],
      [1100, 540, 320], // Т.130 (аудит PR #443): картки загону в колонці не розтягують низьку панель
    ] as const) {
      await page.setViewportSize({ width, height });
      await expectBattleFits(page, `${width} × ${height}`, minField);
      expect(await toolbarWidth(), `Т.118: на ${width} × ${height} плитки — два стовпчики`).toBe(134);
    }
    // Т.577 (ADR-0311): на 900 × 700 шапка значками — в один рядок (93 → 58 px), поле вищає й плитки — одним стовпчиком;
    // ширина контейнера < висота + 144 — поле обмежене шириною (аудит PR #433)
    await page.setViewportSize({ width: 900, height: 700 });
    await expectBattleFits(page, '900 × 700', 390);
    expect(await toolbarWidth(), 'Т.577: на 900 × 700 плитки — один стовпчик').toBe(64);
    // Т.120 (кандидат 115): телефон вертикально і горизонтально
    for (const [width, height, minField, portrait] of [
      [390, 844, 330, true],
      [320, 568, 260, true],
      [844, 390, 340, false],
      [568, 320, 276, false], // і в блоці до 599 px завширшки (аудит PR #435); п34.4 (Т.353, П3): поле на висоту вікна — 320 − 44
    ] as const) {
      await page.setViewportSize({ width, height });
      await expectPhoneBattle(page, `${width} × ${height}`, minField, portrait);
      if (width === 844) {
        // Т.143: на горизонтальному телефоні тап по бійцю на канві вибирає його (cellFromPoint за масштабом показу)
        const first = mirror.squad()[0]!;
        await tap(page, first.pos);
        await expect(unit, 'Т.143: тап на 844 × 390 вибирає оперативника').toHaveAttribute('aria-label', unitLine(first));
        await page.keyboard.press('Escape');
        await expect(unit, 'Т.143: Esc знімає вибір').toHaveCount(0);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await test.step('бій: вибрати юніта → рух (тап-тап)', async () => {
    const soldier = mirror.squad()[0];
    // Т.44: зона ходу — на пікселях канви. Середній зелений канал центральної ділянки 24 × 24 px кожної клітинки
    // до і після вибору оперативника: заливка зони rgba(127,226,160,0.09) піднімає його щонайменше на 2 (на сіді сценарію — від 9,2),
    // поза зоною він не міняється. Множина таких клітинок дорівнює зоні з дзеркала (findPath до кожної клітинки).
    // п27.6 (ADR-0225): погода району (дощ, іскри, неон) міняє пікселі з кожним кадром ambient — піксельні гейти зони
    // й штриха туману — за системного «менше руху» (ambient без ефектів, ADR-0124); знято — перед перевіркою циклу нижче
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
    const greens = (): Promise<number[]> =>
      page.evaluate(() => {
        const cv = document.getElementById('battle') as HTMLCanvasElement;
        const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
        const out: number[] = [];
        for (let cy = 0; cy < cv.height / 48; cy++)
          for (let cx = 0; cx < cv.width / 48; cx++) {
            let sum = 0;
            for (let y = cy * 48 + 12; y < cy * 48 + 36; y++)
              for (let x = cx * 48 + 12; x < cx * 48 + 36; x++) sum += d[(y * cv.width + x) * 4 + 1]!;
            out.push(sum / (24 * 24));
          }
        return out;
      });
    const before = await greens();
    const reach = mirror.reach(soldier);
    // Т.143: контур зони — лінія 2 px на сторонах клітинок зони, зсунута всередину (REACH_OUTLINE
    // rgba(127,226,160,0.75), drawReachZone). Точки — середини відрізків контуру зони з клітинкою оперативника,
    // піксель під лінією; відрізки між клітинками з юнітами пропущено (спрайти, кільця, дужки вибору).
    // До вибору ці точки не зелені, після — зелені (G помітно більший за R і B, як лінія шляху)
    const occupiedAt = (x: number, y: number): boolean => mirror.state.units.some((u) => u.alive && u.pos.x === x && u.pos.y === y);
    const outline = zoneOutlineSegments(new Set(reach).add(soldier.pos.x + ',' + soldier.pos.y))
      .filter(
        (e) =>
          !occupiedAt(e.x1 - (e.nx < 0 ? 1 : 0), e.y1 - (e.ny < 0 ? 1 : 0)) &&
          !occupiedAt(e.x1 - (e.nx > 0 ? 1 : 0), e.y1 - (e.ny > 0 ? 1 : 0))
      )
      .map((e) =>
        e.x1 === e.x2
          ? { x: e.x1 * 48 + (e.nx > 0 ? 0 : -1), y: e.y1 * 48 + 24 }
          : { x: e.x1 * 48 + 24, y: e.y1 * 48 + (e.ny > 0 ? 0 : -1) }
      );
    expect(outline.length, 'Т.143: відрізки контуру зони без юнітів поруч').toBeGreaterThan(10);
    const outlineGreen = (): Promise<boolean[]> =>
      page.evaluate((ps) => {
        const cx = (document.getElementById('battle') as HTMLCanvasElement).getContext('2d')!;
        return ps.map((p) => {
          const d = cx.getImageData(p.x, p.y, 1, 1).data;
          return d[1]! - d[0]! > 40 && d[1]! - d[2]! > 25;
        });
      }, outline);
    expect((await outlineGreen()).filter(Boolean).length, 'Т.143: до вибору контуру немає').toBeLessThan(outline.length / 4);
    await tap(page, soldier.pos);
    await expect(unit).toHaveAttribute('aria-label', unitLine(soldier));
    expect(reach.size, 'Т.44: зона першого оперативника на старті (сід сценарію, 10 AP)').toBeGreaterThan(40);
    const drawn = async (): Promise<string> => {
      const after = await greens();
      const cells: string[] = [];
      after.forEach((g, i) => {
        const x = i % MISSION_MAP_W;
        const y = Math.floor(i / MISSION_MAP_W);
        // клітинки загону не рахуються: рамка вибору і спрайт міняють їхні пікселі, у зоні їх немає
        if (g - before[i]! >= 2 && !mirror.squad().some((u) => u.pos.x === x && u.pos.y === y)) cells.push(x + ',' + y);
      });
      return cells.sort().join(' ');
    };
    await expect.poll(drawn, { message: 'Т.44: зона ходу на канві = зона з дзеркала' }).toBe([...reach].sort().join(' '));
    await expect.poll(outlineGreen, { message: 'Т.143: контур зони — точки ' + JSON.stringify(outline) }).toEqual(outline.map(() => true));
    // Т.143: штрих туману — діагоналі x + y = d з кроком fogHatchStep (render.ts). Середня яскравість пікселів
    // на діагоналях вища, ніж посередині між ними, у клітинках туману без стін і юнітів (поле 4..43 px клітинки — без контуру зони)
    const fogCells: Vec2[] = [];
    const seenStart = mirror.seen();
    for (let y = 0; y < MISSION_MAP_H; y++)
      for (let x = 0; x < MISSION_MAP_W; x++)
        if (
          !seenStart.has(x + ',' + y) &&
          !mirror.state.map.blocked.has(x + ',' + y) &&
          !mirror.state.map.low?.has(x + ',' + y) &&
          !mirror.state.map.water?.has(x + ',' + y) &&
          !occupiedAt(x, y)
        )
          fogCells.push({ x, y });
    expect(fogCells.length, 'Т.143: клітинки туману на старті').toBeGreaterThan(20);
    const hatch = await page.evaluate(
      ({ cells, step }) => {
        const cx = (document.getElementById('battle') as HTMLCanvasElement).getContext('2d')!;
        let on = 0;
        let nOn = 0;
        let off = 0;
        let nOff = 0;
        for (const c of cells) {
          const d = cx.getImageData(c.x * 48, c.y * 48, 48, 48).data;
          for (let j = 4; j < 44; j++)
            for (let i = 4; i < 44; i++) {
              const k = (j * 48 + i) * 4;
              const lum = 0.299 * d[k]! + 0.587 * d[k + 1]! + 0.114 * d[k + 2]!;
              const r = (i + j + 1) % step; // зсув u + v центру пікселя від діагоналі u + v = n·step
              if (Math.min(r, step - r) < 0.5) {
                on += lum;
                nOn++;
              } else if (Math.abs(r - step / 2) < 0.5) {
                off += lum;
                nOff++;
              }
            }
        }
        return { on: on / nOn, off: off / nOff };
      },
      {
        cells: fogCells,
        step: fogHatchStep(
          await page.evaluate(() => {
            const cv = document.getElementById('battle') as HTMLCanvasElement;
            return cv.clientWidth > 0 ? cv.width / cv.clientWidth : 1;
          })
        ),
      }
    );
    expect(hatch.on - hatch.off, 'Т.143: штрих туману ' + JSON.stringify(hatch)).toBeGreaterThan(3);
    await page.emulateMedia({ reducedMotion: null }); // п27.6: погода знову грає
    // Т.143 (ADR-0124): системне «менше руху» зупиняє JS-цикл ambient (пульс стін, дихання) за увімкненої «Анімації»:
    // за 400 мс спокою бою — жодного requestAnimationFrame; знято — цикл знову планує кадри
    const rafCalls = (): Promise<number> =>
      page.evaluate(
        () =>
          new Promise<number>((done) => {
            const raf = window.requestAnimationFrame;
            let n = 0;
            window.requestAnimationFrame = (cb) => {
              n++;
              return raf(cb);
            };
            setTimeout(() => {
              window.requestAnimationFrame = raf;
              done(n);
            }, 400);
          })
      );
    expect(await rafCalls(), 'Т.143: ambient бою планує кадри').toBeGreaterThan(0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await rafCalls(), 'Т.143: «менше руху» — 0 кадрів ambient').toBe(0);
    await page.emulateMedia({ reducedMotion: null });
    expect(await rafCalls(), 'Т.143: «менше руху» знято — цикл знову планує кадри').toBeGreaterThan(0);
    // Т.33: причина під неактивною плиткою — у загоні на старті немає гелю
    await expect(page.locator('#btn-medkit .tb-cap')).toHaveText('без гелю');
    // ADR-0081: демон у тумані не видає себе — тап по його клітинці дає те
    // саме прев'ю шляху, що й по порожній невидимій
    const probe = mirror.fogProbe(soldier);
    await tap(page, probe.cell);
    await expect(info).toContainText(probe.hint);
    // Т.137: шлях, дорожчий за AP, — червоний (лінія, коло цілі і плашка ціни); ходу немає
    const far = mirror.farOption(soldier);
    await tap(page, far.cell);
    await expect(info).toContainText('Не вистачає AP: шлях ' + far.cost + ' проти ' + soldier.ap);
    await expectPathPreview(
      page,
      soldier.pos,
      far.path,
      far.cost,
      'short',
      'Т.137: червоний шлях і плашка ціни',
      mirror.state.units.filter((u) => u.alive).map((u) => u.pos)
    );
    const option = mirror.moveOption(soldier);
    await tap(page, option.cell); // перший тап — прев'ю шляху
    await expect(info).toContainText('Шлях: ' + option.cost + ' AP');
    await expectPathPreview(
      page,
      soldier.pos,
      option.path,
      option.cost,
      'ok',
      'Т.137: зелений шлях і плашка ціни',
      mirror.state.units.filter((u) => u.alive).map((u) => u.pos)
    );
    // Т.44: шлях — лінією на пікселях канви. Зелені (G помітно більший за R і B; колір лінії rgba(127,226,160,0.95)):
    // центр цілі (коло) і середина кожного відрізка від оперативника через клітинки шляху — крім точок під плашкою ціни
    // (Т.137, аудит PR #450: з Т.119 плашка збоку від цілі — місце з pathLabelBox, з запасом 2 px). Від шрифту не залежить.
    const centers = [soldier.pos, ...option.path].map((c) => ({ x: c.x * 48 + 24, y: c.y * 48 + 24 }));
    const goal = centers[centers.length - 1]!;
    const shownPx = await page.evaluate(() => {
      const cv = document.getElementById('battle') as HTMLCanvasElement;
      return cv.clientWidth > 0 ? cv.width / cv.clientWidth : 1;
    });
    const kLabel = pathLabelScale(shownPx);
    const labelCell = option.path[option.path.length - 1]!;
    const prevCell = option.path.length > 1 ? option.path[option.path.length - 2]! : soldier.pos;
    const label = pathLabelBox(
      labelCell,
      48,
      (option.cost + ' AP').length * PATH_LABEL_CHAR_W * kLabel,
      960,
      kLabel,
      prevCell.x > labelCell.x
    );
    const underLabel = (p: { x: number; y: number }): boolean =>
      p.x >= label.x - 2 && p.x <= label.x + label.w + 2 && p.y >= label.y - 2 && p.y <= label.y + label.h + 2;
    const points = [goal];
    for (let i = 1; i < centers.length; i++) {
      const m = { x: (centers[i - 1]!.x + centers[i]!.x) / 2, y: (centers[i - 1]!.y + centers[i]!.y) / 2 };
      if (!underLabel(m)) points.push(m);
    }
    const greenAt = (): Promise<boolean[]> =>
      page.evaluate((ps) => {
        const cv = document.getElementById('battle') as HTMLCanvasElement;
        const cx = cv.getContext('2d')!;
        return ps.map((p) => {
          const d = cx.getImageData(p.x, p.y, 1, 1).data;
          return d[1]! - d[0]! > 40 && d[1]! - d[2]! > 25;
        });
      }, points);
    await expect.poll(greenAt, { message: 'Т.44: шлях лінією — точки ' + JSON.stringify(points) }).toEqual(points.map(() => true));
    // Т.137: зміна вікна одразу перемальовує канву за новим масштабом показу: межа зору (Т.119:
    // max(2, 1,4 px buffer'а на CSS px)) на телефоні товща. Без кадрів ambient — rAF підмінено, чинний
    // кадр дограв за 300 мс; курсор — поза канвою до зміни (Esc знімає прев'ю, тож mouseleave не перемальовує),
    // інакше перемальовку дав би обробник миші, а не resize. Товщина — медіана числа блакитних пікселів
    // поперек вертикальних відрізків межі (клітинки без юнітів, рядки 2–17)
    const seenNow = mirror.seen();
    const occupied = (x: number, y: number): boolean => mirror.state.units.some((u) => u.alive && u.pos.x === x && u.pos.y === y);
    const edges: Vec2[] = [];
    for (let y = 2; y < MISSION_MAP_H - 2; y++)
      for (let x = 1; x < MISSION_MAP_W - 1; x++) {
        const a = seenNow.has(x - 1 + ',' + y);
        const b = seenNow.has(x + ',' + y);
        const rowSame = (dy: number): boolean => seenNow.has(x - 1 + ',' + (y + dy)) === a && seenNow.has(x + ',' + (y + dy)) === b;
        if (a !== b && rowSame(-1) && rowSame(1) && !occupied(x - 1, y) && !occupied(x, y)) edges.push({ x: x * 48, y: y * 48 + 24 });
      }
    expect(edges.length, 'Т.137: вертикальні відрізки межі зору на старті').toBeGreaterThan(2);
    const borderPx = (): Promise<number> =>
      page.evaluate((es) => {
        const cx = (document.getElementById('battle') as HTMLCanvasElement).getContext('2d')!;
        const counts = es.map((e) => {
          const d = cx.getImageData(e.x - 10, e.y, 21, 1).data;
          let n = 0;
          for (let i = 0; i < 21; i++) if (d[i * 4 + 2]! - d[i * 4]! > 55 && d[i * 4 + 2]! > 120) n++;
          return n;
        });
        counts.sort((p, q) => p - q);
        return counts[Math.floor(counts.length / 2)]!;
      }, edges);
    await page.keyboard.press('Escape');
    await page.mouse.move(0, 0);
    const vp = page.viewportSize()!;
    // заглушка не губить колбеки: ambient тримає хендл кадру і сам цикл не відновить (аудит PR #450) —
    // після вимірів кожен відкладений колбек іде в справжній rAF
    await page.evaluate(() => {
      const w = window as unknown as { t137Raf?: typeof requestAnimationFrame; t137Q?: FrameRequestCallback[] };
      w.t137Raf = window.requestAnimationFrame;
      w.t137Q = [];
      window.requestAnimationFrame = (cb) => {
        w.t137Q!.push(cb);
        return 0;
      };
    });
    await page.waitForTimeout(300);
    const wide = await borderPx();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(borderPx, { message: 'Т.137: resize до 390 × 844 — межа зору товща (було ' + wide + ' px)' }).toBeGreaterThan(wide);
    await page.setViewportSize(vp);
    await expect.poll(borderPx, { message: 'Т.137: resize назад — межа зору як була' }).toBe(wide);
    const waiting = await page.evaluate(() => {
      const w = window as unknown as { t137Raf?: typeof requestAnimationFrame; t137Q?: FrameRequestCallback[] };
      if (w.t137Raf !== undefined) window.requestAnimationFrame = w.t137Raf;
      const q = w.t137Q ?? [];
      for (const cb of q) window.requestAnimationFrame(cb);
      return q.length;
    });
    expect(waiting, 'Т.137: цикл ambient чекав кадру під заглушкою — і знову планується').toBeGreaterThan(0);
    await tap(page, soldier.pos); // Esc зняв вибір і прев'ю — вибрати знову
    await expect(unit).toHaveAttribute('aria-label', unitLine(soldier));
    await tap(page, option.cell);
    await expect(info).toContainText('Шлях: ' + option.cost + ' AP');
    // Т.45: зведений постріл ховає прев'ю шляху — ті самі точки більше не зелені, наведення на ціль
    // його не повертає і підказку режиму не переписує; Esc знімає режим, тап знову дає прев'ю
    await page.keyboard.press('Digit1');
    await expect(page.locator('#btn-snap')).toHaveClass(/armed/);
    const armedHint = await info.textContent();
    // миша ще стоїть на цілі після тапу: шлях ховає сама умова малювання, без жодного наведення
    await expect.poll(greenAt, { message: 'Т.45: одразу після зведення шляху немає' }).toEqual(points.map(() => false));
    await page.locator('#battle').hover({ position: { x: 3, y: 3 } });
    const box = (await page.locator('#battle').boundingBox())!;
    const goalCell = option.path[option.path.length - 1]!;
    await page.locator('#battle').hover({
      position: { x: ((goalCell.x + 0.5) * box.width) / MISSION_MAP_W, y: ((goalCell.y + 0.5) * box.height) / MISSION_MAP_H },
    });
    await expect.poll(greenAt, { message: 'Т.45: у режимі пострілу шляху немає' }).toEqual(points.map(() => false));
    await expect(info).toHaveText(armedHint ?? '');
    await page.keyboard.press('Escape');
    await tap(page, option.cell); // режим знято: перший тап — знову прев'ю
    await expect(info).toContainText('Шлях: ' + option.cost + ' AP');
    await expect.poll(greenAt, { message: 'Т.45: після Esc шлях повернувся' }).toEqual(points.map(() => true));
    await tap(page, option.cell); // повторний тап — хід
    mirror.move(soldier, option);
    await expect(info).toContainText(soldier.name + ': рух.');
    await expect(unit).toHaveAttribute('aria-label', unitLine(soldier));
  });

  await test.step('бій: дозор → кінець ходу (хід демонів)', async () => {
    const guard = mirror.squad()[1];
    await tap(page, guard.pos);
    await expect(unit).toHaveAttribute('aria-label', unitLine(guard));
    await page.locator('#btn-ow').click();
    mirror.overwatch(guard);
    await expect(info).toContainText(guard.name + ' у дозорі');
    await expect(unit).toHaveAttribute('aria-label', unitLine(guard));

    const actions = await endTurnOnPage(page, mirror, 'tap');
    expect(mirror.outcome(), 'бій скінчився в перший хід демонів').toBe('триває');
    await expectBattleFits(page, 'підсумок ходу демонів', 740);
    await expect(info).toContainText('Хід демонів Розриву відпрацьовано (' + actions + ' дій)');
    await expect(page.locator('#bctx-turn')).toHaveText('хід ' + mirror.state.turn + ' · загін');
    // Т.130 (vibe-audit PR #443): клік по картці — перша дія гравця, прибирає підсумок, як тап по полю
    await page.locator(`#bsquad .sq-card[data-unit="${mirror.squad()[0].id}"]`).click();
    await expect(page.locator('#bturn')).toBeHidden();
    await expectSquad(page, mirror);
  });

  await test.step('бій: постріл у видиму ціль (тап-тап)', async () => {
    let shot = mirror.shotOption('snap');
    for (let i = 0; i < MAX_TURNS_TO_TARGET && shot === null; i++) {
      await endTurnOnPage(page, mirror, 'space');
      expect(mirror.outcome(), 'бій скінчився до першого пострілу загону').toBe('триває');
      await expectSquad(page, mirror);
      shot = mirror.shotOption('snap');
    }
    if (shot === null) throw new Error('За ' + MAX_TURNS_TO_TARGET + ' ходів жоден демон не вийшов на лінію вогню');
    await tap(page, shot.shooter.pos);
    await expect(unit).toHaveAttribute('aria-label', unitLine(shot.shooter));
    await page.locator('#btn-snap').click();
    // п20.5 (кандидат 202 а; рішення власника «А. Прибрати шанс»): рядок зведення — без шансу; перший тап по цілі —
    // шанс з укриттям (дзеркало)
    await expect(info).toContainText(shot.shooter.weapon.modes.snap.apCost + ' AP · тапніть обведену ціль — шанс з укриттям');
    await tap(page, shot.target.pos); // перший тап — шанс влучання
    await expect(info).toContainText('~' + shot.chancePct + '% · повторний тап у цю саму ціль — постріл');
    await tap(page, shot.target.pos); // повторний тап — постріл
    mirror.shoot(shot, 'snap');
    if (mirror.outcome() !== 'триває') return;
    await expect(unit).toHaveAttribute('aria-label', unitLine(shot.shooter));
    if (shot.target.alive && mirror.sees(shot.target)) {
      await tap(page, shot.target.pos); // без зведеного режиму — характеристики демона: HP після пострілу
      await expect(info).toContainText(enemyLine(shot.target));
      await expectEnemyMenu(page, mirror, shot); // Т.131: і меню на ворогові
      await page.keyboard.press('Escape'); // Esc закриває меню, вибір бійця лишається
      await expect(page.locator('#benemy')).toBeHidden();
      await expect(unit).toHaveAttribute('aria-label', unitLine(shot.shooter));
      // кнопка меню стріляє одразу — AP і результат, як у дзеркалі
      if (shot.shooter.ap >= shot.shooter.weapon.modes.snap.apCost) {
        await tap(page, shot.target.pos);
        await page.locator('#benemy [data-act="snap"]').click();
        await expect(page.locator('#benemy')).toBeHidden();
        await expect(info).toContainText('(швидкий). AP');
        mirror.shoot(shot, 'snap');
        if (mirror.outcome() !== 'триває') return;
        await expect(unit).toHaveAttribute('aria-label', unitLine(shot.shooter));
      }
    }
  });

  await test.step('бій: авто-бій до результату → повернення на геосцену', async () => {
    if (mirror.outcome() === 'триває') {
      // Т.46: зведений постріл авто-бій знімає — плитка не лишається зведеною (стан бою зведення не міняє)
      await page.keyboard.press('Digit1');
      await expect(page.locator('#btn-snap')).toHaveClass(/armed/);
      await page.locator('#btn-auto-battle').click();
      await expect(page.locator('#btn-snap')).not.toHaveClass(/armed/);
      mirror.autoBattle();
    }
    const turns = mirror.state.turn;
    const aliens = mirror.state.units.filter((u) => u.side === 'alien');
    const banner = mirror.finish();
    await expect(page.locator('#bresult .banner')).toHaveText(banner, { timeout: AUTO_BATTLE_TIMEOUT_MS });
    // Т.33: картка результату — хід і знищені демони, як у дзеркалі
    await expect(page.locator('#bresult .rrow').nth(0)).toHaveText('Ходів' + turns);
    await expect(page.locator('#bresult .rrow').nth(1)).toHaveText(
      'Демонів знищено' + aliens.filter((u) => !u.alive).length + ' з ' + aliens.length
    );
    await expectBattleFits(page, 'результат бою', 740);
    await leaveBattle(page);
    await expect(page.locator('#geo-panel')).toBeVisible();
    await expect(page.locator('#battle-panel')).toBeHidden();
    // п16.4 (EARS 4): підвищені до «Боєць» без ролі — вікно вибору ролі по черзі; сценарій обирає снайпера, дзеркало — теж;
    // п22.3 (ADR-0185): розвилки «Сержанта» й «Ветерана» — те саме вікно, сценарій обирає першу гілку
    for (let next = mirror.nextPromotion(); next !== null; next = mirror.nextPromotion()) {
      await expect(page.locator('#role-dialog-title')).toHaveText(next.title);
      if (next.tier === 'role') {
        await page.locator('#btn-role-sniper').click();
        mirror.chooseRole(next.id, 'sniper');
      } else {
        const first = page.locator('#role-dialog .role-pick').first();
        const branch = (await first.getAttribute('data-branch')) as CareerBranch;
        await first.click();
        mirror.chooseBranch(next.id, branch);
      }
    }
    await expect(page.locator('#role-dialog')).toBeHidden();
    // відбиток бою в ростері: хто вижив, HP і вбивства кожного — як у дзеркалі
    await expect(page.locator('#roster .soldier')).toHaveText(mirror.rosterRows());
    await expect(page.locator('#ready')).toHaveText(mirror.readyChip());
  });

  await test.step('геосцена: +1 тік, +1 доба', async () => {
    // Т.144 (ADR-0125, рішення власника «А. Спокійно»): за «менше руху» скан-радар тіку — спокійна копія
    // ≈ ½ тривалості (ambient за «менше руху» кадрів не планує, Т.143); кадри є (анімація не вимкнена зовсім).
    // п52.5 (Т.499): міряємо не настінним часом (раніше `last < 900` мс падало на перевантаженому CI), а відношенням —
    // повна розгортка наступного тіку в тому самому прогоні мусить бути помітно довшою за спокійну;
    // тумблер «Анімація» на час виміру вимкнено — цикл ambient не планує кадрів, і останній кадр — це саме розгортка
    const scanTick = (): Promise<{ n: number; last: number }> =>
      page.evaluate(
        () =>
          new Promise<{ n: number; last: number }>((done) => {
            const raf = window.requestAnimationFrame;
            const t0 = performance.now();
            let n = 0;
            let last = 0;
            window.requestAnimationFrame = (cb) => {
              n++;
              last = performance.now() - t0;
              return raf(cb);
            };
            document.getElementById('btn-tick')!.click();
            setTimeout(() => {
              window.requestAnimationFrame = raf;
              done({ n, last: Math.round(last) });
            }, 2200);
          })
      );
    const ambientBtn = page.locator('#settings-ambient');
    if ((await ambientBtn.getAttribute('aria-checked')) === 'true') await ambientBtn.evaluate((b) => (b as HTMLButtonElement).click());
    await expect(ambientBtn).toHaveAttribute('aria-checked', 'false');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const scan = await scanTick();
    await page.emulateMedia({ reducedMotion: null });
    mirror.tick();
    await expect(clock).toHaveText(mirror.clock());
    const full = await scanTick();
    mirror.tick();
    await expect(clock).toHaveText(mirror.clock());
    await ambientBtn.evaluate((b) => (b as HTMLButtonElement).click()); // тумблер — як був
    await expect(ambientBtn).toHaveAttribute('aria-checked', 'true');
    expect(scan.n, 'Т.144: спокійний скан-радар грає ' + JSON.stringify(scan)).toBeGreaterThan(3);
    expect(scan.last, 'Т.144: спокійний скан-радар коротший за повний ' + JSON.stringify({ scan, full })).toBeLessThan(full.last * 0.8);
    // Т.43: «+1 доба» зупиняється на виявленні й приземленні зонда, «До події» —
    // на першій події; дзеркало рухається за тим самим правилом (mirror.ts).
    // Т.43: рядок «Наступний крок» — текст за станом дзеркала (цілі місії, зонди в повітрі)
    const stepText = (): string => {
      const landed = mirror.targets().filter((u) => u.status === 'приземлився');
      if (landed.length > 0) {
        const hours = (Math.min(...landed.map((u) => u.landedTicksLeft)) * TICK_MINUTES) / 60;
        return 'Наступний крок: зонд приземлився — запустіть місію (вікно ' + String(hours).replace('.', ',') + ' год)'; // п24.4: кома
      }
      if (mirror.detected().some((u) => u.status === 'летить'))
        return 'Наступний крок: зонд у повітрі — перехопіть або чекайте приземлення';
      // п27.3 (ADR-0222; 245 (в)): техноманта сценарій не наймає, а кредитів на найм вистачає — порада лабораторії
      return 'Наступний крок: найміть техноманта в «Лабораторії»';
    };
    await expect(page.locator('#next-step')).toHaveText(stepText());
    // Т.80: рядок — у заголовку «Геосцени» праворуч від назви, не в шапці; текст не обрізано
    const stepBox = await page.evaluate(() => {
      const s = document.getElementById('next-step')!;
      const r = s.getBoundingClientRect();
      const h2 = document.querySelector('#geo-head h2')!.getBoundingClientRect();
      return {
        inBar: s.closest('#topbar') !== null,
        row: r.top < h2.bottom && r.bottom > h2.top && r.left >= h2.right,
        fits: s.scrollWidth <= s.clientWidth,
        headTail: document.getElementById('geo-head')!.getBoundingClientRect().bottom - h2.bottom,
      };
    });
    expect(stepBox.inBar, 'рядок «Наступний крок» не має бути в шапці').toBe(false);
    expect(stepBox.row, 'рядок «Наступний крок» — праворуч від «Геосцена», в одному ряду').toBe(true);
    expect(stepBox.fits, 'текст рядка «Наступний крок» обрізано').toBe(true);
    expect(stepBox.headTail, 'заголовок «Геосцени» вищий за назву').toBeLessThanOrEqual(9);
    // Т.79: клік по рядку веде до кнопки дії: фокус і підсвітка на ній
    await page.locator('#next-step').click();
    const focused = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return { id: a?.id ?? '', cls: a?.className ?? '', tag: a?.tagName ?? '' };
    });
    expect(focused.tag, 'клік по «Наступний крок» не дав фокус кнопці дії').toBe('BUTTON');
    expect(focused.cls, 'кнопка дії не підсвічена').toContain('step-target');
    expect(focused.id, 'фокус лишився на самому рядку').not.toBe('next-step');
    await page.locator('#btn-day').click();
    const dayTicks = mirror.dayWithStops();
    await expect(page.locator('#next-step')).toHaveText(stepText());
    await expect(clock).toHaveText(mirror.clock());
    await expect(page.locator('#btn-event')).toHaveAttribute('aria-label', 'До події'); // Т.577: значок
    await page.locator('#btn-event').click();
    const eventTicks = mirror.toEvent();
    await expect(clock).toHaveText(mirror.clock());
    // пробіл на геосцені — завжди «До події»: і з фокусом на «До події» (один раз, не двічі),
    // і після кліку «+1 тік», коли фокус лишився на ній (не ще один тік)
    await page.keyboard.press('Space');
    mirror.toEvent();
    await expect(clock).toHaveText(mirror.clock());
    await page.locator('#btn-tick').click();
    mirror.tick();
    await page.keyboard.press('Space');
    const spaceTicks = mirror.toEvent();
    await expect(clock).toHaveText(mirror.clock());
    expect(spaceTicks, 'пробіл після «+1 тік» має пройти більше одного тіку — інакше крок не відрізняє його від кнопки').toBeGreaterThan(1);
    // Т.98: кнопку, вибрану клавішею Tab (рамка фокусу), пробіл натискає сам — «+1 тік», а не «До події»;
    // T / D — «+1 тік» / «+1 доба», N — «Наступний крок» (фокус на кнопці дії)
    await page.locator('#btn-event').click();
    mirror.toEvent();
    await expect(clock).toHaveText(mirror.clock());
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('#btn-tick')).toBeFocused();
    await page.keyboard.press('Space');
    mirror.tick();
    await expect(clock).toHaveText(mirror.clock());
    await page.keyboard.press('t');
    mirror.tick();
    await expect(clock).toHaveText(mirror.clock());
    await page.keyboard.press('d');
    mirror.dayWithStops();
    await expect(clock).toHaveText(mirror.clock());
    await expect(page.locator('#next-step')).toHaveText(stepText());
    await page.keyboard.press('n');
    await expect(page.locator(':focus'), 'N не дав фокус кнопці дії').toHaveClass(/step-target/);
    // на сіді сценарію хоч одна з двох кнопок стає раніше за добу — інакше крок нічого не перевіряє
    expect(Math.min(dayTicks, eventTicks), 'зупинка на події раніше за 48 тіків').toBeLessThan(TICKS_PER_DAY);
    await expect(page.locator('#ops [id^="op-probe-"]')).toHaveCount(mirror.detected().length);
    await expect(page.locator('#ready')).toHaveText(mirror.readyChip()); // лікарня тікає разом з геосценою
  });

  await test.step('сейв → лоад', async () => {
    const saved = mirror.clock();
    await openSave(page); // Т.128: «Збереження» — вікно з «Меню»; фокус на «Закрити»
    await expect(page.locator('#btn-save-close')).toBeFocused();
    await expectIcons(page, '#save-dialog h2 svg.h-icon', 22, 1, 'y'); // Т.128: іконка заголовка вікна
    await page.locator('#btn-save-1').click();
    await expect(page.locator('#log')).toContainText('Збережено: слот 1.');
    await expect(page.locator('#save-dialog')).toBeVisible(); // «Зберегти» вікно не закриває
    await page.keyboard.press('Escape');
    await expect(page.locator('#save-dialog')).toBeHidden();
    await expect(page.locator('#btn-menu')).toBeFocused();
    await page.locator('#btn-tick').click();
    mirror.tick();
    await expect(clock).toHaveText(mirror.clock());
    await openSave(page);
    await page.locator('#btn-load-1').click();
    await expect(page.locator('#save-dialog')).toBeHidden(); // вдале «Завантажити» закриває вікно
    await expect(clock).toHaveText(saved);
    await expect(page.locator('#log')).toContainText('Завантажено: слот 1 — ' + saved);
  });

  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

// Т.61: екран перемоги і рядок-пояснення невдалого «Продовжити» — на сторінці, а не лише класом hidden.
// Наскрізні тести на сторінці (jsdom) розкладки не мають: кнопка з display:none чи рядок без стилів їх проходять.
// Екран перемоги — правкою сейву (campaign.status = 'перемога'), як у наскрізному тесті Т.58; невдале
// «Продовжити» — сейвом, метадані якого читаються, а партія відмовляє: доктрина обрана, а її картка ще в черзі (#762).
const T61_VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
];

// Т.61: що бачить гравець у центрі елемента — сам елемент (не перекритий), повна непрозорість з предками,
// непрозорий текст не меншого за 12 px кегля, текст не обрізано по ширині
const t61Look = (page: Page, id: string) =>
  page.evaluate((elId) => {
    const el = document.getElementById(elId)!;
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    let opacity = 1;
    for (let e: Element | null = el; e !== null; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
    const s = getComputedStyle(el);
    const rgba = (c: string): number[] => (c.match(/[\d.]+/g) ?? []).map(Number);
    return {
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      h: r.height,
      w: r.width,
      onTop: hit !== null && el.contains(hit),
      opacity,
      color: rgba(s.color),
      background: rgba(s.backgroundColor),
      fontSize: parseFloat(s.fontSize),
      fits: el.scrollWidth <= el.clientWidth,
    };
  }, id);

const t61Visible = (b: Awaited<ReturnType<typeof t61Look>>, label: string): void => {
  expect(b.onTop, label + ': елемент перекрито').toBe(true);
  expect(b.opacity, label + ': елемент прозорий').toBe(1);
  expect(b.color[3] ?? 1, label + ': текст прозорий').toBeGreaterThanOrEqual(0.9);
  expect(b.fontSize, label + ': кегль тексту менший за 12 px').toBeGreaterThanOrEqual(12);
  expect(b.fits, label + ': текст обрізано').toBe(true);
};

// Т.94 (рішення власника 21.11.2026, варіант А): вікна до 760 px заввишки — стовпчик, альбомні до 480 px
// (з Т.126 — до 560 px) — дві колонки; перетин рамок (і по висоті, і по ширині) — накриття
const T94_VIEWPORTS = [
  { width: 1280, height: 740 },
  { width: 800, height: 600 },
  { width: 568, height: 270 },
  { width: 320, height: 568 },
  { width: 320, height: 480 }, // Т.96: з банером тут була прокрутка 32 px
  { width: 320, height: 512 },
  { width: 375, height: 667 },
  { width: 568, height: 320 },
  { width: 640, height: 360 },
  { width: 667, height: 375 },
  // Т.126 (залишок кандидата 102): з банером тут була прокрутка 42 / 7 px і 12–31 px на альбомних 481–515 px
  { width: 320, height: 420 },
  { width: 320, height: 460 },
  { width: 720, height: 481 },
  { width: 800, height: 500 },
  { width: 900, height: 515 },
  // Т.126 (аудит PR #440): нова межа двох колонок — альбомні до 560 px і перші вікна над нею
  { width: 1024, height: 540 },
  { width: 700, height: 560 },
  { width: 1000, height: 561 },
];
const t94Layout = async (page: Page, label: string): Promise<void> => {
  const m = await page.evaluate(() => {
    const sels = ['#start-note', '#start-logo', '.start-tagline', '#start-screen .start-menu', '.start-version'];
    const boxes = sels
      .map((sel) => [sel, document.querySelector(sel)] as const)
      .filter(([, e]) => e !== null && !e.classList.contains('hidden'))
      .map(([sel, e]) => {
        const r = e!.getBoundingClientRect();
        return { sel, t: r.top, b: r.bottom, l: r.left, r: r.right };
      });
    const sc = document.getElementById('start-screen')!;
    return {
      boxes,
      w: document.documentElement.clientWidth,
      h: innerHeight,
      scroll: sc.scrollHeight - sc.clientHeight,
      hscroll: sc.scrollWidth - sc.clientWidth,
    };
  });
  expect(m.scroll, label + ': стартовий екран прокручується').toBeLessThanOrEqual(1);
  // Т.126: кільце героя (::before / ::after) і збільшений логотип не дають прокрутки вбік
  expect(m.hscroll, label + ': стартовий екран прокручується вбік').toBeLessThanOrEqual(1);
  for (const x of m.boxes) {
    expect(x.t >= 0 && x.l >= 0 && x.b <= m.h && x.r <= m.w, label + ': ' + x.sel + ' за краєм вікна').toBe(true);
  }
  for (const [i, a] of m.boxes.entries())
    for (const b of m.boxes.slice(i + 1)) {
      const cross = Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0 && Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0;
      expect(cross, label + ': ' + a.sel + ' накриває ' + b.sel).toBe(false);
    }
  for (const id of ['btn-start-new', 'btn-start-continue', 'btn-start-settings', 'btn-start-help']) {
    const b = await t61Look(page, id);
    expect(b.onTop, label + ': #' + id + ' перекрито').toBe(true);
    expect(b.h, label + ': #' + id + ' нижча за тач-ціль 44 px').toBeGreaterThanOrEqual(44);
  }
};

test('Т.61: екран перемоги і рядок-пояснення стартового екрана — видно на трьох розмірах вікна', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close'); // перший візит — «Як грати» поверх стартового екрана
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true)); // Т.218: сід — у «Додатково»
  await page.locator('#new-game-seed').fill(String(SEED));
  await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check(); // Т.218: картки складності
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo')).toBeVisible();
  await openSave(page); // Т.128: «Збереження» — вікно з «Меню»
  await page.locator('#btn-save-1').click();
  await expect(page.locator('#log')).toContainText('Збережено: слот 1.'); // вікно лишається — далі «Завантажити»
  const good = await page.evaluate(() => localStorage.getItem('rubezh.save.1')!);
  const won = JSON.parse(good) as { state: { campaign: { status: string } } };
  won.state.campaign.status = 'перемога';
  const bad = JSON.parse(good) as { state: { campaign: Record<string, unknown>; story: { seen: string[]; queue: unknown[] } } };
  bad.state.campaign.doctrine = 'watch'; // метадані читаються, розбір партії відмовляє
  bad.state.story.seen.push('doctrine');
  bad.state.story.queue.push({ card: 'doctrine', choice: true });

  await test.step('екран перемоги: три кнопки видно в межах вікна, без накладань', async () => {
    await page.evaluate((s) => localStorage.setItem('rubezh.save.1', s), JSON.stringify(won));
    await page.locator('#btn-load-1').click();
    await expect(page.locator('#campaign-victory')).toBeVisible();
    const ids = ['btn-continue', 'btn-play-again', 'btn-victory-exit'];
    await expect(page.locator('#campaign-victory button:visible')).toHaveText(['Грати далі', 'Грати знов', 'На стартовий екран']); // п33.2: «Нова гра+» — лише після третьої перемоги
    for (const size of T61_VIEWPORTS) {
      await page.setViewportSize(size);
      const label = size.width + ' × ' + size.height;
      for (const id of ids) {
        await expect(page.locator('#' + id), label + ': #' + id).toBeVisible();
        await expect(page.locator('#' + id), label + ': #' + id).toBeInViewport({ ratio: 1 });
      }
      const boxes = [];
      for (const id of ids) boxes.push(await t61Look(page, id));
      for (const [i, b] of boxes.entries()) {
        t61Visible(b, label + ': #' + ids[i]);
        expect(b.h, label + ': кнопка нижча за тач-ціль 44 px').toBeGreaterThanOrEqual(44);
        expect(b.w, label + ': кнопка вужча за 44 px').toBeGreaterThanOrEqual(44);
      }
      for (let i = 1; i < boxes.length; i++)
        expect(
          boxes[i]!.top >= boxes[i - 1]!.bottom || boxes[i]!.left >= boxes[i - 1]!.right,
          label + ': кнопки накладаються' // #1174: плитки — одна за одною в ряд чи під попередньою
        ).toBe(true);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('#btn-victory-exit').click(); // одразу після завантаження незбережених дій немає
    await expect(page.locator('#start-screen')).toBeVisible();
    await expect(page.locator('#campaign-victory')).toBeHidden();
  });

  await test.step('Т.126 (ADR-0116): вигляд стартового екрана і анімація — тумблер «Анімація», «менше руху»', async () => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.mouse.move(0, 0);
    const look = (): Promise<Record<string, unknown>> =>
      page.evaluate(() => {
        const sc = document.getElementById('start-screen')!;
        const hero = document.querySelector('.start-hero')!;
        const logo = document.querySelector('#start-logo-img');
        const nb = getComputedStyle(document.getElementById('btn-start-new')!);
        const help = getComputedStyle(document.getElementById('btn-start-help')!);
        return {
          sparks: getComputedStyle(sc, '::before').animationName,
          // п21.7: шарів кільця (::before) і відблиску (::after) немає — content none
          ring: getComputedStyle(hero, '::before').content,
          sweep: getComputedStyle(hero, '::after').content,
          mask: logo !== null && getComputedStyle(logo).maskImage.startsWith('radial-gradient'), // ассет є у збірці
          main: [nb.backgroundImage.includes('linear-gradient'), nb.color],
          menu: [help.clipPath.startsWith('polygon'), help.textTransform],
        };
      });
    // п21.7 (кандидат 211 а): кільця й відблиску немає — на тлі свій намальований портал; іскри — як Т.126
    const on = { sparks: 'start-sparks', ring: 'none', sweep: 'none', mask: true };
    const still = { sparks: 'none', ring: 'none', sweep: 'none', mask: true };
    const kit = { main: [true, 'rgb(26, 18, 4)'], menu: [true, 'uppercase'] };
    expect(await look()).toEqual({ ...on, ...kit });
    await page.locator('#btn-start-settings').click();
    await page.locator('#settings-ambient').click();
    await page.locator('#settings-close').click();
    expect(await look(), 'тумблер «Анімація» вимкнено').toEqual({ ...still, ...kit });
    await page.locator('#btn-start-settings').click();
    await page.locator('#settings-ambient').click();
    await page.locator('#settings-close').click();
    expect(await look()).toEqual({ ...on, ...kit });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await look(), 'системне «менше руху»').toEqual({ ...still, ...kit });
    // Т.145 (рішення власника «А»): рядок-пояснення під тумблером лише за «менше руху»; підпис кнопки — вибір гравця
    const note = page.locator('#settings-motion-note');
    await page.locator('#btn-start-settings').click();
    await expect(page.locator('#settings-ambient')).toHaveAttribute('aria-checked', 'true');
    await expect(note).toBeVisible();
    await expect(note).toHaveText('Увімкнено системне «менше руху»: живі ефекти вимкнено, анімації бою — спокійні.');
    await page.emulateMedia({ reducedMotion: null });
    await expect(note, 'знято «менше руху» при відкритому вікні').toBeHidden();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(note, 'увімкнено «менше руху» при відкритому вікні').toBeVisible();
    await page.locator('#settings-close').click();
    await page.emulateMedia({ reducedMotion: null });
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await test.step('Т.221 (ADR-0177): «Нова партія» в стилі старту; множник не переноситься окремим рядком; вікно — у межах', async () => {
    const look = (): Promise<Record<string, unknown>> =>
      page.evaluate(() => {
        const panel = getComputedStyle(document.querySelector('#new-game-dialog .screen-dialog')!);
        const card = getComputedStyle(document.querySelector('#new-game-preset .preset-card')!);
        const start = getComputedStyle(document.getElementById('btn-new-game-start')!);
        const cancel = getComputedStyle(document.getElementById('btn-new-game-cancel')!);
        return {
          panel: [panel.clipPath.startsWith('polygon'), panel.backgroundColor !== 'rgba(0, 0, 0, 0)'],
          card: [card.clipPath.startsWith('polygon'), card.borderRadius],
          start: [start.backgroundImage.includes('linear-gradient'), start.color, start.textTransform],
          cancel: [cancel.clipPath.startsWith('polygon'), cancel.textTransform],
          // п47.4 (Т.460, ADR-0287 п. 2): множник — у значку з числом, значок не розривається (nowrap, один рядок)
          nbsp: [...document.querySelectorAll('#new-game-preset .preset-card')].map((c) => {
            const chips = [...c.querySelectorAll<HTMLElement>('.preset-chip')];
            return (
              chips.length > 0 && chips.every((x) => getComputedStyle(x).whiteSpace === 'nowrap' && x.getBoundingClientRect().height < 24)
            );
          }),
        };
      });
    // аудит PR #540: і низ вікна досяжний прокруткою — «Стартувати» видно повністю після прокрутки до кінця
    const fits = (): Promise<[boolean, boolean, boolean]> =>
      page.evaluate(() => {
        const o = document.getElementById('new-game-dialog')!;
        const d = document.querySelector('#new-game-dialog .screen-dialog')!.getBoundingClientRect();
        const top = [
          d.top >= 0 && d.left >= 0 && d.right <= document.documentElement.clientWidth,
          o.scrollWidth <= document.documentElement.clientWidth,
        ];
        o.scrollTop = o.scrollHeight;
        const b = document.getElementById('btn-new-game-start')!.getBoundingClientRect();
        const bottom = b.top >= 0 && b.bottom <= innerHeight;
        o.scrollTop = 0;
        return [top[0], top[1], bottom];
      });
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.locator('#btn-start-new').click();
    expect(await look()).toEqual({
      panel: [true, true],
      card: [true, '0px'],
      start: [true, 'rgb(26, 18, 4)', 'uppercase'],
      cancel: [true, 'uppercase'],
      nbsp: [true, false, true], // «Норма» — без множника (текстом)
    });
    // вимір Т.221: вікно в межах і без прокрутки вбік, на 568 × 320 — від верху (на main верх обрізався б на -11 px
    // з полем панелі); телефон портрет і альбом — як на main
    for (const size of [
      { width: 1366, height: 768 },
      { width: 320, height: 480 },
      { width: 568, height: 320 },
      { width: 667, height: 375 },
    ]) {
      await page.setViewportSize(size);
      expect(await fits(), `«Нова партія» ${size.width} × ${size.height}`).toEqual([true, true, true]);
    }
    // аудит PR #540: фокус з клавіатури на «Стартувати» — біле кільце всередині (правило #id не перекриває його)
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.locator('#btn-new-game-start').focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    // перехід box-shadow набору Т.124 — чекати кінцевого стану (expect.poll)
    await expect
      .poll(() => page.locator('#btn-new-game-start').evaluate((b) => getComputedStyle(b).boxShadow))
      .toContain('rgb(255, 255, 255) 0px 0px 0px 2px inset');
    await page.locator('#btn-new-game-cancel').click();
    await expect(page.locator('#new-game-dialog')).toBeHidden();
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await test.step('Т.94: малі й низькі вікна без банера — нічого не накрито, усе у вікні, без прокрутки', async () => {
    // з мишею вище за 760 px — розкладка П14.7 без змін: меню на 48 px над низом екрана з відступом 16 px
    await page.setViewportSize({ width: 1366, height: 768 });
    const menuBottom = await page.locator('#start-screen .start-menu').evaluate((e) => e.getBoundingClientRect().bottom);
    expect(menuBottom, '1366 × 768: меню не на місці П14.7').toBe(768 - 64);
    for (const size of T94_VIEWPORTS) {
      await page.setViewportSize(size);
      await t94Layout(page, 'Т.94 ' + size.width + ' × ' + size.height);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await test.step('невдале «Продовжити»: рядок-пояснення — банер угорі екрана (Т.93), нічого не накриває, кольором помилки на непрозорій підкладці', async () => {
    await expect(page.locator('#start-note')).toBeHidden();
    await page.evaluate((s) => localStorage.setItem('rubezh.save.1', s), JSON.stringify(bad));
    await page.evaluate(() => localStorage.removeItem('rubezh.save.auto')); // Т.361: «Продовжити» — саме зламаний слот 1
    await page.locator('#btn-start-continue').click();
    const note = page.locator('#start-note');
    await expect(note).toHaveText('Не вдалося завантажити збереження. Почніть нову гру.');
    for (const size of T61_VIEWPORTS) {
      await page.setViewportSize(size);
      const label = size.width + ' × ' + size.height;
      await expect(note, label + ': рядок-пояснення').toBeVisible();
      await expect(note, label + ': рядок-пояснення').toBeInViewport({ ratio: 1 });
      const m = await t61Look(page, 'start-note');
      const first = await t61Look(page, 'btn-start-new');
      t61Visible(m, label + ': рядок-пояснення');
      // Т.93 (рішення власника 21.11.2026): банер угорі екрана — над логотипом, не накриває ні його, ні підпис, ні меню
      expect(m.top, label + ': рядок-пояснення не вгорі екрана').toBeLessThanOrEqual(24);
      for (const sel of ['#start-logo', '.start-tagline', '#btn-start-new']) {
        const top = await page.locator(sel).evaluate((e) => e.getBoundingClientRect().top);
        expect(top, label + ': рядок-пояснення накриває ' + sel).toBeGreaterThanOrEqual(m.bottom);
      }
      expect(Math.abs(m.w - first.w), label + ': рядок вужчий чи ширший за кнопки меню').toBeLessThanOrEqual(1);
      const [r, g, b] = m.color as [number, number, number];
      expect(r - Math.max(g, b), label + ': колір тексту — не колір помилки').toBeGreaterThanOrEqual(80);
      expect(m.background[3] ?? 1, label + ': підкладка рядка прозора').toBeGreaterThanOrEqual(0.9);
    }
    for (const size of T94_VIEWPORTS) {
      await page.setViewportSize(size);
      const label = 'Т.94 з банером ' + size.width + ' × ' + size.height;
      await t94Layout(page, label);
      const m = await t61Look(page, 'start-note');
      t61Visible(m, label + ': рядок-пояснення');
      expect(m.top, label + ': рядок-пояснення не вгорі екрана').toBeLessThanOrEqual(24);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate((s) => localStorage.setItem('rubezh.save.1', s), good);
    await page.locator('#btn-start-continue').click(); // цілий слот вантажиться
    await expect(page.locator('#start-screen')).toBeHidden();
  });

  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

// Т.164 (кандидат 153, рішення власника «А. По центру»): без ассета логотипа (офлайн, збій запиту) лишається
// текстовий «РУБІЖ», ширший за рамку логотипа; виступав праворуч — прокрутка вбік на 320 × 568, на 568 × 270 — під
// меню. Тут запит картинки логотипа перервано (лише `image` — модульні імпорти `vite` не чіпати, урок Т.163).
test('Т.164: стартовий екран без ассета логотипа — текстовий логотип по центру, без прокрутки вбік', async ({ page }) => {
  const errors = watchErrors(page); // перерваний логотип теж дає «Failed to load resource» — звірка нижче
  const failed: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && /\/logo[^/]*\.webp$/.test(m.location().url)) failed.push(m.location().url);
  });
  await page.route('**/logo*.webp', (r) => (r.request().resourceType() === 'image' ? r.abort() : r.continue()));
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close'); // перший візит — «Як грати» поверх стартового екрана
  if (await helpClose.isVisible()) await helpClose.click();
  await expect(page.locator('#start-logo .start-logo-text')).toBeVisible();
  // T94_VIEWPORTS і вікна, де виступ був лише з DejaVu Sans (360 × 640, 340 × 568), та 1366 × 768 (П14.7)
  const sizes = [...T94_VIEWPORTS, { width: 360, height: 640 }, { width: 340, height: 568 }, { width: 1366, height: 768 }];
  for (const size of sizes) {
    await page.setViewportSize(size);
    const label = 'Т.164 без ассета ' + size.width + ' × ' + size.height;
    const m = await page.evaluate(() => {
      const text = document.querySelector('#start-logo .start-logo-text')!;
      const range = document.createRange();
      range.selectNodeContents(text); // рамка Range містить хвостовий letter-spacing — нижче віднімаємо ls
      const g = range.getBoundingClientRect();
      const box = document.getElementById('start-logo')!.getBoundingClientRect();
      const menu = document.querySelector('#start-screen .start-menu')!.getBoundingClientRect();
      const sc = document.getElementById('start-screen')!;
      const ls = parseFloat(getComputedStyle(text).letterSpacing) || 0;
      return {
        l: g.left,
        r: g.right - ls,
        t: g.top,
        b: g.bottom,
        mid: (box.left + box.right) / 2,
        menu: { l: menu.left, r: menu.right, t: menu.top, b: menu.bottom },
        w: document.documentElement.clientWidth,
        hscroll: sc.scrollWidth - sc.clientWidth,
      };
    });
    expect(m.hscroll, label + ': стартовий екран прокручується вбік').toBeLessThanOrEqual(1);
    expect(m.l >= 0 && m.r <= m.w, label + ': текстовий логотип за краєм вікна').toBe(true);
    expect(Math.abs((m.l + m.r) / 2 - m.mid), label + ': текстовий логотип не по центру рамки').toBeLessThanOrEqual(2);
    const cross = Math.min(m.b, m.menu.b) - Math.max(m.t, m.menu.t) > 0 && Math.min(m.r, m.menu.r) - Math.max(m.l, m.menu.l) > 0;
    expect(cross, label + ': текстовий логотип накриває меню').toBe(false);
  }
  expect(failed.length, 'запит логотипа не перервано').toBeGreaterThan(0);
  expect(errors.length, 'помилки сторінки поза перерваним логотипом: ' + errors.join(' | ')).toBe(failed.length);
});

// #1013 (iPad з ярлика, PWA): без панелей Safari вікно iPad вище за 760 px — на дотику стовпчик Т.94 до 900 px,
// а вище меню стоїть над рядком версії з прапорцями (ціль 44 px); перевірка Т.94 — нічого не накрито, усе у вікні
test.describe('#1013: стартовий екран на дотику — iPad з ярлика', () => {
  test.use({ hasTouch: true });
  for (const size of [
    { width: 1210, height: 834 }, // iPad Pro 11″, альбом
    { width: 1180, height: 820 }, // iPad Air, альбом
    { width: 1194, height: 880 },
    { width: 1194, height: 901 }, // аудит PR #1014: над порогом — абсолютна сітка з меню над рядком версії
    { width: 390, height: 844 }, // iPhone з ярлика, портрет
    { width: 834, height: 1210 }, // портрет
    { width: 1376, height: 1032 }, // iPad Pro 13″, альбом
  ])
    test(size.width + ' × ' + size.height, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('./');
      const helpClose = page.locator('#btn-help-close');
      if (await helpClose.isVisible()) await helpClose.click();
      await expect(page.locator('#start-screen')).toBeVisible();
      await t94Layout(page, '#1013 ' + size.width + ' × ' + size.height);
      const gap = await page.evaluate(() => {
        const r = (q: string): DOMRect => document.querySelector(q)!.getBoundingClientRect();
        return {
          tagline: r('#btn-start-new').top - r('.start-tagline').bottom,
          version: r('.start-version').top - r('#btn-start-help').bottom,
        };
      });
      expect(gap.tagline, 'підпис притиснуто до «Нової партії»').toBeGreaterThanOrEqual(7.5);
      expect(gap.version, 'рядок версії притиснуто до «Як грати»').toBeGreaterThanOrEqual(7.5);
      // банер невдалого «Продовжити» (Т.93) — теж нічого не накриває
      await page.locator('#start-note').evaluate((n) => {
        n.textContent = 'Не вдалося завантажити збереження. Почніть нову гру.';
        n.classList.remove('hidden');
      });
      await t94Layout(page, '#1013 з банером ' + size.width + ' × ' + size.height);
    });
});

// Т.361 (фідбек власника 07.12.2026): перший кадр — стартовий екран, а не гра під ним. Скрипт гри
// перервано — видно лише розмітку index.html: шапка й мапа приховані, стартовий екран показано.
test('Т.361: до запуску скрипту — стартовий екран, шапки й мапи гри не видно', async ({ page }) => {
  await page.route('**/*.{js,ts}', (r) => (r.request().resourceType() === 'script' ? r.abort() : r.continue()));
  await page.goto('./');
  await expect(page.locator('#start-screen')).toBeVisible();
  await expect(page.locator('#topbar')).toBeHidden();
  await expect(page.locator('#layout')).toBeHidden();
  await expect(page.locator('#geo-tabs')).toBeHidden();
  await expect(page.locator('#start-screen')).not.toHaveClass(/anim-off/);
  // аудит PR #709: тумблер «Анімація» вимкнено — іскри стоять уже до запуску скрипту гри
  await page.evaluate(() => localStorage.setItem('rubezh.settings.ambient', '0'));
  await page.reload();
  await expect(page.locator('#start-screen')).toHaveClass(/anim-off/);
  await expect(page.locator('#topbar')).toBeHidden();
});

// Т.71 (рішення власника 18.11.2026; в описі обраного варіанта — e2e до банера): загін покидає бій з синіх клітинок висадки —
// плиткою, клавішею V і, для останнього, через вікно підтвердження — до банера «ЗАГІН ЕВАКУЙОВАНО».
test('Т.71: евакуація — плитка, клавіша V і вікно для останнього до банера «ЗАГІН ЕВАКУЙОВАНО»', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close'); // перший візит — «Як грати» поверх стартового екрана
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true)); // Т.218: сід — у «Додатково»
  await page.locator('#new-game-seed').fill(String(SEED));
  await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check(); // Т.218: картки складності
  await page.locator('#btn-new-game-start').click();
  const mission = page.locator('#ops button.mission').first();
  for (let i = 0; i < MAX_TICKS_TO_MISSION && !(await mission.isVisible()); i++) await page.locator('#btn-tick').click();
  await mission.click();
  await page.locator('#btn-deploy').click(); // п20.4 (ADR-0168): вікно спорядження — «Висадити загін»
  await expect(page.locator('#battle-panel')).toBeVisible();
  // п26.4 (ADR-0216): кут висадки — за сідом місії, тож бійця обирає картка смуги загону (клік = тап по бійцю, ADR-0119),
  // а не клітинка (2, 2); на старті всі троє — на синіх клітинках висадки
  const card = (i: number): Promise<void> => page.locator('#bsquad .sq-card').nth(i).click();
  const info = page.locator('#binfo');
  await card(0);
  await page.locator('#btn-evac').click();
  await expect(info).toHaveText(/^Евакуйовано: .+\. На полі лишилось оперативників: 2\.$/);
  await card(1);
  await page.keyboard.press('v');
  await expect(info).toHaveText(/^Евакуйовано: .+\. На полі лишилось оперативників: 1\.$/);
  await card(2);
  await page.keyboard.press('v');
  await expect(page.locator('#evac-confirm')).toBeVisible();
  await expect(page.locator('#btn-evac-no')).toBeFocused();
  await page.locator('#btn-evac-yes').click();
  await expect(page.locator('#evac-confirm')).toBeHidden();
  await expect(page.locator('#bresult')).toContainText('ЗАГІН ЕВАКУЙОВАНО — врятовані на базі, зонд Розриву лишається активним');
  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

// п16.4 (ADR-0147 п. 5–8, 13, 15; EARS 4, 6, 8, 10; рішення власника Т.186 «А»): сейв v1 з вбивствами →
// вікно вибору ролі (Esc не закриває, кілька — по черзі) → ростер у три рядки → у бою картка з позивним,
// шевроном і значком ролі, плитка «Роль» за роллю вибраного; «Ривок» — клавішею R.
test('п16.4: вікно ролі після сейву v1, ростер, картка смуги загону і плитка «Роль»', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true)); // Т.218: сід — у «Додатково»
  await page.locator('#new-game-seed').fill(String(SEED));
  await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check(); // Т.218: картки складності
  await page.locator('#btn-new-game-start').click();
  await openSave(page);
  await page.locator('#btn-save-1').click();
  await expect(page.locator('#log')).toContainText('Збережено: слот 1.');
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('rubezh.save.1')!) as {
      version: number;
      state: { roster: { soldiers: { kills: number }[]; careers?: unknown } };
    };
    d.version = 1; // сейв v0.7.0: кар'єр немає, досвід — з kills (міграція п16.2)
    delete d.state.roster.careers;
    d.state.roster.soldiers[0].kills = 2; // «Крук» — Боєць
    d.state.roster.soldiers[1].kills = 5; // «Шрам» — Сержант
    localStorage.setItem('rubezh.save.1', JSON.stringify(d));
  });
  await page.locator('#btn-load-1').click();
  const dialog = page.locator('#role-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#role-dialog-title')).toHaveText('Підвищення: «Крук» — Боєць. Оберіть роль');
  await expect(page.locator('#role-dialog .role-pick')).toHaveCount(4); // п73.3 (ADR-0340): і рунник
  await expect(page.locator('#role-dialog-title')).toBeFocused(); // аудит PR #501: фокус на заголовку, не на кнопці
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5); // клік поза панеллю вікна
  await expect(dialog, 'п16.4: Esc і клік поза вікном його не закривають').toBeVisible();
  await page.locator('#btn-role-assault').click();
  await expect(page.locator('#role-dialog-title')).toHaveText('Підвищення: «Шрам» — Сержант. Оберіть роль');
  await page.locator('#btn-role-medic').click();
  // п22.3 (ADR-0185): «Сержант» без гілки — одразу вікно спеціалізації ролі (тексти власника «Як на аркуші»)
  await expect(page.locator('#role-dialog-title')).toHaveText('Підвищення: «Шрам» — Сержант. Оберіть спеціалізацію');
  await expect(page.locator('#role-dialog .meta').first()).toHaveText('Спеціалізація — назавжди. Підсилює дію ролі «Польова допомога».');
  await expect(page.locator('#role-dialog .role-pick')).toHaveText([
    'Хірург«Польова допомога» +5 HP',
    'Рятівник«Польова допомога» двічі за бій',
  ]);
  await expect(page.locator('#role-dialog-title')).toBeFocused();
  await page.locator('#btn-branch-rescuer').click();
  await expect(dialog).toBeHidden();
  const first = page.locator('#roster .soldier').first();
  await page.locator('#roster-grid > button').first().click(); // ADR-0364: картка — обраного бійця
  await expect(first).toContainText('Іван «Крук»');
  await expect(first).toContainText('» штурмовик');
  // ADR-0358: біографія — у профілі бійця, тапом по портрету
  await expect(first).not.toContainText('Роки в диспетчерській метро');
  await first.locator('.s-face').click();
  await expect(page.locator('#profile-dialog .pf-bio')).toContainText('Роки в диспетчерській метро');
  await page.keyboard.press('Escape');
  await expect(page.locator('#profile-dialog')).toBeHidden();
  // п47.5 (Т.461, ADR-0287 п. 4): досвід — смужка і «досвід/поріг», рядок дослівно — aria-label
  await expect(first.locator('.s-xp')).toHaveAttribute('aria-label', 'досвід 2 · до «Сержант» 3');
  await expect(first.locator('.chev i')).toHaveCount(2);
  // п22.3 (ADR-0185; «А. Сходинки»): смуга шляху — поточне з гілкою і наступна розвилка з ефектом обох гілок
  await expect(first.locator('.s-path > div')).toHaveText([
    '● Боєць · » штурмовик',
    '○ Сержант: Прорив — «Ривок» +6 AP замість +4 · Панцир — броня 1',
    '2/5',
  ]);
  await page.locator('#roster-grid > button').nth(1).click();
  await expect(page.locator('#roster .soldier').nth(1).locator('.s-path')).toBeVisible();
  await expect(page.locator('#roster .soldier').nth(1).locator('.s-path > div')).toHaveText([
    '✓ Боєць · ✚ медик',
    '● Сержант · Рятівник',
    '○ Ветеран: Загартований — +2 HP · Тактик — +1 AP щоходу',
    '5/9',
  ]);

  const mission = page.locator('#ops button.mission').first();
  for (let i = 0; i < MAX_TICKS_TO_MISSION && !(await mission.isVisible()); i++) await page.locator('#btn-tick').click();
  await mission.click();
  // ADR-0358 EARS 1: профіль — над вікном спорядження (клік Playwright не пройде крізь вікно, що накриває кнопку)
  await page.locator('.lo-card.on .lo-face').click();
  await expect(page.locator('#profile-title')).toHaveText('Іван «Крук»');
  await expect(page.locator('#profile-dialog')).toHaveCSS('position', 'fixed');
  await page.locator('#btn-profile-close').click();
  await expect(page.locator('#profile-dialog')).toBeHidden();
  await page.locator('#btn-deploy').click(); // п20.4 (ADR-0168): вікно спорядження — «Висадити загін»
  await expect(page.locator('#battle-panel')).toBeVisible();
  const card = page.locator('#bsquad .sq-card').first();
  await expect(card.locator('.sq-name')).toHaveText('»Крук');
  await expect(card.locator('.chev i')).toHaveCount(2);
  await card.click();
  const tile = page.locator('#btn-role');
  await expect(tile).toBeEnabled();
  await expect(tile.locator('.tb-cap')).toHaveText('Ривок');
  await expect(tile.locator('.tb-ap')).toHaveText('0 AP');
  await page.keyboard.press('r');
  await expect(page.locator('#binfo')).toHaveText('Іван: «Ривок» — AP 14/10 цього ходу.');
  await expect(tile.locator('.tb-cap')).toHaveText('вже було');
  await expect(tile).toBeDisabled();
  await expect(page.locator('#log')).toContainText('» Іван: «Ривок» +4 AP');
  await page.locator('#bsquad .sq-card').nth(1).click();
  await expect(tile.locator('.tb-cap')).toHaveText('Допомога');
  await page.locator('#bsquad .sq-card').nth(2).click();
  await expect(tile.locator('.tb-cap')).toHaveText('без ролі');
  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

// Т.121 (рішення власника 22.11.2026, варіант А; кандидат 116): поки грає анімація ходу, порожня
// клітинка мовчить — тап не пише «Шлях: N AP» і другий тап не ходить наосліп. Тапи під час анімації —
// подіями в одному page.evaluate з тапом ходу: rAF між ними не встигає, анімація гарантовано триває.
test('Т.121: тап по порожній клітинці під час анімації ходу — ні підказки, ні ходу', async ({ page }) => {
  const errors = watchErrors(page);
  const mirror = new CoreMirror(SEED, PRESET); // п26.4 (ADR-0216): кут висадки — за сідом місії, клітинки — з дзеркала
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true)); // Т.218: сід — у «Додатково»
  await page.locator('#new-game-seed').fill(String(SEED));
  await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check(); // Т.218: картки складності
  await page.locator('#btn-new-game-start').click();
  for (let i = 0; i < MAX_TICKS_TO_MISSION && mirror.targets().length === 0; i++) {
    await page.locator('#btn-tick').click();
    mirror.tick();
  }
  mirror.launch(mirror.targets()[0]!.id);
  await page.locator('#ops button.mission').first().click();
  await page.locator('#btn-deploy').click(); // п20.4 (ADR-0168): вікно спорядження — «Висадити загін»
  await expect(page.locator('#battle-panel')).toBeVisible();
  const info = page.locator('#binfo');
  const taps = (cells: [number, number][]): Promise<string[]> =>
    page.evaluate((cs) => {
      const cv = document.getElementById('battle') as HTMLCanvasElement;
      const r = cv.getBoundingClientRect();
      const k = r.width / cv.width;
      const out: string[] = [];
      for (const [x, y] of cs) {
        const o = { bubbles: true, clientX: r.left + (x * 48 + 24) * k, clientY: r.top + (y * 48 + 24) * k };
        cv.dispatchEvent(new MouseEvent('mousemove', o));
        cv.dispatchEvent(new MouseEvent('click', o));
        out.push(document.getElementById('binfo')!.textContent ?? '');
      }
      return out;
    }, cells);
  // п23.3 (ADR-0194): мапа першої місії сіду 42 — вид «Шпилі»; п26.4 (ADR-0216): кут висадки за сідом — клітинки з дзеркала:
  // хід — перша вільна клітинка обходу 5 × 5 дзеркала (до 4 AP), тап під час анімації — вільна клітинка ходу від нової позиції
  const [soldier] = mirror.squad();
  const go = mirror.moveOption(soldier!, 4);
  const cell = (c: { x: number; y: number }): [number, number] => [c.x, c.y];
  await taps([cell(soldier!.pos)]); // вибір
  await taps([cell(go.cell)]); // прев'ю ходу
  mirror.move(soldier!, go);
  const next = cell(mirror.moveOption(soldier!).cell);
  const t = await taps([
    cell(go.cell), // хід
    next, // тап під час анімації
    next, // другий тап — був би хід наосліп
  ]);
  expect(t[0], 'хід').toMatch(/: рух\. AP \d+\/\d+\.$/);
  expect(t[1], 'тап під час анімації підказки не пише').toBe(t[0]);
  expect(t[2], 'другий тап під час анімації не ходить').toBe(t[0]);
  // після анімації — тап-тап як завжди: перший тап — прев'ю, другий — хід
  await expect.poll(async () => (await taps([next]))[0], { timeout: 5000 }).toMatch(/^Шлях: \d+ AP — повторний тап/);
  const ap = Number(/AP (\d+)\//.exec(t[0])![1]);
  const moved = (await taps([next]))[0];
  expect(moved).toMatch(/: рух\. AP \d+\/\d+\.$/);
  expect(Number(/AP (\d+)\//.exec(moved)![1]), 'хід після анімації витрачає AP').toBeLessThan(ap);
  await expect(info).toHaveText(moved);
  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

// Т.179 (кандидат 52, рішення власника 25.11.2026; ADR-0145): телефон пальцем. Гейт Т.143 на 844 × 390 тапає
// мишею (canvas.click) у контексті без тачу — сторінка бачить мишу з наведенням. Тут — окремий контекст телефона
// (hasTouch, isMobile, 844 × 390): тап — подіями дотику (locator.tap → touchstart / touchend і сумісні події
// миші, які браузер шле після дотику), сторінка бачить «(hover: none)» і «(pointer: coarse)».
// Перевірки: вибір бійця пальцем; перший тап по клітинці — лише прев'ю шляху (сумісний mousemove перед кліком
// не робить перший тап ходом); другий тап — хід; смуга загону пальцем вибирає бійця.
test.describe('Т.179: телефон пальцем (hasTouch, isMobile)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });

  test('Т.179: тап пальцем на 844 × 390 — вибір бійця, тап-тап ходу, картка смуги загону', async ({ page }) => {
    const errors = watchErrors(page);
    const mirror = new CoreMirror(SEED, PRESET);
    await page.goto('./');
    const media = await page.evaluate(() => ({
      touch: navigator.maxTouchPoints,
      hoverNone: matchMedia('(hover: none)').matches,
      coarse: matchMedia('(pointer: coarse)').matches,
      width: document.documentElement.clientWidth,
    }));
    expect(media, 'Т.179: сторінка бачить телефон із тачем, а не мишу').toEqual({
      touch: expect.any(Number),
      hoverNone: true,
      coarse: true,
      width: 844,
    });
    expect(media.touch, 'Т.179: navigator.maxTouchPoints').toBeGreaterThan(0);
    const helpClose = page.locator('#btn-help-close');
    if (await helpClose.isVisible()) await helpClose.tap();
    await page.locator('#btn-start-new').tap();
    await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true)); // Т.218: сід — у «Додатково»
    await page.locator('#new-game-seed').fill(String(SEED));
    await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check(); // Т.218: картки складності
    await page.locator('#btn-new-game-start').tap();
    for (let i = 0; i < MAX_TICKS_TO_MISSION && mirror.targets().length === 0; i++) {
      await page.locator('#btn-tick').tap();
      mirror.tick();
    }
    expect(mirror.targets().length, 'на сіді ' + SEED + ' зонд не приземлився за дві доби').toBeGreaterThan(0);
    mirror.launch(mirror.targets()[0]!.id);
    await openProbes(page); // п24.4: на дотику до 1100 px — вкладка «Мапа» смуги
    await page.locator('#ops button.mission').first().tap();
    // п20.4 (ADR-0168): вікно спорядження на телефоні — «Висадити загін» пальцем
    await expect(page.locator('#loadout-title')).toHaveText('Спорядження перед вильотом');
    await page.locator('#btn-deploy').tap();
    await expect(page.locator('#battle-panel')).toBeVisible();
    await expect(page.locator('#bctx-turn')).toHaveText('хід 1 · загін');

    const canvas = page.locator('#battle');
    const fingerTap = async (cell: Vec2): Promise<void> => {
      await canvas.scrollIntoViewIfNeeded();
      // Т.703 (ADR-0346): телефон боком — бій на весь екран: клітинка — за видом поля (data-view), як її бачить гравець
      const position = await canvas.evaluate((c: HTMLCanvasElement, { x, y }) => {
        const [s, ox, oy] = c.dataset.view!.split(',').map(Number) as [number, number, number];
        const k = c.clientWidth / c.width;
        return { x: ((x + 0.5) * 48 * s - ox) * k, y: ((y + 0.5) * 48 * s - oy) * k };
      }, cell);
      await canvas.tap({ position });
    };
    const unit = page.locator('#bsquad .sq-card.sel');
    const info = page.locator('#binfo');
    const [soldier, other] = mirror.squad();
    await fingerTap(soldier!.pos);
    await expect(unit, 'Т.179: тап пальцем по бійцю вибирає його').toHaveAttribute('aria-label', unitLine(soldier!));
    const option = mirror.moveOption(soldier!);
    await fingerTap(option.cell);
    await expect(info, "Т.179: перший тап пальцем — прев'ю шляху, не хід").toContainText(
      'Шлях: ' + option.cost + ' AP — повторний тап у ту саму клітинку — хід.'
    );
    await fingerTap(option.cell);
    mirror.move(soldier!, option);
    await expect(info, 'Т.179: другий тап пальцем — хід').toHaveText(/: рух\. AP \d+\/\d+\.$/);
    await expect(unit, 'Т.179: після ходу AP бійця — як у дзеркалі').toHaveAttribute('aria-label', unitLine(soldier!));
    // Т.130: картка смуги загону пальцем — вибір іншого бійця
    await page.locator(`#bsquad .sq-card[data-unit="${other!.id}"]`).tap();
    await expect(unit, 'Т.179: тап пальцем по картці смуги загону вибирає бійця').toHaveAttribute('aria-label', unitLine(other!));
    expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
  });
});

// Т.171 (рішення власника 24.11.2026, «А. DejaVu скрізь»; кандидат 118; ADR-0139): шрифт сторінки в e2e —
// DejaVu Sans і в контейнері сесії, і в CI (e2e/fonts.conf через FONTCONFIG_FILE, playwright.e2e.config.ts);
// без цього гейти ширини і висоти тексту локально міряли з Inter, а в CI — з DejaVu Sans.
test('Т.171: шрифт сторінки в e2e — DejaVu Sans (fonts.conf)', async ({ page }) => {
  await page.goto('./');
  const m = await page.evaluate(() => {
    const c = document.createElement('canvas').getContext('2d')!;
    const s = 'Як грати — РУБІЖ: Наступний крок 0123456789';
    const w = (family: string): number => {
      c.font = '14px ' + family;
      return c.measureText(s).width;
    };
    return {
      body: w(getComputedStyle(document.body).fontFamily),
      dejavu: w('"DejaVu Sans", monospace'),
      mono: w('monospace'),
    };
  });
  // DejaVu Sans є в системі: інакше другий рядок упав би на monospace
  expect(m.dejavu, 'DejaVu Sans не встановлено — шрифт «Як грати» і гейти ширини не ті').not.toBeCloseTo(m.mono, 1);
  expect(
    m.body,
    'system-ui сторінки — не DejaVu Sans: FONTCONFIG_FILE не дійшов до браузера (у CI без нього теж DejaVu — там гейт ловить лише відсутність шрифту)'
  ).toBeCloseTo(m.dejavu, 2);
});

// п22.7 (ADR-0189, рішення власника «А. Плитка «Стимул»»; аудит PR #553): «Стимулятор» зі складу — видача у вікні
// спорядження, значок ⚡ у смузі загону, плитка «Стимул» (0 AP, S) між «Гранатою» і «Роллю»; тулбар з 11 плитками —
// у вікні на 1366 × 768 і 1024 × 560 (без щільнішого стовпчика на 1366 × 768 — 784 px, за вікном).
test('п22.7: «Стимулятор» — вікно спорядження, смуга загону, плитка «Стимул» і клавіша S у межах вікна', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await page.locator('#new-game-seed').fill(String(SEED));
  await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check();
  await page.locator('#btn-new-game-start').click();
  await openSave(page);
  await page.locator('#btn-save-1').click();
  await expect(page.locator('#log')).toContainText('Збережено: слот 1.');
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('rubezh.save.1')!) as { state: { workshop: { store: Record<string, number> } } };
    d.state.workshop.store.stim = 1; // зварений «Стимулятор» на складі
    localStorage.setItem('rubezh.save.1', JSON.stringify(d));
  });
  await page.locator('#btn-load-1').click();
  const closeSave = page.locator('#btn-save-close');
  if (await closeSave.isVisible()) await closeSave.click();
  const mission = page.locator('#ops button.mission').first();
  for (let i = 0; i < 200 && !(await mission.isVisible()); i++) await page.locator('#btn-tick').click();
  await mission.click();
  const give = page.locator('#loadout-dialog button[id$="-stim"]').first();
  // п45.2 (Т.443, ADR-0285 М1): плитка-перемикач — картинка, «×N» на складі, видано — «✓» і aria-pressed
  await expect(give).toHaveText('×1');
  await expect(give).toHaveAttribute('aria-pressed', 'false');
  await expect(give.locator('.itm-icon[data-item="stim"]')).toBeVisible();
  await give.click();
  await expect(page.locator('#loadout-dialog button[id$="-stim"]').first()).toHaveText('✓');
  await expect(page.locator('#loadout-dialog button[id$="-stim"]').first()).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#btn-stim')).toBeVisible();
  // п29.10: лише плитки тулбара (кнопки картки «Тактика» — у прихованій картці)
  await expect(page.locator('#btoolbar > button:not([hidden]) .tb-key')).toHaveText([
    '1',
    '2',
    '3',
    'O',
    'M',
    'G',
    'S',
    'R',
    'V',
    'E',
    'P',
  ]);
  await expect(page.locator('#btn-stim .tb-ap')).toHaveText('0 AP');
  await expect(page.locator('#bsquad .sq-it.stim.on')).toHaveCount(1);
  for (const [w, h] of [
    [1366, 768],
    [1024, 560],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    const m = await page.evaluate(() => ({
      tb: Math.round(document.getElementById('btoolbar')!.getBoundingClientRect().bottom),
      page: document.documentElement.scrollHeight,
      win: window.innerHeight,
    }));
    expect(m.tb, w + '×' + h + ': тулбар з плиткою «Стимул» нижче вікна').toBeLessThanOrEqual(m.win);
    expect(m.page, w + '×' + h + ': сторінка бою вища за вікно').toBeLessThanOrEqual(m.win);
  }
  // S — «Стимулятор» бійця з ним (вибір — його картка смуги загону)
  await page.locator('#bsquad .sq-card:has(.sq-it.stim)').click();
  await page.keyboard.press('KeyS');
  await expect(page.locator('#binfo')).toContainText('«Стимулятор» — AP');
  await expect(page.locator('#bsquad .sq-it.stim:not(.on)')).toHaveCount(1); // витрачено — приглушений
  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

// п29.10 (ADR-0244; рішення власника «Плитка зброї + «Тактика»», «Рядки в картці бійця»): «Грім» з модулем, легка броня,
// шашка й глушник у вікні спорядження; у бою — плитки «Снаряд» і «Тактика» (тулбар у межах вікна — 13 плиток),
// H зводить снаряд, картка «Тактика» з «Шашкою» й «Глушником», J — глушник.
test('п29.10: «Грім», модуль, броня, шашка й глушник — вікно спорядження, плитки «Снаряд» і «Тактика» у межах вікна', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await page.locator('#new-game-seed').fill(String(SEED));
  await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check();
  await page.locator('#btn-new-game-start').click();
  await openSave(page);
  await page.locator('#btn-save-1').click();
  await expect(page.locator('#log')).toContainText('Збережено: слот 1.');
  await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('rubezh.save.1')!) as { state: { workshop: { store: Record<string, number> } } };
    Object.assign(d.state.workshop.store, { launcher: 1, mag: 1, 'light-armor': 1, smoke: 1, jammer: 1, stim: 1 });
    localStorage.setItem('rubezh.save.1', JSON.stringify(d));
  });
  await page.locator('#btn-load-1').click();
  const closeSave = page.locator('#btn-save-close');
  if (await closeSave.isVisible()) await closeSave.click();
  const mission = page.locator('#ops button.mission').first();
  for (let i = 0; i < 200 && !(await mission.isVisible()); i++) await page.locator('#btn-tick').click();
  await mission.click();
  const id = await page.locator('#loadout-dialog .lo-card').first().getAttribute('data-unit');
  await pickInZone(page, id!, 'w', 'launcher');
  await pickInZone(page, id!, 'm', 'mag');
  await expect(page.locator(`#btn-lo-m-${id}-mag`)).toHaveAttribute('aria-pressed', 'true');
  await pickInZone(page, id!, 'a', 'light');
  await expect(page.locator(`#btn-lo-a-${id}-light`)).toHaveAttribute('aria-pressed', 'true');
  await closeZone(page); // плитки броні — поверх пояса
  await page.locator(`#btn-lo-i-${id}-smoke`).click();
  await page.locator(`#btn-lo-i-${id}-jammer`).click();
  await expect(page.locator(`#btn-lo-i-${id}-jammer`)).toHaveAttribute('aria-pressed', 'true'); // п45.2: плитка М1
  await page.locator(`#btn-lo-i-${id}-stim`).click(); // аудит PR #619: і «Стимул» — 14 плиток
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#btn-heavy')).toBeVisible();
  await expect(page.locator('#btn-tactics')).toBeVisible();
  await expect(page.locator('#btoolbar > button:not([hidden]) .tb-key')).toHaveText([
    '1',
    '2',
    '3',
    'O',
    'M',
    'G',
    'S',
    'H',
    'R',
    'V',
    'E',
    'P',
  ]);
  // аудит PR #619: 14 плиток (і «Стимул») — низ тулбара в межах сцени бою, на висотах сцени між щаблями
  for (const [w, h] of [
    [1366, 768],
    [1536, 864],
    [1600, 900],
    [1024, 560],
    [1024, 640],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    const m = await page.evaluate(() => ({
      tb: Math.round(document.getElementById('btoolbar')!.getBoundingClientRect().bottom),
      stage: Math.round(document.getElementById('battle-stage')!.getBoundingClientRect().bottom),
      field: Math.round(document.getElementById('battle')!.getBoundingClientRect().width),
      page: document.documentElement.scrollHeight,
      win: window.innerHeight,
    }));
    expect(m.tb, w + '×' + h + ': тулбар із «Снарядом» і «Тактикою» нижче сцени бою').toBeLessThanOrEqual(m.stage + 1);
    expect(m.tb, w + '×' + h + ': тулбар із «Снарядом» і «Тактикою» нижче вікна').toBeLessThanOrEqual(m.win);
    expect(m.page, w + '×' + h + ': сторінка бою вища за вікно').toBeLessThanOrEqual(m.win);
    expect(m.field, w + '×' + h + ': поле бою не зникло').toBeGreaterThan(300);
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  // п41.6 (Т.412, ADR-0279 UX 4, 284 (ж)): на 1366 × 768 14 плиток — у два стовпчики (64 + 6 + 64 = 134 px)
  const cols = await page.evaluate(() => getComputedStyle(document.getElementById('btoolbar')!).gridTemplateColumns);
  expect(cols, '1366 × 768: тулбар із 14 плитками — два стовпчики').toBe('64px 64px');
  await page.locator('#bsquad .sq-card:has([data-weapon="launcher"])').click();
  await page.locator('#btn-heavy').click(); // плитка — гілка heavy в onAction (main.ts)
  await expect(page.locator('#binfo')).toContainText('снаряд: тапніть видиму клітинку');
  await expect(page.locator('#btn-heavy')).toHaveClass(/armed/);
  await page.keyboard.press('Escape');
  await page.locator('#btn-tactics').click();
  const card = page.locator('#btactics');
  await expect(card).toBeVisible();
  const box = await card.boundingBox();
  expect(box!.x + box!.width, 'картка «Тактика» в межах вікна').toBeLessThanOrEqual(1366);
  await expect(page.locator('#btn-smoke .tb-key')).toHaveText('D');
  await page.locator('#btn-smoke').click(); // гілка smoke — зводить шашку і закриває картку
  await expect(page.locator('#binfo')).toContainText('Шашка: тапніть клітинку епіцентру');
  await expect(card).toBeHidden();
  await page.keyboard.press('Escape');
  await page.locator('#btn-tactics').click();
  await page.locator('#btn-jammer').click(); // гілка jammer
  await expect(page.locator('#binfo')).toContainText('«Глушник» (радіус');
  await expect(card).toBeHidden();
  expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
});

// п24.2 (ADR-0201, ADR-0200 п. 9–11, п. 14; кандидат 52; EARS 1–3 Фази 24): гейти дотику на шести вікнах —
// iPad Pro 11″ (834 × 1194, 1194 × 834; isMobile: false — Safari на iPad подає себе як комп'ютер), iPhone 17 Pro Max
// (440 × 956, 956 × 440), 390 × 844 і 844 × 390 (isMobile: true). Кожен стан — старт («Як грати» першого запуску
// і меню старту), «Нова партія», геосцена, «Меню», «Налаштування», «Як грати», спорядження, бій: кожна видима
// ціль дотику ≥ 44 × 44 CSS px, прокрутки вбік немає. Відкрите вікно — міряємо лише його (тло під ним не тапається).
// Після «Висадити загін» поле бою все у вікні без ручної прокрутки (і не під липкою шапкою); у вікні спорядження
// «Висадити загін» і «Скасувати» у вікні. Ціль — прямокутник елемента; перемикач — картка-підпис.
// п24.4 (ADR-0203): кнопки місії й перехоплення на дотику до 1100 px — вкладка «Мапа» смуги геосцени (рішення власника
// «А. Сенсорна сітка на «Мапі»»); п28.2 (ADR-0228 п. 7) — панель «Операції» під мапою, ширше вкладок немає.
// п35.3 (Т.360, ADR-0268 п. 3; рішення власника «А · схвалюю»): смуга брифінгу у «Спорядженні перед вильотом» —
// сцена місії зонда завантажена, 120 px (до 500 px заввишки — 64), підпис «Зонд-…» і «район «…»», смуга між
// заголовком і картками бійців; «Висадити загін» і «Скасувати» — у межах вікна.
async function expectBriefStrip(page: Page, label: string): Promise<void> {
  // сцена вантажиться, коли вікно відкривається — чекати, а не знімати одразу (аудит PR #710)
  await expect
    .poll(() => page.locator('#loadout-dialog .lo-scene img').evaluate((i) => (i as HTMLImageElement).naturalWidth), {
      message: `${label}: сцена місії не завантажилась`,
    })
    .toBe(688);
  const m = await page.evaluate(() => {
    const strip = document.querySelector<HTMLElement>('#loadout-dialog .lo-brief')!;
    const img = strip.querySelector<HTMLImageElement>('.lo-scene img')!;
    const r = strip.getBoundingClientRect();
    const title = document.getElementById('loadout-title')!.getBoundingClientRect();
    const cards = document.querySelector('#loadout-dialog .lo-cards')!.getBoundingClientRect();
    const deploy = ['btn-deploy', 'btn-deploy-cancel'].map((id) => document.getElementById(id)!.getBoundingClientRect().bottom);
    return {
      h: r.height,
      top: r.top,
      bottom: r.bottom,
      titleBottom: title.bottom,
      cardsTop: cards.top,
      loaded: img.complete && img.naturalWidth > 0,
      title: strip.querySelector('.lo-cap b')!.textContent,
      region: strip.querySelector('.lo-cap span')?.textContent ?? '',
      deploy: Math.max(...deploy),
      vh: window.innerHeight,
    };
  });
  expect(m.loaded, `${label}: сцена місії не завантажилась`).toBe(true);
  expect(m.h, `${label}: висота смуги`).toBeCloseTo((m.vh <= 500 ? 64 : 120) + 2, 0);
  expect(m.title, `${label}: назва місії`).toMatch(/^Зонд-(розвідник|збирач)$/);
  expect(m.region, `${label}: район`).toMatch(/^район «.+»$/);
  expect(m.top, `${label}: смуга над заголовком`).toBeGreaterThanOrEqual(m.titleBottom);
  expect(m.bottom, `${label}: смуга накриває картки`).toBeLessThanOrEqual(m.cardsTop);
  expect(m.deploy, `${label}: «Висадити загін» нижче за край вікна`).toBeLessThanOrEqual(m.vh);
}

async function openProbes(page: Page): Promise<void> {
  const map = page.locator('#geo-tab-map');
  if (await map.isVisible()) await map.tap();
}

// п24.4 (ADR-0203, ADR-0200 п. 13; EARS 5 Фази 24): геосцена на дотику. До 1100 px завширшки — смуга вкладок унизу
// «Мапа · Загін · Вузол · Журнал»: на екрані вкладки — лише її панелі, цілі ≥ 44 px, без прокрутки вбік, низ останньої
// панелі можна прокрутити вище за смугу; на «Мапі» мапа вся між липкою шапкою і смугою; «Наступний крок» — у шапці,
// його тап відкриває «Мапу» і кнопку місії між шапкою і смугою. Ширше (iPad в альбомі) — смуги немає, «Наступний крок» у
// заголовку «Геосцени»; п28.2 — і вкладок колонки немає. Стан — геосцена з приземленим зондом.
const GEO_TAB_PANELS: Readonly<Record<string, readonly string[]>> = {
  // п28.2: «Операції» — одразу під мапою; п39.2 (ADR-0276 п. 1): «Мета кампанії» — смугою над мапою, «Ангар» — на
  // «Вузлі» (ADR-0364 п. 9), «Райони» — у «Загоні» під «Фінансами» (п42.2, ADR-0281: «Фінанси» прибрано)
  map: ['Мета кампанії', 'Геосцена', 'Операції'],
  squad: ['Ростер загону'], // п42.2 (ADR-0281): «Фінанси» прибрано; п42.3: «Райони» — картка тапом по мапі
  base: ['База', 'Ангар'], // ADR-0364 п. 9: «Ангар» — під «Базою»; п25.3 (ADR-0209): картина бази; п25.4 (ADR-0210) — «Дослідження» і «Кузня» стали картками на ній
  // п28.3 (ADR-0230): вкладки «Журнал» немає — журнал значком у шапці (expectGeoTabs нижче)
};
async function expectGeoTabs(page: Page, label: string, tabbed: boolean): Promise<void> {
  const nav = page.locator('#geo-tabs');
  if (!tabbed) {
    await expect(nav, `${label}: смуги вкладок немає`).toBeHidden();
    await expect(page.locator('#ops-panel'), `${label}: «Операції»`).toBeVisible(); // п28.2: вкладок колонки немає
    expect(await page.locator('#next-step').evaluate((e) => e.parentElement!.id)).toBe('geo-head');
    return;
  }
  await expect(nav, `${label}: смуга вкладок`).toBeVisible();
  expect(await page.locator('#next-step').evaluate((e) => e.parentElement!.id), `${label}: «Наступний крок» у шапці`).toBe(
    'next-step-slot'
  );
  for (const [tab, want] of Object.entries(GEO_TAB_PANELS)) {
    await page.locator('#geo-tab-' + tab).tap();
    const st = await page.evaluate(() => {
      const vis = (e: Element): boolean => (e as HTMLElement).checkVisibility({ checkVisibilityCSS: true });
      const panels = [...document.querySelectorAll('#layout section.panel')].filter(vis);
      const bar = document.getElementById('geo-tabs')!.getBoundingClientRect();
      const head = document.getElementById('topbar')!.getBoundingClientRect();
      const btns = [...document.querySelectorAll('#geo-tabs button')].map((b) => b.getBoundingClientRect());
      // низ останньої панелі після прокрутки до кінця сторінки — над смугою
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      const last = panels.at(-1)?.getBoundingClientRect().bottom ?? 0;
      window.scrollTo({ top: 0, behavior: 'instant' });
      const geo = document.getElementById('geo')!.getBoundingClientRect();
      return {
        titles: panels
          .map((p) => [p, (p.querySelector('h2')?.textContent ?? '').trim()] as const)
          .sort((a, b) => a[0].getBoundingClientRect().top - b[0].getBoundingClientRect().top)
          .map((x) => x[1]),
        // п34.4 (Т.353, ADR-0267 П1; рішення власника «Б»): в альбомі телефона смуга — стовпчик праворуч під шапкою;
        // знизу вона нічого не забирає — межа вмісту знизу тоді низ вікна, а справа — лівий край смуги
        rail: bar.height > bar.width,
        barTop: bar.height > bar.width ? window.innerHeight : bar.top,
        barLeft: bar.left,
        barRailTop: bar.top,
        right: Math.max(0, ...panels.map((p) => p.getBoundingClientRect().right)),
        barBottom: bar.bottom,
        headBottom: head.bottom,
        small: btns.filter((r) => r.width < 44 || r.height < 44).map((r) => `${r.width}×${r.height}`),
        last,
        geo: { top: geo.top, bottom: geo.bottom, w: geo.width },
        vh: window.innerHeight,
        hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    // п39.2: в альбомі до 500 px заввишки «Мета кампанії» — під мапою (src/styles/, @media (max-height: 500px))
    const album = tab === 'map' && page.viewportSize()!.height <= 500;
    expect(st.titles, `${label}: панелі вкладки «${tab}» (згори вниз)`).toEqual(album ? ['Геосцена', 'Мета кампанії', 'Операції'] : want);
    // п28.3 (аудит PR #604), Т.575 (ADR-0309 п. 1): журнал — значок у шапці перед «Меню», видний на всіх вкладках (п39.3 — з «Меню»)
    await expect(page.locator('#btn-menu'), `${label}, «${tab}»: «Меню»`).toBeVisible();
    expect(st.small, `${label}: кнопки смуги менші за 44 × 44`).toEqual([]);
    expect(st.barBottom, `${label}: смуга внизу вікна`).toBeCloseTo(st.vh, 0);
    expect(st.hscroll, `${label}, «${tab}»: прокрутка вбік`).toBe(false);
    expect(st.last, `${label}, «${tab}»: низ останньої панелі під смугою`).toBeLessThanOrEqual(st.barTop + 1);
    if (st.rail) {
      expect(st.right, `${label}, «${tab}»: панелі лівіше за стовпчик смуги`).toBeLessThanOrEqual(st.barLeft + 1);
      expect(st.barRailTop, `${label}: стовпчик смуги — під шапкою`).toBeGreaterThanOrEqual(st.headBottom - 1);
      expect(st.barRailTop, `${label}: стовпчик смуги — впритул до шапки`).toBeLessThanOrEqual(st.headBottom + 1);
    }
    if (tab === 'map') {
      expect(st.geo.w, `${label}: мапа видима`).toBeGreaterThan(0);
      expect(st.geo.top, `${label}: мапа під липкою шапкою`).toBeGreaterThanOrEqual(st.headBottom);
      expect(st.geo.bottom, `${label}: мапа під смугою вкладок`).toBeLessThanOrEqual(st.barTop);
    }
  }
  // п28.3 (ADR-0228 EARS 2, 5): три вкладки; Т.575 (ADR-0309 п. 1): журнал — значок у шапці (п39.3 — пункт у «Меню»); Т.414 (ADR-0280): журнал — вікно поверх гри (до Т.414 — замість панелей вкладки під шапкою, над смугою)
  expect(await nav.locator('button').count(), `${label}: вкладки «Мапа · Загін · Вузол»`).toBe(3);
  await openJournal(page, true);
  await expectJournalWindow(page, label);
  await expect(page.locator('#btn-log-expand'), `${label}: «✕» журналу`).toHaveText('✕');
  await page.locator('#btn-log-expand').tap();
  await expect(page.locator('#journal'), `${label}: «✕» — назад до вкладки`).toBeHidden();
  // «Наступний крок» (зонд приземлився) з вкладки «Вузол» — «Мапа» і кнопка місії між шапкою і смугою (Т.414: під вікном
  // журналу «Наступного кроку» не видно — його натискають після «✕»)
  await page.locator('#next-step').tap();
  await expect(page.locator('#geo-tab-map'), `${label}: «Наступний крок» відкриває «Мапу»`).toHaveClass(/active/);
  const m = await page.evaluate(() => {
    const r = document.activeElement!.getBoundingClientRect();
    return {
      mission: document.activeElement!.classList.contains('mission'),
      top: r.top,
      bottom: r.bottom,
      head: document.getElementById('topbar')!.getBoundingClientRect().bottom,
      // п34.4: стовпчик смуги праворуч (альбом телефона) низу не займає
      bar: ((r) => (r.height > r.width ? window.innerHeight : r.top))(document.getElementById('geo-tabs')!.getBoundingClientRect()),
    };
  });
  expect(m.mission, `${label}: фокус — на кнопці місії`).toBe(true);
  expect(m.top, `${label}: кнопка місії під шапкою`).toBeGreaterThanOrEqual(m.head);
  expect(m.bottom, `${label}: кнопка місії під смугою`).toBeLessThanOrEqual(m.bar);
}

// п25.4 (ADR-0210, ADR-0207 п. 16, EARS 6): картки «Лабораторії» (місце 1) і «Кузні» (місце 2) — широкі, без прокрутки
// всередині; поверх картини (десктоп) — у межах сцени панелі мапи; на місці картини (дотик, вузьке вікно) — картина
// схована, верх картки — не під шапкою. Вкладки й плитки — усі в картці (нічого за правим краєм).
async function expectRoomCards(page: Page, label: string, touch = false, requireFixed = false): Promise<void> {
  for (const [place, room] of [
    [0, 'lab'],
    [1, 'forge'],
  ] as const) {
    const btn = page.locator('#bv-place-' + place);
    await (touch ? btn.tap() : btn.click());
    await expect(page.locator('#bv-card')).toHaveAttribute('data-room', room);
    const m = await page.evaluate(() => {
      const c = document.getElementById('bv-card')!;
      const r = c.getBoundingClientRect();
      const st = document.getElementById('geo-stage')!.getBoundingClientRect();
      const inner = [...c.querySelectorAll<HTMLElement>('button, .rc-row, .rc-lbl')].map((e) => e.getBoundingClientRect().right);
      return {
        static: getComputedStyle(c).position === 'static',
        fixed: getComputedStyle(c).position === 'fixed',
        top: r.top,
        cardBottom: r.bottom,
        vh: window.innerHeight,
        bottom: r.bottom - st.bottom,
        right: Math.max(...inner) - r.right,
        pic: document.querySelector<HTMLElement>('#base-view .bv-scroll')!.getBoundingClientRect().height,
      };
    });
    // п45.3 (Т.444, 236 (з)): і в альбомі 568 × 320 — без прокрутки (до п38.4 тут була відома прокрутка ≈ 100 px)
    // #1325: і прокрутка колонки та сторінки — на iPad в альбомі картка static і сама не гортається
    expect(await cardScroll(page), `${label}, картка ${room}: прокрутка картки чи під нею`).toBeLessThanOrEqual(1);
    expect(m.right, `${label}, картка ${room}: вміст за правим краєм картки`).toBeLessThanOrEqual(0.5);
    // Т.268 (248 (а)): альбом телефона — картка на весь екран поверх шапки й смуги вкладок
    if (requireFixed) expect(m.fixed, `${label}, картка ${room}: на весь екран (position: fixed)`).toBe(true);
    if (m.fixed) {
      expect(m.top, `${label}, картка ${room}: верх картки на весь екран`).toBeCloseTo(0, 0);
      expect(m.cardBottom, `${label}, картка ${room}: низ картки на весь екран`).toBeCloseTo(m.vh, 0);
    } else if (m.static) expect(m.pic, `${label}, картка ${room}: картина не схована під карткою на її місці`).toBe(0);
    else expect(m.bottom, `${label}, картка ${room}: картка нижче за сцену панелі мапи`).toBeLessThanOrEqual(0.5);
    // п81.2 (ADR-0365 п. 10): на телефоні до 479 px під відкритою карткою «Ангара» немає, після «✕» — знову є
    const phone = touch && (await page.evaluate(() => window.innerWidth <= 479));
    if (phone) await expect(page.locator('#hangar-panel'), `${label}, картка ${room}: «Ангар» під карткою`).toBeHidden();
    const close = page.locator('#bv-close');
    await (touch ? close.tap() : close.click());
    await expect(page.locator('#bv-card')).toBeHidden();
    if (phone) await expect(page.locator('#hangar-panel'), `${label}, картка ${room}: «Ангар» після «✕»`).toBeVisible();
    // Т.268: картка на весь екран (альбом телефона) сторінку не гортає — навчання «Кузня» лишається над місцями
    if (touch && (await page.locator('#btn-tut-ok').isVisible())) await page.locator('#btn-tut-ok').tap();
  }
}

const TOUCH_WINDOWS: readonly { name: string; width: number; height: number; isMobile: boolean }[] = [
  { name: 'iPad Pro 11″ портрет', width: 834, height: 1194, isMobile: false },
  { name: 'iPad Pro 11″ альбом', width: 1194, height: 834, isMobile: false },
  { name: 'iPhone 17 Pro Max портрет', width: 440, height: 956, isMobile: true },
  { name: 'iPhone 17 Pro Max альбом', width: 956, height: 440, isMobile: true },
  { name: 'телефон 390 × 844', width: 390, height: 844, isMobile: true },
  { name: 'телефон 844 × 390', width: 844, height: 390, isMobile: true },
];

// п24.7 (ADR-0206, 238 (а, б); рішення власника «А. Верх і липкі вкладки»): верх смуги вкладок «Як грати» у вікні —
// на відкритті (фокус «Грати» не прокручує донизу) і після прокрутки довідки донизу (рядок заголовка липкий)
async function helpTabsTop(page: Page, scrollToEnd = false): Promise<{ top: number; bottom: number; vh: number }> {
  return page.evaluate((end) => {
    const screen = document.getElementById('help-screen')!;
    if (end) screen.scrollTop = screen.scrollHeight;
    const r = document.querySelector('#help-screen .help-tabs')!.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: window.innerHeight };
  }, scrollToEnd);
}

// дрібні цілі (менші за 44 у будь-якому вимірі) у корені `root` і прокрутка вбік сторінки
async function touchAudit(page: Page, root: string): Promise<{ small: string[]; total: number; hscroll: boolean }> {
  return page.evaluate((root) => {
    const box = document.querySelector(root)!;
    const sel = 'button, a[href], summary, select, [role="tab"], input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"])';
    const els = new Set<Element>(box.querySelectorAll(sel));
    for (const i of box.querySelectorAll('input[type="radio"], input[type="checkbox"]')) els.add(i.closest('label') ?? i);
    const small: string[] = [];
    let total = 0;
    for (const e of els) {
      const h = e as HTMLElement;
      if (!h.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const r = h.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      total++;
      if (r.width < 44 || r.height < 44)
        small.push((h.id || h.tagName.toLowerCase() + ':' + (h.textContent ?? '').trim().slice(0, 16)) + ` ${r.width}×${r.height}`);
    }
    return { small, total, hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth };
  }, root);
}

// #651 (213 (б)): меню на ворогові для типу, іншого за демона — сценарій «Нові типи ворогів» (ADR-0172): у місії голем і око
// (rows бюстів — за LOOK_AS типу, ім'я з пулу свого типу, рамки меню — expectEnemyMenu)
test('#651: меню на ворогові — тип, інший за демона (сценарій «Нові типи ворогів»)', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
  });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-scenarios').click();
  await page.locator('.scenario-item[data-scenario="kinds"]').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
  const mirror = new CoreMirror(0, 'норма', scenarioParty('kinds'));
  await expect(page.locator('#ops button.mission')).toHaveCount(mirror.targets().length);
  await page.locator('#ops button.mission').first().click();
  await page.locator('#btn-deploy').click();
  mirror.launch(mirror.targets()[0]!.id);
  await expect(page.locator('#battle-panel')).toBeVisible();
  const other = (u: Unit): boolean => u.kind !== 'demon';
  let shot = mirror.shotOption('snap', other);
  for (let i = 0; i < 8 && shot === null; i++) {
    await endTurnOnPage(page, mirror, 'space');
    expect(mirror.outcome(), 'бій скінчився, поки не з’явився тип, інший за демона').toBe('триває');
    shot = mirror.shotOption('snap', other);
  }
  if (shot === null) throw new Error('Жоден тип, інший за демона, не вийшов на лінію вогню');
  await tap(page, shot.shooter.pos);
  await tap(page, shot.target.pos); // без зведеного режиму — меню на ворогові
  await expectEnemyMenu(page, mirror, shot, other);
  await page.keyboard.press('Escape');
  await expect(page.locator('#benemy')).toBeHidden();
  expect(errors).toEqual([]);
});

// #652 (260 (д)): друга мета — «Грати далі» після Брами: екран перемоги ховається, у журналі «Друга мета» із загрозою
// дзеркала (enterSecondGoal), в «Операціях» — печать (кнопка району, відкритого дзеркалом); запуск печаті — бій «Якоря»
test('#652: «Грати далі» після Брами — друга мета, печать в «Операціях», бій печаті', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
  });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await page.locator('#new-game-seed').fill(String(SEED));
  await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check();
  await page.locator('#btn-new-game-start').click();
  await expect(page.locator('#geo')).toBeVisible();
  await openSave(page);
  await page.locator('#btn-save-1').click();
  await expect(page.locator('#log')).toContainText('Збережено: слот 1.');
  const good = await page.evaluate(() => localStorage.getItem('rubezh.save.1')!);
  const won = JSON.parse(good) as { state: { campaign: { status: string } } };
  won.state.campaign.status = 'перемога'; // як Т.61: перемога над Брамою без бою
  const saved = JSON.stringify(won);
  await page.evaluate((v) => localStorage.setItem('rubezh.save.1', v), saved);
  // дзеркало: той самий сейв, «Грати далі» = enterSecondGoal
  const mirror = new CoreMirror(SEED, PRESET, deserializeParty(saved));
  expect(canEnterSecondGoal(mirror.party.campaign), 'сейв — перемога над Брамою, другої мети ще немає').toBe(true);
  await page.locator('#btn-load-1').click();
  await expect(page.locator('#campaign-victory')).toBeVisible();
  await page.locator('#btn-continue').click();
  enterSecondGoal(mirror.party);
  await expect(page.locator('#campaign-victory')).toBeHidden();
  expect(mirror.party.campaign.status).toBe('триває');
  await expect(page.locator('#log')).toContainText(
    'Друга мета: закрийте Розрив у районах — загроза знову росте (' + mirror.party.campaign.threat + ')'
  );
  const open = REGION_IDS.filter((r) => sealOpen(mirror.party, r));
  expect(heartOpen(mirror.party), 'до печатей «Серце» зачинене').toBe(false);
  expect(open.length, 'дзеркало: печаті відкриті').toBeGreaterThan(0);
  await expect(page.locator('#ops [id^="btn-seal-"]')).toHaveCount(open.length);
  for (const r of open) await expect(page.locator('#btn-seal-' + r)).toBeEnabled();
  await expect(page.locator('#btn-heart')).toHaveCount(0);
  await expect(page.locator('#ops')).toContainText('Печать Розриву');
  // бій печаті — «Якір»: вікно спорядження, висадка, панель бою з типом «печать Розриву»
  await page.locator('#btn-seal-' + open[0]).click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
  await expect(page.locator('#bctx-kind')).toHaveText('печать Розриву');
  expect(errors).toEqual([]);
});

// #654 (264 (в)): на 320 px сім вкладок «Як грати» лягають не більше ніж у два рядки (flex-wrap), жодна не виходить
// за край вікна по горизонталі, сторінка не прокручується вбік; на кожній вкладці рядів не більше двох
test('#654: «Як грати» на 320 × 568 — вкладки не більше ніж у два рядки, у межах вікна', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
  });
  const errors = watchErrors(page);
  await page.goto('./');
  await expect(page.locator('#help-screen .help-box')).toBeVisible();
  for (const id of ['basics', 'battle', 'growth', 'city', 'story', 'decisions', 'foes']) {
    await page.locator(`#btn-help-tab-${id}`).click();
    const m = await page.evaluate(() => {
      const tabs = [...document.querySelectorAll<HTMLElement>('#help-screen .help-tabs button')];
      const rects = tabs.map((b) => b.getBoundingClientRect());
      return {
        n: tabs.length,
        rows: new Set(rects.map((r) => Math.round(r.top))).size,
        left: Math.round(Math.min(...rects.map((r) => r.left))),
        right: Math.round(Math.max(...rects.map((r) => r.right))),
        vw: document.documentElement.clientWidth,
        hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    expect(m.n, 'вкладок «Як грати»').toBe(7);
    expect(m.rows, `вкладка «${id}»: рядів вкладок на 320 px`).toBeLessThanOrEqual(2);
    expect(m.left, `вкладка «${id}»: смуга вкладок виходить ліворуч`).toBeGreaterThanOrEqual(0);
    expect(m.right, `вкладка «${id}»: смуга вкладок виходить праворуч`).toBeLessThanOrEqual(m.vw);
    expect(m.hscroll, `вкладка «${id}»: прокрутка вбік`).toBe(false);
  }
  expect(errors, `помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
  await context.close();
});

// п35.4 (Т.362, ADR-0268 п. 4, гейт плану Фази 35): п'ять схем «Як грати» замість абзаців — кожна вкладка на телефоні
// не вища за виміряне після п35.4 + 2 px (Т.363; було main 685eb2e; вимір scripts/measure-help.ts з DejaVu Sans, ADR-0268 «Контекст»); схема — у межах
// ширини вікна (без прокрутки вбік), з підписом aria-label. п36.8 (Т.374, ADR-0270 п. 8): «Сюжет» + схема «Зради в
// місті» (рішення власника «Як радиш · схвалюю») — виміряне + 2 px. п37.5 (Т.382; рішення власника «Пакет · схвалюю»):
// «Сюжет» — числа «Серця» й Аватара за пресетом, «за 5 ходів (на «легкому» — 10)» — виміряне + 2 px (1810 / 2128);
// Т.493 (ADR-0292) — «за 4 ходи», «складний» Аватара без окремого числа: рядок коротший, гейт не змінено.
// п40.4 (Т.403, ADR-0277 п. 7): «Рішення» + схема «Облоги міста» під «Після кампанії» — виміряне + 2 px (1419 / 1600)
// п41.4 (Т.410, ADR-0279): «Основи» + схема «Перша доба» під «Наукою і спорядженням» — виміряне + 2 px (1667 / 1952)
// п48.3 (Т.467, ADR-0288 A): «Вороги й спорядження» + бюсти ворогів і босів (як на макеті п48.1) — виміряне + 2 px (1649 / 1889)
// п49.3 (Т.475, ADR-0289 A, B): «Розвиток» + мініатюри приміщень і значки «Варіння», «Місто» + плитки районів і сцени
// інцидентів — виміряне + 2 px (375: 1568 / 1410; 320: 1847 / 1611); піднято тут, бо інакше e2e червоний (п49.5 — решта гейтів фази)
// п49.4 (Т.476, ADR-0289 C, D): «Сюжет» + обличчя мовців у рядку заголовка, «Вороги й спорядження» + сцени місій і значки
// спорядження — виміряне + 2 px (375: 1820 / 1660; 320: 2138 / 1880)
// п51.4 (Т.489, ADR-0291): «Вороги й спорядження» + рядок «Кур'єра Розриву» в «Нових місіях» — виміряне + 2 px (1743 / 1984)
// п59.3 (Т.582, ADR-0314 п. 9): «Розвиток» + схема пілота й модулів «Кузні» під «Загоном» — виміряне + 2 px (1635 / 1914)
// п63.3 (Т.616, ADR-0323): «Вороги й спорядження» + рядки Мерехтуна й «Уламка Розриву» — виміряне + 2 px (1890 / 2171)
// п60.2 (Т.588, ADR-0316 п. 2а): на 320 × 568 значки кнопок у «Дотиком» і «Журналі» — рядок більше: «Бій» 1996, «Місто» 1629 + 2 px
// п66.3 (Т.640, ADR-0327 п. 1–2): «Розвиток» — рівень III, «Тир», «Ефірний генератор» у «Приміщеннях» і дві мініатюри — виміряне + 2 px (1728 / 2008)
// п70.3 (Т.668, ADR-0333 п. 21): «Вороги й спорядження» + рядки Ткача й «Ретранслятора» — виміряне + 2 px (2038 / 2359);
// п82.3 (Т.782, ADR-0366): + значок і речення про «Жайвора» — виміряне + 2 px (2078 / 2420)
// Т.717 (#1212): «Бій» + рядок «На весь екран» у «Керуванні» — виміряне + 2 px (1725 / 2042)
// п79.4 (Т.758, ADR-0362 п. 11): «Місто» + рядок про «Спорядити» й ромби в «Інцидентах» — виміряне + 2 px (1474 / 1715)
// п80.5 (Т.767, ADR-0364 п. 17, #1294): «Основи» — «Як видати спорядження» називає й «Спорядити» — виміряне + 2 px (1687 / 1972)
// п83.4 (Т.795, ADR-0368 п. 43): «Бій» + речення про пастки, «Вороги й спорядження» + «Кріт» — виміряне + 2 px (1745 / 2082, 2119 / 2440)
// п84.3 (Т.803, ADR-0371 п. 46): «Вороги й спорядження» + «Заслін» — виміряне + 2 px (2182 / 2523)
// п85.3 (Т.812, ADR-0373 п. 19): «Основи» + змах у рядку про вкладки — на 375 рядок більше, виміряне + 2 px (1707)
// п86.3 (Т.818, ADR-0374 п. 13): «Місто» — «Спорядити» міняє видане на краще, рядок більше: виміряне + 2 px (1494 / 1736)
// п88.2 (Т.829, ADR-0376 п. 13): «Вороги й спорядження» — «Гейзер» «постріл — як «Гарт»», «Ствол» «лише струмінь» — на 320
// рядок більше, виміряне + 2 px (2544)
// п90.4 (Т.842, ADR-0379 п. 18): «Вороги й спорядження» — Погляд Розриву, Око й «Жайвір», літуни й «Кріт» — виміряне + 2 px (2202 / 2584)
// п91.4 (Т.850, ADR-0381 п. 35): «Розвиток» + «Борсук» — виміряне + 2 px (1833 / 2112)
const HELP_MAIN_HEIGHTS: Record<string, Record<string, number>> = {
  '375x667': { basics: 1707, battle: 1745, growth: 1833, city: 1494, story: 1820, decisions: 1421, foes: 2202 },
  '320x568': { basics: 1972, battle: 2082, growth: 2112, city: 1736, story: 2138, decisions: 1602, foes: 2584 },
};
const HELP_SCHEMES: Record<string, string[]> = {
  basics: ['hs-probe', 'hs-gate', 'hs-firstday'], // п41.4 (Т.410): «Перша доба»
  battle: ['hs-ap', 'hs-cover'],
  growth: ['hs-pilot'], // п59.3 (Т.582, ADR-0314 п. 9): пілот і модулі «Кузні»
  story: ['hs-goals', 'hs-betrayal'], // п36.8 (Т.374): «Зрада в місті»
  decisions: ['hs-siege'], // п40.4 (Т.403): «Облога міста»
};
for (const [w, h] of [
  [375, 667],
  [320, 568],
]) {
  test(`п35.4: «Як грати» схемами на ${w} × ${h} — вкладки не вищі за виміряні після п35.4`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await context.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
    });
    const errors = watchErrors(page);
    await page.goto('./');
    await expect(page.locator('#help-screen .help-box')).toBeVisible();
    const gate = HELP_MAIN_HEIGHTS[`${w}x${h}`];
    // п47.4 (Т.460): без дотику рядок «Клавіші» видно (на дотику схований — e2e/album.scenario.ts)
    await page.locator('#btn-help-tab-battle').click();
    await expect(page.locator('#help-battle .help-keys .help-key')).toHaveCount(16);
    await expect(page.locator('#help-battle .help-keys')).toBeVisible();
    for (const id of Object.keys(gate)) {
      await page.locator(`#btn-help-tab-${id}`).click();
      const m = await page.evaluate((id) => {
        const box = document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect();
        const schemes = [...document.querySelectorAll<HTMLElement>(`#help-${id} .hs[role="img"]`)];
        return {
          h: Math.round(box.height),
          schemes: schemes.map((s) => [...s.classList].find((c) => c !== 'hs')),
          labelled: schemes.every((s) => (s.getAttribute('aria-label') ?? '').length > 20),
          wide: schemes.filter(
            (s) => s.getBoundingClientRect().right > document.documentElement.clientWidth || s.scrollWidth > s.clientWidth + 1
          ).length,
          hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      }, id);
      expect(m.h, `вкладка «${id}» на ${w} × ${h} вища за виміряне після п35.4`).toBeLessThanOrEqual(gate[id]);
      expect(m.schemes, `схеми вкладки «${id}»`).toEqual(HELP_SCHEMES[id] ?? []);
      expect(m.labelled, `вкладка «${id}»: схема без підпису aria-label`).toBe(true);
      expect(m.wide, `вкладка «${id}»: схема ширша за вікно`).toBe(0);
      expect(m.hscroll, `вкладка «${id}»: прокрутка вбік`).toBe(false);
    }
    expect(errors, `помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    await context.close();
  });
}

for (const win of TOUCH_WINDOWS) {
  test.describe(`п24.2: дотик — ${win.name}`, () => {
    test.use({ hasTouch: true, isMobile: win.isMobile, viewport: { width: win.width, height: win.height } });

    test(`п24.2: цілі 44 px, без прокрутки вбік, бій у полі зору — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      const mirror = new CoreMirror(SEED, PRESET);
      await page.goto('./');
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'сторінка бачить грубий вказівник').toBe(true);
      const check = async (state: string, root = 'body'): Promise<void> => {
        const a = await touchAudit(page, root);
        expect(a.total, `${state}: цілей дотику немає`).toBeGreaterThan(0);
        expect(a.small, `${state}: цілі дотику менші за 44 × 44`).toEqual([]);
        expect(a.hscroll, `${state}: прокрутка вбік`).toBe(false);
      };
      const helpClose = page.locator('#btn-help-close');
      await expect(helpClose, '«Як грати» першого запуску (свіжий контекст)').toBeVisible();
      await check('«Як грати» першого запуску', '#help-screen');
      for (const end of [false, true]) {
        const t = await helpTabsTop(page, end);
        const where = end ? 'після прокрутки донизу' : 'на відкритті';
        expect(t.top, `«Як грати» ${where}: вкладки вище за вікно (238 (б))`).toBeGreaterThanOrEqual(0);
        expect(t.bottom, `«Як грати» ${where}: вкладки нижче за край вікна`).toBeLessThanOrEqual(t.vh);
      }
      await helpClose.tap();
      await check('стартовий екран', '#start-screen');
      await page.locator('#btn-start-new').tap();
      await page.locator('#new-game-more summary').tap(); // «Додатково» пальцем
      await expect(page.locator('#new-game-more')).toHaveJSProperty('open', true);
      await check('«Нова партія»', '#new-game-dialog');
      await page.locator('#new-game-seed').fill(String(SEED));
      await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check();
      await page.locator('#btn-new-game-start').tap();
      await check('геосцена');
      // п41.3 (ADR-0279): на старті — порада Яреми 4; в альбомі телефона накриває картину бази — закриваємо, як «Кузню»
      await expect(page.locator('#tut-card')).toHaveAttribute('data-tut', 'tut-adv-lab');
      await page.locator('#btn-tut-ok').tap();
      // п25.3 (ADR-0209): картина бази — вкладка «Вузол» (до 1100 px) чи перемикач «Місто · База»; місця, док і
      // картка вільного місця — цілі 44 (iPad в альбомі — кадр поверхів, телефон — поверхи на ширину), без прокрутки вбік.
      // Т.645 (ADR-0328): картка ховає картину — місця й док міряємо до відкриття, картку — окремо
      const tabbedWin = win.width <= 1100;
      await page.locator(tabbedWin ? '#geo-tab-base' : '#geo-view-base').tap();
      await expect(page.locator('#base-view')).toBeVisible();
      await check('картина бази', '#base-view');
      await check('«Ангар»', '#hangar-panel'); // ADR-0364 п. 9: на вкладках він тут, а не на «Мапі»
      await page.locator('#bv-place-6').tap();
      await expect(page.locator('#bv-card')).toContainText('Вільне місце');
      await check('картка вільного місця', '#base-view');
      await page.locator('#bv-close').tap();
      await expect(page.locator('#bv-card')).toBeHidden();
      // п25.4 (ADR-0210): картки «Лабораторії» і «Кузні» — без прокрутки всередині, цілі 44
      await expectRoomCards(page, `${win.width} × ${win.height}`, true);
      await page.locator('#bv-place-0').tap();
      await check('картка «Лабораторії»', '#base-view');
      await page.locator('#bv-close').tap();
      await page.locator('#bv-place-1').tap();
      await check('картка «Кузні»', '#base-view');
      await page.locator('#bv-close').tap();
      // картка «Кузні» відкриває навчання «Кузня» (ADR-0204): на 956 × 440 воно накриває «Наступний крок»
      if (await page.locator('#btn-tut-ok').isVisible()) await page.locator('#btn-tut-ok').tap();
      await page.locator(tabbedWin ? '#geo-tab-map' : '#geo-view-city').tap();
      await page.locator('#btn-menu').tap();
      await check('«Меню»', '#game-menu');
      await page.locator('#btn-menu-settings').tap();
      await check('«Налаштування»', '#settings-dialog');
      await page.locator('#settings-close').tap();
      await page.locator('#btn-menu').tap();
      await page.locator('#btn-menu-help').tap();
      await check('«Як грати»', '#help-screen');
      await page.locator('#btn-help-close').tap();
      for (let i = 0; i < MAX_TICKS_TO_MISSION && mirror.targets().length === 0; i++) {
        await page.locator('#btn-tick').tap();
        mirror.tick();
      }
      expect(mirror.targets().length, 'на сіді ' + SEED + ' зонд не приземлився за дві доби').toBeGreaterThan(0);
      await expectGeoTabs(page, `${win.width} × ${win.height}`, win.width <= 1100); // п24.4
      await openProbes(page);
      await check('геосцена, «Сенсорна сітка»');
      await page.locator('#ops button.mission').first().tap();
      await expect(page.locator('#loadout-title')).toHaveText('Спорядження перед вильотом');
      await check('вікно спорядження', '#loadout-dialog');
      await expectBriefStrip(page, `${win.width} × ${win.height}`); // п35.3
      const lo = await page.evaluate(() =>
        ['btn-deploy', 'btn-deploy-cancel'].map((id) => {
          const r = document.getElementById(id)!.getBoundingClientRect();
          return { id, top: r.top, bottom: r.bottom, vh: window.innerHeight };
        })
      );
      for (const b of lo) {
        expect(b.top, `${b.id}: вище за верх вікна`).toBeGreaterThanOrEqual(0);
        expect(b.bottom, `${b.id}: нижче за край вікна (220 (г))`).toBeLessThanOrEqual(b.vh);
      }
      await page.locator('#btn-deploy').tap();
      await expect(page.locator('#bctx-turn')).toHaveText('хід 1 · загін');
      // Т.703 (ADR-0346): телефон боком — на весь екран; нижче — гейти звичайного вигляду
      const low = win.width > win.height && win.height <= 480;
      expect(await page.evaluate(() => document.body.classList.contains('battle-full')), 'бій на весь екран — одразу').toBe(low);
      if (low) {
        await check('бій на весь екран');
        await page.locator('#btn-bfull').tap();
        await expect(page.locator('body')).not.toHaveClass(/battle-full/);
      }
      const view = await page.evaluate(() => {
        const bar = document.getElementById('topbar')!;
        const top = getComputedStyle(bar).position === 'sticky' ? bar.getBoundingClientRect().bottom : 0;
        const r = document.getElementById('battle')!.getBoundingClientRect();
        return {
          top: r.top,
          bottom: r.bottom,
          left: r.left,
          right: r.right,
          barTop: top,
          vw: document.documentElement.clientWidth,
          vh: window.innerHeight,
        };
      });
      expect(view.top, 'поле бою вище за верх вікна чи під липкою шапкою (185 (в))').toBeGreaterThanOrEqual(view.barTop);
      expect(view.bottom, 'поле бою нижче за край вікна').toBeLessThanOrEqual(view.vh);
      expect(view.left, 'поле бою за лівим краєм').toBeGreaterThanOrEqual(0);
      expect(view.right, 'поле бою за правим краєм').toBeLessThanOrEqual(view.vw);
      await check('бій');
      await expectBattleColumn(page, `${win.width} × ${win.height}`);
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}

// п34.6 (Т.355, ADR-0267, EARS 5 плану Фази 34): гейти малих вікон дотику, що закріплюють виправлення п34.4 і п34.5.
// Шапка портрета до 479 px (П2: «Меню» і «?» у рядку поради, без чипа «Д1», висота — ADR-0364 п. 19), смуга вкладок і картки
// «Лабораторії» й «Кузні» на 320 × 568, 375 × 667 (картка на весь екран, без прокрутки всередині — П5) і в альбомі
// 568 × 320 (стовпчик смуги праворуч, картка на весь екран — П1, П5); прокрутки вбік немає ні в одному.
const SMALL_PHONE_WINDOWS: readonly { width: number; height: number; portrait: boolean }[] = [
  { width: 320, height: 568, portrait: true },
  { width: 375, height: 667, portrait: true },
  { width: 568, height: 320, portrait: false },
];
for (const win of SMALL_PHONE_WINDOWS) {
  test.describe(`п34.6: малий телефон — ${win.width} × ${win.height}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: win.width, height: win.height } });

    test(`п34.6: шапка, смуга вкладок і картки бази — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      const label = `${win.width} × ${win.height}`;
      await page.goto('./');
      await expect(page.locator('#btn-help-close'), '«Як грати» першого запуску').toBeVisible();
      await page.locator('#btn-help-close').tap();
      await page.locator('#btn-start-new').tap();
      await page.locator('#new-game-more summary').tap();
      await page.locator('#new-game-seed').fill(String(SEED));
      await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check();
      await page.locator('#btn-new-game-start').tap();
      await expect(page.locator('#geo-tabs'), `${label}: смуга вкладок`).toBeVisible();
      // п41.3 (ADR-0279): на старті — порада Яреми 4; на малому екрані накриває картину бази — закриваємо, як «Кузню»
      await expect(page.locator('#tut-card')).toHaveAttribute('data-tut', 'tut-adv-lab');
      await page.locator('#btn-tut-ok').tap();
      if (win.portrait) {
        // п34.5 (Т.354, П2): портрет до 479 px — «Меню» і «?» у рядку поради, дубль доби схований, шапка стиснута
        const h = await page.evaluate(() => {
          const r = (id: string): DOMRect => document.getElementById(id)!.getBoundingClientRect();
          const head = r('topbar');
          const menu = r('btn-menu');
          const help = r('btn-help');
          return {
            head: head.height,
            vh: window.innerHeight,
            progress: getComputedStyle(document.getElementById('campaign-progress')!).display,
            menu: { top: menu.top, bottom: menu.bottom, left: menu.left, right: menu.right, w: menu.width, h: menu.height },
            help: { top: help.top, bottom: help.bottom, left: help.left, right: help.right, w: help.width, h: help.height },
            tickBottom: Math.max(r('btn-tick').bottom, r('btn-event').bottom, r('btn-day').bottom),
            headBottom: head.bottom,
            headTop: head.top,
            vw: document.documentElement.clientWidth,
          };
        });
        // ADR-0364 п. 13, 19: два ряди — 113 px, на 320 × 568 із загоном до семи — 117 (до п80.4 — 170–174)
        const max = win.width === 320 ? 117 : 113;
        expect(h.head, `${label}: шапка не вища за ${max} px`).toBeLessThanOrEqual(max);
        expect(h.progress, `${label}: чип доби («Д1») схований`).toBe('none');
        for (const [name, b] of [
          ['«Меню»', h.menu],
          ['«?»', h.help],
        ] as const) {
          expect(b.top, `${label}: ${name} під кнопками часу (рядок поради)`).toBeGreaterThanOrEqual(h.tickBottom - 1);
          expect(b.bottom, `${label}: ${name} у межах шапки`).toBeLessThanOrEqual(h.headBottom + 0.5);
          expect(b.left, `${label}: ${name} за лівим краєм`).toBeGreaterThanOrEqual(0);
          expect(b.right, `${label}: ${name} за правим краєм`).toBeLessThanOrEqual(h.vw);
          expect(Math.min(b.w, b.h), `${label}: ${name} — ціль дотику 44 px`).toBeGreaterThanOrEqual(44);
        }
      }
      // П5: картки «Лабораторії» й «Кузні» — без прокрутки всередині, на весь екран у малих вікнах
      await page.locator('#geo-tab-base').tap();
      await expect(page.locator('#base-view')).toBeVisible();
      await expectRoomCards(page, label, true, true);
      await page.locator('#geo-tab-map').tap();
      // зонд приземляється — «Наступний крок» веде до місії (потрібен expectGeoTabs, як у п24.2)
      const mirror = new CoreMirror(SEED, PRESET);
      for (let i = 0; i < MAX_TICKS_TO_MISSION && mirror.targets().length === 0; i++) {
        await page.locator('#btn-tick').tap();
        mirror.tick();
      }
      expect(mirror.targets().length, 'на сіді ' + SEED + ' зонд не приземлився за дві доби').toBeGreaterThan(0);
      await expectGeoTabs(page, label, true);
      // п34.4 (П1): в альбомі телефона смуга — стовпчик праворуч (вища за ширину), у портреті — рядок внизу
      const rail = await page.evaluate(() => {
        const r = document.getElementById('geo-tabs')!.getBoundingClientRect();
        return r.height > r.width;
      });
      expect(rail, `${label}: смуга вкладок — стовпчик лише в альбомі`).toBe(!win.portrait);
      const a = await touchAudit(page, 'body');
      expect(a.hscroll, `${label}: прокрутка вбік`).toBe(false);
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });

    test(`п35.3: смуга брифінгу у «Спорядженні» — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off')); // картка навчання накриває «Запустити місію»
      await page.goto('./');
      if (await page.locator('#btn-help-close').isVisible()) await page.locator('#btn-help-close').tap();
      await page.locator('#btn-start-new').tap();
      await page.locator('#new-game-more summary').tap();
      await page.locator('#new-game-seed').fill(String(SEED));
      await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check();
      await page.locator('#btn-new-game-start').tap();
      await openProbes(page);
      const mission = page.locator('#ops button.mission').first();
      for (let i = 0; i < MAX_TICKS_TO_MISSION && !(await mission.isVisible()); i++) await page.locator('#btn-tick').tap();
      await mission.tap();
      await expect(page.locator('#loadout-title')).toHaveText('Спорядження перед вильотом');
      await expectBriefStrip(page, `${win.width} × ${win.height}`);
      expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
    });
  });
}

// Т.575 (ADR-0309 п. 1–2; макет t575/journal-button.jpg; до Т.575 — пункт «Журнал» у «Меню», п39.3): журнал — значок
// у шапці перед «Меню» з числом нових записів у куті; пункту в «Меню» і крапки на «Меню» немає. Значок — ціль 44 px у
// межах вікна, у ряду з «Меню», число — поза потоком (шапка від нього не вищає); тап — вікно журналу, число гасне, «✕» —
// фокус на значок. У бою — те саме вікно (висувної панелі п58.3 немає)
for (const win of [
  { width: 1366, height: 768, touch: false },
  { width: 1024, height: 768, touch: false },
  { width: 375, height: 667, touch: true },
  { width: 568, height: 320, touch: true },
]) {
  test.describe(`Т.575: значок журналу в шапці — ${win.width} × ${win.height}`, () => {
    test.use({ hasTouch: win.touch, isMobile: win.touch, viewport: { width: win.width, height: win.height } });
    test(`Т.575: значок журналу, число нових, вікно журналу — ${win.width} × ${win.height}`, async ({ page }) => {
      const label = `${win.width} × ${win.height}`;
      const errors = watchErrors(page);
      await page.addInitScript(() => {
        localStorage.setItem('rubezh.settings.tutorial', 'off');
        localStorage.setItem('rubezh.settings.story', 'off');
        localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
      });
      await page.goto('./');
      const helpClose = page.locator('#btn-help-close');
      if (await helpClose.isVisible()) await helpClose.click();
      await page.locator('#btn-start-new').click();
      await page.locator('#btn-new-game-start').click();
      const icon = page.locator('#btn-log');
      const menu = page.locator('#btn-menu');
      await expect(menu).not.toHaveClass(/menu-news/);
      await expect(page.locator('#btn-log-count'), `${label}: число нових — запис «Нова партія»`).toHaveText('1');
      const g = await page.evaluate(() => {
        const r = document.getElementById('btn-log')!.getBoundingClientRect();
        const m = document.getElementById('btn-menu')!.getBoundingClientRect();
        const c = document.getElementById('btn-log-count')!.getBoundingClientRect();
        const ids = [...document.querySelectorAll('#game-menu button')].map((b) => b.id);
        return {
          r: [r.left, r.top, r.right, r.bottom, r.width, r.height],
          m: [m.top, m.bottom],
          c: [c.top, c.right],
          vw: document.documentElement.clientWidth,
          ids,
        };
      });
      expect(g.ids, `${label}: пункту «Журнал» у «Меню» немає`).not.toContain('btn-menu-log');
      // аудит PR #999: меню з п'ятьма пунктами — у межах вікна без прокрутки, пункти — ціль 44 px на дотику
      await menu.click();
      const mm = await page.evaluate(() => {
        const d = document.getElementById('game-menu')!;
        const box = (d.firstElementChild as HTMLElement).getBoundingClientRect();
        const items = [...d.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
        return {
          scroll: d.scrollHeight - d.clientHeight,
          top: box.top,
          bottom: box.bottom,
          vh: innerHeight,
          min: Math.min(...items.map((r) => r.height)),
        };
      });
      expect(mm.scroll, `${label}: вікно меню без прокрутки`).toBeLessThanOrEqual(0);
      expect(mm.top, `${label}: верх меню у вікні`).toBeGreaterThanOrEqual(0);
      expect(mm.bottom, `${label}: низ меню у вікні`).toBeLessThanOrEqual(mm.vh);
      if (win.touch) expect(mm.min, `${label}: пункти меню — ціль 44 px`).toBeGreaterThanOrEqual(44);
      await page.locator('#btn-menu-close').click();
      expect(Math.min(g.r[4]!, g.r[5]!), `${label}: значок — ціль 44 px`).toBeGreaterThanOrEqual(win.touch ? 44 : 32);
      expect(g.r[0], `${label}: значок у вікні`).toBeGreaterThanOrEqual(0);
      expect(g.r[2]).toBeLessThanOrEqual(g.vw);
      expect(Math.abs(g.r[1]! - g.m[0]!), `${label}: значок — у ряду з «Меню»`).toBeLessThanOrEqual(1);
      expect(g.c[0], `${label}: число — у межах вікна згори`).toBeGreaterThanOrEqual(0);
      // число — поза потоком: без нових записів значок і шапка тієї самої висоти
      const head1 = await page.locator('#topbar').evaluate((e) => e.getBoundingClientRect().height);
      await openJournal(page, win.touch);
      await expect(page.locator('#log-tabs'), `${label}: фільтри журналу`).toBeVisible();
      await expect(page.locator('#btn-log-expand')).toHaveText('✕');
      await expect(icon).toHaveAttribute('aria-expanded', 'true');
      await expectJournalWindow(page, label, 1);
      await page.locator('#btn-log-expand').click();
      await expect(page.locator('#journal'), `${label}: «✕» ховає журнал`).toBeHidden();
      await expect(icon, `${label}: фокус — на значок`).toBeFocused();
      await expect(page.locator('#btn-log-count'), `${label}: прочитано — числа немає`).toBeHidden();
      const head0 = await page.locator('#topbar').evaluate((e) => e.getBoundingClientRect().height);
      expect(head1, `${label}: шапка з числом не вища, ніж без нього`).toBeLessThanOrEqual(head0);
      await page.locator('#btn-day').click();
      await expect(page.locator('#btn-log-count'), `${label}: нові записи — число знову`).toBeVisible();
      // у бою значок відкриває те саме вікно журналу поверх гри (Т.575, ADR-0309 п. 2)
      const mission = page.locator('#ops button.mission').first();
      for (let i = 0; i < MAX_TICKS_TO_MISSION && !(await mission.isVisible()); i++) await page.locator('#btn-tick').click();
      await mission.click();
      await page.locator('#btn-deploy').click();
      await expect(page.locator('#battle-panel')).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      // ADR-0313, #1089: на телефоні в бою «Журнал» — у стрічці бою (у шапці його немає)
      await (win.touch ? page.locator('#btn-blog') : icon).click();
      await expect(page.locator('#journal'), `${label}: у бою журнал видно`).toBeVisible();
      await expectJournalWindow(page, `${label}, бій`, 1);
      await expect(page.locator('#log-tab-battle'), `${label}: у бою — фільтр «Бій»`).toHaveClass(/active/);
      await page.keyboard.press('Escape');
      await expect(page.locator('body')).not.toHaveClass(/log-modal/);
      expect(errors).toEqual([]);
    });
  });
}

// п34.6 (Т.355, ADR-0267 П7, беклог 236 (б)): виріз і риску «додому» Chromium не показує — гейт на CSS: кожне вікно
// поверх гри (перелік п34.4) має в правилі поля `env(safe-area-inset-*)`; без цього вміст в альбомі iPhone під вирізом
test('п34.6: вікна поверх гри мають поля env(safe-area-inset-*) (П7)', async ({ page }) => {
  await page.goto('./');
  const missing = await page.evaluate(() => {
    const ids = [
      '#help-screen',
      '#campaign-victory',
      '#campaign-defeat',
      '#start-screen',
      '#new-game-dialog',
      '#game-menu',
      '#save-dialog',
    ];
    const rules: CSSStyleRule[] = [];
    const walk = (list: CSSRuleList): void => {
      for (const r of list) {
        if (r instanceof CSSStyleRule) rules.push(r);
        else if ('cssRules' in r) walk((r as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    return ids.filter(
      (id) => !rules.some((r) => r.selectorText.split(',').some((sel) => sel.trim() === id) && /safe-area-inset/.test(r.cssText))
    );
  });
  expect(missing, 'вікна без полів env(safe-area-inset-*) у власному правилі').toEqual([]);
});

// п31.4 (ADR-0261 п. 4–5, EARS 4–5 Фази 31; рішення власника «А · Дві колонки»): тулбар із 14 плитками («Стимул»,
// «Снаряд», «Тактика») у межах вікна на шести вікнах дотику, 1366 × 768 і 1024 × 768 (і з 13 — на 768 × 1024) — збоку від поля (два стовпчики,
// коли один не влазить; планшет стоячи — щабель tb-14), а на телефоні стоячи плитки рядами під полем: поле й плитки
// разом не вищі за вікно. «Сценарії» (три колонки — п84.3) і «Налаштування» на 1366 × 768 і 1024 × 768 — без прокрутки.
test('п31.4: тулбар з 14 плитками в межах вікна, «Сценарії» і «Налаштування» без прокрутки', async ({ browser }) => {
  const setup = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const first = await setup.newPage();
  await first.addInitScript(() => localStorage.setItem('rubezh.settings.story', 'off'));
  await first.goto('./');
  const helpClose = first.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await first.locator('#btn-start-new').click();
  await first.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await first.locator('#new-game-seed').fill(String(SEED));
  await first.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check();
  await first.locator('#btn-new-game-start').click();
  const mission = first.locator('#ops button.mission').first();
  for (let i = 0; i < MAX_TICKS_TO_MISSION && !(await mission.isVisible()); i++) await first.locator('#btn-tick').click();
  await expect(mission, 'на сіді ' + SEED + ' зонд не приземлився за дві доби').toBeVisible();
  await openSave(first);
  await first.locator('#btn-save-1').click();
  await expect(first.locator('#log')).toContainText('Збережено: слот 1.');
  const save = await first.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('rubezh.save.1')!) as { state: { workshop: { store: Record<string, number> } } };
    Object.assign(d.state.workshop.store, { launcher: 1, smoke: 1, jammer: 1, stim: 1 });
    return JSON.stringify(d);
  });
  await setup.close();
  // 13 плиток (без «Стимулу») — щабель tb-many планшета стоячи (768 × 1024 — нижче порога 1140 px)
  const windows = [
    ...TOUCH_WINDOWS.map((w) => ({ ...w, touch: true, tiles: 14 })),
    { name: 'iPad стоячи, 13 плиток', width: 768, height: 1024, isMobile: false, touch: true, tiles: 13 },
    { name: 'ноутбук', width: 1366, height: 768, isMobile: false, touch: false, tiles: 14 },
    { name: 'ноутбук 1024', width: 1024, height: 768, isMobile: false, touch: false, tiles: 14 },
  ];
  for (const win of windows) {
    const touch = win.touch;
    const label = `${win.width} × ${win.height}`;
    const context = await browser.newContext({
      viewport: { width: win.width, height: win.height },
      hasTouch: touch,
      isMobile: win.isMobile,
    });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await page.addInitScript((data) => {
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.save.1', data);
    }, save);
    await page.goto('./');
    if (await page.locator('#btn-help-close').isVisible()) await page.locator('#btn-help-close').click();
    if (!touch) {
      // EARS 5: «Сценарії» — три колонки (п84.3, ADR-0371 п. 40; доти — дві), без прокрутки
      await page.locator('#btn-start-scenarios').click();
      const sc = await page.evaluate(() => {
        const d = document.getElementById('scenario-dialog')!;
        const r = d.querySelector('.screen-dialog')!.getBoundingClientRect();
        const cols = getComputedStyle(d.querySelector('.scenario-list')!).gridTemplateColumns.split(' ').length;
        return { scroll: d.scrollHeight - d.clientHeight, top: r.top, bottom: r.bottom, vh: innerHeight, cols };
      });
      expect(sc.scroll, `${label}: «Сценарії» прокручуються`).toBeLessThanOrEqual(0);
      expect(sc.top, `${label}: «Сценарії» вище за вікно`).toBeGreaterThanOrEqual(0);
      expect(sc.bottom, `${label}: «Сценарії» нижче за вікно`).toBeLessThanOrEqual(sc.vh);
      expect(sc.cols, `${label}: «Сценарії» — три колонки`).toBe(3);
      await page.locator('#btn-scenario-cancel').click();
    }
    await page.locator('#btn-start-new').click();
    await page.locator('#btn-new-game-start').click();
    await openSave(page);
    await page.locator('#btn-load-1').click();
    const closeSave = page.locator('#btn-save-close');
    if (await closeSave.isVisible()) await closeSave.click();
    if (!touch) {
      // EARS 5: «Налаштування» — без прокрутки
      await page.locator('#btn-menu').click();
      await page.locator('#btn-menu-settings').click();
      const st = await page.evaluate(() => {
        const d = document.getElementById('settings-dialog')!;
        const r = d.firstElementChild!.getBoundingClientRect();
        return { scroll: d.scrollHeight - d.clientHeight, top: r.top, bottom: r.bottom, vh: innerHeight };
      });
      expect(st.scroll, `${label}: «Налаштування» прокручуються`).toBeLessThanOrEqual(0);
      expect(st.top, `${label}: «Налаштування» вище за вікно`).toBeGreaterThanOrEqual(0);
      expect(st.bottom, `${label}: «Налаштування» нижче за вікно`).toBeLessThanOrEqual(st.vh);
      await page.locator('#settings-close').click();
    }
    await openProbes(page);
    await page.locator('#ops button.mission').first().click();
    const id = await page.locator('#loadout-dialog .lo-card').first().getAttribute('data-unit');
    await pickInZone(page, id!, 'w', 'launcher');
    await closeZone(page); // плитки зброї — поверх пояса
    for (const item of win.tiles === 14 ? ['smoke', 'jammer', 'stim'] : ['smoke', 'jammer']) {
      await page.locator(`#btn-lo-i-${id}-${item}`).click();
    }
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#btn-tactics')).toBeVisible();
    await expect(page.locator('#btoolbar > button:not([hidden])'), `${label}: ${win.tiles} плиток`).toHaveCount(win.tiles);
    await expect(page.locator('#btoolbar')).toHaveClass(win.tiles === 14 ? /tb-14/ : /tb-many/);
    const m = await page.evaluate(() => {
      const bar = document.getElementById('topbar')!;
      const top = getComputedStyle(bar).position === 'sticky' ? bar.getBoundingClientRect().bottom : 0;
      const tb = document.getElementById('btoolbar')!.getBoundingClientRect();
      const f = document.getElementById('battle')!.getBoundingClientRect();
      return {
        barTop: top,
        tbTop: tb.top,
        tbBottom: tb.bottom,
        tbRight: tb.right,
        fTop: f.top,
        fBottom: f.bottom,
        vh: innerHeight,
        vw: document.documentElement.clientWidth,
      };
    });
    expect(m.tbRight, `${label}: тулбар за правим краєм`).toBeLessThanOrEqual(m.vw);
    if (win.width < 600) {
      // плитки рядами під полем (телефон стоячи): поле й плитки разом не вищі за вікно без липкої шапки
      expect(m.tbTop, `${label}: плитки не під полем`).toBeGreaterThanOrEqual(m.fBottom - 1);
      expect(m.tbBottom - m.fTop, `${label}: поле й плитки разом вищі за вікно`).toBeLessThanOrEqual(m.vh - m.barTop);
    } else {
      expect(m.tbTop, `${label}: тулбар під полем, а не збоку`).toBeLessThan(m.fBottom - 1);
      expect(m.tbTop, `${label}: тулбар під липкою шапкою`).toBeGreaterThanOrEqual(m.barTop);
      expect(m.tbBottom, `${label}: тулбар із 14 плитками нижче вікна`).toBeLessThanOrEqual(m.vh);
    }
    expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    await context.close();
  }
});

// п33.5 (Т.347; рішення власника «Як радиш, схвалюю»): «Диверсія» — рядок «Операцій» з метою і плитка «Заряд»;
// з «Зарядом» плиток 15 (щабель tb-15) — тулбар у межах вікна збоку від поля (на телефоні стоячи — рядами під полем).
test('п33.5: «Диверсія» — мета в «Операціях», 12 і 15 плиток із «Зарядом» у межах вікна', async ({ browser }) => {
  const setup = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const first = await setup.newPage();
  await first.addInitScript(() => localStorage.setItem('rubezh.settings.story', 'off'));
  await first.goto('./');
  if (await first.locator('#btn-help-close').isVisible()) await first.locator('#btn-help-close').click();
  await first.locator('#btn-start-new').click();
  await first.locator('#btn-new-game-start').click();
  await openSave(first);
  await first.locator('#btn-save-1').click();
  await expect(first.locator('#log')).toContainText('Збережено: слот 1.');
  let west = { x: 0, y: 0 };
  for (let y = 0; y < REGION_GRID_H; y++) for (let x = REGION_GRID_W - 1; x >= 0; x--) if (regionOf({ x, y }) === 'west') west = { x, y };
  const save = await first.evaluate(
    ({ pos, win }) => {
      const d = JSON.parse(localStorage.getItem('rubezh.save.1')!) as {
        state: {
          workshop: { store: Record<string, number> };
          geo: { minute: number };
          campaign: { incidents: { list: unknown[]; nextId: number } };
        };
      };
      Object.assign(d.state.workshop.store, { launcher: 1, smoke: 1, jammer: 1, stim: 1 });
      const inc = d.state.campaign.incidents;
      const m = d.state.geo.minute;
      inc.list = [{ id: 'incident' + inc.nextId, type: 'диверсія', region: 'west', pos, spawnedAt: m, expiresAt: m + win }];
      inc.nextId += 1;
      return JSON.stringify(d);
    },
    { pos: west, win: INCIDENT_WINDOW_MINUTES }
  );
  await setup.close();
  const incId = (JSON.parse(save) as { state: { campaign: { incidents: { list: { id: string }[] } } } }).state.campaign.incidents.list[0]!
    .id;
  // 15 плиток — з гранатометом, «Тактикою» і «Стимулом»; 12 — без спорядження («Заряд» — дванадцята, як «Стимул»; аудит PR)
  const windows = [
    ...TOUCH_WINDOWS.map((w) => ({ ...w, touch: true, tiles: 15 })),
    { name: 'ноутбук', width: 1366, height: 768, isMobile: false, touch: false, tiles: 15 },
    { name: 'ноутбук 1024', width: 1024, height: 768, isMobile: false, touch: false, tiles: 15 },
    { name: 'ноутбук 1024, 12 плиток', width: 1024, height: 768, isMobile: false, touch: false, tiles: 12 },
    { name: 'iPad альбом, 12 плиток', width: 1194, height: 834, isMobile: false, touch: true, tiles: 12 },
  ];
  for (const win of windows) {
    const label = `${win.width} × ${win.height}`;
    const context = await browser.newContext({
      viewport: { width: win.width, height: win.height },
      hasTouch: win.touch,
      isMobile: win.isMobile,
    });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await page.addInitScript((data) => {
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.save.1', data);
    }, save);
    await page.goto('./');
    if (await page.locator('#btn-help-close').isVisible()) await page.locator('#btn-help-close').click();
    await page.locator('#btn-start-new').click();
    await page.locator('#btn-new-game-start').click();
    await openSave(page);
    await page.locator('#btn-load-1').click();
    const closeSave = page.locator('#btn-save-close');
    if (await closeSave.isVisible()) await closeSave.click();
    await openProbes(page);
    await expect(page.locator('#incident-' + incId), `${label}: назва «Диверсії»`).toContainText('Диверсія · «Порт»');
    await expect(page.locator('#incident-' + incId), `${label}: мета «Диверсії»`).toContainText('· закладіть 3 заряди й евакуюйтесь');
    await page.locator('#btn-incident-' + incId).click();
    if (win.tiles === 15) {
      const id = await page.locator('#loadout-dialog .lo-card').first().getAttribute('data-unit');
      await pickInZone(page, id!, 'w', 'launcher');
      await closeZone(page); // плитки зброї — поверх пояса
      for (const item of ['smoke', 'jammer', 'stim']) await page.locator(`#btn-lo-i-${id}-${item}`).click();
    }
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#btn-plant')).toBeVisible();
    await expect(page.locator('#btoolbar > button:not([hidden])'), `${label}: ${win.tiles} плиток`).toHaveCount(win.tiles);
    if (win.tiles === 15) await expect(page.locator('#btoolbar')).toHaveClass(/tb-15/);
    const m = await page.evaluate(() => {
      const bar = document.getElementById('topbar')!;
      const top = getComputedStyle(bar).position === 'sticky' ? bar.getBoundingClientRect().bottom : 0;
      const tb = document.getElementById('btoolbar')!.getBoundingClientRect();
      const f = document.getElementById('battle')!.getBoundingClientRect();
      const stage = document.getElementById('battle-stage')!.getBoundingClientRect();
      return {
        barTop: top,
        tbTop: tb.top,
        tbBottom: tb.bottom,
        tbRight: tb.right,
        fTop: f.top,
        fBottom: f.bottom,
        stageBottom: document.body.classList.contains('battle-full') ? innerHeight : stage.bottom, // на весь екран сцена — вікно
        vh: innerHeight,
        vw: document.documentElement.clientWidth,
      };
    });
    expect(m.tbRight, `${label}: тулбар за правим краєм`).toBeLessThanOrEqual(m.vw);
    if (win.width < 600) {
      expect(m.tbTop, `${label}: плитки не під полем`).toBeGreaterThanOrEqual(m.fBottom - 1);
      expect(m.tbBottom - m.fTop, `${label}: поле й плитки разом вищі за вікно`).toBeLessThanOrEqual(m.vh - m.barTop);
    } else {
      expect(m.tbTop, `${label}: тулбар під полем, а не збоку`).toBeLessThan(m.fBottom - 1);
      expect(m.tbBottom, `${label}: тулбар із ${win.tiles} плитками нижче вікна`).toBeLessThanOrEqual(m.vh);
      expect(m.tbBottom, `${label}: тулбар із ${win.tiles} плитками за сценою бою`).toBeLessThanOrEqual(m.stageBottom + 1);
    }
    expect(errors, `${label}: помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    await context.close();
  }
});

// п28.2 (ADR-0228 EARS 1–4, ADR-0229; рішення власника Т.281 «А. Рядок», «Тип + «Перехопити» з номерами», «А. На місці
// «Операцій»»): сценарій «Перед Брамою» (сід 25, два перехоплювачі; до п29.2 — сід 7, 11 тіків) за 13 тіків — Брама і зонд у повітрі.
// Кожен старт — кнопка в «Операціях», поза ними кнопок старту немає; порядок — фінал, далі зонди; у рядку зонда в
// повітрі — «Перехопити» і «✦ N» на кожен перехоплювач; «Наступний крок» веде до кнопки в «Операціях»; журнал — значок
// з мишею, відкритий — на місці «Операцій»; права колонка — без вкладок і не порожня більш як наполовину (1440 × 900,
// 1920 × 1080, 1194 × 834 — мірило кандидата ADR-0228 п. 9 для колонок; панель «Операції» росте з кількістю операцій).
test('п28.2: «Операції» під мапою — усі старти, перехоплення з номерами, «Наступний крок», журнал значком', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-scenarios').click();
  await page.locator('.scenario-item[data-scenario="gate"]').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
  // п29.3 (ADR-0237): партія сценарію за складом із загрози 30 інша — тіки до зонда в повітрі з двома перехоплювачами
  // на базі — циклом (на гілці п29.3 — 35 тіків, до п29.3 — рівно 13): поява зонда — за сідом партії, не за правилами гейта
  let ticks = 0;
  while (ticks < 60 && (await page.locator('#ops .op-air button').count()) !== 3) {
    await page.locator('#btn-tick').click();
    ticks++;
  }
  await expect(page.locator('#ops .op-air')).toHaveCount(1);
  const starts = 'button.mission, button.intercept, [id^="btn-chase-"], [id^="btn-incident-"]';
  expect(
    // п39.2 (ADR-0276 п. 2): виняток — «✦ Перехопити» в картці «Ангара»
    await page
      .locator(starts)
      .evaluateAll((bs) =>
        bs.filter((b) => b.closest('#ops') === null && !b.id.startsWith('btn-hangar-chase-')).map((b) => b.id || b.textContent)
      ),
    'старти поза «Операціями»'
  ).toEqual([]);
  const rows = await page.locator('#ops > .op').evaluateAll((rs) => rs.map((r) => r.className));
  expect(rows[0], 'фінал — першим').toBe('op op-final has-thumb'); // п52.3 (Т.497, ADR-0293): мініатюра сцени
  expect(rows.at(-1), 'зонд у повітрі — останнім').toBe('op op-air');
  await expect(page.locator('#btn-gate')).toBeVisible();
  await expect(page.locator('#ops .op-air button')).toHaveText(['✦ Перехопити', '✦ 1', '✦ 2']);
  await expect(page.locator('#fighter [id^="btn-chase-"]')).toHaveCount(0);
  // «Наступний крок» (зонд у повітрі) — фокус на «Перехопити» в «Операціях»
  await page.locator('#next-step').click();
  expect(await page.evaluate(() => [document.activeElement!.textContent, document.activeElement!.closest('#ops') !== null])).toEqual([
    '✦ Перехопити',
    true,
  ]);
  for (const [w, h] of [
    [1440, 900],
    [1920, 1080],
    [1194, 834],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    const m = await page.evaluate(() => {
      const fill = (el: Element): number => {
        const r = el.getBoundingClientRect();
        const kids = [...el.children].filter((c) => (c as HTMLElement).offsetParent !== null);
        return (Math.max(...kids.map((c) => c.getBoundingClientRect().bottom)) - r.top) / r.height;
      };
      const ops = document.getElementById('ops-panel')!.getBoundingClientRect();
      const geo = document.getElementById('geo-panel')!.getBoundingClientRect();
      return {
        status: fill(document.getElementById('status')!),
        mid: fill(document.getElementById('mid')!),
        gap: ops.top - geo.bottom,
        page: document.documentElement.scrollHeight - innerHeight,
        tabs: document.querySelectorAll('#status-tabs, [data-tab]').length,
      };
    });
    expect(m.status, w + ' × ' + h + ': права колонка порожня більш як наполовину').toBeGreaterThanOrEqual(0.5);
    expect(m.mid, w + ' × ' + h + ': середня колонка порожня більш як наполовину').toBeGreaterThanOrEqual(0.5);
    expect(m.gap, w + ' × ' + h + ': «Операції» — під мапою').toBeLessThanOrEqual(16);
    expect(m.page, w + ' × ' + h + ': сторінка вища за вікно').toBeLessThanOrEqual(0);
    expect(m.tabs, w + ' × ' + h + ': вкладок колонки немає').toBe(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  // журнал — значком у шапці (Т.575; п39.3 — з «Меню»); Т.414 (ADR-0280): відкритий — вікном поверх гри (до Т.414 — на
  // місці «Операцій»)
  await openJournal(page);
  await expectJournalWindow(page, '1440 × 900', 200);
  await page.locator('#btn-log-expand').click();
  await expect(page.locator('#journal')).toBeHidden();
  // старт з «Операцій»: «✦ 2» — погоня другим перехоплювачем; рядок зонда — без кнопок
  await page.locator('#ops .op-air button', { hasText: '✦ 2' }).click();
  await expect(page.locator('#ops .op-air button')).toHaveCount(0);
  await expect(page.locator('#ops .op-air')).toContainText('погоня: перехоплювач 2');
  expect(errors).toEqual([]);
});

// ADR-0228 п. 9 після сітки бюстів (ADR-0364 п. 6): права колонка не порожня більш як наполовину і в новій партії — з
// картками рекрутів, найнижчими, з кожним обраним; трьома мовами. Гейт вище міряє сценарій з вісьмома бійцями
test('Т.764: нова партія — права колонка заповнена від половини, без прокрутки (uk / en / de)', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.story', 'off');
  });
  for (const lang of ['uk', 'en', 'de']) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./?lang=' + lang);
    const helpClose = page.locator('#btn-help-close');
    if (await helpClose.isVisible()) await helpClose.click();
    await page.locator('#btn-start-new').click();
    await page.locator('#btn-new-game-start').click();
    const picks = page.locator('#roster-grid > button');
    await expect(picks).toHaveCount(6);
    for (const [w, h] of [
      [1440, 900],
      [1920, 1080],
      [1194, 834],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      for (let i = 0; i < 6; i++) {
        await picks.nth(i).click();
        const m = await page.evaluate(() => {
          const status = document.getElementById('status')!;
          const r = status.getBoundingClientRect();
          const kids = [...status.children].filter((c) => (c as HTMLElement).offsetParent !== null);
          return {
            fill: (Math.max(...kids.map((c) => c.getBoundingClientRect().bottom)) - r.top) / r.height,
            over: status.scrollHeight - status.clientHeight,
          };
        });
        const label = `${w} × ${h} ${lang}, боєць ${i + 1}`;
        expect(m.fill, `${label}: права колонка порожня більш як наполовину`).toBeGreaterThanOrEqual(0.5);
        expect(m.over, `${label}: прокрутка колонки`).toBeLessThanOrEqual(0);
      }
    }
  }
});

// Т.268 (ADR-0219; зауваження власника з iPad 01.12.2026): iPad Pro 11″ в альбомі — дотик без смуги вкладок. Журнал —
// значок із лічильником нових записів у заголовку «Геосцени» (смуги під мапою немає), тап відкриває журнал під мапою
// (мапу не накриває), «✕» ховає; «Місто · База» — у заголовку після значка, на мапі й на базі в тому самому місці;
// картина бази ціла (пропорція тла 1376 × 768), ціль місця — на висоту поверху (≥ 44 px, ADR-0201).
test.describe('Т.268: iPad в альбомі пальцем — значок журналу, «Місто · База», ціла картина бази', () => {
  test.use({ hasTouch: true, isMobile: false, viewport: { width: 1194, height: 834 } });
  test('Т.268: значок журналу, перемикач у заголовку, картина бази ціла — 1194 × 834', async ({ page }) => {
    const errors = watchErrors(page);
    await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off'));
    await page.goto('./');
    const helpClose = page.locator('#btn-help-close');
    if (await helpClose.isVisible()) await helpClose.tap();
    await page.locator('#btn-start-new').tap();
    await page.locator('#btn-new-game-start').tap();
    await expect(page.locator('body')).toHaveClass(/log-badged/);
    await expect(page.locator('#journal'), 'смуги журналу під мапою немає').toBeHidden();
    // Т.575 (ADR-0309 п. 1): число нових — у куті значка журналу в шапці
    await expect(page.locator('#log-badge')).toHaveCount(0);
    await expect(page.locator('#btn-log-count'), 'запис «Нова партія» — новий').toHaveText('1');
    expect(await page.locator('#geo-view').evaluate((e) => e.parentElement!.id), '«Місто · База» у заголовку').toBe('geo-head');
    const city = (await page.locator('#geo-view').boundingBox())!;
    await page.locator('#geo-view-base').tap();
    await expect(page.locator('#base-view')).toBeVisible();
    const base = (await page.locator('#geo-view').boundingBox())!;
    expect([base.x, base.y], '«Місто · База» не стрибає між мапою і базою').toEqual([city.x, city.y]);
    const pic = await page.evaluate(() => {
      const sc = document.querySelector('#base-view .bv-scroll')!.getBoundingClientRect();
      const pc = document.querySelector('#base-view .bv-pic')!.getBoundingClientRect();
      const pl = document.getElementById('bv-place-5')!.getBoundingClientRect();
      const x = pl.left + pl.width / 2;
      // кнопка місця — на висоту поверху (поля над і під малюнком, у балках); її краї — не під сусідом
      const hit = [pl.top + 1, pl.bottom - 2].map((y) => document.elementFromPoint(x, y)?.closest('button')?.id ?? '');
      const view = document.getElementById('geo-view')!.getBoundingClientRect();
      return {
        ratio: sc.width / sc.height,
        pic: [pc.left - sc.left, pc.top - sc.top, pc.width - sc.width, pc.height - sc.height],
        hit,
        h: pl.height,
        under: view.bottom <= sc.top,
      };
    });
    expect(pic.ratio, 'картина бази — пропорція тла 1376 × 768').toBeCloseTo(1376 / 768, 2);
    for (const d of pic.pic) expect(Math.abs(d), 'картина бази ціла — тло збігається з кадром').toBeLessThanOrEqual(0.5);
    expect(pic.hit, 'ціль місця — на висоту поверху').toEqual(['bv-place-5', 'bv-place-5']);
    expect(pic.h, 'висота цілі місця ≥ 44 px (ADR-0201)').toBeGreaterThanOrEqual(44);
    expect(pic.under, 'перемикач не накриває картину').toBe(true);
    await page.locator('#geo-view-city').tap();
    // журнал: значок у шапці — вікно, число гасне, «✕» ховає
    await openJournal(page, true);
    await expect(page.locator('#journal')).toBeVisible();
    await expect(page.locator('#log-tabs')).toBeVisible();
    await expect(page.locator('#btn-log-expand')).toHaveText('✕');
    await expect(page.locator('#btn-log-count')).toBeHidden();
    const read = (await page.locator('#geo-view').boundingBox())!;
    expect([read.x, read.y], '«Місто · База» не зсувається, коли журнал відкрито (аудит PR #587)').toEqual([city.x, city.y]);
    // Т.414 (ADR-0280): журнал — вікно поверх гри (до Т.414 — на місці «Операцій», мапу не накривав; під вікном час не рушить)
    await expectJournalWindow(page, 'iPad в альбомі');
    await page.locator('#btn-log-expand').tap();
    await expect(page.locator('#journal')).toBeHidden();
    await page.locator('#btn-day').tap();
    await expect(page.locator('#btn-log-count'), 'нові записи — число на значку').toBeVisible();
    await expect(page.locator('#btn-log-count')).not.toHaveText('0');
    // п28.3 (кандидат 268 (г)): мірило п28.2 «без порожніх місць» і пальцем — заголовок Т.268 (log-head), «Операції» під
    // мапою впритул, колонки заповнені більш як наполовину, сторінка не вища за вікно
    await expect(page.locator('body')).toHaveClass(/log-head/);
    const m = await page.evaluate(() => {
      const fill = (el: Element): number => {
        const r = el.getBoundingClientRect();
        const kids = [...el.children].filter((c) => (c as HTMLElement).offsetParent !== null);
        return (Math.max(...kids.map((c) => c.getBoundingClientRect().bottom)) - r.top) / r.height;
      };
      const ops = document.getElementById('ops-panel')!.getBoundingClientRect();
      const geo = document.getElementById('geo-panel')!.getBoundingClientRect();
      return {
        status: fill(document.getElementById('status')!),
        mid: fill(document.getElementById('mid')!),
        gap: ops.top - geo.bottom,
        page: document.documentElement.scrollHeight - innerHeight,
      };
    });
    expect(m.status, 'права колонка порожня більш як наполовину').toBeGreaterThanOrEqual(0.5);
    expect(m.mid, 'середня колонка порожня більш як наполовину').toBeGreaterThanOrEqual(0.5);
    expect(m.gap, '«Операції» — під мапою').toBeLessThanOrEqual(16);
    expect(m.page, 'сторінка вища за вікно').toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
});

// Т.268 (аудит PR #587): iPad mini в альбомі (1133 × 744, двоколонкова сітка 900–1180 px) — розгорнутому значком
// журналу лишається щонайменше 260 px під мапою (до виправлення — 13 px висоти стрічки)
test.describe('Т.268: iPad mini в альбомі — висота розгорнутого журналу', () => {
  test.use({ hasTouch: true, isMobile: false, viewport: { width: 1133, height: 744 } });
  test('Т.268: журнал зі значка — стрічка не нижча за 120 px — 1133 × 744', async ({ page }) => {
    const errors = watchErrors(page);
    await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off'));
    await page.goto('./');
    const helpClose = page.locator('#btn-help-close');
    if (await helpClose.isVisible()) await helpClose.tap();
    await page.locator('#btn-start-new').tap();
    await page.locator('#btn-new-game-start').tap();
    await openJournal(page, true); // Т.575: журнал — значком у шапці
    await expect(page.locator('#journal')).toBeVisible();
    const m = await page.evaluate(() => ({
      log: document.getElementById('log')!.clientHeight,
      bottom: document.getElementById('journal')!.getBoundingClientRect().bottom,
      vh: innerHeight,
    }));
    expect(m.log, 'стрічка розгорнутого журналу').toBeGreaterThanOrEqual(120);
    expect(m.bottom, 'журнал у межах вікна').toBeLessThanOrEqual(m.vh);
    expect(errors).toEqual([]);
  });
});

// Т.268 (248 (а), 254 (в)): телефон в альбомі — лічильник нових записів журналу гасне, коли журнал відкрито (п28.3 —
// значок у шапці; до п28.3 — вкладка «Журнал»); картка «Лабораторії» на весь екран; «Налаштування» вищі за вікно
// відкриваються з верху
test.describe('Т.268: телефон 844 × 390 — значок журналу, картка на весь екран, «Налаштування»', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });
  test('Т.268: лічильник журналу, картка «Лабораторії», верх «Налаштувань» — 844 × 390', async ({ page }) => {
    const errors = watchErrors(page);
    await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off'));
    await page.goto('./');
    const helpClose = page.locator('#btn-help-close');
    if (await helpClose.isVisible()) await helpClose.tap();
    await page.locator('#btn-start-new').tap();
    await page.locator('#btn-new-game-start').tap();
    await page.locator('#geo-tab-map').tap();
    // Т.575 (ADR-0309 п. 1): число нових — у куті значка журналу
    await expect(page.locator('#btn-log-count'), 'число нових записів на значку журналу').toHaveText('1');
    await openJournal(page, true);
    await expect(page.locator('#btn-log-count'), 'журнал відкрито — записи прочитані').toBeHidden();
    await expectJournalWindow(page, '844 × 390'); // Т.414 (ADR-0280): вікно поверх гри — смугу вкладок накрито
    await page.locator('#btn-log-expand').tap(); // до Т.414 журнал згортала й вкладка
    await expect(page.locator('#journal')).toBeHidden();
    await page.locator('#geo-tab-base').tap();
    await page.locator('#bv-place-0').tap();
    await expect(page.locator('#bv-card')).toHaveAttribute('data-room', 'lab');
    const card = await page.evaluate(() => {
      const r = document.getElementById('bv-card')!.getBoundingClientRect();
      const close = document.getElementById('bv-close')!.getBoundingClientRect();
      return {
        r: [r.top, r.left, r.bottom, r.right],
        vw: document.documentElement.clientWidth,
        vh: innerHeight,
        hit: document.elementFromPoint(close.x + 4, close.y + 4)?.closest('button')?.id,
      };
    });
    expect(card.r, 'картка «Лабораторії» на весь екран').toEqual([0, 0, card.vh, card.vw]);
    expect(card.hit, '«✕» картки — над шапкою і смугою').toBe('bv-close');
    await page.locator('#bv-close').tap();
    await expect(page.locator('#bv-card')).toBeHidden();
    await page.locator('#btn-menu').tap();
    await page.locator('#btn-menu-settings').tap();
    const st = await page.evaluate(() => {
      const d = document.getElementById('settings-dialog')!;
      return { top: (d.firstElementChild as HTMLElement).getBoundingClientRect().top, scroll: d.scrollTop };
    });
    expect(st.scroll, '«Налаштування» відкрито з верху').toBe(0);
    expect(st.top, 'верх «Налаштувань» у вікні (254 (в))').toBeGreaterThanOrEqual(0);
    expect(errors).toEqual([]);
  });
});

// п24.3 (ADR-0202, ADR-0200 п. 12; кандидат 52, 234 (б); EARS 4 Фази 24): масштаб поля бою пальцем на 390 × 844.
// Жести — подіями дотику через CDP (`Input.dispatchTouchEvent`): щипок двома пальцями, перетягування одним,
// подвійний тап (два тапи підряд, між ними ≪ 300 мс). Вид поля — атрибут `data-view` канви («s,ox,oy» у px буфера
// 960): клітинка (x, y) у вікні — box + ((x + ½) · 48 · s − ox) · box.width / 960. Тап-тап у збільшеному полі
// ходить, як у дзеркалі ядра; подвійний тап у клітинку з прев'ю — хід, а не масштаб; браузер сторінку не масштабує
// (visualViewport.scale = 1). Далі авто-бій до кінця: результат — як у дзеркалі, після «Закрити» заголовок
// «Геосцени» у вікні (234 (б): прокрутку після бою до п24.3 перевіряли лише jsdom-тести).
test.describe('п24.3: масштаб поля пальцем — 390 × 844', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('п24.3: щипок, перетягування, подвійний тап, «Усе поле», тап-тап у збільшеному полі, бій до кінця', async ({ page }) => {
    test.setTimeout(AUTO_BATTLE_TIMEOUT_MS + 60_000);
    const errors = watchErrors(page);
    const mirror = new CoreMirror(SEED, PRESET);
    // годинник Playwright (час іде як звичайно): подвійний тап — на паузі годинника, щоб пара тапів не розійшлась
    // понад 300 мс на повільному раннері (CI: клік першого тапу перемальовує сторінку)
    await page.clock.install();
    await page.goto('./');
    const helpClose = page.locator('#btn-help-close');
    if (await helpClose.isVisible()) await helpClose.tap();
    await page.locator('#btn-start-new').tap();
    await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
    await page.locator('#new-game-seed').fill(String(SEED));
    await page.locator(`input[name="new-game-preset"][value="${PRESET}"]`).check();
    await page.locator('#btn-new-game-start').tap();
    for (let i = 0; i < MAX_TICKS_TO_MISSION && mirror.targets().length === 0; i++) {
      await page.locator('#btn-tick').tap();
      mirror.tick();
    }
    mirror.launch(mirror.targets()[0]!.id);
    await openProbes(page); // п24.4: на дотику до 1100 px — вкладка «Мапа» смуги
    await page.locator('#ops button.mission').first().tap();
    await page.locator('#btn-deploy').tap();
    await expect(page.locator('#bctx-turn')).toHaveText('хід 1 · загін');

    const cdp = await page.context().newCDPSession(page);
    const canvas = page.locator('#battle');
    const fit = page.locator('#bfit');
    const info = page.locator('#binfo');
    const unit = page.locator('#bsquad .sq-card.sel');
    let box = (await canvas.boundingBox())!;
    const view = async (): Promise<{ s: number; ox: number; oy: number }> => {
      const [s, ox, oy] = ((await canvas.getAttribute('data-view')) ?? '1,0,0').split(',').map(Number);
      return { s, ox, oy };
    };
    const point = async (c: Vec2): Promise<{ x: number; y: number }> => {
      box = (await canvas.boundingBox())!;
      const v = await view();
      const k = box.width / (MISSION_MAP_W * 48);
      return { x: box.x + ((c.x + 0.5) * 48 * v.s - v.ox) * k, y: box.y + ((c.y + 0.5) * 48 * v.s - v.oy) * k };
    };
    const touches = (pts: { x: number; y: number }[]): { x: number; y: number; id: number }[] => pts.map((p, id) => ({ ...p, id }));
    const fingerTap = async (p: { x: number; y: number }): Promise<void> => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touches([p]) });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const doubleTap = async (p: { x: number; y: number }): Promise<void> => {
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 2000); // запас на затримку повільного раннера
      await fingerTap(p);
      await fingerTap(p);
      await page.clock.resume();
    };
    const inField = (p: { x: number; y: number }): boolean =>
      p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height;
    const pageZoom = (): Promise<number> => page.evaluate(() => window.visualViewport?.scale ?? 1);

    await expect(fit, 'без масштабу «Усе поле» сховано').toBeHidden();
    const [soldier, other] = mirror.squad();
    // щипок у куті зони висадки (п26.4, ADR-0216: кут — за сідом місії; клітинка біля кута мапи, найближчого до бійця, —
    // (0, 0) чи на клітинку всередину від правого / нижнього краю, щоб пальці стартували на канві): пальці ±10 px → ±40 px
    // (×4 → межа ×2,5); точка світу під пальцями лишається на місці, тож загін і клітинки ходу — у видимій частині (≈ 8 клітинок)
    const c0 = await point({
      x: soldier!.pos.x < MISSION_MAP_W / 2 ? 0 : MISSION_MAP_W - 2,
      y: soldier!.pos.y < MISSION_MAP_H / 2 ? 0 : MISSION_MAP_H - 2,
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: touches([
        { x: c0.x - 10, y: c0.y },
        { x: c0.x + 10, y: c0.y },
      ]),
    });
    for (let d = 15; d <= 40; d += 5)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: touches([
          { x: c0.x - d, y: c0.y },
          { x: c0.x + d, y: c0.y },
        ]),
      });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(fit, 'зі збільшенням «Усе поле» видно').toBeVisible();
    const z = await view();
    expect(z.s, 'щипок — масштаб ×2,5').toBe(2.5);
    expect((box.width / MISSION_MAP_W) * z.s, 'клітинка ≈ 43 CSS px на 390 px завширшки').toBeGreaterThanOrEqual(42);
    expect(await pageZoom(), 'браузер сторінку не масштабує').toBe(1);
    const fb = (await fit.boundingBox())!;
    expect(Math.min(fb.width, fb.height), '«Усе поле» — ціль ≥ 44 px').toBeGreaterThanOrEqual(44);
    // Т.577 (ADR-0311): «Усе поле» — значок без підпису, назва в aria-label
    await expect(fit).toHaveAttribute('aria-label', 'Усе поле');
    await expect(fit.locator(':scope > svg.btn-glyph')).toHaveCount(1);

    // тап у збільшеному полі — клітинка з урахуванням виду
    await fingerTap(await point(soldier!.pos));
    await expect(unit, 'тап у збільшеному полі вибирає бійця').toHaveAttribute('aria-label', unitLine(soldier!));
    const option = mirror.moveOption(soldier!);
    const op = await point(option.cell);
    expect(inField(op), 'клітинка ходу в полі зору').toBe(true);
    // швидкий подвійний тап у клітинку зони ходу: перший тап — прев'ю шляху, другий — хід (не масштаб)
    await doubleTap(op);
    mirror.move(soldier!, option);
    await expect(info, "подвійний тап у клітинку прев'ю — хід").toHaveText(/: рух\. AP \d+\/\d+\.$/);
    await expect(unit, 'AP після ходу — як у дзеркалі').toHaveAttribute('aria-label', unitLine(soldier!));
    // п41.5 (ADR-0279, UX 2; 235 (д)): камера за бійцем — після ходу він не ближче FOLLOW_MARGIN_CELLS клітинок
    // до краю збільшеного виду (або вид уже біля краю поля); масштаб — той самий
    // (вид читається з data-view, поки анімація ходу йде — чекаємо кінця)
    const fw = MISSION_MAP_W * 48;
    const lag = async (): Promise<number> => {
      const zv = await view();
      const kept = followPoint(
        zv,
        (soldier!.pos.x + 0.5) * 48,
        (soldier!.pos.y + 0.5) * 48,
        FOLLOW_MARGIN_CELLS * 48,
        fw,
        MISSION_MAP_H * 48
      );
      return Math.abs(kept.ox - zv.ox) + Math.abs(kept.oy - zv.oy);
    };
    await expect.poll(lag, { message: 'боєць після ходу — з запасом у полі зору' }).toBeLessThan(0.02);
    // якщо клітинка ходу була ближче запасу до краю виду (і поле ще мало куди йти) — вид мусив зсунутись
    const need = followPoint(z, (option.cell.x + 0.5) * 48, (option.cell.y + 0.5) * 48, FOLLOW_MARGIN_CELLS * 48, fw, MISSION_MAP_H * 48);
    if (Math.abs(need.ox - z.ox) + Math.abs(need.oy - z.oy) > 1) expect(await view(), 'хід за край — камера йде за бійцем').not.toEqual(z);
    expect((await view()).s, 'хід не міняє масштаб').toBe(z.s);

    // перетягування одним пальцем: поле йде за пальцем
    const s0 = await point(soldier!.pos);
    const infoBefore = await info.textContent();
    // п26.4: вид біля правого краю мапи (кут висадки праворуч) — тягнемо праворуч, інакше — ліворуч (за край вид не йде)
    const dir = soldier!.pos.x < MISSION_MAP_W / 2 ? -1 : 1;
    const x0 = dir < 0 ? 300 : 100;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touches([{ x: x0, y: box.y + 150 }]) });
    for (let i = 1; i <= 10; i++)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touches([{ x: x0 + dir * 20 * i, y: box.y + 150 }]) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const s1 = await point(soldier!.pos);
    expect(dir * (s1.x - s0.x), 'перетягування зсуває поле за пальцем').toBeGreaterThan(100);
    await expect(unit, 'перетягування — не тап').toHaveAttribute('aria-label', unitLine(soldier!));
    await expect(info, 'перетягування — не тап (без прев\u2019ю й підказки)').toHaveText(infoBefore ?? '');

    // картка бійця — він у полі зору збільшеного поля
    await page.locator(`#bsquad .sq-card[data-unit="${other!.id}"]`).tap();
    await expect(unit).toHaveAttribute('aria-label', unitLine(other!));
    expect(inField(await point(other!.pos)), 'вибраний карткою боєць — у полі зору').toBe(true);

    // подвійний тап без прев'ю (по своєму бійцю): ×2,5 → усе поле → ×2,5
    await doubleTap(await point(other!.pos));
    await expect(fit, 'подвійний тап — усе поле').toBeHidden();
    expect((await view()).s).toBe(1);
    await doubleTap(await point(other!.pos));
    await expect(fit, 'подвійний тап — ×2,5').toBeVisible();
    expect((await view()).s).toBe(2.5);
    await fit.tap();
    await expect(fit, '«Усе поле» — масштаб 1').toBeHidden();
    expect(await view()).toEqual({ s: 1, ox: 0, oy: 0 });
    expect(await pageZoom(), 'браузер сторінку не масштабує').toBe(1);
    // подвійний тап поза зоною ходу (шлях дорожчий за AP): перший тап — червоне прев'ю, другий — масштаб (аудит PR #567)
    const far = await point(mirror.farOption(other!).cell);
    await doubleTap(far);
    await expect(fit, 'подвійний тап поза зоною ходу — ×2,5').toBeVisible();
    await expect(info).toContainText('Не вистачає AP');
    await fit.tap();
    await expect(fit).toBeHidden();
    // п32.3 (ADR-0263, правило 12): колесо миші — та сама функція, що й щипок, навколо курсора; на себе — до «усе поле»
    box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -300);
    await expect(fit, 'колесо від себе — збільшення').toBeVisible();
    expect((await view()).s).toBeGreaterThan(1);
    await page.mouse.wheel(0, 5000);
    await expect(fit, 'колесо на себе — усе поле').toBeHidden();
    expect(await view()).toEqual({ s: 1, ox: 0, oy: 0 });
    // щипок трекпада в Chromium — колесо з Ctrl
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -50);
    await page.keyboard.up('Control');
    await expect(fit, 'щипок трекпада (Ctrl + колесо) — збільшення').toBeVisible();
    expect((await view()).s).toBeCloseTo(Math.exp(0.5));
    // п41.5 (ADR-0279, UX 1; 235 (б)): у збільшеному полі перетягування мишею зсуває вид і не є кліком
    const mv0 = await view();
    const infoDrag = await info.textContent();
    const dx = mv0.ox > 1 ? 60 : -60; // у бік, куди вид ще може йти
    const m0 = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(m0.x, m0.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(m0.x + (dx * i) / 6, m0.y);
    await page.mouse.up();
    const mv1 = await view();
    expect(mv1.s, 'перетягування мишею не міняє масштаб').toBeCloseTo(mv0.s);
    expect(Math.sign(mv0.ox - mv1.ox), 'перетягування мишею зсуває поле за курсором').toBe(Math.sign(dx));
    await expect(info, 'перетягування мишею — не клік').toHaveText(infoDrag ?? '');
    await fit.tap();
    await expect(fit).toBeHidden();
    expect(await pageZoom(), 'браузер сторінку не масштабує').toBe(1);

    // 234 (б): бій до кінця — результат як у дзеркалі, після «Закрити» заголовок «Геосцени» у вікні
    await page.locator('#btn-auto-battle').tap();
    mirror.autoBattle();
    const banner = mirror.finish();
    await expect(page.locator('#bresult .banner')).toHaveText(banner, { timeout: AUTO_BATTLE_TIMEOUT_MS });
    await leaveBattle(page, true);
    await expect(page.locator('#geo-panel')).toBeVisible();
    const head = await page.evaluate(() => {
      const bar = document.getElementById('topbar')!;
      const top = getComputedStyle(bar).position === 'sticky' ? bar.getBoundingClientRect().bottom : 0;
      const r = document.getElementById('geo-head')!.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, barTop: top, vh: window.innerHeight };
    });
    expect(head.top, '«Геосцена» після бою — не під шапкою і не вище за вікно').toBeGreaterThanOrEqual(head.barTop);
    expect(head.bottom, '«Геосцена» після бою — не нижче за край вікна').toBeLessThanOrEqual(head.vh);
    expect(errors, 'помилки сторінки: ' + errors.join(' | ')).toEqual([]);
  });
});

// п24.5 (ADR-0204; рішення власника «А. Коротко», «Зрозуміло», «Дев'ять, як на аркуші»): картки навчання на дотику —
// у межах вікна і безпечної зони, над смугою вкладок геосцени, не перекривають підсвічений елемент (смуга загону,
// «Сенсорна сітка»), кнопки ≥ 44 px; «Зрозуміло» і дія закривають; «Масштаб» — лише на дотику
for (const win of [
  { name: 'телефон 390 × 844', width: 390, height: 844, isMobile: true },
  { name: 'iPhone 17 Pro Max альбом', width: 956, height: 440, isMobile: true },
  { name: 'iPad Pro 11″ портрет', width: 834, height: 1194, isMobile: false },
  // #644: iPad mini в альбомі — «Зонд» угорі (клас top) під шапкою, не на «+1 тік»; #646: журнал, розгорнутий (з п39.3 — з «Меню»)
  // на місці «Операцій», картка «Зонд» згортає — підсвітка «Операцій» не під журналом
  { name: 'iPad mini альбом', width: 1133, height: 744, isMobile: false, journal: true },
] as { name: string; width: number; height: number; isMobile: boolean; journal?: true }[]) {
  test.describe(`п24.5: картки навчання — ${win.name}`, () => {
    test.use({ hasTouch: true, isMobile: win.isMobile, viewport: { width: win.width, height: win.height } });

    test(`п24.5: «Зонд», «Вибір бійця», «Масштаб» — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto('./');
      const helpClose = page.locator('#btn-help-close');
      if (await helpClose.isVisible()) await helpClose.tap();
      await page.locator('#btn-start-new').tap();
      await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
      await page.locator('#new-game-seed').fill(String(SEED));
      await page.locator('#btn-new-game-start').tap();
      await openProbes(page);
      const card = page.locator('#tut-card');
      const shown = async (): Promise<string | null> => ((await card.isVisible()) ? ((await card.getAttribute('data-tut')) ?? null) : null);
      // п41.3 (ADR-0279): перша картка партії — порада Яреми 4 з портретом Куратора; лічильник — лише пройдені картки
      await expect(card).toBeVisible();
      expect(await shown()).toBe('tut-adv-lab');
      await expect(page.locator('#tut-title')).toHaveText('Порада');
      await expect(page.locator('#tut-card .story-face')).toBeVisible();
      await expect(page.locator('#tut-count')).toHaveText('Навчання · 1 з 16');
      // п41.6 (Т.412, аудит PR #785): на вкладці «Вузол» порада 4 підсвічує «Лабораторію» на картині бази й не накриває її
      const baseTab = page.locator('#geo-tab-base');
      if (await baseTab.isVisible()) {
        await baseTab.tap();
        const lab = page.locator('#base-view .bv-place[data-kind="lab"]');
        await expect(lab).toHaveClass(/tut-hl/);
        const g = await page.evaluate(() => {
          const r = (s: string): number[] => {
            const b = document.querySelector(s)!.getBoundingClientRect();
            return [b.left, b.top, b.right, b.bottom];
          };
          return { card: r('#tut-card'), lab: r('#base-view .bv-place[data-kind="lab"]') };
        });
        const crosses = g.card[0] < g.lab[2] && g.lab[0] < g.card[2] && g.card[1] < g.lab[3] && g.lab[1] < g.card[3];
        expect(crosses, 'порада 4 накриває «Лабораторію» на картині бази: ' + JSON.stringify(g)).toBe(false);
        await openProbes(page);
      }
      await page.locator('#btn-tut-ok').tap();
      expect(await shown()).toBeNull();
      if (win.journal === true) {
        await openJournal(page, true); // Т.575: журнал — значком у шапці
        // Т.414 (ADR-0280): журнал — вікно поверх гри, під ним час не рушить: «✕» — і далі тіки (до Т.414 тікали з
        // відкритим журналом, і картку навчання показувало поверх нього — #646)
        await expectJournalWindow(page, win.name);
        await page.locator('#btn-log-expand').tap();
      }
      for (let i = 0; i < MAX_TICKS_TO_MISSION && (await shown()) === null; i++) await page.locator('#btn-tick').tap();
      // геометрія: картка у вікні, над смугою вкладок (якщо є), без перекриття підсвіченого; кнопки ≥ 44
      const geometry = (): Promise<{
        card: number[];
        rail: number | null;
        bar: number | null;
        hl: number[] | null;
        buttons: number[][];
        time: number[][];
      }> =>
        page.evaluate(() => {
          const r = (e: Element): number[] => {
            const b = e.getBoundingClientRect();
            return [b.left, b.top, b.right, b.bottom];
          };
          const bar = document.getElementById('geo-tabs');
          const hl = document.querySelector('.tut-hl');
          return {
            card: r(document.getElementById('tut-card')!),
            // п34.4 (Т.353, ADR-0267 П1): стовпчик смуги праворуч (альбом телефона) — картка лівіше за нього, а не над ним
            rail:
              bar !== null && bar.getBoundingClientRect().height > bar.getBoundingClientRect().width
                ? bar.getBoundingClientRect().left
                : null,
            bar:
              bar !== null &&
              bar.getBoundingClientRect().height > 0 &&
              bar.getBoundingClientRect().height <= bar.getBoundingClientRect().width
                ? bar.getBoundingClientRect().top
                : null,
            hl: hl === null ? null : r(hl),
            buttons: [...document.querySelectorAll('#tut-card button')].map((b) => [
              b.getBoundingClientRect().width,
              b.getBoundingClientRect().height,
            ]),
            time: ['btn-tick', 'btn-event', 'btn-day']
              .map((id) => document.getElementById(id))
              .filter((b) => b !== null && b.getBoundingClientRect().height > 0)
              .map((b) => r(b!)),
          };
        });
      const expectPlaced = async (noOverlap: boolean): Promise<void> => {
        const g = await geometry();
        expect(g.card[0]).toBeGreaterThanOrEqual(0);
        expect(g.card[1]).toBeGreaterThanOrEqual(0);
        expect(g.card[2]).toBeLessThanOrEqual(win.width);
        expect(g.card[3]).toBeLessThanOrEqual(win.height);
        if (g.bar !== null) expect(g.card[3]).toBeLessThanOrEqual(g.bar); // над смугою вкладок геосцени
        if (g.rail !== null) expect(g.card[2], 'картка лівіше за стовпчик смуги').toBeLessThanOrEqual(g.rail);
        // #644: не на кнопках часу в шапці
        for (const [l, t, rr, b] of g.time) {
          const [cl, ct, cr, cb] = g.card;
          expect(Math.min(rr, cr) - Math.max(l, cl) <= 0 || Math.min(b, cb) - Math.max(t, ct) <= 0, 'картка на кнопці часу').toBe(true);
        }
        for (const [w, h] of g.buttons) expect(Math.min(w, h)).toBeGreaterThanOrEqual(44);
        expect(g.hl).not.toBeNull();
        if (noOverlap && g.hl !== null) {
          const [l, t, rr, b] = g.card;
          const [hl, ht, hr, hb] = g.hl;
          expect(Math.min(rr, hr) - Math.max(l, hl) <= 0 || Math.min(b, hb) - Math.max(t, ht) <= 0).toBe(true);
        }
      };
      expect(await shown()).toBe('tut-geo');
      await expect(page.locator('#tut-title')).toHaveText('Зонд');
      await expect(page.locator('#tut-count')).toHaveText('Навчання · 2 з 16');
      await expectPlaced(true);
      await page.locator('#btn-tut-ok').tap();
      // п41.3: за «Зондом» — порада 1, та сама підсвітка «Операцій» і те саме місце картки
      expect(await shown()).toBe('tut-adv-probe');
      await expect(page.locator('#tut-count')).toHaveText('Навчання · 3 з 16');
      await expectPlaced(true);
      await page.locator('#btn-tut-ok').tap();
      expect(await shown()).toBeNull();
      for (let i = 0; i < MAX_TICKS_TO_MISSION && !(await page.locator('#ops button.mission').first().isVisible()); i++)
        await page.locator('#btn-tick').tap();
      // п41.3: посадка — порада 2 (підсвітка «Операцій», картка повз неї)
      expect(await shown()).toBe('tut-adv-landing');
      await expectPlaced(true);
      await page.locator('#btn-tut-ok').tap();
      await page.locator('#ops button.mission').first().tap();
      await page.locator('#btn-deploy').tap();
      await expect(page.locator('#bctx-turn')).toHaveText('хід 1 · загін');
      expect(await shown()).toBe('tut-select');
      await expect(page.locator('#tut-text')).toHaveText('Бій почався. Виберіть бійця — тап по ньому на полі або по картці загону.');
      await expectPlaced(true); // смуга загону не під карткою
      await page.locator('#bsquad .sq-card').first().tap();
      expect(await shown()).toBe('tut-zoom'); // на дотику — «Масштаб», далі «Хід»
      await expectPlaced(false);
      await page.locator('#btn-tut-ok').tap();
      expect(await shown()).toBe('tut-move');
      await expect(page.locator('#tut-text')).toHaveText('Тап по клітинці — шлях і ціна в AP; повторний тап — хід.');
      await page.locator('#btn-tut-skip').tap();
      expect(await shown()).toBeNull();
      expect(errors).toEqual([]);
    });
  });
}

// п24.5 (аудит PR #569): з мишею на 1366 × 768 — «Кузня» з'являється від вкладки чи прокрутки колонки (без руху часу)
// і не стає на кнопки часу в шапці; «Зонд» — без перекриття «Сенсорної сітки»; лічильник без «Масштабу»
test('п24.5: картки навчання з мишею — «Кузня» і «Зонд» на 1366 × 768', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await page.locator('#new-game-seed').fill(String(SEED));
  await page.locator('#btn-new-game-start').click();
  const card = page.locator('#tut-card');
  // п41.3 (ADR-0279): перша картка партії — порада Яреми 4
  await expect(card).toHaveAttribute('data-tut', 'tut-adv-lab');
  await expect(page.locator('#tut-count')).toHaveText('Навчання · 1 з 15');
  await page.locator('#btn-tut-ok').click();
  const overlaps = (a: string, b: string): Promise<boolean> =>
    page.evaluate(
      ([a, b]) => {
        const r = document.querySelector(a)!.getBoundingClientRect();
        const q = document.querySelector(b)!.getBoundingClientRect();
        return Math.min(r.right, q.right) > Math.max(r.left, q.left) && Math.min(r.bottom, q.bottom) > Math.max(r.top, q.top);
      },
      [a, b]
    );
  // п25.4 (ADR-0210): «Кузня» — картка на картині бази
  await page.locator('#geo-view-base').click();
  await page.locator('#bv-place-1').click();
  await expect(card).toHaveAttribute('data-tut', 'tut-forge');
  await expect(card).toBeVisible();
  await expect(page.locator('#clock')).toHaveText('Д1 00:00'); // час не рухали
  await expect(page.locator('#tut-text')).toHaveText('«Кузня» виготовляє предмети й зброю, відкриті протоколами; видача — перед вильотом.');
  for (const b of ['#btn-tick', '#btn-event', '#btn-day', '#btn-menu']) expect(await overlaps('#tut-card', b)).toBe(false);
  await page.locator('#btn-tut-ok').click();
  await expect(card).toBeHidden();
  await page.locator('#bv-close').click();
  await page.locator('#geo-view-city').click();
  for (let i = 0; i < MAX_TICKS_TO_MISSION && !(await card.isVisible()); i++) await page.locator('#btn-tick').click();
  await expect(card).toHaveAttribute('data-tut', 'tut-geo');
  await expect(page.locator('#tut-count')).toHaveText('Навчання · 3 з 15'); // п41.3: «Порада», «Кузня» і «Зонд»
  expect(await overlaps('#tut-card', '.tut-hl')).toBe(false);
  // п28.2: на 1024 × 768 «Операції» під мапою — картка «Зонд» у правому куті над правою колонкою: ні «Операцій», ні
  // кнопок часу, ні «Місто · База» не накриває
  await page.setViewportSize({ width: 1024, height: 768 });
  for (const b of ['#btn-tick', '#btn-event', '#btn-day', '#btn-menu', '#geo-view', '.tut-hl'])
    expect(await overlaps('#tut-card', b), '1024 × 768: ' + b).toBe(false);
  await page.setViewportSize({ width: 1366, height: 768 });
  // вікно поверх — картку сховано, закрили — знову
  await page.locator('#btn-menu').click();
  await expect(card).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(card).toBeVisible();
  expect(errors).toEqual([]);
});

// п25.3 (ADR-0209; рішення власника Т.257): картина бази мишею на 1366 × 768 — «Місто · База» на панелі мапи, картка
// вільного місця, будівництво за кредити (ціна — та сама, що списує ядро), риштування з часом, «До події» стає на
// готовому приміщенні (і не раніше доби будівництва, якщо інших подій немає), «Котельня» на місці; вибір «База» —
// у localStorage поза сейвом.
test('п25.3: картина бази мишею — «Місто · База», будівництво, «До події» на готовому приміщенні', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await page.locator('#new-game-seed').fill(String(SEED));
  await page.locator('#btn-new-game-start').click();
  await page.evaluate(() => document.getElementById('tut-card')?.classList.add('hidden'));
  const geoBox = await page.locator('#geo').boundingBox();
  await expect(page.locator('#base-view')).toBeHidden();
  await page.locator('#geo-view-base').click();
  await expect(page.locator('#geo')).toBeHidden();
  await expect(page.locator('#base-view')).toBeVisible();
  // картина — на місці мапи: та сама ширина, висота ±8 px (тло 1376 × 768 проти мапи 768 × 432)
  const picBox = (await page.locator('#base-view .bv-scroll').boundingBox())!;
  expect(Math.abs(picBox.width - geoBox!.width), 'ширина картини бази проти мапи').toBeLessThanOrEqual(1);
  expect(Math.abs(picBox.height - geoBox!.height), 'висота картини бази проти мапи').toBeLessThanOrEqual(8);
  await expect(page.locator('#base-view .bv-place')).toHaveCount(12);
  await expect(page.locator('#bv-place-0')).toHaveAttribute('aria-label', 'Місце 1: Лабораторія I');
  // будівництво — не на межі доби (аудит PR #576: о Д2 00:00 є своя зупинка — інцидент району; гейт проходив і без
  // зупинки «built»): спершу «До події» до першої події, далі будувати і чекати рівно доби від того часу
  await page.locator('#btn-event').click();
  const startClock = (await page.locator('#clock').textContent())!;
  expect(startClock, 'перша подія — ще першої доби, не на межі').toMatch(/^Д1 (0[1-9]|1\d|2[0-3]):\d\d$/);
  const money = Number(await page.locator('#money').textContent());
  await page.locator('#bv-place-6').click();
  // Т.645 (рішення власника «А»): картка будь-якого місця з мишею — поверх картини на всю ширину, як «Лабораторія»;
  // перемикач «Місто · База» схований, поки вона відкрита
  const cardBox = (await page.locator('#bv-card').boundingBox())!;
  expect(Math.abs(cardBox.width - (picBox.width - 16)), 'Т.645: картка вільного місця — на всю ширину картини').toBeLessThanOrEqual(1);
  await expect(page.locator('#geo-view')).toBeHidden();
  const tile = page.locator('#bv-build-boiler');
  const price = Number(/— (\d+) кр\./.exec((await tile.locator('.bv-btn-t').textContent()) ?? '')![1]);
  await tile.click();
  await expect(page.locator('#money')).toHaveText(String(money - price));
  await expect(page.locator('#bv-place-6')).toHaveAttribute('aria-label', 'Місце 7: Будується: Котельня I · 24 год');
  await expect(page.locator('#bv-card')).toContainText('Готове через 24 год');
  // «До події» до готовності: стає на подіях (зонд тощо) — тиснути, поки приміщення не готове
  for (let i = 0; i < 12 && (await page.locator('#bv-place-6').getAttribute('aria-label'))!.includes('Будується'); i++)
    await page.locator('#btn-event').click();
  // «До події» зупинилась саме на готовому приміщенні: годинник — рівно доба від початку, а не наступна подія
  await expect(page.locator('#bv-place-6')).toHaveAttribute('aria-label', 'Місце 7: Котельня I');
  await expect(page.locator('#log li').first()).toHaveText('⚑ Приміщення готове: «Котельня» I ✓');
  await expect(page.locator('#clock')).toHaveText(startClock.replace('Д1', 'Д2')); // рівно доба від початку будівництва
  expect(await page.evaluate(() => localStorage.getItem('rubezh.settings.geo-view'))).toBe('base'); // поза сейвом
  // Т.645: і картка готової «Котельні» — на всю ширину; «✕» повертає картину й перемикач
  expect((await page.locator('#bv-card').boundingBox())!.width).toBeCloseTo(cardBox.width, 0);
  await page.locator('#bv-close').click();
  await expect(page.locator('#geo-view')).toBeVisible();
  await page.locator('#geo-view-city').click();
  await expect(page.locator('#geo')).toBeVisible();
  expect(errors).toEqual([]);
});

// п25.4 (ADR-0210; аудит PR #577): картки в наповненому стані — чотири техноманти (один розгорнутий), чотири протоколи
// в роботі, дві «Алхімічні» (дві черги варіння), черга «Кузні» і склад; сейв правиться між «Зберегти» і «Завантажити».
// Без прокрутки в картці, у межах сцени (десктоп) чи на місці картини (iPad в альбомі — грубий вказівник), смуга
// протоколу в роботі має висоту.
for (const win of [
  { width: 1366, height: 768, touch: false },
  { width: 1024, height: 768, touch: false },
  { width: 1194, height: 834, touch: true },
  { width: 1280, height: 600, touch: false }, // п27.7 (ADR-0226, 245 (а)): на `main` — до 19 px прокрутки
  { width: 1366, height: 657, touch: false }, // п44.2 (аудит PR #822): ноутбук 1366 × 768 у браузері — картинки рецептів 21 px
  { width: 1440, height: 760, touch: false },
]) {
  test.describe(`п25.4: картки в наповненому стані — ${win.width} × ${win.height}`, () => {
    test.use({ hasTouch: win.touch, viewport: { width: win.width, height: win.height } });
    test(`п25.4: «Лабораторія», «Кузня», «Алхімічна» без прокрутки — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off')); // навчання — не тут
      await page.goto('./');
      const helpClose = page.locator('#btn-help-close');
      if (await helpClose.isVisible()) await helpClose.click();
      await page.locator('#btn-start-new').click();
      await page.locator('#btn-new-game-start').click();
      await page.evaluate(() => {
        (document.getElementById('btn-menu') as HTMLButtonElement).click();
        (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
        (document.getElementById('btn-save-1') as HTMLButtonElement).click();
        const raw = JSON.parse(localStorage.getItem('rubezh.save.1')!);
        const s = raw.state;
        s.econ.money = 5000;
        const r = s.research;
        r.scientists = [
          { id: 'в1', name: 'Зінаїда', spec: 'researcher', done: 5 },
          { id: 'в2', name: 'Остап', spec: 'alchemist', done: 5 },
          { id: 'в3', name: 'Мирослава', spec: 'mechanic', done: 2 },
          { id: 'в4', name: 'Богдан', spec: 'researcher', done: 0 },
        ];
        r.hired = 4;
        r.completed = ['lab-extension', 'medkit', 'armor'];
        r.slots = 4;
        r.active = [
          { id: 'optics', invested: 7 },
          { id: 'grenade', invested: 10 },
          { id: 'shotgun', invested: 3 },
          { id: 'tac-net-1', invested: 1 },
        ];
        r.trophies = { demon: 9, hound: 4, golem: 2, eye: 2, champion: 1 };
        s.base.places[0] = { kind: 'lab', level: 2 };
        s.base.places[2] = { kind: 'alchemy', level: 2 };
        s.base.places[3] = { kind: 'alchemy', level: 1 };
        s.workshop.brew = [
          { id: 'stim', ticksLeft: 5, count: 2 },
          { id: 'shield', ticksLeft: 9, count: 2 },
          { id: 'stim', ticksLeft: 12, count: 2 },
        ];
        s.workshop.queue = [
          { id: 'medkit', ticksLeft: 4 },
          { id: 'armor', ticksLeft: 18 },
        ];
        s.workshop.store.medkit = 2;
        s.workshop.store.stim = 3;
        localStorage.setItem('rubezh.save.1', JSON.stringify(raw));
        (document.getElementById('btn-load-1') as HTMLButtonElement).click();
        document.getElementById('btn-save-close')?.click();
      });
      await expect(page.locator('#save-dialog')).toBeHidden();
      await page.locator('#geo-view-base').click();
      for (const [place, room] of [
        [0, 'lab'],
        [1, 'forge'],
        [2, 'alchemy'],
      ] as const) {
        await page.locator('#bv-place-' + place).click();
        await expect(page.locator('#bv-card')).toHaveAttribute('data-room', room);
        if (room === 'lab') {
          await page.locator('#rc-sci-в2').click();
          await expect(page.locator('#sci-spec-в2')).toBeVisible();
          await expect(page.locator('#bv-card .rc-run')).toHaveCount(4);
          const bar = (await page.locator('#bv-card .rc-run .sci-bar i').first().boundingBox())!; // заливка, а не рамка
          expect(bar.height, 'смуга протоколу в роботі не малюється').toBeGreaterThanOrEqual(3);
          // аудит PR #596: щільна картка низького вікна не додає бюстам штату відступів (рамка вибраного — коло, не еліпс)
          const pads = await page
            .locator('#bv-card .rc-bust')
            .evaluateAll((bs) => bs.map((x) => getComputedStyle(x).paddingTop + ' ' + getComputedStyle(x).paddingBottom));
          for (const p of pads) expect(p, 'відступи бюста штату').toBe('0px 0px');
          // п27.7 (ADR-0226, 245 (г)): кнопки найму з іконкою ADR-0117 — в один ряд
          const tops = await page
            .locator('#bv-card .rc-hire button')
            .evaluateAll((bs) => bs.map((x) => Math.round(x.getBoundingClientRect().top)));
          expect(tops, 'кнопки найму з іконкою — в один ряд').toHaveLength(3);
          expect(new Set(tops).size, 'кнопки найму з іконкою — в один ряд').toBe(1);
        }
        if (room === 'alchemy') await expect(page.locator('#brew-line-1')).toContainText('Щит ×2');
        const m = await page.evaluate(() => {
          const c = document.getElementById('bv-card')!;
          return {
            static: getComputedStyle(c).position === 'static',
            bottom: c.getBoundingClientRect().bottom - document.getElementById('geo-stage')!.getBoundingClientRect().bottom,
          };
        });
        // #1325: картка static на iPad в альбомі — гортає колонка чи сторінка
        expect(await cardScroll(page), `${win.width} × ${win.height}, ${room}: прокрутка в наповненій картці`).toBeLessThanOrEqual(1);
        if (!m.static) expect(m.bottom, `${win.width} × ${win.height}, ${room}: картка нижче за сцену`).toBeLessThanOrEqual(0.5);
        if (room === 'forge') {
          // п81.2 (#1298, ADR-0365, таблиця 5): кожна вкладка з кожною обраною плиткою, зокрема «Перехоплювач»
          const ids = (sel: string): Promise<string[]> => page.locator(`#bv-card ${sel}`).evaluateAll((es) => es.map((e) => e.id));
          const click = (id: string): Promise<void> => page.evaluate((x) => document.getElementById(x)!.click(), id);
          const over: Record<string, number> = {};
          for (const tab of await ids('.rc-ftabs > button')) {
            await click(tab);
            for (const tile of await ids('.rc-tile')) {
              await click(tile);
              over[tile] = await cardScroll(page); // #1325: і колонка та сторінка під static-карткою
            }
          }
          expect(Object.keys(over)).toContain('rc-itm-interceptor');
          expect(Object.keys(over).length, 'плиток усіх вкладок').toBeGreaterThan(20);
          expect(
            Math.max(...Object.values(over)),
            `${win.width} × ${win.height}: прокрутка «Кузні» ${JSON.stringify(over)}`
          ).toBeLessThanOrEqual(1);
        }
        await page.locator('#bv-close').click();
      }
      expect(errors).toEqual([]);
    });
  });
}

// п27.7 (ADR-0226, 246 (в)): смуга загону штурму з дев'ятьма картками — 5 бійців (протоколи «Тактична мережа I / II») і 4 турелі
// («Ключ брами» і два пости) — у сейві сценарію «Штурм бази», правленому між «Зберегти» і «Завантажити». Телефон у портреті:
// два ряди (на `main` — три з обрізаними позивними), позивні не обрізано; в альбомі — бійці по двоє, турелі в прогалинах,
// чотири ряди у межах вікна (на `main` — дев'ять, за вікном); ціль
// дотику картки — не менша за 44 px (ADR-0201).
for (const win of [
  { width: 440, height: 956, rows: 2 },
  { width: 956, height: 440, rows: 4, full: true },
  { width: 844, height: 390, rows: 4, full: true }, // аудит PR #596: бійці на весь ряд — шість рядів, нижче вікна на 16 px
  // #1180: поле й плитки у вікні й без прокрутки, а картки — ні (низ 527 px): на старті бою сторінка прокручується до панелі
  { width: 640, height: 480, rows: 7, full: true },
  // #1184 (Т.703, ADR-0346): у звичайному вигляді картки тут за низом вікна — бій на весь екран одразу
  { width: 568, height: 320, rows: null, full: true },
  { width: 640, height: 360, rows: null, full: true },
  // п81.3 (ADR-0365 п. 12): малий портрет відкриває бій на весь екран; картки до 390 px завширшки — у два ряди
  { width: 320, height: 568, rows: null, full: true, fullRows: 2 },
  { width: 375, height: 667, rows: null, full: true, fullRows: 2 },
  // #645: низьке вікно з мишею — у стовпчику сітки бою п'ять бійців на весь ряд і ряд компактних турелей; поле й картки у вікні
  { width: 1280, height: 600, rows: 6, mouse: true },
] as { width: number; height: number; rows: number | null; full?: true; fullRows?: number; mouse?: true }[]) {
  test.describe(`п27.7: смуга штурму з 9 картками — ${win.width} × ${win.height}`, () => {
    test.use({ hasTouch: win.mouse !== true, isMobile: win.mouse !== true, viewport: { width: win.width, height: win.height } });
    test(`п27.7: 5 бійців і 4 турелі в смузі штурму — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      const press = (sel: string): Promise<void> => (win.mouse === true ? page.locator(sel).click() : page.locator(sel).tap());
      await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off'));
      await page.goto('./');
      const helpClose = page.locator('#btn-help-close');
      if (await helpClose.isVisible()) await press('#btn-help-close');
      await press('#btn-start-scenarios');
      await press('.scenario-item[data-scenario="assault"]');
      await expect(page.locator('#geo-panel')).toBeVisible();
      await page.evaluate(() => {
        (document.getElementById('btn-menu') as HTMLButtonElement).click();
        (document.getElementById('btn-menu-save') as HTMLButtonElement).click();
        (document.getElementById('btn-save-1') as HTMLButtonElement).click();
        const raw = JSON.parse(localStorage.getItem('rubezh.save.1')!);
        const s = raw.state;
        const s0 = s.roster.soldiers[0];
        ['Кремінь', 'Сокира', 'Тиша', 'Буревій'].forEach((n, i) => {
          const id = 's' + (90 + i);
          s.roster.soldiers.push({ ...s0, id, name: n });
          s.roster.careers[id] = { ...s.roster.careers[s0.id], callsign: n };
        });
        s.research.completed.push('tac-net-1', 'tac-net-2', 'gate-key');
        s.base.places[4] = { kind: 'post', level: 2 };
        s.base.places[8] = { kind: 'post', level: 1 };
        localStorage.setItem('rubezh.save.1', JSON.stringify(raw));
        (document.getElementById('btn-load-1') as HTMLButtonElement).click();
        document.getElementById('btn-save-close')?.click();
      });
      await expect(page.locator('#save-dialog')).toBeHidden();
      await press('#btn-tick'); // віха сценарію: штурм починається з першим рухом часу
      await expect(page.locator('#battle-panel')).toBeVisible();
      const cards = page.locator('#bsquad .sq-card');
      await expect(cards).toHaveCount(9);
      await expect(page.locator('#bsquad .sq-card.sq-turret')).toHaveCount(4);
      // п31.3 (ADR-0261 п. 3; EARS 3): на компактних картках турелей видно номер турелі
      const expectNums = async (): Promise<void> => {
        const nums = page.locator('#bsquad .sq-turret .sq-tnum');
        for (let i = 0; i < 4; i++) await expect(nums.nth(i)).toBeVisible();
        expect(await nums.allTextContents()).toEqual(['1', '2', '3', '4']);
      };
      expect(await page.evaluate(() => document.body.classList.contains('battle-full')), 'бій на весь екран').toBe(win.full === true);
      if (win.full === true) {
        // Т.703 (ADR-0346, EARS 3): картки, плитки й кнопки — у вікні, не накриті, ≥ 44 px, загін — одним рядом (малий портрет — двома)
        const measure = () =>
          page.evaluate(() => {
            const all = [...document.querySelectorAll<HTMLElement>('#bsquad .sq-card, #btoolbar button, #bctx > *, #bfit')].filter((e) =>
              e.checkVisibility()
            );
            const box = (e: Element): DOMRect => e.getBoundingClientRect();
            const over = all.flatMap((a, i) =>
              all.slice(i + 1).flatMap((b) => {
                const [p, q] = [box(a), box(b)];
                const [w, h] = [
                  Math.min(p.right, q.right) - Math.max(p.left, q.left),
                  Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top),
                ];
                return w > 1 && h > 1 ? [`${a.id || a.dataset.unit} × ${b.id || b.dataset.unit}`] : [];
              })
            );
            const bad = all.filter((e) => {
              const r = e.getBoundingClientRect();
              const inside = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
              // вимкнена плитка телефона дотику не ловить — його ловить смуга дій під нею
              const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return (
                !inside ||
                (e.tagName === 'BUTTON' && Math.min(r.width, r.height) < 44) ||
                !(e.contains(top) || (e.matches(':disabled') && top?.id === 'btoolbar'))
              );
            });
            const cards = [...document.querySelectorAll('#bsquad .sq-card')].map((c) => Math.round(c.getBoundingClientRect().top));
            return { n: all.length, bad: bad.map((e) => e.id || e.dataset.unit), over, rows: new Set(cards).size };
          });
        const f = await measure();
        expect(f.n, 'карток, плиток і кнопок на весь екран').toBeGreaterThanOrEqual(9 + 10 + 3);
        expect(f.bad, 'за вікном, накриті чи менші за 44 px').toEqual([]);
        expect(f.over, 'накладаються').toEqual([]);
        expect(f.rows, 'рядів карток на весь екран').toBe(win.fullRows ?? 1);
        await expectNums();
        if (win.width === 568) {
          // решта вікон #1184 — та сама битва, розмір вікна міняється; 740 × 360 — і в хід демонів (плашка ходу довша)
          const fits = async (width: number, height: number): Promise<void> => {
            await page.setViewportSize({ width, height });
            await page.waitForTimeout(150);
            const { bad, over, rows } = await measure();
            expect({ bad, over, rows }, `${width} × ${height}`).toEqual({ bad: [], over: [], rows: 1 });
          };
          for (const [w, h] of [
            [560, 400],
            [600, 400],
            [640, 400],
            [667, 400],
            [700, 412],
            [600, 430],
            [640, 430],
            [740, 360],
          ] as const)
            await fits(w, h);
          await press('#btn-end');
          await expect(page.locator('#bturn')).toBeVisible();
          await fits(740, 360);
        }
        await press('#btn-bfull');
        await expect(page.locator('body')).not.toHaveClass(/battle-full/);
        // шлях назад — у полі зору без прокрутки
        await expect(page.locator('#btn-bfull')).toBeInViewport({ ratio: 1 });
      }
      if (win.rows === null) return expect(errors).toEqual([]);
      const m = await page.evaluate(() => {
        const sq = document.getElementById('bsquad')!;
        const boxes = [...sq.querySelectorAll<HTMLElement>('.sq-card')].map((c) => c.getBoundingClientRect());
        const names = [...sq.querySelectorAll<HTMLElement>('.sq-card:not(.sq-turret) .sq-name')];
        return {
          rows: new Set(boxes.map((b) => Math.round(b.top))).size,
          minW: Math.min(...boxes.map((b) => b.width)),
          minH: Math.min(...boxes.map((b) => b.height)),
          clipped: names.filter((n) => n.scrollWidth > n.clientWidth + 1).length,
          over: sq.scrollWidth - sq.clientWidth,
          bottom: Math.max(...boxes.map((b) => b.bottom)),
          field: document.getElementById('battle')!.getBoundingClientRect().bottom,
          docOver: document.documentElement.scrollHeight - innerHeight,
        };
      });
      await expectNums();
      expect(m.rows, 'рядів карток у смузі штурму').toBe(win.rows);
      expect(m.minW, 'ціль дотику картки — ширина').toBeGreaterThanOrEqual(44);
      expect(m.minH, 'ціль дотику картки — висота').toBeGreaterThanOrEqual(44);
      // стовпчик 200 px поруч із журналом (Т.32) обрізає довгі позивні й без турелей — як на `main`, поза #645
      if (win.mouse !== true) expect(m.clipped, 'обрізані позивні').toBe(0);
      expect(m.over, 'прокрутка смуги вбік').toBeLessThanOrEqual(0);
      if (win.width > win.height) expect(m.bottom, 'стовпчик карток у межах вікна').toBeLessThanOrEqual(win.height);
      // #645: низ поля — у вікні або досяжний прокруткою сторінки
      if (win.mouse === true) expect(m.field, 'низ поля').toBeLessThanOrEqual(win.height + Math.max(0, m.docOver));
      expect(errors).toEqual([]);
    });
  });
}

// Т.261 (кандидат 246 (г); ADR-0211, ADR-0212): рамки зони загону в штурмі бази — клітинки загону з плану бази
// (`homeZone` = перші n клітинок BASE_SQUAD_ZONE за числом бійців, турелі не рахуються), а не типова зона висадки
// `squadZone`. Рамка — пунктир rgba(110,168,255,0.5) по краю клітинки (src/ui/battle.ts): на лівому краї (x·48 + 2,
// рядки 2–45) синій канал вищий за червоний на ≥ 35 і на ≥ 20 більше, ніж у підлозі за 3 px праворуч (п27.7, ADR-0226: підлога
// коридорів штурму `base-floor` з нічним синім відтінком сама дає до ≈ 45, пунктир на півпікселі — +30…35 до неї; до п27.7 — лише
// ≥ 35) приблизно в половині рядків; у плитках мапи бази — ≈ 20, бійці
// стоять на рамках, тож поріг — 12 рядків із 44. Ознака розрізняє рамку лише на підлозі коридору (без рамки — 0 рядків):
// стіни мапи бази дають 13–20 «синіх» рядків — тому порівнюються лише клітинки підлоги (зона загону бази і клітинки
// типової зони висадки, які на мапі бази — підлога чи скеля без синяви, аудит PR #580). Пікселі канви від шрифту не залежать.
test('Т.261: штурм бази — рамки зони загону з плану бази (сценарій «Штурм бази»)', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-scenarios').click();
  await page.locator('.scenario-item[data-scenario="assault"]').click();
  await expect(page.locator('#geo-panel')).toBeVisible();
  await page.locator('#btn-tick').click(); // віха сценарію: штурм починається з першим рухом часу
  await expect(page.locator('#battle-panel')).toBeVisible();
  const ids = await page.locator('#bsquad .sq-card').evaluateAll((cs) => cs.map((c) => (c as HTMLElement).dataset.unit ?? ''));
  const n = ids.filter((id) => !/^t\d+$/.test(id)).length; // турелі — t1, t2… (makeTurret)
  expect(n, 'бійці в смузі загону штурму').toBeGreaterThan(0);
  expect(n, 'бійців не більше за зону загону бази').toBeLessThanOrEqual(BASE_SQUAD_ZONE.length);
  const key = (c: Vec2): string => c.x + ',' + c.y;
  const home = BASE_SQUAD_ZONE.slice(0, n);
  const spare = BASE_SQUAD_ZONE.slice(n);
  const spawn = squadZone(n).filter((c) => !BASE_SQUAD_ZONE.some((h) => key(h) === key(c)));
  expect(spawn.length, 'типова зона висадки поза зоною загону бази').toBeGreaterThan(0);
  const frameRows = (cells: Vec2[]): Promise<number[]> =>
    page.evaluate((cs) => {
      const cx = (document.getElementById('battle') as HTMLCanvasElement).getContext('2d')!;
      return cs.map((c) => {
        const d = cx.getImageData(c.x * 48 + 2, c.y * 48 + 2, 1, 44).data;
        const n = cx.getImageData(c.x * 48 + 5, c.y * 48 + 2, 1, 44).data; // підлога поруч, без рамки
        let rows = 0;
        for (let i = 0; i < 44; i++) {
          const blue = d[i * 4 + 2]! - d[i * 4]!;
          if (blue >= 35 && blue - (n[i * 4 + 2]! - n[i * 4]!) >= 20) rows++;
        }
        return rows;
      });
    }, cells);
  await expect
    .poll(async () => Math.min(...(await frameRows(home))), { message: 'рамки під бійцями штурму ' + JSON.stringify(home) })
    .toBeGreaterThanOrEqual(12);
  const spareRows = spare.length > 0 ? await frameRows(spare) : [];
  expect(Math.max(0, ...spareRows), 'рамки зони бази понад число бійців ' + JSON.stringify(spare)).toBeLessThanOrEqual(3);
  const spawnRows = await frameRows(spawn);
  expect(Math.max(...spawnRows), 'рамки типової зони висадки в штурмі ' + JSON.stringify(spawn)).toBeLessThanOrEqual(3);
  // «Авто» у штурмі (ADR-0212, рішення власника «Тримати позицію в дозорі»): без видимого ворога бійці першого ходу
  // лишаються на місці, а не йдуть до шахти ліфта — коли починається хід демонів, під кожною клітинкою зони загону —
  // кільце кольору одного з бійців (Т.129: відстань у RGB < 90 на лівому чи правому краї еліпса). Сам дозор (а не
  // «стояти без дозору») тримає модульний тест src/core/ai-bot.test.ts — тут лише позиція (аудит PR #580)
  const colors = ids.filter((id) => !/^t\d+$/.test(id)).map((id) => fighterLook(id).color);
  const ringDist = (): Promise<number[]> =>
    page.evaluate(
      ({ cells, hexes, dy, rx }) => {
        const cx = (document.getElementById('battle') as HTMLCanvasElement).getContext('2d')!;
        const rgb = hexes.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
        return cells.map((c) =>
          Math.min(
            ...[-rx, rx].flatMap((dx) => {
              const d = cx.getImageData(c.x * 48 + 24 + dx, c.y * 48 + 24 + dy, 1, 1).data;
              return rgb.map((k) => Math.round(Math.hypot(d[0]! - k[0]!, d[1]! - k[1]!, d[2]! - k[2]!)));
            })
          )
        );
      },
      { cells: home, hexes: colors, dy: RING_DY, rx: RING_RX }
    );
  await expect.poll(async () => Math.max(...(await ringDist())), { message: 'кільця бійців у зоні загону до «Авто»' }).toBeLessThan(90);
  await page.locator('#btn-auto-battle').click();
  await expect(page.locator('#bturn')).toHaveText('ХІД ДЕМОНІВ РОЗРИВУ…Демони діють. Зачекайте.', { timeout: AUTO_BATTLE_TIMEOUT_MS });
  expect(Math.max(...(await ringDist())), '«Авто»: бійці першого ходу лишились у зоні загону ' + JSON.stringify(home)).toBeLessThan(90);
  await page.locator('#btn-auto-battle').click(); // «Стоп»
  expect(errors).toEqual([]);
});

// п27.3 (ADR-0222; EARS 4 ADR-0220): сюжетна картка — у межах вікна без прокрутки, цілі дотику ≥ 44 px, на шести вікнах
// гейтів дотику і на десктопі 1366 × 768 мишею: картка старту Куратора і найдовша картка з вибором (інцидент Шпилів)
// п35.2 (Т.359, рішення власника «А1 ліворуч · схвалюю»): ще телефони 568 × 320 і 320 × 568 і картка віхи «доктрина» з трьома
// варіантами — сцена віхи над портретом, а у вікні до 500 px заввишки ліворуч від імені й тексту, кнопки — під ними
for (const win of [
  ...TOUCH_WINDOWS,
  { name: 'телефон 568 × 320', width: 568, height: 320, isMobile: true },
  { name: 'телефон 320 × 568', width: 320, height: 568, isMobile: true },
  { name: 'десктоп 1366 × 768', width: 1366, height: 768, isMobile: false, mouse: true },
]) {
  test.describe(`п27.3: сюжетна картка — ${win.name}`, () => {
    const touch = !('mouse' in win);
    test.use({ hasTouch: touch, isMobile: win.isMobile, viewport: { width: win.width, height: win.height } });

    test(`п27.3: старт і вибір у межах вікна — ${win.width} × ${win.height}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript(() => localStorage.removeItem('rubezh.settings.story'));
      await page.goto('./');
      const helpClose = page.locator('#btn-help-close');
      if (await helpClose.isVisible()) await helpClose.click();
      await page.locator('#btn-start-new').click();
      await page.locator('#new-game-more').evaluate((d) => ((d as HTMLDetailsElement).open = true));
      await page.locator('#new-game-seed').fill(String(SEED));
      await page.locator('#btn-new-game-start').click();
      const card = page.locator('#story-card');
      const fits = async (state: string): Promise<void> => {
        await expect(card).toBeVisible();
        const g = await page.evaluate(() => {
          const o = document.getElementById('story-card')!;
          const b = o.querySelector('.story-box')!.getBoundingClientRect();
          return { box: [b.left, b.top, b.right, b.bottom], scroll: o.scrollHeight - o.clientHeight };
        });
        expect(g.box[0], state).toBeGreaterThanOrEqual(0);
        expect(g.box[1], state).toBeGreaterThanOrEqual(0);
        expect(g.box[2], state).toBeLessThanOrEqual(win.width);
        expect(g.box[3], state).toBeLessThanOrEqual(win.height);
        expect(g.scroll, state + ': прокрутка вікна картки').toBeLessThanOrEqual(0);
        if (touch) expect((await touchAudit(page, '#story-card')).small, state + ': цілі дотику менші за 44 × 44').toEqual([]);
      };
      // п35.2: сцена віхи — завантажена, 16:9; до 500 px заввишки — ліворуч від тексту, кнопки під сценою й текстом
      const scene = async (state: string): Promise<void> => {
        const img = page.locator('#story-card .story-scene img');
        await expect(img, state + ': сцена віхи').toBeVisible();
        await expect.poll(() => img.evaluate((i) => (i as HTMLImageElement).naturalWidth), { message: state + ': файл сцени' }).toBe(688);
        const g = await page.evaluate(() => {
          const r = (q: string): DOMRect => document.querySelector('#story-card ' + q)!.getBoundingClientRect();
          return { img: r('.story-scene'), text: r('#story-text'), head: r('.story-head'), act: r('.story-actions') };
        });
        expect(g.img.width / g.img.height, state + ': 16:9').toBeCloseTo(16 / 9, 1);
        if (win.height <= 500) {
          expect(g.img.right, state + ': сцена ліворуч від тексту').toBeLessThanOrEqual(g.text.left);
          expect(g.img.right, state + ': сцена ліворуч від імені').toBeLessThanOrEqual(g.head.left);
          expect(g.act.top, state + ': кнопки під сценою').toBeGreaterThanOrEqual(g.img.bottom);
        } else {
          expect(g.img.bottom, state + ': сцена над портретом').toBeLessThanOrEqual(g.head.top);
        }
      };
      await expect(page.locator('#story-title')).toHaveText('Ярема');
      await fits('старт');
      await scene('старт');
      // п72.2 (ADR-0339 EARS 1–2): картина рухається; вимкнена «Анімація» зупиняє її одразу, увімкнена — поновлює
      const motion = (): Promise<number> =>
        page.evaluate(() => document.querySelector('#story-card .lv')!.getAnimations({ subtree: true }).length);
      const toggleAnim = (): Promise<void> => page.evaluate(() => document.getElementById('settings-ambient')!.click());
      expect(await motion(), 'картина старту рухається').toBeGreaterThan(1);
      await toggleAnim();
      expect(await motion(), '«Анімацію» вимкнено — картина стоїть').toBe(0);
      await expect(page.locator('#story-card .lv i').first(), '«Анімацію» вимкнено — без світла й погоди').toBeHidden();
      await toggleAnim();
      expect(await motion(), '«Анімацію» увімкнено — рух є').toBeGreaterThan(1);
      await page.locator('#story-card .story-pick').click(); // «Далі»
      await expect(card).toBeHidden();
      await openSave(page);
      await page.locator('#btn-save-1').click();
      await page.evaluate(() => {
        const d = JSON.parse(localStorage.getItem('rubezh.save.1')!) as { state: { story: { seen: string[]; queue: object[] } } };
        d.state.story.seen.push('incident-north');
        d.state.story.queue = [{ card: 'incident-north', choice: true }];
        localStorage.setItem('rubezh.save.1', JSON.stringify(d));
      });
      await page.locator('#btn-load-1').click();
      if (await page.locator('#save-dialog').isVisible()) await page.locator('#btn-save-close').click();
      await expect(page.locator('#story-title')).toHaveText('Радниця Ілона');
      await expect(page.locator('#story-card .story-pick')).toHaveText([
        'Допомогти Шпилям: −100 кр, +10 довіри',
        'Взяти внесок Шпилів: +100 кр, −10 довіри',
      ]);
      await fits('інцидент з вибором');
      await expect(page.locator('#story-card .story-scene'), 'картка району — без сцени').toHaveCount(0);
      await page.locator('#story-card .story-pick').first().click();
      await expect(card).toBeHidden();
      // п35.2: віха з трьома варіантами — найвища картка зі сценою
      await openSave(page);
      await page.locator('#btn-save-1').click();
      await page.evaluate(() => {
        const d = JSON.parse(localStorage.getItem('rubezh.save.1')!) as { state: { story: { seen: string[]; queue: object[] } } };
        d.state.story.seen.push('doctrine');
        d.state.story.queue = [{ card: 'doctrine', choice: true }];
        localStorage.setItem('rubezh.save.1', JSON.stringify(d));
      });
      await page.locator('#btn-load-1').click();
      if (await page.locator('#save-dialog').isVisible()) await page.locator('#btn-save-close').click();
      await expect(page.locator('#story-card .story-pick')).toHaveCount(3);
      await fits('доктрина');
      await scene('доктрина');
      expect(errors).toEqual([]);
    });
  });
}

// п28.4 (ADR-0231, EARS 7 Фази 28): теми кольору — «Налаштування» → «Тема»: перефарбування одразу (змінні палітри, рамка
// панелей теми, значки), вибір переживає перезавантаження (data-theme ще до модуля — скрипт у <head>), «Неон + латунь» —
// кольори main (чип шапки — той самий гейт, що й «Сміливіше» вище). Кнопки теми — у межах вікна на телефоні 440 × 956.
test('п28.4: теми кольору — перемикач у «Налаштуваннях», вибір між запусками, чинна — як на main', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => localStorage.setItem('rubezh.settings.tutorial', 'off'));
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  const look = () =>
    page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
      frame: document.body.style.getPropertyValue('--panel-frame-url'),
    }));
  expect((await look()).theme, 'без вибору — чинна тема').toBe('neon');
  await expect.poll(async () => (await look()).frame, 'рамка чинної теми').not.toBe('');
  const neonFrame = (await look()).frame;
  await page.locator('#btn-start-settings').click();
  await expect(page.locator('#settings-theme-neon')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#settings-theme-dawn').click();
  await expect(page.locator('#settings-theme-dawn')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#settings-dialog'), 'вікно лишається відкритим').toBeVisible();
  await expect.poll(async () => (await look()).frame, 'рамка панелей «Світанку»').toContain('panel-frame-dawn');
  expect(await look()).toMatchObject({ theme: 'dawn', accent: '209 179 253' });
  await page.locator('#settings-close').click();
  // перезавантаження: тема — з налаштувань ще до модуля гри (скрипт у <head>): data-theme знято в мить, коли парсер
  // вставляє <body>, — модуль виконується лише після розбору сторінки (аудит PR #605)
  await page.addInitScript(() => {
    const w = window as unknown as { __themeAtBody?: string };
    new MutationObserver((_, o) => {
      if (!document.body) return;
      w.__themeAtBody = document.documentElement.dataset.theme ?? '';
      o.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  expect(await page.evaluate(() => (window as unknown as { __themeAtBody?: string }).__themeAtBody), 'тема до модуля').toBe('dawn');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dawn');
  await expect.poll(async () => (await look()).frame, 'рамка «Світанку» після перезавантаження').toContain('panel-frame-dawn');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-new').click();
  await page.locator('#btn-new-game-start').click();
  const chip = () => page.evaluate(() => getComputedStyle(document.querySelector('#topbar .chip')!).boxShadow);
  expect(await chip(), 'чип шапки — акцент «Світанку»').toContain('rgb(209, 179, 253) 3px 0px 0px 0px inset');
  // п42.3 (ADR-0281, Р-А): смуга довіри — у картці району, що відкривається тапом по району на мапі («Порт», лівий верхній кут)
  await page.locator('#geo').click({ position: { x: 40, y: 40 } });
  const bar = page.locator('#region-card .rg-bar i');
  expect(await bar.evaluate((e) => getComputedStyle(e).backgroundColor), 'смуга довіри — акцент теми').toBe('rgb(209, 179, 253)');
  const icon = page.locator('svg [stroke="rgb(var(--accent))"]').first();
  expect(await icon.evaluate((e) => getComputedStyle(e).stroke), 'значок — акцент теми').toBe('rgb(209, 179, 253)');
  // «Латунь і пара» з меню гри, потім назад на чинну — кольори main
  await page.locator('#btn-menu').click();
  await page.locator('#btn-menu-settings').click();
  await page.locator('#settings-theme-brass').click();
  expect(await chip()).toContain('rgb(225, 177, 63) 3px 0px 0px 0px inset');
  await page.locator('#settings-theme-neon').click();
  expect(await chip(), '«Неон + латунь» — як на main').toContain('rgb(0, 229, 255) 3px 0px 0px 0px inset');
  await expect.poll(async () => (await look()).frame, 'рамка чинної теми').toBe(neonFrame);
  // телефон: кнопки теми — у межах вікна, без прокрутки вбік
  await page.setViewportSize({ width: 440, height: 956 });
  const fit = await page.evaluate(() => {
    const d = document.querySelector('#settings-dialog .screen-dialog')!.getBoundingClientRect();
    const bs = [...document.querySelectorAll('#settings-theme button')].map((b) => b.getBoundingClientRect());
    return {
      inside: bs.every((b) => b.left >= d.left && b.right <= d.right),
      wide: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    };
  });
  expect(fit).toEqual({ inside: true, wide: true });
  // п41.6 (Т.412, ADR-0279 UX 5, 270 (д)): компактніший ряд тем — три кнопки одним рядом і на 320 px; на 375 × 667
  // «Налаштування» без прокрутки (до кроку ряд переносився у два, і вікно було на 16 px вищим за вікно браузера)
  for (const [w, h] of [
    [375, 667],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    const row = await page.evaluate(() => {
      const d = document.getElementById('settings-dialog')!;
      const tops = [...document.querySelectorAll('#settings-theme button')].map((b) => Math.round(b.getBoundingClientRect().top));
      return { rows: new Set(tops).size, scroll: d.scrollHeight - d.clientHeight };
    });
    expect(row.rows, `${w} × ${h}: шість кнопок теми — два ряди по три (Т.705)`).toBe(2);
    if (w === 375) expect(row.scroll, '375 × 667: «Налаштування» прокручуються').toBeLessThanOrEqual(0);
  }
  // п34.3 (Т.352, ADR-0267 П6): вікна поверх гри — непрозора панель «Нової партії», текст гри під ними не просвічує
  const panels = await page.evaluate(() =>
    [...document.querySelectorAll('.screen-dialog:not(.story-box)')].map((d) => {
      const cs = getComputedStyle(d);
      const alpha = Number(/rgba?\([^)]*?([\d.]+)\)$/.exec(cs.backgroundColor)?.[1] ?? 0);
      return {
        id: d.parentElement!.id,
        opaque: cs.backgroundColor.startsWith('rgb(') || alpha >= 0.9,
        cut: cs.clipPath.startsWith('polygon'),
      };
    })
  );
  expect(panels.map((p) => p.id)).toEqual(expect.arrayContaining(['settings-dialog', 'game-menu', 'save-dialog']));
  expect(panels.filter((p) => !p.opaque || !p.cut)).toEqual([]);
  expect(errors).toEqual([]);
});
