// @vitest-environment jsdom
// п59.4 (Т.583; ADR-0314 п. 5; EARS 6, 7): виліт загону — кадр не довше GEO_SORTIE_MS, тап чи клавіша — одразу бій;
// вимкнена «Анімація» чи «менше руху» — бій одразу, без кадру.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GEO_SORTIE_MS } from '../core/render-core';
import { createSortie } from './sortie';

const FROM = { x: 8, y: 4 };
const TO = { x: 2, y: 2 };

function setup(enabled = true) {
  const play = vi.fn();
  const stop = vi.fn();
  const go = vi.fn();
  const s = createSortie({ enabled: () => enabled, play, stop });
  return { s, play, stop, go };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('п59.4: виліт загону', () => {
  it('кадр від вузла до місця посадки, бій — по GEO_SORTIE_MS; шар пропуску — поки кадр грає', () => {
    const { s, play, stop, go } = setup();
    s.run(FROM, TO, go);
    expect(play).toHaveBeenCalledWith(FROM, TO);
    expect(s.active()).toBe(true);
    expect(document.getElementById('sortie-skip')).not.toBeNull();
    vi.advanceTimersByTime(GEO_SORTIE_MS - 1);
    expect(go).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(go).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalled();
    expect(s.active()).toBe(false);
    expect(document.getElementById('sortie-skip')).toBeNull();
  });

  it('тап по шару — одразу бій, один раз (таймер після тапу нічого не запускає)', () => {
    const { s, go } = setup();
    s.run(FROM, TO, go);
    document.getElementById('sortie-skip')!.click();
    expect(go).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(GEO_SORTIE_MS);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('клавіша — одразу бій, і клавіша далі не йде (пробіл не запускає «До події»)', () => {
    const { s, go } = setup();
    const after = vi.fn();
    document.addEventListener('keydown', after);
    s.run(FROM, TO, go);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    expect(go).toHaveBeenCalledTimes(1);
    expect(after).not.toHaveBeenCalled();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' })); // після вильоту клавіші — як завжди
    expect(after).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', after);
  });

  it('скорочення браузера (Ctrl / Cmd) — кадр пропущено, клавіша йде далі', () => {
    const { s, go } = setup();
    const after = vi.fn();
    document.addEventListener('keydown', after);
    s.run(FROM, TO, go);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(go).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', after);
  });

  it('вимкнена «Анімація» чи «менше руху» — бій одразу, без кадру й шару', () => {
    const { s, play, go } = setup(false);
    s.run(FROM, TO, go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(play).not.toHaveBeenCalled();
    expect(document.getElementById('sortie-skip')).toBeNull();
  });
});
