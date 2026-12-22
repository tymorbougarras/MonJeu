"""Build resources/atlases/place-atlas.png and place-atlas.json: everything that
stands on the land of SovNation's map, from a bush to a skyscraper.

The models live in place_town.py, place_world.py, place_tunisia.py,
place_works.py, place_wild.py, place_wonders.py and place_influence.py, on the
tools of place_kit.py. Six atlas pixels make one tile of the map.

Channels: R = material (its number in place_kit.MATERIALS, times 4), G = light
on it. place.frag.glsl gives the materials their colours.

The JSON lists the materials and, for each picture: x, y, w, h in the atlas,
the foot (the middle of the plot's south edge, from the picture's top left
corner), the plot's size, how far it rises, and how many frames stand side by
side.

Run: python3 scripts/sovnation/place_atlas.py
"""

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from place_influence import INFLUENCE  # noqa: E402
from place_kit import MATERIALS  # noqa: E402
from place_town import TOWN  # noqa: E402
from place_tunisia import TUNISIA  # noqa: E402
from place_wild import WILD  # noqa: E402
from place_wonders import WONDERS  # noqa: E402
from place_works import WORKS  # noqa: E402
from place_world import NATIONS  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "resources/atlases"
WIDE = 1024


def frames(model, count: int):
    """All its pictures, on one common canvas."""
    plots = [model(f) for f in range(count)]
    shots = [p.picture() for p in plots]
    left = max(foot[0] for _, _, foot in shots)
    up = max(foot[1] for _, _, foot in shots)
    right = max(m.shape[1] - foot[0] for m, _, foot in shots)
    down = max(m.shape[0] - foot[1] for m, _, foot in shots)
    w, h = int(np.ceil(left + right)), int(np.ceil(up + down))
    out = []
    for m, lit, foot in shots:
        cell = np.zeros((h, w, 3), np.uint8)
        x, y = int(round(left - foot[0])), int(round(up - foot[1]))
        there = cell[y : y + m.shape[0], x : x + m.shape[1]]
        there[..., 0] = m * 4
        there[..., 1] = np.round(lit * 255) * (m > 0)
        out.append(cell)
    p = plots[0]
    return np.concatenate(out, 1), w, h, (left, up), (p.w, p.d)


def main() -> None:
    pics = []
    for name, model, count in [*TOWN, *NATIONS, *WORKS, *WILD, *TUNISIA, *WONDERS, *INFLUENCE]:
        cells, w, h, foot, plot = frames(model, count)
        pics.append((name, cells, w, h, foot, plot, count))
    # Shelves, the tallest first.
    order = sorted(range(len(pics)), key=lambda i: (-pics[i][3], -pics[i][1].shape[1]))
    x = y = shelf = 0
    at = {}
    for i in order:
        cells = pics[i][1]
        if x + cells.shape[1] + 1 > WIDE:
            x, y, shelf = 0, y + shelf + 1, 0
        at[i] = (x, y)
        x += cells.shape[1] + 1
        shelf = max(shelf, cells.shape[0])
    tall = y + shelf
    atlas = np.zeros((tall, WIDE, 3), np.uint8)
    meta = []
    for i, (name, cells, w, h, foot, plot, count) in enumerate(pics):
        x, y = at[i]
        atlas[y : y + h, x : x + cells.shape[1]] = cells
        meta.append(
            {
                "name": name,
                "at": [x, y, w, h],
                "foot": [float(foot[0]), float(foot[1])],
                "plot": list(plot),
                "rise": int(round(foot[1])) - plot[1],
                "frames": count,
            }
        )
    Image.fromarray(atlas).save(OUT / "place-atlas.png", optimize=True)
    lines = ",\n    ".join(json.dumps(m) for m in meta)
    (OUT / "place-atlas.json").write_text(
        '{\n  "size": [%d, %d],\n  "materials": %s,\n  "pictures": [\n    %s\n  ]\n}\n'
        % (WIDE, tall, json.dumps(list(MATERIALS)), lines)
    )
    print("wrote place-atlas", WIDE, "x", tall, len(meta), "pictures")


if __name__ == "__main__":
    main()
