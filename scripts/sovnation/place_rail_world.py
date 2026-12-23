"""The railway stations of the world: a small one, a middle one and a great one
for each family of regions (place_rail.py has Europe's). The colours are the
region's own (Styles.ts), so that each family is told apart further still: a
Tunisian station has green tiles, a Persian one blue.

All have the same plots as Europe's, the tracks at the same rows, a glass vault
and a clock: a station is known at a glance anywhere."""

import numpy as np

from place_kit import Plot, both, door, windows
from place_rail import _canopy, _clock, _platform, _vault
from place_tunisia import arch, palm

# ------------------------------------------------------------------ shared


def _halt():
    p = Plot(29, 23, 34)
    return p


def _quays(p, floor="paving"):
    """The two platforms of a small station, its house behind them."""
    _platform(p, 1, 6, 27, 1)
    if floor != "paving":
        p.box(1, 6, 0, 27, 1, 1, floor, floor, shadow=False)
    _platform(p, 1, 18, 27, 3, "n")


def _hall(p, wall, front, x=6, w=27, rib="white", skin="glass"):
    """The vault of a middle station, between its two platforms."""
    _platform(p, 0, 4, 39)
    _platform(p, 0, 18, 39, 1, "n")
    _vault(p, x, 4, w, 14, 5, 7, wall, front, skin=skin, rib=rib)


def _great(p, wall, front, rib="white", skin="glass"):
    """The same for a great one."""
    _platform(p, 0, 4, 51)
    _platform(p, 0, 18, 51, 2, "n")
    _vault(p, 5, 3, 41, 16, 6, 9, wall, front, skin=skin, rib=rib, every=5)


def _spot(names, xs, z0, z1):
    """Wall pixels in the columns `xs` from one height to the other."""
    return lambda x, z: names if z0 <= z <= z1 and x in xs else None


# ----------------------------------------- the Maghreb, the East, Persia, India


def _arcade(x0, x1, every=4, h=3, wide=2, material="door"):
    """A row of round arches, each in its frame of pale stone."""
    return both(*(arch(x, h, wide, material) for x in range(x0, x1 - wide + 2, every)))


def _crenels(p, x, y, z, w, d, material="wall"):
    for i in range(x, x + w, 2):
        p.dot(i, y + d, z + 1, material, 0.62)
        p.dot(i, y, z + 1, material, 0.72)


def _tiles(p, x, y, z, w, d=3, rise=2):
    """The strip of glazed tiles that runs along the top of a white wall."""
    p.gable(x, y, z, w, d, rise, "roof", "wall")


def orient_halt(f=0):
    """White walls, an arcade, green tiles, a small dome."""
    p = _halt()
    p.box(5, 1, 0, 19, 5, 6, "flat", "wall", front=_arcade(7, 21, 4, 3))
    _tiles(p, 5, 3, 6, 19)
    p.box(11, 1, 6, 7, 5, 4, "flat", "wall", front=_clock(14, 8, False))
    p.dome(14.5, 3.5, 10, 3, "copper", flat=1.1)
    p.mast(14, 3, 13, 1, "gold")
    _quays(p)
    palm(p, 2, 5, 7)
    palm(p, 26, 5, 6)
    _canopy(p, 8, 19, 13, 2, 3)
    p.flag(23, 2, 6, 7, f)
    return p


def orient_station(f=0):
    """An arcade under tiles, a tall gate with its clock, a dome behind it."""
    p = Plot(39, 25, 44)
    _hall(p, "wall", _arcade(8, 31, 4, 4))
    p.box(8, 16, 0, 23, 6, 6, "flat", "wall", front=_arcade(10, 29, 4, 3))
    _tiles(p, 8, 19, 6, 23)
    p.box(15, 17, 0, 9, 6, 12, "flat", "wall", front=both(
        arch(18, 4, 3), _clock(19, 8, ring="roof"), lambda x, z: ("roof", 0.6) if z == 0 and x % 2 else None))
    _crenels(p, 15, 17, 12, 9, 6)
    p.dome(19.5, 19, 12, 3.6, "copper", flat=1.1)
    p.mast(19, 18, 16, 2, "gold")
    palm(p, 5, 22, 7)
    palm(p, 34, 22, 6)
    p.flag(29, 20, 8, 7, f)
    return p


