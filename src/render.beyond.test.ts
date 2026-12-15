// src/render.beyond.test.ts (раніше render.p30-9; ADR-0299) — п30.9 (ADR-0254): вигляд третьої мети — кільце «Хвилі Голосу», тайли й підлога «того боку»,
// тексти й мовниця сюжетних карток третьої мети.
import { describe, expect, it } from 'vitest';
import { VOICE_MS, animsFromEvents, calmAnim, carriesHp, makeVoiceAnim, pendingHp, type Anim } from './core/render-core';
import { makeUnit, type GameEvent, type Unit } from './core/combat';
import {
  BEYOND_TILE_COL,
  VOICE_ALT,
  VOICE_COLOR,
  drawAnimFrame,
  drawNightTerrain,
  initBeyondTiles,
  beyondWallCol,
  initMetroMap,
  initMetroTiles,
  lowCoverCol,
} from './render';
import type { TerrainCell } from './core/render-core';
import { STORY_SPEAKERS, STORY_TEXTS, STORY_VARIANTS, storyText } from './ui/story-texts';
import { storyView } from './ui/story-card';
import { createParty } from './core/save';
import type { CampaignState } from './core/campaign';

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
const unit = (id: string, side: 'player' | 'alien', x: number, y: number): Unit => makeUnit({ id, side, pos: { x, y } });
const draw = (a: Anim, t: number): ReturnType<typeof ctxRec> => {
  const r = ctxRec();
  drawAnimFrame(r.ctx, { ...a, start: 0 } as Anim, t * a.dur, 48, 8, 960, 960);
  return r;
};

describe('п30.9: «Хвиля Голосу» — кільце від Аватара', () => {
  it('подія voice_wave — один кадр кільця, що несе HP, числа шкоди, згасання загиблого слідом', () => {
    const boss = unit('avatar', 'alien', 10, 10);
    const s1 = unit('s1', 'player', 10, 14);
    s1.hp = 6;
    const s2 = unit('s2', 'player', 13, 10);
    s2.hp = 0;
    s2.alive = false;
    const ev: GameEvent[] = [
      {
        type: 'voice_wave',
        unitId: 'avatar',
        hits: [
          { unitId: 's1', damage: 2 },
          { unitId: 's2', damage: 2 },
        ],
      },
      { type: 'death', unitId: 's2', killerId: 'avatar' },
    ];
    const anims = animsFromEvents(ev, [boss, s1, s2]);
    expect(anims.map((x) => x.kind)).toEqual(['voice', 'dnum', 'dnum', 'death']);
    expect(carriesHp(anims[0])).toBe(true);
    expect(anims[0].kind === 'voice' && [anims[0].at, anims[0].radius, anims[0].targets.length]).toEqual([{ x: 10, y: 10 }, 4, 2]);
    expect(pendingHp(anims).get('s1')).toBe(8);
  });

  it('кільце росте до найдальшого ураженого, спалах — коли кільце дійшло; «менше руху» — повний радіус', () => {
    const a = makeVoiceAnim({ x: 5, y: 5 }, [
      { x: 6, y: 5 },
      { x: 5, y: 9 },
    ]);
    expect([a.dur, a.radius]).toEqual([VOICE_MS, 4]);
    const arcs = (r: ReturnType<typeof ctxRec>): unknown[][] => r.calls.filter((c) => c.m === 'arc').map((c) => c.args);
    const early = draw(a, 0.4);
    expect(early.sets.some((s) => s.p === 'strokeStyle' && s.v === VOICE_COLOR)).toBe(true);
    expect(arcs(early)).toHaveLength(2); // кільце + спалах на ближньому (1 клітинка)
    // аудит PR #630: кадр t = 1 рушій не малює — спалах на найдальшому вже на t = 0,99
    const end = draw(a, 0.99);
    expect(arcs(end)).toHaveLength(3);
    expect(arcs(end)[0][2]).toBeCloseTo(8 + (4.5 * 48 - 8) * 0.99);
    expect(end.sets.some((s) => s.p === 'strokeStyle' && s.v === VOICE_ALT)).toBe(true);
    const calm = draw(calmAnim(a), 0);
    expect(arcs(calm)[0][2]).toBe(4.5 * 48);
    expect(arcs(calm)).toHaveLength(3);
  });

  it('аудит PR #630: Аватар у тумані — кадр без кільця, лише спалахи на уражених', () => {
    const boss = unit('avatar', 'alien', 10, 10);
    const s1 = unit('s1', 'player', 10, 13);
    const ev: GameEvent[] = [{ type: 'voice_wave', unitId: 'avatar', hits: [{ unitId: 's1', damage: 2 }] }];
    const vis = new Set(['10,13']);
    const [wave] = animsFromEvents(ev, [boss, s1], vis);
    expect(wave.kind === 'voice' && wave.fog).toBe(true);
    expect(animsFromEvents(ev, [boss, s1])[0]).not.toHaveProperty('fog');
    const r = draw(wave, 0.1);
    const arcs = r.calls.filter((c) => c.m === 'arc');
    expect(arcs).toHaveLength(1); // лише спалах на ураженому — з першого кадру
    expect(arcs[0].args.slice(0, 2)).toEqual([10 * 48 + 24, 13 * 48 + 24]);
    expect(r.sets.some((x) => x.p === 'strokeStyle' && x.v === VOICE_COLOR)).toBe(false);
  });

  it('без уражених у полі зору кадру немає (подія без hits — лише числа немає)', () => {
    const boss = unit('avatar', 'alien', 10, 10);
    expect(animsFromEvents([{ type: 'voice_wave', unitId: 'avatar', hits: [] }], [boss])).toEqual([]);
  });
});

