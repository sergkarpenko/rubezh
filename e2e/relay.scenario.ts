// e2e/relay.scenario.ts — п70.6 (Т.671; ADR-0333 п. 5, 9, 10, 14, EARS 3, 5, 9, 10): гейти «Ткача» й «Ретранслятора» у
// справжньому браузері.
// - П'ять вікон × uk, en, de: «Як грати» (рядки Ткача й «Ретранслятора»), рядок «Операцій», сцена брифінгу, журнал,
//   плашка зв'язку, тенета на полі, AP тих, хто застряг, і картка Ткача — без горизонтальної прокрутки й обрізаного тексту;
//   той самий прохід — у темах «Світанок» і «Латунь».
// - Тенета: весь строк (кидок → два ходи з −4 AP → зникли); «менше руху» — без нитки від Ткача.
// - «Ретранслятор»: рахунок 1 → зірвано → перемога й банер.
// Стан готує ядро Node (нова партія + інцидент + загроза 24) і кладе в слот 1; ходи веде Node-оракул тими самими викликами
// ядра, що й сторінка: розбіжність HP чи AP на смузі загону — дефект проводки або порушений детермінізм (ADR-0003).
// Тексти й числа — літералами: зміна правил чи текстів валить гейт. Аркуші бюстів і кадрів Ткача — e2e/shard.scenario.ts.
// - Назви всіх місій трьома мовами в альбомі телефона — у своїй плашці, не під кнопкою «Журнал» (#1152, #1158, journal.css).
import { expect, test, type BrowserContextOptions, type Page } from '@playwright/test';
import { DemoSteps, aliensTurn } from '../src/core/ai-bot';
import { endTurn, moveUnit, type GameEvent, type GameState, type Unit, type Vec2 } from '../src/core/combat';
import { deployDoctrine } from '../src/core/doctrine';
import { INCIDENT_WINDOW_MINUTES } from '../src/core/incidents';
import { findPath, pathApCost, sideVisibleCells } from '../src/core/map';
import { MISSION_MAP_H, MISSION_MAP_W, createIncidentMission, missionOutcome } from '../src/core/mission';
import { objectiveOf } from '../src/core/objective';
import { REGION_GRID_H, REGION_GRID_W, regionOf } from '../src/core/regions';
import { squadSize } from '../src/core/research';
import { createParty, serializeParty, type Party } from '../src/core/save';
import { chosenSquad, deployRoles } from '../src/core/squad';
import { deployConsumables } from '../src/core/workshop';
import { COMBAT_UK as ukCombat } from '../src/ui/i18n/uk/combat';
import { GEO_UK as ukGeo } from '../src/ui/i18n/uk/geo';
import { COMBAT_EN as enCombat } from '../src/ui/i18n/en/combat';
import { GEO_EN as enGeo } from '../src/ui/i18n/en/geo';
import { COMBAT_DE as deCombat } from '../src/ui/i18n/de/combat';
import { GEO_DE as deGeo } from '../src/ui/i18n/de/geo';
import { WINDOWS, watchErrors, type Lang, type Win } from './lang-gates';

const THREAT = 24; // поріг Ткача (ADR-0333 п. 4); «Ретранслятор» — із 22

// Бій інциденту залежить від його номера (сід — `textSeed(id + ':' + хвилина)`), тож номер — вибір сцени; складу чи ШІ
// змінено — перепідібрати перебором номерів у Node (за подіями `web`, `web_caught`, `relay_link`, `relay_lost`).
const WEB_BATTLE = 24; // демон, Ткач, демон: загін стоїть — на 2-му ході Ткач із туману накриває s1 і s3, на 4-му кидає вже видимий; всі живі
const LINK_BATTLE = 175; // демон і два підривники: s3 доходить до зони за 2 ходи, виходить і повертається

function relayParty(n: number): Party {
  const p = createParty(7, 'легкий');
  let west = { x: 0, y: 0 };
  for (let y = 0; y < REGION_GRID_H; y++) for (let x = REGION_GRID_W - 1; x >= 0; x--) if (regionOf({ x, y }) === 'west') west = { x, y };
  const m = p.geo.minute;
  p.campaign.incidents.list = [
    { id: 'incident' + n, type: 'ретранслятор', region: 'west', pos: west, spawnedAt: m, expiresAt: m + INCIDENT_WINDOW_MINUTES },
  ];
  p.campaign.incidents.nextId = n + 1;
  p.campaign.threat = THREAT;
  return p;
}

