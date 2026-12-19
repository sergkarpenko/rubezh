// e2e/creatures.scenario.ts
// п36.3 (Т.369, беклог 276 (д), 277 (є); рішення власника «Гейти e2e, гра без змін»): трутень, підривник, привид
// і заклинач (Фаза 29, ADR-0236, ADR-0237) досі мали лише vitest-тести ядра й модулів UI — у браузері їх не грав жоден
// сценарій. Тут кожна істота виходить у справжньому бою: партія — сценарій перевірки (ADR-0172), бій — зонд за id, далі
// гравець лише передає хід, а дзеркало ядра (`CoreMirror`, ADR-0080) веде ту саму партію в Node. Звіряються HP і загибель
// кожного бійця на смузі загону, рядки підсумку ходу (#bturn) і журналу, рядок характеристик (#binfo) і меню на ворогові.
// Розбіжність — дефект проводки ядро → сторінка чи порушений детермінізм. Бій, хід і подія — літералами в CREATURES
// (аудит PR #719: зміна правил мусить валити гейт, а не тягти очікування за собою).
// Гру не змінює.
import { expect, test, type Page } from '@playwright/test';
import type { EnemyKind } from '../src/core/enemies';
import { MISSION_MAP_H, MISSION_MAP_W } from '../src/core/mission';
import type { Unit, Vec2 } from '../src/core/combat';
import { scenarioParty, type ScenarioId } from '../src/core/scenarios';
import { CoreMirror } from './mirror';

async function openScenario(page: Page, id: ScenarioId): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
  });
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-scenarios').click();
  await page.locator(`.scenario-item[data-scenario="${id}"]`).click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

async function tick(page: Page, mirror: CoreMirror, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    await page.locator('#btn-tick').click();
    mirror.tick();
  }
  await expect(page.locator('#clock')).toHaveText(mirror.clock());
}

async function tap(page: Page, cell: Vec2): Promise<void> {
  const canvas = page.locator('#battle');
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('Канва бою не відображається');
  await canvas.click({ position: { x: ((cell.x + 0.5) * box.width) / MISSION_MAP_W, y: ((cell.y + 0.5) * box.height) / MISSION_MAP_H } });
}

// Смуга загону = загін дзеркала: HP кожного живого бійця, «загинув / загинула» — кожного загиблого.
async function expectSquad(page: Page, mirror: CoreMirror, label: string): Promise<void> {
  for (const u of mirror.state.units.filter((x) => x.side === 'player' && x.turret !== true)) {
    const card = page.locator(`#bsquad .sq-card[data-unit="${u.id}"]`);
    if (u.alive) await expect(card, label + ': ' + u.name).toHaveAttribute('aria-label', new RegExp(': HP ' + u.hp + '/' + u.maxHp + ' '));
    else await expect(card, label + ': ' + u.name).toHaveAttribute('aria-label', /: загину(в|ла)$/);
  }
}

// Хід гравця передано: подія ходу демонів (зріз логу дзеркала) — і підсумок на сторінці (пробіл пропускає плашку).
async function endTurn(page: Page, mirror: CoreMirror): Promise<ReturnType<CoreMirror['state']['log']['slice']>> {
  const from = mirror.state.log.length;
  await page.locator('#btn-end').click();
  mirror.endPlayerTurn();
  const events = mirror.state.log.slice(from);
  if (mirror.outcome() !== 'триває') return events;
  await page.keyboard.press('Space');
  await expect(page.locator('#bturn')).toHaveClass('done');
  return events;
}

// Рядок характеристик ворога (#binfo, input.ts enemyInfo) — початок: ім'я, HP і зброя.
const infoHead = (u: Unit): string => u.name + ': HP ' + u.hp + '/' + u.maxHp + ' · зброя «' + u.weapon.name + '»';

// Назви типів і числа чар заклинача — літералом (ADR-0236, ADR-0237): зміна правила — зміна й гейта.
const NAMES: Partial<Record<EnemyKind, string>> = { swarm: 'Трутень', bomber: 'Підривник', shadow: 'Привид', caster: 'Заклинач' };
const WARD_AMOUNT = 4;

