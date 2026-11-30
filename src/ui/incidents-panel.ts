// п23.6 (ADR-0195, ADR-0196, ADR-0197): інциденти районів в UI — панель «Інциденти» середньої колонки над
// «Районами» (рішення власника «Панель у середній колонці»: тип, район, залишок вікна, премія, «▶ Запустити
// місію»; без інцидентів панель схована) і шар мапи геосцени (ромб-сигнал з дугою залишку вікна, рішення
// «Кандидати ADR-0192»). Тексти — рішення власника п23.6 (Т.242, кнопками). Ядро не змінюється (ADR-0002):
// перелік — party.campaign.incidents, премія — incidentBonus за пресетом.

import { hireCutPct } from '../core/base';
import type { Incident, IncidentType } from '../core/incidents';
import { INCIDENT_WINDOW_MINUTES } from '../core/incidents';
import { REGION_NAMES } from '../core/regions';
import { hirePrice, incidentBonus } from '../core/economy';
import { squadSize } from '../core/research';
import { missionRisksBankruptcy, readySoldiers } from '../core/squad';
import type { Party } from '../core/save';
import { drawIncidentSprite } from '../render';
import { el, setWhy } from './dom';
import { hoursText } from './text';

// Назва типу в картці й підписі бою; слово типу в рядку журналу.
export const INCIDENT_TITLE: Record<IncidentType, string> = { порятунок: 'Порятунок цивільних', якір: 'Якір Розриву' };
export const INCIDENT_WORD: Record<IncidentType, string> = { порятунок: 'порятунок цивільних', якір: 'якір Розриву' };

// Залишок вікна, години (крок — пів години, як у рядку зонда «вікно N год»).
export function incidentHoursLeft(inc: Pick<Incident, 'expiresAt'>, minute: number): number {
  return Math.max(0, inc.expiresAt - minute) / 60;
}

// Частка вікна, що лишилась (дуга значка на мапі).
export function incidentShare(inc: Pick<Incident, 'expiresAt'>, minute: number): number {
  return Math.max(0, Math.min(1, (inc.expiresAt - minute) / INCIDENT_WINDOW_MINUTES));
}

export function incidentBtnId(inc: Pick<Incident, 'id'>): string {
  return 'btn-incident-' + inc.id;
}

// Причина вимкненої кнопки запуску (null — можна): ті самі умови, що в «Запустити місію» зонда.
export function incidentBlockReason(party: Party, gameOver: boolean): string | null {
  if (gameOver) return 'Партію програно';
  if (readySoldiers(party.roster).length > 0) return null;
  return party.roster.soldiers.length === 0
    ? 'Ростер порожній — вербування оперативника за кредити'
    : 'Усі оперативники поранені — чекайте одужання або вербуйте';
}

export interface IncidentsPanelDeps {
  inBattle(): boolean;
  isGameOver(): boolean;
  launchIncident(incidentId: string): void;
}

export function renderIncidents(party: Party, deps: IncidentsPanelDeps): void {
  const list = party.campaign.incidents.list;
  el('incidents-panel').classList.toggle('hidden', list.length === 0);
  const box = el('incidents');
  box.innerHTML = '';
  for (const inc of list) {
    const div = document.createElement('div');
    div.className = 'probe incident ' + (inc.type === 'порятунок' ? 'rescue' : 'anchor');
    div.id = 'incident-' + inc.id;
    div.innerHTML =
      '<b>' +
      INCIDENT_TITLE[inc.type] +
      '</b> · «' +
      REGION_NAMES[inc.region] +
      '»<br><span class="meta">вікно ' +
      hoursText(incidentHoursLeft(inc, party.geo.minute)) +
      ' · премія ' +
      incidentBonus(party.campaign.preset) +
      '</span>';
    const btn = document.createElement('button');
    btn.className = 'mission';
    btn.id = incidentBtnId(inc);
    btn.textContent = '▶ Запустити місію';
    const why = incidentBlockReason(party, deps.isGameOver());
    btn.disabled = deps.inBattle() || why !== null;
    if (why !== null) btn.title = why;
    btn.onclick = () => deps.launchIncident(inc.id);
    div.appendChild(btn);
    setWhy(btn, why);
    // Т.24: останній загін без кредитів на вербування — попередження, як у місії зонда
    const preset = party.campaign.preset;
    if (
      !btn.disabled &&
      missionRisksBankruptcy(party.econ, party.roster, squadSize(party.research), preset, party.campaign.regions, hireCutPct(party.base))
    ) {
      const warn = document.createElement('div');
      warn.className = 'mission-warn';
      warn.textContent =
        '⚠ Останній загін, а на вербування бракує (' +
        party.econ.money +
        ' з ' +
        hirePrice(preset, party.campaign.regions, hireCutPct(party.base)) +
        '): загине — банкрутство.';
      div.appendChild(warn);
    }
    box.appendChild(div);
  }
}

// Шар мапи геосцени: значок кожного активного інциденту в його клітинці (видно без радара, ADR-0195).
export function drawIncidentsLayer(ctx: CanvasRenderingContext2D, party: Party, cell: number): void {
  for (const inc of party.campaign.incidents.list) {
    drawIncidentSprite(ctx, {
      cx: inc.pos.x * cell + cell / 2,
      cy: inc.pos.y * cell + cell / 2,
      size: cell,
      type: inc.type,
      share: incidentShare(inc, party.geo.minute),
    });
  }
}
