"""The desk: what the hands touch. Three desks, one for each style.

Atlas is glass under a finger, Dossier is wood, paper and a stamp, Salle de
crise is a console's relays. Same gestures, same lengths, same levels."""

import os
import re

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


# --------------------------------------------------- the wheel (right click)
# Drawn by styles/da/hud-wheel.css, and timed on it: the dial that opens, then
# its keys, a few, some or many, each at the moment it is dealt. Then a key
# under the pointer, one taken, one locked, and the wheel that goes away.

RINGS = {"few": 4, "some": 7, "many": 12}


def bubble(rng, hz, dur=0.12):
    """A drop of glass that swells: the note bends up as it fills."""
    f = ramp([(0, hz * 0.72), (dur * 0.45, hz), (dur, hz * 1.02)], dur, True)
    return sine(f, dur) * perc(dur, 0.012, dur * 0.9)


def ring(style, loud, first, step, note):
    """The keys of a wheel: key k is heard `first + k * step` seconds in."""
    for name, n in RINGS.items():

        def keys(rng, i, n=n):
            layers = [(note(rng, k, n), first + step * k, 1 / (1 + 0.05 * n), 0.55 * np.sin(2 * np.pi * k / n)) for k in range(n)]
            return reverb(mix(first + step * n + 0.35, *layers), "desk", 0.12)

        cue(f"wheel-{name}", loud, style)(keys)


@cue("wheel-open", -24, A)
def atlas_wheel_open(rng, i):
    """The lens swells for 0.4 s, its heart lights."""
    x = mix(0.62, (lp(whoosh(rng, 0.36, 380, 2000, 0.45), 3400), 0, 0.2), (bubble(rng, D4, 0.34), 0, 0.6), (soft(D5, 0.36, 0.26, rng, 0.05), 0.08, 0.2), (glass(D6, rng, 0.35, 0.25, 0.25), 0.2, 0.05))
    return reverb(wide(x, rng, 0.3), "desk", 0.14)


SCALE = (D5, F5, A5, C6, D6, F6, A6)
ring(A, -28, 0.05, 0.016, lambda rng, k, n: bubble(rng, SCALE[round(k * 6 / max(1, n - 1))], 0.15) * 0.4)


@cue("wheel-hover", -30, A, mono=True, window=0.05)
def atlas_wheel_hover(rng, i):
    return mix(0.09, (bubble(rng, A5, 0.08), 0, 0.5), (touch(rng, 320), 0, 0.25))


@cue("wheel-pick", -21.5, A)
def atlas_wheel_pick(rng, i):
    """The bubble taken swells once, 0.1 s, and bursts into two notes."""
    pop = norm(bp(white(0.03, rng), 900, 3600)) * perc(0.03, 0.001, 0.02)
    x = mix(0.5, (touch(rng, 170), 0, 0.7), (bubble(rng, D5, 0.12), 0, 0.5), (pop, 0.1, 0.2), (soft(A5, 0.38, 0.28, rng, 0.003), 0.1, 0.42), (soft(D6, 0.36, 0.28, rng, 0.003), 0.13, 0.3))
    return reverb(wide(x, rng, 0.25), "desk", 0.12)


@cue("wheel-blocked", -25, A, mono=True, window=0.05)
def atlas_wheel_blocked(rng, i):
    """A bubble that won't break: it shakes for 0.3 s."""
    f = ramp([(0, F4), (0.05, D4 * 0.94), (0.16, D4 * 0.9)], 0.16, True)
    b = mix(0.18, (sine(f, 0.16) * perc(0.16, 0.004, 0.13), 0, 0.7), (thump(130, 0.09, rng, 0.8, 0.07), 0, 0.5))
    return lp(mix(0.32, (b, 0, 1), (b, 0.12, 0.6)), 2000)


@cue("wheel-close", -28, A)
def atlas_wheel_close(rng, i):
    x = mix(0.24, *[(bubble(rng, h, 0.09), 0.028 * k, 0.24) for k, h in enumerate((A5, F5, D5, A4))], (lp(whoosh(rng, 0.18, 380, 1500, 0.25), 2800), 0, 0.14))
    return reverb(wide(x, rng, 0.35), "desk", 0.1)


def wax(rng):
    """The seal pressed into warm wax: soft, heavy, a little sticky."""
    give = lp(norm(bubbles(0.12, rng, 120, 260, 700)), 1200) * perc(0.12, 0.01, 0.1)
    return mix(0.3, (thump(128, 0.2, rng, 0.75, 0.13), 0, 0.7), (wood(250, rng, 0.2, 0.12, 0.08), 0, 0.5), (norm(lp(white(0.09, rng), 1300)) * perc(0.09, 0.004, 0.07), 0, 0.4), (give, 0.03, 0.14), (brass(D5, rng, 0.3, 0.2, 0.2), 0.002, 0.07))


