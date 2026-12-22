/** What a tick and a frame last until measured, in milliseconds. */
const TICK_MS = 100;
const FRAME_MS = 1000 / 60;

/**
 * A tick of the game, shown in several goes: one part of the work after each
 * of the frames that follow, several when frames are too few before the next
 * tick. All at once it would keep a slow processor busy for longer than a
 * frame lasts, and the map would stutter ten times a second.
 */
export class TickSteps {
  private waiting: (() => void)[] = [];
  private plannedAt = -Infinity;
  private tickMs = TICK_MS;
  private lastFrameAt = -Infinity;
  private frameMs = FRAME_MS;

  /** What this tick has to show, in order. */
  plan(...steps: (() => void)[]): void {
    this.finish();
    const now = performance.now();
    this.tickMs = follow(this.tickMs, now - this.plannedAt);
    this.plannedAt = now;
    this.waiting = steps;
  }

  /** The next part; to call once a frame is drawn. */
  next(): void {
    const now = performance.now();
    this.frameMs = follow(this.frameMs, now - this.lastFrameAt);
    this.lastFrameAt = now;
    const left = (this.plannedAt + this.tickMs - now) / this.frameMs;
    const parts = Math.ceil(this.waiting.length / Math.max(1, left));
    for (let i = 0; i < parts; i++) this.waiting.shift()?.();
  }

  /** All that is left, before the game moves on: each part reads the tick it
   *  belongs to. Frames may be rare, or none in a tab nobody looks at. */
  finish(): void {
    while (this.waiting.length > 0) this.waiting.shift()?.();
  }

  clear(): void {
    this.waiting = [];
  }
}

/** A length of time that follows what is measured; a pause teaches nothing. */
function follow(known: number, measured: number): number {
  return measured > 1000 ? known : known + (measured - known) * 0.2;
}