def orient_terminus(f=0):
    """The long arcade, the great dome on its drum, the square clock tower."""
    p = Plot(51, 30, 60)
    _great(p, "wall", _arcade(7, 44, 5, 5))
    p.box(8, 19, 0, 37, 6, 7, "flat", "wall", front=both(
        _arcade(17, 43, 4, 4), lambda x, z: ("roof", 0.6) if z == 6 and x % 2 else None))
    _tiles(p, 14, 22, 7, 31)
    p.box(22, 20, 0, 13, 6, 12, "flat", "wall", front=both(
        arch(26, 5, 5), _clock(28, 9, ring="roof"), _spot(("roof", 0.6), (23, 24, 32, 33), 3, 9)))
    _crenels(p, 22, 20, 12, 13, 6)
    p.round(28.5, 22.5, 12, 4.4, 2, "wall", "wall", front=lambda x, z: "window" if x % 2 else None)
    p.dome(28.5, 22.5, 14, 4.6, "copper", flat=1.15)
    p.mast(28, 22, 19, 3, "gold")
    for x in (17, 40):
        p.dome(x + 0.5, 22, 8, 2.3, "copper", flat=1.1)
    # The tower: the hour on its four sides, no call from up there.
    p.box(4, 18, 0, 7, 7, 25, "flat", "wall", front=both(
        _clock(7, 20, ring="roof"),
        windows(6, 6, 2, 4, 2, x1=8, z1=13), arch(6, 4, 3)))
    _crenels(p, 4, 18, 25, 7, 7)
    p.box(5, 19, 25, 5, 5, 4, "flat", "wall", front=arch(7, 28, 1))
    p.hip(5, 19, 29, 5, 5, 3, "roof", "roof")
    p.mast(7, 21, 33, 1, "gold")
    palm(p, 14, 28, 7)
    palm(p, 46, 27, 7)
    p.flag(43, 23, 9, 9, f, size=5)
    return p


# --------------------------------------------------- Russia and the cold plains


