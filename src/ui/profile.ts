// ADR-0358 п. 1, 8–12, 15: профіль бійця, картка новобранця до оплати й картка пам'яті після бою — вікно поверх екрана: великий портрет, ім'я, звання й роль,
// HP, вбивства, місії, шлях звань малюнками, біографія, зброя й видані речі. Дані ядра → HTML; DOM чіпає лише контролер.
import { hireCutPct } from '../core/base';
import { ROLE_RANK, SERGEANT_RANK, VETERAN_RANK, newCareer, rankOf, type SoldierCareer } from '../core/career';
import type { Unit } from '../core/combat';
import { hirePrice } from '../core/economy';
import { fighterLook } from '../core/render-core';
import type { Party } from '../core/save';
import { careerOf, hospitalTicks, soldierName } from '../core/squad';
import { equipmentOf } from '../core/workshop';
import { careerPicHtml } from './career-pic';
import { bioText, callsignText, rankText, soldierNameText } from './core-names';
import { t } from './i18n';
import { gearStripHtml, rosterPlan } from './equip-hints';
import { attr, itemIconHtml } from './item-icon';
import { BREW_EQUIP } from './loadout';
import { EQUIP_ITEMS } from './panels';
import { bigPortraitHtml, watchBigPortrait } from './portrait';
import { chevronHtml, chosenBranch, rankLineHtml, xpBarHtml } from './roles';
import { guardDoubleTap } from './double-tap';
import { ticksText } from './text';
import { weaponIconHtml } from './weapon-icon';

const DEAD_COLOR = '#8b93a8';
const GEAR_PX = 40;
const GEAR_WEAPON_W = 96;
const GEAR_FEW = 6; // більше речей — значки дрібніші, щоб картка не прокручувалась (profile.css)

// Шлях звань: роль, спеціалізація, навичка — малюнок обраного чи порожня клітинка, під нею шеврон звання
function pathHtml(c: SoldierCareer): string {
  const picks = [
    [ROLE_RANK, c.role],
    [SERGEANT_RANK, c.branches?.sergeant],
    [VETERAN_RANK, c.branches?.veteran],
  ] as const;
  const step = ([rank, pick]: (typeof picks)[number]): string => {
    const label = attr(rankText(rank) + (pick ? ' · ' + chosenBranch(c, rank) : ''));
    return (
      `<span class="pf-step${rankOf(c.xp) >= rank ? ' on' : ''}" role="img" aria-label="${label}" title="${label}">` +
      (pick ? careerPicHtml(pick) : '<span class="career-pic pf-empty"></span>') +
      `<span aria-hidden="true">${chevronHtml(rank)}</span></span>`
    );
  };
  return '<div class="pf-path">' + picks.map(step).join('<i class="pf-link"></i>') + '</div>' + xpBarHtml(c);
}

function statsHtml(party: Party, s: Unit, c: SoldierCareer | undefined): string {
  const heal = hospitalTicks(party.roster, s.id);
  const hp = s.hp + '/' + s.maxHp;
  const missions = attr(t('profile.missions'));
  const n = c?.missions ?? 0;
  return (
    `<div class="pf-stats"><span class="pf-hp${s.hp * 2 < s.maxHp ? ' low' : ''}" role="img" aria-label="HP ${hp}">` +
    `<i style="width:${Math.round((100 * s.hp) / s.maxHp)}%"></i><b>${hp}</b></span>` +
    (heal === undefined
      ? ''
      : `<span class="pf-chip pf-heal" title="${attr(t('roster.hospital', { ticks: ticksText(heal) }))}">✚ ${ticksText(heal)}</span>`) +
    `<span class="pf-chip pf-kills">⚔ ${s.kills}</span>` +
    `<span class="pf-chip pf-missions" role="img" aria-label="${missions} ${n}" title="${missions}">✈ ${n}</span></div>`
  );
}

// Зброя й усе видане зі складу: модуль, спорядження, виріб зі здобичі, вариво «Алхімічної»
function gearHtml(party: Party, s: Unit): string {
  const eq = equipmentOf(party.workshop, s.id);
  const items = [
    ...(eq?.mod ? [eq.mod] : []),
    ...EQUIP_ITEMS.filter(([, slot]) => eq?.[slot] === true).map(([item]) => item),
    ...(eq?.loot ? [eq.loot] : []),
    ...BREW_EQUIP.filter(([, slot]) => eq?.[slot] === true).map(([item]) => item),
  ];
  return (
    `<div class="pf-gear${items.length > GEAR_FEW ? ' many' : ''}">` +
    weaponIconHtml(eq?.weapon ?? 'rifle', GEAR_WEAPON_W) +
    items.map((item) => itemIconHtml(item, GEAR_PX)).join('') +
    '</div>'
  );
}

