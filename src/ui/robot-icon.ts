// ADR-0381 п. 36 (Т.851): значок «Борсука» — малюнок Gemini (scripts/assets/convert_p91_t851.py). Тут — там, де в бійця бюст:
// смуга загону, вікно перед вильотом, підсумки; плитки предметів — item-icon.ts, той самий файл.
import robotIconUrl from '../../assets/robot-icon.webp';

// ring — кільце кольору юніта, як у бюста бійця (смуга загону, підсумок ходу); декоративний: назва — поруч
export function robotIconHtml(size: number, ring?: string): string {
  const box = ring === undefined ? 'width="60" height="60"' : 'x="8" y="8" width="44" height="44"';
  return (
    `<svg class="robot-ico" width="${size}" height="${size}" viewBox="0 0 60 60" aria-hidden="true">` +
    (ring === undefined ? '' : `<circle cx="30" cy="30" r="28" fill="#14141e" stroke="${ring}" stroke-width="4"/>`) +
    `<image href="${robotIconUrl}" ${box}/></svg>`
  );
}
