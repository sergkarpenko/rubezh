// п55.3а (Т.528, ADR-0301 п. 4, 9–10): назви за ідентифікатором англійською — за глосарієм `docs/design/glossary-en.md`
// (райони — перекладом, голови районів — транслітом з посадою).

import type { Dict } from '../../i18n';
import type { NAMES_UK } from '../uk/names';

export const NAMES_EN: Dict<typeof NAMES_UK> = {
  'region.west': 'Port',
  'region.north': 'Spires',
  'region.east': 'Industrial Zone',
  'region.south': 'Slums',
  'regionIn.west': 'the Port',
  'regionIn.north': 'the Spires',
  'regionIn.east': 'the Industrial Zone',
  'regionIn.south': 'the Slums',
  'head.west': 'Boatswain Hnat',
  'head.north': 'Councillor Ilona',
  'head.east': 'Foreman Ostap',
  'head.south': 'Old Hanna',
  'headShort.west': 'Hnat',
  'headShort.north': 'Ilona',
  'headShort.east': 'Ostap',
  'headShort.south': 'Hanna',
  'headFrom.west': 'from Boatswain Hnat',
  'headFrom.north': 'from Councillor Ilona',
  'headFrom.east': 'from Foreman Ostap',
  'headFrom.south': 'from Old Hanna',
  'headAcc.west': 'Boatswain Hnat',
  'headAcc.north': 'Councillor Ilona',
  'headAcc.east': 'Foreman Ostap',
  'headAcc.south': 'Old Hanna',
  'traitor.m': 'the traitor',
  'traitor.f': 'the traitor',
  'traitorAcc.m': 'The traitor',
  'traitorAcc.f': 'The traitor',
  'enemy.demon': 'Demon',
  'enemy.hound': 'Hound',
  'enemy.golem': 'Golem',
  'enemy.eye': 'Eye',
  'trophy.champion': 'champion',
};
