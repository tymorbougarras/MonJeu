"""Tools to model what lives in SovNation's seas, pixel by pixel (sea_atlas.py).

Six pixels make one tile, as for the buildings (place_kit.py), and the sun is
the same: up-left. But here everything is seen through water, straight from
above, so nothing has the dark outline of what stands on the land.

What swims is modelled along its own axis and drawn again for each of sixteen
headings: every one is lit for itself and nothing is ever turned or resampled
by the game.
"""

import math

import numpy as np

# Atlas materials: the game gives them their colours (sea/SeaColors.ts). Those
# with a star change with the part of the world.
MATERIALS = (
    "nothing",
    "coral1",  # * the five colours of a reef
    "coral2",  # *
    "coral3",  # *
    "coral4",  # *
    "coral5",  # *
    "tip",  # * the living ends of the branches
    "limestone",  # dead reef under the living one
    "sand",
    "sand2",
    "rock",
    "weed",  # posidonia
    "weed2",
    "kelp",
    "kelp2",
    "gulfweed",  # sargassum
    "leaf",  # water lilies
    "leaf2",
    "bloom",  # *
    "foam",
    "silver",  # fish: the flank that flashes, the back
    "back",  # *
    "stripe",  # *
    "tuna",
    "salmon",
    "grey",  # dolphins, sharks, seals
    "slate",  # the great whales
    "black",
    "white",
    "belly",
    "shell",
    "shell2",
    "skin",
    "brown",  # rays, sea lions, otters
    "pale",
    "jelly",  # *
    "jelly2",  # *
    "plume",
    "wing",
    "beak",
    "wood",
    "wood2",
    "rope",
    "net",
    "float1",
    "float2",
    "steel",
    "rust",
    "hull",
    "hole",
    "ice",
    # These carry a rank instead of a light: they spread and go pixel by pixel.
    "oil",
    "silt",
    "fire",
    "soot",
)
RANKED = ("oil", "silt")
M = {name: i for i, name in enumerate(MATERIALS)}

SUN = np.array([-0.5, -0.62, 0.62])
SUN = SUN / np.linalg.norm(SUN)
SHADES = 8
HEADINGS = 16
FINE = 4  # looks at each pixel, each way


def noise(seed):
    """A soft noise of its own for each `seed`, 0..1, one cell a unit."""

    def dice(i, j):
        h = (i.astype(np.int64) * 374761393 + j.astype(np.int64) * 668265263 + seed * 1103515245) & 0xFFFFFFFF
        h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
        return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0

    def at(x, y):
        x, y = np.asarray(x, float), np.asarray(y, float)
        i, j = np.floor(x), np.floor(y)
        u, v = x - i, y - j
        u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
        top = dice(i, j) * (1 - u) + dice(i + 1, j) * u
        low = dice(i, j + 1) * (1 - u) + dice(i + 1, j + 1) * u
        return top * (1 - v) + low * v

    return at


class Sheet:
    """`w` by `h` pixels: what is there, how lit, and how far under water
    (0 at the surface, 1 as good as gone)."""

    def __init__(self, w: int, h: int):
        self.w, self.h = w, h
        self.mat = np.zeros((h, w), np.int16)
        self.lit = np.zeros((h, w), np.float32)
        self.deep = np.zeros((h, w), np.float32)
        self.x, self.y = np.meshgrid(np.arange(w) + 0.5, np.arange(h) + 0.5)

    def dot(self, x, y, material, lit=0.5, deep=0.35):
        i, j = int(math.floor(x)), int(math.floor(y))
        if 0 <= i < self.w and 0 <= j < self.h:
            self.mat[j, i], self.lit[j, i], self.deep[j, i] = M[material], lit, deep

    def fill(self, mask, material, lit=0.5, deep=0.35):
        for to, what in ((self.lit, lit), (self.deep, deep)):
            to[mask] = np.broadcast_to(what, mask.shape)[mask]
        self.mat[mask] = np.broadcast_to(M[material] if isinstance(material, str) else material, mask.shape)[mask]

    def shade(self, x, y, deep=0.45):
        """The sea floor in the shade of something, if nothing stands there."""
        i, j = int(math.floor(x)), int(math.floor(y))
        if 0 <= i < self.w and 0 <= j < self.h and self.mat[j, i] in (0, M["sand"], M["sand2"], M["limestone"]):
            self.dot(x, y, "hole", 0.5, max(deep, 0.62))

    def lump(self, mask, height, material, deep=0.35, soft=0.62, base=0.5):
        """A solid seen from above, lit by the slope of `height` (pixels)."""
        gy, gx = np.gradient(np.where(mask, height, height[mask].min() - 1 if mask.any() else 0))
        n = np.sqrt(gx * gx + gy * gy + 1)
        lit = base + ((-gx * SUN[0] - gy * SUN[1] + SUN[2]) / n - SUN[2]) * soft
        self.fill(mask, material, np.clip(lit, 0.04, 1), deep)
        return lit

    def cells(self):
        lit = np.round(np.clip(self.lit, 0, 1) * (SHADES - 1)) / (SHADES - 1)
        ranked = np.isin(self.mat, [M[n] for n in RANKED])
        lit = np.where(ranked, self.lit, lit)
        out = np.zeros((self.h, self.w, 3), np.uint8)
        out[..., 0] = self.mat * 4
        out[..., 1] = np.round(np.clip(lit, 0, 1) * 255) * (self.mat > 0)
        out[..., 2] = np.round(np.clip(self.deep, 0, 1) * 255) * (self.mat > 0)
        return out


