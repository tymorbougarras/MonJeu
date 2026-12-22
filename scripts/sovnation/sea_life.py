"""What swims, drifts and flies over SovNation's seas (sea_atlas.py)."""

import math

import numpy as np

from sea_kit import HEADINGS, M, Body, Sheet, bent, noise, turned

TAU = 2 * math.pi


def swims(side, body, deep=0.35, soft=0.75, big=1.0, base=0.52):
    """A picture for each heading of `body(f)`."""
    return lambda f: turned(body(f), side, deep, soft, big, base)


def sway(amount, length, f, of, lag=2.6):
    """How a tail beats: more and more towards it, `f` of `of` pictures."""
    beat = f / of * TAU

    def wave(u):
        back = np.clip(0.5 - u / length, 0, 1)
        return amount * back**1.4 * np.sin(beat + back * lag)

    return wave


# ------------------------------------------------------------------- fish


def small_fish(f):
    b = Body()
    b.oval(0.3, 0, 2.3, 1.05, 1.0, "back", keep=0.4)
    b.oval(0.6, -0.35, 1.5, 0.55, 1.4, "silver", keep=0.45)
    b.wedge([(-1.6, 0), (-3.1, -1.1), (-3.1, 1.1)], 0.2, "back", keep=0.3)
    return bent(b, sway(0.9, 5, f, 2))


def reef_fish(f):
    b = Body()
    b.oval(0.2, 0, 2.0, 1.35, 1.2, "stripe", keep=0.42)
    b.oval(0.1, 0, 0.55, 1.35, 1.4, "white", keep=0.5)
    b.wedge([(-1.4, 0), (-2.8, -1.1), (-2.8, 1.1)], 0.3, "stripe", keep=0.3)
    return bent(b, sway(0.7, 5, f, 2))


def big_fish(material, belly="silver", long=5.4, wide=1.5):
    def model(f):
        b = Body()
        b.wedge([(1.2, 0), (-1.2, -wide - 1.6), (-0.4, 0)], 0.3, material, keep=0.36)
        b.wedge([(1.2, 0), (-1.2, wide + 1.6), (-0.4, 0)], 0.3, material, keep=0.36)
        b.oval(0.2, 0, long, wide, 1.8, material, keep=0.45, power=1.7)
        b.oval(0.8, -wide * 0.5, long * 0.66, wide * 0.42, 2.2, belly, keep=0.55)
        b.wedge([(-long + 0.8, 0), (-long - 1.9, -2.3), (-long - 0.9, 0), (-long - 1.9, 2.3)], 0.4, material, keep=0.3)
        return bent(b, sway(1.0, long * 2, f, 4))

    return model


def salmon(f):
    b = Body()
    b.oval(0.2, 0, 4.0, 1.4, 1.6, "salmon", keep=0.42)
    b.oval(2.6, 0, 1.4, 1.0, 1.8, "weed", keep=0.5)
    b.wedge([(-3, 0), (-5, -1.7), (-5, 1.7)], 0.4, "salmon", keep=0.3)
    return bent(b, sway(1.1, 9, f, 4))


# ----------------------------------------------------------- sharks and rays


def shark(f):
    b = Body()
    b.wedge([(3.2, -1), (-1.2, -6.2), (-0.6, -1)], 0.5, "grey", keep=0.4)
    b.wedge([(3.2, 1), (-1.2, 6.2), (-0.6, 1)], 0.5, "grey", keep=0.4)
    b.wedge([(-4.6, 0), (-6.6, -2.4), (-6, 0)], 0.4, "grey", keep=0.4)
    b.wedge([(-4.6, 0), (-6.6, 2.4), (-6, 0)], 0.4, "grey", keep=0.4)
    b.oval(0.6, 0, 8.6, 2.1, 2.6, "grey", keep=0.45, power=1.75)
    b.wedge([(-7.4, 0), (-11.2, -1.6), (-9.4, 0), (-10.6, 1.0)], 0.6, "grey", keep=0.3)
    b.wedge([(1.6, -0.45), (-1.6, -0.35), (-1.6, 0.35), (1.6, 0.45)], 3.6, "slate", keep=0.45)
    return bent(b, sway(2.2, 19, f, 6))


