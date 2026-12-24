// п20.5 (ADR-0169; EARS 4 Фази 20): укриття в UI бою — щиток у прев'ю ходу і рядок у меню на ворогові.
// Чисті функції: стан бою → рівень укриття / текст; малювання щитка — drawCoverShield у src/render.ts.
import { COVER_MULT, hiddenFrom, type CoverLevel, type GameState, type Unit, type Vec2 } from '../core/combat';
import { COVER_SCORE, coverRank } from '../core/ai-utils';
import { unitFigure } from '../core/render-core';
import { t } from './i18n';

// Щиток на клітинці цілі ходу (рішення власника «А. Найслабше»): найгірше укриття клітинки goal
// від видимих гравцеві ворогів, що дістають її (дальність і лінія огляду — як у ШІ, coverRank);
// фланг хоч від одного — без щитка; жоден видимий не дістає — теж без щитка (укриття не діє).
// Бій без опції `cover` (демо) — без щитка.
export function previewCover(state: GameState, sel: Unit, goal: Vec2, visible: ReadonlySet<string>): 'half' | 'full' | null {
  if (!state.cover) return null;
  // п29.3 (аудит PR #612): невидимий привид — поза переліком (інакше щиток видає його місце)
  const enemies = state.units.filter(
    (u) => u.alive && u.side !== sel.side && visible.has(u.pos.x + ',' + u.pos.y) && !hiddenFrom(state, u, sel.side)
  );
  return coverFrom(state, sel, goal, enemies);
}

function coverFrom(state: GameState, u: Unit, at: Vec2, enemies: Unit[]): 'half' | 'full' | null {
  const rank = coverRank(state, u, at, enemies);
  return rank === COVER_SCORE.full ? 'full' : rank === COVER_SCORE.half ? 'half' : null;
}

// Т.714 (ADR-0350, вибір власника «Прикритий від усіх»): чи присідає оперативник у клітинці at — те саме правило, що й
// щиток у прев'ю ходу; foes — вороги там, де їх зараз видно на полі. Турель, цивільні й фігури місій не присідають.
export function takesCover(state: GameState, u: Unit, at: Vec2, foes: Unit[]): boolean {
  if (!state.cover || u.side !== 'player' || u.turret === true || unitFigure(u) !== undefined) return false;
  return coverFrom(state, u, at, foes) !== null;
}

// Рядок меню на ворогові (рішення власника «А. З множником»): укриття цілі від обраного бійця.
// undefined — укриття не діє (бій без `cover`, удар впритул) — рядка немає.
export function coverMenuLine(cover: CoverLevel | undefined): string | null {
  if (cover === undefined) return null;
  const k = '×' + String(COVER_MULT[cover]).replace('.', t('newGame.decimal'));
  if (cover === 'full') return t('cover.full', { k });
  if (cover === 'half') return t('cover.half', { k });
  return t('cover.flank', { k });
}
