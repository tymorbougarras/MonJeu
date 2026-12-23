"""What happens to the world and is nobody's fault: storms, quakes, crashes.
A cable announces it; the thing itself is heard where it strikes. Good news
and bad news never sound alike."""

from dsp import *
from orch import *
from parts import *
from registry import cue

F = "world"


def score(dur, *parts, room="hall", wet=0.14):
    return reverb(bal(dur, *parts), room, wet)


def keys(rng, n, every, dur):
    """A teleprinter: `n` hammers, uneven, on paper."""
    out = np.zeros(n_of(dur))
    t = 0.0
    for k in range(n):
        h = mix(0.09, (wood(620 * rng.uniform(0.9, 1.12), rng, 0.09, 0.4, 0.03), 0, 0.8), (click(0.012, 1200, 4600, rng), 0, 0.35), (thump(150, 0.05, rng), 0, 0.3))
        j = int(t * SR)
        m = min(len(h), len(out) - j)
        if m <= 0:
            break
        out[j : j + m] += h[:m] * rng.uniform(0.5, 1)
        t += every * rng.uniform(0.8, 1.2) + (every * 1.6 if k % 5 == 4 else 0)
    return out


@cue("news", -24, F)
def news(rng, i):
    c = play(CLARINET, [(0.02, "D4", 0.5, 0.5), (0.02, "A3", 0.5, 0.5)], 1.6, expr=[(0, 0.5), (0.5, 0.2)])
    return score(1.6, (keys(rng, 9, 0.062, 0.8), 0, 0.8), (paper(0.22, rng, 1500, 5200, 80) * np.hanning(n_of(0.22)), 0.72, 0.3), (c, 0.72, 0.35), room="study")


@cue("good-news", -24, F)
def good_news(rng, i):
    c = play(HARP, [(0, "F4", 1.0, 0.5), (0.1, "A4", 1.0, 0.5), (0.2, "C5", 1.4, 0.55)], 1.8)
    return score(2.0, (keys(rng, 7, 0.062, 0.6), 0, 0.7), (c, 0.55, 0.6), room="study")


@cue("over", -29, F)
def over(rng, i):
    """The file is closed."""
    return score(0.9, (paper(0.3, rng, 1300, 4600, 90) * np.hanning(n_of(0.3)), 0, 0.5), (wood(230, rng, 0.25, 0.3, 0.09), 0.26, 0.6), room="study")


@cue("pirates", -22, F)
def pirates(rng, i):
    d = 3.0
    eng = propeller(rng, 2.6, speed=ramp([(0, 38), (1.3, 62), (2.6, 58)], 2.6)) * env([(0, 0), (1.4, 1), (2.6, 0)], 2.6)
    shots = [(shot(rng, 0.05), 1.35 + 0.13 * k + rng.uniform(0, 0.03), 0.6, 0.25) for k in range(5)]
    return score(d, (lapping(rng, 2.6, 2, 1700), 0, 0.5), (eng, 0, 0.8, -0.2), *shots, (creak(rng, 0.6, 210), 0.5, 0.25))


@cue("sea-storm", -22, F)
def sea_storm(rng, i):
    d = 4.0
    t = T(d)
    w = sweep(pink(d, rng), 300 * 5 ** wander(d, 0.9, rng), 1.2) * env([(0, 0), (1.2, 1), (2.6, 0.8), (d, 0)], d)
    th = blast(rng, 2.6, 0.7, 0.15, 60, 210, 0) * env([(0, 0.4), (0.08, 1), (2.6, 0)], 2.6)
    return score(d, (wide(norm(w), rng, 0.8), 0, 0.8), (splash(rng, 1.4, 0.9), 0.75, 0.6, -0.3), (splash(rng, 1.6, 0.9), 1.9, 0.55, 0.35), (lp(th, 1500), 1.15, 0.7), wet=0.2)


