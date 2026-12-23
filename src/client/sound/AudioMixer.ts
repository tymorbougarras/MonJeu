import { Howl, Howler } from "howler";
import { Platform } from "../Platform";
import { DA_CHANGE_EVENT } from "../sovnation/Da";
import {
  AudioCategory,
  USER_SETTINGS_CHANGED_EVENT,
  UserSettings,
} from "../UserSettings";
import { whenPageIdle } from "../WhenPageIdle";
import { Beds } from "./Beds";
import {
  cueAsked,
  setAudioControls,
  setBedPlayer,
  setCuePlayer,
  type SynthBus,
} from "./CuePlayer";
import {
  answersHand,
  categoryOf,
  CueCategory,
  cueFiles,
  CueOptions,
  cueRest,
  cueStage,
  cueUnder,
  cueWears,
  cueWeight,
  DESK_CUES,
  SoundEffect,
} from "./Sounds";

/** Every channel a sound can actually play on. */
export type PlayableCategory = Exclude<AudioCategory, "master">;

/**
 * Whether the two music tracks stream from a media element instead of being
 * decoded into memory up front.
 *
 * Streaming is only safe where the browser honours `volume` on a media
 * element. Safari 15.4+ exposes that exact behaviour through
 * `:volume-locked`: WebKit sets the state when the element is constructed, so
 * a detached, source-less `<audio>` is enough and needs no media fetch or
 * gesture. When it matches, a streamed track cannot be turned down or muted at
 * all (#5457), so it takes the Web Audio path instead, despite the cost -- the
 * decoded track is roughly an order of magnitude larger than the file, so it is
 * never loaded until the music channel is audible (SoundManager, MenuMusic).
 *
 * Browsers without the selector throw from `matches()`. `Platform.isIOS` is
 * the fallback there, chiefly for iOS before 15.4; feature detection wins
 * everywhere the selector exists, including a future iOS that unlocks volume.
 *
 * Cues and ambience are Web Audio everywhere and were never affected.
 *
 * A function, not a constant: it is read when a track is built, so a test can
 * stand in a different capability without re-importing the module graph.
 */
export function streamsMusic(): boolean {
  try {
    return !document.createElement("audio").matches(":volume-locked");
  } catch {
    return !Platform.isIOS;
  }
}

const PLAYABLE: readonly PlayableCategory[] = [
  "music",
  "effects",
  "alerts",
  "ambience",
  "interface",
];

/**
 * Slider positions are linear but perceived loudness is roughly logarithmic,
 * so feeding the position straight to Howler makes the top of the range sound
 * identical. Squaring gives an audio taper.
 */
export function perceptualGain(position: number): number {
  const clamped = Math.max(0, Math.min(1, position));
  return clamped * clamped;
}

/**
 * Limiter, not compressor: a hard knee leaves everything below the threshold
 * completely untouched and holds the peaks just under 0 dBFS, rather than
 * shaping the whole signal. 20:1 is the Web Audio maximum ratio. The attack
 * is fast enough to catch a cue transient without being so instant that it
 * distorts low frequencies.
 */
/**
 * The files keep 8 to 15 dB of headroom, for ten of them at once: this gives
 * it back, so that the game is as loud as its neighbours on the player's
 * machine with the sliders where they start, a bomb just under the limiter.
 */
const LIFT = 1.8;
const LIMITER_THRESHOLD_DB = -3;
const LIMITER_RATIO = 20;
const LIMITER_ATTACK_S = 0.003;
const LIMITER_RELEASE_S = 0.25;

/**
 * Concurrent one-shots per channel, replacing a single global cap. Budgets
 * never cross channels, so a burst of combat cannot silence an alert.
 */
const BUDGET: Record<CueCategory, number> = {
  effects: 10,
  alerts: 2,
  interface: 4,
  ambience: 2,
};

/**
 * What happens between others (sound/Ear.ts) is a murmur: this many at once,
 * so long between two, and never at the expense of what is the player's. A
 * great one, a bomb, doesn't wait its turn.
 */
const OTHERS_VOICES = 2;
const OTHERS_GAP_MS = 2_000;
/** Before anything of the player's gives way, they do. */
const OTHERS_WEIGHT = -1;

/** The same cue twice within this is one cue: ten cities built at once. */
const SAME_CUE_GAP_MS = 70;

/**
 * The more there is to hear, the less each of it weighs: with `CROWD` sounds
 * already there a new one is 3 dB lower, with a full channel nearly 6. The
 * whole stays about as loud in a world war as in a skirmish.
 */
const CROWD = 4;

/**
 * The ear gets used to it: a small sound that keeps coming back (a battery
 * firing on a ship for an hour, coins) sinks into the background, and has its
 * full level again after a rest. Each time counts for `s` seconds; `times` of
 * them take 3 dB off.
 */
const HABIT = { s: 12, times: 4 };

/** Under a great moment (a hydrogen bomb in view) the rest of the field draws
 *  back to this, for this long. */
const DUCKED = 0.4;
const DUCK_MS = 2_600;
const DUCK_FADE_MS = 180;
/** Under the last scene of a game, for as long as it lasts. */
const STAGED = 0.22;
/** What falls silent under the film of the game, which has its own music.
 *  The desk still answers, and a danger is still told. */
