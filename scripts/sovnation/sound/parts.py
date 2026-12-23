"""Pieces several sounds share: a blast, water, a ship's horn, an engine…"""

import os
import re

import numpy as np

from dsp import *


def drawn(file):
    """The times the effects draw to, by name, from their own file: a number,
    or a few of them."""
    path = os.path.join(os.path.dirname(__file__), "../../../src/client/render/gl/effects", file)
    out = {}
    for k, v in re.findall(r"^export const (\w+) = (\[[\d., ]+\]|[\d.]+)(?: as const)?;", open(path).read(), re.M):
        out[k] = tuple(float(x) for x in v[1:-1].split(",")) if v[0] == "[" else float(v)
    return out


# An EMP missile, seconds after its blow: the flash, the last light out; and,
# once it is over, the lights back.
EMP_SPARK, EMP_DARK, EMP_RELIGHT = (drawn("empTimes.ts")[k] for k in ("EMP_SPARK", "EMP_DARK", "EMP_RELIGHT"))


def piece(rng, hz=210, weight=1.0):
    """A wooden piece set down on the map table: how everything built starts."""
    d = 0.3
    return mix(
        d,
        (wood(hz, rng, d, 0.35, 0.11), 0, 0.8),
        (wood(hz * 2.3, rng, d, 0.4, 0.06), 0.001, 0.3),
        (thump(105, 0.16, rng, 0.75, 0.11), 0, 0.42 * weight),
        (lp(click(0.03, 300, 2600, rng), 2600), 0, 0.4),
        (paper(0.12, rng, 1800, 5200, 60) * perc(0.12, 0.004, 0.11), 0.004, 0.03),
    )


def blast(rng, dur, size=0.5, crack=0.4, sub=52, dark=230, debris=1.0, body=None):
    """An explosion: the push, the roar that darkens, the ground, the bits.
    Most of it lives between 120 and 900 Hz, where a laptop still speaks."""
    t = T(dur)
    fall = body or (0.35 + 1.5 * size)
    top = 5200 - 2200 * size
    n = rms1(pink(dur, rng))
    shake = 0.7 + 0.6 * wander(dur, 11, rng)
    hz = dark + (top - dark) * np.exp(-t / (0.12 + 0.30 * size))
    roar = hp(sweep(n, hz, 0.6), 90, 1) * perc(dur, 0.004 + 0.008 * size, fall * 1.9) * shake
    chest = bp(rms1(pink(dur, rng)), 110, 420) * perc(dur, 0.01, fall * 2.3) * (0.7 + 0.6 * wander(dur, 7, rng))
    low = sine(sub * (0.55 + 0.45 * np.exp(-t * 5.5)), dur) * perc(dur, 0.006, fall * 1.3)
    low = hp(drive(low * 2.2, 1.6), 30)
    snap = hp(white(dur, rng), 1200) * perc(dur, 0.001, 0.05)
    grit = crackle(dur, rng, 55 * debris, 350, 3800, ([0, 0.1, dur * 0.8], [0, 1, 0.03]))
    grit = grit * env([(0, 1), (dur, 0)], dur, 2)
    return mix(dur, (norm(roar), 0, 0.95), (norm(chest), 0, 0.6), (low, 0, 0.42), (norm(snap), 0, crack * 0.4), (grit, 0.02, 0.24))


def rumble(rng, dur, hz=140, shape=None, rate=5):
    x = 0.55 * hp(lp(rms1(brown(dur, rng)), hz), 45) + 0.8 * bp(rms1(pink(dur, rng)), hz * 0.8, hz * 4)
    x = norm(x) * (0.55 + 0.45 * wander(dur, rate, rng))
    return x * (shape if shape is not None else 1)


def whoosh(rng, dur, lo=300, hi=2400, peak=0.5, q=0.9):
    """Something passing by: the air opens, then closes."""
    x = pink(dur, rng)
    p = dur * peak
    hz = ramp([(0, lo), (p, hi), (dur, lo * 1.2)], dur, True)
    y = sweep(x, hz, q, "bp")
    return norm(y) * env([(0, 0), (p, 1), (dur, 0)], dur, 2.2) ** 1.3


def splash(rng, dur=1.0, size=0.5):
    t = T(dur)
    hz = 700 + 2600 * np.exp(-t / (0.12 + 0.2 * size))
    body = sweep(white(dur, rng), hz, 0.6) * perc(dur, 0.012, dur * 0.95)
    body *= 0.6 + 0.6 * wander(dur, 24, rng)
    drops = crackle(dur, rng, 60, 900, 4200, ([0, 0.12, dur], [0, 1, 0.05]), (0.003, 0.014))
    b = bubbles(dur, rng, 26, 260, 1100) * env([(0, 0.2), (0.15, 1), (dur, 0)], dur)
    low = thump(80 + 60 * (1 - size), min(dur, 0.35), rng, 0.6, 0.25)
    return mix(dur, (norm(body), 0, 0.6), (drops, 0.03, 0.18), (b, 0.05, 0.22), (low, 0, 0.55 * size))


