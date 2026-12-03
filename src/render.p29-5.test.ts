// src/render.p29-5.test.ts
// п29.5 (ADR-0239; рішення власника «Матка і Вартовий»): мінімальний вигляд «Гнізда» і босів до аркушів п29.6 — рамка
// боса й щит Вартового на полі, значок «Гнізда» на мапі, рядки меню на ворогові, журнал, звуки, тексти місії.
import { describe, expect, it } from 'vitest';
import { BOSS_FRAME, ENEMY_LOOK, LOOK_AS } from './core/render-core';
import { ATLAS_ROW, INCIDENT_COLORS, drawBossFrame, drawBossShield, drawIncidentSprite, drawUnitSprite } from './render';
import { createGame, makeUnit, type GameEvent, type GameState, type Unit } from './core/combat';
import { makeEnemy } from './core/enemies';
import { enemyMenuHtml, enemyMenuView } from './ui/enemy-menu';
import { battleEventText } from './ui/journal';
import { battleSounds, shotSound, soundOrder } from './ui/audio';
import { INCIDENT_WIN, incidentBanner } from './ui/battle';
import { INCIDENT_TITLE, INCIDENT_WORD } from './ui/incidents-panel';

type Call = { m: string; args: unknown[] };
function ctxRec(): { ctx: CanvasRenderingContext2D; calls: Call[]; sets: { p: string; v: unknown }[] } {
  const calls: Call[] = [];
  const sets: { p: string; v: unknown }[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, p) => (typeof p === 'string' ? (...args: unknown[]) => void calls.push({ m: p, args }) : undefined),
      set: (_t, p, v) => {
        sets.push({ p: String(p), v });
        return true;
      },
    }
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, sets };
}
const view = (hp = 40) => ({ side: 'alien' as const, cx: 100, cy: 100, r: 8, hp, maxHp: 40, selected: false, overwatch: false });

describe('п29.5: рамка боса і щит Вартового на полі', () => {
  it('рамка — два золоті еліпси; без boss чи мертвий — нічого', () => {
    const r = ctxRec();
    drawBossFrame(r.ctx, { ...view(), boss: true });
    expect(r.calls.filter((c) => c.m === 'ellipse')).toHaveLength(2);
    expect(r.sets.some((s) => s.p === 'strokeStyle' && s.v === BOSS_FRAME)).toBe(true);
    for (const v of [view(), { ...view(0), boss: true }]) {
      const n = ctxRec();
      drawBossFrame(n.ctx, v);
      expect(n.calls).toEqual([]);
    }
  });

  it('щит — золота бульбашка; без shielded — нічого; спрайт ворога малює рамку і щит', () => {
    const r = ctxRec();
    drawBossShield(r.ctx, { ...view(), shielded: true });
    expect(r.calls.filter((c) => c.m === 'arc')).toHaveLength(1);
    const n = ctxRec();
    drawBossShield(n.ctx, view());
    expect(n.calls).toEqual([]);
    const all = ctxRec();
    drawUnitSprite(all.ctx, { ...view(), kind: 'warden', figure: 'anchor', boss: true, shielded: true }); // фігура кодом — без атласа
    expect(all.sets.filter((s) => s.p === 'strokeStyle' && s.v === BOSS_FRAME).length).toBeGreaterThanOrEqual(2);
  });

  it('п29.6 (ADR-0240): матка і Вартовий — свої кадри (ряди 9 і 10); кільце обох — золото рамки', () => {
    expect([LOOK_AS.queen, LOOK_AS.warden, ATLAS_ROW.queen, ATLAS_ROW.warden]).toEqual(['queen', 'warden', 9, 10]);
    expect(ENEMY_LOOK.queen.ring).toBe(BOSS_FRAME);
  });

  it('значок «Гнізда» на мапі — три комірки кольору босів', () => {
    expect(INCIDENT_COLORS.гніздо).toBe(BOSS_FRAME.toUpperCase());
    const r = ctxRec();
    drawIncidentSprite(r.ctx, { cx: 50, cy: 50, size: 32, type: 'гніздо', share: 1 });
    expect(r.calls.filter((c) => c.m === 'arc').length).toBeGreaterThanOrEqual(3);
  });
});

function heart(): { st: GameState; w: Unit; n: Unit } {
  const w = makeEnemy('warden', 'warden', 0, { x: 10, y: 10 });
  const n = makeUnit({ id: 'node1', name: 'Вузол щита 1', side: 'alien', pos: { x: 3, y: 15 }, hp: 8, maxHp: 8 });
  n.anchor = true;
  n.node = true;
  const st = createGame({ map: { width: 20, height: 20, blocked: new Set() }, units: [w, n] });
  return { st, w, n };
}

