#!/usr/bin/env python3
"""п40.4 (Т.403, ADR-0277 п. 7): «Облога міста» — сцени сюжетних карток і брифінгу з аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git), рішення власника 09.12.2026 «Як у переліку · схвалюю»:
  scenes-1.jpg — 2 × 2: siege, siege-assault, last-stand-lost (сцени карток); панель зліва внизу (last-stand) не
                 береться — аудит PR #773: бійці в центрі цілили один в одного, ворогів у кадрі немає;
  scenes-2.jpg — 2 × 2: з аркуша береться лише панель зліва внизу — last-stand (сцена брифінгу «Останньої оборони»);
                 перемога (стрільба на святі) і вулиця (псевдолітери на вивісках) — окремими сирцями нижче;
  victory.jpg  — одна сцена 16:9: victory-5 (правка в тому самому чаті: вивіски без літер, слід Розриву в небі);
  storm.jpg    — одна сцена 16:9: storm (сцена брифінгу «Штурму району», вивісок немає);
  last-stand.jpg — одна сцена 16:9: last-stand (картка; загін у коридорі на стіні вузла цілить в один бік).
Результат: assets/scenes/<id>.webp, assets/missions/<id>.webp — 688 × 384 (поділ, обрізка — convert_scenes_t359.py;
яскравість не вища за середню сцен віх × 1,05 — darken_to з convert_missions_t360.py); звіт scripts/assets/p40-t403-report.json.
Запуск з кореня репозиторію: python3 scripts/assets/convert_p40_t403.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from convert_missions_t360 import darken_to, mean_lum  # noqa: E402
from convert_scenes_t359 import cover, split_line, trim_dark  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
REPORT = Path(__file__).resolve().parent / 'p40-t403-report.json'
NEW = ('siege', 'last-stand', 'victory-5')  # префікси нових сцен — поза еталоном яскравості
# аркуші 2 × 2: (файл, теки, id панелей зліва вгорі, справа вгорі, зліва внизу, справа внизу; None — не береться)
SHEETS = [
    ('scenes-1.jpg', ['scenes'] * 4, ['siege', 'siege-assault', None, 'last-stand-lost']),
    ('scenes-2.jpg', [None, None, 'missions', None], [None, None, 'last-stand', None]),
]
# одна сцена на файл — без поділу
SINGLE = [('victory.jpg', 'scenes', 'victory-5'), ('storm.jpg', 'missions', 'storm'), ('last-stand.jpg', 'scenes', 'last-stand')]


def save(pic, d, scene, target):
    before = mean_lum(pic)
    pic, gamma = darken_to(pic, target)
    pic.save(ROOT / 'assets' / d / (scene + '.webp'), 'WEBP', quality=80, method=6)
    return {'lum': round(before, 1), 'gamma': gamma}


def main():
    ref = [mean_lum(Image.open(p).convert('RGB')) for p in sorted((ROOT / 'assets/scenes').glob('*.webp')) if not p.stem.startswith(NEW)]
    target = float(np.mean(ref)) * 1.05
    report = {'target': round(target, 2)}
    for name, dirs, ids in SHEETS:
        img = Image.open(SRC / name).convert('RGB')
        lum = np.asarray(img.convert('L'), dtype=np.float32)
        sx, sy = split_line(lum, 0), split_line(lum, 1)
        iw, ih = img.size
        quads = [(0, 0, sx, sy), (sx, 0, iw, sy), (0, sy, sx, ih), (sx, sy, iw, ih)]
        sheet = {'size': [iw, ih], 'split': [sx, sy]}
        for d, scene, q in zip(dirs, ids, quads):
            if scene is None:
                continue
            pic, crop = cover(img, trim_dark(lum, q))
            sheet[d + '/' + scene] = {'crop': list(crop), **save(pic, d, scene, target)}
        report[name] = sheet
    for name, d, scene in SINGLE:
        img = Image.open(SRC / name).convert('RGB')
        lum = np.asarray(img.convert('L'), dtype=np.float32)
        pic, crop = cover(img, trim_dark(lum, (0, 0, *img.size)))
        report[name] = {'size': list(img.size), d + '/' + scene: {'crop': list(crop), **save(pic, d, scene, target)}}
    # рядок на ключ (багаторядковий звіт роздував би диф)
    REPORT.write_text('{\n' + ',\n'.join(f' "{k}": ' + json.dumps(v, ensure_ascii=False) for k, v in report.items()) + '\n}\n')
    print(REPORT.read_text())


if __name__ == '__main__':
    main()
