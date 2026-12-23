"""A military bridge: pontoons, planks and rope over a strip of water. It is
always wood over water, so it is never taken for a building on firm ground."""

from dsp import *
from field import place as spot
from parts import *
from registry import cue

F = "bridge"
T_ = drawn("bridgeTimes.ts")  # seconds: what is drawn leads
PLANKS, EVERY = int(T_["PLANKS"]), T_["PLANK_EVERY"]  # one plank after another, from our bank to theirs
FALL, DOWN, RISE = T_["BARRIERS_FALL"], T_["BARRIER"], T_["BARRIERS_RISE"]
UNPLANK, DRAWN = T_["UNPLANK_EVERY"], T_["DRAWN_BACK"]  # its owner takes it back
SNAP, FALLS, SPLASH = T_["SNAPS"], T_["SAGS"], T_["SINKS"]  # a bomb: the back breaks, it sags, it goes in


def plank(rng, hz=250, w=1.0):
    """A plank laid on a pontoon: hollow, with the water under it."""
    d = 0.3
    return bal(d, (wood(hz, rng, d, 0.35, 0.09), 0, 0.8), (wood(hz * 1.62, rng, d, 0.3, 0.05), 0.002, 0.3),
               (thump(130, 0.18, rng, 0.8, 0.12), 0, 0.5 * w), (lapping(rng, d, 5, 900), 0.03, 0.14))


def chain(rng, d=0.5, rate=26):
    links = crackle(d, rng, rate, 900, 3600, ([0, d * 0.4, d], [0.5, 1, 0.1]), (0.006, 0.03))
    return norm(lp(links + 0.5 * metal(640, rng, d, 0.1, 0.4) * env([(0, 1), (d, 0)], d), 4000))


@cue("laid", -24, F)
def laid(rng, i):
    """The order: the first pontoon slides in and is moored."""
    x = bal(1.6, (piece(rng, 185), 0, 0.42), (lapping(rng, 1.4, 1.8), 0.08, 0.4), (creak(rng, 0.45, 230), 0.22, 0.2, -0.2),
            (chain(rng, 0.42), 0.5, 0.13, 0.25), (plank(rng, 235), 0.85, 0.36, 0.1))
    return fades(reverb(wide(x, rng, 0.35), "study", 0.14), 0.0005, 0.15)


@cue("open", -23, F)
def opened(rng, i):
    """The deck goes across plank after plank, the last one closes it, and two
    horns say that the way is free."""
    end = (PLANKS - 1) * EVERY
    notes = [235, 247, 262, 247, 277, 262, 294]
    deck = [(plank(rng, notes[k % 7]), k * EVERY, 0.4 + 0.03 * k, -0.6 + 1.2 * k / (PLANKS - 1)) for k in range(PLANKS)]
    horn = lambda h, d: lp(harmonics(h, [1, 0.7, 0.45, 0.28, 0.16, 0.08], d, 0.001, rng), 1500) * env([(0, 0), (0.05, 1), (d * 0.6, 0.7), (d, 0)], d, 1.6)
    x = bal(end + 1.5, *deck, (lapping(rng, end + 1.2, 1.4), 0, 0.2), (clank(rng, 300, 0.4, 0.2, 0.4), end + 0.03, 0.24, 0.5),
            (norm(horn(293.66, 0.32)), end + 0.2, 0.2), (norm(horn(440, 0.85)), end + 0.42, 0.24))
    return fades(reverb(wide(x, rng, 0.3), "field", 0.12), 0.0005, 0.2)


@cue("crossed", -29, F, loop=True, kbps=80, window=0.4)
def crossed(rng, i):
    """An army on it, for as long as it passes: boots on hollow wood, a cart
    now and then, ropes at work, water underneath."""
    d, beat = 9.6, 0.4
    layers = []
    for k in range(int(d / beat)):
        s = lp(step(rng, 9, 0.06), 1500)
        layers.append((s, k * beat, 0.24))
        for p in rng.uniform(-0.6, 0.6, 2):
            layers.append((lp(plank(rng, rng.choice([131, 139, 147, 156]), 0.5), 1300), k * beat + abs(rng.normal(0, 0.04)), 0.26, p))
    for at, p in ((1.1, -0.4), (4.3, 0.35), (7.6, -0.1)):
        layers.append((creak(rng, 0.7, 190), at, 0.13, p))
    layers.append((lp(spot("stream", d + 0.6, 6), 1800), 0, 0.12))
    x = bal(d + 0.6, *layers)
    return loop(hp(x, 95, 1), 0.6)


