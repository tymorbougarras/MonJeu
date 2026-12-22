"""Build resources/atlases/beast-atlas.png and beast-atlas.json: the animals
that live on the land of SovNation's map (beast_models.py, on the tools of
beast_kit.py). Six atlas pixels make one tile, as in place-atlas.

Channels: R = what the pixel is (its number in beast_kit.SLOTS, times 16), G =
the light on it. The coats give the slots their colours. The pictures of an
animal stand side by side in the order of beast_kit.POSES, those that look
left under those that look right; its young come after it.

Run: python3 scripts/sovnation/beast_atlas.py
"""

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from beast_kit import FRAMES, POSES, SLOTS, S, middle_of, muzzle_of, shot  # noqa: E402
from beast_models import BEASTS  # noqa: E402

OUT = Path(__file__).resolve().parents[2] / "resources/atlases"
WIDE = 1024
ROOM = 40


def strip(beast):
    """All its pictures, cut to the smallest common size: right, then left."""
    shots = {
        (left, i): shot(beast, pose, f, left, ROOM, ROOM, 6)
        for left in (False, True)
        for i, (pose, f) in enumerate((p, f) for p, n in POSES for f in range(n))
    }
    used = np.zeros(next(iter(shots.values()))[0].shape, bool)
    for mat, _ in shots.values():
        # The same room on both sides: turning round moves nothing.
        used |= (mat > 0) | (mat[:, ::-1] > 0)
    rows, cols = np.nonzero(used.any(1))[0], np.nonzero(used.any(0))[0]
    r0, r1, c0, c1 = rows[0], rows[-1] + 1, cols[0], cols[-1] + 1
    w, h = int(c1 - c0), int(r1 - r0)
    out = np.zeros((2 * h, FRAMES * w, 3), np.uint8)
    for (left, i), (mat, lit) in shots.items():
        cell = out[h * left : h * left + h, i * w : i * w + w]
        cell[..., 0] = mat[r0:r1, c0:c1] * 16
        cell[..., 1] = np.round(lit[r0:r1, c0:c1] * 255)
    return out, w, h, int(ROOM - c0), int(ROOM - r0)


def main() -> None:
    strips = []
    for name, (model, coats) in BEASTS.items():
        for young in (False, True):
            beast = model.little() if young else model
            strips.append((name, young, beast, *strip(beast)))
    order = sorted(range(len(strips)), key=lambda i: (-strips[i][5], -strips[i][4]))
    x = y = shelf = 0
    at = {}
    for i in order:
        cells = strips[i][3]
        if x + cells.shape[1] > WIDE:
            x, y, shelf = 0, y + shelf, 0
        at[i] = (x, y)
        x += cells.shape[1]
        shelf = max(shelf, cells.shape[0])
    tall = y + shelf
    atlas = np.zeros((tall, WIDE, 3), np.uint8)
    meta = {}
    for i, (name, young, beast, cells, w, h, fx, fy) in enumerate(strips):
        x, y = at[i]
        atlas[y : y + cells.shape[0], x : x + cells.shape[1]] = cells
        looks = {"at": [x, y, w, h], "foot": [fx, fy], "mouth": muzzle_of(beast), "long": 2 * middle_of(beast) + 1}
        meta.setdefault(name, {"name": name})["young" if young else "grown"] = looks
    coats = []
    for name, (_, list_) in BEASTS.items():
        meta[name]["coats"] = [len(coats), len(list_)]
        for c in list_:
            row = [[0, 0, 0, 0]] * len(SLOTS)
            for letter, rgb in c.items():
                if rgb is not None:
                    row[S[letter]] = [*rgb, 255]
            coats.append(row)
    Image.fromarray(atlas).save(OUT / "beast-atlas.png", optimize=True)
    (OUT / "beast-atlas.json").write_text(
        '{\n  "size": [%d, %d],\n  "slots": %s,\n  "poses": %s,\n  "beasts": [\n    %s\n  ],\n  "coats": [\n    %s\n  ]\n}\n'
        % (
            WIDE,
            tall,
            json.dumps(list(SLOTS)),
            json.dumps([list(p) for p in POSES]),
            ",\n    ".join(json.dumps(m) for m in meta.values()),
            ",\n    ".join(json.dumps(c) for c in coats),
        )
    )
    print("wrote beast-atlas", WIDE, "x", tall, len(meta), "animals", len(coats), "coats")


if __name__ == "__main__":
    main()
