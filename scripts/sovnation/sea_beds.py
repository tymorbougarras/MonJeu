"""What lies and grows on the bottom of SovNation's seas, lakes and rivers
(sea_atlas.py): reefs, meadows, kelp, lilies, and what people left there."""

import math
import random

import numpy as np

from sea_kit import M, Sheet, noise

TAU = 2 * math.pi
GROUND = ("limestone", "sand", "sand2")


# ---------------------------------------------------------------- one coral


def dome(s, x, y, r, high=None, squash=0.86):
    """Where a round coral stands, and its height."""
    d = np.hypot((s.x - x) / r, (s.y - y) / (r * squash))
    return d <= 1, (high or r * 0.8) * np.sqrt(np.clip(1 - d * d, 0, None)), d


def cast(s, mask, reach=2):
    """Its shade on the bottom, down-right."""
    if mask.sum() < 16:
        return
    for k in range(1, reach + 1):
        # Fainter as it gets away.
        there = np.roll(np.roll(mask, k, 0), k, 1) & ~mask
        there[:k], there[:, :k] = False, False
        free = np.isin(s.mat, [0, *(M[g] for g in GROUND)])
        s.fill(there & free, "hole", 0.5, 0.56 + 0.06 * k)


def brain(s, x, y, r, material, seed=1, deep=0.26):
    mask, z, _ = dome(s, x, y, r)
    cast(s, mask, 1 + (r > 3))
    n = noise(seed)
    wind = n(s.x * 0.42, s.y * 0.42) * 5 + n(s.x * 0.2 + 9, s.y * 0.2) * 7
    groove = np.abs((wind % 1) - 0.5) < 0.17
    s.lump(mask, z, material, deep, 0.62, 0.56)
    s.lit[mask & groove] -= 0.14


def table(s, x, y, r, material, seed=1, deep=0.18):
    """A flat plate on a foot: a wide shade, a pale rim that grows."""
    n = noise(seed)
    a = np.arctan2(s.y - y, s.x - x)
    edge = r * (0.86 + 0.26 * n(np.cos(a) * 1.7 + 5, np.sin(a) * 1.7 + 5))
    d = np.hypot(s.x - x, (s.y - y) / 0.88) / edge
    mask = d <= 1
    cast(s, mask, 3)
    rays = np.sin(a * round(r * 2.3) + n(s.x * 0.5, s.y * 0.5) * 3)
    lit = 0.58 - 0.12 * (s.x - x + s.y - y) / r + 0.08 * np.sign(rays) * (d > 0.3)
    s.fill(mask, material, np.clip(lit, 0.1, 1), deep)
    rim = mask & (d > 1 - 1.2 / r)
    s.fill(rim, material, np.clip(0.78 - 0.24 * (s.x - x + s.y - y) / r, 0.2, 1), deep)


def staghorn(s, x, y, r, material, seed=1, deep=0.24):
    """A thicket of branches with pale ends."""
    dice = random.Random(seed)
    mask, _, _ = dome(s, x, y, r * 0.8)
    s.fill(mask & np.isin(s.mat, [0, *(M[g] for g in GROUND)]), "hole", 0.5, 0.5)
    arms = int(5 + r * 1.3)
    ends = []
    for k in range(arms):
        a = (k + dice.random() * 0.7) / arms * TAU
        px, py, long = x, y, r * dice.uniform(0.75, 1.1)
        for i in range(int(long)):
            px += math.cos(a)
            py += math.sin(a) * 0.86
            a += dice.uniform(-0.34, 0.34)
            s.dot(px, py, material, 0.46 + 0.05 * i - 0.1 * (math.cos(a) + math.sin(a)), deep)
            if i > 1 and dice.random() < 0.34:
                q = a + dice.choice((-1.0, 1.0))
                ex, ey = px + math.cos(q) * 1.3, py + math.sin(q) * 1.2
                s.dot(ex, ey, material, 0.6, deep)
                ends.append((px + math.cos(q) * 2.2, py + math.sin(q) * 2))
        ends.append((px, py))
    for k, (ex, ey) in enumerate(ends):
        s.dot(ex, ey, "tip" if k % 3 == 0 else material, 0.55 if k % 3 == 0 else 0.88, deep)


def fan(s, x, y, r, material, turn=0.0, deep=0.22):
    """A sea fan, across the current: lace on a stem."""
    for ring in range(int(r) + 1):
        for k in range(int(2 + ring * 2.2)):
            a = turn + (k / (1 + ring * 2.2) - 0.5) * 2.2
            if ring < r - 1 and (k + ring) % 3 == 2:
                continue
            s.dot(x + math.cos(a) * ring, y + math.sin(a) * ring * 0.9, material, 0.42 + 0.34 * ring / r, deep)


def tubes(s, x, y, count, material, seed=1, deep=0.2):
    """Sponges: chimneys seen from above, each with its dark mouth."""
    dice = random.Random(seed)
    spots = [(x + dice.uniform(-1.3, 1.3) * math.sqrt(count), y + dice.uniform(-1.0, 1.0) * math.sqrt(count)) for _ in range(count)]
    for px, py in sorted(spots, key=lambda p: p[1]):
        r = dice.choice((1.6, 2.1, 2.1))
        mask, z, d = dome(s, px, py, r, 1.6, 1.0)
        cast(s, mask, 2)
        s.lump(mask, z, material, deep, 0.7, 0.6)
        s.dot(px, py, "hole", 0.3, 0.3)


def bush(s, x, y, r, material, seed=1, deep=0.24):
    """A soft coral: a cauliflower of little lobes."""
    dice = random.Random(seed)
    mask, z, _ = dome(s, x, y, r)
    cast(s, mask, 2)
    s.lump(mask, z, material, deep, 0.6, 0.4)
    for _ in range(int(r * r * 0.9)):
        a, d = dice.random() * TAU, math.sqrt(dice.random()) * r * 0.86
        px, py = x + math.cos(a) * d, y + math.sin(a) * d * 0.86
        s.dot(px, py, material, 0.74 - 0.16 * (math.cos(a) + math.sin(a)) * d / r, deep)
        if dice.random() < 0.24:
            s.dot(px - 1, py - 1, material, 0.95, deep)


def anemone(s, x, y, r, material="coral5", seed=1, deep=0.2):
    dice = random.Random(seed)
    mask, _, _ = dome(s, x, y, r * 0.7)
    s.fill(mask, material, 0.34, deep)
    arms = int(r * 4)
    for k in range(arms):
        a = k / arms * TAU + dice.uniform(-0.2, 0.2)
        for i in range(1, int(r) + 1):
            s.dot(x + math.cos(a) * i, y + math.sin(a) * i * 0.9, material, 0.4 + 0.5 * i / r, deep)
    s.dot(x + 0.6, y - 0.4, "stripe", 0.72, deep)
    s.dot(x + 1.6, y - 0.4, "white", 0.8, deep)


