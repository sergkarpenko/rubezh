// Т.712 (п74.5, ADR-0349): нові пози зі спини й обличчям у зібраній грі. Юніт-тести (`src/render.aim.test.ts`) звіряють
// вибір кадру на підмінених аркушах; тут — справжні: аркуш `units-poses.webp` зі збірки і два бої через інтерфейс.
// Дзеркало ядра (`CoreMirror`, ADR-0080) веде ту саму партію в Node, а сторінка записує кадри аркуша поз і лінії
// трасерів на канві бою. Очікування — з позицій дзеркала й кутів ADR-0349 п. 3, не з коду гри. «Менше руху»: трасер
// без віддачі й у повну довжину, фігура без дихання — кадри й дуло точні.
import { expect, test, type Page } from '@playwright/test';
import posesReport from '../scripts/assets/poses-t709-report.json' with { type: 'json' };
import { nearestFoe, UNIT_TORSO_DY, unitFrameOrigin } from '../src/core/render-core';
import { hiddenFrom, type Unit, type Vec2 } from '../src/core/combat';
import { findPath, pathApCost } from '../src/core/map';
import { scenarioParty, type ScenarioId } from '../src/core/scenarios';
import { CoreMirror } from './mirror';

type Look = keyof typeof posesReport;
const LOOKS = Object.keys(posesReport) as Look[];
const FRAME = 128; // кадр аркушів поз: кадр атласа 96 і поле 16
const PAD = 16;
const ATLAS = 96;
const DRAW = 68; // кадр атласа на полі, px
const CELL = 48;
const ROWS = 13; // ряди аркуша — порядок AIM_ROWS
// ADR-0349 п. 3: новий кадр, коли ціль не далі ніж 11° від вертикалі (крок кута 4 чи −4)
const VERTICAL_RAD = Math.PI / 16;

test('Т.712: аркуш поз зі збірки — 11 виглядів спиною й обличчям, дуло на спалаху', async ({ page }) => {
  expect(LOOKS.sort(), 'перелік ADR-0349 п. 2').toEqual(
    ['alien', 'avatar', 'blinker', 'caster', 'cultist', 'golem', 'player', 'queen', 'shadow', 'warden', 'weaver'].sort()
  );
  await page.goto('./');
  // аркуш, який вантажить сама гра
  const url = await page.waitForFunction(() =>
    performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .find((n) => /units-poses[^/]*\.webp$/.test(n))
  );
  const sheet = await page.evaluate(
    async ({ src, frame, rows, looks }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const cell = (col: number, row: number): Uint8ClampedArray => ctx.getImageData(col * frame, row * frame, frame, frame).data;
      const solid = (d: Uint8ClampedArray): number => d.filter((v, i) => i % 4 === 3 && v > 128).length;
      const differ = (a: Uint8ClampedArray, b: Uint8ClampedArray): number =>
        a.reduce((n, v, i) => (Math.abs(v - b[i]!) > 64 ? n + 1 : n), 0); // канали пікселів, що різняться
      return {
        size: [img.width, img.height],
        filled: Array.from({ length: rows }, (_, row) => [0, 1, 2, 3].map((col) => solid(cell(col, row)))),
        flash: looks.map(({ row, points }) =>
          points.map(([mx, my], side) => {
            const idle = cell(side * 2, row);
            const fire = cell(side * 2 + 1, row);
            let near = 0; // непрозорі пікселі в радіусі 4 довкола дула кадру «постріл»
            for (let dy = -4; dy <= 4; dy++)
              for (let dx = -4; dx <= 4; dx++) {
                const [x, y] = [mx! + dx, my! + dy];
                if (x >= 0 && x < frame && y >= 0 && y < frame && fire[(y * frame + x) * 4 + 3]! > 128) near++;
              }
            return { near, differ: differ(idle, fire) };
          })
        ),
      };
    },
    {
      src: (await url.jsonValue()) as string,
      frame: FRAME,
      rows: ROWS,
      looks: LOOKS.map((k) => ({
        row: posesReport[k].row,
        points: [posesReport[k].back.muzzle, posesReport[k].front.muzzle].map(([x, y]) => [x! + PAD, y! + PAD]),
      })),
    }
  );
  expect(sheet.size, '4 стовпці (спина, обличчя: «наготові», «постріл»), ряд на вигляд').toEqual([4 * FRAME, ROWS * FRAME]);
  const used = new Set(LOOKS.map((k) => posesReport[k].row));
  sheet.filled.forEach((cells, row) => {
    for (const [col, n] of cells.entries()) {
      if (used.has(row)) expect(n, `ряд ${row}, стовпець ${col}: фігура`).toBeGreaterThan(500);
      else expect(n, `ряд ${row}, стовпець ${col}: вигляд без поз — порожньо`).toBe(0);
    }
  });
  LOOKS.forEach((k, i) => {
    for (const [side, f] of sheet.flash[i]!.entries()) {
      expect(f.near, `${k}, ${side === 0 ? 'спина' : 'обличчя'}: дуло на намальованому`).toBeGreaterThan(10);
      expect(f.differ, `${k}, ${side === 0 ? 'спина' : 'обличчя'}: «постріл» — не «наготові»`).toBeGreaterThan(20);
    }
  });
});

