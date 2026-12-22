"""The desk: what the hands touch. Three desks, one for each style.

Atlas is glass under a finger, Dossier is wood, paper and a stamp, Salle de
crise is a console's relays. Same gestures, same lengths, same levels."""

from dsp import *
from parts import *
from registry import cue

A = "ui/atlas"
D = "ui/dossier"
C = "ui/crise"

# D minor / F major, like everything else.
D4, F4, G4, A4, C5, D5, F5, G5, A5, C6, D6, F6, A6 = (
    293.66, 349.23, 392.0, 440.0, 523.25, 587.33, 698.46, 783.99, 880.0,
    1046.5, 1174.66, 1396.91, 1760.0,
)


def soft(hz, dur, t60, rng, attack=0.004):
    """A round tone, like the rim of a glass."""
    t = T(dur)
    x = np.sin(2 * np.pi * hz * t) + 0.16 * np.sin(4 * np.pi * hz * t) * 10 ** (-3 * t / (t60 * 0.5))
    return x * perc(dur, attack, t60)


def touch(rng, hz=250):
    return thump(hz, 0.05, rng, 0.75, 0.04)


# -------------------------------------------------------------------- Atlas


@cue("tap", -23, A, mono=True, window=0.05)
def atlas_tap(rng, i):
    return mix(0.12, (soft(D6, 0.12, 0.09, rng, 0.002), 0, 0.42), (touch(rng), 0, 0.7), (glass(3520, rng, 0.06, 0.04, 0.3), 0, 0.1))


@cue("select", -23, A, mono=True, window=0.05)
def atlas_select(rng, i):
    return mix(0.2, (soft(A5, 0.18, 0.14, rng, 0.002), 0, 0.5), (soft(D6, 0.16, 0.15, rng), 0.035, 0.4), (touch(rng), 0, 0.5))


@cue("open", -25, A)
def atlas_open(rng, i):
    w = lp(whoosh(rng, 0.24, 500, 2600, 0.45), 4200)
    x = mix(0.5, (w, 0, 0.3), (soft(D5, 0.4, 0.28, rng, 0.012), 0.03, 0.4), (soft(A5, 0.4, 0.34, rng, 0.012), 0.1, 0.36))
    return reverb(wide(x, rng, 0.35), "desk", 0.12)


@cue("close", -26, A)
def atlas_close(rng, i):
    w = lp(whoosh(rng, 0.2, 420, 2000, 0.25), 3600)
    x = mix(0.42, (w, 0, 0.3), (soft(A5, 0.3, 0.2, rng, 0.008), 0, 0.3), (soft(D5, 0.34, 0.26, rng, 0.01), 0.06, 0.42))
    return reverb(wide(x, rng, 0.35), "desk", 0.12)


@cue("on", -24, A, mono=True, window=0.05)
def atlas_on(rng, i):
    return mix(0.26, (soft(D5, 0.12, 0.1, rng, 0.003), 0, 0.42), (soft(A5, 0.2, 0.18, rng, 0.003), 0.055, 0.5), (touch(rng), 0, 0.4))


@cue("off", -25, A, mono=True, window=0.05)
def atlas_off(rng, i):
    return mix(0.26, (soft(A5, 0.12, 0.09, rng, 0.003), 0, 0.36), (soft(D5, 0.2, 0.16, rng, 0.003), 0.055, 0.5), (touch(rng), 0, 0.4))


@cue("tick", -31, A, mono=True, window=0.05)
def atlas_tick(rng, i):
    return mix(0.05, (soft(A6, 0.045, 0.035, rng, 0.001), 0, 0.3), (touch(rng, 380), 0, 0.5))


@cue("refuse", -24, A, mono=True, window=0.05)
def atlas_refuse(rng, i):
    def knock(hz):
        return mix(0.16, (soft(hz, 0.16, 0.13, rng, 0.004), 0, 0.6), (thump(130, 0.09, rng, 0.8, 0.07), 0, 0.5))

    return lp(mix(0.34, (knock(D4), 0, 1), (knock(D4 * 0.8909), 0.115, 0.95)), 2200)


