"""Build resources/atlases/unit-atlas.png: SovNation's ships, planes, missiles
and trains.

Each unit is modelled from above in little heights and materials (unit_models.py),
then photographed under one sun (up-left) for HEADINGS directions and at three
sizes, so that every sprite is real pixel art at every angle: the light never
turns with the ship, masts and wings throw shadows on the deck, and nothing is
rotated or shrunk at run time.

Atlas layout: four blocks, large, medium, small and medals (BLOCKS), each with
one column per unit and one row per heading, pointing right first, then
clockwise. UnitPass.ts holds the same numbers (UnitAtlas.test.ts compares).

Channels: R = material (0 = nothing, else MATERIALS index + 1, times 16),
G = light on it (128 = flat ground). unit.frag.glsl gives the materials their
colours: the owner's two, steel, glass, fire.

The HUD's copies (resources/sprites/*.png) are written too, in the grey bands
SpriteLoader.ts recolours.

Run: python3 scripts/sovnation/unit_atlas.py [--preview out.png]
"""

import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from unit_models import INK, MATERIALS, MODELS, Model  # noqa: E402

NAMES = [name for name, _ in MATERIALS]

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "resources/atlases/unit-atlas.png"

HEADINGS = 32
# Cell side of each block, atlas pixels; the last one holds the badges.
LODS = (64, 32, 16)
BADGE = 28
# Samples across one atlas pixel.
FINE = 6
UNITS = len(MODELS)
# Cell side and top-left corner of each block, atlas pixels.
BLOCKS = (
    (64, 0, 0),
    (32, UNITS * 64, 0),
    (16, UNITS * 96, 0),
    (BADGE, UNITS * 64, HEADINGS * 32),
)

# Where the light comes from: left, up (y goes down), above.
SUN = np.array([-0.5, -0.62, 0.62])
SUN = SUN / np.linalg.norm(SUN)
SHADES = 7


def grid(side: int, heading: float) -> tuple[np.ndarray, np.ndarray]:
    """Each fine sample's place on the unit: forward and to starboard, -1..1."""
    n = side * FINE
    at = (np.arange(n) + 0.5) / n * 2 - 1
    x, y = np.meshgrid(at, at)
    c, s = np.cos(heading), np.sin(heading)
    return x * c + y * s, -x * s + y * c


def light(height: np.ndarray, side: int) -> np.ndarray:
    """0..1 light on every sample, 0.5 on flat ground, cast shadows included."""
    n = side * FINE
    step = 2 / n
    dy, dx = np.gradient(height, step)
    # Edges are cliffs: soften them so that they catch the light, not blind.
    dx, dy = np.clip(dx, -1.6, 1.6), np.clip(dy, -1.6, 1.6)
    norm = np.sqrt(dx * dx + dy * dy + 1)
    facing = (-dx * SUN[0] - dy * SUN[1] + SUN[2]) / norm
    lit = 0.5 + (facing - SUN[2]) * 0.62
    # Anything tall between a sample and the sun puts it in the shade.
    shade = np.zeros_like(height, dtype=bool)
    flat = np.hypot(SUN[0], SUN[1])
    reach = max(2, int(0.34 / step))
    for i in range(1, 13):
        d = max(1, round(reach * i / 12))
        ox, oy = round(d * SUN[0] / flat), round(d * SUN[1] / flat)
        toward = np.roll(np.roll(height, -oy, 0), -ox, 1)
        shade |= toward > height + d * step * SUN[2] / flat + 0.012
    return np.clip(np.where(shade, lit - 0.24, lit), 0, 1)


def boxes(a: np.ndarray, side: int) -> np.ndarray:
    return a.reshape(side, FINE, side, FINE).sum((1, 3))


