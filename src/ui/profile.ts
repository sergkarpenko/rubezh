// ADR-0358 п. 1, 8–11: профіль бійця — вікно поверх ростера й вікна спорядження: великий портрет, ім'я, звання й роль,
// HP, вбивства, місії, шлях звань малюнками, біографія, зброя й видані речі. Дані ядра → HTML; DOM чіпає лише контролер.
import { ROLE_RANK, SERGEANT_RANK, VETERAN_RANK, rankOf, type SoldierCareer } from '../core/career';
import type { Unit } from '../core/combat';
import { fighterLook } from '../core/render-core';
import type { Party } from '../core/save';
import { careerOf, hospitalTicks } from '../core/squad';
import { equipmentOf } from '../core/workshop';
import { careerPicHtml } from './career-pic';
import { bioText, callsignText, rankText, soldierNameText } from './core-names';
import { t } from './i18n';
import { attr, itemIconHtml } from './item-icon';
import { BREW_EQUIP } from './loadout';
import { EQUIP_ITEMS } from './panels';
import { bigPortraitHtml, watchBigPortrait } from './portrait';
import { chevronHtml, chosenBranch, roleLabel, xpBarHtml } from './roles';
import { ticksText } from './text';
import { weaponIconHtml } from './weapon-icon';

const GEAR_PX = 40;
const GEAR_WEAPON_W = 96;
const GEAR_FEW = 6; // більше речей — значки дрібніші, щоб картка не прокручувалась (profile.css)

const rankLine = (c: SoldierCareer): string =>
  '<div class="pf-rank">' +
  chevronHtml(rankOf(c.xp)) +
  ' ' +
  rankText(rankOf(c.xp)) +
  ' <span class="pf-role">' +
  roleLabel(c) +
  '</span></div>';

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

export function profileHtml(party: Party, s: Unit): string {
  const c = careerOf(party.roster, s.id);
  const close = attr(t('common.close'));
  return (
    `<div class="panel screen-dialog pf-card" style="--fc:${fighterLook(s.id).color}">` +
    `<button type="button" id="btn-profile-close" aria-label="${close}" title="${close}">✕</button>` +
    '<div class="pf-hero">' +
    bigPortraitHtml(s.id) +
    '<div class="pf-title"><h2 id="profile-title" tabindex="-1">' +
    attr(soldierNameText(s.name)) +
    (c ? ' <span class="pf-call">' + attr(t('shell.quoted', { s: callsignText(c.callsign) })) + '</span>' : '') +
    '</h2>' +
    (c ? rankLine(c) : '') +
    '</div></div><div class="pf-info">' +
    statsHtml(party, s, c) +
    (c ? pathHtml(c) + '<p class="pf-bio">' + attr(bioText(c.bio)) + '</p>' : '') +
    gearHtml(party, s) +
    '</div></div>'
  );
}

export interface Profile {
  open(id: string, opener: string): void; // opener — id кнопки-бюста: фокус вернеться на неї
}

export function createProfile(deps: { box: HTMLElement; getParty(): Party }): Profile {
  const { box } = deps;
  let opener = '';
  function close(): void {
    box.classList.add('hidden');
    box.innerHTML = '';
    document.getElementById(opener)?.focus({ preventScroll: true });
  }
  // «✕» (його ж натискає Esc, src/main.ts) і тап повз картку
  box.addEventListener('click', (ev) => {
    if (ev.target === box || (ev.target instanceof Element && ev.target.closest('#btn-profile-close') !== null)) close();
  });
  return {
    open(id, from) {
      const party = deps.getParty();
      const s = party.roster.soldiers.find((x) => x.id === id);
      if (s === undefined) return;
      opener = from;
      box.innerHTML = profileHtml(party, s);
      watchBigPortrait(box, id);
      box.classList.remove('hidden');
      box.scrollTop = 0;
      box.querySelector<HTMLElement>('#profile-title')!.focus({ preventScroll: true });
    },
  };
}