@cue("confirm", -21, A)
def atlas_confirm(rng, i):
    x = mix(0.9, *[(soft(h, 0.7, 0.5, rng, 0.004), 0.062 * k, 0.4, (k - 1.5) * 0.2) for k, h in enumerate((D5, F5, A5, C6))],
            (touch(rng, 180), 0, 0.7), (st(glass(D6 * 2, rng, 0.5, 0.35, 0.3)), 0.2, 0.05))
    return reverb(x, "study", 0.1)


# ------------------------------------------------------------------ Dossier


def flick(rng, dur=0.09):
    return paper(dur, rng, 1700, 7000, 110) * env([(0, 0), (0.012, 1), (dur, 0)], dur, 2.5)


def stamp(rng):
    """The rubber stamp: the wood, the desk under it, the paper that gives."""
    return mix(0.32, (wood(190, rng, 0.25, 0.3, 0.1), 0, 0.7), (thump(82, 0.2, rng, 0.65, 0.15), 0, 0.95),
               (norm(lp(white(0.06, rng), 2600)) * perc(0.06, 0.001, 0.045), 0, 0.3), (flick(rng, 0.12), 0.07, 0.05))


@cue("tap", -23, D, mono=True, window=0.05)
def dossier_tap(rng, i):
    return mix(0.12, (wood(540, rng, 0.1, 0.35, 0.05), 0, 0.7), (flick(rng, 0.06), 0, 0.05), (touch(rng, 200), 0, 0.35))


@cue("select", -23, D, mono=True, window=0.05)
def dossier_select(rng, i):
    return mix(0.18, (flick(rng, 0.09), 0, 0.12), (wood(690, rng, 0.12, 0.4, 0.06), 0.04, 0.65), (touch(rng, 230), 0.04, 0.3))


@cue("open", -25, D)
def dossier_open(rng, i):
    slide = paper(0.3, rng, 1300, 6500, 80) * env([(0, 0), (0.09, 1), (0.3, 0)], 0.3, 1.6)
    x = mix(0.42, (slide, 0, 0.32), (wood(330, rng, 0.16, 0.2, 0.07), 0.2, 0.3), (thump(120, 0.1, rng, 0.8, 0.08), 0.2, 0.25))
    return reverb(wide(x, rng, 0.4), "desk", 0.15)


@cue("close", -25, D)
def dossier_close(rng, i):
    slide = paper(0.17, rng, 1100, 5200, 90) * env([(0, 0.2), (0.06, 1), (0.17, 0)], 0.17, 1.6)
    x = mix(0.38, (slide, 0, 0.26), (thump(105, 0.16, rng, 0.75, 0.12), 0.12, 0.6), (norm(lp(white(0.05, rng), 1500)) * perc(0.05, 0.002, 0.04), 0.12, 0.2))
    return reverb(wide(x, rng, 0.4), "desk", 0.15)


@cue("on", -24, D, mono=True, window=0.05)
def dossier_on(rng, i):
    return mix(0.2, (wood(880, rng, 0.08, 0.5, 0.035), 0, 0.4), (wood(1174, rng, 0.12, 0.5, 0.06), 0.06, 0.55), (touch(rng, 230), 0.06, 0.25))


@cue("off", -25, D, mono=True, window=0.05)
def dossier_off(rng, i):
    return mix(0.2, (wood(1046, rng, 0.08, 0.4, 0.035), 0, 0.35), (wood(698, rng, 0.12, 0.35, 0.06), 0.06, 0.6), (touch(rng, 200), 0.06, 0.25))


@cue("tick", -31, D, mono=True, window=0.05)
def dossier_tick(rng, i):
    return mix(0.05, (wood(1320, rng, 0.045, 0.4, 0.022), 0, 0.6), (click(0.01, 1500, 5000, rng), 0, 0.12))


@cue("refuse", -23, D, mono=True, window=0.05)
def dossier_refuse(rng, i):
    def knuckle(hz):
        return mix(0.16, (wood(hz, rng, 0.14, 0.15, 0.08), 0, 0.8), (thump(110, 0.1, rng, 0.8, 0.08), 0, 0.6))

    return mix(0.34, (knuckle(250), 0, 1), (knuckle(218), 0.13, 0.9))