def hammerhead(f):
    b = Body()
    b.wedge([(2.6, -1), (-1.0, -5.4), (-0.6, -1)], 0.5, "brown", keep=0.4)
    b.wedge([(2.6, 1), (-1.0, 5.4), (-0.6, 1)], 0.5, "brown", keep=0.4)
    b.oval(-0.2, 0, 8.0, 1.8, 2.4, "brown", keep=0.45, power=1.75)
    b.wedge([(8.2, -3.8), (8.8, 0), (8.2, 3.8), (6.6, 3.8), (6.8, 0), (6.6, -3.8)], 1.4, "brown", keep=0.42)
    b.wedge([(-7.4, 0), (-11.0, -1.6), (-9.2, 0), (-10.4, 1.0)], 0.6, "brown", keep=0.3)
    b.wedge([(1.4, -0.45), (-1.4, -0.35), (-1.4, 0.35), (1.4, 0.45)], 3.6, "slate", keep=0.45)
    return bent(b, sway(2.0, 18, f, 6))


def whale_shark(f):
    spots = [(8.5, -1.6), (8.2, 1.4), (5.6, 0.2), (5.2, -2.5), (5.0, 2.7), (2.4, -1.2), (2.2, 1.4), (-0.6, 0.2), (-0.8, -2.6), (-0.6, 2.7), (-3.6, -1.1), (-3.8, 1.2), (-6.8, 0.1)]
    b = Body()
    b.wedge([(4.6, -2), (-0.6, -9.6), (0, -2)], 0.5, "slate", keep=0.42)
    b.wedge([(4.6, 2), (-0.6, 9.6), (0, 2)], 0.5, "slate", keep=0.42)
    b.oval(0.8, 0, 13.0, 4.0, 3.4, "slate", keep=0.45, power=2.1)
    b.wedge([(-10.6, 0), (-16.8, -2.8), (-14, 0), (-16.0, 2.0)], 0.7, "slate", keep=0.32)
    for u, v in spots:
        b.oval(u, v, 0.75, 0.75, 4.2, "pale", keep=0.42)
    b.wedge([(-2.4, -0.6), (-6.0, -0.5), (-6.0, 0.5), (-2.4, 0.6)], 4.8, "slate", keep=0.45)
    return bent(b, sway(2.6, 28, f, 6))


def manta(f):
    up = math.sin(f / 6 * TAU)
    reach = 9.6 - 2.0 * abs(up)
    b = Body()
    for s in (-1, 1):
        b.wedge([(3.2, s * 1.4), (1.2 - up * 0.8, s * reach), (-1.4, s * reach * 0.72), (-3.8, s * 1.6)], 1.2 + up * 1.4, "black", keep=0.42)
        b.wedge([(3.2, s * 1.5), (5.6, s * 1.9), (5.4, s * 1.1), (3.2, s * 0.8)], 1.0, "black", keep=0.34)
        b.wedge([(2.6, s * 1.9), (1.9, s * 5.4), (0.6, s * 3.4)], 1.4 + up * 1.4, "pale", keep=0.42)
    b.oval(0, 0, 3.8, 2.3, 2.4, "black", keep=0.45)
    b.wedge([(-3.6, -0.3), (-9.4, -0.22), (-9.4, 0.22), (-3.6, 0.3)], 0.4, "black", keep=0.24)
    return b


def ray(f):
    up = math.sin(f / 4 * TAU)
    reach = 4.7 - 0.7 * abs(up)
    b = Body()
    for s in (-1, 1):
        b.wedge([(3.4, 0), (0.4, s * reach), (-2.2, s * 2.2), (-3.0, 0)], 1.0 + up * 0.7, "brown", keep=0.42)
        b.oval(0.6, s * 1.9, 0.6, 0.6, 1.7, "pale", keep=0.5)
    b.oval(0, 0, 2.6, 1.3, 1.8, "brown", keep=0.45)
    b.wedge([(-2.6, -0.3), (-7.6, -0.2), (-7.6, 0.2), (-2.6, 0.3)], 0.4, "brown", keep=0.24)
    return bent(b, sway(1.2, 14, f, 4))


# ------------------------------------------------------- turtles, sea cows


def turtle(f):
    """Its front flippers row together, then it glides."""
    row = (0.0, 0.5, 1.0, 0.7, 0.35, 0.1)[f % 6]
    b = Body()
    for s in (-1, 1):
        b.wedge([(3.6, s * 1.6), (5.0 - row * 3.6, s * 5.0), (4.4 - row * 7.0, s * (8.2 - row)), (2.6 - row * 5.0, s * 5.6), (0.4, s * 2.6)], 0.8, "skin", keep=0.3)
        b.wedge([(-2.6, s * 1.4), (-6.0 - row * 0.8, s * 4.0), (-5.6 - row * 0.8, s * 2.0), (-3.6, s * 0.8)], 0.5, "skin", keep=0.3)
    b.oval(5.6, 0, 2.0, 1.35, 1.4, "skin", keep=0.42)
    b.oval(0.0, 0, 4.6, 3.6, 3.0, "shell", keep=0.45, power=2.1)
    for u, v in ((2.4, 0), (-0.2, 0), (-2.6, 0), (1.0, -1.9), (1.0, 1.9), (-1.4, -1.8), (-1.4, 1.8)):
        b.oval(u, v, 0.95, 0.75, 3.4, "shell2", keep=0.5)
    return b