def barrier(rng, hz):
    """A striped bar comes down on its post."""
    return bal(0.6, (wood(hz, rng, 0.3, 0.4, 0.1), 0, 0.8), (chain(rng, 0.35, 34), 0.05, 0.3), (thump(150, 0.18, rng), 0, 0.4))


@cue("shut", -23.5, F)
def shut(rng, i):
    """An EMP: the lamps go, the barriers fall at both ends, nobody passes."""
    s = 0.02
    lamp = crackle(0.35, rng, 110, 900, 4000, ([0, 0.1, 0.35], [1, 0.4, 0.02]), (0.003, 0.012))
    x = bal(EMP_DARK + 0.7, (norm(lamp), s, 0.3), (barrier(rng, 330), FALL[0] + DOWN, 0.5, -0.5), (barrier(rng, 294), FALL[1] + DOWN, 0.52, 0.5),
            (creak(rng, 0.7, 210, 0.8), 0.95, 0.16), (lapping(rng, 1.5, 1.2), 0.65, 0.2), (glass(293.66, rng, 0.7, 0.5, 0.1), EMP_DARK, 0.16))
    return reverb(wide(x, rng, 0.35), "field", 0.14)


@cue("struck", -21, F)
def struck(rng, i):
    """A bomb goes through the deck but leaves it standing: splinters, both
    barriers, and the fire that takes."""
    d = 3.4
    fire = crackle(2.6, rng, 26, 400, 2600, ([0, 0.5, 2.6], [0.1, 1, 0.05]), (0.006, 0.03))
    glow = bp(brown(2.6, rng), 160, 900) * env([(0, 0), (0.7, 1), (2.6, 0)], 2.6)
    x = bal(d, (wood(196, rng, 0.45, 0.6, 0.18), 0, 0.7), (norm(crackle(0.4, rng, 130, 300, 3000, ([0, 0.05, 0.4], [0.5, 1, 0.02]), (0.005, 0.03))), 0, 0.42), (splash(rng, 0.8, 0.3), 0.3, 0.26),
            (barrier(rng, 330), FALL[0] + DOWN, 0.46, -0.5), (barrier(rng, 294), FALL[1] + DOWN, 0.48, 0.5), (creak(rng, 0.8, 180, 0.75), 0.5, 0.22), (norm(fire), 0.5, 0.26), (norm(glow), 0.5, 0.2))
    return reverb(wide(x, rng, 0.35), "field", 0.14)


@cue("barred", -24.5, F)
def barred(rng, i):
    """Peace: both banks lower their barrier, without haste. The way is shut to
    armies, the lamps stay lit."""
    x = bal(2.2, (chain(rng, 0.3, 30), FALL[0], 0.2, -0.4), (chain(rng, 0.3, 30), FALL[1], 0.2, 0.4), (barrier(rng, 349.23), FALL[0] + DOWN, 0.42, -0.5), (barrier(rng, 293.66), FALL[1] + DOWN, 0.44, 0.5),
            (glass(587.33, rng, 0.9, 0.6, 0.1), FALL[1] + DOWN + 0.2, 0.14), (lapping(rng, 1.8, 1.2), 0.1, 0.2))
    return reverb(wide(x, rng, 0.35), "field", 0.14)


