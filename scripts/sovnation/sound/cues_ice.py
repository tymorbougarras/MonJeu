"""The ice of the seas: broken by bombs and by ships, or giving way under an
army. Always dry and high over something deep and slow, so that it is never
taken for a bomb on firm ground."""

from cues_orders import drum
from dsp import *
from orch import *
from parts import *
from registry import cue

F = "ice"


def snap(rng, hz=1.0, d=0.5):
    """The ice lets go somewhere: a dry tick, and the note that runs away
    through the sheet, high first and lower as it goes."""
    f = ramp([(0, 2600 * hz), (0.05, 1100 * hz), (d, 420 * hz)], d, True)
    run = sine(f, d) * perc(d, 0.001, d * 0.5) + 0.4 * sine(f * 1.51, d) * perc(d, 0.001, d * 0.3)
    dry = crackle(0.12, rng, 220, 900, 5200, ([0, 0.02, 0.12], [1, 0.6, 0.02]), (0.002, 0.01))
    return norm(bal(d, (lp(run, 3600), 0, 0.42), (norm(dry), 0, 0.7), (thump(150 * hz, 0.12, rng), 0, 0.4)))


def shards(rng, d, per_s=30):
    """Pieces that knock against each other in the water."""
    out = np.zeros((n_of(d) + SR, 2))
    for _ in range(int(per_s * d)):
        t = d * rng.random() ** 1.6
        hz = rng.uniform(900, 2300)
        s = modal([hz, hz * 1.52, hz * 2.31], [0.07, 0.05, 0.03], [1, 0.6, 0.3], 0.16, rng)
        s = st(norm(s), rng.uniform(-0.8, 0.8)) * rng.uniform(0.15, 1) * (1 - 0.6 * t / d)
        j = int(t * SR)
        out[j : j + len(s)] += s
    return out[: n_of(d)]


@cue("shatter", -20.5, F, variants=2)
def shatter(rng, i):
    """Under a great bomb a whole sheet goes: cracks that run outward, slabs
    that turn over, the black water underneath."""
    d = 3.4
    p = 1 - 0.08 * i
    cracks = [(snap(rng, p * (1.1 - 0.05 * k), 0.6), 0.02 + 1.1 * (k / 9) ** 1.2 + rng.uniform(0, 0.05), 0.6 - 0.03 * k, (-1) ** k * 0.09 * k) for k in range(9)]
    slabs = [(bal(0.9, (thump(74 * p, 0.6, rng, 0.7, 0.4), 0, 1), (lp(creak(rng, 0.7, 96, 0.7), 700), 0.03, 0.26), (splash(rng, 0.8, 0.6), 0.06, 0.5)), t, g, pan) for t, g, pan in ((0.35, 0.6, -0.4), (0.8, 0.55, 0.45), (1.35, 0.42, -0.1))]
    x = bal(d, *cracks, *slabs, (shards(rng, 2.6), 0.5, 0.32), (wide(lapping(rng, 2.6, 1.6), rng, 0.6), 0.7, 0.2))
    return reverb(wide(x, rng, 0.4), "field", 0.2)


@cue("hole", -23, F, variants=3)
def hole(rng, i):
    """A small bomb goes through: one crack, a splash, bits that fall back."""
    p = (1, 0.92, 1.09)[i]
    x = bal(1.5, (snap(rng, p, 0.5), 0, 0.8), (snap(rng, p * 0.86, 0.45), 0.09, 0.45, 0.3), (thump(88, 0.3, rng), 0, 0.5), (splash(rng, 1.0, 0.4), 0.05, 0.42), (shards(rng, 1.0, 22), 0.18, 0.28))
    return reverb(wide(x, rng, 0.4), "field", 0.18)