def sea_cow(f):
    """Manatee, or dugong: a grey bolster that grazes."""
    b = Body()
    for s in (-1, 1):
        b.wedge([(3.6, s * 1.6), (1.6, s * 4.6), (0.6, s * 4.0), (1.6, s * 1.4)], 0.6, "grey", keep=0.4)
    b.oval(0.4, 0, 6.4, 3.0, 3.2, "grey", keep=0.45, power=2.3)
    b.oval(6.2, 0, 1.6, 1.4, 2.0, "brown", keep=0.5)
    b.oval(-7.6, 0, 2.2, 2.6, 0.8, "grey", keep=0.42)
    return bent(b, sway(1.2, 16, f, 4))


# --------------------------------------------------------------- dolphins


def dolphin(back="grey", side="pale", big=1.0, patch=None):
    def model(f):
        k = big
        b = Body()
        for s in (-1, 1):
            b.wedge([(2.6 * k, s * 1.0), (-0.4 * k, s * 3.9 * k), (0.6 * k, s * 0.9)], 0.6, back, keep=0.38)
        b.oval(0.2 * k, 0, 6.0 * k, 1.75 * k, 2.4 * k, back, keep=0.45, power=1.9)
        b.oval(0.6 * k, -1.25 * k, 3.8 * k, 0.6 * k, 2.2 * k, side, keep=0.5)
        if patch is None:
            b.oval(6.4 * k, 0, 1.6 * k, 0.6 * k, 1.0, back, keep=0.34)
        else:
            for s in (-1, 1):
                b.oval(4.0 * k, s * 1.1 * k, 1.0 * k, 0.45 * k, 3.0 * k, patch, keep=0.45)
            b.oval(-1.9 * k, 0, 1.1 * k, 1.1 * k, 3.0 * k, "grey", keep=0.5)
        for s in (-1, 1):
            b.wedge([(-5.4 * k, 0), (-7.8 * k, s * 2.3 * k), (-7.0 * k, 0)], 0.6, back, keep=0.36)
        b.wedge([(0.6 * k, -0.4), (-1.4 * k, -0.3), (-1.4 * k, 0.3), (0.6 * k, 0.4)], 4.0 * k, "black" if patch else "slate", keep=0.42)
        # The tail beats up and down: it only gets a little shorter.
        nod = math.sin(f / 4 * TAU) * 0.5
        return bent(b, lambda u: nod * np.clip(-u / (7 * k), 0, 1))

    return model


# ----------------------------------------------------------------- whales


def humpback(f):
    up = math.sin(f / 4 * TAU)
    b = Body()
    for s in (-1, 1):
        # Long white arms: that is how one knows it from above.
        b.wedge([(7.4, s * 3.0), (3.0 - up * 1.6, s * 12.4), (0.8 - up * 1.6, s * 12.2), (3.6, s * 3.2)], 0.8, "pale", keep=0.42)
        b.wedge([(-15.0, 0), (-19.0, s * 6.4), (-18.8, s * 3.0), (-17.4, 0)], 0.8, "slate", keep=0.4)
    b.oval(1.0, 0, 13.6, 4.6, 4.6, "slate", keep=0.45, power=2.0)
    b.oval(-10.4, 0, 6.4, 1.8, 2.4, "slate", keep=0.45)
    b.oval(9.4, 0, 3.8, 2.5, 5.2, "slate", keep=0.5)
    for u, v in ((12.6, 0.9), (11.0, -1.4), (13.2, -0.6)):
        b.oval(u, v, 0.55, 0.55, 5.6, "pale", keep=0.5)
    b.wedge([(-4.0, -0.7), (-6.6, 0), (-4.0, 0.7)], 5.6, "slate", keep=0.42)
    return bent(b, sway(0.9, 34, f, 4, 1.6))


