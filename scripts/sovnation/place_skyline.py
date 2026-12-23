"""The skyscrapers of the great cities, the third stage of a city
(places/Stages.ts): twice as high as anything a smaller one has, and of an
outline of their own in each part of the world (Styles.ts, `skyline`)."""

import math

from place_kit import Plot, both, windows
from place_town import _curtain as _glazing


def _curtain(x0, w):
    """A wall of glass where many work late."""
    pane = _glazing(x0, w)

    def front(x, z):
        return ("window", 0.6) if z % 3 == 1 and (x * 5 + z * 3) % 11 < 3 else pane(x, z)

    return front


def _floors(material="glass", rib="stone", every=2, low=0, lit=5):
    """Ribs from the street to the sky, lit panes between them."""

    def front(x, z):
        if z < low + 2:
            return ("door", 0.4) if x % 3 == 1 else (rib, 0.4)
        if x % every == 0 and every > 1:
            return rib, 0.52
        if z % 3 == 2:
            return rib, 0.36
        return ("window", 0.55) if (x * 5 + z * 3) % 7 < 7 - lit else (material, 0.4)

    return front


def _lamp(f):
    return "lamp" if f == 0 else None


# -------------------------------------------------------------------- Europe


def shard(f=0):
    """A splinter of glass, sharp to the top."""
    p = Plot(15, 13, 72)
    h = 48
    pane = _curtain(0, 15)
    for z in range(0, h, 3):
        k = z / h
        m = int(round(6.4 * k))
        w, d = 15 - 2 * m, max(2, 12 - int(round(10 * k)))
        p.box(m, (12 - d) // 2, z, w, d, 3, "glass", "glass", light=0.72, front=lambda x, q, m=m, w=w: ("white", 0.75) if x == m else (("glass", 0.24) if x >= m + w * 0.62 else pane(x, q)))
    p.mast(7, 5, h, 4, "white", _lamp(f))
    return p


def gherkin(f=0):
    """A round tower, fuller at its middle, in a net of steel."""
    p = Plot(13, 13, 56)
    h = 36
    for z in range(0, h, 2):
        k = z / h
        r = 4.6 + 1.7 * math.sin(math.pi * min(1, k * 1.15 + 0.08)) if k < 0.72 else 6.0 * math.sqrt(max(0.02, 1 - ((k - 0.66) / 0.36) ** 2))
        p.round(6.5, 6.5, z, r, 2, "glass", "glass", front=lambda x, q: ("white", 0.72) if (x * 2 + q) % 12 < 2 else ("navy" if (x * 2 + q) % 12 < 5 else ("window" if (x + q) % 5 == 0 else None)))
    p.mast(6, 6, h, 3, "white", _lamp(f))
    return p


# --------------------------------------------------------- Maghreb and Orient


def needle(f=0):
    """Three wings that stop one after the other, and a needle: the highest."""
    p = Plot(17, 13, 84)
    skin = lambda x, z: ("glass", 0.42) if x % 2 else (("window", 0.5) if (x + z) % 5 == 0 else None)
    for x, y, w, d, h in ((0, 4, 17, 6, 12), (2, 2, 13, 9, 22), (4, 3, 9, 7, 32), (5, 3, 7, 6, 41), (6, 4, 5, 4, 50), (7, 4, 3, 3, 57)):
        p.box(x, y, 0, w, d, h, "white", "steel", front=skin)
    p.mast(8, 5, 57, 9, "steel", _lamp(f))
    return p


def crescent(f=0):
    """A sail of glass between two ribs of white, a crescent at its head."""
    p = Plot(15, 11, 66)
    h = 40
    pane = _curtain(1, 13)
    for z in range(0, h, 2):
        k = z / h
        w = max(3, int(round(14 * math.sqrt(1 - k * 0.92))))
        p.box(0, 1, z, w, 8, 2, "white", "glass", light=0.7, front=lambda x, q, w=w: ("white", 0.8) if x == 0 or x == w - 1 else (("gold", 0.6) if q % 12 == 10 else pane(x, q)))
    p.mast(1, 4, h, 8, "white")
    for dx, dz in ((0, 0), (-1, 1), (-1, 2), (0, 3), (1, 0), (1, 3)):
        p.dot(2 + dx, 5, h + 9 + dz, "gold", 0.8)
    p.dot(1, 5, h + 8, "lamp" if f == 0 else "gold", 0.7)
    return p


def globe(f=0):
    """The tower of Tunis: white ribs, blue glass, and a globe on its head."""
    p = Plot(13, 13, 66)
    skin = lambda x, z: ("white", 0.62) if x % 3 == 0 else (("window", 0.5) if (x + z * 2) % 7 == 0 else ("sky", 0.4 if z % 3 else 0.28))
    p.box(0, 1, 0, 13, 11, 5, "white", "white", front=lambda x, z: ("door", 0.4) if z < 4 and x % 3 else None)
    p.box(2, 2, 5, 9, 8, 29, "white", "white", front=skin)
    for x in (2, 10):
        p.box(x, 9, 34, 1, 1, 6, "white", "white")
        p.box(x, 3, 34, 1, 1, 6, "white", "white")
    p.ball(6, 8, 33, 4, "sky", "white")
    p.mast(6, 6, 41, 6, "gold", _lamp(f))
    return p


# ------------------------------------------------------- Russia and the steppe


def sister(f=0):
    """A wedding cake of stone, wings to both sides, a star on its spire."""
    p = Plot(23, 13, 72)
    ribs = _floors("window", "stone", 2, 0, 4)
    p.box(0, 3, 0, 23, 8, 11, "flat", "stone", front=ribs)
    for x in (0, 18):
        p.box(x, 2, 11, 5, 6, 5, "flat", "stone", front=ribs)
        p.cone(x + 2.5, 5, 16, 2.6, 5, "copper")
    p.box(5, 2, 11, 13, 8, 14, "flat", "stone", front=ribs)
    for x in (5, 16):
        p.cone(x + 1, 8.5, 25, 1.5, 4, "copper")
    p.box(8, 3, 25, 7, 5, 9, "flat", "stone", front=ribs)
    p.box(9, 4, 34, 5, 4, 4, "stone", "stone", front=windows(10, 35, 2, 9, 2))
    p.cone(11.5, 6, 38, 2.6, 9, "copper")
    p.mast(11, 5, 46, 3, "gold")
    for dx, dz in ((0, 2), (-1, 1), (0, 1), (1, 1), (-1, -1), (1, -1), (0, 0)):
        p.dot(11 + dx, 6, 50 + dz, "red" if f == 0 else "fire", 0.72)
    return p


def twist(f=0):
    """A tower that turns as it climbs, in copper glass."""
    p = Plot(13, 13, 62)
    h = 42
    for z in range(0, h, 2):
        a = z / h * math.pi * 0.75 + 0.3
        c, s = math.cos(a), math.sin(a)
        u, v = p.x + 0.5 - 6.5, p.y + 0.5 - 6.5
        r = 5.0 - 1.5 * z / h
        mask = (abs(u * c + v * s) <= r) & (abs(v * c - u * s) <= r)
        edge = int(6 + math.sin(a * 2) * 3)
        p.solid(mask, z + 2, z, "roof2", "glass", light=0.62, front=lambda x, q, edge=edge: ("sky", 0.72) if x < edge else (("window", 0.5) if (x + q) % 5 == 0 else ("navy", 0.5) if q % 4 < 2 else ("glass", 0.3)))
    p.mast(6, 6, h, 5, "steel", _lamp(f))
    return p


# ---------------------------------------------------------------------- Asia


def bamboo(f=0):
    """Eight storeys that open like bamboo, one out of the other."""
    p = Plot(15, 13, 78)
    p.box(0, 1, 0, 15, 11, 7, "flat", "jade", front=_floors("jade", "stone", 3, 0, 5))
    z = 7
    for k in range(7):
        for step, m in ((0, 3), (3, 1)):
            p.box(m, m, z + step, 15 - 2 * m, 13 - 2 * m, 3 if step == 0 else 2, "jade", "jade", light=0.7, front=lambda x, q, z=z: ("gold", 0.6) if q == z + 4 else (("window", 0.55) if (x * 3 + q) % 5 == 0 else ("jade", 0.3 if x % 2 else 0.44)))
        z += 5
    p.box(5, 4, z, 5, 5, 4, "stone", "jade")
    p.box(6, 5, z + 4, 3, 3, 4, "stone", "jade")
    p.mast(7, 6, z + 8, 7, "gold", _lamp(f))
    return p


def pearl(f=0):
    """Pearls on a spire, on three legs."""
    p = Plot(17, 13, 74)
    for x0, x1 in ((1, 6), (15, 10)):
        for z in range(14):
            x = x0 + (x1 - x0) * z / 14
            p.dot(x, 9, z + 1, "white", 0.72 if x0 < 8 else 0.42)
            p.dot(x + 1, 9, z + 1, "steel", 0.4)
            p.cast(x, 8, z)
    p.box(4, 4, 0, 9, 7, 4, "white", "glass", front=windows(5, 1, 2, 9, 2))
    p.round(8.5, 7, 4, 2, 32, "white", "white", front=lambda x, z: "steel" if z % 4 == 3 else None)
    p.ball(8, 7, 12, 5.4, "bloom", "white")
    p.ball(8, 7, 32, 3.8, "bloom", "white")
    p.round(8.5, 7, 39, 1.2, 6, "white", "white")
    p.ball(8, 7, 44, 1.8, "bloom")
    p.mast(8, 6, 47, 9, "white", _lamp(f))
    return p


# ----------------------------------------------------- Africa and the tropics


def grove(f=0):
    """Gardens hang from every floor."""
    p = Plot(15, 12, 58)
    h = 36
    for z in range(0, h, 4):
        s = (z // 4) % 3
        p.box(2, 1, z, 11, 9, 4, "flat", "white", front=lambda x, q, z=z: ("white", 0.6) if q == z + 3 else (("window", 0.5) if (x + q) % 4 == 0 else ("glass", 0.36)))
        for i in range(3):
            x = (0, 5, 10)[(i + s) % 3] + (z // 4) % 2
            if i < 2:
                p.box(x, 9, z + 3, 5, 3, 1, "white", "white", shadow=False)
                for k in range(5):
                    p.dot(x + k, 11, z + 5, "leaf", 0.75 if k < 3 else 0.5)
                    p.dot(x + k, 12, z + 5 - (k % 2), "leaf2" if k % 2 else "leaf", 0.5)
    p.box(4, 3, h, 7, 5, 1, "grass", "white")
    for x, y in ((5, 5), (9.5, 6)):
        p.dome(x, y, h + 1, 2, "leaf")
    p.mast(12, 4, h, 7, "steel", _lamp(f))
    return p


def drum(f=0):
    """A tower like a drum, sun screens all round, a crown of light."""
    p = Plot(15, 15, 64)
    p.round(7.5, 7.5, 0, 7, 5, "flat", "wall", front=lambda x, z: "door" if z < 3 and x % 3 == 0 else None)
    p.round(7.5, 7.5, 5, 5.3, 32, "flat", "wall2", front=lambda x, z: "window" if z % 3 and x % 2 else ("barn" if z % 12 == 0 else None))
    p.round(7.5, 7.5, 37, 6.4, 4, "barn", "gold", front=lambda x, z: "barn" if x % 2 else None)
    p.cone(7.5, 7.5, 41, 5, 5, "barn")
    p.mast(7, 7, 45, 6, "steel", _lamp(f))
    return p


# -------------------------------------------------------------- the Americas


def empire(f=0):
    """Setbacks of stone up to a mast: the one of all the films."""
    p = Plot(17, 13, 84)
    ribs = lambda x, z: (("window", 0.55) if (x * 3 + z * 5) % 11 == 0 else ("glass", 0.3)) if x % 2 and z % 3 != 2 else None
    p.box(0, 1, 0, 17, 11, 8, "stone", "stone", front=ribs)
    p.box(2, 2, 8, 13, 9, 9, "stone", "stone", front=ribs)
    p.box(4, 3, 17, 9, 7, 22, "stone", "stone", front=ribs)
    p.box(5, 4, 39, 7, 5, 6, "stone", "stone", front=ribs)
    p.box(6, 4, 45, 5, 4, 4, "steel", "stone", front=lambda x, z: ("gold", 0.6) if x % 2 == 0 else None)
    p.cone(8.5, 6, 49, 2.4, 5, "steel")
    p.mast(8, 5, 53, 8, "steel", _lamp(f))
    return p


def bundle(f=0):
    """Nine black shafts bound together, each stopping at its own height."""
    p = Plot(16, 13, 72)
    skin = lambda x, z: (("window", 0.6) if (x * 7 + z * 3) % 9 == 0 else ("slate", 0.34)) if z % 9 != 8 else ("black", 0.3)
    for x, y, h in ((0, 0, 34), (5, 0, 46), (10, 0, 28), (0, 4, 24), (5, 4, 46), (10, 4, 38), (0, 8, 15), (5, 8, 30), (10, 8, 20)):
        p.box(x, y, 0, 5, 4, h, "slate", "slate", front=skin, light=0.6)
    for x in (6, 8):
        p.mast(x, 4, 46, 10, "white", _lamp((f + x // 2) % 2))
    return p


SKYLINE = [
    ("shard", shard, 2),
    ("gherkin", gherkin, 2),
    ("needle", needle, 2),
    ("crescent", crescent, 2),
    ("globe", globe, 2),
    ("sister", sister, 2),
    ("twist", twist, 2),
    ("bamboo", bamboo, 2),
    ("pearl", pearl, 2),
    ("grove", grove, 2),
    ("drum", drum, 2),
    ("empire", empire, 2),
    ("bundle", bundle, 2),
]
