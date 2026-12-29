// @vitest-environment jsdom
// ADR-0358 (EARS 1, 4, 13): профіль бійця, картка новобранця — вміст і контролер вікна.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hireCutPct } from '../core/base';
import { newCareer } from '../core/career';
import { hirePrice } from '../core/economy';
import { fighterLook } from '../core/render-core';
import { createParty, type Party } from '../core/save';
import { hospitalTicks, recruitSoldier } from '../core/squad';
import { equipWeapon } from '../core/workshop';
import { setLang } from './i18n';
import { bigPortraitUrl } from './portrait';
import { createProfile, memorialHtml, profileHtml, recruitHtml, type Fallen } from './profile';

let party: Party;
let box: HTMLElement;
const $ = (sel: string): HTMLElement => box.querySelector<HTMLElement>(sel)!;
const all = (sel: string): HTMLElement[] => [...box.querySelectorAll<HTMLElement>(sel)];
const show = (id: string): void => {
  box.innerHTML = profileHtml(
    party,
    party.roster.soldiers.find((s) => s.id === id)!
  );
};

beforeEach(() => {
  document.body.innerHTML = '<button id="face"></button><section class="hidden" id="profile-dialog"></section>';
  box = document.getElementById('profile-dialog')!;
  party = createParty(42);
});
afterEach(() => setLang('uk'));