def blue_whale(f):
    b = Body()
    for s in (-1, 1):
        b.wedge([(9.4, s * 3.0), (4.6, s * 7.2), (5.4, s * 3.0)], 0.8, "tuna", keep=0.42)
        b.wedge([(-20.0, 0), (-24.2, s * 6.2), (-23.8, s * 2.8), (-22.4, 0)], 0.8, "tuna", keep=0.4)
    b.oval(3.0, 0, 19.0, 4.5, 4.6, "tuna", keep=0.45, power=2.0)
    b.oval(-13.0, 0, 9.0, 2.0, 2.4, "tuna", keep=0.45)
    b.wedge([(19.0, -0.45), (6.0, -0.35), (6.0, 0.35), (19.0, 0.45)], 5.6, "grey", keep=0.45)
    for u, v in ((2, -2.4), (-1, 1.8), (-5, -1.2), (6, 2.4), (-9, 0.8)):
        b.oval(u, v, 1.3, 0.55, 4.8, "grey", keep=0.5)
    return bent(b, sway(1.2, 42, f, 4, 1.6))


def sperm_whale(f):
    b = Body()
    for s in (-1, 1):
        b.wedge([(5.0, s * 3.4), (1.8, s * 6.2), (2.4, s * 3.4)], 0.8, "slate", keep=0.42)
        b.wedge([(-15.4, 0), (-19.2, s * 5.6), (-19.0, s * 2.2), (-17.8, 0)], 0.8, "slate", keep=0.4)
    b.oval(7.4, 0, 8.4, 3.7, 4.8, "slate", keep=0.45, power=3.2)
    b.oval(-1.6, 0, 11.4, 4.2, 4.4, "slate", keep=0.45)
    b.oval(-11.4, 0, 6.0, 1.7, 2.4, "slate", keep=0.45)
    for u in (-6.0, -8.4, -10.4):
        b.oval(u, 0, 0.9, 0.8, 4.6, "grey", keep=0.5)
    return bent(b, sway(1.0, 36, f, 4, 1.6))


def beluga(f):
    b = Body()
    for s in (-1, 1):
        b.wedge([(3.0, s * 1.6), (0.8, s * 4.2), (1.0, s * 1.6)], 0.6, "white", keep=0.4)
        b.wedge([(-6.8, 0), (-9.2, s * 2.8), (-8.4, 0)], 0.6, "white", keep=0.36)
    b.oval(0, 0, 6.8, 2.4, 2.8, "white", keep=0.45, power=2.0)
    b.oval(6.0, 0, 1.9, 1.7, 2.8, "white", keep=0.45)
    return bent(b, sway(1.0, 17, f, 4, 1.8))


def narwhal(f):
    b = Body()
    for s in (-1, 1):
        b.wedge([(3.0, s * 1.6), (1.0, s * 3.8), (1.2, s * 1.6)], 0.6, "grey", keep=0.4)
        b.wedge([(-6.4, 0), (-8.6, s * 2.6), (-8.0, 0)], 0.6, "grey", keep=0.36)
    b.oval(0, 0, 6.6, 2.2, 2.6, "pale", keep=0.45, power=2.0)
    for u, v in ((3.4, -0.6), (1.4, 0.8), (-0.8, -0.8), (-2.8, 0.5), (-4.4, -0.2), (4.8, 0.7)):
        b.oval(u, v, 0.8, 0.6, 3.2, "slate", keep=0.42)
    b.wedge([(6.2, -0.75), (12.8, -0.36), (12.8, 0.1), (6.2, 0.1)], 1.0, "white", keep=0.24)
    return bent(b, sway(0.9, 16, f, 4, 1.8))


# ------------------------------------------------------ what lives at the edge


def sea_lion(f):
    row = (0, 1, 0.4, 0)[f % 4]
    b = Body()
    for s in (-1, 1):
        b.wedge([(2.4, s * 1.2), (0.6 - row * 1.8, s * 4.8), (-0.4 - row, s * 3.6), (0.6, s * 1.0)], 0.6, "brown", keep=0.4)
        b.wedge([(-4.4, 0), (-6.8, s * 1.8), (-5.8, 0)], 0.5, "brown", keep=0.36)
    b.oval(0, 0, 4.8, 1.8, 2.4, "brown", keep=0.45, power=1.9)
    b.oval(4.8, 0, 1.4, 1.1, 2.6, "brown", keep=0.45)
    return bent(b, sway(0.8, 11, f, 4))


def seal(f):
    b = Body()
    for s in (-1, 1):
        b.wedge([(2.2, s * 1.6), (0.8, s * 3.0), (0.6, s * 1.4)], 0.6, "grey", keep=0.4)
        b.wedge([(-4.2, 0), (-6.4, s * 1.3), (-5.6, 0)], 0.5, "grey", keep=0.36)
    b.oval(0, 0, 4.6, 2.1, 2.6, "grey", keep=0.45, power=2.0)
    for u, v in ((1.6, -0.7), (-0.4, 0.6), (-2.2, -0.4)):
        b.oval(u, v, 0.55, 0.5, 3.0, "slate", keep=0.42)
    b.oval(4.4, 0, 1.4, 1.3, 2.6, "grey", keep=0.45)
    return bent(b, sway(0.9, 11, f, 4))


