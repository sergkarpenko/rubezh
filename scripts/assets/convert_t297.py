"""п29.10 (Т.297, ADR-0244): іконки зброї «Грім» і «Гейзер» — дві клітинки в кінець атласа зброї.

Сирці — у теці (аргумент; типово assets-src/, поза git): t297-launcher.png, t297-jet.png — по одній зброї
на хромакеї #00FF00, збоку, дуло праворуч (Vibe Work: Gemini був на денному ліміті; формат 4:3, JPEG).
Результат: assets/weapon-icons.png — 576 × 32, шість клітинок 96 × 32 у порядку UI_WEAPON_IDS (src/ui/weapon-icon.ts):
чотири чинні клітинки Т.216 — без змін (перевіряється побайтно), далі «Грім», «Гейзер»; зброя вписана в
ICON_W × ICON_H по центру клітинки; звіт — scripts/assets/t297-report.json.
Матування і зменшення — convert_units_t133.py, розміщення — convert_t216.py. Помилка — код 1: зелений відблиск,
не одна фігура в сирці, чинні клітинки змінились. Запуск з кореня репозиторію (повторний запуск — з чотирма
чинними клітинками, нові переписуються):
python3 scripts/assets/convert_t297.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

from convert_units_t133 import matte, resize, split_figures
from convert_t216 import GREEN_MAX, ICON_CH, ICON_CW, ICON_H, ICON_W, green_max, info, place

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
ICONS = ROOT / 'assets/weapon-icons.png'
REPORT = Path(__file__).resolve().parent / 't297-report.json'
OLD = 4  # чинні клітинки Т.216: «Гарт», «Шквал», «Голка», «Град»
NEW = [('launcher', 't297-launcher.png'), ('jet', 't297-jet.png')]


def main():
    atlas = np.asarray(Image.open(ICONS).convert('RGBA'))
    if atlas.shape[0] != ICON_CH or atlas.shape[1] < OLD * ICON_CW:
        raise SystemExit(f'атлас {atlas.shape[1]}×{atlas.shape[0]}: очікував щонайменше {OLD * ICON_CW}×{ICON_CH}')
    old = atlas[:, : OLD * ICON_CW].copy()
    cells = [old]
    report = []
    for name, file in NEW:
        (fig,) = split_figures(matte(SRC / file), parts=1)
        h, w = fig.shape[:2]
        sp = resize(fig, min(ICON_W / w, ICON_H / h))
        g = green_max(sp)
        if g > GREEN_MAX:
            raise SystemExit(f'зброя {name}: зелений відблиск {g} > {GREEN_MAX}')
        c = np.zeros((ICON_CH, ICON_CW, 4), np.uint8)
        sh, sw = sp.shape[:2]
        place(c, sp, (ICON_CW - sw) // 2, (ICON_CH - sh) // 2)
        c[c[..., 3] == 0] = 0
        cells.append(c)
        report.append(info(c, name, fig, g))
    out = np.concatenate(cells, axis=1)
    if not np.array_equal(out[:, : OLD * ICON_CW], old):
        raise SystemExit('чинні клітинки атласа змінились')
    Image.fromarray(out, 'RGBA').save(ICONS, optimize=True)
    REPORT.write_text(json.dumps({'weapons': report}, ensure_ascii=False, indent=1) + '\n')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
