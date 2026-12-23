"""The desk again: the smallest gestures. What the hand passes over, types,
turns, takes and lets go. Heard a hundred times an hour, so nearly nothing:
the material alone, hardly a note."""

from cues_ui import A, A4, A5, C, C6, D, D4, D5, D6, F5, F6, bubble, flick, relay, soft, tone, touch
from dsp import *
from parts import *
from registry import cue

SMALL = dict(mono=True, window=0.05)

# ------------------------------------------------------------ passing over


@cue("hover", -36, A, **SMALL)
def atlas_hover(rng, i):
    return mix(0.07, (soft(F6, 0.06, 0.045, rng, 0.004), 0, 0.3), (touch(rng, 420), 0, 0.2))


@cue("hover", -36, D, **SMALL)
def dossier_hover(rng, i):
    return mix(0.07, (flick(rng, 0.06), 0, 0.3), (wood(1240, rng, 0.05, 0.3, 0.02), 0, 0.2))


@cue("hover", -36, C, **SMALL)
def crise_hover(rng, i):
    return mix(0.06, (tone(D6, 0.05, rng, 2400), 0, 0.22), (touch(rng, 360), 0, 0.2))


# ------------------------------------------------------------------ typing


@cue("key", -33, A, variants=3, **SMALL)
def atlas_key(rng, i):
    return mix(0.06, (touch(rng, 340 + 40 * i), 0, 0.6), (glass(2794 + 180 * i, rng, 0.05, 0.03, 0.2), 0, 0.1))


@cue("key", -32, D, variants=3, **SMALL)
def dossier_key(rng, i):
    """A typewriter, felt under it."""
    arm = mix(0.09, (wood(620 + 50 * i, rng, 0.06, 0.45, 0.02), 0, 0.5), (lp(metal(1500 + 120 * i, rng, 0.06, 0.02, 0.3), 3800), 0.004, 0.16), (thump(190, 0.06, rng, 0.8, 0.04), 0.002, 0.6))
    return lp(arm, 4200)


@cue("key", -33, C, variants=3, **SMALL)
def crise_key(rng, i):
    return mix(0.07, (click(0.01, 1000, 4200, rng, 0.005), 0, 0.3), (touch(rng, 230 + 30 * i), 0.002, 0.7))


# ------------------------------------------------------- a list that turns


@cue("scroll", -37, A, **SMALL)
def atlas_scroll(rng, i):
    return mix(0.04, (soft(A5, 0.035, 0.028, rng, 0.002), 0, 0.3), (touch(rng, 420), 0, 0.4))


@cue("scroll", -37, D, **SMALL)
def dossier_scroll(rng, i):
    return mix(0.06, (flick(rng, 0.05), 0, 0.5), (touch(rng, 300), 0, 0.25))


@cue("scroll", -37, C, **SMALL)
def crise_scroll(rng, i):
    return mix(0.03, (click(0.008, 1400, 4600, rng, 0.004), 0, 0.3), (touch(rng, 400), 0, 0.4))


# --------------------------------------------------- a word from the game


@cue("note", -27, A)
def atlas_note(rng, i):
    x = mix(0.6, (bubble(rng, D5, 0.12), 0, 0.35), (soft(A5, 0.45, 0.32, rng, 0.004), 0.07, 0.32), (touch(rng, 260), 0, 0.2))
    return reverb(wide(x, rng, 0.25), "desk", 0.14)


@cue("note", -27, D)
def dossier_note(rng, i):
    """A slip of paper laid on the desk."""
    slide = paper(0.16, rng, 1300, 5600, 90) * env([(0, 0), (0.05, 1), (0.16, 0)], 0.16, 1.6)
    x = mix(0.4, (slide, 0, 0.3), (thump(150, 0.08, rng, 0.8, 0.06), 0.13, 0.45), (wood(470, rng, 0.1, 0.25, 0.05), 0.13, 0.3))
    return reverb(wide(x, rng, 0.35), "desk", 0.15)


