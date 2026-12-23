/**
 * Where every train is DRAWN: on its rails, as a train goes.
 *
 * In the game a train is seven units that hop from tile to tile, two a tick
 * whatever comes: off at full speed, round square corners, through stations
 * and gone at once. All its way is known when it leaves, though. So here it
 * takes the line its tracks take (frame/RailLine.ts), pulls away, runs, brakes
 * before each station and is there the very moment the game says it is; its
 * cars follow at the length of their couplings, each on its own two bogies.
 * They come out of the station one by one, and roll into the last one the
 * same way, after the game is done with them.
 */

import type { TrainRun } from "../../../view/MotionPlanResolver";
import type { RailLine } from "../../frame/RailLine";
import type { TrainWay } from "../../frame/TrainWay";
import { unitsOfType } from "../../frame/UnitStates";
import { UT_FACTORY, type UnitState } from "../../types";
import { type Stage, stageOf } from "../places/Stages";
import { Fade } from "./Glide";
import { Scope } from "./Scope";
import { Age, type Car, type Composed, composed } from "./Trains";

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
/** From the middle of a vehicle to its bogies, against its length. */
const BOGIE = 0.33;
/** No train is longer than that, tiles. */
const LONGEST = 24;
/** Tiles from where a train starts to the station that sent it. */
const NEAR = 3;
/** From the middle of the line to that of each of its two tracks, tiles
 *  (railroad.frag.glsl). */
const TRACK = 5.5 / 12;
/** It comes out of a station, and goes into one, over this many tiles. */
const DOOR = 2.2;
/** Where it turns round in a station: none of it is seen so near to there,
 *  tiles, nor so many ticks away from it. */
const INSIDE = 1.2;
const UNSEEN = 1.8;
/** How far below nothing `there` goes: a tick may begin before the last one
 *  is drawn to its end, and what is on its way to 0 would never get there. */
const GONE = -1;
export interface Smoke {
  /** Tiles ahead of the middle of the engine. */
  readonly at: number;
  readonly much: number;
}
const SMOKES: Readonly<Partial<Record<Age, Smoke>>> = {
  [Age.Steam]: { at: 0.92, much: 1 },
  [Age.Diesel]: { at: 0.32, much: 0.3 },
};
/** Ticks over which its speed is measured, on both sides. */
const NOW = 0.25;
/** Ticks at once, at the most: a game that is hurried on. */
const MOST = 20;
/** Ways of trains worked out in a tick at the most: of those in view, and of
 *  others so that they are ready. */
const IN_VIEW = 12;
const READY = 2;
/** Ticks in which a train fades that is called off on its way. */
const FADES = 9;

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

/** Its place `s` tiles along a line, between two of its points, or beyond
 *  them, straight on. */
export function placeAlong(
  { xs, ys, at }: RailLine,
  s: number,
  from = 0,
  to = at.length - 1,
): [number, number] {
  let low = from;
  let high = to;
  if (high <= low) return [xs[low] ?? 0, ys[low] ?? 0];
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (at[mid] <= s) low = mid;
    else high = mid;
  }
  while (at[high] - at[low] < 1e-3 && high < to) high++;
  while (at[high] - at[low] < 1e-3 && low > from) low--;
  const long = at[high] - at[low];
  const k = long > 0 ? (s - at[low]) / long : 0;
  return [
    xs[low] + (xs[high] - xs[low]) * k,
    ys[low] + (ys[high] - ys[low]) * k,
  ];
}

/** A point of a line, and which way the line goes there. */
class Spot {
  x = 0;
  y = 0;
  /** Tiles for each tile along the line. */
  dx = 0;
  dy = 0;
  /** Where it was found last: the next one is never far. */
  private i = 0;

