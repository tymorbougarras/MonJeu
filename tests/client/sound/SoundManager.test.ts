import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const howlInstances: any[] = [];
let nextPlayId = 1;
const originalMatches = Element.prototype.matches;
const { howlerVolume } = vi.hoisted(() => ({ howlerVolume: vi.fn() }));

vi.mock("howler", () => {
  class MockHowl {
    src: string;
    loop: boolean;
    html5: boolean;
    preload: boolean;
    volumes: number[] = [];
    _state: "unloaded" | "loaded";
    state = vi.fn(() => this._state);
    // Howler's play() queues behind a load but never starts one, so the test
    // double must not load here either -- that is the bug being guarded.
    load = vi.fn(() => {
      this._state = "loaded";
      return this;
    });
    play = vi.fn(() => nextPlayId++);
    pause = vi.fn();
    stop = vi.fn((id?: number) => this._fire("stop", id ?? -1));
    // Howler's volume() reports the live value during a fade and the target
    // once it lands; model the landed state so a crossfade reads a real level.
    fade = vi.fn((_from: number, to: number) => {
      this.volumes.push(to);
      return this;
    });
    playing = vi.fn().mockReturnValue(false);
    unload = vi.fn();
    volume = vi.fn((v?: number) => {
      if (v === undefined) return this.volumes[this.volumes.length - 1] ?? 0;
      this.volumes.push(v);
      return this;
    });
    once = vi.fn((event: string, cb: () => void, id?: number) => {
      if (!this._listeners.has(event)) this._listeners.set(event, new Map());
      this._listeners.get(event)!.set(id ?? -1, cb);
    });
    // Kept separate from once(): _fire deletes a once() listener, and these
    // have to survive being fired.
    on = vi.fn((event: string, cb: () => void, id?: number) => {
      if (!this._persistent.has(event)) this._persistent.set(event, new Map());
      this._persistent.get(event)!.set(id ?? -1, cb);
    });
    _persistent = new Map<string, Map<number, () => void>>();
    off = vi.fn();
    duration = vi.fn(() => 1);
    _listeners = new Map<string, Map<number, () => void>>();
    _fire(event: string, id: number) {
      const cb = this._listeners.get(event)?.get(id);
      if (cb) {
        this._listeners.get(event)!.delete(id);
        cb();
      }
      this._persistent.get(event)?.get(id)?.();
    }
    constructor(opts: any) {
      this.src = opts.src[0];
      this.loop = opts.loop ?? false;
      this.html5 = opts.html5 ?? false;
      this.preload = opts.preload ?? true;
      this._state = this.preload ? "loaded" : "unloaded";
      howlInstances.push(this);
    }
  }
  return { Howl: MockHowl, Howler: { volume: howlerVolume } };
});

import { EventBus } from "@sovnation/shared/EventBus";
import { Platform } from "../../../src/client/Platform";
import {
  AudioMixer,
  resetAudioMixerForTest,
} from "../../../src/client/sound/AudioMixer";
import { SoundManager } from "../../../src/client/sound/SoundManager";
import {
  GameStillEvent,
  PlaySoundEffectEvent,
  SetMusicMoodEvent,
} from "../../../src/client/sound/Sounds";
import { FilmPlaysEvent } from "../../../src/client/story/StoryEvents";
import { UserSettings } from "../../../src/client/UserSettings";

function resetSettings() {
  localStorage.clear();
  const statics = UserSettings as unknown as {
    cache: Map<string, string | null>;
    playerId: string | null;
  };
  statics.cache.clear();
  statics.playerId = null;
}

const musicHowls = () =>
  howlInstances.filter((h) => h.src.includes("sounds/sov/music/"));

/** The gameplay track the manager currently holds: the last one it built. */
const currentMusic = () => musicHowls()[musicHowls().length - 1];

