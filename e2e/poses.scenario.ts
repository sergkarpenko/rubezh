// Т.712 (п74.5, ADR-0349): нові пози зі спини й обличчям у зібраній грі. Юніт-тести (`src/render.aim.test.ts`) звіряють
// вибір кадру на підмінених аркушах; тут — справжні: аркуш `units-poses.webp` зі збірки і бої через інтерфейс.
// Дзеркало ядра (`CoreMirror`, ADR-0080) веде ту саму партію в Node, а сторінка записує кадри аркуша поз і лінії
// трасерів на канві бою. Який кадр і звідки промінь — рахує тест з позицій дзеркала й кутів ADR-0349 п. 3, а не
// `src/unit-aim.ts`; з ядра відображення — лише геометрія клітинки (`unitFrameOrigin`, `UNIT_TORSO_DY`, `nearestFoe`).
// Т.714 (ADR-0350): так само — оперативник навприсядки, аркуш `operative-poses.webp`; Т.715 (ADR-0351) — і кидок гранати.
// Кути — «вгору» й «униз» тут означають «не далі ніж 11° від вертикалі». «Менше руху»: трасер без віддачі й у повну
// довжину, фігура без дихання — кадри й дуло точні.
import { expect, test, type Page } from '@playwright/test';
import operativeReport from '../scripts/assets/operative-t714-report.json' with { type: 'json' };
import posesReport from '../scripts/assets/poses-t709-report.json' with { type: 'json' };
import { nearestFoe, UNIT_TORSO_DY, unitFigure, unitFrameOrigin } from '../src/core/render-core';
import {
  coverOf,
  distance,
  hasLineOfSight,
  hiddenFrom,
  throwGrenade,
  throwSmoke,
  VISION_RANGE,
  type Unit,
  type Vec2,
} from '../src/core/combat';
import { throwWeb } from '../src/core/loot';
import { findPath, pathApCost } from '../src/core/map';
import { deserializeParty } from '../src/core/save';
import { scenarioParty, scenarioSave, type ScenarioId } from '../src/core/scenarios';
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
      return {
        size: [img.width, img.height],
        filled: Array.from({ length: rows }, (_, row) => [0, 1, 2, 3].map((col) => solid(cell(col, row)))),
        // пікселі в квадраті 9 × 9 довкола дула, де «постріл» не такий, як «наготові», — тобто спалах саме там
        flash: looks.map(({ row, points }) =>
          points.map(([mx, my], side) => {
            const idle = cell(side * 2, row);
            const fire = cell(side * 2 + 1, row);
            let near = 0;
            for (let y = my! - 4; y <= my! + 4; y++)
              for (let x = mx! - 4; x <= mx! + 4; x++) {
                const i = (y * frame + x) * 4;
                const inside = x >= 0 && x < frame && y >= 0 && y < frame;
                if (inside && [0, 1, 2, 3].some((c) => Math.abs(idle[i + c]! - fire[i + c]!) > 64)) near++;
              }
            return near;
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
    for (const [side, near] of sheet.flash[i]!.entries())
      expect(near, `${k}, ${side === 0 ? 'спина' : 'обличчя'}: спалах «пострілу» — біля дула`).toBeGreaterThanOrEqual(20);
  });
});

test('Т.714, Т.715: аркуш оперативника зі збірки — навприсядки, замах і «кинув» боком, спиною й обличчям, ступні на рядку «стій»', async ({
  page,
}) => {
  await page.goto('./');
  const url = await page.waitForFunction(() =>
    performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .find((n) => /operative-poses[^/]*\.webp$/.test(n))
  );
  const sheet = await page.evaluate(
    async ([src, frame]) => {
      const img = new Image();
      img.src = src as string;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const f = frame as number;
      // рядки кадру, де є фігура: верхній і наступний за нижнім
      const rows = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
        const d = ctx.getImageData((i % 3) * f, Math.floor(i / 3) * f, f, f).data;
        const ys = Array.from({ length: f }, (_, y) => y).filter((y) =>
          Array.from({ length: f }, (_, x) => d[(y * f + x) * 4 + 3]!).some((a) => a > 128)
        );
        return [ys[0]!, ys.at(-1)! + 1];
      });
      return { size: [img.width, img.height], rows };
    },
    [(await url.jsonValue()) as string, FRAME] as const
  );
  expect(sheet.size, '3 стовпці (бік, спина, обличчя) × 3 ряди (навприсядки, замах, «кинув»)').toEqual([3 * FRAME, 3 * FRAME]);
  const [, top, , bottom] = operativeReport.stand;
  for (const [i, [from, to]] of sheet.rows.entries()) {
    expect(Math.abs(to! - PAD - bottom!), `кадр ${i}: ступні`).toBeLessThanOrEqual(1);
    const height = (to! - from!) / (bottom! - top!);
    if (i < 3) expect(height, `кадр ${i}: нижчий, ніж стоячи`).toBeLessThan(0.85);
    else expect(height, `кадр ${i}: кидає стоячи`).toBeGreaterThan(0.94);
  }
});

