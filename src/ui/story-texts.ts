// src/ui/story-texts.ts (п27.3, ADR-0222): мовці й тексти сюжетних карток.
// Рішення власника 01.12.2026 (кнопками): «Ім'я і роль (Рекомендовано)» — імена й ролі мовців, «Так, ці тексти
// (Рекомендовано)» — тексти карток, підписи варіантів, рядки журналу й «Наступний крок» дослівно з повідомлення
// сесії Т.272 (тексти Шпилів, Промзони й Нетрів — тим самим тоном, з бонусом свого району). Текст — до 200 символів,
// у картці одна думка; картка загону — з позивним і ім'ям бійця ({callsign}, {name}).

import { entryOf } from '../core/lookup';
import {
  ALLY_ALLOWANCE_PCT,
  ALLY_PACT_FLOOR,
  ALLY_SALARY_PCT,
  ALLY_THREAT_PER_DAY,
  ALLY_TROPHY_MULT,
  THREAT_PER_DAY,
} from '../core/campaign';
import { DOCTRINE_ACCURACY, DOCTRINE_AID_BONUS, DOCTRINE_ASSAULT_AP, DOCTRINE_OVERWATCH, type DoctrineId } from '../core/doctrine';
import { OVERWATCH_ACC_PENALTY } from '../core/combat';
import {
  INDUSTRY_FORGE_TICKS_PCT,
  PATRON_LOSS_PCT,
  PORT_FORGE_PRICE_PCT,
  REGION_IDS,
  SLUMS_HIRE_PCT,
  SPIRES_RADAR_BONUS,
  type RegionId,
} from '../core/regions';
import { STORY_TRUST } from '../core/story';
import { SORTIE_TURN_LIMIT } from '../core/third-goal';
import type { CampaignState } from '../core/campaign';
import { hasKey, t, type Key, type Params } from './i18n';
import { STORY_UK } from './i18n/uk/story';

/** Мовець картки в UI: голова району — свій для кожного району; боєць — з ростеру (портрет бійця). */
export type StorySpeakerKey = 'curator' | 'technomancer' | RegionId | 'rift' | 'guide';

export interface StorySpeakerInfo {
  name: string; // ім'я в заголовку картки (Голос Розриву — без імені)
  role: string; // роль під іменем
  col: number; // стовпець атласа assets/speakers.png
}

// п55.5а (Т.530, ADR-0301 п. 8–9): тексти — словником `story` (`./i18n/{uk,en}/story.ts`); таблиці лишились таблицями з
// гетерами — мовою інтерфейсу на мить звертання, а не імпорту (як `ROLE_INFO`, п55.4а).

/** Об'єкт з гетерами `ключ → текст` (перелічувані: `Object.values`, `toEqual` у тестах читають їх). */
function textRecord<K extends string>(keys: readonly K[], text: (k: K) => string): Record<K, string> {
  const out = {} as Record<K, string>;
  for (const k of keys) Object.defineProperty(out, k, { get: () => text(k), enumerable: true });
  return out;
}

const SPEAKER_COLS: Record<StorySpeakerKey, number> = {
  curator: 0,
  technomancer: 1,
  west: 2,
  north: 3,
  east: 4,
  south: 5,
  rift: 6,
  guide: 7, // п30.9 (ADR-0254): стовпець 7 — з аркуша п30.9
};

export const STORY_SPEAKERS = Object.fromEntries(
  (Object.keys(SPEAKER_COLS) as StorySpeakerKey[]).map((k) => [
    k,
    {
      get name() {
        return t(`speaker.${k}.name`);
      },
      get role() {
        return t(`speaker.${k}.role`);
      },
      col: SPEAKER_COLS[k],
    },
  ])
) as Record<StorySpeakerKey, StorySpeakerInfo>;

export interface StoryText {
  text: string;
  offer?: string; // лише на картці з вибором (перший інцидент партії) — речення пропозиції після тексту
  labels?: readonly string[]; // підписи варіантів вибору з наслідком (п30.3: доктрина — три)
}

/** Ідентифікатор сюжетної картки — з ключів `story.<картка>` словника (tsc ловить картку без тексту). */
type StoryId = { [K in Key]: K extends `story.${infer I}` ? I : never }[Key];

// Числа з констант ядра в текстах і підписах (числа вибору — у словнику; їх звіряє тест зі STORY_MONEY / _THREAT / _TRUST)
const pct = (x: number): number => Math.round(x * 100);
const STORY_PARAMS: Params = {
  allowance: ALLY_ALLOWANCE_PCT - 100,
  salary: 100 - ALLY_SALARY_PCT,
  floor: ALLY_PACT_FLOOR,
  pactDay: ALLY_THREAT_PER_DAY,
  threatDay: THREAT_PER_DAY,
  trophy: ALLY_TROPHY_MULT,
  ap: DOCTRINE_ASSAULT_AP,
  accuracy: pct(DOCTRINE_ACCURACY),
  aid: DOCTRINE_AID_BONUS,
  turns: SORTIE_TURN_LIMIT,
};

function storyEntry(id: StoryId): StoryText {
  return {
    get text() {
      return t(`story.${id}`, STORY_PARAMS);
    },
    get offer() {
      const k = `storyOffer.${id}`;
      return hasKey(k) ? t(k) : undefined;
    },
    get labels() {
      const out: string[] = [];
      for (let i = 0; hasKey(`storyLabel.${id}.${i}`); i++) out.push(t(`storyLabel.${id}.${i}` as Key, STORY_PARAMS));
      return out.length > 0 ? out : undefined;
    },
  };
}

