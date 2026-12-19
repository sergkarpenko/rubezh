// @vitest-environment jsdom
// src/ui/shard-p63-3.test.ts
// п63.3 (Т.616; ADR-0323, картка власника п63.3): інтерфейс і тексти Мерехтуна й «Уламка Розриву» — імена, брифінг,
// картка ворога, мета в «Операціях», журнал, напис перемоги, «Як грати», кристал над носієм і кадр стрибка.

import { describe, expect, it } from 'vitest';
import { SHARD_CARRY_AP, SHARD_PICK_AP, pickShard, type GameEvent, type GameState, type Unit } from '../core/combat';
import { BLINK_RANGE, ENEMY_NAMES, makeEnemy } from '../core/enemies';
import { createGeoGame } from '../core/geo';
import { SHARD_IN_PLAY, SHARD_THREAT, type IncidentsState } from '../core/incidents';
import { createIncidentMission, makeSoldier, type Mission } from '../core/mission';
import { objectiveOf } from '../core/objective';
import { animsFromEvents, pendingAppear, pendingMoveStarts } from '../core/render-core';
import { INCIDENT_COLORS } from '../render';
import { SHARD_COLOR } from '../render-units';
import { INCIDENT_WIN, briefingLines, shardCarrier } from './battle';
import { enemyMenuHtml, enemyMenuView } from './enemy-menu';
import { battleEventText } from './journal';
import { setLang, t } from './i18n';