// --- бої ---

type Act = { t: 'end' } | { t: 'move'; u: string; x: number; y: number } | { t: 'shot'; u: string; f: string; mode: 'snap' | 'aimed' };

interface Log {
  frames: string[]; // «ряд:стовпець:x,y» — кадри аркуша поз на канві бою
  lines: number[][]; // відрізки товщиною 2 з двох точок: [x0, y0, x1, y1]
  last: number; // час останнього малювання на канві бою
}

// Запис малювання канви бою: кадри аркуша поз і двоточкові лінії (трасер)
async function record(page: Page): Promise<void> {
  await page.addInitScript(
    ([frame, pad, k, cell]) => {
      const log: Log = { frames: [], lines: [], last: 0 };
      (window as unknown as { poses: Log }).poses = log;
      const proto = CanvasRenderingContext2D.prototype;
      const wrap = (
        name: 'drawImage' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke',
        before: (c: CanvasRenderingContext2D, args: never[]) => void
      ): void => {
        const real = proto[name] as (...args: never[]) => void;
        (proto as unknown as Record<string, unknown>)[name] = function (this: CanvasRenderingContext2D, ...args: never[]) {
          if (this.canvas.id === 'battle') before(this, args);
          real.apply(this, args);
        };
      };
      let path: number[] = [];
      wrap('beginPath', () => (path = []));
      wrap('moveTo', (_c, [x, y]) => path.push(x!, y!));
      wrap('lineTo', (_c, [x, y]) => path.push(x!, y!));
      wrap('stroke', (c) => {
        if (c.lineWidth === 2 && path.length === 4) log.lines.push([...path]);
      });
      wrap('drawImage', (_c, args) => {
        log.last = performance.now();
        const [img, sx, sy, , , dx, dy] = args as unknown as [HTMLImageElement, number, number, number, number, number, number];
        if (!/units-poses/.test(img.src ?? '')) return;
        // куди кадр ліг — клітинка юніта (кадр атласа: кут на cx − 34, cy + 19 − 68 · 93/96; поле pad)
        const cx = (dx + pad! * k! + 34 - cell! / 2) / cell!;
        const cy = (dy + pad! * k! - Math.round(cell! / 2 + 19 - (68 * 93) / 96)) / cell!;
        log.frames.push(`${sy / frame!}:${sx / frame!}:${+cx.toFixed(2)},${+cy.toFixed(2)}`);
      });
    },
    [FRAME, PAD, DRAW / ATLAS, CELL]
  );
}

const read = (page: Page): Promise<Log> => page.evaluate(() => (window as unknown as { poses: Log }).poses);
const clear = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const log = (window as unknown as { poses: Log }).poses;
    log.frames.length = 0;
    log.lines.length = 0;
  });

// анімації дії відтворені: канва бою 0,9 с не малювалась (утримання кадру пострілу, 0,4 с, теж минуло)
const still = async (page: Page): Promise<void> => {
  await page.waitForFunction(() => performance.now() - (window as unknown as { poses: Log }).poses.last > 900, undefined, {
    timeout: 60_000,
  });
};

const lookOf = (u: Unit): string => (u.side === 'player' ? (u.turret === true ? 'turret' : 'player') : (u.kind ?? 'demon'));
// ряд вигляду: демон — ряд «alien»
const rowOf = (u: Unit): number | undefined => {
  const k = lookOf(u) === 'demon' ? 'alien' : lookOf(u);
  return k in posesReport ? posesReport[k as Look].row : undefined;
};
const vertical = (from: Vec2, to: Vec2): 'back' | 'front' | null => {
  if (to.y === from.y || Math.atan2(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) > VERTICAL_RAD) return null;
  return to.y < from.y ? 'back' : 'front';
};
const key = (row: number, side: 'back' | 'front', fire: boolean, at: Vec2): string =>
  `${row}:${(side === 'back' ? 0 : 2) + (fire ? 1 : 0)}:${at.x},${at.y}`;