@cue("step", -27, F, variants=4)
def step_(rng, i):
    """A warship shoulders its way: the bow rides up, the ice gives."""
    p = (1, 0.93, 1.06, 0.88)[i]
    x = bal(1.0, (lp(creak(rng, 0.34, 110 * p, 1.2), 800), 0, 0.24), (snap(rng, 0.8 * p, 0.4), 0.16, 0.7), (thump(96 * p, 0.24, rng), 0.17, 0.4), (shards(rng, 0.6, 16), 0.24, 0.2), (splash(rng, 0.6, 0.2), 0.2, 0.2))
    return reverb(wide(x, rng, 0.35), "field", 0.16)


@cue("opened", -30, F, loop=1.5, kbps=80, window=3.0, low=-3.0)
def opened(rng, i):
    """A carrier goes through as if it weren't there: the pack grinds along
    the hull without a stop."""
    dur, cross = 11.0, 1.5
    d = dur + cross
    grind = bp(brown(d, rng), 90, 700) * (0.55 + 0.45 * wander(d, 3, rng))
    rasp = bp(pink(d, rng), 500, 1900) * wander(d, 9, rng) ** 2
    x = np.zeros((n_of(d) + SR, 2))
    t = 0.1
    while t < d - 0.7:
        s = st(snap(rng, rng.uniform(0.6, 1.0), 0.45), rng.uniform(-0.6, 0.6)) * rng.uniform(0.2, 1)
        j = int(t * SR)
        x[j : j + len(s)] += s
        t += rng.uniform(0.18, 0.7)
    groans = np.zeros(n_of(d))
    for t0 in (1.2, 4.6, 8.3):
        g = creak(rng, 1.3, rng.uniform(95, 140), rng.uniform(0.75, 1.25))
        j = int(t0 * SR)
        groans[j : j + len(g)] += g
    y = np.zeros((n_of(d), 2))
    for part, g in ((wide(grind, rng, 0.5), 1.0), (wide(rasp, rng, 0.7), 0.5), (lp(x[: n_of(d)], 2600), 0.24), (groans, 0.35), (shards(rng, d, 9), 0.3)):
        part = st(part)
        y += part / (np.std(part) + 1e-9) * g
    return loop(y, cross)


@cue("gives-way", -19.5, F)
def gives_way(rng, i):
    """It breaks under those who were crossing: one long crack that runs the
    whole way, a breath, then men and slabs in the water. Nobody screams."""
    d = 4.4
    run = [(snap(rng, 1.15 - 0.06 * k, 0.55), 0.075 * k + rng.uniform(0, 0.015), 0.44 + 0.03 * k, -0.7 + 0.155 * k) for k in range(10)]
    falls = [(splash(rng, 1.1, 0.7), t, g, p) for t, g, p in ((1.05, 0.6, -0.45), (1.28, 0.62, 0.3), (1.6, 0.5, 0.05), (2.0, 0.34, 0.5))]
    low = play(HORN, [(1.15, "D3", 2.2, 0.5), (1.15, "F3", 2.2, 0.42)], d, expr=[(0, 0.2), (1.7, 0.8), (3.6, 0.0)])
    x = bal(d, *run, (thump(70, 0.8, rng, 0.7, 0.6), 0.95, 0.8), (creak(rng, 1.0, 130, 0.65), 0.7, 0.34), *falls, (shards(rng, 2.2, 22), 1.2, 0.26),
            (norm(bubbles(2.6, rng, 26, 150, 620)) * env([(0, 0), (0.6, 1), (2.6, 0)], 2.6), 1.7, 0.24), (lp(low, 1200, 1), 0, 0.3))
    return reverb(wide(x, rng, 0.4), "field", 0.2)


@cue("caught", -22.5, F)
def caught(rng, i):
    """The sea closes on one of my ships: the hull groans, the ice grips it,
    the engine gives up."""
    d = 3.6
    eng = propeller(rng, 1.7, speed=ramp([(0, 44), (1.0, 34), (1.7, 9)], 1.7)) * env([(0, 0.7), (1.1, 1), (1.7, 0)], 1.7, 1.2)
    x = bal(d, (lp(eng, 700), 0, 0.42), (creak(rng, 1.2, 120, 1.3), 0.2, 0.5, -0.3), (creak(rng, 1.3, 170, 0.75), 1.1, 0.5, 0.3), (snap(rng, 0.9), 0.9, 0.5, -0.2), (snap(rng, 0.76), 1.75, 0.6, 0.25), (thump(82, 0.5, rng, 0.7, 0.4), 1.76, 0.5))
    return reverb(wide(x, rng, 0.4), "field", 0.22)


