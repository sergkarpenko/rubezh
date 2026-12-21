// src/ui/air-voice.ts — звук і репліка пілота на полі перехоплення (п62.5, Т.610, ADR-0322 п. 6–7). Чисті функції без DOM,
// `Math.random()`, `state.rng` і годинника: раунд уже пораховано в ядрі, звук і репліка його лише супроводжують.
// Звук — наявні звуки синтезу, один на подію раунду, у мить її ефекту (`air-fx.ts`: постріл машини 0 с, влучання в
// зонд 0,3 с, у машину й вибух зонда 0,6 с). Репліка — рівно одна за раунд, пріоритет збив > поранений > влучив >
// промах, відступ — своя; варіант — хеш від сіду партії, номера раунду й id машини (як `barkRoll` бою, ADR-0318 п. 5).

import type { SoundName } from './audio';
import { barkRoll, BARK_VARIANTS } from './barks';
import type { Key } from './i18n';
import type { AirEnd, RoundEvent } from './air-fx';

/** Події репліки пілота (ADR-0322 п. 7): влучив · промах · поранений · збив · відступ. */
export type AirBark = 'hit' | 'miss' | 'hurt' | 'down' | 'retreat';

export interface AirCue {
  readonly sound: SoundName;
  readonly at: number; // мс від початку ефекту раунду
}

// Моменти — ті самі, що в ефектах раунду (`air-fx.ts`: SHOT_AT і RETURN_AT).
const SHOT_MS = 300;
const RETURN_MS = 600;
const WING_HIT_MS = 450; // п69.3: `air-fx.ts` WING_HIT_AT

/** Подія репліки раунду за пріоритетом ADR-0322 п. 7; `end` — результат бою після раунду (null — бій іде). */
export function airBarkEvent(e: RoundEvent, end: AirEnd | null): AirBark {
  if (e.choice === 'відступ') return 'retreat';
  if (end === 'shot') return 'down';
  if (e.probeHit && e.probeDamage > 0) return 'hurt';
  return e.fighterHit ? 'hit' : 'miss';
}

/** Ключ репліки пілота раунду: та сама партія (сід), той самий раунд і та сама машина — той самий варіант. */
export function airBarkKey(seed: number, fighterId: number, e: RoundEvent, end: AirEnd | null): Key {
  const event = airBarkEvent(e, end);
  const roll = barkRoll(seed, e.round, 0, 'fighter:' + fighterId, 'air-' + event);
  return `bark.air.${event}.${roll % BARK_VARIANTS}` as Key;
}

/** Звуки раунду (ADR-0322 п. 6): постріл машини — `shot-auto`, влучання в будь-кого — `hit`, збиття — `barrel` разом
 *  з вибухом зонда, відступ — `launch`. */
export function airCues(e: RoundEvent, end: AirEnd | null): AirCue[] {
  if (e.choice === 'відступ') return [{ sound: 'launch', at: 0 }];
  const cues: AirCue[] = [{ sound: 'shot-auto', at: 0 }];
  if (e.fighterHit) cues.push({ sound: 'hit', at: SHOT_MS });
  if (e.wingHit === true && (e.wingDamage ?? 0) > 0) cues.push({ sound: 'hit', at: WING_HIT_MS }); // п69.3: влучання веденого
  if (e.probeHit) cues.push({ sound: 'hit', at: RETURN_MS });
  if (end === 'shot') cues.push({ sound: 'barrel', at: RETURN_MS });
  return cues;
}