def photograph(model, side: int, heading: float) -> np.ndarray:
    """One cell, RGBA."""
    u, v = grid(side, heading)
    # What is drawn no wider than this many -1..1 units would be lost.
    m = Model(u, v, thin=2 / side)
    model(m)
    solid = m.material >= 0
    lit = light(m.height, side)
    # An atlas pixel wears the material most of its samples wear; small bright
    # things count for more than the deck they stand on.
    votes = np.stack(
        [boxes((m.material == i) * weight, side) for i, (_, weight) in enumerate(MATERIALS)]
    )
    best = votes.argmax(0)
    count = boxes(solid * 1.0, side)
    here = count >= FINE * FINE * 0.46
    chosen = m.material == np.repeat(np.repeat(best, FINE, 0), FINE, 1)
    mean = boxes(lit * chosen, side) / np.maximum(boxes(chosen * 1.0, side), 1)
    shade = np.round(mean * (SHADES - 1)) / (SHADES - 1)

    out = np.zeros((side, side, 4), np.uint8)
    out[..., 0] = best * 16
    out[..., 1] = np.round(shade * 255)
    out[..., 3] = here * 255
    # One pixel of ink all round, unless the thing is all fire and light.
    near = np.zeros_like(here)
    near[1:] |= here[:-1]
    near[:-1] |= here[1:]
    near[:, 1:] |= here[:, :-1]
    near[:, :-1] |= here[:, 1:]
    ink = near & ~here
    out[ink] = (INK * 16, 128, 0, 255)
    return out


def badge(sign, side: int, heading: float) -> np.ndarray:
    """From afar: a medal in the owner's colours, the unit's sign in cream on it
    and a notch on the rim to say which way it goes."""
    c = (side - 1) / 2
    y, x = np.mgrid[0:side, 0:side]
    r = np.hypot(x - c, y - c)
    out = np.zeros((side, side, 4), np.uint8)

    def paint(mask, name, shade):
        out[mask] = (NAMES.index(name) * 16, shade, 0, 255)

    rim = side / 2 - 1.6
    # The rim catches the sun, up-left; so does the field.
    sunny = (x - c) * SUN[0] + (y - c) * SUN[1] > rim * 0.42
    paint(r <= rim, "ink", 128)
    paint(r <= rim - 0.9, "side", 128)
    paint((r <= rim - 0.9) & sunny, "side", 200)
    paint(r <= rim - 2.4, "main", 118)
    paint((r <= rim - 2.4) & sunny, "main", 160)
    inner = side - 9
    u, v = grid(inner, heading)
    m = Model(u, v, thin=2 / inner)
    sign(m)
    full = boxes((m.material >= 0) * 1.0, inner) >= FINE * FINE * 0.5
    dark = boxes((m.material == INK) * 1.0, inner) >= FINE * FINE * 0.45
    o = (side - inner) // 2
    shape = np.zeros((side, side), bool)
    shape[o : o + inner, o : o + inner] = full
    holes = np.zeros_like(shape)
    holes[o : o + inner, o : o + inner] = dark
    edge = np.zeros_like(shape)
    for axis, way in ((0, 1), (0, -1), (1, 1), (1, -1)):
        edge |= np.roll(shape, way, axis)
    paint(edge & ~shape & (r <= rim - 0.9), "ink", 128)
    paint(shape & ~holes, "cream", 150)
    paint(shape & holes, "ink", 128)
    # The notch.
    along = (x - c) * np.cos(heading) + (y - c) * np.sin(heading)
    across = np.abs(-(x - c) * np.sin(heading) + (y - c) * np.cos(heading))
    tip = rim + 1.4
    paint((along > tip - 3.2) & (along < tip) & (across < (tip + 0.4 - along) * 0.8), "cream", 170)
    return out


def column(job: tuple[int, int]) -> np.ndarray:
    """One unit at one size, every heading, top to bottom."""
    unit, block = job
    name, model, far = MODELS[unit]
    turn = 2 * np.pi / HEADINGS
    if block < len(LODS):
        cells = [photograph(model, LODS[block], h * turn) for h in range(HEADINGS)]
    elif far:
        cells = [badge(far, BADGE, h * turn) for h in range(HEADINGS)]
    else:
        # No medal: the small sprite stands in for it.
        cells = [np.zeros((BADGE, BADGE, 4), np.uint8) for _ in range(HEADINGS)]
        o = (BADGE - LODS[2]) // 2
        for h, cell in enumerate(cells):
            cell[o : o + LODS[2], o : o + LODS[2]] = photograph(model, LODS[2], h * turn)
    return np.concatenate(cells, 0)


def build() -> np.ndarray:
    jobs = [(u, b) for b in range(len(BLOCKS)) for u in range(UNITS)]
    with ProcessPoolExecutor(4) as pool:
        columns = list(pool.map(column, jobs))
    wide = max(x + side * UNITS for side, x, _ in BLOCKS)
    tall = max(y + side * HEADINGS for side, _, y in BLOCKS)
    out = np.zeros((tall, wide, 3), np.uint8)
    for (unit, block), c in zip(jobs, columns, strict=True):
        side, x, y = BLOCKS[block]
        cell = out[y : y + c.shape[0], x + unit * side : x + (unit + 1) * side]
        here = c[..., 3] > 0
        cell[here, 0] = c[here, 0] + 16
        cell[here, 1] = c[here, 1]
    return out