const aliensOf = (mirror: CoreMirror, kind: EnemyKind): Unit[] => mirror.state.units.filter((u) => u.side === 'alien' && u.kind === kind);

// Бій для кожної істоти: сценарій, тіків до вильоту, номер цілі; склад місії і хід першої події — літералом.
// Перепіновано сід сценарію чи змінено склад місій / ШІ — перепідібрати рядок (скан: склад `mirror.launch`, події
// `mirror.endPlayerTurn` по ціля сценаріїв «kinds», «edge», «gate-retry»).
// п37.2: сід «kinds» 87, «gate-retry» 30 (розвідка бота партії, ADR-0273) — рядки трутня, підривника й заклинача перепідібрано
// (до того — «kinds» 1/0, «kinds» 3/0, «gate-retry» 23/0).
const CREATURES = {
  swarm: { scenario: 'kinds', ticks: 6, index: 1, kinds: ['demon', 'golem', 'swarm', 'swarm', 'swarm'], turn: 1 },
  bomber: { scenario: 'kinds', ticks: 3, index: 1, kinds: ['bomber', 'bomber', 'demon'], turn: 2 },
  // п63.3 (Т.616, ADR-0323): Мерехтун у пулі з 36 змінив склад — привид «edge» 0/0 → «kinds» 14/0, заклинач «kinds» 27/0 →
  // «edge» 0/0 (п59.2: сід «edge» 329)
  shadow: { scenario: 'kinds', ticks: 14, index: 0, kinds: ['demon', 'demon', 'shadow'], turn: 1 },
  caster: { scenario: 'edge', ticks: 0, index: 0, kinds: ['caster', 'demon', 'demon'], turn: 1 },
} as const satisfies Record<string, { scenario: ScenarioId; ticks: number; index: number; kinds: readonly EnemyKind[]; turn: number }>;

async function launch(page: Page, kind: keyof typeof CREATURES): Promise<{ mirror: CoreMirror; errors: string[] }> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const c = CREATURES[kind];
  await openScenario(page, c.scenario);
  const mirror = new CoreMirror(0, 'норма', scenarioParty(c.scenario));
  await tick(page, mirror, c.ticks);
  const targets = mirror.targets();
  expect(targets.length, 'у сценарії достатньо цілей').toBeGreaterThan(c.index);
  await page.locator(`#op-probe-${targets[c.index]!.id} button.mission`).click();
  await page.locator('#btn-deploy').click();
  const mission = mirror.launch(targets[c.index]!.id);
  await expect(page.locator('#battle-panel')).toBeVisible();
  const kinds = mission.state.units.filter((u) => u.side === 'alien').map((u) => u.kind ?? 'demon');
  expect(kinds.sort(), 'склад місії — як у CREATURES (інакше перепідібрати рядок)').toEqual([...c.kinds]);
  for (const a of aliensOf(mirror, kind)) expect(a.name.startsWith(NAMES[kind]! + ' '), 'назва типу в імені').toBe(true);
  await expectSquad(page, mirror, 'старт бою');
  return { mirror, errors };
}

// Ходи до першої події, що її чекає CREATURES (`turn` — літерал скану: подія зсунулась — гейт червоний).
async function turnsUntil(
  page: Page,
  mirror: CoreMirror,
  turn: number,
  hit: (e: CoreMirror['state']['log'][number]) => boolean
): Promise<CoreMirror['state']['log']> {
  for (let t = 1; t <= turn; t++) {
    const events = await endTurn(page, mirror);
    expect(mirror.outcome(), 'бій триває після ходу ' + t).toBe('триває');
    await expectSquad(page, mirror, 'після ходу демонів ' + t);
    if (events.some(hit)) {
      expect(t, 'подія — на ході з CREATURES').toBe(turn);
      return events;
    }
  }
  throw new Error('За ' + turn + ' ходів подія не сталася');
}

