// Т.515 (п53.13): увесь CSS гри одним рядком — у порядку каскаду, як його збирає src/styles/index.css.
// Лише для тестів, що звіряють правила текстом (jsdom CSS не розкладає); гра підключає CSS <link> в index.html.
// Файли — через node:fs: імпорт .css (і з ?raw) vitest віддає порожнім рядком (опція test.css), а типів
// Node у src немає (ADR-0107) — тому динамічний імпорт за рядком з описом двох потрібних функцій.
interface Fs {
  readFileSync(path: string, encoding: 'utf8'): string;
  readdirSync(path: string): string[];
}
const FS_MODULE = 'node:fs';
const fs = (await import(/* @vite-ignore */ FS_MODULE)) as Fs;
// тека — import.meta.dirname (vitest): import.meta.url у середовищі jsdom — не шлях файла
const DIR = (import.meta as { dirname?: string }).dirname + '/';
const read = (file: string): string => fs.readFileSync(DIR + file, 'utf8');

/** Імена файлів з `@import` в index.css — у порядку каскаду. */
export const STYLE_FILES: string[] = [...read('index.css').matchAll(/@import '\.\/([\w-]+\.css)';/g)].map((m) => m[1]);

/** Текст файлів STYLE_FILES підряд. */
export const CSS: string = STYLE_FILES.map(read).join('');

/** Усі файли .css теки, крім index.css. */
export const ALL_STYLE_FILES: string[] = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith('.css') && f !== 'index.css')
  .sort();
