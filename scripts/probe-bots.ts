// scripts/probe-bots.ts — два боти виміру балансу (Т.824, ADR-0375 п. 7): `--bot G` (типово) — чинний `CAMPAIGN_POLICY`,
// штурмовик якого стріляє «Громом»; `--bot J` — той самий зі штурмовиком із «Гейзером». Ціль «норми» й «складного»
// (85 / 70 ± 5, перша мета — 94,7 / 89,8 ± 5, «НГ+1» — 60 ± 10) звіряється із середнім арифметичним двох часток на тих
// самих сідах, «легкого» — з ботом G.
// Другий бот живе лише тут: партій гравця, «Авто» й «Сценаріїв» він не грає.
import { CAMPAIGN_POLICY, type PartyBotPolicy } from '../src/core/party-bot';

/** Політика бота за прапорцем `--bot G|J` рядка запуску скрипта. */
export function probePolicy(argv: readonly string[] = process.argv): PartyBotPolicy {
  const i = argv.indexOf('--bot');
  const bot = i >= 0 ? argv[i + 1] : 'G';
  if (bot === 'G') return CAMPAIGN_POLICY;
  if (bot === 'J') return { ...CAMPAIGN_POLICY, weaponRoles: { ...CAMPAIGN_POLICY.weaponRoles, assault: 'jet' } };
  throw new Error(`--bot ${bot}: G («Грім») | J («Гейзер»)`);
}
