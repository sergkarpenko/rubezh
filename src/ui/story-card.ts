// src/ui/story-card.ts (п27.3, ADR-0222; ADR-0220 п. 11–12, EARS 4): сюжетна картка на геосцені.
// Голова черги ядра (`currentStory`, ADR-0221) — вікно з портретом мовця, іменем і роллю, текстом і кнопками:
// «Далі» чи два варіанти з наслідком у підписі (недоступний — вимкнений з причиною). Рішення власника «Стоїть
// (Рекомендовано)»: поки картка в черзі, час геосцени стоїть (main.ts — `runTime` і клавіші); картки — лише на
// геосцені, після бою й після вікон (роль, перемога); картка навчання ховається під сюжетною і повертається після неї
// (ADR-0222 п. 6: кандидат ADR-0220 п. 12 «навчання — першим» лишав би час стояти під карткою навчання).
// Портрети мовців — assets/speakers.png (1280 × 160, клітинки 160 × 160, стовпці — `STORY_SPEAKERS`); картка загону —
// бюст бійця з assets/portraits.png (`portraitHtml`), ім'я й позивний — з ростеру, загиблого — з пулів за номером.
// Чиста частина — `storyView`; DOM — `createStoryCard`.

import { entryOf } from '../core/lookup';
import { ALLY_THREAT_PER_DAY, THREAT_PER_DAY, ngThreatShown, ngTier, type CampaignState } from '../core/campaign';
import { newCareer } from '../core/career';
import type { Party } from '../core/save';
import { soldierName, careerOf } from '../core/squad';
import { STORY_TRUST, canChoose, currentStory, storyCard, storyChoices, type StoryEffect } from '../core/story';
import { PATRON_LOSS_PCT, patronOf, REGION_IDS, type RegionId } from '../core/regions';
import { portraitHtml } from './portrait';
import { ACCUSE_THREAT, ACCUSE_TRUST } from '../core/betrayal';
import { t as tr } from './i18n';
import { regionName } from './text';
import { callsignText, soldierNameText } from './core-names';
import {
  ALLY_DISTRICT_GEN,
  ALLY_DISTRICT_LABELS,
  DOCTRINE_NAMES,
  DOCTRINE_TIER2,
  PATRON_LABELS,
  STORY_SPEAKERS,
  STORY_TEXTS,
  accuseLabel,
  accuseWait,
  dealLabels,
  storyText,
  type StorySpeakerKey,
} from './story-texts';
import speakersUrl from '../../assets/speakers.png';

// п35.2 (Т.359, ADR-0268 п. 1–2): сцени 16:9 карток віх — assets/scenes/<id>.webp (Gemini, стиль «Б. Темний
// мальований»); з п40.4 — 33 (STORY_SCENE_CARDS). Glob дає лише адреси: файл вантажиться, коли картка з'являється
// (лениво). Решта карток — без сцени.
const SCENE_FILES = import.meta.glob<string>('../../assets/scenes/*.webp', { eager: true, query: '?url', import: 'default' });

/** Картки віх зі сценою: 14 першої й другої мети, 8 третьої (ADR-0268 п. 1), 6 «Зради в місті» (п36.8) і 5 «Облоги міста» (п40.4). */
export const STORY_SCENE_CARDS: readonly string[] = [
  'start',
  'first-probe',
  'first-win',
  'doctrine',
  'rift-anatomy',
  'ally-science',
  'gate-bearing',
  'gate-key',
  'gate-open',
  'victory',
  'second-goal',
  'doctrine-2',
  'heart-open',
  'victory-2',
  'third-goal',
  'beyond-day',
  'sortie-1',
  'sortie-2',
  'sortie-3',
  'sortie-lost',
  'finale-lost',
  'victory-3',
  // п36.8 (Т.374, ADR-0270 п. 8; рішення власника «Як радиш · схвалюю»): шість сцен «Зради в місті» — голову-зрадника
  // сцени не показують (він різний у кожній партії)
  'betrayal',
  'betrayal-clue',
  'accuse-wrong',
  'betrayal-exposed',
  'betrayal-finale-lost',
  'victory-4',
  // п40.4 (Т.403, ADR-0277 п. 7; рішення власника «Як у переліку · схвалюю»): п'ять сцен «Облоги міста» — вхід, штурм
  // бази, «Остання оборона» відкрита й програна, перемога
  'siege',
  'siege-assault',
  'last-stand',
  'last-stand-lost',
  'victory-5',
];
/** Розмір файла сцени, px (16:9; на телефоні 343 CSS px × 2). */
export const SCENE_W = 688;
export const SCENE_H = 384;

