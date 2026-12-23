"""What came with the second launch: places that grow in three stages, the
navy's manners, trains by their part of the world, the turn of the seasons."""

from cues_build import place
from dsp import *
from field import place as spot
from field import take
from parts import *
from registry import cue
from voices import away

B = "build"
D4, F4, A4, C5, D5, F5, A5, D6 = 293.66, 349.23, 440.0, 523.25, 587.33, 698.46, 880.0, 1174.66


def scaffold(rng, n=4):
    """Poles set down one on the other, planks laid on them."""
    y = []
    for k in range(n):
        y += [(wood(rng.uniform(300, 420), rng, 0.16, 0.3, 0.06), 0.13 * k, 0.8, -0.3 + 0.2 * k), (lp(metal(rng.uniform(900, 1200), rng, 0.14, 0.06, 0.3), 3600), 0.13 * k + 0.02, 0.2, -0.3 + 0.2 * k)]
    return mix(0.13 * n + 0.3, *y)


def rises(rng, notes, each=0.13):
    """The place goes up a floor at a time, each on its own note."""
    n = len(notes)
    return mix(each * n + 1.2, *[(norm(glass(h, rng, 1.0, 0.75, 0.2, 0.004)), each * k, 0.5 + 0.12 * k, -0.25 + 0.5 * k / max(1, n - 1)) for k, h in enumerate(notes)],
               *[(thump(120 + 14 * k, 0.12, rng, 0.75, 0.09), each * k, 0.5) for k in range(n)])


#: Seconds the drawing keeps its scaffolding (SCAFFOLD_LASTS, places/Stages.ts):
#: the new building rises out of it then.
SCAFFOLD = 2.4


@cue("stage-2", -22, B)
def stage_2(rng, i):
    """A large town, a central station: the scaffolding goes up, two men work
    on it, then the place that rises is another one."""
    return place(rng, 4.4, (scaffold(rng, 5), 0.0, 0.4), *[(hammer(rng, h), a, 0.26, p) for a, h, p in ((0.95, 700, -0.2), (1.17, 660, 0.2), (1.39, 700, -0.2), (1.75, 680, 0.1), (1.97, 640, -0.1))],
                 (rises(rng, (D5, F5, A5)), SCAFFOLD, 0.36), hz=190, weight=1.2, wet=0.16)


@cue("stage-3", -20.5, B)
def stage_3(rng, i):
    """The greatest it will ever be: taller scaffolding, a crane, and its bell
    over the roofs."""
    return place(rng, 5.6, (scaffold(rng, 8), 0.0, 0.36), (creak(rng, 0.9, 240, 0.8), 0.9, 0.12, 0.3), *[(hammer(rng, h), a, 0.24, p) for a, h, p in ((1.2, 700, -0.2), (1.4, 660, 0.2), (1.6, 700, -0.2), (1.9, 680, 0.1), (2.1, 640, -0.1))],
                 (rises(rng, (D5, F5, A5, D6)), SCAFFOLD, 0.34), (norm(brass(D4, rng, 2.4, 2.0, 0.3)), SCAFFOLD + 0.52, 0.26), (norm(brass(A4, rng, 2.2, 1.8, 0.3)), SCAFFOLD + 0.54, 0.14, 0.2), hz=170, weight=1.4, at="hall", wet=0.16)


# ------------------------------------------------------------------- navy


@cue("warning-shot", -23, "war", variants=2)
def warning_shot(rng, i):
    """One round across her bow: dry, alone, and the sea that takes it."""
    x = mix(2.3, (shot(rng, 0.55), 0, 0.9, -0.2), (lp(splash(rng, 1.3, 0.55), 2600), 0.62 + 0.06 * i, 0.5, 0.3))
    return reverb(far(x, 0.15), "field", 0.3)


@cue("prize", -23, "war")
def prize(rng, i):
    """She strikes her flag, ours goes up; her hold is counted."""
    x = bal(2.4, (creak(rng, 0.5, 200, 1.1), 0, 0.2, -0.2), (flag(rng, 0.9, 5), 0.2, 0.34), (lapping(rng, 2.1, 1.6), 0.05, 0.3),
            (norm(brass(D5, rng, 1.0, 0.8, 0.35)), 0.62, 0.2, 0.1), (norm(brass(A5, rng, 1.2, 0.9, 0.35)), 0.8, 0.2, 0.1), (coin(rng, 2093), 1.15, 0.16), (coin(rng, 2637), 1.24, 0.12, 0.15))
    return reverb(wide(x, rng, 0.3), "field", 0.16)


