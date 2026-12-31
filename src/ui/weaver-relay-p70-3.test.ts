// @vitest-environment jsdom
// src/ui/weaver-relay-p70-3.test.ts
// п70.3 (Т.668; ADR-0333, картка власника п70.3): інтерфейс і тексти «Ткача» й «Ретранслятора» — імена, брифінг, картка
// ворога, мета в «Операціях», журнал, напис перемоги, «Як грати», тенета й зона на полі та їхні кадри.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { WEB_AP, WEB_TURNS, type GameEvent, type Vec2 } from '../core/combat';
import { ENEMY_KINDS, ENEMY_NAMES, makeEnemy } from '../core/enemies';
import { createGeoGame } from '../core/geo';
import { RELAY_THREAT, type IncidentsState } from '../core/incidents';
import { RELAY_NEED, createIncidentMission, makeSoldier, type Mission } from '../core/mission';
import { objectiveOf } from '../core/objective';
import { animsFromEvents, makeWebAnim, quietFx, shownWebs, type Anim } from '../core/render-core';
import { INCIDENT_COLORS, drawIncidentSprite, drawRelayZone, drawWeb } from '../render';
import { drawAnimFrame } from '../render-fx';
import { RELAY_COLOR } from '../render-units';
import { battleSounds } from './audio';
import { AutoBattleDriver } from './auto-battle';
import { INCIDENT_WIN, briefingLines } from './battle';
import { enemyMenuHtml, enemyMenuView } from './enemy-menu';
import { battleEventText } from './journal';
import { setLang, t } from './i18n';

const LANGS = ['uk', 'en', 'de'] as const;
afterEach(() => setLang('uk'));

function relayMission(threat = RELAY_THREAT): Mission {
  const incidents: IncidentsState = {
    list: [{ id: 'incident5', type: 'ретранслятор', region: 'west', pos: { x: 0, y: 0 }, spawnedAt: 0, expiresAt: 720 }],
    nextId: 6,
    day: 1,
  };
  const squad = ['Іван', 'Олена', 'Тарас'].map((name, i) => makeSoldier('s' + (i + 1), name));
  return createIncidentMission(createGeoGame({ seed: 5 }), incidents, 'incident5', { squad, threat });
}
const cells: Vec2[] = [
  { x: 4, y: 4 },
  { x: 5, y: 4 },
  { x: 4, y: 5 },
];
const web: GameEvent = { type: 'web', unitId: 'a1', center: { x: 5, y: 5 }, cells };

describe('п70.3: тексти «Ткача» й «Ретранслятора»', () => {
  it('8 імен Ткача, напис перемоги й колір — як погоджено', () => {
    expect(ENEMY_NAMES.weaver).toEqual(['Джгут', 'Човник', 'Моток', 'Клубок', 'Кокон', 'Стібок', 'Петляр', 'Сукач']);
    expect(INCIDENT_WIN['ретранслятор']).toBe("ЗВ'ЯЗОК ВІДНОВЛЕНО ✓");
    expect(INCIDENT_COLORS['ретранслятор']).toBe('#5C9DFF');
    expect(RELAY_COLOR).toBe(INCIDENT_COLORS['ретранслятор']);
  });

  it('брифінг: зона, підкріплення після 2-го ходу; рядок Ткача — лише коли він у бою', () => {
    const m = relayMission();
    const relay = '⇄ Ретранслятор — посеред мапи. Тримайте зону 3 × 3 три ходи поспіль: ваш боєць у ній, ворогів у ній немає.';
    const weaver = `⌗ Ткач — кидає тенета 3 × 3: хто починає хід у них, має −${WEB_AP} AP`;
    const lines = briefingLines(m);
    expect(lines).toContain(relay);
    expect(lines.filter((l) => /після 2-го/.test(l))).toHaveLength(1);
    expect(lines).not.toContain(weaver); // загроза 22 — Ткача в пулі ще немає
    const w = makeEnemy('weaver', 'w1', 0, { x: 9, y: 9 });
    m.state.units.push(w);
    expect(briefingLines(m)).toContain(weaver);
    w.alive = false;
    expect(briefingLines(m)).not.toContain(weaver);
  });

  it('картка Ткача — рядок тенет над шкодою, числа ядра', () => {
    const m = relayMission();
    const w = makeEnemy('weaver', 'w1', 0, { x: 9, y: 9 });
    m.state.units.push(w);
    const html = enemyMenuHtml(enemyMenuView(m.state, w, undefined));
    const line = `Тенета 3 × 3 на ${WEB_TURNS} ходи · хто починає хід у них, має −${WEB_AP} AP`;
    expect(html).toContain(line);
    expect(html.indexOf(line)).toBeLessThan(html.indexOf('Шкода'));
  });

  it('журнал: тенета (Ткача в тумані не названо), застряг, зникли; рахунок зв’язку', () => {
    const text = (e: GameEvent, seen = true): string | undefined =>
      battleEventText(
        e,
        () => 'Кокон',
        undefined,
        undefined,
        () => seen
      )?.text;
    expect(text(web)).toBe('⌗ Кокон кидає тенета');
    expect(text(web, false)).toBe(`⌗ ${t('jl.foe')} кидає тенета`);
    expect(text({ type: 'web_caught', unitId: 's1' })).toBe(`⌗ Кокон у тенетах: −${WEB_AP} AP`);
    expect(text({ type: 'web_end', cells })).toBe('⌗ Тенета зникли');
    expect(text({ type: 'relay_link', held: 1, need: RELAY_NEED })).toBe(`⇄ Зв'язок 1 / ${RELAY_NEED}`);
    expect(text({ type: 'relay_lost' })).toBe("⇄ Зв'язок зірвано — рахунок з нуля");
  });

  it('усі рядки є трьома мовами, із числами ядра', () => {
    for (const l of LANGS) {
      setLang(l);
      const all = [
        t('brief.relay'),
        t('brief.weaver', { ap: WEB_AP }),
        t('em.weaver', { n: WEB_TURNS, ap: WEB_AP }),
        t('ops.goal.relay', { n: RELAY_NEED }),
        t('ctx.relay', { n: 1, need: RELAY_NEED }),
        t('help.weaver', { from: ENEMY_KINDS.weaver.fromThreat, n: WEB_TURNS, ap: WEB_AP }),
        t('help.relay', { threat: RELAY_THREAT, n: RELAY_NEED }),
      ];
      expect(new Set(all).size).toBe(all.length);
      for (const s of all) expect(s, l).not.toMatch(/[{}]|^(brief|em|ops|ctx|help)\./);
      expect(all[4]).toContain(`1 / ${RELAY_NEED}`);
      expect(all[6]).toContain(String(RELAY_THREAT));
    }
  });
});

