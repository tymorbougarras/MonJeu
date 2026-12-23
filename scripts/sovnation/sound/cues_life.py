"""What lives on the map: heard only by whoever leans right over it. Each kind
has its own voice, a small one."""

from dsp import *
from field import take
from parts import *
from registry import cue
from voices import away

F = "life"
#: One-shots as far above silence as the ambience they come out of.
L = dict(folder=F, low=-1.0, air=1.0)


# ------------------------------------------------------------ kept by people


@cue("cow", -30, variants=2, **L)
def cow(rng, i):
    return away(take("cow_white", pitch=1.0 - 0.13 * i), 0.3)


@cue("bellow", -30, **L)
def bellow(rng, i):
    """Buffalo, yak, bison, moose: from a deeper chest."""
    return away(take("bison", 0, 1.7, 0.94), 0.35)


@cue("ewe", -31, variants=2, **L)
def ewe(rng, i):
    lamb = take("sheep_lamb", pitch=0.96)
    if i:
        return away(mix(1.6, (take("sheep", pitch=0.93), 0, 0.8, -0.2), (lamb, 0.95, 0.4, 0.4)), 0.3)
    return away(mix(1.6, (lamb, 0, 1, 0.2), (take("sheep", pitch=0.97, tidy=0.6, fout=0.3), 0.7, 0.35, -0.3)), 0.3)


@cue("goat", -31, variants=2, **L)
def goat(rng, i):
    x = take("goat", pitch=1.0 - 0.12 * i)
    return away(mix(1.6, (x, 0, 1, -0.1), (take("goat", pitch=1.12), 0.85, 0.35 * i, 0.4)), 0.32)


def hoof(rng, hz=420):
    return mix(0.2, (wood(hz, rng, 0.09, 0.35, 0.03), 0, 1), (thump(120, 0.12, rng, 0.4, 0.2), 0, 0.4), (rustle(rng, 0.14, 900, 3600, 20), 0.01, 0.1))


@cue("horse", -32, variants=2, **L)
def horse(rng, i):
    """Horse, zebra: a few steps, a breath."""
    y = [(hoof(rng, 400 + 40 * (k % 2)), at * (1 + 0.15 * i), g) for k, (at, g) in enumerate(((0, 0.8), (0.24, 1), (0.5, 0.8), (0.74, 0.9), (1.3, 0.5)))]
    breath = bp(white(0.4, rng), 300, 2400) * env([(0, 0), (0.05, 1), (0.4, 0)], 0.4, 2) * (0.6 + 0.4 * np.sin(2 * np.pi * 26 * T(0.4)) ** 2)
    return away(mix(2.4, *y, (norm(breath), 1.6, 0.3)), 0.3)


@cue("donkey", -32, **L)
def donkey(rng, i):
    return away(take("donkey", 0.05, 2.95), 0.4)


# ----------------------------------------------------------------- the wild


@cue("graze", -34, variants=2, **L)
def graze(rng, i):
    """Camel, llama, panda, boar, deer: they chew, breathe, and move on.
    Nothing imitated: a voice that isn't plainly theirs would be odd."""
    chew = lambda: rustle(rng, 0.24, 800, 3200, 30) * np.hanning(n_of(0.24))
    breath = bp(white(0.6, rng), 300, 1900) * np.hanning(n_of(0.6)) ** 1.4
    return away(mix(2.2, *[(chew(), (0.34 + 0.05 * i) * k, 1 - 0.1 * (k % 2)) for k in range(4)], (norm(breath), 1.55, 0.3)), 0.2, 0.1)


@cue("fox", -32, variants=2, **L)
def fox(rng, i):
    return away(take("fox", pitch=1.0 + 0.2 * i), 0.4, 0.3)


@cue("grass", -35, variants=2, **L)
def grass(rng, i):
    """Something small runs through it."""
    y = [(rustle(rng, 0.2, 1300, 5200, 20), 0.17 * k + rng.uniform(0, 0.05), rng.uniform(0.4, 1), -0.4 + 0.16 * k) for k in range(5)]
    return mix(1.3, *y)


@cue("elephant", -31, **L)
def elephant(rng, i):
    return away(take("elephant"), 0.4, 0.35)