@cue("repair", -25, "order")
def repair(rng, i):
    """She leaves the line: two strokes of her bell, a chain, tools."""
    b = lambda: norm(brass(A5, rng, 0.8, 0.6, 0.3))
    chain = mix(0.6, *[(lp(metal(rng.uniform(760, 1050), rng, 0.13, 0.06, 0.4), 4000), 0.055 * k, rng.uniform(0.4, 1)) for k in range(7)])
    x = bal(1.9, (b(), 0, 0.26), (b(), 0.2, 0.22), (chain, 0.45, 0.24, -0.2), (hammer(rng, 640), 1.02, 0.3, 0.2), (hammer(rng, 680), 1.22, 0.26, 0.2), (lapping(rng, 1.7, 1.4), 0.1, 0.2))
    return reverb(wide(x, rng, 0.3), "field", 0.15)


# ----------------------------------------------------------------- trains


def pipes(rng, notes, dur, breath=0.1, wobble=0.0, top=2600):
    """A whistle or a horn: a few pipes blown together."""
    t = T(dur)
    x = np.zeros(n_of(dur))
    for k, hz in enumerate(notes):
        f = hz * (1 + wobble * np.sin(2 * np.pi * 5.2 * t + k)) * (1 - 0.03 * np.exp(-t * 26))
        x += harmonics(f, [1, 0.45, 0.3, 0.14, 0.07], dur, 0.002, rng)
    x = lp(norm(x), top) + breath * rms1(bp(white(dur, rng), 900, 3600)) * 0.4
    return norm(x) * env([(0, 0), (0.05, 1), (dur - 0.16, 0.9), (dur, 0)], dur, 1.4)


#: The horn of an American freight train is a chord, a European one says two
#: notes, an Asian express has a high thin one; elsewhere steam still whistles.
WHISTLES = {
    "america": lambda rng: mix(2.3, (pipes(rng, (311.13, 369.99, 415.3, 493.88), 0.8, 0.06, 0, 2100), 0, 1), (pipes(rng, (311.13, 369.99, 415.3, 493.88), 1.1, 0.06, 0, 2100), 1.0, 0.9)),
    "europe": lambda rng: mix(1.5, (pipes(rng, (370.0, 555.0), 0.42, 0.05, 0, 2400), 0, 1), (pipes(rng, (311.13, 466.16), 0.6, 0.05, 0, 2400), 0.46, 0.95)),
    "asia": lambda rng: mix(1.6, (pipes(rng, (659.26, 783.99), 0.3, 0.05, 0, 3000), 0, 0.9), (pipes(rng, (659.26, 783.99), 0.95, 0.05, 0, 3000), 0.42, 1)),
    "steam": lambda rng: mix(2.2, (pipes(rng, (523.25, 622.25, 783.99), 0.35, 0.3, 0.006, 2600), 0, 0.85), (pipes(rng, (523.25, 622.25, 783.99), 1.2, 0.3, 0.006, 2600), 0.5, 1), (steam(rng, 0.7, 900, 3600), 1.5, 0.12)),
}
for name, blown in WHISTLES.items():

    def whistle(rng, i, blown=blown):
        wheels = spot("train", 2.4, 5.0) * env([(0, 0), (0.6, 1), (2.4, 0)], 2.4)[:, None]
        return reverb(far(mix(2.8, (blown(rng), 0, 1), (wheels, 0.2, 0.35)), 0.3), "field", 0.6)

    cue(f"whistle-{name}", -32, "life", low=-1.0, air=1.0)(whistle)


@cue("crossing", -33, "life", low=-1.0, air=1.0)
def crossing(rng, i):
    """The bell of a level crossing, the bar that comes down."""
    ding = lambda g: lp(brass(A5 if g else 783.99, rng, 0.5, 0.35, 0.4), 3600)
    y = [(ding(k % 2), 0.28 * k, 0.9 - 0.06 * k) for k in range(8)]
    return away(mix(2.9, *y, (creak(rng, 0.8, 230, 0.8), 0.3, 0.16), (wood(260, rng, 0.2, 0.3, 0.07), 1.15, 0.3)), 0.25, 0.2)