describe('п30.9: тайли й підлога «того боку» (assets/beyond-tiles.png, beyond-floor.webp)', () => {
  const tiles = { width: 240, height: 48, url: 'beyond-tiles' } as unknown as CanvasImageSource;
  const floor = { width: 1024, height: 1024, url: 'beyond-floor' } as unknown as CanvasImageSource;
  const ready = (on = true): void => {
    initMetroMap((_url, onLoad) => onLoad({ width: 1024, height: 1024 } as unknown as CanvasImageSource));
    initMetroTiles((_url, onLoad) => onLoad({ width: 192, height: 48 } as unknown as CanvasImageSource));
    initBeyondTiles((url, onLoad) => (on ? onLoad(url.includes('floor') ? floor : tiles) : undefined));
  };
  const cells: TerrainCell[] = [
    { x: 0, y: 0, blocked: true, visible: true },
    { x: 2, y: 0, blocked: false, visible: true, low: true },
    { x: 3, y: 1, blocked: false, visible: true, water: true },
  ];
  const draws = (calls: Call[], img: unknown): unknown[][] =>
    calls.filter((c) => c.m === 'drawImage' && c.args[0] === img).map((c) => c.args);

  it('стіна-кристали, низька перешкода за видом клітинки, безодня — з атласа «того боку»; підлога — своя', () => {
    ready();
    expect(BEYOND_TILE_COL).toEqual({ wall: 0, low: 1, abyss: 4 });
    const r = ctxRec();
    drawNightTerrain(r.ctx, 48 * 5, 48 * 5, cells, 48, 1, 'beyond');
    const own = draws(r.calls, tiles);
    expect(own).toContainEqual([tiles, beyondWallCol(0, 0) * 48, 0, 48, 48, 0, 0, 48, 48]); // п31.5: варіант стіни
    expect(own).toContainEqual([tiles, (1 + lowCoverCol(2, 0)) * 48, 0, 48, 48, 96, 0, 48, 48]);
    expect(own).toContainEqual([tiles, 4 * 48, 0, 48, 48, 144, 48, 48, 48]);
    expect(own).toHaveLength(3);
    expect(r.calls.find((c) => c.m === 'drawImage')!.args[0]).toBe(floor);
  });

  it('п31.5 (аудит PR #676): маса стін «того боку» — чверті одного варіанта; без «того боку» — стіна метро (стовпець 0)', () => {
    ready();
    const mass: TerrainCell[] = [0, 1, 2].map((x) => ({ x, y: 4, blocked: true, visible: true }));
    const r = ctxRec();
    drawNightTerrain(r.ctx, 48 * 5, 48 * 5, mass, 48, 1, 'beyond');
    const col = beyondWallCol(0, 4) * 48;
    const sx = draws(r.calls, tiles).map((a) => a[1] as number);
    expect(sx.length).toBeGreaterThan(3);
    for (const x of sx) expect(x >= col && x < col + 48).toBe(true);
    const metro = ctxRec();
    drawNightTerrain(metro.ctx, 48 * 5, 48 * 5, mass, 48);
    expect(draws(metro.calls, tiles)).toEqual([]);
    const walls = metro.calls.filter((c) => c.m === 'drawImage' && (c.args[6] as number) >= 4 * 48 && (c.args[6] as number) < 5 * 48);
    expect(walls.length).toBeGreaterThan(0);
    for (const w of walls) expect(w.args[1] as number).toBeLessThan(48);
  });

  it('аудит PR #630: з ассетами «того боку» декору метро немає; без них — кадр як без району (до п30.9)', () => {
    const open: TerrainCell[] = Array.from({ length: 400 }, (_, i) => ({
      x: i % 20,
      y: Math.floor(i / 20),
      blocked: false,
      visible: true,
    }));
    ready();
    const withArt = ctxRec();
    drawNightTerrain(withArt.ctx, 960, 960, open, 48, 1, 'beyond');
    expect(withArt.calls.filter((c) => c.m === 'drawImage')).toHaveLength(1); // лише підлога
    const plain = ctxRec();
    drawNightTerrain(plain.ctx, 960, 960, open, 48);
    expect(plain.calls.filter((c) => c.m === 'drawImage').length).toBeGreaterThan(1); // декор метро є
    ready(false);
    const noArt = ctxRec();
    drawNightTerrain(noArt.ctx, 960, 960, open, 48, 1, 'beyond');
    expect(noArt.calls).toEqual(plain.calls);
  });

  it('без ассетів «того боку» — кадр як без району (до п30.9)', () => {
    ready(false);
    const a = ctxRec();
    drawNightTerrain(a.ctx, 48 * 5, 48 * 5, cells, 48, 1, 'beyond');
    const b = ctxRec();
    drawNightTerrain(b.ctx, 48 * 5, 48 * 5, cells, 48);
    expect(a.calls).toEqual(b.calls);
  });
});