// Той самий бій, що його створює `launchIncident` у src/ui/battle.ts для нової партії без спорядження.
function oracleMission(n: number): GameState {
  const p = relayParty(n);
  const squad = chosenSquad(p.roster, squadSize(p.research));
  const roles = deployRoles(p.roster, squad);
  const items = deployConsumables(p.workshop, squad);
  const doctrine = deployDoctrine(p.campaign, squad, roles, items);
  return createIncidentMission(p.geo, p.campaign.incidents, 'incident' + n, {
    squad,
    items,
    ...(roles !== null ? { roles } : {}),
    ...(doctrine ? { doctrine } : {}),
    threat: p.campaign.threat,
    preset: p.campaign.preset,
  }).state;
}

// Тексти картки власника (п70.1, п70.3) — літералами, трьома мовами
const TEXT = {
  uk: {
    name: 'Ретранслятор',
    goal: 'втримайте ретранслятор 3 ходи поспіль',
    helpWeaver: 'Ткач — з 24: кидає тенета 3 × 3 на 2 ваші ходи; хто починає хід у них, має −4 AP. Один на бій.',
    helpRelay:
      'Ретранслятор — із загрози 22: тримайте зону 3 × 3 посеред мапи 3 ходи поспіль — перемога. Ворог у зоні або вона порожня — рахунок з нуля.',
    brief: '⇄ Ретранслятор — посеред мапи. Тримайте зону 3 × 3 три ходи поспіль: ваш боєць у ній, ворогів у ній немає.',
    briefWeaver: '⌗ Ткач — кидає тенета 3 × 3: хто починає хід у них, має −4 AP',
    chip: "⇄ Зв'язок 0 / 3",
    web: /⌗ Ткач \S+ кидає тенета/,
    caught: /⌗ \S+.* у тенетах: −4 AP/,
    menu: 'Тенета 3 × 3 на 2 ходи · хто починає хід у них, має −4 AP',
  },
  en: {
    name: 'Relay',
    goal: 'hold the relay for 3 turns in a row',
    helpWeaver: 'Weaver — from 24: casts a 3 × 3 web for 2 of your turns; anyone starting a turn in it has −4 AP. One per battle.',
    helpRelay:
      'Relay — from threat 22: hold the 3 × 3 zone mid-map for 3 turns in a row — victory. An enemy in the zone, or nobody — the count starts over.',
    brief: '⇄ The relay stands mid-map. Hold the 3 × 3 zone for three turns in a row: your fighter in it, no enemies in it.',
    briefWeaver: '⌗ Weaver — casts a 3 × 3 web: anyone starting a turn in it has −4 AP',
    chip: '⇄ Link 0 / 3',
    web: /⌗ Weaver \S+ casts a web/,
    caught: /⌗ \S+.* is caught in the web: −4 AP/,
    menu: 'Web 3 × 3 for 2 turns · anyone starting a turn in it has −4 AP',
  },
  de: {
    name: 'Relais',
    goal: 'das Relais 3 Züge in Folge halten',
    helpWeaver: 'Weber — ab 24: wirft ein Netz von 3 × 3 für 2 deiner Züge; wer seinen Zug darin beginnt, hat −4 AP. Einer pro Kampf.',
    helpRelay:
      'Relais — ab Bedrohung 22: die 3 × 3-Zone in der Kartenmitte 3 Züge in Folge halten — Sieg. Feind in der Zone oder niemand — Zählung von vorn.',
    brief:
      '⇄ Das Relais steht mitten auf der Karte. Halte die 3 × 3-Zone drei Züge in Folge: ein eigener Kämpfer darin, keine Feinde darin.',
    briefWeaver: '⌗ Weber — wirft ein Netz von 3 × 3: Wer seinen Zug darin beginnt, hat −4 AP',
    chip: '⇄ Verbindung 0 / 3',
    web: /⌗ Weber \S+ wirft ein Netz/,
    caught: /⌗ \S+.* hängt im Netz: −4 AP/,
    menu: 'Netz von 3 × 3 für 2 Züge · wer seinen Zug darin beginnt, hat −4 AP',
  },
} as const satisfies Record<Lang, unknown>;

// Мале поле, довгий німецький рядок: повна картка закрила б ворога, тож гра ставить стислу — без характеристик, але з рядком
// тенет (#1153; `renderEnemyMenu` у src/ui/battle.ts, аудит PR #444). Перелік точний: нове вікно чи мова тут — погіршення.
const COMPACT_CARD: readonly string[] = ['320 de', '568 de'];

const SHOTS = process.env.RELAY_SHOTS; // тека для знімків огляду (не в CI)