def penguin(f):
    b = Body()
    for s in (-1, 1):
        b.wedge([(0.8, s * 0.8), (-1.0, s * (2.5 - f * 0.7)), (-0.6, s * 0.7)], 0.4, "black", keep=0.36)
    b.oval(0, 0, 2.6, 1.05, 1.6, "black", keep=0.42)
    b.oval(2.4, 0, 0.8, 0.5, 1.4, "white", keep=0.4)
    return b


# ------------------------------------------------------------------ birds


def bird(body="plume", wing="plume", tip="black", span=5.6, long=2.4, head=None, chord=1.5):
    """Seen from above, wings beating or held out."""

    def model(f):
        fold = (0.0, 0.42, 0.1)[f % 3]
        reach = span * (1 - fold)
        b = Body()
        for s in (-1, 1):
            b.wedge([(0.9, s * 0.4), (1.1 - fold, s * reach * 0.52), (-0.7 - fold, s * reach), (-chord + 0.6 - fold, s * reach * 0.52), (-chord + 0.4, s * 0.4)], 1.4, wing, keep=0.4)
            b.wedge([(0.5 - fold, s * reach * 0.72), (-0.9 - fold, s * (reach + 0.3)), (-0.9 - fold, s * reach * 0.72)], 1.6, tip, keep=0.36)
        b.oval(-0.2, 0, long, 0.75, 2.2, body, keep=0.4)
        b.oval(long - 0.2, 0, 0.75, 0.6, 2.4, head or body, keep=0.4)
        return b

    return model


# -------------------------------------------- not one heading: seen as it is


def once(w, h):
    """A model drawn on one sheet, whatever its heading."""

    def deco(draw):
        def model(f):
            s = Sheet(w, h)
            draw(s, f)
            return [s]

        return model

    return deco


def jelly(one, two, arms):
    @once(11, 14)
    def draw(s, f):
        t = (0.0, 0.5, 1.0, 0.6)[f % 4]
        r = 4.3 - 0.9 * t
        cx, cy = 5.5, 5.0 - 0.6 * t
        for k in range(arms):
            x = cx + (k - (arms - 1) / 2) * (r * 1.5 / arms)
            for i in range(4 + (k * 7) % 4):
                s.dot(x + math.sin(i * 0.9 + k + f * TAU / 4) * 0.8, cy + 2 + i, two, 0.5 - i * 0.03, 0.42 + i * 0.05)
        d = np.hypot((s.x - cx) / r, (s.y - cy) / (r * 0.86))
        s.lump(d <= 1, 3.4 * np.sqrt(np.clip(1 - d * d, 0, None)), one, 0.3, 0.8, 0.56)
        for k in range(4):
            a = k * TAU / 4 + 0.6
            s.dot(cx + math.cos(a) * r * 0.42, cy + math.sin(a) * r * 0.36, two, 0.66, 0.3)

    return draw


@once(15, 9)
def otter(s, f):
    """On its back among the kelp, a shell on its belly."""
    d = np.abs((s.x - 7) / 5.4) ** 2.2 + np.abs((s.y - 4.6) / 2.1) ** 2.2
    s.lump(d <= 1, 2 * np.sqrt(np.clip(1 - d, 0, None)), "brown", 0.05)
    s.lump(np.hypot(s.x - 2.6, s.y - 4.5) <= 1.7, 2 - np.hypot(s.x - 2.6, s.y - 4.5), "pale", 0.0)
    s.dot(2, 4, "black", 0.3, 0)
    s.dot(2, 5.2, "black", 0.3, 0)
    s.dot(6.6 + (f % 2), 4.4, "limestone", 0.75, 0)
    s.dot(6 + (f % 2), 3.4, "brown", 0.8, 0)
    for k in (0, 1):
        s.dot(12.4 + k, 3.6 - (f % 2) * 0.6, "brown", 0.4, 0.1)
        s.dot(12.4 + k, 5.6, "brown", 0.3, 0.1)
    for x in (0, 1, 13, 14):
        s.dot(x, 6.6 + ((x + f) % 2), "foam", 0.6, 0)


