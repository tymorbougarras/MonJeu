"""Tools to model SovNation's buildings, pixel by pixel (see place_atlas.py).

A model stands on a small plot of ground and is seen like the map sees it:
from above, a little from the south, so that a roof keeps its true shape and
the south wall shows under it. One unit of height moves a point one pixel up.
The sun is up-left, as on the units: west and north slopes are bright, east and
south ones and the south walls are in the shade, and shadows fall down-right.

Everything is a height field on whole pixels: no model is ever resampled, what
is drawn here is what the player sees.
"""

import numpy as np

# Atlas materials. place.frag.glsl gives them their colours; those marked with
# a star change with the part of the world, those with a plus belong to the
# owner of the land.
MATERIALS = (
    "nothing",
    "shadow",
    "ink",
    "main",  # +
    "side",  # +
    "roof",  # *
    "roof2",  # *
    "flat",  # * flat roofs
    "wall",  # *
    "wall2",  # *
    "brick",
    "stone",
    "concrete",
    "glass",  # curtain walls
    "window",  # lit at night
    "door",
    "wood",
    "steel",
    "white",
    "black",
    "gold",
    "lamp",  # red, blinking
    "hazard",
    "leaf",  # *
    "leaf2",  # *
    "grass",
    "water",
    "soil",
    "crop",
    "hay",
    "paving",
    "asphalt",
    "rust",
    "fire",  # flickers
    "acid",  # glows
    "rock",
    "copper",  # green domes
    "red",
    "smoke",  # half seen through
    "soot",  # likewise
    # The colour of each trade.
    "barn",
    "sky",
    "navy",
    "olive",
    "olive2",
    "bloom",  # * what flowers there
    # Ways.ts: the lines painted on the roads, the strip down a highway.
    "line",  # *
    "verge",  # *
    # The wonders (place_wonders.py), the same the world over.
    "marble",
    "clay",
    "purple",  # of Tyre
    "deep",  # deep water
    "jade",
    "sand",
    "snow",
    "iron",
    "mud",
    # The influences (place_influence.py).
    "bordeaux",
    "canvas",
    "slate",
)
SOFT = ("smoke", "soot")
M = {name: i for i, name in enumerate(MATERIALS)}

SUN = np.array([-0.5, -0.62, 0.62])
SUN = SUN / np.linalg.norm(SUN)
SHADES = 8
FRONT = 0.4  # light on a south wall


