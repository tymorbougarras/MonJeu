"""Build resources/atlases/train-atlas.png: SovNation's trains.

Each vehicle (train_models.py) is photographed from above under the map's sun
(up-left) for HEADINGS directions and at three sizes, as the ships are
(unit_atlas.py): the light never turns with the train.

Atlas layout: three blocks side by side (BLOCKS), each with a column a vehicle
and a row a heading, pointing right first, then clockwise. A cell is SPAN tiles
wide. TrainPass.ts holds the same numbers (TrainAtlas.test.ts compares).

Channels: R = material (0 = nothing, else MATERIALS index + 1, times 8),
G = light on it (128 = flat ground).

Run: python3 scripts/sovnation/train_atlas.py
"""

import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from train_models import INK, MATERIALS, MODELS, Car  # noqa: E402
from unit_atlas import FINE, SHADES, boxes, grid, light  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "resources/atlases/train-atlas.png"

HEADINGS = 32
#: Tiles across a cell: twelve pixels a tile, then six, then three.
SPAN = 4
LODS = (48, 24, 12)


def photograph(model, side: int, heading: float) -> np.ndarray:
    """One cell: material and light."""
    u, v = grid(side, heading)
    m = Car(u * SPAN / 2, v * SPAN / 2, thin=SPAN / side)
    model(m)
    solid = m.material >= 0
    lit = light(m.height * 2 / SPAN, side)
    votes = np.stack(
        [boxes((m.material == i) * weight, side) for i, (_, weight) in enumerate(MATERIALS)]
    )
    best = votes.argmax(0)
    here = boxes(solid * 1.0, side) >= FINE * FINE * 0.46
    chosen = m.material == np.repeat(np.repeat(best, FINE, 0), FINE, 1)
    mean = boxes(lit * chosen, side) / np.maximum(boxes(chosen * 1.0, side), 1)
    shade = np.round(mean * (SHADES - 1)) / (SHADES - 1)
    out = np.zeros((side, side, 3), np.uint8)
    out[..., 0] = np.where(here, (best + 1) * 8, 0)
    out[..., 1] = np.where(here, np.round(shade * 255), 0)
    near = np.zeros_like(here)
    near[1:] |= here[:-1]
    near[:-1] |= here[1:]
    near[:, 1:] |= here[:, :-1]
    near[:, :-1] |= here[:, 1:]
    out[near & ~here] = (INK * 8, 128, 0)
    return out


def _cell(job):
    i, k, side = job
    return job, photograph(MODELS[i][1], side, k * 2 * np.pi / HEADINGS)


def main() -> None:
    n = len(MODELS)
    sheet = np.zeros((HEADINGS * LODS[0], n * sum(LODS), 3), np.uint8)
    jobs = [(i, k, side) for side in LODS for i in range(n) for k in range(HEADINGS)]
    with ProcessPoolExecutor() as pool:
        for (i, k, side), cell in pool.map(_cell, jobs, chunksize=16):
            x = n * sum(LODS[: LODS.index(side)]) + i * side
            sheet[k * side : (k + 1) * side, x : x + side] = cell
    Image.fromarray(sheet).save(OUT, optimize=True)
    print("wrote", OUT, sheet.shape)


if __name__ == "__main__":
    main()