@once(13, 11)
def head(s, f):
    """A seal that looks around, up to its neck."""
    d = np.hypot((s.x - 6.5) / 2.4, (s.y - 5) / 2.6)
    s.lump(d <= 1, 2.4 * np.sqrt(np.clip(1 - d * d, 0, None)), "grey", 0.0)
    look = (-1, 0, 1, 0)[f % 4]
    s.dot(5.6 + look, 5, "black", 0.2, 0)
    s.dot(7.4 + look, 5, "black", 0.2, 0)
    s.dot(6.5 + look, 6.2, "black", 0.3, 0)
    for x in range(3, 11):
        s.dot(x, 8 + (1 if 4 < x < 9 else 0), "foam", 0.62 if (x + f) % 3 else 0.4, 0)


def ringed(w, h, frames, wide):
    """Foam that opens in a ragged ring: where something went in or out."""

    @once(w, h)
    def draw(s, f):
        t = (f + 0.6) / frames
        rough, fine = noise(77), noise(78)
        r = np.hypot((s.x - w / 2) / wide, (s.y - h / 2) / (wide * 0.72))
        torn = 0.55 * rough(s.x * 0.34 + 9, s.y * 0.4 + f * 0.9) + 0.45 * fine(s.x * 1.1, s.y * 1.1 + f * 3.3)
        ring = np.abs(r - t * 0.92) < 0.1 + 0.16 * (1 - t)
        s.fill(ring & (torn > 0.4 + 0.24 * t), "foam", 0.62 - 0.25 * t, 0.08 + 0.4 * t)
        s.fill((r < t * 0.8) & (torn > 0.66 + 0.1 * t), "foam", 0.5, 0.25 + 0.4 * t)

    return draw


@once(13, 20)
def spout(s, f):
    """A whale breathes: a thin tree of mist."""
    t = f / 7
    tall = 15 * min(1.0, t * 2.4)
    n = noise(31)
    for j in range(int(tall)):
        up = j / 15
        wide = 0.6 + 3.8 * up**1.5 * (0.6 + 0.8 * t)
        for i in range(13):
            d = abs(i + 0.5 - 6.5 - 1.8 * up * t)
            y = 18 - j
            if d < wide and n(i * 0.8 + 3, j * 0.7 + f * 1.3) > 0.12 + 0.75 * t * t + 0.3 * up * t:
                s.dot(i, y, "foam", 0.86 - 0.2 * (d / wide) - 0.14 * up, 0.0)
    for x in range(3, 10):
        if (x * 5 + f * 3) % 4:
            s.dot(x, 18 + (x % 2), "foam", 0.6, 0.0)


def fluke(material="slate"):
    @once(17, 16)
    def draw(s, f):
        """The tail goes up, stands, drips, and slides under."""
        rise = (2, 4, 7, 8, 8, 6, 4, 1)[f % 8]
        lean = (0, 0, 0.1, 0.4, 0.8, 1.0, 1.0, 1.0)[f % 8]
        foot, top, mid = 13, 13 - rise, 8.5
        for k in range(rise + 1):
            # A stock, thick at the water, pinched under the tail.
            half = 0.9 + 1.3 * ((rise - k) / 8) ** 0.8
            for i in range(17):
                x = i + 0.5 - mid
                if abs(x) < half:
                    s.dot(i, foot - k, material, 0.56 - 0.3 * x / half, 0.0)
        spread = min(1.0, (rise + 1) / 7)
        for i in range(17):
            x = (i + 0.5 - mid) / (7.4 * spread)
            far = abs(x)
            if far > 1:
                continue
            # Two wings that arch and hang at their ends, a notch between them.
            arch = -2.2 * math.sin(far * math.pi * 0.62) + 2.9 * far**2.6 * (0.4 + 0.6 * lean)
            thick = 2.8 * (1 - far) ** 0.55 * (1 - 0.35 * lean) + 0.5
            upper = top + arch + (1 if far < 0.09 else 0)
            for j in range(int(math.ceil(thick))):
                under = j >= thick - 1.2 and 0.16 < far < 0.92
                s.dot(i, upper + j, "white" if under else material, 0.6 - 0.2 * x - 0.08 * j, 0.0)
        fine = noise(12)
        for i in range(3, 14):
            for j in range(2):
                if fine(np.float64(i * 0.9), np.float64(j + f * 1.7)) > 0.52 + 0.1 * j:
                    s.dot(i, foot + 1 + j - (abs(i - 8) > 4), "foam", 0.6 - 0.1 * j, 0.1 + 0.2 * j)
        if rise > 4:
            for k in range(3):
                s.dot(mid + (k - 1) * 3.4, top + 4 + (k * 5 + f * 3) % 5, "foam", 0.8, 0.1)

    return draw


