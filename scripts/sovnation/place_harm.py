"""What war makes of a house, and how it is put up again (see place_kit.py).

Every house of the map has three more pictures, made from its own model so that
it stays the same house on the same ground:

  name~hurt  tiles gone from the roof, soot over black windows;
  name~ruin  its walls broken off, open to the sky, the roof on the floor;
  name~site  walls mended, a bare new roof frame, scaffolding in front.

The model is built as usual, but taken down cell by cell (`Cells`): how high
each cell of its ground stands, what the sky sees of it, what its south side
looks like. War then only lowers cells and blackens what is left, and the
house is drawn again from north to south: light, shade and depth stay true.

Tents and huts of poles are no walls: they have models of their own below.
"""

import math

import numpy as np

import place_skyline
import place_town
import place_tunisia
import place_wild
import place_works
import place_world
from place_kit import M, Plot

STATES = ("hurt", "ruin", "site")
MODULES = (place_skyline, place_town, place_world, place_works, place_tunisia, place_wild)
# What no war burns or breaks open: gardens, yards, water.
GROUNDS = {"grass", "leaf", "leaf2", "water", "paving", "soil", "sand", "crop"}
# Shines at night: nobody is in.
LIGHTS = {"window", "lamp", "fire"}
NO_WALL = {"door", "black", "main", "side", "roof", "roof2", "gold"} | GROUNDS


#: Roofs of tiles or thatch, on rafters; the others are poured or beaten flat.
PITCHED = {"roof", "roof2", "main", "wood", "hay", "grass", "copper"}


def rolls(*seed) -> float:
    """0..1, always the same for the same numbers."""
    n = 0
    for s in seed:
        n = (n * 7919 + int(s) * 104729 + 12289) % 1000003
        n = (n * n + 77977 * n + 1299709) % 1000003
    return n / 1000003


class Cells(Plot):
    """A plot that remembers what it is made of."""

    def __init__(self, *args, **more):
        super().__init__(*args, **more)
        self.high = np.zeros((self.d, self.w), np.int16)
        self.roofs = {}  # (i, j): (z, base, material, light)
        self.faces = {}  # (i, j, z): (material, light)
        self.loose = []  # (x, y, z, material, light)
        self.built = False

    def solid(self, *args, **more):
        self.built = True
        super().solid(*args, **more)
        self.built = False
        return self

    def dot(self, x, y, z, material, lit):
        if not self.built:
            self.loose.append((x, y, z, material, lit))
        super().dot(x, y, z, material, lit)

    def face(self, i, j, z, material, lit):
        self.faces[i, j, z] = (material, lit)
        super().face(i, j, z, material, lit)

    def top(self, i, j, z, base, material, lit):
        z = int(round(z))
        if z >= self.high[j, i] or (i, j) not in self.roofs:
            self.roofs[i, j] = (z, base, material, lit)
            self.high[j, i] = z
        super().top(i, j, z, base, material, lit)

    def seen(self, x, y, z, material, lit) -> bool:
        """Whether that loose pixel is still to be seen in the picture."""
        row = int(round(y - z)) + self.h + self.pad
        col = int(round(x)) + self.pad
        if not (0 <= row < self.mat.shape[0] and 0 <= col < self.mat.shape[1]):
            return False
        there = self.mat[row, col] == M[material]
        return there and abs(self.lit[row, col] - lit) < 1e-3


def cells_of(model) -> Cells:
    """The model's first picture, taken down cell by cell."""
    was = [m.__dict__.get("Plot") for m in MODULES]
    try:
        for m in MODULES:
            m.Plot = Cells
        return model(0)
    finally:
        for m, plot in zip(MODULES, was):
            m.Plot = plot


