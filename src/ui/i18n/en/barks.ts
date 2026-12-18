// п61.2 (Т.594, ADR-0318 п. 8): словник `en` реплік бою — ті самі ключі, що `uk/barks.ts` (tsc); назви — за глосарієм
// `docs/design/glossary-en.md` (the Rift, the Heart, the Voice, the Rite).

import type { Dict } from '../../i18n';
import type { BARKS_UK } from '../uk/barks';

export const BARKS_EN: Dict<typeof BARKS_UK> = {
  'bark.kill.0': 'Got one!',
  'bark.kill.1': 'One down.',
  'bark.kill.2': 'Clear.',
  'bark.miss.0': 'Missed!',
  'bark.miss.1': 'Slippery…',
  'bark.miss.2': 'Again.',
  'bark.hurt.0': 'I’m hit!',
  'bark.hurt.1': 'Holding on.',
  'bark.hurt.2': 'That burns!',
  'bark.fallen.0': 'We lost one!',
  'bark.fallen.1': 'Hold the line!',
  'bark.fallen.2': 'Cover me!',
  'bark.reinforce.0': 'There’s more of them!',
  'bark.reinforce.1': 'More coming!',
  'bark.reinforce.2': 'Fresh ones from the Rift!',
  'bark.win.0': 'Sector clear.',
  'bark.win.1': 'Pulling out.',
  'bark.win.2': 'This time, we win.',
  'bark.retreat.0': 'Fall back!',
  'bark.retreat.1': 'On board, quick!',
  'bark.retreat.2': 'It didn’t work…',
  'bark.queen.appear': 'Feed, my children.',
  'bark.queen.half': 'The nest remembers.',
  'bark.queen.death': '…the swarm… falls silent…',
  'bark.warden.appear': 'I will not yield the Heart.',
  'bark.warden.half': 'You shall not pass.',
  'bark.warden.death': 'The Heart… beats…',
  'bark.avatar.appear': 'Hear the Voice.',
  'bark.avatar.half': 'The Voice grows louder!',
  'bark.avatar.death': 'Silence…',
  'bark.cultist.appear': 'The Rite cannot be stopped!',
  'bark.cultist.half': 'There are more of us than you see.',
  'bark.cultist.death': 'The ritual… lives…',
};
