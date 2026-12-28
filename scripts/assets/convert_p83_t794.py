#!/usr/bin/env python3
"""п83.6 (Т.794, ADR-0368 п. 44–46): «Кріт» — фігура на полі й значок предмета, «Пастка Розриву» — знак на полі.

Сирці — у теці (аргумент; типово assets-src/, поза git), аркуші 2 × 2 на хромакеї #00FF00 — знімки вкладки Gemini
(промпти — docs/design/style-references.md, «Т.794»): figure.png — вигляд під кутом поля, буром праворуч; icon.png — 3/4 для
плитки; rift.png — знак пастки згори. Вирізання чверті, матування й палітра — cell_of з convert_p82_t783.py.
Результат: assets/mole.webp, assets/mole-icon.webp, assets/rift-trap.webp — 96 × 96, без втрат, 96 кольорів з альфою; чинні
аркуші предметів не змінюються. Звіт — scripts/assets/p83-t794-report.json.
Потрібні numpy, scipy, pillow, zopfli. Запуск з кореня репозиторію: python3 scripts/assets/convert_p83_t794.py [тека сирців]
"""

from io import BytesIO
from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_p82_t783 import cell_of  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
REPORT = Path(__file__).resolve().parent / 'p83-t794-report.json'
LIMIT = 68 * 1024  # усі файли значків предметів разом — гейт e2e/item-pics.scenario.ts
# файл → (сирець, чверть: 0 — ліворуч угорі, 1 — праворуч угорі, 2 — ліворуч унизу, 3 — праворуч унизу, найбільша сторона)
PICS = {
    'mole.webp': ('figure.png', 1, 92),
    'mole-icon.webp': ('icon.png', 1, 94),
    'rift-trap.webp': ('rift.png', 1, 84),
}


def framed(path):
    # unmix зафарбовує смугу вгорі праворуч (кнопки «Змінити» й «⋯» на знімку Gemini). Тут кнопок немає, а край диска
    # пастки в неї потрапляв, — тож сирець обведено полем кольору тла: смуга лягає на поле
    img = Image.open(path).convert('RGB')
    w, h = img.size
    bg = np.median(np.asarray(img)[h // 2 - 20 : h // 2 + 20, 8:40].reshape(-1, 3), axis=0)
    pad = w // 6
    out = Image.new('RGB', (w + 2 * pad, h + 2 * pad), tuple(int(v) for v in bg))
    out.paste(img, (pad, pad))
    buf = BytesIO()
    out.save(buf, 'PNG')
    buf.seek(0)
    return buf


def main():
    src_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
    report = {}
    for name, (src, quad, fill) in PICS.items():
        cell, size = cell_of(framed(src_dir / src), quad, fill)
        out = ROOT / 'assets' / name
        Image.fromarray(cell).save(out, 'WEBP', lossless=True, quality=100, method=6)
        report[name] = {'source': src, 'quadrant': quad, 'size': size, 'bytes': out.stat().st_size}
    files = ('item-icons.png', 'loot-icons.webp', 'skylark-icon.webp', 'mole-icon.webp')
    icons = sum((ROOT / 'assets' / f).stat().st_size for f in files)
    report['iconsBytes'] = icons
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False))
    if icons > LIMIT:
        raise SystemExit(f'{icons} байтів — понад гейт {LIMIT}')


if __name__ == '__main__':
    main()
