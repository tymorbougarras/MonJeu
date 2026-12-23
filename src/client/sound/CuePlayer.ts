import type { AudioCategory } from "../UserSettings";
import type { BedName, CueCategory, CueOptions, SoundEffect } from "./Sounds";

/**
 * A way to make a sound without importing the mixer, and through it howler.
 *
 * UI components are mounted in tests that have no audio stack and no reason
 * to pay for one; pulling howler into their import graph costs real time in
 * jsdom and can leave an AudioContext behind. AudioMixer registers itself
 * here at init, and until it does all of this is a no-op.
 */
export interface CuePlayer {
  play(name: SoundEffect, options?: CueOptions): void;
  preload(name: SoundEffect): void;
  stop(name: SoundEffect): void;
}

let player: CuePlayer | null = null;

export function setCuePlayer(next: CuePlayer | null): void {
  player = next;
}

let asked = 0;

/** The mixer says it was asked for a cue, by whatever way. */
export function cueAsked(): void {
  asked++;
}

/** Cues asked for so far: whether a click has already made its own sound
 *  (sound/DeskSounds.ts). */
export function cuesAsked(): number {
  return asked;
}

export function playCue(name: SoundEffect, options?: CueOptions): void {
  player?.play(name, options);
}

/** Has a cue ready for a moment that is coming (a bomb in the air). */
export function preloadCue(name: SoundEffect): void {
  player?.preload(name);
}

/** Lets a cue die away at once: what it went with is over. */
export function stopCue(name: SoundEffect): void {
  player?.stop(name);
}

/** The sounds that last (sound/Beds.ts). */
export interface BedPlayer {
  set(name: BedName, level: number, pan?: number): void;
}

let beds: BedPlayer | null = null;

export function setBedPlayer(next: BedPlayer | null): void {
  beds = next;
}

/** Brings a bed to `level` (0–1, under its channel's). 0 lets it die away. */
export function setBed(name: BedName, level: number, pan = 0): void {
  beds?.set(name, level, pan);
}

let solo: BedName | null = null;

/** The one bed the solo test panel listens to, which a paused game doesn't
 *  silence; null when it doesn't. */
export function setSoloBed(name: BedName | null): void {
  solo = name;
}

export function soloBed(): BedName | null {
  return solo;
}

/**
 * The slice of the mixer the settings tab needs: preview a channel's cue, and
 * ask whether that channel would be heard at all, or let what lasts on it be
 * heard while it is set. Registered here for the same
 * reason as the cue player — the Audio tab must not drag howler into the
 * import graph of every test that mounts a settings modal.
 */
export interface AudioControls {
  previewCue(category: CueCategory): Promise<void>;
  isAudible(category: AudioCategory): boolean;
  /** Its slider moves: a paused game lets it be heard for a moment. */
  taste(category: "master" | "music" | "ambience"): void;
}

/** A Web Audio place to plug into, and how loud its channel is now. */
export interface SynthBus {
  ctx: AudioContext;
  out: AudioNode;
  gain: number;
}

let controls: AudioControls | null = null;

export function setAudioControls(next: AudioControls | null): void {
  controls = next;
}

/** Null until AudioMixer registers itself; the tab hides its test buttons. */
export function audioControls(): AudioControls | null {
  return controls;
}