@cue("wheel-open", -24, D)
def dossier_wheel_open(rng, i):
    """Parchment unrolls for 0.4 s; the seal lands on it at 0.165."""
    roll = paper(0.42, rng, 1100, 5200, 100) * env([(0, 0), (0.1, 1), (0.42, 0)], 0.42, 1.8)
    needle = [(brass(2093 * r, rng, 0.1, 0.05, 0.2), 0.3 + t, g) for r, t, g in ((1, 0, 0.07), (0.97, 0.05, 0.05), (1, 0.09, 0.03))]
    x = mix(0.62, (roll, 0, 0.26), (wax(rng), 0.165, 0.8), *needle)
    return reverb(wide(x, rng, 0.35), "desk", 0.16)


# A label leaves the hand, and lies down 0.34 s after.
ring(D, -28, 0.07, 0.024, lambda rng, k, n: mix(0.46, (flick(rng, 0.07), 0, 0.1), (wood(rng.uniform(560, 760), rng, 0.09, 0.3, 0.035), 0.34, 0.4), (flick(rng, 0.05), 0.34, 0.09)))


@cue("wheel-hover", -30, D, mono=True, window=0.05)
def dossier_wheel_hover(rng, i):
    return mix(0.09, (wood(1046, rng, 0.07, 0.4, 0.03), 0, 0.55), (flick(rng, 0.05), 0, 0.06))


@cue("wheel-pick", -21, D)
def dossier_wheel_pick(rng, i):
    """Stamped flat."""
    x = mix(0.42, (flick(rng, 0.09), 0, 0.08), (wax(rng), 0.06, 1.0), (wood(330, rng, 0.2, 0.3, 0.08), 0.06, 0.3))
    return reverb(wide(x, rng, 0.25), "desk", 0.2)


@cue("wheel-blocked", -25, D, mono=True, window=0.05)
def dossier_wheel_blocked(rng, i):
    """The seal is already dry: it knocks and doesn't mark."""
    k = mix(0.18, (wood(232, rng, 0.16, 0.12, 0.08), 0, 0.8), (thump(118, 0.1, rng, 0.8, 0.07), 0, 0.5))
    return mix(0.32, (k, 0, 1), (k, 0.12, 0.6), (flick(rng, 0.07), 0.05, 0.05))


@cue("wheel-close", -28, D)
def dossier_wheel_close(rng, i):
    roll = paper(0.2, rng, 1000, 4600, 120) * env([(0, 0.3), (0.05, 1), (0.2, 0)], 0.2, 1.4)
    x = mix(0.28, (roll, 0, 0.3), (wood(300, rng, 0.12, 0.2, 0.05), 0.15, 0.26))
    return reverb(wide(x, rng, 0.35), "desk", 0.13)


@cue("wheel-open", -24, C)
def crise_wheel_open(rng, i):
    """The reticle turns and closes in, locks at 0.26 s; the radar's arm goes
    round once, 0.76 s."""
    f = ramp([(0, A4 * 1.5), (0.22, D5), (0.3, D5)], 0.3, True)
    arm = sweep(pink(0.76, rng), ramp([(0, 700), (0.4, 1500), (0.76, 600)], 0.76, True), 3, "bp") * env([(0, 0), (0.1, 1), (0.6, 0.8), (0.76, 0)], 0.76)
    pan = np.sin(np.linspace(0, 2 * np.pi, n_of(0.76))) * 0.6
    a = (pan + 1) * np.pi / 4
    arm = norm(arm)
    x = mix(0.85, (tone(f, 0.3, rng, 1900), 0, 0.18), (servo(rng, 0.26, 150, 240), 0, 0.14), (np.stack([arm * np.cos(a), arm * np.sin(a)], 1), 0, 0.05), (relay(rng, 1800), 0.26, 0.9), (thump(130, 0.12, rng, 0.75, 0.09), 0.26, 0.4), (tone(A5, 0.12, rng, 2200), 0.265, 0.14))
    return reverb(x, "desk", 0.13)


ring(C, -28, 0.06, 0.034, lambda rng, k, n: mix(0.12, (relay(rng, 1900 + 60 * k), 0, 0.5), (tone(SCALE[k % 3], 0.06, rng, 2000), 0.004, 0.05)))


@cue("wheel-hover", -30, C, mono=True, window=0.05)
def crise_wheel_hover(rng, i):
    return mix(0.08, (relay(rng, 2600), 0, 0.5), (tone(A5, 0.05, rng, 2000), 0, 0.12))