  /** To the point `s` tiles along the line, between its points `from` and
   *  `to`, or beyond them, straight on. */
  go({ xs, ys, at }: RailLine, s: number, from: number, to: number): void {
    let i = Math.min(to - 1, Math.max(from, this.i));
    while (i < to - 1 && at[i + 1] <= s) i++;
    while (i > from && at[i] > s) i--;
    this.i = i;
    const a = Math.max(from, i - 1);
    const b = Math.min(to, i + 2);
    const long = i < from ? 0 : at[i + 1] - at[i];
    if (long < 1e-3) {
      // Two points in one.
      [this.x, this.y] = placeAlong({ xs, ys, at }, s, from, to);
      const all = at[b] - at[a];
      this.dx = all > 0 ? (xs[b] - xs[a]) / all : 0;
      this.dy = all > 0 ? (ys[b] - ys[a]) / all : 0;
      return;
    }
    const k = (s - at[i]) / long;
    this.x = xs[i] + (xs[i + 1] - xs[i]) * k;
    this.y = ys[i] + (ys[i + 1] - ys[i]) * k;
    // Little by little from the way it goes at one point to that at the next.
    const near = 1 - Math.min(1, Math.max(0, k));
    const before = at[i + 1] - at[a];
    const after = at[b] - at[i];
    this.dx =
      ((xs[i + 1] - xs[a]) / before) * near +
      ((xs[b] - xs[i]) / after) * (1 - near);
    this.dy =
      ((ys[i + 1] - ys[a]) / before) * near +
      ((ys[b] - ys[i]) / after) * (1 - near);
  }

  /** From the middle of the line to its right track. */
  keepRight(): void {
    const long = Math.hypot(this.dx, this.dy);
    if (long < 1e-6) return;
    this.x -= (this.dy / long) * TRACK;
    this.y += (this.dx / long) * TRACK;
  }
}

/** How much of it is outside: not in its first or last station, nor in one
 *  it comes out of the way it came; below 0 further in. `v`: tiles a tick, it
 *  goes in and out between two ticks. */
function thereAt(way: TrainWay, s: number, v: number): number {
  const long = way.at[way.at.length - 1];
  let there = Math.min(1, (s + DOOR / 4) / DOOR, (long + DOOR / 2 - s) / DOOR);
  if (way.doors.length > 0) {
    const inside = Math.max(INSIDE, UNSEEN * v);
    for (const door of way.doors) {
      there = Math.min(there, (Math.abs(s - way.at[door]) - inside) / DOOR);
    }
  }
  return Math.max(GONE, there);
}

/** One vehicle of a train, for the tick that begins. */
export class Vehicle {
  x = 0;
  y = 0;
  heading = 0;
  /** Tiles and radians a tick. */
  vx = 0;
  vy = 0;
  turn = 0;
  /** It has just turned round inside a station, unseen. */
  jumps = false;
  /** How much of it there is at the end of the tick: none from 0 down to
   *  GONE, all of it at 1. */
  there = 0;
  /** The same, as it is drawn. */
  readonly shows = new Fade();
  private readonly front = new Spot();
  private readonly back = new Spot();

  constructor(
    readonly id: number,
    /** Behind the engine, which is 0. */
    readonly rank: number,
    readonly car: Car,
    public owner = 0,
  ) {}

  /** On its two bogies: its middle `s` tiles along its way, `v` tiles a tick,
   *  on the same side as that of the stations it comes out of the way it
   *  came. */
  stand(way: TrainWay, s: number, v: number): void {
    const { front: a, back: b } = this;
    let from = 0;
    let to = way.at.length - 1;
    for (const door of way.doors) {
      if (way.at[door] <= s) from = door;
      else to = Math.min(to, door - 1);
    }
    // Pulled backwards, its front is behind.
    const half = this.car.long * (this.car.reversed ? -BOGIE : BOGIE);
    a.go(way, s + half, from, to);
    b.go(way, s - half, from, to);
    // Trains keep to the right: those that come the other way have a track of
    // their own.
    a.keepRight();
    b.keepRight();
    this.x = (a.x + b.x) / 2;
    this.y = (a.y + b.y) / 2;
    this.vx = ((a.dx + b.dx) / 2) * v;
    this.vy = ((a.dy + b.dy) / 2) * v;
    const [ox, oy] = [a.x - b.x, a.y - b.y];
    this.heading = Math.atan2(oy, ox);
    const long = ox * ox + oy * oy;
    this.turn =
      long > 0 ? ((ox * (a.dy - b.dy) - oy * (a.dx - b.dx)) / long) * v : 0;
    // Inside a bend the way is shorter, outside it is longer.
    const goes = Math.atan2(a.dy + b.dy, a.dx + b.dx);
    this.vx -= Math.cos(goes) * TRACK * this.turn;
    this.vy -= Math.sin(goes) * TRACK * this.turn;
  }
}

class Train {
  readonly legs: Leg[];
  /** From the engine to the last car; 0: one lost before it was seen. */
  readonly ids: readonly number[];
  readonly lost = new Set<number>([0]);
  readonly long: number;
  owner = 0;
  /** When the game was done with it; and before its time, where it was. */
  ended = false;
  calledOff: { tick: number; s: number; speed: number } | null = null;
  readonly made: Composed;
  readonly cars: readonly Vehicle[];
  /** The leg it was on when it was last asked. */
  private leg = 0;
  /** How far its engine was at the last tick. */
  s = 0;
  /** The tick it was last placed for. */
  placed = -Infinity;
  readonly engine = new Spot();

