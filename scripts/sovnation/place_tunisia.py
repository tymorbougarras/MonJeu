"""Tunisia, by itself (see place_kit.py): the lime-white and blue north, with
its medinas, its domes and vaults, and the ochre south of the ksour, of Tozeur
and of the pit houses of Matmata."""

import math

import numpy as np

from place_kit import Plot, both, door, windows

BLUE = "door"  # the blue of Sidi Bou Said, set by Styles.ts


def vault(p, x, y, z, w, d, rise, roof="wall", wall="wall", *, along="y", front=None):
    """A barrel vault, lime-washed; its open ends show a round arch."""
    mask = (p.x >= x) & (p.x < x + w) & (p.y >= y) & (p.y < y + d)
    t = (p.x - x + 0.5) / w * 2 - 1 if along == "y" else (p.y - y + 0.5) / d * 2 - 1
    top = z + np.round(rise * np.sqrt(np.clip(1 - t * t, 0, 1)))
    lit = 0.66 - 0.26 * t if along == "y" else np.where(t < 0, 0.78, 0.66 - 0.2 * t)
    return p.solid(mask, top, z, roof, wall, light=lit, front=front)


def terrace(p, x, y, z, w, d, wall="wall"):
    """The low wall round a roof one can walk on."""
    p.box(x, y, z, w, 1, 1, wall, wall)
    p.box(x, y, z, 1, d, 1, wall, wall)


def arch(x, h=3, w=2, material=BLUE, rim="stone"):
    """A studded door under a round arch with a frame of pale stone."""

    def front(i, z):
        if x <= i < x + w and z < h:
            return material, 0.62 if (i + z) % 2 else 0.44
        if x - 1 <= i <= x + w and z <= h and not (z == h and i in (x - 1, x + w)):
            return rim, 0.62
        return None

    return front


def moucharabieh(p, x, y, z, w=3, h=3):
    """A bay of blue lattice, out over the street."""
    p.box(x, y, z, w, 1, h, BLUE, BLUE, light=0.72, front=lambda i, k: ("white", 0.5) if (i + k) % 2 == 0 and z < k < z + h - 1 else (BLUE, 0.5))


def palm(p, x, y, h=7):
    for z in range(h):
        p.dot(x, y, z + 1, "wood", 0.55 if z % 2 else 0.4)
        p.cast(x, y, z)
    for dx, dz in ((-3, -1), (-2, 1), (0, 2), (2, 1), (3, -1), (-1, 1), (1, 1), (-2, 0), (2, 0), (-1, 0), (1, 0)):
        p.dot(x + dx, y, h + 1 + dz, "leaf2", 0.72 if dx < 1 else 0.46)


# ------------------------------------------------------------------- houses


def sidi(f=0):
    """A white cube, blue door and bay, a bougainvillea on its wall."""
    p = Plot(12, 9, 16)
    p.box(0, 0, 0, 7, 7, 8, "flat", "wall", front=both(arch(4, 3, 1), windows(1, 5, 9, 9, 2, 0.5, BLUE)))
    terrace(p, 0, 0, 8, 7, 7)
    moucharabieh(p, 3, 7, 4)
    p.box(7, 2, 0, 5, 6, 5, "flat", "wall", front=both(door(9, 2, 1, "main"), windows(11, 3, 9, 9, 1, 0.5, BLUE)))
    p.dome(9.5, 5, 5, 2.3, "wall")
    for x, z, l in ((0, 1, 0.4), (0, 2, 0.6), (0, 3, 0.7), (1, 2, 0.5), (1, 3, 0.62), (0, 4, 0.5)):
        p.dot(x, 7, z, "bloom", l)
    return p


def sidi2(f=0):
    """Three terraces down a slope, blue shutters, a stair between them."""
    p = Plot(11, 10, 17)
    p.box(4, 0, 0, 7, 4, 10, "flat", "wall", front=windows(5, 7, 3, 9, 2, 0.5, BLUE))
    terrace(p, 4, 0, 10, 7, 4)
    p.box(0, 2, 0, 6, 5, 7, "flat", "wall", front=both(windows(1, 4, 3, 9, 2, 0.5, BLUE), arch(3, 2, 1)))
    terrace(p, 0, 2, 7, 6, 5)
    p.box(5, 5, 0, 6, 4, 4, "flat", "wall", front=both(arch(8, 2, 1), windows(6, 2, 9, 9, 1, 0.5, BLUE)))
    for i in range(3):
        p.box(2 + i, 7, 0, 1, 2, 3 - i, "paving", "wall", light=0.7)
    p.dot(10, 7, 5, "bloom", 0.62)
    p.dot(9, 7, 5, "bloom", 0.45)
    return p


