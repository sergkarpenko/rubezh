// @vitest-environment jsdom
// src/ui/story-card.test.ts (п27.3, ADR-0222): тексти, вигляд і вікно сюжетної картки.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createParty, type Party } from '../core/save';
import { STORY_CARDS, STORY_MONEY, STORY_THREAT, STORY_TRUST, storyCard, type StoryEffect } from '../core/story';
import {
  STORY_SCENE_CARDS,
  STORY_STORE_KEY,
  createStoryCard,
  ngLabel,
  soldierLabel,
  speakerHtml,
  storyCardHtml,
  storySceneUrl,
  storyView,
} from './story-card';
import {
  ALLY_DISTRICT_LABELS,
  DOCTRINE_TIER2,
  PATRON_LABELS,
  patronLossLabel,
  STORY_SPEAKERS,
  STORY_TEXTS,
  STORY_TEXT_MAX,
} from './story-texts';
import { DOCTRINE_AID_BONUS, DOCTRINE_ASSAULT_AP } from '../core/doctrine';
import { REGION_IDS, type RegionId } from '../core/regions';
import { ALLY_ALLOWANCE_PCT, ALLY_PACT_FLOOR, ALLY_SALARY_PCT, ALLY_THREAT_PER_DAY, ALLY_TROPHY_MULT } from '../core/campaign';

const sign = (n: number): string => (n > 0 ? '+' : '−') + Math.abs(n);

// Підпис варіанта називає кожен наслідок ядра тим самим числом і знаком
function effectParts(fx: StoryEffect): string[] {
  const parts: string[] = [];
  if (fx.money !== undefined) parts.push(sign(fx.money));
  if (fx.threat !== undefined) parts.push(sign(fx.threat) + ' загрози');
  if (fx.trust !== undefined) parts.push(sign(fx.trust) + ' довіри');
  return parts;
}

function withHead(p: Party, card: string, extra: { soldier?: string; choice?: true; regions?: RegionId[] } = {}): Party {
  p.story.queue = [{ card, ...extra }];
  return p;
}

describe('п27.3: тексти карток (рішення власника «Так, ці тексти»)', () => {
  it('кожна з 39 карток (п27.4 — ще 7) каталогу має текст, і зайвих текстів немає', () => {
    expect(STORY_CARDS).toHaveLength(66); // п40.3: ще 5 «Облоги міста»; п36.7: ще 6 «Зради в місті»; п30.2: ще три розвилки із союзниками; п30.3: доктрина ×2, покровитель, 2 угоди; п30.9: 8 третьої мети
    expect(Object.keys(STORY_TEXTS).sort()).toEqual(STORY_CARDS.map((c) => c.id).sort());
  });
  it('текст разом з пропозицією вибору — до 200 символів', () => {
    for (const c of STORY_CARDS) {
      const t = STORY_TEXTS[c.id];
      const full = t.text + (t.offer !== undefined ? ' ' + t.offer : '');
      expect(full.length, c.id).toBeLessThanOrEqual(STORY_TEXT_MAX);
    }
  });
  it('підписи є лише в карток з вибором, і числа в підписах — числа ядра', () => {
    expect([STORY_MONEY, STORY_THREAT, STORY_TRUST]).toEqual([100, 3, 10]);
    for (const c of STORY_CARDS) {
      const t = STORY_TEXTS[c.id];
      if (c.choice === undefined) {
        expect(t.labels, c.id).toBeUndefined();
        expect(t.offer, c.id).toBeUndefined();
        continue;
      }
      expect(t.labels, c.id).toHaveLength(c.choice.length); // п30.3: доктрина — три
      c.choice.forEach((fx, i) => {
        for (const part of effectParts(fx)) expect(t.labels![i], c.id + ' ' + i).toContain(part);
      });
    }
  });
  it('картки інцидентів мають пропозицію; «Пеленг брами» і загроза 40 — різні підписи (ризик ADR-0221)', () => {
    for (const r of ['west', 'north', 'east', 'south']) expect(STORY_TEXTS['incident-' + r].offer).toBeTruthy();
    expect(STORY_TEXTS['gate-bearing'].labels).not.toEqual(STORY_TEXTS['threat-40'].labels);
  });
  it('вісім мовців — вісім різних стовпців атласа 0–7 (п30.9: Провідниця — 7), імена й ролі дослівно', () => {
    expect(
      Object.values(STORY_SPEAKERS)
        .map((s) => s.col)
        .sort()
    ).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(STORY_SPEAKERS.curator).toEqual({ name: 'Ярема', role: 'Куратор «Рубежу»', col: 0 });
    expect(STORY_SPEAKERS.rift.name).toBe('Голос Розриву');
  });
});

