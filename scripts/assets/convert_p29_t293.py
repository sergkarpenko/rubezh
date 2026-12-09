#!/usr/bin/env python3
"""п29.6 (Т.293, ADR-0240): нові істоти й боси Фази 29, бюсти й об'єкти місій з аркушів Gemini.

Сирці — у теці (аргумент; типово assets-src/, поза git), 1376 × 768, хромакей #00FF00, обличчям ПРАВОРУЧ:
  <тип>-pose.jpg — п'ять поз у ряд (idle, walk1, walk2, fire, death); типи — TYPES;
  <тип>-aim.jpg  — три пози: «стій», «постріл угору», «постріл униз» (підривник — без них: б'є впритул);
  <тип>-bust.jpg — чотири бюсти в ряд (звичайні типи); boss-bust.jpg — два бюсти (матка, Вартовий);
  objects.jpg    — чотири фігури: генератор, вузол щита, лігво, техномант.
Результат:
  assets/units-atlas.png     — 672 × 1056: ряди 0–4 без змін, байт у байт (перевірка); ряди 5–10 — TYPES
                               (ATLAS_ROW у src/render.ts), стовпці 0–4 — пози, 5–6 — постріл угору / униз;
  assets/enemy-portraits.png — 384 × 960: ряди 0–3 без змін (перевірка), ряди 4–9 — TYPES; у босів — лише
                               стовпець 0 (одне обличчя, ENEMY_NAMES боса — одне ім'я);
  assets/mission-objects.png — 384 × 96, клітинки 96 × 96: OBJECTS (MISSION_OBJECT_COL у src/render.ts); на ширшому аркуші
                               (з п31.5 і п39.5 — 768 × 96) стовпці понад OBJECTS — без змін, байт у байт (перевірка, #760);
  scripts/assets/p29-t293-report.json — масштаби, рамки, якорі дула (MUZZLE_ANCHOR, MUZZLE_AIM).
Тип без сирця лишає свої клітинки порожніми — тоді в LOOK_AS (src/core/render-core.ts) його треба спрямувати на чинний
tип, інакше на полі він невидимий.
Пози — build_row з convert_units_t194.py (дзеркало в натив ворога — ліворуч, перевірка кроку); кадр вогню
обрізано по ширині (FIRE_REACH × ширина «стій» від заднього краю): промінь Вартового на аркуші тягнеться
до краю зображення. Постріл угору / униз — build з convert_aim_t224.py. Бюсти — crop_bust з
convert_portraits_t222.py на тлі #1E0F24, як у Т.223. Запуск з кореня репозиторію:
python3 scripts/assets/convert_p29_t293.py [тека сирців]
"""

from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import convert_aim_t224 as aim  # noqa: E402
import convert_portraits_t222 as por  # noqa: E402
import convert_units_t194 as u194  # noqa: E402
from convert_units_t133 import BOTTOM, FR, MAX_W, matte, resize, split_figures  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'assets-src'
UNITS = ROOT / 'assets/units-atlas.png'
FACES = ROOT / 'assets/enemy-portraits.png'
OBJECTS_OUT = ROOT / 'assets/mission-objects.png'
REPORT = Path(__file__).resolve().parent / 'p29-t293-report.json'

# тип: (ряд атласа бійців = ATLAS_ROW; висота «стій», px; поріг збігу масок кроку; розширення маски при поділі)
TYPES = {
    'swarm': (5, 34, 0.85, 9),
    'bomber': (6, 52, 0.85, 9),
    'shadow': (7, 62, 0.85, 5),
    'caster': (8, 60, 0.85, 5),
    'queen': (9, 72, 0.9, 9),
    'warden': (10, 84, 0.85, 9),
}
BOSSES = ('queen', 'warden')
NO_AIM = {'bomber'}  # підривник не стріляє — вибух упритул (як гончак, ADR-0180)
OLD_ROWS = 5  # оперативник, демон, гончак, голем, око
OLD_FACE_ROWS = 4  # ENEMY_ORDER Фази 17
FACE_ROW = {k: OLD_FACE_ROWS + i for i, k in enumerate(TYPES)}
FIRE_REACH = 1.7  # кадр вогню — не ширший за 1,7 ширини «стій» (промінь Вартового — до краю аркуша)
OBJECTS = ('generator', 'node', 'lair', 'technomancer')
OBJECT_H = {'generator': 56, 'node': 60, 'lair': 40, 'technomancer': 59}
BG = (30, 15, 36)  # #1E0F24 — тло бюста ворога (як Т.223)


LINE_FRAC = 0.85  # рядок, де фігура займає понад 85 % ширини аркуша, — лінія основи (аркуш заклинача), не фігура