/** Stands in for a browser that does (or does not) support the selector. */
function setVolumeLocked(result: boolean | "unsupported") {
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (
    this: Element,
    selector: string,
  ) {
    if (selector !== ":volume-locked") {
      return originalMatches.call(this, selector);
    }
    if (result === "unsupported") {
      throw new DOMException("Unknown pseudo-class", "SyntaxError");
    }
    return result;
  });
}

/**
 * Runs `body` against a SoundManager built as though this were iOS. By default
 * the selector is unsupported, exercising the iOS fallback for Safari < 15.4.
 *
 * Rebuilt rather than flipped in place, because the capability is read when
 * the music Howl is constructed.
 */
function onIOS(
  body: () => void,
  options?: { music?: number; volumeLocked?: boolean | "unsupported" },
) {
  soundManager.dispose();
  mixer.dispose();
  howlInstances.length = 0;
  const previousIsIOS = Platform.isIOS;
  Platform.isIOS = true;
  setVolumeLocked(options?.volumeLocked ?? "unsupported");
  try {
    build({ music: options?.music });
    body();
  } finally {
    Platform.isIOS = previousIsIOS;
  }
}

let eventBus: EventBus;
let settings: UserSettings;
let mixer: AudioMixer;
let soundManager: SoundManager;

function build({ music = 1 } = {}) {
  settings = new UserSettings();
  settings.setAudioVolume("music", music);
  settings.setAudioVolume("effects", 1);
  mixer = new AudioMixer(settings);
  eventBus = new EventBus();
  soundManager = new SoundManager(eventBus, mixer);
}

beforeEach(() => {
  howlInstances.length = 0;
  nextPlayId = 1;
  howlerVolume.mockClear();
  resetSettings();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.useFakeTimers();
  build();
});

afterEach(() => {
  vi.useRealTimers();
  soundManager?.dispose();
  mixer?.dispose();
  resetAudioMixerForTest();
  vi.restoreAllMocks();
});