@cue("hurricane", -21, F)
def hurricane(rng, i):
    """The same wind, but it turns, and does not breathe."""
    d = 4.6
    t = T(d)
    turn = 0.5 + 0.5 * np.sin(2 * np.pi * 0.75 * t)
    e = env([(0, 0), (1.8, 1), (3.0, 1), (d, 0)], d, 2)
    a = sweep(pink(d, rng), 330 + 900 * turn * e + 300 * e, 2.0)
    howl = sweep(white(d, rng), 480 + 260 * turn * e, 14, "bp")
    p = np.sin(2 * np.pi * 0.75 * t) * 0.6
    ang = (p + 1) * np.pi / 4
    x = norm(rms1(a) + 0.35 * rms1(howl)) * e
    y = np.stack([x * np.cos(ang), x * np.sin(ang)], 1)
    bits = crackle(d, rng, 26, 300, 2200, ([0, 1.8, d], [0, 1, 0]))
    return score(d, (y, 0, 1.0), (bits, 0, 0.25), (rumble(rng, d, 170, e), 0, 0.4), wet=0.12)


@cue("heatwave", -26, F)
def heatwave(rng, i):
    """Cicadas and a still air: a shimmer, no blow."""
    d = 3.6
    t = T(d)
    e = env([(0, 0), (1.2, 1), (2.2, 0.9), (d, 0)], d, 1.5)
    cic = sum(sine(f, d, k) * (0.5 + 0.5 * np.sin(2 * np.pi * (31 + 3 * k) * t + k)) ** 3 for k, f in enumerate((3350, 3720, 4150)))
    s = play(TREMOLO, [(0, "A4", 3.2, 0.35), (0, "Bb4", 3.2, 0.3)], d, expr=[(0, 0.1), (1.4, 0.7), (3.2, 0.05)])
    return score(d, (wide(cic * e, rng, 0.8), 0, 0.42), (s, 0, 0.6), (wide(sweep(pink(d, rng), 400, 0.8) * e, rng, 0.6), 0, 0.3))


@cue("drought", -25, F)
def drought(rng, i):
    """Earth that cracks, wind with nothing to blow on."""
    d = 3.4
    e = env([(0, 0), (1.0, 1), (d, 0)], d, 1.6)
    cr = [(lp(norm(wood(rng.uniform(180, 420), rng, 0.2, 0.7, 0.04)) + 0.5 * norm(crackle(0.2, rng, 130, 500, 2600)), 3200), t0, 0.6, p) for t0, p in ((0.3, -0.4), (0.75, 0.2), (0.86, 0.3), (1.5, -0.1), (1.9, 0.45), (2.0, 0.4))]
    return score(d, (wide(sweep(pink(d, rng), 700 + 500 * wander(d, 0.8, rng), 1.8, "bp") * e, rng, 0.7), 0, 0.5), *cr)


@cue("flood", -22, F)
def flood(rng, i):
    d = 4.0
    e = env([(0, 0), (1.6, 1), (2.6, 0.85), (d, 0)], d, 1.8)
    w = sweep(white(d, rng), 500 + 1100 * wander(d, 1.5, rng), 0.6) * e
    return score(d, (wide(norm(w), rng, 0.8), 0, 0.7), (bubbles(d, rng, 30, 220, 900) * e, 0, 0.5), (rumble(rng, d, 180, e), 0, 0.4), (creak(rng, 0.9, 170, 0.8), 1.4, 0.3, 0.3))


@cue("tsunami", -20, F)
def tsunami(rng, i):
    """The sea pulls back, silence, then the wall."""
    d = 6.0
    back = sweep(white(1.6, rng), ramp([(0, 1900), (1.6, 380)], 1.6, True), 0.8) * env([(0, 0), (0.4, 1), (1.6, 0)], 1.6)
    t = 3.6
    wall = sweep(pink(t, rng), ramp([(0, 220), (0.9, 1900), (t, 300)], t, True), 0.6) * env([(0, 0), (0.85, 1), (t, 0)], t, 2.4)
    return score(d, (wide(norm(back), rng, 0.6), 0, 0.42), (wide(norm(wall), rng, 0.8), 2.0, 1.0), (rumble(rng, t, 150, env([(0, 0), (0.8, 1), (t, 0)], t)), 2.0, 0.6), (splash(rng, 2.0, 1.0), 2.85, 0.6), wet=0.2)


