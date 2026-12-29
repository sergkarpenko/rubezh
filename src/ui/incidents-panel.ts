// п23.6 (ADR-0195, ADR-0196, ADR-0197): інциденти районів в UI — до п28.2 панель «Інциденти» середньої колонки над
// «Районами» (рішення власника «Панель у середній колонці»: тип, район, залишок вікна, премія, «▶ Запустити
// місію»; без інцидентів панель схована) і шар мапи геосцени (ромб-сигнал з дугою залишку вікна, рішення
// «Кандидати ADR-0192»). Тексти — рішення власника п23.6 (Т.242, кнопками). Ядро не змінюється (ADR-0002):
// перелік — party.campaign.incidents, премія — incidentBonus за пресетом.

import type { Incident, IncidentType } from '../core/incidents';
import { INCIDENT_WINDOW_MINUTES, regionCells } from '../core/incidents';
import { readySoldiers } from '../core/squad';
import type { Party } from '../core/save';
import { drawIncidentSprite, drawRiteSprite } from '../render';
import { t } from './i18n';
import { GEO_UK } from './i18n/uk/geo';

// п55.3а (Т.528): латинська частина ключа словника за типом інциденту (тип ядра — кириличний ідентифікатор сейва)
export const INCIDENT_SLUG = {
  порятунок: 'rescue',
  якір: 'anchor',
  оборона: 'defense',
  ескорт: 'escort',
  гніздо: 'nest',
  диверсія: 'sabotage',
  "кур'єр": 'courier',
  уламок: 'shard', // п63.2 (ADR-0323)
  ретранслятор: 'relay', // п70.2 (ADR-0333)
  заслін: 'cordon', // п84.2 (ADR-0371)
} as const satisfies Record<IncidentType, string>;

// Назва типу в картці й підписі бою; слово типу в рядку журналу.
// п29.4 (ADR-0238; рішення власника «Генератор і техномант»): назви «Оборони» й «Ескорту».
// п29.5 (ADR-0239): «Гніздо»; п33.4 (ADR-0265 п. 7): «Диверсія»; п51.2–п51.3 (ADR-0291): «Кур'єр Розриву».
// п55.3а (Т.528): рядки — словник `geo` (`incident.<slug>`, `incidentWord.<slug>`); сталі — українські рядки для тестів,
// на екрані — incidentTitle й incidentWord мовою інтерфейсу (п55.4е, Т.542).
const ukByType = (prefix: 'incident' | 'incidentWord'): Record<IncidentType, string> =>
  Object.fromEntries(Object.entries(INCIDENT_SLUG).map(([k, slug]) => [k, GEO_UK[`${prefix}.${slug}`]])) as Record<IncidentType, string>;
export const INCIDENT_TITLE: Record<IncidentType, string> = ukByType('incident');
export const INCIDENT_WORD: Record<IncidentType, string> = ukByType('incidentWord');
export const incidentTitle = (type: IncidentType): string => t(`incident.${INCIDENT_SLUG[type]}`);
export const incidentWord = (type: IncidentType): string => t(`incidentWord.${INCIDENT_SLUG[type]}`);

// Залишок вікна, години (крок — пів години, як у рядку зонда «вікно N год»).
export function incidentHoursLeft(inc: Pick<Incident, 'expiresAt'>, minute: number): number {
  return Math.max(0, inc.expiresAt - minute) / 60;
}

// Частка вікна, що лишилась (дуга значка на мапі).
export function incidentShare(inc: Pick<Incident, 'expiresAt'>, minute: number): number {
  return Math.max(0, Math.min(1, (inc.expiresAt - minute) / INCIDENT_WINDOW_MINUTES));
}

// п40.3: прозорість підсвітки району під штурмом — 0,14 і 0,30 через тік (30 хв): пульс з плином часу, на паузі — нерухомо
export function stormAlpha(minute: number): number {
  return Math.floor(minute / 30) % 2 === 0 ? 0.3 : 0.14;
}

export function incidentBtnId(inc: Pick<Incident, 'id'>): string {
  return 'btn-incident-' + inc.id;
}

// Причина вимкненої кнопки запуску (null — можна): ті самі умови, що в «Запустити місію» зонда.
export function incidentBlockReason(party: Party, gameOver: boolean): string | null {
  if (gameOver) return t('ops.lost');
  if (readySoldiers(party.roster).length > 0) return null;
  return party.roster.soldiers.length === 0 ? t('ops.rosterEmpty') : t('ops.allWounded');
}

// п28.2 (ADR-0228 п. 7): рядки інцидентів — у панелі «Операції» під мапою (src/ui/operations-panel.ts); панелі
// «Інциденти» в середній колонці більше немає.

// Шар мапи геосцени: значок кожного активного інциденту в його клітинці (видно без радара, ADR-0195).
// п30.5 (ADR-0250; рішення власника «Пунктир між значками»): пара (п30.4) — пунктир між центрами двох значків, під ними.
export const PAIR_LINE_COLOR = 'rgba(255,210,63,0.7)';
export function drawIncidentsLayer(ctx: CanvasRenderingContext2D, party: Party, cell: number): void {
  const list = party.campaign.incidents.list;
  const c = (v: number): number => v * cell + cell / 2;
  for (const inc of list) {
    const other = inc.pair === undefined ? undefined : list.find((o) => o.id === inc.pair);
    if (other === undefined || list.indexOf(other) < list.indexOf(inc)) continue; // лінія — раз на пару
    ctx.save();
    ctx.strokeStyle = PAIR_LINE_COLOR;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(c(inc.pos.x), c(inc.pos.y));
    ctx.lineTo(c(other.pos.x), c(other.pos.y));
    ctx.stroke();
    ctx.restore();
  }
  // п36.7 (ADR-0270 п. 8): «Обряд» «Зради в місті» — знак кола в клітинці обряду, дуга — залишок вікна
  const rite = party.campaign.betrayal?.rite;
  if (rite !== undefined) drawRiteSprite(ctx, c(rite.pos.x), c(rite.pos.y), cell, incidentShare(rite, party.geo.minute));
  // п40.3 (ADR-0277 п. 7): «Штурм району» облоги — клітинки району під штурмом червоним (пульс — з плином часу геосцени,
  // без власного циклу кадрів: idle — 0 перерисовок, ADR-0029), у клітинці штурму — значок «Оборони» з дугою вікна
  const storm = party.campaign.siege?.storm;
  if (storm !== undefined) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,70,60,' + stormAlpha(party.geo.minute).toFixed(3) + ')';
    for (const p of regionCells(storm.region)) ctx.fillRect(p.x * cell, p.y * cell, cell, cell);
    ctx.restore();
    drawIncidentSprite(ctx, {
      cx: c(storm.pos.x),
      cy: c(storm.pos.y),
      size: cell,
      type: 'оборона',
      share: incidentShare(storm, party.geo.minute),
    });
  }
  for (const inc of list) {
    drawIncidentSprite(ctx, {
      cx: inc.pos.x * cell + cell / 2,
      cy: inc.pos.y * cell + cell / 2,
      size: cell,
      type: inc.type,
      share: incidentShare(inc, party.geo.minute),
    });
  }
}
