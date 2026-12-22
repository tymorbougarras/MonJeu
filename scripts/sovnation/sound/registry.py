"""Every sound of the game, by name. `loud` is how loud its loudest moment is
(dsp.loudness): the balance between sounds is decided here, not in the game."""

CUES = {}


def cue(name, loud, folder="cues", variants=1, mono=False, window=0.2, kbps=None, loop=None, low=-2.5, air=3.0):
    """Registers a sound. `loop`: it plays round and round, so nothing is cut
    or faded. `low`, `air`: dB of body and of light, for the whole."""

    def wrap(fn):
        for i in range(variants):
            key = name if variants == 1 else f"{name}-{i + 1}"
            CUES[f"{folder}/{key}"] = dict(
                fn=fn, name=key, base=name, variant=i, loud=loud, folder=folder,
                mono=mono, window=window, kbps=kbps, loop=loop, low=low, air=air,
            )
        return fn

    return wrap