// дуло кадру «постріл» на полі (ADR-0349 п. 9–10): кадр дзеркалиться за боком, куди юніт дивився
function muzzle(u: Unit, side: 'back' | 'front', from: Vec2, flip: boolean): Vec2 {
  const m = posesReport[(lookOf(u) === 'demon' ? 'alien' : lookOf(u)) as Look][side].muzzle;
  const o = unitFrameOrigin(from.x * CELL + CELL / 2, from.y * CELL + CELL / 2);
  const mx = flip ? ATLAS - m[0]! : m[0]!;
  return { x: o.x + Math.round((mx * DRAW) / ATLAS), y: o.y + Math.round((m[1]! * DRAW) / ATLAS) };
}

const alienSeen = (mirror: CoreMirror, f: Unit, seen: Set<string>): boolean =>
  seen.has(f.pos.x + ',' + f.pos.y) && !hiddenFrom(mirror.state, f, 'player');

// Стійка після анімацій (ADR-0347, ADR-0349 п. 4): юніт стежить за тим, у кого стріляв (доки той видимий і сам не
// ходив), інакше — за найближчим видимим ворогом; рівно вгорі чи внизу — кадр «наготові» аркуша поз
function standing(mirror: CoreMirror, covered: Set<string>): string[] {
  const st = mirror.state;
  const seen = mirror.seen();
  const watched = new Map<string, string>();
  for (const e of st.log) {
    if (e.type === 'shot') watched.set(e.shooterId, e.targetId);
    if (e.type === 'move') watched.delete(e.unitId);
  }
  const out: string[] = [];
  const live = st.units.filter((u) => u.alive);
  for (const u of live) {
    if (u.side === 'alien' && !alienSeen(mirror, u, seen)) continue;
    const all = live.filter((f) => f.side !== u.side);
    const foes = u.side === 'alien' ? all : all.filter((f) => alienSeen(mirror, f, seen));
    const row = rowOf(u);
    // ворог у тумані рівно вгорі чи внизу й ближчий за видимих — кадру спини чи обличчя через нього немає
    if (u.side === 'player' && all.length > 0) {
      const near =
        all[
          nearestFoe(
            u.pos,
            all.map((f) => f.pos)
          )
        ]!;
      if (!alienSeen(mirror, near, seen) && vertical(u.pos, near.pos) !== null) covered.add('fog');
    }
    if (row === undefined || foes.length === 0) continue;
    const t =
      foes.find((f) => f.id === watched.get(u.id)) ??
      foes[
        nearestFoe(
          u.pos,
          foes.map((f) => f.pos)
        )
      ]!;
    const side = vertical(u.pos, t.pos);
    if (side === null) continue;
    out.push(key(row, side, false, u.pos));
    covered.add(`stand ${u.side} ${lookOf(u)} ${side}`);
  }
  return out.sort();
}

// Постріли дії: кадр «постріл» аркуша поз і початок променя з його дула — лише рівно вгору й униз
interface Shot {
  frame: string;
  end: number[];
  starts: Vec2[] | null; // null — початок променя не звіряється (Issue #1220)
}
function shots(mirror: CoreMirror, from: number, before: Map<string, Vec2>, covered: Set<string>): Shot[] {
  const out: Shot[] = [];
  const at = new Map(before);
  const seen = mirror.seen();
  const batch = mirror.state.log.slice(from);
  for (const [i, e] of batch.entries()) {
    if (e.type === 'move' || e.type === 'blink') at.set(e.unitId, e.to); // мерехтун стрибає подією blink
    if (e.type !== 'shot') continue;
    const u = mirror.state.units.find((x) => x.id === e.shooterId)!;
    const t = at.get(e.targetId)!;
    const s = at.get(u.id)!;
    const row = rowOf(u);
    if (row === undefined || (u.side === 'alien' && !seen.has(s.x + ',' + s.y))) continue;
    const side = vertical(s, t);
    if (side === null) {
      covered.add('aside');
      continue;
    }
    covered.add(`fire ${u.side} ${lookOf(u)} ${side}`);
    // Issue #1220 (вада гри, не Фази 74): стрілець, що в тій самій пачці потім іде, дістає трасер з кінцевої клітинки —
    // кадр звіряємо, а дуло в нього — ні. Виправлять — прибрати виняток.
    const walks = batch.slice(i + 1).some((m) => (m.type === 'move' || m.type === 'blink') && m.unitId === u.id);
    if (!walks) covered.add(`ray ${u.side} ${lookOf(u)} ${side}`);
    // ціль рівно над чи під — бік лишається попереднім, тож дзеркало — будь-яке; інакше — за боком цілі
    const native = u.side === 'player' ? 1 : -1;
    const flips = t.x === s.x ? [false, true] : [Math.sign(t.x - s.x) !== native];
    out.push({
      frame: key(row, side, true, s),
      end: [t.x * CELL + CELL / 2, t.y * CELL + CELL / 2 - UNIT_TORSO_DY],
      starts: walks ? null : flips.map((f) => muzzle(u, side, s, f)),
    });
  }
  return out;
}

