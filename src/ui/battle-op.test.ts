import { describe, expect, it } from 'vitest';
import { OP_VIEW, battleKindLabel, battleKindScene } from './battle-op';
import { INCIDENT_WORD } from './incidents-panel';

// п53.10 (Т.512): таблиця назв і сцен бою кампанії — ті самі тексти й сцени, що давав тернарник у drawBattle
describe('OP_VIEW (п53.10)', () => {
  it('назви в контекст-стрічці — як до таблиці', () => {
    expect(Object.fromEntries(Object.entries(OP_VIEW).map(([op, v]) => [op, v.label]))).toEqual({
      штурм: 'штурм бази',
      брама: 'Брама Розриву',
      серце: 'Серце Розриву',
      печать: 'печать Розриву',
      вилазка: 'вилазка по той бік',
      джерело: 'джерело Голосу',
      обряд: 'Обряд',
      ритуал: 'Зірвати ритуал',
      'штурм району': 'Штурм району',
      'остання оборона': 'Остання оборона',
    });
  });

  it('сцени поля: по той бік, мапа бази, без рамок висадки', () => {
    const pick = (f: 'beyond' | 'baseMap' | 'noZone'): string[] =>
      Object.entries(OP_VIEW)
        .filter(([, v]) => v[f])
        .map(([op]) => op)
        .sort();
    expect(pick('beyond')).toEqual(['вилазка', 'джерело'].sort());
    expect(pick('baseMap')).toEqual(['остання оборона', 'штурм'].sort());
    expect(pick('noZone')).toEqual(['вилазка', 'джерело', 'ритуал'].sort());
  });

  it('battleKindLabel: бій кампанії — з таблиці, раніше за інцидент; інцидент — слово; зонд — тип', () => {
    expect(battleKindLabel({ op: 'штурм району', incident: 'оборона', kind: 'збирач' })).toBe('Штурм району');
    expect(battleKindLabel({ incident: 'ескорт', kind: 'збирач' })).toBe(INCIDENT_WORD.ескорт);
    expect(battleKindLabel({ kind: 'розвідник' })).toBe('розвідник');
  });

  it('battleKindScene (#1158): сцена «Спорядження» — бій кампанії, інцидент, зонд; у штурму бази сцени немає', () => {
    expect(Object.fromEntries(Object.entries(OP_VIEW).map(([op, v]) => [op, v.scene]))).toEqual({
      штурм: null,
      брама: 'gate',
      серце: 'heart',
      печать: 'seal',
      вилазка: 'sortie',
      джерело: 'finale',
      обряд: 'rite',
      ритуал: 'ritual',
      'штурм району': 'storm',
      'остання оборона': 'last-stand',
    });
    expect(battleKindScene({ op: 'штурм району', incident: 'оборона', kind: 'збирач' })).toBe('storm');
    expect(battleKindScene({ op: 'штурм', kind: 'збирач' })).toBeNull();
    expect(battleKindScene({ incident: 'ескорт', kind: 'збирач' })).toBe('inc-escort');
    expect(battleKindScene({ kind: 'збирач' })).toBe('probe-harvester');
    expect(battleKindScene({ kind: 'розвідник' })).toBe('probe-scout');
  });
});