@cue("lion", -30, **L)
def lion(rng, i):
    """Lion, tiger, leopard, bear: from the other side of the plain."""
    return away(take("tiger", 0.1, 2.6, 0.84, fout=0.5), 0.5, 0.45)


@cue("hops", -33, variants=2, **L)
def hops(rng, i):
    """Kangaroo, then ostrich: soft beats on dry earth."""
    gap = (0.36, 0.2)[i]
    y = []
    for k in range((4, 7)[i]):
        y += [(thump((95, 125)[i], 0.2, rng, 0.6, 0.15), gap * k, 1 - 0.1 * k), (rustle(rng, 0.16, 1200, 4000, 24), gap * k + 0.02, 0.22 - 0.02 * k)]
    return away(mix(1.8, *y), 0.25, 0.1)


@cue("geese", -33, variants=2, **L)
def geese(rng, i):
    """Flamingo, crane, penguin: a crowd that chatters like geese."""
    y = [(take("gander", 0, None, p, fout=0.3), a, g, s) for p, a, g, s in (((1.08, 0, 1, -0.3), (1.0, 0.75, 0.6, 0.4)), ((0.92, 0, 1, 0.3), (0.86, 0.6, 0.6, -0.4)))[i]]
    return away(mix(2.6, *y, (lapping(rng, 2.4, 1.6), 0, 0.12)), 0.42, 0.3)


@cue("stork", -33, **L)
def stork(rng, i):
    """It has no voice: its beak claps."""
    y = []
    at = 0.0
    for k in range(17):
        y.append((wood(760 + rng.uniform(-40, 40), rng, 0.07, 0.3, 0.035), at, 0.45 + 0.55 * np.sin(np.pi * k / 16)))
        at += 0.115 - 0.004 * k
    return away(mix(at + 0.2, *y), 0.25, 0.25)


# ------------------------------------------------------------ on the water


@cue("whale", -31, **L)
def whale(rng, i):
    """Two long notes through the water, a breath."""
    breath = bp(white(0.9, rng), 500, 2600) * env([(0, 0), (0.08, 1), (0.9, 0)], 0.9, 2)
    x = take("whale", 0, 2.8, 0.94, fout=0.4)
    return reverb(lp(mix(4.4, (x, 0, 1), (norm(breath), 3.2, 0.12)), 2600), "hall", 0.7)


@cue("leap", -34, variants=2, **L)
def leap(rng, i):
    """Dolphin, orca, beluga: a breath, a back that shows, the water closing."""
    breath = bp(white(0.35, rng), 700, 3400) * env([(0, 0), (0.03, 1), (0.35, 0)], 0.35, 2.4)
    y = [(norm(breath), 0, 0.5), (lp(splash(rng, 1.0, 0.45), 2800), 0.3, 0.6, 0.15)]
    if i:
        y += [(norm(breath), 1.0, 0.3, 0.4), (lp(splash(rng, 0.9, 0.45), 2600), 1.25, 0.35, 0.45)]
    return away(mix(2.4, *y, (lapping(rng, 2.3, 2), 0, 0.4)), 0.25, 0.2)


@cue("seal", -32, **L)
def seal(rng, i):
    """Seals, sea lions, otters."""
    y = [(take("dog", pitch=(0.84, 0.8, 0.86)[k], fout=0.25), 0.5 * k, (0.9, 1, 0.6)[k], -0.15 + 0.12 * k) for k in range(3)]
    return away(mix(2.4, *y, (splash(rng, 0.7, 0.2), 1.7, 0.08)), 0.4, 0.2)


@cue("gulls", -33, **L)
def gulls(rng, i):
    """Over ports and reefs: far, above the swell."""
    x = hp(take("seagull", 1.9, 1.9, 1.0, 3.4, fout=0.4), 1100)
    return away(mix(2.4, (x, 0, 1), (lapping(rng, 2.3, 1.2), 0, 0.15)), 0.4, 0.5)


@cue("ducks", -32, variants=2, **L)
def ducks(rng, i):
    return away(mix(2.4, (take("duck", (0, 1.5)[i], 1.7), 0, 1), (lapping(rng, 2.3, 1.2), 0, 0.08)), 0.35, 0.15)