def lapping(rng, dur, per_s=0.8, hi=1300):
    """Small water against wood or stone."""
    x = bp(pink(dur, rng), 220, hi)
    g = np.zeros(n_of(dur))
    for _ in range(max(1, int(per_s * dur))):
        i = int(rng.random() * len(g) * 0.85)
        k = min(n_of(rng.uniform(0.25, 0.7)), len(g) - i)
        g[i : i + k] += np.hanning(k) ** 1.5 * rng.uniform(0.4, 1)
    return norm(x * (0.08 + g)) * 0.7 + bubbles(dur, rng, 7, 300, 900) * 0.12


def ship_horn(rng, hz, dur, breath=0.05):
    """A real ship's horn is a chord of reeds, a little out of tune."""
    out = np.zeros(n_of(dur))
    swell = env([(0, 0), (0.12, 0.85), (0.3, 1), (dur - 0.28, 0.95), (dur, 0)], dur, 1.5)
    for r, a in ((1, 1), (1.4983, 0.45)):
        f = hz * r * (1 + 0.004 * np.exp(-T(dur) * 9)) * (1 + 0.0012 * np.sin(2 * np.pi * 5.1 * T(dur)))
        out += a * harmonics(f, [1, 0.8, 0.62, 0.42, 0.3, 0.2, 0.13, 0.08], dur, 0.0012, rng)
    out = lp(out, 1500, 1)
    air = bp(white(dur, rng), 300, 1800)
    return norm(out + breath * rms1(air) * np.std(out)) * swell


def jet(rng, dur, near=0.45, hz=900, low=1.0):
    """A plane passing: a broad hiss over a low roar, its pitch falling."""
    t = T(dur)
    p = near * dur
    d = np.sqrt(1 + ((t - p) / (0.22 * dur)) ** 2)
    dop = 1 + 0.16 * -np.tanh((t - p) / (0.13 * dur))
    n = pink(dur, rng)
    air = sweep(n, hz * dop * (0.5 + 0.9 / d), 0.7)
    whine = sweep(white(dur, rng), 2100 * dop, 9, "bp") * 0.1
    roar = lp(rms1(brown(dur, rng)), 210) * 0.5 * low
    x = (rms1(air) + whine + roar) / d**1.6
    pan = np.clip((t - p) / (0.4 * dur), -1, 1) * 0.55
    a = (pan + 1) * np.pi / 4
    y = np.stack([x * np.cos(a), x * np.sin(a)], 1)
    return fades(norm(y), 0.05, 0.25)


def propeller(rng, dur, hz=46, speed=None):
    """Blades: a pulse train heard through the cowling."""
    f = np.broadcast_to(np.asarray(hz if speed is None else speed, float), (n_of(dur),))
    ph = 2 * np.pi * np.cumsum(f) / SR
    puff = np.maximum(0, np.sin(ph)) ** 5 + 0.5 * np.maximum(0, np.sin(ph * 0.5)) ** 9
    x = puff * (1 + 0.5 * lp(white(dur, rng), 900))
    x = bp(x, 45, 900) + 0.12 * bp(white(dur, rng), 600, 2600) * puff
    return norm(x)


def servo(rng, dur, a=180, b=320):
    f = ramp([(0, a), (dur * 0.25, b), (dur * 0.8, b), (dur, a * 0.8)], dur, True)
    x = harmonics(f, [1, 0.5, 0.6, 0.2, 0.3, 0.1], dur) + 0.3 * bp(white(dur, rng), 900, 2600)
    return norm(lp(x, 1700)) * env([(0, 0), (0.05, 1), (dur - 0.07, 0.9), (dur, 0)], dur, 1)


def clank(rng, hz=260, dur=0.6, t60=0.35, weight=0.6):
    """Heavy metal closing on metal."""
    return mix(
        dur,
        (norm(lp(metal(hz, rng, dur, t60, 0.5), 3200)), 0, 0.6),
        (thump(88, 0.22, rng, 0.6, 0.17), 0, weight),
        (click(0.02, 700, 3200, rng), 0, 0.3),
    )


def hammer(rng, hz=760, soft=0.5):
    return mix(0.3, (norm(lp(metal(hz, rng, 0.3, 0.14, 0.45), 4200)), 0, 0.5),
               (wood(300, rng, 0.2, 0.3, 0.05), 0, 0.5 + 0.3 * soft))


def steam(rng, dur, lo=1500, hi=5200):
    return norm(bp(white(dur, rng), lo, hi)) * env([(0, 0), (0.04, 1), (dur, 0)], dur, 2.5)


def rustle(rng, dur, lo=1500, hi=6000, rate=7):
    """Leaves, wheat, cloth."""
    x = bp(pink(dur, rng), lo, hi) * wander(dur, rate, rng) ** 1.6
    return norm(x) * env([(0, 0), (dur * 0.3, 1), (dur, 0)], dur, 1.4)