/** Адреса файла сцени або null — файла немає; і сцени поза картками (екран поразки, п71.3). */
export function sceneFileUrl(id: string): string | null {
  return SCENE_FILES['../../assets/scenes/' + id + '.webp'] ?? null;
}

/** Адреса сцени картки або null — картка без сцени. */
export function storySceneUrl(card: string): string | null {
  return STORY_SCENE_CARDS.includes(card) ? sceneFileUrl(card) : null;
}

const SPEAKER_CELL = 160;
const SPEAKER_COLS = 8;
/** Розмір портрета на картці, CSS px (атлас 160 — чіткий на екрані ×2). */
const STORY_PORTRAIT = 88;

/** Ключ тумблера сюжетних карток у localStorage (поза сейвом): 'off' — картки не показуються (e2e і тести сторінки). */
export const STORY_STORE_KEY = 'rubezh.settings.story';

export interface StoryButton {
  option: number | null; // null — «Далі»; п30.3: варіантів — довільно
  label: string;
  disabled: boolean;
  why?: string; // причина вимкненої кнопки
}

export interface StoryView {
  card: string;
  name: string;
  role: string;
  portrait: { kind: 'speaker'; col: number } | { kind: 'soldier'; id: string };
  text: string;
  buttons: StoryButton[];
}

// Ім'я й позивний бійця s{n}: живий — з ростеру й кар'єри; загиблий — з пулів за номером найму (як rosterSoldier
// і newCareer; кар'єра загиблого видалена, ADR-0221 «Ризик»).
export function soldierLabel(party: Pick<Party, 'roster'>, id: string): { name: string; callsign: string } {
  const unit = party.roster.soldiers.find((s) => s.id === id);
  const career = careerOf(party.roster, id);
  const index = Math.max(0, Number(/^s(\d+)$/.exec(id)?.[1] ?? '1') - 1);
  const name = unit?.name ?? soldierName(index);
  return { name, callsign: career?.callsign ?? newCareer(index).callsign };
}

// Причина вимкненого варіанта — як у кнопках «Кузні» й лабораторії.
function whyNot(party: Pick<Party, 'econ'>, fx: StoryEffect): string | undefined {
  return canChoose(party, fx) ? undefined : tr('sc.poor', { n: -(fx.money ?? 0) });
}

// аудит PR #624: фактична втрата довіри району id від вибору (ядро — patronDelta у regions.ts): ×1,5 вгору, коли
// покровитель — інший район.
function storyLoss(party: Partial<Pick<Party, 'campaign'>>, id: RegionId, base: number = STORY_TRUST): number {
  const p = party.campaign ? patronOf(party.campaign.regions) : null;
  return p !== null && p !== id ? Math.ceil((base * PATRON_LOSS_PCT) / 100) : base;
}

// п34.2 (Т.351, ADR-0267 Т8; ADR-0266 п. 3): на щаблі «Нової гри+» приріст загрози в підписі вибору — з множником щабля,
// округлений (ngThreatShown, як журнал): «+3 загрози» вибору і «доба +1 замість +2» угоди з Голосом. Щабель 0 — як є.
export function ngLabel(c: Pick<CampaignState, 'ngPlus'> | undefined, id: string, fx: StoryEffect, label: string): string {
  if (c === undefined || ngTier(c) === 0) return label;
  if (fx.threat !== undefined && fx.threat > 0)
    return label.replace(tr('sc.threatUp', { n: fx.threat }), tr('sc.threatUp', { n: ngThreatShown(c, fx.threat) }));
  if (id === 'ally-pact')
    return label.replace(
      tr('sc.pactDay', { a: ALLY_THREAT_PER_DAY, b: THREAT_PER_DAY }),
      tr('sc.pactDay', { a: ngThreatShown(c, ALLY_THREAT_PER_DAY), b: ngThreatShown(c, THREAT_PER_DAY) })
    );
  return label;
}

