// @vitest-environment jsdom
// п56.5 (Т.554, ADR-0303 п. 2, 13): німецькі словники сюжету, навчання й «Як грати» — ті самі ключі, параметри й
// розмітка, що `uk`; без англійських підстановок поза переліком однакових; усі ділянки `DICTS.de` — німецькі; картки,
// поради, «Наступний крок», віхи сценаріїв, сім вкладок «Як грати» і схеми німецькою — без кирилиці; номер зонда й
// відсоток з коду — «Nr. 7», «62 %».
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import htmlRaw from '../../index.html?raw';
import i18nSrc from './i18n.ts?raw';
import { setLang, t, type Entry } from './i18n';
import { STORY_UK } from './i18n/uk/story';
import { STORY_EN } from './i18n/en/story';
import { STORY_DE } from './i18n/de/story';
import { GUIDE_UK } from './i18n/uk/guide';
import { GUIDE_EN } from './i18n/en/guide';
import { GUIDE_DE } from './i18n/de/guide';
import { HELP_UK } from './i18n/uk/help';
import { HELP_EN } from './i18n/en/help';
import { HELP_DE } from './i18n/de/help';
import { createParty, type Party } from '../core/save';
import { STORY_CARDS } from '../core/story';
import type { RegionId } from '../core/regions';
import { SIEGE_ASSAULT_DAYS, SIEGE_DAYS } from '../core/siege';
import { storyView } from './story-card';
import { STORY_TEXTS, STORY_TEXT_MAX, STORY_VARIANTS } from './story-texts';
import { TUT_CARDS, TUT_KEYS } from './tutorial';
import { ADVISOR_TEXTS } from './advisor';
import { NEXT_STEP, nextStepPrefix } from './next-step';
import { scenarioDialogHtml, scenarioShortText } from './screens';
import { SCENARIOS } from '../core/scenarios';
import { createHelp } from './help';
import {
  apScheme,
  betrayalScheme,
  coverScheme,
  firstDayScheme,
  gateChainScheme,
  goalsScheme,
  probeCycleScheme,
  siegeScheme,
} from './help-schemes';
import { probeNo } from './text';
import { pct } from './effects';

const CYR = /[Ѐ-ӿ]/;
type D = Readonly<Record<string, Entry>>;
const forms = (e: Entry): string[] => (typeof e === 'string' ? [e] : Object.values(e).filter((v): v is string => v !== undefined));
const params = (s: string): string[] => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();
const tags = (s: string): string[] => (s.match(/<\/?\w+[^>]*>/g) ?? []).map((m) => m.replace(/^(<\/?\w+).*$/, '$1>'));

const AREAS: readonly (readonly [string, D, D, D])[] = [
  ['story', STORY_UK, STORY_EN, STORY_DE],
  ['guide', GUIDE_UK, GUIDE_EN, GUIDE_DE],
  ['help', HELP_UK, HELP_EN, HELP_DE],
];

/** Рядки, однакові англійською й німецькою: формати, символи, назви, однакові обома мовами (ADR-0303 EARS 2). */
const SAME_AS_EN = new Set([
  'storyLabel.first-win.0',
  'sc.patronLoss',
  'tut-zoom.title',
  'help.version',
  'help.room',
  'help.scene.sabotage',
  'help.scene.nest',
  'hs.betrayal.wait',
  'help.retryHours', // п64.2 (Т.625): «in {h}» — однаково з «neuer Versuch in einem Tag»
]);

beforeAll(() => {
  document.body.innerHTML = htmlRaw.match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
});
afterEach(() => setLang('uk'));

function withHead(card: string, extra: { soldier?: string; choice?: true; regions?: RegionId[] } = {}): Party {
  const p = createParty(7);
  p.story.queue = [{ card, ...extra }];
  p.campaign.doctrine = 'watch';
  return p;
}

