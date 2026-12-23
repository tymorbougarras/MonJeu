import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const howlInstances: any[] = [];
let nextPlayId = 1;
// vi.mock is hoisted above module-level consts, so anything the factory
// closes over has to be hoisted with it.
const { howlerVolume, seconds } = vi.hoisted(() => ({
  howlerVolume: vi.fn(),
  /** How long every file lasts. */
  seconds: { each: 1 },
}));

vi.mock("howler", () => {
  class MockHowl {
    src: string;
    html5: boolean;
    volumes: number[] = [];
    play = vi.fn((id?: number) => id ?? nextPlayId++);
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
    // Howler's off() narrows by event and id, and clears the whole event when
    // given neither; once() only strips the listener for the event that
    // actually fired, so the sibling survives unless it is taken off here.
    off = vi.fn((event: string, fn?: () => void, id?: number) => {
      const forEvent = this._listeners.get(event);
      if (forEvent === undefined) return;
      if (fn === undefined && id === undefined) forEvent.clear();
      else forEvent.delete(id ?? -1);
    });
    _state: "loading" | "loaded" = "loaded";
    state = vi.fn(() => this._state);
    duration = vi.fn(() => seconds.each);
    seek = vi.fn();
    stereo = vi.fn();
    rate = vi.fn();
    _listeners = new Map<string, Map<number, () => void>>();
    _fire(event: string, id: number) {
      const cb = this._listeners.get(event)?.get(id);
      if (cb) {
        this._listeners.get(event)!.delete(id);
        cb();
      }
    }
    constructor(opts: any) {
      this.src = opts.src[0];
      this.html5 = opts.html5 ?? false;
      // Howler's own default when the option is omitted. Recorded like any
      // other level, because it is one: the group starts here.
      this.volumes.push(opts.volume ?? 1);
      howlInstances.push(this);
    }
  }
  return {
    Howl: MockHowl,
    Howler: { volume: howlerVolume, ctx: undefined, masterGain: undefined },
  };
});

import { Howl, Howler } from "howler";
import { Platform } from "../../../src/client/Platform";
import {
  AudioMixer,
  initAudioMixer,
  perceptualGain,
  resetAudioMixerForTest,
  streamsMusic,
} from "../../../src/client/sound/AudioMixer";
import {
  BED_NAMES,
  bed,
  categoryOf,
  cueFiles,
  CueOptions,
  SOUND_EFFECTS,
  SoundEffect,
} from "../../../src/client/sound/Sounds";
import { AudioCategory, UserSettings } from "../../../src/client/UserSettings";

function resetSettings() {
  localStorage.clear();
  const statics = UserSettings as unknown as {
    cache: Map<string, string | null>;
    playerId: string | null;
  };
  statics.cache.clear();
  statics.playerId = null;
}

/** Last volume the mixer pushed at the Howl created for this cue. */
function volumeOf(name: string): number | undefined {
  const howl = howlInstances.find((h) => h.src.includes(name));
  return howl?.volumes[howl.volumes.length - 1];
}

let mixer: AudioMixer;
let settings: UserSettings;
let clock = 0;

/** Plays a cue long enough after the last one to be heard as another. */
function play(name: SoundEffect, options?: CueOptions) {
  clock += 100;
  mixer.play(name, options);
}

function build(overrides: Record<string, number | boolean> = {}) {
  settings = new UserSettings();
  for (const [key, value] of Object.entries(overrides)) {
    if (typeof value === "boolean") {
      if (key === "muteOnBlur") settings.setMuteOnBlur(value);
      if (key === "alertsWhenUnfocused") settings.setAlertsWhenUnfocused(value);
    } else if (typeof value === "number") {
      settings.setAudioVolume(key as AudioCategory, value);
    }
  }
  mixer = new AudioMixer(settings);
  return mixer;
}

beforeEach(() => {
  howlInstances.length = 0;
  nextPlayId = 1;
  seconds.each = 1;
  howlerVolume.mockClear();
  clock = 1_000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  resetSettings();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});

afterEach(() => {
  mixer?.dispose();
  resetAudioMixerForTest();
  vi.restoreAllMocks();
});

describe("cue routing", () => {
  it("assigns every cue and every bed a channel", () => {
    for (const name of SOUND_EFFECTS) expect(categoryOf(name)).toBeTruthy();
    for (const name of BED_NAMES) expect(bed(name).channel).toBeTruthy();
  });

  it("routes the desk to interface, dangers to alerts, the field to effects", () => {
    expect(categoryOf("ui/tap")).toBe("interface");
    expect(categoryOf("alert/nuclear-atom")).toBe("alerts");
    expect(categoryOf("state/message")).toBe("alerts");
    expect(categoryOf("build/city")).toBe("effects");
    expect(categoryOf("state/victory")).toBe("effects");
  });
});

