// п55.2 (Т.527, ADR-0301 п. 12): храповик перекладу — число рядкових і шаблонних літералів з кирилицею в `src/`
// поза тестами й словниками `uk` (`src/ui/i18n/uk/`). Літерали в позиції типу (`'стартовий' | 'гра'`) — ідентифікатори,
// не текст, і не рахуються; регулярні вирази з кирилицею — рахуються. Число лише спадає: крок, що переносить тексти в словник, записує тут нове (менше);
// новий текст гравця — лише ключем словника (обидві мови). На п55.7 — нуль поза переліком винятків (ідентифікатори
// формату сейва й помилки-інваріанти — перелік додасть п55.7).
import { describe, expect, it } from 'vitest';
import ts from 'typescript';

/** Записане число; змінюється лише вниз (`main` `d7b3f47` — 3 472; п55.2, перші екрани — 3 374; з регулярними виразами — 3 377; п55.3а, геосцена — 3 095; п55.3б–в — 2 848; п55.4а, ефекти, ролі, тулбар, меню на ворогові — 2 621; п55.4б, панель бою й банери результату — 2 409; п55.4в, відмови дій бою кодом — 2 381; п55.4д, підказки вводу бою — 2 205; п55.4г, журнал бою — 2 112; п55.4е, журнал геосцени, фінансів, науки й «Кузні» — 1 934; п55.5а, сюжетні картки й рішення партії — 1 751; п55.5б, навчання, поради, «Наступний крок», віхи сценаріїв — 1 692; п55.6а, «Як грати»: рамка, «Основи», «Бій», «Розвиток» і схеми — 1 431; п55.6б, «Місто», «Сюжет», «Рішення», «Вороги й спорядження» — 1 214; п55.7а, оболонка, журнал `main.ts`, кнопка журналу — 1 190; п55.7б, відмови ядра поза боєм кодом — 1 170). */
const CYRILLIC_LITERALS = 1170;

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

  it('число не росте: новий текст гравця — ключем словника; менше — записати нове число тут', () => {
    const n = Object.entries(SOURCES).reduce((sum, [p, text]) => sum + cyrillicLiterals(p, text).length, 0);
    expect(Object.keys(SOURCES).length).toBeGreaterThan(50);
    expect(n, 'кириличних літералів поза словником uk — ' + n + ', записано ' + CYRILLIC_LITERALS).toBe(CYRILLIC_LITERALS);
  });
});
