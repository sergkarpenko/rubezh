// п19.4 (ADR-0159 п. 5, 15; EARS 8): регіони в UI — дані району (довіра смугою, частка дотації, ангари, «вийшов»)
// і шар мапи геосцени (межі регіонів пунктиром, підпис з довірою). п42.3 (ADR-0281, Р-А): панель «Райони» прибрано —
// дані району показує картка тапом по мапі (src/ui/region-card.ts). Ядро не змінюється (ADR-0002): розклад — REGION_OF / regionOf, довіра —
// party.campaign.regions, частка дотації — dailyAllowance з довірою одного регіону.
// Тексти — рішення власника п19.4 (Т.207, кнопками).

import { REGION_GRID_H, REGION_GRID_W, REGION_IDS, REGION_OF, type RegionId } from '../core/regions';
import { dailyAllowance } from '../core/economy';
import { allowancePct } from '../core/campaign';
import type { Party } from '../core/save';
import { CANVAS_PALETTES, type CanvasPalette } from '../core/canvas-palette';
import { canvasPalette } from '../render';
import { t } from './i18n';
import { GEO_UK } from './i18n/uk/geo';
import { regionName } from './text';

// п21.7 (кандидат 210 б, рішення власника «вийшов» за родом району): статус району, що вийшов, —
// у роді й числі назви поряд («Порт вийшов», «Промзона вийшла», «Шпилі вийшли», «Нетрі вийшли»).
// п55.3а (Т.528): рядки — словник `geo` (`region.out.<id>`); стала — українські рядки (тести), на екрані — outWord.
const ukById = (prefix: 'region.out' | 'region.bonus'): Record<RegionId, string> =>
  Object.fromEntries(REGION_IDS.map((id) => [id, GEO_UK[`${prefix}.${id}`]])) as Record<RegionId, string>;
export const OUT_WORD: Record<RegionId, string> = ukById('region.out');
export const outWord = (id: RegionId): string => t(`region.out.${id}`);

// Колір довіри: висока — ціан «Рубіжу», середня — бурштин, низька — червоний (межі — третини шкали).
// п28.4 (ADR-0231): смуга довіри в картці району (п42.3; була панель «Райони») — кольори теми (змінні src/styles/theme.css); мапа (канва) — trustColor
export function trustCss(trust: number): string {
  return trust >= 70 ? 'rgb(var(--accent))' : trust >= 40 ? 'rgb(var(--action))' : '#ff6b6b';
}

// п31.2 (ADR-0261 п. 2): висока й середня — кольори палітри канви теми (типово — неон, як було); низька — червона
export function trustColor(trust: number, pal: CanvasPalette = CANVAS_PALETTES.neon): string {
  return trust >= 70 ? pal.trustHigh : trust >= 40 ? pal.trustMid : '#ff6b6b';
}

// Частка регіону в дотації за добу: та сама формула ядра, що й для суми (75 × множник × довіра / 400,
// округлено); регіон, що вийшов, — 0. Сума часток може відрізнятися від дотації на 1–2 (округлення).
export function regionShare(party: Party, id: RegionId): number {
  const r = party.campaign.regions[id];
  return r.out ? 0 : dailyAllowance(party.campaign.preset, r.trust, allowancePct(party.campaign)); // п30.2: куратор
}

// Перехоплювачі в ангарі регіону (на базі, у погоні, бою чи ремонті — ангар той самий).
export function fightersIn(party: Party, id: RegionId): number {
  return party.intercept.fighters.filter((f) => f.region === id).length;
}

// п23.2 (ADR-0193, рішення власника «Значок ★ і підказка»): слова бонусу району для підказки рядка.
// п55.3а (Т.528): стала — українські рядки («Як грати» до п55.6), на екрані — bonusText мовою інтерфейсу.
export const BONUS_TEXT: Record<RegionId, string> = ukById('region.bonus');
// п30.3 (ADR-0248): у району-покровителя бонус подвоєний (п30.5, ADR-0250: тексти остаточні)
export const bonusText = (id: RegionId, patron: boolean): string => t(patron ? `region.patronBonus.${id}` : `region.bonus.${id}`);

