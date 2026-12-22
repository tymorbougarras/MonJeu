"""A sheet of every plant, to look at: nature_sheet.py OUT [season] [names…]."""

import sys

import numpy as np
from PIL import Image

from nature_flora import FLORA
from nature_kit import CELL_H, CELL_W, Plant, look

GROUND = {"summer": (106, 112, 84), "bare": (128, 128, 118), "autumn": (118, 108, 80), "dry": (176, 150, 96), "spring": (110, 122, 84), "late": (118, 108, 84)}


def draw(name, age, v):
    f, giant, _, _ = FLORA[name]
    p = Plant(sum(map(ord, name)) * 31 + age * 7 + v)
    f(p, age, v)
    return p.pixels(small=not giant)


def picture(name, age, v, season):
    return Image.fromarray(look(*draw(name, age, v), season))


if __name__ == "__main__":
    out, season = sys.argv[1], (sys.argv[2:] or ["summer"])[0]
    names = sys.argv[3:] or list(FLORA)
    cells = 7
    per = 4 if len(names) > 12 else 2
    rows = -(-len(names) // per)
    z = 4 if len(names) > 12 else 8
    im = Image.new("RGB", (per * cells * CELL_W, rows * CELL_H), GROUND[season])
    for i, n in enumerate(names):
        _, _, ages, grown = FLORA[n]
        shown = [(a, v) for a in ages for v in range(grown if a == 2 else 1)][:cells]
        for j, (a, v) in enumerate(shown):
            q = picture(n, a, v, season)
            im.paste(q, (((i % per) * cells + j) * CELL_W, (i // per) * CELL_H), q)
    im.resize((im.width * z, im.height * z), 0).save(out)