/** Вигляд голови черги: null — черга порожня. */
export function storyView(party: Pick<Party, 'roster' | 'econ' | 'story'> & Partial<Pick<Party, 'campaign' | 'geo'>>): StoryView | null {
  const entry = currentStory(party.story);
  if (entry === null) return null;
  const card = storyCard(entry.card);
  const t = entryOf(STORY_TEXTS, card.id);
  if (t === undefined) throw new Error('Немає тексту сюжетної картки: ' + card.id);
  const choices = storyChoices(party.story);
  let text = (storyText(card.id, party.campaign) ?? t.text) + (choices !== null && t.offer !== undefined ? ' ' + t.offer : ''); // п30.9: репліка за рішенням
  let view: Omit<StoryView, 'text' | 'buttons'>;
  if (card.speaker === 'soldier') {
    const id = entry.soldier ?? 's1';
    const who = soldierLabel(party, id);
    const name = soldierNameText(who.name);
    const callsign = callsignText(who.callsign);
    const quoted = tr('sc.callsign', { c: callsign });
    text = text.replace('{callsign}', quoted).replace('{name}', name);
    view = { card: card.id, name: quoted + ' · ' + name, role: tr('sc.squad'), portrait: { kind: 'soldier', id } };
  } else {
    // п30.2: розвилка голів районів — мовець голова першого району пари
    // п36.7 (ADR-0270): викриття й програний фінал «Зради» — мовить зрадник (район із стану «Зради»)
    const key: StorySpeakerKey =
      card.speaker === 'district' ? (entry.regions?.[0] ?? card.region ?? party.campaign?.betrayal?.traitor ?? 'curator') : card.speaker;
    if (card.accuse && entry.regions) {
      // п36.7: слід — голова, з якого знято підозру (остання подія сліду), і підозрювані на зараз
      const log = party.geo?.log ?? [];
      const clue = [...log].reverse().find((e) => e.type === 'betrayal_clue');
      text = text
        .replace(
          '{from}',
          clue?.type === 'betrayal_clue'
            ? tr(`headFrom.${clue.region}`)
            : tr(`headFrom.${REGION_IDS.find((id) => !entry.regions!.includes(id)) ?? 'west'}`)
        )
        .replace('{list}', entry.regions.map((id) => tr(`headShort.${id}`)).join(', '));
    }
    if (entry.regions && entry.regions.length === 2) {
      text = text
        .replace('{a}', ALLY_DISTRICT_GEN[entry.regions[0]])
        .replace('{A}', regionName(entry.regions[0])) // п30.5: називний («Знову Порт»)
        .replace('{b}', ALLY_DISTRICT_GEN[entry.regions[1]]);
    }
    const d = party.campaign?.doctrine; // п30.3: другий щабель доктрини
    if (d !== undefined) text = text.replace('{d}', DOCTRINE_NAMES[d]).replace('{bonus}', DOCTRINE_TIER2[d]);
    const s = STORY_SPEAKERS[key];
    view = { card: card.id, name: s.name, role: s.role, portrait: { kind: 'speaker', col: s.col } };
  }
  const buttons: StoryButton[] =
    choices === null
      ? [{ option: null, label: tr('sc.next'), disabled: false }]
      : choices.map((fx, i) => {
          const why = whyNot(party, fx);
          const rg = entry.regions;
          let label: string;
          if (rg && card.accuse)
            label =
              i === 0
                ? accuseWait()
                : accuseLabel(tr(`headShort.${rg[i - 1]}`), -ACCUSE_TRUST, ngThreatShown(party.campaign ?? {}, ACCUSE_THREAT)); // п36.7
          else if (rg && card.patron)
            label = PATRON_LABELS[rg[i]]; // п30.3
          else if (rg && card.deal)
            label = dealLabels(rg[0], rg[1], storyLoss(party, rg[1]))[i]; // п30.3
          else if (rg) label = ALLY_DISTRICT_LABELS[rg[i]];
          else label = t.labels![i];
          // аудит PR #624: втрата довіри району картки з покровителем в іншому районі — ×1,5 (як у ядрі)
          if (card.region !== undefined && fx.trust !== undefined && fx.trust < 0) {
            label = label.replace(
              tr('sc.trustDown', { n: -fx.trust }),
              tr('sc.trustDown', { n: storyLoss(party, card.region, -fx.trust) })
            );
          }
          label = ngLabel(party.campaign, card.id, fx, label); // п34.2 (Т.351): загроза НГ+ — з множником щабля
          return { option: i, label, disabled: why !== undefined, ...(why ? { why } : {}) };
        });
  return { ...view, text, buttons };
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** Портрет мовця size × size з атласа assets/speakers.png. */
export function speakerHtml(col: number, size = STORY_PORTRAIT): string {
  const k = size / SPEAKER_CELL;
  return (
    '<span class="story-face" data-speaker="' +
    col +
    '" style="width:' +
    size +
    'px;height:' +
    size +
    'px;background-image:url(' +
    speakersUrl +
    ');background-size:' +
    SPEAKER_CELL * SPEAKER_COLS * k +
    'px ' +
    size +
    'px;background-position:' +
    -col * size +
    'px 0"></span>'
  );
}

export function storyCardHtml(v: StoryView): string {
  const face = v.portrait.kind === 'speaker' ? speakerHtml(v.portrait.col) : portraitHtml(v.portrait.id, STORY_PORTRAIT, 'story');
  const scene = storySceneUrl(v.card);
  return (
    '<div class="panel screen-dialog story-box' +
    (scene === null
      ? '">'
      : ' has-scene"><img class="story-scene" src="' +
        esc(scene) +
        '" width="' +
        SCENE_W +
        '" height="' +
        SCENE_H +
        '" alt="" decoding="async">') +
    '<div class="story-head">' +
    face +
    '<div><h2 id="story-title" tabindex="-1">' +
    esc(v.name) +
    '</h2><div class="meta">' +
    esc(v.role) +
    '</div></div></div><p id="story-text">' +
    esc(v.text) +
    '</p><div class="story-actions">' +
    v.buttons
      .map(
        (b) =>
          '<button type="button" class="story-pick' +
          (b.option === null ? ' primary' : '') +
          '" data-option="' +
          (b.option ?? '') +
          '"' +
          (b.disabled ? ' disabled' : '') +
          '>' +
          esc(b.label) +
          '</button>' +
          (b.why !== undefined ? '<div class="btn-why">' + esc(b.why) + '</div>' : '')
      )
      .join('') +
    '</div></div>'
  );
}

export interface StoryCardDeps {
  getParty: () => Party | null;
  blocked: () => boolean; // інше вікно чи бій — картка чекає
  dismiss: () => void; // «Далі»
  choose: (option: number) => void; // вибір: ядро + застосування наслідку тим самим ходом (main.ts)
  onShow?: () => void; // п27.6: нова картка на екрані — звук
}

export interface StoryCardCtl {
  sync(): void; // показати голову черги, сховати, коли черга порожня
  pending(): boolean; // у черзі є картка (час стоїть)
  enabled(): boolean;
}

export interface StoryStore {
  read(): string | null;
}

const browserStore: StoryStore = { read: () => localStorage.getItem(STORY_STORE_KEY) };

export function createStoryCard(deps: StoryCardDeps, store: StoryStore = browserStore): StoryCardCtl {
  const box = typeof document === 'undefined' ? null : document.getElementById('story-card');
  const enabled = (): boolean => {
    try {
      return store.read() !== 'off';
    } catch {
      return true;
    }
  };
  let shown: string | null = null; // ключ показаної картки: id + позиція в черзі

  function hide(): void {
    if (box === null || box.classList.contains('hidden')) return;
    box.classList.add('hidden');
    box.innerHTML = '';
    shown = null;
  }

  function sync(): void {
    const p = deps.getParty();
    const v = p === null || !enabled() ? null : storyView(p);
    if (box === null || v === null) {
      hide();
      return;
    }
    const key = v.card + ':' + p!.story.seen.length + ':' + p!.econ.money;
    if (!box.classList.contains('hidden') && shown === key) return;
    if (box.classList.contains('hidden') && deps.blocked()) return;
    box.innerHTML = storyCardHtml(v);
    box.dataset.card = v.card;
    box.classList.remove('hidden');
    shown = key;
    for (const b of box.querySelectorAll<HTMLButtonElement>('.story-pick')) {
      b.onclick = () => {
        hide();
        const o = b.dataset.option;
        if (o === '') deps.dismiss();
        else deps.choose(Number(o));
      };
    }
    // фокус — на заголовок (як вікно ролі, аудит PR #501): утриманий Enter не обирає варіант наступної картки
    box.querySelector<HTMLElement>('#story-title')?.focus();
    deps.onShow?.(); // п27.6 (ADR-0225): звук сюжетної картки
  }

  return {
    sync,
    pending: () => {
      const p = deps.getParty();
      return p !== null && enabled() && currentStory(p.story) !== null;
    },
    enabled,
  };
}
