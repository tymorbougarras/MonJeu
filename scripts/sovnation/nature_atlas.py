"""Packs every plant into resources/atlases/nature-atlas.png and .json.

A pixel holds its material in red and its shade in green (nature_kit.py). Under
the plants, the same ones at half and at a quarter of their size, for a map
seen from further away. The palette is the strip at the bottom: a row to each
look of the year, SHADES pixels to a material.
"""

import json
import pathlib

import numpy as np
from PIL import Image

from nature_flora import FLORA
from nature_kit import CELL_H, CELL_W, FOOT, GONE, REACH, LOOKS, NAMES, P, SHADES, SHADOW
from nature_sheet import draw

COLS = 40
OUT = pathlib.Path(__file__).parents[2] / "resources/atlases"


def shrink(mat, shade, by):
    """Each block takes the material it holds most of, if it is not mostly bare."""
    h, w = mat.shape
    m2, s2 = np.zeros((h // by, w // by), np.uint8), np.zeros((h // by, w // by), np.uint8)
    for r in range(h // by):
        for c in range(w // by):
            m = mat[r * by : r * by + by, c * by : c * by + by].ravel()
            s = shade[r * by : r * by + by, c * by : c * by + by].ravel()
            plant = (m > 0) & (m != SHADOW)
            on = plant if plant.sum() * 2.6 >= by * by else (m == SHADOW) if (m == SHADOW).sum() * 2 > by * by else None
            if on is None:
                continue
            best = np.bincount(m[on]).argmax()
            m2[r, c], s2[r, c] = best, round(float(s[on & (m == best)].mean()))
    return m2, s2


def main():
    cells, index = [], {}
    for name, (_, giant, ages, grown) in FLORA.items():
        first = len(cells)
        by_age = {}
        for a in ages:
            n = grown if a == 2 else 1
            by_age[a] = [len(cells) - first, n]
            cells += [draw(name, a, v) for v in range(n)]
        index[name] = {"at": first, "ages": by_age, **({"giant": True} if giant else {})}
    rows = -(-len(cells) // COLS)
    w, h = COLS * CELL_W, rows * CELL_H
    out = np.zeros((h + h // 2, w, 3), np.uint8)
    for i, (mat, shade) in enumerate(cells):
        x, y = i % COLS * CELL_W, i // COLS * CELL_H
        for by, ox, oy in ((1, 0, 0), (2, 0, h), (4, w // 2, h)):
            m, s = shrink(mat, shade, by) if by > 1 else (mat, shade)
            r, c = oy + y // by, ox + x // by
            out[r : r + m.shape[0], c : c + m.shape[1], 0] = m
            out[r : r + m.shape[0], c : c + m.shape[1], 1] = s
    Image.fromarray(out).save(OUT / "nature-atlas.png", optimize=True)

    # Alpha: 0 for what the season takes away.
    pal = np.zeros((len(LOOKS), len(NAMES) * SHADES, 4), np.uint8)
    for m, name in enumerate(NAMES[1:], 1):
        for k, colours in enumerate(P[name]):
            if colours is not GONE:
                pal[k, m * SHADES : (m + 1) * SHADES, :3] = colours
                pal[k, m * SHADES : (m + 1) * SHADES, 3] = 255
    Image.fromarray(pal).save(OUT / "nature-palette.png", optimize=True)
    meta = {"cell": [CELL_W, CELL_H], "foot": FOOT, "reach": REACH, "cols": COLS, "rows": rows, "shades": SHADES,
            "looks": LOOKS, "materials": NAMES, "plants": index}
    (OUT / "nature-atlas.json").write_text(json.dumps(meta, separators=(",", ":")) + "\n")
    print(len(cells), "pictures", out.shape)


if __name__ == "__main__":
    main()