def dar(f=0):
    """A house of the medina: nothing to see from the street but a studded
    yellow door, everything round a court striped black and white."""
    p = Plot(13, 11, 14)
    p.box(0, 0, 0, 13, 10, 6, "flat", "wall", front=both(arch(6, 4, 2, "gold"), windows(2, 4, 8, 9, 1, 0.45, BLUE)))
    p.box(3, 3, 6, 7, 4, 0, "paving", "wall", light=0.44)
    for i in range(3, 10):
        # The north arcade of the court, then the tiles along the rim.
        p.dot(i, 3, 6, "black" if i % 2 else "white", 0.5)
        p.dot(i, 4, 6, "black", 0.3 if i % 2 else 0.12)
        p.dot(i, 2, 6, "roof", 0.62)
    p.dot(6, 6, 6, "water", 0.8)
    p.dot(7, 6, 6, "water", 0.6)
    p.dot(4, 6, 6, "leaf", 0.6)
    p.dot(4, 6, 7, "gold", 0.6)
    terrace(p, 0, 0, 6, 13, 10)
    p.box(9, 0, 6, 4, 3, 3, "flat", "wall", front=windows(10, 7, 2, 9, 1, 0.45, BLUE))
    return p


def houch(f=0):
    """A farmhouse of Djerba: vaults and a dome over thick white walls, the
    one upstairs room with its little windows on the sea wind."""
    p = Plot(14, 9, 13)
    p.box(0, 1, 0, 14, 7, 3, "flat", "wall", front=both(arch(6, 2, 1), windows(9, 1, 3, 9, 1, 0.4, BLUE)))
    vault(p, 5, 1, 3, 4, 6, 2)
    vault(p, 9, 1, 3, 5, 6, 2)
    p.box(0, 1, 0, 5, 5, 7, "flat", "wall", front=windows(1, 5, 2, 9, 1, 0.45, BLUE))
    p.dome(2.5, 3.5, 7, 2, "wall")
    p.dot(13, 8, 1, "rust", 0.6)
    p.dot(13, 8, 2, "rust", 0.75)
    return p


def souk(f=0):
    """Vaulted shops, each its painted door, red peppers drying on the wall."""
    p = Plot(17, 8, 12)
    for i, c in enumerate((BLUE, "gold", "roof", BLUE)):
        x = i * 4
        vault(p, x, 0, 4, 5 if i == 3 else 4, 7, 2, front=lambda a, z: ("window", 0.25) if z == 4 and a % 4 == 2 else None)
        p.box(x, 0, 0, 5 if i == 3 else 4, 7, 4, "wall", "wall", front=arch(x + 1, 3, 2, c))
        vault(p, x, 0, 4, 5 if i == 3 else 4, 7, 2)
    for x in (3, 7, 11):
        for z in range(1, 4):
            p.dot(x, 7, z, "red", 0.62 if z % 2 else 0.42)
    for i in range(4, 9):
        p.dot(i, 8, 3, "main" if i % 2 else "white", 0.6)
    return p


def avenue(f=0):
    """The new town of Tunis: a white front, arcades, blue shutters, balconies
    of iron, a round corner with its dome."""
    p = Plot(17, 9, 28)

    def front(x, z):
        if z < 3:
            return ("window", 0.2) if x % 3 else None
        if z == 3 or z == 15:
            return "stone", 0.62
        if (z - 4) % 4 == 0:
            return ("steel", 0.3) if x % 3 != 2 else None
        if (z - 4) % 4 in (1, 2) and x % 3 == 1:
            return BLUE, 0.55
        return None

    p.box(0, 0, 0, 14, 7, 16, "flat", "white", front=front)
    terrace(p, 0, 0, 16, 14, 7, "white")
    p.box(3, 2, 16, 4, 3, 2, "flat", "white")
    p.round(13.5, 4.5, 0, 3.2, 17, "white", "white", front=lambda x, z: front(x, z) if x % 2 else None)
    p.dome(13.5, 4.5, 17, 3, "copper", flat=1.15)
    p.mast(13, 4, 20, 2, "gold")
    return p


def unfinished(f=0):
    """Three floors lived in, the next one still to come: its pillars wait
    with their iron out, between the water tanks and the dishes."""
    p = Plot(12, 9, 22)

    def front(x, z):
        if z < 3:
            return arch(5, 3, 2)(x, z) or (("steel", 0.4) if 8 <= x <= 10 else None)
        if (z - 3) % 4 in (1, 2) and x % 3 == 1:
            return BLUE, 0.5
        if (z - 3) % 4 == 0 and x > 5:
            return "wall2", 0.5
        return None

    p.box(0, 0, 0, 12, 8, 13, "concrete", "wall", front=front)
    for x in (1, 6, 10):
        for y in (1, 6):
            p.box(x, y, 13, 1, 1, 3, "concrete", "concrete")
            p.dot(x, y + 1, 17, "rust", 0.5)
            p.dot(x, y + 1, 18, "rust", 0.35)
    p.round(3.8, 3.8, 13, 1.5, 3, "steel", "steel")
    p.dot(8, 4, 15, "white", 0.8)
    p.dot(9, 4, 15, "white", 0.55)
    p.dot(8, 4, 14, "white", 0.6)
    for i in range(7, 10):
        p.dot(i, 7, 14, ("red", "sky", "white")[i % 3], 0.6)
    return p


