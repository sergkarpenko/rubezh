// src/ui/scene-motion.ts (п72.2, Т.686; ADR-0339): рух картин сюжетної картки, брифінгу й екранів кінця — поява, повільний
// наїзд, світло самої картини й погода. Лише розмітка й дані; рух — CSS (src/styles/scene-motion.css): transform і opacity,
// без циклу JS. «Менше руху» і вимкнений тумблер «Анімація» (клас anim-off на <html>, main.ts) — картина стоїть, шарів немає.
// Стану партії модуль не читає.
import type { MissionSceneId } from './mission-scene';

/** glow — світло картини, beat — те саме в ритмі серця; embers — теплі іскри, sparks — рожеві (Розрив). */
export const SCENE_LAYERS = ['glow', 'beat', 'fog', 'embers', 'sparks', 'rain', 'flash'] as const;
/** Ефекти картини через пробіл (не більше трьох, ADR-0339 п. 8в) і точка наїзду — % ширини й висоти. */
export type SceneMotion = readonly [layers: string, x: number, y: number];

// Таблиця ADR-0339, «Ефекти картин у макеті Б»; точки наїзду — з макета, який обрав власник.
export const STORY_MOTION: Readonly<Record<string, SceneMotion>> = {
  start: ['glow flash', 62, 30],
  'first-probe': ['glow', 30, 55],
  'first-win': ['fog embers', 50, 55],
  doctrine: ['glow', 50, 35],
  'rift-anatomy': ['glow', 62, 60],
  'ally-science': ['glow', 42, 45],
  'gate-bearing': ['glow', 50, 30],
  'gate-key': ['glow sparks', 50, 55],
  'gate-open': ['glow fog', 50, 45],
  victory: ['glow', 50, 55],
  'second-goal': ['glow', 50, 50],
  'doctrine-2': ['glow embers', 62, 52],
  'heart-open': ['beat flash', 50, 45],
  'victory-2': ['glow', 55, 45],
  'third-goal': ['glow sparks', 62, 30],
  'beyond-day': ['glow fog', 45, 30],
  'sortie-1': ['glow flash', 60, 60],
  'sortie-2': ['glow rain flash', 50, 35],
  'sortie-3': ['glow sparks', 48, 45],
  'sortie-lost': ['glow sparks', 62, 40],
  'finale-lost': ['fog sparks flash', 40, 30],
  'victory-3': ['glow fog', 78, 40],
  betrayal: ['glow rain flash', 64, 25],
  'betrayal-clue': ['glow', 40, 20],
  'accuse-wrong': ['glow rain', 50, 40],
  'betrayal-exposed': ['glow fog', 80, 22],
  'betrayal-finale-lost': ['glow rain', 50, 75],
  'victory-4': ['glow rain', 45, 75],
  siege: ['embers flash', 52, 15],
  'siege-assault': ['glow fog', 60, 40],
  'last-stand': ['glow rain flash', 78, 30],
  'last-stand-lost': ['fog embers', 55, 40],
  'victory-5': ['glow', 72, 35],
  defeat: ['fog flash', 55, 22],
};
export const MISSION_MOTION: Readonly<Record<MissionSceneId, SceneMotion>> = {
  'probe-scout': ['glow rain', 58, 45],
  'probe-harvester': ['glow rain', 50, 55],
  'inc-rescue': ['glow rain', 45, 50],
  'inc-anchor': ['glow fog rain', 50, 40],
  'inc-defense': ['glow fog', 48, 55],
  'inc-escort': ['glow rain', 50, 45],
  'inc-nest': ['glow fog', 45, 60],
  'inc-sabotage': ['glow rain', 62, 45],
  'inc-courier': ['glow rain flash', 62, 40],
  'inc-shard': ['glow fog embers', 80, 55],
  'inc-relay': ['glow rain', 40, 30],
  'inc-cordon': ['glow rain', 50, 45],
  gate: ['glow fog', 50, 48],
  seal: ['glow rain', 50, 60],
  heart: ['beat flash', 55, 45],
  sortie: ['glow fog', 14, 60],
  finale: ['glow flash', 62, 35],
  rite: ['glow rain', 50, 50],
  ritual: ['glow rain', 55, 60],
  storm: ['glow rain flash', 68, 30],
  'last-stand': ['glow embers', 50, 40],
};

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** Вміст рамки картини (рамка — .story-scene, .lo-scene чи .end-scene: її розмір і кути). Картина без рядка — наїзд і світло. */
export function sceneHtml(url: string, [layers, x, y]: SceneMotion = ['glow', 50, 45]): string {
  let light = '';
  let weather = '';
  for (const l of layers.split(' ')) {
    // світло — копія тієї самої картини, наїжджає разом із нею; погода — поверх, на місці
    if (l === 'glow' || l === 'beat') light = '<i class="lv-light lv-' + l + '" style="background-image:url(' + esc(url) + ')"></i>';
    else weather += '<i class="lv-' + l + '"></i>';
  }
  return (
    '<div class="lv" style="--ox:' +
    x +
    '%;--oy:' +
    y +
    '%"><div class="lv-pan"><img src="' +
    esc(url) +
    '" width="688" height="384" alt="" decoding="async">' +
    light +
    '</div>' +
    weather +
    '</div>'
  );
}