// Картка вікна: портрет з іменем, позивним і званням, під ним (у низькому вікні — праворуч) — info; dead — картка пам'яті:
// портрет сірий, з «✝», звання — у рядку втрати
function cardHtml(id: string, name: string, c: SoldierCareer | undefined, info: string, dead = false): string {
  return (
    `<div class="panel screen-dialog pf-card${dead ? ' pf-dead' : ''}" style="--fc:${dead ? DEAD_COLOR : fighterLook(id).color}">` +
    '<div class="pf-hero">' +
    bigPortraitHtml(id) +
    (dead ? '<span class="pf-cross" aria-hidden="true">✝</span>' : '') +
    '<div class="pf-title"><h2 id="profile-title" tabindex="-1">' +
    attr(soldierNameText(name)) +
    (c ? ' <span class="pf-call">' + attr(t('shell.quoted', { s: callsignText(c.callsign) })) + '</span>' : '') +
    '</h2>' +
    (c && !dead ? rankLineHtml(c, 'pf') : '') +
    `</div></div><div class="pf-info">${info}</div></div>`
  );
}
const bioHtml = (c: SoldierCareer): string => '<p class="pf-bio">' + attr(bioText(c.bio)) + '</p>';

export function profileHtml(party: Party, s: Unit, busy = false): string {
  const c = careerOf(party.roster, s.id);
  const close = attr(t('common.close'));
  const info =
    statsHtml(party, s, c) + (c ? pathHtml(c) + bioHtml(c) : '') + gearStripHtml(party, s.id, rosterPlan(party, busy)) + gearHtml(party, s);
  return cardHtml(
    s.id,
    s.name,
    c,
    info + `<button type="button" id="btn-profile-close" class="pf-x" aria-label="${close}" title="${close}">✕</button>`
  );
}

// ADR-0358 п. 12: картка новобранця, який прийде за лічильником найму (`recruitSoldier` ядра), — партію не змінює
const recruitId = (party: Party): string => 's' + (party.roster.hired + 1);
export function recruitHtml(party: Party): string {
  const c = newCareer(party.roster.hired);
  const price = hirePrice(party.campaign.preset, party.campaign.regions, hireCutPct(party.base));
  return cardHtml(
    recruitId(party),
    soldierName(party.roster.hired),
    c,
    bioHtml(c) +
      `<div class="pf-actions"><button type="button" id="btn-recruit">${t('hire.take', { n: price })}</button>` +
      `<button type="button" id="btn-profile-close">${t('common.cancel')}</button></div>`
  );
}

// ADR-0358 п. 15: загиблий бою — кар'єра (ядро її з ростера вже прибрало) і рядок втрати без «✝ »
export interface Fallen {
  id: string;
  name: string;
  career: SoldierCareer | undefined;
  line: string;
}
export function memorialHtml(f: Fallen): string {
  const next = `<div class="pf-actions"><button type="button" id="btn-profile-close">${t('sc.next')}</button></div>`;
  return cardHtml(f.id, f.name, f.career, '<p class="pf-bio">' + attr(f.line) + '</p>' + next, true);
}

interface Profile {
  open(id: string, opener: string): void; // opener — id кнопки, що відкрила вікно: фокус вернеться на неї
  openRecruit(opener: string, hire: () => void): void; // hire — найм за «Взяти в загін»
  mourn(fallen: readonly Fallen[], done: () => void): void; // картки пам'яті по черзі; done — після останньої
  mourning(): boolean;
}
// busy — бій чи кінець партії: позначок «краще» немає (ADR-0374 EARS 13)
export function createProfile(deps: { box: HTMLElement; getParty(): Party; busy?(): boolean }): Profile {
  const { box } = deps;
  let opener = '';
  let onHire: (() => void) | null = null;
  let onNext: (() => void) | null = null; // картка пам'яті: закрити — це «Далі»
  function show(html: string, id: string, from: string, hire: (() => void) | null): void {
    opener = from;
    onHire = hire;
    box.innerHTML = html;
    watchBigPortrait(box, id);
    box.classList.remove('hidden');
    box.scrollTop = 0;
    // фокус — на ім'я, а не на кнопку: утриманий Enter не наймає
    box.querySelector<HTMLElement>('#profile-title')!.focus({ preventScroll: true });
  }
  function close(): void {
    box.classList.add('hidden');
    box.innerHTML = '';
    onHire = null;
    onNext = null;
    document.getElementById(opener)?.focus({ preventScroll: true });
  }
  // «✕» чи «Скасувати» (їх же натискає Esc, src/main.ts) і тап повз картку — закрити; «Взяти в загін» — закрити й найняти
  box.addEventListener('click', (ev) => {
    const on = (sel: string): boolean => ev.target instanceof Element && ev.target.closest(sel) !== null;
    const hire = on('#btn-recruit') ? onHire : null;
    if (ev.target !== box && !on('#btn-profile-close') && hire === null) return;
    const next = onNext;
    if (next !== null) guardDoubleTap(ev);
    close();
    (hire ?? next)?.();
  });
  // наступна картка відкривається тим самим ходом, що закрилась попередня: вікно під нею не блимає
  function mourn(fallen: readonly Fallen[], done: () => void): void {
    if (fallen.length === 0) return done();
    const [f, ...rest] = fallen;
    show(memorialHtml(f), f.id, '', null);
    onNext = () => mourn(rest, done);
  }
  return {
    open(id, from) {
      const party = deps.getParty();
      const s = party.roster.soldiers.find((x) => x.id === id);
      if (s !== undefined) show(profileHtml(party, s, deps.busy?.()), id, from, null);
    },
    openRecruit(from, hire) {
      const party = deps.getParty();
      show(recruitHtml(party), recruitId(party), from, hire);
    },
    mourn,
    mourning: () => onNext !== null,
  };
}
