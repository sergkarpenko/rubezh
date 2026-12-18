// п61.2 (Т.594, ADR-0318 п. 8): словник `de` реплік бою — ті самі ключі, що `uk/barks.ts` (tsc); назви — за глосарієм
// `docs/design/glossary-de.md` (der Riss, das Herz, die Stimme, der Ritus).

import type { Dict } from '../../i18n';
import type { BARKS_UK } from '../uk/barks';

export const BARKS_DE: Dict<typeof BARKS_UK> = {
  'bark.kill.0': 'Erledigt!',
  'bark.kill.1': 'Einer weniger.',
  'bark.kill.2': 'Sauber.',
  'bark.miss.0': 'Daneben!',
  'bark.miss.1': 'Flink, das Biest…',
  'bark.miss.2': 'Noch mal.',
  'bark.hurt.0': 'Erwischt!',
  'bark.hurt.1': 'Ich halte durch.',
  'bark.hurt.2': 'Das brennt!',
  'bark.fallen.0': 'Verlust!',
  'bark.fallen.1': 'Stellung halten!',
  'bark.fallen.2': 'Gebt mir Deckung!',
  'bark.reinforce.0': 'Es werden mehr!',
  'bark.reinforce.1': 'Da kommen noch welche!',
  'bark.reinforce.2': 'Neue aus dem Riss!',
  'bark.win.0': 'Sektor sauber.',
  'bark.win.1': 'Wir ziehen ab.',
  'bark.win.2': 'Diesmal — wir.',
  'bark.retreat.0': 'Rückzug!',
  'bark.retreat.1': 'An Bord, schnell!',
  'bark.retreat.2': 'Hat nicht geklappt…',
  'bark.queen.appear': 'Fresst, meine Kinder.',
  'bark.queen.half': 'Das Nest vergisst nicht.',
  'bark.queen.death': '…der Schwarm… verstummt…',
  'bark.warden.appear': 'Das Herz gebe ich nicht her.',
  'bark.warden.half': 'Du kommst nicht durch.',
  'bark.warden.death': 'Das Herz… schlägt…',
  'bark.avatar.appear': 'Hört die Stimme.',
  'bark.avatar.half': 'Die Stimme wird lauter!',
  'bark.avatar.death': 'Stille…',
  'bark.cultist.appear': 'Der Ritus ist nicht aufzuhalten!',
  'bark.cultist.half': 'Wir sind mehr, als du siehst.',
  'bark.cultist.death': 'Das Ritual… lebt…',
};