@cue("great-cold", -26, F)
def great_cold(rng, i):
    d = 3.8
    e = env([(0, 0), (1.2, 1), (d, 0)], d, 1.6)
    c = play(CELESTA, [(0.2, "A5", 1.6, 0.35), (0.62, "D6", 1.6, 0.32), (1.05, "C6", 2.0, 0.3)], d)
    w = sweep(white(d, rng), 900 + 500 * wander(d, 0.7, rng), 6, "bp") * e
    ice = [(norm(modal([rng.uniform(1300, 2100) * r for r in (1, 1.5, 2.3)], [0.12, 0.08, 0.05], [1, 0.6, 0.3], 0.3, rng)), t0, 0.22, p) for t0, p in ((0.9, -0.3), (1.0, -0.2), (2.1, 0.4))]
    return score(d, (wide(norm(w), rng, 0.8), 0, 0.5), (c, 0, 0.5), *ice, wet=0.25)


@cue("sea-ice", -24, F)
def sea_ice(rng, i):
    """The pack closes: long groans, one crack."""
    d = 3.8
    return score(d, (creak(rng, 1.3, 130, 0.7), 0, 0.7, -0.3), (creak(rng, 1.4, 180, 1.35), 0.9, 0.55, 0.3), (lp(norm(crackle(0.5, rng, 160, 700, 4200, ([0, 0.02, 0.5], [0, 1, 0]))), 5200), 1.9, 0.5), (thump(110, 0.7, rng, 0.7, 0.6), 1.9, 0.6), (wide(lapping(rng, 3.2, 1, 900), rng, 0.6), 0.2, 0.25), wet=0.26)


@cue("earthquake", -20, F)
def earthquake(rng, i):
    d = 4.6
    e = env([(0, 0), (0.7, 1), (2.2, 0.8), (d, 0)], d, 2)
    g = rumble(rng, d, 200, e, 13) * (0.6 + 0.4 * np.sign(np.sin(2 * np.pi * 8.5 * T(d) + 3 * wander(d, 3, rng))))
    fall = crackle(d, rng, 55, 220, 2400, ([0, 0.8, 2.6, d], [0, 1, 0.5, 0]), (0.01, 0.05))
    return score(d, (wide(lp(g, 1500), rng, 0.6), 0, 1.0), (wide(fall, rng, 0.9), 0, 0.5), (clank(rng, 210, 0.8, 0.5, 0.4), 1.1, 0.25, 0.4), (creak(rng, 1.0, 150, 0.8), 1.6, 0.3, -0.4), wet=0.14)


@cue("volcano", -19.5, F)
def volcano(rng, i):
    d = 5.6
    b = blast(rng, 4.6, 1.2, 0.2, 48, 260, 1.6)
    ash = crackle(d, rng, 34, 260, 2100, ([0, 1.4, d], [0, 1, 0]), (0.01, 0.06))
    e = env([(0, 0), (1.0, 1), (d, 0)], d)
    return score(d, (rumble(rng, 1.3, 190, env([(0, 0), (1.2, 1), (1.3, 0.9)], 1.3), 9), 0, 0.5), (b, 1.0, 1.0), (wide(ash, rng, 0.9), 0.6, 0.35), (rumble(rng, d, 180, e), 0, 0.45), wet=0.18)


@cue("forest-fire", -23, F)
def forest_fire(rng, i):
    d = 4.0
    e = env([(0, 0), (1.1, 1), (2.6, 0.9), (d, 0)], d, 1.6)
    roar = sweep(pink(d, rng), 420 + 500 * wander(d, 3, rng), 0.7) * e
    cr = crackle(d, rng, 46, 700, 4600, ([0, 1.1, 2.8, d], [0.1, 1, 0.8, 0])) 
    return score(d, (wide(norm(roar), rng, 0.8), 0, 0.6), (wide(cr, rng, 0.9), 0, 0.6), (norm(wood(170, rng, 0.4, 0.4, 0.2)), 1.7, 0.4, 0.3), (whoosh(rng, 1.4, 260, 1300, 0.5), 1.5, 0.4))


