"""Build resources/atlases/plane-atlas.png: SovNation's planes, level and
leaning into their turns.

The very models of unit_models.py, rolled about their length by the angles of
LEANS before they are photographed (unit_atlas.py) from above, under the same
sun: one wing rises to the light, the other goes down into the shade, and the
tail fin tips over.

Atlas layout: three blocks, large, medium and small (BLOCKS), each with one
column per plane and lean, in the order of PLANES then LEANS, and one row per
heading. PlanePass.ts holds the same numbers (PlaneAtlas.test.ts compares).
Channels: those of the unit atlas.

Run: python3 scripts/sovnation/plane_atlas.py [--preview out.png]
"""

import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import unit_atlas  # noqa: E402
from unit_atlas import HEADINGS, LODS, colour, photograph  # noqa: E402
from unit_models import MODELS, Model  # noqa: E402

OUT = unit_atlas.ROOT / "resources/atlases/plane-atlas.png"
PLANES = ("cargo", "fighter", "bomber", "airlift")
#: Degrees, to starboard when more than 0.
LEANS = (-46, -24, 0, 24, 46)
COLUMNS = len(PLANES) * len(LEANS)
# Cell side and top-left corner of each block, atlas pixels.
BLOCKS = (
    (LODS[0], 0, 0),
    (LODS[1], COLUMNS * LODS[0], 0),
    (LODS[2], COLUMNS * LODS[0], HEADINGS * LODS[1]),
)
#: Nothing on a plane stands higher than that.
TALL = 0.32


def rolled(model, degrees: float):
    """The same model, leaning: what one sees of it from above."""
    if degrees == 0:
        return model
    a = np.radians(abs(degrees))
    side = np.sign(degrees)
    c, s = np.cos(a), np.sin(a)

    def leaning(m: Model) -> None:
        step = 2 / m.u.shape[0]
        free = np.ones(m.u.shape, bool)
        # From the top down: the first thing a glance from above meets.
        for up in np.arange(TALL * s, -step / 2, -step * 1.5):
            v = (m.v - side * up) / c
            t = Model(m.u, v, m.thin)
            model(t)
            here = free & (t.material >= 0) & (t.height * s >= up - step)
            m.height = np.where(here, t.height * c - side * v * s, m.height)
            m.material = np.where(here, t.material, m.material).astype(np.int8)
            free &= ~here
        solid = m.material >= 0
        if solid.any():
            m.height = np.where(solid, m.height - m.height[solid].min() + 0.04, 0)

    return leaning


def models():
    by_name = {name: model for name, model, _ in MODELS}
    return [rolled(by_name[name], lean) for name in PLANES for lean in LEANS]


def column(job: tuple[int, int]) -> np.ndarray:
    plane, side = job
    model = models()[plane]
    turn = 2 * np.pi / HEADINGS
    return np.concatenate([photograph(model, side, h * turn) for h in range(HEADINGS)], 0)


def build() -> np.ndarray:
    jobs = [(p, b) for b in BLOCKS for p in range(COLUMNS)]
    with ProcessPoolExecutor(4) as pool:
        columns = list(pool.map(column, [(p, b[0]) for p, b in jobs]))
    wide = max(x + side * COLUMNS for side, x, _ in BLOCKS)
    tall = max(y + side * HEADINGS for side, _, y in BLOCKS)
    out = np.zeros((tall, wide, 3), np.uint8)
    for (plane, (side, x, y)), c in zip(jobs, columns, strict=True):
        cell = out[y : y + c.shape[0], x + plane * side : x + (plane + 1) * side]
        here = c[..., 3] > 0
        cell[here, 0] = c[here, 0] + 16
        cell[here, 1] = c[here, 1]
    return out


def preview(path: str) -> None:
    rows = []
    for i, model in enumerate(models()):
        row = [colour(photograph(model, 64, h * np.pi / 4)) for h in (0, 1, 3, 6)]
        row.append(np.pad(colour(photograph(model, 32, 0.4)), ((0, 32), (0, 0), (0, 0))))
        rows.append(np.concatenate(row, 1))
    n = len(LEANS)
    cols = [np.concatenate(rows[i : i + n], 0) for i in range(0, len(rows), n)]
    sheet = np.concatenate(cols, 1)
    Image.fromarray(np.kron(sheet, np.ones((2, 2, 1), np.uint8))).save(path)


def main() -> None:
    if "--preview" in sys.argv:
        preview(sys.argv[sys.argv.index("--preview") + 1])
        return
    atlas = build()
    Image.fromarray(atlas).save(OUT, optimize=True)
    print("wrote", OUT, atlas.shape[1], "x", atlas.shape[0])


if __name__ == "__main__":
    main()
