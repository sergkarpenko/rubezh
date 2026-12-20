#!/usr/bin/env python3
"""п66.4 (Т.641, ADR-0327 п. 3): шапки-картини приміщень бази і мініатюри «Тиру» й «Ефірного генератора» з картинок Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git), промпти — docs/design/style-references.md, «Т.641»:
  t641-heads-1.jpg … t641-heads-5.jpg — по дві широкі смуги (≈ 3,9 : 1) одна над одною на хромакеї:
      1 — lab / forge, 2 — boiler / alchemy, 3 — infirmary / barracks, 4 — sensor / post, 5 — range / generator;
  t641-rooms.jpg — 2 × 2 приміщення на хромакеї: угорі «Тир», «Ефірний генератор» (беруться), унизу — їхні варіанти.
Результат:
  assets/base-heads.webp — стовпчик з 10 шапок HEAD_W × HEAD_H (4 : 1, середина смуги), порядок = HEAD_ORDER
      (= ROOM_CELLS у src/ui/base-view.ts для 0–7, далі range, generator);
  assets/base-rooms.webp — атлас приміщень 3 × 3 → 3 × 4: клітинки 0–8 — з атласа Т.257 у git (BASE_REV, без
      повторного перекодування з уже перетвореного; перезапуск дає той самий результат) (lab … post, риштування),
      9 — range, 10 — generator, 11 — риштування ще раз (порожньої клітинки картина не показує);
  scripts/assets/p66-t641-report.json — рамки смуг і приміщень на аркушах.
Смуги й приміщення — прямокутники не-хромакею (як sheet_rooms у convert_base_t257.py), темна рамка зрізається.
Перевірки (помилка — код 1): по 2 смуги на аркуш шапок, 4 приміщення на аркуші, клітинка атласа — та сама.
Запуск з кореня репозиторію: python3 scripts/assets/convert_p66_t641.py [тека сирців]
"""

from pathlib import Path
import io
import json
import subprocess
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_base_t257 import sheet_rooms  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
HEADS_OUT = ROOT / 'assets/base-heads.webp'
ROOMS_OUT = ROOT / 'assets/base-rooms.webp'
REPORT = Path(__file__).resolve().parent / 'p66-t641-report.json'

HEAD_W, HEAD_H = 960, 240
BASE_REV = '55bc82c'  # main перед Т.641: атлас base-rooms 3 × 3 (Т.257)
OLD_SIZE = (642, 297)  # 3 × 3 клітинки 214 × 99
HEAD_ORDER = ['lab', 'forge', 'boiler', 'alchemy', 'infirmary', 'barracks', 'sensor', 'post', 'range', 'generator']
OLD_CELLS = 9  # клітинки атласа Т.257


def head(crop: Image.Image) -> Image.Image:
    """Середина смуги в пропорції 4 : 1 (смуга ширша — обрізати з боків, вища — згори й знизу порівну)."""
    w, h = crop.size
    if w / h > HEAD_W / HEAD_H:
        nw = round(h * HEAD_W / HEAD_H)
        crop = crop.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else:
        nh = round(w * HEAD_H / HEAD_W)
        crop = crop.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    return crop.resize((HEAD_W, HEAD_H), Image.LANCZOS)


def main() -> int:
    errors: list[str] = []
    heads, boxes = [], {}
    for n in range(1, 6):
        got = sheet_rooms(SRC / f't641-heads-{n}.jpg')
        if len(got) != 2:
            errors.append(f't641-heads-{n}.jpg: смуг {len(got)}, а не 2')
            continue
        for k, (box, crop) in enumerate(got):
            kind = HEAD_ORDER[(n - 1) * 2 + k]
            boxes[kind] = box
            heads.append(head(crop))
    rooms = sheet_rooms(SRC / 't641-rooms.jpg')
    if len(rooms) != 4:
        errors.append(f't641-rooms.jpg: приміщень {len(rooms)}, а не 4')
    blob = subprocess.run(['git', 'show', f'{BASE_REV}:assets/base-rooms.webp'], cwd=ROOT, capture_output=True, check=True).stdout
    old = Image.open(io.BytesIO(blob)).convert('RGB')
    cell_w, cell_h = old.size[0] // 3, old.size[1] // 3
    if old.size != OLD_SIZE:
        errors.append(f'атлас base-rooms {BASE_REV} {old.size} — не {OLD_SIZE}')
    if errors:
        print('\n'.join(errors))
        return 1
    strip = Image.new('RGB', (HEAD_W, HEAD_H * len(heads)))
    for i, im in enumerate(heads):
        strip.paste(im, (0, i * HEAD_H))
    atlas = Image.new('RGB', (cell_w * 3, cell_h * 4))
    atlas.paste(old, (0, 0))
    scaffold = old.crop((2 * cell_w, 2 * cell_h, 3 * cell_w, 3 * cell_h))
    for i, im in enumerate([rooms[0][1].resize((cell_w, cell_h), Image.LANCZOS), rooms[1][1].resize((cell_w, cell_h), Image.LANCZOS), scaffold]):
        atlas.paste(im, (i * cell_w, 3 * cell_h))
    strip.save(HEADS_OUT, 'WEBP', quality=74, method=6)
    atlas.save(ROOMS_OUT, 'WEBP', quality=85, method=6)
    report = {
        'head': [HEAD_W, HEAD_H],
        'heads': boxes,
        'cell': [cell_w, cell_h],
        'rooms': {'range': rooms[0][0], 'generator': rooms[1][0]},
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n')
    print(json.dumps(report))
    return 0


if __name__ == '__main__':
    sys.exit(main())