const HUSHED_BY_FILM: ReadonlySet<PlayableCategory> = new Set([
  "music",
  "effects",
  "ambience",
]);
/** The game's music leaves for it, and is back after. */
const FILM_FADE_MS = { out: 250, in: 1_500 };
/** From this loud on, a great moment silences the others. */
const DUCKS_FROM = 0.5;

/** What the distance leaves of a sound: under this, in Hz, just out of view,
 *  and as far as it carries. Thunder, then a rumble. */
const MUFFLED_HZ = { near: 3_200, far: 380 };

/** A cue whose file comes later than this has missed its moment: it is kept
 *  for the next time. The great moments wait longer. */
const LATE_MS = 700;
const LATE_MAJOR_MS = 2_500;

/**
 * Decoded sound kept in memory, bytes. Every cue of the game decoded at once
 * would weigh some 150 MB; past this, those not heard for longest are let go
 * and fetched again (from the browser's own cache) if they come back.
 */
const DECODED_BUDGET = 40 * 1024 * 1024;
const BYTES_PER_SAMPLE = 4;

/** A round robin is not enough against the ear: takes also move a little. */
const TAKE_RATE_SPREAD = 0.05;

/**
 * Interface ticks drop the newest instead of stealing the oldest: a fifth tick
 * inside one drag is inaudible anyway, and stealing makes the ratchet stutter.
 */
const DROP_NEWEST: ReadonlySet<CueCategory> = new Set<CueCategory>([
  "interface",
]);

/** Representative cue per channel for the settings tab's test buttons. */
const PREVIEW_CUE: Record<Exclude<CueCategory, "ambience">, SoundEffect> = {
  effects: "build/city",
  alerts: "alert/attacked",
  interface: "ui/tap",
};

/** What is heard of the game leaves when it is paused, and is back after. */
const STILL_FADE_MS = { out: 250, in: 350 };
/** The same for the music. */
const REST_FADE_MS = { out: 400, in: 800 };
/** A slider that moves in a paused game is heard for this long after. */
export const TASTE_MS = 2000;
// Evicting with a hard stop clicks. Duck out over a few frames instead.
const EVICT_FADE_MS = 60;
/** Stopped because what it went with is over: heard to go, not cut. */
const STOP_FADE_MS = 280;

interface ActiveSound {
  name: SoundEffect;
  howl: Howl;
  id: number;
  category: CueCategory;
  weight: number;
  /** Its own level under the channel's: how near it is. */
  gain: number;
  /** It happens between others. */
  others: boolean;
  /** Stopped where it is by a pause, or about to be. */
  halt?: ReturnType<typeof setTimeout>;
  /**
   * What finishing means for this playback. Held here as well as in the
   * Howler listeners so that a cue which can never finish on its own -- a
   * file that would not load -- can still be settled by whoever gives up on
   * it, without that code needing to know what any given cue was for.
   */
  done: () => void;
}

/**
 * Owns everything about how loud a sound is: the six channels, the window
 * focus duck, and the per-channel concurrency budgets.
 *
 * One instance per page, created in Main.ts, so the home page's menu theme and
 * the in-game SoundManager share it. It follows UserSettings directly through
 * USER_SETTINGS_CHANGED_EVENT rather than an EventBus, because the page and a
 * running game have different bus instances and volume has to reach both.
 */
export class AudioMixer {
  private volumes = new Map<AudioCategory, number>();
  private focused = true;
  /** Music, whose volume must follow its channel. */
  private registered = new Map<Howl, PlayableCategory>();
  /** By file, the least recently played first. */
  private cache = new Map<string, Howl>();
  /** What each decoded file weighs. */
  private weights = new Map<Howl, number>();
  /** Take to play next, and when each cue last played. */
  private turns = new Map<SoundEffect, number>();
  private lastPlayed = new Map<SoundEffect, number>();
  /** When something between others was last heard. */
  private murmured = -Infinity;
  /** How often a small sound has just been heard, and since when. */
  private readonly habits = new Map<SoundEffect, { n: number; at: number }>();
  /** Until when the small sounds of the field stay back, and how far. */
  private duckedUntil = -Infinity;
  private ducked = DUCKED;
  /** Until when the stage belongs to the last scene of the game. */
  private stagedUntil = -Infinity;
  /** The film of the game plays. */
  private filmPlays = false;
  /** Since when the game stands still; null while it goes on. */
  private stillSince: number | null = null;
  /** The registered sounds that are stopped too, or about to be. */
  private readonly resting = new Map<Howl, ReturnType<typeof setTimeout>>();
  /** When a cue was last stopped, for one whose file still comes. */
  private readonly stopped = new Map<SoundEffect, number>();
  private active: ActiveSound[] = [];
  private disposers: (() => void)[] = [];
  private changeListeners = new Set<(category: PlayableCategory) => void>();
  private tasteListeners = new Set<() => void>();
  private limiter: DynamicsCompressorNode | null = null;
  private lift: GainNode | null = null;
  readonly beds = new Beds(this);

