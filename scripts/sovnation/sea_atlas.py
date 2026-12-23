"""Build resources/atlases/sea-atlas.png and sea-atlas.json: everything that
lives, grows and lies in SovNation's seas, lakes and rivers.

The models live in sea_beds.py (what stays) and sea_life.py (what moves), on the
tools of sea_kit.py. Six atlas pixels make one tile of the map.

Channels: R = material (its number in sea_kit.MATERIALS, times 4), G = light on
it (a rank for oil and silt), B = how far under water. sea.frag.glsl gives the
materials their colours (sea/SeaColors.ts).

The JSON lists the materials and, for each picture: x, y in the atlas, w, h of
one picture, `frames` of its movement side by side, `rate` of them a second,
`turns` headings (0 to the east, then clockwise) one under the other, and the
offset of its shadow.

Run: python3 scripts/sovnation/sea_atlas.py
"""

import json
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sea_beds import BEDS  # noqa: E402
from sea_kit import HEADINGS, MATERIALS  # noqa: E402
from sea_life import LIFE  # noqa: E402

OUT = Path(__file__).resolve().parents[2] / "resources/atlases"
WIDE = 1024


def drawn(i: int):
    """All the pictures of one of them."""
    if i < len(BEDS):
        name, model, count, rate = BEDS[i]
        sheets = [model(f) for f in range(count)]
        cells = np.concatenate([s.cells() for s in sheets], 1)
        return name, cells, sheets[0].w, sheets[0].h, count, rate, 1, (0, 0)
    name, model, count, rate, turns, shadow = LIFE[i - len(BEDS)]
    # A frame is a column of headings.
    cells = np.concatenate([np.concatenate([s.cells() for s in model(f)], 0) for f in range(count)], 1)
    n = HEADINGS if turns else 1
    return name, cells, cells.shape[1] // count, cells.shape[0] // n, count, rate, n, shadow


def main() -> None:
    with Pool() as pool:
        pics = pool.map(drawn, range(len(BEDS) + len(LIFE)), chunksize=2)
    # Columns of headings are tall: shelves, the tallest first.
    order = sorted(range(len(pics)), key=lambda i: (-pics[i][1].shape[0], -pics[i][1].shape[1]))
    shelves, at, tall = [], {}, 0
    for i in order:
        h, w = pics[i][1].shape[:2]
        for shelf in shelves:
            # Into a shelf's free end, or on top of something shorter than it.
            spot = next((s for s in shelf if s[2] >= w and s[3] >= h), None)
            if spot:
                break
        else:
            spot = [0, tall, WIDE, h]
            shelf = [spot]
            shelves.append(shelf)
            tall += h + 1
        x, y, sw, sh = spot
        at[i] = (x, y)
        shelf.remove(spot)
        shelf.append([x + w + 1, y, sw - w - 1, sh])
        shelf.append([x, y + h + 1, w, sh - h - 1])
    atlas = np.zeros((tall, WIDE, 3), np.uint8)
    out = {}
    for i, (name, cells, w, h, count, rate, turns, shadow) in enumerate(pics):
        x, y = at[i]
        atlas[y : y + cells.shape[0], x : x + cells.shape[1]] = cells
        out[name] = {"x": x, "y": y, "w": w, "h": h, "frames": count, "rate": rate, "turns": turns, "shadow": list(shadow)}
    Image.fromarray(atlas).save(OUT / "sea-atlas.png", optimize=True)
    text = json.dumps({"w": WIDE, "h": tall, "materials": MATERIALS, "pictures": out}, indent=2)
    (OUT / "sea-atlas.json").write_text(text + "\n")
    print(f"{len(pics)} pictures, {WIDE}x{tall}")


if __name__ == "__main__":
    main()