describe('п27.3: вигляд голови черги', () => {
  it('черга порожня — null; нова партія — старт Куратора з «Далі»', () => {
    const p = createParty(7);
    const v = storyView(p)!;
    expect(v).toMatchObject({ card: 'start', name: 'Ярема', role: 'Куратор «Рубежу»', portrait: { kind: 'speaker', col: 0 } });
    expect(v.text).toBe(STORY_TEXTS.start.text);
    expect(v.buttons).toEqual([{ option: null, label: 'Далі', disabled: false }]);
    p.story.queue = [];
    expect(storyView(p)).toBeNull();
  });
  it('картка району — голова свого району; інцидент з вибором — пропозиція й два варіанти', () => {
    const p = withHead(createParty(7), 'incident-east', { choice: true });
    const v = storyView(p)!;
    expect(v.name).toBe('Бригадир Остап');
    expect(v.portrait).toEqual({ kind: 'speaker', col: 4 });
    expect(v.text).toBe(STORY_TEXTS['incident-east'].text + ' ' + STORY_TEXTS['incident-east'].offer);
    expect(v.buttons.map((b) => b.option)).toEqual([0, 1]);
    expect(v.buttons.map((b) => b.label)).toEqual(STORY_TEXTS['incident-east'].labels);
  });
  it('інцидент без вибору (не перший за партію) — без пропозиції, «Далі»', () => {
    const v = storyView(withHead(createParty(7), 'incident-south'))!;
    expect(v.text).toBe(STORY_TEXTS['incident-south'].text);
    expect(v.buttons).toHaveLength(1);
  });
  it('варіант з витратою без кредитів — вимкнений з причиною; другий — доступний', () => {
    const p = withHead(createParty(7), 'gate-bearing', { choice: true });
    p.econ.money = 99;
    const [pay, take] = storyView(p)!.buttons;
    expect(pay).toMatchObject({ option: 0, disabled: true, why: 'Бракує кредитів: потрібно 100 кр.' });
    expect(take).toMatchObject({ option: 1, disabled: false });
    expect(take.why).toBeUndefined();
  });
  it('Голос Розриву — без імені, стовпець маски', () => {
    expect(storyView(withHead(createParty(7), 'threat-60'))).toMatchObject({ name: 'Голос Розриву', portrait: { col: 6 } });
  });
  it('картка загону: живий боєць — позивний і ім’я з ростеру, портрет бійця', () => {
    const p = withHead(createParty(7), 'first-rank', { soldier: 's2' });
    const v = storyView(p)!;
    const s2 = soldierLabel(p, 's2');
    expect(s2).toEqual({ name: p.roster.soldiers[1].name, callsign: p.roster.careers.s2.callsign });
    expect(v.name).toBe('«' + s2.callsign + '» · ' + s2.name);
    expect(v.portrait).toEqual({ kind: 'soldier', id: 's2' });
    expect(v.text.startsWith('«' + s2.callsign + '»: ')).toBe(true);
  });
  it('загиблий (кар’єри немає) — ім’я й позивний з пулів за номером, як у найму', () => {
    const p = withHead(createParty(7), 'first-death', { soldier: 's1' });
    const want = { name: p.roster.soldiers[0].name, callsign: p.roster.careers.s1.callsign };
    p.roster.soldiers.shift();
    delete p.roster.careers.s1;
    expect(soldierLabel(p, 's1')).toEqual(want);
    expect(storyView(p)!.text).toBe(
      'Ми втратили «' + want.callsign + '» (' + want.name + '). Перша втрата «Рубежу» — позивний лишиться на стіні вузла.'
    );
    expect(soldierLabel(p, 's14')).toEqual({ name: 'Злата', callsign: 'Ґлітч' });
    expect(soldierLabel(p, 's62')).toEqual({ name: 'Олена 2', callsign: 'Рись 2' }); // п59.2: бійцям — 54 позивні
  });
  it('усі 61 картка будує вигляд (і жодна не лишає {плейсхолдер})', () => {
    for (const c of STORY_CARDS) {
      const dyn = c.districtAlly || c.deal || c.patron || c.accuse; // п36.7: слід — підозрювані
      const regions: RegionId[] = c.patron ? ['west', 'north', 'east'] : ['east', 'west'];
      const p = withHead(createParty(7), c.id, {
        ...(c.choice || dyn ? { choice: true as const } : {}),
        ...(c.speaker === 'soldier' ? { soldier: 's1' } : {}),
        ...(dyn ? { regions } : {}),
      });
      p.campaign.doctrine = 'watch'; // п30.3: 'doctrine-2' — з назвою доктрини
      const v = storyView(p)!;
      expect(v.text, c.id).not.toMatch(/[{}]/);
      expect(v.buttons.length, c.id).toBe(storyCard(c.id).choice?.length ?? (c.patron || c.accuse ? 3 : dyn ? 2 : 1));
    }
  });
  it('п30.2: розвилка голів районів — мовець і підписи з пари районів у черзі', () => {
    const v = storyView(withHead(createParty(7), 'ally-district', { choice: true, regions: ['east', 'west'] }))!;
    expect(v.name).toBe(STORY_SPEAKERS.east.name);
    expect(v.text).toContain('Довіра до Промзони хитається');
    expect(v.text).toContain('Голова Порту просить того ж');
    expect(v.buttons.map((b) => b.label)).toEqual([ALLY_DISTRICT_LABELS.east, ALLY_DISTRICT_LABELS.west]);
  });
  it('п30.2 (аудит PR #623): текст розвилки районів після підстановки — до STORY_TEXT_MAX на всіх парах; підписи — числа ALLY_*', () => {
    for (const a of REGION_IDS)
      for (const b of REGION_IDS) {
        if (a === b) continue;
        const v = storyView(withHead(createParty(7), 'ally-district', { choice: true, regions: [a, b] }))!;
        expect(v.text.length, a + '/' + b).toBeLessThanOrEqual(STORY_TEXT_MAX);
        expect(v.text).not.toMatch(/[{}]/);
      }
    expect([ALLY_ALLOWANCE_PCT, ALLY_SALARY_PCT, ALLY_PACT_FLOOR, ALLY_THREAT_PER_DAY, ALLY_TROPHY_MULT]).toEqual([125, 50, 30, 1, 2]);
    expect(STORY_TEXTS['ally-science'].labels).toEqual(['Ярема: дотація +25 %', 'Зоряна: утримання техномантів −50 %']);
    expect(STORY_TEXTS['ally-pact'].labels).toEqual(['Угода з Голосом: від загрози 30 доба +1 замість +2', 'Клятва загону: трофеї ×2']);
  });
});