def clean(img):
    lines = np.where((img[..., 3] > 128).sum(axis=1) > LINE_FRAC * img.shape[1])[0]
    img[lines, :, 3] = 0
    return img


def matte_clean(path):
    return clean(matte(path))


aim.matte = matte_clean  # кадри «угору» / «униз» — без лінії основи
# жало трутня, хвіст матки, промінь Вартового — під корпусом / над ним, не попереду «стій»: перевірку «дуло попереду» не робимо
# і «вище / нижче плечей» — лише «угору» вище за «униз» і зелений відблиск
NO_FRONT = {'swarm', 'queen', 'warden'}  # промінь Вартового з кристала в грудях — угору майже над ним
# дуло — кінчик жовтої іскри жала (yellow_tip); у кадрі вогню — напрям удару: трутень жалить уперед-униз, матка — над головою
YELLOW_TIP = {'swarm': 'down', 'queen': 'up'}


def trim_fire(figs):
    # натив аркуша — праворуч: обрізаємо праву частину кадру вогню за FIRE_REACH ширини «стій»
    w = int(round(figs[0].shape[1] * FIRE_REACH))
    fire = figs[3]
    if fire.shape[1] > w:
        cut = fire[:, :w].copy()
        ys = np.where((cut[..., 3] > 128).any(axis=1))[0]
        figs[3] = cut[ys.min() : ys.max() + 1]
    return figs


def build_pose(kind):
    _, body_h, iou_max, grow = TYPES[kind]
    path = SRC / f'{kind}-pose.jpg'
    figs = trim_fire(split_figures(matte_clean(path), grow=grow))
    # висота «стій» — найвища з поз 0–3 (матка в «стій» лежить низько: масштаб за нею роздув би решту кадрів)
    body_h = round(body_h * figs[0].shape[0] / max(f.shape[0] for f in figs[:4]))
    # build_row з t194 бере фігури з файла — тут той самий розрахунок на вже обрізаних фігурах
    u194.KINDS[kind] = (body_h, iou_max, False, grow)
    orig = u194.split_figures
    u194.split_figures = lambda img, grow=9: figs
    try:
        frames, info = u194.build_row(path, kind)
    finally:
        u194.split_figures = orig
    if info['centred']:
        # аудит PR #615: у режимі centred кадр вогню ставиться за центром мас, а промінь Вартового його зсуває —
        # вирівнюємо кадр вогню за заднім (правим, натив — ліворуч) краєм корпусу «стій»
        def right(fr):
            return int(np.where((fr[..., 3] > 128).any(axis=0))[0].max())

        dx = right(frames[0]) - right(frames[3])
        if dx != 0:
            moved = np.zeros_like(frames[3])  # зсув без загортання: що виходить за край кадру — відкидається
            if dx > 0:
                moved[:, dx:] = frames[3][:, :-dx]
            else:
                moved[:, :dx] = frames[3][:, -dx:]
            frames[3] = moved
            info['fireShift'] = dx
            fire = moved[..., 3] > 128  # дуло — як у build_row (край кадру вогню), уже після зсуву
            edge = int(np.where(fire.any(axis=0))[0].min())
            ys = np.where(fire[:, edge : edge + 4].any(axis=1))[0]
            info['muzzle'] = {'x': edge + 2, 'y': int(round(ys.mean()))}
    if kind in YELLOW_TIP:
        info['muzzle'] = yellow_tip(frames[3], YELLOW_TIP[kind])
    return frames, info


def yellow_tip(fr, aim_dir):
    # аудит PR #615: жало трутня й матки — жовта іскра; дуло — її крайня точка в напрямку удару (натив — ліворуч),
    # а не край фігури (у матки це передня лапа)
    r, g, b, a = (fr[..., i].astype(int) for i in range(4))
    ys, xs = np.where((a > 128) & (r > 220) & (g > 150) & (b < 120))
    if len(xs) == 0:
        raise SystemExit('немає жовтої іскри жала')
    proj = -xs if aim_dir == 'side' else -xs * 0.57 + (ys if aim_dir == 'down' else -ys) * 0.82
    top = np.argsort(proj)[-4:]
    return {'x': int(round(xs[top].mean())), 'y': int(round(ys[top].mean()))}


