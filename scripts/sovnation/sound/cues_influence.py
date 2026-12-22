"""What one country does to another in the shadows, for gold. Nothing here says
who paid: no horn of a country, no flag, only what the land hears. Each one
starts and ends with its drawing (src/client/render/gl/influence/)."""

from cues_build import arc, machine
from cues_orders import drum
from cues_state import score
from cues_ui import stamp
from cues_war import front, volley
from dsp import *
from orch import *
from parts import *
from registry import cue

F = "influence"
RULES = drawn("../../../../../packages/engine-lib/src/game/InfluenceRules.ts")
BOOM = drawn("../influence/boom.ts")
RISING = drawn("../influence/rising.ts")
# Seconds: the dark goes from the capital to the borders.
WAVE = RULES["CYBER_WAVE_TICKS"] / 10


@cue("influence", -23.5, "order")
def order(rng, i):
    """An envelope slides over the table, a purse on top, two soft knocks:
    whoever takes it was never here."""
    slide = paper(0.42, rng, 1100, 4600, 60, env([(0, 0.1), (0.2, 1), (0.42, 0.1)], 0.42))
    purse = bal(0.5, (thump(150, 0.18, rng, 0.8, 0.13), 0, 0.7), (coin(rng, 1568, 0.3), 0.012, 0.3), (coin(rng, 1865, 0.26), 0.05, 0.2), (coin(rng, 2093, 0.22), 0.1, 0.12))
    knock = lambda hz: wood(hz, rng, 0.14, 0.3, 0.06)
    x = bal(1.5, (slide, 0, 0.42), (purse, 0.4, 0.8), (knock(262), 0.86, 0.34, 0.15), (knock(247), 1.02, 0.3, 0.15))
    return fades(reverb(wide(x, rng, 0.3), "study", 0.16), 0.0005, 0.15)


# ----------------------------------------------------------- cyberattack


@cue("cyber-on", -20, F)
def cyber_on(rng, i):
    """The capital's grid gives way, every machine of the country runs down,
    and transformers go one after the other, further and further away."""
    d = WAVE + 1.7
    run = WAVE + 0.5
    m = machine(rng, run, ramp([(0, 233), (0.12, 220), (run, 46)], run, True)) * env([(0, 0), (0.02, 1), (run * 0.75, 0.6), (run, 0)], run, 1.2)
    pops = []
    for k in range(9):
        t = 0.22 + (WAVE - 0.1) * k / 8 + rng.uniform(-0.05, 0.05)
        away = k / 9
        pan = (-1) ** k * (0.2 + 0.55 * away)
        pops.append((far(bal(0.4, (arc(rng, 0.3, 1.02 - 0.05 * k), 0, 0.8), (wood(330 - 14 * k, rng, 0.2, 0.4, 0.06), 0, 0.5)), 0.6 * away), t, 0.42 * (1 - 0.6 * away), pan))
    x = bal(d, (blast(rng, 0.9, 0.12, 0.3, 74, 260, 0.3), 0, 0.62), (arc(rng, 0.8, 1), 0, 0.5), (m, 0.04, 0.72), *pops,
            (glass(293.66, rng, 1.0, 0.6, 0.1), WAVE + 0.2, 0.18), (thump(98, 0.3, rng), WAVE + 0.2, 0.3))
    return reverb(wide(x, rng, 0.45), "field", 0.18)


@cue("cyber-over", -23, F)
def cyber_over(rng, i):
    """The relays take again one after the other, from the capital out, and
    the machines come back up to speed."""
    d = WAVE + 1.5
    m = machine(rng, d, ramp([(0, 55), (WAVE * 0.8, 220), (d, 233)], d, True)) * env([(0, 0), (0.1, 0.5), (WAVE * 0.8, 1), (d, 0)], d, 1.4)
    clicks = [(far(wood(392 + 22 * k, rng, 0.2, 0.5, 0.06), 0.07 * k), 0.02 + WAVE * k / 7, 0.4 - 0.03 * k, (-1) ** k * 0.08 * k) for k in range(7)]
    g = [(glass(h, rng, 0.9, 0.55, 0.15), t, 0.2, p) for h, t, p in ((440, WAVE * 0.45, -0.2), (587.33, WAVE * 0.7, 0.2), (880, WAVE * 0.95, 0))]
    return reverb(wide(bal(d, (m, 0, 0.7), *clicks, *g), rng, 0.4), "study", 0.18)