def africa(f=0):
    """The tall hotel over the avenue: thin white ribs on blue glass."""
    p = Plot(12, 8, 44)
    p.box(0, 0, 0, 12, 7, 4, "flat", "white", front=lambda x, z: ("window", 0.25) if z < 3 and x % 4 else None)
    p.box(2, 1, 4, 8, 4, 32, "concrete", "glass", front=lambda x, z: ("white", 0.62) if x % 2 == 0 or z % 8 == 7 else ("glass", 0.36))
    p.box(3, 2, 36, 4, 2, 2, "steel", "concrete")
    p.mast(8, 2, 36, 4, "steel", "lamp")
    return p


# -------------------------------------------------------------------- hearts


def marabout(f=0):
    """The white tomb of a saint: a cube, a dome, a green door, a fig tree."""
    p = Plot(15, 11, 14)
    p.box(0, 3, 0, 15, 8, 1, "paving", "white", light=0.6)
    p.box(3, 2, 0, 8, 7, 5, "flat", "white", front=both(arch(6, 3, 2, "roof", "white"), windows(4, 3, 5, 9, 1, 0.35)))
    p.round(7, 5.5, 5, 3.1, 1, "white", "white")
    p.dome(7, 5.5, 6, 2.9, "white", flat=1.1)
    p.dot(6.5, 5.5, 10, "gold", 0.8)
    for x in (3, 10):
        p.box(x, 8, 5, 1, 1, 1, "white", "white")
    p.tree(13, 8.5, 1.9, "leaf2", 3)
    return p


def djerba(f=0):
    """A mosque that is also a fort: buttresses, a crowd of small domes, a
    short tower with a pointed cap, everything under lime."""
    p = Plot(21, 13, 20)
    p.box(4, 1, 0, 17, 10, 5, "stone", "wall", light=0.5, front=both(arch(11, 3, 2), windows(6, 3, 3, 9, 1, 0.35, x1=9), windows(15, 3, 3, 9, 1, 0.35)))
    for x in (8, 13, 18):
        for y in (3.6, 7.8):
            p.dome(x, y, 5, 2.1, "white", flat=0.9)
    for x in (5, 9, 14, 18):
        p.box(x, 11, 0, 1, 1, 3, "wall", "wall")
    p.box(0, 6, 0, 5, 5, 10, "wall", "wall", front=both(windows(2, 7, 9, 9, 1, 0.3), arch(2, 2, 1)))
    p.round(2.5, 8.5, 10, 1.7, 2, "wall", "wall")
    p.cone(2.5, 8.5, 12, 2.1, 5, "white")
    return p


def youssefdey(f=0):
    """A mosque of the deys: an eight-sided minaret with its covered balcony,
    a tomb under a pyramid of green tiles, a court with a colonnade."""
    p = Plot(23, 14, 40)
    p.box(5, 1, 0, 18, 8, 7, "flat", "wall", front=lambda x, z: ("black", 0.3) if z in (1, 2, 3, 4) and x % 3 == 1 else ("stone", 0.6) if z == 5 else None)
    terrace(p, 5, 1, 7, 18, 8)
    for x in (12, 16):
        p.dome(x, 5, 7, 1.8, "wall")
    p.box(6, 9, 0, 17, 5, 1, "paving", "stone", light=0.62)
    # The founder's tomb.
    p.box(17, 7, 0, 6, 6, 7, "roof", "stone", front=lambda x, z: ("white" if (x + z) % 2 else "black", 0.45) if z in (5,) else ("window", 0.3) if x in (19, 20) and z in (2, 3) else None)
    p.hip(16, 6, 7, 8, 8, 5, "roof", "roof")
    p.dot(19, 10, 13, "gold", 0.8)
    # The minaret: eight sides, stone below, tiles under the balcony.
    x, y = 3, 8.5
    p.round(x, y, 0, 2.4, 20, "stone", "wall2", front=lambda i, z: ("roof", 0.55) if z in (18, 19) else ("window", 0.3) if i == 3 and z in (8, 13) else ("stone", 0.66) if z in (5, 11, 16) else None)
    p.round(x, y, 20, 3.4, 1, "white", "white")
    for i in (-3, -1, 1, 3):
        for z in (22, 23):
            p.dot(x - 0.5 + i, y + 2, z, "white", 0.7)
    p.round(x, y, 21, 1.4, 4, "stone", "wall2")
    p.cone(x, y, 24, 3.4, 1, "roof")
    p.round(x, y, 25, 1.4, 2, "stone", "wall2")
    p.cone(x, y, 27, 1.9, 5, "roof")
    p.mast(2, 8, 32, 2, "gold")
    return p