@cue("confirm", -20, D)
def dossier_confirm(rng, i):
    x = mix(0.75, (flick(rng, 0.13), 0, 0.1), (stamp(rng), 0.13, 1), (brass(D5, rng, 0.6, 0.45, 0.2), 0.15, 0.05))
    return reverb(wide(x, rng, 0.25), "desk", 0.22)


# ---------------------------------------------------------- Salle de crise


def relay(rng, hz=2100):
    """A relay's arm: it leaves, it lands."""
    c = click(0.012, 1200, 5200, rng, 0.006)
    r = modal([hz, hz * 1.63, hz * 2.7], [0.03, 0.02, 0.012], [1, 0.5, 0.25], 0.05, rng, spread=0.01)
    return mix(0.08, (c, 0, 0.25), (r, 0, 0.35), (touch(rng, 190), 0.002, 0.7))


def tone(hz, dur, rng, bright=1500):
    """A console's tone, soft and round, never a beep."""
    x = harmonics(hz, [1, 0, 0.22, 0, 0.08], dur)
    return lp(x, bright) * env([(0, 0), (0.008, 1), (dur * 0.6, 0.7), (dur, 0)], dur, 2)


@cue("tap", -23, C, mono=True, window=0.05)
def crise_tap(rng, i):
    return relay(rng)


@cue("select", -23, C, mono=True, window=0.05)
def crise_select(rng, i):
    return mix(0.18, (relay(rng), 0, 0.8), (tone(A5, 0.12, rng, 2200), 0.02, 0.24))


@cue("open", -25, C)
def crise_open(rng, i):
    f = ramp([(0, D4), (0.14, A4), (0.34, A4)], 0.34, True)
    x = mix(0.45, (relay(rng), 0, 0.55), (tone(f, 0.34, rng, 1300), 0.02, 0.32), (steam(rng, 0.2, 1200, 3800), 0.01, 0.05))
    return reverb(wide(x, rng, 0.35), "desk", 0.15)


@cue("close", -26, C)
def crise_close(rng, i):
    f = ramp([(0, A4), (0.12, D4), (0.28, D4)], 0.28, True)
    x = mix(0.4, (tone(f, 0.28, rng, 1100), 0, 0.34), (relay(rng, 1800), 0.12, 0.55))
    return reverb(wide(x, rng, 0.35), "desk", 0.15)


@cue("on", -24, C, mono=True, window=0.05)
def crise_on(rng, i):
    return mix(0.22, (relay(rng, 2400), 0, 0.8), (tone(D5, 0.07, rng, 2200), 0.01, 0.2), (tone(A5, 0.12, rng, 2400), 0.07, 0.24))


@cue("off", -25, C, mono=True, window=0.05)
def crise_off(rng, i):
    return mix(0.22, (relay(rng, 1700), 0, 0.8), (tone(A5, 0.07, rng, 2000), 0.01, 0.17), (tone(D5, 0.12, rng, 2000), 0.07, 0.24))


@cue("tick", -31, C, mono=True, window=0.05)
def crise_tick(rng, i):
    return mix(0.05, (click(0.012, 1600, 5200, rng, 0.006), 0, 0.3), (touch(rng, 330), 0, 0.55))


@cue("refuse", -24, C, mono=True, window=0.05)
def crise_refuse(rng, i):
    def b(hz):
        return lp(harmonics(hz, [1, 0.5, 0.33, 0.2], 0.11), 620) * env([(0, 0), (0.008, 1), (0.07, 0.8), (0.11, 0)], 0.11, 1)

    return mix(0.34, (b(D4 / 1), 0, 0.5), (b(D4 / 1.189), 0.13, 0.55), (relay(rng, 1500), 0, 0.4))


@cue("confirm", -21, C)
def crise_confirm(rng, i):
    x = mix(0.9, (relay(rng), 0, 0.8), (tone(D5, 0.16, rng, 2400), 0.03, 0.28), (tone(A5, 0.5, rng, 2600), 0.14, 0.3),
            (lp(harmonics(D4 / 4, [1, 0.6, 0.3], 0.7), 300) * env([(0, 0), (0.08, 1), (0.7, 0)], 0.7), 0.02, 0.3), (relay(rng, 1800), 0.14, 0.4))
    return reverb(wide(x, rng, 0.3), "study", 0.12)