# --------------------------------------------------------------- embargo


def drum_overboard(rng, k=0):
    """An empty steel drum hits the water."""
    return bal(0.9, (norm(lp(metal(150 + 11 * k, rng, 0.6, 0.3, 0.3), 1500)), 0, 0.5), (thump(105, 0.2, rng), 0, 0.5), (splash(rng, 0.8, 0.3), 0.01, 0.6))


def links(rng, d, rate=30):
    n = crackle(d, rng, rate, 700, 3000, ([0, 0.15 * d, 0.8 * d, d], [0.4, 1, 0.8, 0.1]), (0.006, 0.03))
    return norm(lp(n + 0.4 * metal(420, rng, d, 0.2, 0.3) * env([(0, 1), (d, 0)], d), 3600))


@cue("embargo-on", -21, F)
def embargo_on(rng, i):
    """A line of steel drums is thrown across the mouth of the port, the chain
    runs out behind it, and pulls tight. A ship asks to go in: no answer."""
    laid = BOOM["LAID_IN"]
    d = laid + 2.6
    n = 7
    drums = [(drum_overboard(rng, k % 4), 0.1 + laid * k / n, 0.55 - 0.02 * k, (-1) ** k * 0.1 * k) for k in range(n)]
    x = bal(d, *drums, (links(rng, laid), 0.05, 0.22), (clank(rng, 175, 0.9, 0.5, 0.8), laid + 0.12, 0.6), (creak(rng, 0.8, 170, 0.8), laid + 0.2, 0.16, 0.3),
            (far(ship_horn(rng, 146.83, 0.95), 0.55), laid + 0.75, 0.3, -0.4), (lapping(rng, d - 0.4, 1.4), 0, 0.16))
    return reverb(wide(x, rng, 0.4), "field", 0.18)


@cue("embargo-over", -22.5, F)
def embargo_over(rng, i):
    """The chain is wound in, the drums knock against the quay, and two horns
    answer each other: the port is open."""
    up = BOOM["TAKEN_UP_IN"]
    d = up + 2.2
    drums = [(norm(lp(metal(160 + 14 * k, rng, 0.5, 0.2, 0.3), 1300)), 0.15 + up * k / 5, 0.26, -0.4 + 0.2 * k) for k in range(5)]
    x = bal(d, (links(rng, up, 40), 0, 0.32), *drums, (splash(rng, 0.9, 0.25), 0.1, 0.3), (clank(rng, 230, 0.6, 0.3, 0.5), up, 0.42),
            (ship_horn(rng, 220, 0.5), up + 0.25, 0.3, -0.3), (far(ship_horn(rng, 293.66, 0.9), 0.25), up + 0.75, 0.34, 0.35), (lapping(rng, d - 0.4, 1.4), 0, 0.18))
    return reverb(wide(x, rng, 0.4), "field", 0.18)


# ---------------------------------------------------------------- bounty


@cue("bounty-on", -21, F)
def bounty_on(rng, i):
    """A price on a head: a purse is emptied over the capital for a good
    second, then the poster is nailed up, three blows."""
    rain = []
    for k in range(20):
        t = 0.05 + 1.3 * rng.random() ** 1.5
        rain.append((coin(rng, rng.choice([1568, 1760, 1975.5, 2093, 2349, 2637]), 0.3), t, rng.uniform(0.12, 0.34), rng.uniform(-0.6, 0.6)))
    nail = lambda hz, g: bal(0.3, (wood(hz, rng, 0.22, 0.45, 0.08), 0, 1), (thump(140, 0.12, rng), 0, 0.7), (click(0.012, 1400, 4200, rng), 0, 0.2))
    low = play(HORN, [(1.72, "D3", 1.3, 0.55), (1.72, "Ab3", 1.3, 0.45)], 3.4, expr=[(0, 0.7), (2.0, 0.8), (3.1, 0.05)])
    x = bal(3.4, *rain, (paper(0.3, rng, 1000, 4600, 60), 1.35, 0.34), (nail(208, 1), 1.62, 0.55), (nail(220, 1), 1.86, 0.6), (nail(196, 1), 2.14, 0.72), (lp(low, 1300, 1), 0, 0.3))
    return reverb(wide(x, rng, 0.3), "study", 0.18)


