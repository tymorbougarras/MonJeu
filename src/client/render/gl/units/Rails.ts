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
import type { UnitState } from "../../types";

/** Tiles a tick: as it leaves, past a station, and rolling into the last. */
const LEAVES = 0.25;
const PASSES = 0.95;
const ENDS = 0.95;
/** Ticks it takes to get up to speed, and to brake; at most this share of
 *  the way between two stations each. */
const PULLS = 16;
const SHARE = 0.42;
/** Tiles from the middle of the engine to that of the first car, then from
 *  car to car. */
const ENGINE = 2.75;
const CAR = 2.45;
/** From the middle of a vehicle to its bogies. */
const BOGIE = 0.85;
/** It comes out of a station, and goes into one, over this many tiles. */
const DOOR = 2.2;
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
  const legs: Leg[] = [];
  const last = line.at.length - 1;
  let t0 = startTick;
  let s0 = 0;
  let v0 = LEAVES;
  for (let k = 0; k < stops.length; k++) {
    const t1 = startTick + stops[k] / speed;
    const s1 = line.at[Math.min(last, stops[k])];
    const lasts = t1 - t0;
    if (lasts <= 0) continue;
    const long = s1 - s0;
    const ends = k === stops.length - 1 ? ENDS : PASSES;
    const mean = long / lasts;
    const over = Math.min(PULLS, lasts * SHARE);
    // What is left between the two changes of speed makes up for them.
    const v = (long - ((v0 + ends) * over) / 2) / (lasts - over);
    const leg = { t0, t1, s0, s1, v0, v1: ends, v, pulls: over, brakes: over };
    // Too short for any of that: straight through.
    if (v < Math.max(v0, ends) || v > 3 * mean) {
      Object.assign(leg, { v0: mean, v1: mean, v: mean });
    }
    legs.push(leg);
    t0 = t1;
    s0 = s1;
    v0 = leg.v1;
  }
  return legs;
}

function gone(leg: Leg, t: number): number {
  const { t0, t1, s0, s1, v0, v1, v, pulls, brakes } = leg;
  if (t < t0 + pulls) return s0 + ramp(v0, v, pulls, (t - t0) / pulls);
  if (t > t1 - brakes) return s1 - ramp(v1, v, brakes, (t1 - t) / brakes);
  return s0 + ((v0 + v) * pulls) / 2 + v * (t - t0 - pulls);
}

/** Its place `s` tiles along a line, or beyond its ends, straight on. */
export function placeAlong(
  { xs, ys, at }: RailLine,
  s: number,
): [number, number] {
  let low = 0;
  let high = at.length - 1;
  if (high <= 0) return [xs[0] ?? 0, ys[0] ?? 0];
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (at[mid] <= s) low = mid;
    else high = mid;
  }
  // Stations are two points in the same place.
  while (at[high] - at[low] < 1e-3 && high < at.length - 1) high++;
  while (at[high] - at[low] < 1e-3 && low > 0) low--;
  const long = at[high] - at[low];
  const k = long > 0 ? (s - at[low]) / long : 0;
  return [
    xs[low] + (xs[high] - xs[low]) * k,
    ys[low] + (ys[high] - ys[low]) * k,
  ];
}

/** One vehicle of a train, for the tick that begins. */
export interface Vehicle {
  id: number;
  owner: number;
  /** Behind the engine, which is 0. */
  rank: number;
  /** How many there are. */
  of: number;
  /** Its engine's id: the same for the whole train. */
  train: number;
  x: number;
  y: number;
  heading: number;
  /** How much of it there is, 0..1. */
  there: number;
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

  constructor(
    engine: number,
    readonly run: TrainRun,
  ) {
    this.legs = legsOf(run);
    this.ids = [engine, ...Array.from(run.carUnitIds).reverse()];
    const { at } = run.line;
    this.long = at[at.length - 1];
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
    if (t >= this.arrives) return this.long + (t - this.arrives) * ENDS;
    const leg = this.legs.find((l) => t < l.t1)!;
    return gone(leg, t);
  }
}

export class Rails {
  private readonly trains = new Map<number, Train>();
  private readonly ids = new Set<number>();

  /** Whether this train unit is drawn from here. */
  drives(unitID: number): boolean {
    return this.ids.has(unitID);
  }

  /** The vehicles of every train at a tick, engines first; once a tick. */
  step(
    runs: ReadonlyMap<number, TrainRun>,
    units: ReadonlyMap<number, UnitState>,
    tick: number,
  ): Vehicle[] {
    for (const [engine, run] of runs) {
      const known = this.trains.get(engine);
      if (known?.run === run || run.line.at.length < 2) continue;
      if (known) this.forget(engine, known);
      const train = new Train(engine, run);
      this.trains.set(engine, train);
      for (const id of train.ids) this.ids.add(id);
    }
    const out: Vehicle[] = [];
    for (const [engine, train] of this.trains) {
      this.look(engine, train, units, tick);
      if (!this.place(engine, train, tick, out)) this.forget(engine, train);
    }
    return out;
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
    engine: number,
    train: Train,
    tick: number,
    out: Vehicle[],
  ): boolean {
    const { run, ids, lost, long, owner, calledOff } = train;
    const head = train.at(tick);
    const fades = calledOff === null ? 1 : 1 - (tick - calledOff.tick) / FADES;
    if (fades <= 0) return false;
    let left = false;
    for (let rank = 0; rank < ids.length; rank++) {
      const id = ids[rank];
      if (lost.has(id)) continue;
      const s = head - (rank === 0 ? 0 : ENGINE + (rank - 1) * CAR);
      const there = Math.min(
        1,
        (s + DOOR / 4) / DOOR,
        (long + DOOR / 2 - s) / DOOR,
      );
      if (there <= 0 && s > 0) continue;
      left = true;
      const [ax, ay] = placeAlong(run.line, Math.max(0, s) + BOGIE);
      const [bx, by] = placeAlong(run.line, Math.max(0, s) - BOGIE);
      out.push({
        ...{ id, owner, rank, of: ids.length, train: engine },
        x: (ax + bx) / 2,
        y: (ay + by) / 2,
        heading: Math.atan2(ay - by, ax - bx),
        there: Math.max(0, there) * fades,
      });
    }
    return left;
  }
}
