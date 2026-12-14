// п51.3 (Т.488; ADR-0291, рішення власника карткою п51.3): інтерфейс «Кур'єра Розриву» — назва, мета, банер, колір,
// журнал, брифінг рядком журналу бою, рядок утечі, картка ворога, руна й розлом на полі.
import { describe, expect, it } from 'vitest';
import { createGeoGame } from '../core/geo';
import { COURIER_IN_PLAY, type IncidentsState } from '../core/incidents';
import { COURIER_ID, createIncidentMission, makeSoldier, riftZone, type Mission } from '../core/mission';
import { makeMoveAnim } from '../core/render-core';
import { COURIER_COLOR, INCIDENT_COLORS } from '../render';
import { COURIER_BRIEF, COURIER_ESCAPED, INCIDENT_WIN, briefingLines, courierEscapeLine, incidentBanner } from './battle';
import { COURIER_MENU_LINE, enemyMenuHtml, enemyMenuView } from './enemy-menu';
import { INCIDENT_TITLE, INCIDENT_WORD } from './incidents-panel';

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
    expect(briefingLines(m).at(-1)).toBe(COURIER_BRIEF);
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
