#!/usr/bin/env node
// scripts/e2e-shard.mjs — розклад сценаріїв e2e між шардами CI за записаними тривалостями (ADR-0306).
// `playwright --shard` ділить тести суцільними відрізками за кількістю: найдорожчі файли — на початку
// переліку, тож шарди виходили нерівні (Т.560: 855 / 820 / 182 с тестів). Тут — жадібно за тривалістю:
// найдовша одиниця — у найкоротший шард. Одиниця — тест; файл, що оголошує
// `test.describe.configure({ mode: 'default' | 'serial' })` (його тести йдуть по черзі, ADR-0305 п. 3), —
// цілком. Тривалості — e2e/durations.json (секунди за ключем «файл › опис › назва»); тест без запису
// важить як медіана записаних і теж іде в найкоротший на ту мить шард. Перелік тестів — з
// `playwright test --list`, тож кожен тест потрапляє рівно в один шард, хоч би який був запис.
// Розклад детермінований: ті самі тести й запис — ті самі шарди.
//
// Запуск:
//   node scripts/e2e-shard.mjs <усього шардів> <номер, з 1> <файл>  — пише в <файл> перелік шарда для
//       `playwright test --test-list <файл>`, у stdout — зведення (markdown, для GITHUB_STEP_SUMMARY);
//   node scripts/e2e-shard.mjs --record <журнал…>  — переписує e2e/durations.json з журналів джоб CI
//       (`gh api repos/<власник>/<репо>/actions/jobs/<id>/logs > журнал`, усі шарди одного прогону);
//   node scripts/e2e-shard.mjs --self-test  — перевірка розкладу на виписаних випадках.
// Код виходу: 0 — готово; 1 — провал самоперевірки; 2 — не ті аргументи або перелік не скласти.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DURATIONS = `${ROOT}e2e/durations.json`;
const SEP = ' › ';