@cue("note", -27, C)
def crise_note(rng, i):
    """The ticker prints a line."""
    prints = [(click(0.008, 1100, 4200, rng, 0.004), 0.022 * k, 0.16) for k in range(7)]
    x = mix(0.45, *prints, (relay(rng, 1700), 0.17, 0.5), (tone(D5, 0.14, rng, 1800), 0.17, 0.16))
    return reverb(wide(x, rng, 0.3), "desk", 0.13)


# ------------------------------------------------------- taken, let go


@cue("grab", -30, A, **SMALL)
def atlas_grab(rng, i):
    return mix(0.14, (bubble(rng, A4, 0.12), 0, 0.5), (touch(rng, 230), 0, 0.4))


@cue("grab", -30, D, **SMALL)
def dossier_grab(rng, i):
    return mix(0.14, (flick(rng, 0.08), 0, 0.2), (wood(420, rng, 0.1, 0.25, 0.05), 0.01, 0.55))


@cue("grab", -30, C, **SMALL)
def crise_grab(rng, i):
    return mix(0.12, (relay(rng, 2200), 0, 0.6), (tone(D4, 0.1, rng, 1200), 0.005, 0.2))


@cue("drop", -27, A, **SMALL)
def atlas_drop(rng, i):
    return mix(0.22, (soft(A5, 0.1, 0.08, rng, 0.003), 0, 0.3), (soft(D5, 0.2, 0.15, rng, 0.003), 0.045, 0.45), (touch(rng, 180), 0.04, 0.6))


@cue("drop", -27, D, **SMALL)
def dossier_drop(rng, i):
    return mix(0.2, (wood(300, rng, 0.16, 0.25, 0.08), 0, 0.7), (thump(120, 0.12, rng, 0.75, 0.09), 0, 0.5), (flick(rng, 0.07), 0.01, 0.1))


@cue("drop", -27, C, **SMALL)
def crise_drop(rng, i):
    return mix(0.18, (relay(rng, 1600), 0, 0.8), (tone(A5, 0.1, rng, 2000), 0.03, 0.2))


# ---------------------------------------------- a thing done, once and for all


@cue("done", -24, A)
def atlas_done(rng, i):
    x = mix(0.8, *[(soft(h, 0.6, 0.42, rng, 0.004), 0.075 * k, 0.36, -0.2 + 0.2 * k) for k, h in enumerate((A5, C6, F6))], (touch(rng, 220), 0, 0.4))
    return reverb(x, "desk", 0.16)


@cue("done", -24, D)
def dossier_done(rng, i):
    """A tick of the pen, and the line is struck."""
    pen = lambda d: norm(bp(white(d, rng), 1500, 5200)) * env([(0, 0), (d * 0.3, 1), (d, 0)], d, 1.5)
    x = mix(0.6, (pen(0.07), 0, 0.2), (pen(0.16), 0.1, 0.26), (wood(520, rng, 0.2, 0.3, 0.09), 0.27, 0.5), (brass(A5, rng, 0.4, 0.3, 0.2), 0.27, 0.07))
    return reverb(wide(x, rng, 0.3), "desk", 0.18)


@cue("done", -24, C)
def crise_done(rng, i):
    x = mix(0.6, (relay(rng, 2300), 0, 0.6), (tone(D5, 0.08, rng, 2400), 0.01, 0.22), (relay(rng, 1900), 0.1, 0.5), (tone(F5, 0.08, rng, 2400), 0.1, 0.22), (tone(A5, 0.3, rng, 2500), 0.2, 0.28))
    return reverb(wide(x, rng, 0.25), "desk", 0.13)


# ------------------------------------------- the eye flies to another place


@cue("glide", -30, A)
def atlas_glide(rng, i):
    w = lp(whoosh(rng, 0.5, 320, 1500, 0.4), 2400)
    return reverb(wide(mix(0.6, (w, 0, 0.6), (soft(D5, 0.4, 0.3, rng, 0.12), 0.1, 0.12)), rng, 0.6), "desk", 0.12)


