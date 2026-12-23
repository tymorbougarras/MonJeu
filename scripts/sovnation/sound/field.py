"""Recordings of real animals, water, wind and crickets (field/CREDITS.md): the
living world is the one thing noise and sines can't say. They come out of the
workshop like the rest: cleaned, cut, heard from above, in the same rooms."""

import os
import subprocess
from functools import lru_cache

import numpy as np
from scipy import signal

from dsp import SR, fades, hp, lp, n_of, norm

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "field")


@lru_cache(maxsize=None)
def whole(name):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", os.path.join(HERE, name + ".ogg"), "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"],
        check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(float)


def clean(x, amount=2.2, floor=0.12, quiet=12):
    """Takes out what hisses all the way through. `quiet`: the share of the
    time, in %, when nothing else is heard."""
    _, _, s = signal.stft(x, SR, nperseg=2048, noverlap=1536)
    a = np.abs(s)
    hiss = np.percentile(a, quiet, axis=1, keepdims=True) * amount
    g = np.clip((a - hiss) / (a + 1e-12), floor, 1)
    g = signal.convolve2d(g, np.ones((3, 5)) / 15, mode="same", boundary="symm")
    _, y = signal.istft(s * g, SR, nperseg=2048, noverlap=1536)
    return y[: len(x)]


def take(name, at=0.0, dur=None, pitch=1.0, tidy=1.4, fin=0.012, fout=0.12):
    """One voice out of a recording: mono, clean, its loudest moment at 1.
    `pitch`: played slower below 1, the animal is bigger."""
    x = whole(name).mean(1)
    x = x[n_of(at) if at > 0 else 0 :]
    if dur:
        x = x[: n_of(dur)]
    if tidy > 0:
        x = clean(x, tidy)
    if pitch != 1.0:
        x = np.interp(np.arange(0, len(x) - 1, pitch), np.arange(len(x)), x)
    return norm(fades(hp(x, 60), fin, fout))


def place(name, dur, at=0.0, cross=2.0):
    """`dur` seconds of a place, in stereo; one shorter than that goes round."""
    y = whole(name)
    k = n_of(cross)
    # Not from its very end: there has to be a seam to go round by.
    i = n_of(at) % (len(y) - k) if at > 0 else 0
    x = y[i:]
    a = np.sqrt(np.linspace(0, 1, k))[:, None]
    b = np.sqrt(np.linspace(1, 0, k))[:, None]
    while len(x) < n_of(dur):
        x = np.concatenate([x[:-k], x[-k:] * b + y[:k] * a, y[k:]])
    return x[: n_of(dur)].copy()


def hearth(dur, at=0.0):
    """The fire, without the frying: a fire heard from above has no hiss."""
    return lp(place("fireplace", dur, at), 2300, 1)