def clam(s, x, y, deep=0.24):
    """A giant clam, its blue lips open."""
    for k in range(7):
        wave = (0, 1, 0, 1, 0, 1, 0)[k]
        s.dot(x - 3 + k, y - 1 - wave * 0.8, "limestone", 0.78, deep)
        s.dot(x - 3 + k, y + 1 + (1 - wave) * 0.8, "limestone", 0.6, deep)
        s.dot(x - 3 + k, y, "coral5" if 0 < k < 6 else "limestone", 0.7 if k % 2 else 0.5, deep)


def star(s, x, y, r=2.6, material="coral1", turn=0.3, deep=0.3):
    for k in range(5):
        a = turn + k * TAU / 5
        for i in range(int(r) + 1):
            s.dot(x + math.cos(a) * i, y + math.sin(a) * i, material, 0.72 - 0.12 * i - 0.08 * math.sin(a), deep)


def boulder(s, x, y, r, material="limestone", seed=1, deep=0.42, squash=0.82, cut=0.34):
    n = noise(seed)
    a = np.arctan2(s.y - y, s.x - x)
    edge = r * (1 - cut / 2 + cut * n(np.cos(a) * 1.5 + 3, np.sin(a) * 1.5 + 7))
    d = np.hypot(s.x - x, (s.y - y) / squash) / edge
    mask = d <= 1
    cast(s, mask, 2)
    z = r * 0.62 * np.sqrt(np.clip(1 - d * d, 0, None)) + n(s.x * 0.5, s.y * 0.5) * 1.5
    s.lump(mask, z, material, deep, 0.62)
    return mask


# -------------------------------------------------------------- whole reefs


def patch(s, seed, cx, cy, rx, ry, material, deep, torn=0.5, grain=0.16):
    """A ragged spread of one thing, its edge eaten pixel by pixel."""
    n, fine = noise(seed), noise(seed + 7)
    d = np.hypot((s.x - cx) / rx, (s.y - cy) / ry)
    edge = d + (n(s.x * grain, s.y * grain) - 0.5) * torn * 2 + (fine(s.x * 0.9, s.y * 0.9) - 0.5) * 0.3
    mask = edge < 0.82
    s.fill(mask & (s.mat == 0), material, 0.5 + (fine(s.x * 0.45 + 4, s.y * 0.45) - 0.5) * 0.36, deep)
    return mask


# What grows on a reef, more or less often: name, share, smallest and largest.
GROWTH = {
    "mixed": (("brain", 3), ("table", 3), ("stag", 4), ("bush", 3), ("tubes", 1), ("fan", 1), ("anemone", 1)),
    "stag": (("stag", 8), ("table", 2), ("brain", 1), ("bush", 1)),
    "table": (("table", 7), ("stag", 2), ("brain", 2), ("anemone", 1)),
    "brain": (("brain", 6), ("tubes", 2), ("fan", 3), ("stag", 2), ("bush", 1)),
    "soft": (("bush", 6), ("fan", 3), ("tubes", 2), ("anemone", 2), ("table", 1)),
}


def spine(shape, w, h, dice):
    """The line a reef follows, thick and thin: a heap, a ribbon either way, or
    a crescent. Points and how wide it is there."""
    n = 11
    if shape == "heap":
        line = [(w / 2 + dice.uniform(-0.17, 0.17) * w, h / 2 + dice.uniform(-0.15, 0.15) * h) for _ in range(5)]
        return [(x, y, dice.uniform(0.13, 0.26) * h) for x, y in line]
    if shape == "crescent":
        turn, open_ = dice.random() * TAU, dice.uniform(3, 4)
        line = [(w / 2 + math.cos(turn + (i / n - 0.5) * open_) * w * 0.29, h / 2 + math.sin(turn + (i / n - 0.5) * open_) * h * 0.27) for i in range(n + 1)]
    else:
        lean = 1 if shape == "down" else -1
        bow, twist = dice.uniform(-6, 6), dice.uniform(2, 4)
        line = [
            (w * (0.17 + 0.66 * i / n), h / 2 + lean * h * 0.25 * (2 * i / n - 1) + bow * math.sin(i / n * math.pi) + twist * math.sin(i * 1.3))
            for i in range(n + 1)
        ]
    # Broken up: here and there it all but stops.
    return [(x, y, h * (0.05 if dice.random() < 0.2 else dice.uniform(0.09, 0.19))) for x, y in line]


SHAPES = (("heap", 46, 38), ("down", 66, 50), ("crescent", 62, 50), ("up", 64, 48))


