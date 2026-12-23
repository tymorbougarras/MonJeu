/**
 * When a train is where: it pulls away, runs, brakes before each station and
 * is there the very moment the game says it is (Rails.ts). All of it is known
 * as it leaves, so that others can count on it: a level crossing shuts before
 * the train is there (places/Crossings.ts). Only a flood or a fire ahead is
 * news on the way: it brakes for the station where it is to wait.
 */

import { HOLD_NUMBERS } from "@sovnation/engine-lib/game/MotionPlans";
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
/** Before rails that are shut it stands so many ticks after the game has it
 *  stand there: it brakes from full speed, and it has the time. For a wait that
 *  is hardly longer it only slows down. */
const LATE = PULLS / 2;
const PAUSE = LATE + 4;
/** Tiles a tick in between under which it does nothing but brake. */
const SLOW = 0.3;

/** Between two stations, or two news; `s` in tiles, `t` in ticks. */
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
  /** The tick from which the next one counts: t1, or that of the news. */
  to: number;
}

/** Where it is when, on its way. */
interface End {
  t: number;
  s: number;
  /** It stands there until then; 0: it goes on. */
  until: number;
}

/** A wait: where in the path, and until when. */
interface Wait {
  at: number;
  until: number;
}

/** Where in its path the game has it at a tick, when it can go on. */
interface Free {
  t: number;
  at: number;
}

/** Tiles done `x` (0..1) of the way through a change of speed, smooth at
 *  both ends, from `a` to `b` in `over` ticks. */
const ramp = (a: number, b: number, over: number, x: number) =>
  over * (a * x + (b - a) * (x * x * x - (x * x * x * x) / 2));
/** Its speed there. */
const paceOf = (a: number, b: number, x: number) =>
  a + (b - a) * x * x * (3 - 2 * x);

function gone(leg: Leg, t: number): number {
  const { t0, t1, s0, s1, v0, v1, v, pulls, brakes } = leg;
  if (t < t0 + pulls) return s0 + ramp(v0, v, pulls, (t - t0) / pulls);
  if (t > t1 - brakes) return s1 - ramp(v1, v, brakes, (t1 - t) / brakes);
  return s0 + ((v0 + v) * pulls) / 2 + v * (t - t0 - pulls);
}

function speedAt({ t0, t1, v0, v1, v, pulls, brakes }: Leg, t: number) {
  if (t < t0 + pulls) return paceOf(v0, v, (t - t0) / pulls);
  if (t > t1 - brakes) return paceOf(v1, v, (t1 - t) / brakes);
  return v;
}

/** Tiles from the start of its line to a place in its path. */
function placeOf({ stops, line }: TrainRun, at: number): number {
  let [from, s] = [0, 0];
  for (let k = 0; k < stops.length; k++) {
    const [to, next] = [stops[k], line.stands[k]];
    if (at <= to) return s + ((next - s) * (at - from)) / (to - from);
    [from, s] = [to, next];
  }
  return s;
}

/** The stations ahead, and where it waits. */
function endsOf(run: TrainRun, free: Free, waits: readonly Wait[]): End[] {
  const { stops, speed, line } = run;
  const marks: { at: number; s: number; until: number; stop: boolean }[] = [];
  for (let k = 0; k < stops.length; k++) {
    if (stops[k] <= free.at) continue;
    marks.push({ at: stops[k], s: line.stands[k], until: 0, stop: true });
  }
  for (const { at, until } of waits) {
    if (at < free.at) continue;
    const mark = marks.find((m) => m.at === at);
    if (mark) mark.until = Math.max(mark.until, until);
    else marks.push({ at, s: placeOf(run, at), until, stop: false });
  }
  marks.sort((a, b) => a.at - b.at);
  const ends: End[] = [];
  let { t, at } = free;
  let last = t;
  marks.forEach((m, i) => {
    let there = t + (m.at - at) / speed;
    const stands = m.until - there >= PAUSE;
    if (m.until > there) {
      [t, at] = [m.until, m.at];
      if (!stands) there = m.until;
    } else if (!m.stop) return;
    // Two stations next to each other are one.
    const near = there - last < SHORT;
    if (near && !stands && i < marks.length - 1) return;
    if (there <= last && !stands) return;
    if (near && stands && ends[ends.length - 1]?.until === 0) ends.pop();
    ends.push({ t: there, s: m.s, until: stands ? m.until : 0 });
    last = stands ? m.until : there;
  });
  return ends;
}