def zitouna(f=0):
    """The great mosque of Tunis: a wide arcaded court, a ribbed dome, a square
    tower of ochre stone laced with a white lattice."""
    p = Plot(27, 15, 42)
    p.box(4, 1, 0, 23, 13, 6, "flat", "stone", front=both(arch(15, 4, 2, "wood"), lambda x, z: ("black", 0.28) if x % 3 == 0 and z in (1, 2, 3) else None))
    terrace(p, 4, 1, 6, 23, 13)
    p.box(9, 7, 6, 15, 5, 0, "paving", "stone", light=0.56)
    for i in range(9, 24):
        p.dot(i, 7, 6, "white" if i % 3 else "black", 0.6 if i % 3 else 0.2)
        p.dot(i, 8, 6, "black", 0.24 if i % 3 else 0.14)
    for i in range(8, 13):
        p.dot(9, i, 6, "black", 0.24 if i % 2 else 0.4)
    p.dot(16, 10, 6, "steel", 0.75)
    p.round(16, 4.5, 6, 3, 2, "stone", "stone", front=lambda x, z: "window" if x % 2 else None)
    p.dome(16, 4.5, 8, 3.2, "white", flat=1.15)
    p.mast(15, 4, 11, 2, "gold")
    # The tower.
    lattice = lambda x, z: ("white", 0.62) if 9 <= z <= 19 and (x + z) % 3 == 0 else ("window", 0.28) if x == 2 and z in (5, 22) else ("stone", 0.7) if z in (8, 20) else None
    p.box(0, 8, 0, 6, 6, 25, "flat", "wall2", front=lattice)
    for x, y in ((0, 8), (2, 8), (5, 8), (0, 11), (5, 11), (0, 13), (3, 13), (5, 13)):
        p.box(x, y, 25, 1, 1, 1, "stone", "stone")
    p.box(1, 9, 25, 4, 4, 5, "stone", "wall2", front=windows(2, 26, 2, 9, 3, 0.3))
    p.hip(1, 9, 30, 4, 4, 3, "roof", "roof")
    p.mast(2, 10, 33, 3, "gold")
    return p


# ------------------------------------------------------------- the great ones


def kairouan(f=0):
    """The Great Mosque: a tower in three blocks, each smaller, battlements
    and a ribbed dome, over a court as wide as a square."""
    p = Plot(27, 15, 42)
    p.box(0, 1, 0, 27, 13, 6, "flat", "stone", front=both(arch(6, 4, 2, "wood"), arch(19, 4, 2, "wood"), lambda x, z: ("stone", 0.7) if x % 5 == 0 else None))
    terrace(p, 0, 1, 6, 27, 13, "stone")
    p.box(3, 8, 6, 21, 4, 0, "paving", "stone", light=0.66)
    for i in range(3, 24):
        p.dot(i, 8, 6, "white" if i % 2 else "black", 0.6 if i % 2 else 0.25)
        p.dot(i, 9, 6, "black", 0.26 if i % 2 else 0.12)
    for i in range(9, 12):
        p.dot(3, i, 6, "black", 0.2 if i % 2 else 0.4)
        p.dot(23, i, 6, "stone", 0.66)
    p.round(20.5, 4.5, 6, 2.6, 2, "stone", "stone", front=lambda x, z: "window" if x % 2 else None)
    p.dome(20.5, 4.5, 8, 2.8, "white", flat=1.1)
    p.dome(25, 4.5, 6, 1.6, "white")
    # Three towers one on the other.
    p.box(8, 1, 0, 9, 8, 20, "flat", "wall2", front=both(windows(12, 8, 9, 5, 2, 0.24), lambda x, z: ("stone", 0.56) if z % 3 == 2 else None))
    for x in range(8, 17, 2):
        p.box(x, 1, 20, 1, 1, 2, "stone", "stone")
        p.box(x, 8, 20, 1, 1, 2, "stone", "stone")
    for y in (3, 5, 7):
        p.box(8, y, 20, 1, 1, 2, "stone", "stone")
        p.box(16, y, 20, 1, 1, 2, "stone", "stone")
    p.box(10, 3, 20, 5, 4, 6, "flat", "wall2", front=lambda x, z: ("black", 0.26) if x in (11, 13) and z in (22, 23) else ("stone", 0.7) if z == 25 else None)
    p.box(11, 3, 26, 3, 3, 4, "stone", "wall2", front=lambda x, z: ("black", 0.26) if x == 12 and z < 29 else None)
    p.dome(12.5, 4.5, 30, 1.8, "white", flat=1.1)
    p.mast(12, 4, 32, 2, "gold")
    p.flag(24, 12, 6, 7, f, size=3)
    return p