describe("streamsMusic", () => {
  const originalMatches = Element.prototype.matches;

  /** Stands in for a browser that does (or does not) support the selector. */
  function setVolumeLocked(result: boolean | "unsupported") {
    return vi.spyOn(Element.prototype, "matches").mockImplementation(function (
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

  function withIOS<T>(isIOS: boolean, body: () => T): T {
    const previous = Platform.isIOS;
    Platform.isIOS = isIOS;
    try {
      return body();
    } finally {
      Platform.isIOS = previous;
    }
  }

  it("uses Web Audio whenever :volume-locked reports locked volume", () => {
    setVolumeLocked(true);
    // The signal wins over the UA: a locked browser is not necessarily iOS.
    expect(withIOS(false, streamsMusic)).toBe(false);
  });

  it("streams on iOS when :volume-locked reports unlocked volume", () => {
    setVolumeLocked(false);
    // The signal also lets a newer iOS take the cheap streaming path.
    expect(withIOS(true, streamsMusic)).toBe(true);
  });

  it("falls back to iOS when the selector is unsupported", () => {
    setVolumeLocked("unsupported");
    // Safari before 15.4 and browsers that never shipped the selector.
    expect(withIOS(true, streamsMusic)).toBe(false);
    expect(withIOS(false, streamsMusic)).toBe(true);
  });

  it("probes a detached audio element with no source", () => {
    const probes: Element[] = [];
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (
      this: Element,
      selector: string,
    ) {
      probes.push(this);
      return selector === ":volume-locked";
    });

    expect(streamsMusic()).toBe(false);
    expect(probes).toHaveLength(1);
    expect(probes[0]).toBeInstanceOf(HTMLAudioElement);
    expect(probes[0].isConnected).toBe(false);
    expect(probes[0].getAttribute("src")).toBeNull();
  });
});

describe("channel volumes", () => {
  it("squares the slider into an audio taper", () => {
    build({ effects: 0.5 });
    expect(mixer.volumeFor("effects")).toBeCloseTo(perceptualGain(0.5));
  });

  it("drives master through Howler's own gain node", () => {
    build({ master: 0.5 });
    expect(howlerVolume).toHaveBeenCalledWith(perceptualGain(0.5));
  });

  it("plays every channel at its slider's level, nothing on top", () => {
    // How loud a sound is against the others is decided in its file.
    const all = [
      "music",
      "effects",
      "alerts",
      "interface",
      "ambience",
    ] as const;
    build(Object.fromEntries(all.map((c) => [c, 1])));
    for (const channel of all) {
      expect(mixer.volumeFor(channel)).toBeCloseTo(1);
    }
  });

  it("moves only the channel whose slider moved", () => {
    build({ effects: 1, alerts: 1 });
    play("build/city");
    play("alert/nuclear-atom");
    const alertsBefore = volumeOf("alert/nuclear-atom");

    settings.setAudioVolume("effects", 0.25);

    expect(volumeOf("build/city")).toBeCloseTo(perceptualGain(0.25));
    expect(volumeOf("alert/nuclear-atom")).toBe(alertsBefore);
  });

  it("follows a settings change with no event bus attached", () => {
    build({ effects: 1 });
    play("build/city");
    settings.setAudioVolume("effects", 0.5);
    expect(volumeOf("build/city")).toBeCloseTo(perceptualGain(0.5));
  });

  it("reports a channel inaudible when it or master is zero", () => {
    build({ effects: 0, alerts: 1 });
    expect(mixer.isAudible("effects")).toBe(false);
    expect(mixer.isAudible("alerts")).toBe(true);
    settings.setAudioVolume("master", 0);
    expect(mixer.isAudible("alerts")).toBe(false);
  });
});

describe.each(["master", "channel"] as const)("muted %s", (muted) => {
  it.each(SOUND_EFFECTS)("skips %s until unmuted", (name) => {
    const plays = () =>
      howlInstances.reduce((n, h) => n + h.play.mock.calls.length, 0);
    const category = categoryOf(name);
    const mutedCategory = muted === "master" ? "master" : category;
    build({ master: 1, [category]: 1, [mutedCategory]: 0 });
    play(name);
    expect(howlInstances).toHaveLength(0);

    settings.setAudioVolume(mutedCategory, 1);
    play(name);
    expect(plays()).toBe(1);

    settings.setAudioVolume(mutedCategory, 0);
    play(name);
    settings.setAudioVolume(mutedCategory, 1);
    expect(plays()).toBe(1);
    for (let i = 0; i < cueFiles(name).length; i++) play(name);
    // One Howl for each take, played in turn.
    expect(howlInstances).toHaveLength(cueFiles(name).length);
  });
});

describe("per-channel budgets", () => {
  it("steals the oldest effect rather than an alert", () => {
    build({ effects: 1, alerts: 1 });
    play("alert/nuclear-atom");
    const alert = howlInstances.find((h) =>
      h.src.includes("alert/nuclear-atom"),
    );
    for (let i = 0; i < 11; i++) play("build/city");

    const build_ = howlInstances.find((h) => h.src.includes("build/city"));
    expect(build_.fade).toHaveBeenCalled(); // oldest effect ducked out
    expect(alert.fade).not.toHaveBeenCalled();
    expect(alert.stop).not.toHaveBeenCalled();
  });

  describe("what happens between others", () => {
    const theirs = (name: SoundEffect, gain = 0.2) =>
      play(name, { gain, others: true });
    const howl = (name: string) =>
      howlInstances.find((h) => h.src.includes(name));
    const plays = () => howlInstances.flatMap((h) => h.play.mock.calls).length;

    it("is heard now and then, two at a time at most", () => {
      build({ effects: 1 });
      theirs("war/landing");
      theirs("war/airdrop");
      expect(plays()).toBe(1);
      clock += 2_000;
      theirs("war/airdrop");
      clock += 2_000;
      theirs("build/destroyed");
      expect(plays()).toBe(2);
      // But for a bomb: the smaller of the two goes.
      theirs("war/atom-hit");
      expect(plays()).toBe(3);
      clock += 2_000;
      theirs("build/destroyed");
      expect(plays()).toBe(3);
    });

    it("takes nothing from what is the player's", () => {
      build({ effects: 1 });
      play("build/city");
      theirs("war/atom-hit", 0.9);
      clock += 100;
      // Neither hushed, nor lowered, nor skipped for having just been heard.
      expect(howl("build/city").fade).not.toHaveBeenCalled();
      clock += 2_000;
      theirs("build/farm");
      play("build/farm");
      expect(volumeOf("build/farm")).toBeCloseTo(1 / Math.sqrt(1 + 1 / 4));
    });

    it("gives way first, and never takes the place of the rest", () => {
      build({ effects: 1 });
      theirs("war/atom-hit");
      for (let i = 0; i < 9; i++) {
        clock += 100;
        play("build/rubble");
      }
      expect(howl("war/atom-hit").fade).not.toHaveBeenCalled();
      clock += 100;
      play("build/rubble");
      expect(howl("war/atom-hit").fade).toHaveBeenCalled();
      expect(howl("build/rubble").fade).not.toHaveBeenCalled();
      const before = plays();
      clock += 2_000;
      theirs("war/hydrogen-hit");
      expect(plays()).toBe(before);
    });
  });

  it("doesn't play at a level that isn't a number", () => {
    build();
    play("build/city", { gain: NaN });
    expect(howlInstances.flatMap((h) => h.play.mock.calls)).toHaveLength(0);
    play("build/city");
    expect(volumeOf("build/city")).toBeGreaterThan(0);
  });

  it("fades an evicted cue instead of cutting it", () => {
    build({ effects: 1 });
    for (let i = 0; i < 11; i++) play("build/city");
    const howl = howlInstances.find((h) => h.src.includes("build/city"));
    const [from, to, ms] = howl.fade.mock.calls[0];
    expect(from).toBeGreaterThan(0);
    expect(to).toBe(0);
    expect(ms).toBeGreaterThan(0);
  });

  it("stops an evicted cue outright when the channel is silent", () => {
    // fade(0, 0, ...) never completes in Howler, so fading here would leave
    // the cue playing outside its budget with the interval and listener
    // leaked for the rest of the session.
    build({ effects: 1, muteOnBlur: true });
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    globalThis.dispatchEvent(new Event("blur"));
    for (let i = 0; i < 11; i++) play("build/city");
    const howl = howlInstances.find((h) => h.src.includes("build/city"));
    expect(howl.fade).not.toHaveBeenCalled();
    expect(howl.stop).toHaveBeenCalled();
  });

  it("drops the newest interface tick rather than stuttering the ratchet", () => {
    build({ interface: 1 });
    for (let i = 0; i < 5; i++) play("ui/tick");
    const howl = howlInstances.find((h) => h.src.includes("ui/atlas/tick"));
    expect(howl.play).toHaveBeenCalledTimes(4);
    expect(howl.fade).not.toHaveBeenCalled();
  });
});

describe("what a cue may ask", () => {
  const howl = (name: string) =>
    howlInstances.find((h) => h.src.includes(name));

  it("plays the same thing once when it happens ten times at once", () => {
    build({ effects: 1 });
    clock += 100;
    for (let i = 0; i < 10; i++) mixer.play("build/city");
    expect(howl("build/city").play).toHaveBeenCalledTimes(1);
  });

  it("plays its takes in turn, each a little different", () => {
    build({ effects: 1 });
    for (let i = 0; i < 6; i++) play("order/attack");
    expect(howlInstances).toHaveLength(3);
    for (const h of howlInstances) {
      expect(h.play).toHaveBeenCalledTimes(2);
      for (const [rate] of h.rate.mock.calls) {
        expect(Math.abs(rate - 1)).toBeLessThanOrEqual(0.025);
      }
    }
  });

  it("is as loud, on its side and as late as asked", () => {
    build({ effects: 0.5 });
    play("war/atom-hit", { gain: 0.4, pan: -0.5, from: 1.2 });
    const h = howl("war/atom-hit");
    expect(volumeOf("war/atom-hit")).toBeCloseTo(0.25 * 0.4);
    expect(h.stereo).toHaveBeenCalledWith(-0.5, 1);
    expect(h.seek).toHaveBeenCalledWith(1.2, 1);

    // The slider moves the channel, not how near the bomb was.
    settings.setAudioVolume("effects", 1);
    expect(volumeOf("war/atom-hit")).toBeCloseTo(0.4);
  });

  it("lets a shell go before a hydrogen bomb", () => {
    build({ effects: 1 });
    play("war/hydrogen-hit");
    play("war/shell");
    for (let i = 0; i < 9; i++) play("build/city");
    expect(howl("war/hydrogen-hit").fade).not.toHaveBeenCalled();
    expect(howl("war/shell").fade).toHaveBeenCalled();
  });

  it("rings the same alarm once, however many attacks begin", () => {
    build({ alerts: 1 });
    for (let i = 0; i < 20; i++) play("alert/attacked");
    expect(howl("alert/attacked").play).toHaveBeenCalledTimes(1);
    // Another danger has its own.
    play("alert/nuclear-atom");
    expect(howl("alert/nuclear-atom").play).toHaveBeenCalledTimes(1);
    clock += 12_000;
    play("alert/attacked");
    expect(howl("alert/attacked").play).toHaveBeenCalledTimes(2);
  });

  it("has no word for a skirmish while an army marches in", () => {
    build({ alerts: 1 });
    play("alert/attacked");
    clock += 5_000;
    play("alert/skirmish");
    clock += 8_000;
    play("alert/skirmish");
    play("alert/skirmish");
    expect(howl("alert/skirmish").play).toHaveBeenCalledTimes(1);
  });

  it("stays about as loud with ten things to hear as with one", () => {
    build({ effects: 1 });
    const gains: number[] = [];
    for (let i = 0; i < 10; i++) {
      play("build/city");
      gains.push(volumeOf("build/city")!);
    }
    expect(gains[0]).toBe(1);
    expect(gains[4]).toBeCloseTo(Math.SQRT1_2);
    expect([...gains].sort((a, b) => b - a)).toEqual(gains);
  });

  it("gets used to a gun that fires all day, and hears it anew after a rest", () => {
    build({ effects: 1 });
    const shot = () => {
      play("war/battery-shell");
      const at = volumeOf("war/battery-shell")!;
      mixer["active"].length = 0;
      clock += 700;
      return at;
    };
    const day = Array.from({ length: 40 }, shot);
    expect(day[0]).toBe(1);
    expect(day[20]).toBeLessThan(0.6);
    expect(day[39]).toBeGreaterThan(0.35);
    clock += 60_000;
    expect(shot()).toBeGreaterThan(0.95);
  });

  it("never tires of a MIRV", () => {
    build({ effects: 1 });
    for (let i = 0; i < 10; i++) {
      play("war/mirv-lance");
      mixer["active"].length = 0;
    }
    expect(volumeOf("war/mirv-lance")).toBe(1);
  });

  it("holds the field back under a hydrogen bomb in view", () => {
    build({ effects: 1 });
    play("build/city");
    play("war/hydrogen-hit");
    expect(howl("build/city").fade).toHaveBeenCalledWith(1, 0.4, 180, 1);
    expect(volumeOf("war/hydrogen-hit")).toBe(1);
    play("build/farm");
    expect(volumeOf("build/farm")).toBeLessThan(0.4);
    clock += 3_000;
    howl("build/city")._fire("end", 1);
    howl("war/hydrogen-hit")._fire("end", 2);
    howl("build/farm")._fire("end", 3);
    play("build/port");
    expect(volumeOf("build/port")).toBe(1);
  });

  it("holds nothing back for a bomb in the distance", () => {
    build({ effects: 1 });
    play("build/city");
    play("war/hydrogen-hit", { gain: 0.3, far: 0.4 });
    expect(howl("build/city").fade).not.toHaveBeenCalled();
  });

  it("muffles what is far, and gives the node back as it was", () => {
    const node = { connect: vi.fn((to: unknown) => to), disconnect: vi.fn() };
    const filter = {
      type: "",
      frequency: { value: 0 },
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    build({ effects: 1 });
    const master = {};
    (Howler as any).ctx = { createBiquadFilter: () => filter };
    (Howler as any).masterGain = master;
    try {
      mixer.preload("war/hydrogen-hit");
      howl("war/hydrogen-hit")._soundById = () => ({ _node: node });
      const cutoffs = [0.1, 0.9].map((far) => {
        play("war/hydrogen-hit", { far });
        return filter.frequency.value;
      });
      expect(filter.type).toBe("lowpass");
      expect(cutoffs[0]).toBeGreaterThan(2_000);
      expect(cutoffs[1]).toBeLessThan(500);
      expect(node.connect).toHaveBeenLastCalledWith(filter);
      howl("war/hydrogen-hit")._fire("end", 2);
      expect(node.connect).toHaveBeenLastCalledWith(master);
    } finally {
      (Howler as any).ctx = undefined;
      (Howler as any).masterGain = undefined;
    }
  });

  it("drops a shell rather than cut anything heavier", () => {
    build({ effects: 1 });
    for (let i = 0; i < 10; i++) play("build/city");
    play("war/shell");
    expect(howl("build/city").fade).not.toHaveBeenCalled();
    expect(howl("war/shell").play).not.toHaveBeenCalled();
  });
});

describe("cues still loading", () => {
  /** A cue asked for, whose file lands `ms` later. */
  const late = (name: SoundEffect, ms: number, options?: CueOptions) => {
    build({ effects: 1 });
    mixer.preload(name);
    const howl = howlInstances[0];
    howl._state = "loading";
    play(name, options);
    expect(howl.play).not.toHaveBeenCalled();
    clock += ms;
    howl._state = "loaded";
    howl._fire("load", -1);
    return howl;
  };

  it("plays as soon as the file is there", () => {
    expect(late("build/city", 300).play).toHaveBeenCalledTimes(1);
  });

  it("stays silent when the moment is gone", () => {
    expect(late("build/city", 900).play).not.toHaveBeenCalled();
  });

  it("waits longer for a great moment", () => {
    expect(late("war/hydrogen-hit", 2_000).play).toHaveBeenCalledTimes(1);
  });

  it("skips what was missed of a sound that ends with something", () => {
    const howl = late("war/omen-hydrogen", 500, { from: 1 });
    expect(howl.seek).toHaveBeenCalledWith(1.5, 1);
  });
});

describe("the last scene of a game", () => {
  const howl = (name: string) =>
    howlInstances.find((h) => h.src.includes(name));

  it("has the stage: the field draws far back and no alarm rings", () => {
    build({ effects: 1, alerts: 1 });
    play("build/city");
    const before = volumeOf("build/city")!;
    play("state/victory-scene", { from: 0 });
    expect(volumeOf("build/city")).toBeCloseTo(before * 0.22);
    play("alert/attacked");
    expect(howl("alert/attacked")).toBeUndefined();
    // Not even a bomb gives the field its voice back.
    play("war/hydrogen-hit");
    play("build/farm");
    expect(volumeOf("build/farm")).toBeLessThan(0.25);
    clock += 7_000;
    play("alert/attacked");
    expect(howl("alert/attacked").play).toHaveBeenCalledTimes(1);
  });

  it("dies away when it is skipped, and gives the stage back", () => {
    build({ effects: 1, alerts: 1 });
    play("state/victory");
    play("state/victory-scene", { from: 0 });
    clock += 1_500;
    mixer.stop("state/victory-scene");
    const scene = howl("state/victory-scene");
    expect(scene.fade).toHaveBeenCalledWith(1, 0, 280, expect.any(Number));
    expect(scene.stop).not.toHaveBeenCalled();
    scene._fire("fade", scene.play.mock.results[0].value);
    expect(scene.stop).toHaveBeenCalledTimes(1);
    expect(howl("state/victory.").fade).not.toHaveBeenCalled();
    play("alert/attacked");
    expect(howl("alert/attacked").play).toHaveBeenCalledTimes(1);
  });

  it("stays silent when it is skipped before its file is there", () => {
    build({ effects: 1 });
    mixer.preload("state/defeat-scene");
    const [scene] = howlInstances;
    scene._state = "loading";
    play("state/defeat-scene", { from: 0 });
    clock += 1_300;
    mixer.stop("state/defeat-scene");
    scene._state = "loaded";
    scene._fire("load", -1);
    expect(scene.play).not.toHaveBeenCalled();
  });
});

describe("the film of the game", () => {
  it("silences the game but for the desk and its dangers, then gives it back", () => {
    build({ effects: 1, alerts: 1, interface: 1, music: 0.5 });
    const music = new Howl({ src: ["sounds/sov/music/calm.mp3"] }) as any;
    mixer.register(music, "music");
    play("build/city");
    const city = howlInstances.find((h) => h.src.includes("build/city"));

    mixer.yieldToFilm(true);
    expect(music.fade).toHaveBeenLastCalledWith(0.25, 0, 250);
    expect(city.fade).toHaveBeenCalledWith(1, 0, 250, expect.any(Number));
    play("build/farm");
    expect(howlInstances.some((h) => h.src.includes("build/farm"))).toBe(false);
    play("alert/attacked");
    play("ui/tap");
    expect(volumeOf("alert/attacked")).toBe(1);
    expect(volumeOf("/tap")).toBe(1);
    // The film's own music has the player's level.
    expect(mixer.volumeFor("music")).toBe(0.25);
    // A slider moved meanwhile doesn't bring the game's music back.
    settings.setAudioVolume("music", 1);
    expect(music.volume()).toBe(0);

    mixer.yieldToFilm(false);
    expect(music.fade).toHaveBeenLastCalledWith(0, 1, 1_500);
    play("build/farm");
    expect(volumeOf("build/farm")).toBe(1);
  });
});

describe("memory", () => {
  it("lets go of what hasn't been heard for longest", () => {
    build({ effects: 1 });
    // Three of these fill the budget (40 MB) and a fourth is too many.
    seconds.each = 35;
    const names = ["build/city", "build/farm", "build/port", "build/oil"];
    for (const name of names) {
      play(name as SoundEffect);
      const howl = howlInstances[howlInstances.length - 1];
      howl._fire("load", -1);
      howl._fire("end", howl.play.mock.results[0].value);
    }
    expect(howlInstances.map((h) => h.unload.mock.calls.length)).toEqual([
      1, 0, 0, 0,
    ]);
  });

  it("never lets go of what is playing", () => {
    build({ effects: 1 });
    seconds.each = 200;
    play("war/hydrogen-hit");
    howlInstances[0]._fire("load", -1);
    play("build/city");
    howlInstances[1]._fire("load", -1);
    expect(howlInstances[0].unload).not.toHaveBeenCalled();
  });
});

describe("failed cues", () => {
  const builtCity = () =>
    howlInstances.filter((h) => h.src.includes("build/city"));

  // effects holds 10 concurrent voices, so filling it is what makes a lost
  // slot observable: the next play has to steal one.
  const fillEffectsChannel = () => {
    for (let i = 0; i < 10; i++) play("build/city");
  };

  it("gives the channel slot back when a cue fails to play", () => {
    // Neither "end" nor "stop" fires for a cue that never started, so without
    // playerror its entry sits in `active` for the session and the channel is
    // a voice poorer. alerts holds only 3, so it does not take many before a
    // channel stops playing at all -- silently, which is the bad kind.
    build({ effects: 1 });
    fillEffectsChannel();
    const howl = builtCity()[0];
    expect(howl.fade).not.toHaveBeenCalled();

    howl._fire("playerror", howl.play.mock.results[0].value);
    play("build/city");

    // The freed slot took the eleventh play, so nothing had to be evicted.
    expect(howl.fade).not.toHaveBeenCalled();
  });

  it("gives back every slot a cue held when its file will not load", () => {
    build({ effects: 1 });
    fillEffectsChannel();
    const howl = builtCity()[0];
    expect(builtCity().length).toBe(1);

    // Howler emits loaderror with a null id, so there is nothing to match one
    // playback against -- every entry for this Howl has to go together.
    howl._fire("loaderror", -1);
    play("build/city");

    // All ten slots came back, so nothing was evicted...
    expect(howl.fade).not.toHaveBeenCalled();
    expect(howl.stop).not.toHaveBeenCalled();
    // ...and the dead Howl left the cache, so this is a fresh one rather than
    // the same corpse handing out entries nothing can ever release.
    expect(builtCity().length).toBe(2);
  });

  it("never puts a cue above its channel level", () => {
    // Howler defaults a Howl to full scale, and on a cue's first play the
    // queued volume write lands a macrotask after the sound has started -- so
    // the attack went out at full channel scale wherever the slider was. The
    // gap itself is Howler queue behaviour this double does not model; what
    // is checked here is the invariant it broke.
    build({ effects: 0.5 });
    play("build/city");
    const howl = builtCity()[0];

    const ceiling = perceptualGain(0.5);
    expect(Math.max(...howl.volumes)).toBeLessThanOrEqual(ceiling);
  });

  it("settles a preview whose file will not load", async () => {
    // previewCue resolves through releaseOnce, whose three listeners are all
    // id-bound and none of which can ever fire for a cue that never played.
    // The promise gates a preview button's disabled state, so left unsettled
    // the first UI to wire this up gets a button stuck disabled for good.
    build({ effects: 1 });
    const pending = mixer.previewCue("effects");
    const howl = builtCity()[0];

    howl._fire("loaderror", -1);

    // Raced against a real timeout rather than awaited bare: getting this
    // wrong should fail the test, not hang the suite.
    const outcome = await Promise.race([
      pending.then(() => "settled"),
      new Promise((r) => setTimeout(() => r("hung"), 50)),
    ]);
    expect(outcome).toBe("settled");
  });

  it("unloads a discarded cue instead of stranding it in Howler", () => {
    // A Howl adds itself to Howler._howls when constructed and is only ever
    // removed by unload(). Dropping it from our cache alone would leave it
    // there for the life of the page, unreachable and slowing every
    // Howler.volume() call, once per failed attempt.
    build({ effects: 1 });
    play("build/city");
    const howl = builtCity()[0];

    howl._fire("loaderror", -1);

    expect(howl.unload).toHaveBeenCalled();
  });
});

describe("registered loops", () => {
  it("keeps following a howl registered while its channel was silent", () => {
    // MenuMusic hands the theme straight over rather than ramping when music
    // is already down, so the mixer is what has to bring it back up. Verified
    // here rather than reasoned about, since that path never ramps at all.
    build({ music: 0 });
    const howl = { volume: vi.fn() } as any;

    mixer.register(howl, "music");
    expect(howl.volume).toHaveBeenLastCalledWith(0);

    settings.setAudioVolume("music", 1);

    expect(howl.volume).toHaveBeenLastCalledWith(1);
  });
});

describe("output limiter", () => {
  const audioParam = () => ({ setValueAtTime: vi.fn() });

  const fakeGraph = () => {
    const limiter = {
      threshold: audioParam(),
      knee: audioParam(),
      ratio: audioParam(),
      attack: audioParam(),
      release: audioParam(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    const destination = { id: "destination" };
    const masterGain = { connect: vi.fn(), disconnect: vi.fn() };
    const lift = {
      gain: audioParam(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    const ctx = {
      currentTime: 0,
      destination,
      createDynamicsCompressor: vi.fn(() => limiter),
      createGain: vi.fn(() => lift),
    };
    (Howler as any).ctx = ctx;
    (Howler as any).masterGain = masterGain;
    return { limiter, lift, masterGain, ctx, destination };
  };

  afterEach(() => {
    (Howler as any).ctx = undefined;
    (Howler as any).masterGain = undefined;
  });

  it("sits between Howler's master gain and the speakers", () => {
    const { limiter, lift, masterGain, destination } = fakeGraph();
    build();

    // Howler wires masterGain straight to the destination; the limiter has to
    // replace that connection rather than hang off the side of it.
    expect(masterGain.disconnect).toHaveBeenCalled();
    expect(masterGain.connect).toHaveBeenCalledWith(lift);
    expect(lift.connect).toHaveBeenCalledWith(limiter);
    expect(limiter.connect).toHaveBeenCalledWith(destination);
  });

  it("is set as a limiter rather than a compressor", () => {
    const { limiter } = fakeGraph();
    build();

    // Hard knee and a high ratio: everything under the threshold passes
    // untouched, and peaks are held just under 0 dBFS.
    expect(limiter.knee.setValueAtTime).toHaveBeenCalledWith(0, 0);
    expect(
      limiter.ratio.setValueAtTime.mock.calls[0][0],
    ).toBeGreaterThanOrEqual(12);
    const threshold = limiter.threshold.setValueAtTime.mock.calls[0][0];
    expect(threshold).toBeLessThan(0);
    expect(threshold).toBeGreaterThan(-12);
    // Fast enough to catch a cue transient.
    expect(limiter.attack.setValueAtTime.mock.calls[0][0]).toBeLessThan(0.02);
  });

  it("puts the graph back on dispose rather than chaining a second one", () => {
    const { limiter, masterGain, destination } = fakeGraph();
    const mixer = build();
    masterGain.connect.mockClear();

    mixer.dispose();

    expect(limiter.disconnect).toHaveBeenCalled();
    expect(masterGain.connect).toHaveBeenCalledWith(destination);
  });

  it("does nothing when there is no web audio to splice into", () => {
    // html5-only fallback: no graph, and this must not throw on the way past.
    expect(() => build()).not.toThrow();
  });
});

describe("cue loading", () => {
  it("keeps cues on web audio rather than streaming them", () => {
    // Only the two music tracks stream (see SoundManager/MenuMusic). Cues are
    // small, need the Web Audio graph, and would pick up HTML5 Audio's start
    // latency on every click if this ever got applied across the board.
    build({ effects: 1, interface: 1 });
    play("build/city");
    play("ui/tap");
    expect(howlInstances.length).toBeGreaterThan(0);
    for (const howl of howlInstances) expect(howl.html5).toBe(false);
  });
});

describe("playback bookkeeping", () => {
  // The mixer is a page-level singleton and its Howls are cached per cue, so
  // a listener left registered by one play is never collected. A cue like
  // "click" plays thousands of times a session.
  const listenerCount = (howl: any) =>
    (howl._listeners.get("end")?.size ?? 0) +
    (howl._listeners.get("stop")?.size ?? 0);

  it("leaves no listener behind when a cue plays out", () => {
    build({ effects: 1 });
    play("build/city");
    const howl = howlInstances.find((h) => h.src.includes("build/city"));
    const id = howl.play.mock.results[0].value;

    howl._fire("end", id);

    expect(listenerCount(howl)).toBe(0);
  });

  it("leaves no listener behind when a cue is stopped early", () => {
    build({ effects: 1 });
    play("build/city");
    const howl = howlInstances.find((h) => h.src.includes("build/city"));
    const id = howl.play.mock.results[0].value;

    howl.stop(id);

    expect(listenerCount(howl)).toBe(0);
  });

  it("does not accumulate listeners across repeated plays of one cue", () => {
    build({ effects: 1 });
    for (let i = 0; i < 6; i++) {
      play("build/city");
      const howl = howlInstances.find((h) => h.src.includes("build/city"));
      howl._fire("end", howl.play.mock.results[i].value);
    }
    const howl = howlInstances.find((h) => h.src.includes("build/city"));
    expect(listenerCount(howl)).toBe(0);
  });
});

describe("focus duck", () => {
  function blur() {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    globalThis.dispatchEvent(new Event("blur"));
  }

  it("silences flavour but keeps alerts once mute-on-blur is on", () => {
    build({ effects: 1, alerts: 1, music: 1, muteOnBlur: true });
    blur();
    expect(mixer.volumeFor("effects")).toBe(0);
    expect(mixer.volumeFor("music")).toBe(0);
    expect(mixer.volumeFor("alerts")).toBeCloseTo(1);
  });

  it("silences alerts too when the player turns that off", () => {
    build({ alerts: 1, muteOnBlur: true, alertsWhenUnfocused: false });
    blur();
    expect(mixer.volumeFor("alerts")).toBe(0);
  });

  it("changes nothing when mute-on-blur is off, which is the default", () => {
    build({ effects: 1, muteOnBlur: false });
    blur();
    expect(mixer.volumeFor("effects")).toBeCloseTo(1);
  });

  it("restores on refocus", () => {
    build({ effects: 1, muteOnBlur: true });
    blur();
    expect(mixer.volumeFor("effects")).toBe(0);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    globalThis.dispatchEvent(new Event("focus"));
    expect(mixer.volumeFor("effects")).toBeCloseTo(1);
  });
});

describe("a paused game", () => {
  const howlOf = (name: SoundEffect) =>
    howlInstances.find((h) => cueFiles(name).some((f) => h.src.includes(f)));

  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout"] }));
  afterEach(() => vi.useRealTimers());

  it("stops its sounds where they are, not those of the menus", () => {
    build({ effects: 1, interface: 1 });
    play("build/city", { gain: 0.5 });
    play("ui/tap");
    play("order/attack");
    mixer.holdGame(true);
    const city = howlOf("build/city");
    expect(city.fade).toHaveBeenLastCalledWith(
      expect.closeTo(0.5),
      0,
      expect.any(Number),
      1,
    );
    vi.advanceTimersByTime(1_000);
    expect(city.pause).toHaveBeenCalledWith(1);
    expect(howlOf("ui/tap").pause).not.toHaveBeenCalled();
    expect(howlOf("order/attack").pause).not.toHaveBeenCalled();

    mixer.holdGame(false);
    expect(city.play).toHaveBeenLastCalledWith(1);
    expect(city.fade).toHaveBeenLastCalledWith(
      0,
      expect.closeTo(0.5),
      expect.any(Number),
      1,
    );
  });

  it("has the volume set meanwhile when it goes on", () => {
    build({ effects: 1 });
    play("build/city");
    mixer.holdGame(true);
    settings.setAudioVolume("effects", 0.5);
    expect(volumeOf("build/city")).toBe(0);
    mixer.holdGame(false);
    expect(volumeOf("build/city")).toBeCloseTo(0.25);
  });

  it("still answers an order given meanwhile", () => {
    build({ effects: 1 });
    mixer.holdGame(true);
    play("order/attack");
    expect(howlOf("order/attack").play).toHaveBeenCalled();
    mixer.holdGame(false);
    expect(howlOf("order/attack").play).toHaveBeenCalledTimes(1);
  });

  it("forgets a cue whose file comes once the game is paused", () => {
    build({ effects: 1 });
    mixer.preload("build/city");
    const city = howlOf("build/city");
    city._state = "loading";
    play("build/city");
    clock += 10;
    mixer.holdGame(true);
    city._fire("load", -1);
    expect(city.play).not.toHaveBeenCalled();
  });

  it("starts nothing again when the game is left", () => {
    build({ effects: 1 });
    play("build/city");
    mixer.holdGame(true);
    vi.advanceTimersByTime(1_000);
    mixer.leaveGame();
    expect(howlOf("build/city").play).toHaveBeenCalledTimes(1);
    play("build/city");
    expect(howlOf("build/city").play).toHaveBeenCalledTimes(2);
  });
});

describe("preview cues", () => {
  it("plays the channel's representative cue and resolves when it ends", async () => {
    build({ effects: 1 });
    const pending = mixer.previewCue("effects");
    const howl = howlInstances.find((h) => h.src.includes("build/city"));
    expect(howl.play).toHaveBeenCalled();
    howl._fire("end", 1);
    await expect(pending).resolves.toBeUndefined();
  });

  it("resolves immediately when the channel is muted", async () => {
    build({ effects: 0 });
    await expect(mixer.previewCue("effects")).resolves.toBeUndefined();
    expect(howlInstances.length).toBe(0);
  });
});

describe("initAudioMixer", () => {
  it("runs the one-time audio reset before reading a single volume", () => {
    // initAudioMixer is the only path both Main.ts and ClientGameRunner take,
    // so it is where the reset has to land to be guaranteed to run ahead of
    // the constructor that caches the values it clears. Reading the mixer's
    // own level is the check that matters: a reset that ran afterwards would
    // leave it here playing the stale value.
    localStorage.setItem("settings.audio.ambience", "1");
    const created = initAudioMixer(new UserSettings());
    try {
      expect(localStorage.getItem("settings.audio.ambience")).toBeNull();
      expect(created.volumeFor("ambience")).toBeCloseTo(perceptualGain(0.8));
    } finally {
      resetAudioMixerForTest();
    }
  });

  it("leaves a player who has already been reset alone", () => {
    localStorage.setItem("settings.audio.resetVersion", "1");
    localStorage.setItem("settings.audio.ambience", "1");
    initAudioMixer(new UserSettings());
    try {
      expect(localStorage.getItem("settings.audio.ambience")).toBe("1");
    } finally {
      resetAudioMixerForTest();
    }
  });
});
