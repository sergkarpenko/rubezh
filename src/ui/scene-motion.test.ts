// @vitest-environment jsdom
// п72.2 (Т.686, ADR-0339): таблиця руху картин, розмітка шарів і межі CSS — лише transform і opacity, вимикання.
import { describe, expect, it } from 'vitest';
import { CSS, STYLE_FILES } from '../styles/styles';
import { MISSION_SCENE_IDS } from './mission-scene';
import { MISSION_MOTION, SCENE_LAYERS, STORY_MOTION, sceneHtml, type SceneMotion } from './scene-motion';
import { STORY_SCENE_CARDS } from './story-card';

const MOTION = CSS.slice(CSS.indexOf('/* п72.2 (Т.686, ADR-0339): рух картин'), CSS.indexOf('/* п62.2'));

describe('п72.2: таблиця руху картин', () => {
  it('рядок має кожна з 34 картин сюжету й 21 сцени місій, зайвих немає', () => {
    expect(Object.keys(STORY_MOTION).sort()).toEqual([...STORY_SCENE_CARDS, 'defeat'].sort());
    expect(Object.keys(MISSION_MOTION).sort()).toEqual([...MISSION_SCENE_IDS].sort());
    expect(STORY_SCENE_CARDS.length + 1 + MISSION_SCENE_IDS.length).toBe(55);
  });
  it('на картину — один-три відомі ефекти без повторів; точка наїзду — в межах картини', () => {
    const rows: [string, SceneMotion][] = [...Object.entries(STORY_MOTION), ...Object.entries(MISSION_MOTION)];
    for (const [id, [layers, x, y]] of rows) {
      const list = layers.split(' ');
      expect(list.length, id).toBeLessThanOrEqual(3);
      expect(new Set(list).size, id).toBe(list.length);
      for (const l of list) expect(SCENE_LAYERS as readonly string[], id).toContain(l);
      for (const v of [x, y]) expect(v > 0 && v < 100, id).toBe(true);
    }
  });
});

describe('п72.2: розмітка картини', () => {
  it('картина й світло — в шарі наїзду, погода — поверх; зайвих шарів немає', () => {
    document.body.innerHTML = sceneHtml('/a.webp', ['glow rain flash', 64, 25]);
    const lv = document.querySelector<HTMLElement>('.lv')!;
    expect(lv.style.getPropertyValue('--ox')).toBe('64%');
    expect(lv.style.getPropertyValue('--oy')).toBe('25%');
    const pan = lv.querySelector('.lv-pan')!;
    expect(pan.querySelector('img')!.getAttribute('src')).toBe('/a.webp');
    expect([...pan.querySelectorAll('i')].map((i) => i.className)).toEqual(['lv-light lv-glow']);
    expect(pan.querySelector<HTMLElement>('i')!.style.backgroundImage).toContain('/a.webp');
    expect([...lv.children].map((e) => e.className)).toEqual(['lv-pan', 'lv-rain', 'lv-flash']);
  });
  it('картина без рядка таблиці — наїзд і світло', () => {
    document.body.innerHTML = sceneHtml('/a.webp', STORY_MOTION['no-such-scene']);
    expect([...document.querySelectorAll('i')].map((i) => i.className)).toEqual(['lv-light lv-glow']);
  });
});

describe('п72.2: CSS руху', () => {
  it('кожен ефект таблиці має правило', () => {
    expect(STYLE_FILES).toContain('scene-motion.css');
    for (const l of SCENE_LAYERS) expect(MOTION, l).toMatch(new RegExp('\\.lv-' + l + '[ ,]'));
  });
  it('кадри анімацій міняють лише transform і opacity', () => {
    const frames = [...MOTION.matchAll(/@keyframes (lv-\w+) \{([\s\S]*?)\n\}/g)];
    expect(frames.map((f) => f[1]).sort()).toEqual([
      'lv-beat',
      'lv-drift',
      'lv-embers',
      'lv-flash',
      'lv-fog',
      'lv-glow',
      'lv-in',
      'lv-rain',
    ]);
    for (const [, name, body] of frames)
      for (const [, prop] of body.matchAll(/([\w-]+):/g)) expect(['transform', 'opacity'], name).toContain(prop);
  });
  it('вимкнена «Анімація» й системне «менше руху» — без анімацій і шарів', () => {
    const flat = MOTION.replace(/\s+/g, ' ');
    expect(flat).toContain('.anim-off .lv, .anim-off .lv-pan { animation: none; } .anim-off .lv i { display: none; }');
    expect(flat).toContain('@media (prefers-reduced-motion: reduce) { .lv, .lv-pan { animation: none; } .lv i { display: none; } }');
  });
});
