"""The known places of the Earth: resources/atlases/nature-sights.png, .json.

Each is a small piece of land, a height and a material to every pixel, seen
and lit like the rest of the map (nature_kit.py): from the south and above,
the light from up-left. They are few, smaller than a wonder, and stand where
they are in the world. The Grand Canyon and the Geiranger fjord follow the
river and the water that the map has there.

`nature_sights.py [sheet OUT [names…]]`: only a picture to look at.
"""

import json
import pathlib
import sys

import numpy as np
from PIL import Image

from nature_kit import LOOKS, MAT, SHADES, SHADOW, look

ROOT = pathlib.Path(__file__).parents[2]
MAP_W, MAP_H = 4120, 2060
PX = 6
FINE = 3  # samples of the ground to a pixel, from north to south
LIGHT = np.array([-0.66, -0.12, 0.74])
SIGHTS: dict[str, tuple] = {}


def sight(name, x, y, wide, deep, rise=0):
    """`x` `y`: its middle on world4000; tiles. `rise`: pixels over its plot."""

    def add(f):
        SIGHTS[name] = (f, x, y, wide, deep, rise)
        return f

    return add


class Ground:
    def __init__(self, name, x, y, wide, deep, rise):
        self.rng = np.random.default_rng(sum(map(ord, name)) * 101 + 7)
        self.w, self.h, self.rise = wide * PX, deep * PX, rise
        self.left, self.top = round(x - wide / 2), round(y - deep / 2)
        rows = (np.arange(self.h * FINE) + 0.5) / FINE
        self.x, self.y = np.meshgrid(np.arange(self.w) + 0.5, rows)
        # From the middle, -1..1.
        self.u = self.x / self.w * 2 - 1
        self.v = self.y / self.h * 2 - 1
        self.z = np.zeros_like(self.x)
        self.lit = np.zeros_like(self.x)
        self.mat = np.zeros(self.x.shape, np.uint8)
        self.tilt = 0.8  # pixels up the picture to one of height
        self.over = []  # drawn last: (column, row, material, shade 0..1)

    def noise(self, sx, sy=None):
        """-1..1, smooth over so many pixels."""
        sy = sy or sx
        n = self.rng.random((int(self.h / sy) + 3, int(self.w / sx) + 3))
        gx, gy = self.x / sx, self.y / sy
        i, j = gx.astype(int), gy.astype(int)
        a, b = gx - i, gy - j
        a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
        top = n[j, i] * (1 - a) + n[j, i + 1] * a
        low = n[j + 1, i] * (1 - a) + n[j + 1, i + 1] * a
        return (top * (1 - b) + low * b) * 2 - 1

    def grain(self):
        """-1..1, each pixel its own."""
        n = self.rng.random((self.h, self.w)) * 2 - 1
        return np.repeat(n, FINE, 0)

    def disc(self, cx=0, cy=0, rx=0.94, ry=0.94, rough=0.1, over=9):
        """How far from there, 1 at the edge, which is not smooth."""
        d = np.hypot((self.u - cx) / rx, (self.v - cy) / ry)
        return d * (1 + rough * self.noise(over)) + 0.02 * self.grain()

    def around(self, cx, cy):
        return np.arctan2((self.v - cy) * self.h, (self.u - cx) * self.w)

    def paint(self, where, name, lit=0.0):
        self.mat[where] = MAT[name]
        self.lit = np.where(where, lit, self.lit)

    def raise_to(self, z):
        """Where it is higher than what is there."""
        up = z > self.z
        self.z = np.maximum(self.z, z)
        return up

    def peak(self, cx, cy, h, slopes, wild=0.0, rough=None):
        """A mountain of flat sides: (way it faces in degrees, 0 east, 90
        south; how far it goes, pixels)."""
        dx, dy = self.x - (cx + 1) / 2 * self.w, self.y - (cy + 1) / 2 * self.h
        out = np.full(self.x.shape, -9.0)
        for way, far in slopes:
            a = np.radians(way)
            out = np.maximum(out, (dx * np.cos(a) + dy * np.sin(a)) / far)
        z = h * (1 - out)
        if wild:
            z += wild * (self.noise(5) * 0.6 + self.noise(2.6) * 0.4) * (rough if rough is not None else 1)
        return z

    def slope(self):
        gy, gx = np.gradient(self.z)
        return gx, gy * FINE

    def pixels(self):
        gx, gy = self.slope()
        n = np.stack([-gx, -gy, np.ones_like(gx)], -1)
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
        lit = 0.02 + 0.84 * (n @ LIGHT) + self.lit
        dark = self.shadows()
        lit = np.where(dark, lit * 0.62 - 0.02, lit)
        tall = self.h + self.rise
        mat = np.zeros((tall, self.w), np.uint8)
        light = np.zeros((tall, self.w))
        done = np.full(self.w, tall)
        ground = np.zeros((tall, self.w), bool)
        for r in range(self.h * FINE - 1, -1, -1):
            top = np.round(self.rise + self.y[r] - self.z[r] * self.tilt - 0.5).astype(int)
            for c in np.nonzero(self.mat[r])[0]:
                t = max(0, top[c])
                if t < done[c]:
                    # Down to where it stands, or to what is before it.
                    foot = int(self.rise + self.y[r, c]) + 1
                    low = min(done[c], foot)
                    mat[t:low, c] = self.mat[r, c]
                    light[t:low, c] = lit[r, c]
                    done[c] = t
            for c in np.nonzero((self.mat[r] == 0) & dark[r])[0]:
                t = int(self.rise + self.y[r, c])
                if t < tall:
                    ground[t, c] = True
        for c, r, name, shade in self.over:
            c, r = int(c + 0.5), int(r + self.rise + 0.5)
            if 0 <= c < self.w and 0 <= r < tall:
                mat[r, c], light[r, c] = MAT[name], shade
        shade = np.clip(np.floor(light * SHADES), 0, SHADES - 1).astype(np.uint8)
        mat[(mat == 0) & ground] = SHADOW
        shade[(mat == 0) | (mat == SHADOW)] = 0
        return mat, shade

    def shadows(self, far=11, steep=0.9):
        out = np.zeros(self.x.shape, bool)
        for t in range(1, far + 1):
            sx, sy = t, int(round(t * 0.45 * FINE))
            z = np.zeros_like(self.z)
            z[sy:, sx:] = self.z[: self.z.shape[0] - sy, : self.w - sx]
            out |= z > self.z + t * steep + 0.4
        return out


_bits = None


def wet(g):
    """The water of the map under it, a value to a sample."""
    global _bits
    if _bits is None:
        raw = (ROOT / "resources/maps/world4000/map.bin").read_bytes()
        _bits = np.frombuffer(raw, np.uint8)[: MAP_W * MAP_H].reshape(MAP_H, MAP_W) >> 7 & 1
    tx = g.left + (g.x / PX).astype(int)
    ty = g.top + (g.y / PX).astype(int)
    return _bits[ty, tx] == 0


def far_from(mask, g, up=1.0, down=1.0):
    """Pixels to the nearest of `mask`; those north of it count `up` times."""
    ys, xs = np.nonzero(mask[:: FINE])
    out = np.full(g.x.shape, 99.0)
    for x, y in zip(xs + 0.5, ys + 0.5):
        dy = g.y - y
        dy = np.where(dy < 0, -dy * up, dy * down)
        out = np.minimum(out, np.hypot(g.x - x, dy))
    return out