# ---------------------------------------------------- the year that turns


@cue("spring", -31, "world")
def spring(rng, i):
    """Ice that lets go, the first blackbird."""
    drops = mix(2.0, *[(sine(rng.uniform(900, 1500) * (1 + 0.4 * T(0.05) / 0.05), 0.05) * np.hanning(n_of(0.05)), rng.uniform(0, 1.6), rng.uniform(0.3, 1), rng.uniform(-0.5, 0.5)) for _ in range(9)])
    return reverb(bal(4.2, (spot("stream", 4.0, 4) * np.hanning(n_of(4.0))[:, None], 0, 0.3), (drops, 0.1, 0.14), (take("blackbird", 0, 3.4), 0.7, 0.3, 0.2)), "field", 0.3)


@cue("summer", -31, "world")
def summer(rng, i):
    """Still air, crickets that begin."""
    x = spot("summer-night", 4.0, 9) * env([(0, 0), (1.4, 1), (4.0, 0)], 4.0, 1.4)[:, None]
    g = [(st(sine(h, 2.6, k) * np.hanning(n_of(2.6)) ** 1.4, p), 0.3 + 0.3 * k, 0.2) for k, (h, p) in enumerate(((D5, -0.3), (A5, 0.3)))]
    return reverb(bal(4.2, (hp(x, 300), 0, 0.34), *[(m, a, 0.12) for m, a, _ in g]), "field", 0.3)


@cue("autumn", -31, "world")
def autumn(rng, i):
    """A gust, and all the leaves come down."""
    g = env([(0, 0), (1.0, 1), (2.2, 0.6), (4.0, 0)], 4.0, 1.5)
    return reverb(bal(4.2, (spot("wind", 4.0, 3) * g[:, None], 0, 0.34), (wide(rustle(rng, 3.8, 900, 4600, 8), rng, 0.9) * env([(0, 0), (1.2, 1), (3.8, 0)], 3.8, 1.5)[:, None], 0.1, 0.28), (take("crow"), 2.0, 0.07, 0.4)), "field", 0.3)


@cue("winter", -31, "world")
def winter(rng, i):
    """The sound goes out of things: a thin wind, a few crystals."""
    air = sweep(pink(4.0, rng), 620 * 1.3 ** wander(4.0, 0.5, rng), 12, "bp") * np.hanning(n_of(4.0))
    y = [(norm(glass(h, rng, 1.2, 0.9, 0.15, 0.01)), 0.5 + 0.42 * k, 0.1, -0.4 + 0.27 * k) for k, h in enumerate((1760, 1396.91, 1174.66, 880))]
    return reverb(bal(4.4, (wide(norm(air), rng, 0.8), 0, 0.34), *y), "hall", 0.4)


# --------------------------------------------------- the last seconds


@cue("count", -27, "state", variants=2, mono=True, window=0.05)
def count(rng, i):
    """A clock on the wall of the map room; the last beat is another one."""
    hz = (640, 860)[i]
    return mix(0.3, (wood(hz, rng, 0.16, 0.3, 0.06), 0, 0.8), (norm(brass(hz / 2, rng, 0.28, 0.2, 0.2)), 0, 0.12), (thump(150, 0.09, rng, 0.8, 0.07), 0, 0.4))


@cue("truce-over", -23, "state")
def truce_over(rng, i):
    """The opening truce ends: the seal is broken, a drum far away."""
    crack = mix(0.4, (wood(230, rng, 0.2, 0.2, 0.09), 0, 0.8), (paper(0.3, rng, 1300, 5200, 90) * env([(0, 1), (0.3, 0)], 0.3, 1.6), 0.03, 0.4))
    drum = lambda: thump(88, 0.6, rng, 0.75, 0.45)
    return reverb(bal(2.4, (crack, 0, 0.4), (far(drum(), 0.3), 0.55, 0.42), (far(drum(), 0.3), 0.95, 0.36), (far(drum(), 0.3), 1.12, 0.42)), "hall", 0.3)
