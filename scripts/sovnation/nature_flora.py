"""Every plant of SovNation: a function draws it at an age (see nature_kit.py).

Ages: 0 a sapling, 1 young, 2 grown, 3 old. A plant of the small lattice stays
within 14 by 17 pixels around its foot; a GIANT may fill the whole cell.
"""

import numpy as np

from nature_kit import Plant

SIZE = (0.42, 0.7, 1.0, 1.12)
FLORA: dict[str, tuple] = {}


def flora(name, *, giant=False, ages=(0, 1, 2, 3), grown=3):
    """Registers a plant: `grown` pictures of it once grown, one of the rest."""

    def keep(f):
        FLORA[name] = (f, giant, ages, grown)
        return f

    return keep


def broad(p: Plant, k, mat, *, rx=5.0, ry=4.6, up=6.6, trunk=2.0, bark="bark", twig=0.3, clumps=6, size=0.46, second=None, dead=False, w=1, rough=0.2):
    rx, ry, up = rx * k, ry * k, up * k
    rx *= 0.93 + p.rng.random() * 0.14
    p.cast(1.6 * k, -0.4, rx * 0.95, 1.9 * k + 0.3)
    p.trunk(0, 0, up - ry * 0.4, bark, w if k > 0.8 else 1)
    p.crown(0, up, rx, ry, mat, twig=twig, clumps=clumps, size=size, second=second, rough=rough)
    p.rim()
    if dead:  # an old tree shows a dry branch
        a = 0.7 + p.rng.random() * 1.6
        p.line(np.cos(a) * rx * 0.4, up + np.sin(a) * ry * 0.4, np.cos(a) * rx * 1.05, up + np.sin(a) * ry * 1.12, "barkgrey", 0.6, 0.9)


@flora("spruce")
def spruce(p, a, v):
    k = SIZE[a]
    p.cast(1.8 * k, -0.6, 3.6 * k, 1.5 * k + 0.2)
    p.conifer(12.4 * k + v * 0.5, 3.7 * k, "spruce", tiers=(2, 3, 4, 5)[a], foot=1)
    p.rim(0.16)


@flora("fir")
def fir(p, a, v):
    k = SIZE[a]
    p.cast(1.8 * k, -0.6, 4 * k, 1.6 * k + 0.2)
    p.conifer(11 * k + v * 0.6, 4.4 * k, "fir", tiers=(2, 3, 4, 4)[a], foot=1, droop=0.7)
    p.rim(0.16)


@flora("pine")
def pine(p, a, v):
    k = SIZE[a]
    p.cast(2 * k, -0.5, 3.4 * k, 1.4 * k + 0.2)
    p.trunk(0, 0, 8.5 * k, "barkred")
    p.crown(-0.2, 9 * k, 3.7 * k, 3.1 * k, "pine", clumps=5, size=0.5)
    if a > 1:
        p.puff(2.2 * k, 6 * k, 2 * k, 1.3 * k, "pine", base=-0.05)
        p.puff(-2.4 * k, 5.4 * k, 1.8 * k, 1.2 * k, "pine")
    p.rim()


@flora("larch")
def larch(p, a, v):
    k = SIZE[a]
    p.cast(1.7 * k, -0.6, 3.2 * k, 1.4 * k + 0.2)
    p.conifer(12 * k + v * 0.5, 3.5 * k, "larch", tiers=(2, 3, 5, 5)[a], foot=1, thin=0.14, twig=0.3)
    p.rim(0.14)


@flora("birch")
def birch(p, a, v):
    k = SIZE[a]
    p.cast(1.8 * k, -0.4, 3.2 * k, 1.4 * k + 0.2)
    p.crown(0, 7.6 * k, 3.5 * k, 4.6 * k, "birch", clumps=6, size=0.44, twig=0.22, rough=0.4)
    p.rim(0.18)
    p.trunk(0, 0, 4.2 * k, "barkpale")
    if a > 1:
        p.dot(0, 1, "bark", 0.4)
        p.dot(0, 6.6 * k, "barkpale", 0.7)
        p.dot(0, 9 * k, "barkpale", 0.8)


@flora("oak")
def oak(p, a, v):
    broad(p, SIZE[a], "oak", rx=5.6, ry=4.7, up=6.6, dead=a == 3, w=2, clumps=7)


@flora("beech")
def beech(p, a, v):
    broad(p, SIZE[a], "beech", rx=4.9, ry=5.0, up=7.4, bark="barkgrey", dead=a == 3)


@flora("maple")
def maple(p, a, v):
    broad(p, SIZE[a], "maple", rx=4.7, ry=4.9, up=7.2, dead=a == 3)


