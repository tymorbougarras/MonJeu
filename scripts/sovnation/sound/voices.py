"""Throats: a buzzing source heard through a mouth. Every animal of the map is
one of these, heard from above: soft, a little far, never a cartoon."""

from dsp import *


def throat(rng, dur, pitch, mouth, tilt=1.1, air=0.12, rough=0.0, rough_hz=38.0, shake=0.0, shake_hz=6.0, top=6000):
    """`pitch`: (s, Hz) points. `mouth`: resonances, each (Hz or points, width
    as a share of it, gain). `rough` tears the voice, `shake` makes it bleat."""
    t = T(dur)
    f = ramp(pitch, dur, True) if not np.isscalar(pitch) else np.full(len(t), float(pitch))
    f = f * (1 + 0.012 * (wander(dur, 9, rng) - 0.5)) * (1 + 0.035 * shake * np.sin(2 * np.pi * shake_hz * t))
    count = int(min(40, top / max(40.0, f.min())))
    ph = 2 * np.pi * np.cumsum(f) / SR
    x = np.zeros(len(t))
    for k in range(1, count + 1):
        live = np.clip((SR * 0.4 - k * f) / 2000, 0, 1)
        x += np.sin(k * ph + k * k * 0.7) / k**tilt * live
    x = rms1(x)
    if rough > 0:
        tear = 0.5 + 0.5 * np.sin(2 * np.pi * np.cumsum(rough_hz * (0.8 + 0.4 * wander(dur, 13, rng))) / SR)
        x = x * (1 - rough + rough * tear**1.5) + rough * 0.5 * rms1(bp(white(dur, rng), 200, 1800)) * tear
    if shake > 0:
        x = x * (1 - 0.55 * shake * (0.5 + 0.5 * np.sin(2 * np.pi * shake_hz * t + 1)))
    x = x + air * rms1(white(dur, rng))
    out = np.zeros(len(t))
    for hz, wide_, g in mouth:
        c = np.full(len(t), float(hz)) if np.isscalar(hz) else ramp(hz, dur, True)
        out += g * rms1(sweep(x, c, 1 / wide_, "bp"))
    return lp(out, top, 1)


def said(x, dur, rise=0.08, fall=0.25, hold=1.0):
    return norm(x) * env([(0, 0), (rise, 1), (max(rise + 0.01, dur - fall), hold), (dur, 0)], dur, 1.6)


def away(x, amount=0.25, wet=0.22):
    """In the open, seen from above: still plainly who it is."""
    return reverb(far(st(x), 0.45 * amount), "field", 0.55 * wet)
