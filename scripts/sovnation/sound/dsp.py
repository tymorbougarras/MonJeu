"""SovNation's sound workshop: the raw matter every sound is made of.

Everything the game plays is made here, from noise, sines and a small set of
real instruments (orch.py), so that the whole game shares one matter, one room
and one key. No sound is taken from another game.
"""

import zlib
from functools import lru_cache

import numpy as np
from numba import njit
from scipy import signal

SR = 44100


def rng_of(name):
    """The same name always gives the same sound."""
    return np.random.default_rng(zlib.crc32(name.encode()))


def n_of(dur):
    return max(1, int(round(dur * SR)))


def T(dur):
    return np.arange(n_of(dur)) / SR


# ------------------------------------------------------------------- shapes


def env(points, dur, curve=3.0):
    """Piecewise envelope through (time, level); `curve` bends the falls so
    that they sound like matter dying down, not like a fader."""
    t = T(dur)
    out = np.zeros_like(t)
    pts = [(0.0, points[0][1])] + list(points) if points[0][0] > 0 else list(points)
    for (t0, a), (t1, b) in zip(pts, pts[1:]):
        m = (t >= t0) & (t < t1)
        x = (t[m] - t0) / max(1e-9, t1 - t0)
        if b < a and curve > 0:
            y = (np.exp(-curve * x) - np.exp(-curve)) / (1 - np.exp(-curve))
            out[m] = b + (a - b) * y
        else:
            out[m] = a + (b - a) * x
    out[t >= pts[-1][0]] = pts[-1][1]
    return out


def ramp(points, dur, log=False):
    """Values through (time, value) points, straight or in ratios (for Hz)."""
    t = T(dur)
    xs = [p[0] for p in points]
    ys = np.array([p[1] for p in points], float)
    if log:
        return np.exp(np.interp(t, xs, np.log(ys)))
    return np.interp(t, xs, ys)


def perc(dur, attack=0.002, t60=None):
    """A struck thing: quick rise, then a fall of 60 dB in t60 seconds."""
    t = T(dur)
    t60 = t60 or dur
    e = 10 ** (-3 * t / t60)
    a = n_of(attack)
    if a > 1:
        e[: min(a, len(e))] *= 0.5 - 0.5 * np.cos(
            np.pi * np.arange(min(a, len(e))) / a
        )
    return e


