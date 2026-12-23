/**
 * How far into the current tick what moves is drawn.
 *
 * The game's ticks come when they come: a hundred milliseconds apart on
 * average, but anywhere between fifty and two hundred on a busy map. Timed on
 * each one, every unit would jump when a tick is early and stand still when
 * it is late. This clock runs at the average pace and lets them come: they
 * are due while the last one is still being drawn (DUE), an early one is
 * drawn from further back, and past its end a tick is drawn a little further,
 * in the end slower and slower, until the next is there.
 *
 * What stands in between is up to Glide.ts: each unit goes on from the very
 * place it shows at, as fast as it goes there, whatever that is.
 */

import { type Glide, glideAt, type Handover, partOf, speedAt } from "./Glide";

/** Share of a tick that is drawn, on average, when the next one comes. */
const DUE = 0.5;
/** How much further than its end a tick is drawn, at the very most: slower
 *  and slower. */
const BEYOND = 0.7;
/** Ticks in which it takes up another pace, about. */
const TAKES_UP = 0.8;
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
/** Times the pace so far that two ticks in a row have to last to be the pace
 *  from now on; and that one has to for it to be held up, the ticks after it
 *  coming in a burst. */
const SLOWER = 1.5;
const HELD_UP = 2.5;
/** Shorter than this share of it, a tick comes in such a burst. */
const BURST = 0.6;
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
  /** How fast it ran as the tick came, ticks a tick. */
  private ran = 1;
  private lasted: number[] = [];
  /** How long the last tick took, if it was a long one; 0 otherwise. */
  private long = 0;
  /** Milliseconds that a burst of ticks still has to make up for. */
  private owed = 0;

  /** `tickMs`: what a tick lasts, until enough of them came to tell. */
  constructor(private tickMs: number) {}

  /** Milliseconds a tick lasts, on average. */
  get lasts(): number {
    return this.tickMs;
  }

  /** 0 as the last tick ends, 1 as this one does; from -1 to 1 + BEYOND. */
  along(now: number): number {
    const a = this.even(now);
    return a <= 1 ? a : 1 + (a - 1) / Math.hypot(1, (a - 1) / BEYOND);
  }

  /** The same, if it never slowed down past its end. */
  private even(now: number): number {
    const { from, since, tickMs, pace, ran } = this;
    const t = (now - since) / tickMs;
    const eased = TAKES_UP * (1 - Math.exp(-t / TAKES_UP));
    return from + t * pace + (ran - pace) * eased;
  }

  /** The weights that place what moves now. */
  glide(now: number): Glide {
    return glideAt(this.along(now), this.from);
  }

  /** How much of this tick has been drawn, 0..1. */
  part(now: number): number {
    return partOf(this.along(now), this.from);
  }

  /** Ticks a millisecond it runs at now. */
  private rate(now: number): number {
    const { since, tickMs, pace, ran } = this;
    const t = (now - since) / tickMs;
    const rate = pace + (ran - pace) * Math.exp(-t / TAKES_UP);
    const past = Math.max(0, this.even(now) - 1) / BEYOND;
    return (rate / tickMs) * Math.hypot(1, past) ** -3;
  }

  /** A tick comes: what shows then, and from where on this one is drawn. */
  tick(now: number): Handover {
    let shown = DUE;
    const was = this.from;
    if (this.since > 0) {
      shown = this.along(now);
      const rate = this.rate(now);
      this.measure(now - this.since);
      // As fast as it was going, whatever a tick now lasts.
      this.ran = rate * this.tickMs;
    }
    this.since = now;
    this.from = Math.max(-1, shown - 1);
    const late = shown - DUE;
    const slower = late * CATCHES_UP + late ** 2 * late * RUNS;
    this.pace = 1 - within(slower, -HURRY, IDLE);
    return {
      from: this.from,
      place: glideAt(shown, was),
      speed: speedAt(shown, was),
      part: partOf(shown, was),
    };
  }

  private measure(ms: number): void {
    const { long, tickMs } = this;
    this.long = ms > tickMs * SLOWER ? ms : 0;
    if (long > 0 && this.long > 0) {
      // One may be late; two are another pace.
      this.owed = 0;
      this.lasted = [within(long, LEAST, MOST), within(ms, LEAST, MOST)];
      this.tickMs = (this.lasted[0] + this.lasted[1]) / 2;
      return;
    }
    if (ms > tickMs * HELD_UP) {
      this.owed = ms - tickMs;
      return;
    }
    if (this.owed > 0 && ms < tickMs * BURST) {
      // They were held up: that is not how fast the game goes.
      this.owed -= tickMs - ms;
      return;
    }
    this.owed = 0;
    const { lasted } = this;
    lasted.push(within(ms, LEAST, MOST));
    if (lasted.length > LAST) lasted.shift();
    const mean = lasted.reduce((a, b) => a + b, 0) / lasted.length;
    const off = Math.abs(Math.log(mean / this.tickMs)) - NEAR;
    const more = lasted.length < 3 ? 0 : Math.max(0, off) * EASE_FAR;
    this.tickMs += (mean - this.tickMs) * Math.min(EASE_FAR, EASE + more);
  }
}
