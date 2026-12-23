/**
 * What the stats at the top of the screen say (hud/layers/StatsCounter.ts):
 * the frames of the map really drawn, not those of the browser, and what this
 * PC could do.
 */

import { pacedFps } from "./FramePacer";
import type { MapQuality } from "./MapQuality";

/** How far back the counter looks, then the slowest frames, then the rest. */
const NOW_MS = 1000;
const LOW_MS = 10_000;
const WORK_MS = 3000;
/** No frame for this long: the tab was hidden, or the PC asleep. */
const AWAY_MS = 1000;
/** The game's own pace. */
const TICK_MS = 100;
/** No tick for this long: the game is paused. */
const PAUSED_MS = 1500;
/** Within this much of all the frames allowed, the PC isn't at its limit. */
const HELD_BACK = 0.93;
/** The rates screens have; a measured one is one of them, give or take. */
const SCREENS = [48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240, 360];
/** Taken for the screen's until it is known. */
const USUAL_FPS = 60;

export interface StatsReading {
  readonly fps: number;
  /** In the slowest twentieth of the last ten seconds. */
  readonly lowFps: number;
  /** Never more than this many can be seen; null when the PC is too slow to
   *  have shown the screen's own rate. */
  readonly screenFps: number | null;
  /** How many this PC could draw. */
  readonly possible: { readonly fps: number; readonly atLeast: boolean };
  /** Against the game's normal speed; 0 when it is paused. */
  readonly speed: number;
  readonly quality: MapQuality;
}

/** Where the figures the game itself doesn't count come from. */
export interface StatsSource {
  quality(): MapQuality;
  unlocked(): boolean;
  /** The graphics card's time for a frame, when the browser tells. */
  gpuMs(): number | null;
}

/** Something that happened, and what it lasted or took. */
interface Event {
  readonly at: number;
  readonly ms: number;
}

/** Counted only while someone looks. One game at a time is on screen. */
export class GameStats {
  private source: StatsSource | null = null;
  private watching = false;
  private screenFps: number | null = null;
  private lastRaf: number | null = null;
  private lastDrawn: number | null = null;
  /** Between two animation frames, and between two frames drawn. */
  private rafs: Event[] = [];
  private gaps: Event[] = [];
  /** The processor's time for a frame, and for the rest of the game. */
  private draws: Event[] = [];
  private others: Event[] = [];
  private ticks: number[] = [];

  get on(): boolean {
    return this.watching && this.source !== null;
  }

  /** A game starts, or ends (null). */
  play(source: StatsSource | null): void {
    this.source = source;
    this.clear();
  }

  watch(on: boolean): void {
    if (on === this.watching) return;
    this.watching = on;
    this.clear();
  }

  /** At each animation frame, whether the map is drawn on it or not. */
  screen(nowMs: number): void {
    if (!this.on) return;
    if (this.lastRaf !== null && nowMs - this.lastRaf > AWAY_MS) this.clear();
    if (this.lastRaf !== null) {
      add(this.rafs, { at: nowMs, ms: nowMs - this.lastRaf }, NOW_MS);
    }
    this.lastRaf = nowMs;
  }

  /** The map was drawn on this animation frame, in `ms`. */
  drawn(nowMs: number, ms: number): void {
    if (!this.on) return;
    if (this.lastDrawn !== null) {
      add(this.gaps, { at: nowMs, ms: nowMs - this.lastDrawn }, LOW_MS);
    }
    this.lastDrawn = nowMs;
    add(this.draws, { at: nowMs, ms }, WORK_MS);
  }

  /** Other work of the game on the page: each tick's. */
  worked(nowMs: number, ms: number): void {
    if (this.on) add(this.others, { at: nowMs, ms }, WORK_MS);
  }

  tick(nowMs: number): void {
    if (!this.on) return;
    this.ticks.push(nowMs);
    while (this.ticks[0] < nowMs - WORK_MS) this.ticks.shift();
  }

  /** Null until there is enough to tell. */
  read(nowMs: number): StatsReading | null {
    const { source } = this;
    const recent = this.gaps.filter(({ at }) => at > nowMs - NOW_MS);
    if (!this.on || source === null || recent.length < 3) return null;
    const fps = 1000 / mean(recent);
    // A slow PC misses frames: the fastest rate ever seen is the screen's.
    const screenFps = screenRate(this.rafs);
    if (screenFps > (this.screenFps ?? 0)) this.screenFps = screenFps;
    return {
      fps: Math.round(fps),
      lowFps: Math.min(Math.round(fps), Math.round(1000 / slow(this.gaps))),
      screenFps: this.screenFps,
      possible: this.possible(
        fps,
        pacedFps(this.screenFps ?? USUAL_FPS, source.unlocked()),
        source.gpuMs(),
      ),
      speed: this.speed(nowMs),
      quality: source.quality(),
    };
  }

  private possible(
    fps: number,
    allowed: number,
    gpuMs: number | null,
  ): StatsReading["possible"] {
    // It doesn't even draw what it is allowed to: that is all it has.
    if (fps < allowed * HELD_BACK) {
      return { fps: Math.round(fps), atLeast: false };
    }
    if (gpuMs === null) return { fps: Math.round(fps), atLeast: true };
    let others = 0;
    for (const { ms } of this.others) others += ms;
    const free = Math.max(0, 1 - others / WORK_MS);
    const page = (free * 1000) / Math.max(0.1, mean(this.draws));
    const could = Math.max(fps, Math.min(page, 1000 / Math.max(0.1, gpuMs)));
    return { fps: Math.round(could / 10) * 10, atLeast: false };
  }

  private speed(nowMs: number): number {
    const { ticks } = this;
    const last = ticks[ticks.length - 1];
    if (ticks.length < 2 || nowMs - last > PAUSED_MS) return 0;
    return ((ticks.length - 1) * TICK_MS) / (last - ticks[0]);
  }

  private clear(): void {
    this.lastRaf = null;
    this.lastDrawn = null;
    this.rafs = [];
    this.gaps = [];
    this.draws = [];
    this.others = [];
    this.ticks = [];
  }
}

/** The game on screen's. */
export const gameStats = new GameStats();

function add(list: Event[], event: Event, keepMs: number): void {
  list.push(event);
  while (list[0].at < event.at - keepMs) list.shift();
}

function mean(list: readonly Event[]): number {
  let sum = 0;
  for (const { ms } of list) sum += ms;
  return sum / list.length;
}

/** What a frame takes in the slowest twentieth of that time. */
function slow(list: readonly Event[]): number {
  const sorted = list.map(({ ms }) => ms).sort((a, b) => b - a);
  let left = mean(list) * list.length * 0.05;
  for (const ms of sorted) {
    left -= ms;
    if (left <= 0) return ms;
  }
  return sorted[0];
}

/** The rate of a screen these frames were shown on, or 0. */
function screenRate(rafs: readonly Event[]): number {
  if (rafs.length === 0) return 0;
  const sorted = rafs.map(({ ms }) => ms).sort((a, b) => a - b);
  const fps = 1000 / sorted[Math.floor(sorted.length / 2)];
  return SCREENS.find((rate) => Math.abs(rate - fps) < rate * 0.04) ?? 0;
}