def build_aim(kind, atlas):
    # як build у convert_aim_t224.py (масштаб і ступні — з «стій» атласа, дуло під 55°), сирець — <тип>-aim.jpg
    row = TYPES[kind][0]
    figs = [f[:, ::-1].copy() for f in split_figures(matte_clean(SRC / f'{kind}-aim.jpg'), parts=3)]
    idle = atlas[row * FR : (row + 1) * FR, 0:FR]
    ib = aim.opaque_box(idle)
    scale = min((ib[3] - ib[1]) / figs[0].shape[0], (ib[2] - ib[0]) / figs[0].shape[1])
    anchor = aim.feet_x(idle[ib[1] : ib[3], ib[0] : ib[2]]) + ib[0]
    frames, info = {}, {'row': row, 'scale': round(scale, 4), 'anchorX': round(anchor, 1), 'idleBox': ib}
    for a, fig in (('up', figs[1]), ('down', figs[2])):
        fr, sc = aim.place(fig, scale, anchor)
        g = fr[..., 1].astype(int) - np.maximum(fr[..., 0], fr[..., 2]).astype(int)
        green = int(g[fr[..., 3] > 0].max())
        if green > aim.GREEN_MAX:
            raise SystemExit(f'{kind} {a}: зелений відблиск {green} > {aim.GREEN_MAX}')
        m = yellow_tip(fr, a) if kind in YELLOW_TIP else aim.muzzle(fr, -1, a, ib)
        # як у голема Т.226 (FRONT_FROM_FEET): попереду колонки ступнів на чверть ширини «стій» — у «стій» зброя
        # тягнеться вперед (гвинтівка привида), тож передній край «стій» — уже дуло
        front = round(anchor - (ib[2] - ib[0]) / 4)
        if kind not in NO_FRONT and m['x'] >= front:
            raise SystemExit(f'{kind} {a}: дуло {m} не попереду ступнів (x {front})')
        shoulder = ib[1] + (ib[3] - ib[1]) // 3
        if kind not in NO_FRONT and ((a == 'up' and m['y'] >= shoulder) or (a == 'down' and m['y'] <= shoulder)):
            raise SystemExit(f'{kind} {a}: дуло {m} не {"вище" if a == "up" else "нижче"} плечей (рядок {shoulder})')
        frames[a] = fr
        info[a] = {'scale': sc, 'bbox': aim.opaque_box(fr), 'muzzle': m, 'greenMax': green}
    if info['up']['muzzle']['y'] >= info['down']['muzzle']['y']:
        raise SystemExit(f'{kind}: дуло «угору» не вище за «униз» ({info["up"]["muzzle"]}, {info["down"]["muzzle"]})')
    return frames, info


def flatten(sp):
    a = sp[..., 3:4].astype(np.float32) / 255.0
    rgb = sp[..., :3] * a + np.array(BG, np.float32) * (1 - a)
    return rgb.clip(0, 255).astype(np.uint8)


def busts(sheet, parts):
    img = matte(sheet)
    lines = np.where((img[..., 3] > 128).sum(axis=1) > 0.92 * img.shape[1])[0]
    img[lines, :, 3] = 0
    por.PER_SHEET = parts
    cuts = por.cuts_of(img[..., 3] > 128)
    out = []
    for i in range(parts):
        bust, info = por.crop_bust(img[:, cuts[i] : cuts[i + 1]])
        sp = resize(bust, por.CELL / bust.shape[0])[: por.CELL, : por.CELL]
        g = sp[..., 1].astype(int) - np.maximum(sp[..., 0], sp[..., 2]).astype(int)
        green = int(g[sp[..., 3] > 0].max())
        if green > aim.GREEN_MAX:
            raise SystemExit(f'{sheet.name} бюст {i + 1}: зелений відблиск {green} > {aim.GREEN_MAX}')
        out.append((flatten(sp), {'split': cuts[i : i + 2], **info, 'greenMax': green}))
    return out


def objects():
    figs = split_figures(matte_clean(SRC / 'objects.jpg'), parts=len(OBJECTS), grow=25)  # кристал над вузлом — окремо від пілона
    # #760 (395 (а), Т.404): аркуш з п31.5 і п39.5 ширший (якорі, турелі) — стовпці понад OBJECTS лишаються байт у байт,
    # а не обрізаються; чужий розмір — стоп
    cols = len(OBJECTS)
    old = np.asarray(Image.open(OBJECTS_OUT).convert('RGBA')) if OBJECTS_OUT.exists() else None
    if old is not None:
        if old.shape[0] != FR or old.shape[1] % FR != 0 or old.shape[1] < FR * cols:
            raise SystemExit(f'несподіваний розмір mission-objects: {old.shape}')
        cols = old.shape[1] // FR
    atlas = np.zeros((FR, FR * cols, 4), np.uint8)
    if old is not None:
        atlas[:, FR * len(OBJECTS) :] = old[:, FR * len(OBJECTS) :]
    report = {}
    for i, (name, fig) in enumerate(zip(OBJECTS, figs)):
        scale = min(OBJECT_H[name] / fig.shape[0], MAX_W / fig.shape[1])
        s = resize(fig, scale)
        x = i * FR + (FR - s.shape[1]) // 2
        atlas[BOTTOM - s.shape[0] : BOTTOM, x : x + s.shape[1]] = s
        report[name] = {'scale': round(scale, 4), 'size': [int(s.shape[1]), int(s.shape[0])]}
    atlas[atlas[..., 3] == 0] = 0
    if old is not None and not np.array_equal(atlas[:, FR * len(OBJECTS) :], old[:, FR * len(OBJECTS) :]):
        raise SystemExit('змінились клітинки mission-objects понад OBJECTS')
    Image.fromarray(atlas, 'RGBA').save(OBJECTS_OUT, optimize=True)
    return report


