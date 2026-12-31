// @vitest-environment jsdom
// src/ui/answers-p90-3.test.ts
// п90.3 (Т.841; ADR-0379 п. 13, 14 (в), 17, 18): журнал і тексти відповідей демонів трьома мовами; тексти правил, що ще
// вимкнені, гравцеві не показано.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { SKYLARK_VISION, type GameEvent } from '../core/combat';
import { setLang, t } from './i18n';
import { battleEventText } from './journal';

const flag = vi.hoisted(() => ({ on: false }));
vi.mock('../core/combat', async (real) => {
  const core = await real<typeof import('../core/combat')>();
  return Object.defineProperty({ ...core }, 'DEMON_ANSWERS_IN_PLAY', { get: () => flag.on, enumerable: true });
});
const { TACTICS_ACTIONS } = await import('./toolbar');
const { createHelp } = await import('./help');
const helpHtml = (): string => {
  document.body.innerHTML = '<div id="help-screen"></div>';
  createHelp({ storageOk: () => true, slotsEmpty: () => true });
  return document.getElementById('help-screen')!.innerHTML;
};

const LANGS = ['uk', 'en', 'de'] as const;
afterEach(() => {
  setLang('uk');
  flag.on = false;
});

describe('п90.3: журнал', () => {
  const pos = { x: 4, y: 7 };
  const row = (e: GameEvent, seen = true): unknown =>
    battleEventText(
      e,
      (id) => id.toUpperCase(),
      () => false,
      () => seen,
      () => seen
    );
  const shot = (k: 'lark' | 'sight', hit: boolean): GameEvent => ({
    type: 'barrel_shot',
    shooterId: 'u',
    pos,
    mode: 'aimed',
    hit,
    [k]: true,
  });

  it('постріл Ока, падіння, знак, постріл бійця, кінець — рядками ADR-0379 п. 17', () => {
    const all = LANGS.map((l) => {
      setLang(l);
      return [
        row(shot('lark', true)),
        row({ type: 'skylark_end', pos, shot: true }),
        row({ type: 'rift_sight', unitId: 'c', pos }),
        row(shot('sight', false)),
        row({ type: 'rift_sight_end', pos }),
      ].map((r) => (r as { text: string }).text);
    });
    expect(all).toEqual([
      [
        'U → «Жайвір» (прицільний): влучання',
        '⌖ «Жайвора» збито над (4, 7)',
        '◬ C відкриває Погляд Розриву над (4, 7)',
        'U → Погляд Розриву (прицільний): промах',
        '◬ Погляд Розриву згас',
      ],
      [
        'U → Skylark (aimed): hit',
        '⌖ The Skylark is shot down over (4, 7)',
        '◬ C opens a Rift Sight over (4, 7)',
        'U → Rift Sight (aimed): miss',
        '◬ The Rift Sight is gone',
      ],
      [
        'U → Lerche (Gezielt): Treffer',
        '⌖ Die Lerche wird über (4, 7) abgeschossen',
        '◬ C öffnet eine Risssicht über (4, 7)',
        'U → Risssicht (Gezielt): daneben',
        '◬ Die Risssicht ist fort',
      ],
    ]);
  });

  it('заклинача в тумані не названо, а рядок є; «Жайвір» за відліком — чинний рядок', () => {
    expect(row({ type: 'rift_sight', unitId: 'c', pos }, false)).toEqual({
      text: '◬ ворог відкриває Погляд Розриву над (4, 7)',
      cls: 'lose',
    });
    expect(row({ type: 'rift_sight_end', pos, shot: true }, false)).toEqual({ text: '◬ Погляд Розриву згас', cls: 'win' });
    expect(row({ type: 'skylark_end', pos })).toEqual({ text: '⌖ «Жайвір» згас', cls: '' });
  });
});

describe('п90.3: підказки й «Як грати»', () => {
  const hint = (id: string): string => TACTICS_ACTIONS.find((a) => a.id === id)!.hint;
  // слова, яких до ввімкнення відповідей (п90.4) у грі бути не має, а після — мають усі
  const HINTS = {
    uk: ['Око збиває його променем)', 'трутні й Око його не зводять'],
    en: ['an Eye shoots it down)', 'drones and Eyes do not set it off'],
    de: ['ein Auge schießt sie ab)', 'Drohnen und Augen lösen ihn nicht aus'],
  };
  const HELP = {
    uk: ['Око збиває його променем); «Кріт»', 'трутні й Око пролітають над ним.', 'раз за бій — Погляд Розриву (знак видає загін).'],
    en: [
      'an Eye shoots it down); the Forge’s Mole',
      'drones and Eyes fly over it.',
      'once per battle a Rift Sight (a sign reveals your squad).',
    ],
    de: ['Augen schießen sie ab; Maulwurf', 'Drohnen und Augen überfliegen sie.', 'einmal pro Kampf Risssicht (Zeichen verrät den Trupp).'],
  };

  it.each(LANGS)('%s: речення про відповіді демонів — лише коли їх увімкнено', (l) => {
    setLang(l);
    const now = (): [string, string] => [hint('skylark') + hint('mole'), helpHtml()];
    const [offHint, offHelp] = now();
    for (const s of HINTS[l]) expect(offHint).not.toContain(s);
    for (const s of HELP[l]) expect(offHelp).not.toContain(s);
    flag.on = true;
    const [onHint, onHelp] = now();
    for (const s of HINTS[l]) expect(onHint).toContain(s);
    for (const s of HELP[l]) expect(onHelp).toContain(s);
    expect(onHelp).not.toMatch(/\{\w+\}/);
  });

  it('підказка знака — радіус з ядра', () => {
    const all = LANGS.map((l) => (setLang(l), t('in.sight.hint', { r: SKYLARK_VISION })));
    expect(all).toEqual([
      'Погляд Розриву: демони бачать у радіусі 4; постріл знімає',
      'Rift Sight: demons see within radius 4; a shot clears it',
      'Risssicht: Dämonen sehen im Radius 4; ein Schuss löscht sie',
    ]);
  });
});