async function openScenario(page: Page, id: ScenarioId): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('rubezh.settings.story', 'off');
    localStorage.setItem('rubezh.settings.tutorial', 'off');
    localStorage.setItem('rubezh.settings.barks', 'off');
    localStorage.setItem('rubezh.settings.fullBattleLow', '0'); // Т.703: звичайний вигляд — уся мапа в канві
  });
  await record(page);
  await page.goto('./');
  const helpClose = page.locator('#btn-help-close');
  if (await helpClose.isVisible()) await helpClose.click();
  await page.locator('#btn-start-scenarios').click();
  await page.locator(`.scenario-item[data-scenario="${id}"]`).click();
  await expect(page.locator('#geo-panel')).toBeVisible();
}

async function tapTwice(page: Page, mirror: CoreMirror, cell: Vec2): Promise<void> {
  const canvas = page.locator('#battle');
  const box = (await canvas.boundingBox())!;
  const { width, height } = mirror.state.map;
  const position = { x: ((cell.x + 0.5) * box.width) / width, y: ((cell.y + 0.5) * box.height) / height };
  await canvas.click({ position });
  await canvas.click({ position });
}

async function act(page: Page, mirror: CoreMirror, a: Act): Promise<void> {
  const st = mirror.state;
  if (a.t === 'end') {
    await page.locator('#btn-end').click();
    mirror.endPlayerTurn();
    await expect(page.locator('#bturn')).toHaveClass('done', { timeout: 60_000 });
    return;
  }
  await page.keyboard.press('Escape');
  await page.locator(`#bsquad .sq-card[data-unit="${a.u}"]`).click();
  const u = st.units.find((x) => x.id === a.u)!;
  if (a.t === 'move') {
    const cell = { x: a.x, y: a.y };
    const path = findPath(st, u.pos, cell, undefined, mirror.seen())!;
    await tapTwice(page, mirror, cell);
    mirror.move(u, { cell, path, cost: pathApCost(path) });
  } else {
    const target = st.units.find((x) => x.id === a.f)!;
    await page.keyboard.press(a.mode === 'snap' ? 'Digit1' : 'Digit2');
    await tapTwice(page, mirror, target.pos);
    mirror.shoot({ shooter: u, target, chancePct: 0 }, a.mode);
  }
}

// Бій по діях: після кожної — кадри «постріл» і лінії пострілів, далі стійка всіх видимих. Повертає пройдене.
async function play(page: Page, mirror: CoreMirror, acts: readonly Act[]): Promise<Set<string>> {
  const covered = new Set<string>();
  await expect(page.locator('#battle-panel')).toBeVisible();
  const check = async (label: string): Promise<void> => {
    await still(page);
    await page.keyboard.press('Escape'); // вибір і зведення не повертають бійця за прицілом
    await page.mouse.move(0, 0);
    const want = standing(mirror, covered);
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const log = (window as unknown as { poses: Log }).poses;
            log.frames.length = 0;
            window.dispatchEvent(new Event('resize')); // перемальовка без дії гравця
            return [...new Set(log.frames)].sort();
          }),
        { message: label + ': стійка' }
      )
      .toEqual(want);
  };
  await check('старт бою');
  for (const [i, a] of acts.entries()) {
    const label = `дія ${i} (${a.t})`;
    expect(mirror.outcome(), label + ': бій триває').toBe('триває');
    const before = new Map(mirror.state.units.map((u) => [u.id, { ...u.pos }]));
    const from = mirror.state.log.length;
    await clear(page);
    await act(page, mirror, a);
    const want = shots(mirror, from, before, covered);
    await still(page);
    const log = await read(page);
    const fired = [...new Set(log.frames.filter((f) => Number(f.split(':')[1]) % 2 === 1))].sort();
    expect(fired, label + ': кадри «постріл» аркуша поз').toEqual([...new Set(want.map((s) => s.frame))].sort());
    for (const s of want) {
      if (s.starts === null) continue;
      const starts = log.lines.filter((l) => l[2] === s.end[0] && l[3] === s.end[1]).map((l) => `${l[0]},${l[1]}`);
      const muzzles = s.starts.map((m) => `${m.x},${m.y}`);
      expect(
        starts.some((p) => muzzles.includes(p)),
        `${label}: промінь ${s.frame} — з дула (${muzzles.join(' чи ')}), є ${starts.join('; ')}`
      ).toBe(true);
    }
    if (mirror.outcome() === 'триває') await check(label);
  }
  return covered;
}