@flora("poplar")
def poplar(p, a, v):
    k = SIZE[a]
    p.cast(1.8 * k, -0.4, 2.2 * k, 1.2 * k + 0.2)
    p.trunk(0, 0, 3 * k, "barkgrey")
    p.crown(0, 7.6 * k, 2.3 * k, 6 * k, "birch", clumps=6, size=0.4, twig=0.3, rough=0.3)
    p.rim(0.18)


@flora("willow")
def willow(p, a, v):
    k = SIZE[a]
    p.cast(1.6 * k, -0.4, 5 * k, 1.8 * k + 0.2)
    p.trunk(0, 0, 5 * k, "bark", 2 if a > 1 else 1)
    p.crown(0, 7 * k, 5.2 * k, 3.6 * k, "willow", clumps=6, twig=0.3)
    for x in np.arange(-5.4 * k, 5.6 * k, 1.0):  # hanging boughs
        low = 6 * k - (3.2 + p.rng.random() * 2.4) * k
        for y in np.arange(low, 6.4 * k):
            if p.rng.random() < 0.8:
                p.dot(x, y, "willow" + ("~" if p.rng.random() < 0.3 else ""), 0.62 - x * 0.05 / k - (1 if int(round(x)) % 2 else 0) * 0.2)


@flora("cherry")
def cherry(p, a, v):
    broad(p, SIZE[a], "cherry", rx=5.0, ry=3.9, up=6.0, clumps=7, size=0.4)


@flora("holm")
def holm(p, a, v):
    broad(p, SIZE[a], "holm", rx=5.0, ry=4.0, up=5.4, twig=0, clumps=6)


@flora("corkoak")
def corkoak(p, a, v):
    k = SIZE[a]
    p.cast(1.8 * k, -0.4, 5.2 * k, 1.8 * k + 0.2)
    p.crown(-0.4 * k, 7.2 * k, 4.6 * k, 3.4 * k, "cork", clumps=6, rough=0.34)
    p.puff(3.2 * k, 5.8 * k, 2.6 * k, 1.8 * k, "cork", rough=0.3)
    p.rim()
    # The bark is stripped from its foot: red below, pale above.
    p.trunk(0, 0, 3.6 * k, "barkred", 2 if a > 1 else 1)
    if a > 1:
        p.dot(0, 3.4 * k, "barkpale", 0.5)
        p.dot(1, 3.4 * k, "barkpale", 0.3)
        p.line(1, 3.4 * k, 3 * k, 4.6 * k, "bark", 0.5)


@flora("stonepine")
def stonepine(p, a, v):
    k = SIZE[a]
    p.cast(2.6 * k, -0.4, 5.4 * k, 1.7 * k + 0.2)
    p.trunk(0, 0, 8 * k, "barkred")
    if a > 1:
        p.line(0, 5 * k, -2.6 * k, 8 * k, "barkred", 0.5)
        p.line(0, 5.6 * k, 2.6 * k, 8 * k, "barkred", 0.35)
    # A parasol: flat below, domed above.
    p.puff(0, 9.6 * k, 5.9 * k, 2.6 * k, "stone", gain=0.6)
    for i in range(6 if a else 2):
        x = (-4 + i * 1.6) * k
        p.puff(x, (10.3 - abs(x) * 0.12 / k) * k, 1.9 * k, 1.5 * k, "stone", base=0.08 - i * 0.03)
    p.rim(0.2)


@flora("cypress")
def cypress(p, a, v):
    k = SIZE[a]
    p.cast(2 * k, -0.4, 1.8 * k, 1 * k + 0.2)
    n = int(13 * k)
    for i in range(n):
        t = i / max(1, n - 1)
        half = 0.4 + 1.7 * k * np.sin(min(1.0, (1 - t) * 1.5 + 0.04) * 1.571)
        for x in range(-3, 4):
            if abs(x) <= half:
                p.dot(x, i, "cypress", 0.52 - x * 0.2 + (p.rng.random() - 0.5) * 0.2)
    p.rim(0.14)


@flora("maquis", ages=(1, 2), grown=3)
def maquis(p, a, v):
    k = SIZE[a]
    p.cast(1.2 * k, -0.4, 4.4 * k, 1.5 * k)
    for i in range(3):
        x = (-2.7 + i * 2.5 + p.rng.random()) * k
        p.crown(x, (1.6 + p.rng.random() * 1.2) * k, 2.2 * k, 1.8 * k, "maquis" if i != v else "holm", clumps=3, size=0.55)
    p.rim(0.2)
    for i in range(3):
        p.dot(p.rng.integers(-4, 5) * k, p.rng.integers(1, 4) * k, ("bloomw", "bloomy", "bloomv")[v % 3], 0.8)


