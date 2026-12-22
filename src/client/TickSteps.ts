/**
 * A tick of the game, shown in several goes: one part of the work after each
 * of the frames that follow. All at once it would keep a slow processor busy
 * for longer than a frame lasts, and the map would stutter ten times a second.
 */
export class TickSteps {
  private waiting: (() => void)[] = [];

  /** What this tick has to show, in order. */
  plan(...steps: (() => void)[]): void {
    this.finish();
    this.waiting = steps;
  }

  /** The next part; to call once a frame is drawn. */
  next(): void {
    this.waiting.shift()?.();
  }

  /** All that is left, before the game moves on: each part reads the tick it
   *  belongs to. Frames may be rare, or none in a tab nobody looks at. */
  finish(): void {
    while (this.waiting.length > 0) this.next();
  }

  clear(): void {
    this.waiting = [];
  }
}