@cue("frogs", -33, variants=2, **L)
def frogs(rng, i):
    """Among the water lilies."""
    y = [(take("frog", 0, 1.4, (1.0, 0.86, 1.12)[k] - 0.06 * i), (0, 0.7, 1.3)[k], (1, 0.6, 0.4)[k], (-0.3, 0.4, 0)[k]) for k in range(3)]
    return away(mix(2.8, *y), 0.3, 0.15)


@cue("fish", -35, variants=2, **L)
def fish(rng, i):
    """A school that breaks the surface: a shiver on the water."""
    y = [(lp(splash(rng, rng.uniform(0.4, 0.7), 0.35), 2600), rng.uniform(0, 1.0), rng.uniform(0.15, 0.5), rng.uniform(-0.5, 0.5)) for _ in range(4)]
    return mix(2.2, *y, (lapping(rng, 2.1, 3), 0, 1), (bubbles(1.6, rng, 14, 420, 1300), 0.2, 0.3))


@cue("deep", -34, variants=2, **L)
def deep(rng, i):
    """Turtle, ray, shark, sea cow: the water turns, somebody breathes."""
    turn_ = sweep(pink(2.2, rng), ramp([(0, 200), (0.9, 720), (2.2, 180)], 2.2, True), 1.4) * np.hanning(n_of(2.2)) ** 1.5
    breath = bp(white(0.5, rng), 400, 1900) * np.hanning(n_of(0.5)) ** 1.3
    return mix(2.8, (norm(wide(turn_, rng, 0.6)), 0, 1), (bubbles(1.8, rng, 9, 260, 900), 0.5, 0.35), (norm(breath), 1.9, 0.25 * i))


@cue("wreck", -33, variants=2, **L)
def wreck(rng, i):
    """The hull still works, under the water; its bell too, once."""
    y = [(lp(creak(rng, 1.3, 92 + 18 * i, 0.8), 900), 0, 1), (lp(creak(rng, 0.8, 140, 1.15), 1100), 1.4, 0.5), (bubbles(2.6, rng, 6, 240, 700), 0.4, 0.3)]
    if i == 0:
        y.append((lp(brass(392, rng, 2.2, 1.9, 0.2), 1500), 1.9, 0.3))
    return reverb(mix(4.0, *y), "hall", 0.6)


@cue("nets", -34, variants=2, **L)
def nets(rng, i):
    """Nets, pots, oyster beds, a dugout: rope, wood, a paddle."""
    paddle = lambda: lp(splash(rng, 0.9, 0.4), 2200)
    y = [(creak(rng, 0.8, 200 + 40 * i, 1.2), 0, 0.5, -0.2), (paddle(), 0.6, 0.4, 0.2), (paddle(), 1.8, 0.3, 0.25), (lp(wood(230, rng, 0.2, 0.2, 0.08), 1200), 1.45, 0.25, 0.1)]
    return mix(3.0, *y, (lapping(rng, 2.9, 1.6), 0, 0.9))


@cue("oil", -34, **L)
def oil(rng, i):
    """Thick water: slow, heavy bubbles."""
    return mix(2.4, (bubbles(2.3, rng, 7, 130, 330), 0, 1), (lp(lapping(rng, 2.3, 0.9, 700), 600), 0, 0.5))


# -------------------------------------------------------------- near houses


@cue("yard", -33, variants=3, **L)
def yard(rng, i):
    """Behind the houses: hens, a cock, a dog."""
    if i == 0:
        return away(mix(2.2, (take("hen"), 0, 1, -0.2), (take("hen", 0, 0.8, 1.15), 1.3, 0.5, 0.3)), 0.35, 0.15)
    if i == 1:
        return away(take("rooster"), 0.5, 0.35)
    return away(mix(1.6, (take("dog"), 0, 1, 0.3), (take("dog", pitch=1.04), 0.5, 0.7, 0.3)), 0.55, 0.4)


@cue("crow", -33, variants=2, **L)
def crow(rng, i):
    """Over ruins and old trenches."""
    return away(take("crow", pitch=0.94 + 0.08 * i), 0.45, 0.45)


@cue("memorial", -34, **L)
def memorial(rng, i):
    """The stone of a battle: one small bell, a flag that moves."""
    return away(mix(3.6, (lp(brass(587.33, rng, 3.2, 2.8, 0.2), 2400), 0.1, 1), (lp(flag(rng, 1.6, 3), 2200), 0.6, 0.18)), 0.25, 0.5)