@flora("olive")
def olive(p, a, v):
    k = SIZE[a]
    p.cast(1.6 * k, -0.4, 4.6 * k, 1.6 * k)
    p.trunk(-1, 0, 3.4 * k, "barkgrey", 2 if a > 1 else 1, lean=1)
    p.crown(0, 5.4 * k, 4.4 * k, 3.4 * k, "olive", clumps=6, size=0.42, rough=0.36)
    p.rim(0.2)


@flora("palm")
def palm(p, a, v):
    k = SIZE[a]
    p.cast(2.8 * k, -0.6, 4 * k, 1.5 * k)
    top, lean = 8.6 * k, (v - 1) * 0.9
    p.trunk(0, 0, top, "bark", 1, lean=lean)
    for i in range(int(top)):
        if i % 2:
            p.dot(lean * i / top, i, "bark", 0.85)
    n = int(5.6 * k + 1)
    for ang in (3.5, -0.4, 2.7, 0.45, 2.1, 1.05, 1.57, 3.9, -0.8):
        p.frond(lean, top, ang + (p.rng.random() - 0.5) * 0.3, n, "palm", droop=0.16)
    if a > 1:
        for x in (-1, 0, 1):
            p.dot(lean + x, top - 1.2, "fruit", 0.55 - 0.15 * x)


@flora("cocopalm")
def cocopalm(p, a, v):
    k = SIZE[a]
    p.cast(3.4 * k, -0.6, 4 * k, 1.4 * k)
    top, lean = 9.6 * k, (2.4, -2.2, 1.4)[v % 3] * k
    n = int(top)
    for i in range(n + 1):
        p.dot(lean * (i / n) ** 1.7, i, "barkgrey", 0.62 if i % 2 else 0.4)
    for ang in (3.5, -0.4, 2.8, 0.35, 2.2, 0.95, 1.6, 4.0, -0.9):
        p.frond(lean, top, ang + (p.rng.random() - 0.5) * 0.3, int(5.2 * k + 1), "coco", droop=0.2)


@flora("acacia")
def acacia(p, a, v):
    k = SIZE[a]
    p.cast(2.4 * k, -0.4, 5.6 * k, 1.5 * k)
    p.trunk(0, 0, 4 * k, "bark")
    p.line(0, 3 * k, -3 * k, 7 * k, "bark", 0.55)
    p.line(0, 3 * k, 3 * k, 6.8 * k, "bark", 0.4)
    p.line(0, 3 * k, 0.6 * k, 7 * k, "bark", 0.5)
    # Flat plates of leaves.
    for x, y, r in ((0.4, 8.6, 6.2), (-2.8, 7.2, 3.4), (3.4, 7.0, 3.2)):
        p.puff(x * k, y * k, r * k, 1.5 * k, "acacia", rough=0.4, base=0.06)
    p.rim(0.2)


@flora("thorn", ages=(1, 2), grown=3)
def thorn(p, a, v):
    k = SIZE[a]
    p.cast(1.2 * k, -0.4, 3.6 * k, 1.2 * k)
    for i in range(9):
        t = 0.35 + i * 0.3
        p.line(0, 0.4, np.cos(t) * 4.2 * k, np.sin(t) * 4 * k, "barkgrey", 0.4, 0.75)
    for i in range(9):
        t = 0.4 + p.rng.random() * 2.4
        p.dot(np.cos(t) * 4 * k, np.sin(t) * 3.8 * k, "acacia", 0.4 + p.rng.random() * 0.5)


@flora("termites", ages=(2,), grown=2)
def termites(p, a, v):
    p.cast(2, -0.4, 2.6, 1.1)
    for x, h in ((-1, 5), (1, 4), (0, 7)):
        for i in range(h):
            half = 1.3 * (1 - i / h) ** 0.7
            for c in range(-2, 3):
                if abs(c) <= half:
                    p.dot(x + c, i, "redrock", 0.62 - c * 0.2)


@flora("saguaro", ages=(0, 2), grown=3)
def saguaro(p, a, v):
    k = 0.5 if a == 0 else 1.0
    p.cast(2 * k, -0.4, 2.4 * k, 1 * k)
    h = int((11 if v != 1 else 9) * k)
    for i in range(h):
        p.dot(0, i, "cactus", 0.78)
        p.dot(1, i, "cactus", 0.36)
    if a:
        arms = ((-3, 4, 8), (4, 5, 9)) if v == 0 else ((-3, 5, 8),) if v == 1 else ((4, 3, 7), (-2, 6, 9))
        for x, y0, y1 in arms:
            p.line(0, y0, x, y0, "cactus", 0.5)
            for y in range(y0, y1):
                p.dot(x, y, "cactus", 0.72 if x < 0 else 0.52)
    p.dot(0, h, "bloomw", 0.8)