class Wreck:
    """The house as it will be drawn: its cells and what became of them."""

    def __init__(self, whole: Cells, seed: int):
        self.whole = whole
        self.seed = seed
        self.high = whole.high.copy()
        self.roofs = dict(whole.roofs)
        self.faces = dict(whole.faces)
        self.over = []  # drawn last: (x, y, z, material, light)
        #: Its rooms are black with soot, its stones lie about.
        self.burnt = False
        #: 1 as it comes, 0 all soot.
        self.ash = 1.0
        w, d = whole.w, whole.d
        #: What stands and has a roof, unlike a lawn.
        self.house = np.zeros((d, w), bool)
        for (i, j), (z, base, name, _) in whole.roofs.items():
            self.house[j, i] = z >= 2 and not (z < 3 and name in GROUNDS)
        #: Its walls go down to the ground: not just eaves.
        self.walled = np.zeros((d, w), bool)
        for i, j in whole.roofs:
            self.walled[j, i] = self.house[j, i] and self.under(i, j)
        self.most = int(self.high[self.house].max()) if self.house.any() else 0
        self.wall = self.commonest(range(w), "stone")
        #: What the walls are of, from west to east.
        self.walls = [self.commonest([i], self.wall) for i in range(w)]

    def under(self, i, j) -> bool:
        """Something carries that cell from the ground up."""
        whole = self.whole
        if any((i, j, z) in whole.faces for z in (0, 1)):
            return True
        # Inside a block no face shows: its neighbours to the south carry it.
        for k in range(j + 1, whole.d):
            if (i, k) not in whole.roofs:
                return False
            if any((i, k, z) in whole.faces for z in (0, 1)):
                return True
        return False

    def commonest(self, columns, otherwise: str) -> str:
        count = {}
        for (i, j, z), (name, _) in self.whole.faces.items():
            if i not in columns or name in LIGHTS or name in NO_WALL:
                continue
            count[name] = count.get(name, 0) + 1
        return max(count, key=count.get) if count else otherwise

    def roll(self, *more) -> float:
        return rolls(self.seed, *more)

    # --------------------------------------------------------------- drawing

    def drawn(self) -> Plot:
        """From north to south, each cell its south side, then its top."""
        whole = self.whole
        p = Plot(whole.w, whole.d, whole.h, pad=3 if self.burnt else 1)
        p.outline = whole.outline
        for j in range(whole.d):
            for i in range(whole.w):
                if (i, j) not in self.roofs:
                    continue
                _, base, name, lit = self.roofs[i, j]
                z1 = int(self.high[j, i])
                # Eaves hide nothing of what is under them.
                south = int(self.high[j + 1, i]) if j + 1 < whole.d and self.walled[j + 1, i] else 0
                for z in range(z1):
                    if z >= base or self.walled[j, i]:
                        p.cast(i, j, z + 1)
                for z in range(max(0, south), z1):
                    got = self.faces.get((i, j, z))
                    if got is not None:
                        p.dot(i, j + 1, z + 1, *got)
                    elif self.bared(i, j, z):
                        p.dot(i, j + 1, z + 1, *self.inside(i, j, z))
                p.dot(i, j, z1, name, lit)
        for x, y, z, name, lit in whole.loose:
            if whole.seen(x, y, z, name, lit) and self.holds(x, y, z):
                if name in LIGHTS:
                    name, lit = "black", 0.4
                p.dot(x, y, z, name, lit)
        for dot in self.over:
            p.dot(*dot)
        return p

    def bared(self, i, j, z) -> bool:
        """The south side of that cell was inside the house."""
        whole = self.whole
        if not self.walled[j, i]:
            return False
        return j + 1 < whole.d and whole.high[j + 1, i] > z

    def inside(self, i, j, z):
        """The rooms, seen from outside: in the shade, floor over floor."""
        if self.most > 9 and z % 3 == 2:
            return self.walls[i], 0.26 if self.burnt else 0.42
        if self.burnt and self.roll(i // 2, z // 2, 26) < 1.35 - self.ash:
            return "rock", 0.04
        return self.walls[i], 0.0 if self.burnt else 0.12

    def holds(self, x, y, z) -> bool:
        """What was fixed to the house there is still held by something."""
        whole = self.whole
        i = int(round(x))
        best = None
        for j in (int(y) - 1, int(y), int(y) - 2, int(y) + 1):
            if 0 <= i < whole.w and 0 <= j < whole.d and (i, j) in whole.roofs:
                if whole.high[j, i] > 1:
                    best = (i, j)
                    break
        if best is None:
            return z <= 3 or not whole.roofs
        i, j = best
        return self.high[j, i] >= min(whole.high[j, i], z)

    # ----------------------------------------------------------------- blows

    def soot(self, share: float) -> None:
        """Windows black; the wall over some of them too."""
        for (i, j, z), (name, lit) in list(self.faces.items()):
            if name not in LIGHTS:
                continue
            dark = self.roll(i, j, z, 1) < share
            if not dark:
                continue
            self.faces[i, j, z] = ("black", 0.42)
            above = self.faces.get((i, j, z + 1))
            if above and above[0] not in LIGHTS and self.roll(i, j, z, 2) < 0.6:
                self.faces[i, j, z + 1] = (above[0], max(0.14, above[1] - 0.2))

    def charred(self) -> None:
        """What still stands is in the dark, and black where it broke."""
        for (i, j, z), (name, lit) in list(self.faces.items()):
            gap = self.high[j, i] - z
            burnt = gap <= 1 + (self.roll(i // 2, j, 24) < 0.4) and self.roll(i // 2, j, 25) < 0.8 - 0.3 * self.ash
            if name in LIGHTS or name in NO_WALL - GROUNDS:
                self.faces[i, j, z] = ("ink", 0.36)
            elif burnt:
                self.faces[i, j, z] = ("rock", 0.0)
            else:
                self.faces[i, j, z] = (name, max(0.05, lit - 0.24) * self.ash)

    def pocks(self, share: float) -> None:
        """Plaster fallen off here and there."""
        for (i, j, z), (name, lit) in list(self.faces.items()):
            if name == self.walls[i] and self.roll(i // 2, j, z, 4) < share:
                self.faces[i, j, z] = (name, max(0.1, lit - 0.22))

    def hole(self, x: float, y: float, r: float, deep=2) -> None:
        """A hole in the roof: rafters over a dark room."""
        for (i, j), (z, base, name, lit) in list(self.roofs.items()):
            if not self.house[j, i] or z - base < 0:
                continue
            far = math.hypot((i - x) * 0.85, j - y) + self.roll(i, j, 5) * 0.7
            if far > r:
                continue
            self.high[j, i] = max(1, self.high[j, i] - deep)
            beam = (i + self.seed) % 3 == 0 and far > 0.5
            self.roofs[i, j] = (z, base, "wood" if beam else "black", 0.42 if beam else 0.36)

    def stones(self, n: int) -> None:
        """Some of it lies at its foot, two by two."""
        whole = self.whole
        for q in range(n):
            i = int(self.roll(q, 11) * (whole.w - 2))
            rows = [j for j in range(whole.d) if self.walled[j, i]]
            if rows:
                self.over.append((i, rows[-1] + 1, 0, self.walls[i], 0.34))
                self.over.append((i + 1, rows[-1] + 1, 0, self.walls[i], 0.56))

    def edge(self, i, j) -> bool:
        """An outer wall, or one between two parts of unlike height."""
        whole = self.whole
        for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            x, y = i + a, j + b
            if not (0 <= x < whole.w and 0 <= y < whole.d) or not self.walled[y, x]:
                return True
            if whole.high[j, i] - whole.high[y, x] > 4:
                return True
        return False


def eaves_line(k: Wreck):
    """How high the walls go under the roof, cell by cell."""
    whole = k.whole
    out = np.zeros_like(whole.high)
    for j in range(whole.d):
        for i in range(whole.w):
            if not k.walled[j, i]:
                continue
            # The highest true wall pixel of this column of the picture.
            top = 0
            for b in range(j, whole.d):
                for z in range(whole.high[j, i], 0, -1):
                    got = whole.faces.get((i, b, z - 1))
                    if got and got[0] not in ("roof", "roof2", "main", "barn", "copper"):
                        top = max(top, z)
                        break
                if top:
                    break
            out[j, i] = min(top or whole.high[j, i], whole.high[j, i])
    return out


# ------------------------------------------------------------ the three states


def hurt(whole: Cells, seed: int) -> Plot:
    k = Wreck(whole, seed)
    k.soot(0.75)
    k.pocks(0.07)
    spots = [c for c, (z, *what) in whole.roofs.items() if k.house[c[1], c[0]] and z >= k.most - 6 and whole.seen(*c, z, *what[1:])]
    # In the middle of what shows of the roof, not at its edge.
    inner = [(i, j) for i, j in spots if {(i - 1, j), (i + 1, j), (i, j - 1), (i, j + 1)} <= set(spots)] or spots
    area = len(spots)
    holes = 1 if area < 45 else 2 if area < 110 else 3
    for n in range(holes if inner else 0):
        i, j = inner[int(k.roll(n, 10) * len(inner))]
        k.hole(i, j, 1.6 + (area > 80) * 0.5)
    if not whole.roofs:
        # A tent: its cover is torn.
        high = max(z for _, _, z, _, _ in whole.loose)
        for x, z in ((0, -1), (1, -1), (1, -2), (2, -2), (1, -3)):
            k.over.append((whole.w * 0.5 + x, whole.d - 1, high + z, "black", 0.42))
    k.stones(1 + area // 60)
    return k.drawn()


def ruin(whole: Cells, seed: int, ash=1.0) -> Plot:
    """Burnt out: darker than the house ever was, one corner of it down."""
    k = Wreck(whole, seed)
    if not k.walled.any():
        return fallen(k)
    k.burnt, k.ash = True, ash
    walls = eaves_line(k)
    rows, columns = np.nonzero(k.walled)
    x0, x1, y0, y1 = columns.min(), columns.max(), rows.min(), rows.max()
    # The far corner has stood best, the near one across from it least.
    west = k.roll(20) < 0.62
    small = min(x1 - x0, y1 - y0) < 8
    for (i, j), _ in list(whole.roofs.items()):
        if not k.house[j, i]:
            continue
        across = (i - x0) / max(1, x1 - x0)
        across = across if west else 1 - across
        down = (j - y0) / max(1, y1 - y0)
        broken = k.roll(i // 2, j // 2, 22)
        fell = across + down + 0.24 * (broken - 0.5) > (1.58 if small else 1.66)
        if not k.walled[j, i] or fell:
            # Eaves and awnings are gone, and that corner to the ground.
            del k.roofs[i, j]
            k.high[j, i] = 0
        elif k.edge(i, j):
            # One stretch still stands, the rest is broken off low.
            stands = across + down * 0.8 < 0.46
            share = 1.04 if stands else 0.74 - 0.3 * (across + down) / 2
            share += (0.12 if stands else 0.42) * (k.roll(i // 2, j // 3, 23) - 0.5)
            share *= 1 if k.most < 13 else 0.9 if k.most < 19 else 0.72
            top = max(1, min(int(round(walls[j, i] * share)), int(walls[j, i])))
            if stands and k.most < 13:
                # A gable end or a chimney breast, higher than the walls were.
                top = max(top, min(k.most - 1, int(walls[j, i]) + 2 + (across + down < 0.24)))
            k.high[j, i] = top
            k.roofs[i, j] = (top, 0, k.walls[i], ash * (0.42 if stands else 0.3 if broken < 0.6 else 0.2))
        else:
            k.high[j, i] = 0
            k.roofs[i, j] = (0, 0, "rock", 0.16 * ash if (i + j) % 2 else 0.05 * ash)
    k.charred()
    # What was over it lies on the floor, a heap in the lee of the high wall.
    floor = [(i, j) for (i, j) in k.roofs if k.walled[j, i] and k.high[j, i] == 0]
    if floor:
        x = np.mean([i for i, _ in floor]) + (0.5 if west else -0.5)
        y = np.mean([j for _, j in floor])
        r = max(1.2, math.sqrt(len(floor)) * 0.42)
        tiles = whole.roofs[floor[0]][2]
        tiles = "rock" if tiles in GROUNDS else tiles
        for i, j in floor:
            far = math.hypot((i - x) * 0.8, j - y) / r
            if far > 1:
                continue
            high = int(round((1 - far) * (2.4 if k.most > 9 else 1.4)))
            k.high[j, i] = high
            lit = 0.42 if i + j < x + y else 0.2
            k.roofs[i, j] = (high, 0, tiles if k.roll(i // 2, j, 28) < 0.55 else k.walls[i], lit)
        # A beam leans across it.
        for t in range(int(r * 2.2)):
            k.over.append((x + (t - r) * (-1 if west else 1), y + 1, 1 + t * 0.6, "wood", 0.16))
    p = k.drawn()
    p.strewn = strewn(k, x0, x1, y0, y1, west)
    return p


def strewn(k: Wreck, x0, x1, y0, y1, west: bool):
    """Its stones round about, two pixels away at most: streets stay clear."""
    out = []
    near, away = (x1, 1) if west else (x0, -1)
    # Most of them where the corner came down.
    for q in range(3):
        out.append((near - away * int(k.roll(q, 41) * 4), y1 + 1 - (q == 0)))
        out.append((near + away * (1 + q % 2), y1 - int(k.roll(q, 42) * (y1 - y0) * 0.7)))
    out.append((x0 + int(k.roll(43) * (x1 - x0)), y1 + 1))
    out.append(((x0 if west else x1) - away * 2, y0 + int(k.roll(44) * (y1 - y0))))
    stuff = lambda x: k.walls[min(max(int(x), 0), k.whole.w - 1)]
    return [(int(x), int(y), stuff(x), (0.44, 0.2)[n % 2]) for n, (x, y) in enumerate(out)]


def fallen(k: Wreck) -> Plot:
    """No walls to stand: posts, and the roof lying on the ground."""
    whole = k.whole
    cells = [(i, j) for (i, j) in whole.roofs if k.house[j, i]]
    p = Plot(whole.w, whole.d, whole.h)
    if cells:
        names = [whole.roofs[c][2] for c in cells]
    else:
        cells = [(i, whole.d - 2) for i in range(1, whole.w - 1)]
        names = [name for *_, name, _ in whole.loose]
    x, y = np.mean([i for i, _ in cells]), np.mean([j for _, j in cells]) + 0.5
    a = (max(i for i, _ in cells) - min(i for i, _ in cells)) / 2 + 0.6
    b = max(1.6, (max(j for _, j in cells) - min(j for _, j in cells)) / 2 - 0.4)
    roof = max(set(names), key=names.count)
    far = ((p.x - x) / a) ** 2 + ((p.y - y) / b) ** 2
    top = np.round((1 - far) * 2.6 + ((p.x // 2 + k.seed) % 3 == 0) * 0.7)
    lit = np.where(p.x - x + (p.y - y) < 0, 0.36, 0.14)
    p.solid(far <= 1, top, 0, roof, roof, light=lit)
    for i in range(whole.w):
        for j in range(whole.d):
            # Burnt through, here and there.
            if far[j, i] < 0.8 and rolls(k.seed, i // 2, j, 27) < 0.34:
                p.dot(i, j, top[j, i], "rock", 0.06)
    for q, (dx, h) in enumerate(((-0.75, 5), (0.1, 3), (0.8, 4))):
        for z in range(h):
            p.dot(x + dx * a, y + 1 - (q % 2), z + 1, "wood", 0.16)
            p.cast(x + dx * a, y, z)
    return p


def poles(k: Wreck) -> Plot:
    """A tent or a hut on posts, before its cover is on."""
    whole = k.whole
    p = Plot(whole.w, whole.d, whole.h)
    first = min((i for i, _ in whole.roofs), default=0)
    for (i, j), (z, base, _, lit) in sorted(whole.roofs.items(), key=lambda c: c[0][1]):
        ridge = z == k.most
        if k.house[j, i] and z - base >= 1 and (ridge or (i - first) % 3 == 0):
            p.dot(i, j, z, "wood", 0.7 if ridge else 0.5)
            p.cast(i, j, z)
    for (x, y, z, name, lit) in whole.loose:
        # Every other pole of what is all cover, and the posts there are.
        bare = not whole.roofs and (int(x) + k.seed) % 2 == 0
        if (name == "wood" or bare) and whole.seen(x, y, z, name, lit):
            p.dot(x, y, z, "wood", lit)
            p.cast(x, y - 1, z)
    return p


def site(whole: Cells, seed: int, tent=False) -> Plot:
    k = Wreck(whole, seed)
    if tent or not whole.roofs:
        return poles(k)
    if not k.walled.any():
        # On stilts: its walls begin where its floor is.
        k.walled = k.house.copy()
    walls = eaves_line(k)
    for (i, j, z), (name, lit) in list(k.faces.items()):
        if name in LIGHTS:
            k.faces[i, j, z] = ("black", 0.42)
    # They start at one end: the other half has its tiles already.
    columns = np.flatnonzero(k.house.any(0))
    west = k.roll(31) < 0.5
    half = (columns[-1] - columns[0] + 1) / 2
    for (i, j), (z, base, name, lit) in list(whole.roofs.items()):
        if not k.house[j, i]:
            continue
        far = i - columns[0] if west else columns[-1] - i
        if name not in PITCHED:
            # A flat roof is poured again, over its joists.
            if k.walled[j, i] and far < half:
                joist = not k.edge(i, j) and far % 3 == 1
                k.roofs[i, j] = (z, base, "wood", 0.5) if joist else (z, base, "concrete", min(0.8, lit + 0.12))
        elif far < half - 2:
            # Boarded, not tiled yet.
            k.roofs[i, j] = (z, base, "wood", 0.36 if far % 4 == 3 else min(0.8, lit + 0.24))
        elif far < half + 1:
            if int(far - half + 8) % 3 == 1:
                k.roofs[i, j] = (z, base, "wood", min(0.7, lit + 0.1))
            elif k.walled[j, i]:
                k.high[j, i] = max(1, min(int(walls[j, i]), z - 1))
                k.roofs[i, j] = (z, base, "black", 0.4)
            else:
                del k.roofs[i, j]
                k.high[j, i] = 0
    for (i, j, z), (name, lit) in list(k.faces.items()):
        # The steps of the roof, seen from the south.
        far = i - columns[0] if west else columns[-1] - i
        if name in PITCHED - {"wood"} and far < half + 1 and z >= walls[j, i]:
            k.faces[i, j, z] = ("wood", 0.36 if far % 4 == 3 else min(0.8, lit + 0.2))
    scaffold(k, walls, west)
    return k.drawn()


def scaffold(k: Wreck, walls, west=True) -> None:
    """Poles and planks before the south wall."""
    whole = k.whole
    front = {}
    for i in range(whole.w):
        rows = [j for j in range(whole.d) if k.walled[j, i]]
        if rows:
            front[i] = (rows[-1], int(walls[rows[-1], i]))
    if not front:
        return
    first, last = min(front), max(front)
    for i, (j, tall) in front.items():
        pole = (i - first) % 4 == 0 or i == last
        far = i - first if west else last - i
        for z in range(tall + 2):
            plank = z > 0 and z % 4 == 3
            if pole:
                k.over.append((i, j + 2, z + 1, "wood", 0.5 if z % 2 else 0.38))
            elif plank and z <= tall and (last - first < 8 or far * 2 <= last - first + 1):
                k.over.append((i, j + 2, z + 1, "hay", 0.62))
    # New timber and bricks beside the door.
    i = first + 1 if west else last - 3
    j = front[first if west else last][0]
    for x in range(3):
        k.over.append((i + x, j + 2, 0, "hay", 0.6))
        k.over.append((i + x, j + 2, 1, "hay", 0.74))


def dug(whole: Cells, state: str) -> Plot:
    """A house in the ground has no roof to lose: its pit falls in."""
    p = whole
    heaps = {"hurt": ((4.5, 4.5, 2.2),), "ruin": ((4.5, 5, 3.4), (11.5, 7.5, 3.6), (8, 3.5, 2.4)), "site": ((11.5, 8, 2.2),)}
    for x, y, r in heaps[state]:
        far = np.hypot((p.x - x) * 0.8, p.y - y) / r
        lit = np.where(p.x + p.y < x + y, 0.6, 0.36) - (0.3 if state == "ruin" else 0)
        p.solid(far <= 1, np.round((1 - far) * 1.8), 0, "wall2", "wall2", light=lit, shadow=False)
    if state == "site":
        for z in range(7):
            p.dot(5, 9, z, "wood", 0.34)
            p.dot(7, 9, z, "wood", 0.5)
            if z % 2:
                p.dot(6, 9, z, "hay", 0.6)
    return p


def snow_walls(whole: Cells) -> Plot:
    """An igloo going up: its first rings of blocks, open to the sky."""
    k = Wreck(whole, 0)
    for (i, j), (z, base, name, lit) in list(whole.roofs.items()):
        if z > 2:
            k.high[j, i] = 2 if k.edge(i, j) or whole.high[j, i] == 3 else 0
            k.roofs[i, j] = (z, base, "white", 0.72 if k.high[j, i] else 0.1)
    return k.drawn()


#: Covers on poles: nobody puts scaffolding before them.
TENTS = {"yurt", "chum", "camp", "blacktent"}
#: White under a dark roof: nothing but soot makes a darker ruin of them.
ASHES = {"eastern": 0.4, "hut": 0.4, "huts": 0.4, "home": 0.7}
#: Whose first roll of the dice made an odd picture.
AGAIN = {"bothy": 5}


def harmed(name: str, model):
    """The three pictures of one house, as entries of the atlas."""
    seed = sum(ord(c) * (i + 3) for i, c in enumerate(name)) + AGAIN.get(name, 0)
    out = []
    for state in STATES:

        def drawn(f=0, state=state):
            whole = cells_of(model)
            if name == "matmata":
                return dug(whole, state)
            if state == "site":
                return snow_walls(whole) if name == "igloo" else site(whole, seed, name in TENTS)
            return ruin(whole, seed, ASHES.get(name, 1.0)) if state == "ruin" else hurt(whole, seed)

        out.append((f"{name}~{state}", drawn, 1))
    return out


def wisp(f=0) -> Plot:
    """What still smoulders under some ruins, while the war is on."""
    p = Plot(7, 5, 20)
    p.outline = False
    place_works.smoke(p, 2, 1, 2, f, n=4, wide=0.68, material="soot", light=0.5)
    return p