def back(material="slate", long=22, fin=True):
    """The back of a whale out of the water, one picture a heading."""

    def model(f):
        t = (0.4, 0.75, 1.0, 1.0, 0.75, 0.4)[f % 6]
        b = Body()
        b.oval(0, 0, long / 2 * t, long * 0.12 * t, 2.8 * t, material, 0.0, 0.45)
        if fin and t > 0.7:
            b.wedge([(-long * 0.16, -0.9), (-long * 0.36, 0), (-long * 0.16, 0.9)], 5.4, material, 0.0, 0.4)
        side = long + 5
        sheets = turned(b, side, 0.0)
        fine = noise(40 + f)
        for k, s in enumerate(sheets):
            a = k / HEADINGS * TAU
            c, q = math.cos(a), math.sin(a)
            u, v = (s.x - side / 2) * c + (s.y - side / 2) * q, -(s.x - side / 2) * q + (s.y - side / 2) * c
            # The water it pushes: along its flanks, more behind it.
            rear = np.clip(0.5 - u / long, 0, 1)
            off = np.abs(np.abs(v) - (1.6 + 2.6 * rear) * t)
            wake = (off < 0.8 + 0.5 * rear) & (np.abs(u) < long * 0.62 * t) & (s.mat == 0)
            s.fill(wake & (fine(s.x * 0.8, s.y * 0.8) > 0.62 - 0.22 * rear), "foam", 0.55, 0.2)
        return sheets

    return model


@once(9, 7)
def flying_fish(s, f):
    """Out of a wave, wings out, and in again a little further on."""
    if f in (1, 2, 3):
        x = 1 + f
        s.dot(x, 3, "back", 0.4, 0)
        s.dot(x + 1, 3, "silver", 0.7, 0)
        s.dot(x + 2, 3, "back", 0.6, 0)
        s.dot(x + 1, 2, "pale", 0.8, 0)
        s.dot(x + 1, 4, "pale", 0.6, 0)
    if f == 0:
        s.dot(1, 4, "foam", 0.7, 0)
        s.dot(2, 3, "foam", 0.8, 0)
    if f == 4:
        s.dot(7, 4, "foam", 0.7, 0)
        s.dot(6, 3, "foam", 0.6, 0)


@once(13, 14)
def leaping_salmon(s, f):
    """Up the rapids: out, over, in."""
    way = ((2, 10, -1.1), (4, 6, -0.7), (6.5, 4, 0.0), (9, 6, 0.7), (11, 10, 1.1))
    if f < 5:
        x, y, a = way[f]
        for k in range(-3, 4):
            px, py = x + k * 0.8 * math.cos(a), y + k * 0.8 * math.sin(a) + (k * k) * 0.05
            s.dot(px, py, "salmon" if k < 2 else "weed", 0.7 - 0.06 * abs(k), 0)
            if abs(k) < 2:
                s.dot(px, py + 1, "silver", 0.6, 0)
    for k in range(5):
        if f in (0, 4, 5):
            s.dot((2 if f == 0 else 11) + (k - 2), 12 - (k * 3 + f) % 3, "foam", 0.8, 0)


def ducks(f):
    """A duck and her three."""
    b = Body()
    b.oval(2.4, 0, 1.9, 1.15, 1.6, "brown", 0.0, 0.4)
    b.oval(4.2, 0, 0.8, 0.7, 1.8, "leaf2", 0.0, 0.4)
    for k in range(3):
        b.oval(-1.2 - 2.0 * k, 0.5 * math.sin(k * 2 + f * math.pi), 0.75, 0.6, 1.2, "beak", 0.0, 0.34)
    return b


def dugout(f):
    """A man in a dugout, who paddles on one side, then on the other."""
    b = Body()
    b.oval(0, 0, 5.2, 1.25, 1.2, "wood", 0.0, 0.42, power=1.8)
    b.oval(0, 0, 3.8, 0.6, 0.4, "hole", 0.0, 0.5, power=1.8)
    s = -1 if f % 2 else 1
    b.wedge([(-1.0, s * 0.2), (0.6, s * 2.6), (1.2, s * 2.4), (-0.4, 0)], 1.6, "wood2", 0.0, 0.3)
    b.oval(-1.4, 0, 0.9, 0.9, 2.4, "beak", 0.0, 0.4)
    return b


@once(9, 7)
def rise(s, f):
    """A fish takes a fly: a ring that opens on still water."""
    t = f / 4
    r = np.hypot((s.x - 4.5) / 4.2, (s.y - 3.5) / 3.1)
    s.fill(np.abs(r - 0.12 - 0.8 * t) < 0.17, "foam", 0.66 - 0.2 * t, 0.3 + 0.45 * t)
    if f == 0:
        s.dot(4, 3, "silver", 0.8, 0.05)


