import { assetUrl } from "@sovnation/shared/AssetUrls";
import { EventBus } from "@sovnation/shared/EventBus";
import { Howl } from "howler";
import { FilmPlaysEvent } from "../story/StoryEvents";
import { AudioMixer, streamsMusic, TASTE_MS } from "./AudioMixer";
import { Countdown } from "./Countdown";
import {
  answersHand,
  GAME_CUES,
  GAME_TRACKS,
  GameStillEvent,
  MusicMood,
  PlaySoundEffectEvent,
  SetMusicMoodEvent,
  SoundEffect,
} from "./Sounds";

/**
 * The breath between two pieces. An hour of music without a stop is a wall:
 * in between, the map itself is heard.
 */
const REST_MS: Record<MusicMood, number> = { calm: 40_000, war: 12_000 };

/** A piece that no longer fits the moment leaves this slowly. */
const MOOD_FADE_MS = 5_000;
const MOOD_REST_MS = 1_500;

/** The end of the game has its own music: the piece makes way for it, and the
 *  next one waits until it is over and the player has had time to read. */
const ENDINGS: ReadonlySet<SoundEffect> = new Set<SoundEffect>([
  "state/victory",
  "state/defeat",
]);
const END_FADE_MS = 500;
const END_REST_MS = 25_000;

/**
 * The audio a running game owns: its music. Cue playback, the beds, channel
 * volumes and the concurrency budgets all live in AudioMixer, which outlives
 * any one game.
 *
 * Two playlists, one for peace and one for war. A game starts on a random
 * piece of its mood and plays the others in turn, so short games do not
 * always hear the same one.
 *
 * It stops with the game: a pause holds the piece, or the silence between two,
 * where it is, and both go on from there.
 */
export class SoundManager {
  private backgroundMusic: Howl | null = null;
  /** The game wants music playing, whether or not it is audible right now. */
  private wantsMusic = false;
  /** play() has been called, so it must not be called a second time. */
  private musicStarted = false;
  private playID = -1;
  private mood: MusicMood = "calm";
  /** Where each playlist is. */
  private readonly track: Record<MusicMood, number> = {
    calm: Math.floor(Math.random() * GAME_TRACKS.calm.length),
    war: Math.floor(Math.random() * GAME_TRACKS.war.length),
  };
  /** Mood of the piece in backgroundMusic. */
  private playing: MusicMood = "calm";
  /** The rest between two pieces, or a fade towards another mood. */
  private readonly rest = new Countdown();
  /** Since when the game stands still; null while it goes on. */
  private stillSince: number | null = null;
  /** The music is heard all the same: its volume is being set. */
  private readonly tasting = new Countdown();
  /** A pause was asked for, and what the last ticks bring stays unheard. */
  private deaf = false;
  /** No piece starts before this, whatever happens. */
  private quietUntil = -Infinity;
  private onPlaySoundEffect: (e: PlaySoundEffectEvent) => void;
  private onMood: (e: SetMusicMoodEvent) => void;
  private onFilm = (e: FilmPlaysEvent): void => this.mixer.yieldToFilm(e.plays);
  private onStill = ({ still, settled }: GameStillEvent): void => {
    this.hold(still);
    this.deaf = still;
    // From the tick that stops the game on, those that still come were asked
    // for: the test panel lets a paused game live a moment.
    if (still && settled) queueMicrotask(() => (this.deaf = false));
  };
  private stopFollowingVolume: () => void;
  private stopTasting: () => void;

  constructor(
    private readonly eventBus: EventBus,
    private readonly mixer: AudioMixer,
  ) {
    this.buildBackgroundMusic();

    this.onPlaySoundEffect = (e) => {
      if (this.deaf && !answersHand(e.effect)) return;
      if (ENDINGS.has(e.effect)) this.makeWay();
      this.mixer.play(e.effect, e.options);
    };
    this.onMood = (e) => this.setMood(e.mood);
    eventBus.on(PlaySoundEffectEvent, this.onPlaySoundEffect);
    eventBus.on(SetMusicMoodEvent, this.onMood);
    eventBus.on(FilmPlaysEvent, this.onFilm);
    eventBus.on(GameStillEvent, this.onStill);
    this.stopFollowingVolume = this.mixer.onChange((category) => {
      if (category === "music") this.startMusicIfAudible();
    });
    this.stopTasting = this.mixer.onTaste(() => this.taste());
  }

