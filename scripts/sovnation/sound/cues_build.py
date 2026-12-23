"""What gets built: a wooden piece set down on the map table, then a second
of the life of the place it stands for."""

from dsp import *
from parts import *
from registry import cue

F = "build"
SPOT = 0.085  # when the place comes to life, after the piece lands


def place(rng, dur, *layers, hz=210, weight=1.0, at="study", wet=0.13):
    x = bal(dur, (piece(rng, hz, weight), 0, 0.42), *[(l[0], l[1] + SPOT, *l[2:]) for l in layers])
    return fades(reverb(wide(x, rng, 0.3), at, wet), 0.0005, 0.12)


def bell(rng, hz, dur=1.2, t60=1.1):
    return norm(brass(hz, rng, dur, t60, 0.45))


@cue("city", -24, F)
def city(rng, i):
    return place(rng, 1.5, (hammer(rng, 690), 0.05, 0.4, -0.25), (hammer(rng, 740), 0.2, 0.32, 0.2), (hammer(rng, 660), 0.37, 0.36, -0.1),
                 (bell(rng, 698.46), 0.5, 0.3, 0.1), (rumble(rng, 0.9, 260, env([(0, 0), (0.3, 1), (0.9, 0)], 0.9)), 0.1, 0.07))


@cue("farm", -25, F)
def farm(rng, i):
    dig = lp(crackle(0.22, rng, 160, 300, 1800, None, (0.004, 0.02)), 1700) * env([(0, 0), (0.03, 1), (0.22, 0)], 0.22)
    cow = mix(0.6, (modal([523, 791, 1180, 1660], [0.3, 0.2, 0.12, 0.08], [1, 0.8, 0.3, 0.12], 0.6, rng), 0, 1))
    return place(rng, 1.45, (norm(dig), 0.02, 0.4), (norm(dig[::-1].copy()), 0.26, 0.22, 0.2), (rustle(rng, 0.8, 1700, 6200, 8), 0.25, 0.2),
                 (lp(norm(cow), 2400), 0.55, 0.13, 0.3), (lp(norm(cow), 2200), 0.76, 0.08, 0.3), hz=190)


@cue("port", -24, F)
def port(rng, i):
    b = bell(rng, 1174.66, 0.9, 0.8)
    return place(rng, 1.6, (lapping(rng, 1.4, 1.7), 0.02, 0.42), (creak(rng, 0.4, 260), 0.16, 0.16, -0.3), (b, 0.45, 0.2, 0.25), (b, 0.66, 0.15, 0.25), hz=180)


@cue("factory", -24, F)
def factory(rng, i):
    return place(rng, 1.5, (clank(rng, 310, 0.5, 0.25, 0.4), 0.06, 0.42, -0.2), (steam(rng, 0.35, 1300, 4200), 0.22, 0.14, 0.25), (clank(rng, 280, 0.5, 0.25, 0.4), 0.42, 0.4, -0.2),
                 (steam(rng, 0.4, 1300, 4200), 0.58, 0.13, 0.25), (clank(rng, 340, 0.4, 0.2, 0.3), 0.78, 0.26, -0.2), hz=175)


@cue("airport", -24, F)
def airport(rng, i):
    ding = lambda h: glass(h, rng, 0.9, 0.7, 0.25, 0.006)
    return place(rng, 1.9, (norm(ding(880)), 0.1, 0.3), (norm(ding(698.46)), 0.33, 0.32), (st(far(jet(rng, 1.6, 0.5, 700), 0.35)), 0.2, 0.34), hz=230)


@cue("post", -24, F)
def post(rng, i):
    sand = lp(rms1(white(0.16, rng)), 900) * perc(0.16, 0.008, 0.14)
    return place(rng, 1.1, (norm(sand), 0.03, 0.4, -0.2), (norm(sand), 0.17, 0.42, 0.2), (norm(sand), 0.32, 0.38), (clank(rng, 520, 0.35, 0.16, 0.2), 0.52, 0.3), hz=165, weight=1.2)