@flora("joshua", ages=(0, 2), grown=3)
def joshua(p, a, v):
    k = 0.55 if a == 0 else 1.0
    p.cast(2 * k, -0.4, 4 * k, 1.3 * k)
    p.trunk(0, 0, 4 * k, "barkgrey")
    tips = ((-3.4, 7.4), (3.2, 7.8), (0.2, 9.6), (-1.6, 5.4)) if v != 1 else ((-3, 8.6), (2.6, 6.2), (0.8, 9.8))
    for x, y in tips:
        p.line(0, 3.4 * k, x * k, y * k, "barkgrey", 0.5)
        p.puff(x * k, y * k, 1.8 * k, 1.7 * k, "agave", rough=0.7)


@flora("agave", ages=(2,), grown=3)
def agave(p, a, v):
    p.cast(1, -0.6, 3.4, 1.2)
    if v == 2:  # prickly pears
        for x, y in ((-1.6, 1.6), (1.4, 1.5), (0, 3.6), (2.4, 3.7), (-2.6, 3.8)):
            p.puff(x, y, 1.5, 1.6, "cactus", rough=0.05)
            p.dot(x, y + 1.6, "bloomr", 0.6)
        p.rim(0.16)
        return
    for ang in (3.3, -0.2, 2.8, 0.3, 2.3, 0.8, 1.9, 1.25, 1.57):
        p.line(0, 0, np.cos(ang) * 4, np.sin(ang) * 3.6 + 0.4, "agave", 0.35, 0.8 if ang > 1.4 else 0.6)
    if v == 1:
        p.line(0, 2, 0.6, 9, "agave", 0.5)
        for y, w in ((7, 2), (9, 1), (5.6, 1)):
            for x in range(-w, w + 1):
                p.dot(0.6 + x, y, "bloomy", 0.65)


@flora("tumble", ages=(2,), grown=2)
def tumble(p, a, v):
    p.cast(1, -0.4, 3, 1)
    p.puff(-1.4 if v else 0, 1.6, 2.6, 1.9, "straw", rough=0.8, gain=0.9)
    p.puff(2, 1, 1.5, 1.2, "maquis" if v else "straw", rough=0.6)


@flora("jungle")
def jungle(p, a, v):
    k = SIZE[a]
    broad(p, k, ("jungle", "canopy", "jungle")[v % 3], rx=5.6, ry=4.6, up=7.6, twig=0, clumps=8, size=0.4, second="canopy" if v == 0 else None)


@flora("lush")
def lush(p, a, v):
    broad(p, SIZE[a], "canopy", rx=5.0, ry=4.2, up=7.0, twig=0, clumps=7, size=0.42, second="fresh")
    if a > 1 and v == 1:
        for i in range(6):
            p.dot(p.rng.integers(-4, 4), 5 + p.rng.integers(0, 6), "bloomr", 0.7)


@flora("treefern", ages=(1, 2), grown=3)
def treefern(p, a, v):
    k = SIZE[a]
    p.cast(1.4 * k, -0.5, 4.4 * k, 1.5 * k)
    if v == 1:  # banana leaves
        p.trunk(0, 0, 3 * k, "fresh", 2)
        for ang in (3.1, 0.1, 2.5, 0.7, 1.9, 1.3):
            n = int(5.6 * k)
            p.frond(0, 3.4 * k, ang, n, "fresh", droop=0.13, lit=0.66)
        return
    p.trunk(0, 0, 4 * k, "bark")
    for ang in (3.4, -0.3, 2.9, 0.2, 2.4, 0.7, 1.9, 1.2):
        p.frond(0, 4.4 * k, ang, int(5.4 * k), "fern", droop=0.14, lit=0.62)


@flora("mangrove")
def mangrove(p, a, v):
    k = SIZE[a]
    p.cast(1.2 * k, -0.6, 5 * k, 1.6 * k)
    for x in (-3.6, -1.8, 0, 1.9, 3.7):  # legs in the mud
        p.line(x * k, -0.8, x * 0.35 * k, 3.4 * k, "barkgrey", 0.34, 0.62)
    p.crown(0, 5.8 * k, 5.2 * k, 3.4 * k, "mangrove", clumps=7, size=0.42)
    p.rim(0.2)


@flora("bamboo", ages=(1, 2), grown=3)
def bamboo(p, a, v):
    k = SIZE[a]
    p.cast(1.4 * k, -0.4, 3.8 * k, 1.4 * k)
    for x in (-3, -1, 1, 3):
        x += (v - 1) * 0.5
        h = (9.5 - abs(x) * 0.8 + p.rng.random() * 1.6) * k
        for i in range(int(h)):
            p.dot(x * (1 + 0.04 * i), i, "bamboo", 0.35 if i % 3 == 0 else 0.7)
        p.puff(x * 1.35, h, 2.3 * k, 2.3 * k, "bamboo", rough=0.85, base=0.04 - x * 0.02)
        p.puff(x * 1.1, h * 0.6, 1.6 * k, 1.6 * k, "bamboo", rough=0.9, base=-0.12)