async function open(page: Page, n: number, settings: Record<string, string> = {}): Promise<void> {
  await page.addInitScript(
    ([data, extra]) => {
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
      localStorage.setItem('rubezh.settings.fullBattleLow', '0'); // Т.703 (ADR-0346): тут — гейти звичайного вигляду
      localStorage.setItem('rubezh.settings.fullBattle', '0'); // ADR-0365 п. 12: малий портрет типово на весь екран, тут — звичайний вигляд
      for (const [k, v] of Object.entries(extra as Record<string, string>)) localStorage.setItem(k, v);
      localStorage.setItem('rubezh.save.1', data as string);
    },
    [serializeParty(relayParty(n)), settings] as const
  );
  await page.goto('./');
  await expect(page.locator('#btn-start-continue')).toBeVisible();
}

async function toGeo(page: Page): Promise<void> {
  await page.locator('#btn-start-continue').click();
  await expect(page.locator('#geo')).toBeVisible();
  const map = page.locator('#geo-tab-map'); // п24.4: на дотику до 1100 px — вкладка «Мапа» смуги
  if (await map.isVisible()) await map.click();
}

async function deploy(page: Page, n: number): Promise<void> {
  await toGeo(page);
  await page.locator('#btn-incident-incident' + n).click();
  await page.locator('#btn-deploy').click();
  await expect(page.locator('#battle-panel')).toBeVisible();
}

// Сторінка без горизонтальної прокрутки; елемент — у межах вікна по ширині, текст не ширший за нього
async function expectFits(page: Page, label: string, sel?: string): Promise<void> {
  const width = page.viewportSize()!.width; // не innerWidth: на телефоні (isMobile) він росте разом із ширшим вмістом
  const m = await page.evaluate((q) => {
    const e = q === undefined ? null : [...document.querySelectorAll<HTMLElement>(q)].find((x) => x.getBoundingClientRect().width > 0)!;
    const r = e?.getBoundingClientRect();
    return {
      page: document.documentElement.scrollWidth,
      left: r?.left ?? 0,
      right: r?.right ?? 0,
      text: e ? e.scrollWidth - e.clientWidth : 0,
    };
  }, sel);
  expect(m.page, label + ': без горизонтальної прокрутки').toBeLessThanOrEqual(width);
  expect(m.left, label + ': лівий край у вікні').toBeGreaterThanOrEqual(0);
  expect(m.right, label + ': правий край у вікні').toBeLessThanOrEqual(width + 0.5);
  expect(m.text, label + ': текст не ширший за блок').toBeLessThanOrEqual(1);
}

// Пікселі кольору в клітинках поля (внутрішня канва — 48 px на клітинку, від вікна не залежить).
async function colorHits(page: Page, cells: readonly Vec2[], rgb: readonly [number, number, number], tol: number): Promise<number> {
  return page.evaluate(
    ([cs, c, tl]) => {
      const ctx = (document.getElementById('battle') as HTMLCanvasElement).getContext('2d')!;
      let hits = 0;
      for (const cell of cs) {
        const d = ctx.getImageData(cell.x * 48, cell.y * 48, 48, 48).data;
        for (let i = 0; i < d.length; i += 4)
          if (Math.abs(d[i]! - c[0]) < tl && Math.abs(d[i + 1]! - c[1]) < tl && Math.abs(d[i + 2]! - c[2]) < tl) hits++;
      }
      return hits;
    },
    [cells, rgb, tol] as const
  );
}
const ZONE = [92, 157, 255] as const; // #5C9DFF — RELAY_COLOR (картка власника п70.3)
const WEB = [237, 228, 255] as const; // #EDE4FF — WEB_COLOR
const FAR: readonly Vec2[] = [{ x: 18, y: 18 }]; // кут поля: ні зони, ні тенет

async function tapCell(page: Page, cell: Vec2): Promise<void> {
  const canvas = page.locator('#battle');
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: ((cell.x + 0.5) * box.width) / MISSION_MAP_W, y: ((cell.y + 0.5) * box.height) / MISSION_MAP_H } });
}

// Смуга загону = загін оракула: HP і AP кожного живого бійця
async function expectSquad(page: Page, s: GameState, label: string): Promise<void> {
  for (const u of s.units.filter((x) => x.side === 'player' && x.alive))
    await expect(page.locator(`#bsquad .sq-card[data-unit="${u.id}"]`), `${label}: ${u.name}`).toHaveAttribute(
      'aria-label',
      new RegExp(`HP ${u.hp}/${u.maxHp} · AP ${u.ap}/${u.maxAp}`)
    );
}