def eljem(f=0):
    """The amphitheatre of El Jem: three rows of golden arches, a side open
    to the wind, its sand below."""
    p = Plot(27, 15, 24)
    cx, cy, a, b = 13.5, 7.5, 13.4, 7.4
    d = ((p.x + 0.5 - cx) / a) ** 2 + ((p.y + 0.5 - cy) / b) ** 2
    ring = (d <= 1) & (d > 0.66)
    seats = (d <= 0.66) & (d > 0.24)
    turn = np.arctan2(p.y - cy, p.x - cx)
    gap = (turn > 0.15) & (turn < 1.15)
    ragged = ((p.x * 7 + p.y * 3) % 5) * 0.8
    tall = np.where(gap, 4 + ragged, np.where(np.abs(turn - 0.65) < 0.85, 8 + ragged, 14))
    arches = lambda x, z: ("black", 0.3) if z % 5 in (1, 2, 3) and x % 3 == 1 else ("stone", 0.72) if z % 5 == 4 else None
    p.solid(d <= 0.24, 0, 0, "hay", "hay", light=0.62)
    back, front = p.y < 7, p.y >= 7
    p.solid(ring & back, tall, 0, "stone", "wall2", light=0.7, front=arches)
    rows = np.round(5 * (d - 0.24) / 0.42)
    p.solid(seats, np.where(back, rows + 1, np.minimum(rows, 2)), 0, "stone", "wall2", light=np.where(rows % 2 > 0, 0.62, 0.4))
    p.solid(ring & front, np.minimum(tall, 9), 0, "stone", "wall2", light=0.7, front=arches)
    p.flag(3, 5, 13, 7, f, size=3)
    return p


def ribat(f=0):
    """The ribat of Monastir: a fort by the sea, its round watchtower."""
    p = Plot(27, 15, 34)
    crown = [(x, y) for x in range(2, 26, 2) for y in (1, 12)] + [(x, y) for x in (2, 25) for y in range(3, 12, 2)]
    p.box(2, 1, 0, 24, 12, 9, "flat", "stone", front=both(arch(13, 5, 2, "wood"), lambda x, z: ("black", 0.26) if z == 6 and x % 5 == 1 else None))
    for x, y in crown:
        p.box(x, y, 9, 1, 1, 2, "stone", "stone")
    p.box(8, 4, 9, 13, 6, 0, "paving", "stone", light=0.42)
    for i in range(8, 21):
        p.dot(i, 4, 9, "wall2", 0.55)
        p.dot(i, 5, 9, "black", 0.3 if i % 3 else 0.55)
    for x, y in ((2.3, 12), (24.6, 12), (24.6, 2.4)):
        p.round(x, y, 0, 2.2, 11, "stone", "wall2")
    # The nador: a round tower one climbs to see the sails.
    p.round(6, 3.5, 0, 2.7, 24, "stone", "wall2", front=lambda x, z: ("window", 0.24) if x == 6 and z % 6 == 3 else ("stone", 0.62) if z % 6 == 0 else None)
    for a in range(0, 8):
        b = a * math.pi / 4
        p.dot(5.5 + math.cos(b) * 2.4, 4 + math.sin(b) * 2, 25.5, "stone", 0.75)
    p.round(6, 3.5, 24, 1.4, 4, "stone", "wall2")
    p.dome(6, 3.5, 28, 1.5, "white")
    p.flag(6, 3, 29, 5, f, size=4)
    return p


def horloge(f=0):
    """The clock at the end of the avenue: a slim tower of ochre lace over a
    round fountain, between its trees."""
    p = Plot(21, 13, 36)
    p.box(0, 1, 0, 21, 11, 1, "paving", "stone", light=0.66)
    p.round(10.5, 7, 0, 5.4, 1, "water", "stone", light=0.62)
    for k in range(6):
        a = k * math.pi / 3 + (f % 2) * math.pi / 6
        for z in (2, 3):
            p.dot(10 + math.cos(a) * (4.4 - z * 0.4), 7 + math.sin(a) * (3.4 - z * 0.3), z, "white", 0.9 - z * 0.08)
    lace = lambda x, z: ("wood", 0.32) if (x + z) % 2 else ("wall2", 0.6)
    p.box(8, 5, 1, 5, 4, 5, "stone", "stone", front=lambda x, z: ("black", 0.3) if x == 10 and z < 4 else None)
    p.box(9, 5, 6, 3, 3, 11, "wall2", "wall2", front=lambda x, z: lace(x, z) if x == 10 else None)
    p.box(8, 5, 17, 5, 4, 1, "stone", "stone")
    p.box(9, 5, 18, 3, 3, 4, "wall2", "wall2", front=lambda x, z: ("white", 0.95) if z in (19, 20) or x == 10 else ("wood", 0.3))
    p.dot(10, 8, 20, "black", 0.2)
    p.dot(10 + (f % 4 == 1) - (f % 4 == 3), 8, 21 - (f % 4 != 0) - (f % 4 == 2), "black", 0.2)
    p.hip(9, 5, 22, 3, 3, 3, "wood", "wood")
    p.mast(10, 6, 24, 4, "wood", "gold")
    for x in (2.5, 18.5):
        p.tree(x, 9, 2.3, "leaf2", 3)
        p.tree(x, 4.5, 2.1, "leaf2", 3)
    return p


