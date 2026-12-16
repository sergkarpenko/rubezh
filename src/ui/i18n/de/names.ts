// п56.3 (Т.552, ADR-0303 п. 2, 13): назви за ідентифікатором німецькою — за глосарієм `docs/design/glossary-de.md`
// (райони — перекладом, голови районів — транслітом з посадою). Відмінки: `regionIn.*` — з прийменником і артиклем
// («im Hafen», «in den Türmen»), тож німецькі шаблони з `{region}` від `regionIn` пишуть без «in» (зокрема
// `res.tileIn` бою — п56.4); `headFrom.*` і `headAcc.*` — знахідний («entlastet Bootsmann Hnat»).

import type { Dict } from '../../i18n';
import type { NAMES_UK } from '../uk/names';

export const NAMES_DE: Dict<typeof NAMES_UK> = {
  'region.west': 'Hafen',
  'region.north': 'Türme',
  'region.east': 'Industriegebiet',
  'region.south': 'Elendsviertel',
  'regionIn.west': 'im Hafen',
  'regionIn.north': 'in den Türmen',
  'regionIn.east': 'im Industriegebiet',
  'regionIn.south': 'im Elendsviertel',
  'head.west': 'Bootsmann Hnat',
  'head.north': 'Ratsherrin Ilona',
  'head.east': 'Vorarbeiter Ostap',
  'head.south': 'die alte Hanna',
  'headShort.west': 'Hnat',
  'headShort.north': 'Ilona',
  'headShort.east': 'Ostap',
  'headShort.south': 'Hanna',
  'headFrom.west': 'Bootsmann Hnat',
  'headFrom.north': 'Ratsherrin Ilona',
  'headFrom.east': 'Vorarbeiter Ostap',
  'headFrom.south': 'die alte Hanna',
  'headAcc.west': 'Bootsmann Hnat',
  'headAcc.north': 'Ratsherrin Ilona',
  'headAcc.east': 'Vorarbeiter Ostap',
  'headAcc.south': 'die alte Hanna',
  'traitor.m': 'der Verräter',
  'traitor.f': 'die Verräterin',
  'traitorAcc.m': 'Der Verräter',
  'traitorAcc.f': 'Die Verräterin',
  'trophy.champion': 'Champion',
};