@cue("sam", -24, F)
def sam(rng, i):
    """The mount turns, locks, and its eye opens."""
    eye = norm(glass(698.46, rng, 0.9, 0.7, 0.05, 0.03)) * env([(0, 0), (0.08, 1), (0.9, 0)], 0.9, 2)
    return place(rng, 1.7, (mix(0.5, *[(wood(430 + 30 * k, rng, 0.08, 0.3, 0.03), 0.055 * k, 0.5 + 0.08 * k) for k in range(7)]), 0.05, 0.26, -0.15), (clank(rng, 330, 0.4, 0.2, 0.5), 0.5, 0.44), (whoosh(rng, 0.5, 300, 1300, 0.4), 0.62, 0.14, 0.2), (eye, 0.7, 0.13, 0.2), hz=185)


@cue("silo", -23, F)
def silo(rng, i):
    slab = rumble(rng, 0.75, 170, env([(0, 0), (0.12, 1), (0.62, 0.9), (0.75, 0)], 0.75), 14) + 0.25 * norm(creak(rng, 0.75, 120, 1.05))
    return place(rng, 1.8, (norm(slab), 0.05, 0.5), (clank(rng, 150, 0.9, 0.6, 1.0), 0.72, 0.6), (steam(rng, 0.5, 900, 3200), 0.8, 0.09), hz=140, weight=1.4, at="hall", wet=0.12)


@cue("battery", -24, F)
def battery(rng, i):
    return place(rng, 1.5, (servo(rng, 0.4, 95, 150), 0.04, 0.24), (clank(rng, 200, 0.7, 0.4, 0.8), 0.42, 0.5), (clank(rng, 360, 0.3, 0.15, 0.2), 0.62, 0.3), (lapping(rng, 1.2, 1.6), 0.25, 0.26), hz=160, weight=1.2)


@cue("station", -24, F)
def station(rng, i):
    w = harmonics(ramp([(0, 560), (0.07, 587), (0.42, 587), (0.5, 560)], 0.5), [1, 0.4, 0.2], 0.5) + 0.8 * harmonics(698.46, [1, 0.35, 0.15], 0.5)
    w = lp(norm(w), 2400) * env([(0, 0), (0.05, 1), (0.36, 0.8), (0.5, 0)], 0.5, 1.4) + 0.12 * steam(rng, 0.5, 1500, 4800)
    chuff = lambda: bp(white(0.13, rng), 220, 1500) * perc(0.13, 0.015, 0.12)
    return place(rng, 1.7, (w, 0.05, 0.22), *[(norm(chuff()), 0.62 + 0.2 * k - 0.012 * k * k, 0.26 - 0.04 * k, 0.1 * k) for k in range(4)], hz=200)


@cue("warship", -23, F)
def warship(rng, i):
    return place(rng, 2.3, (creak(rng, 0.4, 170, 1.2), 0.0, 0.18), (splash(rng, 1.4, 0.7), 0.06, 0.5), (ship_horn(rng, 146.83, 0.85), 0.6, 0.34, 0.15), hz=170, weight=1.2, at="hall", wet=0.12)


@cue("carrier", -21.5, F)
def carrier(rng, i):
    return place(rng, 3.4, (creak(rng, 0.8, 110, 1.15), 0.03, 0.22), (rumble(rng, 1.1, 150, env([(0, 0), (0.3, 1), (1.1, 0)], 1.1), 11), 0.05, 0.4), (splash(rng, 2.2, 1.0), 0.1, 0.6),
                 (ship_horn(rng, 98.0, 1.6), 0.9, 0.5), (ship_horn(rng, 146.83, 1.5), 0.95, 0.16, 0.2), hz=140, weight=1.6, at="hall", wet=0.16)


