// п55.2 (Т.527, ADR-0301 п. 12): храповик перекладу — число рядкових і шаблонних літералів з кирилицею в `src/`
// поза тестами й словниками `uk` (`src/ui/i18n/uk/`). Літерали в позиції типу (`'стартовий' | 'гра'`) — ідентифікатори,
// не текст, і не рахуються; регулярні вирази з кирилицею — рахуються. Число лише спадає: крок, що переносить тексти в словник, записує тут нове (менше);
// новий текст гравця — лише ключем словника (обидві мови). п55.7в (Т.546): поза ядром — нуль, крім ідентифікаторів
// ядра й переліку винятків з причиною; ядро — окреме число, що лише спадає.
import { describe, expect, it } from 'vitest';
import ts from 'typescript';

/** Історія числа (до п55.7в — усе `src/`) (`main` `d7b3f47` — 3 472; п55.2, перші екрани — 3 374; з регулярними виразами — 3 377; п55.3а, геосцена — 3 095; п55.3б–в — 2 848; п55.4а, ефекти, ролі, тулбар, меню на ворогові — 2 621; п55.4б, панель бою й банери результату — 2 409; п55.4в, відмови дій бою кодом — 2 381; п55.4д, підказки вводу бою — 2 205; п55.4г, журнал бою — 2 112; п55.4е, журнал геосцени, фінансів, науки й «Кузні» — 1 934; п55.5а, сюжетні картки й рішення партії — 1 751; п55.5б, навчання, поради, «Наступний крок», віхи сценаріїв — 1 692; п55.6а, «Як грати»: рамка, «Основи», «Бій», «Розвиток» і схеми — 1 431; п55.6б, «Місто», «Сюжет», «Рішення», «Вороги й спорядження» — 1 214; п55.7а, оболонка, журнал `main.ts`, кнопка журналу — 1 190; п55.7б, відмови ядра поза боєм кодом — 1 170; п55.7в — поділ: ядро окремим числом, поза ядром — нуль поза переліком). */

/** Ядро (`src/core/`): українські джерела назв і шаблонів, які інтерфейс перекладає таблицями словника (`core-names.ts`,
 * `uk/rules.ts` будується з `RULE_TEXT`), помилки-інваріанти, бот і формат сейва. Число лише спадає. */
// Історія: п55.7в — 972; п59.2 (Т.581) — 968: +6 («Бронеплити» в каталозі, відмови `equip.armorPlates` і чотири `plates.*`),
// −10 (перевірки «на базі» — функцією `atBase` в `intercept.ts`: 11 літералів → 1); разом −4.
// п59.3 (Т.582, ADR-0315) — 969: +1 (відмова `plates.damaged` — плити лише на цілій машині).
// п63.2 (Т.615, ADR-0323) — 983: +14 (тип інциденту 'уламок' у переліках і гілках ядра, «Мерехтун», тимчасові «Блим» і
// «Розряд», три відмови `shard.*`, помилка «Немає клітинки для уламка»).
const CORE_LITERALS = 983;

/** Ідентифікатори ядра — значення його рядкових типів (стан перехоплювача, результат бою, вид місії й зонда, пресет …):
 * інтерфейс порівнює з ними, текст бере зі словника. */
const IDENTIFIERS: ReadonlySet<string> = new Set([
  'гра',
  'стартовий',
  'погоня',
  'бій',
  'поразка',
  'перемога',
  'триває',
  'евакуйовано',
  'норма',
  'легкий',
  'складний',
  'відступ',
  'далека',
  'середня',
  'впритул',
  'летить',
  'приземлився',
  'збитий',
  'на базі',
  'ремонт',
  "кур'єр",
  'порятунок',
  'оборона',
  'ескорт',
  'диверсія',
  'гніздо',
  'якір',
  'розвідник',
  'збирач',
  'штурм',
  'брама',
  'серце',
  'печать',
  'вилазка',
  'джерело',
  'обряд',
  'ритуал',
  'штурм району',
  'остання оборона',
  'премія',
  'трофеї',
  'довіра',
  'світло',
  'решітка',
  'уламки',
]);