@cue("sandstorm", -23, F)
def sandstorm(rng, i):
    """A hiss with grain in it, no howl."""
    d = 4.2
    e = env([(0, 0), (1.6, 1), (2.6, 0.9), (d, 0)], d, 1.8)
    w = sweep(pink(d, rng), 900 + 1500 * wander(d, 1.1, rng), 0.7) * e
    g = crackle(d, rng, 320, 1800, 5200, ([0, 1.6, 2.8, d], [0, 1, 0.8, 0]), (0.001, 0.004))
    return score(d, (wide(norm(w), rng, 0.8), 0, 0.7), (wide(g, rng, 0.9), 0, 0.28), (rumble(rng, d, 170, e), 0, 0.3), wet=0.08)


@cue("locusts", -24, F)
def locusts(rng, i):
    """Wings by the million, passing over."""
    d = 3.8
    t = T(d)
    e = env([(0, 0), (1.7, 1), (d, 0)], d, 2)
    x = sum(bp(white(d, rng), 500 * r, 1100 * r) * (0.5 + 0.5 * np.sin(2 * np.pi * f * t + 4 * wander(d, 4, rng))) ** 2 for r, f in ((1, 23), (1.7, 29), (2.6, 37)))
    pan = np.linspace(-0.5, 0.5, len(t))
    a = (pan + 1) * np.pi / 4
    y = norm(x) * e
    return score(d, (np.stack([y * np.cos(a), y * np.sin(a)], 1), 0, 0.9), (wide(rustle(rng, d, 1500, 5000, 5), rng, 0.8), 0, 0.3), wet=0.08)


@cue("boom", -23, F)
def boom(rng, i):
    """A price that climbs: coins, and a rising harp."""
    h = play(HARP, [(0.09 * k, n, 1.6, 0.5 + 0.03 * k) for k, n in enumerate(("F3", "A3", "C4", "F4", "A4", "C5", "F5"))], 2.8)
    s = play(STRINGS, [(0.5, "F4", 1.4, 0.45), (0.5, "A4", 1.4, 0.45)], 2.8, expr=[(0, 0.2), (1.0, 0.8), (2.0, 0.1)])
    return score(2.8, (h, 0, 0.9), (s, 0, 0.35), *[(coin(rng, 2100 * r), 0.55 + 0.085 * k, 0.28, 0.3 - 0.15 * k) for k, r in enumerate((1, 1.12, 1.26, 1.5))])


@cue("deposit", -23, F)
def deposit(rng, i):
    """A pick, a pause, and the vein answers."""
    pick = lambda r: norm(metal(980 * r, rng, 0.4, 0.2, 0.45))
    h = play(CELESTA, [(0.95, "C5", 1.3, 0.5), (1.05, "F5", 1.3, 0.5), (1.15, "A5", 1.6, 0.5)], 2.8)
    return score(2.8, (pick(1), 0, 0.5, -0.2), (pick(1.04), 0.4, 0.55, -0.1), (norm(crackle(0.5, rng, 90, 260, 1700)), 0.42, 0.35), (h, 0, 0.8), wet=0.2)


@cue("crash", -22, F)
def crash(rng, i):
    """The ticker runs, the strings slide down, a file drops."""
    s = play(STRINGS, [(0.35, "A4", 0.4, 0.55), (0.7, "G4", 0.4, 0.55), (1.05, "E4", 0.4, 0.55), (1.4, "C#4", 1.5, 0.6), (1.4, "Bb3", 1.5, 0.5)], 3.6, expr=[(0, 0.8), (1.5, 0.9), (2.8, 0.1)])
    return score(3.4, (keys(rng, 16, 0.045, 1.2), 0, 0.5), (s, 0, 0.8), (thump(98, 0.5, rng, 0.7, 0.4), 1.42, 0.6), (paper(0.5, rng, 1200, 5200, 160), 1.45, 0.3))


@cue("epidemic", -24, F)
def epidemic(rng, i):
    """A bell far off, a low clarinet that does not resolve."""
    b = play(TUBULAR, [(0.1, "A3", 2.4, 0.4), (1.5, "A3", 2.4, 0.32)], 4.2)
    c = play(CLARINET, [(0.5, "D3", 1.1, 0.5), (1.6, "Eb3", 1.7, 0.5)], 4.2, expr=[(0, 0.3), (1.2, 0.8), (2.8, 0.5), (3.4, 0.05)])
    return score(4.0, (far(b, 0.35), 0, 0.6), (c, 0, 0.7), wet=0.26)