  constructor(private readonly userSettings: UserSettings) {
    for (const category of [...PLAYABLE, "master" as const]) {
      this.volumes.set(category, this.userSettings.audioVolume(category));
      this.followSetting(category);
    }
    this.followFocus();
    this.applyAll();
    // After applyAll on purpose: Howler builds its AudioContext lazily, and
    // the Howler.volume() write in there is what forces it into existence.
    this.safely("install limiter", () => this.installLimiter());
    this.warmDesk();
  }

  /** The desk's sounds, ready for the first touch, and again when the art
   *  direction brings its own. */
  private warmDesk(): void {
    let gone = false;
    const warm = () => {
      if (!gone) DESK_CUES.forEach((name) => this.preload(name));
    };
    whenPageIdle(warm);
    document.addEventListener(DA_CHANGE_EVENT, warm);
    this.disposers.push(() => {
      gone = true;
      document.removeEventListener(DA_CHANGE_EVENT, warm);
    });
  }

  /**
   * Splices a limiter between Howler's master gain and the speakers, so a
   * burst of concurrent cues cannot clip.
   *
   * It covers the cue channels and ambience, and -- everywhere streamsMusic()
   * is true -- NOT the music. Howler has no createMediaElementSource anywhere
   * in it, so the only connection into the graph is the Web Audio path and a
   * streamed music Howl plays straight out of its media element past all of
   * this.
   *
   * That gap is acceptable: the music's peaks stay 8 dB under full scale and
   * only one track plays at a time. The summing risk was always the cue layer.
   *
   * The limiter is not a level control, only for concurrency: how loud a sound
   * is against another is in the files (scripts/sovnation/sound/registry.py).
   */
  private installLimiter(): void {
    // Typed non-nullable by @types/howler, but genuinely absent until the
    // context is built and on any device falling back to html5-only audio --
    // no graph to splice into, and nothing to do.
    const ctx = Howler.ctx as AudioContext | undefined;
    const master = Howler.masterGain as GainNode | undefined;
    if (!ctx || !master) return;
    const limiter = ctx.createDynamicsCompressor();
    const now = ctx.currentTime;
    limiter.threshold.setValueAtTime(LIMITER_THRESHOLD_DB, now);
    limiter.knee.setValueAtTime(0, now);
    limiter.ratio.setValueAtTime(LIMITER_RATIO, now);
    limiter.attack.setValueAtTime(LIMITER_ATTACK_S, now);
    limiter.release.setValueAtTime(LIMITER_RELEASE_S, now);
    master.disconnect();
    const lift = ctx.createGain();
    lift.gain.setValueAtTime(LIFT, now);
    master.connect(lift);
    lift.connect(limiter);
    limiter.connect(ctx.destination);
    this.limiter = limiter;
    this.lift = lift;
  }

  /** Puts the graph back the way Howler had it, so a later mixer can splice
   * its own limiter in rather than chaining a second one behind this. */
  private removeLimiter(): void {
    const limiter = this.limiter;
    this.limiter = null;
    this.lift?.disconnect();
    this.lift = null;
    if (limiter === null) return;
    const ctx = Howler.ctx as AudioContext | undefined;
    const master = Howler.masterGain as GainNode | undefined;
    limiter.disconnect();
    if (!ctx || !master) return;
    master.disconnect();
    master.connect(ctx.destination);
  }

  dispose(): void {
    this.safely("stop beds", () => this.beds.dispose());
    this.safely("remove limiter", () => this.removeLimiter());
    this.disposers.forEach((off) => off());
    this.disposers = [];
    this.cache.forEach((howl) =>
      this.safely("unload cue", () => howl.unload()),
    );
    this.cache.clear();
    this.weights.clear();
    this.registered.clear();
    this.changeListeners.clear();
    this.tasteListeners.clear();
    this.active = [];
  }

  // ---------------------------------------------------------------- volumes

  /** Final gain for a channel: slider and the focus duck. */
  volumeFor(category: PlayableCategory): number {
    const slider = perceptualGain(this.volumes.get(category) ?? 0);
    return slider * this.focusFactor(category);
  }

  /** What the game itself may use of it: nothing while its film plays. */
  private levelOf(category: PlayableCategory): number {
    return this.isHushed(category) ? 0 : this.volumeFor(category);
  }

  private isHushed(category: PlayableCategory): boolean {
    return this.filmPlays && HUSHED_BY_FILM.has(category);
  }

  /** The film of the game has the floor, or gives it back. */
  yieldToFilm(plays: boolean): void {
    if (plays === this.filmPlays) return;
    if (plays) {
      for (const s of this.active.filter((s) =>
        HUSHED_BY_FILM.has(s.category),
      )) {
        this.letGo(s, FILM_FADE_MS.out);
      }
    }
    this.filmPlays = plays;
    const ms = plays ? FILM_FADE_MS.out : FILM_FADE_MS.in;
    for (const category of HUSHED_BY_FILM) this.applyTo(category, ms);
  }

