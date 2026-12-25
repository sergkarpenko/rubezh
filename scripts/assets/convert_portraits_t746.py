#!/usr/bin/env python3
"""п78.2 (Т.746, ADR-0358 п. 18–22): 32 великі портрети оперативників — assets/portraits/.

Вхід: python3 scripts/assets/convert_portraits_t746.py <сирці Т.222> <сирці Т.739>  (з кореня репозиторію)
  сирці Т.222 (файли проєкту p78-1/raw/) — t222-ops-m.png, t222-ops-f.png: знімки аркушів Gemini, вісім чинних облич;
  сирці Т.739 (файли проєкту p77-1/raw/) — m1..m3.png, f1..f4.png: 24 обличчя Фази 77.
Результат:
  assets/portraits/op-<стать><номер>.webp — по файлу на обличчя: m — чоловіки, f — жінки, номер 01–16 — обличчя за порядком
      найму у своїй статі (01–04 — assets/portraits.png, 05–16 — assets/portraits-ops.webp); квадрат у рідному розмірі сирця,
      тло прозоре, WebP якості 82;
  scripts/assets/portraits-t746-report.json — для кожного файла клітинка малого бюста, кадр, вага, SHA-256 і схожість; вага
      набору й SHA-256 аркушів малих бюстів, з якими звірено. Малі бюсти скрипт лише читає.
Потрібні scipy і cwebp (пакет webp, перевірено 1.3.2): Pillow параметра sharp_yuv не має.
Кадр — рівно кадр малого бюста: межі, маківка, центр і сторона — зі звітів конвертерів Т.222 і Т.739, а не зі знімка заново
(власний кадр знімка чату зсувається на 1 px). «Те саме обличчя» — PSNR файла, зменшеного до 96 px на тлі аватара, проти
своєї клітинки (own) і найбільший проти решти 31 (other). Клаптик сусіднього бюста на межі поділу, відірваний від фігури, прибрано (op-m08).
Помилка (код 1): сирець Т.222 не той (PSNR клітинки з нього нижчий за SOURCE_MIN), порожня смуга під зрізом, зелений відблиск
готового файла в його розмірі понад GREEN_MAX, own нижчий за OWN_MIN, other вищий за OTHER_MAX, вага набору понад LIMIT, зайвий файл
у теці; тоді ні файли, ні звіт не змінюються.
"""

from hashlib import sha256
from io import BytesIO
from pathlib import Path
import json
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image
from scipy.ndimage import label

if len(sys.argv) != 3:
    raise SystemExit('потрібні дві теки: python3 scripts/assets/convert_portraits_t746.py <сирці Т.222> <сирці Т.739>')
RAW_T222, RAW_T739 = Path(sys.argv[1]), Path(sys.argv[2])
sys.argv = sys.argv[:1]  # імпортовані конвертери читають свій аргумент під час імпорту
from convert_portraits_t222 import CELL, PER_SHEET, TOP_PAD, flatten  # noqa: E402
from convert_units_t133 import matte, resize  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
OUT = ROOT / 'assets/portraits'
REPORT = HERE / 'portraits-t746-report.json'
SMALL = {'base': ROOT / 'assets/portraits.png', 'ops': ROOT / 'assets/portraits-ops.webp'}

QUALITY = 82  # ADR-0358 п. 19
LIMIT = 480_000  # п. 20: уся тека
SOURCE_MIN = 38.0  # п. 22: клітинка зі знімка Т.222 проти чинної
OWN_MIN = 30.0  # п. 22
OTHER_MAX = 22.0  # п. 22
# G − max(R, B) на пікселях з альфою понад 64; у малих бюстах відблиск зрізає resize, а великий файл resize не проходить
GREEN_MAX = 24


def faces():
    """32 обличчя: ім'я файла, аркуш і клітинка малого бюста, сирець, кадр зі звіту."""
    out = []
    for r in json.loads((HERE / 'portraits-t222-report.json').read_text()):
        col, row = r['cell']
        if row == 0:  # ряд 1 — техноманти: великих портретів не мають
            name = f"op-{'fm'[col < PER_SHEET]}{col % PER_SHEET + 1:02d}"
            out.append((name, 'base', (col, row), RAW_T222 / r['sheet'].replace('.jpg', '.png'), r))
    for r in json.loads((HERE / 'portraits-t739-report.json').read_text())['cells']:
        col, row = r['cell']
        out.append((f"op-{'mf'[row]}{PER_SHEET + col + 1:02d}", 'ops', (col, row), RAW_T739 / f"{r['sheet']}.png", r))
    return sorted(out, key=lambda f: f[0])