@cue("bounty-paid", -20.5, F)
def bounty_paid(rng, i):
    """The poster is torn down, and the bag set down in front of me."""
    h = play(HARP, [(0.62 + 0.09 * k, n, 1.4, 0.6) for k, n in enumerate(("D4", "A4", "D5", "F5"))], 2.8)
    r = play(HORN, [(0.75, "D3", 1.2, 0.5), (0.75, "A3", 1.2, 0.5)], 2.8, expr=[(0, 0.4), (1.1, 0.9), (2.1, 0.05)])
    bag = bal(0.7, (thump(120, 0.24, rng, 0.8, 0.16), 0, 0.9), *[(coin(rng, hz, 0.34), 0.01 + 0.045 * k, 0.4 - 0.05 * k, (-1) ** k * 0.2) for k, hz in enumerate((1568, 2093, 1760, 2349, 1975.5, 2637))])
    tear = bp(white(0.34, rng), 900, 5200) * env([(0, 0), (0.05, 0.7), (0.28, 1), (0.34, 0)], 0.34) * (0.5 + 0.5 * wander(0.34, 40, rng))
    return score(2.6, (norm(tear), 0.3), (np.concatenate([np.zeros((n_of(0.42), 2)), st(bag)]), 0.9), (h, 0.6), (r, 0.35), at="study")


# ------------------------------------------------------------ guerrilla


def whistle(rng, a, b, d=0.34):
    """Two fingers in the mouth, a valley away."""
    f = ramp([(0, a * 0.94), (0.05, a), (d * 0.6, a), (d, b)], d, True) * (1 + 0.004 * np.sin(2 * np.pi * 6 * T(d)))
    x = sine(f, d) + 0.12 * sine(2 * f, d) + 0.1 * norm(bp(white(d, rng), 900, 3200))
    return norm(x) * env([(0, 0), (0.03, 1), (d - 0.06, 0.8), (d, 0)], d, 1.2)


def carbine(rng):
    """One rifle, dry, and its echo in the hills."""
    s = lp(shot(rng, 0.1), 2000)
    return bal(0.9, (s, 0, 1), (far(s, 0.6), 0.19, 0.3, 0.4), (far(s, 0.85), 0.43, 0.16, -0.4))


@cue("guerrilla-on", -21, F)
def guerrilla_on(rng, i):
    """A whistle in the hills, another one answers. Carts are turned over
    across the road, then the first shots."""
    up = RISING["RISES_IN"]
    d = up + 1.4
    bars = [(bal(0.5, (wood(hz, rng, 0.4, 0.5, 0.12), 0, 0.9), (wood(hz * 0.71, rng, 0.4, 0.3, 0.14), 0.05, 0.6), (thump(110, 0.2, rng), 0, 0.5)), t, g, p) for hz, t, g, p in ((247, 1.1, 0.5, -0.5), (196, 1.42, 0.55, -0.35), (262, 1.95, 0.42, 0.45), (208, 2.2, 0.5, 0.5))]
    shots = [(carbine(rng), t, g, p) for t, g, p in ((2.55, 0.42, 0.3), (2.95, 0.5, -0.5), (3.12, 0.44, -0.4), (3.6, 0.32, 0.6))]
    run = [(step(rng, 4, 0.08), 0.7 + 0.24 * k, 0.12 + 0.02 * k) for k in range(8)]
    x = bal(d, (far(whistle(rng, 1174.66, 1568), 0.35), 0, 0.34, -0.45), (far(whistle(rng, 1174.66, 1760), 0.55), 0.5, 0.26, 0.5), *bars, *shots, *run)
    return reverb(wide(x, rng, 0.35), "field", 0.24)