  /**
   * The game stands still, or goes on. What was being heard of it stops where
   * it is, and takes up again from there, as what is seen of it does. What
   * answers the player (the menus, an order given meanwhile) is heard as ever.
   */
  holdGame(still: boolean): void {
    if (still === (this.stillSince !== null)) return;
    const now = performance.now();
    const since = this.stillSince ?? now;
    this.stillSince = still ? now : null;
    if (still) {
      for (const s of this.active) if (!answersHand(s.name)) this.halt(s);
    } else {
      // What had the stage has as much left of it as it had.
      if (this.stagedUntil > since) this.stagedUntil += now - since;
      if (this.duckedUntil > since) this.duckedUntil += now - since;
      for (const s of this.active) if (s.halt !== undefined) this.goOn(s);
    }
    this.safely("hold beds", () => this.beds.hold(still));
  }

  private halt(sound: ActiveSound): void {
    const { howl, id, category, gain, name } = sound;
    const from = this.levelOf(category) * gain;
    this.safely(`halt ${name}`, () => {
      if (from > 0) howl.fade(from, 0, STILL_FADE_MS.out, id);
    });
    // Not on "fade": a silent channel never gets there.
    sound.halt = setTimeout(
      () => this.safely(`halt ${name}`, () => howl.pause(id)),
      STILL_FADE_MS.out,
    );
  }

  private goOn(sound: ActiveSound): void {
    const { howl, id, category, gain, name } = sound;
    clearTimeout(sound.halt);
    sound.halt = undefined;
    this.safely(`go on with ${name}`, () => {
      // Silent before it plays: Howler starts it at the level it had.
      howl.volume(0, id);
      if (!howl.playing(id)) howl.play(id);
      const to = this.levelOf(category) * gain;
      // Howler never finishes a fade from a level to itself.
      if (to > 0) howl.fade(0, to, STILL_FADE_MS.in, id);
    });
  }

  /** The game is left: what a pause had stopped of it doesn't start again. */
  leaveGame(): void {
    for (const s of this.active.filter((s) => s.halt !== undefined)) {
      this.safely(`leave ${s.name}`, () => this.letGo(s, EVICT_FADE_MS));
    }
    this.resting.forEach((timer) => clearTimeout(timer));
    this.resting.clear();
    this.holdGame(false);
  }

  /** The music dies away and stops where it is, whether it was on its way in,
   *  or out. */
  rest(howl: Howl): void {
    const from = Number(howl.volume());
    this.safely("rest", () => {
      if (from > 0) howl.fade(from, 0, REST_FADE_MS.out);
    });
    const stop = () => this.safely("rest", () => howl.pause());
    this.resting.set(howl, setTimeout(stop, REST_FADE_MS.out));
  }

  /** It goes on from there, at the level its channel has by now. */
  goOnWith(howl: Howl, id: number): void {
    clearTimeout(this.resting.get(howl));
    this.resting.delete(howl);
    if (!this.registered.has(howl)) return;
    const rise = () => {
      const category = this.registered.get(howl);
      // Stopped again, or driven away, before it had started.
      if (category === undefined || this.resting.has(howl)) return;
      const [from, to] = [Number(howl.volume()), this.levelOf(category)];
      if (from !== to) howl.fade(from, to, REST_FADE_MS.in);
    };
    this.safely("go on", () => {
      if (howl.playing(id)) return rise();
      howl.volume(0);
      // Howler loses what is asked of a stream before it has really started.
      howl.once("play", () => this.safely("go on", rise), id);
      howl.play(id);
    });
  }

  isAudible(category: AudioCategory): boolean {
    if ((this.volumes.get("master") ?? 0) === 0) return false;
    if (category === "master") return true;
    return (this.volumes.get(category) ?? 0) > 0;
  }

  private focusFactor(category: PlayableCategory): number {
    if (this.focused) return 1;
    if (!this.userSettings.muteOnBlur()) return 1;
    // Alerts are information, not flavour: an inbound nuke should still reach
    // a player who has tabbed away, unless they have said otherwise.
    if (category === "alerts" && this.userSettings.alertsWhenUnfocused()) {
      return 1;
    }
    return 0;
  }

  private applyAll(): void {
    // Master is the one real GainNode Howler exposes; the rest is fan-out.
    this.safely("set master volume", () =>
      Howler.volume(perceptualGain(this.volumes.get("master") ?? 0)),
    );
    for (const category of PLAYABLE) this.applyTo(category);
  }

  /**
   * Where a sound outside Howler plugs in (the beds), with its channel's
   * level. Null when it wouldn't be heard, or before the page may make sound.
   */
  synth(category: CueCategory): SynthBus | null {
    const ctx = Howler.ctx as AudioContext | undefined;
    const master = Howler.masterGain as GainNode | undefined;
    const gain = this.isAudible(category) ? this.levelOf(category) : 0;
    if (!ctx || !master || gain === 0) return null;
    if (ctx.state !== "running") {
      // Howler puts an idle context to sleep; waking it is allowed once the
      // player has touched the page, and refused in silence before that.
      void ctx.resume?.().catch(() => {});
      return null;
    }
    return { ctx, out: master, gain };
  }

  /** While a bed plays, Howler must not think nothing does. */
  keepAwake(on: boolean): void {
    Howler.autoSuspend = !on;
  }