  constructor(
    engine: number,
    readonly run: TrainRun,
    make: (n: number) => Composed,
  ) {
    this.legs = legsOf(run);
    this.ids = [engine, ...Array.from(run.carUnitIds).reverse()];
    this.made = make(this.ids.length);
    this.cars = this.made.cars.map(
      (car, i) => new Vehicle(this.ids[i], i, car),
    );
    const { at } = run.line;
    this.long = at[at.length - 1];
  }

  /** It shows from tick `t` on: whatever became of it until then. */
  comes(t: number): void {
    this.s = this.at(t);
    // The game crosses out the cars that it lost.
    const { carUnitIds } = this.run;
    const n = carUnitIds.length;
    for (let i = 0; i < n; i++) {
      if (carUnitIds[i] === 0) this.lost.add(this.ids[n - i]);
    }
  }

  /** None of it is in view any more. */
  leaves(): void {
    if (this.placed < 0) return;
    this.placed = -Infinity;
    for (const { shows } of this.cars) shows.forget();
  }

  /** How fast it goes at tick `t`. */
  speed(t: number): number {
    return (this.at(t + NOW) - this.at(t - NOW)) / (2 * NOW);
  }

  get arrives(): number {
    return this.legs[this.legs.length - 1]?.t1 ?? this.run.startTick;
  }

  /** How far the engine is at tick `t`. */
  at(t: number): number {
    if (this.calledOff !== null) {
      const { tick, s, speed } = this.calledOff;
      const x = Math.min(1, (t - tick) / FADES);
      return s + speed * FADES * (x - (x * x) / 2);
    }
    if (t <= this.run.startTick) return 0;
    if (t >= this.arrives) {
      const v = this.legs[this.legs.length - 1]?.v1 ?? ENDS;
      return this.long + (t - this.arrives) * v;
    }
    const { legs } = this;
    while (this.leg > 0 && t < legs[this.leg].t0) this.leg--;
    while (t >= legs[this.leg].t1) this.leg++;
    return gone(legs[this.leg], t);
  }
}

export class Rails {
  private readonly trains = new Map<number, Train>();
  private readonly ids = new Set<number>();

  /** Whether this train unit is drawn from here. */
  drives(unitID: number): boolean {
    return this.ids.has(unitID);
  }

  private tick = -Infinity;
  /** Those whose way has been worked out. */
  private readonly ready = new WeakSet<TrainRun>();

  constructor(private readonly mapW: number) {}

  /** Works out the ways of a few trains ahead of time. When the view widens a
   *  hundred of them come into it at once. */
  prepare(runs: ReadonlyMap<number, TrainRun>): void {
    let left = READY;
    for (const run of runs.values()) {
      if (this.ready.has(run)) continue;
      if (left-- === 0) return;
      void run.line;
      this.ready.add(run);
    }
  }

  /** None of them is drawn from here for a while. */
  clear(): void {
    this.trains.clear();
    this.ids.clear();
    this.tick = -Infinity;
  }

  /** The vehicles of every train in `scope` at a tick, engines first; those
   *  that were not in it yet, when it is asked again for the same tick. Those
   *  whose way is still to be worked out wait for a later one. */
  step(
    runs: ReadonlyMap<number, TrainRun>,
    units: ReadonlyMap<number, UnitState>,
    tick: number,
    scope = new Scope(),
  ): Vehicle[] {
    let left = IN_VIEW;
    for (const [engine, run] of runs) {
      const known = this.trains.get(engine);
      if (known?.run === run || this.passesUnseen(units, engine, scope)) {
        continue;
      }
      if (!this.ready.has(run)) {
        if (left-- <= 0) continue;
        this.ready.add(run);
      }
      if (run.line.at.length < 2) continue;
      if (known) this.forget(engine, known);
      const stage = this.stageAt(run, units, engine);
      const train = new Train(engine, run, (n) =>
        composed(stage, run.startTick, engine, n),
      );
      this.trains.set(engine, train);
      for (const id of train.ids) this.ids.add(id);
    }
    const out: Vehicle[] = [];
    const since = tick - this.tick;
    const ticks = since < 1 || since > MOST ? 1 : since;
    this.tick = tick;
    for (const [engine, train] of this.trains) {
      if (train.placed === tick) continue;
      if (this.passesUnseen(units, engine, scope)) {
        train.leaves();
        continue;
      }
      this.look(engine, train, units, tick);
      if (!this.place(train, tick, ticks, scope, out)) {
        this.forget(engine, train);
      }
    }
    return out;
  }