// п31.3 (ADR-0261 п. 3, макет набору 1): значок союзу — два кільця кольорів теми (акцент і дія), 16 px, біля назви
// району з головою-союзником; підказка — слово чинного рядка («союз»), рядок «Союзники» лишається
export const allyIcon = (): string =>
  '<svg class="rg-ally" width="16" height="16" viewBox="0 0 16 16" role="img" aria-label="' +
  t('region.ally') +
  '"><title>' +
  t('region.ally') +
  '</title>' +
  '<circle cx="5.6" cy="8" r="4.2" fill="none" stroke="rgb(var(--action))" stroke-width="1.8"/>' +
  '<circle cx="10.4" cy="8" r="4.2" fill="none" stroke="rgb(var(--accent))" stroke-width="1.8"/></svg>';

// Прямокутник регіону в клітинках (розклад REGION_OF — прямокутники; перевіряє тест).
export function regionRect(id: RegionId): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = REGION_GRID_W;
  let y0 = REGION_GRID_H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < REGION_GRID_H; y++) {
    for (let x = 0; x < REGION_GRID_W; x++) {
      if (REGION_OF[y][x] !== id) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return { x0, y0, x1, y1 };
}

// Шар мапи: межі між сусідніми клітинками різних регіонів — пунктир; регіон, що вийшов, — темна
// заливка; у верхньому лівому куті регіону — назва і довіра (вийшов — «✗»). Лише відображення.
// п31.2 (ADR-0261 п. 2): межі, назви й плашки — у кольорах палітри канви теми
export function drawRegionsLayer(ctx: CanvasRenderingContext2D, party: Party, cell: number): void {
  const pal = canvasPalette();
  ctx.save();
  for (const id of REGION_IDS) {
    if (!party.campaign.regions[id].out) continue;
    const r = regionRect(id);
    ctx.fillStyle = pal.regionOutFill;
    ctx.fillRect(r.x0 * cell, r.y0 * cell, (r.x1 - r.x0 + 1) * cell, (r.y1 - r.y0 + 1) * cell);
  }
  ctx.setLineDash([6, 5]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = pal.regionBorder;
  ctx.beginPath();
  for (let y = 0; y < REGION_GRID_H; y++) {
    for (let x = 0; x < REGION_GRID_W; x++) {
      const id = REGION_OF[y][x];
      if (x + 1 < REGION_GRID_W && REGION_OF[y][x + 1] !== id) {
        ctx.moveTo((x + 1) * cell, y * cell);
        ctx.lineTo((x + 1) * cell, (y + 1) * cell);
      }
      if (y + 1 < REGION_GRID_H && REGION_OF[y + 1][x] !== id) {
        ctx.moveTo(x * cell, (y + 1) * cell);
        ctx.lineTo((x + 1) * cell, (y + 1) * cell);
      }
    }
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.textBaseline = 'top';
  for (const id of REGION_IDS) {
    const st = party.campaign.regions[id];
    const r = regionRect(id);
    const text = regionName(id) + ' ' + (st.out ? '✗' : st.trust);
    const y = r.y0 * cell + 6;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- мок-контексти тестів measureText не мають (jsdom)
    const w = ctx.measureText(text)?.width ?? text.length * 10;
    // п55.3а (Т.528): довша англійська назва («Industrial Zone 100») не виходить за правий край мапи — підпис зсувається
    // ліворуч; українські підписи вміщаються, x той самий (`(r.x1 + 1) * cell` — правий край району; у Промзони — і край мапи)
    const x = Math.min(r.x0 * cell + 6, (r.x1 + 1) * cell - w - 6);
    ctx.fillStyle = pal.regionLabelBg;
    ctx.fillRect(x - 3, y - 2, w + 6, 23);
    ctx.fillStyle = st.out ? pal.regionOut : trustColor(st.trust, pal);
    ctx.fillText(text, x, y);
  }
  ctx.restore();
}