def fades(x, fin=0.002, fout=0.02):
    x = np.array(x, float)
    a, b = min(n_of(fin), len(x) // 2), min(n_of(fout), len(x) // 2)
    w = 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
    v = 0.5 + 0.5 * np.cos(np.pi * np.arange(b) / b)
    if x.ndim == 2:
        w, v = w[:, None], v[:, None]
    x[:a] *= w
    x[-b:] *= v
    return x


def wander(dur, rate, rng, lo=0.0, hi=1.0):
    """A slow random line, `rate` turns a second."""
    k = max(4, int(dur * rate) + 4)
    pts = rng.random(k)
    x = np.linspace(0, k - 1, n_of(dur))
    i = np.clip(x.astype(int), 0, k - 2)
    f = x - i
    f = f * f * (3 - 2 * f)
    y = pts[i] * (1 - f) + pts[i + 1] * f
    return lo + (hi - lo) * y


# -------------------------------------------------------------------- noise


def white(dur, rng):
    return rng.standard_normal(n_of(dur))


def colored(dur, rng, slope):
    """Noise falling `slope` dB an octave (3 pink, 6 brown)."""
    n = n_of(dur)
    s = np.fft.rfft(rng.standard_normal(n))
    f = np.maximum(np.fft.rfftfreq(n, 1 / SR), 20.0)
    s *= (f / 1000.0) ** (-slope / 6.02)
    x = np.fft.irfft(s, n)
    return x / (np.std(x) + 1e-12)


def pink(dur, rng):
    return colored(dur, rng, 3)


def brown(dur, rng):
    return colored(dur, rng, 6)


# ------------------------------------------------------------------ filters


@lru_cache(maxsize=512)
def _sos(kind, lo, hi, order):
    ny = SR / 2 * 0.98
    if kind == "bp":
        return signal.butter(order, [lo, min(hi, ny)], "bandpass", fs=SR, output="sos")
    if kind == "lp":
        return signal.butter(order, min(lo, ny), "lowpass", fs=SR, output="sos")
    return signal.butter(order, lo, "highpass", fs=SR, output="sos")


def bp(x, lo, hi, order=2):
    return signal.sosfilt(_sos("bp", float(lo), float(hi), order), x, axis=0)


def lp(x, hz, order=2):
    return signal.sosfilt(_sos("lp", float(hz), 0.0, order), x, axis=0)


def hp(x, hz, order=2):
    return signal.sosfilt(_sos("hp", float(hz), 0.0, order), x, axis=0)


@njit(cache=True)
def _svf(x, hz, q, mode):
    low = band = 0.0
    out = np.empty_like(x)
    # Two passes a sample: steady up to high cutoffs.
    for i in range(len(x)):
        f = 2.0 * np.sin(np.pi * min(hz[i], 9000.0) / 88200.0)
        d = 1.0 / q
        for _ in range(2):
            low += f * band
            high = x[i] - low - d * band
            band += f * high
        out[i] = low if mode == 0 else (band if mode == 1 else high)
    return out


def sweep(x, hz, q=0.8, mode="lp"):
    """A filter whose cutoff moves (`hz`: one value a sample)."""
    hz = np.broadcast_to(np.asarray(hz, float), x.shape).copy()
    return _svf(
        np.asarray(x, float).copy(), hz, float(q), {"lp": 0, "bp": 1, "hp": 2}[mode]
    )


def tilt(x, low_db=0.0, high_db=0.0, at=900.0):
    """More or less body, more or less light."""
    n = len(x)
    s = np.fft.rfft(x, axis=0)
    f = np.maximum(np.fft.rfftfreq(n, 1 / SR), 1.0)
    r = 1 / (1 + (at / f) ** 2)
    g = 10 ** ((low_db * (1 - r) + high_db * r) / 20)
    return np.fft.irfft(s * (g[:, None] if x.ndim == 2 else g), n, axis=0)


def bell_eq(x, hz, db, width=1.0):
    n = len(x)
    s = np.fft.rfft(x, axis=0)
    f = np.maximum(np.fft.rfftfreq(n, 1 / SR), 1.0)
    g = 10 ** (db * np.exp(-((np.log2(f / hz) / width) ** 2)) / 20)
    return np.fft.irfft(s * (g[:, None] if x.ndim == 2 else g), n, axis=0)


# ------------------------------------------------------------------- voices


def sine(hz, dur, phase=0.0):
    hz = np.broadcast_to(np.asarray(hz, float), (n_of(dur),))
    return np.sin(phase + 2 * np.pi * np.cumsum(hz) / SR)


def harmonics(hz, amps, dur, detune=0.0, rng=None):
    out = np.zeros(n_of(dur))
    for k, a in enumerate(amps, 1):
        d = 1 + detune * (rng.standard_normal() if rng is not None else 0)
        out += a * sine(np.asarray(hz) * k * d, dur, (k * 1.7) % 6.28)
    return out


def modal(freqs, t60s, amps, dur, rng, attack=0.0008, spread=0.0):
    """A struck object: one dying sine for each way it can shake."""
    t = T(dur)
    out = np.zeros_like(t)
    for f, d, a in zip(freqs, t60s, amps):
        f = f * (1 + spread * rng.standard_normal())
        if f > SR * 0.45:
            continue
        out += a * np.sin(2 * np.pi * f * t + rng.random() * 0.6) * 10 ** (-3 * t / d)
    k = n_of(attack)
    if k > 1:
        k = min(k, len(out))
        out[:k] *= np.linspace(0, 1, k)
    return out


def click(dur, lo, hi, rng, t60=None):
    """The touch itself, before the object rings."""
    x = bp(white(dur + 0.02, rng), lo, hi)[n_of(0.02) :]
    x = x[: n_of(dur)]
    return x * perc(len(x) / SR, 0.0005, t60 or dur)


WOOD = [1, 1.58, 2.24, 2.92, 4.1]
BRASS = [1, 2.0, 2.76, 4.07, 5.4, 8.93]
GLASS = [1, 2.32, 4.25, 6.63]
PLATE = [1, 1.52, 1.93, 2.55, 2.98, 3.72, 4.44, 5.3, 6.1, 7.2]


def wood(hz, rng, dur=0.22, bright=0.5, t60=0.09):
    m = modal(
        [hz * r for r in WOOD],
        [t60 / (1 + 0.5 * i) for i in range(5)],
        [1, 0.55, 0.32 * (0.5 + bright), 0.2 * bright, 0.1 * bright],
        dur,
        rng,
        spread=0.006,
    )
    c = click(dur, 500, 1500 + 3500 * bright, rng, 0.012)
    return m * 0.8 + c * 0.35


def brass(hz, rng, dur=0.8, t60=0.7, bright=0.5):
    return modal(
        [hz * r for r in BRASS],
        [t60 / (1 + 0.7 * i) for i in range(6)],
        [1, 0.5, 0.4 * (0.5 + bright), 0.2 * bright, 0.15 * bright, 0.06 * bright],
        dur,
        rng,
        spread=0.002,
    )


def glass(hz, rng, dur=0.6, t60=0.45, bright=0.5, attack=0.002):
    return modal(
        [hz * r for r in GLASS],
        [t60 / (1 + 1.1 * i) for i in range(4)],
        [1, 0.32 * (0.4 + bright), 0.14 * bright, 0.05 * bright],
        dur,
        rng,
        attack=attack,
        spread=0.001,
    )


def metal(hz, rng, dur=0.6, t60=0.4, bright=0.6):
    k = len(PLATE)
    return modal(
        [hz * r for r in PLATE],
        [t60 * (0.5 + rng.random() * 0.8) / (1 + 0.25 * i) for i in range(k)],
        [(0.6 + 0.4 * rng.random()) * (bright ** (i * 0.45)) for i in range(k)],
        dur,
        rng,
        spread=0.012,
    )


def thump(hz, dur, rng, drop=0.5, t60=None, drive=0.0):
    """A weight coming down: a low note that falls."""
    t = T(dur)
    f = hz * (drop + (1 - drop) * np.exp(-t * 28))
    x = sine(f, dur) * perc(dur, 0.003, t60 or dur)
    if drive > 0:
        x = np.tanh(x * (1 + 3 * drive)) / np.tanh(1 + 3 * drive)
    return x


def paper(dur, rng, lo=1400, hi=7500, grains=60, shape=None):
    """Paper moving: a hiss broken into many small creases."""
    n = n_of(dur)
    x = bp(white(dur, rng), lo, hi)
    g = np.zeros(n)
    for _ in range(int(grains * dur) + 3):
        i = rng.integers(0, max(1, n - 200))
        k = int(rng.uniform(0.002, 0.018) * SR)
        k = min(k, n - i)
        g[i : i + k] += rng.uniform(0.2, 1) ** 2 * np.hanning(k)
    base = 0.12
    x = x * (base + g)
    return x * (shape if shape is not None else 1)


def crackle(dur, rng, per_s, lo=600, hi=5000, dens=None, t60=(0.004, 0.03)):
    """Debris, embers: small dry knocks, rarer and rarer if `dens` says so."""
    n = n_of(dur)
    out = np.zeros(n + n_of(0.1))
    k = rng.poisson(per_s * dur)
    for _ in range(k):
        u = rng.random()
        at = u * dur
        if dens is not None and rng.random() > np.interp(at, dens[0], dens[1]):
            continue
        i = int(at * SR)
        d = rng.uniform(*t60)
        m = n_of(d)
        f = np.exp(rng.uniform(np.log(lo), np.log(hi)))
        tt = np.arange(m) / SR
        g = np.sin(2 * np.pi * f * tt) * 0.5 + rng.standard_normal(m) * 0.5
        out[i : i + m] += g * np.exp(-6.9 * tt / d) * rng.uniform(0.15, 1) ** 2
    return lp(out[:n], hi * 1.3)


def bubbles(dur, rng, per_s, lo=300, hi=1400):
    n = n_of(dur)
    out = np.zeros(n + n_of(0.2))
    for _ in range(rng.poisson(per_s * dur)):
        i = int(rng.random() * n * 0.95)
        d = rng.uniform(0.02, 0.09)
        f0 = np.exp(rng.uniform(np.log(lo), np.log(hi)))
        tt = T(d)
        f = f0 * (1 + 0.6 * tt / d)
        out[i : i + len(tt)] += (
            np.sin(2 * np.pi * np.cumsum(f) / SR) * np.hanning(len(tt)) * rng.uniform(0.1, 1)
        )
    return out[:n]


def drive(x, k=1.0):
    return np.tanh(x * k) / np.tanh(k)


# -------------------------------------------------------------------- space


def st(x, pan=0.0):
    """One ear's worth of sound, placed (-1 left, 1 right)."""
    if x.ndim == 2:
        return x
    a = (pan + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], 1) * np.sqrt(2)


