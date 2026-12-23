"""What happens to the world and is nobody's fault: storms, quakes, crashes.
A cable announces it; the thing itself is heard where it strikes. Good news
and bad news never sound alike."""

from scipy import signal

from dsp import *
from field import hearth, place as spot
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
    """A conch over the water, oars, then the hook that bites the rail."""
    d = 3.8
    conch = lp(play(HORN, [(0, "Bb3", 1.3, 0.6), (1.25, "F3", 0.8, 0.5)], 2.6, expr=[(0, 0.2), (0.4, 0.9), (1.3, 0.7), (2.1, 0.05)]), 1300, 1)
    oars = [(mix(0.6, (creak(rng, 0.3, 190, 0.9), 0, 0.3), (splash(rng, 0.45, 0.12), 0.2, 0.5)), 0.5 + 0.62 * k, 0.34, (-0.4, 0.4)[k % 2]) for k in range(4)]
    hook = mix(0.9, (whoosh(rng, 0.3, 500, 1500, 0.7), 0, 0.3), (clank(rng, 340, 0.6, 0.25, 0.5), 0.28, 0.8), (wood(180, rng, 0.3, 0.4, 0.1), 0.3, 0.6))
    return score(d, (spot("waves", d, 22) * np.hanning(n_of(d))[:, None], 0, 0.34), (conch, 0.1, 0.46), *oars, (hook, 2.55, 0.5, 0.25))


@cue("sea-storm", -22, F)
def sea_storm(rng, i):
    """Real waves that break one on the other, the wind in the ropes, a hull
    that works; the thunder stays behind the horizon."""
    d = 4.8
    e = env([(0, 0), (1.0, 1), (3.0, 0.9), (d, 0)], d, 1.8)
    sea = spot("waves", d, 8)
    sea = sea / (np.sqrt(lp(sea.mean(1) ** 2, 1.2)).clip(0.02)[:, None])
    air = spot("wind", d, 40) * (e * (0.5 + 0.5 * wander(d, 0.9, rng)))[:, None]
    far_ = lp(rumble(rng, 2.6, 110, env([(0, 0), (0.3, 1), (2.6, 0)], 2.6), 3), 420)
    return score(d, (sea * e[:, None], 0, 0.85), (air, 0, 0.45), (creak(rng, 0.9, 170, 0.85), 1.1, 0.16, -0.3), (creak(rng, 0.8, 150, 1.1), 2.6, 0.14, 0.3), (far_, 1.6, 0.36), wet=0.18)


@cue("hurricane", -21, F)
def hurricane(rng, i):
    """The same wind, but it turns, and does not breathe."""
    d = 5.0
    t = T(d)
    turn = 0.5 + 0.5 * np.sin(2 * np.pi * 0.7 * t)
    e = env([(0, 0), (1.9, 1), (3.3, 1), (d, 0)], d, 2)
    gale = spot("wind", d, 12).mean(1)
    gale = gale / (np.abs(signal.hilbert(lp(np.abs(gale), 3))) + 0.02)
    a = sweep(gale, 500 + 1100 * turn * e, 1.6)
    howl = sweep(white(d, rng), 480 + 260 * turn * e, 14, "bp")
    ang = (np.sin(2 * np.pi * 0.7 * t) * 0.6 + 1) * np.pi / 4
    x = norm(rms1(a) + 0.3 * rms1(howl)) * e
    y = np.stack([x * np.cos(ang), x * np.sin(ang)], 1)
    rain = spot("rain", d, 5) * (e * (0.5 + 0.5 * turn))[:, None]
    return score(d, (y, 0, 1.0), (rain, 0, 0.34), (rumble(rng, d, 170, e, 2), 0, 0.3), wet=0.12)


@cue("heatwave", -26, F)
def heatwave(rng, i):
    """High noon: every cricket at once, and air that trembles over the
    stones. No blow."""
    d = 4.0
    e = env([(0, 0), (1.3, 1), (2.6, 0.9), (d, 0)], d, 1.5)
    x = spot("summer-night", d, 12)
    glow = sum(sine(h * (1 + 0.004 * np.sin(2 * np.pi * r * T(d))), d, p) for p, (h, r) in enumerate(((440, 5.1), (466.16, 6.3), (659.26, 4.4))))
    air = sweep(pink(d, rng), 380 + 200 * wander(d, 1.2, rng), 1.4, "bp")
    return score(d, (hp(x, 700) * e[:, None], 0, 0.6), (wide(norm(glow) * e**2, rng, 0.8), 0, 0.2), (wide(norm(air) * e, rng, 0.7), 0, 0.42))


@cue("drought", -25, F)
def drought(rng, i):
    """Earth that cracks like an old pot, a wind with nothing to blow on, one
    dry pod that rattles."""
    d = 3.8
    e = env([(0, 0), (1.1, 1), (d, 0)], d, 1.6)
    clay = lambda hz: lp(mix(0.4, (wood(hz, rng, 0.3, 0.25, 0.1), 0, 0.9), (creak(rng, 0.3, hz * 1.3, 0.8), 0.02, 0.3)), 2200)
    cr = [(clay(rng.uniform(170, 320)), t0, 0.42, p) for t0, p in ((0.4, -0.4), (1.1, 0.25), (1.26, 0.35), (2.3, -0.1))]
    pod = rustle(rng, 0.7, 2200, 5200, 26)
    air = sweep(spot("wind", d, 55).mean(1), 600 + 400 * wander(d, 0.8, rng), 1.4, "bp") * e
    return score(d, (wide(norm(air), rng, 0.7), 0, 0.62), (pod, 1.5, 0.16, 0.3), *cr)