describe('п27.3: HTML картки', () => {
  it('портрет мовця — клітинка атласа 160 у розмірі 88', () => {
    const h = speakerHtml(3);
    expect(h).toContain('data-speaker="3"');
    expect(h).toContain('background-size:704px 88px');
    expect(h).toContain('background-position:-264px 0');
  });
  it('екранування тексту і вимкнена кнопка з причиною', () => {
    const p = withHead(createParty(7), 'first-win', { choice: true });
    const html = storyCardHtml(storyView(p)!);
    expect(html).toContain('id="story-title"');
    expect(html).toContain('Кредити: +100');
    const v = { ...storyView(p)!, text: '<b>&' };
    expect(storyCardHtml(v)).toContain('&lt;b>&amp;');
  });
});

// п35.2 (Т.359, ADR-0268 п. 1–2; рішення власника «А1 ліворуч · схвалюю»): сцени 16:9 22 карток віх
describe('п35.2: сцени карток віх', () => {
  it('сцену мають рівно 33 картки віх: 14 від start до victory-2, 8 від third-goal до victory-3, 6 «Зради» і 5 «Облоги»', () => {
    const ids = STORY_CARDS.map((c) => c.id);
    const first = ids.slice(ids.indexOf('start'), ids.indexOf('victory-2') + 1);
    const third = ids.slice(ids.indexOf('third-goal'), ids.indexOf('victory-3') + 1);
    expect(first).toHaveLength(14);
    expect(third).toHaveLength(8);
    // п36.8 (Т.374, ADR-0270 п. 8): шість карток «Зради» — одразу після victory-3
    const betrayal = ids.slice(ids.indexOf('betrayal'), ids.indexOf('victory-4') + 1);
    expect(betrayal).toEqual(['betrayal', 'betrayal-clue', 'accuse-wrong', 'betrayal-exposed', 'betrayal-finale-lost', 'victory-4']);
    // п40.4 (Т.403, ADR-0277 п. 7): п'ять карток «Облоги міста» — одразу після victory-4
    const siege = ids.slice(ids.indexOf('siege'), ids.indexOf('victory-5') + 1);
    expect(siege).toEqual(['siege', 'siege-assault', 'last-stand', 'last-stand-lost', 'victory-5']);
    expect([...STORY_SCENE_CARDS]).toEqual([...first, ...third, ...betrayal, ...siege]);
  });
  it('кожна картка віхи має файл сцени, решта — без сцени', () => {
    for (const id of STORY_SCENE_CARDS) expect(storySceneUrl(id), id).toMatch(/scenes\/.+\.webp|^data:image\/webp/);
    for (const c of STORY_CARDS) if (!STORY_SCENE_CARDS.includes(c.id)) expect(storySceneUrl(c.id), c.id).toBeNull();
  });
  it('картка віхи — сцена першою в картці, з розміром файла; картка району — без сцени', () => {
    const v = storyView(withHead(createParty(7), 'doctrine', { choice: true }))!;
    const html = storyCardHtml(v);
    expect(html).toMatch(/^<div class="panel screen-dialog story-box has-scene"><div class="story-scene"><div class="lv"/);
    expect(html).toContain('<img src="' + storySceneUrl('doctrine') + '" width="688" height="384" alt=""');
    expect(html.indexOf('story-scene')).toBeLessThan(html.indexOf('story-head'));
    const d = storyCardHtml(storyView(withHead(createParty(7), 'incident-north', { choice: true }))!);
    expect(d).not.toContain('story-scene');
    expect(d).toMatch(/^<div class="panel screen-dialog story-box"><div class="story-head">/);
  });
});