def alone(sub):
    """Смуга бюста без клаптиків сусіда: частин, що торкаються межі поділу й відірвані від фігури."""
    parts, _ = label(sub[..., 3] >= 1, np.ones((3, 3)))
    figure = np.bincount(parts[parts > 0]).argmax()
    edge = np.setdiff1d(parts[:, [0, -1]], [0, figure])
    out = sub.copy()
    out[np.isin(parts, edge)] = 0
    return out


def crop(sub, r):
    side, top, left = r['side'], r['headTop'] - int(TOP_PAD * r['side']), r['centerX'] - r['side'] // 2
    out = np.zeros((side, side, 4), np.float32)
    sy0, sy1 = max(0, top), min(sub.shape[0], top + side)
    sx0, sx1 = max(0, left), min(sub.shape[1], left + side)
    out[sy0 - top : sy1 - top, sx0 - left : sx1 - left] = sub[sy0:sy1, sx0:sx1]
    return out.clip(0, 255).astype(np.uint8)


def shrink(img):
    return resize(img.astype(np.float32), CELL / img.shape[0])[:CELL, :CELL]


def psnr(a, b):
    return round(float(10 * np.log10(255**2 / max(1e-9, ((a.astype(float) - b) ** 2).mean()))), 2)


def encode(img):
    with tempfile.TemporaryDirectory() as tmp:
        png, webp = Path(tmp) / 'big.png', Path(tmp) / 'big.webp'
        Image.fromarray(img, 'RGBA').save(png)
        options = ['-q', str(QUALITY), '-alpha_q', '100', '-m', '6', '-sharp_yuv']
        subprocess.run(['cwebp', '-quiet', *options, str(png), '-o', str(webp)], check=True)
        return webp.read_bytes()


def main():
    todo = faces()
    extra = {p.name for p in OUT.glob('*')} - {f'{name}.webp' for name, *_ in todo}
    if extra:
        raise SystemExit(f'зайві файли в {OUT}: {sorted(extra)}')
    atlas = {k: np.asarray(Image.open(p).convert('RGB')).astype(float) for k, p in SMALL.items()}
    small = {name: atlas[s][y * CELL : (y + 1) * CELL, x * CELL : (x + 1) * CELL] for name, s, (x, y), _, _ in todo}
    sheets, files, rows = {}, {}, []
    for name, sheet, cell, raw, r in todo:
        if raw not in sheets:
            sheets[raw] = matte(raw)
        img = crop(alone(sheets[raw][:, r['split'][0] : r['split'][1]]), r)
        if sheet == 'base' and (got := psnr(flatten(shrink(img)), small[name])) < SOURCE_MIN:
            raise SystemExit(f'{name}: {raw.name} — не той сирець, PSNR клітинки {got} < {SOURCE_MIN}')
        if not (img[-1, :, 3] > 128).any():
            raise SystemExit(f'{name}: порожня смуга під зрізом')
        data = files[name] = encode(img)
        big = np.asarray(Image.open(BytesIO(data)).convert('RGBA'))
        green = int((big[..., 1].astype(int) - np.maximum(big[..., 0], big[..., 2]))[big[..., 3] > 64].max())
        if green > GREEN_MAX:
            raise SystemExit(f'{name}: зелений відблиск {green} > {GREEN_MAX}')
        back = flatten(shrink(big))
        own = psnr(back, small[name])
        other = max(psnr(back, c) for n, c in small.items() if n != name)
        if own < OWN_MIN or other > OTHER_MAX:
            raise SystemExit(f'{name}: не те обличчя — PSNR зі своєю клітинкою {own}, з чужою {other}')
        face = {'file': f'{name}.webp', 'sheet': sheet, 'cell': list(cell), 'raw': raw.name, 'side': r['side'], 'greenMax': green}
        rows.append({**face, 'own': own, 'other': other, 'bytes': len(data), 'sha256': sha256(data).hexdigest()})
    total = sum(r['bytes'] for r in rows)
    if len(rows) != 32 or total > LIMIT:
        raise SystemExit(f'{len(rows)} файлів (треба 32), {total} байтів (межа {LIMIT})')
    OUT.mkdir(exist_ok=True)
    for name, data in files.items():
        (OUT / f'{name}.webp').write_bytes(data)
    head = json.dumps({'bytes': total, 'small': {p.name: sha256(p.read_bytes()).hexdigest() for p in SMALL.values()}})
    lines = ',\n'.join('  ' + json.dumps(r) for r in rows)  # обличчя — рядок: звіт рахує pr-size
    REPORT.write_text(head[:-1] + ', "faces": [\n' + lines + '\n]}\n')
    print(len(rows), 'файлів,', total, 'байтів; найбільший', max(r['bytes'] for r in rows), end='; ')
    print('PSNR зі своєю клітинкою від', min(r['own'] for r in rows), 'дБ, з чужою до', max(r['other'] for r in rows))


if __name__ == '__main__':
    main()
