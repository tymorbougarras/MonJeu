"""The map leaves the table: it curls into a desk globe, brass and paper, and
unrolls again when the player dives onto a country. Both follow the drawing
(render/gl/globe/GlobeMotion.ts), beat for beat."""

from dsp import *
from orch import *
from parts import *
from registry import cue

F = "globe"

_ms = drawn("../globe/GlobeMotion.ts")
RISE, DIVE = _ms["ENTER_MS"] / 1000, _ms["LEAVE_MS"] / 1000
# GlobeMotion.entering(): the two edges meet; the ball swings round to the
# player's country and comes to rest.
WELD = 0.62 * RISE
SWING = (0.55 * RISE, RISE)
# GlobeMotion.leaving(): the ball turns to the place, the clouds go by, the
# flat map shows again.
AIM = 0.5 * DIVE
CLOUDS = (0.2 * DIVE, 0.75 * DIVE)
FLAT = (0.67 * DIVE, 0.8 * DIVE)


def tick(rng, hz=2350, weight=0.3):
    """One tooth of the brass ring the globe turns in."""
    d = 0.09
    return mix(
        d,
        (brass(hz * rng.uniform(0.985, 1.015), rng, d, 0.06, 0.35), 0, 0.4),
        (wood(610, rng, d, 0.3, 0.03), 0, 0.5),
        (thump(170, 0.06, rng), 0, weight),
    )


def ratchet(rng, dur, times):
    out = np.zeros(n_of(dur))
    for k, t in enumerate(times):
        x = tick(rng, 2350 if k % 2 else 2140)
        i = n_of(t)
        m = min(len(x), len(out) - i)
        if m > 0:
            out[i : i + m] += x[:m] * rng.uniform(0.75, 1)
    return out


def sheet(rng, dur, a, b, up=True):
    """A great sheet of paper that bends, from one hand to the other."""
    t = T(dur)
    x = np.clip((t - a) / (b - a), 0, 1)
    body = np.sin(np.pi * x) ** 0.8
    hz = 420 * (4.2 ** (x if up else 1 - x))
    air = sweep(pink(dur, rng), hz, 0.8) * body
    creases = lp(paper(dur, rng, 900, 4200, 46), 4600) * body
    y = rms1(air) * 0.75 + rms1(creases) * 0.4
    pan = (np.clip(x * 2 - 1, -1, 1) if up else np.clip(1 - x * 2, -1, 1)) * 0.5
    g = (pan + 1) * np.pi / 4
    return np.stack([y * np.cos(g), y * np.sin(g)], 1)


@cue("rise", -25, F)
def rise(rng, i):
    d = RISE + 1.3
    # Fast, then settles: GlobeMotion's settle().
    turns = [SWING[0] + (SWING[1] - SWING[0]) * (1 - (1 - k / 13) ** (1 / 2.4)) for k in range(13)]
    weld = mix(1.6, (glass(587.33, rng, 1.6, 1.4, 0.35, 0.004), 0, 0.5), (glass(880, rng, 1.6, 1.1, 0.3, 0.004), 0.03, 0.3), (brass(293.66, rng, 1.4, 1.2, 0.25), 0, 0.5), (thump(120, 0.25, rng), 0, 0.5))
    air = play(STRINGS, [(0, "D4", 1.9, 0.4), (0, "A4", 1.9, 0.38), (0.3, "D5", 1.6, 0.32)], 2.2, expr=[(0, 0.1), (0.7, 0.75), (1.3, 0.5), (2.1, 0.0)])
    return reverb(
        bal(d, (sheet(rng, d, 0.05, WELD + 0.05), 0, 0.72), (weld, WELD, 1.0), (ratchet(rng, d, turns), 0, 0.42), (air, WELD, 0.42)),
        "study", 0.16)


@cue("dive", -25, F)
def dive(rng, i):
    d = DIVE + 0.7
    t = T(d)
    turns = [AIM * 0.8 * (k / 9) ** 1.25 for k in range(9)]
    mid = 0.5 * (CLOUDS[0] + CLOUDS[1])
    half = 0.5 * (CLOUDS[1] - CLOUDS[0])
    g = np.exp(-(((t - mid) / (half * 0.62)) ** 2))
    hz = 2100 * (0.16 ** np.clip((t - CLOUDS[0]) / (2.4 * half), 0, 1))
    wind = np.stack([sweep(pink(d, rng), hz, 1.0) * g, sweep(pink(d, rng), hz * 1.07, 1.0) * g], 1)
    lands = mix(0.5, (paper(0.24, rng, 900, 4200, 70) * np.hanning(n_of(0.24)), 0, 0.5), (piece(rng, 196, 0.8), 0.13, 0.7))
    return reverb(
        bal(d, (ratchet(rng, d, turns), 0, 0.45), (wind, 0, 1.0), (sheet(rng, d, CLOUDS[1] - 0.25, FLAT[1], False), 0, 0.4), (lands, FLAT[1] - 0.13, 0.8)),
        "study", 0.14)


@cue("notch", -38, F, variants=3, mono=True, kbps=48)
def notch(rng, i):
    """The hand turns it: a tooth goes by."""
    return tick(rng, (2140, 2350, 2240)[i], 0.2)
