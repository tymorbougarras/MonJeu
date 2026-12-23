"""Farms as they are enlarged (places/Stages.ts): the great farm and the estate
of each part of the world, after the farmyards of place_works.py. What makes a
region's farm known stays and grows: the barns and silos of the plains, the
swept roofs of the east, the round huts of Africa. Each stage has its own
outline: a farm is low, a great farm has one high thing, an estate several.
"""

import math

from place_kit import Plot, both, door, windows
from place_works import _beast, _fence, owned


def _barn(p, x, y, w, d, h, rise, *, along="x", roof="barn", wall="wood"):
    """A great barn: white frames round its cross-braced doors."""
    a = x + w // 2 - 3

    def front(i, z):
        if z < 5 and i in (a, a + 5):
            return "white", 0.5
        if z == 4 and a < i < a + 5:
            return "white", 0.5
        if z < 4 and a < i < a + 5:
            return ("white", 0.42) if i - a - 1 == z or a + 4 - i == z else ("door", 0.3)
        return None

    p.box(x, y, 0, w, d, h, roof, wall, front=front)
    p.gable(x, y, h, w, d, rise, roof, wall, along=along, over=1)


def _silo(p, x, y, r, h, body="white", cap="steel"):
    p.round(x, y, 0, r, h, "steel", body, front=lambda i, z: "steel" if z % 4 == 3 else None)
    p.dome(x, y, h, r, cap)


def _palm(p, x, y, h):
    for z in range(h):
        p.dot(x, y, z + 1, "wood", 0.5)
        p.cast(x, y, z)
    for dx, dz in ((-3, -1), (-2, 1), (0, 2), (2, 1), (3, -1), (-1, 1), (1, 1), (-2, 0), (2, 0)):
        p.dot(x + dx, y, h + dz, "leaf2", 0.7 if dx < 1 else 0.45)


