#!/usr/bin/env python3
"""п35.2 (Т.359, ADR-0268 п. 1–2): сцени 22 сюжетних карток віх з шести аркушів Gemini 2 × 2.

Сирці — у теці (аргумент; типово assets-src/, поза git): scenes-1.jpg … scenes-6.jpg, 1376 × 768, чотири панелі 16:9
сіткою 2 × 2, розділені темними смугами (порядок панелей — SHEETS: зліва вгорі, справа вгорі, зліва внизу, справа внизу;
None — запасна панель, не береться).
Результат:
  assets/scenes/<id>.webp — 688 × 384 (SCENE_W × SCENE_H у src/ui/story-card.ts), якість 80;
  scripts/assets/scenes-t359-report.json — лінії поділу й рамки панелей кожного аркуша.
Поділ: найтемніший стовпець і рядок у середній смузі аркуша (40–60 %) — межа панелей; темні краї панелі (смуга
поділу, рамка Gemini) зрізаються за середньою яскравістю, не більше MAX_TRIM з краю; далі — обрізка до 16:9 по центру і зменшення.
Запуск з кореня репозиторію: python3 scripts/assets/convert_scenes_t359.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
OUT = ROOT / 'assets/scenes'
REPORT = Path(__file__).resolve().parent / 'scenes-t359-report.json'
W, H = 688, 384
DARK = 14  # середня яскравість смуги поділу чи рамки, нижче якої край панелі зрізається
MAX_TRIM = 24  # не більше з кожного краю: темний край самого малюнка (beyond-day) не зрізається (аудит PR #708)

SHEETS = {
    'scenes-1.jpg': ['start', 'first-probe', 'first-win', 'doctrine'],
    'scenes-2.jpg': ['rift-anatomy', 'ally-science', 'gate-bearing', 'gate-key'],
    'scenes-3.jpg': ['gate-open', 'victory', 'second-goal', 'doctrine-2'],
    'scenes-4.jpg': ['heart-open', 'victory-2', 'third-goal', 'beyond-day'],
    'scenes-5.jpg': ['sortie-1', 'sortie-2', 'sortie-3', 'sortie-lost'],
    'scenes-6.jpg': ['finale-lost', 'victory-3', None, None],
}


def split_line(lum, axis):
    """Індекс найтемнішої лінії (стовпця при axis=0, рядка при axis=1) у середній смузі 40–60 %."""
    prof = lum.mean(axis=axis)
    n = len(prof)
    lo, hi = int(n * 0.4), int(n * 0.6)
    return lo + int(np.argmin(prof[lo:hi]))


def trim_dark(lum, box):
    """Зрізати з країв панелі темні рядки й стовпці (смуга поділу, рамка). box — (x0, y0, x1, y1)."""
    bx0, by0, bx1, by1 = x0, y0, x1, y1 = box
    while x0 - bx0 < MAX_TRIM and lum[y0:y1, x0].mean() < DARK:
        x0 += 1
    while bx1 - x1 < MAX_TRIM and lum[y0:y1, x1 - 1].mean() < DARK:
        x1 -= 1
    while y0 - by0 < MAX_TRIM and lum[y0, x0:x1].mean() < DARK:
        y0 += 1
    while by1 - y1 < MAX_TRIM and lum[y1 - 1, x0:x1].mean() < DARK:
        y1 -= 1
    return (x0, y0, x1, y1)


def cover(img, box):
    """Обрізка панелі до 16:9 по центру й зменшення до W × H."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    if w * H > h * W:  # ширша — зрізати боки
        nw = round(h * W / H)
        x0 += (w - nw) // 2
        x1 = x0 + nw
    else:
        nh = round(w * H / W)
        y0 += (h - nh) // 2
        y1 = y0 + nh
    return img.crop((x0, y0, x1, y1)).resize((W, H), Image.LANCZOS), (x0, y0, x1, y1)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    report = {}
    for name, ids in SHEETS.items():
        img = Image.open(SRC / name).convert('RGB')
        lum = np.asarray(img.convert('L'), dtype=np.float32)
        sx, sy = split_line(lum, 0), split_line(lum, 1)
        iw, ih = img.size
        quads = [(0, 0, sx, sy), (sx, 0, iw, sy), (0, sy, sx, ih), (sx, sy, iw, ih)]
        sheet = {'size': [iw, ih], 'split': [sx, sy], 'panels': {}}
        for card, q in zip(ids, quads):
            if card is None:
                continue
            box = trim_dark(lum, q)
            out, crop = cover(img, box)
            out.save(OUT / (card + '.webp'), 'WEBP', quality=80, method=6)
            sheet['panels'][card] = list(crop)
        report[name] = sheet
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print('сцен:', sum(len(s['panels']) for s in report.values()))


if __name__ == '__main__':
    main()