@cue("submarine", -23, F)
def submarine(rng, i):
    ping = sine(880, 1.4) * perc(1.4, 0.012, 1.2) + 0.25 * sine(1760, 1.4) * perc(1.4, 0.012, 0.5)
    b = bubbles(0.9, rng, 85, 170, 800) * env([(0, 0), (0.12, 1), (0.9, 0)], 0.9, 1.6)
    return place(rng, 2.6, (norm(b), 0.05, 0.42), (rumble(rng, 0.9, 240, env([(0, 0), (0.2, 1), (0.9, 0)], 0.9)), 0.05, 0.25), (norm(ping), 0.95, 0.2), hz=150, at="hall", wet=0.35)


@cue("bomber", -23, F)
def bomber(rng, i):
    sp = ramp([(0, 9), (0.45, 22), (1.1, 52), (1.7, 56)], 1.7)
    p = propeller(rng, 1.7, speed=sp) * env([(0, 0.2), (0.6, 0.8), (1.1, 1), (1.7, 0)], 1.7, 1.2)
    return place(rng, 1.95, (clank(rng, 480, 0.3, 0.14, 0.2), 0.02, 0.24), (p, 0.1, 0.55), (rustle(rng, 0.9, 500, 2200, 5), 0.8, 0.1), hz=190)


# ------------------------------------------------------- sites of resources


@cue("oil", -24, F)
def oil(rng, i):
    glug = bubbles(0.5, rng, 40, 130, 420) * env([(0, 0), (0.08, 1), (0.5, 0)], 0.5)
    return place(rng, 1.7, (creak(rng, 0.42, 190, 1.3), 0.03, 0.26, -0.15), (norm(glug), 0.34, 0.4), (creak(rng, 0.42, 240, 0.8), 0.68, 0.22, -0.15), (norm(glug[::-1].copy()), 0.95, 0.26), hz=170)


@cue("gas", -25, F)
def gas(rng, i):
    pipe = modal([233, 466, 702, 940], [0.6, 0.4, 0.25, 0.15], [1, 0.5, 0.35, 0.15], 0.8, rng)
    return place(rng, 1.5, (norm(pipe), 0.05, 0.34), (steam(rng, 0.8, 900, 4400), 0.22, 0.24), (clank(rng, 560, 0.3, 0.12, 0.15), 0.92, 0.18), hz=200)


@cue("gold", -24, F)
def gold(rng, i):
    pick = lambda h: mix(0.35, (norm(metal(h, rng, 0.35, 0.12, 0.35)), 0, 0.3), (lp(crackle(0.16, rng, 70, 400, 1900), 1900), 0.01, 0.3), (wood(210, rng, 0.2, 0.3, 0.07), 0, 0.5), (thump(150, 0.08, rng), 0, 0.4))
    return place(rng, 1.7, (pick(980), 0.05, 0.45, -0.2), (pick(900), 0.35, 0.45, 0.15), (rustle(rng, 0.35, 500, 2200, 18), 0.5, 0.2), (purse(rng, 5, 0.24, 0.85), 0.72, 0.42), hz=190)


@cue("grain", -25, F)
def grain(rng, i):
    cut = lambda: whoosh(rng, 0.3, 900, 4200, 0.55, 0.8)
    return place(rng, 1.4, (cut(), 0.04, 0.24, -0.3), (cut(), 0.42, 0.24, 0.3), (rustle(rng, 0.9, 2200, 7000, 12), 0.2, 0.2), hz=205)


@cue("uranium", -24, F)
def uranium(rng, i):
    hum = lp(harmonics(73.42, [1, 0.7, 0.5, 0.4, 0.3, 0.2], 1.4), 520) * env([(0, 0), (0.3, 1), (1.4, 0)], 1.4, 1)
    tick = np.zeros(n_of(1.3))
    for at in np.sort(rng.random(17)) * 1.15:
        c = click(0.006, 900, 3800, rng, 0.004)
        j = int(at * SR)
        tick[j : j + len(c)] += c
    return place(rng, 1.7, (norm(hum), 0.05, 0.4), (norm(tick), 0.15, 0.22, 0.2), (clank(rng, 240, 0.6, 0.35, 0.6), 0.06, 0.3), hz=160)


