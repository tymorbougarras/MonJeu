/**
 * Picks the map's quality from how fluid the game is: a step down when frames
 * come too slowly for a few seconds, a careful step back up when there has
 * long been no trouble. Levels go from 0, the best, to `lowest`.
 *
 * A browser doesn't say what slows a game down, so each step is a trial. When
 * a step down brings nothing, the drawing wasn't the trouble (a busy
 * processor, a browser held at 30 frames to save the battery) and the better
 * picture comes back. When a step up brings the trouble back, the next one
 * waits longer.
 */

/** Frames are counted over windows of this length. */
const WINDOW_MS = 3000;
/** Left out of the count: the game's start, and each change of level. */
const START_MS = 8000;
const SETTLE_MS = 1500;
/** Under this many frames per second the game isn't fluid. */
const SLOW_FPS = 40;
/** Under this one there is no time to go step by step. */
const VERY_SLOW_FPS = 18;
/** A step down that brings less than this wasn't worth it. */
const WORTH_IT = 1.1;
/** From this many on the PC keeps up, a 50 Hz screen included. */
const FULL_FPS = 48;
/** How long the PC must keep up before a step up, and after a useless one down. */
const FIRST_WAIT_MS = 60_000;
const LONGEST_WAIT_MS = 16 * 60_000;
/** No frame for this long: the tab was hidden, or the PC asleep. */
const AWAY_MS = 1000;

export class AutoQuality {
  private windowStart: number;
  private lastFrame: number;
  private frames = 0;
  private slowWindows = 0;
  private fullSince: number | null = null;
  /** The last change, until a window has judged it. */
  private trial: { from: number; fps: number } | null = null;
  private climbWait = FIRST_WAIT_MS;
  private dropWait = FIRST_WAIT_MS;
  private noDropBefore = -Infinity;

  constructor(
    private current: number,
    private readonly lowest: number,
    nowMs: number,
  ) {
    this.windowStart = nowMs + START_MS;
    this.lastFrame = nowMs;
  }

  get level(): number {
    return this.current;
  }

  /** Whether a slow game can still be made lighter from here. */
  canDrop(nowMs: number): boolean {
    return this.current < this.lowest && nowMs >= this.noDropBefore;
  }

  /** To call at each frame drawn. True when the level has just changed. */
  frame(nowMs: number): boolean {
    const away = nowMs - this.lastFrame > AWAY_MS;
    this.lastFrame = nowMs;
    if (away) {
      this.startWindow(nowMs + SETTLE_MS);
      return false;
    }
    if (nowMs < this.windowStart) return false;
    this.frames++;
    const elapsed = nowMs - this.windowStart;
    if (elapsed < WINDOW_MS) return false;
    const fps = (this.frames * 1000) / elapsed;
    this.startWindow(nowMs);
    return this.judge(fps, nowMs);
  }

  private startWindow(at: number): void {
    this.windowStart = at;
    this.frames = 0;
  }

  private judge(fps: number, nowMs: number): boolean {
    const slow = fps < SLOW_FPS;
    const { trial } = this;
    this.trial = null;
    if (trial !== null && slow) {
      if (trial.from > this.current) {
        // The step up was one too many.
        this.climbWait = Math.min(this.climbWait * 4, LONGEST_WAIT_MS);
        return this.goTo(trial.from, nowMs);
      }
      if (fps < trial.fps * WORTH_IT) {
        this.noDropBefore = nowMs + this.dropWait;
        this.dropWait = Math.min(this.dropWait * 4, LONGEST_WAIT_MS);
        return this.goTo(trial.from, nowMs);
      }
    }

    if (slow) {
      this.fullSince = null;
      this.slowWindows++;
      const sure = this.slowWindows >= 2 || fps < VERY_SLOW_FPS;
      if (!sure || this.current >= this.lowest || nowMs < this.noDropBefore) {
        return false;
      }
      this.trial = { from: this.current, fps };
      return this.goTo(
        fps < VERY_SLOW_FPS ? this.lowest : this.current + 1,
        nowMs,
      );
    }

    this.slowWindows = 0;
    if (fps < FULL_FPS) {
      this.fullSince = null;
      return false;
    }
    this.fullSince ??= nowMs;
    if (this.current === 0 || nowMs - this.fullSince < this.climbWait) {
      return false;
    }
    this.trial = { from: this.current, fps };
    return this.goTo(this.current - 1, nowMs);
  }

  private goTo(level: number, nowMs: number): boolean {
    this.current = level;
    this.slowWindows = 0;
    this.fullSince = null;
    this.startWindow(nowMs + SETTLE_MS);
    return true;
  }
}