describe('п56.5: німецькі словники story, guide, help', () => {
  it('ті самі ключі, {параметри} і теги, що uk; рядки непорожні, без кирилиці й «"»; поза «Як грати» — без «<>&»', () => {
    for (const [area, uk, , de] of AREAS) {
      expect(Object.keys(de).sort(), area).toEqual(Object.keys(uk).sort());
      for (const [k, v] of Object.entries(de)) {
        const u = uk[k]!;
        expect(typeof v, k).toBe(typeof u);
        for (const s of forms(v)) {
          expect(s, k).not.toBe('');
          expect(s, k).not.toMatch(CYR);
          expect(s, k).not.toMatch(area === 'help' ? /"/ : /["<>&]/);
        }
        expect(params(forms(v).join(' ')), k).toEqual(params(forms(u).join(' ')));
        expect(tags(forms(v).join(' ')), k).toEqual(tags(forms(u).join(' ')));
      }
    }
  });

  it('без англійських підстановок: рядок відрізняється від en, крім переліку однакових', () => {
    const same: string[] = [];
    for (const [, , en, de] of AREAS)
      for (const [k, v] of Object.entries(de)) if (JSON.stringify(v) === JSON.stringify(en[k])) same.push(k);
    expect(same.filter((k) => !SAME_AS_EN.has(k))).toEqual([]);
    expect([...SAME_AS_EN].filter((k) => !same.includes(k))).toEqual([]);
  });

  it('`DICTS.de` — лише німецькі ділянки: жодного словника `…_EN` (ADR-0303 п. 13)', () => {
    const de = /\n {2}de: \{([^}]*)\}/.exec(i18nSrc)![1]!;
    expect(de).not.toMatch(/_EN\b/);
    expect(de.match(/\.\.\.\w+_DE\b/g)!.length).toBe(16); // п61.2 (Т.594): + BARKS_DE
  });
});

