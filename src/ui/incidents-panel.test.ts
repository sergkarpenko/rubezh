// @vitest-environment jsdom
// п23.6 (ADR-0197): панель «Інциденти» середньої колонки і шар інцидентів на мапі геосцени —
// рішення власника «Панель у середній колонці» (без інцидентів схована) і «Кандидати ADR-0192»
// (ромб-сигнал з дугою залишку вікна; рамка сенсора ангара з перехоплювачем).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INCIDENT_WINDOW_MINUTES, type Incident } from '../core/incidents';
import { SENSOR_RANGE } from '../core/geo';
import { createParty, type Party } from '../core/save';
import { INCIDENT_COLORS, SENSOR_FRAME, drawIncidentSprite, drawSensorFrame } from '../render';
import {
  INCIDENT_TITLE,
  drawIncidentsLayer,
  incidentBlockReason,
  incidentBtnId,
  incidentHoursLeft,
  incidentShare,
  renderIncidents,
} from './incidents-panel';

const ops: string[] = [];
const recCtx = new Proxy(
  {},
  {
    get: (_t, p) => {
      if (p === 'canvas') return undefined;
      return (...args: unknown[]) => {
        ops.push(String(p) + '(' + args.map((a) => String(a)).join(',') + ')');
        return undefined;
      };
    },
    set: (_t, p, v) => {
      ops.push(String(p) + '=' + String(v));
      return true;
    },
  }
) as unknown as CanvasRenderingContext2D;

function incident(over: Partial<Incident> = {}): Incident {
  return {
    id: 'incident1',
    type: 'порятунок',
    region: 'west',
    pos: { x: 2, y: 3 },
    spawnedAt: 1440,
    expiresAt: 1440 + INCIDENT_WINDOW_MINUTES,
    ...over,
  };
}

function withIncidents(list: Incident[]): Party {
  const party = createParty(42);
  party.geo.minute = 1440;
  party.campaign.incidents.list = list;
  return party;
}

beforeEach(() => {
  document.body.innerHTML = '<section id="incidents-panel" class="panel hidden"><h2>Інциденти</h2><div id="incidents"></div></section>';
  ops.length = 0;
});

describe('п23.6: панель «Інциденти»', () => {
  const deps = (over: Partial<{ inBattle: boolean; gameOver: boolean }> = {}) => ({
    inBattle: () => over.inBattle ?? false,
    isGameOver: () => over.gameOver ?? false,
    launchIncident: vi.fn(),
  });

  it('без інцидентів панель схована і порожня', () => {
    const party = withIncidents([]);
    document.getElementById('incidents-panel')!.classList.remove('hidden');
    renderIncidents(party, deps());
    expect(document.getElementById('incidents-panel')!.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('incidents')!.childElementCount).toBe(0);
  });

  it('картка: тип, район, вікно, премія за пресетом і кнопка запуску з id інциденту', () => {
    const party = withIncidents([incident(), incident({ id: 'incident2', type: 'якір', region: 'south', expiresAt: 1440 + 270 })]);
    const d = deps();
    renderIncidents(party, d);
    expect(document.getElementById('incidents-panel')!.classList.contains('hidden')).toBe(false);
    const rows = [...document.querySelectorAll('#incidents .incident')];
    expect(rows.map((r) => r.textContent)).toEqual([
      'Порятунок цивільних · «Порт»вікно 12 год · премія 140▶ Запустити місію',
      'Якір Розриву · «Нетрі»вікно 4,5 год · премія 140▶ Запустити місію', // п24.4 (231 (в)): десяткова кома
    ]);
    expect(rows[0].classList.contains('rescue')).toBe(true);
    expect(rows[1].classList.contains('anchor')).toBe(true);
    const b = document.getElementById('btn-incident-incident2') as HTMLButtonElement;
    expect(b.disabled).toBe(false);
    b.click();
    expect(d.launchIncident).toHaveBeenCalledWith('incident2');
  });

  it('премія — за пресетом («легкий» 168, «складний» 126)', () => {
    for (const [preset, bonus] of [
      ['легкий', 168],
      ['складний', 126],
    ] as const) {
      const party = withIncidents([incident()]);
      party.campaign.preset = preset;
      renderIncidents(party, deps());
      expect(document.querySelector('#incidents .meta')!.textContent).toBe('вікно 12 год · премія ' + bonus);
    }
  });

  it('кнопка вимкнена в бою, після поразки і без боєготових — з причиною', () => {
    const party = withIncidents([incident()]);
    renderIncidents(party, deps({ inBattle: true }));
    expect((document.getElementById(incidentBtnId(incident())) as HTMLButtonElement).disabled).toBe(true);
    renderIncidents(party, deps({ gameOver: true }));
    expect((document.getElementById('btn-incident-incident1') as HTMLButtonElement).title).toBe('Партію програно');
    for (const s of party.roster.soldiers) party.roster.hospital[s.id] = 10;
    expect(incidentBlockReason(party, false)).toBe('Усі оперативники поранені — чекайте одужання або вербуйте');
    renderIncidents(party, deps());
    const b = document.getElementById('btn-incident-incident1') as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.title).toBe('Усі оперативники поранені — чекайте одужання або вербуйте');
    party.roster.soldiers = [];
    expect(incidentBlockReason(party, false)).toBe('Ростер порожній — вербування оперативника за кредити');
  });

  it('останній загін без кредитів на вербування — попередження, як у місії зонда', () => {
    const party = withIncidents([incident()]);
    party.roster.soldiers = party.roster.soldiers.slice(0, 1);
    party.econ.money = 10;
    renderIncidents(party, deps());
    expect(document.querySelector('#incidents .mission-warn')!.textContent).toBe(
      '⚠ Останній загін, а на вербування бракує (10 з 80): загине — банкрутство.'
    );
  });

  it('назви типів', () => {
    expect(INCIDENT_TITLE).toEqual({ порятунок: 'Порятунок цивільних', якір: 'Якір Розриву' });
  });
});