function shardMission(seed = 5): Mission {
  const geo = createGeoGame({ seed });
  const incidents: IncidentsState = {
    list: [{ id: 'incident' + seed, type: 'уламок', region: 'west', pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
    nextId: seed + 1,
    day: 1,
  };
  const squad = ['Іван', 'Олена', 'Тарас'].map((name, i) => makeSoldier('s' + (i + 1), name));
  return createIncidentMission(geo, incidents, 'incident' + seed, { squad, threat: SHARD_THREAT });
}
const fighter = (s: GameState): Unit => s.units.find((u) => u.side === 'player' && u.alive)!;

describe('п63.3: тексти Мерехтуна й «Уламка Розриву»', () => {
  it('у кампанії увімкнено; 8 імен Мерехтуна; напис перемоги й колір — як погоджено', () => {
    expect(SHARD_IN_PLAY).toBe(true);
    expect(ENEMY_NAMES.blinker).toEqual(['Стриб', 'Миг', 'Морг', 'Шуг', 'Скок', 'Зблиск', 'Прочерк', 'Перескок']);
    expect(INCIDENT_WIN['уламок']).toBe('УЛАМОК ДОНЕСЕНО ✓');
    expect(INCIDENT_COLORS['уламок']).toBe('#7FE3FF');
    expect(SHARD_COLOR).toBe(INCIDENT_COLORS['уламок']);
  });

  it('брифінг «Уламка» з числами ядра і рядок Мерехтуна — у бою «Уламка»', () => {
    setLang('uk');
    const lines = briefingLines(shardMission());
    expect(lines).toContain(
      `◇ Уламок Розриву — посеред мапи. Підберіть його (${SHARD_PICK_AP} AP) і донесіть до зони висадки; носій щоходу має −${SHARD_CARRY_AP} AP.`
    );
    expect(lines).toContain('⇝ Мерехтун — стрибає крізь стіни у фланг; дозор по стрибку не стріляє');
  });

  it('картка Мерехтуна — рядок стрибка над шкодою', () => {
    const m = shardMission();
    const b = m.state.units.find((u) => u.kind === 'blinker')!;
    const html = enemyMenuHtml(enemyMenuView(m.state, b, undefined));
    expect(html).toContain(`Стрибає до ${BLINK_RANGE} клітинок крізь стіни · дозор стрибка не ловить`);
    expect(html).toContain('Шкода');
  });

  it('журнал: стрибок — лише видимий; підбір уламка', () => {
    const blink: GameEvent = { type: 'blink', unitId: 'a1', from: { x: 1, y: 1 }, to: { x: 5, y: 5 } };
    expect(battleEventText(blink, () => 'Шуг')?.text).toBe('⇝ Шуг стрибнув крізь стіни');
    expect(
      battleEventText(
        blink,
        () => 'Шуг',
        undefined,
        () => false
      )
    ).toBeNull();
    const pick: GameEvent = { type: 'shard_pick', unitId: 's1', pos: { x: 1, y: 1 } };
    expect(battleEventText(pick, () => 'Крук')?.text).toBe('◇ Крук підбирає уламок — до зони висадки!');
  });

  it('носій: кристал над ним і на кадрах руху після підбору', () => {
    const m = shardMission();
    const s = m.state;
    const u = fighter(s);
    u.pos = { ...objectiveOf(s, 'shard')!.pos };
    expect(shardCarrier(s)).toBeUndefined();
    pickShard(s, u.id);
    expect(shardCarrier(s)?.id).toBe(u.id);
    const move: GameEvent = { type: 'move', unitId: u.id, from: u.pos, to: { x: u.pos.x + 1, y: u.pos.y } };
    const pick: GameEvent = { type: 'shard_pick', unitId: u.id, pos: u.pos };
    const after = animsFromEvents([pick, move], s.units, undefined, undefined, undefined, undefined, undefined, u.id);
    expect(after.find((a) => a.kind === 'move')).toMatchObject({ shard: true });
    const before = animsFromEvents([move, pick], s.units, undefined, undefined, undefined, undefined, undefined, u.id);
    expect(before.find((a) => a.kind === 'move')).not.toHaveProperty('shard');
  });

  it('стрибок — кадр появи на новій клітинці; у тумані — без кадру', () => {
    const b = makeEnemy('blinker', 'a1', 0, { x: 5, y: 5 });
    const blink: GameEvent = { type: 'blink', unitId: 'a1', from: { x: 1, y: 1 }, to: { x: 5, y: 5 } };
    expect(animsFromEvents([blink], [b])).toEqual([expect.objectContaining({ kind: 'appear', at: { x: 5, y: 5 } })]);
    expect(animsFromEvents([blink], [b], new Set(['1,1']))).toEqual([]);
  });

  it('до свого кадру Мерехтун стоїть на клітинці відльоту, під час кадру — лише анімаційний шар (аудит PR #1067)', () => {
    const b = makeEnemy('blinker', 'a1', 0, { x: 5, y: 5 });
    const blink: GameEvent = { type: 'blink', unitId: 'a1', from: { x: 1, y: 1 }, to: { x: 5, y: 5 } };
    const [a] = animsFromEvents([blink], [b]);
    const queue = [{ kind: 'owflash', at: { x: 0, y: 0 }, dur: 1, start: null } as never, a];
    expect(pendingAppear(queue).has('a1')).toBe(false);
    expect(pendingMoveStarts(queue).get('a1')).toEqual({ x: 1, y: 1 });
    expect(pendingAppear([a]).has('a1')).toBe(true);
    // з туману — без клітинки відльоту
    const [fog] = animsFromEvents([blink], [b], new Set(['5,5']));
    expect(fog).not.toHaveProperty('from');
  });

  it('«Як грати» і плитка — трьома мовами', () => {
    for (const l of ['uk', 'en', 'de'] as const) {
      setLang(l);
      expect(t('help.shard', { threat: SHARD_THREAT, ap: SHARD_PICK_AP, carry: SHARD_CARRY_AP })).toContain(String(SHARD_THREAT));
      expect(t('help.blinker', { from: 36, n: BLINK_RANGE })).toContain(String(BLINK_RANGE));
      expect(t('tile.pick')).not.toBe('tile.pick');
    }
    setLang('uk');
    expect(t('tile.pick')).toBe('Підібрати уламок');
  });
});