describe('п56.5: сюжет, навчання й «Як грати» німецькою — без кирилиці', () => {
  it('картки сюжету: текст з пропозицією — до 200 символів; вигляд кожної картки — без кирилиці й {…}', () => {
    setLang('de');
    for (const c of STORY_CARDS) {
      const s = STORY_TEXTS[c.id];
      expect((s.text + (s.offer !== undefined ? ' ' + s.offer : '')).length, c.id).toBeLessThanOrEqual(STORY_TEXT_MAX);
      for (const [i, fx] of (c.choice ?? []).entries())
        if (fx.threat !== undefined && fx.threat > 0) expect(s.labels![i], c.id).toContain(t('sc.threatUp', { n: fx.threat }));
    }
    for (const v of Object.values(STORY_VARIANTS))
      for (const s of Object.values(v.texts)) expect(s.length).toBeLessThanOrEqual(STORY_TEXT_MAX);
    for (const c of STORY_CARDS) {
      const dyn = c.districtAlly || c.deal || c.patron || c.accuse;
      const v = storyView(
        withHead(c.id, {
          ...(c.choice || dyn ? { choice: true as const } : {}),
          ...(c.speaker === 'soldier' ? { soldier: 's1' } : {}),
          ...(dyn ? { regions: c.patron ? ['west', 'north', 'east'] : ['east', 'west'] } : {}),
        })
      )!;
      for (const s of [v.name, v.role, v.text, ...v.buttons.map((b) => b.label + (b.why ?? ''))]) {
        expect(s, c.id).not.toMatch(CYR);
        expect(s, c.id).not.toMatch(/[{}]/);
      }
    }
    const clue = storyView(withHead('betrayal-clue', { choice: true, regions: ['east', 'west'] }))!;
    expect(clue.text).toMatch(/^Die Spur entlastet Ratsherrin Ilona\. Verdächtig: /);
    const deal = storyView(withHead('deal-2', { choice: true, regions: ['south', 'west'] }))!;
    expect(deal.text).toMatch(/^Wieder der Bezirk „Elendsviertel“: /);
    expect(deal.text).toContain('den Anteil des Hafens');
  });

  it('навчання, поради, «Nächster Schritt» і віхи сценаріїв', () => {
    setLang('de');
    const all: string[] = [nextStepPrefix(), scenarioDialogHtml()];
    // п60.2 (ADR-0316): {fitIcon} — місце значка «Усе поле» в пораді «Масштаб» (tutorial.ts ставить svg)
    expect(TUT_CARDS['tut-zoom'].touch.split('{fitIcon}')).toHaveLength(2);
    for (const k of TUT_KEYS) all.push(TUT_CARDS[k].title, TUT_CARDS[k].touch.replace('{fitIcon}', ''), TUT_CARDS[k].mouse);
    all.push(...Object.values(ADVISOR_TEXTS));
    for (const v of Object.values(NEXT_STEP)) {
      const s = typeof v === 'string' ? v : (v as (a: never, b: number) => string)('Hafen' as never, 1.5);
      expect(s.startsWith('Nächster Schritt: '), s).toBe(true);
      all.push(s);
    }
    for (const s of SCENARIOS) all.push(scenarioShortText(s));
    for (const s of all) {
      expect(s).not.toMatch(CYR);
      expect(s).not.toMatch(/\{\w+\}/);
    }
    expect(NEXT_STEP.incident('Hafen', 2)).toBe(
      'Nächster Schritt: ein Zwischenfall im Bezirk „Hafen“ — starte den Einsatz (Fenster 2 Std.)'
    );
  });

  it('«Spielanleitung»: рамка, сім вкладок і схеми; порядкові — «5.», доби облоги — «4. und 8. Tag»', () => {
    setLang('de');
    createHelp({ storageOk: () => true, slotsEmpty: () => true });
    const pane = (id: string): string => document.getElementById('help-' + id)!.innerHTML;
    const head = document.querySelector('#help-screen .help-head')!.innerHTML;
    const tabs = ['basics', 'battle', 'growth', 'city', 'story', 'decisions', 'foes'].map(pane);
    const schemes = [
      apScheme(),
      betrayalScheme(),
      coverScheme(),
      firstDayScheme(),
      gateChainScheme(),
      goalsScheme(),
      probeCycleScheme(),
      siegeScheme(),
    ];
    for (const s of [head, ...tabs, ...schemes]) {
      expect(s).not.toMatch(CYR);
      expect(s).not.toMatch(/\{\w+\}/);
    }
    expect(head).toContain('Spielanleitung');
    expect(document.getElementById('btn-help-close')!.textContent).toBe('Spielen');
    expect(pane('growth')).toContain('„Rekrut“ → „Kämpfer“ → „Feldwebel“ → „Veteran“');
    expect(pane('growth')).toMatch(/mit dem \d+\. Kämpfer/);
    expect(pane('decisions')).toMatch(/nach dem \d+\. gewonnenen Einsatz/);
    const s = siegeScheme();
    const days = SIEGE_ASSAULT_DAYS.map((d) => d + '.');
    expect(s).toContain('Am ' + days.slice(0, -1).join(', ') + ' und ' + days[days.length - 1] + ' Tag');
    expect(s).toContain('Letzte Verteidigung: ' + SIEGE_DAYS + '. Tag');
    expect(s).toContain(SIEGE_DAYS + ' Tage lang');
  });

  it('номер зонда й відсоток з коду: «Nr. 7», «62 %» з нерозривним пробілом; українською й англійською — як були', () => {
    expect([probeNo('probe7'), pct(0.62)]).toEqual(['№7', '62%']);
    setLang('en');
    expect([probeNo('probe7'), pct(0.62)]).toEqual(['№7', '62%']);
    setLang('de');
    expect([probeNo('probe7'), pct(0.62)]).toEqual(['Nr.\u00A07', '62\u00A0%']);
  });
});