# --------------------------------------------------------------- the Americas


@sight("canyon", 643, 632, 17, 10)
def canyon(g):
    g.tilt = 0
    river = wet(g)
    d = far_from(river, g, up=0.62, down=1.15)
    # Side canyons eat into the plateau.
    d += 2.6 * g.noise(7) + 1.5 * g.noise(3.4) - 0.2
    ends = np.maximum(np.abs(g.u), np.abs(g.v) * 0.96) + 0.1 * g.noise(6)
    reach = 15 * np.clip(1.5 - np.abs(ends) ** 3 * 1.55, 0, 1)
    walls = ~river & (d < reach)
    step = np.clip(d / 2.6, 0, 5.99).astype(int)
    for i, name in enumerate(["plum", "strata", "cream", "strata", "ochre", "cream"]):
        g.paint(walls & (step == i), name, [-0.28, -0.12, 0.05, -0.02, 0.02, 0.1][i])
    g.z = np.where(river, 0, np.minimum(step, 5) * 1.5)
    g.z[~walls & ~river] = 9
    g.lit += 0.06 * g.grain() * walls


@sight("yosemite", 571, 617, 7, 6, 8)
def yosemite(g):
    d = g.disc(rough=0.25)
    g.paint(d < 1, "meadow", -0.02)
    g.lit += 0.12 * g.grain()
    # The valley's walls, then the dome, its north-west side cut off.
    for cx, cy, h, a in ((-0.5, -0.35, 10, 200), (0.05, -0.6, 9, 250)):
        z = np.minimum(g.peak(cx, cy, h * 2.2, [(a, 12), (a + 90, 11), (a + 180, 12), (a - 90, 12)], 1.2), h)
        up = g.raise_to(np.where(z > 0, z, 0)) & (z > 0)
        g.paint(up, "granite", 0.02)
    r = np.hypot((g.u - 0.42) / 0.36, (g.v - 0.05) / 0.42)
    z = 17 * np.sqrt(np.clip(1 - r**2.4, 0, 1))
    z[(g.u - 0.42) * 0.9 + (g.v - 0.05) * -0.5 < -0.16] = 0
    up = g.raise_to(z) & (z > 0)
    g.paint(up, "granite", 0.1)
    for r in range(9):
        g.over.append((15 + (r > 4), 8 + r, "fall", 0.6 + 0.3 * (r % 3 == 0)))


@sight("prismatic", 673, 541, 6, 5)
def prismatic(g):
    d = g.disc(rough=0.14, over=7)
    a = g.around(0, 0)
    ray = np.sin(a * 11 + 3 * g.noise(9)) * 0.10 + np.sin(a * 23 + 1) * 0.05
    e = d + ray * np.clip((d - 0.45) * 3, 0, 1.4)
    for upto, name, lit in ((1.0, "rust", 0.0), (0.84, "algae", -0.14), (0.7, "algae", 0.12), (0.6, "spring", 0.1), (0.52, "turq", 0.0), (0.38, "deep", 0.02), (0.2, "deep", -0.16)):
        g.paint(e < upto, name, lit)
    g.lit += 0.05 * g.grain()


@sight("niagara", 1026, 554, 7, 6)
def niagara(g):
    g.tilt = 1
    # A river, wide above its edge, narrow under it; the edge is a horseshoe.
    way = 0.1 * np.sin(g.v * 3)
    above = np.abs(g.u - way) < 0.5 - 0.1 * g.v
    edge = 0.02 - 0.75 * np.clip(1 - ((g.u - way) / 0.46) ** 2, 0, 1) ** 0.6
    high = g.v < edge
    river = above & high
    pool = (np.abs(g.u - way) < 0.52 - 0.25 * np.clip(g.v - 0.1, 0, 1)) & ~high
    bank = (np.abs(g.u - way) < 0.86 + 0.1 * g.noise(5)) & (np.abs(g.v) < 0.98)
    g.paint(bank, "meadow", 0.0)
    g.lit += 0.14 * g.grain() * bank
    g.paint((np.abs(g.u - way) < 0.64) & ~high & bank, "granite", -0.1)
    g.paint(river, "deep", 0.05)
    g.paint(pool, "turq", -0.02)
    g.z = np.where(high & (river | bank), 8 * np.clip((0.9 - np.abs(g.u - way)) * 4, 0, 1), 0)
    foam = pool & (g.v < edge + 0.62) & (g.grain() > g.v * 2.2 - edge * 2 - 0.9)
    g.paint(foam, "fall", 0.1)
    # The curtain, row by row down from its edge.
    lip = [np.nonzero(river[:, c])[0] for c in range(g.w)]
    for c, rows in enumerate(lip):
        if len(rows) == 0:
            continue
        y = g.y[rows[-1], c] - 8
        for k in range(10):
            g.over.append((c, y + k, "fall", 0.55 + 0.38 * ((c * 7 + k * 3) % 5 < 2) - 0.12 * (c % 3 == 0)))


@sight("popocatepetl", 807, 838, 9, 7, 12)
def popocatepetl(g):
    volcano(g, h=22, ry=0.98, crater=0.13, snow=14.5, low="meadow", rock="ash", dark="basalt")
    plume(g, 28, 0, 9)


@sight("angel", 1218, 990, 8, 6, 12)
def angel(g):
    d = g.disc(rough=0.22)
    g.paint(d < 1, "canopy", -0.05)
    g.lit += 0.2 * g.grain() * (d < 1)
    e = np.hypot((g.u + 0.04) / 0.72, (g.v + 0.18) / 0.62) * (1 + 0.24 * g.noise(8) + 0.08 * g.noise(3))
    top = e < 1
    talus = np.clip((1.22 - e) / 0.22, 0, 1) * 4
    g.raise_to(np.where(e < 1.22, talus, 0))
    g.z = np.where(top, 17 + 0.8 * g.noise(5), g.z)
    g.paint(top, "moss", 0.08)
    g.lit += 0.1 * g.grain() * top
    walls(g, top, "strata", "cream", 13)
    drop(g, top, 25, 20)


