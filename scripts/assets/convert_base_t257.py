#!/usr/bin/env python3
"""п25.3 (Т.257, ADR-0209): картина бази «Підземний вузол» у стилі «Б» з картинок Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git), промпти — docs/design/style-references.md, «Т.257»:
  t257-backdrop.jpg — тло розрізу 1376 × 768 (16:9): вулиця зі шпилями й доком гравідирижабля, під нею шахта
      ліфта і 3 × 4 порожні місця, розділені латунними балками;
  t257-rooms-a.jpg — 2 × 2 приміщення на хромакеї: лабораторія, кузня / котельня, алхімічна;
  t257-rooms-b.jpg — 2 × 2: лазарет, казарма / сенсорна, оборонний пост;
  t257-scaffold.jpg — 2 × 2 варіанти місця в будівництві (береться перший, зліва вгорі).
Результат:
  assets/base-bg.webp — тло 1376 × 768 без змін геометрії;
  assets/base-rooms.webp — атлас 3 × 3 клітинки розміру місця (CELL_W × CELL_H): ряд 0 — lab, forge, boiler;
      ряд 1 — alchemy, infirmary, barracks; ряд 2 — sensor, post, scaffold (порядок = ROOM_CELLS у src/ui/base-view.ts);
  scripts/assets/base-t257-report.json — місця (x, y, w, h у px тла, рахунок поверхами зліва від шахти), док,
      рамки приміщень на аркушах.
Місця міряються на тлі: стовпці латунних балок (r − b > 35, r > 55, g > 35, частка ≥ 0,6 у смузі поверхів) і
рядки балок (частка ≥ 0,5); низ нижнього поверху — BOTTOM (балку там тло малює темнішою, поріг її не бачить).
Приміщення — прямокутники не-хромакею, чорна рамка зрізається (суцільна смуга рядків / стовпців з яскравістю < 30 від краю, не ширша за EDGE).
Перевірки (помилка — код 1): 5 стовпців балок і 3 рядки, місця одного розміру (± 4 px), по 4 приміщення на аркуш.
Запуск з кореня репозиторію: python3 scripts/assets/convert_base_t257.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
BG_OUT = ROOT / 'assets/base-bg.webp'
ROOMS_OUT = ROOT / 'assets/base-rooms.webp'
REPORT = Path(__file__).resolve().parent / 'base-t257-report.json'

BOTTOM = 702  # низ третього поверху на тлі (над нижньою балкою; знімок Т.257)
DOCK = [940, 70, 340, 280]  # док гравідирижабля на тлі: x, y, w, h (за оком на знімку Т.257)
EDGE = 40  # найширша рамка приміщення на аркуші, px
ROOM_ORDER = ['lab', 'forge', 'boiler', 'alchemy', 'infirmary', 'barracks', 'sensor', 'post', 'scaffold']
errors: list[str] = []


def runs(mask: np.ndarray, min_len: int = 3) -> list[tuple[int, int]]:
    out, start = [], None
    for i, v in enumerate(list(mask) + [False]):
        if v and start is None:
            start = i
        elif not v and start is not None:
            if i - start >= min_len:
                out.append((start, i))
            start = None
    return out


def measure_places(bg: np.ndarray) -> list[list[int]]:
    r, g, b = bg[..., 0], bg[..., 1], bg[..., 2]
    brass = (r - b > 35) & (r > 55) & (g > 35)
    cols = runs(brass[380:690].mean(0) > 0.6)
    # склеїти близькі шматки однієї балки (розрив < 4 px)
    merged: list[list[int]] = []
    for a, z in cols:
        if merged and a - merged[-1][1] < 4:
            merged[-1][1] = z
        else:
            merged.append([a, z])
    beams_x = [m for m in merged if m[0] > 200]  # ліва межа шахти (≈ 153) — не балка місць
    rows = runs(brass[:, 300:1100].mean(1) > 0.5)
    rmerged: list[list[int]] = []
    for a, z in rows:
        if rmerged and a - rmerged[-1][1] < 6:
            rmerged[-1][1] = z
        else:
            rmerged.append([a, z])
    if len(beams_x) != 5:
        errors.append(f'стовпців балок {len(beams_x)}, а не 5: {beams_x}')
    if len(rmerged) != 3:
        errors.append(f'рядків балок {len(rmerged)}, а не 3: {rmerged}')
    if errors:
        return []
    tops = [z for _, z in rmerged]
    bottoms = [a for a, _ in rmerged[1:]] + [BOTTOM]
    places = []
    for f in range(3):
        for c in range(4):
            x0, x1 = beams_x[c][1], beams_x[c + 1][0]
            places.append([x0, tops[f], x1 - x0, bottoms[f] - tops[f]])
    ws = [p[2] for p in places]
    hs = [p[3] for p in places]
    if max(ws) - min(ws) > 4 or max(hs) - min(hs) > 4:
        errors.append(f'місця різного розміру: ширини {sorted(set(ws))}, висоти {sorted(set(hs))}')
    return places


def frame(m: np.ndarray) -> int:
    """Ширина чорної рамки від краю: перший темний рядок у смузі EDGE // 4, далі — суцільно темні."""
    i = next((k for k in range(EDGE // 4) if m[k] < 30), None)
    if i is None:
        return 0
    while i < EDGE and m[i] < 30:
        i += 1
    return i


def sheet_rooms(path: Path) -> list[tuple[list[int], Image.Image]]:
    im = Image.open(path).convert('RGB')
    a = np.asarray(im).astype(int)
    green = (a[..., 1] > 170) & (a[..., 0] < 120) & (a[..., 2] < 120)
    ng = ~green
    found = []
    for y0, y1 in runs(ng.mean(1) > 0.25, 40):
        for x0, x1 in runs(ng[y0:y1].mean(0) > 0.5, 40):
            lum = a[y0:y1, x0:x1].mean(2)
            # чорна рамка (≈ 20 px) з напівтоновим краєм до хромакею — frame() з кожного боку
            rm, cm = lum.mean(1), lum.mean(0)
            t, btm = frame(rm), len(rm) - frame(rm[::-1])
            lft, rgt = frame(cm), len(cm) - frame(cm[::-1])
            box = [x0 + lft + 2, y0 + t + 2, rgt - lft - 4, btm - t - 4]
            found.append((box, im.crop((box[0], box[1], box[0] + box[2], box[1] + box[3]))))
    return found


def main() -> int:
    bg_im = Image.open(SRC / 't257-backdrop.jpg').convert('RGB')
    bg = np.asarray(bg_im).astype(int)
    places = measure_places(bg)
    rooms = []
    for name in ['t257-rooms-a.jpg', 't257-rooms-b.jpg', 't257-scaffold.jpg']:
        got = sheet_rooms(SRC / name)
        if len(got) != 4:
            errors.append(f'{name}: приміщень {len(got)}, а не 4')
        rooms.append(got)
    if errors:
        print('\n'.join(errors))
        return 1
    cell_w = round(sum(p[2] for p in places) / len(places))
    cell_h = round(sum(p[3] for p in places) / len(places))
    picks = rooms[0] + rooms[1] + rooms[2][:1]
    atlas = Image.new('RGB', (cell_w * 3, cell_h * 3))
    for i, (_, crop) in enumerate(picks):
        atlas.paste(crop.resize((cell_w, cell_h), Image.LANCZOS), ((i % 3) * cell_w, (i // 3) * cell_h))
    bg_im.save(BG_OUT, 'WEBP', quality=82, method=6)
    atlas.save(ROOMS_OUT, 'WEBP', quality=85, method=6)
    report = {
        'bg': list(bg_im.size),
        'cell': [cell_w, cell_h],
        'places': places,
        'dock': DOCK,
        'rooms': {ROOM_ORDER[i]: box for i, (box, _) in enumerate(picks)},
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n')
    print(json.dumps({'cell': [cell_w, cell_h], 'places': places}))
    return 0


if __name__ == '__main__':
    sys.exit(main())