def _tent(p, x, y, z, w, rise, roof="roof"):
    """A steep tent of four sides, a gilded tip: no cross, it's a station."""
    mask = (p.x >= x) & (p.x < x + w) & (p.y >= y) & (p.y < y + w)
    a = np.maximum(np.abs(p.x + 0.5 - x - w / 2), np.abs(p.y + 0.5 - y - w / 2)) / (w / 2)
    top = z + 1 + np.round(rise * np.clip(1 - a, 0, 1) ** 1.15)
    across = np.abs(p.x + 0.5 - x - w / 2) > np.abs(p.y + 0.5 - y - w / 2)
    west, north = p.x + 0.5 < x + w / 2, p.y + 0.5 < y + w / 2
    lit = np.where(across, np.where(west, 0.76, 0.36), np.where(north, 0.84, 0.54))
    p.solid(mask, top, z, roof, roof, light=lit)
    p.mast(x + w // 2, y + w // 2, z + rise, 2, "gold")


def _trim(x0, x1, z, every=4, tall=2):
    """White pillars and white frames round the windows."""

    def front(x, z_):
        if not x0 <= x <= x1:
            return None
        k = (x - x0) % every
        if k == 0 or z_ == z + tall:
            return "white", 0.6
        if k == every // 2 and z <= z_ < z + tall:
            return "window", 0.42
        return None

    return front


def _bow(p, x, y, z, w, wall="white", eye="main"):
    """A round gable like a row of kokoshniks, on the front edge of a roof."""
    for i in range(w):
        t = (i + 0.5) / w * 2 - 1
        for k in range(int(round(w * 0.42 * (1 - t * t) ** 0.5)) + 1):
            rim = k >= int(round(w * 0.42 * (1 - t * t) ** 0.5))
            p.dot(x + i, y + 1, z + k + 1, wall if rim else eye, 0.7 if rim else 0.5)


def russia_halt(f=0):
    """A painted house with white frames, a tent over its door."""
    p = _halt()
    p.box(5, 1, 0, 19, 5, 6, "roof", "wall", front=both(door(14, 3, 1), _trim(5, 23, 2, 3)))
    p.gable(5, 1, 6, 19, 5, 4, "roof", "wall", over=1)
    p.box(11, 2, 6, 7, 4, 5, "roof", "wall", front=both(_clock(14, 8, False), _spot(("white", 0.6), (11, 17), 0, 99)))
    _tent(p, 11, 0, 11, 7, 9)
    _quays(p)
    for x in (3, 25):
        p.mast(x, 5, 1, 5, "ink", "white")
    _canopy(p, 8, 19, 13, 2, 3)
    p.flag(2, 3, 0, 12, f)
    return p


def russia_station(f=0):
    """Painted walls and white pillars, a round gable, two tents."""
    p = Plot(39, 25, 52)
    _hall(p, "wall", _trim(6, 32, 1, 4, 3))
    p.box(9, 16, 0, 21, 6, 8, "roof", "wall", front=both(
        _spot(("door", 0.3), (17, 18, 20, 21), 0, 3), _trim(9, 29, 2, 4)))
    p.gable(9, 16, 8, 21, 6, 3, "roof", "wall")
    p.box(14, 17, 0, 11, 6, 11, "roof", "wall", front=both(
        _spot(("door", 0.3), (18, 19, 20), 0, 3), _clock(19, 8), _spot(("white", 0.6), (14, 24), 0, 99),
        _spot(("white", 0.6), range(14, 25), 4, 4)))
    _bow(p, 14, 22, 11, 11)
    for x in (6, 28):
        p.box(x, 16, 0, 5, 5, 12, "roof", "wall", front=_trim(x, x + 4, 7, 4, 3))
        p.box(x, 20, 0, 5, 1, 1, "white", "white")
        _tent(p, x - 1, 15, 12, 7, 11)
    p.flag(19, 19, 13, 9, f)
    return p


def russia_terminus(f=0):
    """The tower in tiers of the great stations of Moscow, its star of gold."""
    p = Plot(51, 30, 74)
    _great(p, "wall", _trim(5, 45, 1, 5, 4))
    p.box(12, 19, 0, 34, 6, 9, "roof", "wall", front=both(
        _spot(("door", 0.3), (24, 25, 27, 28, 30, 31), 0, 3), _trim(12, 45, 5, 3), _trim(12, 45, 1, 3)))
    p.gable(12, 19, 9, 34, 6, 3, "roof", "wall")
    p.box(21, 20, 0, 13, 6, 12, "roof", "wall", front=both(
        _spot(("door", 0.3), (24, 25, 27, 28, 30, 31), 0, 4), _spot(("white", 0.6), (21, 33), 0, 99),
        _spot(("window", 0.45), (23, 25, 27, 29, 31), 7, 9), _spot(("white", 0.6), range(21, 34), 5, 5)))
    _bow(p, 21, 25, 12, 13)
    p.box(39, 18, 0, 7, 7, 13, "roof", "wall", front=_trim(39, 45, 7, 3, 3))
    _tent(p, 38, 17, 13, 9, 11)
    # Tier upon tier, each a little narrower.
    p.box(4, 18, 0, 9, 8, 15, "white", "wall", front=both(
        _clock(8, 12), _spot(("white", 0.6), (4, 12), 0, 99), _spot(("door", 0.3), (7, 8, 9), 0, 4),
        _spot(("white", 0.62), range(4, 13), 6, 6), _spot(("window", 0.42), (6, 10), 8, 9)))
    for k, (w, h) in enumerate(((7, 5), (5, 5), (3, 4))):
        z = 15 + (0, 5, 10)[k]
        x, y = 4 + (9 - w) // 2, 18 + (8 - w) // 2
        p.box(x, y, z, w, w, h, "white", "wall", front=lambda i, k_, x=x, z=z, h=h: (
            ("white", 0.62) if k_ == z + h - 1 else ("window", 0.42) if (i - x) % 2 and k_ > z else None))
    _tent(p, 6, 19, 29, 5, 9)
    p.dot(8, 22, 41, "gold", 0.9)
    p.flag(27, 22, 15, 9, f, size=5)
    return p


# --------------------------------------------------------------- the Far East


def _swept(p, x, y, z, w, d, rise, roof="roof", ridge="roof2", tip="gold"):
    """A roof that comes down in a curve and lifts its corners."""
    mask = (p.x >= x) & (p.x < x + w) & (p.y >= y) & (p.y < y + d)
    a = np.minimum(p.x - x + 0.5, x + w - 0.5 - p.x)
    b = np.minimum(p.y - y + 0.5, y + d - 0.5 - p.y)
    half = d / 2
    t = np.clip(np.minimum(a * 0.9, b) / half, 0, 1)
    up = np.round(rise * t**1.55)
    corner = (a < 2) & (b < 2)
    top = z + 1 + up + corner
    side = a * 0.9 < b
    west, north = p.x - x + 0.5 <= w / 2, p.y - y + 0.5 <= half
    lit = np.where(side, np.where(west, 0.74, 0.36), np.where(north, 0.84, 0.5 + 0.2 * t))
    # The rows of tiles, and their pale ends along the eaves.
    lit = lit - 0.07 * ((p.x - x) % 2 == 1) * ~side
    eaves = p.y == y + d - 1
    peak = b > half - 1
    keeps = peak & (a * 0.9 >= half - 1)

    def cover(i, j):
        return ridge if keeps[j, i] or eaves[j, i] else roof

    p.solid(mask, top, z, cover, roof, light=np.where(keeps, 0.8, np.where(eaves, 0.74, lit)))
    for i in (x, x + w - 1):
        p.dot(i, y + d, z + 2, tip, 0.8)
    m = int(np.ceil((half - 1) / 0.9))
    for i in (x + m, x + w - 1 - m):
        p.dot(i, y + half, z + 2 + rise, tip, 0.85)


def _posts(x0, x1, every=4, material="red", wall=("window", 0.4), z0=1, z1=3):
    """Lacquered pillars, paper or glass between them."""

    def front(x, z):
        if not x0 <= x <= x1:
            return None
        if (x - x0) % every == 0:
            return material, 0.56
        return wall if z0 <= z <= z1 else None

    return front


def asia_halt(f=0):
    """Pillars, paper doors and a roof like wings."""
    p = _halt()
    p.box(6, 1, 0, 17, 5, 7, "roof", "wall", front=both(
        _clock(14, 4, False), _posts(6, 22, 4, z1=4)))
    _swept(p, 3, 0, 7, 23, 7, 5)
    _quays(p)
    for x in (3, 25):
        p.mast(x, 5, 1, 4, "wood")
        p.dot(x, 6, 4, "red", 0.7)
        p.dot(x, 6, 3, "red", 0.5)
    p.box(9, 19, 3, 11, 2, 1, "roof2", "roof2", rim=0.12)
    for x in (10, 18):
        p.mast(x, 20, 0, 3, "red")
    p.flag(27, 3, 0, 13, f)
    return p


def asia_station(f=0):
    """Two roofs one above the other, the clock between them."""
    p = Plot(39, 25, 52)
    _hall(p, "wall", _posts(6, 32, 4, z1=4))
    p.box(8, 17, 0, 23, 6, 7, "roof", "wall", front=both(
        _spot(("door", 0.34), (18, 19, 20), 0, 3), _posts(8, 30, 4, z1=5)))
    _swept(p, 5, 16, 7, 29, 8, 3)
    p.box(13, 17, 9, 13, 4, 8, "roof", "wall", front=both(_clock(19, 13, ring="red"), _posts(13, 25, 12, wall=None), _posts(15, 23, 8, wall=None)))
    _swept(p, 10, 15, 17, 19, 7, 5)
    for x in (12, 26):
        p.dot(x, 23, 4, "red", 0.8)
        p.dot(x, 23, 3, "red", 0.5)
        p.dot(x, 23, 2, "gold", 0.7)
    p.flag(34, 20, 0, 15, f)
    return p


def asia_terminus(f=0):
    """The great hall between its two clock towers, as in Beijing."""
    p = Plot(51, 30, 66)
    _great(p, "wall", _posts(5, 45, 5, z1=5))
    p.box(7, 19, 0, 37, 7, 8, "roof", "wall", front=both(
        _spot(("door", 0.34), (22, 23, 25, 26, 28, 29), 0, 4), _posts(7, 43, 4, z0=1, z1=6)))
    _swept(p, 8, 18, 8, 35, 9, 3)
    p.box(16, 19, 10, 19, 5, 7, "roof", "wall", front=_posts(16, 34, 3, z0=12, z1=15))
    _swept(p, 12, 17, 17, 27, 9, 6)
    for x in (3, 39):
        p.box(x, 19, 0, 9, 7, 19, "roof", "wall", front=both(
            _clock(x + 4, 14, ring="red"), _posts(x, x + 8, 8, wall=None), windows(x + 2, 3, 2, 3, 2, x1=x + 6, z1=9)))
        _swept(p, x - 2, 18, 19, 13, 9, 3)
        p.box(x + 2, 20, 21, 5, 4, 4, "roof", "red", front=_posts(x + 2, x + 6, 2, "red", z0=22, z1=24))
        _swept(p, x, 18, 25, 9, 7, 4)
    p.flag(25, 21, 24, 9, f, size=5)
    return p


# ------------------------------------------ Africa, the tropics and the islands


def _broad(p, x, y, z, w, d, rise, roof="roof"):
    """A great roof with wide eaves, its ridge of glass and wood."""
    p.hip(x, y, z, w, d, rise, roof, roof)
    half = min(w, d) // 2
    for i in range(x + half, x + w - half):
        p.dot(i, y + d // 2, z + 1 + rise, "wood", 0.72)


def _veranda(p, x, y, w, h, every=4):
    """Wooden posts and a rail along the front of a house."""
    for i in range(x, x + w):
        if (i - x) % every == 0:
            for z in range(1, h + 1):
                p.dot(i, y, z, "wood", 0.62)
        elif (i - x) % every != every // 2:
            p.dot(i, y, 2, "wood", 0.5)


def tropics_halt(f=0):
    """One wide roof on posts over the red earth."""
    p = _halt()
    p.box(2, 0, 0, 25, 6, 0, "clay", "clay", light=0.46, shadow=False)
    p.box(7, 1, 0, 15, 4, 5, "roof", "wall", front=both(
        door(14, 3, 1), windows(9, 2, 3, 9, 2, 0.42, "door")))
    _broad(p, 4, 0, 5, 21, 7, 5)
    _veranda(p, 5, 6, 20, 5, 3)
    p.box(12, 2, 9, 5, 3, 3, "roof2", "wood", front=_clock(14, 11, False))
    p.hip(11, 1, 12, 7, 5, 2, "roof", "roof")
    _quays(p, "clay")
    palm(p, 1, 5, 7)
    palm(p, 27, 4, 6)
    p.box(9, 19, 3, 11, 2, 1, "roof", "wood", rim=0.12)
    for x in (10, 18):
        p.mast(x, 20, 0, 3, "wood")
    p.flag(24, 20, 0, 10, f)
    return p


def tropics_station(f=0):
    """Glass over the trains in a frame of wood, a veranda all along."""
    p = Plot(39, 25, 46)
    p.box(2, 18, 0, 35, 7, 0, "clay", "clay", light=0.46, shadow=False)
    _hall(p, "wood", lambda x, z: ("door", 0.36) if x % 3 and 1 <= z <= 3 else None, rib="wood")
    p.box(8, 17, 0, 23, 5, 6, "roof", "wall", front=both(
        _spot(("door", 0.3), (18, 19, 20), 0, 3), windows(10, 2, 3, 9, 2, 0.42, "door")))
    _broad(p, 5, 15, 6, 29, 9, 5)
    _veranda(p, 6, 23, 27, 5, 3)
    p.box(16, 17, 9, 7, 5, 9, "roof2", "white", front=both(_clock(19, 14), _spot(("wood", 0.6), (16, 22), 9, 18), _spot(("wood", 0.5), range(16, 23), 9, 17)))
    p.hip(14, 16, 18, 11, 7, 4, "roof", "roof")
    palm(p, 3, 23, 8)
    palm(p, 36, 23, 7)
    p.flag(19, 19, 23, 7, f)
    return p


def tropics_terminus(f=0):
    """Roof over roof over roof, open to the breeze, a clock on top."""
    p = Plot(51, 30, 64)
    p.box(2, 19, 0, 47, 10, 0, "clay", "clay", light=0.46, shadow=False)
    _great(p, "wood", lambda x, z: ("door", 0.36) if x % 3 and 1 <= z <= 4 else None, rib="wood")
    p.box(7, 19, 0, 37, 6, 7, "roof", "wall", front=both(
        _spot(("door", 0.3), (23, 24, 25, 27, 28), 0, 4), windows(9, 2, 3, 9, 3, 0.42, "door")))
    _broad(p, 3, 17, 7, 45, 11, 5)
    _veranda(p, 4, 27, 43, 6, 3)
    p.box(13, 19, 11, 25, 6, 5, "roof", "wood", front=lambda x, z: ("glass", 0.62) if x % 3 else ("wood", 0.6))
    _broad(p, 10, 17, 16, 31, 10, 5)
    p.box(21, 19, 20, 9, 6, 8, "roof2", "white", front=both(
        _clock(25, 24), _spot(("wood", 0.6), (21, 29), 0, 99), _spot(("main", 0.56), range(22, 29), 21, 21)))
    p.hip(19, 17, 28, 13, 10, 5, "roof", "roof")
    palm(p, 1, 27, 8)
    palm(p, 49, 27, 8)
    p.flag(25, 21, 34, 8, f, size=5)
    return p


# ---------------------------------------------------------------- the Americas


#: The word above the great stations, the same in English and in French.
def _bulbs(p, x, y, z, w, f=0):
    """A clock on the roof, held up by a frame of steel, with bulbs that run
    round it."""
    tall = 7
    dial = _clock(w // 2, 3)
    for i in range(x, x + w, 3):
        for k in range(1, 3):
            p.dot(i, y + 1, z + k, "ink", 0.42)
    for i in range(w):
        for k in range(tall):
            rim = i in (0, w - 1) or k in (0, tall - 1)
            bulb = rim and (i + k) % 3 == f % 3
            got = dial(i, k) or (("gold", 0.8) if bulb else ("side", 0.56) if rim else ("main", 0.4))
            p.dot(x + i, y + 1, z + 2 + k, *got)
            p.cast(x + i, y, z + 2 + k)


def _fan(x, z, r, panes, clock=2):
    """Half a wheel of glass over the doors, `r` high, its spokes running out
    from the clock."""
    dial = _clock(x, z + clock)

    def front(i, k):
        got = dial(i, k)
        if got:
            return got
        dx, dz = i - x, k - z
        far = np.hypot(dx, dz + 0.5)
        if dz < 0 or far > r + 0.5:
            return None
        if far > r - 0.6 or dz == 0:
            return "white", 0.74
        # The clock stands out on the panes round it.
        turn = np.arctan2(dz + 0.5, dx) / np.pi * panes
        if far > 4 and abs(turn - round(turn)) * far * np.pi / panes < 0.5:
            return "white", 0.62
        return ("glass", 0.58) if dx < dz - clock else ("window", 0.58)

    return front


def _cornice(p, x, y, z, w, d, colour="stone"):
    p.box(x - 1, y - 1, z, w + 2, d + 2, 1, "flat", colour)


def _round_window(x, z, w, h, frame="stone"):
    """A tall window under a round arch, its panes crossed."""
    c = x + (w - 1) / 2

    def front(i, k):
        if not (x - 1 <= i <= x + w and z <= k <= z + h):
            return None
        top = z + h - 1 - (abs(i - c) > w / 2 - 1) - (abs(i - c) > w / 2)
        if k > top + (abs(i - c) <= w / 2):
            return None
        if k > top or i in (x - 1, x + w):
            return frame, 0.6
        return ("window", 0.58) if (i - x) % 2 == 0 else ("glass", 0.5)

    return front


def america_halt(f=0):
    """A brick depot under wide eaves, a clock lit up on the roof."""
    p = _halt()
    p.box(5, 1, 0, 19, 5, 6, "roof", "brick", front=both(
        door(14, 3), windows(7, 2, 3, 9, 2, x1=11), windows(18, 2, 3, 9, 2, x1=22),
        lambda x, z: ("stone", 0.5) if z == 1 else None))
    p.hip(3, 0, 6, 23, 7, 3, "roof", "roof")
    _bulbs(p, 9, 3, 7, 11, f)
    _quays(p)
    for x in (3, 25):
        p.mast(x, 5, 1, 5, "ink", "white")
    _canopy(p, 8, 19, 13, 2, 3)
    p.flag(26, 3, 0, 12, f)
    return p


def america_station(f=0):
    """Brick and pale stone, one great fan of glass with the clock in it."""
    p = Plot(39, 25, 46)
    _hall(p, "brick", both(*(_round_window(x, 1, 2, 4) for x in range(8, 32, 4))))
    p.box(6, 16, 0, 27, 6, 8, "flat", "brick", front=both(
        *(_round_window(x, 1, 2, 5) for x in (8, 29)), lambda x, z: ("stone", 0.5) if z == 0 else None))
    _cornice(p, 6, 16, 8, 27, 6)
    p.box(11, 16, 0, 17, 7, 15, "flat", "stone", front=both(
        _spot(("door", 0.3), (15, 16, 18, 19, 20, 22, 23), 0, 3), _spot(("main", 0.56), range(13, 26), 4, 4),
        _fan(19, 6, 7, 4), _spot(("brick", 0.55), (11, 27), 0, 14)))
    _cornice(p, 11, 16, 15, 17, 7, "white")
    p.hip(12, 16, 16, 15, 6, 3, "roof", "roof")
    p.flag(19, 20, 17, 7, f)
    return p


def america_terminus(f=0):
    """The hall of a great city: a fan of glass over its gates, a tower of brick."""
    p = Plot(51, 30, 66)
    _great(p, "brick", both(*(_round_window(x, 1, 3, 5) for x in range(7, 45, 5))))
    p.box(12, 19, 0, 34, 6, 9, "flat", "brick", front=both(
        *(_round_window(x, 1, 2, 6) for x in (14, 41)), lambda x, z: ("stone", 0.5) if z == 0 else None))
    _cornice(p, 12, 19, 9, 34, 6)
    p.box(17, 19, 0, 25, 7, 19, "flat", "stone", front=both(
        _spot(("door", 0.3), [x for x in range(20, 39) if x % 4], 0, 4), _spot(("main", 0.56), range(19, 40), 5, 5),
        _fan(29, 7, 10, 6), _spot(("brick", 0.55), (17, 18, 40, 41), 0, 18)))
    _cornice(p, 17, 19, 19, 25, 7, "white")
    p.hip(18, 19, 20, 23, 6, 4, "roof", "roof")
    p.box(3, 18, 0, 8, 7, 27, "flat", "brick", front=both(
        _clock(7, 22), _spot(("stone", 0.6), (3, 10), 0, 99), windows(5, 6, 2, 4, 2, x1=9, z1=17), door(6, 3, 2),
        _spot(("stone", 0.6), range(3, 11), 18, 18)))
    _cornice(p, 3, 18, 27, 8, 7)
    p.box(4, 19, 28, 6, 5, 4, "flat", "brick", front=_round_window(6, 28, 2, 3))
    p.hip(3, 18, 32, 8, 7, 5, "copper", "copper")
    p.mast(7, 21, 38, 2, "gold")
    p.flag(29, 22, 23, 8, f, size=4)
    return p


FAMILIES = ("orient", "russia", "asia", "tropics", "america")
RAIL_WORLD = [
    (f"{family}_{size}", globals()[f"{family}_{size}"], 4)
    for family in FAMILIES
    for size in ("halt", "station", "terminus")
]