@cue("plantation", -25, F)
def plantation(rng, i):
    return place(rng, 1.5, (rustle(rng, 0.45, 1100, 5200, 14), 0.03, 0.26, -0.25), (wood(430, rng, 0.2, 0.5, 0.07), 0.3, 0.36), (rustle(rng, 0.6, 1100, 5200, 14), 0.42, 0.22, 0.25),
                 (bird(rng, 2500), 0.72, 0.1, 0.35), (bird(rng, 2800), 0.92, 0.08, 0.35), hz=200)


@cue("fishery", -25, F)
def fishery(rng, i):
    return place(rng, 1.7, (splash(rng, 0.8, 0.25), 0.05, 0.4), (creak(rng, 0.35, 330), 0.35, 0.1, -0.2), (gull(rng, 1350), 0.62, 0.1, 0.4), (gull(rng, 1450), 0.95, 0.075, 0.45), (lapping(rng, 1.4, 1.6), 0.15, 0.25), hz=185)


@cue("rare-earth", -24, F)
def rare_earth(rng, i):
    drill = lp(harmonics(ramp([(0, 62), (0.2, 96), (0.6, 92)], 0.6), [1, 0.7, 0.6, 0.5, 0.4, 0.3], 0.6), 1500) + 0.35 * rms1(bp(white(0.6, rng), 500, 2600)) * 0.5
    x = norm(drill) * env([(0, 0), (0.08, 1), (0.5, 0.9), (0.6, 0)], 0.6, 1)
    g = [glass(h, rng, 0.8, 0.55, 0.4) for h in (1760, 2349, 2093)]
    return place(rng, 1.65, (x, 0.04, 0.26), (g[0], 0.62, 0.2, -0.2), (g[1], 0.71, 0.15, 0.1), (g[2], 0.82, 0.12, 0.25), hz=180)


@cue("lumber", -24, F)
def lumber(rng, i):
    axe = lambda: mix(0.3, (wood(360, rng, 0.25, 0.7, 0.1), 0, 0.7), (norm(crackle(0.12, rng, 130, 600, 3000)), 0, 0.2), (thump(120, 0.1, rng), 0, 0.5))
    return place(rng, 1.7, (axe(), 0.05, 0.5, -0.15), (axe(), 0.33, 0.5, -0.15), (creak(rng, 0.45, 280, 0.7), 0.58, 0.2), (rustle(rng, 0.6, 1200, 5200, 16), 0.85, 0.25, 0.2), (thump(75, 0.3, rng), 1.05, 0.5, 0.2), hz=195)


# ------------------------------------------------- what happens to a place


@cue("upgrade", -23, F)
def upgrade(rng, i):
    notes = [(293.66 * 2, 0.0), (349.23 * 2, 0.085), (440.0 * 2, 0.17)]
    return place(rng, 1.3, (hammer(rng, 760), 0.02, 0.32), *[(norm(glass(h, rng, 0.8, 0.55, 0.3, 0.003)), 0.08 + t, 0.3, -0.15 + 0.15 * k) for k, (h, t) in enumerate(notes)], hz=230)


@cue("sell", -25, F)
def sell(rng, i):
    f = norm(crackle(0.55, rng, 110, 260, 1700, ([0, 0.5], [1, 0.1]), (0.006, 0.04)))
    return reverb(bal(1.1, (piece(rng, 170, 0.6), 0, 0.5), (f, 0.04, 0.4), (coin(rng, 2093), 0.42, 0.3), (coin(rng, 1760), 0.52, 0.22)), "study", 0.12)


@cue("captured", -23, F)
def captured(rng, i):
    """A place taken from someone: our flag goes up on it."""
    return place(rng, 1.3, (flag(rng, 0.7, 4), 0.05, 0.34), (norm(glass(440 * 2, rng, 0.7, 0.5, 0.2, 0.006)), 0.12, 0.2), (norm(glass(587.33 * 2, rng, 0.8, 0.6, 0.2, 0.006)), 0.25, 0.2), hz=220)