# name, model, pictures of its movement, a second, headings, shadow (x, y)
LIFE = [
    ("fish", swims(7, small_fish), 2, 6, True, (2, 2)),
    ("reeffish", swims(7, reef_fish), 2, 6, True, (2, 3)),
    ("tuna", swims(15, big_fish("tuna")), 4, 8, True, (3, 3)),
    ("bonito", swims(12, big_fish("back", long=4.0, wide=1.3)), 4, 8, True, (2, 3)),
    ("salmon", swims(12, salmon), 4, 7, True, (2, 2)),
    ("shark", swims(17, shark, 0.4, big=0.66, base=0.66), 6, 7, True, (2, 3)),
    ("hammerhead", swims(17, hammerhead, 0.4, big=0.68, base=0.64), 6, 7, True, (2, 3)),
    ("whaleshark", swims(28, whale_shark, big=0.76, base=0.58), 6, 5, True, (3, 3)),
    ("manta", swims(23, manta), 6, 6, True, (3, 4)),
    ("ray", swims(17, ray), 4, 5, True, (2, 3)),
    ("turtle", swims(20, turtle), 6, 5, True, (3, 3)),
    ("seacow", swims(21, sea_cow), 4, 4, True, (2, 3)),
    ("dolphin", swims(13, dolphin(), big=0.7, base=0.6), 4, 6, True, (2, 2)),
    ("pinkdolphin", swims(13, dolphin("jelly", "pale"), big=0.7), 4, 5, True, (2, 2)),
    ("orca", swims(20, dolphin("black", "white", 1.5, "white"), big=0.74), 4, 5, True, (2, 3)),
    ("humpback", swims(31, humpback, 0.42, big=0.72, base=0.66), 4, 3, True, (3, 4)),
    ("bluewhale", swims(36, blue_whale, 0.42, big=0.7, base=0.66), 4, 3, True, (3, 4)),
    ("spermwhale", swims(30, sperm_whale, 0.42, big=0.72, base=0.66), 4, 3, True, (3, 4)),
    ("beluga", swims(21, beluga), 4, 5, True, (3, 3)),
    ("narwhal", swims(28, narwhal), 4, 5, True, (3, 3)),
    ("sealion", swims(16, sea_lion), 4, 6, True, (2, 3)),
    ("seal", swims(15, seal), 4, 5, True, (2, 3)),
    ("penguin", swims(8, penguin), 2, 6, True, (2, 2)),
    ("gull", swims(15, bird(span=5.8)), 3, 5, True, (9, 13)),
    ("tern", swims(13, bird(span=5.0, long=2.0, head="black", tip="pale")), 3, 6, True, (8, 11)),
    ("pelican", swims(19, bird("brown", "brown", "black", 7.6, 3.0, "white", 2.0)), 3, 4, True, (9, 13)),
    ("frigate", swims(21, bird("black", "black", "black", 8.8, 3.0, "coral2", 1.4)), 3, 3, True, (12, 17)),
    ("albatross", swims(25, bird("white", "white", "black", 11.0, 3.2, None, 1.5)), 3, 2, True, (11, 15)),
    ("puffin", swims(10, bird("black", "black", "black", 3.4, 1.8, "beak", 1.2)), 3, 8, True, (6, 8)),
    ("cormorant", swims(15, bird("black", "black", "slate", 5.6, 3.2, "beak", 1.5)), 3, 6, True, (4, 6)),
    ("jelly", jelly("jelly", "jelly2", 5), 4, 3, False, (2, 3)),
    ("otter", otter, 2, 1, False, (0, 0)),
    ("sealhead", head, 4, 1, False, (0, 0)),
    ("splash", ringed(17, 13, 5, 7), 5, 9, False, (0, 0)),
    ("swirl", ringed(31, 23, 6, 14), 6, 6, False, (0, 0)),
    ("spout", spout, 8, 6, False, (0, 0)),
    ("fluke", fluke("slate"), 8, 5, False, (2, 3)),
    ("whaleback", back("slate", 17), 6, 3, True, (0, 0)),
    ("blueback", back("tuna", 19), 6, 3, True, (0, 0)),
    ("orcaback", back("black", 12), 6, 4, True, (0, 0)),
    ("flyingfish", flying_fish, 5, 8, False, (2, 3)),
    ("ducks", swims(13, ducks, 0.0), 2, 2, True, (1, 1)),
    ("dugout", swims(13, dugout, 0.0), 2, 2, True, (1, 2)),
    ("rise", rise, 5, 6, False, (0, 0)),
    ("leap", leaping_salmon, 6, 8, False, (0, 0)),
]