def wide(x, rng, amount=0.4, ms=11):
    """A little width, without the hollow of a plain echo."""
    if x.ndim == 2:
        return x
    n = len(x)
    k = 32
    d = rng.uniform(0.0006, ms / 1000, k)
    g = rng.choice([-1, 1], k) * np.exp(-3 * d / (ms / 1000))
    side = np.zeros(n)
    for di, gi in zip(d, g):
        i = int(di * SR)
        side[i:] += x[: n - i] * gi
    side *= amount * np.std(x) / (np.std(side) + 1e-12)
    return np.stack([x + side, x - side], 1)


ROOMS = {
    # name: (length s, t60 low, mid, high, first echoes ms, how dark Hz)
    "desk": (0.35, 0.22, 0.2, 0.12, (3, 14), 5200),
    "study": (0.9, 0.7, 0.65, 0.35, (6, 28), 4600),
    "hall": (2.6, 2.3, 2.0, 1.0, (14, 52), 4200),
    "field": (3.6, 2.3, 2.1, 0.8, (40, 170), 2600),
}


@lru_cache(maxsize=16)
def room(name):
    length, lo, mid, hi, first, dark = ROOMS[name]
    rng = rng_of("room " + name)
    n = n_of(length)
    t = np.arange(n) / SR
    chans = []
    for _ in range(2):
        w = rng.standard_normal(n)
        x = (
            hp(lp(w, 320), 60) * 10 ** (-3 * t / lo) * 1.1
            + bp(w, 320, 2400) * 10 ** (-3 * t / mid)
            + hp(w, 2400) * 10 ** (-3 * t / hi) * 0.7
        )
        build = np.minimum(1, t / (first[1] / 1000))
        x *= build**0.6
        for _ in range(9):
            i = int(rng.uniform(*first) / 1000 * SR)
            x[i] += rng.choice([-1, 1]) * rng.uniform(1.5, 5)
        chans.append(lp(x, dark, 1))
    ir = np.stack(chans, 1)
    return ir / np.sqrt(np.sum(ir**2) / 2)