describe('п27.3: вікно сюжетної картки (DOM)', () => {
  let party: Party;
  let blocked: boolean;
  const dismiss = vi.fn();
  const choose = vi.fn();
  let stored: string | null;
  beforeEach(() => {
    document.body.innerHTML = '<section class="hidden" id="story-card"></section>';
    party = createParty(7);
    blocked = false;
    stored = null;
    dismiss.mockReset();
    choose.mockReset();
  });
  const ctl = () => createStoryCard({ getParty: () => party, blocked: () => blocked, dismiss, choose }, { read: () => stored });
  const box = (): HTMLElement => document.getElementById('story-card')!;

  it('показує голову черги, фокус — на заголовок; «Далі» ховає й кличе dismiss', () => {
    const c = ctl();
    expect(c.pending()).toBe(true);
    c.sync();
    expect(box().classList.contains('hidden')).toBe(false);
    expect(box().dataset.card).toBe('start');
    expect(document.activeElement?.id).toBe('story-title');
    box().querySelector<HTMLButtonElement>('.story-pick')!.click();
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(box().classList.contains('hidden')).toBe(true);
  });
  it('п27.6 (ADR-0225): нова картка на екрані — onShow (звук) один раз; та сама картка при повторному sync — ні', () => {
    const onShow = vi.fn();
    const c = createStoryCard({ getParty: () => party, blocked: () => blocked, dismiss, choose, onShow }, { read: () => stored });
    c.sync();
    c.sync();
    expect(onShow).toHaveBeenCalledTimes(1);
  });
  it('варіант вибору кличе choose з номером', () => {
    withHead(party, 'first-win', { choice: true });
    const c = ctl();
    c.sync();
    box().querySelectorAll<HTMLButtonElement>('.story-pick')[1].click();
    expect(choose).toHaveBeenCalledWith(1);
  });
  it('інше вікно, бій чи картка навчання — картка чекає; потім показується', () => {
    blocked = true;
    const c = ctl();
    c.sync();
    expect(box().classList.contains('hidden')).toBe(true);
    expect(c.pending()).toBe(true); // час стоїть і тоді, коли картка чекає
    blocked = false;
    c.sync();
    expect(box().classList.contains('hidden')).toBe(false);
  });
  it('черга спорожніла (вибір ядра, завантаження) — вікно ховається', () => {
    const c = ctl();
    c.sync();
    party.story.queue = [];
    c.sync();
    expect(box().classList.contains('hidden')).toBe(true);
    expect(c.pending()).toBe(false);
  });
  it('ключ «off» (e2e, тести сторінки) — карток немає і час не стоїть', () => {
    stored = 'off';
    const c = ctl();
    c.sync();
    expect(box().classList.contains('hidden')).toBe(true);
    expect(c.pending()).toBe(false);
    expect(c.enabled()).toBe(false);
    expect(STORY_STORE_KEY).toBe('rubezh.settings.story');
  });
  it('сховище недоступне — картки увімкнено', () => {
    const c = createStoryCard(
      { getParty: () => party, blocked: () => false, dismiss, choose },
      {
        read: () => {
          throw new Error('немає сховища');
        },
      }
    );
    expect(c.enabled()).toBe(true);
  });
});