describe('п30.9: тексти й мовниця карток третьої мети', () => {
  const ids = ['third-goal', 'beyond-day', 'sortie-1', 'sortie-2', 'sortie-3', 'sortie-lost', 'finale-lost', 'victory-3'];
  const camp = (c: Partial<CampaignState>): CampaignState => ({ ...createParty(1).campaign, ...c });

  it('кожна картка — текст до 200 символів, і кожна репліка за рішенням — теж', () => {
    for (const id of ids) expect(STORY_TEXTS[id].text.length).toBeLessThanOrEqual(200);
    for (const v of Object.values(STORY_VARIANTS)) for (const t of Object.values(v.texts)) expect(t.length).toBeLessThanOrEqual(200);
    expect(STORY_SPEAKERS.guide).toEqual({ name: 'Мирослава', role: 'Провідниця першої експедиції', col: 7 });
  });

  it('вхід — за союзником науки, перша вилазка — за доктриною, перемога — за угодою чи клятвою; без рішення — запасний', () => {
    expect(storyText('third-goal', camp({ allies: ['technomancer', 'rift'] }))).toBe(STORY_VARIANTS['third-goal'].texts.technomancer);
    expect(storyText('third-goal', camp({ allies: ['curator'] }))).toBe(STORY_VARIANTS['third-goal'].texts.curator);
    expect(storyText('third-goal', camp({}))).toBe(STORY_TEXTS['third-goal'].text);
    for (const d of ['assault', 'watch', 'techno'] as const)
      expect(storyText('sortie-1', camp({ doctrine: d }))).toBe(STORY_VARIANTS['sortie-1'].texts[d]);
    expect(storyText('sortie-1', undefined)).toBe(STORY_TEXTS['sortie-1'].text);
    expect(storyText('victory-3', camp({ allies: ['curator', 'squad'] }))).toBe(STORY_VARIANTS['victory-3'].texts.squad);
    expect(storyText('victory-3', camp({ allies: ['rift'] }))).toBe(STORY_VARIANTS['victory-3'].texts.rift);
    expect(storyText('sortie-2', camp({ allies: ['rift'] }))).toBe(STORY_TEXTS['sortie-2'].text);
    expect(new Set(ids.flatMap((id) => [STORY_TEXTS[id].text, ...Object.values(STORY_VARIANTS[id]?.texts ?? {})])).size).toBe(15); // 8 карток + 7 реплік
  });

  it('картка Провідниці — ім’я, роль і портрет стовпця 7, текст за союзником', () => {
    const p = createParty(3);
    p.campaign.allies = ['curator'];
    p.story.queue = [{ card: 'third-goal' }];
    const v = storyView(p)!;
    expect([v.name, v.role, v.portrait]).toEqual(['Мирослава', 'Провідниця першої експедиції', { kind: 'speaker', col: 7 }]);
    expect(v.text).toBe(STORY_VARIANTS['third-goal'].texts.curator);
    expect(v.buttons).toEqual([{ option: null, label: 'Далі', disabled: false }]);
  });
});