def reverb(x, name, wet=0.2, tail=True):
    """The room the sound happens in. All sounds share these four rooms."""
    x = st(x)
    ir = room(name)
    w = signal.fftconvolve(x, ir, axes=0)
    dry = np.zeros_like(w)
    dry[: len(x)] = x
    out = dry + w * wet
    return out if tail else out[: len(x)]


def far(x, amount):
    """Heard from high above: the air eats the top, then the attack."""
    hz = 9000 * (0.06 ** np.clip(amount, 0, 1))
    return lp(x, hz, 1)


# ------------------------------------------------------------------- mixing


def mix(dur, *layers):
    """Layers are (sound, start s, gain, pan)."""
    n = n_of(dur)
    stereo = any(np.ndim(l[0]) == 2 or (len(l) > 3 and l[3]) for l in layers)
    out = np.zeros((n, 2)) if stereo else np.zeros(n)
    for l in layers:
        x, at, g = l[0], l[1] if len(l) > 1 else 0.0, l[2] if len(l) > 2 else 1.0
        pan = l[3] if len(l) > 3 else 0.0
        if stereo:
            x = st(x, pan)
        i = int(round(at * SR))
        if i >= n:
            continue
        k = min(len(x), n - i)
        out[i : i + k] += x[:k] * g
    return out


