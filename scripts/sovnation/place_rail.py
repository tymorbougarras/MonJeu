"""The railway station and what stands around it.

A station has its tracks inside: they run from side to side along the row
TRACK of its plot, where the picture is open or a roof covers the train, and
the building is placed so that this row lies on its tile (Works.ts)."""

import numpy as np

from place_kit import Plot, both, door, windows

#: Two tracks need rows 7 to 17 of the plot, their middle is at the top of row
#: 12: no platform stands there.


def _platform(p, x, y, w, d=2, line="s"):
    """Paved, with the pale line one must not cross on the side of the track."""
    p.box(x, y, 0, w, d, 1, "paving", "stone", shadow=False)
    edge = y + d - 1 if line == "s" else y
    for i in range(x, x + w):
        p.dot(i, edge, 1, "white" if i % 3 else "hazard", 0.6)


def _canopy(p, x, y, w, d, h, colour="main"):
    """A roof on thin posts over a platform."""
    for i in range(x + 1, x + w, 5):
        for z in range(1, h):
            p.dot(i, y + d, z, "ink", 0.45)
    p.box(x, y, h, w, d, 1, lambda i, j: colour if (i // 2) % 2 else "white", "side", rim=0.12)


def _clock(x, z, big=True, ring=None):
    """A dial on a wall, five pixels wide, or three; a `ring` on a white one."""

    def front(i, k):
        dx, dz = i - x, k - z
        if big and dx * dx + dz * dz <= 5:
            hand = (dx, dz) in ((0, 0), (0, 1), (1, 0))
            return ("ink", 0.5) if hand else ("white", 0.8 if dx + dz < 1 else 0.62)
        if big and ring and dx * dx + dz * dz <= 10 and abs(dx) + abs(dz) < 5:
            return ring, 0.56
        if not big and abs(dx) + abs(dz) <= 1:
            return ("ink", 0.5) if dx == dz == 0 else ("white", 0.8)
        return None

    return front


def _vault(p, x, y, w, d, h, rise, wall, front, skin="glass", rib="white", every=4):
    """A long roof, round from north to south, on its south wall."""
    mask = (p.x >= x) & (p.x < x + w) & (p.y >= y) & (p.y < y + d)
    t = (p.y - y + 0.5) / d * 2 - 1
    top = h + np.round(rise * np.sqrt(np.clip(1 - t * t, 0, 1)))
    lit = np.clip(0.58 - 0.34 * t, 0.2, 0.86)
    # The panes catch the sky here and there.
    lit = lit + 0.07 * (((p.x // every) * 7 + p.y // 3 * 5) % 4 == 0)

    def cover(i, j):
        if i in (x, x + w - 1):
            return "side"
        return rib if (i - x) % every == 0 or j == y + d // 2 - 1 else skin

    p.solid(mask, top, 0, cover, wall, light=lit, front=front)


def halt(f=0):
    """A small country station: a house, two platforms, a lamp, a bench."""
    p = Plot(29, 23, 30)
    p.box(6, 1, 0, 17, 5, 6, "roof", "wall", front=both(
        _clock(14, 4, False), door(14, 2), windows(8, 2, 3, 9, 2, x1=11), windows(17, 2, 3, 9, 2, x1=21)))
    p.gable(6, 1, 6, 17, 5, 3, "roof", "wall", over=1)
    p.box(19, 2, 7, 2, 1, 4, "brick", "brick")
    _platform(p, 1, 6, 27, 1)
    for x in (3, 25):
        p.mast(x, 5, 1, 5, "ink", "white")
    # The trains go here.
    _platform(p, 1, 18, 27, 3, "n")
    _canopy(p, 8, 19, 13, 2, 3)
    p.flag(2, 3, 0, 11, f)
    return p


def station(f=0):
    """A glass vault over the tracks, a hall with its clock in front."""
    p = Plot(39, 25, 44)
    _platform(p, 0, 4, 39)
    _platform(p, 0, 18, 39, 1, "n")
    arches = both(
        lambda x, z: ("window", 0.5) if 1 <= z <= 3 and (x - 6) % 4 in (1, 2) else None,
        lambda x, z: ("window", 0.62) if z == 4 and (x - 6) % 4 == 1 else None,
    )
    _vault(p, 6, 4, 27, 14, 5, 7, "brick", arches)
    # The hall, its gable toward the square.
    p.box(13, 16, 0, 13, 6, 8, "roof2", "wall", front=both(
        _clock(19, 9),
        lambda x, z: ("door", 0.3) if z < 4 and x in (17, 18, 20, 21) else None,
        lambda x, z: ("main", 0.55) if z == 4 and 15 <= x <= 23 else None,
        windows(14, 5, 2, 9, 2, x1=15), windows(23, 5, 2, 9, 2, x1=24)))
    p.gable(13, 16, 8, 13, 6, 5, "roof2", "wall", along="y", front=_clock(19, 9))
    p.flag(19, 20, 13, 8, f)
    return p


def terminus(f=0):
    """The great station of a capital: a wide vault, a clock tower, a dome."""
    p = Plot(51, 30, 60)
    _platform(p, 0, 4, 51)
    _platform(p, 0, 18, 51, 2, "n")
    arches = lambda x, z: ("window", 0.55) if 1 <= z <= 4 and (x - 5) % 4 in (1, 2) else None  # noqa: E731
    _vault(p, 5, 3, 41, 16, 6, 9, "stone", arches, every=5)
    doors = lambda x, z: ("door", 0.3) if z < 4 and x % 4 in (1, 2) and 19 <= x <= 32 else None  # noqa: E731
    p.box(10, 19, 0, 31, 6, 9, "flat", "stone", front=both(
        doors,
        lambda x, z: ("main", 0.56) if z == 5 and 17 <= x <= 33 else None,
        windows(12, 2, 3, 4, 2, x1=16), windows(35, 2, 3, 4, 2, x1=39)))
    p.box(18, 20, 9, 15, 6, 3, "flat", "white", front=windows(20, 1, 2, 9, 1, x1=31))
    p.dome(25.5, 23, 12, 5, "copper", flat=0.95)
    p.mast(25, 22, 17, 2, "gold")
    # The tower, where the whole town reads the time.
    p.box(4, 19, 0, 6, 6, 21, "stone", "wall", front=both(
        _clock(6, 17), windows(6, 4, 2, 4, 2, x1=7, z1=13), door(6, 3, 2)))
    p.box(3, 18, 21, 8, 8, 1, "white", "white")
    p.hip(4, 19, 22, 6, 6, 6, "copper", "copper")
    p.flag(42, 24, 0, 13, f, size=5)
    return p


def signalbox(f=0):
    """Where the points are set: glass all round, up on its brick foot."""
    p = Plot(9, 8, 20)
    p.box(1, 1, 0, 7, 5, 5, "brick", "brick", front=door(2, 3))
    p.box(1, 1, 5, 7, 5, 3, "glass", "window", front=lambda x, z: "white" if x % 3 == 1 else None)
    p.hip(0, 0, 8, 9, 7, 3, "roof2", "roof2")
    for k in range(4):
        p.dot(8, 6 + (k < 2), k + 1, "wood", 0.6)
    return p


def watertower(f=0):
    """Water for the engines, and the arm that pours it."""
    p = Plot(9, 8, 24)
    for x, y in ((1, 1), (6, 1), (1, 5), (6, 5)):
        p.mast(x, y, 0, 6, "wood")
    p.round(4, 3.5, 6, 3.6, 5, "wood", "wood", front=lambda i, z: "side" if z in (7, 10) else None)
    p.cone(4, 3.5, 11, 4, 3, "roof2")
    for i in range(3):
        p.dot(8 + i, 6, 7 - i * 0.5, "steel", 0.6)
    return p


def roundhouse(f=0):
    """An engine shed bent round its turntable, an engine on it."""
    p = Plot(27, 20, 26)
    cx, cy = 13.5, 13
    dist = np.hypot(p.x + 0.5 - cx, (p.y + 0.5 - cy) * 1.15)
    shed = (dist > 8.2) & (dist < 13.2) & (p.y < 11)
    turn = np.degrees(np.arctan2(cy - p.y - 0.5, p.x + 0.5 - cx))
    top = 5 + np.round((dist - 8.2) * 0.55)
    lit = np.clip(0.5 + 0.0035 * (turn - 60), 0.35, 0.82)
    bay = np.floor(turn / 26).astype(int)
    edge = np.abs(turn / 26 - np.round(turn / 26)) < 0.05
    p.solid(shed, top, 0, lambda i, j: "white" if edge[j, i] else "roof2" if bay[j, i] % 2 else "roof",
            "brick", light=lit, front=lambda x, z: ("door", 0.25) if z < 4 and x % 4 != 0 else None)
    p.round(cx, cy, 0, 5.6, 0, "stone", "stone")
    for j in range(p.d):
        for i in range(p.w):
            r = np.hypot(i + 0.5 - cx, j + 0.5 - cy)
            if r <= 5.8:
                p.dot(i, j, 0, "stone" if r > 4.8 else "soil", 0.66 if r > 4.8 else 0.34)
    for k in range(-5, 5):
        for s, name in ((-1, "steel"), (0, "wood"), (1, "steel")):
            p.dot(cx + k * 0.86, cy - k * 0.5 + s, 0, name, 0.6)
    # The engine that waits there.
    for k in range(-3, 4):
        name = "main" if k < -1 else "black" if k != 1 else "gold"
        for s in (-1, 0, 1):
            p.dot(cx + k * 0.86, cy - k * 0.5 + s, 3, name, 0.7 - 0.16 * (s + 1))
    return p


RAIL = [
    ("europe_halt", halt, 4),
    ("europe_station", station, 4),
    ("europe_terminus", terminus, 4),
    ("signalbox", signalbox, 1),
    ("railwater", watertower, 1),
    ("roundhouse", roundhouse, 1),
]
