/**
 * How far into the current tick what moves is drawn.
 *
 * The game's ticks come when they come: a hundred milliseconds apart on
 * average, but anywhere between fifty and two hundred on a busy map. Timed on
 * each one, every unit would jump when a tick is early and stand still when
 * it is late. This clock runs at the average pace and lets them come: they
 * are due while the last one is still being drawn (DUE), an early one is
 * drawn from further back, and past its end a tick is drawn a little further,
 * slower and slower, until the next is there.
 *
 * What stands in between is up to Courses.ts: each unit goes on from the very
 * place it shows at, whatever that is.
 */

/** Share of a tick that is drawn, on average, when the next one comes. */
const DUE = 0.5;
/** How much further than its end a tick is drawn, at the very most. */
const BEYOND = 0.4;
/** Share of being early or late that is made up for in one tick: little of
 *  it, so that the pace stays even, then more and more. */
const CATCHES_UP = 0.15;
const RUNS = 0.4;
/** The most it hurries, and idles, for that. */
const HURRY = 0.6;
const IDLE = 0.4;
/** The last ticks tell the game's pace: how many, and their weight against
 *  the pace so far, small unless they are far from it (another speed). */
const LAST = 5;
const EASE = 0.05;
const NEAR = 0.15;
const EASE_FAR = 0.6;
/** Milliseconds a tick can last. */
const LEAST = 8;
const MOST = 400;

const within = (v: number, least: number, most: number) =>
  Math.min(most, Math.max(least, v));

export class TickClock {
  /** When the last tick came; 0 before the first. */
  private since = 0;
  /** What of this tick was drawn at once as it came: mostly less than 0. */
  private from = DUE - 1;
  private pace = 1;
  private readonly lasted: number[] = [];

  /** `tickMs`: what a tick lasts, until enough of them came to tell. */
  constructor(private tickMs: number) {}

  /** 0 as the last tick ends, 1 as this one does; from -1 to 1 + BEYOND. */
  along(now: number): number {
    const a = this.from + ((now - this.since) / this.tickMs) * this.pace;
    if (a <= 1) return a;
    return 1 + BEYOND * (1 - Math.exp((1 - a) / BEYOND));
  }

  /**
   * A tick comes: how much of the last one was drawn, and from where on this
   * one is, both as along() tells them.
   */
  tick(now: number): { shown: number; from: number } {
    let shown = DUE;
    if (this.since > 0) {
      shown = this.along(now);
      this.measure(now - this.since);
    }
    this.since = now;
    this.from = Math.max(-1, shown - 1);
    const late = shown - DUE;
    const slower = late * CATCHES_UP + late ** 2 * late * RUNS;
    this.pace = 1 - within(slower, -HURRY, IDLE);
    return { shown, from: this.from };
  }

  private measure(ms: number): void {
    const { lasted } = this;
    lasted.push(within(ms, LEAST, MOST));
    if (lasted.length > LAST) lasted.shift();
    const mean = lasted.reduce((a, b) => a + b, 0) / lasted.length;
    const off = Math.abs(Math.log(mean / this.tickMs)) - NEAR;
    const more = lasted.length < LAST ? 0 : Math.max(0, off) * EASE_FAR;
    this.tickMs += (mean - this.tickMs) * Math.min(EASE_FAR, EASE + more);
  }
}
