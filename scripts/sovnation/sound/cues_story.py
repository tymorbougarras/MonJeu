"""The game that tells its own story: battles that get a name, ships that
become famous, the newspaper of the end. Its film has its own piece (music.py).
Their times are drafts until they are drawn."""

from cues_orders import drum
from cues_state import score
from dsp import *
from orch import *
from parts import *
from registry import cue

S = "state"


@cue("battle-named", -20.5, S)
def battle_named(rng, i):
    """A battle enters the history books: a roll of the field drum, then the
    first two notes of the motif on low horns. Grave, over in three seconds."""
    d = 3.2
    roll = [(drum(rng, 150 + rng.uniform(-3, 3), 0.9), 0.052 * k, 0.2 + 0.022 * k) for k in range(9)]
    side = mix(d, *roll, (drum(rng, 112, 0.7), 0.5, 0.85), (drum(rng, 104, 0.5), 1.0, 0.6))
    t = play(TIMPANI, [(0.5, "D2", 1.2, 0.75), (1.0, "A2", 1.8, 0.6)], d)
    h = play(HORN, [(0.5, "D4", 0.52, 0.66), (0.5, "D3", 0.52, 0.62), (1.0, "A4", 1.5, 0.72), (1.0, "D3", 1.5, 0.64)], d, expr=[(0, 0.8), (1.05, 1), (1.7, 0.75), (2.5, 0.1)])
    b = play(TROMBONE, [(0.5, "D3", 0.5, 0.55), (1.0, "A2", 1.5, 0.6)], d, expr=[(0, 0.7), (1.1, 0.95), (2.5, 0.1)])
    return score(3.0, (side, 0.5), (t, 0.4), (h, 0.8), (b, 0.4))


@cue("battle-remembered", -23, S)
def battle_remembered(rng, i):
    """The guns are silent and a stone is left there: the stone set down, one
    far horn that comes back to where it started, a little wind."""
    d = 3.8
    stone = bal(0.7, (thump(118, 0.4, rng, 0.8, 0.24), 0, 0.8), (norm(crackle(0.4, rng, 70, 500, 2600, ([0, 0.04, 0.4], [1, 0.5, 0.02]), (0.005, 0.03))), 0, 0.22), (wood(166, rng, 0.3, 0.2, 0.1), 0, 0.3))
    h = lp(play(HORN, [(0.45, "A4", 0.75, 0.5), (1.2, "D4", 1.7, 0.5)], d, expr=[(0, 0.5), (0.8, 0.85), (1.3, 0.9), (2.9, 0.05)]), 1700, 1)
    s = play(SLOW_STRINGS, [(0.7, n, 2.2, 0.42) for n in ("D3", "A3", "F4")], d, expr=[(0, 0.1), (1.6, 0.7), (3.3, 0.0)])
    air = norm(bp(pink(d, rng), 260, 1100)) * env([(0, 0), (0.8, 1), (2.6, 0.7), (d, 0)], d)
    return score(3.6, (stone, 0.7), (h, 0.7), (s, 0.4), (wide(air, rng, 0.6), 0.1), wet=0.26)


def ship_bell(rng, hz=587.33, d=1.6):
    return norm(brass(hz, rng, d, 1.1, 0.4))


@cue("ship-named", -21, S)
def ship_named(rng, i):
    """A crew that has won too often gets its name in the papers: the ship's
    bell struck twice, the wash along the hull, D A on horns."""
    d = 3.2
    bell = mix(d, (ship_bell(rng), 0, 0.62), (ship_bell(rng), 0.21, 0.72))
    h = play(HORN, [(0.55, "D4", 0.34, 0.62), (0.9, "A4", 1.5, 0.7), (0.9, "F4", 1.5, 0.6)], d, expr=[(0, 0.8), (1.0, 1), (2.4, 0.1)])
    s = play(STRINGS, [(0.9, n, 1.6, 0.5) for n in ("D3", "A3", "D4")], d, expr=[(0, 0.2), (1.3, 0.85), (2.6, 0.0)])
    sea = wide(splash(rng, 2.0, 0.4), rng, 0.6)
    return score(3.0, (bell, 0.5), (h, 0.7), (s, 0.4), (sea, 0.14))


@cue("ship-mark", -27, S, mono=True)
def ship_mark(rng, i):
    """One more victory painted on the hull: two strokes of a brush, a tap."""
    stroke = lambda dd, hz: norm(bp(white(dd, rng), hz, hz * 3.2) * env([(0, 0), (dd * 0.3, 1), (dd, 0)], dd))
    return bal(0.62, (stroke(0.13, 900), 0, 0.34), (stroke(0.16, 760), 0.17, 0.38), (metal(520, rng, 0.25, 0.09, 0.3), 0.4, 0.5), (thump(170, 0.12, rng), 0.4, 0.4))


@cue("ship-famous-lost", -20, S)
def ship_famous_lost(rng, i):
    """The famous ship goes down: its bell once, slower, and the horns take
    the two notes back."""
    d = 4.4
    bell = mix(d, (ship_bell(rng, 440, 2.6), 0, 0.75), (ship_bell(rng, 440, 2.2), 1.15, 0.36))
    h = play(HORN, [(0.35, "A4", 0.7, 0.6), (1.1, "D4", 1.9, 0.62), (1.1, "F3", 1.9, 0.55)], d, expr=[(0, 0.7), (1.2, 0.95), (3.1, 0.05)])
    s = play(SLOW_STRINGS, [(0.9, n, 2.6, 0.5) for n in ("D2", "D3", "A3")], d, expr=[(0, 0.1), (1.8, 0.8), (3.8, 0.0)])
    under = norm(lp(bubbles(d, rng, 9, 180, 620), 900)) * env([(0, 0.1), (1.0, 1), (d, 0)], d)
    return score(4.2, (bell, 0.5), (h, 0.7), (s, 0.5), (wide(under, rng, 0.5), 0.12), wet=0.26)


@cue("front-page", -21, S)
def front_page(rng, i):
    """The press turns four times, the sheet comes out, lands on the desk and
    is smoothed flat."""
    d, turn = 2.5, 0.2
    layers = []
    for k in range(4):
        at_, v = k * turn, 0.5 + 0.12 * k
        layers += [(clank(rng, 230, 0.2, 0.07, 0.5), at_, 0.34 * v, -0.15), (thump(185, 0.1, rng, 0.8), at_ + 0.005, 0.28 * v), (paper(0.12, rng, 1400, 5000, 26), at_ + 0.09, 0.3 * v, 0.2)]
    out = paper(0.45, rng, 1100, 5600, 60, env([(0, 0.1), (0.31, 1), (0.45, 0.3)], 0.45))
    land = bal(0.5, (thump(165, 0.2, rng, 0.8, 0.16), 0, 0.5), (paper(0.2, rng, 900, 4200, 40), 0, 0.5), (wood(190, rng, 0.2, 0.2, 0.08), 0, 0.35))
    flat = paper(0.5, rng, 1200, 5000, 34, env([(0, 0.2), (0.2, 1), (0.5, 0)], 0.5))
    x = bal(d, *layers, (out, 4 * turn, 0.4), (land, 4 * turn + 0.42, 0.95), (flat, 4 * turn + 0.7, 0.26, 0.15))
    return fades(reverb(wide(x, rng, 0.3), "study", 0.14), 0.0005, 0.2)