/** Поза ядром і ідентифікаторами — лише ці літерали, з причиною. */
const EXCEPTIONS: Readonly<Record<string, { readonly why: string; readonly texts: readonly string[] }>> = {
  './main.ts': { why: 'помилка-інваріант', texts: ['Партію не створено — дії доступні лише в активній грі'] },
  './render-theme.ts': {
    why: 'помилки-інваріанти',
    texts: ['Піксельний рушій не ініціалізований — виклич initPixelSprites (ADR-0031)', 'Offscreen-канвас без 2d-контексту (ADR-0031)'],
  },
  './ui/dom.ts': { why: 'помилка-інваріант', texts: ['Немає елемента #'] },
  './ui/story-card.ts': { why: 'помилка-інваріант', texts: ['Немає тексту сюжетної картки: '] },
  './ui/portrait.ts': { why: 'формат id техноманта ядра («в<N>»)', texts: ['/^(s|в)(\\d+)$/', 'в'] },
  './ui/text.ts': { why: 'рід українського імені ядра (лише українські рядки)', texts: ['а', 'я', 'Турель', 'Око'] },
  './ui/help-schemes.ts': {
    why: 'закінчення порядкового «доба» — гілка uk',
    texts: ['та', 'ту', 'ша', 'шу', 'га', 'гу', 'тя', 'тю', 'ма', 'му'],
  },
  './ui/music.ts': {
    why: 'назви тем — ідентифікатори (`help.ts` перекладає `trackText`)',
    texts: [
      'Ранок над затокою',
      'Пара над Промзоною',
      'Вогонь на дахах',
      'Неонова затока',
      'Місто під дощем',
      'Розрив',
      // п61.4 (ADR-0318 п. 9): «Як грати» їх не називає — назви лише для тестів
      'Пульс Брами',
      'Дзвони облоги',
      'Світанок',
      'Попіл',
    ],
  },
  './ui/theme.ts': {
    why: 'назви тем — довідка рішення Т.280 (кнопки — `settings.theme.<id>`)',
    texts: ['Неон + латунь', 'Світанок', 'Латунь і пара'],
  },
  './ui/i18n/en/shell.ts': { why: 'назва мови — своєю мовою', texts: ['Мова · Language', 'Українська'] },
  './ui/i18n/de/shell.ts': { why: 'назва мови — своєю мовою (п56.2, ADR-0303 п. 13)', texts: ['Мова · Language', 'Українська'] },
};

const SOURCES = import.meta.glob<string>(['./**/*.ts', '!./**/*.test.ts', '!./ui/i18n/uk/**', '!./**/*.d.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const CYR = /[Ѐ-ӿ]/;

function inType(n: ts.Node): boolean {
  for (let p = n.parent as ts.Node | undefined; p !== undefined; p = p.parent) if (ts.isLiteralTypeNode(p)) return true;
  return false;
}

/** Літерали з кирилицею одного файла; шаблон з підстановками — один літерал (кирилиця — у його власному тексті). */
function cyrillicLiterals(path: string, text: string): string[] {
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const out: string[] = [];
  const visit = (n: ts.Node): void => {
    // регулярні вирази з кирилицею розбирають текст гравця — теж рахуються (аудит PR #939)
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isRegularExpressionLiteral(n)) {
      if (CYR.test(n.text) && !inType(n)) out.push(n.text);
      return;
    }
    if (ts.isTemplateExpression(n)) {
      const parts = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)];
      if (parts.some((p) => CYR.test(p))) out.push(parts.join('${…}'));
      for (const s of n.templateSpans) visit(s.expression);
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

describe('п55.2: храповик кириличних літералів поза словником uk', () => {
  it('рахує рядки й шаблони з кирилицею, не рахує типи й коментарі', () => {
    const src =
      "// коментар\ntype S = 'гра' | 'b';\nconst a = 'так';\nconst b = `x ${'ні'} ${c}`;\nconst d = `й ${b}`;\nconst e = 'ok';\nconst r = /щит/g;";
    expect(cyrillicLiterals('x.ts', src)).toEqual(['так', 'ні', 'й ${…}', '/щит/g']);
  });

  it('ядро: число не росте; менше — записати нове число тут', () => {
    const n = Object.entries(SOURCES)
      .filter(([p]) => p.startsWith('./core/'))
      .reduce((sum, [p, text]) => sum + cyrillicLiterals(p, text).length, 0);
    expect(Object.keys(SOURCES).length).toBeGreaterThan(50);
    expect(n, 'кириличних літералів ядра — ' + n + ', записано ' + CORE_LITERALS).toBe(CORE_LITERALS);
  });

  it('поза ядром — нуль: новий текст гравця — ключем словника (обидві мови); винятки — перелік вище', () => {
    const stray: string[] = [];
    for (const [p, text] of Object.entries(SOURCES)) {
      if (p.startsWith('./core/')) continue;
      const own = EXCEPTIONS[p]?.texts ?? [];
      for (const lit of cyrillicLiterals(p, text)) if (!IDENTIFIERS.has(lit) && !own.includes(lit)) stray.push(p + ': ' + lit);
    }
    expect(stray).toEqual([]);
  });

  it('набір ідентифікаторів не застаріває: кожен ще трапляється поза ядром', () => {
    const used = new Set(
      Object.entries(SOURCES)
        .filter(([p]) => !p.startsWith('./core/'))
        .flatMap(([p, text]) => cyrillicLiterals(p, text))
    );
    for (const id of IDENTIFIERS) expect(used.has(id), id).toBe(true);
  });

  it('перелік винятків не застаріває: кожен літерал переліку ще є у своєму файлі', () => {
    for (const [p, { texts }] of Object.entries(EXCEPTIONS)) {
      const text = SOURCES[p];
      expect(text, p).toBeDefined();
      const found = cyrillicLiterals(p, text ?? '');
      for (const lit of texts) expect(found, p + ': ' + lit).toContain(lit);
    }
  });
});