@flora("gum")
def gum(p, a, v):
    k = SIZE[a]
    p.cast(2.2 * k, -0.4, 4.2 * k, 1.5 * k)
    p.trunk(0, 0, 6 * k, "barkpale")
    p.line(0, 4 * k, -2.6 * k, 8 * k, "barkpale", 0.7)
    p.line(0, 5 * k, 2.8 * k, 8.4 * k, "barkpale", 0.5)
    for x, y, r in ((-2.9, 8.4, 2.5), (2.9, 8.2, 2.4), (0, 10.4, 2.8), (0.8, 7.4, 1.7)):
        p.puff(x * k, y * k, r * k, r * 0.78 * k, "gum", rough=0.5)
    p.rim(0.18)


@flora("araucaria")
def araucaria(p, a, v):
    k = SIZE[a]
    p.cast(2.2 * k, -0.4, 4.4 * k, 1.4 * k)
    p.trunk(0, 0, 9.5 * k, "bark")
    # Arms bent up like a candlestick.
    for y, r in ((6.6, 5.2), (8.8, 4.4), (10.8, 3)):
        for x in np.arange(-r * k, r * k + 0.1):
            lift = (x / (r * k)) ** 2 * 1.4
            p.dot(x, y * k + lift, "fir", 0.62 - x * 0.05)
            p.dot(x, y * k + lift + 1, "fir", 0.8 - x * 0.05)
    p.rim(0.14)


@flora("teak")
def teak(p, a, v):
    broad(p, SIZE[a], "teak", rx=4.6, ry=4.6, up=7.6, bark="barkgrey", twig=0, clumps=6)


@flora("dragon", ages=(1, 2), grown=2)
def dragon(p, a, v):
    k = SIZE[a]
    p.cast(2 * k, -0.4, 5 * k, 1.5 * k)
    p.trunk(0, 0, 4 * k, "barkgrey", 2 if a > 1 else 1)
    for x in (-3.6, -1.4, 1.6, 3.8):
        p.line(0.4, 3.6 * k, x * k, 7.4 * k, "barkgrey", 0.6)
    p.puff(0, 8.2 * k, 5.8 * k, 2.2 * k, "cypress", gain=0.7, rough=0.2)
    for i in range(8):
        p.puff((-4.4 + i * 1.25) * k, (8.8 - abs(i - 3.5) * 0.18) * k, 1.1 * k, 1.1 * k, "maquis", rough=0.3, base=0.06 - i * 0.02)
    p.rim(0.16)


# ---------------------------------------------------------------- the giants


@flora("kapok", giant=True)
def kapok(p, a, v):
    k = SIZE[a] * 0.92
    p.cast(3.4 * k, -1, 9 * k, 3 * k)
    p.trunk(-1, 0, 15 * k, "barkgrey", 3 if a > 1 else 2)
    if a > 1:  # its buttresses
        for i in range(4):
            p.dot(-2 - (1 if i < 1 else 0), i, "barkgrey", 0.8)
            p.dot(2 + (1 if i < 1 else 0), i, "barkgrey", 0.2)
        p.line(0, 9 * k, -6 * k, 15 * k, "barkgrey", 0.6)
        p.line(1, 9 * k, 6 * k, 14 * k, "barkgrey", 0.4)
    p.crown(0, 17 * k, 9.4 * k, 5.4 * k, "canopy", clumps=11, size=0.34, second="fresh" if v else "jungle")
    p.rim(0.22)


@flora("sequoia", giant=True)
def sequoia(p, a, v):
    k = SIZE[a] * 0.95
    p.cast(3 * k, -0.8, 6 * k, 2 * k)
    p.trunk(-1, 0, 13 * k, "barkred", 3 if a > 1 else 2)
    if a > 1:
        for i in range(0, 12, 3):
            p.dot(0, i + 1, "barkred", 0.2)
    top = 25 * k
    for i in range(int(top - 7 * k)):
        t = i / (top - 7 * k)
        y, step = top - i, (t * 7) % 1
        half = 0.6 + 5.4 * k * (t**0.7) * (0.55 + 0.45 * step)
        for x in range(-9, 10):
            if abs(x) > half + (p.rng.random() - 0.5):
                continue
            if abs(x) < 1.5 and t > 0.5 and p.rng.random() < 0.4:
                continue
            p.dot(x, y, "fir", 0.52 - x / (half + 1) * 0.34 + (0.5 - step) * 0.3 + (p.rng.random() - 0.5) * 0.14)
    p.rim(0.14)