describe('п30.3 (ADR-0248): доктрина, покровитель, угоди — вигляд і підписи', () => {
  it('доктрина: три кнопки з числами ядра; другий щабель — назва й бонус обраної доктрини', () => {
    const v = storyView(withHead(createParty(7), 'doctrine', { choice: true }))!;
    expect(v.buttons.map((b) => b.label)).toEqual([
      'Штурм: штурмовики +' + DOCTRINE_ASSAULT_AP + ' AP за хід',
      'Дозор: снайпери й «Голка» +10 % точності',
      'Техномагія: «Польова допомога» +' + DOCTRINE_AID_BONUS + ' HP',
    ]);
    expect(v.buttons.map((b) => b.option)).toEqual([0, 1, 2]);
    const p = withHead(createParty(7), 'doctrine-2');
    p.campaign.doctrine = 'watch';
    expect(storyView(p)!.text).toContain('доктрина «Дозор» росте разом із загоном. Другий щабель: ' + DOCTRINE_TIER2.watch);
    expect(DOCTRINE_TIER2.watch).toBe('дозор загону з точністю ×0,85 замість ×0,7');
  });
  it('покровитель: кнопки — райони з черги, подвоєні бонуси; текст називає ×1,5', () => {
    const v = storyView(withHead(createParty(7), 'patron', { choice: true, regions: ['west', 'north', 'east', 'south'] }))!;
    expect(v.buttons.map((b) => b.label)).toEqual([PATRON_LABELS.west, PATRON_LABELS.north, PATRON_LABELS.east, PATRON_LABELS.south]);
    expect(PATRON_LABELS).toEqual({
      west: 'Порт: вироби «Кузні» −40 %',
      north: 'Шпилі: радар +2',
      east: 'Промзона: черга «Кузні» −50 %',
      south: 'Нетрі: найм −40 %',
    });
    expect(v.text).toContain(patronLossLabel());
  });
  it('аудит PR #624: з покровителем в іншому районі підписи називають втрату ×1,5 (−15), як ядро', () => {
    const p = withHead(createParty(7), 'deal-1', { choice: true, regions: ['south', 'west'] });
    p.campaign.regions.north.patron = true;
    expect(storyView(p)!.buttons[0].label).toBe('Угода: +10 довіри Нетрів, −15 довіри Порту');
    p.campaign.regions.north.patron = undefined;
    p.campaign.regions.west.patron = true; // втрата самого покровителя — як була
    expect(storyView(p)!.buttons[0].label).toBe('Угода: +10 довіри Нетрів, −10 довіри Порту');
    const q = withHead(createParty(7), 'incident-east', { choice: true });
    q.campaign.regions.west.patron = true;
    expect(storyView(q)!.buttons[1].label).toBe('Взяти внесок Промзони: +100 кр, −15 довіри');
    expect(storyView(q)!.buttons[0].label).toBe(STORY_TEXTS['incident-east'].labels![0]);
  });
  it('угода: мовець — голова району вигоди, підписи — «Угода» і «Відмовити»; текст до межі на всіх парах', () => {
    const v = storyView(withHead(createParty(7), 'deal-1', { choice: true, regions: ['south', 'west'] }))!;
    expect(v.name).toBe(STORY_SPEAKERS.south.name);
    expect(v.buttons.map((b) => b.label)).toEqual(['Угода: +10 довіри Нетрів, −10 довіри Порту', 'Відмовити']);
    for (const card of ['deal-1', 'deal-2'])
      for (const a of REGION_IDS)
        for (const b of REGION_IDS) {
          if (a === b) continue;
          const w = storyView(withHead(createParty(7), card, { choice: true, regions: [a, b] }))!;
          expect(w.text.length, card + a + b).toBeLessThanOrEqual(STORY_TEXT_MAX);
          expect(w.text).not.toMatch(/[{}]/);
        }

    // п30.5 (ADR-0250): {A} — називний («Знову Порт»), {a} / {b} — родовий
    expect(storyView(withHead(createParty(7), 'deal-2', { choice: true, regions: ['west', 'south'] }))!.text).toBe(
      'Знову Порт: люди чекають знаку від «Рубежу». Віддайте нам частку Нетрів — віддячимо довірою.'
    );
  });
});

