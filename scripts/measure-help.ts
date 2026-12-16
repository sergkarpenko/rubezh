// scripts/measure-help.ts — гейт висоти «Як грати» до PR (Т.278; уроки Т.260, Т.276, Т.277 — docs/agents/ui.md):
// висота `#help-screen .help-box` на кожній вкладці проти гейта e2e «вікно − 32 px» (на 768 px — 736; скрипт
// міряє всі вкладки (з п30.5 — сім) на обох вікнах — суворіше за e2e, де на 1366 × 768 — «Основи», «Бій» і «Сюжет»),
// верх смуги вкладок (не має стрибати між вкладками, ADR-0206) і число рядків вкладок (264 (в): на 320 px — два; з п30.5 — сім вкладок).
// Швидше за прогін e2e (≈ 5–10 с). Поза npm test і test:e2e. Запуск із кореня клону
// (збірка — `npm run build && npx vite preview --port 4175 --strictPort`):
//   E2E_CHROME=/шлях/до/chrome node scripts/run-ts.mjs scripts/measure-help.ts <адреса> [inter] [WxH ...]
// Без WxH — вікна гейтів e2e: 1366 × 768 і 1024 × 768; гейт рахується лише для них, інші вікна — довідково.
// Код виходу 1 — на вікні гейта вкладка вища за гейт чи смуга вкладок стрибає; 2 — помилка аргументів;
// 3 — сторінка не відкрилась чи немає `.help-box` (адреса, збірка).
// Шрифт — як у e2e: DejaVu Sans (e2e/fonts.conf, ADR-0139); inter — шрифт системи без конфіга.
import { launchChrome } from './launch-chrome';

const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('.ts')) + 1).filter((a) => a !== '--');
const url = args[0];
const sizeArgs = args.slice(1).filter((a) => /^\d+x\d+$/.test(a));
if (!url || args.slice(1).some((a) => a !== 'inter' && !/^\d+x\d+$/.test(a))) {
  console.error('Використання: node scripts/run-ts.mjs scripts/measure-help.ts <адреса> [inter] [WxH ...]');
  process.exit(2);
}
const GATED: [number, number][] = [
  [1366, 768],
  [1024, 768],
];
const sizes: [number, number][] = sizeArgs.length ? sizeArgs.map((s) => s.split('x').map(Number) as [number, number]) : GATED;
const TABS = ['basics', 'battle', 'growth', 'city', 'story', 'decisions', 'foes']; // п30.5: «Рішення»

const browser = await launchChrome({ inter: args.includes('inter') });
let bad = 0;
let failed = false;
console.log('вікно\tвкладка\tвисота\tгейт\tверх вкладок\tрядів вкладок');
try {
  for (const [w, h] of sizes) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'uk-UA' });
    const page = await ctx.newPage();
    // картки навчання й сюжету не потрібні: «Як грати» першого запуску відкривається сама (свіжий контекст)
    await page.addInitScript(() => {
      localStorage.setItem('rubezh.settings.tutorial', 'off');
      localStorage.setItem('rubezh.settings.story', 'off');
    });
    await page.goto(url);
    await page.locator('#help-screen .help-box').waitFor({ state: 'visible' });
    const gated = GATED.some(([gw, gh]) => gw === w && gh === h);
    const gate = h - 32;
    const tops = new Set<number>();
    for (const id of TABS) {
      await page.locator(`#btn-help-tab-${id}`).click();
      const m = await page.evaluate(() => {
        const box = document.querySelector<HTMLElement>('#help-screen .help-box')!.getBoundingClientRect();
        const tabs = [...document.querySelectorAll<HTMLElement>('#help-screen .help-tabs button')];
        return {
          h: Math.round(box.height),
          top: Math.round(document.querySelector<HTMLElement>('#help-screen .help-tabs')!.getBoundingClientRect().top),
          rows: new Set(tabs.map((b) => Math.round(b.getBoundingClientRect().top))).size,
        };
      });
      tops.add(m.top);
      const over = gated && m.h > gate;
      if (over) bad++;
      console.log(`${w}×${h}\t${id}\t${m.h}${over ? ' !' : ''}\t${gated ? gate : '—'}\t${m.top}\t${m.rows}`);
    }
    if (tops.size > 1) {
      if (gated) bad++;
      console.log(`${w}×${h}: смуга вкладок стрибає — ${[...tops].join(' / ')} px`);
    }
    await ctx.close();
  }
} catch (e) {
  failed = true;
  console.error(`сторінка не відкрилась чи немає «Як грати»: ${(e as Error).message.split('\n')[0]}`);
} finally {
  await browser.close();
}
if (failed) process.exit(3);
if (bad) console.error(`порушень гейта: ${bad}`);
process.exit(bad ? 1 : 0);