@cue("strike", -23, F)
def strike(rng, i):
    """A port that stops: the crowd, a horn cut short, chains dropped."""
    d = 3.4
    x = np.zeros(n_of(d))
    for _ in range(12):
        v = harmonics(rng.uniform(110, 240) * (1 + 0.08 * (wander(d, 2.2, rng) - 0.5)), [1, 0.8, 0.6, 0.5, 0.4, 0.3], d)
        x += bp(v, 280, rng.uniform(800, 1600), 1) * wander(d, 3.4, rng) ** 1.6
    crowd = norm(x + 0.5 * np.std(x) * rms1(bp(pink(d, rng), 300, 1700))) * env([(0, 0), (0.9, 1), (2.2, 0.8), (d, 0)], d, 1.5)
    chain = [(norm(metal(rng.uniform(600, 980), rng, 0.2, 0.09, 0.5)), 1.35 + 0.06 * k, 0.35 - 0.03 * k, 0.3) for k in range(7)]
    return score(d, (wide(crowd, rng, 0.8), 0, 0.6), (ship_horn(rng, 155.6, 0.7), 0.35, 0.5, -0.3), *chain, (thump(92, 0.4, rng, 0.7, 0.3), 1.75, 0.5))


@cue("coup", -21.5, F)
def coup(rng, i):
    """Boots in a corridor, a door, and the anthem's first two notes, minor."""
    b = [(step(rng, 7, 0.02), 0.27 * k, 0.55 + 0.06 * k) for k in range(5)]
    h = play(TROMBONE, [(1.75, "D3", 0.35, 0.6), (2.1, "Eb3", 1.3, 0.62), (2.1, "A2", 1.3, 0.55)], 4.4, expr=[(0, 0.7), (2.3, 0.9), (3.4, 0.1)])
    return score(4.2, *b, (wood(120, rng, 0.5, 0.3, 0.25), 1.45, 0.8), (clank(rng, 190, 0.7, 0.35, 0.8), 1.45, 0.45), (h, 0, 0.75), wet=0.22)


def bell_of_grain(rng, d):
    """A field of ripe wheat, one long wave of it."""
    return wide(rustle(rng, d, 1100, 5200, 4), rng, 0.8)


@cue("harvest", -22, F)
def harvest(rng, i):
    """My fields pay: three strokes of the scythe through the wheat, a sack set
    down, and a tune short enough to whistle."""
    d = 3.8
    cut = lambda: norm(sweep(white(0.42, rng), ramp([(0, 900), (0.2, 3600), (0.42, 1300)], 0.42, True), 1.1, "bp")) * env([(0, 0), (0.18, 1), (0.42, 0)], 0.42, 1.8)
    cuts = [(cut(), 0.52 * k, 0.5, p) for k, p in enumerate((-0.35, 0.1, 0.4))]
    falls = [(bell_of_grain(rng, 0.6), 0.2 + 0.52 * k, 0.24) for k in range(3)]
    sack = bal(0.6, (thump(120, 0.24, rng, 0.8, 0.17), 0, 0.8), (norm(bp(white(0.4, rng), 1500, 5200)) * perc(0.4, 0.01, 0.32), 0.01, 0.3))
    tune = play(CLARINET, [(1.62, "D4", 0.2, 0.55), (1.82, "F4", 0.2, 0.55), (2.02, "A4", 0.3, 0.6), (2.34, "G4", 0.2, 0.5), (2.54, "F4", 0.9, 0.55)], d, expr=[(0, 0.8), (2.6, 0.9), (3.4, 0.1)])
    harp = play(HARP, [(1.62, "D3", 1.4, 0.55), (1.62, "A3", 1.4, 0.5), (2.54, "F3", 1.2, 0.55), (2.54, "C4", 1.2, 0.5)], d)
    return score(d, *cuts, *falls, (sack, 1.5, 0.6), (tune, 0, 0.5), (harp, 0, 0.5), (coin(rng, 2093), 2.62, 0.14, 0.2), (coin(rng, 2637), 2.7, 0.12, 0.25))


