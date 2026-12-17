// src/ui/sortie.ts — п59.4 (ADR-0314 п. 5, 20; EARS 6, 7): виліт загону кадром. Після «Висадити загін» на місії з
// мапи значок перехоплювача летить на геосцені від вузла «Рубіж» до місця посадки не довше GEO_SORTIE_MS, потім — бій.
// Тап чи клавіша — одразу бій; тумблер «Анімація» вимкнено чи «менше руху» (enabled() — false) — одразу бій без кадру.
// Кадр — лише відображення: правила висадки, загону й часу не змінюються, ядро до бою не чіпається. Поки кадр грає,
// прозорий шар поверх гри ловить дотики й клавіші (кнопки часу й меню не натискаються до бою).

import type { Vec2 } from '../core/combat';
import { GEO_SORTIE_MS } from '../core/render-core';

export interface SortieDeps {
  enabled(): boolean; // кадр можна грати: є rAF, «Анімація» увімкнена, «менше руху» — ні
  play(from: Vec2, to: Vec2): void; // поставити кадр у чергу геосцени (від вузла до місця посадки)
  stop(): void; // прибрати кадр з черги
}

export interface Sortie {
  run(from: Vec2, to: Vec2, go: () => void): void;
  active(): boolean;
  skip(): void;
}

export function createSortie(deps: SortieDeps): Sortie {
  let pending: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let layer: HTMLElement | null = null;

  const onKey = (ev: KeyboardEvent): void => {
    // скорочення браузера (Ctrl / Cmd / Alt) — пропускають кадр, але лишаються браузеру (аудит PR #1012)
    if (!ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
    }
    skip();
  };

  function skip(): void {
    if (pending === null) return;
    const go = pending;
    pending = null;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    layer?.remove();
    layer = null;
    document.removeEventListener('keydown', onKey, true);
    deps.stop();
    go();
  }

  function run(from: Vec2, to: Vec2, go: () => void): void {
    if (pending !== null || !deps.enabled()) {
      go();
      return;
    }
    pending = go;
    deps.play(from, to);
    layer = document.createElement('div');
    layer.id = 'sortie-skip';
    layer.setAttribute('aria-hidden', 'true'); // без нового тексту: клавіатура пропускає будь-якою клавішею
    layer.style.cssText = 'position:fixed;inset:0;z-index:10000;cursor:pointer;touch-action:none';
    // пропуск — на click (і down, і up — на шарі): шар не зникає між ними, і клацання не падає на поле бою під ним
    layer.addEventListener('click', (ev) => {
      ev.preventDefault();
      skip();
    });
    document.body.appendChild(layer);
    document.addEventListener('keydown', onKey, true);
    timer = setTimeout(skip, GEO_SORTIE_MS);
  }

  return { run, active: () => pending !== null, skip };
}