def main():
    old = np.asarray(Image.open(UNITS).convert('RGBA'))
    if old.shape[1] != FR * aim.COLS or old.shape[0] not in (FR * OLD_ROWS, FR * (OLD_ROWS + len(TYPES))):
        raise SystemExit(f'несподіваний розмір чинного атласа: {old.shape}')
    atlas = np.zeros((FR * (OLD_ROWS + len(TYPES)), FR * aim.COLS, 4), np.uint8)
    atlas[: FR * OLD_ROWS] = old[: FR * OLD_ROWS]
    report = {'units': {}, 'faces': {}, 'objects': None}
    for kind, (row, *_rest) in TYPES.items():
        if not (SRC / f'{kind}-pose.jpg').exists():
            report['units'][kind] = None
            continue
        frames, info = build_pose(kind)
        for col, fr in enumerate(frames):
            atlas[row * FR : (row + 1) * FR, col * FR : (col + 1) * FR] = fr
        if kind not in NO_AIM and (SRC / f'{kind}-aim.jpg').exists():
            aims, info['aim'] = build_aim(kind, atlas)
            for a, fr in aims.items():
                c = aim.AIM_COL[a]
                atlas[row * FR : (row + 1) * FR, c * FR : (c + 1) * FR] = fr
        report['units'][kind] = info
    atlas[atlas[..., 3] == 0] = 0
    if not np.array_equal(atlas[: FR * OLD_ROWS], old[: FR * OLD_ROWS]):
        raise SystemExit('змінились ряди 0–4 атласа бійців')
    Image.fromarray(atlas, 'RGBA').save(UNITS, optimize=True)

    oldf = np.asarray(Image.open(FACES).convert('RGB'))
    faces = np.zeros((por.CELL * (OLD_FACE_ROWS + len(TYPES)), por.CELL * 4, 3), np.uint8)
    faces[: por.CELL * OLD_FACE_ROWS] = oldf[: por.CELL * OLD_FACE_ROWS]
    sheets = [(k, SRC / f'{k}-bust.jpg', 4, [k] * 4) for k in TYPES if k not in BOSSES]
    sheets.append(('boss', SRC / 'boss-bust.jpg', 2, list(BOSSES)))
    for name, path, parts, kinds in sheets:
        if not path.exists():
            continue
        for i, (cell, info) in enumerate(busts(path, parts)):
            kind = kinds[i]
            col = 0 if kind in BOSSES else i
            r = FACE_ROW[kind]
            faces[r * por.CELL : (r + 1) * por.CELL, col * por.CELL : (col + 1) * por.CELL] = cell
            report['faces'][f'{kind}-{col}'] = info
    if not np.array_equal(faces[: por.CELL * OLD_FACE_ROWS], oldf[: por.CELL * OLD_FACE_ROWS]):
        raise SystemExit('змінились ряди 0–3 бюстів ворогів')
    Image.fromarray(faces, 'RGB').save(FACES, optimize=True)

    if (SRC / 'objects.jpg').exists():
        report['objects'] = objects()
    # запис — рядком на ключ (багаторядковий звіт роздував би диф)
    lines = []
    for sec, val in report.items():
        if isinstance(val, dict):
            inner = ',\n'.join(f'  "{k}": ' + json.dumps(v, ensure_ascii=False) for k, v in val.items())
            lines.append(f' "{sec}": {{\n{inner}\n }}')
        else:
            lines.append(f' "{sec}": ' + json.dumps(val))
    REPORT.write_text('{\n' + ',\n'.join(lines) + '\n}\n')
    print(json.dumps({k: v and {'muzzle': v['muzzle'], 'walkIoU': v['walkIoU'], 'aim': v.get('aim') and {a: v['aim'][a]['muzzle'] for a in ('up', 'down')}} for k, v in report['units'].items()}, ensure_ascii=False))


if __name__ == '__main__':
    main()