@cue("flood", -22, F)
def flood(rng, i):
    d = 4.0
    e = env([(0, 0), (1.6, 1), (2.6, 0.85), (d, 0)], d, 1.8)
    w = sweep(white(d, rng), 500 + 1100 * wander(d, 1.5, rng), 0.6) * e
    return score(d, (wide(norm(w), rng, 0.8), 0, 0.7), (bubbles(d, rng, 30, 220, 900) * e, 0, 0.5), (rumble(rng, d, 180, e), 0, 0.4), (creak(rng, 0.9, 170, 0.8), 1.4, 0.3, 0.3))


@cue("tsunami", -20, F)
def tsunami(rng, i):
    """The sea pulls back over its stones, silence, then the wall."""
    d, t = 6.4, 4.0
    back = spot("waves", 1.9, 3) * env([(0, 0), (0.4, 1), (1.9, 0)], 1.9)[:, None]
    stones = rustle(rng, 1.5, 700, 2600, 22)
    e = env([(0, 0), (1.0, 1), (1.7, 0.8), (t, 0)], t, 2.2)
    sea = spot("waves", t, 14)
    sea = sea / (np.sqrt(lp(sea.mean(1) ** 2, 1.0)).clip(0.02)[:, None])
    wall = np.stack([sweep(sea[:, c], ramp([(0, 260), (1.0, 2600), (t, 400)], t, True), 0.6) for c in range(2)], 1) * e[:, None]
    return score(d, (hp(back, 250), 0, 0.4), (stones, 0.1, 0.18), (wall, 2.2, 1.0), (rumble(rng, t, 150, e, 2), 2.2, 0.5), wet=0.18)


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
    """A real fire, close, that a gust makes roar; a trunk gives way."""
    d = 4.4
    e = env([(0, 0), (1.3, 1), (2.8, 0.9), (d, 0)], d, 1.6)[:, None]
    air = spot("wind", d, 30) * env([(0, 0), (1.9, 1), (d, 0)], d, 2)[:, None]
    roar = sweep(pink(d, rng), 300 + 420 * wander(d, 1.4, rng), 0.7)
    trunk = mix(1.2, (creak(rng, 0.7, 150, 0.7), 0, 0.5), (lp(wood(230, rng, 0.4, 0.3, 0.1), 1400), 0.62, 0.7), (rustle(rng, 0.8, 500, 2600, 9), 0.6, 0.5))
    return score(d, (hearth(d, 6) * e, 0, 0.7), (lp(st(air), 1500), 0, 0.3), (wide(norm(roar), rng, 0.8) * e, 0, 0.6), (trunk, 1.7, 0.2, 0.3))


@cue("sandstorm", -23, F)
def sandstorm(rng, i):
    """A wind with grain in it, that hisses on canvas; no howl."""
    d = 4.4
    e = env([(0, 0), (1.7, 1), (2.8, 0.9), (d, 0)], d, 1.8)
    gale = spot("wind", d, 20) * e[:, None]
    grain = bp(white(d, rng), 2400, 6200) * (0.35 + 0.65 * wander(d, 5, rng)) * e**1.5
    cloth = mix(d, *[(flag(rng, 0.6, 3), a, 0.6, p) for a, p in ((1.0, -0.4), (1.7, 0.4), (2.5, -0.1))])
    return score(d, (hp(gale, 300), 0, 0.8), (wide(norm(grain), rng, 0.9), 0, 0.3), (cloth, 0, 0.14), (rumble(rng, d, 170, e, 2), 0, 0.2), wet=0.08)


@cue("locusts", -24, F)
def locusts(rng, i):
    """Wings by the million, passing over: a dry cloud, nobody in it beats
    time with another."""
    d = 4.2
    t = T(d)
    out = np.zeros((n_of(d), 2))
    for k in range(34):
        rate = rng.uniform(34, 74) * (1 + 0.12 * wander(d, 3, rng))
        ph = 2 * np.pi * np.cumsum(rate) / SR + rng.random() * 6
        lo = rng.uniform(700, 2400)
        w = bp(white(d, rng), lo, lo * 1.7) * np.maximum(0, np.sin(ph)) ** 3
        at, wide_ = rng.uniform(0.7, 3.4), rng.uniform(0.35, 1.1)
        g = np.exp(-(((t - at) / wide_) ** 2))
        out += st(norm(w) * g, np.clip((at - 2) / 2 + rng.uniform(-0.4, 0.4), -0.9, 0.9))
    return score(d, (out, 0, 0.9), (wide(rustle(rng, d, 1500, 5000, 5), rng, 0.8), 0, 0.3), wet=0.08)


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
