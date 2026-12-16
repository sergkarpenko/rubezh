// п30.5 (ADR-0250; ADR-0246 п. 20; рішення власника «Як в ADR»): рішення партії в панелях — доктрина й клятва загону
// в «Ростері загону», союзники (міста й голова району) рядком у картці району (п42.3, була панель «Райони»), покровитель — ★★ біля назви району.
// Лише текст: стан — з ядра (campaign.ts, doctrine.ts), числа — з констант ядра.
import {
  ALLY_ALLOWANCE_PCT,
  ALLY_PACT_FLOOR,
  ALLY_SALARY_PCT,
  ALLY_THREAT_PER_DAY,
  ALLY_TROPHY_MULT,
  THREAT_PER_DAY,
  ngThreatShown,
  hasAlly,
  type AllyId,
  type CampaignState,
} from '../core/campaign';
import { doctrineTier } from '../core/doctrine';
import { REGION_IDS, type Regions } from '../core/regions';
import { ALLY_DISTRICT_GEN, DOCTRINE_NAMES, DOCTRINE_TIER1, DOCTRINE_TIER2, STORY_SPEAKERS } from './story-texts';
import { t } from './i18n';

export interface DecisionLine {
  text: string;
  title: string;
}

/** Рядок «Ростеру загону»: доктрина зі щаблем і клятва загону; null — жодного з двох. */
export function squadDecisionLine(c: Pick<CampaignState, 'doctrine' | 'second' | 'allies'>): DecisionLine | null {
  const parts: string[] = [];
  const tips: string[] = [];
  const d = c.doctrine;
  if (d !== undefined) {
    const tier = doctrineTier(c);
    parts.push(t('dec.doctrine', { d: DOCTRINE_NAMES[d], tier: tier === 2 ? 'II' : 'I' }));
    tips.push(
      t('dec.doctrineTip', { d: DOCTRINE_NAMES[d], bonus: DOCTRINE_TIER1[d] }) +
        (tier === 2 ? t('dec.doctrineTip2', { bonus: DOCTRINE_TIER2[d] }) : '')
    );
  }
  if (hasAlly(c, 'squad')) {
    parts.push(t('dec.oath'));
    tips.push(t('dec.oathTip', { n: ALLY_TROPHY_MULT }));
  }
  return parts.length === 0 ? null : { text: parts.join(' · '), title: tips.join('\n') };
}

// союзники міста: назва — ім'я мовця розвилки, підказка — ефект
// п34.2 (Т.351, ADR-0267 Т8): угода з Голосом на щаблі «Нової гри+» — приріст доби з множником щабля (ngThreatShown)
type Ng = Pick<CampaignState, 'ngPlus'>;
const CITY_ALLIES: readonly { id: Exclude<AllyId, 'squad'>; tip: (c: Ng) => string }[] = [
  { id: 'curator', tip: () => t('dec.curatorTip', { pct: ALLY_ALLOWANCE_PCT - 100 }) },
  { id: 'technomancer', tip: () => t('dec.technoTip', { pct: 100 - ALLY_SALARY_PCT }) },
  {
    id: 'rift',
    tip: (c) => t('dec.riftTip', { floor: ALLY_PACT_FLOOR, a: ngThreatShown(c, ALLY_THREAT_PER_DAY), b: ngThreatShown(c, THREAT_PER_DAY) }),
  },
];
const allyName = (id: Exclude<AllyId, 'squad'>): string => STORY_SPEAKERS[id].name;

/** Рядок «Районів»: союзники міста (куратор, техномантка, Голос) і голова району-союзника; null — немає. */
export function cityAlliesLine(c: Pick<CampaignState, 'allies' | 'ngPlus'>, regions?: Regions): DecisionLine | null {
  const got = CITY_ALLIES.filter((a) => hasAlly(c, a.id)).map((a) => ({ name: allyName(a.id), tip: a.tip(c) }));
  for (const id of REGION_IDS)
    if (regions?.[id].ally === true)
      got.push({
        name: t('dec.head', { region: ALLY_DISTRICT_GEN[id] }),
        tip: t('dec.headTip') + (regions[id].out ? t('dec.headOut') : ''),
      });
  if (got.length === 0) return null;
  return {
    text: t('dec.allies', { list: got.map((a) => a.name).join(' · ') }),
    title: got.map((a) => a.name + ' — ' + a.tip).join('\n'),
  };
}