// Дії знайдено перебором по ядру (Т.712): у бою трапляється все, що перелічено в очікуваннях. Правила, ШІ чи склад
// місії змінились і гейт червоний — перепідібрати рядок, не очікування.
const ASSAULT: readonly Act[] = [
  { t: 'move', u: 's9', x: 11, y: 15 },
  { t: 'end' },
  { t: 'move', u: 's9', x: 8, y: 15 },
  { t: 'move', u: 's8', x: 9, y: 12 },
  { t: 'move', u: 's10', x: 9, y: 17 },
  { t: 'move', u: 's5', x: 10, y: 19 },
  { t: 'shot', u: 's5', f: 'a2', mode: 'snap' },
  { t: 'end' },
  { t: 'shot', u: 's8', f: 'a1', mode: 'snap' },
];

const FINALE: readonly Act[] = [
  { t: 'move', u: 's25', x: 7, y: 6 },
  { t: 'end' },
  { t: 'end' },
  { t: 'move', u: 's24', x: 4, y: 6 },
  { t: 'move', u: 's23', x: 10, y: 5 },
  { t: 'move', u: 's22', x: 11, y: 6 },
  { t: 'move', u: 's21', x: 4, y: 8 },
  { t: 'shot', u: 's24', f: 'a8', mode: 'snap' },
  { t: 'end' },
  { t: 'shot', u: 's23', f: 'a4', mode: 'snap' },
  { t: 'shot', u: 's23', f: 'a3', mode: 'snap' },
  { t: 'move', u: 's23', x: 14, y: 6 },
  { t: 'end' },
  { t: 'shot', u: 's22', f: 'a8', mode: 'aimed' },
];

test('Т.712: бій — оперативник, мерехтун і демон спиною й обличчям, збоку — ні', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openScenario(page, 'assault');
  const mirror = new CoreMirror(0, 'норма', scenarioParty('assault'));
  await page.locator('#op-probe-probe12 button.mission').click();
  await page.locator('#btn-deploy').click();
  mirror.launch('probe12');
  const covered = await play(page, mirror, ASSAULT);
  expect([...covered].sort(), 'що трапилось у бою (stand — стійка, fire — кадр, ray — дуло)').toEqual([
    'aside',
    'fire alien blinker front',
    'fire player player back',
    'fire player player front',
    'ray alien blinker front',
    'ray player player back',
    'ray player player front',
    'stand alien blinker front',
    'stand alien demon back',
    'stand player player back',
    'stand player player front',
  ]);
  expect(errors).toEqual([]);
});

test('Т.712: фінал — Аватар стоїть спиною, як і стріляє; ворог у тумані вигляду не міняє', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openScenario(page, 'source');
  const mirror = new CoreMirror(0, 'норма', scenarioParty('source'));
  await page.locator('#btn-finale').click();
  await page.locator('#btn-deploy').click();
  mirror.launchFinale();
  const covered = await play(page, mirror, FINALE);
  expect([...covered].sort(), 'що трапилось у бою (stand — стійка, fire — кадр, ray — дуло)').toEqual([
    'aside',
    'fire alien avatar back',
    'fire alien golem back',
    'fire player player back',
    'fire player player front',
    'fog',
    'ray alien avatar back',
    'ray alien golem back',
    'ray player player back',
    'ray player player front',
    'stand alien avatar back',
    'stand alien demon back',
    'stand alien demon front',
    'stand alien golem back',
    'stand player player back',
    'stand player player front',
  ]);
  expect(errors).toEqual([]);
});