/** From a place and a speed on, to all of `ends`. */
function legsTo(t0: number, s0: number, v0: number, ends: End[]): Leg[] {
  const legs: Leg[] = [];
  const go = (leg: Omit<Leg, "to">) => legs.push({ ...leg, to: leg.t1 });
  const rest = (from: number, t1: number, s: number) =>
    go({
      ...{ t0: from, t1, s0: s, s1: s, v0: 0, v1: 0 },
      ...{ v: 0, pulls: 0, brakes: 0 },
    });
  const means = ends.map(({ t, s }, k) => {
    const before = ends[k - 1] ?? { t: t0, s: s0, until: 0 };
    return (s - before.s) / (t - Math.max(before.t, before.until));
  });
  ends.forEach(({ t, s: s1, until }, k) => {
    const last = k === ends.length - 1;
    const stands = until > 0;
    const t1 = stands ? Math.max(t, t0) + LATE : t;
    // Never faster at a station than on the way there or from there on.
    const v1 = stands
      ? 0
      : Math.min(last ? ENDS : PASSES, means[k], means[k + 1] ?? Infinity);
    const over = Math.min(PULLS, (t1 - t0) * SHARE);
    // What is left between the two changes of speed makes up for them.
    const v = (s1 - s0 - ((v0 + v1) * over) / 2) / (t1 - t0 - over);
    if (!stands || v >= SLOW) {
      go({ t0, t1, s0, s1, v0, v1, v, pulls: over, brakes: over });
      if (stands) rest(t1, until, s1);
    } else {
      // Hardly any way is left, or none.
      const brakes = v0 > 0 ? Math.min((2 * (s1 - s0)) / v0, until - t0) : 0;
      const there = t0 + brakes;
      if (brakes > 0) {
        go({ t0, t1: there, s0, s1, v0, v1, v: v0, pulls: 0, brakes });
      }
      rest(there, until, s1);
    }
    t0 = stands ? until : t1;
    s0 = s1;
    v0 = v1;
  });
  return legs;
}

/** Where the game has it at tick `t`; or as soon as it goes on, if it waits
 *  then. */
function freeAt(
  { speed }: TrainRun,
  free: Free,
  t: number,
  waits: readonly Wait[],
): Free {
  for (;;) {
    let next: Free | null = null;
    for (const { at, until } of waits) {
      const there = free.t + (at - free.at) / speed;
      if (at < free.at || there > t || until <= there) continue;
      if (next === null || at < next.at || (at === next.at && until > next.t)) {
        next = { t: until, at };
      }
    }
    if (next === null) break;
    free = next;
    if (free.t > t) return free;
  }
  return { t, at: free.at + (t - free.t) * speed };
}

/** All it does. Whenever it is told of rails that are shut ahead, it goes on
 *  from where it is, at the speed it has. */
function legsOf(run: TrainRun): Leg[] {
  const { startTick, holds = [] } = run;
  const waits: Wait[] = [];
  const news = new Map<number, Wait[]>();
  for (let i = 0; i < holds.length; i += HOLD_NUMBERS) {
    const wait = { at: holds[i], until: holds[i + 2] };
    const told = Math.max(startTick, holds[i + 1]);
    news.set(told, [...(news.get(told) ?? []), wait]);
  }
  waits.push(...(news.get(startTick) ?? []));
  news.delete(startTick);
  let free: Free = { t: startTick, at: 0 };
  const ends = endsOf(run, free, waits);
  const { t: first, s } = ends[0] ?? { t: startTick + 1, s: 0 };
  const leaves = Math.min(LEAVES, s / (first - startTick));
  let legs = legsTo(startTick, 0, leaves, ends);
  for (const told of [...news.keys()].sort((a, b) => a - b)) {
    free = freeAt(run, free, told, waits);
    waits.push(...news.get(told)!);
    const { t } = free;
    const i = legs.findIndex((leg) => t < leg.to);
    if (i < 0) continue;
    const now = legs[i];
    const more = legsTo(
      t,
      gone(now, t),
      speedAt(now, t),
      endsOf(run, free, waits),
    );
    legs = legs.slice(0, i);
    if (now.t0 < t) legs.push({ ...now, to: t });
    legs.push(...more);
  }
  return legs;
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
    while (t >= legs[this.leg].to) this.leg++;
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