describe('profileHtml', () => {
  it("рекрут: портрет, ім'я й позивний, звання, HP, вбивства, місії, порожній шлях, біографія, «Гарт»", () => {
    const s = party.roster.soldiers[0]!;
    party.roster.careers[s.id]!.missions = 4;
    s.kills = 7;
    s.hp = 3;
    show(s.id);
    const c = party.roster.careers[s.id]!;
    expect($('.bp > img').getAttribute('src')).toBe(bigPortraitUrl(s.id));
    expect($('#profile-title').textContent).toBe(s.name + ' «' + c.callsign + '»');
    expect($('.pf-rank').textContent).toContain('Рекрут');
    expect([$('.pf-hp').textContent, $('.pf-hp').getAttribute('aria-label')]).toEqual(['3/' + s.maxHp, 'HP 3/' + s.maxHp]);
    expect($('.pf-hp > i').style.width).toBe(Math.round(300 / s.maxHp) + '%');
    expect($('.pf-card').style.getPropertyValue('--fc')).toBe(fighterLook(s.id).color);
    expect($('.pf-hp').classList.contains('low')).toBe(true);
    expect($('.pf-kills').textContent).toBe('⚔ 7');
    expect($('.pf-kills').title).toBe(''); // ADR-0358 п. 11: «⚔» — без підказки, як у ростері
    const missions = $('.pf-missions');
    expect([missions.textContent, missions.title, missions.getAttribute('aria-label')]).toEqual(['✈ 4', 'Місії', 'Місії 4']);
    expect(all('.pf-step').map((e) => e.getAttribute('aria-label'))).toEqual(['Боєць', 'Сержант', 'Ветеран']);
    expect(all('.pf-step.on, .pf-step [data-career]')).toEqual([]);
    expect($('.pf-bio').textContent).toBe(c.bio);
    expect($('.pf-heal')).toBeNull();
    expect(all('.pf-gear > *').map((e) => e.dataset.weapon ?? e.dataset.item)).toEqual(['rifle']);
  });

  // ADR-0362 (EARS 2–4): смужка — над значками спорядження, за планом кнопки «Загону»
  it('смужка слотів: видане світиться, доступне зі складу — інакше, поранений — без доступного', () => {
    const s = party.roster.soldiers[0]!;
    const strip = (): string[] => all('.gear-strip > i').map((e) => (e.className === '' ? '-' : e.className));
    party.workshop.equipped[s.id] = { armor: true, grenade: true, optics: false, medkit: false };
    party.workshop.store.medkit = 1;
    show(s.id);
    expect($('.gear-strip').nextElementSibling).toBe($('.pf-gear'));
    expect(strip()).toEqual(['on', '-', '-', '-', '-', 'up']);
    party.roster.hospital[s.id] = 50;
    show(s.id);
    expect(strip()).toEqual(['on', '-', '-', '-', '-', 'on']);
  });

  it('ADR-0374 EARS 1, 13: ▲ над рискою зброї, коли на складі є краща; у бою й після кінця партії — ні', () => {
    const s = party.roster.soldiers[0]!;
    party.workshop.store.mg = 1;
    equipWeapon(party.workshop, s, 'mg');
    party.workshop.modded = { mg: { mag: 1 } };
    let busy = false;
    const profile = createProfile({ box, getParty: () => party, busy: () => busy });
    const weapon = (): string => {
      profile.open(s.id, 'face');
      return $('.gear-strip > [data-slot="weapon"]').className;
    };
    expect(weapon()).toBe('on better');
    busy = true;
    expect(weapon()).toBe('on');
  });

  it('шлях звань: обране — малюнком і назвою, звання без вибору — порожня клітинка', () => {
    const s = party.roster.soldiers[0]!;
    party.roster.careers[s.id] = { ...newCareer(0), xp: 9, role: 'sniper', branches: { sergeant: 'hunter' } };
    show(s.id);
    expect(all('.pf-step.on')).toHaveLength(3);
    expect(all('.pf-step [data-career]').map((e) => e.dataset.career)).toEqual(['sniper', 'hunter']);
    expect(all('.pf-step').map((e) => e.title)).toEqual(['Боєць · ◎ снайпер', 'Сержант · Мисливець', 'Ветеран']);
    expect($('.pf-role').textContent).toBe('◎ снайпер');
    expect($('.s-xp .xp-num').textContent).toBe('9');
  });

  it('поранений — «✚ N т» з лікарні', () => {
    const s = party.roster.soldiers[1]!;
    party.roster.hospital[s.id] = 5;
    show(s.id);
    expect(hospitalTicks(party.roster, s.id)).toBe(5);
    expect($('.pf-heal').textContent).toMatch(/^✚ 5 /);
    expect($('.pf-heal').title).toMatch(/^лікарня: 5 /);
  });

  it('зброя й усе видане: модуль, спорядження, виріб зі здобичі, вариво — кожне з назвою', () => {
    const s = party.roster.soldiers[0]!;
    const ids = (): (string | undefined)[] => all('.pf-gear > *').map((e) => e.dataset.weapon ?? e.dataset.item);
    party.workshop.equipped[s.id] = { armor: true, optics: true, medkit: true, grenade: false };
    show(s.id);
    expect(ids()).toEqual(['rifle', 'armor', 'optics', 'medkit']);
    expect($('.pf-gear').classList.contains('many')).toBe(false);
    party.workshop.equipped[s.id] = {
      weapon: 'sniper',
      mod: 'scope',
      loot: 'cloak',
      armor: true,
      optics: true,
      medkit: true,
      grenade: true,
      charge: true,
      jammer: true,
      skylark: true,
      mole: true,
      stim: true,
      shield: true,
      smoke: true,
    };
    show(s.id);
    expect(ids()).toEqual('sniper scope armor optics medkit grenade breach-charge jammer skylark mole cloak stim shield smoke'.split(' '));
    expect(all('.pf-gear > *').every((e) => e.title !== '' && e.getAttribute('aria-label') === e.title)).toBe(true);
    expect($('.pf-gear').classList.contains('many')).toBe(true);
  });

  it('значки дрібніші лише від сьомої речі', () => {
    const s = party.roster.soldiers[0]!;
    const many = (): boolean => $('.pf-gear').classList.contains('many');
    const six = { armor: true, optics: true, medkit: true, grenade: true, charge: true, jammer: true };
    party.workshop.equipped[s.id] = six;
    show(s.id);
    expect([many(), all('.pf-gear > *').length]).toEqual([false, 7]);
    party.workshop.equipped[s.id] = { ...six, smoke: true };
    show(s.id);
    expect([many(), all('.pf-gear > *').length]).toEqual([true, 8]);
  });

  it.each([
    ['en', 'Missions'],
    ['de', 'Einsätze'],
  ] as const)('підказка «✈» мовою %s — %s', (lang, text) => {
    setLang(lang);
    show(party.roster.soldiers[0]!.id);
    expect($('.pf-missions').title).toBe(text);
  });
});