@sight("iguazu", 1309, 1361, 8, 5, 4)
def iguazu(g):
    d = g.disc(rough=0.2)
    g.paint(d < 1, "canopy", -0.04)
    g.lit += 0.22 * g.grain() * (d < 1)
    edge = -0.05 - 0.4 * np.cos(g.u * 3.4) + 0.12 * np.sign(np.sin(g.u * 11)) + 0.08 * g.noise(4)
    high = (g.v < edge) & (d < 0.98)
    river = high & (g.v > edge - 0.55) & (np.abs(g.u) < 0.8)
    pool = (g.v >= edge) & (g.v < edge + 0.85 - np.abs(g.u) * 0.5) & (np.abs(g.u) < 0.78) & (d < 0.95)
    g.z = np.where(high, 7, 0)
    g.paint(river, "turq", -0.06)
    isle = river & (g.noise(4) > 0.35)
    g.paint(isle, "canopy", 0.05)
    g.paint(pool, "turq", 0.0)
    g.paint(pool & (g.v < edge + 0.5) & (g.grain() > -0.3), "fall", 0.02)
    for c in range(g.w):
        rows = np.nonzero(river[:, c])[0]
        if len(rows) == 0:
            continue
        y = g.y[rows[-1], c] - 7 * g.tilt
        rock = (c * 5 + c // 4) % 7 == 0
        for k in range(8):
            name = "strata" if rock else "fall"
            g.over.append((c, y + k, name, 0.3 if rock else 0.6 + 0.35 * ((c * 3 + k * 2) % 5 < 2)))


@sight("uyuni", 1160, 1296, 12, 8)
def uyuni(g):
    d = g.disc(rough=0.12, over=14)
    salt = d < 0.98 - 0.12 * (g.grain() > 0.2)
    g.paint(salt, "salt", 0.12)
    # Plates of salt, each with its raised edge.
    pts = g.rng.random((46, 2)) * [g.w, g.h]
    near = np.sort(np.stack([np.hypot(g.x - x, g.y - y) for x, y in pts]), 0)
    g.lit += np.where(near[1] - near[0] < 0.9, -0.22, 0.0)
    g.lit += 0.12 * g.noise(16)
    # An island with its cactus.
    r = np.hypot((g.u - 0.3) / 0.13, (g.v - 0.15) / 0.14) * (1 + 0.2 * g.noise(3))
    g.raise_to(np.where(r < 1, 4 * (1 - r), 0))
    g.paint(r < 1, "earth", 0.05)
    for x, y in ((45, 24), (48, 25), (46, 27), (49, 28)):
        for k in range(3):
            g.over.append((x, y - k, "cactus", 0.75 - 0.2 * k * 0))


@sight("paine", 1095, 1657, 7, 6, 14)
def paine(g):
    d = g.disc(rough=0.2)
    g.paint(d < 1, "heath", 0.05)
    g.lit += 0.12 * g.grain() * (d < 1)
    z = g.peak(0, -0.2, 9, [(0, 20), (90, 13), (180, 20), (270, 13), (45, 18), (135, 18)], 1.6)
    up = g.raise_to(np.clip(z, 0, None)) & (z > 0)
    g.paint(up, "granite", -0.05)
    g.paint(up & (g.z > 4 + 2 * g.noise(4)), "snow", 0.0)
    # The three towers.
    for cx, h, r in ((-0.36, 20, 3.2), (-0.02, 24, 3.6), (0.33, 19, 3.2)):
        t = g.peak(cx, -0.3, h, [(0, r * 2.4), (180, r * 2.4), (90, r * 2.6), (270, r * 2.6)], 1.0)
        dx = np.abs(g.x - (cx + 1) / 2 * g.w)
        t[(dx > r) | (np.abs(g.v + 0.3) > 0.22)] = 0
        up = g.raise_to(t) & (t > 6)
        g.paint(up, "granite", 0.14)
    lake = np.hypot((g.u - 0.1) / 0.55, (g.v - 0.66) / 0.2) * (1 + 0.15 * g.noise(5)) < 1
    g.z[lake] = 0
    g.paint(lake, "turq", 0.06)


@sight("moraine", 605, 460, 8, 6, 10)
def moraine(g):
    d = g.disc(rough=0.2)
    g.paint(d < 1, "spruce", -0.02)
    g.lit += 0.3 * g.grain() * (d < 1)
    for cx, cy, h in ((-0.62, -0.1, 13), (-0.34, -0.42, 17), (0.0, -0.52, 19), (0.34, -0.44, 16), (0.64, -0.12, 14)):
        tops(g, cx, cy, h, 9, 11, snow=9, wild=1.4)
    lake = np.hypot((g.u + 0.02) / 0.42, (g.v - 0.34) / 0.34) * (1 + 0.2 * g.noise(6)) < 1
    g.z[lake] = 0
    g.paint(lake, "turq", 0.08)
    g.lit += 0.1 * g.noise(4) * lake


@sight("denali", 211, 322, 9, 7, 14)
def denali(g):
    d = g.disc(rough=0.22)
    g.paint(d < 1, "snow", -0.06)
    for cx, cy, h, r in ((-0.55, 0.2, 9, 13), (0.55, 0.15, 10, 13), (0.3, -0.35, 14, 15), (-0.1, -0.12, 25, 21)):
        tops(g, cx, cy, h, r, r * 1.05, snow=2, wild=1.8, rock="granite")
    # Its glaciers go down between their stripes of stones.
    for x0, bend in ((-0.18, -0.4), (0.24, 0.35)):
        mid = x0 + bend * np.clip(g.v - 0.1, 0, 1)
        off = np.abs(g.u - mid)
        ice = (g.v > 0.2) & (off < 0.12) & (d < 0.97)
        g.z[ice] *= 0.4
        g.paint(ice, "glacier", 0.06)
        g.paint(ice & (off < 0.025), "granite", 0.0)


# ------------------------------------------------------------------- Europe


@sight("geiranger", 2009, 336, 12, 7)
def geiranger(g):
    g.tilt = 0
    sea = wet(g)
    d = far_from(sea, g, up=0.6, down=1.3) + 1.6 * g.noise(6) + 0.9 * g.noise(3)
    ends = np.maximum(np.abs(g.u), np.abs(g.v)) + 0.1 * g.noise(6)
    reach = 12 * np.clip(1.5 - np.abs(ends) ** 3 * 1.55, 0, 1)
    walls_ = ~sea & (d < reach)
    step = np.clip(d / 3, 0, 3.99).astype(int)
    for i, name in enumerate(["granite", "spruce", "granite", "snow"]):
        g.paint(walls_ & (step == i), name, [-0.26, -0.04, 0.0, 0.04][i])
    g.z = np.where(sea, 0, np.minimum(step, 3) * 2.2)
    g.z[~walls_ & ~sea] = 6.6
    g.lit += 0.12 * g.grain() * walls_
    # Falls come down the northern wall.
    for c in (18, 23, 26, 41, 52):
        col = np.nonzero(sea[:, c])[0]
        if len(col) == 0:
            continue
        y = g.y[col[0], c]
        for k in range(1, 12):
            g.over.append((c + (k > 6), y - k, "fall", 0.62 + 0.3 * (k % 3 == 0)))


@sight("iceland", 1705, 304, 8, 5, 8)
def iceland(g):
    d = volcano(g, h=14, ry=0.96, crater=0.17, snow=5.5, low="moss", rock="basalt", dark="basalt", ice="glacier")
    # A tongue of ice to the south.
    tongue = (np.abs(g.u + 0.12 + 0.1 * g.v) < 0.12) & (g.v > 0) & (g.v < 0.8) & (d < 1)
    g.paint(tongue, "glacier", 0.08)


@sight("matterhorn", 2014, 519, 6, 5, 16)
def matterhorn(g):
    d = g.disc(rx=0.86, rough=0.24)
    g.paint(d < 1, "snow", -0.04)
    g.paint((d < 1) & (g.v > 0.45 + 0.2 * g.noise(5)), "meadow", 0.0)
    # Four faces and four ridges, its head leaning over.
    z = g.peak(-0.16, 0.16, 10, [(20, 12), (110, 9), (200, 11), (290, 10)], 1.2)
    up = g.raise_to(np.clip(z, 0, None) * (d < 1)) & (z > 0)
    g.paint(up, "snow", 0.0)
    z = g.peak(0.1, -0.14, 29, [(12, 7.6), (100, 9.4), (192, 10.5), (280, 9)], 0.9)
    up = g.raise_to(np.clip(z, 0, None) * (d < 1)) & (z > 3)
    g.paint(up, "granite", 0.02)
    # Snow holds on its ledges.
    ledge = np.sin(g.z * 0.95 + g.u * 5 + 1.2 * g.noise(5)) + 0.5 * g.grain()
    g.paint(up & (ledge > 0.62), "snow", 0.0)
    g.paint(up & (g.z < 7 + 3 * g.noise(3)), "snow", -0.02)
    g.paint(up & (g.z > 25.5), "snow", 0.05)


@sight("etna", 2095, 615, 8, 6, 8)
def etna(g):
    volcano(g, h=15, ry=0.97, crater=0.12, snow=99, low="maquis", rock="basalt", dark="basalt", p=1.25)
    # The flows of old eruptions, and one that still glows.
    for a0, name in ((2.2, "ash"), (0.7, "ash")):
        flow(g, a0, 0.75, name)
    plume(g, 25, -1, 8)


@sight("puys", 1961, 523, 7, 7, 4)
def puys(g):
    d = g.disc(rx=0.8, rough=0.2)
    g.paint(d < 1, "meadow", 0.02)
    g.lit += 0.08 * g.grain() * (d < 1)
    for cx, cy, r, h in ((-0.1, -0.68, 7, 6), (0.25, -0.38, 6, 5), (-0.2, -0.08, 9, 10), (0.24, 0.24, 7, 6), (-0.1, 0.58, 8, 7)):
        e = np.hypot(g.x - (cx + 1) / 2 * g.w, (g.y - (cy + 1) / 2 * g.h) * 1.15) / r
        e *= 1 + 0.06 * g.noise(3)
        cone = h * np.clip(1 - e, 0, 1) ** 0.9
        # The bowl in its head.
        cone = np.where(e < 0.34, h * 0.6 * (0.6 + e), cone)
        up = g.raise_to(cone) & (e < 1)
        g.paint(up, "meadow", 0.06)
        g.paint(up & (e < 0.2), "earth", -0.1)
        g.paint(up & (e > 0.7) & (g.grain() > -0.1), "oak", 0.0)


# ------------------------------------------------- Africa and the Near East


@sight("chott", 2021, 664, 14, 6)
def chott(g):
    d = g.disc(rough=0.24, over=12)
    e = d + 0.1 * g.noise(5, 2.5)
    g.paint(e < 1, "sand", 0.1)
    g.paint(e < 0.88, "salt", 0.02)
    g.paint((e < 0.82) & (g.noise(9, 3) > 0.1), "pinksalt", 0.08)
    g.lit += 0.16 * g.noise(6, 2) * (e < 0.88)
    pool = np.hypot((g.u + 0.2) / 0.4, (g.v - 0.05) / 0.26) * (1 + 0.5 * g.noise(6, 3)) < 1
    g.paint(pool, "turq", 0.02)
    g.paint(pool & (g.noise(7, 3) > 0.42), "pinksalt", 0.0)
    cracks = np.abs(g.noise(4)) < 0.05
    g.lit -= 0.2 * (cracks & (e < 0.88) & ~pool)


# Its shore, from a map: 20.8 of these to a kilometre, north up. From the tip of
# the northern spit, round by the east.
DJERBA = (
    (442, 34), (507, 73), (537, 110), (579, 135), (623, 185), (661, 187), (683, 195), (688, 238), (694, 246),
    (687, 262), (689, 285), (651, 299), (632, 321), (616, 323), (598, 335), (585, 371), (582, 434), (573, 443),
    (571, 404), (567, 446), (558, 462), (545, 462), (557, 454), (549, 436), (557, 410), (553, 378), (536, 382),
    (524, 399), (512, 439), (501, 440), (480, 462), (450, 470), (439, 483), (431, 552), (411, 537), (404, 511),
    (420, 471), (419, 450), (341, 357), (322, 361), (296, 379), (284, 410), (287, 430), (276, 436), (246, 430),
    (212, 398), (201, 346), (191, 334), (191, 310), (203, 283), (224, 245), (224, 172), (214, 140), (224, 137),
    (217, 122), (212, 102), (217, 84), (290, 66), (299, 62), (339, 68), (382, 87), (410, 102), (446, 109),
    (499, 109), (506, 94), (492, 67), (437, 41),
)


def inside(g, shore):
    """The samples of the ground within that line of pixels."""
    out = np.zeros(g.x.shape, bool)
    for (x0, y0), (x1, y1) in zip(shore, shore[1:] + shore[:1]):
        if y0 != y1:
            cut = (y0 <= g.y) != (y1 <= g.y)
            out ^= cut & (g.x < x0 + (g.y - y0) / (y1 - y0) * (x1 - x0))
    return out


# In the sea, four times bigger than it is so that its shape is seen. The two
# tiles of land that the map has there are its way to the coast; ships keep east
# of it by themselves.
@sight("djerba", 2050.5, 657, 15, 14)
def djerba(g):
    """The island of palms: flat pale sand in turquoise shallows, the long spit
    of the flamingos, white farms under their domes, a mosque in the north, the
    lighthouse in the east, the causeway of the Romans."""
    sea = wet(g)
    size = 0.116

    def at(x, y):
        return 48 + (x - 477) * size, 60 + (y - 462) * size

    shore = [at(x, y) for x, y in DJERBA]
    land = inside(g, shore) | (np.hypot(*(p - q for p, q in zip((g.x, g.y), at(171, 368)))) < 1.7)
    # The spit is a thread of sand: two pixels of it at least.
    x0, y0 = at(445, 40)
    x1, y1 = at(520, 98)
    t = np.clip(((g.x - x0) * (x1 - x0) + (g.y - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2), 0, 1)
    land |= np.hypot(g.x - x0 - t * (x1 - x0), g.y - y0 - t * (y1 - y0) + 2.2 * np.sin(t * np.pi)) < 1.25
    off = far_from(land, g)
    edge = far_from(~land, g)
    # The shallows are the clearer the nearer, and end nowhere in particular.
    bank = off + 1.5 * g.noise(6, 4) + 0.9 * g.grain()
    g.paint((bank < 7.5) & sea, "turq", 0.0)
    g.paint((bank < 5.2) & sea, "turq", 0.12)
    g.paint((bank < 2.6) & sea, "turq", 0.3)
    way = np.abs(g.x - 48 - np.clip((g.y - 60) / 12, 0, 1) * 3) < 1.1
    g.paint(way & (g.y > 58), "cream", -0.05)
    g.paint(land, "sand", 0.24)
    inner = land & (edge > 1.6)
    g.paint(inner, "sand", 0.02)
    g.lit += 0.1 * g.noise(5, 3) * inner
    for (x, y), r in ((at(300, 250), 7), (at(470, 180), 6), (at(560, 300), 6), (at(400, 330), 5)):
        grove = np.hypot(g.x - x, (g.y - y) * 1.5) * (1 + 0.3 * g.noise(3)) < r
        g.paint(inner & grove, "olive", 0.1)
    g.z = np.where(land, 1.2, 0)
    for a, b in (((477, 452), (400, 180)), ((477, 452), (590, 240)), ((400, 180), (590, 240))):
        (x0, y0), (x1, y1) = at(*a), at(*b)
        for t in np.linspace(0, 1, 60):
            bend = 1.6 * np.sin(t * np.pi)
            g.over.append((x0 + (x1 - x0) * t + bend, y0 + (y1 - y0) * t, "sand", 0.28))
    for x, y, art in ((290, 175, MENZEL), (392, 175, MOSQUE), (585, 245, FARM), (345, 325, MENZEL), (490, 335, MENZEL), (425, 440, MENZEL)):
        stamp(g, *map(round, at(x, y)), art)
    stamp(g, *map(round, at(662, 262)), LIGHTHOUSE)
    for x, y in ((255, 255), (300, 280), (240, 365), (470, 195), (515, 215), (560, 330), (415, 275), (262, 425)):
        stamp(g, *map(round, at(x, y)), PALM)
    # Flamingos in the still water behind the spit.
    for x, y in ((440, 82), (462, 92), (478, 84), (455, 72)):
        g.over.append((*at(x, y), "bloomr", 0.95))


@sight("richat", 1797, 812, 11, 9)
def richat(g):
    d = g.disc(rough=0.07, over=16) + 0.015 * g.noise(4)
    ring = np.sin(d * 21) * np.clip(d * 2.4, 0.3, 1)
    g.z = np.where(d < 1, np.clip(ring, -0.3, 1) * 1.6, 0)
    g.tilt = 0.4
    g.paint(d < 1, "sand", -0.06)
    for lo, hi, name in ((0.8, 0.95, "ochre"), (0.52, 0.68, "strata"), (0.26, 0.4, "plum"), (0, 0.13, "granite")):
        g.paint((d >= lo) & (d < hi) & (ring > -0.5), name, 0.04)
    g.paint((d < 0.98) & (d > 0.9) & (g.grain() > 0.3), "basalt", 0.1)
    # The wind has laid sand over it from the north-east.
    lies = (g.noise(9, 5) + 0.6 * (g.u - g.v) > 0.8) & (d < 1.02)
    g.paint(lies, "sand", 0.02)
    g.lit += 0.05 * g.grain()


@sight("wadirum", 2334, 714, 8, 6, 8)
def wadirum(g):
    d = g.disc(rough=0.2)
    g.paint(d < 1, "dune", 0.06)
    g.lit += 0.1 * g.noise(6, 3) * (d < 1)
    for cx, cy, rx, ry, h in ((-0.5, -0.45, 0.3, 0.3, 13), (0.28, -0.5, 0.42, 0.28, 16), (-0.05, 0.02, 0.2, 0.2, 9), (0.6, 0.18, 0.22, 0.26, 12), (-0.55, 0.42, 0.26, 0.2, 8)):
        e = np.hypot((g.u - cx) / rx, (g.v - cy) / ry) * (1 + 0.2 * g.noise(4) + 0.12 * g.noise(2.4))
        z = np.where(e < 1, h * (1 - 0.35 * e**3) + 1.1 * g.noise(3), 0)
        up = g.raise_to(z) & (e < 1)
        g.paint(up, "strata", 0.12)
        walls(g, up, "strata", "ochre", h * 0.7)


@sight("pamukkale", 2257, 614, 7, 6, 6)
def pamukkale(g):
    d = g.disc(rough=0.16)
    on = d < 0.98
    # Steps down to the south, each a bowl of water with a white rim.
    t = (1 - g.v) * 3.1 + 0.42 * np.sin(g.u * 8 + 2.4 * g.noise(9)) + 0.35 * g.noise(5)
    k = np.floor(t)
    in_ = t - k
    g.z = np.where(on, np.clip(k, 0, 6) * 2.2, 0)
    g.paint(on, "salt", 0.1)
    pool = on & (in_ > 0.3) & (in_ < 0.86) & (np.sin(g.u * 12 + k * 2.1) > -0.72)
    g.paint(pool, "turq", 0.14)
    g.paint(on & (d > 0.86) & (g.grain() > 0), "meadow", 0.0)


@sight("kilimanjaro", 2352, 1096, 10, 7, 10)
def kilimanjaro(g):
    volcano(g, h=19, ry=0.98, crater=0.2, snow=13.5, low="canopy", rock="earth", dark="granite", p=1.15, flat=15.5)


@sight("victoria", 2220, 1270, 9, 7)
def victoria(g):
    g.tilt = 1
    d = g.disc(ry=0.96, rough=0.14)
    on = d < 1
    g.paint(on, "meadow", 0.02)
    g.lit += 0.16 * g.grain() * on
    edge = -0.02 + 0.03 * g.noise(5)
    river = on & (g.v < edge) & (g.v > -0.62 + 0.25 * np.abs(g.u) + 0.08 * g.noise(6))
    g.paint(river, "deep", 0.12)
    g.paint(river & (g.noise(4) > 0.36), "canopy", 0.1)
    # The crack it falls into, all along, then its zigzag.
    crack = on & (g.v >= edge) & (g.v < edge + 0.42) & (np.abs(g.u) < 0.84)
    mid = np.interp(g.v, [0.3, 0.45, 0.62, 0.78, 1.0], [0.1, 0.55, -0.35, 0.4, -0.1])
    gorge = on & (g.v > 0.3) & (np.abs(g.u - mid) < 0.17)
    high = on & ~crack & ~gorge
    g.z = np.where(high, 8 * np.clip((1 - d) * 2.6, 0, 1), 0)
    g.z[on & (g.v < edge) & (np.abs(g.u) < 0.84)] = 8
    g.z[high & (g.v > edge)] *= 0.75
    g.paint(crack | gorge, "turq", -0.12)
    g.paint(crack & (g.grain() > -0.2), "fall", 0.0)
    for c in range(g.w):
        rows = np.nonzero(river[:, c])[0]
        if len(rows) == 0 or abs(g.u[0, c]) > 0.84:
            continue
        y = g.y[rows[-1], c] - 8
        rock = (c * 7 + c // 5) % 11 == 0
        for k in range(9):
            g.over.append((c, y + k + 1, "basalt" if rock else "fall", 0.35 if rock else 0.55 + 0.4 * ((c * 3 + k) % 4 < 2)))


@sight("tablemountain", 2142, 1457, 8, 5, 10)
def tablemountain(g):
    d = g.disc(rough=0.16)
    g.paint(d < 1, "maquis", 0.04)
    g.lit += 0.16 * g.grain() * (d < 1)
    e = np.hypot((g.u + 0.02) / 0.74, (g.v + 0.2) / 0.5) * (1 + 0.12 * g.noise(6))
    foot = np.clip((1.45 - e) / 0.45, 0, 1) * 6
    g.raise_to(np.where(e < 1.45, foot, 0))
    top = np.maximum(np.abs(g.u + 0.02) / 0.72, np.abs(g.v + 0.18) / 0.3) + 0.2 * g.noise(6) + 0.08 * g.noise(3) < 1
    g.z = np.where(top, 18 + 0.5 * g.noise(5), g.z)
    g.paint(top, "maquis", 0.12)
    g.lit += 0.1 * g.grain() * top
    walls(g, top, "granite", "cream", 14)
    # The peaks at both of its ends.
    for cx, h in ((-0.86, 10), (0.84, 12)):
        z = g.peak(cx, 0.05, h, [(0, 6), (90, 7), (180, 6), (270, 7)], 0.8)
        up = g.raise_to(np.clip(z, 0, None)) & (z > 1.5)
        g.paint(up, "granite", 0.04)


@sight("sossusvlei", 2107, 1350, 9, 6, 6)
def sossusvlei(g):
    d = g.disc(rough=0.18)
    g.paint(d < 1, "dune", 0.0)
    for cx, cy, h, bend in ((-0.5, -0.4, 11, 0.35), (0.35, -0.5, 13, -0.3), (0.62, 0.28, 8, 0.3), (-0.62, 0.42, 7, -0.25)):
        # A crest that winds, a bright side and a dark one.
        crest = cx + bend * np.sin((g.v - cy) * 4) * 0.5
        off = (g.u - crest) * g.w / 2
        long = np.clip(1 - np.abs(g.v - cy) / 0.55, 0, 1) ** 0.8
        z = h * long - np.where(off < 0, -off * 0.62, off * 0.95)
        g.raise_to(np.clip(z, 0, None) * (d < 1))
    pan = np.hypot((g.u - 0.02) / 0.34, (g.v - 0.32) / 0.27) * (1 + 0.16 * g.noise(6)) < 1
    g.z[pan] = 0
    g.paint(pan, "salt", 0.08)
    g.lit += 0.05 * g.grain()
    for x, y in ((22, 25), (27, 22), (31, 26), (26, 28)):
        for k in range(4):
            g.over.append((x, y - k, "char", 0.35))
        g.over += [(x - 1, y - 3, "char", 0.35), (x + 1, y - 4, "char", 0.35)]


@sight("baobabs", 2437, 1298, 8, 6, 12)
def baobabs(g):
    d = g.disc(rough=0.2)
    g.paint(d < 1, "straw", 0.06)
    g.lit += 0.12 * g.grain() * (d < 1)
    way = 0.12 * np.sin(g.v * 2.6)
    g.paint((np.abs(g.u - way) < 0.17 + 0.04 * g.noise(4)) & (d < 1), "redrock", 0.18)
    for v, side in ((-0.6, -1), (-0.42, 1), (0.02, -1), (0.22, 1), (0.66, -1), (0.84, 1)):
        x = (0.12 * np.sin(v * 2.6) + side * 0.46 + 1) / 2 * g.w
        baobab(g, x, (v + 1) / 2 * g.h, 11 + (side + 1) // 2)


# ------------------------------------------------------------ Asia, Oceania


@sight("elbrus", 2409, 552, 8, 5, 10)
def elbrus(g):
    d = g.disc(rough=0.18)
    g.paint(d < 1, "granite", -0.04)
    g.paint((d < 1) & (d > 0.8), "meadow", 0.0)
    for cx, h in ((-0.24, 17), (0.22, 16)):
        e = np.hypot((g.u - cx) / 0.66, (g.v + 0.1) / 0.8) * (1 + 0.1 * g.noise(5))
        a = g.around(cx, -0.1)
        z = h * np.clip(1 - e, 0, 1) ** 0.95 + 0.9 * np.sin(a * 6) * np.clip(e * 2, 0, 1) * (e < 1)
        up = g.raise_to(z) & (e < 1)
        g.paint(up, "granite", 0.0)
    g.paint((g.z > 4.5 + 2.4 * g.noise(3.4)) & (d < 1), "snow", 0.02)


@sight("everest", 2914, 733, 9, 7, 16)
def everest(g):
    d = g.disc(rough=0.2)
    g.paint(d < 1, "snow", -0.08)
    for cx, cy, h, r in ((-0.62, 0.05, 11, 12), (0.6, 0.0, 14, 12), (0.3, 0.25, 15, 11), (-0.05, -0.25, 28, 17)):
        tops(g, cx, cy, h, r, r, snow=3, wild=1.7, rock="granite", bare=0.5)
    # The glacier of its western valley.
    ice = (np.abs(g.v - 0.36 - 0.25 * g.u) < 0.12) & (g.u < 0.02) & (d < 0.96)
    g.z[ice] = np.minimum(g.z[ice], 1.5)
    g.paint(ice, "glacier", 0.04)
    # Snow blown off its summit.
    for k in range(13):
        for j in range(1 + k // 5):
            if (k * 5 + j * 3) % 4:
                g.over.append((27 + k, -8 - k * 0.12 + j, "steam", 0.8 - 0.03 * k))


@sight("danxia", 3064, 603, 9, 6, 4)
def danxia(g):
    d = g.disc(rough=0.2)
    on = d < 1
    ridge = np.abs(np.sin(g.u * 5.2 + 0.7 * g.v + 0.9 * g.noise(9)))
    g.z = np.where(on, (1 - ridge) * 9 * np.clip((1 - d) * 3, 0, 1) + 1, 0)
    # The layers lie aslant through all of the hills.
    t = g.z * 0.55 + g.v * 5.5 + g.u * 2.2 + 0.5 * g.noise(6)
    names = ["strata", "cream", "ochre", "strata", "plum", "cream", "rust"]
    k = np.floor(t * 1.5).astype(int) % len(names)
    for i, name in enumerate(names):
        g.paint(on & (k == i), name, 0.04)
    g.lit += 0.05 * g.grain()


@sight("zhangjiajie", 3182, 716, 8, 7, 14)
def zhangjiajie(g):
    d = g.disc(rough=0.22)
    g.paint(d < 1, "canopy", -0.1)
    g.lit += 0.24 * g.grain() * (d < 1)
    rng = g.rng
    for i in range(17):
        a, r = i * 2.4, 0.86 * np.sqrt((i + 0.4) / 17)
        cx, cy = r * np.cos(a), r * np.sin(a) * 0.9
        h = 11 + 9 * rng.random() - 5 * r
        w = 2.0 + 1.3 * rng.random()
        e = np.hypot(g.x - (cx + 1) / 2 * g.w, (g.y - (cy + 1) / 2 * g.h) * 1.1) / w
        e *= 1 + 0.2 * g.noise(2.6)
        up = g.raise_to(np.where(e < 1, h - 1.2 * e, 0)) & (e < 1)
        g.paint(up, "canopy", 0.16)
        walls(g, up, "cream", "granite", h * 0.8)


@sight("klyuchevskaya", 3751, 404, 8, 6, 14)
def klyuchevskaya(g):
    volcano(g, h=23, ry=0.97, crater=0.09, snow=5, low="tundra", rock="basalt", dark="basalt", p=1.5)
    plume(g, 24, -2, 10)


@sight("bromo", 3209, 1153, 8, 6, 6)
def bromo(g):
    d = g.disc(rough=0.12)
    # The wall of the old crater, a sea of grey sand, and young cones in it.
    wall = np.clip(1 - np.abs(d - 0.84) / 0.16, 0, 1)
    g.z = np.where(d < 1, wall * 6, 0)
    g.paint(d < 1, "canopy", 0.0)
    g.paint(d < 0.8, "ash", 0.06)
    g.lit += 0.06 * g.grain() * (d < 1)
    for cx, cy, r, h, hole in ((-0.2, -0.12, 11, 9, 0.42), (0.34, 0.1, 9, 11, 0.12)):
        e = np.hypot(g.x - (cx + 1) / 2 * g.w, (g.y - (cy + 1) / 2 * g.h) * 1.2) / r
        a = g.around(cx, cy)
        z = h * np.clip(1 - e, 0, 1) ** 0.85 + 0.9 * np.sin(a * 9) * np.clip(e, 0, 1) * (e < 1)
        z = np.where(e < hole, h * 0.25, z)
        up = g.raise_to(z) & (e < 1)
        g.paint(up, "earth" if hole < 0.2 else "ash", 0.02 if hole < 0.2 else 0.1)
        g.paint(up & (e < hole), "basalt", -0.1)
        g.paint(up & (e > 0.72) & (g.grain() > 0.2), "moss", 0.0)
    plume(g, 19, 10, 9)


@sight("uluru", 3415, 1357, 9, 5, 4)
def uluru(g):
    d = g.disc(rough=0.2)
    g.paint(d < 1, "redsand", 0.08)
    g.paint((d < 1) & (g.grain() > 0.62), "straw", 0.0)
    e = np.maximum(np.abs(g.u + 0.02 * g.v) / 0.78, 0) ** 2.6 + (np.abs(g.v + 0.02) / 0.56) ** 2.4
    e = e * (1 + 0.22 * g.noise(8) + 0.06 * g.noise(3))
    z = 12 * np.clip(1 - e, 0, 1) ** 0.42
    # Rain has cut grooves down its sides.
    groove = np.sin(g.x * 1.5 + 1.6 * g.noise(6)) * np.clip(e * 1.6, 0, 1)
    z += 0.55 * groove * (e < 1)
    up = g.raise_to(np.where(e < 1, z, 0)) & (e < 1)
    g.paint(up, "uluru", 0.1)
    g.lit += 0.08 * g.noise(9, 2) * up


@sight("aoraki", 3867, 1580, 7, 6, 14)
def aoraki(g):
    d = g.disc(rough=0.2)
    g.paint(d < 1, "granite", -0.06)
    g.paint((d < 1) & (d > 0.75), "meadow", 0.0)
    for cx, cy, h, r in ((-0.4, 0.05, 12, 11), (0.3, -0.35, 13, 11), (-0.05, -0.2, 24, 14)):
        tops(g, cx, cy, h, r, r, snow=4, wild=1.5, rock="granite", bare=0.25)
    # A long glacier, and the milky lake at its end.
    mid = 0.36 - 0.12 * g.v
    ice = (np.abs(g.u - mid) < 0.13) & (g.v > -0.3) & (g.v < 0.5) & (d < 1)
    g.z[ice] = 1
    g.paint(ice, "glacier", 0.06)
    lake = np.hypot((g.u - 0.3) / 0.2, (g.v - 0.66) / 0.2) < 1
    g.z[lake] = 0
    g.paint(lake, "turq", 0.12)


# ----------------------------------------------------------------- the pieces


def volcano(g, *, h, ry, crater, snow, low, rock, dark, p=1.4, flat=None, ice="snow"):
    d = g.disc(ry=ry, rough=0.12)
    a = g.around(0, 0)
    ribs = np.sin(a * 13 + 2 * g.noise(9)) * 0.5 + np.sin(a * 7 + 1.3) * 0.5
    z = h * np.clip(1 - d, 0, 1) ** p + ribs * 0.9 * np.clip(d * 3, 0, 1) * np.clip((1 - d) * 4, 0, 1)
    if flat:
        z = np.minimum(z, flat + 0.4 * g.noise(3))
    mouth = np.hypot(g.u, g.v * 1.0) < crater
    z = np.where(mouth, z * 0.55, z)
    g.z = np.where(d < 1, np.clip(z, 0, None), 0)
    g.paint(d < 1, low, 0.02)
    g.lit += 0.16 * g.grain() * (d < 1)
    line = g.noise(4) * 1.2 + ribs * 0.7
    g.paint((d < 1) & (g.z > h * 0.2 + line), rock, 0.04)
    g.lit += 0.05 * g.grain() * (d < 1)
    g.paint((d < 1) & (g.z > snow + line * 1.3), ice, 0.06)
    g.paint(mouth, dark, -0.16)
    return d


def tops(g, cx, cy, h, rx, ry, *, snow, wild, rock="granite", bare=0.35):
    """A peak: rock on its dark sides, snow above a line and on the others."""
    t = 25 * g.rng.random()
    z = g.peak(cx, cy, h, [(t, rx), (t + 80, ry), (t + 170, rx), (t + 265, ry)], wild)
    before = g.z.copy()
    z *= np.clip((1.04 - np.hypot(g.u, g.v) * (1 + 0.1 * g.noise(5))) * 5, 0, 1)
    up = g.raise_to(np.clip(z, 0, None)) & (z > 0.4)
    g.paint(up, rock, 0.0)
    gx = np.gradient(np.maximum(z, before))[1]
    lies = up & (z > snow + 1.6 * g.noise(4)) & (gx + 0.3 * g.noise(3) > -bare * 2)
    g.paint(lies, "snow", 0.03)


def walls(g, top, a, b, h):
    """The cliffs of a flat top, seen from the south: layers of two stones."""
    cliffs = []
    for c in range(g.w):
        rows = np.nonzero(top[:, c])[0]
        if len(rows) == 0:
            continue
        r = rows[-1]
        y = g.y[r, c] - g.z[r, c] * g.tilt
        # Only where nothing higher stands in front.
        side = 0.1 * np.sign(top[r, max(0, c - 2)].astype(float) - top[r, min(g.w - 1, c + 2)].astype(float))
        for k in range(1, int(h * g.tilt) + 1):
            name = b if (k + c // 5) % 5 == 3 else a
            shade = 0.5 - 0.26 * k / h - side * 1.4 - 0.12 * ((c * 5 + c // 3) % 4 == 0)
            cliffs.append((c, y + k, name, shade, g.y[r, c]))
    # Drawn from the back to the front, whatever stands nearer over them.
    g.over += [q[:4] for q in sorted(cliffs, key=lambda q: q[4]) if clear(g, *q)]


def clear(g, c, y, name, shade, foot):
    """Nothing of the ground south of `foot` hides that point."""
    rows = g.y[:, c] > foot + 0.8
    return not np.any(rows & (g.y[:, c] - g.z[:, c] * g.tilt <= y + 0.2) & (g.z[:, c] > 1.5) & (g.y[:, c] > y + 1))


def drop(g, top, c, n):
    """A thin fall from the edge of a flat top."""
    rows = np.nonzero(top[:, c])[0]
    y = g.y[rows[-1], c] - g.z[rows[-1], c] * g.tilt
    for k in range(n):
        g.over.append((c, y + k, "fall", 0.62 + 0.34 * (k % 3 == 0)))
        if k > n * 0.45:
            g.over.append((c + 1, y + k, "fall", 0.5))
    for x, dy in ((-2, 0), (-1, 1), (0, 0), (1, 1), (2, 0), (3, 1)):
        g.over.append((c + x, y + n + dy, "turq" if dy else "fall", 0.6))


def flow(g, a0, far, name):
    d = np.hypot(g.u, g.v)
    a = g.around(0, 0) + 0.3 * g.noise(6)
    g.paint((np.abs(a - a0) * d < 0.07) & (d > 0.12) & (d < far), name, 0.0)


def plume(g, c, y, n):
    """Steam from a crater, leaning with the wind."""
    for k in range(n):
        for j in range(-(k // 4), k // 3 + 1):
            if (k * 3 + j * 5 + k // 2) % 5 or k < 3:
                g.over.append((c + k * 0.8 + j * 0.6, y - k * 0.55 + j * 0.5, "steam", 0.82 - 0.035 * k))


def baobab(g, x, y, n):
    """Bare arms over a bottle of a trunk, a small flat crown on each."""
    x, y = int(x), int(y)
    for i in range(1, 8):
        for j in range(2):
            g.over.append((x + i, y + j + i // 4, "shadow", 0))
    for k in range(n):
        wide = 2 if k < n * 0.75 else 1
        for i in range(-wide, wide + 1):
            g.over.append((x + i, y - k, "barkpale", 0.7 - 0.13 * (i + 2) - 0.12 * (k == 0)))
    for i, j in ((-2, 0), (-3, 1), (2, 0), (3, 1), (0, 0), (0, 1), (-5, 2), (5, 2), (-4, 1), (4, 1)):
        g.over.append((x + i, y - n - j, "barkpale", 0.42))
    for cx, cy, r in ((-4, 3, 2.7), (4, 3, 2.7), (0, 4, 3.2)):
        for i in range(-3, 4):
            for j in range(-1, 3):
                if (i / r) ** 2 + (j / 1.9) ** 2 <= 1:
                    lit = 0.58 - 0.07 * i + 0.13 * j
                    g.over.append((x + cx + i, y - n - cy - j, "oak", lit))


MENZEL = """
.WWg....
WWWwg...
WWWWWWWg
wwwwbwgg
wwwwbwgg
"""
FARM = """
.....WWg.
.Wg.WWWwg
WWWWWWWWg
wwbwwwwgg
wwbwwwwgg
"""
MOSQUE = """
...n........
..Wwg.......
..Wbg.......
..Wwg.......
..Wwg.WWg...
..WbgWWWwg..
..WwgWWWwwgg
WgWwgwwwwwwg
WWWWWWWWWWWg
wwwbwwbwwbgg
wwwbwwbwwbgg
"""
LIGHTHOUSE = """
.n..
.Wg.
.rR.
.Wg.
.rR.
.Wg.
WWwg
"""
PALM = """
..p.PP.
.pPPPpp
PpPtp.p
p..t..p
...t...
...t...
"""
INKS = {"W": ("salt", 0.95), "w": ("salt", 0.62), "g": ("salt", 0.1), "b": ("deep", 0.2),
        "n": ("algae", 0.6), "r": ("bloomr", 0.5), "R": ("bloomr", 0.2), "P": ("palm", 0.8), "p": ("palm", 0.4), "t": ("barkpale", 0.25)}


def stamp(g, x, y, art):
    """A small thing drawn by hand, the middle of its foot at `x` `y`; its
    shadow on the sand, to the right."""
    rows = art.strip("\n").split("\n")
    wide = len(rows[0])
    foot = [i for i, ink in enumerate(rows[-1]) if ink != "."]
    for i in range(foot[0] + 1, foot[-1] + 3):
        g.over.append((x - wide // 2 + i, y + 1, "sand", 0))
    for j, row in enumerate(rows):
        for i, ink in enumerate(row):
            if ink != ".":
                g.over.append((x - wide // 2 + i, y - len(rows) + 1 + j, *INKS[ink]))


def draw(name):
    f, *where = SIGHTS[name]
    g = Ground(name, *where)
    f(g)
    return (g, *g.pixels())


def shrink(mat, shade, by):
    """As nature_atlas.py does, the picture a whole number of blocks."""
    from nature_atlas import shrink as same

    h, w = mat.shape
    pad = ((0, -h % by), (0, -w % by))
    return same(np.pad(mat, pad), np.pad(shade, pad), by)


def main():
    drawn = {n: draw(n) for n in SIGHTS}
    # Shelves, the tallest first; every place a multiple of 4.
    wide, x, y, row = 256, 0, 0, 0
    at = {}
    for n, (_, mat, _) in sorted(drawn.items(), key=lambda kv: -kv[1][1].shape[0]):
        h, w = (-(-s // 4) * 4 for s in mat.shape)
        if x + w > wide:
            x, y, row = 0, y + row, 0
        at[n] = (x, y)
        x, row = x + w, max(row, h)
    tall = y + row
    out = np.zeros((tall + tall // 2, wide, 3), np.uint8)
    index = {}
    for n, (g, mat, shade) in drawn.items():
        x, y = at[n]
        for by, ox, oy in ((1, 0, 0), (2, 0, tall), (4, wide // 2, tall)):
            m, s = shrink(mat, shade, by) if by > 1 else (mat, shade)
            r, c = oy + y // by, ox + x // by
            out[r : r + m.shape[0], c : c + m.shape[1], 0] = m
            out[r : r + m.shape[0], c : c + m.shape[1], 1] = s
        # The ground it holds, a stretch to every two tiles.
        holds = []
        for r in range(0, g.h, 2 * PX):
            on = np.nonzero((g.mat[r * FINE : (r + 2 * PX) * FINE] > 0).any(0))[0]
            holds.append([int(on[0]), int(on[-1]) + 1] if len(on) else [0, 0])
        index[n] = {"tile": [g.left, g.top], "at": [x, y, g.w, g.h + g.rise], "rise": g.rise, "holds": holds,
                    **({"falls": True} if (mat == MAT["fall"]).any() else {})}
    dst = ROOT / "resources/atlases"
    Image.fromarray(out).save(dst / "nature-sights.png", optimize=True)
    (dst / "nature-sights.json").write_text(json.dumps({"size": [wide, tall], "sights": index}, separators=(",", ":")) + "\n")
    print(len(index), "sights", out.shape)


def sheet(out, names):
    z, cols = 6, 5 if len(names) > 6 else 3
    cw, ch = 15 * PX + 6, 10 * PX
    rows = -(-len(names) // cols)
    im = Image.new("RGB", (cols * cw, rows * ch), (132, 126, 100))
    for i, n in enumerate(names):
        g, mat, shade = draw(n)
        q = Image.fromarray(look(mat, shade, LOOKS[0]))
        im.paste(q, (i % cols * cw + (cw - g.w) // 2, (i // cols + 1) * ch - g.h - g.rise - 3), q)
    im.resize((im.width * z // (2 if len(names) > 6 else 1), im.height * z // (2 if len(names) > 6 else 1)), 0).save(out)


if __name__ == "__main__":
    if sys.argv[1:2] == ["sheet"]:
        sheet(sys.argv[2], sys.argv[3:] or list(SIGHTS))
    else:
        main()