# --------------------------------------------------------------------- south


def ghorfas(f=0):
    """Vaulted granaries piled three high, a stair up their front."""
    p = Plot(17, 8, 18)
    for row, n in ((0, 4), (1, 4), (2, 3)):
        z = row * 4
        for i in range(n):
            x = i * 4 + (row == 2) * 2
            hole = lambda a, k, x=x, z=z: ("black", 0.24) if a in (x + 1, x + 2) and k in (z + 1, z + 2) else ("wood", 0.35) if k == z + 3 and a == x + 2 else None
            p.box(x, 1, z, 4, 6, 3, "wall", "wall", front=hole, shadow=row == 0)
            vault(p, x, 1, z + 3, 4, 6, 1.6, front=hole)
    for k in range(4):
        p.box(4 + k, 7, 0, 1, 1, 4 - k, "wall2", "wall2")
        p.box(12 + k, 7, 0, 1, 1, k + 1, "wall2", "wall2")
    return p


def tozeur(f=0):
    """Pale brick laid in diamonds, hardly a window, a palm over the wall."""
    p = Plot(13, 9, 16)

    def brick(x, z):
        if arch(4, 4, 2, "wood", "wall2")(x, z):
            return arch(4, 4, 2, "wood", "wall2")(x, z)
        if z in (3, 8):
            return "wall2", 0.62
        if 4 <= z <= 7:
            # Diamonds of bricks that stand out of the wall.
            return ("wall2", 0.3) if abs(x % 4 - 2) == abs(z - 6) or z == 4 and x % 4 == 2 else ("wall", 0.5)
        return ("wall2", 0.5) if (x + z) % 2 else None

    p.box(0, 0, 0, 10, 7, 9, "flat", "wall", front=brick)
    terrace(p, 0, 0, 9, 10, 7)
    p.box(6, 1, 9, 4, 3, 2, "flat", "wall2")
    p.box(9, 3, 0, 4, 5, 4, "flat", "wall", front=brick)
    palm(p, 11, 3, 9)
    return p


def matmata(f=0):
    """A house dug into the ground: a round pit, white doors at its foot."""
    p = Plot(17, 13, 6)
    cx, cy, a, b = 8.5, 6.5, 7.6, 5.4
    d = ((p.x + 0.5 - cx) / a) ** 2 + ((p.y + 0.5 - cy) / b) ** 2
    out = ((p.x + 0.5 - cx) / (a + 1)) ** 2 + ((p.y + 0.5 - cy) / (b + 1)) ** 2
    p.solid((out <= 1) & (d > 1), 1, 0, "wall", "wall")
    p.solid(d <= 1, 0, 0, "soil", "soil", light=0.6, shadow=False)
    for i in range(p.w):
        rows = np.nonzero(d[:, i] <= 1)[0]
        if len(rows) == 0:
            continue
        top = rows[0]
        for k in range(min(5, len(rows))):
            shade = 0.5 - 0.16 * (i - cx) / a
            p.dot(i, top + k, 0, "wall2", shade - 0.05 * (k == 0))
        # Its own shadow, thrown by the western rim.
        if len(rows) > 6 and i < cx - 2:
            for k in range(5, len(rows)):
                p.dot(i, top + k, 0, "soil", 0.36)
    for x in (4, 8, 12):
        for k in range(3):
            y = int(np.nonzero(d[:, x] <= 1)[0][0]) + 2 + k
            if k:
                p.dot(x, y, 0, "black", 0.15)
        for i in (-1, 0, 1):
            p.dot(x + i, y - 2, 0, "white", 0.7 - 0.08 * abs(i))
    p.dot(9, 10, 0, "leaf2", 0.6)
    p.dot(9, 9, 0, "leaf2", 0.75)
    p.dot(10, 10, 0, "leaf2", 0.45)
    return p