/** Файл, тести якого мусять іти по черзі на одному воркері, — одиницею розкладу цілком. */
const SERIAL = /describe\.serial\(|describe\.configure\(\s*\{[^}]*\bmode:\s*['"](?:default|serial)['"]/;

/**
 * Розклад тестів між шардами.
 * tests — [{ file, titles }] (file відносно e2e/, titles — описи й назва тесту);
 * serialFiles — Set файлів одиницею цілком; durations — { ключ: секунди }; total — число шардів.
 * Повертає [{ lines, tests, seconds }] — рядки переліку шарда, число тестів, сума тривалостей.
 */
function plan(tests, serialFiles, durations, total) {
  const keys = tests.map((t) => [t.file, ...t.titles].join(SEP));
  for (const [i, t] of tests.entries()) {
    // формат --test-list ділить рядок за «›» (або «>») і обрізає пробіли
    if (t.titles.some((s) => /[›>\r\n]/.test(s) || s !== s.trim() || s === '')) {
      throw new Error(`назва тесту не вміщується в --test-list: ${keys[i]}`);
    }
  }
  if (new Set(keys).size !== keys.length) throw new Error('два тести з однаковим ключем — перелік неоднозначний');
  const known = Object.values(durations)
    .filter((v) => typeof v === 'number')
    .sort((a, b) => a - b);
  const fallback = known.length ? known[Math.floor(known.length / 2)] : 1;
  const weight = (k) => (typeof durations[k] === 'number' ? durations[k] : fallback);

  /** @type {Map<string, { line: string, tests: number, seconds: number }>} */
  const units = new Map();
  for (const [i, t] of tests.entries()) {
    const line = serialFiles.has(t.file) ? t.file : keys[i];
    const u = units.get(line) ?? { line, tests: 0, seconds: 0 };
    u.tests += 1;
    u.seconds += weight(keys[i]);
    units.set(line, u);
  }
  // рядок переліку відбирає всі тести, чий шлях він продовжує: жоден рядок не має бути префіксом іншого
  const lines = [...units.keys()];
  const all = new Set(lines);
  for (const l of lines) {
    const parts = l.split(SEP);
    for (let n = 1; n < parts.length; n++) {
      if (all.has(parts.slice(0, n).join(SEP))) throw new Error(`рядок «${parts.slice(0, n).join(SEP)}» відбере й «${l}»`);
    }
  }

  const shards = Array.from({ length: total }, () => ({ lines: [], tests: 0, seconds: 0 }));
  const order = [...units.values()].sort((a, b) => b.seconds - a.seconds || (a.line < b.line ? -1 : 1));
  for (const u of order) {
    let best = shards[0];
    for (const s of shards) if (s.seconds < best.seconds) best = s;
    best.lines.push(u.line);
    best.tests += u.tests;
    best.seconds += u.seconds;
  }
  return shards;
}

/** Тривалості з журналів репортера list: «✓ N [chromium] › e2e/файл:рядок:кол › … › назва (1.2s|850ms|1.1m)». */
function parseLogs(texts) {
  const out = {};
  // упалий тест (✘) не пишемо: його час — до падіння
  const re = /✓\s+\d+\s+\[[^\]]+\] › (?:e2e\/)?([^:\s]+):\d+:\d+ › (.+) \((\d+(?:\.\d+)?)(ms|s|m)\)\s*$/;
  for (const text of texts) {
    for (const raw of text.split('\n')) {
      const m = re.exec(raw.trimEnd());
      if (!m) continue;
      const scale = { ms: 0.001, s: 1, m: 60 }[m[4]];
      out[`${m[1]}${SEP}${m[2]}`] = Math.round(Number(m[3]) * scale * 10) / 10;
    }
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Тести з `playwright test --list --reporter=json` (extra — ще аргументи, напр. --test-list): [{ file, titles }]. */
function listTests(extra = []) {
  const json = execFileSync('npx', ['playwright', 'test', '-c', 'playwright.e2e.config.ts', '--list', '--reporter=json', ...extra], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const report = JSON.parse(json);
  if (report.errors?.length) throw new Error(`playwright --list: ${report.errors.map((e) => e.message).join('; ')}`);
  const tests = [];
  const walk = (suite, titles) => {
    for (const spec of suite.specs ?? []) {
      for (let i = 0; i < spec.tests.length; i++) tests.push({ file: spec.file, titles: [...titles, spec.title] });
    }
    for (const s of suite.suites ?? []) walk(s, [...titles, s.title]);
  };
  // верхній рівень — файл (його назва вже є у spec.file), далі — описи
  for (const file of report.suites ?? []) walk(file, []);
  return tests;
}

function selfTest() {
  let fails = 0;
  const check = (name, ok) => {
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  };
  const T = (file, ...titles) => ({ file, titles });
  const tests = [T('a.ts', 'довгий'), T('a.ts', 'короткий'), T('b.ts', 'опис', 'x'), T('b.ts', 'опис', 'y'), T('c.ts', 'новий')];
  const dur = { 'a.ts › довгий': 100, 'a.ts › короткий': 10, 'b.ts › опис › x': 40, 'b.ts › опис › y': 40 };
  const s = plan(tests, new Set(), dur, 2);
  check('кожен тест — рівно в одному шарді', s.reduce((n, x) => n + x.tests, 0) === 5 && new Set(s.flatMap((x) => x.lines)).size === 5);
  // 100 → 1-й; 40, 40, 40 (новий — медіана) → 2-й до 120; 10 → 1-й, бо 100 < 120
  check('жадібно: найдовша одиниця — у найкоротший шард', s[0].lines.join('|') === 'a.ts › довгий|a.ts › короткий' && s[0].seconds === 110);
  check('тест без запису важить як медіана (40)', s[1].seconds === 120 && s[1].lines.includes('c.ts › новий'));
  const serial = plan(tests, new Set(['b.ts']), dur, 2);
  check(
    'файл по черзі — одним рядком',
    serial
      .flatMap((x) => x.lines)
      .filter((l) => l.startsWith('b.ts'))
      .join('|') === 'b.ts'
  );
  check('детермінований', JSON.stringify(plan(tests, new Set(), dur, 3)) === JSON.stringify(plan([...tests].reverse(), new Set(), dur, 3)));
  const throws = (f) => {
    try {
      f();
      return false;
    } catch {
      return true;
    }
  };
  check(
    '«›» у назві — помилка',
    throws(() => plan([T('a.ts', 'x › y')], new Set(), {}, 2))
  );
  check(
    'рядок-префікс — помилка',
    throws(() => plan([T('a.ts', 'x'), T('a.ts', 'x', 'y')], new Set(), {}, 2))
  );
  const log = [
    '2026-12-16T22:30:00Z   ✓   1 [chromium] › e2e/a.ts:10:1 › опис › назва (2.5s)',
    '  ✘  2 [chromium] › e2e/b.ts:3:1 › швидкий (850ms)',
    '  ✓  3 [chromium] › e2e/c.ts:7:5 › довгий (1.1m)',
    '      ✓ крок сценарію (1.0s)',
  ].join('\n');
  check(
    'журнал: s, ms, m; без кроків і упалих',
    JSON.stringify(parseLogs([log])) === JSON.stringify({ 'a.ts › опис › назва': 2.5, 'c.ts › довгий': 66 })
  );
  check(
    'файл по черзі: mode не першим ключем і describe.serial',
    SERIAL.test("test.describe.configure({ retries: 0, mode: 'serial' })") &&
      SERIAL.test("test.describe.serial('x', () => {})") &&
      !SERIAL.test("test.describe.configure({ mode: 'parallel' })")
  );
  check(
    'перенос рядка в назві — помилка',
    throws(() => plan([T('a.ts', 'x\ny')], new Set(), {}, 2))
  );
  return fails;
}

const args = process.argv.slice(2);
if (args[0] === '--self-test') {
  process.exit(selfTest() ? 1 : 0);
} else if (args[0] === '--record') {
  if (args.length < 2) {
    console.error('Запуск: node scripts/e2e-shard.mjs --record <журнал…>');
    process.exit(2);
  }
  const durations = parseLogs(args.slice(1).map((f) => readFileSync(f, 'utf8')));
  const n = Object.keys(durations).length;
  if (n === 0) {
    console.error('у журналах немає рядків тестів репортера list');
    process.exit(2);
  }
  // журнали не всіх шардів чи упалі тести — запис неповний: такі тести важитимуть медіаною
  const listed = new Set(listTests().map((t) => [t.file, ...t.titles].join(SEP)));
  const missing = [...listed].filter((k) => !(k in durations)).length;
  const extra = Object.keys(durations).filter((k) => !listed.has(k)).length;
  if (missing || extra) console.warn(`увага: без запису — ${missing} тестів із --list, зайвих ключів — ${extra}`);
  writeFileSync(DURATIONS, `${JSON.stringify(durations, null, 2)}\n`);
  const sum = Object.values(durations).reduce((a, b) => a + b, 0);
  console.log(`e2e/durations.json: ${n} тестів, ${Math.round(sum)} с`);
} else {
  const [total, index] = args.slice(0, 2).map(Number);
  const out = args[2];
  if (!Number.isInteger(total) || !Number.isInteger(index) || total < 1 || index < 1 || index > total || !out) {
    console.error('Запуск: node scripts/e2e-shard.mjs <усього шардів> <номер, з 1> <файл переліку>');
    process.exit(2);
  }
  try {
    const tests = listTests();
    const files = [...new Set(tests.map((t) => t.file))];
    const serialFiles = new Set(files.filter((f) => SERIAL.test(readFileSync(`${ROOT}e2e/${f}`, 'utf8'))));
    const durations = JSON.parse(readFileSync(DURATIONS, 'utf8'));
    const shards = plan(tests, serialFiles, durations, total);
    const mine = shards[index - 1];
    if (mine.tests === 0) throw new Error(`шард ${index}/${total} порожній — тестів ${tests.length}`);
    writeFileSync(out, `${mine.lines.join('\n')}\n`);
    // --test-list не падає, коли рядок нічого не відібрав: звіряємо, що Playwright бере рівно тести шарда
    const picked = listTests([`--test-list=${out}`]).length;
    if (picked !== mine.tests) throw new Error(`перелік шарда відбирає ${picked} тестів замість ${mine.tests}`);
    const unknown = tests.filter((t) => typeof durations[[t.file, ...t.titles].join(SEP)] !== 'number').length;
    console.log(`### e2e ${index}/${total}: ${mine.tests} тестів, ≈ ${Math.round(mine.seconds)} с за записом`);
    console.log(
      `Усі шарди (ADR-0306): ${shards.map((s) => `${s.tests} тестів ≈ ${Math.round(s.seconds)} с`).join(' / ')}; тестів без запису — ${unknown}.`
    );
  } catch (e) {
    console.error(`e2e-shard: ${e.message}`);
    process.exit(2);
  }
}
