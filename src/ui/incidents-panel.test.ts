// @vitest-environment jsdom
// п23.6 (ADR-0197): шар інцидентів на мапі геосцени — рішення власника «Кандидати ADR-0192» (п28.2: рядки інцидентів —
// у панелі «Операції», тести — src/ui/operations-panel.test.ts)
// (ромб-сигнал з дугою залишку вікна; рамка сенсора ангара з перехоплювачем).
import { beforeEach, describe, expect, it } from 'vitest';
import { INCIDENT_WINDOW_MINUTES, type Incident } from '../core/incidents';
import { SENSOR_RANGE } from '../core/geo';
import { createParty, type Party } from '../core/save';
import { INCIDENT_COLORS, SENSOR_FRAME, drawIncidentSprite, drawSensorFrame } from '../render';
import { INCIDENT_TITLE, PAIR_LINE_COLOR, drawIncidentsLayer, incidentHoursLeft, incidentShare } from './incidents-panel';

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
  ops.length = 0;
});

describe('п23.6: назви інцидентів (рядки — у панелі «Операції», src/ui/operations-panel.test.ts)', () => {
  it('назви типів', () => {
    expect(INCIDENT_TITLE).toEqual({
      порятунок: 'Порятунок цивільних',
      якір: 'Якір Розриву',
      диверсія: 'Диверсія', // п33.4 (ADR-0265 п. 7)
      оборона: 'Оборона генератора', // п29.4 (ADR-0238)
      ескорт: 'Ескорт техноманта',
      гніздо: 'Гніздо Розриву', // п29.5 (ADR-0239)
      "кур'єр": "Кур'єр Розриву", // п51.2 (ADR-0291)
    });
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

  // п30.5 (ADR-0250; рішення власника «Пунктир між значками»)
  it('пара: пунктир між центрами двох значків — один раз і перед ромбами; без пари — без пунктиру', () => {
    const party = withIncidents([
      incident({ pair: 'incident2' }),
      incident({ id: 'incident2', type: 'якір', pos: { x: 5, y: 7 }, pair: 'incident1' }),
    ]);
    drawIncidentsLayer(recCtx, party, 48);
    const line = ops.indexOf('moveTo(120,168)');
    expect(line).toBeGreaterThanOrEqual(0);
    expect(ops[line + 1]).toBe('lineTo(264,360)');
    expect(ops.filter((o) => o === 'moveTo(120,168)')).toHaveLength(1);
    expect(ops).toContain('strokeStyle=' + PAIR_LINE_COLOR);
    expect(ops.indexOf('strokeStyle=' + PAIR_LINE_COLOR)).toBeLessThan(ops.indexOf('strokeStyle=' + INCIDENT_COLORS.порятунок));
    ops.length = 0;
    drawIncidentsLayer(recCtx, withIncidents([incident(), incident({ id: 'incident2', pos: { x: 5, y: 7 } })]), 48);
    expect(ops).not.toContain('strokeStyle=' + PAIR_LINE_COLOR);
  });

  it('рамка сенсора: Чебишев SENSOR_RANGE, по вертикалі — у межах канви', () => {
    drawSensorFrame(recCtx, { x: 8, y: 7 }, SENSOR_RANGE, 48, 432);
    expect(ops).toContain('strokeStyle=' + SENSOR_FRAME);
    expect(ops).toContain('strokeRect(288,240,240,192)');
    expect(ops[ops.length - 1]).toBe('setLineDash()');
  });
});