  /**
   * Builds the Howl for the current piece. Only one is built at a time: on
   * the Web Audio path a loaded one is held as some 45 MB of PCM. The menu
   * theme (MenuMusic.ts) covers the home page.
   */
  private buildBackgroundMusic(): void {
    this.safely("initialize background music", () => {
      const list = GAME_TRACKS[this.mood];
      this.playing = this.mood;
      const music = new Howl({
        src: [assetUrl(list[this.track[this.mood] % list.length])],
        volume: 0,
        // Stream it. Howler's default Web Audio path XHRs the whole file and
        // decodes it to PCM before the first note, so play() would queue
        // behind seconds of silence on a slow connection. Cues and beds stay
        // on Web Audio.
        //
        // A browser with locked media-element volume is the exception: the
        // streamed track cannot be turned down or muted there at all, and Web
        // Audio is the only path with a working gain.
        html5: streamsMusic(),
        // Never, on any platform. This runs in the constructor, before anyone
        // knows whether the player has music on, and Howler's default would
        // start fetching right here. startMusicIfAudible does the one fetch,
        // once the channel is audible. It also means a rebuild after a failed
        // load cannot retry on a loop.
        preload: false,
      });
      this.backgroundMusic = music;
      // Bound without an id, like AudioMixer's: Howler emits loaderror with a
      // null id for everything but a media-element error, and an id-bound
      // listener would be dead code for the cases that matter.
      music.once("loaderror", () => this.replaceMusic(music));
      music.once("end", () => this.nextPiece(music, REST_MS[this.mood]));
      // Nothing is playing after a rejected play(), so let a later change try
      // again rather than latching the track off for the rest of the game.
      music.on("playerror", () => {
        this.musicStarted = false;
      });
      this.mixer.register(music, "music");
    });
  }

  /**
   * Swaps in a fresh Howl.
   *
   * A finished piece is unloaded rather than kept for the next time round,
   * so the Web Audio path holds one decoded piece, not the whole playlist.
   *
   * One that failed to load cannot simply be retried: the play() that was
   * queued behind the failed load is still sitting in Howler's queue, so a
   * later successful load would drain that one as well as the one the retry
   * asks for, and the piece would play over itself. Replacing it drops the
   * queue with it. The retry itself waits for the player's own next volume
   * change: a file that keeps failing would otherwise be asked for in a loop.
   */
  private replaceMusic(old: Howl): void {
    if (this.backgroundMusic !== old) return;
    this.mixer.unregister(old);
    this.safely("unload background music", () => old.unload());
    this.backgroundMusic = null;
    this.musicStarted = false;
    this.buildBackgroundMusic();
  }

  private nextPiece(old: Howl, restMs: number): void {
    if (this.backgroundMusic !== old) return;
    this.track[this.playing] =
      (this.track[this.playing] + 1) % GAME_TRACKS[this.playing].length;
    this.replaceMusic(old);
    this.waitThenStart(restMs);
  }

  private waitThenStart(ms: number): void {
    this.rest.start(ms, () => {
      // The mood may have turned during the rest.
      if (this.playing !== this.mood && this.backgroundMusic !== null) {
        this.replaceMusic(this.backgroundMusic);
      }
      this.startMusicIfAudible();
    });
  }

  /** The game stands still, or goes on, and the music with it. */
  private hold(still: boolean): void {
    this.mixer.holdGame(still);
    if (still === (this.stillSince !== null)) return;
    const now = performance.now();
    const since = this.stillSince ?? now;
    this.stillSince = still ? now : null;
    const music = this.musicStarted ? this.backgroundMusic : null;
    if (still) {
      this.rest.hold();
      if (music !== null) this.mixer.rest(music);
      return;
    }
    this.tasting.cancel();
    if (this.quietUntil > since) this.quietUntil += now - since;
    this.rest.release();
    if (music === null) return this.startMusicIfAudible();
    // Only there to be tasted: the music of the end isn't over.
    const quiet = this.rest.runs ? 0 : this.quietUntil - now;
    if (quiet > 0) this.leave(music, END_FADE_MS, quiet);
    else this.mixer.goOnWith(music, this.playID);
  }

  /** Its volume is being set, and has to be heard: a pause gives way for a
   *  moment, and the silence between two pieces for good. */
  private taste(): void {
    if (!this.wantsMusic || !this.mixer.isAudible("music")) return;
    const still = this.stillSince !== null;
    if (!still && performance.now() < this.quietUntil) return;
    if (this.rest.runs && (still || !this.musicStarted)) {
      this.rest.cancel();
      const gone = this.musicStarted || this.playing !== this.mood;
      if (gone && this.backgroundMusic) this.replaceMusic(this.backgroundMusic);
    }
    const already = this.tasting.runs;
    if (still) {
      this.tasting.start(TASTE_MS, () => {
        if (!this.musicStarted || this.backgroundMusic === null) return;
        this.mixer.rest(this.backgroundMusic);
      });
    }
    if (!this.musicStarted) this.startMusicIfAudible();
    else if (still && !already && this.backgroundMusic !== null) {
      this.mixer.goOnWith(this.backgroundMusic, this.playID);
    }
  }

