// Т.575 (ADR-0309 п. 3; макет t575/start-flags.jpg): прапорці мов на стартовому екрані — векторні, кодом (емодзі
// прапорів Windows не малює). Пропорції спрощено до однієї рамки 3 : 2 (кнопка однакова для трьох мов); Велика
// Британія — для англійської, спрощений «Юніон Джек» без зсуву червоних діагоналей. Декоративні (aria-hidden): назва
// мови — у aria-label і title кнопки.
import type { Lang } from './i18n';

const FLAG_BODY: Readonly<Record<Lang, string>> = {
  uk: '<rect width="60" height="20" fill="#0057b7"/><rect y="20" width="60" height="20" fill="#ffd700"/>',
  en:
    '<rect width="60" height="40" fill="#012169"/>' +
    '<path d="M0 0L60 40M60 0L0 40" stroke="#fff" stroke-width="8"/>' +
    '<path d="M0 0L60 40M60 0L0 40" stroke="#c8102e" stroke-width="3"/>' +
    '<path d="M30 0V40M0 20H60" stroke="#fff" stroke-width="12"/>' +
    '<path d="M30 0V40M0 20H60" stroke="#c8102e" stroke-width="7"/>',
  de: '<rect width="60" height="14" fill="#000"/><rect y="13" width="60" height="14" fill="#dd0000"/><rect y="26" width="60" height="14" fill="#ffce00"/>',
};

/** SVG прапорця мови 60 × 40 (розмір на екрані — CSS `.start-flag svg`). */
export function flagSvg(l: Lang): string {
  return `<svg class="flag" viewBox="0 0 60 40" preserveAspectRatio="none" aria-hidden="true" focusable="false">${FLAG_BODY[l]}</svg>`;
}