@cue("guerrilla-won", -21, F)
def guerrilla_won(rng, i):
    """The land is theirs again: a last shot, the whistle goes up, and the bell
    of a village."""
    d = 3.6
    x = bal(d, (carbine(rng), 0, 0.34, -0.3), (far(whistle(rng, 1174.66, 1760, 0.4), 0.2), 0.35, 0.34, 0.2), (st(play(TUBULAR, [(0.75, "D4", 1.6, 0.6), (1.3, "A4", 2.0, 0.65)], d)), 0, 0.5),
            (flag(rng, 0.8, 5), 0.9, 0.22, -0.2))
    return reverb(wide(x, rng, 0.35), "field", 0.24)


@cue("guerrilla-lost", -23, F)
def guerrilla_lost(rng, i):
    """They are gone: two shots, the same whistle, down this time, and boots
    that run away."""
    d = 2.9
    run = [(far(step(rng, 5, 0.08), 0.1 * k), 0.75 + 0.21 * k, 0.3 * (1 - k / 9)) for k in range(8)]
    x = bal(d, (carbine(rng), 0, 0.42, 0.4), (carbine(rng), 0.24, 0.34, -0.3), (far(whistle(rng, 1396.91, 932.33, 0.5), 0.35), 0.5, 0.3), *run)
    return reverb(wide(x, rng, 0.35), "field", 0.24)


@cue("guerrilla", -31, F, loop=1.5, kbps=80, window=3.0, low=-3.0)
def guerrilla(rng, i):
    """As long as it lasts: a rifle here, two there, nothing for a while."""
    dur, cross = 13.0, 1.5
    d = dur + cross
    x = np.zeros((n_of(d) + SR, 2))
    t = 0.3
    while t < d - 1:
        for k in range(rng.integers(1, 4)):
            s = st(carbine(rng), 0)
            pan = rng.uniform(-0.8, 0.8)
            a = (np.clip(pan, -1, 1) + 1) * np.pi / 4
            s = s * np.array([np.cos(a), np.sin(a)]) * rng.uniform(0.35, 1)
            j = int((t + k * rng.uniform(0.09, 0.3)) * SR)
            m = min(len(s), len(x) - j)
            x[j : j + m] += s[:m]
        t += rng.uniform(0.5, 1.7)
    y = front(rng, d, (reverb(x, "field", 0.3)[: n_of(d)], 1.0), (wide(rustle(rng, d, 600, 2600, 3), rng, 0.8), 0.12))
    return loop(y, cross)


# ---------------------------------------------------------- mobilization


def tocsin(rng, hz, d=1.6):
    """A village bell rung in haste."""
    return norm(lp(modal([hz * r for r in (0.5, 1, 1.19, 1.5, 2, 2.6)], [1.5, 1.2, 0.8, 0.6, 0.45, 0.25], [0.5, 1, 0.5, 0.3, 0.4, 0.15], d, rng), 3600))


@cue("mobilization-on", -20.5, F)
def mobilization_on(rng, i):
    """The bells of one town, then of the next ones, ring in haste; the drum
    takes over, and the boots leave for the border."""
    d = 7.4
    bells = [(far(tocsin(rng, hz), a), t, g, p) for t0, hz, a, g0, p in ((0, 440, 0.05, 0.9, -0.2), (0.7, 523.25, 0.3, 0.6, 0.5), (1.5, 392, 0.5, 0.5, -0.6)) for t, g in ((t0 + 0.42 * k, g0 * (1 - 0.13 * k)) for k in range(5))]
    pace = 0.5
    boots = [(step(rng, 22, 0.05), 2.4 + pace * k, 0.5 * min(1, 0.45 + 0.2 * k) * (1 if k < 6 else 1 - 0.2 * (k - 5))) for k in range(10)]
    side = [(drum(rng, 150, 0.8), 2.4 + pace * k + o, g) for k in range(8) for o, g in ((0, 0.3), (0.25, 0.14), (0.375, 0.16))]
    return reverb(wide(bal(d, *bells, *boots, *side), rng, 0.3), "field", 0.2)


@cue("mobilization-over", -23, F)
def mobilization_over(rng, i):
    """They come home: the step slackens and stops, arms are put down, one bell
    without haste."""
    d = 4.6
    boots = [(step(rng, 14, 0.08 + 0.02 * k), t, 0.5 - 0.06 * k) for k, t in enumerate((0, 0.52, 1.08, 1.7, 2.4))]
    arms = [(wood(hz, rng, 0.25, 0.35, 0.09), t, 0.2, p) for hz, t, p in ((233, 1.95, -0.4), (262, 2.1, 0.3), (220, 2.5, 0.1))]
    x = bal(d, *boots, *arms, (tocsin(rng, 349.23, 2.2), 1.5, 0.42), (tocsin(rng, 349.23, 2.2), 2.6, 0.34))
    return reverb(wide(x, rng, 0.35), "field", 0.22)