@cue("lost", -22, F)
def lost(rng, i):
    """A place of ours taken: the same flag comes down."""
    lowg = lambda h: lp(harmonics(h, [1, 0.5, 0.3, 0.2], 0.6), 1300) * perc(0.6, 0.012, 0.5)
    return place(rng, 1.4, (flag(rng, 0.6, 3), 0.02, 0.28), (norm(lowg(293.66)), 0.1, 0.3), (norm(lowg(220)), 0.28, 0.36), hz=150, weight=1.3)


@cue("destroyed", -20, F)
def destroyed(rng, i):
    c = crackle(1.6, rng, 120, 220, 2400, ([0, 0.08, 1.4], [0.3, 1, 0.03]), (0.008, 0.06))
    x = bal(1.8, (blast(rng, 1.4, 0.3, 0.2, 58), 0, 0.7), (norm(c), 0.08, 0.4), (clank(rng, 230, 0.8, 0.5, 0.4), 0.24, 0.2, 0.2), (rumble(rng, 1.3, 180, env([(0, 0), (0.15, 1), (1.3, 0)], 1.3)), 0.1, 0.4))
    return reverb(wide(x, rng, 0.4), "field", 0.12)


def machine(rng, d, turns):
    """Whatever a building runs on, heard through its wall: it turns as fast
    as `turns` says, and is as loud as it is fast."""
    top = np.max(turns)
    hum = harmonics(turns, [1, 0.6, 0.5, 0.26, 0.2, 0.1], d)
    beat = 0.75 + 0.25 * np.sin(2 * np.pi * np.cumsum(turns / 11) / SR)
    return lp(norm(hum * beat), 1300) * np.clip(turns / top, 0, 1) ** 1.3


@cue("rubble", -27, F)
def rubble(rng, i):
    """What stood around a lost building goes down in its turn, here and there
    for five seconds."""
    d = 5.6
    falls = []
    for k, at in enumerate((0.7, 1.35, 1.8, 2.7, 3.35, 4.3, 4.9)):
        n = 0.55 + 0.15 * (k % 3)
        c = crackle(n, rng, 90, 220, 1900, ([0, 0.06, n], [0.4, 1, 0.03]), (0.008, 0.045))
        one = bal(n + 0.1, (norm(c), 0.03, 0.6), (thump([96, 108, 88][k % 3], 0.24, rng), 0, 0.5), (norm(lp(rms1(pink(n, rng)), 700)) * env([(0, 0), (0.05, 1), (n, 0)], n, 2.5), 0, 0.3))
        falls.append((one, at + rng.uniform(-0.08, 0.08), 0.8 * (1 - 0.09 * k), 0.6 * np.sin(2.1 * k + 0.6)))
    return reverb(bal(d, *falls), "field", 0.14)


def arc(rng, d, bright=1.0):
    """A spark that jumps: a snap, and the current that hisses after it."""
    x = crackle(d, rng, 130, 900, 4200, ([0, d * 0.3, d], [1, 0.4, 0.02]), (0.003, 0.012))
    return bal(d, (norm(x), 0, 0.8), (glass(1244.5 * bright, rng, d, 0.3, 0.2), 0, 0.3))


@cue("off", -24, F)
def off(rng, i):
    """The current is cut: a relay falls with the spark, the machine runs
    down, three more sparks run through the place, one low note when the last
    light is out. It starts with the blow, and waits for the spark."""
    d = EMP_DARK - EMP_SPARK
    m = machine(rng, d, ramp([(0, 233), (0.1, 233), (d, 52)], d, True)) * env([(0, 0), (0.02, 1), (d * 0.7, 0.7), (d, 0)], d, 1)
    sparks = [(arc(rng, 0.3, p), at, g, pan) for at, p, g, pan in ((0.55, 1, 0.2, -0.3), (0.82, 0.94, 0.16, 0.3), (1.15, 0.84, 0.12, -0.1))]
    x = bal(EMP_DARK + 0.6, (wood(320, rng, 0.2, 0.4, 0.07), EMP_SPARK, 0.55), (m, EMP_SPARK + 0.02, 0.8), *sparks,
            (glass(293.66, rng, 0.8, 0.5, 0.1), EMP_SPARK + 0.62, 0.2), (thump(120, 0.16, rng), EMP_DARK, 0.34))
    return reverb(wide(x, rng, 0.35), "study", 0.18)