class Plot:
    """`w` by `d` pixels of ground, and room for `h` pixels of height."""

    def __init__(self, w: int, d: int, h: int, pad: int = 1):
        self.w, self.d, self.h, self.pad = w, d, h, pad
        # Shadows reach further right and down than the plot.
        self.outline = "ink"
        self.right = 12
        self.down = 9
        rows, cols = h + d + pad * 2 + self.down, w + pad * 2 + self.right
        self.mat = np.zeros((rows, cols), np.int16)
        self.lit = np.zeros((rows, cols), np.float32)
        self.shade = np.zeros((rows, cols), bool)
        #: Loose stones round it, no line round them: x, y, material, light.
        self.strewn = []
        self.x, self.y = np.meshgrid(np.arange(w), np.arange(d))

    # ------------------------------------------------------------- pixels

    def dot(self, x, y, z, material: str, lit: float) -> None:
        row, col = int(round(y - z)) + self.h + self.pad, int(round(x)) + self.pad
        if 0 <= row < self.mat.shape[0] and 0 <= col < self.mat.shape[1]:
            self.mat[row, col] = M[material]
            self.lit[row, col] = lit

    def cast(self, x, y, z) -> None:
        """The shadow of a point on the ground."""
        z = min(z, 26)
        row = int(y + z * 0.3) + self.h + self.pad
        col = int(x + z * 0.42) + self.pad
        if 0 <= row < self.mat.shape[0] and 0 <= col < self.mat.shape[1]:
            self.shade[row, col] = True

    # What solids are made of, cell by cell (place_harm.py takes it down).

    def face(self, i, j, z, material: str, lit: float) -> None:
        """One pixel of the south side of a cell, at its foot."""
        self.dot(i, j + 1, z + 1, material, lit)

    def top(self, i, j, z, base, material: str, lit: float) -> None:
        """What the sky sees of a cell that goes from `base` up to `z`."""
        self.dot(i, j, z, material, lit)

    # ------------------------------------------------------------- solids

    def solid(self, mask, top, base, roof, wall, *, light=None, front=None, shadow=True):
        """Ground cells `mask` rise from `base` to `top` (numbers or arrays).

        `roof` and `wall` are materials; `light` overrides the light on the
        roof; `front(x, z)` may name another material for a wall pixel, or a
        pair with its light."""
        mask = np.broadcast_to(mask, self.x.shape)
        z1 = np.where(mask, np.broadcast_to(top, self.x.shape), base).astype(np.float32)
        z1 = np.maximum(z1, base)
        if light is None:
            # One-sided differences where a neighbour is missing.
            gx = _slope(z1, mask, 1)
            gy = _slope(z1, mask, 0)
            n = np.sqrt(gx * gx + gy * gy + 1)
            lit = 0.56 + ((-gx * SUN[0] - gy * SUN[1] + SUN[2]) / n - SUN[2]) * 0.62
        else:
            lit = np.broadcast_to(light, self.x.shape)
        for j in range(self.d):
            for i in range(self.w):
                if not mask[j, i]:
                    continue
                t = float(z1[j, i])
                south = float(z1[j + 1, i]) if j + 1 < self.d and mask[j + 1, i] else base
                for z in range(int(round(base)), int(round(t))):
                    if shadow:
                        self.cast(i, j, z + 1)
                name = roof(i, j) if callable(roof) else roof
                last = not (j + 1 < self.d and mask[j + 1, i])
                # The wall under this cell, where the next one is lower; on
                # a slope that is still roof.
                for z in range(int(round(south)), int(round(t))):
                    if not last:
                        self.face(i, j, z, name, float(lit[j, i]))
                        continue
                    face, l = wall, FRONT
                    if front is not None:
                        got = front(i, z)
                        if isinstance(got, tuple):
                            face, l = got
                        elif got:
                            face = got
                    self.face(i, j, z, face, l)
                self.top(i, j, t, base, name, float(lit[j, i]))
        return self

    def box(self, x, y, z, w, d, h, roof, wall, *, rim=0.1, front=None, light=0.56, shadow=True):
        """A block, its roof edged with light on the sunny side."""
        mask = (self.x >= x) & (self.x < x + w) & (self.y >= y) & (self.y < y + d)
        lit = np.full(self.x.shape, light, np.float32)
        lit[mask & ((self.x == x) | (self.y == y))] = light + rim
        lit[mask & (self.x == x + w - 1)] = light - rim * 0.9
        return self.solid(mask, z + h, z, roof, wall, light=lit, front=front, shadow=shadow)

    def gable(self, x, y, z, w, d, rise, roof, wall, *, along="x", over=0, front=None):
        """A pitched roof; its ridge runs `along` x or y. `over`: eaves."""
        x, y, w, d = x - over, y - over, w + 2 * over, d + 2 * over
        mask = (self.x >= x) & (self.x < x + w) & (self.y >= y) & (self.y < y + d)
        if along == "x":
            t = np.abs((self.y - y + 0.5) / d * 2 - 1)
            lit = np.where(self.y - y + 0.5 < d / 2, 0.8, 0.46)
            lit = np.where(t < 2.2 / d, 0.72, lit)  # the ridge
        else:
            t = np.abs((self.x - x + 0.5) / w * 2 - 1)
            lit = np.where(self.x - x + 0.5 < w / 2, 0.74, 0.36)
        top = z + 1 + np.round(rise * (1 - t))
        return self.solid(mask, top, z, roof, wall, light=lit, front=front)

    def hip(self, x, y, z, w, d, rise, roof, wall):
        """Four slopes."""
        mask = (self.x >= x) & (self.x < x + w) & (self.y >= y) & (self.y < y + d)
        a = np.minimum(self.x - x + 0.5, x + w - 0.5 - self.x)
        b = np.minimum(self.y - y + 0.5, y + d - 0.5 - self.y)
        k = rise / (min(w, d) / 2)
        top = z + 1 + np.floor(np.minimum(a, b) * k)
        west, north = self.x - x + 0.5 <= w / 2, self.y - y + 0.5 <= d / 2
        lit = np.where(a < b, np.where(west, 0.72, 0.38), np.where(north, 0.8, 0.48))
        return self.solid(mask, top, z, roof, wall, light=lit)

    def round(self, cx, cy, z, r, h, roof, wall, *, front=None, light=0.6):
        """An upright cylinder: silos, tanks, towers."""
        dist = np.hypot(self.x + 0.5 - cx, self.y + 0.5 - cy)
        mask = dist <= r
        lit = np.full(self.x.shape, light, np.float32)
        lit[mask & (dist > r - 1) & (self.x + self.y < cx + cy - 1)] = light + 0.14

        def turned(i, z_):
            side = (i + 0.5 - cx) / max(r, 0.5)
            l = 0.6 - 0.42 * (side + 0.55) ** 2 if side > -0.55 else 0.55
            name = wall
            if front is not None:
                got = front(i, z_)
                if got:
                    name = got[0] if isinstance(got, tuple) else got
            return name, max(0.12, float(l))

        return self.solid(mask, z + h, z, roof, wall, light=lit, front=turned)

    def dome(self, cx, cy, z, r, material, *, flat=1.0):
        dist = np.hypot(self.x + 0.5 - cx, self.y + 0.5 - cy)
        mask = dist <= r
        up = np.sqrt(np.clip(r * r - dist * dist, 0, None)) * flat
        nx, ny = (self.x + 0.5 - cx) / r, (self.y + 0.5 - cy) / r
        nz = np.sqrt(np.clip(1 - nx * nx - ny * ny, 0, 1))
        # Seen a little from the south, the shaded side shows less.
        lit = 0.6 + (nx * SUN[0] + ny * SUN[1] + nz * SUN[2] - SUN[2]) * 0.5
        return self.solid(mask, z + np.round(up), z, material, material, light=lit)

    def ball(self, cx, cy, z, r, material, band=None):
        """A sphere, a true circle on the screen; `z`: how high its foot is."""
        n = int(r) + 2
        for dx in range(-n, n + 1):
            for dz in range(-n, n + 1):
                nx, nz = dx / r, dz / r
                if nx * nx + nz * nz > 1:
                    continue
                ny = (1 - nx * nx - nz * nz) ** 0.5
                lit = 0.5 + (-0.55 * nx + 0.6 * nz + 0.45 * ny - 0.3) * 0.42
                name = band if band and abs(dz + round(nx * nx)) < 1 else material
                self.dot(cx + dx, cy, z + r + dz, name, lit)
        for x in range(int(cx - r), int(cx + r) + 1):
            for y in range(int(cy - r / 2), int(cy + r / 2) + 1):
                self.cast(x, y, z + r)

    def cone(self, cx, cy, z, r, h, material):
        dist = np.hypot(self.x + 0.5 - cx, self.y + 0.5 - cy)
        mask = dist <= r
        lit = np.where(self.x + 0.5 - cx + (self.y + 0.5 - cy) * 0.4 < 0, 0.74, 0.36)
        return self.solid(mask, z + np.round(h * (1 - dist / (r + 0.3))), z, material, material, light=lit)

    def mast(self, x, y, z, h, material="steel", tip=None):
        for k in range(h):
            self.dot(x, y + 1, z + k + 1, material, 0.62 if k % 2 else 0.42)
            self.cast(x, y, z + k + 1)
        if tip:
            self.dot(x, y + 1, z + h + 1, tip, 0.8)

    def flag(self, x, y, z, h, wave=0, material="main", size=4):
        """A pole and the owner's flag, one step of its wave."""
        self.mast(x, y, z, h, "white")
        for i in range(size):
            dip = (0, 0, 1, 1, 0, -1)[(i + wave) % 6]
            for k in range(3):
                lit = 0.62 - 0.12 * ((i + wave) % 3 == 0)
                self.dot(x + 1 + i, y + 1, z + h - k - dip * 0.5, "side" if k == 1 else material, lit)

    def tree(self, cx, cy, r=2.0, material="leaf", trunk=2):
        for k in range(trunk):
            self.dot(cx - 0.5, cy + 0.5, k + 1, "wood", 0.4)
        self.dome(cx, cy, trunk, r, material)

    def fir(self, cx, cy, h=7, r=2.2, material="leaf2"):
        self.dot(cx - 0.5, cy + 0.5, 1, "wood", 0.4)
        self.cone(cx, cy, 1, r, h, material)

    # -------------------------------------------------------------- output

    def picture(self, ink="ink"):
        """Cropped arrays (material, light) and the place of the plot's middle
        south edge in them."""
        # An empty line all round: outlines may leave the plot.
        mat, lit = np.pad(self.mat, 1), np.pad(self.lit, 1)
        solid = (mat > 0) & ~np.isin(mat, [M[name] for name in SOFT])
        if ink:
            # No black line round things: each edge is the darkest shade of
            # what it borders, and lighter still where the sun comes from.
            hard = mat.copy()
            hard[~solid] = 0
            line = np.zeros_like(mat)
            pale = np.zeros_like(lit)
            for dy, dx, l in ((-1, 0, 0.0), (0, -1, 0.0), (0, 1, 0.14), (1, 0, 0.2)):
                # The neighbour above, to the left, to the right, below.
                beside = np.roll(np.roll(hard, -dy, 0), -dx, 1)
                free = (mat == 0) & (line == 0) & (beside > 0)
                line[free], pale[free] = beside[free], l
            edge = line > 0
            mat[edge], lit[edge] = line[edge], pale[edge]
        for x, y, material, light in self.strewn:
            row, col = y + self.h + self.pad + 1, x + self.pad + 1
            if mat[row, col] == 0:
                mat[row, col], lit[row, col] = M[material], light
        shade = np.pad(self.shade, 1) & (mat == 0)
        mat[shade] = M["shadow"]
        lit[shade] = 0.5
        rows, cols = np.nonzero(mat)
        r0, r1, c0, c1 = rows.min(), rows.max() + 1, cols.min(), cols.max() + 1
        lit = np.round(np.clip(lit, 0, 1) * (SHADES - 1)) / (SHADES - 1)
        pad = self.pad + 1
        foot = (pad + self.w / 2 - c0, pad + self.h + self.d - r0)
        return mat[r0:r1, c0:c1], lit[r0:r1, c0:c1], foot


def _slope(z, mask, axis):
    ahead, behind = np.roll(z, -1, axis), np.roll(z, 1, axis)
    has_a, has_b = np.roll(mask, -1, axis) & mask, np.roll(mask, 1, axis) & mask
    out = np.zeros_like(z)
    both = has_a & has_b
    out[both] = ((ahead - behind) / 2)[both]
    a, b = has_a & ~has_b, has_b & ~has_a
    out[a], out[b] = (ahead - z)[a], (z - behind)[b]
    return out


def windows(x0, z0, dx=2, dz=3, tall=1, lit=0.42, material="window", x1=99, z1=999):
    """A `front` for walls: rows of windows."""

    def front(x, z):
        if x < x0 or z < z0 or x > x1 or z > z1:
            return None
        if (x - x0) % dx == 0 and (z - z0) % dz < tall:
            return material, lit
        return None

    return front


def both(*fronts):
    def front(x, z):
        for f in fronts:
            got = f(x, z)
            if got:
                return got
        return None

    return front


def door(x, h=2, w=1, material="door"):
    return lambda i, z: (material, 0.3) if x <= i < x + w and z < h else None