def flag(rng, dur=0.7, beats=4):
    """Cloth snapping in the wind."""
    out = np.zeros(n_of(dur))
    for i in range(beats):
        k = 0.13
        a = bp(white(k, rng), 260, 1900) * perc(k, 0.012, 0.12)
        at = i * dur / (beats + 0.6) + rng.uniform(0, 0.025)
        j = int(at * SR)
        m = min(len(a), len(out) - j)
        out[j : j + m] += a[:m] * (1 - 0.6 * i / beats)
    return norm(out)


def boot(rng, hard=0.5):
    """One boot on dry ground."""
    d = 0.16
    heel = lp(white(d, rng), 210 * rng.uniform(0.85, 1.25)) * perc(d, 0.003, 0.085)
    grit = bp(white(d, rng), 900 * rng.uniform(0.8, 1.3), 3600) * perc(d, 0.004, 0.06)
    toe = np.zeros(n_of(d))
    j = n_of(0.045)
    toe[j:] = (bp(white(d, rng), 700, 2600) * perc(d, 0.006, 0.05))[: len(toe) - j]
    return norm(heel) * 0.8 + norm(grit) * 0.16 * hard + norm(toe) * 0.07


def step(rng, boots, ragged=0.035, dur=0.34):
    """Many boots coming down almost together."""
    out = np.zeros((n_of(dur), 2))
    for i in range(boots):
        b = st(boot(rng) * rng.uniform(0.5, 1), rng.uniform(-0.75, 0.75))
        j = int(abs(rng.normal(0, ragged)) * SR) if i else 0
        j = min(j, len(out) - 2)
        m = min(len(b), len(out) - j)
        out[j : j + m] += b[:m]
    return out / np.sqrt(boots)


def shot(rng, big=0.0):
    """A shot heard from far above: dull, no snap."""
    d = 0.12 + 0.5 * big
    x = lp(white(d, rng), 1500 - 1100 * big) * perc(d, 0.002, 0.07 + 0.4 * big)
    return norm(x) * 0.7 + (thump(70, d, rng, 0.6, d) * big if big > 0 else 0)


def gull(rng, hz=1500):
    d = 0.34
    f = ramp([(0, hz * 0.8), (0.06, hz * 1.12), (0.2, hz), (d, hz * 0.72)], d, True)
    x = harmonics(f, [1, 0.5, 0.25, 0.1], d) * env([(0, 0), (0.05, 1), (0.2, 0.7), (d, 0)], d, 1.2)
    return lp(x * (1 + 0.25 * np.sin(2 * np.pi * 34 * T(d))), 3800)


def bird(rng, hz=3100):
    d = 0.16
    f = hz * (1 + 0.14 * np.sin(2 * np.pi * rng.uniform(9, 17) * T(d) + rng.random() * 6))
    return sine(f, d) * np.hanning(n_of(d)) ** 1.4


def coin(rng, hz=2350, dur=0.32):
    """A coin on wood: small, warm, never a cash register."""
    return mix(dur, (brass(hz, rng, dur, 0.2, 0.35), 0, 0.5), (wood(420, rng, 0.12, 0.3, 0.05), 0, 0.35))


def purse(rng, n=4, spread=0.16, low=1.0):
    """Coins that fall on their neighbours: small discs, no two alike, on the
    leather they are poured from. Nothing in it holds a note."""
    d = spread + 0.35
    out = [(lp(wood(330 * low, rng, 0.12, 0.2, 0.05), 1500), 0, 0.4), (rustle(rng, 0.12, 700, 2600, 20), 0, 0.14)]
    for k in range(n):
        hz = rng.uniform(1500, 2500) * low
        disc = modal([hz, hz * 1.71, hz * 2.63, hz * 3.9], [0.075, 0.06, 0.045, 0.03], [1, 0.75, 0.5, 0.25], 0.2, rng)
        out.append((norm(disc), spread * (k + rng.uniform(0, 0.5)) / n, rng.uniform(0.3, 0.6) * (1 - 0.4 * k / n)))
    return mix(d, *out)


def creak(rng, dur=0.5, hz=240, up=1.25):
    """Rope, plank or hull under load."""
    rate = ramp([(0, 26), (dur * 0.6, 52), (dur, 30)], dur) * (0.85 + 0.3 * wander(dur, 6, rng))
    ph = np.cumsum(rate) / SR
    tick = np.diff(np.floor(ph), prepend=0) * (0.5 + 0.5 * wander(dur, 20, rng))
    x = np.zeros(n_of(dur))
    f = ramp([(0, hz), (dur, hz * up)], dur, True)
    for r, g in ((1, 1), (2.3, 0.5), (3.9, 0.25)):
        x += g * sweep(tick, f * r, 12, "bp")
    return norm(x) * env([(0, 0), (dur * 0.2, 1), (dur, 0)], dur, 1)