  /**
   * Notified when a channel's effective volume changes. For what this class
   * does not own: the beds, and music that starts when it is turned on.
   */
  onChange(listener: (category: PlayableCategory) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  /** Nobody sets by ear what a pause has silenced: the music comes back for
   *  whoever moves its slider or the first one, the ambience for its own. */
  taste(category: "master" | "music" | "ambience"): void {
    this.safely(`taste ${category}`, () => {
      if (category === "ambience") this.beds.taste(TASTE_MS);
      else this.tasteListeners.forEach((listener) => listener());
    });
  }

  /** For the music, which this class doesn't own. */
  onTaste(listener: () => void): () => void {
    this.tasteListeners.add(listener);
    return () => this.tasteListeners.delete(listener);
  }

  private applyTo(category: PlayableCategory, fadeMs = 0): void {
    const volume = this.levelOf(category);
    this.safely(`apply ${category} volume`, () => {
      this.registered.forEach((registeredCategory, howl) => {
        if (registeredCategory !== category || this.resting.has(howl)) return;
        const from = fadeMs > 0 ? Number(howl.volume()) : volume;
        // Howler never finishes a fade from a level to itself.
        if (from === volume) howl.volume(volume);
        else howl.fade(from, volume, fadeMs);
      });
      for (const sound of this.active) {
        if (sound.category !== category || sound.halt !== undefined) continue;
        sound.howl.volume(volume * sound.gain, sound.id);
      }
    });
    this.changeListeners.forEach((listener) =>
      this.safely("notify volume listener", () => listener(category)),
    );
  }

  private followSetting(category: AudioCategory): void {
    const type = `${USER_SETTINGS_CHANGED_EVENT}:settings.audio.${category}`;
    const handler = (event: Event) => {
      // detail is the serialised value — setCached stores strings.
      const raw = (event as CustomEvent<string>).detail;
      const parsed = typeof raw === "number" ? raw : parseFloat(raw);
      if (isNaN(parsed)) return;
      this.volumes.set(category, parsed);
      if (category === "master") this.applyAll();
      else this.applyTo(category);
    };
    globalThis.addEventListener(type, handler);
    this.disposers.push(() => globalThis.removeEventListener(type, handler));
  }

  private followFocus(): void {
    const update = () => {
      // hasFocus covers alt-tab; hidden covers a backgrounded tab that never
      // fired blur. Recomputed, never counted, so they cannot drift apart.
      const focused = !document.hidden && document.hasFocus();
      if (focused === this.focused) return;
      this.focused = focused;
      this.applyAll();
    };
    for (const type of ["blur", "focus"] as const) {
      globalThis.addEventListener(type, update);
      this.disposers.push(() => globalThis.removeEventListener(type, update));
    }
    document.addEventListener("visibilitychange", update);
    this.disposers.push(() =>
      document.removeEventListener("visibilitychange", update),
    );
  }

  // ------------------------------------------------------------------ loops

  /** Register a looping Howl so its volume follows its channel. */
  register(howl: Howl, category: PlayableCategory): void {
    this.registered.set(howl, category);
    this.safely("set registered volume", () =>
      howl.volume(this.levelOf(category)),
    );
  }

  /** From then on nothing brings it back. */
  unregister(howl: Howl): void {
    this.registered.delete(howl);
  }

  // -------------------------------------------------------------- one-shots

  /** Plays a cue on its own channel, within that channel's budget. */
  play(name: SoundEffect, options: CueOptions = {}): void {
    cueAsked();
    if (!this.isAudible(categoryOf(name)) || this.isLocked()) return;
    if (this.isHushed(categoryOf(name))) return;
    const now = performance.now();
    const rest = Math.max(SAME_CUE_GAP_MS, cueRest(name));
    const under = cueUnder(name);
    const since = (cue: SoundEffect) =>
      now - (this.lastPlayed.get(cue) ?? -Infinity);
    if (since(name) < rest || (under && since(under) < rest)) return;
    if (now < this.stagedUntil && categoryOf(name) === "alerts") return;
    if (options.others === true) {
      const waits = cueWeight(name) < 2 && now - this.murmured < OTHERS_GAP_MS;
      if (waits) return;
      // The same thing done to the player a moment later is heard in full.
      this.murmured = now;
    } else this.lastPlayed.set(name, now);
    this.safely(`play sound ${name}`, () => {
      const howl = this.load(this.nextTake(name));
      if (howl === null) return;
      if (howl.state() === "loaded") {
        this.start(name, howl, options);
        return;
      }
      const patience = cueWeight(name) === 2 ? LATE_MAJOR_MS : LATE_MS;
      howl.once("load", () => {
        const late = performance.now() - now;
        if (late > patience || (this.stopped.get(name) ?? -1) >= now) return;
        // The game was paused meanwhile.
        if ((this.stillSince ?? -1) >= now && !answersHand(name)) return;
        // What has to end with something doesn't wait: it skips more.
        const from =
          options.from === undefined ? undefined : options.from + late / 1000;
        this.safely(`play sound ${name}`, () =>
          this.start(name, howl, { ...options, from }),
        );
      });
    });
  }

  private start(name: SoundEffect, howl: Howl, options: CueOptions): void {
    const category = categoryOf(name);
    const weight = cueWeight(name);
    const asked = Math.max(0, Math.min(1, options.gain ?? 1));
    // A level that isn't a number can't be faded out again: the sound would
    // keep its place for ever, and the channel would end up mute.
    if (Number.isNaN(asked)) return;
    const others = options.others === true;
    if (others && !this.makeRoomForOthers(weight)) return;
    if (!this.makeRoom(category, others ? OTHERS_WEIGHT : weight)) return;
    const gain =
      asked *
      this.share(category, weight, others) *
      (cueWears(name) && !others ? this.habit(name) : 1);
    const stage = cueStage(name);
    if (stage > 0) {
      this.stagedUntil = performance.now() + stage;
      this.drawBack(STAGED, stage);
      this.beds.drawBack("ambience", STAGED, stage);
    } else if (
      category === "effects" &&
      weight === 2 &&
      !others &&
      asked >= DUCKS_FROM &&
      performance.now() >= this.stagedUntil
    ) {
      this.drawBack(DUCKED, DUCK_MS);
    }
    const id = howl.play();
    howl.volume(this.levelOf(category) * gain, id);
    if (options.pan) howl.stereo(options.pan, id);
    if (options.from) howl.seek(options.from, id);
    if (cueFiles(name).length > 1) {
      howl.rate(1 + (Math.random() - 0.5) * TAKE_RATE_SPREAD, id);
    }
    const clear = options.far ? this.muffle(howl, id, options.far) : null;
    const done = () => {
      clear?.();
      this.forget(id);
    };
    this.active.push({ name, howl, id, category, weight, gain, others, done });
    this.releaseOnce(howl, id, done);
  }

  /** Lets a cue die away at once: what it went with is over. */
  stop(name: SoundEffect): void {
    this.stopped.set(name, performance.now());
    this.safely(`stop sound ${name}`, () => {
      for (const s of this.active.filter((a) => a.name === name)) {
        this.letGo(s, STOP_FADE_MS);
      }
      if (cueStage(name) === 0) return;
      this.stagedUntil = this.duckedUntil = -Infinity;
      this.beds.comeBack();
    });
  }

  /** What a newcomer gets of its level among all those already playing. */
  private share(
    category: CueCategory,
    weight: number,
    others: boolean,
  ): number {
    if (category === "interface" || (weight === 2 && !others)) return 1;
    // The wars of others take nothing from what is the player's.
    const crowd = this.active.filter(
      (s) => s.category === category && (others || !s.others),
    ).length;
    const back = category === "effects" && performance.now() < this.duckedUntil;
    return (back ? this.ducked : 1) / Math.sqrt(1 + crowd / CROWD);
  }

  /** What is left of a small sound heard again and again. */
  private habit(name: SoundEffect): number {
    const now = performance.now();
    const was = this.habits.get(name);
    const n =
      was === undefined ? 0 : was.n * Math.exp((was.at - now) / 1000 / HABIT.s);
    this.habits.set(name, { n: n + 1, at: now });
    return 1 / Math.sqrt(1 + n / HABIT.times);
  }

  /** The field holds its breath for a great moment. */
  private drawBack(share: number, ms: number): void {
    this.duckedUntil = performance.now() + ms;
    this.ducked = share;
    this.beds.drawBack("effects", share, ms);
    const channel = this.levelOf("effects");
    for (const s of this.active) {
      if (s.category !== "effects" || (s.weight === 2 && !s.others)) continue;
      const from = channel * s.gain;
      s.gain *= share;
      // Howler never finishes a fade from a level to itself.
      if (from > 0) {
        s.howl.fade(from, channel * s.gain, DUCK_FADE_MS, s.id);
      }
    }
  }

  /**
   * Puts the distance between the player and a sound: a filter behind its
   * own node. Howler has no way in, and hands the node on to the next sound,
   * so what this returns puts everything back.
   */
  private muffle(howl: Howl, id: number, far: number): (() => void) | null {
    const ctx = Howler.ctx as AudioContext | undefined;
    const master = Howler.masterGain as GainNode | undefined;
    const node = (
      howl as unknown as {
        _soundById?(id: number): { _node?: AudioNode } | null;
      }
    )._soundById?.(id)?._node;
    if (!ctx || !master || !node?.connect) return null;
    const { near, far: end } = MUFFLED_HZ;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = near * (end / near) ** Math.min(1, far);
    node.disconnect();
    node.connect(filter).connect(master);
    return () => {
      node.disconnect();
      node.connect(master);
      filter.disconnect();
    };
  }

  /**
   * Before the first click a browser plays nothing, and Howler would keep
   * every cue asked for until then to play them all at once.
   */
  private isLocked(): boolean {
    return (
      (Howler.ctx as AudioContext | undefined)?.state === "suspended" &&
      navigator.userActivation?.hasBeenActive === false
    );
  }

  /** Fetches and decodes a cue that is about to be needed on time. */
  preload(name: SoundEffect): void {
    if (!this.isAudible(categoryOf(name))) return;
    for (const file of cueFiles(name)) {
      this.safely(`preload ${name}`, () => this.load(file));
    }
  }

  private nextTake(name: SoundEffect): string {
    const files = cueFiles(name);
    const turn = this.turns.get(name) ?? Math.floor(Math.random() * 8);
    this.turns.set(name, turn + 1);
    return files[turn % files.length];
  }

  /**
   * Frees a voice on a full channel: the lightest one goes, the oldest first.
   * False when the newcomer is the lightest itself.
   */
  private makeRoom(category: CueCategory, weight: number): boolean {
    const inCategory = this.active.filter((s) => s.category === category);
    if (inCategory.length < BUDGET[category]) return true;
    if (DROP_NEWEST.has(category)) return false;
    const weightOf = (s: ActiveSound) => (s.others ? OTHERS_WEIGHT : s.weight);
    let least = inCategory[0];
    for (const s of inCategory) if (weightOf(s) < weightOf(least)) least = s;
    if (weightOf(least) > weight) return false;
    this.letGo(least, EVICT_FADE_MS);
    return true;
  }

  /** The same among what happens between others. A newcomer no heavier than
   *  what is there already is not worth a cut. */
  private makeRoomForOthers(weight: number): boolean {
    const murmurs = this.active.filter((s) => s.others);
    if (murmurs.length < OTHERS_VOICES) return true;
    let least = murmurs[0];
    for (const s of murmurs) if (s.weight < least.weight) least = s;
    if (least.weight >= weight) return false;
    this.letGo(least, EVICT_FADE_MS);
    return true;
  }

  private letGo(sound: ActiveSound, ms: number): void {
    const { howl, id } = sound;
    // Fade from the current level rather than reading it back: Howler's
    // single-argument volume() is a getter only when the value happens to
    // match a sound id, so volume(id) is ambiguous by design.
    const from = this.levelOf(sound.category) * sound.gain;
    if (from === 0) {
      // fade(0, 0, ...) never completes in Howler -- its done check needs
      // from !== to -- so the stop scheduled on "fade" would never run,
      // leaving the cue playing outside its budget with Howler's interval
      // and the listener leaked. A silent channel has nothing to fade.
      howl.stop(id);
    } else {
      howl.fade(from, 0, ms, id);
      howl.once("fade", () => howl.stop(id), id);
    }
    this.forget(id);
  }

  /**
   * Plays a channel's representative cue for the settings tab's test buttons.
   * Resolves when it finishes, so the button's disabled state is the pending
   * promise. Resolves immediately when nothing would be heard.
   */
  previewCue(category: CueCategory): Promise<void> {
    if (category === "ambience") {
      // Ambience is a loop with no natural end; the tab previews it through
      // the normal ambience path instead.
      return Promise.resolve();
    }
    const name = PREVIEW_CUE[category];
    if (!this.isAudible(category)) return Promise.resolve();
    return new Promise((resolve) => {
      const howl = this.load(this.nextTake(name));
      if (howl === null) {
        resolve();
        return;
      }
      const id = howl.play();
      howl.volume(this.volumeFor(category), id);
      const done = () => {
        this.forget(id);
        resolve();
      };
      this.active.push({
        name,
        howl,
        id,
        category,
        weight: 1,
        gain: 1,
        others: false,
        done,
      });
      this.releaseOnce(howl, id, done);
    });
  }

  /**
   * Runs `done` on whichever of "end"/"stop" reaches this playback id first.
   *
   * Both have to be watched: a cue that runs out fires only "end", while one
   * stopped early (budget eviction, dispose) fires only "stop". Howler's
   * once() drops only the listener for the event that actually fired, so the
   * unfired sibling would otherwise sit on the Howl forever -- and these Howls
   * are cached per cue on a mixer that lives as long as the page, so a cue
   * like "click" would grow its listener list for the whole session. Clearing
   * the sibling here keeps exactly one registration per play.
   */
  private releaseOnce(howl: Howl, id: number, done: () => void): void {
    const release = () => {
      howl.off("end", release, id);
      howl.off("stop", release, id);
      howl.off("playerror", release, id);
      done();
    };
    howl.once("end", release, id);
    howl.once("stop", release, id);
    // A cue that never starts fires neither "end" nor "stop", so without this
    // its entry sits in `active` for the rest of the session and the channel
    // is permanently a voice poorer. Howler emits playerror with the sound's
    // own id, so it matches an id-bound listener like the other two.
    howl.once("playerror", release, id);
  }

  private load(file: string): Howl | null {
    const cached = this.cache.get(file);
    if (cached) {
      // Last in the map is last to be let go.
      this.cache.delete(file);
      this.cache.set(file, cached);
      return cached;
    }
    try {
      // Silent until play() sets the channel level on the id it is starting.
      // Howler defaults to 1, and on a cue's FIRST play that is audible, not
      // merely untidy: both play() and the volume write queue behind the
      // load, and Howler runs the queued volume from inside a setTimeout
      // after the sound has already started. So the attack of every cue's
      // first play went out at full channel scale regardless of where the
      // player had the slider. Starting from zero turns that into a couple of
      // silent milliseconds instead, which is the better way to be wrong.
      const howl = new Howl({ src: [file], volume: 0 });
      this.cache.set(file, howl);
      // Bound without an id on purpose. Howler emits loaderror with a null id
      // for everything except a media-element error -- no codec, a failed
      // fetch, a failed decode -- and _emit only dispatches to an id-bound
      // listener when the ids match, so an id-bound one would be dead code
      // for exactly the cases that matter.
      howl.once("loaderror", () => this.discard(file, howl));
      howl.once("load", () => this.weigh(howl));
      return howl;
    } catch (err) {
      console.warn(`AudioMixer: failed to load sound ${file}`, err);
      return null;
    }
  }

  /** Counts a decoded file, and lets the oldest go when there are too many. */
  private weigh(howl: Howl): void {
    const rate = (Howler.ctx as AudioContext | undefined)?.sampleRate ?? 44100;
    // Howler doesn't say how many channels a file has: count two.
    this.weights.set(howl, howl.duration() * rate * 2 * BYTES_PER_SAMPLE);
    let total = 0;
    for (const w of this.weights.values()) total += w;
    for (const [file, old] of this.cache) {
      if (total <= DECODED_BUDGET) return;
      const weight = this.weights.get(old);
      if (weight === undefined || old === howl) continue;
      if (this.active.some((s) => s.howl === old)) continue;
      total -= weight;
      this.weights.delete(old);
      this.cache.delete(file);
      this.safely(`let go of ${file}`, () => old.unload());
    }
  }

  private forget(id: number): void {
    this.active = this.active.filter((s) => s.id !== id);
  }

  /**
   * Writes off a cue whose file would not load.
   *
   * Every entry for the Howl goes at once, because loaderror arrives with no
   * id to match a single playback against, and because none of them can ever
   * fire end or stop to release themselves.
   *
   * It leaves the cache too. Cached, the next play() of this cue would hand
   * back the same dead Howl -- play() on something unloaded queues and
   * returns an id, so it would push another entry nothing can release, and
   * the channel would bleed a voice per attempt until it fell silent.
   *
   * Dropping it means the next play builds a fresh Howl and tries the fetch
   * again. That is deliberate: a blip on the CDN should not silence a cue for
   * the rest of the session, and these files are small. The cost is that a
   * genuinely missing file is re-fetched once per play instead of once, which
   * is wasted work but bounded by how often the cue fires and self-cleaning
   * each time.
   */
  private discard(file: string, howl: Howl): void {
    const stranded = this.active.filter((sound) => sound.howl === howl);
    this.active = this.active.filter((sound) => sound.howl !== howl);
    if (this.cache.get(file) === howl) this.cache.delete(file);
    this.weights.delete(howl);
    // Settle whatever was waiting on a cue that is now never going to play.
    // Nothing in Howler will do it: a play() queued behind a failed load
    // leaves its Sound with _paused still true, and unload() only stops
    // sounds that are NOT paused -- so it emits no "stop", "end" never comes,
    // and "playerror" needs a play that actually ran. All three of
    // releaseOnce's listeners stay silent for good.
    //
    // Each entry carries its own completion callback, so this does not need
    // to know what any of them are for: previewCue's promise resolves here,
    // and play()'s callback is a no-op because the bookkeeping above has
    // already happened. Before the unload below, so no resolver can be caught
    // by anything that does.
    for (const sound of stranded) {
      this.safely(`settle discarded cue ${file}`, () => sound.done());
    }
    // Bookkeeping first, then unload. A Howl adds itself to Howler._howls on
    // construction and is only ever spliced back out by unload(), so without
    // this the discarded one would sit in that global registry for the life
    // of the page -- unreachable, since it has just left the cache that
    // dispose() walks, and adding work to every Howler.volume() call, which
    // iterates the registry. Retrying the fetch means one more per failed
    // attempt rather than one per cue, so it compounds.
    //
    // Safe to call from inside the loaderror handler: it emits no loaderror
    // of its own, and the listener that brought us here was registered with
    // once() and is already gone, so it cannot re-enter. Any "stop" it does
    // emit dispatches on a timeout and lands after this returns, finding
    // nothing left to forget.
    this.safely(`unload sound ${file}`, () => howl.unload());
  }

  private safely(action: string, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      console.warn(`AudioMixer: failed to ${action}`, err);
    }
  }
}

let instance: AudioMixer | null = null;

/** Created once, from Main.ts, before anything asks to play. */
export function initAudioMixer(userSettings: UserSettings): AudioMixer {
  instance?.dispose();
  // Before the mixer reads a single volume. This is the one place both entry
  // points -- Main.ts on the home page and ClientGameRunner for a game URL
  // opened directly -- go through, so putting the one-time reset here is what
  // makes it run exactly once per page and always ahead of the constructor
  // that caches the values it clears.
  userSettings.resetAudioOnce();
  instance = new AudioMixer(userSettings);
  setCuePlayer(instance);
  setBedPlayer(instance.beds);
  setAudioControls(instance);
  return instance;
}

/** Null until initAudioMixer runs — component tests mount without it. */
export function audioMixer(): AudioMixer | null {
  return instance;
}

/** Test seam: drops the singleton so each case starts clean. */
export function resetAudioMixerForTest(): void {
  instance?.dispose();
  instance = null;
  setCuePlayer(null);
  setBedPlayer(null);
  setAudioControls(null);
}

export type { CueCategory };