def reef(seed, growth, shape="heap", w=46, h=38, crowd=1.0):
    """A piece of reef: a ragged flat of dead rock and sand along its line, that
    sinks into the water all round, and what grows there: the small first so
    that the large stand out. One or two kinds of coral have most of it, as they
    do."""

    def model(_):
        dice = random.Random(seed)
        s = Sheet(w, h)
        line = spine(shape, w, h, dice)
        n, fine, wide = noise(seed), noise(seed + 7), noise(seed + 9)
        away = np.min([np.hypot(s.x - x, (s.y - y) * 1.12) / r for x, y, r in line], 0)
        away += (wide(s.x * 0.08, s.y * 0.08) - 0.5) * 1.3 + (n(s.x * 0.21, s.y * 0.21) - 0.5) * 0.9 + (fine(s.x * 0.7, s.y * 0.7) - 0.5) * 0.4
        # Never against the edge of its picture.
        hem = np.minimum(np.minimum(s.x, w - s.x), np.minimum(s.y, h - s.y) * 1.2)
        away += np.clip(6 - hem, 0, None) * 0.3
        sand = 0.5 + (fine(s.x * 0.4, s.y * 0.4) - 0.5) * 0.3
        for far, deep in ((2.1, 0.88), (1.75, 0.8), (1.42, 0.7)):
            s.fill(away < far, "sand", sand, deep)
        flat = away < 1.12
        z = 1.8 * np.sqrt(np.clip(1.25 - np.clip(away, 0, 1.12), 0, None)) + fine(s.x * 0.5, s.y * 0.5) * 1.2
        s.fill(np.roll(np.roll(flat, 1, 0), 1, 1) & ~flat, "hole", 0.5, 0.7)
        s.lump(flat, z, "limestone", 0.5 + 0.2 * np.clip(away, 0, 1), 0.5, 0.4)
        s.fill(flat & (n(s.x * 0.24 + 30, s.y * 0.24) > 0.55), "weed2", 0.36, 0.62)
        s.fill(flat & (n(s.x * 0.2 + 60, s.y * 0.2) > 0.68), "sand", sand, 0.56)
        names = [k for k, much in GROWTH[growth] for _ in range(much)]
        paints = ["coral1", "coral2", "coral3", "coral4", "coral5"]
        dice.shuffle(paints)
        shares = [paints[0]] * 10 + [paints[1]] * 5 + [paints[2]] * 2 + paints[3:4]
        spots = []
        for _ in range(2400):
            if len(spots) >= crowd * flat.sum() / 15:
                break
            x, y = dice.uniform(4, w - 4), dice.uniform(4, h - 4)
            far = away[int(y), int(x)]
            if far > 1.2 or dice.random() < far * 0.55:
                continue
            r = dice.choice((1.4, 1.6, 1.9, 2.2, 2.6, 3.2, 4.2)) * (1.12 - 0.4 * far)
            if all(math.hypot(x - px, (y - py) * 1.15) > (r + pr) * 0.84 for px, py, pr in spots):
                spots.append((x, y, r))
        for k, (x, y, r) in enumerate(sorted(spots, key=lambda p: p[2])):
            # Neighbours are of a kind.
            zone = float(wide(x * 0.11 + 40, y * 0.11))
            c = paints[int(np.clip((zone - 0.18) / 0.64, 0, 0.99) * 4)] if dice.random() < 0.8 else dice.choice(shares)
            q, name = seed * 31 + k, dice.choice(names)
            deep = dice.uniform(0.12, 0.28) + 0.2 * max(0, away[int(y), int(x)])
            if r < 1.8:
                bush(s, x, y, r, c, q, deep)
            elif name == "brain":
                brain(s, x, y, r, c, q, deep)
            elif name == "table":
                table(s, x, y, r * 1.12, c, q, deep)
            elif name == "stag":
                staghorn(s, x, y, r * 1.2, c, q, deep)
            elif name == "bush":
                bush(s, x, y, r, c, q, deep)
            elif name == "tubes":
                tubes(s, x, y, 3 + dice.randrange(3), c, q, deep)
            elif name == "fan":
                fan(s, x, y, r * 1.3, c, dice.uniform(-2.6, -0.5), deep)
            else:
                anemone(s, x, y, min(3.4, r), c, q, deep)
        for _ in range(dice.randrange(3)):
            x, y, _r = dice.choice(line)
            clam(s, x + dice.uniform(-5, 5), y + dice.uniform(-5, 5), 0.34)
        x, y, r = dice.choice(line)
        star(s, x + dice.uniform(-6, 6), y + r * 1.3, 2.2, "coral1", dice.random(), 0.45)
        return s

    return model


def atoll(seed, w=92, h=74):
    """A ring of reef around its lagoon, drawn out and broken by the passes, and
    the first low islets of sand with their few palms."""

    def model(_):
        dice = random.Random(seed)
        s = Sheet(w, h)
        n, fine, wide = noise(seed), noise(seed + 7), noise(seed + 9)
        a = np.arctan2((s.y - h / 2) / (h * 0.36), (s.x - w / 2) / (w * 0.36))
        shape = 0.8 + sum(m * np.cos(k * a + dice.random() * TAU) for k, m in ((1, 0.06), (2, 0.1), (3, 0.12), (4, 0.06), (7, 0.035)))
        r = np.hypot((s.x - w / 2) / (w * 0.4), (s.y - h / 2) / (h * 0.4)) / shape
        torn = (n(s.x * 0.17, s.y * 0.17) - 0.5) * 0.24 + (fine(s.x * 0.7, s.y * 0.7) - 0.5) * 0.12
        r += np.clip(9 - np.minimum(np.minimum(s.x, w - s.x), np.minimum(s.y, h - s.y)), 0, None) * 0.05
        light = 0.52 + (fine(s.x * 0.4, s.y * 0.4) - 0.5) * 0.3
        s.fill(r + torn < 1.24, "sand", light, 0.88)
        s.fill((r + torn < 0.92) & (n(s.x * 0.11 + 9, s.y * 0.11) > 0.44), "sand", light, 0.8)
        s.fill((r + torn < 1.1) & (r + torn > 0.74), "sand", light, 0.68)
        # Thick here, thin or missing there.
        thick = 0.13 * np.clip(2.1 * n(np.cos(a) * 2.2 + 5, np.sin(a) * 2.2 + 5) - 0.42, 0, 1)
        off = np.abs(r - 0.97 + torn * 0.7)
        crest = off < thick
        s.fill(np.roll(np.roll(crest, 1, 0), 1, 1) & ~crest, "hole", 0.5, 0.68)
        z = 1.6 * np.sqrt(np.clip(1 - (off / np.maximum(thick, 0.01)) ** 2, 0, None)) + fine(s.x * 0.5, s.y * 0.5) * 1.2
        s.lump(crest, z, "limestone", 0.5, 0.5, 0.42)
        s.fill(crest & (n(s.x * 0.24 + 30, s.y * 0.24) > 0.55), "weed2", 0.38, 0.6)
        around = np.argwhere(crest)
        for k in range(int(len(around) / 13)):
            y, x = around[dice.randrange(len(around))]
            zone = float(wide(x * 0.1 + 40, y * 0.1))
            c = ("coral1", "coral2", "coral3", "coral4")[int(np.clip((zone - 0.18) / 0.64, 0, 0.99) * 4)]
            (bush, brain, table, staghorn)[k % 4](s, x + 0.5, y + 0.5, dice.choice((1.5, 1.8, 2.2, 2.9)), c, seed + k, dice.uniform(0.16, 0.34))
        # Surf on the outer side, where the swell comes from.
        out = (r + torn * 0.7 > 1.0 + thick) & (r + torn * 0.7 < 1.05 + thick) & (thick > 0.05) & (fine(s.x * 0.5 + 50, s.y * 0.5) > 0.56)
        s.fill(out & (np.cos(a + 2) > -0.3), "foam", 0.6, 0.5)
        spots = [p for p in around if thick[p[0], p[1]] > 0.09]
        for k in range(min(3, len(spots))):
            y, x = spots[dice.randrange(len(spots))]
            t = a[y, x]
            long, broad = dice.uniform(3, 6), dice.uniform(1.6, 2.4)
            u = (s.x - x) * -math.sin(t) + (s.y - y) * math.cos(t)
            v = (s.x - x) * math.cos(t) + (s.y - y) * math.sin(t)
            isle = np.hypot(u / long, v / broad) + torn * 2
            s.fill(isle < 0.96, "sand", np.clip(0.66 - 0.05 * (v + u * 0.3), 0.3, 0.9), 0.06)
            s.fill(isle < 0.5, "leaf", np.clip(0.3 + 0.6 * fine(s.x * 0.8, s.y * 0.8), 0, 1), 0.0)
        return s

    return model