describe('recruitHtml', () => {
  it("картка — того, хто прийде: ім'я, позивний, портрет і біографія; партія не змінюється", () => {
    for (let n = 0; n < 40; n++) {
      const before = JSON.stringify(party);
      box.innerHTML = recruitHtml(party);
      expect(JSON.stringify(party)).toBe(before);
      const card = [$('#profile-title').textContent, $('.pf-bio').textContent, $('.bp > img').getAttribute('src')];
      const s = recruitSoldier(party.roster);
      const c = party.roster.careers[s.id]!;
      expect(card).toEqual([s.name + ' «' + c.callsign + '»', c.bio, bigPortraitUrl(s.id)]);
      expect($('.pf-card').style.getPropertyValue('--fc')).toBe(fighterLook(s.id).color);
    }
    expect($('.pf-rank').textContent).toContain('Рекрут');
    expect($('.pf-stats, .pf-path, .pf-gear, .pf-x')).toBeNull();
  });

  it.each([
    ['uk', 'Взяти в загін', 'Скасувати'],
    ['en', 'Recruit', 'Cancel'],
    ['de', 'Anwerben', 'Abbrechen'],
  ] as const)('кнопки мовою %s; ціна — зі складністю, бонусом «Нетрі» і знижкою «Казарми»', (lang, take, cancel) => {
    setLang(lang);
    for (const preset of ['легкий', 'складний'] as const) {
      party.campaign.preset = preset;
      party.base.places[4] = { kind: 'barracks', level: 2 };
      box.innerHTML = recruitHtml(party);
      const price = hirePrice(preset, party.campaign.regions, hireCutPct(party.base));
      expect(price).toBeLessThan(hirePrice(preset, party.campaign.regions));
      expect(price).toBeLessThan(hirePrice(preset, undefined, hireCutPct(party.base)));
      expect(all('.pf-actions > button').map((b) => b.textContent)).toEqual([take + ' · ¤' + price, cancel]);
    }
  });
});

// ADR-0358 п. 15 (EARS 9)
const fallen = (n: number): Fallen => ({ id: 's' + n, name: 'Олена', career: newCareer(n - 1), line: 'Втрата <' + n + '>' });

describe('memorialHtml', () => {
  it.each([
    ['uk', 'Далі'],
    ['en', 'Next'],
    ['de', 'Weiter'],
  ] as const)("портрет з «✝», ім'я й позивний, рядок втрати, одна кнопка — мовою %s; звання й кольору бійця немає", (lang, next) => {
    box.innerHTML = memorialHtml(fallen(10));
    const name = $('#profile-title').textContent;
    expect(name).toBe('Олена «' + newCareer(9).callsign + '»');
    setLang(lang);
    box.innerHTML = memorialHtml(fallen(10));
    expect($('.bp > img').getAttribute('src')).toBe(bigPortraitUrl('s10'));
    expect($('.pf-card').classList.contains('pf-dead')).toBe(true);
    expect($('.pf-cross').textContent).toBe('✝');
    expect($('.pf-bio').textContent).toBe('Втрата <10>');
    expect(all('button').map((b) => b.textContent)).toEqual([next]);
    expect($('.pf-rank')).toBeNull();
    expect($('.pf-card').style.getPropertyValue('--fc')).not.toBe(fighterLook('s10').color);
  });
});

