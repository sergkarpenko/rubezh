// п20.5 (ADR-0169; EARS 9 Фази 20): мальована іконка зброї з аркуша Gemini (assets/weapon-icons.png; дуло праворуч).
// п29.10 (ADR-0244): 576 × 32 — шість клітинок 96 × 32 у порядку UI_WEAPON_IDS: «Гарт», «Шквал», «Голка», «Град»
// (аркуш Gemini Т.216) і «Грім», «Гейзер» (Vibe Work, Т.297 — Gemini був на денному ліміті; scripts/assets/convert_t297.py).
// Чисті функції: зброя → id → HTML з CSS-спрайтом; рядок із назвою — у title (підказка) і aria-label.
import type { Weapon } from '../core/combat';
import { HEAVY_WEAPONS, WEAPONS, WEAPON_IDS, type WeaponId } from '../core/weapons';
import weaponIconsUrl from '../../assets/weapon-icons.png';
import { weaponText } from './core-names';

export const WEAPON_ICON_W = 96;
// Порядок клітинок атласа — уся зброя UI (WEAPON_IDS ядра — чотири базові; «Грім» і «Гейзер» — HEAVY_WEAPONS)
export const UI_WEAPON_IDS: readonly WeaponId[] = [...WEAPON_IDS, ...HEAVY_WEAPONS];
export const WEAPON_ICON_H = 32;

// Зброя юніта → id каталогу за назвою (стан бою зберігає копію профілю, а не посилання; зброя
// ворогів — поза каталогом → null).
export function weaponIdOf(w: Weapon): WeaponId | null {
  return UI_WEAPON_IDS.find((id) => WEAPONS[id].name === w.name) ?? null;
}

// Іконка шириною width CSS px (висота — за пропорцією клітинки аркуша 3 : 1).
// decorative — поруч уже є назва (кнопка вікна спорядження): без підпису, aria-hidden.
export function weaponIconHtml(id: WeaponId, width: number, cls = 'wpn-icon', decorative = false): string {
  const k = width / WEAPON_ICON_W;
  const h = Math.round(WEAPON_ICON_H * k);
  const name = weaponText(id).replace(/"/g, '&quot;');
  return (
    '<span class="' +
    cls +
    '" data-weapon="' +
    id +
    (decorative ? '" aria-hidden="true' : '" role="img" aria-label="' + name + '" title="' + name) +
    '" style="width:' +
    width +
    'px;height:' +
    h +
    'px;background-image:url(' +
    weaponIconsUrl +
    ');background-size:' +
    Math.round(WEAPON_ICON_W * UI_WEAPON_IDS.length * k) +
    'px ' +
    h +
    'px;background-position:' +
    -Math.round(UI_WEAPON_IDS.indexOf(id) * width) +
    'px 0"></span>'
  );
}