def bommie(seed):
    """One old coral head alone on the sand."""

    def model(_):
        s = Sheet(22, 19)
        dice = random.Random(seed)
        patch(s, seed, 11, 10, 9.5, 7.5, "sand", 0.76, 0.4)
        boulder(s, 11, 10, 6.6, "limestone", seed, 0.52)
        big = dice.choice((brain, table, bush))
        c = dice.choice(("coral1", "coral2", "coral4"))
        big(s, 10, 9, 4.6, c, seed, 0.38)
        staghorn(s, 15.5, 12.4, 3.0, c, seed, 0.42)
        tubes(s, 5.6, 12.6, 2, "coral5", seed, 0.42)
        return s

    return model


# ------------------------------------------------------------- what grows


def meadow(seed, w=40, h=32, gaps=0.42):
    """Posidonia: ribbons that all lean with the swell, with pale channels of
    sand between the tufts."""

    def model(f):
        s = Sheet(w, h)
        dice = random.Random(seed)
        n = noise(seed)
        swell = math.sin(f / 4 * TAU)
        roots = []
        for _ in range(int(w * h * 0.24)):
            x, y = dice.uniform(3, w - 5), dice.uniform(4, h - 2)
            d = math.hypot((x - w / 2) / (w * 0.47), (y - h / 2) / (h * 0.46))
            if d + (n(x * 0.13, y * 0.13) - 0.5) * 0.9 < 0.8 and n(x * 0.22 + 20, y * 0.22) > gaps * 0.8:
                roots.append((x, y, dice.uniform(0.7, 1.3), dice.random()))
        for x, y, tall, luck in sorted(roots, key=lambda p: p[1]):
            s.dot(x + 1, y, "hole", 0.5, 0.62)
        for x, y, tall, luck in sorted(roots, key=lambda p: p[1]):
            lean = 0.5 + 0.55 * math.sin(f / 4 * TAU + x * 0.16 + y * 0.06) + 0.2 * swell
            for i in range(int(3 + 2 * tall)):
                s.dot(x + lean * i * i * 0.12, y - i, "weed" if luck < 0.72 else "weed2", 0.32 + 0.1 * i + 0.16 * (luck - 0.5), 0.56 - 0.04 * i)
        return s

    return model