type Op = [string, ...unknown[]];
function rec(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get:
      (_t, p) =>
      (...a: unknown[]) =>
        void ops.push([String(p), ...a]),
    set: (_t, p, v) => (ops.push(['set ' + String(p), v]), true),
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

describe('п70.3: тенета й зона на полі', () => {
  it('тенета й зону малюємо за клітинками ядра, а не за центром; без клітинок — нічого', () => {
    const w = rec();
    drawWeb(w.ctx, cells, 10);
    expect(w.ops.filter((o) => o[0] === 'fillRect')).toEqual(cells.map((c) => ['fillRect', c.x * 10, c.y * 10, 10, 10]));
    const z = rec();
    drawRelayZone(z.ctx, cells, 10, 1 / 3);
    expect(z.ops.filter((o) => o[0] === 'fillRect')).toEqual(cells.map((c) => ['fillRect', c.x * 10, c.y * 10, 10, 10]));
    expect(z.ops).toContainEqual(['set fillStyle', RELAY_COLOR]);
    const none = rec();
    drawWeb(none.ctx, [], 10);
    drawRelayZone(none.ctx, [], 10);
    expect(none.ops).toEqual([]);
  });

  it('кидок: нитка — лише від видимого Ткача; сітка на полі чекає свого кадру', () => {
    const w = makeEnemy('weaver', 'a1', 0, { x: 9, y: 9 });
    const seen = animsFromEvents([web], [w]);
    expect(seen).toEqual([expect.objectContaining({ kind: 'web', phase: 'cast', by: 'a1', from: { x: 9, y: 9 }, cells })]);
    const fog = animsFromEvents([web], [w], new Set(['1,1']));
    expect(fog).toHaveLength(1);
    expect(fog[0]).not.toHaveProperty('from');
    const webs = [{ by: 'a1', cells }];
    expect(shownWebs(webs, seen)).toEqual([]);
    expect(shownWebs(webs, [])).toEqual([cells]);
  });

  it('тенета скінчились у ядрі: сітка стоїть, поки кадр зникнення чекає в черзі, і не блимає (аудит PR #1147)', () => {
    const [end] = animsFromEvents([{ type: 'web_end', cells }], []);
    const [shot] = animsFromEvents([{ type: 'web_caught', unitId: 's1' }], [makeSoldier('s1', 'Іван')]);
    expect(shownWebs([], [shot!, end!])).toEqual([cells]);
    expect(shownWebs([], [end!])).toEqual([]); // активний кадр малює її сам
  });

  it('кілька бійців застрягли разом — один кадр на всіх', () => {
    const units = ['s1', 's2'].map((id, i) => Object.assign(makeSoldier(id, id), { pos: { x: 4 + i, y: 4 } }));
    const anims = animsFromEvents(
      units.map((u): GameEvent => ({ type: 'web_caught', unitId: u.id })),
      units
    );
    expect(anims.map((a) => a.kind === 'web' && a.cells)).toEqual([units.map((u) => u.pos)]);
  });

  it('спалах на тому, хто застряг, і зона «Ретранслятора» на рахунку й зриві; поза «Ретранслятором» зони немає', () => {
    const s1 = Object.assign(makeSoldier('s1', 'Іван'), { pos: { x: 4, y: 5 } });
    const [caught] = animsFromEvents([{ type: 'web_caught', unitId: 's1' }], [s1]);
    expect(caught).toMatchObject({ kind: 'web', phase: 'caught', cells: [{ x: 4, y: 5 }] });
    const relay: GameEvent[] = [{ type: 'relay_link', held: 1, need: RELAY_NEED }, { type: 'relay_lost' }];
    const zone = objectiveOf(relayMission().state, 'relay')!.zone;
    const anims = animsFromEvents(relay, [s1], undefined, undefined, undefined, undefined, undefined, undefined, zone);
    expect(anims).toEqual([
      expect.objectContaining({ kind: 'relay', lost: false, cells: zone }),
      expect.objectContaining({ kind: 'relay', lost: true, cells: zone }),
    ]);
    expect(animsFromEvents(relay, [s1])).toEqual([]);
  });

  it('кадр кидка: спершу нитка, тоді сітка; «менше руху» — сітка на місці без нитки', () => {
    const frame = (calm: boolean, share: number): Op[] => {
      const cast = makeWebAnim('cast', cells, { by: 'a1', from: { x: 9, y: 9 } });
      const a = calm ? quietFx(cast) : cast; // тумблер «Анімація» вимкнено — та сама спокійна копія
      a.start = 0;
      const r = rec();
      drawAnimFrame(r.ctx, a, a.dur * share, 10, 4);
      return r.ops.filter((o) => o[0] === 'fillRect' || o[0] === 'stroke');
    };
    expect(frame(false, 0.2).map((o) => o[0])).toEqual(['stroke']); // лише нитка
    expect(frame(false, 0.8).filter((o) => o[0] === 'fillRect')).toHaveLength(cells.length);
    expect(frame(true, 0.2).filter((o) => o[0] === 'fillRect')).toEqual(cells.map((c) => ['fillRect', c.x * 10, c.y * 10, 10, 10]));
  });
});

describe('п70.3: під’єднання до гри', () => {
  it('звуки: тенета, застряг, зв’язок є й зірвано', () => {
    const snd = (type: string): readonly string[] => battleSounds({ type } as GameEvent);
    expect(['web', 'web_caught', 'relay_link', 'relay_lost', 'web_end'].map(snd)).toEqual([['dash'], ['ward'], ['detect'], ['jam'], []]);
  });

  it('значок на мапі міста — щогла з хвилями: чотири дуги й синій колір', () => {
    const r = rec();
    drawIncidentSprite(r.ctx, { cx: 24, cy: 24, size: 48, type: 'ретранслятор', share: 0 });
    expect(r.ops.filter((o) => o[0] === 'arc')).toHaveLength(5); // вогник і дві хвилі з двох боків
    expect(r.ops).toContainEqual(['set strokeStyle', RELAY_COLOR]);
  });

  it('«Авто»: кожен рахунок зв’язку — зі спалахом зони, і фінальний теж', async () => {
    vi.useFakeTimers();
    try {
      const m = relayMission();
      for (const u of m.state.units) if (u.side === 'alien') u.alive = false; // ворогів немає — лишаються ходи в зоні
      const shown: Anim[] = [];
      const finishBattle = vi.fn();
      const d = new AutoBattleDriver({
        getMission: () => m,
        battleFinished: () => finishBattle.mock.calls.length > 0,
        renderBattle: vi.fn(),
        renderAll: vi.fn(),
        binfo: vi.fn(),
        finishBattle,
        pushAnims: (a) => void shown.push(...a),
        sightsFrom: () => [],
        hasRaf: true,
      });
      d.start();
      for (let i = 0; i < 400 && finishBattle.mock.calls.length === 0; i++) {
        d.onAnimIdle();
        await vi.advanceTimersByTimeAsync(400);
      }
      expect(finishBattle).toHaveBeenCalledWith('перемога', expect.anything());
      const scored = m.state.log.filter((e) => e.type === 'relay_link' || e.type === 'relay_lost');
      expect(scored.length).toBeGreaterThanOrEqual(RELAY_NEED);
      expect(shown.filter((a) => a.kind === 'relay')).toHaveLength(scored.length);
    } finally {
      vi.useRealTimers();
    }
  });
});