def ksar(f=0):
    """A ksar: ghorfas four high all round their court, on the hilltop."""
    p = Plot(27, 15, 26)

    def cells(x0, y, n, floors, deep=4):
        for row in range(floors):
            z = row * 4
            for i in range(n - (row == floors - 1 and n > 3)):
                x = x0 + i * 4 + (row == floors - 1 and n > 3) * 2
                hole = lambda a, k, x=x, z=z: ("black", 0.24) if a in (x + 1, x + 2) and k in (z + 1, z + 2) else None
                p.box(x, y, z, 4, deep, 3, "wall", "wall" if (i + row) % 3 else "wall2", front=hole, shadow=row == 0)
                vault(p, x, y, z + 3, 4, deep, 1.6)

    cells(2, 0, 6, 4, 3)
    cells(0, 3, 1, 3)
    cells(23, 3, 1, 3)
    cells(0, 7, 1, 2)
    cells(23, 7, 1, 3)
    for x in (7, 17):
        for k in range(4):
            p.box(x + k, 3, 0, 1, 1, 8 - 2 * k, "wall2", "wall2")
    # The front stands lower, seen from behind: its roofs, then the gate.
    for i, x in enumerate((0, 4, 19, 23)):
        p.box(x, 11, 0, 4, 3, 4, "wall", "wall" if i % 2 else "wall2", front=lambda a, z: ("black", 0.26) if z == 2 and a % 4 == 1 else None)
        vault(p, x, 11, 4, 4, 3, 1.6)
    p.box(8, 11, 0, 11, 3, 4, "wall", "wall")
    p.box(9, 11, 0, 9, 3, 6, "wall", "wall", front=arch(12, 4, 2, "wood", "wall2"))
    p.flag(13, 12, 6, 8, f, size=4)
    return p


def henchir(f=0):
    """A farm of the Sahel: a white vaulted house, big oil jars, and the
    stone of the press that a camel turns."""
    p = Plot(27, 14, 18)
    p.box(1, 1, 0, 13, 6, 5, "flat", "wall", front=both(arch(4, 3, 1), windows(7, 2, 2, 9, 1, 0.45, BLUE)))
    vault(p, 6, 1, 5, 4, 6, 2)
    vault(p, 10, 1, 5, 4, 6, 2)
    p.box(1, 1, 5, 4, 4, 3, "flat", "wall", front=windows(2, 6, 2, 9, 1, 0.45, BLUE))
    p.dome(3, 3, 8, 1.8, "wall")
    for x in (2, 4, 6):
        for z, l in ((1, 0.4), (2, 0.6), (3, 0.76)):
            p.dot(x, 9, z, "rust", l)
        p.dot(x + 1, 9, 1, "rust", 0.3)
        p.dot(x + 1, 9, 2, "rust", 0.42)
    # The press.
    cx, cy = 20, 8.5
    p.round(cx, cy, 0, 3.2, 1, "stone", "stone")
    p.round(cx, cy, 1, 1.7, 2, "rock", "rock")
    a = f * math.pi / 2 + 0.5
    x, y = cx + math.cos(a) * 5.4, cy + math.sin(a) * 3.6
    for k in range(6):
        t = k / 6
        p.dot(cx + (x - cx) * t - 0.5, cy + (y - cy) * t + 1, 3, "wood", 0.5)
    way = -1 if math.sin(a) > 0 else 1
    for i, z, l in ((-2, 2, 0.5), (-1, 3, 0.6), (0, 4, 0.72), (1, 3, 0.6), (-2, 1, 0.3), (1, 1, 0.3), (-1, 2, 0.45), (0, 2, 0.45), (1, 2, 0.45), (2, 3, 0.55), (3, 5, 0.62), (2, 4, 0.55)):
        p.dot(x + i * way - 0.5, y + 1, z, "wall2", l)
        p.cast(x + i * way - 0.5, y, 1)
    for x, y in ((17, 3), (21, 2.6), (25, 3), (25, 11.5)):
        p.tree(x, y, 2.1, "leaf", 2)
    return p


# ------------------------------------------------------------- the open land


def aqueduct(f=0):
    """The aqueduct of Zaghouan, still striding over the plain."""
    p = Plot(46, 7, 18)
    lost = lambda x: 29 <= x <= 33
    for i in range(10):
        x = i * 5
        if x > 42:
            break
        h = 13 if not lost(x) else 6
        p.box(x, 2, 0, 2, 4, h - 3, "stone", "wall2")
        if not lost(x + 2) and x < 41:
            p.box(x, 2, h - 3, 7 if not lost(x + 5) else 3, 4, 3, "stone", "wall2", front=lambda a, z, x=x: ("stone", 0.62) if z == 12 else None)
            for k in (2, 4):
                p.dot(x + k, 6, 10, "wall2", 0.3)
    for x, y in ((31, 6), (34, 6), (36, 7)):
        p.dot(x, y, 1, "stone", 0.6)
        p.dot(x + 1, y, 1, "stone", 0.35)
    return p


