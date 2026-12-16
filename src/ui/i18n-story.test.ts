// п55.5а (Т.530, ADR-0301): словник сюжету — ті самі ключі й параметри в обох мовах; картки, підписи вибору, мовці,
// доктрини, угоди й союзи, рядки рішень партії англійською — без кирилиці; поправки підпису на НГ+ і покровителя
// (`ngLabel`, втрата довіри ×1,5) знаходять фрагмент і в англійському підписі.
import { afterEach, describe, expect, it } from 'vitest';
import { setLang, t, type Entry } from './i18n';
import { STORY_UK } from './i18n/uk/story';
import { STORY_EN } from './i18n/en/story';
import { createParty, type Party } from '../core/save';
import { STORY_CARDS } from '../core/story';
import { ALLY_THREAT_PER_DAY, THREAT_PER_DAY } from '../core/campaign';
import { REGION_IDS, type RegionId } from '../core/regions';
import { ngLabel, storyView } from './story-card';
import {
  ALLY_DISTRICT_LABELS,
  DOCTRINE_NAMES,
  DOCTRINE_TIER1,
  DOCTRINE_TIER2,
  PATRON_LABELS,
  STORY_SPEAKERS,
  STORY_TEXTS,
  STORY_TEXT_MAX,
  STORY_VARIANTS,
  accuseLabel,
  accuseWait,
  dealLabels,
  patronLossLabel,
} from './story-texts';
import { cityAlliesLine, squadDecisionLine } from './decisions';

const CYR = /[Ѐ-ӿ]/;
const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const UK: Readonly<Record<string, Entry>> = STORY_UK;
const EN: Readonly<Record<string, Entry>> = STORY_EN;

afterEach(() => setLang('uk'));

function withHead(card: string, extra: { soldier?: string; choice?: true; regions?: RegionId[] } = {}): Party {
  const p = createParty(7);
  p.story.queue = [{ card, ...extra }];
  p.campaign.doctrine = 'watch';
  return p;
}

// Вигляд кожної картки — як тест «усі картки будують вигляд» у story-card.test.ts
function allViews(): string[] {
  return STORY_CARDS.flatMap((c) => {
    const dyn = c.districtAlly || c.deal || c.patron || c.accuse;
    const v = storyView(
      withHead(c.id, {
        ...(c.choice || dyn ? { choice: true as const } : {}),
        ...(c.speaker === 'soldier' ? { soldier: 's1' } : {}),
        ...(dyn ? { regions: c.patron ? ['west', 'north', 'east'] : ['east', 'west'] } : {}),
      })
    )!;
    return [v.name, v.role, v.text, ...v.buttons.map((b) => b.label + (b.why ?? ''))];
  });
}