// Хід загону передано; оракул веде свій хід ворогів. `skip` — пробіл пропускає кадри й плашку.
async function passTurn(page: Page, s: GameState, skip = true): Promise<GameEvent[]> {
  const from = s.log.length;
  await page.locator('#btn-end').click();
  endTurn(s);
  aliensTurn(s);
  if (skip) await page.keyboard.press('Space');
  // Без пропуску кадри ходу ворогів грають цілком: на навантаженій машині — довше за 30 с (#1239). Чекаємо стану плашки,
  // межа — із запасом.
  await expect(page.locator('#bturn')).toHaveClass('done', { timeout: skip ? 30_000 : 120_000 });
  return s.log.slice(from);
}

const caughtIds = (events: readonly GameEvent[]): string[] => events.flatMap((e) => (e.type === 'web_caught' ? [e.unitId] : []));

function weaverOf(s: GameState): Unit {
  const w = s.units.filter((u) => u.side === 'alien' && u.kind === 'weaver');
  expect(w.length, 'у складі один Ткач (інакше перепідібрати WEB_BATTLE)').toBe(1);
  return w[0]!;
}

const touchContext = (win: Win): BrowserContextOptions => ({
  viewport: { width: win.width, height: win.height },
  hasTouch: win.touch,
  isMobile: win.mobile,
});

