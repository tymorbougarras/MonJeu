/**
 * When a train is where: it pulls away, runs, brakes before each station and
 * is there the very moment the game says it is (Rails.ts). All of it is known
 * as it leaves, so that others can count on it: a level crossing shuts before
 * the train is there (places/Crossings.ts).
 */

import type { TrainRun } from "../../../view/MotionPlanResolver";

/** Tiles a tick: as it leaves, past a station, and rolling into the last. */
const LEAVES = 0.25;
const PASSES = 0.95;
const ENDS = 0.95;
/** Ticks it takes to get up to speed, and to brake; at most this share of
 *  the way between two stations each. */
const PULLS = 16;
const SHARE = 0.42;
/** Ticks between two stations under which they are one. */
const SHORT = 6;
/** Between two stations; `s` in tiles, `t` in ticks. */
interface Leg {
  t0: number;
  t1: number;
  s0: number;
  s1: number;
  v0: number;
  v1: number;
  /** Speed in between, and how long it takes to get there and back. */
  v: number;
  pulls: number;
  brakes: number;
}

/** Tiles done `x` (0..1) of the way through a change of speed, smooth at
 *  both ends, from `a` to `b` in `over` ticks. */
const ramp = (a: number, b: number, over: number, x: number) =>
  over * (a * x + (b - a) * (x * x * x - (x * x * x * x) / 2));

function legsOf({ startTick, speed, stops, line }: TrainRun): Leg[] {
  // Two stations next to each other are one.
  const ends: { t: number; s: number; mean: number }[] = [];
  let t0 = startTick;
  let s0 = 0;
  for (let k = 0; k < stops.length; k++) {
    const t = startTick + stops[k] / speed;
    if (t - t0 < SHORT && k < stops.length - 1) continue;
    const s = line.stands[k];
    if (t <= t0) continue;
    ends.push({ t, s, mean: (s - s0) / (t - t0) });
    t0 = t;
    s0 = s;
  }
  const legs: Leg[] = [];
  t0 = startTick;
  s0 = 0;
  // Never faster at a station than on the way there or from there on.
  let v0 = Math.min(LEAVES, ends[0]?.mean ?? 0);
  ends.forEach(({ t: t1, s: s1, mean }, k) => {
    const v1 =
      k === ends.length - 1
        ? Math.min(ENDS, mean)
        : Math.min(PASSES, mean, ends[k + 1].mean);
    const over = Math.min(PULLS, (t1 - t0) * SHARE);
    // What is left between the two changes of speed makes up for them.
    const v = (s1 - s0 - ((v0 + v1) * over) / 2) / (t1 - t0 - over);
    legs.push({ t0, t1, s0, s1, v0, v1, v, pulls: over, brakes: over });
    t0 = t1;
    s0 = s1;
    v0 = v1;
  });
  return legs;
}

function gone(leg: Leg, t: number): number {
  const { t0, t1, s0, s1, v0, v1, v, pulls, brakes } = leg;
  if (t < t0 + pulls) return s0 + ramp(v0, v, pulls, (t - t0) / pulls);
  if (t > t1 - brakes) return s1 - ramp(v1, v, brakes, (t1 - t) / brakes);
  return s0 + ((v0 + v) * pulls) / 2 + v * (t - t0 - pulls);
}

export class Timetable {
  private readonly legs: readonly Leg[];
  /** The leg it was on when it was last asked. */
  private leg = 0;
  private readonly leaves: number;
  /** When it is in its last station. */
  readonly arrives: number;
  /** Tiles from the first station to the last. */
  readonly long: number;

  constructor(run: TrainRun) {
    this.legs = legsOf(run);
    this.leaves = run.startTick;
    this.arrives = this.legs[this.legs.length - 1]?.t1 ?? run.startTick;
    const { at } = run.line;
    this.long = at[at.length - 1];
  }

  /** How far its engine is at tick `t`, tiles. */
  at(t: number): number {
    const { legs, leaves, arrives, long } = this;
    if (t <= leaves) return 0;
    if (t >= arrives) {
      const v = legs[legs.length - 1]?.v1 ?? ENDS;
      return long + (t - arrives) * v;
    }
    while (this.leg > 0 && t < legs[this.leg].t0) this.leg--;
    while (t >= legs[this.leg].t1) this.leg++;
    return gone(legs[this.leg], t);
  }

  /** The tick at which its engine is `s` tiles from where it left. */
  when(s: number): number {
    if (s >= this.long) return this.arrives;
    let from = this.leaves;
    let to = this.arrives;
    while (to - from > 0.05) {
      const t = (from + to) / 2;
      if (this.at(t) < s) from = t;
      else to = t;
    }
    return to;
  }
}