  /** Whether a train is so far out of `scope` that none of it can be in it. */
  private passesUnseen(
    units: ReadonlyMap<number, UnitState>,
    engine: number,
    scope: Scope,
  ): boolean {
    const u = units.get(engine);
    if (!u?.isActive) return false;
    const x = u.pos % this.mapW;
    return !scope.has(x, (u.pos - x) / this.mapW, 2 * LONGEST);
  }

  /** How great the station is that sent it out: the one where its way begins,
   *  or the nearest of its country when it was already under way. */
  private stageAt(
    { line }: TrainRun,
    units: ReadonlyMap<number, UnitState>,
    engine: number,
  ): Stage {
    const owner = units.get(engine)?.ownerID;
    let level = 1;
    let least = Infinity;
    for (const u of unitsOfType(units, UT_FACTORY)) {
      const x = u.pos % this.mapW;
      const y = (u.pos - x) / this.mapW;
      const far = Math.hypot(x - line.xs[0], y - line.ys[0]);
      if (far >= least || (far > NEAR && u.ownerID !== owner)) continue;
      least = far;
      ({ level } = u);
    }
    return stageOf(level);
  }

  /** What this engine burns shows: how far ahead of its middle its chimney is,
   *  and how much of it comes out, 0..1. */
  smokeOf(engine: number): Smoke | undefined {
    const train = this.trains.get(engine);
    return train === undefined ? undefined : SMOKES[train.made.age];
  }

  private forget(engine: number, train: Train): void {
    this.trains.delete(engine);
    for (const id of train.ids) this.ids.delete(id);
  }

  /** What became of it since the last tick. */
  private look(
    engine: number,
    train: Train,
    units: ReadonlyMap<number, UnitState>,
    tick: number,
  ): void {
    if (train.ended) return;
    // What blows up is for the effects to show.
    for (const id of train.ids) {
      const u = units.get(id);
      if (u && !u.isActive && !u.reachedTarget) train.lost.add(id);
    }
    if (train.calledOff !== null) return;
    const unit = units.get(engine);
    if (unit?.isActive) {
      train.owner = unit.ownerID;
      return;
    }
    if (tick >= train.arrives - 1) {
      train.ended = true;
      return;
    }
    // The station won't have it any more, or its engine is lost: what is left
    // of it slows down and is gone.
    const s = train.at(tick - 1);
    train.calledOff = { tick: tick - 1, s, speed: s - train.at(tick - 2) };
  }

  /** False once nothing is left of it. */
  private place(
    train: Train,
    tick: number,
    ticks: number,
    scope: Scope,
    out: Vehicle[],
  ): boolean {
    const { run, cars, lost, long, owner, calledOff } = train;
    // It comes into view, or back into it.
    const comes = train.placed < tick - ticks;
    if (comes) train.comes(tick - 1);
    // How far it is and how fast it goes; how far it was a tick ago.
    const { s: before } = train;
    const head = (train.s = train.at(tick));
    const v = train.speed(tick);
    const fades = calledOff === null ? 1 : 1 - (tick - calledOff.tick) / FADES;
    train.engine.go(run.line, Math.min(head, long), 0, run.line.at.length - 1);
    const { x, y } = train.engine;
    if (!scope.has(x, y, LONGEST)) {
      train.leaves();
      return head < long + LONGEST;
    }
    train.placed = tick;
    let left = false;
    for (const car of cars) {
      if (lost.has(car.id)) continue;
      const { behind } = car.car;
      const s = head - behind;
      const there = thereAt(run.line, s, v * ticks);
      // It is gone, in its last station or on its way, and seen to be.
      const ends = fades <= 0 || (s > long && there <= 0);
      if (ends && !car.shows.any) continue;
      left = true;
      car.owner = owner;
      car.stand(run.line, s, v * ticks);
      car.jumps = false;
      for (const d of run.line.doors) {
        const at = run.line.at[d];
        if (at <= s && at > before - behind) car.jumps = true;
      }
      car.there =
        there > 0 && fades > 0 ? there * fades : Math.min(there, fades);
      out.push(car);
    }
    return left;
  }
}