  /** War comes, or goes: the piece leaves slowly and one that fits follows. */
  private setMood(mood: MusicMood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    const old = this.backgroundMusic;
    if (old === null || this.playing === mood) return;
    // Resting already: what follows will fit. War doesn't wait its turn.
    if (this.rest.runs) {
      if (mood === "war") {
        const quiet = this.quietUntil - performance.now();
        this.waitThenStart(Math.max(MOOD_REST_MS, quiet));
      }
      return;
    }
    if (!this.musicStarted) {
      this.replaceMusic(old);
      return;
    }
    this.leave(old, MOOD_FADE_MS, MOOD_REST_MS);
  }

  /** The game is won, or lost: silence, but for its own music. */
  private makeWay(): void {
    this.quietUntil = performance.now() + END_REST_MS;
    const old = this.backgroundMusic;
    if (old === null || !this.wantsMusic) return;
    if (this.musicStarted) this.leave(old, END_FADE_MS, END_REST_MS);
    else this.waitThenStart(END_REST_MS);
  }

  /** The piece fades away, and after a rest another one follows. */
  private leave(old: Howl, fadeMs: number, restMs: number): void {
    this.mixer.unregister(old);
    // Its level now: it may be leaving already.
    const from = Number(old.volume());
    // Howler never finishes a fade from a level to itself: time it instead.
    if (from > 0) this.safely("fade music", () => old.fade(from, 0, fadeMs));
    this.rest.start(fadeMs, () => this.nextPiece(old, restMs));
  }

  dispose(): void {
    this.rest.cancel();
    this.eventBus.off(PlaySoundEffectEvent, this.onPlaySoundEffect);
    this.eventBus.off(SetMusicMoodEvent, this.onMood);
    this.eventBus.off(FilmPlaysEvent, this.onFilm);
    this.eventBus.off(GameStillEvent, this.onStill);
    this.mixer.leaveGame();
    this.mixer.yieldToFilm(false);
    this.stopFollowingVolume();
    this.stopTasting();
    this.tasting.cancel();
    if (this.backgroundMusic !== null) {
      const music = this.backgroundMusic;
      this.mixer.unregister(music);
      this.safely("stop background music", () => music.stop());
      this.safely("unload background music", () => music.unload());
      this.backgroundMusic = null;
    }
  }

  private safely(action: string, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      console.warn(`SoundManager: failed to ${action}`, err);
    }
  }

  public playBackgroundMusic(): void {
    this.wantsMusic = true;
    this.startMusicIfAudible();
    GAME_CUES.forEach((name) => this.mixer.preload(name));
  }

  /**
   * Starts the track, loading it first if it is not loaded yet.
   *
   * Gated on the channel being audible because on the Web Audio path used for
   * locked media volume, loading means holding the whole track decoded, and a
   * player who turned the music off would otherwise pay the download and the
   * decode for something they never hear. Called again whenever the music
   * channel changes, so turning the slider up mid-game still starts it.
   *
   * isAudible, not volumeFor: the question is whether the player has the
   * channel on at all, not whether it happens to be ducked this instant.
   * Starting a track because the window regained focus would be wrong.
   */
  private startMusicIfAudible(): void {
    const music = this.backgroundMusic;
    if (music === null || !this.wantsMusic || this.musicStarted) return;
    // Whatever is asked for while the game stands still waits for it.
    if (this.stillSince !== null && !this.tasting.runs) return;
    if (this.rest.runs || !this.mixer.isAudible("music")) return;
    // Latched before play(), not after, and in preference to playing(): this
    // runs on every tick of a slider drag, and a Howl still loading reports
    // playing() === false while play() queues another sound each time. Those
    // all start when the load lands, so the track would play over itself
    // once per tick of the drag that started it.
    this.musicStarted = true;
    try {
      // Howler's play() queues behind a load but does not start one, so an
      // unloaded Howl would sit there silently forever without this.
      if (music.state() === "unloaded") music.load();
      this.playID = music.play();
    } catch (err) {
      // Not safely(), which would leave the latch set on a throw: nothing
      // started, so a later change should be free to try again.
      this.musicStarted = false;
      console.warn("SoundManager: failed to play background music", err);
    }
  }

  public stopBackgroundMusic(): void {
    // Both cleared so a later volume change does not read a stale intent and
    // start the track again through startMusicIfAudible, while a later
    // playBackgroundMusic() still can.
    this.wantsMusic = false;
    this.musicStarted = false;
    this.rest.cancel();
    this.safely("stop background music", () => this.backgroundMusic?.stop());
  }

  /** Kept for callers that still reach for it; the mixer owns cue playback. */
  public playSoundEffect(name: SoundEffect): void {
    this.mixer.play(name);
  }
}