@cue("freed", -23, F)
def freed(rng, i):
    """The ice melts: drops, slabs that drift apart, two strokes of the bell
    and the engine again."""
    d = 3.8
    drops = [(glass(hz, rng, 0.3, 0.12, 0.1), t, 0.2, p) for t, hz, p in ((0, 1760, -0.3), (0.27, 1396.91, 0.2), (0.44, 1975.5, 0.4), (0.8, 1567.98, -0.1))]
    eng = propeller(rng, 2.0, speed=ramp([(0, 14), (0.9, 40), (2.0, 44)], 2.0)) * env([(0, 0), (0.9, 1), (2.0, 0)], 2.0, 1.2)
    bell = norm(brass(587.33, rng, 1.6, 1.1, 0.4))
    x = bal(d, *drops, (shards(rng, 1.8, 14), 0.2, 0.3), (splash(rng, 0.9, 0.3), 0.6, 0.3, -0.3), (bell, 1.1, 0.4), (bell, 1.32, 0.46), (lp(eng, 750), 1.5, 0.4), (wide(lapping(rng, 3.0, 1.3), rng, 0.5), 0.5, 0.22))
    return reverb(wide(x, rng, 0.35), "field", 0.2)


@cue("joins", -22.5, F)
def joins(rng, i):
    """There is no sea any more between me and them: the ice sets with a long
    note, and boots try it."""
    d = 3.8
    sheet = norm(sweep(white(1.7, rng), ramp([(0, 500), (1.7, 1700)], 1.7, True), 9, "bp")) * env([(0, 0), (1.2, 1), (1.7, 0)], 1.7)
    crunch = lambda: bal(0.3, (norm(crackle(0.18, rng, 260, 700, 3800, ([0, 0.03, 0.18], [0.5, 1, 0.02]), (0.002, 0.009))), 0, 0.7), (boot(rng, 0.4), 0, 0.6))
    boots = [(crunch(), t, 0.34 + 0.03 * k, -0.5 + 0.18 * k) for k, t in enumerate((1.75, 2.15, 2.52, 2.86, 3.18))]
    x = bal(d, (wide(sheet, rng, 0.7), 0, 0.3), (snap(rng, 1.1), 0.95, 0.36, -0.3), (snap(rng, 0.9), 1.5, 0.42, 0.3), (drum(rng, 98, 0.15), 1.55, 0.5), *boots)
    return reverb(wide(x, rng, 0.35), "field", 0.2)


@cue("thaw", -22, F)
def thaw(rng, i):
    """Half a minute left: the ice talks under those who are still on it, each
    crack nearer than the last."""
    d = 3.4
    cracks = [(far(snap(rng, 0.8 + 0.07 * k, 0.6), 0.6 * (1 - k / 4)), t, 0.36 + 0.09 * k, p) for k, (t, p) in enumerate(((0, -0.5), (0.72, 0.5), (1.3, -0.25), (1.72, 0.2), (1.98, 0)))]
    drops = [(glass(hz, rng, 0.3, 0.12, 0.1), t, 0.16, p) for t, hz, p in ((0.3, 1760, 0.3), (1.02, 1396.91, -0.3), (2.35, 1567.98, 0.2), (2.6, 1318.5, -0.1))]
    x = bal(d, *cracks, *drops, (creak(rng, 1.3, 110, 0.75), 0.9, 0.3), (thump(76, 0.5, rng, 0.7, 0.4), 1.98, 0.5), (wide(lapping(rng, 2.4, 1.5), rng, 0.5), 0.9, 0.2))
    return reverb(wide(x, rng, 0.4), "field", 0.22)