def pottery(f=0):
    """A potter of Nabeul: a kiln that smokes, bright plates in the sun."""
    p = Plot(24, 13, 20)
    p.box(1, 1, 0, 9, 6, 5, "flat", "wall", front=both(arch(4, 3, 1), windows(7, 2, 9, 9, 1, 0.45, BLUE)))
    p.dome(4, 4, 5, 2, "wall")
    p.round(16, 5, 0, 3, 4, "rust", "rust", front=lambda x, z: ("fire", 0.7) if x in (15, 16) and z < 2 else None)
    p.dome(16, 5, 4, 2.8, "rust")
    for k in range(4):
        z = 8 + (f + k * 2) % 8
        p.dot(16 + math.sin(z * 0.8 + f) * 1.4, 5, z, "smoke", 0.8 - z * 0.03)
        p.dot(17 + math.sin(z * 0.8 + f) * 1.4, 5, z, "smoke", 0.7 - z * 0.03)
    for i, c in enumerate(("sky", "gold", "roof", BLUE, "white", "rust", "sky", "gold", "roof")):
        x, y = 2 + i % 5 * 3, 9 + i // 5 * 3
        p.dot(x, y, 1, c, 0.75)
        p.dot(x + 1, y, 1, c, 0.5)
        p.dot(x, y + 1, 1, c, 0.4)
        p.dot(x + 1, y + 1, 1, c, 0.3)
        p.cast(x + 1, y + 1, 1)
    for x in (20, 22):
        for z, l in ((1, 0.4), (2, 0.6), (3, 0.76)):
            p.dot(x, 10, z, "rust", l)
    return p


def peppers(f=0):
    """Harissa to come: strings of red peppers on racks, more on mats."""
    p = Plot(26, 13, 9)
    for y in (3, 7):
        for x in range(1, 16, 7):
            for z in range(1, 6):
                p.dot(x, y, z, "wood", 0.45)
                p.cast(x, y, z)
        for x in range(1, 16):
            p.dot(x, y, 5, "wood", 0.62)
            if x % 7 != 1:
                for z in range(1 + x % 2, 5):
                    p.dot(x, y, z, "red", 0.66 - 0.14 * ((x + z) % 3))
    for x0, y0 in ((18, 2), (18, 7), (4, 10), (11, 10)):
        for i in range(6):
            for j in range(3):
                edge = i in (0, 5) or j in (0, 2)
                p.dot(x0 + i, y0 + j, 0, "hay" if edge and (i + j) % 2 == 0 else "red", 0.6 - 0.12 * ((i + j * 2) % 3))
    return p


def felucca(f=0):
    """A blue and white boat of Mahdia, its lamp for the night fishing."""
    p = Plot(16, 7, 16)
    dip = (0, 0, 1, 0)[f % 4]
    for i in range(13):
        up = 1 if 1 < i < 11 else 2
        for j in range(4):
            if (i in (0, 12) and j in (0, 3)) or i == 12 and j == 1:
                continue
            p.dot(1 + i, 2 + j, up - dip * 0.5, "wood" if j in (1, 2) and 1 < i < 11 else "white", 0.66 if j < 3 else 0.5)
        p.dot(1 + i, 6, up - 1 - dip * 0.5, "door", 0.5)
        if 0 < i < 12:
            p.dot(1 + i, 6, up - 2 - dip * 0.5, "red" if i % 2 else "white", 0.5)
    p.box(4, 3, 1, 3, 2, 3, "white", "white", front=lambda x, z: ("window", 0.3) if z == 2 and x == 5 else None)
    p.mast(9, 3, 1, 8, "wood", "gold")
    for k in range(5):
        p.dot(9 + k * 0.8, 4, 9 - k * 1.4, "steel", 0.6)
    return p


TUNISIA = [
    ("sidi", sidi, 1),
    ("sidi2", sidi2, 1),
    ("dar", dar, 1),
    ("houch", houch, 1),
    ("souk", souk, 1),
    ("avenue", avenue, 1),
    ("unfinished", unfinished, 1),
    ("africa", africa, 1),
    ("marabout", marabout, 1),
    ("djerba", djerba, 1),
    ("youssefdey", youssefdey, 1),
    ("zitouna", zitouna, 1),
    ("kairouan", kairouan, 4),
    ("eljem", eljem, 4),
    ("ribat", ribat, 4),
    ("horloge", horloge, 4),
    ("ghorfas", ghorfas, 1),
    ("tozeur", tozeur, 1),
    ("matmata", matmata, 1),
    ("ksar", ksar, 4),
    ("henchir", henchir, 4),
    ("aqueduct", aqueduct, 1),
    ("pottery", pottery, 8),
    ("peppers", peppers, 1),
    ("felucca", felucca, 4),
]