// п34.2 (Т.351, ADR-0267 Т8; ADR-0266 п. 3): на НГ+ приріст загрози в підписі вибору — з множником щабля, округлений
describe('п34.2: загроза в підписах вибору на «Новій грі+»', () => {
  it('«+3 загрози» → +4 на НГ+2; угода з Голосом — «доба +1 замість +3» на НГ+3; щабель 0 і зниження — як є', () => {
    const sell = 'Продати пеленг Шпилям: +100 кр, +3 загрози';
    expect(ngLabel({}, 'gate-bearing', { money: 100, threat: 3 }, sell)).toBe(sell);
    expect(ngLabel({ ngPlus: 2 }, 'gate-bearing', { money: 100, threat: 3 }, sell)).toBe('Продати пеленг Шпилям: +100 кр, +4 загрози');
    const cut = 'Екрани пеленгу: −100 кр, −3 загрози';
    expect(ngLabel({ ngPlus: 3 }, 'gate-bearing', { money: -100, threat: -3 }, cut)).toBe(cut);
    const pact = 'Угода з Голосом: від загрози 30 доба +1 замість +2';
    expect(ngLabel({ ngPlus: 3 }, 'ally-pact', { ally: 'rift' }, pact)).toBe('Угода з Голосом: від загрози 30 доба +1 замість +3');
    expect(ngLabel(undefined, 'ally-pact', { ally: 'rift' }, pact)).toBe(pact);
  });
  it('storyView на НГ+2: картка пеленга показує +4 загрози', () => {
    const p = createParty(42);
    p.campaign.ngPlus = 2;
    p.story.queue = [{ card: 'gate-bearing', choice: true }];
    const v = storyView(p)!;
    expect(v.buttons.map((b) => b.label)).toEqual(['Екрани пеленгу: −100 кр, −3 загрози', 'Продати пеленг Шпилям: +100 кр, +4 загрози']);
  });
});