class Body:
    """What a swimmer is made of: parts laid over one another, each given by
    where it is and how high, in pixels along its axis (`u`, forward) and across
    it (`v`, to its right)."""

    def __init__(self):
        self.parts = []

    def part(self, inside, height, material, deep=None, keep=0.5):
        """`keep`: how much of a pixel it must fill to be drawn; less for thin
        fins that would vanish."""
        self.parts.append((inside, height, material, deep, keep))
        return self

    def oval(self, u, v, a, b, high, material, deep=None, keep=0.5, turn=0.0, power=2.0):
        c, s = math.cos(turn), math.sin(turn)

        def far(x, y):
            dx, dy = x - u, y - v
            return (np.abs((dx * c + dy * s) / a) ** power + np.abs((-dx * s + dy * c) / b) ** power) ** (1 / power)

        return self.part(
            lambda x, y: far(x, y) <= 1,
            lambda x, y: high * np.sqrt(np.clip(1 - far(x, y) ** 2, 0, None)),
            material,
            deep,
            keep,
        )

    def wedge(self, points, high, material, deep=None, keep=0.34):
        """A flat fin: a polygon."""
        pts = [np.array(p, float) for p in points]

        def inside(x, y):
            hit = np.zeros(x.shape, bool)
            for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
                cross = (y0 > y) != (y1 > y)
                with np.errstate(divide="ignore", invalid="ignore"):
                    hit ^= cross & (x < (x1 - x0) * (y - y0) / (y1 - y0 + 1e-9) + x0)
            return hit

        return self.part(inside, lambda x, y: np.full(x.shape, float(high)), material, deep, keep)


def bent(body: Body, wave) -> Body:
    """The same, its axis bent sideways by `wave(u)` pixels."""
    out = Body()
    for inside, height, material, deep, keep in body.parts:
        out.parts.append(
            (
                lambda x, y, f=inside: f(x, y - wave(x)),
                lambda x, y, f=height: f(x, y - wave(x)),
                material,
                deep,
                keep,
            )
        )
    return out


def turned(body: Body, side: int, deep=0.35, soft=0.75, big=1.0, base=0.52, headings=HEADINGS):
    """Its pictures in a square of `side` pixels, one for each heading: 0 to the
    east, then clockwise. `big`: how large, for a body modelled at another size."""
    out = []
    for k in range(headings):
        a = k / headings * 2 * math.pi
        c, s = math.cos(a), math.sin(a)
        n = side * FINE
        grid = (np.arange(n) + 0.5) / FINE - side / 2
        px, py = np.meshgrid(grid, grid)
        u, v = (px * c + py * s) / big, (-px * s + py * c) / big
        sheet = Sheet(side, side)
        high = np.zeros((side, side))
        for inside, height, material, below, keep in body.parts:
            mask = inside(u, v)
            z = np.where(mask, height(u, v), 0.0)
            share = mask.reshape(side, FINE, side, FINE).mean((1, 3))
            tall = z.reshape(side, FINE, side, FINE).sum((1, 3)) / np.maximum(1, mask.reshape(side, FINE, side, FINE).sum((1, 3)))
            there = share >= keep
            sheet.mat[there] = M[material]
            sheet.deep[there] = deep if below is None else below
            high = np.where(there, tall, high)
        solid = sheet.mat > 0
        gy, gx = np.gradient(np.where(solid, high * big, -0.4))
        slope = np.sqrt(gx * gx + gy * gy + 1)
        lit = base + ((-gx * SUN[0] - gy * SUN[1] + SUN[2]) / slope - SUN[2]) * soft
        sheet.lit = np.where(solid, np.clip(lit, 0.06, 1), 0).astype(np.float32)
        out.append(sheet)
    return out