describe('п55.5а: словник сюжету uk / en', () => {
  it('ті самі ключі; рядки непорожні, en — без кирилиці, ті самі {параметри}; без «"<>&» (текст іде в розмітку)', () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(UK).sort());
    for (const [k, v] of Object.entries(EN)) {
      for (const s of forms(v)) {
        expect(s, k).not.toBe('');
        expect(s, k).not.toMatch(CYR);
        expect(s, k).not.toMatch(/["<>&]/);
      }
      expect(params(forms(v).join(' ')), k).toEqual(params(forms(UK[k]).join(' ')));
    }
    for (const [k, v] of Object.entries(UK)) for (const s of forms(v)) expect(s, k).not.toMatch(/["<>&]/);
  });

  it('англійською: текст картки з пропозицією — до 200 символів, як українською', () => {
    setLang('en');
    for (const c of STORY_CARDS) {
      const s = STORY_TEXTS[c.id];
      expect((s.text + (s.offer !== undefined ? ' ' + s.offer : '')).length, c.id).toBeLessThanOrEqual(STORY_TEXT_MAX);
    }
    for (const v of Object.values(STORY_VARIANTS))
      for (const s of Object.values(v.texts)) expect(s.length).toBeLessThanOrEqual(STORY_TEXT_MAX);
  });

  it('англійською: вигляд кожної картки, таблиці й рядки рішень — без кирилиці й без {плейсхолдерів}', () => {
    setLang('en');
    const all = [
      ...allViews(),
      ...Object.values(STORY_SPEAKERS).flatMap((s) => [s.name, s.role]),
      ...Object.values(STORY_VARIANTS).flatMap((v) => Object.values(v.texts)),
      ...[DOCTRINE_NAMES, DOCTRINE_TIER1, DOCTRINE_TIER2, PATRON_LABELS, ALLY_DISTRICT_LABELS].flatMap((r) => Object.values(r)),
      patronLossLabel(),
      accuseWait(),
      accuseLabel('Hnat', 10, 5),
      ...dealLabels('east', 'west', 15),
    ];
    const c = createParty(7).campaign;
    c.doctrine = 'techno';
    c.allies = ['curator', 'technomancer', 'rift', 'squad'];
    c.second = { sealed: [], score: null } as never;
    const regions = createParty(7).campaign.regions;
    regions.east.ally = true;
    regions.east.out = true;
    const sq = squadDecisionLine(c)!;
    const city = cityAlliesLine(c, regions)!;
    all.push(sq.text, sq.title, city.text, city.title);
    for (const s of all) {
      expect(s).not.toMatch(CYR);
      expect(s).not.toMatch(/[{}]/);
    }
    expect(patronLossLabel()).toBe('×1.5');
    // підстановки англійською: «from …» уже в `headFrom.*`, «the» — у районі
    const clue = storyView(withHead('betrayal-clue', { choice: true, regions: ['east', 'west'] }))!;
    expect(clue.text).toMatch(/^The trail lifts suspicion from \S/);
    const deal = storyView(withHead('deal-2', { choice: true, regions: ['south', 'west'] }))!;
    expect(deal.text).toMatch(/^Once again, the Slums: /);
    expect(deal.text).toContain('the share of the Port');
    expect(DOCTRINE_TIER2.watch).toBe('squad overwatch at accuracy ×0.85 instead of ×0.7');
  });

  it('поправка підпису на НГ+ і покровителя знаходить фрагмент і в англійському підписі', () => {
    for (const lang of ['uk', 'en'] as const) {
      setLang(lang);
      for (const c of STORY_CARDS)
        c.choice?.forEach((fx, i) => {
          const label = STORY_TEXTS[c.id].labels![i];
          if (fx.threat !== undefined && fx.threat > 0) expect(label, lang + c.id).toContain(t('sc.threatUp', { n: fx.threat }));
          if (fx.trust !== undefined && fx.trust < 0) expect(label, lang + c.id).toContain(t('sc.trustDown', { n: -fx.trust }));
        });
      const pact = STORY_TEXTS['ally-pact'].labels![0];
      expect(pact).toContain(t('sc.pactDay', { a: ALLY_THREAT_PER_DAY, b: THREAT_PER_DAY }));
      expect(ngLabel({ ngPlus: 3 }, 'ally-pact', { ally: 'rift' }, pact)).not.toBe(pact);
      // покровитель в іншому районі — втрата довіри картки району ×1,5 (15 замість 10)
      const p = withHead('incident-east', { choice: true });
      p.campaign.regions.west.patron = true;
      const labels = storyView(p)!.buttons.map((b) => b.label);
      expect(labels[1], lang).toContain(t('sc.trustDown', { n: 15 }));
    }
  });

  it('англійською: картка загону — ім’я й позивний мовою інтерфейсу, у “…”', () => {
    setLang('en');
    const v = storyView(withHead('first-rank', { soldier: 's1' }))!;
    expect(v.name).toMatch(/^“[^”]+” · \S/);
    expect(v.role).toBe('Rubizh squad');
    for (const id of REGION_IDS) expect(STORY_SPEAKERS[id].role).toMatch(/^Head of /);
  });
});