def heard(x):
    """How loud a layer is on a laptop, whose speakers drop the deep end."""
    y = hp(st(x), 170, 2)
    return loudness(y, 0.08)


def bal(dur, *layers):
    """mix(), with gains the ear agrees with: 0.5 is half as loud as 1,
    whatever the layer is made of."""
    done = []
    for l in layers:
        x = np.asarray(l[0], float)
        db = max(heard(x), loudness(x, 0.08) - 4)
        done.append((x * 10 ** (-(db + 14) / 20), *l[1:]))
    return mix(dur, *done)


def norm(x, peak=1.0):
    return x * (peak / (np.max(np.abs(x)) + 1e-12))


def rms1(x):
    return x / (np.std(x) + 1e-12)


def loop(x, cross):
    """Turns a texture into a seamless loop: its end melts into its start."""
    k = n_of(cross)
    n = len(x) - k
    a = np.sqrt(np.linspace(0, 1, k))
    b = np.sqrt(np.linspace(1, 0, k))
    if x.ndim == 2:
        a, b = a[:, None], b[:, None]
    out = x[:n].copy()
    out[:k] = x[:k] * a + x[n : n + k] * b
    return out


def trim(x, floor_db=-52):
    """Cuts the silence after the sound."""
    a = np.max(np.abs(x), axis=1) if x.ndim == 2 else np.abs(x)
    p = np.max(a) * 10 ** (floor_db / 20)
    i = np.nonzero(a > p)[0]
    return x[: min(len(x), i[-1] + n_of(0.03))] if len(i) else x


# ----------------------------------------------------------------- loudness


@lru_cache(maxsize=2)
def _k():
    # ITU-R BS.1770 weighting, for 44.1 kHz.
    f0, G, Q = 1681.974450955533, 3.999843853973347, 0.7071752369554196
    K = np.tan(np.pi * f0 / SR)
    Vh, Vb = 10 ** (G / 20), (10 ** (G / 20)) ** 0.4996667741545416
    a0 = 1 + K / Q + K * K
    b1 = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0]
    a1 = [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    f0, Q = 38.13547087602444, 0.5003270373238773
    K = np.tan(np.pi * f0 / SR)
    a0 = 1 + K / Q + K * K
    return np.array([b1 + a1, [1, -2, 1, 1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]])


def loudness(x, window=0.2):
    """The loudest `window` seconds, K-weighted, in LUFS-like dB."""
    x = st(x)
    pad = np.zeros((n_of(window), 2))
    y = signal.sosfilt(_k(), np.concatenate([pad, x, pad]), axis=0)
    p = np.sum(y**2, axis=1)
    c = np.cumsum(p)
    k = n_of(window)
    m = (c[k:] - c[:-k]) / k
    return -0.691 + 10 * np.log10(np.max(m) + 1e-12)