def _house(p, x, y, w, d, h, rise, roof="roof", wall="wall", along="x", step=2):
    p.box(x, y, 0, w, d, h, roof, wall, front=both(door(x + w // 2), windows(x + 1, 2, step, 3)))
    p.gable(x, y, h, w, d, rise, roof, wall, along=along)


# --------------------------------------------------------------- the plains


def farm2(f=0):
    """Two barns, a row of silos as high as a church."""
    p = Plot(33, 18, 40)
    for x, h in ((3.5, 22), (8.5, 19), (13, 15)):
        _silo(p, x, 4, 2.4, h)
    p.box(3, 3, 24, 11, 1, 1, "steel", "steel")
    _barn(p, 17, 1, 15, 10, 7, 5)
    _barn(p, 13, 9, 9, 7, 5, 4, along="y")
    _house(p, 0, 9, 10, 7, 5, 3)
    p.box(1, 11, 7, 1, 1, 3, "brick", "brick")
    for x, y in ((25, 13), (28, 14), (26, 11), (30, 12)):
        p.box(x, y, 0, 2, 2, 2, "hay", "hay", rim=0.14)
    return p


def farm3(f=0):
    """An elevator that holds the wheat of a whole country, barns, a manor."""
    p = Plot(38, 20, 54)
    # The elevator.
    for x in (4, 9, 14):
        p.round(x, 3, 0, 2.9, 25, "concrete", "white", front=lambda i, z: "steel" if z % 6 == 5 else None)
    for x in (4, 9, 14):
        p.round(x, 7.5, 0, 2.9, 25, "concrete", "white", front=lambda i, z: "steel" if z % 6 == 5 else None)
    p.box(2, 2, 25, 15, 5, 5, "steel", "white", front=lambda i, z: ("window", 0.5) if z == 27 and i % 3 == 0 else None)
    p.box(6, 3, 30, 7, 4, 6, "barn", "white", front=lambda i, z: ("barn", 0.5) if z in (32, 33) else None)
    p.gable(6, 3, 36, 7, 4, 2, "barn", "white", along="x")
    _barn(p, 20, 0, 17, 10, 8, 6)
    _silo(p, 35.5, 12, 2, 13)
    # The manor.
    p.box(1, 11, 0, 14, 7, 7, "roof", "white", front=both(door(8, 3), windows(2, 2, 2, 3)))
    p.hip(0, 10, 7, 16, 9, 4, "roof", "white")
    p.box(6, 14, 7, 5, 4, 2, "roof", "white")
    _barn(p, 18, 10, 11, 8, 5, 4, along="y")
    for x, y in ((31, 17), (34, 17), (32, 15)):
        p.box(x, y, 0, 2, 2, 2, "hay", "hay", rim=0.14)
    return p


# --------------------------------------------------------- the Mediterranean


def mas2(f=0):
    """A long house round its yard, a square tower, cypresses."""
    p = Plot(33, 18, 36)
    p.box(5, 1, 0, 23, 6, 6, "roof", "wall", front=windows(7, 3, 3, 9))
    p.gable(5, 1, 6, 23, 6, 3, "roof", "wall", along="x", over=1)
    p.box(4, 7, 0, 6, 9, 5, "roof", "wall2", front=both(door(6, 3, 2, "barn"), windows(4, 3, 5, 9)))
    p.gable(4, 7, 5, 6, 9, 3, "roof", "wall2", along="y")
    p.box(20, 2, 0, 7, 7, 17, "roof", "wall", front=both(windows(21, 5, 2, 5, 2), door(23, 3, 1, "barn")))
    p.hip(19, 1, 17, 9, 9, 3, "roof", "wall")
    p.round(15, 12.5, 0, 2.2, 2, "water", "stone")
    for x, y in ((12, 16), (18, 16), (21, 14)):
        p.dot(x, y, 1, "brick", 0.6)
        p.dot(x, y, 2, "brick", 0.8)
    for x, y, h in ((1.8, 5, 13), (1.8, 14, 11), (30.5, 6, 14), (30.5, 15, 12)):
        p.fir(x, y, h, 1.8, "leaf2")
    return p


def mas3(f=0):
    """The estate of a great family: a villa between two towers, its steps, its
    fountain, an alley of cypresses."""
    p = Plot(38, 20, 48)
    p.box(7, 1, 0, 24, 8, 11, "roof", "wall", front=both(windows(9, 2, 3, 4, 2), lambda x, z: ("stone", 0.6) if z == 5 else None))
    p.hip(6, 0, 11, 26, 10, 4, "roof", "wall")
    for x in (3, 27):
        p.box(x, 2, 0, 8, 8, 20, "roof", "wall", front=both(windows(x + 2, 3, 3, 5, 2), lambda i, z: ("stone", 0.6) if z in (5, 15) else None))
        p.hip(x - 1, 1, 20, 10, 10, 4, "roof", "wall")
        p.mast(x + 3, 5, 24, 3, "gold")
    p.box(14, 7, 0, 10, 3, 8, "stone", "stone", front=lambda x, z: ("door", 0.3) if z < 5 and x % 3 == 0 else ("stone", 0.56))
    p.gable(14, 6, 8, 10, 4, 3, "roof", "stone", along="y")
    for k in range(3):
        p.box(15 - k, 10 + k, 0, 8 + 2 * k, 1, 3 - k, "stone", "stone")
    p.round(19, 16, 0, 2.8, 2, "water", "stone")
    p.mast(18, 15, 1, 3 + f % 2, "white")
    for x, y, h in ((1.5, 8, 15), (1.5, 16, 12), (36.5, 8, 15), (36.5, 16, 12), (10, 18, 9), (28, 18, 9)):
        p.fir(x, y, h, 1.8, "leaf2")
    return p


# ---------------------------------------------------------------- the north


def homestead2(f=0):
    """Two log barns, a high hay tower of boards, firs."""
    p = Plot(33, 18, 38)
    p.fir(2.5, 4, 12, 2.8, "leaf2")
    p.box(6, 1, 0, 17, 8, 2, "stone", "stone")
    p.box(6, 1, 2, 17, 8, 5, "barn", "wood", front=both(
        lambda x, z: ("hay", 0.6) if 12 < x < 17 and z in (4, 5) else None,
        lambda x, z: ("wood", 0.3) if z % 2 else None))
    p.gable(6, 1, 7, 17, 8, 6, "barn", "wood", along="x", over=1)
    p.box(25, 2, 0, 6, 6, 17, "barn", "barn", front=both(lambda x, z: ("white", 0.55) if x in (25, 30) or z in (8, 16) else None, windows(27, 4, 2, 5, 2, material="white")))
    p.gable(25, 2, 17, 6, 6, 5, "roof2", "barn", along="y", over=1)
    p.box(1, 9, 0, 10, 7, 5, "roof", "wall2", front=both(door(5, 2, 1, "white"), windows(1, 2, 2, 9)))
    p.gable(1, 9, 5, 10, 7, 4, "roof", "wall2", along="x")
    p.box(8, 11, 8, 1, 1, 4, "stone", "stone")
    p.round(16, 14, 0, 1.6, 2, "water", "stone")
    for k in range(3):
        p.box(22, 12 + k, 0, 6 - k, 1, 1 + k, "wood", "wood")
    p.fir(31, 14, 9, 2.4, "leaf2")
    return p


def homestead3(f=0):
    """The manor of the north: white boards and a copper lantern, red barns to
    both sides, two hay towers."""
    p = Plot(38, 20, 50)
    for x in (2, 29):
        p.box(x, 1, 0, 7, 6, 21, "barn", "barn", front=both(lambda i, z, x=x: ("white", 0.55) if i in (x, x + 6) or z in (10, 20) else None, windows(x + 2, 4, 2, 6, 2, material="white")))
        p.gable(x, 1, 21, 7, 6, 6, "roof2", "barn", along="y", over=1)
    p.box(9, 1, 0, 20, 8, 10, "roof2", "white", front=both(door(18, 4, 2, "barn"), windows(10, 2, 2, 4, 2)))
    p.hip(8, 0, 10, 22, 10, 5, "roof2", "white")
    p.box(16, 6, 0, 6, 4, 13, "roof2", "white", front=both(door(18, 4, 2, "barn"), windows(17, 7, 2, 9, 2)))
    p.gable(16, 5, 13, 6, 5, 4, "roof2", "white", along="y")
    p.round(19, 5, 15, 2.2, 5, "white", "white", front=lambda x, z: "window" if x % 2 else None)
    p.dome(19, 5, 20, 2.4, "copper", flat=1.2)
    p.mast(18, 4, 24, 4, "gold")
    _barn(p, 0, 10, 11, 8, 6, 5)
    _barn(p, 27, 10, 11, 8, 6, 5)
    p.round(19, 15, 0, 2, 2, "water", "stone")
    p.fir(13.5, 17, 8, 2.2, "leaf2")
    p.fir(24.5, 17, 8, 2.2, "leaf2")
    return p


# ------------------------------------------------------------- the far east


def _swept(p, x, y, z, w, d, rise, over=2):
    """A roof whose corners turn up."""
    p.hip(x - over, y - over + 1, z, w + 2 * over, d + 2 * over - 1, rise, "roof", "wood")
    for i in (x - over, x + w + over - 1):
        p.dot(i, y + d + over, z + 2, "roof", 0.8)


def _paper(x, z):
    return ("wall", 0.55) if z % 4 in (1, 2) and x % 3 else None


def ricefarm2(f=0):
    """The hall of a village head, a rice store of three roofs, sheaves."""
    p = Plot(33, 18, 40)
    p.box(4, 3, 0, 17, 7, 5, "roof", "wood", front=both(_paper, lambda x, z: ("barn", 0.4) if x in (4, 12, 20) else None))
    _swept(p, 4, 3, 5, 17, 7, 5)
    p.gable(7, 4, 9, 11, 4, 2, "roof", "barn", along="x")
    # The store.
    p.box(24, 2, 0, 8, 7, 2, "stone", "stone")
    for z, m, h in ((2, 0, 5), (9, 1, 4), (15, 2, 4)):
        p.box(24 + m, 2 + m, z, 8 - 2 * m, 7 - 2 * m, h, "roof", "wall", front=both(lambda x, k, m=m: ("barn", 0.45) if x in (24 + m, 31 - m) else None, windows(26, z + 1, 2, 9, 2, material="wood")))
        _swept(p, 24 + m, 2 + m, z + h, 8 - 2 * m, 7 - 2 * m, 3, 2)
    p.mast(27, 5, 22, 3, "gold")
    for x in (1, 6):
        for z in range(3):
            p.dot(x, 17, z, "wood", 0.3)
    p.box(0, 12, 3, 8, 5, 3, "barn", "wall", front=windows(1, 5, 2, 9, material="wood"))
    p.gable(0, 12, 6, 8, 5, 3, "barn", "wall", along="x")
    for x in range(12, 31, 4):
        p.cone(x + 0.5, 15.5, 0, 2, 4, "hay")
    return p


def ricefarm3(f=0):
    """The seat of a lord of the rice: two halls, a tower of four roofs, a
    red gate, a pond."""
    p = Plot(38, 20, 54)
    for z, m, h in ((2, 0, 6), (10, 1, 5), (17, 2, 5), (24, 3, 4)):
        w, d = 13 - 2 * m, 10 - 2 * m
        if m == 0:
            p.box(12, 0, 0, 14, 11, 2, "stone", "stone")
        p.box(12 + m, 1 + m, z, w, d, h, "roof", "wall", front=both(lambda x, k, m=m: ("barn", 0.45) if (x - 12 - m) % 4 == 0 else None, windows(14, z + 2, 2, 9, 2, material="wood")))
        _swept(p, 12 + m, 1 + m, z + h, w, d, 3, 3)
    p.mast(18, 5, 31, 5, "gold")
    for x in (0, 26):
        p.box(x + 1, 6, 0, 10, 7, 5, "roof", "wood", front=both(_paper, lambda i, z, x=x: ("barn", 0.4) if (i - x) % 5 == 1 else None))
        _swept(p, x + 1, 6, 5, 10, 7, 5, 1)
    p.box(9, 14, 0, 5, 5, 1, "water", "stone")
    p.box(24, 14, 0, 5, 5, 1, "water", "stone")
    for x in (15, 22):
        for z in range(7):
            p.dot(x, 19, z, "red", 0.62)
            p.dot(x + 1, 19, z, "red", 0.4)
    for x in range(13, 26):
        p.dot(x, 19, 8, "roof", 0.7)
        p.dot(x, 19, 7, "red", 0.5)
    p.dot(12, 19, 9, "roof", 0.8)
    p.dot(26, 19, 9, "roof", 0.8)
    for x in (2.5, 7, 31.5, 36):
        p.cone(x, 17.5, 0, 2, 4, "hay")
    return p


# ------------------------------------------------------------------- Africa


def _round_hut(p, x, y, r, h, rise, wall="wall"):
    p.round(x, y, 0, r - 0.4, h, wall, wall, front=lambda i, z: "barn" if i == int(x) and z < h - 1 else ("white" if z == h - 1 and i % 2 else None))
    p.cone(x, y, h, r + 1, rise, "roof")


def _store(p, x, y, r, h):
    """A granary of mud on its legs, under a hat of thatch."""
    for dx in (-1, 1):
        p.dot(x + dx - 0.5, y + 1, 1, "wood", 0.3)
    p.round(x, y, 2, r, h, "wall2", "wall2", front=lambda i, z: "barn" if z == h - 1 and i == int(x) else None)
    p.cone(x, y, 2 + h, r + 1, int(r * 1.8), "barn")


def kraal2(f=0):
    """The chief's hut, high granaries, a larger herd."""
    p = Plot(33, 18, 32)
    _round_hut(p, 16, 5.5, 5, 6, 9)
    for x, y in ((5, 4), (27.5, 4)):
        _store(p, x, y, 2.4, 9)
    _round_hut(p, 4, 12, 3, 4, 4)
    _round_hut(p, 29, 12.5, 3, 4, 4)
    _fence(p, 8, 10, 17, 8)
    for x, y, c, h in ((10, 13, "barn", "white"), (16, 12, "wood", "white"), (12, 15, "white", "wood"), (18, 15, "barn", "wood"), (21, 13, "white", "barn")):
        _beast(p, x, y, c, h)
    return p


def kraal3(f=0):
    """A royal court: a great house of thatch, a ring of towers of mud."""
    p = Plot(38, 20, 44)
    for x, y, h in ((5, 4, 15), (33, 4, 15), (11, 3, 11), (27, 3, 11)):
        _store(p, x, y, 2.5, h)
    # The great house: two storeys of thatch.
    p.round(19, 8, 0, 7, 7, "wall", "wall", front=lambda i, z: "barn" if 17 <= i <= 20 and z < 5 else ("white" if z == 6 and i % 2 else ("wall2" if i % 4 == 0 else None)))
    p.cone(19, 8, 7, 8.4, 12, "roof")
    p.round(19, 8, 15, 2.4, 4, "wall", "wall2")
    p.cone(19, 8, 18, 3.4, 7, "roof")
    _round_hut(p, 4.5, 12, 3.4, 5, 5)
    _round_hut(p, 33.5, 12, 3.4, 5, 5)
    _fence(p, 9, 14, 20, 6)
    for x, y, c, h in ((11, 17, "barn", "white"), (16, 16, "wood", "white"), (21, 17, "white", "wood"), (25, 16, "barn", "wood")):
        _beast(p, x, y, c, h)
    for x in (2, 35):
        p.tree(x + 0.5, 18, 2.2, "leaf", 3)
    return p


# --------------------------------------------------------------- the steppe


def ranch2(f=0):
    """The khan's white tent, a wind pump, two pens."""
    from place_world import _tent

    p = Plot(33, 18, 32)
    _tent(p, 15, 7, 6, 5, "barn")
    _tent(p, 5, 5, 4, 3, "barn")
    # The pump.
    for z in range(18):
        s = 2 - z // 7
        p.dot(26 - s, 6, z + 1, "steel", 0.7)
        p.dot(26 + s, 6, z + 1, "steel", 0.42)
        if z % 4 == 0:
            p.dot(26, 6, z + 1, "steel", 0.5)
        p.cast(26, 5, z)
    a = f * math.pi / 12
    for k in range(6):
        b = a + k * math.pi / 3
        for r in (1, 2, 3, 4):
            p.dot(26 + math.cos(b) * r, 6, 20 + math.sin(b) * r, "white" if k % 2 else "red", 0.7)
    p.box(29, 5, 0, 3, 3, 2, "water", "wood")
    for x in (22, 25):
        p.box(x, 10, 0, 3, 2, 2, "hay", "hay", rim=0.14)
    _fence(p, 1, 10, 19, 8)
    for x, y, c, h in ((3, 13, "barn", "black"), (9, 12, "wood", "black"), (6, 15, "white", "steel"), (13, 15, "barn", "black"), (15, 13, "black", "black")):
        _beast(p, x, y, c, h)
    return p


def ranch3(f=0):
    """A court of tents round the tallest, banners, a hall of logs, herds."""
    from place_world import _tent

    p = Plot(38, 20, 44)
    p.box(24, 1, 0, 13, 7, 8, "barn", "wood", front=both(lambda x, z: ("wood", 0.3) if z % 2 else None, windows(26, 3, 3, 9, 2), door(30, 4, 2)))
    p.gable(24, 1, 8, 13, 7, 6, "barn", "wood", along="x", over=1)
    for x in (24, 36):
        p.dot(x, 8, 15, "gold", 0.7)
    _tent(p, 12, 8, 8, 8, "gold")
    p.round(12, 7, 15, 1.6, 2, "gold", "gold")
    p.mast(11, 6, 17, 5, "gold")
    for x in (1, 22):
        p.mast(x, 5, 0, 27, "wood")
        for z in range(11):
            p.dot(x + 1, 6, 26 - z, "gold", 0.7)
            p.dot(x + 2, 6, 26 - z, "barn", 0.55)
            p.dot(x + 3, 6, 26 - z, "barn", 0.4)
    _tent(p, 26, 13, 4, 3, "barn")
    _tent(p, 34, 12, 4, 3, "barn")
    _fence(p, 1, 14, 21, 6)
    for x, y, c, h in ((3, 17, "barn", "black"), (8, 16, "wood", "black"), (12, 17, "white", "steel"), (17, 16, "barn", "black")):
        _beast(p, x, y, c, h)
    return p


# ------------------------------------------------------------ the Americas


def _bells(p, x, y, z, h, wall="white"):
    """A white tower with its bell."""
    p.box(x, y, z, 5, 5, h, wall, wall, front=lambda i, k: ("gold", 0.6) if i == x + 2 and k in (z + h - 4, z + h - 3) else (("door", 0.34) if x < i < x + 4 and z + h - 5 <= k < z + h - 1 else (("stone", 0.5) if k == z + h - 6 else None)))
    p.hip(x - 1, y - 1, z + h, 7, 7, 3, "roof", wall)
    p.mast(x + 2, y + 1, z + h + 3, 2, "gold")


def _arcade(x0):
    return lambda x, z: (("door", 0.34) if z < 4 and (x - x0) % 4 else ("white", 0.5)) if z < 5 else (("barn", 0.6) if z == 5 else (("window", 0.42) if z == 7 and (x - x0) % 4 == 2 else None))


def hacienda2(f=0):
    """Arcades on two sides of the yard, a bell tower, palms."""
    p = Plot(33, 18, 38)
    p.box(3, 1, 0, 26, 6, 6, "roof", "white", front=_arcade(3))
    p.gable(3, 1, 6, 26, 6, 3, "roof", "white", along="x", over=1)
    _bells(p, 13, 2, 0, 19)
    p.box(24, 7, 0, 7, 9, 5, "roof", "white", front=_arcade(24))
    p.gable(24, 7, 5, 7, 9, 3, "roof", "white", along="y", over=0)
    _fence(p, 1, 11, 10, 6, "white")
    for x, y, c in ((3, 13, "wood"), (6, 15, "barn")):
        _beast(p, x, y, c, "white")
    p.round(17, 13, 0, 2.6, 1, "water", "stone")
    p.mast(16, 12, 1, 3, "white")
    _palm(p, 1.5, 8, 11)
    _palm(p, 22, 16, 9)
    return p


def hacienda3(f=0):
    """A palace of sugar or coffee: two bell towers, two floors of arcades, a
    fountain between the palms."""
    p = Plot(38, 20, 48)
    two = lambda x, z: _arcade(6)(x, z % 6) if z < 11 else None
    p.box(6, 1, 0, 26, 8, 12, "roof", "white", front=two)
    p.hip(5, 0, 12, 28, 10, 4, "roof", "white")
    p.box(14, 7, 0, 10, 3, 14, "white", "white", front=lambda x, z: ("door", 0.32) if z < 7 and 17 <= x <= 20 else (("gold", 0.6) if z == 10 and 18 <= x <= 19 else (("barn", 0.6) if z in (8, 13) else None)))
    p.gable(14, 6, 14, 10, 4, 5, "barn", "white", along="y")
    _bells(p, 2, 3, 0, 23)
    _bells(p, 31, 3, 0, 23)
    p.round(19, 15.5, 0, 3.2, 1, "water", "stone")
    p.round(19, 15.5, 1, 1.4, 2, "water", "stone")
    p.mast(18, 14, 3, 3 + f % 2, "white")
    for x, y, h in ((11, 17, 10), (27, 17, 10), (2, 18, 8), (36, 18, 8)):
        _palm(p, x, y, h)
    return p


# --------------------------------------------------------------- the desert


def _merlons(p, x, y, w, d, z, material="wall"):
    for i in range(x, x + w, 2):
        p.box(i, y, z, 1, 1, 1, material, material)
        p.box(i, y + d - 1, z, 1, 1, 1, material, material)


def oasis_farm2(f=0):
    """Two houses of mud, a tower that catches the wind, a walled garden."""
    p = Plot(33, 18, 36)
    p.box(2, 1, 0, 14, 8, 8, "wall", "wall", front=both(door(8, 4, 2, "barn"), lambda x, z: ("wood", 0.35) if z == 6 and x % 2 else None, windows(4, 3, 3, 9)))
    _merlons(p, 2, 1, 14, 8, 8)
    p.box(3, 2, 8, 6, 5, 14, "wall2", "wall2", front=lambda x, z: ("door", 0.25) if 16 <= z < 21 and x in (4, 6) else (("wood", 0.4) if z in (12, 15) and x % 2 else None))
    _merlons(p, 3, 2, 6, 5, 22, "wall2")
    for i in range(15):
        for z, l in ((1, 0.5), (2, 0.6), (3, 0.76 if i % 2 else 0.5)):
            p.dot(17 + i, 17, z, "wall", l)
    p.box(18, 10, 0, 13, 3, 1, "leaf", "leaf", rim=0.2)
    p.box(18, 13, 0, 13, 2, 0, "water", "water")
    p.box(0, 11, 0, 9, 6, 5, "wall2", "wall2", front=both(door(4, 3, 1, "barn"), lambda x, z: ("wood", 0.35) if z == 3 and x % 2 else None))
    a = f * math.pi / 8
    for k in range(20):
        b = a + k * math.pi / 10
        p.dot(13 + math.cos(b) * 3.6, 17, 4.4 + math.sin(b) * 3.6, "wood", 0.62 if k % 2 else 0.4)
        if k % 5 == 0:
            p.dot(13 + math.cos(b) * 2, 17, 4.4 + math.sin(b) * 2, "wood", 0.5)
    for x, y, h in ((19, 7, 10), (24, 5, 13), (29, 8, 9)):
        _palm(p, x, y, h)
    return p


def oasis_farm3(f=0):
    """A kasbah: four tapering towers round a high house, a pool, palms."""
    p = Plot(38, 20, 48)
    trim = lambda x, z: ("white", 0.55) if z % 8 == 6 and x % 2 else None
    p.box(9, 2, 0, 20, 9, 15, "wall", "wall", front=both(trim, windows(12, 9, 3, 9, 2), lambda x, z: ("barn", 0.4) if z < 6 and 17 <= x <= 20 else (("white", 0.6) if z == 6 and 16 <= x <= 21 else None)))
    _merlons(p, 9, 2, 20, 9, 15)
    p.dome(19, 6.5, 15, 4, "white", flat=1.1)
    p.mast(18, 5, 19, 3, "gold")
    for x, y, h in ((5, 0, 25), (27, 0, 25), (5, 7, 20), (27, 7, 20)):
        p.box(x, y, 0, 6, 5, h, "wall2", "wall2", front=both(trim, lambda i, z, x=x, h=h: ("door", 0.25) if h - 7 <= z < h - 3 and i in (x + 1, x + 4) else None))
        for i in (0, 2, 5):
            p.box(x + i, y + 4, h, 1, 1, 2, "wall2", "wall2")
            p.box(x + i, y, h, 1, 1, 2, "wall2", "wall2")
    p.box(13, 14, 0, 12, 4, 1, "water", "stone")
    for x, y, h in ((2, 14, 12), (9, 18, 9), (29, 18, 9), (36, 14, 12)):
        _palm(p, x, y, h)
    return p


# --------------------------------------------------------------- Tunisia


def henchir2(f=0):
    """The press works all year: a high vaulted house, a white dome, jars in
    rows, olive trees."""
    from place_tunisia import BLUE, arch, vault

    p = Plot(33, 18, 32)
    p.box(1, 1, 0, 19, 7, 6, "flat", "wall", front=both(arch(9, 4, 2), windows(3, 3, 3, 9, 2, 0.45, BLUE)))
    for x in (1, 5, 13, 16):
        vault(p, x, 1, 6, 4, 7, 2)
    p.box(9, 1, 6, 4, 6, 4, "flat", "wall", front=windows(10, 7, 2, 9, 1, 0.45, BLUE))
    p.dome(11, 4, 10, 2.6, "wall", flat=1.1)
    # Where the doves live.
    p.box(22, 2, 0, 5, 5, 15, "flat", "wall", front=lambda x, z: ("black", 0.3) if z > 6 and z % 3 == 1 and x % 2 else ((BLUE, 0.45) if z < 3 and x == 24 else None))
    for x in (22, 24, 26):
        p.box(x, 6, 15, 1, 1, 2, "wall", "wall")
        p.box(x, 2, 15, 1, 1, 2, "wall", "wall")
    for y in (11, 14):
        for x in (2, 4, 6, 8):
            for z, l in ((1, 0.4), (2, 0.6), (3, 0.76)):
                p.dot(x, y, z, "rust", l)
            p.dot(x + 1, y, 1, "rust", 0.3)
            p.dot(x + 1, y, 2, "rust", 0.42)
    # The press.
    p.round(17, 13, 0, 4, 1, "stone", "stone")
    p.round(17, 13, 1, 2.2, 3, "rock", "rock")
    a = f * math.pi / 2 + 0.5
    for k in range(7):
        p.dot(17 + math.cos(a) * k - 0.5, 14 + math.sin(a) * k * 0.7, 4, "wood", 0.55)
    for x, y in ((25, 11), (29.5, 9), (30, 15), (25.5, 16), (30, 4)):
        p.tree(x, y, 2.3, "leaf", 2)
    return p


def henchir3(f=0):
    """The estate of the Sahel: a white villa under its vaults, a tower
    where the doves live, a basin under the olive trees."""
    from place_tunisia import BLUE, arch, vault

    p = Plot(38, 20, 48)
    p.box(6, 1, 0, 26, 9, 11, "flat", "wall", front=both(arch(17, 7, 3), windows(8, 7, 3, 9, 2, 0.45, BLUE), lambda x, z: ("black", 0.3) if z < 4 and x % 3 and not 15 <= x <= 22 else (("stone", 0.6) if z == 5 else None)))
    for x in range(6, 32, 3):
        p.box(x, 9, 11, 1, 1, 1, "wall", "wall")
    for x in (8, 12, 22, 26):
        vault(p, x, 2, 11, 4, 7, 2)
    p.box(16, 2, 11, 6, 6, 4, "flat", "wall", front=windows(17, 12, 2, 9, 2, 0.45, BLUE))
    p.dome(19, 5, 15, 3.4, "wall")
    # The tower of the house.
    p.box(1, 3, 0, 6, 6, 24, "flat", "wall", front=lambda x, z: (BLUE, 0.5) if z in (15, 21) or (z in (17, 18, 19) and x in (3, 4)) else (("black", 0.3) if z in (8, 9) and x == 3 else None))
    for x in (1, 3, 5):
        p.box(x, 3, 24, 1, 1, 2, "wall", "wall")
        p.box(x, 8, 24, 1, 1, 2, "wall", "wall")
    p.box(13, 14, 0, 12, 4, 1, "water", "stone")
    for i in range(5):
        p.dot(14 + i * 2, 18, 2, "bloom", 0.7)
    for x in (30, 32, 34):
        for z, l in ((1, 0.4), (2, 0.6), (3, 0.76)):
            p.dot(x, 13, z, "rust", l)
        p.dot(x + 1, 13, 1, "rust", 0.3)
    for x, y in ((3, 13), (8, 16), (3, 19), (29.5, 17.5), (35, 18), (35, 8)):
        p.tree(x, y, 2.4, "leaf", 2)
    return p


ESTATES = [
    ("farm2", owned(farm2, 23, 6, 12, 5), 4),
    ("farm3", owned(farm3, 9, 4, 38, 6), 4),
    ("mas2", owned(mas2, 23, 5, 20, 5), 4),
    ("mas3", owned(mas3, 18, 5, 15, 9), 4),
    ("homestead2", owned(homestead2, 14, 4, 13, 5), 4),
    ("homestead3", owned(homestead3, 12, 5, 14, 8), 4),
    ("ricefarm2", owned(ricefarm2, 12, 5, 11, 6), 4),
    ("ricefarm3", owned(ricefarm3, 31, 9, 10, 9), 4),
    ("kraal2", owned(kraal2, 16, 5, 14, 6), 4),
    ("kraal3", owned(kraal3, 19, 8, 24, 7), 4),
    ("ranch2", owned(ranch2, 15, 6, 10, 7), 4),
    ("ranch3", owned(ranch3, 30, 4, 14, 8), 4),
    ("hacienda2", owned(hacienda2, 24, 3, 9, 7), 4),
    ("hacienda3", owned(hacienda3, 18, 8, 19, 7), 4),
    ("oasis_farm2", owned(oasis_farm2, 12, 3, 8, 8), 4),
    ("oasis_farm3", owned(oasis_farm3, 14, 5, 15, 9), 4),
    ("henchir2", owned(henchir2, 15, 5, 8, 8), 4),
    ("henchir3", owned(henchir3, 27, 5, 11, 9), 4),
]
