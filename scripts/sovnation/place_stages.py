"""What a building of the game becomes as it is enlarged (places/Stages.ts): the
second and the third stage of ports, airports, silos, batteries and launchers.
The first one is in place_works.py; the farms are in place_estates.py, the
towers of the great cities in place_skyline.py.

Each stage has an outline of its own, so that it is known from afar without
reading anything: a port gains its cranes, then its lighthouse; an airport a
second hall, then a high tower. What makes the building known stays. All stand
on the ground kept for the first one (30 by 22 pixels), or barely more.
"""

import math

from place_kit import Plot, both, door, windows
from place_works import _parked, crate, owned

PAINT = ("navy", "red", "roof", "copper", "white", "glass", "hazard", "rust")


def _stack(p, x, y, columns, rows, seed, most=3):
    """Containers, one on the other, of every colour."""
    n = seed
    for r in range(rows):
        for c in range(columns):
            n = (n * 73 + 41) % 251
            for z in range(1 + n % most):
                crate(p, x + c * 4, y + r * 2, 4, 2, 1 + z * 2, PAINT[(n + z * 3 + r) % 8])


def _shed(p, x, y, w, d, h, rise, paint):
    """A warehouse with its great door."""

    def front(i, z):
        k = i - x
        if 2 <= k < w - 2:
            if z < h - 2:
                return "door", 0.3
            if z == h - 2:
                return "white", 0.5
        return None

    p.box(x, y, 0, w, d, h, paint, "brick", front=front)
    p.gable(x, y, h, w, d, rise, paint, "brick", along="y")