def kelp(seed, w=38, h=34):
    """Giant kelp at the surface: long amber fronds laid along the current, each
    leaf with its float, over the dark of the forest below."""

    def model(f):
        s = Sheet(w, h)
        dice = random.Random(seed)
        patch(s, seed, w / 2, h / 2, w * 0.4, h * 0.38, "hole", 0.56, 0.6)
        for k in range(17):
            a, d = dice.random() * TAU, math.sqrt(dice.random())
            x, y = w / 2 - 5 + math.cos(a) * d * w * 0.3, h / 2 + math.sin(a) * d * h * 0.36
            long = dice.randint(9, 15)
            up = dice.uniform(-0.25, 0.25)
            pale = dice.random() < 0.4
            for i in range(long):
                px = x + i
                py = y + up * i + math.sin(i * 0.42 - f / 4 * TAU + k) * (0.25 + i * 0.09)
                deep = 0.48 - 0.36 * i / long
                s.dot(px, py, "kelp", 0.4 + 0.02 * i, deep)
                if i > 2 and i % 2 == 0:
                    side = 1 if (i // 2 + k) % 2 else -1
                    for j in (1, 2):
                        s.dot(px + j * 0.8 + 0.4, py + side * j, "kelp2" if pale else "kelp", 0.62 - 0.12 * side - 0.05 * j, deep)
                    s.dot(px, py + side, "kelp2", 0.86, deep)
        return s

    return model


def gulfweed(seed, w=34, h=15):
    """A raft of sargassum, drawn out by the wind."""

    def model(f):
        s = Sheet(w, h)
        n, fine = noise(seed), noise(seed + 3)
        breathe = math.sin(f / 2 * math.pi) * 0.5
        d = np.hypot((s.x - w / 2) / (w * 0.5), (s.y - h / 2 - np.sin(s.x * 0.3 + seed + breathe) * 1.2) / (h * 0.42))
        mask = d + (n(s.x * 0.2, s.y * 0.34) - 0.5) * 1.1 + (fine(s.x * 0.9 + breathe, s.y * 0.9) - 0.5) * 0.7 < 0.66
        s.fill(mask, "gulfweed", 0.24 + fine(s.x * 0.7 + 8, s.y * 0.7) * 0.45, 0.3)
        s.fill(mask & (fine(s.x * 1.3 + 30, s.y * 1.3) > 0.8), "gulfweed", 0.8, 0.15)
        return s

    return model


def pad(s, x, y, r, turn, material="leaf", rim=False, deep=0.0):
    """A floating leaf with its notch."""
    d = np.hypot(s.x - x, (s.y - y) / 0.88) / r
    a = (np.arctan2(s.y - y, s.x - x) - turn + math.pi) % TAU - math.pi
    mask = (d <= 1) & ~((np.abs(a) < 0.42) & (d > 0.24))
    under = np.roll(np.roll(mask, 1, 0), 1, 1) & ~mask & (s.mat == 0)
    s.fill(under, "hole", 0.5, 0.5)
    ribs = np.sin(a * 5) > 0.75
    s.fill(mask, material, np.clip(0.56 - 0.13 * (s.x - x + s.y - y) / r + 0.1 * ribs, 0.1, 1), deep)
    if rim:
        s.fill(mask & (d > 1 - 1.2 / r), "leaf2", 0.7, deep)


def flower(s, x, y, open_=True):
    if open_:
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            s.dot(x + dx, y + dy, "bloom", 0.62 - 0.1 * (dx + dy), 0)
        s.dot(x, y, "beak", 0.8, 0)
    else:
        s.dot(x, y, "bloom", 0.7, 0)


def lilies(seed, w=30, h=22, count=17, flowers=3, big=False):
    def model(f):
        s = Sheet(w, h)
        dice = random.Random(seed)
        spots = []
        for _ in range(300):
            if len(spots) >= count:
                break
            a, d = dice.random() * TAU, math.sqrt(dice.random())
            r = dice.choice((3.6, 4.4, 5.0) if big else (1.6, 2.0, 2.0, 2.5))
            x, y = w / 2 + math.cos(a) * d * (w / 2 - r - 1), h / 2 + math.sin(a) * d * (h / 2 - r - 1)
            if all(math.hypot(x - px, y - py) > (r + pr) * 0.84 for px, py, pr, _ in spots):
                spots.append((x, y, r, dice.random() * TAU))
        for k, (x, y, r, turn) in enumerate(spots):
            bob = 0.5 if (k + f) % 5 == 0 else 0.0
            pad(s, x + bob, y, r, turn, "leaf" if k % 4 else "leaf2", big)
        for x, y, r, _ in spots[: flowers * 2 : 2]:
            flower(s, x, y - (0 if big else 1), dice.random() < 0.75)
        return s

    return model


def lotus(seed, w=30, h=24):
    """Lotus: leaves held up above the water, and tall pink flowers."""

    def model(f):
        s = Sheet(w, h)
        dice = random.Random(seed)
        lean = (0, 0.5)[f % 2]
        for k in range(15):
            a, d = dice.random() * TAU, math.sqrt(dice.random())
            x, y = w / 2 + math.cos(a) * d * (w / 2 - 4), h / 2 + 1 + math.sin(a) * d * (h / 2 - 4)
            r = dice.uniform(2.0, 3.1)
            mask, z, q = dome(s, x + lean * (k % 2), y, r, -1.2)
            s.fill(np.roll(np.roll(mask, 2, 0), 2, 1) & (s.mat == 0), "hole", 0.5, 0.5)
            s.lump(mask, z, "leaf" if k % 3 else "leaf2", 0, 0.8, 0.54)
            s.dot(x + lean * (k % 2), y, "leaf2", 0.86, 0)
        for k in range(4):
            x, y = dice.uniform(6, w - 6), dice.uniform(5, h - 7)
            s.dot(x, y + 1, "leaf", 0.4, 0)
            flower(s, x, y - 1, k < 3)
        return s

    return model


def hyacinth(seed, w=34, h=18):
    """A floating mat of water hyacinth that the stream carries away."""

    def model(f):
        s = Sheet(w, h)
        dice = random.Random(seed)
        fine = noise(seed)
        mask = patch(s, seed, w / 2, h / 2, w * 0.42, h * 0.4, "leaf", 0.0, 0.6)
        s.lit[mask] = (0.3 + 0.6 * fine(s.x * 0.8, s.y * 0.8))[mask]
        s.fill(mask & (fine(s.x * 0.6 + 40, s.y * 0.6) > 0.66), "leaf2", 0.7, 0)
        low = np.roll(mask, 1, 0) & ~mask
        s.fill(low & (s.mat == 0), "hole", 0.5, 0.45)
        ys, xs = np.nonzero(mask)
        for k in dice.sample(range(len(xs)), min(11, len(xs))):
            s.dot(xs[k], ys[k], "bloom", 0.75, 0)
            s.dot(xs[k], ys[k] - 1, "bloom", 0.9, 0)
        return s

    return model


# ----------------------------------------------------------- rock and ice


def skerry(seed, w=34, h=24, count=7):
    """Low rocks awash, scattered, with weed on them; the swell breaks on their
    outer side and leaves."""

    def model(f):
        s = Sheet(w, h)
        dice = random.Random(seed)
        n, fine = noise(seed), noise(seed + 3)
        far = np.full((h, w), 9.0)
        for k in range(count):
            x, y, r = w / 2 + dice.gauss(0, w * 0.18), h / 2 + dice.gauss(0, h * 0.17), dice.choice((1.3, 1.8, 2.6, 3.6))
            far = np.minimum(far, np.hypot(s.x - x, (s.y - y) * 1.3) / r)
        far += (n(s.x * 0.4, s.y * 0.4) - 0.5) * 0.9 + (fine(s.x, s.y) - 0.5) * 0.3
        s.fill(far < 1.9, "rock", 0.3, 0.8)
        s.fill(far < 1.4, "rock", 0.3, 0.62)
        rocks = far < 1.0
        z = 1.3 * np.sqrt(np.clip(1 - np.clip(far, 0, 1), 0, None)) + fine(s.x * 0.6, s.y * 0.6) * 1.5
        s.lump(rocks, z, "rock", 0.12, 0.7, 0.44)
        s.fill(rocks & (far > 0.62) & (n(s.x * 0.5 + 20, s.y * 0.5) > 0.5), "weed", 0.4, 0.2)
        # Up, over, and back down.
        reach = (1.1, 1.35, 1.55, 1.4)[f % 4]
        surf = ~rocks & (far < reach) & (np.roll(far, 2, 1) > far) & (fine(s.x * 0.7 + f * 2.1, s.y * 0.7) > 0.5)
        s.fill(surf, "foam", 0.56, 0.3 + 0.1 * (f % 4))
        return s

    return model


def rapids(seed, w=13, h=11):
    """Stones in the bed of a small river, white water boiling round them: seen
    from above, whichever way it runs."""

    def model(f):
        s = Sheet(w, h)
        dice = random.Random(seed)
        n, fine = noise(seed), noise(seed + 1)
        far = np.hypot((s.x - w / 2) / (w / 2), (s.y - h / 2) / (h / 2))
        turn = f / 4 * TAU
        boil = 0.6 * n(s.x * 0.5 + math.cos(turn) * 0.9, s.y * 0.6 + math.sin(turn) * 0.9)
        boil += 0.4 * fine(s.x * 1.1 + math.sin(turn), s.y * 1.1 - math.cos(turn))
        s.fill(boil > 0.44 + 0.3 * far**2, "foam", 0.44, 0.34)
        s.fill(boil > 0.58 + 0.3 * far**2, "foam", 0.8, 0.06)
        for k in range(3):
            a = k * 2.1 + dice.random()
            x, y = w / 2 + math.cos(a) * w * 0.24, h / 2 + math.sin(a) * h * 0.24
            boulder(s, x, y, dice.uniform(0.9, 1.5), "rock", seed + k, 0.05, 0.85, 0.4)
        return s

    return model


def stick(seed, w=9, h=6):
    """A bough that drifts, two twigs left on it."""

    def model(f):
        s = Sheet(w, h)
        up = 1 if seed % 2 else -1
        for i in range(7):
            y = 2.6 + up * (i - 3) * 0.32
            s.dot(1 + i, y, "wood", 0.62 - 0.06 * i, 0.05)
            s.dot(1 + i, y + 1, "wood", 0.24, 0.4)
        s.dot(5, 2.6 + up * 0.64 - 1, "wood2", 0.5, 0.05)
        s.dot(3, 2.6 + 1, "wood2", 0.4, 0.1)
        s.dot(0 + 8 * (f % 2), 2.6 + up * (1.2 if f % 2 else -1.2), "foam", 0.5, 0.35)
        return s

    return model


def breathing_hole(seed, w=20, h=15):
    """A hole a seal keeps open in the sea ice, its rim worn by the claws."""

    def model(_):
        s = Sheet(w, h)
        n = noise(seed)
        a = np.arctan2(s.y - h / 2, s.x - w / 2)
        edge = 1 + 0.24 * (n(np.cos(a) * 1.8 + 4, np.sin(a) * 1.8 + 4) - 0.5)
        d = np.hypot((s.x - w / 2) / 5.6, (s.y - h / 2) / 4.0) / edge
        s.fill(d < 1.34, "ice", np.clip(0.62 - 0.26 * (s.x - w / 2 + s.y - h / 2) / 9, 0.1, 1), 0)
        s.fill(d < 1.0, "tuna", np.clip(0.3 + 0.3 * (s.y - h / 2) / 5, 0, 1), 0.2)
        return s

    return model


# ------------------------------------------------------ what people put there


def pot(material):
    """A fisher's float over a pot, its rope going down. Ochre or blue: red and
    white is the batteries' buoy."""

    def model(f):
        s = Sheet(9, 9)
        x = 4 + (0, 0, 1, 0)[f % 4]
        for k in range(3):
            s.dot(x + 1 + k * 0.7, 5 + k, "rope", 0.5, 0.4 + 0.15 * k)
        for dx, dy, lit in ((-1, -1, 0.95), (0, -1, 0.8), (1, -1, 0.6), (-1, 0, 0.8), (0, 0, 0.66), (1, 0, 0.44), (-1, 1, 0.55), (0, 1, 0.42), (1, 1, 0.3)):
            if abs(dx) + abs(dy) < 2 or dx == dy == -1:
                s.dot(x + dx, 4 + dy, material, lit, 0)
        s.dot(x - 2, 5, "foam", 0.6 if f % 2 else 0.4, 0.1)
        s.dot(x + 2, 4 + (f % 2), "foam", 0.5, 0.1)
        return s

    return model


def net(seed, w=46, h=22):
    """A net set in a curve: corks at the surface, the mesh hanging below."""

    def model(f):
        s = Sheet(w, h)
        for i in range(w - 6):
            t = i / (w - 7)
            x = 3 + i
            y = 5 + 9 * math.sin(t * math.pi * 0.9) ** 1.3 + math.sin(t * 9 + f * 1.57) * 0.5
            for j in range(1, 7):
                if (i + j) % 3 == 0 or (i - j) % 3 == 0:
                    s.dot(x + j * 0.5, y + j, "net", 0.6 - 0.03 * j, 0.42 + 0.08 * j)
            s.dot(x, y, "rope", 0.6, 0.08)
            if i % 5 == 0:
                s.dot(x, y, "float1", 0.9, 0)
                s.dot(x, y + 1, "float1", 0.45, 0)
        return s

    return model


def cage(_seed, w=14, h=13):
    """A fish farm's ring: a pipe, its net, and the fish that go round in it."""

    def model(f):
        s = Sheet(w, h)
        cx, cy = 6.0, 5.6
        d = np.hypot(s.x - cx, (s.y - cy) / 0.94)
        s.fill((np.hypot(s.x - cx - 1, (s.y - cy - 2) / 0.94) < 5.9) & (d >= 5.4), "hole", 0.5, 0.66)
        s.fill(d < 5.0, "hole", 0.5, 0.62)
        for k in range(6):
            a = k * 1.05 + f * TAU / 6
            r = 1.7 + (k % 3) * 1.1
            s.dot(cx + math.cos(a) * r, cy + math.sin(a) * r * 0.94, "silver", 0.55, 0.4)
        lit = np.clip(0.5 - 0.3 * (s.x - cx + s.y - cy) / 7, 0.1, 0.86)
        s.fill((d >= 4.6) & (d < 5.7), "net", lit, 0.24)
        return s

    return model


def raft(_seed, w=34, h=26):
    """A mussel raft (a Galician batea): beams crossed on floats, ropes below."""

    def model(_):
        s = Sheet(w, h)
        s.fill((s.x > 5) & (s.x < w - 2) & (s.y > 6) & (s.y < h - 2), "hole", 0.5, 0.56)
        for x in range(4, w - 4, 2):
            for y in range(4, h - 5):
                s.dot(x, y, "wood", 0.62 if x % 4 else 0.46, 0)
        for y in (4, 10, 16, h - 6):
            for x in range(3, w - 3):
                s.dot(x, y, "wood2", 0.72, 0)
                s.dot(x, y + 1, "wood2", 0.4, 0)
        for x in (7, 16, 25):
            for y in (6, 12):
                for i in range(3):
                    for j in range(3):
                        s.dot(x + i, y + j, "float2", 0.8 - 0.14 * (i + j), 0)
        return s

    return model


def oysters(seed, w=36, h=26):
    """Oyster tables: dark rows on the flats, half under water."""

    def model(_):
        s = Sheet(w, h)
        dice = random.Random(seed)
        patch(s, seed, w / 2, h / 2, w * 0.46, h * 0.46, "sand", 0.62, 0.35)
        for row in range(4):
            y = 4 + row * 5
            for x in range(4 + dice.randrange(2), w - 5):
                if x % 9 == 8:
                    continue
                s.dot(x, y + 3, "hole", 0.5, 0.6)
                for j in range(3):
                    s.dot(x, y + j, "shell2" if (x * 7 + j * 3 + row) % 5 else "shell", (0.7, 0.5, 0.3)[j], 0.22)
        return s

    return model


def longlines(seed, w=40, h=28):
    """Seaweed or mussels on long lines, float after float."""

    def model(f):
        s = Sheet(w, h)
        for row in range(5):
            y = 3 + row * 5
            for x in range(3, w - 3):
                bend = math.sin(x * 0.2 + row + f * 0.8) * 0.6
                s.dot(x, y + bend, "rope", 0.55, 0.16)
                s.dot(x, y + 1 + bend, "kelp" if (x + row) % 3 else "weed2", 0.45 + 0.1 * ((x * 5 + row) % 3), 0.3)
                if x % 3 == 0:
                    s.dot(x, y + 2 + bend, "kelp", 0.4, 0.42)
                if (x + row * 2) % 7 == 0:
                    s.dot(x, y + bend, "float2", 0.86, 0)
        return s

    return model


def charfia(_seed, w=40, h=40):
    """The fixed fisheries of the Kerkennah islands: two long hedges of palm
    fronds stuck in the shallows, that lead the fish to a chamber."""

    def model(_):
        s = Sheet(w, h)

        def hedge(x0, y0, x1, y1):
            long = int(max(abs(x1 - x0), abs(y1 - y0)))
            for k in range(long + 1):
                x, y = x0 + (x1 - x0) * k / long, y0 + (y1 - y0) * k / long
                s.dot(x + 1, y + 1, "hole", 0.5, 0.55)
                s.dot(x, y, "wood", 0.62 if k % 3 else 0.4, 0.08)
                if k % 2:
                    s.dot(x, y - 1, "leaf2", 0.62, 0.0)

        hedge(4, 36, 20, 15)
        hedge(36, 34, 22, 15)
        hedge(20, 15, 15, 9)
        hedge(22, 15, 28, 9)
        hedge(15, 9, 18, 4)
        hedge(28, 9, 25, 4)
        hedge(18, 4, 25, 4)
        for k in range(5):
            s.dot(18 + k * 1.6, 8 + (k * 2) % 3, "silver", 0.7, 0.35)
        return s

    return model


# --------------------------------------------------------- what the sea keeps


def hulk(long, wide, kind, seed, broken=True):
    """A ship on the bottom, seen from above: broken in two, rust, holes, and
    the reef that takes it back. `grown` pictures: 0 fresh, 1 old, 2 a reef."""

    def model(f):
        w, h = long + 16, wide + 18
        s = Sheet(w, h)
        dice = random.Random(seed)
        n = noise(seed)
        fine = noise(seed + 5)
        patch(s, seed, w / 2, h / 2, w * 0.47, h * 0.42, "sand", 0.7, 0.4)
        cut = 0.12 * long
        for half in (0, 1):
            tilt = (-0.09, 0.16)[half] if broken else 0.04
            gap = (0.0, 2.6)[half] if broken else 0.0
            cx, cy = w / 2 + gap * 0.5, h / 2 + (0, 2.2 if broken else 0)[half]
            u = (s.x - cx) * math.cos(tilt) + (s.y - cy) * math.sin(tilt)
            v = -(s.x - cx) * math.sin(tilt) + (s.y - cy) * math.cos(tilt)
            t = u / (long / 2)
            beam = wide / 2 * np.clip(1 - np.abs(t) ** (3.4 if kind != "sub" else 2.2), 0, None) ** 0.6
            if kind == "wood":
                beam = wide / 2 * np.clip(1 - np.abs(t) ** 2.4, 0, None) ** 0.7
            teeth = (n(s.y * 0.6, np.full_like(s.y, half * 9)) - 0.5) * 5
            side = (u - gap * half < cut + teeth - 1) if half == 0 else (u > cut + teeth + gap)
            if not broken:
                side = np.ones_like(u, bool) if half == 0 else np.zeros_like(u, bool)
            hull = (np.abs(v) <= beam) & side & (np.abs(t) < 1)
            cast(s, hull, 3)
            deck = hull & (np.abs(v) < beam - 1.1)
            skin = "wood2" if kind == "wood" else "hull"
            floor = "wood" if kind == "wood" else "steel"
            s.fill(hull, skin, np.clip(0.52 - 0.3 * v / wide, 0.1, 1), 0.46)
            if kind == "sub":
                s.fill(hull, skin, np.clip(0.58 - 0.8 * v / wide, 0.08, 1), 0.46)
                tower = hull & (np.abs(u - long * 0.06) < 4) & (np.abs(v) < 1.5)
                s.fill(tower, "steel", 0.72, 0.42)
            else:
                s.fill(deck, floor, np.clip(0.5 - 0.12 * v / wide + (fine(s.x * 0.5, s.y * 0.5) - 0.5) * 0.3, 0, 1), 0.5)
            if kind == "cargo":
                holds = deck & (np.abs(((t + 1) * 4.0) % 1 - 0.5) < 0.32) & (np.abs(v) < beam - 2.2) & (t > -0.62)
                s.fill(holds, "hole", 0.4, 0.62)
                house = deck & (t < -0.64) & (t > -0.86)
                s.fill(house, "pale", np.clip(0.62 - 0.3 * v / wide, 0, 1), 0.42)
            if kind == "war":
                for q, r in ((0.62, 1.7), (0.38, 1.9), (-0.52, 1.8)):
                    gun = np.hypot(u - q * long / 2, v) < r
                    s.fill(gun & hull, "steel", 0.76, 0.4)
                    barrel = (u > q * long / 2) & (u < q * long / 2 + (5 if q > 0 else 0)) & (np.abs(v) < 0.6)
                    s.fill(barrel & (s.mat > 0), "hull", 0.62, 0.4)
                tower = (np.abs(u) < long * 0.12) & (np.abs(v) < beam * 0.56)
                s.fill(tower & hull, "steel", np.clip(0.72 - 0.4 * v / wide, 0, 1), 0.38)
            if kind == "carrier":
                s.fill(deck, "steel", np.clip(0.46 + (fine(s.x * 0.5, s.y * 0.5) - 0.5) * 0.24, 0, 1), 0.48)
                s.fill(deck & (np.abs(v) < 0.6) & ((u.astype(int) % 5) > 1), "pale", 0.5, 0.5)
                s.fill(hull & (v > beam - 4) & (np.abs(u - long * 0.12) < 5), "steel", 0.8, 0.4)
            if kind == "wood":
                ribs = deck & ((u.astype(int) % 3) == 0)
                s.fill(deck, "hole", 0.4, 0.62)
                s.fill(ribs, "wood", 0.62, 0.5)
                s.fill(deck & (np.abs(v) < 0.7), "wood2", 0.5, 0.52)
            eaten = hull & (n(s.x * 0.34 + 8, s.y * 0.34) > (0.92, 0.76, 0.66)[f])
            s.fill(eaten, "hole", 0.36, 0.64)
            rusty = hull & ~eaten & (fine(s.x * 0.4 + 3, s.y * 0.4) > (0.74, 0.56, 0.44)[f])
            if kind != "wood":
                s.fill(rusty, "rust", np.clip(s.lit + 0.05, 0, 1), 0.48)
        # Plates and gear around the break.
        for k in range(12):
            x, y = w / 2 + cut + dice.gauss(0, 7), h / 2 + dice.gauss(0, h * 0.2)
            s.dot(x, y, "wood" if kind == "wood" else "rust", dice.uniform(0.3, 0.7), 0.55)
        if f:
            solid = np.argwhere(np.isin(s.mat, [M[k] for k in ("hull", "steel", "rust", "wood", "wood2", "pale")]))
            for k in range((0, 7, 17)[f]):
                y, x = solid[dice.randrange(len(solid))]
                r = dice.uniform(1.6, 2.8)
                c = ("coral1", "coral2", "coral3", "coral4", "weed2")[k % 5]
                dice.choice((bush, brain, staghorn))(s, x, y, r, c, seed + k, 0.4)
        return s

    return model


def columns(_seed, w=40, h=26):
    """The wreck of Mahdia: rows of marble columns from a Roman ship, and jars."""

    def model(_):
        s = Sheet(w, h)
        dice = random.Random(5)
        patch(s, 5, w / 2, h / 2, w * 0.45, h * 0.42, "sand", 0.64, 0.5)
        for k in range(9):
            x, y, a = 6 + (k % 3) * 9 + dice.uniform(-1, 1), 6 + (k // 3) * 6 + dice.uniform(-1, 1), dice.uniform(-0.22, 0.22)
            for i in range(8):
                for j in range(3):
                    px, py = x + i * math.cos(a) - j * math.sin(a), y + i * math.sin(a) + j
                    s.dot(px, py, "limestone", (0.86, 0.66, 0.42)[j] - (0.12 if i % 4 == 3 else 0), 0.4)
                s.dot(x + i * math.cos(a) + 1, y + i * math.sin(a) + 3, "hole", 0.5, 0.6)
        for k in range(8):
            x, y = dice.uniform(6, w - 6), dice.uniform(4, h - 4)
            for i, lit in enumerate((0.7, 0.6, 0.45)):
                s.dot(x + i, y, "rust", lit, 0.42)
            s.dot(x + 1, y - 1, "rust", 0.8, 0.42)
        return s

    return model


def slick(seed, w=60, h=44):
    """Oil on the water: each pixel carries its rank, the first to be reached
    and the last to go. The game spreads it, sets it alight and wears it off."""

    def model(_):
        s = Sheet(w, h)
        n, fine = noise(seed), noise(seed + 2)
        d = np.hypot((s.x - w / 2) / (w * 0.5), (s.y - h / 2) / (h * 0.46))
        torn = (n(s.x * 0.09, s.y * 0.14) - 0.5) * 0.9 + (fine(s.x * 0.4, s.y * 0.5) - 0.5) * 0.22
        # It begins in the middle, and never reaches the edge of the picture.
        r = d + torn * np.minimum(1, d * 1.8) + np.maximum(0, d - 0.72) * 2.6
        mask = r < 0.92
        s.fill(mask, "oil", np.clip(r / 0.92, 0, 1), 0.0)
        return s

    return model


def mudded(seed, w=60, h=48):
    """The cloud of silt a blast lifts from the bottom, ranked in the same way."""

    def model(_):
        s = Sheet(w, h)
        n, fine = noise(seed), noise(seed + 2)
        d = np.hypot((s.x - w / 2) / (w * 0.5), (s.y - h / 2) / (h * 0.48))
        torn = (n(s.x * 0.12, s.y * 0.12) - 0.5) * 0.7 + (fine(s.x * 0.9, s.y * 0.9) - 0.5) * 0.5
        r = d + torn * np.minimum(1, d * 1.8) + np.maximum(0, d - 0.72) * 2.6
        s.fill(r < 0.9, "silt", np.clip(r / 0.9, 0, 1), 0.25)
        return s

    return model


def drift(kind, seed=1):
    """Things that float after a ship went down, or that a river brought."""

    def model(f):
        s = Sheet(15, 9)
        up = (f % 2) * 0.6
        if kind == "log":
            for i in range(11):
                s.dot(2 + i, 4 + up * (i > 5) + (i // 6), "wood", 0.74, 0)
                s.dot(2 + i, 5 + up * (i > 5) + (i // 6), "wood2", 0.42, 0.08)
            s.dot(6, 3, "wood", 0.6, 0)
            s.dot(7, 2, "wood", 0.7, 0)
        elif kind == "planks":
            for a, (x, y) in enumerate(((3, 3), (7, 5), (6, 2), (10, 4))):
                for i in range(4):
                    s.dot(x + i, y + up + (i // 2 if a % 2 else 0), "wood", 0.6 + 0.1 * (a % 3), 0.02)
        elif kind == "crate":
            for i in range(4):
                for j in range(4):
                    s.dot(5 + i, 2 + j + up, "wood" if (i + j) % 3 else "wood2", 0.8 - 0.1 * (i + j) * 0.7, 0)
        else:
            for i in range(5):
                for j in range(3):
                    s.dot(4 + i, 3 + j + up, "steel" if i % 3 else "rust", (0.86, 0.6, 0.34)[j], 0)
        for i in ((3, 4, 9), (5, 8, 9))[f % 2]:
            s.dot(i, 7, "foam", 0.5, 0.3)
        return s

    return model


# name, model, pictures of its movement, a second.
BEDS = [
    *(
        (f"reef-{growth}{k}", reef(100 + 100 * g + k * 7, growth, *shape), 1, 0)
        for g, growth in enumerate(GROWTH)
        for k, shape in enumerate(SHAPES)
    ),
    *((f"reef-small{k}", reef(600 + k * 7, "mixed", "heap", 30, 25), 1, 0) for k in range(3)),
    *((f"atoll{k}", atoll(650 + k * 7, *size), 1, 0) for k, size in enumerate(((94, 72), (66, 88), (112, 62), (72, 58)))),
    *((f"bommie{k}", bommie(700 + k * 5), 1, 0) for k in range(3)),
    *((f"meadow{k}", meadow(800 + k * 3, *size), 4, 2) for k, size in enumerate(((40, 32), (46, 30), (36, 34), (26, 22)))),
    *((f"kelp{k}", kelp(900 + k * 3, *size), 4, 2) for k, size in enumerate(((38, 34), (42, 30), (28, 24), (26, 22)))),
    *((f"gulfweed{k}", gulfweed(950 + k * 3), 2, 1) for k in range(3)),
    *((f"lily{k}", lilies(1000 + k * 3), 2, 1) for k in range(3)),
    *((f"lilybit{k}", lilies(1010 + k * 3, 15, 11, 5, 1), 2, 1) for k in range(3)),
    *((f"lilytiny{k}", lilies(1016 + k * 3, 10, 7, 2 + k, k % 2), 2, 1) for k in range(3)),
    ("giantlily", lilies(1020, 40, 28, 12, 2, True), 1, 0),
    ("lotus", lotus(1030), 2, 1),
    *((f"hyacinth{k}", hyacinth(1040 + k * 3), 1, 0) for k in range(2)),
    *((f"skerry{k}", skerry(1100 + k * 3, count=6 + k * 2), 4, 3) for k in range(3)),
    *((f"rapids{k}", rapids(1150 + k * 9), 4, 6) for k in range(2)),
    *((f"stick{k}", stick(1180 + k), 2, 1) for k in range(2)),
    ("breathinghole", breathing_hole(1160), 1, 0),
    ("pot1", pot("float1"), 4, 2),
    ("pot2", pot("float2"), 4, 2),
    ("net", net(1200), 4, 2),
    ("cage", cage(1210), 6, 3),
    ("raft", raft(1220), 1, 0),
    ("oysters", oysters(1230), 1, 0),
    ("longlines", longlines(1240), 2, 1),
    ("charfia", charfia(1250), 1, 0),
    ("columns", columns(1260), 1, 0),
    ("wreck-trade", hulk(38, 11, "cargo", 1300), 3, 0),
    ("wreck-war", hulk(46, 11, "war", 1310), 3, 0),
    ("wreck-sub", hulk(34, 7, "sub", 1320), 3, 0),
    ("wreck-carrier", hulk(62, 16, "carrier", 1330), 3, 0),
    ("wreck-boat", hulk(24, 9, "wood", 1340), 3, 0),
    ("slick", slick(1400), 1, 0),
    ("mud", mudded(1410), 1, 0),
    ("log", drift("log"), 2, 1),
    ("planks", drift("planks"), 2, 1),
    ("crate", drift("crate"), 2, 1),
    ("barrel", drift("barrel"), 2, 1),
]
