/** What a tick and a frame last until measured, in milliseconds. */
const TICK_MS = 100;
const FRAME_MS = 1000 / 60;
const LEAST_FRAME_MS = 4;
/** How fast a screen that turns slower is believed, a frame. */
const SLOWS = 1.01;
/** What a part takes until measured. */
const PART_MS = 1;

/** A part of the work of a tick; its name tells it again at the next one. */
export type TickStep = readonly [name: string, run: () => void];

/**
 * A tick of the game, shown in several goes: some of the work after each of
 * the frames that follow, the same for each, so that it is done before the
 * next tick. All at once it would keep a slow processor busy for longer than
 * a frame lasts, and the map would stutter ten times a second.
 */
export class TickSteps {
  private waiting: TickStep[] = [];
  private plannedAt = -Infinity;
  private tickMs = TICK_MS;
  private lastFrameAt = -Infinity;
  /** What a frame lasts when nothing holds it up. */
  private frameMs = FRAME_MS;
  /** What the frame to come has already been charged with. */
  private spentMs = 0;
  /** What each part takes, as measured. */
  private readonly costs = new Map<string, number>();

  /** What this tick has to show, in order. `since`: when the work of the tick
   *  itself began, which the frame to come waits for as well. */
  plan(steps: readonly TickStep[], since = performance.now()): void {
    this.finish();
    const now = performance.now();
    this.spentMs = now - since;
    this.tickMs = follow(this.tickMs, now - this.plannedAt);
    this.plannedAt = now;
    this.waiting = [...steps];
  }

  /** This frame's share of what is left; to call once it is drawn. */
  next(): void {
    const now = performance.now();
    // The screen's own pace, not that of a late frame: to count on few frames
    // because the last ones were slow would load each with more, and keep
    // them slow.
    const frame = Math.max(LEAST_FRAME_MS, now - this.lastFrameAt);
    this.frameMs = Math.min(this.frameMs * SLOWS, frame);
    this.lastFrameAt = now;
    const frames = (this.plannedAt + this.tickMs - now) / this.frameMs;
    let left = this.spentMs;
    for (const [name] of this.waiting) left += this.costOf(name);
    const share = left / Math.max(1, frames);
    let done = this.spentMs;
    // One part at least, unless the tick itself took as much.
    let enough = done >= share;
    this.spentMs = 0;
    while (this.waiting.length > 0) {
      const cost = this.costOf(this.waiting[0][0]);
      if (enough && done + cost / 2 > share) return;
      enough = true;
      this.doNext();
      done += cost;
    }
  }

  /** All that is left, before the game moves on: each part reads the tick it
   *  belongs to. Frames may be rare, or none in a tab nobody looks at. */
  finish(): void {
    while (this.waiting.length > 0) this.doNext();
  }

  clear(): void {
    this.waiting = [];
  }

  private costOf(name: string): number {
    return this.costs.get(name) ?? PART_MS;
  }

  private doNext(): void {
    const [name, run] = this.waiting.shift()!;
    const from = performance.now();
    run();
    const took = performance.now() - from;
    const known = this.costs.get(name);
    // Never nothing: the browser's clock may be a coarse one.
    this.costs.set(name, Math.max(0.05, follow(known ?? took, took)));
  }
}

/** A length of time that follows what is measured; a pause teaches nothing. */
function follow(known: number, measured: number): number {
  return measured > 1000 ? known : known + (measured - known) * 0.2;
}