@flora("douglas", giant=True)
def douglas(p, a, v):
    k = SIZE[a] * 0.9
    p.cast(3 * k, -0.8, 6 * k, 2 * k)
    p.conifer(24 * k, 6.4 * k, "spruce" if v else "fir", tiers=(3, 5, 8, 8)[a], foot=int(3 * k), bark="bark")
    if a > 1:
        p.trunk(0, 0, 3, "bark", 2)
    p.rim(0.16)


@flora("baobab", giant=True)
def baobab(p, a, v):
    k = SIZE[a] * 0.86
    p.cast(3 * k, -1, 7 * k, 2 * k)
    h = 13 * k
    for i in range(int(h)):
        t = i / h
        half = (3.3 - 1.2 * t + (0.8 if i < 1 else 0)) * k
        for x in range(-6, 7):
            if abs(x) <= half:
                p.dot(x, i, "barkgrey", 0.62 - x / (half + 0.5) * 0.3 - (0.12 if (x + i // 4) % 3 == 0 else 0))
    for x, y in ((-7.4, 16), (-4, 18.4), (0, 19.6), (4, 18), (7.4, 15.6)):
        p.line(x * 0.25 * k, h - 1, x * k, y * k, "barkgrey", 0.65, 0.5)
        p.crown(x * k, (y + 0.6) * k, 2.8 * k, 1.8 * k, "acacia", clumps=3, size=0.55, rough=0.4)
    p.rim(0.16)


@flora("cedar", giant=True)
def cedar(p, a, v):
    k = SIZE[a] * 0.9
    p.cast(3 * k, -1, 9 * k, 2.6 * k)
    p.trunk(-1, 0, 16 * k, "barkgrey", 2)
    for y, r, x in ((6.5, 9.6, 0.4), (10, 8.8, -0.8), (13.4, 7, 0.8), (16.6, 5, -0.2), (19.4, 2.8, 0)):
        p.puff(x * k, y * k, r * k, 1.9 * k, "cedar", rough=0.3, gain=0.75)
        for i in range(int(r)):
            cx = x + (-r + 1 + i * 2) * 0.9
            p.puff(cx * k, (y + 0.7) * k, 1.5 * k, 1.1 * k, "cedar", rough=0.4, base=0.1 - cx * 0.02)
    p.rim(0.2)


# --------------------------------------------------- what grows at their feet


def tufts(p, mats, *, n=5, tall=3.4, wide=5.0):
    for i in range(n):
        x = (-0.5 + (i + p.rng.random() * 0.7) / n) * 2 * wide * 0.8
        y = p.rng.random() * 2.2 - 0.6
        h = tall * (0.7 + p.rng.random() * 0.5)
        m = mats[i % len(mats)]
        p.line(x, y, x - 0.8, y + h, m, 0.3, 0.75)
        p.line(x, y, x + 0.7, y + h * 0.8, m, 0.25, 0.6)
        p.dot(x, y + h * 0.6, m, 0.5)


@flora("grass", ages=(1, 2), grown=3)
def grass(p, a, v):
    tufts(p, ("grass",), n=3 + a, tall=2 + a * 0.6)


@flora("tallgrass", ages=(1, 2), grown=3)
def tallgrass(p, a, v):
    tufts(p, ("straw",), n=3 + a, tall=2.4 + a)


@flora("reeds", ages=(1, 2), grown=3)
def reeds(p, a, v):
    p.cast(0.6, -0.6, 4, 1.2)
    for i in range(7):
        x = -4 + i * 1.25 + p.rng.random() * 0.6
        h = (4.4 + p.rng.random() * 3) * (0.7 if a == 1 else 1)
        lean = (p.rng.random() - 0.4) * 1.6
        p.line(x, 0, x + lean, h, "reed", 0.3, 0.7)
        if i % 2 == v % 2:
            p.dot(x + lean, h, "bark", 0.5)
            p.dot(x + lean, h + 1, "bark", 0.75)


@flora("papyrus", ages=(2,), grown=2)
def papyrus(p, a, v):
    p.cast(0.6, -0.6, 4.4, 1.2)
    for i in range(5):
        x, h = -3.6 + i * 1.8, 5.4 + p.rng.random() * 2.6
        lean = (i - 2) * 0.6
        p.line(x, 0, x + lean, h, "reed", 0.35, 0.6)
        p.puff(x + lean, h + 0.6, 1.8, 1.4, "fern", rough=0.7)


@flora("fern", ages=(2,), grown=3)
def fern(p, a, v):
    p.cast(0.6, -0.6, 3.6, 1.1)
    if v == 2:  # blueberries
        for x in (-2.6, 0.2, 2.8):
            p.puff(x, 1.1, 2, 1.5, "fern", rough=0.4, gain=0.8)
        for i in range(4):
            p.dot(p.rng.integers(-3, 4), p.rng.integers(0, 3), "bloomv", 0.3)
        p.rim(0.16)
        return
    for x, n in ((-2.4, 3), (2, 4)) if v else ((0, 5),):
        for ang in (3.1, 0.1, 2.5, 0.6, 1.9, 1.2):
            p.frond(x, 0.4, ang, n, "fern", droop=0.16, lit=0.58)


@flora("heather", ages=(2,), grown=3)
def heather(p, a, v):
    p.cast(0.8, -0.4, 4, 1.2)
    for i in range(5):
        p.puff(-4 + i * 1.9, 0.6 + p.rng.random() * 1.8, 1.8, 1.7, "heath", rough=0.4)
    p.rim(0.16)


@flora("cushion", ages=(2,), grown=3)
def cushion(p, a, v):
    for i in range(4):
        p.puff(-3.4 + i * 2.2, p.rng.random() * 1.6, 1.7, 1.0, "moss", rough=0.5)


@flora("flowers", ages=(2,), grown=4)
def flowers(p, a, v):
    tufts(p, ("grass",), n=3, tall=1.8)
    mats = (("bloomr", "bloomy"), ("bloomw", "bloomy"), ("bloomv", "bloomw"), ("bloomy", "bloomr"))[v % 4]
    for i in range(8):
        p.dot(p.rng.integers(-5, 6), p.rng.integers(-1, 4), mats[0 if i % 3 else 1], 0.72)


def boulders(p, mat, v, cover=None):
    p.cast(1.8, -0.4, 4.6, 1.5)
    spots = ((-1.6, 1.6, 3.2, 2.4), (2.4, 0.8, 2.1, 1.6)) if v % 2 == 0 else ((1.2, 1.7, 3.0, 2.6), (-2.8, 0.7, 1.8, 1.3), (3.6, 0.2, 1.2, 0.9))
    for x, y, rx, ry in spots:
        p.puff(x, y, rx, ry, mat, rough=0.12, grain=0.16)
    if cover:
        for i in range(5):
            p.dot(p.rng.integers(-4, 4), 1 + p.rng.integers(0, 3), cover, 0.6)
    p.rim(0.24)


@flora("rock", ages=(2,), grown=4)
def rock(p, a, v):
    boulders(p, "rock", v, "moss" if v > 1 else None)


@flora("limestone", ages=(2,), grown=3)
def limestone(p, a, v):
    boulders(p, "lime", v)


@flora("redrock", ages=(2,), grown=3)
def redrock(p, a, v):
    boulders(p, "redrock", v)


@flora("basalt", ages=(2,), grown=3)
def basalt(p, a, v):
    boulders(p, "basalt", v)


@flora("log", ages=(2,), grown=3)
def log(p, a, v):
    x, y = ((-5, -0.5), (-4.4, 2.6), (-4, 0.2))[v % 3]
    p.cast(0.6, -0.6, 5, 1)
    for k in range(2):
        p.line(x, y + k, -x + 1, 1.6 - y + k, "bark", 0.36 + k * 0.3)
    p.dot(x, y, "wood", 0.8)
    p.dot(x, y + 1, "wood", 0.6)
    for i in range(4):
        p.dot(-3 + i * 2, 1.8, "moss", 0.6)


# ------------------------------------------------------- what war and fire do


@flora("sprout", ages=(2,), grown=3)
def sprout(p, a, v):
    p.line(0, 0, 0, 2, "fresh", 0.4)
    p.dot(-1, 2 + v % 2, "fresh", 0.85)
    p.dot(1, 2, "fresh", 0.6)
    if v:
        p.dot(3, 0, "grass", 0.6)
        p.dot(-4, 1, "grass", 0.5)


def burning(p, top, w, v):
    """Black wood with fire in it: the flames are the fire's own drawing."""
    p.cast(1.6, -0.4, w, 1.4)
    p.trunk(0, 0, top, "char")
    for i in range(int(top * 1.6)):
        y = 1 + p.rng.random() * (top - 1)
        x = (p.rng.random() - 0.5) * 2 * w * (1.05 - y / top)
        hot = p.rng.random()
        p.dot(x, y, "ember" if hot > 0.45 else "char", hot * 0.72 if hot > 0.45 else 0.5)
        p.dot(x + 1, y, "char", 0.3)
    for i in range(3):
        p.dot(p.rng.integers(-2, 3), top * (0.4 + 0.25 * i), "ember", 0.7)


@flora("burning", ages=(1, 2), grown=3)
def burning_tree(p, a, v):
    burning(p, (5.5, 10)[a - 1] + v, (2, 3.4)[a - 1], v)


@flora("snag", ages=(1, 2), grown=4)
def snag(p, a, v):
    """A tree the fire left standing."""
    k = (0.6, 1)[a - 1]
    h = (9 + (v % 3) * 1.5) * k
    p.cast(2.2 * k, -0.4, 2.4 * k, 0.9)
    p.trunk(0, 0, h, "burnt", lean=(v % 3 - 1) * 0.8)
    for i in range(3 + v % 2):
        y = h * (0.42 + i * 0.16)
        side = -1 if (i + v) % 2 else 1
        n = (3.6 - i * 0.7) * k
        p.line(0, y, side * n, y + n * 0.7, "burnt", 0.5, 0.85 if side < 0 else 0.6)
    p.dot(0, 1, "ash", 0.5)


@flora("stump", ages=(2,), grown=3)
def stump(p, a, v):
    p.cast(1, -0.4, 1.8, 0.8)
    for y in range(2):
        for x in (-1, 0, 1):
            p.dot(x, y, "bark", 0.7 - x * 0.2)
    for x in (-1, 0, 1):
        p.dot(x, 2, "wood", 0.85 - x * 0.14)
    if v == 1:
        p.dot(2, 1, "fresh", 0.8)
        p.dot(2, 2, "fresh", 0.6)
    if v == 2:
        p.dot(-2, 0, "moss", 0.6)
        p.dot(1, 3, "wood", 0.6)


@flora("burntstump", ages=(2,), grown=3)
def burntstump(p, a, v):
    for i in range(6):
        p.dot(p.rng.integers(-4, 5), p.rng.integers(-1, 2), "ash", 0.3 + p.rng.random() * 0.5)
    for y in range(2 + v % 2):
        p.dot(0, y, "burnt", 0.7)
        p.dot(1, y, "burnt", 0.3)


@flora("broken", ages=(2,), grown=4)
def broken(p, a, v):
    """Snapped halfway by shells: pale splinters, its head on the ground."""
    h = 4 + v % 3
    p.cast(1.4, -0.4, 2.6, 1)
    side = -1 if v % 2 else 1
    p.line(0, h - 1, side * 5, 0.4, "bark", 0.5, 0.4)
    p.line(side * 3, 1.2, side * 5.4, 2.4, "bark", 0.5)
    p.trunk(0, 0, h, "bark", 2)
    p.dot(0, h + 1, "wood", 0.9)
    p.dot(1, h, "wood", 0.6)
    p.dot(0, h, "wood", 0.75)


@flora("felled", ages=(2,), grown=8)
def felled(p, a, v):
    """Thrown down by a blast: v is where its head points, by eighths."""
    t = v / 8 * 6.283
    dx, dy = np.cos(t), np.sin(t) * 0.8
    p.cast(0.8, -1, 4.4, 2.4)
    p.line(-dx * 2, 1 - dy * 2, dx * 5.6, 1 + dy * 5.6, "bark", 0.62, 0.45)
    p.line(-dx * 2, 0 - dy * 2, dx * 4.6, dy * 5, "bark", 0.3)
    for i in (2.6, 4):
        for s in (-1, 1):
            p.line(dx * i, 1 + dy * i, dx * (i + 1.4) - dy * s * 1.8, 1 + dy * (i + 1.4) + dx * s * 1.6, "bark", 0.5)
    p.dot(-dx * 2.6, 1 - dy * 2.6, "wood", 0.85)
    p.dot(-dx * 2.4, -dy * 2.4, "earth", 0.6)


@flora("pioneers", ages=(2,), grown=4)
def pioneers(p, a, v):
    """What comes back first: willowherb and grass in the ash."""
    tufts(p, ("grass", "fresh"), n=3, tall=2)
    if v % 2 == 0:
        for x in (-3, 0, 3):
            h = 3 + p.rng.random() * 2
            p.line(x, 0, x, h, "fresh", 0.45)
            p.dot(x, h, "bloomv", 0.8)
            p.dot(x, h - 1, "bloomv", 0.55)


@flora("crater", ages=(2,), grown=2)
def crater(p, a, v):
    """Turned earth, where shells fell."""
    p.puff(0, 0.6, 4.4, 2.2, "earth", rough=0.5, gain=0.7)
    p.puff(0.6, 0.6, 2.4, 1.1, "earth", rough=0.3, gain=0.3)


@flora("dune", ages=(2,), grown=3)
def dune(p, a, v):
    w = 6 + v * 0.4
    for x in np.arange(-w, w):
        t = (x + w) / (2 * w)
        h = 3.2 * np.sin(t * 3.14) ** 1.2
        for y in range(int(h + 1)):
            p.dot(x, y - 1, "sand", 0.85 if x < 1.5 - y * 0.6 else 0.3 + 0.08 * y)