def _crane(p, x, y, h, f, paint="navy", *, way=1, reach=17, late=0):
    """A quayside crane as large as a house: four legs, a peak, and a long arm
    to one side along which its load travels."""
    for lx in (x, x + 6):
        for ly in (y, y + 4):
            for z in range(h):
                p.dot(lx, ly + 1, z + 1, paint, 0.72 if ly == y + 4 else 0.5)
                p.dot(lx + 1, ly + 1, z + 1, paint, 0.4 if ly == y + 4 else 0.3)
                p.cast(lx, ly, z)
    for i in range(x, x + 8):
        p.dot(i, y + 5, 5, paint, 0.6)
    p.box(x + 1, y + 1, h, 6, 4, 3, "white", "white", front=lambda i, z: "glass" if z == h + 1 else None)
    peak = x + 3
    for z in range(8):
        for k in (0, 1):
            p.dot(peak + k, y + 4, h + 3 + z, paint, 0.7 - 0.3 * k)
    p.dot(peak, y + 4, h + 12, "lamp" if f % 4 < 2 else "steel", 0.7)
    # The arm and what holds it up.
    for i in range(-6, reach):
        at = peak + way * i
        p.dot(at, y + 5, h, paint if (i // 2) % 2 else "white", 0.7)
        p.dot(at, y + 5, h - 1, paint, 0.4)
        p.cast(at, y + 4, h)
    for i in range(1, reach - 2):
        p.dot(peak + way * i, y + 4, h + 10 - round(i * 9 / (reach - 2)), paint, 0.42)
    for i in range(1, 6):
        p.dot(peak - way * i, y + 4, h + 10 - round(i * 9 / 6), paint, 0.42)
    p.box(peak - way * 6 - (way < 0), y + 4, h - 2, 2, 1, 2, "concrete", "concrete")
    t = (0, 1, 2, 3, 3, 2, 1, 0)[(f + late) % 8]
    at = peak + way * (reach - 3 - t * 2)
    low = h - 5
    for z in range(low, h - 1):
        p.dot(at, y + 5, z, "black", 0.5)
    for i in range(-1, 3):
        p.dot(at + i, y + 5, low, "roof", 0.62)
        p.dot(at + i, y + 5, low - 1, "roof", 0.42)


# -------------------------------------------------------------------- ports


def harbour2(f=0):
    """A long quay: a crane over it, containers, a higher tower."""
    p = Plot(33, 18, 40)
    p.box(0, 13, 0, 33, 5, 1, "concrete", "stone", light=0.62)
    for x in range(1, 33, 4):
        p.dot(x, 18, 1, "black", 0.3)
    for i, c in enumerate(("navy", "red")):
        _shed(p, i * 8, 1, 8, 10, 6, 3, c)
    p.box(16, 3, 0, 6, 8, 7, "flat", "white", front=both(door(18), windows(17, 2, 2, 3)))
    p.round(19, 6, 7, 2.2, 13, "white", "white", front=lambda x, z: "navy" if z in (12, 13) else None)
    p.round(19, 6, 20, 3.2, 3, "navy", "glass", front=lambda x, z: "window" if x % 2 else None)
    p.mast(18, 5, 23, 5, "steel", "lamp" if f % 4 < 2 else None)
    _stack(p, 1, 13, 4, 1, 9, 2)
    _crane(p, 23, 10, 17, f, "navy", reach=15)
    _stack(p, 24, 16, 2, 1, 5, 1)
    return p


def harbour3(f=0):
    """The port of a whole continent: two giant cranes, the glass tower of its
    masters, a field of containers and a great lighthouse."""
    from place_town import _curtain

    p = Plot(38, 20, 54)
    p.box(0, 14, 0, 38, 6, 1, "concrete", "stone", light=0.62)
    for x in range(1, 38, 4):
        p.dot(x, 20, 1, "black", 0.3)
    # The masters' tower, cut like a sail.
    sail = 27 - ((p.x - 10) * 0.9).round()
    pane = _curtain(10, 9)
    mask = (p.x >= 10) & (p.x < 19) & (p.y >= 1) & (p.y < 8)
    p.solid(mask, sail, 0, "sky", "glass", front=lambda x, z: ("white", 0.6) if x == 10 or z % 9 == 8 else pane(x, z))
    p.mast(10, 3, 27, 5, "steel", "lamp" if f % 4 < 2 else None)
    # The lighthouse, on its own mole.
    p.box(0, 5, 0, 9, 9, 3, "stone", "stone")
    stripes = lambda x, z: "red" if (z // 4) % 2 == 0 else None
    p.round(4.5, 9.5, 3, 3.1, 11, "white", "white", front=stripes)
    p.round(4.5, 9.5, 14, 2.5, 13, "white", "white", front=stripes)
    p.round(4.5, 9.5, 27, 3.6, 1, "black", "black")
    beam = "hazard" if f % 4 < 2 else "glass"
    p.round(4.5, 9.5, 28, 2.2, 4, beam, beam)
    p.cone(4.5, 9.5, 32, 3, 4, "red")
    _shed(p, 19, 1, 8, 8, 5, 3, "navy")
    _crane(p, 28, 4, 21, f, "navy", way=1, reach=13, late=4)
    _stack(p, 10, 12, 3, 3, 5, 3)
    _crane(p, 23, 11, 17, f, "red", way=1, reach=17)
    return p


# ----------------------------------------------------------------- airports


def _pier(x, z):
    if z < 2:
        return ("black", 0.4) if x % 5 == 2 else ("concrete", 0.4)
    return ("white", 0.5) if x % 4 == 0 else (("window", 0.5) if (x * 7 + z) % 6 == 0 else ("glass", 0.62 - 0.1 * (z % 3)))


def _wave(p, x, y, w, d, h, span, rise):
    """A hall of glass under a roof in waves."""
    k = ((p.x - x) % span) / (span - 1) * 2 - 1
    top = h + (rise * (1 - k * k)).round()
    mask = (p.x >= x) & (p.x < x + w) & (p.y >= y) & (p.y < y + d)
    p.solid(mask, top, 0, "white", "glass", light=0.72 - 0.2 * k - 0.1 * (p.y % 3 == 2), front=_pier)
    for i in range(x + 1, x + w, 2):
        if i % span != 0:
            p.dot(i, y + d, h, "sky", 0.6)


def _tower(p, x, y, h, r, f):
    """Whoever clears the planes: a shaft, a cabin of glass wider than it."""
    p.round(x, y, 0, r * 0.62, h, "concrete", "stone", front=lambda i, z: "steel" if z % 6 == 5 else None)
    p.round(x, y, h - 2, r * 0.85, 2, "concrete", "concrete")
    p.round(x, y, h, r, 3, "white", "glass", front=lambda i, z: "window" if i % 2 else None)
    p.round(x, y, h + 3, r * 0.75, 1, "sky", "sky")
    p.mast(x - 0.5, y - 0.5, h + 4, 6, "steel", "lamp" if f % 4 < 2 else None)


def terminal2(f=0):
    """Two halls, one behind the other, footbridges to a plane, a high tower."""
    p = Plot(33, 18, 42)
    _wave(p, 0, 0, 24, 7, 13, 12, 3)
    p.box(9, 2, 15, 6, 3, 1, "sky", "sky")
    _wave(p, 0, 7, 25, 6, 5, 9, 2)
    _tower(p, 28.5, 5, 22, 3.8, f)
    # The bridges and the plane at the gate.
    for x in (4, 20):
        p.box(x, 13, 2, 2, 3, 2, "white", "steel")
    _parked(p, 13, 15, 1)
    return p


def terminal3(f=0):
    """A great wing of glass, a round hall, a tower seen from anywhere."""
    p = Plot(38, 20, 58)
    # The wing: highest in the middle, its two arms reach forward.
    mid = 17.5
    far = abs(p.x - mid)
    back = (far * far / 40).round()
    mask = (p.x < 36) & (p.y >= 1 + back) & (p.y < 9 + back)
    top = 13 - (far * far / 42).round()
    p.solid(mask, top, 0, "white", "glass", light=0.74 - 0.008 * (p.x - mid) - 0.12 * ((p.x % 6) == 5), front=_pier)
    for i in range(2, 35, 3):
        k = abs(i - mid)
        p.dot(i, 5 + round(k * k / 40), 13 - round(k * k / 42), "sky", 0.7)
    # Its heart, a dome of glass in a white ring.
    p.round(mid, 9.5, 0, 6.2, 9, "white", "glass", front=lambda x, z: ("white", 0.55) if z % 4 == 3 else ("window", 0.5) if x % 3 == 0 else None)
    p.dome(mid, 9.5, 9, 4.8, "sky", flat=0.8)
    p.round(mid, 9.5, 13, 1.1, 1, "white", "white")
    _tower(p, 32.5, 5, 32, 4.4, f)
    p.round(32.5, 5, 24, 3.2, 1, "white", "sky")
    _parked(p, 7, 17, 1)
    _parked(p, 28, 17, -1, "red")
    return p


# ----------------------------------------------------------------- missiles


def _apron(p, w, d):
    """The slab a base stands on: cast in squares, its corners cut."""
    x, y = p.x, p.y
    cut = (x + y < 3) | (w - 1 - x + y < 3) | (x + d - 1 - y < 3) | (w - x + d - y < 5)
    inside = (x < w) & (y >= 1) & (y < d) & ~cut
    joint = (x % 7 == 6) | (y % 6 == 5)
    p.solid(inside, 1, 0, "concrete", "concrete", light=0.62 - 0.1 * joint)


def _hatch(p, x, y, r, open_, f):
    p.round(x, y, 1, r, 1, "hazard", "hazard")
    n = int(r) + 1
    for k in range(-n, n + 1):
        for j in range(-n, n + 1):
            d = math.hypot(k, j)
            if d < r - 0.9 or (d < r and (k * 2 + j) % 4 < 2):
                p.dot(x + k, y + j, 2, "black", 0.36)
    if open_:
        p.round(x, y, 2, r * 0.42, 3, "white", "white")
        p.cone(x, y, 5, r * 0.46, 4, "red")
    else:
        p.round(x, y, 2, r - 0.9, 1, "steel", "steel")
        p.dot(x, y, 3, "lamp" if f % 4 < 2 else "black", 0.5)


def _missile(p, x, y, z, r, h):
    """One that stands ready, checkered as they are to be watched."""

    def bands(i, k):
        k -= z
        if k in (1, 2):
            return "red"
        if h * 0.42 <= k < h * 0.42 + 3:
            return "black" if (i + k) % 2 else "white"
        return "black" if k == int(h * 0.74) else None

    for s in (-1, 1):
        p.box(int(x + s * (r + 1) - 0.5), int(y), z, 1, 2, 4, "red", "red")
    p.round(x, y, z, r, h, "white", "white", front=bands)
    p.cone(x, y, z + h, r, int(r * 3.2), "red")


def _gantry(p, x, y, h, f, w=2):
    """A tower of girders, red and white."""
    for z in range(h):
        c = "red" if (z // 4) % 2 else "white"
        p.dot(x, y + 1, z + 1, c, 0.7)
        p.dot(x + w, y + 1, z + 1, c, 0.42)
        if z % 3 == 0:
            for i in range(1, w):
                p.dot(x + i, y + 1, z + 1, "steel", 0.5)
        elif z % 3 == 1 and w > 2:
            p.dot(x + 1 + z % 2, y + 1, z + 1, "steel", 0.4)
        p.cast(x, y, z)
        p.cast(x + w, y, z)
    p.dot(x + w // 2, y + 1, h + 2, "lamp" if f % 4 < 2 else "steel", 0.6)
    p.dot(x + w // 2, y + 1, h + 1, "steel", 0.6)


def _radome(p, x, y, z, r):
    """A radar under its white ball, in panes."""
    p.round(x, y, z, r * 0.8, 2, "concrete", "concrete")
    p.ball(x, y, z + 1, r, "white")
    n = int(r) if r > 4 else 0
    for k in range(-n, n + 1):
        for j in range(-n, n + 1):
            if n and math.hypot(k, j) < r - 0.4 and (k + j * 2) % 5 == 0:
                p.dot(x + k, y, z + 1 + r + j, "steel", 0.72 if k < 0 else 0.5)


def base(f=0):
    """Three hatches, a rocket on its table by the gantry, the command post."""
    p = Plot(33, 18, 44)
    _apron(p, 33, 18)
    for i, x in enumerate((4.5, 12, 19.5)):
        _hatch(p, x, 13, 3.4, i == 1, f + i)
    # The rocket.
    p.round(9, 5, 1, 4, 1, "steel", "steel")
    _missile(p, 9, 5, 2, 1.9, 17)
    _gantry(p, 13, 4, 23, f)
    for z in (8, 15):
        p.dot(12, 5, z, "steel", 0.7)
    p.box(18, 3, 1, 7, 5, 4, "olive", "concrete", front=both(door(21, 3), windows(19, 2, 2, 9)))
    p.box(25, 6, 1, 7, 8, 7, "olive", "concrete", front=both(door(28, 4, 2), windows(26, 4, 2, 9)))
    _radome(p, 28, 9, 8, 3.6)
    return p


def strategic(f=0):
    """What a whole planet fears: two great rockets between their gantries, the
    white ball of the early radar, five hatches."""
    p = Plot(38, 20, 60)
    _apron(p, 38, 20)
    for x, h, g in ((7.5, 27, 1), (18.5, 24, 13)):
        p.box(int(x) - 4, 2, 1, 9, 8, 2, "steel", "concrete")
        _missile(p, x, 6, 3, 2.7, h)
        _gantry(p, g, 5, h + 9, f + g, 3)
        for z in (12, 20, 27):
            if z < h + 4:
                p.dot(x - 3, 6, z, "steel", 0.7)
                p.dot(x - 2.5, 6, z, "steel", 0.7)
    for i, x in enumerate((4, 11.5, 19)):
        _hatch(p, x, 15.5, 3.2, i == 1, f + i)
    p.box(25, 5, 1, 12, 8, 8, "olive", "concrete", front=both(door(30, 4, 2), windows(26, 5, 2, 9)))
    p.box(24, 13, 1, 13, 4, 4, "olive", "concrete", front=both(windows(25, 3, 3, 9), door(30, 2, 2)))
    _radome(p, 31, 9, 9, 6)
    return p


# ----------------------------------------------------------- against missiles


def _tubes(p, x, y, s, n=9, wide=4):
    """A battery of interceptors, raised to the sky, leaning to `s`."""
    p.box(x - 2, y, 1, 5, 3, 2, "olive", "olive2")
    for k in range(wide):
        for i in range(n):
            c = "red" if i >= n - 2 else ("steel" if i % 4 == 3 else "white")
            p.dot(x - 0.5 + s * (i * 0.55 - 1), y + k * 0.9, 3 + i, c, (0.84, 0.66, 0.56, 0.4)[k])
            p.cast(x, y + 1, 3 + i)


def _panel(p, x, y, z, w, h, f, material="olive"):
    """A flat radar that turns."""
    a = f * math.pi / 4
    n = w // 2
    for i in range(-n, n + 1):
        at = x + i * max(0.2, abs(math.cos(a)))
        for k in range(h):
            p.dot(at, y, z + k, material if k == h - 1 or abs(i) == n else "white", 0.78 if math.sin(a) > 0 else 0.46)
    p.cast(x, y - 2, z + h)


def sam2(f=0):
    """Four launchers round a radar on its tower."""
    p = Plot(33, 18, 34)
    for x, y, s in ((5, 2, 1), (27, 2, -1)):
        p.round(x, y + 3, 0, 4, 1, "concrete", "concrete")
        _tubes(p, x, y + 1, s, 9)
    # The tower.
    p.box(11, 4, 0, 11, 8, 6, "flat", "concrete", front=both(door(16, 4), windows(12, 3, 2, 9)))
    p.box(13, 5, 6, 7, 6, 5, "olive", "olive2", front=windows(14, 8, 2, 9))
    p.box(15, 6, 11, 3, 3, 4, "steel", "steel")
    _panel(p, 16, 9, 16, 13, 6, f)
    for x, y, s in ((5, 10, 1), (27, 10, -1)):
        p.round(x, y + 3.5, 0, 4, 1, "concrete", "concrete")
        _tubes(p, x, y + 1, s, 9)
    return p


def shield(f=0):
    """A pyramid whose faces watch the whole sky, launchers all round it."""
    p = Plot(38, 20, 46)
    for x, s in ((4, 1), (33, -1)):
        p.round(x, 5, 0, 4, 1, "concrete", "concrete")
        _tubes(p, x, 3, s, 11)
    # The pyramid, cut at the top: each face a great eye.
    cx, cy, h = 19, 8.5, 19
    u = abs(p.x + 0.5 - cx) / 11.5
    v = abs(p.y + 0.5 - cy) / 7.5
    k = (u > v) * u + (u <= v) * v
    mask = k <= 1
    west = (u > v) & (p.x < cx)
    east = (u > v) & (p.x >= cx)
    north = (u <= v) & (p.y < cy)
    lit = 0.56 + 0.2 * west - 0.24 * east + 0.24 * north - 0.06 * ((u <= v) & (p.y >= cy))
    top = (h * (1 - k) * 1.9).clip(0, h).round()
    lit = lit + (top >= h) * (0.72 - lit)

    def skin(i, j):
        return "white"

    p.solid(mask, top + 1, 0, skin, "concrete", light=lit)
    # The eye, on the side one sees.
    for i in range(-4, 5):
        for z in range(-4, 5):
            d = math.hypot(i, z)
            if d <= 4.4:
                glow = "sky" if d > 3.3 else ("acid" if (f // 2) % 4 == int(d) else "navy")
                p.dot(cx + i, 14, 8 + z, glow, 0.66 if d > 3.3 else 0.5)
    p.box(16, 5, h + 1, 6, 5, 2, "olive", "olive2")
    p.box(18, 6, h + 3, 2, 2, 3, "steel", "steel")
    _panel(p, 19, 8, h + 6, 15, 7, f)
    for x, s in ((4, 1), (33, -1)):
        p.round(x, 14.5, 0, 4, 1, "concrete", "concrete")
        _tubes(p, x, 12, s, 11)
    for x in (12, 26):
        p.box(x - 1, 16, 0, 3, 3, 3, "olive", "concrete", front=door(x, 2))
    return p


# ------------------------------------------------------------ on the coast


def _gun(p, x, y, z, long=9):
    """A barrel toward the south, one side of it in the light."""
    for k in range(long):
        p.dot(x, y + k, z, "steel", 0.9 if k < long - 1 else 0.3)
        p.dot(x + 1, y + k, z, "slate", 0.2)


def _turret(p, x, y, z, r, guns, long):
    """An armoured house on a ring, its guns out toward the sea."""
    p.round(x, y, z, r + 1.3, 1, "concrete", "concrete", light=0.72)
    w, d = int(r * 2), int(r * 1.5)
    left, top = int(x - r), int(y - r * 0.8)
    p.box(left + 1, top - 1, z + 1, w - 2, 1, 3, "slate", "slate", light=0.7)
    p.box(left, top, z + 1, w, d, 3, "slate", "slate", light=0.6, front=lambda i, k: ("black", 0.3) if k == z + 1 else ("slate", 0.3))
    p.box(left + 1, top + 1, z + 4, 2, 2, 1, "steel", "steel")
    for g in guns:
        _gun(p, x + g, top + d, z + 2, long)


def fort2(f=0):
    """A fort: walls of stone with corners like arrows, a turret, a tower."""
    p = Plot(33, 18, 36)
    embrasure = lambda i, z: ("black", 0.22) if z in (3, 4) and i % 5 == 2 else (("stone", 0.52) if z % 3 == 2 else None)
    p.box(3, 2, 0, 27, 13, 6, "grass", "stone", front=embrasure)
    for x in (0, 25):
        p.box(x, 9, 0, 8, 9, 7, "concrete", "stone", front=lambda i, z, x=x: ("black", 0.22) if z in (3, 4) and i - x in (3, 4) else None)
        for i in range(x + 1, x + 7):
            for y in range(10, 17):
                p.dot(i, y, 7, "grass", 0.62 if (i + y) % 3 else 0.5)
    p.box(12, 1, 6, 9, 5, 5, "concrete", "concrete", front=windows(13, 8, 2, 9))
    p.box(14, 2, 11, 5, 4, 8, "concrete", "stone", front=lambda i, z: ("black", 0.25) if z in (16, 17) and i != 14 and i != 18 else None)
    p.box(13, 1, 19, 7, 6, 1, "slate", "slate")
    p.mast(16, 3, 20, 4, "steel", "lamp" if f % 4 < 2 else None)
    for x in (4, 29):
        _turret(p, x, 12, 7, 2.5, (-1,), 6)
    _turret(p, 16, 10, 6, 4.5, (-3, 1), 8)
    p.flag(9, 5, 6, 9, f)
    return p


def fortress(f=0):
    """Two storeys of walls, three great turrets, a keep that sees far out."""
    p = Plot(38, 20, 52)
    slits = lambda i, z: ("black", 0.22) if z in (3, 4) and i % 5 == 2 else (("stone", 0.52) if z % 3 == 2 else None)
    p.box(1, 3, 0, 36, 13, 7, "grass", "stone", front=slits)
    for x in (0, 28):
        p.box(x, 9, 0, 10, 11, 8, "concrete", "stone", front=lambda i, z, x=x: ("black", 0.22) if z in (4, 5) and i - x in (2, 7) else (("stone", 0.52) if z % 3 == 2 else None))
    p.box(8, 1, 7, 22, 8, 7, "grass", "stone", front=lambda i, z: ("black", 0.22) if z in (10, 11) and i % 4 == 1 else None)
    # The keep.
    p.box(14, 1, 14, 10, 6, 10, "concrete", "stone", front=both(windows(16, 17, 3, 4, 2, material="black"), lambda i, z: ("stone", 0.52) if z % 4 == 0 else None))
    p.box(13, 0, 24, 12, 8, 3, "concrete", "stone", front=lambda i, z: ("black", 0.2) if z == 25 and 14 <= i <= 23 else None)
    for x in range(13, 25, 3):
        p.box(x, 7, 27, 2, 1, 1, "stone", "stone")
    p.box(16, 2, 27, 6, 4, 4, "slate", "slate", front=lambda i, z: ("window", 0.6) if z == 29 else None)
    # What measures how far a ship is.
    for i in range(-6, 7):
        p.dot(19 + i, 5, 33, "steel", 0.72 if i < 0 else 0.5)
        p.dot(19 + i, 5, 32, "steel", 0.4)
    p.mast(18, 3, 32, 6, "steel", "lamp" if f % 4 < 2 else None)
    p.flag(27, 4, 14, 11, f, size=6)
    _turret(p, 5, 13, 8, 3.5, (-3, 1), 7)
    _turret(p, 33, 13, 8, 3.5, (-3, 1), 7)
    _turret(p, 19, 10, 9, 5.5, (-5, -1, 3), 9)
    return p


def _scaffold(w, d, h, floors, f):
    """An enlarged building going up behind its scaffolding: walls still bare,
    poles and planks, sheets that hide a part of it, a crane that turns."""
    wide, deep = w - 9, 8
    back = d - 3 - deep
    p = Plot(w, d, h + 16)
    for k in range(floors):
        # The top floors are only begun.
        part = wide if k < floors - 1 else wide * 3 // 5
        p.box(3, back, k * 6, part, deep, 6, "concrete", "concrete", front=lambda x, z: ("black", 0.3) if x % 4 in (1, 2) and z % 6 in (2, 3) else ("stone", 0.5) if z % 6 == 0 else None)
        for i in range(5, part + 1, 4):
            for j in (2, 5):
                p.dot(i, back + j, k * 6 + 7, "rust", 0.5)
                p.dot(i, back + j, k * 6 + 6, "rust", 0.3)
    front, top = back + deep + 1, floors * 6 + 2
    for x in range(2, wide + 5, 4):
        for z in range(top if x < 3 + wide * 3 // 5 else top - 6):
            p.dot(x, front, z, "hazard", 0.62 if z % 6 else 0.4)
    for z in range(5, top, 6):
        for x in range(2, wide + 4 if z < top - 6 else 4 + wide * 3 // 5):
            p.dot(x, front, z, "wood", 0.62)
            p.cast(x, front - 1, z)
    # The sheets, on the sunny side.
    for z in range(7, top - 3):
        for x in range(3, 3 + wide // 3):
            if z % 6 != 5:
                p.dot(x, front, z, "white", 0.6 if (x + z) % 5 else 0.5)
    # The crane over it all, its load going round.
    cx, high = wide + 5, h + 8
    for z in range(high):
        p.dot(cx, 6, z, "hazard", 0.66 if z % 3 else 0.4)
        p.dot(cx + 1, 6, z, "hazard", 0.44)
        p.cast(cx, 5, z)
    turn = (0, 1, 2, 3, 3, 2, 1, 0)[f % 8]
    left, right = wide - turn * 2, 5
    for x in range(cx - left, cx + right):
        p.dot(x, 6, high, "hazard", 0.7 if x % 2 else 0.5)
    p.box(cx + right - 3, 5, high - 2, 3, 2, 2, "steel", "steel", shadow=False)
    p.box(cx - 1, 5, high, 3, 2, 3, "white", "glass", shadow=False)
    p.mast(cx, 5, high + 2, 2, "hazard", "lamp" if f % 4 < 2 else None)
    hook = cx - left + 2 + turn
    for z in range(4 + turn):
        p.dot(hook, 6, high - 1 - z, "black", 0.4)
    p.box(hook - 1, 5, high - 7 - turn, 4, 2, 2, "brick", "brick", shadow=False)
    # What waits at its feet.
    p.box(0, d - 3, 0, 3, 2, 2, "hay", "hay")
    p.box(w - 5, d - 4, 0, 4, 3, 2, "brick", "brick")
    return p


def works2(f=0):
    return _scaffold(30, 17, 20, 3, f)


def works3(f=0):
    return _scaffold(36, 20, 32, 5, f)


# Name, model, frames. `owned` flies the country's flag on it.
STAGES = [
    ("works2", works2, 8),
    ("works3", works3, 8),
    ("harbour2", owned(harbour2, 7, 3, 9, 7), 8),
    ("harbour3", owned(harbour3, 22, 5, 8, 8), 8),
    ("terminal2", owned(terminal2, 3, 2, 14, 8), 4),
    ("terminal3", owned(terminal3, 17, 9, 13, 11), 4),
    ("base", owned(base, 20, 4, 5, 9), 4),
    ("strategic", owned(strategic, 25, 14, 5, 9), 4),
    ("sam2", owned(sam2, 12, 5, 6, 12), 8),
    ("shield", owned(shield, 11, 15, 3, 9), 8),
    ("fort2", fort2, 6),
    ("fortress", fortress, 6),
]