const STORY_IDS = Object.keys(STORY_UK).flatMap((k) => (/^story\.([^.]+)$/.exec(k)?.[1] as StoryId | undefined) ?? []);
export const STORY_TEXTS: Record<string, StoryText> = Object.fromEntries(STORY_IDS.map((id) => [id, storyEntry(id)]));

/** п36.7: підписи картки сліду — «Чекати слідів» і звинувачення підозрюваного з наслідком хибного. */
export const accuseWait = (): string => t('sc.accuseWait');
export function accuseLabel(name: string, trust: number, threat: number): string {
  return t('sc.accuse', { name, trust, threat });
}

/**
 * п30.9 (ADR-0254; ADR-0246 п. 19): репліки карток третьої мети за рішеннями партії — вхід за союзником науки
 * (Ярема чи Зоряна), перша вилазка — за доктриною, перемога — за угодою з Голосом чи клятвою загону. Ключа немає
 * серед варіантів (рішення не ухвалено) — текст STORY_TEXTS.
 */
const variant = <K extends string>(id: string, keys: readonly K[]): Record<K, string> =>
  textRecord(keys, (k) => t(`storyVar.${id}.${k}` as Key));
export const STORY_VARIANTS: Record<string, { key: (c: CampaignState | undefined) => string | undefined; texts: Record<string, string> }> =
  {
    'third-goal': {
      key: (c) => (c?.allies ?? []).find((a) => a === 'curator' || a === 'technomancer'),
      texts: variant('third-goal', ['curator', 'technomancer']),
    },
    'sortie-1': {
      key: (c) => c?.doctrine,
      texts: variant('sortie-1', ['assault', 'watch', 'techno']),
    },
    'victory-3': {
      key: (c) => (c?.allies ?? []).find((a) => a === 'rift' || a === 'squad'),
      texts: variant('victory-3', ['rift', 'squad']),
    },
  };

/** п30.9: текст картки з урахуванням репліки за рішенням партії (STORY_VARIANTS). */
export function storyText(id: string, c: CampaignState | undefined): string | undefined {
  const v = entryOf(STORY_VARIANTS, id);
  const k = v?.key(c);
  return (k !== undefined ? v?.texts[k] : undefined) ?? entryOf(STORY_TEXTS, id)?.text;
}

const DOCTRINES: readonly DoctrineId[] = ['assault', 'watch', 'techno'];
const decimal = (x: number): string => String(x).replace('.', t('newGame.decimal'));

/** п30.5 (ADR-0250): бонус першого щабля — підказка рядка доктрини в «Ростері загону». */
export const DOCTRINE_TIER1: Record<DoctrineId, string> = textRecord(DOCTRINES, (d) => t(`doctrine.tier1.${d}`, STORY_PARAMS));

/** п30.3: назви доктрин і бонус другого щабля (текст картки 'doctrine-2'). */
export const DOCTRINE_NAMES: Record<DoctrineId, string> = textRecord(DOCTRINES, (d) => t(`doctrine.name.${d}`));
export const DOCTRINE_TIER2: Record<DoctrineId, string> = textRecord(DOCTRINES, (d) =>
  t(`doctrine.tier2.${d}`, { ...STORY_PARAMS, watch: decimal(DOCTRINE_OVERWATCH), base: decimal(OVERWATCH_ACC_PENALTY) })
);

/** п30.3: підписи варіантів картки покровителя — подвоєний бонус району. */
const off = (p: number): number => 2 * (100 - p);
const PATRON_PCT: Record<RegionId, number> = {
  west: off(PORT_FORGE_PRICE_PCT),
  north: 2 * SPIRES_RADAR_BONUS,
  east: off(INDUSTRY_FORGE_TICKS_PCT),
  south: off(SLUMS_HIRE_PCT),
};
export const PATRON_LABELS: Record<RegionId, string> = textRecord(REGION_IDS, (r) =>
  t(`sc.patron.${r}`, { pct: PATRON_PCT[r], n: PATRON_PCT[r] })
);
export const patronLossLabel = (): string => t('sc.patronLoss', { x: decimal(PATRON_LOSS_PCT / 100) });

/** п30.3: підписи угоди — прийняти (вигода {a}, втрата {b}; loss — з ×1,5 покровительства, аудит PR #624) чи відмовити. */
export function dealLabels(a: RegionId, b: RegionId, loss: number = STORY_TRUST): string[] {
  return [t('sc.deal', { gain: STORY_TRUST, a: ALLY_DISTRICT_GEN[a], loss, b: ALLY_DISTRICT_GEN[b] }), t('sc.dealRefuse')];
}

/** п30.2: район у тексті розвилки голів (родовий — «до Порту») і підпис варіанта союзу з бонусом району. */
export const ALLY_DISTRICT_GEN: Record<RegionId, string> = textRecord(REGION_IDS, (r) => t(`regionGen.${r}`));
export const ALLY_DISTRICT_LABELS: Record<RegionId, string> = textRecord(REGION_IDS, (r) => t(`sc.ally.${r}`));

/** Межа тексту картки (ADR-0220 п. 12): текст разом з пропозицією вибору. */
export const STORY_TEXT_MAX = 200;