describe('п29.5: меню на ворогові — боси й вузол', () => {
  it('матка: «Нерухома · кличе зграю…», шкода й броня', () => {
    const q = makeEnemy('queen', 'queen', 0, { x: 5, y: 5 });
    const st = createGame({ map: { width: 20, height: 20, blocked: new Set() }, units: [q] });
    const html = enemyMenuHtml(enemyMenuView(st, q, undefined));
    expect(html).toContain('Матка гнізда');
    expect(html).toContain('Нерухома · кличе зграю кожні 3 ходи, лютуючи — щоходу');
    expect(html).toContain('Шкода 3–6');
    expect(html).toContain('Броня 1');
  });

  it('Вартовий: промінь; під щитом — рядок щита; вузол — без шкоди, обличчя-вир', () => {
    const { st, w, n } = heart();
    let html = enemyMenuHtml(enemyMenuView(st, w, undefined));
    expect(html).toContain('Промінь б’є всіх бійців на лінії');
    expect(html).not.toContain('Щит:');
    w.hp = 30;
    w.raged = true; // друга стадія — позначка бою (bossStages)
    html = enemyMenuHtml(enemyMenuView(st, w, undefined));
    expect(enemyMenuView(st, w, undefined).shielded).toBe(true);
    expect(html).toContain('◈ Щит: шкоди не бере, поки стоять вузли щита');
    const nv = enemyMenuView(st, n, undefined);
    expect(nv.node).toBe(true);
    const nh = enemyMenuHtml(nv);
    expect(nh).toContain('Нерухомий, не стріляє · тримає щит Вартового Серця');
    expect(nh).not.toContain('Шкода');
    expect(nh).toContain('radial-gradient');
  });
});

describe('п29.5: журнал і звуки подій босів', () => {
  const nm = (id: string): string => (id === 'queen' ? 'Матка гнізда' : 'Вартовий Серця');
  const ev = (e: GameEvent): GameEvent => e;
  it('виклик зграї, друга стадія, щит; невидимий бос — без рядка стадії й щита', () => {
    expect(battleEventText(ev({ type: 'nest_call', unitId: 'queen', spawned: ['a5', 'a6', 'a7'] }), nm)).toEqual({
      text: '✦ Матка гнізда кличе зграю: трутнів 3',
      cls: 'lose',
    });
    expect(battleEventText(ev({ type: 'nest_call', unitId: 'queen', spawned: ['a5'] }), nm, undefined, undefined, () => false)?.text).toBe(
      '✦ ворог кличе зграю: трутнів 1'
    );
    expect(battleEventText(ev({ type: 'boss_stage', unitId: 'queen' }), nm)).toEqual({ text: '✹ Матка гнізда лютує!', cls: 'lose' });
    expect(battleEventText(ev({ type: 'boss_shield', unitId: 'warden', absorbed: 5 }), nm)).toEqual({
      text: '◈ Вартовий Серця: щит поглинув 5 — тримають вузли',
      cls: '',
    });
    const hidden = (): boolean => false;
    expect(battleEventText(ev({ type: 'boss_stage', unitId: 'queen' }), nm, undefined, undefined, hidden)).toBeNull();
    expect(battleEventText(ev({ type: 'boss_shield', unitId: 'warden', absorbed: 5 }), nm, undefined, undefined, hidden)).toBeNull();
  });

  it('аудит PR #614: постріл матки — звук голема, Вартового — ока (як кадри)', () => {
    const q = makeEnemy('queen', 'queen', 0, { x: 1, y: 1 });
    const w = makeEnemy('warden', 'warden', 0, { x: 1, y: 1 });
    expect([shotSound('snap', q), shotSound('aimed', w)]).toEqual(['golem', 'eye']);
  });

  it('звуки: щит — «shield» після пострілу, виклик зграї — «rift»', () => {
    expect(battleSounds(ev({ type: 'boss_shield', unitId: 'warden', absorbed: 4 }))).toEqual(['shield']);
    expect(battleSounds(ev({ type: 'nest_call', unitId: 'queen', spawned: ['a5'] }))).toEqual(['rift']);
    const shot = ev({ type: 'shot', shooterId: 's1', targetId: 'warden', mode: 'snap', hit: true, damage: 0 });
    const shield = ev({ type: 'boss_shield', unitId: 'warden', absorbed: 4 });
    expect(soundOrder([shield, shot])).toEqual([shot, shield]);
  });
});

describe('п29.5: тексти «Гнізда» (рішення власника «Матка і Вартовий»)', () => {
  it('назва, слово журналу, банер перемоги', () => {
    expect([INCIDENT_TITLE.гніздо, INCIDENT_WORD.гніздо, INCIDENT_WIN.гніздо]).toEqual([
      'Гніздо Розриву',
      'гніздо Розриву',
      'ГНІЗДО ЗНИЩЕНО ✓',
    ]);
    expect(incidentBanner('гніздо', 'перемога')).toBe('ГНІЗДО ЗНИЩЕНО ✓');
    expect(incidentBanner('гніздо', 'поразка')).toContain('ІНЦИДЕНТ ПРОВАЛЕНО ✗');
  });
});
