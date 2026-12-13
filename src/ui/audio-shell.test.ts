// п50.2 (ADR-0290): пуск «Грому» — гучніший і довший (свист і гуркіт), але весь у слоті серії SHELL_MS, тож вибух
// (звук гранати, #816) звучить, як і раніше, коли дуга снаряда долітає. Мок контексту записує голоси.
import { describe, expect, it } from 'vitest';
import { SHELL_MS } from '../core/render-core';
import { createSound, type SoundContext } from './audio';

interface Voice {
  kind: 'osc' | 'noise';
  type: string;
  start: number;
  vol: number;
  held: number; // до цього часу гучність ще повна (останній setValueAtTime)
  end: number; // кінець огинаючої гучності
  f0: number; // початкова частота тону
}

function mock(): { ctx: SoundContext; voices: Voice[] } {
  const voices: Voice[] = [];
  const freq = (v: Voice) => ({
    value: 0,
    setValueAtTime(f: number) {
      v.f0 = f;
    },
    exponentialRampToValueAtTime() {},
  });
  let pending: Voice | null = null;
  const ctx: SoundContext = {
    currentTime: 0,
    sampleRate: 8000,
    state: 'running',
    destination: 'dest',
    resume: () => {},
    createOscillator: () => {
      const v: Voice = { kind: 'osc', type: '', start: -1, vol: 0, held: 0, end: 0, f0: 0 };
      voices.push(v);
      pending = v;
      return {
        get type() {
          return v.type;
        },
        set type(x: string) {
          v.type = x;
        },
        frequency: freq(v),
        connect: () => ({}),
        start: (t: number) => (v.start = t),
        stop: () => {},
      };
    },
    createBufferSource: () => {
      const v: Voice = { kind: 'noise', type: 'noise', start: -1, vol: 0, held: 0, end: 0, f0: 0 };
      voices.push(v);
      pending = v;
      return { buffer: null, connect: () => ({}), start: (t: number) => (v.start = t), stop: () => {} };
    },
    createGain: () => {
      const owner = pending; // голос створюється перед своєю гучністю (note і noise)
      return {
        gain: {
          value: 0,
          setValueAtTime(x: number, t: number) {
            if (!owner) return;
            owner.vol = x;
            owner.held = t;
          },
          exponentialRampToValueAtTime(_x: number, t: number) {
            if (owner) owner.end = t;
          },
        },
        connect: () => ({}),
      };
    },
    createBuffer: (_ch: number, len: number) => {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    },
  } as unknown as SoundContext;
  return { ctx, voices };
}

function voicesOf(name: 'shell' | 'shot-snap' | 'fuse'): Voice[] {
  const { ctx, voices } = mock();
  createSound({ makeContext: () => ctx, store: { read: () => '1', write: () => {} } }).play(name);
  return voices;
}

describe('п50.2: пуск «Грому»', () => {
  const shell = voicesOf('shell');
  const snap = voicesOf('shot-snap');

  it('гуркіт і свист: шум пуску, низький гул і свист униз — щонайменше по два голоси шуму й тону', () => {
    expect(shell.filter((v) => v.kind === 'noise').length).toBeGreaterThanOrEqual(2);
    expect(shell.filter((v) => v.kind === 'osc').length).toBeGreaterThanOrEqual(3);
  });

  it('гучніший за попередній (пік 0,24, сума 0,5) — але жоден голос не гучніший за постріл «Короткий», сума — із запасом до 1', () => {
    const peak = Math.max(...shell.map((v) => v.vol));
    const snapPeak = Math.max(...snap.map((v) => v.vol));
    expect(peak).toBeGreaterThan(0.24);
    expect(peak).toBeLessThanOrEqual(snapPeak);
    expect(shell.reduce((s, v) => s + v.vol, 0)).toBeGreaterThan(0.5);
    const atLaunch = shell.filter((v) => v.start === 0).reduce((s, v) => s + v.vol, 0);
    expect(atLaunch).toBeLessThanOrEqual(0.8); // кліпінг — від 1
  });

  it('свист чутно довше: найвищий тон тримає повну гучність щонайменше до 0,24 с (раніше одразу спадав з 0,06 с)', () => {
    const whistle = shell.filter((v) => v.kind === 'osc').reduce((a, b) => (b.f0 > a.f0 ? b : a));
    expect(whistle.f0).toBeGreaterThanOrEqual(1400);
    expect(whistle.held).toBeGreaterThanOrEqual(0.24 - 1e-9);
  });

  it('вибух «Диверсії» звучить, як до п50.2 (колишній рецепт снаряда): пік 0,24, три голоси, кінець 0,36 с', () => {
    const fuse = voicesOf('fuse');
    expect(fuse.length).toBe(3);
    expect(Math.max(...fuse.map((v) => v.vol))).toBe(0.24);
    expect(Math.max(...fuse.map((v) => v.end))).toBeCloseTo(0.36, 9);
  });

  it('довший: звучить довше за 0,36 с (раніше — 0,36), але стихає до кінця слота SHELL_MS — вибух не накладається', () => {
    const end = Math.max(...shell.map((v) => v.end));
    expect(end).toBeGreaterThan(0.36);
    expect(end).toBeLessThanOrEqual(SHELL_MS / 1000 + 1e-9);
    expect(Math.min(...shell.map((v) => v.start))).toBe(0);
  });
});
