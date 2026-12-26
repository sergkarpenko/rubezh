// п55.7 (Т.532, ADR-0301 п. 2, EARS 3): перемикання мови без перезапуску партії. Розмітку, яку модуль будує раз
// (стартовий екран, меню, «Налаштування», «Як грати»), не перебудовуємо — `retext` переносить у живе дерево лише
// текст і текстові атрибути свіжої розмітки тієї самої будови: обробники кнопок, стан (`aria-pressed`, `hidden`,
// `disabled`) і вставлене пізніше (малюнок логотипа) лишаються. Статичні тексти `index.html` — таблицею селекторів
// `STATIC_TEXTS`: розмітку не змінено, українською вона лишається тією самою.

import { t, type Key } from './i18n';

/** Текстові атрибути, що їх бачить гравець чи зчитувач екрана. */
const TEXT_ATTRS = ['title', 'aria-label', 'alt', 'placeholder', 'lang'] as const;

const sameShape = (a: Node, b: Node): boolean =>
  a.nodeType === b.nodeType &&
  (a.nodeType !== Node.ELEMENT_NODE || ((a as Element).tagName === (b as Element).tagName && (a as Element).id === (b as Element).id));

function sync(live: Node, fresh: Node): void {
  if (live.nodeType === Node.TEXT_NODE) {
    const text = fresh.nodeValue ?? '';
    if (live.nodeValue !== text) live.nodeValue = text;
    return;
  }
  if (live instanceof Element && fresh instanceof Element)
    for (const a of TEXT_ATTRS) {
      const v = fresh.getAttribute(a);
      if (v !== null && live.getAttribute(a) !== v) live.setAttribute(a, v);
    }
  // вузол, якого свіжа розмітка не має (вставлений пізніше), пропускаємо — пари шукаються далі за порядком
  const fk = Array.from(fresh.childNodes);
  let j = 0;
  for (const child of Array.from(live.childNodes)) {
    if (j >= fk.length) break;
    const f = fk[j];
    if (!sameShape(child, f)) continue;
    sync(child, f);
    j++;
  }
}

/** Перенести в `root` тексти свіжої розмітки `html` (її будова — та сама, що в `root`). */
export function retext(root: Element, html: string): void {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  sync(root, tpl.content);
}

/** Текст першого непорожнього текстового вузла — без пробілів навколо, які лишаються як є. */
function setLeadText(node: Element, text: string): void {
  for (const c of Array.from(node.childNodes)) {
    if (c.nodeType !== Node.TEXT_NODE || (c.nodeValue ?? '').trim() === '') continue;
    const v = c.nodeValue ?? '';
    const lead = /^\s*/.exec(v)?.[0] ?? '';
    const tail = /\s*$/.exec(v)?.[0] ?? '';
    const next = lead + text + tail;
    if (v !== next) c.nodeValue = next;
    return;
  }
}

/** Де текст: `text` — перший непорожній текстовий вузол елемента, `label` — вузол перед елементом-значенням
 *  (`Рахунок: <span id="campaign-score">`), `title` і `aria` — атрибути. */
type Spot = 'text' | 'label' | 'title' | 'aria';

