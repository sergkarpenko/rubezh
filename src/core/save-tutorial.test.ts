// п24.5 (ADR-0204; ADR-0200 п. 15; EARS 7 Фази 24): ключі навчання в `hints` сейва v6 — необов'язкові. Сейв v6 без
// них (v0.15.0) відкривається з «не показано», решта стану без змін; ключі переживають сейв → лоад; нова партія їх
// не пише (золотий сейв без змін); контрольна точка «незбережених змін» рахується без них (кандидат 224 (б)).
// Сейв із ключами відкривається і у v0.15.0: її розбір перевіряє лише, що `hints` — об'єкт (рядок валідації нижче
// не змінено цим кроком; прогін збірки v0.15.0 на сейві гілки — у записі кроку).
import { describe, expect, it } from 'vitest';
import { createParty, deserializeParty, hintsWithoutTutorial, progressSnapshot, SAVE_VERSION, serializeParty, TUT_KEYS } from './save';

describe('п24.5: ключі навчання в сейві v6', () => {
  it('нова партія ключів навчання не пише; версія сейва — 6', () => {
    const p = createParty(7);
    expect(SAVE_VERSION).toBe(9); // п59.2: v9 — пілоти; п27.2: v8 — сюжетні картки; п25.2: v7 — план бази
    for (const k of TUT_KEYS) expect(p.hints[k]).toBeUndefined();
    expect(serializeParty(p)).not.toContain('tut-');
  });

  it('сейв v6 без ключів навчання: «не показано», решта стану — та сама', () => {
    const p = createParty(7);
    p.hints.intercept = true;
    const back = deserializeParty(serializeParty(p));
    for (const k of TUT_KEYS) expect(back.hints[k]).toBeUndefined();
    expect(back.hints.intercept).toBe(true);
    expect(serializeParty(back)).toBe(serializeParty(p));
  });

  it('показані ключі переживають сейв → лоад; невідомий ключ `tut-*` розбір не ламає', () => {
    const p = createParty(7);
    p.hints['tut-geo'] = true;
    p.hints['tut-select'] = true;
    const raw = JSON.parse(serializeParty(p)) as { state: { hints: Record<string, unknown> } };
    expect(raw.state.hints['tut-geo']).toBe(true);
    raw.state.hints['tut-future'] = true; // ключ новішої версії
    const back = deserializeParty(JSON.stringify(raw));
    expect(back.hints['tut-geo']).toBe(true);
    expect(back.hints['tut-select']).toBe(true);
    expect(back.hints['tut-move']).toBeUndefined();
  });

  it('розбір відхиляє hints не-об’єкт — правило v0.15.0 без змін', () => {
    const raw = JSON.parse(serializeParty(createParty(7))) as { state: { hints: unknown } };
    raw.state.hints = 'так';
    expect(() => deserializeParty(JSON.stringify(raw))).toThrow();
  });

  it('224 (б): контрольна точка без ключів навчання — показ картки не змінює її; інші прапорці — змінюють', () => {
    const p = createParty(7);
    const cp = progressSnapshot(p);
    for (const k of TUT_KEYS) p.hints[k] = true;
    expect(progressSnapshot(p)).toBe(cp);
    expect(serializeParty(p)).not.toBe(serializeParty(createParty(7))); // у сейв ключі йдуть
    p.hints.mission = true;
    expect(progressSnapshot(p)).not.toBe(cp);
    expect(hintsWithoutTutorial(p.hints)).toEqual({ intercept: false, mission: true, repair: false, evac: false });
    expect(p.hints['tut-geo']).toBe(true); // копія — прапорці партії не чіпає
  });
});