const WALKS: readonly { win: Win; lang: Lang; theme?: 'dawn' | 'brass' }[] = [
  ...(Object.keys(TEXT) as Lang[]).flatMap((lang) => WINDOWS.map((win) => ({ win, lang }))),
  ...(['dawn', 'brass'] as const).map((theme) => ({ win: WINDOWS[0], lang: 'uk' as const, theme })),
];
for (const { win, lang, theme } of WALKS) {
  const tag = `${win.width} × ${win.height}, ${lang}${theme ? ', тема ' + theme : ''}`;
  test(`п70.6: «Ретранслятор» і Ткач — довідка, брифінг, зв'язок, картка: ${tag}`, async ({ browser }) => {
    const L = TEXT[lang];
    const context = await browser.newContext(touchContext(win));
    const page = await context.newPage();
    const errors = watchErrors(page);
    const shot = async (name: string): Promise<void> => {
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${win.width}x${win.height}-${lang}${theme ? '-' + theme : ''}.png` });
    };
    await open(page, WEB_BATTLE, { 'rubezh.settings.lang': lang, ...(theme ? { 'rubezh.settings.theme': theme } : {}) });
    if (theme) await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    // «Як грати»: обидва рядки, сцена — власна
    await page.locator('#btn-start-help').click();
    await page.locator('#btn-help-tab-foes').click();
    for (const text of [L.helpWeaver, L.helpRelay]) await expect(page.locator('#help-foes li', { hasText: text })).toHaveCount(1);
    await expect(page.locator('#help-foes li', { hasText: L.helpRelay }).locator('.help-scene')).toHaveAttribute('data-scene', 'inc-relay');
    await page.locator('#help-foes li', { hasText: L.helpRelay }).scrollIntoViewIfNeeded();
    await expectFits(page, '«Як грати»', '#help-foes');
    await shot('help');
    await page.locator('#btn-help-close').click();

    // «Операції» і «Спорядження» зі сценою
    await toGeo(page);
    const row = page.locator('#incident-incident' + WEB_BATTLE);
    await row.scrollIntoViewIfNeeded();
    await expect(row).toContainText(L.name);
    await expect(row).toContainText(L.goal);
    await expectFits(page, 'рядок «Операцій»', '#incident-incident' + WEB_BATTLE);
    await page.locator('#btn-incident-incident' + WEB_BATTLE).click();
    const scene = page.locator('#loadout-dialog .lo-scene img');
    await expect(scene).toHaveCount(1);
    expect(await scene.getAttribute('src')).toContain('inc-relay');
    await expect.poll(() => scene.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    await expectFits(page, '«Спорядження»', '#loadout-dialog');
    await shot('loadout');
    await page.locator('#btn-deploy').click();
    await expect(page.locator('#battle-panel')).toBeVisible();

    // бій: брифінг у журналі, плашка зв'язку, синя зона
    const s = oracleMission(WEB_BATTLE);
    const weaver = weaverOf(s);
    const zone = objectiveOf(s, 'relay')!.zone;
    await expect(page.locator('#log')).toContainText(L.brief);
    await expect(page.locator('#log')).toContainText(L.briefWeaver);
    const chip = page.locator('#bctx-relay');
    await expect(chip).toBeVisible();
    await expect(chip).toHaveText(L.chip);
    await expectFits(page, 'плашка зв’язку', '#bctx-relay');
    // назва місії — вся в своїй плашці (в альбомі телефона «Журнал» — біля «Ходу»; усі назви — тест #1158 нижче)
    const over = await page.evaluate(() => {
      const kind = document.getElementById('bctx-kind')!;
      const text = document.createRange();
      text.selectNodeContents(kind);
      const chipBox = kind.parentElement!.getBoundingClientRect();
      const r = text.getBoundingClientRect();
      return Math.max(r.right - chipBox.right, r.bottom - chipBox.bottom, chipBox.left - r.left, chipBox.top - r.top);
    });
    expect(over, 'назва місії не виходить за плашку').toBeLessThanOrEqual(0);
    // і стрічка від переносу не росте: у низькому альбомі під нею загін, запас < 1 px (гейт п38.4 іде на іншій місії)
    if (win.height === 320) {
      const strip = await page.evaluate(() => ({
        turn: document.getElementById('bctx-move')!.getBoundingClientRect().height,
        squad: document.getElementById('bsquad')!.getBoundingClientRect().bottom,
      }));
      expect(strip.turn, 'плашка ходу — у висоті кнопки «Журнал»').toBeLessThanOrEqual(41.5);
      expect(strip.squad, 'загін — у вікні').toBeLessThanOrEqual(win.height);
    }
    await expect.poll(() => colorHits(page, zone, ZONE, 30), { message: 'зона на полі' }).toBeGreaterThan(100);
    expect(await colorHits(page, FAR, ZONE, 30), 'поза зоною синього немає').toBe(0);

    // загін стоїть: на 2-му ході — тенета
    expect(
      (await passTurn(page, s)).some((e) => e.type === 'web'),
      'на 1-му ході тенет немає'
    ).toBe(false);
    await expectSquad(page, s, 'хід 1');
    const events = await passTurn(page, s);
    expect(caughtIds(events), 'у тенетах — s1 і s3 (інакше перепідібрати WEB_BATTLE)').toEqual(['s1', 's3']);
    await expectSquad(page, s, 'хід 2: −4 AP тим, хто в тенетах');
    await expect(page.locator('#log')).toContainText(L.web);
    await expect(page.locator('#log')).toContainText(L.caught);
    const web = s.webs![0]!.cells;
    await expect.poll(() => colorHits(page, web, WEB, 45), { message: 'тенета на полі' }).toBeGreaterThan(200);
    await shot('web');

    // картка Ткача
    await tapCell(page, weaver.pos);
    const card = page.locator('#benemy');
    await expect(card.locator('.em-name')).toBeVisible();
    await expect(card.locator('.em-hpn')).toHaveText('HP 8/8');
    const line = card.locator('.em-line', { hasText: L.menu });
    await expect(line, 'рядок тенет на картці').toBeVisible();
    if (COMPACT_CARD.includes(`${win.width} ${lang}`)) {
      await expect(card, 'картка стисла: решта характеристик — у #binfo').toHaveClass('compact');
      await expect(card.locator('.em-line:visible')).toHaveCount(1);
      await expect(page.locator('#binfo')).toContainText('HP 8/8');
    } else await expect(card).not.toHaveClass(/compact/);
    // картка не накриває самого Ткача
    const [cardBox, field] = [(await card.boundingBox())!, (await page.locator('#battle').boundingBox())!];
    const cx = field.x + ((weaver.pos.x + 0.5) * field.width) / MISSION_MAP_W;
    const cy = field.y + ((weaver.pos.y + 0.5) * field.height) / MISSION_MAP_H;
    const covers = cx > cardBox.x && cx < cardBox.x + cardBox.width && cy > cardBox.y && cy < cardBox.y + cardBox.height;
    expect(covers, 'картка накриває Ткача').toBe(false);
    await expectFits(page, 'картка Ткача', '#benemy');
    await shot('card');
    expect(errors, `помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    await context.close();
  });
}

// #1152, #1158 (ADR-0335 п. 7): назви всіх місій — у плашці, «Журнал» нічого не накриває, стрічка не вища, ніж у макеті власника
// (75 px на 568 × 320, 85 — на 780 – 812; під нею загін 5, гейт п38.4). Мініатюра — від 150 px колонки. У портреті телефона
// «Журнал», «Меню» і «?» — одним рядом, стрічка не вища, ніж була з «Часом» (115 px). Плашка — копія
// стрічки бою з кожною назвою: гра перемальовує свою щокадру.
const KIND_DICTS = { uk: [ukCombat, ukGeo], en: [enCombat, enGeo], de: [deCombat, deGeo] } as const;
const kindNames = (lang: Lang): string[] =>
  KIND_DICTS[lang].flatMap((d) =>
    Object.entries(d).flatMap(([k, v]) =>
      /^(op\.[a-z]+|incidentWord\..+|probe\.(scout|harvester))$/.test(k) && typeof v === 'string' ? [v] : []
    )
  );
for (const [width, height, limit, thumb] of [
  [320, 568, 115, 36],
  [375, 667, 115, 36],
  [440, 956, 115, 36],
  [568, 320, 75, 0],
  [600, 480, 86, 0],
  [640, 360, 75, 0],
  [640, 480, 86, 0],
  [700, 480, 86, 0],
  [740, 360, 75, 36],
  [780, 460, 86, 32],
  [800, 480, 86, 32],
  [812, 480, 86, 32],
  [1366, 768, 85, 60],
] as const)
  for (const lang of Object.keys(TEXT) as Lang[])
    test(`#1158: назви місій у плашці — ${width} × ${height}, ${lang}`, async ({ browser }) => {
      const context = await browser.newContext(touchContext({ width, height, touch: true, mobile: true } as unknown as Win));
      const page = await context.newPage();
      await open(page, WEB_BATTLE, { 'rubezh.settings.lang': lang });
      await deploy(page, WEB_BATTLE);
      const pic = page.locator('#bctx .bctx-scene');
      await expect(pic).toBeVisible({ visible: thumb > 0 });
      expect((await pic.boundingBox())?.width ?? 0, 'ширина мініатюри').toBe(thumb);
      const names = kindNames(lang);
      expect(names.length, 'бої кампанії, інциденти й зонди').toBeGreaterThanOrEqual(21);
      const bad = await page.evaluate(
        ([list, max, foeTurn]) => {
          const strip = document.getElementById('bctx')!;
          const copy = strip.cloneNode(true) as HTMLElement;
          copy.querySelector('#bctx-relay')!.classList.add('hidden');
          strip.replaceWith(copy);
          const kind = copy.querySelector('#bctx-kind')!;
          const out: string[] = [];
          const turn = copy.querySelector('#bctx-turn')!;
          for (const name of [...list, foeTurn]) {
            if (name === foeTurn)
              turn.textContent = name; // хід демонів — найдовший текст «Ходу»
            else kind.textContent = name;
            const node = name === foeTurn ? turn : kind;
            const text = document.createRange();
            text.selectNodeContents(node);
            const r = text.getBoundingClientRect();
            const c = node.closest('.chip')!.getBoundingClientRect();
            const b = copy.querySelector('#btn-blog')!.getBoundingClientRect();
            if (r.right > c.right || r.bottom > c.bottom || r.left < c.left || r.top < c.top) out.push(name + ': за плашкою');
            const tops = [...copy.querySelectorAll('button')].map((x) => x.getBoundingClientRect()).filter((q) => q.width > 0);
            if (tops.some((q) => q.top !== tops[0]!.top)) out.push(name + ': кнопки в різних рядах');
            for (const chip of copy.querySelectorAll('.chip')) {
              const q = chip.getBoundingClientRect();
              if (q.right > copy.getBoundingClientRect().right + 0.5) out.push(name + ': плашка ширша за стрічку'); // без переносу `\u00AD`
              if (q.width > 0 && q.right > b.left && q.left < b.right && q.top < b.bottom - 0.5 && q.bottom > b.top)
                out.push(name + ': плашка під «Журналом»');
            }
            // хід демонів довший за хід загону й раніше був вищий (німецькою 146 px): там міряється лише ширина
            if (name !== foeTurn && copy.getBoundingClientRect().height > max)
              out.push(name + ': стрічка ' + copy.getBoundingClientRect().height);
          }
          copy.replaceWith(strip);
          return out;
        },
        [names, limit, KIND_DICTS[lang][0]['ctx.alienTurn']] as const
      );
      expect(bad).toEqual([]);
      // #1165: картки загону — у вікні, позивні цілі (на 640 × 480 права колонка була 10 px)
      // межа — ширина вікна тесту: innerWidth на телефоні (isMobile) росте разом із ширшим вмістом
      const cards = await page.evaluate(
        (max) =>
          [...document.querySelectorAll<HTMLElement>('#bsquad .sq-card')].flatMap((c) => {
            const n = c.querySelector<HTMLElement>('.sq-name')!;
            const r = c.getBoundingClientRect();
            return r.right > max || n.clientWidth === 0 || n.scrollWidth > n.clientWidth ? [`${n.textContent}: ${r.left}…${r.right}`] : [];
          }),
        width
      );
      expect(cards, 'картки загону').toEqual([]);
      await context.close();
    });

for (const reduce of [false, true]) {
  test(`п70.6: тенета — кидок, два ходи з −4 AP, зникли; нитка — лише від видимого Ткача${reduce ? ' («менше руху» — без неї)' : ''}`, async ({
    browser,
  }) => {
    test.setTimeout(360_000); // два ходи без пропуску чекають до 120 с кожен (#1239)
    const context = await browser.newContext({
      viewport: { width: 1366, height: 768 },
      reducedMotion: reduce ? 'reduce' : 'no-preference',
    });
    const page = await context.newPage();
    const errors = watchErrors(page);
    // нитка кадру кидка — єдина лінія кольору тенет завширшки 2 (сітка — 1,3; drawWebFrame і drawWeb)
    await page.addInitScript(() => {
      const w = window as unknown as { threads: number; grids: number };
      w.threads = w.grids = 0;
      const stroke = CanvasRenderingContext2D.prototype.stroke;
      CanvasRenderingContext2D.prototype.stroke = function (this: CanvasRenderingContext2D, ...a: []) {
        if (this.strokeStyle === '#ede4ff') {
          if (this.lineWidth === 2) w.threads++;
          else w.grids++;
        }
        return stroke.apply(this, a as unknown as [Path2D]);
      };
    });
    const drawn = (): Promise<{ threads: number; grids: number }> =>
      page.evaluate(() => {
        const w = window as unknown as { threads: number; grids: number };
        return { threads: w.threads, grids: w.grids };
      });
    await open(page, WEB_BATTLE);
    await deploy(page, WEB_BATTLE);
    const s = oracleMission(WEB_BATTLE);
    const weaver = weaverOf(s);
    await passTurn(page, s);
    expect(await drawn(), 'до кидка тенет не малювали').toEqual({ threads: 0, grids: 0 });

    // хід 2 — без пропуску, кадр кидка грає до кінця: Ткач кидає з туману, тож нитки немає — вона б його видала
    const hidden = !sideVisibleCells(s, 'player').has(weaver.pos.x + ',' + weaver.pos.y);
    expect(hidden, 'перед кидком Ткача не видно').toBe(true);
    const cast = await passTurn(page, s, false);
    expect(cast.filter((e) => e.type === 'web').map((e) => e.type === 'web' && e.unitId)).toEqual([weaver.id]);
    expect(caughtIds(cast)).toEqual(['s1', 's3']);
    await expectSquad(page, s, 'хід 2');
    const d = await drawn();
    expect(d.grids, 'сітку намальовано').toBeGreaterThan(0);
    expect(d.threads, 'з туману — без нитки').toBe(0);
    const max = s.units.find((u) => u.id === 's1')!.maxAp;
    expect(
      s.units.filter((u) => u.side === 'player').map((u) => u.ap),
      'AP: у тенетах — на 4 менше'
    ).toEqual([max - 4, max, max - 4]);

    const second = await passTurn(page, s);
    expect(caughtIds(second), 'другий хід у тенетах').toEqual(['s1', 's3']);
    await expectSquad(page, s, 'хід 3');
    const cells = s.webs![0]!.cells;
    // хід 4 — теж без пропуску: Ткача видно, він не ходить і кидає нові тенета — тепер із ниткою
    expect(sideVisibleCells(s, 'player').has(weaver.pos.x + ',' + weaver.pos.y), 'Ткача видно').toBe(true);
    const gridBefore = await colorHits(page, cells, WEB, 45);
    expect(gridBefore, 'сітка стоїть до кінця строку').toBeGreaterThan(cells.length * 40);
    const gone = await passTurn(page, s, false);
    expect(
      gone.some((e) => e.type === 'web'),
      'нові тенета — коли попередніх уже немає'
    ).toBe(true);
    const again = await drawn();
    if (reduce) expect(again.threads, '«менше руху» — нитки немає').toBe(0);
    else expect(again.threads, 'нитка від видимого Ткача').toBeGreaterThan(0);
    expect(
      gone.some((e) => e.type === 'web_end'),
      'після двох ходів загону тенета зникли'
    ).toBe(true);
    await expect(page.locator('#log')).toContainText('⌗ Тенета зникли');
    await expectSquad(page, s, 'хід 4');
    // на клітинках поза новими тенетами сітки вже немає
    const now = new Set((s.webs ?? []).flatMap((w) => w.cells.map((c) => c.x + ',' + c.y)));
    const freed = cells.filter((c) => !now.has(c.x + ',' + c.y));
    expect(freed.length, 'нові тенета — на іншому місці').toBeGreaterThan(0);
    await expect.poll(() => colorHits(page, freed, WEB, 45), { message: 'старої сітки немає' }).toBeLessThan(freed.length * 10);
    expect(errors, `помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    await context.close();
  });

  test(`п70.6: «Ретранслятор» — рахунок 1, зірвано, перемога й банер (оракул ядра${reduce ? ', «менше руху»' : ''})`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1366, height: 768 },
      reducedMotion: reduce ? 'reduce' : 'no-preference',
    });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await open(page, LINK_BATTLE);
    await deploy(page, LINK_BATTLE);
    const s = oracleMission(LINK_BATTLE);
    const relay = objectiveOf(s, 'relay')!;
    const f = s.units.find((u) => u.id === 's3')!;
    const chip = page.locator('#bctx-relay');
    const log = page.locator('#log');
    const inZone = (): boolean => relay.zone.some((z) => z.x === f.pos.x && z.y === f.pos.y);
    // тап-тап: прев'ю шляху й підтвердження; шлях — за видимим, як у вводі бою (ADR-0081)
    const go = async (cell: Vec2): Promise<void> => {
      const path = findPath(s, f.pos, cell, undefined, sideVisibleCells(s, 'player'))!;
      await tapCell(page, cell);
      await expect(page.locator('#binfo')).toContainText('Шлях: ' + pathApCost(path) + ' AP');
      await tapCell(page, cell);
      moveUnit(s, f.id, path, true);
      await expectSquad(page, s, 'після кроку');
    };
    const towards = (goal: Vec2): Vec2 => {
      const full = findPath(s, f.pos, goal, undefined, sideVisibleCells(s, 'player'))!;
      let k = 0;
      for (let i = 1; i <= full.length; i++) if (pathApCost(full.slice(0, i)) <= f.ap) k = i; // ADR-0320: межа — довжина шляху
      return full[k - 1]!;
    };
    await page.locator('#bsquad .sq-card[data-unit="s3"]').click();
    await go(towards(relay.zone[0]!));
    expect(inZone(), 'за один хід до зони не дійти').toBe(false);
    await passTurn(page, s);
    await expect(chip, 'зона порожня — рахунку немає').toHaveText("⇄ Зв'язок 0 / 3");
    await go(towards(relay.zone[0]!));
    expect(inZone(), 'боєць у зоні').toBe(true);
    await expect(chip, 'рахунок — лише наприкінці ходу ворогів').toHaveText("⇄ Зв'язок 0 / 3");
    expect((await passTurn(page, s)).filter((e) => e.type === 'relay_link')).toEqual([{ type: 'relay_link', held: 1, need: 3 }]);
    await expect(chip).toHaveText("⇄ Зв'язок 1 / 3");
    await expect(log).toContainText("⇄ Зв'язок 1 / 3");
    await expect(log).toContainText('⚑'); // підкріплення після 2-го ходу ворогів
    await go({ x: 11, y: 8 });
    expect(inZone(), 'боєць вийшов із зони').toBe(false);
    expect((await passTurn(page, s)).some((e) => e.type === 'relay_lost')).toBe(true);
    await expect(chip).toHaveText("⇄ Зв'язок 0 / 3");
    await expect(log).toContainText("⇄ Зв'язок зірвано — рахунок з нуля");
    await expectSquad(page, s, 'після зриву');
    // решту — авто-бій: оракул веде ту саму розгортку бота
    const steps = new DemoSteps();
    for (let i = 0; i < 3000 && missionOutcome(s) === 'триває'; i++) if (steps.step(s).over) break;
    expect(missionOutcome(s), 'оракул довів бій до перемоги').toBe('перемога');
    expect(relay.held, 'перемога — рахунком 3').toBe(3);
    await page.locator('#btn-auto-battle').click();
    await expect(page.locator('#bresult .banner')).toContainText("ЗВ'ЯЗОК ВІДНОВЛЕНО ✓", { timeout: 60_000 });
    await expect(log).toContainText("⇄ Зв'язок 3 / 3");
    expect(errors, `помилки сторінки: ${errors.join(' | ')}`).toEqual([]);
    await context.close();
  });
}