test('п36.3: трутні — зграя з трьох, жало з першого ходу, загін — як у дзеркалі', async ({ page }) => {
  const { mirror, errors } = await launch(page, 'swarm');
  const drones = aliensOf(mirror, 'swarm');
  // зграя — підряд за id (ADR-0236 п. 2: одне місце складу — три трутні)
  const ids = drones.map((d) => Number(d.id.slice(1))).sort((a, b) => a - b);
  expect(ids[2]! - ids[0]!, 'id зграї підряд').toBe(2);
  const isDrone = (e: CoreMirror['state']['log'][number]): boolean => e.type === 'shot' && drones.some((d) => d.id === e.shooterId);
  const events = await turnsUntil(page, mirror, CREATURES.swarm.turn, isDrone);
  const alien = (id: string): boolean => mirror.state.units.find((u) => u.id === id)?.side === 'alien';
  const shots = events.filter((e) => e.type === 'shot' && alien(e.shooterId));
  const hits = shots.filter((e) => e.type === 'shot' && e.hit);
  await expect(page.locator('#bturn')).toContainText('Пострілів по загону: ' + shots.length + ', влучань: ' + hits.length);
  // видимий трутень: тап — його рядок характеристик (жало)
  const seen = drones.find((d) => d.alive && mirror.sees(d));
  expect(seen, 'після жала трутень у полі зору').toBeDefined();
  await tap(page, seen!.pos);
  await expect(page.locator('#binfo')).toContainText(infoHead(seen!));
  expect(errors).toEqual([]);
});

test('п36.3: підривник — вибух хрестом, підсумок і журнал, загін — як у дзеркалі', async ({ page }) => {
  const { mirror, errors } = await launch(page, 'bomber');
  const isBomb = (e: CoreMirror['state']['log'][number]): boolean => e.type === 'grenade' && e.bomb === true;
  const events = await turnsUntil(page, mirror, CREATURES.bomber.turn, isBomb);
  const blasts = events.filter(isBomb);
  await expect(page.locator('#bturn')).toContainText('Вибухів підривників: ' + blasts.length);
  // підривник гине своїм вибухом; шкода бійцям — рядки «Ім'я: −N HP» підсумку
  for (const b of blasts) {
    if (b.type !== 'grenade') continue;
    const bomber = mirror.state.units.find((u) => u.id === b.unitId)!;
    expect(bomber.kind, 'вибухає підривник').toBe('bomber');
    expect(bomber.alive, 'підривник гине своїм вибухом').toBe(false);
    for (const h of b.hits) {
      const u = mirror.state.units.find((x) => x.id === h.unitId)!;
      if (u.side === 'player' && u.alive && h.damage > 0) await expect(page.locator('#bturn')).toContainText(u.name + ': −');
    }
  }
  expect(
    blasts.some((b) => b.type === 'grenade' && b.hits.some((h) => mirror.state.units.find((u) => u.id === h.unitId)?.side === 'player')),
    'вибух зачепив загін'
  ).toBe(true);
  await expect(page.locator('#log')).toContainText(/✹ (Підривник \S+ вибухає в \(\d+, \d+\)|Вибух у тумані): /);
  expect(errors).toEqual([]);
});