describe('createProfile', () => {
  it("картки пам'яті: по черзі, «Далі» і тап повз — наступна; done — раз, після останньої, з закритим вікном", () => {
    const p = createProfile({ box, getParty: () => party });
    const seen: string[] = [];
    let done: unknown[] = [];
    const see = (): void => void seen.push($('.pf-bio').textContent, document.activeElement!.id);
    p.mourn([fallen(3), fallen(1), fallen(2)], () => done.push([box.classList.contains('hidden'), p.mourning()]));
    see();
    $('.pf-bio').click(); // тап по картці нічого не міняє
    $('#btn-profile-close').click();
    see();
    box.click();
    see();
    expect([p.mourning(), done]).toEqual([true, []]);
    $('#btn-profile-close').click();
    expect(seen).toEqual(['Втрата <3>', 'profile-title', 'Втрата <1>', 'profile-title', 'Втрата <2>', 'profile-title']);
    expect(done).toEqual([[true, false]]);
    p.open(party.roster.soldiers[0]!.id, 'face'); // далі вікно знову звичайне
    expect(p.mourning()).toBe(false);
    $('#btn-profile-close').click();
    done = [];
    p.mourn([], () => done.push(p.mourning()));
    expect([done, box.classList.contains('hidden')]).toEqual([[false], true]);
  });

  it('подвійний тап по «Далі» наступної картки не гортає', () => {
    const p = createProfile({ box, getParty: () => party });
    p.mourn([fallen(3), fallen(1)], () => undefined);
    const tap = (): boolean =>
      $('#btn-profile-close').dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: 50, clientY: 50 })
      );
    tap();
    tap();
    expect($('.pf-bio').textContent).toBe('Втрата <1>');
    $('#btn-profile-close').click(); // клавіатура — одразу
    expect(box.classList.contains('hidden')).toBe(true);
  });

  it('картка новобранця: фокус на імені, наймає лише «Взяти в загін» — раз і вже з закритим вікном', () => {
    const p = createProfile({ box, getParty: () => party });
    const hidden = (): boolean => box.classList.contains('hidden');
    let hired: boolean[] = [];
    for (const how of ['#btn-profile-close', null, '#btn-recruit']) {
      hired = [];
      p.openRecruit('face', () => hired.push(hidden()));
      expect([hidden(), document.activeElement]).toEqual([false, $('#profile-title')]);
      $('.pf-bio').click();
      expect(hidden()).toBe(false);
      const target = how === null ? box : $(how);
      target.click();
      target.click();
      expect([hidden(), hired, document.activeElement!.id]).toEqual([true, how === '#btn-recruit' ? [true] : [], 'face']);
    }
  });

  it('відкриває картку бійця з фокусом на імені; «✕» і тап повз закривають, фокус — на бюст; тап по картці — ні', () => {
    const p = createProfile({ box, getParty: () => party });
    const hidden = (): boolean => box.classList.contains('hidden');
    const s = party.roster.soldiers[2]!;
    for (const how of ['#btn-profile-close', null]) {
      p.open(s.id, 'face');
      expect(hidden()).toBe(false);
      expect($('#profile-title').textContent).toContain(s.name);
      expect(document.activeElement).toBe($('#profile-title'));
      $('.pf-bio').click();
      expect(hidden()).toBe(false);
      (how === null ? box : $(how)).click();
      expect([hidden(), box.innerHTML, document.activeElement!.id]).toEqual([true, '', 'face']);
    }
  });

  it('портрет не завантажився — у вікні малий бюст; невідомий id — вікна немає', () => {
    const p = createProfile({ box, getParty: () => party });
    p.open('s999', 'face');
    expect(box.classList.contains('hidden')).toBe(true);
    p.open(party.roster.soldiers[0]!.id, 'face');
    $('.bp > img').dispatchEvent(new Event('error'));
    expect($('.bp > .pt')).not.toBeNull();
    $('#btn-profile-close').click();
    expect(box.classList.contains('hidden')).toBe(true);
  });
});