@cue("monsoon", -22, F)
def monsoon(rng, i):
    """The first heavy drops on leaves, one roll of far thunder, then the sky
    opens and the river with it."""
    d = 4.8
    drops = [(bal(0.12, (wood(rng.uniform(380, 760), rng, 0.1, 0.3, 0.03), 0, 0.7), (click(0.01, 1200, 4200, rng), 0, 0.3)), 1.5 * (k / 22) ** 0.6, rng.uniform(0.12, 0.4), rng.uniform(-0.8, 0.8)) for k in range(22)]
    pour = bp(pink(3.6, rng), 500, 5200) * env([(0, 0), (1.0, 1), (2.2, 0.8), (3.6, 0)], 3.6, 1.5)
    roll = lp(blast(rng, 2.6, 0.7, 0.05, 56, 190, 0) * env([(0, 0.2), (0.3, 1), (2.6, 0)], 2.6), 900)
    return score(d, *drops, (wide(norm(pour), rng, 0.9), 1.1, 0.7), (roll, 0.7, 0.55), (bubbles(3.0, rng, 28, 200, 800) * env([(0, 0), (1.2, 1), (3.0, 0)], 3.0), 1.6, 0.34))


@cue("monsoon-ends", -25, F)
def monsoon_ends(rng, i):
    """The last drops fall off the leaves, and a bird tries its voice."""
    d = 3.6
    drops = [(bal(0.3, (glass(rng.uniform(1100, 2000), rng, 0.25, 0.1, 0.1), 0, 0.5), (wood(rng.uniform(380, 620), rng, 0.1, 0.3, 0.03), 0, 0.5)), t, 0.4 - 0.08 * t, p) for t, p in ((0, -0.4), (0.22, 0.3), (0.5, 0), (0.95, -0.2), (1.5, 0.5), (2.3, -0.5))]
    birds = [(bird(rng, hz), t, 0.24, 0.4) for hz, t in ((2900, 1.2), (3300, 1.38), (2700, 1.56), (3000, 2.5), (3400, 2.68))]
    away = bp(pink(2.2, rng), 600, 4200) * env([(0, 1), (2.2, 0)], 2.2, 2)
    return score(d, (wide(norm(away), rng, 0.9), 0, 0.3), *drops, *birds)


@cue("fireworks", -25, F, variants=2)
def fireworks(rng, i):
    """Six tenths of a second up, then two crowns. A party seen from far."""
    d, climb = 2.8, 0.6
    up = sweep(white(climb, rng), ramp([(0, 700), (climb, 2100)], climb, True), 5, "bp") * env([(0, 0), (0.08, 1), (climb, 0.1)], climb)
    pop = lp(blast(rng, 1.2, 0.18, 0.5, 90, 420, 0), 2600)
    cr = crackle(1.6, rng, 90, 1400, 5200, ([0, 0.15, 1.6], [0, 1, 0]))
    k = [0.12, 0.0][i]
    return score(d, (norm(up), 0, 0.22, 0.2 - 0.4 * i), (pop, climb, 0.9, 0.2 - 0.4 * i), (wide(cr, rng, 0.9), climb + 0.12 + k, 0.4), wet=0.25)


@cue("thunder", -22, F, variants=3)
def thunder(rng, i):
    """Behind the lightning: a tear, then a roll that goes from hill to hill.
    It must not be taken for a bomb: no blow, no fire, no debris."""
    d = 4.6
    t = T(d)
    rolls = sum(a * np.exp(-(((t - at_) / w) ** 2)) for at_, a, w in ((0.25, 1.0, 0.22), (0.9 + 0.2 * i, 0.7, 0.4), (1.9 - 0.15 * i, 0.45, 0.5), (3.0, 0.2, 0.7)))
    roll = bp(pink(d, rng), 110, [620, 520, 700][i]) * rolls * (0.6 + 0.4 * wander(d, 9, rng))
    tear = sweep(white(0.7, rng), ramp([(0, 2600), (0.5, 700), (0.7, 420)], 0.7, True), 0.8) * wander(0.7, 34, rng) ** 2 * env([(0, 0), (0.06, 1), (0.7, 0)], 0.7, 2.4)
    return score(d, (wide(norm(roll), rng, 0.8), 0, 1.0), (norm(tear), 0.02, 0.32, (-0.25, 0.2, 0)[i]), room="field", wet=0.22)
