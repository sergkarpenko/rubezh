// @vitest-environment jsdom
// src/ui/incidents-panel.test.ts
// Тести модуля (ADR-0299): злито з incidents-panel, courier-p51-3.

// Шапка колишнього incidents-panel:
// п23.6 (ADR-0197): шар інцидентів на мапі геосцени — рішення власника «Кандидати ADR-0192» (п28.2: рядки інцидентів —
// у панелі «Операції», тести — src/ui/operations-panel.test.ts)
// (ромб-сигнал з дугою залишку вікна; рамка сенсора ангара з перехоплювачем).

import { beforeEach, describe, expect, it } from 'vitest';
import { INCIDENT_WINDOW_MINUTES, type Incident, COURIER_IN_PLAY, type IncidentsState } from '../core/incidents';
import { SENSOR_RANGE, createGeoGame } from '../core/geo';
import { createParty, type Party } from '../core/save';
import { INCIDENT_COLORS, SENSOR_FRAME, drawIncidentSprite, drawSensorFrame, COURIER_COLOR } from '../render';
import { INCIDENT_TITLE, PAIR_LINE_COLOR, drawIncidentsLayer, incidentHoursLeft, incidentShare, INCIDENT_WORD } from './incidents-panel';
import { COURIER_ID, createIncidentMission, makeSoldier, riftZone, type Mission } from '../core/mission';
import { makeMoveAnim } from '../core/render-core';
import { COURIER_BRIEF, COURIER_ESCAPED, INCIDENT_WIN, briefingLines, courierEscapeLine, incidentBanner } from './battle';
import { COURIER_MENU_LINE, enemyMenuHtml, enemyMenuView } from './enemy-menu';

describe('incidents-panel: incidents-panel', () => {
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
        уламок: 'Уламок Розриву', // п63.2 (ADR-0323 п. 6)
        ретранслятор: 'Ретранслятор', // п70.2 (ADR-0333 п. 6)
        заслін: 'Заслін', // п84.2 (ADR-0371)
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
});

// п51.3 (Т.488; ADR-0291, рішення власника карткою п51.3): інтерфейс «Кур'єра Розриву» — назва, мета, банер, колір,
// журнал, брифінг рядком журналу бою, рядок утечі, картка ворога, руна й розлом на полі.
describe('incidents-panel: courier-p51-3', () => {
  function courierMission(seed = 5): Mission {
    const geo = createGeoGame({ seed });
    const incidents: IncidentsState = {
      list: [{ id: 'incident' + seed, type: "кур'єр", region: 'west', pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
      nextId: seed + 1,
      day: 1,
    };
    const squad = ['Іван', 'Олена', 'Тарас'].map((name, i) => makeSoldier('s' + (i + 1), name));
    return createIncidentMission(geo, incidents, 'incident' + seed, { squad, threat: 25 });
  }

  describe("п51.3: тексти й колір «Кур'єра Розриву»", () => {
    it('руна кур’єра — і на кадрах руху (аудит PR #887); в інших юнітів поля немає', () => {
      const m = courierMission();
      const c = m.state.units.find((u) => u.id === COURIER_ID)!;
      expect(makeMoveAnim(c, [c.pos, c.pos], false).rune).toBe(true);
      const guard = m.state.units.find((u) => u.side === 'alien' && u.courier !== true)!;
      expect(makeMoveAnim(guard, [guard.pos, guard.pos], false).rune).toBeUndefined();
    });

    it('інцидент у кампанії увімкнено; назва, слово журналу, банер, колір — як погоджено', () => {
      expect(COURIER_IN_PLAY).toBe(true);
      expect(INCIDENT_TITLE["кур'єр"]).toBe("Кур'єр Розриву");
      expect(INCIDENT_WORD["кур'єр"]).toBe("кур'єр Розриву");
      expect(INCIDENT_WIN["кур'єр"]).toBe("КУР'ЄРА ЗНИЩЕНО ✓");
      expect(incidentBanner("кур'єр", 'поразка')).toContain('ІНЦИДЕНТ ПРОВАЛЕНО ✗');
      expect(INCIDENT_COLORS["кур'єр"]).toBe('#B36BFF');
      expect(COURIER_COLOR).toBe(INCIDENT_COLORS["кур'єр"]);
    });

    it('брифінг — останнім рядком журналу на старті бою кур’єра; в інших боях його немає', () => {
      const m = courierMission();
      expect(
        briefingLines(m)
          .filter((l) => !l.startsWith('⌗'))
          .at(-1)
      ).toBe(COURIER_BRIEF); // п70.3: рядок Ткача — після нього
      expect(COURIER_BRIEF).toBe('Гончак несе руну до розлому. Наздоженіть і вбийте, поки не втік.');
      const geo = createGeoGame({ seed: 5 });
      const incidents: IncidentsState = {
        list: [{ id: 'incident9', type: 'ескорт', region: 'west', pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
        nextId: 10,
        day: 1,
      };
      const other = createIncidentMission(geo, incidents, 'incident9', { squad: [makeSoldier('s1', 'Іван')], threat: 25 });
      expect(briefingLines(other)).not.toContain(COURIER_BRIEF);
    });

    it('рядок утечі — лише коли кур’єр живий на клітинці розлому', () => {
      const m = courierMission();
      const c = m.state.units.find((u) => u.id === COURIER_ID)!;
      expect(courierEscapeLine(m.state)).toBeNull();
      c.pos = { ...riftZone()[4] };
      expect(courierEscapeLine(m.state)).toBe(COURIER_ESCAPED);
      expect(COURIER_ESCAPED).toBe("✗ Кур'єр пірнув у розлом — руну втрачено");
      Object.assign(c, { alive: false, hp: 0 });
      expect(courierEscapeLine(m.state)).toBeNull();
    });

    it('картка ворога: кур’єр — без рядка шкоди, «Не атакує · біжить до розлому»', () => {
      const m = courierMission();
      const c = m.state.units.find((u) => u.id === COURIER_ID)!;
      expect(enemyMenuView(m.state, c, undefined).courier).toBe(true);
      const html = enemyMenuHtml(enemyMenuView(m.state, c, undefined));
      expect(html).toContain(COURIER_MENU_LINE);
      expect(html).not.toContain('Шкода');
      expect(COURIER_MENU_LINE).toBe('Не атакує · біжить до розлому');
      const guard = m.state.units.find((u) => u.side === 'alien' && u.courier !== true)!;
      expect(enemyMenuView(m.state, guard, undefined).courier).toBe(false);
    });
  });
});