/** Статичні тексти `index.html` за селектором — розмітку не змінено (українською вона та сама, ADR-0301 п. 13). */
export const STATIC_TEXTS: readonly (readonly [string, Key, Spot])[] = [
  ['#topbar h1', 'top.logo', 'text'],
  ['#threat', 'top.threatTitle', 'title'],
  ['#threat .chip-word', 'top.threat', 'text'],
  ['#campaign-progress', 'top.dayTitle', 'title'],
  ['#campaign-progress', 'top.day0', 'text'],
  ['#ng-plus', 'top.ngTitle', 'title'],
  ['#ng-plus', 'top.ng1', 'text'],
  ['#money-chip .chip-word', 'top.balance', 'text'],
  ['#money-chip .chip-ic', 'top.balance', 'title'], // ADR-0364 п. 13: значок замість слова — слово в підказці
  ['#ready-chip .chip-word', 'top.ready', 'text'],
  ['#ready-chip .chip-ic', 'top.ready', 'title'],
  ['#btn-tick', 'top.tickTitle', 'title'],
  ['#btn-tick', 'top.tick', 'aria'], // Т.577 (ADR-0311): кнопки шапки — значки, назва в aria-label
  ['#btn-event', 'top.eventTitle', 'title'],
  ['#btn-event', 'top.event', 'aria'],
  ['#btn-day', 'top.dayBtnTitle', 'title'],
  ['#btn-day', 'top.day', 'aria'],
  // Т.575: підказку й назву значка журналу з числом нових ставить src/ui/log-badge.ts (count) при renderAll
  ['#btn-log', 'shell.journal', 'title'],
  ['#btn-log', 'shell.journal', 'aria'],
  ['#btn-menu', 'top.menuTitle', 'title'],
  ['#btn-menu', 'top.menu', 'aria'],
  ['#btn-help', 'top.helpTitle', 'title'],
  ['#btn-help', 'top.helpTitle', 'aria'],
  ['#goal-panel h2', 'shell.goal', 'text'],
  ['#geo-head h2', 'shell.geo', 'text'],
  ['#next-step', 'shell.nextTitle', 'title'],
  ['#geo-view', 'shell.viewAria', 'aria'],
  ['#geo-view-city', 'shell.city', 'text'],
  ['#geo-view-base', 'shell.base', 'text'],
  ['#region-keys', 'shell.regions', 'aria'],
  ['#ictx-target', 'shell.ictxTarget', 'label'],
  ['#ictx-status', 'shell.ictxStatus', 'label'],
  ['#ictx-fighter', 'shell.ictxFighter', 'label'],
  ['#battle-panel > h2', 'shell.battle', 'text'],
  // ADR-0335 п. 7 (#1158): слів «Місія» і «Хід» на екрані немає — у назві для зчитувача й підказці
  ['#bctx-mission', 'shell.bctxKind', 'title'],
  ['#bctx-mission', 'shell.bctxKind', 'aria'],
  ['#bctx-move', 'shell.bctxTurn', 'title'],
  ['#bctx-move', 'shell.bctxTurn', 'aria'],
  // Т.577: «Журнал» стрічки бою — значок, назва в aria-label і title
  ['#btn-blog', 'shell.journal', 'title'],
  ['#btn-blog', 'shell.journal', 'aria'],
  // #1089: «Меню» і «?» стрічки бою на телефоні — ті самі назви, що в шапці
  ['#btn-bmenu', 'top.menuTitle', 'title'],
  ['#btn-bmenu', 'top.menu', 'aria'],
  ['#btn-bhelp', 'top.helpTitle', 'title'],
  ['#btn-bhelp', 'top.helpTitle', 'aria'],
  ['#btn-bfull', 'shell.fullOn', 'title'],
  ['#btn-bfull', 'shell.fullOn', 'aria'],
  ['#bsquad', 'shell.squad', 'aria'],
  ['#benemy', 'shell.enemy', 'aria'],
  ['#bfit', 'shell.fit', 'title'],
  ['#bfit', 'shell.fit', 'aria'],
  ['h2[data-icon="probe"]', 'shell.ops', 'text'],
  ['#journal-title', 'shell.journal', 'text'],
  ['#btn-log-expand', 'shell.expandTitle', 'title'],
  ['#btn-log-expand', 'shell.expand', 'text'],
  ['#log-tab-all', 'shell.logAll', 'text'],
  ['#log-tab-geo', 'shell.logGeo', 'text'],
  ['#log-tab-econ', 'shell.logEcon', 'text'],
  ['#log-tab-battle', 'shell.logBattle', 'text'],
  ['#log-tab-base', 'shell.logBase', 'text'],
  ['h2[data-icon="fighter"]', 'shell.hangar', 'text'],
  ['h2[data-icon="base"]', 'shell.baseTitle', 'text'],
  ['h2[data-icon="roster"]', 'shell.roster', 'text'],
  ['#btn-hire', 'shell.hire', 'text'],
  ['#geo-tabs', 'shell.tabsAria', 'aria'],
  ['#campaign-victory h2', 'shell.victory', 'text'],
  ['#campaign-score', 'shell.score', 'label'],
  ['#btn-ng-plus', 'shell.ngPlus', 'text'],
  ['#btn-hold-city', 'shell.holdCity', 'text'],
  ['#btn-betrayal', 'shell.betrayal', 'text'],
  ['#btn-siege', 'shell.siege', 'text'],
  ['#btn-continue', 'shell.continue', 'text'],
  ['#btn-play-again', 'shell.again', 'text'],
  ['#btn-victory-exit', 'shell.exit', 'text'],
  ['#campaign-defeat h2', 'shell.defeat', 'text'],
  ['#campaign-defeat-score', 'shell.score', 'label'],
  ['#btn-defeat-again', 'shell.again', 'text'],
  ['#btn-defeat-exit', 'shell.exit', 'text'],
  ['#stop-banner-log', 'shell.bannerLogTitle', 'title'],
  ['#stop-banner-log', 'shell.bannerLog', 'text'],
  ['#stop-banner-close', 'shell.bannerClose', 'title'],
  ['#stop-banner-close', 'shell.bannerClose', 'aria'],
  ['#save-dialog h2', 'shell.save', 'text'],
  ['#btn-save-close', 'shell.close', 'text'],
];

/** Текстовий вузол перед елементом-значенням — без пробілів навколо, які лишаються як є. */
function setLabelText(node: Element, text: string): void {
  const c = node.previousSibling;
  if (c?.nodeType !== Node.TEXT_NODE) return;
  const v = c.nodeValue ?? '';
  const next = (/^\s*/.exec(v)?.[0] ?? '') + text + (/\s*$/.exec(v)?.[0] ?? '');
  if (v !== next) c.nodeValue = next;
}

/** Статичні тексти `index.html` мовою інтерфейсу; елемента немає — пропуск. */
export function applyStaticTexts(root: ParentNode): void {
  for (const [sel, key, spot] of STATIC_TEXTS) {
    const node = root.querySelector(sel);
    if (node === null) continue;
    const text = t(key);
    if (spot === 'text') setLeadText(node, text);
    else if (spot === 'label') setLabelText(node, text);
    else if (spot === 'title') node.setAttribute('title', text);
    else node.setAttribute('aria-label', text);
  }
}