// --- бої ---

type Act = { t: 'end' } | { t: 'move'; u: string; x: number; y: number } | { t: 'shot'; u: string; f: string; mode: 'snap' | 'aimed' };

interface Log {
  frames: string[]; // «ряд:стовпець:x,y» — кадри аркуша поз на канві бою
  mirrored: string[]; // ті з них, що намальовані дзеркально
  aims: string[]; // «ряд:стовпець:x,y» — кадри чинного аркуша довернутих поз (`units-aim`)
  low: string[]; // так само — оперативник навприсядки (`operative-poses`, Т.714)
  lines: number[][]; // відрізки товщиною 2 з двох точок: [x0, y0, x1, y1]
  last: number; // час останнього малювання на канві бою
}

// Запис малювання канви бою: кадри аркуша поз і двоточкові лінії (трасер)
async function record(page: Page): Promise<void> {
  await page.addInitScript(
    ([frame, pad, k, cell]) => {
      const log: Log = { frames: [], mirrored: [], aims: [], low: [], lines: [], last: 0 };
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
      wrap('drawImage', (c, args) => {
        log.last = performance.now();
        const [img, sx, sy, , , dx, dy] = args as unknown as [HTMLImageElement, number, number, number, number, number, number];
        const sheet = /(units-poses|units-aim|operative-poses)[^/]*\.webp/.exec(img.src ?? '')?.[1];
        if (sheet === undefined) return;
        // куди кадр ліг — клітинка юніта (кадр атласа: кут на cx − 34, cy + 19 − 68 · 93/96; поле pad)
        const cx = (dx + pad! * k! + 34 - cell! / 2) / cell!;
        const cy = (dy + pad! * k! - Math.round(cell! / 2 + 19 - (68 * 93) / 96)) / cell!;
        const id = `${sy / frame!}:${sx / frame!}:${+cx.toFixed(2)},${+cy.toFixed(2)}`;
        if (sheet === 'units-aim') log.aims.push(id);
        else if (sheet === 'operative-poses') log.low.push(id);
        else log.frames.push(id);
        if (sheet === 'units-poses' && c.getTransform().a < 0) log.mirrored.push(id);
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
    log.mirrored.length = 0;
    log.aims.length = 0;
    log.low.length = 0;
    log.lines.length = 0;
  });

// анімації дії відтворені: канва бою 0,9 с не малювалась (утримання кадру пострілу, 0,4 с, теж минуло) — і на двох
// опитуваннях поспіль, щоб затримка потоку посеред анімації не зійшла за тишу
const still = async (page: Page): Promise<void> => {
  await page.waitForFunction(
    () => {
      const w = window as unknown as { poses: Log; quiet?: number };
      w.quiet = performance.now() - w.poses.last > 900 ? (w.quiet ?? 0) + 1 : 0;
      return w.quiet >= 2;
    },
    undefined,
    { timeout: 60_000, polling: 300 }
  );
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
// вигляди з чинною довернутою позою «наготові» (ADR-0347 п. 4): матка, Вартовий і Аватар стоять боком
const AIM_READY = ['player', 'demon', 'golem', 'shadow', 'caster', 'cultist', 'blinker', 'weaver'];
// чинний аркуш `units-aim`: крок кута по 22,5°, стовпці «постріл» — крок + 4, «наготові» — ще + 9
const aimKey = (row: number, from: Vec2, to: Vec2, fire: boolean, at: Vec2): string | null => {
  const step = Math.round(Math.atan2(from.y - to.y, Math.abs(to.x - from.x)) / (Math.PI / 8));
  return step === 0 ? null : `${row}:${step + 4 + (fire ? 0 : 9)}:${at.x},${at.y}`;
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

// Т.714 (ADR-0350): оперативник навприсядки — клітинка прикрита від кожного видимого ворога, що дістає її пострілом
function inCover(mirror: CoreMirror, u: Unit, foes: Unit[]): boolean {
  const st = mirror.state;
  if (st.cover !== true || u.side !== 'player' || u.turret === true || unitFigure(u) !== undefined) return false;
  const threats = foes.filter(
    (f) =>
      f.kind !== 'caster' &&
      f.weapon.range > 1 &&
      distance(f.pos, u.pos) <= f.weapon.range &&
      hasLineOfSight(st, f.pos, u.pos, 'player', u.pos)
  );
  return threats.length > 0 && threats.every((f) => coverOf(st.map, u.pos, f.pos) !== 'none');
}

// Т.749 (ADR-0361): за ким юніт стежить — у кого стріляв чи хто останнім стріляв у нього (смертельний постріл — ні), доки
// той видимий і сам не ходив. `upTo` — скільки подій журналу вже враховано: хто зник з очей, забутий назавжди.
interface Watch {
  by: Map<string, string>;
  shotBy: Map<string, string>; // лише ті, хто стріляв у нього, — для позначки `turned`
  upTo: number;
}
const posAt = (mirror: CoreMirror, id: string, at: number): Vec2 => {
  for (const m of mirror.state.log.slice(at)) if ((m.type === 'move' || m.type === 'blink') && m.unitId === id) return m.from;
  return mirror.state.units.find((u) => u.id === id)!.pos;
};
function follow(mirror: CoreMirror, watch: Watch): void {
  const st = mirror.state;
  for (let i = watch.upTo; i < st.log.length; i++) {
    const e = st.log[i]!;
    if (e.type === 'move') {
      watch.by.delete(e.unitId);
      watch.shotBy.delete(e.unitId);
    }
    if (e.type !== 'shot') continue;
    watch.by.set(e.shooterId, e.targetId);
    watch.shotBy.delete(e.shooterId);
    const before = st.log[i - 1];
    if (before?.type === 'death' && before.unitId === e.targetId) continue; // смертельний
    // постріл з туману (край туману — ADR-0361 п. 4) — у юніт-тестах; трапився тут — перепідібрати рядок дій
    const d = distance(posAt(mirror, e.shooterId, i), posAt(mirror, e.targetId, i));
    expect(d, `${e.shooterId} → ${e.targetId}: стрілець у межах огляду`).toBeLessThanOrEqual(st.map.vision ?? VISION_RANGE);
    watch.by.set(e.targetId, e.shooterId);
    watch.shotBy.set(e.targetId, e.shooterId);
  }
  watch.upTo = st.log.length;
}

// Стійка після анімацій (ADR-0347, ADR-0349 п. 4): юніт стежить за своїм ворогом (`follow`), інакше — за найближчим
// видимим; рівно вгорі чи внизу — кадр «наготові» аркуша поз
function standing(mirror: CoreMirror, covered: Set<string>, watch: Watch): { poses: string[]; aims: string[]; low: string[] } {
  const st = mirror.state;
  const seen = mirror.seen();
  follow(mirror, watch);
  const watched = watch.by;
  const poses: string[] = [];
  const aims: string[] = [];
  const low: string[] = [];
  const live = st.units.filter((u) => u.alive);
  for (const u of live) {
    const all = live.filter((f) => f.side !== u.side);
    const foes = u.side === 'alien' ? all : all.filter((f) => alienSeen(mirror, f, seen));
    if (!foes.some((f) => f.id === watched.get(u.id))) watched.delete(u.id);
    if (u.side === 'alien' && !alienSeen(mirror, u, seen)) continue;
    const row = rowOf(u);
    const closest =
      foes.length === 0
        ? undefined
        : foes[
            nearestFoe(
              u.pos,
              foes.map((f) => f.pos)
            )
          ]!;
    const t = foes.find((f) => f.id === watched.get(u.id)) ?? closest;
    const side = t === undefined ? null : vertical(u.pos, t.pos);
    // найближчий ворог — у тумані, рівно вгорі чи внизу, а видимі дають інший вигляд: поза мусить бути за видимими
    if (u.side === 'player' && all.length > 0) {
      const near =
        all[
          nearestFoe(
            u.pos,
            all.map((f) => f.pos)
          )
        ]!;
      const hid = vertical(u.pos, near.pos);
      if (!alienSeen(mirror, near, seen) && hid !== null && hid !== side) covered.add('fog');
    }
    if (row === undefined || t === undefined) continue;
    if (inCover(mirror, u, foes)) {
      low.push(`0:${side === 'back' ? 1 : side === 'front' ? 2 : 0}:${u.pos.x},${u.pos.y}`);
      covered.add(`crouch ${side ?? 'side'}`);
      continue;
    }
    const ready = (to: Vec2): string | null => (AIM_READY.includes(lookOf(u)) ? aimKey(row, u.pos, to, false, u.pos) : null);
    // Т.749: кадр саме за стрільцем, а не за найближчим, — звірка бачить поворот на постріл
    if (t.id === watch.shotBy.get(u.id) && (vertical(u.pos, closest!.pos) !== side || ready(closest!.pos) !== ready(t.pos)))
      covered.add('turned');
    if (side === null) {
      const aim = ready(t.pos);
      if (aim !== null) aims.push(aim);
      continue;
    }
    poses.push(key(row, side, false, u.pos));
    covered.add(`stand ${u.side} ${lookOf(u)} ${side}`);
  }
  return { poses: poses.sort(), aims, low: low.sort() };
}

// Постріли дії: кадр «постріл» і дзеркало аркуша поз, початок променя з дула — лише вгору й униз; решта кутів —
// чинний кадр `units-aim`
interface Shot {
  frame: string;
  end: number[];
  muzzles: { mirrored: boolean; at: Vec2 }[]; // з яким дзеркалом кадр і звідки тоді промінь
}
function shots(mirror: CoreMirror, from: number, before: Map<string, Vec2>, covered: Set<string>): { poses: Shot[]; aims: string[] } {
  const poses: Shot[] = [];
  const aims: string[] = [];
  const at = new Map(before);
  const seen = mirror.seen();
  const batch = mirror.state.log.slice(from);
  for (const e of batch) {
    if (e.type === 'move' || e.type === 'blink') at.set(e.unitId, e.to); // мерехтун стрибає подією blink
    if (e.type !== 'shot') continue;
    const u = mirror.state.units.find((x) => x.id === e.shooterId)!;
    const t = at.get(e.targetId) ?? mirror.state.units.find((x) => x.id === e.targetId)!.pos;
    const s = at.get(u.id) ?? u.pos;
    const row = rowOf(u);
    if (row === undefined || (u.side === 'alien' && !seen.has(s.x + ',' + s.y))) continue;
    const side = vertical(s, t);
    if (side === null) {
      const aim = aimKey(row, s, t, true, s);
      if (aim !== null) {
        aims.push(aim);
        covered.add('aside');
      }
      continue;
    }
    covered.add(`fire ${u.side} ${lookOf(u)} ${side}`);
    // ціль рівно над чи під — бік лишається попереднім, тож дзеркало — будь-яке; інакше — за боком цілі
    const native = u.side === 'player' ? 1 : -1;
    const flips = t.x === s.x ? [false, true] : [Math.sign(t.x - s.x) !== native];
    poses.push({
      frame: key(row, side, true, s),
      end: [t.x * CELL + CELL / 2, t.y * CELL + CELL / 2 - UNIT_TORSO_DY],
      muzzles: flips.map((f) => ({ mirrored: f, at: muzzle(u, side, s, f) })),
    });
  }
  return { poses, aims };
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
  const watch: Watch = { by: new Map(), shotBy: new Map(), upTo: 0 };
  await expect(page.locator('#battle-panel')).toBeVisible();
  const check = async (label: string): Promise<void> => {
    await still(page);
    await page.keyboard.press('Escape'); // вибір і зведення не повертають бійця за прицілом
    await page.mouse.move(0, 0);
    const want = standing(mirror, covered, watch);
    const redraw = (): Promise<Log> =>
      page.evaluate(() => {
        const log = (window as unknown as { poses: Log }).poses;
        log.frames.length = 0;
        log.aims.length = 0;
        log.low.length = 0;
        window.dispatchEvent(new Event('resize')); // перемальовка без дії гравця
        return log;
      });
    await expect.poll(async () => [...new Set((await redraw()).frames)].sort(), { message: label + ': стійка' }).toEqual(want.poses);
    expect([...new Set((await redraw()).low)].sort(), label + ': навприсядки — лише хто в укритті').toEqual(want.low);
    expect((await redraw()).aims, label + ': стійка збоку — чинні кадри').toEqual(expect.arrayContaining(want.aims));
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
    expect(fired, label + ': кадри «постріл» аркуша поз').toEqual([...new Set(want.poses.map((s) => s.frame))].sort());
    expect(log.aims, label + ': постріли збоку — чинні кадри').toEqual(expect.arrayContaining(want.aims));
    for (const s of want.poses) {
      // промінь — з дула саме намальованого кадру: дзеркало беремо з канви
      const drawn = log.mirrored.includes(s.frame);
      const muzzles = s.muzzles.filter((m) => m.mirrored === drawn).map((m) => `${m.at.x},${m.at.y}`);
      const starts = log.lines.filter((l) => l[2] === s.end[0] && l[3] === s.end[1]).map((l) => `${l[0]},${l[1]}`);
      expect(
        starts.some((p) => muzzles.includes(p)),
        `${label}: промінь ${s.frame}${drawn ? ' (дзеркальний)' : ''} — з дула ${muzzles.join(' чи ') || '—'}, є ${starts.join('; ')}`
      ).toBe(true);
    }
    if (mirror.outcome() === 'триває') await check(label);
  }
  return covered;
}

// Дії знайдено перебором по ядру (Т.712): у бою трапляється все, що перелічено в очікуваннях. Правила, ШІ чи склад
// місії змінились і гейт червоний — перепідібрати рядок, не очікування.
const EDGE: readonly Act[] = [
  { t: 'move', u: 's13', x: 16, y: 10 },
  { t: 'end' },
  { t: 'shot', u: 's14', f: 'a2', mode: 'snap' },
  { t: 'move', u: 's12', x: 14, y: 11 },
  { t: 'move', u: 's14', x: 14, y: 14 },
  { t: 'move', u: 's13', x: 14, y: 3 },
  { t: 'end' },
  { t: 'shot', u: 's12', f: 'a1', mode: 'snap' },
  { t: 'move', u: 's14', x: 9, y: 19 },
  { t: 'shot', u: 's12', f: 'a1', mode: 'snap' },
  { t: 'shot', u: 's12', f: 'a1', mode: 'snap' },
  { t: 'shot', u: 's13', f: 'a1', mode: 'snap' },
];

// п88.2 (Т.829, ADR-0376): віха «Перед джерелом» — новий сід, біля Аватара — десять ворогів, серед них «Око» з дальністю 16.
// Його пострілу з туману (`follow`) і пострілу ворога, якого наприкінці ходу вже ніхто не бачить (боєць загинув), дзеркало
// не звіряє, тож перебір відкидає хід із таким пострілом. Ті самі пози, що їх показували три бої, тепер показують чотири.
const FINALE: readonly Act[] = [
  { t: 'move', u: 's30', x: 7, y: 1 },
  { t: 'move', u: 's27', x: 6, y: 6 },
  { t: 'shot', u: 's27', f: 'a12', mode: 'snap' },
  { t: 'move', u: 's11', x: 2, y: 7 },
  { t: 'end' },
  { t: 'shot', u: 's27', f: 'a4', mode: 'snap' },
  { t: 'shot', u: 's27', f: 'a4', mode: 'snap' },
  { t: 'shot', u: 's29', f: 'a2', mode: 'snap' },
  { t: 'shot', u: 's29', f: 'a6', mode: 'snap' },
  { t: 'shot', u: 's27', f: 'a6', mode: 'snap' },
  { t: 'shot', u: 's27', f: 'a1', mode: 'snap' },
  { t: 'end' },
  { t: 'move', u: 's30', x: 15, y: 5 },
];
const FINALE_COVER: readonly Act[] = [
  { t: 'move', u: 's27', x: 10, y: 4 },
  { t: 'move', u: 's11', x: 14, y: 2 },
  { t: 'move', u: 's27', x: 13, y: 4 },
  { t: 'end' },
  { t: 'shot', u: 's11', f: 'a13', mode: 'snap' },
  { t: 'shot', u: 's31', f: 'a8', mode: 'snap' },
  { t: 'shot', u: 's11', f: 'a13', mode: 'snap' },
  { t: 'move', u: 's27', x: 13, y: 12 },
  { t: 'shot', u: 's27', f: 'a6', mode: 'snap' },
  { t: 'shot', u: 's27', f: 'a11', mode: 'snap' },
];
const FINALE_LOW: readonly Act[] = [
  { t: 'move', u: 's29', x: 11, y: 4 },
  { t: 'end' },
  { t: 'shot', u: 's29', f: 'a2', mode: 'snap' },
  { t: 'move', u: 's29', x: 12, y: 8 },
];
const FINALE_FRONT: readonly Act[] = [
  { t: 'move', u: 's29', x: 10, y: 4 },
  { t: 'move', u: 's11', x: 1, y: 6 },
  { t: 'end' },
  { t: 'move', u: 's29', x: 11, y: 11 },
  { t: 'shot', u: 's30', f: 'a7', mode: 'snap' },
  { t: 'move', u: 's11', x: 6, y: 3 },
  { t: 'move', u: 's27', x: 9, y: 1 },
  { t: 'end' },
  { t: 'shot', u: 's31', f: 'a2', mode: 'snap' },
  { t: 'shot', u: 's30', f: 'a6', mode: 'snap' },
  { t: 'shot', u: 's27', f: 'a2', mode: 'snap' },
  { t: 'shot', u: 's11', f: 'a2', mode: 'snap' },
  { t: 'end' },
  { t: 'move', u: 's11', x: 6, y: 6 },
  { t: 'shot', u: 's11', f: 'a11', mode: 'snap' },
  { t: 'shot', u: 's11', f: 'a1', mode: 'snap' },
  { t: 'move', u: 's31', x: 7, y: 5 },
  { t: 'move', u: 's31', x: 7, y: 3 },
  { t: 'end' },
];

test('Т.712: бій — оперативник і демон: стійка й постріл вгору та вниз, збоку — чинні кадри', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await openScenario(page, 'edge');
  const mirror = new CoreMirror(0, 'норма', scenarioParty('edge'));
  await page.locator('#op-probe-probe12 button.mission').click();
  await page.locator('#btn-deploy').click();
  mirror.launch('probe12');
  const covered = await play(page, mirror, EDGE);
  expect([...covered].sort(), 'що трапилось у бою (stand — стійка, crouch — навприсядки, fire — постріл із дулом)').toEqual([
    'aside',
    'crouch front',
    'fire alien demon back',
    'fire alien demon front',
    'fire player player back',
    'fire player player front',
    'fog',
    'stand alien demon back',
    'stand alien demon front',
    'stand player player back',
    'stand player player front',
    'turned',
  ]);
  expect(errors).toEqual([]);
});

for (const [name, acts, poses] of [
  [
    'Аватар і голем стоять і стріляють спиною, оперативник — обличчям до них',
    FINALE,
    [
      'aside',
      'crouch side',
      'fire alien avatar back',
      'fire alien golem back',
      'stand alien avatar back',
      'stand alien golem back',
      'stand player player front',
      'turned',
    ],
  ],
  [
    'оперативник навприсядки обличчям, стріляє вниз; ворог у тумані вигляду не міняє',
    FINALE_COVER,
    [
      'aside',
      'crouch front',
      'crouch side',
      'fire player player front',
      'fog',
      'stand alien golem back',
      'stand alien shadow back',
      'stand player player front',
      'turned',
    ],
  ],
  ['оперативник навприсядки спиною', FINALE_LOW, ['aside', 'crouch back', 'turned']],
  [
    'демон стоїть і стріляє обличчям, оперативник — спиною, стріляє вгору',
    FINALE_FRONT,
    [
      'aside',
      'fire alien demon front',
      'fire player player back',
      'stand alien demon back',
      'stand alien demon front',
      'stand alien golem back',
      'stand player player back',
      'turned',
    ],
  ],
] as const)
  test(`Т.712: фінал — ${name}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await openScenario(page, 'source');
    const mirror = new CoreMirror(0, 'норма', scenarioParty('source'));
    await page.locator('#btn-finale').click();
    await page.locator('#btn-deploy').click();
    mirror.launchFinale();
    const covered = await play(page, mirror, acts);
    expect([...covered].sort(), 'що трапилось у бою (stand — стійка, crouch — навприсядки, fire — постріл із дулом)').toEqual(poses);
    expect(errors).toEqual([]);
  });

// Т.715 (ADR-0351): гранати й шашка — у спорядженні сейва; кидки з місця висадки, ворогів поруч немає
test('Т.715, ADR-0363: кидок гранати, «Димової шашки» й «Тенет» — граната в руці ще в прицілюванні, замах і «кинув» боком, спиною й обличчям', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const save = JSON.parse(scenarioSave('edge')) as { state: { workshop: { equipped: Record<string, object> } } };
  const eq = save.state.workshop.equipped;
  for (const id of ['s13', 's14', 's15']) eq[id] = { armor: false, optics: false, medkit: false, ...eq[id], grenade: true };
  eq.s12 = { ...eq.s12, smoke: true };
  eq.s13 = { ...eq.s13, loot: 'web' };
  const saved = JSON.stringify(save);
  await openScenario(page, 'edge');
  await page.locator('#btn-menu').click();
  await page.locator('#btn-menu-save').click();
  await page.locator('#btn-save-1').click();
  await expect(page.locator('#btn-load-1')).toBeEnabled();
  await page.evaluate((v) => localStorage.setItem('rubezh.save.1', v), saved);
  await page.locator('#btn-load-1').click();
  const closeSave = page.locator('#btn-save-close');
  if (await closeSave.isVisible()) await closeSave.click();
  const mirror = new CoreMirror(0, 'норма', deserializeParty(saved));
  await page.locator('#op-probe-probe12 button.mission').click();
  await page.locator('#btn-deploy').click();
  mirror.launch('probe12');
  await expect(page.locator('#battle-panel')).toBeVisible();
  await still(page);
  for (const [id, to, view, item] of [
    ['s15', { x: 16, y: 12 }, 'back', 'grenade'],
    ['s14', { x: 16, y: 19 }, 'front', 'grenade'],
    ['s13', { x: 14, y: 19 }, 'side', 'grenade'], // рівно діагональ — ще боком
    ['s12', { x: 13, y: 19 }, 'side', 'smoke'],
    ['s13', { x: 13, y: 19 }, 'side', 'web'], // ADR-0363: «Тенета» — тим самим кидком
  ] as const) {
    const u = mirror.state.units.find((x) => x.id === id)!;
    // вибір власника «Близько до вертикалі»: спина чи обличчя — не далі 34° від вертикалі
    const near = Math.atan2(Math.abs(to.x - u.pos.x), Math.abs(to.y - u.pos.y)) <= (34 * Math.PI) / 180;
    expect(near ? (to.y < u.pos.y ? 'back' : 'front') : 'side', `${id}: клітинка для кута`).toBe(view);
    await page.keyboard.press('Escape');
    await page.locator(`#bsquad .sq-card[data-unit="${id}"]`).click();
    await clear(page);
    await page.keyboard.press({ grenade: 'KeyG', smoke: 'KeyD', web: 'KeyT' }[item]);
    // ADR-0363: зведено — граната вже в піднятій руці; клітинки ще немає, тож кут — за ворогом чи збоку
    await expect.poll(async () => (await read(page)).low.some((f) => f.startsWith('1:')), { message: `${id}: граната в руці` }).toBe(true);
    await clear(page);
    await tapTwice(page, mirror, to);
    ({ grenade: throwGrenade, smoke: throwSmoke, web: throwWeb })[item](mirror.state, id, to);
    await still(page);
    const col = { side: 0, back: 1, front: 2 }[view];
    const thrown = [...new Set((await read(page)).low.filter((f) => !f.startsWith('0:')))];
    expect(thrown, `${id}: замах, потім «кинув»`).toEqual([1, 2].map((row) => `${row}:${col}:${u.pos.x},${u.pos.y}`));
  }
  expect(errors).toEqual([]);
});