@cue("on", -24.5, F)
def on(rng, i):
    """The same the other way round: the relay takes, the machine comes up to
    speed as the lights do, and two clear notes go out with the breath of
    light, halfway."""
    d = 1.6
    up = EMP_RELIGHT
    m = machine(rng, d, ramp([(0, 60), (up, 233), (d, 233)], d, True)) * env([(0, 0), (0.06, 0.8), (up, 1), (d, 0)], d, 1.4)
    g = [(glass(h, rng, 0.8, 0.5, 0.15), at, 0.24, p) for h, at, p in ((587.33, up / 2, -0.2), (880, up * 0.75, 0.2))]
    x = bal(d, (wood(420, rng, 0.2, 0.5, 0.06), 0, 0.5), (m, 0.03, 0.75), *g)
    return reverb(wide(x, rng, 0.35), "study", 0.18)


# What the map does when a site is done (render/gl/places/): the main building
# rises at once, the parts of a works from 0.3 s on, one every 0.25 s, the
# houses of a town one every 0.12 s.


def small(rng, hz, w=1.0):
    """A small piece set down beside the great one: a shed, a house."""
    return mix(0.24, (wood(hz, rng, 0.22, 0.3, 0.07), 0, 0.8 * w), (thump(118, 0.1, rng, 0.75, 0.07), 0, 0.3 * w))


def houses(rng, n, start, steps, loud=0.5):
    """`n` of them, one after the other, each a little further off."""
    return [(small(rng, steps[k % len(steps)] * rng.uniform(0.985, 1.015)), start + 0.12 * k, loud * (1 - 0.45 * k / n), 0.5 * np.sin(2.4 * k)) for k in range(n)]


# D F A C D, on wood.
STREET = (293.66, 349.23, 440, 523.25, 587.33)


@cue("done", -26.5, F)
def done(rng, i):
    """The scaffolding is down: two taps, the light that runs over it, and
    the sheds that go up around."""
    g = [(glass(h, rng, 0.5, 0.36, 0.25), 0.1 + 0.06 * k, 0.16 - 0.03 * k, p) for k, (h, p) in enumerate(((880, -0.3), (1174.66, 0.1), (1760, 0.35)))]
    sheds = [(small(rng, h), 0.3 + 0.25 * k, 0.34 - 0.06 * k, p) for k, (h, p) in enumerate(((330, 0.25), (294, -0.3), (349, 0.1)))]
    x = bal(1.2, (hammer(rng, 620), 0, 0.4), (hammer(rng, 700), 0.09, 0.5), *g, *sheds)
    return reverb(x, "study", 0.18)


@cue("town", -26, F)
def town(rng, i):
    """A city's scaffolding is down: the same light, and its first seven
    houses, set down one by one up the street."""
    g = [(glass(h, rng, 0.5, 0.36, 0.25), 0.1 + 0.06 * k, 0.12 - 0.02 * k, p) for k, (h, p) in enumerate(((880, -0.3), (1174.66, 0.1), (1760, 0.35)))]
    x = bal(1.4, (hammer(rng, 620), 0, 0.34), *g, *houses(rng, 7, 0.08, STREET))
    return reverb(x, "study", 0.18)


@cue("town-grows", -23.5, F)
def town_grows(rng, i):
    """A city goes up a level: the three notes of every improvement, and five
    more houses down the street."""
    notes = [(293.66 * 2, 0.0), (349.23 * 2, 0.085), (440.0 * 2, 0.17)]
    return place(rng, 1.5, (hammer(rng, 760), 0.02, 0.32), *[(norm(glass(h, rng, 0.8, 0.55, 0.3, 0.003)), 0.08 + t, 0.3, -0.15 + 0.15 * k) for k, (h, t) in enumerate(notes)],
                 *houses(rng, 5, 0.12, STREET[1:], 0.3), hz=230)
