// Т.431 (п43.6, урок Т.420): правило лінту `local/no-shadow-fn` — локальне ім'я не затінює
// функцію зовнішньої області. Перевіряємо через ESLint з конфігом репозиторію: так тест ловить
// і саме правило (`scripts/eslint-no-shadow-fn.mjs`), і його підключення в `eslint.config.js`.
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint();

async function shadows(code: string): Promise<string[]> {
  // Т.503: ім'я тесту — поза блоком лінту з типами (у проєкті tsconfig уявного файла немає, projectService дав би помилку розбору)
  const [r] = await eslint.lintText(code, { filePath: 'src/__no-shadow-fn__.test.ts' });
  return r.messages.filter((m) => m.ruleId === 'local/no-shadow-fn').map((m) => m.message.slice(1, m.message.indexOf('»')));
}

describe('Т.431: правило лінту проти затінення функцій', () => {
  it('випадок Т.420: локальна const у блоці ініціалізації з іменем функції модуля', async () => {
    const code = `export function overlayOpen(): boolean { return true; }
{
  const overlayOpen = document.querySelector('.ov') !== null;
  document.addEventListener('keydown', () => { if (overlayOpen) return; });
}
`;
    expect(await shadows(code)).toEqual(['overlayOpen']);
  });

  it('стрілкова функція модуля, параметр стрілки, вкладена функція й викликаний імпорт', async () => {
    const code = `import { accuse } from './betrayal';
export const k = (x: number): string => String(x);
export function outer(): void {
  function place(): void {}
  const list = [1].map((k) => k + 1);
  { const place = 3; void place; }
  void list;
  place();
}
export function f(rs: string[]): unknown { accuse(rs[0]); return rs.map((accuse) => ({ accuse })); }
declare function q(): void;
export function r(): void { const q = 1; void q; }
`;
    expect(await shadows(code)).toEqual(['k', 'place', 'accuse', 'q']);
  });

  it('не чіпає: змінну, не функцію; невикликаний імпорт; ім’я виразу функції; сусідні області', async () => {
    const code = `import { CELL } from './c';
const b = 1;
export const g = function g(): number { return b; };
export function h(): number { const b = 2; const CELL = 3; return b + CELL; }
export function u(): void { const v = (): void => {}; v(); }
export function w(): void { const v = 1; void v; }
export function y<h>(x: h): h { type u = number; interface g { a: u } const z: g = { a: 1 }; void z; return x; }
void CELL;
`;
    expect(await shadows(code)).toEqual([]);
  });
});