@cue("glide", -30, D)
def dossier_glide(rng, i):
    """The map is pulled across the table."""
    pull = paper(0.5, rng, 700, 3000, 60) * env([(0, 0), (0.18, 1), (0.5, 0)], 0.5, 1.6)
    return reverb(wide(mix(0.6, (pull, 0, 0.6), (lp(whoosh(rng, 0.45, 260, 900, 0.4), 1500), 0, 0.3)), rng, 0.6), "desk", 0.14)


@cue("glide", -30, C)
def crise_glide(rng, i):
    return reverb(wide(mix(0.6, (servo(rng, 0.42, 150, 230) * env([(0, 0), (0.1, 1), (0.34, 1), (0.42, 0)], 0.42), 0, 0.3), (lp(whoosh(rng, 0.45, 300, 1100, 0.4), 1800), 0, 0.35), (relay(rng, 1700), 0.42, 0.4)), rng, 0.5), "desk", 0.12)


# ----------------------------------- the enemies' map (space key): laid, lifted


@cue("study", -25, A)
def atlas_study(rng, i):
    """The glass darkens, and the borders light up one after the other."""
    w = lp(whoosh(rng, 0.4, 700, 260, 0.3), 1900)
    x = mix(0.9, (w, 0, 0.45), *[(soft(h, 0.5, 0.35, rng, 0.02), 0.09 + 0.06 * k, 0.24, -0.5 + 0.33 * k) for k, h in enumerate((D5, F5, A5, D6))])
    return reverb(x, "desk", 0.18)


@cue("study", -25, D)
def dossier_study(rng, i):
    """Another map rolled out over the first, a weight on its corner."""
    roll = paper(0.45, rng, 900, 4600, 90) * env([(0, 0), (0.12, 1), (0.45, 0.1)], 0.45, 1.5)
    x = mix(0.8, (roll, 0, 0.45), (thump(118, 0.16, rng, 0.75, 0.12), 0.42, 0.6), (brass(D5, rng, 0.35, 0.25, 0.2), 0.42, 0.06), (wood(240, rng, 0.2, 0.2, 0.08), 0.42, 0.4))
    return reverb(wide(x, rng, 0.5), "desk", 0.2)


@cue("study", -25, C)
def crise_study(rng, i):
    """The room goes dark, the big board comes on."""
    hum = lp(harmonics(D4 / 2, [1, 0.6, 0.4, 0.2], 0.7), 620) * env([(0, 0), (0.15, 1), (0.7, 0)], 0.7, 1.5)
    x = mix(0.85, (relay(rng, 1500), 0, 0.8), (hum, 0.02, 0.32), *[(relay(rng, 2000 + 150 * k), 0.16 + 0.06 * k, 0.4, -0.5 + 0.33 * k) for k in range(4)], (tone(A5, 0.2, rng, 2000), 0.38, 0.12))
    return reverb(wide(x, rng, 0.3), "desk", 0.15)


@cue("study-off", -28, A)
def atlas_study_off(rng, i):
    x = mix(0.5, (lp(whoosh(rng, 0.3, 300, 900, 0.3), 1900), 0, 0.4), *[(soft(h, 0.24, 0.16, rng, 0.006), 0.04 * k, 0.24) for k, h in enumerate((A5, F5, D5))])
    return reverb(wide(x, rng, 0.4), "desk", 0.13)


@cue("study-off", -28, D)
def dossier_study_off(rng, i):
    roll = paper(0.28, rng, 1000, 5000, 120) * env([(0, 0.2), (0.08, 1), (0.28, 0)], 0.28, 1.4)
    return reverb(wide(mix(0.4, (roll, 0, 0.5), (wood(330, rng, 0.12, 0.2, 0.05), 0.24, 0.3)), rng, 0.4), "desk", 0.15)


@cue("study-off", -28, C)
def crise_study_off(rng, i):
    f = ramp([(0, D4), (0.25, D4 / 2)], 0.25, True)
    return reverb(wide(mix(0.4, (relay(rng, 1900), 0, 0.6), (tone(f, 0.25, rng, 900), 0.01, 0.3), (relay(rng, 1500), 0.2, 0.5)), rng, 0.3), "desk", 0.13)