@cue("pulled", -24, F)
def pulled(rng, i):
    """Its owner takes it back: the planks one by one, faster than they were
    laid, then the frame is winched to the bank."""
    d = PLANKS * UNPLANK + DRAWN + 0.5
    notes = [294, 262, 277, 247, 262, 247, 235]
    up = [(plank(rng, notes[k % 7] * 1.06), k * UNPLANK, 0.4 - 0.02 * k, 0.6 - 1.2 * k / (PLANKS - 1)) for k in range(PLANKS)]
    t = PLANKS * UNPLANK
    x = bal(d, *up, (chain(rng, DRAWN - 0.1, 34), t, 0.26, -0.2), (creak(rng, DRAWN - 0.2, 170, 1.2), t + 0.05, 0.2), (splash(rng, 1.0, 0.25), t + 0.2, 0.2), (clank(rng, 240, 0.45, 0.2, 0.5), t + DRAWN - 0.06, 0.42, -0.4), (lapping(rng, d - 0.3, 1.3), 0, 0.18))
    return fades(reverb(wide(x, rng, 0.35), "field", 0.14), 0.0005, 0.2)


@cue("reopen", -24.5, F)
def reopen(rng, i):
    """The barriers go back up, the lamps with them."""
    up = EMP_RELIGHT
    x = bal(1.7, (chain(rng, 0.5, 30), 0, 0.26, -0.4), (chain(rng, 0.5, 30), 0.04, 0.24, 0.4), (wood(392, rng, 0.25, 0.5, 0.07), RISE - 0.03, 0.4, -0.4), (wood(440, rng, 0.25, 0.5, 0.07), RISE + 0.05, 0.42, 0.4),
            (glass(587.33, rng, 0.8, 0.5, 0.15), up * 0.6, 0.18), (glass(880, rng, 0.8, 0.5, 0.15), up * 0.85, 0.16), (lapping(rng, 1.4, 1.2), 0.1, 0.16))
    return reverb(wide(x, rng, 0.35), "field", 0.14)


@cue("broken", -19.5, F)
def broken(rng, i):
    """Its back breaks, the timber groans as it sags, the middle goes in the
    water, the planks drift off."""
    d = 3.6
    crack = bal(0.5, (wood(210, rng, 0.4, 0.7, 0.16), 0, 1), (wood(147, rng, 0.45, 0.5, 0.2), 0.03, 0.8), (norm(crackle(0.4, rng, 140, 300, 3000, ([0, 0.05, 0.4], [0.5, 1, 0.02]), (0.005, 0.03))), 0, 0.5))
    drift = [(plank(rng, h, 0.4), at, 0.13, p) for h, at, p in ((262, 1.9, -0.5), (220, 2.35, 0.4), (247, 2.9, -0.1))]
    x = bal(d, (blast(rng, 1.1, 0.18, 0.2, 70), 0, 0.5), (crack, SNAP, 0.6), (crack * 0.8, SNAP + 0.2, 0.36, 0.3), (creak(rng, 0.75, 170, 0.62), FALLS - 0.15, 0.34),
            (splash(rng, 1.5, 0.75), SPLASH, 0.62), (splash(rng, 0.9, 0.35), SPLASH + 0.38, 0.28, -0.4), *drift, (lapping(rng, 2.2, 1.3), 1.3, 0.2))
    return reverb(wide(x, rng, 0.45), "field", 0.14)


@cue("bridge", -20.5, "alert")
def toward_me(rng, i):
    """Someone throws a bridge at my bank: planks laid one after the other,
    each nearer than the last, then a low horn that rises half a tone."""
    knocks = [(far(plank(rng, 208 + 9 * k), 0.75 * (1 - k / 4)), 0.27 * k, 0.4 + 0.13 * k, -0.35 + 0.1 * k) for k in range(5)]
    low = lambda h, d: norm(lp(harmonics(h, [1, 0.8, 0.6, 0.4, 0.26, 0.16, 0.08], d, 0.0014, rng), 1300)) * env([(0, 0), (0.09, 1), (d * 0.7, 0.8), (d, 0)], d, 1.5)
    x = bal(3.0, *knocks, (low(146.83, 0.62), 1.3, 0.5), (low(155.56, 1.05), 1.86, 0.6), (thump(120, 0.36, rng, 0.75, 0.25), 1.3, 0.36), (thump(120, 0.36, rng, 0.75, 0.25), 1.86, 0.4), (lapping(rng, 2.6, 1.4), 0.1, 0.16))
    return reverb(wide(x, rng, 0.35), "field", 0.16)