@cue("wheel-pick", -21.5, C)
def crise_wheel_pick(rng, i):
    """Locked on."""
    x = mix(0.5, (relay(rng, 1900), 0, 0.9), (tone(D5, 0.05, rng, 2400), 0.01, 0.24), (tone(D5, 0.05, rng, 2400), 0.06, 0.24), (tone(A5, 0.26, rng, 2600), 0.11, 0.3), (thump(130, 0.18, rng, 0.75, 0.12), 0.11, 0.45))
    return reverb(wide(x, rng, 0.25), "desk", 0.13)


@cue("wheel-blocked", -25, C, mono=True, window=0.05)
def crise_wheel_blocked(rng, i):
    b = lp(harmonics(D4 / 1.189, [1, 0.5, 0.33, 0.2], 0.09), 560) * env([(0, 0), (0.008, 1), (0.06, 0.8), (0.09, 0)], 0.09, 1)
    return mix(0.32, (b, 0, 0.55), (b, 0.12, 0.45), (relay(rng, 1500), 0, 0.5))


@cue("wheel-close", -28, C)
def crise_wheel_close(rng, i):
    x = mix(0.26, *[(relay(rng, 2300 - 160 * k), 0.024 * k, 0.45) for k in range(4)], (tone(ramp([(0, A4), (0.16, D4)], 0.16, True), 0.16, rng, 1100), 0.02, 0.16))
    return reverb(wide(x, rng, 0.35), "desk", 0.12)


# ----------------------------------------------------------- the end screen
# Once a game, over its last chord: as long as what is drawn over the screen.


def shown(kind):
    """Seconds an effect of the interface lasts, by art direction."""
    path = os.path.join(os.path.dirname(__file__), "../../../src/client/sovnation/fx/UiFxTimes.ts")
    row = re.search(rf"^  {kind}: \{{ atlas: (\d+), dossier: (\d+), crise: (\d+) \}}", open(path).read(), re.M)
    return dict(zip((A, D, C), (int(ms) / 1000 for ms in row.groups())))


ENDS = shown("end")
# The seal of the Dossier lands (sov-fx-seal in styles/da/effects.css).
SEALED = 0.72 + 0.34


@cue("end", -25, A)
def atlas_end(rng, i):
    """Light runs over the glass from one side to the other, and its rim rings."""
    d = ENDS[A]
    f = ramp([(0, 1200), (d * 0.6, 4200), (d, 2600)], d, True)
    gleam = norm(sweep(white(d, rng), f, 7, "bp")) * env([(0, 0), (d * 0.5, 1), (d, 0)], d, 1.6)
    x = mix(d + 0.9, *[(soft(h, 1.3, 0.9, rng, 0.02), d * (0.18 + 0.17 * k), 0.34, -0.6 + 0.4 * k) for k, h in enumerate((D5, F5, A5, D6))], (gleam, 0, 0.05))
    return reverb(x, "study", 0.18)


@cue("end", -22, D)
def dossier_end(rng, i):
    """The roller of the press goes down the last page, then the seal."""
    roll = mix(ENDS[D], (paper(SEALED, rng, 700, 3200, 90, env([(0, 0), (0.25, 1), (SEALED, 0.1)], SEALED)), 0, 0.22), (wood(150, rng, 0.3, 0.2, 0.12), 0.02, 0.3))
    x = mix(ENDS[D] + 0.3, (roll, 0, 1), (hp(stamp(rng), 130), SEALED - 0.004, 1), (wood(262, rng, 0.3, 0.35, 0.1), SEALED - 0.004, 0.8), (brass(D4, rng, 0.9, 0.7, 0.15), SEALED + 0.01, 0.06))
    return reverb(wide(x, rng, 0.25), "desk", 0.24)


@cue("end", -24.5, C)
def crise_end(rng, i):
    """The radar turns once behind the last report: one echo, and it goes dark."""
    d = ENDS[C]
    turn = lp(harmonics(D4 / 2, [1, 0.4, 0.3, 0.12], d), 700) * env([(0, 0), (0.2, 0.7), (d * 0.8, 1), (d, 0)], d, 1.4)
    air = norm(sweep(white(d, rng), ramp([(0, 500), (d, 1700)], d, True), 5, "bp")) * env([(0, 0), (d * 0.7, 1), (d, 0)], d, 1.5)
    x = mix(d + 0.8, (turn, 0, 0.22), (air, 0, 0.05), (relay(rng), 0, 0.7), (tone(A5, 0.7, rng, 2400), d * 0.55, 0.26, 0.25), (tone(A5, 0.6, rng, 1400), d * 0.55 + 0.32, 0.09, 0.4), (relay(rng, 1600), d, 0.6))
    return reverb(wide(x, rng, 0.35), "study", 0.18)