describe("background music", () => {
  it("builds one track at a time, and does not loop it", () => {
    // On iOS a loaded track is some 45 MB of PCM, so the playlist must not hold
    // every track at once. Each one ends so the next can take over.
    expect(musicHowls().length).toBe(1);
    expect(currentMusic().loop).toBe(false);
  });

  it("starts on a random track", () => {
    soundManager.dispose();
    mixer.dispose();
    howlInstances.length = 0;
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    build();
    expect(currentMusic().src).toContain("music/chancery.mp3");
  });

  it("rests, then plays the next piece, and wraps around", () => {
    soundManager.dispose();
    mixer.dispose();
    howlInstances.length = 0;
    vi.spyOn(Math, "random").mockReturnValue(0.9);
    build();
    soundManager.playBackgroundMusic();

    const last = currentMusic();
    expect(last.src).toContain("music/open-sea.mp3");
    last._fire("end", -1);

    // The finished track is released, not kept for the next time round.
    expect(last.unload).toHaveBeenCalled();
    const first = currentMusic();
    expect(first).not.toBe(last);
    expect(first.src).toContain("music/borders.mp3");
    // The map itself is heard for a while first.
    vi.advanceTimersByTime(39_000);
    expect(first.play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(first.load).toHaveBeenCalled();
    expect(first.play).toHaveBeenCalledTimes(1);

    first._fire("end", -1);
    vi.advanceTimersByTime(40_000);
    expect(currentMusic().src).toContain("music/chancery.mp3");
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("waits for music to be audible before fetching the next track", () => {
    soundManager.playBackgroundMusic();
    settings.setAudioVolume("music", 0);
    currentMusic()._fire("end", -1);
    vi.advanceTimersByTime(40_000);

    const next = currentMusic();
    expect(next.load).not.toHaveBeenCalled();
    expect(next.play).not.toHaveBeenCalled();

    settings.setAudioVolume("music", 1);
    expect(next.load).toHaveBeenCalled();
    expect(next.play).toHaveBeenCalledTimes(1);
  });

  it("gives the next track the music channel's volume", () => {
    soundManager.playBackgroundMusic();
    settings.setAudioVolume("music", 0.5);
    currentMusic()._fire("end", -1);
    const next = currentMusic();
    expect(next.volumes[next.volumes.length - 1]).toBeCloseTo(0.25);
  });

  it("streams instead of waiting for the whole file to decode", () => {
    // Howler's default Web Audio path downloads and decodes the entire track
    // before the first note. Each track is ~1.5 MB, seconds of silence
    // at game start on a slow line. Beds and cues stay on Web Audio, so this
    // has to stay specific to the music track.
    expect(currentMusic().html5).toBe(true);
  });

  it("uses Web Audio on older iOS without :volume-locked", () => {
    onIOS(() => {
      // Before Safari 15.4 the selector throws, so the iOS fallback applies:
      // a streamed track could not be muted at all there (#5457).
      expect(currentMusic().html5).toBe(false);
    });
  });

  it("uses Web Audio when :volume-locked reports locked volume off iOS", () => {
    setVolumeLocked(true);
    soundManager.dispose();
    mixer.dispose();
    howlInstances.length = 0;
    build();

    expect(currentMusic().html5).toBe(false);
  });

  it("streams on iOS when :volume-locked reports unlocked volume", () => {
    onIOS(
      () => {
        expect(currentMusic().html5).toBe(true);
      },
      { volumeLocked: false },
    );
  });

  it("never fetches the track from the constructor", () => {
    // The Howl is built before anyone knows whether the player has music on,
    // and Howler's default preload would start the fetch right there: 1.5 MB
    // buffered on a media element, or some 45 MB of PCM on iOS. The web defaults
    // every channel to silence, so most of that is spent on players who hear
    // nothing. startMusicIfAudible does the one fetch instead.
    expect(currentMusic().preload).toBe(false);
    expect(currentMusic().load).not.toHaveBeenCalled();
  });

  it("defers the fetch until music is audible on every platform", () => {
    soundManager.dispose();
    mixer.dispose();
    howlInstances.length = 0;
    build({ music: 0 });

    const music = currentMusic();
    soundManager.playBackgroundMusic();
    expect(music.load).not.toHaveBeenCalled();

    settings.setAudioVolume("music", 1);
    expect(music.load).toHaveBeenCalled();
    expect(music.play).toHaveBeenCalled();
  });

  it("does not fetch or decode the track on iOS until music is audible", () => {
    // Web Audio holds the whole track as PCM -- some 45 MB, against
    // a 1.5 MB file -- and the web defaults every channel to silence, so a
    // player who never turns music on must not pay for it.
    onIOS(
      () => {
        const music = currentMusic();
        soundManager.playBackgroundMusic();
        expect(music.preload).toBe(false);
        expect(music.load).not.toHaveBeenCalled();
        expect(music.play).not.toHaveBeenCalled();

        // Turning the slider up is what pays for it, and has to both load and
        // start the track: Howler's play() queues behind a load but never
        // starts one.
        settings.setAudioVolume("music", 1);
        expect(music.load).toHaveBeenCalled();
        expect(music.play).toHaveBeenCalled();
      },
      { music: 0 },
    );
  });

  it("does not stack playbacks across a slider drag before the load lands", () => {
    // A Howl still loading reports playing() === false while play() queues
    // another sound each time, so every tick of the drag that turned music on
    // would start the track again and they would all begin together.
    onIOS(
      () => {
        const music = currentMusic();
        soundManager.playBackgroundMusic();
        for (const v of [0.2, 0.4, 0.6, 0.8, 1]) {
          settings.setAudioVolume("music", v);
        }
        expect(music.play).toHaveBeenCalledTimes(1);
        expect(music.load).toHaveBeenCalledTimes(1);
      },
      { music: 0 },
    );
  });

  it("loads the track on iOS when music is already on", () => {
    onIOS(() => {
      const music = currentMusic();
      soundManager.playBackgroundMusic();
      expect(music.load).toHaveBeenCalled();
      expect(music.play).toHaveBeenCalled();
    });
  });

  it("can try again after a load that failed", () => {
    // The latch must not make one bad fetch permanent: a blip on the CDN
    // would otherwise mean a silent game, since every later slider change
    // reads the latch and declines.
    const failed = currentMusic();
    soundManager.playBackgroundMusic();
    expect(failed.play).toHaveBeenCalledTimes(1);

    failed._fire("loaderror", -1);

    // Replaced rather than reset: the play() queued behind the failed load is
    // still in Howler's queue, so reusing the Howl would start the track
    // twice once a later load succeeded.
    expect(failed.unload).toHaveBeenCalled();
    const replacement = currentMusic();
    expect(replacement).not.toBe(failed);
    // The same track again, not the next one.
    expect(replacement.src).toBe(failed.src);
    // Does not fetch on its own, or a permanently failing file would retry in
    // a loop.
    expect(replacement.preload).toBe(false);

    settings.setAudioVolume("music", 1);
    expect(replacement.load).toHaveBeenCalled();
    expect(replacement.play).toHaveBeenCalled();
  });

  it("releases the latch when playback itself is rejected", () => {
    const music = currentMusic();
    soundManager.playBackgroundMusic();
    expect(music.play).toHaveBeenCalledTimes(1);

    // Nothing is playing after a rejected play(), so a later change should be
    // free to ask again on the same Howl -- it loaded fine.
    music._fire("playerror", -1);
    settings.setAudioVolume("music", 1);
    expect(music.play).toHaveBeenCalledTimes(2);
  });

  it("follows the music slider through the mixer", () => {
    settings.setAudioVolume("music", 0.5);
    // 0.5 squared for the audio taper.
    expect(
      currentMusic().volumes[currentMusic().volumes.length - 1],
    ).toBeCloseTo(0.25);
  });

  it("only starts once", () => {
    soundManager.playBackgroundMusic();
    const music = currentMusic();
    music.playing.mockReturnValue(true);
    soundManager.playBackgroundMusic();
    expect(music.play).toHaveBeenCalledTimes(1);
  });
});

describe("peace and war", () => {
  const war = () => eventBus.emit(new SetMusicMoodEvent("war"));
  const calm = () => eventBus.emit(new SetMusicMoodEvent("calm"));
  const isWar = (howl: any) => /music\/(staff|long-front)\.mp3/.test(howl.src);

  it("starts in peace", () => {
    expect(isWar(currentMusic())).toBe(false);
  });

  it("lets the piece leave slowly, then plays one of war", () => {
    soundManager.playBackgroundMusic();
    const before = currentMusic();
    war();
    expect(before.fade).toHaveBeenCalledWith(1, 0, 5_000);
    expect(currentMusic()).toBe(before);

    vi.advanceTimersByTime(5_000);
    expect(before.unload).toHaveBeenCalled();
    vi.advanceTimersByTime(1_500);
    expect(isWar(currentMusic())).toBe(true);
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("doesn't let war wait for the end of a rest", () => {
    soundManager.playBackgroundMusic();
    currentMusic()._fire("end", -1);
    war();
    vi.advanceTimersByTime(1_500);
    expect(isWar(currentMusic())).toBe(true);
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("plays what fits when the war ended during the fade", () => {
    soundManager.playBackgroundMusic();
    war();
    vi.advanceTimersByTime(2_000);
    calm();
    vi.advanceTimersByTime(4_500);
    expect(isWar(currentMusic())).toBe(false);
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("makes way for the music of the end, and lets war wait for it", () => {
    soundManager.playBackgroundMusic();
    const piece = currentMusic();
    eventBus.emit(new PlaySoundEffectEvent("state/victory"));
    expect(piece.fade).toHaveBeenCalledWith(1, 0, 500);
    vi.advanceTimersByTime(500);
    expect(piece.unload).toHaveBeenCalled();
    war();
    vi.advanceTimersByTime(20_000);
    expect(currentMusic().play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(6_000);
    expect(isWar(currentMusic())).toBe(true);
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("changes nothing for a mood it already has", () => {
    soundManager.playBackgroundMusic();
    calm();
    expect(currentMusic().fade).not.toHaveBeenCalled();
  });

  it("fetches nothing for a player without music", () => {
    settings.setAudioVolume("music", 0);
    soundManager.playBackgroundMusic();
    war();
    vi.advanceTimersByTime(60_000);
    for (const howl of musicHowls()) expect(howl.load).not.toHaveBeenCalled();
    expect(isWar(currentMusic())).toBe(true);
  });
});

describe("a paused game", () => {
  /** Paused by the player: asked for, and a tick later it is so. */
  const pause = () => {
    eventBus.emit(new GameStillEvent(true, false));
    eventBus.emit(new GameStillEvent(true, true));
  };
  const goOn = () => {
    const music = currentMusic();
    eventBus.emit(new GameStillEvent(false, false));
    eventBus.emit(new GameStillEvent(false, true));
    // A stream starts a moment after it is told to.
    const [id] = music.play.mock.calls.at(-1) ?? [];
    if (id !== undefined) music._fire("play", id);
  };
  const cue = (name: "state/victory" | "build/city" | "ui/tap") =>
    eventBus.emit(new PlaySoundEffectEvent(name));
  const howlOf = (name: string) =>
    howlInstances.find((h) => h.src.includes(name));

  it("fades the piece out, then takes it up again where it was", () => {
    soundManager.playBackgroundMusic();
    const music = currentMusic();
    const id = music.play.mock.results[0].value;
    music.playing.mockReturnValue(true);
    pause();
    expect(music.fade).toHaveBeenLastCalledWith(1, 0, 400);
    expect(music.pause).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(music.pause).toHaveBeenCalledTimes(1);

    music.playing.mockReturnValue(false);
    vi.advanceTimersByTime(600_000);
    expect(music.play).toHaveBeenCalledTimes(1);
    goOn();
    // The same playback, not another one from the start.
    expect(currentMusic()).toBe(music);
    expect(music.play).toHaveBeenCalledTimes(2);
    expect(music.play).toHaveBeenLastCalledWith(id);
    expect(music.fade).toHaveBeenLastCalledWith(0, 1, 800);
    expect(music.stop).not.toHaveBeenCalled();
  });

  it("stays silent when the game stops again before it has started", () => {
    soundManager.playBackgroundMusic();
    const music = currentMusic();
    pause();
    vi.advanceTimersByTime(1_000);
    eventBus.emit(new GameStillEvent(false, false));
    pause();
    const fades = music.fade.mock.calls.length;
    music._fire("play", music.play.mock.results[0].value);
    expect(music.fade).toHaveBeenCalledTimes(fades);
    vi.advanceTimersByTime(400);
    expect(music.pause).toHaveBeenCalledTimes(2);
  });

  it("goes on from its level when the pause was only a blink", () => {
    soundManager.playBackgroundMusic();
    const music = currentMusic();
    music.playing.mockReturnValue(true);
    pause();
    music.volumes.push(0.4);
    goOn();
    expect(music.fade).toHaveBeenLastCalledWith(0.4, 1, 800);
    vi.advanceTimersByTime(5_000);
    expect(music.pause).not.toHaveBeenCalled();
    expect(music.play).toHaveBeenCalledTimes(1);
  });

  it("holds the silence between two pieces", () => {
    soundManager.playBackgroundMusic();
    currentMusic()._fire("end", -1);
    vi.advanceTimersByTime(30_000);
    pause();
    vi.advanceTimersByTime(600_000);
    expect(currentMusic().play).not.toHaveBeenCalled();
    goOn();
    vi.advanceTimersByTime(9_000);
    expect(currentMusic().play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("holds the music of the end, and the silence kept for it", () => {
    soundManager.playBackgroundMusic();
    cue("state/victory");
    const victory = howlOf("state/victory.");
    const id = victory.play.mock.results[0].value;
    vi.advanceTimersByTime(5_000);
    pause();
    expect(victory.fade).toHaveBeenLastCalledWith(
      expect.any(Number),
      0,
      expect.any(Number),
      id,
    );
    vi.advanceTimersByTime(60_000);
    expect(victory.pause).toHaveBeenCalledWith(id);
    expect(currentMusic().play).not.toHaveBeenCalled();
    goOn();
    expect(victory.play).toHaveBeenLastCalledWith(id);
    vi.advanceTimersByTime(20_000);
    expect(currentMusic().play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("plays nothing when the volume moves, and has it afterwards", () => {
    soundManager.playBackgroundMusic();
    const music = currentMusic();
    pause();
    vi.advanceTimersByTime(1_000);
    settings.setAudioVolume("music", 0);
    settings.setAudioVolume("music", 0.5);
    expect(music.volumes[music.volumes.length - 1]).toBe(0);
    expect(music.play).toHaveBeenCalledTimes(1);
    goOn();
    expect(music.fade).toHaveBeenLastCalledWith(0, 0.25, 800);
  });

  it("is heard while its volume is set, and two seconds after", () => {
    soundManager.playBackgroundMusic();
    const music = currentMusic();
    const id = music.play.mock.results[0].value;
    pause();
    vi.advanceTimersByTime(10_000);
    settings.setAudioVolume("music", 0.6);
    mixer.taste("music");
    expect(music.play).toHaveBeenLastCalledWith(id);
    music.playing.mockReturnValue(true);
    music._fire("play", id);
    vi.advanceTimersByTime(1_500);
    settings.setAudioVolume("music", 0.5);
    mixer.taste("music");
    expect(music.volumes[music.volumes.length - 1]).toBeCloseTo(0.25);
    expect(music.play).toHaveBeenCalledTimes(2);
    music.pause.mockClear();
    vi.advanceTimersByTime(1_900);
    expect(music.pause).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(music.fade).toHaveBeenLastCalledWith(0.25, 0, 400);
    expect(music.pause).toHaveBeenCalledTimes(1);

    // And the game goes on with it as if nothing had happened.
    music.playing.mockReturnValue(false);
    goOn();
    expect(music.fade).toHaveBeenLastCalledWith(0, 0.25, 800);
  });

  it("goes on without a break when the settings close on it", () => {
    soundManager.playBackgroundMusic();
    const music = currentMusic();
    pause();
    vi.advanceTimersByTime(1_000);
    mixer.taste("master");
    music.playing.mockReturnValue(true);
    music.pause.mockClear();
    goOn();
    vi.advanceTimersByTime(10_000);
    expect(music.pause).not.toHaveBeenCalled();
    expect(music.play).toHaveBeenCalledTimes(2);
  });

  it("gives the slider a piece where there was silence", () => {
    // A saved game, paused since it opened.
    pause();
    soundManager.playBackgroundMusic();
    mixer.taste("music");
    const music = currentMusic();
    expect(music.play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3_000);
    expect(music.pause).toHaveBeenCalled();
    goOn();
    expect(currentMusic()).toBe(music);
    expect(music.play).toHaveBeenCalledTimes(2);

    music._fire("end", -1);
    vi.advanceTimersByTime(5_000);
    pause();
    mixer.taste("music");
    expect(currentMusic()).not.toBe(music);
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("leaves the end of the game to its own music after that", () => {
    soundManager.playBackgroundMusic();
    cue("state/victory");
    vi.advanceTimersByTime(5_000);
    pause();
    mixer.taste("music");
    const tasted = currentMusic();
    expect(tasted.play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3_000);
    goOn();
    vi.advanceTimersByTime(19_000);
    expect(tasted.play).toHaveBeenCalledTimes(1);
    expect(currentMusic().play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3_000);
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("doesn't wait for the end of a silence when the slider moves", () => {
    soundManager.playBackgroundMusic();
    mixer.taste("music");
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
    currentMusic()._fire("end", -1);
    vi.advanceTimersByTime(5_000);
    mixer.taste("music");
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("starts the music turned on meanwhile once the game goes on", () => {
    settings.setAudioVolume("music", 0);
    soundManager.playBackgroundMusic();
    pause();
    settings.setAudioVolume("music", 1);
    expect(currentMusic().play).not.toHaveBeenCalled();
    goOn();
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("waits for the player in a game that opens paused", () => {
    pause();
    soundManager.playBackgroundMusic();
    vi.advanceTimersByTime(60_000);
    expect(currentMusic().load).not.toHaveBeenCalled();
    goOn();
    expect(currentMusic().load).toHaveBeenCalled();
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("doesn't bring back a piece that war was driving away", () => {
    soundManager.playBackgroundMusic();
    const before = currentMusic();
    eventBus.emit(new SetMusicMoodEvent("war"));
    vi.advanceTimersByTime(2_000);
    pause();
    vi.advanceTimersByTime(60_000);
    expect(before.unload).not.toHaveBeenCalled();
    goOn();
    expect(before.play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3_000);
    expect(before.unload).toHaveBeenCalled();
    vi.advanceTimersByTime(1_500);
    expect(currentMusic().play).toHaveBeenCalledTimes(1);
  });

  it("keeps the menus, and drops what the last ticks still bring", async () => {
    const play = vi.spyOn(mixer, "play");
    eventBus.emit(new GameStillEvent(true, false));
    cue("build/city");
    expect(play).not.toHaveBeenCalled();
    cue("ui/tap");
    expect(play).toHaveBeenCalledTimes(1);
    eventBus.emit(new GameStillEvent(true, true));
    cue("build/city");
    expect(play).toHaveBeenCalledTimes(1);
    // The test panel lets a paused game live a moment.
    await Promise.resolve();
    cue("build/city");
    expect(play).toHaveBeenCalledTimes(2);
  });

  it("starts nothing again when it is left", () => {
    soundManager.playBackgroundMusic();
    cue("state/victory");
    const victory = howlOf("state/victory.");
    pause();
    vi.advanceTimersByTime(1_000);
    soundManager.dispose();
    expect(victory.play).toHaveBeenCalledTimes(1);
    for (const music of musicHowls()) {
      expect(music.play.mock.calls.length).toBeLessThan(2);
    }
  });
});

describe("cue playback", () => {
  it("hands cues to the mixer, which routes them by channel", () => {
    const play = vi.spyOn(mixer, "play");
    eventBus.emit(new PlaySoundEffectEvent("build/city", { gain: 0.5 }));
    expect(play).toHaveBeenCalledWith("build/city", { gain: 0.5 });
  });
});

describe("the film of the game", () => {
  it("has the floor for as long as it plays", () => {
    const yields = vi.spyOn(mixer, "yieldToFilm");
    eventBus.emit(new FilmPlaysEvent(true));
    expect(yields).toHaveBeenLastCalledWith(true);
    eventBus.emit(new FilmPlaysEvent(false));
    expect(yields).toHaveBeenLastCalledWith(false);
  });

  it("gives the floor back when the game is left meanwhile", () => {
    eventBus.emit(new FilmPlaysEvent(true));
    const yields = vi.spyOn(mixer, "yieldToFilm");
    soundManager.dispose();
    expect(yields).toHaveBeenLastCalledWith(false);
  });
});

describe("teardown", () => {
  it("stops and unloads everything it owns", () => {
    const music = currentMusic();
    soundManager.dispose();
    expect(music.stop).toHaveBeenCalled();
    expect(music.unload).toHaveBeenCalled();
  });

  it("starts nothing once it is gone", () => {
    soundManager.playBackgroundMusic();
    currentMusic()._fire("end", -1);
    const next = currentMusic();
    soundManager.dispose();
    vi.advanceTimersByTime(60_000);
    expect(next.play).not.toHaveBeenCalled();
  });

  it("stops following the bus", () => {
    const play = vi.spyOn(mixer, "play");
    soundManager.dispose();
    eventBus.emit(new PlaySoundEffectEvent("build/city"));
    expect(play).not.toHaveBeenCalled();
  });
});