# ----------------------------------------------------------- mercenaries


@cue("mercenaries", -19.5, "alert")
def mercenaries(rng, i):
    """Soldiers without a flag are on their way: a slack drum, no horn, boots
    in the dark, and a bolt that is drawn. Each beat nearer than the last."""
    d = 3.6
    slack = lambda k: bal(0.7, (thump(118, 0.4, rng, 0.75, 0.26), 0, 0.6), (drum(rng, 156, 0.12), 0, 0.9), (wood(233, rng, 0.3, 0.2, 0.12), 0, 0.35))
    beats = [(far(slack(k), 0.6 * (1 - k / 4)), t, 0.42 + 0.14 * k) for k, t in enumerate((0, 0.62, 1.24, 1.86))]
    boots = [(far(step(rng, 12, 0.05), 0.55 * (1 - k / 8)), 0.31 * k, 0.2 + 0.06 * k) for k in range(8)]
    bolt = bal(0.4, (metal(620, rng, 0.2, 0.06, 0.4), 0, 0.6), (metal(480, rng, 0.25, 0.09, 0.4), 0.13, 0.8), (wood(300, rng, 0.15, 0.4, 0.05), 0.13, 0.5))
    low = play(TREMOLO, [(1.2, "D3", 2.0, 0.7), (1.2, "Eb3", 2.0, 0.62)], d, expr=[(0, 0.1), (1.9, 0.8), (3.2, 0.05)])
    x = bal(d, *beats, *boots, (lp(low, 1500, 1), 0, 0.34), (bolt, 2.34, 0.46, 0.2))
    return reverb(wide(x, rng, 0.35), "field", 0.18)


@cue("mercenaries-land", -21, F)
def mercenaries_land(rng, i):
    """They are ashore, or down: four companies, one after the other. No cry,
    no order shouted: boots, canvas, and they fire."""
    d = 5.4
    waves = [(step(rng, 12, 0.08), t + 0.18 * k, 0.55 - 0.08 * k, p) for t, p in ((0, -0.3), (0.8, 0.4), (1.1, -0.5), (1.6, 0.2)) for k in range(4)]
    canvas = [(norm(bp(white(0.3, rng), 300, 1800)) * env([(0, 0), (0.05, 1), (0.3, 0)], 0.3), t, 0.2, p) for t, p in ((0.15, 0.3), (0.95, -0.4), (1.7, 0.1))]
    fire = [(shot(rng, 0.06), 1.2 + 3.2 * k / 18 + rng.uniform(0, 0.12), rng.uniform(0.14, 0.32), rng.uniform(-0.7, 0.7)) for k in range(18)]
    x = bal(d, *waves, *canvas, *fire, (blast(rng, 0.8, 0.12, 0.2, 84, 300, 0.6), 2.3, 0.3, -0.3))
    return reverb(wide(x, rng, 0.3), "field", 0.18)


@cue("mercenaries-leave", -23.5, F)
def mercenaries_leave(rng, i):
    """The pay is over: the bag changes hands, the canvas comes down, and the
    boots go, further and further."""
    d = 4.2
    bag = bal(0.5, (thump(140, 0.18, rng), 0, 0.7), (coin(rng, 1568), 0.01, 0.35), (coin(rng, 1865), 0.06, 0.25))
    canvas = norm(bp(pink(0.7, rng), 260, 1700) * wander(0.7, 9, rng)) * env([(0, 0), (0.1, 1), (0.7, 0)], 0.7)
    boots = [(far(step(rng, 12, 0.07), 0.12 * k), 1.1 + 0.36 * k, 0.5 * (1 - k / 9)) for k in range(8)]
    return reverb(wide(bal(d, (bag, 0, 0.6), (canvas, 0.45, 0.4), *boots), rng, 0.35), "field", 0.2)