# ------------------------------------------------------- the HUD's copies

HUD = {
    "transport": "transportship",
    "trade": "tradeship",
    "warship": "warship",
    "carrier": "aircraftcarrier",
    "submarine": "submarine",
    "cargo": "cargoplane",
    "fighter": "fighterjet",
    "airlift": "transportplane",
    "bomber": "bomber",
    "army": "army",
}
BANDS = {"ink": 30, "side": 70, "deck": 70, "glass": 30, "main": 180, "steel": 130}


def hud_copy(model) -> Image.Image:
    cell = photograph(model, 40, 0)
    out = np.zeros_like(cell)
    for i, (name, _) in enumerate(MATERIALS):
        here = (cell[..., 0] == i * 16) & (cell[..., 3] > 0)
        out[here] = (*[BANDS.get(name, 230)] * 3, 255)
    img = Image.fromarray(out)
    return img.crop(img.getbbox())


# ------------------------------------------------------------- a contact sheet

PREVIEW = {
    "ink": None,
    "side": (120, 44, 52),
    "main": (205, 104, 92),
    "steel": (168, 172, 180),
    "deck": (86, 90, 102),
    "cream": (244, 232, 206),
    "glass": (58, 84, 122),
    "hot": (255, 190, 80),
    "lamp": (255, 240, 170),
    "flame": (255, 150, 50),
    "prop": (200, 205, 215),
    "wood": (182, 132, 84),
    "spark": (122, 210, 255),
}


def colour(cell: np.ndarray, back=(58, 104, 142)) -> np.ndarray:
    """The shader's colours, close enough to judge the shapes."""
    out = np.empty((*cell.shape[:2], 3), np.float32)
    out[:] = back
    for i, (name, _) in enumerate(MATERIALS):
        here = (cell[..., 0] == i * 16) & (cell[..., 3] > 0)
        base = PREVIEW[name] or tuple(c * 0.3 for c in PREVIEW["side"])
        k = cell[..., 1][here][:, None] / 255.0
        c = np.array(base, np.float32)[None]
        dark = c * (np.array([[0.42, 0.38, 0.55]]) + k * np.array([[1.16, 1.24, 0.9]]))
        out[here] = np.where(k <= 0.5, dark, c + (255 - c) * (k - 0.5) * 1.1)
    return out.clip(0, 255).astype(np.uint8)


def preview(path: str) -> None:
    rows = []
    for name, model, far in MODELS:
        row = [colour(photograph(model, 64, h * np.pi / 4 + 0.0)) for h in (0, 1, 2, 5, 7)]
        big = [np.kron(c, np.ones((3, 3, 1), np.uint8)) for c in row]
        small = np.zeros((192, 0, 3), np.uint8)
        for side in (32, 16):
            c = np.kron(colour(photograph(model, side, 0.4)), np.ones((3, 3, 1), np.uint8))
            pad = np.empty((192, c.shape[1], 3), np.uint8)
            pad[:] = (58, 104, 142)
            pad[: c.shape[0]] = c
            small = np.concatenate([small, pad], 1)
        c = badge(far, BADGE, 0.8) if far else np.zeros((BADGE, BADGE, 4), np.uint8)
        c = np.kron(colour(c), np.ones((3, 3, 1), np.uint8))
        pad = np.empty((192, 84, 3), np.uint8)
        pad[:] = (58, 104, 142)
        pad[:84] = c
        rows.append(np.concatenate([*big, small, pad], 1))
    half = (len(rows) + 1) // 2
    while len(rows) < half * 2:
        rows.append(np.zeros_like(rows[0]))
    Image.fromarray(
        np.concatenate([np.concatenate(rows[:half], 0), np.concatenate(rows[half:], 0)], 1)
    ).save(path)


def main() -> None:
    if "--preview" in sys.argv:
        preview(sys.argv[sys.argv.index("--preview") + 1])
        return
    atlas = build()
    Image.fromarray(atlas).save(OUT, optimize=True)
    print("wrote", OUT, atlas.shape[1], "x", atlas.shape[0])
    for name, model, _ in MODELS:
        if name in HUD:
            hud_copy(model).save(ROOT / f"resources/sprites/{HUD[name]}.png", optimize=True)


if __name__ == "__main__":
    main()