describe('п23.6: шар інцидентів на мапі', () => {
  it('залишок вікна: години і частка дуги (межі 0..1)', () => {
    const inc = incident();
    expect(incidentHoursLeft(inc, 1440)).toBe(12);
    expect(incidentHoursLeft(inc, 1440 + 690)).toBe(0.5);
    expect(incidentHoursLeft(inc, 1440 + 900)).toBe(0);
    expect(incidentShare(inc, 1440)).toBe(1);
    expect(incidentShare(inc, 1440 + 360)).toBe(0.5);
    expect(incidentShare(inc, 1440 + 900)).toBe(0);
  });

  it('значок у клітинці інциденту: ромб кольору типу і дуга за часткою вікна', () => {
    const party = withIncidents([incident(), incident({ id: 'incident2', type: 'якір', pos: { x: 5, y: 7 } })]);
    party.geo.minute = 1440 + 360;
    drawIncidentsLayer(recCtx, party, 48);
    const d = 48 * 0.3; // піввісь ромба — 0,3 клітинки
    expect(ops).toContain('moveTo(120,' + (168 - d) + ')'); // верх ромба інциденту 1: центр (120, 168)
    expect(ops).toContain('strokeStyle=' + INCIDENT_COLORS.порятунок);
    expect(ops).toContain('strokeStyle=' + INCIDENT_COLORS.якір);
    const r = d + 4;
    const arcs = ops.filter((o) => o.startsWith('arc(') && o.includes(',' + r + ','));
    // половина вікна минула — дуга від верху на пів кола
    expect(arcs).toEqual([
      'arc(120,168,' + r + ',' + -Math.PI / 2 + ',' + (-Math.PI / 2 + Math.PI) + ')',
      'arc(264,360,' + r + ',' + -Math.PI / 2 + ',' + (-Math.PI / 2 + Math.PI) + ')',
    ]);
  });

  it('вікно минає — дуги немає; без інцидентів — шар порожній', () => {
    drawIncidentSprite(recCtx, { cx: 24, cy: 24, size: 48, type: 'якір', share: 0 });
    expect(ops.filter((o) => o.includes(',' + (48 * 0.3 + 4) + ','))).toEqual([]);
    ops.length = 0;
    drawIncidentsLayer(recCtx, withIncidents([]), 48);
    expect(ops).toEqual([]);
  });

  it('рамка сенсора: Чебишев SENSOR_RANGE, по вертикалі — у межах канви', () => {
    drawSensorFrame(recCtx, { x: 8, y: 7 }, SENSOR_RANGE, 48, 432);
    expect(ops).toContain('strokeStyle=' + SENSOR_FRAME);
    expect(ops).toContain('strokeRect(288,240,240,192)');
    expect(ops[ops.length - 1]).toBe('setLineDash()');
  });
});