test('п36.3: привид — брифінг, невидимий до пострілу, далі видно; загін — як у дзеркалі', async ({ page }) => {
  const { mirror, errors } = await launch(page, 'shadow');
  const ghost = aliensOf(mirror, 'shadow')[0]!;
  await expect(page.locator('#log')).toContainText('◌ Можливий привид — невидимий, доки не вистрілить');
  // до пострілу: тап по його клітинці — не рядок ворога (ADR-0237 п. 4: поза вводом)
  expect(ghost.revealed, 'на старті привид не розкритий').not.toBe(true);
  await tap(page, ghost.pos);
  // без вибраного бійця тап по ворогу дав би його рядок; по невидимому привиду — як по порожній клітинці (аудит PR #720)
  await expect(page.locator('#binfo')).toHaveText('Спершу виберіть свого оперативника — на полі або карткою загону.');
  await page.keyboard.press('Escape');
  const isUnveil = (e: CoreMirror['state']['log'][number]): boolean => e.type === 'unveil' && e.unitId === ghost.id;
  await turnsUntil(page, mirror, CREATURES.shadow.turn, isUnveil);
  await expect(page.locator('#bturn')).toContainText('◌ ' + ghost.name + ' вистрілив із невидимості');
  await expect(page.locator('#log')).toContainText('◌ ' + ghost.name + ' стріляє з невидимості');
  // розкритий — видно до кінця бою (рішення власника «Видна до кінця + брифінг»): тап — його рядок
  expect(mirror.sees(ghost), 'розкритий привид у полі зору').toBe(true);
  await tap(page, ghost.pos);
  await expect(page.locator('#binfo')).toContainText(infoHead(ghost));
  expect(errors).toEqual([]);
});

test('п36.3: заклинач — «Оберіг» своєму поглинає влучання; загін — як у дзеркалі', async ({ page }) => {
  const { mirror, errors } = await launch(page, 'caster');
  const caster = aliensOf(mirror, 'caster')[0]!;
  const isWard = (e: CoreMirror['state']['log'][number]): boolean => e.type === 'ward' && e.unitId === caster.id;
  const events = await turnsUntil(page, mirror, CREATURES.caster.turn, isWard);
  const ward = events.find(isWard)!;
  if (ward.type !== 'ward') throw new Error('не «Оберіг»');
  expect(ward.amount).toBe(WARD_AMOUNT);
  const target = mirror.state.units.find((u) => u.id === ward.targetId)!;
  expect(target.side, '«Оберіг» — своєму').toBe('alien');
  expect(target.ward, 'на цілі — запас «Оберегу»').toBe(WARD_AMOUNT);
  // журнал: заклинач і ціль — іменем, якщо їх видно, інакше «ворог» (обох не видно — рядка немає)
  const nm = (u: Unit): string => (mirror.sees(u) ? u.name : 'ворог');
  expect([mirror.sees(caster), mirror.sees(target)], 'видимість заклинача й цілі — як у скані').toEqual([false, true]);
  await expect(page.locator('#log')).toContainText('◈ ' + nm(caster) + ' ставить «Оберіг» на ' + nm(target) + ' (' + WARD_AMOUNT + ')');
  // заклинач ховається поза оглядом бійців (ADR-0237 п. 2), тож його меню тут не відкрити (рядок меню — vitest
  // enemy-menu.test.ts); зате ціль «Оберегу» видно — постріли загону по ній: перше влучання поглинає «Оберіг»
  let absorbed: Extract<CoreMirror['state']['log'][number], { type: 'ward_hit' }> | undefined;
  for (let n = 0; n < 4 && absorbed === undefined; n++) {
    const shot = mirror.shotOption('snap', (x) => x.id === target.id);
    expect(shot, 'боєць із пострілом по цілі «Оберегу»').not.toBeNull();
    const from = mirror.state.log.length;
    await tap(page, shot!.shooter.pos);
    await page.locator('#btn-snap').click();
    await tap(page, target.pos); // перший тап — шанс
    await tap(page, target.pos); // повторний — постріл
    mirror.shoot(shot!, 'snap');
    absorbed = mirror.state.log.slice(from).find((e) => e.type === 'ward_hit') as typeof absorbed;
  }
  expect(absorbed, 'влучання в ціль поглинув «Оберіг»').toBeDefined();
  const rest = absorbed!.left > 0 ? ', лишилось ' + absorbed!.left : ' — розбито';
  await expect(page.locator('#log')).toContainText('◈ «Оберіг» ' + target.name + ' поглинув ' + absorbed!.absorbed + rest);
  await tap(page, target.pos);
  await expect(page.locator('#binfo')).toContainText(infoHead(target)); // HP цілі — як у дзеркалі
  expect(errors).toEqual([]);
});
